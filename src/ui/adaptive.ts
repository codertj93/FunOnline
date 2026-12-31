/** 窗口布局纯函数。坐标统一为所在视图的逻辑单位，不按设备名称推断姿态。 */
export type Division = { width: number; height: number; x: number; y: number; w: number; h: number }

/** 丢弃上一窗口的事件。零宽铰链仍能分隔内容，空矩形才表示取消分区。 */
export function regions(width: number, height: number, d: Division | null) {
  if (!d || Math.abs(d.width - width) > 1 || Math.abs(d.height - height) > 1 ||
      !Object.values(d).every(Number.isFinite) || d.w < 0 || d.h < 0 || !(d.w || d.h)) return null
  const vertical = d.h > d.w
  const before = vertical ? d.x : d.y
  const gap = vertical ? d.w : d.h
  const after = (vertical ? width : height) - before - gap
  if (before <= 0 || after <= 0) return null
  return { axis: vertical ? 'vertical' : 'horizontal', before, after, gap } as const
}

/** 仅在五栏一级首页（画报 / 阅读 / 放映 / 乐库 / 我的）显示紧凑端底部 TabBar；推入任意二级子页面时自动隐藏底栏（对标 iOS hidesBottomBarWhenPushed）。 */
const ROOT_TAB_PATHS = new Set(['/', '/news', '/cinema', '/music', '/library'])

export function isRootTabPath(pathname: string): boolean {
  const normalized = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname
  return ROOT_TAB_PATHS.has(normalized)
}

/** 同时结合 Expo Router 分段栈深度与路径判定是否位于子页面，保证 push 当帧即隐藏底栏且冷启深链不漏判。 */
export function isNestedSubRoute(
  segments: readonly string[],
  pathname: string,
): boolean {
  if (segments[0] === '(tabs)' && segments.length > 2 && segments[2] !== 'index') {
    return true
  }
  return !isRootTabPath(pathname)
}

/** 导航实测包含底部安全区，只给末项附加一次呼吸空间。 */
export function clearance(bottom: number, dock: number, safe: boolean) {
  return Math.max(safe ? bottom : 0, dock) + 16
}

/** 大字时优先保留可读宽度，普通照片最多三列。 */
export function grid(width: number, fontScale: number) {
  if (width < 300 || (fontScale >= 1.6 && width < 440)) return 1
  return width >= 600 && fontScale < 1.6 ? 3 : 2
}

/** 重排时按内容 ID 找行，撤稿时退到最接近的存活行。 */
export function restoreRow(groups: string[][], id: string, fallback: number) {
  const index = groups.findIndex(row => row.includes(id))
  return index < 0 ? Math.min(Math.max(0, fallback), groups.length - 1) : index
}

/** 按缩放比例保持归一化视点，并把位移限制在新边界内。 */
export function project(value: number, from: number, to: number, scale: number) {
  'worklet'
  const end = Math.max(0, to * (scale - 1) / 2)
  return from > 0 ? Math.min(end, Math.max(-end, value * to / from)) : 0
}
