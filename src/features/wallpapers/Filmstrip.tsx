/** W3 · 胶片栏只展示列表内的缩略图，不跨越分类、搜索或收藏的预览边界。 */
import { memo, useCallback, useEffect, useRef } from 'react'
import { FlatList, Pressable, StyleSheet } from 'react-native'
import { Image } from 'expo-image'
import { useReducedMotion } from 'react-native-reanimated'
import { photoSource } from '@/data/live'
import type { CatalogPhoto } from '@/data/liveSources'
import { c } from '@/ui'
import { galleryCopy } from './copy'

type Photo = CatalogPhoto
const step = 49
const layout = (_: ArrayLike<Photo> | null | undefined, index: number) => ({
  length: step,
  offset: step * index,
  index,
})

/** 单格缩略图叶组件：仅在自身选中态或条目变化时重绘，直连 expo-image 避免切图触发整排状态重建。 */
const FilmstripThumb = memo(function FilmstripThumb({
  item,
  index,
  selected,
  disabled,
  onPress,
}: {
  item: Photo
  index: number
  selected: boolean
  disabled: boolean
  onPress: (index: number) => void
}) {
  const raw = photoSource(item)
  const source = typeof raw === 'number' ? raw : raw.uri
  const isLocal = typeof source === 'number'
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={galleryCopy.thumbnail(item.title, index + 1, 0)}
      accessibilityState={{ selected, disabled }}
      disabled={disabled}
      onPress={() => onPress(index)}
      style={[styles.frame, selected && styles.selected]}
    >
      <Image
        source={source}
        cachePolicy={isLocal ? 'memory' : 'memory-disk'}
        recyclingKey={item.id}
        transition={0}
        autoplay={false}
        contentFit="cover"
        style={[styles.tile, !selected && styles.muted]}
      />
    </Pressable>
  )
})

/** 用固定热区和已知宽度定位当前图，避免跨屏选图触发多轮逐项测量。 */
export const Filmstrip = memo(function Filmstrip({
  items,
  active,
  disabled,
  onChange,
  width,
}: {
  items: Photo[]
  active: number
  disabled: boolean
  onChange: (index: number) => void
  width: number
}) {
  const ref = useRef<FlatList<Photo>>(null)
  const reduced = useReducedMotion()
  const previous = useRef(active)

  useEffect(() => {
    const animated = !reduced && Math.abs(active - previous.current) === 1
    previous.current = active
    const frame = requestAnimationFrame(() => {
      ref.current?.scrollToIndex({ index: active, viewPosition: 0.5, animated })
    })
    return () => cancelAnimationFrame(frame)
  }, [active, reduced, width])

  const renderItem = useCallback(
    ({ item, index }: { item: Photo; index: number }) => (
      <FilmstripThumb
        item={item}
        index={index}
        selected={active === index}
        disabled={disabled}
        onPress={onChange}
      />
    ),
    [active, disabled, onChange],
  )

  return (
    <FlatList
      horizontal
      ref={ref}
      data={items}
      extraData={active}
      getItemLayout={layout}
      keyExtractor={(item) => item.id}
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={styles.strip}
      style={styles.viewport}
      initialNumToRender={9}
      maxToRenderPerBatch={6}
      windowSize={3}
      removeClippedSubviews
      renderItem={renderItem}
    />
  )
})

const styles = StyleSheet.create({
  viewport: { flexGrow: 0, height: 56 },
  strip: { flexGrow: 1, justifyContent: 'center' },
  frame: {
    width: step,
    padding: 2,
    borderRadius: 10,
    borderWidth: 2,
    borderColor: 'transparent',
  },
  selected: { borderColor: c.lime },
  tile: { flex: 1, borderRadius: 6, backgroundColor: '#1E242D' },
  muted: { opacity: 0.65 },
})
