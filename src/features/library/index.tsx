/**
 * P1–P2 · 本机收藏册、临时足迹、外观主题、Android 应用内更新与隐私设置
 *
 * 演进亮点：
 * 1. 「我的」与「我的收藏」的分段切换全部由 Feed 内置 swipe 承载，固定顶栏与分段胶囊绝不跟随位移，彻底消除界面抖动；
 * 2. 全面接入 useTheme()，在浅色 / 夜间 / 跟随系统三态下保持一致对比度；
 * 3. 设置页提供外观主题三态切换（跟随系统 / 浅色 / 夜间）与 Android 在线检查更新（直连蒲公英公开下载页，零客户端密钥）；
 * 4. 收藏与最近足迹兼容用户导入的本地音乐与个人随笔。
 */
import { LinearGradient } from 'expo-linear-gradient'
import { useVisits, clearVisits } from '@/data/visits'
import { useReaderSettings } from '../news/preferences'
import { editionCopy as copy } from '../editionCopy'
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
  Download,
  Filter,
  ChevronRight,
  Storage as StorageIcon,
  Feedback,
  Privacy as PrivacyIcon,
  SunMoon,
  Trash,
  Heart,
} from '@/ui/icons'
import { art, articles, photos, tracks } from '@/data/catalog'
import { trackCoverSource, useLocalTracks } from '@/data/localTracks'
import { noteCoverSource, useLocalNotes } from '@/data/notes'
import {
  useLibrary,
  favorite,
  restore,
  type Kind,
  type Entry,
} from '@/data/library'
import { play, useRecentSongs, clearRecentSongs } from '@/platform/player'
import {
  checkAndroidUpdate,
  getCurrentAndroidRelease,
  openUpdateDownload,
} from '@/platform/updateCheck'
import {
  Picture,
  Page,
  Head,
  HomeBar,
  Button,
  ChoicePills,
  Icon,
  SettingRow,
  Tap,
  Empty,
  Segments,
  Card,
  Badge,
  useTheme,
  setThemeMode,
  type ThemeMode,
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

const themeOptions: readonly { value: ThemeMode; label: string }[] = [
  { value: 'system', label: w.themeModes.system },
  { value: 'light', label: w.themeModes.light },
  { value: 'dark', label: w.themeModes.dark },
]

// 首页封面与详情共享撤稿规则，并合并本地随笔与本地导入曲目。
function useVisibleCatalog(withdrawn: boolean) {
  const localTracks = useLocalTracks()
  const localNotes = useLocalNotes()
  return (kind: Kind) => {
    if (kind === 'photos') return photos
    if (kind === 'articles') {
      const base = withdrawn ? articles.slice(1) : articles
      return [...localNotes, ...base]
    }
    return [...localTracks, ...tracks]
  }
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

/** 收藏册展示真实数量，足迹仅在进程内保留；顶栏与统计区不随横向切段抖动。 */
export function Library() {
  const { colors, styles: s, isDark } = useTheme()
  const withdrawn = useScenario() === 'withdrawn'
  const visibleCatalog = useVisibleCatalog(withdrawn)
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
    const item = visibleCatalog(row.kind).find((t) => t.id === row.id)
    return item ? [{ ...row, item }] : []
  })
  const { open, origin } = useOpenEntry(items)
  const coverId = favorites.find((e) => e.kind === 'photos')?.id
  const cover = photos.find((t) => t.id === (coverId ?? 'dune')) ?? photos[0]
  const counts = kinds.map((k) => favorites.filter((e) => e.kind === k).length)

  return (
    <Feed
      swipe={{ index, count: 2, onChange: set }}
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
              <Filter size={19} color={colors.ink} />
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
                <Sleeve
                  id={e.id}
                  src={trackCoverSource(
                    e.item as Parameters<typeof trackCoverSource>[0],
                  )}
                />
              ) : (
                <Picture
                  src={noteCoverSource(e.item)}
                  ratio={0.82}
                  radius={8}
                />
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
            shadowOpacity: isDark ? 0.34 : 0.16,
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
                borderColor: isDark ? '#4B3E33' : '#96765A',
                backgroundColor: isDark ? '#23272F' : '#FFF9ED',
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
                    backgroundColor: colors.line,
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
  )
}

/** 设置页：外观主题（跟随系统/浅色/夜间）、阅读字号、Android 检查更新与本机数据管理。 */
export function Settings() {
  const { mode, colors, styles: s } = useTheme()
  const { size, setSize } = useReaderSettings()
  const [checking, setChecking] = useState(false)
  const androidRelease = getCurrentAndroidRelease()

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

  async function handleCheckUpdate() {
    if (checking) return
    setChecking(true)
    try {
      const res = await checkAndroidUpdate()
      if (res.status === 'available') {
        const msgLines = [
          res.latest.sizeText ? `安装包大小：${res.latest.sizeText}` : '',
          res.latest.description ? `更新内容：${res.latest.description}` : '',
        ].filter(Boolean)
        const confirmed = await dialog.confirm({
          title: w.updateAvailableTitle(res.latest.version, res.latest.build),
          message:
            msgLines.join('\n') ||
            '检测到新版本预览包，确认后将在系统浏览器中打开下载页。',
          confirmLabel: w.updateAvailableAction,
          cancelLabel: w.cancel,
        })
        if (confirmed) {
          const ok = await openUpdateDownload(res.latest.downloadUrl)
          if (!ok) toast.show({ title: w.updateOpenError, tone: 'error' })
        }
      } else if (res.status === 'upToDate') {
        toast.show({
          title: w.updateUpToDate(res.current.version, res.current.build),
          tone: 'success',
        })
      } else if (res.status === 'error') {
        toast.show({ title: w.updateCheckError, tone: 'error' })
      }
    } finally {
      setChecking(false)
    }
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
      <View style={{ gap: 10 }}>
        <Text style={s.section}>{w.themeSection}</Text>
        <Card style={{ padding: 16, gap: 12 }}>
          <View style={s.row}>
            <View
              style={{
                width: 34,
                height: 34,
                borderRadius: 10,
                borderCurve: 'continuous',
                backgroundColor: colors.soft,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <SunMoon size={18} color={colors.green} />
            </View>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={s.label}>{w.themeSection}</Text>
              <Text style={s.caption}>{w.themeHint}</Text>
            </View>
          </View>
          <ChoicePills
            options={themeOptions}
            value={mode}
            onChange={setThemeMode}
            stretch
          />
        </Card>
      </View>

      <View style={{ gap: 10 }}>
        <Text style={s.section}>{copy.prefs}</Text>
        <Card>
          <SettingRow
            title={copy.large}
            trailing={
              <Switch
                accessibilityLabel={copy.large}
                value={size > 18}
                onValueChange={(v) => setSize(v ? 21 : 18)}
              />
            }
          />
          <SettingRow
            title={copy.clear}
            divider={false}
            onPress={() => void clear()}
          />
        </Card>
        <Text style={s.caption}>{copy.local}</Text>
      </View>

      <View style={{ gap: 10 }}>
        <Text style={s.section}>{copy.management}</Text>
        <Card>
          {Platform.OS === 'android' ? (
            <SettingRow
              icon={Download}
              title={checking ? w.checkingUpdate : w.checkUpdate}
              subtitle={w.currentVersion(
                androidRelease.version,
                androidRelease.build,
              )}
              onPress={() => void handleCheckUpdate()}
            />
          ) : null}
          {settings.map((item, i) => (
            <SettingRow
              key={item.path}
              icon={item.icon}
              title={item.title}
              divider={i < settings.length - 1}
              onPress={() => router.push(item.path)}
            />
          ))}
        </Card>
      </View>

      <Text style={[s.caption, { textAlign: 'center', paddingTop: 4 }]}>
        {w.sample}
      </Text>
    </Page>
  )
}

/** 分组本机收藏详情页（/library/favorites）：顶栏与分段胶囊常驻固定，滑动仅过渡内容区，彻底消除界面抖动 */
export function Favorites() {
  const { colors, styles: s } = useTheme()
  const search = useRef<TextInputInstance>(null)
  const mode = useScenario()
  const visibleCatalog = useVisibleCatalog(mode === 'withdrawn')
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
      visibleCatalog(kind),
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
    <Feed<Entry>
      swipe={{ index, count: copy.groups.length, onChange: select }}
      anchor={useScrollAnchor(index)}
      navigation={
        <View
          style={[
            styles.navigation,
            {
              gap: 2,
              borderBottomWidth: StyleSheet.hairlineWidth,
              borderColor: colors.line,
              backgroundColor: colors.paper,
            },
          ]}
        >
          <Head title={copy.collection} back={back} />
          <Segments items={copy.groups} active={index} select={select} />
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
                      <Sleeve
                        id={t.id}
                        src={trackCoverSource(
                          t as Parameters<typeof trackCoverSource>[0],
                        )}
                      />
                    ) : (
                      <Picture src={noteCoverSource(t)} radius={10} />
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
                color={colors.muted}
                onPress={() => removeWithUndo(e)}
              />
            </View>
          </Card>
        )
      }}
    >
      {failed && <Button label={w.retry} onPress={restore} />}
      {(group.length > 0 || query.length > 0) && (
        <View style={s.row}>
          <TextInput
            style={[s.input, { flex: 1, minWidth: 0 }]}
            ref={search}
            accessibilityLabel={w.filterFavorites}
            placeholder={w.filterFavorites}
            placeholderTextColor={colors.muted}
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
  )
}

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
                borderRadius: 12,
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
