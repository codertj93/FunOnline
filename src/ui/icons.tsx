/**
 * 原创矢量图标组件工厂（与 src/ui/iconPaths.ts 同源）
 *
 * 每个导航与收藏图标均内置 active（实心填充）与非选中（线性描边）双形态路径，
 * 确保在色觉障碍或高对比度场景下仍可通过图形形状清晰区分选中状态（T11）。
 */
import Svg, { Path } from 'react-native-svg'
import { paths, iconWeight, type IconName } from './iconPaths'

type Props = {
  size: number
  color: string
  active?: boolean
  strokeWidth?: number
}
function icon(name: IconName) {
  function Glyph({ size, color, active = false, strokeWidth = iconWeight(name,size) }: Props) {
    const { ink, line } = paths(name, active)
    return (
      <Svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        accessible={false}
        pointerEvents="none"
      >
        {ink && <Path d={ink} fill={color} fillRule="evenodd" />}
        {line && (
          <Path
            d={line}
            fill="none"
            stroke={color}
            strokeWidth={strokeWidth}
            strokeLinejoin="round"
            strokeLinecap="round"
          />
        )}
      </Svg>
    )
  }
  Glyph.displayName = name
  return Glyph
}
export type AppIcon = ReturnType<typeof icon>
export const ArrowRight = icon('ArrowRight')
export const Check = icon('Check')
/** 提醒与成功状态分开，避免把限制条件误读为操作成功。 */
export const Info = icon('Info')
/** 错误使用感叹号，避免叉号被误认成关闭按钮。 */
export const Warning = icon('Warning')
export const ChevronDown = icon('ChevronDown')
export const ChevronLeft = icon('ChevronLeft')
export const ChevronRight = icon('ChevronRight')
export const Close = icon('Close')
export const Feedback = icon('Feedback')
export const Filter = icon('Filter')
export const Fit = icon('Fit')
export const Heart = icon('Heart')
export const Journal = icon('Journal')
export const Landscape = icon('Landscape')
export const Maximize = icon('Maximize')
export const Pause = icon('Pause')
export const Play = icon('Play')
export const Privacy = icon('Privacy')
export const Profile = icon('Profile')
export const Repeat = icon('Repeat')
export const RepeatOne = icon('RepeatOne')
export const Shuffle = icon('Shuffle')
export const QueueIcon = icon('Queue')
export const RecordDisc = icon('RecordDisc')
export const Search = icon('Search')
export const SkipBack = icon('SkipBack')
export const SkipForward = icon('SkipForward')
export const Storage = icon('Storage')
export const Trash = icon('Trash')
export const ZoomIn = icon('ZoomIn')
export const ZoomOut = icon('ZoomOut')
export const Wave = icon('Wave')
export const Retry = icon('Retry')
export const ExternalLink = icon('Open')
export const Download = icon('Download')
export const Offline = icon('Offline')

export const MusicNotes = icon('MusicNotes')
export const ChannelList = icon('List')
export const Plus = icon('Plus')
export const Edit = icon('Edit')
export const Import = icon('Import')
export const FolderPlus = icon('FolderPlus')
export const SunMoon = icon('SunMoon')
export const Camera = icon('Camera')
export const Film = icon('Film')
export const Volume = icon('Volume')
export const VolumeOff = icon('VolumeOff')
export const Lock = icon('Lock')
export const Unlock = icon('Unlock')
