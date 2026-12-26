/**
 * 纯领域规则模块（无 React / 原生依赖，供 UI 与单元测试直接复用）
 *
 * 覆盖：搜索词 1–40 码点裁剪、最近 10 条大小写无关去重、壁纸排序、外链 HTTPS 域名白名单、
 * 意见反馈 10–500 码点与邮箱校验、播放队列三模式推进（含随机整轮无重复洗牌）及滑动手势判向。
 */
/** 与网关 Id、SQLite 收藏及本地内容生成器保持一致。 */
export const validId = (v: unknown): v is string =>
  typeof v === 'string' && /^[a-zA-Z0-9_-]{1,96}$/.test(v)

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
export function validFeedback(text: string, email: string) {
  const n = Array.from(text.trim()).length
  return (
    n >= 10 &&
    n <= 500 &&
    (!email.trim() || /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim()))
  )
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
