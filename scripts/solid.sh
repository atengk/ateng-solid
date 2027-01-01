#!/usr/bin/env bash
# ==============================================================================
# ateng-solid 全栈聚合工作区运行时管理脚本
#
# 统一编排本地开发联调与产物构建生命周期：
#   - server         支持单体 (monolith -> server.sh) 与微服务 (cloud -> cloud.sh) 双模式
#   - admin-web      统筹管理 ateng-solid-admin-web（Vite dev / preview / build）
#   - admin-web-vben 统筹管理 ateng-solid-admin-web-vben（VBen v5 Monorepo dev / preview / build）
#   - mp             统筹管理 ateng-solid-mp（UniApp 微信小程序 / H5 预览与构建）
#   - app            统筹管理 ateng-solid-app（Flutter Android/iOS 原生端静态巡检与离线构建）
#   - desktop        统筹管理 ateng-solid-desktop（Tauri v2 + React 19 双态混合：默认 Vite 28003 预览 / --native 原生窗口 / 8 步离线门禁）
#   - portal-web     统筹管理 ateng-solid-portal-web（React 19 + React Router v8 SSR 企业官网门户，默认端口 28004）
#
# 支持子命令：
#   start   [all|server|admin-web|admin-web-vben|mp|app|desktop|portal-web] [选项] [-- <单端运行参数...>]
#   stop    [all|server|admin-web|admin-web-vben|mp|app|desktop|portal-web] [--force]
#   restart [all|server|admin-web|admin-web-vben|mp|app|desktop|portal-web] [选项] [-- <单端运行参数...>]
#   status  [all|server|admin-web|admin-web-vben|mp|app|desktop|portal-web]
#   logs    [all|server|admin-web|admin-web-vben|mp|app|desktop|portal-web] [-f|--follow] [-n|--lines 100] [--error]
#   build   [all|server|admin-web|admin-web-vben|mp|app|desktop|portal-web] [--clean] [--with-tests] [--apk] [--frontend-only] [--bundle]
#   check   [all|server|admin-web|admin-web-vben|mp|app|desktop|portal-web] [选项]
#   test    [all|admin-web|admin-web-vben] [--smoke] [--suite <all|smoke|tenant|auth|cloud|ext-file|ext-notice|ext-openapi|ext-auth-otp|ext-job-local|ext-auth-social|ext-auth-mfa|ext-open-platform|ext-screen|ext-message|ext-task-center|ext-audit-diff|ext-sso-server|ext-workflow|ext-pay|ext-document|ext-i18n|ext-ai|ext-member|ext-mall|mp|app|ext-desktop|ext-workspace|desktop|ext-portal|portal|ext-job>] [--captcha <true|false|matrix>] [--tenant <true|false|matrix>] [--with-unit]
#   help    显示帮助说明（无子命令时默认执行）
#
# @author Ateng
# @since 2026-11-26
# ==============================================================================

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"

SERVER_DIR="$ROOT_DIR/ateng-solid-server"
SERVER_SCRIPT="$SERVER_DIR/scripts/server.sh"
CLOUD_SCRIPT="$SERVER_DIR/scripts/cloud.sh"
ADMIN_WEB_DIR="$ROOT_DIR/ateng-solid-admin-web"
ADMIN_WEB_VBEN_DIR="$ROOT_DIR/ateng-solid-admin-web-vben"
MP_DIR="$ROOT_DIR/ateng-solid-mp"
APP_DIR="$ROOT_DIR/ateng-solid-app"
DESKTOP_DIR="$ROOT_DIR/ateng-solid-desktop"
PORTAL_WEB_DIR="$ROOT_DIR/ateng-solid-portal-web"

LOG_DIR="${SOLID_LOG_DIR:-$ROOT_DIR/logs}"
PID_DIR="${SOLID_PID_DIR:-$ROOT_DIR/tmp/run}"

ACTION=""
TARGET=""

OPT_MODE="${SOLID_SERVER_MODE:-monolith}"
OPT_MODE_SET=false
OPT_WEB_VARIANT="${SOLID_WEB_TARGET:-admin-web}"
OPT_PROFILE="${SPRING_PROFILES_ACTIVE:-dev}"
OPT_SERVER_PORT=""
OPT_SERVER_PORT_SET=false
OPT_WEB_PORT=""
OPT_SINGLE_PORT=""
OPT_SINGLE_PORT_SET=false
OPT_ENV_FILE=""
OPT_JAR="${APP_JAR:-}"
OPT_JAR_SET=false
OPT_JVM_OPTS="${JAVA_OPTS:-}"
OPT_JVM_OPTS_SET=false
OPT_SERVER_ARGS="${SOLID_APP_ARGS:-}"
OPT_SERVER_ARGS_SET=false
OPT_WEB_ARGS="${SOLID_WEB_ARGS:-}"
OPT_WEB_ARGS_SET=false
TRAILING_ARGS=()
RESOLVED_WEB_ARGS_ARR=()
LOG_STREAM_PIDS=()
LOG_STREAM_WINPIDS=()
OPT_BUILD=false
OPT_CLEAN=false
OPT_WITH_TESTS=false
OPT_APK=false
OPT_NATIVE=false
OPT_BUNDLE=false
OPT_FRONTEND_ONLY=false
OPT_PREVIEW=false
OPT_FG=false
OPT_FORCE=false
OPT_SKIP_ENV_CHECK=false
OPT_START_TIMEOUT=""
OPT_STOP_TIMEOUT=25
OPT_FOLLOW=false
OPT_LINES=100
OPT_ERROR_LOG=false
OPT_TEST_SMOKE=false
OPT_TEST_WITH_UNIT=false
OPT_TEST_BROWSER=""
OPT_TEST_ALLOW_REMOTE=false
OPT_TEST_CAPTCHA=""
OPT_TEST_CAPTCHA_SET=false
OPT_TEST_TENANT=""
OPT_TEST_TENANT_SET=false
OPT_TEST_SUITE="all"
OPT_TEST_SUITE_SET=false
OPT_TEST_WEB_SET=false

if [[ -t 1 ]]; then
  C_RESET="\033[0m"
  C_BOLD="\033[1m"
  C_GREEN="\033[32m"
  C_YELLOW="\033[33m"
  C_RED="\033[31m"
  C_CYAN="\033[36m"
else
  C_RESET=""
  C_BOLD=""
  C_GREEN=""
  C_YELLOW=""
  C_RED=""
  C_CYAN=""
fi

log_info() { printf "%b[INFO]%b %s\n" "${C_CYAN}" "${C_RESET}" "$1"; }
log_ok() { printf "%b[OK]%b %s\n" "${C_GREEN}" "${C_RESET}" "$1"; }
log_warn() { printf "%b[WARN]%b %s\n" "${C_YELLOW}" "${C_RESET}" "$1" >&2; }
log_err() { printf "%b[ERROR]%b %s\n" "${C_RED}" "${C_RESET}" "$1" >&2; }

show_help() {
  cat <<'EOF'
用法: bash scripts/solid.sh [子命令] [目标: all|server|admin-web|admin-web-vben|mp|app|desktop|portal-web] [选项] [-- <单端运行参数...>]

无子命令时默认显示本帮助说明（查询状态请显式执行 status）。

子命令:
  start   [目标]    启动全栈或指定服务（默认 all：先启 server 再启所选管理端）
  stop    [目标]    优雅停止服务（默认 all：停止已启动的前端与 server）
  restart [目标]    重启服务（先停后启，可组合 --build）
  status  [目标]    查看全栈各端运行状态、PID、端口与日志文件
  logs    [目标]    查看日志（不传目标默认聚合查看全部运行日志）
  build   [目标]    构建产物（server 打包 Fat JAR；前端执行 pnpm build；desktop 执行 8 步离线门禁）
  check   [目标]    轻量巡检（工具链、本地配置文件、依赖安装与端口状态）
  test    [目标]    执行 e2e 双驱动闭环结合测试（目标支持 all|admin-web|admin-web-vben）
  help              显示本帮助信息

目标别名:
  all               全部已落地端（默认启动 server + admin-web，传 --web vben 切换 VBen 版）
  server            ateng-solid-server 后端服务
  admin-web         ateng-solid-admin-web 自研管理后台（兼容别名: web, admin）
  admin-web-vben    ateng-solid-admin-web-vben VBen 生态版后台（兼容别名: vben, web-vben）
  mp                ateng-solid-mp 移动端小程序/H5（兼容别名: mini-program，默认端口 28002）
  app               ateng-solid-app Flutter 原生端（兼容别名: flutter，仅支持 check/build/status，无本地 Web 端口）
  desktop           ateng-solid-desktop 跨平台桌面工作台（兼容别名: tauri，默认 Vite 端口 28003；--native 前台启动 Tauri 原生窗口）
  portal-web        ateng-solid-portal-web 对外企业官网门户（兼容别名: portal，默认 SSR 端口 28004）

常用选项（所有带值选项均同时支持 --opt val 与 --opt=val 写法）:
  -m, --mode <monolith|cloud> 后端运行模式（默认: monolith 单体；cloud 为微服务三壳，兼容 SOLID_SERVER_MODE）
      --web <admin-web|vben>  all 目标下的前端路线（默认: admin-web；传 vben 切换至 admin-web-vben）
  -p, --profile <dev|prod>    后端激活 Profile（默认: dev）
      --server-port <port>    指定单体后端端口（默认: 28100；cloud 模式请通过各壳环境变量规划）
      --web-port <port>       指定前端端口（默认读取对应前端 .env* 中 PORT / VITE_PORT 或 28000 / 28001 / 28002 / 28003 / 28004）
      --port <port>           单服务模式下直接指定端口（目标为 all 或 cloud 后端请改用对应配置）
      --env-file <path>       透传环境变量文件至后端脚本
      --jar <path>            透传可运行 Fat JAR 路径至单体后端脚本
      --jvm-opts "<opts>"     透传自定义 JVM 参数至后端脚本（覆盖 JAVA_OPTS）
      --server-args "<args>"  自定义后端 Spring Boot 应用参数（覆盖 SOLID_APP_ARGS，仅 start/restart）
      --web-args "<args>"     自定义前端 Vite 启动参数（覆盖 SOLID_WEB_ARGS，仅 start/restart）
      --build                 启动或重启前先构建产物
      --clean                 后端构建时执行 clean package
      --with-tests            构建时执行测试/门禁（后端 mvn test；前端 typecheck+lint+test+build）
      --apk                   build app 时额外执行 flutter build apk --debug
      --native, --tauri       start/restart desktop 时改用前台 pnpm tauri dev 启动原生桌面窗口（禁与 --fg/--preview/--web-port 混用）
      --frontend-only         build desktop 时仅执行前端 5 步离线门禁（跳过 Rust 与打包，与 --bundle 互斥）
      --bundle                build desktop 时在 8 步离线门禁通过后追加执行 pnpm tauri build 原生打包
      --preview               前端改用 pnpm preview 验证生产 dist 构建产物
      --fg                    单服务前台调试模式（不可与 all、cloud 后端或 desktop --native 混用）
      --force                 stop/restart 时强制清理未纳管的端口占用进程
      --skip-env-check        跳过本地/prod 必填 SOLID_* 环境变量校验
      --timeout <sec>         启动就绪等待超时秒数
      --stop-timeout <sec>    停止等待超时秒数（默认: 25）
  -f, --follow                logs 子命令持续追踪日志输出
  -n, --lines <num>           logs 子命令显示行数（默认: 100）
      --error                 查看后端 prod 错误日志 (*-error.log)
      --smoke                 test 子命令仅执行 @smoke 冒烟分层（等价 --suite smoke）
      --suite <tier>          test 子命令指定测试分层 (all|smoke|tenant|auth|cloud|ext-file|ext-notice|ext-openapi|ext-auth-otp|ext-job-local|ext-auth-social|ext-auth-mfa|ext-open-platform|ext-screen|ext-message|ext-task-center|ext-audit-diff|ext-sso-server|ext-workflow|ext-pay|ext-document|ext-i18n|ext-ai|ext-member|ext-mall|mp|app|ext-desktop|ext-workspace|desktop|ext-portal|portal|ext-job)
      --with-unit             test 子命令同步执行 e2e 离线守卫单测
      --browser <channel>     test 子命令指定浏览器通道 (chrome|msedge|chromium)
      --captcha <true|false|matrix>  test 子命令切换验证码开关态（matrix 依次实跑开启与关闭态，测后自动还原初始运行态）
      --tenant <true|false|matrix>  test 子命令切换多租户开关态（matrix 依次实跑关闭态与开启态，测后自动还原初始运行态）
      --allow-remote          test 子命令允许面向非本地回环地址执行（显式越界确认）

运行时参数透传（start / restart / test 支持）:
  -- <args...>                单端目标（server / admin-web / admin-web-vben / mp / desktop / portal-web）时按原样透传给对应进程，追加在命名参数之后；
                              目标为 all 时请用 --server-args / --web-args 分别传入；
                              test 子命令支持将 -- 之后参数直接透传给 Playwright。
                              注：端口与 Profile 冲突键（--server.port* / --spring.profiles.active* / 前端 --port|-p|--host）
                              请统一使用 --server-port / --web-port / --port / -p 或 PORTAL_HOST。
EOF
}

is_windows() {
  case "$(uname -s 2>/dev/null || echo unknown)" in
    MINGW*|MSYS*|CYGWIN*) return 0 ;;
    *) return 1 ;;
  esac
}

is_positive_int() {
  [[ "${1:-}" =~ ^[0-9]+$ ]] && [[ "$1" -gt 0 ]]
}

trim_spaces() {
  local s="$1"
  s="${s#"${s%%[![:space:]]*}"}"
  s="${s%"${s##*[![:space:]]}"}"
  printf '%s' "$s"
}

SPLIT_ARGS_RESULT=()

split_cli_args() {
  local raw="${1:-}"
  SPLIT_ARGS_RESULT=()
  local len=${#raw}
  local i=0
  local current=""
  local has_token=false
  local quote=""
  local ch=""
  local next_ch=""

  while [[ "$i" -lt "$len" ]]; do
    ch="${raw:i:1}"
    if [[ -n "$quote" ]]; then
      if [[ "$quote" == "'" ]]; then
        if [[ "$ch" == "'" ]]; then
          quote=""
        else
          current+="$ch"
        fi
      else
        if [[ "$ch" == '"' ]]; then
          quote=""
        elif [[ "$ch" == '\' ]]; then
          if [[ $((i + 1)) -ge "$len" ]]; then
            log_err "参数字符串末尾存在悬空转义符: $raw"
            exit 1
          fi
          next_ch="${raw:$((i + 1)):1}"
          case "$next_ch" in
            '"'|'\'|'$'|'`') current+="$next_ch" ;;
            *) current+="\\$next_ch" ;;
          esac
          i=$((i + 1))
        else
          current+="$ch"
        fi
      fi
    else
      case "$ch" in
        ' '|$'\t'|$'\n'|$'\r')
          if [[ "$has_token" == "true" ]]; then
            SPLIT_ARGS_RESULT+=("$current")
            current=""
            has_token=false
          fi
          ;;
        "'"|'"')
          quote="$ch"
          has_token=true
          ;;
        '\')
          if [[ $((i + 1)) -ge "$len" ]]; then
            log_err "参数字符串末尾存在悬空转义符: $raw"
            exit 1
          fi
          i=$((i + 1))
          current+="${raw:i:1}"
          has_token=true
          ;;
        *)
          current+="$ch"
          has_token=true
          ;;
      esac
    fi
    i=$((i + 1))
  done

  if [[ -n "$quote" ]]; then
    log_err "参数字符串引号未闭合: $raw"
    exit 1
  fi
  if [[ "$has_token" == "true" ]]; then
    SPLIT_ARGS_RESULT+=("$current")
  fi
}

validate_runtime_args() {
  case "$OPT_WEB_VARIANT" in
    admin-web|web|admin|frontend) OPT_WEB_VARIANT="admin-web" ;;
    admin-web-vben|vben|web-vben) OPT_WEB_VARIANT="admin-web-vben" ;;
    *)
      log_err "不支持的前端路线: $OPT_WEB_VARIANT（仅支持 admin-web 或 vben/admin-web-vben）"
      exit 1
      ;;
  esac

  if [[ "$OPT_MODE" != "monolith" && "$OPT_MODE" != "cloud" ]]; then
    log_err "不支持的后端模式: $OPT_MODE（仅支持 monolith 或 cloud）"
    exit 1
  fi

  if [[ "$OPT_MODE" == "cloud" && ( "$TARGET" == "all" || "$TARGET" == "server" ) ]]; then
    if [[ "$OPT_SERVER_PORT_SET" == "true" ]]; then
      log_err "cloud 模式下多壳端口由环境变量 (SOLID_GATEWAY_PORT / SOLID_AUTH_PORT / SOLID_SYSTEM_PORT) 或默认规划管理，不支持 --server-port；如需调整单壳端口请直接调用 ateng-solid-server/scripts/cloud.sh"
      exit 1
    fi
    if [[ "$TARGET" == "server" && "$OPT_SINGLE_PORT_SET" == "true" ]]; then
      log_err "cloud 模式下后端多壳不支持统一 --port，请使用默认规划或直接调用 ateng-solid-server/scripts/cloud.sh --port"
      exit 1
    fi
    if [[ "$OPT_JAR_SET" == "true" ]]; then
      log_err "cloud 模式下后端多壳不支持统一 --jar，请使用默认 target 产物或直接调用 ateng-solid-server/scripts/cloud.sh --jar"
      exit 1
    fi
    if [[ "$OPT_FG" == "true" && "$TARGET" == "server" ]]; then
      log_err "cloud 模式下多壳编排不支持 --fg 前台调试，如需单壳前台调试请直接调用 ateng-solid-server/scripts/cloud.sh start <system|auth|gateway> --fg"
      exit 1
    fi
  fi

  if [[ "$OPT_SERVER_ARGS_SET" == "true" ]]; then
    if [[ "$ACTION" != "start" && "$ACTION" != "restart" && "$ACTION" != "test" ]]; then
      log_err "仅 start / restart / test 支持通过 --server-args 传入后端运行参数（当前子命令: $ACTION）"
      exit 1
    fi
  fi
  if [[ "$OPT_WEB_ARGS_SET" == "true" ]]; then
    if [[ "$ACTION" != "start" && "$ACTION" != "restart" ]]; then
      log_err "仅 start / restart 支持通过 --web-args 传入前端运行参数（当前子命令: $ACTION）"
      exit 1
    fi
  fi

  if [[ "${#TRAILING_ARGS[@]}" -gt 0 ]]; then
    if [[ "$ACTION" != "start" && "$ACTION" != "restart" && "$ACTION" != "test" ]]; then
      log_err "仅 start / restart / test 支持通过 -- 传入透传参数（当前子命令: $ACTION）"
      exit 1
    fi
    if [[ "$ACTION" != "test" && "$TARGET" == "all" ]]; then
      log_err "目标为 all 时不支持末尾 -- 透传（前后端参数不互通）；请显式指定单端目标（server / admin-web / admin-web-vben / mp / desktop / portal-web），或改用 --server-args / --web-args 分别传入"
      exit 1
    fi
  fi

  if [[ -n "$OPT_TEST_BROWSER" ]]; then
    case "$OPT_TEST_BROWSER" in
      chrome|msedge|chromium) ;;
      *)
        log_err "不支持的浏览器通道: $OPT_TEST_BROWSER（仅支持 chrome | msedge | chromium）"
        exit 1
        ;;
    esac
  fi

  if [[ "$OPT_TEST_CAPTCHA_SET" == "true" ]]; then
    case "$OPT_TEST_CAPTCHA" in
      true|false|matrix) ;;
      *)
        log_err "--captcha 仅支持 true、false 或 matrix（当前: $OPT_TEST_CAPTCHA）"
        exit 1
        ;;
    esac
  fi

  if [[ "$OPT_TEST_TENANT_SET" == "true" ]]; then
    case "$OPT_TEST_TENANT" in
      true|false|matrix) ;;
      *)
        log_err "--tenant 仅支持 true、false 或 matrix（当前: $OPT_TEST_TENANT）"
        exit 1
        ;;
    esac
  fi

  if [[ "$OPT_APK" == "true" && ( "$ACTION" != "build" || "$TARGET" != "app" ) ]]; then
    log_err "--apk 仅支持与 build app 子命令组合使用（当前: $ACTION $TARGET）"
    exit 1
  fi

  if [[ "$OPT_NATIVE" == "true" ]]; then
    if [[ ( "$ACTION" != "start" && "$ACTION" != "restart" ) || "$TARGET" != "desktop" ]]; then
      log_err "--native / --tauri 仅支持与 start desktop 或 restart desktop 组合使用（当前: $ACTION $TARGET）"
      exit 1
    fi
    if [[ "$OPT_FG" == "true" ]]; then
      log_err "--native / --tauri 强制前台运行，不允许与 --fg 重复组合"
      exit 1
    fi
    if [[ "$OPT_PREVIEW" == "true" ]]; then
      log_err "--native / --tauri 启动 Tauri 原生开发窗口，不允许与 --preview 组合"
      exit 1
    fi
    if [[ -n "$OPT_WEB_PORT" || "$OPT_SINGLE_PORT_SET" == "true" ]]; then
      log_err "--native / --tauri 固定使用 tauri.conf.json 约定的开发端口 (28003)，不支持与 --web-port / --port 组合"
      exit 1
    fi
    if [[ "$OPT_WEB_ARGS_SET" == "true" ]]; then
      log_err "--native / --tauri 由 Tauri CLI 托管开发服务器，不支持 --web-args（如需传参给 tauri dev 请使用末尾 -- <args...>）"
      exit 1
    fi
  fi

  if [[ "$OPT_BUNDLE" == "true" && ( "$ACTION" != "build" || "$TARGET" != "desktop" ) ]]; then
    log_err "--bundle 仅支持与 build desktop 子命令组合使用（当前: $ACTION $TARGET）"
    exit 1
  fi

  if [[ "$OPT_FRONTEND_ONLY" == "true" && ( "$ACTION" != "build" || "$TARGET" != "desktop" ) ]]; then
    log_err "--frontend-only 仅支持与 build desktop 子命令组合使用（当前: $ACTION $TARGET）"
    exit 1
  fi

  if [[ "$OPT_BUNDLE" == "true" && "$OPT_FRONTEND_ONLY" == "true" ]]; then
    log_err "--bundle 与 --frontend-only 互斥，请仅保留其一"
    exit 1
  fi

  if [[ "$OPT_TEST_SUITE_SET" == "true" ]]; then
    case "$OPT_TEST_SUITE" in
      all|smoke|tenant|auth|cloud|ext-file|ext-notice|ext-openapi|ext-auth-otp|ext-job-local|ext-auth-social|ext-auth-mfa|ext-open-platform|ext-screen|ext-message|ext-task-center|ext-audit-diff|ext-sso-server|ext-workflow|ext-pay|ext-document|ext-i18n|ext-ai|ext-member|ext-mall|mp|app|ext-desktop|ext-workspace|desktop|ext-portal|portal|ext-job) ;;
      *)
        log_err "--suite 仅支持 all、smoke、tenant、auth、cloud、ext-file、ext-notice、ext-openapi、ext-auth-otp、ext-job-local、ext-auth-social、ext-auth-mfa、ext-open-platform、ext-screen、ext-message、ext-task-center、ext-audit-diff、ext-sso-server、ext-workflow、ext-pay、ext-document、ext-i18n、ext-ai、ext-member、ext-mall、mp、app、ext-desktop、ext-workspace、desktop、ext-portal、portal 或 ext-job（当前: $OPT_TEST_SUITE）"
        exit 1
        ;;
    esac
  fi

  if [[ "$OPT_TEST_SMOKE" == "true" ]]; then
    if [[ "$OPT_TEST_SUITE_SET" == "true" && "$OPT_TEST_SUITE" != "smoke" ]]; then
      log_err "--smoke 与 --suite $OPT_TEST_SUITE 互斥，请仅保留其一"
      exit 1
    fi
    OPT_TEST_SUITE="smoke"
  fi

  if [[ "$OPT_TEST_SUITE" == "cloud" ]]; then
    if [[ "$OPT_MODE_SET" == "true" && "$OPT_MODE" != "cloud" ]]; then
      log_err "--suite cloud 仅支持 --mode cloud 运行模式（当前显式指定: $OPT_MODE）"
      exit 1
    fi
    OPT_MODE="cloud"
  fi

  if [[ "$OPT_TEST_CAPTCHA" == "true" && ( "$OPT_TEST_SUITE" == "smoke" || "$OPT_TEST_SUITE" == "tenant" || "$OPT_TEST_SUITE" == "cloud" || "$OPT_TEST_SUITE" == "ext-file" || "$OPT_TEST_SUITE" == "ext-notice" || "$OPT_TEST_SUITE" == "ext-openapi" || "$OPT_TEST_SUITE" == "ext-job-local" || "$OPT_TEST_SUITE" == "ext-auth-social" || "$OPT_TEST_SUITE" == "ext-auth-mfa" || "$OPT_TEST_SUITE" == "ext-open-platform" || "$OPT_TEST_SUITE" == "ext-screen" || "$OPT_TEST_SUITE" == "ext-message" || "$OPT_TEST_SUITE" == "ext-task-center" || "$OPT_TEST_SUITE" == "ext-audit-diff" || "$OPT_TEST_SUITE" == "ext-sso-server" || "$OPT_TEST_SUITE" == "ext-workflow" || "$OPT_TEST_SUITE" == "ext-pay" || "$OPT_TEST_SUITE" == "ext-document" || "$OPT_TEST_SUITE" == "ext-i18n" || "$OPT_TEST_SUITE" == "ext-ai" || "$OPT_TEST_SUITE" == "ext-member" || "$OPT_TEST_SUITE" == "ext-mall" || "$OPT_TEST_SUITE" == "mp" || "$OPT_TEST_SUITE" == "app" || "$OPT_TEST_SUITE" == "ext-desktop" || "$OPT_TEST_SUITE" == "ext-workspace" || "$OPT_TEST_SUITE" == "desktop" || "$OPT_TEST_SUITE" == "ext-portal" || "$OPT_TEST_SUITE" == "portal" || "$OPT_TEST_SUITE" == "ext-job" ) ]]; then
    log_err "当前分层 ($OPT_TEST_SUITE) 需要免图形验证码登录账号，不支持与 --captcha true 组合"
    exit 1
  fi

  if [[ "$OPT_TEST_CAPTCHA" == "false" && "$OPT_TEST_SUITE" == "ext-auth-otp" ]]; then
    log_err "当前分层 (ext-auth-otp) 需要开启图形验证码完成发码前移闭环，不支持与 --captcha false 组合"
    exit 1
  fi

  if [[ "$OPT_TEST_ALLOW_REMOTE" == "true" && "$OPT_TEST_TENANT" == "matrix" ]]; then
    log_err "远端模式下禁止使用 --tenant matrix（禁止脚本重启远端服务），请拆分为 --tenant false 与 --tenant true 执行"
    exit 1
  fi

  if [[ "$OPT_TEST_ALLOW_REMOTE" == "true" && "$OPT_TEST_CAPTCHA" == "matrix" ]]; then
    log_err "远端模式下禁止使用 --captcha matrix（禁止脚本重启远端服务），请拆分为 --captcha false 与 --captcha true 执行"
    exit 1
  fi

  if [[ "${#TRAILING_ARGS[@]}" -gt 0 && "$OPT_MODE" == "cloud" && "$TARGET" == "server" ]]; then
    log_err "cloud 模式下多壳编排不支持末尾 -- 透传参数；请直接调用 ateng-solid-server/scripts/cloud.sh start <system|auth|gateway> -- ...，或改用 --server-args"
    exit 1
  fi

  if [[ "$ACTION" != "start" && "$ACTION" != "restart" ]]; then
    return 0
  fi

  local item

  # 1. 预先校验后端 JVM / 应用参数语法与冲突，避免 restart 先停后挂
  if [[ "$TARGET" == "all" || "$TARGET" == "server" ]]; then
    if [[ -n "$OPT_JVM_OPTS" ]]; then
      split_cli_args "$OPT_JVM_OPTS"
      if [[ "${#SPLIT_ARGS_RESULT[@]}" -gt 0 ]]; then
        for item in "${SPLIT_ARGS_RESULT[@]}"; do
          case "$item" in
            -Dserver.port|-Dserver.port=*|-Dspring.profiles.active|-Dspring.profiles.active=*)
              log_err "检测到与脚本主参数冲突的 JVM 属性 ($item)，请统一使用 --server-port / --port 或 -p/--profile"
              exit 1
              ;;
          esac
        done
      fi
    fi

    local srv_check_arr=()
    if [[ -n "$OPT_SERVER_ARGS" ]]; then
      split_cli_args "$OPT_SERVER_ARGS"
      if [[ "${#SPLIT_ARGS_RESULT[@]}" -gt 0 ]]; then
        srv_check_arr=("${SPLIT_ARGS_RESULT[@]}")
      fi
    fi
    if [[ "$TARGET" == "server" && "${#TRAILING_ARGS[@]}" -gt 0 ]]; then
      srv_check_arr+=("${TRAILING_ARGS[@]}")
    fi
    if [[ "${#srv_check_arr[@]}" -gt 0 ]]; then
      for item in "${srv_check_arr[@]}"; do
        case "$item" in
          --server.port|--server.port=*|--spring.profiles.active|--spring.profiles.active=*)
            log_err "检测到与脚本主参数冲突的后端参数 ($item)，请统一使用 --server-port / --port 或 -p/--profile"
            exit 1
            ;;
        esac
      done
    fi
  fi

  # 2. 解析并校验前端 Vite / 门户 SSR 参数
  RESOLVED_WEB_ARGS_ARR=()
  if [[ "$TARGET" == "all" || "$TARGET" == "admin-web" || "$TARGET" == "admin-web-vben" || "$TARGET" == "mp" || "$TARGET" == "portal-web" || ( "$TARGET" == "desktop" && "$OPT_NATIVE" != "true" ) ]]; then
    if [[ -n "$OPT_WEB_ARGS" ]]; then
      split_cli_args "$OPT_WEB_ARGS"
      if [[ "${#SPLIT_ARGS_RESULT[@]}" -gt 0 ]]; then
        RESOLVED_WEB_ARGS_ARR=("${SPLIT_ARGS_RESULT[@]}")
      fi
    fi
    if [[ ( "$TARGET" == "admin-web" || "$TARGET" == "admin-web-vben" || "$TARGET" == "mp" || "$TARGET" == "portal-web" || ( "$TARGET" == "desktop" && "$OPT_NATIVE" != "true" ) ) && "${#TRAILING_ARGS[@]}" -gt 0 ]]; then
      RESOLVED_WEB_ARGS_ARR+=("${TRAILING_ARGS[@]}")
    fi
    if [[ "${#RESOLVED_WEB_ARGS_ARR[@]}" -gt 0 ]]; then
      for item in "${RESOLVED_WEB_ARGS_ARR[@]}"; do
        case "$item" in
          --port|--port=*)
            log_err "检测到与脚本主参数冲突的前端端口参数 ($item)，请统一使用 --web-port 或 --port（单端模式）"
            exit 1
            ;;
          -p|-p=*|--host|--host=*)
            if [[ "$TARGET" == "portal-web" ]]; then
              log_err "检测到与脚本主参数冲突的门户端监听参数 ($item)，请统一使用 --web-port / --port（单端模式）或 PORTAL_HOST 环境变量"
              exit 1
            fi
            ;;
        esac
      done
    fi
  fi
}

read_env_key_from_file() {
  local file="$1"
  local target_key="$2"
  [[ -f "$file" ]] || return 0
  local line key val first_char last_char
  while IFS= read -r line || [[ -n "$line" ]]; do
    line="${line%$'\r'}"
    line="$(trim_spaces "$line")"
    [[ -z "$line" || "$line" == \#* ]] && continue
    if [[ "$line" == export\ * ]]; then
      line="$(trim_spaces "${line#export }")"
    fi
    [[ "$line" != *=* ]] && continue
    key="$(trim_spaces "${line%%=*}")"
    [[ "$key" == "$target_key" ]] || continue
    val="$(trim_spaces "${line#*=}")"
    if [[ "${#val}" -ge 2 ]]; then
      first_char="${val:0:1}"
      last_char="${val: -1}"
      if [[ ( "$first_char" == '"' && "$last_char" == '"' ) || ( "$first_char" == "'" && "$last_char" == "'" ) ]]; then
        val="${val:1:${#val}-2}"
      fi
    fi
    printf '%s' "$val"
    return 0
  done < "$file"
}

meta_get() {
  local file="$1"
  local target_key="$2"
  [[ -f "$file" ]] || return 0
  local line key val
  while IFS= read -r line || [[ -n "$line" ]]; do
    line="${line%$'\r'}"
    [[ -z "$line" || "$line" == \#* ]] && continue
    key="${line%%=*}"
    val="${line#*=}"
    if [[ "$key" == "$target_key" ]]; then
      printf '%s' "$val"
      return 0
    fi
  done < "$file"
}

get_port_pids() {
  local port="$1"
  if is_windows; then
    netstat -ano -p tcp 2>/dev/null | tr -d '\r' | awk -v p=":${port}" '
      $1 == "TCP" && $4 == "LISTENING" {
        plen = length(p)
        alen = length($2)
        if (alen > plen && substr($2, alen - plen + 1) == p && $5 ~ /^[0-9]+$/) {
          print $5
        }
      }
    ' | sort -u
    return 0
  fi

  if command -v lsof >/dev/null 2>&1; then
    lsof -nP -iTCP:"$port" -sTCP:LISTEN -t 2>/dev/null | sort -u || true
  elif command -v ss >/dev/null 2>&1; then
    ss -tlnp 2>/dev/null | awk -v p=":${port}" '
      $1 == "LISTEN" {
        plen = length(p)
        alen = length($4)
        if (alen > plen && substr($4, alen - plen + 1) == p) {
          line = $0
          while (match(line, /pid=[0-9]+/)) {
            pid = substr(line, RSTART + 4, RLENGTH - 4)
            print pid
            line = substr(line, RSTART + RLENGTH)
          }
        }
      }
    ' | sort -u
  elif command -v netstat >/dev/null 2>&1; then
    netstat -tlnp 2>/dev/null | awk -v p=":${port}" '
      $6 == "LISTEN" {
        plen = length(p)
        alen = length($4)
        if (alen > plen && substr($4, alen - plen + 1) == p) {
          split($7, arr, "/")
          if (arr[1] ~ /^[0-9]+$/) print arr[1]
        }
      }
    ' | sort -u
  fi
}

is_port_listening() {
  local port="$1"
  local pids
  pids="$(get_port_pids "$port" || true)"
  if [[ -n "$pids" ]]; then
    return 0
  fi
  if ! is_windows && ! command -v lsof >/dev/null 2>&1 && ! command -v ss >/dev/null 2>&1 && ! command -v netstat >/dev/null 2>&1; then
    if (echo >/dev/tcp/127.0.0.1/"$port") >/dev/null 2>&1; then
      return 0
    fi
  fi
  return 1
}

is_http_healthz_ok() {
  local port="$1"
  local url="http://127.0.0.1:${port}/healthz"
  if command -v curl >/dev/null 2>&1; then
    local http_code=""
    http_code="$(curl -sS --max-time 2 -o /dev/null -w '%{http_code}' "$url" 2>/dev/null || true)"
    [[ "$http_code" == "200" ]]
    return $?
  fi
  node -e 'fetch(process.argv[1],{signal:AbortSignal.timeout(2000)}).then((r)=>process.exit(r.status===200?0:1)).catch(()=>process.exit(1));' "$url" >/dev/null 2>&1
}

get_winpid_for_msys_pid() {
  local msys_pid="$1"
  local tries=0
  local winpid=""
  while [[ "$tries" -lt 3 ]]; do
    winpid="$(ps -W -p "$msys_pid" 2>/dev/null | awk 'NR==2 {print $4}' || true)"
    if [[ "$winpid" =~ ^[0-9]+$ ]]; then
      printf '%s' "$winpid"
      return 0
    fi
    tries=$((tries + 1))
    sleep 1
  done
}

is_pid_alive() {
  local msys_pid="${1:-}"
  local winpid="${2:-}"
  if [[ -n "$msys_pid" ]] && kill -0 "$msys_pid" 2>/dev/null; then
    return 0
  fi
  if is_windows && [[ -n "$winpid" ]]; then
    if ps -W 2>/dev/null | awk -v wp="$winpid" '$4 == wp { found=1 } END { exit !found }'; then
      return 0
    fi
  fi
  return 1
}

kill_windows_pid_tree() {
  local winpid="$1"
  local force="${2:-false}"
  [[ -n "$winpid" ]] || return 0
  if [[ "$force" == "true" ]]; then
    taskkill //PID "$winpid" //T //F >/dev/null 2>&1 || true
  else
    taskkill //PID "$winpid" //T >/dev/null 2>&1
  fi
}

stop_process_tree() {
  local msys_pid="${1:-}"
  local winpid="${2:-}"
  local port_pid="${3:-}"
  local timeout="$4"

  if is_windows; then
    local target_wp="${winpid:-$port_pid}"
    local wm_close_ok=false
    if [[ -n "$target_wp" ]] && kill_windows_pid_tree "$target_wp" false; then
      wm_close_ok=true
    elif [[ -n "$msys_pid" ]]; then
      kill -TERM "$msys_pid" 2>/dev/null || true
    fi

    local wait_limit="$timeout"
    if [[ "$wm_close_ok" == "false" ]] && [[ "$wait_limit" -gt 3 ]]; then
      wait_limit=3
    fi

    local elapsed=0
    while [[ "$elapsed" -lt "$wait_limit" ]]; do
      if ! is_pid_alive "$msys_pid" "$winpid" && { [[ -z "$port_pid" ]] || ! is_pid_alive "" "$port_pid"; }; then
        return 0
      fi
      sleep 1
      elapsed=$((elapsed + 1))
    done

    [[ -n "$winpid" ]] && kill_windows_pid_tree "$winpid" true
    [[ -n "$port_pid" && "$port_pid" != "$winpid" ]] && kill_windows_pid_tree "$port_pid" true
    [[ -n "$msys_pid" ]] && kill -KILL "$msys_pid" 2>/dev/null || true
    sleep 1
    return 0
  fi

  [[ -n "$msys_pid" ]] && kill -TERM "$msys_pid" 2>/dev/null || true
  [[ -n "$port_pid" && "$port_pid" != "$msys_pid" ]] && kill -TERM "$port_pid" 2>/dev/null || true

  local elapsed=0
  while [[ "$elapsed" -lt "$timeout" ]]; do
    if ! is_pid_alive "$msys_pid" "" && { [[ -z "$port_pid" ]] || ! is_pid_alive "$port_pid" ""; }; then
      return 0
    fi
    sleep 1
    elapsed=$((elapsed + 1))
  done

  [[ -n "$msys_pid" ]] && kill -KILL "$msys_pid" 2>/dev/null || true
  [[ -n "$port_pid" && "$port_pid" != "$msys_pid" ]] && kill -KILL "$port_pid" 2>/dev/null || true
  sleep 1
}

resolve_server_port() {
  if [[ "$OPT_MODE" == "cloud" ]]; then
    printf '%s' "${SOLID_GATEWAY_PORT:-28100}"
  elif [[ -n "$OPT_SERVER_PORT" ]]; then
    printf '%s' "$OPT_SERVER_PORT"
  elif [[ "$TARGET" == "server" && -n "$OPT_SINGLE_PORT" ]]; then
    printf '%s' "$OPT_SINGLE_PORT"
  else
    printf '%s' "${SOLID_SERVER_PORT:-${SERVER_PORT:-28100}}"
  fi
}

active_server_script() {
  if [[ "$OPT_MODE" == "cloud" ]]; then
    printf '%s' "$CLOUD_SCRIPT"
  else
    printf '%s' "$SERVER_SCRIPT"
  fi
}

web_dir_for() {
  case "${1:-admin-web}" in
    admin-web-vben) printf '%s' "$ADMIN_WEB_VBEN_DIR" ;;
    mp) printf '%s' "$MP_DIR" ;;
    desktop) printf '%s' "$DESKTOP_DIR" ;;
    portal-web) printf '%s' "$PORTAL_WEB_DIR" ;;
    *) printf '%s' "$ADMIN_WEB_DIR" ;;
  esac
}

web_repo_name_for() {
  case "${1:-admin-web}" in
    admin-web-vben) printf '%s' "ateng-solid-admin-web-vben" ;;
    mp) printf '%s' "ateng-solid-mp" ;;
    desktop) printf '%s' "ateng-solid-desktop" ;;
    portal-web) printf '%s' "ateng-solid-portal-web" ;;
    *) printf '%s' "ateng-solid-admin-web" ;;
  esac
}

web_env_dir_for() {
  case "${1:-admin-web}" in
    admin-web-vben) printf '%s' "$ADMIN_WEB_VBEN_DIR/apps/web-solid" ;;
    mp) printf '%s' "$MP_DIR" ;;
    desktop) printf '%s' "$DESKTOP_DIR" ;;
    portal-web) printf '%s' "$PORTAL_WEB_DIR" ;;
    *) printf '%s' "$ADMIN_WEB_DIR" ;;
  esac
}

web_dist_dir_for() {
  case "${1:-admin-web}" in
    admin-web-vben) printf '%s' "$ADMIN_WEB_VBEN_DIR/apps/web-solid/dist" ;;
    mp) printf '%s' "$MP_DIR/dist/build/h5" ;;
    desktop) printf '%s' "$DESKTOP_DIR/dist" ;;
    portal-web) printf '%s' "$PORTAL_WEB_DIR/build" ;;
    *) printf '%s' "$ADMIN_WEB_DIR/dist" ;;
  esac
}

web_default_port_for() {
  case "${1:-admin-web}" in
    admin-web-vben) printf '28001' ;;
    mp) printf '28002' ;;
    desktop) printf '28003' ;;
    portal-web) printf '28004' ;;
    *) printf '28000' ;;
  esac
}

web_state_key_for() {
  case "${1:-admin-web}" in
    admin-web-vben) printf 'admin-web-vben' ;;
    mp) printf 'mp' ;;
    desktop) printf 'desktop' ;;
    portal-web) printf 'portal-web' ;;
    *) printf 'admin-web' ;;
  esac
}

resolve_web_port() {
  local variant="${1:-admin-web}"
  if [[ -n "$OPT_WEB_PORT" ]]; then
    printf '%s' "$OPT_WEB_PORT"
    return 0
  fi
  if [[ "$TARGET" == "$variant" && -n "$OPT_SINGLE_PORT" ]]; then
    printf '%s' "$OPT_SINGLE_PORT"
    return 0
  fi
  local env_dir default_port p=""
  env_dir="$(web_env_dir_for "$variant")"
  default_port="$(web_default_port_for "$variant")"
  if [[ "$variant" == "portal-web" ]]; then
    p="$(read_env_key_from_file "$env_dir/.env.local" "PORT")"
    [[ -z "$p" ]] && p="$(read_env_key_from_file "$env_dir/.env.local" "VITE_PORT")"
    [[ -z "$p" ]] && p="$(read_env_key_from_file "$env_dir/.env.development" "PORT")"
    [[ -z "$p" ]] && p="$(read_env_key_from_file "$env_dir/.env.development" "VITE_PORT")"
  else
    p="$(read_env_key_from_file "$env_dir/.env.local" "VITE_PORT")"
    if [[ -z "$p" ]]; then
      p="$(read_env_key_from_file "$env_dir/.env.development" "VITE_PORT")"
    fi
  fi
  printf '%s' "${p:-$default_port}"
}

resolve_web_proxy_target() {
  local variant="${1:-admin-web}"
  local env_dir target=""
  env_dir="$(web_env_dir_for "$variant")"
  if [[ "$variant" == "portal-web" ]]; then
    target="$(read_env_key_from_file "$env_dir/.env.local" "API_UPSTREAM")"
    [[ -z "$target" ]] && target="$(read_env_key_from_file "$env_dir/.env.local" "PORTAL_API_UPSTREAM")"
    [[ -z "$target" ]] && target="$(read_env_key_from_file "$env_dir/.env.local" "VITE_PROXY_TARGET")"
    [[ -z "$target" ]] && target="$(read_env_key_from_file "$env_dir/.env.development" "API_UPSTREAM")"
    [[ -z "$target" ]] && target="$(read_env_key_from_file "$env_dir/.env.development" "PORTAL_API_UPSTREAM")"
    [[ -z "$target" ]] && target="$(read_env_key_from_file "$env_dir/.env.development" "VITE_PROXY_TARGET")"
  else
    target="$(read_env_key_from_file "$env_dir/.env.local" "VITE_PROXY_TARGET")"
    if [[ -z "$target" ]]; then
      target="$(read_env_key_from_file "$env_dir/.env.development" "VITE_PROXY_TARGET")"
    fi
  fi
  printf '%s' "${target:-http://127.0.0.1:28100}"
}

ensure_server_repo() {
  local script_path
  script_path="$(active_server_script)"
  if [[ ! -f "$script_path" ]]; then
    log_err "未找到后端管理脚本: $script_path（若未检出子仓，请先运行 bash scripts/workspace.sh sync）"
    exit 1
  fi
}

ensure_web_repo() {
  local variant="${1:-admin-web}"
  local web_dir
  web_dir="$(web_dir_for "$variant")"
  if [[ ! -d "$web_dir" || ! -f "$web_dir/package.json" ]]; then
    log_err "未找到前端工程目录: $web_dir（若未检出子仓，请先运行 bash scripts/workspace.sh sync）"
    exit 1
  fi
}

invoke_server() {
  local subcmd="$1"
  shift
  ensure_server_repo

  local script_path args
  script_path="$(active_server_script)"

  if [[ "$OPT_MODE" == "cloud" ]]; then
    args=("$subcmd" "all" "--log-dir" "$LOG_DIR" "--pid-dir" "$PID_DIR")
  else
    local srv_port
    srv_port="$(resolve_server_port)"
    args=("$subcmd" "--log-dir" "$LOG_DIR" "--pid-dir" "$PID_DIR")
    case "$subcmd" in
      start|restart|check|status|stop)
        args+=("--port" "$srv_port")
        ;;
    esac
  fi

  case "$subcmd" in
    start|restart|check)
      args+=("--profile" "$OPT_PROFILE")
      [[ -n "$OPT_ENV_FILE" ]] && args+=("--env-file" "$OPT_ENV_FILE")
      [[ "$OPT_MODE" != "cloud" && -n "$OPT_JAR" ]] && args+=("--jar" "$OPT_JAR")
      [[ "$OPT_JVM_OPTS_SET" == "true" ]] && args+=("--jvm-opts" "$OPT_JVM_OPTS")
      [[ "$OPT_SKIP_ENV_CHECK" == "true" ]] && args+=("--skip-env-check")
      ;;
  esac

  case "$subcmd" in
    start|restart)
      [[ "$OPT_BUILD" == "true" ]] && args+=("--build")
      [[ "$OPT_CLEAN" == "true" ]] && args+=("--clean")
      [[ "$OPT_WITH_TESTS" == "true" ]] && args+=("--with-tests")
      [[ -n "$OPT_START_TIMEOUT" ]] && args+=("--timeout" "$OPT_START_TIMEOUT")
      [[ "$OPT_SERVER_ARGS_SET" == "true" ]] && args+=("--app-args" "$OPT_SERVER_ARGS")
      ;;
  esac

  case "$subcmd" in
    start)
      [[ "$OPT_MODE" != "cloud" && "$OPT_FG" == "true" ]] && args+=("--fg")
      ;;
    stop|restart)
      args+=("--stop-timeout" "$OPT_STOP_TIMEOUT")
      [[ "$OPT_FORCE" == "true" ]] && args+=("--force")
      ;;
    build)
      [[ "$OPT_CLEAN" == "true" ]] && args+=("--clean")
      [[ "$OPT_WITH_TESTS" == "true" ]] && args+=("--with-tests")
      ;;
    logs)
      args+=("-n" "$OPT_LINES")
      [[ "$OPT_FOLLOW" == "true" ]] && args+=("-f")
      [[ "$OPT_ERROR_LOG" == "true" ]] && args+=("--error")
      ;;
  esac

  if [[ "$OPT_MODE" != "cloud" ]] && [[ "$subcmd" == "start" || "$subcmd" == "restart" ]] && [[ "$TARGET" == "server" ]] && [[ "${#TRAILING_ARGS[@]}" -gt 0 ]]; then
    bash "$script_path" "${args[@]}" "$@" "--" "${TRAILING_ARGS[@]}"
  else
    bash "$script_path" "${args[@]}" "$@"
  fi
}

read_web_state() {
  local variant="${1:-admin-web}"
  local key
  key="$(web_state_key_for "$variant")"
  WEB_PID_FILE="$PID_DIR/${key}.pid"
  WEB_META_FILE="$PID_DIR/${key}.meta"
  WEB_LOG_FILE="$LOG_DIR/${key}.log"

  WEB_STATE_PID=""
  WEB_STATE_WINPID=""
  WEB_STATE_PORT_PID=""
  WEB_STATE_PORT="$(resolve_web_port "$variant")"
  WEB_STATE_MODE="dev"
  WEB_STATE_LOG="$WEB_LOG_FILE"
  WEB_STATE_STARTED_AT=""

  if [[ -f "$WEB_PID_FILE" ]]; then
    WEB_STATE_PID="$(tr -d '[:space:]' < "$WEB_PID_FILE" || true)"
  fi
  if [[ -f "$WEB_META_FILE" ]]; then
    local val
    val="$(meta_get "$WEB_META_FILE" "WINPID")"
    [[ -n "$val" ]] && WEB_STATE_WINPID="$val"
    val="$(meta_get "$WEB_META_FILE" "PORT_PID")"
    [[ -n "$val" ]] && WEB_STATE_PORT_PID="$val"
    val="$(meta_get "$WEB_META_FILE" "PORT")"
    [[ -n "$val" ]] && WEB_STATE_PORT="$val"
    val="$(meta_get "$WEB_META_FILE" "MODE")"
    [[ -n "$val" ]] && WEB_STATE_MODE="$val"
    val="$(meta_get "$WEB_META_FILE" "LOG_FILE")"
    [[ -n "$val" ]] && WEB_STATE_LOG="$val"
    val="$(meta_get "$WEB_META_FILE" "STARTED_AT")"
    [[ -n "$val" ]] && WEB_STATE_STARTED_AT="$val"
  fi
}

clear_web_state() {
  local variant="${1:-admin-web}"
  local key
  key="$(web_state_key_for "$variant")"
  rm -f "$PID_DIR/${key}.pid" "$PID_DIR/${key}.meta"
}

write_web_state() {
  local variant="$1"
  local msys_pid="$2"
  local winpid="$3"
  local port_pid="$4"
  local port="$5"
  local mode="$6"
  local key started_at
  key="$(web_state_key_for "$variant")"
  started_at="$(date '+%Y-%m-%d %H:%M:%S')"

  mkdir -p "$PID_DIR"
  printf '%s\n' "$msys_pid" > "$PID_DIR/${key}.pid"
  cat > "$PID_DIR/${key}.meta" <<EOF
PID=$msys_pid
WINPID=$winpid
PORT_PID=$port_pid
PORT=$port
MODE=$mode
LOG_FILE=$LOG_DIR/${key}.log
STARTED_AT=$started_at
EOF
}

check_web_toolchain() {
  if ! command -v node >/dev/null 2>&1; then
    log_err "未检测到 node 命令，请先安装 Node.js >= 22"
    return 1
  fi
  local node_ver node_major
  node_ver="$(node -v | tr -d '\r')"
  node_major="${node_ver#v}"
  node_major="${node_major%%.*}"
  if [[ "${node_major:-0}" -lt 22 ]]; then
    log_err "Node.js 版本过低（要求 >= 22，当前: $node_ver）"
    return 1
  fi
  log_ok "Node.js 基线就绪: $node_ver"

  if ! command -v pnpm >/dev/null 2>&1; then
    log_err "未检测到 pnpm 命令，请先安装 pnpm 11+"
    return 1
  fi
  log_ok "pnpm 基线就绪: v$(pnpm -v | tr -d '\r')"
}

check_web_deps() {
  local variant="${1:-admin-web}"
  local web_dir
  web_dir="$(web_dir_for "$variant")"
  if [[ ! -d "$web_dir/node_modules" ]]; then
    log_err "未检测到 $web_dir/node_modules，请先进入前端目录执行 pnpm install"
    return 1
  fi
  log_ok "前端依赖已安装 ($variant node_modules)"
}

web_build() {
  local variant="${1:-admin-web}"
  local web_dir dist_dir
  web_dir="$(web_dir_for "$variant")"
  dist_dir="$(web_dist_dir_for "$variant")"
  ensure_web_repo "$variant"
  check_web_toolchain
  check_web_deps "$variant"

  cd "$web_dir" || exit 1
  if [[ "$OPT_WITH_TESTS" == "true" ]]; then
    if [[ "$variant" == "mp" ]]; then
      log_info "正在执行 $variant 五步质量门禁、双端构建与主包体积校验 (typecheck + lint + test + build)..."
      (pnpm typecheck && pnpm lint && pnpm test && pnpm build) || return $?
    elif [[ "$variant" == "desktop" ]]; then
      log_info "正在执行 $variant 前端五步质量门禁与构建 (typecheck + lint + test + build + check:ext-prune)..."
      (pnpm typecheck && pnpm lint && pnpm test && pnpm build && pnpm check:ext-prune) || return $?
    else
      log_info "正在执行 $variant 四合一质量门禁与构建 (typecheck + lint + test + build)..."
      (pnpm typecheck && pnpm lint && pnpm test && pnpm build) || return $?
    fi
  else
    log_info "正在构建 $variant 生产产物 (pnpm build)..."
    pnpm build || return $?
  fi
  log_ok "$variant 构建完成: $dist_dir"
}

web_check() {
  local variant="${1:-admin-web}"
  local repo_name env_dir
  repo_name="$(web_repo_name_for "$variant")"
  env_dir="$(web_env_dir_for "$variant")"
  ensure_web_repo "$variant"
  printf "\n%b=== %s 环境与配置巡检 ===%b\n" "${C_BOLD}" "$repo_name" "${C_RESET}"
  local failed=false

  check_web_toolchain || failed=true
  check_web_deps "$variant" || failed=true

  if [[ -f "$env_dir/.env.local" ]]; then
    log_ok "已检测到本地环境覆写: .env.local"
  elif [[ -f "$env_dir/.env.development" ]]; then
    log_ok "使用默认开发配置: .env.development（如需自定义代理可复制 .env.example 为 .env.local）"
  else
    log_warn "未检测到 .env.development 或 .env.local ($env_dir)"
  fi

  local web_port proxy_target
  web_port="$(resolve_web_port "$variant")"
  proxy_target="$(resolve_web_proxy_target "$variant")"
  if [[ "$variant" == "portal-web" ]]; then
    log_info "生效端口: $web_port | 后端上游目标: $proxy_target"
  else
    log_info "生效端口: $web_port | 开发代理目标: $proxy_target"
  fi

  read_web_state "$variant"
  local port_pids
  port_pids="$(get_port_pids "$web_port" || true)"
  if [[ -n "$port_pids" ]]; then
    if [[ -n "$WEB_STATE_PID" ]] && is_pid_alive "$WEB_STATE_PID" "$WEB_STATE_WINPID"; then
      log_ok "端口 $web_port 由本脚本纳管前端监听中 (PID: $WEB_STATE_PID)"
    else
      log_warn "端口 $web_port 已被外部进程占用 (PID: $(printf '%s' "$port_pids" | tr '\n' ' '))"
    fi
  else
    log_ok "端口 $web_port 当前空闲可用"
  fi

  if [[ "$failed" == "true" ]]; then
    exit 1
  fi
}

web_start() {
  local variant="${1:-admin-web}"
  local web_dir repo_name dist_dir key
  web_dir="$(web_dir_for "$variant")"
  repo_name="$(web_repo_name_for "$variant")"
  dist_dir="$(web_dist_dir_for "$variant")"
  key="$(web_state_key_for "$variant")"

  ensure_web_repo "$variant"
  check_web_toolchain
  check_web_deps "$variant"
  read_web_state "$variant"

  local web_port
  web_port="$(resolve_web_port "$variant")"
  local run_mode="dev"
  if [[ "$OPT_PREVIEW" == "true" ]]; then
    run_mode="preview"
  fi

  # 1. 幂等检查
  if [[ -n "$WEB_STATE_PID" ]] && is_pid_alive "$WEB_STATE_PID" "$WEB_STATE_WINPID"; then
    local running_port="${WEB_STATE_PORT:-$web_port}"
    if is_port_listening "$running_port"; then
      log_ok "$repo_name 已在运行中 (PID: $WEB_STATE_PID | Mode: ${WEB_STATE_MODE:-dev} | Port: $running_port)"
      return 0
    fi
  fi

  if [[ -f "$WEB_PID_FILE" || -f "$WEB_META_FILE" ]]; then
    clear_web_state "$variant"
  fi

  # 2. 端口占用拦截
  local existing_pids
  existing_pids="$(get_port_pids "$web_port" || true)"
  if [[ -n "$existing_pids" ]]; then
    log_err "前端端口 $web_port 已被其他进程占用 (PID: $(printf '%s' "$existing_pids" | tr '\n' ' '))，请先停止占用进程或改用 --web-port"
    exit 1
  fi

  # 3. 构建控制
  if [[ "$OPT_BUILD" == "true" ]]; then
    web_build "$variant"
  elif [[ "$run_mode" == "preview" ]]; then
    if [[ "$variant" == "portal-web" ]]; then
      if [[ ! -d "$dist_dir" || ! -f "$dist_dir/server-entry.mjs" ]]; then
        log_info "preview 模式未检测到 build/server-entry.mjs，自动执行门户端构建..."
        web_build "$variant"
      fi
    elif [[ ! -d "$dist_dir" ]]; then
      log_info "preview 模式未检测到 dist 目录，自动执行前端构建..."
      web_build "$variant"
    fi
  fi

  mkdir -p "$LOG_DIR" "$PID_DIR"
  local log_file="$LOG_DIR/${key}.log"
  local cmd_args=()
  if [[ "$variant" == "admin-web-vben" ]]; then
    if [[ "$run_mode" == "preview" ]]; then
      cmd_args=("pnpm" "-F" "@ateng-solid/web-solid" "run" "preview" "--host" "--port" "$web_port")
    else
      cmd_args=("pnpm" "-F" "@ateng-solid/web-solid" "run" "dev" "--port" "$web_port")
    fi
  elif [[ "$variant" == "mp" ]]; then
    if [[ "$run_mode" == "preview" ]]; then
      cmd_args=("pnpm" "run" "preview" "--host" "--port" "$web_port")
    else
      cmd_args=("env" "VITE_PORT=$web_port" "pnpm" "run" "dev")
    fi
  elif [[ "$variant" == "portal-web" ]]; then
    # 门户 SSR 统一以环境变量显式注入 HOST/PORT/API_UPSTREAM，规避无值 --host 与宿主 HOSTNAME 劫持
    local portal_host="${PORTAL_HOST:-}"
    if [[ -z "$portal_host" ]]; then
      portal_host="$(read_env_key_from_file "$PORTAL_WEB_DIR/.env.local" "HOST")"
    fi
    portal_host="${portal_host:-127.0.0.1}"
    local portal_upstream="${API_UPSTREAM:-$(resolve_web_proxy_target "portal-web")}"
    cmd_args=(
      "env"
      "HOST=${portal_host}"
      "PORT=${web_port}"
      "API_UPSTREAM=${portal_upstream}"
    )
    if [[ -n "${PORTAL_CACHE_TTL_MS:-}" ]]; then
      cmd_args+=("PORTAL_CACHE_TTL_MS=${PORTAL_CACHE_TTL_MS}")
    fi
    if [[ "$run_mode" == "preview" ]]; then
      cmd_args+=("pnpm" "run" "preview")
    else
      cmd_args+=("pnpm" "run" "dev")
    fi
  else
    if [[ "$run_mode" == "preview" ]]; then
      cmd_args=("pnpm" "run" "preview" "--host" "--port" "$web_port")
    else
      cmd_args=("pnpm" "run" "dev" "--port" "$web_port")
      if [[ -d "$web_dir/.yalc/@atengk" ]]; then
        local has_force_arg=false
        local warg
        if [[ "${#RESOLVED_WEB_ARGS_ARR[@]}" -gt 0 ]]; then
          for warg in "${RESOLVED_WEB_ARGS_ARR[@]}"; do
            if [[ "$warg" == "--force" ]]; then
              has_force_arg=true
              break
            fi
          done
        fi
        if [[ "$has_force_arg" == "false" ]]; then
          cmd_args+=("--force")
        fi
      fi
    fi
  fi

  if [[ "${#RESOLVED_WEB_ARGS_ARR[@]}" -gt 0 ]]; then
    cmd_args+=("${RESOLVED_WEB_ARGS_ARR[@]}")
  fi

  log_info "正在启动 $repo_name (Mode: $run_mode | Port: $web_port)..."
  if [[ "${#RESOLVED_WEB_ARGS_ARR[@]}" -gt 0 ]]; then
    log_info "前端附加启动参数: ${RESOLVED_WEB_ARGS_ARR[*]}"
  fi

  if [[ "$OPT_FG" == "true" ]]; then
    log_info "当前为前台模式，按 Ctrl+C 停止前端服务"
    cd "$web_dir" || exit 1
    exec "${cmd_args[@]}"
  fi

  (
    cd "$web_dir" || exit 1
    nohup "${cmd_args[@]}" >> "$log_file" 2>&1 < /dev/null &
    printf '%s' "$!" > "$PID_DIR/.${key}.spawn.pid"
  )

  local spawned_pid
  spawned_pid="$(cat "$PID_DIR/.${key}.spawn.pid")"
  rm -f "$PID_DIR/.${key}.spawn.pid"

  local winpid=""
  if is_windows; then
    winpid="$(get_winpid_for_msys_pid "$spawned_pid" || true)"
  fi

  write_web_state "$variant" "$spawned_pid" "$winpid" "" "$web_port" "$run_mode"

  local default_timeout=30
  if [[ "$variant" == "portal-web" ]]; then
    default_timeout=45
  fi
  local timeout="${OPT_START_TIMEOUT:-$default_timeout}"
  local elapsed=0
  local ready=false
  while [[ "$elapsed" -lt "$timeout" ]]; do
    # 注意：pnpm dev 启动期间如果父壳提前交接给子 node 进程，优先按端口监听与 PID 共同判定；
    # portal-web 叠加 HTTP GET /healthz=200 二次探活，消除 SSR 首编译窗口瞬态 502/超时
    if is_port_listening "$web_port"; then
      if [[ "$variant" != "portal-web" ]] || is_http_healthz_ok "$web_port"; then
        ready=true
        break
      fi
    fi
    if ! is_pid_alive "$spawned_pid" "$winpid"; then
      log_err "前端进程启动过程中异常退出，最后 30 行日志 ($log_file)："
      [[ -f "$log_file" ]] && tail -n 30 "$log_file" >&2 || true
      clear_web_state "$variant"
      exit 1
    fi
    sleep 1
    elapsed=$((elapsed + 1))
  done

  if [[ "$ready" != "true" ]]; then
    if [[ "$variant" == "portal-web" ]]; then
      log_err "等待门户端口 $web_port (/healthz 返回 200) 就绪超时 (${timeout}s)，正在清理并回显末尾日志："
    else
      log_err "等待前端端口 $web_port 就绪超时 (${timeout}s)，正在清理并回显末尾日志："
    fi
    stop_process_tree "$spawned_pid" "$winpid" "" 5
    clear_web_state "$variant"
    [[ -f "$log_file" ]] && tail -n 30 "$log_file" >&2 || true
    exit 1
  fi

  local port_pid
  port_pid="$(get_port_pids "$web_port" | head -n 1 || true)"
  write_web_state "$variant" "$spawned_pid" "$winpid" "$port_pid" "$web_port" "$run_mode"

  log_ok "$repo_name 启动成功！"
  printf "  - 访问地址: http://localhost:%s\n" "$web_port"
  printf "  - 运行模式: %s\n" "$run_mode"
  printf "  - 进程标识: PID=%s%s\n" "$spawned_pid" "${port_pid:+ (LISTEN_PID=$port_pid)}"
  printf "  - 日志文件: %s\n" "$log_file"
}

is_managed_port_alive() {
  local port="$1"
  local expected_pid="${2:-}"
  [[ -n "$expected_pid" ]] || return 1
  local pids p
  pids="$(get_port_pids "$port" || true)"
  while IFS= read -r p; do
    [[ "$p" == "$expected_pid" ]] && return 0
  done <<< "$pids"
  return 1
}

web_stop() {
  local variant="${1:-admin-web}"
  local repo_name
  repo_name="$(web_repo_name_for "$variant")"
  read_web_state "$variant"
  local target_port="${WEB_STATE_PORT:-}"
  if [[ -z "$target_port" ]]; then
    target_port="$(resolve_web_port "$variant")"
  fi

  if [[ -n "$WEB_STATE_PID" ]] && { is_pid_alive "$WEB_STATE_PID" "$WEB_STATE_WINPID" || is_managed_port_alive "$target_port" "$WEB_STATE_PORT_PID"; }; then
    log_info "正在停止 $repo_name (PID: $WEB_STATE_PID | Port: $target_port)..."
    stop_process_tree "$WEB_STATE_PID" "$WEB_STATE_WINPID" "$WEB_STATE_PORT_PID" "$OPT_STOP_TIMEOUT"
    clear_web_state "$variant"

    # 若仍有子进程残留占住该端口且它曾属于本次启动的 PORT_PID，二次收尾
    local leftover_pids p
    leftover_pids="$(get_port_pids "$target_port" || true)"
    if [[ -n "$leftover_pids" ]] && [[ -n "$WEB_STATE_PORT_PID" ]]; then
      while IFS= read -r p; do
        [[ -n "$p" ]] || continue
        if [[ "$p" == "$WEB_STATE_PORT_PID" || "$OPT_FORCE" == "true" ]]; then
          if is_windows; then
            kill_windows_pid_tree "$p" true
          else
            kill -KILL "$p" 2>/dev/null || true
          fi
        fi
      done <<< "$leftover_pids"
    fi
    log_ok "$repo_name 已停止"
    return 0
  fi

  clear_web_state "$variant"

  local external_pids
  external_pids="$(get_port_pids "$target_port" || true)"
  if [[ -z "$external_pids" ]]; then
    log_info "$repo_name 未运行（端口 $target_port 空闲）"
    return 0
  fi

  if [[ "$OPT_FORCE" != "true" ]]; then
    log_warn "未发现脚本纳管的前端 PID，但端口 $target_port 正被外部进程占用 (PID: $(printf '%s' "$external_pids" | tr '\n' ' '))；为避免误杀已跳过（强制清理请加 --force）"
    return 0
  fi

  log_warn "正在按 --force 强制清理前端端口 $target_port 上的外部进程: $(printf '%s' "$external_pids" | tr '\n' ' ')..."
  local p
  while IFS= read -r p; do
    [[ -n "$p" ]] || continue
    if is_windows; then
      kill_windows_pid_tree "$p" true
    else
      kill -TERM "$p" 2>/dev/null || true
    fi
  done <<< "$external_pids"
  sleep 1
  if ! is_windows; then
    local remain_pids
    remain_pids="$(get_port_pids "$target_port" || true)"
    while IFS= read -r p; do
      [[ -n "$p" ]] || continue
      kill -KILL "$p" 2>/dev/null || true
    done <<< "$remain_pids"
  fi
  if is_port_listening "$target_port"; then
    log_err "强制清理前端端口 $target_port 失败，请手动排查"
    exit 1
  fi
  log_ok "已强制释放前端端口 $target_port"
}

web_status() {
  local variant="${1:-admin-web}"
  local repo_name
  repo_name="$(web_repo_name_for "$variant")"
  read_web_state "$variant"
  local target_port="${WEB_STATE_PORT:-}"
  if [[ -z "$target_port" ]]; then
    target_port="$(resolve_web_port "$variant")"
  fi
  local port_pids
  port_pids="$(get_port_pids "$target_port" || true)"

  printf "\n%b=== %s Status ===%b\n" "${C_BOLD}" "$repo_name" "${C_RESET}"
  if [[ -n "$WEB_STATE_PID" ]] && { is_pid_alive "$WEB_STATE_PID" "$WEB_STATE_WINPID" || is_managed_port_alive "$target_port" "$WEB_STATE_PORT_PID"; }; then
    local listen_desc="端口监听中"
    if ! is_port_listening "$target_port"; then
      listen_desc="启动中/端口未就绪"
    fi
    printf "%b[RUNNING]%b %s [mode:%s | port:%s | pid:%s%s | %s]\n" \
      "${C_GREEN}" "${C_RESET}" "$repo_name" "${WEB_STATE_MODE:-dev}" "$target_port" "$WEB_STATE_PID" \
      "${WEB_STATE_PORT_PID:+ | listen_pid:$WEB_STATE_PORT_PID}" "$listen_desc"
    printf "          url: http://localhost:%s\n" "$target_port"
    printf "          log: %s\n" "$WEB_STATE_LOG"
    if [[ -n "$WEB_STATE_STARTED_AT" ]]; then
      printf "          started: %s\n" "$WEB_STATE_STARTED_AT"
    fi
    return 0
  fi

  if [[ -n "$port_pids" ]]; then
    printf "%b[EXTERNAL]%b 端口 %s 被非脚本进程占用 (PID: %s)\n" \
      "${C_YELLOW}" "${C_RESET}" "$target_port" "$(printf '%s' "$port_pids" | tr '\n' ' ')"
    return 0
  fi

  printf "%b[STOPPED]%b %s 未运行 (默认端口: %s)\n" "${C_CYAN}" "${C_RESET}" "$repo_name" "$target_port"
}

web_logs() {
  local variant="${1:-admin-web}"
  local key log_file
  key="$(web_state_key_for "$variant")"
  log_file="$LOG_DIR/${key}.log"
  if [[ ! -f "$log_file" ]]; then
    log_warn "前端日志文件尚不存在: $log_file"
    exit 1
  fi
  if [[ "$OPT_FOLLOW" == "true" ]]; then
    log_info "正在追踪前端日志 (Ctrl+C 退出): $log_file"
    tail -n "$OPT_LINES" -f "$log_file"
  else
    tail -n "$OPT_LINES" "$log_file"
  fi
}

# ==============================================================================
# 非 Web 原生 Flutter App（ateng-solid-app）独立静态函数族
# ==============================================================================

ensure_app_repo() {
  if [[ ! -d "$APP_DIR" || ! -f "$APP_DIR/pubspec.yaml" ]]; then
    log_err "未找到原生 App 工程目录: $APP_DIR（若未检出子仓，请先运行 bash scripts/workspace.sh sync）"
    exit 1
  fi
}

print_app_native_guidance() {
  local subcmd="$1"
  local srv_port
  srv_port="$(resolve_server_port)"
  log_err "ateng-solid-app 为 Flutter 原生端，无本地 HTTP Dev Server 端口或后台守护进程，不支持 solid.sh ${subcmd} app"
  printf "  请进入 ateng-solid-app/ 按需执行原生调试或测试命令：\n" >&2
  printf "  - 启动调试: flutter run --dart-define-from-file=config/dart_defines.local.json\n" >&2
  printf "  - 离线单测: flutter test --exclude-tags live-backend\n" >&2
  printf "  - 真连冒烟: SOLID_LIVE_API_BASE_URL=http://127.0.0.1:%s flutter test --tags live-backend --run-skipped\n" "$srv_port" >&2
  printf "  - 全栈协议验收: bash scripts/solid.sh test all --suite app（零依赖 28002 与模拟器）\n" >&2
  printf "  - 静态巡检与构建: bash scripts/solid.sh check app | bash scripts/solid.sh build app [--apk]\n" >&2
  exit 1
}

app_check() {
  local allow_missing_sdk="${1:-false}"
  ensure_app_repo
  printf "\n%b=== ateng-solid-app 原生工程环境巡检 ===%b\n" "${C_BOLD}" "${C_RESET}"
  log_ok "已检测到 pubspec.yaml: $APP_DIR/pubspec.yaml"

  local missing_sdk=false
  if command -v flutter >/dev/null 2>&1; then
    local fver
    fver="$(flutter --version 2>/dev/null | head -n 1 | tr -d '\r')"
    log_ok "Flutter SDK 就绪: ${fver:-已安装}"
  else
    missing_sdk=true
    if [[ "$allow_missing_sdk" == "true" ]]; then
      log_warn "未检测到 flutter 命令（可选原生端，check all 仅告警放行）"
    else
      log_err "未检测到 flutter 命令，请先安装 Flutter SDK 并加入 PATH"
    fi
  fi

  if command -v dart >/dev/null 2>&1; then
    local dver
    dver="$(dart --version 2>&1 | head -n 1 | tr -d '\r')"
    log_ok "Dart SDK 就绪: ${dver:-已安装}"
  else
    missing_sdk=true
    if [[ "$allow_missing_sdk" == "true" ]]; then
      log_warn "未检测到 dart 命令（可选原生端，check all 仅告警放行）"
    else
      log_err "未检测到 dart 命令，请先安装 Dart SDK（通常随 Flutter SDK 提供）"
    fi
  fi

  if [[ -f "$APP_DIR/.dart_tool/package_config.json" ]]; then
    log_ok "Dart 依赖已解析 (.dart_tool/package_config.json)"
  else
    log_warn "未检测到 .dart_tool/package_config.json（请进入 ateng-solid-app 执行 flutter pub get）"
  fi

  if [[ -f "$APP_DIR/config/dart_defines.local.json" ]]; then
    log_ok "已检测到本地运行定义: config/dart_defines.local.json"
  else
    log_warn "未检测到 config/dart_defines.local.json（请复制 config/dart_defines.example.json 后按需覆写）"
  fi

  local srv_port
  srv_port="$(resolve_server_port)"
  log_info "建议调试后端基址: iOS/adb reverse http://127.0.0.1:${srv_port} | Android 模拟器 http://10.0.2.2:${srv_port}"

  if [[ "$missing_sdk" == "true" && "$allow_missing_sdk" != "true" ]]; then
    return 1
  fi
  return 0
}

app_build() {
  ensure_app_repo
  if ! command -v flutter >/dev/null 2>&1 || ! command -v dart >/dev/null 2>&1; then
    log_err "构建 ateng-solid-app 需要本机安装 flutter 与 dart SDK"
    exit 1
  fi

  cd "$APP_DIR" || exit 1
  log_info "正在拉取 ateng-solid-app 依赖 (flutter pub get)..."
  flutter pub get
  log_info "正在执行格式校验 (dart format --output=none --set-exit-if-changed .)..."
  dart format --output=none --set-exit-if-changed .
  log_info "正在执行严格静态分析 (flutter analyze --fatal-infos)..."
  flutter analyze --fatal-infos
  log_info "正在执行离线单元与组件测试 (flutter test --exclude-tags live-backend)..."
  flutter test --exclude-tags live-backend
  log_info "正在执行 EXT:MALL 裁剪边界校验 (bash scripts/check-mall-prune.sh)..."
  bash scripts/check-mall-prune.sh
  if [[ "$OPT_APK" == "true" ]]; then
    log_info "正在构建 Android Debug APK (flutter build apk --debug)..."
    flutter build apk --debug
  fi
  log_ok "ateng-solid-app 离线门禁与构建完成"
}

app_status() {
  local srv_port
  srv_port="$(resolve_server_port)"
  printf "\n%b=== ateng-solid-app Status ===%b\n" "${C_BOLD}" "${C_RESET}"
  if [[ ! -d "$APP_DIR" || ! -f "$APP_DIR/pubspec.yaml" ]]; then
    printf "%b[MISSING]%b ateng-solid-app 尚未检出（执行 bash scripts/workspace.sh sync 拉取）\n" "${C_YELLOW}" "${C_RESET}"
    return 0
  fi

  local sdk_state="SDK未安装"
  if command -v flutter >/dev/null 2>&1 && command -v dart >/dev/null 2>&1; then
    sdk_state="$(flutter --version 2>/dev/null | head -n 1 | tr -d '\r')"
    [[ -z "$sdk_state" ]] && sdk_state="SDK已就绪"
  fi
  local deps_state="待执行 flutter pub get"
  [[ -f "$APP_DIR/.dart_tool/package_config.json" ]] && deps_state="依赖已就绪"
  printf "%b[NATIVE]%b ateng-solid-app（无本地 Web 监听端口/后台 PID）\n" "${C_CYAN}" "${C_RESET}"
  printf "         toolchain: %s | %s\n" "$sdk_state" "$deps_state"
  printf "         debug api: http://127.0.0.1:%s（iOS / adb reverse） | http://10.0.2.2:%s（Android 模拟器）\n" "$srv_port" "$srv_port"
}

# ==============================================================================
# 双态混合跨平台桌面工作台（ateng-solid-desktop）函数族
#   - 默认模式：后台托管 Vite 28003 预览服务（完整 PID/日志/停止/重启闭环）
#   - --native：前台直起 pnpm tauri dev 原生桌面窗口（防后台孤儿窗口）
#   - build：默认 8 步离线全量门禁，支持 --frontend-only 与 --bundle
# ==============================================================================

ensure_desktop_repo() {
  if [[ ! -d "$DESKTOP_DIR" || ! -f "$DESKTOP_DIR/package.json" || ! -f "$DESKTOP_DIR/src-tauri/Cargo.toml" || ! -f "$DESKTOP_DIR/src-tauri/tauri.conf.json" ]]; then
    log_err "未找到完整的桌面端工程目录: $DESKTOP_DIR（需含 package.json 与 src-tauri/{Cargo.toml,tauri.conf.json}；若未检出子仓请先运行 bash scripts/workspace.sh sync）"
    exit 1
  fi
}

# Windows 宿主探测 Visual Studio C++ Build Tools (MSVC cl.exe / link.exe)
# 注意：Git Bash 自带 /usr/bin/link.exe（GNU coreutils 硬链接工具），不能直接用 command -v link 误判
detect_windows_msvc_linker() {
  if ! is_windows; then
    return 0
  fi
  if command -v cl.exe >/dev/null 2>&1 || command -v cl >/dev/null 2>&1; then
    return 0
  fi
  local link_bin=""
  link_bin="$(command -v link 2>/dev/null || true)"
  if [[ -n "$link_bin" && "$link_bin" != /usr/bin/* && "$link_bin" != /bin/* ]]; then
    return 0
  fi
  local vswhere_bin="" vs_install=""
  for vswhere_bin in \
    "/c/Program Files (x86)/Microsoft Visual Studio/Installer/vswhere.exe" \
    "/c/Program Files/Microsoft Visual Studio/Installer/vswhere.exe"; do
    if [[ -x "$vswhere_bin" ]]; then
      vs_install="$("$vswhere_bin" -latest -products '*' -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath 2>/dev/null | tr -d '\r' || true)"
      if [[ -n "$vs_install" ]]; then
        return 0
      fi
    fi
  done
  local cl_path=""
  for cl_path in \
    "/c/Program Files/Microsoft Visual Studio/"*/*"/VC/Tools/MSVC/"*"/bin/"*/*/cl.exe \
    "/c/Program Files (x86)/Microsoft Visual Studio/"*/*"/VC/Tools/MSVC/"*"/bin/"*/*/cl.exe; do
    if [[ -f "$cl_path" ]]; then
      return 0
    fi
  done
  return 1
}

print_windows_msvc_guidance() {
  printf "  Windows 编译 Rust/Tauri 原生目标需要 Visual Studio C++ Build Tools (MSVC cl.exe / link.exe 与 Windows SDK)：\n" >&2
  printf "  - 推荐一键安装: winget install Microsoft.VisualStudio.2022.BuildTools --override \"--wait --passive --add Microsoft.VisualStudio.Workload.VCTools --includeRecommended\"\n" >&2
  printf "  - 或下载 Visual Studio Build Tools 并勾选「使用 C++ 的桌面开发」(Desktop development with C++)\n" >&2
  printf "  - 无 MSVC 环境下仍可执行纯前端流程: bash scripts/solid.sh start desktop | bash scripts/solid.sh build desktop --frontend-only\n" >&2
}

print_desktop_test_guidance() {
  log_err "ateng-solid-desktop 遵循零 OS GUI WebDriver 红线，不支持直接运行 solid.sh test desktop"
  printf "  请按需选择以下离线门禁或全栈黑盒协议验收入口：\n" >&2
  printf "  - 前端 5 步离线门禁: bash scripts/solid.sh build desktop --frontend-only\n" >&2
  printf "  - 完整 8 步离线门禁（前端 5 步 + Rust 3 步）: bash scripts/solid.sh build desktop\n" >&2
  printf "  - 全栈桌面协议双态验收（零启动 28003 / 零桌面 GUI）: bash scripts/solid.sh test all --suite desktop\n" >&2
  printf "  - 单扩展协议回归: bash scripts/solid.sh test all --suite ext-desktop | bash scripts/solid.sh test all --suite ext-workspace\n" >&2
  printf "  - 本地预览 / 原生窗口调试: bash scripts/solid.sh start desktop | bash scripts/solid.sh start desktop --native\n" >&2
  exit 1
}

desktop_check() {
  local allow_missing_rust="${1:-false}"
  ensure_desktop_repo
  printf "\n%b=== ateng-solid-desktop 双态桌面工程环境巡检 ===%b\n" "${C_BOLD}" "${C_RESET}"
  log_ok "工程骨架完整: package.json + src-tauri/{Cargo.toml,tauri.conf.json}"

  local failed=false
  local missing_rust=false

  # 1. 前端工具链、依赖与本地环境覆写
  check_web_toolchain || failed=true
  check_web_deps "desktop" || failed=true

  if [[ -f "$DESKTOP_DIR/.env.local" ]]; then
    log_ok "已检测到本地环境覆写: .env.local"
  elif [[ -f "$DESKTOP_DIR/.env.development" ]]; then
    log_ok "使用默认开发配置: .env.development（如需自定义可复制 .env.example 为 .env.local）"
  else
    log_warn "未检测到 .env.development 或 .env.local ($DESKTOP_DIR)"
  fi

  local desktop_port proxy_target
  desktop_port="$(resolve_web_port "desktop")"
  proxy_target="$(resolve_web_proxy_target "desktop")"
  log_info "生效 Vite 端口: $desktop_port | 默认后端地址: $proxy_target"

  read_web_state "desktop"
  local port_pids
  port_pids="$(get_port_pids "$desktop_port" || true)"
  if [[ -n "$port_pids" ]]; then
    if [[ -n "$WEB_STATE_PID" ]] && is_pid_alive "$WEB_STATE_PID" "$WEB_STATE_WINPID"; then
      log_ok "端口 $desktop_port 由本脚本纳管桌面前端预览监听中 (PID: $WEB_STATE_PID)"
    else
      log_warn "端口 $desktop_port 已被外部进程占用 (PID: $(printf '%s' "$port_pids" | tr '\n' ' '))"
    fi
  else
    log_ok "端口 $desktop_port 当前空闲可用"
  fi

  # 2. Rust 工具链与 Windows MSVC 链接器巡检
  if command -v rustc >/dev/null 2>&1; then
    local rustc_ver
    rustc_ver="$(rustc --version 2>/dev/null | head -n 1 | tr -d '\r')"
    log_ok "Rust 编译器就绪: ${rustc_ver:-已安装}"
  else
    missing_rust=true
    if [[ "$allow_missing_rust" == "true" ]]; then
      log_warn "未检测到 rustc 命令（check all 仅告警放行；如需原生窗口或 Rust 门禁请通过 https://rustup.rs 安装）"
    else
      log_err "未检测到 rustc 命令，请先安装 Rust 工具链 (https://rustup.rs)；若仅做浏览器预览可使用 start desktop 或 build desktop --frontend-only"
    fi
  fi

  if command -v cargo >/dev/null 2>&1; then
    local cargo_ver
    cargo_ver="$(cargo --version 2>/dev/null | head -n 1 | tr -d '\r')"
    log_ok "Cargo 包管理器就绪: ${cargo_ver:-已安装}"
  else
    missing_rust=true
    if [[ "$allow_missing_rust" == "true" ]]; then
      log_warn "未检测到 cargo 命令（check all 仅告警放行；如需原生窗口或 Rust 门禁请通过 https://rustup.rs 安装）"
    else
      log_err "未检测到 cargo 命令，请先安装 Rust 工具链 (https://rustup.rs)；若仅做浏览器预览可使用 start desktop 或 build desktop --frontend-only"
    fi
  fi

  if is_windows; then
    if detect_windows_msvc_linker; then
      log_ok "Windows MSVC C++ 链接器就绪 (Visual Studio C++ Build Tools)"
    else
      log_warn "未检测到 Windows MSVC C++ 链接器 (cl.exe / link.exe)，本地 Rust 编译与原生打包将受阻"
      print_windows_msvc_guidance
    fi
  fi

  if [[ "$failed" == "true" ]]; then
    return 1
  fi
  if [[ "$missing_rust" == "true" && "$allow_missing_rust" != "true" ]]; then
    return 1
  fi
  return 0
}

desktop_build() {
  ensure_desktop_repo
  check_web_toolchain
  check_web_deps "desktop"

  cd "$DESKTOP_DIR" || exit 1
  local total_steps="8"
  if [[ "$OPT_FRONTEND_ONLY" == "true" ]]; then
    total_steps="5"
  fi

  # 1. 前端 5 步离线门禁（含真裁剪守卫，全模式执行）
  log_info "[desktop 1/${total_steps}] 正在执行 TypeScript 静态类型检查 (pnpm typecheck)..."
  pnpm typecheck
  log_info "[desktop 2/${total_steps}] 正在执行 ESLint 规范检查 (pnpm lint)..."
  pnpm lint
  log_info "[desktop 3/${total_steps}] 正在执行前端单元测试 (pnpm test)..."
  pnpm test
  log_info "[desktop 4/${total_steps}] 正在构建前端静态产物 (pnpm build)..."
  pnpm build
  log_info "[desktop 5/${total_steps}] 正在执行桌面扩展真裁剪守卫 (pnpm check:ext-prune)..."
  pnpm check:ext-prune

  if [[ "$OPT_FRONTEND_ONLY" == "true" ]]; then
    log_ok "ateng-solid-desktop 前端 5 步离线门禁全部通过（已按 --frontend-only 跳过 Rust 与原生打包）"
    return 0
  fi

  # 2. Rust 3 步离线门禁（与 ateng-solid-desktop/AGENTS.md 1:1 对齐）
  if ! command -v cargo >/dev/null 2>&1 || ! command -v rustc >/dev/null 2>&1; then
    log_err "未检测到 rustc/cargo 工具链，无法执行 Rust 离线门禁；请安装 Rust (https://rustup.rs) 或追加 --frontend-only 仅校验前端 5 步"
    exit 1
  fi
  if is_windows && ! detect_windows_msvc_linker; then
    log_err "Windows 宿主未检测到 MSVC C++ 链接器 (cl.exe / link.exe)，无法编译 Rust/Tauri 原生目标"
    print_windows_msvc_guidance
    exit 1
  fi

  log_info "[desktop 6/8] 正在执行 Rust 格式校验 (cargo fmt --all -- --check)..."
  cargo fmt --manifest-path src-tauri/Cargo.toml --all -- --check
  log_info "[desktop 7/8] 正在执行 Rust Clippy 零告警静态检查 (cargo clippy --all-targets -- -D warnings)..."
  cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings
  log_info "[desktop 8/8] 正在执行 Rust 单元测试 (cargo test)..."
  cargo test --manifest-path src-tauri/Cargo.toml

  # 3. 可选原生安装包打包
  if [[ "$OPT_BUNDLE" == "true" ]]; then
    log_info "[desktop bundle] 正在构建跨平台原生桌面安装包 (pnpm tauri build)..."
    pnpm tauri build
    log_ok "ateng-solid-desktop 8 步离线门禁与原生安装包构建完成: $DESKTOP_DIR/src-tauri/target/release/bundle"
  else
    log_ok "ateng-solid-desktop 8 步离线全量门禁全部通过"
  fi
}

desktop_status() {
  local srv_port
  srv_port="$(resolve_server_port)"
  if [[ ! -d "$DESKTOP_DIR" || ! -f "$DESKTOP_DIR/package.json" ]]; then
    printf "\n%b=== ateng-solid-desktop Status ===%b\n" "${C_BOLD}" "${C_RESET}"
    printf "%b[MISSING]%b ateng-solid-desktop 尚未检出（执行 bash scripts/workspace.sh sync 拉取）\n" "${C_YELLOW}" "${C_RESET}"
    return 0
  fi

  web_status "desktop"

  local rust_state="Rust工具链未安装"
  if command -v rustc >/dev/null 2>&1 && command -v cargo >/dev/null 2>&1; then
    local rustc_ver
    rustc_ver="$(rustc --version 2>/dev/null | head -n 1 | tr -d '\r')"
    rust_state="${rustc_ver:-Rust已就绪}"
  fi
  local deps_state="待执行 pnpm install"
  [[ -d "$DESKTOP_DIR/node_modules" ]] && deps_state="前端依赖已就绪"
  local msvc_suffix=""
  if is_windows; then
    if detect_windows_msvc_linker; then
      msvc_suffix=" | MSVC已就绪"
    else
      msvc_suffix=" | MSVC未安装"
    fi
  fi
  printf "%b[DESKTOP]%b toolchain: %s | %s%s\n" "${C_CYAN}" "${C_RESET}" "$rust_state" "$deps_state" "$msvc_suffix"
  printf "          suggest api: http://127.0.0.1:%s | native: bash scripts/solid.sh start desktop --native\n" "$srv_port"
}

desktop_start() {
  ensure_desktop_repo
  if [[ "$OPT_NATIVE" == "true" ]]; then
    check_web_toolchain
    check_web_deps "desktop"
    if ! command -v cargo >/dev/null 2>&1 || ! command -v rustc >/dev/null 2>&1; then
      log_err "启动 Tauri 原生桌面窗口需要本机安装 rustc 与 cargo (https://rustup.rs)；若仅做浏览器预览请省略 --native"
      exit 1
    fi
    if is_windows && ! detect_windows_msvc_linker; then
      log_err "Windows 宿主未检测到 MSVC C++ 链接器 (cl.exe / link.exe)，无法启动 Tauri 原生桌面窗口"
      print_windows_msvc_guidance
      exit 1
    fi
    local dev_port="28003"
    local existing_pids
    existing_pids="$(get_port_pids "$dev_port" || true)"
    if [[ -n "$existing_pids" ]]; then
      log_err "桌面默认开发端口 ${dev_port} 已被占用 (PID: $(printf '%s' "$existing_pids" | tr '\n' ' '))，请先停止占用进程（若为本脚本托管预览进程请先执行 bash scripts/solid.sh stop desktop）"
      exit 1
    fi
    log_info "正在前台启动 ateng-solid-desktop 原生桌面开发窗口 (pnpm tauri dev | 端口: ${dev_port}，按 Ctrl+C 退出)..."
    cd "$DESKTOP_DIR" || exit 1
    if [[ "${#TRAILING_ARGS[@]}" -gt 0 ]]; then
      exec pnpm tauri dev "${TRAILING_ARGS[@]}"
    else
      exec pnpm tauri dev
    fi
  fi

  web_start "desktop"
}

desktop_stop() {
  web_stop "desktop"
}

desktop_logs() {
  web_logs "desktop"
}

tail_stream_with_tag() {
  local tag="$1"
  local color="$2"
  local file="$3"
  local line
  while IFS= read -r line; do
    printf "%b[%s]%b %s\n" "$color" "$tag" "$C_RESET" "$line"
  done < <(tail -n "$OPT_LINES" -f "$file")
}

cmd_logs_all() {
  local available_tags=()
  local available_files=()
  local available_colors=()

  if [[ "$OPT_MODE" == "cloud" ]]; then
    local shell srv_log shell_color_val
    for shell in system auth gateway; do
      srv_log="$LOG_DIR/cloud-${shell}.log"
      if [[ "$OPT_ERROR_LOG" == "true" && -f "$LOG_DIR/ateng-solid-cloud-${shell}-error.log" ]]; then
        srv_log="$LOG_DIR/ateng-solid-cloud-${shell}-error.log"
      fi
      if [[ -f "$srv_log" ]]; then
        case "$shell" in
          system) shell_color_val="${C_CYAN}" ;;
          auth) shell_color_val="${C_YELLOW}" ;;
          gateway) shell_color_val="${C_CYAN}" ;;
        esac
        available_tags+=("cloud-${shell}")
        available_files+=("$srv_log")
        available_colors+=("$shell_color_val")
      fi
    done
  else
    local srv_log="$LOG_DIR/server.log"
    if [[ "$OPT_ERROR_LOG" == "true" && -f "$LOG_DIR/ateng-solid-server-error.log" ]]; then
      srv_log="$LOG_DIR/ateng-solid-server-error.log"
    fi
    if [[ -f "$srv_log" ]]; then
      available_tags+=("server")
      available_files+=("$srv_log")
      available_colors+=("${C_CYAN}")
    fi
  fi

  local web_log="$LOG_DIR/admin-web.log"
  if [[ -f "$web_log" ]]; then
    available_tags+=("admin-web")
    available_files+=("$web_log")
    available_colors+=("${C_GREEN}")
  fi

  local vben_log="$LOG_DIR/admin-web-vben.log"
  if [[ -f "$vben_log" ]]; then
    available_tags+=("admin-web-vben")
    available_files+=("$vben_log")
    available_colors+=("${C_GREEN}")
  fi

  local mp_log="$LOG_DIR/mp.log"
  if [[ -f "$mp_log" ]]; then
    available_tags+=("mp")
    available_files+=("$mp_log")
    available_colors+=("${C_GREEN}")
  fi

  local desktop_log="$LOG_DIR/desktop.log"
  if [[ -f "$desktop_log" ]]; then
    available_tags+=("desktop")
    available_files+=("$desktop_log")
    available_colors+=("${C_GREEN}")
  fi

  local portal_log="$LOG_DIR/portal-web.log"
  if [[ -f "$portal_log" ]]; then
    available_tags+=("portal-web")
    available_files+=("$portal_log")
    available_colors+=("${C_GREEN}")
  fi

  if [[ "${#available_files[@]}" -eq 0 ]]; then
    if [[ "$OPT_MODE" == "cloud" ]]; then
      log_warn "暂未找到任何微服务全栈日志文件（期望路径: $LOG_DIR/{cloud-{system,auth,gateway},admin-web}.log）"
    else
      log_warn "暂未找到任何日志文件（期望路径: $LOG_DIR/{server,admin-web}.log）"
    fi
    exit 1
  fi

  if [[ "$OPT_FOLLOW" != "true" ]]; then
    local i
    for ((i = 0; i < ${#available_files[@]}; i++)); do
      printf "\n%b=== [%s] %s (last %s lines) ===%b\n" \
        "${C_BOLD}" "${available_tags[$i]}" "${available_files[$i]}" "$OPT_LINES" "${C_RESET}"
      tail -n "$OPT_LINES" "${available_files[$i]}"
    done
    return 0
  fi

  log_info "正在聚合追踪全部运行日志 (Ctrl+C 退出)..."
  LOG_STREAM_PIDS=()
  LOG_STREAM_WINPIDS=()
  cleanup_log_streams() {
    local p wp
    if [[ "${#LOG_STREAM_WINPIDS[@]}" -gt 0 ]]; then
      for wp in "${LOG_STREAM_WINPIDS[@]}"; do
        [[ -n "$wp" ]] && kill_windows_pid_tree "$wp" true
      done
    fi
    if [[ "${#LOG_STREAM_PIDS[@]}" -gt 0 ]]; then
      for p in "${LOG_STREAM_PIDS[@]}"; do
        if ! is_windows && command -v pkill >/dev/null 2>&1; then
          pkill -TERM -P "$p" 2>/dev/null || true
        fi
        kill "$p" 2>/dev/null || true
      done
    fi
    LOG_STREAM_PIDS=()
    LOG_STREAM_WINPIDS=()
  }
  trap cleanup_log_streams INT TERM EXIT

  local i child_pid child_wp
  for ((i = 0; i < ${#available_files[@]}; i++)); do
    tail_stream_with_tag "${available_tags[$i]}" "${available_colors[$i]}" "${available_files[$i]}" &
    child_pid="$!"
    LOG_STREAM_PIDS+=("$child_pid")
    if is_windows; then
      child_wp="$(ps -W -p "$child_pid" 2>/dev/null | awk 'NR==2 {print $4}' || true)"
      [[ "$child_wp" =~ ^[0-9]+$ ]] && LOG_STREAM_WINPIDS+=("$child_wp")
    fi
  done
  wait
  cleanup_log_streams
  trap - INT TERM EXIT
}

warn_proxy_port_mismatch() {
  local variant="${1:-admin-web}"
  local srv_port proxy_target proxy_port env_dir
  srv_port="$(resolve_server_port)"
  proxy_target="$(resolve_web_proxy_target "$variant")"
  env_dir="$(web_env_dir_for "$variant")"
  # 提取形如 http://127.0.0.1:28100 的端口
  if [[ "$proxy_target" =~ :([0-9]+)(/.*)?$ ]]; then
    proxy_port="${BASH_REMATCH[1]}"
    if [[ "$proxy_port" != "$srv_port" ]]; then
      log_warn "当前后端端口 ($srv_port) 与前端代理 VITE_PROXY_TARGET ($proxy_target) 端口不一致，联调时请检查 $env_dir/.env.local"
    fi
  fi
}

cmd_start() {
  if [[ "$OPT_FG" == "true" && "$TARGET" == "all" ]]; then
    log_err "--fg 前台模式仅支持单服务调试，请明确指定 server、admin-web、admin-web-vben、mp、desktop 或 portal-web"
    exit 1
  fi

  case "$TARGET" in
    all)
      warn_proxy_port_mismatch "$OPT_WEB_VARIANT"
      invoke_server start
      web_start "$OPT_WEB_VARIANT"
      printf "\n%b全栈联调环境已就绪！%b\n" "${C_BOLD}" "${C_RESET}"
      printf "  - 管理后台入口 (%s): http://localhost:%s\n" "$OPT_WEB_VARIANT" "$(resolve_web_port "$OPT_WEB_VARIANT")"
      if [[ "$OPT_MODE" == "cloud" ]]; then
        printf "  - 微服务网关入口: http://127.0.0.1:%s\n" "$(resolve_server_port)"
        printf "  - 聚合状态/日志: bash scripts/solid.sh --mode cloud status | bash scripts/solid.sh --mode cloud logs -f\n"
      else
        printf "  - 后端服务地址: http://127.0.0.1:%s\n" "$(resolve_server_port)"
        printf "  - 聚合状态/日志: bash scripts/solid.sh status | bash scripts/solid.sh logs -f\n"
      fi
      ;;
    server)
      invoke_server start
      ;;
    admin-web|admin-web-vben|mp|portal-web)
      web_start "$TARGET"
      ;;
    app)
      print_app_native_guidance "start"
      ;;
    desktop)
      desktop_start
      ;;
  esac
}

cmd_stop() {
  case "$TARGET" in
    all)
      if [[ -d "$ADMIN_WEB_DIR" ]]; then
        web_stop "admin-web"
      fi
      if [[ -d "$ADMIN_WEB_VBEN_DIR" ]] || [[ -f "$PID_DIR/admin-web-vben.pid" ]]; then
        web_stop "admin-web-vben"
      fi
      if [[ -f "$PID_DIR/mp.pid" ]]; then
        web_stop "mp"
      fi
      if [[ -f "$PID_DIR/desktop.pid" ]]; then
        desktop_stop
      fi
      if [[ -f "$PID_DIR/portal-web.pid" ]]; then
        web_stop "portal-web"
      fi
      if [[ -f "$(active_server_script)" ]]; then
        invoke_server stop
      fi
      ;;
    server)
      invoke_server stop
      ;;
    admin-web|admin-web-vben|mp|portal-web)
      web_stop "$TARGET"
      ;;
    app)
      print_app_native_guidance "stop"
      ;;
    desktop)
      desktop_stop
      ;;
  esac
}

cmd_restart() {
  if [[ "$TARGET" == "app" ]]; then
    print_app_native_guidance "restart"
  fi
  if [[ "$OPT_FG" == "true" && "$TARGET" == "all" ]]; then
    log_err "--fg 前台模式仅支持单服务调试，请明确指定 server、admin-web、admin-web-vben、mp、desktop 或 portal-web"
    exit 1
  fi

  cmd_stop
  cmd_start
}

cmd_status() {
  case "$TARGET" in
    all)
      if [[ -f "$(active_server_script)" ]]; then
        invoke_server status
      else
        log_warn "ateng-solid-server 尚未检出或缺失对应模式管理脚本"
      fi
      if [[ -d "$ADMIN_WEB_DIR" ]]; then
        web_status "admin-web"
      else
        log_warn "ateng-solid-admin-web 尚未检出"
      fi
      if [[ -d "$ADMIN_WEB_VBEN_DIR" ]]; then
        web_status "admin-web-vben"
      fi
      if [[ -d "$MP_DIR" ]]; then
        web_status "mp"
      fi
      if [[ -d "$APP_DIR" ]]; then
        app_status
      fi
      if [[ -d "$DESKTOP_DIR" ]]; then
        desktop_status
      fi
      if [[ -d "$PORTAL_WEB_DIR" ]]; then
        web_status "portal-web"
      fi
      ;;
    server)
      invoke_server status
      ;;
    admin-web|admin-web-vben|mp|portal-web)
      web_status "$TARGET"
      ;;
    app)
      app_status
      ;;
    desktop)
      desktop_status
      ;;
  esac
}

cmd_logs() {
  case "$TARGET" in
    all)
      cmd_logs_all
      ;;
    server)
      invoke_server logs
      ;;
    admin-web|admin-web-vben|mp|portal-web)
      web_logs "$TARGET"
      ;;
    app)
      print_app_native_guidance "logs"
      ;;
    desktop)
      desktop_logs
      ;;
  esac
}

cmd_build() {
  case "$TARGET" in
    all)
      invoke_server build
      web_build "$OPT_WEB_VARIANT"
      ;;
    server)
      invoke_server build
      ;;
    admin-web|admin-web-vben|mp|portal-web)
      web_build "$TARGET"
      ;;
    app)
      app_build
      ;;
    desktop)
      desktop_build
      ;;
  esac
}

cmd_check() {
  case "$TARGET" in
    all)
      local srv_ok=true
      local web_ok=true
      if [[ -f "$(active_server_script)" ]]; then
        invoke_server check || srv_ok=false
      else
        log_warn "ateng-solid-server 尚未检出或缺失对应模式管理脚本"
      fi
      if [[ -d "$ADMIN_WEB_DIR" ]]; then
        web_check "admin-web" || web_ok=false
      else
        log_warn "ateng-solid-admin-web 尚未检出"
      fi
      if [[ -d "$ADMIN_WEB_VBEN_DIR" ]]; then
        web_check "admin-web-vben" || web_ok=false
      fi
      if [[ -d "$MP_DIR" ]]; then
        web_check "mp" || web_ok=false
      fi
      if [[ -d "$APP_DIR" ]]; then
        # check all 模式下缺 Flutter SDK 仅告警不置失败
        app_check "true" || true
      fi
      if [[ -d "$DESKTOP_DIR" ]]; then
        # check all 模式下缺 Rust / Windows MSVC 仅告警放行，Node/pnpm/依赖缺失仍拦截
        desktop_check "true" || web_ok=false
      fi
      if [[ -d "$PORTAL_WEB_DIR" ]]; then
        web_check "portal-web" || web_ok=false
      fi
      if [[ "$srv_ok" != "true" || "$web_ok" != "true" ]]; then
        exit 1
      fi
      ;;
    server)
      invoke_server check
      ;;
    admin-web|admin-web-vben|mp|portal-web)
      web_check "$TARGET"
      ;;
    app)
      app_check "false"
      ;;
    desktop)
      desktop_check "false"
      ;;
  esac
}

TEST_CLEANUP_MODE=""
TEST_CLEANUP_REGISTERED=false
TEST_STARTED_SERVER_MODE=""
TEST_RESTORE_PREV_MODE=""
TEST_RESTORE_CAPTCHA=""
TEST_RESTORE_TENANT=""
TEST_DETECTED_CAPTCHA=""
TEST_DETECTED_TENANT="false"
TEST_BASE_SERVER_ARGS=""
TEST_STARTED_WEB_TARGETS=()
TEST_MOCK_IDP_PID=""
TEST_MOCK_IDP_WINPID=""
TEST_MOCK_IDP_READY_FILE=""
TEST_MOCK_IDP_STARTED=false
TEST_SOCIAL_MOCK_IDP_URL=""
TEST_SOCIAL_PROVIDER_KEY="${E2E_SOCIAL_PROVIDER_KEY:-oidc-e2e}"
TEST_SOCIAL_CLIENT_ID="${E2E_SOCIAL_MOCK_CLIENT_ID:-e2e-oidc-client}"
TEST_SOCIAL_CLIENT_SECRET="${E2E_SOCIAL_MOCK_CLIENT_SECRET:-e2e-oidc-test-secret}"
TEST_PREAUTH_ADMIN_TOKEN=""
TEST_WEBHOOK_MOCK_PID=""
TEST_WEBHOOK_MOCK_WINPID=""
TEST_WEBHOOK_MOCK_READY_FILE=""
TEST_WEBHOOK_MOCK_STARTED=false
TEST_WEBHOOK_MOCK_URL=""
TEST_MSG_WEBHOOK_MOCK_PID=""
TEST_MSG_WEBHOOK_MOCK_WINPID=""
TEST_MSG_WEBHOOK_MOCK_READY_FILE=""
TEST_MSG_WEBHOOK_MOCK_STARTED=false
TEST_MSG_WEBHOOK_MOCK_URL=""
TEST_GOTENBERG_MOCK_PID=""
TEST_GOTENBERG_MOCK_WINPID=""
TEST_GOTENBERG_MOCK_READY_FILE=""
TEST_GOTENBERG_MOCK_STARTED=false
TEST_GOTENBERG_MOCK_URL=""
TEST_OPENAI_MOCK_PID=""
TEST_OPENAI_MOCK_WINPID=""
TEST_OPENAI_MOCK_READY_FILE=""
TEST_OPENAI_MOCK_STARTED=false
TEST_OPENAI_MOCK_URL=""
TEST_WECHAT_MP_MOCK_PID=""
TEST_WECHAT_MP_MOCK_WINPID=""
TEST_WECHAT_MP_MOCK_READY_FILE=""
TEST_WECHAT_MP_MOCK_STARTED=false
TEST_WECHAT_MP_MOCK_URL=""
TEST_NATIVE_APP_SOCIAL_MOCK_PID=""
TEST_NATIVE_APP_SOCIAL_MOCK_WINPID=""
TEST_NATIVE_APP_SOCIAL_MOCK_READY_FILE=""
TEST_NATIVE_APP_SOCIAL_MOCK_STARTED=false
TEST_NATIVE_APP_SOCIAL_MOCK_URL=""
TEST_ATENG_JOB_MOCK_PID=""
TEST_ATENG_JOB_MOCK_WINPID=""
TEST_ATENG_JOB_MOCK_READY_FILE=""
TEST_ATENG_JOB_MOCK_STARTED=false
TEST_ATENG_JOB_MOCK_URL=""
TEST_ATENG_JOB_MOCK_PROXY_SECRET=""
TEST_ATENG_JOB_MOCK_HMAC_SECRET=""
TEST_ACTIVE_SLICE_SUITE=""

stop_webhook_mock_receiver() {
  local msys_pid="$TEST_WEBHOOK_MOCK_PID"
  local winpid="$TEST_WEBHOOK_MOCK_WINPID"
  local ready_file="$TEST_WEBHOOK_MOCK_READY_FILE"
  local started="$TEST_WEBHOOK_MOCK_STARTED"

  TEST_WEBHOOK_MOCK_PID=""
  TEST_WEBHOOK_MOCK_WINPID=""
  TEST_WEBHOOK_MOCK_READY_FILE=""
  TEST_WEBHOOK_MOCK_STARTED=false

  [[ -n "$ready_file" ]] && rm -f "$ready_file" "${ready_file}.tmp"
  if [[ "$started" != "true" ]]; then
    return 0
  fi
  unset E2E_WEBHOOK_MOCK_URL || true
  if [[ -n "$msys_pid" ]] || [[ -n "$winpid" ]]; then
    if is_pid_alive "$msys_pid" "$winpid"; then
      log_info "正在停止本地 Webhook Mock Receiver 进程..."
      stop_process_tree "$msys_pid" "$winpid" "" 5
    fi
  fi
}

start_webhook_mock_receiver() {
  local e2e_dir="$1"

  if [[ -n "${E2E_WEBHOOK_MOCK_URL:-}" ]]; then
    TEST_WEBHOOK_MOCK_URL="${E2E_WEBHOOK_MOCK_URL%/}"
    TEST_WEBHOOK_MOCK_STARTED=false
    export E2E_WEBHOOK_MOCK_URL="$TEST_WEBHOOK_MOCK_URL"
    log_ok "复用外部预置 Webhook Mock Receiver: $TEST_WEBHOOK_MOCK_URL"
    return 0
  fi

  local receiver_script="$e2e_dir/src/mocks/webhook-mock-receiver.ts"
  if [[ ! -f "$receiver_script" ]]; then
    log_err "未找到本地 Webhook Mock Receiver 脚本: $receiver_script"
    exit 1
  fi

  mkdir -p "$LOG_DIR" "$PID_DIR"
  local ready_file="$PID_DIR/.webhook-mock-receiver.ready.json"
  local receiver_log="$LOG_DIR/webhook-mock-receiver.log"
  local node_script="$receiver_script"
  local node_ready="$ready_file"
  if is_windows && command -v cygpath >/dev/null 2>&1; then
    node_script="$(cygpath -m "$receiver_script")"
    node_ready="$(cygpath -m "$ready_file")"
  fi
  rm -f "$ready_file" "${ready_file}.tmp"

  register_test_cleanup_trap
  nohup node "$node_script" \
    --host=127.0.0.1 \
    --port=0 \
    --ready-file="$node_ready" \
    > "$receiver_log" 2>&1 < /dev/null &
  TEST_WEBHOOK_MOCK_PID="$!"
  TEST_WEBHOOK_MOCK_READY_FILE="$ready_file"
  TEST_WEBHOOK_MOCK_STARTED=true
  if is_windows; then
    TEST_WEBHOOK_MOCK_WINPID="$(get_winpid_for_msys_pid "$TEST_WEBHOOK_MOCK_PID" || true)"
  fi

  local wait_i=0
  while [[ "$wait_i" -lt 15 ]]; do
    if [[ -s "$ready_file" ]]; then
      break
    fi
    if ! is_pid_alive "$TEST_WEBHOOK_MOCK_PID" "$TEST_WEBHOOK_MOCK_WINPID"; then
      log_err "本地 Webhook Mock Receiver 启动失败，末尾日志 ($receiver_log)："
      [[ -f "$receiver_log" ]] && tail -n 20 "$receiver_log" >&2 || true
      stop_webhook_mock_receiver
      exit 1
    fi
    sleep 1
    wait_i=$((wait_i + 1))
  done

  if [[ ! -s "$ready_file" ]]; then
    log_err "等待本地 Webhook Mock Receiver 就绪超时 (${receiver_log})"
    stop_webhook_mock_receiver
    exit 1
  fi

  TEST_WEBHOOK_MOCK_URL="$(node -e 'const fs=require("node:fs");const d=JSON.parse(fs.readFileSync(process.argv[1],"utf8"));process.stdout.write((d.baseUrl||"").replace(/\/+$/,""));' "$node_ready")"
  if [[ -z "$TEST_WEBHOOK_MOCK_URL" ]]; then
    log_err "解析本地 Webhook Mock Receiver 就绪文件 baseUrl 失败: $ready_file"
    stop_webhook_mock_receiver
    exit 1
  fi

  export E2E_WEBHOOK_MOCK_URL="$TEST_WEBHOOK_MOCK_URL"
  log_ok "本地可控 Webhook Mock Receiver 已就绪: $TEST_WEBHOOK_MOCK_URL"
}

stop_message_webhook_mock_receiver() {
  local msys_pid="$TEST_MSG_WEBHOOK_MOCK_PID"
  local winpid="$TEST_MSG_WEBHOOK_MOCK_WINPID"
  local ready_file="$TEST_MSG_WEBHOOK_MOCK_READY_FILE"
  local started="$TEST_MSG_WEBHOOK_MOCK_STARTED"

  TEST_MSG_WEBHOOK_MOCK_PID=""
  TEST_MSG_WEBHOOK_MOCK_WINPID=""
  TEST_MSG_WEBHOOK_MOCK_READY_FILE=""
  TEST_MSG_WEBHOOK_MOCK_STARTED=false

  [[ -n "$ready_file" ]] && rm -f "$ready_file" "${ready_file}.tmp"
  if [[ "$started" != "true" ]]; then
    return 0
  fi
  unset E2E_MESSAGE_WEBHOOK_MOCK_URL || true
  if [[ -n "$msys_pid" ]] || [[ -n "$winpid" ]]; then
    if is_pid_alive "$msys_pid" "$winpid"; then
      log_info "正在停止本地消息中心 Webhook Mock Receiver 进程..."
      stop_process_tree "$msys_pid" "$winpid" "" 5
    fi
  fi
}

start_message_webhook_mock_receiver() {
  local e2e_dir="$1"

  if [[ -n "${E2E_MESSAGE_WEBHOOK_MOCK_URL:-}" ]]; then
    TEST_MSG_WEBHOOK_MOCK_URL="${E2E_MESSAGE_WEBHOOK_MOCK_URL%/}"
    TEST_MSG_WEBHOOK_MOCK_STARTED=false
    export E2E_MESSAGE_WEBHOOK_MOCK_URL="$TEST_MSG_WEBHOOK_MOCK_URL"
    log_ok "复用外部预置消息中心 Webhook Mock Receiver: $TEST_MSG_WEBHOOK_MOCK_URL"
    return 0
  fi

  local receiver_script="$e2e_dir/src/mocks/message-webhook-mock-receiver.ts"
  if [[ ! -f "$receiver_script" ]]; then
    log_err "未找到本地消息中心 Webhook Mock Receiver 脚本: $receiver_script"
    exit 1
  fi

  mkdir -p "$LOG_DIR" "$PID_DIR"
  local ready_file="$PID_DIR/.message-webhook-mock-receiver.ready.json"
  local receiver_log="$LOG_DIR/message-webhook-mock-receiver.log"
  local node_script="$receiver_script"
  local node_ready="$ready_file"
  if is_windows && command -v cygpath >/dev/null 2>&1; then
    node_script="$(cygpath -m "$receiver_script")"
    node_ready="$(cygpath -m "$ready_file")"
  fi
  rm -f "$ready_file" "${ready_file}.tmp"

  register_test_cleanup_trap
  nohup node "$node_script" \
    --host=127.0.0.1 \
    --port=0 \
    --ready-file="$node_ready" \
    > "$receiver_log" 2>&1 < /dev/null &
  TEST_MSG_WEBHOOK_MOCK_PID="$!"
  TEST_MSG_WEBHOOK_MOCK_READY_FILE="$ready_file"
  TEST_MSG_WEBHOOK_MOCK_STARTED=true
  if is_windows; then
    TEST_MSG_WEBHOOK_MOCK_WINPID="$(get_winpid_for_msys_pid "$TEST_MSG_WEBHOOK_MOCK_PID" || true)"
  fi

  local wait_i=0
  while [[ "$wait_i" -lt 15 ]]; do
    if [[ -s "$ready_file" ]]; then
      break
    fi
    if ! is_pid_alive "$TEST_MSG_WEBHOOK_MOCK_PID" "$TEST_MSG_WEBHOOK_MOCK_WINPID"; then
      log_err "本地消息中心 Webhook Mock Receiver 启动失败，末尾日志 ($receiver_log)："
      [[ -f "$receiver_log" ]] && tail -n 20 "$receiver_log" >&2 || true
      stop_message_webhook_mock_receiver
      exit 1
    fi
    sleep 1
    wait_i=$((wait_i + 1))
  done

  if [[ ! -s "$ready_file" ]]; then
    log_err "等待本地消息中心 Webhook Mock Receiver 就绪超时 (${receiver_log})"
    stop_message_webhook_mock_receiver
    exit 1
  fi

  TEST_MSG_WEBHOOK_MOCK_URL="$(node -e 'const fs=require("node:fs");const d=JSON.parse(fs.readFileSync(process.argv[1],"utf8"));process.stdout.write((d.baseUrl||"").replace(/\/+$/,""));' "$node_ready")"
  if [[ -z "$TEST_MSG_WEBHOOK_MOCK_URL" ]]; then
    log_err "解析本地消息中心 Webhook Mock Receiver 就绪文件 baseUrl 失败: $ready_file"
    stop_message_webhook_mock_receiver
    exit 1
  fi

  export E2E_MESSAGE_WEBHOOK_MOCK_URL="$TEST_MSG_WEBHOOK_MOCK_URL"
  log_ok "本地可控消息中心 Webhook Mock Receiver 已就绪: $TEST_MSG_WEBHOOK_MOCK_URL"
}

stop_gotenberg_mock_server() {
  local msys_pid="$TEST_GOTENBERG_MOCK_PID"
  local winpid="$TEST_GOTENBERG_MOCK_WINPID"
  local ready_file="$TEST_GOTENBERG_MOCK_READY_FILE"
  local started="$TEST_GOTENBERG_MOCK_STARTED"

  TEST_GOTENBERG_MOCK_PID=""
  TEST_GOTENBERG_MOCK_WINPID=""
  TEST_GOTENBERG_MOCK_READY_FILE=""
  TEST_GOTENBERG_MOCK_STARTED=false

  [[ -n "$ready_file" ]] && rm -f "$ready_file" "${ready_file}.tmp"
  if [[ "$started" != "true" ]]; then
    return 0
  fi
  unset E2E_GOTENBERG_MOCK_URL || true
  if [[ -n "$msys_pid" ]] || [[ -n "$winpid" ]]; then
    if is_pid_alive "$msys_pid" "$winpid"; then
      log_info "正在停止本地 Mock Gotenberg 服务进程..."
      stop_process_tree "$msys_pid" "$winpid" "" 5
    fi
  fi
}

start_gotenberg_mock_server() {
  local e2e_dir="$1"

  if [[ -n "${E2E_GOTENBERG_MOCK_URL:-}" ]]; then
    TEST_GOTENBERG_MOCK_URL="${E2E_GOTENBERG_MOCK_URL%/}"
    TEST_GOTENBERG_MOCK_STARTED=false
    export E2E_GOTENBERG_MOCK_URL="$TEST_GOTENBERG_MOCK_URL"
    log_ok "复用外部预置 Mock Gotenberg 服务: $TEST_GOTENBERG_MOCK_URL"
    return 0
  fi

  local mock_script="$e2e_dir/src/mocks/gotenberg-mock-server.ts"
  if [[ ! -f "$mock_script" ]]; then
    log_err "未找到本地 Mock Gotenberg 脚本: $mock_script"
    exit 1
  fi

  mkdir -p "$LOG_DIR" "$PID_DIR"
  local ready_file="$PID_DIR/.gotenberg-mock-server.ready.json"
  local mock_log="$LOG_DIR/gotenberg-mock-server.log"
  local node_script="$mock_script"
  local node_ready="$ready_file"
  if is_windows && command -v cygpath >/dev/null 2>&1; then
    node_script="$(cygpath -m "$mock_script")"
    node_ready="$(cygpath -m "$ready_file")"
  fi
  rm -f "$ready_file" "${ready_file}.tmp"

  register_test_cleanup_trap
  nohup node "$node_script" \
    --host=127.0.0.1 \
    --port=0 \
    --ready-file="$node_ready" \
    > "$mock_log" 2>&1 < /dev/null &
  TEST_GOTENBERG_MOCK_PID="$!"
  TEST_GOTENBERG_MOCK_READY_FILE="$ready_file"
  TEST_GOTENBERG_MOCK_STARTED=true
  if is_windows; then
    TEST_GOTENBERG_MOCK_WINPID="$(get_winpid_for_msys_pid "$TEST_GOTENBERG_MOCK_PID" || true)"
  fi

  local wait_i=0
  while [[ "$wait_i" -lt 15 ]]; do
    if [[ -s "$ready_file" ]]; then
      break
    fi
    if ! is_pid_alive "$TEST_GOTENBERG_MOCK_PID" "$TEST_GOTENBERG_MOCK_WINPID"; then
      log_err "本地 Mock Gotenberg 服务启动失败，末尾日志 ($mock_log)："
      [[ -f "$mock_log" ]] && tail -n 20 "$mock_log" >&2 || true
      stop_gotenberg_mock_server
      exit 1
    fi
    sleep 1
    wait_i=$((wait_i + 1))
  done

  if [[ ! -s "$ready_file" ]]; then
    log_err "等待本地 Mock Gotenberg 服务就绪超时 (${mock_log})"
    stop_gotenberg_mock_server
    exit 1
  fi

  TEST_GOTENBERG_MOCK_URL="$(node -e 'const fs=require("node:fs");const d=JSON.parse(fs.readFileSync(process.argv[1],"utf8"));process.stdout.write((d.baseUrl||"").replace(/\/+$/,""));' "$node_ready")"
  if [[ -z "$TEST_GOTENBERG_MOCK_URL" ]]; then
    log_err "解析本地 Mock Gotenberg 就绪文件 baseUrl 失败: $ready_file"
    stop_gotenberg_mock_server
    exit 1
  fi

  export E2E_GOTENBERG_MOCK_URL="$TEST_GOTENBERG_MOCK_URL"
  log_ok "本地可控 Mock Gotenberg 服务已就绪: $TEST_GOTENBERG_MOCK_URL"
}

stop_ateng_job_mock_server() {
  local msys_pid="$TEST_ATENG_JOB_MOCK_PID"
  local winpid="$TEST_ATENG_JOB_MOCK_WINPID"
  local ready_file="$TEST_ATENG_JOB_MOCK_READY_FILE"
  local started="$TEST_ATENG_JOB_MOCK_STARTED"

  TEST_ATENG_JOB_MOCK_PID=""
  TEST_ATENG_JOB_MOCK_WINPID=""
  TEST_ATENG_JOB_MOCK_READY_FILE=""
  TEST_ATENG_JOB_MOCK_STARTED=false
  TEST_ATENG_JOB_MOCK_URL=""
  TEST_ATENG_JOB_MOCK_PROXY_SECRET=""
  TEST_ATENG_JOB_MOCK_HMAC_SECRET=""

  [[ -n "$ready_file" ]] && rm -f "$ready_file" "${ready_file}.tmp"
  if [[ "$started" != "true" ]]; then
    return 0
  fi
  unset E2E_ATENG_JOB_MOCK_URL || true
  if [[ -n "$msys_pid" ]] || [[ -n "$winpid" ]]; then
    if is_pid_alive "$msys_pid" "$winpid"; then
      log_info "正在停止本地 Mock ateng-job-server 进程..."
      stop_process_tree "$msys_pid" "$winpid" "" 5
    fi
  fi
}

start_ateng_job_mock_server() {
  local e2e_dir="$1"

  if [[ -n "${E2E_ATENG_JOB_MOCK_URL:-}" ]]; then
    TEST_ATENG_JOB_MOCK_URL="${E2E_ATENG_JOB_MOCK_URL%/}"
    TEST_ATENG_JOB_MOCK_PROXY_SECRET="${SOLID_EXT_JOB_CONSOLE_PROXY_SECRET:-e2e-ateng-job-proxy-secret-32chars!}"
    TEST_ATENG_JOB_MOCK_HMAC_SECRET="${SOLID_EXT_JOB_WORKER_HMAC_SECRET:-e2e-ateng-job-worker-hmac-secret-32!}"
    TEST_ATENG_JOB_MOCK_STARTED=false
    export E2E_ATENG_JOB_MOCK_URL="$TEST_ATENG_JOB_MOCK_URL"
    log_ok "复用外部预置 Mock ateng-job-server: $TEST_ATENG_JOB_MOCK_URL"
    return 0
  fi

  local mock_script="$e2e_dir/src/mocks/mock-ateng-job-server.ts"
  if [[ ! -f "$mock_script" ]]; then
    log_err "未找到本地 Mock ateng-job-server 脚本: $mock_script"
    exit 1
  fi

  mkdir -p "$LOG_DIR" "$PID_DIR"
  local ready_file="$PID_DIR/.mock-ateng-job-server.ready.json"
  local mock_log="$LOG_DIR/mock-ateng-job-server.log"
  local node_script="$mock_script"
  local node_ready="$ready_file"
  if is_windows && command -v cygpath >/dev/null 2>&1; then
    node_script="$(cygpath -m "$mock_script")"
    node_ready="$(cygpath -m "$ready_file")"
  fi
  rm -f "$ready_file" "${ready_file}.tmp"

  register_test_cleanup_trap
  nohup node "$node_script" \
    --host=127.0.0.1 \
    --port=0 \
    --ready-file="$node_ready" \
    > "$mock_log" 2>&1 < /dev/null &
  TEST_ATENG_JOB_MOCK_PID="$!"
  TEST_ATENG_JOB_MOCK_READY_FILE="$ready_file"
  TEST_ATENG_JOB_MOCK_STARTED=true
  if is_windows; then
    TEST_ATENG_JOB_MOCK_WINPID="$(get_winpid_for_msys_pid "$TEST_ATENG_JOB_MOCK_PID" || true)"
  fi

  local wait_i=0
  while [[ "$wait_i" -lt 15 ]]; do
    if [[ -s "$ready_file" ]]; then
      break
    fi
    if ! is_pid_alive "$TEST_ATENG_JOB_MOCK_PID" "$TEST_ATENG_JOB_MOCK_WINPID"; then
      log_err "本地 Mock ateng-job-server 启动失败，末尾日志 ($mock_log)："
      [[ -f "$mock_log" ]] && tail -n 20 "$mock_log" >&2 || true
      stop_ateng_job_mock_server
      exit 1
    fi
    sleep 1
    wait_i=$((wait_i + 1))
  done

  if [[ ! -s "$ready_file" ]]; then
    log_err "等待本地 Mock ateng-job-server 就绪超时 (${mock_log})"
    stop_ateng_job_mock_server
    exit 1
  fi

  TEST_ATENG_JOB_MOCK_URL="$(node -e 'const fs=require("node:fs");const d=JSON.parse(fs.readFileSync(process.argv[1],"utf8"));process.stdout.write((d.baseUrl||"").replace(/\/+$/,""));' "$node_ready")"
  TEST_ATENG_JOB_MOCK_PROXY_SECRET="$(node -e 'const fs=require("node:fs");const d=JSON.parse(fs.readFileSync(process.argv[1],"utf8"));process.stdout.write(d.proxySharedSecret||"");' "$node_ready")"
  TEST_ATENG_JOB_MOCK_HMAC_SECRET="$(node -e 'const fs=require("node:fs");const d=JSON.parse(fs.readFileSync(process.argv[1],"utf8"));process.stdout.write(d.workerHmacSecret||"");' "$node_ready")"
  if [[ -z "$TEST_ATENG_JOB_MOCK_URL" ]]; then
    log_err "解析本地 Mock ateng-job-server 就绪文件 baseUrl 失败: $ready_file"
    stop_ateng_job_mock_server
    exit 1
  fi

  export E2E_ATENG_JOB_MOCK_URL="$TEST_ATENG_JOB_MOCK_URL"
  log_ok "本地可控 Mock ateng-job-server 已就绪: $TEST_ATENG_JOB_MOCK_URL"
}

stop_openai_mock_server() {
  local msys_pid="$TEST_OPENAI_MOCK_PID"
  local winpid="$TEST_OPENAI_MOCK_WINPID"
  local ready_file="$TEST_OPENAI_MOCK_READY_FILE"
  local started="$TEST_OPENAI_MOCK_STARTED"

  TEST_OPENAI_MOCK_PID=""
  TEST_OPENAI_MOCK_WINPID=""
  TEST_OPENAI_MOCK_READY_FILE=""
  TEST_OPENAI_MOCK_STARTED=false

  [[ -n "$ready_file" ]] && rm -f "$ready_file" "${ready_file}.tmp"
  if [[ "$started" != "true" ]]; then
    return 0
  fi
  unset E2E_OPENAI_MOCK_URL || true
  if [[ -n "$msys_pid" ]] || [[ -n "$winpid" ]]; then
    if is_pid_alive "$msys_pid" "$winpid"; then
      log_info "正在停止本地 Mock OpenAI 多协议服务进程..."
      stop_process_tree "$msys_pid" "$winpid" "" 5
    fi
  fi
}

start_openai_mock_server() {
  local e2e_dir="$1"

  if [[ -n "${E2E_OPENAI_MOCK_URL:-}" ]]; then
    TEST_OPENAI_MOCK_URL="${E2E_OPENAI_MOCK_URL%/}"
    TEST_OPENAI_MOCK_STARTED=false
    export E2E_OPENAI_MOCK_URL="$TEST_OPENAI_MOCK_URL"
    log_ok "复用外部预置 Mock OpenAI 多协议服务: $TEST_OPENAI_MOCK_URL"
    return 0
  fi

  local mock_script="$e2e_dir/src/mocks/openai-mock-server.ts"
  if [[ ! -f "$mock_script" ]]; then
    log_err "未找到本地 Mock OpenAI 多协议脚本: $mock_script"
    exit 1
  fi

  mkdir -p "$LOG_DIR" "$PID_DIR"
  local ready_file="$PID_DIR/.openai-mock-server.ready.json"
  local mock_log="$LOG_DIR/openai-mock-server.log"
  local node_script="$mock_script"
  local node_ready="$ready_file"
  if is_windows && command -v cygpath >/dev/null 2>&1; then
    node_script="$(cygpath -m "$mock_script")"
    node_ready="$(cygpath -m "$ready_file")"
  fi
  rm -f "$ready_file" "${ready_file}.tmp"

  register_test_cleanup_trap
  nohup node "$node_script" \
    --host=127.0.0.1 \
    --port=0 \
    --ready-file="$node_ready" \
    > "$mock_log" 2>&1 < /dev/null &
  TEST_OPENAI_MOCK_PID="$!"
  TEST_OPENAI_MOCK_READY_FILE="$ready_file"
  TEST_OPENAI_MOCK_STARTED=true
  if is_windows; then
    TEST_OPENAI_MOCK_WINPID="$(get_winpid_for_msys_pid "$TEST_OPENAI_MOCK_PID" || true)"
  fi

  local wait_i=0
  while [[ "$wait_i" -lt 15 ]]; do
    if [[ -s "$ready_file" ]]; then
      break
    fi
    if ! is_pid_alive "$TEST_OPENAI_MOCK_PID" "$TEST_OPENAI_MOCK_WINPID"; then
      log_err "本地 Mock OpenAI 多协议服务启动失败，末尾日志 ($mock_log)："
      [[ -f "$mock_log" ]] && tail -n 20 "$mock_log" >&2 || true
      stop_openai_mock_server
      exit 1
    fi
    sleep 1
    wait_i=$((wait_i + 1))
  done

  if [[ ! -s "$ready_file" ]]; then
    log_err "等待本地 Mock OpenAI 多协议服务就绪超时 (${mock_log})"
    stop_openai_mock_server
    exit 1
  fi

  TEST_OPENAI_MOCK_URL="$(node -e 'const fs=require("node:fs");const d=JSON.parse(fs.readFileSync(process.argv[1],"utf8"));process.stdout.write((d.baseUrl||"").replace(/\/+$/,""));' "$node_ready")"
  if [[ -z "$TEST_OPENAI_MOCK_URL" ]]; then
    log_err "解析本地 Mock OpenAI 就绪文件 baseUrl 失败: $ready_file"
    stop_openai_mock_server
    exit 1
  fi

  export E2E_OPENAI_MOCK_URL="$TEST_OPENAI_MOCK_URL"
  log_ok "本地可控 Mock OpenAI 多协议服务已就绪: $TEST_OPENAI_MOCK_URL"
}

stop_wechat_mp_mock_server() {
  local msys_pid="$TEST_WECHAT_MP_MOCK_PID"
  local winpid="$TEST_WECHAT_MP_MOCK_WINPID"
  local ready_file="$TEST_WECHAT_MP_MOCK_READY_FILE"
  local started="$TEST_WECHAT_MP_MOCK_STARTED"

  TEST_WECHAT_MP_MOCK_PID=""
  TEST_WECHAT_MP_MOCK_WINPID=""
  TEST_WECHAT_MP_MOCK_READY_FILE=""
  TEST_WECHAT_MP_MOCK_STARTED=false

  [[ -n "$ready_file" ]] && rm -f "$ready_file" "${ready_file}.tmp"
  if [[ "$started" != "true" ]]; then
    return 0
  fi
  unset E2E_WECHAT_MP_MOCK_URL || true
  if [[ -n "$msys_pid" ]] || [[ -n "$winpid" ]]; then
    if is_pid_alive "$msys_pid" "$winpid"; then
      log_info "正在停止本地离线微信协议替身进程..."
      stop_process_tree "$msys_pid" "$winpid" "" 5
    fi
  fi
}

start_wechat_mp_mock_server() {
  local e2e_dir="$1"

  if [[ -n "${E2E_WECHAT_MP_MOCK_URL:-}" ]]; then
    TEST_WECHAT_MP_MOCK_URL="${E2E_WECHAT_MP_MOCK_URL%/}"
    TEST_WECHAT_MP_MOCK_STARTED=false
    export E2E_WECHAT_MP_MOCK_URL="$TEST_WECHAT_MP_MOCK_URL"
    log_ok "复用外部预置离线微信协议替身: $TEST_WECHAT_MP_MOCK_URL"
    return 0
  fi

  local mock_script="$e2e_dir/src/mocks/wechat-mp-mock-server.ts"
  if [[ ! -f "$mock_script" ]]; then
    log_err "未找到本地离线微信协议替身脚本: $mock_script"
    exit 1
  fi

  mkdir -p "$LOG_DIR" "$PID_DIR"
  local ready_file="$PID_DIR/.wechat-mp-mock-server.ready.json"
  local mock_log="$LOG_DIR/wechat-mp-mock-server.log"
  local node_script="$mock_script"
  local node_ready="$ready_file"
  if is_windows && command -v cygpath >/dev/null 2>&1; then
    node_script="$(cygpath -m "$mock_script")"
    node_ready="$(cygpath -m "$ready_file")"
  fi
  rm -f "$ready_file" "${ready_file}.tmp"

  register_test_cleanup_trap
  nohup node "$node_script" \
    --host=127.0.0.1 \
    --port=0 \
    --ready-file="$node_ready" \
    > "$mock_log" 2>&1 < /dev/null &
  TEST_WECHAT_MP_MOCK_PID="$!"
  TEST_WECHAT_MP_MOCK_READY_FILE="$ready_file"
  TEST_WECHAT_MP_MOCK_STARTED=true
  if is_windows; then
    TEST_WECHAT_MP_MOCK_WINPID="$(get_winpid_for_msys_pid "$TEST_WECHAT_MP_MOCK_PID" || true)"
  fi

  local wait_i=0
  while [[ "$wait_i" -lt 15 ]]; do
    if [[ -s "$ready_file" ]]; then
      break
    fi
    if ! is_pid_alive "$TEST_WECHAT_MP_MOCK_PID" "$TEST_WECHAT_MP_MOCK_WINPID"; then
      log_err "本地离线微信协议替身启动失败，末尾日志 ($mock_log)："
      [[ -f "$mock_log" ]] && tail -n 20 "$mock_log" >&2 || true
      stop_wechat_mp_mock_server
      exit 1
    fi
    sleep 1
    wait_i=$((wait_i + 1))
  done

  if [[ ! -s "$ready_file" ]]; then
    log_err "等待本地离线微信协议替身就绪超时 (${mock_log})"
    stop_wechat_mp_mock_server
    exit 1
  fi

  TEST_WECHAT_MP_MOCK_URL="$(node -e 'const fs=require("node:fs");const d=JSON.parse(fs.readFileSync(process.argv[1],"utf8"));process.stdout.write((d.baseUrl||"").replace(/\/+$/,""));' "$node_ready")"
  if [[ -z "$TEST_WECHAT_MP_MOCK_URL" ]]; then
    log_err "解析本地离线微信协议替身就绪文件 baseUrl 失败: $ready_file"
    stop_wechat_mp_mock_server
    exit 1
  fi

  export E2E_WECHAT_MP_MOCK_URL="$TEST_WECHAT_MP_MOCK_URL"
  log_ok "本地离线微信协议替身已就绪: $TEST_WECHAT_MP_MOCK_URL"
}

stop_native_app_social_mock_server() {
  local msys_pid="$TEST_NATIVE_APP_SOCIAL_MOCK_PID"
  local winpid="$TEST_NATIVE_APP_SOCIAL_MOCK_WINPID"
  local ready_file="$TEST_NATIVE_APP_SOCIAL_MOCK_READY_FILE"
  local started="$TEST_NATIVE_APP_SOCIAL_MOCK_STARTED"

  TEST_NATIVE_APP_SOCIAL_MOCK_PID=""
  TEST_NATIVE_APP_SOCIAL_MOCK_WINPID=""
  TEST_NATIVE_APP_SOCIAL_MOCK_READY_FILE=""
  TEST_NATIVE_APP_SOCIAL_MOCK_STARTED=false

  [[ -n "$ready_file" ]] && rm -f "$ready_file" "${ready_file}.tmp"
  if [[ "$started" != "true" ]]; then
    return 0
  fi
  unset E2E_NATIVE_APP_SOCIAL_MOCK_URL || true
  if [[ -n "$msys_pid" ]] || [[ -n "$winpid" ]]; then
    if is_pid_alive "$msys_pid" "$winpid"; then
      log_info "正在停止本地原生 App 聚合离线社交协议替身进程..."
      stop_process_tree "$msys_pid" "$winpid" "" 5
    fi
  fi
}

start_native_app_social_mock_server() {
  local e2e_dir="$1"

  if [[ -n "${E2E_NATIVE_APP_SOCIAL_MOCK_URL:-}" ]]; then
    TEST_NATIVE_APP_SOCIAL_MOCK_URL="${E2E_NATIVE_APP_SOCIAL_MOCK_URL%/}"
    TEST_NATIVE_APP_SOCIAL_MOCK_STARTED=false
    export E2E_NATIVE_APP_SOCIAL_MOCK_URL="$TEST_NATIVE_APP_SOCIAL_MOCK_URL"
    log_ok "复用外部预置原生 App 聚合离线社交协议替身: $TEST_NATIVE_APP_SOCIAL_MOCK_URL"
    return 0
  fi

  local mock_script="$e2e_dir/src/mocks/native-app-social-mock-server.ts"
  if [[ ! -f "$mock_script" ]]; then
    log_err "未找到本地原生 App 聚合离线社交协议替身脚本: $mock_script"
    exit 1
  fi

  mkdir -p "$LOG_DIR" "$PID_DIR"
  local ready_file="$PID_DIR/.native-app-social-mock-server.ready.json"
  local mock_log="$LOG_DIR/native-app-social-mock-server.log"
  local node_script="$mock_script"
  local node_ready="$ready_file"
  if is_windows && command -v cygpath >/dev/null 2>&1; then
    node_script="$(cygpath -m "$mock_script")"
    node_ready="$(cygpath -m "$ready_file")"
  fi
  rm -f "$ready_file" "${ready_file}.tmp"

  register_test_cleanup_trap
  nohup node "$node_script" \
    --host=127.0.0.1 \
    --port=0 \
    --ready-file="$node_ready" \
    > "$mock_log" 2>&1 < /dev/null &
  TEST_NATIVE_APP_SOCIAL_MOCK_PID="$!"
  TEST_NATIVE_APP_SOCIAL_MOCK_READY_FILE="$ready_file"
  TEST_NATIVE_APP_SOCIAL_MOCK_STARTED=true
  if is_windows; then
    TEST_NATIVE_APP_SOCIAL_MOCK_WINPID="$(get_winpid_for_msys_pid "$TEST_NATIVE_APP_SOCIAL_MOCK_PID" || true)"
  fi

  local wait_i=0
  while [[ "$wait_i" -lt 15 ]]; do
    if [[ -s "$ready_file" ]]; then
      break
    fi
    if ! is_pid_alive "$TEST_NATIVE_APP_SOCIAL_MOCK_PID" "$TEST_NATIVE_APP_SOCIAL_MOCK_WINPID"; then
      log_err "本地原生 App 聚合离线社交协议替身启动失败，末尾日志 ($mock_log)："
      [[ -f "$mock_log" ]] && tail -n 20 "$mock_log" >&2 || true
      stop_native_app_social_mock_server
      exit 1
    fi
    sleep 1
    wait_i=$((wait_i + 1))
  done

  if [[ ! -s "$ready_file" ]]; then
    log_err "等待本地原生 App 聚合离线社交协议替身就绪超时 (${mock_log})"
    stop_native_app_social_mock_server
    exit 1
  fi

  TEST_NATIVE_APP_SOCIAL_MOCK_URL="$(node -e 'const fs=require("node:fs");const d=JSON.parse(fs.readFileSync(process.argv[1],"utf8"));process.stdout.write((d.baseUrl||"").replace(/\/+$/,""));' "$node_ready")"
  if [[ -z "$TEST_NATIVE_APP_SOCIAL_MOCK_URL" ]]; then
    log_err "解析本地原生 App 聚合离线社交协议替身就绪文件 baseUrl 失败: $ready_file"
    stop_native_app_social_mock_server
    exit 1
  fi

  export E2E_NATIVE_APP_SOCIAL_MOCK_URL="$TEST_NATIVE_APP_SOCIAL_MOCK_URL"
  log_ok "本地原生 App 聚合离线社交协议替身已就绪: $TEST_NATIVE_APP_SOCIAL_MOCK_URL"
}

stop_social_mock_idp() {
  local msys_pid="$TEST_MOCK_IDP_PID"
  local winpid="$TEST_MOCK_IDP_WINPID"
  local ready_file="$TEST_MOCK_IDP_READY_FILE"
  local started="$TEST_MOCK_IDP_STARTED"

  TEST_MOCK_IDP_PID=""
  TEST_MOCK_IDP_WINPID=""
  TEST_MOCK_IDP_READY_FILE=""
  TEST_MOCK_IDP_STARTED=false

  [[ -n "$ready_file" ]] && rm -f "$ready_file" "${ready_file}.tmp"
  if [[ "$started" != "true" ]]; then
    return 0
  fi
  if [[ -n "$msys_pid" ]] || [[ -n "$winpid" ]]; then
    if is_pid_alive "$msys_pid" "$winpid"; then
      log_info "正在停止本地 RS256 OIDC Mock IdP 进程..."
      stop_process_tree "$msys_pid" "$winpid" "" 5
    fi
  fi
}

start_social_mock_idp() {
  local e2e_dir="$1"
  TEST_SOCIAL_PROVIDER_KEY="${E2E_SOCIAL_PROVIDER_KEY:-oidc-e2e}"
  TEST_SOCIAL_CLIENT_ID="${E2E_SOCIAL_MOCK_CLIENT_ID:-e2e-oidc-client}"
  TEST_SOCIAL_CLIENT_SECRET="${E2E_SOCIAL_MOCK_CLIENT_SECRET:-e2e-oidc-test-secret}"
  TEST_PREAUTH_ADMIN_TOKEN=""

  if [[ -n "${E2E_SOCIAL_MOCK_IDP_URL:-}" ]]; then
    TEST_SOCIAL_MOCK_IDP_URL="${E2E_SOCIAL_MOCK_IDP_URL%/}"
    TEST_MOCK_IDP_STARTED=false
    export E2E_SOCIAL_MOCK_IDP_URL="$TEST_SOCIAL_MOCK_IDP_URL"
    export E2E_SOCIAL_PROVIDER_KEY="$TEST_SOCIAL_PROVIDER_KEY"
    export E2E_SOCIAL_MOCK_CLIENT_ID="$TEST_SOCIAL_CLIENT_ID"
    export E2E_SOCIAL_MOCK_CLIENT_SECRET="$TEST_SOCIAL_CLIENT_SECRET"
    log_ok "复用外部预置 OIDC Mock IdP: $TEST_SOCIAL_MOCK_IDP_URL"
    return 0
  fi

  local idp_script="$e2e_dir/src/mocks/oidc-mock-idp.ts"
  if [[ ! -f "$idp_script" ]]; then
    log_err "未找到本地 OIDC Mock IdP 脚本: $idp_script"
    exit 1
  fi

  mkdir -p "$LOG_DIR" "$PID_DIR"
  local ready_file="$PID_DIR/.oidc-mock-idp.ready.json"
  local idp_log="$LOG_DIR/oidc-mock-idp.log"
  local node_script="$idp_script"
  local node_ready="$ready_file"
  if is_windows && command -v cygpath >/dev/null 2>&1; then
    node_script="$(cygpath -m "$idp_script")"
    node_ready="$(cygpath -m "$ready_file")"
  fi
  rm -f "$ready_file" "${ready_file}.tmp"

  register_test_cleanup_trap
  nohup node "$node_script" \
    --port=0 \
    --client-id="$TEST_SOCIAL_CLIENT_ID" \
    --client-secret="$TEST_SOCIAL_CLIENT_SECRET" \
    --ready-file="$node_ready" \
    > "$idp_log" 2>&1 < /dev/null &
  TEST_MOCK_IDP_PID="$!"
  TEST_MOCK_IDP_READY_FILE="$ready_file"
  TEST_MOCK_IDP_STARTED=true
  if is_windows; then
    TEST_MOCK_IDP_WINPID="$(get_winpid_for_msys_pid "$TEST_MOCK_IDP_PID" || true)"
  fi

  local wait_i=0
  while [[ "$wait_i" -lt 15 ]]; do
    if [[ -s "$ready_file" ]]; then
      break
    fi
    if ! is_pid_alive "$TEST_MOCK_IDP_PID" "$TEST_MOCK_IDP_WINPID"; then
      log_err "本地 OIDC Mock IdP 启动失败，末尾日志 ($idp_log)："
      [[ -f "$idp_log" ]] && tail -n 20 "$idp_log" >&2 || true
      stop_social_mock_idp
      exit 1
    fi
    sleep 1
    wait_i=$((wait_i + 1))
  done

  if [[ ! -s "$ready_file" ]]; then
    log_err "等待本地 OIDC Mock IdP 就绪超时 (${idp_log})"
    stop_social_mock_idp
    exit 1
  fi

  TEST_SOCIAL_MOCK_IDP_URL="$(node -e 'const fs=require("node:fs");const d=JSON.parse(fs.readFileSync(process.argv[1],"utf8"));process.stdout.write((d.issuer||"").replace(/\/+$/,""));' "$node_ready")"
  if [[ -z "$TEST_SOCIAL_MOCK_IDP_URL" ]]; then
    log_err "解析本地 OIDC Mock IdP 就绪文件 issuer 失败: $ready_file"
    stop_social_mock_idp
    exit 1
  fi

  export E2E_SOCIAL_MOCK_IDP_URL="$TEST_SOCIAL_MOCK_IDP_URL"
  export E2E_SOCIAL_PROVIDER_KEY="$TEST_SOCIAL_PROVIDER_KEY"
  export E2E_SOCIAL_MOCK_CLIENT_ID="$TEST_SOCIAL_CLIENT_ID"
  export E2E_SOCIAL_MOCK_CLIENT_SECRET="$TEST_SOCIAL_CLIENT_SECRET"
  log_ok "本地 RS256 OIDC Mock IdP 已就绪: $TEST_SOCIAL_MOCK_IDP_URL (provider=$TEST_SOCIAL_PROVIDER_KEY)"
}

is_managed_server_running() {
  local mode="$1"
  local prefixes=()
  if [[ "$mode" == "cloud" ]]; then
    prefixes=("cloud-gateway" "cloud-auth" "cloud-system")
  else
    prefixes=("server")
  fi
  local prefix pid winpid port_pid
  for prefix in "${prefixes[@]}"; do
    pid=""
    winpid=""
    port_pid=""
    if [[ -f "$PID_DIR/${prefix}.pid" ]]; then
      pid="$(tr -d '[:space:]' < "$PID_DIR/${prefix}.pid" || true)"
    fi
    if [[ -f "$PID_DIR/${prefix}.meta" ]]; then
      winpid="$(meta_get "$PID_DIR/${prefix}.meta" "WINPID" || true)"
      port_pid="$(meta_get "$PID_DIR/${prefix}.meta" "PORT_PID" || true)"
    fi
    if is_pid_alive "$pid" "$winpid" || { [[ -n "$port_pid" ]] && is_pid_alive "" "$port_pid"; }; then
      return 0
    fi
  done
  return 1
}

detect_running_server_mode() {
  local other_mode="cloud"
  [[ "$OPT_MODE" == "cloud" ]] && other_mode="monolith"
  if is_managed_server_running "$OPT_MODE"; then
    printf '%s' "$OPT_MODE"
  elif is_managed_server_running "$other_mode"; then
    printf '%s' "$other_mode"
  fi
}

probe_server_auth_flags() {
  local api_base="${1%/}"
  node -e 'fetch(process.argv[1],{signal:AbortSignal.timeout(3000)}).then((r)=>(r.ok?r.json():null)).then((j)=>{if(j&&j.code===200&&j.data&&typeof j.data.enabled==="boolean"&&typeof j.data.tenantEnabled==="boolean"){process.stdout.write(`${j.data.enabled}|${j.data.tenantEnabled}`);process.exit(0);}process.exit(1);}).catch(()=>process.exit(1));' "${api_base}/admin/auth/captcha" 2>/dev/null
}

# 后端多开关统一调度（固定 4 参 + Bash 3.2 兼容命名 KEY=VALUE，未识别键名 Fail-Fast 拦截）
# 用法: invoke_server_for_mode_with_flags <target_mode> <subcmd> <captcha_val> <tenant_val> [KEY=VALUE ...]
invoke_server_for_mode_with_flags() {
  if [[ "$#" -lt 4 ]]; then
    log_err "invoke_server_for_mode_with_flags 至少需要 4 个固定位置参数 (target_mode subcmd captcha_val tenant_val)"
    return 1
  fi
  local target_mode="$1"
  local subcmd="$2"
  local captcha_val="$3"
  local tenant_val="$4"
  shift 4

  # 1. 初始化全部受管命名开关局部变量为空串（兼容 macOS Bash 3.2，禁用 declare -A）
  local ext_file_arg="" ext_notice_arg="" ext_notice_rt_arg="" ext_openapi_arg=""
  local ext_auth_otp_arg="" ext_auth_otp_sms_arg="" ext_auth_otp_email_arg=""
  local ext_job_local_arg="" ext_job_local_demo_arg="" ext_auth_social_arg=""
  local ext_auth_mfa_arg="" ext_auth_mfa_policy_arg="" ext_open_platform_arg=""
  local ext_screen_arg="" ext_screen_rt_arg="" ext_screen_demo_arg=""
  local ext_message_arg="" ext_task_center_arg="" ext_task_center_upload_mode_arg=""
  local ext_audit_diff_arg="" ext_audit_diff_retention_days_arg=""
  local ext_sso_server_arg="" ext_sso_server_issuer_arg="" ext_sso_server_admin_origin_arg=""
  local ext_sso_server_allow_insecure_http_arg=""
  local ext_sso_allowed_custom_schemes_arg="" ext_sso_allowed_custom_schemes_set="false"
  local cors_allowed_custom_schemes_arg="" cors_allowed_custom_schemes_set="false"
  local ext_workflow_arg="" ext_workflow_upload_mode_arg="" ext_workflow_notice_enabled_arg=""
  local ext_pay_arg="" ext_pay_allow_mock_in_prod_arg="" ext_pay_public_notify_base_url_arg=""
  local ext_document_arg="" ext_document_upload_mode_arg=""
  local ext_document_gotenberg_enabled_arg="" ext_document_gotenberg_url_arg=""
  local ext_i18n_arg="" ext_i18n_default_locale_arg=""
  local ext_ai_arg="" ext_ai_vector_mode_arg="" ext_ai_upload_mode_arg="" ext_ai_allowed_internal_hosts_arg=""
  local ext_member_arg="" ext_member_mock_login_arg="" ext_member_allow_mock_in_prod_arg=""
  local ext_member_allow_public_tenant_list_arg="" ext_member_sms_enabled_arg=""
  local ext_member_sms_dev_log_only_arg="" ext_member_wechat_api_base_url_arg=""
  local ext_member_native_social_base_url_arg="" ext_member_account_delete_reauth_window_arg=""
  local ext_mall_arg="" ext_mall_mock_pay_arg="" ext_mall_allow_mock_in_prod_arg=""
  local ext_mall_order_expire_seconds_override_arg="" ext_mall_scheduler_fixed_delay_ms_arg=""
  local ext_desktop_arg="" ext_workspace_arg=""
  local ext_portal_arg="" ext_portal_site_code_fallback_arg="" ext_portal_local_test_domains_arg=""
  local ext_portal_schedule_interval_arg="" ext_portal_counter_flush_interval_arg=""
  local ext_job_arg="" ext_job_server_urls_arg="" ext_job_worker_enabled_arg=""
  local ext_job_worker_hmac_secret_arg="" ext_job_proxy_secret_arg=""

  # 2. 解析并严格校验命名 KEY=VALUE 覆盖参数（未识别键立即 Fail-Fast 报错）
  local kv key val
  for kv in "$@"; do
    if [[ "$kv" != *=* ]]; then
      log_err "invoke_server_for_mode_with_flags 命名参数格式非法（须为 KEY=VALUE）: $kv"
      return 1
    fi
    key="${kv%%=*}"
    val="${kv#*=}"
    case "$key" in
      ext_file) ext_file_arg="$val" ;;
      ext_notice) ext_notice_arg="$val" ;;
      ext_notice_rt) ext_notice_rt_arg="$val" ;;
      ext_openapi) ext_openapi_arg="$val" ;;
      ext_auth_otp) ext_auth_otp_arg="$val" ;;
      ext_auth_otp_sms) ext_auth_otp_sms_arg="$val" ;;
      ext_auth_otp_email) ext_auth_otp_email_arg="$val" ;;
      ext_job_local) ext_job_local_arg="$val" ;;
      ext_job_local_demo) ext_job_local_demo_arg="$val" ;;
      ext_auth_social) ext_auth_social_arg="$val" ;;
      ext_auth_mfa) ext_auth_mfa_arg="$val" ;;
      ext_auth_mfa_policy) ext_auth_mfa_policy_arg="$val" ;;
      ext_open_platform) ext_open_platform_arg="$val" ;;
      ext_screen) ext_screen_arg="$val" ;;
      ext_screen_rt) ext_screen_rt_arg="$val" ;;
      ext_screen_demo) ext_screen_demo_arg="$val" ;;
      ext_message) ext_message_arg="$val" ;;
      ext_task_center) ext_task_center_arg="$val" ;;
      ext_task_center_upload_mode) ext_task_center_upload_mode_arg="$val" ;;
      ext_audit_diff) ext_audit_diff_arg="$val" ;;
      ext_audit_diff_retention_days) ext_audit_diff_retention_days_arg="$val" ;;
      ext_sso_server) ext_sso_server_arg="$val" ;;
      ext_sso_server_issuer) ext_sso_server_issuer_arg="$val" ;;
      ext_sso_server_admin_origin) ext_sso_server_admin_origin_arg="$val" ;;
      ext_sso_server_allow_insecure_http) ext_sso_server_allow_insecure_http_arg="$val" ;;
      ext_sso_allowed_custom_schemes)
        ext_sso_allowed_custom_schemes_arg="$val"
        ext_sso_allowed_custom_schemes_set="true"
        ;;
      cors_allowed_custom_schemes)
        cors_allowed_custom_schemes_arg="$val"
        cors_allowed_custom_schemes_set="true"
        ;;
      ext_workflow) ext_workflow_arg="$val" ;;
      ext_workflow_upload_mode) ext_workflow_upload_mode_arg="$val" ;;
      ext_workflow_notice_enabled) ext_workflow_notice_enabled_arg="$val" ;;
      ext_pay) ext_pay_arg="$val" ;;
      ext_pay_allow_mock_in_prod) ext_pay_allow_mock_in_prod_arg="$val" ;;
      ext_pay_public_notify_base_url) ext_pay_public_notify_base_url_arg="$val" ;;
      ext_document) ext_document_arg="$val" ;;
      ext_document_upload_mode) ext_document_upload_mode_arg="$val" ;;
      ext_document_gotenberg_enabled) ext_document_gotenberg_enabled_arg="$val" ;;
      ext_document_gotenberg_url) ext_document_gotenberg_url_arg="$val" ;;
      ext_i18n) ext_i18n_arg="$val" ;;
      ext_i18n_default_locale) ext_i18n_default_locale_arg="$val" ;;
      ext_ai) ext_ai_arg="$val" ;;
      ext_ai_vector_mode) ext_ai_vector_mode_arg="$val" ;;
      ext_ai_upload_mode) ext_ai_upload_mode_arg="$val" ;;
      ext_ai_allowed_internal_hosts) ext_ai_allowed_internal_hosts_arg="$val" ;;
      ext_member) ext_member_arg="$val" ;;
      ext_member_mock_login) ext_member_mock_login_arg="$val" ;;
      ext_member_allow_mock_in_prod) ext_member_allow_mock_in_prod_arg="$val" ;;
      ext_member_allow_public_tenant_list) ext_member_allow_public_tenant_list_arg="$val" ;;
      ext_member_sms_enabled) ext_member_sms_enabled_arg="$val" ;;
      ext_member_sms_dev_log_only) ext_member_sms_dev_log_only_arg="$val" ;;
      ext_member_wechat_api_base_url) ext_member_wechat_api_base_url_arg="$val" ;;
      ext_member_native_social_base_url) ext_member_native_social_base_url_arg="$val" ;;
      ext_member_account_delete_reauth_window) ext_member_account_delete_reauth_window_arg="$val" ;;
      ext_mall) ext_mall_arg="$val" ;;
      ext_mall_mock_pay) ext_mall_mock_pay_arg="$val" ;;
      ext_mall_allow_mock_in_prod) ext_mall_allow_mock_in_prod_arg="$val" ;;
      ext_mall_order_expire_seconds_override) ext_mall_order_expire_seconds_override_arg="$val" ;;
      ext_mall_scheduler_fixed_delay_ms) ext_mall_scheduler_fixed_delay_ms_arg="$val" ;;
      ext_desktop) ext_desktop_arg="$val" ;;
      ext_workspace) ext_workspace_arg="$val" ;;
      ext_portal) ext_portal_arg="$val" ;;
      ext_portal_site_code_fallback) ext_portal_site_code_fallback_arg="$val" ;;
      ext_portal_local_test_domains) ext_portal_local_test_domains_arg="$val" ;;
      ext_portal_schedule_interval) ext_portal_schedule_interval_arg="$val" ;;
      ext_portal_counter_flush_interval) ext_portal_counter_flush_interval_arg="$val" ;;
      ext_job) ext_job_arg="$val" ;;
      ext_job_server_urls) ext_job_server_urls_arg="$val" ;;
      ext_job_worker_enabled) ext_job_worker_enabled_arg="$val" ;;
      ext_job_worker_hmac_secret) ext_job_worker_hmac_secret_arg="$val" ;;
      ext_job_proxy_secret) ext_job_proxy_secret_arg="$val" ;;
      *)
        log_err "invoke_server_for_mode_with_flags 检测到未定义的开关键名: $key"
        return 1
        ;;
    esac
  done

  local active_suite="${TEST_ACTIVE_SLICE_SUITE:-$OPT_TEST_SUITE}"
  local prev_mode="$OPT_MODE"
  local prev_server_args="$OPT_SERVER_ARGS"
  local prev_server_args_set="$OPT_SERVER_ARGS_SET"

  OPT_MODE="$target_mode"
  if [[ "$subcmd" == "stop" ]]; then
    invoke_server stop
    local stop_rc=$?
    OPT_MODE="$prev_mode"
    return "$stop_rc"
  fi

  local ext_file_val="${ext_file_arg:-${SOLID_EXT_FILE_ENABLED:-false}}"
  if [[ ( "$active_suite" == "ext-file" || "$active_suite" == "desktop-collab" ) && -z "$ext_file_arg" && -z "${SOLID_EXT_FILE_ENABLED:-}" ]]; then
    ext_file_val="true"
  fi
  local ext_notice_val="${ext_notice_arg:-${SOLID_EXT_NOTICE_ENABLED:-false}}"
  local ext_notice_rt_val="${ext_notice_rt_arg:-${SOLID_EXT_NOTICE_REALTIME_ENABLED:-false}}"
  if [[ "$active_suite" == "ext-notice" || "$active_suite" == "desktop-collab" ]]; then
    if [[ -z "$ext_notice_arg" && -z "${SOLID_EXT_NOTICE_ENABLED:-}" ]]; then
      ext_notice_val="true"
    fi
    if [[ -z "$ext_notice_rt_arg" && -z "${SOLID_EXT_NOTICE_REALTIME_ENABLED:-}" ]]; then
      ext_notice_rt_val="true"
    fi
  elif [[ "$active_suite" == "ext-workflow" || "$active_suite" == "portal-collab" ]]; then
    if [[ -z "$ext_notice_arg" && -z "${SOLID_EXT_NOTICE_ENABLED:-}" ]]; then
      ext_notice_val="true"
    fi
  fi
  local ext_openapi_val="${ext_openapi_arg:-${SOLID_EXT_OPENAPI_ENABLED:-false}}"
  if [[ "$active_suite" == "ext-openapi" && -z "$ext_openapi_arg" && -z "${SOLID_EXT_OPENAPI_ENABLED:-}" ]]; then
    ext_openapi_val="true"
  fi
  local ext_auth_otp_val="${ext_auth_otp_arg:-${SOLID_EXT_AUTH_OTP_ENABLED:-false}}"
  local ext_auth_otp_sms_val="${ext_auth_otp_sms_arg:-${SOLID_EXT_AUTH_OTP_SMS_ENABLED:-false}}"
  local ext_auth_otp_email_val="${ext_auth_otp_email_arg:-${SOLID_EXT_AUTH_OTP_EMAIL_ENABLED:-false}}"
  if [[ "$active_suite" == "ext-auth-otp" || "$active_suite" == "ext-auth-social" || "$active_suite" == "ext-auth-mfa" ]]; then
    if [[ -z "$ext_auth_otp_arg" && -z "${SOLID_EXT_AUTH_OTP_ENABLED:-}" ]]; then
      ext_auth_otp_val="true"
    fi
    if [[ -z "$ext_auth_otp_sms_arg" && -z "${SOLID_EXT_AUTH_OTP_SMS_ENABLED:-}" ]]; then
      ext_auth_otp_sms_val="true"
    fi
    if [[ -z "$ext_auth_otp_email_arg" && -z "${SOLID_EXT_AUTH_OTP_EMAIL_ENABLED:-}" ]]; then
      ext_auth_otp_email_val="true"
    fi
  fi
  local ext_job_local_val="${ext_job_local_arg:-${SOLID_EXT_JOB_LOCAL_ENABLED:-false}}"
  local ext_job_local_demo_val="${ext_job_local_demo_arg:-${SOLID_EXT_JOB_LOCAL_DEMO_HANDLER_ENABLED:-false}}"
  if [[ "$active_suite" == "ext-job-local" ]]; then
    if [[ -z "$ext_job_local_arg" && -z "${SOLID_EXT_JOB_LOCAL_ENABLED:-}" ]]; then
      ext_job_local_val="true"
    fi
    if [[ -z "$ext_job_local_demo_arg" && -z "${SOLID_EXT_JOB_LOCAL_DEMO_HANDLER_ENABLED:-}" ]]; then
      ext_job_local_demo_val="true"
    fi
  fi
  local ext_auth_social_val="${ext_auth_social_arg:-${SOLID_EXT_AUTH_SOCIAL_ENABLED:-false}}"
  if [[ ( "$active_suite" == "ext-auth-social" || "$active_suite" == "ext-auth-mfa" ) && -z "$ext_auth_social_arg" && -z "${SOLID_EXT_AUTH_SOCIAL_ENABLED:-}" ]]; then
    ext_auth_social_val="true"
  fi
  local ext_auth_mfa_val="${ext_auth_mfa_arg:-${SOLID_EXT_AUTH_MFA_ENABLED:-false}}"
  if [[ ( "$active_suite" == "ext-auth-mfa" || "$active_suite" == "desktop-core" ) && -z "$ext_auth_mfa_arg" && -z "${SOLID_EXT_AUTH_MFA_ENABLED:-}" ]]; then
    ext_auth_mfa_val="true"
  fi
  local ext_auth_mfa_policy_val="${ext_auth_mfa_policy_arg:-${SOLID_EXT_AUTH_MFA_ENFORCE_POLICY:-OPTIONAL}}"
  local ext_open_platform_val="${ext_open_platform_arg:-${SOLID_EXT_OPEN_PLATFORM_ENABLED:-false}}"
  if [[ "$active_suite" == "ext-open-platform" && -z "$ext_open_platform_arg" && -z "${SOLID_EXT_OPEN_PLATFORM_ENABLED:-}" ]]; then
    ext_open_platform_val="true"
  fi
  local ext_screen_val="${ext_screen_arg:-${SOLID_EXT_SCREEN_ENABLED:-false}}"
  local ext_screen_rt_val="${ext_screen_rt_arg:-${SOLID_EXT_SCREEN_REALTIME_ENABLED:-false}}"
  local ext_screen_demo_val="${ext_screen_demo_arg:-${SOLID_EXT_SCREEN_DEMO_METRICS_ENABLED:-false}}"
  if [[ "$active_suite" == "ext-screen" ]]; then
    if [[ -z "$ext_screen_arg" && -z "${SOLID_EXT_SCREEN_ENABLED:-}" ]]; then
      ext_screen_val="true"
    fi
    if [[ -z "$ext_screen_rt_arg" && -z "${SOLID_EXT_SCREEN_REALTIME_ENABLED:-}" ]]; then
      ext_screen_rt_val="true"
    fi
    if [[ -z "$ext_screen_demo_arg" && -z "${SOLID_EXT_SCREEN_DEMO_METRICS_ENABLED:-}" ]]; then
      ext_screen_demo_val="true"
    fi
  fi
  local ext_message_val="${ext_message_arg:-${SOLID_EXT_MESSAGE_ENABLED:-false}}"
  if [[ ( "$active_suite" == "ext-message" || "$active_suite" == "portal-collab" ) && -z "$ext_message_arg" && -z "${SOLID_EXT_MESSAGE_ENABLED:-}" ]]; then
    ext_message_val="true"
  fi
  local ext_task_center_val="${ext_task_center_arg:-${SOLID_EXT_TASK_CENTER_ENABLED:-false}}"
  local ext_task_center_upload_mode_val="${ext_task_center_upload_mode_arg:-${SOLID_EXT_TASK_CENTER_UPLOAD_MODE:-AUTO}}"
  if [[ ( "$active_suite" == "ext-task-center" || "$active_suite" == "desktop-collab" ) && -z "$ext_task_center_arg" && -z "${SOLID_EXT_TASK_CENTER_ENABLED:-}" ]]; then
    ext_task_center_val="true"
  fi
  local ext_audit_diff_val="${ext_audit_diff_arg:-${SOLID_EXT_AUDIT_DIFF_ENABLED:-false}}"
  local ext_audit_diff_retention_days_val="${ext_audit_diff_retention_days_arg:-${SOLID_EXT_AUDIT_DIFF_RETENTION_DAYS:-180}}"
  if [[ ( "$active_suite" == "ext-audit-diff" || "$active_suite" == "portal-collab" ) && -z "$ext_audit_diff_arg" && -z "${SOLID_EXT_AUDIT_DIFF_ENABLED:-}" ]]; then
    ext_audit_diff_val="true"
  fi
  local ext_sso_server_val="${ext_sso_server_arg:-${SOLID_EXT_SSO_SERVER_ENABLED:-false}}"
  local ext_sso_server_issuer_val="${ext_sso_server_issuer_arg:-${SOLID_EXT_SSO_SERVER_ISSUER:-http://127.0.0.1:${SOLID_GATEWAY_PORT:-28100}}}"
  local ext_sso_server_admin_origin_val="${ext_sso_server_admin_origin_arg:-${SOLID_EXT_SSO_SERVER_ADMIN_ORIGIN:-${E2E_ADMIN_WEB_URL:-http://localhost:28000}}}"
  local ext_sso_server_allow_insecure_http_val="${ext_sso_server_allow_insecure_http_arg:-${SOLID_EXT_SSO_SERVER_ALLOW_INSECURE_HTTP:-false}}"
  local ext_sso_allowed_custom_schemes_val="${SOLID_EXT_SSO_SERVER_ALLOWED_CUSTOM_SCHEMES:-}"
  if [[ "$ext_sso_allowed_custom_schemes_set" == "true" ]]; then
    ext_sso_allowed_custom_schemes_val="$ext_sso_allowed_custom_schemes_arg"
  elif [[ "$active_suite" == "desktop-collab" && -z "${SOLID_EXT_SSO_SERVER_ALLOWED_CUSTOM_SCHEMES:-}" ]]; then
    ext_sso_allowed_custom_schemes_val="solid-desktop,tauri"
  fi
  local cors_allowed_custom_schemes_val="${SOLID_CORS_ALLOWED_CUSTOM_SCHEMES:-}"
  if [[ "$cors_allowed_custom_schemes_set" == "true" ]]; then
    cors_allowed_custom_schemes_val="$cors_allowed_custom_schemes_arg"
  elif [[ "$active_suite" == "desktop-collab" && -z "${SOLID_CORS_ALLOWED_CUSTOM_SCHEMES:-}" ]]; then
    cors_allowed_custom_schemes_val="solid-desktop,tauri"
  fi
  if [[ "$active_suite" == "ext-sso-server" ]]; then
    if [[ -z "$ext_sso_server_arg" && -z "${SOLID_EXT_SSO_SERVER_ENABLED:-}" ]]; then
      ext_sso_server_val="true"
    fi
    if [[ -z "$ext_sso_server_allow_insecure_http_arg" && -z "${SOLID_EXT_SSO_SERVER_ALLOW_INSECURE_HTTP:-}" ]]; then
      ext_sso_server_allow_insecure_http_val="true"
    fi
    if [[ -z "$ext_auth_mfa_arg" && -z "${SOLID_EXT_AUTH_MFA_ENABLED:-}" ]]; then
      ext_auth_mfa_val="true"
      ext_auth_mfa_policy_val="${ext_auth_mfa_policy_arg:-${SOLID_EXT_AUTH_MFA_ENFORCE_POLICY:-OPTIONAL}}"
    fi
  elif [[ "$active_suite" == "desktop-collab" ]]; then
    if [[ -z "$ext_sso_server_arg" && -z "${SOLID_EXT_SSO_SERVER_ENABLED:-}" ]]; then
      ext_sso_server_val="true"
    fi
    if [[ -z "$ext_sso_server_allow_insecure_http_arg" && -z "${SOLID_EXT_SSO_SERVER_ALLOW_INSECURE_HTTP:-}" ]]; then
      ext_sso_server_allow_insecure_http_val="true"
    fi
  fi
  local ext_workflow_val="${ext_workflow_arg:-${SOLID_EXT_WORKFLOW_ENABLED:-false}}"
  local ext_workflow_upload_mode_val="${ext_workflow_upload_mode_arg:-${SOLID_EXT_WORKFLOW_UPLOAD_MODE:-AUTO}}"
  local ext_workflow_notice_enabled_val="${ext_workflow_notice_enabled_arg:-${SOLID_EXT_WORKFLOW_NOTICE_ENABLED:-true}}"
  if [[ ( "$active_suite" == "ext-workflow" || "$active_suite" == "desktop-collab" ) && -z "$ext_workflow_arg" && -z "${SOLID_EXT_WORKFLOW_ENABLED:-}" ]]; then
    ext_workflow_val="true"
  fi
  local ext_pay_val="${ext_pay_arg:-${SOLID_EXT_PAY_ENABLED:-false}}"
  local ext_pay_allow_mock_in_prod_val="${ext_pay_allow_mock_in_prod_arg:-${SOLID_EXT_PAY_ALLOW_MOCK_IN_PROD:-false}}"
  local ext_pay_public_notify_base_url_val="${ext_pay_public_notify_base_url_arg:-${SOLID_EXT_PAY_PUBLIC_NOTIFY_BASE_URL:-http://127.0.0.1:${SOLID_GATEWAY_PORT:-28100}}}"
  if [[ ( "$active_suite" == "ext-pay" || "$active_suite" == "ext-mall" ) && -z "$ext_pay_arg" && -z "${SOLID_EXT_PAY_ENABLED:-}" ]]; then
    ext_pay_val="true"
  fi
  local ext_document_val="${ext_document_arg:-${SOLID_EXT_DOCUMENT_ENABLED:-false}}"
  local ext_document_upload_mode_val="${ext_document_upload_mode_arg:-${SOLID_EXT_DOCUMENT_UPLOAD_MODE:-AUTO}}"
  local ext_document_gotenberg_enabled_val="${ext_document_gotenberg_enabled_arg:-${SOLID_DOCUMENT_GOTENBERG_ENABLED:-false}}"
  local ext_document_gotenberg_url_val="${ext_document_gotenberg_url_arg:-${SOLID_DOCUMENT_GOTENBERG_URL:-${TEST_GOTENBERG_MOCK_URL:-}}}"
  if [[ "$active_suite" == "ext-document" ]]; then
    if [[ -z "$ext_document_arg" && -z "${SOLID_EXT_DOCUMENT_ENABLED:-}" ]]; then
      ext_document_val="true"
    fi
    if [[ -z "$ext_document_gotenberg_enabled_arg" && -z "${SOLID_DOCUMENT_GOTENBERG_ENABLED:-}" ]]; then
      ext_document_gotenberg_enabled_val="true"
    fi
  elif [[ "$active_suite" == "desktop-collab" ]]; then
    if [[ -z "$ext_document_arg" && -z "${SOLID_EXT_DOCUMENT_ENABLED:-}" ]]; then
      ext_document_val="true"
    fi
    if [[ -z "$ext_document_gotenberg_enabled_arg" ]]; then
      ext_document_gotenberg_enabled_val="false"
    fi
  fi
  local ext_i18n_val="${ext_i18n_arg:-${SOLID_EXT_I18N_ENABLED:-false}}"
  local ext_i18n_default_locale_val="${ext_i18n_default_locale_arg:-${SOLID_EXT_I18N_DEFAULT_LOCALE:-zh-CN}}"
  if [[ "$active_suite" == "ext-i18n" || "$active_suite" == "portal-collab" ]]; then
    if [[ -z "$ext_i18n_arg" && -z "${SOLID_EXT_I18N_ENABLED:-}" ]]; then
      ext_i18n_val="true"
    fi
  fi
  local ext_ai_val="${ext_ai_arg:-${SOLID_EXT_AI_ENABLED:-false}}"
  local ext_ai_vector_mode_val="${ext_ai_vector_mode_arg:-${SOLID_EXT_AI_VECTOR_MODE:-db}}"
  local ext_ai_upload_mode_val="${ext_ai_upload_mode_arg:-${SOLID_EXT_AI_UPLOAD_MODE:-AUTO}}"
  local ext_ai_allowed_internal_hosts_val="${ext_ai_allowed_internal_hosts_arg:-${SOLID_EXT_AI_ALLOWED_INTERNAL_HOSTS:-}}"
  if [[ "$active_suite" == "ext-ai" ]]; then
    if [[ -z "$ext_ai_arg" && -z "${SOLID_EXT_AI_ENABLED:-}" ]]; then
      ext_ai_val="true"
    fi
    if [[ -z "$ext_ai_allowed_internal_hosts_arg" && -z "${SOLID_EXT_AI_ALLOWED_INTERNAL_HOSTS:-}" ]]; then
      ext_ai_allowed_internal_hosts_val="127.0.0.1,localhost"
    fi
  fi
  local ext_member_val="${ext_member_arg:-${SOLID_EXT_MEMBER_ENABLED:-false}}"
  local ext_member_mock_login_val="${ext_member_mock_login_arg:-${SOLID_EXT_MEMBER_MOCK_LOGIN_ENABLED:-false}}"
  local ext_member_allow_mock_in_prod_val="${ext_member_allow_mock_in_prod_arg:-${SOLID_EXT_MEMBER_ALLOW_MOCK_IN_PROD:-false}}"
  local ext_member_allow_public_tenant_list_val="${ext_member_allow_public_tenant_list_arg:-${SOLID_EXT_MEMBER_ALLOW_PUBLIC_TENANT_LIST:-false}}"
  local ext_member_sms_enabled_val="${ext_member_sms_enabled_arg:-${SOLID_EXT_MEMBER_SMS_ENABLED:-false}}"
  local ext_member_sms_dev_log_only_val="${ext_member_sms_dev_log_only_arg:-${SOLID_EXT_MEMBER_SMS_DEV_LOG_ONLY:-false}}"
  local ext_member_wechat_api_base_url_val="${ext_member_wechat_api_base_url_arg:-${TEST_WECHAT_MP_MOCK_URL:-}}"
  local ext_member_native_social_base_url_val="${ext_member_native_social_base_url_arg:-}"
  local ext_member_account_delete_reauth_window_val="${ext_member_account_delete_reauth_window_arg:-}"
  if [[ "$active_suite" == "ext-member" || "$active_suite" == "ext-mall" || "$active_suite" == "app-member" || "$active_suite" == "app-mall" ]]; then
    [[ -z "$ext_member_arg" ]] && ext_member_val="true"
    [[ -z "$ext_member_mock_login_arg" ]] && ext_member_mock_login_val="true"
    [[ -z "$ext_member_allow_mock_in_prod_arg" ]] && ext_member_allow_mock_in_prod_val="false"
    [[ -z "$ext_member_allow_public_tenant_list_arg" ]] && ext_member_allow_public_tenant_list_val="true"
    [[ -z "$ext_member_sms_enabled_arg" ]] && ext_member_sms_enabled_val="true"
    [[ -z "$ext_member_sms_dev_log_only_arg" ]] && ext_member_sms_dev_log_only_val="true"
    if [[ -z "$ext_member_native_social_base_url_arg" ]]; then
      ext_member_native_social_base_url_val="${TEST_NATIVE_APP_SOCIAL_MOCK_URL:-}"
    fi
    if [[ -z "$ext_member_account_delete_reauth_window_arg" ]]; then
      if [[ "$active_suite" == "ext-member" || "$active_suite" == "app-member" ]]; then
        # 15s 窗口兼容 Cloud 三壳与远端开发中间件单次请求 ~5s 峰值 RTT，避免刚登录即注销误触 127027
        ext_member_account_delete_reauth_window_val="${SOLID_EXT_MEMBER_ACCOUNT_DELETE_REAUTH_WINDOW:-15s}"
      elif [[ "$active_suite" == "ext-mall" || "$active_suite" == "app-mall" ]]; then
        # ext-mall / app-mall 仅验证在途订单/售后 127026 阻断与完结放行，使用 60s 避免网络抖动误触 127027
        ext_member_account_delete_reauth_window_val="${SOLID_EXT_MEMBER_ACCOUNT_DELETE_REAUTH_WINDOW:-60s}"
      fi
    fi
  fi
  local ext_mall_val="${ext_mall_arg:-${SOLID_EXT_MALL_ENABLED:-false}}"
  local ext_mall_mock_pay_val="${ext_mall_mock_pay_arg:-${SOLID_EXT_MALL_MOCK_PAY_ENABLED:-false}}"
  local ext_mall_allow_mock_in_prod_val="${ext_mall_allow_mock_in_prod_arg:-${SOLID_EXT_MALL_ALLOW_MOCK_IN_PROD:-false}}"
  local ext_mall_order_expire_seconds_override_val="${ext_mall_order_expire_seconds_override_arg:-0}"
  local ext_mall_scheduler_fixed_delay_ms_val="${ext_mall_scheduler_fixed_delay_ms_arg:-60000}"
  if [[ "$active_suite" == "ext-mall" || "$active_suite" == "app-mall" ]]; then
    [[ -z "$ext_pay_arg" && -z "${SOLID_EXT_PAY_ENABLED:-}" ]] && ext_pay_val="true"
    [[ -z "$ext_mall_arg" ]] && ext_mall_val="true"
    [[ -z "$ext_mall_mock_pay_arg" ]] && ext_mall_mock_pay_val="true"
    [[ -z "$ext_mall_allow_mock_in_prod_arg" ]] && ext_mall_allow_mock_in_prod_val="false"
    [[ -z "$ext_mall_order_expire_seconds_override_arg" ]] && ext_mall_order_expire_seconds_override_val="25"
    [[ -z "$ext_mall_scheduler_fixed_delay_ms_arg" ]] && ext_mall_scheduler_fixed_delay_ms_val="5000"
  fi
  local ext_desktop_val="${ext_desktop_arg:-${SOLID_EXT_DESKTOP_ENABLED:-false}}"
  if [[ ( "$active_suite" == "ext-desktop" || "$active_suite" == "desktop-core" ) && -z "$ext_desktop_arg" && -z "${SOLID_EXT_DESKTOP_ENABLED:-}" ]]; then
    ext_desktop_val="true"
  fi
  local ext_workspace_val="${ext_workspace_arg:-${SOLID_EXT_WORKSPACE_ENABLED:-false}}"
  if [[ ( "$active_suite" == "ext-workspace" || "$active_suite" == "desktop-core" || "$active_suite" == "desktop-collab" ) && -z "$ext_workspace_arg" && -z "${SOLID_EXT_WORKSPACE_ENABLED:-}" ]]; then
    ext_workspace_val="true"
  fi
  local ext_portal_val="${ext_portal_arg:-${SOLID_EXT_PORTAL_ENABLED:-false}}"
  local ext_portal_site_code_fallback_val="${ext_portal_site_code_fallback_arg:-${SOLID_EXT_PORTAL_ALLOW_SITE_CODE_FALLBACK:-false}}"
  local ext_portal_local_test_domains_val="${ext_portal_local_test_domains_arg:-${SOLID_EXT_PORTAL_ALLOW_LOCAL_TEST_DOMAINS:-false}}"
  local ext_portal_schedule_interval_val="${ext_portal_schedule_interval_arg:-PT60S}"
  local ext_portal_counter_flush_interval_val="${ext_portal_counter_flush_interval_arg:-PT60S}"
  if [[ "$active_suite" == "ext-portal" || "$active_suite" == "portal-core" || "$active_suite" == "portal-collab" ]]; then
    [[ -z "$ext_portal_arg" && -z "${SOLID_EXT_PORTAL_ENABLED:-}" ]] && ext_portal_val="true"
    [[ -z "$ext_portal_site_code_fallback_arg" && -z "${SOLID_EXT_PORTAL_ALLOW_SITE_CODE_FALLBACK:-}" ]] && ext_portal_site_code_fallback_val="true"
    [[ -z "$ext_portal_local_test_domains_arg" && -z "${SOLID_EXT_PORTAL_ALLOW_LOCAL_TEST_DOMAINS:-}" ]] && ext_portal_local_test_domains_val="true"
    [[ -z "$ext_portal_schedule_interval_arg" ]] && ext_portal_schedule_interval_val="PT2S"
    [[ -z "$ext_portal_counter_flush_interval_arg" ]] && ext_portal_counter_flush_interval_val="PT2S"
  fi
  local ext_job_val="${ext_job_arg:-${SOLID_EXT_JOB_ENABLED:-false}}"
  local ext_job_server_urls_val="${ext_job_server_urls_arg:-${SOLID_EXT_JOB_SERVER_URLS:-${TEST_ATENG_JOB_MOCK_URL:-}}}"
  local ext_job_worker_enabled_val="${ext_job_worker_enabled_arg:-${SOLID_EXT_JOB_WORKER_ENABLED:-true}}"
  local ext_job_worker_hmac_secret_val="${ext_job_worker_hmac_secret_arg:-${SOLID_EXT_JOB_WORKER_HMAC_SECRET:-${TEST_ATENG_JOB_MOCK_HMAC_SECRET:-}}}"
  local ext_job_proxy_secret_val="${ext_job_proxy_secret_arg:-${SOLID_EXT_JOB_CONSOLE_PROXY_SECRET:-${TEST_ATENG_JOB_MOCK_PROXY_SECRET:-}}}"
  if [[ "$active_suite" == "ext-job" ]]; then
    [[ -z "$ext_job_arg" && -z "${SOLID_EXT_JOB_ENABLED:-}" ]] && ext_job_val="true"
  fi
  local shared_boot_rt_val="false"
  if [[ "$ext_notice_rt_val" == "true" || "$ext_screen_rt_val" == "true" ]]; then
    shared_boot_rt_val="true"
  fi
  local flag_args="--ateng.solid.auth.captcha-enabled=${captcha_val} --ateng.solid.tenant.enabled=${tenant_val} --ateng.boot.mybatis-plus.tenant.enabled=${tenant_val}"
  if [[ "$TEST_BASE_SERVER_ARGS" != *"ateng.solid.ext.file.enabled="* ]]; then
    flag_args="${flag_args} --ateng.solid.ext.file.enabled=${ext_file_val}"
  fi
  if [[ "$TEST_BASE_SERVER_ARGS" != *"ateng.solid.ext.notice.enabled="* ]]; then
    flag_args="${flag_args} --ateng.solid.ext.notice.enabled=${ext_notice_val}"
  fi
  if [[ "$TEST_BASE_SERVER_ARGS" != *"ateng.solid.ext.notice.realtime-enabled="* ]]; then
    flag_args="${flag_args} --ateng.solid.ext.notice.realtime-enabled=${ext_notice_rt_val}"
  fi
  if [[ "$TEST_BASE_SERVER_ARGS" != *"ateng.boot.realtime.enabled="* ]]; then
    flag_args="${flag_args} --ateng.boot.realtime.enabled=${shared_boot_rt_val}"
  fi
  if [[ "$TEST_BASE_SERVER_ARGS" != *"ateng.boot.realtime.sse.enabled="* ]]; then
    flag_args="${flag_args} --ateng.boot.realtime.sse.enabled=${ext_notice_rt_val}"
  fi
  if [[ "$TEST_BASE_SERVER_ARGS" != *"ateng.boot.realtime.websocket.enabled="* ]]; then
    flag_args="${flag_args} --ateng.boot.realtime.websocket.enabled=${ext_screen_rt_val}"
  fi
  if [[ "$ext_screen_rt_val" == "true" && "$TEST_BASE_SERVER_ARGS" != *"ateng.boot.realtime.cors.allowed-origins"* ]]; then
    local rt_admin_origin="${E2E_ADMIN_WEB_URL:-http://localhost:28000}"
    local rt_vben_origin="${E2E_VBEN_WEB_URL:-http://localhost:28001}"
    flag_args="${flag_args} --ateng.boot.realtime.cors.allowed-origins=${rt_admin_origin%/},${rt_vben_origin%/}"
  fi
  if [[ "$TEST_BASE_SERVER_ARGS" != *"ateng.solid.ext.openapi.enabled="* ]]; then
    flag_args="${flag_args} --ateng.solid.ext.openapi.enabled=${ext_openapi_val}"
  fi
  if [[ "$TEST_BASE_SERVER_ARGS" != *"ateng.solid.ext.auth-otp.enabled="* ]]; then
    flag_args="${flag_args} --ateng.solid.ext.auth-otp.enabled=${ext_auth_otp_val}"
  fi
  if [[ "$TEST_BASE_SERVER_ARGS" != *"ateng.solid.ext.auth-otp.sms.enabled="* ]]; then
    flag_args="${flag_args} --ateng.solid.ext.auth-otp.sms.enabled=${ext_auth_otp_sms_val}"
  fi
  if [[ "$TEST_BASE_SERVER_ARGS" != *"ateng.solid.ext.auth-otp.email.enabled="* ]]; then
    flag_args="${flag_args} --ateng.solid.ext.auth-otp.email.enabled=${ext_auth_otp_email_val}"
  fi
  if [[ "$TEST_BASE_SERVER_ARGS" != *"ateng.solid.ext.job-local.enabled="* ]]; then
    flag_args="${flag_args} --ateng.solid.ext.job-local.enabled=${ext_job_local_val}"
  fi
  if [[ "$TEST_BASE_SERVER_ARGS" != *"ateng.solid.ext.job-local.demo-handler-enabled="* ]]; then
    flag_args="${flag_args} --ateng.solid.ext.job-local.demo-handler-enabled=${ext_job_local_demo_val}"
  fi
  if [[ "$TEST_BASE_SERVER_ARGS" != *"ateng.solid.ext.auth-social.enabled="* ]]; then
    flag_args="${flag_args} --ateng.solid.ext.auth-social.enabled=${ext_auth_social_val}"
  fi
  if [[ "$TEST_BASE_SERVER_ARGS" != *"ateng.solid.ext.auth-mfa.enabled="* ]]; then
    flag_args="${flag_args} --ateng.solid.ext.auth-mfa.enabled=${ext_auth_mfa_val}"
  fi
  if [[ "$TEST_BASE_SERVER_ARGS" != *"ateng.solid.ext.auth-mfa.enforce-policy="* ]]; then
    flag_args="${flag_args} --ateng.solid.ext.auth-mfa.enforce-policy=${ext_auth_mfa_policy_val}"
  fi
  if [[ "$ext_auth_mfa_val" == "true" && "$TEST_BASE_SERVER_ARGS" != *"ateng.boot.mfa.enabled="* ]]; then
    flag_args="${flag_args} --ateng.boot.mfa.enabled=true"
  fi
  if [[ "$TEST_BASE_SERVER_ARGS" != *"ateng.solid.ext.open-platform.enabled="* ]]; then
    flag_args="${flag_args} --ateng.solid.ext.open-platform.enabled=${ext_open_platform_val}"
  fi
  if [[ "$TEST_BASE_SERVER_ARGS" != *"ateng.solid.ext.screen.enabled="* ]]; then
    flag_args="${flag_args} --ateng.solid.ext.screen.enabled=${ext_screen_val}"
  fi
  if [[ "$TEST_BASE_SERVER_ARGS" != *"ateng.solid.ext.screen.realtime-enabled="* ]]; then
    flag_args="${flag_args} --ateng.solid.ext.screen.realtime-enabled=${ext_screen_rt_val}"
  fi
  if [[ "$TEST_BASE_SERVER_ARGS" != *"ateng.solid.ext.screen.demo-metrics-enabled="* ]]; then
    flag_args="${flag_args} --ateng.solid.ext.screen.demo-metrics-enabled=${ext_screen_demo_val}"
  fi
  if [[ "$TEST_BASE_SERVER_ARGS" != *"ateng.solid.ext.message.enabled="* ]]; then
    flag_args="${flag_args} --ateng.solid.ext.message.enabled=${ext_message_val}"
  fi
  if [[ "$TEST_BASE_SERVER_ARGS" != *"ateng.solid.ext.task-center.enabled="* ]]; then
    flag_args="${flag_args} --ateng.solid.ext.task-center.enabled=${ext_task_center_val}"
  fi
  if [[ "$ext_task_center_val" == "true" && "$TEST_BASE_SERVER_ARGS" != *"ateng.solid.ext.task-center.upload-mode="* ]]; then
    flag_args="${flag_args} --ateng.solid.ext.task-center.upload-mode=${ext_task_center_upload_mode_val}"
  fi
  if [[ "$TEST_BASE_SERVER_ARGS" != *"ateng.solid.ext.audit-diff.enabled="* ]]; then
    flag_args="${flag_args} --ateng.solid.ext.audit-diff.enabled=${ext_audit_diff_val}"
  fi
  if [[ "$ext_audit_diff_val" == "true" && "$TEST_BASE_SERVER_ARGS" != *"ateng.solid.ext.audit-diff.retention-days="* ]]; then
    flag_args="${flag_args} --ateng.solid.ext.audit-diff.retention-days=${ext_audit_diff_retention_days_val}"
  fi
  if [[ "$TEST_BASE_SERVER_ARGS" != *"ateng.solid.ext.sso-server.enabled="* ]]; then
    flag_args="${flag_args} --ateng.solid.ext.sso-server.enabled=${ext_sso_server_val}"
  fi
  if [[ "$ext_sso_server_val" == "true" ]]; then
    if [[ "$TEST_BASE_SERVER_ARGS" != *"ateng.solid.ext.sso-server.issuer="* ]]; then
      flag_args="${flag_args} --ateng.solid.ext.sso-server.issuer=${ext_sso_server_issuer_val}"
    fi
    if [[ "$TEST_BASE_SERVER_ARGS" != *"ateng.solid.ext.sso-server.admin-frontend-origin="* ]]; then
      flag_args="${flag_args} --ateng.solid.ext.sso-server.admin-frontend-origin=${ext_sso_server_admin_origin_val}"
    fi
    if [[ "$TEST_BASE_SERVER_ARGS" != *"ateng.solid.ext.sso-server.allow-insecure-http-redirect="* ]]; then
      flag_args="${flag_args} --ateng.solid.ext.sso-server.allow-insecure-http-redirect=${ext_sso_server_allow_insecure_http_val}"
    fi
    if [[ "$TEST_BASE_SERVER_ARGS" != *"ateng.solid.ext.sso-server.allowed-custom-schemes="* ]]; then
      flag_args="${flag_args} --ateng.solid.ext.sso-server.allowed-custom-schemes=${ext_sso_allowed_custom_schemes_val}"
    fi
  fi
  if [[ "$TEST_BASE_SERVER_ARGS" != *"ateng.solid.ext.workflow.enabled="* ]]; then
    flag_args="${flag_args} --ateng.solid.ext.workflow.enabled=${ext_workflow_val}"
  fi
  if [[ "$ext_workflow_val" == "true" ]]; then
    if [[ "$TEST_BASE_SERVER_ARGS" != *"ateng.solid.ext.workflow.attachment.upload-mode="* ]]; then
      flag_args="${flag_args} --ateng.solid.ext.workflow.attachment.upload-mode=${ext_workflow_upload_mode_val}"
    fi
    if [[ "$TEST_BASE_SERVER_ARGS" != *"ateng.solid.ext.workflow.notify.notice-enabled="* ]]; then
      flag_args="${flag_args} --ateng.solid.ext.workflow.notify.notice-enabled=${ext_workflow_notice_enabled_val}"
    fi
  fi
  if [[ "$TEST_BASE_SERVER_ARGS" != *"ateng.solid.ext.pay.enabled="* ]]; then
    flag_args="${flag_args} --ateng.solid.ext.pay.enabled=${ext_pay_val}"
  fi
  if [[ "$ext_pay_val" == "true" ]]; then
    if [[ "$TEST_BASE_SERVER_ARGS" != *"ateng.solid.ext.pay.allow-mock-in-prod="* ]]; then
      flag_args="${flag_args} --ateng.solid.ext.pay.allow-mock-in-prod=${ext_pay_allow_mock_in_prod_val}"
    fi
    if [[ "$TEST_BASE_SERVER_ARGS" != *"ateng.solid.ext.pay.public-notify-base-url="* ]]; then
      flag_args="${flag_args} --ateng.solid.ext.pay.public-notify-base-url=${ext_pay_public_notify_base_url_val}"
    fi
  fi
  if [[ "$TEST_BASE_SERVER_ARGS" != *"ateng.solid.ext.document.enabled="* ]]; then
    flag_args="${flag_args} --ateng.solid.ext.document.enabled=${ext_document_val}"
  fi
  if [[ "$ext_document_val" == "true" ]]; then
    if [[ "$TEST_BASE_SERVER_ARGS" != *"ateng.solid.ext.document.upload-mode="* ]]; then
      flag_args="${flag_args} --ateng.solid.ext.document.upload-mode=${ext_document_upload_mode_val}"
    fi
    if [[ "$TEST_BASE_SERVER_ARGS" != *"ateng.solid.ext.document.gotenberg.enabled="* ]]; then
      flag_args="${flag_args} --ateng.solid.ext.document.gotenberg.enabled=${ext_document_gotenberg_enabled_val}"
    fi
    if [[ "$ext_document_gotenberg_enabled_val" == "true" && -n "$ext_document_gotenberg_url_val" && "$TEST_BASE_SERVER_ARGS" != *"ateng.solid.ext.document.gotenberg.base-url="* ]]; then
      flag_args="${flag_args} --ateng.solid.ext.document.gotenberg.base-url=${ext_document_gotenberg_url_val}"
    fi
  fi
  if [[ "$TEST_BASE_SERVER_ARGS" != *"ateng.solid.ext.i18n.enabled="* ]]; then
    flag_args="${flag_args} --ateng.solid.ext.i18n.enabled=${ext_i18n_val}"
  fi
  if [[ "$ext_i18n_val" == "true" && "$TEST_BASE_SERVER_ARGS" != *"ateng.solid.ext.i18n.default-locale="* ]]; then
    flag_args="${flag_args} --ateng.solid.ext.i18n.default-locale=${ext_i18n_default_locale_val}"
  fi
  if [[ "$TEST_BASE_SERVER_ARGS" != *"ateng.solid.ext.ai.enabled="* ]]; then
    flag_args="${flag_args} --ateng.solid.ext.ai.enabled=${ext_ai_val}"
  fi
  if [[ "$ext_ai_val" == "true" ]]; then
    if [[ "$TEST_BASE_SERVER_ARGS" != *"ateng.solid.ext.ai.vector-store.mode="* ]]; then
      flag_args="${flag_args} --ateng.solid.ext.ai.vector-store.mode=${ext_ai_vector_mode_val}"
    fi
    if [[ "$TEST_BASE_SERVER_ARGS" != *"ateng.solid.ext.ai.upload.mode="* ]]; then
      flag_args="${flag_args} --ateng.solid.ext.ai.upload.mode=${ext_ai_upload_mode_val}"
    fi
    if [[ -n "$ext_ai_allowed_internal_hosts_val" && "$TEST_BASE_SERVER_ARGS" != *"ateng.solid.ext.ai.allowed-internal-hosts="* ]]; then
      flag_args="${flag_args} --ateng.solid.ext.ai.allowed-internal-hosts=${ext_ai_allowed_internal_hosts_val}"
    fi
  fi
  if [[ "$TEST_BASE_SERVER_ARGS" != *"ateng.solid.ext.member.enabled="* ]]; then
    flag_args="${flag_args} --ateng.solid.ext.member.enabled=${ext_member_val}"
  fi
  if [[ "$ext_member_val" == "true" ]]; then
    if [[ "$TEST_BASE_SERVER_ARGS" != *"ateng.solid.ext.member.mock-login-enabled="* ]]; then
      flag_args="${flag_args} --ateng.solid.ext.member.mock-login-enabled=${ext_member_mock_login_val}"
    fi
    if [[ "$TEST_BASE_SERVER_ARGS" != *"ateng.solid.ext.member.allow-mock-in-prod="* ]]; then
      flag_args="${flag_args} --ateng.solid.ext.member.allow-mock-in-prod=${ext_member_allow_mock_in_prod_val}"
    fi
    if [[ "$TEST_BASE_SERVER_ARGS" != *"ateng.solid.ext.member.allow-public-tenant-list="* ]]; then
      flag_args="${flag_args} --ateng.solid.ext.member.allow-public-tenant-list=${ext_member_allow_public_tenant_list_val}"
    fi
    if [[ "$TEST_BASE_SERVER_ARGS" != *"ateng.solid.ext.member.sms.enabled="* ]]; then
      flag_args="${flag_args} --ateng.solid.ext.member.sms.enabled=${ext_member_sms_enabled_val}"
    fi
    if [[ "$TEST_BASE_SERVER_ARGS" != *"ateng.solid.ext.member.sms.dev-log-only="* ]]; then
      flag_args="${flag_args} --ateng.solid.ext.member.sms.dev-log-only=${ext_member_sms_dev_log_only_val}"
    fi
    if [[ -n "$ext_member_wechat_api_base_url_val" && "$TEST_BASE_SERVER_ARGS" != *"ateng.boot.wechat.mp.api-base-url="* ]]; then
      flag_args="${flag_args} --ateng.boot.wechat.mp.api-base-url=${ext_member_wechat_api_base_url_val}"
    fi
    if [[ -n "$ext_member_native_social_base_url_val" ]]; then
      if [[ "$TEST_BASE_SERVER_ARGS" != *"ateng.solid.ext.member.wechat-open-base-url="* ]]; then
        flag_args="${flag_args} --ateng.solid.ext.member.wechat-open-base-url=${ext_member_native_social_base_url_val}"
      fi
      if [[ "$TEST_BASE_SERVER_ARGS" != *"ateng.solid.ext.member.apple.issuer-uri="* ]]; then
        flag_args="${flag_args} --ateng.solid.ext.member.apple.issuer-uri=${ext_member_native_social_base_url_val}"
      fi
      if [[ "$TEST_BASE_SERVER_ARGS" != *"ateng.solid.ext.member.apple.jwks-uri="* ]]; then
        flag_args="${flag_args} --ateng.solid.ext.member.apple.jwks-uri=${ext_member_native_social_base_url_val}/auth/keys"
      fi
      if [[ "$TEST_BASE_SERVER_ARGS" != *"ateng.solid.ext.member.apple.token-uri="* ]]; then
        flag_args="${flag_args} --ateng.solid.ext.member.apple.token-uri=${ext_member_native_social_base_url_val}/auth/token"
      fi
      if [[ "$TEST_BASE_SERVER_ARGS" != *"ateng.solid.ext.member.apple.revocation-uri="* ]]; then
        flag_args="${flag_args} --ateng.solid.ext.member.apple.revocation-uri=${ext_member_native_social_base_url_val}/auth/revoke"
      fi
      if [[ "$TEST_BASE_SERVER_ARGS" != *"ateng.solid.ext.member.apple.allow-insecure-http="* ]]; then
        flag_args="${flag_args} --ateng.solid.ext.member.apple.allow-insecure-http=true"
      fi
    fi
    if [[ -n "$ext_member_account_delete_reauth_window_val" && "$TEST_BASE_SERVER_ARGS" != *"ateng.solid.ext.member.account-delete-reauth-window="* ]]; then
      flag_args="${flag_args} --ateng.solid.ext.member.account-delete-reauth-window=${ext_member_account_delete_reauth_window_val}"
    fi
  fi
  if [[ "$TEST_BASE_SERVER_ARGS" != *"ateng.solid.ext.mall.enabled="* ]]; then
    flag_args="${flag_args} --ateng.solid.ext.mall.enabled=${ext_mall_val}"
  fi
  if [[ "$ext_mall_val" == "true" ]]; then
    if [[ "$TEST_BASE_SERVER_ARGS" != *"ateng.solid.ext.mall.mock-pay-enabled="* ]]; then
      flag_args="${flag_args} --ateng.solid.ext.mall.mock-pay-enabled=${ext_mall_mock_pay_val}"
    fi
    if [[ "$TEST_BASE_SERVER_ARGS" != *"ateng.solid.ext.mall.allow-mock-in-prod="* ]]; then
      flag_args="${flag_args} --ateng.solid.ext.mall.allow-mock-in-prod=${ext_mall_allow_mock_in_prod_val}"
    fi
    if [[ "$TEST_BASE_SERVER_ARGS" != *"ateng.solid.ext.mall.order-expire-seconds-override="* ]]; then
      flag_args="${flag_args} --ateng.solid.ext.mall.order-expire-seconds-override=${ext_mall_order_expire_seconds_override_val}"
    fi
    if [[ "$TEST_BASE_SERVER_ARGS" != *"ateng.solid.ext.mall.scheduler.fixed-delay-ms="* ]]; then
      flag_args="${flag_args} --ateng.solid.ext.mall.scheduler.fixed-delay-ms=${ext_mall_scheduler_fixed_delay_ms_val}"
    fi
  fi
  if [[ "$TEST_BASE_SERVER_ARGS" != *"ateng.solid.ext.desktop.enabled="* ]]; then
    flag_args="${flag_args} --ateng.solid.ext.desktop.enabled=${ext_desktop_val}"
  fi
  if [[ "$TEST_BASE_SERVER_ARGS" != *"ateng.solid.ext.workspace.enabled="* ]]; then
    flag_args="${flag_args} --ateng.solid.ext.workspace.enabled=${ext_workspace_val}"
  fi
  if [[ "$TEST_BASE_SERVER_ARGS" != *"ateng.solid.ext.portal.enabled="* ]]; then
    flag_args="${flag_args} --ateng.solid.ext.portal.enabled=${ext_portal_val}"
  fi
  if [[ "$TEST_BASE_SERVER_ARGS" != *"ateng.solid.ext.job.enabled="* ]]; then
    flag_args="${flag_args} --ateng.solid.ext.job.enabled=${ext_job_val}"
  fi
  if [[ "$ext_job_val" == "true" ]]; then
    if [[ -n "$ext_job_server_urls_val" && "$TEST_BASE_SERVER_ARGS" != *"ateng.solid.ext.job.mode="* ]]; then
      flag_args="${flag_args} --ateng.solid.ext.job.mode=remote"
    fi
    if [[ -n "$ext_job_server_urls_val" && "$TEST_BASE_SERVER_ARGS" != *"ateng.solid.ext.job.server-urls="* ]]; then
      flag_args="${flag_args} --ateng.solid.ext.job.server-urls=${ext_job_server_urls_val}"
    fi
    if [[ "$TEST_BASE_SERVER_ARGS" != *"ateng.solid.ext.job.worker-enabled="* ]]; then
      flag_args="${flag_args} --ateng.solid.ext.job.worker-enabled=${ext_job_worker_enabled_val}"
    fi
    if [[ -n "$ext_job_worker_hmac_secret_val" && "$TEST_BASE_SERVER_ARGS" != *"ateng.solid.ext.job.worker-hmac-secret="* ]]; then
      flag_args="${flag_args} --ateng.solid.ext.job.worker-hmac-secret=${ext_job_worker_hmac_secret_val}"
    fi
    if [[ -n "$ext_job_proxy_secret_val" && "$TEST_BASE_SERVER_ARGS" != *"ateng.solid.ext.job.console.proxy-shared-secret="* ]]; then
      flag_args="${flag_args} --ateng.solid.ext.job.console.proxy-shared-secret=${ext_job_proxy_secret_val}"
    fi
  fi
  if [[ "$ext_portal_val" == "true" ]]; then
    if [[ "$TEST_BASE_SERVER_ARGS" != *"ateng.solid.ext.portal.allow-site-code-fallback="* ]]; then
      flag_args="${flag_args} --ateng.solid.ext.portal.allow-site-code-fallback=${ext_portal_site_code_fallback_val}"
    fi
    if [[ "$TEST_BASE_SERVER_ARGS" != *"ateng.solid.ext.portal.allow-local-test-domains="* ]]; then
      flag_args="${flag_args} --ateng.solid.ext.portal.allow-local-test-domains=${ext_portal_local_test_domains_val}"
    fi
    if [[ "$TEST_BASE_SERVER_ARGS" != *"ateng.solid.ext.portal.schedule-publish-interval="* ]]; then
      flag_args="${flag_args} --ateng.solid.ext.portal.schedule-publish-interval=${ext_portal_schedule_interval_val}"
    fi
    if [[ "$TEST_BASE_SERVER_ARGS" != *"ateng.solid.ext.portal.counter-flush-interval="* ]]; then
      flag_args="${flag_args} --ateng.solid.ext.portal.counter-flush-interval=${ext_portal_counter_flush_interval_val}"
    fi
    # Cloud 模式下网关经 Nacos 注册的局域网 IP 回源 cloud-system，显式授信内网代理网段以便提取 X-Portal-Host（不削弱 prod 零信任默认）
    if [[ "$target_mode" == "cloud" && "$TEST_BASE_SERVER_ARGS" != *"ateng.boot.web.trusted-proxies="* ]]; then
      flag_args="${flag_args} --ateng.boot.web.trusted-proxies=${SOLID_TRUSTED_PROXIES:-127.0.0.1,::1,10.0.0.0/8,172.16.0.0/12,192.168.0.0/16}"
    fi
  fi
  if [[ "$target_mode" == "cloud" ]]; then
    if [[ "$TEST_BASE_SERVER_ARGS" != *"ateng.cloud.gateway.cors.allowed-custom-schemes="* ]]; then
      flag_args="${flag_args} --ateng.cloud.gateway.cors.allowed-custom-schemes=${cors_allowed_custom_schemes_val}"
    fi
  else
    if [[ "$TEST_BASE_SERVER_ARGS" != *"ateng.boot.web.cors.allowed-custom-schemes="* ]]; then
      flag_args="${flag_args} --ateng.boot.web.cors.allowed-custom-schemes=${cors_allowed_custom_schemes_val}"
    fi
  fi
  local sms_enabled_env="${SOLID_SMS_ENABLED:-false}"
  local sms_default_channel_env="${SOLID_SMS_DEFAULT_CHANNEL:-}"
  local otp_sms_channel_env="${SOLID_EXT_AUTH_OTP_SMS_CHANNEL:-}"
  if [[ "$ext_message_val" == "true" ]]; then
    sms_enabled_env="${SOLID_SMS_ENABLED:-true}"
    if [[ "$TEST_BASE_SERVER_ARGS" != *"ateng.solid.ext.message.allow-platform-fallback="* ]]; then
      flag_args="${flag_args} --ateng.solid.ext.message.allow-platform-fallback=true"
    fi
    if [[ "$TEST_BASE_SERVER_ARGS" != *"ateng.solid.ext.message.allow-private-webhook-in-non-prod="* ]]; then
      flag_args="${flag_args} --ateng.solid.ext.message.allow-private-webhook-in-non-prod=true"
    fi
    if [[ "$TEST_BASE_SERVER_ARGS" != *"ateng.boot.sms.enabled="* ]]; then
      flag_args="${flag_args} --ateng.boot.sms.enabled=${sms_enabled_env}"
    fi
    if [[ "$TEST_BASE_SERVER_ARGS" != *"ateng.boot.mail.enabled="* ]]; then
      flag_args="${flag_args} --ateng.boot.mail.enabled=true"
    fi
    if [[ "$TEST_BASE_SERVER_ARGS" != *"ateng.boot.mail.allow-empty-accounts="* ]]; then
      flag_args="${flag_args} --ateng.boot.mail.allow-empty-accounts=true"
    fi
    if [[ "$TEST_BASE_SERVER_ARGS" != *"ateng.boot.notification.enabled="* ]]; then
      flag_args="${flag_args} --ateng.boot.notification.enabled=true"
    fi
    if [[ "$TEST_BASE_SERVER_ARGS" != *"ateng.boot.sms.sandbox.enabled="* ]]; then
      flag_args="${flag_args} --ateng.boot.sms.sandbox.enabled=true"
    fi
    if [[ "$TEST_BASE_SERVER_ARGS" != *"ateng.boot.sms.sandbox.log-only="* ]]; then
      flag_args="${flag_args} --ateng.boot.sms.sandbox.log-only=true"
    fi
    if [[ "$TEST_BASE_SERVER_ARGS" != *"ateng.boot.mail.sandbox.enabled="* ]]; then
      flag_args="${flag_args} --ateng.boot.mail.sandbox.enabled=true"
    fi
    if [[ "$TEST_BASE_SERVER_ARGS" != *"ateng.boot.mail.sandbox.log-only="* ]]; then
      flag_args="${flag_args} --ateng.boot.mail.sandbox.log-only=true"
    fi
  fi
  if [[ "$ext_open_platform_val" == "true" ]]; then
    if [[ "$TEST_BASE_SERVER_ARGS" != *"ateng.boot.webhook.security.http-allowed-hosts"* ]]; then
      flag_args="${flag_args} --ateng.boot.webhook.security.http-allowed-hosts=127.0.0.1"
    fi
    if [[ "$TEST_BASE_SERVER_ARGS" != *"ateng.boot.webhook.security.private-address-allowed-hosts"* ]]; then
      flag_args="${flag_args} --ateng.boot.webhook.security.private-address-allowed-hosts=127.0.0.1"
    fi
  fi
  local social_boot_enabled_env="${SOLID_SOCIAL_ENABLED:-false}"
  if [[ "$ext_auth_social_val" == "true" ]]; then
    social_boot_enabled_env="${SOLID_SOCIAL_ENABLED:-true}"
    if [[ "$TEST_BASE_SERVER_ARGS" != *"ateng.boot.social.enabled="* ]]; then
      flag_args="${flag_args} --ateng.boot.social.enabled=${social_boot_enabled_env}"
    fi
    if [[ "$TEST_BASE_SERVER_ARGS" != *"ateng.boot.social.oidc.allow-insecure-http="* ]]; then
      flag_args="${flag_args} --ateng.boot.social.oidc.allow-insecure-http=true"
    fi
    if [[ "$TEST_BASE_SERVER_ARGS" != *"ateng.solid.ext.auth-social.allowed-redirect-origins"* ]]; then
      local admin_origin="${E2E_ADMIN_WEB_URL:-http://localhost:28000}"
      local vben_origin="${E2E_VBEN_WEB_URL:-http://localhost:28001}"
      flag_args="${flag_args} --ateng.solid.ext.auth-social.allowed-redirect-origins=${admin_origin%/},${vben_origin%/}"
    fi
    if [[ -n "$TEST_SOCIAL_MOCK_IDP_URL" ]] && [[ "$TEST_BASE_SERVER_ARGS" != *"ateng.solid.ext.auth-social.providers."* ]]; then
      local pkey="$TEST_SOCIAL_PROVIDER_KEY"
      flag_args="${flag_args} --ateng.solid.ext.auth-social.providers.${pkey}.enabled=true"
      flag_args="${flag_args} --ateng.solid.ext.auth-social.providers.${pkey}.provider=OIDC"
      flag_args="${flag_args} --ateng.solid.ext.auth-social.providers.${pkey}.display-name=OIDC-E2E"
      flag_args="${flag_args} --ateng.solid.ext.auth-social.providers.${pkey}.icon=oidc"
      flag_args="${flag_args} --ateng.solid.ext.auth-social.providers.${pkey}.sort=10"
      flag_args="${flag_args} --ateng.solid.ext.auth-social.providers.${pkey}.client-id=${TEST_SOCIAL_CLIENT_ID}"
      flag_args="${flag_args} --ateng.solid.ext.auth-social.providers.${pkey}.client-secret=${TEST_SOCIAL_CLIENT_SECRET}"
      flag_args="${flag_args} --ateng.solid.ext.auth-social.providers.${pkey}.pkce=true"
      flag_args="${flag_args} --ateng.solid.ext.auth-social.providers.${pkey}.oidc.issuer-uri=${TEST_SOCIAL_MOCK_IDP_URL}"
      flag_args="${flag_args} --ateng.solid.ext.auth-social.providers.${pkey}.oidc.allow-insecure-http=true"
    fi
  fi
  if [[ "$ext_auth_otp_val" == "true" ]]; then
    sms_enabled_env="${SOLID_SMS_ENABLED:-true}"
    sms_default_channel_env="${SOLID_SMS_DEFAULT_CHANNEL:-mock}"
    otp_sms_channel_env="${SOLID_EXT_AUTH_OTP_SMS_CHANNEL:-mock}"
    if [[ "$TEST_BASE_SERVER_ARGS" != *"ateng.boot.sms.enabled="* && "$flag_args" != *"ateng.boot.sms.enabled="* ]]; then
      flag_args="${flag_args} --ateng.boot.sms.enabled=${sms_enabled_env}"
    fi
    if [[ "$TEST_BASE_SERVER_ARGS" != *"ateng.boot.sms.default-channel="* ]]; then
      flag_args="${flag_args} --ateng.boot.sms.default-channel=${sms_default_channel_env}"
    fi
    if [[ "$TEST_BASE_SERVER_ARGS" != *"ateng.solid.ext.auth-otp.sms.channel="* ]]; then
      flag_args="${flag_args} --ateng.solid.ext.auth-otp.sms.channel=${otp_sms_channel_env}"
    fi
    if [[ "$TEST_BASE_SERVER_ARGS" != *"ateng.solid.ext.auth-otp.email.dev-log-only="* ]]; then
      flag_args="${flag_args} --ateng.solid.ext.auth-otp.email.dev-log-only=true"
    fi
    if [[ "$TEST_BASE_SERVER_ARGS" != *"ateng.solid.ext.auth-otp.hide-account-not-found="* ]]; then
      flag_args="${flag_args} --ateng.solid.ext.auth-otp.hide-account-not-found=true"
    fi
    if [[ "$TEST_BASE_SERVER_ARGS" != *"ateng.solid.ext.auth-otp.rate-limit.ip-per-hour="* ]]; then
      flag_args="${flag_args} --ateng.solid.ext.auth-otp.rate-limit.ip-per-hour=200"
    fi
    if [[ "$TEST_BASE_SERVER_ARGS" != *"ateng.solid.ext.auth-otp.rate-limit.ip-per-day="* ]]; then
      flag_args="${flag_args} --ateng.solid.ext.auth-otp.rate-limit.ip-per-day=500"
    fi
    if [[ "$OPT_TEST_SUITE" == "ext-auth-otp" && "$TEST_BASE_SERVER_ARGS" != *"ateng.boot.satoken.login-defense.max-retry-count="* ]]; then
      flag_args="${flag_args} --ateng.boot.satoken.login-defense.max-retry-count=6"
    fi
  fi
  if [[ "$target_mode" == "cloud" && "$TEST_BASE_SERVER_ARGS" != *"ateng.cloud.gateway.response-timeout="* ]]; then
    flag_args="${flag_args} --ateng.cloud.gateway.response-timeout=60s"
  fi
  if [[ -n "$TEST_BASE_SERVER_ARGS" ]]; then
    OPT_SERVER_ARGS="${TEST_BASE_SERVER_ARGS} ${flag_args}"
  else
    OPT_SERVER_ARGS="$flag_args"
  fi
  OPT_SERVER_ARGS_SET=true

  local rc=0
  SOLID_AUTH_CAPTCHA_ENABLED="$captcha_val" \
  SOLID_TENANT_ENABLED="$tenant_val" \
  SOLID_EXT_FILE_ENABLED="$ext_file_val" \
  SOLID_EXT_NOTICE_ENABLED="$ext_notice_val" \
  SOLID_EXT_NOTICE_REALTIME_ENABLED="$ext_notice_rt_val" \
  SOLID_EXT_OPENAPI_ENABLED="$ext_openapi_val" \
  SOLID_EXT_AUTH_OTP_ENABLED="$ext_auth_otp_val" \
  SOLID_EXT_AUTH_OTP_SMS_ENABLED="$ext_auth_otp_sms_val" \
  SOLID_EXT_AUTH_OTP_EMAIL_ENABLED="$ext_auth_otp_email_val" \
  SOLID_EXT_JOB_LOCAL_ENABLED="$ext_job_local_val" \
  SOLID_EXT_JOB_LOCAL_DEMO_HANDLER_ENABLED="$ext_job_local_demo_val" \
  SOLID_EXT_AUTH_SOCIAL_ENABLED="$ext_auth_social_val" \
  SOLID_EXT_AUTH_MFA_ENABLED="$ext_auth_mfa_val" \
  SOLID_EXT_AUTH_MFA_ENFORCE_POLICY="$ext_auth_mfa_policy_val" \
  SOLID_EXT_OPEN_PLATFORM_ENABLED="$ext_open_platform_val" \
  SOLID_EXT_SCREEN_ENABLED="$ext_screen_val" \
  SOLID_EXT_SCREEN_REALTIME_ENABLED="$ext_screen_rt_val" \
  SOLID_EXT_SCREEN_DEMO_METRICS_ENABLED="$ext_screen_demo_val" \
  SOLID_EXT_MESSAGE_ENABLED="$ext_message_val" \
  SOLID_EXT_TASK_CENTER_ENABLED="$ext_task_center_val" \
  SOLID_EXT_TASK_CENTER_UPLOAD_MODE="$ext_task_center_upload_mode_val" \
  SOLID_EXT_AUDIT_DIFF_ENABLED="$ext_audit_diff_val" \
  SOLID_EXT_AUDIT_DIFF_RETENTION_DAYS="$ext_audit_diff_retention_days_val" \
  SOLID_EXT_SSO_SERVER_ENABLED="$ext_sso_server_val" \
  SOLID_EXT_SSO_SERVER_ISSUER="$ext_sso_server_issuer_val" \
  SOLID_EXT_SSO_SERVER_ADMIN_ORIGIN="$ext_sso_server_admin_origin_val" \
  SOLID_EXT_SSO_SERVER_ALLOW_INSECURE_HTTP="$ext_sso_server_allow_insecure_http_val" \
  SOLID_EXT_SSO_SERVER_ALLOWED_CUSTOM_SCHEMES="$ext_sso_allowed_custom_schemes_val" \
  SOLID_CORS_ALLOWED_CUSTOM_SCHEMES="$cors_allowed_custom_schemes_val" \
  SOLID_EXT_WORKFLOW_ENABLED="$ext_workflow_val" \
  SOLID_EXT_WORKFLOW_UPLOAD_MODE="$ext_workflow_upload_mode_val" \
  SOLID_EXT_WORKFLOW_NOTICE_ENABLED="$ext_workflow_notice_enabled_val" \
  SOLID_EXT_PAY_ENABLED="$ext_pay_val" \
  SOLID_EXT_PAY_ALLOW_MOCK_IN_PROD="$ext_pay_allow_mock_in_prod_val" \
  SOLID_EXT_PAY_PUBLIC_NOTIFY_BASE_URL="$ext_pay_public_notify_base_url_val" \
  SOLID_EXT_DOCUMENT_ENABLED="$ext_document_val" \
  SOLID_EXT_DOCUMENT_UPLOAD_MODE="$ext_document_upload_mode_val" \
  SOLID_DOCUMENT_GOTENBERG_ENABLED="$ext_document_gotenberg_enabled_val" \
  SOLID_DOCUMENT_GOTENBERG_URL="$ext_document_gotenberg_url_val" \
  SOLID_EXT_I18N_ENABLED="$ext_i18n_val" \
  SOLID_EXT_I18N_DEFAULT_LOCALE="$ext_i18n_default_locale_val" \
  SOLID_EXT_AI_ENABLED="$ext_ai_val" \
  SOLID_EXT_AI_VECTOR_MODE="$ext_ai_vector_mode_val" \
  SOLID_EXT_AI_UPLOAD_MODE="$ext_ai_upload_mode_val" \
  SOLID_EXT_AI_ALLOWED_INTERNAL_HOSTS="$ext_ai_allowed_internal_hosts_val" \
  SOLID_EXT_MEMBER_ENABLED="$ext_member_val" \
  SOLID_EXT_MEMBER_MOCK_LOGIN_ENABLED="$ext_member_mock_login_val" \
  SOLID_EXT_MEMBER_ALLOW_MOCK_IN_PROD="$ext_member_allow_mock_in_prod_val" \
  SOLID_EXT_MEMBER_ALLOW_PUBLIC_TENANT_LIST="$ext_member_allow_public_tenant_list_val" \
  SOLID_EXT_MEMBER_SMS_ENABLED="$ext_member_sms_enabled_val" \
  SOLID_EXT_MEMBER_SMS_DEV_LOG_ONLY="$ext_member_sms_dev_log_only_val" \
  SOLID_EXT_MALL_ENABLED="$ext_mall_val" \
  SOLID_EXT_MALL_MOCK_PAY_ENABLED="$ext_mall_mock_pay_val" \
  SOLID_EXT_MALL_ALLOW_MOCK_IN_PROD="$ext_mall_allow_mock_in_prod_val" \
  SOLID_EXT_DESKTOP_ENABLED="$ext_desktop_val" \
  SOLID_EXT_WORKSPACE_ENABLED="$ext_workspace_val" \
  SOLID_EXT_PORTAL_ENABLED="$ext_portal_val" \
  SOLID_EXT_PORTAL_ALLOW_SITE_CODE_FALLBACK="$ext_portal_site_code_fallback_val" \
  SOLID_EXT_PORTAL_ALLOW_LOCAL_TEST_DOMAINS="$ext_portal_local_test_domains_val" \
  SOLID_SOCIAL_ENABLED="$social_boot_enabled_env" \
  SOLID_SMS_ENABLED="$sms_enabled_env" \
  SOLID_SMS_DEFAULT_CHANNEL="$sms_default_channel_env" \
  SOLID_EXT_AUTH_OTP_SMS_CHANNEL="$otp_sms_channel_env" \
    invoke_server "$subcmd" || rc=$?

  if [[ "$rc" -eq 0 && "$target_mode" == "cloud" && ( "$subcmd" == "start" || "$subcmd" == "restart" ) ]]; then
    local gw_port gw_url wait_i=0 gw_ready=false
    gw_port="${SOLID_GATEWAY_PORT:-28100}"
    gw_url="http://127.0.0.1:${gw_port}"
    log_info "等待 Cloud 网关路由与 Nacos 服务发现就绪 ($gw_url)..."
    while [[ "$wait_i" -lt 25 ]]; do
      if probe_server_auth_flags "$gw_url" >/dev/null 2>&1; then
        gw_ready=true
        break
      fi
      sleep 1
      wait_i=$((wait_i + 1))
    done
    if [[ "$gw_ready" != "true" ]]; then
      log_warn "Cloud 网关在 25s 内暂未完成 /admin/auth/captcha 链路探通，继续交由测试套件实测"
    fi
  fi

  OPT_MODE="$prev_mode"
  OPT_SERVER_ARGS="$prev_server_args"
  OPT_SERVER_ARGS_SET="$prev_server_args_set"
  return "$rc"
}

TEST_RESTORE_KV_FLAGS=()

build_default_restore_kv_flags() {
  TEST_RESTORE_KV_FLAGS=(
    "ext_file=${SOLID_EXT_FILE_ENABLED:-false}"
    "ext_notice=${SOLID_EXT_NOTICE_ENABLED:-false}"
    "ext_notice_rt=${SOLID_EXT_NOTICE_REALTIME_ENABLED:-false}"
    "ext_openapi=${SOLID_EXT_OPENAPI_ENABLED:-false}"
    "ext_auth_otp=${SOLID_EXT_AUTH_OTP_ENABLED:-false}"
    "ext_auth_otp_sms=${SOLID_EXT_AUTH_OTP_SMS_ENABLED:-false}"
    "ext_auth_otp_email=${SOLID_EXT_AUTH_OTP_EMAIL_ENABLED:-false}"
    "ext_job_local=${SOLID_EXT_JOB_LOCAL_ENABLED:-false}"
    "ext_job_local_demo=${SOLID_EXT_JOB_LOCAL_DEMO_HANDLER_ENABLED:-false}"
    "ext_auth_social=${SOLID_EXT_AUTH_SOCIAL_ENABLED:-false}"
    "ext_auth_mfa=${SOLID_EXT_AUTH_MFA_ENABLED:-false}"
    "ext_auth_mfa_policy=${SOLID_EXT_AUTH_MFA_ENFORCE_POLICY:-OPTIONAL}"
    "ext_open_platform=${SOLID_EXT_OPEN_PLATFORM_ENABLED:-false}"
    "ext_screen=${SOLID_EXT_SCREEN_ENABLED:-false}"
    "ext_screen_rt=${SOLID_EXT_SCREEN_REALTIME_ENABLED:-false}"
    "ext_screen_demo=${SOLID_EXT_SCREEN_DEMO_METRICS_ENABLED:-false}"
    "ext_message=${SOLID_EXT_MESSAGE_ENABLED:-false}"
    "ext_task_center=${SOLID_EXT_TASK_CENTER_ENABLED:-false}"
    "ext_task_center_upload_mode=${SOLID_EXT_TASK_CENTER_UPLOAD_MODE:-AUTO}"
    "ext_audit_diff=${SOLID_EXT_AUDIT_DIFF_ENABLED:-false}"
    "ext_audit_diff_retention_days=${SOLID_EXT_AUDIT_DIFF_RETENTION_DAYS:-180}"
    "ext_sso_server=${SOLID_EXT_SSO_SERVER_ENABLED:-false}"
    "ext_sso_server_issuer=${SOLID_EXT_SSO_SERVER_ISSUER:-http://127.0.0.1:${SOLID_GATEWAY_PORT:-28100}}"
    "ext_sso_server_admin_origin=${SOLID_EXT_SSO_SERVER_ADMIN_ORIGIN:-http://localhost:28000}"
    "ext_sso_server_allow_insecure_http=${SOLID_EXT_SSO_SERVER_ALLOW_INSECURE_HTTP:-false}"
    "ext_sso_allowed_custom_schemes=${SOLID_EXT_SSO_SERVER_ALLOWED_CUSTOM_SCHEMES:-}"
    "cors_allowed_custom_schemes=${SOLID_CORS_ALLOWED_CUSTOM_SCHEMES:-}"
    "ext_workflow=${SOLID_EXT_WORKFLOW_ENABLED:-false}"
    "ext_workflow_upload_mode=${SOLID_EXT_WORKFLOW_UPLOAD_MODE:-AUTO}"
    "ext_workflow_notice_enabled=${SOLID_EXT_WORKFLOW_NOTICE_ENABLED:-true}"
    "ext_pay=${SOLID_EXT_PAY_ENABLED:-false}"
    "ext_pay_allow_mock_in_prod=${SOLID_EXT_PAY_ALLOW_MOCK_IN_PROD:-false}"
    "ext_pay_public_notify_base_url=${SOLID_EXT_PAY_PUBLIC_NOTIFY_BASE_URL:-http://127.0.0.1:${SOLID_GATEWAY_PORT:-28100}}"
    "ext_document=${SOLID_EXT_DOCUMENT_ENABLED:-false}"
    "ext_document_upload_mode=${SOLID_EXT_DOCUMENT_UPLOAD_MODE:-AUTO}"
    "ext_document_gotenberg_enabled=${SOLID_DOCUMENT_GOTENBERG_ENABLED:-false}"
    "ext_document_gotenberg_url=${SOLID_DOCUMENT_GOTENBERG_URL:-}"
    "ext_i18n=${SOLID_EXT_I18N_ENABLED:-false}"
    "ext_i18n_default_locale=${SOLID_EXT_I18N_DEFAULT_LOCALE:-zh-CN}"
    "ext_ai=${SOLID_EXT_AI_ENABLED:-false}"
    "ext_ai_vector_mode=${SOLID_EXT_AI_VECTOR_MODE:-db}"
    "ext_ai_upload_mode=${SOLID_EXT_AI_UPLOAD_MODE:-AUTO}"
    "ext_ai_allowed_internal_hosts=${SOLID_EXT_AI_ALLOWED_INTERNAL_HOSTS:-}"
    "ext_member=${SOLID_EXT_MEMBER_ENABLED:-false}"
    "ext_member_mock_login=${SOLID_EXT_MEMBER_MOCK_LOGIN_ENABLED:-false}"
    "ext_member_allow_mock_in_prod=${SOLID_EXT_MEMBER_ALLOW_MOCK_IN_PROD:-false}"
    "ext_member_allow_public_tenant_list=${SOLID_EXT_MEMBER_ALLOW_PUBLIC_TENANT_LIST:-false}"
    "ext_member_sms_enabled=${SOLID_EXT_MEMBER_SMS_ENABLED:-false}"
    "ext_member_sms_dev_log_only=${SOLID_EXT_MEMBER_SMS_DEV_LOG_ONLY:-false}"
    "ext_member_wechat_api_base_url="
    "ext_member_native_social_base_url="
    "ext_member_account_delete_reauth_window="
    "ext_mall=${SOLID_EXT_MALL_ENABLED:-false}"
    "ext_mall_mock_pay=${SOLID_EXT_MALL_MOCK_PAY_ENABLED:-false}"
    "ext_mall_allow_mock_in_prod=${SOLID_EXT_MALL_ALLOW_MOCK_IN_PROD:-false}"
    "ext_mall_order_expire_seconds_override=0"
    "ext_mall_scheduler_fixed_delay_ms=60000"
    "ext_desktop=${SOLID_EXT_DESKTOP_ENABLED:-false}"
    "ext_workspace=${SOLID_EXT_WORKSPACE_ENABLED:-false}"
    "ext_portal=${SOLID_EXT_PORTAL_ENABLED:-false}"
    "ext_portal_site_code_fallback=${SOLID_EXT_PORTAL_ALLOW_SITE_CODE_FALLBACK:-false}"
    "ext_portal_local_test_domains=${SOLID_EXT_PORTAL_ALLOW_LOCAL_TEST_DOMAINS:-false}"
    "ext_portal_schedule_interval=PT60S"
    "ext_portal_counter_flush_interval=PT60S"
    "ext_job=${SOLID_EXT_JOB_ENABLED:-false}"
    "ext_job_server_urls=${SOLID_EXT_JOB_SERVER_URLS:-}"
    "ext_job_worker_enabled=${SOLID_EXT_JOB_WORKER_ENABLED:-true}"
    "ext_job_worker_hmac_secret=${SOLID_EXT_JOB_WORKER_HMAC_SECRET:-}"
    "ext_job_proxy_secret=${SOLID_EXT_JOB_CONSOLE_PROXY_SECRET:-}"
  )
}

register_test_cleanup_trap() {
  if [[ "$TEST_CLEANUP_REGISTERED" != "true" ]]; then
    TEST_CLEANUP_REGISTERED=true
    trap cleanup_test_server_state EXIT INT TERM
  fi
}

cleanup_test_server_state() {
  local srv_cleanup_mode="$TEST_CLEANUP_MODE"
  local started_srv_mode="$TEST_STARTED_SERVER_MODE"
  local restore_prev_mode="$TEST_RESTORE_PREV_MODE"
  local preauth_token="$TEST_PREAUTH_ADMIN_TOKEN"
  local web_targets=()
  if [[ "${#TEST_STARTED_WEB_TARGETS[@]}" -gt 0 ]]; then
    web_targets=("${TEST_STARTED_WEB_TARGETS[@]}")
  fi

  TEST_CLEANUP_MODE=""
  TEST_STARTED_SERVER_MODE=""
  TEST_RESTORE_PREV_MODE=""
  TEST_PREAUTH_ADMIN_TOKEN=""
  TEST_STARTED_WEB_TARGETS=()
  TEST_ACTIVE_SLICE_SUITE=""
  TEST_CLEANUP_REGISTERED=false
  unset E2E_PREAUTH_ADMIN_TOKEN || true

  if [[ -n "$preauth_token" ]]; then
    run_orchestration_cli "$ROOT_DIR/e2e" revoke-admin-token \
      "--api-base=${E2E_API_BASE_URL:-http://127.0.0.1:28100}" \
      "--token=${preauth_token}" >/dev/null 2>&1 || true
  fi

  local web_variant
  if [[ "${#web_targets[@]}" -gt 0 ]]; then
    for web_variant in "${web_targets[@]}"; do
      log_info "正在停止测试临时拉起的前端服务 ($web_variant)..."
      web_stop "$web_variant" || {
        log_warn "停止临时前端服务 ($web_variant) 失败，请手动检查服务状态"
      }
    done
  fi

  case "$srv_cleanup_mode" in
    stop)
      log_info "正在停止测试临时拉起的后端服务 (${started_srv_mode:-$OPT_MODE})，恢复测试前未运行状态..."
      invoke_server_for_mode_with_flags "${started_srv_mode:-$OPT_MODE}" stop "" "" || {
        log_warn "停止临时后端服务失败，请手动检查服务状态"
      }
      ;;
    restart)
      log_info "正在还原后端开关配置并重启服务 (captcha=$TEST_RESTORE_CAPTCHA, tenant=$TEST_RESTORE_TENANT)..."
      OPT_BUILD=false
      build_default_restore_kv_flags
      invoke_server_for_mode_with_flags "${started_srv_mode:-$OPT_MODE}" restart "$TEST_RESTORE_CAPTCHA" "$TEST_RESTORE_TENANT" "${TEST_RESTORE_KV_FLAGS[@]}" || {
        log_warn "还原重启后端服务失败，请手动检查服务状态"
      }
      ;;
    restore-mode)
      log_info "正在停止临时后端 (${started_srv_mode:-$OPT_MODE}) 并还原初始模式 ($restore_prev_mode | captcha=$TEST_RESTORE_CAPTCHA, tenant=$TEST_RESTORE_TENANT)..."
      OPT_BUILD=false
      invoke_server_for_mode_with_flags "${started_srv_mode:-$OPT_MODE}" stop "" "" || {
        log_warn "停止临时切换模式后端失败，请手动检查服务状态"
      }
      build_default_restore_kv_flags
      invoke_server_for_mode_with_flags "$restore_prev_mode" start "$TEST_RESTORE_CAPTCHA" "$TEST_RESTORE_TENANT" "${TEST_RESTORE_KV_FLAGS[@]}" || {
        log_warn "还原初始后端模式 ($restore_prev_mode) 失败，请手动检查服务状态"
      }
      ;;
  esac
  stop_social_mock_idp
  stop_webhook_mock_receiver
  stop_message_webhook_mock_receiver
  stop_gotenberg_mock_server
  stop_ateng_job_mock_server
  stop_openai_mock_server
  stop_wechat_mp_mock_server
  stop_native_app_social_mock_server
}

run_orchestration_cli() {
  local e2e_dir="$1"
  shift
  local script_path="$e2e_dir/src/core/orchestration.ts"
  if is_windows && command -v cygpath >/dev/null 2>&1; then
    script_path="$(cygpath -m "$script_path")"
  fi
  node "$script_path" "$@"
}

prepare_test_server_flags() {
  local e2e_dir="$1"
  local srv_port="$2"
  local api_base="$3"
  local desired_captcha="$4"
  local desired_tenant="$5"
  local active_suite="${TEST_ACTIVE_SLICE_SUITE:-$OPT_TEST_SUITE}"

  local reachable=false probe_raw="" cur_captcha="" cur_tenant="" running_mode=""
  if [[ "$OPT_TEST_ALLOW_REMOTE" == "true" ]] || is_port_listening "$srv_port"; then
    probe_raw="$(probe_server_auth_flags "$api_base" || true)"
    if [[ "$probe_raw" == *"|"* ]]; then
      IFS='|' read -r cur_captcha cur_tenant <<< "$probe_raw"
      reachable=true
    fi
  fi
  if [[ "$OPT_TEST_ALLOW_REMOTE" != "true" ]]; then
    running_mode="$(detect_running_server_mode || true)"
    if [[ "$reachable" != "true" ]] && is_port_listening "$srv_port" && [[ -z "$running_mode" ]]; then
      log_err "后端端口 $srv_port 已被非脚本纳管进程占用且 /admin/auth/captcha 不可达，无法安全切换"
      exit 1
    fi
  fi

  local plan_args=(
    "plan-transition"
    "--reachable=${reachable}"
    "--allow-remote=${OPT_TEST_ALLOW_REMOTE}"
    "--target-mode=${OPT_MODE}"
  )
  [[ -n "$running_mode" ]] && plan_args+=("--running-mode=${running_mode}")
  [[ -n "$cur_captcha" ]] && plan_args+=("--captcha=${cur_captcha}")
  [[ -n "$cur_tenant" ]] && plan_args+=("--tenant=${cur_tenant}")
  [[ -n "$desired_captcha" ]] && plan_args+=("--desired-captcha=${desired_captcha}")
  [[ -n "$desired_tenant" ]] && plan_args+=("--desired-tenant=${desired_tenant}")

  local plan_raw
  plan_raw="$(run_orchestration_cli "$e2e_dir" "${plan_args[@]}")"
  local action restore_mode stop_prev_mode restore_prev_mode target_captcha target_tenant restore_captcha restore_tenant reason
  IFS='|' read -r action restore_mode stop_prev_mode restore_prev_mode target_captcha target_tenant restore_captcha restore_tenant reason <<< "$plan_raw"

  if [[ "$action" == "reuse" && "$OPT_TEST_ALLOW_REMOTE" != "true" && ( ( ( "$active_suite" == "ext-auth-social" || "$active_suite" == "ext-auth-mfa" ) && "$TEST_MOCK_IDP_STARTED" == "true" ) || "$active_suite" == "ext-open-platform" || "$active_suite" == "ext-screen" || "$active_suite" == "ext-message" || "$active_suite" == "ext-task-center" || "$active_suite" == "ext-audit-diff" || "$active_suite" == "ext-sso-server" || "$active_suite" == "ext-workflow" || "$active_suite" == "ext-pay" || "$active_suite" == "ext-document" || "$active_suite" == "ext-i18n" || "$active_suite" == "ext-ai" || "$active_suite" == "ext-member" || "$active_suite" == "ext-mall" || "$active_suite" == "app-member" || "$active_suite" == "app-mall" || "$active_suite" == "ext-desktop" || "$active_suite" == "ext-workspace" || "$active_suite" == "desktop-core" || "$active_suite" == "desktop-collab" || "$active_suite" == "ext-portal" || "$active_suite" == "portal-core" || "$active_suite" == "portal-collab" || "$active_suite" == "ext-job" ) ]]; then
    action="restart"
    restore_mode="restart"
    target_captcha="${desired_captcha:-${cur_captcha:-false}}"
    target_tenant="${desired_tenant:-${cur_tenant:-true}}"
    restore_captcha="${cur_captcha:-true}"
    restore_tenant="${cur_tenant:-false}"
  fi

  case "$action" in
    error)
      log_err "${reason:-后端测试环境前置校验失败}"
      exit 1
      ;;
    reuse)
      TEST_DETECTED_CAPTCHA="${cur_captcha:-}"
      TEST_DETECTED_TENANT="${cur_tenant:-false}"
      if [[ -n "$desired_captcha" || -n "$desired_tenant" || -n "$cur_captcha" ]]; then
        log_ok "后端端口 $srv_port 当前状态已满足预期 (mode=$OPT_MODE, captcha=${cur_captcha:-默认}, tenant=${cur_tenant:-默认})，直接复用现存服务"
      fi
      return 0
      ;;
    start)
      if [[ -z "$TEST_CLEANUP_MODE" ]]; then
        TEST_CLEANUP_MODE="$restore_mode"
        TEST_STARTED_SERVER_MODE="$OPT_MODE"
        TEST_RESTORE_PREV_MODE="$restore_prev_mode"
        TEST_RESTORE_CAPTCHA="${restore_captcha:-${SOLID_AUTH_CAPTCHA_ENABLED:-true}}"
        TEST_RESTORE_TENANT="${restore_tenant:-${SOLID_TENANT_ENABLED:-false}}"
        register_test_cleanup_trap
      fi
      if [[ -n "$stop_prev_mode" ]]; then
        log_info "检测到运行中后端模式为 $stop_prev_mode，与目标模式 $OPT_MODE 互斥，先停止旧模式并切换启动 (captcha=$target_captcha, tenant=$target_tenant)..."
        invoke_server_for_mode_with_flags "$stop_prev_mode" stop "" ""
      else
        log_info "后端端口 $srv_port 未运行，按需临时启动 $OPT_MODE (captcha=$target_captcha, tenant=$target_tenant)..."
      fi
      invoke_server_for_mode_with_flags "$OPT_MODE" start "$target_captcha" "$target_tenant"
      TEST_DETECTED_CAPTCHA="${target_captcha:-true}"
      TEST_DETECTED_TENANT="${target_tenant:-false}"
      ;;
    restart)
      if [[ -z "$TEST_CLEANUP_MODE" ]]; then
        TEST_CLEANUP_MODE="$restore_mode"
        TEST_STARTED_SERVER_MODE="$OPT_MODE"
        TEST_RESTORE_CAPTCHA="${restore_captcha:-${SOLID_AUTH_CAPTCHA_ENABLED:-true}}"
        TEST_RESTORE_TENANT="${restore_tenant:-${SOLID_TENANT_ENABLED:-false}}"
        register_test_cleanup_trap
      fi
      local suite_kv_flags=()
      if [[ "$active_suite" == "ext-file" ]]; then
        suite_kv_flags+=("ext_file=${SOLID_EXT_FILE_ENABLED:-true}")
      elif [[ "$active_suite" == "ext-notice" ]]; then
        suite_kv_flags+=(
          "ext_notice=${SOLID_EXT_NOTICE_ENABLED:-true}"
          "ext_notice_rt=${SOLID_EXT_NOTICE_REALTIME_ENABLED:-true}"
        )
      elif [[ "$active_suite" == "ext-openapi" ]]; then
        suite_kv_flags+=("ext_openapi=${SOLID_EXT_OPENAPI_ENABLED:-true}")
      elif [[ "$active_suite" == "ext-auth-otp" ]]; then
        suite_kv_flags+=(
          "ext_auth_otp=${SOLID_EXT_AUTH_OTP_ENABLED:-true}"
          "ext_auth_otp_sms=${SOLID_EXT_AUTH_OTP_SMS_ENABLED:-true}"
          "ext_auth_otp_email=${SOLID_EXT_AUTH_OTP_EMAIL_ENABLED:-true}"
        )
      elif [[ "$active_suite" == "ext-job-local" ]]; then
        suite_kv_flags+=(
          "ext_job_local=${SOLID_EXT_JOB_LOCAL_ENABLED:-true}"
          "ext_job_local_demo=${SOLID_EXT_JOB_LOCAL_DEMO_HANDLER_ENABLED:-true}"
        )
      elif [[ "$active_suite" == "ext-auth-social" ]]; then
        suite_kv_flags+=(
          "ext_auth_social=${SOLID_EXT_AUTH_SOCIAL_ENABLED:-true}"
          "ext_auth_otp=${SOLID_EXT_AUTH_OTP_ENABLED:-true}"
          "ext_auth_otp_sms=${SOLID_EXT_AUTH_OTP_SMS_ENABLED:-true}"
          "ext_auth_otp_email=${SOLID_EXT_AUTH_OTP_EMAIL_ENABLED:-true}"
        )
      elif [[ "$active_suite" == "ext-auth-mfa" ]]; then
        suite_kv_flags+=(
          "ext_auth_mfa=${SOLID_EXT_AUTH_MFA_ENABLED:-true}"
          "ext_auth_mfa_policy=${SOLID_EXT_AUTH_MFA_ENFORCE_POLICY:-OPTIONAL}"
          "ext_auth_social=${SOLID_EXT_AUTH_SOCIAL_ENABLED:-true}"
          "ext_auth_otp=${SOLID_EXT_AUTH_OTP_ENABLED:-true}"
          "ext_auth_otp_sms=${SOLID_EXT_AUTH_OTP_SMS_ENABLED:-true}"
          "ext_auth_otp_email=${SOLID_EXT_AUTH_OTP_EMAIL_ENABLED:-true}"
        )
      elif [[ "$active_suite" == "ext-open-platform" ]]; then
        suite_kv_flags+=("ext_open_platform=${SOLID_EXT_OPEN_PLATFORM_ENABLED:-true}")
      elif [[ "$active_suite" == "ext-screen" ]]; then
        suite_kv_flags+=(
          "ext_screen=${SOLID_EXT_SCREEN_ENABLED:-true}"
          "ext_screen_rt=${SOLID_EXT_SCREEN_REALTIME_ENABLED:-true}"
          "ext_screen_demo=${SOLID_EXT_SCREEN_DEMO_METRICS_ENABLED:-true}"
        )
      elif [[ "$active_suite" == "ext-message" ]]; then
        suite_kv_flags+=("ext_message=${SOLID_EXT_MESSAGE_ENABLED:-true}")
      elif [[ "$active_suite" == "ext-task-center" ]]; then
        suite_kv_flags+=(
          "ext_task_center=${SOLID_EXT_TASK_CENTER_ENABLED:-true}"
          "ext_task_center_upload_mode=${SOLID_EXT_TASK_CENTER_UPLOAD_MODE:-AUTO}"
        )
      elif [[ "$active_suite" == "ext-audit-diff" ]]; then
        suite_kv_flags+=(
          "ext_audit_diff=${SOLID_EXT_AUDIT_DIFF_ENABLED:-true}"
          "ext_audit_diff_retention_days=${SOLID_EXT_AUDIT_DIFF_RETENTION_DAYS:-180}"
        )
      elif [[ "$active_suite" == "ext-sso-server" ]]; then
        suite_kv_flags+=(
          "ext_sso_server=${SOLID_EXT_SSO_SERVER_ENABLED:-true}"
          "ext_sso_server_issuer=${SOLID_EXT_SSO_SERVER_ISSUER:-http://127.0.0.1:${SOLID_GATEWAY_PORT:-28100}}"
          "ext_sso_server_admin_origin=${SOLID_EXT_SSO_SERVER_ADMIN_ORIGIN:-${E2E_ADMIN_WEB_URL:-http://localhost:28000}}"
          "ext_sso_server_allow_insecure_http=${SOLID_EXT_SSO_SERVER_ALLOW_INSECURE_HTTP:-true}"
          "ext_auth_mfa=${SOLID_EXT_AUTH_MFA_ENABLED:-true}"
          "ext_auth_mfa_policy=${SOLID_EXT_AUTH_MFA_ENFORCE_POLICY:-OPTIONAL}"
        )
      elif [[ "$active_suite" == "ext-workflow" ]]; then
        suite_kv_flags+=(
          "ext_workflow=${SOLID_EXT_WORKFLOW_ENABLED:-true}"
          "ext_workflow_upload_mode=${SOLID_EXT_WORKFLOW_UPLOAD_MODE:-AUTO}"
          "ext_workflow_notice_enabled=${SOLID_EXT_WORKFLOW_NOTICE_ENABLED:-true}"
          "ext_notice=${SOLID_EXT_NOTICE_ENABLED:-true}"
        )
      elif [[ "$active_suite" == "ext-pay" ]]; then
        suite_kv_flags+=(
          "ext_pay=${SOLID_EXT_PAY_ENABLED:-true}"
          "ext_pay_allow_mock_in_prod=${SOLID_EXT_PAY_ALLOW_MOCK_IN_PROD:-false}"
          "ext_pay_public_notify_base_url=${SOLID_EXT_PAY_PUBLIC_NOTIFY_BASE_URL:-http://127.0.0.1:${SOLID_GATEWAY_PORT:-28100}}"
        )
      elif [[ "$active_suite" == "ext-document" ]]; then
        suite_kv_flags+=(
          "ext_document=${SOLID_EXT_DOCUMENT_ENABLED:-true}"
          "ext_document_upload_mode=${SOLID_EXT_DOCUMENT_UPLOAD_MODE:-AUTO}"
          "ext_document_gotenberg_enabled=${SOLID_DOCUMENT_GOTENBERG_ENABLED:-true}"
          "ext_document_gotenberg_url=${SOLID_DOCUMENT_GOTENBERG_URL:-${TEST_GOTENBERG_MOCK_URL:-}}"
        )
      elif [[ "$active_suite" == "ext-i18n" ]]; then
        suite_kv_flags+=(
          "ext_i18n=${SOLID_EXT_I18N_ENABLED:-true}"
          "ext_i18n_default_locale=${SOLID_EXT_I18N_DEFAULT_LOCALE:-zh-CN}"
        )
      elif [[ "$active_suite" == "ext-ai" ]]; then
        suite_kv_flags+=(
          "ext_ai=${SOLID_EXT_AI_ENABLED:-true}"
          "ext_ai_vector_mode=${SOLID_EXT_AI_VECTOR_MODE:-db}"
          "ext_ai_upload_mode=${SOLID_EXT_AI_UPLOAD_MODE:-AUTO}"
          "ext_ai_allowed_internal_hosts=${SOLID_EXT_AI_ALLOWED_INTERNAL_HOSTS:-127.0.0.1,localhost}"
        )
      elif [[ "$active_suite" == "ext-member" || "$active_suite" == "app-member" ]]; then
        suite_kv_flags+=(
          "ext_member=true"
          "ext_member_mock_login=true"
          "ext_member_allow_mock_in_prod=false"
          "ext_member_allow_public_tenant_list=true"
          "ext_member_sms_enabled=true"
          "ext_member_sms_dev_log_only=true"
          "ext_member_wechat_api_base_url=${TEST_WECHAT_MP_MOCK_URL:-}"
          "ext_member_native_social_base_url=${TEST_NATIVE_APP_SOCIAL_MOCK_URL:-}"
          "ext_member_account_delete_reauth_window=${SOLID_EXT_MEMBER_ACCOUNT_DELETE_REAUTH_WINDOW:-15s}"
          "ext_mall=false"
        )
      elif [[ "$active_suite" == "ext-mall" || "$active_suite" == "app-mall" ]]; then
        suite_kv_flags+=(
          "ext_member=true"
          "ext_member_mock_login=true"
          "ext_member_allow_mock_in_prod=false"
          "ext_member_allow_public_tenant_list=true"
          "ext_member_sms_enabled=true"
          "ext_member_sms_dev_log_only=true"
          "ext_member_wechat_api_base_url=${TEST_WECHAT_MP_MOCK_URL:-}"
          "ext_member_native_social_base_url=${TEST_NATIVE_APP_SOCIAL_MOCK_URL:-}"
          "ext_member_account_delete_reauth_window=${SOLID_EXT_MEMBER_ACCOUNT_DELETE_REAUTH_WINDOW:-60s}"
          "ext_pay=true"
          "ext_pay_allow_mock_in_prod=false"
          "ext_pay_public_notify_base_url=${SOLID_EXT_PAY_PUBLIC_NOTIFY_BASE_URL:-http://127.0.0.1:${SOLID_GATEWAY_PORT:-28100}}"
          "ext_mall=true"
          "ext_mall_mock_pay=true"
          "ext_mall_allow_mock_in_prod=false"
          "ext_mall_order_expire_seconds_override=25"
          "ext_mall_scheduler_fixed_delay_ms=5000"
        )
      elif [[ "$active_suite" == "ext-desktop" ]]; then
        suite_kv_flags+=("ext_desktop=${SOLID_EXT_DESKTOP_ENABLED:-true}")
      elif [[ "$active_suite" == "ext-workspace" ]]; then
        suite_kv_flags+=("ext_workspace=${SOLID_EXT_WORKSPACE_ENABLED:-true}")
      elif [[ "$active_suite" == "desktop-core" ]]; then
        suite_kv_flags+=(
          "ext_desktop=${SOLID_EXT_DESKTOP_ENABLED:-true}"
          "ext_workspace=${SOLID_EXT_WORKSPACE_ENABLED:-true}"
          "ext_auth_mfa=${SOLID_EXT_AUTH_MFA_ENABLED:-true}"
          "ext_auth_mfa_policy=${SOLID_EXT_AUTH_MFA_ENFORCE_POLICY:-OPTIONAL}"
        )
      elif [[ "$active_suite" == "desktop-collab" ]]; then
        suite_kv_flags+=(
          "ext_desktop=false"
          "ext_auth_mfa=false"
          "ext_workspace=${SOLID_EXT_WORKSPACE_ENABLED:-true}"
          "ext_file=${SOLID_EXT_FILE_ENABLED:-true}"
          "ext_document=${SOLID_EXT_DOCUMENT_ENABLED:-true}"
          "ext_document_upload_mode=${SOLID_EXT_DOCUMENT_UPLOAD_MODE:-AUTO}"
          "ext_document_gotenberg_enabled=false"
          "ext_notice=${SOLID_EXT_NOTICE_ENABLED:-true}"
          "ext_notice_rt=${SOLID_EXT_NOTICE_REALTIME_ENABLED:-true}"
          "ext_task_center=${SOLID_EXT_TASK_CENTER_ENABLED:-true}"
          "ext_task_center_upload_mode=${SOLID_EXT_TASK_CENTER_UPLOAD_MODE:-AUTO}"
          "ext_workflow=${SOLID_EXT_WORKFLOW_ENABLED:-true}"
          "ext_workflow_upload_mode=${SOLID_EXT_WORKFLOW_UPLOAD_MODE:-AUTO}"
          "ext_workflow_notice_enabled=${SOLID_EXT_WORKFLOW_NOTICE_ENABLED:-true}"
          "ext_sso_server=${SOLID_EXT_SSO_SERVER_ENABLED:-true}"
          "ext_sso_server_issuer=${SOLID_EXT_SSO_SERVER_ISSUER:-http://127.0.0.1:${SOLID_GATEWAY_PORT:-28100}}"
          "ext_sso_server_admin_origin=${SOLID_EXT_SSO_SERVER_ADMIN_ORIGIN:-${E2E_ADMIN_WEB_URL:-http://localhost:28000}}"
          "ext_sso_server_allow_insecure_http=${SOLID_EXT_SSO_SERVER_ALLOW_INSECURE_HTTP:-true}"
          "ext_sso_allowed_custom_schemes=${SOLID_EXT_SSO_SERVER_ALLOWED_CUSTOM_SCHEMES:-solid-desktop,tauri}"
          "cors_allowed_custom_schemes=${SOLID_CORS_ALLOWED_CUSTOM_SCHEMES:-solid-desktop,tauri}"
        )
      elif [[ "$active_suite" == "ext-portal" || "$active_suite" == "portal-core" ]]; then
        suite_kv_flags+=(
          "ext_portal=${SOLID_EXT_PORTAL_ENABLED:-true}"
          "ext_portal_site_code_fallback=${SOLID_EXT_PORTAL_ALLOW_SITE_CODE_FALLBACK:-true}"
          "ext_portal_local_test_domains=${SOLID_EXT_PORTAL_ALLOW_LOCAL_TEST_DOMAINS:-true}"
          "ext_portal_schedule_interval=PT2S"
          "ext_portal_counter_flush_interval=PT2S"
        )
      elif [[ "$active_suite" == "portal-collab" ]]; then
        suite_kv_flags+=(
          "ext_portal=${SOLID_EXT_PORTAL_ENABLED:-true}"
          "ext_portal_site_code_fallback=${SOLID_EXT_PORTAL_ALLOW_SITE_CODE_FALLBACK:-true}"
          "ext_portal_local_test_domains=${SOLID_EXT_PORTAL_ALLOW_LOCAL_TEST_DOMAINS:-true}"
          "ext_portal_schedule_interval=PT2S"
          "ext_portal_counter_flush_interval=PT2S"
          "ext_notice=${SOLID_EXT_NOTICE_ENABLED:-true}"
          "ext_message=${SOLID_EXT_MESSAGE_ENABLED:-true}"
          "ext_audit_diff=${SOLID_EXT_AUDIT_DIFF_ENABLED:-true}"
          "ext_audit_diff_retention_days=${SOLID_EXT_AUDIT_DIFF_RETENTION_DAYS:-180}"
          "ext_i18n=${SOLID_EXT_I18N_ENABLED:-true}"
          "ext_i18n_default_locale=${SOLID_EXT_I18N_DEFAULT_LOCALE:-zh-CN}"
        )
      elif [[ "$active_suite" == "ext-job" ]]; then
        suite_kv_flags+=(
          "ext_job=${SOLID_EXT_JOB_ENABLED:-true}"
          "ext_job_server_urls=${SOLID_EXT_JOB_SERVER_URLS:-${TEST_ATENG_JOB_MOCK_URL:-}}"
          "ext_job_worker_enabled=${SOLID_EXT_JOB_WORKER_ENABLED:-true}"
          "ext_job_worker_hmac_secret=${SOLID_EXT_JOB_WORKER_HMAC_SECRET:-${TEST_ATENG_JOB_MOCK_HMAC_SECRET:-}}"
          "ext_job_proxy_secret=${SOLID_EXT_JOB_CONSOLE_PROXY_SECRET:-${TEST_ATENG_JOB_MOCK_PROXY_SECRET:-}}"
        )
      fi
      log_info "检测到运行中后端开关为 (captcha=${cur_captcha:-未知}, tenant=${cur_tenant:-未知})，切换并重启至 (captcha=$target_captcha, tenant=$target_tenant)..."
      if [[ "${#suite_kv_flags[@]}" -gt 0 ]]; then
        invoke_server_for_mode_with_flags "$OPT_MODE" restart "$target_captcha" "$target_tenant" "${suite_kv_flags[@]}"
      else
        invoke_server_for_mode_with_flags "$OPT_MODE" restart "$target_captcha" "$target_tenant"
      fi
      TEST_DETECTED_CAPTCHA="${target_captcha:-true}"
      TEST_DETECTED_TENANT="${target_tenant:-false}"
      ;;
  esac
}

run_playwright_slice() {
  local e2e_dir="$1"
  local label="$2"
  local grep_mode="$3"
  local grep_pattern="$4"
  local strict_tenant="$5"

  local trailing_has_grep="false"
  local arg
  for arg in "${TRAILING_ARGS[@]}"; do
    case "$arg" in
      -g|--grep|--grep=*|--grep-invert|--grep-invert=*)
        trailing_has_grep="true"
        break
        ;;
    esac
  done

  local pw_args=()
  if [[ "$grep_mode" == "grep" && -n "$grep_pattern" ]]; then
    pw_args+=("--grep" "$grep_pattern")
  elif [[ "$grep_mode" == "grep-invert" && -n "$grep_pattern" && "$trailing_has_grep" != "true" ]]; then
    pw_args+=("--grep-invert" "$grep_pattern")
  fi
  if [[ "${#TRAILING_ARGS[@]}" -gt 0 ]]; then
    pw_args+=("${TRAILING_ARGS[@]}")
  fi

  export E2E_STRICT_TENANT_MODE="$strict_tenant"
  log_info "开始执行 e2e ($label | mode=$OPT_MODE | target=$E2E_WEB_TARGET | api=$E2E_API_BASE_URL)..."
  pnpm --dir "$e2e_dir" exec playwright test "${pw_args[@]}"
}

ensure_test_web_targets_running() {
  local e2e_web_target="$1"
  local admin_web_port="$2"
  local vben_web_port="$3"
  [[ "$OPT_TEST_ALLOW_REMOTE" == "true" ]] && return 0

  if [[ "$e2e_web_target" == "all" || "$e2e_web_target" == "admin-web" ]]; then
    if ! is_port_listening "$admin_web_port"; then
      register_test_cleanup_trap
      TEST_STARTED_WEB_TARGETS+=("admin-web")
      log_info "admin-web 端口 $admin_web_port 未运行，按需临时启动..."
      web_start "admin-web"
    fi
  fi
  if [[ "$e2e_web_target" == "all" || "$e2e_web_target" == "admin-web-vben" ]]; then
    if ! is_port_listening "$vben_web_port"; then
      register_test_cleanup_trap
      TEST_STARTED_WEB_TARGETS+=("admin-web-vben")
      log_info "admin-web-vben 端口 $vben_web_port 未运行，按需临时启动..."
      web_start "admin-web-vben"
    fi
  fi
}

ensure_test_mp_running() {
  local mp_web_port="$1"
  [[ "$OPT_TEST_ALLOW_REMOTE" == "true" ]] && return 0

  if ! is_port_listening "$mp_web_port"; then
    local prev_preview="$OPT_PREVIEW"
    OPT_PREVIEW=false
    register_test_cleanup_trap
    TEST_STARTED_WEB_TARGETS+=("mp")
    log_info "mp H5 端口 $mp_web_port 未运行，按需以 dev 模式临时启动..."
    web_start "mp"
    OPT_PREVIEW="$prev_preview"
  fi
}

print_portal_test_guidance() {
  log_err "test 子命令不支持直接指定 portal-web，请按需执行门户离线门禁或全栈黑盒验收套件"
  printf "  - 子仓离线四合一门禁 (typecheck + lint + test + build): bash scripts/solid.sh build portal-web --with-tests\n" >&2
  printf "  - 后端与双管理端门户治理验收 (零启动 28004): bash scripts/solid.sh test all --suite ext-portal\n" >&2
  printf "  - 全栈真 SSR/SEO 与四扩展联动验收 (按需托管 28004): bash scripts/solid.sh test all --suite portal\n" >&2
  exit 1
}

ensure_test_portal_web_running() {
  local portal_web_port="$1"
  [[ "$OPT_TEST_ALLOW_REMOTE" == "true" ]] && return 0

  if ! is_port_listening "$portal_web_port"; then
    local run_mode="${E2E_PORTAL_RUN_MODE:-preview}"
    local prev_preview="$OPT_PREVIEW"
    local prev_cache_ttl_set="false"
    local prev_cache_ttl=""
    if [[ "${PORTAL_CACHE_TTL_MS+x}" == "x" ]]; then
      prev_cache_ttl_set="true"
      prev_cache_ttl="$PORTAL_CACHE_TTL_MS"
    fi
    local prev_api_upstream_set="false"
    local prev_api_upstream=""
    if [[ "${API_UPSTREAM+x}" == "x" ]]; then
      prev_api_upstream_set="true"
      prev_api_upstream="$API_UPSTREAM"
    fi

    if [[ "$run_mode" == "dev" ]]; then
      OPT_PREVIEW=false
    elif [[ "$run_mode" == "preview" ]]; then
      OPT_PREVIEW=true
    else
      log_err "不支持的 E2E_PORTAL_RUN_MODE 值: $run_mode（仅支持 preview 或 dev）"
      exit 1
    fi

    export PORTAL_CACHE_TTL_MS="${PORTAL_CACHE_TTL_MS:-0}"
    export API_UPSTREAM="${API_UPSTREAM:-${E2E_API_BASE_URL:-http://127.0.0.1:28100}}"
    register_test_cleanup_trap
    TEST_STARTED_WEB_TARGETS+=("portal-web")
    log_info "portal-web 端口 $portal_web_port 未运行，按需以 ${run_mode} 模式临时启动 (PORTAL_CACHE_TTL_MS=${PORTAL_CACHE_TTL_MS})..."
    web_start "portal-web"
    OPT_PREVIEW="$prev_preview"
    if [[ "$prev_cache_ttl_set" == "true" ]]; then
      export PORTAL_CACHE_TTL_MS="$prev_cache_ttl"
    else
      unset PORTAL_CACHE_TTL_MS || true
    fi
    if [[ "$prev_api_upstream_set" == "true" ]]; then
      export API_UPSTREAM="$prev_api_upstream"
    else
      unset API_UPSTREAM || true
    fi
  fi
}

cmd_test() {
  if [[ "$TARGET" == "app" ]]; then
    print_app_native_guidance "test"
  fi
  if [[ "$TARGET" == "desktop" ]]; then
    print_desktop_test_guidance
  fi
  if [[ "$TARGET" == "portal-web" ]]; then
    print_portal_test_guidance
  fi
  if [[ "$TARGET" == "server" ]]; then
    log_err "test 子命令需要面向前端结合测试，请指定 all、admin-web 或 admin-web-vben"
    exit 1
  fi

  local e2e_dir="$ROOT_DIR/e2e"
  if [[ ! -f "$e2e_dir/package.json" ]]; then
    log_err "未找到 e2e 测试工程: $e2e_dir/package.json"
    exit 1
  fi
  check_web_toolchain
  if [[ ! -d "$e2e_dir/node_modules" ]]; then
    log_err "未检测到 $e2e_dir/node_modules，请先执行 pnpm --dir e2e install"
    exit 1
  fi

  log_info "正在执行 e2e TypeScript 静态类型检查..."
  pnpm --dir "$e2e_dir" run typecheck
  if [[ "$OPT_TEST_WITH_UNIT" == "true" ]]; then
    log_info "正在执行 e2e 离线守卫单测..."
    pnpm --dir "$e2e_dir" run test:unit
  fi

  local e2e_web_target="all"
  if [[ "$TARGET" == "admin-web" || "$TARGET" == "admin-web-vben" ]]; then
    e2e_web_target="$TARGET"
  elif [[ "$OPT_TEST_WEB_SET" == "true" ]]; then
    e2e_web_target="$OPT_WEB_VARIANT"
  fi

  local srv_port admin_web_port vben_web_port mp_web_port portal_web_port
  srv_port="$(resolve_server_port)"
  admin_web_port="$(resolve_web_port "admin-web")"
  vben_web_port="$(resolve_web_port "admin-web-vben")"
  mp_web_port="$(resolve_web_port "mp")"
  portal_web_port="$(resolve_web_port "portal-web")"

  export E2E_WEB_TARGET="$e2e_web_target"
  export E2E_ADMIN_WEB_URL="${E2E_ADMIN_WEB_URL:-http://localhost:${admin_web_port}}"
  export E2E_VBEN_WEB_URL="${E2E_VBEN_WEB_URL:-http://localhost:${vben_web_port}}"
  export E2E_MP_WEB_URL="${E2E_MP_WEB_URL:-http://localhost:${mp_web_port}}"
  export E2E_PORTAL_WEB_URL="${E2E_PORTAL_WEB_URL:-http://127.0.0.1:${portal_web_port}}"
  export E2E_API_BASE_URL="${E2E_API_BASE_URL:-http://127.0.0.1:${srv_port}}"
  export E2E_CLOUD_AUTH_URL="${E2E_CLOUD_AUTH_URL:-http://127.0.0.1:${SOLID_AUTH_PORT:-28101}}"
  export E2E_CLOUD_SYSTEM_URL="${E2E_CLOUD_SYSTEM_URL:-http://127.0.0.1:${SOLID_SYSTEM_PORT:-28102}}"
  export E2E_ALLOW_REMOTE="$OPT_TEST_ALLOW_REMOTE"
  export E2E_SERVER_MODE="$OPT_MODE"
  if [[ -n "$OPT_TEST_BROWSER" ]]; then
    export E2E_BROWSER_CHANNEL="$OPT_TEST_BROWSER"
  fi

  TEST_BASE_SERVER_ARGS="$OPT_SERVER_ARGS"

  ensure_test_web_targets_running "$e2e_web_target" "$admin_web_port" "$vben_web_port"
  if [[ "$OPT_TEST_SUITE" == "ext-member" || "$OPT_TEST_SUITE" == "ext-mall" || "$OPT_TEST_SUITE" == "mp" ]]; then
    ensure_test_mp_running "$mp_web_port"
  fi
  if [[ "$OPT_TEST_SUITE" == "portal" ]]; then
    ensure_test_portal_web_running "$portal_web_port"
  fi

  local initial_desired_tenant="" initial_desired_captcha=""
  if [[ "$OPT_TEST_TENANT" == "true" || "$OPT_TEST_TENANT" == "false" ]]; then
    initial_desired_tenant="$OPT_TEST_TENANT"
  elif [[ "$OPT_TEST_SUITE" == "ext-file" || "$OPT_TEST_SUITE" == "ext-notice" || "$OPT_TEST_SUITE" == "ext-openapi" || "$OPT_TEST_SUITE" == "ext-auth-otp" || "$OPT_TEST_SUITE" == "ext-job-local" || "$OPT_TEST_SUITE" == "ext-auth-social" || "$OPT_TEST_SUITE" == "ext-auth-mfa" || "$OPT_TEST_SUITE" == "ext-open-platform" || "$OPT_TEST_SUITE" == "ext-screen" || "$OPT_TEST_SUITE" == "ext-message" || "$OPT_TEST_SUITE" == "ext-task-center" || "$OPT_TEST_SUITE" == "ext-audit-diff" || "$OPT_TEST_SUITE" == "ext-sso-server" || "$OPT_TEST_SUITE" == "ext-workflow" || "$OPT_TEST_SUITE" == "ext-pay" || "$OPT_TEST_SUITE" == "ext-document" || "$OPT_TEST_SUITE" == "ext-i18n" || "$OPT_TEST_SUITE" == "ext-ai" || "$OPT_TEST_SUITE" == "ext-member" || "$OPT_TEST_SUITE" == "ext-mall" || "$OPT_TEST_SUITE" == "mp" || "$OPT_TEST_SUITE" == "app" || "$OPT_TEST_SUITE" == "ext-desktop" || "$OPT_TEST_SUITE" == "ext-workspace" || "$OPT_TEST_SUITE" == "desktop" || "$OPT_TEST_SUITE" == "ext-portal" || "$OPT_TEST_SUITE" == "portal" || "$OPT_TEST_SUITE" == "ext-job" ]]; then
    initial_desired_tenant="true"
  fi
  if [[ "$OPT_TEST_CAPTCHA" == "true" || "$OPT_TEST_CAPTCHA" == "false" ]]; then
    initial_desired_captcha="$OPT_TEST_CAPTCHA"
  elif [[ "$OPT_TEST_SUITE" == "ext-file" || "$OPT_TEST_SUITE" == "ext-notice" || "$OPT_TEST_SUITE" == "ext-openapi" || "$OPT_TEST_SUITE" == "ext-job-local" || "$OPT_TEST_SUITE" == "ext-auth-social" || "$OPT_TEST_SUITE" == "ext-auth-mfa" || "$OPT_TEST_SUITE" == "ext-open-platform" || "$OPT_TEST_SUITE" == "ext-screen" || "$OPT_TEST_SUITE" == "ext-message" || "$OPT_TEST_SUITE" == "ext-task-center" || "$OPT_TEST_SUITE" == "ext-audit-diff" || "$OPT_TEST_SUITE" == "ext-sso-server" || "$OPT_TEST_SUITE" == "ext-workflow" || "$OPT_TEST_SUITE" == "ext-pay" || "$OPT_TEST_SUITE" == "ext-document" || "$OPT_TEST_SUITE" == "ext-i18n" || "$OPT_TEST_SUITE" == "ext-ai" || "$OPT_TEST_SUITE" == "ext-member" || "$OPT_TEST_SUITE" == "ext-mall" || "$OPT_TEST_SUITE" == "mp" || "$OPT_TEST_SUITE" == "app" || "$OPT_TEST_SUITE" == "ext-desktop" || "$OPT_TEST_SUITE" == "ext-workspace" || "$OPT_TEST_SUITE" == "desktop" || "$OPT_TEST_SUITE" == "ext-portal" || "$OPT_TEST_SUITE" == "portal" || "$OPT_TEST_SUITE" == "ext-job" ]]; then
    initial_desired_captcha="false"
  elif [[ "$OPT_TEST_SUITE" == "ext-auth-otp" ]]; then
    initial_desired_captcha="true"
  fi

  if [[ "$OPT_TEST_SUITE" == "ext-auth-social" || "$OPT_TEST_SUITE" == "ext-auth-mfa" ]]; then
    start_social_mock_idp "$e2e_dir"
  fi
  if [[ "$OPT_TEST_SUITE" == "ext-open-platform" ]]; then
    start_webhook_mock_receiver "$e2e_dir"
  fi
  if [[ "$OPT_TEST_SUITE" == "ext-message" || "$OPT_TEST_SUITE" == "portal" ]]; then
    start_message_webhook_mock_receiver "$e2e_dir"
  fi
  if [[ "$OPT_TEST_SUITE" == "ext-document" ]]; then
    start_gotenberg_mock_server "$e2e_dir"
  fi
  if [[ "$OPT_TEST_SUITE" == "ext-job" ]]; then
    start_ateng_job_mock_server "$e2e_dir"
  fi
  if [[ "$OPT_TEST_SUITE" == "ext-ai" ]]; then
    start_openai_mock_server "$e2e_dir"
  fi
  if [[ "$OPT_TEST_SUITE" == "ext-member" || "$OPT_TEST_SUITE" == "mp" ]]; then
    start_wechat_mp_mock_server "$e2e_dir"
  fi
  if [[ "$OPT_TEST_SUITE" == "ext-member" || "$OPT_TEST_SUITE" == "ext-mall" || "$OPT_TEST_SUITE" == "mp" || "$OPT_TEST_SUITE" == "app" ]]; then
    start_native_app_social_mock_server "$e2e_dir"
  fi

  if [[ "$OPT_TEST_SUITE" == "mp" ]]; then
    TEST_ACTIVE_SLICE_SUITE="ext-member"
  elif [[ "$OPT_TEST_SUITE" == "app" ]]; then
    TEST_ACTIVE_SLICE_SUITE="app-member"
  elif [[ "$OPT_TEST_SUITE" == "desktop" ]]; then
    TEST_ACTIVE_SLICE_SUITE="desktop-core"
  elif [[ "$OPT_TEST_SUITE" == "portal" ]]; then
    TEST_ACTIVE_SLICE_SUITE="portal-core"
  fi

  if [[ "$OPT_TEST_TENANT" != "matrix" && "$OPT_TEST_CAPTCHA" != "matrix" ]]; then
    prepare_test_server_flags "$e2e_dir" "$srv_port" "$E2E_API_BASE_URL" "$initial_desired_captcha" "$initial_desired_tenant"
  else
    local pre_probe_raw="" pre_captcha="" pre_tenant=""
    if is_port_listening "$srv_port"; then
      pre_probe_raw="$(probe_server_auth_flags "$E2E_API_BASE_URL" || true)"
      if [[ "$pre_probe_raw" == *"|"* ]]; then
        IFS='|' read -r pre_captcha pre_tenant <<< "$pre_probe_raw"
        TEST_DETECTED_CAPTCHA="$pre_captcha"
        TEST_DETECTED_TENANT="$pre_tenant"
      fi
    fi
  fi

  local steps_raw=""
  steps_raw="$(run_orchestration_cli "$e2e_dir" resolve-steps \
    "--suite=${OPT_TEST_SUITE}" \
    "--tenant-option=${OPT_TEST_TENANT:-}" \
    "--detected-tenant=${TEST_DETECTED_TENANT:-false}" \
    "--captcha-option=${OPT_TEST_CAPTCHA:-}" \
    "--detected-captcha=${TEST_DETECTED_CAPTCHA:-}" \
    "--server-mode=${OPT_MODE}")"

  local test_rc=0 step_line step_label grep_mode grep_pattern req_tenant req_captcha strict_flag step_captcha step_tenant
  while IFS= read -r step_line || [[ -n "$step_line" ]]; do
    [[ -n "$step_line" ]] || continue
    IFS=';' read -r step_label grep_mode grep_pattern req_tenant req_captcha <<< "$step_line"
    step_captcha="${req_captcha:-$initial_desired_captcha}"
    step_tenant="${req_tenant:-$initial_desired_tenant}"
    if [[ "$OPT_TEST_TENANT" == "matrix" || "$OPT_TEST_CAPTCHA" == "matrix" ]]; then
      if [[ -n "$step_captcha" || -n "$step_tenant" ]]; then
        prepare_test_server_flags "$e2e_dir" "$srv_port" "$E2E_API_BASE_URL" "$step_captcha" "$step_tenant"
      fi
    fi
    if [[ "$OPT_TEST_SUITE" == "mp" && "$grep_pattern" == "@ext-mall" && "$OPT_TEST_ALLOW_REMOTE" != "true" ]]; then
      TEST_ACTIVE_SLICE_SUITE="ext-mall"
      log_info "正在切换后端至 mp 聚合第二切片 (ext-mall + ext-member + ext-pay + 25s 超时覆写)..."
      prepare_test_server_flags "$e2e_dir" "$srv_port" "$E2E_API_BASE_URL" "${step_captcha:-false}" "${step_tenant:-true}"
    fi
    if [[ "$OPT_TEST_SUITE" == "app" && "$grep_pattern" == "@app-mall" && "$OPT_TEST_ALLOW_REMOTE" != "true" ]]; then
      TEST_ACTIVE_SLICE_SUITE="app-mall"
      log_info "正在切换后端至 app 聚合第二切片 (app-mall + ext-member + ext-pay + 25s 超时覆写，零启动 28002)..."
      prepare_test_server_flags "$e2e_dir" "$srv_port" "$E2E_API_BASE_URL" "${step_captcha:-false}" "${step_tenant:-true}"
    fi
    if [[ "$OPT_TEST_SUITE" == "desktop" && "$grep_pattern" == "@desktop-collab" && "$OPT_TEST_ALLOW_REMOTE" != "true" ]]; then
      TEST_ACTIVE_SLICE_SUITE="desktop-collab"
      log_info "正在切换后端至 desktop 聚合第二切片 (ext-workspace + ext-file/document/notice/task-center/workflow + ext-sso-server 自定义 Scheme/CORS，零启动 28003 与外部 Mock)..."
      prepare_test_server_flags "$e2e_dir" "$srv_port" "$E2E_API_BASE_URL" "${step_captcha:-false}" "${step_tenant:-true}"
    fi
    if [[ "$OPT_TEST_SUITE" == "portal" && "$grep_pattern" == "@portal-collab" && "$OPT_TEST_ALLOW_REMOTE" != "true" ]]; then
      TEST_ACTIVE_SLICE_SUITE="portal-collab"
      log_info "正在切换后端至 portal 聚合第二切片 (ext-portal + ext-notice/message/audit-diff/i18n + PT2S 调度覆写，复用 28004 与回环 Webhook 监听器)..."
      prepare_test_server_flags "$e2e_dir" "$srv_port" "$E2E_API_BASE_URL" "${step_captcha:-false}" "${step_tenant:-true}"
    fi
    strict_flag="false"
    [[ "$OPT_TEST_SUITE" == "tenant" || "$OPT_TEST_TENANT" == "matrix" ]] && strict_flag="true"
    if [[ "$OPT_TEST_SUITE" == "ext-auth-mfa" && "$grep_pattern" == "@ext-auth-mfa-enforce" && "$OPT_TEST_ALLOW_REMOTE" != "true" ]]; then
      register_test_cleanup_trap
      log_info "正在签发跨切片临时超管令牌并切换全局 MFA 策略至 ALL_USERS..."
      TEST_PREAUTH_ADMIN_TOKEN="$(run_orchestration_cli "$e2e_dir" mint-admin-token "--api-base=${E2E_API_BASE_URL}")"
      export E2E_PREAUTH_ADMIN_TOKEN="$TEST_PREAUTH_ADMIN_TOKEN"
      build_default_restore_kv_flags
      invoke_server_for_mode_with_flags "$OPT_MODE" restart "${step_captcha:-false}" "${step_tenant:-true}" \
        "${TEST_RESTORE_KV_FLAGS[@]}" \
        "ext_auth_mfa=true" \
        "ext_auth_mfa_policy=${SOLID_EXT_AUTH_MFA_ENFORCE_POLICY_SLICE2:-ALL_USERS}" \
        "ext_member=false" \
        "ext_member_mock_login=false" \
        "ext_member_allow_mock_in_prod=false" \
        "ext_member_allow_public_tenant_list=false" \
        "ext_member_sms_enabled=false" \
        "ext_member_sms_dev_log_only=false" \
        "ext_mall=false" \
        "ext_mall_mock_pay=false" \
        "ext_mall_allow_mock_in_prod=false" || {
        test_rc=$?
        break
      }
    fi
    run_playwright_slice "$e2e_dir" "$step_label" "$grep_mode" "$grep_pattern" "$strict_flag" || {
      test_rc=$?
      break
    }
  done <<< "$steps_raw"

  cleanup_test_server_state
  trap - EXIT INT TERM
  return "$test_rc"
}

normalize_target() {
  case "$1" in
    all) printf 'all' ;;
    server|srv|backend) printf 'server' ;;
    admin-web|web|admin|frontend) printf 'admin-web' ;;
    admin-web-vben|vben|web-vben) printf 'admin-web-vben' ;;
    mp|mini-program) printf 'mp' ;;
    app|flutter) printf 'app' ;;
    desktop|tauri) printf 'desktop' ;;
    portal-web|portal) printf 'portal-web' ;;
    *) return 1 ;;
  esac
}

parse_args() {
  local normalized_args=()
  local passthrough_seen=false
  while [[ "$#" -gt 0 ]]; do
    if [[ "$passthrough_seen" == "true" ]]; then
      normalized_args+=("$1")
      shift
      continue
    fi
    case "$1" in
      --)
        passthrough_seen=true
        normalized_args+=("--")
        shift
        ;;
      -m=*|--mode=*|--web=*|-p=*|--profile=*|--server-port=*|--web-port=*|--port=*|--env-file=*|--jar=*|--jvm-opts=*|--server-args=*|--web-args=*|--timeout=*|--stop-timeout=*|-n=*|--lines=*|--browser=*|--captcha=*|--tenant=*|--suite=*)
        normalized_args+=("${1%%=*}" "${1#*=}")
        shift
        ;;
      *)
        normalized_args+=("$1")
        shift
        ;;
    esac
  done

  if [[ "${#normalized_args[@]}" -gt 0 ]]; then
    set -- "${normalized_args[@]}"
  else
    set --
  fi

  while [[ "$#" -gt 0 ]]; do
    case "$1" in
      --)
        shift
        while [[ "$#" -gt 0 ]]; do
          TRAILING_ARGS+=("$1")
          shift
        done
        break
        ;;
      start|stop|restart|status|logs|build|check|test|help)
        if [[ -z "$ACTION" ]]; then
          ACTION="$1"
          shift
        else
          log_err "重复或位置错误的子命令: $1"
          exit 1
        fi
        ;;
      all|server|srv|backend|admin-web|web|admin|frontend|admin-web-vben|vben|web-vben|mp|mini-program|app|flutter|desktop|tauri|portal-web|portal)
        if [[ -z "$TARGET" ]]; then
          TARGET="$(normalize_target "$1")"
          shift
        else
          log_err "重复指定的目标参数: $1"
          exit 1
        fi
        ;;
      -m|--mode)
        [[ "$#" -ge 2 ]] || { log_err "$1 缺少参数"; exit 1; }
        OPT_MODE="$2"
        OPT_MODE_SET=true
        [[ -n "$OPT_MODE" ]] || { log_err "--mode 缺少参数"; exit 1; }
        shift 2
        ;;
      --web)
        [[ "$#" -ge 2 ]] || { log_err "$1 缺少参数"; exit 1; }
        OPT_WEB_VARIANT="$2"
        [[ -n "$OPT_WEB_VARIANT" ]] || { log_err "--web 缺少参数"; exit 1; }
        OPT_TEST_WEB_SET=true
        shift 2
        ;;
      -p|--profile)
        [[ "$#" -ge 2 ]] || { log_err "$1 缺少参数"; exit 1; }
        OPT_PROFILE="$2"
        [[ -n "$OPT_PROFILE" ]] || { log_err "--profile 缺少参数"; exit 1; }
        shift 2
        ;;
      --server-port)
        [[ "$#" -ge 2 ]] || { log_err "--server-port 缺少参数"; exit 1; }
        OPT_SERVER_PORT="$2"
        is_positive_int "$OPT_SERVER_PORT" || { log_err "--server-port 必须为正整数: $OPT_SERVER_PORT"; exit 1; }
        OPT_SERVER_PORT_SET=true
        shift 2
        ;;
      --web-port)
        [[ "$#" -ge 2 ]] || { log_err "--web-port 缺少参数"; exit 1; }
        OPT_WEB_PORT="$2"
        is_positive_int "$OPT_WEB_PORT" || { log_err "--web-port 必须为正整数: $OPT_WEB_PORT"; exit 1; }
        shift 2
        ;;
      --port)
        [[ "$#" -ge 2 ]] || { log_err "--port 缺少参数"; exit 1; }
        OPT_SINGLE_PORT="$2"
        is_positive_int "$OPT_SINGLE_PORT" || { log_err "--port 必须为正整数: $OPT_SINGLE_PORT"; exit 1; }
        OPT_SINGLE_PORT_SET=true
        shift 2
        ;;
      --env-file)
        [[ "$#" -ge 2 ]] || { log_err "--env-file 缺少路径参数"; exit 1; }
        OPT_ENV_FILE="$2"
        [[ -n "$OPT_ENV_FILE" ]] || { log_err "--env-file 缺少路径参数"; exit 1; }
        shift 2
        ;;
      --jar)
        [[ "$#" -ge 2 ]] || { log_err "--jar 缺少路径参数"; exit 1; }
        OPT_JAR="$2"
        [[ -n "$OPT_JAR" ]] || { log_err "--jar 缺少路径参数"; exit 1; }
        OPT_JAR_SET=true
        shift 2
        ;;
      --jvm-opts)
        [[ "$#" -ge 2 ]] || { log_err "--jvm-opts 缺少参数值"; exit 1; }
        OPT_JVM_OPTS="$2"
        OPT_JVM_OPTS_SET=true
        shift 2
        ;;
      --server-args)
        [[ "$#" -ge 2 ]] || { log_err "--server-args 缺少参数值"; exit 1; }
        OPT_SERVER_ARGS="$2"
        OPT_SERVER_ARGS_SET=true
        shift 2
        ;;
      --web-args)
        [[ "$#" -ge 2 ]] || { log_err "--web-args 缺少参数值"; exit 1; }
        OPT_WEB_ARGS="$2"
        OPT_WEB_ARGS_SET=true
        shift 2
        ;;
      --build)
        OPT_BUILD=true
        shift
        ;;
      --clean)
        OPT_CLEAN=true
        shift
        ;;
      --with-tests)
        OPT_WITH_TESTS=true
        shift
        ;;
      --apk)
        OPT_APK=true
        shift
        ;;
      --native|--tauri)
        OPT_NATIVE=true
        shift
        ;;
      --bundle)
        OPT_BUNDLE=true
        shift
        ;;
      --frontend-only)
        OPT_FRONTEND_ONLY=true
        shift
        ;;
      --preview)
        OPT_PREVIEW=true
        shift
        ;;
      --fg)
        OPT_FG=true
        shift
        ;;
      --force)
        OPT_FORCE=true
        shift
        ;;
      --skip-env-check)
        OPT_SKIP_ENV_CHECK=true
        shift
        ;;
      --timeout)
        [[ "$#" -ge 2 ]] || { log_err "--timeout 缺少参数"; exit 1; }
        OPT_START_TIMEOUT="$2"
        is_positive_int "$OPT_START_TIMEOUT" || { log_err "--timeout 必须为正整数: $OPT_START_TIMEOUT"; exit 1; }
        shift 2
        ;;
      --stop-timeout)
        [[ "$#" -ge 2 ]] || { log_err "--stop-timeout 缺少参数"; exit 1; }
        OPT_STOP_TIMEOUT="$2"
        is_positive_int "$OPT_STOP_TIMEOUT" || { log_err "--stop-timeout 必须为正整数: $OPT_STOP_TIMEOUT"; exit 1; }
        shift 2
        ;;
      -f|--follow)
        OPT_FOLLOW=true
        shift
        ;;
      -n|--lines)
        [[ "$#" -ge 2 ]] || { log_err "$1 缺少参数"; exit 1; }
        OPT_LINES="$2"
        is_positive_int "$OPT_LINES" || { log_err "--lines 必须为正整数: $OPT_LINES"; exit 1; }
        shift 2
        ;;
      --error)
        OPT_ERROR_LOG=true
        shift
        ;;
      --smoke)
        OPT_TEST_SMOKE=true
        shift
        ;;
      --with-unit)
        OPT_TEST_WITH_UNIT=true
        shift
        ;;
      --allow-remote)
        OPT_TEST_ALLOW_REMOTE=true
        shift
        ;;
      --browser)
        [[ "$#" -ge 2 ]] || { log_err "--browser 缺少参数"; exit 1; }
        OPT_TEST_BROWSER="$2"
        shift 2
        ;;
      --captcha)
        [[ "$#" -ge 2 ]] || { log_err "--captcha 缺少参数"; exit 1; }
        OPT_TEST_CAPTCHA="$2"
        OPT_TEST_CAPTCHA_SET=true
        shift 2
        ;;
      --tenant)
        [[ "$#" -ge 2 ]] || { log_err "--tenant 缺少参数"; exit 1; }
        OPT_TEST_TENANT="$2"
        OPT_TEST_TENANT_SET=true
        shift 2
        ;;
      --suite)
        [[ "$#" -ge 2 ]] || { log_err "--suite 缺少参数"; exit 1; }
        OPT_TEST_SUITE="$2"
        OPT_TEST_SUITE_SET=true
        shift 2
        ;;
      -h|--help)
        ACTION="help"
        shift
        ;;
      *)
        log_err "未知参数: $1"
        show_help
        exit 1
        ;;
    esac
  done

  if [[ -z "$ACTION" ]]; then
    ACTION="help"
  fi
  if [[ -z "$TARGET" ]]; then
    TARGET="all"
  fi
  if [[ -n "$OPT_SINGLE_PORT" && "$TARGET" == "all" ]]; then
    log_err "目标为 all 时请使用 --server-port 或 --web-port 区分端口，不要混用 --port"
    exit 1
  fi
}

parse_args "$@"
validate_runtime_args

case "$ACTION" in
  start) cmd_start ;;
  stop) cmd_stop ;;
  restart) cmd_restart ;;
  status) cmd_status ;;
  logs) cmd_logs ;;
  build) cmd_build ;;
  check) cmd_check ;;
  test) cmd_test ;;
  help) show_help ;;
esac
