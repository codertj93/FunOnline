/** N1 · 随文调节字号和纸张；沿用系统模态焦点隔离与返回键关闭。 */
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { usePane } from '@/ui/Window'
import { Icon, radii, s, Tap } from '@/ui'
import { Close } from '@/ui/icons'
import { w } from '@/ui/words'
import { copy } from './copy'
import type { ReaderTheme } from './model'
import { useReaderSettings } from './preferences'

/** 阅读页单独区分正文、出处及强调色，避免浅色主题的次文字渗入夜读。 */
export const papers = {
  white: { paper: '#fffefa', ink: '#201f1b', muted: '#655f58', accent: '#a53714' },
  warm: { paper: '#f4e9d3', ink: '#342516', muted: '#695a42', accent: '#933216' },
  night: { paper: '#1c2024', ink: '#eeeae1', muted: '#c1bdb5', accent: '#ffa47a' },
}
const themes: ReaderTheme[] = ['white','warm','night']

/** 面板保持文章挂载，文字变更即时反映到下方正文。 */
export function ReaderTools({ close }: { close: () => void }) {
  const { theme, size, setTheme, setSize } = useReaderSettings()
  const { paper, ink, accent } = papers[theme]
  const { frame, fontScale } = usePane()
  return (
    <Modal transparent onRequestClose={close} statusBarTranslucent visible>
      <Pressable style={[StyleSheet.absoluteFill, { backgroundColor: '#12131540' }]}
        accessibilityRole="button" accessibilityLabel={w.close} onPress={close} />
      <SafeAreaView pointerEvents="box-none" style={[frame, { flex: 1, alignItems: 'flex-end' }]}>
        <ScrollView style={{
          flexGrow: 0, marginTop: 54, marginHorizontal: 14, width: '92%', maxWidth: 340,
          borderRadius: radii.modal, borderCurve: 'continuous',
          borderWidth: StyleSheet.hairlineWidth, borderColor: ink + '40', backgroundColor: paper,
        }} accessibilityViewIsModal onAccessibilityEscape={close} contentContainerStyle={{ padding: 16, gap: 12 }}>
          <View style={s.spread}>
            <Text style={[s.label, { flex: 1, color: ink }]}>{copy.font}</Text>
            <Icon icon={Close} label={w.close} color={ink} onPress={close} />
          </View>
          <View style={s.spread}>
            <Tap label={copy.smaller} disabled={size === 16} onPress={() => setSize(size - 1)} style={[styles.button, { backgroundColor: ink + '10' }]}>
              <Text style={[s.body, { color: ink }]}>{copy.small}</Text>
            </Tap>
            <Text accessibilityLiveRegion="polite" style={[s.note, { color: ink }]}>{copy.size} {size}</Text>
            <Tap label={copy.larger} disabled={size === 24} onPress={() => setSize(size + 1)} style={[styles.button, { backgroundColor: ink + '10' }]}>
              <Text style={[s.section, { color: ink }]}>{copy.large}</Text>
            </Tap>
          </View>
          <View style={{ flexDirection: fontScale > 1.4 ? 'column' : 'row', gap: 8 }}>
            {themes.map(key => (
              <Tap key={key} label={copy.themes[key]} selected={theme === key} onPress={() => setTheme(key)}
                style={[styles.button, {
                  backgroundColor: papers[key].paper, borderWidth: theme === key ? 2 : StyleSheet.hairlineWidth,
                  borderColor: theme === key ? accent : ink + '50',
                }]}>
                <Text style={[s.label, { color: papers[key].ink }]}>{copy.themes[key]}</Text>
              </Tap>
            ))}
          </View>
        </ScrollView>
      </SafeAreaView>
    </Modal>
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
