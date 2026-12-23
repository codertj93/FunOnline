---
name: funonline-ui
description: 在 FunOnline 新增或修改页面、手势、导航反馈、组件视觉或读屏行为时使用。
---

# FunOnline · ui
按 docs/03-交互与视觉.md 定位 FunOnline.pdf 编号，区分评审样本与真实可用操作。
1. 写出入口、返回锚点、加载、空、失败、离线、撤回与成功状态。说明窄屏和迷你条同时出现时的空间。
2. 优先复用并打磨自定义主题、动效按钮、自定义 Loading/骨架屏、全局 Toast 与自定义底部弹框体系，避免用生硬的系统 Alert 替代轻量反馈或破坏品牌一致性。禁止固定状态栏尺寸。覆盖长标题、动态字体、对比度、减少动态、键盘与底部安全区。
3. 手势需使用 UI 线程方案（RNGH + Reanimated）处理系统边缘、缩放和滚动冲突，提供等效按钮与克制触感反馈。读屏测试弹层焦点恢复与收藏切换。
4. iOS 26 液态玻璃与悬浮底栏约束：悬浮 TabBar、悬浮迷你条与浮层圆钮统一使用 `src/ui/Glass.tsx`（`LiquidSurface`），遵守双 API 守卫、降低透明度实色降级、禁止对 `GlassView` 施加 `overflow: 'hidden'` 或父级 `opacity` 动画；所有列表/短页使用 `useFloatingClearance()` 预留底部避让空间；分段切换禁止在父级使用 `key={index}` 重挂载导致滑动弹簧失效；深/浅模态互跳（如 `/player` → `/queue`）显式声明 `<StatusBar style>`。
5. 所有新增或改版 UI 组件与页面必须附带清晰的中文模块与 props/交互约束注释；提交前必须在 iOS 与 Android 模拟器实际运行并目视截图核验，附 390 基准及双端实测结果，标注未测真机项。
