/** T11/T12：目录调整后，核查文档、运行资源及启动脚本，不依赖联网或本地生成物。 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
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
