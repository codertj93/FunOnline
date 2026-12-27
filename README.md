<div align="center">

<img src="assets/icon.png" width="88" height="88" alt="随身画报应用图标" />

# 随身画报 · FunOnline

**每期画报串联一张照片、一篇文章与一首配乐——横滑换期，边听边读。**

`v0.1.0` · `iOS / Android` · `Expo SDK 58` · `React Native 0.88.2` · `TypeScript Strict`

[下载体验](#下载体验) · [应用预览](#应用预览) · [功能与设计](#功能与设计) · [开放数据与合规声明](#开放数据与合规声明) · [快速开始](#快速开始) · [开发脚本](#开发脚本) · [技术与结构](#技术与结构) · [测试与验收](#测试与验收) · [项目文档](#项目文档)

</div>

> [!NOTE]
> 本项目用于个人学习和非商业体验，无需登录。联网可加载公开内容，离线可浏览缓存或内置的 4 期样本。收藏、随笔、足迹与播放进度保存在本机。

## 下载体验

| Android 预览版 | 版本与安装 |
| :---: | :--- |
| <img src="docs/screenshots/android-download-qr.png" width="150" height="150" alt="Android 预览版蒲公英下载二维码" /> | [蒲公英下载](https://www.pgyer.com/suishenhuabao) · **v0.1.0 Build 5** · 45.4 MB · 2026-12-27<br />`app.funonline.preview` · `arm64-v8a` · 独立运行，无需 Metro。iOS 请使用本地开发构建。 |

当前分发 APK：`FunOnline-preview-20261227-1656-86fd8f6.apk` · `versionCode 5` · 47,598,766 字节 · SHA-256 `2295c8d728ed406f91719fd2982f0f003d3c44d14c90e26902360640007854ef`。

上表记录已分发的 Build 5，详见[本轮全范围优化与验证](docs/qa/19-全范围优化与验证.md)与[既有验收记录](docs/qa/18-足迹与阅读验收.md)。本轮包含 Android 全版本系统导航栏透明适配、页面明暗图标切换、调整字号保留页面、独立审查 minor/nit 修复与全面阅读/播放/缓存优化，已通过双端本地复测并分发至蒲公英。

## 应用预览

iPhone 17e · iOS 26.5 模拟器 · 2026-12-26

| 画报 | 壁纸预览 | 阅读列表 |
| :---: | :---: | :---: |
| <img src="docs/screenshots/current/cover.jpg" width="220" alt="画报封面与本期配乐" /> | <img src="docs/screenshots/current/preview.jpg" width="220" alt="壁纸全屏预览" /> | <img src="docs/screenshots/current/reading.jpg" width="220" alt="阅读频道与文章标题" /> |
| **文章摘要** | **最近浏览** | **最近收听** |
| <img src="docs/screenshots/current/article.jpg" width="220" alt="少数派摘要与独立的原文入口" /> | <img src="docs/screenshots/current/browsing.jpg" width="220" alt="重启后的文章和壁纸足迹" /> | <img src="docs/screenshots/current/listening.jpg" width="220" alt="重启后的收听记录与暂停状态" /> |

<details>
<summary>乐库、播放器与队列</summary>

| 乐库推荐 | 黑胶播放器 | 播放队列 |
| :---: | :---: | :---: |
| <img src="docs/screenshots/current/music.jpg" width="220" alt="推荐与曲目列表" /> | <img src="docs/screenshots/current/player.jpg" width="220" alt="黑胶播放器暂停状态" /> | <img src="docs/screenshots/current/queue.jpg" width="220" alt="半屏播放队列" /> |

</details>

### iPhone Duo · iOS 27.3 模拟器

同一壁纸库在两种展开状态下的布局，采集于 2026-12-26。实体折叠屏尚未验证。

| 半展开 · 左侧画报和底栏，右侧双列壁纸 | 全展开 · 侧栏导航和三列壁纸 |
| :---: | :---: |
| <img src="docs/screenshots/duo-book.jpg" width="380" alt="半展开时左侧画报与右侧壁纸库分屏" /> | <img src="docs/screenshots/duo-open.jpg" width="380" alt="全展开时侧栏导航与多列壁纸库" /> |

## 功能与设计

| 入口 | 核心体验 |
| :--- | :--- |
| **画报与壁纸库** | 晨、午、晚、夜四个时段编排画报，横滑换期，下拉刷新。壁纸库支持分类、排序、搜索和连续缩放预览。仅允许保存的作品提供存图，下载时可取消，交给相册后等待系统回执。预览构建禁存未核验的远端原图。 |
| **阅读与随笔** | 精选、摄影、随笔与我的随笔四个频道。聚合三路中文 RSS 和一言短笺。文章保留署名、分段与原文入口，纸色可跟随应用或手选素白、暖纸、夜读。个人随笔支持相册和拍照选封面，独立新稿可保留，放弃前需确认。 |
| **乐库** | 推荐、全部曲目、本地音乐与最近播放共享一个播放器。支持公开流播、文件与目录导入、内嵌封面解析、三种播放模式和队列内撤销。 |
| **我的** | 收藏按壁纸、文章、音乐分类，移除后可在标题栏撤销。打开壁纸预览或文章才记浏览，音频实际播放才记收听。两栏分别保留最近 30 条，重复访问置顶，重启后恢复。 |
| **设置** | 切换外观、内容偏好与阅读字号，刷新在线内容，管理图片缓存和检查 Android 更新。在「阅读与记录」中可清空最近记录，保留收藏与当前播放。 |

### 产品与隐私边界

- **跨栏连续、永不抢播**：换期、切分页、返回或打开队列均不会打断或替换正在播放的曲目；音频中断时画报与阅读页均可手动重试；冷启仅恢复暂停态快照，不自动外放。
- **最小权限原则**：壁纸存图在 iOS 仅申请写入权限（`addOnly`）、Android API 29+ 通过 MediaStore 直写；随笔拍照选封面仅在点按拍照时按需申请相机权限；**零录音权限、零全局相册读取权限、零第三方统计埋点**。
- **可靠性与数据边界（A–E）**：个人随笔正文与清稿同事务保存，保存或清稿失败不误报并保留编辑页；SQLite 版本升级保留原库、坏读位单键隔离；内容缓存按域、偏好与时间复用并拒收过期结果；存图取消/超时后相册写入为 0 且临时文件清理，播放代次隔离与保存串行/超时兜底避免串音和并发写入。

---

## 开放数据与合规声明

> [!IMPORTANT]
> **非商业学习声明**：本项目仅面向个人学习、跨端工程实践与非商业展示，不用于任何商业盈利、广告变现、内容二次分发或上架商业应用商店。如任何版权方或内容提供方对本项目的公开接口调用或摘要展示存在异议，欢迎通过 [GitHub Issues](https://github.com/codertj93/FunOnline/issues) 告知，将在核实后第一时间移除对应数据源。

### 实时公开数据源与许可边界

所有在线数据均通过公开、免密钥（Zero-Key）的标准 HTTPS 接口按需直连读取，**仓库与客户端不含任何第三方私有 API Key、抓取破解逻辑或绕过付费墙行为**：

| 内容域 | 数据来源 | 协议与展示方式 | 版权与合规边界 |
| :--- | :--- | :--- | :--- |
| **每日壁纸** | [Bing 每日一图（zh-CN）](https://www.bing.com/) | 公开每日壁纸 JSON 接口 | 保留原图标题与摄影师/图库版权署名（`© ...`），仅供个人学习欣赏，不得用于商业再分发。 |
| **精选摄影** | [Lorem Picsum](https://picsum.photos/)（精选 Unsplash 摄影） | 公开列表与裁剪图片 HTTPS 接口 | 显式展示摄影师署名与 Unsplash 开放摄影许可说明，并保留原图来源链接。 |
| **中文阅读** | [理想生活实验室](https://www.toodaylab.com/) · [爱范儿](https://www.ifanr.com/) · [少数派](https://sspai.com/) | 站点官方公开 RSS Feed（XML） | 仅清洗并展示公开 Feed 内的标题、作者、配图与摘要，**绝不声明为原创**；每篇均标注来源与「原文版权归原作者所有」，并通过精确域名白名单提供「阅读参考原文」跳转原站。 |
| **每日短笺** | [一言 Hitokoto](https://hitokoto.cn/) | 公开公益语录 HTTPS 接口 | 仅聚合诗词、文学与哲学短句并完整保留出处与作者署名。 |
| **在线音乐** | [Audius 开放音乐网络](https://audius.co/) | 官方公开开放 API（无密钥直连流播） | 仅实时流式播放创作者允许公开流播（`is_streamable=true`）的曲目，保留音乐人署名；**不提供在线音频下载或盗链转存**，队列按稳定 ID 保存，足迹只附带公开展示信息，不保存流播地址。 |
| **离线内置音源** | Free Music Archive（HoliznaCC0） | 随包内置 8 首 CC0 音乐 + 4 段试听样音 | 遵循 CC0 1.0 协议，详见[音源与许可](docs/qa/14-流行音乐与来源.md)；The Weeknd 专区仅提供 Apple Music 外部跳转，不进入本地播放队列。 |

### 数据使用与本地存储约束

1. **严格 HTTPS 与域名白名单**：外链跳转经 [rules.ts](src/data/rules.ts) 精确主机白名单校验，RSS 解析由 [rss.ts](src/data/rss.ts) 强制剥离 `<script>` / `<style>` / `<iframe>` 并规范化 HTTPS 配图，拦截非 `https:`、`javascript:` 及携带凭据的链接；远端存图另由 [sourceRights.ts](src/data/sourceRights.ts) 校验来源许可与主机，再经 [save.ts](src/platform/save.ts) 校验 Content-Type 白名单、文件头魔数与体积。
2. **分域刷新与离线浏览**。图片、文章和音乐按域更新，失败时保留原成功时间。启动、回前台或更改偏好时按需查询公开服务，Audius 检索会携带所选曲风。未命中缓存时可浏览内置样本。
3. **本机数据**。收藏、足迹、草稿、随笔、导入音乐与播放进度保存在本机。清理图片缓存仅清除图片加载器的临时磁盘缓存，保留用户原件、内容快照和播放会话。反馈表单仅作本机演示。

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
| `6` | 执行提交前 8 项全量质量校验 | [提交前全量校验.command](scripts/dev/提交前全量校验.command) |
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

- **停止 Metro**：日常开发使用选项 `7` 或在 Metro 终端按 `Ctrl+C`；选项 `8` 会中断本机其他工程的 Metro。两个脚本均通过监听端口、进程启动命令、工作目录与 `/status` 响应核验，可识别非 `8081` 端口上的 Metro。如端口仍被占用，可运行 `lsof -nP -iTCP:8081 -sTCP:LISTEN` 排查。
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
| **视觉与动效** | 浅/深双色品牌启动页与画报帷幕（`expo-splash-screen`）· 全局浅色/夜间/跟随系统三态主题 · 统一远端图像原语（`RemoteImage`：加载中仅扫光骨架、加载失败才展示静默兜底图 `Placeholder.tsx`）与同步安全区容器（`SafeScreen`）· 原生多页水平分页（`TabPager`）+ UI 线程连续进度标题联动 · iOS 26 原生 Liquid Glass 折射（`expo-glass-effect` + `expo-blur`，自动守卫「降低透明度」）· Android 全版本透明导航栏与状态/导航图标明暗统一判定（`FunWindow` 原生窗口探针 + `withAndroidSystemBars` 启动主题 + `navigationSurface.ts`）· Android 根节点 Portal 浮层（`PanelOverlay.tsx`，iOS 保留原生 Modal）· Reanimated 4 · Gesture Handler 3 |
| **媒体引擎** | 根级单实例 `expo-audio` 会话引擎 + `generation` 代次防串音保护 · 在线 HTTPS 流媒体与本地导入音频统一播放 · 零全局权限本机音频批量导入（`expo-document-picker` + SAF 目录导入）· 纯 TS 二进制 MP3/M4A/FLAC 内嵌封面与标签解析 · 系统相册/相机随笔封面选择（`expo-image-picker`）· `expo-image` · `expo-media-library` |
| **状态与数据** | 全站统一 HTTPS 网络层（`http.ts`：协议校验、超时控制、瞬断重试与结构化 `HttpError`）+ 类型安全偏好存储（`storage.ts`）· 零依赖 RSS/Atom 解析器（`rss.ts`）+ 免费开放活数据采集层（`liveSources.ts` / `live.ts`）· Zustand · TanStack Query · `expo-sqlite`（STRICT Schema、事务升级、缓存、远端收藏快照和本机足迹）· OpenAPI 3.1 契约校验 |
| **分发与隔离** | `development` / `preview` / `production` 三变体包名与 URL Scheme 隔离 · `fingerprint` 运行时版本策略 · 未授权前阻断生产构建 |

### 目录职责

| 目录 | 职责说明 |
| :--- | :--- |
| [src/app](src/app) | 根布局、四栏主导航（`(tabs)`）、全屏图片预览（`photo/[id]`）、播放器（`player`）与队列（`queue`）路由 |
| [src/features](src/features) | 画报封面、壁纸库、阅读与个人随笔（含键盘避让编辑器与自适应伴读栏）、乐库（按 `index` / `Playlist` / `Pop` / `MiniPlayer` / `PlayerScreen` / `Queue` 分层拆解）、我的（按 `index` / `FavoriteCarousel` / `Favorites` / `Settings` / `Storage` / `hooks` 分层拆解）及意见反馈模块 |
| [src/ui](src/ui) | 全局日夜主题（`theme.ts`）、统一远端图像（`RemoteImage.tsx`）与加载失败兜底插画（`Placeholder.tsx`）、原生多页分页（`TabPager.tsx`）、四域专属扫光骨架屏（`Skeleton.tsx`）、标准化控件（`Controls.tsx`）、品牌启动帷幕（`LaunchScreen.tsx`）、中文文案资源、Liquid Glass 封装、页面系统栏明暗判定（`navigationSurface.ts`）、根节点浮层 Portal（`PanelOverlay.tsx`）与黑胶唱机动效 |
| [src/data](src/data) | 统一 HTTPS 请求底层（`http.ts`）、类型安全 JSON 偏好存储（`storage.ts`）、零依赖 RSS/Atom 清洗（`rss.ts`）、零密钥活数据采集与四时段策展（`liveSources.ts` / `live.ts`）、来源许可与撤回矩阵（`sourceRights.ts`）、本地样板目录、本地导入音乐与个人随笔持久化、SQLite 存储与领域纯规则 |
| [src/platform](src/platform) | 全局根级 `expo-audio` 播放会话引擎、本机音频文件导入器、随笔图片选择器、Android 应用内更新检查、远端/本地相册最小权限写入适配器与进程内诊断计数 |
| [modules](modules) · [plugins](plugins) | `FunWindow` 原生窗口探针模块（含 Android 导航栏图标明暗同步）、Android 工具链、包体精简与启动/主题系统栏 CNG 配置插件（`withAndroidToolchain` / `withAndroidPackaging` / `withAndroidSystemBars`） |
| [tests](tests) | 统一 HTTP 层与重试、活数据解析/降级/偏好与骨架屏状态机、业务规则、SQLite 迁移、音频故障与会话状态、路由导航及仓库完整性自动化单测 |

---

## 测试与验收

### 提交前全量门禁

每次提交和推送前，先确认最新预览 APK 已分发到蒲公英。全量检查覆盖 TypeScript 严格检查、ESLint、191 项 Node 自动化测试、OpenAPI 契约、SQLite Schema、Expo 依赖一致性、`expo-doctor`、README 链接、敏感文件审计和分发核验：

```sh
npm run verify:m0
bash scripts/dev/提交前全量校验.command
npm run verify:archive
```

### 蒲公英分发与提交检查

[发布脚本](scripts/publish_pgyer.py) 默认只读。取得分发授权并验证候选包后，使用 `python3 scripts/publish_pgyer.py --publish "本次更新说明"` 上传。脚本仅更新原 Android 预览渠道，阻止相同或更低构建号重复发布。若上传后查询超时，先复核后台，避免重复上传。

分发机使用本地 Git 配置 `funonline.pgyerAppId` 指定应用标识。API Key 从当前用户的 macOS 登录钥匙串读取，仅供分发脚本使用。禁止把密钥写入代码、配置文件、命令参数或更新说明。

[分发核验](scripts/verify_distribution.py) 比对源码、预览 APK 的 SHA-256、本地分发回执、公开页当前版本标识和 README 下载信息。构建和分发回执均保留在被忽略的 `dist/apk/`。仅文档改动可复用已核验的包。分发机通过 `git config --local core.hooksPath .githooks` 启用提交前检查。钩子不读取密钥、不上传文件，无法核实时停止提交。

### 双端冒烟与冷启测量

- **Android 冒烟与冷启测量**（使用 `adb devices` 中的实际模拟器序列号）：
  ```sh
  python3 scripts/android_smoke.py emulator-5554
  ```
  冷启测量请使用 [android_startup.py](scripts/android_startup.py)（运行前请阅读[启动与首屏测试说明](docs/qa/12-启动与首屏.md)）。
- **验收记录**：[本轮全范围优化与验证](docs/qa/19-全范围优化与验证.md) · [足迹、阅读与双端验收](docs/qa/18-足迹与阅读验收.md) · [历史走查记录](docs/qa/17-十二轮走查.md) · [第五版原生验收](docs/qa/16-第五版交互验收.md)。

---

## 项目文档

| 分类 | 文档入口 |
| :--- | :--- |
| **产品与设计** | [产品需求](docs/02-产品需求.md) · [交互与视觉](docs/03-交互与视觉.md) · [设计稿 PDF](docs/design/FunOnline.pdf) |
| **架构与协作** | [架构与数据](docs/04-架构与数据.md) · [项目协作约定](AGENTS.md) · [开发与验收计划](docs/05-开发与验收计划.md) |
| **验收与合规** | [适配矩阵](docs/qa/09-适配验收矩阵.csv) · [内测回归](docs/qa/11-内测回归.md) · [浏览与播放](docs/qa/13-浏览与播放体验.md) · [音源与许可](docs/qa/14-流行音乐与来源.md) · [提交前验收](docs/qa/15-提交前验收.md) |

运行 `npm run design` 可生成旧版 40 页 PDF 离线对照稿（输出 `dist/FunOnline.html`）。如需反馈问题，欢迎提交 [GitHub Issues](https://github.com/codertj93/FunOnline/issues)。

<!-- 维护者专用：[设置Git署名.command](scripts/dev/设置Git署名.command) 会修改本仓库提交署名。 -->
