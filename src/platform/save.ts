/**
 * 壁纸保存至系统相册适配器（W3 · 最小权限与去重串行队列）
 *
 * 权限与并发策略：
 * - 先校验作品 save 许可，受限作品不触发任何权限弹窗与磁盘写入；
 * - 同一资源并发点击合并为同一 Promise 任务，不同资源按 tail 队列串行写入避免相册锁冲突；
 * - iOS 仅请求 addOnly 写入权限，Android API 29+ 通过 MediaStore 直接写入，不申请多余相册读权限。
 */
import { Asset } from 'expo-asset'
import * as Library from 'expo-media-library'
import { Platform } from 'react-native'

type Result = 'saved' | 'denied' | 'restricted' | 'saveError'
const pending = new Map<number, Promise<Result>>()
let tail: Promise<unknown> = Promise.resolve()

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
    if (
      Platform.OS === 'ios' ||
      (Platform.OS === 'android' && Number(Platform.Version) < 29)
    ) {
      const permission = await Library.requestPermissionsAsync(true)
      if (!permission.granted) return 'denied'
    }
    const asset = await Asset.fromModule(src).downloadAsync()
    if (!asset.localUri?.startsWith('file://')) return 'saveError'
    await Library.Asset.create(asset.localUri)
    return 'saved'
  } catch {
    return 'saveError'
  }
}
