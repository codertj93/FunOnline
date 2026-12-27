/** 当前窗口的分区、内容尺寸与实测导航占区。只移动容器，不随尺寸重建导航栈。 */
import { createContext, useContext, useState, type ReactNode } from 'react'
import { Platform, StyleSheet, View, useWindowDimensions, type NativeSyntheticEvent, type ViewProps } from 'react-native'
import { requireNativeView, requireOptionalNativeModule } from 'expo'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { regions, type Division } from './adaptive'

type ProbeProps = ViewProps & { darkSurface?: boolean; onDivision: (event: NativeSyntheticEvent<Division>) => void }
// 开发期间旧壳仍可回到单栏。正式验证必须检查原生模块实际存在。
const Probe = requireOptionalNativeModule('FunWindow')
  ? requireNativeView<ProbeProps>('FunWindow')
  : null

const Geometry = createContext<Division | null>(null)
const Dock = createContext(0)
const Report = createContext<(height: number) => void>(() => {})

/** 只在根窗口挂载一次，不参与触摸或读屏遍历。 */
export function WindowProvider({ children, darkSurface }: { children: ReactNode; darkSurface: boolean }) {
  const [division, setDivision] = useState<Division | null>(null)
  const [height, setHeight] = useState(0)
  return (
    <Geometry.Provider value={division}>
      <Report.Provider value={setHeight}>
        <Dock.Provider value={height}>
          {/* 必须置于内容之下并包在 ReactViewGroup(pointerEvents="none") 内，避免 Android Fabric 将自定义原生 ExpoView 误判为顶层触摸命中目标 */}
          {Probe ? (
            <View
              pointerEvents="none"
              accessible={false}
              importantForAccessibility="no-hide-descendants"
              style={StyleSheet.absoluteFill}
            >
              <Probe
                {...(Platform.OS === 'android' ? { darkSurface } : {})}
                style={StyleSheet.absoluteFill}
                pointerEvents="none"
                accessible={false}
                onDivision={({nativeEvent: {width, height, x, y, w, h}}) =>
                  setDivision(w || h ? {width, height, x, y, w, h} : null)}
              />
            </View>
          ) : null}
          {children}
        </Dock.Provider>
      </Report.Provider>
    </Geometry.Provider>
  )
}

export const useDockHeight = () => useContext(Dock)
export const useReportDock = () => useContext(Report)

/** 分隔存在时上方或左侧为作品/导航，下方或右侧为操作区。模态页不扣 Tab 宽度。 */
export function usePane(modal = false) {
  const window = useWindowDimensions()
  const insets = useSafeAreaInsets()
  const split = regions(window.width, window.height, useContext(Geometry))
  const vertical = split?.axis === 'vertical'
  const horizontal = split?.axis === 'horizontal'
  const rail = !modal && !split && window.height - insets.top - insets.bottom >= 288 &&
    (window.width >= 840 || (window.width >= 640 && window.height < 480))
  const left = vertical ? split.before + split.gap : rail ? 88 : 0
  const top = horizontal ? split.before + split.gap : 0
  return {
    ...window, split, rail, left, top,
    width: window.width - left,
    height: window.height - top,
    frame: { marginLeft: left, marginTop: top },
    usable: window.width - left - insets.left - insets.right,
  }
}
