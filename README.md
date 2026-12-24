<div align="center">

<img src="assets/icon.png" width="84" height="84" alt="随身画报应用图标" />

# 随身画报 · FunOnline

**v0.1.0 · iOS / Android · Expo SDK 58 · React Native 0.88.2**

高清壁纸浏览 · 精选资讯阅读 · 伴听黑胶音乐<br />
无登录 · 无广告 · 本机优先 · 本地样本内测

[界面预览](#界面预览) · [核心特性](#核心特性) · [系统架构](#系统架构) · [本地开发](#本地开发) · [质量校验](#质量校验) · [文档索引](#文档索引) · [问题反馈](https://github.com/codertj93/FunOnline/issues)

</div>

---

## 界面预览

### 手机端核心体验

iPhone 14 模拟器 · iOS 26.5 · 390 × 844 点

<div align="center">
<table>
  <tr>
    <td align="center" width="33%">
      <img src="docs/screenshots/wallpapers.jpg" width="220" alt="壁纸推荐列表" /><br />
      <sub><b>壁纸</b> · 每日一图与策展网格</sub>
    </td>
    <td align="center" width="33%">
      <img src="docs/screenshots/preview.jpg" width="220" alt="壁纸全屏沉浸预览" /><br />
      <sub><b>沉浸预览</b> · 原图比例与手势缩放</sub>
    </td>
    <td align="center" width="33%">
      <img src="docs/screenshots/news.jpg" width="220" alt="资讯频道与文章列表" /><br />
      <sub><b>资讯</b> · 频道筛选与摘要阅读</sub>
    </td>
  </tr>
  <tr>
    <td align="center" width="33%">
      <img src="docs/screenshots/music.jpg" width="220" alt="乐库流行音乐分区" /><br />
      <sub><b>乐库</b> · 热门、流行与曲风歌单</sub>
    </td>
    <td align="center" width="33%">
      <img src="docs/screenshots/player.jpg" width="220" alt="全屏黑胶音乐播放器" /><br />
      <sub><b>播放器</b> · 黑胶旋转与播放队列</sub>
    </td>
    <td align="center" width="33%">
      <img src="docs/screenshots/library.jpg" width="220" alt="我的本机画报架" /><br />
      <sub><b>我的</b> · 分组收藏、存储与隐私</sub>
    </td>
  </tr>
</table>
</div>

### iPhone Duo 折叠屏适配

以下为早期布局验证截图，仅展示折叠和展开时的排版。

<div align="center">
<table>
  <tr>
    <td align="center" width="50%">
      <img src="docs/screenshots/duo-book.jpg" width="420" alt="iPhone Duo 半折分屏模式" /><br />
      <sub><b>半折态（Split）</b> · 左侧画报与播控，右侧内容独立滚动</sub>
    </td>
    <td align="center" width="50%">
      <img src="docs/screenshots/duo-open.jpg" width="420" alt="iPhone Duo 展开侧栏模式" /><br />
      <sub><b>展开态（Rail）</b> · 左侧竖向导航栏与宽屏多列重排</sub>
    </td>
  </tr>
</table>
</div>

> 以上折叠屏界面实测于 iPhone Duo 模拟器（iOS 27.3）；姿态切换、窗口缩放与大字体重排均保持当前作品锚点与缩放焦点。实体真机与 Android 物理折叠屏仍待硬件验收。

---

## 核心特性

- **图片浏览**　从缩略图展开，默认完整显示原图，支持切换铺满、横滑翻页、双击与捏合缩放。原始倍率下可下拉退出，只有当前图片随手势缩小。保存原图需获得相应许可。
- **流行音乐**　在「乐库 → 流行」可离线播放 8 首 HoliznaCC0 完整曲目，支持收藏、切歌和队列管理。[音源与许可](docs/qa/14-流行音乐与来源.md) 随项目记录。The Weeknd 专区提供 Apple Music 外部入口，播放范围取决于平台、地区和订阅状态。
- **黑胶播放器**　播放时唱片旋转，唱臂移入音槽。暂停时唱片定格，唱臂归位。支持切换总时长和剩余时间、播放模式与队列管理。
- **首页导航**　四个一级页面保留固定顶栏，分别提供搜索、频道、播放队列和隐私入口。壁纸、资讯和乐库的分段切换在滚动时保持可见。进入二级页面后收起悬浮底栏与迷你播放条。
- **阅读与本机检索**：资讯支持频道切换、手势/页尾相邻篇目跳转与已读标记；壁纸搜索与收藏分组筛选均实时反馈结果数，清空输入后可直接继续检索。
- **本机优先与隐私边界**：收藏、搜索历史、已读状态与播放进度持久化于本机 SQLite；零账号登录、零匿名统计上传，存储页仅保留进程内匿名异常计数，反馈页仅生成本机演示回执。线上接口、后台音频播放、OTA 远程更新及生产构建当前均未开放。

---

## 系统架构

项目基于 **React Native + Expo CNG + TypeScript (strict)** 构建，原生目录（`ios/`、`android/`）由配置与插件按需生成，开发与预览变体通过独立应用标识与 URL Scheme 隔离，运行时采用 `fingerprint` 一致性策略。

```mermaid
flowchart TB
  App["src/app · Expo Router 路由 / 四栏导航 / 全局模态栈"]
  Features["src/features · 壁纸 / 资讯 / 乐库 / 我的 / 意见反馈"]
  UI["src/ui · 设计令牌 / Liquid Glass / Reanimated 4 动效 / 自适应窗口"]
  Data["src/data · OpenAPI 契约校验 / TanStack Query / SQLite 持久化"]
  Platform["src/platform · Zustand 音频引擎 / 相册写入 / 匿名诊断"]
  Native["modules & plugins · FunWindow 原生探针 / CNG 构建插件"]

  App --> Features
  Features --> UI
  Features --> Data
  Features --> Platform
  UI --> Native
```

| 目录 | 职责与核心技术 |
| --- | --- |
| [src/app](src/app) | Expo Router 文件路由、悬浮四栏底栏与全屏模态栈（`/photo`、`/player`、`/queue`） |
| [src/features](src/features) | 壁纸、资讯、乐库、收藏、反馈及内测场景演练模块 |
| [src/data](src/data) | OpenAPI 契约校验、TanStack Query 缓存、样本目录与 `expo-sqlite` 升级持久化 |
| [src/platform](src/platform) | `expo-audio` + Zustand 播放状态机、`expo-media-library` 写入与进程内诊断 |
| [src/ui](src/ui) | `expo-glass-effect` / `expo-blur` 液态玻璃、RNGH + Reanimated 4 动效、自定义浮层与文案 |
| [modules](modules) · [plugins](plugins) | 自研 `FunWindow` 折叠屏几何探针（Swift / Kotlin）与 [Android 工具链插件](plugins/withAndroidToolchain.js) |
| [tests](tests) | 规则、接口契约、数据库升级、音频会话、窗口自适应与仓库完整性单元测试 |

---

## 本地开发

### 环境要求

- **通用**：Node.js 24.14.0、npm 11.18.0
- **iOS**：macOS、Xcode、CocoaPods（折叠屏分区 API 需 iOS 27.1+ SDK）
- **Android**：JDK（本机验证使用 20.0.1）、Android Studio、SDK Platform 37、Build Tools 36.0.0、NDK 28.2.13676358

### 快速启动

#### macOS 一键脚本

直接双击 [启动开发控制台.command](scripts/dev/启动开发控制台.command) 通过交互菜单操作，或按需单独运行：

| 脚本 | 说明 |
| --- | --- |
| [启动Metro服务.command](scripts/dev/启动Metro服务.command) | 启动 Expo Dev Client Metro 服务（端口 `8081`） |
| [启动iOS模拟器.command](scripts/dev/启动iOS模拟器.command) | 编译并拉起 iOS 模拟器开发客户端 |
| [启动Android模拟器.command](scripts/dev/启动Android模拟器.command) | 启动 Android 模拟器、配置端口转发并运行开发客户端 |
| [提交前全量校验.command](scripts/dev/提交前全量校验.command) | 执行提交前全部静态检查、单测与仓库安全审计 |

#### 命令行启停

```sh
# 1. 安装依赖并启动 Metro（保持该终端运行）
npm ci
npx expo start --dev-client --port 8081
```

```sh
# 2. 新开终端，按目标平台编译并运行开发客户端（首次或原生依赖变更时需重编）
# iOS 模拟器
npm run ios -- --no-bundler

# Android 模拟器（先确保 adb devices 仅有一台在线模拟器）
adb reverse tcp:8081 tcp:8081
npm run android -- --no-bundler
```

在启动 Metro 的终端按 `Ctrl+C` 停止本项目服务。端口被占用时，先用 `lsof -nP -iTCP:8081 -sTCP:LISTEN` 确认监听进程及所属项目。

<details>
<summary>Android 模拟器性能与核数配置</summary>

启动脚本冷启 Android 模拟器时默认分配 4 核 CPU 并禁用快照读写。若需降低宿主机占用，可在运行前设置 `FUNONLINE_AVD_CORES=2`；已运行的模拟器维持原配置不变。

</details>

---

## 质量校验

提交前请运行全量质量门禁（覆盖 TypeScript 严格检查、ESLint、OpenAPI 契约与 SQLite 升级、单元测试、Expo 依赖一致性、`expo-doctor`、文档链接及敏感文件审计）；涉及界面、路由或原生依赖变更时，须同步完成 iOS / Android 模拟器编译与实机页面核查。

```sh
# 提交前全量门禁与 Swift 归档演练
bash scripts/dev/提交前全量校验.command
npm run verify:archive

# Android 自动化冒烟测试（将 emulator-5554 替换为 adb devices 中的实际序列号）
python3 scripts/android_smoke.py emulator-5554
```

> 如需运行冷启动基准测量脚本 [android_startup.py](scripts/android_startup.py)（会反复重启模拟器上的开发包），请先阅读[启动与首屏测试口径](docs/qa/12-启动与首屏.md)。

---

## 文档索引

[提交前验收](docs/qa/15-提交前验收.md) · [浏览与播放回归](docs/qa/13-浏览与播放体验.md)

| 分类 | 文档入口 |
| --- | --- |
| **产品与设计** | [产品需求](docs/02-产品需求.md) · [交互与视觉规范](docs/03-交互与视觉.md) · [设计分稿 PDF](docs/design/FunOnline.pdf) |
| **架构与规范** | [架构与数据设计](docs/04-架构与数据.md) · [项目协作约定](AGENTS.md) |
| **测试与验收** | [开发与验收计划](docs/05-开发与验收计划.md) · [适配验收矩阵](docs/qa/09-适配验收矩阵.csv) · [双端适配记录](docs/qa/10-双端适配实施记录.md) · [内测回归记录](docs/qa/11-内测回归.md) · [浏览与播放体验](docs/qa/13-浏览与播放体验.md) |

执行 `npm run design` 可在本地生成离线交互热点稿，使用浏览器打开 `dist/FunOnline.html` 查看。

<!-- 维护者本机工具：[设置Git署名.command](scripts/dev/设置Git署名.command)，仅限仓库维护者本机使用。 -->
