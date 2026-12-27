/**
 * 自定义高性能 UI 线程动效与加载组件库
 *
 * 基于 react-native-reanimated 4 构建，所有持续动画与按压微物理均运行在 UI 线程，
 * 避免 JS 线程阻塞掉帧；全部动效均内置系统「减少动态效果（ReduceMotion）」降级策略。
 */
import { useMotionRestriction } from './motionPreference'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  Pressable,
  ScrollView,
  Text,
  View,
  type LayoutChangeEvent,
  type ScrollViewInstance,
  type StyleProp,
  type ViewStyle,
} from 'react-native'
import Animated, {
  Easing,
  ReduceMotion,
  cancelAnimation,
  interpolateColor,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSpring,
  withTiming,
  type SharedValue,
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
  const reduced = useMotionRestriction()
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
    // 从减少动态模式切回普通模式时显式恢复不透明度，避免停留在呼吸半透态（PV14）
    cancelAnimation(pulse)
    pulse.set(1)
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

type TabBox = { x: number; width: number }

/** 单个分段标题：传入连续 progress 时在 UI 线程 1:1 实时过渡文字颜色与微缩放，消除切段跳变。 */
function SegmentTitle({
  label,
  index,
  chosen,
  night,
  progress,
}: {
  label: string
  index: number
  chosen: boolean
  night: boolean
  progress?: SharedValue<number>
}) {
  const activeColor = night ? '#F3EFE8' : '#201F1B'
  const inactiveColor = night ? 'rgba(243,239,232,0.68)' : '#65605A'

  const animatedTextStyle = useAnimatedStyle(() => {
    if (!progress) {
      return {
        color: chosen ? activeColor : inactiveColor,
        transform: [{ scale: chosen ? 1.03 : 1 }],
      }
    }
    const focus = Math.max(0, Math.min(1, 1 - Math.abs(progress.get() - index)))
    return {
      color: interpolateColor(focus, [0, 1], [inactiveColor, activeColor]),
      transform: [{ scale: 1 + focus * 0.04 }],
    }
  })

  return (
    <Animated.Text
      style={[
        {
          fontSize: 15,
          lineHeight: 20,
          fontWeight: chosen ? '700' : '500',
        },
        animatedTextStyle,
      ]}
    >
      {label}
    </Animated.Text>
  )
}

/**
 * 自定义平滑滑动指示器分段条（SlidingSegments）
 * - 支持传入 TabPager 的 UI 线程连续 progress，实现拖拽期间指示条与标题颜色 1:1 实时跟手联动；
 * - 未传入 progress 时自动回退为离散弹簧切换，兼容所有单页或轻量分段场景；
 * - 兼顾 200% 大字体横向滚动与 48pt 触控热区。
 */
export function SlidingSegments({
  items,
  active,
  select,
  dark,
  progress,
}: {
  items: string[]
  active: number
  select: (index: number) => void
  dark?: boolean
  progress?: SharedValue<number>
}) {
  const { isDark } = useTheme()
  const night = dark ?? isDark
  const layouts = useRef<Record<number, TabBox>>({})
  const tabScrollRef = useRef<ScrollViewInstance>(null)
  const tabBarWidthRef = useRef(0)
  const boxesSV = useSharedValue<TabBox[]>([])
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
    if (!progress) {
      syncIndicator(active, true)
    }
    // 大字模式或窄屏下横向滑动分段条时，自动将当前选中标题居中滚入可见区域
    const box = layouts.current[active]
    const barW = tabBarWidthRef.current
    if (box && barW > 0) {
      const targetX = Math.max(0, box.x + box.width / 2 - barW / 2)
      tabScrollRef.current?.scrollTo({ x: targetX, animated: true })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, measured, progress])

  const indicatorStyle = useAnimatedStyle(() => {
    if (progress) {
      const boxes = boxesSV.get()
      if (boxes.length === 0) {
        return { opacity: 0, width: 28, transform: [{ translateX: 0 }] }
      }
      const max = boxes.length - 1
      const p = Math.max(0, Math.min(max, progress.get()))
      const lo = Math.floor(p)
      const hi = Math.min(max, lo + 1)
      const t = p - lo
      const a = boxes[lo]
      const b = boxes[hi] ?? a
      if (!a || !b || a.width <= 0) {
        return { opacity: 0, width: 28, transform: [{ translateX: 0 }] }
      }
      const centerA = a.x + a.width / 2
      const centerB = b.x + b.width / 2
      const center = centerA + (centerB - centerA) * t
      // 滑动中段指示条微幅弹性延展，落位时平滑收敛至 28pt，强化跟手质感
      const width = 28 + Math.sin(t * Math.PI) * 14
      return {
        opacity: 1,
        width,
        transform: [{ translateX: center - width / 2 }],
      }
    }
    return {
      transform: [{ translateX: pillX.get() + pillW.get() / 2 - 14 }],
      width: 28,
      opacity: pillW.get() > 0 ? 1 : 0,
    }
  })

  const handleLayout = (index: number) => (event: LayoutChangeEvent) => {
    const { x, width } = event.nativeEvent.layout
    layouts.current[index] = { x, width }
    const snapshot: TabBox[] = []
    let allReady = true
    for (let k = 0; k < items.length; k++) {
      const b = layouts.current[k]
      if (!b) {
        allReady = false
        snapshot.push({ x: 0, width: 0 })
      } else {
        snapshot.push(b)
      }
    }
    if (allReady || snapshot.some((b) => b.width > 0)) {
      boxesSV.set(snapshot)
    }
    if (index === active && !progress) {
      syncIndicator(index, measured)
      if (!measured) setMeasured(true)
    }
  }

  return (
    <ScrollView
      ref={tabScrollRef}
      horizontal
      bounces={false}
      overScrollMode="never"
      keyboardShouldPersistTaps="always"
      showsHorizontalScrollIndicator={false}
      onLayout={(e) => {
        tabBarWidthRef.current = e.nativeEvent.layout.width
      }}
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
              paddingHorizontal: 14,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <SegmentTitle
              label={label}
              index={i}
              chosen={chosen}
              night={night}
              progress={progress}
            />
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
  const reduced = useMotionRestriction()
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
