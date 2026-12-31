/** 固定 Expo 源码版本，依赖安装后可重复应用；上下文漂移时拒绝静默跳过。 */
import { spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, readFileSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'

const root = 'node_modules/expo-video'
const target = join(root, 'android/src/main/java/expo/modules/video')
const manifest: unknown = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
if (!manifest || typeof manifest !== 'object' || !('version' in manifest) || manifest.version !== '58.0.14') {
  throw new Error('请先复核 expo-video 58.0.14 原生补丁与当前依赖的差异')
}

const files = ['VideoTransport.kt', 'VideoStartup.kt']
const restore = process.argv.includes('--restore')
const patch = join(import.meta.dirname, 'expo-video.patch')

/** git apply 支持没有 .git 元数据的 EAS 工作目录，整组修改先检查再应用。 */
function apply(reverse: boolean, check: boolean): boolean {
  const flags = [...(reverse ? ['--reverse'] : []), ...(check ? ['--check'] : [])]
  const result = spawnSync('git', ['apply', '--whitespace=nowarn', '--directory=' + target, ...flags, patch],
    { stdio: check ? 'pipe' : 'inherit' })
  if (result.error) throw result.error
  return result.status === 0
}

if (!apply(!restore, true) && (!apply(restore, true) || !apply(restore, false))) {
  throw new Error('视频补丁上下文不匹配，请核查依赖版本和本地修改')
}
for (const file of files) {
  const dest = join(target, file)
  if (!restore) copyFileSync(join(import.meta.dirname, file), dest)
  else if (existsSync(dest)) unlinkSync(dest)
}
