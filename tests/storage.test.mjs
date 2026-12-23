import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { registerHooks } from 'node:module'
registerHooks({
  resolve(name, context, next) {
    if (name === './schema')
      return {
        shortCircuit: true,
        url: new URL('../src/data/schema.ts', import.meta.url).href,
      }
    if (name === './rules')
      return {
        shortCircuit: true,
        url: new URL('../src/data/rules.ts', import.meta.url).href,
      }
    const code =
      name === 'expo-sqlite'
        ? 'export const openDatabaseSync=(name)=>name==="funonline.db"?globalThis.legacyDb:globalThis.testDb; export const backupDatabaseSync=()=>globalThis.copyDb()'
        : name === 'react'
          ? 'export const useSyncExternalStore=(_,read)=>read()'
          : null
    if (code)
      return {
        shortCircuit: true,
        url: 'data:text/javascript,' + encodeURIComponent(code),
      }
    return next(name, context)
  },
})
let instance = 0
// Run the same synchronous SQL and transactions against a disposable SQLite database.
async function setup(legacy = '') {
  const source = new DatabaseSync(':memory:')
  source.exec(legacy)
  globalThis.legacyDb = {
    getFirstSync: (sql) => source.prepare(sql).get(),
    closeSync() {},
  }
  globalThis.copyDb = () => sqlite.exec(legacy)
  const sqlite = new DatabaseSync(':memory:')
  const adapter = {
    getFirstSync: (sql, ...a) => sqlite.prepare(sql).get(...a),
    getAllSync: (sql, ...a) => sqlite.prepare(sql).all(...a),
    runSync: (sql, ...a) => sqlite.prepare(sql).run(...a),
    execSync: (sql) => sqlite.exec(sql),
    withTransactionSync(fn) {
      sqlite.exec('BEGIN')
      try {
        fn()
        sqlite.exec('COMMIT')
      } catch (e) {
        sqlite.exec('ROLLBACK')
        throw e
      }
    },
  }
  globalThis.testDb = adapter
  const library = await import('../src/data/library.ts?db=' + instance++)
  return { library, sqlite, source }
}
test('P1 · separate kinds, descending order, duplicate and restart', async () => {
  const { library: l } = await setup()
  const a = { kind: 'photos', id: '1' },
    b = { kind: 'tracks', id: '1' }
  l.favorite(a, true)
  l.favorite(b, true)
  l.favorite(a, true)
  l.restore()
  assert.deepEqual(
    l.useLibrary().favorites.map((x) => x.kind),
    ['tracks', 'photos'],
  )
  l.favorite(a, false)
  l.updateHistory('lake')
  l.updateHistory()
  l.restore()
  assert.equal(l.useLibrary().favorites.length, 1)
  assert.deepEqual(l.useLibrary().history, [])
})
test('W3 · failed transaction leaves UI and durable state unchanged', async () => {
  const { library: l, sqlite } = await setup()
  l.updateHistory('before')
  sqlite.exec(
    "CREATE TRIGGER reject_history BEFORE INSERT ON search_history BEGIN SELECT RAISE(ABORT,'full'); END;",
  )
  assert.equal(l.updateHistory('after'), false)
  l.restore()
  assert.deepEqual(l.useLibrary().history, ['before'])
  sqlite.exec('PRAGMA query_only=on')
  assert.equal(l.favorite({ kind: 'photos', id: '1' }, true), false)
  assert.deepEqual(l.useLibrary().favorites, [])
})
test('S1 · unknown schema is not overwritten', async () => {
  const { library: l, sqlite } = await setup()
  sqlite.exec('PRAGMA user_version=99')
  l.restore()
  assert.ok(l.useLibrary().failed)
  assert.equal(sqlite.prepare('PRAGMA user_version').get().user_version, 99)
})
const old = `CREATE TABLE favorites(kind TEXT,id TEXT,PRIMARY KEY(kind,id));
CREATE TABLE search_history(term TEXT);
CREATE TABLE preferences(key TEXT PRIMARY KEY,value TEXT);
INSERT INTO favorites VALUES('photos','lake'),('tracks','mist');
INSERT INTO search_history VALUES(' É '),('é'),('海');
PRAGMA user_version=1;`
test('P1 · preserve original v1, upgrade sample IDs and normalize history', async () => {
  const { library: l, sqlite, source } = await setup(old)
  assert.equal(source.prepare('PRAGMA user_version').get().user_version, 1)
  assert.equal(sqlite.prepare('PRAGMA user_version').get().user_version, 2)
  assert.deepEqual(l.useLibrary().history, ['É', '海'])
  assert.deepEqual(
    l.useLibrary().favorites.map((x) => x.id),
    ['mist', 'lake'],
  )
  assert.equal(
    sqlite.prepare('SELECT id FROM favorites WHERE kind=?').get('tracks').id,
    'sample:mist',
  )
  assert.ok(l.favorite({ kind: 'tracks', id: 'mist' }, false))
  l.restore()
  assert.deepEqual(
    l.useLibrary().favorites.map((x) => x.id),
    ['lake'],
  )
})
test('P1 · reject malformed legacy database without creating an empty replacement', async () => {
  const { library: l, source } = await setup(
    'CREATE TABLE unknown(id); PRAGMA user_version=1;',
  )
  assert.equal(l.useLibrary().failed, true)
  assert.ok(
    source.prepare("SELECT 1 FROM sqlite_schema WHERE name='unknown'").get(),
  )
  assert.equal(l.updateHistory('do not write'), false)
})
test('M2 · persist milliseconds and reject signed media URLs', async () => {
  const { library: l, sqlite } = await setup()
  const data = { ids: ['sun'], index: 0, position: 12.34, mode: 2 }
  l.persist('session', JSON.stringify(data))
  assert.equal(
    sqlite.prepare('select position_ms from player_snapshot').get().position_ms,
    12340,
  )
  assert.deepEqual(JSON.parse(l.value('session')), data)
  assert.throws(() =>
    l.persist(
      'session',
      JSON.stringify({ ...data, ids: ['https://cdn.invalid/t'] }),
    ),
  )
})
test('P1 · undo keeps original order after reopening, unsafe IDs never enter the DB',async()=>{
 const {library:l}=await setup()
 for(const id of ['one','two','three'])l.favorite({kind:'articles',id},true)
 const middle=l.useLibrary().favorites[1]
 l.favorite(middle,false)
 l.favorite(middle,true)
 assert.deepEqual(l.useLibrary().favorites.map(x=>x.id),['three','two','one'])
 l.restore()
 assert.deepEqual(l.useLibrary().favorites.map(x=>x.id),['three','two','one'])
 assert.equal(l.favorite({kind:'articles',id:'sample:bad'},true),false)
})
test('P1 · same version with missing trigger stays read-only',async()=>{
 const {library:l,sqlite}=await setup()
 sqlite.exec('DROP TRIGGER keep_ten')
 l.restore()
 assert.equal(l.useLibrary().failed,true)
 assert.equal(l.updateHistory('bad'),false)
})

test('T02 · 写入超过十条历史、重复置顶、清空重载不影响收藏', async () => {
  const {library:l}=await setup()
  const item={kind:'photos',id:'lake'}
  l.favorite(item,true)
  for(let i=0;i<13;i++) assert.ok(l.updateHistory('item'+i))
  l.updateHistory('ITEM5')
  l.restore()
  const values=l.useLibrary().history.map(term=>term.toLowerCase())
  assert.equal(values.length,10)
  assert.equal(values[0],'item5')
  assert.equal(new Set(values).size,10)
  assert.ok(l.updateHistory())
  l.restore()
  assert.deepEqual(l.useLibrary().history,[])
  assert.equal(l.useLibrary().favorites[0].id,'lake')
  l.favorite(item,false)
  l.restore()
  assert.equal(l.useLibrary().favorites.length,0)
})

test('T07 · 关闭迷你条后重读保留隐藏状态，偏好写失败时进度一起回滚', async () => {
  const {library, sqlite} = await setup()
  const state = {ids:['sun'], index:0, position:11, mode:0, dismissed:true}
  library.persist('session', JSON.stringify(state))
  library.restore()
  assert.deepEqual(JSON.parse(library.value('session')), state)
  sqlite.exec("CREATE TRIGGER reject_hide BEFORE DELETE ON preferences BEGIN SELECT RAISE(ABORT,'full'); END;")
  assert.throws(() => library.persist('session', JSON.stringify({...state, position:23, dismissed:false})))
  assert.deepEqual(JSON.parse(library.value('session')), state)
  sqlite.exec('DROP TRIGGER reject_hide')
  library.persist('session', JSON.stringify({...state, dismissed:false}))
  assert.ok(!JSON.parse(library.value('session')).dismissed)
})
