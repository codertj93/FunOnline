/**
 * Android 应用内检查更新模块（直连蒲公英公开下载页解析最新版本号与更新说明）
 *
 * 合规与隐私约束：
 * 1. 绝不在客户端代码或仓库中内置任何 API Key / Token，仅通过 HTTPS 访问公开下载短链；
 * 2. 严格限定允许访问的主机名（www.pgyer.com）与 8 秒超时，解析失败或断网优雅返回错误态；
 * 3. 版本比较与 HTML 解析均为纯函数，便于单元测试覆盖边界情况。
 */
import Constants from 'expo-constants'
import { Linking, Platform } from 'react-native'

export const DEFAULT_DOWNLOAD_URL = 'https://www.pgyer.com/suishenhuabao'

export type ReleaseInfo = {
  version: string
  build: number
  sizeText?: string
  description?: string
  downloadUrl: string
}

export type UpdateCheckResult =
  | { status: 'available'; current: { version: string; build: number }; latest: ReleaseInfo }
  | { status: 'upToDate'; current: { version: string; build: number }; latest: ReleaseInfo }
  | { status: 'unsupported' }
  | { status: 'error'; reason: 'network' | 'parse' | 'host' }

/** 仅允许 HTTPS 且主机为 www.pgyer.com 的受信任更新页地址。 */
export function isAllowedUpdateUrl(raw: string): boolean {
  try {
    const u = new URL(raw)
    return u.protocol === 'https:' && u.host === 'www.pgyer.com'
  } catch {
    return false
  }
}

/** 语义化版本号（如 0.1.0）与构建号组合比较：remote > current 返回正数。 */
export function compareReleases(
  current: { version: string; build: number },
  remote: { version: string; build: number },
): number {
  const a = current.version.split('.').map((n) => Number.parseInt(n, 10) || 0)
  const b = remote.version.split('.').map((n) => Number.parseInt(n, 10) || 0)
  const len = Math.max(a.length, b.length)
  for (let i = 0; i < len; i++) {
    const diff = (b[i] ?? 0) - (a[i] ?? 0)
    if (diff !== 0) return diff
  }
  return remote.build - current.build
}

function decodeHtml(raw: string): string {
  return raw
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, ' ')
    .trim()
}

/** 从蒲公英公开下载页 HTML 中提取最新版本号、构建号、大小与更新说明。 */
export function parsePgyerRelease(
  html: string,
  downloadUrl: string,
): ReleaseInfo | null {
  const verMatch =
    html.match(/版本：\s*([0-9]+(?:\.[0-9]+)*)\s*\(\s*build\s*(\d+)\s*\)/i) ??
    html.match(/版本：\s*([0-9]+(?:\.[0-9]+)*)/i)
  if (!verMatch) return null
  const version = verMatch[1]
  let build = verMatch[2] ? Number.parseInt(verMatch[2], 10) : 0
  if (!build) {
    const bMatch = html.match(/Build\s*(\d+)/i)
    if (bMatch) build = Number.parseInt(bMatch[1], 10) || 0
  }
  const sizeMatch = html.match(/大小：\s*([^<\n]+)/)
  const descMatch = html.match(
    /<div[^>]*class="[^"]*update-description[^"]*"[^>]*>([\s\S]*?)<\/div>/i,
  )
  return {
    version,
    build,
    sizeText: sizeMatch ? decodeHtml(sizeMatch[1]) : undefined,
    description: descMatch ? decodeHtml(descMatch[1]) : undefined,
    downloadUrl,
  }
}

/** 读取当前安装包声明的版本与构建号。 */
export function getCurrentAndroidRelease(): {
  version: string
  build: number
  downloadUrl: string
} {
  const extra = (Constants.expoConfig?.extra ?? {}) as {
    androidBuild?: number
    androidDownloadUrl?: string
  }
  const version = Constants.expoConfig?.version ?? '0.1.0'
  const build =
    typeof extra.androidBuild === 'number' && Number.isFinite(extra.androidBuild)
      ? extra.androidBuild
      : 1
  const downloadUrl =
    typeof extra.androidDownloadUrl === 'string' &&
    isAllowedUpdateUrl(extra.androidDownloadUrl)
      ? extra.androidDownloadUrl
      : DEFAULT_DOWNLOAD_URL
  return { version, build, downloadUrl }
}

/** 执行在线检查更新（仅 Android 端生效；iOS 返回 unsupported）。 */
export async function checkAndroidUpdate(): Promise<UpdateCheckResult> {
  if (Platform.OS !== 'android') return { status: 'unsupported' }
  const current = getCurrentAndroidRelease()
  if (!isAllowedUpdateUrl(current.downloadUrl)) {
    return { status: 'error', reason: 'host' }
  }
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 8000)
  try {
    const res = await fetch(current.downloadUrl, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Linux; Android 14) FunOnline',
        'Cache-Control': 'no-cache',
      },
      signal: controller.signal,
    })
    if (!res.ok) return { status: 'error', reason: 'network' }
    const html = await res.text()
    const latest = parsePgyerRelease(html, current.downloadUrl)
    if (!latest) return { status: 'error', reason: 'parse' }
    const cmp = compareReleases(current, latest)
    return cmp > 0
      ? { status: 'available', current, latest }
      : { status: 'upToDate', current, latest }
  } catch {
    return { status: 'error', reason: 'network' }
  } finally {
    clearTimeout(timer)
  }
}

/** 通过系统浏览器打开受信任的 APK 分发下载页。 */
export async function openUpdateDownload(url: string): Promise<boolean> {
  if (!isAllowedUpdateUrl(url)) return false
  try {
    await Linking.openURL(url)
    return true
  } catch {
    return false
  }
}
