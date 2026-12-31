/**
 * 全局根级音频播放会话引擎（M1–M2 / E14 · 封装 expo-audio 与 Zustand 状态投影）
 *
 * 核心设计约束：
 * 1. 全局仅维护单一 AudioPlayer 实例，通过递增 generation 代次号彻底隔绝切歌或取消后的迟到异步回调；
 * 2. 端到端加载总预算（E14）：从 `start()` 入口立即计时（远端 12000ms、本地 8000ms），
 *    完整覆盖 `loadAudio()`、`resolveTrackSource()`、`setAudioModeAsync()`、`setIsAudioActiveAsync()` 与首帧缓冲；
 * 3. 内测样本无后台播放授权，AppState 离开前台即释放播放实例并落盘当前进度，重启仅恢复暂停态；
 * 4. 冷启恢复队列（E14）：部分远端曲目因换批或清足迹缺失时，优雅保留其余有效曲目并修正下标，仅全部缺失才回落空队列；
 * 5. 连续播放失败严格以单轮队列长度为熔断上限，区分网络流与单曲错误，杜绝全队列失效死循环。
 */
import { subscribeSourceRights } from '@/data/sourceRights'
import { recordFault } from '@/platform/diagnostics'
import {
  claimMediaFocus,
  currentMediaOwner,
  registerMediaOwner,
  releaseMediaFocus,
} from '@/platform/mediaCoordinator'
import { Asset } from 'expo-asset'
import { AppState, Platform } from 'react-native'
import type { AudioPlayer } from 'expo-audio'
import { create } from 'zustand'
import { scenario, subscribeScenario } from '@/data/scenarios'
import {
  allTracks,
  retainQueue,
  findTrack,
  isLocalTrack,
  updateLocalTrackDuration,
  type PlayableTrack,
} from '@/data/localTracks'
import { forgetRecent, recordListen, useRecents } from '@/data/visits'
import { value, persist } from '@/data/library'
import { advance, type Order } from '@/data/rules'

export type PlaybackErrorKind = 'network' | 'track' | null

/** 远端流媒体与本地音频的端到端启动总预算（毫秒，含准备期与首帧缓冲 · E14）。 */
export const REMOTE_START_TIMEOUT_MS = 12000
export const LOCAL_START_TIMEOUT_MS = 8000

type State = {
  ids: string[]
  order: Order
  mode: number
  position: number
  duration: number
  playing: boolean
  failed: boolean
  errorKind: PlaybackErrorKind
  loading: boolean
  dismissed: boolean
}
const blank = (index = 0): Order => ({ index, history: [], remaining: [] })

/**
 * 冷启恢复本机播放快照（E14）：
 * - 拒绝重复 ID 或损坏结构；
 * - 若部分远端曲目因换批/清足迹已不在目录中但队列仍有可用项，优雅过滤保留有效曲目并修正 `index`（保持暂停态）；
 * - 仅当队列全部曲目缺失时才回落空队列。
 */
function restore(): State {
  const empty: State = {
    ids: [],
    order: blank(),
    position: 0,
    duration: 0,
    mode: 0,
    playing: false,
    failed: false,
    errorKind: null,
    loading: false,
    dismissed: false,
  }
  try {
    const v = JSON.parse(value('session') ?? 'null')
    if (
      !v ||
      typeof v !== 'object' ||
      !Array.isArray(v.ids) ||
      v.ids.length === 0 ||
      !v.ids.every((id: unknown) => typeof id === 'string') ||
      new Set(v.ids).size !== v.ids.length ||
      !Number.isInteger(v.index) ||
      v.index < 0 ||
      v.index >= v.ids.length ||
      ![0, 1, 2].includes(v.mode) ||
      !Number.isFinite(v.position)
    ) {
      return empty
    }
    const available = new Set(allTracks().map((track) => track.id))
    const surviving = (v.ids as string[]).filter((id) => available.has(id))
    if (surviving.length === 0) return empty

    const activeId = v.ids[v.index] as string
    const keptIndex = surviving.indexOf(activeId)
    if (keptIndex >= 0) {
      return {
        ...empty,
        ids: surviving,
        order: blank(keptIndex),
        position: Math.max(0, v.position),
        mode: v.mode,
        dismissed: Boolean(v.dismissed),
      }
    }
    // 原在播曲目已失效：顺延到原位置之后的最近可用项（或末尾），重置进度为 0 并保持暂停态
    const priorSurviving = (v.ids as string[])
      .slice(0, v.index)
      .filter((id) => available.has(id)).length
    const fallbackIndex = Math.min(priorSurviving, surviving.length - 1)
    return {
      ...empty,
      ids: surviving,
      order: blank(fallbackIndex),
      position: 0,
      mode: v.mode,
      dismissed: Boolean(v.dismissed),
    }
  } catch {
    recordFault('audioSnapshot')
    return empty
  }
}

export const useSession = create<State>(() => restore())
const { getState: get, setState: set } = useSession
retainQueue(get().ids)
export function current(state: State): PlayableTrack | undefined {
  return findTrack(state.ids[state.order.index])
}
let foreground = AppState.currentState === 'active'
let deadline: ReturnType<typeof setTimeout> | undefined
let seekSequence = 0
let resumeSequence = 0
let engine: AudioPlayer | undefined,
  generation = 0,
  lastSaved = 0
function checkpoint() {
  const { ids, order, position, mode, dismissed } = get()
  retainQueue(ids)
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
  releaseMediaFocus('audio')
  set({ playing: false, loading: false })
  checkpoint()
}

export function mountPlayer() {
  // 响应视频播放引擎的媒体焦点抢占：无条件立即暂停音频并中止在途加载（覆盖 p.play() 后 0~250ms 窗口），绝不与视频双轨串音（L3）
  const unregisterMedia = registerMediaOwner('audio', () => {
    const state = get()
    let enginePlaying = false
    if (engine) {
      try {
        enginePlaying = Boolean(engine.playing)
      } catch {
        enginePlaying = false
      }
    }
    const wasActive = state.playing || state.loading || enginePlaying
    if (state.loading) {
      dispose()
    } else if (engine) {
      try {
        engine.pause()
      } catch {
        recordFault('audioSession')
      }
      try {
        if (Platform.OS !== 'android') engine.setActiveForLockScreen(false)
      } catch {
        recordFault('audioSession')
      }
    }
    if (wasActive) {
      set({ playing: false, loading: false })
      checkpoint()
    }
    return state.playing || enginePlaying
  })
  // 撤回后保留其他队列项，当前曲失效时只切换指针，不能自动起播下一首。
  const unsubscribeRights = subscribeSourceRights((source, disabled) => {
    if (!disabled || source !== 'audius') return
    const state = get()
    const ids = state.ids.filter(id => !id.startsWith('live_audius_'))
    if (ids.length === state.ids.length) return
    const index = ids.indexOf(state.ids[state.order.index])
    if (index < 0) {
      dispose()
      set({ ids, order: blank(0), position: 0, duration: 0, playing: false, loading: false,
        failed: false, errorKind: null, dismissed: state.dismissed || !ids.length })
    } else set({ ids, order: blank(index) })
    checkpoint()
  })
  const unsubscribe = subscribeScenario(() => {
    if (scenario() === 'audio') interrupt()
  })
  foreground = AppState.currentState === 'active'
  const sub = AppState.addEventListener('change', (state) => {
    foreground = state === 'active'
    if (!foreground) interrupt()
  })
  return () => {
    unregisterMedia()
    unsubscribeRights()
    unsubscribe()
    sub.remove()
    releaseMediaFocus('audio')
    set({ playing: false, loading: false })
    checkpoint()
    dispose()
  }
}
/**
 * 按需加载 expo-audio：
 * - 在 React Native / Metro 环境中优先使用同步 require，将模块打入主包但延迟到首次播放才初始化，
 *   避免 Metro lazy split bundle 在重启/离线/热更后触发「Requiring unknown module」导致全队列失效；
 * - 在 Node ESM 单元测试环境下回落到动态 import，继续满足冷启零加载断言（T07）。
 */
async function loadAudio(): Promise<typeof import('expo-audio')> {
  if (typeof require === 'function') {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('expo-audio') as typeof import('expo-audio')
  }
  return import('expo-audio')
}

/**
 * 解析内置、本地导入或实时远端曲目的播放源：
 * - 本地导入曲目直接返回其持久化磁盘 file:// URI；
 * - 实时远端曲目（Audius 开放流媒体）仅接受合法 HTTPS 直链；
 * - 内置打包音频优先解析为磁盘 file:// 地址，避免 iOS 开发包依赖 Metro HTTP 持续流播；
 * - Android 独立包原生资源（file:///android_res/ 或无 localUri）回落原始资源 ID。
 */
async function resolveTrackSource(
  track: PlayableTrack,
): Promise<number | { uri: string }> {
  if (isLocalTrack(track)) {
    return { uri: track.uri }
  }
  if (
    'streamUrl' in track &&
    typeof track.streamUrl === 'string' &&
    track.streamUrl.startsWith('https://')
  ) {
    return { uri: track.streamUrl }
  }
  const file = 'file' in track ? track.file : undefined
  if (typeof file !== 'number') {
    if (file) return file
    throw Error('MISSING_AUDIO_SOURCE')
  }
  try {
    const asset = await Asset.fromModule(file).downloadAsync()
    const uri = asset.localUri
    if (
      uri?.startsWith('file:///') &&
      !uri.startsWith('file:///android_res/')
    ) {
      return { uri }
    }
  } catch {
    recordFault('audioSession')
  }
  return file
}

/**
 * 启动当前曲目播放（E14）：
 * - 从入口即启动总超时预算定时器（远端 12000ms、本地 8000ms），覆盖准备期全部异步步骤；
 * - 只在本轮内累计失败次数，严格以队列长度为上限，手动换歌/重试/自然结束均开启新一轮；
 * - 任意切歌、取消或退后台都会递增 `generation`，确保旧代次绝不可起播或覆盖状态。
 */
async function start(position = 0, failedCount = 0) {
  const t = current(get())
  if (!t || scenario() === 'audio') return
  dispose()
  const token = generation
  const isRemote = 'streamUrl' in t
  const defaultErrorKind: PlaybackErrorKind = isRemote ? 'network' : 'track'
  const budgetMs = isRemote ? REMOTE_START_TIMEOUT_MS : LOCAL_START_TIMEOUT_MS

  const fail = (kind: PlaybackErrorKind = defaultErrorKind) => {
    if (token !== generation) return
    const { ids, order } = get()
    dispose()
    // 失效时按队列逐一排查，严格不超过一轮（failedCount + 1 < ids.length），避免单曲循环或随机模式重复命中坏曲。
    if (failedCount + 1 < ids.length && foreground) {
      set({ order: blank((order.index + 1) % ids.length) })
      void start(0, failedCount + 1)
      return
    }
    set({ failed: true, errorKind: kind, playing: false, loading: false })
  }

  set({
    position,
    duration: 0,
    playing: false,
    failed: false,
    errorKind: null,
    loading: foreground,
  })
  checkpoint()
  if (!foreground) return

  // 入口即刻抢占媒体焦点，第一时间暂停正在播放或正在解析中的视频，避免等待网络解析期间双轨并行
  claimMediaFocus('audio')

  // 入口即启动端到端总超时预算，覆盖 loadAudio / resolveTrackSource / setAudioModeAsync / setIsAudioActiveAsync 与首帧就绪
  deadline = setTimeout(() => {
    if (token === generation && get().loading) {
      recordFault('audioSession')
      fail(defaultErrorKind)
    }
  }, budgetMs)

  try {
    // 仅在用户触发播放时解析原生模块与本地资源。首次加载完成前可能已切歌、超时或离开前台。
    const [audio, source] = await Promise.all([
      loadAudio(),
      resolveTrackSource(t),
    ])
    if (token !== generation || !foreground) return
    claimMediaFocus('audio')
    await audio.setAudioModeAsync({
      playsInSilentMode: true,
      shouldPlayInBackground: false,
      interruptionMode: 'doNotMix',
    })
    if (token !== generation || !foreground) return
    // iOS 端显式激活音频会话，确保音频硬件异常立刻暴露且不受先前反激活状态影响。
    if (typeof audio.setIsAudioActiveAsync === 'function') {
      await audio.setIsAudioActiveAsync(true)
    }
    if (token !== generation || !foreground) return
    // iOS 启用 keepAudioSessionActive，避免切歌或短暂缓冲时触发 100ms 延迟反激活误停新曲目；
    // 退后台与关闭播放条通过 dispose()->release() 自动回收会话。
    const p = audio.createAudioPlayer(source, {
      updateInterval: 250,
      keepAudioSessionActive: Platform.OS === 'ios',
    })
    engine = p
    let started = false
    let heardAt: number | undefined
    const ready = async () => {
      if (started || token !== generation || !foreground) return
      started = true
      try {
        const length =
          Number.isFinite(p.duration) && p.duration > 0 ? p.duration : 0
        if (length) set({ duration: length })
        if (position && (!length || position < length)) await p.seekTo(position)
        else if (position) set({ position: 0 })
        if (token !== generation || !foreground || currentMediaOwner() === 'video') {
          try {
            p.pause()
          } catch {
            /* ignore */
          }
          clearTimeout(deadline)
          deadline = undefined
          set({ loading: false, playing: false })
          return
        }
        // Android 端需配置 enableBackgroundPlayback: true 才能启动锁屏前台服务，样本期仅在 iOS 启用前台锁屏元数据
        if (Platform.OS !== 'android') {
          p.setActiveForLockScreen(true, {
            title: t.title,
            artist: t.artist ?? 'FunOnline',
          })
        }
        clearTimeout(deadline)
        deadline = undefined
        p.play()
        set({ loading: false, errorKind: null })
      } catch {
        if (token !== generation) return
        recordFault('audioSession')
        fail(defaultErrorKind)
      }
    }
    p.addListener('playbackStatusUpdate', (status) => {
      if (token !== generation) return
      // 硬互斥兜底：若此时媒体焦点已归属视频，任何迟到的原生音频播放事件都必须立即压停，严禁音视频双轨同播
      if (status.playing && currentMediaOwner() === 'video') {
        try {
          p.pause()
        } catch {
          /* ignore */
        }
        set({ playing: false, loading: false })
        checkpoint()
        return
      }
      // 原生加载或播放失败时 isLoaded 通常为 false，必须优先于 !isLoaded 拦截以即时熔断。
      if (status.error || status.playbackState === 'failed') {
        recordFault('audioSession')
        fail(defaultErrorKind)
        return
      }
      if (status.didJustFinish) {
        step(1, true)
        return
      }
      if (!status.isLoaded) return
      if (!started) void ready()
      if (token !== generation || get().loading) return
      // 只有原生播出才计入最近收听，暂停、失败和只看封面都不写入。
      const before = get()
      // 每轮播放只写一次，清空后缓冲恢复或周期进度不得复活刚清掉的记录。
      if (heardAt !== resumeSequence && status.playing && !status.isBuffering) {
        heardAt = resumeSequence
        recordListen(t)
      }
      const paused = before.playing && !status.playing
      // 原生播放器切换缓冲区时可能短暂返回无效时间，保留最近有效进度。
      const duration =
        Number.isFinite(status.duration) && status.duration > 0
          ? status.duration
          : before.duration
      if (isLocalTrack(t) && duration > 0 && t.seconds <= 0) {
        updateLocalTrackDuration(t.id, duration)
      }
      const position =
        Number.isFinite(status.currentTime) && status.currentTime >= 0
          ? status.currentTime
          : before.position
      set({
        position: duration > 0 ? Math.min(position, duration) : position,
        duration,
        playing: status.playing,
      })
      if (paused || Date.now() - lastSaved >= 10000) checkpoint()
    })
    // 防御同步失败：若底层在注册监听前已进入失败态，立即熔断而非苦等超时。
    const initial = p.currentStatus
    if (initial?.error || initial?.playbackState === 'failed') {
      recordFault('audioSession')
      fail(defaultErrorKind)
      return
    }
    if (p.isLoaded) void ready()
  } catch {
    if (token !== generation) return
    recordFault('audioSession')
    fail(defaultErrorKind)
  }
}
/** 只返回实际播放过的曲目，按最近收听时间倒序排列。 */
export function useRecentSongs() {
  const songs = useRecents((state) => state.songs)
  const available = new Set(allTracks().map((track) => track.id))
  return songs.map((row) => row.id).filter((id) => available.has(id))
}

function validQueue(ids: string[], index: number) {
  const available = new Set(allTracks().map((track) => track.id))
  return (
    Number.isInteger(index) &&
    index >= 0 &&
    index < ids.length &&
    ids.length <= available.size &&
    new Set(ids).size === ids.length &&
    ids.every((id) => available.has(id))
  )
}

/** 移除已被删除的本地曲目，防止队列或最近收听残留失效项。 */
export function purgeTrackFromSession(id: string) {
  const state = get()
  forgetRecent('track', id)
  if (!state.ids.includes(id)) return
  const activeId = state.ids[state.order.index]
  const nextIds = state.ids.filter((item) => item !== id)
  if (!nextIds.length) {
    dispose()
    set({
      ids: [],
      order: blank(0),
      position: 0,
      duration: 0,
      playing: false,
      loading: false,
      failed: false,
      errorKind: null,
      dismissed: true,
    })
    checkpoint()
    return
  }
  if (activeId === id) {
    dispose()
    set({
      ids: nextIds,
      order: blank(Math.min(state.order.index, nextIds.length - 1)),
      position: 0,
      duration: 0,
      playing: false,
      loading: false,
      failed: false,
      errorKind: null,
    })
    checkpoint()
    return
  }
  const nextIndex = Math.max(0, nextIds.indexOf(activeId))
  set({ ids: nextIds, order: blank(nextIndex) })
  checkpoint()
}

/** 看封面或阅读伴听页时预备曲目，不接管已有播放会话，也不加载音频。 */
export function prepare(ids: string[], index: number) {
  const state = get()
  if ((state.ids.length && !state.dismissed) || !validQueue(ids, index)) return
  const same = current(state)?.id === ids[index]
  set({
    ids: ids.slice(),
    order: blank(index),
    dismissed: false,
    position: same ? state.position : 0,
    duration: same ? state.duration : 0,
    failed: false,
    errorKind: null,
    playing: false,
    loading: false,
  })
  checkpoint()
}

/**
 * 仅列表循环提供确定的下一首。调整快照时保持音频实例和当前曲目，撤回不能越过新队列、换歌或切换模式。
 * @param id 当前队列中期望优先播放的有效曲目。
 * @returns 撤销成功返回真的函数，无法调整时返回空值。
 */
export function prioritize(id: string): (() => boolean) | undefined {
  const { ids, order, mode } = get()
  const active = ids[order.index]
  if (
    mode !== 0 ||
    !active ||
    !ids.includes(id) ||
    id === active ||
    ids[(order.index + 1) % ids.length] === id
  )
    return
  const updated = ids.filter((value) => value !== id)
  const cursor = blank(updated.indexOf(active))
  updated.splice(cursor.index + 1, 0, id)
  set({ ids: updated, order: cursor })
  checkpoint()
  return () => {
    const now = get()
    if (now.ids !== updated || now.order !== cursor) return false
    set({ ids, order })
    checkpoint()
    return true
  }
}

/** 在验证通过后切换队列；重复点按同一列表的当前曲目时保留进度。 */
export function play(ids: string[], index: number) {
  if (scenario() === 'audio' || !validQueue(ids, index)) return
  const old = get()
  // 从收藏、推荐或最近播放重选同一首时只替换顺序，避免重建引擎丢失进度。
  if (old.ids[old.order.index] === ids[index]) {
    const sameQueue =
      ids.length === old.ids.length && ids.every((id, i) => id === old.ids[i])
    if (!sameQueue || old.dismissed) {
      set(
        sameQueue
          ? { dismissed: false }
          : {
              ids: ids.slice(),
              order: blank(index),
              dismissed: false,
            },
      )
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
    try {
      engine.pause()
    } catch {
      recordFault('audioSession')
    }
    releaseMediaFocus('audio')
    // iOS 原生 pause() 不会主动派发一次状态事件，立即同步暂停态避免按钮滞留或再次点按误判。
    set({ playing: false })
    checkpoint()
    return
  }
  const currentStatus = engine.currentStatus
  if (
    !engine.isLoaded ||
    currentStatus?.error ||
    currentStatus?.playbackState === 'failed'
  ) {
    void start(state.position)
    return
  }
  try {
    claimMediaFocus('audio')
    resumeSequence++
    engine.play()
  } catch {
    recordFault('audioSession')
    void start(state.position)
  }
}
/** 主动关闭首页迷你播放条：立即停止播放并释放音频实例，同时持久化隐藏态直至用户再次播放。 */
export function dismiss() {
  dispose()
  releaseMediaFocus('audio')
  set({ playing: false, loading: false, errorKind: null, dismissed: true })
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
        set({ playing: false, failed: true, errorKind: 'track' })
      }
    })
}
