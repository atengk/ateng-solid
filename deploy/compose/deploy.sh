#!/usr/bin/env bash
# ==============================================================================
# ateng-solid 全栈容器全生命周期管理脚本（可独立放置于服务器部署目录运行）
#
# 支持子命令:
#   start   [目标]    启动服务（不拉取镜像；按 .env 的 DEPLOY_MODE 或 --mode）
#   stop    [目标]    停止运行中的容器（保留容器与数据卷）
#   restart [目标]    重启服务并等待容器健康就绪
#   down              停止并清理所有应用容器与默认网络（默认保留数据卷）
#   update  [目标]    拉取最新镜像、滚动重建并等待健康，默认清理悬空镜像
#   switch  <模式>    安全切换模式（monolith <-> cloud），自动清理对端端口占用
#   status  [目标]    查看配置模式、实时活跃模式与各容器健康状态
#   logs    [目标]    查看容器日志（支持 -f / -n）
#   pull    [目标]    仅拉取最新镜像
#   prune             清理悬空 Docker 镜像缓存
#   help              显示完整帮助说明（无参数或 -h/--help 时默认输出）
#
# @author Ateng
# @since 2026-12-02
# ==============================================================================

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

ACTION=""
TARGET="all"
TARGET_SET=false
MODE=""
MODE_SET=false
WAIT_TIMEOUT="${DEPLOY_WAIT_TIMEOUT:-240}"
NO_PRUNE=false
PERSIST=false
SWITCH_PULL=false
REMOVE_VOLUMES=false
FOLLOW=false
LOG_LINES=100

log_info() { printf "[INFO] %s\n" "$1"; }
log_ok() { printf "[OK] %s\n" "$1"; }
log_warn() { printf "[WARN] %s\n" "$1"; }
log_err() { printf "[ERROR] %s\n" "$1" >&2; }

show_help() {
  cat <<'EOF'
用法: ./deploy.sh <命令> [目标|模式] [选项]

生命周期命令:
  start   [目标]      启动目标服务（默认按 .env 的 DEPLOY_MODE，缺省为 monolith）
  stop    [目标]      停止目标服务（自动探测当前活跃模式，保留容器与数据卷）
  restart [目标]      重启目标服务并等待健康就绪
  down                停止并移除当前及对端残留应用容器与网络（默认保留卷）
  update  [目标]      拉取最新镜像、滚动重建并等待健康（默认清理悬空镜像）
  switch  <monolith|cloud>
                      安全切换部署模式（释放 28100 端口并联动重建双前端上游；
                      默认仅切换运行态不改 .env，传 --persist 才持久化）
  status  [目标]      显示默认/活跃模式及容器运行状态
  logs    [目标]      查看服务日志（默认最近 100 行）
  pull    [目标]      仅拉取目标镜像
  prune               清理悬空镜像缓存 (docker image prune -f)
  help                显示本帮助信息

目标 (默认 all):
  all                 当前模式全部已激活服务（后端 + 双管理端；启用 COMPOSE_PROFILES=portal 时含门户）
  backend | server    后端服务（monolith -> server；cloud -> system auth gateway）
  system              仅 ateng-solid-cloud-system（仅 cloud 模式）
  auth                仅 ateng-solid-cloud-auth（仅 cloud 模式）
  gateway             仅 ateng-solid-cloud-gateway（仅 cloud 模式）
  admin-web           仅自研管理端容器
  admin-web-vben      仅 VBen 管理端容器
  portal-web          仅对外企业官网门户容器（需在 .env 开启 COMPOSE_PROFILES=portal）

常用选项:
  --mode <模式>       显式指定部署模式：monolith | cloud
  --wait-timeout <秒> 等待容器健康就绪超时秒数（默认 240，可用 DEPLOY_WAIT_TIMEOUT 覆写）
  --no-prune          update 时跳过悬空镜像清理
  --pull              switch 时先拉取目标模式最新镜像
  --persist           switch 时同步将 DEPLOY_MODE 写回 .env
  --volumes, -v       down 时一并删除持久化命名卷（谨慎使用）
  -f, --follow        logs 时持续跟踪日志输出
  -n, --lines <行数>  logs 输出行数（默认 100）
  -h, --help          显示本帮助信息

示例:
  ./deploy.sh status
  ./deploy.sh start
  ./deploy.sh update backend
  ./deploy.sh update portal-web
  ./deploy.sh switch cloud --pull
  ./deploy.sh switch monolith --persist
  ./deploy.sh logs -f -n 200 gateway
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

compose_file_for_mode() {
  case "$1" in
    monolith) printf 'compose.yaml' ;;
    cloud) printf 'compose.cloud.yaml' ;;
    *) return 1 ;;
  esac
}

is_compose_service_running() {
  local file="$1"
  shift
  [[ -f "${file}" ]] || return 1
  local cids cid status
  cids="$(docker compose -f "${file}" ps -q "$@" 2>/dev/null || true)"
  [[ -n "${cids}" ]] || return 1
  while IFS= read -r cid; do
    [[ -n "${cid}" ]] || continue
    status="$(docker inspect --format '{{.State.Status}}' "${cid}" 2>/dev/null || true)"
    if [[ "${status}" == "running" || "${status}" == "restarting" ]]; then
      return 0
    fi
  done <<< "${cids}"
  return 1
}

detect_active_mode() {
  local mono_up=false cloud_up=false
  if is_compose_service_running "compose.yaml" server; then
    mono_up=true
  fi
  if is_compose_service_running "compose.cloud.yaml" system auth gateway; then
    cloud_up=true
  fi

  if [[ "${mono_up}" == true && "${cloud_up}" == true ]]; then
    printf 'mixed'
    return 0
  fi
  if [[ "${cloud_up}" == true ]]; then
    printf 'cloud'
    return 0
  fi
  if [[ "${mono_up}" == true ]]; then
    printf 'monolith'
    return 0
  fi

  local cid upstream=""
  for cname in ateng-solid-admin-web ateng-solid-admin-web-vben ateng-solid-portal-web; do
    cid="$(docker ps -q --filter "name=^/${cname}$" --filter "status=running" 2>/dev/null || true)"
    if [[ -n "${cid}" ]]; then
      upstream="$(docker inspect --format '{{range .Config.Env}}{{println .}}{{end}}' "${cid}" 2>/dev/null | grep -E '^API_UPSTREAM=' | head -n 1 || true)"
      if [[ "${upstream}" == *"gateway:"* ]]; then
        printf 'cloud'
        return 0
      elif [[ "${upstream}" == *"server:"* ]]; then
        printf 'monolith'
        return 0
      fi
    fi
  done

  printf 'stopped'
}

persist_deploy_mode() {
  local target_mode="$1"
  local env_file="${SCRIPT_DIR}/.env"
  local tmp_file mode_perm
  tmp_file="$(mktemp "${SCRIPT_DIR}/.env.tmp.XXXXXX")"
  trap 'rm -f "${tmp_file}"' RETURN

  mode_perm="$(stat -c '%a' "${env_file}" 2>/dev/null || echo 600)"
  if grep -qE '^[[:space:]]*DEPLOY_MODE=' "${env_file}"; then
    awk -v m="${target_mode}" '
      {
        sub(/\r$/, "")
        if ($0 ~ /^[[:space:]]*DEPLOY_MODE=/) {
          print "DEPLOY_MODE=" m
        } else {
          print $0
        }
      }
    ' "${env_file}" > "${tmp_file}"
  else
    {
      tr -d '\r' < "${env_file}"
      printf '\nDEPLOY_MODE=%s\n' "${target_mode}"
    } > "${tmp_file}"
  fi
  chmod "${mode_perm}" "${tmp_file}" 2>/dev/null || chmod 600 "${tmp_file}"
  mv "${tmp_file}" "${env_file}"
  trap - RETURN
  log_ok "已持久化更新 ${env_file} 中的 DEPLOY_MODE=${target_mode}"
}

stop_opposite_mode_backend() {
  case "${TARGET}" in
    all|backend|server|gateway)
      ;;
    *)
      return 0
      ;;
  esac

  local opposite_file=""
  local opposite_services=()
  if [[ "${MODE}" == "cloud" ]]; then
    opposite_file="compose.yaml"
    opposite_services=(server)
  else
    opposite_file="compose.cloud.yaml"
    opposite_services=(gateway auth system)
  fi

  [[ -f "${opposite_file}" ]] || return 0

  local existing_ids
  existing_ids="$(docker compose -f "${opposite_file}" ps -aq "${opposite_services[@]}" 2>/dev/null || true)"
  if [[ -n "${existing_ids}" ]]; then
    log_info "检测到对端模式残留容器，正在停止并清理以释放共享端口 28100..."
    docker compose -f "${opposite_file}" rm -sf "${opposite_services[@]}"
    if [[ "${TARGET}" != "all" ]]; then
      log_warn "跨模式单端操作后前端 API_UPSTREAM 仍可能指向旧后端，建议执行 ./deploy.sh switch ${MODE} 或 ./deploy.sh update all --mode ${MODE}"
    fi
  fi
}

cleanup_detached_network_containers() {
  local cids=""
  if [[ "${TARGET}" == "all" ]]; then
    cids="$(docker compose -f "${COMPOSE_FILE}" ps -aq 2>/dev/null || true)"
  else
    cids="$(docker compose -f "${COMPOSE_FILE}" ps -aq "${SERVICES[@]}" 2>/dev/null || true)"
  fi
  [[ -n "${cids}" ]] || return 0

  local cid meta net_mode net_count cname
  while IFS= read -r cid; do
    [[ -n "${cid}" ]] || continue
    meta="$(docker inspect --format '{{.HostConfig.NetworkMode}}|{{len .NetworkSettings.Networks}}|{{.Name}}' "${cid}" 2>/dev/null || true)"
    IFS='|' read -r net_mode net_count cname <<< "${meta}"
    if [[ -n "${net_mode}" && "${net_mode}" != "none" && "${net_mode}" != "host" && "${net_mode}" != container:* && "${net_count:-0}" == "0" ]]; then
      log_info "检测到残缺无网络容器 ${cname#/} (NetworkMode=${net_mode}, Networks=0)，正在强制移除以便重建..."
      docker rm -f "${cid}" >/dev/null
    fi
  done <<< "${cids}"
}

resolve_services() {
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
        log_err "目标 ${TARGET} 仅适用于 cloud 模式（请切换 cloud 模式或传入 --mode cloud）"
        exit 1
      fi
      SERVICES=("${TARGET}")
      ;;
    admin-web|admin-web-vben|portal-web)
      SERVICES=("${TARGET}")
      ;;
    *)
      log_err "不支持的目标：${TARGET}"
      show_help >&2
      exit 1
      ;;
  esac
}

# 合并解析当前环境与 .env 中的 COMPOSE_PROFILES，精确匹配 portal Profile（兼容逗号、空白与引号）
is_portal_profile_active() {
  local raw_profiles=""
  if [[ -n "${COMPOSE_PROFILES:-}" ]]; then
    raw_profiles="${COMPOSE_PROFILES}"
  fi
  if [[ -f "${SCRIPT_DIR}/.env" ]]; then
    local env_profiles=""
    env_profiles="$(read_env_value "COMPOSE_PROFILES" "${SCRIPT_DIR}/.env")"
    if [[ -n "${env_profiles}" ]]; then
      if [[ -n "${raw_profiles}" ]]; then
        raw_profiles="${raw_profiles},${env_profiles}"
      else
        raw_profiles="${env_profiles}"
      fi
    fi
  fi
  [[ -n "${raw_profiles}" ]] || return 1

  local item trimmed
  local -a profile_items=()
  IFS=',' read -r -a profile_items <<< "${raw_profiles}"
  for item in "${profile_items[@]}"; do
    trimmed="$(printf '%s' "${item}" | sed -E "s/^[[:space:]]+//; s/[[:space:]]+$//; s/^\"(.*)\"$/\1/; s/^'(.*)'$/\1/")"
    if [[ "${trimmed}" == "portal" ]]; then
      return 0
    fi
  done
  return 1
}

is_portal_container_running() {
  local cid="" status=""
  cid="$(docker ps -aq --filter "name=^/ateng-solid-portal-web$" 2>/dev/null | head -n 1 || true)"
  [[ -n "${cid}" ]] || return 1
  status="$(docker inspect --format '{{.State.Status}}' "${cid}" 2>/dev/null || true)"
  [[ "${status}" == "running" || "${status}" == "restarting" ]]
}

# 分级门户 Profile 守卫：规避 docker compose up/pull <service> 绕过 profiles: ["portal"] 误拉起未启用容器
enforce_portal_profile_guard() {
  [[ "${TARGET}" == "portal-web" ]] || return 0
  if is_portal_profile_active; then
    return 0
  fi

  case "${ACTION}" in
    update)
      if ! is_portal_container_running; then
        log_info "当前环境未启用 portal Profile (COMPOSE_PROFILES 不含 portal)，已静默跳过 portal-web 更新"
        exit 0
      fi
      log_warn "检测到宿主机存在运行中的 ateng-solid-portal-web 容器，但 COMPOSE_PROFILES 未包含 portal；建议在 .env 补齐 COMPOSE_PROFILES=portal"
      ;;
    start|restart|pull)
      log_err "当前环境未启用 portal Profile（COMPOSE_PROFILES 不含 portal），已拦截 ${ACTION} portal-web。"
      log_err "如需启用门户容器，请在 ${SCRIPT_DIR}/.env 中配置：COMPOSE_PROFILES=portal 与 SOLID_EXT_PORTAL_ENABLED=true（多 Profile 用逗号分隔，如 COMPOSE_PROFILES=document-convert,portal）。"
      exit 1
      ;;
  esac
}

if [[ $# -eq 0 ]]; then
  show_help
  exit 0
fi

while [[ $# -gt 0 ]]; do
  case "$1" in
    --mode)
      [[ $# -ge 2 ]] || { log_err "--mode 缺少参数值"; exit 1; }
      MODE="$2"
      MODE_SET=true
      shift 2
      ;;
    --mode=*)
      MODE="${1#*=}"
      MODE_SET=true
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
    --persist)
      PERSIST=true
      shift
      ;;
    --pull)
      SWITCH_PULL=true
      shift
      ;;
    --volumes|-v)
      REMOVE_VOLUMES=true
      shift
      ;;
    -f|--follow)
      FOLLOW=true
      shift
      ;;
    -n|--lines)
      [[ $# -ge 2 ]] || { log_err "$1 缺少行数参数"; exit 1; }
      LOG_LINES="$2"
      shift 2
      ;;
    --lines=*)
      LOG_LINES="${1#*=}"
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
      if [[ -z "${ACTION}" ]]; then
        ACTION="$1"
      elif [[ "${TARGET_SET}" == false ]]; then
        TARGET="$1"
        TARGET_SET=true
      else
        log_err "多余的位置参数：$1"
        show_help >&2
        exit 1
      fi
      shift
      ;;
  esac
done

case "${ACTION}" in
  help|"")
    show_help
    exit 0
    ;;
  start|stop|restart|down|update|switch|status|logs|pull|prune)
    ;;
  *)
    log_err "未知命令：${ACTION}"
    show_help >&2
    exit 1
    ;;
esac

if ! [[ "${WAIT_TIMEOUT}" =~ ^[0-9]+$ ]] || [[ "${WAIT_TIMEOUT}" -le 0 ]]; then
  log_err "--wait-timeout 必须为正整数秒：${WAIT_TIMEOUT}"
  exit 1
fi

if ! [[ "${LOG_LINES}" =~ ^[0-9]+$ ]] || [[ "${LOG_LINES}" -le 0 ]]; then
  log_err "--lines 必须为正整数：${LOG_LINES}"
  exit 1
fi

cd "${SCRIPT_DIR}"

if [[ "${ACTION}" == "prune" ]]; then
  if [[ "${TARGET_SET}" == true ]]; then
    log_err "prune 命令不接受目标参数：${TARGET}"
    exit 1
  fi
  log_info "正在清理悬空 Docker 镜像缓存..."
  docker image prune -f
  log_ok "镜像清理完成。"
  exit 0
fi

if [[ ! -f ".env" ]]; then
  log_err "未找到 ${SCRIPT_DIR}/.env，请先执行：cp .env.example .env 并填写实际配置"
  exit 1
fi

DEFAULT_MODE="$(read_env_value "DEPLOY_MODE" ".env")"
DEFAULT_MODE="${DEFAULT_MODE:-monolith}"
ACTIVE_MODE="$(detect_active_mode)"

if [[ "${ACTION}" == "switch" ]]; then
  if [[ "${TARGET_SET}" == false ]]; then
    log_err "switch 命令必须指定目标模式：monolith 或 cloud"
    exit 1
  fi
  if [[ "${TARGET}" != "monolith" && "${TARGET}" != "cloud" ]]; then
    log_err "switch 仅支持切换为 monolith 或 cloud，收到：${TARGET}"
    exit 1
  fi
  if [[ "${MODE_SET}" == true && "${MODE}" != "${TARGET}" ]]; then
    log_err "switch 目标模式 (${TARGET}) 与 --mode (${MODE}) 冲突"
    exit 1
  fi
  MODE="${TARGET}"
  TARGET="all"
else
  if [[ "${MODE_SET}" == false ]]; then
    case "${ACTION}" in
      stop|restart|status|logs)
        if [[ "${ACTION}" == "logs" && ( "${TARGET}" == "system" || "${TARGET}" == "auth" || "${TARGET}" == "gateway" ) ]]; then
          MODE="cloud"
        elif [[ "${ACTIVE_MODE}" == "monolith" || "${ACTIVE_MODE}" == "cloud" ]]; then
          MODE="${ACTIVE_MODE}"
        else
          MODE="${DEFAULT_MODE}"
        fi
        ;;
      *)
        MODE="${DEFAULT_MODE}"
        ;;
    esac
  fi
fi

if ! COMPOSE_FILE="$(compose_file_for_mode "${MODE}")"; then
  log_err "不支持的部署模式：${MODE}（可选：monolith | cloud）"
  exit 1
fi

if [[ ! -f "${COMPOSE_FILE}" ]]; then
  log_err "未找到编排文件：${SCRIPT_DIR}/${COMPOSE_FILE}"
  exit 1
fi

if [[ "${ACTION}" == "down" && "${TARGET_SET}" == true ]]; then
  log_err "down 命令面向全栈清理，不接受单服务目标参数：${TARGET}"
  exit 1
fi

resolve_services
enforce_portal_profile_guard

case "${ACTION}" in
  start)
    log_info "部署目录：${SCRIPT_DIR} | 模式：${MODE} (${COMPOSE_FILE}) | 动作：start | 目标：${TARGET}"
    stop_opposite_mode_backend
    cleanup_detached_network_containers
    if [[ "${TARGET}" == "all" ]]; then
      docker compose -f "${COMPOSE_FILE}" up -d --remove-orphans --wait --wait-timeout "${WAIT_TIMEOUT}"
    else
      for svc in "${SERVICES[@]}"; do
        log_info "正在启动服务：${svc}"
        docker compose -f "${COMPOSE_FILE}" up -d --no-deps --wait --wait-timeout "${WAIT_TIMEOUT}" "${svc}"
      done
    fi
    log_ok "启动完成，当前容器状态："
    docker compose -f "${COMPOSE_FILE}" ps
    ;;

  stop)
    log_info "部署目录：${SCRIPT_DIR} | 模式：${MODE} (${COMPOSE_FILE}) | 动作：stop | 目标：${TARGET}"
    if [[ "${TARGET}" == "all" ]]; then
      docker compose -f "${COMPOSE_FILE}" stop
    else
      docker compose -f "${COMPOSE_FILE}" stop "${SERVICES[@]}"
    fi
    log_ok "已停止目标服务。"
    ;;

  restart)
    log_info "部署目录：${SCRIPT_DIR} | 模式：${MODE} (${COMPOSE_FILE}) | 动作：restart | 目标：${TARGET}"
    stop_opposite_mode_backend
    cleanup_detached_network_containers
    if [[ "${TARGET}" == "all" ]]; then
      if [[ -n "$(docker compose -f "${COMPOSE_FILE}" ps -q 2>/dev/null || true)" ]]; then
        docker compose -f "${COMPOSE_FILE}" restart
      fi
      docker compose -f "${COMPOSE_FILE}" up -d --no-recreate --remove-orphans --wait --wait-timeout "${WAIT_TIMEOUT}"
    else
      for svc in "${SERVICES[@]}"; do
        if [[ -n "$(docker compose -f "${COMPOSE_FILE}" ps -q "${svc}" 2>/dev/null || true)" ]]; then
          log_info "正在重启服务：${svc}"
          docker compose -f "${COMPOSE_FILE}" restart "${svc}"
        fi
        docker compose -f "${COMPOSE_FILE}" up -d --no-recreate --no-deps --wait --wait-timeout "${WAIT_TIMEOUT}" "${svc}"
      done
    fi
    log_ok "重启完成并已健康就绪："
    docker compose -f "${COMPOSE_FILE}" ps
    ;;

  down)
    log_info "部署目录：${SCRIPT_DIR} | 模式：${MODE} (${COMPOSE_FILE}) | 动作：down | 清理卷：${REMOVE_VOLUMES}"
    stop_opposite_mode_backend
    down_args=(--remove-orphans)
    if [[ "${REMOVE_VOLUMES}" == true ]]; then
      down_args+=(--volumes)
    fi
    docker compose -f "${COMPOSE_FILE}" down "${down_args[@]}"
    log_ok "已停止并移除应用容器与默认网络。"
    ;;

  pull)
    log_info "部署目录：${SCRIPT_DIR} | 模式：${MODE} (${COMPOSE_FILE}) | 动作：pull | 目标：${TARGET}"
    if [[ "${TARGET}" == "all" ]]; then
      docker compose -f "${COMPOSE_FILE}" pull
    else
      docker compose -f "${COMPOSE_FILE}" pull "${SERVICES[@]}"
    fi
    log_ok "镜像拉取完成。"
    ;;

  update)
    log_info "部署目录：${SCRIPT_DIR} | 模式：${MODE} (${COMPOSE_FILE}) | 动作：update | 目标：${TARGET}"
    log_info "[1/3] 拉取最新容器镜像..."
    if [[ "${TARGET}" == "all" ]]; then
      docker compose -f "${COMPOSE_FILE}" pull
    else
      docker compose -f "${COMPOSE_FILE}" pull "${SERVICES[@]}"
    fi
    stop_opposite_mode_backend
    cleanup_detached_network_containers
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
    ;;

  switch)
    log_info "部署目录：${SCRIPT_DIR} | 切换模式：${ACTIVE_MODE} -> ${MODE} (${COMPOSE_FILE}) | 持久化(.env)：${PERSIST}"
    if [[ "${SWITCH_PULL}" == true ]]; then
      log_info "[1/3] 拉取 ${MODE} 模式最新镜像..."
      docker compose -f "${COMPOSE_FILE}" pull
    else
      log_info "[1/3] 复用本地缓存镜像（如需更新请追加 --pull）..."
    fi
    log_info "[2/3] 清理对端模式后端容器并重建 ${MODE} 全栈..."
    stop_opposite_mode_backend
    cleanup_detached_network_containers
    docker compose -f "${COMPOSE_FILE}" up -d --remove-orphans --wait --wait-timeout "${WAIT_TIMEOUT}"
    if [[ "${PERSIST}" == true ]]; then
      persist_deploy_mode "${MODE}"
    else
      log_info "提示：未修改 .env 中的 DEPLOY_MODE=${DEFAULT_MODE}（仅临时运行 ${MODE} 模式；如需持久化请传 --persist）"
    fi
    log_ok "[3/3] 已切换至 ${MODE} 模式并全部健康就绪："
    docker compose -f "${COMPOSE_FILE}" ps
    ;;

  status)
    printf "部署目录: %s\n" "${SCRIPT_DIR}"
    printf ".env 默认模式 (DEPLOY_MODE): %s\n" "${DEFAULT_MODE}"
    printf "当前实测活跃模式: %s\n" "${ACTIVE_MODE}"
    printf "当前展示编排: %s (%s)\n\n" "${MODE}" "${COMPOSE_FILE}"
    if [[ "${TARGET}" == "all" ]]; then
      docker compose -f "${COMPOSE_FILE}" ps
    else
      docker compose -f "${COMPOSE_FILE}" ps "${SERVICES[@]}"
    fi
    opp_file=""
    opp_services=()
    if [[ "${MODE}" == "cloud" ]]; then
      opp_file="compose.yaml"
      opp_services=(server)
    else
      opp_file="compose.cloud.yaml"
      opp_services=(gateway auth system)
    fi
    if [[ -f "${opp_file}" ]]; then
      opp_ids="$(docker compose -f "${opp_file}" ps -aq "${opp_services[@]}" 2>/dev/null || true)"
      if [[ -n "${opp_ids}" ]]; then
        printf "\n"
        log_warn "检测到对端模式 (${opp_file}) 存在以下残留容器："
        docker compose -f "${opp_file}" ps "${opp_services[@]}"
      fi
    fi
    ;;

  logs)
    log_args=(--tail "${LOG_LINES}")
    if [[ "${FOLLOW}" == true ]]; then
      log_args+=(-f)
    fi
    if [[ "${TARGET}" == "all" ]]; then
      docker compose -f "${COMPOSE_FILE}" logs "${log_args[@]}"
    else
      docker compose -f "${COMPOSE_FILE}" logs "${log_args[@]}" "${SERVICES[@]}"
    fi
    ;;
esac
