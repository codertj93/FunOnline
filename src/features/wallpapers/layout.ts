/** 壁纸库 V5 排版规则。只对已有作品分行，不创建会被错误翻到的占位图。 */

/** 首图独占第一行；其余按原顺序分组，尾行的剩余空间由该行作品平分。 */
export function galleryRows<T>(items: readonly T[], columns: number): T[][] {
  if (!items.length) return []
  const size = Number.isInteger(columns) && columns > 0 ? columns : 1
  const rows = [[items[0]]]
  for (let i = 1; i < items.length; i += size) {
    rows.push(items.slice(i, i + size))
  }
  return rows
}
