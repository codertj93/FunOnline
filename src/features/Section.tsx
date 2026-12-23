/** 四大主栏共享的嵌套页面栈容器（统一隐藏原生顶栏并铺设纸白背景） */
import { Stack } from 'expo-router'
import { c } from '@/ui'
export default function Section() {
  return (
    <Stack
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: c.paper },
      }}
    />
  )
}
