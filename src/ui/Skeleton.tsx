/**
 * 随身画报定制化骨架屏体系（src/ui/Skeleton.tsx）
 *
 * 设计与交互原则：
 * 1. 基于 Reanimated 4 + LinearGradient 在 UI 线程驱动柔和斜向扫光（Shimmer），
 *    完全遵循系统「减少动态效果（ReduceMotion）」降级为静谧呼吸底色；
 * 2. 针对画报封面、壁纸网格、阅读图文流、乐库黑胶四大核心版式提供 1:1 几何对齐骨架，
 *    避免活数据到达时发生跳高、错位或整页闪白；
 * 3. 支持浅色 / 夜间 / 封面深墨三种表面语义，并与远程图片渐进加载（ImageShimmer）协同工作。
 */
import { useMotionRestriction } from './motionPreference'
import { useEffect, useState, type ReactNode } from 'react'
import { useIsFocused } from 'expo-router'
import { AppState, StyleSheet, View, type LayoutChangeEvent, type StyleProp, type ViewStyle } from 'react-native'
import { LinearGradient } from 'expo-linear-gradient'
import Animated, {
  Easing,
  FadeIn,
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useFloatingClearance } from './Glass'
import { pageGutter, radii, useTheme } from './theme'
import { usePane } from './Window'

/**
 * 基础扫光骨架占位块（SkeletonBlock）
 * 在 UI 线程水平扫过柔和高光带，支持浅色纸白、深色墨岩与封面深蓝三种背景。
 */
export function SkeletonBlock({
  height,
  width = '100%',
  radius = 12,
  surface,
  style,
}: {
  height: number
  width?: number | `${number}%`
  radius?: number
  surface?: 'auto' | 'dark'
  style?: StyleProp<ViewStyle>
}) {
  const { colors, isDark } = useTheme()
  const darkSurface = surface === 'dark' || isDark
  const reduced = useMotionRestriction()
  const focused = useIsFocused()
  const [boxWidth, setBoxWidth] = useState(0)
  const [foreground, setForeground] = useState(
    () => AppState.currentState === 'active',
  )
  const sweep = useSharedValue(-1)

  // 退后台或失焦时停止扫光循环，杜绝挂起期间的空闲 GPU 消耗（PV09）
  useEffect(() => {
    const sub = AppState.addEventListener('change', (next) => {
      setForeground(next === 'active')
    })
    return () => sub.remove()
  }, [])

  useEffect(() => {
    if (reduced || !focused || !foreground || boxWidth <= 0) {
      cancelAnimation(sweep)
      sweep.set(-1)
      return
    }
    sweep.set(-1)
    sweep.set(
      withRepeat(
        withTiming(1, {
          duration: 1280,
          easing: Easing.inOut(Easing.quad),
        }),
        -1,
        false,
      ),
    )
    return () => cancelAnimation(sweep)
  }, [reduced, focused, foreground, boxWidth, sweep])

  const shimmerWidth = Math.max(120, Math.round(boxWidth * 0.75))

  const shimmerStyle = useAnimatedStyle(() => {
    // 从左侧完全离开容器滑至右侧完全离开容器，确保两端始终透明无硬边截断
    const span = boxWidth + shimmerWidth
    return {
      transform: [{ translateX: -shimmerWidth + ((sweep.get() + 1) / 2) * span }],
    }
  })

  const baseColor =
    surface === 'dark'
      ? 'rgba(255, 255, 255, 0.11)'
      : colors.shimmer
  const highlightColors: readonly [string, string, string] = darkSurface
    ? [
        'rgba(255, 255, 255, 0)',
        'rgba(255, 255, 255, 0.11)',
        'rgba(255, 255, 255, 0)',
      ]
    : [
        'rgba(255, 255, 255, 0)',
        'rgba(255, 255, 255, 0.55)',
        'rgba(255, 255, 255, 0)',
      ]

  const onLayout = (e: LayoutChangeEvent) => {
    const w = Math.round(e.nativeEvent.layout.width)
    if (w > 0 && w !== boxWidth) setBoxWidth(w)
  }

  return (
    <View
      accessible={false}
      onLayout={onLayout}
      style={[
        {
          height,
          width,
          borderRadius: radius,
          borderCurve: 'continuous',
          backgroundColor: baseColor,
          overflow: 'hidden',
        },
        style,
      ]}
    >
      {!reduced && focused && foreground && boxWidth > 0 ? (
        <Animated.View
          pointerEvents="none"
          style={[
            StyleSheet.absoluteFill,
            { width: shimmerWidth },
            shimmerStyle,
          ]}
        >
          <LinearGradient
            start={{ x: 0, y: 0.5 }}
            end={{ x: 1, y: 0.5 }}
            locations={[0, 0.5, 1]}
            colors={highlightColors}
            style={StyleSheet.absoluteFill}
          />
        </Animated.View>
      ) : null}
    </View>
  )
}

/** 骨架切换为真实内容时的轻柔淡入过渡，减少动态模式下直接显现。 */
export function EditorialReveal({
  children,
  style,
}: {
  children: ReactNode
  style?: StyleProp<ViewStyle>
}) {
  const reduced = useMotionRestriction()
  return (
    <Animated.View
      entering={reduced ? undefined : FadeIn.duration(220)}
      style={style}
    >
      {children}
    </Animated.View>
  )
}

/** 画报封面（Cover）专属全屏骨架：与深蓝底色、5 段顶条、大号宋体标题和底部配乐栏 1:1 对齐。 */
export function CoverSkeleton() {
  const safe = useSafeAreaInsets()
  const bottom = useFloatingClearance()
  const { usable, height } = usePane()
  const compact = usable < 360 || height < 690
  const pad = compact ? 16 : 22

  return (
    <View
      accessibilityRole="progressbar"
      accessibilityLabel="正在加载今日画报"
      style={{
        flex: 1,
        backgroundColor: '#091528',
        paddingTop: safe.top + 64,
        paddingLeft: safe.left + pad,
        paddingRight: safe.right + pad,
        paddingBottom: bottom,
        justifyContent: 'space-between',
      }}
    >
      <SkeletonBlock
        surface="dark"
        height={Math.max(220, Math.round(height * 0.44))}
        radius={16}
        style={{ marginTop: 10 }}
      />
      <View style={{ maxWidth: 660, width: '100%', alignSelf: 'center', gap: 14 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <SkeletonBlock surface="dark" width={92} height={14} radius={5} />
          <View style={{ flexDirection: 'row', gap: 12 }}>
            <SkeletonBlock surface="dark" width={36} height={36} radius={18} />
            <SkeletonBlock surface="dark" width={36} height={36} radius={18} />
          </View>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 14 }}>
          <SkeletonBlock surface="dark" width="68%" height={40} radius={10} />
          <SkeletonBlock surface="dark" width={42} height={42} radius={21} />
        </View>
        <SkeletonBlock surface="dark" width="52%" height={14} radius={5} />
        <SkeletonBlock surface="dark" width="84%" height={20} radius={6} />
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: 12,
            paddingTop: 14,
            borderTopWidth: StyleSheet.hairlineWidth,
            borderColor: 'rgba(255,255,255,0.22)',
          }}
        >
          <SkeletonBlock surface="dark" width={46} height={46} radius={23} />
          <View style={{ flex: 1, gap: 8 }}>
            <SkeletonBlock surface="dark" width="62%" height={16} radius={5} />
            <SkeletonBlock surface="dark" width="42%" height={12} radius={4} />
          </View>
          <SkeletonBlock surface="dark" width={44} height={44} radius={22} />
        </View>
      </View>
    </View>
  )
}

/** 壁纸库（Wallpapers）专属骨架：首屏 1 幅横幅大图 + 下方双列竖图网格。 */
export function GallerySkeleton() {
  const { usable: width } = usePane()
  const side = pageGutter(width)
  const inner = Math.min(width, 780) - side * 2
  const banner = Math.min(280, Math.round(inner * 0.62))
  const tile = Math.min(260, Math.round(((inner - 9) / 2) * 1.15))

  return (
    <View
      accessibilityRole="progressbar"
      accessibilityLabel="正在加载壁纸库"
      style={{ gap: 12, paddingTop: 6 }}
    >
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <SkeletonBlock width={72} height={14} radius={5} />
        <SkeletonBlock width={44} height={14} radius={5} />
      </View>
      <SkeletonBlock height={banner} radius={radii.media} />
      {[0, 1].map((row) => (
        <View key={row} style={{ flexDirection: 'row', gap: 9 }}>
          <SkeletonBlock height={tile} radius={radii.media} style={{ flex: 1 }} />
          <SkeletonBlock height={tile} radius={radii.media} style={{ flex: 1 }} />
        </View>
      ))}
    </View>
  )
}

/** 阅读（News）专属骨架：头条 16:10 封面大图 + 大标题 + 3 条图文混排列表行。 */
export function NewsSkeleton() {
  return (
    <View
      accessibilityRole="progressbar"
      accessibilityLabel="正在加载阅读内容"
      style={{ gap: 16, paddingTop: 4 }}
    >
      <View style={{ gap: 12 }}>
        <SkeletonBlock height={210} radius={radii.media} />
        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
          <SkeletonBlock width={110} height={13} radius={4} />
          <SkeletonBlock width={76} height={13} radius={4} />
        </View>
        <SkeletonBlock width="94%" height={26} radius={6} />
        <SkeletonBlock width="68%" height={26} radius={6} />
      </View>
      {[0, 1, 2].map((i) => (
        <View
          key={i}
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: 14,
            paddingTop: 12,
          }}
        >
          <SkeletonBlock width={99} height={84} radius={radii.thumb} />
          <View style={{ flex: 1, gap: 8 }}>
            <SkeletonBlock width="92%" height={18} radius={5} />
            <SkeletonBlock width="70%" height={18} radius={5} />
            <SkeletonBlock width="46%" height={12} radius={4} />
          </View>
          <SkeletonBlock width={28} height={28} radius={14} />
        </View>
      ))}
    </View>
  )
}

/** 乐库（Music）专属骨架：黑胶封套主视觉卡 + 4 条圆形唱片曲目行。 */
export function MusicSkeleton() {
  return (
    <View
      accessibilityRole="progressbar"
      accessibilityLabel="正在加载乐库曲目"
      style={{ gap: 16, paddingTop: 10 }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 20 }}>
        <SkeletonBlock width={156} height={156} radius={16} />
        <View style={{ flex: 1, gap: 10 }}>
          <SkeletonBlock width={68} height={13} radius={4} />
          <SkeletonBlock width="88%" height={26} radius={6} />
          <SkeletonBlock width={76} height={14} radius={4} />
          <SkeletonBlock width={64} height={22} radius={11} />
        </View>
      </View>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingTop: 6 }}>
        <SkeletonBlock width={96} height={22} radius={6} />
        <SkeletonBlock width={74} height={16} radius={5} />
      </View>
      {[0, 1, 2, 3].map((i) => (
        <View
          key={i}
          style={{ flexDirection: 'row', alignItems: 'center', gap: 13, paddingVertical: 6 }}
        >
          <SkeletonBlock width={56} height={56} radius={28} />
          <View style={{ flex: 1, gap: 7 }}>
            <SkeletonBlock width="68%" height={17} radius={5} />
            <SkeletonBlock width="48%" height={13} radius={4} />
          </View>
          <SkeletonBlock width={28} height={28} radius={14} />
        </View>
      ))}
    </View>
  )
}

/** 放映室（Cinema）专属骨架：2 张 16:9 宽银幕影片卡片与双行标题占位。 */
export function CinemaSkeleton() {
  const { usable: width } = usePane()
  const side = pageGutter(width)
  const inner = Math.min(width, 780) - side * 2
  const coverHeight = Math.max(168, Math.round((inner * 9) / 16))

  return (
    <View
      accessibilityRole="progressbar"
      accessibilityLabel="正在加载放映片单"
      style={{ gap: 16, paddingTop: 6 }}
    >
      {[0, 1].map((i) => (
        <View key={i} style={{ gap: 10 }}>
          <SkeletonBlock height={coverHeight} radius={radii.card} />
          <View style={{ gap: 8, paddingHorizontal: 4 }}>
            <SkeletonBlock width="84%" height={20} radius={6} />
            <SkeletonBlock width="62%" height={14} radius={4} />
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <SkeletonBlock width={96} height={13} radius={4} />
              <SkeletonBlock width={72} height={22} radius={11} />
            </View>
          </View>
        </View>
      ))}
    </View>
  )
}
