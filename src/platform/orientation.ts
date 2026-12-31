/**
 * 双端全局与视频播放页真系统方向控制器（L4 · src/platform/orientation.ts）
 *
 * 设计约束（实现“播放器进横屏则应用真横屏、播放器退横屏则应用真竖屏、整站绝不误停横屏”）：
 * 1. enterVideoLandscape：进入视频全屏时标记 videoLandscapeActive=true 并锁定系统 LANDSCAPE，
 *    使 iOS / Android 应用真正切入系统横屏（状态栏、Home 指示条、音量条与系统旋转完全对齐）；
 * 2. exitVideoLandscape：退出视频全屏或离开视频页时立即清除 videoLandscapeActive，
 *    手机端（短边 < 600pt）严格锁回 PORTRAIT_UP（绝不调用 unlockAsync），彻底根治退出后
 *    反弹回横屏或返回首页整个 App 仍停留在横屏的缺陷；
 * 3. syncAppOrientationPolicy：根布局冷启、回前台及窗口尺寸变化时调用——仅在非视频横屏期
 *    对手机端维持 PORTRAIT_UP，对平板与展开态折叠屏（短边 ≥ 600pt）保持系统自适应方向。
 */
import { recordFault } from './diagnostics'

export type OrientationViewport = {
  width: number
  height: number
}

/** 短边小于 600pt 判定为手机端形态（含主流 iPhone 与 Android 手机，不含 iPad / 展开折叠屏）。 */
export const PHONE_SHORT_SIDE_MAX = 600

let videoLandscapeActive = false

export function isPhoneViewport(rect: OrientationViewport): boolean {
  const shortSide = Math.min(rect.width, rect.height)
  return shortSide > 0 && shortSide < PHONE_SHORT_SIDE_MAX
}

export function isVideoLandscapeActive(): boolean {
  return videoLandscapeActive
}

async function loadOrientation(): Promise<typeof import('expo-screen-orientation') | null> {
  try {
    if (typeof require === 'function') {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      return require('expo-screen-orientation') as typeof import('expo-screen-orientation')
    }
    return await import('expo-screen-orientation')
  } catch {
    return null
  }
}

/** 进入视频真系统横屏模式（支持左右双横屏自然翻转）。 */
export async function enterVideoLandscape(): Promise<boolean> {
  videoLandscapeActive = true
  const mod = await loadOrientation()
  if (!mod) {
    videoLandscapeActive = false
    return false
  }
  try {
    await mod.lockAsync(mod.OrientationLock.LANDSCAPE)
    return true
  } catch {
    videoLandscapeActive = false
    recordFault('videoOrientation')
    return false
  }
}

/**
 * 退出视频横屏模式（含点击退出全屏、物理返回键或离开视频页卸载）：
 * - 立即清除 videoLandscapeActive；
 * - 手机端始终锁回 PORTRAIT_UP（绝不在退出后 unlockAsync），保证返回默认模式和首页严格竖屏；
 * - 平板/展开折叠屏恢复系统自适应方向。
 */
export async function exitVideoLandscape(
  rect?: OrientationViewport,
): Promise<boolean> {
  videoLandscapeActive = false
  const mod = await loadOrientation()
  if (!mod) return false
  try {
    if (!rect || isPhoneViewport(rect)) {
      await mod.lockAsync(mod.OrientationLock.PORTRAIT_UP)
    } else {
      await mod.unlockAsync()
    }
    return true
  } catch {
    recordFault('videoOrientation')
    return false
  }
}

/**
 * 按当前窗口形态同步应用级方向策略：
 * - 视频横屏活跃期不干涉，避免根布局 Dimensions 监听与视频横屏抢锁；
 * - 手机端非视频全屏态恒定锁定 PORTRAIT_UP；
 * - 平板/展开折叠屏（短边 ≥ 600pt）保持自适应方向。
 */
export async function syncAppOrientationPolicy(
  rect: OrientationViewport,
): Promise<'landscape' | 'portrait' | 'adaptive' | 'noop'> {
  if (videoLandscapeActive) return 'landscape'
  const mod = await loadOrientation()
  if (!mod) return 'noop'
  if (isPhoneViewport(rect)) {
    try {
      await mod.lockAsync(mod.OrientationLock.PORTRAIT_UP)
      return 'portrait'
    } catch {
      recordFault('videoOrientation')
      return 'noop'
    }
  }
  try {
    await mod.unlockAsync()
    return 'adaptive'
  } catch {
    /* 分屏或不支持方向锁的窗口安全忽略 */
    return 'noop'
  }
}
