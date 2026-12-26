/**
 * 全站统一远程/本地媒体图像渲染原语（src/ui/RemoteImage.tsx）
 *
 * 将全应用原本分散在 5 处组件中的网络图生命周期状态机统一收口为单一原语：
 * - 加载中（loading）：仅展示纯骨架扫光（SkeletonBlock），绝不混入兜底占位图；
 * - 加载完成（loaded）：平滑淡入真实图片并立即卸载骨架层（零空闲 GPU 消耗）；
 * - 加载失败（error）：停光并呈现静态语义兜底占位图（MediaPlaceholder）；
 * - 本地资源（number / file://）：禁用过渡淡入避免旋转黑胶或滑动切页闪烁。
 */
import { useState } from 'react'
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native'
import {
  Image,
  type ImageContentFit,
  type ImageContentPosition,
  type ImageStyle,
} from 'expo-image'
import { MediaPlaceholder, type MediaPlaceholderKind } from './Placeholder'
import { SkeletonBlock } from './Skeleton'

/** 支持内置静态资源 ID 或本机/远端 URI 地址。 */
export type MediaSource = number | { uri: string }

export type RemoteImageProps = {
  src: MediaSource
  kind?: MediaPlaceholderKind
  /** 优先解码级别 */
  priority?: 'low' | 'normal' | 'high'
  /** 内容裁剪方式，默认 cover */
  contentFit?: ImageContentFit
  /** 内容对齐焦点 */
  contentPosition?: ImageContentPosition
  /** 内存回收键（缺省使用资源地址） */
  recyclingKey?: string
  /** 远端加载完成淡入时长（ms），传 0 可禁用过渡（如全屏画廊连续轨道） */
  transition?: number
  /** 处于深色画报/预览背景时强制深色骨架与占位图 */
  dark?: boolean
  /** 小尺寸缩略图使用紧凑占位图构图 */
  compact?: boolean
  /** 缩略图胶片等极小视图可关闭加载骨架，仅在失败时展示兜底图 */
  showSkeleton?: boolean
  accessible?: boolean
  accessibilityLabel?: string
  style?: StyleProp<ViewStyle>
  imageStyle?: StyleProp<ImageStyle>
}

export function RemoteImage({
  src,
  kind = 'photo',
  priority = 'normal',
  contentFit = 'cover',
  contentPosition,
  recyclingKey,
  transition,
  dark,
  compact = false,
  showSkeleton = true,
  accessible = false,
  accessibilityLabel,
  style,
  imageStyle,
}: RemoteImageProps) {
  const isUri = typeof src !== 'number'
  const isLocalFile = isUri && src.uri.startsWith('file://')
  const isRemoteHttps = isUri && src.uri.startsWith('https://')
  const source = isUri ? src.uri : src
  const sourceKey = recyclingKey ?? String(source)

  const [loadState, setLoadState] = useState<{
    key: string
    status: 'loaded' | 'error'
  } | null>(null)

  const currentStatus = !isRemoteHttps
    ? 'loaded'
    : loadState?.key === sourceKey
      ? loadState.status
      : 'loading'

  const effectiveTransition =
    transition !== undefined ? transition : isLocalFile ? 0 : 240

  return (
    <View style={[styles.root, style]}>
      {currentStatus === 'loading' && showSkeleton ? (
        <View pointerEvents="none" style={StyleSheet.absoluteFill}>
          <SkeletonBlock
            surface={dark ? 'dark' : 'auto'}
            height={999}
            radius={0}
            style={{ flex: 1 }}
          />
        </View>
      ) : currentStatus === 'error' ? (
        <MediaPlaceholder
          kind={kind}
          dark={dark}
          compact={compact || kind === 'music'}
        />
      ) : null}
      <Image
        source={source}
        recyclingKey={sourceKey}
        priority={priority}
        contentPosition={contentPosition}
        cachePolicy={isUri ? 'memory-disk' : 'memory'}
        transition={effectiveTransition}
        accessible={accessible}
        accessibilityLabel={accessibilityLabel}
        contentFit={contentFit}
        onLoad={() => {
          if (isRemoteHttps) setLoadState({ key: sourceKey, status: 'loaded' })
        }}
        onError={() => {
          if (isRemoteHttps) setLoadState({ key: sourceKey, status: 'error' })
        }}
        style={[StyleSheet.absoluteFill, imageStyle]}
      />
    </View>
  )
}

const styles = StyleSheet.create({
  root: {
    overflow: 'hidden',
  },
})
