// 只观察所属 Activity 的窗口布局，卸载时取消收集，避免旧窗口向新页面发送事件。
package app.funonline.window

import android.content.Context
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
    }
  }
}

class FunWindowView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  private val onDivision by EventDispatcher()
  private var job: Job? = null
  private var fold: FoldingFeature? = null

  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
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
