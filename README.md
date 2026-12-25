<div align="center">

<img src="assets/icon.png" width="80" height="80" alt="随身画报应用图标" />

# 随身画报 · FunOnline

每期画报串联一张照片、一篇文章和一首配乐。横滑换期，边听边读。

**v0.1.0** · iOS / Android · Expo SDK 58 · React Native 0.88.2

[下载体验](#下载体验) · [应用预览](#应用预览) · [快速开始](#快速开始) · [开发脚本](#开发脚本) · [工程结构](#工程结构) · [测试与验收](#测试与验收) · [项目文档](#项目文档)

</div>

> 当前为本地样本内测版，无需登录。反馈仅生成本机回执，线上内容服务、后台播放和远程更新尚未开放。

## 下载体验

| Android 预览版扫码下载 | 安装说明 |
| :---: | --- |
| <img src="docs/screenshots/android-download-qr.png" width="160" height="160" alt="随身画报 Android 预览版蒲公英下载二维码" /> | **应用名称**：随身画报（`app.funonline.preview`）<br />**当前版本**：v0.1.0 · Build 2（Android 独立离线预览版 · 无需 Metro · 134 MB · 2026-12-25 更新）<br />**在线下载**：[https://www.pgyer.com/suishenhuabao](https://www.pgyer.com/suishenhuabao)<br />**安装提示**：手机浏览器扫码或点击链接下载 APK，首次安装需允许「安装未知来源应用」；iOS 暂需通过本地 Xcode 模拟器或真机编译运行。 |

## 应用预览

| 画报封面 | 全屏预览 | 阅读与伴听 |
| :---: | :---: | :---: |
| <img src="docs/screenshots/wallpapers.jpg" width="220" alt="画报选期与本期配乐" /> | <img src="docs/screenshots/preview.jpg" width="220" alt="居中页码与全屏图片" /> | <img src="docs/screenshots/news.jpg" width="220" alt="文章正文与伴听控制条" /> |
| **乐库推荐** | **黑胶播放器** | **我的收藏** |
| <img src="docs/screenshots/music.jpg" width="220" alt="本期配乐和原声曲目" /> | <img src="docs/screenshots/player.jpg" width="220" alt="黑胶唱机与右上角队列入口" /> | <img src="docs/screenshots/library.jpg" width="220" alt="本机收藏与最近浏览" /> |

<sub>播放器与播放队列截图来自 iPhone 17，其余主界面来自 iPhone 14，均为 iOS 26.5 模拟器。</sub>

### 体验路径

| 入口 | 可以做什么 |
| --- | --- |
| 画报 | 横滑换期，点封面预览照片，点文章标题进入阅读。壁纸库支持按题材筛选、排序与搜索。 |
| 照片预览 | 横滑或点胶片切图，双击或捏合缩放。恢复原始倍率后下拉退出，回到来源页。 |
| 阅读 | 切换精选、摄影、随笔或筛选频道。正文可调字号、切换纸色、打开伴听队列。撤回文章自动从列表和翻篇顺序中排除。 |
| 乐库 | 推荐、全部曲目和最近播放共用播放器。点右上角打开[播放队列](docs/screenshots/queue.jpg)，点左下角切换播放模式。列表循环时可安排下一首，5 秒内可撤销。跨列表重选当前曲目保留进度。 |
| 我的 | 搜索全部或分类收藏，查看最近浏览和收听。进入设置可调整阅读字号、管理存储和查看隐私说明。 |

**本机数据**　收藏、搜索历史、已读标记、阅读偏好与播放快照保存在本机。重新打开应用后，播放保持暂停。最近浏览和最近收听仅在当前进程内保留，清空最近记录不会删除收藏。搜索历史可在壁纸搜索页单独清空。

**播放范围**　换期或切栏不会自动切歌。列表循环支持安排下一首。音频中断时，画报和阅读页都能手动重试。「乐库 → 全部曲目」包含 8 首随包提供的 HoliznaCC0 曲目，详见[音源与许可](docs/qa/14-流行音乐与来源.md)。The Weeknd 专区仅提供 Apple Music 外链，播放权限取决于地区和订阅状态。

<details>
<summary>查看夜读和伴听队列 · iPhone 14 模拟器，iOS 27.3</summary>

| 夜读正文 | 在原页面打开队列 |
| :---: | :---: |
| <img src="docs/screenshots/night-reading.jpg" width="240" alt="夜读模式下的文章与伴听栏" /> | <img src="docs/screenshots/queue-reading.jpg" width="240" alt="夜读模式下的半屏播放队列" /> |

</details>

<details>
<summary>查看历史折叠屏布局示例</summary>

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

`npm run android` 会先检查开发包标识和唤起链接。打过预览包后首次启动时会重新生成 Android 原生工程，后续启动复用开发配置。原生改动请保存在配置插件中。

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
| 9 | 快速打包 Android 独立预览 APK（输出至 `dist/apk/`） | [打包Android安装包.command](scripts/dev/打包Android安装包.command) |

### 快速打包 Android 安装包（APK）

双击 [打包Android安装包.command](scripts/dev/打包Android安装包.command) 或在终端执行以下命令，按 `preview` 变体编译独立离线 Release APK（`app.funonline.preview`，无需 Metro 即可直接安装运行），产物会自动归档至被 Git 忽略的 `dist/apk/` 目录并自动清理旧包（本地最多仅保留最新 1 份 APK），同时在 Finder 中定位，便于自行手动上传分发：

```sh
# 快速增量打包（已匹配 preview 原生目录时跳过 prebuild）
npm run android:apk

# 干净重建 android/ 原生目录后全量打包（变更原生依赖或图标时使用）
npm run android:apk:clean
```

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
| [src/app](src/app) | 文件路由、四栏导航、全屏图片预览与底部播放队列 |
| [src/features](src/features) | 壁纸、资讯、乐库、收藏和反馈等业务模块 |
| [src/ui](src/ui) | 通用组件、中文文案、液态玻璃、手势与 Reanimated 动画 |
| [src/data](src/data) | 本地样本、OpenAPI 契约、TanStack Query 缓存与 SQLite 迁移 |
| [src/platform](src/platform) | expo-audio 播放控制、Zustand 状态管理、相册写入和本机诊断 |
| [modules](modules) · [plugins](plugins) | FunWindow 原生窗口信息与 Android 工具链配置 |
| [tests](tests) | 业务规则、数据迁移、媒体状态与仓库完整性测试 |

## 测试与验收

[十六轮走查记录](docs/qa/17-十二轮走查.md) 按场景列出复现步骤、修复结果和未验证项。[第五版原生验收](docs/qa/16-第五版交互验收.md) 保留首轮截图和 Android 模拟器帧耗时。

**复现异常状态**　从「我的 → 设置 → 体验不同状态」选择稿件撤回、音频中断、请求限流等场景，返回对应栏目观察。测试结束选择「正常浏览」，或点提示中的「恢复正常浏览」。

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

运行 `npm run design` 生成旧版 PDF 对照稿，在浏览器中打开 `dist/FunOnline.html`。项目问题可通过 [GitHub Issues](https://github.com/codertj93/FunOnline/issues) 反馈。

<!-- 维护者专用：[设置Git署名.command](scripts/dev/设置Git署名.command) 会修改本仓库提交署名。 -->
