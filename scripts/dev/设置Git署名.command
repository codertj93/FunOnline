#!/usr/bin/env bash
# 仅修正当前 FunOnline 仓库后续提交署名，保留邮箱、历史和其他仓库配置。
set -euo pipefail
cd "$(dirname "$0")/../.."
unset GIT_DIR GIT_WORK_TREE GIT_COMMON_DIR
if [[ ! -e .git || "$(git rev-parse --show-toplevel)" != "$(pwd -P)" ]]; then
  echo "未识别到独立的工程仓库，已停止。" >&2
  exit 1
fi
git config --local --replace-all user.name Jett
# 环境变量或 worktree 配置仍可能覆盖仓库设置，核对 Git 实际使用的两个身份。
for role in GIT_AUTHOR_IDENT GIT_COMMITTER_IDENT; do
  identity=$(git var "$role")
  if [[ "$identity" != "Jett <"* ]]; then
    echo "$role 仍有其他配置覆盖，请检查环境变量及工作树配置。" >&2
    exit 1
  fi
done
echo "已验证本仓库作者与提交者均为 Jett，邮箱与历史提交未变。"
