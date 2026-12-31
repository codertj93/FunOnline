/**
 * W3 · 全屏壁纸预览（src/features/wallpapers/Preview.tsx）
 *
 * 交互与可靠性约束：
 * 1. 连续轨道由 UI 线程手势驱动，胶片与返回锚点只读取提交后的页码；
 * 2. 内部打开长收藏通过 photoOriginList(token) 恢复完整序列，支持 51–100+ 连续双向翻页（E13）；
 * 3. 下载保存绝不锁死关闭、系统返回、下拉退出或切图：任何离开/切图或点按顶栏取消钮均立即通过 AbortController 取消下载（E07）；
 * 4. 单图预览自动隐藏左右翻页灰钮，多图强化亮图底部对比度（PV08 / PV13）。
 */
import { recordVisit } from '@/data/visits'
import { Filmstrip } from './Filmstrip'
import { notePhotoPage, photoOrigin, photoOriginList } from '../photoOrigin'
import { focalOffset, panLimit, previewDragAxis, previewItems, shouldDismiss } from './geometry'
import { usePane } from '@/ui/Window'
import { project } from '@/ui/adaptive'
import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { BackHandler, Image as NativeImage, Linking, StyleSheet, Text, View, type ViewStyle } from 'react-native'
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
  Check,
  ChevronLeft,
  ChevronRight,
  Close,
  Download,
  Fit,
  Maximize,
  ZoomIn,
  ZoomOut,
} from '@/ui/icons'
import {
  photoDownloadSource,
  photoSource,
  useLivePhotos,
} from '@/data/live'
import type { CatalogPhoto } from '@/data/liveSources'
import { save, type SaveResult } from '@/platform/save'
import { Tap, Icon, c, radii, s } from '@/ui'
import { LiquidSurface } from '@/ui/Glass'
import { EditorialLoader, SpringPressable } from '@/ui/Motion'
import { tapLight } from '@/ui/haptics'
import { dialog, toast } from '@/ui/Overlay'
import { w } from '@/ui/words'
import { Gone, Like, back } from '../library/shared'

type PhotoItem = CatalogPhoto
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
  duration: 260,
  dampingRatio: 0.96,
  overshootClamping: true,
  reduceMotion: ReduceMotion.System,
}

/**
 * 纯图片节点（隔离激活态与缩放样式变化）：
 * 使用原始字符串 URI（或静态资源编号）与恒定高优先级，避免 isActive 切换时
 * 生成新的 { uri } 对象或变更 priority 导致 expo-image 重新解码/短暂黑屏。
 */
const SlideImage = memo(function SlideImage({
  source,
  fit,
  title,
}: {
  source: number | string
  fit: boolean
  title: string
}) {
  const isLocal = typeof source === 'number'
  return (
    <Image
      source={source}
      cachePolicy={isLocal ? 'memory' : 'memory-disk'}
      priority="high"
      transition={0}
      autoplay={false}
      accessibilityLabel={title}
      contentFit={fit ? 'contain' : 'cover'}
      style={StyleSheet.absoluteFill}
    />
  )
})

/**
 * 单张画廊滑片（零重型状态包装）：
 * 激活态变化仅挂载/解除缩放样式，内层 SlideImage 保持引用与解码帧稳定，
 * 保证 iOS / Android 横向跟手翻页全程 120fps 零闪黑、零卡顿。
 */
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
  const raw = photoSource(photo)
  const source = typeof raw === 'number' ? raw : raw.uri
  return (
    <View
      style={{
        position: 'absolute',
        left,
        top: 0,
        width,
        height,
        overflow: 'hidden',
        backgroundColor: '#050605',
      }}
    >
      <Animated.View
        style={[StyleSheet.absoluteFill, isActive ? zoomStyle : undefined]}
      >
        <SlideImage source={source} fit={fit} title={photo.title} />
      </Animated.View>
    </View>
  )
})

/** 路由目标变化时重建手势状态，避免沿用上次的页码、缩放和来源坐标。 */
export default function Preview() {
  const { id, ids, token } = useLocalSearchParams()
  const allPhotos = useLivePhotos(true)
  const internalIds = photoOriginList(token)
  const list = useMemo(
    () => previewItems(allPhotos, id, ids, internalIds),
    [allPhotos, id, ids, internalIds],
  )
  if (typeof id !== 'string' || !list.length) return <Gone />
  return <GalleryViewer key={JSON.stringify([token, id, list.map(photo => photo.id)])} token={token} id={id} list={list} />
}

/** 已核验的图片集合在预览期间保持顺序，切换当前项不重建手势识别器。 */
function GalleryViewer({ id, token, list }: { id: string; token: unknown; list: PhotoItem[] }) {
  const initialIndex = list.findIndex(photo => photo.id === id)
  const [index, setIndex] = useState(initialIndex)
  const reduced = useReducedMotion()
  const [origin] = useState(() => photoOrigin(id, token))
  const [shown, setShown] = useState(true)
  // 默认按原图比例完整展示（contain），点按底栏标题可切换铺满屏幕（cover）
  const [fit, setFit] = useState(true)
  const [busy, setBusy] = useState(false)
  const [savedPhotoId, setSavedPhotoId] = useState<string | null>(null)
  const savedTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const [zoomed, setZoomed] = useState(false)
  const chromeProgress = useSharedValue(1)

  useEffect(() => {
    chromeProgress.set(
      withTiming(shown ? 1 : 0, {
        duration: 200,
      }),
    )
  }, [shown, chromeProgress])

  useEffect(() => {
    return () => {
      if (savedTimerRef.current !== undefined) {
        clearTimeout(savedTimerRef.current)
      }
    }
  }, [])
  const { width, height, frame, split } = usePane(true)
  const insets = useSafeAreaInsets()
  const saveTaskRef = useRef<AbortController | null>(null)
  const item = list[index]
  // 锚点立即记录，SQLite 足迹写入防抖延后 260ms 离开手势动画期，彻底消除连续横滑时同步磁盘 I/O 卡顿
  useEffect(() => {
    notePhotoPage(token, item.id)
    const timer = setTimeout(() => {
      recordVisit('photo', item.id, item)
    }, 260)
    return () => clearTimeout(timer)
  }, [item, token])

  // 后台预解码前后各 2 张原图进内存缓存，手指滑动前邻图已解码就绪
  useEffect(() => {
    const uris: string[] = []
    for (let offset = -PREFETCH_RADIUS; offset <= PREFETCH_RADIUS; offset++) {
      if (offset === 0) continue
      const neighbor = list[index + offset]
      if (!neighbor) continue
      const src = photoSource(neighbor)
      if (typeof src !== 'number' && src.uri) uris.push(src.uri)
    }
    if (uris.length > 0) {
      void Image.prefetch(uris, 'memory-disk').catch(() => {})
    }
  }, [index, list])
  const ratio = useMemo(() => {
    const src = photoSource(item)
    if (typeof src === 'number') {
      const asset = NativeImage.resolveAssetSource(src)
      return asset?.height && asset.width ? asset.width / asset.height : 1
    }
    return item.id.startsWith('live_bing_') ? 16 / 9 : 3 / 4
  }, [item])
  const imageWidth = useSharedValue(width)
  const imageHeight = useSharedValue(height)
  useLayoutEffect(() => {
    imageWidth.set(fit ? Math.min(width, height * ratio) : width)
    imageHeight.set(fit ? Math.min(height, width / ratio) : height)
  }, [fit, width, height, ratio, imageWidth, imageHeight])
  const stride = width + PAGE_GAP
  const closeProgress = useSharedValue(reduced ? 0 : 1)
  const dragY = useSharedValue(0)
  const closing = useSharedValue(false)
  const [leaving, setLeaving] = useState(false)
  const [ready, setReady] = useState(reduced)
  // 下载可中止，已提交相册的写入只能等系统回执。换图时仅解除旧任务与当前按钮的关联。
  // 布局清理先于下一张图可交互，避免延迟到普通 effect 才中止下载。
  useLayoutEffect(() => {
    return () => {
      const task = saveTaskRef.current
      saveTaskRef.current = null
      task?.abort()
    }
  }, [index, leaving])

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
    if (closing.get()) return
    closing.set(true)
    setLeaving(true)
    // 翻页后没有可用的返回缩略图，下拉退出时顺势滑出，避免先向上回弹。
    const distance = dragY.get()
    dragY.set(withTiming(distance > 0 && !source ? distance + height * 0.24 : 0, { duration: 205 }))
    closeProgress.set(withTiming(1, { duration: 205 }, finished => {
      if (finished) scheduleOnRN(back)
    }))
  }, [closeProgress, dragY, closing, height, source])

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
  const topSlide = useAnimatedStyle(() => ({
    transform: [
      { translateY: -dragY.get() * 2 - (1 - chromeProgress.get()) * 110 },
    ],
  }))
  const bottomSlide = useAnimatedStyle(() => ({
    transform: [
      { translateY: dragY.get() * 2 + (1 - chromeProgress.get()) * 180 },
    ],
  }))

  // 所有手势运行期状态均存放在 SharedValue，避免切页时重建原生手势识别器
  const widthSV = useSharedValue(width)
  const heightSV = useSharedValue(height)
  const strideSV = useSharedValue(stride)
  const countSV = useSharedValue(list.length)
  const activeIndexSV = useSharedValue(initialIndex)
  const committedIndexSV = useSharedValue(initialIndex)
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
  const panAxisOffsetX = useSharedValue(0)
  const panStartPage = useSharedValue(initialIndex)

  // 同步容器尺寸和列表长度到 UI 线程；视口变化时同步校准轨道与缩放视点
  const viewport = useRef({ width, height })
  useLayoutEffect(() => {
    widthSV.set(width)
    heightSV.set(height)
    strideSV.set(width + PAGE_GAP)
    countSV.set(list.length)
  }, [width, height, list.length, widthSV, heightSV, strideSV, countSV])

  useLayoutEffect(() => {
    const old = viewport.current
    if (old.width === width && old.height === height) return
    viewport.current = { width, height }
    const nextStride = width + PAGE_GAP
    cancelAnimation(pagerX)
    pagerX.set(-activeIndexSV.get() * nextStride)
    const zoom = Math.max(1, Math.min(4, savedScale.get()))
    const maxX = panLimit(width, imageWidth.get(), zoom)
    const maxY = panLimit(height, imageHeight.get(), zoom)
    const x = Math.max(-maxX, Math.min(maxX, project(tx.get(), old.width, width, zoom)))
    const y = Math.max(-maxY, Math.min(maxY, project(ty.get(), old.height, height, zoom)))
    scale.set(zoom)
    tx.set(x)
    ty.set(y)
    savedTx.set(x)
    savedTy.set(y)
  }, [
    width,
    height,
    pagerX,
    imageWidth,
    imageHeight,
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

  /** 手势提交翻页后同步索引与单次轻触感（在弹簧落位后触发，避免动画中段抢占主线程；切图前取消旧图下载 · E07） */
  const commitSwipe = useCallback(
    (nextIndex: number) => {
      committedIndexSV.set(nextIndex)
      setBusy(false)
      tapLight()
      setZoomed(false)
      setIndex(nextIndex)
    },
    [committedIndexSV],
  )

  /** 按钮切图（上一张/下一张）：下载中切图同样允许，先取消旧下载再平滑滑入（E07） */
  const change = useCallback(
    (nextIndex: number) => {
      if (nextIndex < 0 || nextIndex >= list.length) return
      if (nextIndex === activeIndexSV.get()) return
      setBusy(false)
      tapLight()
      resetTransform(false)
      // 跨页点击直接定位；远处滑片未挂载，沿整条轨道播放动画会穿过空帧。
      const adjacent = Math.abs(nextIndex - activeIndexSV.get()) === 1
      activeIndexSV.set(nextIndex)
      committedIndexSV.set(nextIndex)
      const target = -nextIndex * strideSV.get()
      pagerX.set(adjacent ? withSpring(target, PAGE_SPRING) : target)
      setIndex(nextIndex)
    },
    [list.length, activeIndexSV, committedIndexSV, pagerX, strideSV, resetTransform],
  )

  const toggleZoom = useCallback(() => {
    tapLight()
    const next = !zoomed
    scale.set(withSpring(next ? 2.5 : 1, ZOOM_SPRING))
    tx.set(withSpring(0, ZOOM_SPRING))
    ty.set(withSpring(0, ZOOM_SPRING))
    savedScale.set(next ? 2.5 : 1)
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
        tx.set(focalOffset(wNow, focalX.get(), savedTx.get(), e.focalX, ratio, next, imageWidth.get()))
        ty.set(focalOffset(hNow, focalY.get(), savedTy.get(), e.focalY, ratio, next, imageHeight.get()))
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
      .minDistance(4)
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
        panAxisOffsetX.set(0)
        panStartPage.set(nearest)
        panMode.set(0)
      })
      .onUpdate((e) => {
        'worklet'
        const mode = panMode.get()
        if (mode === 2 || scale.get() > 1.02) {
          panMode.set(2)
          const sNow = scale.get()
          const maxX = panLimit(widthSV.get(), imageWidth.get(), sNow)
          const maxY = panLimit(heightSV.get(), imageHeight.get(), sNow)
          tx.set(Math.max(-maxX, Math.min(maxX, savedTx.get() + e.translationX)))
          ty.set(Math.max(-maxY, Math.min(maxY, savedTy.get() + e.translationY)))
          return
        }
        if (mode === 3) {
          dragY.set(Math.max(0, e.translationY))
          return
        }
        if (mode === 0) {
          const axis = previewDragAxis(e.translationX, e.translationY)
          if (!axis) return
          panMode.set(axis)
          if (axis === 3) {
            dragY.set(Math.max(0, e.translationY))
            pagerX.set(-activeIndexSV.get() * strideSV.get())
            return
          }
          // 扣除轴锁死区偏移，起手从 0px 平滑起滑，消除首帧跳变感
          panAxisOffsetX.set(e.translationX)
        }

        const sNow = strideSV.get()
        const count = countSV.get()
        const minX = -Math.max(0, count - 1) * sNow
        const raw = panStartPagerX.get() + (e.translationX - panAxisOffsetX.get())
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
          if (success && shouldDismiss(dragY.get(), e.velocityY, heightSV.get())) {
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
        let target = activeIndexSV.get()

        if (success && mode === 1 && count > 1) {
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
        }

        const changed = target !== activeIndexSV.get()
        if (changed) {
          activeIndexSV.set(target)
          scale.set(1)
          savedScale.set(1)
          tx.set(0)
          ty.set(0)
          savedTx.set(0)
          savedTy.set(0)
        }

        // 连续快滑跨度 >= 2 页时立即推进渲染窗口防白屏；单页常规翻页则等弹簧 120fps 落位后再提交 React 状态，
        // 彻底消除翻页动画中途触发主线程重绘、胶片滚动与 SQLite 写入造成的卡顿掉帧。
        const needImmediateWindow = Math.abs(target - committedIndexSV.get()) >= 2
        if (changed && needImmediateWindow) {
          committedIndexSV.set(target)
          scheduleOnRN(commitSwipe, target)
        }

        pagerX.set(
          withSpring(
            -target * sNow,
            {
              ...PAGE_SPRING,
              velocity: success && mode === 1 ? e.velocityX : 0,
            },
            (finished) => {
              'worklet'
              if (finished && target !== committedIndexSV.get()) {
                committedIndexSV.set(target)
                scheduleOnRN(commitSwipe, target)
              }
            },
          ),
        )
      })

    // 双击在 UI 线程直接向落点焦点平滑放大至 2.5×，或复原 1×（限制位移，杜绝快滑误触）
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
          const nextScale = 2.5
          const wNow = widthSV.get()
          const hNow = heightSV.get()
          const maxX = panLimit(wNow, imageWidth.get(), nextScale)
          const maxY = panLimit(hNow, imageHeight.get(), nextScale)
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
    imageWidth,
    imageHeight,
    heightSV,
    strideSV,
    countSV,
    activeIndexSV,
    committedIndexSV,
    pagerX,
    scale,
    savedScale,
    tx,
    ty,
    savedTx,
    savedTy,
    panMode,
    panStartPagerX,
    panAxisOffsetX,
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


  // 胶片与大图解码分离，始终限制大图窗口。
  const windowStart = Math.max(0, index - PREFETCH_RADIUS)
  const windowEnd = Math.min(list.length - 1, index + PREFETCH_RADIUS)
  const visibleIndices: number[] = []
  for (let i = windowStart; i <= windowEnd; i++) visibleIndices.push(i)

  /** 保存原图到系统相册：支持 AbortController 随时取消，以系统回执为准并正确提示取消/超时/受限（E07） */
  async function store() {
    if (saveTaskRef.current || closing.get()) return
    const controller = new AbortController()
    saveTaskRef.current = controller
    setBusy(true)
    const result = await save(photoDownloadSource(item), item.save, {
      signal: controller.signal,
    }).catch((): SaveResult => 'saveError')
    const attached = saveTaskRef.current === controller
    if (attached) {
      saveTaskRef.current = null
      setBusy(false)
    }
    // 离开后不再弹出权限对话框。系统相册如已开始写入，仍按真实回执反馈。
    if (!attached && result !== 'saved' && result !== 'saveError') return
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
    const toastTitle: Record<Exclude<SaveResult, 'denied'>, string> = {
      saved: w.saved,
      restricted: w.restricted,
      saveError: w.saveError,
      canceled: w.saveCanceled,
      timeout: w.saveTimeout,
      unsupported: w.saveUnsupported,
    }
    if (result === 'saved' && attached) {
      setSavedPhotoId(item.id)
      if (savedTimerRef.current !== undefined) {
        clearTimeout(savedTimerRef.current)
      }
      savedTimerRef.current = setTimeout(() => {
        savedTimerRef.current = undefined
        setSavedPhotoId(null)
      }, 1300)
    }
    toast.show({
      title: toastTitle[result],
      tone:
        result === 'saved'
          ? 'success'
          : result === 'saveError' ||
              result === 'timeout' ||
              result === 'unsupported'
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
          source={(() => {
            const src = photoSource(item)
            return typeof src === 'number' ? src : src.uri
          })()}
          cachePolicy={typeof photoSource(item) === 'number' ? 'memory' : 'memory-disk'}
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
        {ready && !leaving && (
          <View
            pointerEvents={shown ? 'box-none' : 'none'}
            style={[
              StyleSheet.absoluteFill,
              { zIndex: 10, elevation: 10, justifyContent: 'space-between' },
            ]}
          >
            <Animated.View pointerEvents="box-none" style={topSlide}>
              <LinearGradient
                colors={['rgba(0,0,0,0.78)', 'transparent']}
                style={[
                  s.spread,
                  {
                    paddingTop: insets.top + 6,
                    paddingHorizontal: Math.max(6, insets.left, insets.right),
                    paddingBottom: height < 480 ? 0 : 24,
                  },
                ]}
              >
                <View style={[s.row, { flex: 1, gap: 0 }]}>
                  <Icon icon={Close} surface dark label={w.back} color={c.white} onPress={dismiss} />
                  {busy && !leaving ? (
                    <SpringPressable
                      label={w.saveCancelAction}
                      haptic
                      scaleTo={0.92}
                      animateOpacity={false}
                      onPress={() => saveTaskRef.current?.abort()}
                      style={{
                        width: 48,
                        height: 48,
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      <LiquidSurface
                        dark
                        glassStyle="regular"
                        tintColor="rgba(20, 24, 32, 0.84)"
                        style={{
                          width: 40,
                          height: 40,
                          borderRadius: 20,
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}
                      >
                        <EditorialLoader size={18} color={c.lime} />
                      </LiquidSurface>
                    </SpringPressable>
                  ) : savedPhotoId === item.id ? (
                    <Icon
                      icon={Check}
                      surface
                      dark
                      label={w.saved}
                      color={c.lime}
                      onPress={() => void store()}
                    />
                  ) : (
                    <Icon
                      icon={Download}
                      surface
                      dark
                      label={item.save ? w.save : w.restricted}
                      color={item.save ? c.white : '#bbb'}
                      onPress={() => void store()}
                    />
                  )}
                </View>
                <LiquidSurface dark glassStyle="regular" style={{ paddingHorizontal: 10, paddingVertical: 6, borderRadius: 999 }}>
                  <Text numberOfLines={1} maxFontSizeMultiplier={1.25} style={[s.note, { color: c.white, fontWeight: '600', fontVariant: ['tabular-nums'] }]}>
                    {index + 1} / {list.length}
                  </Text>
                </LiquidSurface>
                <View style={[s.row, { flex: 1, justifyContent: 'flex-end', gap: 0 }]}>
                  <Icon icon={zoomed ? ZoomOut : ZoomIn} surface dark label={zoomed ? w.reduceZoom : w.zoom} color={c.white} onPress={toggleZoom} />
                  <Like kind="photos" id={item.id} dark />
                </View>
              </LinearGradient>
            </Animated.View>
            <Animated.View pointerEvents="box-none" style={bottomSlide}>
              <LinearGradient
                colors={['transparent', 'rgba(0,0,0,0.52)', 'rgba(0,0,0,0.94)']}
                style={{
                  paddingLeft: 12 + insets.left,
                  paddingRight: 12 + insets.right,
                  paddingTop: height < 480 ? 0 : 28,
                  paddingBottom: insets.bottom + 8,
                  gap: 6,
                }}
              >
                <View style={s.spread}>
                  {list.length > 1 ? (
                    <Icon
                      icon={ChevronLeft}
                      color={c.white}
                      surface
                      dark
                      disabled={!index}
                      label={w.prevPhoto}
                      onPress={() => change(index - 1)}
                    />
                  ) : null}
                  <Tap
                    label={item.title + ' · ' + (fit ? w.fill : w.fit)}
                    style={[s.row, { flex: 1, minHeight: 48, justifyContent: 'center' }]}
                    onPress={() => {
                      setFit(value => !value)
                      resetTransform(false)
                    }}
                  >
                    <Text numberOfLines={1} maxFontSizeMultiplier={1.5} style={[s.label, { color: c.white, flexShrink: 1 }]}>
                      {busy ? w.saving : item.title}
                    </Text>
                    {fit ? <Maximize size={16} color={c.white} /> : <Fit size={16} color={c.white} />}
                  </Tap>
                  {list.length > 1 ? (
                    <Icon
                      icon={ChevronRight}
                      color={c.white}
                      surface
                      dark
                      disabled={index === list.length - 1}
                      label={w.nextPhoto}
                      onPress={() => change(index + 1)}
                    />
                  ) : null}
                </View>
                {item.credit || item.sourceName ? (
                  <Text
                    numberOfLines={1}
                    style={[
                      s.caption,
                      { color: 'rgba(255,255,255,0.78)', textAlign: 'center', fontSize: 12 },
                    ]}
                  >
                    {[item.sourceName, item.credit].filter(Boolean).join(' · ')}
                  </Text>
                ) : null}
                {list.length > 1 && height > 265 && (
                  <Filmstrip items={list} active={index} disabled={false} onChange={change} width={width} />
                )}
              </LinearGradient>
            </Animated.View>
          </View>
        )}
        {busy && !leaving ? (
          <View
            pointerEvents="none"
            accessibilityLiveRegion="polite"
            style={[
              StyleSheet.absoluteFill,
              {
                zIndex: 25,
                elevation: 25,
                alignItems: 'center',
                justifyContent: 'center',
              },
            ]}
          >
            <LiquidSurface
              dark
              glassStyle="regular"
              tintColor="rgba(20, 24, 32, 0.82)"
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 12,
                paddingHorizontal: 20,
                paddingVertical: 14,
                borderRadius: radii.card,
                borderCurve: 'continuous',
              }}
            >
              <EditorialLoader size={20} color={c.lime} />
              <Text style={[s.label, { color: c.white, fontSize: 15 }]}>
                {w.savingFull}
              </Text>
            </LiquidSurface>
          </View>
        ) : null}
      </View>
    </View>
  )
}
