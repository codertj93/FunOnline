/**
 * 跨平台液态玻璃与自适应材质容器（src/ui/Glass.tsx）
 *
 * 分层渲染策略（遵循 Apple HIG iOS 26 Liquid Glass 与无障碍规范）：
 * 1. iOS 26+ 且系统未开启「降低透明度」：调用原生 expo-glass-effect（GlassView），
 *    同时校验 isLiquidGlassAvailable() 与 isGlassEffectAPIAvailable() 避免测试版系统崩溃；
 *    严格不在 GlassView 上设置 overflow:'hidden'，保留原生边缘高光与按压折射膨胀效果；
 * 2. 旧版 iOS（< 26）且未开启降低透明度：回落至 expo-blur 系统材质毛玻璃（BlurView）；
 * 3. Android 端或开启「降低透明度」：回落至温润高对比度实色浮层与细描边，确保清晰可读。
 */
import { useEffect, useState, type ReactNode } from 'react'
import {
  AccessibilityInfo,
  Platform,
  StyleSheet,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native'
import { BlurView } from 'expo-blur'
import {
  GlassView,
  isGlassEffectAPIAvailable,
  isLiquidGlassAvailable,
  type GlassStyle,
} from 'expo-glass-effect'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useSession } from '@/platform/player'

let cachedReduceTransparency = false

/** 订阅系统「降低透明度」无障碍设置，变更时实时切换为实色底 */
export function useReduceTransparency(): boolean {
  const [reduced, setReduced] = useState(cachedReduceTransparency)

  useEffect(() => {
    let active = true
    AccessibilityInfo.isReduceTransparencyEnabled()
      .then((enabled) => {
        cachedReduceTransparency = enabled
        if (active) setReduced(enabled)
      })
      .catch(() => {})
    const sub = AccessibilityInfo.addEventListener(
      'reduceTransparencyChanged',
      (enabled) => {
        cachedReduceTransparency = enabled
        setReduced(enabled)
      },
    )
    return () => {
      active = false
      sub.remove()
    }
  }, [])

  return reduced
}

/** 运行时判断当前设备是否可安全渲染 iOS 26 原生 Liquid Glass */
export function supportsLiquidGlass(): boolean {
  if (Platform.OS !== 'ios') return false
  try {
    return isLiquidGlassAvailable() && isGlassEffectAPIAvailable()
  } catch {
    return false
  }
}

/**
 * 动态计算页面底部悬浮避让高度（供 Feed / Page / Toast 共用）
 * 悬浮底栏（62pt）+ 可选迷你播放条（74pt）+ 安全区，保证列表末项可完全滚动至浮层上方。
 */
export function useFloatingClearance(includeSafeArea = true): number {
  const insets = useSafeAreaInsets()
  const hasMini = useSession((st) => st.ids.length > 0)
  const safe = includeSafeArea ? Math.max(insets.bottom, 12) : 0
  return safe + (hasMini ? 164 : 96)
}

export type LiquidSurfaceProps = {
  children: ReactNode
  style?: StyleProp<ViewStyle>
  glassStyle?: GlassStyle
  isInteractive?: boolean
  dark?: boolean
  tintColor?: string
  intensity?: number
}

/**
 * 自适应液态玻璃容器（LiquidSurface）
 * 注意：调用方切勿在父级对本组件做 opacity 动画，否则会破坏 iOS 26 原生玻璃取样。
 */
export function LiquidSurface({
  children,
  style,
  glassStyle = 'regular',
  isInteractive = false,
  dark = false,
  tintColor,
  intensity = 82,
}: LiquidSurfaceProps) {
  const reduceTransparency = useReduceTransparency()

  // iOS 26+ 原生液态玻璃（不设 overflow: 'hidden' 以保留原生边缘高光）
  if (!reduceTransparency && supportsLiquidGlass()) {
    return (
      <GlassView
        glassEffectStyle={glassStyle}
        isInteractive={isInteractive}
        tintColor={
          tintColor ??
          (dark ? 'rgba(12, 33, 27, 0.52)' : 'rgba(250, 249, 245, 0.42)')
        }
        style={style}
      >
        {children}
      </GlassView>
    )
  }

  // 旧版 iOS 材质毛玻璃回落
  if (!reduceTransparency && Platform.OS === 'ios') {
    return (
      <BlurView
        tint={dark ? 'systemMaterialDark' : 'systemChromeMaterialLight'}
        intensity={intensity}
        style={[
          {
            overflow: 'hidden',
            borderWidth: StyleSheet.hairlineWidth,
            borderColor: dark
              ? 'rgba(255, 255, 255, 0.16)'
              : 'rgba(19, 34, 29, 0.08)',
          },
          style,
        ]}
      >
        {children}
      </BlurView>
    )
  }

  // Android 与系统「降低透明度」高对比度实色浮层（无硬件模糊时使用不透明实底杜绝底字透叠）
  return (
    <View
      style={[
        {
          backgroundColor: dark ? '#0C211B' : '#FAF9F5',
          borderWidth: StyleSheet.hairlineWidth,
          borderColor: dark
            ? 'rgba(216, 250, 118, 0.22)'
            : 'rgba(19, 34, 29, 0.12)',
          overflow: 'hidden',
        },
        style,
      ]}
    >
      {children}
    </View>
  )
}
