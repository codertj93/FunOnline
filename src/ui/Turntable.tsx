/** 播放器唱机。唱片绕中心转动，反光、主轴和唱臂支座固定在机身坐标系中。 */
import { useEffect } from 'react'
import { StyleSheet, View } from 'react-native'
import Animated, {
  Easing, ReduceMotion, useAnimatedStyle, useSharedValue, withTiming,
} from 'react-native-reanimated'
import { SvgXml } from 'react-native-svg'
import { SpinningDisc } from './Motion'
import { Sleeve } from './Record'
import type { MediaSource } from './index'

// 刻纹在播放时轴对称，保留在静止层，避免持续重绘几十条同心线。
const grooves = Array.from({ length: 49 }, (_, i) =>
  `<circle cx="150" cy="150" r="${88 + i * 1.17}" stroke="${i % 11 ? '#303034' : '#515055'}" stroke-width=".56" fill="none"/>`,
).join('')

const platter = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 300">
<defs>
  <linearGradient id="rim" x1="0" y1="0" x2="0.78" y2="1">
    <stop stop-color="#ebede1"/><stop offset=".22" stop-color="#565f5c"/><stop offset=".42" stop-color="#181d1c"/>
    <stop offset=".73" stop-color="#828783"/><stop offset="1" stop-color="#1c2827"/>
  </linearGradient>
  <linearGradient id="light" x1="0" y1="0" x2="1" y2="1">
    <stop stop-color="#111215"/><stop offset=".28" stop-color="#101113"/><stop offset=".42" stop-color="#393a3d"/>
    <stop offset=".5" stop-color="#15161b"/><stop offset=".62" stop-color="#292b30"/><stop offset=".78" stop-color="#0a0b0e"/><stop offset="1" stop-color="#191d20"/>
  </linearGradient>
</defs>
<circle cx="150" cy="150" r="150" fill="url(#rim)"/>
<circle cx="150" cy="150" r="147" fill="url(#light)"/>
${grooves}
<path d="M150 150 L230 30 A144 144 0 0 1 279 86 Z M150 150 L70 270 A144 144 0 0 1 21 214 Z" fill="#d2d9e2" opacity=".075"/>
<path d="M150 150 L249 45 L257 54 Z M150 150 L51 255 L43 246 Z" fill="#e8eef5" opacity=".085"/>
<circle cx="150" cy="150" r="86" fill="#0e1012" stroke="#464747" stroke-width=".8"/>
</svg>`

// 停靠时给唱头侧面的提杆留出空间，避免窄屏右缘裁切。
const restingAngle = -12

const arm = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 230">
<defs>
  <linearGradient id="steel">
    <stop stop-color="#4c5456"/><stop offset=".18" stop-color="#aebabc"/><stop offset=".35" stop-color="#ffffff"/>
    <stop offset=".56" stop-color="#bdc4c2"/><stop offset=".87" stop-color="#657171"/><stop offset="1" stop-color="#d1d9d8"/>
  </linearGradient>
  <radialGradient id="cap" cx=".36" cy=".28" r=".76">
    <stop stop-color="#f6f8f4"/><stop offset=".46" stop-color="#a7aeab"/><stop offset="1" stop-color="#3b4345"/>
  </radialGradient>
</defs>
<circle cx="40" cy="40" r="32" fill="#060d0c" opacity=".6"/>
<circle cx="40" cy="40" r="28" fill="url(#steel)"/>
<circle cx="40" cy="40" r="25" fill="#202825" stroke="#101010" stroke-width="2"/>
<path d="M42 39 V154 Q42 168 33 180 L16 210" stroke="#010403" opacity=".6" stroke-width="13" fill="none"/>
<rect x="35" y="12" width="10" height="145" rx="4" fill="url(#steel)"/>
<rect x="29" y="1" width="22" height="18" rx="4" fill="url(#steel)"/>
<rect x="28" y="15" width="24" height="5" rx="2" fill="#333a3a"/>
<circle cx="40" cy="40" r="15" fill="url(#cap)" stroke="#080d0e" stroke-width="2"/>
<circle cx="40" cy="40" r="5" fill="#394144"/>
<path d="M37 40h6" stroke="#c1cbc9" stroke-width="1.5"/>
<rect x="33" y="72" width="14" height="8" rx="1" fill="#242827"/>
<path d="M40 149 Q40 164 31 176 L20 194" fill="none" stroke="#9da7a7" stroke-width="10"/>
<path d="M38 148 Q38 165 29 176 L18 194" fill="none" stroke="#f1f4f2" stroke-width="2"/>
<g transform="rotate(30 23 191)">
  <rect x="14" y="179" width="18" height="35" rx="4" fill="#121818" stroke="#89918e" stroke-width="1.5"/>
  <path d="M31 187h13" stroke="#bec6c4" stroke-width="3" stroke-linecap="round"/>
  <rect x="17" y="204" width="12" height="11" rx="2" fill="#ce613d"/>
  <circle cx="23" cy="188" r="2" fill="#a9b7ae"/>
</g>
</svg>`

/**
 * 播放状态来自唯一音频会话，加载、中断和暂停时均回到外缘。
 * @param props 曲目标识、封面资源、实际播放状态及当前窗格可用直径。
 */
export function Turntable({ id, src, active, diameter }: {
  id: string
  src: MediaSource
  active: boolean
  diameter: number
}) {
  const angle = useSharedValue(restingAngle)
  useEffect(() => {
    angle.set(withTiming(active ? 7 : restingAngle, {
      duration: active ? 540 : 390,
      easing: Easing.inOut(Easing.cubic),
      reduceMotion: ReduceMotion.System,
    }))
  }, [angle, active])
  const pose = useAnimatedStyle(() => ({ transform: [{ rotate: `${angle.get()}deg` }] }))
  // 以 SVG 中 (40, 40) 的轴承中心为旋转原点，保证各屏幕尺寸下支点不漂移。
  const unit = diameter * 0.003
  return (
    <View pointerEvents="none" accessible={false} style={[styles.deck, { width: diameter, height: diameter }]}>
      <View style={StyleSheet.absoluteFill}>
        <SvgXml xml={platter} width="100%" height="100%" />
      </View>
      <SpinningDisc key={id} active={active} style={{ width: '56%' }}>
        <View style={styles.label}><Sleeve id={id} src={src} /></View>
      </SpinningDisc>
      <View style={styles.spindle}><View style={styles.pin} /></View>
      <Animated.View style={[{
        position: 'absolute', width: 80 * unit, height: 230 * unit,
        top: -0.035 * diameter, left: 0.845 * diameter,
        transformOrigin: [40 * unit, 40 * unit, 0],
      }, pose]}>
        <SvgXml xml={arm} width="100%" height="100%" />
      </Animated.View>
    </View>
  )
}

const styles = StyleSheet.create({
  deck: {
    alignItems: 'center', justifyContent: 'center', alignSelf: 'center',
    borderRadius: 999, boxShadow: '0 14px 24px #00000077',
  },
  label: { aspectRatio: 1, width: '100%', borderRadius: 999, overflow: 'hidden' },
  spindle: {
    position: 'absolute', alignItems: 'center', justifyContent: 'center',
    width: '6%', aspectRatio: 1, borderRadius: 999, backgroundColor: '#111713',
    borderColor: '#d6cbb0', borderWidth: 1.5,
  },
  pin: { width: '54%', aspectRatio: 1, borderRadius: 999, backgroundColor: '#c1c9c7' },
})
