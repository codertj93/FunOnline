/**
 * 全局音视频媒体焦点仲裁器（L3 · src/platform/mediaCoordinator.ts）
 *
 * 职责边界：
 * 1. 解耦全局音频播放会话（src/platform/player.ts）与视频播放引擎（src/platform/videoEngine.ts），
 *    避免循环依赖的同时确保双端音视频绝不双轨串音；
 * 2. 当视频开始播放时立即暂停音乐并落盘进度，并返回是否确实中断了正在播放的音频供前端温和提示；
 *    当音乐开始播放时立即暂停视频并保存续播点；
 * 3. 视频暂停或退出后不自动恢复音乐播放，把是否继续听歌的决定权留给用户。
 */

export type MediaOwner = 'audio' | 'video'

type PauseHandler = () => boolean | void

const handlers: Partial<Record<MediaOwner, PauseHandler>> = {}
let activeOwner: MediaOwner | null = null

/** 注册音频或视频引擎的让权暂停回调，返回注销函数。 */
export function registerMediaOwner(
  owner: MediaOwner,
  pause: PauseHandler,
): () => void {
  handlers[owner] = pause
  return () => {
    if (handlers[owner] === pause) delete handlers[owner]
    if (activeOwner === owner) activeOwner = null
  }
}

/**
 * 声明当前媒体焦点归属：自动暂停另一侧正在运行的媒体引擎。
 * 返回 true 表示另一侧确实处于播放态并被本次抢焦暂停（便于界面给出温和提示）。
 */
export function claimMediaFocus(owner: MediaOwner): boolean {
  activeOwner = owner
  const other: MediaOwner = owner === 'audio' ? 'video' : 'audio'
  try {
    return handlers[other]?.() === true
  } catch {
    /* 另一侧释放或暂停异常不应阻塞当前媒体起播 */
    return false
  }
}

/** 释放当前媒体焦点标记（暂停/卸载时调用，不自动唤醒另一侧）。 */
export function releaseMediaFocus(owner: MediaOwner): void {
  if (activeOwner === owner) activeOwner = null
}

/** 查询当前持有媒体焦点的引擎类型（供测试断言）。 */
export function currentMediaOwner(): MediaOwner | null {
  return activeOwner
}
