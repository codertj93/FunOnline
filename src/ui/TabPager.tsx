/**
 * 原生分页容器与手势实时联动引擎（src/ui/TabPager.tsx）
 *
 * 根治传统单列表切段抖动与切段标题失步的架构方案：
 * 1. 使用原生水平分页 ScrollView（iOS UIScrollView / Android Fabric HorizontalScrollView + pagingEnabled），
 *    每个分段各自挂载独立页面与独立纵向滚动位置，绝不在切段时替换同一 FlatList 数据源或强行 scrollToOffset；
 * 2. 禁止在 ScrollView 上传递响应式 contentOffset 对象（否则每次 React 重绘都会在 iOS 上打断 scrollTo 动画
 *    并吞掉 onScroll，导致 Segment 标题高亮与指示条彻底卡死）；初始非零页码仅在首次布局时对齐一次；
 * 3. UI 线程双轨驱动连续进度 progress（0 ~ count-1）：
 *    - 用户手指拖拽与惯性滑行阶段（isUserScrollSV = 1）：onScroll 逐帧 1:1 写入 progress，零桥接延迟；
 *    - 点击顶部 Segment 标签或外部按钮阶段（isUserScrollSV = 0）：同时触发原生 scrollTo 与 UI 线程 withTiming(target)，
 *      保证无论 iOS/Android 程序化滚动是否完整派发 onScroll，顶部标题与橙色指示条都 100% 丝滑落位。
 */
import { useMotionRestriction } from './motionPreference'
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ComponentRef,
  type ReactNode,
} from 'react'
import {
  View,
  type LayoutChangeEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type StyleProp,
  type ViewStyle,
} from 'react-native'
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedScrollHandler,
  useSharedValue,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated'
import { tapSelection } from './haptics'
import { usePane } from './Window'

const TAB_TIMING = {
  duration: 240,
  easing: Easing.out(Easing.cubic),
}

export type TabPagerController = {
  /** 当前已落位的分段下标 */
  index: number
  /** UI 线程实时连续进度（0 ~ count-1），供 SlidingSegments 标题与指示条 1:1 跟手联动 */
  progress: SharedValue<number>
  /** 点击顶部标签或外部按钮时平滑滚动到指定分页 */
  goTo: (next: number, animated?: boolean) => void
  /** 绑定到 TabPager 组件的内部同步接口 */
  bind: (scrollFn: (next: number, animated: boolean) => void) => void
  /** 分页手势落位后的回调 */
  onPageSettled: (next: number) => void
}

/**
 * 创建与 TabPager 绑定的分页控制器，方便顶部导航栏（Segments）与下方分页容器共享同一 UI 线程 progress。
 * @param count 分页总数。
 * @param index 受控当前页码。
 * @param onChange 页码提交回调（仅在最终落位或点击标签时触发）。
 */
export function useTabPager(
  count: number,
  index: number,
  onChange: (next: number) => void,
): TabPagerController {
  const safeIndex = Math.max(0, Math.min(count - 1, index))
  const progress = useSharedValue(safeIndex)
  const scrollerRef = useRef<((next: number, animated: boolean) => void) | null>(
    null,
  )
  const indexRef = useRef(safeIndex)
  const onChangeRef = useRef(onChange)
  useLayoutEffect(() => {
    indexRef.current = safeIndex
    onChangeRef.current = onChange
  }, [safeIndex, onChange])

  const bind = useCallback(
    (fn: (next: number, animated: boolean) => void) => {
      scrollerRef.current = fn
    },
    [],
  )

  const goTo = useCallback(
    (rawNext: number, animated = true) => {
      const next = Math.max(0, Math.min(count - 1, rawNext))
      // 先触发原生滚动与 UI 线程 progress 动画，再提交受控状态，避免状态同步竞争
      scrollerRef.current?.(next, animated)
      if (next !== indexRef.current) {
        indexRef.current = next
        onChangeRef.current(next)
      }
    },
    [count],
  )

  const onPageSettled = useCallback(
    (next: number) => {
      const clamped = Math.max(0, Math.min(count - 1, next))
      if (clamped !== indexRef.current) {
        indexRef.current = clamped
        tapSelection()
        onChangeRef.current(clamped)
      }
    },
    [count],
  )

  return useMemo(
    () => ({
      index: safeIndex,
      progress,
      goTo,
      bind,
      onPageSettled,
    }),
    [safeIndex, progress, goTo, bind, onPageSettled],
  )
}

/**
 * 水平多页原生分页视图（TabPager）
 * 每页独立渲染并保持各自的滚动位置，手势拖拽 1:1 跟手滑入相邻页面，点击分段标题必定丝滑切换。
 */
export function TabPager({
  controller,
  pages,
  style,
}: {
  controller: TabPagerController
  pages: ReactNode[]
  style?: StyleProp<ViewStyle>
}) {
  const pane = usePane()
  const reduced = useMotionRestriction()
  const [pageWidth, setPageWidth] = useState(pane.width)
  const widthSV = useSharedValue(pane.width)
  const isUserScrollSV = useSharedValue(0)
  const scrollRef = useRef<ComponentRef<typeof Animated.ScrollView>>(null)
  const mountedRef = useRef(false)
  const initialAlignedRef = useRef(controller.index === 0)
  const draggingRef = useRef(false)
  const lastIndexRef = useRef(controller.index)
  const count = pages.length

  const scrollToPage = useCallback(
    (next: number, animated: boolean) => {
      const target = Math.max(0, Math.min(count - 1, next))
      lastIndexRef.current = target
      draggingRef.current = false
      // 切回程序化驱动模式：防止旧的滑动回调与目标动画互相覆盖
      isUserScrollSV.set(0)
      const shouldAnimate = animated && !reduced
      if (shouldAnimate) {
        controller.progress.set(withTiming(target, TAB_TIMING))
      } else {
        cancelAnimation(controller.progress)
        controller.progress.set(target)
      }
      const w = widthSV.get()
      if (w > 0) {
        scrollRef.current?.scrollTo({
          x: target * w,
          y: 0,
          animated: shouldAnimate,
        })
      }
    },
    [count, widthSV, isUserScrollSV, controller.progress, reduced],
  )

  // 用 useLayoutEffect 同步绑定，确保首帧挂载后点击 Segment 即可立刻命中最新 scrollToPage
  useLayoutEffect(() => {
    controller.bind(scrollToPage)
  }, [controller, scrollToPage])

  // 外部受控 index 变化（如路由参数变更或快捷按钮跳转）时同步滚动到对应页
  useEffect(() => {
    if (!mountedRef.current) {
      mountedRef.current = true
      return
    }
    if (draggingRef.current) return
    if (controller.index !== lastIndexRef.current) {
      scrollToPage(controller.index, true)
    }
  }, [controller.index, scrollToPage])

  // 容器宽度变化（分屏/旋转/首次布局）时立即按当前页对齐偏移，避免页面停在两页之间
  useLayoutEffect(() => {
    if (pageWidth <= 0) return
    widthSV.set(pageWidth)
    const target = controller.index
    lastIndexRef.current = target
    isUserScrollSV.set(0)
    cancelAnimation(controller.progress)
    controller.progress.set(target)
    scrollRef.current?.scrollTo({
      x: target * pageWidth,
      y: 0,
      animated: false,
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pageWidth])

  const handleLayout = useCallback(
    (e: LayoutChangeEvent) => {
      const nextWidth = Math.round(e.nativeEvent.layout.width)
      if (nextWidth > 0 && nextWidth !== pageWidth) {
        setPageWidth(nextWidth)
      }
      if (!initialAlignedRef.current && nextWidth > 0 && controller.index > 0) {
        initialAlignedRef.current = true
        lastIndexRef.current = controller.index
        isUserScrollSV.set(0)
        controller.progress.set(controller.index)
        scrollRef.current?.scrollTo({
          x: controller.index * nextWidth,
          y: 0,
          animated: false,
        })
      }
    },
    [pageWidth, controller.index, controller.progress, isUserScrollSV],
  )

  const handleContentSizeChange = useCallback(
    (contentWidth: number) => {
      if (
        !initialAlignedRef.current &&
        controller.index > 0 &&
        pageWidth > 0 &&
        contentWidth >= (controller.index + 1) * pageWidth - 2
      ) {
        initialAlignedRef.current = true
        lastIndexRef.current = controller.index
        isUserScrollSV.set(0)
        controller.progress.set(controller.index)
        scrollRef.current?.scrollTo({
          x: controller.index * pageWidth,
          y: 0,
          animated: false,
        })
      }
    },
    [controller.index, controller.progress, pageWidth, isUserScrollSV],
  )

  const onScroll = useAnimatedScrollHandler({
    onBeginDrag: () => {
      isUserScrollSV.set(1)
      cancelAnimation(controller.progress)
    },
    onScroll: (e) => {
      // 仅在用户主动拖拽/惯性滑行时由原生滚动偏移实时驱动 progress；
      // 点击标签的程序化切换由 withTiming 独占驱动，杜绝双端 onScroll 丢帧导致标题卡死。
      if (isUserScrollSV.get() !== 1) return
      const w = widthSV.get()
      if (w > 0) {
        const raw = e.contentOffset.x / w
        const max = Math.max(0, count - 1)
        controller.progress.set(Math.max(0, Math.min(max, raw)))
      }
    },
  })

  const settleFromEvent = useCallback(
    (e: NativeSyntheticEvent<NativeScrollEvent>) => {
      const w = widthSV.get()
      if (w <= 0) return
      // 若当前正处于点击标签触发的程序化滚动阶段，不让旧惯性回调回滚刚选中的目标页
      if (isUserScrollSV.get() !== 1 && !draggingRef.current) return
      const settled = Math.max(
        0,
        Math.min(count - 1, Math.round(e.nativeEvent.contentOffset.x / w)),
      )
      draggingRef.current = false
      isUserScrollSV.set(0)
      lastIndexRef.current = settled
      controller.progress.set(
        reduced ? settled : withTiming(settled, { duration: 110 }),
      )
      controller.onPageSettled(settled)
    },
    [count, widthSV, isUserScrollSV, controller, reduced],
  )

  const handleScrollEndDrag = useCallback(
    (e: NativeSyntheticEvent<NativeScrollEvent>) => {
      // 无惯性慢拖松手时部分 Android 机型可能不触发 momentumEnd，若已几乎静止则直接落位
      const vx = Math.abs(e.nativeEvent.velocity?.x ?? 0)
      const w = widthSV.get()
      if (vx < 0.08 && w > 0) {
        const ratio = e.nativeEvent.contentOffset.x / w
        if (Math.abs(ratio - Math.round(ratio)) < 0.03) {
          settleFromEvent(e)
        }
      }
    },
    [widthSV, settleFromEvent],
  )

  return (
    <View style={[{ flex: 1, overflow: 'hidden' }, style]} onLayout={handleLayout}>
      <Animated.ScrollView
        ref={scrollRef}
        horizontal
        pagingEnabled
        bounces={false}
        overScrollMode="never"
        directionalLockEnabled
        nestedScrollEnabled
        decelerationRate="fast"
        showsHorizontalScrollIndicator={false}
        keyboardDismissMode="on-drag"
        keyboardShouldPersistTaps="handled"
        scrollEventThrottle={16}
        onContentSizeChange={handleContentSizeChange}
        onScroll={onScroll}
        onScrollBeginDrag={() => {
          draggingRef.current = true
        }}
        onScrollEndDrag={handleScrollEndDrag}
        onMomentumScrollEnd={settleFromEvent}
        style={{ flex: 1 }}
      >
        {pages.map((page, i) => (
          <View key={i} style={{ width: pageWidth, flex: 1 }}>
            {page}
          </View>
        ))}
      </Animated.ScrollView>
    </View>
  )
}
