/**
 * 五栏主导航布局（画报 / 阅读 / 放映 / 乐库 / 我的 · 适配 iOS 26 悬浮液态玻璃底栏）
 *
 * 设计与双端兼容细节：
 * - 底栏采用悬浮胶囊（position: 'absolute'）凌驾于滚动内容之上，使列表内容在 iOS 26 原生
 *   Liquid Glass 下自然流动并产生真实玻璃折射；
 * - 选中态使用 UI 线程弹簧滑动透镜（Reanimated 4）+ 橙红实心自定义矢量图标，不单靠颜色区分（T11）；
 * - 全局唯一迷你播放条（Mini）统一托管于底栏正上方，避免四栈重复挂载与切栏跳动；
 * - 仅在四个一级首页（画报 / 阅读 / 乐库 / 我的）展示紧凑端悬浮底栏，画报将播放入口整合在页内，推入任意子页面时
 *   同步收起底栏与播放栏并重新上报底部实测高度（对标 iOS hidesBottomBarWhenPushed）；宽屏侧栏（rail）
 *   与折叠半折（split）保留持久导航锚点；
 * - 呼出软键盘时自动收起悬浮底栏，避免遮挡搜索框与意见反馈输入框。
 */
import { useEffect, useState } from 'react'
import {
  Keyboard,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  type LayoutChangeEvent,
} from 'react-native'
import Animated, {
  ReduceMotion,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated'
import { Image } from 'expo-image'
import { art } from '@/data/catalog'
import { useSession } from '@/platform/player'
import { isNestedSubRoute } from '@/ui/adaptive'
import { usePane, useReportDock } from '@/ui/Window'
import { Tabs, router, usePathname, useSegments } from 'expo-router'
import { Film, Landscape, Journal, MusicNotes, Profile } from '@/ui/icons'
import { Mini } from '@/features/music'
import { radii, useTheme } from '@/ui'
import { LiquidSurface } from '@/ui/Glass'
import { tapLight, tapSelection } from '@/ui/haptics'
import { emitTabReselect } from '@/ui/tabEvents'
import { w } from '@/ui/words'

const sections = [
  { name: '(wall)', href: '/' as const, Glyph: Landscape, title: w.tabs[0] },
  { name: 'news', href: '/news' as const, Glyph: Journal, title: w.tabs[1] },
  { name: 'cinema', href: '/cinema' as const, Glyph: Film, title: w.tabs[2] },
  { name: 'music', href: '/music' as const, Glyph: MusicNotes, title: w.tabs[3] },
  { name: 'library', href: '/library' as const, Glyph: Profile, title: w.tabs[4] },
]

const PILL_PAD = 5
const LENS_SPRING = {
  duration: 280,
  dampingRatio: 0.86,
  reduceMotion: ReduceMotion.System,
}
const TAB_PRESS_SPRING = {
  duration: 150,
  dampingRatio: 0.9,
  reduceMotion: ReduceMotion.System,
}

/** 单个底栏图标槽位：按下采用 UI 线程克制微缩（0.92），绝不对 LiquidSurface 施加 opacity 变化。 */
function TabSlotButton({
  title,
  Glyph,
  color,
  focused,
  rail,
  labels,
  softBg,
  onPress,
  onLongPress,
}: {
  title: string
  Glyph: (typeof sections)[number]['Glyph']
  color: string
  focused: boolean
  rail: boolean
  labels: boolean
  softBg: string
  onPress: () => void
  onLongPress: () => void
}) {
  const scale = useSharedValue(1)
  const animStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.get() }],
  }))
  return (
    <Pressable
      accessibilityRole="tab"
      accessibilityLabel={title}
      accessibilityState={{ selected: focused }}
      style={{
        flex: 1,
        height: rail ? undefined : '100%',
        width: rail ? '100%' : undefined,
        backgroundColor: rail && focused ? softBg : undefined,
        borderRadius: 24,
        alignItems: 'center',
        justifyContent: 'center',
      }}
      onPressIn={() => {
        scale.set(withSpring(0.92, TAB_PRESS_SPRING))
      }}
      onPressOut={() => {
        scale.set(withSpring(1, TAB_PRESS_SPRING))
      }}
      onLongPress={onLongPress}
      onPress={onPress}
    >
      <Animated.View
        style={[
          { alignItems: 'center', justifyContent: 'center', gap: 2 },
          animStyle,
        ]}
      >
        <Glyph size={24} color={color} active={focused} />
        {labels ? (
          <Text
            numberOfLines={1}
            maxFontSizeMultiplier={rail ? 1.25 : 1.45}
            style={{
              color,
              fontSize: 11,
              lineHeight: 14,
              fontWeight: focused ? '700' : '500',
            }}
          >
            {title}
          </Text>
        ) : null}
      </Animated.View>
    </Pressable>
  )
}

type TabBarProps = Parameters<
  NonNullable<React.ComponentProps<typeof Tabs>['tabBar']>
>[0]

/** 悬浮液态玻璃四栏底栏（独立组件以安全持有 Reanimated SharedValue） */
function FloatingTabBar({
  state,
  emitter,
  insets,
}: TabBarProps) {
  const { colors, isDark } = useTheme()
  const { rail, split, fontScale, height, left } = usePane()
  const report = useReportDock()
  const pathname = usePathname()
  const segments = useSegments()
  const onCover = pathname === '/' && !rail && !split
  const darkChrome = onCover || isDark
  const hasMini = useSession((st) => st.ids.length > 0 && !st.dismissed)
  const onRootTab = !isNestedSubRoute(segments, pathname)
  // 紧凑屏进入二级子页时隐藏底部四栏 TabBar；宽屏侧栏（rail）与半折分区（split）保持持久导航
  const showNav = onRootTab || rail || Boolean(split)
  // 进入任意子页面或用户主动关闭播放栏时同步隐藏悬浮迷你播放条
  const showMini = onRootTab && hasMini && pathname !== '/'
  const dockEmpty = !split && !showNav && !showMini
  const noBottomDock = dockEmpty || Boolean(split) || (rail && !showMini)
  const book = split?.axis === 'vertical'
  const table = split?.axis === 'horizontal'
  // 横屏侧栏仅承载导航，Mini 仍在内容区底部。折叠时两者进入独立区域。
  // 无障碍超大字下保留可辨识中文标签并通过受控缩放上限防裁切，避免底栏退化为纯无字图标（PV08）
  const barHeight = Math.max(62, Math.min(82, Math.ceil(38 + 15 * Math.min(fontScale, 1.45))))
  const labels = true
  const [barWidth, setBarWidth] = useState(0)
  const translateX = useSharedValue(0)
  const count = sections.length
  const slotWidth = barWidth > 0 ? (barWidth - PILL_PAD * 2) / count : 0

  useEffect(() => {
    if (noBottomDock) report(0)
  }, [noBottomDock, report])

  useEffect(() => {
    if (slotWidth <= 0) return
    translateX.set(withSpring(state.index * slotWidth, LENS_SPRING))
  }, [state.index, slotWidth, translateX])

  const lensStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: translateX.get() }],
  }))

  const handleLayout = (e: LayoutChangeEvent) => {
    const next = e.nativeEvent.layout.width
    if (next > 0) {
      if (Math.abs(next - barWidth) > 0.5) setBarWidth(next)
      translateX.set(state.index * ((next - PILL_PAD * 2) / count))
    }
  }

  const bottomGap =
    Platform.OS === 'ios'
      ? Math.max(insets.bottom - 4, 12)
      : Math.max(insets.bottom + 4, 12)

  if (dockEmpty) return null

  return (
    <View
      pointerEvents="box-none"
      style={{
        position: 'absolute',
        left: 0,
        right: book ? undefined : 0,
        width: book ? split.before : undefined,
        top: 0,
        bottom: table ? undefined : 0,
        height: table ? split.before : undefined,
        justifyContent: 'flex-end',
      }}
    >
      {split ? (
        <Image
          accessible={false}
          pointerEvents="none"
          source={art[[0, 4, 2, 7, 1][state.index] ?? 0]}
          contentFit="cover"
          style={StyleSheet.absoluteFill}
        />
      ) : null}
      <View
        pointerEvents="box-none"
        onLayout={event =>
          report(noBottomDock ? 0 : event.nativeEvent.layout.height)
        }
        key={split ? 'divided' : 'single'}
        style={{
          paddingLeft: insets.left + (rail ? left : 0),
          paddingRight: insets.right,
          paddingBottom: table ? 12 : bottomGap,
          gap: 8,
        }}
      >
      {showMini ? <Mini /> : null}
      {showNav ? (
      <View
        pointerEvents="box-none"
        style={rail ? {
          position: 'absolute', left: insets.left + 10,
          bottom: (height - insets.top + insets.bottom - 356) / 2, width: 68,
          zIndex: 20,
        } : {
          paddingHorizontal: Platform.OS === 'ios' ? 14 : 12,
          alignItems: 'center',
          zIndex: 20,
        }}
      >
        <LiquidSurface
          isInteractive
          glassStyle="regular"
          dark={darkChrome}
          style={{
            width: '100%',
            maxWidth: 460,
            borderRadius: radii.dock,
            borderCurve: 'continuous',
            boxShadow:
              Platform.OS === 'ios'
                ? darkChrome
                  ? '0 10px 30px rgba(0, 0, 0, 0.36)'
                  : '0 10px 30px rgba(22, 30, 41, 0.14)'
                : undefined,
            elevation: Platform.OS === 'android' ? 8 : undefined,
          }}
        >
          <View
            onLayout={handleLayout}
            style={{
              flexDirection: rail ? 'column' : 'row',
              alignItems: 'center',
              padding: PILL_PAD,
              height: rail ? 356 : labels ? barHeight : 62,
            }}
          >
            {/* UI 线程弹簧滑动选中透镜，兼容 iOS 26 液态玻璃与 Android Fabric 圆角 */}
            {slotWidth > 0 && !rail ? (
              <Animated.View
                pointerEvents="none"
                style={[
                  {
                    position: 'absolute',
                    left: PILL_PAD,
                    top: PILL_PAD,
                    bottom: PILL_PAD,
                    width: slotWidth,
                    borderRadius: 26,
                    overflow: 'hidden',
                    backgroundColor: onCover
                      ? 'rgba(255,255,255,0.14)'
                      : Platform.OS === 'ios'
                        ? colors.tabLens
                        : colors.soft,
                    borderWidth: StyleSheet.hairlineWidth,
                    borderColor: onCover
                      ? 'rgba(255,255,255,0.14)'
                      : colors.tabLensBorder,
                  },
                  lensStyle,
                ]}
              />
            ) : null}

            {state.routes.map((route, index) => {
              const tab = sections.find((item) => item.name === route.name)
              if (!tab) return null
              const focused = index === state.index
              const color = onCover
                ? focused
                  ? '#FFAB81'
                  : '#FFFFFF'
                : focused
                  ? colors.green
                  : colors.muted
              return (
                <TabSlotButton
                  key={route.key}
                  title={tab.title}
                  Glyph={tab.Glyph}
                  color={color}
                  focused={focused}
                  rail={rail}
                  labels={labels}
                  softBg={colors.soft}
                  onLongPress={() =>
                    emitter.emit({
                      type: 'tabLongPress',
                      target: route.key,
                    })
                  }
                  onPress={() => {
                    const event = emitter.emit({
                      type: 'tabPress',
                      target: route.key,
                      canPreventDefault: true,
                    })
                    if (event.defaultPrevented) return
                    if (!focused) {
                      tapSelection()
                      // 使用 router.navigate(tab.href) 直达该 Tab 根首页，避免残留二级子页（如深链遗留的体验不同状态）遮蔽主界面。
                      router.navigate(tab.href)
                    } else if (!onRootTab) {
                      tapSelection()
                      router.navigate(tab.href)
                    } else {
                      // 再次轻点当前一级首页 Tab：触发平滑回顶或回第 1 期
                      tapLight()
                      emitTabReselect(tab.name)
                    }
                  }}
                />
              )
            })}
          </View>
        </LiquidSurface>
      </View>
      ) : null}
      </View>
    </View>
  )
}

export default function Navigation() {
  const { colors } = useTheme()
  const report = useReportDock()
  const [typing, setTyping] = useState(false)

  useEffect(() => {
    // 旋转或切换原生模态时可能收到无输入焦点的键盘事件，不能因此永久隐藏导航。
    const show = Keyboard.addListener('keyboardDidShow', (event) => {
      if (!TextInput.State.currentlyFocusedInput() || event.endCoordinates.height <= 0) return
      report(0)
      setTyping(true)
    })
    const hide = Keyboard.addListener('keyboardDidHide', () => setTyping(false))
    return () => {
      show.remove()
      hide.remove()
    }
  }, [report])

  return (
    <Tabs
      backBehavior="history"
      screenOptions={{
        headerShown: false,
        animation: 'none',
        // 显式将各 Tab 场景容器底色与全局纸面主题对齐，避免底层透出 React Navigation 默认浅灰底。
        sceneStyle: { backgroundColor: colors.paper },
      }}
      tabBar={(props) => (typing ? null : <FloatingTabBar {...props} />)}
    >
      {sections.map(({ name, title }) => (
        <Tabs.Screen key={name} name={name} options={{ title }} />
      ))}
    </Tabs>
  )
}
