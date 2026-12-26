/**
 * N1 · 阅读首页、个人随笔与频道页
 *
 * 演进特性：
 * - 固定顶栏与分段条绝不跟随横向手势位移，通过 Feed 内置 swipe 实现丝滑零抖动切段；
 * - 新增「我的随笔」独立分段与右上角「写随笔」入口，支持本地创作、编辑、删除与自动草稿恢复；
 * - 全量接入全局日夜主题（useTheme），频道页与列表卡片自动适配深浅外观。
 */
import { router, useLocalSearchParams } from 'expo-router'
import { Text, View } from 'react-native'
import { art, articles, useCatalog } from '@/data/catalog'
import { useLibrary } from '@/data/library'
import {
  deleteLocalNote,
  noteCoverSource,
  useLocalNotes,
  type LocalNote,
} from '@/data/notes'
import { deleteNoteCoverFile } from '@/platform/pickCoverImage'
import { noFeed } from '@/data/scenarios'
import {
  Badge,
  Button,
  Card,
  Empty,
  Head,
  HomeBar,
  Icon,
  Page,
  Picture,
  Segments,
  Tap,
  useTheme,
} from '@/ui'
import { ChannelList, Check, Edit, Journal, Plus, Trash } from '@/ui/icons'
import { Feed, useScrollAnchor } from '@/ui/Feed'
import { dialog, toast } from '@/ui/Overlay'
import { usePane } from '@/ui/Window'
import { w } from '@/ui/words'
import { ScenarioNotice, useScenario } from '../Scenarios'
import { back, Like } from '../library/shared'
import { copy } from './copy'
import { readingList, sectionNumber } from './model'

export { Article } from './Article'

type ReadingEntry = (typeof articles)[number] | LocalNote

/** 阅读首页。支持精选/摄影/随笔/我的随笔四段切换与个人随笔本地创作。 */
export function News() {
  const { colors, styles: s } = useTheme()
  const params = useLocalSearchParams<{ section?: string; segment?: string }>()
  const channel = sectionNumber(params.section, w.channels.length)
  const section = sectionNumber(params.segment, copy.sections.length)
  const choose = (i: number) => router.setParams({ segment: String(i) })
  const { read } = useLibrary()
  const localNotes = useLocalNotes()
  const mode = useScenario()
  const anchor = useScrollAnchor(channel * copy.sections.length + section)
  const q = useCatalog('articles')
  const isMyNotes = section === 3

  const items: ReadingEntry[] = isMyNotes
    ? localNotes
    : readingList(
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

  async function removeNote(note: LocalNote) {
    const confirmed = await dialog.confirm({
      title: copy.deleteNoteTitle,
      message: copy.deleteNoteMessage,
      confirmLabel: w.remove,
      cancelLabel: w.cancel,
      destructive: true,
    })
    if (!confirmed) return
    if (deleteLocalNote(note.id)) {
      void deleteNoteCoverFile(note.coverUri)
      toast.show({ title: copy.noteDeleted, tone: 'info' })
    }
  }

  return (
    <Feed<ReadingEntry>
      swipe={{ index: section, count: copy.sections.length, onChange: choose }}
      navigation={
        <HomeBar
          title={copy.reading}
          action={
            <View style={s.row}>
              <Icon
                icon={Edit}
                surface
                label={copy.writeNote}
                onPress={() => router.push('/news/compose')}
              />
              {!isMyNotes ? (
                <Icon
                  icon={ChannelList}
                  label={
                    channel ? copy.choose(w.channels[channel]) : w.channel
                  }
                  onPress={() =>
                    router.push({
                      pathname: '/news/channels',
                      params: { current: String(channel) },
                    })
                  }
                />
              ) : null}
            </View>
          }
        >
          <Segments items={copy.sections} active={section} select={choose} />
        </HomeBar>
      }
      items={items}
      keyOf={(item) => item.id}
      gap={12}
      render={(item, i) => {
        const isNote = 'isLocal' in item && item.isLocal
        const seen = !isNote && read.includes(item.id)
        const label = [
          item.title,
          item.channel,
          item.date,
          seen ? w.read : '',
        ].join(' ')

        if (isNote) {
          return (
            <Card style={{ padding: 14, gap: 10 }}>
              <Tap
                label={label}
                onPress={() => open(item.id)}
                style={{
                  flexDirection: stacked ? 'column' : 'row',
                  gap: 14,
                  alignItems: stacked ? 'stretch' : 'center',
                }}
              >
                <View style={{ width: stacked ? '100%' : 96 }}>
                  <Picture
                    src={noteCoverSource(item)}
                    ratio={stacked ? 2 : 1.15}
                    radius={8}
                  />
                </View>
                <View style={{ flex: stacked ? undefined : 1, gap: 6 }}>
                  <View style={s.spread}>
                    <Badge text={item.channel} />
                    <Text style={s.caption}>{item.date}</Text>
                  </View>
                  <Text
                    numberOfLines={2}
                    style={[s.label, { fontSize: 17, lineHeight: 24 }]}
                  >
                    {item.title}
                  </Text>
                  <Text numberOfLines={2} style={s.caption}>
                    {item.body}
                  </Text>
                </View>
              </Tap>
              <View
                style={[
                  s.spread,
                  {
                    paddingTop: 6,
                    borderTopWidth: 0.5,
                    borderColor: colors.line,
                  },
                ]}
              >
                <Text style={s.caption}>{copy.noteSource}</Text>
                <View style={[s.row, { gap: 2 }]}>
                  <Icon
                    icon={Edit}
                    size={18}
                    color={colors.muted}
                    label={copy.editNote}
                    onPress={() =>
                      router.push({
                        pathname: '/news/compose',
                        params: { id: item.id },
                      })
                    }
                  />
                  <Like kind="articles" id={item.id} />
                  <Icon
                    icon={Trash}
                    size={18}
                    color={colors.muted}
                    label={w.remove}
                    onPress={() => void removeNote(item)}
                  />
                </View>
              </View>
            </Card>
          )
        }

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
                  seen && { color: colors.muted },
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
                    seen && { color: colors.muted },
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
      refresh={isMyNotes ? undefined : q.refetch}
      loading={!isMyNotes && q.isFetching}
      footer={
        !isMyNotes && !noFeed(mode) ? (
          <Text style={[s.caption, { textAlign: 'center' }]}>{w.sample}</Text>
        ) : null
      }
    >
      <ScenarioNotice />
      {isMyNotes && items.length > 0 ? (
        <Button
          soft
          icon={Plus}
          label={copy.writeNote}
          onPress={() => router.push('/news/compose')}
        />
      ) : null}
      {!isMyNotes && channel > 0 && (
        <Tap
          label={copy.reset}
          onPress={() => router.setParams({ section: '0' })}
          style={[s.spread, { minHeight: 48 }]}
        >
          <Text style={s.label}>{w.channels[channel]}</Text>
          <Text style={[s.note, { color: colors.green }]}>{copy.reset}</Text>
        </Tap>
      )}
      {isMyNotes && !items.length ? (
        <Empty
          icon={Edit}
          title={copy.noteEmpty}
          body={copy.noteEmptyBody}
          action={
            <Button
              icon={Plus}
              label={copy.writeNote}
              onPress={() => router.push('/news/compose')}
            />
          }
        />
      ) : null}
      {!isMyNotes && !noFeed(mode) && !items.length && (
        <Empty icon={Journal} title={copy.empty} />
      )}
    </Feed>
  )
}

/** 资讯频道选择页（/news/channels） */
export function Channels() {
  const { colors, styles: s } = useTheme()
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
                  backgroundColor: active ? colors.soft : colors.white,
                },
              ]}
              onPress={() =>
                router.dismissTo({
                  pathname: '/news',
                  params: { section: String(i), segment: '0' },
                })
              }
            >
              <Text style={[s.label, active && { color: colors.green }]}>
                {title}
              </Text>
              {active ? <Check size={22} color={colors.green} /> : null}
            </Tap>
          )
        })}
      </Card>
    </Page>
  )
}
