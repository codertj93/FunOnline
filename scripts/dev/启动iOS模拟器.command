#!/usr/bin/env bash
# 一键编译并启动 iOS 模拟器（iOS 26+ Liquid Glass / Expo Dev Client）

source "$(cd "$(dirname "$0")" && pwd)/_env.sh"

log_title "FunOnline · 编译并启动 iOS 模拟器"
ensure_deps

if ! command -v xcrun >/dev/null 2>&1; then
  log_err "未检测到 Xcode 命令行工具，请先安装 Xcode 并执行 xcode-select --install。"
  pause_exit 1
fi

state=$(metro_state) || pause_exit 1
if [[ "$state" == free ]]; then
  log_step "8081 空闲，将由 Expo 启动 Metro。"
fi

log_step "正在打开 iOS Simulator..."
open -a Simulator || true

log_step "正在执行 npm run ios（若首次或变更原生依赖将自动 prebuild + pod install）..."
if npm run ios; then
  pause_exit 0
else
  pause_exit $?
fi
