/** Android 构建配置：Expo 依赖要求 API 37，但不改变目标和最低系统版本。 */
const { withProjectBuildGradle } = require('expo/config-plugins')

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
module.exports = (config) =>
  withProjectBuildGradle(config, (mod) => {
    mod.modResults.contents = configure(mod.modResults.contents)
    return mod
  })
module.exports.configure = configure
