/** 内测诊断只在进程内聚合固定事件，禁止存储异常原文、用户输入或媒体地址。 */
const codes = [
  'recentHistory',
  'audioSnapshot',
  'audioSession',
  'audioRelease',
  'audioCleanup',
  'notesWrite',
  'themeWrite',
  'prefsWrite',
  'liveCache',
  'dbRead',
  'dbClose',
  'haptic',
  'transparency',
  'contrast',
  'motionPreference',
  'photoWrite',
  'photoCleanup',
  'videoSource',
  'videoPlayback',
  'videoOrientation',
  'videoCache',
] as const
export type FaultCode = (typeof codes)[number]
const counts = new Map<FaultCode, number>()

/**
 * 记录可降级的故障，单项饱和后停止增长以保持报告有界。
 * 按领域独立归类，避免随笔、主题或音频清理异常误计入其他域（E22）。
 * @param code 固定事件名，未知事件一律丢弃。
 */
export function recordFault(code: FaultCode): void {
  if (codes.includes(code)) counts.set(code, Math.min(9999, (counts.get(code) ?? 0) + 1))
}

/** 读取单类故障的当前内存计数（供测试和诊断断言使用，不暴露外部细节）。 */
export function faultCount(code: FaultCode): number {
  return counts.get(code) ?? 0
}

/** 重置本次进程内聚合计数（仅用于单元测试隔离）。 */
export function resetFaults(): void {
  counts.clear()
}

/** @returns 可供用户主动复制的本次启动计数，不含时间或设备标识。 */
export function diagnostics(): string {
  return codes.filter(code => counts.has(code)).map(code => code + ' × ' + counts.get(code)).join('\n')
}
