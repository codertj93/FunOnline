/** 动效偏好在运行中也会变化，共享原生订阅避免为每张缩略图重复查询。 */
import { useSyncExternalStore } from 'react'
import { AccessibilityInfo } from 'react-native'
import { useReducedMotion } from 'react-native-reanimated'
import { recordFault } from '@/platform/diagnostics'

const listeners = new Set<() => void>()
let current: boolean | undefined
let disconnect: (() => void) | undefined

function snapshot() {
  return current
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  if (listeners.size === 1) {
    let active = true
    const publish = (value: boolean) => {
      if (!active || current === value) return
      current = value
      listeners.forEach(notify => notify())
    }
    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', publish)
    // 首次查询可能晚于系统通知，禁止用旧值覆盖通知。
    void AccessibilityInfo.isReduceMotionEnabled().then(value => {
      if (current === undefined) publish(value)
    }).catch(() => recordFault('motionPreference'))
    disconnect = () => {
      active = false
      subscription.remove()
      current = undefined
    }
  }
  return () => {
    listeners.delete(listener)
    if (listeners.size === 0) {
      disconnect?.()
      disconnect = undefined
    }
  }
}

/** 首帧沿用 Reanimated 启动快照，之后跟随系统通知。 */
export function useMotionRestriction(): boolean {
  const initial = useReducedMotion()
  return useSyncExternalStore(subscribe, snapshot, snapshot) ?? initial
}
