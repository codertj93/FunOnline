/**
 * 类型安全的本机偏好 JSON 读写工具（src/data/storage.ts）
 *
 * 统一封装 SQLite preferences 键值表的 JSON 序列化、反序列化与异常兜底，
 * 避免各领域模块重复散落 `try { JSON.parse(value(...)) } catch {}` 模板代码。
 */
import { persist, value, type PreferenceKey } from './library'

/**
 * 读取并校验持久化 JSON 偏好；缺失、损坏或校验失败时安全返回 fallback。
 */
export function readJsonPref<T>(
  key: PreferenceKey,
  parse: (raw: string | undefined) => T,
): T {
  return parse(value(key))
}

/**
 * 安全写入 JSON 偏好；持久化失败返回 false，不中断主界面交互流。
 */
export function writeJsonPref(key: PreferenceKey, data: unknown): boolean {
  try {
    persist(key, JSON.stringify(data))
    return true
  } catch {
    return false
  }
}
