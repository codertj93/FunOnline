/**
 * Android 启动主题系统栏配置：与 AppTheme 保持一致的透明导航栏和关闭对比衬色。
 * 必须在 expo-splash-screen 创建 Theme.App.SplashScreen 之后应用（Expo 插件按 LIFO 执行，
 * 因此本插件须注册在 expo-splash-screen 之前），避免冷启动首帧在三键导航设备上闪出浅色底条；
 * 目标样式缺失或 parent 异常时立即报错，防止静默生成无父主题的残缺样式。
 * 页面自身的图标明暗仍由 FunWindow 原生探针在运行时更新。
 */
const { AndroidConfig, withAndroidStyles } = require('expo/config-plugins')

/**
 * 校验 expo-splash-screen 已生成目标样式，确保插件顺序正确。
 * @param {import('@expo/config-plugins').AndroidConfig.Resources.ResourceXML} xml 原生主题资源。
 * @returns {import('@expo/config-plugins').AndroidConfig.Resources.ResourceXML} 目标样式节点。
 */
function assertSplashStyle(xml) {
  const styles = xml?.resources?.style
  const style = Array.isArray(styles)
    ? styles.find((entry) => entry?.$?.name === 'Theme.App.SplashScreen')
    : undefined
  if (!style) {
    throw new Error('withAndroidSystemBars: 未找到 Theme.App.SplashScreen；请将本插件注册在 expo-splash-screen 之前以确保 LIFO 后执行')
  }
  if (style.$?.parent !== 'Theme.SplashScreen') {
    throw new Error(`withAndroidSystemBars: Theme.App.SplashScreen parent 应为 Theme.SplashScreen，实际为 ${style.$?.parent || '(空)'}`)
  }
  return style
}

/**
 * @param {import('@expo/config-plugins').AndroidConfig.Resources.ResourceXML} xml 原生主题资源。
 * @returns {import('@expo/config-plugins').AndroidConfig.Resources.ResourceXML} 同步后的主题资源。
 */
function splashTheme(xml) {
  assertSplashStyle(xml)
  const { assignStylesValue } = AndroidConfig.Styles
  const parent = { name: 'Theme.App.SplashScreen' }
  const transparent = assignStylesValue(xml, {
    add: true, parent, name: 'android:navigationBarColor', value: '@android:color/transparent',
  })
  const drawing = assignStylesValue(transparent, {
    add: true, parent, name: 'android:windowDrawsSystemBarBackgrounds', value: 'true',
  })
  return assignStylesValue(drawing, {
    add: true, parent, name: 'android:enforceNavigationBarContrast', value: 'false', targetApi: '29',
  })
}

module.exports = (config) =>
  withAndroidStyles(config, (mod) => {
    mod.modResults = splashTheme(mod.modResults)
    return mod
  })
module.exports.splashTheme = splashTheme
module.exports.assertSplashStyle = assertSplashStyle
