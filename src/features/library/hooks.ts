/**
 * 「我的」与「我的收藏」共享目录聚合与条目打开 Hook（src/features/library/hooks.ts）
 *
 * 合并当日实时活数据、远端收藏快照、个人随笔与本机导入音频，
 * 并确保从混排列表预览图片或播放音频时，队列仅包含同类型可用条目。
 */
import { router } from 'expo-router'
import { tracks } from '@/data/catalog'
import { type Entry, type Kind } from '@/data/library'
import { useLiveArticles, useLivePhotos } from '@/data/live'
import { useLocalTracks, useRemoteTracks } from '@/data/localTracks'
import { useLocalNotes } from '@/data/notes'
import { play } from '@/platform/player'
import { usePhotoOrigin } from '../photoOrigin'

export const libraryKinds: Kind[] = ['photos', 'articles', 'tracks']

/** 按类型返回当前全部可见作品（含实时活数据、收藏快照、本机随笔与导入音频）。 */
export function useVisibleCatalog() {
  const livePhotos = useLivePhotos(true)
  const liveArticles = useLiveArticles(true)
  const localTracks = useLocalTracks()
  const remoteTracks = useRemoteTracks()
  const localNotes = useLocalNotes()
  return (kind: Kind) => {
    if (kind === 'photos') return livePhotos
    if (kind === 'articles') {
      return [...localNotes, ...liveArticles]
    }
    const seen = new Set<string>()
    return [...localTracks, ...remoteTracks, ...tracks].filter((t) => {
      if (seen.has(t.id)) return false
      seen.add(t.id)
      return true
    })
  }
}

/** 混排时预览与播放只能使用同一类型的可用结果。 */
export function useOpenEntry(entries: Entry[]) {
  const origin = usePhotoOrigin()
  function open({ kind, id }: Entry) {
    const ids = entries.filter((e) => e.kind === kind).map((e) => e.id)
    if (!ids.includes(id)) return
    if (kind === 'photos') origin.open(id, ids)
    if (kind === 'articles')
      router.push({ pathname: '/library/article/[id]', params: { id } })
    if (kind === 'tracks') {
      play(ids, ids.indexOf(id))
      router.push('/player')
    }
  }
  return { open, origin }
}
