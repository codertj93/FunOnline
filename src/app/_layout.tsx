/**
 * 应用根布局（Expo Router Root Layout）
 *
 * 职责边界：
 * 1. 管理原生启动页（expo-splash-screen）的平滑保持与首帧淡出，杜绝冷启白屏；
 * 2. 同步全局主题偏好（浅色 / 深色 / 跟随系统）至系统 Appearance 与状态栏样式；
 * 3. 包裹单一 GestureHandlerRootView、QueryClientProvider 与根级音频生命周期挂载（mountPlayer）；
 * 4. 配置全局页面栈（四栏 Tabs + 沉浸预览/播放器/播放队列模态）与顶层 OverlayHost。
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { Appearance, AppState, View } from 'react-native'
import { GestureHandlerRootView } from 'react-native-gesture-handler'
import * as SplashScreen from 'expo-splash-screen'
import { Stack, usePathname } from 'expo-router'
import { StatusBar } from 'expo-status-bar'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { refreshLiveContent } from '@/data/live'
import { mountPlayer } from '@/platform/player'
import { useTheme } from '@/ui'
import { LaunchScreen } from '@/ui/LaunchScreen'
import { WindowProvider } from '@/ui/Window'
import { OverlayHost } from '@/ui/Overlay'

void SplashScreen.preventAutoHideAsync().catch(() => {})
SplashScreen.setOptions({ duration: 280, fade: true })

const client = new QueryClient()

/** Expo Router 锚点配置：冷启默认落入四栏 Tabs */
export const unstable_settings = { anchor: '(tabs)' }

export default function Root() {
  const path = usePathname()
  const { mode, isDark, colors } = useTheme()
  const hidden = useRef(false)
  const [showLaunch, setShowLaunch] = useState(true)

  // 在根级统一管理音频会话的 AppState 切后台与卸载释放，防止切栏串音
  useEffect(mountPlayer, [])

  // 首屏挂载与次日/超时回到前台时静默校验刷新当日开放活数据（遵循 30 分钟 TTL，绝不阻塞启动页）
  useEffect(() => {
    void refreshLiveContent()
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') void refreshLiveContent()
    })
    return () => sub.remove()
  }, [])

  // 将用户选择的主题模式同步给系统 Appearance，确保原生键盘、开关与滚动条配色一致
  useEffect(() => {
    try {
      Appearance.setColorScheme(mode === 'system' ? 'unspecified' : mode)
    } catch {
      /* 部分测试或旧运行环境不支持运行时切换 Appearance */
    }
  }, [mode])

  const hideSplash = useCallback(() => {
    if (hidden.current) return
    hidden.current = true
    void SplashScreen.hideAsync().catch(() => {})
  }, [])

  const hideLaunch = useCallback(() => setShowLaunch(false), [])

  const forceLightStatus =
    isDark ||
    (!showLaunch &&
      (path === '/' || path.startsWith('/photo/') || path === '/player'))
  const statusStyle = forceLightStatus ? 'light' : 'dark'

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <View style={{ flex: 1, backgroundColor: colors.paper }}>
        <QueryClientProvider client={client}>
          <WindowProvider>
            <StatusBar style={statusStyle} />
            <Stack
              screenOptions={{
                headerShown: false,
                // iOS 按视图控制器决定状态栏样式，全屏模态不能只依赖根节点的声明。
                statusBarStyle: isDark ? 'light' : 'dark',
                contentStyle: { backgroundColor: colors.paper },
              }}
            >
              <Stack.Screen
                name="(tabs)"
                options={{
                  statusBarStyle:
                    isDark || path === '/' ? 'light' : 'dark',
                }}
              />
              <Stack.Screen
                name="photo/[id]"
                options={{
                  presentation: 'transparentModal',
                  statusBarStyle: 'light',
                  animation: 'none',
                  gestureEnabled: false,
                  contentStyle: { backgroundColor: 'transparent' },
                }}
              />
              <Stack.Screen
                name="player"
                options={{
                  presentation: 'fullScreenModal',
                  statusBarStyle: 'light',
                }}
              />
              <Stack.Screen
                name="queue"
                options={{
                  presentation: 'transparentModal',
                  animation: 'fade',
                  gestureEnabled: false,
                  contentStyle: { backgroundColor: 'transparent' },
                }}
              />
            </Stack>
            <OverlayHost />
            {showLaunch ? (
              <LaunchScreen onReady={hideSplash} onFinished={hideLaunch} />
            ) : null}
          </WindowProvider>
        </QueryClientProvider>
      </View>
    </GestureHandlerRootView>
  )
}
