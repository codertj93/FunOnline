#!/usr/bin/env bash
# 停止当前用户所有工程的 Metro 服务，复用开发控制台的终端环境。
source "$(cd "$(dirname "$0")" && pwd)/_env.sh"
source "$SCRIPT_DIR/_stop_metro.sh"

log_title "停止当前用户所有工程的 Metro 服务"
stop_metro all || pause_exit 1
pause_exit 0
