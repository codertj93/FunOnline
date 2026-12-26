/**
 * 虚拟化内容流容器（Feed）
 *
 * 替代普通 ScrollView 渲染长列表，控制首屏渲染数量与窗口大小，避免百图翻阅内存泄漏；
 * 通过 useScrollAnchor 实现 iOS 与 Android 双端一致的分段滚动位置记忆与恢复；
 * 内置 swipe 分段切换手势仅作用于内容区，固定顶栏（navigation）绝不跟随位移，根治切段抖动。
 */
import { usePane } from '@/ui/Window'
import { useCallback, useEffect, useLayoutEffect, useRef, type ReactNode } from 'react'
import { FlatList, RefreshControl, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { useScrollToTop } from 'expo-router'
import { useFloatingClearance } from './Glass'
import { SegmentSwipe } from './SegmentSwipe'
import { restoreRow } from './adaptive'
import { useTheme } from './theme'

/** 分段滚动锚点契约：读写仅在 Effect 与 onScroll 回调内发生，满足 React 19 渲染纯度约束 */
export type ScrollAnchor = {
  key: number
  get: (key: number) => number
  set: (key: number, y: number) => void
}

/** 为多标签页（如推荐/分类/最新或资讯频道）创建独立的内存滚动锚点记录 */
export function useScrollAnchor(key: number): ScrollAnchor {
  const positions = useRef<Record<number, number>>({})
  const get = useCallback((k: number) => positions.current[k] ?? 0, [])
  const set = useCallback((k: number, y: number) => {
    positions.current[k] = y
  }, [])
  return { key, get, set }
}

export type SwipeConfig = {
  index: number
  count: number
  onChange: (next: number) => void
}

export type FeedProps<T> = {
  /** 大图占据首屏时只预挂下一行，避免一次解码多屏图片。 */
  initialRows?: number
  groupIds?: string[][]
  items: T[]
  keyOf: (item: T) => string
  render: (item: T, index: number) => ReactNode
  /** 固定导航不参与列表头部测量，也不跟随内容区横向滑动，彻底消除切段抖动。 */
  navigation?: ReactNode
  /** 可选内容区横向切段手势，仅包裹列表主体，顶栏始终保持固定。 */
  swipe?: SwipeConfig
  children: ReactNode
  footer?: ReactNode
  bottom?: boolean
  anchor?: ScrollAnchor
  refresh?: () => void
  loading?: boolean
  gap?: number
}

/**
 * 通用虚拟化列表页骨架
 * 支持下拉刷新、键盘自动避让、重复点击 Tab 回顶（useScrollToTop）、日夜主题切换及宽屏居中阅读约束。
 */
export function Feed<T>({
  items,
  groupIds,
  keyOf,
  render,
  children,
  navigation,
  swipe,
  footer,
  bottom,
  anchor,
  refresh,
  loading = false,
  gap = 16,
  initialRows = 6,
}: FeedProps<T>) {
  const { colors } = useTheme()
  const ref = useRef<FlatList<T>>(null)
  const { usable: width, frame, fontScale } = usePane(bottom)
  const floatingBottom = useFloatingClearance(true)
  const anchorKey = anchor?.key
  const getAnchor = anchor?.get

  // 记录首个可见作品而非行号。列数变化后同一 ID 可能在新行中间。
  const point = useRef<{ id: string; index: number; fraction: number } | null>(null)
  const header = useRef(0)
  const heights = useRef(new Map<number, number>())
  const current = useRef({ items, groupIds, keyOf })
  const pending = useRef<number | null>(null)
  useLayoutEffect(() => {
    current.current = { items, groupIds, keyOf }
  })
  useLayoutEffect(() => {
    point.current = null
    heights.current.clear()
  }, [anchorKey])
  useLayoutEffect(() => {
    const saved = point.current
    if (!saved) return
    const data = current.current
    const rows = data.groupIds ?? data.items.map((item) => [data.keyOf(item)])
    const index = restoreRow(rows, saved.id, saved.index)
    if (index < 0) return
    pending.current = index
    const task = requestAnimationFrame(() => {
      ref.current?.scrollToIndex({
        index,
        animated: false,
        viewOffset: -saved.fraction * (heights.current.get(index) ?? 0),
      })
      pending.current = null
    })
    return () => {
      cancelAnimationFrame(task)
      pending.current = null
    }
  }, [width, fontScale])
  useScrollToTop(ref)

  useEffect(() => {
    if (anchorKey === undefined || !getAnchor) return
    const y = getAnchor(anchorKey)
    ref.current?.scrollToOffset({ offset: y, animated: false })
  }, [anchorKey, getAnchor])

  const listNode = (
    <FlatList
      ref={ref}
      data={items}
      keyExtractor={keyOf}
      onScrollToIndexFailed={({ index, averageItemLength }) => {
        ref.current?.scrollToOffset({
          offset: header.current + index * averageItemLength,
          animated: false,
        })
      }}
      renderItem={({ item, index }) => (
        <View
          onLayout={(e) => heights.current.set(index, e.nativeEvent.layout.height)}
          style={{ paddingTop: gap }}
        >
          {render(item, index)}
        </View>
      )}
      ListHeaderComponent={
        <View
          onLayout={(e) => {
            header.current = e.nativeEvent.layout.height + 10
          }}
          style={{ gap: 16 }}
        >
          {children}
        </View>
      }
      ListFooterComponent={
        footer ? <View style={{ paddingTop: 20 }}>{footer}</View> : undefined
      }
      initialNumToRender={initialRows}
      maxToRenderPerBatch={Math.min(6, initialRows + 1)}
      windowSize={5}
      refreshControl={
        refresh ? (
          <RefreshControl
            refreshing={loading}
            onRefresh={refresh}
            tintColor={colors.green}
            colors={[colors.green]}
          />
        ) : undefined
      }
      scrollIndicatorInsets={{ bottom: bottom ? 0 : floatingBottom }}
      automaticallyAdjustKeyboardInsets
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      showsVerticalScrollIndicator={false}
      onScroll={({ nativeEvent }) => {
        const y = Math.max(0, nativeEvent.contentOffset.y)
        if (pending.current !== null) return
        if (anchor) anchor.set(anchor.key, y)
        let local = y - header.current
        point.current = null
        if (local < 0) return
        for (let index = 0; index < items.length; index++) {
          const size = heights.current.get(index)
          if (!size) break
          if (local < size) {
            point.current = {
              id: keyOf(items[index]),
              index,
              fraction: local / size,
            }
            break
          }
          local -= size
        }
      }}
      scrollEventThrottle={80}
      contentContainerStyle={{
        paddingHorizontal: width < 360 ? 16 : width >= 600 ? 24 : 20,
        paddingTop: 10,
        paddingBottom: bottom ? 40 : floatingBottom,
        maxWidth: 780,
        width: '100%',
        alignSelf: 'center',
      }}
    />
  )

  return (
    <SafeAreaView
      edges={
        bottom ? ['top', 'left', 'right', 'bottom'] : ['top', 'left', 'right']
      }
      style={[frame, { flex: 1, backgroundColor: colors.paper }]}
    >
      {navigation}
      {swipe ? (
        <SegmentSwipe
          index={swipe.index}
          count={swipe.count}
          onChange={swipe.onChange}
        >
          {listNode}
        </SegmentSwipe>
      ) : (
        listNode
      )}
    </SafeAreaView>
  )
}
