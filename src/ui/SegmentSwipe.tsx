/**
 * 分段横向滑动手势容器（src/ui/SegmentSwipe.tsx）
 *
 * 设计约束（彻底消除切换结束时的界面抖动）：
 * 1. 仅包裹内容区域，切勿包裹固定顶栏/导航条，保证标题与分段胶囊在滑动过程中纹丝不动；
 * 2. UI 线程严格锁定水平方向（activeOffsetX ±20 / failOffsetY ±12 / 避让左边缘 24pt 系统返回手势），
 *    杜绝与纵向列表滚动或 iOS 边缘返回冲突；
 * 3. 跟手位移采用渐近阻尼上限（±14pt），松手切换时仅做平滑归零与极轻柔淡入（无反向瞬移、
 *    无过冲弹簧震荡），确保分段切换干脆利落、零抖动。
 */
import { useMotionRestriction } from './motionPreference'
import { type ReactNode } from 'react'
import { Gesture, GestureDetector } from 'react-native-gesture-handler'
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated'
import { scheduleOnRN } from 'react-native-worklets'
import { usePane } from './Window'
import { tapSelection } from './haptics'

const SETTLE_EASING = Easing.out(Easing.cubic)

/** 渐近阻尼映射：手感跟手且永不越过最大偏移上限，彻底避免生硬截断。 */
function damp(distance: number, limit: number): number {
  'worklet'
  const sign = distance < 0 ? -1 : 1
  const abs = Math.abs(distance)
  return sign * ((limit * abs) / (abs + limit * 3.5))
}

/** 由外部统一管理选中项，顶部按钮与内容区左右滑动共用同一回调。 */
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
  const opacity = useSharedValue(1)
  const reduced = useMotionRestriction()

  const style = useAnimatedStyle(() => ({
    opacity: opacity.get(),
    transform: [{ translateX: dx.get() }],
  }))

  function commit(next: number) {
    tapSelection()
    onChange(next)
  }

  const swipe = Gesture.Pan()
    .maxPointers(1)
    .activeOffsetX([-20, 20])
    .failOffsetY([-12, 12])
    .hitSlop({ left: -24, right: -12 })
    .onUpdate((e) => {
      if (reduced) return
      const atEdge = e.translationX > 0 ? index === 0 : index === count - 1
      dx.set(damp(e.translationX, atEdge ? 5 : 14))
    })
    .onEnd((e) => {
      const x = e.translationX
      const next = index + (x < 0 ? 1 : -1)
      const validDirection =
        next >= 0 &&
        next < count &&
        Math.abs(x) >= Math.abs(e.translationY) * 1.25
      const enoughTravel =
        Math.abs(x) > Math.min(84, width * 0.2) ||
        (Math.abs(x) > 32 && x * e.velocityX > 0 && Math.abs(e.velocityX) > 520)

      if (validDirection && enoughTravel) {
        scheduleOnRN(commit, next)
        if (!reduced) {
          // 轻柔过渡淡入并平滑归零，绝不反向瞬移制造画面抖动
          opacity.set(0.86)
          opacity.set(withTiming(1, { duration: 150, easing: SETTLE_EASING }))
        }
      }
    })
    .onFinalize(() => {
      dx.set(withTiming(0, { duration: 140, easing: SETTLE_EASING }))
      opacity.set(withTiming(1, { duration: 140, easing: SETTLE_EASING }))
    })

  return (
    <GestureDetector gesture={swipe}>
      <Animated.View style={[{ flex: 1 }, style]}>{children}</Animated.View>
    </GestureDetector>
  )
}
