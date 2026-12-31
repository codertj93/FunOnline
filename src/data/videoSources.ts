/**
 * 多源零密钥开放视频目录、全网检索、收藏与观看足迹引擎（src/data/videoSources.ts）
 *
 * 选型与合规边界：
 * 1. 内置离线演示片（horizon.mp4）：≤ 420KB 原生 720p H.264+AAC，保证离线/演练模式 100% 可体验；
 * 2. Blender 开源动画馆（video.blender.org）：官方 Open Movies 频道与精选 CC 动画短片，支持 HLS 与 1080p MP4；
 * 3. NASA 开放影像馆（images-api.nasa.gov）：美国公有领域，涵盖地球延时、极光、韦伯深空、火星车与火箭发射 6 主题池；
 * 4. SepiaSearch 联邦开放索引（sepiasearch.org）：由 Framasoft 维护的官方 PeerTube 全局索引，强制筛选
 *    CC-BY / CC-BY-SA / CC0 公有领域与非 NSFW 内容，支持自然延时、音乐现场、手绘动画与实时关键词全网检索；
 * 5. PeerTube 精选实例（framatube.org / tilvids.com / spectra.video）：补充独立创意、科普与艺术短片；
 * 6. 全链路遵循 SOURCE_RIGHTS 运行期撤回、30 分钟本地缓存与零临时流地址持久化约束。
 */
import { create } from 'zustand'
import { httpGetJson, isSafeHttpsUrl } from './http'
import { stableSlug } from './rules'
import { scenario } from './scenarios'
import { isSourceDisabled, subscribeSourceRights } from './sourceRights'
import { readJsonPref, writeJsonPref } from './storage'
import { recordFault } from '@/platform/diagnostics'

export type VideoCategory = '全部' | '动画' | '宇宙' | '自然' | '音乐' | '创意'
export type VideoItemCategory = Exclude<VideoCategory, '全部'>
export type VideoSourceKind =
  | 'sample'
  | 'nasa'
  | 'blender'
  | 'peertube'
  | 'sepiasearch'

/** 播放候选的选档信息只保留在内存中，不能根据本地化标签推断实际画质。 */
export type VideoStreamVariant = {
  height?: number
  economy?: boolean
  /** 清晰度中文标签，如「自适应高清」「标清流畅」「高清 1080p」 */
  label: string
  /** 安全 HTTPS 流地址 */
  url: string
  /** 流媒体协议类型：progressive（MP4，支持本地缓存）或 hls（m3u8，iOS 必须关闭缓存） */
  contentType: 'progressive' | 'hls'
}

export type CatalogVideo = {
  id: string
  title: string
  subtitle: string
  category: VideoItemCategory
  date: string
  /** 兜底内置封面图下标 */
  pic: number
  /** 时长（秒，0 表示待元信息加载后补齐） */
  duration: number
  /** 画面宽高比，默认 16/9 */
  aspectRatio: number
  /** 远端封面图（仅安全 HTTPS） */
  coverUrl?: string
  /** 内置本地资源 ID（离线兜底样片使用） */
  localAsset?: number
  /** 远端 NASA collection.json 或 PeerTube 详情地址，播放前按需解析实际流地址 */
  manifestUrl?: string
  /** 已知流地址（若已解析或来自内置样片） */
  streams?: VideoStreamVariant[]
  /** 优先流协议提示（供列表徽章展示） */
  prefersHls?: boolean
  sourceKey: VideoSourceKind
  sourceName: string
  credit: string
  license: string
  canonicalUrl: string
  isLive?: boolean
}

export type VideoResumeEntry = {
  id: string
  positionSec: number
  durationSec: number
  updatedAt: number
}

export type VideoSnapshot = {
  id: string
  title: string
  subtitle: string
  category: VideoItemCategory
  date: string
  pic: number
  duration: number
  aspectRatio: number
  coverUrl?: string
  manifestUrl?: string
  prefersHls?: boolean
  sourceKey: VideoSourceKind
  sourceName: string
  credit: string
  license: string
  canonicalUrl: string
  addedAt: number
}

export type VideoFavoriteSnapshot = VideoSnapshot
export type VideoWatchEntry = VideoSnapshot

const VIDEO_CACHE_KEY = 'videoCache'
const VIDEO_RESUME_KEY = 'videoResume'
const VIDEO_FAVORITES_KEY = 'videoFavorites'
const VIDEO_HISTORY_KEY = 'videoHistory'
export const VIDEO_CACHE_TTL_MS = 30 * 60 * 1000
const MAX_RESUME_ENTRIES = 30
const MAX_WATCH_HISTORY = 30
const MAX_FAVORITE_VIDEOS = 60

const NASA_HOSTS = ['images-assets.nasa.gov', 'images-api.nasa.gov'] as const
const BLENDER_HOSTS = ['video.blender.org'] as const
const PEERTUBE_HOSTS = ['framatube.org', 'tilvids.com', 'spectra.video'] as const
const SEPIA_PROXY_HOSTS = ['sepiasearch.org'] as const
const OPEN_CC_LICENCE_RE =
  /attribution|creative commons|public domain|cc0|cc by|share alike/i
const UNSAFE_TITLE_RE =
  /\b(cocaine|heroin|meth|weed|porn|nsfw|xxx|nude|nudity|erotic|gore|murder|suicide)\b/i
const VALID_CATEGORIES = new Set<VideoItemCategory>([
  '动画',
  '宇宙',
  '自然',
  '音乐',
  '创意',
])

/** 离线内置画报演示片（720p H.264 + AAC，约 410KB），供离线与首屏零等待兜底。 */
export function buildOfflineSampleVideos(horizonAsset: number): CatalogVideo[] {
  return [
    {
      id: 'sample_video_horizon',
      title: '山海之间 · 每日胶片',
      subtitle: '随身画报内置离线演示短片，支持全屏横屏、倍速与手势寻址体验。',
      category: '自然',
      date: '2026-12-30',
      pic: 0,
      duration: 8,
      aspectRatio: 16 / 9,
      localAsset: horizonAsset,
      sourceKey: 'sample',
      sourceName: '随身画报内置样片',
      credit: 'FunOnline 离线演示',
      license: '随包内置演示素材',
      canonicalUrl: 'https://github.com/codertj93/FunOnline',
      isLive: false,
    },
  ]
}

/** 将已知安全域名的 http:// 升级为 https://，拦截非白名单主机与含凭据 URL。 */
export function upgradeSafeVideoUrl(
  raw: string | undefined | null,
  allowedHosts?: readonly string[],
): string | null {
  if (!raw || typeof raw !== 'string') return null
  const trimmed = raw.trim()
  if (!trimmed) return null
  const normalized = trimmed.startsWith('http://')
    ? 'https://' + trimmed.slice('http://'.length)
    : trimmed
  if (!isSafeHttpsUrl(normalized)) return null
  try {
    const parsed = new URL(normalized)
    if (
      allowedHosts &&
      allowedHosts.length > 0 &&
      !allowedHosts.some(
        (host) => parsed.host === host || parsed.host.endsWith('.' + host),
      )
    ) {
      return null
    }
    return parsed.toString()
  } catch {
    return null
  }
}

/** 校验联邦 PeerTube 主机名（拒绝本地/私网地址与非法端口，避免 SSRF 或畸形 URL）。 */
function isSafeFederatedHost(host: unknown): host is string {
  if (typeof host !== 'string') return false
  const h = host.trim().toLowerCase()
  if (!h || h.length > 120 || h.includes('/') || h.includes('@') || h.includes(':')) {
    return false
  }
  if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(h)) return false
  if (h === 'localhost' || h.endsWith('.local') || h.endsWith('.internal')) return false
  return true
}

function picFromSeed(seed: string): number {
  let hash = 2166136261
  for (let i = 0; i < seed.length; i++) {
    hash ^= seed.charCodeAt(i)
    hash = Math.imul(hash, 16777619)
  }
  return Math.abs(hash) % 15
}

/** 将视频对象投影为可安全落盘的公开展示快照（绝不保存临时流地址与本地资产号）。 */
export function toVideoSnapshot(
  video: CatalogVideo,
  addedAt = Date.now(),
): VideoSnapshot {
  return {
    id: video.id,
    title: video.title,
    subtitle: video.subtitle,
    category: video.category,
    date: video.date,
    pic: video.pic,
    duration: video.duration,
    aspectRatio: video.aspectRatio,
    coverUrl: video.coverUrl,
    manifestUrl: video.manifestUrl,
    prefersHls: video.prefersHls,
    sourceKey: video.sourceKey,
    sourceName: video.sourceName,
    credit: video.credit,
    license: video.license,
    canonicalUrl: video.canonicalUrl,
    addedAt,
  }
}

/** 标准化 NASA Image & Video Library 搜索响应为 CatalogVideo 列表。 */
export function normalizeNasaVideos(payload: unknown, limit = 8): CatalogVideo[] {
  if (!payload || typeof payload !== 'object') return []
  const collection = (payload as { collection?: { items?: unknown } }).collection
  const items = collection?.items
  if (!Array.isArray(items)) return []

  const results: CatalogVideo[] = []
  const seen = new Set<string>()
  for (const raw of items) {
    if (results.length >= limit) break
    if (!raw || typeof raw !== 'object') continue
    const rec = raw as {
      href?: unknown
      data?: Record<string, unknown>[]
      links?: Record<string, unknown>[]
    }
    const meta = Array.isArray(rec.data) ? rec.data[0] : undefined
    if (!meta || meta.media_type !== 'video') continue
    const nasaId = typeof meta.nasa_id === 'string' ? meta.nasa_id.trim() : ''
    const title = typeof meta.title === 'string' ? meta.title.trim() : ''
    if (!nasaId || !title) continue

    const manifestUrl = upgradeSafeVideoUrl(
      typeof rec.href === 'string' ? rec.href : null,
      NASA_HOSTS,
    )
    if (!manifestUrl) continue

    const id = `live_nasa_${stableSlug(nasaId)}`
    if (seen.has(id)) continue
    seen.add(id)

    const thumbLink = Array.isArray(rec.links)
      ? rec.links.find(
          (l) =>
            l &&
            typeof l.href === 'string' &&
            (l.rel === 'preview' || l.render === 'image'),
        )
      : undefined
    const coverUrl =
      upgradeSafeVideoUrl(
        typeof thumbLink?.href === 'string' ? thumbLink.href : null,
        NASA_HOSTS,
      ) ?? undefined

    const rawDesc =
      typeof meta.description === 'string' && meta.description.trim()
        ? meta.description.trim()
        : 'NASA 公开地球与空间影像记录'
    const created =
      typeof meta.date_created === 'string' && /^\d{4}-\d{2}-\d{2}/.test(meta.date_created)
        ? meta.date_created.slice(0, 10)
        : '2026-12-30'
    const center =
      typeof meta.center === 'string' && meta.center.trim()
        ? `NASA · ${meta.center.trim()}`
        : 'NASA 公开影像馆'
    const isEarth = /earth|ocean|aurora|cloud|hurricane|sunset|timelapse|horizon/i.test(
      `${title} ${rawDesc}`,
    )

    results.push({
      id,
      title: Array.from(title).slice(0, 48).join(''),
      subtitle: Array.from(rawDesc.replace(/\s+/g, ' ')).slice(0, 110).join(''),
      category: isEarth ? '自然' : '宇宙',
      date: created,
      pic: picFromSeed(id),
      duration: 0,
      aspectRatio: 16 / 9,
      coverUrl,
      manifestUrl,
      sourceKey: 'nasa',
      sourceName: 'NASA 开放影像馆',
      credit: center,
      license: 'US Public Domain（公有领域开放影像）',
      canonicalUrl: `https://images.nasa.gov/details/${encodeURIComponent(nasaId)}`,
      isLive: true,
    })
  }
  return results
}

/** 从 NASA collection.json 资源列表中按清晰度提取安全 HTTPS H.264 MP4 流（含移动端低码率兜底）。 */
export function parseNasaCollectionStreams(payload: unknown): VideoStreamVariant[] {
  if (!Array.isArray(payload)) return []
  const mp4s = payload
    .filter((entry): entry is string => typeof entry === 'string' && /\.mp4$/i.test(entry))
    .map((url) => upgradeSafeVideoUrl(url, NASA_HOSTS))
    .filter((url): url is string => Boolean(url))

  const pick = (pattern: RegExp) => mp4s.find((u) => pattern.test(u))
  const medium = pick(/~medium\.mp4$/i)
  const mobile = pick(/~mobile\.mp4$/i) ?? pick(/~small\.mp4$/i)
  const primary = medium ?? mobile
  const large = pick(/~large\.mp4$/i)
  const orig = pick(/~orig\.mp4$/i)
  const streams: VideoStreamVariant[] = []
  const pushUnique = (label: string, url: string | undefined) => {
    if (!url || streams.some((s) => s.url === url)) return
    streams.push({ label, url, contentType: 'progressive', economy: url === mobile })
  }
  pushUnique('标清流畅', primary)
  if (medium && mobile && mobile !== medium) {
    pushUnique('流畅省流', mobile)
  }
  pushUnique('高清 1080p', large)
  if (!primary && orig) {
    pushUnique('原画', orig)
  } else if (!streams.length && mp4s[0]) {
    pushUnique('标准', mp4s[0])
  }
  return streams
}

/** 标准化 Blender 官方开源动画频道（video.blender.org）响应为「动画」分类短片。 */
export function normalizeBlenderVideos(payload: unknown, limit = 8): CatalogVideo[] {
  if (!payload || typeof payload !== 'object') return []
  const rows = (payload as { data?: unknown }).data
  if (!Array.isArray(rows)) return []

  const results: CatalogVideo[] = []
  const seen = new Set<string>()
  for (const item of rows) {
    if (results.length >= limit) break
    if (!item || typeof item !== 'object') continue
    const rec = item as Record<string, unknown>
    if (rec.nsfw === true || rec.isLive === true) continue
    const uuid = typeof rec.uuid === 'string' ? rec.uuid.trim() : ''
    const name = typeof rec.name === 'string' ? rec.name.trim() : ''
    const duration =
      typeof rec.duration === 'number' && Number.isFinite(rec.duration)
        ? Math.round(rec.duration)
        : 0
    if (!uuid || !name || duration < 30 || duration > 1200) continue

    const licenceObj =
      rec.licence && typeof rec.licence === 'object'
        ? (rec.licence as Record<string, unknown>)
        : null
    const licenceLabel =
      typeof licenceObj?.label === 'string' ? licenceObj.label.trim() : ''
    if (!licenceLabel || !OPEN_CC_LICENCE_RE.test(licenceLabel)) continue

    const id = `live_blender_${stableSlug(uuid)}`
    if (seen.has(id)) continue
    seen.add(id)

    const thumbPath =
      typeof rec.previewPath === 'string' && rec.previewPath.startsWith('/')
        ? rec.previewPath
        : typeof rec.thumbnailPath === 'string' && rec.thumbnailPath.startsWith('/')
          ? rec.thumbnailPath
          : null
    const coverUrl = thumbPath
      ? upgradeSafeVideoUrl(`https://video.blender.org${thumbPath}`, BLENDER_HOSTS) ?? undefined
      : undefined
    const channel =
      rec.channel && typeof rec.channel === 'object'
        ? (rec.channel as Record<string, unknown>)
        : null
    const credit =
      typeof channel?.displayName === 'string' && channel.displayName.trim()
        ? channel.displayName.trim()
        : 'Blender Studio'
    const rawDesc =
      typeof rec.truncatedDescription === 'string' && rec.truncatedDescription.trim()
        ? rec.truncatedDescription.trim()
        : typeof rec.description === 'string' && rec.description.trim()
          ? rec.description.trim()
          : 'Blender 基金会开源动画短片，支持自适应高清流播与横屏观赏。'
    const published =
      typeof rec.publishedAt === 'string' && /^\d{4}-\d{2}-\d{2}/.test(rec.publishedAt)
        ? rec.publishedAt.slice(0, 10)
        : '2026-12-30'
    const aspect =
      typeof rec.aspectRatio === 'number' && rec.aspectRatio >= 0.5 && rec.aspectRatio <= 2.6
        ? rec.aspectRatio
        : 16 / 9

    results.push({
      id,
      title: Array.from(name).slice(0, 48).join(''),
      subtitle: Array.from(rawDesc.replace(/\s+/g, ' ')).slice(0, 110).join(''),
      category: '动画',
      date: published,
      pic: picFromSeed(id),
      duration,
      aspectRatio: aspect,
      coverUrl,
      manifestUrl: `https://video.blender.org/api/v1/videos/${encodeURIComponent(uuid)}`,
      prefersHls: true,
      sourceKey: 'blender',
      sourceName: 'Blender 开源动画馆',
      credit,
      license: `Creative Commons · ${licenceLabel}`,
      canonicalUrl: `https://video.blender.org/w/${encodeURIComponent(uuid)}`,
      isLive: true,
    })
  }
  return results
}

/** 标准化 PeerTube 公开视频列表响应，仅保留明确 CC/公有领域许可且时长适中的非 NSFW 短片。 */
export function normalizePeerTubeVideos(
  payload: unknown,
  host: (typeof PEERTUBE_HOSTS)[number],
  limit = 6,
  defaultCategory: VideoItemCategory = '创意',
): CatalogVideo[] {
  if (!payload || typeof payload !== 'object') return []
  const rows = (payload as { data?: unknown }).data
  if (!Array.isArray(rows)) return []

  const results: CatalogVideo[] = []
  const seen = new Set<string>()
  for (const item of rows) {
    if (results.length >= limit) break
    if (!item || typeof item !== 'object') continue
    const rec = item as Record<string, unknown>
    if (rec.nsfw === true || rec.isLive === true) continue
    const uuid = typeof rec.uuid === 'string' ? rec.uuid.trim() : ''
    const name = typeof rec.name === 'string' ? rec.name.trim() : ''
    const duration =
      typeof rec.duration === 'number' && Number.isFinite(rec.duration)
        ? Math.round(rec.duration)
        : 0
    if (!uuid || !name || duration < 30 || duration > 900) continue
    if (UNSAFE_TITLE_RE.test(name)) continue

    const licenceObj =
      rec.licence && typeof rec.licence === 'object'
        ? (rec.licence as Record<string, unknown>)
        : null
    const licenceLabel =
      typeof licenceObj?.label === 'string' ? licenceObj.label.trim() : ''
    if (!licenceLabel || !OPEN_CC_LICENCE_RE.test(licenceLabel)) continue

    const id = `live_peertube_${stableSlug(`${host}_${uuid}`)}`
    if (seen.has(id)) continue
    seen.add(id)

    const thumbPath =
      typeof rec.previewPath === 'string' && rec.previewPath.startsWith('/')
        ? rec.previewPath
        : typeof rec.thumbnailPath === 'string' && rec.thumbnailPath.startsWith('/')
          ? rec.thumbnailPath
          : null
    const coverUrl = thumbPath
      ? upgradeSafeVideoUrl(`https://${host}${thumbPath}`, PEERTUBE_HOSTS) ?? undefined
      : undefined

    const channel =
      rec.channel && typeof rec.channel === 'object'
        ? (rec.channel as Record<string, unknown>)
        : null
    const credit =
      typeof channel?.displayName === 'string' && channel.displayName.trim()
        ? channel.displayName.trim()
        : host
    const rawDesc =
      typeof rec.truncatedDescription === 'string' && rec.truncatedDescription.trim()
        ? rec.truncatedDescription.trim()
        : typeof rec.description === 'string' && rec.description.trim()
          ? rec.description.trim()
          : `${credit} 开放许可影像短片`
    const published =
      typeof rec.publishedAt === 'string' && /^\d{4}-\d{2}-\d{2}/.test(rec.publishedAt)
        ? rec.publishedAt.slice(0, 10)
        : '2026-12-30'
    const aspect =
      typeof rec.aspectRatio === 'number' && rec.aspectRatio >= 0.5 && rec.aspectRatio <= 2.6
        ? rec.aspectRatio
        : 16 / 9
    const inferredCategory: VideoItemCategory = /music|song|piano|guitar|concert|synth|dance/i.test(
      `${name} ${rawDesc}`,
    )
      ? '音乐'
      : /animat|cartoon|3d|short film/i.test(`${name} ${rawDesc}`)
        ? '动画'
        : defaultCategory

    results.push({
      id,
      title: Array.from(name).slice(0, 48).join(''),
      subtitle: Array.from(rawDesc.replace(/\s+/g, ' ')).slice(0, 110).join(''),
      category: inferredCategory,
      date: published,
      pic: picFromSeed(id),
      duration,
      aspectRatio: aspect,
      coverUrl,
      manifestUrl: `https://${host}/api/v1/videos/${encodeURIComponent(uuid)}`,
      prefersHls: true,
      sourceKey: 'peertube',
      sourceName: `PeerTube · ${host}`,
      credit,
      license: `Creative Commons · ${licenceLabel}`,
      canonicalUrl: `https://${host}/w/${encodeURIComponent(uuid)}`,
      isLive: true,
    })
  }
  return results
}

/** 标准化 SepiaSearch 联邦开放视频检索结果（严格 CC/公有领域 + 非 NSFW + 安全主机校验）。 */
export function normalizeSepiaVideos(
  payload: unknown,
  category: VideoItemCategory,
  limit = 6,
): CatalogVideo[] {
  if (!payload || typeof payload !== 'object') return []
  const rows = (payload as { data?: unknown }).data
  if (!Array.isArray(rows)) return []

  const results: CatalogVideo[] = []
  const seen = new Set<string>()
  for (const item of rows) {
    if (results.length >= limit) break
    if (!item || typeof item !== 'object') continue
    const rec = item as Record<string, unknown>
    if (rec.nsfw === true || rec.isLive === true) continue

    const uuid = typeof rec.uuid === 'string' ? rec.uuid.trim() : ''
    const name = typeof rec.name === 'string' ? rec.name.trim() : ''
    const duration =
      typeof rec.duration === 'number' && Number.isFinite(rec.duration)
        ? Math.round(rec.duration)
        : 0
    if (!uuid || !name || duration < 30 || duration > 900) continue
    if (UNSAFE_TITLE_RE.test(name)) continue

    const licenceObj =
      rec.licence && typeof rec.licence === 'object'
        ? (rec.licence as Record<string, unknown>)
        : null
    const licenceLabel =
      typeof licenceObj?.label === 'string' ? licenceObj.label.trim() : ''
    if (!licenceLabel || !OPEN_CC_LICENCE_RE.test(licenceLabel)) continue

    const account =
      rec.account && typeof rec.account === 'object'
        ? (rec.account as Record<string, unknown>)
        : null
    const channel =
      rec.channel && typeof rec.channel === 'object'
        ? (rec.channel as Record<string, unknown>)
        : null
    const rawHost = account?.host ?? channel?.host
    if (!isSafeFederatedHost(rawHost)) continue
    const host = rawHost.trim().toLowerCase()

    const id = `live_sepiasearch_${stableSlug(`${host}_${uuid}`)}`
    if (seen.has(id)) continue
    seen.add(id)

    const rawThumb =
      typeof rec.previewUrl === 'string'
        ? rec.previewUrl
        : typeof rec.thumbnailUrl === 'string'
          ? rec.thumbnailUrl
          : null
    const coverUrl =
      upgradeSafeVideoUrl(rawThumb, [...SEPIA_PROXY_HOSTS, host]) ?? undefined

    const credit =
      typeof channel?.displayName === 'string' && channel.displayName.trim()
        ? channel.displayName.trim()
        : host
    const rawDesc =
      typeof rec.truncatedDescription === 'string' && rec.truncatedDescription.trim()
        ? rec.truncatedDescription.trim()
        : typeof rec.description === 'string' && rec.description.trim()
          ? rec.description.trim()
          : `${credit} 开放许可短片`
    const published =
      typeof rec.publishedAt === 'string' && /^\d{4}-\d{2}-\d{2}/.test(rec.publishedAt)
        ? rec.publishedAt.slice(0, 10)
        : '2026-12-30'

    results.push({
      id,
      title: Array.from(name).slice(0, 48).join(''),
      subtitle: Array.from(rawDesc.replace(/\s+/g, ' ')).slice(0, 110).join(''),
      category,
      date: published,
      pic: picFromSeed(id),
      duration,
      aspectRatio: 16 / 9,
      coverUrl,
      manifestUrl: `https://${host}/api/v1/videos/${encodeURIComponent(uuid)}`,
      prefersHls: true,
      sourceKey: 'sepiasearch',
      sourceName: `开放影像 · ${host}`,
      credit,
      license: `Creative Commons · ${licenceLabel}`,
      canonicalUrl: `https://${host}/w/${encodeURIComponent(uuid)}`,
      isLive: true,
    })
  }
  return results
}

/**
 * 从 PeerTube / Blender 单条视频详情解析原生自适应 HLS（首选）与分档清晰度流：
 * - 顶层 `files` 为真正的完整渐进式 MP4（`contentType: 'progressive'`），同时过滤 `resolution.id === 0`
 *   的纯音频轨道（Audio only），防止黑屏误播；
 * - 现代 PeerTube v5/v6 的 `streamingPlaylists[].files` 存放的是依赖字节范围索引的 `-fragmented.mp4`
 *   分片容器，绝不可当作 `progressive` 喂给 Android ExoPlayer（会导致时长误判为首个分片 0:04 并卡死），
 *   而应精准映射为同级分档 HLS 媒体清单 `.m3u8`（`contentType: 'hls'`），确保选档与弱网降级均秒开可拖拽。
 */
export function parsePeerTubeDetailStreams(payload: unknown): VideoStreamVariant[] {
  if (!payload || typeof payload !== 'object') return []
  type RawPeerTubeFile = {
    fileUrl?: unknown
    fileDownloadUrl?: unknown
    resolution?: { label?: unknown; id?: unknown }
  }
  const rec = payload as {
    streamingPlaylists?: { playlistUrl?: unknown; files?: RawPeerTubeFile[] }[]
    files?: RawPeerTubeFile[]
  }
  const streams: VideoStreamVariant[] = []
  const hlsRaw = rec.streamingPlaylists?.[0]?.playlistUrl
  const hlsUrl = upgradeSafeVideoUrl(typeof hlsRaw === 'string' ? hlsRaw : null)
  if (hlsUrl) {
    streams.push({ label: '自适应高清', url: hlsUrl, contentType: 'hls' })
  }

  type NormalizedCandidate = {
    url: string
    height: number
    label: string
    contentType: 'hls' | 'progressive'
  }
  const dedupByHeight = new Map<string, NormalizedCandidate>()

  const collectFile = (f: RawPeerTubeFile, fromStreamingPlaylist: boolean) => {
    const rawHeight = typeof f?.resolution?.id === 'number' ? f.resolution.id : -1
    const rawLabel =
      typeof f?.resolution?.label === 'string' && f.resolution.label.trim()
        ? f.resolution.label.trim()
        : ''
    // 严格剔除 PeerTube 的 Audio only（resolution.id === 0）纯音频轨，防止视频播放器黑屏无画面
    if (rawHeight === 0 || /audio\s*only/i.test(rawLabel)) return

    const candidateUrl =
      typeof f?.fileUrl === 'string'
        ? f.fileUrl
        : typeof f?.fileDownloadUrl === 'string'
          ? f.fileDownloadUrl
          : null
    let url = upgradeSafeVideoUrl(candidateUrl)
    if (!url) return

    let contentType: 'hls' | 'progressive' = 'progressive'
    if (/-fragmented\.mp4(\?.*)?$/i.test(url)) {
      if (!fromStreamingPlaylist) return
      // PeerTube HLS 分片容器对应同目录下的单档 `.m3u8` 媒体清单，交给原生 HLS 解复用器按 byte-range 播全片
      url = url.replace(/-fragmented\.mp4(\?.*)?$/i, '.m3u8$1')
      contentType = 'hls'
    } else if (/\.m3u8(\?.*)?$/i.test(url)) {
      contentType = 'hls'
    }

    const height = Number.isSafeInteger(rawHeight) && rawHeight > 0 ? rawHeight : 0
    const label = rawLabel || (height > 0 ? `${height}p` : 'MP4')
    const key = height > 0 ? String(height) : url
    if (!dedupByHeight.has(key)) {
      dedupByHeight.set(key, { url, height, label, contentType })
    }
  }

  // 先采顶层完整 progressive MP4，再补采 streamingPlaylists[].files 的分档 HLS 媒体清单
  if (Array.isArray(rec.files)) {
    for (const f of rec.files) collectFile(f, false)
  }
  if (Array.isArray(rec.streamingPlaylists)) {
    for (const pl of rec.streamingPlaylists) {
      if (Array.isArray(pl?.files)) {
        for (const f of pl.files) collectFile(f, true)
      }
    }
  }

  if (dedupByHeight.size > 0) {
    const rankResolution = (height: number) => {
      if (height <= 0) return 2000
      // 偏好 720p -> 480p -> 360p 作为移动优先回退档位，大于 720p 的高码率排在后面供高网速手选
      if (height <= 720) return Math.abs(720 - height)
      return 1000 + height
    }
    const validFiles = Array.from(dedupByHeight.values()).sort(
      (a, b) => rankResolution(a.height) - rankResolution(b.height),
    )
    // 同时保留最小档，避免 720/480/360 三档截断后，弱网失去唯一可持续的 240p。
    const choices = validFiles.slice(0, 3)
    const lowest = validFiles.filter((file) => file.height > 0 && file.height < 360).at(-1)
    if (lowest && !choices.includes(lowest)) choices.push(lowest)
    for (const file of choices) {
      if (!streams.some((s) => s.url === file.url)) {
        streams.push({ label: file.label, url: file.url, contentType: file.contentType, height: file.height })
      }
    }
  }
  return streams
}

/**
 * 按需解析远端视频的实际播放流列表（NASA collection.json / PeerTube & Blender 详情接口）：
 * - 内存级缓存附带 15 分钟 TTL（防远端 CDN 临时地址过期）；
 * - 并发相同 video.id 自动去重复用在途请求，杜绝重复解析与回调竞态；
 * - 绝不把临时媒体流地址持久化到 SQLite。
 */
const STREAM_CACHE_TTL_MS = 15 * 60 * 1000
const resolvedStreamCache = new Map<string, {
  key: string
  source: VideoSourceKind
  streams: VideoStreamVariant[]
  cachedAt: number
}>()
/** 清单请求由订阅者共同持有，后台让路不能中断已接管的前台播放。 */
type StreamResolution = {
  controller: AbortController
  task: Promise<VideoStreamVariant[]>
  consumers: number
  fetchImpl?: typeof fetch
  source: VideoSourceKind
}

const inFlightStreamResolutions = new Map<string, StreamResolution>()

function streamKey(video: CatalogVideo): string {
  return JSON.stringify([video.sourceKey, video.id, video.manifestUrl])
}

/** 只撤销当前调用方的等待，最后一位退出时才取消实际网络请求。 */
function subscribeResolution(entry: StreamResolution, signal?: AbortSignal) {
  entry.consumers++
  return new Promise<VideoStreamVariant[]>((resolve, reject) => {
    const cancel = () => reject(new Error('视频地址解析已取消'))
    signal?.addEventListener('abort', cancel, { once: true })
    entry.task.then(resolve, reject).finally(() => signal?.removeEventListener('abort', cancel))
  }).finally(() => {
    entry.consumers--
    if (entry.consumers === 0) entry.controller.abort()
  })
}

/** 同一来源、条目和清单地址共享解析，撤回后禁止迟到的响应写回缓存。 */
export async function resolveVideoStreams(
  video: CatalogVideo,
  options?: { signal?: AbortSignal; fetchImpl?: typeof fetch; now?: number },
): Promise<VideoStreamVariant[]> {
  if (options?.signal?.aborted) throw new Error('视频地址解析已取消')
  if (video.sourceKey !== 'sample' && isSourceDisabled(video.sourceKey)) return []
  if (video.streams?.length) return video.streams
  const url = video.manifestUrl
  if (!url) return []
  const key = streamKey(video)
  const cached = resolvedStreamCache.get(video.id)
  if (cached?.key === key && (options?.now ?? Date.now()) - cached.cachedAt < STREAM_CACHE_TTL_MS) {
    return cached.streams
  }
  const existing = inFlightStreamResolutions.get(key)
  if (existing && !existing.controller.signal.aborted && existing.fetchImpl === options?.fetchImpl) {
    return subscribeResolution(existing, options?.signal)
  }
  const controller = new AbortController()
  const task = httpGetJson(url, {
    // 详情接口在高延迟环境可能超过 4.5 秒。前台总预算由会话看门狗约束，只重试早期故障。
    timeoutMs: 9500,
    retries: 1,
    signal: controller.signal,
    fetchImpl: options?.fetchImpl,
  }).then((payload) => {
    if (controller.signal.aborted || inFlightStreamResolutions.get(key)?.controller !== controller) return []
    const streams = video.sourceKey === 'nasa'
      ? parseNasaCollectionStreams(payload)
      : video.sourceKey === 'sample' ? [] : parsePeerTubeDetailStreams(payload)
    if (streams.length > 0) {
      if (resolvedStreamCache.size >= 100) {
        const oldest = resolvedStreamCache.keys().next()
        if (!oldest.done) resolvedStreamCache.delete(oldest.value)
      }
      resolvedStreamCache.set(video.id, {
        key, source: video.sourceKey, streams, cachedAt: options?.now ?? Date.now(),
      })
    }
    return streams
  }).finally(() => {
    if (inFlightStreamResolutions.get(key)?.controller === controller) inFlightStreamResolutions.delete(key)
  })
  const entry: StreamResolution = { controller, task, consumers: 0, source: video.sourceKey, fetchImpl: options?.fetchImpl }
  inFlightStreamResolutions.set(key, entry)
  return subscribeResolution(entry, options?.signal)
}

const activePrefetchControllers = new Set<AbortController>()

/** 立刻中止全部后台低优视频流预解析任务，把全部网络带宽与连接槽位让给前台正在加载的视频播放器。 */
export function abortBackgroundVideoPrefetch(): void {
  for (const controller of activePrefetchControllers) {
    try {
      controller.abort()
    } catch {
      /* ignore */
    }
  }
  activePrefetchControllers.clear()
}

/**
 * 后台静默预解析视频流清单（不下载视频正文，仅提前完成 JSON 清单解析写入 15 分钟内存缓存）：
 * - 在放映列表首屏空闲期预热前 4 条、播放中预热下一部，点开播放即可 0ms 跳过清单网络等待直连首帧；
 * - 严格限制并发度（默认 2），前台起播时可通过 abortBackgroundVideoPrefetch() 立即让路。
 */
export async function prefetchVideoStreams(
  videos: readonly CatalogVideo[],
  options?: {
    limit?: number
    concurrency?: number
    signal?: AbortSignal
    fetchImpl?: typeof fetch
    now?: number
  },
): Promise<number> {
  if (scenario() !== 'normal') return 0
  const limit = Math.max(0, options?.limit ?? 4)
  const concurrency = Math.max(1, Math.min(3, options?.concurrency ?? 2))
  const now = options?.now ?? Date.now()

  const candidates: CatalogVideo[] = []
  for (const video of videos) {
    if (candidates.length >= limit) break
    if (!video.manifestUrl || typeof video.localAsset === 'number') continue
    if (video.streams && video.streams.length > 0) continue
    if (video.sourceKey !== 'sample' && isSourceDisabled(video.sourceKey)) continue
    const cached = resolvedStreamCache.get(video.id)
    if (cached?.key === streamKey(video) && now - cached.cachedAt < STREAM_CACHE_TTL_MS) {
      continue
    }
    candidates.push(video)
  }
  if (candidates.length === 0) return 0

  const localController = new AbortController()
  activePrefetchControllers.add(localController)
  const onExternalAbort = () => localController.abort()
  if (options?.signal) {
    if (options.signal.aborted) localController.abort()
    else options.signal.addEventListener('abort', onExternalAbort, { once: true })
  }

  let cursor = 0
  let resolvedCount = 0
  const worker = async () => {
    while (cursor < candidates.length) {
      if (localController.signal.aborted) return
      const target = candidates[cursor++]
      if (!target) return
      try {
        const list = await resolveVideoStreams(target, {
          signal: localController.signal,
          fetchImpl: options?.fetchImpl,
          now: options?.now,
        })
        if (list.length > 0) resolvedCount++
      } catch {
        /* 预热属于低优尽力而为，失败绝不弹错或记录故障 */
      }
    }
  }
  try {
    await Promise.all(
      Array.from({ length: Math.min(concurrency, candidates.length) }, () => worker()),
    )
    return resolvedCount
  } finally {
    activePrefetchControllers.delete(localController)
    options?.signal?.removeEventListener('abort', onExternalAbort)
  }
}

/** 清空内存级已解析流缓存（测试隔离或撤回源时调用）。 */
export function clearResolvedVideoStreams(sourceKey?: VideoSourceKind): void {
  for (const [key, entry] of inFlightStreamResolutions) {
    if (!sourceKey || sourceKey === entry.source) {
      inFlightStreamResolutions.delete(key)
      entry.controller.abort()
    }
  }
  for (const [id, cached] of resolvedStreamCache) {
    if (!sourceKey || sourceKey === cached.source) resolvedStreamCache.delete(id)
  }
}

type PersistedVideoCache = {
  version: 2
  fetchedAt: number
  items: Omit<CatalogVideo, 'localAsset' | 'streams'>[]
}

function normalizeCategory(raw: unknown): VideoItemCategory {
  return typeof raw === 'string' && VALID_CATEGORIES.has(raw as VideoItemCategory)
    ? (raw as VideoItemCategory)
    : '创意'
}

function parsePersistedCache(raw: string | undefined): PersistedVideoCache | null {
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw) as {
      version?: number
      fetchedAt?: unknown
      items?: unknown
    } | null
    if (!parsed || parsed.version !== 2 || !Array.isArray(parsed.items)) {
      return null
    }
    if (typeof parsed.fetchedAt !== 'number' || !Number.isFinite(parsed.fetchedAt)) return null
    const items = parsed.items
      .filter(
        (item): item is Omit<CatalogVideo, 'localAsset' | 'streams'> =>
          Boolean(
            item &&
              typeof item === 'object' &&
              typeof (item as CatalogVideo).id === 'string' &&
              typeof (item as CatalogVideo).title === 'string' &&
              (item as CatalogVideo).manifestUrl,
          ),
      )
      .map((item) => ({
        ...item,
        category: normalizeCategory(item.category),
      }))
    return { version: 2, fetchedAt: parsed.fetchedAt, items }
  } catch {
    return null
  }
}

function parseResumeList(raw: string | undefined): VideoResumeEntry[] {
  if (!raw) return []
  try {
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed
      .filter(
        (e): e is VideoResumeEntry =>
          Boolean(
            e &&
              typeof e.id === 'string' &&
              typeof e.positionSec === 'number' &&
              Number.isFinite(e.positionSec) &&
              typeof e.durationSec === 'number' &&
              Number.isFinite(e.durationSec),
          ),
      )
      .slice(0, MAX_RESUME_ENTRIES)
  } catch {
    return []
  }
}

function parseSnapshotList(raw: string | undefined, max: number): VideoSnapshot[] {
  if (!raw) return []
  try {
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed
      .filter(
        (e): e is VideoSnapshot =>
          Boolean(e && typeof e.id === 'string' && typeof e.title === 'string'),
      )
      .map((e) => ({ ...e, category: normalizeCategory(e.category) }))
      .slice(0, max)
  } catch {
    return []
  }
}

type VideoCatalogState = {
  offlineSamples: CatalogVideo[]
  liveVideos: CatalogVideo[]
  searchResults: CatalogVideo[]
  fetchedAt: number | null
  refreshing: boolean
  lastError: boolean
  resumes: VideoResumeEntry[]
  favorites: VideoFavoriteSnapshot[]
  watchHistory: VideoWatchEntry[]
}

const initialCache = readJsonPref(VIDEO_CACHE_KEY, parsePersistedCache)

export const useVideoCatalog = create<VideoCatalogState>(() => ({
  offlineSamples: [],
  liveVideos: initialCache?.items ?? [],
  searchResults: [],
  fetchedAt: initialCache?.fetchedAt ?? null,
  refreshing: false,
  lastError: false,
  resumes: readJsonPref(VIDEO_RESUME_KEY, parseResumeList),
  favorites: readJsonPref(VIDEO_FAVORITES_KEY, (raw) =>
    parseSnapshotList(raw, MAX_FAVORITE_VIDEOS),
  ),
  watchHistory: readJsonPref(VIDEO_HISTORY_KEY, (raw) =>
    parseSnapshotList(raw, MAX_WATCH_HISTORY),
  ),
}))

/** 注册内置离线演示片（在模块启动时注入一次，避免在纯 Node 测试中强依赖 Metro require）。 */
export function registerOfflineSampleVideos(samples: CatalogVideo[]): void {
  useVideoCatalog.setState({ offlineSamples: samples })
}

const NASA_QUERY_POOLS = [
  ['earth timelapse', 'james webb nebula', 'aurora horizon'],
  ['international space station earth', 'mars rover perseverance', 'rocket launch night'],
  ['apollo moonwalk', 'earth ocean clouds', 'artemis launch pad'],
] as const

const SEPIA_QUERY_POOLS: readonly (readonly {
  q: string
  category: VideoItemCategory
}[])[] = [
  [
    { q: 'nature timelapse', category: '自然' },
    { q: 'animation short film', category: '动画' },
    { q: 'music live session', category: '音乐' },
  ],
  [
    { q: 'ocean sunset timelapse', category: '自然' },
    { q: '3d animation short', category: '动画' },
    { q: 'acoustic piano music', category: '音乐' },
  ],
]

let batchRound = 0
let refreshGeneration = 0
let inFlightVideoRefresh: Promise<boolean> | null = null

/** 并行拉取 Blender + NASA + SepiaSearch + PeerTube 多源开放视频目录（代次守卫防止旧批次覆盖新批次）。 */
export async function refreshVideoCatalog(
  force = false,
  options?: { now?: number; fetchImpl?: typeof fetch; signal?: AbortSignal },
): Promise<boolean> {
  if (scenario() !== 'normal') return false
  const now = options?.now ?? Date.now()
  const state = useVideoCatalog.getState()
  if (
    !force &&
    state.fetchedAt !== null &&
    state.liveVideos.length > 0 &&
    now - state.fetchedAt >= 0 &&
    now - state.fetchedAt < VIDEO_CACHE_TTL_MS
  ) {
    return true
  }
  if (inFlightVideoRefresh && !force) return inFlightVideoRefresh

  if (force) batchRound++
  const myGen = ++refreshGeneration
  const nasaPool = NASA_QUERY_POOLS[batchRound % NASA_QUERY_POOLS.length]
  const sepiaPool = SEPIA_QUERY_POOLS[batchRound % SEPIA_QUERY_POOLS.length]
  const ptOffset = (batchRound % 3) * 4

  useVideoCatalog.setState({ refreshing: true, lastError: false })
  const task = (async () => {
    try {
      const fetchImpl = options?.fetchImpl
      const signal = options?.signal
      const reqOpts = { timeoutMs: 7500, retries: 1, signal, fetchImpl }

      const [
        blenderMoviesRes,
        nasa0Res,
        nasa1Res,
        nasa2Res,
        sepia0Res,
        sepia1Res,
        sepia2Res,
        framatubeRes,
        tilvidsRes,
        spectraRes,
      ] = await Promise.allSettled([
        isSourceDisabled('blender')
          ? Promise.resolve(null)
          : httpGetJson(
              `https://video.blender.org/api/v1/video-channels/blender_open_movies/videos?count=10&start=${(batchRound % 2) * 3}&sort=-views`,
              reqOpts,
            ),
        isSourceDisabled('nasa')
          ? Promise.resolve(null)
          : httpGetJson(
              `https://images-api.nasa.gov/search?q=${encodeURIComponent(nasaPool[0])}&media_type=video&page_size=5`,
              reqOpts,
            ),
        isSourceDisabled('nasa')
          ? Promise.resolve(null)
          : httpGetJson(
              `https://images-api.nasa.gov/search?q=${encodeURIComponent(nasaPool[1])}&media_type=video&page_size=5`,
              reqOpts,
            ),
        isSourceDisabled('nasa')
          ? Promise.resolve(null)
          : httpGetJson(
              `https://images-api.nasa.gov/search?q=${encodeURIComponent(nasaPool[2])}&media_type=video&page_size=4`,
              reqOpts,
            ),
        isSourceDisabled('sepiasearch')
          ? Promise.resolve(null)
          : httpGetJson(
              `https://sepiasearch.org/api/v1/search/videos?search=${encodeURIComponent(sepiaPool[0].q)}&count=5&nsfw=false&licenceOneOf=1&licenceOneOf=2&licenceOneOf=7&durationMin=30&durationMax=900`,
              reqOpts,
            ),
        isSourceDisabled('sepiasearch')
          ? Promise.resolve(null)
          : httpGetJson(
              `https://sepiasearch.org/api/v1/search/videos?search=${encodeURIComponent(sepiaPool[1].q)}&count=5&nsfw=false&licenceOneOf=1&licenceOneOf=2&licenceOneOf=7&durationMin=30&durationMax=900`,
              reqOpts,
            ),
        isSourceDisabled('sepiasearch')
          ? Promise.resolve(null)
          : httpGetJson(
              `https://sepiasearch.org/api/v1/search/videos?search=${encodeURIComponent(sepiaPool[2].q)}&count=5&nsfw=false&licenceOneOf=1&licenceOneOf=2&licenceOneOf=7&durationMin=30&durationMax=900`,
              reqOpts,
            ),
        isSourceDisabled('peertube')
          ? Promise.resolve(null)
          : httpGetJson(
              `https://framatube.org/api/v1/videos?count=5&start=${ptOffset}&sort=-views&nsfw=false`,
              reqOpts,
            ),
        isSourceDisabled('peertube')
          ? Promise.resolve(null)
          : httpGetJson(
              `https://tilvids.com/api/v1/videos?count=5&start=${ptOffset}&sort=-views&nsfw=false`,
              reqOpts,
            ),
        isSourceDisabled('peertube')
          ? Promise.resolve(null)
          : httpGetJson(
              `https://spectra.video/api/v1/videos?count=5&start=${ptOffset}&sort=-views&nsfw=false`,
              reqOpts,
            ),
      ])

      // 按桶交错合并，确保「全部」视图开屏即可同时呈现动画、宇宙、自然、音乐与创意多元内容
      const buckets: CatalogVideo[][] = []
      if (!isSourceDisabled('blender') && blenderMoviesRes.status === 'fulfilled' && blenderMoviesRes.value) {
        buckets.push(normalizeBlenderVideos(blenderMoviesRes.value, 8))
      }
      if (!isSourceDisabled('nasa')) {
        const nasaItems: CatalogVideo[] = []
        if (nasa0Res.status === 'fulfilled' && nasa0Res.value) {
          nasaItems.push(...normalizeNasaVideos(nasa0Res.value, 5))
        }
        if (nasa1Res.status === 'fulfilled' && nasa1Res.value) {
          nasaItems.push(...normalizeNasaVideos(nasa1Res.value, 5))
        }
        if (nasa2Res.status === 'fulfilled' && nasa2Res.value) {
          nasaItems.push(...normalizeNasaVideos(nasa2Res.value, 4))
        }
        if (nasaItems.length) buckets.push(nasaItems)
      }
      if (!isSourceDisabled('sepiasearch')) {
        if (sepia0Res.status === 'fulfilled' && sepia0Res.value) {
          buckets.push(normalizeSepiaVideos(sepia0Res.value, sepiaPool[0].category, 4))
        }
        if (sepia1Res.status === 'fulfilled' && sepia1Res.value) {
          buckets.push(normalizeSepiaVideos(sepia1Res.value, sepiaPool[1].category, 4))
        }
        if (sepia2Res.status === 'fulfilled' && sepia2Res.value) {
          buckets.push(normalizeSepiaVideos(sepia2Res.value, sepiaPool[2].category, 4))
        }
      }
      if (!isSourceDisabled('peertube')) {
        const ptItems: CatalogVideo[] = []
        if (framatubeRes.status === 'fulfilled' && framatubeRes.value) {
          ptItems.push(...normalizePeerTubeVideos(framatubeRes.value, 'framatube.org', 4, '创意'))
        }
        if (tilvidsRes.status === 'fulfilled' && tilvidsRes.value) {
          ptItems.push(...normalizePeerTubeVideos(tilvidsRes.value, 'tilvids.com', 4, '创意'))
        }
        if (spectraRes.status === 'fulfilled' && spectraRes.value) {
          ptItems.push(...normalizePeerTubeVideos(spectraRes.value, 'spectra.video', 4, '音乐'))
        }
        if (ptItems.length) buckets.push(ptItems)
      }

      const merged: CatalogVideo[] = []
      const seen = new Set<string>()
      const maxLen = buckets.reduce((m, b) => Math.max(m, b.length), 0)
      for (let i = 0; i < maxLen; i++) {
        for (const bucket of buckets) {
          const item = bucket[i]
          if (item && !seen.has(item.id)) {
            seen.add(item.id)
            merged.push(item)
          }
        }
      }

      if (myGen !== refreshGeneration) return false
      if (merged.length > 0) {
        const persisted: PersistedVideoCache = {
          version: 2,
          fetchedAt: now,
          items: merged.map(({ localAsset: _a, streams: _s, ...rest }) => rest),
        }
        if (!writeJsonPref(VIDEO_CACHE_KEY, persisted)) {
          recordFault('videoCache')
        }
        useVideoCatalog.setState({
          liveVideos: merged,
          fetchedAt: now,
          refreshing: false,
          lastError: false,
        })
        return true
      }
      useVideoCatalog.setState({ refreshing: false, lastError: true })
      return false
    } catch {
      if (myGen !== refreshGeneration) return false
      recordFault('videoSource')
      useVideoCatalog.setState({ refreshing: false, lastError: true })
      return false
    } finally {
      if (myGen === refreshGeneration) inFlightVideoRefresh = null
    }
  })()

  inFlightVideoRefresh = task
  return task
}

/** 全网实时检索开放视频（并行查询 NASA 影像库与 SepiaSearch CC 开放联邦索引）。 */
export async function searchRemoteVideos(
  rawQuery: string,
  options?: { signal?: AbortSignal; fetchImpl?: typeof fetch },
): Promise<CatalogVideo[]> {
  const q = rawQuery.trim()
  if (!q || scenario() !== 'normal') return []
  const reqOpts = {
    timeoutMs: 8000,
    retries: 1,
    signal: options?.signal,
    fetchImpl: options?.fetchImpl,
  }
  const [sepiaRes, nasaRes] = await Promise.allSettled([
    isSourceDisabled('sepiasearch')
      ? Promise.resolve(null)
      : httpGetJson(
          `https://sepiasearch.org/api/v1/search/videos?search=${encodeURIComponent(q)}&count=12&nsfw=false&licenceOneOf=1&licenceOneOf=2&licenceOneOf=7&durationMin=20&durationMax=1200`,
          reqOpts,
        ),
    isSourceDisabled('nasa')
      ? Promise.resolve(null)
      : httpGetJson(
          `https://images-api.nasa.gov/search?q=${encodeURIComponent(q)}&media_type=video&page_size=8`,
          reqOpts,
        ),
  ])

  const merged: CatalogVideo[] = []
  const seen = new Set<string>()
  const push = (list: CatalogVideo[]) => {
    for (const item of list) {
      if (!seen.has(item.id)) {
        seen.add(item.id)
        merged.push(item)
      }
    }
  }
  if (!isSourceDisabled('sepiasearch') && sepiaRes.status === 'fulfilled' && sepiaRes.value) {
    push(normalizeSepiaVideos(sepiaRes.value, '创意', 12))
  }
  if (!isSourceDisabled('nasa') && nasaRes.status === 'fulfilled' && nasaRes.value) {
    push(normalizeNasaVideos(nasaRes.value, 8))
  }
  if (merged.length > 0) {
    const prev = useVideoCatalog.getState().searchResults
    const nextCache = [...merged, ...prev.filter((p) => !seen.has(p.id))].slice(0, 60)
    useVideoCatalog.setState({ searchResults: nextCache })
  }
  return merged
}

/** 获取当前可见视频列表（尊重离线/空态演练与运行期源撤回）。 */
export function visibleVideos(state: VideoCatalogState): CatalogVideo[] {
  const mode = scenario()
  if (mode === 'empty' || mode === 'error') return []
  const allowedLive =
    mode === 'offline'
      ? []
      : state.liveVideos.filter((v) =>
          v.sourceKey === 'sample' ? true : !isSourceDisabled(v.sourceKey),
        )
  return [...allowedLive, ...state.offlineSamples]
}

/** 按稳定 ID 在指定目录状态快照内查找视频（供组件 useMemo 精确声明依赖，零闭包漂移）。 */
export function findVideoInState(
  state: VideoCatalogState,
  id: string | undefined,
): CatalogVideo | undefined {
  if (!id) return undefined
  const hit =
    state.liveVideos.find((v) => v.id === id) ??
    state.searchResults.find((v) => v.id === id) ??
    state.offlineSamples.find((v) => v.id === id)
  if (hit) {
    if (hit.sourceKey !== 'sample' && isSourceDisabled(hit.sourceKey)) return undefined
    return hit
  }
  const snap =
    state.favorites.find((f) => f.id === id) ??
    state.watchHistory.find((h) => h.id === id)
  if (!snap) return undefined
  if (snap.sourceKey !== 'sample' && isSourceDisabled(snap.sourceKey)) return undefined
  if (snap.sourceKey === 'sample') {
    const sample = state.offlineSamples.find((s) => s.id === snap.id)
    if (sample) return sample
  }
  return { ...snap, isLive: snap.sourceKey !== 'sample' }
}

/** 按稳定 ID 查找视频（依次匹配当前目录、检索结果、内置样片、收藏快照与观看足迹）。 */
export function findVideoById(id: string | undefined): CatalogVideo | undefined {
  return findVideoInState(useVideoCatalog.getState(), id)
}

/** 写入或清理单条视频的续播进度（超过 95% 或不足 2 秒不留存，最多保留 30 条）。 */
export function saveVideoResume(
  id: string,
  positionSec: number,
  durationSec: number,
): void {
  if (!id || !Number.isFinite(positionSec) || positionSec < 0) return
  const prev = useVideoCatalog.getState().resumes
  const filtered = prev.filter((item) => item.id !== id)
  const nearEnd = durationSec > 0 && positionSec / durationSec >= 0.95
  const next =
    nearEnd || positionSec < 2
      ? filtered
      : [
          {
            id,
            positionSec: Math.floor(positionSec),
            durationSec: Math.max(0, Math.round(durationSec)),
            updatedAt: Date.now(),
          },
          ...filtered,
        ].slice(0, MAX_RESUME_ENTRIES)
  if (!writeJsonPref(VIDEO_RESUME_KEY, next)) {
    recordFault('videoCache')
    return
  }
  useVideoCatalog.setState({ resumes: next })
}

/** 读取单条视频的上次续播位置（秒）。 */
export function getVideoResume(id: string): number {
  const hit = useVideoCatalog.getState().resumes.find((r) => r.id === id)
  return hit ? hit.positionSec : 0
}

/** 从「继续观看」中移除单条视频续播记录（保留其他续播与全部收藏）。 */
export function removeVideoResume(id: string): boolean {
  if (!id) return false
  const prev = useVideoCatalog.getState().resumes
  const next = prev.filter((item) => item.id !== id)
  if (next.length === prev.length) return true
  if (!writeJsonPref(VIDEO_RESUME_KEY, next)) {
    recordFault('videoCache')
    return false
  }
  useVideoCatalog.setState({ resumes: next })
  return true
}

/** 记录实际起播的视频观看足迹（重复观看置顶，最多保留 30 条，仅存公开展示快照）。 */
export function recordVideoWatch(video: CatalogVideo): boolean {
  if (!video?.id) return false
  const prev = useVideoCatalog.getState().watchHistory
  if (prev[0]?.id === video.id) return true
  const rest = prev.filter((item) => item.id !== video.id)
  const next = [toVideoSnapshot(video, Date.now()), ...rest].slice(0, MAX_WATCH_HISTORY)
  if (!writeJsonPref(VIDEO_HISTORY_KEY, next)) {
    recordFault('videoCache')
    return false
  }
  useVideoCatalog.setState({ watchHistory: next })
  return true
}

/** 清空全部视频续播进度（测试或清理使用）。 */
export function clearVideoResumes(): boolean {
  if (!writeJsonPref(VIDEO_RESUME_KEY, [])) {
    recordFault('videoCache')
    return false
  }
  useVideoCatalog.setState({ resumes: [] })
  return true
}

/** 清空全部视频观看足迹（不影响收藏）。 */
export function clearVideoWatchHistory(): boolean {
  if (!writeJsonPref(VIDEO_HISTORY_KEY, [])) {
    recordFault('videoCache')
    return false
  }
  useVideoCatalog.setState({ watchHistory: [] })
  return true
}

/** 同步清空视频观看足迹与续播进度（供「设置 → 清空最近记录」统一调用，保留所有收藏）。 */
export function clearAllVideoActivity(): boolean {
  const ok1 = clearVideoWatchHistory()
  const ok2 = clearVideoResumes()
  return ok1 && ok2
}

/** 收藏或取消收藏指定视频，持久化至 preferences 的 videoFavorites（零 schema 风险）。 */
export function toggleVideoFavorite(video: CatalogVideo): boolean {
  const prev = useVideoCatalog.getState().favorites
  const exists = prev.some((item) => item.id === video.id)
  const next = exists
    ? prev.filter((item) => item.id !== video.id)
    : [toVideoSnapshot(video, Date.now()), ...prev].slice(0, MAX_FAVORITE_VIDEOS)
  if (!writeJsonPref(VIDEO_FAVORITES_KEY, next)) {
    recordFault('videoCache')
    return exists
  }
  useVideoCatalog.setState({ favorites: next })
  return !exists
}

/** 从收藏移除指定 ID 的短片（返回被移除的快照以便「我的收藏」5 秒撤销恢复）。 */
export function removeVideoFavorite(id: string): VideoFavoriteSnapshot | null {
  const prev = useVideoCatalog.getState().favorites
  const target = prev.find((item) => item.id === id)
  if (!target) return null
  const next = prev.filter((item) => item.id !== id)
  if (!writeJsonPref(VIDEO_FAVORITES_KEY, next)) {
    recordFault('videoCache')
    return null
  }
  useVideoCatalog.setState({ favorites: next })
  return target
}

/** 恢复刚移除的视频收藏快照（保留原收藏顺序，供 5 秒撤销按钮使用）。 */
export function restoreVideoFavorite(snapshot: VideoFavoriteSnapshot): boolean {
  const prev = useVideoCatalog.getState().favorites
  if (prev.some((item) => item.id === snapshot.id)) return true
  const next = [snapshot, ...prev]
    .sort((a, b) => b.addedAt - a.addedAt)
    .slice(0, MAX_FAVORITE_VIDEOS)
  if (!writeJsonPref(VIDEO_FAVORITES_KEY, next)) {
    recordFault('videoCache')
    return false
  }
  useVideoCatalog.setState({ favorites: next })
  return true
}

/** 汇总当前视频目录中活跃的开放来源名称（供设置页同步状态透明展示）。 */
export function activeVideoSourceNames(state: VideoCatalogState): string[] {
  const names = new Set<string>()
  for (const item of state.liveVideos) {
    if (item.sourceKey === 'blender') names.add('Blender 开源动画馆')
    else if (item.sourceKey === 'nasa') names.add('NASA 开放影像馆')
    else if (item.sourceKey === 'sepiasearch') names.add('SepiaSearch 开放索引')
    else if (item.sourceKey === 'peertube') names.add('PeerTube 开放短片')
  }
  return Array.from(names)
}

/** 监听运行期数据源撤回，立即清理被禁源的内存流缓存。 */
subscribeSourceRights((source, disabled) => {
  if (
    disabled &&
    (source === 'nasa' ||
      source === 'blender' ||
      source === 'peertube' ||
      source === 'sepiasearch')
  ) {
    clearResolvedVideoStreams(source)
  }
})
