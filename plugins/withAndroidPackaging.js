/**
 * Android 预览与发布包体积优化配置插件（Expo CNG）
 *
 * 优化项（不改动任何业务功能与原生权限边界）：
 * 1. expo.useLegacyPackaging=true：在 APK 内压缩 .so 原生库（约缩减 60% 原生库体积）；
 * 2. android.enableShrinkResourcesInReleaseBuilds=true：Release 开启 R8 资源裁剪；
 * 3. expo.gif.enabled=false / expo.webp.enabled=false：应用全量通过 expo-image 渲染图像，
 *    禁用 RN 内置 Fresco GIF/WebP 解码库可显著缩减原生库体积。
 */
const { withGradleProperties } = require('expo/config-plugins')

const overrides = [
  // 双端页面均按系统栏 inset 设计；显式开启 RN edge-to-edge，避免模板默认值变化导致旧 Android 版本退回内容不透明裁切。
  ['edgeToEdgeEnabled', 'true'],
  ['expo.useLegacyPackaging', 'true'],
  ['android.enableShrinkResourcesInReleaseBuilds', 'true'],
  ['expo.gif.enabled', 'false'],
  ['expo.webp.enabled', 'false'],
]

function applyProperties(properties) {
  const next = properties.filter(
    (item) => !(item.type === 'property' && overrides.some(([k]) => k === item.key)),
  )
  for (const [key, value] of overrides) {
    next.push({ type: 'property', key, value })
  }
  return next
}

module.exports = (config) =>
  withGradleProperties(config, (mod) => {
    mod.modResults = applyProperties(mod.modResults)
    return mod
  })

module.exports.applyProperties = applyProperties
module.exports.overrides = overrides
