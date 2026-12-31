/**
 * 零依赖 RSS 2.0 / Atom 解析与 HTML 正文清洗纯函数模块
 *
 * 设计约束：
 * 1. 纯 TypeScript 实现，无 DOM/第三方解析库依赖，在 React Native Hermes 与 Node 单元测试均可直接运行；
 * 2. 强制剥离 script/style/iframe 与所有 HTML 标签，反转常见实体，保留清晰分段与首张合法 HTTPS 配图；
 * 3. 自动将协议相对链接（//host/...）与白名单媒体站的 http 链接规范化为 https://，拒绝 javascript:/data: 等危险协议。
 */

export type ParsedFeedItem = {
  title: string
  link: string | null
  author: string | null
  date: string
  body: string
  imageUrl: string | null
  categories: string[]
}

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  mdash: '—',
  ndash: '–',
  hellip: '…',
  ldquo: '“',
  rdquo: '”',
  lsquo: '‘',
  rsquo: '’',
  middot: '·',
  copy: '©',
}

/** 解码常见 HTML 命名实体与十进制/十六进制数字实体。 */
export function decodeHtmlEntities(input: string): string {
  if (!input) return ''
  return input.replace(
    /&(#[xX][0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g,
    (match, token: string) => {
      if (token.startsWith('#x') || token.startsWith('#X')) {
        const code = Number.parseInt(token.slice(2), 16)
        return Number.isFinite(code) && code > 0 && code <= 0x10ffff
          ? String.fromCodePoint(code)
          : match
      }
      if (token.startsWith('#')) {
        const code = Number.parseInt(token.slice(1), 10)
        return Number.isFinite(code) && code > 0 && code <= 0x10ffff
          ? String.fromCodePoint(code)
          : match
      }
      const key = token.toLowerCase()
      return Object.hasOwn(NAMED_ENTITIES, key) ? NAMED_ENTITIES[key] : match
    },
  )
}

/** 去除 XML CDATA 包装。 */
function unwrapCdata(raw: string): string {
  const trimmed = raw.trim()
  const cdata = trimmed.match(/^<!\[CDATA\[([\s\S]*?)\]\]>$/)
  return cdata ? cdata[1] : trimmed
}

/** 将候选 URL 规范化为安全 HTTPS 地址；拒绝非 http(s) 协议与携带凭据的链接。 */
export function normalizeHttpsUrl(
  raw: string | null | undefined,
  upgradeHttp = false,
): string | null {
  if (!raw) return null
  let value = decodeHtmlEntities(raw).trim()
  if (!value) return null
  if (value.startsWith('//')) value = 'https:' + value
  if (upgradeHttp && value.startsWith('http://')) {
    value = 'https://' + value.slice('http://'.length)
  }
  try {
    const parsed = new URL(value)
    if (parsed.protocol !== 'https:') return null
    if (parsed.username || parsed.password) return null
    return parsed.toString()
  } catch {
    return null
  }
}

/**
 * 从一段 HTML 中提取首张有效 HTTPS 静态配图（忽略像素统计图与头像占位图）：
 * - 优先选用非 GIF 的静态图片（JPG/PNG/WebP），避免部分资讯站首图为多帧轮播 GIF 导致
 *   阅读页封面观感类似“反复自动刷新”并持续消耗解码算力；
 * - 仅当全文无任何静态配图时才降级回落至首张 GIF。
 */
export function extractFirstImage(html: string): string | null {
  if (!html) return null
  const decoded = decodeMarkup(html)
  const regex = /<img[^>]+(?:src|data-src)\s*=\s*["']([^"']+)["'][^>]*>/gi
  let match: RegExpExecArray | null
  let gifFallback: string | null = null
  while ((match = regex.exec(decoded)) !== null) {
    const candidate = normalizeHttpsUrl(match[1], true)
    if (!candidate) continue
    if (/\/(pixel|beacon|spacer|emoji|avatar|gravatar)\b/i.test(candidate)) {
      continue
    }
    if (/\.gif(?:$|[?#])/i.test(candidate)) {
      gifFallback ??= candidate
      continue
    }
    return candidate
  }
  return gifFallback
}

/** XML、CDATA 与 HTML 可能各转义一次，限制解码次数，避免恶意嵌套无限处理。 */
function decodeMarkup(input: string): string {
  let text = input
  for (let depth = 0; depth < 3 && text.includes('&'); depth++) {
    const decoded = decodeHtmlEntities(text)
    if (decoded === text) break
    text = decoded
  }
  return text
}

/** 只匹配标签形态，正文里的 1 < 2 和 3 > 2 需要原样保留。 */
export function htmlToPlainText(rawHtml: string, maxChars = 8000): string {
  if (!rawHtml || maxChars <= 0) return ''
  const text = decodeMarkup(rawHtml)
    .replace(/<!--[\s\S]*?(?:-->|$)/g, ' ')
    .replace(/<(script|style|iframe)\b[^>]*>[\s\S]*?(?:<\/\1\s*>|$)/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(?:p|div|li|h[1-6]|blockquote|article|section|figure)\s*>/gi, '\n\n')
    .replace(/<\/?[a-z][\w:-]*(?=[\s/>])(?:[^<>"']|"[^"]*"|'[^']*')*>/gi, '')
    .replace(/<\/?(?:a|img|span|div|p|iframe|script|style)\b[^<>]*$/i, '')
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t\u00A0]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/#?欢迎关注爱范儿官方微信公众号[\s\S]*$/g, '')
    .replace(/(?:点击)?(?:查看全文|阅读全文|阅读原文)\s*$/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .replace(/[、，,]?[ \n]{0,3}[[【（(]?[ \n]{0,3}(?:\.{3,}|…+)[ \n]{0,3}[\]】）)]?$/u, '…')

  if (text.length <= maxChars) return text
  const chars = Array.from(text)
  if (chars.length <= maxChars) return text
  const prefix = chars.slice(0, maxChars - 1).join('').trimEnd()
  const boundary = prefix.search(/[。！？!?\n][^。！？!?\n]*$/u)
  return (boundary >= prefix.length / 3 ? prefix.slice(0, boundary + 1).trimEnd() : prefix) + '…'
}

/** 旧版缓存可能保留了实体解码后的裸标签，仅修正网络稿件，不处理个人随笔。 */
export function cleanFeedArticle<T extends { title: string; body: string }>(item: T): T {
  return {
    ...item,
    title: htmlToPlainText(item.title, 300),
    body: typeof item.body === 'string' ? htmlToPlainText(item.body) : '',
  }
}

/** 将 RFC 2822 / ISO 8601 发布时间统一格式化为 YYYY-MM-DD。 */
export function formatIsoDate(raw: string | null | undefined, fallbackDate: string): string {
  if (!raw) return fallbackDate
  const parsed = Date.parse(raw.trim())
  if (!Number.isFinite(parsed)) return fallbackDate
  const d = new Date(parsed)
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

function readTag(block: string, tagName: string): string | null {
  const escaped = tagName.replace(/[:]/g, '\\:')
  const regex = new RegExp(`<${escaped}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${escaped}>`, 'i')
  const match = block.match(regex)
  if (!match) return null
  return unwrapCdata(match[1])
}

function readAllTags(block: string, tagName: string): string[] {
  const escaped = tagName.replace(/[:]/g, '\\:')
  const regex = new RegExp(`<${escaped}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${escaped}>`, 'gi')
  const results: string[] = []
  let match: RegExpExecArray | null
  while ((match = regex.exec(block)) !== null) {
    const clean = decodeHtmlEntities(unwrapCdata(match[1])).trim()
    if (clean) results.push(clean)
  }
  return results
}

function readAtomLink(block: string): string | null {
  const alt = block.match(/<link[^>]+rel=["']alternate["'][^>]+href=["']([^"']+)["']/i)
  if (alt) return alt[1]
  const href = block.match(/<link[^>]+href=["']([^"']+)["']/i)
  return href ? href[1] : null
}

function readMediaImage(block: string): string | null {
  const imageTag = readTag(block, 'image')
  if (imageTag) {
    const url = normalizeHttpsUrl(imageTag, true)
    if (url) return url
  }
  const enclosure = block.match(
    /<enclosure[^>]+type=["']image\/[^"']+["'][^>]+url=["']([^"']+)["']/i,
  )
  if (enclosure) {
    const url = normalizeHttpsUrl(enclosure[1], true)
    if (url) return url
  }
  const media = block.match(/<media:(?:content|thumbnail)[^>]+url=["']([^"']+)["']/i)
  if (media) {
    const url = normalizeHttpsUrl(media[1], true)
    if (url) return url
  }
  return null
}

/**
 * 解析标准 RSS 2.0 (<item>) 或 Atom (<entry>) XML 文档。
 * @param xml 原始 Feed 文本。
 * @param fallbackDate 条目缺少日期时回落的 YYYY-MM-DD 字符串。
 * @param limit 最多解析条目数，避免超大 Feed 占用内存。
 */
export function parseFeedXml(
  xml: string,
  fallbackDate: string,
  limit = 12,
): ParsedFeedItem[] {
  if (!xml || xml.length < 32) return []
  const items: ParsedFeedItem[] = []
  const isRss = /<item[\s>]/i.test(xml)
  const blockRegex = isRss
    ? /<item(?:\s[^>]*)?>([\s\S]*?)<\/item>/gi
    : /<entry(?:\s[^>]*)?>([\s\S]*?)<\/entry>/gi

  let match: RegExpExecArray | null
  while ((match = blockRegex.exec(xml)) !== null && items.length < limit) {
    const block = match[1]
    const rawTitle = readTag(block, 'title')
    const title = htmlToPlainText(rawTitle ?? '', 300)
    if (!title) continue

    const rawLink = isRss ? readTag(block, 'link') : readAtomLink(block)
    const link = normalizeHttpsUrl(rawLink, true)

    const rawAuthor =
      readTag(block, 'dc:creator') ??
      readTag(block, 'author') ??
      readTag(block, 'name')
    const author = rawAuthor ? htmlToPlainText(rawAuthor, 48) || null : null

    const rawDate =
      readTag(block, 'pubDate') ??
      readTag(block, 'published') ??
      readTag(block, 'updated')
    const date = formatIsoDate(rawDate, fallbackDate)

    const contentEncoded =
      readTag(block, 'content:encoded') ?? readTag(block, 'content')
    const description =
      readTag(block, 'description') ?? readTag(block, 'summary')
    // 描述里的链接和图片可能比全文还长，按可读文字量选择，配图独立回退。
    const content = htmlToPlainText(contentEncoded ?? '')
    const summary = htmlToPlainText(description ?? '')
    const body = content.length >= summary.length ? content : summary
    const imageUrl = readMediaImage(block) ?? extractFirstImage(contentEncoded ?? '') ??
      extractFirstImage(description ?? '')
    const categories = readAllTags(block, 'category')

    items.push({
      title,
      link,
      author,
      date,
      body,
      imageUrl,
      categories,
    })
  }
  return items
}
