/**
 * 自定义高性能 UI 线程动效与加载组件库
 *
 * 基于 react-native-reanimated 4 构建，所有持续动画与按压微物理均运行在 UI 线程，
 * 避免 JS 线程阻塞掉帧；全部动效均内置系统「减少动态效果（ReduceMotion）」降级策略。
 */
import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  Pressable,
  ScrollView,
  Text,
  View,
  type LayoutChangeEvent,
  type StyleProp,
  type ViewStyle,
} from 'react-native'
import Animated, {
  Easing,
  ReduceMotion,
  cancelAnimation,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withSpring,
  withTiming,
} from 'react-native-reanimated'
import { tapLight, tapSelection } from './haptics'
import { useTheme } from './theme'

const EASE_OUT = Easing.bezier(0.23, 1, 0.32, 1)
const PRESS_SPRING = {
  duration: 150,
  dampingRatio: 0.92,
  reduceMotion: ReduceMotion.System,
}
const INDICATOR_SPRING = {
  duration: 260,
  dampingRatio: 0.88,
  reduceMotion: ReduceMotion.System,
}

/**
 * 自定义画报风格加载指示器（EditorialLoader）
 * 使用双弧环在 UI 线程匀速旋转，减少动态模式下切换为静态柔光呼吸，替代生硬的原生转圈。
 */
export function EditorialLoader({
  size = 24,
  color,
  trackColor,
  label,
}: {
  size?: number
  color?: string
  trackColor?: string
  label?: string
}) {
  const { colors, isDark } = useTheme()
  const activeColor = color ?? colors.green
  const activeTrack =
    trackColor ??
    (isDark ? 'rgba(255, 153, 101, 0.22)' : 'rgba(172, 57, 23, 0.16)')
  const reduced = useReducedMotion()
  const rotation = useSharedValue(0)
  const pulse = useSharedValue(1)

  useEffect(() => {
    if (reduced) {
      cancelAnimation(rotation)
      pulse.set(
        withRepeat(
          withTiming(0.55, { duration: 900, easing: Easing.inOut(Easing.quad) }),
          -1,
          true,
        ),
      )
      return () => cancelAnimation(pulse)
    }
    rotation.set(0)
    rotation.set(
      withRepeat(
        withTiming(360, { duration: 880, easing: Easing.linear }),
        -1,
        false,
      ),
    )
    return () => cancelAnimation(rotation)
  }, [reduced, rotation, pulse])

  const ringStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: `${rotation.get()}deg` }],
    opacity: pulse.get(),
  }))

  const stroke = Math.max(2, Math.round(size * 0.1))

  return (
    <View
      accessibilityRole="progressbar"
      accessibilityLabel={label ?? '正在加载'}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}
    >
      <View
        style={{
          width: size,
          height: size,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <View
          style={{
            position: 'absolute',
            width: size,
            height: size,
            borderRadius: size / 2,
            borderWidth: stroke,
            borderColor: activeTrack,
          }}
        />
        <Animated.View
          style={[
            {
              width: size,
              height: size,
              borderRadius: size / 2,
              borderWidth: stroke,
              borderColor: 'transparent',
              borderTopColor: activeColor,
              borderRightColor: activeColor,
            },
            ringStyle,
          ]}
        />
      </View>
      {label ? (
        <Text style={{ fontSize: 14, color: activeColor, fontWeight: '500' }}>{label}</Text>
      ) : null}
    </View>
  )
}

/**
 * 自定义骨架占位条（ShimmerBox）
 * 以温润沙白底色配合 UI 线程轻柔呼吸光效，避免刺眼的强闪烁或全屏空白。
 */
export function ShimmerBox({
  height,
  width = '100%',
  radius = 12,
  style,
}: {
  height: number
  width?: number | `${number}%`
  radius?: number
  style?: StyleProp<ViewStyle>
}) {
  const { colors } = useTheme()
  const reduced = useReducedMotion()
  const opacity = useSharedValue(0.62)

  useEffect(() => {
    if (reduced) {
      opacity.set(0.72)
      return
    }
    opacity.set(
      withRepeat(
        withTiming(1, { duration: 860, easing: Easing.inOut(Easing.sin) }),
        -1,
        true,
      ),
    )
    return () => cancelAnimation(opacity)
  }, [reduced, opacity])

  const animStyle = useAnimatedStyle(() => ({
    opacity: opacity.get(),
  }))

  return (
    <Animated.View
      accessible={false}
      style={[
        {
          height,
          width,
          borderRadius: radius,
          borderCurve: 'continuous',
          backgroundColor: colors.shimmer,
        },
        style,
        animStyle,
      ]}
    />
  )
}

/**
 * 组合式画报内容流骨架屏（FeedSkeleton）
 * 贴合首屏大图 + 双列作品网格的真实版式，降低加载时的版面跳变感。
 */
export function FeedSkeleton() {
  return (
    <View style={{ gap: 16 }}>
      <ShimmerBox height={230} radius={16} />
      <View style={{ gap: 8 }}>
        <ShimmerBox height={22} width="58%" radius={6} />
        <ShimmerBox height={14} width="36%" radius={5} />
      </View>
      <View style={{ flexDirection: 'row', gap: 12 }}>
        <View style={{ flex: 1, gap: 8 }}>
          <ShimmerBox height={148} radius={14} />
          <ShimmerBox height={15} width="72%" radius={5} />
        </View>
        <View style={{ flex: 1, gap: 8 }}>
          <ShimmerBox height={148} radius={14} />
          <ShimmerBox height={15} width="64%" radius={5} />
        </View>
      </View>
    </View>
  )
}

// 让触控节点直接参与父行的 flex 分列，避免内层动画视图撑宽整行。
const AnimatedPressable = Animated.createAnimatedComponent(Pressable)

/**
 * 具备物理回弹的按钮/卡片交互容器（SpringPressable）
 * 按下即刻在 UI 线程缩放至指定比例（默认 0.97），松手弹簧回弹，支持可选触感反馈。
 */
export function SpringPressable({
  onPress,
  disabled,
  label,
  selected,
  scaleTo = 0.97,
  haptic = false,
  animateOpacity = true,
  style,
  children,
}: {
  onPress: () => void
  disabled?: boolean
  label: string
  selected?: boolean
  scaleTo?: number
  haptic?: boolean
  /** 内部包含 iOS 26 GlassView 时设为 false，避免父级透明度动画干扰液态玻璃取样 */
  animateOpacity?: boolean
  style?: StyleProp<ViewStyle>
  children: ReactNode
}) {
  const scale = useSharedValue(1)
  const opacity = useSharedValue(1)

  const animStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.get() }],
    ...(animateOpacity ? { opacity: disabled ? 0.42 : opacity.get() } : {}),
  }))

  return (
    <AnimatedPressable
      style={[style, animStyle]}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled, selected }}
      pressRetentionOffset={{ top: 12, bottom: 12, left: 12, right: 12 }}
      onPressIn={() => {
        if (disabled) return
        scale.set(withSpring(scaleTo, PRESS_SPRING))
        if (animateOpacity) {
          opacity.set(withTiming(0.86, { duration: 90, easing: EASE_OUT }))
        }
      }}
      onPressOut={() => {
        scale.set(withSpring(1, PRESS_SPRING))
        if (animateOpacity) {
          opacity.set(withTiming(1, { duration: 150, easing: EASE_OUT }))
        }
      }}
      onPress={() => {
        if (haptic) tapLight()
        onPress()
      }}
    >
      {children}
    </AnimatedPressable>
  )
}

/**
 * 自定义平滑滑动指示器分段条（SlidingSegments）
 * 通过 onLayout 精确测量每个分段位置，在 UI 线程移动橙色下划线，
 * 兼顾 200% 大字体横向滚动与 48pt 触控热区。
 */
export function SlidingSegments({
  items,
  active,
  select,
  dark,
}: {
  items: string[]
  active: number
  select: (index: number) => void
  dark?: boolean
}) {
  const { isDark } = useTheme()
  const night = dark ?? isDark
  const layouts = useRef<Record<number, { x: number; width: number }>>({})
  const [measured, setMeasured] = useState(false)
  const pillX = useSharedValue(0)
  const pillW = useSharedValue(0)

  const syncIndicator = (idx: number, animate: boolean) => {
    const box = layouts.current[idx]
    if (!box) return
    if (animate) {
      pillX.set(withSpring(box.x, INDICATOR_SPRING))
      pillW.set(withSpring(box.width, INDICATOR_SPRING))
    } else {
      pillX.set(box.x)
      pillW.set(box.width)
    }
  }

  useEffect(() => {
    syncIndicator(active, true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, measured])

  const indicatorStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: pillX.get() + pillW.get()/2 - 14 }],
    width: 28,
    opacity: pillW.get() > 0 ? 1 : 0,
  }))

  const handleLayout = (index: number) => (event: LayoutChangeEvent) => {
    const { x, width } = event.nativeEvent.layout
    layouts.current[index] = { x, width }
    if (index === active) {
      syncIndicator(index, measured)
      if (!measured) setMeasured(true)
    }
  }

  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      style={{ flexGrow: 0 }}
      contentContainerStyle={{
        flexGrow: 1,
        flexDirection: 'row',
        alignItems: 'center',
        position: 'relative',
      }}
    >
      <Animated.View
        pointerEvents="none"
        style={[
          {
            position: 'absolute',
            height: 3,
            bottom: 1,
            left: 0,
            borderRadius: 11,
            borderCurve: 'continuous',
            backgroundColor: night ? '#ffac80' : '#c94923',
          },
          indicatorStyle,
        ]}
      />
      {items.map((label, i) => {
        const chosen = i === active
        return (
          <Pressable
            key={label}
            onLayout={handleLayout(i)}
            accessibilityRole="tab"
            accessibilityLabel={label}
            accessibilityState={{ selected: chosen }}
            onPress={() => {
              if (!chosen) tapSelection()
              select(i)
            }}
            style={{
              minHeight: 48,
              flexGrow: 1,
              minWidth: 64,
              paddingHorizontal: 16,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Text
              style={{
                fontSize: 15,
                lineHeight: 20,
                fontWeight: chosen ? '700' : '500',
                color: chosen
                  ? night
                    ? '#F3EFE8'
                    : '#201F1B'
                  : night
                    ? 'rgba(243,239,232,0.68)'
                    : '#65605A',
              }}
            >
              {label}
            </Text>
          </Pressable>
        )
      })}
    </ScrollView>
  )
}

/**
 * 唱片微动容器（SpinningDisc）
 * 播放态在 UI 线程缓慢旋转（每圈 18 秒，克制优雅），暂停态立刻保持当前角度并轻柔缩小；
 * 系统开启「减少动态效果」时保持静止。
 */
export function SpinningDisc({
  active,
  children,
  style,
}: {
  active: boolean
  children: ReactNode
  style?: StyleProp<ViewStyle>
}) {
  const reduced = useReducedMotion()
  const angle = useSharedValue(0)
  const scale = useSharedValue(active ? 1 : 0.96)

  useEffect(() => {
    scale.set(
      withSpring(active ? 1 : 0.95, {
        duration: 360,
        dampingRatio: 0.88,
        reduceMotion: ReduceMotion.System,
      }),
    )
    if (!active || reduced) {
      cancelAnimation(angle)
      return
    }
    const start = angle.get() % 360
    angle.set(start)
    angle.set(
      withRepeat(
        withTiming(start + 360, { duration: 18000, easing: Easing.linear }),
        -1,
        false,
      ),
    )
    return () => cancelAnimation(angle)
  }, [active, reduced, angle, scale])

  const animStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.get() }, { rotate: `${angle.get()}deg` }],
  }))

  return <Animated.View style={[style, animStyle]}>{children}</Animated.View>
}
