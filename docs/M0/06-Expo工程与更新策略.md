# FunOnline · Expo 工程基线

2026-12-22 · iOS / Android · T12。仅工程配置和验收规范，未创建构建或发布更新。

|字段|唯一目标|
|---|---|
|控制台|[FunOnline](https://expo.dev/accounts/jett93/projects/funonline)|
|owner / slug|jett93 / funonline|
|appFullName|@jett93/funonline|
|appId / extra.eas.projectId|0584c89e-ec73-4011-b710-db4ac107f604|
|更新目标（禁用中）|https://u.expo.dev/0584c89e-ec73-4011-b710-db4ac107f604|

云端 Display Name 为 FunOnline。手机上统一显示「随身画报」。开发与预览通过包标识、URL scheme 和构建渠道区分。项目 UUID 是公开标识。签名、登录凭据和供应商私钥不得进入工作流、客户端、仓库或验收附件。

## MCP 只读核对

每次项目级调用显式传入上表的 appFullName 或 appId 之一。没有枚举账号全部项目的接口。项目查找失败同时排查拼写、当前授权及访问范围，不根据单条错误新建或重绑。文档搜索仅证明文档服务可达。

|项目|本轮观察|判据|
|---|---|---|
|search_documentation|expo-audio 返回官方文档|不证明项目权限|
|build_list / workflow_list|全名和 UUID 分别调用，各返回空数组|两种标识均可读，暂无记录|
|simulator_list|两种标识均为空会话|未启动模拟器|
|workflow_validate|[开发构建模板](eas-development.yml) 按 UUID 验证通过|未运行构建、未使用构建配额|

## 绑定及首包准入

- [x] app.config.ts 的 owner、slug、extra.eas.projectId 及更新 URL 对齐同一目标。执行 node --test tests/eas-config.test.mjs，核对双变体及生产阻断。此项只验证源配置。
- [ ] 联网锁版后执行 eas whoami，必须返回 jett93。若不一致停止，确认本机开发者身份。不把 CLI 登录和 MCP 会话混为一谈。
- [ ] 分别运行 APP_VARIANT=development 和 APP_VARIANT=preview 下的 npx expo config --type public 及 eas project:info。核对全名、UUID、配置插件、应用标识、更新目标。已在动态配置写入 ID，无需再次创建项目，禁止强制覆盖绑定。
- [ ] 先完成依赖锁定、expo-dev-client 安装、doctor、类型检查、lint、单测、打包清单及签名和费用检查。每次只启动获准的平台。首个 Android 验证命令为 eas build --platform android --profile development。iOS 真机使用 ios 平台与 development 配置，模拟器单独验证。
- [ ] 按全名和 UUID 各执行 build_list，筛选 development，核对 build ID、平台、应用标识、提交或来源、状态 FINISHED。若为旧记录或空列表，一律未通过。安装后连接 Metro，验证冷启动、重载、四栏、离线和重启数据。记录原生运行时与包号。
- [ ] 真机复测媒体和相册后才签收双端结果。模拟器构建和工作流校验不计作真机验收。

|平台|构建 ID / 源版本|运行时 / 包号|MCP 记录 / 安装 / 冒烟|结论|
|---|---|---|---|---|
|Android development|—|—|无 / 未执行 / 未执行|未通过|
|iOS development|—|—|无 / 未执行 / 未执行|未通过|

## 更新防护

runtimeVersion 属于 Expo 应用配置，在 app.config.ts 顶层使用 fingerprint 策略。禁止在 eas.json 的 profile 里添加不受支持的 runtimeVersion，禁止单独覆盖 iOS 或 Android 运行时。eas.json 管理构建环境、渠道和 APP_VARIANT。

|profile|环境 / 渠道|原生标识|行为|
|---|---|---|---|
|development|development / development|app.funonline.development|内部开发客户端|
|development-simulator|继承 development|app.funonline.development|仅 iOS 模拟器|
|preview|preview / preview|app.funonline.preview|内部独立预览包|
|production|production / production|未批准|在配置解析阶段阻断|

1. 当前 updates.enabled=false，未安装 expo-updates。禁用期间不自动下载远端资源。启用需另行批准并对齐 SDK 安装 expo-updates，检查原生配置和更新 URL，重建安装包。禁止用 OTA 为旧包补装原生模块。
2. 开发客户端允许切换渠道，channel 字段不能提供强隔离。只在独立包上验证固定渠道。发布前核对目标项目、环境、平台、分支映射、channel、实际 runtimeVersion 和数据库兼容性。禁止假设两个变体的指纹相同。
3. SDK、原生依赖、权限、插件、原生配置或本地模块变化，先重建并核查指纹。模拟原生变更后的更新必须不能被旧壳加载。指纹仅解决原生兼容，不证明 SQLite 或内容授权兼容。当前样本包不得升级到正式内容。
4. 停发时先隔离问题渠道与来源。仅同平台、同运行时、同渠道且数据兼容才允许回退，已迁移数据库优先向前修复。记录失败率、请求号和构建号，不附个人信息。

[CI 模板](ci-project.yml) 与 [EAS 模板](eas-development.yml) 仅保存在文档目录，无自动触发。CI 要求单一 npm 锁文件，缺失时失败。未在仓库安装 CI 或 EAS Workflows。EAS 模板包含两个构建任务，实际运行前核对授权及额度。

依据 [Expo runtimeVersion](https://docs.expo.dev/eas-update/runtime-versions/) 和 [eas.json channel](https://docs.expo.dev/eas/json/#channel)。
