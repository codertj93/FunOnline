/**
 * 全站活数据统一状态中心（缓存持久化 + 新鲜度判定 + 分域增量发布 + 远端收藏快照）
 *
 * 架构边界：
 * 1. 启动时先同步恢复 SQLite preferences 中的 `liveCache` 与 `remoteSnapshots`，确保首屏零闪烁；
 *    缓存新鲜度判定（E05）严格核对自然日、刊期时段、偏好版本、30 分钟 TTL 与未来时钟偏移，
 *    命中新鲜缓存时冷启零网络请求；陈旧缓存先展示并标 `isStale: true` 同时后台增量刷新；
 * 2. 按域并行拉取与增量发布（E06）：壁纸、阅读、音乐三域互不阻塞，单域失败仅保留旧缓存与旧域时间戳，
 *    绝不用新批时间覆盖失败域；并发非强制请求合并，过时代次零提交；
 * 3. 用户偏好与远端收藏快照写失败绝不假成功（E03 / E22），分别记 `prefsWrite` / `liveCache` 故障码；
 * 4. 严格尊重场景演练（offline / empty / error / loading / limited / withdrawn / audio）与逐源撤回权利（E18）。
 */
import { useMemo } from 'react'
import { create } from 'zustand'
import { recordFault } from '@/platform/diagnostics'
import { art, articles as sampleArticles, photos as samplePhotos, tracks as sampleTracks } from './catalog'
import { editions as sampleEditions, editionTracks as sampleEditionTracks } from './editions'
import { type Kind } from './library'
import { readCatalogData, readJsonPref, writeJsonPref } from './storage'
import { findTrack, isRemoteTrack, setRemoteTracks, type RemoteTrack } from './localTracks'
import {
  canDisplay,
  imageHostSource,
  isSourceDisabled,
  SOURCE_RIGHTS,
  subscribeSourceRights,
  buildAudiusStreamUrl,
  buildCuratedEditions,
  editionSlot,
  fetchAllLiveSources,
  isSourceSaveAllowed,
  parseContentPrefs,
  photoSourceKey,
  rankPhotosByMood,
  shouldShowSkeleton,
  todayDateKey,
  type ArticleSourceKey,
  type CatalogArticle,
  type CatalogPhoto,
  type ContentPreferences,
  type CuratedEdition,
  type DomainFetchedAt,
  type LiveDomainResult,
  type LiveSourceState,
  type LiveTrack,
  type MusicVibe,
  type WallpaperMood,
} from './liveSources'
import { useRecents } from './visits'
import { allowedURL, matchesStoredAudiusId, validId as isSafeId } from './rules'
import { cleanFeedArticle } from './rss'
import { scenario } from './scenarios'

export {
  shouldShowSkeleton,
  type ArticleSourceKey,
  type ContentPreferences,
  type DomainFetchedAt,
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
  /** 写入缓存时对应的画报时段（v1 扩展字段，向下兼容缺失旧缓存） */
  slotIndex?: 0 | 1 | 2 | 3
  /** 写入缓存时对应的内容偏好指纹（v1 扩展字段，向下兼容缺失旧缓存） */
  prefsKey?: string
  /** 分域最近成功拉取时间，避免单域失败被新批时间覆盖（E05 / E06） */
  domainFetchedAt?: DomainFetchedAt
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
  /** 当前展示用画报时段 */
  slotIndex: 0 | 1 | 2 | 3
  /** 当前已缓存/已拉取批次归属时段（用于 E05 跨段过期判定，不能被当前系统时段覆盖） */
  cachedSlotIndex: 0 | 1 | 2 | 3 | null
  /** 当前已缓存/已拉取批次归属偏好指纹（用于 E05 偏好变更过期判定） */
  cachedPrefsKey: string | null
  /** 三域各自最近一次真实成功拉取的时间戳 */
  domainFetchedAt: DomainFetchedAt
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

export type CacheFreshnessInput = {
  sourceState: LiveSourceState
  fetchedAt: number | null
  dateKey: string
  slotIndex?: 0 | 1 | 2 | 3 | null
  cachedSlotIndex?: 0 | 1 | 2 | 3 | null
  cachedPrefsKey?: string | null
  prefsKey?: string | null
  prefs: ContentPreferences
  domainFetchedAt?: DomainFetchedAt
  hasContent?: boolean
  livePhotos?: readonly unknown[]
  liveArticles?: readonly unknown[]
  liveTracks?: readonly unknown[]
}

export type RefreshLiveOptions = {
  /** 注入测试用当前时间戳 */
  now?: number
  /** 注入测试用 fetch 实现 */
  fetchImpl?: typeof fetch
  /** 注入测试用整批拉取函数 */
  fetchAllImpl?: typeof fetchAllLiveSources
}

const SAMPLE_COVER_TITLES = ['雨夜电车', '落日标本', '一片叶子', '唱片侧面'] as const
const FALLBACK_EDITIONS = sampleEditions.map((e, i) => ({
  ...e,
  coverTitle: SAMPLE_COVER_TITLES[i] ?? '随身画报',
}))

const MAX_SNAPSHOTS_PER_KIND = 100
export const CACHE_TTL_MS = 30 * 60 * 1000
/** 允许的最大未来时钟偏移（60 秒），超过则视为异常未来时间戳强制判定为陈旧（E05）。 */
export const FUTURE_CLOCK_SKEW_MS = 60 * 1000

const emptySnapshots = (): RemoteSnapshotStore => ({
  photos: {},
  articles: {},
  tracks: {},
})

const emptyDomainFetchedAt = (): DomainFetchedAt => ({
  photos: null,
  articles: null,
  tracks: null,
})

/** 计算内容偏好的稳定指纹，用于校验缓存是否与当前用户偏好匹配（E05）。 */
export function contentPrefsKey(prefs: ContentPreferences): string {
  const sources = [...prefs.articleSources].sort().join(',')
  return `${prefs.wallpaperMood}|${prefs.musicVibe}|${sources}`
}

/**
 * 缓存可复用新鲜度判定纯函数（E05）：
 * 仅当同时满足以下条件时视为新鲜可复用（冷启直接返回，零冗余请求）：
 * 1. 非 fallback 态且存在至少一条有效缓存内容；
 * 2. `fetchedAt` 为合法正数、不超过 `now + 60_000`（拒绝未来时间）且 `now - fetchedAt < 30 分钟`；
 * 3. 与当前自然日（`dateKey`）、画报时段（`slotIndex`）及偏好指纹（`prefsKey`）完全一致。
 */
export function isCacheFresh(
  state: CacheFreshnessInput,
  now = Date.now(),
): boolean {
  if (state.sourceState === 'fallback') return false
  const hasContent =
    state.hasContent ??
    Boolean(
      (state.livePhotos?.length ?? 0) > 0 ||
        (state.liveArticles?.length ?? 0) > 0 ||
        (state.liveTracks?.length ?? 0) > 0,
    )
  if (!hasContent) return false
  if (
    typeof state.fetchedAt !== 'number' ||
    !Number.isFinite(state.fetchedAt) ||
    state.fetchedAt <= 0
  ) {
    return false
  }
  if (state.fetchedAt > now + FUTURE_CLOCK_SKEW_MS) return false
  if (now - state.fetchedAt >= CACHE_TTL_MS) return false
  if (state.dateKey !== todayDateKey(now)) return false

  // 新图不能把失败域的旧文章或音乐重新标为新鲜。
  if (state.domainFetchedAt) {
    for (const at of Object.values(state.domainFetchedAt)) {
      if (at !== null && (!Number.isFinite(at) || at <= 0 || at > now + FUTURE_CLOCK_SKEW_MS ||
          now - at >= CACHE_TTL_MS || todayDateKey(at) !== todayDateKey(now) ||
          editionSlot(at) !== editionSlot(now))) return false
    }
  }
  const cacheSlot =
    state.cachedSlotIndex !== undefined ? state.cachedSlotIndex : state.slotIndex
  if (cacheSlot === null || cacheSlot === undefined || cacheSlot !== editionSlot(now)) {
    return false
  }
  const cachePrefs =
    state.cachedPrefsKey !== undefined ? state.cachedPrefsKey : state.prefsKey
  if (!cachePrefs || cachePrefs !== contentPrefsKey(state.prefs)) {
    return false
  }
  return true
}

/** 对远端壁纸强制叠加运行期逐源权利矩阵（E18），撤回后即使来自缓存也确保 save=false。 */
function applyPhotoRights(photo: CatalogPhoto): CatalogPhoto {
  const key = photoSourceKey(photo.id)
  if (photo.id.startsWith('live_') && (!key || !isSourceSaveAllowed(key) ||
      imageHostSource(photo.downloadUrl ?? photo.imageUrl ?? '') !== key)) {
    return photo.save ? { ...photo, save: false } : photo
  }
  return photo
}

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

/** 旧快照不能靠类型断言恢复。单条故障只淘汰本条，且不允许冒用本地内容标识。 */
function validBase(item: CatalogPhoto | CatalogArticle | StoredTrackSnapshot): boolean {
  return Boolean(item && isSafeId(item.id) && canDisplay(item.id) &&
    typeof item.title === 'string' && item.title.trim() &&
    Number.isSafeInteger(item.pic) && item.pic >= 0 &&
    [item.sourceName, item.license].every(v => v === undefined || typeof v === 'string') &&
    (!('canonicalUrl' in item) || item.canonicalUrl === undefined || (typeof item.canonicalUrl === 'string' && allowedURL(item.canonicalUrl))))
}

function validPhoto(item: CatalogPhoto): boolean {
  return validBase(item) && photoSourceKey(item.id) !== null && item.isLive === true &&
    typeof item.date === 'string' && typeof item.save === 'boolean' &&
    Array.isArray(item.tags) && item.tags.every(tag => typeof tag === 'string') &&
    typeof item.imageUrl === 'string' && imageHostSource(item.imageUrl) === photoSourceKey(item.id) &&
    (item.downloadUrl === undefined || typeof item.downloadUrl === 'string')
}

function validArticle(item: CatalogArticle): boolean {
  return validBase(item) && /^live_(toodaylab|ifanr|sspai|hitokoto)_/.test(item.id) &&
    typeof item.channel === 'string' && typeof item.date === 'string' && typeof item.body === 'string' &&
    !('coverUri' in item) && (item.imageUrl === undefined ||
      (typeof item.imageUrl === 'string' && item.imageUrl.startsWith('https://'))) &&
    (item.url === null || (typeof item.url === 'string' && allowedURL(item.url)))
}

function validTrack(item: StoredTrackSnapshot): boolean {
  return validBase(item) && typeof item.audiusId === 'string' && matchesStoredAudiusId(item.id, item.audiusId) &&
    typeof item.artist === 'string' && Number.isFinite(item.seconds) && item.seconds > 0 &&
    (item.coverUrl === undefined || (typeof item.coverUrl === 'string' && item.coverUrl.startsWith('https://'))) &&
    (item.genre === undefined || typeof item.genre === 'string') && !('streamUrl' in item)
}

function parseSnapshots(raw: unknown): RemoteSnapshotStore {
  const parsed = raw as Partial<RemoteSnapshotStore> | null
  const out = emptySnapshots()
  for (const [key, item] of Object.entries(parsed?.photos ?? {})) {
    if (validPhoto(item) && key === item.id) out.photos[key] = applyPhotoRights(item)
  }
  for (const [key, item] of Object.entries(parsed?.articles ?? {})) {
    if (validArticle(item) && key === item.id) out.articles[key] = cleanFeedArticle(item)
  }
  for (const [key, item] of Object.entries(parsed?.tracks ?? {})) {
    if (validTrack(item) && key === item.id) out.tracks[key] = item
  }
  return out
}

function validTimestampOrNull(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null
}

function parseSlotIndex(v: unknown): 0 | 1 | 2 | 3 | undefined {
  return v === 0 || v === 1 || v === 2 || v === 3 ? v : undefined
}

function parseLiveCache(raw: unknown): PersistedLiveCache | null {
  if (!raw) return null
  try {
    const parsed = raw as Partial<PersistedLiveCache> | null
    if (!parsed || typeof parsed !== 'object' || parsed.version !== 1) return null
    if (!Array.isArray(parsed.photos) || !Array.isArray(parsed.articles) || !Array.isArray(parsed.tracks)) {
      return null
    }
    const fetchedAt = validTimestampOrNull(parsed.fetchedAt) ?? 0
    const photos = parsed.photos.filter(validPhoto).map(applyPhotoRights)
    const articles = parsed.articles.filter(validArticle).map(cleanFeedArticle)
    const tracks = parsed.tracks.filter(validTrack)
    const labels = (items: unknown): string[] => Array.isArray(items)
      ? items.filter((name): name is string => typeof name === 'string') : []
    const rawDomains = parsed.domainFetchedAt
    const domainFetchedAt: DomainFetchedAt =
      rawDomains && typeof rawDomains === 'object'
        ? {
            photos: validTimestampOrNull(rawDomains.photos),
            articles: validTimestampOrNull(rawDomains.articles),
            tracks: validTimestampOrNull(rawDomains.tracks),
          }
        : {
            // 向下兼容旧 v1 缓存：按非空域回填原批次时间戳
            photos: photos.length && fetchedAt > 0 ? fetchedAt : null,
            articles: articles.length && fetchedAt > 0 ? fetchedAt : null,
            tracks: tracks.length && fetchedAt > 0 ? fetchedAt : null,
          }

    return {
      version: 1,
      fetchedAt,
      dateKey: typeof parsed.dateKey === 'string' ? parsed.dateKey : '',
      slotIndex: parseSlotIndex(parsed.slotIndex),
      prefsKey:
        typeof parsed.prefsKey === 'string' && parsed.prefsKey.length > 0
          ? parsed.prefsKey
          : undefined,
      domainFetchedAt,
      photos,
      articles,
      tracks,
      sources: {
        photos: labels(parsed.sources?.photos),
        articles: labels(parsed.sources?.articles),
        tracks: labels(parsed.sources?.tracks),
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
  const enabled = SOURCE_RIGHTS.audius.stream && !isSourceDisabled('audius')
  setRemoteTracks(enabled ? Array.from(map.values()) : [], enabled)
}

function createInitialState(): LiveState {
  const snapshots = parseSnapshots(readCatalogData('remoteSnapshots'))
  const cached = parseLiveCache(readCatalogData('liveCache'))
  const prefs = readJsonPref('contentPrefs', parseContentPrefs)
  const liveTracks = (cached?.tracks ?? []).map(hydrateTrack)
  syncRemoteTracksRegistry(liveTracks, snapshots)

  const hasCached = Boolean(
    cached && (cached.photos.length || cached.articles.length || cached.tracks.length),
  )

  return {
    sourceState: hasCached ? 'cached' : 'fallback',
    refreshing: false,
    fetchedAt: hasCached && cached && cached.fetchedAt > 0 ? cached.fetchedAt : null,
    dateKey: cached?.dateKey || todayDateKey(),
    slotIndex: editionSlot(),
    cachedSlotIndex: hasCached ? (cached?.slotIndex ?? null) : null,
    cachedPrefsKey: hasCached ? (cached?.prefsKey ?? null) : null,
    domainFetchedAt: hasCached && cached?.domainFetchedAt
      ? cached.domainFetchedAt
      : emptyDomainFetchedAt(),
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
let activeAbortController: AbortController | null = null

// 撤回立即让旧回调失效，并刷新使用足迹、快照和在播队列的订阅者。
subscribeSourceRights((source, disabled) => {
  requestGeneration++
  activeAbortController?.abort()
  activeAbortController = null
  inFlight = null
  const state = useLiveStore.getState()
  const liveTracks = state.liveTracks.filter(t => canDisplay(t.id))
  syncRemoteTracksRegistry(liveTracks, state.snapshots)
  const labels = (items: string[]) => items.filter(label => !disabled || label !== SOURCE_RIGHTS[source].label)
  useLiveStore.setState({
    refreshing: false, cachedPrefsKey: null,
    livePhotos: state.livePhotos.filter(photo => canDisplay(photo.id)),
    liveArticles: state.liveArticles.filter(article => canDisplay(article.id)),
    liveTracks,
    sources: { photos: labels(state.sources.photos), articles: labels(state.sources.articles), tracks: labels(state.sources.tracks) },
  })
})

function persistLiveCache(
  payload: Omit<PersistedLiveCache, 'version' | 'tracks'> & {
    tracks: readonly LiveTrack[]
  },
): boolean {
  const ok = writeJsonPref('liveCache', {
    version: 1,
    fetchedAt: payload.fetchedAt,
    dateKey: payload.dateKey,
    slotIndex: payload.slotIndex,
    prefsKey: payload.prefsKey,
    domainFetchedAt: payload.domainFetchedAt,
    photos: payload.photos.slice(0, 24),
    articles: payload.articles.slice(0, 24),
    tracks: payload.tracks.slice(0, 16).map(stripTrackForStorage),
    sources: payload.sources,
  } satisfies PersistedLiveCache)
  if (!ok) recordFault('liveCache')
  return ok
}

function persistSnapshots(snapshots: RemoteSnapshotStore): boolean {
  return writeJsonPref('remoteSnapshots', snapshots)
}

function trimMap<T>(record: Record<string, T>): Record<string, T> {
  const entries = Object.entries(record)
  if (entries.length <= MAX_SNAPSHOTS_PER_KIND) return record
  return Object.fromEntries(entries.slice(entries.length - MAX_SNAPSHOTS_PER_KIND))
}

/**
 * 主动或后台刷新实时开放数据源（E05 / E06）：
 * 1. 非强制刷新若命中新鲜缓存（同日、同时段、同偏好、30 分钟内且非未来时间），直接返回 true 且零网络请求；
 * 2. 相同非强制请求通过 `inFlight` 合并，避免重复发起；
 * 3. 通过 `onDomainReady` 按域增量发布：快域立即上屏并更新各自 `domainFetchedAt`，
 *    失败域保留旧内容与旧 `domainFetchedAt`；
 * 4. 严格代次号保护：新代次启动后旧代次所有增量与终态回调提交次数恒为 0，且绝不打断画报期次/播放队列/滚动位置。
 */
export async function refreshLiveContent(
  force = false,
  rotateSeed = false,
  options?: RefreshLiveOptions,
): Promise<boolean> {
  if (scenario() === 'offline') return false
  const current = useLiveStore.getState()
  const now = options?.now ?? Date.now()
  const currentSlot = editionSlot(now)

  if (inFlight && !force && !rotateSeed) return inFlight
  if (!force && !rotateSeed && isCacheFresh(current, now)) {
    if (current.slotIndex !== currentSlot) {
      useLiveStore.setState({ slotIndex: currentSlot })
    }
    return true
  }

  const nextOffset = rotateSeed
    ? (current.exploreOffset + 1) % 28
    : current.exploreOffset
  const token = ++requestGeneration
  activeAbortController?.abort()
  const controller = new AbortController()
  activeAbortController = controller

  useLiveStore.setState({
    refreshing: true,
    lastError: false,
    slotIndex: currentSlot,
    exploreOffset: nextOffset,
  })

  const task = (async () => {
    let anySucceeded = false
    const activePrefs = useLiveStore.getState().prefs
    const updatedDomains = new Set<LiveDomainResult['domain']>()

    const applyDomain = (res: LiveDomainResult) => {
      // 过时代次绝对不可提交任何增量结果（E06）
      if (token !== requestGeneration) return
      // 单域失败：保留该域旧缓存内容与旧时间戳，绝不串写新批时间（E06）
      if (!res.ok || res.items.length === 0) return

      anySucceeded = true
      const prev = useLiveStore.getState()
      updatedDomains.add(res.domain)
      // 偏好改变后，未刷新的旧域不能继承新指纹；单纯调整题材则按当前值重排。
      const changed = current.cachedPrefsKey !== contentPrefsKey(activePrefs)
      const pendingOld = (current.liveArticles.length && !updatedDomains.has('articles')) ||
        (current.liveTracks.length && !updatedDomains.has('tracks'))
      const activePrefsKey = changed && pendingOld ? undefined : contentPrefsKey(prev.prefs)
      const nextDomainFetchedAt: DomainFetchedAt = { ...prev.domainFetchedAt }
      const nextSources = { ...prev.sources }
      let nextPhotos = prev.livePhotos
      let nextArticles = prev.liveArticles
      let nextTracks = prev.liveTracks

      if (res.domain === 'photos') {
        nextPhotos = rankPhotosByMood(res.items.map(applyPhotoRights), prev.prefs.wallpaperMood)
        nextSources.photos = res.sources
        nextDomainFetchedAt.photos = res.fetchedAt
      } else if (res.domain === 'articles') {
        nextArticles = res.items
        nextSources.articles = res.sources
        nextDomainFetchedAt.articles = res.fetchedAt
      } else if (res.domain === 'tracks') {
        nextTracks = res.items
        nextSources.tracks = res.sources
        nextDomainFetchedAt.tracks = res.fetchedAt
        syncRemoteTracksRegistry(nextTracks, prev.snapshots)
      }

      const latestSuccessAt = Math.max(
        res.fetchedAt,
        nextDomainFetchedAt.photos ?? 0,
        nextDomainFetchedAt.articles ?? 0,
        nextDomainFetchedAt.tracks ?? 0,
      )

      useLiveStore.setState({
        sourceState: 'live',
        fetchedAt: latestSuccessAt,
        dateKey: res.dateKey,
        cachedSlotIndex: currentSlot,
        cachedPrefsKey: activePrefsKey ?? null,
        domainFetchedAt: nextDomainFetchedAt,
        livePhotos: nextPhotos,
        liveArticles: nextArticles,
        liveTracks: nextTracks,
        sources: nextSources,
        lastError: false,
      })

      persistLiveCache({
        fetchedAt: latestSuccessAt,
        dateKey: res.dateKey,
        slotIndex: currentSlot,
        prefsKey: activePrefsKey,
        domainFetchedAt: nextDomainFetchedAt,
        photos: nextPhotos,
        articles: nextArticles,
        tracks: nextTracks,
        sources: nextSources,
      })
    }

    try {
      const fetcher = options?.fetchAllImpl ?? fetchAllLiveSources
      const report = await fetcher(options?.now, {
        prefs: activePrefs,
        pageOffset: nextOffset,
        signal: controller.signal,
        fetchImpl: options?.fetchImpl,
        onDomainReady: applyDomain,
      })
      if (token !== requestGeneration) return false

      // 兼容未触发 onDomainReady 的自定义 stub 返回值
      if (!anySucceeded) {
        const domainDate = report.dateKey || todayDateKey(now)
        if (report.photos.length > 0) {
          applyDomain({
            domain: 'photos',
            fetchedAt: report.domainFetchedAt?.photos ?? report.fetchedAt,
            dateKey: domainDate,
            items: report.photos,
            sources: report.sources.photos,
            ok: true,
          })
        }
        if (report.articles.length > 0) {
          applyDomain({
            domain: 'articles',
            fetchedAt: report.domainFetchedAt?.articles ?? report.fetchedAt,
            dateKey: domainDate,
            items: report.articles,
            sources: report.sources.articles,
            ok: true,
          })
        }
        if (report.tracks.length > 0) {
          applyDomain({
            domain: 'tracks',
            fetchedAt: report.domainFetchedAt?.tracks ?? report.fetchedAt,
            dateKey: domainDate,
            items: report.tracks,
            sources: report.sources.tracks,
            ok: true,
          })
        }
      }

      if (!anySucceeded) {
        useLiveStore.setState({ refreshing: false, lastError: true })
        return false
      }

      useLiveStore.setState({ refreshing: false, lastError: false })
      return true
    } catch {
      if (token === requestGeneration) {
        useLiveStore.setState({ refreshing: false, lastError: !anySucceeded })
      }
      return anySucceeded
    } finally {
      if (token === requestGeneration) {
        inFlight = null
        if (activeAbortController === controller) {
          activeAbortController = null
        }
      }
    }
  })()

  inFlight = task
  return task
}

/**
 * 收藏远端活数据条目时同步落盘轻量元数据快照（E03 / E22）。
 * 写入失败时记 `liveCache` 故障码并返回 `false`，绝不假装成功。
 */
export function rememberRemoteFavorite(kind: Kind, id: string): boolean {
  const state = useLiveStore.getState()
  if (!id.startsWith('live_')) return true
  if (!isSafeId(id) || !canDisplay(id)) return false
  const next = { ...state.snapshots }
  // 入口可能来自已换批的足迹或队列，不能把仅在内存可见误认为快照落盘成功。
  if (kind === 'photos') {
    const visit = useRecents.getState().visits.find(v => v.kind === 'photo' && v.id === id)
    const found = state.livePhotos.find(p => p.id === id) ??
      (visit?.kind === 'photo' ? visit.photo : undefined)
    if (!found) return Boolean(next.photos[id])
    next.photos = trimMap({ ...next.photos, [id]: applyPhotoRights(found) })
  } else if (kind === 'articles') {
    const visit = useRecents.getState().visits.find(v => v.kind === 'article' && v.id === id)
    const found = state.liveArticles.find(a => a.id === id) ??
      (visit?.kind === 'article' ? visit.article : undefined)
    if (!found) return Boolean(next.articles[id])
    next.articles = trimMap({ ...next.articles, [id]: found })
  } else {
    const found = state.liveTracks.find(t => t.id === id) ?? findTrack(id)
    if (!found || !isRemoteTrack(found)) return Boolean(next.tracks[id])
    next.tracks = trimMap({ ...next.tracks, [id]: stripTrackForStorage(found) })
  }
  if (!persistSnapshots(next)) {
    recordFault('liveCache')
    return false
  }
  if (kind === 'tracks') syncRemoteTracksRegistry(state.liveTracks, next)
  useLiveStore.setState({ snapshots: next })
  return true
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

/** 合并远端活壁纸与内置样板壁纸（活数据置前，按稳定 ID 去重，并实时叠加 E18 权利撤回门禁）。 */
export function mergePhotos(
  live: readonly CatalogPhoto[],
  snapshots?: Record<string, CatalogPhoto>,
): CatalogPhoto[] {
  const seen = new Set<string>()
  const merged: CatalogPhoto[] = []
  for (const item of live) {
    if (!canDisplay(item.id) || seen.has(item.id)) continue
    seen.add(item.id)
    merged.push(applyPhotoRights(item))
  }
  for (const item of samplePhotos) {
    if (!canDisplay(item.id) || seen.has(item.id)) continue
    seen.add(item.id)
    merged.push(item)
  }
  if (snapshots) {
    for (const item of Object.values(snapshots)) {
      if (!canDisplay(item.id) || seen.has(item.id)) continue
      seen.add(item.id)
      merged.push(applyPhotoRights(item))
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
    if (!canDisplay(item.id) || seen.has(item.id)) continue
    seen.add(item.id)
    merged.push(item)
  }
  for (const item of sampleArticles) {
    if (!canDisplay(item.id) || seen.has(item.id)) continue
    seen.add(item.id)
    merged.push(item)
  }
  if (snapshots) {
    for (const item of Object.values(snapshots)) {
      if (!canDisplay(item.id) || seen.has(item.id)) continue
      seen.add(item.id)
      merged.push(item)
    }
  }
  return merged
}

/** 订阅全部壁纸（当日活壁纸 + 内置样板）。离线演练时仅展示内置样板。 */
export function useLivePhotos(includeSnapshots = false): CatalogPhoto[] {
  const livePhotos = useLiveStore((s) => s.livePhotos)
  const snapshots = useLiveStore((s) => includeSnapshots ? s.snapshots.photos : undefined)
  const visits = useRecents((s) => (includeSnapshots ? s.visits : undefined))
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
  const snapshots = useLiveStore((s) => includeSnapshots ? s.snapshots.articles : undefined)
  const visits = useRecents((s) => (includeSnapshots ? s.visits : undefined))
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

/**
 * 更新用户本机内容偏好（E03 / E22）：
 * 先执行 SQLite 持久化；写入失败时记 `prefsWrite` 故障码并返回 `false`，
 * 严禁修改内存状态或触发在线刷新，杜绝假成功。
 */
export function updateContentPrefs(
  patch: Partial<ContentPreferences>,
): boolean {
  const state = useLiveStore.getState()
  const next = parseContentPrefs(JSON.stringify({ ...state.prefs, ...patch }))
  if (!writeJsonPref('contentPrefs', next)) {
    recordFault('prefsWrite')
    return false
  }
  const rerankedPhotos = rankPhotosByMood(state.livePhotos, next.wallpaperMood)
  const needsRefetch =
    next.musicVibe !== state.prefs.musicVibe ||
    next.articleSources.join(',') !== state.prefs.articleSources.join(',')
  const nextCachedPrefsKey =
    !needsRefetch && state.cachedPrefsKey === contentPrefsKey(state.prefs) ? contentPrefsKey(next) : state.cachedPrefsKey

  useLiveStore.setState({
    prefs: next,
    livePhotos: rerankedPhotos,
    cachedPrefsKey: nextCachedPrefsKey,
  })

  if (!needsRefetch && state.sourceState !== 'fallback' && state.fetchedAt) {
    persistLiveCache({
      fetchedAt: state.fetchedAt,
      dateKey: state.dateKey,
      slotIndex: state.cachedSlotIndex ?? state.slotIndex,
      prefsKey: nextCachedPrefsKey ?? undefined,
      domainFetchedAt: state.domainFetchedAt,
      photos: rerankedPhotos,
      articles: state.liveArticles,
      tracks: state.liveTracks,
      sources: state.sources,
    })
  }
  if (needsRefetch) {
    void refreshLiveContent(true)
  }
  return true
}

/** 订阅全站活数据同步状态（含分域更新时间与陈旧标识），供设置页与底部来源提示诚实展示。 */
export function useLiveStatus() {
  const sourceState = useLiveStore((s) => s.sourceState)
  const refreshing = useLiveStore((s) => s.refreshing)
  const fetchedAt = useLiveStore((s) => s.fetchedAt)
  const dateKey = useLiveStore((s) => s.dateKey)
  const cachedSlotIndex = useLiveStore((s) => s.cachedSlotIndex)
  const cachedPrefsKey = useLiveStore((s) => s.cachedPrefsKey)
  const prefs = useLiveStore((s) => s.prefs)
  const domainFetchedAt = useLiveStore((s) => s.domainFetchedAt)
  const sources = useLiveStore((s) => s.sources)
  const livePhotosCount = useLiveStore((s) => s.livePhotos.length)
  const liveArticlesCount = useLiveStore((s) => s.liveArticles.length)
  const liveTracksCount = useLiveStore((s) => s.liveTracks.length)
  const lastError = useLiveStore((s) => s.lastError)

  const hasContent = livePhotosCount + liveArticlesCount + liveTracksCount > 0
  const isStale =
    sourceState !== 'fallback' &&
    hasContent &&
    !isCacheFresh({
      sourceState,
      fetchedAt,
      dateKey,
      cachedSlotIndex,
      cachedPrefsKey,
      prefs,
      hasContent,
      domainFetchedAt,
    })

  return {
    sourceState,
    refreshing,
    fetchedAt,
    domainFetchedAt,
    isStale,
    sources,
    livePhotosCount,
    liveArticlesCount,
    liveTracksCount,
    lastError,
  }
}
