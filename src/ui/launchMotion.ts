/** 冷启动共用一条毫秒时间轴，文案消失后才放大黑胶，避免文字随图像一起拉伸。 */
export const LAUNCH_MS = 1350

/** 按启动图透明边距预留字标空间。短窗口先隐藏落款，极短窗口只保留徽标。 */
export function launchLayout(width: number, height: number, bottom: number) {
  const size = Math.min(230, width, height * 0.62)
  const remaining = height / 2 - bottom - size * 0.34
  return {
    size,
    zoom: Math.min(16, Math.max(6, Math.max(width, height) * 2.6 / Math.max(1, size))),
    showTitle: remaining >= 76 && width >= 230,
    showFooter: remaining >= 165 && width >= 300,
  }
}

function phase(ms: number, from: number, to: number) {
  'worklet'
  return Math.min(1, Math.max(0, (ms - from) / (to - from)))
}

function smooth(t: number) {
  'worklet'
  return t * t * (3 - 2 * t)
}

/** 对平滑速度曲线积分，首尾各四分之一用于变速，中段匀速，交界处加速度连续。 */
function glide(t: number) {
  'worklet'
  const ramp = 0.25
  const edge = Math.min(t, 1 - t)
  if (edge >= ramp) return (t - ramp / 2) / (1 - ramp)
  const u = edge / ramp
  const distance = ramp * u * u * u * (1 - u / 2) / (1 - ramp)
  return t < 0.5 ? distance : 1 - distance
}

/** 由同一帧时间计算所有视觉通道，慢帧或 JS 繁忙时不会错开退场顺序。 */
export function launchFrame(ms: number, zoom: number) {
  'worklet'
  const enter = smooth(phase(ms, 0, 300))
  const pull = smooth(phase(ms, 600, 760))
  const push = glide(phase(ms, 760, LAUNCH_MS))
  return {
    copy: enter * (1 - pull),
    offset: 8 * (1 - enter),
    scale: 1 - 0.08 * pull + (zoom - 0.92) * push,
    opacity: 1 - smooth(phase(ms, 940, LAUNCH_MS)),
  }
}
