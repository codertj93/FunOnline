/**
 * 全局根级音频播放会话引擎（M1–M2 · 封装 expo-audio 与 Zustand 状态投影）
 *
 * 核心设计约束：
 * 1. 全局仅维护单一 AudioPlayer 实例，通过递增 generation 代次号彻底隔绝切歌后的迟到异步回调；
 * 2. 内测样本无后台播放授权，AppState 离开前台即释放播放实例并落盘当前进度，重启仅恢复暂停态；
 * 3. Android 端当 enableBackgroundPlayback=false 时不激活系统锁屏媒体服务，避免无后台服务声明报错；
 * 4. 连续播放失败达到队列长度后自动熔断，杜绝全队列失效死循环。
 */
import { recordFault } from '@/platform/diagnostics'
import { AppState, Platform } from 'react-native'
import type { AudioPlayer } from 'expo-audio'
import { create } from 'zustand'
import { scenario, subscribeScenario } from '@/data/scenarios'
import { tracks } from '@/data/catalog'
import { value, persist } from '@/data/library'
import { advance, type Order } from '@/data/rules'

type State = {
  ids: string[]
  order: Order
  mode: number
  position: number
  duration: number
  playing: boolean
  failed: boolean
  loading: boolean
  dismissed: boolean
}
const blank = (index = 0): Order => ({ index, history: [], remaining: [] })
function restore(): State {
  const empty = {
    ids: [],
    order: blank(),
    position: 0,
    duration: 0,
    mode: 0,
    playing: false,
    failed: false,
    loading: false,
    dismissed: false,
  }
  try {
    const v = JSON.parse(value('session') ?? 'null')
    if (
      v &&
      Array.isArray(v.ids) &&
      v.ids.length <= tracks.length &&
      new Set(v.ids).size === v.ids.length &&
      v.ids.every((id: unknown) => tracks.some((t) => t.id === id)) &&
      Number.isInteger(v.index) &&
      v.ids[v.index] &&
      [0, 1, 2].includes(v.mode) &&
      Number.isFinite(v.position)
    ) {
      return {
        ...empty,
        ids: v.ids,
        order: blank(v.index),
        position: Math.max(0, v.position),
        mode: v.mode,
        dismissed: Boolean(v.dismissed),
      }
    }
  } catch {
    return empty
  }
  return empty
}
export const useSession = create<State>(() => restore())
const { getState: get, setState: set } = useSession
export function current(state: State) {
  return tracks.find((t) => t.id === state.ids[state.order.index])
}
let foreground = AppState.currentState === 'active'
let deadline: ReturnType<typeof setTimeout> | undefined
let seekSequence = 0
let engine: AudioPlayer | undefined,
  generation = 0,
  lastSaved = 0
function checkpoint() {
  const { ids, order, position, mode, dismissed } = get()
  lastSaved = Date.now()
  try {
    persist(
      'session',
      JSON.stringify({ ids, index: order.index, position, mode, dismissed }),
    )
  } catch {
    recordFault('audioSnapshot')
  }
}
function dispose() {
  generation++
  seekSequence++
  clearTimeout(deadline)
  deadline = undefined
  const previous = engine
  engine = undefined
  if (previous) {
    // 系统中断后暂停可能失败，仍需注销锁屏控制并释放实例。
    try {
      previous.pause()
    } catch {
      recordFault('audioSession')
    }
    try {
      if (Platform.OS !== 'android') previous.setActiveForLockScreen(false)
    } catch {
      recordFault('audioSession')
    }
    try {
      previous.release()
    } catch {
      recordFault('audioRelease')
    }
  }
}
/** 中断与退后台都先使旧代次失效。回前台或退出演练时，必须由用户重新播放。 */
function interrupt() {
  dispose()
  set({ playing: false, loading: false })
  checkpoint()
}

export function mountPlayer() {
  const unsubscribe = subscribeScenario(() => {
    if (scenario() === 'audio') interrupt()
  })
  foreground = AppState.currentState === 'active'
  const sub = AppState.addEventListener('change', (state) => {
    foreground = state === 'active'
    if (!foreground) interrupt()
  })
  return () => {
    unsubscribe()
    sub.remove()
    set({ playing: false, loading: false })
    checkpoint()
    dispose()
  }
}
/** 只在本轮内累计加载失败次数，手动换歌、重试及自然结束均开启新一轮。 */
async function start(position = 0, failedCount = 0) {
  const t = current(get())
  if (!t || scenario() === 'audio') return
  dispose()
  const token = generation
  const fail = () => {
    if (token !== generation) return
    const { ids, order } = get()
    dispose()
    // 失效时按队列逐一排查，避免单曲循环或随机模式重复命中坏曲。
    if (failedCount + 1 < ids.length && foreground) {
      set({ order: blank((order.index + 1) % ids.length) })
      void start(0, failedCount + 1)
      return
    }
    set({ failed: true, playing: false, loading: false })
  }
  set({
    position,
    duration: 0,
    playing: false,
    failed: false,
    loading: foreground,
  })
  checkpoint()
  if (!foreground) return
  try {
    // 仅在用户触发播放时解析原生模块。首次加载完成前可能已切歌或离开前台。
    const { createAudioPlayer, setAudioModeAsync } = await import('expo-audio')
    if (token !== generation || !foreground) return
    await setAudioModeAsync({
      playsInSilentMode: true,
      shouldPlayInBackground: false,
      interruptionMode: 'doNotMix',
    })
    if (token !== generation) return
    const p = createAudioPlayer(t.file, { updateInterval: 250 })
    engine = p
    let started = false
    const ready = async () => {
      if (started || token !== generation) return
      started = true
      try {
        const length =
          Number.isFinite(p.duration) && p.duration > 0 ? p.duration : 0
        if (length) set({ duration: length })
        if (position && (!length || position < length)) await p.seekTo(position)
        else if (position) set({ position: 0 })
        if (token !== generation) return
        // Android 端需配置 enableBackgroundPlayback: true 才能启动锁屏前台服务，样本期仅在 iOS 启用前台锁屏元数据
        if (Platform.OS !== 'android') {
          p.setActiveForLockScreen(true, {
            title: t.title,
            artist: 'FunOnline',
          })
        }
        clearTimeout(deadline)
        p.play()
        set({ loading: false })
      } catch {
        fail()
      }
    }
    p.addListener('playbackStatusUpdate', (status) => {
      if (token !== generation) return
      if (status.didJustFinish) {
        step(1, true)
        return
      }
      if (!status.isLoaded) return
      if (!started) void ready()
      if (token !== generation || get().loading) return
      const paused = get().playing && !status.playing
      set({
        position: status.currentTime,
        duration:
          Number.isFinite(status.duration) && status.duration > 0
            ? status.duration
            : get().duration,
        playing: status.playing,
      })
      if (paused || Date.now() - lastSaved >= 10000) checkpoint()
    })
    deadline = setTimeout(() => {
      if (token === generation && get().loading) fail()
    }, 8000)
    if (p.isLoaded) void ready()
  } catch {
    fail()
  }
}
export function play(ids: string[], index: number) {
  if (
    scenario() === 'audio' ||
    ids.length > tracks.length ||
    new Set(ids).size !== ids.length ||
    !ids[index] ||
    !ids.every((id) => tracks.some((t) => t.id === id))
  )
    return
  const old = get()
  if (ids.join(',') === old.ids.join(',') && old.order.index === index) {
    if (old.dismissed) {
      set({ dismissed: false })
      checkpoint()
    }
    if (!old.playing && !old.loading) toggle()
    return
  }
  checkpoint()
  set({ ids: ids.slice(), order: blank(index), dismissed: false })
  void start()
}
export function step(direction: 1 | -1, ended = false) {
  const { ids, order, mode } = get()
  if (!ids.length || scenario() === 'audio') return
  checkpoint()
  set({
    order: advance(order, ids.length, mode, direction, ended),
    dismissed: false,
  })
  void start()
}
export function toggle() {
  const state = get()
  if (state.loading || !foreground) return
  if (state.dismissed) {
    set({ dismissed: false })
    checkpoint()
  }
  if (!engine || state.failed) {
    void start(state.position)
    return
  }
  if (state.playing) {
    engine.pause()
    checkpoint()
  } else engine.play()
}
/** 主动关闭首页迷你播放条：立即停止播放并释放音频实例，同时持久化隐藏态直至用户再次播放。 */
export function dismiss() {
  dispose()
  set({ playing: false, loading: false, dismissed: true })
  checkpoint()
}
export function chooseMode(mode: number) {
  if (![0, 1, 2].includes(mode)) return
  set({ mode, order: blank(get().order.index) })
  checkpoint()
}
export function seek(position: number) {
  if (!Number.isFinite(position) || get().loading) return
  const duration = get().duration
  position = Math.max(0, duration > 0 ? Math.min(duration, position) : position)
  if (!engine) {
    set({ position })
    checkpoint()
    return
  }
  const token = generation
  const sequence = ++seekSequence
  void engine
    .seekTo(position)
    .then(() => {
      if (token !== generation || sequence !== seekSequence) return
      set({ position })
      checkpoint()
    })
    .catch(() => {
      if (token === generation && sequence === seekSequence) {
        dispose()
        set({ playing: false, failed: true })
      }
    })
}
