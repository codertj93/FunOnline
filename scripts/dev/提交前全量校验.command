#!/usr/bin/env bash
# 一键执行提交前全量质量门禁（TypeScript / ESLint / M0 单元测试 / Expo 依赖 / Doctor / README 链接 / 敏感文件 / 蒲公英分发）

source "$(cd "$(dirname "$0")" && pwd)/_env.sh"

log_title "FunOnline · 提交前全量质量校验"
ensure_deps

run_gate() {
  local label="$1"
  shift
  log_step "$label"
  "$@"
}

set +e
(
  set -e
  run_gate "1/8 TypeScript strict 类型检查" npm run check
  run_gate "2/8 ESLint 规范检查" npm run lint
  run_gate "3/8 M0 契约、SQLite 与单元测试（verify:m0）" npm run verify:m0
  run_gate "4/8 Expo SDK 依赖一致性检查" env CI=1 npx expo install --check
  run_gate "5/8 Expo 项目体检（expo-doctor）" npx --yes expo-doctor
  run_gate "6/8 README.md 相对链接与截图完整性检查" python3 -c '
import os, re
with open("README.md", encoding="utf-8") as f:
    text = f.read()
links = re.findall(r"(?:src=\"([^\"]+)\"|\]\(([^)#]+)\))", text)
missing = [t for a, b in links for t in [a or b] if not t.startswith(("http://", "https://", "mailto:")) and not os.path.exists(t)]
assert not missing, f"README 存在失效链接: {missing}"
print("README 全部相对路径与截图有效")
'
  run_gate "7/8 敏感文件与禁止入库路径审计" bash -c '
BAD=$(git ls-files --cached --others --exclude-standard | grep -E "(^node_modules/|^ios/|^android/|^\.expo/|\.DS_Store$|\.env($|\.)|\.(db|sqlite|sqlite3|p12|p8|pem|key|jks|keystore|mobileprovision|ipa|apk|aab)$)" || true)
if [ -n "$BAD" ]; then
  echo "检测到禁止入库文件:"
  echo "$BAD"
  exit 1
fi
echo "未检测到敏感文件或构建产物泄漏"
'
  run_gate "8/8 最新 Android APK 与蒲公英分发核验" python3 scripts/verify_distribution.py
)
STATUS=$?
set -e

pause_exit "$STATUS"
