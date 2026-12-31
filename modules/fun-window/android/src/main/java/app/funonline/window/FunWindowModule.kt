/**
 * 根窗口统一管理系统导航栏外观与折叠分区。
 *
 * 设计约束：
 * - 所有 Android 版本统一走 edge-to-edge，页面内容绘制到导航栏区域，再由各页面按 inset 避让；
 * - 导航栏始终透明，Android 10+ 关闭系统自动对比衬色，Android 7.0/7.1 浅色页面退回黑底白按键；
 * - 图标明暗由最上层页面实际底色决定；必须直接调用 WindowInsetsController（API 30+），
 *   不能依赖 WindowCompat 在部分 androidx.core 组合下只更新 legacy systemUiVisibility 标志；
 * - 仅处理宿主 Activity 主窗口（Fabric 根视图即 DecorView），不触碰原生 Dialog，避免旧页面失焦后覆盖当前页面。
 */
package app.funonline.window

import android.content.Context
import android.content.res.Configuration
import android.graphics.Color
import android.os.Build
import android.view.WindowInsets
import android.view.WindowInsetsController
import android.view.WindowManager
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.window.layout.FoldingFeature
import androidx.window.layout.WindowInfoTracker
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.viewevent.EventDispatcher
import expo.modules.kotlin.views.ExpoView
import kotlinx.coroutines.*

class FunWindowModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("FunWindow")
    View(FunWindowView::class) {
      Events("onDivision")
      Prop("darkSurface") { view: FunWindowView, dark: Boolean ->
        view.darkSurface = dark
      }
      Prop("immersive") { view: FunWindowView, hidden: Boolean ->
        view.immersive = hidden
      }
    }
  }
}

class FunWindowView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  private val onDivision by EventDispatcher()
  private var job: Job? = null
  private var fold: FoldingFeature? = null

  /** 系统浅色模式下仍可能显示深色画报，图标必须由实际页面底色决定。 */
  var darkSurface: Boolean = false
    set(value) {
      if (field == value) return
      field = value
      scheduleNavigationBar()
    }

  /** 横屏视频全屏沉浸模式：隐藏状态栏与系统导航栏，手势边缘呼出后自动再隐藏，退出时立即还原。 */
  var immersive: Boolean = false
    set(value) {
      if (field == value) return
      field = value
      scheduleNavigationBar()
    }

  /**
   * 在宿主主窗口上同步系统栏标志：
   * 1. 强制边到边并保留绘制系统栏背景标志，兼容 OEM 主题重置；
   * 2. API 29+ 关闭导航栏对比衬色，三键模式不再叠加浅色底条；
   * 3. API <35 显式透明导航栏；API <26 无法切换深色图标时浅色页使用黑底；
   * 4. API 30+ 直接写 WindowInsetsController 明暗；API 26–29 使用兼容实现（读取 legacy 标志）。
   */
  private fun applyNavigationBar() {
    val window = appContext.currentActivity?.window ?: return
    if (window.decorView !== rootView) return
    WindowCompat.setDecorFitsSystemWindows(window, false)
    window.addFlags(WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      window.isNavigationBarContrastEnforced = false
    }
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.VANILLA_ICE_CREAM) {
      @Suppress("DEPRECATION")
      window.navigationBarColor = if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O && !darkSurface)
        Color.BLACK else Color.TRANSPARENT
    }
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
      val mask = WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS
      val appearance = if (darkSurface) 0 else mask
      val controller = window.insetsController ?: window.decorView.windowInsetsController
      controller?.setSystemBarsAppearance(appearance, mask)
      if (immersive) {
        controller?.systemBarsBehavior =
          WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
        controller?.hide(WindowInsets.Type.statusBars() or WindowInsets.Type.navigationBars())
      } else {
        controller?.show(WindowInsets.Type.statusBars() or WindowInsets.Type.navigationBars())
      }
    } else {
      val compat = WindowCompat.getInsetsController(window, window.decorView)
      compat.isAppearanceLightNavigationBars = !darkSurface
      if (immersive) {
        compat.systemBarsBehavior =
          WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
        compat.hide(WindowInsetsCompat.Type.systemBars())
      } else {
        compat.show(WindowInsetsCompat.Type.systemBars())
      }
    }
  }

  /** 同步应用后下一帧与短暂延迟各重试一次，覆盖 OEM 在焦点或布局完成后恢复系统栏默认外观的时机。 */
  private fun scheduleNavigationBar() {
    if (!isAttachedToWindow) return
    applyNavigationBar()
    post { if (isAttachedToWindow) applyNavigationBar() }
    postDelayed({ if (isAttachedToWindow) applyNavigationBar() }, 300)
  }

  override fun onWindowFocusChanged(hasWindowFocus: Boolean) {
    super.onWindowFocusChanged(hasWindowFocus)
    // 从系统选择器、多窗口、安全键盘或 OEM 弹窗返回后可能恢复默认导航栏外观。
    if (hasWindowFocus) scheduleNavigationBar()
  }

  override fun onConfigurationChanged(newConfig: Configuration) {
    super.onConfigurationChanged(newConfig)
    // 旋转、深浅模式、字号与多窗口尺寸变化后按最新页面重算导航栏明暗。
    scheduleNavigationBar()
  }

  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
    scheduleNavigationBar()
    val activity = appContext.currentActivity ?: return
    job = CoroutineScope(Dispatchers.Main.immediate).launch {
      WindowInfoTracker.getOrCreate(activity).windowLayoutInfo(activity).collect { info ->
        fold = info.displayFeatures.filterIsInstance<FoldingFeature>().firstOrNull {
          it.isSeparating || it.occlusionType == FoldingFeature.OcclusionType.FULL
        }
        report()
      }
    }
  }

  override fun onDetachedFromWindow() {
    job?.cancel()
    job = null
    fold = null
    super.onDetachedFromWindow()
  }

  override fun onSizeChanged(w: Int, h: Int, oldw: Int, oldh: Int) {
    super.onSizeChanged(w, h, oldw, oldh)
    report()
  }

  // 分割线可以为零宽或零高。窗口像素先减去视图原点，再转为 RN 逻辑单位。
  private fun report() {
    if (width == 0 || height == 0) return
    val rect = fold?.bounds
    val location = IntArray(2)
    getLocationInWindow(location)
    val d = resources.displayMetrics.density
    onDivision(mapOf("width" to width / d, "height" to height / d,
      "x" to (if (rect == null) 0 else rect.left - location[0]) / d,
      "y" to (if (rect == null) 0 else rect.top - location[1]) / d,
      "w" to (rect?.width() ?: 0) / d, "h" to (rect?.height() ?: 0) / d))
  }
}
