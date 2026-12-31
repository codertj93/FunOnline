/**
 * 全站统一远程/本地媒体图像渲染原语（src/ui/RemoteImage.tsx）
 *
 * 将全应用原本分散在 5 处组件中的网络图生命周期状态机统一收口为单一原语：
 * - 加载中（loading）：仅展示纯骨架扫光（SkeletonBlock），绝不混入兜底占位图；
 * - 加载完成（loaded）：平滑淡入真实图片并立即卸载骨架层（零空闲 GPU 消耗）；
 * - 加载失败（error）：停光并呈现静态语义兜底占位图（MediaPlaceholder），弱网下支持有界原地重试（最多 3 次 · PV13）；
 * - 本地资源（number / file://）：禁用过渡淡入避免旋转黑胶或滑动切页闪烁。
 */
import { memo, useCallback, useState } from 'react'
import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native'
import {
  Image,
  type ImageContentFit,
  type ImageContentPosition,
  type ImageStyle,
} from 'expo-image'
import { Retry } from './icons'
import { MediaPlaceholder, type MediaPlaceholderKind } from './Placeholder'
import { SkeletonBlock } from './Skeleton'
import { w } from './words'

/** 支持内置静态资源 ID 或本机/远端 URI 地址。 */
export type MediaSource = number | { uri: string }

/** 单张远端图片最大原地重试次数，防止弱网反复刷请求（PV13）。 */
const MAX_IMAGE_RETRIES = 3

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
  /** 远端加载失败时是否允许原地轻触重试（默认仅在非紧凑、非唱片远端图开启 · PV13） */
  retryable?: boolean
  /** 是否自动播放动图（GIF/Animated WebP），画报封面与列表默认关闭以防视觉闪烁与持续解码耗电 */
  autoplay?: boolean
  accessible?: boolean
  accessibilityLabel?: string
  style?: StyleProp<ViewStyle>
  imageStyle?: StyleProp<ImageStyle>
}

/** 换源时隔离旧原生回调，避免迟到的失败覆盖新图，重试不改变磁盘缓存地址。 */
export const RemoteImage = memo(function RemoteImage(props: RemoteImageProps) {
  const { src } = props
  return <ImageRequest key={typeof src === 'number' ? src : src.uri} {...props} />
})

function ImageRequest({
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
  retryable,
  autoplay = false,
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

  const [request, setRequest] = useState<{
    attempt: number
    status: 'loading' | 'loaded' | 'error'
  }>({ attempt: 0, status: isRemoteHttps ? 'loading' : 'loaded' })
  const { attempt: effectiveAttempt, status: currentStatus } = request
  const effectiveTransition = transition ?? (isRemoteHttps ? 240 : 0)
  const canRetryNow =
    (retryable ?? (!compact && kind !== 'music')) && isRemoteHttps && effectiveAttempt < MAX_IMAGE_RETRIES

  // 只测量失败层。小图不应出现裁切的按钮，或抢走整行原本的点击。
  const [fitsRetry, setFitsRetry] = useState(false)

  function triggerRetry() {
    if (!canRetryNow) return
    setRequest(previous => previous.status === 'error' && previous.attempt === effectiveAttempt
      ? { attempt: effectiveAttempt + 1, status: 'loading' }
      : previous)
  }

  const handleLoad = useCallback(() => {
    setRequest((previous) =>
      previous.attempt === effectiveAttempt && previous.status === 'loading'
        ? { attempt: effectiveAttempt, status: 'loaded' }
        : previous,
    )
  }, [effectiveAttempt])

  const handleError = useCallback(() => {
    setRequest((previous) =>
      previous.attempt === effectiveAttempt && previous.status === 'loading'
        ? { attempt: effectiveAttempt, status: 'error' }
        : previous,
    )
  }, [effectiveAttempt])

  if (isUri && !isLocalFile && !isRemoteHttps) {
    return <View style={[styles.root, style]}><MediaPlaceholder kind={kind} dark={dark} compact={compact} /></View>
  }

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
        key={`${sourceKey}#${effectiveAttempt}`}
        source={source}
        recyclingKey={`${sourceKey}#${effectiveAttempt}`}
        priority={priority}
        contentPosition={contentPosition}
        cachePolicy={isUri ? 'memory-disk' : 'memory'}
        autoplay={autoplay}
        transition={effectiveTransition}
        accessible={accessible}
        accessibilityLabel={accessibilityLabel}
        contentFit={contentFit}
        onLoad={isRemoteHttps ? handleLoad : undefined}
        onError={isRemoteHttps ? handleError : undefined}
        style={[StyleSheet.absoluteFill, imageStyle]}
      />
      {currentStatus === 'error' && canRetryNow ? (
        <View
          pointerEvents="box-none"
          onLayout={({ nativeEvent: { layout } }) =>
            setFitsRetry(layout.width >= 112 && layout.height >= 52)
          }
          style={styles.retryOverlay}
        >
          {fitsRetry ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={w.imageRetry}
              onPress={triggerRetry}
              style={[
                styles.retryPill,
                { backgroundColor: dark ? '#14181E' : '#FCFAF5' },
              ]}
            >
              <Retry size={15} color={dark ? '#F3EFE8' : '#201F1B'} />
              <Text
                maxFontSizeMultiplier={1.5}
                style={{ fontSize: 12, fontWeight: '600', color: dark ? '#F3EFE8' : '#201F1B' }}
              >
                {w.retry}
              </Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  root: {
    overflow: 'hidden',
  },
  retryOverlay: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  retryPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 48,
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 999,
  },
})
