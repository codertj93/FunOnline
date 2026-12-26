/** N1 × M2 · 伴读栏只观察当前曲目和播放状态，正文不订阅音频进度。 */
import { router } from 'expo-router'
import { View, Text } from 'react-native'
import { tracks } from '@/data/catalog'
import { trackCoverSource } from '@/data/localTracks'
import { editionTracks } from '@/data/editions'
import { current, play, useSession } from '@/platform/player'
import { useScenario } from '@/features/Scenarios'
import { c, Icon, Picture, Tap, s } from '@/ui'
import { LiquidSurface } from '@/ui/Glass'
import { useSoundtrack } from '../useSoundtrack'
import { Play, QueueIcon } from '@/ui/icons'
import { w } from '@/ui/words'
import { copy } from './copy'

/** 打开队列或播放器仅预备配乐，播放动作始终交给唯一根会话。 */
export function ReaderDock({
  seedId,
  dark,
}: {
  seedId: string
  dark: boolean
}) {
  const { active, caption, showStatus, control } = useSoundtrack(
    editionTracks.indexOf(seedId),
  )
  const track = active ?? tracks.find((t) => t.id === seedId)
  if (!track) return null
  const ink = dark ? c.white : c.ink
  const description = active || showStatus ? caption : copy.music
  const params = { seedId, dark: dark ? '1' : '0' }
  return (
    <LiquidSurface
      dark={dark}
      style={{
        borderRadius: 36,
        width: '100%',
        maxWidth: 620,
        alignSelf: 'center',
        paddingVertical: 6,
        paddingLeft: 12,
        paddingRight: 5,
        flexDirection: 'row',
        alignItems: 'center',
      }}
    >
      <Tap
        label={`${w.player}，${description}，${track.title}`}
        style={[s.row, { flex: 1, minHeight: 48, paddingRight: 6 }]}
        onPress={() => router.push({ pathname: '/player', params })}
      >
        <View
          style={{
            width: 40,
            borderRadius: 20,
            borderWidth: 4,
            borderColor: c.dark,
          }}
        >
          <Picture src={trackCoverSource(track)} radius={16} />
        </View>
        <View style={{ flex: 1 }}>
          <Text
            numberOfLines={1}
            style={[s.note, { color: ink, fontSize: 12, lineHeight: 17 }]}
          >
            {description}
          </Text>
          <Text
            numberOfLines={1}
            style={[s.label, { color: ink, fontSize: 14, lineHeight: 20 }]}
          >
            {track.title}
          </Text>
        </View>
      </Tap>
      <View style={{ borderRadius: 24, backgroundColor: ink }}>
        <Icon {...control} size={19} solid color={dark ? c.dark : c.white} />
      </View>
      <Icon
        icon={QueueIcon}
        label={w.queue}
        color={ink}
        onPress={() => router.push({ pathname: '/queue', params })}
      />
    </LiquidSurface>
  )
}

/** 正播放其他曲目时仍给出切换本期配乐的明确入口，翻篇永不自动切歌。 */
export function SuggestedSong({
  seedId,
  ink,
}: {
  seedId: string
  ink: string
}) {
  const active = useSession((state) =>
    state.dismissed ? undefined : current(state),
  )
  const blocked = useScenario() === 'audio'
  const song = tracks.find((t) => t.id === seedId)
  if (!song || blocked || !active || active.id === seedId) return null
  return (
    <Tap
      label={`${w.play}，${copy.music}，${song.title}`}
      style={[s.row, { minHeight: 56 }]}
      onPress={() => play(editionTracks, editionTracks.indexOf(seedId))}
    >
      <Play size={20} color={ink} active />
      <Text style={[s.note, { flex: 1, color: ink }]}>
        {copy.music}　·　{song.title}
      </Text>
    </Tap>
  )
}
