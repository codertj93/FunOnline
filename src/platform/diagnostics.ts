/** 内测诊断只在进程内聚合固定事件，禁止存储异常原文、用户输入或媒体地址。 */
const codes = ['recentHistory', 'audioSnapshot', 'audioSession', 'audioRelease', 'haptic', 'transparency', 'contrast', 'photoWrite', 'photoCleanup'] as const
type Code = typeof codes[number]
const counts = new Map<Code, number>()

/**
 * 记录可降级的故障，单项饱和后停止增长以保持报告有界。
 * @param code 固定事件名，未知事件一律丢弃。
 */
export function recordFault(code: Code): void {
  if (codes.includes(code)) counts.set(code, Math.min(9999, (counts.get(code) ?? 0) + 1))
}

/** @returns 可供用户主动复制的本次启动计数，不含时间或设备标识。 */
export function diagnostics(): string {
  return codes.filter(code => counts.has(code)).map(code => code + ' × ' + counts.get(code)).join('\n')
}
