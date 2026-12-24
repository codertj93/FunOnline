/**
 * 壁纸全屏沉浸预览页（W3 · 08–11）
 *
 * 手势与交互架构（UI 线程 60/120fps 连续画廊）：
 * - 采用绝对坐标连续轨道（pagerX = -index * stride）配合前后各 2 张预挂预解码滑片，
 *   滑动跟手 1:1、边界橡皮筋阻尼、松手继承真实手指速度弹簧落位、飞行途中随时可打断连续快滑，
 *   切页提交 React 状态时零重置闪烁、零临时解码卡顿；
 * - 全部手势通过 SharedValue 与 useMemo 一次性构建，切图期间不重建原生手势识别器；
 * - 支持双指缩放（1×–4×）、焦点双击放大/复原（1×↔2×）、缩放边界钳制及左缘 24pt 系统返回避让；
 * - 单击显隐顶/底悬浮暗色玻璃控制条，保存原图走自定义权限弹框与 Toast 回执。
 */
import { photoOrigin } from '../photoOrigin'
import { focalOffset, previewItems, shouldDismiss } from './geometry'
import { usePane } from '@/ui/Window'
import { project } from '@/ui/adaptive'
import {
  memo,
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { BackHandler, Linking, StyleSheet, Text, View, type ViewStyle } from 'react-native'
import { useLocalSearchParams } from 'expo-router'
import { StatusBar } from 'expo-status-bar'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Gesture, GestureDetector } from 'react-native-gesture-handler'
import Animated, {
  ReduceMotion,
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
  useReducedMotion,
  type AnimatedStyle,
} from 'react-native-reanimated'
import { scheduleOnRN } from 'react-native-worklets'
import { Image } from 'expo-image'
import { LinearGradient } from 'expo-linear-gradient'
import {
  ChevronLeft,
  ChevronRight,
  Close,
  Download,
  Fit,
  Maximize,
  ZoomIn,
  ZoomOut,
} from '@/ui/icons'
import { art, photos } from '@/data/catalog'
import { save } from '@/platform/save'
import { Button, Icon, c, s } from '@/ui'
import { LiquidSurface } from '@/ui/Glass'
import { tapLight } from '@/ui/haptics'
import { dialog, toast } from '@/ui/Overlay'
import { w } from '@/ui/words'
import { Gone, Like, back } from '../library/shared'

type PhotoItem = (typeof photos)[number]

/** 邻图之间的黑色画廊间距（对标系统相册分页缝隙） */
const PAGE_GAP = 16
/** 预渲染前后各 2 张滑片，保证快速连续左/右滑时下一张已完成解码上屏 */
const PREFETCH_RADIUS = 2

const ZOOM_SPRING = {
  duration: 300,
  dampingRatio: 0.92,
  reduceMotion: ReduceMotion.System,
}

const PAGE_SPRING = {
  duration: 320,
  dampingRatio: 0.96,
  overshootClamping: true,
  reduceMotion: ReduceMotion.System,
}

/** 单张画廊滑片：始终保持同一 Animated.View + Image 结构，切换激活态时不卸载图片视图，消除切页闪烁 */
const PreviewSlide = memo(function PreviewSlide({
  photo,
  left,
  width,
  height,
  fit,
  isActive,
  zoomStyle,
}: {
  photo: PhotoItem
  left: number
  width: number
  height: number
  fit: boolean
  isActive: boolean
  zoomStyle: AnimatedStyle<ViewStyle>
}) {
  return (
    <View
      style={{
        position: 'absolute',
        left,
        top: 0,
        width,
        height,
        overflow: 'hidden',
      }}
    >
      <Animated.View
        style={[StyleSheet.absoluteFill, isActive ? zoomStyle : undefined]}
      >
        <Image
          source={art[photo.pic]}
          cachePolicy="memory-disk"
          priority={isActive ? 'high' : 'normal'}
          transition={0}
          accessible={isActive}
          accessibilityLabel={isActive ? photo.title : undefined}
          contentFit={fit ? 'contain' : 'cover'}
          style={StyleSheet.absoluteFill}
        />
      </Animated.View>
    </View>
  )
})

/** 路由目标变化时重建手势状态，避免沿用上次的页码、缩放和来源坐标。 */
export default function Preview() {
  const { id, ids } = useLocalSearchParams()
  const list = useMemo(() => previewItems(photos, id, ids), [id, ids])
  if (typeof id !== 'string' || !list.length) return <Gone />
  return <GalleryViewer key={JSON.stringify([id, list.map(photo => photo.id)])} id={id} list={list} />
}

/** 已核验的图片集合在预览期间保持顺序，切换当前项不重建手势识别器。 */
function GalleryViewer({ id, list }: { id: string; list: PhotoItem[] }) {
  const initialIndex = list.findIndex(photo => photo.id === id)
  const [index, setIndex] = useState(initialIndex)
  const reduced = useReducedMotion()
  const [origin] = useState(() => photoOrigin(id))
  const [shown, setShown] = useState(true)
  // 默认按原图比例完整展示（contain），点按顶栏按钮可切换铺满屏幕（cover）
  const [fit, setFit] = useState(true)
  const [busy, setBusy] = useState(false)
  const [zoomed, setZoomed] = useState(false)
  const { width, height, frame, split, fontScale } = usePane(true)
  const insets = useSafeAreaInsets()
  const saving = useRef(false)
  const item = list[index]
  const stride = width + PAGE_GAP
  const closeProgress = useSharedValue(reduced ? 0 : 1)
  const dragY = useSharedValue(0)
  const closing = useSharedValue(false)
  const busySV = useSharedValue(busy)
  const [leaving, setLeaving] = useState(false)
  const [ready, setReady] = useState(reduced)

  // 全屏页单独驱动背景与图片，玻璃按钮的祖先不参与透明度动画。
  useLayoutEffect(() => {
    closeProgress.set(withTiming(0, { duration: 265 }, finished => {
      if (finished) scheduleOnRN(setReady, true)
    }))
  }, [closeProgress])

  // 换页或旋转后原图位置已失效，退回居中缩放，避免误指向另一张缩略图。
  const [initialSize] = useState({ width, height })
  const source = index === initialIndex && !split && !zoomed &&
    width === initialSize.width && height === initialSize.height ? origin : undefined
  const dismiss = useCallback(() => {
    if (busySV.get() || closing.get()) return
    closing.set(true)
    setLeaving(true)
    // 翻页后没有可用的返回缩略图，下拉退出时顺势滑出，避免先向上回弹。
    const distance = dragY.get()
    dragY.set(withTiming(distance > 0 && !source ? distance + height * 0.24 : 0, { duration: 205 }))
    closeProgress.set(withTiming(1, { duration: 205 }, finished => {
      if (finished) scheduleOnRN(back)
    }))
  }, [closeProgress, dragY, busySV, closing, height, source])

  useLayoutEffect(() => {
    const listener = BackHandler.addEventListener('hardwareBackPress', () => {
      dismiss()
      return true
    })
    return () => listener.remove()
  }, [dismiss])

  const backdrop = useAnimatedStyle(() => ({
    opacity: (1 - closeProgress.get()) * Math.max(0.2, 1 - dragY.get() / (height * 0.46)),
  }))
  const transition = useAnimatedStyle(() => {
    const progress = closeProgress.get()
    const drag = dragY.get()
    const start = source ? Math.min(1, source.width / width, source.height / height) : 0.84
    return {
      opacity: 1 - progress ** 4,
      transform: [
        { translateX: source ? progress * (source.x + source.width / 2 - width / 2) : 0 },
        { translateY: drag + (source ? progress * (source.y + source.height / 2 - height / 2) : 0) },
        { scale: reduced ? 1 : (1 - progress * (1 - start)) * Math.max(0.62, 1 - drag / height) },
      ],
    }
  })
  const topSlide = useAnimatedStyle(() => ({ transform: [{ translateY: -dragY.get() * 2 }] }))
  const bottomSlide = useAnimatedStyle(() => ({ transform: [{ translateY: dragY.get() * 2 }] }))

  // 所有手势运行期状态均存放在 SharedValue，避免切页时重建原生手势识别器
  const widthSV = useSharedValue(width)
  const heightSV = useSharedValue(height)
  const strideSV = useSharedValue(stride)
  const countSV = useSharedValue(list.length)
  const activeIndexSV = useSharedValue(initialIndex)
  const pagerX = useSharedValue(-initialIndex * stride)

  const scale = useSharedValue(1)
  const savedScale = useSharedValue(1)
  const tx = useSharedValue(0)
  const ty = useSharedValue(0)
  const savedTx = useSharedValue(0)
  const savedTy = useSharedValue(0)

  const focalX = useSharedValue(0)
  const focalY = useSharedValue(0)
  const panMode = useSharedValue(0) // 0=未锁定, 1=横向分页, 2=缩放平移, 3=下拉退出
  const panStartPagerX = useSharedValue(0)
  const panStartPage = useSharedValue(initialIndex)

  // 同步容器尺寸、列表长度与保存态到 UI 线程；视口变化时同步校准轨道与缩放视点
  const viewport = useRef({ width, height })
  useLayoutEffect(() => {
    widthSV.set(width)
    heightSV.set(height)
    strideSV.set(width + PAGE_GAP)
    countSV.set(list.length)
    busySV.set(busy)
  }, [width, height, list.length, busy, widthSV, heightSV, strideSV, countSV, busySV])

  useLayoutEffect(() => {
    const old = viewport.current
    if (old.width === width && old.height === height) return
    viewport.current = { width, height }
    const nextStride = width + PAGE_GAP
    cancelAnimation(pagerX)
    pagerX.set(-activeIndexSV.get() * nextStride)
    const zoom = Math.max(1, Math.min(4, savedScale.get()))
    const x = project(tx.get(), old.width, width, zoom)
    const y = project(ty.get(), old.height, height, zoom)
    scale.set(zoom)
    tx.set(x)
    ty.set(y)
    savedTx.set(x)
    savedTy.set(y)
  }, [
    width,
    height,
    pagerX,
    activeIndexSV,
    tx,
    ty,
    scale,
    savedTx,
    savedTy,
    savedScale,
  ])

  /** 重置缩放和平移，换图或切换适配模式时调用避免残留位移 */
  const resetTransform = useCallback(
    (animate = false) => {
      if (animate) {
        scale.set(withSpring(1, ZOOM_SPRING))
        tx.set(withSpring(0, ZOOM_SPRING))
        ty.set(withSpring(0, ZOOM_SPRING))
      } else {
        cancelAnimation(scale)
        cancelAnimation(tx)
        cancelAnimation(ty)
        scale.set(1)
        tx.set(0)
        ty.set(0)
      }
      savedScale.set(1)
      savedTx.set(0)
      savedTy.set(0)
      setZoomed(false)
    },
    [scale, tx, ty, savedScale, savedTx, savedTy],
  )

  /** 手势提交翻页后仅同步索引与单次轻触感，不重置 pagerX（零帧闪烁） */
  const commitSwipe = useCallback(
    (nextIndex: number) => {
      tapLight()
      setZoomed(false)
      setIndex(nextIndex)
    },
    [],
  )

  /** 按钮切图（上一张/下一张）：同样走 UI 线程弹簧平滑滑入 */
  const change = useCallback(
    (nextIndex: number) => {
      if (busy || nextIndex < 0 || nextIndex >= list.length) return
      if (nextIndex === activeIndexSV.get()) return
      tapLight()
      resetTransform(false)
      activeIndexSV.set(nextIndex)
      pagerX.set(withSpring(-nextIndex * strideSV.get(), PAGE_SPRING))
      setIndex(nextIndex)
    },
    [busy, list.length, activeIndexSV, pagerX, strideSV, resetTransform],
  )

  const toggleZoom = useCallback(() => {
    tapLight()
    const next = !zoomed
    scale.set(withSpring(next ? 2 : 1, ZOOM_SPRING))
    tx.set(withSpring(0, ZOOM_SPRING))
    ty.set(withSpring(0, ZOOM_SPRING))
    savedScale.set(next ? 2 : 1)
    savedTx.set(0)
    savedTy.set(0)
    setZoomed(next)
  }, [zoomed, scale, tx, ty, savedScale, savedTx, savedTy])

  const toggleChrome = useCallback(() => {
    setShown((v) => !v)
  }, [])

  const notifyZoomed = useCallback((next: boolean) => {
    tapLight()
    setZoomed(next)
  }, [])

  /** 一次性构建稳定手势图，切图期间不销毁/重建原生识别器 */
  const gesture = useMemo(() => {
    const pinch = Gesture.Pinch()
      .onStart((e) => {
        'worklet'
        focalX.set(e.focalX)
        focalY.set(e.focalY)
        savedTx.set(tx.get())
        savedTy.set(ty.get())
        savedScale.set(scale.get())
      })
      .onUpdate((e) => {
        'worklet'
        const wNow = widthSV.get()
        const hNow = heightSV.get()
        const next = Math.max(1, Math.min(4, savedScale.get() * e.scale))
        scale.set(next)
        const ratio = next / savedScale.get()
        tx.set(focalOffset(wNow, focalX.get(), savedTx.get(), e.focalX, ratio, next))
        ty.set(focalOffset(hNow, focalY.get(), savedTy.get(), e.focalY, ratio, next))
      })
      .onEnd(() => {
        'worklet'
        const current = scale.get()
        if (current < 1.05) {
          scale.set(withSpring(1, ZOOM_SPRING))
          tx.set(withSpring(0, ZOOM_SPRING))
          ty.set(withSpring(0, ZOOM_SPRING))
          savedScale.set(1)
          savedTx.set(0)
          savedTy.set(0)
          scheduleOnRN(setZoomed, false)
        } else {
          savedScale.set(current)
          savedTx.set(tx.get())
          savedTy.set(ty.get())
          scheduleOnRN(setZoomed, true)
        }
      })

    // 在手指落下时排除左缘 24pt 保留系统侧滑返回；1× 时 1:1 驱动连续分页轨道且支持中途打断
    const pan = Gesture.Pan()
      .hitSlop({ left: -24 })
      .maxPointers(1)
      .minDistance(6)
      .onStart(() => {
        'worklet'
        if (scale.get() > 1.02) {
          panMode.set(2)
          savedTx.set(tx.get())
          savedTy.set(ty.get())
          return
        }
        cancelAnimation(pagerX)
        const sNow = strideSV.get()
        const count = countSV.get()
        const curX = pagerX.get()
        const nearest =
          sNow > 0
            ? Math.max(0, Math.min(count - 1, Math.round(-curX / sNow)))
            : 0
        panStartPagerX.set(curX)
        panStartPage.set(nearest)
        panMode.set(0)
      })
      .onUpdate((e) => {
        'worklet'
        const mode = panMode.get()
        if (mode === 2 || scale.get() > 1.02) {
          panMode.set(2)
          const sNow = scale.get()
          const maxX = (widthSV.get() * (sNow - 1)) / 2
          const maxY = (heightSV.get() * (sNow - 1)) / 2
          tx.set(Math.max(-maxX, Math.min(maxX, savedTx.get() + e.translationX)))
          ty.set(Math.max(-maxY, Math.min(maxY, savedTy.get() + e.translationY)))
          return
        }
        if (mode === 3) {
          if (!busySV.get()) dragY.set(Math.max(0, e.translationY))
          return
        }
        if (mode === 0) {
          const ax = Math.abs(e.translationX)
          const ay = Math.abs(e.translationY)
          if (ax < 6 && ay < 6) return
          if (ay > ax * 1.35) {
            panMode.set(3)
            pagerX.set(-activeIndexSV.get() * strideSV.get())
            return
          }
          panMode.set(1)
        }

        const sNow = strideSV.get()
        const count = countSV.get()
        if (busySV.get()) {
          pagerX.set(-activeIndexSV.get() * sNow + e.translationX * 0.16)
          return
        }
        const minX = -Math.max(0, count - 1) * sNow
        const raw = panStartPagerX.get() + e.translationX
        // 首尾越界采用顺滑橡皮筋阻尼，非越界严格 1:1 贴手跟随
        if (raw > 0) {
          pagerX.set(raw * 0.28)
        } else if (raw < minX) {
          pagerX.set(minX + (raw - minX) * 0.28)
        } else {
          pagerX.set(raw)
        }
      })
      .onEnd((e, success) => {
        'worklet'
        const mode = panMode.get()
        panMode.set(0)
        if (mode === 3) {
          if (success && !busySV.get() && shouldDismiss(dragY.get(), e.velocityY, heightSV.get())) {
            scheduleOnRN(dismiss)
          } else {
            dragY.set(withSpring(0, ZOOM_SPRING))
          }
          return
        }
        if (mode === 2 || scale.get() > 1.02) {
          if (!success) {
            tx.set(savedTx.get())
            ty.set(savedTy.get())
          } else {
            savedTx.set(tx.get())
            savedTy.set(ty.get())
          }
          return
        }

        const sNow = strideSV.get()
        const wNow = widthSV.get()
        const count = countSV.get()
        const base = panStartPage.get()
        let target = base

        if (success && mode === 1 && !busySV.get() && count > 1) {
          const delta = pagerX.get() - -base * sNow
          const currentActive = activeIndexSV.get()
          const flickNext = e.translationX < -12 && e.velocityX < -380
          const flickPrev = e.translationX > 12 && e.velocityX > 380
          if (flickNext) {
            target = Math.min(count - 1, Math.max(base, currentActive) + 1)
          } else if (flickPrev) {
            target = Math.max(0, Math.min(base, currentActive) - 1)
          } else if (delta < -wNow * 0.22 && base + 1 < count) {
            target = base + 1
          } else if (delta > wNow * 0.22 && base - 1 >= 0) {
            target = base - 1
          }
        } else if (busySV.get()) {
          target = activeIndexSV.get()
        }

        pagerX.set(
          withSpring(-target * sNow, {
            ...PAGE_SPRING,
            velocity: e.velocityX,
          }),
        )

        if (target !== activeIndexSV.get()) {
          activeIndexSV.set(target)
          scale.set(1)
          savedScale.set(1)
          tx.set(0)
          ty.set(0)
          savedTx.set(0)
          savedTy.set(0)
          scheduleOnRN(commitSwipe, target)
        }
      })

    // 双击在 UI 线程直接向落点焦点平滑放大至 2×，或复原 1×（限制位移，杜绝快滑误触）
    const doubleTap = Gesture.Tap()
      .numberOfTaps(2)
      .maxDistance(20)
      .maxDuration(240)
      .onEnd((e, success) => {
        'worklet'
        if (!success) return
        if (scale.get() > 1.05) {
          scale.set(withSpring(1, ZOOM_SPRING))
          tx.set(withSpring(0, ZOOM_SPRING))
          ty.set(withSpring(0, ZOOM_SPRING))
          savedScale.set(1)
          savedTx.set(0)
          savedTy.set(0)
          scheduleOnRN(notifyZoomed, false)
        } else {
          const nextScale = 2
          const wNow = widthSV.get()
          const hNow = heightSV.get()
          const maxX = (wNow * (nextScale - 1)) / 2
          const maxY = (hNow * (nextScale - 1)) / 2
          const targetX = Math.max(-maxX, Math.min(maxX, (wNow / 2 - e.x) * (nextScale - 1)))
          const targetY = Math.max(-maxY, Math.min(maxY, (hNow / 2 - e.y) * (nextScale - 1)))
          scale.set(withSpring(nextScale, ZOOM_SPRING))
          tx.set(withSpring(targetX, ZOOM_SPRING))
          ty.set(withSpring(targetY, ZOOM_SPRING))
          savedScale.set(nextScale)
          savedTx.set(targetX)
          savedTy.set(targetY)
          scheduleOnRN(notifyZoomed, true)
        }
      })

    const singleTap = Gesture.Tap()
      .numberOfTaps(1)
      .maxDistance(10)
      .onEnd((_, success) => {
        'worklet'
        if (!success) return
        scheduleOnRN(toggleChrome)
      })

    return Gesture.Simultaneous(
      Gesture.Race(pinch, pan),
      Gesture.Exclusive(doubleTap, singleTap),
    )
  }, [
    widthSV,
    heightSV,
    strideSV,
    countSV,
    busySV,
    activeIndexSV,
    pagerX,
    scale,
    savedScale,
    tx,
    ty,
    savedTx,
    savedTy,
    panMode,
    panStartPagerX,
    panStartPage,
    focalX,
    focalY,
    dismiss,
    dragY,
    commitSwipe,
    notifyZoomed,
    toggleChrome,
  ])

  const trackStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: pagerX.get() }],
  }))

  const activeZoomStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: tx.get() },
      { translateY: ty.get() },
      { scale: scale.get() },
    ],
  }))


  // 仅挂载当前页前后 PREFETCH_RADIUS 张滑片，兼顾 120fps 顺滑翻页与低内存占用
  const windowStart = Math.max(0, index - PREFETCH_RADIUS)
  const windowEnd = Math.min(list.length - 1, index + PREFETCH_RADIUS)
  const visibleIndices: number[] = []
  for (let i = windowStart; i <= windowEnd; i++) visibleIndices.push(i)

  /** 保存原图到系统相册：以系统写入回执为准，权限被拒时弹出自定义底部引导层 */
  async function store() {
    if (saving.current || closing.get()) return
    busySV.set(true)
    saving.current = true
    setBusy(true)
    const result = await save(art[item.pic], item.save)
    saving.current = false
    setBusy(false)
    if (result === 'denied') {
      const goSettings = await dialog.confirm({
        title: w.denied,
        message: w.deniedMessage,
        confirmLabel: w.settings,
        cancelLabel: w.cancel,
      })
      if (goSettings) void Linking.openSettings()
      return
    }
    toast.show({
      title: w[result],
      tone:
        result === 'saved'
          ? 'success'
          : result === 'saveError'
            ? 'error'
            : 'info',
    })
  }

  return (
    <View style={{ flex: 1, overflow: 'hidden' }} accessibilityViewIsModal onAccessibilityEscape={dismiss}>
      <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: '#050605' }, backdrop]} />
      <StatusBar style="light" hidden={!shown} />
      {split ? (
        <Image
          source={art[item.pic]}
          cachePolicy="memory-disk"
          transition={0}
          accessible={false}
          contentFit="contain"
          style={
            split.axis === 'vertical'
              ? {
                  position: 'absolute',
                  left: 0,
                  width: split.before,
                  height: '100%',
                }
              : {
                  position: 'absolute',
                  top: 0,
                  height: split.before,
                  width: '100%',
                }
          }
        />
      ) : null}
      <View style={[frame, { flex: 1, overflow: 'hidden' }]}>
        {/* 裁切随视口一起缩放，不能只依赖外层屏幕边界，否则预挂的邻图会从两侧露出。 */}
        <GestureDetector gesture={gesture}>
          <Animated.View collapsable={false} style={[StyleSheet.absoluteFill, { overflow: 'hidden' }, transition]}>
            <Animated.View style={[StyleSheet.absoluteFill, trackStyle]}>
              {visibleIndices.map((slideIndex) => {
                const photo = list[slideIndex]
                return (
                  <PreviewSlide
                    key={photo.id}
                    photo={photo}
                    left={slideIndex * stride}
                    width={width}
                    height={height}
                    fit={fit}
                    isActive={slideIndex === index}
                    zoomStyle={activeZoomStyle}
                  />
                )
              })}
            </Animated.View>
          </Animated.View>
        </GestureDetector>
        {shown && ready && !leaving && (
          <View
            pointerEvents="box-none"
            style={[
              StyleSheet.absoluteFill,
              { zIndex: 10, elevation: 10, justifyContent: 'space-between' },
            ]}
          >
            <Animated.View pointerEvents="box-none" style={topSlide}>
            <LinearGradient
              colors={['rgba(8, 22, 17, 0.84)', 'transparent']}
              style={[
                s.spread,
                {
                  paddingTop: insets.top + 8,
                  paddingHorizontal: Math.max(8, insets.left, insets.right),
                  paddingBottom: height < 480 ? 0 : 28,
                },
              ]}
            >
              <View style={{ flex: 1, alignItems: 'flex-start' }}>
              <Icon
                icon={Close}
                surface
                dark
                label={w.back}
                color={c.white}
                disabled={busy}
                onPress={dismiss}
              />
              </View>
              <LiquidSurface
                dark
                glassStyle="regular"
                style={{
                  paddingHorizontal: width < 360 ? 8 : 14,
                  paddingVertical: 6,
                  borderRadius: 999,
                }}
              >
                <Text numberOfLines={1} maxFontSizeMultiplier={1.4} style={[s.note, { color: c.white, fontWeight: '600', fontVariant: ['tabular-nums'] }]}>
                  {index + 1} / {list.length}
                </Text>
              </LiquidSurface>
              <View style={[s.row, { flex: 1, justifyContent: 'flex-end', gap: width < 360 || fontScale > 1.3 ? 0 : 4 }]}>
                <Icon
                  icon={zoomed ? ZoomOut : ZoomIn}
                  surface
                  dark
                  label={zoomed ? w.reduceZoom : w.zoom}
                  color={c.white}
                  onPress={toggleZoom}
                />
                <Icon
                  icon={fit ? Maximize : Fit}
                  surface
                  dark
                  label={fit ? w.fill : w.fit}
                  color={c.white}
                  onPress={() => {
                    setFit((v) => !v)
                    resetTransform(false)
                  }}
                />
              </View>
            </LinearGradient>
            </Animated.View>
            <Animated.View pointerEvents="box-none" style={bottomSlide}>
            <LinearGradient
              colors={['transparent', 'rgba(8, 22, 17, 0.94)']}
              style={{
                paddingLeft: 18 + insets.left,
                paddingRight: 18 + insets.right,
                paddingTop: height < 480 ? 4 : 48,
                paddingBottom: insets.bottom + 18,
                gap: 14,
              }}
            >
              <View style={s.spread}>
                <Icon
                  icon={ChevronLeft}
                  color={c.white}
                  surface
                  dark
                  disabled={busy || !index}
                  label={w.prevPhoto}
                  onPress={() => change(index - 1)}
                />
                <View style={{ flex: 1, alignItems: 'center', gap: 2 }}>
                  <Text
                    numberOfLines={1}
                    style={[s.title, { color: c.white, textAlign: 'center' }]}
                  >
                    {item.title}
                  </Text>
                  <Text
                    numberOfLines={1}
                    style={[s.caption, { color: 'rgba(255,255,255,0.72)' }]}
                  >
                    {item.tags.slice(0, 3).join(' · ')}
                  </Text>
                </View>
                <Icon
                  icon={ChevronRight}
                  color={c.white}
                  surface
                  dark
                  disabled={busy || index === list.length - 1}
                  label={w.nextPhoto}
                  onPress={() => change(index + 1)}
                />
              </View>
              <View style={[s.row, { gap: 12 }]}>
                <Like key={item.id} kind="photos" id={item.id} dark />
                <View style={{ flex: 1 }}>
                  <Button
                    icon={Download}
                    loading={busy}
                    label={busy ? w.saving : w.save}
                    disabled={busy}
                    onPress={() => void store()}
                  />
                </View>
              </View>
            </LinearGradient>
            </Animated.View>
          </View>
        )}
      </View>
    </View>
  )
}
