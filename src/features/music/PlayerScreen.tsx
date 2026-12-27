/**
 * M2 · 全屏沉浸黑胶播放器（src/features/music/PlayerScreen.tsx）
 *
 * 架构与交互约束：
 * 1. 进度滑块拆分为独立叶组件（Progress），拖动期间仅更新本地预览值，松手一次 seekTo；
 * 2. 唱片区域独立挂载左右滑动切歌（SegmentSwipe），不抢占下方进度滑块拖动；
 * 3. 固定顶栏保留收起与队列入口，支持横屏分栏与折叠半折布局自适应。
 */
import { useLayoutEffect, useState } from 'react'
import { ScrollView, StyleSheet, Text, View } from 'react-native'
import { LinearGradient } from 'expo-linear-gradient'
import { router, useLocalSearchParams } from 'expo-router'
import { StatusBar } from 'expo-status-bar'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import Slider from '@react-native-community/slider'
import { editionTracks } from '@/data/editions'
import { useLiveEditions } from '@/data/live'
import {
  findTrack,
  trackCoverSource,
  useLocalTracks,
  useRemoteTracks,
} from '@/data/localTracks'
import {
  chooseMode,
  current,
  prepare,
  seek,
  step,
  useSession,
} from '@/platform/player'
import { c, Icon, s, Tap } from '@/ui'
import { tapSelection } from '@/ui/haptics'
import {
  ChevronDown,
  QueueIcon,
  Repeat,
  RepeatOne,
  Shuffle,
  SkipBack,
  SkipForward,
} from '@/ui/icons'
import { SegmentSwipe } from '@/ui/SegmentSwipe'
import { Turntable } from '@/ui/Turntable'
import { usePane } from '@/ui/Window'
import { w } from '@/ui/words'
import { back, Like } from '../library/shared'
import { formatTrackTime, Toggle } from './controls'
import { musicCopy as copy } from './copy'
import { Queue } from './Queue'

const clockStyle = StyleSheet.create({
  digits: { color: 'rgba(255,255,255,0.8)', fontVariant: ['tabular-nums'] },
}).digits

/** 独立进度条订阅组件：拖动期间仅更新本地预览值，松手一次 seekTo；冷启未加载时回落曲目已知时长 */
function Progress() {
  const t = useSession(current)
  const position = useSession((st) => st.position)
  const duration = useSession((st) => st.duration)
  const [remaining, setRemaining] = useState(false)
  const [drag, set] = useState<number | null>(null)
  const total = duration > 0 ? duration : (t?.seconds ?? 0)
  const [trackWidth, setTrackWidth] = useState(0)
  const currentPos = Math.min(drag ?? position, total || 1)
  // AAC 容器保留毫秒精度。显示时长与歌单统一取整，拖动定位仍使用原始秒数。
  const displayTotal = Math.round(total)
  const displayTime = formatTrackTime(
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
            text: `${formatTrackTime(currentPos)} / ${formatTrackTime(displayTotal)}`,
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
        <Text style={[s.caption, clockStyle]}>
          {formatTrackTime(currentPos)}
        </Text>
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
  useRemoteTracks()
  const { editionTrackIds } = useLiveEditions()
  const t = useSession(current)
  const playing = useSession((st) => st.playing)
  const loading = useSession((st) => st.loading)
  const mode = useSession((st) => st.mode)
  const failed = useSession((st) => st.failed)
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
    if (typeof seedId === 'string') {
      const idx = editionTrackIds.indexOf(seedId)
      if (idx >= 0) prepare(editionTrackIds, idx)
      else prepare(editionTracks, editionTracks.indexOf(seedId))
    }
  }, [seedId, editionTrackIds])
  // 深链 /player 在会话为空时回落到夜间队列，避免白纸队列配浅色导航栏图标；
  // 外层深底保证状态栏/导航栏浅色图标在遮罩上方仍有足够对比度。
  if (!t) {
    return (
      <View style={{ flex: 1, backgroundColor: '#121315' }}>
        <Queue paperOverride="night" />
      </View>
    )
  }

  const diameter = split
    ? Math.min(
        split.before,
        height + frame.marginTop,
        width + frame.marginLeft,
      ) * 0.8
    : Math.min(width - insets.left - insets.right - 70, height * 0.39, 410)

  function skip(direction: 1 | -1) {
    step(direction)
  }

  // 仅在唱片区域识别左右滑动，不能抢占下方进度条的拖动。
  const disc = (
    <View style={{ width: '100%', height: diameter + 16 }}>
      <SegmentSwipe
        index={1}
        count={3}
        onChange={(nextIdx) => skip(nextIdx > 1 ? 1 : -1)}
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
                    {failed ? w.error : (t.artist ?? w.artist)}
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
