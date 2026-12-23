/**
 * 壁纸保存至系统相册适配器（W3 · 最小权限与去重串行队列）
 *
 * 权限与并发策略：
 * - 先校验作品 save 许可，受限作品不触发任何权限弹窗与磁盘写入；
 * - 同一资源并发点击合并为同一 Promise 任务，不同资源按 tail 队列串行写入避免相册锁冲突；
 * - iOS 仅请求 addOnly 写入权限，Android API 29+ 通过 MediaStore 直接写入，不申请多余相册读权限。
 */
import { recordFault } from '@/platform/diagnostics'
import { Asset } from 'expo-asset'
import { Platform } from 'react-native'

type Result = 'saved' | 'denied' | 'restricted' | 'saveError'
const pending = new Map<number, Promise<Result>>()
let tail: Promise<unknown> = Promise.resolve()

/**
 * 对同一图片合并并发操作，跨图片串行写入以避免系统授权弹窗竞争。
 * @param src 本地打包的图片模块编号。
 * @param allowed 当前作品的保存许可。
 * @returns 仅在系统相册确认后返回保存成功。
 */
export function save(src: number, allowed: boolean): Promise<Result> {
  if (allowed !== true) return Promise.resolve('restricted')
  const existing = pending.get(src)
  if (existing) return existing
  const task = tail.then(() => write(src)).finally(() => pending.delete(src))
  pending.set(src, task)
  tail = task
  return task
}

async function write(src: number): Promise<Result> {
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
