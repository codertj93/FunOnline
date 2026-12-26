<div align="center">

<img src="assets/icon.png" width="88" height="88" alt="随身画报应用图标" />

# 随身画报 · FunOnline

**每期画报串联一张照片、一篇文章与一首配乐——横滑换期，边听边读。**

`v0.1.0` · `iOS / Android` · `Expo SDK 58` · `React Native 0.88.2` · `TypeScript Strict`

[下载体验](#下载体验) · [应用预览](#应用预览) · [功能与设计](#功能与设计) · [快速开始](#快速开始) · [开发脚本](#开发脚本) · [技术与结构](#技术与结构) · [测试与验收](#测试与验收) · [项目文档](#项目文档)

</div>

> [!NOTE]
> 当前为**本地样本内测版**，开箱即用、无需登录。所有收藏、阅读偏好与播放快照均保存在本机，意见反馈仅生成本地回执；线上内容服务、后台播放与远程 OTA 更新暂未开放。

---

## 下载体验

| Android 预览版扫码下载 | 分发与安装信息 |
| :---: | :--- |
| <img src="docs/screenshots/android-download-qr.png" width="164" height="164" alt="随身画报 Android 预览版蒲公英下载二维码" /> | **应用名称**：随身画报（`app.funonline.preview`）<br />**当前版本**：`v0.1.0` · Build 3（Android 独立离线预览版 · `arm64-v8a` · 无需 Metro）<br />**包体 / 更新**：45.1 MB · 2026-12-26<br />**在线下载**：[https://www.pgyer.com/suishenhuabao](https://www.pgyer.com/suishenhuabao)<br />**安装提示**：手机浏览器扫码或点击链接即可下载安装，首次安装需授权「允许安装未知来源应用」。iOS 端暂需通过本地 Xcode 模拟器或真机编译运行。 |

---

## 应用预览

| 画报封面 | 全屏预览 | 阅读与伴听 |
| :---: | :---: | :---: |
| <img src="docs/screenshots/wallpapers.jpg" width="220" alt="画报选期与本期配乐" /> | <img src="docs/screenshots/preview.jpg" width="220" alt="居中页码与全屏图片" /> | <img src="docs/screenshots/news.jpg" width="220" alt="文章正文与伴听控制条" /> |
| **乐库推荐** | **黑胶播放器** | **我的收藏** |
| <img src="docs/screenshots/music.jpg" width="220" alt="本期配乐和原声曲目" /> | <img src="docs/screenshots/player.jpg" width="220" alt="黑胶唱机与右上角队列入口" /> | <img src="docs/screenshots/library.jpg" width="220" alt="本机收藏与最近浏览" /> |

<p align="center"><sub>截图采自 iOS 26.5 模拟器（黑胶播放器与播放队列为 iPhone 17，其余主界面为 iPhone 14）。</sub></p>

<details>
<summary>查看夜读模式与半屏播放队列截图（iOS 26.5 / 27.3 模拟器）</summary>

| 播放器队列 | 夜读正文 | 伴听页呼出队列 |
| :---: | :---: | :---: |
| <img src="docs/screenshots/queue.jpg" width="220" alt="黑胶播放器中的半屏播放队列" /> | <img src="docs/screenshots/night-reading.jpg" width="220" alt="夜读模式下的文章与伴听栏" /> | <img src="docs/screenshots/queue-reading.jpg" width="220" alt="夜读模式下的半屏播放队列" /> |

</details>

<details>
<summary>查看历史折叠屏布局示例（早期 iPhone Duo 模拟器记录）</summary>

| 半折分屏 | 展开侧栏 |
| :---: | :---: |
| <img src="docs/screenshots/duo-book.jpg" width="380" alt="左侧画报与播控，右侧内容独立滚动" /> | <img src="docs/screenshots/duo-open.jpg" width="380" alt="竖向导航与多列内容" /> |

以上为早期 iPhone Duo 模拟器布局记录，实体折叠屏仍待真机验证，详见[双端适配记录](docs/qa/10-双端适配实施记录.md)。

</details>

---

## 功能与设计

### 四大核心入口

| 入口 | 核心体验 |
| :--- | :--- |
| **画报** | 横滑切换往期封面，点图进入全屏沉浸预览，点标题直达对应文章；壁纸库支持按题材筛选、排序与本地历史搜索。 |
| **照片预览** | 横滑或点底部胶片切图，支持双击与捏合缩放；恢复原始倍率后下拉退出并精准回到来源页。 |
| **阅读** | 支持精选、摄影、随笔与**我的随笔**四分段及频道筛选；支持新建、编辑、删除个人随笔/日记、从**本机相册或拍照**设置随笔配图封面并自动缓存防丢草稿（纯本机 SQLite 持久化）；正文可调字号、切换纸色/夜读、底部伴听及呼出队列，撤稿内容自动从列表与翻篇顺序排除。 |
| **乐库** | 推荐、全部曲目、**本地音乐**与最近播放共享全局唯一黑胶播放器；支持通过系统文件选择器（多选）与 Android 文件夹批量导入本机音频（MP3/M4A/WAV/FLAC 等），**自动解析内嵌封面图与标题/歌手标签**并支持编辑重命名；支持列表循环/单曲/随机三模式、列表循环下「下一首优先播放」（5 秒内可撤销）及跨列表切队列保进度。 |
| **我的** | 按壁纸、文章、音乐分组管理与检索本机收藏（固定顶栏与分段栏，横向丝滑切换零抖动），查看进程内最近浏览与最近收听；设置页支持**浅色 / 夜间 / 跟随系统**三态外观主题、Android 应用内检查更新、阅读偏好、图片缓存清理、异常演练与隐私说明。 |

### 产品与隐私边界

- **跨栏连续、永不抢播**：换期、切换栏目、返回或打开队列均不会打断或替换正在播放的曲目；音频中断时画报与阅读页均可手动重试；冷启仅恢复暂停态快照。
- **最小权限与本机数据**：壁纸存图在 iOS 仅申请写入权限（`addOnly`）、Android API 29+ 通过 MediaStore 直写，**零录音权限、零相册读取权限**；收藏、搜索历史、已读标记与播放进度均存储在本地 SQLite。
- **曲目许可清晰**：随包 8 首流行音乐来自 CC0 音源，详见[音源与许可](docs/qa/14-流行音乐与来源.md)；The Weeknd 专区仅提供 Apple Music 外部跳转，不进入本地播放队列。

---

## 快速开始

### 环境要求

| 平台 | 验证环境 |
| :--- | :--- |
| **通用** | Node.js 24.14.0 · npm 11.18.0 |
| **iOS** | macOS · Xcode · CocoaPods · iOS Simulator |
| **Android** | Android Studio · JDK（本机验证 20.0.1）· SDK Platform 37 · Build Tools 36.0.0 · NDK 28.2.13676358 |

### 方式一：macOS 一键开发控制台（推荐）

在 Finder 打开 [scripts/dev](scripts/dev)，双击 [启动开发控制台.command](scripts/dev/启动开发控制台.command)：
- 输入 `2` 编译并启动 **iOS 模拟器**
- 输入 `3` 自动冷启 AVD、配置端口转发并启动 **Android 模拟器**（首次运行请先在 Android Studio 创建模拟器）

### 方式二：终端命令行

1. 安装依赖并启动 Metro（保持该终端运行）：

```sh
npm ci
npx expo start --dev-client --port 8081
```

2. 另开终端，按目标平台启动开发包：

```sh
# iOS 模拟器
npm run ios -- --no-bundler

# Android 模拟器（请先确认 adb devices 仅有一台在线设备）
adb reverse tcp:8081 tcp:8081
npm run android -- --no-bundler
```

> `npm run android` 启动前会自动校验开发包标识（`app.funonline.development`）与唤起 Scheme；打包过 `preview` APK 后首次切回开发包会自动重建 Android 原生目录，后续启动直接复用。原生改动请统一维护在 `plugins/` 配置插件中。

---

## 开发脚本

以下编号对应 [启动开发控制台.command](scripts/dev/启动开发控制台.command) 菜单项，亦可直接在 Finder 中双击对应脚本执行：

| 编号 | 功能 | 脚本入口 |
| :---: | :--- | :--- |
| `1` | 清理缓存并启动本工程 Metro（默认端口 `8081`） | [启动Metro服务.command](scripts/dev/启动Metro服务.command) |
| `2` | 编译并启动 iOS 开发包 | [启动iOS模拟器.command](scripts/dev/启动iOS模拟器.command) |
| `3` | 启动 Android 模拟器、配置端口转发并编译开发包 | [启动Android模拟器.command](scripts/dev/启动Android模拟器.command) |
| `4` | 仅唤起已安装的双端开发包（需先运行本工程 Metro） | 仅控制台 |
| `5` | 清理 CMake 缓存并执行 `expo prebuild --clean` | 仅控制台 |
| `6` | 执行提交前 7 项全量质量校验 | [提交前全量校验.command](scripts/dev/提交前全量校验.command) |
| `7` | 仅停止 **FunOnline** 的 Metro 服务 | [停止Metro服务.command](scripts/dev/停止Metro服务.command) |
| `8` | 停止 **当前用户所有工程** 的 Metro 服务 | [停止全部Metro服务.command](scripts/dev/停止全部Metro服务.command) |
| `9` | 打包 Android 独立预览 Release APK（输出至 `dist/apk/`） | [打包Android安装包.command](scripts/dev/打包Android安装包.command) |

### 打包 Android 独立安装包（APK）

按 `preview` 变体编译离线可分发的 Release APK（`app.funonline.preview`，无需 Metro），默认仅打 `arm64-v8a` 单架构并启用原生库压缩与 R8 资源裁剪（包体约 45 MB，较四架构未压缩包缩减约 66%），产物自动归档至被 Git 忽略的 `dist/apk/`，并**自动清理旧包（本地最多仅保留最新 1 份 APK）**：

```sh
# 快速增量打包（已匹配 preview 原生目录时跳过 prebuild）
npm run android:apk

# 干净重建 android/ 原生目录后全量打包（变更原生依赖或图标时使用）
npm run android:apk:clean
```

<details>
<summary>Metro 停止隔离与 Android 模拟器性能配置</summary>

- **停止 Metro**：日常开发使用选项 `7` 或在 Metro 终端按 `Ctrl+C`；选项 `8` 会中断本机其他工程的 Metro。两个脚本均支持自定义端口，并严格核验启动命令、监听进程与 `/status` 响应。如端口仍被占用，可运行 `lsof -nP -iTCP:8081 -sTCP:LISTEN` 排查。
- **Android 模拟器核数**：冷启默认分配 4 核 CPU 并关闭快照读写；如需降低宿主机占用，可指定核数启动：
  ```sh
  FUNONLINE_AVD_CORES=2 bash scripts/dev/启动Android模拟器.command
  ```

</details>

---

## 技术与结构

### 技术栈速览

| 维度 | 选型与工程实践 |
| :--- | :--- |
| **应用框架** | Expo SDK 58（CNG 连续原生生成）· React Native 0.88.2（New Architecture / Fabric）· Expo Router 文件路由 · TypeScript Strict |
| **视觉与动效** | 浅/深双色品牌启动页与无跳变画报帷幕（`expo-splash-screen`）· 全局浅色/夜间/跟随系统三态主题 · iOS 26 原生 Liquid Glass 折射（`expo-glass-effect` + `expo-blur`，自动守卫「降低透明度」）· Reanimated 4 · Gesture Handler 3 · 标准化通用控件库 |
| **媒体引擎** | 根级单实例 `expo-audio` 会话引擎 + `generation` 代次防串音保护 · 零全局权限本机音频批量导入（`expo-document-picker` + SAF 目录导入）· 纯 TS 二进制 MP3/M4A/FLAC 内嵌封面与标签解析 · 系统相册/相机随笔封面选择（`expo-image-picker`）· `expo-image` · `expo-media-library` |
| **状态与数据** | Zustand（播放会话投影）· TanStack Query（内容目录缓存）· `expo-sqlite`（STRICT Schema、事务升级与故障降级）· OpenAPI 3.1 契约校验 |
| **分发与隔离** | `development` / `preview` / `production` 三变体包名与 URL Scheme 隔离 · `fingerprint` 运行时版本策略 · 未授权前阻断生产构建 |

### 目录职责

| 目录 | 职责说明 |
| :--- | :--- |
| [src/app](src/app) | 根布局、四栏主导航（`(tabs)`）、全屏图片预览（`photo/[id]`）、播放器（`player`）与队列（`queue`）路由 |
| [src/features](src/features) | 画报封面、壁纸库、阅读与伴听、乐库与队列、我的收藏、意见反馈与异常演练模块 |
| [src/ui](src/ui) | 全局日夜主题（`theme.ts`）、标准化控件（`Controls.tsx`）、品牌启动帷幕（`LaunchScreen.tsx`）、中文文案资源、Liquid Glass 封装、黑胶唱机动效与零抖动横向分段手势 |
| [src/data](src/data) | 本地样板目录、本地导入音乐与个人随笔/草稿持久化、选期映射、OpenAPI 契约适配、SQLite 存储与领域纯规则 |
| [src/platform](src/platform) | 全局根级 `expo-audio` 播放会话引擎、本机音频文件导入器、Android 应用内更新检查、相册最小权限写入适配器与进程内诊断计数 |
| [modules](modules) · [plugins](plugins) | `FunWindow` 原生窗口探针模块、Android 工具链与包体精简 CNG 配置插件 |
| [tests](tests) | 业务规则、SQLite 迁移、音频故障与会话状态、路由导航及仓库完整性自动化单测 |

---

## 测试与验收

### 提交前全量门禁

合并或提交代码前执行全量检查，覆盖 TypeScript 严格检查、ESLint、107 项自动化单测、OpenAPI 契约、SQLite Schema、Expo 依赖一致性、`expo-doctor`、README 相对链接与敏感文件审计：

```sh
bash scripts/dev/提交前全量校验.command
npm run verify:archive
```

### 双端冒烟与异常演练

- **界面异常演练**：进入「我的 → 设置 → 体验不同状态」，可一键注入稿件撤回、音频中断、离线断网、请求限流等状态，验证结束后点「恢复正常浏览」即可复原。
- **Android 冒烟与冷启测量**（使用 `adb devices` 中的实际模拟器序列号）：
  ```sh
  python3 scripts/android_smoke.py emulator-5554
  ```
  冷启测量请使用 [android_startup.py](scripts/android_startup.py)（运行前请阅读[启动与首屏测试说明](docs/qa/12-启动与首屏.md)）。
- **验收记录**：[十六轮走查记录](docs/qa/17-十二轮走查.md) · [第五版原生验收](docs/qa/16-第五版交互验收.md)。

---

## 项目文档

| 分类 | 文档入口 |
| :--- | :--- |
| **产品与设计** | [产品需求](docs/02-产品需求.md) · [交互与视觉](docs/03-交互与视觉.md) · [设计稿 PDF](docs/design/FunOnline.pdf) |
| **架构与协作** | [架构与数据](docs/04-架构与数据.md) · [项目协作约定](AGENTS.md) · [开发与验收计划](docs/05-开发与验收计划.md) |
| **验收与合规** | [适配矩阵](docs/qa/09-适配验收矩阵.csv) · [内测回归](docs/qa/11-内测回归.md) · [浏览与播放](docs/qa/13-浏览与播放体验.md) · [音源与许可](docs/qa/14-流行音乐与来源.md) · [提交前验收](docs/qa/15-提交前验收.md) |

运行 `npm run design` 可生成旧版 40 页 PDF 离线对照稿（输出 `dist/FunOnline.html`）。如需反馈问题，欢迎提交 [GitHub Issues](https://github.com/codertj93/FunOnline/issues)。

<!-- 维护者专用：[设置Git署名.command](scripts/dev/设置Git署名.command) 会修改本仓库提交署名。 -->
