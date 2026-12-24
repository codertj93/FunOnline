/**
 * 壁纸域页面集合（W1 推荐/分类/最新 · W2 搜索 · 分类详情）
 *
 * 视觉与交互设计：
 * - 推荐页采用「每日一图」实体画廊框 + 双列/三列策展网格，去除廉价全屏渐变与拥挤徽章；
 * - 分类页使用带底部暗色渐变的摄影主题卡，展示分类名与作品数量，一眼可辨；
 * - 搜索页提供聚焦态松绿边框、内联清空按钮与自动换行的历史标签胶囊；
 * - 分段切换通过 useScrollAnchor 在双端恢复各自滚动锚点。
 */
import { usePhotoOrigin } from '../photoOrigin'
import { grid } from '@/ui/adaptive'
import { usePane } from '@/ui/Window'
import { useState, useRef, useMemo, type ReactNode } from 'react'
import {
  View,
  Text,
  TextInput,
  StyleSheet,
  type TextInputInstance,
} from 'react-native'
import { LinearGradient } from 'expo-linear-gradient'
import { router, useLocalSearchParams } from 'expo-router'
import { Search, ArrowRight, Close, Landscape } from '@/ui/icons'
import { art, photos, useCatalog } from '@/data/catalog'
import { noFeed } from '@/data/scenarios'
import { filtered, term } from '@/data/rules'
import { useLibrary, updateHistory } from '@/data/library'
import {
  Head,
  HomeBar,
  Icon,
  Tap,
  Grid,
  Picture,
  Segments,
  Button,
  Empty,
  Card,
  Badge,
  c,
  s,
} from '@/ui'
import { Feed, useScrollAnchor, type ScrollAnchor } from '@/ui/Feed'
import { SpringPressable } from '@/ui/Motion'
import { toast } from '@/ui/Overlay'
import { w } from '@/ui/words'
import { ScenarioNotice, useScenario } from '../Scenarios'
import { back, clearHistory, Gone, Like } from '../library/shared'

const topics = Array.from(new Set(photos.flatMap((x) => x.tags))).filter((x) =>
  [
    '自然',
    '沙漠',
    '海岸',
    '抽象',
    '音乐',
    '耳机',
    '城市',
    '植物',
    '建筑',
    '海洋',
  ].includes(x),
)

/** 虚拟化双列/三列壁纸画廊容器 */
function Gallery({
  navigation,
  items,
  children,
  skip = 0,
  footer,
  anchor,
  refresh,
  loading,
}: {
  navigation?: ReactNode
  items: typeof photos
  children: ReactNode
  skip?: number
  footer?: ReactNode
  anchor?: ScrollAnchor
  refresh?: () => void
  loading?: boolean
}) {
  const { usable: width, fontScale } = usePane()
  const origin = usePhotoOrigin()
  const cols = grid(width, fontScale)
  const rows = items.slice(skip).filter((_, i) => i % cols === 0)
  return (
    <Feed
      navigation={navigation}
      items={rows}
      initialRows={skip > 0 ? 1 : 3}
      groupIds={rows.map((_, row) => items.slice(skip + row * cols, skip + (row + 1) * cols).map(x => x.id))}
      anchor={anchor}
      refresh={refresh}
      loading={loading}
      footer={footer}
      gap={14}
      keyOf={(x) => x.id}
      render={(_, row) => (
        <View style={[s.row, { alignItems: 'flex-start', gap: 12 }]}>
          {Array.from({ length: cols }, (_, i) => {
            const x = items[skip + row * cols + i]
            return x ? (
              <SpringPressable
                key={x.id}
                label={x.title}
                scaleTo={0.975}
                onPress={() => origin.open(x.id, items.map(item => item.id))}
                style={{ flex: 1, gap: 8 }}
              >
                <View collapsable={false} ref={origin.bind(x.id)}>
                  <Picture src={art[x.pic]} ratio={0.78} radius={14} />
                </View>
                <View style={{ paddingHorizontal: 2, gap: 2 }}>
                  <Text
                    numberOfLines={1}
                    style={[s.label, { fontSize: 15, lineHeight: 20 }]}
                  >
                    {x.title}
                  </Text>
                  <Text numberOfLines={1} style={s.caption}>
                    {x.tags[0]}
                    {!x.save ? ' · 仅预览' : ''}
                  </Text>
                </View>
              </SpringPressable>
            ) : (
              <View key={i} style={{ flex: 1 }} />
            )
          })}
        </View>
      )}
    >
      {children}
    </Feed>
  )
}

/** 壁纸主栏目（推荐 / 分类 / 最新） */
export function Wallpapers() {
  const origin = usePhotoOrigin()
  const [index, set] = useState(0)
  const mode = useScenario()
  const anchor = useScrollAnchor(index)
  const { height, usable: width } = usePane()
  const query = useCatalog('photos')
  const hidden = noFeed(mode)
  const items = useMemo(
    () => hidden ? [] : filtered(query.data ?? [], '', '', index === 2),
    [query.data, hidden, index],
  )
  const first = items[0]

  return (
    <Gallery
      navigation={
        <HomeBar
          title={w.tabs[0]}
          action={
            <Icon
              icon={Search}
              surface
              label={w.search}
              onPress={() => router.push('/search')}
            />
          }
        >
          <Segments items={w.wall} active={index} select={set} />
        </HomeBar>
      }
      items={index === 1 ? [] : items}
      skip={index === 0 ? 1 : 0}
      footer={
        noFeed(mode) ? null : (
          <Text style={[s.caption, { textAlign: 'center', paddingTop: 8 }]}>
            {w.sample}
          </Text>
        )
      }
      anchor={anchor}
      refresh={query.refetch}
      loading={query.isFetching}
    >
      <ScenarioNotice />
      {index === 1 ? (
        noFeed(mode) ? null : (
          <Grid>
            {topics.map((tag) => {
              const matched = items.filter((x) => x.tags.includes(tag))
              const cover = matched[0]?.pic ?? 0
              return (
                <SpringPressable
                  key={tag}
                  label={tag}
                  scaleTo={0.97}
                  onPress={() =>
                    router.push({
                      pathname: '/category/[id]',
                      params: { id: tag },
                    })
                  }
                  style={{
                    borderRadius: 16,
                    borderCurve: 'continuous',
                    overflow: 'hidden',
                    backgroundColor: c.dark,
                  }}
                >
                  <Picture src={art[cover]} ratio={1.12} radius={16} />
                  <LinearGradient
                    colors={['transparent', 'rgba(10, 28, 22, 0.82)']}
                    style={{
                      position: 'absolute',
                      left: 0,
                      right: 0,
                      bottom: 0,
                      paddingHorizontal: 14,
                      paddingTop: 32,
                      paddingBottom: 12,
                      gap: 2,
                    }}
                  >
                    <Text style={[s.label, { color: c.white, fontSize: 17 }]}>
                      {tag}
                    </Text>
                    <Text
                      style={[s.caption, { color: 'rgba(255,255,255,0.78)' }]}
                    >
                      {matched.length} {w.photosCountUnit}
                    </Text>
                  </LinearGradient>
                </SpringPressable>
              )
            })}
          </Grid>
        )
      ) : !first ? (
        noFeed(mode) ? null : (
          <Empty icon={Landscape} title={w.empty} />
        )
      ) : index === 2 ? null : (
        <>
          <Card>
            <SpringPressable
              label={first.title}
              scaleTo={0.988}
              onPress={() => origin.open(first.id, items.map(item => item.id))}
            >
              <View collapsable={false} ref={origin.bind(first.id)} style={{ position: 'relative' }}>
                <Picture
                  src={art[first.pic]}
                  ratio={height < 700 || width >= 600 ? 1.32 : 1.04}
                  radius={0}
                  focusY={78}
                  priority="high"
                />
                <View style={{ position: 'absolute', top: 14, left: 14 }}>
                  <Badge text={w.featured} tone="dark" />
                </View>
              </View>
            </SpringPressable>
            <View
              style={[
                s.row,
                { paddingHorizontal: 16, paddingVertical: 14, gap: 12 },
              ]}
            >
              <Tap
                style={{ flex: 1, gap: 4 }}
                label={first.title}
                onPress={() => origin.open(first.id, items.map(item => item.id))}
              >
                <Text style={s.feature}>{first.title}</Text>
                <Text style={s.caption}>
                  {first.tags.slice(0, 3).join(' · ')}
                </Text>
              </Tap>
              <Like id={first.id} kind="photos" />
            </View>
          </Card>
          <View style={[s.spread, { paddingTop: 6, marginBottom: -4 }]}>
            <Text style={s.section}>{w.discover}</Text>
            <Tap
              label={w.latest}
              onPress={() => set(2)}
              style={[s.row, { minHeight: 44, gap: 4 }]}
            >
              <Text style={[s.note, { color: c.green, fontWeight: '600' }]}>
                {w.latest}
              </Text>
              <ArrowRight size={16} color={c.green} />
            </Tap>
          </View>
        </>
      )}
    </Gallery>
  )
}

/** 独立分类作品列表页（/category/[id]） */
export function Category() {
  const { id } = useLocalSearchParams<{ id: string }>()
  if (!topics.includes(id)) return <Gone />
  const items = filtered(photos, id, '', false)
  return (
    <Gallery items={items}>
      <Head title={id} back={back} />
      <Text style={s.caption}>
        {items.length} {w.photosCountUnit}
      </Text>
    </Gallery>
  )
}

/** 壁纸搜索页（W2 · 05–07）：支持 1–40 字去空格校验、最近 10 条历史去重与清空确认 */
export function SearchPage() {
  const [input, set] = useState('')
  const [q, query] = useState('')
  const [focused, setFocused] = useState(false)
  const { history } = useLibrary()
  const box = useRef<TextInputInstance>(null)

  function submit(raw: string) {
    const t = term(raw)
    if (!t) return
    box.current?.blur()
    set(t)
    query(t)
    if (!updateHistory(t)) {
      toast.show({ title: w.historyError, tone: 'error' })
    }
  }

  const items = filtered(photos, '', q, false)
  return (
    <Gallery items={q ? items : []}>
      <Head title={w.search} back={back} />
      <View style={[s.row, { flexWrap: 'wrap' }]}>
        <View
          style={[
            s.row,
            {
              flex: 1,
              minWidth: 200,
              minHeight: 52,
              backgroundColor: c.white,
              borderRadius: 14,
              borderCurve: 'continuous',
              borderWidth: 1.5,
              borderColor: focused ? c.green : c.line,
              paddingLeft: 14,
              paddingRight: 4,
              gap: 6,
            },
          ]}
        >
          <Search size={18} color={focused ? c.green : c.muted} />
          <TextInput
            ref={box}
            style={{ flex: 1, fontSize: 16, color: c.ink, paddingVertical: 10 }}
            placeholderTextColor={c.muted}
            accessibilityLabel={w.search}
            autoFocus
            returnKeyType="search"
            value={input}
            placeholder={w.hint}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            onChangeText={(v) => {
              set(v)
              query('')
            }}
            onSubmitEditing={() => submit(input)}
          />
          {input ? (
            <Icon
              icon={Close}
              size={16}
              color={c.muted}
              label={w.clearInput}
              onPress={() => {
                set('')
                query('')
                box.current?.focus()
              }}
            />
          ) : null}
        </View>
        <Button
          label={w.search}
          disabled={!term(input)}
          onPress={() => submit(input)}
        />
      </View>
      {Array.from(input.trim()).length > 40 && (
        <Text style={[s.note, { color: c.red }]}>{w.tooLong}</Text>
      )}
      {q ? (
        items.length ? <Text accessibilityLiveRegion="polite" style={s.caption}>{w.matches(items.length)}</Text> : (
          <Empty icon={Search} title={w.empty} body={w.suggest} action={<Button soft label={w.editSearch} onPress={() => box.current?.focus()} />} />
        )
      ) : history.length ? (
        <View style={{ gap: 12 }}>
          <View style={s.spread}>
            <Text style={s.section}>{w.recent}</Text>
            <Button plain label={w.clear} onPress={() => void clearHistory()} />
          </View>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
            {history.map((t) => (
              <SpringPressable
                key={t}
                label={t}
                haptic
                scaleTo={0.96}
                onPress={() => submit(t)}
                style={{
                  minHeight: 44,
                  paddingHorizontal: 16,
                  paddingVertical: 10,
                  borderRadius: 12,
                  borderCurve: 'continuous',
                  backgroundColor: c.white,
                  borderWidth: StyleSheet.hairlineWidth,
                  borderColor: c.line,
                  justifyContent: 'center',
                }}
              >
                <Text style={[s.body, { fontSize: 15, color: c.ink }]}>
                  {t}
                </Text>
              </SpringPressable>
            ))}
          </View>
        </View>
      ) : (
        <Empty icon={Search} title={w.noHistory} />
      )}
    </Gallery>
  )
}
