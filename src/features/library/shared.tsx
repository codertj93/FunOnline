/**
 * 跨栏目共享导航与收藏交互组件
 *
 * - back：安全返回（冷启深链无历史栈时回退首页）；
 * - Gone：410 撤稿或无效深链占位页；
 * - clearHistory：通过自定义底部确认弹框清空本机搜索记录；
 * - Like：带 UI 线程弹簧微跃动画、触感与全局 Toast 播报的收藏心形控件。
 */
import { View } from 'react-native'
import Animated, {
  ReduceMotion,
  useAnimatedStyle,
  useSharedValue,
  withSequence,
  withSpring,
} from 'react-native-reanimated'
import { router } from 'expo-router'
import { Heart, Offline } from '@/ui/icons'
import { favorite, useLibrary, type Entry, updateHistory } from '@/data/library'
import { rememberRemoteFavorite } from '@/data/live'
import { Icon, Page, Head, Empty, Button, useTheme } from '@/ui'
import { dialog, toast } from '@/ui/Overlay'
import { w } from '@/ui/words'

/** 安全返回：存在栈历史则退回，否则回到壁纸首页避免深链卡死 */
export function back() {
  if (router.canGoBack()) router.back()
  else router.replace('/')
}

/** 撤回/失效内容统一占位页（S1 · 33），保证任何失效深链都有清晰退出路径 */
export function Gone() {
  return (
    <Page>
      <Head title={w.missing} back={back} />
      <Empty
        icon={Offline}
        title={w.missing}
        body={w.goneBody}
        action={<Button label={w.home} onPress={() => router.replace('/')} />}
      />
    </Page>
  )
}

/** 清空本机搜索历史：使用自定义底部确认弹框二次确认，不误删收藏与相册 */
export async function clearHistory() {
  const confirmed = await dialog.confirm({
    title: w.confirm,
    message: w.clearHistoryMessage,
    confirmLabel: w.clear,
    cancelLabel: w.cancel,
    destructive: true,
  })
  if (!confirmed) return
  if (!updateHistory()) {
    toast.show({ title: w.writeError, tone: 'error' })
    return
  }
  toast.show({ title: w.noHistory, tone: 'info' })
}

/**
 * 通用收藏按钮（Like）
 * 仅在 SQLite 写入成功后再触发视觉状态、弹簧跃动与全局 Toast，写入失败时维持原状并提示重试。
 */
export function Like({ kind, id, dark = false }: Entry & { dark?: boolean }) {
  const { colors } = useTheme()
  const liked = useLibrary().favorites.some(
    (x) => x.kind === kind && x.id === id,
  )
  const pop = useSharedValue(1)

  const animStyle = useAnimatedStyle(() => ({
    transform: [{ scale: pop.get() }],
  }))

  return (
    <View style={{ alignItems: 'center', width: 48 }}>
      <Animated.View style={animStyle}>
        <Icon
          label={liked ? w.unlike : w.like}
          icon={Heart}
          solid={liked}
          selected={liked}
          surface={dark}
          dark={dark || undefined}
          color={liked ? (dark ? colors.lime : colors.green) : dark ? '#FFFFFF' : colors.ink}
          onPress={() => {
            if (!favorite({ kind, id }, !liked)) {
              toast.show({ title: w.writeError, tone: 'error' })
              return
            }
            if (!liked) {
              rememberRemoteFavorite(kind, id)
              pop.set(
                withSequence(
                  withSpring(1.26, {
                    duration: 140,
                    dampingRatio: 0.65,
                    reduceMotion: ReduceMotion.System,
                  }),
                  withSpring(1, {
                    duration: 200,
                    dampingRatio: 0.8,
                    reduceMotion: ReduceMotion.System,
                  }),
                ),
              )
            }
            toast.show({
              title: liked ? w.removed : w.liked,
              tone: liked ? 'info' : 'success',
              duration: 1800,
            })
          }}
        />
      </Animated.View>
    </View>
  )
}
