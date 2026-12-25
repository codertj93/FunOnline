/** P1–P2 · 本机收藏册、临时足迹与隐私设置。混合列表按类型隔离同名内容。 */
import { LinearGradient } from 'expo-linear-gradient'
import { useVisits, clearVisits } from '@/data/visits'
import { useReaderSettings } from '../news/preferences'
import { editionCopy as copy } from '../editionCopy'
import { SegmentSwipe } from '@/ui/SegmentSwipe'
import { usePhotoOrigin } from '../photoOrigin'
import { useEffect, useState, useRef } from 'react'
import { searchFavorites } from '@/data/favoriteSearch'
import { diagnostics } from '@/platform/diagnostics'
import {
  Platform,
  StyleSheet,
  Switch,
  View,
  Text,
  TextInput,
  type TextInputInstance,
} from 'react-native'
import { router, useLocalSearchParams } from 'expo-router'
import { Image } from 'expo-image'
import { Asset } from 'expo-asset'
import { File } from 'expo-file-system'
import {
  Filter,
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
import { play, useRecentSongs, clearRecentSongs } from '@/platform/player'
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
import { Feed, useScrollAnchor } from '@/ui/Feed'
import { dialog, toast } from '@/ui/Overlay'
import { Sleeve } from '@/ui/Record'
import { w } from '@/ui/words'
import { useScenario } from '../Scenarios'
import { Like, back, clearHistory } from './shared'

const styles = StyleSheet.create({
  navigation: { paddingHorizontal: 20, paddingVertical: 4 },
})

const kinds: Kind[] = ['photos', 'articles', 'tracks']

// 首页封面与详情共享撤稿规则，避免失效标题从最近收藏中泄露。
function visibleCatalog(kind: Kind, withdrawn: boolean) {
  return kind === 'articles' && withdrawn
    ? articles.slice(1)
    : { photos, articles, tracks }[kind]
}

/** 混排时预览与播放只能使用同一类型的可用结果。 */
function useOpenEntry(entries: Entry[]) {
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

/** 收藏册展示真实数量，足迹仅在进程内保留。 */
export function Library() {
  const withdrawn = useScenario() === 'withdrawn'
  const { favorites, failed } = useLibrary()
  const [index, set] = useState(0)
  const visits = useVisits()
  const recent = useRecentSongs()
  const rows: Entry[] =
    index === 0
      ? visits.map((v) => ({
          kind: v.kind === 'article' ? 'articles' : 'photos',
          id: v.id,
        }))
      : recent.map((id) => ({ kind: 'tracks', id }))
  const items = rows.flatMap((row) => {
    const item = visibleCatalog(row.kind, withdrawn).find(
      (t) => t.id === row.id,
    )
    return item ? [{ ...row, item }] : []
  })
  const { open, origin } = useOpenEntry(items)
  const coverId = favorites.find((e) => e.kind === 'photos')?.id
  const cover = photos.find((t) => t.id === (coverId ?? 'dune')) ?? photos[0]
  const counts = kinds.map((k) => favorites.filter((e) => e.kind === k).length)
  return (
    <SegmentSwipe index={index} count={2} onChange={set}>
      <Feed
        items={items}
        anchor={useScrollAnchor(index)}
        gap={0}
        keyOf={(e) => e.kind + ':' + e.id}
        navigation={
          <HomeBar
            title={w.tabs[3]}
            action={
              <Tap
                label={copy.settings}
                style={[s.row, { minHeight: 44, gap: 7 }]}
                onPress={() => router.push('/library/settings')}
              >
                <Filter size={19} color={c.ink} />
                <Text style={s.body}>{copy.settings}</Text>
              </Tap>
            }
          />
        }
        render={(e) => (
          <View style={[s.row, s.rule, { paddingVertical: 11 }]}>
            <Tap
              label={e.item.title}
              style={[s.row, { flex: 1, gap: 14 }]}
              onPress={() => open(e)}
            >
              <View
                ref={e.kind === 'photos' ? origin.bind(e.id) : undefined}
                collapsable={false}
                style={{ width: 55 }}
              >
                {e.kind === 'tracks' ? (
                  <Sleeve id={e.id} src={art[e.item.pic]} />
                ) : (
                  <Picture src={art[e.item.pic]} ratio={0.82} radius={8} />
                )}
              </View>
              <View style={{ flex: 1, gap: 4 }}>
                <Text style={s.label} numberOfLines={2}>
                  {e.item.title}
                </Text>
                <Text style={s.caption}>
                  {copy.groups[kinds.indexOf(e.kind) + 1]}
                </Text>
              </View>
            </Tap>
            <Like kind={e.kind} id={e.id} />
          </View>
        )}
      >
        <View style={{ gap: 14 }}>
          <View
            style={{
              marginBottom: 4,
              shadowOpacity: 0.16,
              shadowRadius: 12,
              shadowOffset: { width: 0, height: 8 },
            }}
          >
            {[4, 2].map((n) => (
              <View
                key={n}
                style={{
                  position: 'absolute',
                  left: n,
                  right: n,
                  bottom: -n,
                  height: 24,
                  borderBottomRightRadius: 13,
                  borderBottomWidth: 1,
                  borderColor: '#96765A',
                  backgroundColor: '#FFF9ED',
                }}
              />
            ))}
            <Tap
              label={copy.collection}
              onPress={() => router.push('/library/favorites')}
              style={{
                minHeight: 174,
                overflow: 'hidden',
                borderTopLeftRadius: 5,
                borderBottomLeftRadius: 5,
                borderTopRightRadius: 15,
                borderBottomRightRadius: 15,
              }}
            >
              <Image
                source={art[cover.pic]}
                style={StyleSheet.absoluteFill}
                contentFit="cover"
              />
              <LinearGradient
                colors={['#1B0A0100', '#1B0A01BF']}
                style={{
                  flex: 1,
                  padding: 14,
                  justifyContent: 'space-between',
                }}
              >
                <View
                  style={{
                    alignSelf: 'flex-end',
                    backgroundColor: '#23170D6B',
                    borderRadius: 18,
                    padding: 7,
                  }}
                >
                  <ChevronRight color="white" size={20} />
                </View>
                <View style={{ paddingLeft: 12, paddingBottom: 7, gap: 6 }}>
                  <Text
                    style={{
                      color: 'white',
                      fontSize: 10,
                      fontWeight: '700',
                      letterSpacing: 1.6,
                    }}
                  >
                    {copy.count(favorites.length)}
                  </Text>
                  <Text
                    style={{
                      fontFamily: Platform.OS === 'ios' ? 'Songti SC' : 'serif',
                      color: 'white',
                      fontSize: 30,
                      fontWeight: '700',
                    }}
                  >
                    {copy.collection}
                  </Text>
                </View>
              </LinearGradient>
              <LinearGradient
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 0 }}
                colors={[
                  '#FFFFFF55',
                  '#00000030',
                  '#FFFFFF44',
                  '#00000055',
                  '#FFFFFF00',
                ]}
                style={{
                  position: 'absolute',
                  top: 0,
                  bottom: 0,
                  left: 0,
                  width: 17,
                }}
              />
            </Tap>
          </View>
          <View style={s.row}>
            {kinds.map((kind, i) => (
              <Tap
                key={kind}
                label={copy.groups[i + 1] + ' ' + counts[i]}
                onPress={() =>
                  router.push({
                    pathname: '/library/favorites',
                    params: { kind },
                  })
                }
                style={{
                  flex: 1,
                  minHeight: 54,
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 3,
                }}
              >
                {i > 0 && (
                  <View
                    style={{
                      position: 'absolute',
                      left: 0,
                      height: 25,
                      width: 1,
                      backgroundColor: '#DCD6CF',
                    }}
                  />
                )}
                <Text style={[s.label, { fontSize: 22 }]}>{counts[i]}</Text>
                <Text style={s.caption}>{copy.groups[i + 1]}</Text>
              </Tap>
            ))}
          </View>
          {failed && (
            <Card style={{ padding: 16, gap: 12 }}>
              <Text style={s.body}>{w.dbError}</Text>
              <Button label={w.retry} onPress={restore} />
            </Card>
          )}
          <Segments items={copy.history} active={index} select={set} />
          {!items.length && (
            <Empty
              title={copy.empty[index]}
              body={copy.session}
              action={
                <Button
                  soft
                  label={index ? copy.listen : copy.browse}
                  onPress={() => router.navigate(index ? '/music' : '/')}
                />
              }
            />
          )}
        </View>
      </Feed>
    </SegmentSwipe>
  )
}

/** 设置中的字号与阅读工具共享持久化状态。 */
export function Settings() {
  const { size, setSize } = useReaderSettings()
  async function clear() {
    if (
      !(await dialog.confirm({
        title: copy.clear,
        message: copy.confirm,
        confirmLabel: w.clear,
        cancelLabel: w.cancel,
        destructive: true,
      }))
    )
      return
    clearVisits()
    clearRecentSongs()
    toast.show({ title: copy.cleared })
  }
  const settings = [
    { icon: StorageIcon, title: w.storage, path: '/library/storage' as const },
    { icon: Feedback, title: w.feedback, path: '/library/feedback' as const },
    { icon: PrivacyIcon, title: w.privacy, path: '/library/privacy' as const },
    { icon: Filter, title: w.demo, path: '/library/scenarios' as const },
  ]

  return (
    <Page
      navigation={
        <View style={styles.navigation}>
          <Head title={copy.settings} back={back} />
        </View>
      }
    >
      <Text style={s.section}>{copy.prefs}</Text>
      <Card>
        <View style={[s.row, s.rule, { padding: 16 }]}>
          <Text style={[s.body, { flex: 1 }]}>{copy.large}</Text>
          <Switch
            accessibilityLabel={copy.large}
            value={size > 18}
            onValueChange={(v) => setSize(v ? 21 : 18)}
          />
        </View>
        <Tap label={copy.clear} onPress={clear} style={{ padding: 16 }}>
          <Text style={s.body}>{copy.clear}</Text>
        </Tap>
      </Card>
      <Text style={s.caption}>{copy.local}</Text>
      <View style={{ gap: 10 }}>
        <Text style={s.section}>{copy.management}</Text>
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

      <Text style={[s.caption, { textAlign: 'center', paddingTop: 4 }]}>
        {w.sample}
      </Text>
    </Page>
  )
}

/** 分组本机收藏详情页（/library/favorites）：移除后触发全局 5 秒倒计时撤销 Toast */
export function Favorites() {
  const search = useRef<TextInputInstance>(null)
  const mode = useScenario()
  const param = useLocalSearchParams<{ kind: string }>()
  const [index, set] = useState(
    Math.max(0, kinds.findIndex((k) => k === param.kind) + 1),
  )

  const [query, setQuery] = useState('')
  const { favorites, failed } = useLibrary()
  const group =
    index === 0
      ? favorites
      : favorites.filter((entry) => entry.kind === kinds[index - 1])
  const matches = kinds.map((kind) =>
    searchFavorites(
      group.filter((e) => e.kind === kind),
      visibleCatalog(kind, mode === 'withdrawn'),
      query,
    ),
  )
  const matched = new Set(matches.flatMap((m) => m.rows))
  const entries = group.filter((e) => matched.has(e))
  const itemFor = (e: Entry) => matches[kinds.indexOf(e.kind)].index.get(e.id)
  const { open, origin } = useOpenEntry(entries.filter((e) => itemFor(e)))
  function select(next: number) {
    if (next !== index) setQuery('')
    set(next)
  }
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

  return (
    <SegmentSwipe index={index} count={copy.groups.length} onChange={select}>
      <Feed<Entry>
        anchor={useScrollAnchor(index)}
        navigation={
          <View style={styles.navigation}>
            <Head title={copy.collection} back={back} />
          </View>
        }
        items={entries}
        gap={12}
        keyOf={(e) => `${e.kind}:${e.id}`}
        render={(e) => {
          const t = itemFor(e)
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
                    <View
                      ref={e.kind === 'photos' ? origin.bind(e.id) : undefined}
                      collapsable={false}
                      style={{ width: 64 }}
                    >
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
        <Segments items={copy.groups} active={index} select={select} />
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
            {query.length > 0 && (
              <Button
                soft
                label={w.clearInput}
                onPress={() => {
                  setQuery('')
                  search.current?.focus()
                }}
              />
            )}
          </View>
        )}
        {filtering && !failed && (
          <Text style={s.caption} accessibilityLiveRegion="polite">
            {w.matches(entries.length)}
          </Text>
        )}
        {!entries.length && !failed && filtering ? (
          <Empty
            icon={Filter}
            title={w.noFavoritesMatch}
            body={w.refineFavorite}
          />
        ) : !entries.length && !failed ? (
          <Empty
            icon={Heart}
            title={w.none}
            body={w.keep}
            action={
              <Button
                soft
                label={w.explore}
                onPress={() =>
                  router.navigate(['/', '/gallery', '/news', '/music'][index])
                }
              />
            }
          />
        ) : null}
      </Feed>
    </SegmentSwipe>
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
      <Text style={s.body}>
        {w.cacheSize} · {usage}
      </Text>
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
