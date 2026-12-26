/**
 * 随笔配图封面选择与拍照适配器（src/platform/pickCoverImage.ts）
 *
 * 权限与存储边界：
 * - 从相册选图：调用 expo-image-picker（iOS 使用 PHPickerViewController，Android 使用系统 Photo Picker），
 *   零相册全局读权限申请；
 * - 拍照：仅在用户主动点按「拍照」时按需请求相机权限，未授权或模拟器无相机硬件时优雅返回状态提示；
 * - 持久化：选定或拍摄的图片均拷贝至应用私有目录（documentDirectory/funonline-note-covers/），
 *   不依赖系统临时缓存，随笔删除或更换封面时同步清理旧副本。
 */
import * as ImagePicker from 'expo-image-picker'
import * as FileSystem from 'expo-file-system/legacy'
import { recordFault } from '@/platform/diagnostics'

const NOTE_COVER_DIR = 'funonline-note-covers'

export type PickCoverResult =
  | { status: 'picked'; uri: string }
  | { status: 'canceled' }
  | { status: 'denied' }
  | { status: 'unavailable' }
  | { status: 'error' }

async function ensureNoteCoverDir(): Promise<string> {
  const base = FileSystem.documentDirectory
  if (!base) throw Error('DOCUMENT_DIR_UNAVAILABLE')
  const dir = `${base}${NOTE_COVER_DIR}/`
  const info = await FileSystem.getInfoAsync(dir)
  if (!info.exists) {
    await FileSystem.makeDirectoryAsync(dir, { intermediates: true })
  }
  return dir
}

function guessImageExt(uri: string, mimeType?: string): string {
  const mime = mimeType?.toLowerCase() ?? ''
  if (mime.includes('png')) return 'png'
  if (mime.includes('webp')) return 'webp'
  const clean = uri.split('?')[0].toLowerCase()
  if (clean.endsWith('.png')) return 'png'
  if (clean.endsWith('.webp')) return 'webp'
  return 'jpg'
}

async function persistPickedAsset(asset: {
  uri: string
  mimeType?: string
}): Promise<string> {
  const dir = await ensureNoteCoverDir()
  const ext = guessImageExt(asset.uri, asset.mimeType)
  const name = `cover_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}.${ext}`
  const target = `${dir}${name}`
  await FileSystem.copyAsync({ from: asset.uri, to: target })
  return target
}

/** 从系统相册选择一张图片作为随笔封面（零全局相册读权限）。 */
export async function pickCoverFromGallery(): Promise<PickCoverResult> {
  try {
    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      aspect: [3, 2],
      quality: 0.86,
    })
    if (res.canceled || !res.assets?.length) return { status: 'canceled' }
    const saved = await persistPickedAsset(res.assets[0])
    return { status: 'picked', uri: saved }
  } catch {
    recordFault('photoWrite')
    return { status: 'error' }
  }
}

/** 调用系统相机拍照作为随笔封面（仅主动点按时请求相机权限，无硬件自动降级）。 */
export async function pickCoverFromCamera(): Promise<PickCoverResult> {
  try {
    const perm = await ImagePicker.requestCameraPermissionsAsync()
    if (!perm.granted) return { status: 'denied' }
    const res = await ImagePicker.launchCameraAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      aspect: [3, 2],
      quality: 0.86,
    })
    if (res.canceled || !res.assets?.length) return { status: 'canceled' }
    const saved = await persistPickedAsset(res.assets[0])
    return { status: 'picked', uri: saved }
  } catch (err) {
    const msg = err instanceof Error ? err.message.toLowerCase() : ''
    if (
      msg.includes('camera') ||
      msg.includes('simulator') ||
      msg.includes('unavailable') ||
      msg.includes('not available')
    ) {
      return { status: 'unavailable' }
    }
    recordFault('photoWrite')
    return { status: 'error' }
  }
}

/** 仅清理位于应用私有随笔封面目录内的自定义图片文件。 */
export async function deleteNoteCoverFile(
  uri: string | undefined,
): Promise<void> {
  if (!uri || !uri.includes(`/${NOTE_COVER_DIR}/`)) return
  await FileSystem.deleteAsync(uri, { idempotent: true }).catch(() => {
    recordFault('photoCleanup')
  })
}
