/**
 * P2 · 应用设置页（src/features/library/Settings.tsx）
 *
 * 汇聚全局外观主题三态（跟随系统 / 浅色 / 夜间）、实时开放内容同步状态与「换一批」、
 * 本机「我的内容偏好」（壁纸题材 / 音乐氛围 / 阅读源开关）、阅读字号、Android 在线检查更新与数据管理入口。
 */
import { useState } from 'react'
import { Platform, StyleSheet, Switch, Text, View } from 'react-native'
import { router } from 'expo-router'
import {
  refreshLiveContent,
  updateContentPrefs,
  useContentPrefs,
  useLiveStatus,
  type ArticleSourceKey,
  type MusicVibe,
  type WallpaperMood,
} from '@/data/live'
import { ALL_ARTICLE_SOURCES } from '@/data/liveSources'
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
import { back } from './shared'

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
  const androidRelease = getCurrentAndroidRelease()
  const liveStatus = useLiveStatus()
  const contentPrefs = useContentPrefs()

  function toggleArticleSource(key: ArticleSourceKey) {
    const active = contentPrefs.articleSources.includes(key)
    if (active && contentPrefs.articleSources.length <= 1) {
      toast.show({ title: w.livePrefMinSource, tone: 'info' })
      return
    }
    const next = active
      ? contentPrefs.articleSources.filter((src) => src !== key)
      : [...contentPrefs.articleSources, key]
    updateContentPrefs({ articleSources: next })
    toast.show({ title: w.livePrefUpdated, tone: 'success', duration: 1800 })
  }

  async function handleRefreshLive() {
    if (liveStatus.refreshing) return
    const ok = await refreshLiveContent(true, true)
    toast.show({
      title: ok ? w.liveRefreshed : w.liveRefreshFail,
      tone: ok ? 'success' : 'info',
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
    ]),
  )
  const syncClock = liveStatus.fetchedAt
    ? new Date(liveStatus.fetchedAt).toTimeString().slice(0, 5)
    : ''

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
    toast.show(cleared
      ? { title: copy.cleared, tone: 'success' }
      : { title: w.writeError, tone: 'error' })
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
        <Text style={s.section}>{w.liveSection}</Text>
        <Card style={{ padding: 16, gap: 12 }}>
          <View style={s.spread}>
            <Text style={s.label}>{liveStatusLabel}</Text>
            {syncClock ? (
              <Badge text={w.liveSyncedAt(syncClock)} />
            ) : (
              <Badge text={w.liveBadge} />
            )}
          </View>
          <Text style={s.caption}>
            {liveStatus.livePhotosCount +
              liveStatus.liveArticlesCount +
              liveStatus.liveTracksCount >
            0
              ? w.liveSummary(
                  liveStatus.livePhotosCount,
                  liveStatus.liveArticlesCount,
                  liveStatus.liveTracksCount,
                )
              : w.liveFooter}
          </Text>
          {allActiveSources.length > 0 ? (
            <Text style={s.caption}>
              {w.liveSourcesList(allActiveSources.join(' · '))}
            </Text>
          ) : null}
          <Button
            soft
            icon={Retry}
            loading={liveStatus.refreshing}
            label={
              liveStatus.refreshing ? w.liveRefreshing : w.liveRefreshAction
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
              onChange={(mood) => {
                updateContentPrefs({ wallpaperMood: mood })
                toast.show({
                  title: w.livePrefUpdated,
                  tone: 'success',
                  duration: 1600,
                })
              }}
              stretch
            />
          </View>
          <View style={{ gap: 8 }}>
            <Text style={s.note}>{w.livePrefMusic}</Text>
            <ChoicePills
              options={vibeOptions}
              value={contentPrefs.musicVibe}
              onChange={(vibe) => {
                updateContentPrefs({ musicVibe: vibe })
                toast.show({
                  title: w.livePrefUpdated,
                  tone: 'success',
                  duration: 1600,
                })
              }}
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
        {liveStatus.sourceState === 'live' ? w.liveFooter : w.sample}
      </Text>
    </Page>
  )
}
