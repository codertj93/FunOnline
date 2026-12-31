---
name: funonline-release
description: 在 FunOnline 做合并前审查、候选构建、灰度评审或故障恢复计划时使用。仅生成证据和建议，不授予发布权限。
---

# FunOnline · release
读 docs/05-开发与验收计划.md 与 docs/06-评审与决策.md。
1. 记录提交、锁文件、环境、运行时、渠道与 schema，检查样本开关、域名、权限、密钥和内容许可。缺生产证据则明确标为仅内测。
2. 将改动映射到 T01–T12，列出通过、失败、未运行及原因。合并与发版前必须具备实际执行的 iOS / Android 编译与启动验证记录（含无红屏/无控制台报错核验），核心路径、隐私、数据、崩溃问题未关闭时阻止推荐放量。
3. 分类原生、资源、数据库与服务变更，逐类列出恢复手段。检查停发阈值、负责人、观察样本和兼容窗口。
4. 打包、分发与提交前 `README.md` 全量核查门禁：**每次打包分发与提交前，必须逐项通读并核查 `README.md` 全部内容**，包括功能描述、技术架构、环境/脚本入口（含全部 `scripts/dev/*.command`）、全部文档链接（零断链）以及**所有预览截图的时效性与一致性**（涵盖 `docs/screenshots/current/*.jpg` 全部主界面截图与 `docs/screenshots/duo-book.jpg` / `duo-open.jpg` 折叠屏双态截图，确保导航栏数量、控件形态与日期均匹配最新实现且无调试浮标）；不虚构未发布版本号；通过敏感文件与禁止入库路径扫描（零密钥、零 `.apk`/`.ipa`/`.env.local`），保持提交历史精简清晰。
5. 多模拟器同步核查与可溯源交付：本机同时运行多台模拟器时，验收前须核实每台设备均运行最新 Debug 包并直连实时 Metro（无过期离线 `main.jsbundle`）；最终汇报坚持「精炼结论 + 可点击源码/命令/实测截图证据 + 显式列出未验证项」。得到明确授权前不推送代码、不上传构建、不更改渠道。
6. 本地 APK 产物保留规范：每次通过 `scripts/dev/打包Android安装包.command` 或等效流程打包新 APK 成功后，必须删除 `dist/apk/` 中的旧 APK，本地最多只保留最新 1 份 APK，禁止旧包长期堆积占用空间或引发误分发。
7. 每次提交前及推送前均执行 `python3 scripts/verify_distribution.py`。核对客户端输入摘要、唯一预览 APK 的 SHA-256、包内版本、本地分发回执与蒲公英公开页的当前版本标识，以及 README 下载行。版本相同不能替代文件校验。任一不符、未分发或无法核实时禁止提交与推送。
8. 客户端有变更时经授权依次执行以下操作。对齐并递增已分发的 `versionCode` 和 `androidBuild`，打包、验证独立启动与覆盖安装，以 `python3 scripts/publish_pgyer.py --publish "更新说明"` 上传至原蒲公英应用。API Key 只从本机登录钥匙串读取，禁止输出、记录或提交。复核后台回执与公开下载页后同步 README 版本、包体和日期，执行全量门禁再提交。单独核实推送授权。仅文档等未改变构建输入的改动仍须核验，可复用已验证的分发包。禁止依据本规范自动上传或推送。
9. 磁盘缓存清理红线与 iOS 编译就绪门禁：发版后清理冗余构建缓存时，**严禁以破坏 iOS Xcode 可编译性为代价换取磁盘空间**。
   - **允许直接清理的临时产物**：`android/app/build`、`android/.gradle`、`node_modules/**/android/{build,.cxx}`、`dist/apk/` 中的历史旧 APK（保留最新 1 份）、以及确认不再需要时清理 Xcode `~/Library/Developer/Xcode/DerivedData/app-*`。
   - **严禁裸删的 iOS 关键目录**：`ios/build/generated/`、`ios/build/rncore-facades/`、`ios/Pods/`。若确需清理 `ios/build` 下的临时中间目录（如 `ios/build/Pods.build`、`ios/build/Release-iphoneos`），仅可定向删除编译中间产物，或清理后**必须立即执行 `cd ios && pod install`**。
   - **清理后必做双端复核**：每次缓存清理或发版收尾结束前，必须核查 `ios/build/rncore-facades/React-RCTFabric/RCTFabricComponentsPlugins.h` 与 `ios/build/generated/ios/ReactCodegen/` 存在且 `ios/Pods/Headers/Public/React-RCTFabric/React/RCTFabricComponentsPlugins.h` 软链指向非空；若触碰过 `ios/` 或原生依赖，必须实跑 `xcodebuild` 确认 iOS 工程零编译报错，保证开发者随时连接数据线即可真机调试。
