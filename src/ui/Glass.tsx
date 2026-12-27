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
import { recordFault } from '@/platform/diagnostics'
import { useSyncExternalStore, type ReactNode } from 'react'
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
import { useDockHeight } from './Window'
import { clearance } from './adaptive'
import { useTheme } from './theme'

// 未获得系统设置时先用实底。每个运行时只有一对订阅，避免列表圆钮重复查询。
const subscribers = new Set<() => void>()
let restricted = true
let cleanup: (() => void) | undefined

function subscribe(listener: () => void) {
  subscribers.add(listener)
  if (subscribers.size === 1 && Platform.OS === 'ios') {
    let active = true
    let reduce: boolean | undefined
    let contrast: boolean | undefined
    const update = () => {
      if (!active) return
      const next = reduce !== false || contrast !== false
      if (restricted === next) return
      restricted = next
      subscribers.forEach(notify => notify())
    }
    const a = AccessibilityInfo.addEventListener('reduceTransparencyChanged', value => {
      reduce = value
      update()
    })
    const b = AccessibilityInfo.addEventListener('darkerSystemColorsChanged', value => {
      contrast = value
      update()
    })
    // 查询比切换通知晚到时，以系统最近一次通知为准。
    void AccessibilityInfo.isReduceTransparencyEnabled().then(value => {
      reduce ??= value
      update()
    }).catch(() => recordFault('transparency'))
    void AccessibilityInfo.isDarkerSystemColorsEnabled().then(value => {
      contrast ??= value
      update()
    }).catch(() => recordFault('contrast'))
    cleanup = () => {
      active = false
      a.remove()
      b.remove()
      restricted = true
    }
  }
  return () => {
    subscribers.delete(listener)
    if (!subscribers.size) cleanup?.()
  }
}

/** 两种可读性设置都要求不透明表面。 */
export function useReduceTransparency() {
  return useSyncExternalStore(subscribe, () => restricted, () => true)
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
 * 保证 Android API 31+ 无模糊着色层具备高遮蔽度（PV05）：
 * 当调用方传入较低 alpha 的 rgba(...) 时，自动将透明度钳制至 minAlpha 以上，防止底字透叠。
 */
export function clampAndroidTintAlpha(
  tintColor: string | undefined,
  minAlpha: number,
  fallback: string,
): string {
  if (!tintColor) return fallback
  const match = tintColor.match(
    /^rgba\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*([0-9.]+)\s*\)$/i,
  )
  if (!match) return tintColor
  const alpha = Number(match[4])
  if (!Number.isFinite(alpha)) return fallback
  const clamped = Math.max(minAlpha, Math.min(1, alpha))
  return `rgba(${match[1]}, ${match[2]}, ${match[3]}, ${clamped})`
}

/** 导航高度由实际布局回传，键盘及模态不沿用旧高度。 */
export function useFloatingClearance(includeSafeArea = true): number {
  return clearance(useSafeAreaInsets().bottom, useDockHeight(), includeSafeArea)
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
  dark,
  tintColor,
  intensity = 82,
}: LiquidSurfaceProps) {
  const { isDark } = useTheme()
  const night = dark ?? isDark
  const reduceTransparency = useReduceTransparency()

  // iOS 26+ 原生液态玻璃（不设 overflow: 'hidden' 以保留原生边缘高光）
  if (!reduceTransparency && supportsLiquidGlass()) {
    return (
      <GlassView
        glassEffectStyle={glassStyle}
        colorScheme={night ? 'dark' : 'light'}
        isInteractive={isInteractive}
        tintColor={
          tintColor ??
          (night ? 'rgba(22, 30, 41, 0.52)' : 'rgba(252, 250, 245, 0.42)')
        }
        style={style}
      >
        {children}
      </GlassView>
    )
  }

  // 旧版 iOS 材质毛玻璃回落
  if (!reduceTransparency && Platform.OS === 'ios' && Number.parseInt(String(Platform.Version), 10) < 26) {
    return (
      <BlurView
        tint={night ? 'systemMaterialDark' : 'systemChromeMaterialLight'}
        intensity={intensity}
        style={[
          {
            overflow: 'hidden',
            borderWidth: StyleSheet.hairlineWidth,
            borderColor: night
              ? 'rgba(255, 255, 255, 0.16)'
              : 'rgba(32, 31, 27, 0.08)',
          },
          style,
        ]}
      >
        {children}
      </BlurView>
    )
  }

  // Android 12+ (API 31+) 高遮蔽半透明玻璃浮层（PV05）：Expo SDK 58 的 BlurView 在未绑定全局 blurTarget 时不模糊，
  // 因此必须维持 ≥0.94 高遮蔽度（自动兜底提升调用方传入的偏透 rgba alpha），彻底杜绝滚动底字透叠，
  // 并显式保留 overflow:'hidden' 防止 Fabric 圆角缓存丢失。
  if (Platform.OS === 'android' && Number(Platform.Version) >= 31) {
    const minAlpha = night ? 0.94 : 0.96
    const androidTint = clampAndroidTintAlpha(
      tintColor,
      minAlpha,
      night ? 'rgba(22, 28, 38, 0.95)' : 'rgba(252, 250, 245, 0.96)',
    )
    return (
      <View
        style={[
          {
            backgroundColor: androidTint,
            overflow: 'hidden',
            borderWidth: StyleSheet.hairlineWidth,
            borderColor: night
              ? 'rgba(255, 255, 255, 0.18)'
              : 'rgba(32, 31, 27, 0.12)',
          },
          style,
        ]}
      >
        {children}
      </View>
    )
  }

  // 低版本 Android 或系统「降低透明度」高对比度实色浮层（无硬件模糊时使用不透明实底杜绝底字透叠）
  return (
    <View
      style={[
        {
          backgroundColor: night ? '#171F2A' : '#FCFAF5',
          borderWidth: StyleSheet.hairlineWidth,
          borderColor: night
            ? 'rgba(255, 153, 101, 0.22)'
            : 'rgba(32, 31, 27, 0.12)',
          overflow: 'hidden',
        },
        style,
      ]}
    >
      {children}
    </View>
  )
}
