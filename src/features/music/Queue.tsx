/**
 * M2 · 同一播放会话的半屏队列抽屉（src/features/music/Queue.tsx）
 *
 * 架构与交互约束：
 * 1. 支持素白（white）、暖纸（warm）、夜读（night）三套局部纸面主题，文字与心形对比度均满足 WCAG AA（≥ 4.5:1 · PV01）；
 * 2. 面板采用固定高度 + UI 线程 translateY 位移（半屏 / 展开 / 收起），彻底消除拖拽与展开时的逐帧布局重排（PV09）；
 * 3. 拖拽关闭、遮罩点击、关闭按钮与无障碍 Escape 共享统一关闭锁 closingRef / closingSV，杜绝重复退栈（PV09）；
 * 4. 拖拽手势通过 useMemo 稳定缓存，列表改用虚拟化 FlatList + O(1) 曲目映射，避免长队列首屏全量挂载，保留所有曲目（E10）。
 */
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentRef,
} from 'react'
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native'
import { useLocalSearchParams } from 'expo-router'
import { StatusBar } from 'expo-status-bar'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Gesture, GestureDetector } from 'react-native-gesture-handler'
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated'
import { scheduleOnRN } from 'react-native-worklets'
import Svg, { Path } from 'react-native-svg'
import { useMotionRestriction } from '@/ui/motionPreference'
import { tracks as builtinTracks } from '@/data/catalog'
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
import { resolveQueuePaper } from '@/ui/navigationSurface'
import { back, Like } from '../library/shared'
import { musicCopy as copy } from './copy'

/** 三套队列局部纸面配色（白纸 / 暖纸 / 夜读），全部前景对表面及当前行底色满足 ≥ 4.5:1（PV01）。 */
const QUEUE_PALETTES = {
  white: {
    surface: '#FDFBF7',
    text: '#1D1C19',
    muted: '#5C5953',
    active: '#A53714',
    soft: '#F2E6DA',
  },
  warm: {
    surface: '#F4E9D3',
    text: '#342516',
    muted: '#695A42',
    active: '#933216',
    soft: '#E7D8BC',
  },
  night: {
    surface: '#24262B',
    text: '#FCF9F6',
    muted: '#C3C2C2',
    active: '#FFAB7F',
    soft: '#47372F',
  },
} as const

const duration = 245

/** 播放中三柱微律动音频指示条（UI 线程驱动，减少动态模式下静默降级为实心音浪图标）。 */
function EqualizerBars({ color }: { color: string }) {
  const reduced = useMotionRestriction()
  const b1 = useSharedValue(0.35)
  const b2 = useSharedValue(0.85)
  const b3 = useSharedValue(0.5)

  useEffect(() => {
    if (reduced) {
      cancelAnimation(b1)
      cancelAnimation(b2)
      cancelAnimation(b3)
      return
    }
    const ease = Easing.inOut(Easing.quad)
    b1.set(
      withRepeat(
        withSequence(
          withTiming(1, { duration: 360, easing: ease }),
          withTiming(0.28, { duration: 380, easing: ease }),
        ),
        -1,
        false,
      ),
    )
    b2.set(
      withRepeat(
        withSequence(
          withTiming(0.32, { duration: 310, easing: ease }),
          withTiming(1, { duration: 340, easing: ease }),
        ),
        -1,
        false,
      ),
    )
    b3.set(
      withRepeat(
        withSequence(
          withTiming(0.95, { duration: 420, easing: ease }),
          withTiming(0.3, { duration: 360, easing: ease }),
        ),
        -1,
        false,
      ),
    )
    return () => {
      cancelAnimation(b1)
      cancelAnimation(b2)
      cancelAnimation(b3)
    }
  }, [reduced, b1, b2, b3])

  const s1 = useAnimatedStyle(() => ({ transform: [{ scaleY: b1.get() }] }))
  const s2 = useAnimatedStyle(() => ({ transform: [{ scaleY: b2.get() }] }))
  const s3 = useAnimatedStyle(() => ({ transform: [{ scaleY: b3.get() }] }))

  if (reduced) return <Wave size={20} color={color} />

  return (
    <View
      accessible={false}
      style={{
        flexDirection: 'row',
        alignItems: 'flex-end',
        gap: 2.5,
        height: 15,
      }}
    >
      {[s1, s2, s3].map((anim, idx) => (
        <Animated.View
          key={idx}
          style={[
            {
              width: 3,
              height: 14,
              borderRadius: 1.5,
              backgroundColor: color,
              transformOrigin: 'bottom',
            },
            anim,
          ]}
        />
      ))}
    </View>
  )
}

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
export function Queue({
  paperOverride,
}: {
  /** `/player` 深链无当前曲目回落时固定纸张，保持与 darkNavigationSurface 的深底判定一致。 */
  paperOverride?: 'white' | 'warm' | 'night'
} = {}) {
  const { dark, paper, seedId } = useLocalSearchParams<{
    dark?: string
    paper?: string
    seedId?: string
  }>()
  const localTracks = useLocalTracks()
  const remoteTracks = useRemoteTracks()
  const { editionTrackIds } = useLiveEditions()
  const { isDark } = useTheme()
  const { height, width, frame, fontScale } = usePane(true)
  const insets = useSafeAreaInsets()
  const paperTheme = resolveQueuePaper(paperOverride ?? paper, dark, isDark)
  const nightMode = paperTheme === 'night'
  const palette = QUEUE_PALETTES[paperTheme]
  const active = useSession(current)
  const dismissed = useSession((st) => st.dismissed)
  const snapshot = useSession((st) => st.ids)
  const playing = useSession((st) => st.playing)
  const loading = useSession((st) => st.loading)
  const failed = useSession((st) => st.failed)
  const mode = useSession((st) => st.mode)
  const hasCurrent = Boolean(active && !dismissed)
  const ids = hasCurrent ? snapshot : editionTrackIds

  // 稳定 ID → 队列原下标映射，避免 100–1000 首长队列点击或渲染时 O(N²) 查找（E10）
  const indexById = useMemo(() => {
    const map = new Map<string, number>()
    for (let i = 0; i < ids.length; i++) map.set(ids[i], i)
    return map
  }, [ids])

  // 预建曲目元数据 O(1) 索引，避免 FlatList 渲染行逐项线性扫描（E10）
  const trackMap = useMemo(() => {
    const map = new Map<string, NonNullable<ReturnType<typeof findTrack>>>()
    for (const t of builtinTracks) map.set(t.id, t)
    for (const t of remoteTracks) map.set(t.id, t)
    for (const t of localTracks) map.set(t.id, t)
    return map
  }, [localTracks, remoteTracks])

  const ordered = useMemo(() => {
    const targetId = hasCurrent ? (active?.id ?? '') : (seedId ?? '')
    const first = Math.max(0, indexById.get(targetId) ?? 0)
    return ids.slice(first).concat(ids.slice(0, first))
  }, [ids, indexById, hasCurrent, active?.id, seedId])

  // 极矮/分屏窗口下允许面板收缩到可用高度以内，避免最小 240dp 超出窗口。
  const full = Math.max(0, Math.min(height - insets.top - 8, Math.max(240, height * 0.86)))
  const middle = Math.min(
    full,
    Math.max(height * 0.55, Math.min(385, height * 0.66)),
  )
  const halfOffset = Math.max(0, full - middle)

  const fullSV = useSharedValue(full)
  const middleSV = useSharedValue(middle)
  const translateY = useSharedValue(full)
  const startY = useSharedValue(halfOffset)
  const expandedSV = useSharedValue(false)
  const closingSV = useSharedValue(false)
  const closingRef = useRef(false)
  const [expanded, setExpanded] = useState(false)
  const [isClosing, setIsClosing] = useState(false)
  const [dragDismissed, setDragDismissed] = useState(false)
  const [undo, setUndo] = useState<{
    id: string
    title: string
    restore: () => boolean
    ids: string[]
  } | null>(null)
  const list = useRef<ComponentRef<typeof FlatList<string>>>(null)

  useEffect(() => {
    fullSV.set(full)
    middleSV.set(middle)
  }, [full, middle, fullSV, middleSV])

  useEffect(() => {
    expandedSV.set(expanded)
    if (closingSV.get()) return
    translateY.set(withTiming(expanded ? 0 : halfOffset, { duration }))
  }, [expanded, halfOffset, expandedSV, closingSV, translateY])

  useEffect(() => {
    list.current?.scrollToOffset({ offset: 0, animated: false })
  }, [active?.id, snapshot])

  // 撤销提示超时不应打断用户刚开始的队列滚动。
  useEffect(() => {
    if (!undo) return
    const timer = setTimeout(() => setUndo(null), 5000)
    return () => clearTimeout(timer)
  }, [undo])

  /** 拖拽关闭动画落地后经统一关闭锁执行单次退栈，杜绝与点击遮罩/按钮并发重复退栈（PV09）。 */
  useEffect(() => {
    if (!dragDismissed || closingRef.current) return
    closingRef.current = true
    setIsClosing(true)
    back()
  }, [dragDismissed])

  /** 统一关闭入口：拖拽关闭、遮罩点击、关闭按钮与 Escape 共享单关闭锁，杜绝快速双击重复退栈（PV09）。 */
  const closeSheet = useCallback(() => {
    if (closingRef.current || closingSV.get()) return
    closingRef.current = true
    closingSV.set(true)
    setIsClosing(true)
    translateY.set(
      withTiming(fullSV.get(), { duration: 175 }, () => {
        scheduleOnRN(back)
      }),
    )
  }, [closingSV, fullSV, translateY])

  const style = useAnimatedStyle(() => ({
    transform: [{ translateY: translateY.get() }],
  }))
  const shade = useAnimatedStyle(() => {
    const visible = Math.max(0, fullSV.get() - translateY.get())
    const mid = Math.max(1, middleSV.get())
    return {
      opacity: Math.min(1, visible / mid) * 0.42,
    }
  })

  // 用 useMemo 稳定拖拽手势对象，所有几何边界均通过 SharedValue 读取（PV09）
  const drag = useMemo(
    () =>
      Gesture.Pan()
        .maxPointers(1)
        .failOffsetX([-12, 12])
        .activeOffsetY([-6, 6])
        .onStart(() => {
          'worklet'
          if (closingSV.get()) return
          startY.set(translateY.get())
        })
        .onUpdate((e) => {
          'worklet'
          if (closingSV.get()) return
          const next = startY.get() + e.translationY
          translateY.set(Math.max(0, Math.min(fullSV.get(), next)))
        })
        .onEnd((e, success) => {
          'worklet'
          if (!success || closingSV.get()) return
          const f = fullSV.get()
          const m = middleSV.get()
          const visible =
            f - translateY.get() + Math.min(900, Math.max(-900, -e.velocityY)) * 0.1
          if (visible < m * 0.73) {
            closingSV.set(true)
            translateY.set(
              withTiming(f, { duration: 175 }, () => {
                scheduleOnRN(setDragDismissed, true)
              }),
            )
            return
          }
          const large = visible > (m + f) / 2
          translateY.set(withTiming(large ? 0 : Math.max(0, f - m), { duration }))
          scheduleOnRN(setExpanded, large)
        })
        .onFinalize((_e, ok) => {
          'worklet'
          if (!ok && !closingSV.get()) {
            const f = fullSV.get()
            const m = middleSV.get()
            translateY.set(
              withTiming(expandedSV.get() ? 0 : Math.max(0, f - m), {
                duration,
              }),
            )
          }
        }),
    [closingSV, expandedSV, fullSV, middleSV, startY, translateY],
  )

  const compact = width < 350 || fontScale > 1.3
  const showUndo = Boolean(
    !isClosing &&
      undo &&
      undo.id === active?.id &&
      undo.ids === snapshot &&
      mode === 0,
  )
  // 半屏态下固定高度面板底部有 halfOffset 位于屏幕下方，补充等量底部滚动留白保证末项可完整滚出（PV09）
  const bottomClearance =
    Math.max(insets.bottom, 18) + (expanded ? 0 : halfOffset) + (showUndo ? 60 : 0)

  const renderTrack = useCallback(
    ({ item: id, index: rank }: { item: string; index: number }) => {
      const t = trackMap.get(id) ?? findTrack(id)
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
        <View>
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
                else play(ids, indexById.get(id) ?? 0)
              }}
            >
              <View style={{ width: compact ? 36 : 46 }}>
                <Sleeve src={trackCoverSource(t)} id={id} />
                {live ? (
                  <View style={styles.indicator}>
                    {playing ? (
                      <EqualizerBars color={c.white} />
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
            <Like kind="tracks" id={id} paperTheme={paperTheme} />
          </View>
        </View>
      )
    },
    [
      trackMap,
      hasCurrent,
      failed,
      loading,
      playing,
      palette,
      mode,
      ordered,
      compact,
      ids,
      indexById,
      paperTheme,
    ],
  )

  return (
    <View
      style={styles.container}
      accessibilityViewIsModal
      onAccessibilityEscape={closeSheet}
    >
      <StatusBar style={nightMode ? 'light' : 'dark'} />
      <Animated.View
        pointerEvents="none"
        style={[StyleSheet.absoluteFill, { backgroundColor: '#06070b' }, shade]}
      />
      <Pressable
        style={StyleSheet.absoluteFill}
        accessible={false}
        onPress={closeSheet}
      />
      <Animated.View
        style={[
          styles.sheet,
          style,
          {
            height: full,
            maxHeight: full,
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
                onPress={closeSheet}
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
        <FlatList
          ref={list}
          data={ordered}
          keyExtractor={(id) => id}
          renderItem={renderTrack}
          initialNumToRender={16}
          maxToRenderPerBatch={16}
          windowSize={7}
          style={{ flex: 1 }}
          scrollIndicatorInsets={{ bottom: bottomClearance }}
          contentContainerStyle={{
            paddingHorizontal: 10,
            paddingBottom: bottomClearance,
          }}
        />
      </Animated.View>
      {showUndo && undo ? (
        <View
          style={[
            s.row,
            {
              position: 'absolute',
              bottom: 0,
              width: Math.min(640, width),
              marginLeft: frame.marginLeft,
              paddingHorizontal: 20,
              paddingBottom: Math.max(insets.bottom, 8),
              paddingLeft: 20 + insets.left,
              paddingRight: 20 + insets.right,
              backgroundColor: palette.soft,
              borderTopWidth: StyleSheet.hairlineWidth,
              borderTopColor: nightMode
                ? 'rgba(255,255,255,0.12)'
                : 'rgba(52,37,22,0.12)',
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
    height: 48,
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
