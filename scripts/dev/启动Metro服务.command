#!/usr/bin/env bash
# 一键启动 Expo Dev Client Metro 开发服务（端口 8081）

source "$(cd "$(dirname "$0")" && pwd)/_env.sh"

log_title "FunOnline · 启动 Metro 开发服务"
log_step "项目目录：$PROJECT_ROOT"
log_step "Node：$(node --version 2>/dev/null || echo 未安装)  |  npm：$(npm --version 2>/dev/null || echo 未安装)"
ensure_deps

if check_port_8081; then
  printf '是否结束占用 8081 的旧进程并重新启动？[y/N] '
  read -r answer
  if [[ "$answer" =~ ^[Yy]$ ]]; then
    lsof -iTCP:8081 -sTCP:LISTEN -t | xargs kill -9 2>/dev/null || true
    sleep 1
  else
    log_step "保留现有 Metro 服务，直接退出。"
    pause_exit 0
  fi
fi

log_step "正在启动 Expo Dev Client Metro（port 8081，清理缓存）..."
npx expo start --dev-client --clear --port 8081 || pause_exit $?
