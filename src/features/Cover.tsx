/**
 * W1 · 画报封面（纯粹的 一图 · 一文 · 一曲 视觉门面）
 *
 * 产品与视觉架构：
 * 1. 画报专注于静帧摄影策展、伴读短笺与本期配乐，与独立一级主模块「放映」（动态视频）彻底解耦；
 * 2. 顶栏由全宽 5 段杂志期号进度条、左侧「● 画报」报头与右侧单一暗色液态玻璃「壁纸库」胶囊构成，
 *    视觉重心克制纯净，把绝大部分画幅留给当日摄影主视觉；
 * 3. 中段标题按中文字符数智能计算宋体字号以杜绝七字孤字折行，期号胶囊与暗幕梯度保证任意明暗封面可读；
 * 4. 底部以一张统一暗色半透明伴读卡整合「本期伴读」与「本期配乐」，左右 1:1 跟手换期绝不抢占在播音乐。
 */
import { useCallback, useEffect } from 'react'
import {
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native'
import { Image } from 'expo-image'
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
import {
  ChevronLeft,
  ChevronRight,
  Journal,
  Landscape,
} from '@/ui/icons'
import { LiquidSurface, useFloatingClearance } from '@/ui/Glass'
import { toast } from '@/ui/Overlay'
import { RemoteImage } from '@/ui/RemoteImage'
import { CoverSkeleton, EditorialReveal } from '@/ui/Skeleton'
import { TabPager, useTabPager } from '@/ui/TabPager'
import { useTabReselect } from '@/ui/tabEvents'
import { usePane } from '@/ui/Window'
import { w } from '@/ui/words'
import { usePhotoOrigin } from './photoOrigin'
import { Like } from './library/shared'
import { editionCopy as copy } from './editionCopy'

/** 封面顶部全宽分段进度条：等宽排布，跟随 TabPager 的 UI 线程 progress 实时点亮当期。 */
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
      backgroundColor: interpolateColor(
        focus,
        [0, 1],
        ['rgba(255,255,255,0.28)', '#FF9965'],
      ),
      opacity: 0.72 + focus * 0.28,
    }
  })
  return (
    <Animated.View
      style={[{ flex: 1, height: 2.5, borderRadius: 2 }, animStyle]}
    />
  )
}

/** 分离播放订阅，时间进度更新不触发封面图片与顶栏的重新布局。 */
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
    <View style={[s.row, styles.soundRow]}>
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
        <View style={{ flex: 1, gap: 2 }}>
          <Text numberOfLines={1} style={styles.soundTitle}>
            {item.title}
          </Text>
          <Text numberOfLines={1} style={styles.soundMeta}>
            {different || showStatus ? caption : copy.issue}
            {item.artist ? ` · ${item.artist}` : ''} ·{' '}
            {Math.floor(item.seconds / 60)}:
            {String(item.seconds % 60).padStart(2, '0')}
          </Text>
        </View>
      </Tap>
      {different ? (
        <Tap
          label={copy.issue}
          onPress={() => play(queue, index)}
          style={styles.restoreTrackPill}
        >
          <Text maxFontSizeMultiplier={1.2} style={styles.restoreTrackText}>
            {copy.issue}
          </Text>
        </Tap>
      ) : null}
      <Icon dark surface solid size={19} color={c.white} {...control} />
    </View>
  )
}

/** 根据标题字数与屏幕宽度智能计算封面宋体字号，避免 7–8 字中文标题出现孤字折行。 */
function computeCoverTitleSize(
  title: string,
  compact: boolean,
  fontScale: number,
): number {
  const len = Array.from(title.trim()).length
  if (compact || fontScale > 1.25) {
    return len >= 7 ? 27 : 31
  }
  if (len >= 9) return 30
  if (len >= 7) return 33
  return 38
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

  // 二次点击「画报」Tab 时平滑跳回第 1 期，形成一致的导航回顶闭环
  const handleTabReselect = useCallback(() => {
    if (i !== 0) pager.goTo(0)
  }, [i, pager])
  useTabReselect('(wall)', handleTabReselect)

  // 静默预解码相邻两期封面图，消除换期时的短暂黑帧或解码延迟
  useEffect(() => {
    if (curated.length <= 1) return
    const uris: string[] = []
    for (const delta of [-1, 1]) {
      const neighbor = curated[(i + delta + curated.length) % curated.length]
      const photo = allPhotos.find((p) => p.id === neighbor?.photo)
      if (!photo) continue
      const src = photoSource(photo)
      if (typeof src !== 'number' && src.uri) uris.push(src.uri)
    }
    if (uris.length > 0) {
      void Image.prefetch(uris, 'memory-disk').catch(() => {})
    }
  }, [i, curated, allPhotos])

  const { frame, height, usable, fontScale } = usePane()
  const safe = useSafeAreaInsets()
  const bottom = useFloatingClearance()
  const origin = usePhotoOrigin((id) => {
    const n = curated.findIndex((x) => x.photo === id)
    if (n >= 0) pager.goTo(n, false)
  })
  const compact = usable < 360 || height < 690
  const pad = compact ? 16 : 20

  const pages = curated.map((item, pageIndex) => {
    const photo = allPhotos.find((p) => p.id === item.photo)
    const article = allArticles.find((a) => a.id === item.article)
    const coverSrc = photo ? photoSource(photo) : art[0]
    const coverTitle =
      item.coverTitle || copy.covers[pageIndex % copy.covers.length]
    const titleSize = computeCoverTitleSize(coverTitle, compact, fontScale)
    const creditLine = [photo?.sourceName, photo?.credit]
      .filter(Boolean)
      .join(' · ')
    const open = () => origin.open(item.photo, order)

    return (
      <View key={item.photo} style={{ flex: 1, backgroundColor: '#071426' }}>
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
            style={{ width: '100%', height: '78%' }}
          />
          <LinearGradient
            pointerEvents="none"
            colors={[
              '#050E1ED6',
              '#050E1E24',
              '#06122400',
              '#0714269E',
              '#071426F0',
              '#071426',
            ]}
            locations={[0, 0.22, 0.42, 0.60, 0.76, 1]}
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
              progressViewOffset={safe.top + 60}
            />
          }
          contentContainerStyle={{
            flexGrow: 1,
            paddingTop: safe.top + 68,
            paddingLeft: safe.left + pad,
            paddingRight: safe.right + pad,
            paddingBottom: bottom,
          }}
        >
          {/* 顶部大片留白区：轻触全幅摄影直达高清壁纸预览 */}
          <Tap
            label={coverTitle}
            onPress={open}
            style={{ flex: 1, minHeight: compact ? 130 : 180 }}
          >
            <View />
          </Tap>

          <View style={{ maxWidth: 660, width: '100%', alignSelf: 'center' }}>
            {/* 期号与可逆切期控件 */}
            <View style={[s.row, { marginBottom: 2 }]}>
              <View style={styles.issuePill}>
                <Text
                  numberOfLines={1}
                  maxFontSizeMultiplier={1.35}
                  style={styles.no}
                >
                  {slotLabel} · {copy.vol(pageIndex, order.length)}
                </Text>
              </View>
              <View style={{ flex: 1 }} />
              <Icon
                color="white"
                dark
                surface
                size={20}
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
                size={20}
                icon={ChevronRight}
                label={copy.next}
                onPress={() => pager.goTo((pageIndex + 1) % curated.length)}
              />
            </View>

            {/* 封面主标题与收藏心形 */}
            <View style={[s.row, { alignItems: 'center' }]}>
              <Tap label={coverTitle} style={{ flex: 1 }} onPress={open}>
                <Text
                  numberOfLines={2}
                  style={[
                    styles.title,
                    {
                      fontSize: titleSize,
                      lineHeight: Math.round(titleSize * 1.24),
                    },
                  ]}
                >
                  {coverTitle}
                </Text>
              </Tap>
              <Like kind="photos" id={item.photo} dark />
            </View>

            {creditLine ? (
              <Text numberOfLines={1} style={styles.creditText}>
                {creditLine}
              </Text>
            ) : null}

            {/* 一体化画报伴读卡：纯粹收束「本期伴读（一文）」与「本期配乐（一曲）」 */}
            <View style={styles.companionCard}>
              {article ? (
                <Tap
                  label={article.title}
                  style={styles.deckRow}
                  onPress={() =>
                    router.push({
                      pathname: '/story/[id]',
                      params: { id: item.article },
                    })
                  }
                >
                  <View style={styles.deckLeadBox}>
                    <View style={styles.articleLeadBadge}>
                      <Journal size={15} color="#FFAD80" />
                    </View>
                  </View>
                  <View style={{ flex: 1, gap: 1 }}>
                    <Text maxFontSizeMultiplier={1.2} style={styles.deckKicker}>
                      本期伴读
                    </Text>
                    <Text
                      numberOfLines={1}
                      maxFontSizeMultiplier={1.3}
                      style={styles.deckTitle}
                    >
                      {article.title}
                    </Text>
                  </View>
                  <ChevronRight size={16} color="rgba(255,255,255,0.52)" />
                </Tap>
              ) : null}

              {article ? <View style={styles.deckDivider} /> : null}

              <Soundtrack index={pageIndex} queue={queue} />
            </View>
          </View>
        </ScrollView>
      </View>
    )
  })

  return (
    <View style={[frame, { flex: 1, backgroundColor: '#071426' }]}>
      <Stack.Screen options={{ statusBarStyle: 'light' }} />
      {showSkeleton ? (
        <CoverSkeleton />
      ) : (
        <EditorialReveal style={{ flex: 1 }}>
          <TabPager controller={pager} pages={pages} />
        </EditorialReveal>
      )}
      {/* 固定顶栏：全宽期号进度条 + 左侧画报报头 + 右侧一体化液态玻璃「壁纸库」胶囊 */}
      <View
        pointerEvents="box-none"
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          right: 0,
          paddingTop: safe.top + 6,
          paddingLeft: safe.left + pad,
          paddingRight: safe.right + pad,
          gap: 10,
        }}
      >
        <View style={[s.row, { gap: 5 }]}>
          {order.map((id, k) => (
            <CoverIndicatorBar key={id} index={k} progress={pager.progress} />
          ))}
        </View>
        <View style={[s.row, { justifyContent: 'space-between', minHeight: 42 }]}>
          <View style={[s.row, { gap: 8 }]}>
            <View style={styles.dot} />
            <Text accessibilityRole="header" style={styles.masthead}>
              {w.tabs[0]}
            </Text>
          </View>
          <LiquidSurface
            dark
            isInteractive
            tintColor="rgba(10, 18, 32, 0.56)"
            style={styles.galleryCapsule}
          >
            <Tap
              label={copy.gallery}
              onPress={() => router.push('/gallery')}
              style={styles.galleryAction}
            >
              <Landscape size={15} color="#FFFFFFF2" />
              <Text maxFontSizeMultiplier={1.25} style={styles.galleryLabel}>
                {copy.gallery}
              </Text>
              <ChevronRight size={14} color="rgba(255,255,255,0.62)" />
            </Tap>
          </LiquidSurface>
        </View>
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  masthead: {
    color: 'white',
    fontSize: 21,
    lineHeight: 26,
    fontWeight: '700',
    letterSpacing: 0.4,
    textShadowColor: 'rgba(0, 0, 0, 0.45)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 4,
  },
  dot: { width: 9, height: 9, borderRadius: 5, backgroundColor: '#FF864E' },
  galleryCapsule: {
    borderRadius: 999,
    borderCurve: 'continuous',
  },
  galleryAction: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    minHeight: 38,
    paddingLeft: 13,
    paddingRight: 10,
  },
  galleryLabel: {
    color: '#FFFFFFF5',
    fontSize: 13,
    fontWeight: '600',
    letterSpacing: 0.2,
  },
  issuePill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: 'rgba(8, 17, 32, 0.52)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255, 255, 255, 0.16)',
  },
  no: {
    color: '#FFFFFFEC',
    fontWeight: '700',
    letterSpacing: 1.2,
    fontSize: 11,
    fontVariant: ['tabular-nums'],
  },
  title: {
    color: 'white',
    fontFamily: Platform.OS === 'ios' ? 'Songti SC' : 'serif',
    fontWeight: '700',
    letterSpacing: 0.6,
    textShadowColor: 'rgba(0, 0, 0, 0.42)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 6,
  },
  creditText: {
    color: 'rgba(255, 255, 255, 0.72)',
    fontSize: 12,
    lineHeight: 17,
    marginTop: 2,
    marginBottom: 12,
    textShadowColor: 'rgba(0, 0, 0, 0.35)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 4,
  },
  companionCard: {
    borderRadius: 20,
    borderCurve: 'continuous',
    backgroundColor: 'rgba(13, 25, 44, 0.74)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255, 255, 255, 0.15)',
    overflow: 'hidden',
  },
  deckRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    minHeight: 52,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  deckLeadBox: {
    width: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  articleLeadBadge: {
    width: 36,
    height: 28,
    borderRadius: 8,
    borderCurve: 'continuous',
    backgroundColor: 'rgba(255, 153, 101, 0.16)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255, 173, 128, 0.28)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  deckKicker: {
    color: '#FFAD80',
    fontSize: 11,
    lineHeight: 14,
    fontWeight: '600',
    letterSpacing: 0.3,
  },
  deckTitle: {
    color: '#FFFFFFF0',
    fontSize: 14,
    lineHeight: 19,
    fontWeight: '500',
  },
  deckDivider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: 'rgba(255, 255, 255, 0.10)',
    marginLeft: 65,
    marginRight: 14,
  },
  soundRow: {
    gap: 8,
    paddingLeft: 14,
    paddingRight: 8,
    paddingVertical: 9,
    minHeight: 60,
  },
  disc: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderColor: '#191918',
    borderWidth: 4,
  },
  soundTitle: {
    color: '#FFFFFFF5',
    fontSize: 14,
    lineHeight: 19,
    fontWeight: '600',
  },
  soundMeta: {
    color: 'rgba(255, 255, 255, 0.72)',
    fontSize: 12,
    lineHeight: 16,
    fontVariant: ['tabular-nums'],
  },
  restoreTrackPill: {
    minHeight: 32,
    paddingHorizontal: 9,
    borderRadius: 999,
    backgroundColor: 'rgba(255, 255, 255, 0.12)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255, 255, 255, 0.18)',
    justifyContent: 'center',
  },
  restoreTrackText: {
    color: '#FFFFFFEB',
    fontSize: 11,
    fontWeight: '600',
  },
})
