/**
 * N1 × M2 · 阅读子页伴读播放栏与文末配乐卡片（src/features/news/ReaderDock.tsx）
 *
 * 交互与视觉约束：
 * 1. 仅在全局音频会话处于播放/加载状态（或本次阅读页会话内刚听歌后暂停）时展示悬浮 ReaderDock，
 *    无音频播放时子界面绝不遮挡正文；
 * 2. PV01 / PV05：支持显式传入 paperTheme（white / warm / night）三套高对比配色，
 *    跳转 /queue 时同步携带 { seedId, dark, paper }；Android 悬浮条采用 0.95–0.96 高遮蔽底色杜绝底字透叠；
 * 3. PV08：播放/暂停、队列与关闭按钮统一保证 ≥ 48×48 逻辑触控热区，杜绝外框裁剪内层图标；
 * 4. 文末提供克制的内联「本期配乐」卡片（SuggestedSong），翻篇永不自动切歌。
 */
import { router } from 'expo-router'
import { Platform, StyleSheet, Text, View } from 'react-native'
import {
  findTrack,
  trackCoverSource,
  useLocalTracks,
  useRemoteTracks,
} from '@/data/localTracks'
import { editionTracks } from '@/data/editions'
import { current, dismiss, play, useSession } from '@/platform/player'
import { Icon, radii, s, Tap } from '@/ui'
import { LiquidSurface } from '@/ui/Glass'
import { SpinningDisc, SpringPressable } from '@/ui/Motion'
import { DiscFace } from '@/ui/Record'
import { Close, Play, QueueIcon } from '@/ui/icons'
import { w } from '@/ui/words'
import { useSoundtrack } from '../useSoundtrack'
import { copy } from './copy'
import type { EffectivePaperTheme } from './model'
import { papers } from './ReaderTools'

/** 三态阅读纸色对应的伴读条配色表（PV01 / PV05）：前景色统一取自 papers 单一真相源，Android 端采用 0.95–0.96 高遮蔽色。 */
const DOCK_PALETTE: Record<
  EffectivePaperTheme,
  {
    ink: string
    mutedInk: string
    accentBg: string
    accentFg: string
    iosTint: string
    androidTint: string
  }
> = {
  white: {
    ink: papers.white.ink,
    mutedInk: papers.white.muted,
    accentBg: 'rgba(165, 55, 20, 0.12)',
    accentFg: papers.white.accent,
    iosTint: 'rgba(252, 250, 245, 0.58)',
    androidTint: 'rgba(252, 250, 245, 0.96)',
  },
  warm: {
    ink: papers.warm.ink,
    mutedInk: papers.warm.muted,
    accentBg: 'rgba(147, 50, 22, 0.14)',
    accentFg: papers.warm.accent,
    iosTint: 'rgba(244, 233, 211, 0.68)',
    androidTint: 'rgba(244, 233, 211, 0.96)',
  },
  night: {
    ink: papers.night.ink,
    mutedInk: papers.night.muted,
    accentBg: 'rgba(255, 255, 255, 0.14)',
    accentFg: '#FFFFFF',
    iosTint: 'rgba(22, 28, 38, 0.60)',
    androidTint: 'rgba(22, 28, 38, 0.95)',
  },
}

/** 伴读悬浮播放条：仅在音频活跃时挂载，提供播放/暂停、队列与一键关闭入口。 */
export function ReaderDock({
  seedId,
  queue = editionTracks,
  dark,
  paperTheme,
}: {
  seedId: string
  queue?: string[]
  dark?: boolean
  paperTheme?: EffectivePaperTheme
}) {
  useLocalTracks()
  useRemoteTracks()
  const idx = Math.max(0, queue.indexOf(seedId))
  const { active, caption, showStatus, control } = useSoundtrack(idx, queue)
  const playing = useSession((st) => st.playing)
  const loading = useSession((st) => st.loading)
  const failed = useSession((st) => st.failed)
  const track = active ?? findTrack(seedId)
  if (!track) return null

  const resolvedPaper: EffectivePaperTheme =
    paperTheme ?? (dark ? 'night' : 'white')
  const isNight = resolvedPaper === 'night'
  const palette = DOCK_PALETTE[resolvedPaper]
  const description = active || showStatus ? caption : copy.music
  const params = {
    seedId,
    dark: isNight ? '1' : '0',
    paper: resolvedPaper,
  }
  const ControlGlyph = control.icon

  return (
    <LiquidSurface
      isInteractive
      dark={isNight}
      glassStyle="regular"
      tintColor={
        Platform.OS === 'ios' ? palette.iosTint : palette.androidTint
      }
      style={{
        borderRadius: radii.dock,
        borderCurve: 'continuous',
        width: '100%',
        maxWidth: 620,
        alignSelf: 'center',
        paddingVertical: 4,
        paddingLeft: 10,
        paddingRight: 4,
        flexDirection: 'row',
        alignItems: 'center',
        boxShadow:
          Platform.OS === 'ios'
            ? isNight
              ? '0 10px 28px rgba(0, 0, 0, 0.36)'
              : '0 8px 24px rgba(24, 32, 42, 0.12)'
            : undefined,
        elevation: Platform.OS === 'android' ? 5 : undefined,
      }}
    >
      <Tap
        label={`${w.player}，${description}，${track.title}`}
        style={[s.row, { flex: 1, minHeight: 48, paddingRight: 4 }]}
        onPress={() => router.push({ pathname: '/player', params })}
      >
        <SpinningDisc
          key={track.id}
          active={playing && !failed && !loading}
          style={{ width: 40, height: 40 }}
        >
          <DiscFace compact id={track.id} src={trackCoverSource(track)} />
        </SpinningDisc>
        <View style={{ flex: 1, gap: 1 }}>
          <Text
            numberOfLines={1}
            style={[s.label, { color: palette.ink, fontSize: 15, lineHeight: 20 }]}
          >
            {track.title}
          </Text>
          <Text
            numberOfLines={1}
            style={[
              s.caption,
              { color: palette.mutedInk, fontSize: 12, lineHeight: 16 },
            ]}
          >
            {description}
            {track.artist ? ` · ${track.artist}` : ''}
          </Text>
        </View>
      </Tap>
      {/* PV08：播放/暂停外层触控热区严格保持 48×48，内部 40×40 圆徽避免嵌套裁剪 */}
      <SpringPressable
        label={control.label}
        disabled={control.disabled}
        haptic
        scaleTo={0.92}
        onPress={control.onPress}
        style={{
          width: 48,
          height: 48,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <View
          pointerEvents="none"
          style={{
            width: 40,
            height: 40,
            borderRadius: 20,
            backgroundColor: palette.accentBg,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <ControlGlyph size={18} color={palette.accentFg} active />
        </View>
      </SpringPressable>
      <Icon
        icon={QueueIcon}
        label={w.queue}
        color={palette.ink}
        size={20}
        onPress={() => router.push({ pathname: '/queue', params })}
      />
      {/* PV08：关闭按钮完整 48×48 触控热区，防止大字号或单手边缘误触 */}
      <SpringPressable
        label={w.dismissMini}
        haptic
        scaleTo={0.9}
        onPress={dismiss}
        style={{
          width: 48,
          height: 48,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Close size={16} color={palette.mutedInk} strokeWidth={2} />
      </SpringPressable>
    </LiquidSurface>
  )
}

/**
 * 文末伴读配乐入口（SuggestedSong）
 * 未在播放当前期次配乐时以克制的内联卡片呈现，用户可按需点播而不必常驻底部悬浮栏。
 */
export function SuggestedSong({
  seedId,
  queue = editionTracks,
  ink,
  muted,
  accent,
  dark,
}: {
  seedId: string
  queue?: string[]
  ink: string
  muted: string
  accent: string
  dark: boolean
}) {
  useRemoteTracks()
  const active = useSession((state) =>
    state.dismissed ? undefined : current(state),
  )
  const playing = useSession((state) => state.playing)
  const song = findTrack(seedId)
  if (!song || (active?.id === seedId && playing)) return null
  return (
    <SpringPressable
      label={`${w.play}，${copy.music}，${song.title}`}
      haptic
      scaleTo={0.985}
      onPress={() => play(queue, Math.max(0, queue.indexOf(seedId)))}
      style={[
        s.row,
        {
          marginTop: 22,
          paddingHorizontal: 14,
          paddingVertical: 12,
          gap: 12,
          borderRadius: radii.card,
          borderCurve: 'continuous',
          backgroundColor: dark
            ? 'rgba(255, 255, 255, 0.06)'
            : 'rgba(172, 57, 23, 0.06)',
          borderWidth: StyleSheet.hairlineWidth,
          borderColor: dark
            ? 'rgba(255, 255, 255, 0.12)'
            : 'rgba(172, 57, 23, 0.16)',
        },
      ]}
    >
      <View
        style={{
          width: 40,
          height: 40,
          borderRadius: 20,
          backgroundColor: accent,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Play size={16} color={dark ? '#14171B' : '#FFFFFF'} active />
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={[s.eyebrow, { color: accent }]}>{copy.music}</Text>
        <Text numberOfLines={1} style={[s.label, { color: ink, fontSize: 15 }]}>
          {song.title}
        </Text>
        {song.artist ? (
          <Text numberOfLines={1} style={[s.caption, { color: muted }]}>
            {song.artist}
          </Text>
        ) : null}
      </View>
    </SpringPressable>
  )
}
