/**
 * P2 · 存储管理与隐私说明页（src/features/library/Storage.tsx）
 *
 * - Storage（/library/storage）：统计本机收藏、本地音乐、个人随笔、搜索记录、已读数量，
 *   以清晰范围说明替代误导性的 0 B 局部估算（PV06 / E09），提供临时图片磁盘缓存清理、
 *   搜索记录清空与无个人数据的内存异常计数复制；
 * - Privacy（/library/privacy）：明确公示匿名统计已关闭（中文徽章）、实际开放数据源查询、
 *   主动更新/外跳及最小权限与本机存储边界（E17 / PV10）。
 */
import { useEffect, useState } from 'react'
import { Text, View } from 'react-native'
import { Image } from 'expo-image'
import { useLibrary } from '@/data/library'
import { useLocalTracks } from '@/data/localTracks'
import { useLocalNotes } from '@/data/notes'
import { useVideoCatalog } from '@/data/videoSources'
import { videoCopy } from '@/features/video/copy'
import { diagnostics } from '@/platform/diagnostics'
import { clearVideoDiskCache, readVideoCacheBytes } from '@/platform/videoEngine'
import { Badge, Button, Card, Head, Page, radii, useTheme } from '@/ui'
import { dialog, toast } from '@/ui/Overlay'
import { w } from '@/ui/words'
import { back, clearHistory } from './shared'

/** 存储管理页（/library/storage） */
export function Storage() {
  const { colors, styles: s } = useTheme()
  const [busy, set] = useState(false)
  const [cleaned, setCleaned] = useState(false)
  const [videoCacheBusy, setVideoCacheBusy] = useState(false)
  const [videoCacheBytes, setVideoCacheBytes] = useState<number | null>(null)
  const { favorites, history, read } = useLibrary()
  const localTracks = useLocalTracks()
  const localNotes = useLocalNotes()
  const favoriteVideos = useVideoCatalog((st) => st.favorites)

  useEffect(() => {
    let active = true
    void readVideoCacheBytes().then((bytes) => {
      if (active) setVideoCacheBytes(bytes)
    })
    return () => {
      active = false
    }
  }, [])

  /** 清理 expo-video 临时磁盘缓存（L3）：仅清视频缓冲，不影响本地音乐、相册与收藏。 */
  async function clearVideoCache() {
    const confirmed = await dialog.confirm({
      title: videoCopy.videoCacheTitle,
      message: videoCopy.videoCacheInfo,
      confirmLabel: w.clear,
      cancelLabel: w.cancel,
      destructive: true,
    })
    if (!confirmed) return
    setVideoCacheBusy(true)
    try {
      const beforeBytes = videoCacheBytes ?? (await readVideoCacheBytes())
      const ok = await clearVideoDiskCache()
      let clearedTitle: string = videoCopy.videoCacheCleared
      if (ok) {
        const afterBytes = await readVideoCacheBytes()
        setVideoCacheBytes(afterBytes)
        const freed = Math.max(0, beforeBytes - afterBytes)
        if (freed >= 1024 * 1024) {
          clearedTitle = `${videoCopy.videoCacheCleared} · 释放 ${(freed / (1024 * 1024)).toFixed(1)} MB`
        } else if (freed >= 1024) {
          clearedTitle = `${videoCopy.videoCacheCleared} · 释放 ${Math.round(freed / 1024)} KB`
        }
      }
      toast.show({
        title: ok ? clearedTitle : w.clearFail,
        tone: ok ? 'success' : 'error',
      })
    } finally {
      setVideoCacheBusy(false)
    }
  }

  const videoCacheLabel =
    videoCacheBytes === null
      ? w.cacheScopeManaged
      : videoCacheBytes < 1024 * 1024
        ? `${Math.max(0, Math.round(videoCacheBytes / 1024))} KB`
        : `${(videoCacheBytes / (1024 * 1024)).toFixed(1)} MB`

  /** 清理 expo-image 临时磁盘缓存：不影响收藏、系统相册、随笔封面、本地音乐、SQLite 快照与当前播放。 */
  async function clearCache() {
    const confirmed = await dialog.confirm({
      title: w.cache,
      message: w.cacheInfo,
      confirmLabel: w.clear,
      cancelLabel: w.cancel,
      destructive: true,
    })
    if (!confirmed) return
    setCleaned(false)
    set(true)
    try {
      const ok = await Image.clearDiskCache()
      if (ok) setCleaned(true)
      toast.show({
        title: ok ? w.cleaned : w.clearFail,
        tone: ok ? 'success' : 'error',
      })
    } catch {
      toast.show({ title: w.clearFail, tone: 'error' })
    } finally {
      set(false)
    }
  }

  return (
    <Page>
      <Head title={w.storage} back={back} />
      <Card style={{ padding: 18, gap: 14 }}>
        <Text style={s.label}>{w.localSummary}</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
          {[
            { label: w.favoritesCount, value: favorites.length },
            { label: videoCopy.savedVideosCount, value: favoriteVideos.length },
            { label: w.localMusicCount, value: localTracks.length },
            { label: w.localNotesCount, value: localNotes.length },
            { label: w.historyCount, value: history.length },
            { label: w.readCount, value: read.length },
          ].map((metric) => (
            <View
              key={metric.label}
              style={{
                flex: 1,
                minWidth: 92,
                paddingVertical: 12,
                paddingHorizontal: 10,
                borderRadius: radii.chip,
                borderCurve: 'continuous',
                backgroundColor: colors.paper,
                alignItems: 'center',
                gap: 4,
              }}
            >
              <Text
                style={[
                  s.title,
                  { color: colors.green, fontVariant: ['tabular-nums'] },
                ]}
              >
                {metric.value}
              </Text>
              <Text style={s.caption}>{metric.label}</Text>
            </View>
          ))}
        </View>
      </Card>
      <Card style={{ padding: 18, gap: 12 }}>
        <View style={[s.spread, { flexWrap: 'wrap' }]}>
          <Text style={s.label}>{w.cacheSize}</Text>
          <Badge text={cleaned ? w.cacheScopeCleaned : w.cacheScopeManaged} />
        </View>
        <Text style={s.caption}>{w.cacheInfo}</Text>
        <Button
          loading={busy}
          disabled={busy}
          label={w.cache}
          onPress={() => void clearCache()}
        />
        <Button
          soft
          label={w.clearHistory}
          disabled={!history.length}
          onPress={() => void clearHistory()}
        />
      </Card>
      <Card style={{ padding: 18, gap: 12 }}>
        <View style={[s.spread, { flexWrap: 'wrap' }]}>
          <Text style={s.label}>{videoCopy.videoCacheTitle}</Text>
          <Badge text={videoCacheLabel} />
        </View>
        <Text style={s.caption}>{videoCopy.videoCacheInfo}</Text>
        <Button
          soft
          loading={videoCacheBusy}
          disabled={videoCacheBusy}
          label={videoCopy.videoCacheClear}
          onPress={() => void clearVideoCache()}
        />
      </Card>
      <Card style={{ padding: 18, gap: 8 }}>
        <Text style={s.label}>{w.diagnostics}</Text>
        <Text selectable style={s.body}>
          {diagnostics() || w.noFaults}
        </Text>
        <Text style={s.caption}>{w.diagnosticHint}</Text>
      </Card>
    </Page>
  )
}

/** 隐私与数据说明页（/library/privacy） */
export function Privacy() {
  const { colors, styles: s } = useTheme()
  return (
    <Page>
      <Head title={w.privacy} back={back} />
      <Card style={{ padding: 18, gap: 8, backgroundColor: colors.soft }}>
        <View style={s.spread}>
          <Text style={s.label}>{w.telemetryLabel}</Text>
          <Badge text={w.telemetryOff} tone="dark" />
        </View>
        <Text style={[s.note, { color: colors.green }]}>
          {w.telemetryStatus}
        </Text>
      </Card>
      <Card style={{ padding: 18, gap: 14 }}>
        <Text style={s.body}>{w.local}</Text>
        <Text style={s.body}>{w.privacyText}</Text>
      </Card>
    </Page>
  )
}
