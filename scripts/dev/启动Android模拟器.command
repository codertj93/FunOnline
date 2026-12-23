#!/usr/bin/env bash
# 一键启动 Android 模拟器、配置 adb reverse 并编译安装开发客户端

source "$(cd "$(dirname "$0")" && pwd)/_env.sh"

log_title "FunOnline · 编译并启动 Android 模拟器"
ensure_deps

if [ -z "${ANDROID_HOME:-}" ] || ! command -v adb >/dev/null 2>&1; then
  log_err "未检测到 Android SDK（ANDROID_HOME），请先在 Android Studio 中安装 SDK Platform 37 与 Build Tools 36.0.0。"
  pause_exit 1
fi

# 若当前没有运行中的 Android 设备或模拟器，自动拉起第一个可用 AVD
if ! adb devices | grep -qE $'\tdevice$'; then
  AVD_NAME="$(emulator -list-avds 2>/dev/null | head -n 1 || true)"
  if [ -z "$AVD_NAME" ]; then
    log_err "未检测到可用 Android 模拟器（AVD），请先在 Android Studio Device Manager 创建 API 34+ 模拟器。"
    pause_exit 1
  fi
  log_step "未发现已启动设备，正在后台拉起模拟器：$AVD_NAME ..."
  nohup emulator -avd "$AVD_NAME" -no-boot-anim >/dev/null 2>&1 &
  log_step "等待模拟器系统启动完成..."
  adb wait-for-device
  while [ "$(adb shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" != "1" ]; do
    sleep 2
  done
  log_step "Android 模拟器已就绪。"
fi

log_step "配置端口映射：adb reverse tcp:8081 tcp:8081"
adb reverse tcp:8081 tcp:8081 || true

if ! check_port_8081; then
  log_warn "当前 8081 端口未运行 Metro。建议另开窗口双击「启动Metro服务.command」。"
fi

log_step "正在执行 npm run android（compileSdk 37 / buildTools 36.0.0）..."
if npm run android; then
  pause_exit 0
else
  pause_exit $?
fi
