/**
 * 按架构选型动态生成的根工作区运行时管理脚本与 Docker Compose 部署编排模板（零第三方依赖）。
 *
 * 仅保留当前所选 `serverMode`、`adminWebVariant` 与 `keepE2e` 所需的路径、命令与环境变量，
 * 避免未选端残留干扰开发与运维脚本。
 *
 * @author Ateng
 * @since 2026-12-02
 */

function buildActiveSuiteList(id) {
  const suites = ['all', 'smoke', 'tenant', 'auth'];
  if (id.keepCloud) suites.push('cloud');
  const selectedSet = new Set(id.selectedExtensions || []);
  const isFull = id.mode === 'full';
  const hasExt = extId => !isFull || selectedSet.has(extId);
  const extSuiteOrder = [
    'file',
    'notice',
    'openapi',
    'auth-otp',
    'job-local',
    'auth-social',
    'auth-mfa',
    'open-platform',
    'screen',
    'message',
    'task-center',
    'audit-diff',
    'sso-server',
    'workflow',
    'pay',
    'document',
    'i18n',
    'ai',
    'member',
    'mall',
  ];
  for (const extId of extSuiteOrder) {
    if (hasExt(extId)) suites.push(`ext-${extId}`);
  }
  if (id.keepMp) suites.push('mp');
  if (id.keepApp) suites.push('app');
  if (hasExt('desktop')) suites.push('ext-desktop');
  if (hasExt('workspace')) suites.push('ext-workspace');
  if (id.keepDesktop) suites.push('desktop');
  if (hasExt('portal')) suites.push('ext-portal');
  if (id.keepPortalWeb && hasExt('portal')) suites.push('portal');
  if (hasExt('job')) suites.push('ext-job');
  return suites;
}

function renderHelpText(id, flags) {
  const { scriptCmd, hasAnyWebRuntime, primaryWebTarget, vbenTarget } = flags;
  const targets = ['all'];
  if (id.keepServer) targets.push('server');
  if (id.keepAdminWeb) targets.push('admin-web');
  if (id.keepAdminWebVben && (!id.keepAdminWeb ? vbenTarget !== 'admin-web' : true)) {
    targets.push(vbenTarget);
  }
  if (id.keepMp) targets.push('mp');
  if (id.keepApp) targets.push('app');
  if (id.keepDesktop) targets.push('desktop');
  if (id.keepPortalWeb) targets.push('portal-web');
  const targetUsage = targets.join('|');

  const subcmds = [
    '  start   [目标]    启动全栈或指定服务',
    '  stop    [目标]    优雅停止服务',
    '  restart [目标]    重启服务（先停后启，可组合 --build）',
    '  status  [目标]    查看运行状态、PID、端口与日志文件',
    '  logs    [目标]    查看日志（不传目标默认聚合查看全部运行日志）',
    `  build   [目标]    构建产物${id.keepDesktop ? '（desktop 执行 8 步离线门禁）' : ''}`,
    '  check   [目标]    轻量巡检（工具链、本地配置文件、依赖安装与端口状态）',
  ];
  if (flags.hasE2e) {
    subcmds.push('  test    [目标]    执行 e2e 结合测试（目标支持 retained 前端或 all）');
  }
  subcmds.push('  help              显示本帮助信息');

  const aliases = ['  all               全部已启用端'];
  if (id.keepServer) {
    aliases.push(`  server            ${id.serverRepoName} 后端服务（别名: srv, backend）`);
  }
  if (id.keepBothFrontends) {
    aliases.push(`  admin-web         ${id.adminWebRepoName} 自研管理后台（别名: web, admin）`);
    aliases.push(`  admin-web-vben    ${id.adminWebVbenRepoName} VBen 生态版后台（别名: vben, web-vben）`);
  } else if (id.keepAdminWeb) {
    aliases.push(`  admin-web         ${id.adminWebRepoName} 自研管理后台（别名: web, admin, frontend）`);
  } else if (id.keepAdminWebVben) {
    aliases.push(`  ${vbenTarget.padEnd(16)}  ${id.adminWebVbenRepoName} VBen 生态版后台（别名: admin-web, web, vben, admin-web-vben）`);
  }
  if (id.keepMp) {
    aliases.push(`  mp                ${id.mpRepoName} 移动端小程序 / H5（别名: mini-program，默认端口 28002）`);
  }
  if (id.keepApp) {
    aliases.push(`  app               ${id.appRepoName} 跨平台原生 App（别名: flutter, native-app，非 Web 服务目标）`);
  }
  if (id.keepDesktop) {
    aliases.push(`  desktop           ${id.desktopRepoName} 跨平台桌面工作台（别名: tauri，默认 Vite 端口 28003；--native 前台启动 Tauri 原生窗口）`);
  }
  if (id.keepPortalWeb) {
    aliases.push(`  portal-web        ${id.portalWebRepoName} 对外企业官网门户（别名: portal，默认 SSR 端口 28004）`);
  }

  const opts = [];
  if (id.serverMode === 'both') {
    opts.push(`  -m, --mode <monolith|cloud> 后端运行模式（默认: monolith，兼容 ${id.envPrefix}_SERVER_MODE）`);
  }
  if (id.keepBothFrontends) {
    opts.push('      --web <admin-web|vben>  all 目标下的前端路线（默认: admin-web；传 vben 切换 VBen 版）');
  }
  if (id.keepServer) {
    opts.push('  -p, --profile <dev|prod>    后端激活 Profile（默认: dev）');
    if (id.keepMonolith) {
      opts.push('      --server-port <port>    指定单体后端端口（默认: 28100）');
    }
  }
  if (hasAnyWebRuntime) {
    const portNotes = [];
    if (id.keepAdminWeb) portNotes.push('28000');
    if (id.keepAdminWebVben) portNotes.push('28001');
    if (id.keepMp) portNotes.push('28002');
    if (id.keepDesktop) portNotes.push('28003');
    if (id.keepPortalWeb) portNotes.push('28004');
    const defaultPortNote = portNotes.join(' / ');
    opts.push(`      --web-port <port>       指定前端端口（默认读取对应前端 .env* 中 VITE_PORT 或 ${defaultPortNote}）`);
  }
  opts.push('      --port <port>           单服务模式下直接指定端口');
  if (id.keepServer) {
    opts.push('      --env-file <path>       透传环境变量文件至后端脚本');
    if (id.keepMonolith) {
      opts.push('      --jar <path>            透传可运行 Fat JAR 路径至单体后端脚本');
    }
    opts.push('      --jvm-opts "<opts>"     透传自定义 JVM 参数至后端脚本（覆盖 JAVA_OPTS）');
    opts.push(`      --server-args "<args>"  自定义后端 Spring Boot 应用参数（覆盖 ${id.envPrefix}_APP_ARGS）`);
  }
  if (hasAnyWebRuntime) {
    opts.push(`      --web-args "<args>"     自定义前端 Vite 启动参数（覆盖 ${id.envPrefix}_WEB_ARGS）`);
  }
  opts.push('      --build                 启动或重启前先构建产物');
  if (id.keepApp) {
    opts.push('      --apk                   build app 时附加执行 flutter build apk --debug');
  }
  if (id.keepDesktop) {
    opts.push('      --native, --tauri       start/restart desktop 时改用前台 pnpm tauri dev 启动原生桌面窗口（禁与 --fg/--preview/--web-port 混用）');
    opts.push('      --frontend-only         build desktop 时仅执行前端 5 步离线门禁（跳过 Rust 与打包，与 --bundle 互斥）');
    opts.push('      --bundle                build desktop 时在 8 步离线门禁通过后追加执行 pnpm tauri build 原生打包');
  }
  if (id.keepServer) {
    opts.push('      --clean                 后端构建时执行 clean package');
  }
  opts.push('      --with-tests            构建时执行测试/门禁');
  if (hasAnyWebRuntime) {
    opts.push('      --preview               前端改用 pnpm preview 验证生产 dist 构建产物');
  }
  opts.push(`      --fg                    单服务前台调试模式（不可与 all、cloud 多壳${id.keepDesktop ? '或 desktop --native ' : ''}混用）`);
  opts.push('      --force                 stop/restart 时强制清理未纳管的端口占用进程');
  if (id.keepServer) {
    opts.push(`      --skip-env-check        跳过本地/prod 必填 ${id.envPrefix}_* 环境变量校验`);
  }
  opts.push('      --timeout <sec>         启动就绪等待超时秒数');
  opts.push('      --stop-timeout <sec>    停止等待超时秒数（默认: 25）');
  opts.push('  -f, --follow                logs 子命令持续追踪日志输出');
  opts.push('  -n, --lines <num>           logs 子命令显示行数（默认: 100）');
  if (id.keepServer) {
    opts.push('      --error                 查看后端 prod 错误日志 (*-error.log)');
  }
  if (flags.hasE2e) {
    const suiteListStr = buildActiveSuiteList(id).join('|');
    opts.push('      --smoke                 test 子命令仅执行 @smoke 冒烟分层');
    opts.push(`      --suite <tier>          test 子命令指定测试分层 (${suiteListStr})`);
    opts.push('      --with-unit             test 子命令同步执行 e2e 离线守卫单测');
    opts.push('      --browser <channel>     test 子命令指定浏览器通道 (chrome|msedge|chromium)');
    opts.push('      --captcha <true|false|matrix>  test 子命令切换验证码开关态');
    opts.push('      --tenant <true|false|matrix>  test 子命令切换多租户开关态');
    opts.push('      --allow-remote          test 子命令允许面向非本地回环地址执行');
  }

  return `用法: bash ${scriptCmd} [子命令] [目标: ${targetUsage}] [选项] [-- <单端运行参数...>]

无子命令时默认显示本帮助说明（查询状态请显式执行 status）。

子命令:
${subcmds.join('\n')}

目标别名:
${aliases.join('\n')}

常用选项（所有带值选项均同时支持 --opt val 与 --opt=val 写法）:
${opts.join('\n')}

运行时参数透传:
  -- <args...>                单端目标时按原样透传给对应进程，追加在命名参数之后${primaryWebTarget ? '。' : '。'}
`;
}

function renderProcessPlatformHelpers() {
  return `is_windows() {
  case "$(uname -s 2>/dev/null || echo unknown)" in
    MINGW*|MSYS*|CYGWIN*) return 0 ;;
    *) return 1 ;;
  esac
}

is_positive_int() {
  [[ "\${1:-}" =~ ^[0-9]+$ ]] && [[ "$1" -gt 0 ]]
}

trim_spaces() {
  local s="$1"
  s="\${s#"\${s%%[![:space:]]*}"}"
  s="\${s%"\${s##*[![:space:]]}"}"
  printf '%s' "$s"
}

SPLIT_ARGS_RESULT=()

split_cli_args() {
  local raw="\${1:-}"
  SPLIT_ARGS_RESULT=()
  local len=\${#raw}
  local i=0
  local current=""
  local has_token=false
  local quote=""
  local ch=""
  local next_ch=""

  while [[ "$i" -lt "$len" ]]; do
    ch="\${raw:i:1}"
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
        elif [[ "$ch" == '\\' ]]; then
          if [[ $((i + 1)) -ge "$len" ]]; then
            log_err "参数字符串末尾存在悬空转义符: $raw"
            exit 1
          fi
          next_ch="\${raw:$((i + 1)):1}"
          case "$next_ch" in
            '"'|'\\'|'$'|'\`') current+="$next_ch" ;;
            *) current+="\\\\$next_ch" ;;
          esac
          i=$((i + 1))
        else
          current+="$ch"
        fi
      fi
    else
      case "$ch" in
        ' '|$'\\t'|$'\\n'|$'\\r')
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
        '\\')
          if [[ $((i + 1)) -ge "$len" ]]; then
            log_err "参数字符串末尾存在悬空转义符: $raw"
            exit 1
          fi
          i=$((i + 1))
          current+="\${raw:i:1}"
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

read_env_key_from_file() {
  local file="$1"
  local target_key="$2"
  [[ -f "$file" ]] || return 0
  local line key val first_char last_char
  while IFS= read -r line || [[ -n "$line" ]]; do
    line="\${line%$'\\r'}"
    line="$(trim_spaces "$line")"
    [[ -z "$line" || "$line" == \\#* ]] && continue
    if [[ "$line" == export\\ * ]]; then
      line="$(trim_spaces "\${line#export }")"
    fi
    [[ "$line" != *=* ]] && continue
    key="$(trim_spaces "\${line%%=*}")"
    [[ "$key" == "$target_key" ]] || continue
    val="$(trim_spaces "\${line#*=}")"
    if [[ "\${#val}" -ge 2 ]]; then
      first_char="\${val:0:1}"
      last_char="\${val: -1}"
      if [[ ( "$first_char" == '"' && "$last_char" == '"' ) || ( "$first_char" == "'" && "$last_char" == "'" ) ]]; then
        val="\${val:1:\${#val}-2}"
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
    line="\${line%$'\\r'}"
    [[ -z "$line" || "$line" == \\#* ]] && continue
    key="\${line%%=*}"
    val="\${line#*=}"
    if [[ "$key" == "$target_key" ]]; then
      printf '%s' "$val"
      return 0
    fi
  done < "$file"
}

get_port_pids() {
  local port="$1"
  if is_windows; then
    netstat -ano -p tcp 2>/dev/null | tr -d '\\r' | awk -v p=":\${port}" '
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
    ss -tlnp 2>/dev/null | awk -v p=":\${port}" '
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
    netstat -tlnp 2>/dev/null | awk -v p=":\${port}" '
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
  local msys_pid="\${1:-}"
  local winpid="\${2:-}"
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
  local force="\${2:-false}"
  [[ -n "$winpid" ]] || return 0
  if [[ "$force" == "true" ]]; then
    taskkill //PID "$winpid" //T //F >/dev/null 2>&1 || true
  else
    taskkill //PID "$winpid" //T >/dev/null 2>&1
  fi
}

stop_process_tree() {
  local msys_pid="\${1:-}"
  local winpid="\${2:-}"
  local port_pid="\${3:-}"
  local timeout="$4"

  if is_windows; then
    local target_wp="\${winpid:-$port_pid}"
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

is_http_healthz_ok() {
  local port="$1"
  local url="http://127.0.0.1:\${port}/healthz"
  if command -v curl >/dev/null 2>&1; then
    local http_code=""
    http_code="$(curl -sS --max-time 2 -o /dev/null -w '%{http_code}' "$url" 2>/dev/null || true)"
    [[ "$http_code" == "200" ]]
    return $?
  fi
  node -e 'fetch(process.argv[1],{signal:AbortSignal.timeout(2000)}).then((r)=>process.exit(r.status===200?0:1)).catch(()=>process.exit(1));' "$url" >/dev/null 2>&1
}`;
}

function renderServerRuntimeSection(id) {
  const portExpr = id.keepCloud
    ? `if [[ "$OPT_MODE" == "cloud" ]]; then printf '%s' "\${${id.envPrefix}_GATEWAY_PORT:-28100}"; ` +
      (id.keepMonolith
        ? `elif [[ -n "$OPT_SERVER_PORT" ]]; then printf '%s' "$OPT_SERVER_PORT"; elif [[ "$TARGET" == "server" && -n "$OPT_SINGLE_PORT" ]]; then printf '%s' "$OPT_SINGLE_PORT"; else printf '%s' "\${${id.envPrefix}_SERVER_PORT:-\${SERVER_PORT:-28100}}"; fi`
        : `else printf '%s' "\${${id.envPrefix}_GATEWAY_PORT:-28100}"; fi`)
    : `if [[ -n "$OPT_SERVER_PORT" ]]; then printf '%s' "$OPT_SERVER_PORT"; elif [[ "$TARGET" == "server" && -n "$OPT_SINGLE_PORT" ]]; then printf '%s' "$OPT_SINGLE_PORT"; else printf '%s' "\${${id.envPrefix}_SERVER_PORT:-\${SERVER_PORT:-28100}}"; fi`;

  let activeScriptBody = '';
  if (id.serverMode === 'both') {
    activeScriptBody = `  if [[ "$OPT_MODE" == "cloud" ]]; then
    printf '%s' "$CLOUD_SCRIPT"
  else
    printf '%s' "$SERVER_SCRIPT"
  fi`;
  } else if (id.serverMode === 'cloud') {
    activeScriptBody = `  printf '%s' "$CLOUD_SCRIPT"`;
  } else {
    activeScriptBody = `  printf '%s' "$SERVER_SCRIPT"`;
  }

  const invokeArgsBlock =
    id.serverMode === 'cloud'
      ? `  args=("$subcmd" "all" "--log-dir" "$LOG_DIR" "--pid-dir" "$PID_DIR")`
      : id.serverMode === 'monolith'
        ? `  local srv_port
  srv_port="$(resolve_server_port)"
  args=("$subcmd" "--log-dir" "$LOG_DIR" "--pid-dir" "$PID_DIR")
  case "$subcmd" in
    start|restart|check|status|stop)
      args+=("--port" "$srv_port")
      ;;
  esac`
        : `  if [[ "$OPT_MODE" == "cloud" ]]; then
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
  fi`;

  return `resolve_server_port() {
  ${portExpr}
}

active_server_script() {
${activeScriptBody}
}

ensure_server_repo() {
  local script_path
  script_path="$(active_server_script)"
  if [[ ! -f "$script_path" ]]; then
    log_err "未找到后端管理脚本: $script_path（请确认 ${id.serverRepoName} 目录存在且完整）"
    exit 1
  fi
}

invoke_server() {
  local subcmd="$1"
  shift
  ensure_server_repo

  local script_path args
  script_path="$(active_server_script)"

${invokeArgsBlock}

  case "$subcmd" in
    start|restart|check)
      args+=("--profile" "$OPT_PROFILE")
      [[ -n "$OPT_ENV_FILE" ]] && args+=("--env-file" "$OPT_ENV_FILE")
      ${id.keepMonolith ? '[[ "$OPT_MODE" != "cloud" && -n "$OPT_JAR" ]] && args+=("--jar" "$OPT_JAR")' : ''}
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
      ${id.keepMonolith ? '[[ "$OPT_MODE" != "cloud" && "$OPT_FG" == "true" ]] && args+=("--fg")' : ':'}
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

  ${
    id.keepMonolith
      ? `if [[ "$OPT_MODE" != "cloud" ]] && [[ "$subcmd" == "start" || "$subcmd" == "restart" ]] && [[ "$TARGET" == "server" ]] && [[ "\${#TRAILING_ARGS[@]}" -gt 0 ]]; then
    bash "$script_path" "\${args[@]}" "$@" "--" "\${TRAILING_ARGS[@]}"
  else
    bash "$script_path" "\${args[@]}" "$@"
  fi`
      : `bash "$script_path" "\${args[@]}" "$@"`
  }
}`;
}

function renderWebRuntimeSection(id, flags) {
  const { vbenTarget, primaryWebTarget } = flags;
  const fallbackTarget = primaryWebTarget || (id.keepDesktop ? 'desktop' : id.keepPortalWeb ? 'portal-web' : 'admin-web');

  const caseMapping = (
    adminWebExpr,
    vbenExpr,
    mpExpr = '$MP_DIR',
    desktopExpr = '$DESKTOP_DIR',
    portalWebExpr = '$PORTAL_WEB_DIR',
  ) => {
    const branches = [];
    if (id.keepAdminWeb) {
      branches.push(`    admin-web) printf '%s' "${adminWebExpr}" ;;`);
    }
    if (id.keepAdminWebVben) {
      branches.push(`    ${vbenTarget}) printf '%s' "${vbenExpr}" ;;`);
    }
    if (id.keepMp) {
      branches.push(`    mp) printf '%s' "${mpExpr}" ;;`);
    }
    if (id.keepDesktop) {
      branches.push(`    desktop) printf '%s' "${desktopExpr}" ;;`);
    }
    if (id.keepPortalWeb) {
      branches.push(`    portal-web) printf '%s' "${portalWebExpr}" ;;`);
    }
    const defaultExpr = id.keepAdminWeb
      ? adminWebExpr
      : id.keepAdminWebVben
        ? vbenExpr
        : id.keepMp
          ? mpExpr
          : id.keepPortalWeb
            ? portalWebExpr
            : desktopExpr;
    if (branches.length === 1) {
      return `  printf '%s' "${defaultExpr}"`;
    }
    return `  case "\${1:-${fallbackTarget}}" in\n${branches.join('\n')}\n    *) printf '%s' "${defaultExpr}" ;;\n  esac`;
  };

  const devArgsClauses = [];
  if (id.keepAdminWeb) {
    devArgsClauses.push(`    admin-web)
      if [[ "$run_mode" == "preview" ]]; then
        cmd_args=("pnpm" "run" "preview" "--host" "--port" "$web_port")
      else
        cmd_args=("pnpm" "run" "dev" "--port" "$web_port")
        if [[ -d "$web_dir/.yalc/@atengk" ]]; then
          local has_force_arg=false warg
          if [[ "\${#RESOLVED_WEB_ARGS_ARR[@]}" -gt 0 ]]; then
            for warg in "\${RESOLVED_WEB_ARGS_ARR[@]}"; do
              [[ "$warg" == "--force" ]] && { has_force_arg=true; break; }
            done
          fi
          [[ "$has_force_arg" == "false" ]] && cmd_args+=("--force")
        fi
      fi
      ;;`);
  }
  if (id.keepAdminWebVben) {
    devArgsClauses.push(`    ${vbenTarget})
      if [[ "$run_mode" == "preview" ]]; then
        cmd_args=("pnpm" "-F" "${id.vbenAppPkgName}" "run" "preview" "--host" "--port" "$web_port")
      else
        cmd_args=("pnpm" "-F" "${id.vbenAppPkgName}" "run" "dev" "--port" "$web_port")
      fi
      ;;`);
  }
  if (id.keepMp) {
    devArgsClauses.push(`    mp)
      if [[ "$run_mode" == "preview" ]]; then
        cmd_args=("pnpm" "run" "preview" "--host" "--port" "$web_port")
      else
        cmd_args=("env" "VITE_PORT=$web_port" "pnpm" "run" "dev")
      fi
      ;;`);
  }
  if (id.keepDesktop) {
    devArgsClauses.push(`    desktop)
      if [[ "$run_mode" == "preview" ]]; then
        cmd_args=("pnpm" "run" "preview" "--host" "--port" "$web_port")
      else
        cmd_args=("pnpm" "run" "dev" "--port" "$web_port")
      fi
      ;;`);
  }
  if (id.keepPortalWeb) {
    devArgsClauses.push(`    portal-web)
      local portal_host="\${PORTAL_HOST:-}"
      if [[ -z "$portal_host" ]]; then
        portal_host="$(read_env_key_from_file "$PORTAL_WEB_DIR/.env.local" "HOST")"
      fi
      portal_host="\${portal_host:-127.0.0.1}"
      local portal_upstream="\${API_UPSTREAM:-$(resolve_web_proxy_target "portal-web")}"
      cmd_args=("env" "HOST=\${portal_host}" "PORT=\${web_port}" "API_UPSTREAM=\${portal_upstream}")
      if [[ -n "\${PORTAL_CACHE_TTL_MS:-}" ]]; then
        cmd_args+=("PORTAL_CACHE_TTL_MS=\${PORTAL_CACHE_TTL_MS}")
      fi
      if [[ "$run_mode" == "preview" ]]; then
        cmd_args+=("pnpm" "run" "preview")
      else
        cmd_args+=("pnpm" "run" "dev")
      fi
      ;;`);
  }
  const devArgsBlock = `  case "$variant" in\n${devArgsClauses.join('\n')}\n  esac`;

  const proxyFn =
    id.keepServer || id.keepDesktop || id.keepPortalWeb
      ? `
resolve_web_proxy_target() {
  local variant="\${1:-${fallbackTarget}}"
  local env_dir target=""
  env_dir="$(web_env_dir_for "$variant")"
  ${
    id.keepPortalWeb
      ? `if [[ "$variant" == "portal-web" ]]; then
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
  fi`
      : `target="$(read_env_key_from_file "$env_dir/.env.local" "VITE_PROXY_TARGET")"
  if [[ -z "$target" ]]; then
    target="$(read_env_key_from_file "$env_dir/.env.development" "VITE_PROXY_TARGET")"
  fi`
  }
  printf '%s' "\${target:-http://127.0.0.1:28100}"
}`
      : '';

  return `web_dir_for() {
${caseMapping('$ADMIN_WEB_DIR', '$ADMIN_WEB_VBEN_DIR', '$MP_DIR', '$DESKTOP_DIR', '$PORTAL_WEB_DIR')}
}

web_repo_name_for() {
${caseMapping(id.adminWebRepoName, id.adminWebVbenRepoName, id.mpRepoName, id.desktopRepoName, id.portalWebRepoName)}
}

web_env_dir_for() {
${caseMapping('$ADMIN_WEB_DIR', `$ADMIN_WEB_VBEN_DIR/${id.vbenAppDir}`, '$MP_DIR', '$DESKTOP_DIR', '$PORTAL_WEB_DIR')}
}

web_dist_dir_for() {
${caseMapping('$ADMIN_WEB_DIR/dist', `$ADMIN_WEB_VBEN_DIR/${id.vbenAppDir}/dist`, '$MP_DIR/dist/build/h5', '$DESKTOP_DIR/dist', '$PORTAL_WEB_DIR/build')}
}

web_default_port_for() {
${caseMapping('28000', '28001', '28002', '28003', '28004')}
}

web_state_key_for() {
${caseMapping('admin-web', vbenTarget, 'mp', 'desktop', 'portal-web')}
}

resolve_web_port() {
  local variant="\${1:-${fallbackTarget}}"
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
  ${
    id.keepPortalWeb
      ? `if [[ "$variant" == "portal-web" ]]; then
    p="$(read_env_key_from_file "$env_dir/.env.local" "PORT")"
    [[ -z "$p" ]] && p="$(read_env_key_from_file "$env_dir/.env.local" "VITE_PORT")"
    [[ -z "$p" ]] && p="$(read_env_key_from_file "$env_dir/.env.development" "PORT")"
    [[ -z "$p" ]] && p="$(read_env_key_from_file "$env_dir/.env.development" "VITE_PORT")"
  else
    p="$(read_env_key_from_file "$env_dir/.env.local" "VITE_PORT")"
    if [[ -z "$p" ]]; then
      p="$(read_env_key_from_file "$env_dir/.env.development" "VITE_PORT")"
    fi
  fi`
      : `p="$(read_env_key_from_file "$env_dir/.env.local" "VITE_PORT")"
  if [[ -z "$p" ]]; then
    p="$(read_env_key_from_file "$env_dir/.env.development" "VITE_PORT")"
  fi`
  }
  printf '%s' "\${p:-$default_port}"
}
${proxyFn}

ensure_web_repo() {
  local variant="\${1:-${flags.primaryWebTarget}}"
  local web_dir
  web_dir="$(web_dir_for "$variant")"
  if [[ ! -d "$web_dir" || ! -f "$web_dir/package.json" ]]; then
    log_err "未找到前端工程目录: $web_dir"
    exit 1
  fi
}

read_web_state() {
  local variant="\${1:-${flags.primaryWebTarget}}"
  local key
  key="$(web_state_key_for "$variant")"
  WEB_PID_FILE="$PID_DIR/\${key}.pid"
  WEB_META_FILE="$PID_DIR/\${key}.meta"
  WEB_LOG_FILE="$LOG_DIR/\${key}.log"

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
  local variant="\${1:-${flags.primaryWebTarget}}"
  local key
  key="$(web_state_key_for "$variant")"
  rm -f "$PID_DIR/\${key}.pid" "$PID_DIR/\${key}.meta"
}

write_web_state() {
  local variant="$1" msys_pid="$2" winpid="$3" port_pid="$4" port="$5" mode="$6"
  local key started_at
  key="$(web_state_key_for "$variant")"
  started_at="$(date '+%Y-%m-%d %H:%M:%S')"
  mkdir -p "$PID_DIR"
  printf '%s\\n' "$msys_pid" > "$PID_DIR/\${key}.pid"
  cat > "$PID_DIR/\${key}.meta" <<EOF
PID=$msys_pid
WINPID=$winpid
PORT_PID=$port_pid
PORT=$port
MODE=$mode
LOG_FILE=$LOG_DIR/\${key}.log
STARTED_AT=$started_at
EOF
}

check_web_toolchain() {
  if ! command -v node >/dev/null 2>&1; then
    log_err "未检测到 node 命令，请先安装 Node.js >= 22"
    return 1
  fi
  local node_ver node_major
  node_ver="$(node -v | tr -d '\\r')"
  node_major="\${node_ver#v}"
  node_major="\${node_major%%.*}"
  if [[ "\${node_major:-0}" -lt 22 ]]; then
    log_err "Node.js 版本过低（要求 >= 22，当前: $node_ver）"
    return 1
  fi
  log_ok "Node.js 基线就绪: $node_ver"

  if ! command -v pnpm >/dev/null 2>&1; then
    log_err "未检测到 pnpm 命令，请先安装 pnpm 11+"
    return 1
  fi
  log_ok "pnpm 基线就绪: v$(pnpm -v | tr -d '\\r')"
}

check_web_deps() {
  local variant="\${1:-${flags.primaryWebTarget}}"
  local web_dir
  web_dir="$(web_dir_for "$variant")"
  if [[ ! -d "$web_dir/node_modules" ]]; then
    log_err "未检测到 $web_dir/node_modules，请先进入前端目录执行 pnpm install"
    return 1
  fi
  log_ok "前端依赖已安装 ($variant node_modules)"
}

web_build() {
  local variant="\${1:-${flags.primaryWebTarget}}"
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
      pnpm typecheck && pnpm lint && pnpm test && pnpm build
    ${id.keepDesktop ? `elif [[ "$variant" == "desktop" ]]; then\n      log_info "正在执行 $variant 前端五步质量门禁与构建 (typecheck + lint + test + build + check:ext-prune)..."\n      pnpm typecheck && pnpm lint && pnpm test && pnpm build && pnpm check:ext-prune` : ''}
    else
      log_info "正在执行 $variant 四合一质量门禁与构建 (typecheck + lint + test + build)..."
      pnpm typecheck && pnpm lint && pnpm test && pnpm build
    fi
  else
    log_info "正在构建 $variant 生产产物 (pnpm build)..."
    pnpm build
  fi
  log_ok "$variant 构建完成: $dist_dir"
}

web_check() {
  local variant="\${1:-${flags.primaryWebTarget}}"
  local repo_name env_dir
  repo_name="$(web_repo_name_for "$variant")"
  env_dir="$(web_env_dir_for "$variant")"
  ensure_web_repo "$variant"
  printf "\\n%b=== %s 环境与配置巡检 ===%b\\n" "\${C_BOLD}" "$repo_name" "\${C_RESET}"
  local failed=false

  check_web_toolchain || failed=true
  check_web_deps "$variant" || failed=true

  if [[ -f "$env_dir/.env.local" ]]; then
    log_ok "已检测到本地环境覆写: .env.local"
  elif [[ -f "$env_dir/.env.development" ]]; then
    log_ok "使用默认开发配置: .env.development"
  else
    log_warn "未检测到 .env.development 或 .env.local ($env_dir)"
  fi

  local web_port
  web_port="$(resolve_web_port "$variant")"
  log_info "生效端口: $web_port"

  read_web_state "$variant"
  local port_pids
  port_pids="$(get_port_pids "$web_port" || true)"
  if [[ -n "$port_pids" ]]; then
    if [[ -n "$WEB_STATE_PID" ]] && is_pid_alive "$WEB_STATE_PID" "$WEB_STATE_WINPID"; then
      log_ok "端口 $web_port 由本脚本纳管前端监听中 (PID: $WEB_STATE_PID)"
    else
      log_warn "端口 $web_port 已被外部进程占用 (PID: $(printf '%s' "$port_pids" | tr '\\n' ' '))"
    fi
  else
    log_ok "端口 $web_port 当前空闲可用"
  fi

  [[ "$failed" == "true" ]] && exit 1 || true
}

web_start() {
  local variant="\${1:-${flags.primaryWebTarget}}"
  local web_dir repo_name dist_dir key
  web_dir="$(web_dir_for "$variant")"
  repo_name="$(web_repo_name_for "$variant")"
  dist_dir="$(web_dist_dir_for "$variant")"
  key="$(web_state_key_for "$variant")"

  ensure_web_repo "$variant"
  check_web_toolchain
  check_web_deps "$variant"
  read_web_state "$variant"

  local web_port run_mode="dev"
  web_port="$(resolve_web_port "$variant")"
  [[ "$OPT_PREVIEW" == "true" ]] && run_mode="preview"

  if [[ -n "$WEB_STATE_PID" ]] && is_pid_alive "$WEB_STATE_PID" "$WEB_STATE_WINPID"; then
    local running_port="\${WEB_STATE_PORT:-$web_port}"
    if is_port_listening "$running_port"; then
      log_ok "$repo_name 已在运行中 (PID: $WEB_STATE_PID | Mode: \${WEB_STATE_MODE:-dev} | Port: $running_port)"
      return 0
    fi
  fi

  if [[ -f "$WEB_PID_FILE" || -f "$WEB_META_FILE" ]]; then
    clear_web_state "$variant"
  fi

  local existing_pids
  existing_pids="$(get_port_pids "$web_port" || true)"
  if [[ -n "$existing_pids" ]]; then
    log_err "前端端口 $web_port 已被其他进程占用 (PID: $(printf '%s' "$existing_pids" | tr '\\n' ' '))，请先停止占用进程或改用 --web-port"
    exit 1
  fi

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
  local log_file="$LOG_DIR/\${key}.log"
  local cmd_args=()
${devArgsBlock}

  if [[ "\${#RESOLVED_WEB_ARGS_ARR[@]}" -gt 0 ]]; then
    cmd_args+=("\${RESOLVED_WEB_ARGS_ARR[@]}")
  fi

  log_info "正在启动 $repo_name (Mode: $run_mode | Port: $web_port)..."
  if [[ "$OPT_FG" == "true" ]]; then
    log_info "当前为前台模式，按 Ctrl+C 停止前端服务"
    cd "$web_dir" || exit 1
    exec "\${cmd_args[@]}"
  fi

  (
    cd "$web_dir" || exit 1
    nohup "\${cmd_args[@]}" >> "$log_file" 2>&1 < /dev/null &
    printf '%s' "$!" > "$PID_DIR/.\${key}.spawn.pid"
  )

  local spawned_pid
  spawned_pid="$(cat "$PID_DIR/.\${key}.spawn.pid")"
  rm -f "$PID_DIR/.\${key}.spawn.pid"

  local winpid=""
  if is_windows; then
    winpid="$(get_winpid_for_msys_pid "$spawned_pid" || true)"
  fi

  write_web_state "$variant" "$spawned_pid" "$winpid" "" "$web_port" "$run_mode"

  local default_timeout=30
  [[ "$variant" == "portal-web" ]] && default_timeout=45
  local timeout="\${OPT_START_TIMEOUT:-$default_timeout}" elapsed=0 ready=false
  while [[ "$elapsed" -lt "$timeout" ]]; do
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
    log_err "等待前端端口 $web_port 就绪超时 (\${timeout}s)："
    stop_process_tree "$spawned_pid" "$winpid" "" 5
    clear_web_state "$variant"
    [[ -f "$log_file" ]] && tail -n 30 "$log_file" >&2 || true
    exit 1
  fi

  local port_pid
  port_pid="$(get_port_pids "$web_port" | head -n 1 || true)"
  write_web_state "$variant" "$spawned_pid" "$winpid" "$port_pid" "$web_port" "$run_mode"

  log_ok "$repo_name 启动成功！"
  printf "  - 访问地址: http://localhost:%s\\n" "$web_port"
  printf "  - 运行模式: %s\\n" "$run_mode"
  printf "  - 进程标识: PID=%s%s\\n" "$spawned_pid" "\${port_pid:+ (LISTEN_PID=$port_pid)}"
  printf "  - 日志文件: %s\\n" "$log_file"
}

is_managed_port_alive() {
  local port="$1"
  local expected_pid="\${2:-}"
  [[ -n "$expected_pid" ]] || return 1
  local pids p
  pids="$(get_port_pids "$port" || true)"
  while IFS= read -r p; do
    [[ "$p" == "$expected_pid" ]] && return 0
  done <<< "$pids"
  return 1
}

web_stop() {
  local variant="\${1:-${flags.primaryWebTarget}}"
  local repo_name
  repo_name="$(web_repo_name_for "$variant")"
  read_web_state "$variant"
  local target_port="\${WEB_STATE_PORT:-}"
  [[ -z "$target_port" ]] && target_port="$(resolve_web_port "$variant")"

  if [[ -n "$WEB_STATE_PID" ]] && { is_pid_alive "$WEB_STATE_PID" "$WEB_STATE_WINPID" || is_managed_port_alive "$target_port" "$WEB_STATE_PORT_PID"; }; then
    log_info "正在停止 $repo_name (PID: $WEB_STATE_PID | Port: $target_port)..."
    stop_process_tree "$WEB_STATE_PID" "$WEB_STATE_WINPID" "$WEB_STATE_PORT_PID" "$OPT_STOP_TIMEOUT"
    clear_web_state "$variant"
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
    log_warn "端口 $target_port 被外部进程占用 (PID: $(printf '%s' "$external_pids" | tr '\\n' ' '))；强制清理请加 --force"
    return 0
  fi
  local p
  while IFS= read -r p; do
    [[ -n "$p" ]] || continue
    if is_windows; then
      kill_windows_pid_tree "$p" true
    else
      kill -KILL "$p" 2>/dev/null || true
    fi
  done <<< "$external_pids"
  log_ok "已强制释放前端端口 $target_port"
}

web_status() {
  local variant="\${1:-${flags.primaryWebTarget}}"
  local repo_name
  repo_name="$(web_repo_name_for "$variant")"
  read_web_state "$variant"
  local target_port="\${WEB_STATE_PORT:-}"
  [[ -z "$target_port" ]] && target_port="$(resolve_web_port "$variant")"
  local port_pids
  port_pids="$(get_port_pids "$target_port" || true)"

  printf "\\n%b=== %s Status ===%b\\n" "\${C_BOLD}" "$repo_name" "\${C_RESET}"
  if [[ -n "$WEB_STATE_PID" ]] && { is_pid_alive "$WEB_STATE_PID" "$WEB_STATE_WINPID" || is_managed_port_alive "$target_port" "$WEB_STATE_PORT_PID"; }; then
    printf "%b[RUNNING]%b %s [mode:%s | port:%s | pid:%s]\\n" "\${C_GREEN}" "\${C_RESET}" "$repo_name" "\${WEB_STATE_MODE:-dev}" "$target_port" "$WEB_STATE_PID"
    printf "          url: http://localhost:%s\\n" "$target_port"
    printf "          log: %s\\n" "$WEB_STATE_LOG"
    return 0
  fi
  if [[ -n "$port_pids" ]]; then
    printf "%b[EXTERNAL]%b 端口 %s 被非脚本进程占用 (PID: %s)\\n" "\${C_YELLOW}" "\${C_RESET}" "$target_port" "$(printf '%s' "$port_pids" | tr '\\n' ' ')"
    return 0
  fi
  printf "%b[STOPPED]%b %s 未运行 (默认端口: %s)\\n" "\${C_CYAN}" "\${C_RESET}" "$repo_name" "$target_port"
}

web_logs() {
  local variant="\${1:-${flags.primaryWebTarget}}"
  local key log_file
  key="$(web_state_key_for "$variant")"
  log_file="$LOG_DIR/\${key}.log"
  if [[ ! -f "$log_file" ]]; then
    log_warn "前端日志文件尚不存在: $log_file"
    exit 1
  fi
  if [[ "$OPT_FOLLOW" == "true" ]]; then
    tail -n "$OPT_LINES" -f "$log_file"
  else
    tail -n "$OPT_LINES" "$log_file"
  fi
}`;
}

function renderE2eTestSection(id, flags) {
  if (!flags.hasE2e) return '';
  const ep = id.envPrefix;
  const webTargetNames = [];
  if (id.keepAdminWeb) webTargetNames.push('"admin-web"');
  if (id.keepAdminWebVben) webTargetNames.push(`"${flags.vbenTarget}"`);
  const allowedWebCases = id.keepBothFrontends
    ? 'admin-web|admin-web-vben'
    : flags.primaryWebTarget;

  return `TEST_CLEANUP_MODE=""
TEST_CLEANUP_REGISTERED=false
TEST_STARTED_SERVER_MODE=""
TEST_RESTORE_PREV_MODE=""
TEST_RESTORE_CAPTCHA=""
TEST_RESTORE_TENANT=""
TEST_DETECTED_CAPTCHA=""
TEST_DETECTED_TENANT="false"
TEST_BASE_SERVER_ARGS=""
TEST_BASE_SERVER_ARGS_SET=false
TEST_STARTED_WEB_TARGETS=()

is_managed_server_running() {
  local mode="$1"
  local prefixes=()
  if [[ "$mode" == "cloud" ]]; then
    prefixes=("cloud-gateway" "cloud-auth" "cloud-system")
  else
    prefixes=("server")
  fi
  local prefix pid winpid port_pid
  for prefix in "\${prefixes[@]}"; do
    pid=""; winpid=""; port_pid=""
    [[ -f "$PID_DIR/\${prefix}.pid" ]] && pid="$(tr -d '[:space:]' < "$PID_DIR/\${prefix}.pid" || true)"
    if [[ -f "$PID_DIR/\${prefix}.meta" ]]; then
      winpid="$(meta_get "$PID_DIR/\${prefix}.meta" "WINPID" || true)"
      port_pid="$(meta_get "$PID_DIR/\${prefix}.meta" "PORT_PID" || true)"
    fi
    if is_pid_alive "$pid" "$winpid" || { [[ -n "$port_pid" ]] && is_pid_alive "" "$port_pid"; }; then
      return 0
    fi
  done
  return 1
}

detect_running_server_mode() {
  if is_managed_server_running "$OPT_MODE"; then
    printf '%s' "$OPT_MODE"
  fi
}

probe_server_auth_flags() {
  local api_base="\${1%/}"
  node -e 'fetch(process.argv[1],{signal:AbortSignal.timeout(3000)}).then((r)=>(r.ok?r.json():null)).then((j)=>{if(j&&j.code===200&&j.data&&typeof j.data.enabled==="boolean"&&typeof j.data.tenantEnabled==="boolean"){process.stdout.write(\`\${j.data.enabled}|\${j.data.tenantEnabled}\`);process.exit(0);}process.exit(1);}).catch(()=>process.exit(1));' "\${api_base}/admin/auth/captcha" 2>/dev/null
}

invoke_server_for_mode_with_flags() {
  local target_mode="$1" subcmd="$2" captcha_val="$3" tenant_val="$4"
  local prev_mode="$OPT_MODE" prev_server_args="$OPT_SERVER_ARGS" prev_server_args_set="$OPT_SERVER_ARGS_SET"
  OPT_MODE="$target_mode"
  if [[ "$subcmd" == "stop" ]]; then
    invoke_server stop
    local stop_rc=$?
    OPT_MODE="$prev_mode"
    return "$stop_rc"
  fi
  local flag_args="--${id.configPrefix}.auth.captcha-enabled=\${captcha_val} --${id.configPrefix}.tenant.enabled=\${tenant_val} --ateng.boot.mybatis-plus.tenant.enabled=\${tenant_val}"
  if [[ "$TEST_BASE_SERVER_ARGS_SET" == "true" && -n "$TEST_BASE_SERVER_ARGS" ]]; then
    OPT_SERVER_ARGS="\${TEST_BASE_SERVER_ARGS} \${flag_args}"
  else
    OPT_SERVER_ARGS="$flag_args"
  fi
  OPT_SERVER_ARGS_SET=true
  local rc=0
  ${ep}_AUTH_CAPTCHA_ENABLED="$captcha_val" ${ep}_TENANT_ENABLED="$tenant_val" invoke_server "$subcmd" || rc=$?
  OPT_MODE="$prev_mode"
  OPT_SERVER_ARGS="$prev_server_args"
  OPT_SERVER_ARGS_SET="$prev_server_args_set"
  return "$rc"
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
  local web_targets=()
  [[ "\${#TEST_STARTED_WEB_TARGETS[@]}" -gt 0 ]] && web_targets=("\${TEST_STARTED_WEB_TARGETS[@]}")

  TEST_CLEANUP_MODE=""; TEST_STARTED_SERVER_MODE=""; TEST_RESTORE_PREV_MODE=""; TEST_STARTED_WEB_TARGETS=(); TEST_CLEANUP_REGISTERED=false
  local web_variant
  for web_variant in "\${web_targets[@]}"; do
    web_stop "$web_variant" || true
  done
  case "$srv_cleanup_mode" in
    stop) invoke_server_for_mode_with_flags "\${started_srv_mode:-$OPT_MODE}" stop "" "" || true ;;
    restart)
      OPT_BUILD=false
      invoke_server_for_mode_with_flags "\${started_srv_mode:-$OPT_MODE}" restart "$TEST_RESTORE_CAPTCHA" "$TEST_RESTORE_TENANT" || true
      ;;
  esac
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
  local e2e_dir="$1" srv_port="$2" api_base="$3" desired_captcha="$4" desired_tenant="$5"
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
      log_err "后端端口 $srv_port 已被非脚本纳管进程占用，无法安全切换"
      exit 1
    fi
  fi
  local plan_args=("plan-transition" "--reachable=\${reachable}" "--allow-remote=\${OPT_TEST_ALLOW_REMOTE}" "--target-mode=\${OPT_MODE}")
  [[ -n "$running_mode" ]] && plan_args+=("--running-mode=\${running_mode}")
  [[ -n "$cur_captcha" ]] && plan_args+=("--captcha=\${cur_captcha}")
  [[ -n "$cur_tenant" ]] && plan_args+=("--tenant=\${cur_tenant}")
  [[ -n "$desired_captcha" ]] && plan_args+=("--desired-captcha=\${desired_captcha}")
  [[ -n "$desired_tenant" ]] && plan_args+=("--desired-tenant=\${desired_tenant}")

  local plan_raw action restore_mode stop_prev_mode restore_prev_mode target_captcha target_tenant restore_captcha restore_tenant reason
  plan_raw="$(run_orchestration_cli "$e2e_dir" "\${plan_args[@]}")"
  IFS='|' read -r action restore_mode stop_prev_mode restore_prev_mode target_captcha target_tenant restore_captcha restore_tenant reason <<< "$plan_raw"
  case "$action" in
    error) log_err "\${reason:-后端测试环境前置校验失败}"; exit 1 ;;
    reuse)
      TEST_DETECTED_CAPTCHA="\${cur_captcha:-}"
      TEST_DETECTED_TENANT="\${cur_tenant:-false}"
      ;;
    start)
      if [[ -z "$TEST_CLEANUP_MODE" ]]; then
        TEST_CLEANUP_MODE="$restore_mode"; TEST_STARTED_SERVER_MODE="$OPT_MODE"
        TEST_RESTORE_CAPTCHA="\${restore_captcha:-\${${ep}_AUTH_CAPTCHA_ENABLED:-true}}"
        TEST_RESTORE_TENANT="\${restore_tenant:-\${${ep}_TENANT_ENABLED:-false}}"
        register_test_cleanup_trap
      fi
      invoke_server_for_mode_with_flags "$OPT_MODE" start "$target_captcha" "$target_tenant"
      TEST_DETECTED_CAPTCHA="\${target_captcha:-true}"; TEST_DETECTED_TENANT="\${target_tenant:-false}"
      ;;
    restart)
      if [[ -z "$TEST_CLEANUP_MODE" ]]; then
        TEST_CLEANUP_MODE="$restore_mode"; TEST_STARTED_SERVER_MODE="$OPT_MODE"
        TEST_RESTORE_CAPTCHA="\${restore_captcha:-\${${ep}_AUTH_CAPTCHA_ENABLED:-true}}"
        TEST_RESTORE_TENANT="\${restore_tenant:-\${${ep}_TENANT_ENABLED:-false}}"
        register_test_cleanup_trap
      fi
      invoke_server_for_mode_with_flags "$OPT_MODE" restart "$target_captcha" "$target_tenant"
      TEST_DETECTED_CAPTCHA="\${target_captcha:-true}"; TEST_DETECTED_TENANT="\${target_tenant:-false}"
      ;;
  esac
}

run_playwright_slice() {
  local e2e_dir="$1" label="$2" grep_mode="$3" grep_pattern="$4" strict_tenant="$5"
  local pw_args=()
  if [[ "$grep_mode" == "grep" && -n "$grep_pattern" ]]; then
    pw_args+=("--grep" "$grep_pattern")
  elif [[ "$grep_mode" == "grep-invert" && -n "$grep_pattern" ]]; then
    pw_args+=("--grep-invert" "$grep_pattern")
  fi
  [[ "\${#TRAILING_ARGS[@]}" -gt 0 ]] && pw_args+=("\${TRAILING_ARGS[@]}")
  export E2E_STRICT_TENANT_MODE="$strict_tenant"
  log_info "开始执行 e2e ($label | mode=$OPT_MODE | target=$E2E_WEB_TARGET | api=$E2E_API_BASE_URL)..."
  pnpm --dir "$e2e_dir" exec playwright test "\${pw_args[@]}"
}
${
  id.keepPortalWeb
    ? `
print_portal_test_guidance() {
  log_err "test 子命令不支持直接指定 portal-web，请按需执行门户离线门禁或全栈黑盒验收套件"
  printf "  - 子仓离线四合一门禁: bash ${flags.scriptCmd} build portal-web --with-tests\\n" >&2
  printf "  - 后端与双管理端门户治理验收: bash ${flags.scriptCmd} test all --suite ext-portal\\n" >&2
  printf "  - 全栈真 SSR/SEO 与联动验收: bash ${flags.scriptCmd} test all --suite portal\\n" >&2
  exit 1
}

ensure_test_portal_web_running() {
  local portal_web_port="$1"
  [[ "$OPT_TEST_ALLOW_REMOTE" == "true" ]] && return 0
  if ! is_port_listening "$portal_web_port"; then
    local run_mode="\${E2E_PORTAL_RUN_MODE:-preview}"
    local prev_preview="$OPT_PREVIEW"
    if [[ "$run_mode" == "dev" ]]; then
      OPT_PREVIEW=false
    elif [[ "$run_mode" == "preview" ]]; then
      OPT_PREVIEW=true
    else
      log_err "不支持的 E2E_PORTAL_RUN_MODE 值: $run_mode（仅支持 preview 或 dev）"
      exit 1
    fi
    export PORTAL_CACHE_TTL_MS="\${PORTAL_CACHE_TTL_MS:-0}"
    export API_UPSTREAM="\${API_UPSTREAM:-\${E2E_API_BASE_URL:-http://127.0.0.1:28100}}"
    register_test_cleanup_trap
    TEST_STARTED_WEB_TARGETS+=("portal-web")
    log_info "portal-web 端口 $portal_web_port 未运行，按需以 \${run_mode} 模式临时启动..."
    web_start "portal-web"
    OPT_PREVIEW="$prev_preview"
  fi
}
`
    : ''
}
cmd_test() {
  ${id.keepApp ? 'if [[ "$TARGET" == "app" ]]; then app_reject_lifecycle "test"; fi\n  ' : ''}${id.keepDesktop ? 'if [[ "$TARGET" == "desktop" ]]; then print_desktop_test_guidance; fi\n  ' : ''}${id.keepPortalWeb ? 'if [[ "$TARGET" == "portal-web" ]]; then print_portal_test_guidance; fi\n  ' : ''}if [[ "$TARGET" == "server" ]]; then
    log_err "test 子命令需要面向前端结合测试"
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
  pnpm --dir "$e2e_dir" run typecheck
  if [[ "$OPT_TEST_WITH_UNIT" == "true" ]]; then
    pnpm --dir "$e2e_dir" run test:unit
  fi

  local e2e_web_target="${flags.keepBothFrontends ? 'all' : flags.primaryWebTarget}"
  case "$TARGET" in
    ${allowedWebCases}) e2e_web_target="$TARGET" ;;
  esac
  ${flags.keepBothFrontends ? '[[ "$TARGET" == "all" && "$OPT_TEST_WEB_SET" == "true" ]] && e2e_web_target="$OPT_WEB_VARIANT"' : ''}

  local srv_port
  srv_port="$(resolve_server_port)"
  export E2E_WEB_TARGET="$e2e_web_target"
  ${id.keepAdminWeb ? `export E2E_ADMIN_WEB_URL="\${E2E_ADMIN_WEB_URL:-http://localhost:$(resolve_web_port "admin-web")}"` : ''}
  ${id.keepAdminWebVben ? `export E2E_VBEN_WEB_URL="\${E2E_VBEN_WEB_URL:-http://localhost:$(resolve_web_port "${flags.vbenTarget}")}"` : ''}
  ${id.keepMp ? `export E2E_MP_WEB_URL="\${E2E_MP_WEB_URL:-http://localhost:$(resolve_web_port "mp")}"` : ''}
  ${id.keepPortalWeb ? `export E2E_PORTAL_WEB_URL="\${E2E_PORTAL_WEB_URL:-http://127.0.0.1:$(resolve_web_port "portal-web")}"` : ''}
  export E2E_API_BASE_URL="\${E2E_API_BASE_URL:-http://127.0.0.1:\${srv_port}}"
  ${id.keepCloud ? `export E2E_CLOUD_AUTH_URL="\${E2E_CLOUD_AUTH_URL:-http://127.0.0.1:\${${ep}_AUTH_PORT:-28101}}"\n  export E2E_CLOUD_SYSTEM_URL="\${E2E_CLOUD_SYSTEM_URL:-http://127.0.0.1:\${${ep}_SYSTEM_PORT:-28102}}"` : ''}
  export E2E_ALLOW_REMOTE="$OPT_TEST_ALLOW_REMOTE"
  export E2E_SERVER_MODE="$OPT_MODE"
  [[ -n "$OPT_TEST_BROWSER" ]] && export E2E_BROWSER_CHANNEL="$OPT_TEST_BROWSER"

  TEST_BASE_SERVER_ARGS="$OPT_SERVER_ARGS"
  TEST_BASE_SERVER_ARGS_SET="$OPT_SERVER_ARGS_SET"

  if [[ "$OPT_TEST_ALLOW_REMOTE" != "true" ]]; then
    local wt wport
    for wt in ${webTargetNames.join(' ')}; do
      if [[ "$e2e_web_target" == "all" || "$e2e_web_target" == "$wt" ]]; then
        wport="$(resolve_web_port "$wt")"
        if ! is_port_listening "$wport"; then
          register_test_cleanup_trap
          TEST_STARTED_WEB_TARGETS+=("$wt")
          web_start "$wt"
        fi
      fi
    done
    ${id.keepPortalWeb ? 'if [[ "$OPT_TEST_SUITE" == "portal" ]]; then ensure_test_portal_web_running "$(resolve_web_port "portal-web")"; fi' : ''}
  fi

  local initial_desired_tenant="" initial_desired_captcha=""
  [[ "$OPT_TEST_TENANT" == "true" || "$OPT_TEST_TENANT" == "false" ]] && initial_desired_tenant="$OPT_TEST_TENANT"
  [[ "$OPT_TEST_CAPTCHA" == "true" || "$OPT_TEST_CAPTCHA" == "false" ]] && initial_desired_captcha="$OPT_TEST_CAPTCHA"
  if [[ "$OPT_TEST_TENANT" != "matrix" && "$OPT_TEST_CAPTCHA" != "matrix" ]]; then
    prepare_test_server_flags "$e2e_dir" "$srv_port" "$E2E_API_BASE_URL" "$initial_desired_captcha" "$initial_desired_tenant"
  fi

  local steps_raw
  steps_raw="$(run_orchestration_cli "$e2e_dir" resolve-steps \
    "--suite=\${OPT_TEST_SUITE}" "--tenant-option=\${OPT_TEST_TENANT:-}" \
    "--detected-tenant=\${TEST_DETECTED_TENANT:-false}" "--captcha-option=\${OPT_TEST_CAPTCHA:-}" \
    "--detected-captcha=\${TEST_DETECTED_CAPTCHA:-}" "--server-mode=\${OPT_MODE}")"

  local test_rc=0 step_line step_label grep_mode grep_pattern req_tenant req_captcha strict_flag step_captcha step_tenant
  while IFS= read -r step_line || [[ -n "$step_line" ]]; do
    [[ -n "$step_line" ]] || continue
    IFS=';' read -r step_label grep_mode grep_pattern req_tenant req_captcha <<< "$step_line"
    step_captcha="\${req_captcha:-$initial_desired_captcha}"
    step_tenant="\${req_tenant:-$initial_desired_tenant}"
    if [[ "$OPT_TEST_TENANT" == "matrix" || "$OPT_TEST_CAPTCHA" == "matrix" ]] && [[ -n "$step_captcha" || -n "$step_tenant" ]]; then
      prepare_test_server_flags "$e2e_dir" "$srv_port" "$E2E_API_BASE_URL" "$step_captcha" "$step_tenant"
    fi
    strict_flag="false"
    [[ "$OPT_TEST_SUITE" == "tenant" || "$OPT_TEST_TENANT" == "matrix" ]] && strict_flag="true"
    run_playwright_slice "$e2e_dir" "$step_label" "$grep_mode" "$grep_pattern" "$strict_flag" || { test_rc=$?; break; }
  done <<< "$steps_raw"

  cleanup_test_server_state
  trap - EXIT INT TERM
  return "$test_rc"
}`;
}

function renderDesktopRuntimeSection(id, flags) {
  if (!id.keepDesktop) return '';
  const { scriptCmd, hasE2e } = flags;
  const repoName = id.desktopRepoName;
  const srvPortExpr = id.keepServer ? '$(resolve_server_port)' : '28100';
  const e2eHintLine = hasE2e
    ? `  printf "  - 全栈桌面协议双态验收（零启动 28003 / 零桌面 GUI）: bash ${scriptCmd} test all --suite desktop\\n" >&2\n`
    : '';

  return `ensure_desktop_repo() {
  if [[ ! -d "$DESKTOP_DIR" || ! -f "$DESKTOP_DIR/package.json" || ! -f "$DESKTOP_DIR/src-tauri/Cargo.toml" || ! -f "$DESKTOP_DIR/src-tauri/tauri.conf.json" ]]; then
    log_err "未找到完整的桌面端工程目录: $DESKTOP_DIR（需含 package.json 与 src-tauri/{Cargo.toml,tauri.conf.json}）"
    exit 1
  fi
}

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
  for vswhere_bin in \\
    "/c/Program Files (x86)/Microsoft Visual Studio/Installer/vswhere.exe" \\
    "/c/Program Files/Microsoft Visual Studio/Installer/vswhere.exe"; do
    if [[ -x "$vswhere_bin" ]]; then
      vs_install="$("$vswhere_bin" -latest -products '*' -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath 2>/dev/null | tr -d '\\r' || true)"
      if [[ -n "$vs_install" ]]; then
        return 0
      fi
    fi
  done
  local cl_path=""
  for cl_path in \\
    "/c/Program Files/Microsoft Visual Studio/"*/*"/VC/Tools/MSVC/"*"/bin/"*/*/cl.exe \\
    "/c/Program Files (x86)/Microsoft Visual Studio/"*/*"/VC/Tools/MSVC/"*"/bin/"*/*/cl.exe; do
    if [[ -f "$cl_path" ]]; then
      return 0
    fi
  done
  return 1
}

print_windows_msvc_guidance() {
  printf "  Windows 编译 Rust/Tauri 原生目标需要 Visual Studio C++ Build Tools (MSVC cl.exe / link.exe 与 Windows SDK)：\\n" >&2
  printf "  - 推荐一键安装: winget install Microsoft.VisualStudio.2022.BuildTools --override \\"--wait --passive --add Microsoft.VisualStudio.Workload.VCTools --includeRecommended\\"\\n" >&2
  printf "  - 无 MSVC 环境下仍可执行纯前端流程: bash ${scriptCmd} start desktop | bash ${scriptCmd} build desktop --frontend-only\\n" >&2
}

print_desktop_test_guidance() {
  log_err "${repoName} 遵循零 OS GUI WebDriver 红线，不支持直接运行 ${scriptCmd} test desktop"
  printf "  - 前端 5 步离线门禁: bash ${scriptCmd} build desktop --frontend-only\\n" >&2
  printf "  - 完整 8 步离线门禁（前端 5 步 + Rust 3 步）: bash ${scriptCmd} build desktop\\n" >&2
${e2eHintLine}  printf "  - 本地预览 / 原生窗口调试: bash ${scriptCmd} start desktop | bash ${scriptCmd} start desktop --native\\n" >&2
  exit 1
}

desktop_check() {
  local allow_missing_rust="\${1:-false}"
  ensure_desktop_repo
  printf "\\n%b=== ${repoName} 双态桌面工程环境巡检 ===%b\\n" "\${C_BOLD}" "\${C_RESET}"
  log_ok "工程骨架完整: package.json + src-tauri/{Cargo.toml,tauri.conf.json}"

  local failed=false missing_rust=false
  check_web_toolchain || failed=true
  check_web_deps "desktop" || failed=true

  if [[ -f "$DESKTOP_DIR/.env.local" ]]; then
    log_ok "已检测到本地环境覆写: .env.local"
  elif [[ -f "$DESKTOP_DIR/.env.development" ]]; then
    log_ok "使用默认开发配置: .env.development"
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
      log_warn "端口 $desktop_port 已被外部进程占用 (PID: $(printf '%s' "$port_pids" | tr '\\n' ' '))"
    fi
  else
    log_ok "端口 $desktop_port 当前空闲可用"
  fi

  if command -v rustc >/dev/null 2>&1; then
    log_ok "Rust 编译器就绪: $(rustc --version 2>/dev/null | head -n 1 | tr -d '\\r')"
  else
    missing_rust=true
    if [[ "$allow_missing_rust" == "true" ]]; then
      log_warn "未检测到 rustc 命令（check all 仅告警放行；如需原生窗口或 Rust 门禁请安装 Rust）"
    else
      log_err "未检测到 rustc 命令，请先安装 Rust 工具链 (https://rustup.rs)"
    fi
  fi

  if command -v cargo >/dev/null 2>&1; then
    log_ok "Cargo 包管理器就绪: $(cargo --version 2>/dev/null | head -n 1 | tr -d '\\r')"
  else
    missing_rust=true
    if [[ "$allow_missing_rust" == "true" ]]; then
      log_warn "未检测到 cargo 命令（check all 仅告警放行；如需原生窗口或 Rust 门禁请安装 Rust）"
    else
      log_err "未检测到 cargo 命令，请先安装 Rust 工具链 (https://rustup.rs)"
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

  [[ "$failed" == "true" ]] && return 1
  [[ "$missing_rust" == "true" && "$allow_missing_rust" != "true" ]] && return 1
  return 0
}

desktop_build() {
  ensure_desktop_repo
  check_web_toolchain
  check_web_deps "desktop"

  cd "$DESKTOP_DIR" || exit 1
  local total_steps="8"
  [[ "$OPT_FRONTEND_ONLY" == "true" ]] && total_steps="5"

  log_info "[desktop 1/\${total_steps}] 正在执行 TypeScript 静态类型检查 (pnpm typecheck)..."
  pnpm typecheck
  log_info "[desktop 2/\${total_steps}] 正在执行 ESLint 规范检查 (pnpm lint)..."
  pnpm lint
  log_info "[desktop 3/\${total_steps}] 正在执行前端单元测试 (pnpm test)..."
  pnpm test
  log_info "[desktop 4/\${total_steps}] 正在构建前端静态产物 (pnpm build)..."
  pnpm build
  log_info "[desktop 5/\${total_steps}] 正在执行桌面扩展真裁剪守卫 (pnpm check:ext-prune)..."
  pnpm check:ext-prune

  if [[ "$OPT_FRONTEND_ONLY" == "true" ]]; then
    log_ok "${repoName} 前端 5 步离线门禁全部通过（已按 --frontend-only 跳过 Rust 与原生打包）"
    return 0
  fi

  if ! command -v cargo >/dev/null 2>&1 || ! command -v rustc >/dev/null 2>&1; then
    log_err "未检测到 rustc/cargo 工具链，无法执行 Rust 离线门禁；请安装 Rust 或追加 --frontend-only"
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

  if [[ "$OPT_BUNDLE" == "true" ]]; then
    log_info "[desktop bundle] 正在构建跨平台原生桌面安装包 (pnpm tauri build)..."
    pnpm tauri build
    log_ok "${repoName} 8 步离线门禁与原生安装包构建完成: $DESKTOP_DIR/src-tauri/target/release/bundle"
  else
    log_ok "${repoName} 8 步离线全量门禁全部通过"
  fi
}

desktop_status() {
  local srv_port="${srvPortExpr}"
  if [[ ! -d "$DESKTOP_DIR" || ! -f "$DESKTOP_DIR/package.json" ]]; then
    printf "\\n%b=== ${repoName} Status ===%b\\n" "\${C_BOLD}" "\${C_RESET}"
    printf "%b[MISSING]%b ${repoName} 尚未就绪\\n" "\${C_YELLOW}" "\${C_RESET}"
    return 0
  fi

  web_status "desktop"

  local rust_state="Rust工具链未安装"
  if command -v rustc >/dev/null 2>&1 && command -v cargo >/dev/null 2>&1; then
    rust_state="$(rustc --version 2>/dev/null | head -n 1 | tr -d '\\r')"
    [[ -z "$rust_state" ]] && rust_state="Rust已就绪"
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
  printf "%b[DESKTOP]%b toolchain: %s | %s%s\\n" "\${C_CYAN}" "\${C_RESET}" "$rust_state" "$deps_state" "$msvc_suffix"
  printf "          suggest api: http://127.0.0.1:%s | native: bash ${scriptCmd} start desktop --native\\n" "$srv_port"
}

desktop_start() {
  ensure_desktop_repo
  if [[ "$OPT_NATIVE" == "true" ]]; then
    check_web_toolchain
    check_web_deps "desktop"
    if ! command -v cargo >/dev/null 2>&1 || ! command -v rustc >/dev/null 2>&1; then
      log_err "启动 Tauri 原生桌面窗口需要本机安装 rustc 与 cargo (https://rustup.rs)"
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
      log_err "桌面默认开发端口 \${dev_port} 已被占用 (PID: $(printf '%s' "$existing_pids" | tr '\\n' ' '))，请先停止占用进程"
      exit 1
    fi
    log_info "正在前台启动 ${repoName} 原生桌面开发窗口 (pnpm tauri dev | 端口: \${dev_port}，按 Ctrl+C 退出)..."
    cd "$DESKTOP_DIR" || exit 1
    if [[ "\${#TRAILING_ARGS[@]}" -gt 0 ]]; then
      exec pnpm tauri dev "\${TRAILING_ARGS[@]}"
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
}`;
}

/**
 * 生成按当前所选技术栈精确裁剪后的全栈运行时控制脚本（替代 solid.sh / <slug>.sh）。
 *
 * @param {object} id 派生标识对象
 * @returns {string} Bash 脚本完整内容
 */
export function renderWorkspaceRuntimeSh(id) {
  const isFull = id.mode === 'full';
  const ep = id.envPrefix;
  const scriptCmd = isFull ? `scripts/${id.artifactPrefix}.sh` : 'scripts/solid.sh';
  const hasAnyAdminWeb = id.keepAdminWeb || id.keepAdminWebVben;
  const hasAnyWeb = hasAnyAdminWeb || id.keepMp || id.keepPortalWeb;
  const hasAnyWebRuntime = hasAnyWeb || id.keepDesktop;
  const vbenTarget = isFull && !id.keepAdminWeb ? 'admin-web' : 'admin-web-vben';
  const primaryWebTarget = id.keepAdminWeb
    ? 'admin-web'
    : id.keepAdminWebVben
      ? vbenTarget
      : id.keepMp
        ? 'mp'
        : id.keepPortalWeb
          ? 'portal-web'
          : '';
  const hasE2e = Boolean(id.keepE2e && id.keepServer && hasAnyAdminWeb);

  const flags = {
    scriptCmd,
    hasAnyAdminWeb,
    hasAnyWeb,
    hasAnyWebRuntime,
    vbenTarget,
    primaryWebTarget,
    hasE2e,
  };

  const pathVars = [];
  if (id.keepServer) {
    pathVars.push(`SERVER_DIR="$ROOT_DIR/${id.serverRepoName}"`);
    if (id.keepMonolith) pathVars.push('SERVER_SCRIPT="$SERVER_DIR/scripts/server.sh"');
    if (id.keepCloud) pathVars.push('CLOUD_SCRIPT="$SERVER_DIR/scripts/cloud.sh"');
  }
  if (id.keepAdminWeb) pathVars.push(`ADMIN_WEB_DIR="$ROOT_DIR/${id.adminWebRepoName}"`);
  if (id.keepAdminWebVben) pathVars.push(`ADMIN_WEB_VBEN_DIR="$ROOT_DIR/${id.adminWebVbenRepoName}"`);
  if (id.keepMp) pathVars.push(`MP_DIR="$ROOT_DIR/${id.mpRepoName}"`);
  if (id.keepApp) pathVars.push(`APP_DIR="$ROOT_DIR/${id.appRepoName}"`);
  if (id.keepDesktop) pathVars.push(`DESKTOP_DIR="$ROOT_DIR/${id.desktopRepoName}"`);
  if (id.keepPortalWeb) pathVars.push(`PORTAL_WEB_DIR="$ROOT_DIR/${id.portalWebRepoName}"`);

  const optModeInit =
    id.serverMode === 'cloud'
      ? 'OPT_MODE="cloud"'
      : id.serverMode === 'monolith'
        ? 'OPT_MODE="monolith"'
        : `OPT_MODE="\${${ep}_SERVER_MODE:-monolith}"`;

  const helpContent = renderHelpText(id, flags).trimEnd();
  const webCaseList = [];
  if (id.keepAdminWeb) webCaseList.push('admin-web');
  if (id.keepAdminWebVben) webCaseList.push(vbenTarget);
  if (id.keepMp) webCaseList.push('mp');
  if (id.keepPortalWeb) webCaseList.push('portal-web');
  const webCasesPattern = webCaseList.join('|');
  const webArgCasesList = [...webCaseList, ...(id.keepDesktop ? ['desktop'] : [])];
  const webArgCasesExpr = webArgCasesList.map(t => `"$TARGET" == "${t}"`).join(' || ');

  const normalizeBranches = ['    all) printf \'all\' ;;'];
  if (id.keepServer) normalizeBranches.push('    server|srv|backend) printf \'server\' ;;');
  if (id.keepBothFrontends) {
    normalizeBranches.push("    admin-web|web|admin|frontend) printf 'admin-web' ;;");
    normalizeBranches.push("    admin-web-vben|vben|web-vben) printf 'admin-web-vben' ;;");
  } else if (hasAnyAdminWeb) {
    normalizeBranches.push(`    admin-web|web|admin|frontend|admin-web-vben|vben|web-vben) printf '${id.keepAdminWeb ? 'admin-web' : vbenTarget}' ;;`);
  }
  if (id.keepMp) {
    normalizeBranches.push("    mp|mini-program) printf 'mp' ;;");
  }
  if (id.keepApp) {
    normalizeBranches.push("    app|flutter|native-app) printf 'app' ;;");
  }
  if (id.keepDesktop) {
    normalizeBranches.push("    desktop|tauri) printf 'desktop' ;;");
  }
  if (id.keepPortalWeb) {
    normalizeBranches.push("    portal-web|portal) printf 'portal-web' ;;");
  }

  const targetAcceptTokens = ['all'];
  if (id.keepServer) targetAcceptTokens.push('server', 'srv', 'backend');
  if (hasAnyAdminWeb) targetAcceptTokens.push('admin-web', 'web', 'admin', 'frontend', 'admin-web-vben', 'vben', 'web-vben');
  if (id.keepMp) targetAcceptTokens.push('mp', 'mini-program');
  if (id.keepApp) targetAcceptTokens.push('app', 'flutter', 'native-app');
  if (id.keepDesktop) targetAcceptTokens.push('desktop', 'tauri');
  if (id.keepPortalWeb) targetAcceptTokens.push('portal-web', 'portal');

  const logEntriesBuilder = [];
  if (id.keepServer) {
    if (id.serverMode === 'cloud' || id.serverMode === 'both') {
      logEntriesBuilder.push(`  if [[ "$OPT_MODE" == "cloud" ]]; then
    local shell srv_log shell_color_val
    for shell in system auth gateway; do
      srv_log="$LOG_DIR/cloud-\${shell}.log"
      [[ "$OPT_ERROR_LOG" == "true" && -f "$LOG_DIR/${id.moduleNames.cloud}-\${shell}-error.log" ]] && srv_log="$LOG_DIR/${id.moduleNames.cloud}-\${shell}-error.log"
      if [[ -f "$srv_log" ]]; then
        case "$shell" in
          system) shell_color_val="\${C_CYAN}" ;;
          auth) shell_color_val="\${C_YELLOW}" ;;
          gateway) shell_color_val="\${C_CYAN}" ;;
        esac
        available_tags+=("cloud-\${shell}"); available_files+=("$srv_log"); available_colors+=("$shell_color_val")
      fi
    done
  fi`);
    }
    if (id.serverMode === 'monolith' || id.serverMode === 'both') {
      logEntriesBuilder.push(`  if [[ "$OPT_MODE" != "cloud" ]]; then
    local srv_log="$LOG_DIR/server.log"
    [[ "$OPT_ERROR_LOG" == "true" && -f "$LOG_DIR/${id.serverRepoName}-error.log" ]] && srv_log="$LOG_DIR/${id.serverRepoName}-error.log"
    if [[ -f "$srv_log" ]]; then
      available_tags+=("server"); available_files+=("$srv_log"); available_colors+=("\${C_CYAN}")
    fi
  fi`);
    }
  }
  if (id.keepAdminWeb) {
    logEntriesBuilder.push(`  if [[ -f "$LOG_DIR/admin-web.log" ]]; then
    available_tags+=("admin-web"); available_files+=("$LOG_DIR/admin-web.log"); available_colors+=("\${C_GREEN}")
  fi`);
  }
  if (id.keepAdminWebVben) {
    logEntriesBuilder.push(`  if [[ -f "$LOG_DIR/${vbenTarget}.log" ]]; then
    available_tags+=("${vbenTarget}"); available_files+=("$LOG_DIR/${vbenTarget}.log"); available_colors+=("\${C_GREEN}")
  fi`);
  }
  if (id.keepMp) {
    logEntriesBuilder.push(`  if [[ -f "$LOG_DIR/mp.log" ]]; then
    available_tags+=("mp"); available_files+=("$LOG_DIR/mp.log"); available_colors+=("\${C_GREEN}")
  fi`);
  }
  if (id.keepDesktop) {
    logEntriesBuilder.push(`  if [[ -f "$LOG_DIR/desktop.log" ]]; then
    available_tags+=("desktop"); available_files+=("$LOG_DIR/desktop.log"); available_colors+=("\${C_GREEN}")
  fi`);
  }
  if (id.keepPortalWeb) {
    logEntriesBuilder.push(`  if [[ -f "$LOG_DIR/portal-web.log" ]]; then
    available_tags+=("portal-web"); available_files+=("$LOG_DIR/portal-web.log"); available_colors+=("\${C_GREEN}")
  fi`);
  }

  const startAllBody = [];
  if (id.keepServer && hasAnyWeb) {
    startAllBody.push('      warn_proxy_port_mismatch "$OPT_WEB_VARIANT"');
    startAllBody.push('      invoke_server start');
    startAllBody.push('      web_start "$OPT_WEB_VARIANT"');
    startAllBody.push('      printf "\\n%b全栈联调环境已就绪！%b\\n" "${C_BOLD}" "${C_RESET}"');
    startAllBody.push('      printf "  - 前端访问入口 (%s): http://localhost:%s\\n" "$OPT_WEB_VARIANT" "$(resolve_web_port "$OPT_WEB_VARIANT")"');
    startAllBody.push('      printf "  - 后端服务入口: http://127.0.0.1:%s\\n" "$(resolve_server_port)"');
  } else if (id.keepServer) {
    startAllBody.push('      invoke_server start');
  } else if (hasAnyWeb) {
    startAllBody.push('      web_start "$OPT_WEB_VARIANT"');
  } else if (id.keepDesktop) {
    startAllBody.push('      desktop_start');
  }

  const stopAllBody = [];
  if (id.keepAdminWeb) stopAllBody.push('      [[ -d "$ADMIN_WEB_DIR" ]] && web_stop "admin-web" || true');
  if (id.keepAdminWebVben) {
    stopAllBody.push(
      `      { [[ -d "$ADMIN_WEB_VBEN_DIR" ]] || [[ -f "$PID_DIR/${vbenTarget}.pid" ]]; } && web_stop "${vbenTarget}" || true`,
    );
  }
  if (id.keepMp) {
    stopAllBody.push('      { [[ -d "$MP_DIR" ]] || [[ -f "$PID_DIR/mp.pid" ]]; } && web_stop "mp" || true');
  }
  if (id.keepDesktop) {
    stopAllBody.push('      [[ -f "$PID_DIR/desktop.pid" ]] && desktop_stop || true');
  }
  if (id.keepPortalWeb) {
    stopAllBody.push('      { [[ -d "$PORTAL_WEB_DIR" ]] || [[ -f "$PID_DIR/portal-web.pid" ]]; } && web_stop "portal-web" || true');
  }
  if (id.keepServer) stopAllBody.push('      [[ -f "$(active_server_script)" ]] && invoke_server stop || true');

  const statusAllBody = [];
  if (id.keepServer) {
    statusAllBody.push(`      if [[ -f "$(active_server_script)" ]]; then
        invoke_server status
      else
        log_warn "${id.serverRepoName} 管理脚本缺失"
      fi`);
  }
  if (id.keepAdminWeb) {
    statusAllBody.push(`      if [[ -d "$ADMIN_WEB_DIR" ]]; then
        web_status "admin-web"
      else
        log_warn "${id.adminWebRepoName} 尚未就绪"
      fi`);
  }
  if (id.keepAdminWebVben) {
    statusAllBody.push(`      if [[ -d "$ADMIN_WEB_VBEN_DIR" ]]; then
        web_status "${vbenTarget}"
      else
        log_warn "${id.adminWebVbenRepoName} 尚未就绪"
      fi`);
  }
  if (id.keepMp) {
    statusAllBody.push(`      if [[ -d "$MP_DIR" ]]; then
        web_status "mp"
      else
        log_warn "${id.mpRepoName} 尚未就绪"
      fi`);
  }
  if (id.keepApp) {
    statusAllBody.push(`      if [[ -d "$APP_DIR" ]]; then
        app_status
      fi`);
  }
  if (id.keepDesktop) {
    statusAllBody.push(`      if [[ -d "$DESKTOP_DIR" ]]; then
        desktop_status
      fi`);
  }
  if (id.keepPortalWeb) {
    statusAllBody.push(`      if [[ -d "$PORTAL_WEB_DIR" ]]; then
        web_status "portal-web"
      else
        log_warn "${id.portalWebRepoName} 尚未就绪"
      fi`);
  }

  const buildAllBody = [];
  if (id.keepServer) buildAllBody.push('      invoke_server build');
  if (hasAnyWeb) buildAllBody.push('      web_build "$OPT_WEB_VARIANT"');
  if (!id.keepServer && !hasAnyWeb && id.keepDesktop) buildAllBody.push('      desktop_build');

  const checkAllBody = ['      local check_ok=true'];
  if (id.keepServer) checkAllBody.push('      invoke_server check || check_ok=false');
  if (id.keepAdminWeb) checkAllBody.push('      web_check "admin-web" || check_ok=false');
  if (id.keepAdminWebVben) checkAllBody.push(`      web_check "${vbenTarget}" || check_ok=false`);
  if (id.keepMp) checkAllBody.push('      web_check "mp" || check_ok=false');
  if (id.keepApp) checkAllBody.push('      if [[ -d "$APP_DIR" ]]; then app_check "true" || true; fi');
  if (id.keepDesktop) checkAllBody.push('      if [[ -d "$DESKTOP_DIR" ]]; then desktop_check "true" || check_ok=false; fi');
  if (id.keepPortalWeb) checkAllBody.push('      web_check "portal-web" || check_ok=false');
  checkAllBody.push('      [[ "$check_ok" == "true" ]] || exit 1');

  const proxyWarningHelper =
    id.keepServer && hasAnyWeb
      ? `warn_proxy_port_mismatch() {
  local variant="\${1:-${primaryWebTarget}}"
  local srv_port proxy_target proxy_port env_dir
  srv_port="$(resolve_server_port)"
  proxy_target="$(resolve_web_proxy_target "$variant")"
  env_dir="$(web_env_dir_for "$variant")"
  if [[ "$proxy_target" =~ :([0-9]+)(/.*)?$ ]]; then
    proxy_port="\${BASH_REMATCH[1]}"
    if [[ "$proxy_port" != "$srv_port" ]]; then
      log_warn "当前后端端口 ($srv_port) 与前端代理 VITE_PROXY_TARGET ($proxy_target) 端口不一致，请检查 $env_dir/.env.local"
    fi
  fi
}`
      : '';

  const eqPatterns = [
    '--port=*',
    '--timeout=*',
    '--stop-timeout=*',
    '-n=*',
    '--lines=*',
  ];
  if (id.serverMode === 'both') eqPatterns.push('-m=*', '--mode=*');
  if (id.keepBothFrontends) eqPatterns.push('--web=*');
  if (id.keepServer) {
    eqPatterns.push('-p=*', '--profile=*', '--env-file=*', '--jvm-opts=*', '--server-args=*');
    if (id.keepMonolith) eqPatterns.push('--server-port=*', '--jar=*');
  }
  if (hasAnyWebRuntime) eqPatterns.push('--web-port=*', '--web-args=*');
  if (hasE2e) eqPatterns.push('--browser=*', '--captcha=*', '--tenant=*', '--suite=*');

  const optCaseClauses = [];
  if (id.serverMode === 'both') {
    optCaseClauses.push(`      -m|--mode)
        [[ "$#" -ge 2 ]] || { log_err "$1 缺少参数"; exit 1; }
        OPT_MODE="$2"; OPT_MODE_SET=true; shift 2 ;;`);
  }
  if (id.keepBothFrontends) {
    optCaseClauses.push(`      --web)
        [[ "$#" -ge 2 ]] || { log_err "$1 缺少参数"; exit 1; }
        OPT_WEB_VARIANT="$2"; OPT_TEST_WEB_SET=true; shift 2 ;;`);
  }
  if (id.keepServer) {
    optCaseClauses.push(`      -p|--profile)
        [[ "$#" -ge 2 ]] || { log_err "$1 缺少参数"; exit 1; }
        OPT_PROFILE="$2"; shift 2 ;;`);
    if (id.keepMonolith) {
      optCaseClauses.push(`      --server-port)
        [[ "$#" -ge 2 ]] || { log_err "$1 缺少参数"; exit 1; }
        OPT_SERVER_PORT="$2"; is_positive_int "$OPT_SERVER_PORT" || { log_err "--server-port 必须为正整数"; exit 1; }
        OPT_SERVER_PORT_SET=true; shift 2 ;;
      --jar)
        [[ "$#" -ge 2 ]] || { log_err "$1 缺少参数"; exit 1; }
        OPT_JAR="$2"; OPT_JAR_SET=true; shift 2 ;;`);
    }
    optCaseClauses.push(`      --env-file)
        [[ "$#" -ge 2 ]] || { log_err "$1 缺少参数"; exit 1; }
        OPT_ENV_FILE="$2"; shift 2 ;;
      --jvm-opts)
        [[ "$#" -ge 2 ]] || { log_err "$1 缺少参数"; exit 1; }
        OPT_JVM_OPTS="$2"; OPT_JVM_OPTS_SET=true; shift 2 ;;
      --server-args)
        [[ "$#" -ge 2 ]] || { log_err "$1 缺少参数"; exit 1; }
        OPT_SERVER_ARGS="$2"; OPT_SERVER_ARGS_SET=true; shift 2 ;;
      --clean) OPT_CLEAN=true; shift ;;
      --skip-env-check) OPT_SKIP_ENV_CHECK=true; shift ;;
      --error) OPT_ERROR_LOG=true; shift ;;`);
  }
  if (hasAnyWebRuntime) {
    optCaseClauses.push(`      --web-port)
        [[ "$#" -ge 2 ]] || { log_err "$1 缺少参数"; exit 1; }
        OPT_WEB_PORT="$2"; is_positive_int "$OPT_WEB_PORT" || { log_err "--web-port 必须为正整数"; exit 1; }
        shift 2 ;;
      --web-args)
        [[ "$#" -ge 2 ]] || { log_err "$1 缺少参数"; exit 1; }
        OPT_WEB_ARGS="$2"; OPT_WEB_ARGS_SET=true; shift 2 ;;
      --preview) OPT_PREVIEW=true; shift ;;`);
  }
  if (id.keepApp) {
    optCaseClauses.push('      --apk) OPT_APK=true; shift ;;');
  }
  if (id.keepDesktop) {
    optCaseClauses.push(`      --native|--tauri) OPT_NATIVE=true; shift ;;
      --bundle) OPT_BUNDLE=true; shift ;;
      --frontend-only) OPT_FRONTEND_ONLY=true; shift ;;`);
  }
  if (hasE2e) {
    optCaseClauses.push(`      --smoke) OPT_TEST_SMOKE=true; shift ;;
      --with-unit) OPT_TEST_WITH_UNIT=true; shift ;;
      --allow-remote) OPT_TEST_ALLOW_REMOTE=true; shift ;;
      --browser)
        [[ "$#" -ge 2 ]] || { log_err "$1 缺少参数"; exit 1; }
        OPT_TEST_BROWSER="$2"; shift 2 ;;
      --captcha)
        [[ "$#" -ge 2 ]] || { log_err "$1 缺少参数"; exit 1; }
        OPT_TEST_CAPTCHA="$2"; OPT_TEST_CAPTCHA_SET=true; shift 2 ;;
      --tenant)
        [[ "$#" -ge 2 ]] || { log_err "$1 缺少参数"; exit 1; }
        OPT_TEST_TENANT="$2"; OPT_TEST_TENANT_SET=true; shift 2 ;;
      --suite)
        [[ "$#" -ge 2 ]] || { log_err "$1 缺少参数"; exit 1; }
        OPT_TEST_SUITE="$2"; OPT_TEST_SUITE_SET=true; shift 2 ;;`);
  }

  return `#!/usr/bin/env bash
# ==============================================================================
# ${id.projectSlug} 聚合工作区运行时管理脚本（按已选技术栈裁剪生成）
#
# @author ${id.options.replaceAuthor ? id.authorName : 'Ateng'}
# @since 2026-12-02
# ==============================================================================

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "\${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"

${pathVars.join('\n')}

LOG_DIR="\${${ep}_LOG_DIR:-$ROOT_DIR/logs}"
PID_DIR="\${${ep}_PID_DIR:-$ROOT_DIR/tmp/run}"

ACTION=""
TARGET=""

${optModeInit}
OPT_MODE_SET=false
OPT_WEB_VARIANT="\${${ep}_WEB_TARGET:-${primaryWebTarget}}"
OPT_PROFILE="\${SPRING_PROFILES_ACTIVE:-dev}"
OPT_SERVER_PORT=""
OPT_SERVER_PORT_SET=false
OPT_WEB_PORT=""
OPT_SINGLE_PORT=""
OPT_SINGLE_PORT_SET=false
OPT_ENV_FILE=""
OPT_JAR="\${APP_JAR:-}"
OPT_JAR_SET=false
OPT_JVM_OPTS="\${JAVA_OPTS:-}"
OPT_JVM_OPTS_SET=false
OPT_SERVER_ARGS="\${${ep}_APP_ARGS:-}"
OPT_SERVER_ARGS_SET=false
OPT_WEB_ARGS="\${${ep}_WEB_ARGS:-}"
OPT_WEB_ARGS_SET=false
TRAILING_ARGS=()
RESOLVED_WEB_ARGS_ARR=()
LOG_STREAM_PIDS=()
LOG_STREAM_WINPIDS=()
OPT_BUILD=false
OPT_APK=false
${id.keepDesktop ? 'OPT_NATIVE=false\nOPT_BUNDLE=false\nOPT_FRONTEND_ONLY=false\n' : ''}OPT_CLEAN=false
OPT_WITH_TESTS=false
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
  C_RESET="\\033[0m"; C_BOLD="\\033[1m"; C_GREEN="\\033[32m"; C_YELLOW="\\033[33m"; C_RED="\\033[31m"; C_CYAN="\\033[36m"
else
  C_RESET=""; C_BOLD=""; C_GREEN=""; C_YELLOW=""; C_RED=""; C_CYAN=""
fi

log_info() { printf "%b[INFO]%b %s\\n" "\${C_CYAN}" "\${C_RESET}" "$1"; }
log_ok() { printf "%b[OK]%b %s\\n" "\${C_GREEN}" "\${C_RESET}" "$1"; }
log_warn() { printf "%b[WARN]%b %s\\n" "\${C_YELLOW}" "\${C_RESET}" "$1" >&2; }
log_err() { printf "%b[ERROR]%b %s\\n" "\${C_RED}" "\${C_RESET}" "$1" >&2; }

show_help() {
  cat <<'EOF'
${helpContent}
EOF
}

${renderProcessPlatformHelpers()}

validate_runtime_args() {
  ${
    id.keepBothFrontends
      ? `case "$OPT_WEB_VARIANT" in
    admin-web|web|admin|frontend) OPT_WEB_VARIANT="admin-web" ;;
    admin-web-vben|vben|web-vben) OPT_WEB_VARIANT="admin-web-vben" ;;
    *) log_err "不支持的前端路线: $OPT_WEB_VARIANT"; exit 1 ;;
  esac`
      : hasAnyWeb
        ? `OPT_WEB_VARIANT="${primaryWebTarget}"`
        : ''
  }

  ${
    id.keepServer
      ? `if [[ "$OPT_MODE" != "monolith" && "$OPT_MODE" != "cloud" ]]; then
    log_err "不支持的后端模式: $OPT_MODE"
    exit 1
  fi
  if [[ "$OPT_MODE" == "cloud" && ( "$TARGET" == "all" || "$TARGET" == "server" ) ]]; then
    [[ "$OPT_SERVER_PORT_SET" == "true" ]] && { log_err "cloud 模式下不支持 --server-port，请直接调用 ${id.serverRepoName}/scripts/cloud.sh"; exit 1; }
    [[ "$TARGET" == "server" && "$OPT_SINGLE_PORT_SET" == "true" ]] && { log_err "cloud 模式下后端多壳不支持 --port"; exit 1; }
    [[ "$OPT_JAR_SET" == "true" ]] && { log_err "cloud 模式下不支持 --jar"; exit 1; }
    [[ "$OPT_FG" == "true" && "$TARGET" == "server" ]] && { log_err "cloud 模式多壳编排不支持 --fg"; exit 1; }
  fi`
      : ''
  }

  if [[ "\${#TRAILING_ARGS[@]}" -gt 0 ]]; then
    if [[ "$ACTION" != "start" && "$ACTION" != "restart"${hasE2e ? ' && "$ACTION" != "test"' : ''} ]]; then
      log_err "仅 start / restart${hasE2e ? ' / test' : ''} 支持 -- 透传参数"
      exit 1
    fi
    if [[ "$ACTION" != "test" && "$TARGET" == "all"${!id.keepServer || !hasAnyWeb ? ' && false' : ''} ]]; then
      log_err "目标为 all 时不支持末尾 -- 透传参数，请指定单端目标或使用 --server-args / --web-args"
      exit 1
    fi
  fi

  ${
    id.keepDesktop
      ? `if [[ "$OPT_NATIVE" == "true" ]]; then
    if [[ ( "$ACTION" != "start" && "$ACTION" != "restart" ) || "$TARGET" != "desktop" ]]; then
      log_err "--native / --tauri 仅支持与 start desktop 或 restart desktop 组合使用"
      exit 1
    fi
    [[ "$OPT_FG" == "true" ]] && { log_err "--native / --tauri 强制前台运行，不允许与 --fg 组合"; exit 1; }
    [[ "$OPT_PREVIEW" == "true" ]] && { log_err "--native / --tauri 不允许与 --preview 组合"; exit 1; }
    [[ -n "$OPT_WEB_PORT" || "$OPT_SINGLE_PORT_SET" == "true" ]] && { log_err "--native / --tauri 固定使用端口 28003，不支持 --web-port / --port"; exit 1; }
    [[ "$OPT_WEB_ARGS_SET" == "true" ]] && { log_err "--native / --tauri 不支持 --web-args（请使用末尾 -- 透传）"; exit 1; }
  fi
  if [[ "$OPT_BUNDLE" == "true" && ( "$ACTION" != "build" || "$TARGET" != "desktop" ) ]]; then
    log_err "--bundle 仅支持与 build desktop 组合使用"
    exit 1
  fi
  if [[ "$OPT_FRONTEND_ONLY" == "true" && ( "$ACTION" != "build" || "$TARGET" != "desktop" ) ]]; then
    log_err "--frontend-only 仅支持与 build desktop 组合使用"
    exit 1
  fi
  if [[ "$OPT_BUNDLE" == "true" && "$OPT_FRONTEND_ONLY" == "true" ]]; then
    log_err "--bundle 与 --frontend-only 互斥，请仅保留其一"
    exit 1
  fi`
      : ''
  }

  if [[ "$ACTION" != "start" && "$ACTION" != "restart" ]]; then
    return 0
  fi

  local item
  ${
    id.keepServer
      ? `if [[ "$TARGET" == "all" || "$TARGET" == "server" ]]; then
    if [[ -n "$OPT_JVM_OPTS" ]]; then
      split_cli_args "$OPT_JVM_OPTS"
      if [[ "\${#SPLIT_ARGS_RESULT[@]}" -gt 0 ]]; then
        for item in "\${SPLIT_ARGS_RESULT[@]}"; do
          case "$item" in
            -Dserver.port|-Dserver.port=*|-Dspring.profiles.active|-Dspring.profiles.active=*)
              log_err "JVM 参数冲突 ($item)，请改用 --server-port / --port / -p"; exit 1 ;;
          esac
        done
      fi
    fi
    local srv_check_arr=()
    [[ -n "$OPT_SERVER_ARGS" ]] && { split_cli_args "$OPT_SERVER_ARGS"; [[ "\${#SPLIT_ARGS_RESULT[@]}" -gt 0 ]] && srv_check_arr=("\${SPLIT_ARGS_RESULT[@]}"); }
    [[ "$TARGET" == "server" && "\${#TRAILING_ARGS[@]}" -gt 0 ]] && srv_check_arr+=("\${TRAILING_ARGS[@]}")
    if [[ "\${#srv_check_arr[@]}" -gt 0 ]]; then
      for item in "\${srv_check_arr[@]}"; do
        case "$item" in
          --server.port|--server.port=*|--spring.profiles.active|--spring.profiles.active=*)
            log_err "后端参数冲突 ($item)，请改用 --server-port / --port / -p"; exit 1 ;;
        esac
      done
    fi
  fi`
      : ''
  }

  RESOLVED_WEB_ARGS_ARR=()
  ${
    hasAnyWebRuntime
      ? `if [[ ${id.keepDesktop ? '"$OPT_NATIVE" != "true" && ' : ''}( "$TARGET" == "all" || ${webArgCasesExpr} ) ]]; then
    [[ -n "$OPT_WEB_ARGS" ]] && { split_cli_args "$OPT_WEB_ARGS"; [[ "\${#SPLIT_ARGS_RESULT[@]}" -gt 0 ]] && RESOLVED_WEB_ARGS_ARR=("\${SPLIT_ARGS_RESULT[@]}"); }
    [[ "$TARGET" != "server" && "$TARGET" != "all" && "\${#TRAILING_ARGS[@]}" -gt 0 ]] && RESOLVED_WEB_ARGS_ARR+=("\${TRAILING_ARGS[@]}")
    if [[ "\${#RESOLVED_WEB_ARGS_ARR[@]}" -gt 0 ]]; then
      for item in "\${RESOLVED_WEB_ARGS_ARR[@]}"; do
        case "$item" in
          --port|--port=*) log_err "前端参数冲突 ($item)，请改用 --web-port 或 --port"; exit 1 ;;
        esac
      done
    fi
  fi`
      : ''
  }
}

${id.keepServer ? renderServerRuntimeSection(id) : ''}

${hasAnyWebRuntime ? renderWebRuntimeSection(id, flags) : ''}

${id.keepApp ? `ensure_app_repo() {
  if [[ ! -d "$APP_DIR" || ! -f "$APP_DIR/pubspec.yaml" ]]; then
    log_err "未找到原生 App 工程目录: $APP_DIR"
    exit 1
  fi
}

app_reject_lifecycle() {
  local action="$1"
  log_err "原生 App 目标 app 不支持 \${action} 后台进程托管（Android/iOS 客户端需通过模拟器或真机运行）"
  printf "  - 离线巡检: bash ${scriptCmd} check app\\n" >&2
  printf "  - 离线构建门禁: bash ${scriptCmd} build app [--apk]\\n" >&2
  exit 1
}

app_check() {
  local allow_missing_sdk="\${1:-false}"
  ensure_app_repo
  printf "\\n%b=== ${id.appRepoName} 原生工程环境巡检 ===%b\\n" "\${C_BOLD}" "\${C_RESET}"
  log_ok "已检测到 pubspec.yaml: $APP_DIR/pubspec.yaml"
  local missing_sdk=false
  if command -v flutter >/dev/null 2>&1; then
    log_ok "Flutter SDK 就绪: $(flutter --version 2>/dev/null | head -n 1 | tr -d '\\r')"
  else
    missing_sdk=true
    if [[ "$allow_missing_sdk" == "true" ]]; then
      log_warn "未检测到 flutter 命令（可选原生端，check all 仅告警放行）"
    else
      log_err "未检测到 flutter 命令，请先安装 Flutter SDK 并加入 PATH"
    fi
  fi
  if command -v dart >/dev/null 2>&1; then
    log_ok "Dart SDK 就绪: $(dart --version 2>&1 | head -n 1 | tr -d '\\r')"
  else
    missing_sdk=true
    if [[ "$allow_missing_sdk" == "true" ]]; then
      log_warn "未检测到 dart 命令（可选原生端，check all 仅告警放行）"
    else
      log_err "未检测到 dart 命令，请先安装 Dart SDK"
    fi
  fi
  if [[ "$missing_sdk" == "true" && "$allow_missing_sdk" != "true" ]]; then
    return 1
  fi
  return 0
}

app_build() {
  ensure_app_repo
  if ! command -v flutter >/dev/null 2>&1 || ! command -v dart >/dev/null 2>&1; then
    log_err "构建 ${id.appRepoName} 需要本机安装 flutter 与 dart SDK"
    exit 1
  fi
  cd "$APP_DIR" || exit 1
  flutter pub get
  dart format --output=none --set-exit-if-changed .
  flutter analyze --fatal-infos
  flutter test --exclude-tags live-backend${id.keepMallInApp ? '\n  bash scripts/check-mall-prune.sh' : ''}
  if [[ "$OPT_APK" == "true" ]]; then
    flutter build apk --debug
  fi
  log_ok "${id.appRepoName} 离线门禁与构建完成"
}

app_status() {
  printf "\\n%b=== ${id.appRepoName} Status ===%b\\n" "\${C_BOLD}" "\${C_RESET}"
  if [[ ! -d "$APP_DIR" || ! -f "$APP_DIR/pubspec.yaml" ]]; then
    printf "%b[MISSING]%b ${id.appRepoName} 尚未就绪\\n" "\${C_YELLOW}" "\${C_RESET}"
    return 0
  fi
  local sdk_state="SDK未安装"
  if command -v flutter >/dev/null 2>&1 && command -v dart >/dev/null 2>&1; then
    sdk_state="$(flutter --version 2>/dev/null | head -n 1 | tr -d '\\r')"
    [[ -z "$sdk_state" ]] && sdk_state="SDK已就绪"
  fi
  printf "%b[READY]%b ${id.appRepoName} (非 Web 原生客户端，%s)\\n" "\${C_GREEN}" "\${C_RESET}" "$sdk_state"
}` : ''}

${renderDesktopRuntimeSection(id, flags)}

${proxyWarningHelper}

tail_stream_with_tag() {
  local tag="$1" color="$2" file="$3" line
  while IFS= read -r line; do
    printf "%b[%s]%b %s\\n" "$color" "$tag" "$C_RESET" "$line"
  done < <(tail -n "$OPT_LINES" -f "$file")
}

cmd_logs_all() {
  local available_tags=() available_files=() available_colors=()
${logEntriesBuilder.join('\n')}
  if [[ "\${#available_files[@]}" -eq 0 ]]; then
    log_warn "暂未找到任何日志文件 ($LOG_DIR)"
    exit 1
  fi
  if [[ "$OPT_FOLLOW" != "true" ]]; then
    local i
    for ((i = 0; i < \${#available_files[@]}; i++)); do
      printf "\\n%b=== [%s] %s (last %s lines) ===%b\\n" "\${C_BOLD}" "\${available_tags[$i]}" "\${available_files[$i]}" "$OPT_LINES" "\${C_RESET}"
      tail -n "$OPT_LINES" "\${available_files[$i]}"
    done
    return 0
  fi
  log_info "正在聚合追踪运行日志 (Ctrl+C 退出)..."
  LOG_STREAM_PIDS=(); LOG_STREAM_WINPIDS=()
  cleanup_log_streams() {
    local p wp
    if [[ "\${#LOG_STREAM_WINPIDS[@]}" -gt 0 ]]; then
      for wp in "\${LOG_STREAM_WINPIDS[@]}"; do [[ -n "$wp" ]] && kill_windows_pid_tree "$wp" true; done
    fi
    if [[ "\${#LOG_STREAM_PIDS[@]}" -gt 0 ]]; then
      for p in "\${LOG_STREAM_PIDS[@]}"; do kill "$p" 2>/dev/null || true; done
    fi
    LOG_STREAM_PIDS=(); LOG_STREAM_WINPIDS=()
  }
  trap cleanup_log_streams INT TERM EXIT
  local i child_pid child_wp
  for ((i = 0; i < \${#available_files[@]}; i++)); do
    tail_stream_with_tag "\${available_tags[$i]}" "\${available_colors[$i]}" "\${available_files[$i]}" &
    child_pid="$!"; LOG_STREAM_PIDS+=("$child_pid")
    if is_windows; then
      child_wp="$(ps -W -p "$child_pid" 2>/dev/null | awk 'NR==2 {print $4}' || true)"
      [[ "$child_wp" =~ ^[0-9]+$ ]] && LOG_STREAM_WINPIDS+=("$child_wp")
    fi
  done
  wait
  cleanup_log_streams
  trap - INT TERM EXIT
}

cmd_start() {
  if [[ "$OPT_FG" == "true" && "$TARGET" == "all"${id.keepServer && hasAnyWeb ? '' : ' && false'} ]]; then
    log_err "--fg 前台模式仅支持单服务调试"
    exit 1
  fi
  case "$TARGET" in
    all)
${startAllBody.join('\n')}
      ;;
    ${id.keepServer ? 'server)\n      invoke_server start\n      ;;' : ''}
    ${hasAnyWeb ? `${webCasesPattern})\n      web_start "$TARGET"\n      ;;` : ''}
    ${id.keepApp ? 'app)\n      app_reject_lifecycle "start"\n      ;;' : ''}
    ${id.keepDesktop ? 'desktop)\n      desktop_start\n      ;;' : ''}
  esac
}

cmd_stop() {
  case "$TARGET" in
    all)
${stopAllBody.join('\n')}
      ;;
    ${id.keepServer ? 'server)\n      invoke_server stop\n      ;;' : ''}
    ${hasAnyWeb ? `${webCasesPattern})\n      web_stop "$TARGET"\n      ;;` : ''}
    ${id.keepApp ? 'app)\n      app_reject_lifecycle "stop"\n      ;;' : ''}
    ${id.keepDesktop ? 'desktop)\n      desktop_stop\n      ;;' : ''}
  esac
}

cmd_restart() {
  if [[ "$OPT_FG" == "true" && "$TARGET" == "all"${id.keepServer && hasAnyWeb ? '' : ' && false'} ]]; then
    log_err "--fg 前台模式仅支持单服务调试"
    exit 1
  fi
  ${id.keepApp ? 'if [[ "$TARGET" == "app" ]]; then app_reject_lifecycle "restart"; fi' : ''}
  cmd_stop
  cmd_start
}

cmd_status() {
  case "$TARGET" in
    all)
${statusAllBody.join('\n')}
      ;;
    ${id.keepServer ? 'server)\n      invoke_server status\n      ;;' : ''}
    ${hasAnyWeb ? `${webCasesPattern})\n      web_status "$TARGET"\n      ;;` : ''}
    ${id.keepApp ? 'app)\n      app_status\n      ;;' : ''}
    ${id.keepDesktop ? 'desktop)\n      desktop_status\n      ;;' : ''}
  esac
}

cmd_logs() {
  case "$TARGET" in
    all) cmd_logs_all ;;
    ${id.keepServer ? 'server) invoke_server logs ;;' : ''}
    ${hasAnyWeb ? `${webCasesPattern}) web_logs "$TARGET" ;;` : ''}
    ${id.keepApp ? 'app) app_reject_lifecycle "logs" ;;' : ''}
    ${id.keepDesktop ? 'desktop) desktop_logs ;;' : ''}
  esac
}

cmd_build() {
  case "$TARGET" in
    all)
${buildAllBody.join('\n')}
      ;;
    ${id.keepServer ? 'server) invoke_server build ;;' : ''}
    ${hasAnyWeb ? `${webCasesPattern}) web_build "$TARGET" ;;` : ''}
    ${id.keepApp ? 'app) app_build ;;' : ''}
    ${id.keepDesktop ? 'desktop) desktop_build ;;' : ''}
  esac
}

cmd_check() {
  case "$TARGET" in
    all)
${checkAllBody.join('\n')}
      ;;
    ${id.keepServer ? 'server) invoke_server check ;;' : ''}
    ${hasAnyWeb ? `${webCasesPattern}) web_check "$TARGET" ;;` : ''}
    ${id.keepApp ? 'app) app_check "false" ;;' : ''}
    ${id.keepDesktop ? 'desktop) desktop_check "false" ;;' : ''}
  esac
}

${renderE2eTestSection(id, flags)}

normalize_target() {
  case "$1" in
${normalizeBranches.join('\n')}
    *) return 1 ;;
  esac
}

parse_args() {
  local normalized_args=() passthrough_seen=false
  while [[ "$#" -gt 0 ]]; do
    if [[ "$passthrough_seen" == "true" ]]; then
      normalized_args+=("$1"); shift; continue
    fi
    case "$1" in
      --) passthrough_seen=true; normalized_args+=("--"); shift ;;
      ${eqPatterns.join('|')})
        normalized_args+=("\${1%%=*}" "\${1#*=}"); shift ;;
      *) normalized_args+=("$1"); shift ;;
    esac
  done
  if [[ "\${#normalized_args[@]}" -gt 0 ]]; then set -- "\${normalized_args[@]}"; else set --; fi

  while [[ "$#" -gt 0 ]]; do
    case "$1" in
      --)
        shift
        while [[ "$#" -gt 0 ]]; do TRAILING_ARGS+=("$1"); shift; done
        break ;;
      start|stop|restart|status|logs|build|check|${hasE2e ? 'test|' : ''}help)
        [[ -z "$ACTION" ]] && { ACTION="$1"; shift; } || { log_err "重复子命令: $1"; exit 1; } ;;
      ${targetAcceptTokens.join('|')})
        [[ -z "$TARGET" ]] && { TARGET="$(normalize_target "$1")"; shift; } || { log_err "重复目标: $1"; exit 1; } ;;
      --port)
        [[ "$#" -ge 2 ]] || { log_err "--port 缺少参数"; exit 1; }
        OPT_SINGLE_PORT="$2"; is_positive_int "$OPT_SINGLE_PORT" || { log_err "--port 必须为正整数"; exit 1; }
        OPT_SINGLE_PORT_SET=true; shift 2 ;;
      --build) OPT_BUILD=true; shift ;;
      --with-tests) OPT_WITH_TESTS=true; shift ;;
      --fg) OPT_FG=true; shift ;;
      --force) OPT_FORCE=true; shift ;;
      --timeout)
        [[ "$#" -ge 2 ]] || { log_err "--timeout 缺少参数"; exit 1; }
        OPT_START_TIMEOUT="$2"; is_positive_int "$OPT_START_TIMEOUT" || { log_err "--timeout 必须为正整数"; exit 1; }
        shift 2 ;;
      --stop-timeout)
        [[ "$#" -ge 2 ]] || { log_err "--stop-timeout 缺少参数"; exit 1; }
        OPT_STOP_TIMEOUT="$2"; is_positive_int "$OPT_STOP_TIMEOUT" || { log_err "--stop-timeout 必须为正整数"; exit 1; }
        shift 2 ;;
      -f|--follow) OPT_FOLLOW=true; shift ;;
      -n|--lines)
        [[ "$#" -ge 2 ]] || { log_err "$1 缺少参数"; exit 1; }
        OPT_LINES="$2"; is_positive_int "$OPT_LINES" || { log_err "--lines 必须为正整数"; exit 1; }
        shift 2 ;;
${optCaseClauses.join('\n')}
      -h|--help) ACTION="help"; shift ;;
      *) log_err "未知参数: $1"; show_help; exit 1 ;;
    esac
  done

  [[ -z "$ACTION" ]] && ACTION="help"
  [[ -z "$TARGET" ]] && TARGET="all"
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
  ${hasE2e ? 'test) cmd_test ;;' : ''}
  help) show_help ;;
esac
`;
}

function getDeployFrontendEntries(id) {
  const isFull = id.mode === 'full';
  const imageNs = isFull ? id.acrNamespace : 'atengk';
  const ep = id.envPrefix;
  const entries = [];

  if (id.keepAdminWeb) {
    entries.push({
      serviceName: 'admin-web',
      imageVar: 'ADMIN_WEB_IMAGE',
      tagVar: 'ADMIN_WEB_TAG',
      portVar: 'ADMIN_WEB_PORT',
      defaultPort: '28000',
      repoName: id.adminWebRepoName,
      imageNs,
    });
  }
  if (id.keepAdminWebVben) {
    const isSingleFull = isFull && !id.keepAdminWeb;
    entries.push({
      serviceName: isSingleFull ? 'admin-web' : 'admin-web-vben',
      imageVar: isSingleFull ? 'ADMIN_WEB_IMAGE' : 'ADMIN_WEB_VBEN_IMAGE',
      tagVar: isSingleFull ? 'ADMIN_WEB_TAG' : 'ADMIN_WEB_VBEN_TAG',
      portVar: isSingleFull ? `${ep}_WEB_PORT` : 'ADMIN_WEB_VBEN_PORT',
      defaultPort: '28001',
      repoName: id.adminWebVbenRepoName,
      imageNs,
    });
  }
  return entries;
}

function renderComposeWebService(entry, dependsOnService, upstreamDefaultExpr) {
  return `  ${entry.serviceName}:
    image: \${${entry.imageVar}:-\${IMAGE_REGISTRY:-registry.cn-chengdu.aliyuncs.com}/\${IMAGE_NAMESPACE:-${entry.imageNs}}/${entry.repoName}:\${${entry.tagVar}:-latest}}
    container_name: ${entry.repoName}
    ports:
      - "\${BIND_HOST:-0.0.0.0}:\${${entry.portVar}:-${entry.defaultPort}}:8080"
    environment:
      TZ: \${TZ:-Asia/Shanghai}
      API_UPSTREAM: ${upstreamDefaultExpr}
    depends_on:
      ${dependsOnService}:
        condition: service_healthy
    logging:
      driver: "json-file"
      options:
        max-size: "10m"
        max-file: "3"
    restart: unless-stopped`;
}

/**
 * 生成根 Compose `portal-web` 服务定义：
 * - 当同时保留任意管理端（`keepAdminWeb || keepAdminWebVben`）时绑定 `profiles: ["portal"]` 按需启停；
 * - 当仅保留后端与门户（无管理端）时自动去掉 `profiles`，使 `./deploy.sh start` 一步拉起全栈。
 *
 * @param {object} id 派生标识对象
 * @param {string} dependsOnService 依赖的后端服务名（`server` 或 `gateway`）
 * @param {string} upstreamDefaultExpr 后端上游环境变量默认表达式
 * @returns {string} Compose `portal-web` 服务块
 */
function renderComposePortalWebService(id, dependsOnService, upstreamDefaultExpr) {
  const isFull = id.mode === 'full';
  const imageNs = isFull ? id.acrNamespace : 'atengk';
  const portalUsesProfile = Boolean(id.keepAdminWeb || id.keepAdminWebVben);
  const profileLine = portalUsesProfile ? '    profiles: ["portal"]\n' : '';
  return `  portal-web:
    image: \${PORTAL_WEB_IMAGE:-\${IMAGE_REGISTRY:-registry.cn-chengdu.aliyuncs.com}/\${IMAGE_NAMESPACE:-${imageNs}}/${id.portalWebRepoName}:\${PORTAL_WEB_TAG:-latest}}
    container_name: ${id.portalWebRepoName}
${profileLine}    init: true
    ports:
      - "\${BIND_HOST:-0.0.0.0}:\${PORTAL_WEB_PORT:-28004}:8080"
    environment:
      TZ: \${TZ:-Asia/Shanghai}
      NODE_ENV: production
      PORT: "8080"
      HOST: "0.0.0.0"
      HOSTNAME: "0.0.0.0"
      NODE_OPTIONS: \${PORTAL_NODE_OPTS:---max-old-space-size=256}
      API_UPSTREAM: ${upstreamDefaultExpr}
      PORTAL_TRUST_PROXY: \${PORTAL_TRUST_PROXY:-loopback}
      PORTAL_CACHE_TTL_MS: \${PORTAL_CACHE_TTL_MS:-30000}
      PORTAL_CACHE_MAX_ENTRIES: \${PORTAL_CACHE_MAX_ENTRIES:-1000}
      PORTAL_UPSTREAM_TIMEOUT_MS: \${PORTAL_UPSTREAM_TIMEOUT_MS:-5000}
      PORTAL_I18N_TIMEOUT_MS: \${PORTAL_I18N_TIMEOUT_MS:-1500}
      PORTAL_PUBLIC_ORIGIN: \${PORTAL_PUBLIC_ORIGIN:-}
    depends_on:
      ${dependsOnService}:
        condition: service_healthy
    logging:
      driver: "json-file"
      options:
        max-size: "10m"
        max-file: "3"
    restart: unless-stopped`;
}

/**
 * 按需生成透传至单体 `server` 与 Cloud `system` 容器的 `EXT:PORTAL_COMPOSE` 环境变量围栏行（full 模式下未选 `portal` 时返回空串）。
 *
 * @param {object} id 派生标识对象
 * @returns {string} 前置换行的环境变量块
 */
function renderComposePortalEnvLines(id) {
  const isFull = id.mode === 'full';
  const keepPortal = !isFull || (Array.isArray(id.selectedExtensions) && id.selectedExtensions.includes('portal'));
  if (!keepPortal) {
    return '';
  }
  const ep = id.envPrefix;
  return `
      # === EXT:PORTAL_COMPOSE:START ===
      ${ep}_EXT_PORTAL_ENABLED: \${${ep}_EXT_PORTAL_ENABLED:-false}
      ${ep}_EXT_PORTAL_ALLOW_SITE_CODE_FALLBACK: \${${ep}_EXT_PORTAL_ALLOW_SITE_CODE_FALLBACK:-false}
      ${ep}_EXT_PORTAL_ALLOW_LOCAL_TEST_DOMAINS: \${${ep}_EXT_PORTAL_ALLOW_LOCAL_TEST_DOMAINS:-false}
      ${ep}_EXT_PORTAL_PUBLIC_BASE_URL: \${${ep}_EXT_PORTAL_PUBLIC_BASE_URL:-}
      ${ep}_EXT_PORTAL_LEAD_ENABLED: \${${ep}_EXT_PORTAL_LEAD_ENABLED:-true}
      ${ep}_EXT_PORTAL_LEAD_CAPTCHA_ENABLED: \${${ep}_EXT_PORTAL_LEAD_CAPTCHA_ENABLED:-true}
      # === EXT:PORTAL_COMPOSE:END ===`;
}

/**
 * 按需生成透传至 Cloud `gateway` 容器的 `EXT:PORTAL_COMPOSE` 限流环境变量围栏行（full 模式下未选 `portal` 时返回空串）。
 *
 * @param {object} id 派生标识对象
 * @returns {string} 前置换行的环境变量块
 */
function renderComposePortalGatewayEnvLines(id) {
  const isFull = id.mode === 'full';
  const keepPortal = !isFull || (Array.isArray(id.selectedExtensions) && id.selectedExtensions.includes('portal'));
  if (!keepPortal) {
    return '';
  }
  const ep = id.envPrefix;
  return `
      # === EXT:PORTAL_COMPOSE:START ===
      ${ep}_EXT_PORTAL_PUBLIC_GW_REPLENISH: \${${ep}_EXT_PORTAL_PUBLIC_GW_REPLENISH:-60}
      ${ep}_EXT_PORTAL_PUBLIC_GW_BURST: \${${ep}_EXT_PORTAL_PUBLIC_GW_BURST:-120}
      ${ep}_EXT_PORTAL_LEAD_GW_REPLENISH: \${${ep}_EXT_PORTAL_LEAD_GW_REPLENISH:-5}
      ${ep}_EXT_PORTAL_LEAD_GW_BURST: \${${ep}_EXT_PORTAL_LEAD_GW_BURST:-15}
      # === EXT:PORTAL_COMPOSE:END ===`;
}

/**
 * 按需生成绑定 `document-convert` profile 且关闭 Chromium 路由的加固 Gotenberg 内网服务围栏块。
 *
 * @param {object} id 派生标识对象
 * @returns {string} 前置空行的 Compose 服务块（full 模式未选 `document` 时返回空串）
 */
function renderComposeGotenbergService(id) {
  const isFull = id.mode === 'full';
  const keepDocument = !isFull || (Array.isArray(id.selectedExtensions) && id.selectedExtensions.includes('document'));
  if (!keepDocument) {
    return '';
  }
  const containerPrefix = isFull ? id.projectSlug : 'ateng-solid';
  return `

  # === EXT:DOCUMENT_COMPOSE:START ===
  gotenberg:
    image: \${GOTENBERG_IMAGE:-gotenberg/gotenberg:8}
    container_name: ${containerPrefix}-gotenberg
    profiles: ["document-convert"]
    command:
      - "gotenberg"
      - "--chromium-disable-routes=true"
    logging:
      driver: "json-file"
      options:
        max-size: "10m"
        max-file: "3"
    restart: unless-stopped
  # === EXT:DOCUMENT_COMPOSE:END ===`;
}

/**
 * 按需生成透传至后端容器的 `EXT:I18N_COMPOSE` 环境变量围栏行（full 模式下未选 `i18n` 时返回空串）。
 *
 * @param {object} id 派生标识对象
 * @returns {string} 前置换行的环境变量块
 */
function renderComposeI18nEnvLines(id) {
  const isFull = id.mode === 'full';
  const keepI18n = !isFull || (Array.isArray(id.selectedExtensions) && id.selectedExtensions.includes('i18n'));
  if (!keepI18n) {
    return '';
  }
  const ep = id.envPrefix;
  return `
      # === EXT:I18N_COMPOSE:START ===
      ${ep}_EXT_I18N_ENABLED: \${${ep}_EXT_I18N_ENABLED:-false}
      # === EXT:I18N_COMPOSE:END ===`;
}

/**
 * 按需生成透传至单体 `server` 与 Cloud `system` 容器的 `EXT:AI_COMPOSE` 环境变量围栏行（full 模式下未选 `ai` 时返回空串）。
 *
 * @param {object} id 派生标识对象
 * @returns {string} 前置换行的环境变量块
 */
function renderComposeAiEnvLines(id) {
  const isFull = id.mode === 'full';
  const keepAi = !isFull || (Array.isArray(id.selectedExtensions) && id.selectedExtensions.includes('ai'));
  if (!keepAi) {
    return '';
  }
  const ep = id.envPrefix;
  return `
      # === EXT:AI_COMPOSE:START ===
      ${ep}_EXT_AI_ENABLED: \${${ep}_EXT_AI_ENABLED:-false}
      ${ep}_EXT_AI_VECTOR_MODE: \${${ep}_EXT_AI_VECTOR_MODE:-db}
      # === EXT:AI_COMPOSE:END ===`;
}

/**
 * 按需生成透传至单体 `server` 与 Cloud `system` / `auth` 容器的 `EXT:MEMBER_COMPOSE` 环境变量围栏行（full 模式下未选 `member` 时返回空串）。
 *
 * @param {object} id 派生标识对象
 * @returns {string} 前置换行的环境变量块
 */
function renderComposeMemberEnvLines(id) {
  const isFull = id.mode === 'full';
  const keepMember = !isFull || (Array.isArray(id.selectedExtensions) && id.selectedExtensions.includes('member'));
  if (!keepMember) {
    return '';
  }
  const ep = id.envPrefix;
  return `
      # === EXT:MEMBER_COMPOSE:START ===
      ${ep}_EXT_MEMBER_ENABLED: \${${ep}_EXT_MEMBER_ENABLED:-false}
      ${ep}_EXT_MEMBER_MOCK_LOGIN_ENABLED: \${${ep}_EXT_MEMBER_MOCK_LOGIN_ENABLED:-false}
      ${ep}_EXT_MEMBER_ALLOW_MOCK_IN_PROD: \${${ep}_EXT_MEMBER_ALLOW_MOCK_IN_PROD:-false}
      # === EXT:MEMBER_COMPOSE:END ===`;
}

/**
 * 按需生成透传至单体 `server` 与 Cloud `system` 容器的 `EXT:MALL_COMPOSE` 环境变量围栏行（full 模式下未选 `mall` 时返回空串）。
 *
 * @param {object} id 派生标识对象
 * @returns {string} 前置换行的环境变量块
 */
function renderComposeMallEnvLines(id) {
  const isFull = id.mode === 'full';
  const keepMall = !isFull || (Array.isArray(id.selectedExtensions) && id.selectedExtensions.includes('mall'));
  if (!keepMall) {
    return '';
  }
  const ep = id.envPrefix;
  return `
      # === EXT:MALL_COMPOSE:START ===
      ${ep}_EXT_MALL_ENABLED: \${${ep}_EXT_MALL_ENABLED:-false}
      ${ep}_EXT_MALL_MOCK_PAY_ENABLED: \${${ep}_EXT_MALL_MOCK_PAY_ENABLED:-false}
      ${ep}_EXT_MALL_ALLOW_MOCK_IN_PROD: \${${ep}_EXT_MALL_ALLOW_MOCK_IN_PROD:-false}
      # === EXT:MALL_COMPOSE:END ===`;
}

/**
 * 按需生成透传至单体 `server` 与 Cloud `system` 容器的 `EXT:DESKTOP_COMPOSE` 环境变量围栏行（full 模式下未选 `desktop` 时返回空串）。
 *
 * @param {object} id 派生标识对象
 * @returns {string} 前置换行的环境变量块
 */
function renderComposeDesktopEnvLines(id) {
  const isFull = id.mode === 'full';
  const keepDesktop = !isFull || (Array.isArray(id.selectedExtensions) && id.selectedExtensions.includes('desktop'));
  if (!keepDesktop) {
    return '';
  }
  const ep = id.envPrefix;
  return `
      # === EXT:DESKTOP_COMPOSE:START ===
      ${ep}_EXT_DESKTOP_ENABLED: \${${ep}_EXT_DESKTOP_ENABLED:-false}
      ${ep}_EXT_DESKTOP_ALLOW_HTTP_DOWNLOAD_URL: \${${ep}_EXT_DESKTOP_ALLOW_HTTP_DOWNLOAD_URL:-false}
      # === EXT:DESKTOP_COMPOSE:END ===`;
}

/**
 * 按需生成透传至 Cloud `gateway` 容器的 `EXT:FILE_COMPOSE` 外链分享限流环境变量围栏行（full 模式下未选 `file` 时返回空串）。
 *
 * @param {object} id 派生标识对象
 * @returns {string} 前置换行的环境变量块
 */
function renderComposeFileGatewayEnvLines(id) {
  const isFull = id.mode === 'full';
  const keepFile = !isFull || (Array.isArray(id.selectedExtensions) && id.selectedExtensions.includes('file'));
  if (!keepFile) {
    return '';
  }
  const ep = id.envPrefix;
  return `
      # === EXT:FILE_COMPOSE:START ===
      ${ep}_EXT_FILE_SHARE_GW_REPLENISH: \${${ep}_EXT_FILE_SHARE_GW_REPLENISH:-30}
      ${ep}_EXT_FILE_SHARE_GW_BURST: \${${ep}_EXT_FILE_SHARE_GW_BURST:-60}
      # === EXT:FILE_COMPOSE:END ===`;
}

/**
 * 按需生成透传至 Cloud `gateway` 容器的 `EXT:DESKTOP_COMPOSE` 公开通道限流环境变量围栏行（full 模式下未选 `desktop` 时返回空串）。
 *
 * @param {object} id 派生标识对象
 * @returns {string} 前置换行的环境变量块
 */
function renderComposeDesktopGatewayEnvLines(id) {
  const isFull = id.mode === 'full';
  const keepDesktop = !isFull || (Array.isArray(id.selectedExtensions) && id.selectedExtensions.includes('desktop'));
  if (!keepDesktop) {
    return '';
  }
  const ep = id.envPrefix;
  return `
      # === EXT:DESKTOP_COMPOSE:START ===
      ${ep}_EXT_DESKTOP_PUBLIC_GW_REPLENISH: \${${ep}_EXT_DESKTOP_PUBLIC_GW_REPLENISH:-30}
      ${ep}_EXT_DESKTOP_PUBLIC_GW_BURST: \${${ep}_EXT_DESKTOP_PUBLIC_GW_BURST:-60}
      # === EXT:DESKTOP_COMPOSE:END ===`;
}

/**
 * 按需生成透传至单体 `server` 与 Cloud `system` 容器的 `EXT:WORKSPACE_COMPOSE` 环境变量围栏行（full 模式下未选 `workspace` 时返回空串）。
 *
 * @param {object} id 派生标识对象
 * @returns {string} 前置换行的环境变量块
 */
function renderComposeWorkspaceEnvLines(id) {
  const isFull = id.mode === 'full';
  const keepWorkspace = !isFull || (Array.isArray(id.selectedExtensions) && id.selectedExtensions.includes('workspace'));
  if (!keepWorkspace) {
    return '';
  }
  const ep = id.envPrefix;
  return `
      # === EXT:WORKSPACE_COMPOSE:START ===
      ${ep}_EXT_WORKSPACE_ENABLED: \${${ep}_EXT_WORKSPACE_ENABLED:-false}
      # === EXT:WORKSPACE_COMPOSE:END ===`;
}

/**
 * 按需生成透传至单体 `server` 与 Cloud `system` 容器的 `EXT:JOB_COMPOSE` 环境变量围栏行（full 模式下未选 `job` 时返回空串）。
 *
 * @param {object} id 派生标识对象
 * @returns {string} 前置换行的环境变量块
 */
function renderComposeJobEnvLines(id) {
  const isFull = id.mode === 'full';
  const keepJob = !isFull || (Array.isArray(id.selectedExtensions) && id.selectedExtensions.includes('job'));
  if (!keepJob) {
    return '';
  }
  const ep = id.envPrefix;
  return `
      # === EXT:JOB_COMPOSE:START ===
      ${ep}_EXT_JOB_ENABLED: \${${ep}_EXT_JOB_ENABLED:-false}
      ${ep}_EXT_JOB_MODE: \${${ep}_EXT_JOB_MODE:-embedded}
      ${ep}_EXT_JOB_SCHEDULER_ENABLED: \${${ep}_EXT_JOB_SCHEDULER_ENABLED:-true}
      ${ep}_EXT_JOB_SERVER_URLS: \${${ep}_EXT_JOB_SERVER_URLS:-}
      ${ep}_EXT_JOB_WORKER_GROUP: \${${ep}_EXT_JOB_WORKER_GROUP:-solid-server}
      ${ep}_EXT_JOB_WORKER_ENABLED: \${${ep}_EXT_JOB_WORKER_ENABLED:-true}
      ${ep}_EXT_JOB_WORKER_AUTH_MODE: \${${ep}_EXT_JOB_WORKER_AUTH_MODE:-HMAC_SHA256}
      ${ep}_EXT_JOB_WORKER_HMAC_SECRET: \${${ep}_EXT_JOB_WORKER_HMAC_SECRET:-}
      ${ep}_EXT_JOB_WORKER_STATIC_TOKEN: \${${ep}_EXT_JOB_WORKER_STATIC_TOKEN:-}
      ${ep}_EXT_JOB_CONSOLE_UPSTREAM_URL: \${${ep}_EXT_JOB_CONSOLE_UPSTREAM_URL:-}
      ${ep}_EXT_JOB_CONSOLE_UPSTREAM_BASE_PATH: \${${ep}_EXT_JOB_CONSOLE_UPSTREAM_BASE_PATH:-/ateng-job}
      ${ep}_EXT_JOB_CONSOLE_PROXY_SECRET: \${${ep}_EXT_JOB_CONSOLE_PROXY_SECRET:-}
      ${ep}_EXT_JOB_DEMO_HANDLERS_ENABLED: \${${ep}_EXT_JOB_DEMO_HANDLERS_ENABLED:-false}
      # === EXT:JOB_COMPOSE:END ===`;
}

/**
 * 生成按架构选型裁剪后的根 deploy/compose/compose.yaml（单体后端 + 已选前端）。
 *
 * @param {object} id 派生标识对象
 * @returns {string} compose.yaml 内容
 */
export function renderRootComposeYaml(id) {
  const isFull = id.mode === 'full';
  const ep = id.envPrefix;
  const imageNs = isFull ? id.acrNamespace : 'atengk';
  const slugTitle = isFull ? id.projectSlug : 'ateng-solid';
  const webServiceBlocks = getDeployFrontendEntries(id).map(entry =>
    renderComposeWebService(entry, 'server', '${API_UPSTREAM:-http://server:28100}'),
  );
  if (id.keepPortalWeb) {
    webServiceBlocks.push(renderComposePortalWebService(id, 'server', '${API_UPSTREAM:-http://server:28100}'));
  }
  const webServices = webServiceBlocks.join('\n\n');
  const webDesc =
    id.keepAdminWeb || id.keepAdminWebVben
      ? id.keepPortalWeb
        ? '已选管理端 + 按需门户 portal-web'
        : '已选管理端'
      : '对外企业官网门户 portal-web';

  return `# ==============================================================================
# ${slugTitle} 全栈聚合 Docker Compose 编排（单体后端 + ${webDesc}）
# 启动命令：docker compose up -d 或 bash deploy.sh start / bash deploy.sh update
# ==============================================================================
services:
  server:
    image: \${SERVER_IMAGE:-\${IMAGE_REGISTRY:-registry.cn-chengdu.aliyuncs.com}/\${IMAGE_NAMESPACE:-${imageNs}}/${id.serverRepoName}:\${SERVER_TAG:-latest}}
    container_name: ${id.serverRepoName}
    env_file:
      - path: .env
        required: false
    ports:
      - "\${SERVER_BIND_HOST:-127.0.0.1}:\${${ep}_SERVER_PORT:-28100}:28100"
    extra_hosts:
      - "host.docker.internal:host-gateway"
    volumes:
      - server_logs:/opt/app/logs
    environment:
      TZ: \${TZ:-Asia/Shanghai}
      SPRING_PROFILES_ACTIVE: \${SPRING_PROFILES_ACTIVE:-prod}
      JAVA_TOOL_OPTIONS: \${SERVER_JAVA_OPTS:--Xms256m -Xmx512m -XX:+ExitOnOutOfMemoryError}
      ${ep}_SERVER_PORT: "28100"
      ${ep}_MANAGEMENT_PORT: "29100"${renderComposeI18nEnvLines(id)}${renderComposeAiEnvLines(id)}${renderComposeMemberEnvLines(id)}${renderComposeMallEnvLines(id)}${renderComposeDesktopEnvLines(id)}${renderComposeWorkspaceEnvLines(id)}${renderComposePortalEnvLines(id)}${renderComposeJobEnvLines(id)}
    logging:
      driver: "json-file"
      options:
        max-size: "20m"
        max-file: "3"
    restart: unless-stopped

${webServices}${renderComposeGotenbergService(id)}

volumes:
  server_logs: {}
`;
}

/**
 * 生成按架构选型裁剪后的根 deploy/compose/compose.cloud.yaml（微服务三壳 + 已选前端）。
 *
 * @param {object} id 派生标识对象
 * @returns {string} compose.cloud.yaml 内容
 */
export function renderRootComposeCloudYaml(id) {
  const isFull = id.mode === 'full';
  const ep = id.envPrefix;
  const imageNs = isFull ? id.acrNamespace : 'atengk';
  const slugTitle = isFull ? id.projectSlug : 'ateng-solid';
  const updateCmd = id.serverMode === 'cloud' ? 'bash deploy.sh start' : 'bash deploy.sh switch cloud';
  const webServiceBlocks = getDeployFrontendEntries(id).map(entry =>
    renderComposeWebService(entry, 'gateway', '${CLOUD_API_UPSTREAM:-http://gateway:28100}'),
  );
  if (id.keepPortalWeb) {
    webServiceBlocks.push(renderComposePortalWebService(id, 'gateway', '${CLOUD_API_UPSTREAM:-http://gateway:28100}'));
  }
  const webServices = webServiceBlocks.join('\n\n');
  const webDesc =
    id.keepAdminWeb || id.keepAdminWebVben
      ? id.keepPortalWeb
        ? '已选管理端 + 按需门户 portal-web'
        : '已选管理端'
      : '对外企业官网门户 portal-web';

  return `# ==============================================================================
# ${slugTitle} 全栈聚合 Docker Compose 编排（Cloud 微服务三壳 + ${webDesc}）
# 启动命令：docker compose -f compose.cloud.yaml up -d 或 ${updateCmd}
# ==============================================================================
services:
  system:
    image: \${SYSTEM_IMAGE:-\${IMAGE_REGISTRY:-registry.cn-chengdu.aliyuncs.com}/\${IMAGE_NAMESPACE:-${imageNs}}/${id.moduleNames.cloudSystem}:\${SERVER_TAG:-latest}}
    container_name: ${id.moduleNames.cloudSystem}
    env_file:
      - path: .env
        required: false
    ports:
      - "\${SERVER_BIND_HOST:-127.0.0.1}:\${${ep}_SYSTEM_PORT:-28102}:28102"
      - "\${SERVER_BIND_HOST:-127.0.0.1}:\${${ep}_DUBBO_PORT:-30102}:30102"
    extra_hosts:
      - "host.docker.internal:host-gateway"
    volumes:
      - system_logs:/opt/app/logs
    environment:
      TZ: \${TZ:-Asia/Shanghai}
      SPRING_PROFILES_ACTIVE: \${SPRING_PROFILES_ACTIVE:-prod}
      JAVA_TOOL_OPTIONS: \${CLOUD_SYSTEM_JAVA_OPTS:--Xms192m -Xmx384m -XX:+ExitOnOutOfMemoryError}
      ${ep}_SYSTEM_PORT: "28102"
      ${ep}_DUBBO_PORT: "30102"
      ${ep}_SYSTEM_MANAGEMENT_PORT: "29102"${renderComposeI18nEnvLines(id)}${renderComposeAiEnvLines(id)}${renderComposeMemberEnvLines(id)}${renderComposeMallEnvLines(id)}${renderComposeDesktopEnvLines(id)}${renderComposeWorkspaceEnvLines(id)}${renderComposePortalEnvLines(id)}${renderComposeJobEnvLines(id)}
    logging:
      driver: "json-file"
      options:
        max-size: "20m"
        max-file: "3"
    restart: unless-stopped

  auth:
    image: \${AUTH_IMAGE:-\${IMAGE_REGISTRY:-registry.cn-chengdu.aliyuncs.com}/\${IMAGE_NAMESPACE:-${imageNs}}/${id.moduleNames.cloudAuth}:\${SERVER_TAG:-latest}}
    container_name: ${id.moduleNames.cloudAuth}
    env_file:
      - path: .env
        required: false
    ports:
      - "\${SERVER_BIND_HOST:-127.0.0.1}:\${${ep}_AUTH_PORT:-28101}:28101"
    extra_hosts:
      - "host.docker.internal:host-gateway"
    volumes:
      - auth_logs:/opt/app/logs
    environment:
      TZ: \${TZ:-Asia/Shanghai}
      SPRING_PROFILES_ACTIVE: \${SPRING_PROFILES_ACTIVE:-prod}
      JAVA_TOOL_OPTIONS: \${CLOUD_AUTH_JAVA_OPTS:--Xms192m -Xmx384m -XX:+ExitOnOutOfMemoryError}
      ${ep}_AUTH_PORT: "28101"
      ${ep}_AUTH_MANAGEMENT_PORT: "29101"${renderComposeI18nEnvLines(id)}${renderComposeMemberEnvLines(id)}
    depends_on:
      system:
        condition: service_healthy
    logging:
      driver: "json-file"
      options:
        max-size: "20m"
        max-file: "3"
    restart: unless-stopped

  gateway:
    image: \${GATEWAY_IMAGE:-\${IMAGE_REGISTRY:-registry.cn-chengdu.aliyuncs.com}/\${IMAGE_NAMESPACE:-${imageNs}}/${id.moduleNames.cloudGateway}:\${SERVER_TAG:-latest}}
    container_name: ${id.moduleNames.cloudGateway}
    env_file:
      - path: .env
        required: false
    ports:
      - "\${SERVER_BIND_HOST:-127.0.0.1}:\${${ep}_GATEWAY_PORT:-28100}:28100"
    extra_hosts:
      - "host.docker.internal:host-gateway"
    volumes:
      - gateway_logs:/opt/app/logs
    environment:
      TZ: \${TZ:-Asia/Shanghai}
      SPRING_PROFILES_ACTIVE: \${SPRING_PROFILES_ACTIVE:-prod}
      JAVA_TOOL_OPTIONS: \${CLOUD_GATEWAY_JAVA_OPTS:--Xms128m -Xmx256m -XX:+ExitOnOutOfMemoryError}
      ${ep}_GATEWAY_PORT: "28100"
      ${ep}_GATEWAY_MANAGEMENT_PORT: "29100"${renderComposeFileGatewayEnvLines(id)}${renderComposeDesktopGatewayEnvLines(id)}${renderComposePortalGatewayEnvLines(id)}
    depends_on:
      system:
        condition: service_healthy
      auth:
        condition: service_healthy
    logging:
      driver: "json-file"
      options:
        max-size: "20m"
        max-file: "3"
    restart: unless-stopped

${webServices}${renderComposeGotenbergService(id)}

volumes:
  system_logs: {}
  auth_logs: {}
  gateway_logs: {}
`;
}

/**
 * 生成可插拔扩展运行期环境变量开关段（含 full 模式保留的扩展环境变量，仅当声明变量非空时输出）。
 *
 * @param {object} id 派生标识对象
 * @returns {string} 环境变量开关文本（空串表示无扩展变量）
 */
function renderExtensionEnvTogglesSection(id) {
  const isFull = id.mode === 'full';
  const ep = isFull ? id.envPrefix : 'SOLID';
  const targetSpecs = isFull ? id.selectedExtensionSpecs || [] : id.allExtensionSpecs || [];
  if (targetSpecs.length === 0) return '';
  const selectedSet = new Set(id.selectedExtensions || []);
  const blocks = [];
  for (const spec of targetSpecs) {
    const specLines = [];
    const toggleVarSet = new Set(spec.runtimeToggleEnvVars || []);
    const envDefaults = spec.compose?.envDefaults || {};
    const orderedVars = Array.from(new Set([...(spec.compose?.envVars || []), ...toggleVarSet]));
    const enabledVal = !isFull && !id.extensionsExplicit ? 'false' : selectedSet.has(spec.id) ? 'true' : 'false';
    for (const rawVar of orderedVars) {
      if (!rawVar) continue;
      const envKey = isFull && rawVar.startsWith('SOLID_') ? `${ep}_${rawVar.slice('SOLID_'.length)}` : rawVar;
      const rawValue = toggleVarSet.has(rawVar) ? enabledVal : (envDefaults[rawVar] ?? '');
      const value =
        typeof rawValue === 'string' && id.brandShortName && /\bAteng Solid\b/.test(rawValue)
          ? rawValue.replace(/\bAteng Solid\b/g, id.brandShortName)
          : rawValue;
      specLines.push(`${envKey}=${value}`);
    }
    if (specLines.length === 0) continue;
    const markerId = spec.compose?.markerIds?.[0];
    if (markerId) {
      blocks.push(`# === EXT:${markerId}:START ===\n${specLines.join('\n')}\n# === EXT:${markerId}:END ===`);
    } else {
      blocks.push(specLines.join('\n'));
    }
  }
  if (blocks.length === 0) return '';
  return `# 可插拔扩展运行期开关\n${blocks.join('\n')}\n`;
}

/**
 * 生成按架构选型裁剪后的根 deploy/compose/.env.example。
 *
 * @param {object} id 派生标识对象
 * @returns {string} .env.example 内容
 */
export function renderRootDeployEnvExample(id) {
  const isFull = id.mode === 'full';
  const ep = id.envPrefix;
  const imageNs = isFull ? id.acrNamespace : 'atengk';
  const slugTitle = isFull ? id.projectSlug : 'ateng-solid';
  const defaultDeployMode = id.serverMode === 'cloud' ? 'cloud' : 'monolith';
  const webEntries = getDeployFrontendEntries(id);
  const hasAnyAdminWeb = id.keepAdminWeb || id.keepAdminWebVben;
  const portalUsesProfile = Boolean(id.keepPortalWeb && hasAnyAdminWeb);

  const webTagLines = webEntries.map(e => `${e.tagVar}=latest`);
  if (id.keepPortalWeb) webTagLines.push('PORTAL_WEB_TAG=latest');
  const webTags = webTagLines.join('\n');

  const webPortLines = webEntries.map(e => `${e.portVar}=${e.defaultPort}`);
  if (id.keepPortalWeb) webPortLines.push('PORTAL_WEB_PORT=28004');
  const webPorts = webPortLines.join('\n');

  const portalProfileComment = portalUsesProfile
    ? `\n# 按需启用对外企业官网门户服务（须与下方 ${ep}_EXT_PORTAL_ENABLED=true 配对开启，多 Profile 以逗号分隔）\n# COMPOSE_PROFILES=portal`
    : '';
  const portalRuntimeEnvBlock = id.keepPortalWeb
    ? `\n\n# 门户 SSR 容器运行期参数${portalUsesProfile ? '（启用 COMPOSE_PROFILES=portal 时生效）' : ''}\nPORTAL_NODE_OPTS=--max-old-space-size=256\n# 门户入口反代信任策略（默认 loopback；前置外层 HTTPS Nginx 转发时设为外层反代跳数 1 或 CIDR 列表）\nPORTAL_TRUST_PROXY=loopback\nPORTAL_CACHE_TTL_MS=30000\nPORTAL_CACHE_MAX_ENTRIES=1000\nPORTAL_UPSTREAM_TIMEOUT_MS=5000\nPORTAL_I18N_TIMEOUT_MS=1500\n# 可选静态兜底公网基址（仅后端站点未绑定 primaryDomain 时作静态兜底，严禁反射 Host，默认留空）\nPORTAL_PUBLIC_ORIGIN=${id.portalPublicOrigin || ''}`
    : '';

  const serverPorts = [];
  if (id.keepMonolith) serverPorts.push(`${ep}_SERVER_PORT=28100`);
  if (id.keepCloud) {
    serverPorts.push(`${ep}_GATEWAY_PORT=28100`, `${ep}_AUTH_PORT=28101`, `${ep}_SYSTEM_PORT=28102`, `${ep}_DUBBO_PORT=30102`);
  }

  const jvmLines = [];
  if (id.keepMonolith) jvmLines.push('SERVER_JAVA_OPTS=-Xms256m -Xmx512m -XX:+ExitOnOutOfMemoryError');
  if (id.keepCloud) {
    jvmLines.push(
      'CLOUD_SYSTEM_JAVA_OPTS=-Xms192m -Xmx384m -XX:+ExitOnOutOfMemoryError',
      'CLOUD_AUTH_JAVA_OPTS=-Xms192m -Xmx384m -XX:+ExitOnOutOfMemoryError',
      'CLOUD_GATEWAY_JAVA_OPTS=-Xms128m -Xmx256m -XX:+ExitOnOutOfMemoryError',
    );
  }

  const nacosBlock = id.keepCloud
    ? `
# ------------------------------------------------------------------------------
# 9. Cloud 微服务模式 Nacos 与网关代理配置
# ------------------------------------------------------------------------------
${ep}_NACOS_SERVER=host.docker.internal:8848
${ep}_NACOS_NAMESPACE=
${ep}_NACOS_GROUP=DEFAULT_GROUP
${ep}_NACOS_USERNAME=
${ep}_NACOS_PASSWORD=
# 经过双层反代（外层 HTTPS Nginx + 前端容器 Nginx）时改为 2，单层反代保持 1
${ep}_GATEWAY_TRUSTED_PROXY_COUNT=1`
    : '';

  return `# ==============================================================================
# ${slugTitle} 服务器全栈聚合部署环境变量模板
# 用法：在服务器部署目录复制为 .env 后填写实际配置（.env 已被 .gitignore 忽略，严禁入库）
# ==============================================================================

# ------------------------------------------------------------------------------
# 1. 部署模式与镜像源配置（默认拉取阿里云 ACR 成都镜像源）
# ------------------------------------------------------------------------------
DEPLOY_MODE=${defaultDeployMode}${portalProfileComment}

IMAGE_REGISTRY=registry.cn-chengdu.aliyuncs.com
IMAGE_NAMESPACE=${imageNs}
SERVER_TAG=latest
${webTags}

# ------------------------------------------------------------------------------
# 2. 时区、绑定地址与宿主机端口映射（后端默认仅本机回环监听）
# ------------------------------------------------------------------------------
TZ=Asia/Shanghai
SPRING_PROFILES_ACTIVE=prod
BIND_HOST=0.0.0.0
SERVER_BIND_HOST=127.0.0.1
${webPorts}
${serverPorts.join('\n')}

# ------------------------------------------------------------------------------
# 3. JVM 内存参数
# ------------------------------------------------------------------------------
${jvmLines.join('\n')}${portalRuntimeEnvBlock}

# ------------------------------------------------------------------------------
# 4. 数据库与 Flyway 迁移
# 安全提示：首次建表完成后及多实例扩容前请改为 ${ep}_FLYWAY_ENABLED=false；
#           跨公网或合规数据库请改用 useSSL=true&allowPublicKeyRetrieval=false
# ------------------------------------------------------------------------------
${ep}_DB_URL=jdbc:mysql://host.docker.internal:3306/${id.dbName}?useUnicode=true&characterEncoding=utf8&serverTimezone=Asia/Shanghai&useSSL=false&allowPublicKeyRetrieval=true
${ep}_DB_USERNAME=YOUR_DB_USERNAME
${ep}_DB_PASSWORD=YOUR_DB_PASSWORD
${ep}_FLYWAY_ENABLED=true

# ------------------------------------------------------------------------------
# 5. Redis 缓存与会话存储
# ------------------------------------------------------------------------------
${ep}_REDIS_HOST=host.docker.internal
${ep}_REDIS_PORT=6379
${ep}_REDIS_PASSWORD=YOUR_REDIS_PASSWORD
${ep}_REDIS_DATABASE=0

# ------------------------------------------------------------------------------
# 6. 字段加密与在线会话句柄密钥（prod 模式必填）
# ------------------------------------------------------------------------------
${ep}_CRYPTO_SECRET_KEY=YOUR_CRYPTO_SECRET_KEY
${ep}_AUTH_SESSION_HANDLE_SECRET=YOUR_SESSION_HANDLE_SECRET

# ------------------------------------------------------------------------------
# 7. 对象存储
# 外链提示：容器内若用 host.docker.internal 访问 S3，公网浏览器无法解析；
#           浏览器直传/头像预签名请填写浏览器可达的 ${ep}_S3_PRESIGN_ENDPOINT，公开直链请填写 ${ep}_S3_DOMAIN
# ------------------------------------------------------------------------------
${ep}_STORAGE_TYPE=s3
${ep}_S3_ENDPOINT=http://host.docker.internal:9000
${ep}_S3_PRESIGN_ENDPOINT=
${ep}_S3_BUCKET=YOUR_S3_BUCKET
${ep}_S3_ACCESS_KEY=YOUR_S3_ACCESS_KEY
${ep}_S3_SECRET_KEY=YOUR_S3_SECRET_KEY
${ep}_S3_REGION=us-east-1
${ep}_S3_PATH_STYLE=true
${ep}_S3_DOMAIN=
${ep}_S3_AUTO_CREATE_BUCKET=true

# ------------------------------------------------------------------------------
# 8. 业务开关、可信代理与首次初始化
# ------------------------------------------------------------------------------
${ep}_TENANT_ENABLED=false
${ep}_AUTH_CAPTCHA_ENABLED=true
${ep}_INIT_SUPER_ADMIN_PASSWORD=
# 前置 Nginx / 容器反代 / 云 SLB 时务必填写可信代理网段 CIDR（逗号分隔），避免全员共享同一限流/锁定桶
${ep}_TRUSTED_PROXIES=
# 可选安全与会话微调（默认值见 application-prod.yml）
# ${ep}_SATOKEN_ACTIVE_TIMEOUT=30m
# ${ep}_CORS_ENABLED=false
# ${ep}_CORS_ALLOWED_ORIGINS=
# ${ep}_CORS_ALLOWED_CUSTOM_SCHEMES=
# ${ep}_CORS_ALLOW_CREDENTIALS=false
${renderExtensionEnvTogglesSection(id)}${nacosBlock}
`;
}

/**
 * 生成按架构选型裁剪后的根 deploy/compose/deploy.sh。
 *
 * @param {object} id 派生标识对象
 * @returns {string} deploy.sh 内容
 */
export function renderRootDeploySh(id) {
  const isFull = id.mode === 'full';
  const slugTitle = isFull ? id.projectSlug : 'ateng-solid';
  const webEntries = getDeployFrontendEntries(id);
  const hasAnyAdminWeb = id.keepAdminWeb || id.keepAdminWebVben;
  const portalUsesProfile = Boolean(id.keepPortalWeb && hasAnyAdminWeb);
  const webServiceNames = [...webEntries.map(e => e.serviceName), ...(id.keepPortalWeb ? ['portal-web'] : [])];
  const webContainerNames = [...webEntries.map(e => e.repoName), ...(id.keepPortalWeb ? [id.portalWebRepoName] : [])];
  const supportsSwitch = id.serverMode === 'both';
  const defaultMode = id.serverMode === 'cloud' ? 'cloud' : 'monolith';

  const modeCases = [];
  if (id.keepMonolith) {
    modeCases.push("    monolith) printf 'compose.yaml' ;;");
  }
  if (id.keepCloud) {
    modeCases.push("    cloud) printf 'compose.cloud.yaml' ;;");
  }

  const allTargetDesc = hasAnyAdminWeb
    ? portalUsesProfile
      ? '当前模式全部已激活服务（后端 + 已选管理端；启用 COMPOSE_PROFILES=portal 时含门户）'
      : '当前模式全部服务（后端 + 已选管理端）'
    : '当前模式全部服务（后端 + 对外企业官网门户）';
  const targetHelp = [`  all                 ${allTargetDesc}`];
  if (id.serverMode === 'both') {
    targetHelp.push('  backend | server    后端服务（monolith -> server；cloud -> system auth gateway）');
  } else if (id.serverMode === 'cloud') {
    targetHelp.push('  backend | server    微服务后端（system -> auth -> gateway）');
  } else {
    targetHelp.push('  backend | server    单体后端 server');
  }
  if (id.keepCloud) {
    targetHelp.push(`  system              仅 ${id.moduleNames.cloudSystem}（仅 cloud 模式）`);
    targetHelp.push(`  auth                仅 ${id.moduleNames.cloudAuth}（仅 cloud 模式）`);
    targetHelp.push(`  gateway             仅 ${id.moduleNames.cloudGateway}（仅 cloud 模式）`);
  }
  for (const name of webServiceNames) {
    if (name === 'portal-web') {
      targetHelp.push(
        `  portal-web          仅对外企业官网门户容器${portalUsesProfile ? '（需在 .env 开启 COMPOSE_PROFILES=portal）' : ''}`,
      );
    } else {
      targetHelp.push(`  ${name.padEnd(18)}  仅 ${name} 管理端容器`);
    }
  }

  const portalProfileGuardBlock = portalUsesProfile
    ? `
is_portal_profile_active() {
  local raw_profiles=""
  if [[ -n "\${COMPOSE_PROFILES:-}" ]]; then
    raw_profiles="\${COMPOSE_PROFILES}"
  fi
  if [[ -f "\${SCRIPT_DIR}/.env" ]]; then
    local env_profiles=""
    env_profiles="$(read_env_value "COMPOSE_PROFILES" "\${SCRIPT_DIR}/.env")"
    if [[ -n "\${env_profiles}" ]]; then
      if [[ -n "\${raw_profiles}" ]]; then
        raw_profiles="\${raw_profiles},\${env_profiles}"
      else
        raw_profiles="\${env_profiles}"
      fi
    fi
  fi
  [[ -n "\${raw_profiles}" ]] || return 1

  local item trimmed
  local -a profile_items=()
  IFS=',' read -r -a profile_items <<< "\${raw_profiles}"
  for item in "\${profile_items[@]}"; do
    trimmed="$(printf '%s' "\${item}" | sed -E "s/^[[:space:]]+//; s/[[:space:]]+$//; s/^\\"(.*)\\"$/\\1/; s/^'(.*)'$/\\1/")"
    if [[ "\${trimmed}" == "portal" ]]; then
      return 0
    fi
  done
  return 1
}

is_portal_container_running() {
  local cid="" status=""
  cid="$(docker ps -aq --filter "name=^/${id.portalWebRepoName}$" 2>/dev/null | head -n 1 || true)"
  [[ -n "\${cid}" ]] || return 1
  status="$(docker inspect --format '{{.State.Status}}' "\${cid}" 2>/dev/null || true)"
  [[ "\${status}" == "running" || "\${status}" == "restarting" ]]
}

enforce_portal_profile_guard() {
  [[ "\${TARGET}" == "portal-web" ]] || return 0
  if is_portal_profile_active; then
    return 0
  fi

  case "\${ACTION}" in
    update)
      if ! is_portal_container_running; then
        log_info "当前环境未启用 portal Profile (COMPOSE_PROFILES 不含 portal)，已静默跳过 portal-web 更新"
        exit 0
      fi
      log_warn "检测到宿主机存在运行中的 ${id.portalWebRepoName} 容器，但 COMPOSE_PROFILES 未包含 portal；建议在 .env 补齐 COMPOSE_PROFILES=portal"
      ;;
    start|restart|pull)
      log_err "当前环境未启用 portal Profile（COMPOSE_PROFILES 不含 portal），已拦截 \${ACTION} portal-web。"
      log_err "如需启用门户容器，请在 \${SCRIPT_DIR}/.env 中配置：COMPOSE_PROFILES=portal 与 ${id.envPrefix}_EXT_PORTAL_ENABLED=true（多 Profile 用逗号分隔）。"
      exit 1
      ;;
  esac
}
`
    : '';

  const backendCase =
    id.serverMode === 'monolith'
      ? '      SERVICES=(server)'
      : id.serverMode === 'cloud'
        ? '      SERVICES=(system auth gateway)'
        : `      if [[ "\${MODE}" == "monolith" ]]; then\n        SERVICES=(server)\n      else\n        SERVICES=(system auth gateway)\n      fi`;

  const cloudShellCase = id.keepCloud
    ? `    system|auth|gateway)
      ${
        supportsSwitch
          ? 'if [[ "${MODE}" != "cloud" ]]; then\n        log_err "目标 ${TARGET} 仅适用于 cloud 模式（请切换 cloud 模式或传入 --mode cloud）"\n        exit 1\n      fi\n      '
          : ''
      }SERVICES=("\${TARGET}")
      ;;`
    : '';

  const detectActiveModeFn = supportsSwitch
    ? `detect_active_mode() {
  local mono_up=false cloud_up=false
  if is_compose_service_running "compose.yaml" server; then
    mono_up=true
  fi
  if is_compose_service_running "compose.cloud.yaml" system auth gateway; then
    cloud_up=true
  fi

  if [[ "\${mono_up}" == true && "\${cloud_up}" == true ]]; then
    printf 'mixed'
    return 0
  fi
  if [[ "\${cloud_up}" == true ]]; then
    printf 'cloud'
    return 0
  fi
  if [[ "\${mono_up}" == true ]]; then
    printf 'monolith'
    return 0
  fi

  local cid upstream=""
  for cname in ${webContainerNames.join(' ')}; do
    cid="$(docker ps -q --filter "name=^/\${cname}$" --filter "status=running" 2>/dev/null || true)"
    if [[ -n "\${cid}" ]]; then
      upstream="$(docker inspect --format '{{range .Config.Env}}{{println .}}{{end}}' "\${cid}" 2>/dev/null | grep -E '^API_UPSTREAM=' | head -n 1 || true)"
      if [[ "\${upstream}" == *"gateway:"* ]]; then
        printf 'cloud'
        return 0
      elif [[ "\${upstream}" == *"server:"* ]]; then
        printf 'monolith'
        return 0
      fi
    fi
  done

  printf 'stopped'
}`
    : id.serverMode === 'cloud'
      ? `detect_active_mode() {
  if is_compose_service_running "compose.cloud.yaml" system auth gateway; then
    printf 'cloud'
    return 0
  fi
  local cid
  for cname in ${webContainerNames.join(' ')}; do
    cid="$(docker ps -q --filter "name=^/\${cname}$" --filter "status=running" 2>/dev/null || true)"
    if [[ -n "\${cid}" ]]; then
      printf 'cloud'
      return 0
    fi
  done
  printf 'stopped'
}`
      : `detect_active_mode() {
  if is_compose_service_running "compose.yaml" server; then
    printf 'monolith'
    return 0
  fi
  local cid
  for cname in ${webContainerNames.join(' ')}; do
    cid="$(docker ps -q --filter "name=^/\${cname}$" --filter "status=running" 2>/dev/null || true)"
    if [[ -n "\${cid}" ]]; then
      printf 'monolith'
      return 0
    fi
  done
  printf 'stopped'
}`;

  const switchHelpers = supportsSwitch
    ? `persist_deploy_mode() {
  local target_mode="$1"
  local env_file="\${SCRIPT_DIR}/.env"
  local tmp_file mode_perm
  tmp_file="$(mktemp "\${SCRIPT_DIR}/.env.tmp.XXXXXX")"
  trap 'rm -f "\${tmp_file}"' RETURN

  mode_perm="$(stat -c '%a' "\${env_file}" 2>/dev/null || echo 600)"
  if grep -qE '^[[:space:]]*DEPLOY_MODE=' "\${env_file}"; then
    awk -v m="\${target_mode}" '
      {
        sub(/\\r$/, "")
        if ($0 ~ /^[[:space:]]*DEPLOY_MODE=/) {
          print "DEPLOY_MODE=" m
        } else {
          print $0
        }
      }
    ' "\${env_file}" > "\${tmp_file}"
  else
    {
      tr -d '\\r' < "\${env_file}"
      printf '\\nDEPLOY_MODE=%s\\n' "\${target_mode}"
    } > "\${tmp_file}"
  fi
  chmod "\${mode_perm}" "\${tmp_file}" 2>/dev/null || chmod 600 "\${tmp_file}"
  mv "\${tmp_file}" "\${env_file}"
  trap - RETURN
  log_ok "已持久化更新 \${env_file} 中的 DEPLOY_MODE=\${target_mode}"
}

stop_opposite_mode_backend() {
  case "\${TARGET}" in
    all|backend|server|gateway)
      ;;
    *)
      return 0
      ;;
  esac

  local opposite_file=""
  local opposite_services=()
  if [[ "\${MODE}" == "cloud" ]]; then
    opposite_file="compose.yaml"
    opposite_services=(server)
  else
    opposite_file="compose.cloud.yaml"
    opposite_services=(gateway auth system)
  fi

  [[ -f "\${opposite_file}" ]] || return 0

  local existing_ids
  existing_ids="$(docker compose -f "\${opposite_file}" ps -aq "\${opposite_services[@]}" 2>/dev/null || true)"
  if [[ -n "\${existing_ids}" ]]; then
    log_info "检测到对端模式残留容器，正在停止并清理以释放共享端口 28100..."
    docker compose -f "\${opposite_file}" rm -sf "\${opposite_services[@]}"
    if [[ "\${TARGET}" != "all" ]]; then
      log_warn "跨模式单端操作后前端 API_UPSTREAM 仍可能指向旧后端，建议执行 ./deploy.sh switch \${MODE} 或 ./deploy.sh update all --mode \${MODE}"
    fi
  fi
}

`
    : 'stop_opposite_mode_backend() {\n  return 0\n}\n\n';

  const switchHelpLine = supportsSwitch
    ? `  switch  <monolith|cloud>\n                      安全切换部署模式（释放 28100 端口并联动重建前端上游；\n                      默认仅切换运行态不改 .env，传 --persist 才持久化）`
    : '';
  const switchOptionsHelp = supportsSwitch
    ? `  --mode <模式>       显式指定部署模式：monolith | cloud\n  --pull              switch 时先拉取目标模式最新镜像\n  --persist           switch 时同步将 DEPLOY_MODE 写回 .env\n`
    : '';
  const switchExamples = supportsSwitch
    ? `\n  ./deploy.sh switch cloud --pull\n  ./deploy.sh switch monolith --persist\n  ./deploy.sh logs -f -n 200 gateway`
    : `\n  ./deploy.sh logs -f -n 200 ${id.serverMode === 'cloud' ? 'gateway' : 'server'}`;

  const switchOptParse = supportsSwitch
    ? `    --mode)
      [[ $# -ge 2 ]] || { log_err "--mode 缺少参数值"; exit 1; }
      MODE="$2"; MODE_SET=true; shift 2 ;;
    --mode=*)
      MODE="\${1#*=}"; MODE_SET=true; shift ;;
    --persist)
      PERSIST=true; shift ;;
    --pull)
      SWITCH_PULL=true; shift ;;`
    : '';

  const allowedActions = supportsSwitch
    ? 'start|stop|restart|down|update|switch|status|logs|pull|prune'
    : 'start|stop|restart|down|update|status|logs|pull|prune';

  const modeResolveBlock = supportsSwitch
    ? `if [[ "\${ACTION}" == "switch" ]]; then
  if [[ "\${TARGET_SET}" == false ]]; then
    log_err "switch 命令必须指定目标模式：monolith 或 cloud"
    exit 1
  fi
  if [[ "\${TARGET}" != "monolith" && "\${TARGET}" != "cloud" ]]; then
    log_err "switch 仅支持切换为 monolith 或 cloud，收到：\${TARGET}"
    exit 1
  fi
  if [[ "\${MODE_SET}" == true && "\${MODE}" != "\${TARGET}" ]]; then
    log_err "switch 目标模式 (\${TARGET}) 与 --mode (\${MODE}) 冲突"
    exit 1
  fi
  MODE="\${TARGET}"
  TARGET="all"
else
  if [[ "\${MODE_SET}" == false ]]; then
    case "\${ACTION}" in
      stop|restart|status|logs)
        if [[ "\${ACTION}" == "logs" && ( "\${TARGET}" == "system" || "\${TARGET}" == "auth" || "\${TARGET}" == "gateway" ) ]]; then
          MODE="cloud"
        elif [[ "\${ACTIVE_MODE}" == "monolith" || "\${ACTIVE_MODE}" == "cloud" ]]; then
          MODE="\${ACTIVE_MODE}"
        else
          MODE="\${DEFAULT_MODE}"
        fi
        ;;
      *)
        MODE="\${DEFAULT_MODE}"
        ;;
    esac
  fi
fi`
    : `MODE="\${DEFAULT_MODE}"`;

  const switchCaseBlock = supportsSwitch
    ? `
  switch)
    log_info "部署目录：\${SCRIPT_DIR} | 切换模式：\${ACTIVE_MODE} -> \${MODE} (\${COMPOSE_FILE}) | 持久化(.env)：\${PERSIST}"
    if [[ "\${SWITCH_PULL}" == true ]]; then
      log_info "[1/3] 拉取 \${MODE} 模式最新镜像..."
      docker compose -f "\${COMPOSE_FILE}" pull
    else
      log_info "[1/3] 复用本地缓存镜像（如需更新请追加 --pull）..."
    fi
    log_info "[2/3] 清理对端模式后端容器并重建 \${MODE} 全栈..."
    stop_opposite_mode_backend
    cleanup_detached_network_containers
    docker compose -f "\${COMPOSE_FILE}" up -d --remove-orphans --wait --wait-timeout "\${WAIT_TIMEOUT}"
    if [[ "\${PERSIST}" == true ]]; then
      persist_deploy_mode "\${MODE}"
    else
      log_info "提示：未修改 .env 中的 DEPLOY_MODE=\${DEFAULT_MODE}（仅临时运行 \${MODE} 模式；如需持久化请传 --persist）"
    fi
    log_ok "[3/3] 已切换至 \${MODE} 模式并全部健康就绪："
    docker compose -f "\${COMPOSE_FILE}" ps
    ;;`
    : '';

  const statusOppositeBlock = supportsSwitch
    ? `    opp_file=""
    opp_services=()
    if [[ "\${MODE}" == "cloud" ]]; then
      opp_file="compose.yaml"
      opp_services=(server)
    else
      opp_file="compose.cloud.yaml"
      opp_services=(gateway auth system)
    fi
    if [[ -f "\${opp_file}" ]]; then
      opp_ids="$(docker compose -f "\${opp_file}" ps -aq "\${opp_services[@]}" 2>/dev/null || true)"
      if [[ -n "\${opp_ids}" ]]; then
        printf "\\n"
        log_warn "检测到对端模式 (\${opp_file}) 存在以下残留容器："
        docker compose -f "\${opp_file}" ps "\${opp_services[@]}"
      fi
    fi`
    : '';

  return `#!/usr/bin/env bash
# ==============================================================================
# ${slugTitle} 全栈容器全生命周期管理脚本（可独立放置于服务器部署目录运行）
#
# @author ${id.options.replaceAuthor ? id.authorName : 'Ateng'}
# @since 2026-12-02
# ==============================================================================

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "\${BASH_SOURCE[0]}")" && pwd)"

ACTION=""
TARGET="all"
TARGET_SET=false
MODE=""
MODE_SET=false
WAIT_TIMEOUT=180
NO_PRUNE=false
PERSIST=false
SWITCH_PULL=false
REMOVE_VOLUMES=false
FOLLOW=false
LOG_LINES=100

log_info() { printf "[INFO] %s\\n" "$1"; }
log_ok() { printf "[OK] %s\\n" "$1"; }
log_warn() { printf "[WARN] %s\\n" "$1"; }
log_err() { printf "[ERROR] %s\\n" "$1" >&2; }

show_help() {
  cat <<'EOF'
用法: ./deploy.sh <命令> [目标|模式] [选项]

生命周期命令:
  start   [目标]      启动目标服务（不拉取镜像）
  stop    [目标]      停止目标服务（保留容器与数据卷）
  restart [目标]      重启目标服务并等待健康就绪
  down                停止并移除应用容器与网络（默认保留数据卷）
  update  [目标]      拉取最新镜像、滚动重建并等待健康（默认清理悬空镜像）
${switchHelpLine ? switchHelpLine + '\n' : ''}  status  [目标]      显示默认/活跃模式及容器运行状态
  logs    [目标]      查看服务日志（默认最近 100 行）
  pull    [目标]      仅拉取目标镜像
  prune               清理悬空镜像缓存 (docker image prune -f)
  help                显示本帮助信息

目标 (默认 all):
${targetHelp.join('\n')}

常用选项:
${switchOptionsHelp}  --wait-timeout <秒> 等待容器健康就绪超时秒数（默认 180）
  --no-prune          update 时跳过悬空镜像清理
  --volumes, -v       down 时一并删除持久化命名卷（谨慎使用）
  -f, --follow        logs 时持续跟踪日志输出
  -n, --lines <行数>  logs 输出行数（默认 100）
  -h, --help          显示本帮助信息

示例:
  ./deploy.sh status
  ./deploy.sh start
  ./deploy.sh update backend${switchExamples}
EOF
}

read_env_value() {
  local key="$1" file="$2" line
  line="$(grep -E "^[[:space:]]*\${key}=" "\${file}" | tail -n 1 || true)"
  [[ -z "\${line}" ]] && return 0
  line="\${line#*=}"
  line="\${line%$'\\r'}"
  line="$(printf '%s' "\${line}" | sed -E "s/^[[:space:]]+//; s/[[:space:]]+$//; s/^\\"(.*)\\"$/\\1/; s/^'(.*)'$/\\1/")"
  printf '%s' "\${line}"
}

compose_file_for_mode() {
  case "$1" in
${modeCases.join('\n')}
    *) return 1 ;;
  esac
}

is_compose_service_running() {
  local file="$1"
  shift
  [[ -f "\${file}" ]] || return 1
  local cids cid status
  cids="$(docker compose -f "\${file}" ps -q "$@" 2>/dev/null || true)"
  [[ -n "\${cids}" ]] || return 1
  while IFS= read -r cid; do
    [[ -n "\${cid}" ]] || continue
    status="$(docker inspect --format '{{.State.Status}}' "\${cid}" 2>/dev/null || true)"
    if [[ "\${status}" == "running" || "\${status}" == "restarting" ]]; then
      return 0
    fi
  done <<< "\${cids}"
  return 1
}

${detectActiveModeFn}

${switchHelpers}cleanup_detached_network_containers() {
  local cids=""
  if [[ "\${TARGET}" == "all" ]]; then
    cids="$(docker compose -f "\${COMPOSE_FILE}" ps -aq 2>/dev/null || true)"
  else
    cids="$(docker compose -f "\${COMPOSE_FILE}" ps -aq "\${SERVICES[@]}" 2>/dev/null || true)"
  fi
  [[ -n "\${cids}" ]] || return 0

  local cid meta net_mode net_count cname
  while IFS= read -r cid; do
    [[ -n "\${cid}" ]] || continue
    meta="$(docker inspect --format '{{.HostConfig.NetworkMode}}|{{len .NetworkSettings.Networks}}|{{.Name}}' "\${cid}" 2>/dev/null || true)"
    IFS='|' read -r net_mode net_count cname <<< "\${meta}"
    if [[ -n "\${net_mode}" && "\${net_mode}" != "none" && "\${net_mode}" != "host" && "\${net_mode}" != container:* && "\${net_count:-0}" == "0" ]]; then
      log_info "检测到残缺无网络容器 \${cname#/} (NetworkMode=\${net_mode}, Networks=0)，正在强制移除以便重建..."
      docker rm -f "\${cid}" >/dev/null
    fi
  done <<< "\${cids}"
}

resolve_services() {
  SERVICES=()
  case "\${TARGET}" in
    all)
      ;;
    backend|server)
${backendCase}
      ;;
${cloudShellCase ? cloudShellCase + '\n' : ''}    ${webServiceNames.join('|')})
      SERVICES=("\${TARGET}")
      ;;
    *)
      log_err "不支持的目标：\${TARGET}"
      show_help >&2
      exit 1
      ;;
  esac
}
${portalProfileGuardBlock}
if [[ $# -eq 0 ]]; then
  show_help
  exit 0
fi

while [[ $# -gt 0 ]]; do
  case "$1" in
${switchOptParse ? switchOptParse + '\n' : ''}    --wait-timeout)
      [[ $# -ge 2 ]] || { log_err "--wait-timeout 缺少参数值"; exit 1; }
      WAIT_TIMEOUT="$2"; shift 2 ;;
    --wait-timeout=*)
      WAIT_TIMEOUT="\${1#*=}"; shift ;;
    --no-prune)
      NO_PRUNE=true; shift ;;
    --volumes|-v)
      REMOVE_VOLUMES=true; shift ;;
    -f|--follow)
      FOLLOW=true; shift ;;
    -n|--lines)
      [[ $# -ge 2 ]] || { log_err "$1 缺少行数参数"; exit 1; }
      LOG_LINES="$2"; shift 2 ;;
    --lines=*)
      LOG_LINES="\${1#*=}"; shift ;;
    -h|--help)
      show_help; exit 0 ;;
    -*)
      log_err "未知选项：$1"; show_help >&2; exit 1 ;;
    *)
      if [[ -z "\${ACTION}" ]]; then
        ACTION="$1"
      elif [[ "\${TARGET_SET}" == false ]]; then
        TARGET="$1"; TARGET_SET=true
      else
        log_err "多余的位置参数：$1"; show_help >&2; exit 1
      fi
      shift ;;
  esac
done

case "\${ACTION}" in
  help|"")
    show_help; exit 0 ;;
  ${allowedActions})
    ;;
  *)
    log_err "未知命令：\${ACTION}"; show_help >&2; exit 1 ;;
esac

if ! [[ "\${WAIT_TIMEOUT}" =~ ^[0-9]+$ ]] || [[ "\${WAIT_TIMEOUT}" -le 0 ]]; then
  log_err "--wait-timeout 必须为正整数秒：\${WAIT_TIMEOUT}"
  exit 1
fi

if ! [[ "\${LOG_LINES}" =~ ^[0-9]+$ ]] || [[ "\${LOG_LINES}" -le 0 ]]; then
  log_err "--lines 必须为正整数：\${LOG_LINES}"
  exit 1
fi

cd "\${SCRIPT_DIR}"

if [[ "\${ACTION}" == "prune" ]]; then
  if [[ "\${TARGET_SET}" == true ]]; then
    log_err "prune 命令不接受目标参数：\${TARGET}"
    exit 1
  fi
  log_info "正在清理悬空 Docker 镜像缓存..."
  docker image prune -f
  log_ok "镜像清理完成。"
  exit 0
fi

if [[ ! -f ".env" ]]; then
  log_err "未找到 \${SCRIPT_DIR}/.env，请先执行：cp .env.example .env 并填写实际配置"
  exit 1
fi

DEFAULT_MODE="$(read_env_value "DEPLOY_MODE" ".env")"
DEFAULT_MODE="\${DEFAULT_MODE:-${defaultMode}}"
ACTIVE_MODE="$(detect_active_mode)"

${modeResolveBlock}

if ! COMPOSE_FILE="$(compose_file_for_mode "\${MODE}")"; then
  log_err "不支持的部署模式：\${MODE}"
  exit 1
fi

if [[ ! -f "\${COMPOSE_FILE}" ]]; then
  log_err "未找到编排文件：\${SCRIPT_DIR}/\${COMPOSE_FILE}"
  exit 1
fi

if [[ "\${ACTION}" == "down" && "\${TARGET_SET}" == true ]]; then
  log_err "down 命令面向全栈清理，不接受单服务目标参数：\${TARGET}"
  exit 1
fi

resolve_services
${portalUsesProfile ? 'enforce_portal_profile_guard\n' : ''}
case "\${ACTION}" in
  start)
    log_info "部署目录：\${SCRIPT_DIR} | 模式：\${MODE} (\${COMPOSE_FILE}) | 动作：start | 目标：\${TARGET}"
    stop_opposite_mode_backend
    cleanup_detached_network_containers
    if [[ "\${TARGET}" == "all" ]]; then
      docker compose -f "\${COMPOSE_FILE}" up -d --remove-orphans --wait --wait-timeout "\${WAIT_TIMEOUT}"
    else
      for svc in "\${SERVICES[@]}"; do
        log_info "正在启动服务：\${svc}"
        docker compose -f "\${COMPOSE_FILE}" up -d --no-deps --wait --wait-timeout "\${WAIT_TIMEOUT}" "\${svc}"
      done
    fi
    log_ok "启动完成，当前容器状态："
    docker compose -f "\${COMPOSE_FILE}" ps
    ;;

  stop)
    log_info "部署目录：\${SCRIPT_DIR} | 模式：\${MODE} (\${COMPOSE_FILE}) | 动作：stop | 目标：\${TARGET}"
    if [[ "\${TARGET}" == "all" ]]; then
      docker compose -f "\${COMPOSE_FILE}" stop
    else
      docker compose -f "\${COMPOSE_FILE}" stop "\${SERVICES[@]}"
    fi
    log_ok "已停止目标服务。"
    ;;

  restart)
    log_info "部署目录：\${SCRIPT_DIR} | 模式：\${MODE} (\${COMPOSE_FILE}) | 动作：restart | 目标：\${TARGET}"
    stop_opposite_mode_backend
    cleanup_detached_network_containers
    if [[ "\${TARGET}" == "all" ]]; then
      if [[ -n "$(docker compose -f "\${COMPOSE_FILE}" ps -q 2>/dev/null || true)" ]]; then
        docker compose -f "\${COMPOSE_FILE}" restart
      fi
      docker compose -f "\${COMPOSE_FILE}" up -d --no-recreate --remove-orphans --wait --wait-timeout "\${WAIT_TIMEOUT}"
    else
      for svc in "\${SERVICES[@]}"; do
        if [[ -n "$(docker compose -f "\${COMPOSE_FILE}" ps -q "\${svc}" 2>/dev/null || true)" ]]; then
          log_info "正在重启服务：\${svc}"
          docker compose -f "\${COMPOSE_FILE}" restart "\${svc}"
        fi
        docker compose -f "\${COMPOSE_FILE}" up -d --no-recreate --no-deps --wait --wait-timeout "\${WAIT_TIMEOUT}" "\${svc}"
      done
    fi
    log_ok "重启完成并已健康就绪："
    docker compose -f "\${COMPOSE_FILE}" ps
    ;;

  down)
    log_info "部署目录：\${SCRIPT_DIR} | 模式：\${MODE} (\${COMPOSE_FILE}) | 动作：down | 清理卷：\${REMOVE_VOLUMES}"
    stop_opposite_mode_backend
    down_args=(--remove-orphans)
    if [[ "\${REMOVE_VOLUMES}" == true ]]; then
      down_args+=(--volumes)
    fi
    docker compose -f "\${COMPOSE_FILE}" down "\${down_args[@]}"
    log_ok "已停止并移除应用容器与默认网络。"
    ;;

  pull)
    log_info "部署目录：\${SCRIPT_DIR} | 模式：\${MODE} (\${COMPOSE_FILE}) | 动作：pull | 目标：\${TARGET}"
    if [[ "\${TARGET}" == "all" ]]; then
      docker compose -f "\${COMPOSE_FILE}" pull
    else
      docker compose -f "\${COMPOSE_FILE}" pull "\${SERVICES[@]}"
    fi
    log_ok "镜像拉取完成。"
    ;;

  update)
    log_info "部署目录：\${SCRIPT_DIR} | 模式：\${MODE} (\${COMPOSE_FILE}) | 动作：update | 目标：\${TARGET}"
    log_info "[1/3] 拉取最新容器镜像..."
    if [[ "\${TARGET}" == "all" ]]; then
      docker compose -f "\${COMPOSE_FILE}" pull
    else
      docker compose -f "\${COMPOSE_FILE}" pull "\${SERVICES[@]}"
    fi
    stop_opposite_mode_backend
    cleanup_detached_network_containers
    log_info "[2/3] 重建并等待目标容器健康就绪..."
    if [[ "\${TARGET}" == "all" ]]; then
      docker compose -f "\${COMPOSE_FILE}" up -d --remove-orphans --wait --wait-timeout "\${WAIT_TIMEOUT}"
    else
      for svc in "\${SERVICES[@]}"; do
        log_info "正在更新服务：\${svc}"
        docker compose -f "\${COMPOSE_FILE}" up -d --no-deps --wait --wait-timeout "\${WAIT_TIMEOUT}" "\${svc}"
      done
    fi
    if [[ "\${NO_PRUNE}" == false ]]; then
      log_info "[3/3] 清理悬空镜像缓存..."
      docker image prune -f >/dev/null
    else
      log_info "[3/3] 已跳过镜像清理 (--no-prune)"
    fi
    log_ok "更新完成，当前容器状态："
    docker compose -f "\${COMPOSE_FILE}" ps
    ;;
${switchCaseBlock}
  status)
    printf "部署目录: %s\\n" "\${SCRIPT_DIR}"
    printf ".env 默认模式 (DEPLOY_MODE): %s\\n" "\${DEFAULT_MODE}"
    printf "当前实测活跃模式: %s\\n" "\${ACTIVE_MODE}"
    printf "当前展示编排: %s (%s)\\n\\n" "\${MODE}" "\${COMPOSE_FILE}"
    if [[ "\${TARGET}" == "all" ]]; then
      docker compose -f "\${COMPOSE_FILE}" ps
    else
      docker compose -f "\${COMPOSE_FILE}" ps "\${SERVICES[@]}"
    fi
${statusOppositeBlock}
    ;;

  logs)
    log_args=(--tail "\${LOG_LINES}")
    if [[ "\${FOLLOW}" == true ]]; then
      log_args+=(-f)
    fi
    if [[ "\${TARGET}" == "all" ]]; then
      docker compose -f "\${COMPOSE_FILE}" logs "\${log_args[@]}"
    else
      docker compose -f "\${COMPOSE_FILE}" logs "\${log_args[@]}" "\${SERVICES[@]}"
    fi
    ;;
esac
`;
}
