/**
 * 页面内浮层面板（Android 根节点 Portal / iOS 原生 Modal）
 *
 * Android 若使用 RN Modal 会创建独立 Dialog 窗口：其主题不继承应用的动态导航栏明暗与
 * 对比衬色配置，三键导航下可能出现浅色底条、深色纸面配深色图标等问题，且无法复用根窗口探针。
 * 因此在 Android 通过根节点 Portal 绘制到导航栈与 TabBar 之上，仍由宿主主窗口统一管理系统栏；
 * 根布局在浮层打开时将底层导航树标记为 no-hide-descendants，宿主自身保持可访问，实现读屏焦点隔离；
 * 硬件返回键用于关闭面板。iOS 继续保留原生 Modal，维持既有转场、焦点隔离与 onRequestClose 行为。
 */
import {
  useEffect,
  useId,
  useLayoutEffect,
  useSyncExternalStore,
  type ReactNode,
} from 'react'
import { BackHandler, Modal, Platform, StyleSheet, View } from 'react-native'

type Entry = { id: string; node: ReactNode }

let entries: Entry[] = []
let version = 0
const listeners = new Set<() => void>()

/** 通知 Portal 宿主刷新；仅在布局提交或卸载时调用，不参与组件渲染。 */
function notify() {
  version += 1
  listeners.forEach((listener) => listener())
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

function getVersion() {
  return version
}

function setEntry(id: string, node: ReactNode) {
  const index = entries.findIndex((entry) => entry.id === id)
  entries = index >= 0
    ? entries.map((entry, i) => (i === index ? { id, node } : entry))
    : [...entries, { id, node }]
  notify()
}

function removeEntry(id: string) {
  const next = entries.filter((entry) => entry.id !== id)
  if (next.length !== entries.length) {
    entries = next
    notify()
  }
}

/** 根节点挂载的 Portal 宿主：Android 覆盖整个导航栈与 TabBar，保持可访问焦点。 */
export function PanelOverlayHost() {
  useSyncExternalStore(subscribe, getVersion, getVersion)
  if (entries.length === 0) return null
  return (
    <View
      style={[StyleSheet.absoluteFill, styles.host]}
      importantForAccessibility="yes"
      accessibilityViewIsModal
    >
      {entries[entries.length - 1].node}
    </View>
  )
}

/** 浮层是否打开；根布局据此隐藏底层 Stack（含常驻 TabBar）的可访问性与交互。 */
export function usePanelOverlayOpen(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => entries.length > 0,
    () => false,
  )
}

export function PanelOverlay({
  onClose,
  children,
}: {
  onClose: () => void
  children: ReactNode
}) {
  const id = useId()
  const android = Platform.OS === 'android'

  useEffect(() => {
    if (!android) return
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      onClose()
      return true
    })
    return () => subscription.remove()
  }, [android, onClose])

  // Android：把内容与最新状态提交到根节点 Portal；iOS 保持原生 Modal。
  useLayoutEffect(() => {
    if (android) setEntry(id, children)
  })
  useLayoutEffect(() => {
    if (!android) return
    return () => removeEntry(id)
  }, [android, id])

  if (!android) {
    return (
      <Modal transparent visible statusBarTranslucent onRequestClose={onClose}>
        {children}
      </Modal>
    )
  }
  return null
}

const styles = StyleSheet.create({
  host: {
    zIndex: 900,
    elevation: 900,
  },
})
