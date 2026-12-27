/**
 * 纯领域规则模块（无 React / 原生依赖，供 UI 与单元测试直接复用）
 *
 * 覆盖：搜索词 1–40 码点裁剪、最近 10 条大小写无关去重、壁纸排序、外链 HTTPS 域名白名单、
 * 意见反馈 10–500 码点与邮箱校验、播放队列三模式推进（含随机整轮无重复洗牌）及滑动手势判向。
 */
/** 与网关 Id、SQLite 收藏及本地内容生成器保持一致（保留 live_ / note_ / local_ 前缀兼容 · E19）。 */
export const validId = (v: unknown): v is string =>
  typeof v === 'string' && /^[a-zA-Z0-9_-]{1,96}$/.test(v)

/**
 * 统一跨类型复合索引键 (kind, id)（E19）：
 * 确保异类同 ID（如壁纸 tram 与文章 tram）绝不在索引、去重或缓存中互相覆盖。
 */
export function contentKey(kind: string, id: string): string {
  return `${kind}:${id}`
}

/** 识别内容 ID 来源前缀，仅用于诊断与策略判定，禁止批量改名已有持久化 ID（E19）。 */
export function idOrigin(id: string): 'live' | 'note' | 'local' | 'builtin' {
  if (id.startsWith('live_')) return 'live'
  if (id.startsWith('note_')) return 'note'
  if (id.startsWith('local_')) return 'local'
  return 'builtin'
}

export function term(raw: string) {
  const t = raw.trim()
  return Array.from(t).length <= 40 ? t : ''
}
export function nextHistory(values: string[], raw: string) {
  const t = term(raw)
  return t
    ? [t, ...values.filter((v) => v.toLowerCase() !== t.toLowerCase())].slice(
        0,
        10,
      )
    : values
}
export function filtered<
  T extends { title: string; tags: string[]; id: string; date: string },
>(items: T[], category: string, q: string, latest: boolean) {
  const group = items.filter(
    (x) =>
      (!category || x.tags.includes(category)) &&
      [x.title, ...x.tags].join(' ').toLowerCase().includes(q.toLowerCase()),
  )
  return latest
    ? group.sort(
        (a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id),
      )
    : group
}
/** 允许在系统浏览器中打开的参考原文与开放内容来源白名单（仅接受严格精确匹配的 HTTPS 主机）。 */
const ALLOWED_EXTERNAL_HOSTS = new Set([
  'docs.expo.dev',
  'sspai.com',
  'www.ifanr.com',
  'ifanr.com',
  'www.toodaylab.com',
  'toodaylab.com',
  'hitokoto.cn',
  'unsplash.com',
  'picsum.photos',
  'commons.wikimedia.org',
  'www.bing.com',
  'cn.bing.com',
  'audius.co',
])

export function allowedURL(url: string) {
  try {
    const parsed = new URL(url)
    return (
      parsed.protocol === 'https:' &&
      !parsed.username &&
      !parsed.password &&
      ALLOWED_EXTERNAL_HOSTS.has(parsed.host)
    )
  } catch {
    return false
  }
}
export type FeedbackValidation = {
  ok: boolean
  length: number
  remaining: number
  overBy: number
  bodyError: 'tooShort' | 'tooLong' | null
  emailError: boolean
}

/**
 * 分字段校验意见反馈（PV10）：
 * 区分正文不足 10 字、超过 500 字与非空邮箱格式错误；空邮箱始终合法且不触发邮箱报错。
 */
export function validateFeedback(text: string, email: string): FeedbackValidation {
  const length = Array.from(text.trim()).length
  const remaining = length < 10 ? 10 - length : 0
  const overBy = length > 500 ? length - 500 : 0
  const bodyError = length < 10 ? 'tooShort' : length > 500 ? 'tooLong' : null
  const trimmedEmail = email.trim()
  const emailError = Boolean(
    trimmedEmail && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(trimmedEmail),
  )
  return {
    ok: !bodyError && !emailError,
    length,
    remaining,
    overBy,
    bodyError,
    emailError,
  }
}

export function validFeedback(text: string, email: string) {
  return validateFeedback(text, email).ok
}
export type Order = { index: number; history: number[]; remaining: number[] }
export function advance(
  state: Order,
  count: number,
  mode: number,
  step: 1 | -1,
  ended = false,
  random = Math.random,
): Order {
  if (count <= 1 || (mode === 1 && ended)) return state
  const { index, history, remaining } = state
  if (mode !== 2)
    return { index: (index + step + count) % count, history: [], remaining: [] }
  if (step < 0)
    return history.length
      ? {
          index: history[history.length - 1],
          history: history.slice(0, -1),
          remaining: [index, ...remaining],
        }
      : state
  const pool = remaining.length
    ? [...remaining]
    : Array.from({ length: count }, (_, i) => i).filter((i) => i !== index)
  if (!remaining.length)
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1))
      ;[pool[i], pool[j]] = [pool[j], pool[i]]
    }
  return {
    index: pool[0],
    remaining: pool.slice(1),
    history: [...history, index].slice(-100),
  }
}
export function swipe(dx: number, dy: number, vx: number, width: number) {
  return Math.abs(dx) > Math.abs(dy) * 1.5 &&
    (Math.abs(dx) > width * 0.25 || Math.abs(vx) > 0.65)
    ? dx < 0
      ? 1
      : -1
    : 0
}

/** 短 FNV-1a 哈希（仅输出 [a-z0-9]），确保所有远端条目的稳定 ID 严格通过 SQLite validId 校验。 */
export function stableSlug(seed: string): string {
  let hash = 2166136261
  for (let i = 0; i < seed.length; i++) {
    hash ^= seed.charCodeAt(i)
    hash = Math.imul(hash, 16777619)
  }
  return (hash >>> 0).toString(36)
}

/** 目录、足迹和缓存必须共用同一映射，异常编码不能中断整批播放地址生成。 */
export function audiusTrackId(rawId: unknown): string | undefined {
  if (typeof rawId !== 'string' || !rawId || rawId.length > 512 ||
      rawId === '.' || rawId === '..' || /[\p{Cc}\p{Cs}]/u.test(rawId)) return
  const safeId = rawId.replace(/[^a-zA-Z0-9_-]/g, '')
  if (safeId === rawId && safeId.length <= 84) return `live_audius_${safeId}`
  const prefix = safeId ? `${safeId.slice(0, 70)}_` : ''
  return `live_audius_${prefix}${stableSlug(rawId)}`
}

/**
 * 旧版只剔除源 ID 的非常规字符。仅在原始字段与旧键逐字符匹配时沿用已落盘键，
 * 新目录仍按带摘要的规则生成，避免合并不同的异常源 ID。
 */
export function matchesStoredAudiusId(id: string, raw: string): boolean {
  const current = audiusTrackId(raw)
  if (!current || !validId(id)) return false
  const legacy = raw.replace(/[^a-zA-Z0-9_-]/g, '')
  return id === current || Boolean(legacy && id === 'live_audius_' + legacy)
}
