/**
 * W1 · 画报封面（一图 · 一文 · 一曲）
 *
 * 采用原生水平分页容器（TabPager）挂载全部当日策展期次：
 * - 左右拖拽时整页封面大图、标题与伴读卡片 1:1 跟手滑入相邻期次，彻底消除切换抖动；
 * - 顶部期号进度条与画报头部固定不晃动，换期绝不抢占全局音频会话；
 * - 离线演练或断网时自动回落内置 4 期本地样板。
 */
import {
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import Animated, {
  interpolateColor,
  useAnimatedStyle,
  type SharedValue,
} from 'react-native-reanimated'
import { LinearGradient } from 'expo-linear-gradient'
import { Stack, router } from 'expo-router'
import { art } from '@/data/catalog'
import { useIssueIndex } from '@/data/editions'
import {
  photoSource,
  refreshLiveContent,
  shouldShowSkeleton,
  useLiveArticles,
  useLiveEditions,
  useLivePhotos,
  useLiveStatus,
} from '@/data/live'
import {
  findTrack,
  trackCoverSource,
  useLocalTracks,
  useRemoteTracks,
} from '@/data/localTracks'
import { useSoundtrack } from './useSoundtrack'
import { play, prepare } from '@/platform/player'
import { c, s, Icon, Tap } from '@/ui'
import { ArrowRight, ChevronLeft, ChevronRight, Landscape } from '@/ui/icons'
import { useFloatingClearance } from '@/ui/Glass'
import { toast } from '@/ui/Overlay'
import { RemoteImage } from '@/ui/RemoteImage'
import { CoverSkeleton, EditorialReveal } from '@/ui/Skeleton'
import { TabPager, useTabPager } from '@/ui/TabPager'
import { usePane } from '@/ui/Window'
import { w } from '@/ui/words'
import { usePhotoOrigin } from './photoOrigin'
import { Like } from './library/shared'
import { editionCopy as copy } from './editionCopy'

/** 封面顶部单段进度条：跟随 TabPager 的 UI 线程 progress 1:1 实时伸缩变色。 */
function CoverIndicatorBar({
  index,
  progress,
}: {
  index: number
  progress: SharedValue<number>
}) {
  const animStyle = useAnimatedStyle(() => {
    const focus = Math.max(0, Math.min(1, 1 - Math.abs(progress.get() - index)))
    return {
      width: 16 + focus * 21,
      backgroundColor: interpolateColor(
        focus,
        [0, 1],
        ['rgba(255,255,255,0.40)', '#FF905C'],
      ),
    }
  })
  return <Animated.View style={[{ height: 3, borderRadius: 2 }, animStyle]} />
}

/** 分离播放订阅，时间进度更新不触发封面图片和导航的重新布局。 */
function Soundtrack({
  index,
  queue,
}: {
  index: number
  queue: string[]
}) {
  useLocalTracks()
  useRemoteTracks()
  const { active, caption, showStatus, control } = useSoundtrack(
    index,
    queue,
  )
  const featured = findTrack(queue[index])
  const item = active ?? featured
  if (!item || !featured) return null
  const different = item.id !== featured.id
  function open() {
    if (!active) prepare(queue, index)
    router.push('/player')
  }
  const discSrc = trackCoverSource(item)
  return (
    <View style={[s.row, styles.sound]}>
      <Tap
        onPress={open}
        label={item.title}
        style={[s.row, { flex: 1, gap: 11 }]}
      >
        <RemoteImage
          src={discSrc}
          kind="music"
          dark
          compact
          style={styles.disc}
        />
        <View style={{ flex: 1 }}>
          <Text numberOfLines={2} style={[s.label, styles.light]}>
            {item.title}
          </Text>
          <Text numberOfLines={1} style={[s.caption, { color: '#E0E0E0' }]}>
            {different || showStatus ? caption : copy.issue}
            {item.artist ? ` · ${item.artist}` : ''} ·{' '}
            {Math.floor(item.seconds / 60)}:
            {String(item.seconds % 60).padStart(2, '0')}
          </Text>
        </View>
      </Tap>
      {different && (
        <Tap
          label={copy.issue}
          onPress={() => play(queue, index)}
          style={{ minHeight: 48, justifyContent: 'center' }}
        >
          <Text style={[s.caption, styles.light]}>{copy.issue}</Text>
        </Tap>
      )}
      <Icon dark surface solid color={c.white} {...control} />
    </View>
  )
}

/** 无障碍字号和横屏时允许纵向滚动，导航与底部避让不依赖固定状态栏尺寸。 */
export function Cover() {
  const live = useLiveEditions()
  const allPhotos = useLivePhotos()
  const allArticles = useLiveArticles()
  const { sourceState, refreshing, livePhotosCount } = useLiveStatus()
  const showSkeleton = shouldShowSkeleton({
    sourceState,
    refreshing,
    hasDomainLiveItems: livePhotosCount > 0,
  })
  const curated = live.editions
  const queue = live.editionTrackIds
  const slotLabel = w.editionSlots[live.slotIndex]
  const order = curated.map((e) => e.photo)

  async function handleQuickRefresh() {
    if (refreshing) return
    const ok = await refreshLiveContent(true, true)
    toast.show({
      title: ok ? w.liveRefreshed : w.liveRefreshFail,
      tone: ok ? 'success' : 'info',
    })
  }
  const rawIndex = useIssueIndex()
  const i = ((rawIndex % curated.length) + curated.length) % curated.length
  const setIssue = (next: number) =>
    useIssueIndex.setState(
      ((next % curated.length) + curated.length) % curated.length,
      true,
    )
  const pager = useTabPager(curated.length, i, setIssue)

  const { frame, height, usable, fontScale } = usePane()
  const safe = useSafeAreaInsets()
  const bottom = useFloatingClearance()
  const origin = usePhotoOrigin((id) => {
    const n = curated.findIndex((x) => x.photo === id)
    if (n >= 0) pager.goTo(n, false)
  })
  const compact = usable < 360 || height < 690
  const pad = compact ? 16 : 22

  const pages = curated.map((item, pageIndex) => {
    const photo = allPhotos.find((p) => p.id === item.photo)
    const article = allArticles.find((a) => a.id === item.article)
    const coverSrc = photo ? photoSource(photo) : art[0]
    const coverTitle =
      item.coverTitle || copy.covers[pageIndex % copy.covers.length]
    const creditLine = [photo?.sourceName, photo?.credit]
      .filter(Boolean)
      .join(' · ')
    const open = () => origin.open(item.photo, order)

    return (
      <View key={item.photo} style={{ flex: 1, backgroundColor: '#091528' }}>
        <View
          ref={origin.bind(item.photo)}
          collapsable={false}
          style={StyleSheet.absoluteFill}
        >
          <RemoteImage
            src={coverSrc}
            kind="photo"
            dark
            recyclingKey={item.photo}
            transition={typeof coverSrc === 'number' ? 0 : 260}
            style={{ width: '100%', height: '76%' }}
          />
          <LinearGradient
            pointerEvents="none"
            colors={[
              '#061124C0',
              '#06112400',
              '#06112400',
              '#071426BD',
              '#071426',
              '#071426',
            ]}
            locations={[0, 0.28, 0.44, 0.62, 0.76, 1]}
            style={StyleSheet.absoluteFill}
          />
        </View>
        <ScrollView
          nestedScrollEnabled
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl
              refreshing={refreshing && !showSkeleton}
              onRefresh={() => void handleQuickRefresh()}
              tintColor="#FF9965"
              colors={['#FF9965']}
              progressViewOffset={safe.top + 56}
            />
          }
          contentContainerStyle={{
            flexGrow: 1,
            paddingTop: safe.top + 66,
            paddingLeft: safe.left + pad,
            paddingRight: safe.right + pad,
            paddingBottom: bottom,
          }}
        >
          <Tap
            label={coverTitle}
            onPress={open}
            style={{ flex: 1, minHeight: 120 }}
          >
            <View />
          </Tap>
          <View style={{ maxWidth: 660, width: '100%', alignSelf: 'center' }}>
            <View style={s.row}>
              <Text
                numberOfLines={1}
                maxFontSizeMultiplier={1.4}
                style={[styles.light, styles.no]}
              >
                {slotLabel} · {copy.vol(pageIndex, order.length)}
              </Text>
              <Icon
                color="white"
                dark
                surface
                icon={ChevronLeft}
                label={copy.previous}
                onPress={() =>
                  pager.goTo(
                    (pageIndex - 1 + curated.length) % curated.length,
                  )
                }
              />
              <Icon
                color="white"
                dark
                surface
                icon={ChevronRight}
                label={copy.next}
                onPress={() => pager.goTo((pageIndex + 1) % curated.length)}
              />
            </View>
            <View style={s.row}>
              <Tap label={coverTitle} style={{ flex: 1 }} onPress={open}>
                <Text
                  numberOfLines={2}
                  style={[
                    styles.title,
                    { fontSize: compact || fontScale > 1.25 ? 32 : 42 },
                  ]}
                >
                  {coverTitle}
                </Text>
              </Tap>
              <Like kind="photos" id={item.photo} dark />
            </View>
            {creditLine ? (
              <Text
                numberOfLines={1}
                style={[s.caption, { color: '#FFFFFFB8', marginTop: 2 }]}
              >
                {creditLine}
              </Text>
            ) : null}
            {article && (
              <Tap
                label={article.title}
                style={[s.row, { minHeight: 48, gap: 7 }]}
                onPress={() =>
                  router.push({
                    pathname: '/story/[id]',
                    params: { id: item.article },
                  })
                }
              >
                <Text
                  numberOfLines={2}
                  style={[s.body, styles.light, { flexShrink: 1 }]}
                >
                  {article.title}
                </Text>
                <ArrowRight size={19} color="white" />
              </Tap>
            )}
            <Soundtrack index={pageIndex} queue={queue} />
          </View>
        </ScrollView>
      </View>
    )
  })

  return (
    <View style={[frame, { flex: 1, backgroundColor: '#091528' }]}>
      <Stack.Screen options={{ statusBarStyle: 'light' }} />
      {showSkeleton ? (
        <CoverSkeleton />
      ) : (
        <EditorialReveal style={{ flex: 1 }}>
          <TabPager controller={pager} pages={pages} />
        </EditorialReveal>
      )}
      {/* 固定顶栏浮于封面之上，不跟随左右翻页滑动 */}
      <View
        pointerEvents="box-none"
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          right: 0,
          paddingTop: safe.top + 4,
          paddingLeft: safe.left + pad,
          paddingRight: safe.right + pad,
        }}
      >
        <View style={[s.row, { justifyContent: 'space-between' }]}>
          <View style={[s.row, { gap: 9 }]}>
            <View style={styles.dot} />
            <Text accessibilityRole="header" style={[s.section, styles.light]}>
              {w.tabs[0]}
            </Text>
          </View>
          <Tap
            label={copy.gallery}
            onPress={() => router.push('/gallery')}
            style={[s.row, { minHeight: 48, gap: 7 }]}
          >
            <Landscape size={20} color="white" />
            <Text style={[s.label, styles.light]}>{copy.gallery}</Text>
          </Tap>
        </View>
        <View style={[s.row, { gap: 6, paddingTop: 8 }]}>
          {order.map((id, k) => (
            <CoverIndicatorBar key={id} index={k} progress={pager.progress} />
          ))}
        </View>
      </View>
    </View>
  )
}
const styles = StyleSheet.create({
  light: { color: 'white' },
  no: {
    flex: 1,
    fontWeight: '700',
    letterSpacing: 1.7,
    fontSize: 12,
    fontVariant: ['tabular-nums'],
  },
  title: {
    color: 'white',
    fontFamily: Platform.OS === 'ios' ? 'Songti SC' : 'serif',
    fontWeight: '700',
    letterSpacing: 1,
  },
  dot: { width: 10, height: 10, borderRadius: 5, backgroundColor: '#FF7840' },
  sound: {
    gap: 8,
    paddingTop: 14,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderColor: '#FFFFFF55',
    marginTop: 10,
    minHeight: 68,
  },
  disc: {
    width: 46,
    height: 46,
    borderRadius: 23,
    borderColor: '#191918',
    borderWidth: 5,
  },
})
