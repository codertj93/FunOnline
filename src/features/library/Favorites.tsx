/**
 * P1 · 分组本机收藏详情页（src/features/library/Favorites.tsx）
 *
 * 采用原生 TabPager 挂载全部 / 壁纸 / 文章 / 音乐四个独立分组页：
 * - 每页各自持有独立的 useOpenEntry 与照片共享元素锚点，防止「全部」与「壁纸」分页 ref 冲突；
 * - 支持实时标题搜索筛选、页内 5 秒撤销 与失效占位项保留删除入口。
 */
import { useEffect, useRef, useState } from 'react'
import {
  StyleSheet,
  Text,
  TextInput,
  View,
  type TextInputInstance,
} from 'react-native'
import { router, useLocalSearchParams } from 'expo-router'
import { searchFavorites } from '@/data/favoriteSearch'
import { favorite, restore, useLibrary, type Entry } from '@/data/library'
import { articleCoverSource, photoSource } from '@/data/live'
import { trackCoverSource } from '@/data/localTracks'
import {
  Button,
  Card,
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
import { FeedList } from '@/ui/Feed'
import { Close, Heart, Search, Trash } from '@/ui/icons'
import { toast } from '@/ui/Overlay'
import { Sleeve } from '@/ui/Record'
import { TabPager, useTabPager } from '@/ui/TabPager'
import { usePane } from '@/ui/Window'
import { w } from '@/ui/words'
import { editionCopy as copy } from '../editionCopy'
import { libraryKinds, useOpenEntry, useVisibleCatalog } from './hooks'
import { back } from './shared'

/** 单个收藏分组页：独立持有 useOpenEntry 与照片共享元素锚点。 */
function FavoritesTabPage({
  tabIndex,
  active,
  group,
  query,
  setQuery,
  searchRef,
  failed,
  visibleCatalog,
  onRemove,
}: {
  tabIndex: number
  active: boolean
  group: Entry[]
  query: string
  setQuery: (next: string) => void
  searchRef: React.RefObject<TextInputInstance | null>
  failed: boolean
  visibleCatalog: ReturnType<typeof useVisibleCatalog>
  onRemove: (entry: Entry) => void
}) {
  const { colors, styles: s } = useTheme()
  const [searchFocused, setSearchFocused] = useState(false)
  const tabQuery = active ? query : ''
  const tabMatches = libraryKinds.map((kind) =>
    searchFavorites(
      group.filter((e) => e.kind === kind),
      visibleCatalog(kind),
      tabQuery,
    ),
  )
  const tabMatched = new Set(tabMatches.flatMap((m) => m.rows))
  const tabEntries = group.filter((e) => tabMatched.has(e))
  const itemFor = (e: Entry) =>
    tabMatches[libraryKinds.indexOf(e.kind)].index.get(e.id)
  const { open, origin } = useOpenEntry(tabEntries.filter((e) => itemFor(e)))
  const tabFiltering = Boolean(tabQuery.trim())

  return (
    <FeedList<Entry>
      items={tabEntries}
      gap={12}
      scrollToTop={active}
      keyOf={(e) => `${e.kind}:${e.id}`}
      render={(e) => {
        const t = itemFor(e)
        return (
          <Card>
            <View
              style={[
                s.row,
                { paddingHorizontal: 14, paddingVertical: 12, gap: 12 },
              ]}
            >
              <Tap
                label={t?.title ?? w.missing}
                disabled={!t}
                onPress={() => open(e)}
                style={[s.row, { flex: 1, minHeight: 48, gap: 12 }]}
              >
                {t ? (
                  <View
                    ref={e.kind === 'photos' ? origin.bind(e.id) : undefined}
                    collapsable={false}
                    style={{ width: 64 }}
                  >
                    {e.kind === 'tracks' ? (
                      <Sleeve
                        id={t.id}
                        src={trackCoverSource(
                          t as Parameters<typeof trackCoverSource>[0],
                        )}
                      />
                    ) : (
                      <Picture
                        src={
                          e.kind === 'photos'
                            ? photoSource(t)
                            : articleCoverSource(t)
                        }
                        radius={radii.thumb}
                        kind={e.kind === 'photos' ? 'photo' : 'article'}
                      />
                    )}
                  </View>
                ) : null}
                <Text style={[s.label, { flex: 1 }]}>
                  {t?.title ?? w.missing}
                </Text>
              </Tap>
              <Icon
                label={w.remove}
                icon={Trash}
                color={colors.muted}
                onPress={() => onRemove(e)}
              />
            </View>
          </Card>
        )
      }}
    >
      {failed && <Button label={w.retry} onPress={restore} />}
      {active && (group.length > 0 || query.length > 0) && (
        <View
          style={[
            s.row,
            {
              minHeight: 50,
              backgroundColor: colors.white,
              borderRadius: radii.control,
              borderCurve: 'continuous',
              borderWidth: searchFocused ? 1.5 : 1,
              borderColor: searchFocused ? colors.green : colors.line,
              paddingLeft: 14,
              paddingRight: 4,
              gap: 6,
            },
          ]}
        >
          <Search
            size={18}
            color={searchFocused ? colors.green : colors.muted}
          />
          <TextInput
            style={{
              flex: 1,
              fontSize: 16,
              color: colors.ink,
              paddingVertical: 10,
            }}
            ref={searchRef}
            accessibilityLabel={w.filterFavorites}
            placeholder={w.filterFavorites}
            placeholderTextColor={colors.muted}
            value={query}
            onFocus={() => setSearchFocused(true)}
            onBlur={() => setSearchFocused(false)}
            onChangeText={setQuery}
            returnKeyType="search"
            maxLength={80}
          />
          {query.length > 0 ? (
            <Icon
              icon={Close}
              size={16}
              color={colors.muted}
              label={w.clearInput}
              onPress={() => {
                setQuery('')
                searchRef.current?.focus()
              }}
            />
          ) : null}
        </View>
      )}
      {tabFiltering && !failed && (
        <Text style={s.caption} accessibilityLiveRegion="polite">
          {w.matches(tabEntries.length)}
        </Text>
      )}
      {!tabEntries.length && !failed && tabFiltering ? (
        <Empty
          icon={Search}
          title={w.noFavoritesMatch}
          body={w.refineFavorite}
        />
      ) : !tabEntries.length && !failed ? (
        <Empty
          icon={Heart}
          title={w.none}
          body={w.keep}
          action={
            <Button
              soft
              label={w.explore}
              onPress={() =>
                router.navigate(['/', '/gallery', '/news', '/music'][tabIndex])
              }
            />
          }
        />
      ) : null}
    </FeedList>
  )
}

/** 分组本机收藏详情页（/library/favorites） */
export function Favorites() {
  const { colors } = useTheme()
  const { usable: width } = usePane()
  const search = useRef<TextInputInstance>(null)
  const visibleCatalog = useVisibleCatalog()
  const param = useLocalSearchParams<{ kind: string }>()
  const [index, set] = useState(
    Math.max(0, libraryKinds.findIndex((k) => k === param.kind) + 1),
  )
  const [query, setQuery] = useState('')
  const { favorites, failed } = useLibrary()

  const [removed, setRemoved] = useState<Entry | null>(null)

  // 只保留最近一次成功移除的条目，其他页面提示不会缩短撤销窗口。
  useEffect(() => {
    if (!removed) return
    const timer = setTimeout(() => setRemoved(null), 5000)
    return () => clearTimeout(timer)
  }, [removed])

  function undoRemoval() {
    if (!removed) return
    if (!favorite(removed, true)) {
      toast.show({ title: w.writeError, tone: 'error' })
      return
    }
    setRemoved(null)
    toast.show({ title: w.liked, tone: 'success' })
  }

  function select(next: number) {
    if (next !== index) setQuery('')
    set(next)
  }

  const pager = useTabPager(copy.groups.length, index, select)

  function removeFavorite(entry: Entry) {
    if (!favorite(entry, false)) {
      toast.show({ title: w.writeError, tone: 'error' })
      return
    }
    setRemoved(entry)
    toast.show({ title: w.removed, tone: 'info' })
  }

  const pages = copy.groups.map((_, tabIndex) => {
    const tabGroup =
      tabIndex === 0
        ? favorites
        : favorites.filter((entry) => entry.kind === libraryKinds[tabIndex - 1])
    return (
      <FavoritesTabPage
        key={tabIndex}
        tabIndex={tabIndex}
        active={index === tabIndex}
        group={tabGroup}
        query={query}
        setQuery={setQuery}
        searchRef={search}
        failed={failed}
        visibleCatalog={visibleCatalog}
        onRemove={removeFavorite}
      />
    )
  })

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
            paddingHorizontal: pageGutter(width),
            paddingTop: 4,
            gap: 2,
          }}
        >
          <Head title={copy.collection} back={back}>
            {removed && (
              <Tap
                label={w.undo}
                onPress={undoRemoval}
                style={{ minHeight: 48, minWidth: 48, alignItems: 'center', justifyContent: 'center' }}
              >
                <Text style={{ color: colors.green, fontSize: 16, fontWeight: '600' }}>{w.undo}</Text>
              </Tap>
            )}
          </Head>
          <View style={{ marginHorizontal: -12 }}>
            <Segments
              items={copy.groups}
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
