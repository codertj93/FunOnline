/**
 * P1 · 浏览与收听共用一份有界本机足迹。一次 SQLite 写入即可清空两栏，
 * 换批时只补回公开内容的展示快照，随笔、本地文件和内置样本仅保存标识。
 */
import { create } from 'zustand'
import { persist, value } from '@/data/library'
import { allowedURL, matchesStoredAudiusId, contentKey, validId } from '@/data/rules'
import { htmlToPlainText } from '@/data/rss'
import { recordFault } from '@/platform/diagnostics'
import type { CatalogArticle, CatalogPhoto } from './liveSources'
import type { PlayableTrack, RemoteTrack } from './localTracks'

const limit = 30
const maxHistoryLength = 1024 * 1024
type Visit =
  | { kind: 'photo'; id: string; photo?: CatalogPhoto }
  | { kind: 'article'; id: string; article?: CatalogArticle }
type Song = { id: string; track?: Omit<RemoteTrack, 'streamUrl'> }
type History = { visits: Visit[]; songs: Song[] }
const empty = (): History => ({ visits: [], songs: [] })

function isRow(raw: unknown): raw is Record<string, unknown> {
  return !!raw && typeof raw === 'object' && !Array.isArray(raw)
}

function text(raw: unknown, max = 160): string {
  return typeof raw === 'string' ? raw.slice(0, max) : ''
}

/** 仅重用公开 HTTPS 资源，凭据和临时授权链接不能进入足迹。 */
function publicUrl(raw: unknown): string | undefined {
  if (typeof raw !== 'string' || raw.length > 2048) return
  try {
    const url = new URL(raw)
    if (url.protocol !== 'https:' || url.username || url.password) return
    if (Array.from(url.searchParams.keys()).some(key => /token|sign|auth|key|expires/i.test(key))) return
    return url.href
  } catch {
    return undefined
  }
}

function picture(raw: unknown): number {
  return typeof raw === 'number' && Number.isSafeInteger(raw) && raw >= 0 ? raw : 0
}

/** 新内容与磁盘数据走同一字段白名单，防止把个人随笔正文或本地封面路径复制进足迹。 */
function visit(kind: Visit['kind'], id: string, item: unknown): Visit {
  if (!id.startsWith('live_') || !isRow(item) || item.id !== id ||
      item.isLive !== true || !text(item.title)) return { kind, id }
  const base = {
    id, title: htmlToPlainText(text(item.title, 600), 300), pic: picture(item.pic), isLive: true,
    date: text(item.date, 16), sourceName: text(item.sourceName),
    credit: text(item.credit), license: text(item.license),
    imageUrl: publicUrl(item.imageUrl),
  }
  if (kind === 'photo') {
    if (!base.imageUrl || !/^live_(bing|picsum)_/.test(id)) return { kind, id }
    return { kind, id, photo: {
      ...base, tags: [], save: item.save === true,
      downloadUrl: publicUrl(item.downloadUrl),
    } }
  }
  if (!/^live_(toodaylab|ifanr|sspai|hitokoto)_/.test(id)) return { kind, id }
  const url = publicUrl(item.url)
  return { kind, id, article: {
    ...base, channel: text(item.channel), body: htmlToPlainText(text(item.body, 16000)),
    url: url && allowedURL(url) ? url : null,
  } }
}

function song(id: string, item: unknown): Song {
  if (!isRow(item) || item.isRemote !== true || item.id !== id ||
      typeof item.audiusId !== 'string' || !matchesStoredAudiusId(id, item.audiusId) ||
      !text(item.title)) return { id }
  return { id, track: {
    id, audiusId: item.audiusId, isRemote: true, title: text(item.title),
    artist: text(item.artist), coverUrl: publicUrl(item.coverUrl),
    sourceName: text(item.sourceName), license: text(item.license),
    pic: picture(item.pic), seconds: picture(item.seconds),
  } }
}

/** 单条坏数据不应丢失其余足迹，也不得按 ID 跨类型合并。 */
function restore(): History {
  const result = empty()
  try {
    const raw = value('recentHistory')
    if (!raw || raw.length > maxHistoryLength) return result
    const data: unknown = JSON.parse(raw)
    if (!isRow(data) || data.version !== 1) return result
    const seen = new Set<string>()
    for (const row of Array.isArray(data.visits) ? data.visits : []) {
      if (!isRow(row) || !validId(row.id) || (row.kind !== 'photo' && row.kind !== 'article')) continue
      const key = contentKey(row.kind, row.id)
      if (seen.has(key)) continue
      seen.add(key)
      result.visits.push(visit(row.kind, row.id, row[row.kind]))
      if (result.visits.length === limit) break
    }
    for (const row of Array.isArray(data.songs) ? data.songs : []) {
      if (!isRow(row) || !validId(row.id) || seen.has(row.id)) continue
      seen.add(row.id)
      result.songs.push(song(row.id, row.track))
      if (result.songs.length === limit) break
    }
  } catch {
    recordFault('recentHistory')
  }
  return result
}

/** 两栏按数组引用独立订阅，播放进度和列表切段都不会重建足迹。 */
export const useRecents = create<History>(restore)

function commit(next: History): boolean {
  try {
    const raw = JSON.stringify({ version: 1, ...next })
    if (raw.length > maxHistoryLength) {
      recordFault('recentHistory')
      return false
    }
    persist('recentHistory', raw)
  } catch {
    recordFault('recentHistory')
    return false
  }
  useRecents.setState(next, true)
  return true
}

/** 只有实际进入预览或正文才记录。相同首项不产生写放大。 */
export function recordVisit(kind: Visit['kind'], id: string, item?: CatalogPhoto | CatalogArticle): boolean {
  if (!validId(id)) return false
  const rows = useRecents.getState()
  if (rows.visits[0]?.kind === kind && rows.visits[0].id === id) return true
  const rest = rows.visits.filter(row => row.kind !== kind || row.id !== id)
  return commit({ ...rows, visits: [visit(kind, id, item), ...rest].slice(0, limit) })
}

/** 仅由当前播放器的实际播放事件触发，排队、缓冲与恢复暂停态均不写入。 */
export function recordListen(track: PlayableTrack): boolean {
  if (!validId(track.id)) return false
  const rows = useRecents.getState()
  if (rows.songs[0]?.id === track.id) return true
  const rest = rows.songs.filter(row => row.id !== track.id)
  return commit({ ...rows, songs: [song(track.id, track), ...rest].slice(0, limit) })
}

/** 删除本地内容时移除对应足迹，避免重新导入后复活。 */
export function forgetRecent(kind: 'article' | 'track', id: string): boolean {
  const rows = useRecents.getState()
  const next = kind === 'track'
    ? { ...rows, songs: rows.songs.filter(row => row.id !== id) }
    : { ...rows, visits: rows.visits.filter(row => row.kind !== kind || row.id !== id) }
  return (next.songs.length === rows.songs.length && next.visits.length === rows.visits.length) || commit(next)
}

/** 清理失败时不发布空列表，避免误报成功。收藏、已读标记与播放快照独立保留。 */
export function clearRecentHistory(): boolean {
  return commit(empty())
}
