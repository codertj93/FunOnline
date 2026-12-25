/** 封面、阅读与乐库共享的选期索引。 */
import { create } from 'zustand'
/** 每期只保存稳定标识，文章与音乐的来源和权限仍由各自目录决定。 */
export const editions = [
  { photo: 'tram', article: 'tram', track: 'city-in-the-rearview' },
  { photo: 'glass', article: 'light', track: 'funky-pop' },
  { photo: 'fern', article: 'leaf', track: 'morning-light' },
  { photo: 'record', article: 'groove', track: 'bouncing' },
] as const

/** 播放快照按期号排序，再接续其余本机流行曲目。 */
export const editionTracks: string[] = [
  ...editions.map((item) => item.track),
  'retro-synths',
  'venus-2',
  'happy-dance-2',
  'saturn-1',
]

/** 选期是本次浏览状态，切换首页栏目时保留，不写入播放快照。 */
export const useIssueIndex = create<number>(() => 0)
