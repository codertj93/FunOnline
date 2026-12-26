/**
 * M1 · 歌单详情页与曲目行列表（src/features/music/Playlist.tsx）
 *
 * 复用统一虚拟化列表容器（Feed）与全局唯一根会话，展示歌单封面、风格标签与曲目序号，
 * 当前在播曲目自动高亮并呈现声波状态标识。
 */
import type { ReactNode } from 'react'
import { Text, View } from 'react-native'
import { router, useLocalSearchParams } from 'expo-router'
import { art, lists } from '@/data/catalog'
import { findTrack } from '@/data/localTracks'
import { current, play, useSession } from '@/platform/player'
import { Badge, Card, Head, radii, Tap, useTheme } from '@/ui'
import { Feed } from '@/ui/Feed'
import { Play, Wave } from '@/ui/icons'
import { SpringPressable } from '@/ui/Motion'
import { Sleeve } from '@/ui/Record'
import { w } from '@/ui/words'
import { back, Gone, Like } from '../library/shared'

/** 曲目列表组件（歌单详情） */
function Rows({
  ids,
  children,
}: {
  ids: string[]
  children: ReactNode
}) {
  const { colors, styles: ts } = useTheme()
  const active = useSession((state) =>
    state.dismissed ? undefined : current(state),
  )
  return (
    <Feed<string>
      items={ids}
      gap={0}
      keyOf={(id) => id}
      render={(id, i) => {
        const t = findTrack(id)
        const isCurrent = active?.id === id
        return (
          <View
            style={[
              ts.row,
              ts.rule,
              {
                paddingVertical: 10,
                paddingHorizontal: 6,
                backgroundColor: isCurrent ? colors.soft : 'transparent',
                borderRadius: isCurrent ? radii.chip : 0,
              },
            ]}
          >
            <Tap
              style={[ts.row, { flex: 1, minHeight: 48, gap: 12 }]}
              label={t?.title ?? w.missing}
              disabled={!t}
              onPress={() => {
                play(ids, i)
                router.push('/player')
              }}
            >
              <Text
                style={[
                  ts.note,
                  {
                    width: 24,
                    textAlign: 'center',
                    color: isCurrent ? colors.green : colors.muted,
                    fontWeight: isCurrent ? '700' : '400',
                  },
                ]}
              >
                {String(i + 1).padStart(2, '0')}
              </Text>
              <View style={{ flex: 1, gap: 2 }}>
                <Text
                  style={[
                    ts.label,
                    { color: isCurrent ? colors.green : colors.ink },
                  ]}
                >
                  {t?.title ?? w.missing}
                </Text>
                <Text style={ts.caption}>{t?.artist ?? w.artist}</Text>
              </View>
              {isCurrent ? <Wave size={20} color={colors.green} /> : null}
            </Tap>
            <Like id={id} kind="tracks" />
          </View>
        )
      }}
    >
      {children}
    </Feed>
  )
}

/** 歌单详情页（/music/playlist/[id]） */
export function Playlist() {
  const { colors, styles: ts } = useTheme()
  const { id } = useLocalSearchParams<{ id: string }>()
  const list = lists.find((x) => x.id === id)
  if (!list) return <Gone />
  return (
    <Rows ids={list.ids}>
      <Head title={w.list} back={back} />
      <Card style={{ padding: 20, alignItems: 'center', gap: 14 }}>
        <View style={{ width: '58%', maxWidth: 240 }}>
          <Sleeve id={list.id} src={art[list.pic]} />
        </View>
        <View style={{ alignItems: 'center', gap: 6 }}>
          <Badge text={list.genre} />
          <Text style={[ts.feature, { textAlign: 'center' }]}>
            {list.title}
          </Text>
          <Text style={[ts.caption, { textAlign: 'center' }]}>
            {w.artist}　·　{list.ids.length} {w.count}
          </Text>
        </View>
        <SpringPressable
          label={`${w.playAll} ${list.title}`}
          haptic
          onPress={() => {
            play(list.ids, 0)
            router.push('/player')
          }}
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: 8,
            minHeight: 46,
            paddingHorizontal: 24,
            borderRadius: 999,
            backgroundColor: colors.green,
          }}
        >
          <Play size={16} color={colors.onPrimary} active />
          <Text style={[ts.label, { color: colors.onPrimary, fontSize: 15 }]}>
            {w.playAll}
          </Text>
        </SpringPressable>
      </Card>
    </Rows>
  )
}
