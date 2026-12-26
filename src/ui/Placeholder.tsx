/**
 * 随身画报图片加载失败兜底占位图（src/ui/Placeholder.tsx）
 *
 * 职责边界（严格与骨架屏分离）：
 * - 网络图片「加载中」一律由骨架屏（SkeletonBlock）承接，不展示占位图；
 * - 仅在远端图片「加载失败 / 断网 / 404 不可达」时展示本组件，提供静谧、无内框线、无闪烁的品牌矢量兜底图；
 * - 按媒体类型区分 photo（摄影山峦日出）、article（编辑部拱门刊印）、music（黑胶唱标）三套插画，
 *   全量适配浅色纸白、夜间墨岩与深色画报/预览三种背景。
 */
import { StyleSheet, View } from 'react-native'
import Svg, { Circle, Line, Path, Rect } from 'react-native-svg'
import { useTheme } from './theme'

export type MediaPlaceholderKind = 'photo' | 'article' | 'music'

function PhotoArtwork({
  night,
  compact,
}: {
  night: boolean
  compact: boolean
}) {
  const sky = night ? '#1E242D' : '#EFECE3'
  const backHill = night ? '#272F3B' : '#E2DACD'
  const frontHill = night ? '#313B49' : '#D5CBB9'
  const sun = night ? '#FF9965' : '#C85630'
  return (
    <Svg
      width="100%"
      height="100%"
      viewBox="0 0 160 120"
      preserveAspectRatio="xMidYMid slice"
      accessible={false}
    >
      <Rect width="160" height="120" fill={sky} />
      <Circle
        cx="114"
        cy="38"
        r={compact ? 14 : 12}
        fill={sun}
        opacity={night ? 0.55 : 0.42}
      />
      <Path
        d="M0 92 Q38 62 76 82 T160 72 L160 120 L0 120 Z"
        fill={backHill}
      />
      <Path
        d="M0 102 Q48 76 98 94 T160 88 L160 120 L0 120 Z"
        fill={frontHill}
      />
    </Svg>
  )
}

function ArticleArtwork({
  night,
  compact,
}: {
  night: boolean
  compact: boolean
}) {
  const bg = night ? '#1E232B' : '#F1EDE4'
  const card = night ? '#272E39' : '#E5DDD0'
  const line = night ? '#37404E' : '#CFC5B4'
  const seal = night ? '#FF9965' : '#AC3917'
  return (
    <Svg
      width="100%"
      height="100%"
      viewBox="0 0 160 120"
      preserveAspectRatio="xMidYMid slice"
      accessible={false}
    >
      <Rect width="160" height="120" fill={bg} />
      <Path
        d="M36 96 L36 52 A44 44 0 0 1 124 52 L124 96 Z"
        fill={card}
        opacity={0.92}
      />
      <Circle
        cx="80"
        cy="48"
        r={compact ? 10 : 8.5}
        fill={seal}
        opacity={night ? 0.65 : 0.52}
      />
      <Line
        x1="54"
        y1="72"
        x2="106"
        y2="72"
        stroke={line}
        strokeWidth="3.2"
        strokeLinecap="round"
      />
      <Line
        x1="62"
        y1="82"
        x2="98"
        y2="82"
        stroke={line}
        strokeWidth="2.6"
        strokeLinecap="round"
      />
    </Svg>
  )
}

function MusicArtwork({
  night,
  compact,
}: {
  night: boolean
  compact: boolean
}) {
  const bg = night ? '#191E26' : '#EAE3D6'
  const vinyl = night ? '#232934' : '#2C2A27'
  const groove = night ? '#323B49' : '#45413C'
  const label = night ? '#FF9965' : '#C85630'
  const core = night ? '#151920' : '#FCFAF5'
  return (
    <Svg
      width="100%"
      height="100%"
      viewBox="0 0 120 120"
      preserveAspectRatio="xMidYMid slice"
      accessible={false}
    >
      <Rect width="120" height="120" fill={bg} />
      <Circle cx="60" cy="60" r={compact ? 52 : 44} fill={vinyl} />
      <Circle
        cx="60"
        cy="60"
        r={compact ? 42 : 36}
        fill="none"
        stroke={groove}
        strokeWidth="1.2"
      />
      <Circle
        cx="60"
        cy="60"
        r={compact ? 33 : 28}
        fill="none"
        stroke={groove}
        strokeWidth="1"
      />
      <Circle
        cx="60"
        cy="60"
        r={compact ? 22 : 18}
        fill={label}
        opacity={0.92}
      />
      <Circle cx="60" cy="60" r={compact ? 5.5 : 4.5} fill={core} />
    </Svg>
  )
}

/** 仅在远端图片加载失败时呈现的静态品牌矢量兜底占位图。 */
export function MediaPlaceholder({
  kind = 'photo',
  dark,
  compact = false,
}: {
  kind?: MediaPlaceholderKind
  dark?: boolean
  compact?: boolean
}) {
  const { isDark } = useTheme()
  const night = dark ?? isDark
  return (
    <View
      pointerEvents="none"
      accessible={false}
      style={[StyleSheet.absoluteFill, { overflow: 'hidden' }]}
    >
      {kind === 'music' ? (
        <MusicArtwork night={night} compact={compact} />
      ) : kind === 'article' ? (
        <ArticleArtwork night={night} compact={compact} />
      ) : (
        <PhotoArtwork night={night} compact={compact} />
      )}
    </View>
  )
}
