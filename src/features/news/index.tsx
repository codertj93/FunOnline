/**
 * N1 · 阅读首页、个人随笔与频道页
 *
 * 演进特性：
 * - 采用原生水平分页容器（TabPager）挂载 4 个独立虚拟化列表（精选 / 摄影 / 随笔 / 我的随笔），
 *   手势拖拽时相邻页面 1:1 跟手滑入，顶部标题高亮与橙色指示条通过 UI 线程连续 progress 实时同步，
 *   彻底根治单列表替换数据源引起的切段抖动；
 * - 支持「我的随笔」本地创作、编辑、删除与自动草稿恢复，并全量接入全局日夜主题。
 */
import { useCallback, useMemo, useState } from 'react'
import { router, useLocalSearchParams } from 'expo-router'
import { Text, View } from 'react-native'
import {
  articleCoverSource,
  refreshLiveContent,
  shouldShowSkeleton,
  useLiveArticles,
  useLiveStatus,
} from '@/data/live'
import type { CatalogArticle } from '@/data/liveSources'
import { useLibrary } from '@/data/library'
import {
  deleteLocalNote,
  isCoverUriReferenced,
  noteCoverSource,
  useLocalNotes,
  type LocalNote,
} from '@/data/notes'
import { deleteNoteCoverFile } from '@/platform/pickCoverImage'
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
  radii,
  SafeScreen,
  Segments,
  Tap,
  useTheme,
} from '@/ui'
import { ChannelList, Check, Edit, Journal, Plus, Trash } from '@/ui/icons'
import { FeedList } from '@/ui/Feed'
import { NewsSkeleton } from '@/ui/Skeleton'
import { TabPager, useTabPager } from '@/ui/TabPager'
import { dialog, toast } from '@/ui/Overlay'
import { usePane } from '@/ui/Window'
import { w } from '@/ui/words'
import { back, Like } from '../library/shared'
import { copy } from './copy'
import { readingList, sectionNumber } from './model'

export { Article } from './Article'

type ReadingEntry = CatalogArticle | LocalNote

/** 阅读首页。四段独立分页原生滑动 + UI 线程标题联动，零抖动。 */
export function News() {
  const { colors, styles: s } = useTheme()
  const params = useLocalSearchParams<{ section?: string; segment?: string }>()
  const channel = sectionNumber(params.section, w.channels.length)
  const routeSegment = sectionNumber(params.segment, copy.sections.length)
  // 用路由快照配对本地分段态，外部路由变化（如频道筛选返回）即时同步且手势切段不触发路由重排
  const [selection, setSelection] = useState({
    route: routeSegment,
    value: routeSegment,
  })
  const section =
    selection.route === routeSegment ? selection.value : routeSegment
  const setSection = useCallback(
    (next: number) => setSelection({ route: routeSegment, value: next }),
    [routeSegment],
  )

  const pager = useTabPager(copy.sections.length, section, setSection)
  const { read } = useLibrary()
  const localNotes = useLocalNotes()
  const liveArticles = useLiveArticles()
  const { refreshing, sourceState, liveArticlesCount } = useLiveStatus()
  const showSkeleton = shouldShowSkeleton({
    sourceState,
    refreshing,
    hasDomainLiveItems: liveArticlesCount > 0,
  })
  const isMyNotes = section === 3

  const { fontScale, usable: width } = usePane()
  const stacked = fontScale >= 1.4 || width < 340

  function open(id: string, tabIndex: number) {
    router.push({
      pathname: '/news/article/[id]',
      params: { id, channel: String(channel), segment: String(tabIndex) },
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
      void deleteNoteCoverFile(note.coverUri, { keepIfReferenced: isCoverUriReferenced })
      toast.show({ title: copy.noteDeleted, tone: 'info' })
    }
  }

  function renderReadingEntry(
    item: ReadingEntry,
    i: number,
    tabIndex: number,
  ) {
    const isNote = 'isLocal' in item
    const seen = !isNote && read.includes(item.id)
    const label = [
      item.title,
      item.channel,
      item.date,
      seen ? w.read : '',
    ].join(' ')

    if ('isLocal' in item) {
      return (
        <Card style={{ padding: 14, gap: 10 }}>
          <Tap
            label={label}
            onPress={() => open(item.id, tabIndex)}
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
                radius={radii.thumb}
                kind="article"
              />
            </View>
            <View style={{ flex: stacked ? undefined : 1, gap: 6 }}>
              <View style={[s.spread, { flexWrap: 'wrap' }]}>
                <Badge text={item.channel} />
                <Text style={s.caption}>{item.date}</Text>
              </View>
              <Text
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

    if (i === 0) {
      return (
        <Tap
          label={label}
          style={{ gap: 12 }}
          onPress={() => open(item.id, tabIndex)}
        >
          <Picture
            src={articleCoverSource(item)}
            ratio={1.64}
            radius={radii.media}
            focusY={item.pic === 7 ? 72 : 50}
            kind="article"
          />
          <View style={[s.spread, { flexWrap: 'wrap' }]}>
            <Text style={s.eyebrow}>
              {item.sourceName ?? item.channel}　/　{copy.number(i + 1)}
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
    }

    return (
      <View style={[s.row, s.rule, { paddingBottom: 12 }]}>
        <Tap
          label={label}
          onPress={() => open(item.id, tabIndex)}
          style={{
            flex: 1,
            flexDirection: stacked ? 'column' : 'row',
            gap: 14,
            alignItems: stacked ? 'stretch' : 'center',
          }}
        >
          <View style={{ width: stacked ? '100%' : 99 }}>
            <Picture
              src={articleCoverSource(item)}
              ratio={stacked ? 2 : 1.18}
              radius={radii.thumb}
              kind="article"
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
              {item.sourceName ?? item.channel} · {item.date.slice(5)}
              {seen ? ' · ' + w.read : ''}
            </Text>
          </View>
        </Tap>
        <Like kind="articles" id={item.id} />
      </View>
    )
  }

  const activeChannel = channel ? w.channels[channel] : undefined
  // 缓存四个分段的数据源数组引用，避免点击切换或已读状态更新时触发无关分页的 FlatList 重建
  const sectionLists = useMemo<ReadingEntry[][]>(() => {
    const base = showSkeleton ? [] : liveArticles
    return [
      readingList(base, 0, activeChannel),
      readingList(base, 1, activeChannel),
      readingList(base, 2, activeChannel),
      localNotes,
    ]
  }, [showSkeleton, liveArticles, activeChannel, localNotes])

  const pages = copy.sections.map((_, tabIndex) => {
    const tabIsMyNotes = tabIndex === 3
    const tabSkeleton = !tabIsMyNotes && showSkeleton
    const tabItems = sectionLists[tabIndex] ?? []

    return (
      <FeedList<ReadingEntry>
        key={tabIndex}
        items={tabItems}
        keyOf={(item) => item.id}
        gap={12}
        scrollToTop={section === tabIndex}
        render={(item, i) => renderReadingEntry(item, i, tabIndex)}
        refresh={
          tabIsMyNotes
            ? undefined
            : () => {
                void refreshLiveContent(true)
              }
        }
        loading={!tabIsMyNotes && refreshing && !tabSkeleton}
        footer={
          !tabIsMyNotes && !tabSkeleton ? (
            <Text style={[s.caption, { textAlign: 'center' }]}>
              {sourceState === 'live' ? w.liveFooter : w.sample}
            </Text>
          ) : null
        }
      >
        {tabSkeleton ? <NewsSkeleton /> : null}
        {tabIsMyNotes && tabItems.length > 0 ? (
          <Button
            soft
            icon={Plus}
            label={copy.writeNote}
            onPress={() => router.push('/news/compose')}
          />
        ) : null}
        {!tabIsMyNotes && !tabSkeleton && channel > 0 && (
          <Tap
            label={copy.reset}
            onPress={() => router.setParams({ section: '0' })}
            style={[s.spread, { minHeight: 48 }]}
          >
            <Text style={s.label}>{w.channels[channel]}</Text>
            <Text style={[s.note, { color: colors.green }]}>{copy.reset}</Text>
          </Tap>
        )}
        {tabIsMyNotes && !tabItems.length ? (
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
        {!tabIsMyNotes && !tabSkeleton && !tabItems.length && (
          <Empty icon={Journal} title={copy.empty} />
        )}
      </FeedList>
    )
  })

  return (
    <SafeScreen>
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
                surface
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
        <Segments
          items={copy.sections}
          active={section}
          progress={pager.progress}
          select={pager.goTo}
        />
      </HomeBar>
      <TabPager controller={pager} pages={pages} />
    </SafeScreen>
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
