/**
 * 「我的」本机画报架与设置页面集合（P1 本机收藏 · P2 存储管理与隐私）
 *
 * 视觉与交互设计：
 * - 以分组编辑卡片（Card）区分「本机收藏」与「设置」，克制留白、层次清晰；
 * - 收藏移除统一通过全局 5 秒倒计时撤销 Toast（tone: 'undo'）恢复，消除冗余底部占位条；
 * - 清理图片缓存与清空搜索记录均走自定义底部确认弹框，零系统 Alert.alert。
 */
import { usePhotoOrigin } from '../photoOrigin'
import { useEffect, useState, useRef } from 'react'
import { searchFavorites } from '@/data/favoriteSearch'
import { diagnostics } from '@/platform/diagnostics'
import { View, Text, TextInput, type TextInputInstance } from 'react-native'
import { router, useLocalSearchParams } from 'expo-router'
import { Image } from 'expo-image'
import { Asset } from 'expo-asset'
import { File } from 'expo-file-system'
import {
  Filter,
  Landscape,
  Journal,
  MusicNotes,
  ChevronRight,
  Storage as StorageIcon,
  Feedback,
  Privacy as PrivacyIcon,
  Trash,
  Heart,
} from '@/ui/icons'
import { art, articles, photos, tracks } from '@/data/catalog'
import {
  useLibrary,
  favorite,
  restore,
  type Kind,
  type Entry,
} from '@/data/library'
import { play } from '@/platform/player'
import {
  s,
  c,
  Picture,
  Page,
  Head,
  HomeBar,
  Button,
  Icon,
  Tap,
  Empty,
  Segments,
  Card,
  Badge,
} from '@/ui'
import { Feed } from '@/ui/Feed'
import { dialog, toast } from '@/ui/Overlay'
import { Sleeve } from '@/ui/Record'
import { w } from '@/ui/words'
import { useScenario } from '../Scenarios'
import { back, clearHistory } from './shared'

const kinds: Kind[] = ['photos', 'articles', 'tracks']

// 首页封面与详情共享撤稿规则，避免失效标题从最近收藏中泄露。
function visibleCatalog(kind: Kind, withdrawn: boolean) {
  return kind === 'articles' && withdrawn ? articles.slice(1) : { photos, articles, tracks }[kind]
}

/** 「我的」主页面（/library） */
export function Library() {
  const mode = useScenario()
  const { favorites, failed } = useLibrary()
  const settings = [
    { icon: StorageIcon, title: w.storage, path: '/library/storage' as const },
    { icon: Feedback, title: w.feedback, path: '/library/feedback' as const },
    { icon: PrivacyIcon, title: w.privacy, path: '/library/privacy' as const },
    { icon: Filter, title: w.demo, path: '/library/scenarios' as const },
  ]

  return (
    <Page
      navigation={
        <HomeBar
          title={w.tabs[3]}
          action={<Icon icon={PrivacyIcon} surface label={w.privacy} onPress={() => router.push('/library/privacy')} />}
        />
      }
    >
      <View style={{ gap: 10 }}>
        <Text style={s.section}>{w.shelf}</Text>
        <Card>
          {kinds.map((kind, i) => {
            const entries = favorites.filter((x) => x.kind === kind)
            const source = visibleCatalog(kind, mode === 'withdrawn')
            const recent = source.find((t) => t.id === entries[0]?.id)
            const Glyph = [Landscape, Journal, MusicNotes][i]
            const title = w.categories[i]
            return (
              <Tap
                key={kind}
                label={`${title} ${entries.length}`}
                onPress={() =>
                  router.push({
                    pathname: '/library/favorites',
                    params: { kind },
                  })
                }
                style={[
                  s.row,
                  i < kinds.length - 1 && s.rule,
                  { gap: 14, paddingHorizontal: 16, paddingVertical: 14 },
                ]}
              >
                <View
                  style={{
                    width: 52,
                    height: 52,
                    borderRadius: 12,
                    borderCurve: 'continuous',
                    alignItems: 'center',
                    justifyContent: 'center',
                    backgroundColor: c.soft,
                    overflow: 'hidden',
                  }}
                >
                  {recent ? (
                    kind === 'tracks' ? (
                      <Sleeve id={recent.id} src={art[recent.pic]} />
                    ) : (
                      <Picture src={art[recent.pic]} radius={12} />
                    )
                  ) : (
                    <Glyph color={c.green} size={23} strokeWidth={1.7} />
                  )}
                </View>
                <View style={{ flex: 1, gap: 3 }}>
                  <Text style={s.label}>{title}</Text>
                  <Text numberOfLines={1} style={s.caption}>
                    {entries.length > 0
                      ? (recent?.title ?? w.missing)
                      : w.none}
                  </Text>
                </View>
                {entries.length > 0 ? (
                  <Badge text={String(entries.length)} />
                ) : null}
                <ChevronRight size={17} color={c.muted} />
              </Tap>
            )
          })}
        </Card>
      </View>

      {!favorites.length && !failed ? (
        <Text style={s.caption}>{w.keep}</Text>
      ) : null}

      {failed ? (
        <Card style={{ padding: 16, gap: 12, backgroundColor: c.soft }}>
          <Text style={s.body}>{w.dbError}</Text>
          <Button label={w.retry} onPress={restore} />
        </Card>
      ) : null}

      <View style={{ gap: 10 }}>
        <Text style={s.section}>{w.support}</Text>
        <Card>
          {settings.map((item, i) => (
            <Tap
              label={item.title}
              key={item.path}
              style={[
                s.row,
                i < settings.length - 1 && s.rule,
                { gap: 14, minHeight: 58, paddingHorizontal: 16 },
              ]}
              onPress={() => router.push(item.path)}
            >
              <View
                style={{
                  width: 34,
                  height: 34,
                  borderRadius: 10,
                  borderCurve: 'continuous',
                  backgroundColor: c.soft,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <item.icon size={19} color={c.green} />
              </View>
              <Text style={[s.body, { flex: 1, fontWeight: '500' }]}>
                {item.title}
              </Text>
              <ChevronRight size={18} color={c.muted} />
            </Tap>
          ))}
        </Card>
      </View>

      {favorites.length > 0 ? <Text style={s.caption}>{w.local}</Text> : null}
      <Text style={[s.caption, { textAlign: 'center', paddingTop: 4 }]}>
        {w.sample}
      </Text>
    </Page>
  )
}

/** 分组本机收藏详情页（/library/favorites）：移除后触发全局 5 秒倒计时撤销 Toast */
export function Favorites() {
  const origin = usePhotoOrigin()
  const search = useRef<TextInputInstance>(null)
  const mode = useScenario()
  const param = useLocalSearchParams<{ kind: string }>()
  const [index, set] = useState(
    Math.max(
      0,
      kinds.findIndex((k) => k === param.kind),
    ),
  )

  const [query, setQuery] = useState('')
  const { favorites, failed } = useLibrary()
  const group = favorites.filter(entry => entry.kind === kinds[index])
  const visible = visibleCatalog(kinds[index], mode === 'withdrawn')
  const { rows: entries, index: byId, ids } = searchFavorites(group, visible, query)
  const filtering = Boolean(query.trim())

  function removeWithUndo(entry: Entry) {
    if (!favorite(entry, false)) {
      toast.show({ title: w.writeError, tone: 'error' })
      return
    }
    toast.show({
      title: w.removed,
      tone: 'undo',
      actionLabel: w.undo,
      duration: 5000,
      onAction: () => {
        if (!favorite(entry, true)) {
          toast.show({ title: w.writeError, tone: 'error' })
        }
      },
    })
  }

  function open({ kind, id }: Entry) {
    if (kind === 'photos') origin.open(id, ids)
    if (kind === 'articles')
      router.push({ pathname: '/library/article/[id]', params: { id } })
    if (kind === 'tracks') {
      play(ids, ids.indexOf(id))
      router.push('/player')
    }
  }

  return (
    <Feed<Entry>
      items={entries}
      gap={12}
      keyOf={(e) => `${e.kind}:${e.id}`}
      render={(e) => {
        const t = byId.get(e.id)
        return (
          <Card>
            <View
              style={[
                s.row,
                { paddingHorizontal: 14, paddingVertical: 12, gap: 12 },
              ]}
            >
              <Tap
                label={t?.title ?? w.missing}
                disabled={!t}
                onPress={() => open(e)}
                style={[s.row, { flex: 1, minHeight: 48, gap: 12 }]}
              >
                {t ? (
                  <View ref={e.kind === 'photos' ? origin.bind(e.id) : undefined} collapsable={false} style={{ width: 64 }}>
                    {e.kind === 'tracks' ? (
                      <Sleeve id={t.id} src={art[t.pic]} />
                    ) : (
                      <Picture src={art[t.pic]} radius={10} />
                    )}
                  </View>
                ) : null}
                <Text style={[s.label, { flex: 1 }]}>
                  {t?.title ?? w.missing}
                </Text>
              </Tap>
              <Icon
                label={w.remove}
                icon={Trash}
                color={c.muted}
                onPress={() => removeWithUndo(e)}
              />
            </View>
          </Card>
        )
      }}
    >
      <Head title={w.favorite} back={back} />
      <Segments items={w.kinds} active={index} select={next => {
        if (next !== index) setQuery('')
        set(next)
      }} />
      {failed && <Button label={w.retry} onPress={restore} />}
      {(group.length > 0 || query.length > 0) && (
        <View style={s.row}>
          <TextInput
            style={[s.input, { flex: 1, minWidth: 0 }]}
            ref={search}
            accessibilityLabel={w.filterFavorites}
            placeholder={w.filterFavorites}
            placeholderTextColor={c.muted}
            value={query}
            onChangeText={setQuery}
            returnKeyType="search"
            maxLength={80}
          />
          {query.length > 0 && <Button soft label={w.clearInput} onPress={() => { setQuery(''); search.current?.focus() }} />}
        </View>
      )}
      {filtering && !failed && <Text style={s.caption} accessibilityLiveRegion="polite">{w.matches(entries.length)}</Text>}
      {!entries.length && !failed && filtering ? (
        <Empty icon={Filter} title={w.noFavoritesMatch} body={w.refineFavorite} />
      ) : !entries.length && !failed ? (
        <Empty
          icon={Heart}
          title={w.none}
          body={w.keep}
          action={
            <Button
              soft
              label={w.explore}
              onPress={() => router.navigate(['/', '/news', '/music'][index])}
            />
          }
        />
      ) : null}
    </Feed>
  )
}

/** 存储管理页（/library/storage） */
export function Storage() {
  const [busy, set] = useState(false)
  const { favorites, history, read } = useLibrary()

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
      if (current) setUsage(bytes < 1024 ? bytes + ' B' : Math.ceil(bytes / 1024) + ' KB')
    }
    void measure().catch(() => { if (current) setUsage(w.unknownCache) })
    return () => { current = false }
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
      refreshUsage(value => value + 1)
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
                borderRadius: 12,
                borderCurve: 'continuous',
                backgroundColor: c.paper,
                alignItems: 'center',
                gap: 4,
              }}
            >
              <Text style={[s.title, { color: c.green }]}>{metric.value}</Text>
              <Text style={s.caption}>{metric.label}</Text>
            </View>
          ))}
        </View>
      </Card>
      <Text style={s.body}>{w.cacheSize} · {usage}</Text>
      <Text style={s.body}>{w.cacheInfo}</Text>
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
      <Card style={{ padding: 18, gap: 8 }}>
        <Text style={s.label}>{w.diagnostics}</Text>
        <Text selectable style={s.body}>{diagnostics() || w.noFaults}</Text>
        <Text style={s.caption}>{w.diagnosticHint}</Text>
      </Card>
    </Page>
  )
}

/** 隐私与数据说明页（/library/privacy） */
export function Privacy() {
  return (
    <Page>
      <Head title={w.privacy} back={back} />
      <Card style={{ padding: 18, gap: 8, backgroundColor: c.soft }}>
        <View style={s.spread}>
          <Text style={s.label}>{w.telemetryLabel}</Text>
          <Badge text="OFF" tone="dark" />
        </View>
        <Text style={[s.note, { color: c.green }]}>{w.telemetryStatus}</Text>
      </Card>
      <Card style={{ padding: 18, gap: 14 }}>
        <Text style={s.body}>{w.local}</Text>
        <Text style={s.body}>{w.privacyText}</Text>
      </Card>
    </Page>
  )
}
