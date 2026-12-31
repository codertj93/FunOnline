/**
 * 虚拟化内容流容器（Feed / FeedList）
 *
 * 替代普通 ScrollView 渲染长列表，控制首屏渲染数量与窗口大小，避免百图翻阅内存泄漏；
 * FeedList 供 TabPager 内各分页独立挂载并各自保留原生滚动位置，Feed 提供单页虚拟化骨架。
 */
import { usePane } from '@/ui/Window'
import { useCallback, useLayoutEffect, useRef, type ReactNode } from 'react'
import { FlatList, RefreshControl, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { usePathname, useScrollToTop } from 'expo-router'
import { useFloatingClearance } from './Glass'
import { restoreRow } from './adaptive'
import { rootTabNameFromPath, useTabReselect } from './tabEvents'
import { pageGutter, useTheme } from './theme'

export type FeedProps<T> = {
  /** 大图占据首屏时只预挂下一行，避免一次解码多屏图片。 */
  initialRows?: number
  groupIds?: string[][]
  items: T[]
  keyOf: (item: T) => string
  render: (item: T, index: number) => ReactNode
  /** 固定导航不参与列表头部测量。 */
  navigation?: ReactNode
  children: ReactNode
  footer?: ReactNode
  bottom?: boolean
  refresh?: () => void
  loading?: boolean
  gap?: number
}

/**
 * 单页虚拟化列表本体（FeedList）
 * 供 TabPager 内每个分页独立挂载，各自保留原生滚动位置，绝不因切换分段替换数据源或强行重置偏移。
 */
export function FeedList<T>({
  items,
  groupIds,
  keyOf,
  render,
  children,
  footer,
  bottom,
  refresh,
  loading = false,
  gap = 16,
  initialRows = 6,
  scrollToTop = true,
}: Omit<FeedProps<T>, 'navigation'> & { scrollToTop?: boolean }) {
  const { colors } = useTheme()
  const ref = useRef<FlatList<T>>(null)
  const { usable: width, fontScale } = usePane(bottom)
  const floatingBottom = useFloatingClearance(true)

  // 记录首个可见作品而非行号。列数变化后同一 ID 可能在新行中间。
  const point = useRef<{ id: string; index: number; fraction: number } | null>(null)
  const header = useRef(0)
  const heights = useRef(new Map<number, number>())
  const current = useRef({ items, groupIds, keyOf })
  const pending = useRef<number | null>(null)
  const recordAnchor = (offsetY: number) => {
    const y = Math.max(0, offsetY)
    if (pending.current !== null) return
    const data = current.current
    let local = y - header.current
    point.current = null
    if (local < 0) return
    for (let index = 0; index < data.items.length; index++) {
      const size = heights.current.get(index)
      if (!size) break
      if (local < size) {
        point.current = {
          id: data.keyOf(data.items[index]),
          index,
          fraction: local / size,
        }
        break
      }
      local -= size
    }
  }
  useLayoutEffect(() => {
    current.current = { items, groupIds, keyOf }
  })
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

  const activeTopRef = useRef<FlatList<T>>(null)
  useScrollToTop(scrollToTop ? ref : activeTopRef)
  const pathname = usePathname()
  const rootTab = rootTabNameFromPath(pathname)
  const handleTabReselect = useCallback(() => {
    ref.current?.scrollToOffset({ offset: 0, animated: true })
  }, [])
  useTabReselect(rootTab, handleTabReselect, Boolean(scrollToTop && rootTab))

  return (
    <FlatList
      ref={ref}
      data={items}
      keyExtractor={keyOf}
      nestedScrollEnabled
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
            progressBackgroundColor={colors.white}
          />
        ) : undefined
      }
      scrollIndicatorInsets={{ bottom: bottom ? 0 : floatingBottom }}
      automaticallyAdjustKeyboardInsets
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      showsVerticalScrollIndicator={false}
      // PERF-01：仅在滚动停稳时计算首个可见锚点，避免 120Hz 滑动期间每帧在 JS 线程遍历行高表
      onScrollEndDrag={({ nativeEvent }) => recordAnchor(nativeEvent.contentOffset.y)}
      onMomentumScrollEnd={({ nativeEvent }) => recordAnchor(nativeEvent.contentOffset.y)}
      contentContainerStyle={{
        paddingHorizontal: pageGutter(width),
        paddingTop: 10,
        paddingBottom: bottom ? 40 : floatingBottom,
        maxWidth: 780,
        width: '100%',
        alignSelf: 'center',
      }}
    />
  )
}

/**
 * 通用虚拟化列表页骨架
 * 支持下拉刷新、键盘自动避让、重复点击 Tab 回顶（useScrollToTop）、日夜主题切换及宽屏居中阅读约束。
 */
export function Feed<T>({
  navigation,
  bottom,
  ...rest
}: FeedProps<T>) {
  const { colors } = useTheme()
  const { frame } = usePane(bottom)

  return (
    <SafeAreaView
      edges={
        bottom ? ['top', 'left', 'right', 'bottom'] : ['top', 'left', 'right']
      }
      style={[frame, { flex: 1, backgroundColor: colors.paper }]}
    >
      {navigation}
      <FeedList {...rest} bottom={bottom} />
    </SafeAreaView>
  )
}
