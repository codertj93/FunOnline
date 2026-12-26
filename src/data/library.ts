/**
 * 本机 SQLite v2 持久化引擎（P1/P2/S1 · 收藏、搜索历史、已读与播放快照唯一事实来源）
 *
 * 容错与迁移策略：
 * - 首次启动按 PRAGMA quick_check 与 user_version 检查完整性，检测到 v1 旧库时先通过
 *   backupDatabaseSync 备份到 v2 新文件再在事务内升级，绝不覆盖或清空原始库；
 * - 若遇到未知高版本或缺失触发器等结构异常，切换只读降级态并保留上次内存快照，不阻塞用户浏览。
 */
import {
  backupDatabaseSync,
  openDatabaseSync,
  type SQLiteDatabase,
} from 'expo-sqlite'
import { useSyncExternalStore } from 'react'
import { nextHistory, term } from './rules'
import { ddl, fresh, upgrade } from './schema'
export type Kind = 'photos' | 'articles' | 'tracks'
export type Entry = { kind: Kind; id: string; addedAt?: number }
let db: SQLiteDatabase | undefined
let snapshot = {
  favorites: [] as Entry[],
  history: [] as string[],
  read: [] as string[],
  failed: false,
}
const listeners = new Set<() => void>()
function notify() {
  listeners.forEach((fn) => fn())
}
const validId = (v: unknown): v is string =>
  typeof v === 'string' && /^[a-zA-Z0-9_-]{1,96}$/.test(v)
function versionOf(d: SQLiteDatabase) {
  return d.getFirstSync<{ user_version: number }>('PRAGMA user_version')
    ?.user_version
}
function check(d: SQLiteDatabase) {
  if (
    d.getFirstSync<{ quick_check: string }>('PRAGMA quick_check')
      ?.quick_check !== 'ok'
  )
    throw Error('integrity')
}
function empty(d: SQLiteDatabase) {
  return !d.getFirstSync(
    "SELECT 1 FROM sqlite_schema WHERE name NOT LIKE 'sqlite_%' LIMIT 1",
  )
}
function load() {
  const d = db ?? openDatabaseSync('funonline-sample-v2.db')
  try {
    check(d)
    if (versionOf(d) === 0 && empty(d)) {
      const source = openDatabaseSync('funonline.db')
      try {
        check(source)
        if (versionOf(source) === 1) {
          backupDatabaseSync({
            sourceDatabase: source,
            destDatabase: d,
            sourceDatabaseName: 'main',
            destDatabaseName: 'main',
          })
          if (versionOf(d) !== 1) throw Error('backup')
          check(d)
        } else if (versionOf(source) === 0 && empty(source)) d.execSync(fresh)
        else throw Error('legacy schema')
      } finally {
        source.closeSync()
      }
    }
    if (versionOf(d) === 1) {
      // Replay the original newest-first rows using JS Unicode case folding.
      const old = d.getAllSync<{ term: string }>(
        'SELECT term FROM search_history ORDER BY rowid DESC',
      )
      const history = old.reduce<string[]>(
        (acc, row) => nextHistory(acc, row.term),
        [],
      )
      d.execSync(upgrade.slice(0, upgrade.lastIndexOf('COMMIT;')))
      d.execSync('DELETE FROM search_history')
      const now = Date.now()
      history.forEach((t, i) =>
        d.runSync(
          'INSERT INTO search_history VALUES (?,?,?)',
          t.toLowerCase(),
          t,
          now - i,
        ),
      )
      check(d)
      d.execSync('COMMIT')
    }
    if (versionOf(d) !== 2) throw Error('schema')
    const definitions=d.getAllSync<{sql:string}>("SELECT sql FROM sqlite_schema WHERE name NOT LIKE 'sqlite_%'")
    const expected=ddl.match(/^CREATE (TABLE|INDEX|TRIGGER) /gm)?.length
    if(definitions.length!==expected || definitions.some(({sql})=>!sql||!ddl.includes(sql+';'))) throw Error('unexpected schema')
    db = d
    return d
  } catch (error) {
    try {
      d.execSync('ROLLBACK')
    } catch {
      /* no active transaction */
    }
    try {
      d.execSync('PRAGMA query_only=ON')
      if(versionOf(d)===2) snapshot={...snapshot,favorites:readFavorites(d)}
    } catch { /* preserve prior snapshot when the DB is unreadable */ }
    try {
      d.closeSync()
    } catch {
      /* already closed */
    }
    throw error
  }
}
type SessionRow = {
  hidden: string | null
  queue_ids: string
  current_index: number
  position_ms: number
  mode: number
}
export type PreferenceKey =
  | 'session'
  | 'read'
  | 'readerPrefs'
  | 'appTheme'
  | 'localTracks'
  | 'localNotes'
  | 'noteDraft'

export function value(key: PreferenceKey) {
  if (key === 'session') {
    const row = db?.getFirstSync<SessionRow>(
      "SELECT *, (SELECT value FROM preferences WHERE key='miniHidden') AS hidden FROM player_snapshot WHERE singleton=1 AND revision='sample-v1'",
    )
    if (!row) return
    const ids: unknown = JSON.parse(row.queue_ids)
    if (!Array.isArray(ids) || !ids.every(validId)) return
    return JSON.stringify({
      ids,
      index: row.current_index,
      position: row.position_ms / 1000,
      mode: row.mode,
      ...(row.hidden === 'true' ? { dismissed: true } : {}),
    })
  }
  return db?.getFirstSync<{ value: string }>(
    'SELECT value FROM preferences WHERE key=?',
    key,
  )?.value
}
/**
 * 播放队列与迷你条可见性必须同时提交，避免中断后恢复到两个不同的会话。
 * @param key 仅允许白名单内的本机偏好、播放会话、导入曲目与随笔数据键。
 * @param data 经过序列化的合法 JSON 本机状态。
 * @throws 输入损坏、数据库不可写或事务提交失败时抛出。
 */
export function persist(key: PreferenceKey, data: string) {
  const d = db
  if (!d) throw Error('DATABASE_UNAVAILABLE')
  if (key === 'session') {
    const state: unknown = JSON.parse(data)
    if (!state || typeof state !== 'object' || !('ids' in state) ||
        !('index' in state) || !('position' in state) || !('mode' in state))
      throw Error('session')
    const { ids, index, position, mode } = state
    const hidden = 'dismissed' in state ? state.dismissed : false
    if (!Array.isArray(ids) || !ids.every(validId) || new Set(ids).size !== ids.length ||
        typeof hidden !== 'boolean' || typeof position !== 'number' || position < 0 ||
        !Number.isSafeInteger(Math.round(position * 1000)) ||
        typeof mode !== 'number' || ![0, 1, 2].includes(mode) ||
        typeof index !== 'number' || !Number.isInteger(index) ||
        index < 0 || index >= Math.max(1, ids.length)) throw Error('session')
    d.withTransactionSync(() => {
      const now = Date.now()
      if (ids.length) {
        d.runSync("INSERT OR REPLACE INTO player_snapshot VALUES(1,?,?,?,?, 'sample-v1',?)",
          JSON.stringify(ids), index, Math.round(position * 1000), mode, now)
      } else d.runSync('DELETE FROM player_snapshot')
      if (ids.length && hidden)
        d.runSync("INSERT OR REPLACE INTO preferences VALUES('miniHidden','true',?)", now)
      else d.runSync("DELETE FROM preferences WHERE key='miniHidden'")
    })
    return
  }
  db?.runSync(
    'INSERT OR REPLACE INTO preferences VALUES (?,?,?)',
    key,
    data,
    Date.now(),
  )
}
function readFavorites(d:SQLiteDatabase){
 return d.getAllSync<Entry>("SELECT kind,substr(id,8) AS id,added_at AS addedAt FROM favorites WHERE id GLOB 'sample:*' ORDER BY added_at DESC,rowid DESC").filter(e=>validId(e.id)&&['photos','articles','tracks'].includes(e.kind))
}
export function restore() {
  try {
    const d = load()
    const read: unknown = JSON.parse(value('read') ?? '[]')
    if (!Array.isArray(read) || !read.every((id) => typeof id === 'string'))
      throw Error('invalid read history')
    snapshot = {
      favorites: readFavorites(d),
      history: d
        .getAllSync<{
          term: string
        }>(
          'SELECT display AS term FROM search_history ORDER BY last_used DESC,normalized_term',
        )
        .map((x) => x.term),
      read,
      failed: false,
    }
  } catch {
    db = undefined
    snapshot = { ...snapshot, failed: true }
  }
  notify()
}
restore()
function subscribe(fn: () => void) {
  listeners.add(fn)
  return () => {
    listeners.delete(fn)
  }
}
export function useLibrary() {
  return useSyncExternalStore(subscribe, () => snapshot)
}
export function markRead(id: string) {
  if (snapshot.read.includes(id) || !db) return
  const read = [id, ...snapshot.read]
  try {
    persist('read', JSON.stringify(read))
    snapshot = { ...snapshot, read }
    notify()
  } catch {
    snapshot = { ...snapshot, failed: true }
    notify()
  }
}
export function updateHistory(raw?: string) {
  if (!db) return false
  if (raw !== undefined && (!term(raw) || raw.includes('\0'))) return false
  const history = raw === undefined ? [] : nextHistory(snapshot.history, raw)
  const d = db
  try {
    d.withTransactionSync(() => {
      if (raw === undefined) d.runSync('DELETE FROM search_history')
      else {
        const t = term(raw)
        d.runSync(
          `INSERT INTO search_history VALUES(?,?,max(?,coalesce((SELECT max(last_used)+1 FROM search_history),0)))
        ON CONFLICT(normalized_term) DO UPDATE SET display=excluded.display,last_used=excluded.last_used`,
          t.toLowerCase(),
          t,
          Date.now(),
        )
      }
    })
  } catch {
    return false
  }
  snapshot = { ...snapshot, history }
  notify()
  return true
}
export function favorite(entry: Entry, add: boolean) {
  const { kind, id } = entry
  if (!db || !validId(id)) return false
  const key = 'sample:' + id
  const addedAt = entry.addedAt ?? Math.max(Date.now(),(snapshot.favorites[0]?.addedAt??0)+1)
  try {
    if (add) {
      if (snapshot.favorites.some((e) => e.kind === kind && e.id === id))
        return true
      db.runSync(
        `INSERT INTO favorites(kind,id,snapshot_json,added_at,status)
        VALUES(?,?,'{}',?,'pending')`,
        kind,
        key,
        addedAt,
      )
    } else db.runSync('DELETE FROM favorites WHERE kind=? AND id=?', kind, key)
  } catch {
    return false
  }
  const rest = snapshot.favorites.filter((e) => e.kind !== kind || e.id !== id)
  snapshot = { ...snapshot, favorites: add ? [{kind,id,addedAt}, ...rest].sort((a,b)=>(b.addedAt??0)-(a.addedAt??0)) : rest }
  notify()
  return true
}
