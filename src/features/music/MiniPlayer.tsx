/**
 * M2 · 全局唯一悬浮迷你播放条（src/features/music/MiniPlayer.tsx）
 *
 * 设计与性能约束：
 * 1. 仅由根五栏布局在非画报的一级首页挂载，二级子页自动收起；
 * 2. 顶部 2.5pt 进度细线拆分为独立叶组件（MiniProgressBar），避免高频音频时间回调重绘整个迷你条；
 * 3. 全量适配浅色/夜间主题与液态毛玻璃折射材质（iOS 26 GlassView / Android 高遮蔽着色层防底字透叠 · PV05）；
 * 4. 入场仅驱动 translateY 弹簧上浮（严禁对 LiquidSurface 父容器做 opacity 动画），曲目信息区支持左右轻滑快捷切歌；
 * 5. 关闭按钮采用 48×48 逻辑像素触控热区，满足双端无障碍规范（PV08）。
 */
import { useCallback, useEffect, useMemo } from 'react'
import { Platform, Text, View } from 'react-native'
import { Gesture, GestureDetector } from 'react-native-gesture-handler'
import Animated, {
  ReduceMotion,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated'
import { scheduleOnRN } from 'react-native-worklets'
import { router } from 'expo-router'
import {
  trackCoverSource,
  useLocalTracks,
  useRemoteTracks,
} from '@/data/localTracks'
import { current, dismiss, step, useSession } from '@/platform/player'
import { c, Icon, radii, s, Tap, useTheme } from '@/ui'
import { LiquidSurface } from '@/ui/Glass'
import { tapSelection } from '@/ui/haptics'
import { Close, QueueIcon } from '@/ui/icons'
import { SpinningDisc, SpringPressable } from '@/ui/Motion'
import { DiscFace } from '@/ui/Record'
import { usePane } from '@/ui/Window'
import { w } from '@/ui/words'
import { Toggle } from './controls'
import { musicCopy as copy } from './copy'

const MINI_SPRING = {
  duration: 280,
  dampingRatio: 0.86,
  reduceMotion: ReduceMotion.System,
}

/** 独立订阅迷你条顶部进度细线，避免 Mini 主容器频繁重渲染；冷启未加载时以曲目已知时长兜底 */
function MiniProgressBar({ isDark }: { isDark: boolean }) {
  const { colors } = useTheme()
  const t = useSession(current)
  const position = useSession((st) => st.position)
  const duration = useSession((st) => st.duration)
  const total = duration > 0 ? duration : (t?.seconds ?? 0)
  const pct =
    total > 0 ? Math.min(100, Math.max(0, (position / total) * 100)) : 0
  return (
    <View
      style={{
        height: 2.5,
        width: '100%',
        backgroundColor: isDark
          ? 'rgba(255,255,255,0.10)'
          : 'rgba(32,31,27,0.07)',
      }}
    >
      <View
        style={{
          height: 2.5,
          width: `${pct}%`,
          backgroundColor: isDark ? c.lime : colors.green,
        }}
      />
    </View>
  )
}

/** 全局唯一迷你播放条（仅在一级首页展示，全量跟随浅色/夜间主题与液态毛玻璃折射材质） */
export function Mini() {
  useLocalTracks()
  useRemoteTracks()
  const { colors, isDark } = useTheme()
  const { width, fontScale, height } = usePane()
  const compact = width < 360 || fontScale >= 1.4 || height < 480
  const t = useSession(current)
  const queueLen = useSession((st) => st.ids.length)
  const playing = useSession((st) => st.playing)
  const loading = useSession((st) => st.loading)
  const dismissed = useSession((st) => st.dismissed)
  const failed = useSession((st) => st.failed)

  const enterY = useSharedValue(28)
  const swipeX = useSharedValue(0)
  const visible = Boolean(t && !dismissed)

  useEffect(() => {
    if (!visible) return
    enterY.set(28)
    enterY.set(withSpring(0, MINI_SPRING))
  }, [visible, enterY])

  const skipTrack = useCallback((dir: 1 | -1) => {
    tapSelection()
    step(dir)
  }, [])

  // 曲目信息区支持左右轻滑切换下一首 / 上一首，与右侧按钮及页面纵向滚动正交隔离。
  const swipeGesture = useMemo(
    () =>
      Gesture.Pan()
        .enabled(queueLen > 1)
        .maxPointers(1)
        .activeOffsetX([-24, 24])
        .failOffsetY([-14, 14])
        .onUpdate((e) => {
          'worklet'
          swipeX.set(Math.max(-34, Math.min(34, e.translationX * 0.24)))
        })
        .onEnd((e, success) => {
          'worklet'
          swipeX.set(withSpring(0, MINI_SPRING))
          if (!success) return
          if (e.translationX < -42 || e.velocityX < -520) {
            scheduleOnRN(skipTrack, 1)
          } else if (e.translationX > 42 || e.velocityX > 520) {
            scheduleOnRN(skipTrack, -1)
          }
        })
        .onFinalize(() => {
          'worklet'
          swipeX.set(withSpring(0, MINI_SPRING))
        }),
    [queueLen, skipTrack, swipeX],
  )

  const containerStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: enterY.get() }],
  }))
  const trackShiftStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: swipeX.get() }],
  }))

  if (!t || dismissed) return null

  const titleColor = isDark ? c.white : colors.ink
  const subColor = failed
    ? isDark
      ? c.lime
      : colors.green
    : isDark
      ? 'rgba(255,255,255,0.70)'
      : colors.muted
  const iconColor = isDark ? c.white : colors.ink
  const closeColor = isDark ? 'rgba(255,255,255,0.68)' : colors.muted

  return (
    <Animated.View
      style={[
        {
          paddingHorizontal: Platform.OS === 'ios' ? 18 : 16,
          alignItems: 'center',
          zIndex: 10,
        },
        containerStyle,
      ]}
    >
      <LiquidSurface
        isInteractive
        dark={isDark}
        glassStyle="regular"
        tintColor={
          isDark
            ? Platform.OS === 'ios'
              ? 'rgba(22, 28, 38, 0.56)'
              : 'rgba(22, 28, 38, 0.95)'
            : Platform.OS === 'ios'
              ? 'rgba(252, 250, 245, 0.54)'
              : 'rgba(252, 250, 245, 0.96)'
        }
        style={{
          width: '100%',
          maxWidth: 460,
          borderRadius: radii.dock,
          borderCurve: 'continuous',
          boxShadow:
            Platform.OS === 'ios'
              ? isDark
                ? '0 10px 28px rgba(0, 0, 0, 0.36)'
                : '0 8px 24px rgba(24, 32, 42, 0.12)'
              : undefined,
          elevation: Platform.OS === 'android' ? 5 : undefined,
        }}
      >
        {/* 内层裁剪进度细线圆角，外层 LiquidSurface 不设 overflow 以保留 iOS 26 原生边缘高光 */}
        <View
          style={{
            borderRadius: radii.dock,
            borderCurve: 'continuous',
            overflow: 'hidden',
          }}
        >
          <MiniProgressBar isDark={isDark} />
          <View
            style={[
              s.row,
              {
                paddingLeft: 11,
                paddingRight: 6,
                paddingVertical: 8,
                minHeight: 60,
                gap: 4,
              },
            ]}
          >
            <GestureDetector gesture={swipeGesture}>
              <Animated.View style={[{ flex: 1 }, trackShiftStyle]}>
                <Tap
                  label={`${w.player} ${t.title}`}
                  onPress={() => router.push('/player')}
                  style={[
                    s.row,
                    { flex: 1, minHeight: 48, gap: 10, paddingRight: 4 },
                  ]}
                >
                  {!compact ? (
                    <SpinningDisc
                      key={t.id}
                      active={playing && !failed && !loading}
                      style={{ width: 40 }}
                    >
                      <DiscFace compact id={t.id} src={trackCoverSource(t)} />
                    </SpinningDisc>
                  ) : null}
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text
                      numberOfLines={1}
                      style={[s.label, { color: titleColor, fontSize: 15 }]}
                    >
                      {t.title}
                    </Text>
                    {!compact || failed ? (
                      <Text
                        numberOfLines={1}
                        style={[s.caption, { color: subColor }]}
                      >
                        {failed ? w.error : (t.artist ?? w.artist)}
                      </Text>
                    ) : null}
                  </View>
                </Tap>
              </Animated.View>
            </GestureDetector>
            <Toggle lightSurface={!isDark} />
            <Icon
              icon={QueueIcon}
              label={copy.queue}
              color={iconColor}
              size={20}
              onPress={() => router.push('/queue')}
            />
            <SpringPressable
              label={w.dismissMini}
              haptic
              scaleTo={0.9}
              onPress={dismiss}
              style={{
                width: 48,
                height: 48,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Close size={16} color={closeColor} strokeWidth={2} />
            </SpringPressable>
          </View>
        </View>
      </LiquidSurface>
    </Animated.View>
  )
}
