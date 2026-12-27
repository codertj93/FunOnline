/**
 * P1 · 「我的」主页与模块聚合入口（src/features/library/index.tsx）
 *
 * 拆分架构：
 * - Library（本文件）：顶部「我的收藏」画册轮播、分类真实计数与最近浏览/最近收听原生双页分页；
 *   矮屏/横屏（height < 560）或大字号（fontScale >= 1.5）时自动折叠头部为紧凑单行，保障足迹列表可读与滚动可达（PV02）；
 * - Settings.tsx：外观主题、实时内容刷新、本机内容偏好、Android 检查更新与支持入口；
 * - Favorites.tsx：分组收藏检索与撤销移除；
 * - Storage.tsx：存储管理（Storage）与隐私说明（Privacy）；
 * - hooks.ts：跨页共享的可见目录聚合与安全打开钩子。
 */
import { useState } from 'react'
import { Text, View } from 'react-native'
import { router } from 'expo-router'
import { art, photos as samplePhotos } from '@/data/catalog'
import { restore, useLibrary, type Kind } from '@/data/library'
import { articleCoverSource, photoSource } from '@/data/live'
import { trackCoverSource } from '@/data/localTracks'
import { useRecents } from '@/data/visits'
import {
  Button,
  Card,
  Empty,
  HomeBar,
  pageGutter,
  Picture,
  radii,
  SafeScreen,
  Segments,
  Tap,
  useTheme,
} from '@/ui'
import { FeedList } from '@/ui/Feed'
import { Filter } from '@/ui/icons'
import { Sleeve } from '@/ui/Record'
import { TabPager, useTabPager } from '@/ui/TabPager'
import { usePane } from '@/ui/Window'
import { w } from '@/ui/words'
import { editionCopy as copy } from '../editionCopy'
import { FavoriteCarousel, type CarouselSlide } from './FavoriteCarousel'
import { libraryKinds, useOpenEntry, useVisibleCatalog } from './hooks'
import { Like } from './shared'

export { Favorites } from './Favorites'
export { Settings } from './Settings'
export { Privacy, Storage } from './Storage'

/** 视口矮屏/横屏或大字号时折叠「我的」顶部画册与统计行，避免挤压下方足迹列表（PV02）。 */
const COMPACT_HEIGHT_LIMIT = 560
const COMPACT_FONT_SCALE = 1.5

/** 收藏册展示真实数量，足迹按本机最近操作排序；最近浏览与最近收听支持真实原生水平分页切换。 */
export function Library() {
  const { colors, styles: s } = useTheme()
  const { usable: width, height, fontScale } = usePane()
  const compactHeader =
    height < COMPACT_HEIGHT_LIMIT || fontScale >= COMPACT_FONT_SCALE
  const visibleCatalog = useVisibleCatalog()
  const { favorites, failed } = useLibrary()
  const [index, set] = useState(0)
  const pager = useTabPager(2, index, set)
  const visits = useRecents(state => state.visits)
  const recent = useRecents(state => state.songs)
  type VisibleItem = ReturnType<typeof visibleCatalog>[number]
  type HistoryRow = { kind: Kind; id: string; item: VisibleItem }
  // 每种目录仅构建一次索引，同名图文按类型隔离，避免每条足迹重新拼接曲库。
  const byId = (kind: Kind) => new Map(visibleCatalog(kind).map(item => [item.id, item] as const))
  const catalog = { photos: byId('photos'), articles: byId('articles'), tracks: byId('tracks') }
  const visitItems: HistoryRow[] = visits.flatMap((v) => {
    const kind: Kind = v.kind === 'article' ? 'articles' : 'photos'
    const item = catalog[kind].get(v.id)
    return item ? [{ kind, id: v.id, item }] : []
  })
  const recentItems: HistoryRow[] = recent.flatMap(({ id }) => {
    const item = catalog.tracks.get(id)
    return item ? [{ kind: 'tracks', id, item }] : []
  })
  const visitOpen = useOpenEntry(visitItems)
  const recentOpen = useOpenEntry(recentItems)
  const counts = libraryKinds.map(
    (k) => favorites.filter((e) => e.kind === k).length,
  )

  // 从用户收藏中精选最多 5 张可视化封面构成「我的收藏」画册轮播（壁纸优先，其次带封面的文章与音乐）
  const carouselSlides: CarouselSlide[] = (() => {
    const picked: CarouselSlide[] = []
    const seenSrc = new Set<string>()
    const tryAdd = (slide: CarouselSlide) => {
      if (picked.length >= 5) return
      const key =
        typeof slide.src === 'number' ? `asset:${slide.src}` : slide.src.uri
      if (seenSrc.has(key)) return
      seenSrc.add(key)
      picked.push(slide)
    }
    for (const fav of favorites) {
      if (picked.length >= 5) break
      if (fav.kind === 'photos') {
        const p = catalog.photos.get(fav.id)
        if (p)
          tryAdd({
            key: `p:${p.id}`,
            title: p.title,
            badge: copy.groups[1],
            src: photoSource(p),
          })
      } else if (fav.kind === 'articles') {
        const a = catalog.articles.get(fav.id)
        if (a)
          tryAdd({
            key: `a:${a.id}`,
            title: a.title,
            badge: copy.groups[2],
            src: articleCoverSource(a),
          })
      } else if (fav.kind === 'tracks') {
        const t = catalog.tracks.get(fav.id)
        if (t)
          tryAdd({
            key: `t:${t.id}`,
            title: t.title,
            badge: copy.groups[3],
            src: trackCoverSource(
              t as Parameters<typeof trackCoverSource>[0],
            ),
          })
      }
    }
    if (picked.length === 0) {
      // 空收藏兜底强制使用内置静态本地资源（dune / art[1]），杜绝旋转或弱网加载时封面发黑（PV02）
      const fallbackPhoto =
        samplePhotos.find((t) => t.id === 'dune') ?? samplePhotos[0]
      picked.push({
        key: `fallback:${fallbackPhoto?.id ?? 'dune'}`,
        title: fallbackPhoto?.title ?? copy.collection,
        badge: copy.collection,
        src: art[fallbackPhoto ? fallbackPhoto.pic % art.length : 1],
      })
    }
    return picked
  })()

  const tabConfigs = [
    { items: visitItems, opener: visitOpen, tabIndex: 0 },
    { items: recentItems, opener: recentOpen, tabIndex: 1 },
  ] as const

  // 矮屏固定分段入口即可，收藏和重试随列表滚走，避免迷你条挡住末行。
  const collectionHeader = (
    <View style={{ gap: compactHeader ? 6 : 12 }}>
      <FavoriteCarousel
        slides={carouselSlides}
        countLabel={copy.count(favorites.length)}
        titleLabel={copy.collection}
        compact={compactHeader}
        onOpen={() => router.push('/library/favorites')}
      />
      <View style={s.row}>
        {libraryKinds.map((kind, i) => (
          <Tap
            key={kind}
            label={copy.groups[i + 1] + ' ' + counts[i]}
            onPress={() =>
              router.push({
                pathname: '/library/favorites',
                params: { kind },
              })
            }
            style={{
              flex: 1,
              minHeight: compactHeader ? 48 : 50,
              flexDirection: compactHeader && fontScale < COMPACT_FONT_SCALE ? 'row' : 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: compactHeader ? 5 : 2,
            }}
          >
            {i > 0 && (
              <View
                style={{
                  position: 'absolute',
                  left: 0,
                  height: compactHeader ? 18 : 24,
                  width: 1,
                  backgroundColor: colors.line,
                }}
              />
            )}
            <Text
              style={[
                s.label,
                { fontSize: compactHeader ? 16 : 21 },
              ]}
            >
              {counts[i]}
            </Text>
            <Text style={s.caption}>{copy.groups[i + 1]}</Text>
          </Tap>
        ))}
      </View>
      {failed && (
        <Card style={{ padding: 14, gap: 10 }}>
          <Text style={s.body}>{w.dbError}</Text>
          <Button label={w.retry} onPress={restore} />
        </Card>
      )}
    </View>
  )

  const pages = tabConfigs.map(({ items, opener, tabIndex }) => (
    <FeedList
      key={tabIndex}
      items={items}
      gap={0}
      scrollToTop={index === tabIndex}
      keyOf={(e) => e.kind + ':' + e.id}
      render={(e) => (
        <View style={[s.row, s.rule, { paddingVertical: 11 }]}>
          <Tap
            label={e.item.title}
            style={[s.row, { flex: 1, gap: 14 }]}
            onPress={() => opener.open(e)}
          >
            <View
              ref={e.kind === 'photos' ? opener.origin.bind(e.id) : undefined}
              collapsable={false}
              style={{ width: 55 }}
            >
              {e.kind === 'tracks' ? (
                <Sleeve
                  id={e.id}
                  src={trackCoverSource(
                    e.item as Parameters<typeof trackCoverSource>[0],
                  )}
                />
              ) : (
                <Picture
                  src={
                    e.kind === 'photos'
                      ? photoSource(e.item)
                      : articleCoverSource(e.item)
                  }
                  ratio={0.82}
                  radius={radii.thumb}
                  kind={e.kind === 'photos' ? 'photo' : 'article'}
                />
              )}
            </View>
            <View style={{ flex: 1, gap: 4 }}>
              <Text style={s.label}>
                {e.item.title}
              </Text>
              <Text style={s.caption}>
                {copy.groups[libraryKinds.indexOf(e.kind) + 1]}
              </Text>
            </View>
          </Tap>
          <Like kind={e.kind} id={e.id} />
        </View>
      )}
    >
      {compactHeader && collectionHeader}
      {!items.length ? (
        <Empty
          title={copy.empty[tabIndex]}
          body={copy.recentHint[tabIndex]}
          action={
            <Button
              soft
              label={tabIndex ? copy.listen : copy.browse}
              onPress={() => router.navigate(tabIndex ? '/music' : '/')}
            />
          }
        />
      ) : null}
    </FeedList>
  ))

  return (
    <SafeScreen>
      <HomeBar
        title={w.tabs[3]}
        action={
          <Tap
            label={copy.settings}
            style={[s.row, { minHeight: 48, gap: 7, paddingHorizontal: 6 }]}
            onPress={() => router.push('/library/settings')}
          >
            <Filter size={19} color={colors.ink} />
            <Text style={s.body}>{copy.settings}</Text>
          </Tap>
        }
      />
      <View
        style={{
          paddingHorizontal: pageGutter(width),
          paddingTop: compactHeader ? 4 : 10,
          gap: compactHeader ? 6 : 12,
          maxWidth: 780,
          width: '100%',
          alignSelf: 'center',
        }}
      >
        {!compactHeader && collectionHeader}
        <Segments
          items={copy.history}
          active={index}
          progress={pager.progress}
          select={pager.goTo}
        />
      </View>
      <TabPager controller={pager} pages={pages} />
    </SafeScreen>
  )
}
