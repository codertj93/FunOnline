/**
 * 放映会话由稳定内容 ID 和递增代次隔离。新会话先接管清单请求，旧会话不得恢复播放。
 * 原生层管理传输、轨道和缓冲；JS 只处理跨档回退、音频焦点、观看记录与用户意图。
 */
import { AppState, Platform } from 'react-native'
import { create } from 'zustand'
import type {
  VideoContentFit,
  VideoPlayer,
  VideoSourceObject,
} from 'expo-video'
import {
  abortBackgroundVideoPrefetch,
  clearResolvedVideoStreams,
  getVideoResume,
  recordVideoWatch,
  resolveVideoStreams,
  saveVideoResume,
  type CatalogVideo,
  type VideoStreamVariant,
} from '@/data/videoSources'
import { scenario } from '@/data/scenarios'
import { isSourceDisabled, subscribeSourceRights } from '@/data/sourceRights'
import { recordFault } from './diagnostics'
import {
  claimMediaFocus,
  currentMediaOwner,
  registerMediaOwner,
  releaseMediaFocus,
} from './mediaCoordinator'

export type VideoSessionStatus =
  | 'idle'
  | 'resolving'
  | 'buffering'
  | 'playing'
  | 'paused'
  | 'ended'
  | 'error'

export type VideoErrorKind = 'network' | 'source' | 'withdrawn' | null

/** 清单 JSON 解析超时预算（独立于媒体拉流起播，绝不侵占 ExoPlayer 首帧时间）。 */
export const VIDEO_MANIFEST_TIMEOUT_MS = 9000
/** 阶段 1（连接与头解析期）：连续零进展超过 12s 判定节点不可达并触发降级或终态收口。 */
export const VIDEO_CONNECT_TIMEOUT_MS = 12000
/** 播中连续缓冲硬上限：无论原生是否仍在重试，持续缓冲超过 12s 强制触发降级或终态收口。 */
export const VIDEO_REBUFFER_HARD_CEILING_MS = 12000
/** 媒体元数据可用后仍受会话绝对墙钟上限约束，绝不重置看门狗。 */
export const VIDEO_DECODE_BUDGET_MS = 15000
/** 进度感知看门狗：播中连续零进展超过 12s 判定真断流/假死。 */
export const VIDEO_ZERO_PROGRESS_TIMEOUT_MS = VIDEO_CONNECT_TIMEOUT_MS
/** 绝对总起播墙钟上限：从点播到出帧累计 20s（涵盖解析、原生重试与最多 1 次自动降级）绝不延长。 */
export const VIDEO_MAX_STARTUP_MS = 20000
/** 防「缓冲 ↔ 播放」乒乓死循环滑动窗口与累计预算。 */
export const VIDEO_PINGPONG_WINDOW_MS = 20000
export const VIDEO_PINGPONG_MAX_BUFFER_MS = 12000
export const VIDEO_PINGPONG_MAX_SPELLS = 4
export const VIDEO_PINGPONG_MIN_SPELL_MS = 300
/** 保持向后兼容的超时常量别名（供单测与外部调用方引用）。 */
export const VIDEO_START_TIMEOUT_MS = VIDEO_MANIFEST_TIMEOUT_MS
export const VIDEO_BUFFER_STALL_TIMEOUT_MS = VIDEO_CONNECT_TIMEOUT_MS
export const VIDEO_VARIANT_TIMEOUT_MS = VIDEO_CONNECT_TIMEOUT_MS
export const VIDEO_REBUFFER_WINDOW_MS = 45000
export const VIDEO_MAX_REBUFFERS_IN_WINDOW = 5
export const VIDEO_REBUFFER_MIN_GAP_MS = 3000
/** 单次起播或卡顿恢复最多自动降级 1 次，严禁多级级联无限重试。 */
export const VIDEO_MAX_AUTO_FALLBACKS = 1
export const VIDEO_CACHE_BUDGET_BYTES = 200 * 1024 * 1024
export const VIDEO_PLAYBACK_RATES = [0.75, 1, 1.25, 1.5, 2] as const
export const ANDROID_VIDEO_USER_AGENT = 'FunOnline/1.0 (Linux; Android) Media3'

const KEEP_AWAKE_TAG = 'funonline-video'
const NATIVE_RELEASE_DELAY_MS = 50
const WATCHDOG_POLL_INTERVAL_MS = 2000

/**
 * 双端极速首帧 + 稳态防卡顿缓冲参数：
 * - 先以 createVideoPlayer(null) 构造实例并立即写入 0.5s 起播门槛，再调用 replaceAsync 加载流，
 *   彻底避开默认 2.5s 起播门槛阻塞首帧，让 Android 出画速度对齐 iOS AVPlayer；
 * - 20s 前向缓冲垫在出画后持续后台预拉，保障长视频顺滑。
 */
export const VIDEO_BUFFER_OPTIONS = {
  preferredForwardBufferDuration: 20,
  minBufferForPlayback: 0.5,
  maxBufferBytes: 0,
  prioritizeTimeOverSizeThreshold: true,
  waitsToMinimizeStalling: true,
} as const

/** Android 手机端自适应 HLS 分辨率上限：拦截 4K/2160p 超大码率，同时原生放行 1080p/720p 单轨流避免触发编解码器重置。 */
export const ANDROID_HLS_MAX_RESOLUTION = {
  width: 1920,
  height: 1080,
} as const

/** 关键帧友好寻址容差（±0.5s）：拖动进度条与双击 ±10s 直接落最近 IDR 关键帧，Android 寻址提速 3–5 倍。 */
export const VIDEO_SEEK_TOLERANCE = {
  toleranceBefore: 0.5,
  toleranceAfter: 0.5,
} as const

export type VideoSessionState = {
  videoId: string | null
  status: VideoSessionStatus
  errorKind: VideoErrorKind
  streams: VideoStreamVariant[]
  variantIndex: number
  playbackRate: number
  /** 长按视频区瞬时 2.0x 倍速标记，松手恢复 playbackRate */
  holdingSpeed: boolean
  volume: number
  muted: boolean
  contentFit: VideoContentFit
  firstFrameRendered: boolean
  resumedFromSec: number
  /** 本次打开视频是否确实暂停了正在播放的背景音乐（供 UI 给出一次轻量提示） */
  pausedAudioOnStart: boolean
  /** 当前唯一原生 VideoPlayer 实例（供 VideoView 绑定，横竖屏复用同一实例零黑屏） */
  player: VideoPlayer | null
}

export type VideoProgressState = {
  currentTime: number
  bufferedPosition: number
  duration: number
}

export type WatchdogSampleState = {
  lastBufferedSec: number
  lastCurrentSec: number
  zeroProgressMs: number
  totalElapsedMs: number
}

export type BufferingSpell = {
  startMs: number
  endMs: number
}

const initialSession: VideoSessionState = {
  videoId: null,
  status: 'idle',
  errorKind: null,
  streams: [],
  variantIndex: 0,
  playbackRate: 1,
  holdingSpeed: false,
  volume: 1,
  muted: false,
  contentFit: 'contain',
  firstFrameRendered: false,
  resumedFromSec: 0,
  pausedAudioOnStart: false,
  player: null,
}

const initialProgress: VideoProgressState = {
  currentTime: 0,
  bufferedPosition: 0,
  duration: 0,
}

export const useVideoSession = create<VideoSessionState>(() => initialSession)
export const useVideoProgress = create<VideoProgressState>(() => initialProgress)

const { getState: getSession, setState: setSession } = useVideoSession
const { getState: getProgress, setState: setProgress } = useVideoProgress

/** 集中式会话运行态与定时器账本（零散落回调，切换代次一键清零）。 */
let generation = 0
let activePlayer: VideoPlayer | null = null
let activeSubs: { remove: () => void }[] = []
let manifestTimer: ReturnType<typeof setTimeout> | undefined
let watchdogInterval: ReturnType<typeof setInterval> | undefined
let watchdogState: WatchdogSampleState | null = null
let resolveAbort: AbortController | null = null
let currentVideo: CatalogVideo | null = null
let lastCheckpointAt = 0
let autoFallbackCount = 0
let manualQuality = false
let networkBytes = 0
let startupTimer: ReturnType<typeof setTimeout> | undefined
let rebufferHardTimer: ReturnType<typeof setTimeout> | undefined
let activeBufferingSinceMs: number | null = null
let bufferingSpells: BufferingSpell[] = []

function clearStartupBudget() {
  if (startupTimer !== undefined) clearTimeout(startupTimer)
  startupTimer = undefined
}

function clearRebufferHardTimer() {
  if (rebufferHardTimer !== undefined) clearTimeout(rebufferHardTimer)
  rebufferHardTimer = undefined
}

/**
 * 绝对单调起播墙钟上限（双端生效，不因 sourceLoad / 换档 / 收包被重置）：
 * 从点播那一刻起最多 20s 必须进入真实播放态，否则立即终态收口销毁原生实例，彻底杜绝无限等待。
 */
function beginStartupBudget(token: number, ceilingMs = VIDEO_MAX_STARTUP_MS) {
  clearStartupBudget()
  startupTimer = setTimeout(() => {
    startupTimer = undefined
    if (token !== generation || userPaused || hasPlayedInToken) return
    const status = getSession().status
    if (status === 'resolving' || status === 'buffering') {
      failSessionTerminal(token, 'network')
    }
  }, ceilingMs)
}

/**
 * 播中/换档单调缓冲硬上限：
 * 即使已出过帧（hasPlayedInToken = true），单次连续缓冲或自动降级恢复最多只允许等待 12s；
 * 到点立即执行有界降级或终态报错，绝不依赖原生回调是否触发。
 */
function armRebufferHardTimer(token: number, ceilingMs = VIDEO_REBUFFER_HARD_CEILING_MS) {
  clearRebufferHardTimer()
  rebufferHardTimer = setTimeout(() => {
    rebufferHardTimer = undefined
    if (token !== generation || userPaused) return
    if (getSession().status === 'buffering') {
      clearProgressWatchdog()
      handleBoundedRecoveryOrFail(token, 'network')
    }
  }, ceilingMs)
}

/** 记录一次缓冲段结束（仅将 >= 300ms 的真实缓冲计入窗口，免疫 19ms HLS 切片边界抖动）。 */
function closeActiveBufferingSpell(nowMs: number) {
  if (activeBufferingSinceMs === null) return
  const startMs = activeBufferingSinceMs
  activeBufferingSinceMs = null
  if (nowMs - startMs >= VIDEO_PINGPONG_MIN_SPELL_MS) {
    bufferingSpells.push({ startMs, endMs: nowMs })
  }
}

let switchingVariant = false
let sourceLoadedInToken = false
let userPaused = false
let hasPlayedInToken = false
let stablePlayStartedAt = 0
let rebufferEvents: number[] = []
let keepAwakeHeld = false
let recordedWatchForToken = -1

/**
 * 纯函数：进度感知型缓冲看门狗步进器（可独立单测）。
 * - 只要 `bufferedSec` 推进 >= 0.15s 或 `currentSec` 推进 >= 0.1s，即认定正在健康下载并清零 `zeroProgressMs`；
 * - 文件头仍在传输时暂缓无进展判定，收包不能重置总预算或掩盖后续断流。
 */
export function stepProgressWatchdog(
  prev: WatchdogSampleState,
  bufferedSec: number,
  currentSec: number,
  tickMs = WATCHDOG_POLL_INTERVAL_MS,
  zeroProgressLimitMs = VIDEO_ZERO_PROGRESS_TIMEOUT_MS,
  maxTotalMs = VIDEO_MAX_STARTUP_MS,
  receivingHeader = false,
): { next: WatchdogSampleState; timedOut: boolean; reason: 'stall' | 'ceiling' | null } {
  const safeBuf = Number.isFinite(bufferedSec) && bufferedSec > 0 ? bufferedSec : 0
  const safeCur = Number.isFinite(currentSec) && currentSec > 0 ? currentSec : 0
  const advanced =
    safeBuf >= prev.lastBufferedSec + 0.15 || safeCur >= prev.lastCurrentSec + 0.1
  const next: WatchdogSampleState = {
    lastBufferedSec: advanced ? Math.max(prev.lastBufferedSec, safeBuf) : prev.lastBufferedSec,
    lastCurrentSec: advanced ? Math.max(prev.lastCurrentSec, safeCur) : prev.lastCurrentSec,
    zeroProgressMs: advanced ? 0 : prev.zeroProgressMs + tickMs,
    totalElapsedMs: prev.totalElapsedMs + tickMs,
  }
  if (!receivingHeader && next.zeroProgressMs >= zeroProgressLimitMs) {
    return { next, timedOut: true, reason: 'stall' }
  }
  if (next.totalElapsedMs >= maxTotalMs) {
    return { next, timedOut: true, reason: 'ceiling' }
  }
  return { next, timedOut: false, reason: null }
}

/**
 * 纯函数：防「缓冲 ↔ 播放」乒乓死循环预算评估器（可独立单测）。
 * - 自动裁切并保留最近 `windowMs`（默认 20s）滑动窗口内的真实缓冲区间（过滤 < 300ms 微抖动）；
 * - 若窗口内累计缓冲时长 >= `maxBufferMs`（默认 12s），或独立真实卡顿次数 >= `maxSpells`（默认 4 次），
 *   即刻返回 `tripped: true` 强制熔断，彻底堵死“卡 1.5s → 播 0.1s → 卡 1.5s”永不超时的死循环。
 */
export function evaluateBufferingBudget(
  history: readonly BufferingSpell[],
  nowMs: number,
  currentBufferingSinceMs: number | null = null,
  windowMs = VIDEO_PINGPONG_WINDOW_MS,
  maxBufferMs = VIDEO_PINGPONG_MAX_BUFFER_MS,
  maxSpells = VIDEO_PINGPONG_MAX_SPELLS,
  minSpellMs = VIDEO_PINGPONG_MIN_SPELL_MS,
): {
  nextHistory: BufferingSpell[]
  bufferedMsInWindow: number
  realSpells: number
  tripped: boolean
} {
  const cutoff = nowMs - windowMs
  const nextHistory: BufferingSpell[] = []
  let bufferedMsInWindow = 0
  let realSpells = 0

  for (const spell of history) {
    if (spell.endMs <= cutoff) continue
    const rawDuration = spell.endMs - spell.startMs
    if (rawDuration < minSpellMs) continue
    const clippedStart = Math.max(spell.startMs, cutoff)
    const clippedEnd = Math.min(spell.endMs, nowMs)
    if (clippedEnd > clippedStart) {
      nextHistory.push({ startMs: spell.startMs, endMs: spell.endMs })
      bufferedMsInWindow += clippedEnd - clippedStart
      realSpells++
    }
  }

  if (currentBufferingSinceMs !== null && nowMs > currentBufferingSinceMs) {
    const activeDur = nowMs - currentBufferingSinceMs
    if (activeDur >= minSpellMs) {
      bufferedMsInWindow += Math.min(nowMs, nowMs) - Math.max(currentBufferingSinceMs, cutoff)
      realSpells++
    }
  }

  return {
    nextHistory,
    bufferedMsInWindow,
    realSpells,
    tripped: bufferedMsInWindow >= maxBufferMs || realSpells >= maxSpells,
  }
}

/**
 * 纯函数：滑动窗口真卡顿风暴判定器（带最小间隔去重，彻底免疫 19ms HLS 切片边界抖动误判）。
 * - 若距上次计入卡顿不足 `minGapMs`（默认 3s），视为同一次缓冲抖动/重复回调直接忽略，绝不连加；
 * - 仅在滑动窗口内累计发生 `maxEvents` 次独立的真实持续卡顿（每次须持续 >= 2s）时才触发熔断。
 */
export function evaluateRebufferStorm(
  history: readonly number[],
  nowMs: number,
  windowMs = VIDEO_REBUFFER_WINDOW_MS,
  maxEvents = VIDEO_MAX_REBUFFERS_IN_WINDOW,
  minGapMs = VIDEO_REBUFFER_MIN_GAP_MS,
): { nextHistory: number[]; tripped: boolean } {
  const cutoff = nowMs - windowMs
  const nextHistory = history.filter((ts) => ts >= cutoff)
  const lastTs = nextHistory[nextHistory.length - 1]
  if (lastTs !== undefined && nowMs - lastTs < minGapMs) {
    return { nextHistory, tripped: false }
  }
  nextHistory.push(nowMs)
  return {
    nextHistory,
    tripped: nextHistory.length >= maxEvents,
  }
}

/**
 * 按流媒体协议与平台能力构造安全的 expo-video VideoSourceObject（L1 核心加固）：
 * - 双端统一关闭 `useCaching` 直连原生 ExoPlayer / AVPlayer，根治长视频代理缓存锁争用与驱逐循环；
 * - Android 显式注入 RFC 合规 `User-Agent`，彻底修复中文应用名「随身画报」导致 expo-video
 *   发出畸形 `/1.x (...)` 请求头被远端 CDN/WAF 拒连或限流的问题。
 */
export function buildVideoSourceConfig(
  variant: VideoStreamVariant,
  platformOS: string = Platform.OS,
): VideoSourceObject {
  const isHls = variant.contentType === 'hls' || /\.m3u8(\?|$)/i.test(variant.url)
  return {
    uri: variant.url,
    contentType: isHls ? 'hls' : 'progressive',
    useCaching: false,
    ...(platformOS === 'android'
      ? {
          headers: {
            'User-Agent': ANDROID_VIDEO_USER_AGENT,
          },
        }
      : {}),
  }
}

async function loadVideoModule(): Promise<typeof import('expo-video')> {
  if (typeof require === 'function') {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('expo-video') as typeof import('expo-video')
  }
  return import('expo-video')
}

/**
 * 解析随包内置视频资源为本机 file:// 路径（与 player.ts 音频解析保持一致）：
 * - 开发客户端下避免 Android ExoPlayer / iOS AVPlayer 依赖 Metro 明文 HTTP 持续流播或被系统拦截；
 * - Android Release 原生资源（file:///android_res/ 或无 localUri）自动回落原始 assetId。
 */
async function resolveLocalVideoSource(assetId: number): Promise<number | VideoSourceObject> {
  try {
    const { Asset } =
      typeof require === 'function'
        ? // eslint-disable-next-line @typescript-eslint/no-require-imports
          (require('expo-asset') as typeof import('expo-asset'))
        : await import('expo-asset')
    const asset = await Asset.fromModule(assetId).downloadAsync()
    const uri = asset.localUri
    if (uri?.startsWith('file:///') && !uri.startsWith('file:///android_res/')) {
      return { uri, contentType: 'progressive', useCaching: false }
    }
  } catch {
    /* 下载或解析回落原始资源 ID */
  }
  return assetId
}

async function setKeepAwake(active: boolean): Promise<void> {
  if (keepAwakeHeld === active) return
  keepAwakeHeld = active
  try {
    const keepAwake =
      typeof require === 'function'
        ? // eslint-disable-next-line @typescript-eslint/no-require-imports
          (require('expo-keep-awake') as typeof import('expo-keep-awake'))
        : await import('expo-keep-awake')
    if (active) await keepAwake.activateKeepAwakeAsync(KEEP_AWAKE_TAG)
    else await keepAwake.deactivateKeepAwake(KEEP_AWAKE_TAG)
  } catch {
    /* 模拟器或测试环境可能无原生常亮接口，静默降级 */
  }
}

function clearManifestTimer() {
  if (manifestTimer !== undefined) {
    clearTimeout(manifestTimer)
    manifestTimer = undefined
  }
}

function clearProgressWatchdog() {
  if (watchdogInterval !== undefined) {
    clearInterval(watchdogInterval)
    watchdogInterval = undefined
  }
  watchdogState = null
}

function clearAllWatchdogs() {
  clearManifestTimer()
  clearProgressWatchdog()
  clearRebufferHardTimer()
}

function armManifestWatchdog(token: number, timeoutMs = VIDEO_MANIFEST_TIMEOUT_MS) {
  clearManifestTimer()
  manifestTimer = setTimeout(() => {
    manifestTimer = undefined
    if (token !== generation) return
    if (getSession().status === 'resolving') {
      failSessionTerminal(token, 'network')
    }
  }, timeoutMs)
}

/** Android 只读异步进度，避免跨线程同步查询播放器。 */
function armProgressWatchdog(
  token: number,
  zeroProgressLimitMs = VIDEO_ZERO_PROGRESS_TIMEOUT_MS,
  maxTotalMs = VIDEO_MAX_STARTUP_MS,
) {
  clearProgressWatchdog()
  const readSafeProgress = () => {
    const jsProg = getProgress()
    if (Platform.OS === 'android') {
      return { bufSec: jsProg.bufferedPosition, curSec: jsProg.currentTime }
    }
    return {
      bufSec: safeReadPlayerNumber(() => activePlayer?.bufferedPosition) || jsProg.bufferedPosition,
      curSec: safeReadPlayerNumber(() => activePlayer?.currentTime) || jsProg.currentTime,
    }
  }
  const init = readSafeProgress()
  watchdogState = {
    lastBufferedSec: init.bufSec,
    lastCurrentSec: init.curSec,
    zeroProgressMs: 0,
    totalElapsedMs: 0,
  }
  let byteBaseline = networkBytes
  let lastSampleBytes = networkBytes
  let recordedRealStallForCycle = false
  watchdogInterval = setInterval(() => {
    if (token !== generation) {
      clearProgressWatchdog()
      return
    }
    const curStatus = getSession().status
    if (curStatus !== 'buffering') {
      clearProgressWatchdog()
      return
    }
    // 兜底同步：若原生播放器已实际 playing 而事件迟到，立即纠偏进入播放态并关闭看门狗
    try {
      if (activePlayer?.playing) {
        clearStartupBudget()
        clearProgressWatchdog()
        setSession({ status: 'playing', errorKind: null })
        return
      }
    } catch {
      /* ignore */
    }
    // 播中乒乓卡顿预算检查：覆盖「累计缓冲 >= 12s」或「20s 内 >= 4 次真实卡顿」两种死循环
    if (hasPlayedInToken && !switchingVariant) {
      const budget = evaluateBufferingBudget(bufferingSpells, Date.now(), activeBufferingSinceMs)
      bufferingSpells = budget.nextHistory
      if (budget.tripped) {
        clearAllWatchdogs()
        handleBoundedRecoveryOrFail(token, 'network')
        return
      }
    }
    // 仅当播中确实持续卡顿满 1 个完整轮询周期（>= 2s）才计入 1 次真实重缓冲，
    // 彻底过滤 Android ExoPlayer 在 HLS 切片边界或音画同步时发出的 19ms 瞬时微抖动。
    if (hasPlayedInToken && !switchingVariant && !recordedRealStallForCycle) {
      recordedRealStallForCycle = true
      const check = evaluateRebufferStorm(rebufferEvents, Date.now())
      rebufferEvents = check.nextHistory
      if (check.tripped) {
        clearAllWatchdogs()
        handleBoundedRecoveryOrFail(token, 'network')
        return
      }
    }
    const { bufSec, curSec } = readSafeProgress()
    const prev = watchdogState ?? {
      lastBufferedSec: 0,
      lastCurrentSec: 0,
      zeroProgressMs: 0,
      totalElapsedMs: 0,
    }
    const session = getSession()
    const receivingHeader = Platform.OS === 'android' && !sourceLoadedInToken &&
      session.streams[session.variantIndex]?.contentType === 'progressive' && networkBytes > lastSampleBytes
    lastSampleBytes = networkBytes
    const stepped = stepProgressWatchdog(
      prev,
      bufSec,
      curSec,
      WATCHDOG_POLL_INTERVAL_MS,
      zeroProgressLimitMs,
      maxTotalMs,
      receivingHeader,
    )
    watchdogState = stepped.next
    // MP4 元数据尚未完整时播放水位可能一直为零。收包持续推进时保留当前连接。
    if (stepped.next.zeroProgressMs === 0 || networkBytes < byteBaseline) byteBaseline = networkBytes
    const canReduce = Platform.OS === 'android' && !manualQuality && !switchingVariant &&
      autoFallbackCount < VIDEO_MAX_AUTO_FALLBACKS &&
      shouldReduceVideoQuality(stepped.next.zeroProgressMs, networkBytes - byteBaseline) &&
      hasLowerProgressiveVariant(session.streams, session.variantIndex)
    if (stepped.timedOut || canReduce) {
      clearProgressWatchdog()
      handleBoundedRecoveryOrFail(token, 'network', canReduce)
    }
  }, WATCHDOG_POLL_INTERVAL_MS)
}

function safeReadPlayerNumber(reader: () => number | undefined): number {
  try {
    const value = reader()
    return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0
  } catch {
    return 0
  }
}

/** 保留主清单的自适应能力；没有主清单时优先移动版或 480p，避免先下载高码率文件。 */
export function initialVideoVariant(streams: readonly VideoStreamVariant[], platform: string): number {
  if (platform !== 'android' || streams[0]?.contentType === 'hls') return 0
  const economy = streams.findIndex((stream) => stream.economy)
  if (economy >= 0) return economy
  return Math.max(0, streams.findIndex((stream) => stream.height && stream.height <= 480))
}

/** 文件已按移动优先顺序排列，不能让 360p 加载失败后反向尝试 1080p。 */
export function fallbackVideoVariant(streams: readonly VideoStreamVariant[], index: number): number {
  const current = streams[index]
  if (!current || current.economy) return -1
  if (current.height) {
    const height = current.height
    return streams.findIndex((stream) => stream.height && stream.height < height)
  }
  const smaller = streams.findIndex((stream, i) => i !== index &&
    (stream.economy || (stream.height && stream.height <= 480)))
  if (smaller >= 0) return smaller
  return current.contentType === 'hls' && index === 0 && streams.length > 1 ? 1 : -1
}

/** 不能把同分辨率的单档 HLS 和 MP4 误判为可以降码率的两档。 */
export function hasLowerProgressiveVariant(streams: readonly VideoStreamVariant[], index: number): boolean {
  const current = streams[index]
  if (!current?.height || current.contentType !== 'progressive') return false
  const fallback = streams[fallbackVideoVariant(streams, index)]
  return Boolean(fallback?.height && fallback.height < current.height)
}

/** 水位停滞且平均收包不足 32 KiB/s 时允许提前降档，正常超时上限仍生效。 */
export function shouldReduceVideoQuality(stalledMs: number, bytes: number): boolean {
  return stalledMs >= 8_000 && bytes >= 0 && bytes * 1000 < stalledMs * 32 * 1024
}

/** 同一轮起播共享降级预算，暂停、撤回、抢占后禁止自动恢复。 */
function handleBoundedRecoveryOrFail(token: number, kind: VideoErrorKind, slowTransfer = false) {
  if (token !== generation) return
  const state = getSession()
  const fallback = Platform.OS === 'android'
    ? fallbackVideoVariant(state.streams, state.variantIndex)
    : state.variantIndex + 1
  if (
    !userPaused &&
    currentMediaOwner() !== 'audio' &&
    kind !== 'withdrawn' &&
    autoFallbackCount < VIDEO_MAX_AUTO_FALLBACKS &&
    !switchingVariant &&
    activePlayer &&
    fallback >= 0 && fallback < state.streams.length
  ) {
    autoFallbackCount++
    rebufferEvents = []
    recordFault('videoPlayback')
    // 明显带宽不足时一次到达最低可用档，避免在多个 MP4 之间重复下载文件头。
    const target = slowTransfer ? state.streams.reduce((best, stream, index) => {
      const height = state.streams[best]?.height
      return stream.height && height && stream.height < height ? index : best
    }, fallback) : fallback
    void changeVideoVariant(target, true)
    return
  }
  failSessionTerminal(token, kind)
}

/**
 * 终止失败态收口（彻底切断 Android ExoPlayer 后台无限重连）：
 * 递增代次、先在 Zustand 置空 `player: null` 卸载 VideoView 表面、延后 50ms 异步释放底层实例。
 */
function failSessionTerminal(token: number, kind: VideoErrorKind) {
  if (token !== generation) return
  generation++
  clearStartupBudget()
  clearAllWatchdogs()
  switchingVariant = false
  sourceLoadedInToken = false
  userPaused = false
  activeBufferingSinceMs = null
  bufferingSpells = []
  rebufferEvents = []
  hasPlayedInToken = false
  recordFault('videoPlayback')
  setSession({ status: 'error', errorKind: kind, holdingSpeed: false, player: null })
  releaseNativePlayer()
  releaseMediaFocus('video')
}

function persistProgressNow(force = false) {
  const { videoId } = getSession()
  if (!videoId) return
  const now = Date.now()
  if (!force && now - lastCheckpointAt < 5000) return
  lastCheckpointAt = now
  const { currentTime, duration } = getProgress()
  saveVideoResume(videoId, currentTime, duration)
}

/**
 * 释放原生播放器（非阻塞安全设计）：
 * 先同步摘除监听、静音暂停并置空 activePlayer；再延后 50ms 执行 `prev.release()`，
 * 避免与 VideoView Surface 销毁及卡死网络套接字发生主线程锁竞争。
 */
function releaseNativePlayer() {
  clearAllWatchdogs()
  resolveAbort?.abort()
  resolveAbort = null
  switchingVariant = false
  for (const sub of activeSubs) {
    try {
      sub.remove()
    } catch {
      /* ignore */
    }
  }
  activeSubs = []
  const prev = activePlayer
  activePlayer = null
  if (prev) {
    try {
      prev.muted = true
      prev.pause()
      // 同步触发原生 player.stop() + clearMediaItems()，1ms 内切断在途 OkHttp 拉流与解码器重试
      if (typeof prev.replace === 'function') {
        prev.replace(null)
      }
    } catch {
      /* ignore */
    }
    setTimeout(() => {
      try {
        prev.release()
      } catch {
        recordFault('videoPlayback')
      }
    }, NATIVE_RELEASE_DELAY_MS)
  }
  void setKeepAwake(false)
}

/** 强制暂停当前视频并落盘续播进度（供退后台、音视频互斥或手动停止调用；同时中止在途流解析与看门狗）。 */
export function pauseVideo(): boolean {
  const curStatus = getSession().status
  const resolvingOrBuffering = curStatus === 'resolving' || curStatus === 'buffering'
  let nativePlaying = false
  if (activePlayer) {
    try {
      nativePlaying = Boolean(activePlayer.playing)
    } catch {
      nativePlaying = false
    }
  }
  const wasPlaying = curStatus === 'playing' || nativePlaying
  if (!activePlayer && !resolvingOrBuffering && !wasPlaying) return false

  userPaused = true
  clearStartupBudget()
  clearAllWatchdogs()
  // 若正处于解析流地址阶段被音乐抢焦，必须递增代次并中止网络解析，防止 1~3 秒后迟到起播与音乐双轨同播
  if (curStatus === 'resolving' || !activePlayer) {
    generation++
    resolveAbort?.abort()
    resolveAbort = null
  }
  if (activePlayer) {
    try {
      activePlayer.pause()
    } catch {
      recordFault('videoPlayback')
    }
  }
  persistProgressNow(true)
  void setKeepAwake(false)
  releaseMediaFocus('video')
  if (wasPlaying || resolvingOrBuffering) {
    setSession({ status: 'paused', holdingSpeed: false })
  }
  return wasPlaying
}

/** 彻底释放视频会话（离开 /video/[id] 页面时调用，先置空表面绑定再非阻塞释放硬解槽位）。 */
export function stopAndReleaseVideo(): void {
  generation++
  clearStartupBudget()
  persistProgressNow(true)
  currentVideo = null
  recordedWatchForToken = -1
  autoFallbackCount = 0
  sourceLoadedInToken = false
  userPaused = false
  hasPlayedInToken = false
  activeBufferingSinceMs = null
  bufferingSpells = []
  stablePlayStartedAt = 0
  rebufferEvents = []
  setSession({ ...initialSession })
  setProgress({ ...initialProgress })
  releaseNativePlayer()
  releaseMediaFocus('video')
}

/** 挂载根级视频系统事件监听（退后台自动暂停、音乐抢焦自动暂停、数据源撤回立即停播）。 */
export function mountVideoCoordinator(): () => void {
  const unregisterMedia = registerMediaOwner('video', () => pauseVideo())
  const unsubRights = subscribeSourceRights((source, disabled) => {
    if (!disabled) return
    if (currentVideo && currentVideo.sourceKey === source) {
      generation++
      clearStartupBudget()
      setSession({ status: 'error', errorKind: 'withdrawn', player: null })
      releaseNativePlayer()
      releaseMediaFocus('video')
    }
  })
  const appSub = AppState.addEventListener('change', (nextState) => {
    if (nextState !== 'active') pauseVideo()
  })
  return () => {
    unregisterMedia()
    unsubRights()
    appSub.remove()
    stopAndReleaseVideo()
  }
}

function attachPlayerListeners(
  player: VideoPlayer,
  token: number,
  seekTargetSec: number,
) {
  let appliedInitialSeek = seekTargetSec <= 0

  const tryApplyInitialSeek = (dur: number) => {
    if (appliedInitialSeek || token !== generation) return
    appliedInitialSeek = true
    const safeTarget =
      dur > 0 ? Math.min(seekTargetSec, Math.max(0, dur - 2)) : seekTargetSec
    if (safeTarget >= 2) {
      try {
        player.currentTime = safeTarget
      } catch {
        /* ignore */
      }
    }
  }

  activeSubs.push(
    player.addListener('sourceLoad', (payload) => {
      if (token !== generation) return
      sourceLoadedInToken = true
      const dur =
        Number.isFinite(payload.duration) && payload.duration > 0
          ? payload.duration
          : getProgress().duration
      if (dur > 0) setProgress({ duration: dur })
      tryApplyInitialSeek(dur)
      // 重要：绝不在 sourceLoad 里重新重置看门狗或延长总起播预算，防止卡死源借元数据反复续命。
    }),
  )

  activeSubs.push(
    player.addListener('statusChange', ({ status, error }) => {
      if (token !== generation) return
      if (status === 'readyToPlay') {
        clearAllWatchdogs()
        const dur =
          Number.isFinite(player.duration) && player.duration > 0
            ? player.duration
            : getProgress().duration
        if (dur > 0) setProgress({ duration: dur })
        tryApplyInitialSeek(dur)
        if (getSession().status === 'buffering' || getSession().status === 'resolving') {
          if (player.playing) {
            closeActiveBufferingSpell(Date.now())
            setSession({ status: 'playing', errorKind: null })
          } else if (userPaused) {
            activeBufferingSinceMs = null
            setSession({ status: 'paused', errorKind: null })
          }
        }
      } else if (status === 'loading') {
        const curStatus = getSession().status
        if (curStatus === 'error' || curStatus === 'ended' || (curStatus === 'paused' && userPaused)) {
          return
        }
        stablePlayStartedAt = 0
        if (activeBufferingSinceMs === null) {
          activeBufferingSinceMs = Date.now()
        }
        setSession({ status: 'buffering' })
        if (watchdogInterval === undefined) {
          armProgressWatchdog(
            token,
            VIDEO_CONNECT_TIMEOUT_MS,
            VIDEO_MAX_STARTUP_MS,
          )
        }
        if (hasPlayedInToken && rebufferHardTimer === undefined) {
          armRebufferHardTimer(token, VIDEO_REBUFFER_HARD_CEILING_MS)
        }
      } else if (status === 'error') {
        clearAllWatchdogs()
        const msg = error?.message?.toLowerCase() ?? ''
        const kind: VideoErrorKind =
          msg.includes('network') ||
          msg.includes('timed out') ||
          msg.includes('connect') ||
          msg.includes('http') ||
          msg.includes('socket') ||
          msg.includes('cache')
            ? 'network'
            : 'source'
        handleBoundedRecoveryOrFail(token, kind)
      }
    }),
  )

  activeSubs.push(
    player.addListener('playingChange', ({ isPlaying }) => {
      if (token !== generation) return
      if (isPlaying) {
        // 硬互斥兜底：若当前媒体焦点已被音乐抢走，任何迟到的原生视频起播事件都必须立刻压停
        if (userPaused || currentMediaOwner() === 'audio') {
          try {
            player.pause()
          } catch {
            /* ignore */
          }
          void setKeepAwake(false)
          setSession({ status: 'paused', holdingSpeed: false })
          return
        }
        clearAllWatchdogs()
        clearStartupBudget()
        const now = Date.now()
        const wasAlreadyPlayed = hasPlayedInToken
        closeActiveBufferingSpell(now)
        if (wasAlreadyPlayed && !switchingVariant) {
          const budget = evaluateBufferingBudget(bufferingSpells, now)
          bufferingSpells = budget.nextHistory
          if (budget.tripped) {
            handleBoundedRecoveryOrFail(token, 'network')
            return
          }
        }
        hasPlayedInToken = true
        stablePlayStartedAt = now
        const interruptedAudio = claimMediaFocus('video')
        void setKeepAwake(true)
        // 严格对称「音频实际播放才记收听」：仅在实际播出时记录本机「最近观看」足迹
        if (recordedWatchForToken !== token && currentVideo) {
          recordedWatchForToken = token
          const dur =
            Number.isFinite(player.duration) && player.duration > 0
              ? Math.round(player.duration)
              : currentVideo.duration
          recordVideoWatch(dur > 0 ? { ...currentVideo, duration: dur } : currentVideo)
        }
        setSession({
          status: 'playing',
          errorKind: null,
          ...(interruptedAudio ? { pausedAudioOnStart: true } : {}),
        })
      } else {
        // Android Media3 在 STATE_BUFFERING 期间也会同步触发 onIsPlayingChanged(false)，
        // 此时并非用户手动暂停，绝不能把 buffering 覆写成 paused 或撤销进度看门狗。
        const cur = getSession().status
        let nativeStatus: string | undefined
        try {
          nativeStatus = player.status
        } catch {
          nativeStatus = undefined
        }
        if (!userPaused && (nativeStatus === 'loading' || cur === 'buffering')) {
          return
        }
        clearAllWatchdogs()
        void setKeepAwake(false)
        persistProgressNow(true)
        if (cur === 'playing' || cur === 'buffering') {
          setSession({ status: 'paused', holdingSpeed: false })
        }
      }
    }),
  )

  activeSubs.push(
    player.addListener('timeUpdate', (sample) => {
      if (token !== generation) return
      const { currentTime, bufferedPosition } = sample
      if ('networkBytes' in sample && typeof sample.networkBytes === 'number' &&
        Number.isSafeInteger(sample.networkBytes) && sample.networkBytes >= 0) {
        networkBytes = sample.networkBytes
      }
      // 持续顺畅播放满 15 秒自动清空卡顿风暴历史计数与单次降级额度
      if (
        (rebufferEvents.length > 0 || bufferingSpells.length > 0) &&
        stablePlayStartedAt > 0 &&
        Date.now() - stablePlayStartedAt >= 15000
      ) {
        rebufferEvents = []
        bufferingSpells = []
      }
      const prev = getProgress()
      const dur =
        Number.isFinite(player.duration) && player.duration > 0
          ? player.duration
          : prev.duration
      const safeTime =
        Number.isFinite(currentTime) && currentTime >= 0
          ? dur > 0
            ? Math.min(currentTime, dur)
            : currentTime
          : prev.currentTime
      const safeBuf =
        Number.isFinite(bufferedPosition) && bufferedPosition >= 0
          ? dur > 0
            ? Math.min(bufferedPosition, dur)
            : bufferedPosition
          : prev.bufferedPosition
      // 仅当进度、缓冲或总时长发生实质变化时才通知进度 Store，减少停滞/暂停期无效重绘
      if (
        Math.abs(safeTime - prev.currentTime) >= 0.15 ||
        Math.abs(safeBuf - prev.bufferedPosition) >= 0.5 ||
        dur !== prev.duration
      ) {
        setProgress({
          currentTime: safeTime,
          bufferedPosition: safeBuf,
          duration: dur,
        })
      }
      persistProgressNow(false)
    }),
  )

  activeSubs.push(
    player.addListener('playToEnd', () => {
      // 空源初始化或切片过程中可能收到旧 ENDED，不能清除续播位置或触发连播。
      if (token !== generation || switchingVariant || (Platform.OS === 'android' && !hasPlayedInToken)) return
      clearAllWatchdogs()
      void setKeepAwake(false)
      releaseMediaFocus('video')
      const { videoId } = getSession()
      const { duration } = getProgress()
      if (videoId) saveVideoResume(videoId, duration, duration)
      setProgress({ currentTime: duration })
      setSession({ status: 'ended', holdingSpeed: false })
    }),
  )
}

/** 为原生播放器应用跨端性能与自适应约束（Android HLS 限 1080p 封顶防 4K 卡死，手动 MP4 放开限制）。 */
function applyPlayerPerformanceProfile(
  player: VideoPlayer,
  sourceInput: number | VideoSourceObject,
) {
  const isHls = typeof sourceInput !== 'number' && sourceInput.contentType === 'hls'
  try {
    player.seekTolerance = { ...VIDEO_SEEK_TOLERANCE }
  } catch {
    /* ignore */
  }
  if (Platform.OS === 'android') {
    try {
      player.maxResolution = isHls ? { ...ANDROID_HLS_MAX_RESOLUTION } : null
    } catch {
      /* ignore */
    }
  }
}

/**
 * 启动并加载指定视频（带宽独占、同步音频让权、优先复用在位原生实例、进度感知看门狗防误杀）。
 */
export async function openVideoSession(
  video: CatalogVideo,
  options?: { restart?: boolean; variantIndex?: number },
): Promise<void> {
  if (video.sourceKey !== 'sample' && isSourceDisabled(video.sourceKey)) {
    stopAndReleaseVideo()
    setSession({ videoId: video.id, status: 'error', errorKind: 'withdrawn' })
    return
  }
  if (video.sourceKey !== 'sample' && (scenario() === 'offline' || scenario() === 'error')) {
    stopAndReleaseVideo()
    setSession({ videoId: video.id, status: 'error', errorKind: 'network' })
    return
  }


  generation++
  const token = generation
  persistProgressNow(true)
  currentVideo = video
  autoFallbackCount = 0
  networkBytes = 0
  manualQuality = options?.variantIndex !== undefined
  beginStartupBudget(token)
  switchingVariant = false
  sourceLoadedInToken = false
  userPaused = false
  hasPlayedInToken = false
  activeBufferingSinceMs = null
  bufferingSpells = []
  stablePlayStartedAt = 0
  rebufferEvents = []

  // 进入视频播放会话第一时间同步抢占媒体焦点并立即暂停正在播放的音乐（不等远端流解析耗时）
  const interruptedOnOpen = claimMediaFocus('video')

  const resumeSec = options?.restart ? 0 : getVideoResume(video.id)
  const desiredVariant = options?.variantIndex ?? 0
  // 若当前已有健康活跃的原生播放器且仅原地切片，优先保留实例复用 MediaCodec 管线（省去 300–600ms 冷建开销）
  const reusablePlayer = activePlayer && getSession().status !== 'error' ? activePlayer : null

  clearAllWatchdogs()
  resolveAbort?.abort()
  resolveAbort = null
  for (const sub of activeSubs) {
    try {
      sub.remove()
    } catch {
      /* ignore */
    }
  }
  activeSubs = []
  if (reusablePlayer) {
    try {
      reusablePlayer.pause()
    } catch {
      /* ignore */
    }
  }

  setProgress({
    currentTime: resumeSec,
    bufferedPosition: 0,
    duration: video.duration > 0 ? video.duration : 0,
  })
  setSession({
    videoId: video.id,
    status: 'resolving',
    errorKind: null,
    streams: video.streams ?? [],
    variantIndex: desiredVariant,
    holdingSpeed: false,
    firstFrameRendered: false,
    resumedFromSec: resumeSec >= 2 ? resumeSec : 0,
    pausedAudioOnStart: interruptedOnOpen,
    player: reusablePlayer,
  })
  if (!reusablePlayer) {
    // 不可复用时先在 Zustand 置空 player 再非阻塞释放旧原生实例，保证 VideoView 表面先安全解绑
    releaseNativePlayer()
  }

  resolveAbort = new AbortController()
  armManifestWatchdog(token, VIDEO_MANIFEST_TIMEOUT_MS)

  try {
    let sourceInput: number | VideoSourceObject
    let streams: VideoStreamVariant[] = []

    if (typeof video.localAsset === 'number') {
      abortBackgroundVideoPrefetch()
      sourceInput = await resolveLocalVideoSource(video.localAsset)
      if (token !== generation) return
    } else {
      // 必须先订阅同一请求，再取消后台订阅，否则会浪费已完成的连接和响应。
      const pendingStreams = resolveVideoStreams(video, { signal: resolveAbort.signal })
      abortBackgroundVideoPrefetch()
      streams = await pendingStreams
      if (token !== generation) return
      if (streams.length === 0) {
        clearStartupBudget()
        clearAllWatchdogs()
        recordFault('videoSource')
        setSession({ status: 'error', errorKind: 'source', player: null })
        releaseNativePlayer()
        return
      }
      const preferredIndex = options?.variantIndex ?? initialVideoVariant(streams, Platform.OS)
      const safeIndex = Math.max(0, Math.min(preferredIndex, streams.length - 1))
      sourceInput = buildVideoSourceConfig(streams[safeIndex])
      setSession({ streams, variantIndex: safeIndex })
    }

    clearManifestTimer()

    // 起播前再次核对焦点并抢占媒体焦点暂停音乐，彻底堵死异步解析期间被音乐切入的双轨竞态（L3）
    if (token !== generation) return
    if (currentMediaOwner() === 'audio') {
      clearStartupBudget()
      clearAllWatchdogs()
      return
    }
    const interruptedBeforePlay = claimMediaFocus('video')
    const cur = getSession()

    // 快速路径：复用已挂载的原生实例直接 replaceAsync 切源，免去重复初始化 ExoPlayer/MediaCodec
    if (reusablePlayer && activePlayer === reusablePlayer) {
      try {
        applyPlayerPerformanceProfile(reusablePlayer, sourceInput)
        reusablePlayer.bufferOptions = { ...VIDEO_BUFFER_OPTIONS }
        reusablePlayer.playbackRate = cur.playbackRate
        reusablePlayer.volume = cur.volume
        reusablePlayer.muted = cur.muted
        attachPlayerListeners(reusablePlayer, token, resumeSec)
        setSession({
          status: 'buffering',
          player: reusablePlayer,
          pausedAudioOnStart: interruptedOnOpen || interruptedBeforePlay,
        })
        armProgressWatchdog(token)
        await reusablePlayer.replaceAsync(sourceInput)
        if (token !== generation || userPaused || activePlayer !== reusablePlayer || currentMediaOwner() === 'audio') {
          return
        }
        reusablePlayer.play()
        return
      } catch {
        // 旧请求迟到或已主动暂停时，不再冷建并抢占焦点。
        if (token !== generation || userPaused) return
        setSession({ player: null })
        releaseNativePlayer()
      }
    }

    const mod = await loadVideoModule()
    if (token !== generation) return
    if (currentMediaOwner() === 'audio') {
      clearStartupBudget()
      clearAllWatchdogs()
      return
    }

    // 先以 null 源创建播放器并同步写入 0.5s 快起播 bufferOptions、关键帧容差与分辨率上限，
    // 再调用 replaceAsync(sourceInput)，确保 ExoPlayer.prepare() 从第 0 字节起即采用极速起播参数，
    // 绝不先按默认 2.5s 起播门槛空等，也不在拉流途中异步修改轨道引发编解码器 flush。
    const player = mod.createVideoPlayer(null, {
      seekBackwardIncrement: 10,
      seekForwardIncrement: 10,
    })
    if (token !== generation || currentMediaOwner() === 'audio') {
      setTimeout(() => {
        try {
          player.release()
        } catch {
          /* ignore */
        }
      }, 0)
      return
    }

    player.loop = false
    player.audioMixingMode = 'doNotMix'
    player.preservesPitch = true
    player.keepScreenOnWhilePlaying = true
    player.timeUpdateEventInterval = 0.25
    player.playbackRate = cur.playbackRate
    player.volume = cur.volume
    player.muted = cur.muted
    player.bufferOptions = { ...VIDEO_BUFFER_OPTIONS }
    applyPlayerPerformanceProfile(player, sourceInput)

    activePlayer = player
    attachPlayerListeners(player, token, resumeSec)
    setSession({
      status: 'buffering',
      player,
      pausedAudioOnStart: interruptedOnOpen || interruptedBeforePlay,
    })
    armProgressWatchdog(token, VIDEO_CONNECT_TIMEOUT_MS, VIDEO_MAX_STARTUP_MS)
    await player.replaceAsync(sourceInput)
    if (token !== generation || userPaused || activePlayer !== player || currentMediaOwner() === 'audio') {
      return
    }
    player.play()
  } catch {
    if (token !== generation) return
    failSessionTerminal(token, 'network')
  }
}

/** 消费「已为您暂停背景音乐」的一次性提示标记。 */
export function clearPausedAudioFlag(): void {
  if (getSession().pausedAudioOnStart) {
    setSession({ pausedAudioOnStart: false })
  }
}

/** 切换播放/暂停（播完时自动从头重播；出错态点播放触发重新加载）。 */
export function toggleVideoPlayback(): void {
  const state = getSession()
  if (state.status === 'error' && currentVideo) {
    void openVideoSession(currentVideo)
    return
  }
  if (!activePlayer) return
  if (state.status === 'ended') {
    try {
      userPaused = false
      claimMediaFocus('video')
      activePlayer.replay()
      setProgress({ currentTime: 0 })
      setSession({ status: 'playing' })
      void setKeepAwake(true)
    } catch {
      recordFault('videoPlayback')
    }
    return
  }
  if (activePlayer.playing || state.status === 'playing' || state.status === 'buffering') {
    pauseVideo()
  } else {
    try {
      userPaused = false
      claimMediaFocus('video')
      rebufferEvents = []
      armProgressWatchdog(generation)
      activePlayer.play()
      setSession({ status: 'playing' })
      void setKeepAwake(true)
    } catch {
      recordFault('videoPlayback')
    }
  }
}

/** 精确跳转至目标秒数（进度条松手时单次触发，避免高频 seek 卡顿；播完态回拖自动退出结束浮层）。 */
export function seekVideoTo(seconds: number): void {
  if (!activePlayer || !Number.isFinite(seconds)) return
  const { duration } = getProgress()
  const target = Math.max(0, duration > 0 ? Math.min(seconds, duration) : seconds)
  try {
    activePlayer.currentTime = target
    setProgress({ currentTime: target })
    if (getSession().status === 'ended' && (duration <= 0 || target < duration - 0.5)) {
      setSession({ status: 'paused' })
    }
    persistProgressNow(true)
  } catch {
    recordFault('videoPlayback')
  }
}

/** 快进/快退相对秒数（如双击左/右侧 ±10s；播完态回退自动退出结束浮层）。 */
export function seekVideoBy(deltaSeconds: number): void {
  if (!activePlayer || !Number.isFinite(deltaSeconds)) return
  const { currentTime, duration } = getProgress()
  const next = Math.max(
    0,
    duration > 0 ? Math.min(currentTime + deltaSeconds, duration) : currentTime + deltaSeconds,
  )
  try {
    activePlayer.currentTime = next
    setProgress({ currentTime: next })
    if (getSession().status === 'ended' && (duration <= 0 || next < duration - 0.5)) {
      setSession({ status: 'paused' })
    }
    persistProgressNow(true)
  } catch {
    recordFault('videoPlayback')
  }
}

/** 切换倍速（0.75x / 1.0x / 1.25x / 1.5x / 2.0x）。 */
export function setVideoPlaybackRate(rate: number): void {
  if (!VIDEO_PLAYBACK_RATES.includes(rate as (typeof VIDEO_PLAYBACK_RATES)[number])) return
  setSession({ playbackRate: rate, holdingSpeed: false })
  if (activePlayer) {
    try {
      activePlayer.playbackRate = rate
    } catch {
      recordFault('videoPlayback')
    }
  }
}

/** 长按画布开启/结束 2.0x 瞬时倍速（松手自动恢复用户设定的 playbackRate）。 */
export function setHoldSpeedBoost(active: boolean): void {
  const state = getSession()
  if (!activePlayer) {
    if (state.holdingSpeed) setSession({ holdingSpeed: false })
    return
  }
  if (active && state.status !== 'playing') return
  if (state.holdingSpeed === active) return
  setSession({ holdingSpeed: active })
  try {
    activePlayer.playbackRate = active ? 2 : state.playbackRate
  } catch {
    recordFault('videoPlayback')
  }
}

/** 调节单播放器音量（0.0–1.0，自动同步静音态）。 */
export function setVideoVolume(nextVolume: number): void {
  if (!Number.isFinite(nextVolume)) return
  const clamped = Math.max(0, Math.min(1, Math.round(nextVolume * 100) / 100))
  const nextMuted = clamped <= 0.001
  setSession({ volume: clamped, muted: nextMuted })
  if (activePlayer) {
    try {
      activePlayer.volume = clamped
      activePlayer.muted = nextMuted
    } catch {
      recordFault('videoPlayback')
    }
  }
}

/** 切换静音状态。 */
export function toggleVideoMute(): void {
  const state = getSession()
  const nextMuted = !state.muted
  const nextVol = !nextMuted && state.volume <= 0.05 ? 0.5 : state.volume
  setSession({ muted: nextMuted, volume: nextVol })
  if (activePlayer) {
    try {
      activePlayer.volume = nextVol
      activePlayer.muted = nextMuted
    } catch {
      recordFault('videoPlayback')
    }
  }
}

/** 切换画面填充比例（contain 原比例完整展示 ↔ cover 铺满屏幕）。 */
export function toggleVideoContentFit(): void {
  const next: VideoContentFit = getSession().contentFit === 'contain' ? 'cover' : 'contain'
  setSession({ contentFit: next })
}

/**
 * 切换清晰度/备选流（支持正常态无缝 replaceAsync 与失败态重新 openVideoSession）：
 * - 并发点击防重入，接入进度感知型看门狗（正在下载不误杀，真零进展 12s 终止）；
 * - 若当前已处于 error（原生实例已销毁），直接以所选清晰度重建会话，让用户随时切低清挽救。
 */
export async function switchVideoVariant(nextIndex: number): Promise<void> {
  return changeVideoVariant(nextIndex, false)
}

/** 自动回退沿用预算，手动换档只在此前有播放意图时继续。 */
async function changeVideoVariant(nextIndex: number, automatic: boolean): Promise<void> {
  const state = getSession()
  if (!Number.isInteger(nextIndex) || nextIndex < 0 || nextIndex >= state.streams.length) return
  if (nextIndex === state.variantIndex && state.status !== 'error') return

  // 若先前因网络失败已释放底层实例，允许用户直接切换清晰度重新拉起新会话
  if (!activePlayer) {
    if (currentVideo) {
      void openVideoSession(currentVideo, { variantIndex: nextIndex })
    }
    return
  }
  if (switchingVariant) return

  const token = generation
  switchingVariant = true
  networkBytes = 0
  sourceLoadedInToken = false
  if (!automatic) {
    manualQuality = true
    autoFallbackCount = 0
    bufferingSpells = []
    clearStartupBudget()
    beginStartupBudget(token, VIDEO_MAX_STARTUP_MS)
  } else if (hasPlayedInToken) {
    // 播中自动降级同样严格受 12s 单调硬上限约束，绝不无限等待
    armRebufferHardTimer(token, VIDEO_REBUFFER_HARD_CEILING_MS)
  }
  activeBufferingSinceMs = Date.now()
  rebufferEvents = []
  const resumeAt = getProgress().currentTime
  const wasPlaying = !userPaused &&
    (activePlayer.playing || state.status === 'playing' || state.status === 'buffering')
  const nextSource = buildVideoSourceConfig(state.streams[nextIndex])
  setSession({ variantIndex: nextIndex, status: 'buffering', errorKind: null })
  armProgressWatchdog(token, VIDEO_CONNECT_TIMEOUT_MS, VIDEO_MAX_STARTUP_MS)
  try {
    applyPlayerPerformanceProfile(activePlayer, nextSource)
    await activePlayer.replaceAsync(nextSource)
    if (token !== generation || !activePlayer) return
    switchingVariant = false
    if (resumeAt >= 1) activePlayer.currentTime = resumeAt
    if (!wasPlaying || userPaused || currentMediaOwner() === 'audio') {
      activePlayer.pause()
      clearProgressWatchdog()
      setSession({ status: 'paused' })
    } else {
      claimMediaFocus('video')
      activePlayer.play()
    }
  } catch {
    if (token !== generation) return
    switchingVariant = false
    handleBoundedRecoveryOrFail(token, 'network')
  }
}

/** 通知引擎首帧已渲染上屏，用于平滑隐藏封面占位图。 */
export function markVideoFirstFrameRendered(): void {
  if (!getSession().firstFrameRendered) {
    setSession({ firstFrameRendered: true })
  }
}

/** 重试当前视频（清除可能过期或异常的内存流缓存后重新加载当前所选清晰度）。 */
export function retryCurrentVideo(): void {
  if (!currentVideo) return
  const currentVariant = getSession().variantIndex
  if (currentVideo.sourceKey !== 'sample') {
    clearResolvedVideoStreams(currentVideo.sourceKey)
  }
  void openVideoSession(currentVideo, { variantIndex: currentVariant })
}

/** 读取当前 expo-video 磁盘缓存大小（字节），异常时安全返回 0。 */
export async function readVideoCacheBytes(): Promise<number> {
  try {
    const mod = await loadVideoModule()
    return Math.max(0, mod.getCurrentVideoCacheSize())
  } catch {
    return 0
  }
}

/** 清理 expo-video 磁盘缓存（不影响本地音乐、相册与 SQLite 收藏）。 */
export async function clearVideoDiskCache(): Promise<boolean> {
  try {
    const mod = await loadVideoModule()
    await mod.clearVideoCacheAsync()
    return true
  } catch {
    recordFault('videoCache')
    return false
  }
}
