#!/usr/bin/env bash
# FunOnline（随身画报）一站式开发控制台（双击即可选择任意开发/编译/清理/校验流程）

source "$(cd "$(dirname "$0")" && pwd)/_env.sh"

show_menu() {
  clear 2>/dev/null || true
  log_title "FunOnline（随身画报）· 开发调试控制台"
  printf '  项目路径：%s\n' "$PROJECT_ROOT"
  printf '  Node：%s  |  npm：%s\n\n' "$(node --version 2>/dev/null || echo 未知)" "$(npm --version 2>/dev/null || echo 未知)"
  printf '  [1] 启动 Metro 开发服务（8081 端口 · 自动清缓存）\n'
  printf '  [2] 编译并启动 iOS 模拟器（npm run ios）\n'
  printf '  [3] 编译并启动 Android 模拟器（自动 AVD + adb reverse + npm run android）\n'
  printf '  [4] 仅唤起已安装的 iOS / Android 应用（不重编，直连 Metro）\n'
  printf '  [5] 干净重建原生目录并清理 CMake 残留（prebuild --clean）\n'
  printf '  [6] 运行提交前全量质量校验（check / lint / verify:m0 / doctor / README）\n'
  printf '  [7] 仅停止本工程的 Metro 服务\n'
  printf '  [8] 停止当前用户所有工程的 Metro 服务\n'
  printf '  [9] 快速打包 Android 独立预览 APK（输出至 dist/apk/）\n'
  printf '  [0] 退出\n\n'
}

while true; do
  show_menu
  printf '请输入选项编号并回车 [0-9]: '
  read -r choice
  case "$choice" in
    1)
      bash "$SCRIPT_DIR/启动Metro服务.command" || true
      ;;
    2)
      bash "$SCRIPT_DIR/启动iOS模拟器.command" || true
      ;;
    3)
      bash "$SCRIPT_DIR/启动Android模拟器.command" || true
      ;;
    4)
      state=$(metro_state) || continue
      if [[ "$state" != ready ]]; then log_warn "请先启动本工程 Metro。"; continue; fi
      log_step "正在唤起已安装的开发客户端..."
      open -a Simulator 2>/dev/null || true
      xcrun simctl launch booted app.funonline.development 2>/dev/null || log_warn "未检测到已启动的 iOS 模拟器或尚未安装开发包"
      if command -v adb >/dev/null 2>&1 && adb devices | grep -qE $'\tdevice$'; then
        adb reverse tcp:8081 tcp:8081 || { log_err "Android 端口映射失败。"; continue; }
        adb shell am start -a android.intent.action.VIEW -d "funonline-development://expo-development-client/?url=http%3A%2F%2F127.0.0.1%3A8081" app.funonline.development >/dev/null 2>&1 || log_warn "Android 尚未安装开发包"
      else
        log_warn "未检测到已启动的 Android 模拟器"
      fi
      printf '\n操作完成，按回车返回菜单...'
      read -r _
      ;;
    5)
      log_step "清理 expo-modules-core 残留 CMake 缓存并执行 npx expo prebuild --clean ..."
      rm -rf node_modules/expo-modules-core/android/build node_modules/expo-modules-core/android/.cxx
      npx expo prebuild --clean || log_err "prebuild 失败，请检查上方日志"
      printf '\n操作完成，按回车返回菜单...'
      read -r _
      ;;
    6)
      bash "$SCRIPT_DIR/提交前全量校验.command" || true
      ;;
    7)
      bash "$SCRIPT_DIR/停止Metro服务.command" || true
      ;;
    8)
      bash "$SCRIPT_DIR/停止全部Metro服务.command" || true
      ;;
    9)
      bash "$SCRIPT_DIR/打包Android安装包.command" || true
      ;;
    0)
      exit 0
      ;;
    *)
      log_warn "无效输入，请输入 0–9。"
      sleep 1
      ;;
  esac
done
