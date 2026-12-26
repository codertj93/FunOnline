/** 四大主栏共享的嵌套页面栈容器（统一隐藏原生顶栏、跟随全局浅色/夜间纸面底色并同步 iOS 状态栏样式） */
import { Stack, usePathname } from 'expo-router'
import { useTheme } from '@/ui'
export default function Section() {
  const { colors, isDark } = useTheme()
  const path = usePathname()
  const statusBarStyle = isDark || path === '/' ? 'light' : 'dark'
  return (
    <Stack
      screenOptions={{
        headerShown: false,
        statusBarStyle,
        contentStyle: { backgroundColor: colors.paper },
      }}
    />
  )
}
