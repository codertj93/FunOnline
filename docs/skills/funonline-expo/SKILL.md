---
name: funonline-expo
description: 在 FunOnline 初始化 Expo、调整路由、依赖、原生配置或模块边界时使用。单纯文案修改无需触发。
---

# FunOnline · expo
对照 docs/04-架构与数据.md 的 ADR 01。先盘点 SDK、包管理器、锁文件和原生目录是否由 CNG 管理。空工程先记录兼容矩阵与标识隔离决定。
1. 路由只解析参数和组装页面。详情参数仅传稳定 ID，不传媒体对象。冷启动缺父页时补栈，拒绝未知协议。
2. 检查依赖方向，避免功能域互相引用私有实现。区分请求缓存、本机事实和短期交互，逐项指定写入者。
3. 原生改动列出插件、权限、运行时兼容和是否需要新包。没有可恢复的干净工作树时不做破坏性再生成。
4. 根据实际 scripts 运行严格类型、lint、相关测试及 expo-doctor。每次编码或原生变更后，必须实际执行 iOS / Android 工程编译与模拟器启动验证，确认无红屏、白屏与启动报错后再交付；同时列出版本差异和未验证真机项。
5. 所有新增或修改的源码模块必须补齐中文模块头注释与关键函数、边界条件、平台差异注释，禁止裸写无注释的核心逻辑。
6. SDK 58 / CNG 实战避坑：Android 必须保留 `plugins/withAndroidToolchain.js` 注入的 `compileSdkVersion = 37` / `buildToolsVersion = "36.0.0"` / `ndkVersion = "28.2.13676358"`；升级 `expo` 补丁后若 Android 出现 `mergeDebugNativeLibs` 重复 `.so`，清理 `node_modules/expo-modules-core/android/{build,.cxx}` 再编；`expo-audio` 在 `enableBackgroundPlayback: false` 时禁止在 Android 调用 `setActiveForLockScreen`；新增原生权限或插件后须核查生成的 `Info.plist` 与 `AndroidManifest.xml`。变更启动参数时同步更新 `scripts/dev/*.command` 与 `README.md`。
7. 实时查证与精准切片（防 API 过时与上下文稀释）：修改 `expo-*`、`react-native-reanimated`、`react-native-gesture-handler` 或 `expo-router` 前，先核查当前 `node_modules` 类型定义（`.d.ts`）或实时官方文档 MCP，禁止凭旧记忆盲写已弃用/不存在的 API；定位代码优先按符号与行段精准切片读取，多模块大改使用隔离工作区并行防止冲突。
8. 本地分发包与开源零密钥红线：打包 Android 独立预览 APK 统一使用 `scripts/dev/打包Android安装包.command`（`APP_VARIANT=preview`，产物归档至被忽略的 `dist/apk/`）；开源仓库严禁留存任何第三方分发平台 API Key、Token 或 `.env.local` 文件。
9. iOS 常态可编可调基线与构建目录保护：即使当前阶段仅对外分发 Android 预览包，**iOS 工程始终保持“打开 Xcode 即可真机连线编译运行与 Archive”属于强制基线**，不可因不发 iOS 包而放松检查。
   - **关键生成物保护**：React Native 0.88+ 的预编译门面头 `ios/build/rncore-facades/`（含 `React-RCTFabric/RCTFabricComponentsPlugins.h`）与 Codegen 目录 `ios/build/generated/ios/ReactCodegen/` 由 `pod install` 生成并被 `ios/Pods` 软链引用；严禁整目录删除 `ios/build`，若因升级/清理触碰该目录，必须立刻执行 `cd ios && pod install` 重建并核对软链有效。
   - **双配置编译门禁**：凡发生依赖增删、原生插件变更、`expo prebuild`、`pod install` 或缓存清理后，必须同时核验：① `ios/.xcode.env.local` 的 `NODE_BINARY` 路径有效；② `ios/build/rncore-facades` 与 `ios/build/generated/ios/ReactCodegen` 完整无缺；③ 实际执行 `xcodebuild` 验证（模拟器 Debug 与 `iphoneos` arm64 Release `CODE_SIGNING_ALLOWED=NO` 均可编过，提前暴露 `RNCSliderComponentView.mm` 等仅在真机/Release 触发的头文件缺失问题）。
   - **双端运行对等标准**：每次功能或交互改动均须在 iOS Simulator 与 Android Emulator 实跑核验，不得以单端通过推导另一端正常；真机签名账号（如钥匙串 `Xcode-Token` 失效）须在交付报告中明确区分“工程编译无错”与“本机 Apple ID 重新登录签名”。
