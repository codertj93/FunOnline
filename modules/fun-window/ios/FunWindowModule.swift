// 只读窗口探针。按视图所在的场景读取保留区，不缓存主屏尺寸。
import ExpoModulesCore
import UIKit

public final class FunWindowModule: Module {
  public func definition() -> ModuleDefinition {
    Name("FunWindow")
    View(FunWindowView.self) {
      Events("onDivision")
    }
  }
}

final class FunWindowView: ExpoView {
  let onDivision = EventDispatcher()
  private var previous: [String: CGFloat]?

  override func layoutSubviews() {
    super.layoutSubviews()
    report()
  }

  override func safeAreaInsetsDidChange() {
    super.safeAreaInsetsDidChange()
    report()
  }

  override func didMoveToWindow() {
    super.didMoveToWindow()
    previous = nil
    report()
  }

  // 半折变化可能不改变窗口宽高，读取当前视图的活动分区，完全展开必须发空值。
  private func report() {
    guard window != nil, !bounds.isEmpty else { return }
    var rect = CGRect.zero
    #if compiler(>=6.4)
    if #available(iOS 27.1, *) {
      rect = reservedRegions(kind: .division).first?.frame ?? .zero
    }
    #endif
    let event = ["width": bounds.width, "height": bounds.height,
                 "x": rect.minX, "y": rect.minY, "w": rect.width, "h": rect.height]
    guard previous != event else { return }
    previous = event
    onDivision(event)
  }
}
