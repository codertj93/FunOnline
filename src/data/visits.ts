/** 最近浏览只在本次进程内保留，避免把临时浏览行为写入长期收藏。 */
import { create } from 'zustand'

/** 仅保存内容类型与稳定标识，标题、图片和可用性由目录实时解析。 */
type Visit = { kind: 'photo' | 'article'; id: string }
export const useVisits = create<readonly Visit[]>(() => [])

/** 浏览完成后去重置顶，限制内存和列表工作量。 */
export function recordVisit(kind: Visit['kind'], id: string) {
  if (!/^[a-z0-9-]{1,80}$/i.test(id)) return
  useVisits.setState((rows) => {
    if (rows[0]?.kind === kind && rows[0].id === id) return rows
    return [
      { kind, id },
      ...rows.filter((row) => row.kind !== kind || row.id !== id),
    ].slice(0, 30)
  }, true)
}

/** 清除最近浏览不影响已读标记和收藏。 */
export function clearVisits() {
  useVisits.setState([], true)
}
