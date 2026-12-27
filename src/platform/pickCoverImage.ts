/**
 * 随笔配图封面选择与拍照适配器（src/platform/pickCoverImage.ts）
 *
 * 权限与存储边界：
 * - 从相册选图：调用 expo-image-picker（iOS 使用 PHPickerViewController，Android 使用系统 Photo Picker），
 *   零相册全局读权限申请；
 * - 拍照：仅在用户主动点按「拍照」时按需请求相机权限，未授权或模拟器无相机硬件时优雅返回状态提示；
 * - 体积与归属守卫（E02 / E16）：单张封面严格限制在 20 MB 以内；拷贝至应用私有目录
 *   （documentDirectory/funonline-note-covers/）；删除时校验私有目录归属、拒绝路径穿越，
 *   并通过 keepIfReferenced 回调拒绝删除仍被已保存随笔或持久化草稿引用的文件。
 */
import * as ImagePicker from 'expo-image-picker'
import * as FileSystem from 'expo-file-system/legacy'
import { recordFault } from '@/platform/diagnostics'

const NOTE_COVER_DIR = 'funonline-note-covers'
/** 随笔自定义封面体积上限：20 MB，防止超大图片导致 OOM 或磁盘占满（E16）。 */
export const MAX_COVER_BYTES = 20 * 1024 * 1024

export type PickCoverResult =
  | { status: 'picked'; uri: string }
  | { status: 'canceled' }
  | { status: 'denied' }
  | { status: 'unavailable' }
  | { status: 'tooLarge' }
  | { status: 'error' }

/**
 * 严格校验文件 URI 是否归属于应用私有随笔封面目录（E16）。
 * - 优先匹配当前沙盒 `${documentDirectory}funonline-note-covers/<filename>`；
 * - 同时兼容旧绝对路径（如升级或旧记录中的 `file://.../funonline-note-covers/<filename>`）；
 * - 一律拒绝非 file://、路径穿越（.. / 编码穿越）、反斜杠、空字节、查询串或子目录逃逸。
 */
export function isOwnedNoteCoverUri(
  uri: string | undefined,
  documentDirectory: string | null | undefined = FileSystem.documentDirectory,
): boolean {
  if (!uri || !uri.startsWith('file:///') || /%00|%25/i.test(uri)) return false
  if (
    uri.includes('..') ||
    uri.includes('\\') ||
    uri.includes('\0') ||
    uri.includes('?') ||
    uri.includes('#')
  ) {
    return false
  }
  const lower = uri.toLowerCase()
  if (lower.includes('%2e') || lower.includes('%2f') || lower.includes('%5c')) {
    return false
  }
  if (documentDirectory) {
    const normalizedBase = documentDirectory.endsWith('/')
      ? documentDirectory
      : `${documentDirectory}/`
    const ownedPrefix = `${normalizedBase}${NOTE_COVER_DIR}/`
    if (uri.startsWith(ownedPrefix)) {
      const fileName = uri.slice(ownedPrefix.length)
      return fileName.length > 0 && !fileName.includes('/')
    }
  }
  const marker = `/${NOTE_COVER_DIR}/`
  const markerIdx = uri.lastIndexOf(marker)
  if (markerIdx < 'file://'.length || !/\/(Documents|files)$/.test(uri.slice(0, markerIdx))) return false
  const fileName = uri.slice(markerIdx + marker.length)
  return fileName.length > 0 && !fileName.includes('/')
}

async function ensureNoteCoverDir(): Promise<string> {
  const base = FileSystem.documentDirectory
  if (!base) throw Error('DOCUMENT_DIR_UNAVAILABLE')
  const normalizedBase = base.endsWith('/') ? base : `${base}/`
  const dir = `${normalizedBase}${NOTE_COVER_DIR}/`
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

class CoverTooLargeError extends Error {
  constructor() {
    super('COVER_TOO_LARGE')
  }
}

async function persistPickedAsset(asset: {
  uri: string
  mimeType?: string
  fileSize?: number
}): Promise<string> {
  if (typeof asset.fileSize === 'number' && asset.fileSize > MAX_COVER_BYTES) {
    throw new CoverTooLargeError()
  }
  // 某些系统选择器不返回 fileSize，拷贝前尝试探测源文件体积
  const srcInfo = await FileSystem.getInfoAsync(asset.uri).catch(() => null)
  if (
    srcInfo &&
    srcInfo.exists &&
    typeof srcInfo.size === 'number' &&
    srcInfo.size > MAX_COVER_BYTES
  ) {
    throw new CoverTooLargeError()
  }
  const dir = await ensureNoteCoverDir()
  const ext = guessImageExt(asset.uri, asset.mimeType)
  const name = `cover_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}.${ext}`
  const target = `${dir}${name}`
  try {
    await FileSystem.copyAsync({ from: asset.uri, to: target })
    const info = await FileSystem.getInfoAsync(target)
    if (!info.exists || !Number.isSafeInteger(info.size) || info.size <= 0) {
      throw Error('INVALID_COVER_SIZE')
    }
    if (info.size > MAX_COVER_BYTES) throw new CoverTooLargeError()
    return target
  } catch (error) {
    // 复制中断和统计失败都可能留下半个文件，只有本次新建的目标允许清理。
    await FileSystem.deleteAsync(target, { idempotent: true }).catch(() => recordFault('photoCleanup'))
    throw error
  }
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
  } catch (err) {
    if (err instanceof CoverTooLargeError) return { status: 'tooLarge' }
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
    if (err instanceof CoverTooLargeError) return { status: 'tooLarge' }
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

export type DeleteNoteCoverOptions = {
  /** 删除前检查该路径是否仍被有效随笔或草稿引用；返回 true 时拒绝删除。 */
  keepIfReferenced?: (uri: string) => boolean
}

/**
 * 仅清理位于应用私有随笔封面目录内、且不再被引用的自定义图片文件（E02 / E16）。
 * @returns 实际执行删除并成功时返回 true；越界、仍被引用或删除失败返回 false。
 */
export async function deleteNoteCoverFile(
  uri: string | undefined,
  options?: DeleteNoteCoverOptions,
): Promise<boolean> {
  const root = FileSystem.documentDirectory
  if (!uri || !root || !uri.startsWith(root.replace(/\/?$/, '/')) || !isOwnedNoteCoverUri(uri, root)) {
    return false
  }
  if (!options?.keepIfReferenced || options.keepIfReferenced(uri)) {
    return false
  }
  try {
    await FileSystem.deleteAsync(uri, { idempotent: true })
    return true
  } catch {
    recordFault('photoCleanup')
    return false
  }
}
