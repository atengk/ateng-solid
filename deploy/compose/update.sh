#!/usr/bin/env bash
# ==============================================================================
# ateng-solid 全栈容器服务无感更新脚本（可独立放置于服务器部署目录运行）
#
# 用法:
#   ./update.sh [目标] [--mode monolith|cloud] [--wait-timeout <秒>] [--no-prune]
#
# 目标说明:
#   all             更新当前模式下的全部服务（默认）
#   backend|server  更新后端服务（monolith -> server；cloud -> system auth gateway）
#   system|auth|gateway  仅 cloud 模式下更新单个微服务壳
#   admin-web       仅更新自研管理端容器
#   admin-web-vben  仅更新 VBen 管理端容器
#
# @author Ateng
# @since 2026-12-01
# ==============================================================================

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

TARGET="all"
TARGET_SET=false
MODE=""
WAIT_TIMEOUT=180
NO_PRUNE=false

log_info() { printf "[INFO] %s\n" "$1"; }
log_ok() { printf "[OK] %s\n" "$1"; }
log_err() { printf "[ERROR] %s\n" "$1" >&2; }

show_help() {
  cat <<'EOF'
用法: ./update.sh [目标] [选项]

目标:
  all                 更新当前模式全部服务（默认）
  backend | server    更新后端（monolith 更新 server；cloud 按序更新 system -> auth -> gateway）
  system              仅更新 ateng-solid-cloud-system（仅 cloud 模式）
  auth                仅更新 ateng-solid-cloud-auth（仅 cloud 模式）
  gateway             仅更新 ateng-solid-cloud-gateway（仅 cloud 模式）
  admin-web           仅更新自研管理端容器
  admin-web-vben      仅更新 VBen 管理端容器

选项:
  --mode <模式>       指定部署模式：monolith | cloud（默认读取 .env 中的 DEPLOY_MODE，缺省为 monolith）
  --wait-timeout <秒> 等待容器健康就绪超时秒数（默认 180）
  --no-prune          跳过更新后的悬空镜像清理
  -h, --help          显示本帮助信息
EOF
}

read_env_value() {
  local key="$1"
  local file="$2"
  local line
  line="$(grep -E "^[[:space:]]*${key}=" "${file}" | tail -n 1 || true)"
  if [[ -z "${line}" ]]; then
    return 0
  fi
  line="${line#*=}"
  line="${line%$'\r'}"
  line="$(printf '%s' "${line}" | sed -E "s/^[[:space:]]+//; s/[[:space:]]+$//; s/^\"(.*)\"$/\1/; s/^'(.*)'$/\1/")"
  printf '%s' "${line}"
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --mode)
      [[ $# -ge 2 ]] || { log_err "--mode 缺少参数值"; exit 1; }
      MODE="$2"
      shift 2
      ;;
    --mode=*)
      MODE="${1#*=}"
      shift
      ;;
    --wait-timeout)
      [[ $# -ge 2 ]] || { log_err "--wait-timeout 缺少参数值"; exit 1; }
      WAIT_TIMEOUT="$2"
      shift 2
      ;;
    --wait-timeout=*)
      WAIT_TIMEOUT="${1#*=}"
      shift
      ;;
    --no-prune)
      NO_PRUNE=true
      shift
      ;;
    -h|--help)
      show_help
      exit 0
      ;;
    -*)
      log_err "未知选项：$1"
      show_help >&2
      exit 1
      ;;
    *)
      if [[ "${TARGET_SET}" == true ]]; then
        log_err "仅支持指定单个目标，多余参数：$1"
        exit 1
      fi
      TARGET="$1"
      TARGET_SET=true
      shift
      ;;
  esac
done

if ! [[ "${WAIT_TIMEOUT}" =~ ^[0-9]+$ ]] || [[ "${WAIT_TIMEOUT}" -le 0 ]]; then
  log_err "--wait-timeout 必须为正整数秒：${WAIT_TIMEOUT}"
  exit 1
fi

cd "${SCRIPT_DIR}"

if [[ ! -f ".env" ]]; then
  log_err "未找到 ${SCRIPT_DIR}/.env，请先执行：cp .env.example .env 并填写实际配置"
  exit 1
fi

if [[ -z "${MODE}" ]]; then
  MODE="$(read_env_value "DEPLOY_MODE" ".env")"
  MODE="${MODE:-monolith}"
fi

case "${MODE}" in
  monolith)
    COMPOSE_FILE="compose.yaml"
    ;;
  cloud)
    COMPOSE_FILE="compose.cloud.yaml"
    ;;
  *)
    log_err "不支持的 DEPLOY_MODE=${MODE}（可选：monolith | cloud）"
    exit 1
    ;;
esac

if [[ ! -f "${COMPOSE_FILE}" ]]; then
  log_err "未找到编排文件：${SCRIPT_DIR}/${COMPOSE_FILE}"
  exit 1
fi

SERVICES=()
case "${TARGET}" in
  all)
    ;;
  backend|server)
    if [[ "${MODE}" == "monolith" ]]; then
      SERVICES=(server)
    else
      SERVICES=(system auth gateway)
    fi
    ;;
  system|auth|gateway)
    if [[ "${MODE}" != "cloud" ]]; then
      log_err "目标 ${TARGET} 仅适用于 cloud 模式，请传入 --mode cloud 或设置 DEPLOY_MODE=cloud"
      exit 1
    fi
    SERVICES=("${TARGET}")
    ;;
  admin-web|admin-web-vben)
    SERVICES=("${TARGET}")
    ;;
  *)
    log_err "不支持的更新目标：${TARGET}"
    show_help >&2
    exit 1
    ;;
esac

log_info "部署目录：${SCRIPT_DIR} | 模式：${MODE} (${COMPOSE_FILE}) | 目标：${TARGET}"

log_info "[1/3] 拉取最新容器镜像..."
if [[ "${TARGET}" == "all" ]]; then
  docker compose -f "${COMPOSE_FILE}" pull
else
  docker compose -f "${COMPOSE_FILE}" pull "${SERVICES[@]}"
fi

log_info "[2/3] 重建并等待目标容器健康就绪..."
if [[ "${TARGET}" == "all" ]]; then
  docker compose -f "${COMPOSE_FILE}" up -d --remove-orphans --wait --wait-timeout "${WAIT_TIMEOUT}"
else
  for svc in "${SERVICES[@]}"; do
    log_info "正在更新服务：${svc}"
    docker compose -f "${COMPOSE_FILE}" up -d --no-deps --wait --wait-timeout "${WAIT_TIMEOUT}" "${svc}"
  done
fi

if [[ "${NO_PRUNE}" == false ]]; then
  log_info "[3/3] 清理悬空镜像缓存..."
  docker image prune -f >/dev/null
else
  log_info "[3/3] 已跳过镜像清理 (--no-prune)"
fi

log_ok "更新完成，当前容器状态："
docker compose -f "${COMPOSE_FILE}" ps
