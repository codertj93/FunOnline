# 02 · SQLite v2 | P1、P2、W2、M2、S1 · 双端 T02、06–10、12

**生产只在独立空库执行 [02-schema.sql](02-schema.sql)。[02-v1-v2.sql](02-v1-v2.sql) 只给内部样本库升级演练。** 两者独立执行，绝不能串行。旧包导入另见 03。当前内部样本将 v1 源库复制至 funonline-sample-v2.db 再升级，禁止对运行中样本库原地试跑。

## 打开与故障恢复

1. 冻结写入，关闭其他连接，识别环境与文件名。先以 mode=ro、query_only 打开，检查 integrity_check、user_version、表列顺序/类型/主键/默认值、索引与触发器，对照 v1 三条 CREATE 或 v2 基准库的 sqlite_schema 与 table_xinfo。禁止仅看版本。测试 SQLite ≥3.38、STRICT、JSON、窗口函数、可用空间与事务回滚。校验 v1 read 是字符串数组、session 是原结构且不含地址，非法值停止升级。
2. SQLite 在线备份到本机私有目录，验证副本完整性和行数，禁止只拷贝 WAL 主文件。保护备份、排除云同步，验证后按保留策略删除。专用串行连接，事务外设置 foreign_keys=ON、busy_timeout=3000、synchronous=FULL。执行单份脚本，禁止框架再包 BEGIN。任意语句失败立刻停止，若仍在事务中执行 ROLLBACK，禁止继续到 COMMIT。断电后交由 SQLite 恢复并重新判版。
3. 重开验证 integrity_check=ok、foreign_key_check 空、版本、六表及索引和计数、排序、离线读。确认后才开放写入并通知订阅。未知版本、非空 v0、异常结构、满盘、损坏、锁超时均保留原件。只读打开可验证字段，跳过坏行，不能安全读时显示恢复提示，浏览用内存，禁收藏写入、迁移和清库。恢复仅在关闭连接后由用户确认切换到校验通过的副本，保留故障库。旧客户端不支持 v2，禁止直接 OTA 降级读写。
4. v1 收藏 rowid 大者新，历史 rowid 小者新。缺真实时间只合成排序值，不展示日期。sample: 前缀严禁联网，旧 read 和 session 仅隔离保存，v2 播放初始为空。开发工具若另行恢复，先校验 ids、index、mode，旧 position 秒乘 1000 取整并夹到真实时长，只能暂停。禁止按标题或 URL 猜测线上 ID。

## 写入不变量

|数据|约束与失败处理|
|---|---|
|收藏|同键串行，重复添加 INSERT OR IGNORE，按 added_at DESC,id。提交成功再更新 UI，移除后 5 秒按原时间撤销，撤销前重查撤稿标记。snapshot_json 只准获准离线展示的 title、sourceName、缩略图缓存键及 region，音乐仅 ID。禁止原图、原文、音频和签名地址。|
|离线|网络状态独立。离线、超时、404、unknown、5xx 不改为 removed。地区与 valid_until 可信且许可仍有效才读快照，否则仅本机占位可删除。明确撤稿 410/removed 或地区禁止时同事务置 removed/restricted、清空快照和期限，取消在途请求，回收缓存。忽略旧代次响应。|
|历史|拒绝 NUL、空白、超过 40 码点，ECMAScript trim 后保留显示值。默认 SQLite lower 仅折叠 ASCII。原 JS toLowerCase 会折叠更多字符，若预检发现结果不同，必须在同一专用连接注册与 JS 一致的 lower 函数并验证 É/é 等价，或停止升级。双端正式写入统一绑定 trim().toLowerCase()，禁止混用。清空同事务提交并废弃旧查询。|
|播放器|单行，按歌单 revision 保存稳定 ID 数组、索引、毫秒和模式（0 列表循环、1 单曲、2 随机），禁止地址或播放意图。空队列删行，写前校验数组元素，恢复见 03。|
|偏好与导入|统计缺失、损坏或未明确授权均 false，撤回先停收集并清待发；主题/频道键含版本。导入日志仅摘要、版本、状态、计数与时间，成功和隔离与业务行同提交。|

### 最近十条

绑定正规化键、显示值、UTC 毫秒。相同毫秒也递增，更新不增加行数，新增由 keep_ten 同事务裁剪。

```sql
BEGIN IMMEDIATE;
INSERT INTO search_history(normalized_term,display,last_used)
VALUES(:normalized,:display,max(:now,coalesce((SELECT max(last_used)+1 FROM search_history),0)))
ON CONFLICT(normalized_term) DO UPDATE SET display=excluded.display,last_used=excluded.last_used;
COMMIT;
```

### 缓存预算

定义 200 MB = 200000000 字节，覆盖受管图片及在写预留。路径为缓存根下随机文件名，拒绝符号链接。受管图关闭 expo-image 重复磁盘缓存，内存另测。不得缓存音频。单写者按下列顺序选受害项。

```sql
SELECT cache_key,path,size_bytes FROM cache_index
WHERE state='ready' AND in_use=0
ORDER BY (expires_at<=:now) DESC,last_access,cache_key;
```

- BEGIN IMMEDIATE 内条件更新 ready 且未过期为 in_use+1 并刷新 last_access，命中一行才交付。finally 释放一次。清缓存同样跳过占用，全部占用则跳过新缓存。
- 淘汰先条件标 deleting 并提交，文件删除成功或确认不存在才删索引，失败仍占预算。逐个复查，直至能容纳申请。写入前插 writing 预留上限，落盘后原子改名、改 ready 和实占。触发器拒绝超额，失败回滚并清残片。
- 冷启确认无其他活跃进程或后台读者再清陈旧引用，核对 writing、deleting、缺文件、孤儿与大小。无法证明空闲就跳过。用户清理不动相册、收藏、历史、偏好或归档。
