/**
 * 底部主导航二次点击（Tab Reselect）事件通道（src/ui/tabEvents.ts）
 *
 * 用于在一级根页已处于选中态时再次轻点底栏图标：
 * - 列表页（阅读 / 放映 / 乐库 / 我的）平滑滚动回顶；
 * - 画报首页（(wall)）平滑跳回第 1 期。
 * 不依赖内部导航器私有事件，兼容 TabPager 多分页独立 FlatList 架构。
 */
import { useEffect, useRef } from 'react'

type Listener = () => void

const listeners = new Map<string, Set<Listener>>()

/** 派发指定一级 Tab 的二次点击事件。 */
export function emitTabReselect(tabName: string): void {
  const set = listeners.get(tabName)
  if (!set || set.size === 0) return
  set.forEach((fn) => fn())
}

/** 订阅指定一级 Tab 的二次点击事件，仅在 enabled 为 true 时响应。 */
export function useTabReselect(
  tabName: string | null,
  onReselect: () => void,
  enabled = true,
): void {
  const callbackRef = useRef(onReselect)
  useEffect(() => {
    callbackRef.current = onReselect
  }, [onReselect])

  useEffect(() => {
    if (!tabName || !enabled) return
    let set = listeners.get(tabName)
    if (!set) {
      set = new Set()
      listeners.set(tabName, set)
    }
    const handler = () => callbackRef.current()
    set.add(handler)
    return () => {
      set.delete(handler)
      if (set.size === 0) listeners.delete(tabName)
    }
  }, [tabName, enabled])
}

/** 根据当前路由路径推断所属一级 Tab 名称（供通用列表容器自动挂载回顶）。 */
export function rootTabNameFromPath(pathname: string): string | null {
  if (pathname === '/' || pathname === '') return '(wall)'
  if (pathname === '/news') return 'news'
  if (pathname === '/cinema') return 'cinema'
  if (pathname === '/music') return 'music'
  if (pathname === '/library') return 'library'
  return null
}
