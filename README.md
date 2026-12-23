# 随身画报 · FunOnline

浏览壁纸、阅读资讯、试听音乐。无需登录，收藏、搜索历史与播放进度保存在本机。

**0.1.0 · iOS / Android · 本地样本内测**　[验收矩阵](docs/qa/09-适配验收矩阵.csv) · [实测记录](docs/qa/10-双端适配实施记录.md) · [报告问题](https://github.com/codertj93/FunOnline/issues)

## iPhone Duo

| 半折 · 画报与导航 | 展开 · 三列浏览 |
| --- | --- |
| ![半折时左侧为画报和播放控制，右侧为推荐内容](docs/screenshots/duo-book.jpg) | ![展开后左侧竖栏、三列壁纸和底部迷你播放器](docs/screenshots/duo-open.jpg) |

iPhone Duo 模拟器 · iOS 27.3。半折时把导航和播放器放在左侧，右侧独立滚动。展开后按可用宽度重排，切换姿态时保留当前作品。真机与 Android 折叠屏仍待验收。

## 四个栏目

| 壁纸 | 资讯 | 乐库 | 我的 |
| --- | --- | --- | --- |
| ![壁纸推荐](docs/screenshots/wallpapers.jpg) | ![资讯频道](docs/screenshots/news.jpg) | ![歌单](docs/screenshots/music.jpg) | ![本机收藏](docs/screenshots/library.jpg) |
| 搜索、[预览](docs/screenshots/preview.jpg)、按许可保存 | 频道、摘要、已读 | 试听、[播放队列](docs/screenshots/player.jpg) | 分组收藏与标题搜索、存储、隐私 |

收藏搜索仅在当前分组内匹配标题，不记搜索历史。存储管理可查看本次启动的匿名异常计数。统计默认关闭。反馈只生成本机演示回执。线上内容、后台播放和生产发布尚未开放。

## 本地运行

Node 24.14.0 · npm 11.18.0。iOS 使用 Xcode 和 CocoaPods，Duo 分区需 27.1+ SDK。Android 使用 JDK、Platform 37、Build Tools 36.0.0 和 [指定 NDK](plugins/withAndroidToolchain.js)。

**macOS**　打开 [开发控制台](scripts/dev/启动开发控制台.command)，或分别启动 [Metro](scripts/dev/启动Metro服务.command)、[iOS](scripts/dev/启动iOS模拟器.command)、[Android](scripts/dev/启动Android模拟器.command)。

**命令行**　在根目录执行 `npm ci`，再运行 `npx expo start --dev-client --port 8081`。保持 Metro 运行，在另一终端选择目标平台。

| 平台 | 开发客户端 |
| --- | --- |
| iOS | `npm run ios -- --no-bundler` |
| Android | 启动一台模拟器，执行 `adb reverse tcp:8081 tcp:8081`，再运行 `npm run android -- --no-bundler` |

使用脚本新启动 Android 模拟器时默认请求 4 核，禁用快照读写。设置 `FUNONLINE_AVD_CORES=2` 可降低占用。已打开的设备保持原配置。运行 [冷启动测量](scripts/android_startup.py) 前请阅读[测试口径与实测记录](docs/qa/12-启动与首屏.md)，该脚本会反复停止并重新打开指定模拟器上的内测应用。

## 工程与验证

[本轮双端模拟器截图与验收边界](docs/qa/11-内测回归.md) · [持续集成](.github/workflows/quality.yml)

Android 手机模拟器打开开发包任一底栏首页后，使用 `adb devices` 确认序列号，执行 `python3 scripts/android_smoke.py emulator-5554`。脚本按无障碍标签检查四栏、存储诊断与返回路径，不采集页面正文。


React Native · Expo SDK 58 / CNG · TypeScript strict · Expo Router · TanStack Query · Zustand · SQLite。原生改动维护在 [modules](modules) 与 [plugins](plugins)，变更后重建开发客户端。

- [提交前检查](scripts/dev/提交前全量校验.command) 覆盖类型、Lint、契约、测试、依赖及仓库审计。Swift 归档演练另运行 `npm run verify:archive`。界面变更还需双端启动和改动页实测。
- [产品](docs/02-产品需求.md) · [设计](docs/03-交互与视觉.md) · [架构](docs/04-架构与数据.md) · [验收](docs/05-开发与验收计划.md) · [协作约定](AGENTS.md)
- [EAS @jett93/funonline](https://expo.dev/accounts/jett93/projects/funonline) · 开发与预览包隔离，运行时采用 fingerprint，OTA 关闭。
<!-- EAS projectId: 0584c89e-ec73-4011-b710-db4ac107f604 -->
<!-- 维护者本地工具：[设置Git署名.command](scripts/dev/设置Git署名.command)。仅限 Jett 自用，贡献者请保留自己的署名。 -->
