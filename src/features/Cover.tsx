/** W1 · 一张作品串联文章和原声。换期不抢占全局音频会话。 */
import { ScrollView, StyleSheet, Text, View, Platform } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Image } from 'expo-image'
import { LinearGradient } from 'expo-linear-gradient'
import { Stack, router } from 'expo-router'
import { art, photos, articles, tracks } from '@/data/catalog'
import { editions, editionTracks, useIssueIndex } from '@/data/editions'
import { useSoundtrack } from './useSoundtrack'
import { play, prepare } from '@/platform/player'
import { c, s, Icon, Tap } from '@/ui'
import { ArrowRight, ChevronLeft, ChevronRight, Landscape } from '@/ui/icons'
import { useFloatingClearance } from '@/ui/Glass'
import { usePane } from '@/ui/Window'
import { SegmentSwipe } from '@/ui/SegmentSwipe'
import { w } from '@/ui/words'
import { usePhotoOrigin } from './photoOrigin'
import { Like } from './library/shared'
import { editionCopy as copy } from './editionCopy'

const order = editions.map((e) => e.photo)
const pick = (next: number) =>
  useIssueIndex.setState((next + editions.length) % editions.length, true)

/** 分离播放订阅，时间进度更新不触发封面图片和导航的重新布局。 */
function Soundtrack({ index }: { index: number }) {
  const { active, caption, interrupted, showStatus, control } =
    useSoundtrack(index)
  const featured = tracks.find((t) => t.id === editionTracks[index])
  const item = active ?? featured
  if (!item || !featured) return null
  const different = item.id !== featured.id
  function open() {
    if (!active) prepare(editionTracks, index)
    router.push('/player')
  }
  return (
    <View style={[s.row, styles.sound]}>
      <Tap
        onPress={open}
        label={item.title}
        style={[s.row, { flex: 1, gap: 11 }]}
      >
        <Image source={art[item.pic]} style={styles.disc} />
        <View style={{ flex: 1 }}>
          <Text numberOfLines={2} style={[s.label, styles.light]}>
            {item.title}
          </Text>
          <Text style={[s.caption, { color: '#E0E0E0' }]}>
            {different || showStatus ? caption : copy.issue} ·{' '}
            {Math.floor(item.seconds / 60)}:
            {String(item.seconds % 60).padStart(2, '0')}
          </Text>
        </View>
      </Tap>
      {different && !interrupted && (
        <Tap
          label={copy.issue}
          onPress={() => play(editionTracks, index)}
          style={{ minHeight: 48, justifyContent: 'center' }}
        >
          <Text style={[s.caption, styles.light]}>{copy.issue}</Text>
        </Tap>
      )}
      <Icon dark surface solid color={c.white} {...control} />
    </View>
  )
}

/** 无障碍字号和横屏时允许纵向滚动，导航与底部避让不依赖固定状态栏尺寸。 */
export function Cover() {
  const i = useIssueIndex()
  const item = editions[i]
  const { frame, height, usable, fontScale } = usePane()
  const safe = useSafeAreaInsets()
  const bottom = useFloatingClearance()
  const photo = photos.find((p) => p.id === item.photo)
  const article = articles.find((a) => a.id === item.article)
  const origin = usePhotoOrigin((id) => {
    const n = editions.findIndex((x) => x.photo === id)
    if (n >= 0) pick(n)
  })
  const open = () => origin.open(item.photo, order)
  const compact = usable < 360 || height < 690
  const pad = compact ? 16 : 22
  return (
    <View style={[frame, { flex: 1, backgroundColor: '#091528' }]}>
      <Stack.Screen options={{ statusBarStyle: 'light' }} />
      <View
        ref={origin.bind(item.photo)}
        collapsable={false}
        style={StyleSheet.absoluteFill}
      >
        <Image
          source={art[photo?.pic ?? 0]}
          contentFit="cover"
          recyclingKey={item.photo}
          style={{ width: '100%', height: '76%' }}
        />
        <LinearGradient
          pointerEvents="none"
          colors={[
            '#061124C0',
            '#06112400',
            '#06112400',
            '#071426BD',
            '#071426',
            '#071426',
          ]}
          locations={[0, 0.28, 0.44, 0.62, 0.76, 1]}
          style={StyleSheet.absoluteFill}
        />
      </View>
      <SegmentSwipe count={editions.length} index={i} onChange={pick}>
        <ScrollView
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{
            flexGrow: 1,
            paddingTop: safe.top + 4,
            paddingLeft: safe.left + pad,
            paddingRight: safe.right + pad,
            paddingBottom: bottom,
          }}
        >
          <View style={[s.row, { justifyContent: 'space-between' }]}>
            <View style={[s.row, { gap: 9 }]}>
              <View style={styles.dot} />
              <Text
                accessibilityRole="header"
                style={[s.section, styles.light]}
              >
                {w.tabs[0]}
              </Text>
            </View>
            <Tap
              label={copy.gallery}
              onPress={() => router.push('/gallery')}
              style={[s.row, { minHeight: 48, gap: 7 }]}
            >
              <Landscape size={20} color="white" />
              <Text style={[s.label, styles.light]}>{copy.gallery}</Text>
            </Tap>
          </View>
          <View style={[s.row, { gap: 6, paddingTop: 8 }]}>
            {order.map((id, k) => (
              <View
                key={id}
                style={{
                  height: 3,
                  width: k === i ? 37 : 16,
                  backgroundColor: k === i ? '#FF905C' : '#FFFFFF65',
                }}
              />
            ))}
          </View>
          <Tap
            label={copy.covers[i]}
            onPress={open}
            style={{ flex: 1, minHeight: 120 }}
          >
            <View />
          </Tap>
          <View style={{ maxWidth: 660, width: '100%', alignSelf: 'center' }}>
            <View style={s.row}>
              <Text style={[styles.light, styles.no]}>
                {copy.vol(i, order.length)}
              </Text>
              <Icon
                color="white"
                icon={ChevronLeft}
                label={copy.previous}
                onPress={() => pick(i - 1)}
              />
              <Icon
                color="white"
                icon={ChevronRight}
                label={copy.next}
                onPress={() => pick(i + 1)}
              />
            </View>
            <View style={s.row}>
              <Tap label={copy.covers[i]} style={{ flex: 1 }} onPress={open}>
                <Text
                  style={[
                    styles.title,
                    { fontSize: compact || fontScale > 1.25 ? 35 : 46 },
                  ]}
                >
                  {copy.covers[i]}
                </Text>
              </Tap>
              <Like kind="photos" id={item.photo} dark />
            </View>
            {article && (
              <Tap
                label={article.title}
                style={[s.row, { minHeight: 48, gap: 7 }]}
                onPress={() =>
                  router.push({
                    pathname: '/story/[id]',
                    params: { id: item.article },
                  })
                }
              >
                <Text style={[s.body, styles.light, { flexShrink: 1 }]}>
                  {article.title}
                </Text>
                <ArrowRight size={19} color="white" />
              </Tap>
            )}
            <Soundtrack index={i} />
          </View>
        </ScrollView>
      </SegmentSwipe>
    </View>
  )
}
const styles = StyleSheet.create({
  light: { color: 'white' },
  no: {
    flex: 1,
    fontWeight: '700',
    letterSpacing: 1.7,
    fontSize: 12,
    fontVariant: ['tabular-nums'],
  },
  title: {
    color: 'white',
    fontFamily: Platform.OS === 'ios' ? 'Songti SC' : 'serif',
    fontWeight: '700',
    letterSpacing: 1,
  },
  dot: { width: 10, height: 10, borderRadius: 5, backgroundColor: '#FF7840' },
  sound: {
    gap: 8,
    paddingTop: 14,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderColor: '#FFFFFF55',
    marginTop: 10,
    minHeight: 68,
  },
  disc: {
    width: 46,
    height: 46,
    borderRadius: 23,
    borderColor: '#191918',
    borderWidth: 5,
  },
})
