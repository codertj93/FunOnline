/**
 * P1 · 分组本机收藏详情页（src/features/library/Favorites.tsx）
 *
 * 采用原生 TabPager 挂载全部 / 壁纸 / 文章 / 音乐 / 短片五个独立分组页：
 * - 每页各自持有独立的 useOpenEntry 与照片共享元素锚点，防止「全部」与「壁纸」分页 ref 冲突；
 * - 统一整合 SQLite 收藏（壁纸/文章/音乐）与本机影像收藏（短片），支持实时标题搜索筛选、
 *   点按直达原内容/播放器，以及全类型 5 秒顶部撤销（Undo）移除。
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
import { art } from '@/data/catalog'
import { searchFavorites } from '@/data/favoriteSearch'
import { favorite, restore, useLibrary, type Entry } from '@/data/library'
import { articleCoverSource, photoSource } from '@/data/live'
import { trackCoverSource } from '@/data/localTracks'
import {
  removeVideoFavorite,
  restoreVideoFavorite,
  useVideoCatalog,
  type VideoFavoriteSnapshot,
} from '@/data/videoSources'
import {
  Button,
  Card,
  cinemaPalette,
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
import { Close, Heart, Play, Search, Trash } from '@/ui/icons'
import { toast } from '@/ui/Overlay'
import { Sleeve } from '@/ui/Record'
import { RemoteImage } from '@/ui/RemoteImage'
import { TabPager, useTabPager } from '@/ui/TabPager'
import { usePane } from '@/ui/Window'
import { w } from '@/ui/words'
import { editionCopy as copy } from '../editionCopy'
import { formatVideoTime } from '../video/copy'
import { libraryKinds, useOpenEntry, useVisibleCatalog } from './hooks'
import { back } from './shared'

type UnifiedFavoriteRow =
  | { type: 'entry'; entry: Entry; addedAt: number }
  | { type: 'video'; video: VideoFavoriteSnapshot; addedAt: number }

/** 单个收藏分组页：独立持有 useOpenEntry 与照片共享元素锚点，兼容图文音与短片统一展示。 */
function FavoritesTabPage({
  tabIndex,
  active,
  group,
  videos,
  query,
  setQuery,
  searchRef,
  failed,
  visibleCatalog,
  onRemoveEntry,
  onRemoveVideo,
}: {
  tabIndex: number
  active: boolean
  group: Entry[]
  videos: VideoFavoriteSnapshot[]
  query: string
  setQuery: (next: string) => void
  searchRef: React.RefObject<TextInputInstance | null>
  failed: boolean
  visibleCatalog: ReturnType<typeof useVisibleCatalog>
  onRemoveEntry: (entry: Entry) => void
  onRemoveVideo: (video: VideoFavoriteSnapshot) => void
}) {
  const { colors, styles: s } = useTheme()
  const [searchFocused, setSearchFocused] = useState(false)
  const tabQuery = active ? query : ''
  const needle = tabQuery.trim().toLowerCase()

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

  const matchedVideos = needle
    ? videos.filter(
        (v) =>
          v.title.toLowerCase().includes(needle) ||
          v.subtitle.toLowerCase().includes(needle) ||
          v.category.toLowerCase().includes(needle) ||
          v.credit.toLowerCase().includes(needle),
      )
    : videos

  const rows: UnifiedFavoriteRow[] = [
    ...tabEntries.map((entry) => ({
      type: 'entry' as const,
      entry,
      addedAt: entry.addedAt ?? 0,
    })),
    ...matchedVideos.map((video) => ({
      type: 'video' as const,
      video,
      addedAt: video.addedAt ?? 0,
    })),
  ].sort((a, b) => b.addedAt - a.addedAt)

  const tabFiltering = Boolean(needle)
  const hasAnyInTab = group.length > 0 || videos.length > 0

  return (
    <FeedList<UnifiedFavoriteRow>
      items={rows}
      gap={12}
      scrollToTop={active}
      keyOf={(row) =>
        row.type === 'video'
          ? `video:${row.video.id}`
          : `${row.entry.kind}:${row.entry.id}`
      }
      render={(row) => {
        if (row.type === 'video') {
          const v = row.video
          const thumb = v.coverUrl ? { uri: v.coverUrl } : art[v.pic % art.length]
          return (
            <Card>
              <View
                style={[
                  s.row,
                  { paddingHorizontal: 14, paddingVertical: 12, gap: 12 },
                ]}
              >
                <Tap
                  label={v.title}
                  onPress={() =>
                    router.push({ pathname: '/video/[id]', params: { id: v.id } })
                  }
                  style={[s.row, { flex: 1, minHeight: 48, gap: 12 }]}
                >
                  <View style={styles.videoThumb}>
                    <RemoteImage
                      src={thumb}
                      kind="photo"
                      dark
                      compact
                      style={StyleSheet.absoluteFill}
                    />
                    <View pointerEvents="none" style={styles.videoPlayDot}>
                      <Play size={11} color="white" />
                    </View>
                  </View>
                  <View style={{ flex: 1, gap: 3 }}>
                    <Text numberOfLines={2} style={s.label}>
                      {v.title}
                    </Text>
                    <Text numberOfLines={1} style={s.caption}>
                      {copy.groups[4]} · {v.category}
                      {v.duration > 0 ? ` · ${formatVideoTime(v.duration)}` : ''}
                    </Text>
                  </View>
                </Tap>
                <Icon
                  label={w.remove}
                  icon={Trash}
                  color={colors.muted}
                  onPress={() => onRemoveVideo(v)}
                />
              </View>
            </Card>
          )
        }

        const e = row.entry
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
                onPress={() => onRemoveEntry(e)}
              />
            </View>
          </Card>
        )
      }}
    >
      {failed && <Button label={w.retry} onPress={restore} />}
      {active && (hasAnyInTab || query.length > 0) && (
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
          {w.matches(rows.length)}
        </Text>
      )}
      {!rows.length && !failed && tabFiltering ? (
        <Empty
          icon={Search}
          title={w.noFavoritesMatch}
          body={w.refineFavorite}
        />
      ) : !rows.length && !failed ? (
        <Empty
          icon={Heart}
          title={w.none}
          body={w.keep}
          action={
            <Button
              soft
              label={tabIndex === 4 ? copy.watch : w.explore}
              onPress={() => {
                if (tabIndex === 4) router.navigate('/cinema')
                else router.navigate(['/', '/gallery', '/news', '/music'][tabIndex])
              }}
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
  const initialIndex =
    param.kind === 'videos'
      ? 4
      : Math.max(0, libraryKinds.findIndex((k) => k === param.kind) + 1)
  const [index, set] = useState(initialIndex)
  const [query, setQuery] = useState('')
  const { favorites, failed } = useLibrary()
  const videoFavorites = useVideoCatalog((st) => st.favorites)

  const [removed, setRemoved] = useState<Entry | null>(null)
  const [removedVideo, setRemovedVideo] = useState<VideoFavoriteSnapshot | null>(null)

  // 只保留最近一次成功移除的条目，其他页面提示不会缩短撤销窗口。
  useEffect(() => {
    if (!removed && !removedVideo) return
    const timer = setTimeout(() => {
      setRemoved(null)
      setRemovedVideo(null)
    }, 5000)
    return () => clearTimeout(timer)
  }, [removed, removedVideo])

  function undoRemoval() {
    if (removed) {
      if (!favorite(removed, true)) {
        toast.show({ title: w.writeError, tone: 'error' })
        return
      }
      setRemoved(null)
      toast.show({ title: w.liked, tone: 'success' })
      return
    }
    if (removedVideo) {
      if (!restoreVideoFavorite(removedVideo)) {
        toast.show({ title: w.writeError, tone: 'error' })
        return
      }
      setRemovedVideo(null)
      toast.show({ title: w.liked, tone: 'success' })
    }
  }

  function select(next: number) {
    if (next !== index) setQuery('')
    set(next)
  }

  const pager = useTabPager(copy.groups.length, index, select)

  function removeFavoriteEntry(entry: Entry) {
    if (!favorite(entry, false)) {
      toast.show({ title: w.writeError, tone: 'error' })
      return
    }
    setRemovedVideo(null)
    setRemoved(entry)
    toast.show({ title: w.removed, tone: 'info' })
  }

  function removeFavoriteVideoItem(video: VideoFavoriteSnapshot) {
    const snap = removeVideoFavorite(video.id)
    if (!snap) {
      toast.show({ title: w.writeError, tone: 'error' })
      return
    }
    setRemoved(null)
    setRemovedVideo(snap)
    toast.show({ title: w.removed, tone: 'info' })
  }

  const pages = copy.groups.map((_, tabIndex) => {
    const tabGroup =
      tabIndex === 0
        ? favorites
        : tabIndex <= 3
          ? favorites.filter((entry) => entry.kind === libraryKinds[tabIndex - 1])
          : []
    const tabVideos =
      tabIndex === 0 || tabIndex === 4 ? videoFavorites : []
    return (
      <FavoritesTabPage
        key={tabIndex}
        tabIndex={tabIndex}
        active={index === tabIndex}
        group={tabGroup}
        videos={tabVideos}
        query={query}
        setQuery={setQuery}
        searchRef={search}
        failed={failed}
        visibleCatalog={visibleCatalog}
        onRemoveEntry={removeFavoriteEntry}
        onRemoveVideo={removeFavoriteVideoItem}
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
            {(removed || removedVideo) && (
              <Tap
                label={w.undo}
                onPress={undoRemoval}
                style={{
                  minHeight: 48,
                  minWidth: 48,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Text
                  style={{ color: colors.green, fontSize: 16, fontWeight: '600' }}
                >
                  {w.undo}
                </Text>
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

const styles = StyleSheet.create({
  videoThumb: {
    width: 78,
    height: 46,
    borderRadius: radii.thumb,
    borderCurve: 'continuous',
    overflow: 'hidden',
    backgroundColor: cinemaPalette.backdrop,
    alignItems: 'center',
    justifyContent: 'center',
  },
  videoPlayDot: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: 'rgba(9, 12, 17, 0.65)',
    alignItems: 'center',
    justifyContent: 'center',
    paddingLeft: 1,
  },
})
