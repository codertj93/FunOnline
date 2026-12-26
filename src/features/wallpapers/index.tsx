/** W1–W2 · 画报下的壁纸库、搜索和独立分类。画报与壁纸库的选择互不覆盖。 */
import { useState, useRef, useMemo, useLayoutEffect, type ReactNode } from 'react'
import { FlatList, View, Text, TextInput, StyleSheet, type TextInputInstance } from 'react-native'
import { router, useLocalSearchParams } from 'expo-router'
import { Search, ChevronLeft, Close, Landscape } from '@/ui/icons'
import {
  photoSource,
  refreshLiveContent,
  shouldShowSkeleton,
  useLivePhotos,
  useLiveStatus,
} from '@/data/live'
import type { CatalogPhoto } from '@/data/liveSources'
import { filtered, term } from '@/data/rules'
import { useLibrary, updateHistory } from '@/data/library'
import {
  Button,
  Empty,
  Head,
  Icon,
  pageGutter,
  Picture,
  radii,
  SafeScreen,
  Segments,
  Tap,
  useTheme,
} from '@/ui'
import { grid } from '@/ui/adaptive'
import { useFloatingClearance } from '@/ui/Glass'
import { usePane } from '@/ui/Window'
import { GallerySkeleton } from '@/ui/Skeleton'
import { TabPager, useTabPager } from '@/ui/TabPager'
import { SpringPressable } from '@/ui/Motion'
import { toast } from '@/ui/Overlay'
import { w } from '@/ui/words'
import { back, clearHistory, Gone } from '../library/shared'
import { usePhotoOrigin } from '../photoOrigin'
import { galleryCopy } from './copy'
import { galleryRows } from './layout'

type Photo = CatalogPhoto
const gap = 9
// 以作品 ID 描述策展顺序，避免调整图片资源数组后混淆主题和作品。
const featured = ['tram', 'dune', 'foam', 'pine', 'magnolia', 'arch', 'lake', 'jelly',
  'glass', 'silver', 'record', 'salt', 'beacon', 'fern', 'vase']
const order = new Map(featured.map((id, index) => [id, index]))

/** 单页壁纸网格列表（供 TabPager 内每个主题页独立挂载，各自保留滚动位置与返回锚点）。 */
function GalleryList({
  items, children, refresh, loading,
}: {
  items: Photo[]
  children: ReactNode
  refresh?: () => void
  loading?: boolean
}) {
  const { usable: width, fontScale } = usePane()
  const bottom = useFloatingClearance()
  const side = pageGutter(width)
  const columns = grid(width, fontScale)
  const inner = Math.min(width, 780) - side * 2
  const banner = Math.min(320, Math.round(inner * 0.66))
  const height = Math.min(310, Math.round((inner - gap * (columns - 1)) / columns * 1.2))
  const rows = useMemo(() => galleryRows(items, columns), [items, columns])
  const ids = useMemo(() => items.map(item => item.id), [items])
  const ref = useRef<FlatList<Photo[]>>(null)
  const listHeight = useRef(0)
  const header = useRef(0)
  const offset = useRef(0)
  const origin = usePhotoOrigin(id => {
    const row = rows.findIndex(entries => entries.some(item => item.id === id))
    if (row < 0) return
    const start = header.current + gap + (row === 0 ? 0 : banner + gap + (row - 1) * (height + gap))
    const end = start + (row === 0 ? banner : height)
    const visible = listHeight.current - bottom
    if (offset.current <= start && offset.current + visible >= end) return
    ref.current?.scrollToOffset({ offset: Math.max(0, (start + end - visible) / 2), animated: false })
  })

  const previous = useRef({ columns, height, banner })
  useLayoutEffect(() => {
    const old = previous.current
    previous.current = { columns, height, banner }
    if (old.columns === columns && old.height === height && old.banner === banner) return
    // 换列时把首行作品映射到新列数下的行，避免旋转后跳到列表起点。
    const relative = offset.current - header.current - old.banner - gap
    if (relative < 0) return
    const ratio = relative / (old.height + gap)
    const next = Math.floor(Math.floor(ratio) * old.columns / columns)
    offset.current = header.current + banner + gap + (next + ratio % 1) * (height + gap)
    ref.current?.scrollToOffset({ offset: offset.current, animated: false })
  }, [columns, height, banner])

  return (
    <FlatList
      ref={ref}
      data={rows}
      keyExtractor={row => row[0].id}
      nestedScrollEnabled
      initialNumToRender={4}
      maxToRenderPerBatch={4}
      windowSize={5}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      automaticallyAdjustKeyboardInsets
      onLayout={e => { listHeight.current = e.nativeEvent.layout.height }}
      onRefresh={refresh}
      refreshing={loading ?? false}
      scrollEventThrottle={64}
      onScroll={e => {
        offset.current = Math.max(0, e.nativeEvent.contentOffset.y)
      }}
      contentContainerStyle={{ paddingHorizontal: side, paddingBottom: bottom, maxWidth: 780, width: '100%', alignSelf: 'center' }}
      ListHeaderComponent={<View onLayout={e => { header.current = e.nativeEvent.layout.height }} style={{ gap: 14 }}>{children}</View>}
      renderItem={({item: row, index}) => (
        <View style={{ flexDirection: 'row', gap, marginTop: gap }}>
          {row.map(item => (
            <SpringPressable
              key={item.id}
              label={item.save ? item.title : item.title + ' · ' + galleryCopy.restricted}
              scaleTo={0.975}
              onPress={() => origin.open(item.id, ids)}
              style={{ flex: 1 }}
            >
              <View collapsable={false} ref={origin.bind(item.id)}>
                <Picture
                  src={photoSource(item)}
                  ratio={(inner - gap * (row.length - 1)) / row.length / (index === 0 ? banner : height)}
                  radius={radii.media}
                  focusY={index === 0 ? 63 : 50}
                  priority={index === 0 ? 'high' : 'normal'}
                />
              </View>
            </SpringPressable>
          ))}
        </View>
      )}
    />
  )
}

/** 单页容器包装（供分类页与搜索页使用）。 */
function Gallery({
  items, children, refresh, loading,
}: {
  items: Photo[]
  children: ReactNode
  refresh?: () => void
  loading?: boolean
}) {
  return (
    <SafeScreen>
      <GalleryList items={items} refresh={refresh} loading={loading}>
        {children}
      </GalleryList>
    </SafeScreen>
  )
}

/** 主分段原生水平分页：全部 / 自然 / 城市 / 静物各自独立挂载，手势 1:1 跟手滑入且顶部指示条实时联动。 */
export function Wallpapers() {
  const { colors, styles: s } = useTheme()
  const { usable: width } = usePane()
  const [index, set] = useState(0)
  const [latest, setLatest] = useState(false)
  const pager = useTabPager(galleryCopy.sections.length, index, set)
  const livePhotos = useLivePhotos()
  const { refreshing, sourceState, livePhotosCount } = useLiveStatus()
  const showSkeleton = shouldShowSkeleton({
    sourceState,
    refreshing,
    hasDomainLiveItems: livePhotosCount > 0,
  })
  const gutter = pageGutter(width)

  const pages = useMemo(() => {
    const pool = showSkeleton ? [] : livePhotos
    const source = filtered(pool, '', '', latest)
    return galleryCopy.sections.map((section, tabIndex) => {
      const subset = source.filter(item =>
        tabIndex === 0 || item.tags.includes(section) ||
        (section === galleryCopy.nature && item.tags.includes(galleryCopy.coast)))
      if (!latest && tabIndex === 0) subset.sort((a, b) => {
        const aLive = 'isLive' in a && a.isLive ? 0 : 1
        const bLive = 'isLive' in b && b.isLive ? 0 : 1
        if (aLive !== bLive) return aLive - bLive
        return (order.get(a.id) ?? Infinity) - (order.get(b.id) ?? Infinity)
      })
      return (
        <GalleryList
          key={section}
          items={subset}
          refresh={() => { void refreshLiveContent(true) }}
          loading={refreshing && !showSkeleton}
        >
          {showSkeleton ? <GallerySkeleton /> : null}
          {!showSkeleton && (
            <View style={s.spread}>
              <Text style={s.caption}>{subset.length} {w.photosCountUnit}</Text>
              <Tap label={latest ? galleryCopy.editorFirst : galleryCopy.recentFirst}
                style={{ minHeight: 48, justifyContent: 'center' }} onPress={() => setLatest(!latest)}>
                <Text style={[s.note, { color: colors.green }]}>{latest ? galleryCopy.featured : galleryCopy.latest}</Text>
              </Tap>
            </View>
          )}
          {!subset.length && !showSkeleton && <Empty icon={Landscape} title={w.empty} />}
        </GalleryList>
      )
    })
  }, [livePhotos, showSkeleton, latest, refreshing, s.spread, s.caption, s.note, colors.green])

  return (
    <SafeScreen>
      <View
        style={{
          borderBottomWidth: StyleSheet.hairlineWidth,
          borderColor: colors.line,
          backgroundColor: colors.paper,
        }}
      >
        <View
          style={{
            alignSelf: 'center',
            width: '100%',
            maxWidth: 780,
            paddingHorizontal: gutter,
            paddingTop: 4,
            gap: 2,
          }}
        >
          <View style={[s.spread, { minHeight: 52, marginHorizontal: -8 }]}>
            <View style={{ flex: 1 }}>
              <Icon icon={ChevronLeft} surface label={w.back} onPress={back} />
            </View>
            <Text accessibilityRole="header" numberOfLines={1} maxFontSizeMultiplier={1.45} style={s.section}>
              {galleryCopy.title}
            </Text>
            <View style={{ flex: 1, alignItems: 'flex-end' }}>
              <Icon icon={Search} surface label={w.search} onPress={() => router.push('/search')} />
            </View>
          </View>
          <View style={{ marginHorizontal: -12 }}>
            <Segments
              items={galleryCopy.sections}
              active={index}
              progress={pager.progress}
              select={pager.goTo}
            />
          </View>
        </View>
      </View>
      <TabPager controller={pager} pages={pages} />
    </SafeScreen>
  )
}

/** 独立分类作品列表页（/category/[id]） */
export function Category() {
  const { styles: s } = useTheme()
  const { id } = useLocalSearchParams<{ id: string }>()
  const livePhotos = useLivePhotos()
  if (!galleryCopy.categories.includes(id)) return <Gone />
  const items = filtered(livePhotos, id, '', false)
  return (
    <Gallery items={items}>
      <Head title={id} back={back} />
      <Text style={s.caption}>
        {items.length} {w.photosCountUnit}
      </Text>
    </Gallery>
  )
}

/** 壁纸搜索页（W2 · 05–07）：支持 1–40 字去空格校验、最近 10 条历史去重与清空确认 */
export function SearchPage() {
  const { colors: c, styles: s } = useTheme()
  const [input, set] = useState('')
  const [q, query] = useState('')
  const [focused, setFocused] = useState(false)
  const { history } = useLibrary()
  const livePhotos = useLivePhotos()
  const box = useRef<TextInputInstance>(null)

  function submit(raw: string) {
    const t = term(raw)
    if (!t) return
    box.current?.blur()
    set(t)
    query(t)
    if (!updateHistory(t)) {
      toast.show({ title: w.historyError, tone: 'error' })
    }
  }

  const items = filtered(livePhotos, '', q, false)
  return (
    <Gallery items={q ? items : []}>
      <Head title={w.search} back={back} />
      <View style={[s.row, { flexWrap: 'wrap' }]}>
        <View
          style={[
            s.row,
            {
              flex: 1,
              minWidth: 200,
              minHeight: 50,
              backgroundColor: c.white,
              borderRadius: radii.control,
              borderCurve: 'continuous',
              borderWidth: focused ? 1.5 : 1,
              borderColor: focused ? c.green : c.line,
              paddingLeft: 14,
              paddingRight: 4,
              gap: 6,
            },
          ]}
        >
          <Search size={18} color={focused ? c.green : c.muted} />
          <TextInput
            ref={box}
            style={{ flex: 1, fontSize: 16, color: c.ink, paddingVertical: 10 }}
            placeholderTextColor={c.muted}
            accessibilityLabel={w.search}
            autoFocus
            returnKeyType="search"
            value={input}
            placeholder={w.hint}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            onChangeText={(v) => {
              set(v)
              query('')
            }}
            onSubmitEditing={() => submit(input)}
          />
          {input ? (
            <Icon
              icon={Close}
              size={16}
              color={c.muted}
              label={w.clearInput}
              onPress={() => {
                set('')
                query('')
                box.current?.focus()
              }}
            />
          ) : null}
        </View>
        <Button
          label={w.search}
          disabled={!term(input)}
          onPress={() => submit(input)}
        />
      </View>
      {Array.from(input.trim()).length > 40 && (
        <Text style={[s.note, { color: c.red }]}>{w.tooLong}</Text>
      )}
      {q ? (
        items.length ? <Text accessibilityLiveRegion="polite" style={s.caption}>{w.matches(items.length)}</Text> : (
          <Empty icon={Search} title={w.empty} body={w.suggest} action={<Button soft label={w.editSearch} onPress={() => box.current?.focus()} />} />
        )
      ) : history.length ? (
        <View style={{ gap: 12 }}>
          <View style={s.spread}>
            <Text style={s.section}>{w.recent}</Text>
            <Button plain label={w.clear} onPress={() => void clearHistory()} />
          </View>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
            {history.map((t) => (
              <SpringPressable
                key={t}
                label={t}
                haptic
                scaleTo={0.96}
                onPress={() => submit(t)}
                style={{
                  minHeight: 44,
                  paddingHorizontal: 16,
                  paddingVertical: 10,
                  borderRadius: radii.chip,
                  borderCurve: 'continuous',
                  backgroundColor: c.white,
                  borderWidth: StyleSheet.hairlineWidth,
                  borderColor: c.line,
                  justifyContent: 'center',
                }}
              >
                <Text style={[s.body, { fontSize: 15, color: c.ink }]}>
                  {t}
                </Text>
              </SpringPressable>
            ))}
          </View>
        </View>
      ) : null}
      {!q && (
        <View style={{ gap: 10 }}>
          <Text style={s.section}>{w.category}</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
            {galleryCopy.categories.map(id => (
              <SpringPressable
                key={id}
                label={id}
                haptic
                scaleTo={0.96}
                style={{
                  paddingHorizontal: 16,
                  minHeight: 44,
                  justifyContent: 'center',
                  borderRadius: radii.chip,
                  borderCurve: 'continuous',
                  backgroundColor: c.white,
                  borderWidth: StyleSheet.hairlineWidth,
                  borderColor: c.line,
                }}
                onPress={() => {
                  box.current?.blur()
                  router.push({ pathname: '/category/[id]', params: { id } })
                }}
              >
                <Text style={[s.body, { fontSize: 15 }]}>{id}</Text>
              </SpringPressable>
            ))}
          </View>
        </View>
      )}
    </Gallery>
  )
}
