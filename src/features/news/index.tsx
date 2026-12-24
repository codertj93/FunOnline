/**
 * 资讯域页面集合（N1 · 12–14 资讯列表、频道选择与摘要阅读）
 *
 * 视觉与交互设计：
 * - 列表头图采用报刊头条式卡片（频道徽章 + 宋体大标题 + 导语），其余条目紧凑双栏图文排版；
 * - 详情页使用 RNGH + Reanimated 4 驱动左右轻扫翻篇（避让系统左缘 24pt 返回区），
 *   并保留可见上一篇/下一篇按钮满足读屏与单手操作；
 * - 外跳原文严格经由 allowedURL HTTPS 白名单校验，无摘要授权时展示明确提示与原文入口。
 */
import { usePane } from '@/ui/Window'
import { useState, useEffect, useCallback } from 'react'
import {
  Linking,
  StyleSheet,
  Text,
  View,
} from 'react-native'
import { Gesture, GestureDetector } from 'react-native-gesture-handler'
import Animated, {
  ReduceMotion,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated'
import { scheduleOnRN } from 'react-native-worklets'
import { router, useLocalSearchParams } from 'expo-router'
import { Check, ChannelList, ExternalLink, Journal } from '@/ui/icons'
import { art, articles, useCatalog } from '@/data/catalog'
import { markRead, useLibrary } from '@/data/library'
import { allowedURL } from '@/data/rules'
import { noFeed } from '@/data/scenarios'
import {
  Page,
  Head,
  HomeBar,
  Icon,
  Tap,
  Picture,
  Segments,
  Button,
  Card,
  Badge,
  Empty,
  c,
  s,
} from '@/ui'
import { Feed, useScrollAnchor } from '@/ui/Feed'
import { SpringPressable } from '@/ui/Motion'
import { toast } from '@/ui/Overlay'
import { w } from '@/ui/words'
import { ScenarioNotice, useScenario } from '../Scenarios'
import { back, Like, Gone } from '../library/shared'

/** 资讯主列表页（/news） */
export function News() {
  const { section } = useLocalSearchParams<{ section?: string }>()
  const channel = w.channels[Number(section)] ? Number(section) : 0
  const choose = (i: number) => router.setParams({ section: String(i) })
  const { read } = useLibrary()
  const mode = useScenario()
  const anchor = useScrollAnchor(channel)
  const q = useCatalog('articles')
  const items = (noFeed(mode) ? [] : (q.data ?? [])).filter(
    (x) => !channel || x.channel === w.channels[channel],
  )
  const { fontScale, usable: width } = usePane()

  const open = (id: string) =>
    router.push({
      pathname: '/news/article/[id]',
      params: { id, channel: String(channel) },
    })

  return (
    <Feed<(typeof articles)[number]>
      navigation={
        <HomeBar
          title={w.tabs[1]}
          action={
            <Icon
              icon={ChannelList}
              surface
              label={w.channel}
              onPress={() =>
                router.push({
                  pathname: '/news/channels',
                  params: { current: String(channel) },
                })
              }
            />
          }
        >
          <Segments items={w.channels} active={channel} select={choose} />
        </HomeBar>
      }
      items={items}
      keyOf={(item) => item.id}
      gap={14}
      render={(item, i) => {
        const lead = i === 0
        const stacked = fontScale >= 1.4 || width < 360
        const seen = read.includes(item.id)
        if (lead) {
          return (
            <Card>
              <SpringPressable
                label={`${item.title} ${item.channel} ${item.date}`}
                scaleTo={0.988}
                onPress={() => open(item.id)}
              >
                <Picture src={art[item.pic]} ratio={1.82} radius={0} />
                <View style={{ padding: 16, gap: 10 }}>
                  <View style={s.spread}>
                    <Badge text={item.channel} />
                    <Text style={s.caption}>
                      {item.date}
                      {seen ? '  ·  ' + w.read : ''}
                    </Text>
                  </View>
                  <Text
                    style={[
                      s.feature,
                      { fontSize: 25, lineHeight: 34 },
                      seen && { color: c.muted },
                    ]}
                  >
                    {item.title}
                  </Text>
                  <Text
                    numberOfLines={3}
                    style={[
                      s.body,
                      { fontSize: 15, lineHeight: 23, color: c.muted },
                    ]}
                  >
                    {item.body.split('\n')[0] || w.noSummary}
                  </Text>
                </View>
              </SpringPressable>
            </Card>
          )
        }
        return (
          <Tap
            label={`${item.title} ${item.channel} ${item.date}`}
            onPress={() => open(item.id)}
            style={[
              s.rule,
              {
                gap: 14,
                paddingBottom: 16,
                flexDirection: stacked ? 'column' : 'row',
                alignItems: stacked ? 'stretch' : 'center',
              },
            ]}
          >
            <View
              style={{
                flex: stacked ? undefined : 1,
                justifyContent: 'space-between',
                gap: 8,
              }}
            >
              <Text
                style={[
                  s.label,
                  { fontSize: 17, lineHeight: 24 },
                  seen && { color: c.muted },
                ]}
              >
                {item.title}
              </Text>
              <Text style={s.caption}>
                {item.channel}　·　{item.date.slice(5).replace('-', ' / ')}
                {seen ? '　·　' + w.read : ''}
              </Text>
            </View>
            <View style={{ width: stacked ? '100%' : 96 }}>
              <Picture
                src={art[item.pic]}
                ratio={stacked ? 2 : 1.24}
                radius={10}
              />
            </View>
          </Tap>
        )
      }}
      anchor={anchor}
      refresh={q.refetch}
      loading={q.isFetching}
      footer={
        noFeed(mode) ? null : (
          <Text style={[s.caption, { textAlign: 'center', paddingTop: 6 }]}>
            {w.sample}
          </Text>
        )
      }
    >
      <ScenarioNotice />
      {!noFeed(mode) && !items.length ? (
        <Empty icon={Journal} title={w.missing} />
      ) : null}
    </Feed>
  )
}

/** 资讯频道选择页（/news/channels） */
export function Channels() {
  const { current } = useLocalSearchParams<{ current: string }>()
  return (
    <Page>
      <Head title={w.channel} back={back} />
      <Card>
        {w.channels.map((title, i) => {
          const active = i === Number(current)
          return (
            <Tap
              key={title}
              label={title}
              selected={active}
              style={[
                s.spread,
                i < w.channels.length - 1 && s.rule,
                {
                  minHeight: 58,
                  paddingHorizontal: 16,
                  backgroundColor: active ? c.soft : c.white,
                },
              ]}
              onPress={() =>
                router.dismissTo({
                  pathname: '/news',
                  params: { section: String(i) },
                })
              }
            >
              <Text style={[s.label, active && { color: c.green }]}>
                {title}
              </Text>
              {active ? <Check size={22} color={c.green} /> : null}
            </Tap>
          )
        })}
      </Card>
    </Page>
  )
}

/** 资讯摘要阅读页（/news/article/[id] 及 /library/article/[id]） */
export function Article() {
  const { id, channel } = useLocalSearchParams<{
    id: string
    channel: string
  }>()
  const items = articles.filter(
    (x) => !Number(channel) || x.channel === w.channels[Number(channel)],
  )
  const [index, set] = useState(() => items.findIndex((x) => x.id === id))
  const { usable: width, fontScale } = usePane()
  const mode = useScenario()
  const item = items[index]
  const removed = mode === 'withdrawn' && item?.id === articles[0].id
  const offsetX = useSharedValue(0)

  useEffect(() => {
    if (item && !removed) markRead(item.id)
  }, [item, removed])

  const go = useCallback(
    (nextIndex: number) => {
      if (nextIndex >= 0 && nextIndex < items.length) {
        offsetX.set(0)
        set(nextIndex)
      }
    },
    [items.length, offsetX],
  )

  // 在手指落下时排除左缘，等拖动激活后再读坐标会错过系统返回的起点。
  const pan = Gesture.Pan()
    .hitSlop({ left: -24 })
    .activeOffsetX([-20, 20])
    .failOffsetY([-15, 15])
    .onUpdate((e) => {
      const atEdge =
        (index === 0 && e.translationX > 0) ||
        (index === items.length - 1 && e.translationX < 0)
      offsetX.set(atEdge ? e.translationX * 0.16 : e.translationX * 0.34)
    })
    .onEnd((e, success) => {
      if (
        !success ||
        Math.abs(e.translationX) <= Math.abs(e.translationY) * 1.5
      ) {
        offsetX.set(withTiming(0, { duration: 120 }))
        return
      }
      const enough =
        Math.abs(e.translationX) > width * 0.25 || Math.abs(e.velocityX) > 650
      if (enough) {
        const dir = e.translationX < 0 ? 1 : -1
        const nextIndex = index + dir
        if (nextIndex >= 0 && nextIndex < items.length) {
          scheduleOnRN(go, nextIndex)
          return
        }
      }
      offsetX.set(
        withSpring(0, {
          duration: 260,
          dampingRatio: 0.9,
          reduceMotion: ReduceMotion.System,
        }),
      )
    })

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: offsetX.get() }],
  }))

  if (!item || removed) return <Gone />
  const url = item.url

  return (
    <Page key={item.id}>
      <Head title={item.channel} back={back}>
        <Like key={item.id} kind="articles" id={item.id} />
      </Head>
      <GestureDetector gesture={pan}>
        <Animated.View
          style={[
            { gap: 20, maxWidth: 640, alignSelf: 'center', width: '100%' },
            animatedStyle,
          ]}
        >
          <View style={{ gap: 10 }}>
            <View style={s.spread}>
              <Badge text={item.channel} />
              <Text style={s.caption}>
                {index + 1} / {items.length}
              </Text>
            </View>
            <Text style={[s.feature, { fontSize: 29, lineHeight: 40 }]}>
              {item.title}
            </Text>
            <Text style={s.caption}>
              {w.source}　·　{item.date}
            </Text>
          </View>
          <Picture src={art[item.pic]} ratio={1.72} radius={14} />
          <Text selectable style={[s.body, { fontSize: 18, lineHeight: 33 }]}>
            {item.body || w.noSummary}
          </Text>
          {url && allowedURL(url) ? (
            <Button
              icon={ExternalLink}
              label={w.open}
              onPress={() =>
                void Linking.openURL(url).catch(() =>
                  toast.show({ title: w.linkError, tone: 'error' }),
                )
              }
            />
          ) : null}
          <View
            style={[
              {
                flexDirection: width < 360 || fontScale > 1.3 ? 'column' : 'row',
                gap: 12,
                paddingTop: 14,
                borderTopWidth: StyleSheet.hairlineWidth,
                borderTopColor: c.line,
              },
            ]}
          >
            {[-1, 1].map(step => {
              const next = index + step
              const target = items[next]
              const label = step < 0 ? w.prevArticle : w.nextArticle
              const unavailable = !target || (mode === 'withdrawn' && target.id === articles[0].id)
              return (
                <Tap
                  key={step}
                  label={unavailable ? label : `${label}，${target.title}`}
                  disabled={unavailable}
                  onPress={() => go(next)}
                  style={{ flex: width < 360 || fontScale > 1.3 ? undefined : 1, minHeight: 56, backgroundColor: c.tint, borderRadius: 16, padding: 14, gap: 6 }}
                >
                  <Text style={[s.note, { color: c.green }]}>{label}</Text>
                  {!unavailable && <Text numberOfLines={2} style={s.label}>{target.title}</Text>}
                </Tap>
              )
            })}
          </View>
        </Animated.View>
      </GestureDetector>
    </Page>
  )
}
