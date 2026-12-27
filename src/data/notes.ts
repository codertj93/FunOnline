/**
 * 个人随笔与日记笔记数据层（N1 扩展 · 本地持久化 + 草稿防丢自动缓存）
 *
 * 设计约束：
 * 1. 所有随笔与未发布草稿均保存在本机 SQLite preferences（'localNotes' / 'noteDraft'），
 *    不依赖网络、不上传任何内容；
 * 2. 随笔稳定 ID 采用 note_<ts>_<rand> 格式，满足 SQLite favorites validId 规则，天然支持收藏与搜索；
 * 3. E01 跨稿隔离：更新已有随笔（命中 input.id）时绝不清除独立的新稿草稿（除非草稿本身属于该 input.id），
 *    仅在新建随笔成功落盘后清除无 id 的新稿草稿；
 * 4. E02 / E22 故障显式化：saveNoteDraft / clearNoteDraft 必须返回真实写入结果 boolean，
 *    所有随笔/草稿读写与解析异常统一记入 notesWrite 故障域，绝不误计入 audioSnapshot；
 * 5. E02 / E16 附件引用守卫：导出 isCoverUriReferenced，回收临时封面或旧封面时拒绝误删仍被引用的文件。
 */
import { create } from 'zustand'
import { art } from '@/data/catalog'
import { persist, persistNotes, value } from '@/data/library'
import { forgetRecent } from '@/data/visits'
import { recordFault } from '@/platform/diagnostics'

export const NOTE_CATEGORIES = ['随笔', '日记', '摄影', '摘录'] as const
export type NoteCategory = (typeof NOTE_CATEGORIES)[number]

export type LocalNote = {
  id: string
  title: string
  body: string
  channel: NoteCategory
  pic: number
  /** 用户从本机相册或拍照设置的自定义封面图 file:// 路径 */
  coverUri?: string
  date: string
  createdAt: number
  updatedAt: number
  isLocal: true
}

export type NoteDraft = {
  id?: string
  title: string
  body: string
  channel: NoteCategory
  pic: number
  coverUri?: string
  savedAt: number
}

/** 统一解析个人随笔或文章的封面图资源（有本机自定义封面优先展示）。 */
export function noteCoverSource(item: {
  pic: number
  coverUri?: string
}): number | { uri: string } {
  if (item.coverUri && item.coverUri.startsWith('file://')) {
    return { uri: item.coverUri }
  }
  return art[item.pic % art.length]
}

const validNoteId = (id: unknown): id is string =>
  typeof id === 'string' && /^note_[a-zA-Z0-9_-]{4,64}$/.test(id)

export function formatNoteDate(timestamp: number): string {
  const d = new Date(timestamp)
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

/** 校验随笔标题与正文长度边界（标题 1–60 字，正文 1–5000 字）。 */
export function validateNote(input: {
  title: string
  body: string
}): { ok: boolean; reason?: 'emptyTitle' | 'titleTooLong' | 'emptyBody' | 'bodyTooLong' } {
  const titleLen = Array.from(input.title.trim()).length
  const bodyLen = Array.from(input.body.trim()).length
  if (titleLen === 0) return { ok: false, reason: 'emptyTitle' }
  if (titleLen > 60) return { ok: false, reason: 'titleTooLong' }
  if (bodyLen === 0) return { ok: false, reason: 'emptyBody' }
  if (bodyLen > 5000) return { ok: false, reason: 'bodyTooLong' }
  return { ok: true }
}

/** 解析持久化的本地随笔数组，自动过滤损坏条目。 */
export function parseLocalNotes(raw: string | undefined): LocalNote[] {
  if (!raw) return []
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed
      .filter((item): item is LocalNote => {
        if (!item || typeof item !== 'object') return false
        const n = item as Record<string, unknown>
        return (
          validNoteId(n.id) &&
          typeof n.title === 'string' &&
          n.title.trim().length > 0 &&
          typeof n.body === 'string' &&
          n.body.trim().length > 0 &&
          typeof n.channel === 'string' &&
          NOTE_CATEGORIES.includes(n.channel as NoteCategory) &&
          typeof n.pic === 'number' &&
          Number.isInteger(n.pic) &&
          n.pic >= 0 &&
          typeof n.date === 'string' &&
          typeof n.createdAt === 'number' &&
          typeof n.updatedAt === 'number'
        )
      })
      .map((n) => ({
        ...n,
        coverUri:
          typeof n.coverUri === 'string' && n.coverUri.startsWith('file://')
            ? n.coverUri
            : undefined,
        isLocal: true as const,
      }))
      .sort((a, b) => b.updatedAt - a.updatedAt)
  } catch {
    recordFault('notesWrite')
    return []
  }
}

/** 解析未发布草稿缓存，损坏 JSON 计入 notesWrite 故障域并安全回退 null。 */
export function parseNoteDraft(raw: string | undefined): NoteDraft | null {
  if (!raw) return null
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object') return null
    const d = parsed as Record<string, unknown>
    if (
      typeof d.title !== 'string' ||
      typeof d.body !== 'string' ||
      typeof d.channel !== 'string' ||
      !NOTE_CATEGORIES.includes(d.channel as NoteCategory) ||
      typeof d.pic !== 'number' ||
      typeof d.savedAt !== 'number'
    ) {
      return null
    }
    if (!d.title.trim() && !d.body.trim() && !d.coverUri) return null
    return {
      id: typeof d.id === 'string' && validNoteId(d.id) ? d.id : undefined,
      title: d.title,
      body: d.body,
      channel: d.channel as NoteCategory,
      pic: d.pic,
      coverUri:
        typeof d.coverUri === 'string' && d.coverUri.startsWith('file://')
          ? d.coverUri
          : undefined,
      savedAt: d.savedAt,
    }
  } catch {
    recordFault('notesWrite')
    return null
  }
}

const useNotesStore = create<{ notes: LocalNote[] }>(() => ({
  notes: parseLocalNotes(value('localNotes')),
}))

function commitNotes(notes: LocalNote[], published?: LocalNote, editing = false): boolean {
  try {
    const draft = published && readNoteDraft()
    const clearDraft = Boolean(draft && (editing ? draft.id === published?.id : !draft.id))
    persistNotes(JSON.stringify(notes), clearDraft)
    useNotesStore.setState({ notes })
    return true
  } catch {
    recordFault('notesWrite')
    return false
  }
}

/** 订阅全部个人随笔（按更新时间倒序）。 */
export function useLocalNotes(): LocalNote[] {
  return useNotesStore((state) => state.notes)
}

/** 同步读取全部个人随笔。 */
export function getLocalNotes(): LocalNote[] {
  return useNotesStore.getState().notes
}

/** 根据 ID 查找单篇个人随笔。 */
export function findLocalNote(id: string | undefined): LocalNote | undefined {
  if (!id) return undefined
  return useNotesStore.getState().notes.find((n) => n.id === id)
}

/** 新建或更新一篇个人随笔并落盘。 */
export function saveLocalNote(input: {
  id?: string
  title: string
  body: string
  channel: NoteCategory
  pic: number
  coverUri?: string
}): LocalNote | null {
  const check = validateNote(input)
  if (!check.ok) return null
  const now = Date.now()
  const existing = useNotesStore.getState().notes
  const title = input.title.trim()
  const body = input.body.trim()
  const coverUri =
    input.coverUri && input.coverUri.startsWith('file://')
      ? input.coverUri
      : undefined

  if (input.id) {
    const idx = existing.findIndex((n) => n.id === input.id)
    if (idx >= 0) {
      const updated: LocalNote = {
        ...existing[idx],
        title,
        body,
        channel: input.channel,
        pic: input.pic,
        coverUri,
        date: formatNoteDate(now),
        updatedAt: now,
      }
      const next = [updated, ...existing.filter((n) => n.id !== input.id)]
      return commitNotes(next, updated, true) ? updated : null
    }
    // 旧文可能已在另一入口删除，禁止将失效更新降格为新建并误清草稿。
    return null
  }

  const created: LocalNote = {
    id: `note_${now.toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    title,
    body,
    channel: input.channel,
    pic: input.pic,
    coverUri,
    date: formatNoteDate(now),
    createdAt: now,
    updatedAt: now,
    isLocal: true,
  }
  return commitNotes([created, ...existing], created) ? created : null
}

/** 删除指定个人随笔。 */
export function deleteLocalNote(id: string): boolean {
  const existing = useNotesStore.getState().notes
  if (!existing.some((n) => n.id === id)) return false
  if (!commitNotes(existing.filter((n) => n.id !== id))) return false
  forgetRecent('article', id)
  return true
}

/** 读取未发布的本地随笔草稿。 */
export function readNoteDraft(): NoteDraft | null {
  return parseNoteDraft(value('noteDraft'))
}

/**
 * 检查指定封面文件是否仍被任意已保存随笔或当前持久化草稿引用（E02 / E16）。
 * 用于删除旧封面或临时封面前的最终安全守卫，杜绝写失败或跨稿切换时误删已提交附件。
 */
export function isCoverUriReferenced(uri: string | undefined): boolean {
  if (!uri) return false
  if (useNotesStore.getState().notes.some((n) => n.coverUri === uri)) {
    return true
  }
  return readNoteDraft()?.coverUri === uri
}

/**
 * 缓存未发布草稿到本机，防止意外退出丢失编辑内容（E02）。
 * 返回值严格反映本机 SQLite 写入结果；写入失败时记 notesWrite 故障并返回 false，绝不静默吞错。
 */
export function saveNoteDraft(draft: Omit<NoteDraft, 'savedAt'>): boolean {
  if (!draft.title.trim() && !draft.body.trim() && !draft.coverUri) {
    return clearNoteDraft()
  }
  try {
    persist(
      'noteDraft',
      JSON.stringify({ ...draft, savedAt: Date.now() }),
    )
    return true
  } catch {
    recordFault('notesWrite')
    return false
  }
}

/**
 * 清空本地随笔草稿缓存（E02 / PV03）。
 * 返回值严格反映本机清除是否成功，失败时记 notesWrite 并返回 false，调用方据此保留编辑态不丢稿。
 */
export function clearNoteDraft(): boolean {
  try {
    persist('noteDraft', 'null')
    return true
  } catch {
    recordFault('notesWrite')
    return false
  }
}
