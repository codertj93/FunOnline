/**
 * M1 · 乐库主页与模块聚合入口（src/features/music/index.tsx）
 *
 * 拆分架构：
 * - Music（本文件）：推荐 / 全部曲目 / 本地音乐 / 最近播放四分页原生滑动视图 + 双端本地音频导入与标签编辑；
 *   推荐主卡并列真实曲名与画报期次副标题（PV07），本地音乐行直接露出收藏并将编辑/删除收纳至 48×48「更多」入口（PV12）；
 * - Playlist.tsx：歌单详情页；
 * - MiniPlayer.tsx：全局唯一悬浮迷你播放条；
 * - PlayerScreen.tsx：全屏黑胶唱机播放器；
 * - Queue.tsx：半屏播放队列抽屉。
 */
import { useState } from 'react'
import { Platform, StyleSheet, Text, View } from 'react-native'
import { router } from 'expo-router'
import Svg, { Circle } from 'react-native-svg'
import { art, tracks, useCatalog } from '@/data/catalog'
import { editionTracks, useIssueIndex } from '@/data/editions'
import {
  refreshLiveContent,
  shouldShowSkeleton,
  useLiveEditions,
  useLiveStatus,
  useLiveTracks,
} from '@/data/live'
import {
  findTrack,
  formatFileSize,
  isLocalTrack,
  isRemoteTrack,
  trackCoverSource,
  updateLocalTrackMeta,
  useLocalTracks,
  useRemoteTracks,
  type LocalTrack,
} from '@/data/localTracks'
import {
  deleteLocalAudioTrack,
  importLocalAudioFiles,
  importLocalAudioFolder,
  type ImportAudioResult,
} from '@/platform/importAudio'
import {
  current,
  play,
  purgeTrackFromSession,
  useRecentSongs,
  useSession,
} from '@/platform/player'
import {
  Badge,
  Button,
  Card,
  Empty,
  HomeBar,
  Icon,
  pageGutter,
  radii,
  SafeScreen,
  Segments,
  Tap,
  TextField,
  useTheme,
} from '@/ui'
import { FeedList } from '@/ui/Feed'
import {
  ChevronRight,
  Edit,
  FolderPlus,
  Import,
  MusicNotes,
  Play,
  QueueIcon,
  Trash,
  Wave,
} from '@/ui/icons'
import { SpringPressable } from '@/ui/Motion'
import { dialog, toast } from '@/ui/Overlay'
import { Record as RecordArtwork, Sleeve } from '@/ui/Record'
import { MusicSkeleton } from '@/ui/Skeleton'
import { TabPager, useTabPager } from '@/ui/TabPager'
import { usePane } from '@/ui/Window'
import { w } from '@/ui/words'
import { editionCopy } from '../editionCopy'
import { Like } from '../library/shared'
import { formatTrackTime } from './controls'
import { musicCopy as copy } from './copy'
import { ArtistLinks } from './Pop'

export { Mini } from './MiniPlayer'
export { Player } from './PlayerScreen'
export { Playlist } from './Playlist'
export { Queue } from './Queue'

/** 三点「更多操作」矢量图标，用于本地音乐行收纳低频的编辑/删除动作（PV12）。 */
function MoreDots({ color }: { color: string }) {
  return (
    <Svg width={18} height={18} viewBox="0 0 24 24" accessible={false}>
      <Circle cx={5.5} cy={12} r={1.8} fill={color} />
      <Circle cx={12} cy={12} r={1.8} fill={color} />
      <Circle cx={18.5} cy={12} r={1.8} fill={color} />
    </Svg>
  )
}

function playlist(id: string) {
  router.push({ pathname: '/music/playlist/[id]', params: { id } })
}

const allSongs = [
  ...editionTracks,
  ...tracks.map((t) => t.id).filter((id) => !editionTracks.includes(id)),
]

/**
 * 乐库顶部推荐专辑标题自适应排版计算：
 * iOS 真机下 Songti SC 缺少拉丁粗体字重，遇英文/长混排 Audius 曲名偶发回退字距漂移、基线裁切或撑破行高；
 * 因此仅对简短纯中文曲名使用宋体，拉丁/混排与长标题统一切换系统无衬线并按字数阶梯收紧字号，
 * 配合容器 flex:1 + minWidth:0 与 numberOfLines={2} 彻底消除偶发排版异常。
 */
export function computeFeaturedTitleMetrics(rawTitle: string): {
  fontSize: number
  lineHeight: number
  useSerif: boolean
} {
  const clean = rawTitle.trim()
  const len = Array.from(clean).length
  const hasLatin = /[A-Za-z0-9]/.test(clean)
  if (!hasLatin) {
    return len <= 8
      ? { fontSize: 22, lineHeight: 29, useSerif: true }
      : { fontSize: 19, lineHeight: 25, useSerif: true }
  }
  if (len <= 14) return { fontSize: 20, lineHeight: 26, useSerif: false }
  if (len <= 26) return { fontSize: 18, lineHeight: 24, useSerif: false }
  return { fontSize: 16.5, lineHeight: 22, useSerif: false }
}

/** 推荐、曲库、本地音乐与最近收听保有独立滚动位置。支持双端本地音频导入、元数据编辑与无抖动切段。 */
export function Music() {
  const { colors, styles: ts } = useTheme()
  const [index, set] = useState(0)
  const [importing, setImporting] = useState(false)
  const [importProgress, setImportProgress] = useState<{
    done: number
    total: number
  } | null>(null)
  const [editingTrack, setEditingTrack] = useState<LocalTrack | null>(null)
  const [editTitle, setEditTitle] = useState('')
  const [editArtist, setEditArtist] = useState('')
  const [expandedLocalId, setExpandedLocalId] = useState<string | null>(null)
  const pager = useTabPager(copy.tabs.length, index, set)
  const q = useCatalog('lists')
  const localTracks = useLocalTracks()
  const liveTracks = useLiveTracks()
  useRemoteTracks()
  const live = useLiveEditions()
  const { refreshing, sourceState, liveTracksCount } = useLiveStatus()
  const showSkeleton = shouldShowSkeleton({
    sourceState,
    refreshing,
    hasDomainLiveItems: liveTracksCount > 0,
  })
  const history = useRecentSongs()
  const active = useSession((state) =>
    state.dismissed ? undefined : current(state),
  )
  const playing = useSession((state) => state.playing)
  const rawIssue = useIssueIndex()
  const activeEditionTracks = live.editionTrackIds
  const activeEditions = live.editions
  const issue =
    ((rawIssue % activeEditions.length) + activeEditions.length) %
    activeEditions.length
  const featured = findTrack(activeEditionTracks[issue])
  const localIds = localTracks.map((t) => t.id)
  const liveIds = liveTracks.map((t) => t.id)
  const combinedSongs = Array.from(new Set([...localIds, ...liveIds, ...allSongs]))
  const { fontScale, usable } = usePane()
  const innerWidth = Math.min(usable, 780) - pageGutter(usable) * 2
  const heroStacked = usable < 350 || fontScale >= 1.3
  const heroArtWidth = heroStacked
    ? Math.min(204, Math.max(148, innerWidth - 32))
    : Math.min(182, Math.max(134, Math.round((innerWidth - 32) * 0.44)))
  const heroArtHeight = Math.round(heroArtWidth / 1.46)
  const title =
    activeEditions[issue]?.coverTitle ??
    editionCopy.covers[issue % editionCopy.covers.length]

  function listen(tabIds: string[], i: number) {
    play(tabIds, i)
    router.push('/player')
  }

  async function runImport(
    task: (
      onProgress: (done: number, total: number) => void,
    ) => Promise<ImportAudioResult>,
  ) {
    if (importing) return
    setImporting(true)
    setImportProgress(null)
    try {
      const res = await task((done, total) =>
        setImportProgress({ done, total }),
      )
      if (res.canceled) return
      const skipped = res.duplicates + res.rejected + res.failed
      if (res.imported.length > 0) {
        pager.goTo(2)
        toast.show({
          title:
            skipped > 0
              ? copy.importPartial(res.imported.length, skipped)
              : copy.importSuccess(res.imported.length),
          tone: 'success',
        })
      } else if (res.duplicates > 0) {
        toast.show({ title: copy.importDuplicate, tone: 'info' })
      } else if (res.rejected > 0) {
        toast.show({ title: copy.importUnsupported, tone: 'error' })
      } else {
        toast.show({ title: copy.importError, tone: 'error' })
      }
    } catch {
      toast.show({ title: copy.importError, tone: 'error' })
    } finally {
      setImporting(false)
      setImportProgress(null)
    }
  }

  const handleImport = () => runImport(importLocalAudioFiles)
  const handleImportFolder = () => runImport(importLocalAudioFolder)

  async function handleDeleteLocal(track: LocalTrack) {
    setExpandedLocalId(null)
    const confirmed = await dialog.confirm({
      title: copy.deleteTrackTitle,
      message: copy.deleteTrackMessage(track.title),
      confirmLabel: w.remove,
      cancelLabel: w.cancel,
      destructive: true,
    })
    if (!confirmed) return
    purgeTrackFromSession(track.id)
    if (await deleteLocalAudioTrack(track.id)) {
      if (editingTrack?.id === track.id) setEditingTrack(null)
      toast.show({ title: copy.deleteTrackDone, tone: 'info' })
    }
  }

  function startEdit(track: LocalTrack) {
    setExpandedLocalId(null)
    setEditingTrack(track)
    setEditTitle(track.title)
    setEditArtist(track.artist)
  }

  function saveEdit() {
    if (!editingTrack) return
    if (
      !updateLocalTrackMeta(editingTrack.id, {
        title: editTitle,
        artist: editArtist,
      })
    ) {
      return
    }
    setEditingTrack(null)
    toast.show({ title: copy.metaUpdated, tone: 'success' })
  }

  const tabQueues = [activeEditionTracks, combinedSongs, localIds, history]

  const pages = copy.tabs.map((_, tabIndex) => {
    const tabQueue = tabQueues[tabIndex]
    const tabSkeleton = tabIndex < 2 && showSkeleton
    const tabItems = tabSkeleton
      ? []
      : tabIndex === 0
        ? tabQueue.slice(0, 4)
        : tabQueue

    return (
      <FeedList<string>
        key={tabIndex}
        items={tabItems}
        keyOf={(id) => id}
        gap={0}
        scrollToTop={index === tabIndex}
        refresh={
          tabIndex === 2
            ? undefined
            : () => {
                void refreshLiveContent(true)
                void q.refetch()
              }
        }
        loading={tabIndex !== 2 && (refreshing || q.isFetching) && !tabSkeleton}
        render={(id, i) => {
          const t = findTrack(id)
          if (!t) return null
          const local = isLocalTrack(t)
          const remote = isRemoteTrack(t)
          const selected = active?.id === id
          const metaParts = [
            selected ? (playing ? w.now : w.paused) : (t.artist ?? w.artist),
            t.seconds > 0
              ? formatTrackTime(t.seconds)
              : local
                ? t.format
                : '0:00',
            local && t.sizeBytes > 0 ? formatFileSize(t.sizeBytes) : '',
            remote && t.genre ? t.genre : '',
          ].filter(Boolean)
          const isExpandedLocal = local && tabIndex === 2 && expandedLocalId === id
          return (
            <View style={ts.rule}>
              <View style={[ts.row, { paddingVertical: 11, gap: 4 }]}>
                <Tap
                  label={w.play + ' ' + t.title + ' ' + metaParts.join(' ')}
                  onPress={() => listen(tabQueue, i)}
                  style={[ts.row, { flex: 1, gap: 13, minHeight: 52 }]}
                >
                  <View
                    style={{
                      width: 56,
                      borderRadius: 28,
                      overflow: 'hidden',
                      backgroundColor: colors.dark,
                      padding: 4,
                    }}
                  >
                    <View style={{ borderRadius: 24, overflow: 'hidden' }}>
                      <Sleeve id={id} src={trackCoverSource(t)} />
                    </View>
                  </View>
                  <View style={{ flex: 1, gap: 3 }}>
                    <View style={[ts.row, { gap: 6 }]}>
                      <Text
                        numberOfLines={1}
                        style={[
                          ts.label,
                          { flexShrink: 1 },
                          selected && { color: colors.green },
                        ]}
                      >
                        {t.title}
                      </Text>
                      {local ? (
                        <Badge text={t.format} />
                      ) : remote ? (
                        <Badge text={w.liveBadge} />
                      ) : null}
                    </View>
                    <Text numberOfLines={1} style={ts.caption}>
                      {metaParts.join(' · ')}
                    </Text>
                  </View>
                </Tap>
                {/* 本地音乐直接露出与全部曲目同态的收藏按钮，编辑/删除收纳进单个 48×48 更多入口（PV12） */}
                <Like kind="tracks" id={id} />
                {local && tabIndex === 2 ? (
                  <SpringPressable
                    label={w.moreActions}
                    selected={isExpandedLocal}
                    haptic
                    scaleTo={0.9}
                    onPress={() =>
                      setExpandedLocalId((prev) => (prev === id ? null : id))
                    }
                    style={{
                      width: 48,
                      height: 48,
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <MoreDots
                      color={isExpandedLocal ? colors.green : colors.muted}
                    />
                  </SpringPressable>
                ) : null}
              </View>
              {isExpandedLocal ? (
                <View
                  style={[
                    ts.row,
                    {
                      paddingLeft: 69,
                      paddingBottom: 12,
                      gap: 10,
                      flexWrap: 'wrap',
                    },
                  ]}
                >
                  <SpringPressable
                    label={copy.editTrackTitle}
                    haptic
                    scaleTo={0.96}
                    onPress={() => startEdit(t)}
                    style={[
                      ts.row,
                      {
                        minHeight: 44,
                        paddingHorizontal: 14,
                        gap: 6,
                        borderRadius: radii.chip,
                        borderCurve: 'continuous',
                        backgroundColor: colors.tint,
                        borderWidth: StyleSheet.hairlineWidth,
                        borderColor: colors.line,
                      },
                    ]}
                  >
                    <Edit size={16} color={colors.ink} />
                    <Text style={[ts.note, { color: colors.ink }]}>
                      {copy.editTrackTitle}
                    </Text>
                  </SpringPressable>
                  <SpringPressable
                    label={w.remove}
                    haptic
                    scaleTo={0.96}
                    onPress={() => void handleDeleteLocal(t)}
                    style={[
                      ts.row,
                      {
                        minHeight: 44,
                        paddingHorizontal: 14,
                        gap: 6,
                        borderRadius: radii.chip,
                        borderCurve: 'continuous',
                        backgroundColor: colors.tint,
                        borderWidth: StyleSheet.hairlineWidth,
                        borderColor: colors.line,
                      },
                    ]}
                  >
                    <Trash size={16} color={colors.red} />
                    <Text style={[ts.note, { color: colors.red }]}>
                      {w.remove}
                    </Text>
                  </SpringPressable>
                </View>
              ) : null}
            </View>
          )
        }}
        footer={
          !tabSkeleton && tabIndex < 2 ? (
            <View style={{ gap: 14 }}>
              <ArtistLinks />
              <Text style={ts.caption}>
                {sourceState === 'live' && liveTracks.length > 0
                  ? `${w.liveCreditMusic}\n${w.pop.credit}`
                  : w.pop.credit}
              </Text>
              {tabIndex === 0 ? (
                <>
                  <Text style={ts.section}>{copy.playlists}</Text>
                  {(q.data ?? []).map((t) => (
                    <Tap
                      key={t.id}
                      label={t.genre}
                      style={[ts.row, ts.rule, { minHeight: 64, gap: 14 }]}
                      onPress={() => playlist(t.id)}
                    >
                      <View style={{ width: 48 }}>
                        <Sleeve id={t.id} src={art[t.pic]} />
                      </View>
                      <Text style={[ts.label, { flex: 1 }]}>{t.genre}</Text>
                      <Text style={ts.caption}>{t.title}</Text>
                    </Tap>
                  ))}
                </>
              ) : null}
            </View>
          ) : null
        }
      >
        {tabSkeleton ? <MusicSkeleton /> : null}
        {tabIndex === 2 ? (
          <View style={{ gap: 12 }}>
            <Card style={{ padding: 16, gap: 12 }}>
              <View style={{ gap: 4 }}>
                <Text style={ts.label}>{copy.importTitle}</Text>
                <Text style={ts.caption}>
                  {Platform.OS === 'android'
                    ? copy.importSubtitleAndroid
                    : copy.importSubtitleIos}
                </Text>
              </View>
              <Button
                icon={Import}
                loading={importing}
                label={
                  importing
                    ? importProgress && importProgress.total > 1
                      ? copy.importingProgress(
                          importProgress.done,
                          importProgress.total,
                        )
                      : copy.importing
                    : copy.importAction
                }
                onPress={() => void handleImport()}
              />
              {Platform.OS === 'android' ? (
                <Button
                  soft
                  icon={FolderPlus}
                  disabled={importing}
                  label={copy.importFolderAction}
                  onPress={() => void handleImportFolder()}
                />
              ) : null}
            </Card>
            {editingTrack ? (
              <Card style={{ padding: 16, gap: 12 }}>
                <Text style={ts.label}>{copy.editTrackTitle}</Text>
                <TextField
                  label={copy.trackNameLabel}
                  value={editTitle}
                  onChangeText={setEditTitle}
                  maxLength={80}
                />
                <TextField
                  label={copy.trackArtistLabel}
                  value={editArtist}
                  onChangeText={setEditArtist}
                  maxLength={60}
                />
                <View style={[ts.row, { gap: 10 }]}>
                  <View style={{ flex: 1 }}>
                    <Button
                      soft
                      label={w.cancel}
                      onPress={() => setEditingTrack(null)}
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Button
                      label={copy.saveMeta}
                      disabled={!editTitle.trim()}
                      onPress={saveEdit}
                    />
                  </View>
                </View>
              </Card>
            ) : null}
            {!localTracks.length ? (
              <Empty
                icon={MusicNotes}
                title={copy.localEmpty}
                body={copy.localEmptyBody}
              />
            ) : null}
          </View>
        ) : null}
        {!tabSkeleton && tabIndex === 0 && featured ? (() => {
          const heroMetrics = computeFeaturedTitleMetrics(featured.title)
          const featuredActive = active?.id === featured.id && playing
          const heroMeta = [
            featured.artist ?? w.artist,
            featured.seconds > 0 ? formatTrackTime(featured.seconds) : '',
            title,
          ]
            .filter(Boolean)
            .join(' · ')
          return (
            <View style={{ gap: 16 }}>
              <Card style={{ padding: 15 }}>
                <SpringPressable
                  label={w.play + ' ' + featured.title}
                  haptic
                  scaleTo={0.985}
                  style={{
                    flexDirection: heroStacked ? 'column' : 'row',
                    alignItems: heroStacked ? 'flex-start' : 'center',
                    gap: heroStacked ? 14 : 16,
                  }}
                  onPress={() => listen(activeEditionTracks, issue)}
                >
                  <View
                    style={{
                      width: heroArtWidth,
                      height: heroArtHeight,
                      flexShrink: 0,
                      alignSelf: heroStacked ? 'center' : 'auto',
                    }}
                  >
                    <RecordArtwork
                      id={featured.id}
                      src={trackCoverSource(featured)}
                    />
                  </View>
                  <View
                    style={{
                      flex: heroStacked ? undefined : 1,
                      width: heroStacked ? '100%' : undefined,
                      minWidth: 0,
                      gap: 6,
                      justifyContent: 'center',
                    }}
                  >
                    <Text
                      numberOfLines={1}
                      ellipsizeMode="tail"
                      maxFontSizeMultiplier={1.25}
                      style={[
                        ts.eyebrow,
                        { color: colors.green, flexShrink: 1 },
                      ]}
                    >
                      {copy.issueNumber(issue)} · {copy.issue}
                    </Text>
                    <Text
                      numberOfLines={2}
                      ellipsizeMode="tail"
                      maxFontSizeMultiplier={1.3}
                      style={{
                        fontFamily: heroMetrics.useSerif
                          ? Platform.select({
                              ios: 'Songti SC',
                              android: 'serif',
                            })
                          : undefined,
                        fontSize: heroMetrics.fontSize,
                        lineHeight: heroMetrics.lineHeight,
                        fontWeight: '700',
                        letterSpacing: heroMetrics.useSerif ? -0.2 : -0.35,
                        color: colors.ink,
                        includeFontPadding: false,
                      }}
                    >
                      {featured.title}
                    </Text>
                    <Text
                      numberOfLines={1}
                      ellipsizeMode="tail"
                      maxFontSizeMultiplier={1.25}
                      style={[
                        ts.caption,
                        { flexShrink: 1, fontVariant: ['tabular-nums'] },
                      ]}
                    >
                      {heroMeta}
                    </Text>
                    <View
                      style={[
                        ts.row,
                        {
                          alignSelf: 'flex-start',
                          gap: 6,
                          marginTop: 4,
                          minHeight: 36,
                          paddingHorizontal: 14,
                          borderRadius: radii.pill,
                          backgroundColor: featuredActive
                            ? colors.green
                            : colors.soft,
                        },
                      ]}
                    >
                      {featuredActive ? (
                        <Wave size={14} color={colors.onPrimary} />
                      ) : (
                        <Play active size={13} color={colors.green} />
                      )}
                      <Text
                        numberOfLines={1}
                        maxFontSizeMultiplier={1.25}
                        style={{
                          fontSize: 13,
                          lineHeight: 18,
                          fontWeight: '700',
                          color: featuredActive
                            ? colors.onPrimary
                            : colors.green,
                        }}
                      >
                        {featuredActive ? w.now : w.play}
                      </Text>
                    </View>
                  </View>
                </SpringPressable>
              </Card>
              <View style={ts.spread}>
                <Text style={ts.section}>{copy.collection}</Text>
                <Tap
                  label={copy.tabs[1]}
                  onPress={() => pager.goTo(1)}
                  style={[ts.row, { gap: 4, minHeight: 44 }]}
                >
                  <Text style={[ts.label, { color: colors.green }]}>
                    {copy.all(combinedSongs.length)}
                  </Text>
                  <ChevronRight size={16} color={colors.green} />
                </Tap>
              </View>
            </View>
          )
        })() : null}
        {!tabSkeleton && tabIndex === 3 && !history.length ? (
          <Empty icon={MusicNotes} title={copy.historyEmpty} />
        ) : null}
      </FeedList>
    )
  })

  return (
    <SafeScreen>
      <HomeBar
        title={w.tabs[3]}
        action={
          <View style={ts.row}>
            <Icon
              icon={Import}
              surface
              disabled={importing}
              label={copy.importTitle}
              onPress={() => void handleImport()}
            />
            <Icon
              icon={QueueIcon}
              surface
              label={copy.queue}
              onPress={() => router.push('/queue')}
            />
          </View>
        }
      >
        <Segments
          active={index}
          items={copy.tabs}
          progress={pager.progress}
          select={pager.goTo}
        />
      </HomeBar>
      <TabPager controller={pager} pages={pages} />
    </SafeScreen>
  )
}
