/** N1 · 阅读分段和偏好纯规则。用稳定稿件 ID 对齐封面、列表与详情，避免按下标错连样稿。 */
const photography = ['light', 'tram', 'leaf', 'arch']
const priorities = [
  ['tram', 'light', 'leaf', 'groove', 'sound', 'offline'],
  photography,
  ['groove', 'sound', 'offline'],
]

/** 只接受规范化的无符号整数，深链脏值统一回首段。 */
export function sectionNumber(input: unknown, count: number): number {
  if (typeof input !== 'string' || !/^[0-9]{1,2}$/.test(input)) return 0
  const n = Number(input)
  return n < count && String(n) === input ? n : 0
}

/** 合并实时活文章、编辑推荐和其余本地文章，保留频道内原序，不修改共享查询缓存。 */
export function readingList<
  T extends {
    id: string
    channel: string
    kindHint?: 'photography' | 'essay' | 'featured'
    isLive?: boolean
  },
>(
  rows: readonly T[], section: number, channel?: string, withdrawnId?: string,
): T[] {
  const priority = priorities[section] ?? priorities[0]
  const pool = new Map<string, T>()
  for (const row of rows) {
    if (row.id === withdrawnId) continue
    if (channel && row.channel !== channel) continue
    const isPhotoLike =
      photography.includes(row.id) || row.kindHint === 'photography'
    const isEssayLike =
      row.kindHint === 'essay' || (!row.kindHint && !photography.includes(row.id))
    if (section === 1 && !isPhotoLike) continue
    if (section === 2 && !isEssayLike) continue
    pool.set(row.id, row)
  }
  const liveFirst: T[] = []
  for (const [id, row] of pool) {
    if (row.isLive) {
      liveFirst.push(row)
      pool.delete(id)
    }
  }
  const ordered: T[] = []
  for (const id of priority) {
    const row = pool.get(id)
    if (row) ordered.push(row)
    pool.delete(id)
  }
  return liveFirst.concat(ordered, Array.from(pool.values()))
}

/** 三种阅读纸张均随本机偏好恢复，不改变系统全局主题。 */
export type ReaderTheme = 'white' | 'warm' | 'night'

/** 本地字号是动态字体缩放前的基准值。 */
export function clampSize(size: number) {
  return Number.isFinite(size) ? Math.max(16, Math.min(24, Math.round(size))) : 18
}

/** 损坏的非必要偏好回落默认值，不能阻断主库启动。 */
export function readPrefs(raw?: string): { theme: ReaderTheme; size: number } {
  const defaults = { theme: 'white', size: 18 } as const
  if (!raw || raw.length > 256) return defaults
  try {
    const record: unknown = JSON.parse(raw)
    if (!record || typeof record !== 'object' || !('version' in record) || record.version !== 1 ||
      !('theme' in record) || !('size' in record)) return defaults
    const { theme, size } = record
    if ((theme === 'white' || theme === 'warm' || theme === 'night') &&
      typeof size === 'number' && size === clampSize(size)) return { theme, size }
  } catch {
    return defaults
  }
  return defaults
}
