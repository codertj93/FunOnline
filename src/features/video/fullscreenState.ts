/**
 * 视频真系统横竖屏舞台几何、安全区与控条防跳动纯函数（L4 · src/features/video/fullscreenState.ts）
 *
 * 核心不变量：
 * 1. 竖屏 16:9 舞台高度始终按短边/长边不变量 computePortraitStageHeight 计算，
 *    无论当前窗口尚未转完（宽 > 高）还是已回正（高 > 宽），高度完全一致；
 * 2. 横屏沉浸态下系统状态栏与 Android 底部导航栏均已隐藏，top 恒定为 12、Android bottom 恒定为 14，
 *    绝不把过渡期残留的 24dp/48dp 竖屏系统栏 inset 算进横屏控条边距，彻底消除上下工具栏垂直跳动；
 * 3. 进入/退出横屏瞬间先在 UI 线程瞬时隐去上下工具栏，待目标方向到位且安全区稳定（120ms）后
 *    再于最终落位坐标原地淡入，杜绝旋转途中工具栏移位、重排与跳闪。
 */

export type ViewportRect = {
  width: number
  height: number
}

export type EdgeInsetsRect = {
  top: number
  bottom: number
  left: number
  right: number
}

/** 进入横屏前先将下方亮色详情区柔和淡入影院暗幕的预过渡时长（ms），杜绝亮纸页侧翻硬切黑屏。 */
export const FULLSCREEN_PRE_DIM_MS = 80

/** 窗口到达目标方向后再等待安全区（SafeAreaInsets）收敛的稳定窗口（ms）。 */
export const CONTROLS_SETTLE_DELAY_MS = 110

/** 不支持方向锁或分屏窗口的控条恢复兜底时长（ms），保证工具栏绝不会永久隐藏。 */
export const CONTROLS_SETTLE_FALLBACK_MS = 340

/** 计算与当前旋转方向无关的竖屏 16:9 舞台恒定高度，避免横转竖瞬间出现压扁黑条。 */
export function computePortraitStageHeight(rect: ViewportRect): number {
  const shortSide = Math.min(rect.width, rect.height)
  const longSide = Math.max(rect.width, rect.height)
  if (shortSide <= 0 || longSide <= 0) return 220
  return Math.round(Math.min(longSide * 0.42, (shortSide * 9) / 16))
}

/** 判断当前窗口几何是否已到达目标横竖屏方向。 */
export function isTargetOrientationReached(
  rect: ViewportRect,
  targetFullscreen: boolean,
): boolean {
  return targetFullscreen ? rect.width > rect.height : rect.height >= rect.width
}

/**
 * 计算真系统横屏沉浸态下的稳定四边安全区边距：
 * - 状态栏已隐藏，top 固定 12（不读取过渡期瞬态 insets.top，防止顶栏上下跳动）；
 * - Android 沉浸态底部导航栏已隐藏，bottom 固定 14（防止 48dp→14dp 垂直跳动）；
 * - iOS 横屏底部保留 Home Indicator 避让（如 21pt），左右叠加灵动岛/刘海安全区。
 */
export function computeLandscapeControlInsets(
  insets: EdgeInsetsRect,
  isIOS: boolean,
): EdgeInsetsRect {
  return {
    top: 12,
    bottom: isIOS ? Math.max(insets.bottom, 14) : 14,
    left: Math.max(insets.left + 10, 20),
    right: Math.max(insets.right + 10, 20),
  }
}
