/**
 * P2 · 应用设置页（src/features/library/Settings.tsx）
 *
 * 汇聚全局外观主题三态（跟随系统 / 浅色 / 夜间）、实时开放内容同步状态与「换一批」、
 * 本机「我的内容偏好」（壁纸题材 / 音乐氛围 / 阅读源开关）、阅读字号、Android 在线检查更新与数据管理入口。
 *
 * 一致性与诚实反馈约束（E03 / E05 / PV12）：
 * - 主题与内容偏好写入 SQLite 失败时明确弹出错误提示，严禁展示假成功；
 * - 同步时间跨日时展示 MM-DD HH:mm，缓存过期时叠加陈旧徽章，避免过期内容冒充当日新鲜；
 * - 消除外观节标题与卡片内部标题重复。
 */
import { useEffect, useState } from 'react'
import { Platform, StyleSheet, Switch, Text, View } from 'react-native'
import { router } from 'expo-router'
import {
  CACHE_TTL_MS,
  FUTURE_CLOCK_SKEW_MS,
  refreshLiveContent,
  updateContentPrefs,
  useContentPrefs,
  useLiveStatus,
  type ArticleSourceKey,
  type ContentPreferences,
  type MusicVibe,
  type WallpaperMood,
} from '@/data/live'
import { ALL_ARTICLE_SOURCES } from '@/data/liveSources'
import {
  activeVideoSourceNames,
  clearAllVideoActivity,
  refreshVideoCatalog,
  useVideoCatalog,
  VIDEO_CACHE_TTL_MS,
} from '@/data/videoSources'
import { clearRecentHistory } from '@/data/visits'
import {
  checkAndroidUpdate,
  getCurrentAndroidRelease,
  openUpdateDownload,
} from '@/platform/updateCheck'
import {
  Badge,
  Button,
  Card,
  ChoicePills,
  Head,
  Page,
  pageGutter,
  radii,
  Segments,
  setThemeMode,
  SettingRow,
  useTheme,
  type ThemeMode,
} from '@/ui'
import {
  Download,
  Feedback,
  Privacy as PrivacyIcon,
  Retry,
  Storage as StorageIcon,
  SunMoon,
} from '@/ui/icons'
import { SpringPressable } from '@/ui/Motion'
import { dialog, toast } from '@/ui/Overlay'
import { usePane } from '@/ui/Window'
import { w } from '@/ui/words'
import { editionCopy as copy } from '../editionCopy'
import { useReaderSettings } from '../news/preferences'
import { libraryKinds } from './hooks'
import { back } from './shared'

/** 格式化开放内容同步时间：当日展示 HH:mm，跨日展示 MM-DD HH:mm（E05）。 */
function formatSyncTimestamp(fetchedAt: number, now = Date.now()): string {
  const date = new Date(fetchedAt)
  if (Number.isNaN(date.getTime())) return ''
  const current = new Date(now)
  const hh = String(date.getHours()).padStart(2, '0')
  const mm = String(date.getMinutes()).padStart(2, '0')
  const sameDay =
    date.getFullYear() === current.getFullYear() &&
    date.getMonth() === current.getMonth() &&
    date.getDate() === current.getDate()
  if (sameDay) return `${hh}:${mm}`
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${month}-${day} ${hh}:${mm}`
}

const themeOptions: readonly { value: ThemeMode; label: string }[] = [
  { value: 'system', label: w.themeModes.system },
  { value: 'light', label: w.themeModes.light },
  { value: 'dark', label: w.themeModes.dark },
]

const moodOptions: readonly { value: WallpaperMood; label: string }[] = [
  { value: 'all', label: w.liveMoods.all },
  { value: '自然', label: w.liveMoods['自然'] },
  { value: '城市', label: w.liveMoods['城市'] },
  { value: '静物', label: w.liveMoods['静物'] },
]

const vibeOptions: readonly { value: MusicVibe; label: string }[] = [
  { value: 'lofi', label: w.liveVibes.lofi },
  { value: 'ambient', label: w.liveVibes.ambient },
  { value: 'jazz', label: w.liveVibes.jazz },
  { value: 'electronic', label: w.liveVibes.electronic },
  { value: 'acoustic', label: w.liveVibes.acoustic },
]

/** 设置页（/library/settings） */
export function Settings() {
  const { mode, colors, styles: s } = useTheme()
  const { usable: width } = usePane()
  const { size, setSize } = useReaderSettings()
  const [checking, setChecking] = useState(false)
  const [nowMs, setNowMs] = useState(() => Date.now())
  const androidRelease = getCurrentAndroidRelease()
  const liveStatus = useLiveStatus()
  const contentPrefs = useContentPrefs()
  const videoCatalog = useVideoCatalog()

  // 定时更新当前时钟，避免在 render 阶段调用不纯函数 Date.now()
  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 60_000)
    return () => clearInterval(timer)
  }, [])

  /** 切换外观主题：严格检查持久化返回值，写失败时明确提示而非静默忽略（E03）。 */
  function handleThemeChange(next: ThemeMode) {
    if (!setThemeMode(next)) {
      toast.show({ title: w.themeSaveFail, tone: 'error' })
    }
  }

  /** 更新内容偏好：检查持久化结果，写失败时绝不展示假成功（E03）。 */
  function applyContentPref(
    patch: Partial<ContentPreferences>,
    duration = 1600,
  ) {
    if (!updateContentPrefs(patch)) {
      toast.show({ title: w.livePrefSaveFail, tone: 'error' })
      return
    }
    toast.show({ title: w.livePrefUpdated, tone: 'success', duration })
  }

  function toggleArticleSource(key: ArticleSourceKey) {
    const active = contentPrefs.articleSources.includes(key)
    if (active && contentPrefs.articleSources.length <= 1) {
      toast.show({ title: w.livePrefMinSource, tone: 'info' })
      return
    }
    const next = active
      ? contentPrefs.articleSources.filter((src) => src !== key)
      : [...contentPrefs.articleSources, key]
    applyContentPref({ articleSources: next }, 1800)
  }

  async function handleRefreshLive() {
    if (liveStatus.refreshing || videoCatalog.refreshing) return
    const [ok, videoOk] = await Promise.all([
      refreshLiveContent(true, true),
      refreshVideoCatalog(true),
    ])
    setNowMs(Date.now())
    const anyOk = ok || videoOk
    toast.show({
      title: anyOk ? w.liveRefreshed : w.liveRefreshFail,
      tone: anyOk ? 'success' : 'info',
    })
  }

  const liveStatusLabel =
    liveStatus.sourceState === 'live'
      ? w.liveStatusLive
      : liveStatus.sourceState === 'cached'
        ? w.liveStatusCached
        : w.liveStatusFallback
  const allActiveSources = Array.from(
    new Set([
      ...liveStatus.sources.photos,
      ...liveStatus.sources.articles,
      ...liveStatus.sources.tracks,
      ...activeVideoSourceNames(videoCatalog),
    ]),
  )
  // 按域保留各自最后成功时间，不能用图片刚收到的回执替旧文章或音乐背书。
  const domainCounts = {
    photos: liveStatus.livePhotosCount,
    articles: liveStatus.liveArticlesCount,
    tracks: liveStatus.liveTracksCount,
  }
  const videoClock =
    videoCatalog.fetchedAt &&
    videoCatalog.fetchedAt > 0 &&
    videoCatalog.fetchedAt <= nowMs + FUTURE_CLOCK_SKEW_MS
      ? formatSyncTimestamp(videoCatalog.fetchedAt, nowMs)
      : ''
  const syncRows = [
    ...libraryKinds.flatMap((kind, index) => {
      const count = domainCounts[kind]
      if (!count) return []
      const at = liveStatus.domainFetchedAt[kind]
      const clock =
        at && at > 0 && at <= nowMs + FUTURE_CLOCK_SKEW_MS
          ? formatSyncTimestamp(at, nowMs)
          : ''
      return [
        {
          kind: kind as string,
          label: copy.groups[index + 1],
          count,
          clock,
          stale: !clock || !at || nowMs - at >= CACHE_TTL_MS,
        },
      ]
    }),
    ...(videoCatalog.liveVideos.length > 0
      ? [
          {
            kind: 'videos',
            label: copy.groups[4],
            count: videoCatalog.liveVideos.length,
            clock: videoClock,
            stale:
              !videoClock ||
              !videoCatalog.fetchedAt ||
              nowMs - videoCatalog.fetchedAt >= VIDEO_CACHE_TTL_MS,
          },
        ]
      : []),
  ]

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
    const cleared = clearRecentHistory()
    const videoCleared = clearAllVideoActivity()
    toast.show(
      cleared && videoCleared
        ? { title: copy.cleared, tone: 'success' }
        : { title: w.writeError, tone: 'error' },
    )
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
  ]

  return (
    <Page
      navigation={
        <View
          style={{
            alignSelf: 'center',
            width: '100%',
            maxWidth: 780,
            paddingHorizontal: pageGutter(width),
            paddingVertical: 4,
          }}
        >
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
              <Text style={s.label}>{w.themeModeLabel}</Text>
              <Text style={s.caption}>{w.themeHint}</Text>
            </View>
          </View>
          <View
            style={{
              backgroundColor: colors.paper,
              borderRadius: radii.control,
              borderCurve: 'continuous',
              paddingVertical: 2,
              borderWidth: StyleSheet.hairlineWidth,
              borderColor: colors.line,
            }}
          >
            <Segments
              items={themeOptions.map((o) => o.label)}
              active={Math.max(
                0,
                themeOptions.findIndex((o) => o.value === mode),
              )}
              select={(idx) => {
                const chosen = themeOptions[idx]
                if (chosen) handleThemeChange(chosen.value)
              }}
            />
          </View>
        </Card>
      </View>

      <View style={{ gap: 10 }}>
        <Text style={s.section}>{w.liveSection}</Text>
        <Card style={{ padding: 16, gap: 12 }}>
          <View style={[s.spread, { flexWrap: 'wrap' }]}>
            <Text style={s.label}>{liveStatusLabel}</Text>
            {liveStatus.isStale ? <Badge text={w.liveStaleBadge} /> : null}
          </View>
          {syncRows.map(({ kind, label, count, clock, stale }) => (
            <View key={kind} style={[s.spread, { flexWrap: 'wrap', gap: 6 }]}>
              <Text style={s.caption}>{label} · {count}</Text>
              {clock ? <Text style={s.caption}>{w.liveSyncedAt(clock)}</Text> : null}
              {stale && !liveStatus.isStale ? <Badge text={w.liveStaleBadge} /> : null}
            </View>
          ))}
          {allActiveSources.length > 0 ? (
            <Text style={s.caption}>
              {w.liveSourcesList(allActiveSources.join(' · '))}
            </Text>
          ) : null}
          <Button
            soft
            icon={Retry}
            loading={liveStatus.refreshing || videoCatalog.refreshing}
            label={
              liveStatus.refreshing || videoCatalog.refreshing
                ? w.liveRefreshing
                : w.liveRefreshAction
            }
            onPress={() => void handleRefreshLive()}
          />
        </Card>
      </View>

      <View style={{ gap: 10 }}>
        <Text style={s.section}>{w.livePrefsSection}</Text>
        <Card style={{ padding: 16, gap: 14 }}>
          <Text style={s.caption}>{w.livePrefsHint}</Text>
          <View style={{ gap: 8 }}>
            <Text style={s.note}>{w.livePrefWallpaper}</Text>
            <ChoicePills
              options={moodOptions}
              value={contentPrefs.wallpaperMood}
              onChange={(mood) => applyContentPref({ wallpaperMood: mood })}
              stretch
            />
          </View>
          <View style={{ gap: 8 }}>
            <Text style={s.note}>{w.livePrefMusic}</Text>
            <ChoicePills
              options={vibeOptions}
              value={contentPrefs.musicVibe}
              onChange={(vibe) => applyContentPref({ musicVibe: vibe })}
            />
          </View>
          <View style={{ gap: 8 }}>
            <Text style={s.note}>{w.livePrefReading}</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {ALL_ARTICLE_SOURCES.map((sourceKey) => {
                const selected =
                  contentPrefs.articleSources.includes(sourceKey)
                return (
                  <SpringPressable
                    key={sourceKey}
                    label={w.liveArticleSources[sourceKey]}
                    selected={selected}
                    scaleTo={0.96}
                    onPress={() => toggleArticleSource(sourceKey)}
                    style={{
                      minHeight: 44,
                      paddingHorizontal: 14,
                      borderRadius: radii.chip,
                      borderCurve: 'continuous',
                      justifyContent: 'center',
                      backgroundColor: selected ? colors.green : colors.tint,
                      borderWidth: StyleSheet.hairlineWidth,
                      borderColor: selected ? colors.green : colors.line,
                    }}
                  >
                    <Text
                      style={[
                        s.note,
                        {
                          fontWeight: selected ? '700' : '500',
                          color: selected ? colors.onPrimary : colors.ink,
                        },
                      ]}
                    >
                      {w.liveArticleSources[sourceKey]}
                    </Text>
                  </SpringPressable>
                )
              })}
            </View>
          </View>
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
        {liveStatus.sourceState === 'fallback' ? w.sample : liveStatusLabel}
      </Text>
    </Page>
  )
}
