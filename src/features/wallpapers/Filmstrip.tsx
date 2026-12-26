/** W3 · 胶片栏只展示列表内的缩略图，不跨越分类、搜索或收藏的预览边界。 */
import { memo, useLayoutEffect, useRef } from 'react'
import { FlatList, Pressable, StyleSheet } from 'react-native'
import { useReducedMotion } from 'react-native-reanimated'
import { photoSource } from '@/data/live'
import type { CatalogPhoto } from '@/data/liveSources'
import { c } from '@/ui'
import { RemoteImage } from '@/ui/RemoteImage'
import { galleryCopy } from './copy'

type Photo = CatalogPhoto
const step = 49
const layout = (_: ArrayLike<Photo> | null | undefined, index: number) => ({
  length: step, offset: step * index, index,
})

/** 用固定热区和已知宽度定位当前图，避免跨屏选图触发多轮逐项测量。 */
export const Filmstrip = memo(function Filmstrip({ items, active, disabled, onChange, width }: {
  items: Photo[]
  active: number
  disabled: boolean
  onChange: (index: number) => void
  width: number
}) {
  const ref = useRef<FlatList<Photo>>(null)
  const reduced = useReducedMotion()
  const previous = useRef(active)
  useLayoutEffect(() => {
    const animated = !reduced && Math.abs(active - previous.current) === 1
    previous.current = active
    const frame = requestAnimationFrame(() => {
      ref.current?.scrollToIndex({ index: active, viewPosition: 0.5, animated })
    })
    return () => cancelAnimationFrame(frame)
  }, [active, reduced, width])
  return (
    <FlatList
      horizontal
      ref={ref}
      data={items}
      extraData={active}
      getItemLayout={layout}
      keyExtractor={item => item.id}
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={styles.strip}
      style={styles.viewport}
      windowSize={3}
      renderItem={({ item, index }) => (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={galleryCopy.thumbnail(item.title, index + 1, items.length)}
          accessibilityState={{ selected: active === index, disabled }}
          disabled={disabled}
          onPress={() => onChange(index)}
          style={[styles.frame, active === index && styles.selected]}
        >
          <RemoteImage
            src={photoSource(item)}
            kind="photo"
            dark
            compact
            showSkeleton={false}
            recyclingKey={item.id}
            transition={0}
            style={[styles.tile, { backgroundColor: '#1E242D' }]}
            imageStyle={active !== index ? styles.muted : undefined}
          />
        </Pressable>
      )}
    />
  )
})

const styles = StyleSheet.create({
  viewport: { flexGrow: 0, height: 56 },
  strip: { flexGrow: 1, justifyContent: 'center' },
  frame: { width: step, padding: 2, borderRadius: 10, borderWidth: 2, borderColor: 'transparent' },
  selected: { borderColor: c.lime },
  tile: { flex: 1, borderRadius: 6 },
  muted: { opacity: 0.65 },
})
