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

/**
 * 阅读纸张偏好（PV01）：
 * - 'auto'：默认跟随 App 浅/深外观（浅色 -> 素白，深色 -> 夜读）；
 * - 'white' / 'warm' / 'night'：用户显式手动锁定纸色，始终优先于 App 深浅外观。
 */
export type ReaderTheme = 'auto' | 'white' | 'warm' | 'night'
/** 实际渲染生效的三套高对比纸面主题。 */
export type EffectivePaperTheme = 'white' | 'warm' | 'night'

/** 解析阅读页、排版面板、收藏心形与伴读条的最终生效纸色（手动选择始终优先于 appDark）。 */
export function resolveReaderTheme(
  theme: ReaderTheme,
  appDark: boolean,
): EffectivePaperTheme {
  if (theme === 'auto') return appDark ? 'night' : 'white'
  return theme
}

/** 本地字号是动态字体缩放前的基准值。 */
export function clampSize(size: number) {
  return Number.isFinite(size) ? Math.max(16, Math.min(24, Math.round(size))) : 18
}

export type ParsedReaderPrefs = {
  theme: ReaderTheme
  size: number
  /** 标记是否从旧版 v1 的 white 平滑迁为 auto，供面板展示一次性迁移说明。 */
  migratedFromLegacyWhite: boolean
}

/**
 * 解析本机阅读偏好（兼容 version: 2 与旧版 version: 1）。
 * - v1 的 white 原先在深色下表现等同自动跟随，按原有效表现平滑迁为 auto 并返回迁移标记；
 * - v1 的 warm / night 视为明确手选，原样保留；
 * - 损坏、越界或未知版本一律回落 { theme: 'auto', size: 18 }，不阻断主库启动。
 */
export function readPrefsWithMeta(raw?: string): ParsedReaderPrefs {
  const defaults: ParsedReaderPrefs = {
    theme: 'auto',
    size: 18,
    migratedFromLegacyWhite: false,
  }
  if (!raw || raw.length > 256) return defaults
  try {
    const record: unknown = JSON.parse(raw)
    if (
      !record ||
      typeof record !== 'object' ||
      !('version' in record) ||
      !('theme' in record) ||
      !('size' in record)
    ) {
      return defaults
    }
    const { version, theme, size } = record
    if (typeof size !== 'number' || size !== clampSize(size)) return defaults
    if (
      version === 2 &&
      (theme === 'auto' ||
        theme === 'white' ||
        theme === 'warm' ||
        theme === 'night')
    ) {
      return { theme, size, migratedFromLegacyWhite: false }
    }
    if (version === 1) {
      if (theme === 'white') {
        return { theme: 'auto', size, migratedFromLegacyWhite: true }
      }
      if (theme === 'warm' || theme === 'night') {
        return { theme, size, migratedFromLegacyWhite: false }
      }
    }
  } catch {
    return defaults
  }
  return defaults
}

/** 损坏的非必要偏好回落默认值，不能阻断主库启动。 */
export function readPrefs(raw?: string): { theme: ReaderTheme; size: number } {
  const { theme, size } = readPrefsWithMeta(raw)
  return { theme, size }
}
