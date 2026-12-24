# macOS 本机 Metro 停止逻辑。通过监听进程定位，避免误停 npm 父进程或同端口的其他服务。

# 同一用户可运行多个工程，每个服务也可能同时监听 IPv4 和 IPv6。
metro_listeners() {
  local records
  records=$(lsof -nP -a -u "$(id -u)" -iTCP -sTCP:LISTEN -Fpcn) || {
    [[ -z "$records" ]] && return 0
    return 1
  }
  printf '%s\n' "$records" | awk '
    /^p/ { pid=substr($0,2); node=0 }
    /^c/ { node=($0=="cnode" || $0=="cnodejs") }
    /^n/ && node && /^n(\*|127\.0\.0\.1|\[::1\]):[0-9]+$/ {
      port=$0; sub(/^.*:/,"",port)
      print pid, port, ($0 ~ /^n\[::1\]/ ? "[::1]" : "127.0.0.1")
    }' | sort -u
}

# 仅探测开发工具的监听端口，避免向无关的本地应用发请求。
metro_command() {
  ps -ww -p "$1" -o command= | grep -Eq '(/|[[:space:]])(expo|expo-cli|react-native|metro|cli\.js|expo/bin/cli|react-native/cli\.js)[[:space:]]+(start|serve|run:ios|run:android)([[:space:]]|$)'
}

# project 限定启动目录，all 仍只处理当前用户。超时后保留进程，避免强制终止。
stop_metro() {
  local scope="$1" listeners pid port host cwd status attempt count=0 failed=0 stopped=" "
  [[ "$scope" == project || "$scope" == all ]] || return 2
  command -v lsof >/dev/null && command -v curl >/dev/null || {
    log_err "缺少 lsof 或 curl，无法核实 Metro 服务。"
    return 1
  }
  listeners=$(metro_listeners) || { log_err "无法读取监听进程。"; return 1; }
  while read -r pid port host; do
    [[ "$pid" =~ ^[1-9][0-9]*$ && "$stopped" != *" $pid "* ]] || continue
    metro_command "$pid" || continue
    cwd=$(lsof -a -p "$pid" -d cwd -Fn | sed -n 's/^n//p') || continue
    [[ "$scope" == all || "$cwd" == "$(pwd -P)" ]] || continue
    status=$(curl -q -g --noproxy '*' -fs --max-time 2 --max-filesize 1024 "http://$host:$port/status") || continue
    [[ "$status" == packager-status:running ]] || continue
    # 探测期间原进程可能已退出，发信号前复核端口归属。
    lsof -nP -a -p "$pid" -u "$(id -u)" -iTCP:"$port" -sTCP:LISTEN -t >/dev/null || continue
    stopped="$stopped$pid "
    log_step "停止 Metro · $cwd · 端口 $port · PID $pid"
    if ! kill -TERM "$pid"; then failed=1; continue; fi
    for ((attempt=0; attempt<50; attempt++)); do
      kill -0 "$pid" 2>/dev/null || break
      sleep 0.1
    done
    if kill -0 "$pid" 2>/dev/null; then
      log_warn "PID $pid 未在 5 秒内退出，请检查启动终端。"
      failed=1
    else
      count=$((count+1))
    fi
  done <<< "$listeners"
  log_step "已停止 $count 个 Metro 服务。"
  return "$failed"
}
