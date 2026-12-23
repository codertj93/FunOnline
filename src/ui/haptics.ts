/**
 * 触感反馈适配层（expo-haptics 统一封装）
 *
 * 设计约束（遵循 expo-animation 与 Apple HIG playing-haptics）：
 * 1. 仅在明确的用户操作提交节点触发，绝不在滚动或连续帧回调中调用；
 * 2. 统一捕获异常，确保在不支持触感引擎的模拟器或中低端 Android 设备上零崩溃；
 * 3. 永远搭配视觉反馈使用，不作为唯一状态提示。
 */
import { recordFault } from '@/platform/diagnostics'
import * as Haptics from 'expo-haptics'

/** 轻量选择反馈：用于底栏切换、分段切换、播放模式切换 */
export function tapSelection() {
  void Haptics.selectionAsync().catch(() => recordFault('haptic'))
}

/** 轻冲击反馈：用于收藏点赞、按钮主提交、卡片确认 */
export function tapLight() {
  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => recordFault('haptic'))
}

/** 中冲击反馈：用于删除、清空等破坏性确认动作 */
export function tapMedium() {
  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => recordFault('haptic'))
}

/** 成功通知反馈：用于相册保存成功、模拟反馈回执到达 */
export function notifySuccess() {
  void Haptics.notificationAsync(
    Haptics.NotificationFeedbackType.Success,
  ).catch(() => recordFault('haptic'))
}

/** 错误通知反馈：用于权限被拒、写入失败或表单校验未通过 */
export function notifyError() {
  void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(
    () => recordFault('haptic'),
  )
}
