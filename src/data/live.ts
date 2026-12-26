/**
 * 全站活数据统一状态中心（缓存持久化 + 离线降级 + 远端收藏快照）
 *
 * 架构边界：
 * 1. 启动时先同步恢复 SQLite preferences 中的 `liveCache` 与 `remoteSnapshots`，
 *    确保首屏零闪烁，并在后台按代次发起无密钥实时数据拉取；
 * 2. 任意上游失败或设备离线时，自动回落至最近有效缓存或内置 4 期本地样板，绝不呈现白屏；
 * 3. 用户收藏远端壁纸/文章/曲目时仅落盘轻量元数据快照（音乐只存 audiusId，不存任何签名或过期链接），
 *    即使次日换期或离线仍可在「我的收藏」完整回看与定位；
 * 4. 严格尊重场景演练（offline / empty / error / loading / limited / withdrawn / audio），不破坏既有 QA 闭环。
 */
import { useMemo } from 'react'
import { create } from 'zustand'
import { art, articles as sampleArticles, photos as samplePhotos, tracks as sampleTracks } from './catalog'
import { editions as sampleEditions, editionTracks as sampleEditionTracks } from './editions'
import { type Kind } from './library'
import { readJsonPref, writeJsonPref } from './storage'
import { setRemoteTracks, type RemoteTrack } from './localTracks'
import {
  buildAudiusStreamUrl,
  buildCuratedEditions,
  editionSlot,
  fetchAllLiveSources,
  parseContentPrefs,
  rankPhotosByMood,
  shouldShowSkeleton,
  todayDateKey,
  type ArticleSourceKey,
  type CatalogArticle,
  type CatalogPhoto,
  type ContentPreferences,
  type CuratedEdition,
  type LiveFetchReport,
  type LiveSourceState,
  type LiveTrack,
  type MusicVibe,
  type WallpaperMood,
} from './liveSources'
import { useRecents } from './visits'
import { validId as isSafeId } from './rules'
import { cleanFeedArticle } from './rss'
import { scenario } from './scenarios'

export {
  shouldShowSkeleton,
  type ArticleSourceKey,
  type ContentPreferences,
  type LiveSourceState,
  type MusicVibe,
  type WallpaperMood,
}

type StoredTrackSnapshot = Omit<LiveTrack, 'streamUrl' | 'isRemote'>

type RemoteSnapshotStore = {
  photos: Record<string, CatalogPhoto>
  articles: Record<string, CatalogArticle>
  tracks: Record<string, StoredTrackSnapshot>
}

type PersistedLiveCache = {
  version: 1
  fetchedAt: number
  dateKey: string
  photos: CatalogPhoto[]
  articles: CatalogArticle[]
  tracks: StoredTrackSnapshot[]
  sources: {
    photos: string[]
    articles: string[]
    tracks: string[]
  }
}

type LiveState = {
  sourceState: LiveSourceState
  refreshing: boolean
  fetchedAt: number | null
  dateKey: string
  slotIndex: 0 | 1 | 2 | 3
  livePhotos: CatalogPhoto[]
  liveArticles: CatalogArticle[]
  liveTracks: LiveTrack[]
  sources: {
    photos: string[]
    articles: string[]
    tracks: string[]
  }
  snapshots: RemoteSnapshotStore
  prefs: ContentPreferences
  exploreOffset: number
  lastError: boolean
}

const SAMPLE_COVER_TITLES = ['雨夜电车', '落日标本', '一片叶子', '唱片侧面'] as const
const FALLBACK_EDITIONS = sampleEditions.map((e, i) => ({
  ...e,
  coverTitle: SAMPLE_COVER_TITLES[i] ?? '随身画报',
}))

const MAX_SNAPSHOTS_PER_KIND = 100
const CACHE_TTL_MS = 30 * 60 * 1000

const emptySnapshots = (): RemoteSnapshotStore => ({
  photos: {},
  articles: {},
  tracks: {},
})

function hydrateTrack(raw: StoredTrackSnapshot): LiveTrack {
  return {
    ...raw,
    streamUrl: buildAudiusStreamUrl(raw.audiusId),
    isRemote: true,
  }
}

function stripTrackForStorage(track: LiveTrack): StoredTrackSnapshot {
  // 仅保存稳定标识与展示元数据，播放直链由 audiusId 在运行时拼接
  const { streamUrl: _stream, isRemote: _remote, ...rest } = track
  return rest
}

function parseSnapshots(raw: string | undefined): RemoteSnapshotStore {
  if (!raw) return emptySnapshots()
  try {
    const parsed = JSON.parse(raw) as Partial<RemoteSnapshotStore> | null
    if (!parsed || typeof parsed !== 'object') return emptySnapshots()
    const out = emptySnapshots()
    if (parsed.photos && typeof parsed.photos === 'object') {
      for (const [k, v] of Object.entries(parsed.photos)) {
        if (isSafeId(k) && v && typeof v === 'object' && typeof v.title === 'string') {
          out.photos[k] = v
        }
      }
    }
    if (parsed.articles && typeof parsed.articles === 'object') {
      for (const [k, v] of Object.entries(parsed.articles)) {
        if (isSafeId(k) && v && typeof v === 'object' && typeof v.title === 'string') {
          out.articles[k] = cleanFeedArticle(v)
        }
      }
    }
    if (parsed.tracks && typeof parsed.tracks === 'object') {
      for (const [k, v] of Object.entries(parsed.tracks)) {
        if (
          isSafeId(k) &&
          v &&
          typeof v === 'object' &&
          typeof v.title === 'string' &&
          typeof v.audiusId === 'string' &&
          v.audiusId.length > 0
        ) {
          out.tracks[k] = v
        }
      }
    }
    return out
  } catch {
    return emptySnapshots()
  }
}

function parseLiveCache(raw: string | undefined): PersistedLiveCache | null {
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw) as Partial<PersistedLiveCache> | null
    if (!parsed || typeof parsed !== 'object' || parsed.version !== 1) return null
    if (!Array.isArray(parsed.photos) || !Array.isArray(parsed.articles) || !Array.isArray(parsed.tracks)) {
      return null
    }
    return {
      version: 1,
      fetchedAt: typeof parsed.fetchedAt === 'number' ? parsed.fetchedAt : Date.now(),
      dateKey: typeof parsed.dateKey === 'string' ? parsed.dateKey : todayDateKey(),
      photos: parsed.photos.filter((p) => p && isSafeId(p.id) && typeof p.title === 'string'),
      articles: parsed.articles.filter((a) => a && isSafeId(a.id) && typeof a.title === 'string').map(cleanFeedArticle),
      tracks: parsed.tracks.filter(
        (t) => t && isSafeId(t.id) && typeof t.title === 'string' && typeof t.audiusId === 'string',
      ),
      sources: {
        photos: Array.isArray(parsed.sources?.photos) ? parsed.sources.photos : [],
        articles: Array.isArray(parsed.sources?.articles) ? parsed.sources.articles : [],
        tracks: Array.isArray(parsed.sources?.tracks) ? parsed.sources.tracks : [],
      },
    }
  } catch {
    return null
  }
}

function syncRemoteTracksRegistry(
  liveTracks: readonly LiveTrack[],
  snapshots: RemoteSnapshotStore,
) {
  const map = new Map<string, RemoteTrack>()
  for (const t of liveTracks) map.set(t.id, t)
  for (const snap of Object.values(snapshots.tracks)) {
    if (!map.has(snap.id)) map.set(snap.id, hydrateTrack(snap))
  }
  setRemoteTracks(Array.from(map.values()))
}

function createInitialState(): LiveState {
  const snapshots = readJsonPref('remoteSnapshots', parseSnapshots)
  const cached = readJsonPref('liveCache', parseLiveCache)
  const prefs = readJsonPref('contentPrefs', parseContentPrefs)
  const liveTracks = (cached?.tracks ?? []).map(hydrateTrack)
  syncRemoteTracksRegistry(liveTracks, snapshots)

  const hasCached = Boolean(
    cached && (cached.photos.length || cached.articles.length || cached.tracks.length),
  )

  return {
    sourceState: hasCached ? 'cached' : 'fallback',
    refreshing: false,
    fetchedAt: cached?.fetchedAt ?? null,
    dateKey: cached?.dateKey ?? todayDateKey(),
    slotIndex: editionSlot(),
    livePhotos: rankPhotosByMood(cached?.photos ?? [], prefs.wallpaperMood),
    liveArticles: cached?.articles ?? [],
    liveTracks,
    sources: cached?.sources ?? { photos: [], articles: [], tracks: [] },
    snapshots,
    prefs,
    exploreOffset: 0,
    lastError: false,
  }
}

export const useLiveStore = create<LiveState>(() => createInitialState())

let requestGeneration = 0
let inFlight: Promise<boolean> | null = null

function persistLiveCache(report: LiveFetchReport) {
  const payload: PersistedLiveCache = {
    version: 1,
    fetchedAt: report.fetchedAt,
    dateKey: report.dateKey,
    photos: report.photos.slice(0, 24),
    articles: report.articles.slice(0, 24),
    tracks: report.tracks.slice(0, 16).map(stripTrackForStorage),
    sources: report.sources,
  }
  writeJsonPref('liveCache', payload)
}

function persistSnapshots(snapshots: RemoteSnapshotStore) {
  writeJsonPref('remoteSnapshots', snapshots)
}

function trimMap<T>(record: Record<string, T>): Record<string, T> {
  const entries = Object.entries(record)
  if (entries.length <= MAX_SNAPSHOTS_PER_KIND) return record
  return Object.fromEntries(entries.slice(entries.length - MAX_SNAPSHOTS_PER_KIND))
}

/**
 * 主动或后台刷新实时开放数据源。
 * 使用代次号保护，避免多次触发或离线演练期间迟到响应覆盖最新状态。
 * @param force 强制忽略 30 分钟缓存窗口立即拉取。
 * @param rotateSeed 为 true 时递增探索翻页偏移（用于「换一批」发现新壁纸）。
 */
export async function refreshLiveContent(
  force = false,
  rotateSeed = false,
): Promise<boolean> {
  if (scenario() === 'offline') return false
  const current = useLiveStore.getState()
  const now = Date.now()
  const currentSlot = editionSlot(now)
  const sameDay = current.dateKey === todayDateKey(now)
  const sameSlot = current.slotIndex === currentSlot
  if (
    !force &&
    !rotateSeed &&
    current.sourceState === 'live' &&
    sameDay &&
    sameSlot &&
    current.fetchedAt &&
    now - current.fetchedAt < CACHE_TTL_MS
  ) {
    return true
  }
  if (inFlight && !force && !rotateSeed) return inFlight

  const nextOffset = rotateSeed
    ? (current.exploreOffset + 1) % 28
    : current.exploreOffset
  const token = ++requestGeneration
  useLiveStore.setState({
    refreshing: true,
    lastError: false,
    slotIndex: currentSlot,
    exploreOffset: nextOffset,
  })

  const task = (async () => {
    try {
      const activePrefs = useLiveStore.getState().prefs
      const report = await fetchAllLiveSources(Date.now(), {
        prefs: activePrefs,
        pageOffset: nextOffset,
      })
      if (token !== requestGeneration) return false
      const gotAny =
        report.photos.length > 0 ||
        report.articles.length > 0 ||
        report.tracks.length > 0

      if (!gotAny) {
        useLiveStore.setState({ refreshing: false, lastError: true })
        return false
      }

      const prev = useLiveStore.getState()
      // 单域临时失败时保留该域上一次的缓存内容，其余成功域立即更新
      const nextPhotos = report.photos.length ? report.photos : prev.livePhotos
      const nextArticles = report.articles.length ? report.articles : prev.liveArticles
      const nextTracks = report.tracks.length ? report.tracks : prev.liveTracks
      const nextSources = {
        photos: report.sources.photos.length ? report.sources.photos : prev.sources.photos,
        articles: report.sources.articles.length ? report.sources.articles : prev.sources.articles,
        tracks: report.sources.tracks.length ? report.sources.tracks : prev.sources.tracks,
      }

      syncRemoteTracksRegistry(nextTracks, prev.snapshots)
      persistLiveCache({
        ...report,
        photos: nextPhotos,
        articles: nextArticles,
        tracks: nextTracks,
        sources: nextSources,
      })

      useLiveStore.setState({
        sourceState: 'live',
        refreshing: false,
        fetchedAt: report.fetchedAt,
        dateKey: report.dateKey,
        livePhotos: nextPhotos,
        liveArticles: nextArticles,
        liveTracks: nextTracks,
        sources: nextSources,
        lastError: false,
      })
      return true
    } catch {
      if (token === requestGeneration) {
        useLiveStore.setState({ refreshing: false, lastError: true })
      }
      return false
    } finally {
      if (token === requestGeneration) inFlight = null
    }
  })()

  inFlight = task
  return task
}

/** 收藏远端活数据条目时同步记录轻量元数据快照，防止次日换期或离线后「我的收藏」丢失标题与封面。 */
export function rememberRemoteFavorite(kind: Kind, id: string): void {
  const state = useLiveStore.getState()
  if (kind === 'photos') {
    const found = state.livePhotos.find((p) => p.id === id)
    if (!found) return
    const next: RemoteSnapshotStore = {
      ...state.snapshots,
      photos: trimMap({ ...state.snapshots.photos, [id]: found }),
    }
    useLiveStore.setState({ snapshots: next })
    persistSnapshots(next)
    return
  }
  if (kind === 'articles') {
    const found = state.liveArticles.find((a) => a.id === id)
    if (!found) return
    const next: RemoteSnapshotStore = {
      ...state.snapshots,
      articles: trimMap({ ...state.snapshots.articles, [id]: found }),
    }
    useLiveStore.setState({ snapshots: next })
    persistSnapshots(next)
    return
  }
  if (kind === 'tracks') {
    const found = state.liveTracks.find((t) => t.id === id)
    if (!found) return
    const next: RemoteSnapshotStore = {
      ...state.snapshots,
      tracks: trimMap({
        ...state.snapshots.tracks,
        [id]: stripTrackForStorage(found),
      }),
    }
    syncRemoteTracksRegistry(state.liveTracks, next)
    useLiveStore.setState({ snapshots: next })
    persistSnapshots(next)
  }
}

/** 统一解析壁纸展示源：优先使用远端 HTTPS 预览地址，缺省回落内置画报图集。 */
export function photoSource(photo: {
  pic: number
  imageUrl?: string
}): number | { uri: string } {
  if (photo.imageUrl && photo.imageUrl.startsWith('https://')) {
    return { uri: photo.imageUrl }
  }
  return art[photo.pic % art.length]
}

/** 统一解析壁纸原图保存源：优先使用远端高清 downloadUrl/imageUrl，缺省回落内置资源编号。 */
export function photoDownloadSource(photo: {
  pic: number
  downloadUrl?: string
  imageUrl?: string
}): number | { uri: string } {
  const url = photo.downloadUrl ?? photo.imageUrl
  if (url && url.startsWith('https://')) {
    return { uri: url }
  }
  return art[photo.pic % art.length]
}

/** 统一解析文章/随笔封面源：支持本地自定义封面 file://、远端 HTTPS 配图与内置样图。 */
export function articleCoverSource(item: {
  pic: number
  coverUri?: string
  imageUrl?: string
}): number | { uri: string } {
  if (item.coverUri && item.coverUri.startsWith('file://')) {
    return { uri: item.coverUri }
  }
  if (item.imageUrl && item.imageUrl.startsWith('https://')) {
    return { uri: item.imageUrl }
  }
  return art[item.pic % art.length]
}

/** 合并远端活壁纸与内置样板壁纸（活数据置前，按稳定 ID 去重）。 */
export function mergePhotos(
  live: readonly CatalogPhoto[],
  snapshots?: Record<string, CatalogPhoto>,
): CatalogPhoto[] {
  const seen = new Set<string>()
  const merged: CatalogPhoto[] = []
  for (const item of live) {
    if (seen.has(item.id)) continue
    seen.add(item.id)
    merged.push(item)
  }
  for (const item of samplePhotos) {
    if (seen.has(item.id)) continue
    seen.add(item.id)
    merged.push(item)
  }
  if (snapshots) {
    for (const item of Object.values(snapshots)) {
      if (seen.has(item.id)) continue
      seen.add(item.id)
      merged.push(item)
    }
  }
  return merged
}

/** 合并远端活文章与内置样板文章（活数据置前，按稳定 ID 去重）。 */
export function mergeArticles(
  live: readonly CatalogArticle[],
  snapshots?: Record<string, CatalogArticle>,
): CatalogArticle[] {
  const seen = new Set<string>()
  const merged: CatalogArticle[] = []
  for (const item of live) {
    if (seen.has(item.id)) continue
    seen.add(item.id)
    merged.push(item)
  }
  for (const item of sampleArticles) {
    if (seen.has(item.id)) continue
    seen.add(item.id)
    merged.push(item)
  }
  if (snapshots) {
    for (const item of Object.values(snapshots)) {
      if (seen.has(item.id)) continue
      seen.add(item.id)
      merged.push(item)
    }
  }
  return merged
}

/** 订阅全部壁纸（当日活壁纸 + 内置样板）。离线演练时仅展示内置样板。 */
export function useLivePhotos(includeSnapshots = false): CatalogPhoto[] {
  const livePhotos = useLiveStore((s) => s.livePhotos)
  const snapshots = useLiveStore((s) => s.snapshots.photos)
  const visits = useRecents(s => includeSnapshots ? s.visits : undefined)
  return useMemo(() => {
    if (!visits) return mergePhotos(livePhotos)
    const saved = { ...snapshots }
    for (const row of visits) {
      if (row.kind === 'photo' && row.photo) saved[row.id] ??= row.photo
    }
    return mergePhotos(livePhotos, saved)
  }, [livePhotos, snapshots, visits])
}

/** 订阅全部文章（当日活文章 + 内置样板）。 */
export function useLiveArticles(includeSnapshots = false): CatalogArticle[] {
  const liveArticles = useLiveStore((s) => s.liveArticles)
  const snapshots = useLiveStore((s) => s.snapshots.articles)
  const visits = useRecents(s => includeSnapshots ? s.visits : undefined)
  return useMemo(() => {
    if (!visits) return mergeArticles(liveArticles)
    const saved = { ...snapshots }
    for (const row of visits) {
      if (row.kind === 'article' && row.article) saved[row.id] ??= row.article
    }
    return mergeArticles(liveArticles, saved)
  }, [liveArticles, snapshots, visits])
}

/** 订阅当日实时在线曲目列表。 */
export function useLiveTracks(): LiveTrack[] {
  return useLiveStore((s) => s.liveTracks)
}

/** 订阅当日当前时段编排的画报期次（一图 · 一文 · 一曲）与对应配乐队列。 */
export function useLiveEditions(): {
  editions: CuratedEdition[]
  editionTrackIds: string[]
  slotIndex: 0 | 1 | 2 | 3
} {
  const livePhotos = useLiveStore((s) => s.livePhotos)
  const liveArticles = useLiveStore((s) => s.liveArticles)
  const liveTracks = useLiveStore((s) => s.liveTracks)
  const dateKey = useLiveStore((s) => s.dateKey)
  const slotIndex = useLiveStore((s) => s.slotIndex)
  const exploreOffset = useLiveStore((s) => s.exploreOffset)

  return useMemo(() => {
    const curated = buildCuratedEditions({
      livePhotos,
      liveArticles,
      liveTracks,
      fallbackEditions: FALLBACK_EDITIONS,
      dateKey,
      slotIndex,
      exploreOffset,
    })
    const seen = new Set<string>()
    const trackIds: string[] = []
    for (const id of [
      ...curated.map((e) => e.track),
      ...liveTracks.map((t) => t.id),
      ...sampleEditionTracks,
      ...sampleTracks.map((t) => t.id),
    ]) {
      if (seen.has(id)) continue
      seen.add(id)
      trackIds.push(id)
    }
    return { editions: curated, editionTrackIds: trackIds, slotIndex }
  }, [livePhotos, liveArticles, liveTracks, dateKey, slotIndex, exploreOffset])
}

/** 订阅用户本机内容兴趣偏好（壁纸题材 / 阅读源 / 音乐氛围）。 */
export function useContentPrefs(): ContentPreferences {
  return useLiveStore((s) => s.prefs)
}

/** 更新用户本机内容偏好：即时持久化并按新偏好重排壁纸/触发在线源刷新。 */
export function updateContentPrefs(
  patch: Partial<ContentPreferences>,
): void {
  const state = useLiveStore.getState()
  const next = parseContentPrefs(JSON.stringify({ ...state.prefs, ...patch }))
  writeJsonPref('contentPrefs', next)
  const rerankedPhotos = rankPhotosByMood(state.livePhotos, next.wallpaperMood)
  useLiveStore.setState({ prefs: next, livePhotos: rerankedPhotos })
  const needsRefetch =
    next.musicVibe !== state.prefs.musicVibe ||
    next.articleSources.join(',') !== state.prefs.articleSources.join(',')
  if (needsRefetch) {
    void refreshLiveContent(true)
  }
}

/** 订阅全站活数据同步状态，供设置页与底部来源提示诚实展示。 */
export function useLiveStatus() {
  const sourceState = useLiveStore((s) => s.sourceState)
  const refreshing = useLiveStore((s) => s.refreshing)
  const fetchedAt = useLiveStore((s) => s.fetchedAt)
  const sources = useLiveStore((s) => s.sources)
  const livePhotosCount = useLiveStore((s) => s.livePhotos.length)
  const liveArticlesCount = useLiveStore((s) => s.liveArticles.length)
  const liveTracksCount = useLiveStore((s) => s.liveTracks.length)
  const lastError = useLiveStore((s) => s.lastError)

  return {
    sourceState,
    refreshing,
    fetchedAt,
    sources,
    livePhotosCount,
    liveArticlesCount,
    liveTracksCount,
    lastError,
  }
}
