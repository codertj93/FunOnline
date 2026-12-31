/**
 * 放映一级主模块（src/features/video/Cinema.tsx）
 *
 * 与「阅读」「乐库」保持完全一致的一级 Tab 视觉与交互架构：
 * 1. 采用 SafeScreen + HomeBar（大标题「放映」+ 右侧搜索液态玻璃圆钮，下拉列表直接刷新换批）+ 顶部 6 频道 Segments +
 *    原生水平分页 TabPager，每个频道保有独立滚动位置与 1:1 跟手左右切页；
 * 2. 列表页严格遵守「零多实例原则」，仅渲染 16:9 宽银幕封面与进度/协议/时长徽章，不挂载原生播放器；
 * 3. 支持顶栏一键展开全网检索（本地实时过滤 + 并行联查 NASA / SepiaSearch CC 库）与「继续观看」横向快捷条；
 * 4. 底部自动预留五栏悬浮液态玻璃底栏与迷你播放条避让高度（bottom=false）。
 */
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type TextInputInstance,
} from 'react-native'
import Animated, { FadeIn, ReduceMotion } from 'react-native-reanimated'
import { LinearGradient } from 'expo-linear-gradient'
import { router } from 'expo-router'
import { art } from '@/data/catalog'
import { scenario, subscribeScenario } from '@/data/scenarios'
import {
  findVideoInState,
  prefetchVideoStreams,
  refreshVideoCatalog,
  removeVideoResume,
  searchRemoteVideos,
  toggleVideoFavorite,
  useVideoCatalog,
  visibleVideos,
  type CatalogVideo,
} from '@/data/videoSources'
import {
  Badge,
  Button,
  Card,
  cinemaPalette,
  Empty,
  HomeBar,
  Icon,
  pageGutter,
  radii,
  SafeScreen,
  Segments,
  Tap,
  useTheme,
} from '@/ui'
import { FeedList } from '@/ui/Feed'
import { Close, Heart, Play, Search } from '@/ui/icons'
import { tapLight, tapSelection } from '@/ui/haptics'
import { SpringPressable } from '@/ui/Motion'
import { toast } from '@/ui/Overlay'
import { RemoteImage } from '@/ui/RemoteImage'
import { CinemaSkeleton } from '@/ui/Skeleton'
import { TabPager, useTabPager } from '@/ui/TabPager'
import { usePane } from '@/ui/Window'
import { w } from '@/ui/words'
import { formatVideoTime, videoCopy as copy } from './copy'

export function Cinema() {
  const { colors, styles: s } = useTheme()
  const { usable: width } = usePane()
  const scenarioMode = useSyncExternalStore(subscribeScenario, scenario, () => 'normal')
  const [tabIndex, setTabIndex] = useState(0)
  const pager = useTabPager(copy.categories.length, tabIndex, setTabIndex)

  const [searchOpen, setSearchOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [searchFocused, setSearchFocused] = useState(false)
  const [remoteSearching, setRemoteSearching] = useState(false)
  const [remoteHits, setRemoteHits] = useState<CatalogVideo[] | null>(null)
  const searchInputRef = useRef<TextInputInstance>(null)
  const searchAbortRef = useRef<AbortController | null>(null)
  const searchSeqRef = useRef(0)
  const focusTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const state = useVideoCatalog()

  useEffect(() => {
    void refreshVideoCatalog(false)
    return () => {
      searchAbortRef.current?.abort()
      searchAbortRef.current = null
      if (focusTimerRef.current !== undefined) {
        clearTimeout(focusTimerRef.current)
        focusTimerRef.current = undefined
      }
    }
  }, [])

  const allItems = useMemo(() => visibleVideos(state), [state, scenarioMode]) // eslint-disable-line react-hooks/exhaustive-deps

  // 列表首屏渲染稳定后静默预解析前 4 条视频流清单（仅拉小 JSON 不耗视频流量），让点开播放 0ms 跳过清单解析
  useEffect(() => {
    if (scenarioMode !== 'normal' || allItems.length === 0) return
    const controller = new AbortController()
    const timer = setTimeout(() => {
      void prefetchVideoStreams(allItems, {
        limit: 4,
        concurrency: 2,
        signal: controller.signal,
      })
    }, 600)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [allItems, scenarioMode])

  // 预计算 6 个频道列表数组，确保 TabPager 各分页独立保留滚动位置且无多余重建
  const channelLists = useMemo<CatalogVideo[][]>(
    () =>
      copy.categories.map((cat) =>
        cat === '全部' ? allItems : allItems.filter((item) => item.category === cat),
      ),
    [allItems],
  )

  const trimmedQuery = query.trim()
  const isSearching = searchOpen && trimmedQuery.length > 0

  const searchItems = useMemo(() => {
    if (!isSearching) return []
    if (remoteHits !== null) return remoteHits
    const needle = trimmedQuery.toLowerCase()
    return allItems.filter(
      (item) =>
        item.title.toLowerCase().includes(needle) ||
        item.subtitle.toLowerCase().includes(needle) ||
        item.category.toLowerCase().includes(needle) ||
        item.credit.toLowerCase().includes(needle) ||
        item.sourceName.toLowerCase().includes(needle),
    )
  }, [allItems, isSearching, trimmedQuery, remoteHits])

  const resumeMap = useMemo(
    () => new Map(state.resumes.map((r) => [r.id, r] as const)),
    [state.resumes],
  )
  const favSet = useMemo(
    () => new Set(state.favorites.map((f) => f.id)),
    [state.favorites],
  )

  const continueItems = useMemo(() => {
    if (scenarioMode === 'empty' || scenarioMode === 'error') return []
    const rows: { video: CatalogVideo; positionSec: number; pct: number }[] = []
    for (const entry of state.resumes) {
      if (entry.positionSec < 2) continue
      const hit = findVideoInState(state, entry.id)
      if (!hit) continue
      if (scenarioMode === 'offline' && hit.sourceKey !== 'sample') continue
      const pct =
        entry.durationSec > 0
          ? Math.min(99, Math.max(2, Math.round((entry.positionSec / entry.durationSec) * 100)))
          : 10
      rows.push({ video: hit, positionSec: entry.positionSec, pct })
      if (rows.length >= 6) break
    }
    return rows
  }, [state, scenarioMode])

  const openVideo = (item: CatalogVideo) => {
    tapSelection()
    router.push({ pathname: '/video/[id]', params: { id: item.id } })
  }

  const cancelRemoteSearch = () => {
    searchSeqRef.current++
    searchAbortRef.current?.abort()
    searchAbortRef.current = null
    setRemoteSearching(false)
  }

  const handleRemoteSearch = async (overrideQuery?: string) => {
    const q = (overrideQuery ?? query).trim()
    if (!q) return
    tapSelection()
    searchAbortRef.current?.abort()
    const controller = new AbortController()
    searchAbortRef.current = controller
    const seq = ++searchSeqRef.current
    setRemoteSearching(true)
    try {
      const found = await searchRemoteVideos(q, { signal: controller.signal })
      if (seq !== searchSeqRef.current || controller.signal.aborted) return
      setRemoteHits(found)
      if (found.length === 0) {
        toast.show({ title: copy.searchEmptyTitle, tone: 'info' })
      }
    } catch {
      if (seq !== searchSeqRef.current || controller.signal.aborted) return
      toast.show({ title: w.liveRefreshFail, tone: 'info' })
    } finally {
      if (seq === searchSeqRef.current) {
        searchAbortRef.current = null
        setRemoteSearching(false)
      }
    }
  }

  const handleRefreshBatch = async () => {
    if (state.refreshing) return
    tapSelection()
    cancelRemoteSearch()
    setRemoteHits(null)
    const ok = await refreshVideoCatalog(true)
    toast.show({
      title: ok ? w.liveRefreshed : w.liveRefreshFail,
      tone: ok ? 'success' : 'info',
    })
  }

  const toggleSearchBar = () => {
    tapSelection()
    if (focusTimerRef.current !== undefined) {
      clearTimeout(focusTimerRef.current)
      focusTimerRef.current = undefined
    }
    setSearchOpen((prev) => {
      if (prev) {
        cancelRemoteSearch()
        setQuery('')
        setRemoteHits(null)
        return false
      }
      focusTimerRef.current = setTimeout(() => {
        focusTimerRef.current = undefined
        searchInputRef.current?.focus()
      }, 60)
      return true
    })
  }

  const renderVideoCard = (item: CatalogVideo) => {
    const thumb = item.coverUrl ? { uri: item.coverUrl } : art[item.pic % art.length]
    const resume = resumeMap.get(item.id)
    const watchedPct =
      resume && resume.durationSec > 0
        ? Math.min(99, Math.max(1, Math.round((resume.positionSec / resume.durationSec) * 100)))
        : 0
    const liked = favSet.has(item.id)

    return (
      <Card style={{ overflow: 'hidden' }}>
        <Tap label={item.title} onPress={() => openVideo(item)}>
          <View style={styles.coverWrap}>
            <RemoteImage
              src={thumb}
              kind="photo"
              dark
              style={StyleSheet.absoluteFill}
            />
            <LinearGradient
              pointerEvents="none"
              colors={['rgba(9,12,17,0.08)', 'rgba(9,12,17,0.74)']}
              locations={[0.35, 1]}
              style={StyleSheet.absoluteFill}
            />
            <View pointerEvents="none" style={styles.playBadge}>
              <Play size={20} color={cinemaPalette.ink} />
            </View>
            <View pointerEvents="none" style={styles.metaOverlay}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <View style={styles.tagPill}>
                  <Text style={styles.tagText} maxFontSizeMultiplier={1.25}>
                    {item.sourceKey === 'sample' ? copy.offlineTag : item.category}
                  </Text>
                </View>
                {item.prefersHls ? (
                  <View style={styles.tagPill}>
                    <Text
                      style={[styles.tagText, { color: '#D4E4FF' }]}
                      maxFontSizeMultiplier={1.25}
                    >
                      HLS
                    </Text>
                  </View>
                ) : null}
              </View>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                {watchedPct > 0 ? (
                  <View style={styles.tagPill}>
                    <Text
                      style={[styles.tagText, { color: cinemaPalette.accent }]}
                      maxFontSizeMultiplier={1.25}
                    >
                      {copy.watchedBadge(watchedPct)}
                    </Text>
                  </View>
                ) : null}
                {item.duration > 0 ? (
                  <View style={styles.tagPill}>
                    <Text style={styles.tagText} maxFontSizeMultiplier={1.25}>
                      {formatVideoTime(item.duration)}
                    </Text>
                  </View>
                ) : null}
              </View>
            </View>
            {watchedPct > 0 ? (
              <View pointerEvents="none" style={styles.progressTrack}>
                <View style={[styles.progressFill, { width: `${watchedPct}%` }]} />
              </View>
            ) : null}
          </View>
        </Tap>

        <View style={{ padding: 14, gap: 6 }}>
          <View style={s.spread}>
            <Tap
              label={item.title}
              onPress={() => openVideo(item)}
              style={{ flex: 1, gap: 4 }}
            >
              <Text numberOfLines={2} style={s.label}>
                {item.title}
              </Text>
              <Text numberOfLines={2} style={s.caption}>
                {item.subtitle}
              </Text>
            </Tap>
            <SpringPressable
              label={liked ? copy.favoriteRemove : copy.favoriteAdd}
              haptic
              onPress={() => {
                const added = toggleVideoFavorite(item)
                toast.show({
                  title: added ? copy.favoriteAdded : copy.favoriteRemoved,
                  tone: 'success',
                })
              }}
              style={{
                width: 44,
                height: 44,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Heart
                size={20}
                color={liked ? colors.green : colors.muted}
                active={liked}
              />
            </SpringPressable>
          </View>
          <View style={[s.spread, { marginTop: 2 }]}>
            <Text numberOfLines={1} style={[s.caption, { flex: 1 }]}>
              {item.credit}
            </Text>
            <Badge text={item.sourceName} />
          </View>
        </View>
      </Card>
    )
  }

  const initialCinemaLoading =
    scenarioMode === 'normal' &&
    state.refreshing &&
    state.fetchedAt === null &&
    state.liveVideos.length === 0

  const pages = copy.categories.map((cat, idx) => {
    const items = channelLists[idx] ?? []
    const isAllTab = idx === 0
    return (
      <FeedList<CatalogVideo>
        key={cat}
        items={initialCinemaLoading ? [] : items}
        keyOf={(item) => item.id}
        gap={16}
        initialRows={4}
        scrollToTop={tabIndex === idx && !isSearching}
        loading={state.refreshing}
        refresh={() => void handleRefreshBatch()}
        render={renderVideoCard}
        footer={
          initialCinemaLoading ? (
            <CinemaSkeleton />
          ) : items.length === 0 ? (
            <Empty
              title={copy.emptyTitle}
              body={copy.emptyHint}
              action={
                <Button
                  label={w.retry}
                  onPress={() => void refreshVideoCatalog(true)}
                />
              }
            />
          ) : (
            <Text style={[s.caption, { textAlign: 'center' }]}>
              {copy.totalCount(items.length)}
            </Text>
          )
        }
      >
        {isAllTab && continueItems.length > 0 ? (
          <View style={{ gap: 8 }}>
            <Text style={s.label}>{copy.continueWatching}</Text>
            <ScrollView
              horizontal
              nestedScrollEnabled
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ gap: 10 }}
            >
              {continueItems.map(({ video: item, positionSec, pct }) => {
                const thumb = item.coverUrl
                  ? { uri: item.coverUrl }
                  : art[item.pic % art.length]
                return (
                  <View
                    key={item.id}
                    style={[
                      styles.resumeCard,
                      {
                        backgroundColor: colors.white,
                        borderColor: colors.line,
                      },
                    ]}
                  >
                    <Tap
                      label={`${copy.continueWatching} ${item.title}`}
                      onPress={() => openVideo(item)}
                    >
                      <View style={styles.resumeThumb}>
                        <RemoteImage
                          src={thumb}
                          kind="photo"
                          dark
                          compact
                          style={StyleSheet.absoluteFill}
                        />
                        <LinearGradient
                          pointerEvents="none"
                          colors={['rgba(9,12,17,0.34)', 'transparent', 'rgba(9,12,17,0.75)']}
                          locations={[0, 0.35, 1]}
                          style={StyleSheet.absoluteFill}
                        />
                        <View style={styles.resumeTimePill}>
                          <Text style={styles.tagText}>
                            {copy.watchedAt(formatVideoTime(positionSec))}
                          </Text>
                        </View>
                        <View pointerEvents="none" style={styles.progressTrack}>
                          <View style={[styles.progressFill, { width: `${pct}%` }]} />
                        </View>
                      </View>
                      <Text
                        numberOfLines={1}
                        style={[
                          s.caption,
                          {
                            color: colors.ink,
                            fontWeight: '600',
                            paddingHorizontal: 8,
                            paddingVertical: 6,
                          },
                        ]}
                      >
                        {item.title}
                      </Text>
                    </Tap>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`${copy.removeResume} ${item.title}`}
                      hitSlop={8}
                      onPress={() => {
                        tapLight()
                        if (removeVideoResume(item.id)) {
                          toast.show({ title: copy.resumeRemoved, tone: 'info' })
                        }
                      }}
                      style={({ pressed }) => [
                        styles.resumeRemoveBtn,
                        pressed && { opacity: 0.7 },
                      ]}
                    >
                      <Close size={12} color={cinemaPalette.ink} strokeWidth={2.2} />
                    </Pressable>
                  </View>
                )
              })}
            </ScrollView>
          </View>
        ) : null}
      </FeedList>
    )
  })

  return (
    <SafeScreen>
      <HomeBar
        title={w.tabs[2]}
        action={
          <Icon
            icon={searchOpen ? Close : Search}
            surface
            color={searchOpen ? colors.green : colors.ink}
            label={searchOpen ? copy.searchClear : copy.searchPlaceholder}
            onPress={toggleSearchBar}
          />
        }
      >
        {!searchOpen ? (
          <Segments
            items={[...copy.categories]}
            active={tabIndex}
            progress={pager.progress}
            select={pager.goTo}
          />
        ) : null}
      </HomeBar>

      {searchOpen ? (
        <Animated.View
          entering={FadeIn.duration(160).reduceMotion(ReduceMotion.System)}
          style={{
            paddingHorizontal: pageGutter(width),
            paddingTop: 10,
            paddingBottom: 6,
            gap: 8,
            maxWidth: 780,
            width: '100%',
            alignSelf: 'center',
          }}
        >
          <View
            style={[
              s.row,
              {
                minHeight: 48,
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
              ref={searchInputRef}
              style={{
                flex: 1,
                fontSize: 15,
                color: colors.ink,
                paddingVertical: 10,
                textAlignVertical: 'center',
              }}
              accessibilityLabel={copy.searchPlaceholder}
              placeholder={copy.searchPlaceholder}
              placeholderTextColor={colors.muted}
              value={query}
              onFocus={() => setSearchFocused(true)}
              onBlur={() => setSearchFocused(false)}
              onChangeText={(text) => {
                setQuery(text)
                if (remoteSearching) cancelRemoteSearch()
                if (remoteHits !== null) setRemoteHits(null)
              }}
              onSubmitEditing={() => void handleRemoteSearch()}
              returnKeyType="search"
              maxLength={60}
            />
            {query.length > 0 ? (
              <Icon
                icon={Close}
                size={16}
                color={colors.muted}
                label={copy.searchClear}
                onPress={() => {
                  cancelRemoteSearch()
                  setQuery('')
                  setRemoteHits(null)
                  searchInputRef.current?.focus()
                }}
              />
            ) : null}
          </View>
          {!isSearching ? (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={{
                alignItems: 'center',
                gap: 8,
                paddingVertical: 2,
              }}
            >
              <Text style={s.caption}>{copy.searchHotTitle}</Text>
              {copy.searchHotKeywords.map((kw) => (
                <SpringPressable
                  key={kw}
                  label={kw}
                  haptic
                  scaleTo={0.95}
                  onPress={() => {
                    setQuery(kw)
                    setRemoteHits(null)
                    if (scenarioMode === 'normal') {
                      void handleRemoteSearch(kw)
                    }
                  }}
                  style={{
                    minHeight: 34,
                    paddingHorizontal: 12,
                    borderRadius: radii.pill,
                    backgroundColor: colors.tint,
                    borderWidth: StyleSheet.hairlineWidth,
                    borderColor: colors.line,
                    justifyContent: 'center',
                  }}
                >
                  <Text
                    style={{
                      fontSize: 12,
                      fontWeight: '600',
                      color: colors.ink,
                    }}
                  >
                    {kw}
                  </Text>
                </SpringPressable>
              ))}
            </ScrollView>
          ) : (
            <View style={[s.spread, { flexWrap: 'wrap', gap: 8 }]}>
              <Text style={s.caption} accessibilityLiveRegion="polite">
                {remoteSearching
                  ? copy.searchRemoteLoading
                  : remoteHits !== null
                    ? copy.searchRemoteResult(remoteHits.length)
                    : copy.searchLocalResult(searchItems.length)}
              </Text>
              {scenarioMode === 'normal' ? (
                <SpringPressable
                  label={copy.searchRemoteAction}
                  haptic
                  onPress={() => void handleRemoteSearch()}
                  style={{
                    minHeight: 36,
                    paddingHorizontal: 12,
                    borderRadius: radii.pill,
                    backgroundColor: colors.soft,
                    justifyContent: 'center',
                  }}
                >
                  <Text
                    style={{
                      fontSize: 12,
                      fontWeight: '600',
                      color: colors.green,
                    }}
                  >
                    {remoteSearching
                      ? copy.searchRemoteLoading
                      : copy.searchRemoteAction}
                  </Text>
                </SpringPressable>
              ) : null}
            </View>
          )}
        </Animated.View>
      ) : null}

      {isSearching ? (
        <FeedList<CatalogVideo>
          items={searchItems}
          keyOf={(item) => item.id}
          gap={16}
          initialRows={4}
          render={renderVideoCard}
          footer={
            searchItems.length === 0 ? (
              <Empty
                icon={Search}
                title={copy.searchEmptyTitle}
                body={copy.searchEmptyHint}
                action={
                  <Button
                    loading={remoteSearching}
                    label={copy.searchRemoteAction}
                    onPress={() => void handleRemoteSearch()}
                  />
                }
              />
            ) : undefined
          }
        >
          {null}
        </FeedList>
      ) : (
        <TabPager controller={pager} pages={pages} />
      )}
    </SafeScreen>
  )
}

const styles = StyleSheet.create({
  coverWrap: {
    width: '100%',
    aspectRatio: 16 / 9,
    backgroundColor: cinemaPalette.backdrop,
    justifyContent: 'center',
    alignItems: 'center',
  },
  playBadge: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: 'rgba(18, 22, 30, 0.72)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.28)',
    alignItems: 'center',
    justifyContent: 'center',
    paddingLeft: 3,
  },
  metaOverlay: {
    position: 'absolute',
    left: 12,
    right: 12,
    bottom: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  tagPill: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    backgroundColor: 'rgba(9, 12, 17, 0.76)',
  },
  tagText: {
    color: cinemaPalette.ink,
    fontSize: 11,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  progressTrack: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: 3,
    backgroundColor: 'rgba(255,255,255,0.22)',
  },
  progressFill: {
    height: '100%',
    backgroundColor: cinemaPalette.accent,
  },
  resumeCard: {
    width: 176,
    borderRadius: radii.card,
    borderCurve: 'continuous',
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  resumeThumb: {
    width: '100%',
    height: 98,
    backgroundColor: cinemaPalette.backdrop,
    justifyContent: 'flex-end',
  },
  resumeTimePill: {
    alignSelf: 'flex-start',
    marginLeft: 8,
    marginBottom: 8,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 5,
    backgroundColor: 'rgba(9, 12, 17, 0.76)',
  },
  resumeRemoveBtn: {
    position: 'absolute',
    top: 6,
    right: 6,
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: 'rgba(9, 12, 17, 0.68)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255, 255, 255, 0.24)',
    alignItems: 'center',
    justifyContent: 'center',
  },
})
