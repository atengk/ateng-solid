#!/usr/bin/env bash
# ==============================================================================
# ateng-solid 脚手架脱壳定制统一入口（外层 Bash 薄壳，内核为零依赖 Node 22+ ESM）
#
# @author Ateng
# @since 2026-11-29
# ==============================================================================

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ENGINE_ENTRY="$SCRIPT_DIR/customize/index.mjs"

if [[ ! -f "$ENGINE_ENTRY" ]]; then
  printf "[ERROR] 未找到定制引擎入口: %s\n" "$ENGINE_ENTRY" >&2
  exit 1
fi

if ! command -v node >/dev/null 2>&1; then
  printf "[ERROR] 本工具需要 Node.js >= 22 运行定制引擎。\n" >&2
  printf "若当前纯后端主机未安装 Node.js，可使用容器零安装执行：\n" >&2
  printf "  docker run --rm -v \"\$PWD:/work\" -w /work node:22-alpine node scripts/customize/index.mjs %s\n" "$*" >&2
  exit 1
fi

NODE_MAJOR="$(node -p "process.versions.node.split('.')[0]" 2>/dev/null || echo 0)"
if [[ "$NODE_MAJOR" -lt 22 ]]; then
  printf "[ERROR] 当前 Node.js 版本过低 (%s)，要求 >= 22。\n" "$(node -v)" >&2
  printf "可使用容器执行：\n" >&2
  printf "  docker run --rm -v \"\$PWD:/work\" -w /work node:22-alpine node scripts/customize/index.mjs %s\n" "$*" >&2
  exit 1
fi

exec node "$ENGINE_ENTRY" "$@"
