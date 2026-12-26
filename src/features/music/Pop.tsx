/** M1 · 流行乐库。随包曲目复用全局播放会话，第三方曲目只能由用户主动打开。 */
import { useState } from 'react'
import { Linking, Text, View } from 'react-native'
import { appleSongPage, weekndSongs } from '@/data/pop'
import { Card, Tap, useTheme } from '@/ui'
import { ChevronDown, ChevronRight, ExternalLink } from '@/ui/icons'
import { toast } from '@/ui/Overlay'
import { w } from '@/ui/words'

/** 平台歌曲缺少内置播放授权，禁止把外部地址传入原生播放器或本机收藏。 */
async function openSong(id: string) {
  const url = appleSongPage(id)
  if (!url) return
  try {
    await Linking.openURL(url)
  } catch {
    toast.show({ title: w.pop.openError, tone: 'error' })
  }
}

/** 站外曲目独立呈现，避免误进本地队列。 */
export function ArtistLinks({ offline }: { offline: boolean }) {
  const { colors: c, styles: s } = useTheme()
  const [expanded, setExpanded] = useState(false)
  const Chevron = expanded ? ChevronDown : ChevronRight
  return (
    <Card style={{ paddingHorizontal: 16 }}>
      <Tap
        style={[s.row, { minHeight: 72, paddingVertical: 12 }]}
        label={`${w.pop.featured} · ${expanded ? w.pop.collapse : w.pop.expand}`}
        onPress={() => setExpanded((value) => !value)}
      >
        <View style={{ flex: 1, gap: 4 }}>
          <Text style={s.section}>{w.pop.featured}</Text>
          <Text style={s.caption}>{w.pop.platform(weekndSongs.length)}</Text>
        </View>
        <Chevron size={20} color={c.green} />
      </Tap>
      {expanded && (
        <View style={{ paddingBottom: 8 }}>
          <Text style={[s.caption, { paddingBottom: 10 }]}>
            {offline ? w.pop.offline : w.pop.notice}
          </Text>
          {weekndSongs.map((song) => (
            <Tap
              key={song.id}
              style={[s.row, s.rule, { minHeight: 52, paddingVertical: 8 }]}
              label={w.pop.open(song.title)}
              disabled={offline}
              onPress={() => void openSong(song.id)}
            >
              <Text style={[s.label, { flex: 1 }]}>{song.title}</Text>
              <ExternalLink size={19} color={c.green} />
            </Tap>
          ))}
        </View>
      )}
    </Card>
  )
}
