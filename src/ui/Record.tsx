/**
 * 乐库原创矢量唱片封套与黑胶组件（Record / Sleeve）
 *
 * 为四首内测试听曲目提供无损矢量封套插画（城市夜航 / 落日频率 / 潮汐时刻 / 雾中漫步），
 * 并在任意分辨率下保持锐利边缘与圆角裁剪。
 */
import { View } from 'react-native'
import { SvgXml } from 'react-native-svg'
import { Picture, radii, type MediaSource } from './index'

// Original, scalable sleeve artwork. Coordinates are in the 240-unit print square.
const skyline = [
  [0, 118, 22],
  [20, 90, 28],
  [48, 115, 9],
  [56, 79, 20],
  [76, 126, 11],
  [86, 97, 23],
  [109, 109, 21],
  [130, 129, 32],
  [161, 114, 26],
  [184, 91, 15],
  [199, 105, 15],
  [214, 77, 26],
]
  .map(([x, y, width], i) => {
    const windows = Array.from(
      { length: Math.floor(width / 5) * 7 },
      (_, j) => {
        const n = Math.floor(width / 5)
        return (i * 17 + j * 13) % 7 < 3
          ? ''
          : '<rect x="' +
              (x + 2 + (j % n) * 5) +
              '" y="' +
              (y + 4 + Math.floor(j / n) * 6) +
              '" width="2.3" height="2.8" fill="' +
              ((j + i) % 4 ? '#496997' : '#ffd68a') +
              '"/>'
      },
    ).join('')
    return (
      '<rect x="' +
      x +
      '" y="' +
      y +
      '" width="' +
      width +
      '" height="' +
      (167 - y) +
      '" fill="#11233d"/>' +
      windows
    )
  })
  .join('')
export const nightSleeve = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 240" width="240" height="240">
<rect width="240" height="240" fill="#244588"/>
<path d="M0 81L240 26V145H0Z" fill="#42669e"/>
<circle cx="160" cy="77" r="51" fill="#ffc85a"/>
<path d="M0 122L240 69V144H0Z" fill="#fc8155"/>
<path d="M0 116H31V76H33V116H67V50H68V116H221V62H223V116H240V160H0Z" fill="#172841"/>
${skyline}
<path d="M0 144L240 128V240H0Z" fill="#0c1b36"/>
<path d="M0 159Q120 137 240 142V144Q125 140 0 167Z" fill="#7187a3"/>
<path d="M0 176C207 120 290 157 57 240H0Z" fill="#2e4d86"/>
<path d="M-10 195C177 111 355 144 4 240" stroke="#f45839" stroke-width="9" fill="none"/>
<path d="M-10 188C191 112 355 144 20 240" stroke="#ffce83" stroke-width="2" fill="none"/>
<path d="M-10 209C149 135 269 133 -12 239" stroke="#fee9b1" stroke-width="3" fill="none"/>
<path d="M101 240Q352 123 240 149" stroke="#ef5c3e" stroke-width="4" fill="none"/>
<path d="M179 240L240 189V240Z" fill="#13294c"/>
<path d="M15 54L85 28L51 44L41 54L39 48Z" fill="#f9ead3"/>
</svg>`
const rings = Array.from(
  { length: 39 },
  (_, i) =>
    '<circle cx="110" cy="110" r="' +
    (40 + i * 1.8) +
    '" fill="none" stroke="' +
    (i % 7 ? '#292926' : '#494942') +
    '" stroke-width=".7"/>',
).join('')
export const vinyl = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 220 220" width="220" height="220">
<circle cx="110" cy="110" r="110" fill="#171817"/>${rings}
<path d="M110 110L195 45Q213 67 217 92Z M110 110L25 175Q7 153 3 128Z" fill="#FAF9F5" opacity=".095"/>
<circle cx="110" cy="110" r="38" fill="#f3b447"/><circle cx="110" cy="110" r="5" fill="#171817"/></svg>`

function print(sky: string, ink: string) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 240" width="240" height="240"><rect width="240" height="240" fill="${sky}"/>${ink}</svg>`
}
export const sun = print(
  '#f58a55',
  `<circle cx="123" cy="110" r="79" fill="#ffdc79"/>
<path fill="#cb412a" d="M0 145Q94 177 240 107V240H0Z"/>
${Array.from({ length: 9 }, (_, i) => `<path fill="none" stroke="#651f30" stroke-width="5" d="M-20 ${164 + i * 11} Q120 ${193 + i * 10} 260 ${119 + i * 12}"/>`).join('')}`,
)
export const tide = print(
  '#dce9dd',
  `<circle cx="69" cy="66" r="36" fill="#e2673d"/>
${Array.from({ length: 12 }, (_, i) => `<path transform="translate(0 ${i * 14})" fill="${i % 2 ? '#194567' : '#4e9699'}" d="M0 110Q54 144 120 92T240 64V240H0Z"/>`).join('')}`,
)
export const mist = print(
  '#e7dabe',
  `<circle cx="177" cy="58" r="31" fill="#fff6df"/>
<path fill="#a7ae8f" d="M0 22L240 154V240H0Z"/>
<path fill="#608678" d="M0 176L240 65V240H0Z"/>
<path fill="#265448" d="M0 97L240 204V240H0Z"/>
<path fill="#163d39" d="M0 240L240 143V240Z"/>`,
)
const covers: ReadonlyMap<string, string> = new Map([
  ['night', nightSleeve],
  ['sun', sun],
  ['tide', tide],
  ['mist', mist],
])
export function Sleeve({ id, src }: { id: string; src: MediaSource }) {
  const xml = covers.get(id)
  return xml ? (
    <View
      style={{
        width: '100%',
        aspectRatio: 1,
        borderRadius: radii.thumb,
        borderCurve: 'continuous',
        overflow: 'hidden',
      }}
    >
      <SvgXml xml={xml} width="100%" height="100%" />
    </View>
  ) : (
    <Picture src={src} radius={radii.thumb} kind="music" />
  )
}
export function Record({ id, src }: { id: string; src: MediaSource }) {
  return (
    <View
      style={{
        width: '100%',
        maxWidth: 460,
        alignSelf: 'center',
        aspectRatio: 1.46,
      }}
    >
      <View
        style={{
          position: 'absolute',
          width: '64%',
          right: 0,
          top: '3.28%',
          aspectRatio: 1,
        }}
      >
        <SvgXml xml={vinyl} width="100%" height="100%" />
      </View>
      <View
        style={{
          width: '68.49%',
          borderRightColor: '#00000014',
          borderRightWidth: 1,
        }}
      >
        <Sleeve id={id} src={src} />
      </View>
    </View>
  )
}

/**
 * 播放页和迷你条共用的黑胶盘面。旋转层按正方形布局，圆形裁切限制在封面内部，
 * 避免 Android 绘制阴影时裁掉外圈。小尺寸放大唱标以便辨认曲目。
 */
export function DiscFace({ id, src, compact = false }: { id: string; src: MediaSource; compact?: boolean }) {
  return (
    <View accessible={false} style={{
      width: '100%', aspectRatio: 1, borderRadius: 999,
      justifyContent: 'center', alignItems: 'center', backgroundColor: '#171817',
      boxShadow: compact ? undefined : '0 0 0 1px #ffffff38, 0 12px 30px #00000055',
    }}>
      <View style={{ position: 'absolute', width: '100%', height: '100%' }}>
        <SvgXml xml={vinyl} width="100%" height="100%" />
      </View>
      <View style={{
        width: compact ? '78%' : '63%', aspectRatio: 1, borderRadius: 999,
        overflow: 'hidden', borderWidth: compact ? 1 : 3, borderColor: '#101511',
        alignItems: 'center', justifyContent: 'center',
      }}>
        <Sleeve id={id} src={src} />
        <View style={{
          position: 'absolute', width: '10%', aspectRatio: 1, borderRadius: 999,
          backgroundColor: '#08130f', borderColor: '#efe9d4', borderWidth: compact ? 0 : 2,
        }} />
      </View>
    </View>
  )
}
