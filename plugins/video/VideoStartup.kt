/** 放映首档与首帧观测只在播放器所属主线程运行，切换媒体时重置临时限制。 */
package expo.modules.video.player

import android.os.SystemClock
import android.util.Log
import androidx.annotation.OptIn
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.ExoPlayer

/** 仅 HLS 临时限码率；保留手选单轨与用户分辨率约束，稳态交回 Media3 自适应选档。 */
@OptIn(UnstableApi::class)
internal class VideoStartup(private val debug: Boolean) {
  private var started = 0L
  private var firstFrame = false
  private var limited = false
  private var stalledAt = 0L

  fun prepare(player: ExoPlayer, hls: Boolean) {
    started = SystemClock.elapsedRealtime()
    firstFrame = false
    stalledAt = 0L
    limit(player, hls)
  }

  private fun limit(player: ExoPlayer, enabled: Boolean) {
    if (limited == enabled) return
    limited = enabled
    player.trackSelectionParameters = player.trackSelectionParameters.buildUpon()
      .setMaxVideoBitrate(if (enabled) 1_000_000 else Int.MAX_VALUE)
      .build()
  }

  fun rendered(player: ExoPlayer) {
    if (firstFrame) return
    firstFrame = true
    if (debug) Log.d("FunVideo", "prepareToFrameMs=${SystemClock.elapsedRealtime() - started} bitrate=${player.videoFormat?.bitrate}")
  }

  fun sample(player: ExoPlayer) {
    if (!firstFrame) return
    val now = SystemClock.elapsedRealtime()
    if (player.playbackState == Player.STATE_BUFFERING && player.playWhenReady) {
      if (stalledAt == 0L) stalledAt = now
    } else if (stalledAt != 0L) {
      if (debug && now - stalledAt >= 500L) Log.d("FunVideo", "bufferWaitMs=${now - stalledAt}")
      stalledAt = 0L
    }
    // 时间阈值只用于解除硬约束，实际升档仍由带宽估算和缓冲余量决定。
    if (limited && player.isPlaying && player.totalBufferedDuration >= 5_000L) limit(player, false)
  }
}
