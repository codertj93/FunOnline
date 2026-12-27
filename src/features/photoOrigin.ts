/**
 * 图片来源的测量、内部完整序列快照与返回锚点（E13）。
 * 路由仍只传稳定标识与短令牌，不能以外部路由参数构造窗口坐标；
 * 内部打开长收藏（51–100+ 项）时通过内存序列快照绕开 URL 4096 字符截断与 50 项上限，
 * 外部深链无有效令牌时继续沿用路由参数边界校验。
 */
import { useCallback, useLayoutEffect, useRef, type ComponentRef } from 'react'
import type { View } from 'react-native'
import { router, useFocusEffect } from 'expo-router'

type Origin = { id: string; x: number; y: number; width: number; height: number; time: number }
type Visit = { token: string; selected: string; ids: readonly string[]; origin?: Origin }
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
      const token = `${Date.now().toString(36)}-${++serial}`
      const deduped = Array.from(new Set(ids))
      latest = { token, selected: id, ids: deduped, origin }
      opening.current = latest
      // 短序列继续写入路由参数以便兼容旧调用方，超长序列由内部 token 快照完整承接（E13）
      const joined = deduped.length <= 50 ? deduped.join(',') : ''
      const params: { id: string; token: string; ids?: string } =
        joined && joined.length <= 4096
          ? { id, ids: joined, token }
          : { id, token }
      router.push({ pathname: '/photo/[id]', params })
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

/** 根据内部导航令牌还原完整图片序列（供 51+ 收藏连续翻页使用 · E13）。 */
export function photoOriginList(token: unknown): readonly string[] | undefined {
  if (typeof token !== 'string' || !token) return undefined
  // 来源重新聚焦后即释放快照，历史深链不能复用已结束的会话。
  return latest?.token === token ? latest.ids : undefined
}

/** 只记录已提交的页码，尚未松手的滑动不能改变返回位置。 */
export function notePhotoPage(token: unknown, id: string) {
  if (latest && latest.token === token) latest.selected = id
}
