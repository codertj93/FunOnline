/**
 * 壁纸全屏预览几何与队列边界规则（src/features/wallpapers/geometry.ts）
 *
 * - 手势阈值统一使用窗格内逻辑像素，避免不同像素密度下触发条件不一致；
 * - 内部来源通过 photoOriginList 快照完整承接 51–100+ 长收藏序列，支持 50↔51 双向丝滑翻页（E13）；
 * - 外部深链保持 4096 字符边界，改为先去重再限制最多 50 项，防止重复项挤出有效目标（E13）。
 */

/** 单指起手保留斜向死区，避免下拉退出和左右翻页相互抢占。 */
export function previewDragAxis(x: number, y: number): 0 | 1 | 3 {
  'worklet'
  const ax = Math.abs(x)
  const ay = Math.abs(y)
  if (ax >= 6 && ax > ay * 1.35) return 1
  if (ay >= 6 && ay > ax * 1.35) return 3
  return 0
}

/** 仅明确向下的长拖或快速短甩可退出，短距离抖动与反向甩动回弹。 */
export function shouldDismiss(distance: number, velocity: number, height: number) {
  'worklet'
  return velocity > -300 && (distance >= Math.min(144, height * 0.18) ||
    (distance >= 36 && velocity >= 850))
}

/** 图片内接时，信箱留白不属于内容，放大后仍未填满的轴禁止平移。 */
export function panLimit(viewport: number, content: number, zoom: number) {
  'worklet'
  return Math.max(0, (content * zoom - viewport) / 2)
}

/** 将捏合起点对应的图像坐标投影到新焦点，限制平移以免露出画布外侧。 */
export function focalOffset(size: number, initial: number, offset: number, focal: number, ratio: number, zoom: number, content = size) {
  'worklet'
  const limit = panLimit(size, content, zoom)
  const value = focal - size / 2 - (initial - size / 2 - offset) * ratio
  return Math.min(limit, Math.max(-limit, value))
}

const MAX_EXTERNAL_IDS_LENGTH = 4096
const MAX_EXTERNAL_ITEMS = 50

/**
 * 解析预览图片序列：优先使用内部导航注册的完整快照（不限 50 项），
 * 外部深链无快照时校验 4096 字符上限并先去重再限制最多 50 项。
 * 不能越过本机目录或用其他作品替代无效目标。
 * @param catalog 当前可见作品目录。
 * @param id 目标标识，拒绝非字符串参数。
 * @param ids 可选的外部路由逗号分隔列表。
 * @param internalIds 可选的内部导航完整序列快照（来自 photoOriginList）。
 * @returns 校验后的展示列表；目标不存在时返回空列表，序列不包含目标时回落 [selected]。
 */
export function previewItems<T extends { id: string }>(
  catalog: readonly T[],
  id: unknown,
  ids: unknown,
  internalIds?: readonly string[],
): T[] {
  if (typeof id !== 'string') return []
  const byId = new Map(catalog.map((item) => [item.id, item]))
  const selected = byId.get(id)
  if (!selected) return []

  // 内部来源（如 51–100+ 长收藏）完整保留去重后的有效目录序列，不做 50 项截断（E13）
  if (Array.isArray(internalIds) && internalIds.length > 0) {
    const seen = new Set<string>()
    const items: T[] = []
    for (const key of internalIds) {
      if (typeof key !== 'string' || seen.has(key)) continue
      const item = byId.get(key)
      if (!item) continue
      seen.add(key)
      items.push(item)
    }
    return seen.has(id) ? items : [selected]
  }

  // 外部深链保持 4096 字符安全边界，先对有效目录项去重再截断至最多 50 项（E13）
  if (typeof ids !== 'string' || ids.length > MAX_EXTERNAL_IDS_LENGTH) {
    return [selected]
  }
  const seen = new Set<string>()
  const items: T[] = []
  for (const key of ids.split(',')) {
    if (!key || seen.has(key)) continue
    const item = byId.get(key)
    if (!item) continue
    seen.add(key)
    items.push(item)
    if (items.length >= MAX_EXTERNAL_ITEMS) break
  }
  return seen.has(id) ? items : [selected]
}
