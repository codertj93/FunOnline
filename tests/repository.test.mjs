/** T11/T12：目录调整后，核查文档、运行资源及启动脚本，不依赖联网或本地生成物。 */
import test from 'node:test'
import { spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'

const files = dir => readdirSync(dir, { recursive: true, withFileTypes: true })
  .filter(entry => entry.isFile() && entry.name !== '.DS_Store').map(entry => join(entry.parentPath, entry.name))
const read = path => readFileSync(path, 'utf8')

test('T12 · 文档中的本地路径和截图有效，所有启动脚本均有入口', () => {
  const docs = ['README.md', ...files('docs').filter(path => path.endsWith('.md'))]
  for (const file of docs) {
    for (const match of read(file).matchAll(/\]\(([^)]+)\)|<img\b[^>]*\bsrc="([^"]+)"/g)) {
      const link = (match[1] ?? match[2]).split('#')[0]
      if (!link || /^(https?:|mailto:)/i.test(link)) continue
      assert.ok(existsSync(resolve(dirname(file), decodeURIComponent(link))), file + ' → ' + link)
    }
  }
  for (const file of files('scripts/dev').filter(path => path.endsWith('.command'))) {
    assert.ok(read('README.md').includes('(' + file + ')'), file)
  }
})

test('T11 · 样本静态引用与磁盘资源双向一致', () => {
  const source = 'src/data/catalog.ts'
  const references = [...read(source).matchAll(/require\(['"]([^'"]+assets\/mock\/[^'"]+)['"]\)/g)]
    .map(match => resolve(dirname(source), match[1]))
  assert.ok(references.length)
  assert.deepEqual([...new Set(references)].sort(), files('assets/mock').map(file => resolve(file)).sort())
})

test('T12 · 离线热点稿完整复用 PDF 的 40 张分稿', async () => {
  const { renderDesign } = await import('../scripts/export-design.mts')
  const html = renderDesign()
  assert.equal(html.match(/data:image\/jpeg;base64,\/9j\//g)?.length, 40)
})

test('T12 · README 版本、包管理工具与章节导航一致', () => {
  const readme = read('README.md')
  const pkg = JSON.parse(read('package.json'))
  assert.ok(readme.includes('v' + pkg.version), '缺少当前应用版本')
  assert.ok(readme.includes('Node.js ' + read('.nvmrc').trim()), '缺少 Node 版本')
  assert.ok(readme.includes(pkg.packageManager.replace('@', ' ')), '缺少 npm 版本')
  const headings = new Set([...readme.matchAll(/^## (.+)$/gm)].map(match => match[1]))
  for (const [, target] of readme.matchAll(/\]\(#([^)]+)\)/g)) {
    assert.ok(headings.has(target), target)
  }
})

test('T12 · 本工程和跨工程停止 Metro 的入口必须隔离且可双击', () => {
  const menu = read('scripts/dev/启动开发控制台.command')
  for (const [name, scope] of [['停止Metro服务', 'project'], ['停止全部Metro服务', 'all']]) {
    const file = 'scripts/dev/' + name + '.command'
    assert.ok(statSync(file).mode & 0o100)
    assert.ok(read(file).includes('stop_metro ' + scope))
    assert.ok(menu.includes(name + '.command'))
  }
})

test('T12 · Android 开发启动校正预览标识和链接，配置异常时拒绝继续', (t) => {
  const { scripts } = JSON.parse(read('package.json'))
  const script = 'scripts/dev/打包Android安装包.command'
  assert.equal(scripts.preandroid, 'bash ' + script + ' --debug --prepare-only')
  const root = mkdtempSync(join(tmpdir(), 'funonline-variant-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  mkdirSync(join(root, 'android/app/src/main'), { recursive: true })
  mkdirSync(join(root, 'scripts/dev'), { recursive: true })
  writeFileSync(join(root, script), read(script))
  // 在临时目录模拟 Expo，禁止回归测试接触真实原生工程和 Gradle 缓存。
  writeFileSync(join(root, 'scripts/dev/_env.sh'), `
    set -eu
    PROJECT_ROOT="$PWD"
    ensure_deps() { :; }
    log_title() { :; }
    log_step() { :; }
    log_err() { echo "$1" >&2; }
    npx() {
      echo "$APP_VARIANT" >> calls
      if [ "$REPAIR" = yes ]; then
        echo "applicationId '$EXPECTED_APP_ID'" > android/app/build.gradle
        echo 'android:scheme="funonline-development"' > android/app/src/main/AndroidManifest.xml
      fi
    }
  `)
  const prepare = (repair) => spawnSync('bash', [script, '--debug', '--prepare-only'], {
    cwd: root, env: { PATH: process.env.PATH, LANG: 'en_US.UTF-8', REPAIR: repair }, encoding: 'utf8',
  })
  const manifest = join(root, 'android/app/src/main/AndroidManifest.xml')
  writeFileSync(join(root, 'android/app/build.gradle'), "applicationId 'app.funonline.preview'")
  writeFileSync(manifest, 'android:scheme="funonline-preview"')
  assert.equal(prepare('yes').status, 0)
  assert.equal(prepare('no').status, 0)
  assert.equal(read(join(root, 'calls')).trim(), 'development')
  writeFileSync(manifest, 'android:scheme="funonline-preview"')
  assert.equal(prepare('no').status, 1)
  assert.equal(prepare('yes').status, 0)
  assert.equal(existsSync(join(root, 'dist')), false)
})

test('T12 · 打包新 APK 后自动清理旧包，dist/apk/ 最多仅保留最新 1 份', (t) => {
  const script = 'scripts/dev/打包Android安装包.command'
  const root = mkdtempSync(join(tmpdir(), 'funonline-apk-prune-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  mkdirSync(join(root, 'android/app/src/main'), { recursive: true })
  mkdirSync(join(root, 'android/app/build/outputs/apk/release'), { recursive: true })
  mkdirSync(join(root, 'scripts/dev'), { recursive: true })
  mkdirSync(join(root, 'dist/apk'), { recursive: true })
  assert.equal(spawnSync('git', ['init', '-q'], { cwd: root }).status, 0)
  writeFileSync(join(root, 'scripts/verify_distribution.py'), read('scripts/verify_distribution.py'))
  writeFileSync(join(root, script), read(script))
  writeFileSync(join(root, 'android/app/build.gradle'), "applicationId 'app.funonline.preview'")
  writeFileSync(join(root, 'android/app/src/main/AndroidManifest.xml'), 'android:scheme="funonline-preview"')
  writeFileSync(join(root, 'android/gradlew'), '#!/usr/bin/env bash\nexit 0\n', { mode: 0o755 })
  writeFileSync(join(root, 'android/app/build/outputs/apk/release/app-release.apk'), 'new-apk-bytes')
  writeFileSync(join(root, 'dist/apk/FunOnline-preview-20260101-0001-old1.apk'), 'old1')
  writeFileSync(join(root, 'dist/apk/FunOnline-preview-20260101-0002-old2.apk'), 'old2')
  writeFileSync(join(root, 'scripts/dev/_env.sh'), `
    set -eu
    PROJECT_ROOT="$PWD"
    ensure_deps() { :; }
    log_title() { :; }
    log_step() { :; }
    log_err() { echo "$1" >&2; }
    pause_exit() { exit "\${1:-0}"; }
  `)
  const res = spawnSync('bash', [script, '--no-open'], {
    cwd: root, env: { PATH: process.env.PATH, LANG: 'en_US.UTF-8' }, encoding: 'utf8',
  })
  assert.equal(res.status, 0, res.stderr)
  const kept = readdirSync(join(root, 'dist/apk')).filter((name) => name.endsWith('.apk'))
  assert.equal(kept.length, 1)
  assert.equal(read(join(root, 'dist/apk', kept[0])), 'new-apk-bytes')
})

test('T12 · 源码、APK、蒲公英回执及重复上传保护', () => {
  const run = spawnSync('python3', ['tests/test_distribution.py'], { encoding: 'utf8' })
  assert.equal(run.status, 0, run.stderr)
})
