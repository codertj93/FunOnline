/** M1–M2 · 乐库、歌单、唱片与迷你播放条。进度由独立叶组件订阅，避免每次音频回调重绘列表。 */
import { usePane } from '@/ui/Window'
import { useLayoutEffect, useState, type ReactNode } from 'react'
import { Platform, ScrollView, StyleSheet, Text, View } from 'react-native'
import { LinearGradient } from 'expo-linear-gradient'
import { router, useLocalSearchParams } from 'expo-router'
import { StatusBar } from 'expo-status-bar'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import Slider from '@react-native-community/slider'
import {
  ChevronDown,
  ChevronRight,
  Close,
  Edit,
  SkipForward,
  SkipBack,
  Play,
  Pause,
  QueueIcon,
  Repeat,
  RepeatOne,
  Shuffle,
  Trash,
  Upload,
  Wave,
  Retry,
  MusicNotes,
} from '@/ui/icons'
import { art, lists, tracks, useCatalog } from '@/data/catalog'
import {
  findTrack,
  formatFileSize,
  isLocalTrack,
  trackCoverSource,
  updateLocalTrackMeta,
  useLocalTracks,
  type LocalTrack,
} from '@/data/localTracks'
import { noFeed, selectScenario } from '@/data/scenarios'
import {
  deleteLocalAudioTrack,
  importLocalAudioFiles,
  importLocalAudioFolder,
  type ImportAudioResult,
} from '@/platform/importAudio'
import {
  useSession,
  play,
  step,
  chooseMode,
  seek,
  toggle,
  dismiss,
  current,
  prepare,
  purgeTrackFromSession,
  useRecentSongs,
} from '@/platform/player'
import {
  s,
  c,
  Head,
  HomeBar,
  Button,
  Tap,
  Icon,
  Segments,
  Empty,
  Card,
  Badge,
  TextField,
  useTheme,
} from '@/ui'
import { Feed, useScrollAnchor } from '@/ui/Feed'
import { tapSelection } from '@/ui/haptics'
import { LiquidSurface } from '@/ui/Glass'
import { EditorialLoader, SpinningDisc, SpringPressable } from '@/ui/Motion'
import { dialog, toast } from '@/ui/Overlay'
import { Turntable } from '@/ui/Turntable'
import { DiscFace, Record as RecordArtwork, Sleeve } from '@/ui/Record'
import { w } from '@/ui/words'
import { ScenarioNotice, useScenario } from '../Scenarios'
import { ArtistLinks } from './Pop'
import { SegmentSwipe } from '@/ui/SegmentSwipe'
import { editionCopy } from '../editionCopy'
import { editionTracks, useIssueIndex } from '@/data/editions'
import { musicCopy as copy } from './copy'
import { Queue } from './Queue'
import { back, Gone, Like } from '../library/shared'

function playlist(id: string) {
  router.push({ pathname: '/music/playlist/[id]', params: { id } })
}

const allSongs = [
  ...editionTracks,
  ...tracks.map((t) => t.id).filter((id) => !editionTracks.includes(id)),
]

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
  const mode = useScenario()
  const anchor = useScrollAnchor(index)
  const q = useCatalog('lists')
  const localTracks = useLocalTracks()
  const history = useRecentSongs()
  const active = useSession((state) =>
    state.dismissed ? undefined : current(state),
  )
  const playing = useSession((state) => state.playing)
  const issue = useIssueIndex()
  const featured = tracks.find((t) => t.id === editionTracks[issue])
  const localIds = localTracks.map((t) => t.id)
  const combinedSongs = [...localIds, ...allSongs]
  const ids =
    index === 0
      ? editionTracks
      : index === 1
        ? combinedSongs
        : index === 2
          ? localIds
          : history
  const empty = index !== 2 && noFeed(mode)
  const interrupted = mode === 'audio'
  const { fontScale } = usePane()
  const title = editionCopy.covers[issue]

  function listen(i: number) {
    play(ids, i)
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
        set(2)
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
    setEditingTrack(track)
    setEditTitle(track.title)
    setEditArtist(track.artist)
  }

  function saveEdit() {
    if (!editingTrack) return
    if (!updateLocalTrackMeta(editingTrack.id, { title: editTitle, artist: editArtist })) {
      return
    }
    setEditingTrack(null)
    toast.show({ title: copy.metaUpdated, tone: 'success' })
  }

  return (
    <Feed<string>
      swipe={{ index, count: copy.tabs.length, onChange: set }}
      navigation={
        <HomeBar
          title={w.tabs[2]}
          action={
            <View style={ts.row}>
              <Icon
                icon={Upload}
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
          <Segments active={index} items={copy.tabs} select={set} />
        </HomeBar>
      }
      items={empty ? [] : index === 0 ? ids.slice(0, 4) : ids}
      keyOf={(id) => id}
      gap={0}
      anchor={anchor}
      refresh={index === 2 ? undefined : q.refetch}
      loading={index !== 2 && q.isFetching}
      render={(id, i) => {
        const t = findTrack(id)
        if (!t) return null
        const local = isLocalTrack(t)
        const selected = active?.id === id
        const metaParts = [
          selected ? (playing ? w.now : w.paused) : (t.artist ?? w.artist),
          t.seconds > 0 ? time(t.seconds) : local ? t.format : '0:00',
          local && t.sizeBytes > 0 ? formatFileSize(t.sizeBytes) : '',
        ].filter(Boolean)
        return (
          <View style={[ts.row, ts.rule, { paddingVertical: 11 }]}>
            <Tap
              label={w.play + ' ' + t.title + ' ' + metaParts.join(' ')}
              disabled={interrupted}
              onPress={() => listen(i)}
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
                  {local ? <Badge text={t.format} /> : null}
                </View>
                <Text numberOfLines={1} style={ts.caption}>
                  {metaParts.join(' · ')}
                </Text>
              </View>
            </Tap>
            {local && index === 2 ? (
              <View style={[ts.row, { gap: 0 }]}>
                <Icon
                  icon={Edit}
                  size={18}
                  color={colors.muted}
                  label={copy.editTrackTitle}
                  onPress={() => startEdit(t)}
                />
                <Icon
                  icon={Trash}
                  size={18}
                  color={colors.muted}
                  label={w.remove}
                  onPress={() => void handleDeleteLocal(t)}
                />
              </View>
            ) : (
              <Like kind="tracks" id={id} />
            )}
          </View>
        )
      }}
      footer={
        !empty && index < 2 ? (
          <View style={{ gap: 14 }}>
            <ArtistLinks offline={mode === 'offline'} />
            <Text style={ts.caption}>{w.pop.credit}</Text>
            {index === 0 ? (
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
      <ScenarioNotice />
      {index === 2 ? (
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
              icon={Upload}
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
                icon={MusicNotes}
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
      {!empty && index === 0 && featured ? (
        <View style={{ gap: 16 }}>
          <Tap
            label={w.play + ' ' + featured.title}
            disabled={interrupted}
            style={[
              ts.row,
              {
                gap: 20,
                paddingVertical: 14,
                flexDirection: fontScale > 1.5 ? 'column' : 'row',
              },
            ]}
            onPress={() => listen(issue)}
          >
            <View style={{ width: '48%', maxWidth: 225 }}>
              <RecordArtwork id={featured.id} src={art[featured.pic]} />
            </View>
            <View style={{ gap: 5, flexShrink: 1 }}>
              <Text style={[ts.eyebrow, { color: colors.green }]}>
                VOL. {String(issue + 1).padStart(2, '0')}
              </Text>
              <Text style={ts.feature}>{title}</Text>
              <Text style={ts.caption}>{copy.issue}</Text>
              <View style={[ts.row, { gap: 6, marginTop: 5 }]}>
                <Play active size={15} color={colors.green} />
                <Text style={[ts.label, { color: colors.green }]}>
                  {w.play}
                </Text>
              </View>
            </View>
          </Tap>
          <View style={ts.spread}>
            <Text style={ts.section}>{copy.collection}</Text>
            <Tap
              label={copy.tabs[1]}
              onPress={() => set(1)}
              style={[ts.row, { gap: 4, minHeight: 44 }]}
            >
              <Text style={[ts.label, { color: colors.green }]}>
                {copy.all(combinedSongs.length)}
              </Text>
              <ChevronRight size={16} color={colors.green} />
            </Tap>
          </View>
        </View>
      ) : null}
      {!empty && index === 3 && !history.length ? (
        <Empty icon={MusicNotes} title={copy.historyEmpty} />
      ) : null}
    </Feed>
  )
}

/** 曲目列表组件（歌单详情） */
export function Rows({
  ids,
  children,
}: {
  ids: string[]
  children: ReactNode
}) {
  const { colors, styles: ts } = useTheme()
  const active = useSession((state) =>
    state.dismissed ? undefined : current(state),
  )
  return (
    <Feed<string>
      items={ids}
      gap={0}
      keyOf={(id) => id}
      render={(id, i) => {
        const t = findTrack(id)
        const isCurrent = active?.id === id
        return (
          <View
            style={[
              ts.row,
              ts.rule,
              {
                paddingVertical: 10,
                paddingHorizontal: 6,
                backgroundColor: isCurrent ? colors.soft : 'transparent',
                borderRadius: isCurrent ? 12 : 0,
              },
            ]}
          >
            <Tap
              style={[ts.row, { flex: 1, minHeight: 48, gap: 12 }]}
              label={t?.title ?? w.missing}
              disabled={!t}
              onPress={() => {
                play(ids, i)
                router.push('/player')
              }}
            >
              <Text
                style={[
                  ts.note,
                  {
                    width: 24,
                    textAlign: 'center',
                    color: isCurrent ? colors.green : colors.muted,
                    fontWeight: isCurrent ? '700' : '400',
                  },
                ]}
              >
                {String(i + 1).padStart(2, '0')}
              </Text>
              <View style={{ flex: 1, gap: 2 }}>
                <Text
                  style={[
                    ts.label,
                    { color: isCurrent ? colors.green : colors.ink },
                  ]}
                >
                  {t?.title ?? w.missing}
                </Text>
                <Text style={ts.caption}>{t?.artist ?? w.artist}</Text>
              </View>
              {isCurrent ? <Wave size={20} color={colors.green} /> : null}
            </Tap>
            <Like id={id} kind="tracks" />
          </View>
        )
      }}
    >
      {children}
    </Feed>
  )
}

/** 歌单详情页（/music/playlist/[id]） */
export function Playlist() {
  const { colors, styles: ts } = useTheme()
  const { id } = useLocalSearchParams<{ id: string }>()
  const list = lists.find((x) => x.id === id)
  if (!list) return <Gone />
  return (
    <Rows ids={list.ids}>
      <Head title={w.list} back={back} />
      <Card style={{ padding: 20, alignItems: 'center', gap: 14 }}>
        <View style={{ width: '58%', maxWidth: 240 }}>
          <Sleeve id={list.id} src={art[list.pic]} />
        </View>
        <View style={{ alignItems: 'center', gap: 6 }}>
          <Badge text={list.genre} />
          <Text style={[ts.feature, { textAlign: 'center' }]}>
            {list.title}
          </Text>
          <Text style={[ts.caption, { textAlign: 'center' }]}>
            {w.artist}　·　{list.ids.length} {w.count}
          </Text>
        </View>
        <SpringPressable
          label={`${w.playAll} ${list.title}`}
          haptic
          onPress={() => {
            play(list.ids, 0)
            router.push('/player')
          }}
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: 8,
            minHeight: 46,
            paddingHorizontal: 24,
            borderRadius: 999,
            backgroundColor: colors.green,
          }}
        >
          <Play size={16} color={colors.onPrimary} active />
          <Text style={[ts.label, { color: colors.onPrimary, fontSize: 15 }]}>
            {w.playAll}
          </Text>
        </SpringPressable>
      </Card>
    </Rows>
  )
}

/** 播放/暂停/重试主控按钮 */
function Toggle({ large = false }: { large?: boolean }) {
  const playing = useSession((s) => s.playing)
  const busy = useSession((s) => s.loading)
  const scenarioMode = useScenario()
  const interrupted = scenarioMode === 'audio'
  const failed = useSession((s) => s.failed) || interrupted
  const Glyph = failed ? Retry : playing ? Pause : Play
  const size = large ? 74 : 44
  const color = large ? c.dark : c.white

  return (
    <SpringPressable
      label={
        busy ? w.loadingTrack : failed ? w.retry : playing ? w.pause : w.play
      }
      disabled={busy}
      haptic
      scaleTo={0.92}
      onPress={() => {
        if (interrupted) selectScenario('normal')
        toggle()
      }}
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        backgroundColor: large ? c.lime : 'rgba(255,255,255,0.1)',
        alignItems: 'center',
        justifyContent: 'center',
        boxShadow: large ? '0 8px 24px rgba(255, 145, 86, 0.25)' : undefined,
      }}
    >
      {busy ? (
        <EditorialLoader
          size={large ? 24 : 18}
          color={color}
          trackColor={
            large ? 'rgba(24, 32, 42, 0.2)' : 'rgba(255, 255, 255, 0.22)'
          }
        />
      ) : (
        <Glyph color={color} size={large ? 28 : 18} active />
      )}
    </SpringPressable>
  )
}

/** 独立订阅迷你条顶部进度细线，避免 Mini 主容器频繁重渲染；冷启未加载时以曲目已知时长兜底 */
function MiniProgressBar() {
  const t = useSession(current)
  const position = useSession((s) => s.position)
  const duration = useSession((s) => s.duration)
  const total = duration > 0 ? duration : (t?.seconds ?? 0)
  const pct =
    total > 0 ? Math.min(100, Math.max(0, (position / total) * 100)) : 0
  return (
    <View
      style={{
        height: 2,
        width: '100%',
        backgroundColor: 'rgba(255,255,255,0.1)',
      }}
    >
      <View
        style={{
          height: 2,
          width: `${pct}%`,
          backgroundColor: c.lime,
        }}
      />
    </View>
  )
}

/** 全局唯一迷你播放条（仅在一级首页展示，支持主动关闭并停止当前播放） */
export function Mini() {
  useLocalTracks()
  const { width, fontScale, height } = usePane()
  const compact = width < 360 || fontScale >= 1.4 || height < 480
  const scenarioMode = useScenario()
  const t = useSession(current)
  const playing = useSession((s) => s.playing)
  const loading = useSession((s) => s.loading)
  const dismissed = useSession((s) => s.dismissed)
  const failed = useSession((s) => s.failed) || scenarioMode === 'audio'

  if (!t || dismissed) return null

  return (
    <View
      style={{
        paddingHorizontal: Platform.OS === 'ios' ? 18 : 16,
        alignItems: 'center',
      }}
    >
      <LiquidSurface
        dark
        glassStyle="regular"
        tintColor="rgba(24, 32, 42, 0.84)"
        style={{
          width: '100%',
          maxWidth: 460,
          borderRadius: 32,
          borderCurve: 'continuous',
          boxShadow:
            Platform.OS === 'ios'
              ? '0 8px 24px rgba(24, 32, 42, 0.24)'
              : undefined,
          elevation: Platform.OS === 'android' ? 6 : undefined,
        }}
      >
        {/* 内层裁剪进度细线圆角，外层 LiquidSurface 不设 overflow 以保留 iOS 26 原生边缘高光 */}
        <View
          style={{
            borderRadius: 32,
            borderCurve: 'continuous',
            overflow: 'hidden',
          }}
        >
          <MiniProgressBar />
          <View
            style={[
              s.row,
              {
                paddingLeft: 11,
                paddingRight: 6,
                paddingVertical: 8,
                minHeight: 60,
                gap: 4,
              },
            ]}
          >
            <Tap
              label={`${w.player} ${t.title}`}
              onPress={() => router.push('/player')}
              style={[
                s.row,
                { flex: 1, minHeight: 44, gap: 10, paddingRight: 4 },
              ]}
            >
              {!compact ? (
                <SpinningDisc
                  key={t.id}
                  active={playing && !failed && !loading}
                  style={{ width: 40 }}
                >
                  <DiscFace compact id={t.id} src={trackCoverSource(t)} />
                </SpinningDisc>
              ) : null}
              <View style={{ flex: 1, gap: 2 }}>
                <Text
                  numberOfLines={1}
                  style={[s.label, { color: c.white, fontSize: 15 }]}
                >
                  {t.title}
                </Text>
                {!compact || failed ? (
                  <Text
                    numberOfLines={1}
                    style={[
                      s.caption,
                      { color: failed ? c.lime : 'rgba(255,255,255,0.72)' },
                    ]}
                  >
                    {failed ? w.error : (t.artist ?? w.artist)}
                  </Text>
                ) : null}
              </View>
            </Tap>
            <Toggle />
            <Icon
              icon={QueueIcon}
              label={copy.queue}
              color={c.white}
              size={20}
              onPress={() => router.push('/queue')}
            />
            <SpringPressable
              label={w.dismissMini}
              haptic
              scaleTo={0.9}
              onPress={dismiss}
              style={{
                width: 44,
                height: 44,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Close size={16} color="rgba(255,255,255,0.68)" strokeWidth={2} />
            </SpringPressable>
          </View>
        </View>
      </LiquidSurface>
    </View>
  )
}

const clockStyle = StyleSheet.create({
  digits: { color: 'rgba(255,255,255,0.8)', fontVariant: ['tabular-nums'] },
}).digits

function time(t: number) {
  return Math.floor(t / 60) + ':' + String(Math.floor(t % 60)).padStart(2, '0')
}

/** 独立进度条订阅组件：拖动期间仅更新本地预览值，松手一次 seekTo；冷启未加载时回落曲目已知时长 */
function Progress() {
  const t = useSession(current)
  const position = useSession((s) => s.position)
  const duration = useSession((s) => s.duration)
  const [remaining, setRemaining] = useState(false)
  const [drag, set] = useState<number | null>(null)
  const total = duration > 0 ? duration : (t?.seconds ?? 0)
  const [trackWidth, setTrackWidth] = useState(0)
  const currentPos = Math.min(drag ?? position, total || 1)
  // AAC 容器保留毫秒精度。显示时长与歌单统一取整，拖动定位仍使用原始秒数。
  const displayTotal = Math.round(total)
  const displayTime = time(
    remaining
      ? Math.max(0, displayTotal - Math.floor(currentPos))
      : displayTotal,
  )

  return (
    <View
      style={{ gap: 2 }}
      onLayout={({ nativeEvent }) => {
        const next = nativeEvent.layout.width
        if (next !== trackWidth) {
          set(null)
          setTrackWidth(next)
        }
      }}
    >
      {/* 避免 Fabric 在容器尚无宽度时测量原生滑块。 */}
      {trackWidth > 0 ? (
        <Slider
          key={trackWidth}
          style={{ height: 48, width: trackWidth }}
          accessibilityLabel={w.progress}
          minimumTrackTintColor={c.lime}
          maximumTrackTintColor="rgba(255,255,255,0.22)"
          thumbTintColor={c.white}
          value={currentPos}
          disabled={duration <= 0}
          maximumValue={total || 1}
          accessibilityValue={{
            text: `${time(currentPos)} / ${time(displayTotal)}`,
          }}
          onValueChange={set}
          onSlidingComplete={(v) => {
            seek(v)
            set(null)
          }}
        />
      ) : (
        <View style={{ height: 48 }} />
      )}
      <View style={s.spread}>
        <Text style={[s.caption, clockStyle]}>{time(currentPos)}</Text>
        <Tap
          label={`${remaining ? w.remaining : w.duration} ${displayTime}`}
          onPress={() => setRemaining((value) => !value)}
          style={{
            minHeight: 44,
            minWidth: 60,
            alignItems: 'flex-end',
            justifyContent: 'center',
          }}
        >
          <Text style={[s.caption, clockStyle]}>
            {remaining ? '−' + displayTime : displayTime}
          </Text>
        </Tap>
      </View>
    </View>
  )
}

/** 全屏沉浸音乐播放器（/player） */
export function Player() {
  useLocalTracks()
  const t = useSession(current)
  const playing = useSession((s) => s.playing)
  const loading = useSession((s) => s.loading)
  const mode = useSession((s) => s.mode)
  const scenarioMode = useScenario()
  const interrupted = scenarioMode === 'audio'
  const failed = useSession((s) => s.failed) || interrupted
  const { height, width, split, frame, fontScale } = usePane(true)
  const insets = useSafeAreaInsets()

  const { seedId } = useLocalSearchParams<{ seedId?: string }>()
  const ids = useSession((state) => state.ids)
  const index = useSession((state) => state.order.index)
  const ModeIcon = [Repeat, RepeatOne, Shuffle][mode]
  // 单曲和随机没有确定的下一首，避免把列表中的下一行误报成下一首。
  const next =
    mode === 0 && ids.length > 1
      ? findTrack(ids[(index + 1) % ids.length])
      : undefined
  const gutter = width < 360 ? 18 : 24
  useLayoutEffect(() => {
    if (typeof seedId === 'string')
      prepare(editionTracks, editionTracks.indexOf(seedId))
  }, [seedId])
  if (!t) return <Queue />

  const diameter = split
    ? Math.min(
        split.before,
        height + frame.marginTop,
        width + frame.marginLeft,
      ) * 0.8
    : Math.min(width - insets.left - insets.right - 70, height * 0.39, 410)
  function skip(direction: 1 | -1) {
    if (interrupted) selectScenario('normal')
    step(direction)
  }

  // 仅在唱片区域识别左右滑动，不能抢占下方进度条的拖动。
  const disc = (
    <View style={{ width: '100%', height: diameter + 16 }}>
      <SegmentSwipe
        index={1}
        count={3}
        onChange={(next) => skip(next > 1 ? 1 : -1)}
      >
        <View style={{ flex: 1, justifyContent: 'center' }}>
          <Turntable
            id={t.id}
            src={trackCoverSource(t)}
            active={playing && !failed && !loading}
            diameter={diameter}
          />
        </View>
      </SegmentSwipe>
    </View>
  )

  // 冷启动只恢复曲目和位置，标题不能把暂停的快照播报为正在播放。
  const status = failed
    ? w.playbackFailed
    : loading
      ? w.loadingTrack
      : playing
        ? w.now
        : w.paused

  return (
    <LinearGradient
      colors={['#445262', '#22272E', '#121315']}
      style={{ flex: 1 }}
    >
      <StatusBar style="light" />
      {split ? (
        <View
          style={[
            {
              position: 'absolute',
              alignItems: 'center',
              justifyContent: 'center',
            },
            split.axis === 'vertical'
              ? { left: 0, width: split.before, height: '100%' }
              : { top: 0, height: split.before, width: '100%' },
          ]}
        >
          {disc}
        </View>
      ) : null}
      {/* 只滚动唱片与控制区，横屏或大字时始终可收起播放器、打开队列。 */}
      <View
        style={[
          frame,
          { flex: 1, paddingLeft: insets.left, paddingRight: insets.right },
        ]}
      >
        <View
          style={{
            flex: 1,
            width: '100%',
            maxWidth: 640,
            alignSelf: 'center',
          }}
        >
          <View
            style={[
              s.spread,
              {
                paddingHorizontal: gutter,
                paddingTop: split?.axis === 'horizontal' ? 8 : insets.top + 4,
                paddingBottom: 8,
              },
            ]}
          >
            <Icon
              icon={ChevronDown}
              surface
              dark
              color={c.white}
              label={w.close}
              onPress={back}
            />
            <View style={{ alignItems: 'center', gap: 2, flex: 1 }}>
              <Text style={[s.eyebrow, { color: c.lime }]}>
                {copy.collection}
              </Text>
              <Text
                style={[
                  s.caption,
                  { color: 'rgba(255,255,255,0.78)', textAlign: 'center' },
                ]}
              >
                {status} · {copy.count(ids.length)}
              </Text>
            </View>
            <Icon
              icon={QueueIcon}
              surface
              dark
              size={23}
              color={c.white}
              label={copy.queue}
              onPress={() =>
                router.push({ pathname: '/queue', params: { dark: '1' } })
              }
            />
          </View>
          <ScrollView
            showsVerticalScrollIndicator={false}
            contentContainerStyle={{
              flexGrow: 1,
              gap: 14,
              paddingHorizontal: gutter,
              paddingTop: 8,
              paddingBottom: Math.max(20, insets.bottom + 10),
              justifyContent:
                split || height < 480 || fontScale >= 1.8
                  ? 'center'
                  : 'space-evenly',
            }}
          >
            {!split && height >= 480 && fontScale < 1.8 ? disc : null}

            <View style={{ gap: height < 480 ? 6 : 10 }}>
              <View style={s.spread}>
                <View style={{ flex: 1, gap: 4 }}>
                  <Text
                    style={[
                      s.feature,
                      { color: c.white, fontSize: 24, lineHeight: 32 },
                    ]}
                  >
                    {t.title}
                  </Text>
                  <Text
                    style={[
                      s.note,
                      { color: failed ? c.lime : 'rgba(255,255,255,0.72)' },
                    ]}
                  >
                    {interrupted
                      ? w.audioInterrupted
                      : failed
                        ? w.error
                        : (t.artist ?? w.artist)}
                  </Text>
                </View>
                <Like dark key={t.id} kind="tracks" id={t.id} />
              </View>

              <Progress key={t.id} />

              <View style={[s.row, { justifyContent: 'space-evenly' }]}>
                <Icon
                  icon={SkipBack}
                  surface
                  dark
                  label={w.previous}
                  solid
                  onPress={() => skip(-1)}
                  color={c.white}
                />
                <Toggle large />
                <Icon
                  icon={SkipForward}
                  surface
                  dark
                  label={w.skip}
                  solid
                  onPress={() => skip(1)}
                  color={c.white}
                />
              </View>

              <View style={[s.spread, { flexWrap: 'wrap', marginTop: 4 }]}>
                <Tap
                  label={w.modePrefix + ' ' + w.modes[mode]}
                  onPress={() => {
                    tapSelection()
                    chooseMode((mode + 1) % w.modes.length)
                  }}
                  style={[
                    s.row,
                    {
                      minHeight: 48,
                      paddingHorizontal: 14,
                      gap: 8,
                      backgroundColor: '#FFFFFF12',
                      borderRadius: 24,
                    },
                  ]}
                >
                  <ModeIcon size={19} color={c.lime} />
                  <Text
                    accessibilityLiveRegion="polite"
                    style={[s.note, { color: c.white, flexShrink: 1 }]}
                  >
                    {w.modes[mode]}
                  </Text>
                </Tap>
                <Text
                  numberOfLines={1}
                  style={[
                    s.caption,
                    {
                      flexGrow: 1,
                      flexShrink: 1,
                      flexBasis: 90,
                      textAlign: 'right',
                      color: '#FFFFFFB8',
                      fontVariant: ['tabular-nums'],
                    },
                  ]}
                >
                  {next
                    ? w.skip + ' · ' + next.title
                    : index + 1 + ' / ' + ids.length}
                </Text>
              </View>
            </View>
          </ScrollView>
        </View>
      </View>
    </LinearGradient>
  )
}

export { Queue }
