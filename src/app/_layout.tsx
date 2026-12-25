/**
 * 应用根布局（Expo Router Root Layout）
 *
 * 职责边界：
 * 1. 包裹单一 GestureHandlerRootView，为全应用提供 UI 线程手势支持；
 * 2. 提供 TanStack QueryClientProvider 与根级音频生命周期挂载（mountPlayer）；
 * 3. 配置全局页面栈（四栏 Tabs + 沉浸预览/播放器/播放队列模态）；
 * 4. 在顶层挂载全局自定义 OverlayHost（Toast + 底部确认弹框），确保层级高于所有页面与模态。
 */
import { useEffect } from 'react'
import { GestureHandlerRootView } from 'react-native-gesture-handler'
import { Stack, usePathname } from 'expo-router'
import { StatusBar } from 'expo-status-bar'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { mountPlayer } from '@/platform/player'
import { c } from '@/ui'
import { WindowProvider } from '@/ui/Window'
import { OverlayHost } from '@/ui/Overlay'

const client = new QueryClient()

/** Expo Router 锚点配置：冷启默认落入四栏 Tabs */
export const unstable_settings = { anchor: '(tabs)' }

export default function Root() {
  const path = usePathname()

  // 在根级统一管理音频会话的 AppState 切后台与卸载释放，防止切栏串音
  useEffect(mountPlayer, [])

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <QueryClientProvider client={client}>
        <WindowProvider>
          <StatusBar
            style={
              path === '/' || path.startsWith('/photo/') || path === '/player' ? 'light' : 'dark'
            }
          />
          <Stack
            screenOptions={{
              headerShown: false,
              // iOS 按视图控制器决定状态栏样式，全屏模态不能只依赖根节点的声明。
              statusBarStyle: 'dark',
              contentStyle: { backgroundColor: c.paper },
            }}
          >
            <Stack.Screen name="(tabs)" options={{ statusBarStyle: path === '/' ? 'light' : 'dark' }} />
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
              options={{ presentation: 'fullScreenModal', statusBarStyle: 'light' }}
            />
            <Stack.Screen
              name="queue"
              options={{
                presentation: 'transparentModal', animation: 'fade',
                gestureEnabled: false,
                contentStyle: { backgroundColor: 'transparent' },
              }}
            />
          </Stack>
          <OverlayHost />
        </WindowProvider>
      </QueryClientProvider>
    </GestureHandlerRootView>
  )
}
