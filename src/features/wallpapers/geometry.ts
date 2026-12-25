/** 预览手势统一使用窗格内的逻辑像素，避免不同像素密度下触发条件不一致。 */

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

/**
 * 深链可指定展示顺序，不能越过本机目录或用其他作品替代无效目标。
 * @param catalog 当前可见作品。
 * @param id 目标标识，拒绝重复的路由参数。
 * @param ids 可选的逗号分隔列表，过长或不包含目标时只展示当前项。
 * @returns 去重后最多 50 项，目标不存在时返回空列表。
 */
export function previewItems<T extends { id: string }>(
  catalog: readonly T[], id: unknown, ids: unknown,
): T[] {
  if (typeof id !== 'string') return []
  const byId = new Map(catalog.map(item => [item.id, item]))
  const selected = byId.get(id)
  if (!selected) return []
  if (typeof ids !== 'string' || ids.length > 4096) return [selected]
  const keys = new Set(ids.split(',', 50))
  if (!keys.has(id)) return [selected]
  const items: T[] = []
  for (const key of keys) {
    const item = byId.get(key)
    if (item) items.push(item)
  }
  return items
}
