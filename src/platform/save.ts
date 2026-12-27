/**
 * 壁纸保存至系统相册适配器（W3 / E07 · 可取消下载、独立临时文件、预算与校验）
 *
 * 权限、并发与可靠性策略：
 * 1. 先校验作品 `allowed` 许可，受限作品不触发任何权限弹窗、网络下载或磁盘写入；
 * 2. 同一资源进行中任务合并去重；一旦被主动取消或超时，立即解除去重占位以便重试不受旧任务阻断；
 * 3. 远端存图优先使用 `fs.createDownloadResumable`，
 *    每次下载分配全局唯一临时文件名，严禁复用单一临时文件路径，避免并发或迟到写互相覆盖；
 * 4. 实施端到端总超时预算（默认 20000ms，可通过 `options.timeoutMs` 覆盖），超时主动取消下载并返回 `'timeout'`；
 * 5. 下载完成后校验 HTTP 状态、Content-Type 白名单（`image/jpeg` / `image/jpg` / `image/png` / `image/webp` / `image/heic`，
 *    其他 `image/*` 如 avif/svg 尚未纳入相册兼容与魔数白名单，须同步扩展实现与测试）、文件头魔数与文件体积
 *    （0 < size <= 25 MB），不符返回 `'unsupported'`；
 * 6. 在调用 `Library.Asset.create` 前再次核对取消/超时状态，确保取消下载后相册新增严格为 0 且临时文件彻底删除；
 *    一旦进入系统相册写入阶段则等待系统回执，绝不强行中断；
 * 7. 权限/相册写入 lane 串行化：权限等待超时或被取消时释放权限 lane，避免原生挂起永久阻塞后续保存；
 *    相册写入 lane 始终不并发，若上一写入长期不返回，后续请求快速返回 `'timeout'`，待旧任务回执后自动恢复。
 */
import { imageHostSource, isSourceSaveAllowed, subscribeSourceRights } from '@/data/sourceRights'
import { recordFault } from '@/platform/diagnostics'
import { Asset } from 'expo-asset'
import { Platform } from 'react-native'

export type SaveResult =
  | 'saved'
  | 'denied'
  | 'restricted'
  | 'saveError'
  | 'canceled'
  | 'timeout'
  | 'unsupported'

export type SaveSource = number | { uri: string }

export type SaveOptions = {
  /** 外部主动取消信号 */
  signal?: AbortSignal
  /** 端到端总超时预算（毫秒，默认 20000ms） */
  timeoutMs?: number
}

/** 默认远端壁纸保存端到端超时预算（20 秒）。 */
export const DEFAULT_SAVE_TIMEOUT_MS = 20_000
/** 允许保存至相册的单张远端图片最大体积上限（25 MB）。 */
export const MAX_SAVE_IMAGE_BYTES = 25 * 1024 * 1024
/** 相册写入 lane 挂起超过该时长后，后续保存请求快速失败等待旧回执，不并发写入。 */
export const COMMIT_LANE_STUCK_MS = 30_000

type ActiveSaveEntry = {
  promise: Promise<SaveResult>
  cancel: () => void
  isCanceled: () => boolean
}

const pending = new Map<string, ActiveSaveEntry>()
let permissionTail: Promise<unknown> = Promise.resolve()
let commitTail: Promise<unknown> = Promise.resolve()
let commitRunningSince: number | undefined
let tempFileSeq = 0

function sourceKey(src: SaveSource): string {
  return typeof src === 'number' ? `asset:${src}` : `uri:${src.uri}`
}

/** 解码文件头 base64 片段，用于不引入额外依赖的魔数校验。 */
function decodeBase64Head(input: string): number[] {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
  const clean = input.replace(/[^A-Za-z0-9+/]/g, '')
  const out: number[] = []
  for (let i = 0; i + 3 < clean.length && out.length < 16; i += 4) {
    const a = alphabet.indexOf(clean[i])
    const b = alphabet.indexOf(clean[i + 1])
    const c = alphabet.indexOf(clean[i + 2])
    const d = alphabet.indexOf(clean[i + 3])
    if (a < 0 || b < 0 || c < 0 || d < 0) return []
    out.push((a << 2) | (b >> 4), ((b & 15) << 4) | (c >> 2), ((c & 3) << 6) | d)
  }
  return out.slice(0, 16)
}

function ascii(bytes: number[], start: number, length: number): string {
  return String.fromCharCode(...bytes.slice(start, start + length))
}

/** 校验文件头魔数与声明的图片类型一致，阻止伪装 Content-Type 写入相册。 */
function matchesImageMagic(mime: string, base64: string): boolean {
  const head = decodeBase64Head(base64)
  if (mime === 'image/jpeg') {
    return head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff
  }
  if (mime === 'image/png') {
    return [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((byte, i) => head[i] === byte)
  }
  if (mime === 'image/webp') {
    return ascii(head, 0, 4) === 'RIFF' && ascii(head, 8, 4) === 'WEBP'
  }
  if (mime === 'image/heic') {
    return ascii(head, 4, 4) === 'ftyp' &&
      ['heic', 'heix', 'hevc', 'hevx', 'mif1', 'msf1'].includes(ascii(head, 8, 4))
  }
  return false
}

type LaneHandle<T> = { promise: Promise<T>; detach: () => void }

/**
 * 串行排队；权限 lane 可在等待超时/取消后 detach 释放，写入 lane 禁止 detach。
 * 写入 lane 已有任务挂起超过 COMMIT_LANE_STUCK_MS 时，新请求快速失败，等待旧回执后再恢复。
 */
function enqueue<T>(lane: 'permission' | 'commit', fn: () => Promise<T>): LaneHandle<T> {
  if (lane === 'commit' && commitRunningSince !== undefined &&
      Date.now() - commitRunningSince >= COMMIT_LANE_STUCK_MS) {
    return { promise: Promise.reject(Error('COMMIT_LANE_STUCK')), detach: () => {} }
  }
  const prev = lane === 'permission' ? permissionTail : commitTail
  const run = async () => {
    if (lane === 'commit') commitRunningSince = Date.now()
    try {
      return await fn()
    } finally {
      if (lane === 'commit') commitRunningSince = undefined
    }
  }
  const next = prev.then(run, run)
  const settled = next.then(
    () => undefined,
    () => undefined,
  )
  if (lane === 'permission') permissionTail = settled
  else commitTail = settled
  return {
    promise: next,
    detach: () => {
      // 仅权限 lane 可在原生请求挂起时释放；相册写入必须等待旧回执，绝不并发写。
      if (lane === 'permission' && permissionTail === settled) permissionTail = Promise.resolve()
    },
  }
}

function guessImageExt(uri: string): string {
  try {
    const path = new URL(uri).pathname.toLowerCase()
    const match = path.match(/\.(jpg|jpeg|png|webp|heic)$/)
    if (match) return match[1] === 'jpeg' ? 'jpg' : match[1]
  } catch {
    return 'jpg'
  }
  return 'jpg'
}

/** 每次下载/复制分配唯一临时文件名，杜绝多任务或迟到清理共用同一路径。 */
function makeTempTarget(cacheDir: string, ext = 'jpg'): string {
  tempFileSeq += 1
  const safeExt = /^[a-z0-9]{2,5}$/.test(ext) ? ext : 'jpg'
  return `${cacheDir}funonline-wallpaper-${tempFileSeq}-${Date.now().toString(36)}.${safeExt}`
}

function getHeaderCaseInsensitive(
  headers: Record<string, string> | undefined,
  name: string,
): string | undefined {
  if (!headers) return undefined
  const lower = name.toLowerCase()
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === lower) return v
  }
  return undefined
}

/**
 * 主动取消指定资源的进行中保存任务（E07）。
 * 若已交由系统相册写入（`Library.Asset.create`）则不强行中断系统回执；
 * 若处于权限等待或远端下载阶段，立即中止下载、清理临时文件并解除去重占位。
 */
export function cancelSave(src: SaveSource): void {
  const entry = pending.get(sourceKey(src))
  if (entry) entry.cancel()
}

/**
 * 保存本地打包壁纸或远端 HTTPS 壁纸至系统相册。
 * 同一资源进行中任务自动合并去重；取消后立即允许新的重试任务启动。
 */
export function save(
  src: SaveSource,
  allowed: boolean,
  options?: SaveOptions,
): Promise<SaveResult> {
  if (allowed !== true) return Promise.resolve('restricted')
  if (options?.signal?.aborted) return Promise.resolve('canceled')

  const source = typeof src === 'number' ? null : imageHostSource(src.uri)
  if (typeof src !== 'number' && (!source || !isSourceSaveAllowed(source))) {
    return Promise.resolve('restricted')
  }
  const key = sourceKey(src)
  const existing = pending.get(key)
  const signal = options?.signal
  if (existing && !existing.isCanceled()) {
    if (signal) {
      signal.addEventListener('abort', existing.cancel, { once: true })
      void existing.promise.then(() => signal.removeEventListener('abort', existing.cancel))
    }
    return existing.promise
  }

  let committed = false
  let stopped: SaveResult | undefined
  let cancelDownload: (() => void) | undefined
  let notify: () => void
  const interrupted = new Promise<never>((_, reject) => {
    notify = () => reject(Error('SAVE_INTERRUPTED'))
  })
  const stop = (reason: SaveResult) => {
    if (committed || stopped) return
    stopped = reason
    pending.delete(key)
    notify()
    cancelDownload?.()
  }
  const cancel = () => stop('canceled')
  const timeout = options?.timeoutMs
  const budget = setTimeout(() => stop('timeout'),
    timeout && Number.isFinite(timeout) && timeout > 0 ? timeout : DEFAULT_SAVE_TIMEOUT_MS)
  const unsubscribe = subscribeSourceRights((changed, disabled) => {
    if (changed === source && disabled) stop('restricted')
  })
  signal?.addEventListener('abort', cancel, { once: true })

  // 只有真正进入相册接口才不可取消，排队时仍要接受撤回和超时。
  const guard = () => {
    if (source && !isSourceSaveAllowed(source)) stop('restricted')
    if (stopped) throw Error('SAVE_INTERRUPTED')
  }
  const wait = <T>(work: Promise<T>) => Promise.race([work, interrupted])

  const run = async (): Promise<SaveResult> => {
    try {
      const library = await wait(import('expo-media-library'))
      guard()
      const commit = (uri: string) => wait(enqueue('commit', async () => {
        guard()
        committed = true
        clearTimeout(budget)
        await library.Asset.create(uri)
        return 'saved' as const
      }).promise)

      if (Platform.OS === 'ios' || (Platform.OS === 'android' && Number(Platform.Version) < 29)) {
        const permissionTask = enqueue('permission', async () => {
          guard()
          return library.requestPermissionsAsync(true)
        })
        let permission
        try {
          permission = await wait(permissionTask.promise)
        } catch (error) {
          if (stopped) permissionTask.detach()
          throw error
        }
        if (!permission.granted) return 'denied'
      }
      guard()
      const asset = typeof src === 'number' ? await wait(Asset.fromModule(src).downloadAsync()) : null
      const uri = asset?.localUri
      if (uri?.startsWith('file:///') && !uri.startsWith('file:///android_res/')) {
        return await commit(uri)
      }

      const fs = await wait(import('expo-file-system/legacy'))
      guard()
      if (!fs.cacheDirectory) throw Error('CACHE_UNAVAILABLE')
      const target = makeTempTarget(fs.cacheDirectory, typeof src === 'number' ? asset?.type : guessImageExt(src.uri))
      const cleanup = () => fs.deleteAsync(target, { idempotent: true }).catch(() => recordFault('photoCleanup'))
      // 原生复制或下载可能忽略中止，在其迟到完成时再次清理本任务独占的文件。
      const stage = <T>(work: Promise<T>) => {
        const lateCleanup = () => { if (stopped) void cleanup() }
        void work.then(lateCleanup, lateCleanup)
        return wait(work)
      }
      try {
        if (typeof src === 'number') {
          if (Platform.OS !== 'android' || !uri || !/^[a-z0-9_]+$/.test(uri) ||
              !asset || !/^(jpg|jpeg|png)$/.test(asset.type)) throw Error('UNSUPPORTED_RESOURCE')
          await stage(fs.copyAsync({ from: uri, to: target }))
        } else {
          const download = fs.createDownloadResumable(src.uri, target)
          cancelDownload = () => {
            void download.cancelAsync().catch(() => recordFault('photoCleanup'))
          }
          const res = await stage(download.downloadAsync())
          cancelDownload = undefined
          if (!res || res.uri !== target || !Number.isInteger(res.status) || res.status < 200 || res.status >= 300) {
            throw Error('INVALID_DOWNLOAD')
          }
          const rawMime = getHeaderCaseInsensitive(res.headers, 'content-type')?.split(';')[0].trim().toLowerCase()
          const mime = rawMime === 'image/jpg' ? 'image/jpeg' : rawMime
          if (!mime || !/^image\/(jpeg|png|webp|heic)$/.test(mime)) return 'unsupported'
          const declared = getHeaderCaseInsensitive(res.headers, 'content-length')
          if (declared !== undefined && (!/^\d+$/.test(declared) || Number(declared) <= 0 ||
              Number(declared) > MAX_SAVE_IMAGE_BYTES)) return 'unsupported'
          const info = await wait(fs.getInfoAsync(target))
          if (!info.exists || !Number.isSafeInteger(info.size) || info.size <= 0 ||
              info.size > MAX_SAVE_IMAGE_BYTES) return 'unsupported'
          const head = await wait(fs.readAsStringAsync(target, {
            encoding: 'base64',
            position: 0,
            length: 16,
          }))
          if (!matchesImageMagic(mime, head)) return 'unsupported'
        }
        return await commit(target)
      } finally {
        await cleanup()
      }
    } catch (error) {
      if (stopped) return stopped
      if (error instanceof Error && error.message === 'COMMIT_LANE_STUCK') return 'timeout'
      recordFault('photoWrite')
      return 'saveError'
    } finally {
      clearTimeout(budget)
      unsubscribe()
      signal?.removeEventListener('abort', cancel)
      if (pending.get(key)?.cancel === cancel) pending.delete(key)
    }
  }

  const promise = run()
  pending.set(key, { promise, cancel, isCanceled: () => Boolean(stopped) })
  return promise
}
