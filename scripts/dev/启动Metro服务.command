#!/usr/bin/env bash
# 一键启动 Expo Dev Client Metro 开发服务（端口 8081）

source "$(cd "$(dirname "$0")" && pwd)/_env.sh"

log_title "FunOnline · 启动 Metro 开发服务"
log_step "项目目录：$PROJECT_ROOT"
log_step "Node：$(node --version 2>/dev/null || echo 未安装)  |  npm：$(npm --version 2>/dev/null || echo 未安装)"
ensure_deps

state=$(metro_state) || pause_exit 1
if [[ "$state" == ready ]]; then
  log_step "本工程 Metro 已就绪，无需重复启动。"
  pause_exit 0
fi

log_step "正在启动 Expo Dev Client Metro（port 8081，清理缓存）..."
npx expo start --dev-client --clear --port 8081 || pause_exit $?
