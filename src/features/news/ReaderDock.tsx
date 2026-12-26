/**
 * N1 × M2 · 阅读子页伴读播放栏与文末配乐卡片（src/features/news/ReaderDock.tsx）
 *
 * 交互与视觉约束：
 * 1. 仅在全局音频会话处于播放/加载状态（或本次阅读页会话内刚听歌后暂停）时展示悬浮 ReaderDock，
 *    无音频播放时子界面绝不遮挡正文；
 * 2. ReaderDock 全量采用自适应液态毛玻璃（LiquidSurface）+ 统一 radii.dock 圆角，完美匹配白纸 / 暖纸 / 夜间三态阅读纸色；
 * 3. 文末提供克制的内联「本期配乐」卡片（SuggestedSong），未播放或正在播放其他曲目时均可按需一键点播，翻篇永不自动切歌。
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

/** 伴读悬浮播放条：仅在音频活跃时挂载，提供播放/暂停、队列与一键关闭入口。 */
export function ReaderDock({
  seedId,
  queue = editionTracks,
  dark,
}: {
  seedId: string
  queue?: string[]
  dark: boolean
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
  const ink = dark ? '#F3EFE8' : '#201F1B'
  const mutedInk = dark ? 'rgba(243, 239, 232, 0.72)' : '#65605A'
  const accentBg = dark ? 'rgba(255, 255, 255, 0.14)' : 'rgba(172, 57, 23, 0.12)'
  const accentFg = dark ? '#FFFFFF' : '#AC3917'
  const description = active || showStatus ? caption : copy.music
  const params = { seedId, dark: dark ? '1' : '0' }
  return (
    <LiquidSurface
      isInteractive
      dark={dark}
      glassStyle="regular"
      tintColor={
        dark
          ? Platform.OS === 'ios'
            ? 'rgba(22, 28, 38, 0.56)'
            : 'rgba(22, 28, 38, 0.80)'
          : Platform.OS === 'ios'
            ? 'rgba(252, 250, 245, 0.56)'
            : 'rgba(252, 250, 245, 0.84)'
      }
      style={{
        borderRadius: radii.dock,
        borderCurve: 'continuous',
        width: '100%',
        maxWidth: 620,
        alignSelf: 'center',
        paddingVertical: 6,
        paddingLeft: 10,
        paddingRight: 6,
        flexDirection: 'row',
        alignItems: 'center',
        boxShadow:
          Platform.OS === 'ios'
            ? dark
              ? '0 10px 28px rgba(0, 0, 0, 0.36)'
              : '0 8px 24px rgba(24, 32, 42, 0.12)'
            : undefined,
        elevation: Platform.OS === 'android' ? 5 : undefined,
      }}
    >
      <Tap
        label={`${w.player}，${description}，${track.title}`}
        style={[s.row, { flex: 1, minHeight: 48, paddingRight: 6 }]}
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
            style={[s.label, { color: ink, fontSize: 15, lineHeight: 20 }]}
          >
            {track.title}
          </Text>
          <Text
            numberOfLines={1}
            style={[s.caption, { color: mutedInk, fontSize: 12, lineHeight: 16 }]}
          >
            {description}
            {track.artist ? ` · ${track.artist}` : ''}
          </Text>
        </View>
      </Tap>
      <View
        style={{
          width: 42,
          height: 42,
          borderRadius: 21,
          backgroundColor: accentBg,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Icon {...control} size={18} solid color={accentFg} />
      </View>
      <Icon
        icon={QueueIcon}
        label={w.queue}
        color={ink}
        size={20}
        onPress={() => router.push({ pathname: '/queue', params })}
      />
      <SpringPressable
        label={w.dismissMini}
        haptic
        scaleTo={0.9}
        onPress={dismiss}
        style={{
          width: 40,
          height: 40,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Close size={16} color={mutedInk} strokeWidth={2} />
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
