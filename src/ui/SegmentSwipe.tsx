/** 分段横向手势：UI 线程处理方向锁与边界阻尼，只有松手提交才刷新业务数据。 */
import { type ReactNode } from 'react'
import { Gesture, GestureDetector } from 'react-native-gesture-handler'
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated'
import { scheduleOnRN } from 'react-native-worklets'
import { usePane } from './Window'
import { tapSelection } from './haptics'

/** 由外部统一管理选中项，顶部按钮与左右滑动共用同一回调。 */
export function SegmentSwipe({
  index,
  count,
  onChange,
  children,
}: {
  index: number
  count: number
  onChange: (i: number) => void
  children: ReactNode
}) {
  const { width } = usePane()
  const dx = useSharedValue(0)
  const reduced = useReducedMotion()
  const style = useAnimatedStyle(() => ({
    transform: [{ translateX: dx.get() }],
  }))
  function commit(next: number) {
    tapSelection()
    onChange(next)
  }
  const swipe = Gesture.Pan()
    .maxPointers(1)
    .activeOffsetX([-18, 18])
    .failOffsetY([-12, 12])
    .hitSlop({ left: -20, right: -12 })
    .onUpdate((e) => {
      const edge = e.translationX > 0 ? index === 0 : index === count - 1
      if (!reduced)
        dx.set(
          Math.max(-38, Math.min(38, e.translationX * (edge ? 0.07 : 0.22))),
        )
    })
    .onEnd((e) => {
      const x = e.translationX
      const next = index + (x < 0 ? 1 : -1)
      if (
        next < 0 ||
        next >= count ||
        Math.abs(x) < Math.abs(e.translationY) * 1.2
      )
        return
      if (
        Math.abs(x) > Math.min(92, width * 0.2) ||
        (Math.abs(x) > 30 && x * e.velocityX > 0 && Math.abs(e.velocityX) > 540)
      ) {
        scheduleOnRN(commit, next)
        if (!reduced) dx.set(x < 0 ? 26 : -26)
      }
    })
    .onFinalize(() => dx.set(withTiming(0, { duration: 175 })))
  return (
    <GestureDetector gesture={swipe}>
      <Animated.View style={[{ flex: 1 }, style]}>{children}</Animated.View>
    </GestureDetector>
  )
}
