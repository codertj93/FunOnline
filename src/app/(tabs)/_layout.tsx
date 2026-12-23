/**
 * 四栏主导航布局（壁纸 / 资讯 / 乐库 / 我的 · 适配 iOS 26 悬浮液态玻璃底栏）
 *
 * 设计与双端兼容细节：
 * - 底栏采用悬浮胶囊（position: 'absolute'）凌驾于滚动内容之上，使列表内容在 iOS 26 原生
 *   Liquid Glass 下自然流动并产生真实玻璃折射；
 * - 选中态使用 UI 线程弹簧滑动透镜（Reanimated 4）+ 松绿实心自定义矢量图标，不单靠颜色区分（T11）；
 * - 全局唯一迷你播放条（Mini）统一托管于底栏正上方，避免四栈重复挂载与切栏跳动；
 * - 呼出软键盘时自动收起悬浮底栏，避免遮挡搜索框与意见反馈输入框。
 */
import { useEffect, useState } from 'react'
import {
  Keyboard,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  type LayoutChangeEvent,
} from 'react-native'
import Animated, {
  ReduceMotion,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated'
import { Tabs } from 'expo-router'
import { Landscape, Journal, MusicNotes, Profile } from '@/ui/icons'
import { Mini } from '@/features/music'
import { c } from '@/ui'
import { LiquidSurface } from '@/ui/Glass'
import { tapSelection } from '@/ui/haptics'
import { w } from '@/ui/words'

const sections = [
  { name: '(wall)', Glyph: Landscape, title: w.tabs[0] },
  { name: 'news', Glyph: Journal, title: w.tabs[1] },
  { name: 'music', Glyph: MusicNotes, title: w.tabs[2] },
  { name: 'library', Glyph: Profile, title: w.tabs[3] },
]

const PILL_PAD = 5
const LENS_SPRING = {
  duration: 280,
  dampingRatio: 0.86,
  reduceMotion: ReduceMotion.System,
}

type TabBarProps = Parameters<
  NonNullable<React.ComponentProps<typeof Tabs>['tabBar']>
>[0]

/** 悬浮液态玻璃四栏底栏（独立组件以安全持有 Reanimated SharedValue） */
function FloatingTabBar({
  state,
  emitter,
  navigateToTab,
  insets,
}: TabBarProps) {
  const [barWidth, setBarWidth] = useState(0)
  const translateX = useSharedValue(0)
  const count = sections.length
  const slotWidth = barWidth > 0 ? (barWidth - PILL_PAD * 2) / count : 0

  useEffect(() => {
    if (slotWidth <= 0) return
    translateX.set(withSpring(state.index * slotWidth, LENS_SPRING))
  }, [state.index, slotWidth, translateX])

  const lensStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: translateX.get() }],
  }))

  const handleLayout = (e: LayoutChangeEvent) => {
    const next = e.nativeEvent.layout.width
    if (next > 0 && Math.abs(next - barWidth) > 0.5) {
      setBarWidth(next)
      translateX.set(state.index * ((next - PILL_PAD * 2) / count))
    }
  }

  const bottomGap =
    Platform.OS === 'ios'
      ? Math.max(insets.bottom - 4, 12)
      : Math.max(insets.bottom + 4, 12)

  return (
    <View
      pointerEvents="box-none"
      style={{
        position: 'absolute',
        left: 0,
        right: 0,
        bottom: 0,
        paddingBottom: bottomGap,
        paddingLeft: insets.left,
        paddingRight: insets.right,
        gap: 8,
      }}
    >
      <Mini />
      <View
        style={{
          paddingHorizontal: Platform.OS === 'ios' ? 18 : 16,
          alignItems: 'center',
        }}
      >
        <LiquidSurface
          isInteractive
          glassStyle="regular"
          style={{
            width: '100%',
            maxWidth: 460,
            borderRadius: 32,
            borderCurve: 'continuous',
            boxShadow:
              Platform.OS === 'ios'
                ? '0 10px 30px rgba(12, 33, 27, 0.14)'
                : '0 6px 20px rgba(12, 33, 27, 0.12)',
          }}
        >
          <View
            onLayout={handleLayout}
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              padding: PILL_PAD,
              height: 62,
            }}
          >
            {/* UI 线程弹簧滑动选中透镜，兼容 iOS 26 液态玻璃与 Android Fabric 圆角 */}
            {slotWidth > 0 ? (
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
                    backgroundColor:
                      Platform.OS === 'ios'
                        ? 'rgba(17, 86, 67, 0.13)'
                        : c.soft,
                    borderWidth: StyleSheet.hairlineWidth,
                    borderColor: 'rgba(17, 86, 67, 0.14)',
                  },
                  lensStyle,
                ]}
              />
            ) : null}

            {state.routes.map((route, index) => {
              const tab = sections.find((item) => item.name === route.name)
              if (!tab) return null
              const focused = index === state.index
              const color = focused ? c.green : c.muted
              return (
                <Pressable
                  key={route.key}
                  accessibilityRole="tab"
                  accessibilityLabel={tab.title}
                  accessibilityState={{ selected: focused }}
                  style={({ pressed }) => ({
                    flex: 1,
                    height: '100%',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 2,
                    opacity: pressed ? 0.68 : 1,
                  })}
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
                    if (!focused && !event.defaultPrevented) {
                      tapSelection()
                      navigateToTab(route.key)
                    }
                  }}
                >
                  <tab.Glyph size={21} color={color} active={focused} />
                  <Text
                    numberOfLines={1}
                    style={{
                      color,
                      fontSize: 11,
                      lineHeight: 14,
                      fontWeight: focused ? '700' : '500',
                    }}
                  >
                    {tab.title}
                  </Text>
                </Pressable>
              )
            })}
          </View>
        </LiquidSurface>
      </View>
    </View>
  )
}

export default function Navigation() {
  const [typing, setTyping] = useState(Keyboard.isVisible())

  useEffect(() => {
    const show = Keyboard.addListener('keyboardDidShow', () => setTyping(true))
    const hide = Keyboard.addListener('keyboardDidHide', () => setTyping(false))
    return () => {
      show.remove()
      hide.remove()
    }
  }, [])

  return (
    <Tabs
      backBehavior="history"
      screenOptions={{ headerShown: false, animation: 'none' }}
      tabBar={(props) => (typing ? null : <FloatingTabBar {...props} />)}
    >
      {sections.map(({ name, title }) => (
        <Tabs.Screen key={name} name={name} options={{ title }} />
      ))}
    </Tabs>
  )
}
