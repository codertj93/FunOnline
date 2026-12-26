/** 画报与伴读共享的播放入口。仅观察曲目和控制状态，播放进度更新不重绘封面或正文。 */
import { editionTracks } from '@/data/editions'
import { current, play, toggle, useSession } from '@/platform/player'
import { Pause, Play, Retry } from '@/ui/icons'
import { w } from '@/ui/words'

/** 仅观察曲目和控制状态，播放进度更新不应重绘封面或正文。 */
export function useSoundtrack(index: number, queue: string[] = editionTracks) {
  const active = useSession((state) =>
    state.dismissed ? undefined : current(state),
  )
  const playing = useSession((state) => state.playing)
  const loading = useSession((state) => state.loading)
  const failed = useSession((state) => state.failed)
  const retry = Boolean(active) && failed
  const caption = retry
    ? w.playbackFailed
    : loading
      ? w.loadingTrack
      : playing
        ? w.now
        : w.paused
  return {
    active,
    caption,
    showStatus: loading || retry,
    control: {
      icon: retry ? Retry : playing ? Pause : Play,
      label: loading
        ? w.loadingTrack
        : retry
          ? w.retry
          : playing
            ? w.pause
            : w.play,
      disabled: loading,
      onPress() {
        if (active) toggle()
        else play(queue, Math.max(0, Math.min(index, queue.length - 1)))
      },
    },
  }
}
