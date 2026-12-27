#!/usr/bin/env bash
# 发布脚本：由 .github/workflows/publish.yml 在生成步骤之后调用，也可在本地临时仓库中直接测试。
# 提交信息遵循 specs/git-commit.spec.md：type 英文、project 为 MyBookmarks、subject 中文祈使句、总长 ≤72 字符，
# 末尾保留 CI 跳过标记 [skip ci]（GITHUB_TOKEN 推送本身也不会递归触发 workflow）。
# 用法：bash .github/scripts/publish.sh <生成器退出码 0|1>
#   - 0（成功）：主分支提交 dist/ 全部变化；gh-pages 根目录与 dist/ 全量一致
#   - 1（FATAL）：主分支与 gh-pages 仅更新 dist/data/meta.js 与 dist/data/logs.js；
#                 若远端尚无 gh-pages 分支，则用当前 dist 初始化（PUB-08）
set -euo pipefail

status="${1:-}"
if [[ "$status" != "0" && "$status" != "1" ]]; then
  echo "用法：publish.sh <生成器退出码 0|1>（收到：${status:-空}）" >&2
  exit 2
fi

MAIN_BRANCH="${MAIN_BRANCH:-main}"
GH_BRANCH="${GH_BRANCH:-gh-pages}"
REMOTE="${REMOTE:-origin}"

if [[ ! -f dist/data/meta.js || ! -f dist/data/logs.js ]]; then
  echo "缺少 dist/data/meta.js 或 dist/data/logs.js，无法发布" >&2
  exit 1
fi

echo "==> 生成结果：$([[ "$status" == "0" ]] && echo '成功' || echo 'FATAL')（退出码 $status）"

# 1) 主分支：成功提交 dist/ 全部变化；FATAL 仅提交 meta.js 与 logs.js
if [[ "$status" == "0" ]]; then
  git add -A dist
  main_message="chore(MyBookmarks.dist): 更新生成的站点产物 [skip ci]"
else
  git add -- dist/data/meta.js dist/data/logs.js
  main_message="chore(MyBookmarks.dist): 记录 FATAL 生成尝试 [skip ci]"
fi

if git diff --cached --quiet; then
  echo "主分支 ${MAIN_BRANCH} 的 dist 无变化，跳过提交"
else
  git commit -m "$main_message"
  git push "$REMOTE" "HEAD:refs/heads/${MAIN_BRANCH}"
fi

# 2) gh-pages 同步
parent_dir="$(mktemp -d)"
gh_dir="${parent_dir}/site"
cleanup() {
  git worktree remove --force "$gh_dir" >/dev/null 2>&1 || true
  rm -rf "$parent_dir" >/dev/null 2>&1 || true
}
trap cleanup EXIT

has_gh=false
if git ls-remote --exit-code --heads "$REMOTE" "$GH_BRANCH" >/dev/null 2>&1; then
  has_gh=true
  git fetch "$REMOTE" "$GH_BRANCH"
  git worktree add -B "$GH_BRANCH" "$gh_dir" FETCH_HEAD >/dev/null
else
  echo "远端不存在 ${GH_BRANCH} 分支：初始化该分支（PUB-08）"
  git worktree add --detach "$gh_dir" HEAD >/dev/null
  git -C "$gh_dir" checkout --orphan "$GH_BRANCH" >/dev/null
fi

if [[ "$status" == "0" || "$has_gh" == "false" ]]; then
  # 成功：gh-pages 根目录与最新 dist 一致；首次初始化：写入当前 dist（含缺失兜底生成的常驻页面与数据）
  # 仅在这两种情况下清空工作树与索引，保证全量同步
  find "$gh_dir" -mindepth 1 -maxdepth 1 ! -name .git -exec rm -rf {} +
  git -C "$gh_dir" rm -rf --cached --ignore-unmatch . >/dev/null 2>&1 || true
  cp -a dist/. "$gh_dir/"
  git -C "$gh_dir" add -A
  if [[ "$status" == "0" ]]; then
    gh_message="chore(MyBookmarks.publish): 全量同步站点到 gh-pages [skip ci]"
  else
    gh_message="chore(MyBookmarks.publish): 初始化 gh-pages 失败状态 [skip ci]"
  fi
else
  # 非首次 FATAL：保留 gh-pages 现有文件，仅更新 meta.js 与 logs.js（保留上次成功的页面与书签数据）
  mkdir -p "$gh_dir/data"
  cp dist/data/meta.js "$gh_dir/data/meta.js"
  cp dist/data/logs.js "$gh_dir/data/logs.js"
  git -C "$gh_dir" add -- data/meta.js data/logs.js
  gh_message="chore(MyBookmarks.publish): 更新 gh-pages 失败状态数据 [skip ci]"
fi

if git -C "$gh_dir" diff --cached --quiet; then
  echo "${GH_BRANCH} 无变化，跳过提交"
else
  git -C "$gh_dir" commit -m "$gh_message"
  git -C "$gh_dir" push "$REMOTE" "HEAD:refs/heads/${GH_BRANCH}"
fi
