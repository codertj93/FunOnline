/**
 * 影院级真系统横竖屏视频播放器（L4 & L5 · src/features/video/VideoPlayerScreen.tsx）
 *
 * 真系统横竖屏无缝同步架构：
 * 1. 进入横屏全屏时同步切换全屏布局并调用 enterVideoLandscape()（系统真正转入 LANDSCAPE，
 *    状态栏、Home 指示条与系统导航栏全部进入真横屏沉浸态）；
 * 2. 退出横屏回到默认模式时，同步切换回默认详情布局并调用 exitVideoLandscape()（手机端严格锁回
 *    PORTRAIT_UP，绝不 unlockAsync）：因为默认布局与 16:9 恒定高度（短边不变量）在系统旋转完成前
 *    已就位，窗口回正瞬间即直接呈现默认播放模式，彻底消除「先展示竖屏全屏界面、停顿后再跳回普通模式」；
 * 3. 唯一常驻流式三子节点树（顶部安全区暗底 + 常驻流式视频舞台 + 常驻详情区），永不切换
 *    position: absolute/relative，Android 使用 surfaceType="textureView" 消除旋转画面撕裂；
 * 4. 自定义影院进度条（CinemaScrubber）支持点按直达与拖拽寻址，旋转期间零卸载重建；
 * 5. 离开视频页卸载时必定调用 exitVideoLandscape() 复位手机端竖屏锁定，保证返回首页绝不残留横屏。
 */
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  BackHandler,
  Dimensions,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
  type LayoutChangeEvent,
  type ScrollViewInstance,
} from 'react-native'
import { Gesture, GestureDetector } from 'react-native-gesture-handler'
import Animated, {
  Easing,
  FadeIn,
  ReduceMotion,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated'
import { scheduleOnRN } from 'react-native-worklets'
import { LinearGradient } from 'expo-linear-gradient'
import { router, Stack, useIsFocused, useLocalSearchParams } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { VideoView } from 'expo-video'
import { art } from '@/data/catalog'
import { allowedURL } from '@/data/rules'
import {
  findVideoInState,
  prefetchVideoStreams,
  refreshVideoCatalog,
  toggleVideoFavorite,
  useVideoCatalog,
  visibleVideos,
  type CatalogVideo,
} from '@/data/videoSources'
import { enterVideoLandscape, exitVideoLandscape } from '@/platform/orientation'
import {
  clearPausedAudioFlag,
  markVideoFirstFrameRendered,
  openVideoSession,
  retryCurrentVideo,
  seekVideoBy,
  seekVideoTo,
  setHoldSpeedBoost,
  setVideoPlaybackRate,
  setVideoVolume,
  stopAndReleaseVideo,
  switchVideoVariant,
  toggleVideoContentFit,
  toggleVideoMute,
  toggleVideoPlayback,
  useVideoProgress,
  useVideoSession,
  VIDEO_PLAYBACK_RATES,
} from '@/platform/videoEngine'
import { Badge, Card, cinemaPalette, Icon, radii, s, Tap, useTheme } from '@/ui'
import {
  ChevronLeft,
  ExternalLink,
  Film,
  Fit,
  Heart,
  Lock,
  Maximize,
  Pause,
  Play,
  Retry,
  SkipForward,
  Unlock,
  Volume,
  VolumeOff,
} from '@/ui/icons'
import { BottomSheet, SideDrawer, type SheetDismissHandle } from '@/ui/BottomSheet'
import { tapLight, tapSelection } from '@/ui/haptics'
import { EditorialLoader, SpringPressable } from '@/ui/Motion'
import { toast } from '@/ui/Overlay'
import { RemoteImage } from '@/ui/RemoteImage'
import { setImmersiveSystemBars } from '@/ui/Window'
import { w } from '@/ui/words'
import { Gone } from '../library/shared'
import { formatVideoTime, videoCopy as copy } from './copy'
import {
  computeLandscapeControlInsets,
  computePortraitStageHeight,
  CONTROLS_SETTLE_DELAY_MS,
  CONTROLS_SETTLE_FALLBACK_MS,
  FULLSCREEN_PRE_DIM_MS,
  isTargetOrientationReached,
} from './fullscreenState'

/**
 * 自定义影院进度条（memo 叶组件，仅订阅 4Hz 进度流）：
 * 使用 RNGH Tap + Pan 手势，拖拽期间暂停控条自动隐藏计时，松手后再恢复，避免长拖时控条突然消失。
 */
const CinemaScrubber = memo(function CinemaScrubber({
  fallbackDuration,
  onDragStart,
  onDragEnd,
}: {
  fallbackDuration: number
  onDragStart: () => void
  onDragEnd: () => void
}) {
  const currentTime = useVideoProgress((st) => st.currentTime)
  const bufferedPosition = useVideoProgress((st) => st.bufferedPosition)
  const duration = useVideoProgress((st) => st.duration)
  const [dragSec, setDragSec] = useState<number | null>(null)
  const [trackWidth, setTrackWidth] = useState(0)

  const total = duration > 0 ? duration : fallbackDuration
  const displayPos = Math.min(dragSec ?? currentTime, total || 1)
  const activePct = total > 0 ? Math.min(100, Math.max(0, (displayPos / total) * 100)) : 0
  const bufferedPct =
    total > 0 ? Math.min(100, Math.max(0, (bufferedPosition / total) * 100)) : 0

  const handleTrackLayout = useCallback((e: LayoutChangeEvent) => {
    const nextW = Math.round(e.nativeEvent.layout.width)
    if (nextW > 0) setTrackWidth((prev) => (prev === nextW ? prev : nextW))
  }, [])

  const applyDragAt = useCallback(
    (localX: number, commit: boolean) => {
      if (total <= 0 || trackWidth <= 0) return
      const ratio = Math.max(0, Math.min(1, localX / trackWidth))
      const sec = ratio * total
      if (commit) {
        seekVideoTo(sec)
        setDragSec(null)
        onDragEnd()
      } else {
        onDragStart()
        setDragSec(sec)
      }
    },
    [total, trackWidth, onDragStart, onDragEnd],
  )

  const cancelDrag = useCallback(() => {
    setDragSec(null)
    onDragEnd()
  }, [onDragEnd])

  const scrubGesture = useMemo(() => {
    const pan = Gesture.Pan()
      .minDistance(2)
      .onBegin((e) => {
        scheduleOnRN(applyDragAt, e.x, false)
      })
      .onUpdate((e) => {
        scheduleOnRN(applyDragAt, e.x, false)
      })
      .onEnd((e) => {
        scheduleOnRN(applyDragAt, e.x, true)
      })
      .onFinalize((_e, success) => {
        if (!success) scheduleOnRN(cancelDrag)
      })
    const tap = Gesture.Tap().onEnd((e, success) => {
      if (success) scheduleOnRN(applyDragAt, e.x, true)
    })
    return Gesture.Race(pan, tap)
  }, [applyDragAt, cancelDrag])

  const dragging = dragSec !== null
  const thumbScale = useSharedValue(1)
  useEffect(() => {
    thumbScale.set(
      withSpring(dragging ? 1.42 : 1, {
        duration: 170,
        dampingRatio: 0.85,
        reduceMotion: ReduceMotion.System,
      }),
    )
  }, [dragging, thumbScale])
  const thumbAnimStyle = useAnimatedStyle(() => ({
    transform: [{ scale: thumbScale.get() }],
  }))
  const thumbDiameter = 13

  return (
    <View style={styles.scrubberRow}>
      <Text style={styles.timeText} maxFontSizeMultiplier={1.3}>
        {formatVideoTime(displayPos)}
      </Text>
      <GestureDetector gesture={scrubGesture}>
        <View
          accessible
          accessibilityRole="adjustable"
          accessibilityLabel={w.progress}
          onLayout={handleTrackLayout}
          style={styles.sliderWrap}
        >
          <View pointerEvents="none" style={styles.trackRail}>
            <View style={[styles.bufferTrackFill, { width: `${bufferedPct}%` }]} />
            <View style={[styles.activeTrackFill, { width: `${activePct}%` }]} />
          </View>
          <Animated.View
            pointerEvents="none"
            style={[
              styles.thumbDot,
              {
                width: thumbDiameter,
                height: thumbDiameter,
                borderRadius: thumbDiameter / 2,
                left: `${activePct}%`,
                marginLeft: -thumbDiameter / 2,
              },
              thumbAnimStyle,
            ]}
          />
        </View>
      </GestureDetector>
      <Text style={styles.timeText} maxFontSizeMultiplier={1.3}>
        {formatVideoTime(total)}
      </Text>
    </View>
  )
})

/** 相关推荐单行叶组件：仅按自身 ID 订阅续播秒数，彻底隔绝每 5 秒续播落盘触发整个视频页与 VideoView 重绘。 */
const RelatedVideoRow = memo(function RelatedVideoRow({
  item,
  onSelect,
}: {
  item: CatalogVideo
  onSelect: (video: CatalogVideo) => void
}) {
  const { colors, styles: ts } = useTheme()
  const resumeSec = useVideoCatalog(
    (st) => st.resumes.find((r) => r.id === item.id)?.positionSec ?? 0,
  )
  const thumb = item.coverUrl ? { uri: item.coverUrl } : art[item.pic % art.length]
  return (
    <Tap
      label={item.title}
      onPress={() => onSelect(item)}
      style={[
        s.row,
        {
          gap: 12,
          padding: 10,
          borderRadius: radii.card,
          borderCurve: 'continuous',
          backgroundColor: colors.white,
          borderWidth: StyleSheet.hairlineWidth,
          borderColor: colors.line,
        },
      ]}
    >
      <View
        style={{
          width: 112,
          height: 64,
          borderRadius: radii.thumb,
          overflow: 'hidden',
          backgroundColor: cinemaPalette.backdrop,
        }}
      >
        <RemoteImage
          src={thumb}
          kind="photo"
          compact
          style={StyleSheet.absoluteFill}
        />
        {item.duration > 0 ? (
          <View style={styles.miniDurBadge}>
            <Text style={styles.miniDurText}>
              {formatVideoTime(item.duration)}
            </Text>
          </View>
        ) : null}
      </View>
      <View style={{ flex: 1, gap: 4 }}>
        <Text numberOfLines={2} style={ts.label}>
          {item.title}
        </Text>
        <Text numberOfLines={1} style={ts.caption}>
          {item.category} · {item.sourceName}
          {resumeSec >= 2 ? ` · ${copy.watchedAt(formatVideoTime(resumeSec))}` : ''}
        </Text>
      </View>
    </Tap>
  )
})

type ScopedTimerKey =
  | 'hideControls'
  | 'hud'
  | 'ripple'
  | 'autoNext'
  | 'settle'
  | 'enterRotate'

/**
 * 组件实例级计时器与手势运行态控制器（通过 useState 惰性构造绑定单次挂载）：
 * 既彻底消除模块级可变全局状态，又避免在 RNGH useMemo 回调内触发 React 19 refs 检查，
 * 离页 dispose() 一键清零全部定时器并熔断所有迟到回调。
 */
function createPlayerController() {
  const timers: Partial<Record<ScopedTimerKey, ReturnType<typeof setTimeout>>> = {}
  let disposed = false
  let panStartSec = 0
  let vPanMode: 'brightness' | 'volume' | null = null
  let vPanStartVal = 1
  let brightness = 1
  let lastResumedToastVideoId: string | null = null

  const clearTimer = (key: ScopedTimerKey) => {
    const handle = timers[key]
    if (handle !== undefined) {
      clearTimeout(handle)
      delete timers[key]
    }
  }
  const setTimer = (key: ScopedTimerKey, fn: () => void, ms: number) => {
    clearTimer(key)
    timers[key] = setTimeout(() => {
      delete timers[key]
      if (disposed) return
      fn()
    }, ms)
  }
  const clearAllTimers = () => {
    for (const key of Object.keys(timers) as ScopedTimerKey[]) {
      const handle = timers[key]
      if (handle !== undefined) clearTimeout(handle)
      delete timers[key]
    }
  }
  return {
    mount() {
      disposed = false
      brightness = 1
    },
    dispose() {
      disposed = true
      clearAllTimers()
      vPanMode = null
      brightness = 1
      lastResumedToastVideoId = null
    },
    clearTimer,
    setTimer,
    clearAllTimers,
    resetResumedToast() {
      lastResumedToastVideoId = null
    },
    claimResumedToast(videoId: string): boolean {
      if (lastResumedToastVideoId === videoId) return false
      lastResumedToastVideoId = videoId
      return true
    },
    setPanStartSec(sec: number) {
      panStartSec = sec
    },
    getPanStartSec() {
      return panStartSec
    },
    beginVPan(mode: 'brightness' | 'volume' | null, currentVolume: number) {
      vPanMode = mode
      if (mode === 'brightness') vPanStartVal = brightness
      else if (mode === 'volume') vPanStartVal = currentVolume
    },
    stepVPan(delta: number): { mode: 'brightness' | 'volume'; value: number } | null {
      if (!vPanMode) return null
      if (vPanMode === 'brightness') {
        const next = Math.max(0.25, Math.min(1, vPanStartVal + delta))
        brightness = next
        return { mode: 'brightness', value: next }
      }
      const next = Math.max(0, Math.min(1, vPanStartVal + delta))
      return { mode: 'volume', value: next }
    },
    endVPan() {
      vPanMode = null
    },
  }
}

/** 路由栈中可能同时保留多个详情页，只有前台页可以绑定视频表面、发起预热和连播。 */
export function VideoPlayerScreen() {
  const focused = useIsFocused()
  const { id } = useLocalSearchParams<{ id: string }>()
  const { colors, styles: ts } = useTheme()
  const insets = useSafeAreaInsets()
  const window = useWindowDimensions()
  const detailScrollRef = useRef<ScrollViewInstance>(null)
  const [ctrl] = useState(createPlayerController)

  const clearScopedTimer = useCallback(
    (key: ScopedTimerKey) => ctrl.clearTimer(key),
    [ctrl],
  )
  const setScopedTimer = useCallback(
    (key: ScopedTimerKey, fn: () => void, ms: number) => ctrl.setTimer(key, fn, ms),
    [ctrl],
  )
  const clearAllScopedTimers = useCallback(() => ctrl.clearAllTimers(), [ctrl])

  // 细粒度订阅目录片段（绝不订阅高频更新的 resumes），避免每 5 秒续播落盘触发整个播放器与 VideoView 重绘
  const liveVideos = useVideoCatalog((st) => st.liveVideos)
  const offlineSamples = useVideoCatalog((st) => st.offlineSamples)
  const searchResults = useVideoCatalog((st) => st.searchResults)
  const favorites = useVideoCatalog((st) => st.favorites)
  const watchHistory = useVideoCatalog((st) => st.watchHistory)

  const catalogSnapshot = useMemo(
    () => ({
      ...useVideoCatalog.getState(),
      liveVideos,
      offlineSamples,
      searchResults,
      favorites,
      watchHistory,
    }),
    [liveVideos, offlineSamples, searchResults, favorites, watchHistory],
  )
  const video = useMemo(
    () => findVideoInState(catalogSnapshot, id),
    [catalogSnapshot, id],
  )
  const playlist = useMemo(() => visibleVideos(catalogSnapshot), [catalogSnapshot])
  const related = useMemo(
    () => playlist.filter((item) => item.id !== id).slice(0, 8),
    [id, playlist],
  )
  const nextVideo = useMemo(() => {
    if (!video || playlist.length < 2) return null
    const idx = playlist.findIndex((item) => item.id === video.id)
    if (idx < 0) return playlist[0] ?? null
    return playlist[(idx + 1) % playlist.length] ?? null
  }, [video, playlist])
  const isFavorited = useMemo(
    () => Boolean(id && favorites.some((f) => f.id === id)),
    [id, favorites],
  )

  const status = useVideoSession((st) => focused && st.videoId === id ? st.status : 'idle')
  const errorKind = useVideoSession((st) => st.errorKind)
  const streams = useVideoSession((st) => st.streams)
  const variantIndex = useVideoSession((st) => st.variantIndex)
  const playbackRate = useVideoSession((st) => st.playbackRate)
  const holdingSpeed = useVideoSession((st) => st.holdingSpeed)
  const muted = useVideoSession((st) => st.muted)
  const contentFit = useVideoSession((st) => st.contentFit)
  const firstFrameRendered = useVideoSession((st) => st.firstFrameRendered)
  const resumedFromSec = useVideoSession((st) => st.resumedFromSec)
  const pausedAudioOnStart = useVideoSession((st) => st.pausedAudioOnStart)
  const player = useVideoSession((st) => focused && st.videoId === id ? st.player : null)

  // 单一全屏开关 + 两段式影院平滑转场门控：
  // 1. 进入全屏：先 115ms 柔和淡隐控条与下方亮色详情区并微收画幅（消除亮纸页侧翻硬切黑屏），再触发系统真横屏旋转，
  //    横屏落位后画幅舒展回 1.0 且工具栏原地柔和淡入（零跳动）；
  // 2. 退出全屏：同步恢复默认布局与系统 PORTRAIT_UP（零竖屏黑屏中间态），下方详情页与控条柔和淡入。
  const [isFullscreen, setIsFullscreen] = useState(false)
  const [pendingTarget, setPendingTarget] = useState<'landscape' | 'portrait' | null>(null)
  const orientationSettling = pendingTarget !== null
  const controlsOpacity = useSharedValue(1)
  const detailOpacity = useSharedValue(1)
  const stageScale = useSharedValue(1)
  const controlsFadeStyle = useAnimatedStyle(() => ({
    opacity: controlsOpacity.value,
  }))
  const detailFadeStyle = useAnimatedStyle(() => ({
    opacity: detailOpacity.value,
  }))
  const stageBreathStyle = useAnimatedStyle(() => ({
    transform: [{ scale: stageScale.value }],
  }))
  const [cachedPortraitTopInset, setCachedPortraitTopInset] = useState(() =>
    window.height >= window.width ? insets.top : 0,
  )
  const [cachedPortraitBottomInset, setCachedPortraitBottomInset] = useState(() =>
    window.height >= window.width ? insets.bottom : 0,
  )
  const [controlsVisible, setControlsVisible] = useState(true)
  const [activeMenu, setActiveMenu] = useState<'speed' | 'quality' | null>(null)
  const [locked, setLocked] = useState(false)
  const [autoNext, setAutoNext] = useState(true)
  const [brightness, setBrightness] = useState(1)
  const [hudText, setHudText] = useState<string | null>(null)
  const [seekRipple, setSeekRipple] = useState<{
    side: 'left' | 'right'
    seq: number
  } | null>(null)
  const [slowBufferKey, setSlowBufferKey] = useState<string | null>(null)
  const [scrubPreview, setScrubPreview] = useState<{ target: number; delta: number } | null>(
    null,
  )
  const [stageSize, setStageSize] = useState({
    width: window.width,
    height: computePortraitStageHeight(window),
  })

  // 在竖屏稳态下记住真实顶部与底部安全区（如灵动岛 59pt / Android 状态栏 24dp），退出横屏当帧精准复用零跳动
  const portraitTopInset =
    !isFullscreen && window.height >= window.width && insets.top > 0
      ? insets.top
      : cachedPortraitTopInset > 0
        ? cachedPortraitTopInset
        : insets.top
  const portraitBottomInset =
    !isFullscreen && window.height >= window.width && insets.bottom > 0
      ? insets.bottom
      : cachedPortraitBottomInset > 0
        ? cachedPortraitBottomInset
        : insets.bottom

  const portraitStageHeight = computePortraitStageHeight(window)
  const landscapeInsets = useMemo(
    () =>
      computeLandscapeControlInsets(
        {
          top: insets.top,
          bottom: insets.bottom,
          left: insets.left,
          right: insets.right,
        },
        Platform.OS === 'ios',
      ),
    [insets.top, insets.bottom, insets.left, insets.right],
  )

  const leavingRef = useRef(false)
  const effectiveLocked = isFullscreen && !orientationSettling && locked
  // 控条容器在旋转过渡期保持常驻不卸载（仅置 opacity:0 + pointerEvents:'none'），
  // 彻底杜绝 Android Fabric 上重挂 Animated.View 时偶发丢失淡入动画的问题。
  const effectiveControlsVisible =
    !effectiveLocked && !holdingSpeed && (controlsVisible || status !== 'playing')

  const showHud = useCallback(
    (text: string) => {
      setHudText(text)
      setScopedTimer('hud', () => setHudText(null), 1100)
    },
    [setScopedTimer],
  )

  const cancelAutoHide = useCallback(() => {
    clearScopedTimer('hideControls')
  }, [clearScopedTimer])

  const scheduleAutoHide = useCallback(() => {
    clearScopedTimer('hideControls')
    if (useVideoSession.getState().status === 'playing' && !effectiveLocked) {
      setScopedTimer('hideControls', () => setControlsVisible(false), 4000)
    }
  }, [clearScopedTimer, setScopedTimer, effectiveLocked])

  const revealControls = useCallback(() => {
    setControlsVisible(true)
    controlsOpacity.set(1)
    scheduleAutoHide()
  }, [controlsOpacity, scheduleAutoHide])

  /** 进入真系统横屏全屏：先柔和淡隐亮色详情与控条进入纯暗幕，再平滑触发系统真横屏旋转 */
  const handleEnterFullscreen = useCallback(() => {
    tapSelection()
    setActiveMenu(null)
    clearScopedTimer('enterRotate')
    clearScopedTimer('settle')
    if (window.height >= window.width) {
      if (insets.top > 0) setCachedPortraitTopInset(insets.top)
      if (insets.bottom > 0) setCachedPortraitBottomInset(insets.bottom)
    }
    cancelAutoHide()
    setPendingTarget('landscape')
    setControlsVisible(true)
    controlsOpacity.set(
      withTiming(0, { duration: 90, easing: Easing.out(Easing.quad) }),
    )
    detailOpacity.set(
      withTiming(0, { duration: FULLSCREEN_PRE_DIM_MS, easing: Easing.out(Easing.cubic) }),
    )
    stageScale.set(
      withTiming(0.975, { duration: FULLSCREEN_PRE_DIM_MS, easing: Easing.out(Easing.cubic) }),
    )
    setScopedTimer(
      'enterRotate',
      () => {
        setIsFullscreen(true)
        setImmersiveSystemBars(true)
        void enterVideoLandscape()
      },
      FULLSCREEN_PRE_DIM_MS,
    )
  }, [
    clearScopedTimer,
    setScopedTimer,
    window.width,
    window.height,
    insets.top,
    insets.bottom,
    cancelAutoHide,
    controlsOpacity,
    detailOpacity,
    stageScale,
  ])

  /**
   * 退出横屏回到默认模式（无条件立即可达，绝不被缓冲或旋转过渡期锁死）：
   * 立即取消未执行的入屏/落位定时，同步恢复默认详情布局并锁回系统 PORTRAIT_UP，
   * 详情页与工具栏于落位后平滑淡入。
   */
  const handleExitFullscreen = useCallback(() => {
    tapSelection()
    setActiveMenu(null)
    clearScopedTimer('enterRotate')
    clearScopedTimer('settle')
    cancelAutoHide()
    controlsOpacity.set(0)
    detailOpacity.set(0)
    stageScale.set(1)
    setPendingTarget('portrait')
    setLocked(false)
    setIsFullscreen(false)
    setControlsVisible(true)
    setImmersiveSystemBars(false)
    void exitVideoLandscape(Dimensions.get('window'))
    detailOpacity.set(
      withTiming(1, { duration: 220, easing: Easing.out(Easing.cubic) }),
    )
    if (useVideoSession.getState().status !== 'playing') {
      controlsOpacity.set(
        withTiming(1, { duration: 180, easing: Easing.out(Easing.cubic) }),
      )
    }
  }, [clearScopedTimer, cancelAutoHide, controlsOpacity, detailOpacity, stageScale])

  // 仅按目标方向（pendingTarget）与当前窗口布尔方向收敛触发：
  // 杜绝预暗幕期误判为已到达、且不因 Android 系统栏微调 window.height 重复重置定时器。
  const reachedTargetOrientation =
    pendingTarget !== null &&
    isTargetOrientationReached(
      { width: window.width, height: window.height },
      pendingTarget === 'landscape',
    )
  useEffect(() => {
    clearScopedTimer('settle')
    if (!pendingTarget) return
    const targetDir = pendingTarget
    const delay = reachedTargetOrientation
      ? CONTROLS_SETTLE_DELAY_MS
      : CONTROLS_SETTLE_FALLBACK_MS + (targetDir === 'landscape' ? FULLSCREEN_PRE_DIM_MS : 0)
    setScopedTimer(
      'settle',
      () => {
        setPendingTarget(null)
        stageScale.set(
          withTiming(1, { duration: 200, easing: Easing.out(Easing.cubic) }),
        )
        if (targetDir === 'portrait') {
          detailOpacity.set(
            withTiming(1, { duration: 180, easing: Easing.out(Easing.cubic) }),
          )
        }
        controlsOpacity.set(
          withTiming(1, { duration: 180, easing: Easing.out(Easing.cubic) }),
        )
        scheduleAutoHide()
      },
      delay,
    )
    return () => clearScopedTimer('settle')
  }, [
    pendingTarget,
    reachedTargetOrientation,
    clearScopedTimer,
    setScopedTimer,
    controlsOpacity,
    detailOpacity,
    stageScale,
    scheduleAutoHide,
  ])

  const handleToggleFullscreen = useCallback(() => {
    if (isFullscreen || pendingTarget === 'landscape') {
      handleExitFullscreen()
    } else {
      handleEnterFullscreen()
    }
  }, [isFullscreen, pendingTarget, handleEnterFullscreen, handleExitFullscreen])

  /** 原地切入下一部或相关短片：保留当前页面与横竖屏状态，短暂展示新片标题与控条。 */
  const handleSwitchVideo = useCallback(
    (target: CatalogVideo) => {
      tapSelection()
      setActiveMenu(null)
      clearScopedTimer('autoNext')
      setHoldSpeedBoost(false)
      detailScrollRef.current?.scrollTo({ y: 0, animated: false })
      setControlsVisible(true)
      controlsOpacity.set(1)
      router.setParams({ id: target.id })
    },
    [clearScopedTimer, controlsOpacity],
  )

  // 冷启深链进入时若视频目录尚未就绪，触发一次后台拉取以恢复远端视频条目
  useEffect(() => {
    if (!video) void refreshVideoCatalog(false)
  }, [video])

  // 原地换片保留播放器，导航失焦时释放；旧页面不能在退场动画结束时销毁新页面的会话。
  useEffect(() => {
    if (!focused) return
    leavingRef.current = false
    return () => stopAndReleaseVideo()
  }, [focused])

  useEffect(() => {
    if (!focused || !video) return
    ctrl.resetResumedToast()
    clearScopedTimer('autoNext')
    void openVideoSession(video)
  }, [focused, video?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  // 进页确保默认竖屏，离页必定清零全部定时器、复位系统竖屏锁定并非阻塞释放播放器与沉浸态
  useEffect(() => {
    ctrl.mount()
    void exitVideoLandscape(Dimensions.get('window'))
    return () => {
      ctrl.dispose()
      setImmersiveSystemBars(false)
      void exitVideoLandscape(Dimensions.get('window'))
    }
  }, [ctrl])

  // 音视频互斥温和提示：仅在确实暂停了播放中的背景音乐时轻提示一次
  useEffect(() => {
    if (!pausedAudioOnStart) return
    clearPausedAudioFlag()
    toast.show({ title: copy.pausedMusicToast, tone: 'info', duration: 1800 })
  }, [pausedAudioOnStart])

  // 续播提示（仅在首次恢复有效进度时轻提示一次）
  useEffect(() => {
    if (
      video &&
      resumedFromSec >= 2 &&
      status === 'playing' &&
      ctrl.claimResumedToast(video.id)
    ) {
      toast.show({
        title: copy.resumedToast(formatVideoTime(resumedFromSec)),
        tone: 'info',
      })
    }
  }, [video, resumedFromSec, status, ctrl])

  // 当前视频进入稳定播放后静默预解析下一部清单，让点击「下一部」或自动连播实现 0ms 跳过清单等待
  useEffect(() => {
    if (status !== 'playing' || !nextVideo) return
    const controller = new AbortController()
    const timer = setTimeout(() => {
      void prefetchVideoStreams([nextVideo], {
        limit: 1,
        concurrency: 1,
        signal: controller.signal,
      })
    }, 900)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [status, nextVideo])

  // 播完自动连播（开启连播且存在下一部时，2.4 秒后无缝切下一部并保留当前横竖屏状态）
  useEffect(() => {
    clearScopedTimer('autoNext')
    if (status === 'ended' && autoNext && nextVideo) {
      toast.show({
        title: copy.autoNextToast(nextVideo.title),
        tone: 'info',
        duration: 2000,
      })
      setScopedTimer('autoNext', () => {
        const session = useVideoSession.getState()
        if (!leavingRef.current && session.videoId === id && session.status === 'ended') {
          handleSwitchVideo(nextVideo)
        }
      }, 2400)
    }
    return () => clearScopedTimer('autoNext')
  }, [id, status, autoNext, nextVideo, handleSwitchVideo, clearScopedTimer, setScopedTimer])

  // 缓冲超过 3.5 秒后在浮层内直接显露「换清晰度 / 下一部 / 取消返回」逃生操作，绝不让用户干等转圈
  const busyCycleKey =
    status === 'resolving' || status === 'buffering'
      ? `${video?.id ?? ''}:${variantIndex}:${status}`
      : null
  useEffect(() => {
    if (!busyCycleKey) return
    const timer = setTimeout(() => setSlowBufferKey(busyCycleKey), 3500)
    return () => clearTimeout(timer)
  }, [busyCycleKey])
  const slowBuffering = busyCycleKey !== null && slowBufferKey === busyCycleKey

  // 播放中 4s 自动隐藏控制条；非播放态（缓冲/暂停/错误/结束）强制保活控条可见，绝不遮挡返回与全屏操作
  useEffect(() => {
    if (status === 'playing' && !effectiveLocked && activeMenu === null) {
      scheduleAutoHide()
    } else {
      clearScopedTimer('hideControls')
      if (!pendingTarget && !effectiveLocked) {
        controlsOpacity.set(1)
      }
    }
    return () => clearScopedTimer('hideControls')
  }, [status, effectiveLocked, activeMenu, pendingTarget, controlsOpacity, scheduleAutoHide, clearScopedTimer])

  // 同步全局沉浸式系统栏状态（由根布局单一 StatusBar 与 FunWindowView 统一生效）
  useEffect(() => {
    setImmersiveSystemBars(isFullscreen)
  }, [isFullscreen])

  /** 统一、幂等的安全退出当前播放页：零 GO_BACK 报错、零横屏残留、先同步弹栈再微任务释放原生实例实现 <16ms 秒退 */
  const exitVideoScreen = useCallback(() => {
    if (leavingRef.current) return
    leavingRef.current = true
    clearAllScopedTimers()
    setActiveMenu(null)
    setPendingTarget(null)
    setImmersiveSystemBars(false)
    void exitVideoLandscape(Dimensions.get('window'))
    if (router.canGoBack()) {
      router.back()
    } else {
      router.replace('/(tabs)/cinema')
    }
  }, [clearAllScopedTimers])

  // Android 硬件返回键：优先收起浮层 -> 退出横屏/锁定 -> 非阻塞安全退回上一页（绝不卡死或抛 GO_BACK）
  useEffect(() => {
    if (Platform.OS !== 'android') return
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (activeMenu !== null) {
        setActiveMenu(null)
        scheduleAutoHide()
        return true
      }
      if (effectiveLocked) {
        setLocked(false)
        revealControls()
        showHud(copy.unlockControls)
        return true
      }
      if (isFullscreen || pendingTarget === 'landscape') {
        handleExitFullscreen()
        return true
      }
      exitVideoScreen()
      return true
    })
    return () => sub.remove()
  }, [
    activeMenu,
    isFullscreen,
    pendingTarget,
    effectiveLocked,
    handleExitFullscreen,
    exitVideoScreen,
    revealControls,
    scheduleAutoHide,
    showHud,
  ])

  const menuDismissRef = useRef<SheetDismissHandle | null>(null)

  const handleOpenMenu = useCallback(
    (menu: 'speed' | 'quality') => {
      tapSelection()
      cancelAutoHide()
      setControlsVisible(true)
      setActiveMenu((prev) => (prev === menu ? null : menu))
    },
    [cancelAutoHide],
  )

  const handleCloseMenu = useCallback(() => {
    setActiveMenu(null)
    scheduleAutoHide()
  }, [scheduleAutoHide])

  const requestCloseMenu = useCallback(
    (after?: () => void) => {
      if (menuDismissRef.current) {
        menuDismissRef.current(() => {
          setActiveMenu(null)
          after?.()
          scheduleAutoHide()
        })
      } else {
        setActiveMenu(null)
        after?.()
        scheduleAutoHide()
      }
    },
    [scheduleAutoHide],
  )

  const handleSelectSpeed = useCallback(
    (rate: number) => {
      tapSelection()
      setVideoPlaybackRate(rate)
      requestCloseMenu(() => {
        showHud(`${rate}x`)
        revealControls()
      })
    },
    [requestCloseMenu, showHud, revealControls],
  )

  const handleSelectQuality = useCallback(
    (nextIndex: number) => {
      tapSelection()
      const chosen = streams[nextIndex]
      requestCloseMenu(() => {
        if (!chosen) return
        if (nextIndex === variantIndex) {
          revealControls()
          return
        }
        showHud(chosen.label)
        void switchVideoVariant(nextIndex)
        revealControls()
      })
    },
    [streams, variantIndex, requestCloseMenu, showHud, revealControls],
  )

  const handleToggleFit = useCallback(() => {
    tapSelection()
    toggleVideoContentFit()
    showHud(contentFit === 'contain' ? copy.fitCover : copy.fitContain)
    revealControls()
  }, [contentFit, showHud, revealControls])

  const handleToggleAutoNext = useCallback(() => {
    tapSelection()
    setAutoNext((prev) => {
      const next = !prev
      showHud(next ? copy.autoNextOn : copy.autoNextOff)
      return next
    })
    revealControls()
  }, [showHud, revealControls])

  const handleSingleTap = useCallback(() => {
    if (orientationSettling) {
      // 用户在旋转过渡期点按屏幕时立即收尾显露控条，绝不吞掉交互意图
      clearScopedTimer('settle')
      setPendingTarget(null)
      stageScale.set(1)
      detailOpacity.set(1)
      controlsOpacity.set(1)
      setControlsVisible(true)
      scheduleAutoHide()
      return
    }
    if (effectiveLocked) {
      showHud(copy.lockedHint)
      return
    }
    // 缓冲、暂停或出错态单击画布始终保持控条显露，防止缓冲期误把 controlsVisible 翻成 false 导致出帧瞬间隐藏返回按钮
    if (useVideoSession.getState().status !== 'playing') {
      setControlsVisible(true)
      controlsOpacity.set(1)
      return
    }
    setControlsVisible((prev) => {
      const next = !prev
      if (next) {
        controlsOpacity.set(1)
        scheduleAutoHide()
      }
      return next
    })
  }, [
    orientationSettling,
    clearScopedTimer,
    stageScale,
    detailOpacity,
    controlsOpacity,
    effectiveLocked,
    showHud,
    scheduleAutoHide,
  ])

  const handleDoubleTap = useCallback(
    (x: number, widthPx: number) => {
      if (effectiveLocked) {
        showHud(copy.lockedHint)
        return
      }
      tapLight()
      const ratio = widthPx > 0 ? x / widthPx : 0.5
      if (ratio < 0.3) {
        seekVideoBy(-10)
        setSeekRipple((prev) => ({ side: 'left', seq: (prev?.seq ?? 0) + 1 }))
        ctrl.setTimer('ripple', () => setSeekRipple(null), 620)
      } else if (ratio > 0.7) {
        seekVideoBy(10)
        setSeekRipple((prev) => ({ side: 'right', seq: (prev?.seq ?? 0) + 1 }))
        ctrl.setTimer('ripple', () => setSeekRipple(null), 620)
      } else {
        const curStatus = useVideoSession.getState().status
        toggleVideoPlayback()
        showHud(curStatus === 'playing' ? copy.pause : copy.play)
      }
      revealControls()
    },
    [effectiveLocked, showHud, revealControls, ctrl],
  )

  const handleLongPressStart = useCallback(() => {
    if (effectiveLocked || useVideoSession.getState().status !== 'playing') return
    tapLight()
    setHoldSpeedBoost(true)
  }, [effectiveLocked])

  const handleLongPressEnd = useCallback(() => {
    setHoldSpeedBoost(false)
  }, [])

  const handleHPanBegin = useCallback(() => {
    if (effectiveLocked) return
    ctrl.setPanStartSec(useVideoProgress.getState().currentTime)
  }, [effectiveLocked, ctrl])

  const handleHPanUpdate = useCallback(
    (translationX: number, widthPx: number) => {
      if (effectiveLocked) return
      const dur = useVideoProgress.getState().duration || video?.duration || 0
      if (dur <= 0 || widthPx <= 0) return
      const span = Math.min(90, Math.max(20, dur * 0.45))
      const delta = Math.round((translationX / widthPx) * span)
      const target = Math.max(0, Math.min(dur, ctrl.getPanStartSec() + delta))
      setScrubPreview({ target, delta })
    },
    [effectiveLocked, video?.duration, ctrl],
  )

  const handleHPanEnd = useCallback(
    (translationX: number, widthPx: number) => {
      if (effectiveLocked) return
      const dur = useVideoProgress.getState().duration || video?.duration || 0
      setScrubPreview(null)
      if (dur <= 0 || widthPx <= 0 || Math.abs(translationX) < 16) return
      const span = Math.min(90, Math.max(20, dur * 0.45))
      const delta = Math.round((translationX / widthPx) * span)
      const target = Math.max(0, Math.min(dur, ctrl.getPanStartSec() + delta))
      seekVideoTo(target)
      revealControls()
    },
    [effectiveLocked, video?.duration, revealControls, ctrl],
  )

  const handleVPanBegin = useCallback(
    (startX: number, widthPx: number) => {
      if (effectiveLocked) {
        ctrl.endVPan()
        return
      }
      const st = useVideoSession.getState()
      const currentVol = st.muted ? 0 : st.volume
      ctrl.beginVPan(startX < widthPx * 0.5 ? 'brightness' : 'volume', currentVol)
    },
    [effectiveLocked, ctrl],
  )

  const handleVPanUpdate = useCallback(
    (translationY: number, heightPx: number) => {
      if (effectiveLocked || heightPx <= 0) return
      const delta = -translationY / Math.max(160, heightPx * 0.72)
      const stepped = ctrl.stepVPan(delta)
      if (!stepped) return
      if (stepped.mode === 'brightness') {
        setBrightness(stepped.value)
        showHud(copy.brightnessHud(Math.round(stepped.value * 100)))
      } else {
        setVideoVolume(stepped.value)
        showHud(copy.volumeHud(Math.round(stepped.value * 100)))
      }
    },
    [effectiveLocked, showHud, ctrl],
  )

  const handleVPanEnd = useCallback(() => {
    ctrl.endVPan()
  }, [ctrl])

  const handleStageLayout = useCallback((e: LayoutChangeEvent) => {
    const wPx = Math.round(e.nativeEvent.layout.width)
    const hPx = Math.round(e.nativeEvent.layout.height)
    if (wPx > 0 && hPx > 0) {
      setStageSize((prev) =>
        prev.width === wPx && prev.height === hPx ? prev : { width: wPx, height: hPx },
      )
    }
  }, [])

  const gesture = useMemo(() => {
    const wPx = stageSize.width
    const hPx = stageSize.height
    const doubleTap = Gesture.Tap()
      .numberOfTaps(2)
      .maxDistance(24)
      .onEnd((event, success) => {
        if (success) scheduleOnRN(handleDoubleTap, event.x, wPx)
      })
    const singleTap = Gesture.Tap()
      .numberOfTaps(1)
      .maxDistance(12)
      .onEnd((_event, success) => {
        if (success) scheduleOnRN(handleSingleTap)
      })
    const longPress = Gesture.LongPress()
      .minDuration(380)
      .maxDistance(16)
      .onStart(() => {
        scheduleOnRN(handleLongPressStart)
      })
      .onFinalize(() => {
        scheduleOnRN(handleLongPressEnd)
      })
    const hPan = Gesture.Pan()
      .minDistance(16)
      .activeOffsetX([-16, 16])
      .failOffsetY([-18, 18])
      .onStart(() => {
        scheduleOnRN(handleHPanBegin)
      })
      .onUpdate((event) => {
        scheduleOnRN(handleHPanUpdate, event.translationX, wPx)
      })
      .onEnd((event) => {
        scheduleOnRN(handleHPanEnd, event.translationX, wPx)
      })
    const vPan = Gesture.Pan()
      .minDistance(18)
      .activeOffsetY([-18, 18])
      .failOffsetX([-16, 16])
      .onStart((event) => {
        scheduleOnRN(handleVPanBegin, event.x, wPx)
      })
      .onUpdate((event) => {
        scheduleOnRN(handleVPanUpdate, event.translationY, hPx)
      })
      .onFinalize(() => {
        scheduleOnRN(handleVPanEnd)
      })
    return Gesture.Race(hPan, vPan, longPress, Gesture.Exclusive(doubleTap, singleTap))
  }, [
    stageSize.width,
    stageSize.height,
    handleSingleTap,
    handleDoubleTap,
    handleLongPressStart,
    handleLongPressEnd,
    handleHPanBegin,
    handleHPanUpdate,
    handleHPanEnd,
    handleVPanBegin,
    handleVPanUpdate,
    handleVPanEnd,
  ])

  if (!video) {
    return (
      <View style={{ flex: 1, backgroundColor: cinemaPalette.backdrop }}>
        <Gone />
      </View>
    )
  }

  const coverSource = video.coverUrl ? { uri: video.coverUrl } : art[video.pic % art.length]
  const busy = status === 'resolving' || status === 'buffering'
  const errorMessage =
    errorKind === 'withdrawn'
      ? copy.withdrawnError
      : errorKind === 'network'
        ? copy.networkError
        : copy.sourceUnavailable

  const handleBackPress = () => {
    if (activeMenu !== null) {
      requestCloseMenu()
      return
    }
    if (isFullscreen || pendingTarget === 'landscape') {
      handleExitFullscreen()
      return
    }
    exitVideoScreen()
  }

  /** 失败态一键退出整个播放页（即便当前在横屏全屏态也能一步脱困回列表） */
  const handleExitPlayerNow = () => {
    tapSelection()
    exitVideoScreen()
  }

  const handleFavoriteToggle = () => {
    tapSelection()
    const added = toggleVideoFavorite(video)
    toast.show({
      title: added ? copy.favoriteAdded : copy.favoriteRemoved,
      tone: 'success',
    })
  }

  return (
    <View style={{ flex: 1, backgroundColor: cinemaPalette.backdrop }}>
      <Stack.Screen
        options={{ statusBarStyle: 'light', gestureEnabled: !isFullscreen }}
      />

      {/* 子节点 0：常驻顶部安全区暗底（全屏时归零，退出全屏立即恢复竖屏安全区） */}
      <View
        style={{
          height: isFullscreen ? 0 : portraitTopInset,
          backgroundColor: cinemaPalette.backdrop,
        }}
      />

      {/* 子节点 1：唯一常驻流式视频舞台（永不切换 position，进入横屏微收舒展过渡，Android 使用 textureView） */}
      <Animated.View
        onLayout={handleStageLayout}
        style={[
          isFullscreen
            ? styles.fullscreenStageFlow
            : [styles.portraitStageFlow, { height: portraitStageHeight }],
          stageBreathStyle,
        ]}
      >
        {player && status !== 'error' ? (
          <VideoView
            player={player}
            style={StyleSheet.absoluteFill}
            contentFit={contentFit}
            nativeControls={false}
            allowsVideoFrameAnalysis={false}
            useExoShutter={false}
            surfaceType="textureView"
            onFirstFrameRender={markVideoFirstFrameRendered}
          />
        ) : null}

        {/* 首帧上屏前的封面占位图：Android TextureView 起播态立即让出画面，消除封面滞留感 */}
        {!firstFrameRendered && status !== 'playing' ? (
          <View pointerEvents="none" style={StyleSheet.absoluteFill}>
            <RemoteImage
              src={coverSource}
              kind="photo"
              dark
              showSkeleton={false}
              transition={0}
              contentFit={contentFit}
              style={StyleSheet.absoluteFill}
            />
            <View
              style={[
                StyleSheet.absoluteFill,
                { backgroundColor: 'rgba(9, 12, 17, 0.36)' },
              ]}
            />
          </View>
        ) : null}

        {/* 柔和画面亮度调节暗层（左侧上下滑生效，零原生权限） */}
        {brightness < 0.99 ? (
          <View
            pointerEvents="none"
            style={[
              StyleSheet.absoluteFill,
              { backgroundColor: `rgba(0, 0, 0, ${(1 - brightness) * 0.82})` },
            ]}
          />
        ) : null}

        {/* UI 线程手势响应画布（单击/双击/长按 2x/横滑寻址/纵滑亮度音量） */}
        <GestureDetector gesture={gesture}>
          <View style={StyleSheet.absoluteFill} />
        </GestureDetector>

        {/* 长按 2.0x 瞬时倍速顶部胶囊提示 */}
        {holdingSpeed ? (
          <View
            pointerEvents="none"
            style={[
              styles.holdSpeedWrap,
              { top: isFullscreen ? Math.max(landscapeInsets.top + 8, 18) : 14 },
            ]}
          >
            <View style={styles.hudPill}>
              <Text style={[styles.hudDelta, { fontSize: 12 }]}>»</Text>
              <Text style={[styles.hudTime, { fontSize: 12 }]}>
                {copy.holdSpeedHint}
              </Text>
            </View>
          </View>
        ) : null}

        {/* 中央缓冲 / 错误 / 播放结束浮层（缓冲超过 3.5s 自动显露无阻塞逃生按钮） */}
        {busy ? (
          <View pointerEvents="box-none" style={styles.centerOverlay}>
            <View pointerEvents="none" style={styles.statusPill}>
              <EditorialLoader size={22} color={cinemaPalette.ink} />
              <Text style={styles.statusText} maxFontSizeMultiplier={1.3}>
                {status === 'resolving' ? copy.resolving : copy.buffering}
              </Text>
            </View>
            {slowBuffering ? (
              <View style={styles.slowBufferActions}>
                {streams.length > 1 ? (
                  <SpringPressable
                    label={copy.switchQuality}
                    haptic
                    onPress={() => handleOpenMenu('quality')}
                    style={styles.errorSecondaryBtn}
                  >
                    <Text style={styles.errorBtnText}>{copy.switchQuality}</Text>
                  </SpringPressable>
                ) : null}
                {nextVideo ? (
                  <SpringPressable
                    label={copy.nextVideo}
                    haptic
                    onPress={() => handleSwitchVideo(nextVideo)}
                    style={styles.errorSecondaryBtn}
                  >
                    <SkipForward size={14} color={cinemaPalette.ink} />
                    <Text style={styles.errorBtnText}>{copy.nextVideo}</Text>
                  </SpringPressable>
                ) : null}
                <SpringPressable
                  label={copy.cancelAndBack}
                  haptic
                  onPress={handleExitPlayerNow}
                  style={styles.errorSecondaryBtn}
                >
                  <Text style={styles.errorBtnText}>{copy.cancelAndBack}</Text>
                </SpringPressable>
              </View>
            ) : null}
          </View>
        ) : null}

        {status === 'error' ? (
          <View
            pointerEvents="box-none"
            style={[
              styles.centerOverlay,
              { paddingTop: isFullscreen ? 24 : 52, paddingBottom: 12 },
            ]}
          >
            <View style={styles.errorBox}>
              <Text style={styles.errorTitle} maxFontSizeMultiplier={1.3}>
                {errorMessage}
              </Text>
              <View style={styles.errorActions}>
                {errorKind !== 'withdrawn' ? (
                  <SpringPressable
                    label={copy.retry}
                    haptic
                    onPress={retryCurrentVideo}
                    style={styles.errorPrimaryBtn}
                  >
                    <Retry size={15} color={cinemaPalette.ink} />
                    <Text style={styles.errorBtnText}>{copy.retry}</Text>
                  </SpringPressable>
                ) : null}
                {errorKind !== 'withdrawn' && streams.length > 1 ? (
                  <SpringPressable
                    label={copy.switchQuality}
                    haptic
                    onPress={() => handleOpenMenu('quality')}
                    style={styles.errorSecondaryBtn}
                  >
                    <Text style={styles.errorBtnText}>{copy.switchQuality}</Text>
                  </SpringPressable>
                ) : null}
                {nextVideo ? (
                  <SpringPressable
                    label={copy.nextVideo}
                    haptic
                    onPress={() => handleSwitchVideo(nextVideo)}
                    style={styles.errorSecondaryBtn}
                  >
                    <SkipForward size={15} color={cinemaPalette.ink} />
                    <Text style={styles.errorBtnText}>{copy.nextVideo}</Text>
                  </SpringPressable>
                ) : null}
                <SpringPressable
                  label={copy.backToList}
                  haptic
                  onPress={handleExitPlayerNow}
                  style={styles.errorSecondaryBtn}
                >
                  <Text style={styles.errorBtnText}>{copy.backToList}</Text>
                </SpringPressable>
              </View>
            </View>
          </View>
        ) : null}

        {status === 'ended' ? (
          <View pointerEvents="box-none" style={styles.centerOverlay}>
            <View style={styles.endedActions}>
              <SpringPressable
                label={copy.replay}
                haptic
                onPress={toggleVideoPlayback}
                style={styles.replayBtn}
              >
                <Retry size={19} color={cinemaPalette.ink} />
                <Text style={styles.replayText}>{copy.replay}</Text>
              </SpringPressable>
              {nextVideo ? (
                <SpringPressable
                  label={`${copy.nextVideo} ${nextVideo.title}`}
                  haptic
                  onPress={() => handleSwitchVideo(nextVideo)}
                  style={styles.nextEndedBtn}
                >
                  <SkipForward size={19} color={cinemaPalette.ink} />
                  <Text style={styles.replayText}>{copy.nextVideo}</Text>
                </SpringPressable>
              ) : null}
            </View>
          </View>
        ) : null}

        {/* 双击左右快退 / 快进 10 秒方向性半圆水波提示 */}
        {seekRipple ? (
          <Animated.View
            key={seekRipple.seq}
            entering={FadeIn.duration(120).reduceMotion(ReduceMotion.System)}
            pointerEvents="none"
            style={[
              styles.seekRippleWrap,
              seekRipple.side === 'left'
                ? styles.seekRippleLeft
                : styles.seekRippleRight,
            ]}
          >
            <Text style={styles.seekRippleArrows}>
              {seekRipple.side === 'left' ? '«' : '»'}
            </Text>
            <Text style={styles.seekRippleText}>
              {seekRipple.side === 'left' ? '-10s' : '+10s'}
            </Text>
          </Animated.View>
        ) : null}

        {/* 手势瞬时 HUD（快进/快退/倍速/音量/亮度/锁屏提示/拖动预览时间） */}
        {scrubPreview ? (
          <View
            pointerEvents="none"
            style={[
              styles.hudCenter,
              (status === 'ended' || status === 'error') && { top: '22%' },
            ]}
          >
            <View style={styles.hudPill}>
              <Text style={styles.hudTime}>
                {formatVideoTime(scrubPreview.target)}
              </Text>
              <Text style={styles.hudDelta}>
                {scrubPreview.delta >= 0
                  ? `+${scrubPreview.delta}s`
                  : `${scrubPreview.delta}s`}
              </Text>
            </View>
          </View>
        ) : hudText ? (
          <View
            pointerEvents="none"
            style={[
              styles.hudCenter,
              (status === 'ended' || status === 'error') && { top: '22%' },
            ]}
          >
            <View style={styles.hudPill}>
              <Text style={styles.hudTime}>{hudText}</Text>
            </View>
          </View>
        ) : null}

        {/* 横屏防误触锁屏按钮 */}
        {isFullscreen && (effectiveControlsVisible || effectiveLocked) ? (
          <Animated.View
            pointerEvents="box-none"
            style={[styles.lockAnchor, { left: landscapeInsets.left }, controlsFadeStyle]}
          >
            <SpringPressable
              label={effectiveLocked ? copy.unlockControls : copy.lockControls}
              haptic
              onPress={() => {
                const next = !effectiveLocked
                setLocked(next)
                if (next) setControlsVisible(false)
                else revealControls()
              }}
              style={styles.lockBtn}
            >
              {effectiveLocked ? (
                <Lock size={20} color={cinemaPalette.accent} />
              ) : (
                <Unlock size={20} color={cinemaPalette.ink} />
              )}
            </SpringPressable>
          </Animated.View>
        ) : null}

        {/* 顶部与底部影院级渐变控条（背景渐变 pointerEvents="none" 彻底剥离，按钮层独立置顶 zIndex+elevation 杜绝 Android Fabric 触摸拦截） */}
        {effectiveControlsVisible ? (
          <Animated.View
            pointerEvents="box-none"
            style={[
              StyleSheet.absoluteFill,
              { zIndex: 40, elevation: 40 },
              controlsFadeStyle,
            ]}
          >
            <View
              pointerEvents="box-none"
              style={[
                styles.topBar,
                {
                  zIndex: 50,
                  elevation: 50,
                  paddingTop: isFullscreen ? landscapeInsets.top : 8,
                  paddingLeft: isFullscreen ? landscapeInsets.left : 10,
                  paddingRight: isFullscreen ? landscapeInsets.right : 12,
                },
              ]}
            >
              <LinearGradient
                pointerEvents="none"
                colors={[cinemaPalette.scrimTop, 'transparent']}
                style={StyleSheet.absoluteFill}
              />
              <Icon
                icon={ChevronLeft}
                color={cinemaPalette.ink}
                label={isFullscreen ? copy.exitFullscreen : w.back}
                onPress={handleBackPress}
              />
              <Text
                numberOfLines={1}
                maxFontSizeMultiplier={1.3}
                style={styles.barTitle}
              >
                {video.title}
              </Text>
              <View style={styles.barActions}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={copy.qualitySheetTitle}
                  onPress={() => handleOpenMenu('quality')}
                  style={[
                    styles.chipBtn,
                    activeMenu === 'quality' && styles.chipBtnActive,
                  ]}
                >
                  <Text
                    style={[
                      styles.chipText,
                      activeMenu === 'quality' && { color: cinemaPalette.accent },
                    ]}
                    maxFontSizeMultiplier={1.25}
                  >
                    {streams[variantIndex]?.label ??
                      (video.sourceKey === 'sample'
                        ? copy.offlineQualityLabel
                        : copy.defaultQualityLabel)}
                  </Text>
                </Pressable>
                {isFullscreen && nextVideo ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={autoNext ? copy.autoNextOn : copy.autoNextOff}
                    onPress={handleToggleAutoNext}
                    style={styles.chipBtn}
                  >
                    <Text
                      style={[
                        styles.chipText,
                        autoNext && { color: cinemaPalette.accent },
                      ]}
                      maxFontSizeMultiplier={1.25}
                    >
                      {autoNext ? copy.autoNextOn : copy.autoNextOff}
                    </Text>
                  </Pressable>
                ) : null}
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={
                    contentFit === 'contain' ? copy.fitCover : copy.fitContain
                  }
                  onPress={handleToggleFit}
                  style={styles.chipBtn}
                >
                  <Fit size={15} color={cinemaPalette.ink} />
                </Pressable>
              </View>
            </View>

            {status !== 'error' && status !== 'ended' ? (
              <View
                pointerEvents="box-none"
                style={[
                  styles.bottomBar,
                  {
                    zIndex: 50,
                    elevation: 50,
                    paddingBottom: isFullscreen ? landscapeInsets.bottom : 8,
                    paddingLeft: isFullscreen ? landscapeInsets.left : 12,
                    paddingRight: isFullscreen ? landscapeInsets.right : 12,
                  },
                ]}
              >
                <LinearGradient
                  pointerEvents="none"
                  colors={['transparent', cinemaPalette.scrimBottom]}
                  style={StyleSheet.absoluteFill}
                />
                <CinemaScrubber
                  fallbackDuration={video.duration}
                  onDragStart={cancelAutoHide}
                  onDragEnd={scheduleAutoHide}
                />
                <View style={styles.bottomControls}>
                  <View style={styles.barActions}>
                    <SpringPressable
                      label={status === 'playing' ? copy.pause : copy.play}
                      haptic
                      onPress={() => {
                        toggleVideoPlayback()
                        revealControls()
                      }}
                      style={styles.ctrlBtn}
                    >
                      {status === 'playing' ? (
                        <Pause size={20} color={cinemaPalette.ink} />
                      ) : (
                        <Play size={20} color={cinemaPalette.ink} />
                      )}
                    </SpringPressable>
                    {nextVideo ? (
                      <SpringPressable
                        label={`${copy.nextVideo} ${nextVideo.title}`}
                        haptic
                        onPress={() => handleSwitchVideo(nextVideo)}
                        style={styles.ctrlBtn}
                      >
                        <SkipForward size={19} color={cinemaPalette.ink} />
                      </SpringPressable>
                    ) : null}
                    <SpringPressable
                      label={muted ? copy.unmute : copy.mute}
                      onPress={() => {
                        toggleVideoMute()
                        revealControls()
                      }}
                      style={styles.ctrlBtn}
                    >
                      {muted ? (
                        <VolumeOff size={20} color={cinemaPalette.accent} />
                      ) : (
                        <Volume size={20} color={cinemaPalette.ink} />
                      )}
                    </SpringPressable>
                  </View>

                  <View style={styles.barActions}>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={copy.speedSheetTitle}
                      onPress={() => handleOpenMenu('speed')}
                      style={[
                        styles.chipBtn,
                        (playbackRate !== 1 || activeMenu === 'speed') && styles.chipBtnActive,
                      ]}
                    >
                      <Text
                        style={[
                          styles.chipText,
                          (playbackRate !== 1 || activeMenu === 'speed') && {
                            color: cinemaPalette.accent,
                          },
                        ]}
                        maxFontSizeMultiplier={1.25}
                      >
                        {copy.speedLabel(playbackRate)}
                      </Text>
                    </Pressable>
                    <SpringPressable
                      label={isFullscreen ? copy.exitFullscreen : copy.enterFullscreen}
                      haptic
                      onPress={handleToggleFullscreen}
                      style={isFullscreen ? styles.exitFullChip : styles.ctrlBtn}
                    >
                      <Maximize
                        size={isFullscreen ? 16 : 20}
                        color={isFullscreen ? cinemaPalette.accent : cinemaPalette.ink}
                      />
                      {isFullscreen ? (
                        <Text style={styles.exitFullText} maxFontSizeMultiplier={1.2}>
                          竖屏
                        </Text>
                      ) : null}
                    </SpringPressable>
                  </View>
                </View>
              </View>
            ) : null}
          </Animated.View>
        ) : null}

        {/* 最高层级常驻逃生返回钮：在解析/缓冲/错误态彻底脱离控条淡隐动画与手势层，任何异常下点按即秒退 */}
        {(busy || status === 'error') && !effectiveLocked ? (
          <View
            pointerEvents="box-none"
            style={[
              styles.escapeBackAnchor,
              {
                top: isFullscreen ? landscapeInsets.top : 8,
                left: isFullscreen ? landscapeInsets.left : 10,
              },
            ]}
          >
            <Icon
              icon={ChevronLeft}
              color={cinemaPalette.ink}
              label={isFullscreen ? copy.exitFullscreen : w.back}
              onPress={handleBackPress}
            />
          </View>
        ) : null}
      </Animated.View>

      {/* 子节点 2：常驻竖屏详情容器（入全屏前先淡入影院暗幕，退全屏同步恢复并柔和淡入） */}
      <Animated.View
        style={[
          {
            flex: 1,
            backgroundColor: colors.paper,
            display: isFullscreen ? 'none' : 'flex',
          },
          detailFadeStyle,
        ]}
      >
        <ScrollView
          ref={detailScrollRef}
          style={{ flex: 1 }}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{
            paddingHorizontal: 20,
            paddingTop: 18,
            paddingBottom: Math.max(portraitBottomInset + 28, 36),
            gap: 16,
            maxWidth: 740,
            width: '100%',
            alignSelf: 'center',
          }}
        >
          <View style={s.spread}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap', flex: 1 }}>
              <Badge text={video.category} />
              <Badge text={video.sourceKey === 'sample' ? copy.offlineTag : video.sourceName} />
              {streams[variantIndex]?.contentType === 'hls' ? <Badge text={copy.hlsTag} /> : null}
            </View>
            <SpringPressable
              label={isFavorited ? copy.favoriteRemove : copy.favoriteAdd}
              haptic
              onPress={handleFavoriteToggle}
              style={{
                width: 44,
                height: 44,
                borderRadius: 22,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: colors.tint,
              }}
            >
              <Heart
                size={21}
                color={isFavorited ? colors.green : colors.ink}
                active={isFavorited}
              />
            </SpringPressable>
          </View>

          <View style={{ gap: 8 }}>
            <Text style={ts.title}>{video.title}</Text>
            <Text style={ts.body}>{video.subtitle}</Text>
          </View>

          <Card style={{ padding: 14, gap: 8 }}>
            <View style={s.spread}>
              <Text style={ts.caption}>{copy.sourceInfo}</Text>
              <Text style={ts.caption}>{video.date}</Text>
            </View>
            <Text style={ts.note}>
              {video.credit} · {video.license}
            </Text>
            {allowedURL(video.canonicalUrl) ? (
              <Tap
                label={copy.openOriginal}
                onPress={() => void Linking.openURL(video.canonicalUrl)}
                style={[s.row, { minHeight: 44, gap: 6 }]}
              >
                <ExternalLink size={16} color={colors.green} />
                <Text style={[ts.note, { color: colors.green, fontWeight: '600' }]}>
                  {copy.openOriginal}
                </Text>
              </Tap>
            ) : null}
          </Card>

          {related.length > 0 ? (
            <View style={{ gap: 12, marginTop: 4 }}>
              <View style={s.spread}>
                <View style={[s.row, { gap: 7 }]}>
                  <Film size={18} color={colors.green} />
                  <Text style={ts.section}>{copy.moreVideos}</Text>
                </View>
                <Tap
                  label={autoNext ? copy.autoNextOn : copy.autoNextOff}
                  onPress={handleToggleAutoNext}
                  style={{
                    minHeight: 36,
                    paddingHorizontal: 10,
                    borderRadius: radii.pill,
                    backgroundColor: autoNext ? colors.soft : colors.tint,
                    justifyContent: 'center',
                  }}
                >
                  <Text
                    style={{
                      fontSize: 12,
                      fontWeight: '600',
                      color: autoNext ? colors.green : colors.muted,
                    }}
                  >
                    {autoNext ? copy.autoNextOn : copy.autoNextOff}
                  </Text>
                </Tap>
              </View>
              {related.map((item) => (
                <RelatedVideoRow
                  key={item.id}
                  item={item}
                  onSelect={handleSwitchVideo}
                />
              ))}
            </View>
          ) : null}
        </ScrollView>
      </Animated.View>

      {/* 倍速 / 清晰度弹出选择器：竖屏复用全站日夜自适应 BottomSheet，横屏使用沉浸暗幕 SideDrawer */}
      {activeMenu !== null ? (
        isFullscreen ? (
          <SideDrawer
            title={
              activeMenu === 'speed' ? copy.speedSheetTitle : copy.qualitySheetTitle
            }
            dismissRef={menuDismissRef}
            onDismiss={handleCloseMenu}
            insets={landscapeInsets}
            zIndex={80}
          >
            {activeMenu === 'speed' ? (
              <ScrollView
                showsVerticalScrollIndicator={false}
                contentContainerStyle={styles.menuListCol}
              >
                {VIDEO_PLAYBACK_RATES.map((rate) => {
                  const selected = playbackRate === rate
                  return (
                    <Pressable
                      key={rate}
                      accessibilityRole="button"
                      accessibilityState={{ selected }}
                      accessibilityLabel={`${rate}x`}
                      onPress={() => handleSelectSpeed(rate)}
                      style={({ pressed }) => [
                        styles.drawerRowItem,
                        selected && styles.drawerItemSelected,
                        pressed && { opacity: 0.78 },
                      ]}
                    >
                      <Text
                        style={[
                          styles.drawerItemText,
                          selected && styles.drawerItemTextSelected,
                        ]}
                      >
                        {rate === 1 ? `1.0x ${copy.speedNormal}` : `${rate}x`}
                      </Text>
                      {selected ? <View style={styles.menuActiveDot} /> : null}
                    </Pressable>
                  )
                })}
              </ScrollView>
            ) : (
              <ScrollView
                showsVerticalScrollIndicator={false}
                contentContainerStyle={styles.menuListCol}
              >
                {streams.length > 0 ? (
                  streams.map((stream, idx) => {
                    const selected = idx === variantIndex
                    return (
                      <Pressable
                        key={`${stream.label}-${stream.url}`}
                        accessibilityRole="button"
                        accessibilityState={{ selected }}
                        accessibilityLabel={stream.label}
                        onPress={() => handleSelectQuality(idx)}
                        style={({ pressed }) => [
                          styles.drawerRowItem,
                          selected && styles.drawerItemSelected,
                          pressed && { opacity: 0.78 },
                        ]}
                      >
                        <View style={{ flex: 1, gap: 2 }}>
                          <Text
                            style={[
                              styles.drawerItemText,
                              selected && styles.drawerItemTextSelected,
                            ]}
                          >
                            {stream.label}
                          </Text>
                          <Text style={styles.drawerItemSub}>
                            {stream.contentType === 'hls'
                              ? `${copy.hlsTag} · 自适应码率`
                              : 'MP4 直连 · 稳定缓冲'}
                          </Text>
                        </View>
                        {selected ? (
                          <Text style={styles.drawerCurrentTag}>
                            {copy.currentBadge}
                          </Text>
                        ) : null}
                      </Pressable>
                    )
                  })
                ) : (
                  <View style={[styles.drawerRowItem, styles.drawerItemSelected]}>
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text
                        style={[
                          styles.drawerItemText,
                          styles.drawerItemTextSelected,
                        ]}
                      >
                        {video.sourceKey === 'sample'
                          ? copy.offlineQualityLabel
                          : copy.defaultQualityLabel}
                      </Text>
                      <Text style={styles.drawerItemSub}>
                        {copy.singleQualityHint}
                      </Text>
                    </View>
                    <Text style={styles.drawerCurrentTag}>
                      {copy.currentBadge}
                    </Text>
                  </View>
                )}
              </ScrollView>
            )}
          </SideDrawer>
        ) : (
          <BottomSheet
            title={
              activeMenu === 'speed' ? copy.speedSheetTitle : copy.qualitySheetTitle
            }
            dismissRef={menuDismissRef}
            onDismiss={handleCloseMenu}
            maxHeight="62%"
            zIndex={80}
            bottomPadding={Math.max(portraitBottomInset + 14, 22)}
            contentStyle={{ paddingHorizontal: 20, paddingTop: 6 }}
          >
            {activeMenu === 'speed' ? (
              <View style={styles.menuPillGrid}>
                {VIDEO_PLAYBACK_RATES.map((rate) => {
                  const selected = playbackRate === rate
                  return (
                    <SpringPressable
                      key={rate}
                      label={`${rate}x`}
                      selected={selected}
                      onPress={() => handleSelectSpeed(rate)}
                      scaleTo={0.96}
                      style={[
                        styles.portraitPillItem,
                        {
                          backgroundColor: selected
                            ? colors.sheetOptionSelectedBg
                            : colors.sheetOptionBg,
                          borderColor: selected
                            ? colors.sheetOptionSelectedBorder
                            : colors.sheetOptionBorder,
                          borderWidth: selected ? 1.5 : StyleSheet.hairlineWidth,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.portraitOptionText,
                          { color: selected ? colors.green : colors.ink },
                        ]}
                      >
                        {rate === 1 ? `1.0x ${copy.speedNormal}` : `${rate}x`}
                      </Text>
                    </SpringPressable>
                  )
                })}
              </View>
            ) : (
              <ScrollView
                showsVerticalScrollIndicator={false}
                contentContainerStyle={[styles.menuListCol, { paddingBottom: 4 }]}
              >
                {streams.length > 0 ? (
                  streams.map((stream, idx) => {
                    const selected = idx === variantIndex
                    return (
                      <SpringPressable
                        key={`${stream.label}-${stream.url}`}
                        label={stream.label}
                        selected={selected}
                        onPress={() => handleSelectQuality(idx)}
                        scaleTo={0.985}
                        style={[
                          styles.portraitRowItem,
                          {
                            backgroundColor: selected
                              ? colors.sheetOptionSelectedBg
                              : colors.sheetOptionBg,
                            borderColor: selected
                              ? colors.sheetOptionSelectedBorder
                              : colors.sheetOptionBorder,
                            borderWidth: selected ? 1.5 : StyleSheet.hairlineWidth,
                          },
                        ]}
                      >
                        <View style={{ flex: 1, gap: 2 }}>
                          <Text
                            style={[
                              styles.portraitOptionText,
                              { color: selected ? colors.green : colors.ink },
                            ]}
                          >
                            {stream.label}
                          </Text>
                          <Text
                            style={[
                              styles.portraitOptionSub,
                              { color: colors.muted },
                            ]}
                          >
                            {stream.contentType === 'hls'
                              ? `${copy.hlsTag} · 自适应码率`
                              : 'MP4 直连 · 稳定缓冲'}
                          </Text>
                        </View>
                        {selected ? (
                          <Text
                            style={[
                              styles.portraitCurrentTag,
                              { color: colors.green },
                            ]}
                          >
                            {copy.currentBadge}
                          </Text>
                        ) : null}
                      </SpringPressable>
                    )
                  })
                ) : (
                  <View
                    style={[
                      styles.portraitRowItem,
                      {
                        backgroundColor: colors.sheetOptionSelectedBg,
                        borderColor: colors.sheetOptionSelectedBorder,
                        borderWidth: 1.5,
                      },
                    ]}
                  >
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text
                        style={[
                          styles.portraitOptionText,
                          { color: colors.green },
                        ]}
                      >
                        {video.sourceKey === 'sample'
                          ? copy.offlineQualityLabel
                          : copy.defaultQualityLabel}
                      </Text>
                      <Text
                        style={[
                          styles.portraitOptionSub,
                          { color: colors.muted },
                        ]}
                      >
                        {copy.singleQualityHint}
                      </Text>
                    </View>
                    <Text
                      style={[
                        styles.portraitCurrentTag,
                        { color: colors.green },
                      ]}
                    >
                      {copy.currentBadge}
                    </Text>
                  </View>
                )}
              </ScrollView>
            )}
          </BottomSheet>
        )
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  fullscreenStageFlow: {
    width: '100%',
    flex: 1,
    backgroundColor: cinemaPalette.backdrop,
    overflow: 'hidden',
  },
  portraitStageFlow: {
    width: '100%',
    backgroundColor: cinemaPalette.backdrop,
    overflow: 'hidden',
  },
  topBar: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingBottom: 20,
  },
  barTitle: {
    flex: 1,
    color: cinemaPalette.ink,
    fontSize: 15,
    fontWeight: '600',
  },
  barActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  bottomBar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingTop: 22,
    gap: 2,
  },
  scrubberRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  sliderWrap: {
    flex: 1,
    minHeight: 40,
    justifyContent: 'center',
  },
  trackRail: {
    width: '100%',
    height: 3.5,
    borderRadius: 2,
    backgroundColor: cinemaPalette.trackBg,
    overflow: 'hidden',
  },
  bufferTrackFill: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    backgroundColor: cinemaPalette.trackBuffered,
  },
  activeTrackFill: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    backgroundColor: cinemaPalette.accent,
  },
  thumbDot: {
    position: 'absolute',
    backgroundColor: cinemaPalette.ink,
    shadowColor: '#000',
    shadowOpacity: 0.35,
    shadowRadius: 3,
    shadowOffset: { width: 0, height: 1 },
    elevation: 2,
  },
  timeText: {
    color: cinemaPalette.muted,
    fontSize: 12,
    fontVariant: ['tabular-nums'],
    minWidth: 38,
    textAlign: 'center',
  },
  bottomControls: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  ctrlBtn: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipBtn: {
    minHeight: 36,
    minWidth: 44,
    paddingHorizontal: 10,
    borderRadius: 999,
    backgroundColor: cinemaPalette.pill,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: cinemaPalette.pillBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipBtnActive: {
    borderColor: cinemaPalette.accent,
    backgroundColor: 'rgba(255, 138, 76, 0.16)',
  },
  exitFullChip: {
    minHeight: 36,
    paddingHorizontal: 12,
    borderRadius: 999,
    backgroundColor: cinemaPalette.pill,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: cinemaPalette.pillBorder,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
  },
  exitFullText: {
    color: cinemaPalette.accent,
    fontSize: 12,
    fontWeight: '600',
  },
  chipText: {
    color: cinemaPalette.ink,
    fontSize: 12,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  holdSpeedWrap: {
    position: 'absolute',
    left: 0,
    right: 0,
    alignItems: 'center',
  },
  centerOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 20,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  endedActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  statusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 999,
    backgroundColor: cinemaPalette.pill,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: cinemaPalette.pillBorder,
  },
  statusText: {
    color: cinemaPalette.ink,
    fontSize: 13,
    fontWeight: '500',
  },
  slowBufferActions: {
    marginTop: 12,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  escapeBackAnchor: {
    position: 'absolute',
    zIndex: 100,
    elevation: 100,
  },
  errorBox: {
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderRadius: radii.card,
    backgroundColor: 'rgba(13, 17, 24, 0.88)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: cinemaPalette.pillBorder,
  },
  errorTitle: {
    color: cinemaPalette.ink,
    fontSize: 13.5,
    fontWeight: '600',
    textAlign: 'center',
  },
  errorActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  errorPrimaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 14,
    minHeight: 38,
    borderRadius: 999,
    backgroundColor: '#C84B2A',
  },
  errorSecondaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 13,
    minHeight: 38,
    borderRadius: 999,
    backgroundColor: 'rgba(255, 255, 255, 0.14)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255, 255, 255, 0.18)',
  },
  errorBtnText: {
    color: cinemaPalette.ink,
    fontSize: 13,
    fontWeight: '600',
  },
  retryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 16,
    minHeight: 44,
    borderRadius: 999,
    backgroundColor: '#AC3917',
  },
  retryText: {
    color: cinemaPalette.ink,
    fontSize: 13,
    fontWeight: '600',
  },
  replayBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 18,
    minHeight: 46,
    borderRadius: 999,
    backgroundColor: cinemaPalette.pill,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: cinemaPalette.pillBorder,
  },
  nextEndedBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 18,
    minHeight: 46,
    borderRadius: 999,
    backgroundColor: '#AC3917',
  },
  replayText: {
    color: cinemaPalette.ink,
    fontSize: 14,
    fontWeight: '600',
  },
  hudCenter: {
    position: 'absolute',
    top: '36%',
    left: 0,
    right: 0,
    alignItems: 'center',
  },
  hudPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 999,
    backgroundColor: cinemaPalette.pill,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: cinemaPalette.pillBorder,
  },
  hudTime: {
    color: cinemaPalette.ink,
    fontSize: 14,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  hudDelta: {
    color: cinemaPalette.accent,
    fontSize: 13,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  seekRippleWrap: {
    position: 'absolute',
    top: '14%',
    bottom: '14%',
    width: '34%',
    backgroundColor: 'rgba(255, 255, 255, 0.14)',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    zIndex: 25,
  },
  seekRippleLeft: {
    left: 0,
    borderTopRightRadius: 120,
    borderBottomRightRadius: 120,
  },
  seekRippleRight: {
    right: 0,
    borderTopLeftRadius: 120,
    borderBottomLeftRadius: 120,
  },
  seekRippleArrows: {
    color: cinemaPalette.accent,
    fontSize: 24,
    fontWeight: '700',
    lineHeight: 26,
  },
  seekRippleText: {
    color: cinemaPalette.ink,
    fontSize: 13,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  lockAnchor: {
    position: 'absolute',
    top: '44%',
  },
  lockBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: cinemaPalette.pill,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: cinemaPalette.pillBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  miniDurBadge: {
    position: 'absolute',
    right: 5,
    bottom: 5,
    paddingHorizontal: 5,
    paddingVertical: 2,
    borderRadius: 4,
    backgroundColor: 'rgba(9, 12, 17, 0.78)',
  },
  miniDurText: {
    color: cinemaPalette.ink,
    fontSize: 10,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  menuPillGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  portraitPillItem: {
    minHeight: 46,
    minWidth: 92,
    flexGrow: 1,
    paddingHorizontal: 14,
    borderRadius: radii.chip,
    borderCurve: 'continuous',
    alignItems: 'center',
    justifyContent: 'center',
  },
  portraitRowItem: {
    minHeight: 54,
    paddingHorizontal: 16,
    paddingVertical: 11,
    borderRadius: radii.control,
    borderCurve: 'continuous',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  portraitOptionText: {
    fontSize: 15,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  portraitOptionSub: {
    fontSize: 12,
    lineHeight: 17,
  },
  portraitCurrentTag: {
    fontSize: 12,
    fontWeight: '700',
  },
  menuListCol: {
    gap: 8,
  },
  drawerRowItem: {
    minHeight: 48,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: radii.chip,
    borderCurve: 'continuous',
    backgroundColor: 'rgba(255, 255, 255, 0.06)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255, 255, 255, 0.1)',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  drawerItemSelected: {
    backgroundColor: 'rgba(255, 138, 76, 0.16)',
    borderColor: cinemaPalette.accent,
  },
  drawerItemText: {
    color: cinemaPalette.ink,
    fontSize: 14,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  drawerItemTextSelected: {
    color: cinemaPalette.accent,
  },
  drawerItemSub: {
    color: cinemaPalette.muted,
    fontSize: 12,
  },
  drawerCurrentTag: {
    color: cinemaPalette.accent,
    fontSize: 12,
    fontWeight: '700',
  },
  menuActiveDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: cinemaPalette.accent,
  },
})
