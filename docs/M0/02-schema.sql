-- 只用于空库，要求 SQLite >=3.38 且启用 JSON
BEGIN IMMEDIATE;
CREATE TEMP TABLE gate(ok INTEGER NOT NULL CHECK(ok=1));
INSERT OR ROLLBACK INTO gate SELECT (SELECT user_version FROM pragma_user_version)=0 AND NOT EXISTS(SELECT 1 FROM sqlite_schema WHERE name NOT LIKE 'sqlite_%');
DROP TABLE gate;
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
PRAGMA user_version=2;
COMMIT;
