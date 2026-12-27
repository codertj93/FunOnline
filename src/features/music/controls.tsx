/**
 * 音乐模块共享播放控制原语与时长格式化工具（src/features/music/controls.tsx）
 *
 * 供悬浮迷你条（MiniPlayer）与全屏黑胶播放器（PlayerScreen）复用，
 * 避免重复维护播放/暂停/加载/重试主控按钮状态机与时间格式化逻辑。
 * 小号控制钮外层触控热区固定为 48×48 逻辑像素，内部视觉圆保持 42pt 居中，兼顾紧凑观感与命中率（PV08）。
 */
import { View } from 'react-native'
import { toggle, useSession } from '@/platform/player'
import { c, useTheme } from '@/ui'
import { Pause, Play, Retry } from '@/ui/icons'
import { EditorialLoader, SpringPressable } from '@/ui/Motion'
import { w } from '@/ui/words'

/** 将秒数格式化为 m:ss 展示文本。 */
export function formatTrackTime(seconds: number): string {
  const safe = Math.max(0, Number.isFinite(seconds) ? seconds : 0)
  return `${Math.floor(safe / 60)}:${String(Math.floor(safe % 60)).padStart(2, '0')}`
}

/** 播放/暂停/重试主控按钮：全屏黑胶页固定深色态，迷你播放条支持跟随全局日夜主题。 */
export function Toggle({
  large = false,
  lightSurface = false,
}: {
  large?: boolean
  lightSurface?: boolean
}) {
  const { colors } = useTheme()
  const playing = useSession((s) => s.playing)
  const busy = useSession((s) => s.loading)
  const failed = useSession((s) => s.failed)
  const Glyph = failed ? Retry : playing ? Pause : Play
  const visualSize = large ? 74 : 42
  const hitSize = large ? 74 : 48
  const color = large ? c.dark : lightSurface ? colors.green : c.white
  const bg = large
    ? c.lime
    : lightSurface
      ? colors.soft
      : 'rgba(255,255,255,0.12)'

  const content = busy ? (
    <EditorialLoader
      size={large ? 24 : 18}
      color={color}
      trackColor={
        large
          ? 'rgba(24, 32, 42, 0.2)'
          : lightSurface
            ? 'rgba(172, 57, 23, 0.18)'
            : 'rgba(255, 255, 255, 0.22)'
      }
    />
  ) : (
    <Glyph color={color} size={large ? 28 : 18} active />
  )

  return (
    <SpringPressable
      label={
        busy ? w.loadingTrack : failed ? w.retry : playing ? w.pause : w.play
      }
      disabled={busy}
      haptic
      scaleTo={0.92}
      onPress={toggle}
      style={{
        width: hitSize,
        height: hitSize,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <View
        style={{
          width: visualSize,
          height: visualSize,
          borderRadius: visualSize / 2,
          backgroundColor: bg,
          alignItems: 'center',
          justifyContent: 'center',
          boxShadow: large ? '0 8px 24px rgba(255, 145, 86, 0.25)' : undefined,
        }}
      >
        {content}
      </View>
    </SpringPressable>
  )
}
