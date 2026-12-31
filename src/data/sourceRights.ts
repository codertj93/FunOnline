/** 共享来源权限。候选包和未知变体默认关闭未经核实的远端保存，旧缓存也须重新判定。 */
import Constants from 'expo-constants'

export type LiveSourceKey =
  | 'bing'
  | 'picsum'
  | 'toodaylab'
  | 'ifanr'
  | 'sspai'
  | 'hitokoto'
  | 'audius'
  | 'nasa'
  | 'blender'
  | 'peertube'
  | 'sepiasearch'

export type SourceRightEntry = {
  /** 数据源中文展示名称 */
  label: string
  /** 是否允许应用内预览展示 */
  preview: boolean
  /** 客户端是否允许保存至系统相册（仅代表客户端开关，仍受撤回开关与发布前授权核验约束） */
  save: boolean
  /** 是否允许在线流式播放 */
  stream: boolean
  /** 是否允许后台播放（内测阶段统一关闭，E15/E18） */
  background: boolean
  /** 是否支持运行期快速撤回关闭 */
  withdrawable: boolean
  /** 是否已完成正式公开发布的独立商用授权签收 */
  verified: boolean
}

/**
 * 逐源权利矩阵（E18）：
 * 明确标注每个开放数据源的展示、保存、流播、后台、撤回与正式授权核验状态，
 * 作为客户端能力门禁与发布前合规审计的唯一清单。
 */
export const SOURCE_RIGHTS: Readonly<Record<LiveSourceKey, Readonly<SourceRightEntry>>> = Object.freeze({
  bing: Object.freeze({
    label: 'Bing 每日一图',
    preview: true,
    save: true,
    stream: false,
    background: false,
    withdrawable: true,
    verified: false,
  }),
  picsum: Object.freeze({
    label: 'Picsum · Unsplash',
    preview: true,
    save: true,
    stream: false,
    background: false,
    withdrawable: true,
    verified: false,
  }),
  toodaylab: Object.freeze({
    label: '理想生活实验室',
    preview: true,
    save: false,
    stream: false,
    background: false,
    withdrawable: true,
    verified: false,
  }),
  ifanr: Object.freeze({
    label: '爱范儿',
    preview: true,
    save: false,
    stream: false,
    background: false,
    withdrawable: true,
    verified: false,
  }),
  sspai: Object.freeze({
    label: '少数派',
    preview: true,
    save: false,
    stream: false,
    background: false,
    withdrawable: true,
    verified: false,
  }),
  hitokoto: Object.freeze({
    label: '一言',
    preview: true,
    save: false,
    stream: false,
    background: false,
    withdrawable: true,
    verified: false,
  }),
  audius: Object.freeze({
    label: 'Audius 开放音乐',
    preview: true,
    save: false,
    stream: true,
    background: false,
    withdrawable: true,
    verified: false,
  }),
  nasa: Object.freeze({
    label: 'NASA 开放影像馆',
    preview: true,
    save: false,
    stream: true,
    background: false,
    withdrawable: true,
    verified: true,
  }),
  blender: Object.freeze({
    label: 'Blender 开源动画馆',
    preview: true,
    save: false,
    stream: true,
    background: false,
    withdrawable: true,
    verified: false,
  }),
  peertube: Object.freeze({
    label: 'PeerTube 开放短片',
    preview: true,
    save: false,
    stream: true,
    background: false,
    withdrawable: true,
    verified: false,
  }),
  sepiasearch: Object.freeze({
    label: 'SepiaSearch 开放索引',
    preview: true,
    save: false,
    stream: true,
    background: false,
    withdrawable: true,
    verified: false,
  }),
})

/** 运行期撤回/禁用源集合（用于 E18 撤回演练与紧急下线）。 */
const disabledSources = new Set<LiveSourceKey>()

/** 设置单个数据源的运行期禁用/撤回状态；禁用后不再拉取该源且其壁纸 save 置为 false。 */
export function setSourceDisabled(source: LiveSourceKey, disabled: boolean): void {
  if (disabledSources.has(source) === disabled) return
  if (disabled) disabledSources.add(source)
  else disabledSources.delete(source)
  for (const listener of listeners) listener(source, disabled)
}

/** 查询指定数据源当前是否处于撤回/禁用状态。 */
export function isSourceDisabled(source: LiveSourceKey): boolean {
  return disabledSources.has(source)
}

/** 重置全部运行期禁用状态（仅用于测试隔离或演练恢复）。 */
export function resetDisabledSources(): void {
  for (const source of disabledSources) setSourceDisabled(source, false)
}

/** 判断指定数据源当前是否允许客户端保存原图（权利矩阵允许且未被撤回）。 */
export function isSourceSaveAllowed(source: LiveSourceKey): boolean {
  const rights = SOURCE_RIGHTS[source]
  return Boolean(rights?.save && rights.preview && !disabledSources.has(source) &&
    (rights.verified || Constants.expoConfig?.extra?.variant === 'development'))
}

/** 根据远端壁纸稳定 ID 反推所属数据源键，用于缓存恢复与实时撤回兜底。 */
export function photoSourceKey(photoId: string): LiveSourceKey | null {
  if (photoId.startsWith('live_bing_')) return 'bing'
  if (photoId.startsWith('live_picsum_')) return 'picsum'
  return null
}

const listeners = new Set<(source: LiveSourceKey, disabled: boolean) => void>()

/** 让目录、下载和播放同时响应撤回，避免只在下一批网络拉取时生效。 */
export function subscribeSourceRights(listener: (source: LiveSourceKey, disabled: boolean) => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

/** 对照稳定来源前缀，拒绝未登记的远端来源。 */
export function canDisplay(id: string): boolean {
  if (!id.startsWith('live_')) return true
  const source = id.split('_', 2)[1] as LiveSourceKey
  return SOURCE_RIGHTS[source]?.preview === true && !disabledSources.has(source)
}

/** 原图只能来自对应的已知主机，不能借用另一来源的保存许可。 */
export function imageHostSource(uri: string): LiveSourceKey | null {
  try {
    const url = new URL(uri)
    if (url.protocol !== 'https:' || url.username || url.password) return null
    if (url.host === 'picsum.photos') return 'picsum'
    if (url.host === 'www.bing.com' || url.host === 'cn.bing.com') return 'bing'
  } catch {
    return null
  }
  return null
}
