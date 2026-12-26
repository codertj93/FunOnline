/** M2 · 同一播放会话的半屏队列。手柄负责高度和关闭，滚动区只处理曲目列表。 */
import { useEffect, useRef, useState, type ComponentRef } from 'react'
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { useLocalSearchParams } from 'expo-router'
import { StatusBar } from 'expo-status-bar'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Gesture, GestureDetector } from 'react-native-gesture-handler'
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated'
import { scheduleOnRN } from 'react-native-worklets'
import Svg, { Path } from 'react-native-svg'
import {
  findTrack,
  trackCoverSource,
  useLocalTracks,
  useRemoteTracks,
} from '@/data/localTracks'
import { useLiveEditions } from '@/data/live'
import {
  current,
  play,
  prioritize,
  toggle,
  useSession,
} from '@/platform/player'
import { c, Icon, radii, s, Tap, useTheme } from '@/ui'
import { usePane } from '@/ui/Window'
import { Close, Play, Wave } from '@/ui/icons'
import { Sleeve } from '@/ui/Record'
import { tapSelection } from '@/ui/haptics'
import { w } from '@/ui/words'
import { back, Like } from '../library/shared'
import { musicCopy as copy } from './copy'

const light = {
  surface: '#fdfbf7',
  text: '#1d1c19',
  muted: '#605e59',
  active: '#aa3914',
  soft: '#f2e6da',
}
const night = {
  surface: '#24262b',
  text: '#fcf9f6',
  muted: '#c3c2c2',
  active: '#ffab7f',
  soft: '#47372f',
}
const duration = 245

/** 优先播放和立即播放使用不同图标，避免混淆即将播放与当前曲目。 */
function Prioritize({ color }: { color: string }) {
  return (
    <Svg width={21} height={21} viewBox="0 0 24 24">
      <Path
        d="M3 5H21M3 11H12M3 17H9M13 14L17 10L21 14M17 10V19"
        stroke={color}
        strokeWidth={1.8}
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      />
    </Svg>
  )
}

/** 当前曲目固定在队首。切歌不离开队列，回到调用页时由根会话更新所有控件。 */
export function Queue() {
  const { dark, seedId } = useLocalSearchParams<{
    dark?: string
    seedId?: string
  }>()
  useLocalTracks()
  useRemoteTracks()
  const { editionTrackIds } = useLiveEditions()
  const { isDark } = useTheme()
  const { height, width, frame, fontScale } = usePane(true)
  const insets = useSafeAreaInsets()
  const nightMode = dark === '1' || (dark !== '0' && isDark)
  const palette = nightMode ? night : light
  const active = useSession(current)
  const dismissed = useSession((st) => st.dismissed)
  const snapshot = useSession((st) => st.ids)
  const playing = useSession((st) => st.playing)
  const loading = useSession((st) => st.loading)
  const failed = useSession((st) => st.failed)
  const mode = useSession((st) => st.mode)
  const hasCurrent = Boolean(active && !dismissed)
  const ids = hasCurrent ? snapshot : editionTrackIds
  const first = Math.max(
    0,
    ids.indexOf(hasCurrent ? (active?.id ?? '') : (seedId ?? '')),
  )
  const ordered = ids.slice(first).concat(ids.slice(0, first))
  const full = Math.min(height - insets.top - 8, height * 0.86)
  const middle = Math.min(
    full,
    Math.max(height * 0.55, Math.min(385, height * 0.66)),
  )
  const extent = useSharedValue(0)
  const initial = useSharedValue(0)
  const [expanded, setExpanded] = useState(false)
  const [undo, setUndo] = useState<{
    id: string
    title: string
    restore: () => boolean
    ids: string[]
  } | null>(null)
  const list = useRef<ComponentRef<typeof ScrollView>>(null)
  const style = useAnimatedStyle(() => ({ height: Math.max(1, extent.get()) }))
  const shade = useAnimatedStyle(() => ({
    opacity: Math.min(1, extent.get() / middle) * 0.42,
  }))
  useEffect(() => {
    extent.set(withTiming(expanded ? full : middle, { duration }))
  }, [full, middle, expanded, extent])
  useEffect(() => {
    list.current?.scrollTo({ y: 0, animated: false })
  }, [active?.id, snapshot])
  // 撤销提示超时不应打断用户刚开始的队列滚动。
  useEffect(() => {
    if (!undo) return
    const timer = setTimeout(() => setUndo(null), 5000)
    return () => clearTimeout(timer)
  }, [undo])

  const drag = Gesture.Pan()
    .minDistance(6)
    .onStart(() => {
      initial.set(extent.get())
    })
    .onUpdate((e) => {
      extent.set(Math.min(full, Math.max(0, initial.get() - e.translationY)))
    })
    .onEnd((e) => {
      const target =
        extent.get() + Math.min(900, Math.max(-900, -e.velocityY)) * 0.1
      if (target < middle * 0.73) {
        extent.set(
          withTiming(0, { duration: 175 }, (finished) => {
            if (finished) scheduleOnRN(back)
          }),
        )
        return
      }
      const large = target > (middle + full) / 2
      extent.set(withTiming(large ? full : middle, { duration }))
      scheduleOnRN(setExpanded, large)
    })
    .onFinalize((_e, ok) => {
      if (!ok) extent.set(withTiming(expanded ? full : middle, { duration }))
    })
  const compact = width < 350 || fontScale > 1.3
  return (
    <View
      style={styles.container}
      accessibilityViewIsModal
      onAccessibilityEscape={back}
    >
      <StatusBar style={nightMode ? 'light' : 'dark'} />
      <Animated.View
        pointerEvents="none"
        style={[StyleSheet.absoluteFill, { backgroundColor: '#06070b' }, shade]}
      />
      <Pressable
        style={StyleSheet.absoluteFill}
        accessible={false}
        onPress={back}
      />
      <Animated.View
        style={[
          styles.sheet,
          style,
          {
            width: Math.min(640, width),
            marginLeft: frame.marginLeft,
            backgroundColor: palette.surface,
            paddingLeft: insets.left,
            paddingRight: insets.right,
          },
        ]}
      >
        <GestureDetector gesture={drag}>
          <View
            collapsable={false}
            style={{ paddingHorizontal: 18, paddingTop: 20, paddingBottom: 5 }}
          >
            <View style={[s.row, { gap: 10 }]}>
              <Text
                accessibilityRole="header"
                style={[s.section, { flexShrink: 1, color: palette.text }]}
              >
                {copy.queue}
              </Text>
              <Text style={[s.caption, { flex: 1, color: palette.muted }]}>
                {copy.count(ids.length)}
              </Text>
              <Icon
                icon={Close}
                surface
                dark={nightMode}
                label={copy.close}
                size={18}
                color={palette.text}
                onPress={back}
              />
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={expanded ? copy.less : copy.more}
              accessibilityState={{ expanded }}
              onPress={() => setExpanded((x) => !x)}
              style={styles.grip}
            >
              <View
                style={{
                  width: 38,
                  height: 5,
                  borderRadius: 4,
                  opacity: 0.48,
                  backgroundColor: palette.muted,
                }}
              />
            </Pressable>
          </View>
        </GestureDetector>
        <ScrollView
          ref={list}
          style={{ flex: 1 }}
          contentContainerStyle={{
            paddingHorizontal: 10,
            paddingBottom: Math.max(insets.bottom, 18),
          }}
        >
          {ordered.map((id, rank) => {
            const t = findTrack(id)
            if (!t) return null
            const live = hasCurrent && rank === 0
            const byline = live
              ? failed
                ? w.playbackFailed
                : loading
                  ? w.loadingTrack
                  : playing
                    ? w.now
                    : w.paused
              : (t.artist ?? w.artist)
            const clock =
              Math.floor(t.seconds / 60) +
              ':' +
              String(t.seconds % 60).padStart(2, '0')
            return (
              <View key={id}>
                {rank === 1 && hasCurrent ? (
                  <View
                    style={[
                      s.spread,
                      {
                        marginHorizontal: 12,
                        paddingTop: 14,
                        paddingBottom: 6,
                      },
                    ]}
                  >
                    <Text style={[s.caption, { color: palette.muted }]}>
                      {mode === 0 ? copy.upcoming : w.modes[mode]}
                    </Text>
                    {mode === 0 && ordered.length > 2 && !compact ? (
                      <Text style={[s.note, { color: palette.muted }]}>
                        {copy.hint}
                      </Text>
                    ) : null}
                  </View>
                ) : null}
                <View
                  style={[
                    s.row,
                    {
                      gap: 0,
                      minHeight: 66,
                      paddingHorizontal: 6,
                      borderRadius: radii.control,
                      borderCurve: 'continuous',
                      backgroundColor: live ? palette.soft : 'transparent',
                    },
                  ]}
                >
                  <Tap
                    disabled={live && loading}
                    label={
                      (live && playing ? w.pause : w.play) +
                      ' ' +
                      t.title +
                      ' ' +
                      byline
                    }
                    style={[
                      s.row,
                      {
                        flex: 1,
                        gap: 10,
                        paddingVertical: 10,
                        paddingHorizontal: 5,
                      },
                    ]}
                    onPress={() => {
                      if (live) toggle()
                      else play(ids, ids.indexOf(id))
                    }}
                  >
                    <View style={{ width: compact ? 36 : 46 }}>
                      <Sleeve src={trackCoverSource(t)} id={id} />
                      {live ? (
                        <View style={styles.indicator}>
                          {playing ? (
                            <Wave size={21} color={c.white} />
                          ) : (
                            <Play size={18} active color={c.white} />
                          )}
                        </View>
                      ) : null}
                    </View>
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text
                        style={[
                          s.label,
                          {
                            color: live ? palette.active : palette.text,
                            fontSize: compact ? 14 : 16,
                          },
                        ]}
                      >
                        {t.title}
                      </Text>
                      <Text
                        style={[
                          s.caption,
                          { color: palette.muted, fontSize: 13 },
                        ]}
                      >
                        {byline} · {clock}
                      </Text>
                    </View>
                  </Tap>
                  {hasCurrent && rank > 1 && mode === 0 ? (
                    <Tap
                      label={copy.prioritize + ' ' + t.title}
                      style={styles.action}
                      onPress={() => {
                        const restore = prioritize(id)
                        if (!restore) return
                        tapSelection()
                        setUndo({
                          id: ordered[0],
                          title: t.title,
                          restore,
                          ids: useSession.getState().ids,
                        })
                      }}
                    >
                      <Prioritize color={palette.muted} />
                    </Tap>
                  ) : null}
                  <Like kind="tracks" id={id} dark={dark === '1'} />
                </View>
              </View>
            )
          })}
        </ScrollView>
        {undo &&
        undo.id === active?.id &&
        undo.ids === snapshot &&
        mode === 0 ? (
          <View
            style={[
              s.row,
              {
                paddingHorizontal: 20,
                paddingBottom: Math.max(insets.bottom, 8),
                backgroundColor: palette.soft,
              },
            ]}
          >
            <Text
              accessibilityLiveRegion="polite"
              numberOfLines={1}
              style={[s.caption, { color: palette.text, flex: 1 }]}
            >
              {w.skip} · {undo.title}
            </Text>
            <Tap
              style={styles.action}
              label={w.undo}
              onPress={() => {
                undo.restore()
                setUndo(null)
              }}
            >
              <Text style={[s.label, { color: palette.active }]}>{w.undo}</Text>
            </Tap>
          </View>
        ) : null}
      </Animated.View>
    </View>
  )
}

const styles = StyleSheet.create({
  container: { flex: 1, justifyContent: 'flex-end', alignItems: 'center' },
  sheet: {
    borderTopLeftRadius: radii.sheet,
    borderTopRightRadius: radii.sheet,
    borderCurve: 'continuous',
    overflow: 'hidden',
  },
  action: {
    minHeight: 48,
    minWidth: 48,
    justifyContent: 'center',
    alignItems: 'center',
  },
  grip: {
    position: 'absolute',
    top: 0,
    width: 92,
    height: 44,
    paddingTop: 10,
    alignSelf: 'center',
    alignItems: 'center',
  },
  indicator: {
    ...StyleSheet.absoluteFill,
    borderRadius: radii.thumb,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#0007',
  },
})
