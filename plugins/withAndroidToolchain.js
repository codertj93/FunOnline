/** Android 构建配置：Expo 依赖要求 API 37，但不改变目标和最低系统版本。 */
const { AndroidConfig, withAndroidManifest, withAndroidStyles, withProjectBuildGradle } = require('expo/config-plugins')

// 版本必须在 expo-root-project 应用前写入，后写会导致模块读取到不同版本。
const block = `// FunOnline Android toolchain
ext {
  compileSdkVersion = 37
  buildToolsVersion = "36.0.0"
  ndkVersion = "28.2.13676358"
}
// End FunOnline Android toolchain`

function configure(source) {
  const anchor = /^apply plugin: ["']expo-root-project["']/m
  if (!anchor.test(source)) throw Error('Expo Android root plugin not found')
  const clean = source.replace(
    /\/\/ FunOnline Android toolchain[\s\S]*?\/\/ End FunOnline Android toolchain\r?\n/g,
    '',
  )
  return clean.replace(anchor, (line) => block + '\n' + line)
}
/**
 * Android 重建 Activity 会使正在编辑的稿件与导航栈失去关联。
 * 保留已有配置变化声明，字号由 RN DeviceInfo 在恢复前台时更新。
 * @param {string} changes 主 Activity 的原始配置声明。
 * @returns {string} 按原顺序去重后的配置。
 */
function retainFontScale(changes = '') {
  return [...new Set([...changes.split('|').filter(Boolean), 'fontScale'])].join('|')
}

/**
 * RN 会从 AppTheme 读取系统导航栏对比度开关，默认值会在透明背景上叠加浅色衬底。
 * @param {import('@expo/config-plugins').AndroidConfig.Resources.ResourceXML} xml 原生主题资源。
 * @returns {import('@expo/config-plugins').AndroidConfig.Resources.ResourceXML} 保留安全区的透明导航栏主题。
 */
function navigationTheme(xml) {
  const { assignStylesValue, getAppThemeGroup } = AndroidConfig.Styles
  const parent = getAppThemeGroup()
  const transparent = assignStylesValue(xml, {
    add: true, parent, name: 'android:navigationBarColor', value: '@android:color/transparent',
  })
  const drawing = assignStylesValue(transparent, {
    add: true, parent, name: 'android:windowDrawsSystemBarBackgrounds', value: 'true',
  })
  const contrastOff = assignStylesValue(drawing, {
    add: true, parent, name: 'android:enforceNavigationBarContrast', value: 'false', targetApi: '29',
  })
  return contrastOff
}

module.exports = (config) => {
  const manifest = withAndroidManifest(config, (mod) => {
    const activity = AndroidConfig.Manifest.getMainActivityOrThrow(mod.modResults)
    activity.$['android:configChanges'] = retainFontScale(activity.$['android:configChanges'])
    return mod
  })
  const themed = withAndroidStyles(manifest, (mod) => {
    mod.modResults = navigationTheme(mod.modResults)
    return mod
  })
  return withProjectBuildGradle(themed, (mod) => {
    mod.modResults.contents = configure(mod.modResults.contents)
    return mod
  })
}
module.exports.configure = configure
module.exports.retainFontScale = retainFontScale
module.exports.navigationTheme = navigationTheme
