/** M1/M2 · 本地录音必须与版权清单、媒体时长和队列顺序一致。 */
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import test from 'node:test'
import { appleSongPage, popCatalog, weekndSongs } from '../src/data/pop.ts'
import { advance } from '../src/data/rules.ts'

const directory = 'assets/mock/audio'
const credits = readFileSync('docs/qa/14-流行音乐与来源.md', 'utf8')

test('T05 · 全部流行音频有独立标识、许可记录及正确的 M4A 时长', () => {
  const files = popCatalog.map(track => track.id + '.m4a')
  assert.deepEqual(files.sort(), readdirSync(directory).filter(name => name.endsWith('.m4a')).sort())
  for (const { id, title, seconds } of popCatalog) {
    const row = credits.split('\n').find(line => line.includes(`\`${id}.m4a\``))
    assert.ok(row?.includes('[' + title + '](https://freemusicarchive.org/music/holiznacc0/'))
    const bytes = readFileSync(directory + '/' + id + '.m4a')
    assert.equal(bytes.toString('ascii', 4, 8), 'ftyp')
    // 当前 AAC 转码器生成版本 0 的电影头，时长按媒体时间基换算。
    const header = bytes.indexOf('mvhd')
    assert.ok(header > 0)
    assert.equal(bytes[header + 4], 0)
    assert.equal(Math.round(bytes.readUInt32BE(header + 20) / bytes.readUInt32BE(header + 16)), seconds)
  }
})

test('T06 · 仅准许已登记的外部歌曲，不能拼接任意域名、路径或查询', () => {
  for (const song of weekndSongs) {
    assert.equal(appleSongPage(song.id), 'https://music.apple.com/cn/song/' + song.id)
    assert.ok(credits.includes(appleSongPage(song.id)))
  }
  for (const id of ['', '0', '../music', '1488408568?x', 'https://example.com', ...popCatalog.map(t => t.id)]) {
    assert.equal(appleSongPage(id), null)
  }
})

test('T07 · 按序播放覆盖整个本地合辑，末曲回到首曲', () => {
  const visited = []
  let state = { index: 0, history: [], remaining: [] }
  for (let i = 0; i < popCatalog.length; i++) {
    visited.push(popCatalog[state.index].id)
    state = advance(state, popCatalog.length, 0, 1, true)
  }
  assert.equal(state.index, 0)
  assert.deepEqual(visited, popCatalog.map(track => track.id))
})
