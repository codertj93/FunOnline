/** 离线热点稿复用 PDF 内嵌的原始图片，避免仓库保存两份设计资源。 */
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'

/**
 * PDF 重新排版后偏移可能变化，必须校验每张图片，防止热点与页面错配。
 * @returns 包含全部图片、可独立打开的离线文档。
 * @throws 模板与 PDF 版本不匹配时终止生成。
 */
export function renderDesign(): string {
  const pdf = readFileSync(new URL('../docs/design/FunOnline.pdf', import.meta.url))
  const template = readFileSync(new URL('../docs/design/FunOnline.template.html', import.meta.url), 'utf8')
  let count = 0
  const html = template.replace(/\{\{jpeg:(\d+):(\d+):([a-f0-9]{64})\}\}/g,
    (_match: string, offset: string, size: string, digest: string) => {
      const start = Number(offset)
      const image = pdf.subarray(start, start + Number(size))
      if (image.length !== Number(size) || createHash('sha256').update(image).digest('hex') !== digest) {
        throw new Error(`第 ${count + 1} 张分稿与 PDF 不匹配，请同步更新热点模板`)
      }
      count++
      return image.toString('base64')
    })
  if (count !== 40 || html.includes('{{jpeg:')) throw new Error('热点模板应包含 40 张分稿')
  return html
}

if (import.meta.main) {
  const html = renderDesign()
  const output = new URL('../dist/', import.meta.url)
  mkdirSync(output, { recursive: true })
  writeFileSync(new URL('FunOnline.html', output), html)
}
