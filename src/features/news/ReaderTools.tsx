/**
 * N1 · 随文调节字号和纸张面板（src/features/news/ReaderTools.tsx）
 *
 * 视觉与状态约束（PV01）：
 * - 纸色选项为四态：跟随（auto）/ 素白（white）/ 暖纸（warm）/ 夜读（night）；
 * - 面板自身配色始终与下方正文共用 papers[resolveReaderTheme(theme, appDark)]，
 *   深色模式下手动点选「素白」或「暖纸」时面板与正文同步立即切换，点选「跟随」则显示夜读；
 * - 若由旧版 v1 white 迁移至 auto，在面板内展示一次性说明并提供收起入口；
 * - 返回键关闭；Android 经根节点 Portal 绘制并由根布局隐藏底层导航树焦点与交互，
 *   iOS 保留原生 Modal 的焦点隔离与转场。
 */
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { PanelOverlay } from '@/ui/PanelOverlay'
import { usePane } from '@/ui/Window'
import { Icon, radii, s, Tap, useTheme } from '@/ui'
import { Close } from '@/ui/icons'
import { w } from '@/ui/words'
import { copy } from './copy'
import {
  resolveReaderTheme,
  type EffectivePaperTheme,
  type ReaderTheme,
} from './model'
import { useReaderSettings } from './preferences'

/** 阅读页单独区分正文、出处及强调色，避免浅色主题的次文字渗入夜读。 */
export const papers: Record<
  EffectivePaperTheme,
  { paper: string; ink: string; muted: string; accent: string }
> = {
  white: { paper: '#fffefa', ink: '#201f1b', muted: '#655f58', accent: '#a53714' },
  warm: { paper: '#f4e9d3', ink: '#342516', muted: '#695a42', accent: '#933216' },
  night: { paper: '#1c2024', ink: '#eeeae1', muted: '#c1bdb5', accent: '#ffa47a' },
}

const themes: ReaderTheme[] = ['auto', 'white', 'warm', 'night']

/** 面板保持文章挂载，纸色与字号变更即时反映到下方正文与本面板。 */
export function ReaderTools({ close }: { close: () => void }) {
  const { isDark: appDark } = useTheme()
  const {
    theme,
    size,
    migratedFromLegacyWhite,
    setTheme,
    setSize,
    dismissMigrationHint,
  } = useReaderSettings()
  const effectiveTheme = resolveReaderTheme(theme, appDark)
  const { paper, ink, muted, accent } = papers[effectiveTheme]
  const { frame, fontScale, usable } = usePane()
  const stackThemes = fontScale > 1.35 || usable < 320

  return (
    <PanelOverlay onClose={close}>
      <Pressable
        style={[StyleSheet.absoluteFill, { backgroundColor: '#12131540' }]}
        accessibilityRole="button"
        accessibilityLabel={w.close}
        onPress={close}
      />
      <SafeAreaView
        pointerEvents="box-none"
        style={[frame, { flex: 1, alignItems: 'flex-end' }]}
      >
        <ScrollView
          style={{
            flexGrow: 0,
            marginTop: 54,
            marginHorizontal: 14,
            width: '92%',
            maxWidth: 348,
            borderRadius: radii.modal,
            borderCurve: 'continuous',
            borderWidth: StyleSheet.hairlineWidth,
            borderColor: ink + '40',
            backgroundColor: paper,
          }}
          accessibilityViewIsModal
          onAccessibilityEscape={close}
          contentContainerStyle={{ padding: 16, gap: 12 }}
        >
          <View style={s.spread}>
            <Text style={[s.label, { flex: 1, color: ink }]}>{copy.font}</Text>
            <Icon icon={Close} label={w.close} color={ink} onPress={close} />
          </View>
          <View style={s.spread}>
            <Tap
              label={copy.smaller}
              disabled={size === 16}
              onPress={() => setSize(size - 1)}
              style={[styles.button, { backgroundColor: ink + '10' }]}
            >
              <Text style={[s.body, { color: ink }]}>{copy.small}</Text>
            </Tap>
            <Text accessibilityLiveRegion="polite" style={[s.note, { color: ink }]}>
              {copy.size} {size}
            </Text>
            <Tap
              label={copy.larger}
              disabled={size === 24}
              onPress={() => setSize(size + 1)}
              style={[styles.button, { backgroundColor: ink + '10' }]}
            >
              <Text style={[s.section, { color: ink }]}>{copy.large}</Text>
            </Tap>
          </View>
          <View
            style={{
              flexDirection: stackThemes ? 'column' : 'row',
              gap: 8,
            }}
          >
            {themes.map((key) => {
              const previewPaper = papers[resolveReaderTheme(key, appDark)]
              const selected = theme === key
              return (
                <Tap
                  key={key}
                  label={copy.themes[key]}
                  selected={selected}
                  onPress={() => setTheme(key)}
                  style={[
                    styles.button,
                    {
                      backgroundColor: previewPaper.paper,
                      borderWidth: selected ? 2 : StyleSheet.hairlineWidth,
                      borderColor: selected ? accent : ink + '50',
                      paddingHorizontal: 6,
                    },
                  ]}
                >
                  <Text
                    numberOfLines={1}
                    style={[s.label, { color: previewPaper.ink, fontSize: 14 }]}
                  >
                    {copy.themes[key]}
                  </Text>
                </Tap>
              )
            })}
          </View>
          {migratedFromLegacyWhite ? (
            <View
              style={[
                s.spread,
                {
                  paddingTop: 4,
                  borderTopWidth: StyleSheet.hairlineWidth,
                  borderColor: ink + '24',
                  gap: 8,
                },
              ]}
            >
              <Text style={[s.caption, { flex: 1, color: muted }]}>
                {copy.themeMigratedHint}
              </Text>
              <Tap
                label={copy.dismissHint}
                onPress={dismissMigrationHint}
                style={{
                  minHeight: 40,
                  paddingHorizontal: 8,
                  justifyContent: 'center',
                }}
              >
                <Text style={[s.caption, { color: accent, fontWeight: '600' }]}>
                  {copy.dismissHint}
                </Text>
              </Tap>
            </View>
          ) : null}
        </ScrollView>
      </SafeAreaView>
    </PanelOverlay>
  )
}

const styles = StyleSheet.create({
  button: {
    flex: 1,
    minHeight: 48,
    borderRadius: radii.chip,
    borderCurve: 'continuous',
    alignItems: 'center',
    justifyContent: 'center',
  },
})
