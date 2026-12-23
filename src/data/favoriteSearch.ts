/** 本机收藏查询仅使用可展示标题，不索引历史快照或撤稿内容。 */
type Item = { id: string; title: string; pic: number }

/**
 * 在保留收藏顺序的同时隔离失效项，避免单条失效导致整队拒播。
 * @param entries 当前分组的收藏，按入库时间倒序。
 * @param catalog 本次允许展示的目录。
 * @param query 仅在内存使用的检索词。
 * @returns 可删除的展示行、标题索引和可打开的内容序列。
 */
export function searchFavorites<T extends { id: string }>(
  entries: readonly T[], catalog: readonly Item[], query: string,
) {
  const index = new Map(catalog.map(item => [item.id, item]))
  const keyword = query.normalize('NFKC').trim().toLowerCase()
  const ids: string[] = []
  const rows = entries.filter(({ id }) => {
    const item = index.get(id)
    if (!item) return !keyword
    if (!item.title.normalize('NFKC').toLowerCase().includes(keyword)) return false
    ids.push(id)
    return true
  })
  return { rows, index, ids }
}
