<div align="center">

<img src="assets/icon.png" width="80" height="80" alt="随身画报应用图标" />

# 随身画报 · FunOnline

浏览壁纸、阅读资讯，听歌时也能切换页面。收藏和进度保存在本机。

**v0.1.0** · iOS / Android · Expo SDK 58 · React Native 0.88.2

[应用预览](#应用预览) · [快速开始](#快速开始) · [开发脚本](#开发脚本) · [工程结构](#工程结构) · [测试与验收](#测试与验收) · [项目文档](#项目文档)

</div>

> 当前为本地样本内测版，无需登录。反馈仅生成本机回执，线上内容服务、后台播放和远程更新尚未开放。

## 应用预览

| 壁纸推荐 | 全屏预览 | 资讯频道 |
| :---: | :---: | :---: |
| <img src="docs/screenshots/wallpapers.jpg" width="220" alt="每日一图及壁纸网格" /> | <img src="docs/screenshots/preview.jpg" width="220" alt="居中页码与全屏图片" /> | <img src="docs/screenshots/news.jpg" width="220" alt="资讯频道和文章摘要" /> |
| **流行音乐** | **黑胶播放器** | **我的收藏** |
| <img src="docs/screenshots/music.jpg" width="220" alt="乐库流行分区" /> | <img src="docs/screenshots/player.jpg" width="220" alt="播放中的黑胶唱片与唱臂" /> | <img src="docs/screenshots/library.jpg" width="220" alt="本机收藏与存储管理" /> |

<sub>截图来自 iPhone 14 模拟器 · iOS 26.5 · 390 × 844 点</sub>

- **壁纸**　点按缩略图展开，横滑翻页，双击或捏合缩放。恢复原始倍率后下拉，仅当前图片随手势缩小退出。
- **资讯**　按频道浏览摘要，通过手势或页尾按钮切换相邻文章，自动记录已读状态。
- **乐库**　播放时黑胶旋转、唱臂落下，暂停时唱臂归位。可切换播放模式、调整队列或通过迷你播放条继续控制音乐。
- **我的**　按分组查找收藏，管理本机存储和隐私设置。搜索历史、已读记录和播放进度保存在本机 SQLite 数据库。

「乐库 → 流行」包含 8 首可离线播放的 HoliznaCC0 曲目，详见[音源与许可](docs/qa/14-流行音乐与来源.md)。The Weeknd 专区仅提供 Apple Music 外链，播放权限取决于地区和订阅状态。

<details>
<summary>查看折叠屏布局示例</summary>

| 半折分屏 | 展开侧栏 |
| :---: | :---: |
| <img src="docs/screenshots/duo-book.jpg" width="390" alt="左侧画报与播控，右侧内容独立滚动" /> | <img src="docs/screenshots/duo-open.jpg" width="390" alt="竖向导航与多列内容" /> |

以上为早期 iPhone Duo 模拟器布局记录。实体折叠屏仍待验证，详见[双端适配记录](docs/qa/10-双端适配实施记录.md)。

</details>

## 快速开始

使用 Expo 开发客户端运行。首次启动或原生依赖变更后，需要重新编译对应平台的开发包。

| 环境 | 配置 |
| --- | --- |
| 通用 | Node.js 24.14.0、npm 11.18.0 |
| iOS | macOS、Xcode、CocoaPods、iOS 模拟器 |
| Android | Android Studio、JDK（本机验证版本 20.0.1）、SDK Platform 37、Build Tools 36.0.0、NDK 28.2.13676358 |

**macOS 快捷启动**　在 Finder 中打开 [scripts/dev](scripts/dev)，双击 [启动开发控制台.command](scripts/dev/启动开发控制台.command)，选择 `2` 启动 iOS 或 `3` 启动 Android。首次运行 Android 前，请在 Android Studio 中创建模拟器。

### 从终端启动

在项目根目录安装依赖并启动 Metro，保持该终端运行。

```sh
npm ci
npx expo start --dev-client --port 8081
```

另开终端，进入项目根目录，按目标平台选择一组命令。

**iOS 模拟器**

```sh
npm run ios -- --no-bundler
```

**Android 模拟器**　先启动模拟器，确认 `adb devices` 仅列出一台在线设备。

```sh
adb reverse tcp:8081 tcp:8081
npm run android -- --no-bundler
```

## 开发脚本

以下编号对应 macOS 开发控制台。也可在 Finder 中直接双击对应脚本。

| 选项 | 操作 | 脚本 |
| :---: | --- | --- |
| 1 | 清理缓存并启动 Metro，默认端口 `8081` | [启动Metro服务.command](scripts/dev/启动Metro服务.command) |
| 2 | 编译并启动 iOS 开发包 | [启动iOS模拟器.command](scripts/dev/启动iOS模拟器.command) |
| 3 | 启动模拟器、配置端口转发并编译 Android 开发包 | [启动Android模拟器.command](scripts/dev/启动Android模拟器.command) |
| 4 | 打开已安装的双端开发包，需先启动本工程的 Metro | 仅控制台 |
| 5 | 删除并重新生成原生目录，执行前请备份原生改动 | 仅控制台 |
| 6 | 运行提交前检查 | [提交前全量校验.command](scripts/dev/提交前全量校验.command) |
| 7 | 停止 **FunOnline** 的 Metro | [停止Metro服务.command](scripts/dev/停止Metro服务.command) |
| 8 | 停止 **当前用户所有工程** 的 Metro | [停止全部Metro服务.command](scripts/dev/停止全部Metro服务.command) |

### 停止 Metro 与排查端口占用

日常开发选 **7**，也可在启动 Metro 的终端按 `Ctrl+C`。选项 **8** 会同时中断其他工程的开发连接。两个脚本均支持自定义端口，仅停止能核实启动命令、监听进程和 `/status` 响应的本机服务。

若端口仍被占用，先查看监听进程，再回到对应终端处理。

```sh
lsof -nP -iTCP:8081 -sTCP:LISTEN
```

<details>
<summary>Android 模拟器性能设置</summary>

脚本冷启动模拟器时默认分配 4 核 CPU，禁用快照读写。可用以下命令降低占用，已启动的模拟器保持原配置。

```sh
FUNONLINE_AVD_CORES=2 bash scripts/dev/启动Android模拟器.command
```

</details>

## 工程结构

项目使用 TypeScript 严格模式和 Expo Router。Expo CNG 根据配置与插件生成 `ios/` 和 `android/`。开发包与预览包使用独立的应用标识和 URL Scheme，运行时版本采用 `fingerprint` 策略。

| 目录 | 职责 |
| --- | --- |
| [src/app](src/app) | 文件路由、四栏导航、图片预览与播放队列等全屏页面 |
| [src/features](src/features) | 壁纸、资讯、乐库、收藏和反馈等业务模块 |
| [src/ui](src/ui) | 通用组件、中文文案、液态玻璃、手势与 Reanimated 动画 |
| [src/data](src/data) | 本地样本、OpenAPI 契约、TanStack Query 缓存与 SQLite 迁移 |
| [src/platform](src/platform) | expo-audio 播放控制、Zustand 状态管理、相册写入和本机诊断 |
| [modules](modules) · [plugins](plugins) | FunWindow 原生窗口信息与 Android 工具链配置 |
| [tests](tests) | 业务规则、数据迁移、媒体状态与仓库完整性测试 |

## 测试与验收

提交前运行全量检查，覆盖类型、Lint、单测、接口契约、SQLite 升级、Expo 依赖与环境、README 链接及敏感文件。Swift 归档验证需单独运行。

```sh
bash scripts/dev/提交前全量校验.command
npm run verify:archive
```

功能、界面、路由或原生依赖变更后，需重新编译并启动 iOS 和 Android 开发包，检查首屏、改动页面及控制台日志。Android 冒烟测试使用 `adb devices` 中的实际设备序列号。

```sh
python3 scripts/android_smoke.py emulator-5554
```

[冷启动测量脚本](scripts/android_startup.py) 会反复重启开发包，运行前请阅读[启动与首屏测试说明](docs/qa/12-启动与首屏.md)。

## 项目文档

| 主题 | 参考资料 |
| --- | --- |
| 产品与设计 | [产品需求](docs/02-产品需求.md) · [交互与视觉](docs/03-交互与视觉.md) · [设计稿 PDF](docs/design/FunOnline.pdf) |
| 工程协作 | [架构与数据](docs/04-架构与数据.md) · [协作约定](AGENTS.md) · [开发与验收计划](docs/05-开发与验收计划.md) |
| 回归与验收 | [适配矩阵](docs/qa/09-适配验收矩阵.csv) · [内测回归](docs/qa/11-内测回归.md) · [浏览与播放](docs/qa/13-浏览与播放体验.md) · [提交前验收](docs/qa/15-提交前验收.md) |

运行 `npm run design` 生成离线交互稿，在浏览器中打开 `dist/FunOnline.html`。项目问题可通过 [GitHub Issues](https://github.com/codertj93/FunOnline/issues) 反馈。

<!-- 维护者专用：[设置Git署名.command](scripts/dev/设置Git署名.command) 会修改本仓库提交署名。 -->
