import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const { build } = JSON.parse(
  readFileSync(new URL('../eas.json', import.meta.url), 'utf8'),
)

test('T12 · isolate development, simulator, preview and production', async () => {
  const previous = process.env.APP_VARIANT
  try {
    assert.equal(build.development.developmentClient, true)
    assert.equal(build.development.ios?.simulator ?? false, false)
    assert.equal(build['development-simulator'].extends, 'development')
    assert.equal(build['development-simulator'].ios.simulator, true)
    assert.equal(build.preview.developmentClient, false)
    for (const name of ['development', 'preview']) {
      const profile = build[name]
      assert.equal(profile.env.APP_VARIANT, name)
      assert.equal(profile.distribution, 'internal')
      assert.equal(profile.channel, name)
      assert.equal(profile.environment, name)
      assert.equal(profile.runtimeVersion, undefined)
      process.env.APP_VARIANT = name
      const { default: config } = await import('../app.config.ts?' + name)
      assert.equal(config.name, '随身画报')
      assert.equal(config.owner, 'jett93')
      assert.equal(config.extra.variant, name)
      assert.deepEqual(config.runtimeVersion, { policy: 'fingerprint' })
      assert.equal(config.ios.runtimeVersion, undefined)
      assert.equal(config.android.runtimeVersion, undefined)
      assert.equal(config.updates.enabled, false)
      assert.equal(
        config.updates.url,
        'https://u.expo.dev/0584c89e-ec73-4011-b710-db4ac107f604',
      )
      assert.equal(config.slug, 'funonline')
      assert.equal(
        config.extra.eas?.projectId,
        '0584c89e-ec73-4011-b710-db4ac107f604',
      )
      assert.equal(config.scheme, 'funonline-' + name)
      assert.equal(config.ios.bundleIdentifier, 'app.funonline.' + name)
      assert.equal(config.android.package, config.ios.bundleIdentifier)
    }
    assert.equal(build.production.channel, 'production')
    assert.equal(build.production.environment, 'production')
    assert.equal(build.production.env.APP_VARIANT, 'production')
    process.env.APP_VARIANT = build.production.env.APP_VARIANT
    await assert.rejects(
      import('../app.config.ts?production'),
      /Production identity/,
    )
  } finally {
    if (previous === undefined) delete process.env.APP_VARIANT
    else process.env.APP_VARIANT = previous
  }
})
test('T11 · launcher art for both platforms uses opaque square PNGs', async () => {
  process.env.APP_VARIANT = 'development'
  const { default: config } = await import('../app.config.ts?icons')
  for (const path of [
    config.icon,
    config.android.adaptiveIcon.foregroundImage,
  ]) {
    const bytes = readFileSync(path)
    assert.equal(bytes.toString('ascii', 1, 4), 'PNG')
    assert.equal(bytes.readUInt32BE(16), 1024)
    assert.equal(bytes.readUInt32BE(20), 1024)
    assert.equal(bytes[25], 2)
  }
})

test('T12 · README 正文、链接和隐藏注释均不得泄露 Expo 账号或项目标识', async () => {
  const { default: config } = await import('../app.config.ts?development')
  const readme = readFileSync('README.md', 'utf8').toLowerCase()
  for (const value of [config.owner, config.extra.eas.projectId, 'expo.dev/accounts/']) {
    assert.ok(!readme.includes(value.toLowerCase()), 'README 含 Expo 账号或项目标识')
  }
})

test('T12 · project and runtime policy stay consistent across delivery materials', async () => {
  const { default: config } = await import('../app.config.ts?development')
  const fullName = '@' + config.owner + '/' + config.slug
  for (const file of [
    'docs/05-开发与验收计划.md',
    'docs/M0/05-准入与合规.md',
    'docs/M0/06-Expo工程与更新策略.md',
    'docs/M0/01-openapi.yaml',
    'docs/M0/eas-development.yml',
  ]) {
    const content = readFileSync(file, 'utf8')
    assert.ok(content.includes(fullName), file)
    assert.ok(content.includes(config.extra.eas.projectId), file)
    assert.deepEqual(
      [...new Set(content.match(/@jett93\/[\w-]+/g))],
      [fullName],
      file,
    )
  }
})

test('T12 · CNG keeps the Android compile API at the Expo AAR requirement', async () => {
  const { default: plugin } = await import('../plugins/withAndroidToolchain.js')
  const source = 'apply plugin: "expo-root-project"\n'
  const result = plugin.configure(source)
  assert.equal(plugin.configure(result), result)
  assert.match(result, /compileSdkVersion = 37[\s\S]*apply plugin:/)
  assert.doesNotMatch(result, /targetSdkVersion|minSdkVersion/)
})

test('T03 T12 · only saving pictures is required, never photo selection or recording', async () => {
  const { default: config } = await import('../app.config.ts?media-minimum')
  const [, media] = config.plugins.find(
    (entry) => entry[0] === 'expo-media-library',
  )
  assert.equal(media.photosPermission, false)
  assert.ok(media.savePhotosPermission)
  assert.deepEqual(media.granularPermissions, [])
  for (const name of [
    'READ_MEDIA_VISUAL_USER_SELECTED',
    'READ_MEDIA_IMAGES',
    'READ_MEDIA_VIDEO',
    'READ_MEDIA_AUDIO',
    'READ_EXTERNAL_STORAGE',
    'RECORD_AUDIO',
  ]) {
    assert.ok(
      config.android.blockedPermissions.includes('android.permission.' + name),
    )
  }
})

test('T11 · Android 字号改变保留当前 Activity 与既有配置', async () => {
  const { default: plugin } = await import('../plugins/withAndroidToolchain.js')
  const updated = plugin.retainFontScale('keyboard|uiMode|orientation')
  assert.equal(updated, 'keyboard|uiMode|orientation|fontScale')
  assert.equal(plugin.retainFontScale(updated), updated)
})

test('T11 · Android 导航栏使用透明底且关闭系统自动对比衬底，重复生成不累积条目', async () => {
  const { default: plugin } = await import('../plugins/withAndroidToolchain.js')
  const xml = { resources: { style: [{ $: { name: 'AppTheme' }, item: [] }] } }
  const result = plugin.navigationTheme(plugin.navigationTheme(xml))
  for (const [name, expected] of [
    ['android:enforceNavigationBarContrast', 'false'],
    ['android:navigationBarColor', '@android:color/transparent'],
    ['android:windowDrawsSystemBarBackgrounds', 'true'],
  ]) {
    const items = result.resources.style[0].item.filter(item => item.$.name === name)
    assert.deepEqual(items.map(item => item._), [expected])
  }
})

test('T11 · Android 启动主题同步透明导航栏，冷启不闪出浅色衬底', async () => {
  const { default: plugin } = await import('../plugins/withAndroidSystemBars.js')
  const xml = {
    resources: {
      style: [{ $: { name: 'AppTheme' }, item: [] }, { $: { name: 'Theme.App.SplashScreen', parent: 'Theme.SplashScreen' }, item: [] }],
    },
  }
  const result = plugin.splashTheme(plugin.splashTheme(xml))
  const splash = result.resources.style.find(style => style.$?.name === 'Theme.App.SplashScreen')
  for (const [name, expected] of [
    ['android:enforceNavigationBarContrast', 'false'],
    ['android:navigationBarColor', '@android:color/transparent'],
    ['android:windowDrawsSystemBarBackgrounds', 'true'],
  ]) {
    const items = splash.item.filter(item => item.$.name === name)
    assert.deepEqual(items.map(item => item._), [expected])
  }
  assert.throws(
    () => plugin.assertSplashStyle({ resources: { style: [{ $: { name: 'AppTheme' }, item: [] }] } }),
    /未找到 Theme\.App\.SplashScreen/,
  )
  assert.throws(
    () => plugin.assertSplashStyle({ resources: { style: [{ $: { name: 'Theme.App.SplashScreen' }, item: [] }] } }),
    /parent 应为 Theme\.SplashScreen/,
  )
})
