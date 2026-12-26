/**
 * P2 · 存储管理与隐私说明页（src/features/library/Storage.tsx）
 *
 * - Storage（/library/storage）：统计本机收藏、本地音乐、个人随笔、搜索记录、已读数量与磁盘图片缓存，
 *   提供安全的缓存清理、搜索记录清空与无个人数据的内存异常计数复制；
 * - Privacy（/library/privacy）：明确公示零匿名埋点、最小权限与本机存储边界。
 */
import { useEffect, useState } from 'react'
import { Text, View } from 'react-native'
import { Asset } from 'expo-asset'
import { File } from 'expo-file-system'
import { Image } from 'expo-image'
import { art } from '@/data/catalog'
import { useLibrary } from '@/data/library'
import { useLocalTracks } from '@/data/localTracks'
import { useLocalNotes } from '@/data/notes'
import { diagnostics } from '@/platform/diagnostics'
import { Badge, Button, Card, Head, Page, radii, useTheme } from '@/ui'
import { dialog, toast } from '@/ui/Overlay'
import { w } from '@/ui/words'
import { back, clearHistory } from './shared'

/** 存储管理页（/library/storage） */
export function Storage() {
  const { colors, styles: s } = useTheme()
  const [busy, set] = useState(false)
  const { favorites, history, read } = useLibrary()
  const localTracks = useLocalTracks()
  const localNotes = useLocalNotes()

  const [revision, refreshUsage] = useState(0)
  const [usage, setUsage] = useState<string>(w.measuringCache)
  useEffect(() => {
    if (busy) return
    let current = true
    // 仅统计当前图集已命中的磁盘文件。清理或退出后丢弃晚到的旧读数。
    async function measure() {
      const paths = new Set<string>()
      for (const src of art) {
        if (!current) return
        const asset = Asset.fromModule(src)
        const path = await Image.getCachePathAsync(asset.localUri ?? asset.uri)
        if (path) paths.add(path)
      }
      let bytes = 0
      for (const path of paths) {
        const file = new File(path.startsWith('/') ? 'file://' + path : path)
        if (file.exists) bytes += file.size
      }
      if (current)
        setUsage(bytes < 1024 ? bytes + ' B' : Math.ceil(bytes / 1024) + ' KB')
    }
    void measure().catch(() => {
      if (current) setUsage(w.unknownCache)
    })
    return () => {
      current = false
    }
  }, [busy, revision])

  async function clearCache() {
    const confirmed = await dialog.confirm({
      title: w.cache,
      message: w.cacheInfo,
      confirmLabel: w.clear,
      cancelLabel: w.cancel,
      destructive: true,
    })
    if (!confirmed) return
    set(true)
    setUsage(w.measuringCache)
    try {
      const ok = await Image.clearDiskCache()
      toast.show({
        title: ok ? w.cleaned : w.clearFail,
        tone: ok ? 'success' : 'error',
      })
    } catch {
      toast.show({ title: w.clearFail, tone: 'error' })
    } finally {
      refreshUsage((value) => value + 1)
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
              <Text style={[s.title, { color: colors.green }]}>
                {metric.value}
              </Text>
              <Text style={s.caption}>{metric.label}</Text>
            </View>
          ))}
        </View>
      </Card>
      <Card style={{ padding: 18, gap: 12 }}>
        <View style={s.spread}>
          <Text style={s.label}>{w.cacheSize}</Text>
          <Badge text={usage} />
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
          <Badge text="OFF" tone="dark" />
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
