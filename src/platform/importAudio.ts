/**
 * 双端本地音乐批量导入、内嵌封面/标签提取、体积预算与私有目录安全回收适配器（iOS / Android · E16 / E22）
 *
 * 权限、体积与存储安全策略：
 * 1. 文件选择：通过 expo-document-picker（type='audio/*' + multiple=true）按需单选或多选导入，零全局媒体读权限；
 * 2. 文件夹批量导入（Android）：通过 StorageAccessFramework（ACTION_OPEN_DOCUMENT_TREE）一次性扫描导入整目录音频；
 * 3. 体积预算校验（E16）：导入前后双向校验文件大小（0 < size <= 150 MB），拒绝超限或空文件并立即回收临时拷贝；
 * 4. 私有目录归属校验与删除补偿（E16 / E22）：删除前严格核验 URI 归属应用私有音频/封面目录
 *    （兼容旧绝对路径段 `/funonline-audio/` 与 `/funonline-audio-covers/`），严禁越界删除外部文件；
 *    删除失败统一计入 `audioCleanup` 故障码并登记待补偿清理队列。
 */
import { Platform } from 'react-native'
import * as DocumentPicker from 'expo-document-picker'
import { File as ExpoFile } from 'expo-file-system'
import * as FileSystem from 'expo-file-system/legacy'
import {
  addLocalTracks,
  getLocalTracks,
  isOwnedLocalMediaUri,
  isSupportedAudioFile,
  SUPPORTED_AUDIO_EXTENSIONS,
  LOCAL_AUDIO_DIR_NAME,
  LOCAL_COVER_DIR_NAME,
  parseAudioFilename,
  pickCoverIndex,
  removeLocalTrackRecord,
  type LocalTrack,
} from '@/data/localTracks'
import { extractAudioMetadataFromFile } from '@/platform/audioMetadata'
import { recordFault } from '@/platform/diagnostics'

/** 单首本地音频允许导入的最大体积上限（150 MB · E16）。 */
export const MAX_AUDIO_IMPORT_BYTES = 150 * 1024 * 1024

export type ImportAudioResult = {
  canceled: boolean
  imported: LocalTrack[]
  duplicates: number
  rejected: number
  failed: number
}

export type ImportProgress = (done: number, total: number) => void

export type IncomingAsset = {
  uri: string
  name: string
  mimeType?: string
  size?: number
}

/** 记录删除失败的私有目录文件，供后续机会性补偿回收（E16）。 */
const pendingCleanups = new Map<string, 'audio' | 'cover'>()

/** 返回当前等待补偿清理的私有音频/封面 URI 列表。 */
export function getPendingAudioCleanups(): string[] {
  return Array.from(pendingCleanups.keys())
}

/**
 * 严格校验目标 URI 归属应用私有目录后执行删除（E16 / E22）：
 * - 非私有目录路径直接拒删并返回 false，绝不越界删除外部文件；
 * - 删除失败登记到 `pendingCleanups` 并记录 `audioCleanup` 故障码。
 */
async function safeDeleteOwnedMedia(
  uri: string | undefined,
  kind: 'audio' | 'cover',
): Promise<boolean> {
  if (!uri) return true
  const root = FileSystem.documentDirectory
  if (!root || !uri.startsWith(root.replace(/\/?$/, '/')) || !isOwnedLocalMediaUri(uri, kind, root)) {
    return false
  }
  // 删除补偿可能晚于再次导入，必须再次核对当前引用。
  if (getLocalTracks().some(track => track.uri === uri || track.coverUri === uri)) {
    pendingCleanups.delete(uri)
    return false
  }
  try {
    await FileSystem.deleteAsync(uri, { idempotent: true })
    pendingCleanups.delete(uri)
    return true
  } catch {
    pendingCleanups.set(uri, kind)
    recordFault('audioCleanup')
    return false
  }
}

/** 重试清理此前删除失败的私有目录文件，返回本次成功回收的文件数量。 */
export async function flushPendingAudioCleanups(): Promise<number> {
  let cleaned = 0
  for (const [uri, kind] of Array.from(pendingCleanups.entries())) {
    const ok = await safeDeleteOwnedMedia(uri, kind)
    if (ok) cleaned += 1
  }
  return cleaned
}

function makeTrackId(name: string, index: number): string {
  const ts = Date.now().toString(36)
  const rand = Math.random().toString(36).slice(2, 6)
  const salt = pickCoverIndex(`${name}:${index}:${ts}`, 9999).toString(36)
  return `local_${ts}_${rand}_${salt}`
}

/** 从 Android SAF content:// 子项 URI 解码原始文件名。 */
export function extractFilenameFromSafUri(uri: string): string {
  let decoded = uri
  try {
    decoded = decodeURIComponent(uri)
  } catch {
    /* 保留原 URI */
  }
  const afterColon = decoded.includes(':') ? decoded.split(':').pop() ?? decoded : decoded
  const tail = afterColon.split(/[\\/]/).pop() ?? afterColon
  return tail.trim()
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
        recordFault('audioRelease')
      }
    }
  } catch {
    recordFault('audioSession')
    return 0
  }
}

/** 确保应用私有目录存在并返回目录路径。 */
async function ensurePrivateDir(folderName: string): Promise<string> {
  const base = FileSystem.documentDirectory
  if (!base) throw Error('DOCUMENT_DIR_UNAVAILABLE')
  const normalizedBase = base.endsWith('/') ? base : `${base}/`
  const dir = `${normalizedBase}${folderName}/`
  const info = await FileSystem.getInfoAsync(dir)
  if (!info.exists) {
    await FileSystem.makeDirectoryAsync(dir, { intermediates: true })
  }
  return dir
}

/** 持久化从音频标签解析出的内嵌封面二进制图像，返回本地 file:// 路径。 */
async function persistCoverBytes(
  coverDir: string,
  trackId: string,
  bytes: Uint8Array,
  ext: 'jpg' | 'png' | 'webp',
): Promise<string | undefined> {
  if (bytes.length < 64) return undefined
  const coverUri = `${coverDir}${trackId}.${ext}`
  try {
    const file = new ExpoFile(coverUri)
    file.write(bytes)
    return coverUri
  } catch {
    await safeDeleteOwnedMedia(coverUri, 'cover')
    return undefined
  }
}

/**
 * 统一批量导入管线（导出以支持无 UI 单元测试验证 E16 体积预算与清理闭环）：
 * 格式白名单 -> 预检体积上限 -> 拷贝至私有存储 -> 实测体积校验（0 < size <= 150 MB）->
 * 解析 ID3/MP4/FLAC 封面与标签 -> 去重 -> 探测时长并落盘。
 */
export async function processIncomingAssets(
  assets: IncomingAsset[],
  onProgress?: ImportProgress,
): Promise<ImportAudioResult> {
  if (!assets.length) {
    return { canceled: false, imported: [], duplicates: 0, rejected: 0, failed: 0 }
  }

  // 顺手重试之前未完成的补偿清理，不阻塞本次导入
  if (pendingCleanups.size > 0) {
    void flushPendingAudioCleanups()
  }

  const existing = getLocalTracks()
  const existingKeys = new Set(
    existing.map(
      (t) => `${t.title.toLowerCase()}|${t.artist.toLowerCase()}|${t.sizeBytes}`,
    ),
  )
  // 额外按「原文件名|大小」去重，避免内嵌标签改写标题后重复导入同一文件
  const existingNameSizeKeys = new Set<string>()

  let audioDir: string
  let coverDir: string
  try {
    ;[audioDir, coverDir] = await Promise.all([
      ensurePrivateDir(LOCAL_AUDIO_DIR_NAME),
      ensurePrivateDir(LOCAL_COVER_DIR_NAME),
    ])
  } catch {
    recordFault('audioSnapshot')
    return {
      canceled: false,
      imported: [],
      duplicates: 0,
      rejected: 0,
      failed: assets.length,
    }
  }

  const imported: LocalTrack[] = []
  let duplicates = 0
  let rejected = 0
  let failed = 0

  for (let i = 0; i < assets.length; i++) {
    onProgress?.(i + 1, assets.length)
    const asset = assets[i]
    const rawName = asset.name || `track-${i + 1}.mp3`
    if (!isSupportedAudioFile(rawName, asset.mimeType)) {
      rejected++
      continue
    }

    // 导入前体积预检：选择器已上报超限时直接拒绝，避免无效拷贝占满磁盘（E16）
    if (
      typeof asset.size === 'number' &&
      Number.isFinite(asset.size) &&
      asset.size > MAX_AUDIO_IMPORT_BYTES
    ) {
      rejected++
      continue
    }

    const parsedName = parseAudioFilename(rawName)
    const initialSize =
      typeof asset.size === 'number' && Number.isFinite(asset.size) ? asset.size : 0
    const nameKey = `${rawName.toLowerCase()}|${initialSize}`
    if (initialSize > 0 && existingNameSizeKeys.has(nameKey)) {
      duplicates++
      continue
    }

    const id = makeTrackId(rawName, i)
    const ext = SUPPORTED_AUDIO_EXTENSIONS.has(parsedName.ext) ? parsedName.ext : 'mp3'
    const targetUri = `${audioDir}${id}.${ext}`
    let savedCoverUri: string | undefined

    try {
      await FileSystem.copyAsync({ from: asset.uri, to: targetUri })
      const stat = await FileSystem.getInfoAsync(targetUri)
      const finalSize =
        stat.exists && 'size' in stat && typeof stat.size === 'number'
          ? stat.size
          : 0

      // 导入后实测体积校验：拒绝 0 字节、不存在或超过 150 MB 的文件，并立即清理拷贝文件（E16）
      if (
        !stat.exists ||
        !Number.isFinite(finalSize) ||
        finalSize <= 0 ||
        finalSize > MAX_AUDIO_IMPORT_BYTES
      ) {
        rejected++
        await safeDeleteOwnedMedia(targetUri, 'audio')
        continue
      }

      // 解析 MP3 / M4A / FLAC 内嵌标签与封面图
      const embedded = await extractAudioMetadataFromFile(targetUri)
      const finalTitle = Array.from(
        (embedded.title?.trim() || parsedName.title).trim(),
      )
        .slice(0, 80)
        .join('')
      const finalArtist = Array.from(
        (embedded.artist?.trim() || parsedName.artist).trim() || '本地导入',
      )
        .slice(0, 60)
        .join('')

      const dupKey = `${finalTitle.toLowerCase()}|${finalArtist.toLowerCase()}|${finalSize}`
      if (finalSize > 0 && existingKeys.has(dupKey)) {
        duplicates++
        await safeDeleteOwnedMedia(targetUri, 'audio')
        continue
      }

      if (embedded.coverBytes && embedded.coverExt) {
        savedCoverUri = await persistCoverBytes(
          coverDir,
          id,
          embedded.coverBytes,
          embedded.coverExt,
        )
      }

      const seconds = await probeDurationSeconds(targetUri)
      const track: LocalTrack = {
        id,
        title: finalTitle,
        artist: finalArtist,
        uri: targetUri,
        pic: pickCoverIndex(`${finalTitle}:${finalArtist}:${id}`),
        coverUri: savedCoverUri,
        seconds,
        format: parsedName.format,
        sizeBytes: finalSize,
        addedAt: Date.now() + i,
        isLocal: true,
      }
      imported.push(track)
      existingKeys.add(dupKey)
      if (finalSize > 0) existingNameSizeKeys.add(nameKey)
    } catch {
      failed++
      recordFault('audioSession')
      await safeDeleteOwnedMedia(targetUri, 'audio')
      if (savedCoverUri) {
        await safeDeleteOwnedMedia(savedCoverUri, 'cover')
      }
    }
  }

  if (imported.length > 0 && !addLocalTracks(imported)) {
    for (const item of imported) {
      await safeDeleteOwnedMedia(item.uri, 'audio')
      if (item.coverUri) {
        await safeDeleteOwnedMedia(item.coverUri, 'cover')
      }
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

/**
 * 唤起 iOS / Android 系统文件选择器单选或多选导入本地音频。
 * 传入单一 MIME 'audio/*' 以兼容更多 Android 厂商文件管理器的长按多选与音频筛选。
 */
export async function importLocalAudioFiles(
  onProgress?: ImportProgress,
): Promise<ImportAudioResult> {
  const picked = await DocumentPicker.getDocumentAsync({
    type: 'audio/*',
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

  return processIncomingAssets(
    picked.assets.map((a, idx) => ({
      uri: a.uri,
      name: a.name || `track-${idx + 1}.mp3`,
      mimeType: a.mimeType,
      size: a.size,
    })),
    onProgress,
  )
}

/**
 * Android 专属：通过系统 SAF 文件夹授权（ACTION_OPEN_DOCUMENT_TREE）一次性批量导入整个目录内的全部音频，
 * 彻底解决部分 Android 机型文件选择器不便逐首勾选的痛点，且零全局媒体读取权限。
 */
export async function importLocalAudioFolder(
  onProgress?: ImportProgress,
): Promise<ImportAudioResult> {
  if (Platform.OS !== 'android') {
    return importLocalAudioFiles(onProgress)
  }
  const perm =
    await FileSystem.StorageAccessFramework.requestDirectoryPermissionsAsync()
  if (!perm.granted || !perm.directoryUri) {
    return {
      canceled: true,
      imported: [],
      duplicates: 0,
      rejected: 0,
      failed: 0,
    }
  }
  const entries = await FileSystem.StorageAccessFramework.readDirectoryAsync(
    perm.directoryUri,
  )
  const audioAssets: IncomingAsset[] = []
  for (const uri of entries) {
    const name = extractFilenameFromSafUri(uri)
    if (!name || !isSupportedAudioFile(name)) continue
    audioAssets.push({ uri, name })
  }
  if (!audioAssets.length) {
    return {
      canceled: false,
      imported: [],
      duplicates: 0,
      rejected: entries.length || 1,
      failed: 0,
    }
  }
  return processIncomingAssets(audioAssets, onProgress)
}

/**
 * 删除本地导入曲目并安全回收其私有磁盘音频文件与解析封面图（E16 / E22）。
 * 删除前校验私有目录归属，绝不越界删除外部文件；删除失败记 `audioCleanup` 并登记补偿清理。
 */
export async function deleteLocalAudioTrack(id: string): Promise<boolean> {
  const removed = removeLocalTrackRecord(id)
  if (!removed) return false
  await safeDeleteOwnedMedia(removed.uri, 'audio')
  if (removed.coverUri) {
    await safeDeleteOwnedMedia(removed.coverUri, 'cover')
  }
  return true
}
