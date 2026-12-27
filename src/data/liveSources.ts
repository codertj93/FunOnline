/**
 * 零密钥开放活数据采集与标准化引擎（壁纸 / 文章 / 音乐 / 每日策展）
 *
 * 选型原则与工程约束（全部免费、免 API Key、无敏感凭据、支持离线优雅降级）：
 * 1. 壁纸：Bing 每日一图（zh-CN 中文标题与摄影师版权署名）+ Lorem Picsum（精选 Unsplash 摄影）；
 *    低置信度标题与无题材元数据的 Picsum 作品不虚构分类标签（PV07），仅入「全部」；
 * 2. 阅读：爱范儿 RSS + 理想生活实验室 RSS + 少数派 RSS + 一言（诗词/文学/哲学每日短笺）；
 * 3. 音乐：Audius 开放音乐网络（零密钥免认证，清洗异常字符 ID 时附稳定哈希防碰撞 · E19）；
 * 4. 逐源权利矩阵与撤回控制（E18）：按源显式声明展示/存图/流播/后台/撤回/核验状态，撤回或禁存时置 save=false；
 * 5. 按域独立并行结算（E06）：壁纸、阅读、音乐三域互不阻塞，支持 `onDomainReady` 增量发布。
 */
import { audiusTrackId, stableSlug } from './rules'
import { isSourceDisabled, isSourceSaveAllowed, imageHostSource } from './sourceRights'
import { httpGetJson, httpGetText } from './http'
import { normalizeHttpsUrl, parseFeedXml } from './rss'

export type CatalogPhoto = {
  id: string
  title: string
  tags: string[]
  date: string
  pic: number
  save: boolean
  imageUrl?: string
  downloadUrl?: string
  sourceName?: string
  credit?: string
  license?: string
  canonicalUrl?: string
  isLive?: boolean
}

export type CatalogArticle = {
  id: string
  title: string
  channel: string
  date: string
  pic: number
  url: string | null
  body: string
  imageUrl?: string
  sourceName?: string
  credit?: string
  license?: string
  kindHint?: 'photography' | 'essay' | 'featured'
  isLive?: boolean
}

export type LiveTrack = {
  id: string
  /** Audius 原始曲目 ID，用于运行时拼接公开无签名的流媒体直链 */
  audiusId: string
  title: string
  artist: string
  pic: number
  seconds: number
  streamUrl: string
  coverUrl?: string
  genre?: string
  sourceName: string
  license: string
  canonicalUrl?: string
  isRemote: true
}

export type CuratedEdition = {
  photo: string
  article: string
  track: string
  coverTitle: string
  subtitle?: string
  isLive?: boolean
}

export type LiveDomain = 'photos' | 'articles' | 'tracks'

export type DomainFetchedAt = {
  photos: number | null
  articles: number | null
  tracks: number | null
}

export type LiveDomainResult =
  | {
      domain: 'photos'
      fetchedAt: number
      dateKey: string
      items: CatalogPhoto[]
      sources: string[]
      ok: boolean
    }
  | {
      domain: 'articles'
      fetchedAt: number
      dateKey: string
      items: CatalogArticle[]
      sources: string[]
      ok: boolean
    }
  | {
      domain: 'tracks'
      fetchedAt: number
      dateKey: string
      items: LiveTrack[]
      sources: string[]
      ok: boolean
    }

export type LiveFetchReport = {
  fetchedAt: number
  dateKey: string
  domainFetchedAt: DomainFetchedAt
  photos: CatalogPhoto[]
  articles: CatalogArticle[]
  tracks: LiveTrack[]
  sources: {
    photos: string[]
    articles: string[]
    tracks: string[]
  }
}

export type FetchAllLiveOptions = {
  prefs?: ContentPreferences
  pageOffset?: number
  /** 单域结算后立即回调（E06），便于快域先上屏而不等待慢域 */
  onDomainReady?: (result: LiveDomainResult) => void
  /** 外部取消信号，用于过时代次或取消时中止剩余网络请求 */
  signal?: AbortSignal
  /** 自定义 fetch 实现（便于单元测试注入可控延迟与故障） */
  fetchImpl?: typeof fetch
}

export type LiveSourceState = 'live' | 'cached' | 'fallback'

export type WallpaperMood = 'all' | '自然' | '城市' | '静物'
export type ArticleSourceKey = 'toodaylab' | 'ifanr' | 'sspai' | 'hitokoto'
export type MusicVibe = 'lofi' | 'ambient' | 'jazz' | 'electronic' | 'acoustic'

export * from './sourceRights'

export type ContentPreferences = {
  wallpaperMood: WallpaperMood
  articleSources: ArticleSourceKey[]
  musicVibe: MusicVibe
}

export const ALL_ARTICLE_SOURCES: readonly ArticleSourceKey[] = [
  'toodaylab',
  'ifanr',
  'sspai',
  'hitokoto',
]

export const DEFAULT_CONTENT_PREFS: ContentPreferences = {
  wallpaperMood: 'all',
  articleSources: ['toodaylab', 'ifanr', 'sspai', 'hitokoto'],
  musicVibe: 'lofi',
}

const VALID_MOODS = new Set<WallpaperMood>(['all', '自然', '城市', '静物'])
const VALID_VIBES = new Set<MusicVibe>(['lofi', 'ambient', 'jazz', 'electronic', 'acoustic'])

/** 解析并规范化本机内容兴趣偏好，非法或全空时回落默认值（至少保留 1 个阅读源）。 */
export function parseContentPrefs(raw: string | undefined): ContentPreferences {
  if (!raw) return DEFAULT_CONTENT_PREFS
  try {
    const parsed = JSON.parse(raw) as Partial<ContentPreferences> | null
    if (!parsed || typeof parsed !== 'object') return DEFAULT_CONTENT_PREFS
    const wallpaperMood =
      typeof parsed.wallpaperMood === 'string' &&
      VALID_MOODS.has(parsed.wallpaperMood as WallpaperMood)
        ? (parsed.wallpaperMood as WallpaperMood)
        : DEFAULT_CONTENT_PREFS.wallpaperMood
    const musicVibe =
      typeof parsed.musicVibe === 'string' &&
      VALID_VIBES.has(parsed.musicVibe as MusicVibe)
        ? (parsed.musicVibe as MusicVibe)
        : DEFAULT_CONTENT_PREFS.musicVibe
    const sources = Array.isArray(parsed.articleSources)
      ? parsed.articleSources.filter((s): s is ArticleSourceKey =>
          ALL_ARTICLE_SOURCES.includes(s as ArticleSourceKey),
        )
      : []
    return {
      wallpaperMood,
      musicVibe,
      articleSources: sources.length > 0 ? Array.from(new Set(sources)) : [...DEFAULT_CONTENT_PREFS.articleSources],
    }
  } catch {
    return DEFAULT_CONTENT_PREFS
  }
}

/** 按用户壁纸题材偏好重排壁纸列表：偏好题材优先置前（驱动画报封面首期与壁纸库排序）。 */
export function rankPhotosByMood(
  list: readonly CatalogPhoto[],
  mood: WallpaperMood,
): CatalogPhoto[] {
  if (mood === 'all') return list.slice()
  const matched: CatalogPhoto[] = []
  const rest: CatalogPhoto[] = []
  for (const photo of list) {
    const hit =
      photo.tags.includes(mood) ||
      (mood === '自然' && photo.tags.includes('海岸'))
    if (hit) matched.push(photo)
    else rest.push(photo)
  }
  return matched.concat(rest)
}

/**
 * 骨架屏显示判定纯函数：
 * 1. 「加载中」演练态始终展示专属骨架屏；
 * 2. 首次冷启无缓存（fallback）且正在联网同步时展示骨架屏，防止先闪本地样板再突兀替换；
 * 3. 已有缓存或已加载活数据时刷新保留当前画面，杜绝无谓白屏与闪屏；
 * 4. 离线、失败、空态或限流演练态关闭骨架屏，由对应异常提示与本地降级承接。
 */
export function shouldShowSkeleton(params: {
  scenarioMode?: string
  sourceState: LiveSourceState
  refreshing: boolean
  hasDomainLiveItems: boolean
}): boolean {
  const mode = params.scenarioMode ?? 'normal'
  if (mode === 'loading') return true
  if (mode !== 'normal') return false
  return (
    params.sourceState === 'fallback' &&
    params.refreshing &&
    !params.hasDomainLiveItems
  )
}

export const AUDIUS_APP_NAME = 'FunOnline'

/** 根据稳定 Audius 曲目 ID 生成公开流媒体播放直链（无密钥、无过期签名）。 */
export function buildAudiusStreamUrl(audiusId: string): string {
  return `https://api.audius.co/v1/tracks/${encodeURIComponent(audiusId)}/stream?app_name=${AUDIUS_APP_NAME}`
}

/** 格式化本地日期键（YYYY-MM-DD），驱动每日壁纸分页与画报期号。 */
export function todayDateKey(now = Date.now()): string {
  const d = new Date(now)
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

/**
 * 将本地时间划分为每日 4 个画报刊期时段：
 * 0 = 晨刊（05:00–11:00）、1 = 午刊（11:00–17:00）、2 = 晚刊（17:00–22:00）、3 = 夜刊（22:00–05:00）。
 * 既保持同一时段内翻阅稳定不跳变，又让首页「画报」随早午晚夜自然换新。
 */
export function editionSlot(now = Date.now()): 0 | 1 | 2 | 3 {
  const h = new Date(now).getHours()
  if (h >= 5 && h < 11) return 0
  if (h >= 11 && h < 17) return 1
  if (h >= 17 && h < 22) return 2
  return 3
}

export { stableSlug } from './rules'

function picFallback(seed: string): number {
  let hash = 2166136261
  for (let i = 0; i < seed.length; i++) {
    hash ^= seed.charCodeAt(i)
    hash = Math.imul(hash, 16777619)
  }
  return Math.abs(hash) % 15
}

/**
 * 根据高置信度标题与地点关键词映射至壁纸库中文分类标签（PV07）：
 * - 移除裸「夜」对城市/建筑的误判、裸「光」「影」对静物的误判以及裸「塔」对海边灯塔的误判；
 * - 未命中任何高置信度关键词时返回空数组 `[]`，仅出现在「全部」视图中，绝不虚构分类。
 */
export function inferPhotoTags(text: string): string[] {
  const tags = new Set<string>()
  const lower = text.toLowerCase()
  if (/海|岸|浪|岛|湾|港|海洋|ocean|sea|coast|beach|lighthouse|wave/.test(lower)) {
    tags.add('自然')
    tags.add('海岸')
  }
  if (/山|峰|林|雪|冰|湖|河|谷|花|树|鸟|动物|公园|沙漠|草原|forest|mountain|lake|snow|nature|park|desert/.test(lower)) {
    tags.add('自然')
  }
  if (/城市|都市|市区|街角|街道|街头|桥梁|大桥|建筑|屋檐|古城|城镇|广场|电车|高楼|摩天|塔楼|铁塔|古塔|city|urban|street|bridge|architecture|building|town/.test(lower)) {
    tags.add('城市')
    tags.add('建筑')
  }
  if (/静物|器皿|瓷器|茶杯|咖啡杯|咖啡|书桌|书架|唱片|黑胶|茶具|室内|玻璃|still\s*life|minimal|interior|ceramic|vinyl/.test(lower)) {
    tags.add('静物')
  }
  return Array.from(tags)
}

function formatBingDate(startdate: string | undefined, fallback: string): string {
  if (startdate && /^\d{8}$/.test(startdate)) {
    return `${startdate.slice(0, 4)}-${startdate.slice(4, 6)}-${startdate.slice(6, 8)}`
  }
  return fallback
}

/** 解析 Bing 每日一图 JSON（zh-CN）为标准 CatalogPhoto 列表。 */
export function normalizeBingPhotos(
  payload: unknown,
  fallbackDate: string,
): CatalogPhoto[] {
  if (!payload || typeof payload !== 'object' || !('images' in payload)) return []
  const images = (payload as { images?: unknown }).images
  if (!Array.isArray(images)) return []

  const allowSave = isSourceSaveAllowed('bing')
  const results: CatalogPhoto[] = []
  const seen = new Set<string>()
  for (let i = 0; i < images.length; i++) {
    const raw = images[i] as Record<string, unknown> | null
    if (!raw || typeof raw !== 'object') continue
    const relUrl = typeof raw.url === 'string' ? raw.url.trim() : ''
    if (!relUrl) continue
    const fullUrl = relUrl.startsWith('http')
      ? normalizeHttpsUrl(relUrl, true)
      : normalizeHttpsUrl(`https://www.bing.com${relUrl.startsWith('/') ? '' : '/'}${relUrl}`)
    if (!fullUrl || imageHostSource(fullUrl) !== 'bing') continue

    const rawTitle = typeof raw.title === 'string' ? raw.title.trim() : ''
    const copyright = typeof raw.copyright === 'string' ? raw.copyright.trim() : ''
    // 从 "峰区国家公园，德比郡，英格兰 (© Pete Rowbottom/Getty Images)" 中拆分地点与摄影署名
    const creditMatch = copyright.match(/\(([^)]+)\)\s*$/)
    const credit = creditMatch ? creditMatch[1].trim() : copyright || 'Bing 每日一图'
    const place = copyright.replace(/\s*\([^)]+\)\s*$/, '').trim()
    const title = rawTitle || place || `每日精选 ${i + 1}`
    const date = formatBingDate(
      typeof raw.startdate === 'string' ? raw.startdate : undefined,
      fallbackDate,
    )
    const idSeed = typeof raw.urlbase === 'string' && raw.urlbase ? raw.urlbase : fullUrl
    const id = `live_bing_${date.replace(/-/g, '')}_${stableSlug(idSeed)}`
    if (seen.has(id)) continue
    seen.add(id)

    results.push({
      id,
      title: Array.from(title).slice(0, 32).join(''),
      tags: inferPhotoTags(`${title} ${place}`),
      date,
      pic: picFallback(id),
      save: allowSave,
      imageUrl: fullUrl,
      downloadUrl: fullUrl,
      sourceName: 'Bing 每日一图',
      credit,
      license: '每日精选 · 个人学习与壁纸欣赏',
      canonicalUrl: 'https://www.bing.com/',
      isLive: true,
    })
  }
  return results
}

/**
 * 解析 Picsum（精选 Unsplash 摄影）列表为标准 CatalogPhoto 列表（PV07 / E18）：
 * Picsum 接口不包含真实题材元数据，禁止按 ID 模运算虚构「城市/静物/自然」分类标签，
 * 统一保留真实摄影师署名与空标签 `[]`，仅出现在「全部」中避免误归类。
 */
export function normalizePicsumPhotos(
  payload: unknown,
  dateKey: string,
): CatalogPhoto[] {
  if (!Array.isArray(payload)) return []
  const allowSave = isSourceSaveAllowed('picsum')
  const results: CatalogPhoto[] = []
  const seen = new Set<string>()
  for (let i = 0; i < payload.length; i++) {
    const raw = payload[i] as Record<string, unknown> | null
    if (!raw || typeof raw !== 'object') continue
    const rawId =
      typeof raw.id === 'string' || typeof raw.id === 'number'
        ? String(raw.id)
        : ''
    if (!/^[a-zA-Z0-9_-]{1,84}$/.test(rawId) || seen.has(rawId)) continue
    seen.add(rawId)
    const author =
      typeof raw.author === 'string' && raw.author.trim()
        ? raw.author.trim()
        : 'Unsplash 摄影师'
    const canonical =
      typeof raw.url === 'string'
        ? normalizeHttpsUrl(raw.url, true) ?? 'https://unsplash.com/'
        : 'https://unsplash.com/'
    const previewUrl = `https://picsum.photos/id/${rawId}/1080/1440`
    const downloadUrl = `https://picsum.photos/id/${rawId}/1440/1920`

    results.push({
      id: `live_picsum_${rawId}`,
      title: Array.from(`摄影精选 · ${author}`).slice(0, 32).join(''),
      tags: [],
      date: dateKey,
      pic: picFallback(rawId),
      save: allowSave,
      imageUrl: previewUrl,
      downloadUrl,
      sourceName: 'Picsum · Unsplash',
      credit: author,
      license: 'Unsplash 开放摄影许可',
      canonicalUrl: canonical,
      isLive: true,
    })
  }
  return results
}

function inferArticleChannel(
  sourceKey: 'ifanr' | 'toodaylab' | 'sspai',
  title: string,
  categories: string[],
): { channel: string; kindHint: 'photography' | 'essay' | 'featured' } {
  const joined = `${title} ${categories.join(' ')}`
  if (/摄影|相机|胶片|镜头|光影|壁纸|画册|展览|建筑|空间|设计|美学|色彩|MUJI|咖啡/.test(joined)) {
    return { channel: '设计', kindHint: 'photography' }
  }
  if (sourceKey === 'toodaylab') {
    return { channel: '设计', kindHint: 'photography' }
  }
  if (sourceKey === 'sspai') {
    return {
      channel: /应用|效率|工具|App|iOS|Android/.test(joined) ? '应用' : '科技',
      kindHint: 'essay',
    }
  }
  return {
    channel: /应用|系统|工具|手机|耳机|音响|数码/.test(joined) ? '科技' : '应用',
    kindHint: 'featured',
  }
}

/** 将单个中文 RSS 源 XML 标准化为 CatalogArticle 列表。 */
export function normalizeRssArticles(
  xml: string,
  sourceKey: 'ifanr' | 'toodaylab' | 'sspai',
  sourceName: string,
  fallbackDate: string,
  limit = 6,
): CatalogArticle[] {
  const parsed = parseFeedXml(xml, fallbackDate, limit)
  return parsed.map((item) => {
    const idSeed = item.link ?? `${sourceKey}:${item.title}`
    const id = `live_${sourceKey}_${stableSlug(idSeed)}`
    const { channel, kindHint } = inferArticleChannel(
      sourceKey,
      item.title,
      item.categories,
    )
    return {
      id,
      title: item.title,
      channel,
      date: item.date,
      pic: picFallback(id),
      url: item.link,
      body: item.body,
      imageUrl: item.imageUrl ?? undefined,
      sourceName,
      credit: item.author ? `${item.author} · ${sourceName}` : sourceName,
      license: '公开 RSS 摘要 · 原文版权归原作者所有',
      kindHint,
      isLive: true,
    }
  })
}

/** 将多条「一言」诗词/文学/哲学短句编排为一篇当日中文随笔卡片。 */
export function normalizeHitokotoEssay(
  entries: unknown[],
  dateKey: string,
): CatalogArticle | null {
  const lines: string[] = []
  const seen = new Set<string>()
  for (const item of entries) {
    if (!item || typeof item !== 'object') continue
    const rec = item as Record<string, unknown>
    const text = typeof rec.hitokoto === 'string' ? rec.hitokoto.trim() : ''
    if (!text || seen.has(text)) continue
    seen.add(text)
    const from = typeof rec.from === 'string' && rec.from.trim() ? `《${rec.from.trim()}》` : ''
    const who =
      typeof rec.from_who === 'string' && rec.from_who.trim()
        ? rec.from_who.trim()
        : ''
    const cite = [who, from].filter(Boolean).join(' ')
    lines.push(cite ? `${text}\n—— ${cite}` : text)
  }
  if (!lines.length) return null
  const id = `live_hitokoto_${dateKey.replace(/-/g, '')}`
  return {
    id,
    title: `今日短笺 · ${dateKey.slice(5)}`,
    channel: '设计',
    date: dateKey,
    pic: picFallback(id),
    url: 'https://hitokoto.cn/',
    body: lines.join('\n\n'),
    sourceName: '一言 · 诗词文学',
    credit: 'Hitokoto 开放语录',
    license: '开放公益接口 · 仅个人阅读摘录',
    kindHint: 'essay',
    isLive: true,
  }
}

/**
 * 将 Audius 开放接口曲目标准化为可直接流播的 LiveTrack 列表（过滤超长混音与不可流播条目）。
 * 异常字符 ID 清洗后若与原始 `audiusId` 不一致，附加 `_${stableSlug(rawId)}` 防止不同原始 ID 碰撞（E19）；
 * 常规纯 `[a-zA-Z0-9_-]` ID 完全保留 `live_audius_${safeId}` 历史兼容格式。
 */
export function normalizeAudiusTracks(payload: unknown, limit = 10): LiveTrack[] {
  if (!payload || typeof payload !== 'object' || !('data' in payload)) return []
  const rows = (payload as { data?: unknown }).data
  if (!Array.isArray(rows)) return []

  const results: LiveTrack[] = []
  const seenRaw = new Set<string>()
  const seenIds = new Set<string>()
  for (const item of rows) {
    if (results.length >= limit) break
    if (!item || typeof item !== 'object') continue
    const raw = item as Record<string, unknown>
    const rawId = typeof raw.id === 'string' ? raw.id.trim() : ''
    if (!rawId || seenRaw.has(rawId)) continue
    if (raw.is_streamable === false) continue

    const duration = typeof raw.duration === 'number' && Number.isFinite(raw.duration)
      ? Math.round(raw.duration)
      : 0
    // 筛掉 90 秒以内短片段与 7 分钟以上长混音，确保画报伴听都是完整精致的单曲
    if (duration < 90 || duration > 420) continue

    const title = typeof raw.title === 'string' ? raw.title.trim() : ''
    if (!title) continue

    const user =
      raw.user && typeof raw.user === 'object'
        ? (raw.user as Record<string, unknown>)
        : null
    const artist =
      user && typeof user.name === 'string' && user.name.trim()
        ? user.name.trim()
        : 'Audius 独立音乐人'

    const artwork =
      raw.artwork && typeof raw.artwork === 'object'
        ? (raw.artwork as Record<string, unknown>)
        : null
    const coverCandidate =
      (artwork && typeof artwork['480x480'] === 'string' && artwork['480x480']) ||
      (artwork && typeof artwork['150x150'] === 'string' && artwork['150x150']) ||
      null
    const coverUrl = normalizeHttpsUrl(coverCandidate, false) ?? undefined

    const id = audiusTrackId(rawId)
    if (!id || seenIds.has(id)) continue
    seenRaw.add(rawId)
    seenIds.add(id)

    const permalink =
      typeof raw.permalink === 'string' && raw.permalink.startsWith('/')
        ? normalizeHttpsUrl(`https://audius.co${raw.permalink}`)
        : 'https://audius.co/'

    results.push({
      id,
      audiusId: rawId,
      title: Array.from(title).slice(0, 64).join(''),
      artist: Array.from(artist).slice(0, 48).join(''),
      pic: picFallback(id),
      seconds: duration,
      streamUrl: buildAudiusStreamUrl(rawId),
      coverUrl,
      genre: typeof raw.genre === 'string' ? raw.genre : undefined,
      sourceName: 'Audius 开放音乐',
      license: 'Audius 开放流媒体 · 创作者署名',
      canonicalUrl: permalink ?? 'https://audius.co/',
      isRemote: true,
    })
  }
  return results
}

/**
 * 按当日日期、当前时段（晨刊/午刊/晚刊/夜刊）与「换一批」偏移确定性编排 5 期画报：
 * 每期串联 1 张图 + 1 篇文 + 1 首配乐；任一域缺失时自动补齐内置样本。
 */
export function buildCuratedEditions(params: {
  livePhotos: readonly CatalogPhoto[]
  liveArticles: readonly CatalogArticle[]
  liveTracks: readonly LiveTrack[]
  fallbackEditions: readonly { photo: string; article: string; track: string; coverTitle: string }[]
  dateKey: string
  slotIndex?: number
  exploreOffset?: number
}): CuratedEdition[] {
  const { livePhotos, liveArticles, liveTracks, fallbackEditions } = params
  const hasAnyLive =
    livePhotos.length > 0 || liveArticles.length > 0 || liveTracks.length > 0
  if (!hasAnyLive) {
    return fallbackEditions.map((e) => ({ ...e, isLive: false }))
  }

  const slot = Math.max(0, Math.floor(params.slotIndex ?? 0))
  const offset = Math.max(0, Math.floor(params.exploreOffset ?? 0))
  const count = Math.max(4, Math.min(5, livePhotos.length || 4))
  const photoShift = livePhotos.length
    ? (slot * 3 + offset * 5) % livePhotos.length
    : 0
  const articleShift = liveArticles.length
    ? (slot * 3 + offset * 4) % liveArticles.length
    : 0
  const trackShift = liveTracks.length
    ? (slot * 2 + offset * 3) % liveTracks.length
    : 0

  const editions: CuratedEdition[] = []
  for (let i = 0; i < count; i++) {
    const fb = fallbackEditions[i % fallbackEditions.length]
    const photo = livePhotos.length
      ? livePhotos[(photoShift + i) % livePhotos.length]
      : undefined
    const article = liveArticles.length
      ? liveArticles[(articleShift + i) % liveArticles.length]
      : undefined
    const track = liveTracks.length
      ? liveTracks[(trackShift + i) % liveTracks.length]
      : undefined
    const coverTitle = photo?.title
      ? Array.from(photo.title).slice(0, 14).join('')
      : fb.coverTitle
    editions.push({
      photo: photo?.id ?? fb.photo,
      article: article?.id ?? fb.article,
      track: track?.id ?? fb.track,
      coverTitle,
      subtitle: photo?.credit,
      isLive: Boolean(photo || article || track),
    })
  }
  return editions
}

/**
 * 按域并行拉取全站免费零密钥实时数据源，壁纸 / 阅读 / 音乐三域独立结算互不阻塞（E06）。
 * 每域完成时立即触发 `options.onDomainReady` 增量回调，使快域（如壁纸）先上屏而不等待慢域（如 Audius）；
 * 被运行期撤回/禁用的源自动跳过网络请求（E18）。
 */
export async function fetchAllLiveSources(
  now?: number,
  options?: FetchAllLiveOptions,
): Promise<LiveFetchReport> {
  const hasFixedNow = typeof now === 'number' && Number.isFinite(now)
  const startNow = hasFixedNow ? now : Date.now()
  const stamp = () => (hasFixedNow ? startNow : Date.now())
  const dateKey = todayDateKey(startNow)
  const prefs = options?.prefs ?? DEFAULT_CONTENT_PREFS
  const offset = Math.max(0, Math.floor(options?.pageOffset ?? 0))
  // 根据自然日 + 「换一批」偏移滚动 Picsum 分页（1–28 页），每次探索都能看到新摄影
  const daySeed = ((Number(dateKey.replace(/-/g, '')) + offset) % 28) + 1
  const enabledSources = new Set<ArticleSourceKey>(prefs.articleSources)
  const signal = options?.signal
  const fetchImpl = options?.fetchImpl

  let firstPhotoUrl: string | undefined

  // 1. 图片域独立拉取与结算
  const photosTask = (async () => {
    const [bingRes, picsumRes] = await Promise.allSettled([
      isSourceDisabled('bing')
        ? Promise.resolve(null)
        : httpGetJson(
            'https://www.bing.com/HPImageArchive.aspx?format=js&idx=0&n=8&mkt=zh-CN',
            { timeoutMs: 6500, retries: 1, signal, fetchImpl },
          ),
      isSourceDisabled('picsum')
        ? Promise.resolve(null)
        : httpGetJson(`https://picsum.photos/v2/list?page=${daySeed}&limit=10`, {
            timeoutMs: 6500,
            retries: 1,
            signal,
            fetchImpl,
          }),
    ])

    const photoSources: string[] = []
    const rawPhotos: CatalogPhoto[] = []
    if (!isSourceDisabled('bing') && bingRes.status === 'fulfilled' && bingRes.value) {
      const bing = normalizeBingPhotos(bingRes.value, dateKey)
      if (bing.length) {
        rawPhotos.push(...bing)
        photoSources.push('Bing 每日一图')
      }
    }
    if (!isSourceDisabled('picsum') && picsumRes.status === 'fulfilled' && picsumRes.value) {
      const picsum = normalizePicsumPhotos(picsumRes.value, dateKey)
      if (picsum.length) {
        rawPhotos.push(...picsum)
        photoSources.push('Picsum · Unsplash')
      }
    }
    // 若用户执行了「换一批」(offset > 0)，将新拉取的 Picsum 摄影置于 Bing 之前提升新鲜感
    const orderedPhotos =
      offset > 0
        ? [
            ...rawPhotos.filter((p) => p.id.startsWith('live_picsum_')),
            ...rawPhotos.filter((p) => !p.id.startsWith('live_picsum_')),
          ]
        : rawPhotos
    const photos = rankPhotosByMood(orderedPhotos, prefs.wallpaperMood)
    if (photos[0]?.imageUrl) firstPhotoUrl = photos[0].imageUrl
    const fetchedAt = stamp()
    const ok = photos.length > 0
    options?.onDomainReady?.({
      domain: 'photos',
      fetchedAt,
      dateKey,
      items: photos,
      sources: photoSources,
      ok,
    })
    return { photos, photoSources, fetchedAt: ok ? fetchedAt : null }
  })()

  // 2. 阅读域独立拉取与结算
  const articlesTask = (async () => {
    const [toodayRes, ifanrRes, sspaiRes, hitokotoRes] = await Promise.allSettled([
      enabledSources.has('toodaylab') && !isSourceDisabled('toodaylab')
        ? httpGetText('https://www.toodaylab.com/feed', {
            timeoutMs: 6500,
            retries: 1,
            signal,
            fetchImpl,
          })
        : Promise.resolve(''),
      enabledSources.has('ifanr') && !isSourceDisabled('ifanr')
        ? httpGetText('https://www.ifanr.com/feed', {
            timeoutMs: 6500,
            retries: 1,
            signal,
            fetchImpl,
          })
        : Promise.resolve(''),
      enabledSources.has('sspai') && !isSourceDisabled('sspai')
        ? httpGetText('https://sspai.com/feed', {
            timeoutMs: 6500,
            retries: 1,
            signal,
            fetchImpl,
          })
        : Promise.resolve(''),
      enabledSources.has('hitokoto') && !isSourceDisabled('hitokoto')
        ? Promise.allSettled([
            httpGetJson('https://v1.hitokoto.cn/?c=i&encode=json', {
              timeoutMs: 5000,
              signal,
              fetchImpl,
            }),
            httpGetJson('https://v1.hitokoto.cn/?c=d&encode=json', {
              timeoutMs: 5000,
              signal,
              fetchImpl,
            }),
            httpGetJson('https://v1.hitokoto.cn/?c=k&encode=json', {
              timeoutMs: 5000,
              signal,
              fetchImpl,
            }),
          ])
        : Promise.resolve<PromiseSettledResult<unknown>[]>([]),
    ])

    const articleSources: string[] = []
    const articleBuckets: CatalogArticle[][] = []
    if (enabledSources.has('toodaylab') && !isSourceDisabled('toodaylab') && toodayRes.status === 'fulfilled' && toodayRes.value) {
      const list = normalizeRssArticles(
        toodayRes.value,
        'toodaylab',
        '理想生活实验室',
        dateKey,
        6,
      )
      if (list.length) {
        articleBuckets.push(list)
        articleSources.push('理想生活实验室')
      }
    }
    if (enabledSources.has('ifanr') && !isSourceDisabled('ifanr') && ifanrRes.status === 'fulfilled' && ifanrRes.value) {
      const list = normalizeRssArticles(
        ifanrRes.value,
        'ifanr',
        '爱范儿',
        dateKey,
        6,
      )
      if (list.length) {
        articleBuckets.push(list)
        articleSources.push('爱范儿')
      }
    }
    if (enabledSources.has('sspai') && !isSourceDisabled('sspai') && sspaiRes.status === 'fulfilled' && sspaiRes.value) {
      const list = normalizeRssArticles(
        sspaiRes.value,
        'sspai',
        '少数派',
        dateKey,
        6,
      )
      if (list.length) {
        articleBuckets.push(list)
        articleSources.push('少数派')
      }
    }
    if (enabledSources.has('hitokoto') && !isSourceDisabled('hitokoto') && hitokotoRes.status === 'fulfilled' && hitokotoRes.value.length) {
      const hitokotoValues = hitokotoRes.value
        .filter((r): r is PromiseFulfilledResult<unknown> => r.status === 'fulfilled')
        .map((r) => r.value)
      const essay = normalizeHitokotoEssay(hitokotoValues, dateKey)
      if (essay) {
        // 若图片域已先行结算则顺手附带当日摄影配图，绝不反向等待图片域
        if (firstPhotoUrl) essay.imageUrl = firstPhotoUrl
        articleBuckets.push([essay])
        articleSources.push('一言')
      }
    }
    // 轮询交错合并多源文章，使封面期次与阅读首屏同时呈现设计、科技、生活与诗词短笺
    const articles: CatalogArticle[] = []
    const maxBucket = Math.max(0, ...articleBuckets.map((b) => b.length))
    for (let i = 0; i < maxBucket; i++) {
      for (const bucket of articleBuckets) {
        if (bucket[i]) articles.push(bucket[i])
      }
    }
    const fetchedAt = stamp()
    const ok = articles.length > 0
    options?.onDomainReady?.({
      domain: 'articles',
      fetchedAt,
      dateKey,
      items: articles,
      sources: articleSources,
      ok,
    })
    return { articles, articleSources, fetchedAt: ok ? fetchedAt : null }
  })()

  // 3. 音乐域独立拉取与结算
  const tracksTask = (async () => {
    const [audiusVibeRes, audiusTrendingRes] = isSourceDisabled('audius')
      ? ([
          { status: 'fulfilled', value: null } as PromiseFulfilledResult<null>,
          { status: 'fulfilled', value: null } as PromiseFulfilledResult<null>,
        ] as const)
      : await Promise.allSettled([
          httpGetJson(
            `https://api.audius.co/v1/tracks/search?query=${encodeURIComponent(prefs.musicVibe)}&app_name=${AUDIUS_APP_NAME}`,
            { timeoutMs: 7500, retries: 1, signal, fetchImpl },
          ),
          httpGetJson(
            `https://api.audius.co/v1/tracks/trending?time=week&limit=16&app_name=${AUDIUS_APP_NAME}`,
            { timeoutMs: 7500, retries: 1, signal, fetchImpl },
          ),
        ])

    const trackSources: string[] = []
    const trackMap = new Map<string, LiveTrack>()
    if (!isSourceDisabled('audius') && audiusVibeRes.status === 'fulfilled' && audiusVibeRes.value) {
      for (const t of normalizeAudiusTracks(audiusVibeRes.value, 8)) {
        trackMap.set(t.id, t)
      }
    }
    if (!isSourceDisabled('audius') && audiusTrendingRes.status === 'fulfilled' && audiusTrendingRes.value) {
      for (const t of normalizeAudiusTracks(audiusTrendingRes.value, 10)) {
        if (!trackMap.has(t.id)) trackMap.set(t.id, t)
      }
    }
    const tracks = Array.from(trackMap.values()).slice(0, 12)
    if (tracks.length) trackSources.push('Audius 开放音乐')
    const fetchedAt = stamp()
    const ok = tracks.length > 0
    options?.onDomainReady?.({
      domain: 'tracks',
      fetchedAt,
      dateKey,
      items: tracks,
      sources: trackSources,
      ok,
    })
    return { tracks, trackSources, fetchedAt: ok ? fetchedAt : null }
  })()

  const [photoResult, articleResult, trackResult] = await Promise.all([
    photosTask,
    articlesTask,
    tracksTask,
  ])

  const domainFetchedAt: DomainFetchedAt = {
    photos: photoResult.fetchedAt,
    articles: articleResult.fetchedAt,
    tracks: trackResult.fetchedAt,
  }
  const latestFetchedAt = Math.max(
    startNow,
    domainFetchedAt.photos ?? 0,
    domainFetchedAt.articles ?? 0,
    domainFetchedAt.tracks ?? 0,
  )

  return {
    fetchedAt: latestFetchedAt,
    dateKey,
    domainFetchedAt,
    photos: photoResult.photos,
    articles: articleResult.articles,
    tracks: trackResult.tracks,
    sources: {
      photos: photoResult.photoSources,
      articles: articleResult.articleSources,
      tracks: trackResult.trackSources,
    },
  }
}
