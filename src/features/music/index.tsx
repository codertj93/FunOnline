/**
 * 乐库与全局音频播放器页面集合（M1 推荐/流行/曲风/歌单 · M2 全屏播放器/迷你条/播放队列）
 *
 * 视觉与交互设计：
 * - 热门首推采用实体黑胶封套卡 + 播放态 UI 线程微动旋转；
 * - 迷你播放条（Mini）在四栏共享布局中全局仅挂载一次，顶部嵌入实时进度细线；
 * - 全屏播放器采用深邃松绿层次背景、可调节进度滑杆、青柠主控键、循环模式即时切换与中断恢复引导；
 * - 播放进度独立在 Progress 与 MiniProgress 内部订阅，避免整页随 4Hz 进度重绘。
 */
import { usePane } from '@/ui/Window'
import { useState, type ReactNode } from 'react'
import {
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native'
import { LinearGradient } from 'expo-linear-gradient'
import { router, useLocalSearchParams } from 'expo-router'
import { StatusBar } from 'expo-status-bar'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import Slider from '@react-native-community/slider'
import {
  ChevronDown,
  Close,
  SkipForward,
  SkipBack,
  Play,
  Pause,
  QueueIcon,
  Wave,
  Retry,
  MusicNotes,
} from '@/ui/icons'
import { art, lists, popTracks, tracks, useCatalog } from '@/data/catalog'
import { noFeed, selectScenario } from '@/data/scenarios'
import {
  useSession,
  play,
  step,
  chooseMode,
  seek,
  toggle,
  dismiss,
  current,
} from '@/platform/player'
import {
  s,
  c,
  Head,
  HomeBar,
  Tap,
  Icon,
  Segments,
  Empty,
  Card,
  Badge,
} from '@/ui'
import { Feed, useScrollAnchor } from '@/ui/Feed'
import { tapSelection } from '@/ui/haptics'
import { LiquidSurface } from '@/ui/Glass'
import { EditorialLoader, SpinningDisc, SpringPressable } from '@/ui/Motion'
import { toast } from '@/ui/Overlay'
import { Turntable } from '@/ui/Turntable'
import { DiscFace, Record as RecordArtwork, Sleeve } from '@/ui/Record'
import { w } from '@/ui/words'
import { ScenarioNotice, useScenario } from '../Scenarios'
import { PopHeader, PopRow } from './Pop'
import { back, Gone, Like } from '../library/shared'

function playlist(id: string) {
  router.push({ pathname: '/music/playlist/[id]', params: { id } })
}

/** 乐库主栏目（热门 / 流行 / 曲风） */
export function Music() {
  const [index, set] = useState(0)
  const mode = useScenario()
  const pop = index === 1
  const anchor = useScrollAnchor(index)
  const q = useCatalog('lists')
  const items = q.data ?? []
  const main = noFeed(mode) ? undefined : items[0]
  const { fontScale } = usePane()

  return (
    <Feed<(typeof lists)[number] | (typeof popTracks)[number]>
      navigation={
        <HomeBar
          title={w.tabs[2]}
          action={
            <Icon
              icon={QueueIcon}
              surface
              label={w.queue}
              onPress={() => router.push('/queue')}
            />
          }
        >
          <Segments active={index} items={w.music} select={set} />
        </HomeBar>
      }
      items={noFeed(mode) ? [] : pop ? popTracks : items.slice(index ? 0 : 1)}
      keyOf={(t) => t.id}
      gap={12}
      footer={
        noFeed(mode) ? null : (
          <Text style={[s.caption, { textAlign: 'center', paddingTop: 6 }]}>
            {pop ? w.pop.credit : w.sample}
          </Text>
        )
      }
      render={(t, row) => !('ids' in t) ? (
        <PopRow track={t} index={row} interrupted={mode === 'audio'} />
      ) : (
        <Card>
          <View
            style={[
              s.row,
              { paddingHorizontal: 14, paddingVertical: 12, gap: 12 },
            ]}
          >
            <Tap
              label={`${t.title} ${t.genre}`}
              onPress={() => playlist(t.id)}
              style={[
                s.row,
                {
                  flex: 1,
                  gap: 14,
                  alignItems: fontScale > 1.5 ? 'flex-start' : 'center',
                  flexDirection: fontScale > 1.5 ? 'column' : 'row',
                },
              ]}
            >
              <View style={{ width: 62 }}>
                <Sleeve id={t.id} src={art[t.pic]} />
              </View>
              <View style={{ flexShrink: 1, gap: 5 }}>
                <Text style={s.label}>{index ? t.genre : t.title}</Text>
                <Text style={s.caption}>
                  {index ? t.title : t.genre}　·　{t.ids.length} {w.count}
                </Text>
              </View>
            </Tap>
            <SpringPressable
              label={`${w.play} ${t.title}`}
              haptic
              scaleTo={0.92}
              onPress={() => {
                play(t.ids, 0)
                router.push('/player')
              }}
              style={{
                width: 44,
                height: 44,
                borderRadius: 22,
                backgroundColor: c.soft,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Play size={17} color={c.green} active />
            </SpringPressable>
          </View>
        </Card>
      )}
      anchor={anchor}
      refresh={pop ? undefined : q.refetch}
      loading={q.isFetching}
    >
      <ScenarioNotice />
      {pop && !noFeed(mode) && <PopHeader offline={mode === 'offline'} interrupted={mode === 'audio'} />}
      {!pop && !noFeed(mode) && !main ? (
        <Empty icon={MusicNotes} title={w.noMedia} />
      ) : null}
      {!index && main ? (
        <>
          <Card style={{ padding: 16, gap: 16 }}>
            <SpringPressable
              label={main.title}
              scaleTo={0.985}
              onPress={() => playlist(main.id)}
            >
              <RecordArtwork id={main.id} src={art[main.pic]} />
            </SpringPressable>
            <View style={[s.row, { gap: 12 }]}>
              <Tap
                label={main.title}
                onPress={() => playlist(main.id)}
                style={{ flex: 1, gap: 6 }}
              >
                <Badge text={main.genre} />
                <Text style={s.feature}>{main.title}</Text>
                <Text style={s.caption}>
                  {w.artist}　·　{main.ids.length} {w.count}
                </Text>
              </Tap>
              <SpringPressable
                label={`${w.playAll} ${main.title}`}
                haptic
                scaleTo={0.92}
                onPress={() => {
                  play(main.ids, 0)
                  router.push('/player')
                }}
                style={{
                  width: 54,
                  height: 54,
                  borderRadius: 27,
                  backgroundColor: c.green,
                  alignItems: 'center',
                  justifyContent: 'center',
                  boxShadow: '0 6px 16px rgba(17, 86, 67, 0.28)',
                }}
              >
                <Play size={20} color={c.white} active />
              </SpringPressable>
            </View>
          </Card>
          <Text style={[s.section, { marginTop: 4 }]}>{w.daily}</Text>
        </>
      ) : null}
    </Feed>
  )
}

/** 曲目列表组件（歌单详情与播放队列共用） */
export function Rows({
  ids,
  queue = false,
  children,
}: {
  ids: string[]
  queue?: boolean
  children: ReactNode
}) {
  const active = useSession(current)
  return (
    <Feed<string>
      items={ids}
      bottom={queue}
      gap={0}
      keyOf={(id) => id}
      render={(id, i) => {
        const t = tracks.find((x) => x.id === id)
        const isCurrent = active?.id === id
        return (
          <View
            style={[
              s.row,
              s.rule,
              {
                paddingVertical: 10,
                paddingHorizontal: 6,
                backgroundColor: isCurrent ? c.soft : 'transparent',
                borderRadius: isCurrent ? 12 : 0,
              },
            ]}
          >
            <Tap
              style={[s.row, { flex: 1, minHeight: 48, gap: 12 }]}
              label={t?.title ?? w.missing}
              disabled={!t}
              onPress={() => {
                play(ids, i)
                if (queue) back()
                else router.push('/player')
              }}
            >
              <Text
                style={[
                  s.note,
                  {
                    width: 24,
                    textAlign: 'center',
                    color: isCurrent ? c.green : c.muted,
                    fontWeight: isCurrent ? '700' : '400',
                  },
                ]}
              >
                {String(i + 1).padStart(2, '0')}
              </Text>
              <View style={{ flex: 1, gap: 2 }}>
                <Text
                  style={[s.label, { color: isCurrent ? c.green : c.ink }]}
                >
                  {t?.title ?? w.missing}
                </Text>
                <Text style={s.caption}>{t?.artist ?? w.artist}</Text>
              </View>
              {isCurrent ? <Wave size={20} color={c.green} /> : null}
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
          <Text style={[s.feature, { textAlign: 'center' }]}>{list.title}</Text>
          <Text style={[s.caption, { textAlign: 'center' }]}>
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
            backgroundColor: c.green,
          }}
        >
          <Play size={16} color={c.white} active />
          <Text style={[s.label, { color: c.white, fontSize: 15 }]}>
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
  const size = large ? 70 : 40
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
        boxShadow: large ? '0 8px 24px rgba(216, 250, 118, 0.25)' : undefined,
      }}
    >
      {busy ? (
        <EditorialLoader
          size={large ? 24 : 18}
          color={color}
          trackColor={
            large ? 'rgba(12, 33, 27, 0.2)' : 'rgba(255, 255, 255, 0.22)'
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
  const pct = total > 0 ? Math.min(100, Math.max(0, (position / total) * 100)) : 0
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
        tintColor="rgba(12, 33, 27, 0.84)"
        style={{
          width: '100%',
          maxWidth: 460,
          borderRadius: 22,
          borderCurve: 'continuous',
          boxShadow: '0 8px 24px rgba(12, 33, 27, 0.24)',
        }}
      >
        {/* 内层裁剪进度细线圆角，外层 LiquidSurface 不设 overflow 以保留 iOS 26 原生边缘高光 */}
        <View
          style={{
            borderRadius: 22,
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
              style={[s.row, { flex: 1, minHeight: 44, gap: 10, paddingRight: 4 }]}
            >
              {!compact ? (
                <SpinningDisc key={t.id} active={playing && !failed && !loading} style={{ width: 40 }}>
                  <DiscFace compact id={t.id} src={art[t.pic]} />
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
                    {failed ? w.error : t.artist ?? w.artist}
                  </Text>
                ) : null}
              </View>
            </Tap>
            <Toggle />
            <SpringPressable
              label={w.skip}
              haptic
              scaleTo={0.9}
              onPress={() => {
                if (scenarioMode === 'audio') selectScenario('normal')
                step(1)
              }}
              style={{
                width: 38,
                height: 44,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <SkipForward size={18} color="rgba(255,255,255,0.92)" active />
            </SpringPressable>
            <SpringPressable
              label={w.dismissMini}
              haptic
              scaleTo={0.9}
              onPress={dismiss}
              style={{
                width: 36,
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
  const displayTime = time(remaining ? Math.max(0, displayTotal - Math.floor(currentPos)) : displayTotal)

  return (
    <View style={{ gap: 2 }} onLayout={({nativeEvent}) => {
      const next = nativeEvent.layout.width
      if (next !== trackWidth) {
        set(null)
        setTrackWidth(next)
      }
    }}>
      {/* 避免 Fabric 在容器尚无宽度时测量原生滑块。 */}
      {trackWidth > 0 ? <Slider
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
      /> : <View style={{height: 48}} />}
      <View style={s.spread}>
        <Text style={[s.caption, clockStyle]}>{time(currentPos)}</Text>
        <Tap
          label={`${remaining ? w.remaining : w.duration} ${displayTime}`}
          onPress={() => setRemaining(value => !value)}
          style={{ minHeight: 44, minWidth: 60, alignItems: 'flex-end', justifyContent: 'center' }}
        >
          <Text style={[s.caption, clockStyle]}>{remaining ? '−' + displayTime : displayTime}</Text>
        </Tap>
      </View>
    </View>
  )
}

/** 全屏沉浸音乐播放器（/player） */
export function Player() {
  const t = useSession(current)
  const playing = useSession((s) => s.playing)
  const loading = useSession((s) => s.loading)
  const mode = useSession((s) => s.mode)
  const scenarioMode = useScenario()
  const interrupted = scenarioMode === 'audio'
  const failed = useSession((s) => s.failed) || interrupted
  const { height, width, split, frame, fontScale } = usePane(true)
  const insets = useSafeAreaInsets()

  if (!t) return <Queue />

  const diameter = split
    ? Math.min(split.before, height + frame.marginTop, width + frame.marginLeft) * 0.8
    : Math.min(width - insets.left - insets.right - 70, height * 0.35, 410)
  const disc = (
    <Turntable
      id={t.id}
      src={art[t.pic]}
      active={playing && !failed && !loading}
      diameter={diameter}
    />
  )

  // 冷启动只恢复曲目和位置，标题不能把暂停的快照播报为正在播放。
  const status = failed ? w.playbackFailed : loading ? w.loadingTrack : playing ? w.now : w.paused

  return (
    <LinearGradient
      colors={['#153C31', '#0C241D', '#071611']}
      style={{ flex: 1 }}
    >
      <StatusBar style="light" />
      {split ? <View style={[
        {position: 'absolute', alignItems: 'center', justifyContent: 'center'},
        split.axis === 'vertical'
          ? {left: 0, width: split.before, height: '100%'}
          : {top: 0, height: split.before, width: '100%'},
      ]}>
        {disc}
      </View> : null}
      <ScrollView
        style={[frame, {flex: 1}]}
        contentContainerStyle={{
          flexGrow: 1,
          gap: 16,
          paddingTop: split?.axis === 'horizontal' ? 12 : insets.top + 8,
          paddingBottom: Math.max(24, insets.bottom + 16),
          paddingLeft: (width < 360 ? 18 : 24) + insets.left,
          paddingRight: (width < 360 ? 18 : 24) + insets.right,
          maxWidth: 640,
          width: '100%',
          alignSelf: 'center',
          justifyContent: 'space-between',
        }}
      >
        <View style={s.spread}>
          <Icon
            icon={ChevronDown}
            surface
            dark
            color={c.white}
            label={w.close}
            onPress={back}
          />
          <View style={{ alignItems: 'center', gap: 2, flex: 1 }}>
            <Text style={[s.eyebrow, { color: c.lime }]}>{w.playerHeading}</Text>
            <Text style={[s.caption, { color: 'rgba(255,255,255,0.78)' }]}>
              {interrupted ? w.audioInterrupted : status}
            </Text>
          </View>
          <Icon
            icon={QueueIcon}
            surface
            dark
            label={w.queue}
            onPress={() => router.push('/queue')}
            color={c.white}
          />
        </View>

        {!split && height >= 480 && fontScale < 1.8 ? disc : null}

        <View style={{ gap: height < 480 ? 8 : 18 }}>
          <View style={s.spread}>
            <View style={{ flex: 1, gap: 4 }}>
              <Text style={[s.feature, { color: c.white, fontSize: 26 }]}>
                {t.title}
              </Text>
              <Text
                style={[
                  s.note,
                  { color: failed ? c.lime : 'rgba(255,255,255,0.72)' },
                ]}
              >
                {interrupted ? w.audioInterrupted : failed ? w.error : t.artist ?? w.artist}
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
              onPress={() => {
                if (interrupted) selectScenario('normal')
                step(-1)
              }}
              color={c.white}
            />
            <Toggle large />
            <Icon
              icon={SkipForward}
              surface
              dark
              label={w.skip}
              solid
              onPress={() => {
                if (interrupted) selectScenario('normal')
                step(1)
              }}
              color={c.white}
            />
          </View>

          <View style={{ alignItems: 'center' }}>
            <SpringPressable
              label={`${w.modePrefix} ${w.modes[mode]}`}
              scaleTo={0.96}
              onPress={() => {
                const nextMode = (mode + 1) % 3
                tapSelection()
                chooseMode(nextMode)
                toast.show({
                  title: `${w.modePrefix} · ${w.modes[nextMode]}`,
                  tone: 'info',
                  duration: 1500,
                })
              }}
              style={{
                minHeight: 42,
                paddingHorizontal: 18,
                paddingVertical: 10,
                borderRadius: 999,
                backgroundColor: 'rgba(255,255,255,0.1)',
                borderWidth: StyleSheet.hairlineWidth,
                borderColor: 'rgba(255,255,255,0.2)',
                justifyContent: 'center',
                alignItems: 'center',
              }}
            >
              <Text style={[s.note, { color: c.white, fontWeight: '500' }]}>
                {w.modePrefix} · {w.modes[mode]}
              </Text>
            </SpringPressable>
          </View>
        </View>
      </ScrollView>
    </LinearGradient>
  )
}

/** 播放队列模态页（/queue） */
export function Queue() {
  const ids = useSession((s) => s.ids)
  const mode = useSession((s) => s.mode)

  return (
    <Rows ids={ids} queue>
      <StatusBar style="dark" />
      <Head title={w.queue} back={back} />
      {ids.length ? (
        <Segments items={w.modes} active={mode} select={chooseMode} />
      ) : (
        <Empty icon={MusicNotes} title={w.noQueue} />
      )}
    </Rows>
  )
}
