/**
 * 虚拟化内容流容器（Feed）
 *
 * 替代普通 ScrollView 渲染长列表，控制首屏渲染数量与窗口大小，避免百图翻阅内存泄漏；
 * 通过 useScrollAnchor 实现 iOS 与 Android 双端一致的分段滚动位置记忆与恢复。
 */
import { useCallback, useEffect, useRef, type ReactNode } from 'react'
import {
  FlatList,
  RefreshControl,
  View,
  useWindowDimensions,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { useScrollToTop } from 'expo-router'
import { useFloatingClearance } from './Glass'
import { c } from './index'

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

export type FeedProps<T> = {
  items: T[]
  keyOf: (item: T) => string
  render: (item: T, index: number) => ReactNode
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
 * 支持下拉刷新、键盘自动避让、重复点击 Tab 回顶（useScrollToTop）及宽屏居中阅读约束。
 */
export function Feed<T>({
  items,
  keyOf,
  render,
  children,
  footer,
  bottom,
  anchor,
  refresh,
  loading = false,
  gap = 16,
}: FeedProps<T>) {
  const ref = useRef<FlatList<T>>(null)
  const { width } = useWindowDimensions()
  const floatingBottom = useFloatingClearance(true)
  const anchorKey = anchor?.key
  const getAnchor = anchor?.get

  useScrollToTop(ref)

  useEffect(() => {
    if (anchorKey === undefined || !getAnchor) return
    const y = getAnchor(anchorKey)
    ref.current?.scrollToOffset({ offset: y, animated: false })
  }, [anchorKey, getAnchor])

  return (
    <SafeAreaView
      edges={
        bottom ? ['top', 'left', 'right', 'bottom'] : ['top', 'left', 'right']
      }
      style={{ flex: 1, backgroundColor: c.paper }}
    >
      <FlatList
        ref={ref}
        data={items}
        keyExtractor={keyOf}
        renderItem={({ item, index }) => (
          <View style={{ paddingTop: gap }}>{render(item, index)}</View>
        )}
        ListHeaderComponent={<View style={{ gap: 16 }}>{children}</View>}
        ListFooterComponent={
          footer ? <View style={{ paddingTop: 20 }}>{footer}</View> : undefined
        }
        initialNumToRender={6}
        maxToRenderPerBatch={6}
        windowSize={5}
        refreshControl={
          refresh ? (
            <RefreshControl
              refreshing={loading}
              onRefresh={refresh}
              tintColor={c.green}
              colors={[c.green]}
            />
          ) : undefined
        }
        automaticallyAdjustKeyboardInsets
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        showsVerticalScrollIndicator={false}
        onScroll={
          anchor
            ? ({ nativeEvent }) => {
                anchor.set(anchor.key, Math.max(0, nativeEvent.contentOffset.y))
              }
            : undefined
        }
        scrollEventThrottle={80}
        contentContainerStyle={{
          paddingHorizontal: width < 360 ? 16 : 20,
          paddingTop: 10,
          paddingBottom: bottom ? 40 : floatingBottom,
          maxWidth: 780,
          width: '100%',
          alignSelf: 'center',
        }}
      />
    </SafeAreaView>
  )
}
