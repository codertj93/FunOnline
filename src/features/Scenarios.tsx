/**
 * 内测状态演练面板与全局横幅（S1 · 29–36）
 *
 * 用于在不依赖外部故障注入网关的第一期阶段，直观验证加载骨架、离线缓存、空列表、
 * 加载失败、429 限流、稿件撤回、音频中断及反馈超时幂等重试等全部异常状态。
 */
import { useSyncExternalStore } from 'react'
import { Text, View } from 'react-native'
import {
  cases,
  selectScenario,
  scenario,
  subscribeScenario,
} from '@/data/scenarios'
import { Page, Head, Tap, Button, Card, Badge, useTheme } from '@/ui'
import { Check, Offline, Retry } from '@/ui/icons'
import { EditorialLoader, FeedSkeleton } from '@/ui/Motion'
import { toast } from '@/ui/Overlay'
import { w } from '@/ui/words'
import { back } from './library/shared'

/** 订阅当前内测演练状态 */
export const useScenario = () =>
  useSyncExternalStore(subscribeScenario, scenario, scenario)

/**
 * 各栏目顶部异常状态横幅与自定义骨架屏（ScenarioNotice）
 * 当模式为 normal 时不占任何布局高度；加载态渲染自定义呼吸骨架屏与双弧 Loader。
 */
export function ScenarioNotice() {
  const { colors: c, styles: s } = useTheme()
  const mode = useScenario()
  if (mode === 'normal') return null
  return (
    <View accessibilityLiveRegion="polite" style={{ gap: 14 }}>
      <Card style={{ padding: 14, backgroundColor: c.soft, borderColor: c.line }}>
        <View style={{ gap: 12 }}>
          <View style={s.row}>
            {mode === 'loading' ? (
              <EditorialLoader size={22} color={c.green} />
            ) : mode === 'offline' ? (
              <Offline size={22} color={c.green} />
            ) : (
              <Badge text={w.examples[mode]} tone="dark" />
            )}
            <Text style={[s.body, { flex: 1, fontSize: 14, lineHeight: 20 }]}>
              {w.details[mode]}
            </Text>
          </View>
          <Button
            soft
            icon={Retry}
            label={w.resetDemo}
            onPress={() => {
              selectScenario('normal')
              toast.show({ title: w.resetDemo, tone: 'success', duration: 1600 })
            }}
          />
        </View>
      </Card>
      {mode === 'loading' ? <FeedSkeleton /> : null}
    </View>
  )
}

/** 内测状态选择页（/library/scenarios） */
export default function Scenarios() {
  const { colors: c, styles: s } = useTheme()
  const mode = useScenario()
  return (
    <Page>
      <Head title={w.demo} back={back} />
      <Text style={s.note}>{w.demoHelp}</Text>
      <Card>
        {cases.map((item, idx) => {
          const active = mode === item
          return (
            <Tap
              key={item}
              label={w.examples[item]}
              selected={active}
              onPress={() => {
                selectScenario(item)
                toast.show({
                  title: w.examples[item],
                  subtitle: w.details[item],
                  tone: item === 'normal' ? 'success' : 'info',
                  duration: 2000,
                })
              }}
              style={[
                s.row,
                idx < cases.length - 1 && s.rule,
                {
                  minHeight: 64,
                  paddingHorizontal: 16,
                  paddingVertical: 14,
                  backgroundColor: active ? c.soft : c.white,
                },
              ]}
            >
              <View style={{ flex: 1, gap: 4 }}>
                <Text
                  style={[
                    s.label,
                    active && { color: c.green },
                  ]}
                >
                  {w.examples[item]}
                </Text>
                <Text style={s.caption}>{w.details[item]}</Text>
              </View>
              {active ? <Check size={22} color={c.green} /> : null}
            </Tap>
          )
        })}
      </Card>
    </Page>
  )
}
