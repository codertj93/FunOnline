-- 专用连接，遇错立即停止并 ROLLBACK。仅离线样本库。先执行 02-SQLite.md 预检。
BEGIN IMMEDIATE;
CREATE TEMP TABLE gate(ok INTEGER NOT NULL CHECK(ok=1));
INSERT OR ROLLBACK INTO gate SELECT
 (SELECT user_version FROM pragma_user_version)=1 AND
 (SELECT count(*) FROM sqlite_schema WHERE name NOT LIKE 'sqlite_%')=3 AND
 (SELECT count(*) FROM sqlite_schema WHERE type='table' AND name IN ('favorites','preferences','search_history'))=3 AND
 (SELECT group_concat(name||':'||type||':'||pk) FROM pragma_table_info('favorites'))='kind:TEXT:1,id:TEXT:2' AND
 (SELECT group_concat(name||':'||type||':'||pk) FROM pragma_table_info('preferences'))='key:TEXT:1,value:TEXT:0' AND
 (SELECT group_concat(name||':'||type||':'||pk) FROM pragma_table_info('search_history'))='term:TEXT:0' AND
 (SELECT group_concat(quick_check) FROM pragma_quick_check)='ok';
INSERT OR ROLLBACK INTO gate SELECT
 NOT EXISTS(SELECT 1 FROM favorites WHERE kind IS NULL OR id IS NULL OR instr(id,char(0))>0 OR length(id) NOT BETWEEN 1 AND 96 OR id GLOB '*[^a-zA-Z0-9_-]*') AND
 NOT EXISTS(SELECT 1 FROM preferences WHERE key IS NULL OR key NOT IN ('session','read') OR value IS NULL OR NOT json_valid(value)) AND
 NOT EXISTS(SELECT 1 FROM search_history WHERE term IS NULL OR instr(term,char(0))>0 OR typeof(term)!='text');
ALTER TABLE favorites RENAME TO old_f;
ALTER TABLE preferences RENAME TO old_p;
ALTER TABLE search_history RENAME TO old_h;
CREATE TABLE favorites(
 kind TEXT NOT NULL CHECK(kind IN ('photos','articles','tracks')),
 id TEXT NOT NULL CHECK(length(id) BETWEEN 1 AND 160),
 snapshot_json TEXT NOT NULL CHECK(length(CAST(snapshot_json AS BLOB))<=4096 AND json_valid(snapshot_json) AND json_type(snapshot_json)='object'),
 added_at INTEGER NOT NULL CHECK(added_at>=0),
 status TEXT NOT NULL CHECK(status IN ('pending','available','restricted','removed')),
 valid_until INTEGER CHECK(valid_until>=0),
 CHECK(status!='available' OR valid_until IS NOT NULL),
 CHECK(status NOT IN ('removed','restricted') OR snapshot_json='{}'),
 PRIMARY KEY(kind,id)
) STRICT;
CREATE INDEX fav_order ON favorites(kind,added_at DESC,id);
CREATE TABLE search_history(
 normalized_term TEXT PRIMARY KEY CHECK(length(normalized_term) BETWEEN 1 AND 120),
 display TEXT NOT NULL CHECK(length(display) BETWEEN 1 AND 40),
 last_used INTEGER NOT NULL CHECK(last_used>=0)
) STRICT;
CREATE INDEX recent ON search_history(last_used DESC,normalized_term);
CREATE TRIGGER keep_ten AFTER INSERT ON search_history BEGIN
 DELETE FROM search_history WHERE normalized_term IN
 (SELECT normalized_term FROM search_history ORDER BY last_used DESC,normalized_term LIMIT -1 OFFSET 10);
END;
CREATE TABLE player_snapshot(
 singleton INTEGER PRIMARY KEY CHECK(singleton=1),
 queue_ids TEXT NOT NULL CHECK(json_valid(queue_ids) AND json_type(queue_ids)='array' AND json_array_length(queue_ids)>0),
 current_index INTEGER NOT NULL CHECK(current_index>=0 AND current_index<json_array_length(queue_ids)),
 position_ms INTEGER NOT NULL CHECK(position_ms>=0),
 mode INTEGER NOT NULL CHECK(mode IN (0,1,2)),
 revision TEXT NOT NULL CHECK(length(revision)>0),
 updated_at INTEGER NOT NULL CHECK(updated_at>=0)
) STRICT;
CREATE TABLE cache_index(
 cache_key TEXT PRIMARY KEY,
 path TEXT NOT NULL UNIQUE CHECK(length(path) BETWEEN 1 AND 128 AND path NOT GLOB '*[^A-Za-z0-9_-]*'),
 size_bytes INTEGER NOT NULL CHECK(size_bytes BETWEEN 0 AND 200000000),
 last_access INTEGER NOT NULL CHECK(last_access>=0),
 expires_at INTEGER NOT NULL CHECK(expires_at>=0),
 in_use INTEGER NOT NULL DEFAULT 0 CHECK(in_use>=0),
 state TEXT NOT NULL CHECK(state IN ('writing','ready','deleting')),
 CHECK(state!='deleting' OR in_use=0)
) STRICT;
CREATE INDEX evict ON cache_index(state,in_use,expires_at,last_access);
CREATE TRIGGER budget_insert BEFORE INSERT ON cache_index
 WHEN NEW.size_bytes+(SELECT coalesce(sum(size_bytes),0) FROM cache_index)>200000000
 BEGIN SELECT raise(ABORT,'CACHE_FULL'); END;
CREATE TRIGGER budget_update BEFORE UPDATE OF size_bytes ON cache_index
 WHEN NEW.size_bytes-OLD.size_bytes+(SELECT coalesce(sum(size_bytes),0) FROM cache_index)>200000000
 BEGIN SELECT raise(ABORT,'CACHE_FULL'); END;
CREATE TABLE migration_log(
 source_digest TEXT NOT NULL,version INTEGER NOT NULL CHECK(version>0),
 status TEXT NOT NULL CHECK(status IN ('done','partial','failed')),
 imported INTEGER NOT NULL CHECK(imported>=0),duplicates INTEGER NOT NULL CHECK(duplicates>=0),
 isolated INTEGER NOT NULL CHECK(isolated>=0),finished_at INTEGER NOT NULL,
 PRIMARY KEY(source_digest,version)
) STRICT;
CREATE TABLE preferences(
 key TEXT PRIMARY KEY,value TEXT NOT NULL CHECK(json_valid(value)),
 updated_at INTEGER NOT NULL,
 CHECK(key!='analytics' OR value IN ('true','false'))
) STRICT;
INSERT INTO preferences VALUES('analytics','false',unixepoch()*1000);
-- 原始时间不可知，按原顺序构造毫秒排序值。
INSERT INTO favorites
 SELECT kind,'sample:'||id,'{}',unixepoch()*1000+1-row_number() OVER(ORDER BY rowid DESC),'pending',NULL FROM old_f;
-- 旧偏好仅留在开发库隔离键，不参与正常恢复。
INSERT INTO preferences SELECT 'sample:'||key,value,unixepoch()*1000 FROM old_p;
WITH cleaned AS (
 SELECT rowid AS seq,trim(term,char(9,10,11,12,13,32,160,5760,8192,8193,8194,8195,8196,8197,8198,8199,8200,8201,8202,8232,8233,8239,8287,12288,65279)) AS t FROM old_h
), ranked AS (
 SELECT seq,t,lower(t) AS k,row_number() OVER(PARTITION BY lower(t) ORDER BY seq) AS rn FROM cleaned
 WHERE length(t) BETWEEN 1 AND 40
)
INSERT INTO search_history
 SELECT k,t,unixepoch()*1000+1-row_number() OVER(ORDER BY seq) FROM ranked WHERE rn=1 ORDER BY seq LIMIT 10;
INSERT OR ROLLBACK INTO gate SELECT (SELECT count(*) FROM favorites)=(SELECT count(*) FROM old_f)
 AND (SELECT count(*) FROM preferences)=(SELECT count(*)+1 FROM old_p)
 AND (SELECT count(*) FROM search_history)<=10;
INSERT INTO migration_log SELECT 'internal:sample-v1',2,'done',count(*),0,0,unixepoch()*1000 FROM favorites;
DROP TABLE old_f;
DROP TABLE old_p;
DROP TABLE old_h;
INSERT OR ROLLBACK INTO gate SELECT (SELECT group_concat(quick_check) FROM pragma_quick_check)='ok';
DROP TABLE gate;
PRAGMA user_version=2;
COMMIT;
