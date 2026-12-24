/** M1 · 流行乐库。随包曲目复用全局播放会话，第三方曲目只能由用户主动打开。 */
import { useState } from 'react'
import { Linking, Text, View } from 'react-native'
import { router } from 'expo-router'
import { LinearGradient } from 'expo-linear-gradient'
import { art, popTracks } from '@/data/catalog'
import { appleSongPage, weekndSongs } from '@/data/pop'
import { current, play, useSession } from '@/platform/player'
import { Card, Tap, c, s } from '@/ui'
import { ChevronDown, ChevronRight, ExternalLink, Play, Wave } from '@/ui/icons'
import { Sleeve } from '@/ui/Record'
import { toast } from '@/ui/Overlay'
import { usePane } from '@/ui/Window'
import { w } from '@/ui/words'
import { Like } from '../library/shared'

type PopTrack = typeof popTracks[number]
const ids = popTracks.map(track => track.id)
const duration = popTracks.reduce((total, track) => total + track.seconds, 0)

function listen(index: number) {
  play(ids, index)
  router.push('/player')
}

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

function ArtistLinks({ offline }: { offline: boolean }) {
  const [expanded, setExpanded] = useState(false)
  const Chevron = expanded ? ChevronDown : ChevronRight
  return (
    <Card style={{ paddingHorizontal: 16 }}>
      <Tap
        style={[s.row, { minHeight: 72, paddingVertical: 12 }]}
        label={`${w.pop.featured} · ${expanded ? w.pop.collapse : w.pop.expand}`}
        onPress={() => setExpanded(value => !value)}
      >
        <View style={{ flex: 1, gap: 4 }}>
          <Text style={s.section}>{w.pop.featured}</Text>
          <Text style={s.caption}>{w.pop.platform(weekndSongs.length)}</Text>
        </View>
        <Chevron size={20} color={c.green} />
      </Tap>
      {expanded && (
        <View style={{ paddingBottom: 8 }}>
          <Text style={[s.caption, { paddingBottom: 10 }]}>{offline ? w.pop.offline : w.pop.notice}</Text>
          {weekndSongs.map(song => (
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

/** 头图使用几何唱纹，杜绝将平台艺人肖像或封面误用于本地合辑。 */
export function PopHeader({ offline, interrupted }: { offline: boolean; interrupted: boolean }) {
  return (
    <>
      <Card>
        <LinearGradient
          colors={['#221731', '#682749', '#bd4843']}
          start={{ x: 0, y: 0 }} end={{ x: 1, y: 0.8 }}
          style={{ padding: 20, gap: 7 }}
        >
          <View pointerEvents="none" style={{ position: 'absolute', top: -36, right: -85 }}>
            <LinearGradient colors={['#ffcb75', '#ff7755', '#872958']} style={{
              width: 212, height: 212, borderRadius: 106, alignItems: 'center', justifyContent: 'center',
            }}>
              {[46, 58, 72, 100, 116, 126, 136, 146, 156, 174, 184, 194].map(size => (
                <View key={size} style={{
                  position: 'absolute', width: size, height: size, borderRadius: size / 2,
                  borderWidth: 1, borderColor: '#5a1c4855',
                }} />
              ))}
              <View style={{ width: 18, height: 18, borderRadius: 9, backgroundColor: '#591d38' }} />
            </LinearGradient>
          </View>
          <Text style={[s.eyebrow, { color: '#ffd7c5' }]}>{w.pop.eyebrow}</Text>
          <Text style={[s.title, { color: c.white, maxWidth: '73%' }]}>{w.pop.title}</Text>
          <Text style={[s.caption, { color: c.white }]}>{w.pop.summary(ids.length, Math.round(duration / 60))}</Text>
          <Tap
            style={[s.row, { alignSelf: 'flex-start', backgroundColor: c.white, borderRadius: 28,
              paddingHorizontal: 18, minHeight: 46, marginTop: 10 }]}
            label={w.pop.play}
            disabled={interrupted}
            onPress={() => listen(0)}
          >
            <Play size={17} active color={c.ink} />
            <Text style={s.label}>{w.pop.play}</Text>
          </Tap>
        </LinearGradient>
      </Card>
      <ArtistLinks offline={offline} />
      <Text style={s.section}>{w.pop.local}</Text>
    </>
  )
}

/** 行内点播与播放全部使用同一队列，收藏仍以单曲稳定 ID 写入。 */
export function PopRow({ track, index, interrupted }: { track: PopTrack; index: number; interrupted: boolean }) {
  const playing = useSession(state => state.playing && current(state)?.id === track.id)
  const { usable, fontScale } = usePane()
  const narrow = usable < 350 || fontScale > 1.35
  const clock = Math.floor(track.seconds / 60) + ':' + String(track.seconds % 60).padStart(2, '0')
  return (
    <View style={[s.row, s.rule, { paddingBottom: 10 }]}>
      <Tap
        label={`${w.play} ${track.title} · ${track.artist} · ${clock}`}
        disabled={interrupted}
        onPress={() => listen(index)}
        style={[s.row, { flex: 1, minHeight: 52 }]}
      >
        {!narrow && <View style={{ width: 52 }}><Sleeve id={track.id} src={art[track.pic]} /></View>}
        <View style={{ flex: 1, gap: 3 }}>
          <Text style={[s.label, playing && { color: c.green }]}>{track.title}</Text>
          <Text style={s.caption}>{track.artist} · {clock}</Text>
        </View>
        {playing ? <Wave size={20} color={c.green} /> : <Play size={18} color={c.green} active />}
      </Tap>
      <Like id={track.id} kind="tracks" />
    </View>
  )
}
