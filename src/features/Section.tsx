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
