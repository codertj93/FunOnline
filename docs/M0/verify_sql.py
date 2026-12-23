"""Run with python3 verify_sql.py. Uses only synthetic in-memory databases."""
import sqlite3
from pathlib import Path

root = Path(__file__).parent
fresh, upgrade = [(root / f).read_text() for f in ('02-schema.sql', '02-v1-v2.sql')]
v1 = """CREATE TABLE favorites(kind TEXT,id TEXT,PRIMARY KEY(kind,id));
CREATE TABLE search_history(term TEXT);
CREATE TABLE preferences(key TEXT PRIMARY KEY,value TEXT);
PRAGMA user_version=1;
INSERT INTO favorites VALUES('photos','lake'),('articles','a');
INSERT INTO preferences VALUES('read','["a"]');
INSERT INTO search_history VALUES(' A '),('a'),('海');"""


def db(script):
    conn = sqlite3.connect(':memory:', isolation_level=None)
    conn.executescript(script)
    return conn


def blocked(conn, sql):
    before = list(conn.iterdump()), conn.execute('pragma user_version').fetchone()
    try:
        conn.executescript(sql)
    except sqlite3.Error:
        conn.rollback()
    else:
        raise AssertionError("unexpected success")
    assert before == (list(conn.iterdump()), conn.execute('pragma user_version').fetchone())


def structure(conn):
    assert conn.execute('pragma user_version').fetchone() == (2,)
    assert conn.execute('pragma integrity_check').fetchall() == [('ok',)]
    return conn.execute("select name,sql from sqlite_schema order by name").fetchall()


a, b = db(fresh), db(v1)
b.executescript(upgrade)
assert structure(a) == structure(b)
assert b.execute('select id,status from favorites order by added_at desc').fetchall() == [
    ('sample:a','pending'), ('sample:lake','pending')]
assert b.execute('select display from search_history order by last_used desc').fetchall() == [('A',), ('海',)]
assert b.execute("select value from preferences where key='analytics'").fetchone() == ('false',)
blocked(b, upgrade)
blocked(b, fresh)
blocked(db(v1+'pragma user_version=3;'), upgrade)
blocked(db(v1+'alter table favorites add column x;'), upgrade)
blocked(db(v1), upgrade.replace('DROP TABLE old_p;', 'SELECT * FROM missing_table;'))
blocked(db(v1+"insert into favorites values('bad','x');"), upgrade)
blocked(db(v1+'pragma user_version=0;'), fresh)
for i in range(14):
    a.execute('insert into search_history values(?,?,?)', (str(i),str(i),i))
assert a.execute('select count(*),min(last_used) from search_history').fetchone() == (10,4)
a.executescript("""insert into cache_index values('a','a',1,3,1,1,'ready'),
('b','b',1,4,1,0,'ready'),('c','c',199999998,1,8,0,'ready');""")
assert a.execute("""select cache_key from cache_index where state='ready' and in_use=0
order by (expires_at<=5) desc,last_access,cache_key""").fetchall() == [('b',),('c',)]
blocked(a,"insert into cache_index values('d','d',1,0,0,0,'writing');")
blocked(a,"update cache_index set size_bytes=2 where cache_key='a';")
blocked(a,"update cache_index set state='deleting' where cache_key='a';")
blocked(a,"insert into player_snapshot values(1,'[]',0,0,0,'r',1);")
blocked(a,"insert into favorites values('photos','a','{\"title\":\"x\"}',1,'removed',null);")
blocked(db(v1+"insert into search_history values(char(0));"), upgrade)
custom = db(v1+"insert into search_history values('É'),('é');")
custom.create_function('lower', 1, str.lower)
custom.executescript(upgrade)
assert custom.execute("select display from search_history where normalized_term='é'").fetchall() == [('É',)]
print('SQLite', sqlite3.sqlite_version, 'PASS')
