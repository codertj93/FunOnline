/**
 * N1 · 文章、图片与伴读详情页（src/features/news/Article.tsx）
 *
 * 交互与视觉约束：
 * 1. PV01：通过 resolveReaderTheme(theme, appDark) 统一驱动正文、状态栏、Like（paperTheme）与 ReaderDock（paperTheme），
 *    确保暗色 App 下的暖纸/素白模式心形、面板与伴读队列均具备高对比度；
 * 2. PV11：窄屏或大字号（width < 390 || fontScale > 1.3）浏览个人随笔时将编辑/删除收纳进「更多操作」轻量菜单，
 *    避免 4 个 48pt 顶栏按钮挤压标题；滚动位置通过 ref 记录并配合 useMemo 稳定左右翻篇手势，避免停滚触发多余重建；
 * 3. PV14：无自有配图而回退展示所属期次画报摄影图时，在图注清晰标注「本期画报配图」并保留期次关联与看大图能力；
 * 4. 主题、字号和阅读位置独立于路由，浏览浮层或翻篇绝不自动切歌或抢播。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Linking,
  Pressable,
  StyleSheet,
  Text,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native'
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context'
import { PanelOverlay } from '@/ui/PanelOverlay'
import { Gesture, GestureDetector } from 'react-native-gesture-handler'
import Animated, {
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated'
import { scheduleOnRN } from 'react-native-worklets'
import { router, Stack, useLocalSearchParams, usePathname } from 'expo-router'
import { StatusBar } from 'expo-status-bar'
import Svg, { Circle, Path } from 'react-native-svg'
import { articles } from '@/data/catalog'
import {
  articleCoverSource,
  useLiveArticles,
  useLiveEditions,
  useLivePhotos,
} from '@/data/live'
import type { CatalogArticle } from '@/data/liveSources'
import {
  deleteLocalNote,
  isCoverUriReferenced,
  noteCoverSource,
  useLocalNotes,
  type LocalNote,
} from '@/data/notes'
import { deleteNoteCoverFile } from '@/platform/pickCoverImage'
import { editionCopy } from '../editionCopy'
import { markRead } from '@/data/library'
import { recordVisit } from '@/data/visits'
import { allowedURL } from '@/data/rules'
import { useSession } from '@/platform/player'
import { Icon, Tap, Picture, c, radii, s, useTheme } from '@/ui'
import {
  ChevronLeft,
  ArrowRight,
  Maximize,
  ExternalLink,
  Edit,
  Trash,
} from '@/ui/icons'
import { LiquidSurface } from '@/ui/Glass'
import { usePane } from '@/ui/Window'
import { dialog, toast } from '@/ui/Overlay'
import { w } from '@/ui/words'
import { usePhotoOrigin } from '../photoOrigin'
import { back, Like, Gone } from '../library/shared'
import { copy } from './copy'
import { readingList, resolveReaderTheme, sectionNumber } from './model'
import { useReaderSettings } from './preferences'
import { ReaderTools, papers } from './ReaderTools'
import { ReaderDock, SuggestedSong } from './ReaderDock'

const photographed = new Set(readingList(articles, 1).map((a) => a.id))
/** 按稿件 ID 记住正文滚动锚点（上限 64 篇），停滚记录不触发 React 重渲染或手势重建（PV11）。 */
const articleScrollOffsets = new Map<string, number>()

function rememberArticleOffset(articleId: string, y: number) {
  if (articleScrollOffsets.size >= 64 && !articleScrollOffsets.has(articleId)) {
    const oldest = articleScrollOffsets.keys().next().value
    if (oldest !== undefined) articleScrollOffsets.delete(oldest)
  }
  articleScrollOffsets.set(articleId, y)
}

/** 旧收藏与深链只传稿件 ID，直接阅读默认走完整精选列表（兼容实时文章、收藏快照与个人随笔）。 */
export function Article() {
  const { id, channel, segment } = useLocalSearchParams<{
    id: string
    channel?: string
    segment?: string
  }>()
  const filter = sectionNumber(channel, w.channels.length)
  const chosen = sectionNumber(segment, copy.sections.length)
  const localNotes = useLocalNotes()
  const allArticles = useLiveArticles(true)
  const allPhotos = useLivePhotos(true)
  const { editions: curatedEditions, editionTrackIds } = useLiveEditions()
  const numbered = useMemo(() => readingList(allArticles, 0), [allArticles])
  const items = useMemo<(CatalogArticle | LocalNote)[]>(
    () =>
      chosen === 3 || localNotes.some((n) => n.id === id)
        ? localNotes
        : readingList(
            allArticles,
            chosen,
            filter ? w.channels[filter] : undefined,
          ),
    [allArticles, chosen, filter, localNotes, id],
  )
  // 音频活跃态与当前阅读路径锁存：进入或切入任意文章子页时若无音乐在播则绝不展示底部播放栏；
  // 仅当正在播放/加载（或停留在当前页主动听歌后暂停）时展示自适应毛玻璃伴读栏，离页或关闭即自动隐藏。
  const pathname = usePathname()
  const isArticleFocused = /(?:^|\/)(?:article|story)\//.test(pathname)
  const sessionDismissed = useSession((st) => st.dismissed || st.ids.length === 0)
  const audioActive = useSession(
    (st) => !st.dismissed && st.ids.length > 0 && (st.playing || st.loading),
  )
  const [latchVisit, setLatchVisit] = useState<{ path: string; on: boolean }>({
    path: pathname,
    on: audioActive,
  })
  useEffect(
    () =>
      useSession.subscribe((st) => {
        const running =
          !st.dismissed && st.ids.length > 0 && (st.playing || st.loading)
        if (running && isArticleFocused) {
          setLatchVisit({ path: pathname, on: true })
        } else if (st.dismissed || st.ids.length === 0) {
          setLatchVisit({ path: pathname, on: false })
        }
      }),
    [isArticleFocused, pathname],
  )
  const dockLatched = latchVisit.path === pathname && latchVisit.on
  const showDock =
    isArticleFocused && !sessionDismissed && (audioActive || dockLatched)
  // 撤稿或恢复会改变列表下标。按标识保留正在阅读的文章，路由参数切换时同步目标文章。
  const [selection, setSelection] = useState({ routeId: id, currentId: id })
  const selectedId = selection.routeId === id ? selection.currentId : id
  const index = items.findIndex((item) => item.id === selectedId)
  const { frame, usable: width, fontScale } = usePane()
  const insets = useSafeAreaInsets()
  const { isDark: appDark, colors } = useTheme()
  const { theme, size } = useReaderSettings()
  const effectiveTheme = resolveReaderTheme(theme, appDark)
  const dark = effectiveTheme === 'night'
  const { ink, paper, muted, accent } = papers[effectiveTheme]
  const [showTools, setShowTools] = useState(false)
  const [showNoteActions, setShowNoteActions] = useState(false)
  const [dockHeight, setDockHeight] = useState(64)
  const origin = usePhotoOrigin()
  const [startY, setStartY] = useState(0)
  const initialContentOffset = useMemo(() => ({ x: 0, y: startY }), [startY])
  const entry = items[index]
  const offsetX = useSharedValue(0)
  const scrollY = useSharedValue(0)
  const contentHeight = useSharedValue(0)
  const viewportHeight = useSharedValue(0)
  const reduced = useReducedMotion()
  // 静默换批可能替换同一篇正文的对象，不应把仍在栈内的旧页面重新置顶。
  const recorded = useRef<string | undefined>(undefined)
  useEffect(() => {
    if (!entry || recorded.current === entry.id) return
    recorded.current = entry.id
    markRead(entry.id)
    recordVisit('article', entry.id, 'isLocal' in entry ? undefined : entry)
  }, [entry])

  const turn = useCallback(
    (target: number) => {
      const next = items[target]
      offsetX.set(0)
      if (!next) return
      const y = articleScrollOffsets.get(next.id) ?? 0
      contentHeight.set(0)
      scrollY.set(y)
      setStartY(y)
      setShowNoteActions(false)
      setSelection({ routeId: id, currentId: next.id })
    },
    [id, items, offsetX, scrollY, contentHeight],
  )

  // 斜向手势留给正文纵滚，左右边缘留给系统返回。通过 useMemo 稳定手势实例，减少滚动停靠后的多余重建（PV11）。
  const previous = items[index - 1]
  const next = items[index + 1]
  const canBack = !!previous
  const canAdvance = !!next
  const swipe = useMemo(
    () =>
      Gesture.Pan()
        .hitSlop({ left: -24, right: -24 })
        .activeOffsetX([-20, 20])
        .failOffsetY([-15, 15])
        .onUpdate((e) => {
          const allowed = e.translationX > 0 ? canBack : canAdvance
          if (!reduced) offsetX.set(e.translationX * (allowed ? 0.34 : 0.12))
        })
        .onEnd((e, success) => {
          const forward = e.translationX < 0
          const dx = Math.abs(e.translationX)
          if (
            success &&
            (forward ? canAdvance : canBack) &&
            dx > 1.5 * Math.abs(e.translationY) &&
            (dx > width * 0.25 ||
              (dx > 36 &&
                e.velocityX * e.translationX > 0 &&
                Math.abs(e.velocityX) > 650))
          ) {
            scheduleOnRN(turn, forward ? index + 1 : index - 1)
          }
        })
        .onFinalize(() => {
          offsetX.set(withTiming(0, { duration: 160 }))
        }),
    [canAdvance, canBack, index, offsetX, reduced, turn, width],
  )
  const shift = useAnimatedStyle(() => ({
    transform: [{ translateX: offsetX.get() }],
  }))
  const onScroll = useAnimatedScrollHandler((e) => {
    scrollY.set(e.contentOffset.y)
  })
  // 字号变化或屏幕旋转后可能没有滚动事件，尺寸变化也要重新计算进度。
  const fill = useAnimatedStyle(() => {
    const height = contentHeight.get()
    const viewport = viewportHeight.get()
    const total = height - viewport
    const ratio =
      !height || !viewport
        ? 0
        : total > 0
          ? Math.min(1, Math.max(0, scrollY.get() / total))
          : 1
    return { transform: [{ scaleX: ratio }] }
  })

  if (!entry) return <Gone />
  const isLocal = 'isLocal' in entry && entry.isLocal
  const edition = isLocal
    ? undefined
    : curatedEditions.find((e) => e.article === entry.id)
  const number = isLocal
    ? index + 1
    : Math.max(1, numbered.findIndex((a) => a.id === entry.id) + 1)
  const isLiveArticle = !isLocal && 'isLive' in entry && Boolean(entry.isLive)
  const photo = edition
    ? allPhotos.find((p) => p.id === edition.photo)
    : isLiveArticle
      ? undefined
      : allPhotos.find((p) => !p.isLive && p.pic === entry.pic)
  const hasRemoteImage = !isLocal && 'imageUrl' in entry && Boolean(entry.imageUrl)
  const seedId =
    edition?.track ?? (entry.id === 'sound' ? 'saturn-1' : 'morning-light')
  const showAudio = editionTrackIds.includes(seedId)
  const url = 'url' in entry ? entry.url : null
  const safeURL = url && allowedURL(url) ? url : null
  const mark = isLocal
    ? entry.channel
    : 'sourceName' in entry && entry.sourceName
      ? entry.sourceName
      : photographed.has(entry.id)
        ? copy.photography
        : copy.essay
  const sourceCaption = isLocal
    ? copy.noteSource
    : 'credit' in entry && entry.credit
      ? entry.credit
      : 'sourceName' in entry && entry.sourceName
        ? entry.sourceName
        : w.source
  const licenseCaption =
    !isLocal && 'license' in entry && entry.license ? entry.license : null
  const horizontal = width < 360 ? 17 : 24
  const bottom = Math.max(12, insets.bottom)
  // PV11：窄屏或大字号下将个人随笔的编辑/删除收纳进「更多操作」，避免顶栏 4 钮挤压标题
  const compactNoteActions = isLocal && (width < 390 || fontScale > 1.3)
  const leftSlotWidth = compactNoteActions || width < 390 ? 48 : 96
  const editionTitle = edition
    ? edition.coverTitle ||
      editionCopy.covers[
        curatedEditions.indexOf(edition) % editionCopy.covers.length
      ]
    : undefined

  async function handleDeleteNote() {
    if (!isLocal) return
    const confirmed = await dialog.confirm({
      title: copy.deleteNoteTitle,
      message: copy.deleteNoteMessage,
      confirmLabel: w.remove,
      cancelLabel: w.cancel,
      destructive: true,
    })
    if (!confirmed) return
    if (deleteLocalNote(entry.id)) {
      void deleteNoteCoverFile(entry.coverUri, {
        keepIfReferenced: isCoverUriReferenced,
      })
      toast.show({ title: copy.noteDeleted, tone: 'info' })
      back()
    }
  }
  function saveAnchor(e: NativeSyntheticEvent<NativeScrollEvent>) {
    const y = Math.max(0, e.nativeEvent.contentOffset.y)
    rememberArticleOffset(entry.id, y)
  }

  return (
    <>
    <SafeAreaView
      edges={['top', 'left', 'right']}
      style={[frame, { flex: 1, backgroundColor: paper }]}
    >
      <Stack.Screen options={{ statusBarStyle: dark ? 'light' : 'dark' }} />
      <StatusBar style={dark ? 'light' : 'dark'} />
      <View style={[s.spread, styles.bar]}>
        <View style={{ width: leftSlotWidth }}>
          <Icon label={w.back} icon={ChevronLeft} color={ink} onPress={back} />
        </View>
        <Text
          numberOfLines={1}
          style={[s.label, { color: ink, flex: 1, textAlign: 'center' }]}
        >
          {copy.reading}
        </Text>
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          {isLocal && !compactNoteActions ? (
            <>
              <Icon
                label={copy.editNote}
                icon={Edit}
                color={ink}
                onPress={() =>
                  router.push({
                    pathname: '/news/compose',
                    params: { id: entry.id },
                  })
                }
              />
              <Icon
                label={w.remove}
                icon={Trash}
                color={ink}
                onPress={() => void handleDeleteNote()}
              />
            </>
          ) : null}
          {compactNoteActions ? (
            <Tap
              label={w.moreActions}
              onPress={() => setShowNoteActions(true)}
              style={styles.letter}
            >
              <Svg width={22} height={22} viewBox="0 0 24 24" accessible={false}>
                <Circle cx={5} cy={12} r={1.85} fill={ink} />
                <Circle cx={12} cy={12} r={1.85} fill={ink} />
                <Circle cx={19} cy={12} r={1.85} fill={ink} />
              </Svg>
            </Tap>
          ) : null}
          <Tap
            label={copy.font}
            onPress={() => setShowTools(true)}
            style={styles.letter}
          >
            <Svg width={24} height={22} viewBox="0 0 28 24" accessible={false}>
              <Path
                d="M1.8 18 6 7.5l4.2 10.5M3.5 14h5M12 18l6.2-15 6.4 15m-10-5h7.6"
                fill="none"
                stroke={ink}
                strokeWidth={1.85}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </Svg>
          </Tap>
          <Like kind="articles" id={entry.id} paperTheme={effectiveTheme} />
        </View>
      </View>
      <Animated.View
        pointerEvents="none"
        style={[
          { height: 2, backgroundColor: accent, transformOrigin: 'left' },
          fill,
        ]}
      />
      <Animated.ScrollView
        key={entry.id}
        contentOffset={initialContentOffset}
        onLayout={(e) => viewportHeight.set(e.nativeEvent.layout.height)}
        onContentSizeChange={(_, height) => contentHeight.set(height)}
        onScroll={onScroll}
        onMomentumScrollEnd={saveAnchor}
        onScrollEndDrag={saveAnchor}
        scrollEventThrottle={16}
        contentContainerStyle={{
          paddingHorizontal: horizontal,
          paddingBottom: bottom + (showDock ? dockHeight + 28 : 24),
        }}
        showsVerticalScrollIndicator={false}
      >
        <GestureDetector gesture={swipe}>
          <Animated.View style={[styles.body, shift]}>
            <View style={[s.row, { marginBottom: 12, marginTop: 20 }]}>
              <View
                style={{
                  width: 9,
                  height: 9,
                  borderRadius: 5,
                  backgroundColor: c.lime,
                }}
              />
              <Text style={[s.eyebrow, { color: accent }]}>
                {mark}　/　{copy.number(number)}
              </Text>
            </View>
            <Text
              accessibilityRole="header"
              style={[
                s.feature,
                {
                  color: ink,
                  fontSize: width < 351 ? 29 : 34,
                  lineHeight: width < 351 ? 39 : 45,
                  marginBottom: 19,
                },
              ]}
            >
              {entry.id === 'tram'
                ? entry.title.replace('，', '，\n')
                : entry.title}
            </Text>
            {entry.body &&
            (isLocal && entry.coverUri ? true : hasRemoteImage || Boolean(photo)) ? (
              isLocal && entry.coverUri ? (
                <Picture
                  src={noteCoverSource(entry)}
                  ratio={1.49}
                  radius={radii.media}
                  priority="high"
                />
              ) : hasRemoteImage ? (
                <Picture
                  src={articleCoverSource(entry)}
                  ratio={1.49}
                  radius={radii.media}
                  priority="high"
                  kind="article"
                />
              ) : photo ? (
                <View ref={origin.bind(photo.id)} collapsable={false}>
                  <Tap
                    label={copy.photo}
                    onPress={() => origin.open(photo.id, [photo.id])}
                  >
                    <Picture
                      src={articleCoverSource({
                        pic: entry.pic,
                        imageUrl: photo.imageUrl,
                      })}
                      ratio={1.49}
                      focusY={entry.pic === 7 ? 76 : 50}
                      radius={radii.media}
                      priority="high"
                      kind="article"
                    />
                  </Tap>
                  <View pointerEvents="none" style={StyleSheet.absoluteFill}>
                    <LiquidSurface dark style={styles.expand}>
                      <Maximize size={17} color={c.white} />
                    </LiquidSurface>
                  </View>
                </View>
              ) : null
            ) : null}
            <Text
              style={[
                s.caption,
                { color: muted, marginTop: 7, marginBottom: 18, fontSize: 12 },
              ]}
            >
              {entry.body && isLocal && entry.coverUri
                ? copy.figure(number, copy.customCoverBadge) + '　·　'
                : photo && entry.body && !hasRemoteImage
                  ? (edition
                      ? `${copy.editionPhotoCaption}　·　${copy.figure(number, editionTitle ?? photo.title)}`
                      : copy.figure(number, photo.title)) + '　·　'
                  : ''}
              {sourceCaption}　·　{entry.date}
            </Text>
            <Text
              selectable
              style={{
                color: ink,
                fontFamily: s.feature.fontFamily,
                fontSize: size,
                lineHeight: Math.round(size * 1.85),
              }}
            >
              {entry.body || w.noSummary}
            </Text>
            {licenseCaption ? (
              <Text
                style={[
                  s.caption,
                  { color: muted, marginTop: 14, fontSize: 12 },
                ]}
              >
                {licenseCaption}
              </Text>
            ) : null}
            {safeURL && (
              <Tap
                label={w.open}
                style={[s.row, { minHeight: 52 }]}
                onPress={() =>
                  void Linking.openURL(safeURL).catch(() =>
                    toast.show({ title: w.linkError, tone: 'error' }),
                  )
                }
              >
                <ExternalLink color={accent} size={20} />
                <Text style={[s.label, { color: accent }]}>{w.open}</Text>
              </Tap>
            )}
            {showAudio && (
              <SuggestedSong
                seedId={seedId}
                queue={editionTrackIds}
                ink={ink}
                muted={muted}
                accent={accent}
                dark={dark}
              />
            )}
            <View
              style={{
                marginTop: 28,
                borderTopWidth: StyleSheet.hairlineWidth,
                borderColor: muted,
                gap: 12,
                paddingTop: 14,
              }}
            >
              {[1, -1].map((step) => {
                const target = items[index + step]
                const disabled = !target
                const label = step === 1 ? w.nextArticle : w.prevArticle
                return (
                  <Tap
                    key={step}
                    disabled={disabled}
                    label={disabled ? label : label + '，' + target.title}
                    style={[s.spread, { minHeight: 52 }]}
                    onPress={() => turn(index + step)}
                  >
                    <View style={{ flex: 1, gap: 4 }}>
                      <Text style={[s.caption, { color: muted }]}>{label}</Text>
                      {!disabled && (
                        <Text
                          style={[
                            s.feature,
                            { color: ink, fontSize: 17, lineHeight: 24 },
                          ]}
                        >
                          {target.title}
                        </Text>
                      )}
                    </View>
                    <View style={{ transform: [{ scaleX: step }] }}>
                      <ArrowRight size={18} color={ink} />
                    </View>
                  </Tap>
                )
              })}
            </View>
          </Animated.View>
        </GestureDetector>
      </Animated.ScrollView>
      {showDock && (
        <View
          pointerEvents="box-none"
          onLayout={(e) => setDockHeight(e.nativeEvent.layout.height)}
          style={{
            position: 'absolute',
            bottom,
            left: fontScale > 1.4 || width < 351 ? 8 : 16,
            right: width < 351 ? 8 : 16,
          }}
        >
          <ReaderDock
            seedId={seedId}
            queue={editionTrackIds}
            paperTheme={effectiveTheme}
          />
        </View>
      )}
    </SafeAreaView>
    {showTools && <ReaderTools close={() => setShowTools(false)} />}
    {showNoteActions && isLocal ? (
      <PanelOverlay onClose={() => setShowNoteActions(false)}>
        <Pressable
          style={[StyleSheet.absoluteFill, { backgroundColor: '#12131540' }]}
          accessibilityRole="button"
          accessibilityLabel={w.close}
          onPress={() => setShowNoteActions(false)}
        />
        <SafeAreaView
          pointerEvents="box-none"
          style={[frame, { flex: 1, alignItems: 'flex-end' }]}
        >
          <View
            accessibilityViewIsModal
            onAccessibilityEscape={() => setShowNoteActions(false)}
            style={{
              marginTop: 54,
              marginHorizontal: 14,
              minWidth: 188,
              maxWidth: 260,
              borderRadius: radii.modal,
              borderCurve: 'continuous',
              borderWidth: StyleSheet.hairlineWidth,
              borderColor: ink + '40',
              backgroundColor: paper,
              padding: 8,
              gap: 4,
            }}
          >
            <Tap
              label={copy.editNote}
              onPress={() => {
                setShowNoteActions(false)
                router.push({
                  pathname: '/news/compose',
                  params: { id: entry.id },
                })
              }}
              style={[styles.menuRow]}
            >
              <Edit size={18} color={ink} />
              <Text style={[s.label, { color: ink }]}>{copy.editNote}</Text>
            </Tap>
            <Tap
              label={w.remove}
              onPress={() => {
                setShowNoteActions(false)
                void handleDeleteNote()
              }}
              style={[styles.menuRow]}
            >
              <Trash size={18} color={dark ? '#FF8A7A' : colors.red} />
              <Text
                style={[
                  s.label,
                  { color: dark ? '#FF8A7A' : colors.red },
                ]}
              >
                {w.remove}
              </Text>
            </Tap>
          </View>
        </SafeAreaView>
      </PanelOverlay>
    ) : null}
    </>
  )
}
const styles = StyleSheet.create({
  bar: {
    minHeight: 52,
    paddingHorizontal: 10,
    width: '100%',
    maxWidth: 700,
    alignSelf: 'center',
  },
  body: { width: '100%', maxWidth: 640, alignSelf: 'center' },
  letter: {
    width: 48,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  menuRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 48,
    paddingHorizontal: 12,
    borderRadius: radii.chip,
    borderCurve: 'continuous',
  },
  expand: {
    position: 'absolute',
    bottom: 10,
    right: 10,
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
})
