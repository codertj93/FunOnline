/** 预览入口只缓存短暂的窗口坐标，路由仍只携带作品标识，深链无需依赖列表。 */
import { useCallback, useRef, type ComponentRef } from 'react'
import type { View } from 'react-native'
import { router, useFocusEffect } from 'expo-router'

type Origin = { id: string; x: number; y: number; width: number; height: number; time: number }
let latest: Origin | undefined

/** 单个列表持有已挂载的缩略图引用，虚拟化回收时立即注销。 */
export function usePhotoOrigin() {
  const nodes = useRef(new Map<string, ComponentRef<typeof View>>())
  // 每次回到来源页才解锁。旧页面的异步测量回调不能在切栏或返回后抢占导航。
  const visit = useRef(0)
  const opening = useRef(false)
  useFocusEffect(useCallback(() => {
    opening.current = false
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
    const push = () => {
      opening.current = true
      router.push({ pathname: '/photo/[id]', params: { id, ids: ids.join(',') } })
    }
    const node = nodes.current.get(id)
    latest = undefined
    if (!node) return push()
    node.measureInWindow((x, y, width, height) => {
      if (current !== visit.current || opening.current) return
      // 刷新可能在测量期间重挂缩略图。旧坐标失效时降级为居中转场，保留点击意图。
      if (nodes.current.get(id) === node && width > 0 && height > 0) {
        latest = { id, x, y, width, height, time: Date.now() }
      }
      push()
    })
  }
  return { bind, open }
}

/** 冷启动、来源已过期或进入其他作品时使用居中转场。 */
export function photoOrigin(id: string) {
  return latest?.id === id && Date.now() - latest.time < 1500 ? latest : undefined
}
