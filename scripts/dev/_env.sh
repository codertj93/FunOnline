#!/usr/bin/env bash
# FunOnline（随身画报）本地开发脚本公共环境初始化
# 自动定位项目根目录、Node/nvm、JDK、Android SDK 与常用工具链，避免 Finder 双击运行时 PATH 缺失。

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"
cd "$PROJECT_ROOT"

# 补充 macOS Finder 双击启动时可能缺失的常见 PATH（Homebrew / 用户工具）
export PATH="/opt/homebrew/bin:/usr/local/bin:$HOME/.local/bin:$PATH"

# 若安装了 nvm，自动尝试切换至 .nvmrc 指定版本（Node 24.14.0）
if [ -s "${NVM_DIR:-$HOME/.nvm}/nvm.sh" ]; then
  # shellcheck disable=SC1090
  source "${NVM_DIR:-$HOME/.nvm}/nvm.sh" >/dev/null 2>&1 || true
  if [ -f "$PROJECT_ROOT/.nvmrc" ]; then
    nvm use >/dev/null 2>&1 || true
  fi
fi

# 自动探测 Android SDK 与 JDK（优先使用当前已安装的 JDK 20 / 系统默认 JDK）
if [ -z "${ANDROID_HOME:-}" ] && [ -d "$HOME/Library/Android/sdk" ]; then
  export ANDROID_HOME="$HOME/Library/Android/sdk"
fi
if [ -n "${ANDROID_HOME:-}" ]; then
  export PATH="$ANDROID_HOME/platform-tools:$ANDROID_HOME/emulator:$PATH"
  if ! command -v cmake >/dev/null 2>&1 && [ -d "$ANDROID_HOME/cmake" ]; then
    CMAKE_BIN="$(find "$ANDROID_HOME/cmake" -maxdepth 2 -type d -name bin 2>/dev/null | sort -V | tail -n 1 || true)"
    if [ -n "$CMAKE_BIN" ]; then
      export PATH="$CMAKE_BIN:$PATH"
    fi
  fi
fi

if [ -z "${JAVA_HOME:-}" ]; then
  if [ -d "/Library/Java/JavaVirtualMachines/jdk-20.jdk/Contents/Home" ]; then
    export JAVA_HOME="/Library/Java/JavaVirtualMachines/jdk-20.jdk/Contents/Home"
  elif command -v /usr/libexec/java_home >/dev/null 2>&1; then
    JAVA_HOME="$(/usr/libexec/java_home 2>/dev/null || true)"
    export JAVA_HOME
  fi
fi
if [ -n "${JAVA_HOME:-}" ]; then
  export PATH="$JAVA_HOME/bin:$PATH"
fi

log_title() {
  printf '\n\033[1;32m========================================\033[0m\n'
  printf '\033[1;32m  %s\033[0m\n' "$1"
  printf '\033[1;32m========================================\033[0m\n'
}

log_step() {
  printf '\033[1;36m▶ %s\033[0m\n' "$1"
}

log_warn() {
  printf '\033[1;33m⚠ %s\033[0m\n' "$1"
}

log_err() {
  printf '\033[1;31m✖ %s\033[0m\n' "$1"
}

ensure_deps() {
  if [ ! -d "$PROJECT_ROOT/node_modules" ]; then
    log_step "未检测到 node_modules，正在执行 npm ci 安装依赖..."
    npm ci
  fi
}

# 空端口允许 Expo 自行启动。已占用时必须同时确认监听进程目录和 Metro 状态。
metro_state() {
  local pids cwd status
  if ! command -v lsof >/dev/null || ! command -v curl >/dev/null; then
    log_err "缺少 lsof 或 curl，无法核实 8081 服务。" >&2
    return 1
  fi
  pids=$(lsof -nP -iTCP:8081 -sTCP:LISTEN -t | sort -u) || {
    if [ -z "$pids" ]; then echo free; return 0; fi
    return 1
  }
  if [[ "$pids" =~ ^[0-9]+$ ]]; then
    cwd=$(lsof -a -p "$pids" -d cwd -Fn | sed -n 's/^n//p') || return 1
    if [[ "$cwd" == "$(pwd -P)" ]]; then
      status=$(curl --noproxy '*' -fsS --max-time 3 http://127.0.0.1:8081/status) || status=""
      if [[ "$status" == "packager-status:running" ]]; then echo ready; return 0; fi
    fi
  fi
  log_err "8081 已占用，无法确认是本工程的 Metro。请检查对应终端后重试，未停止任何进程。" >&2
  return 1
}

pause_exit() {
  local code="${1:-0}"
  # 脚本在非交互环境运行时，读取 EOF 会用状态 1 覆盖实际校验结果。
  if [[ ! -t 0 ]]; then exit "$code"; fi
  printf '\n'
  if [ "$code" -eq 0 ]; then
    printf '\033[1;32m✔ 执行结束。\033[0m按回车键关闭窗口...'
  else
    printf '\033[1;31m✖ 执行中断（退出码 %s）。\033[0m请查看上方日志，按回车键关闭窗口...' "$code"
  fi
  read -r _
  exit "$code"
}

# 只影响本次自动启动。保留用户已打开的设备和快照，避免单核镜像在冷启阶段频繁超时。
launch_funonline_avd() {
  local name="$1"
  local cores="${FUNONLINE_AVD_CORES:-4}"
  case "$cores" in
    1|2|3|4|5|6|7|8) ;;
    *) log_err "FUNONLINE_AVD_CORES 需为 1 到 8 的整数。"; return 1 ;;
  esac
  nohup emulator -avd "$name" -cores "$cores" -no-snapshot -no-boot-anim >/dev/null 2>&1 &
}
