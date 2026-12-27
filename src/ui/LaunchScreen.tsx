/**
 * 随身画报品牌启动帷幕（Editorial Launch Curtain）
 *
 * 设计与工程衔接：
 * 1. 与原生 expo-splash-screen 共享完全一致的画布底色（浅色暖宣纸 #F7F3E7 / 夜间画廊黑 #121317）
 *    以及居中黑胶画套徽章，采用 RN 原生 Image（fadeDuration=0）并等待 onLoad 就绪后再触发
 *    SplashScreen.hideAsync()，彻底消除原生启动页切换至首屏时的闪白或徽章空帧；
 * 2. 以克制的画报版式呈现顶部刊号/日期细线、中轴宋体字标与朱砂印章「刊」及底部「一图 · 一文 · 一曲」落款；
 * 3. 全部动效通过 Reanimated 4 在 UI 线程完成（尊重系统「减少动态效果」），淡出结束由 JS 定时器兜底卸载，
 *    确保首屏的页面明暗（导航栏/状态栏图标与系统栏衬色）在淡出后立即切换。
 */
import { useMotionRestriction } from './motionPreference'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Image, Platform, StyleSheet, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated'
import { useTheme } from '@/ui/theme'
import { w } from '@/ui/words'

const lightEmblem = require('../../assets/splash-light.png')
const darkEmblem = require('../../assets/splash-dark.png')

function formatEditorialDate(): string {
  const now = new Date()
  const y = now.getFullYear()
  const m = String(now.getMonth() + 1).padStart(2, '0')
  const d = String(now.getDate()).padStart(2, '0')
  return `${y} · ${m} · ${d}`
}

export function LaunchScreen({
  onReady,
  onFinished,
}: {
  onReady: () => void
  onFinished: () => void
}) {
  const { isDark } = useTheme()
  const insets = useSafeAreaInsets()
  const reduced = useMotionRestriction()
  const [ready, setReady] = useState(false)
  const [fadingOut, setFadingOut] = useState(false)
  const notified = useRef(false)
  const dateLabel = useMemo(() => formatEditorialDate(), [])

  const curtainOpacity = useSharedValue(1)
  const curtainScale = useSharedValue(1)
  const copyOpacity = useSharedValue(0)
  const copyOffset = useSharedValue(reduced ? 0 : 10)
  const emblemScale = useSharedValue(1)

  const markReady = useCallback(() => {
    if (notified.current) return
    notified.current = true
    setReady(true)
    onReady()
  }, [onReady])

  // 兜底保护：即便极端环境下 Image.onLoad 延迟，也在 280ms 内释放原生启动页避免卡顿
  useEffect(() => {
    const guard = setTimeout(markReady, 280)
    return () => clearTimeout(guard)
  }, [markReady])

  useEffect(() => {
    if (!ready) return
    const easeOut = Easing.out(Easing.cubic)
    copyOpacity.set(
      withTiming(1, { duration: reduced ? 160 : 340, easing: easeOut }),
    )
    if (!reduced) {
      copyOffset.set(withTiming(0, { duration: 360, easing: easeOut }))
    }

    const holdMs = reduced ? 320 : 880
    const fadeMs = reduced ? 200 : 380
    let finishTimer: ReturnType<typeof setTimeout> | undefined
    const timer = setTimeout(() => {
      setFadingOut(true)
      // 淡出结束由 JS 定时器负责卸载帷幕，避免动画完成回调在部分发布包环境下未触发，
      // 导致 showLaunch 一直为 true 并使深色页面的系统栏图标与遮盖层状态错位。
      curtainOpacity.set(
        withTiming(0, { duration: fadeMs, easing: Easing.out(Easing.quad) }),
      )
      if (!reduced) {
        curtainScale.set(
          withTiming(1.028, { duration: fadeMs, easing: easeOut }),
        )
      }
      finishTimer = setTimeout(onFinished, fadeMs + 32)
    }, holdMs)

    return () => {
      clearTimeout(timer)
      if (finishTimer !== undefined) clearTimeout(finishTimer)
    }
  }, [ready, copyOffset, copyOpacity, curtainOpacity, curtainScale, onFinished, reduced])

  const curtainStyle = useAnimatedStyle(() => ({
    opacity: curtainOpacity.get(),
    transform: [{ scale: curtainScale.get() }],
  }))

  const emblemStyle = useAnimatedStyle(() => ({
    transform: [{ scale: emblemScale.get() }],
  }))

  const copyStyle = useAnimatedStyle(() => ({
    opacity: copyOpacity.get(),
    transform: [{ translateY: copyOffset.get() }],
  }))

  const canvasBg = isDark ? '#121317' : '#F7F3E7'
  const ink = isDark ? '#F3EEE4' : '#1E1B18'
  // 提升启动副字与印章静态对比度至 ≥ 4.5:1（PV09）
  const muted = isDark ? '#B0A99D' : '#635C52'
  const rule = isDark ? 'rgba(243, 238, 228, 0.10)' : 'rgba(30, 27, 24, 0.10)'
  const sealBg = isDark ? '#B8341A' : '#A93212'
  const sealInk = '#FFFFFF'
  const serif = Platform.select({ ios: 'Songti SC', android: 'serif' })

  return (
    <Animated.View
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      pointerEvents={fadingOut ? 'none' : 'auto'}
      style={[
        StyleSheet.absoluteFill,
        {
          backgroundColor: canvasBg,
          zIndex: 999,
          paddingTop: insets.top + 18,
          paddingBottom: Math.max(insets.bottom + 24, 34),
          paddingLeft: insets.left + 28,
          paddingRight: insets.right + 28,
          justifyContent: 'space-between',
        },
        curtainStyle,
      ]}
    >
      {/* 顶部画报刊头细线栏 */}
      <Animated.View style={copyStyle}>
        <View
          style={{
            flexDirection: 'row',
            justifyContent: 'space-between',
            alignItems: 'center',
            paddingBottom: 12,
            borderBottomWidth: StyleSheet.hairlineWidth,
            borderBottomColor: rule,
          }}
        >
          <Text
            style={{
              fontSize: 10,
              letterSpacing: 2.4,
              color: muted,
              fontWeight: '600',
            }}
          >
            {w.launch.edition}
          </Text>
          <Text
            style={{
              fontSize: 10,
              letterSpacing: 1.8,
              color: muted,
              fontVariant: ['tabular-nums'],
            }}
          >
            {dateLabel}
          </Text>
        </View>
      </Animated.View>

      {/* 居中主视觉：无框黑胶画套徽章 + 宋体字标 + 朱砂印章 */}
      <View style={{ alignItems: 'center', justifyContent: 'center' }}>
        <Animated.View style={emblemStyle}>
          <Image
            source={isDark ? darkEmblem : lightEmblem}
            resizeMode="contain"
            fadeDuration={0}
            onLoad={markReady}
            style={{ width: 230, height: 230 }}
          />
        </Animated.View>

        <Animated.View
          style={[{ alignItems: 'center', marginTop: 4, gap: 10 }, copyStyle]}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Text
              style={{
                fontFamily: serif,
                fontSize: 27,
                lineHeight: 34,
                fontWeight: '600',
                letterSpacing: 8,
                color: ink,
                marginLeft: 8,
              }}
            >
              {w.launch.title}
            </Text>
            <View
              style={{
                width: 20,
                height: 20,
                borderRadius: 4,
                borderCurve: 'continuous',
                backgroundColor: sealBg,
                alignItems: 'center',
                justifyContent: 'center',
                marginTop: 1,
              }}
            >
              <Text
                style={{
                  fontFamily: serif,
                  fontSize: 11,
                  lineHeight: 13,
                  fontWeight: '700',
                  color: sealInk,
                }}
              >
                {w.launch.seal}
              </Text>
            </View>
          </View>

          <Text
            style={{
              fontSize: 10,
              letterSpacing: 4.8,
              color: muted,
              fontWeight: '500',
              marginLeft: 4,
            }}
          >
            {w.launch.subtitle}
          </Text>
        </Animated.View>
      </View>

      {/* 底部画报落款 */}
      <Animated.View style={[{ alignItems: 'center', gap: 12 }, copyStyle]}>
        <View
          style={{
            width: 26,
            height: 1.5,
            borderRadius: 1,
            backgroundColor: sealBg,
            opacity: 0.6,
          }}
        />
        <Text
          style={{
            fontFamily: serif,
            fontSize: 13,
            letterSpacing: 3.6,
            color: muted,
            marginLeft: 3,
          }}
        >
          {w.launch.motto}
        </Text>
      </Animated.View>
    </Animated.View>
  )
}
