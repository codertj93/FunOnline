/**
 * 本地导入音乐数据层（M1–M2 · 持久化于 SQLite preferences）
 *
 * 设计约束：
 * 1. 每首导入曲目分配满足 SQLite validId 约束的稳定 ID（local_<id>），可无缝参与收藏、队列、播放快照与最近收听；
 * 2. 提供纯函数 parseAudioFilename 解析常见「歌手 - 歌名.扩展名」与编码文件名，便于单测验证；
 * 3. 与内置样板曲目通过 allTracks() / findTrack() 统一聚合，不改动内置样本目录的原始排序。
 */
import { create } from 'zustand'
import { art, tracks } from '@/data/catalog'
import { persist, value } from '@/data/library'
import { recordFault } from '@/platform/diagnostics'

export type BuiltinTrack = (typeof tracks)[number]

export type LocalTrack = {
  id: string
  title: string
  artist: string
  uri: string
  pic: number
  /** 从音频文件（MP3 ID3v2 / M4A covr / FLAC PICTURE）解析并持久化的本机封面图路径 */
  coverUri?: string
  seconds: number
  format: string
  sizeBytes: number
  addedAt: number
  isLocal: true
}

export type PlayableTrack = BuiltinTrack | LocalTrack

export const SUPPORTED_AUDIO_EXTENSIONS = new Set([
  'mp3',
  'm4a',
  'wav',
  'flac',
  'aac',
  'ogg',
  'opus',
  'aiff',
  'aif',
  'caf',
  'mp4',
])

const validLocalId = (id: unknown): id is string =>
  typeof id === 'string' && /^local_[a-zA-Z0-9_-]{4,64}$/.test(id)

/** 判断一条曲目是否为用户本地导入曲目。 */
export function isLocalTrack(track: PlayableTrack): track is LocalTrack {
  return 'isLocal' in track && track.isLocal === true
}

/** 统一返回曲目的封面资源：本地曲目若已解析出内嵌封面则优先展示，否则回落画报封套。 */
export function trackCoverSource(track: PlayableTrack): number | { uri: string } {
  if (isLocalTrack(track) && track.coverUri) {
    return { uri: track.coverUri }
  }
  return art[track.pic % art.length]
}

/** 确定性哈希分配内置画报封套下标，确保每首本地曲目都有协调的黑胶封面。 */
export function pickCoverIndex(seed: string, totalCovers = 15): number {
  let hash = 2166136261
  for (let i = 0; i < seed.length; i++) {
    hash ^= seed.charCodeAt(i)
    hash = Math.imul(hash, 16777619)
  }
  return Math.abs(hash) % totalCovers
}

/**
 * 解析本地音频文件名，提取标题、歌手与格式标识。
 * 支持 URL 编码、前导序号（如 "01 - " / "02. "）及 "歌手 - 歌名" 常见命名规则。
 */
export function parseAudioFilename(rawName: string): {
  title: string
  artist: string
  format: string
  ext: string
} {
  let decoded = rawName.trim()
  try {
    decoded = decodeURIComponent(decoded)
  } catch {
    /* 保留无法解码的原始文件名 */
  }
  const baseName = decoded.split(/[\\/]/).pop() ?? decoded
  const dot = baseName.lastIndexOf('.')
  const ext = dot > 0 ? baseName.slice(dot + 1).toLowerCase() : ''
  const format = ext ? ext.toUpperCase() : 'AUDIO'
  let stem = (dot > 0 ? baseName.slice(0, dot) : baseName).trim()
  // 去掉前导曲序编号（例如 "01. "、"02 - "、"03_"）
  stem = stem.replace(/^\d{1,3}\s*[-._、)\]]\s*/, '').trim()

  let artist = '本地导入'
  let title = stem || '未命名曲目'

  const dashMatch = stem.match(/^(.+?)\s+[-–—]\s+(.+)$/)
  if (dashMatch) {
    const left = dashMatch[1].trim()
    const right = dashMatch[2].trim()
    if (left && right) {
      artist = left
      title = right
    }
  }

  return {
    title: Array.from(title).slice(0, 80).join(''),
    artist: Array.from(artist).slice(0, 60).join(''),
    format,
    ext,
  }
}

/** 校验文件名或 MIME 类型是否为受支持的音频文件。 */
export function isSupportedAudioFile(
  name: string,
  mimeType?: string,
): boolean {
  const { ext } = parseAudioFilename(name)
  if (ext && SUPPORTED_AUDIO_EXTENSIONS.has(ext)) return true
  if (mimeType && mimeType.toLowerCase().startsWith('audio/')) return true
  return false
}

/** 格式化文件体积（如 4.2 MB / 820 KB）。 */
export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return ''
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function hydrateLocalTracks(): LocalTrack[] {
  try {
    const raw = value('localTracks')
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed
      .filter((item): item is LocalTrack => {
        if (!item || typeof item !== 'object') return false
        const t = item as Record<string, unknown>
        return (
          validLocalId(t.id) &&
          typeof t.title === 'string' &&
          t.title.trim().length > 0 &&
          typeof t.artist === 'string' &&
          typeof t.uri === 'string' &&
          t.uri.startsWith('file://') &&
          typeof t.pic === 'number' &&
          Number.isInteger(t.pic) &&
          t.pic >= 0 &&
          typeof t.seconds === 'number' &&
          Number.isFinite(t.seconds) &&
          t.seconds >= 0 &&
          typeof t.format === 'string' &&
          typeof t.sizeBytes === 'number' &&
          typeof t.addedAt === 'number'
        )
      })
      .map((t) => ({
        ...t,
        coverUri:
          typeof t.coverUri === 'string' && t.coverUri.startsWith('file://')
            ? t.coverUri
            : undefined,
        isLocal: true as const,
      }))
  } catch {
    recordFault('audioSnapshot')
    return []
  }
}

const useLocalTracksStore = create<{ items: LocalTrack[] }>(() => ({
  items: hydrateLocalTracks(),
}))

function saveItems(items: LocalTrack[]): boolean {
  try {
    persist('localTracks', JSON.stringify(items))
    useLocalTracksStore.setState({ items })
    return true
  } catch {
    recordFault('audioSnapshot')
    return false
  }
}

/** 订阅全部本地导入曲目列表（按导入时间倒序）。 */
export function useLocalTracks(): LocalTrack[] {
  return useLocalTracksStore((state) => state.items)
}

/** 同步读取当前所有本地导入曲目。 */
export function getLocalTracks(): LocalTrack[] {
  return useLocalTracksStore.getState().items
}

/** 返回内置样板与本地导入合并后的全部可播曲目集合。 */
export function allTracks(): PlayableTrack[] {
  return [...tracks, ...useLocalTracksStore.getState().items]
}

/** 根据稳定曲目 ID 查找内置或本地导入曲目。 */
export function findTrack(id: string | undefined): PlayableTrack | undefined {
  if (!id) return undefined
  return (
    tracks.find((t) => t.id === id) ??
    useLocalTracksStore.getState().items.find((t) => t.id === id)
  )
}

/** 追加一组新导入的本地曲目并持久化。 */
export function addLocalTracks(incoming: LocalTrack[]): boolean {
  if (!incoming.length) return true
  const existing = useLocalTracksStore.getState().items
  const seen = new Set(existing.map((t) => t.id))
  const merged = [...incoming.filter((t) => !seen.has(t.id)), ...existing]
  return saveItems(merged)
}

/** 修改本地导入曲目的标题与歌手。 */
export function updateLocalTrackMeta(
  id: string,
  patch: { title?: string; artist?: string },
): boolean {
  const existing = useLocalTracksStore.getState().items
  const idx = existing.findIndex((t) => t.id === id)
  if (idx < 0) return false
  const nextTitle = (patch.title ?? existing[idx].title).trim()
  const nextArtist = (patch.artist ?? existing[idx].artist).trim() || '本地导入'
  if (!nextTitle) return false
  const updated = existing.slice()
  updated[idx] = {
    ...existing[idx],
    title: Array.from(nextTitle).slice(0, 80).join(''),
    artist: Array.from(nextArtist).slice(0, 60).join(''),
  }
  return saveItems(updated)
}

/** 在原生播放器首次读到精确时长后回填本地曲目时长。 */
export function updateLocalTrackDuration(id: string, seconds: number): void {
  if (!Number.isFinite(seconds) || seconds <= 0) return
  const rounded = Math.round(seconds)
  const existing = useLocalTracksStore.getState().items
  const idx = existing.findIndex((t) => t.id === id)
  if (idx < 0 || Math.abs(existing[idx].seconds - rounded) <= 1) return
  const updated = existing.slice()
  updated[idx] = { ...existing[idx], seconds: rounded }
  saveItems(updated)
}

/** 删除一条本地导入曲目记录，返回被删除项以便调用方清理磁盘文件。 */
export function removeLocalTrackRecord(id: string): LocalTrack | undefined {
  const existing = useLocalTracksStore.getState().items
  const target = existing.find((t) => t.id === id)
  if (!target) return undefined
  const ok = saveItems(existing.filter((t) => t.id !== id))
  return ok ? target : undefined
}
