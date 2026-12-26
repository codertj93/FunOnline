/**
 * 壁纸保存至系统相册适配器（W3 · 最小权限与去重串行队列）
 *
 * 权限与并发策略：
 * - 先校验作品 save 许可，受限作品不触发任何权限弹窗与磁盘写入；
 * - 同一资源并发点击合并为同一 Promise 任务，不同资源按 tail 队列串行写入避免相册锁冲突；
 * - 支持内置静态资源编号与远端 HTTPS 壁纸下载落盘后保存，临时缓存文件无论成败均在 finally 清理；
 * - iOS 仅请求 addOnly 写入权限，Android API 29+ 通过 MediaStore 直接写入，不申请多余相册读权限。
 */
import { recordFault } from '@/platform/diagnostics'
import { Asset } from 'expo-asset'
import { Platform } from 'react-native'

type Result = 'saved' | 'denied' | 'restricted' | 'saveError'
export type SaveSource = number | { uri: string }

const pending = new Map<string, Promise<Result>>()
let tail: Promise<unknown> = Promise.resolve()

function sourceKey(src: SaveSource): string {
  return typeof src === 'number' ? `asset:${src}` : `uri:${src.uri}`
}

/**
 * 对同一图片合并并发操作，跨图片串行写入以避免系统授权弹窗竞争。
 * @param src 本地打包的图片模块编号，或已校验的远端 HTTPS 原图地址。
 * @param allowed 当前作品的保存许可。
 * @returns 仅在系统相册确认后返回保存成功。
 */
export function save(src: SaveSource, allowed: boolean): Promise<Result> {
  if (allowed !== true) return Promise.resolve('restricted')
  const key = sourceKey(src)
  const existing = pending.get(key)
  if (existing) return existing
  const task = tail.then(() => write(src)).finally(() => pending.delete(key))
  pending.set(key, task)
  tail = task
  return task
}

function isSafeHttpsImage(raw: string): boolean {
  try {
    const parsed = new URL(raw)
    return parsed.protocol === 'https:' && !parsed.username && !parsed.password
  } catch {
    return false
  }
}

async function write(src: SaveSource): Promise<Result> {
  try {
    // 受限内容和只浏览的用户无需初始化相册模块。
    const Library = await import('expo-media-library')
    if (
      Platform.OS === 'ios' ||
      (Platform.OS === 'android' && Number(Platform.Version) < 29)
    ) {
      const permission = await Library.requestPermissionsAsync(true)
      if (!permission.granted) return 'denied'
    }

    if (typeof src !== 'number') {
      if (!isSafeHttpsImage(src.uri)) throw Error('UNSUPPORTED_REMOTE_URI')
      const fs = await import('expo-file-system/legacy')
      if (!fs.cacheDirectory) throw Error('CACHE_UNAVAILABLE')
      // 串行写入队列独占此临时缓存位，下载完成后写入系统相册并在 finally 彻底清理。
      const target = fs.cacheDirectory + 'funonline-wallpaper-remote.jpg'
      try {
        const res = await fs.downloadAsync(src.uri, target)
        if (res.status < 200 || res.status >= 300) throw Error('REMOTE_HTTP_ERROR')
        await Library.Asset.create(res.uri)
      } finally {
        await fs
          .deleteAsync(target, { idempotent: true })
          .catch(() => recordFault('photoCleanup'))
      }
      return 'saved'
    }

    const asset = await Asset.fromModule(src).downloadAsync()
    const uri = asset.localUri
    if (uri?.startsWith('file:///') && !uri.startsWith('file:///android_res/')) {
      await Library.Asset.create(uri)
    } else {
      // Android 独立包的 drawable 名不是路径。只接受内置图片标识，禁止远端 URL 和路径穿越。
      if (Platform.OS !== 'android' || !uri || !/^[a-z0-9_]+$/.test(uri) ||
          !/^(jpg|jpeg|png)$/.test(asset.type)) throw Error('UNSUPPORTED_RESOURCE')
      const fs = await import('expo-file-system/legacy')
      if (!fs.cacheDirectory) throw Error('CACHE_UNAVAILABLE')
      // 写入队列串行独占此缓存位。中断留下的文件在下次复制时被覆盖。
      const target = fs.cacheDirectory + 'funonline-wallpaper.' + asset.type
      try {
        await fs.copyAsync({ from: uri, to: target })
        await Library.Asset.create(target)
      } finally {
        // 系统回执与缓存清理分开计数，避免清理失败导致用户重复保存。
        await fs.deleteAsync(target, { idempotent: true }).catch(() => recordFault('photoCleanup'))
      }
    }
    return 'saved'
  } catch {
    recordFault('photoWrite')
    return 'saveError'
  }
}
