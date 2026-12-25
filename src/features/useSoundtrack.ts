/** 画报与伴读共享的播放入口。只有用户主动重试才解除模拟中断。 */
import { editionTracks } from '@/data/editions'
import { selectScenario } from '@/data/scenarios'
import { current, play, toggle, useSession } from '@/platform/player'
import { Pause, Play, Retry } from '@/ui/icons'
import { w } from '@/ui/words'
import { useScenario } from './Scenarios'

/** 仅观察曲目和控制状态，播放进度更新不应重绘封面或正文。 */
export function useSoundtrack(index: number) {
  const active = useSession((state) =>
    state.dismissed ? undefined : current(state),
  )
  const playing = useSession((state) => state.playing)
  const loading = useSession((state) => state.loading)
  const failed = useSession((state) => state.failed)
  const interrupted = useScenario() === 'audio'
  const retry = interrupted || (Boolean(active) && failed)
  const caption = interrupted
    ? w.retryInterrupted
    : retry
      ? w.playbackFailed
      : loading
        ? w.loadingTrack
        : playing
          ? w.now
          : w.paused
  return {
    active,
    caption,
    interrupted,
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
        if (interrupted) selectScenario('normal')
        if (active) toggle()
        else play(editionTracks, index)
      },
    },
  }
}
