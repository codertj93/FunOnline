/** 图片来源的测量与返回锚点。路由只传标识，不能以外部路由参数构造窗口坐标。 */
import { useCallback, useLayoutEffect, useRef, type ComponentRef } from 'react'
import type { View } from 'react-native'
import { router, useFocusEffect } from 'expo-router'

type Origin = { id: string; x: number; y: number; width: number; height: number; time: number }
type Visit = { token: string; selected: string; origin?: Origin }
let latest: Visit | undefined
let serial = 0

/** 列表持有挂载中的缩略图；仅对应的来源恢复焦点时交还最后浏览的作品。 */
export function usePhotoOrigin(onReturn?: (id: string) => void) {
  const nodes = useRef(new Map<string, ComponentRef<typeof View>>())
  const callback = useRef(onReturn)
  const visit = useRef(0)
  const opening = useRef<Visit | undefined>(undefined)
  useLayoutEffect(() => { callback.current = onReturn }, [onReturn])
  useFocusEffect(useCallback(() => {
    const previous = opening.current
    if (previous && previous === latest) {
      latest = undefined
      callback.current?.(previous.selected)
    }
    opening.current = undefined
    return () => { visit.current++ }
  }, []))

  function bind(id: string) {
    return (node: ComponentRef<typeof View> | null) => {
      if (node) nodes.current.set(id, node)
      else nodes.current.delete(id)
    }
  }

  function open(id: string, ids: readonly string[]) {
    if (opening.current) return
    const current = visit.current
    const push = (origin?: Origin) => {
      if (current !== visit.current || opening.current) return
      const token = String(++serial)
      latest = { token, selected: id, origin }
      opening.current = latest
      router.push({ pathname: '/photo/[id]', params: { id, ids: ids.join(','), token } })
    }
    const node = nodes.current.get(id)
    if (!node) return push()
    node.measureInWindow((x, y, width, height) => {
      // 刷新可能重挂缩略图，失去原坐标时退回居中打开，仍保留返回目标。
      if (nodes.current.get(id) === node && width > 0 && height > 0) {
        push({ id, x, y, width, height, time: Date.now() })
      } else push()
    })
  }
  return { bind, open }
}

/** 冷启动、来源已过期或打开同名深链时使用居中转场。 */
export function photoOrigin(id: string, token: unknown) {
  const origin = latest && latest.token === token ? latest.origin : undefined
  return origin?.id === id && Date.now() - origin.time < 1500 ? origin : undefined
}

/** 只记录已提交的页码，尚未松手的滑动不能改变返回位置。 */
export function notePhotoPage(token: unknown, id: string) {
  if (latest && latest.token === token) latest.selected = id
}
