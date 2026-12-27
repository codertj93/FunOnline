/**
 * 跨栏目共享导航与收藏交互组件
 *
 * - back：安全返回（冷启深链无历史栈时回退首页）；
 * - Gone：410 撤稿或无效深链占位页；
 * - clearHistory：通过自定义底部确认弹框清空本机搜索记录；
 * - Like：带 UI 线程弹簧微跃动画、触感与全局 Toast 播报的收藏心形控件；
 *   支持传入局部纸张主题（paperTheme: 'white' | 'warm' | 'night'），确保深色 App 下的暖纸/素白阅读页与伴读队列心形对比度 ≥ 4.5:1（PV01）。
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

/** 局部纸面主题前景与强调色表，独立于全局暗色模式，防止浅/暖底取到浅色 ink（PV01）。 */
const PAPER_LIKE_COLORS = {
  white: { idle: '#201F1B', active: '#A53714', darkSurface: false },
  warm: { idle: '#342516', active: '#933216', darkSurface: false },
  night: { idle: '#EEEAE1', active: '#FFA47A', darkSurface: true },
} as const

export type LikePaperTheme = keyof typeof PAPER_LIKE_COLORS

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
export function Like({
  kind,
  id,
  dark = false,
  paperTheme,
}: Entry & { dark?: boolean; paperTheme?: LikePaperTheme }) {
  const { colors } = useTheme()
  const liked = useLibrary().favorites.some(
    (x) => x.kind === kind && x.id === id,
  )
  const pop = useSharedValue(1)

  const animStyle = useAnimatedStyle(() => ({
    transform: [{ scale: pop.get() }],
  }))

  const paperTokens = paperTheme ? PAPER_LIKE_COLORS[paperTheme] : undefined
  const useDarkSurface = paperTokens ? false : dark
  const iconColor = paperTokens
    ? liked
      ? paperTokens.active
      : paperTokens.idle
    : liked
      ? dark
        ? colors.lime
        : colors.green
      : dark
        ? '#FFFFFF'
        : colors.ink

  return (
    <View style={{ alignItems: 'center', width: 48 }}>
      <Animated.View style={animStyle}>
        <Icon
          label={liked ? w.unlike : w.like}
          icon={Heart}
          solid={liked}
          selected={liked}
          surface={useDarkSurface}
          dark={useDarkSurface ? true : undefined}
          color={iconColor}
          onPress={() => {
            if (!favorite({ kind, id }, !liked)) {
              toast.show({ title: w.writeError, tone: 'error' })
              return
            }
            let snapshotFailed = false
            if (!liked) {
              const snapOk: unknown = rememberRemoteFavorite(kind, id)
              if (snapOk === false) snapshotFailed = true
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
              title: liked
                ? w.removed
                : snapshotFailed
                  ? w.snapshotSaveWarn
                  : w.liked,
              tone: liked ? 'info' : snapshotFailed ? 'info' : 'success',
              duration: 1800,
            })
          }}
        />
      </Animated.View>
    </View>
  )
}
