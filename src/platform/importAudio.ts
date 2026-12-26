/**
 * 双端本地音乐导入与音频元数据探测适配器（iOS / Android）
 *
 * 权限与存储策略：
 * - 通过系统文档选择器（expo-document-picker）按需挑选音频文件，零全局媒体/存储读权限；
 * - 选中文件复制至应用私有持久化目录（documentDirectory/funonline-audio/），避免系统缓存回收导致失效；
 * - 优先使用短生命周期 expo-audio 实例探测真实时长，超时或探测失败时回落 0 并在首次播放时自动回填。
 */
import { Platform } from 'react-native'
import * as DocumentPicker from 'expo-document-picker'
import * as FileSystem from 'expo-file-system/legacy'
import {
  addLocalTracks,
  getLocalTracks,
  isSupportedAudioFile,
  parseAudioFilename,
  pickCoverIndex,
  removeLocalTrackRecord,
  type LocalTrack,
} from '@/data/localTracks'
import { recordFault } from '@/platform/diagnostics'

const AUDIO_DIR_NAME = 'funonline-audio'

export type ImportAudioResult = {
  canceled: boolean
  imported: LocalTrack[]
  duplicates: number
  rejected: number
  failed: number
}

function makeTrackId(name: string, index: number): string {
  const ts = Date.now().toString(36)
  const rand = Math.random().toString(36).slice(2, 6)
  const salt = pickCoverIndex(`${name}:${index}:${ts}`, 9999).toString(36)
  return `local_${ts}_${rand}_${salt}`
}

/** 探测本地音频文件真实时长（秒），超时或探测失败返回 0（不影响导入，首播时自动回填）。 */
async function probeDurationSeconds(uri: string): Promise<number> {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const audio = require('expo-audio') as typeof import('expo-audio')
    const p = audio.createAudioPlayer({ uri }, { updateInterval: 200 })
    try {
      const duration = await new Promise<number>((resolve) => {
        let done = false
        const finish = (val: number) => {
          if (done) return
          done = true
          clearTimeout(timer)
          resolve(Number.isFinite(val) && val > 0 ? Math.round(val) : 0)
        }
        const timer = setTimeout(() => finish(p.duration), 2200)
        p.addListener('playbackStatusUpdate', (st) => {
          if (st.error) {
            finish(0)
            return
          }
          if (Number.isFinite(st.duration) && st.duration > 0) {
            finish(st.duration)
          } else if (st.isLoaded && Number.isFinite(p.duration) && p.duration > 0) {
            finish(p.duration)
          }
        })
        if (p.isLoaded && Number.isFinite(p.duration) && p.duration > 0) {
          finish(p.duration)
        }
      })
      return duration
    } finally {
      try {
        p.release()
      } catch {
        /* ignore probe release error */
      }
    }
  } catch {
    return 0
  }
}

/** 确保应用私有音频目录存在并返回目录路径。 */
async function ensureAudioDir(): Promise<string> {
  const base = FileSystem.documentDirectory
  if (!base) throw Error('DOCUMENT_DIR_UNAVAILABLE')
  const dir = `${base}${AUDIO_DIR_NAME}/`
  const info = await FileSystem.getInfoAsync(dir)
  if (!info.exists) {
    await FileSystem.makeDirectoryAsync(dir, { intermediates: true })
  }
  return dir
}

/**
 * 唤起 iOS / Android 系统文件选择器导入一首或多首本地音频。
 * 自动去重、过滤非音频格式、拷贝至私有目录并持久化元数据。
 */
export async function importLocalAudioFiles(): Promise<ImportAudioResult> {
  const picked = await DocumentPicker.getDocumentAsync({
    // iOS 传 audio/*（expo-document-picker 内部映射为 UTType.audio），Android 附带 application/ogg 兼容 OGG/OPUS
    type:
      Platform.OS === 'ios'
        ? ['audio/*']
        : ['audio/*', 'application/ogg'],
    multiple: true,
    copyToCacheDirectory: true,
  })
  if (picked.canceled || !picked.assets?.length) {
    return {
      canceled: true,
      imported: [],
      duplicates: 0,
      rejected: 0,
      failed: 0,
    }
  }

  const existing = getLocalTracks()
  const existingKeys = new Set(
    existing.map((t) => `${t.title.toLowerCase()}|${t.artist.toLowerCase()}|${t.sizeBytes}`),
  )

  let dir: string
  try {
    dir = await ensureAudioDir()
  } catch {
    recordFault('audioSnapshot')
    return {
      canceled: false,
      imported: [],
      duplicates: 0,
      rejected: 0,
      failed: picked.assets.length,
    }
  }

  const imported: LocalTrack[] = []
  let duplicates = 0
  let rejected = 0
  let failed = 0

  for (let i = 0; i < picked.assets.length; i++) {
    const asset = picked.assets[i]
    const rawName = asset.name || `track-${i + 1}.mp3`
    if (!isSupportedAudioFile(rawName, asset.mimeType)) {
      rejected++
      continue
    }

    const parsed = parseAudioFilename(rawName)
    const sizeBytes = asset.size ?? 0
    const dupKey = `${parsed.title.toLowerCase()}|${parsed.artist.toLowerCase()}|${sizeBytes}`
    if (sizeBytes > 0 && existingKeys.has(dupKey)) {
      duplicates++
      continue
    }

    const id = makeTrackId(rawName, i)
    const ext = parsed.ext || 'm4a'
    const targetUri = `${dir}${id}.${ext}`

    try {
      await FileSystem.copyAsync({ from: asset.uri, to: targetUri })
      const stat = await FileSystem.getInfoAsync(targetUri)
      const finalSize =
        stat.exists && 'size' in stat && typeof stat.size === 'number'
          ? stat.size
          : sizeBytes
      const seconds = await probeDurationSeconds(targetUri)
      const track: LocalTrack = {
        id,
        title: parsed.title,
        artist: parsed.artist,
        uri: targetUri,
        pic: pickCoverIndex(`${parsed.title}:${parsed.artist}:${id}`),
        seconds,
        format: parsed.format,
        sizeBytes: finalSize,
        addedAt: Date.now() + i,
        isLocal: true,
      }
      imported.push(track)
      existingKeys.add(dupKey)
    } catch {
      failed++
      recordFault('audioSession')
      await FileSystem.deleteAsync(targetUri, { idempotent: true }).catch(() => {})
    }
  }

  if (imported.length > 0 && !addLocalTracks(imported)) {
    for (const item of imported) {
      await FileSystem.deleteAsync(item.uri, { idempotent: true }).catch(() => {})
    }
    return {
      canceled: false,
      imported: [],
      duplicates,
      rejected,
      failed: failed + imported.length,
    }
  }

  return {
    canceled: false,
    imported,
    duplicates,
    rejected,
    failed,
  }
}

/** 删除本地导入曲目并同步回收其私有磁盘音频文件。 */
export async function deleteLocalAudioTrack(id: string): Promise<boolean> {
  const removed = removeLocalTrackRecord(id)
  if (!removed) return false
  await FileSystem.deleteAsync(removed.uri, { idempotent: true }).catch(() => {
    recordFault('photoCleanup')
  })
  return true
}
