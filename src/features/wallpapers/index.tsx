/** W1–W2 · 画报下的壁纸库、搜索和独立分类。画报与壁纸库的选择互不覆盖。 */
import { useState, useRef, useMemo, useLayoutEffect, type ReactNode } from 'react'
import { FlatList, View, Text, TextInput, StyleSheet, type TextInputInstance } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { router, useLocalSearchParams } from 'expo-router'
import { Search, ChevronLeft, Close, Landscape } from '@/ui/icons'
import { art, photos, useCatalog } from '@/data/catalog'
import { noFeed } from '@/data/scenarios'
import { filtered, term } from '@/data/rules'
import { useLibrary, updateHistory } from '@/data/library'
import { Head, Icon, Tap, Picture, Segments, Button, Empty, useTheme } from '@/ui'
import { useScrollAnchor, type ScrollAnchor, type SwipeConfig } from '@/ui/Feed'
import { grid } from '@/ui/adaptive'
import { useFloatingClearance } from '@/ui/Glass'
import { usePane } from '@/ui/Window'
import { SegmentSwipe } from '@/ui/SegmentSwipe'
import { SpringPressable } from '@/ui/Motion'
import { toast } from '@/ui/Overlay'
import { w } from '@/ui/words'
import { ScenarioNotice, useScenario } from '../Scenarios'
import { back, clearHistory, Gone } from '../library/shared'
import { usePhotoOrigin } from '../photoOrigin'
import { galleryCopy } from './copy'
import { galleryRows } from './layout'

type Photo = (typeof photos)[number]
const gap = 9
// 以作品 ID 描述策展顺序，避免调整图片资源数组后混淆主题和作品。
const featured = ['tram', 'dune', 'foam', 'pine', 'magnolia', 'arch', 'lake', 'jelly',
  'glass', 'silver', 'record', 'salt', 'beacon', 'fern', 'vase']
const order = new Map(featured.map((id, index) => [id, index]))

/** 用作品所在行计算恢复位置，支持从胶片条直接跳到未挂载的图。 */
function Gallery({
  navigation, swipe, items, children, anchor, refresh, loading,
}: {
  navigation?: ReactNode
  swipe?: SwipeConfig
  items: Photo[]
  children: ReactNode
  anchor?: ScrollAnchor
  refresh?: () => void
  loading?: boolean
}) {
  const { colors } = useTheme()
  const { usable: width, fontScale, frame } = usePane()
  const bottom = useFloatingClearance()
  const side = width < 360 ? 16 : 21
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

  const section = anchor?.key
  const getOffset = anchor?.get
  const previous = useRef({ columns, height, banner, section })
  useLayoutEffect(() => {
    const old = previous.current
    previous.current = { columns, height, banner, section }
    if (section !== old.section && section !== undefined && getOffset) {
      offset.current = getOffset(section)
    } else {
      // 换列时把首行作品映射到新列数下的行，避免旋转后跳到列表起点。
      const relative = offset.current - header.current - old.banner - gap
      if (relative < 0) return
      const ratio = relative / (old.height + gap)
      const next = Math.floor(Math.floor(ratio) * old.columns / columns)
      offset.current = header.current + banner + gap + (next + ratio % 1) * (height + gap)
    }
    ref.current?.scrollToOffset({ offset: offset.current, animated: false })
  }, [section, getOffset, columns, height, banner])

  const listNode = (
    <FlatList
      ref={ref}
      data={rows}
      keyExtractor={row => row[0].id}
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
        if (anchor) anchor.set(anchor.key, offset.current)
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
                  src={art[item.pic]}
                  ratio={(inner - gap * (row.length - 1)) / row.length / (index === 0 ? banner : height)}
                  radius={10}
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

  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={[frame, { flex: 1, backgroundColor: colors.paper }]}>
      {navigation}
      {swipe ? (
        <SegmentSwipe index={swipe.index} count={swipe.count} onChange={swipe.onChange}>
          {listNode}
        </SegmentSwipe>
      ) : (
        listNode
      )}
    </SafeAreaView>
  )
}

/** 主分段直接切换主题。最新排序与精选排序分别记住各自滚动位置。 */
export function Wallpapers() {
  const { colors, styles: s } = useTheme()
  const [index, set] = useState(0)
  const [latest, setLatest] = useState(false)
  const mode = useScenario()
  const anchor = useScrollAnchor(index + (latest ? galleryCopy.sections.length : 0))
  const query = useCatalog('photos')
  const hidden = noFeed(mode)
  const items = useMemo(() => {
    if (hidden) return []
    const source = filtered(query.data ?? [], '', '', latest)
    const section = galleryCopy.sections[index]
    const subset = source.filter(item =>
      index === 0 || item.tags.includes(section) ||
      (section === galleryCopy.nature && item.tags.includes(galleryCopy.coast)))
    if (!latest && index === 0) subset.sort((a, b) =>
      (order.get(a.id) ?? Infinity) - (order.get(b.id) ?? Infinity))
    return subset
  }, [query.data, hidden, index, latest])

  return (
    <Gallery
      swipe={{ index, count: galleryCopy.sections.length, onChange: set }}
      navigation={
        <View style={{ paddingHorizontal: 16, gap: 4 }}>
          <View style={[s.spread, { minHeight: 56 }]}>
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
          <Segments items={galleryCopy.sections} active={index} select={set} />
        </View>
      }
      items={items}
      anchor={anchor}
      refresh={query.refetch}
      loading={query.isFetching}
    >
      <ScenarioNotice />
      {!hidden && (
        <View style={s.spread}>
          <Text style={s.caption}>{items.length} {w.photosCountUnit}</Text>
          <Tap label={latest ? galleryCopy.editorFirst : galleryCopy.recentFirst}
            style={{ minHeight: 48, justifyContent: 'center' }} onPress={() => setLatest(!latest)}>
            <Text style={[s.note, { color: colors.green }]}>{latest ? galleryCopy.featured : galleryCopy.latest}</Text>
          </Tap>
        </View>
      )}
      {!items.length && !hidden && <Empty icon={Landscape} title={w.empty} />}
    </Gallery>
  )
}

/** 独立分类作品列表页（/category/[id]） */
export function Category() {
  const { styles: s } = useTheme()
  const { id } = useLocalSearchParams<{ id: string }>()
  if (!galleryCopy.categories.includes(id)) return <Gone />
  const items = filtered(photos, id, '', false)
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

  const items = filtered(photos, '', q, false)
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
              minHeight: 52,
              backgroundColor: c.white,
              borderRadius: 14,
              borderCurve: 'continuous',
              borderWidth: 1.5,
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
                  borderRadius: 12,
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
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {galleryCopy.categories.map(id => (
              <Tap key={id} label={id}
                style={{ paddingHorizontal: 16, minHeight: 44, justifyContent: 'center', borderRadius: 24, backgroundColor: c.white }}
                onPress={() => {
                  box.current?.blur()
                  router.push({ pathname: '/category/[id]', params: { id } })
                }}>
                <Text style={s.body}>{id}</Text>
              </Tap>
            ))}
          </View>
        </View>
      )}
    </Gallery>
  )
}
