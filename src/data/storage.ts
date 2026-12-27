/**
 * 类型安全的本机偏好 JSON 读写工具（src/data/storage.ts）
 *
 * 统一封装 SQLite preferences 键值表的 JSON 序列化、反序列化与异常兜底，
 * 避免各领域模块重复散落 `try { JSON.parse(value(...)) } catch {}` 模板代码。
 */
import { recordFault } from '@/platform/diagnostics'
import { persist, value, type PreferenceKey } from './library'

/**
 * 读取并校验持久化 JSON 偏好；缺失、损坏或校验失败时安全返回 fallback。
 */
export function readJsonPref<T>(
  key: PreferenceKey,
  parse: (raw: string | undefined) => T,
): T {
  let raw: string | undefined
  try {
    raw = value(key)
  } catch {
    recordFault('dbRead')
  }
  return parse(raw)
}

/**
 * 安全写入 JSON 偏好；持久化失败返回 false，不中断主界面交互流。
 */
export function writeJsonPref(key: PreferenceKey, data: unknown): boolean {
  try {
    persist(key, JSON.stringify(data))
    if (key === 'liveCache' || key === 'remoteSnapshots') startupData.delete(key)
    return true
  } catch {
    return false
  }
}

type CatalogKey = 'liveCache' | 'remoteSnapshots'
const startupData = new Map<CatalogKey, unknown>()

/**
 * 播放器可能先于目录初始化。只在两次初始化之间保留已解析数据，目录接手即释放。
 * @param key 仅限可丢弃的在线目录和收藏快照。
 * @param prewarm 播放器预读时为真，后续写入会使预读结果失效。
 * @returns 未经领域校验的 JSON，缺失或读失败返回空值。
 */
export function readCatalogData(key: CatalogKey, prewarm = false): unknown {
  if (startupData.has(key)) {
    const data = startupData.get(key)
    if (!prewarm) startupData.delete(key)
    return data
  }
  let data: unknown = null
  try {
    const raw = value(key)
    if (raw) data = JSON.parse(raw)
  } catch {
    recordFault('liveCache')
  }
  if (prewarm) startupData.set(key, data)
  return data
}
