# FunOnline · 随身画报

基于 **Expo CNG + React Native + TypeScript (strict)** 构建的简体中文双端（iOS / Android）精品数字画报应用，融合高清壁纸、精选资讯与音乐试听。游客本机优先，无登录、无广告、无付费，默认关闭统计。

> **当前阶段**：全新 Expo 工程第一期本地 Mock 闭环（iOS 27.3 / Android API 34 模拟器编译与实跑通过，详见[开发记录](docs/07-开发记录.md)与[首期走查与验收](docs/08-首期走查与验收.md)）。独立线上网关、正式内容授权与真机硬件专项留待后续阶段，`APP_VARIANT=production` 在配置层保持阻断。

---

## 界面预览

<table>
  <tr>
    <td align="center" width="33%">
      <img src="docs/screenshots/wallpapers.jpg" width="230" alt="壁纸首页 (iOS 26 液态玻璃)" /><br />
      <sub>壁纸首页 · iOS 26 悬浮液态玻璃</sub>
    </td>
    <td align="center" width="33%">
      <img src="docs/screenshots/preview.jpg" width="230" alt="壁纸全屏预览 (Android)" /><br />
      <sub>壁纸全屏预览 · Android</sub>
    </td>
    <td align="center" width="33%">
      <img src="docs/screenshots/news.jpg" width="230" alt="资讯首页 (Android)" /><br />
      <sub>资讯首页 · Android 悬浮底栏</sub>
    </td>
  </tr>
  <tr>
    <td align="center" width="33%">
      <img src="docs/screenshots/music.jpg" width="230" alt="乐库黑胶首页 (Android)" /><br />
      <sub>乐库黑胶 · Android</sub>
    </td>
    <td align="center" width="33%">
      <img src="docs/screenshots/player.jpg" width="230" alt="全屏沉浸播放器 (iOS)" /><br />
      <sub>全屏播放器 · iOS</sub>
    </td>
    <td align="center" width="33%">
      <img src="docs/screenshots/library.jpg" width="230" alt="我的与本地设置 (Android)" /><br />
      <sub>我的与设置 · Android</sub>
    </td>
  </tr>
</table>

---

## 核心功能

- **壁纸**：推荐 / 分类 / 最新三视图切换，关键词搜索与近 10 条历史记录；全屏预览支持 UI 线程双指缩放（1×–4×）、双击放大还原、拖拽与左右翻页（避让左侧 24pt 系统返回手势），支持收藏与最小权限写入相册。
- **资讯**：频道筛选、头图导语卡、详情阅读、已读标记持久化、外链白名单校验与正文左右手势上下篇切换。
- **乐库**：精选歌单与曲目列表、全局唯一深松绿悬浮迷你播放条（带实时进度细线）、沉浸式全屏播放器、播放队列管理、三种循环模式（列表循环 / 单曲循环 / 随机防重复）、进度拖拽及冷启暂停态断点恢复。
- **我的与本地数据**：按壁纸 / 资讯 / 音乐分组的本机收藏（移除后 5 秒内支持全局 Toast 撤销）、本地数据概览与图片缓存清理、清空搜索历史二次确认、带幂等模拟回执的内测意见反馈、默认关闭的隐私说明，以及内测故障场景演练（加载、空态、离线、限流、撤稿、音频中断）。
- **iOS 26 液态玻璃与自定义交互体系**：iOS 26+ 原生 `expo-glass-effect` 悬浮液态玻璃底栏、悬浮深松绿迷你播放条、顶栏玻璃圆钮与表单弹层（旧版 iOS 自动降级 `expo-blur`，Android 与系统「降低透明度」自动切换高对比悬浮胶囊）；内置自研 `EditorialLoader` 加载器、微光骨架屏、弹簧触感按压（`expo-haptics`）、UI 线程滑动胶囊分段器、全局弹性 Toast 与自定义底部确认 Sheet（替代全部 `Alert.alert`）。

---

## 技术架构

### 核心技术栈

| 分层 | 选型与版本 | 说明 |
|---|---|---|
| 框架与工程 | Expo SDK 58 (`~58.1.5`) · CNG (`prebuild`) | 原生工程按配置动态生成，不入库 `ios/` 与 `android/` |
| 运行时 | React Native `0.88.2` · React `19.3.0` · TypeScript `~6.0.3` (`strict`) | Fabric 新架构 + 严格类型检查 |
| 路由导航 | Expo Router `~58.1.2` | 文件路由，四栏独立浏览栈，播放器与队列根级模态托管 |
| 动效与材质 | Reanimated `4.7.1` · Gesture Handler `~3.3.0` · `expo-glass-effect` · `expo-blur` · `expo-haptics` | iOS 26 原生液态玻璃与降级毛玻璃、全屏缩放/翻页、滑动透镜与弹框运行于 UI 线程 |
| 状态与数据 | SQLite (`expo-sqlite`) · TanStack Query `5` · Zustand `5` | 本机 SQLite v2 持久化收藏/历史/断点；Query 管目录，Zustand 管播放会话 |
| 媒体与图形 | `expo-image` · `expo-audio` · `expo-media-library` · `react-native-svg` | 图像缓存、单实例代次保护音频引擎、只写相册权限、46 组原创矢量图标 |

### 目录结构

```text
├── app.config.ts              # 双端 CNG 配置、变体隔离、权限最小化与生产阻断
├── eas.json                   # development / development-simulator / preview / production 配置
├── plugins/
│   └── withAndroidToolchain.js # 注入 Android compileSdk 37 / buildTools 36.0.0 / NDK 28.2
├── assets/                    # 应用图标（方案 D 双生圆）、自适应图标、15 幅样板图与 4 首试听 WAV
├── src/
│   ├── app/                   # Expo Router 文件路由（根布局、四栏 Tabs 布局、模态页）
│   ├── features/              # 业务模块（wallpapers / news / music / library / feedback / Scenarios）
│   ├── ui/                    # 设计 Token、iOS 26 液态玻璃 Glass、动效 Motion、全局 Overlay、图标与文案
│   ├── data/                  # 样板目录、业务纯规则、SQLite v2 持久层、OpenAPI 生成契约类型与场景状态
│   └── platform/              # 音频单实例会话引擎（player.ts）与相册只写封装（save.ts）
├── gateway/                   # 下一阶段独立内容网关参考实现与契约单测入口
├── scripts/
│   ├── dev/                   # macOS 一键双击 .command 启动、模拟器运行与提交前校验脚本
│   └── *.mjs / *.rb           # SQLite Schema、OpenAPI 契约与矢量图标校验脚本
├── tests/                     # Node 原生单测套件（规则、存储、媒体、路由、网关、EAS 配置）
└── docs/                      # 需求、设计、架构、验收计划、M0 准入交付物、开发记录与实机截图
```

---

## 环境要求与快速运行

### 一键快捷启动（macOS `.command` 脚本）

在 Finder 中直接双击 `scripts/dev/` 下的脚本即可进入开发调试（自动定位项目根目录、加载 `.nvmrc` Node、识别 JDK / Android SDK 并映射 8081 端口）：

| 脚本 | 用途 |
|---|---|
| [启动开发控制台.command](scripts/dev/启动开发控制台.command) | 交互式总控菜单（覆盖 Metro、iOS/Android 编译启动、热唤起、干净重建与全量校验） |
| [启动Metro服务.command](scripts/dev/启动Metro服务.command) | 检测 8081 端口冲突并启动 Expo Dev Client Metro 服务（自动清缓存） |
| [启动iOS模拟器.command](scripts/dev/启动iOS模拟器.command) | 自动打开 iOS Simulator 并编译安装开发客户端 |
| [启动Android模拟器.command](scripts/dev/启动Android模拟器.command) | 自动拉起首个 AVD、配置 `adb reverse tcp:8081 tcp:8081` 并编译安装 |
| [提交前全量校验.command](scripts/dev/提交前全量校验.command) | 一键跑完 TypeScript、ESLint、`verify:m0`、Expo 依赖检查、Doctor、README 断链与敏感文件审计 |

---

### 命令行手动步骤

#### 1. 环境准备

- **Node / npm**：`Node 24.14.0`、`npm 11.18.0`（见 `.nvmrc`）
- **iOS（macOS）**：Xcode（已实测 27.3）、CocoaPods（已实测 1.17.0）、iOS Simulator
- **Android**：JDK 20、Android SDK Platform `37`、Build Tools `36.0.0`、NDK `28.2.13676358`、Android Emulator（API 34+）

> Android 编译参数由 [plugins/withAndroidToolchain.js](plugins/withAndroidToolchain.js) 在 `prebuild` 时自动写入（保留 `targetSdk 36` / `minSdk 24`）。Expo SDK 58 的原生 AAR 要求 `compileSdkVersion = 37`，请勿手动降级。

#### 2. 安装依赖

```sh
npm ci
```

#### 3. 启动 Metro 开发服务

在项目根目录单独开启终端启动开发客户端 Metro 服务（默认端口 `8081`）：

```sh
npx expo start --dev-client --clear --port 8081
```

#### 4. 编译并运行到模拟器

**首次运行**或**变更原生依赖 / 插件 / 图标 / 权限**后，必须重新编译安装开发客户端（仅修改 JS/TS 代码时无需重编，Metro 会自动热重载）：

```sh
# iOS 模拟器（会自动执行 prebuild、pod install 并启动模拟器）
npm run ios

# Android 模拟器（先映射 Metro 端口，再编译安装）
adb reverse tcp:8081 tcp:8081
npm run android
```

- 仅重新生成原生目录：`npx expo prebuild --clean`
- 已有最新开发客户端安装在模拟器时，只需保持步骤 3 的 Metro 运行，直接在模拟器打开「随身画报」即可连接调试。
- 遇到 `RNGestureHandlerModule could not be found` 说明模拟器中的旧安装包早于当前原生依赖，执行 `npx expo prebuild --clean` 后重新运行 `npm run ios` / `npm run android` 即可（不会清空本机 SQLite 收藏）。

---

## 质量校验与测试

每次提交前建议按顺序执行以下校验：

```sh
npm run check           # TypeScript strict 全量类型检查
npm run lint            # ESLint 规范检查
npm run verify:m0       # Schema + OpenAPI 契约 + 41 项单元测试 + SQLite 演练 + git diff --check
CI=1 npx expo install --check  # Expo SDK 依赖版本一致性检查
npm run doctor          # Expo 项目全量体检（20 项）
```

---

## 构建变体与工程边界

| `APP_VARIANT` | 原生包名 / Bundle ID | URL Scheme | 说明 |
|---|---|---|---|
| `development`（默认） | `app.funonline.development` | `funonline-development` | 开发客户端，连接本地 Metro 调试 |
| `development-simulator` | `app.funonline.development` | `funonline-development` | EAS 继承配置，仅用于 iOS 模拟器 |
| `preview` | `app.funonline.preview` | `funonline-preview` | 独立内测包，仍使用本地样本 |
| `production` | 未定 | 未定 | `app.config.ts` 主动抛出阻断，待内容授权与线上网关就绪后开放 |

- **Expo 云工程**：[`@jett93/funonline`](https://expo.dev/accounts/jett93/projects/funonline) · Project ID `0584c89e-ec73-4011-b710-db4ac107f604`（`updates.enabled: false`，`runtimeVersion.policy: "fingerprint"`）。
- **权限最小化**：iOS 仅声明相册写入用途（`photosPermission: false`）；Android 显式屏蔽 `RECORD_AUDIO`、`READ_EXTERNAL_STORAGE` 及 `READ_MEDIA_*` 读取权限，不申请与核心功能无关的权限。
- **敏感信息红线**：客户端严禁内置供应商密钥、签名证书或真实反馈数据；`.gitignore` 与 `.easignore` 同步排除原生生成目录、数据库、签名与本地证据文件。

---

## 相关文档

- 协作与验收规范：[AGENTS.md](AGENTS.md)
- 产品需求与验收用例：[02-产品需求.md](docs/02-产品需求.md) · [05-开发与验收计划.md](docs/05-开发与验收计划.md)
- 交互视觉与架构设计：[03-交互与视觉.md](docs/03-交互与视觉.md) · [04-架构与数据.md](docs/04-架构与数据.md)
- M0 契约、SQLite 与合规基线：[OpenAPI 3.1](docs/M0/01-openapi.yaml) · [SQLite 规则](docs/M0/02-SQLite.md) · [准入与合规](docs/M0/05-准入与合规.md) · [Expo 工程与更新策略](docs/M0/06-Expo工程与更新策略.md)
- 开发与双端实跑记录：[07-开发记录.md](docs/07-开发记录.md)
