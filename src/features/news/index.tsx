/** N1 · 阅读首页与频道页。编辑分段和原频道查询分别记忆，详情使用同一规则重建列表。 */
import { router, useLocalSearchParams } from 'expo-router'
import { Text, View } from 'react-native'
import { art, articles, useCatalog } from '@/data/catalog'
import { useLibrary } from '@/data/library'
import { noFeed } from '@/data/scenarios'
import {
  Page,
  Head,
  HomeBar,
  Icon,
  Tap,
  Picture,
  Segments,
  Card,
  Empty,
  c,
  s,
} from '@/ui'
import { ChannelList, Check, Journal } from '@/ui/icons'
import { Feed, useScrollAnchor } from '@/ui/Feed'
import { SegmentSwipe } from '@/ui/SegmentSwipe'
import { usePane } from '@/ui/Window'
import { w } from '@/ui/words'
import { ScenarioNotice, useScenario } from '../Scenarios'
import { back, Like } from '../library/shared'
import { copy } from './copy'
import { readingList, sectionNumber } from './model'

export { Article } from './Article'

/** 阅读首页。频道有独立旧链接，V5 分段使用独立参数避免混淆频道下标。 */
export function News() {
  const params = useLocalSearchParams<{ section?: string; segment?: string }>()
  const channel = sectionNumber(params.section, w.channels.length)
  const section = sectionNumber(params.segment, copy.sections.length)
  const choose = (i: number) => router.setParams({ segment: String(i) })
  const { read } = useLibrary()
  const mode = useScenario()
  const anchor = useScrollAnchor(channel * copy.sections.length + section)
  const q = useCatalog('articles')
  const items = readingList(
    noFeed(mode) ? [] : (q.data ?? []),
    section,
    channel ? w.channels[channel] : undefined,
    mode === 'withdrawn' ? articles[0].id : undefined,
  )
  const { fontScale, usable: width } = usePane()
  const stacked = fontScale >= 1.4 || width < 340
  function open(id: string) {
    router.push({
      pathname: '/news/article/[id]',
      params: { id, channel: String(channel), segment: String(section) },
    })
  }
  return (
    <SegmentSwipe
      index={section}
      count={copy.sections.length}
      onChange={choose}
    >
      <Feed<(typeof articles)[number]>
        navigation={
          <HomeBar
            title={copy.reading}
            action={
              <Icon
                icon={ChannelList}
                label={channel ? copy.choose(w.channels[channel]) : w.channel}
                onPress={() =>
                  router.push({
                    pathname: '/news/channels',
                    params: { current: String(channel) },
                  })
                }
              />
            }
          >
            <Segments items={copy.sections} active={section} select={choose} />
          </HomeBar>
        }
        items={items}
        keyOf={(item) => item.id}
        gap={12}
        render={(item, i) => {
          const seen = read.includes(item.id)
          const label = [
            item.title,
            item.channel,
            item.date,
            seen ? w.read : '',
          ].join(' ')
          if (i === 0)
            return (
              <Tap
                label={label}
                style={{ gap: 12 }}
                onPress={() => open(item.id)}
              >
                <Picture
                  src={art[item.pic]}
                  ratio={1.64}
                  radius={8}
                  focusY={item.pic === 7 ? 72 : 50}
                />
                <View style={s.spread}>
                  <Text style={s.eyebrow}>
                    {item.channel}　/　{copy.number(i + 1)}
                  </Text>
                  <Text style={s.caption}>
                    {item.date}
                    {seen ? ' · ' + w.read : ''}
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
              </Tap>
            )
          return (
            <View style={[s.row, s.rule, { paddingBottom: 12 }]}>
              <Tap
                label={label}
                onPress={() => open(item.id)}
                style={{
                  flex: 1,
                  flexDirection: stacked ? 'column' : 'row',
                  gap: 14,
                  alignItems: stacked ? 'stretch' : 'center',
                }}
              >
                <View style={{ width: stacked ? '100%' : 99 }}>
                  <Picture
                    src={art[item.pic]}
                    ratio={stacked ? 2 : 1.18}
                    radius={6}
                  />
                </View>
                <View style={{ flex: stacked ? undefined : 1, gap: 6 }}>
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
                    {item.channel} · {item.date.slice(5)}
                    {seen ? ' · ' + w.read : ''}
                  </Text>
                </View>
              </Tap>
              <Like kind="articles" id={item.id} />
            </View>
          )
        }}
        anchor={anchor}
        refresh={q.refetch}
        loading={q.isFetching}
        footer={
          noFeed(mode) ? null : (
            <Text style={[s.caption, { textAlign: 'center' }]}>{w.sample}</Text>
          )
        }
      >
        <ScenarioNotice />
        {channel > 0 && (
          <Tap
            label={copy.reset}
            onPress={() => router.setParams({ section: '0' })}
            style={[s.spread, { minHeight: 48 }]}
          >
            <Text style={s.label}>{w.channels[channel]}</Text>
            <Text style={[s.note, { color: c.green }]}>{copy.reset}</Text>
          </Tap>
        )}
        {!noFeed(mode) && !items.length && (
          <Empty icon={Journal} title={copy.empty} />
        )}
      </Feed>
    </SegmentSwipe>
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
                  params: { section: String(i), segment: '0' },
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
