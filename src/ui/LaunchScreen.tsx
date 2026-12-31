/** 画报冷启动帷幕。原生启动图与 React 共享中心锚点，首页和深链内容在下层并行挂载。 */
import { useMotionRestriction } from './motionPreference'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AppState, Image, useWindowDimensions, Platform, Pressable, StyleSheet, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import Animated, {
  cancelAnimation,
  Easing,
  useDerivedValue,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated'
import { useTheme } from '@/ui/theme'
import { LAUNCH_MS, launchFrame, launchLayout } from './launchMotion'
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

/** onReady 交接原生启动图，onFinished 只移除覆盖层，绝不更改下层路由。 */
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
  const [skipping, setSkipping] = useState(false)
  const notified = useRef(false)
  const dateLabel = useMemo(() => formatEditorialDate(), [])
  const { width, height } = useWindowDimensions()
  const { size, zoom, showTitle, showFooter } = launchLayout(width, height, insets.bottom)
  const elapsed = useSharedValue(0)
  const skipOpacity = useSharedValue(1)
  const frame = useDerivedValue(() => launchFrame(elapsed.get(), zoom))

  const markReady = useCallback(() => {
    if (notified.current) return
    notified.current = true
    setReady(true)
    onReady()
  }, [onReady])

  const bypass = useCallback(() => {
    markReady()
    onFinished()
  }, [markReady, onFinished])

  useEffect(() => {
    // 开发客户端需要从 Metro 取图。缺图时直接进入页面，避免徽标在放大途中突然出现。
    if (ready) return
    const guard = setTimeout(() => {
      if (!notified.current) bypass()
    }, __DEV__ ? 2400 : 650)
    return () => clearTimeout(guard)
  }, [bypass, ready])

  useEffect(() => {
    if (reduced || AppState.currentState === 'background') {
      bypass()
      return
    }
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'background') bypass()
    })
    return () => subscription.remove()
  }, [bypass, reduced])

  useEffect(() => {
    if (!ready || reduced) return
    // 轻点时冻结当前构图直接淡出，避免从蓄力或放大中途跳回第一帧。
    const duration = skipping ? 140 : LAUNCH_MS
    if (skipping) {
      skipOpacity.set(withTiming(0, { duration }))
    } else {
      elapsed.set(withTiming(LAUNCH_MS, { duration, easing: Easing.linear }))
    }
    // 独立于 UI 线程完成回调，防止回调丢失后透明帷幕永久拦截触摸。
    const finishTimer = setTimeout(onFinished, duration + 32)
    return () => {
      clearTimeout(finishTimer)
      cancelAnimation(elapsed)
      cancelAnimation(skipOpacity)
    }
  }, [ready, reduced, skipping, elapsed, skipOpacity, onFinished])

  const curtainStyle = useAnimatedStyle(() => ({
    opacity: frame.get().opacity * skipOpacity.get(),
  }))
  const emblemStyle = useAnimatedStyle(() => ({
    transform: [{ scale: frame.get().scale }],
  }))
  const copyStyle = useAnimatedStyle(() => ({
    opacity: frame.get().copy,
    transform: [{ translateY: frame.get().offset }],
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
      accessibilityElementsHidden
      style={[
        StyleSheet.absoluteFill,
        {
          backgroundColor: canvasBg,
          zIndex: 999,
        },
        curtainStyle,
      ]}
    >
      <Pressable
        accessible={false}
        onPress={ready ? () => setSkipping(true) : bypass}
        style={StyleSheet.absoluteFill}
      >
        {/* 安全区只参与刊头与落款排版。把内边距放在定位父层会使徽标偏离原生屏幕中心。 */}
        {showFooter ? (
          <View
            style={{
              flex: 1,
              paddingTop: insets.top + 18,
              paddingBottom: Math.max(insets.bottom + 24, 34),
              paddingLeft: insets.left + 28,
              paddingRight: insets.right + 28,
            }}
          >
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
                  maxFontSizeMultiplier={1.15}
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
                  maxFontSizeMultiplier={1.15}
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
            <Animated.View style={[{ alignItems: 'center', marginTop: 'auto', gap: 12 }, copyStyle]}>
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
                maxFontSizeMultiplier={1.15}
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
          </View>
        ) : null}
        <View style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center' }]}>
          <Animated.View style={emblemStyle}>
            <Image
              source={isDark ? darkEmblem : lightEmblem}
              resizeMode="contain"
              fadeDuration={0}
              onLoad={markReady}
              onError={bypass}
              style={{ width: size, height: size }}
            />
          </Animated.View>
        </View>
        {showTitle ? (
          <Animated.View
            style={[
              { position: 'absolute', top: '50%', left: 0, right: 0, alignItems: 'center',
                marginTop: size * 0.34, gap: 10 },
              copyStyle,
            ]}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Text
                maxFontSizeMultiplier={1.15}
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
                  maxFontSizeMultiplier={1.15}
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
              maxFontSizeMultiplier={1.15}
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
        ) : null}
      </Pressable>
    </Animated.View>
  )
}
