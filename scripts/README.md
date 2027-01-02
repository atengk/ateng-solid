# scripts · 根工作区治理、运行时编排与工程自动化脚本手册

> 一句话定位：位于 `ateng-solid` 根工作区的 POSIX Bash 工具箱，统一承载多仓聚合治理（`workspace.sh`）、全栈本地运行时与 E2E 结合测试编排（`solid.sh`）、脚手架白标定制入口（`customize.sh` + [`customize/`](./customize/README.md)）、规范化提交（`commit.sh`）以及 SemVer 防呆发版（`release.sh`）。

---

## 0. 根工作区脚本全景速查矩阵

| 脚本 / 目录 | 核心职责 | 主要子命令 / 运行模式 | 运行前置依赖 | 适用场景 | 详规 / 扩展文档 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| [`workspace.sh`](./workspace.sh) | 多仓聚合工作区治理、公共规约与定制工具单源同步 | `status` / `init` / `sync` / `sync-rules` / `check-rules` / `sync-tools` / `check-tools` / `customize` / `checkout` | Git、Bash（可选 Java / Maven / Node / pnpm / Flutter / Dart / Rust 巡检） | 首次拉取工作区、切齐分支、Hooks 激活、规约/工具一致性校验（纳管 7 个子仓） | [`../AGENTS.md`](../AGENTS.md) |
| [`solid.sh`](./solid.sh) | 全栈本地开发启停、构建、巡检、日志聚合与 E2E 结合测试 | `start` / `stop` / `restart` / `status` / `logs` / `build` / `check` / `test` / `help` | Bash、JDK 21、Maven 3.9+、Node 22+、pnpm 11+（`app` 可选 Flutter/Dart，`desktop` 原生可选 Rust/Cargo） | 单体或 Cloud 微服务与双轨前端/`mp`/`app`/`desktop`/`portal-web` 联调、日志追踪、32 档双驱动验收 | [`../e2e/README.md`](../e2e/README.md) |
| [`customize.sh`](./customize.sh) | 脚手架白标定制与架构形态/扩展模块裁剪入口（Bash 薄壳） | `--config` / `--init-config` / `-i` / `--dry-run` / `--json` / `--mode` / `--mp` / `--app` / `--desktop` / `--portal-web` / `--extensions` | Node.js `>= 22`（无 Node 时可用 `node:22-alpine` 容器兜底） | 二开项目白标脱壳、单体/Cloud、双管理端、`mp`/`app`/`desktop`/`portal-web` 与 23 项 `ext-xxx` 选配（Schema `1.6`） | [`./customize/README.md`](./customize/README.md) |
| [`customize/`](./customize/README.md) | 零依赖 Node 22+ ESM 白标定制引擎内核、适配器与单元测试 | `index.mjs`、`schema.mjs`、`derive.mjs`、`extensions-manifest.mjs`、`guards.mjs`、`fs-ops.mjs` | Node.js `>= 22` | 确定性标识派生、扩展声明裁剪、上游底座保护与双红线自检 | [`./customize/README.md`](./customize/README.md) |
| [`commit.sh`](./commit.sh) | Conventional Commits 交互式/AI 非交互规范化提交助手 | `-t` / `-s` / `-m` / `-l` / `-d` / `-c` / `-i` / `-b` / `-n` / `-a` / `-p` / `-r` / `-y` | Git（`.githooks` 自动自愈激活） | 生成合规 Commit Header/Body/Issue Trailers 并受控变基推送 | [`../CONTRIBUTING.md`](../CONTRIBUTING.md) |
| [`release.sh`](./release.sh) | SemVer 语义化发版防呆自检、版本钩子与原子打标推送 | `[版本号]`、`-y` / `--yes`、`-n` / `--dry-run`、`-h` / `--help` | Git（须处于 `main` 或 `master` 且工作区绝对干净） | 创建并原子推送 `vX.Y.Z` 发版标签，触发 GitHub Actions 发版 | [`../CONTRIBUTING.md`](../CONTRIBUTING.md) |

---

## 1. 环境基线与协同拓扑

### 1.1 运行终端与工具链要求

- **统一 POSIX Bash**：全部 `.sh` 脚本均基于 `bash` 编写并遵循 `set -euo pipefail` / `set -eo pipefail`；Windows 环境请使用 **Git Bash**（支持 MSYS/MINGW/Cygwin `WINPID` 与 `taskkill` 进程树收尾），macOS / Linux 直接在终端执行。
- **CI 静态门禁**：根仓工作流 [`.github/workflows/ci.yml`](../.github/workflows/ci.yml) 会对全部 `scripts/*.sh` 执行 `bash -n` 语法检查与 `shellcheck --severity=warning` 静态扫描。
- **基础工具链**：Git、OpenJDK 21 LTS、Maven 3.9+、Node.js 22+、pnpm 11+（`ateng-solid-admin-web-vben` 与 `e2e` 使用 pnpm 12，精确版本号以各仓 `pom.xml`、`package.json`、`ateng-solid-app/pubspec.yaml` 与 `ateng-solid-desktop/src-tauri/Cargo.toml` 为准）；可选安装 Flutter / Dart SDK（用于 `ateng-solid-app`）与 Rust / Cargo 工具链（用于 `ateng-solid-desktop` 原生窗口与构建，缺失时 `workspace.sh init` 与 `solid.sh check all` 仅告警放行）。

### 1.2 脚本委派与产物边界

```mermaid
flowchart LR
    WS["workspace.sh<br/>多仓同步 · 规约/工具分发 · 分支切齐"] --> SUB["7 个子仓库 Git 维护<br/>server / admin-web / admin-web-vben / mp / app / desktop / portal-web"]
    WS -->|"customize 透传"| CUST["customize.sh -> customize/index.mjs<br/>Schema 1.6 白标脱壳与形态/扩展裁剪"]
    SOLID["solid.sh<br/>全栈编排与 32 档 test 矩阵调度"] -->|"monolith"| SRV["ateng-solid-server/scripts/server.sh"]
    SOLID -->|"cloud (system -> auth -> gateway)"| CLD["ateng-solid-server/scripts/cloud.sh"]
    SOLID -->|"dev / preview / build"| WEB["admin-web (28000) / admin-web-vben (28001) / mp (28002)"]
    SOLID -->|"SSR dev / preview (/healthz)"| PORTAL["ateng-solid-portal-web (28004)"]
    SOLID -->|"check / build [--apk] / status"| APP["ateng-solid-app (非 Web 原生端)"]
    SOLID -->|"Vite 28003 / --native / 8 步门禁"| DESK["ateng-solid-desktop (Tauri v2 混合桌面端)"]
    SOLID -->|"test (orchestration.ts + Playwright)"| E2E["e2e/ 跨端黑盒验收套件"]
    GIT["commit.sh / release.sh"] -->|"规范提交 & 语义化标签"| REPO["当前所在 Git 仓库"]
```

- **本地运行态产物隔离**：`solid.sh` 默认将全部前后端进程 PID/元数据文件写入 `tmp/run/`，日志文件写入 `logs/`（均被根仓 `.gitignore` 忽略），可通过环境变量 `SOLID_PID_DIR` 与 `SOLID_LOG_DIR` 覆写。
- **容器生产部署分工**：本目录脚本面向本地源码联调、仓库治理与发版；服务器 Docker Compose 全栈交付请使用 [`../deploy/compose/deploy.sh`](../deploy/compose/deploy.sh)（详见根仓 [`../README.md`](../README.md)）。

---

## 2. `workspace.sh`：多仓库聚合工作区治理

[`workspace.sh`](./workspace.sh) 负责在 Polyrepo 聚合工作区中统一拉取子仓、激活 Git Hooks、同步公共治理文档与单仓定制工具，并保证多仓分支切换的原子洁净性。

### 2.1 纳管子仓与单源分发清单

- **纳管业务子仓（`REPOS`，共 7 仓）**：`ateng-solid-server`、`ateng-solid-admin-web`、`ateng-solid-admin-web-vben`、`ateng-solid-mp`、`ateng-solid-app`、`ateng-solid-desktop`、`ateng-solid-portal-web`。
- **公共规约单源（`SHARED_RULES`）**：
  - [`../docs/agents/contracts.md`](../docs/agents/contracts.md)
  - [`../docs/agents/foundation-first-gate.md`](../docs/agents/foundation-first-gate.md)
  - [`../docs/agents/coding-standards.md`](../docs/agents/coding-standards.md)
  - [`../docs/agents/documentation-specification.md`](../docs/agents/documentation-specification.md)
- **单仓定制工具清单（`CUSTOMIZE_COMMON_FILES` + 子仓专属适配器）**：由 `sync-tools` 单向分发至对应子仓的 `scripts/`，并由 `check-tools` 校验一致性。

### 2.2 子命令全表

| 子命令 | 说明 | 关键参数 / 行为 |
| :--- | :--- | :--- |
| `status` | 默认子命令（无参执行即运行） | 展示根仓及全部子仓的分支、工作区洁净度（`CLEAN`/`DIRTY`/`MISSING`）、`core.hooksPath` 与 `rules:ok`/`rules:DRIFT` 状态 |
| `init` | 幂等初始化开发环境 | 为根仓及已克隆子仓配置 `core.hooksPath = .githooks`、赋予脚本可执行权限、尝试切换至 `dev` 分支（脏工作区跳过）、同步规约与工具并巡检 Java/Maven/Node/pnpm 与可选 Flutter/Dart、Rust/Cargo（缺失仅 `WARN`） |
| `sync` | 克隆缺失子仓并同步规约/工具 | 传 `--pull` 时对工作区干净的已克隆子仓执行 `git pull --ff-only`（存在未提交改动时自动跳过） |
| `sync-rules` | 同步公共规约副本至全部已克隆子仓 | 根仓真源有修改后必须执行；兼容旧别名 `sync-contracts` |
| `check-rules` | 校验子仓公共规约是否与根仓一致 | 存在漂移或缺失以非零退出；CI 环境可传 `--allow-missing` 跳过未检出子仓；兼容旧别名 `check-contracts` |
| `sync-tools` | 同步单仓白标定制工具到各子仓 | 将 `customize.sh`、公共引擎模块与对应端适配器（`server.mjs` / `admin-web.mjs` / `admin-web-vben.mjs` / `mp.mjs` / `app.mjs` / `desktop.mjs` / `portal-web.mjs`）同步至全部 7 个子仓 |
| `check-tools` | 校验子仓定制工具同步一致性 | CI 门禁必检项；传 `--allow-missing` 跳过未检出子仓 |
| `customize` | 脚手架白标定制透传入口 | 将后续参数原样 `exec` 透传给 [`./customize.sh`](./customize.sh) |
| `checkout` | 全工作区统一切换分支 | 例如 `checkout dev` 或 `checkout main`；任一已检出仓库存在未提交改动即报错中止 |
| `help` | 显示完整用法说明 | 等同于 `-h` 或 `--help` |

### 2.3 常用示例与防呆边界

```bash
# 1. 首次拉齐全部子仓并完成 Hooks / dev 分支 / 规约 / 工具链初始化
bash scripts/workspace.sh sync
bash scripts/workspace.sh init

# 2. 日常巡检与增量拉取（自动跳过有本地未提交改动的子仓）
bash scripts/workspace.sh status
bash scripts/workspace.sh sync --pull

# 3. 根仓修改 docs/agents/ 公共规约或 scripts/customize/ 公共引擎后同步并校验
bash scripts/workspace.sh sync-rules && bash scripts/workspace.sh check-rules
bash scripts/workspace.sh sync-tools && bash scripts/workspace.sh check-tools

# 4. 全工作区干净前提下统一切换分支
bash scripts/workspace.sh checkout dev
```

- **安全边界**：严禁手动修改子仓内的 `docs/agents/{contracts,foundation-first-gate,coding-standards,documentation-specification}.md` 或单仓定制工具副本；所有更新必须在根仓修改后执行 `sync-rules` / `sync-tools` 单向分发。

---

## 3. `solid.sh`：全栈运行时编排与双驱动结合测试

[`solid.sh`](./solid.sh) 统一管理本地后端（单体 `monolith` 与微服务三壳 `cloud`）、双轨管理端（`admin-web`、`admin-web-vben`）、移动端小程序 H5（`mp`）与对外企业官网门户 SSR（`portal-web`，默认 `28004`，纯环境变量启动 + TCP 与 HTTP `/healthz` `200` 二次探活）的生命周期，纳管非 Web 原生端 `app`（`ateng-solid-app`，仅开放 `check` / `build [--apk]` / `status`）与跨平台桌面混合端 `desktop`（`ateng-solid-desktop`，默认托管 Vite `28003` 前端预览，支持 `--native`/`--tauri` 前台拉起 Tauri v2 原生窗口与 8 步离线门禁），并负责按需切换前后端状态执行 [`../e2e/`](../e2e/README.md) **32 档**黑盒测试。**无子命令调用时默认输出 `--help` 帮助文本**。

### 3.1 子命令与目标规范

| 子命令 | 核心行为 | 支持目标 |
| :--- | :--- | :--- |
| `start` | 先启后端再启前端（默认 `all` 仅拉起 `server + admin-web`，严守低内存基线不默认拉起 `portal-web`；支持 `--build` 先打包、`--preview` 验证生产构建；`portal-web` 通过 `HOST`/`PORT`/`API_UPSTREAM` 环境变量启动并执行 `/healthz` `200` 二次探活；`desktop` 默认后台启动 Vite `28003` 预览，加 `--native`/`--tauri` 改以前台 `pnpm tauri dev` 启动原生窗口；对 `app` 输出中文原生调试引导） | `all`（默认）、`server`、`admin-web`、`admin-web-vben`、`mp`、`desktop`、`portal-web` |
| `stop` | 优雅停止脚本纳管进程（先停前端再停后端，`stop all` 自动补停运行中的 `portal-web`；加 `--force` 清理外部端口占用；对 `app` 输出中文引导） | `all`、`server`、`admin-web`、`admin-web-vben`、`mp`、`desktop`、`portal-web` |
| `restart` | 先执行 `stop` 再执行 `start`（组合 `--build` 可构建重启；`desktop --native` 自动停止托管预览进程再前台启动原生窗口；对 `app` 输出中文引导） | `all`、`server`、`admin-web`、`admin-web-vben`、`mp`、`desktop`、`portal-web` |
| `status` | 展示后端、双管理端、`mp` 与 `portal-web`（`28004`）运行态，以及 `app`（`[NATIVE]`）与 `desktop`（`28003` 预览态 + `[DESKTOP]` Rust/依赖/Windows MSVC 链接器状态） | `all`、`server`、`admin-web`、`admin-web-vben`、`mp`、`app`、`desktop`、`portal-web` |
| `logs` | 输出末尾日志或持续追踪（`all` 下以彩色标签聚合运行中端日志，含运行中 `portal-web.log`；对 `app` 输出中文引导） | `all`、`server`、`admin-web`、`admin-web-vben`、`mp`、`desktop`、`portal-web` |
| `build` | 后端构建 Fat JAR，Web/`mp`/`portal-web` 执行 `pnpm build`（传 `--with-tests` 同步跑单测/四合一门禁；`portal-web` 校验产出 `build/server-entry.mjs`）；`app` 串跑离线门禁与 `check-mall-prune.sh`（加 `--apk` 构建 Debug APK）；`desktop` 默认执行 8 步离线门禁（传 `--frontend-only` / `--bundle`） | `all`（不含 `app`/`desktop`/`portal-web`）、`server`、`admin-web`、`admin-web-vben`、`mp`、`app`、`desktop`、`portal-web` |
| `check` | 巡检工具链、本地配置、依赖与端口占用（`check all` 含 `portal-web` 依赖与配置巡检；缺失 Flutter/Dart 或 Rust/Cargo 仅 `WARN` 放行，单独 `check app`/`desktop` 缺失工具链时非零拦截） | `all`、`server`、`admin-web`、`admin-web-vben`、`mp`、`app`、`desktop`、`portal-web` |
| `test` | 驱动 `e2e` 执行静态检查、可选离线单测与 Playwright **32 档**分层/矩阵验收，测后自动还原服务现场（对 `app`/`desktop`/`portal-web`/`server` 目标拒绝执行，门户验收使用 `--suite ext-portal \| portal`） | `all`（默认双端）、`admin-web`、`admin-web-vben` |
| `help` | 打印完整帮助信息（也可用 `-h` / `--help`） | — |

- **目标别名自动归一化**：
  - `server`：兼容别名 `srv`、`backend`
  - `admin-web`：兼容别名 `web`、`admin`、`frontend`
  - `admin-web-vben`：兼容别名 `vben`、`web-vben`
  - `mp`：兼容别名 `mini-program`（H5 默认端口 `28002`）
  - `app`：兼容别名 `flutter`（无本地 Web 端口，直连后端 `28100`）
  - `desktop`：兼容别名 `tauri`（默认 Vite 预览端口 `28003`，`--native` 前台启动 Tauri 原生窗口）
  - `portal-web`：兼容别名 `portal`（默认 SSR 端口 `28004`，容器内端口 `8080`）

### 3.2 全量命令行选项（均支持 `--opt val` 与 `--opt=val`）

| 选项 | 适用子命令 | 默认值 / 枚举 | 说明 |
| :--- | :--- | :--- | :--- |
| `-m`, `--mode` | `start`/`stop`/`restart`/`status`/`logs`/`build`/`check`/`test` | `monolith`（兼容 `SOLID_SERVER_MODE`） | `monolith` 调用 `server.sh`；`cloud` 调用 `cloud.sh` 编排 `system ➔ auth ➔ gateway` |
| `--web` | `start`/`stop`/`restart`/`build`/`test` | `admin-web`（兼容 `SOLID_WEB_TARGET`） | 指定 `all` 目标下的前端路线：`admin-web` 或 `vben`（`admin-web-vben`） |
| `-p`, `--profile` | `start`/`restart`/`check` | `dev`（兼容 `SPRING_PROFILES_ACTIVE`） | 后端激活 Spring Profile（如 `dev`、`prod`） |
| `--server-port` | `start`/`restart`/`stop`/`status`/`check`/`test` | `28100` | 指定单体后端监听端口；`cloud` 模式下禁止传入 |
| `--web-port` | `start`/`restart`/`stop`/`status`/`check`/`test` | 读取 `.env*` 的 `VITE_PORT` 或 `28000` / `28001` | 覆盖前端端口 |
| `--port` | 单端目标操作 | — | 仅限单服务目标（`server` / `admin-web` / `admin-web-vben`）；`all` 目标禁用 |
| `--env-file` | `start`/`restart`/`check` | — | 透传自定义环境变量文件给后端脚本 |
| `--jar` | `start`/`restart`/`check` | — | 透传单体可执行 Fat JAR 路径；`cloud` 模式下禁用 |
| `--jvm-opts` | `start`/`restart`/`check` | `${JAVA_OPTS}` | 透传自定义 JVM 参数给后端脚本 |
| `--server-args` | `start`/`restart`/`test` | `${SOLID_APP_ARGS}` | 传入自定义 Spring Boot 启动参数（全栈场景首选） |
| `--web-args` | `start`/`restart` | `${SOLID_WEB_ARGS}` | 传入自定义前端 Vite 启动参数 |
| `--build` | `start`/`restart` | `false` | 启动或重启前先构建前后端产物 |
| `--clean` | `start`/`restart`/`build` | `false` | 后端打包时追加 Maven `clean` |
| `--with-tests` | `start`/`restart`/`build` | `false` | 后端运行 `mvn test`；前端运行 `typecheck && lint && test && build` |
| `--apk` | `build app` | `false` | 仅对 `build app` 生效，在离线门禁与裁剪校验通过后追加执行 `flutter build apk --debug` |
| `--native`, `--tauri` | `start desktop` / `restart desktop` | `false` | 改用前台 `pnpm tauri dev` 启动原生桌面窗口（固定端口 `28003`，禁与 `--fg` / `--preview` / `--web-port` / `--port` 混用） |
| `--frontend-only` | `build desktop` | `false` | 仅执行桌面端前端 5 步离线门禁（跳过 Rust 3 步与原生打包，与 `--bundle` 互斥） |
| `--bundle` | `build desktop` | `false` | 在桌面端 8 步离线门禁全部通过后追加执行 `pnpm tauri build` 原生安装包构建（与 `--frontend-only` 互斥） |
| `--preview` | `start`/`restart` | `false` | 前端以 `pnpm preview --host` 模式启动，验证 `dist` 生产构建（缺 `dist` 时自动构建；`desktop --native` 禁用） |
| `--fg` | `start`/`restart` | `false` | 单服务前台阻塞调试模式（不可与 `all`、`cloud` 多壳或 `desktop --native` 混用） |
| `--force` | `stop`/`restart` | `false` | 强制清理未被脚本 PID 纳管的端口占用进程 |
| `--skip-env-check` | `start`/`restart`/`check` | `false` | 跳过后端脚本对本地/`prod` 必填 `SOLID_*` 环境变量的校验 |
| `--timeout` | `start`/`restart` | 单体/前端由子脚本或 `30s` 控制 | 启动就绪探活超时秒数（正整数） |
| `--stop-timeout` | `stop`/`restart` | `25` | 优雅停止等待超时秒数（正整数） |
| `-f`, `--follow` | `logs` | `false` | 持续追踪日志输出（`all` 聚合模式支持按进程组干净退出） |
| `-n`, `--lines` | `logs` | `100` | 显示末尾日志行数 |
| `--error` | `logs` | `false` | 仅查看后端 `prod` 错误日志（`*-error.log`） |
| `--smoke` | `test` | `false` | 等价 `--suite smoke`，仅运行 `@smoke` 冒烟分层 |
| `--suite` | `test` | `all` | 指定测试分层（全量 **32 档**）：`all`、`smoke`、`tenant`、`auth`、`cloud`、`ext-file`、`ext-notice`、`ext-openapi`、`ext-auth-otp`、`ext-job-local`、`ext-auth-social`、`ext-auth-mfa`、`ext-open-platform`、`ext-screen`、`ext-message`、`ext-task-center`、`ext-audit-diff`、`ext-sso-server`、`ext-workflow`、`ext-pay`、`ext-document`、`ext-i18n`、`ext-ai`、`ext-member`、`ext-mall`、`mp`、`app`、`ext-desktop`、`ext-workspace`、`desktop`、`ext-portal`、`portal` |
| `--with-unit` | `test` | `false` | 运行 Playwright 前同步执行 `pnpm --dir e2e run test:unit` |
| `--browser` | `test` | Windows 默认 `chrome` / 其它 `chromium` | 指定 Playwright 浏览器通道：`chrome`、`msedge`、`chromium` |
| `--captcha` | `test` | 复用当前探测或 `matrix` 切换 | 控制图形验证码开关：`true`、`false`、`matrix`（依次实跑双态，测后自动还原） |
| `--tenant` | `test` | 复用当前探测或 `matrix` 切换 | 控制多租户开关：`true`、`false`、`matrix`（依次实跑关闭与开启态，测后自动还原） |
| `--allow-remote` | `test` | `false` | 放行指向非回环地址的测试目标（远端态禁止使用 `--tenant matrix` 与 `--captcha matrix`） |
| `-- <args...>` | `start`/`restart`/`test` | — | 单端启动（`server` / `admin-web` / `admin-web-vben` / `mp` / `desktop`）时按原样追加到命令行末尾；`test` 时直接透传给 `playwright test` |

### 3.3 环境变量与运行时透传规则

1. **环境变量默认值**：

| 变量名 | 默认值 / 回落 | 作用范围 | 说明 |
| :--- | :--- | :--- | :--- |
| `SOLID_LOG_DIR` | `./logs` | 全脚本 | 所有前后端日志文件存放目录 |
| `SOLID_PID_DIR` | `./tmp/run` | 全脚本 | `.pid` 与 `.meta` 状态锁文件目录 |
| `SOLID_SERVER_MODE` | `monolith` | 后端编排 | 默认后端模式（`monolith` / `cloud`） |
| `SOLID_WEB_TARGET` | `admin-web` | 前端编排 | `all` 目标默认前端路线（`admin-web` / `admin-web-vben`） |
| `SPRING_PROFILES_ACTIVE` | `dev` | 后端运行 | 默认 Spring Profile |
| `SOLID_SERVER_PORT` / `SERVER_PORT` | `28100` | 单体后端 | 单体服务业务端口 |
| `SOLID_GATEWAY_PORT` / `SOLID_AUTH_PORT` / `SOLID_SYSTEM_PORT` | `28100` / `28101` / `28102` | Cloud / E2E | Cloud 微服务三壳监听与 E2E 探测端口 |
| `APP_JAR` / `JAVA_OPTS` | 空 | 后端运行 | 自定义可执行 JAR 与 JVM 启动选项 |
| `SOLID_APP_ARGS` / `SOLID_WEB_ARGS` | 空 | 启停编排 | 后端应用参数与前端 Vite CLI 参数环境变量兜底 |
| `E2E_WECHAT_MP_MOCK_URL` / `E2E_NATIVE_APP_SOCIAL_MOCK_URL` | 自动分配动态端口 | E2E 离线替身 | 分别由 `--suite ext-member`/`mp` 与 `--suite app` 托管启停并注入 |
| `E2E_PORTAL_WEB_URL` / `E2E_PORTAL_RUN_MODE` | `http://127.0.0.1:28004` / `preview` | 门户 E2E 编排 | `--suite portal` 自动拉起 `portal-web`（默认 `preview` 跑预编译 `build/server-entry.mjs` 并注入 `PORTAL_CACHE_TTL_MS=0`，支持切换 `dev`），测后自动停机还原 |
| `SOLID_EXT_*_ENABLED`（全部 23 项官方扩展运行时开关） | `false`（对应 `--suite` 时默认开为 `true`） | E2E 服务编排 | 通过 `KEY=VALUE` 参数化注入并测后还原后端扩展与调度覆写开关（含 `SOLID_EXT_PORTAL_ENABLED`、`SOLID_EXT_PORTAL_ALLOW_SITE_CODE_FALLBACK`、`SOLID_EXT_PORTAL_ALLOW_LOCAL_TEST_DOMAINS` 及 `PT2S` 定时发布/异步计数覆写；完整矩阵见 [`../e2e/README.md`](../e2e/README.md)） |

2. **四层参数优先级与冲突拦截**：
   - **后端应用参数**：`SOLID_APP_ARGS` 兜底 ➔ `--server-args "..."` 覆盖 ➔ 单端 `server` 末尾 `-- <args...>` 追加在最后；
   - **前端 Vite 参数**：`SOLID_WEB_ARGS` 兜底 ➔ `--web-args "..."` 覆盖 ➔ 单端 `admin-web`/`admin-web-vben` 末尾 `-- <args...>` 追加在最后；
   - **冲突拦截**：在 `--jvm-opts` / `--server-args` / `--web-args` / `--` 中若传入 `-Dserver.port*`、`--server.port*`、`-Dspring.profiles.active*`、`--spring.profiles.active*` 或前端 `--port*`，脚本将前置拒绝执行以防止端口/环境探活失配。

### 3.4 高频场景实操示例

```bash
# 1. 前置检查并拉起全栈（单体 28100 + 自研前端 28000）
bash scripts/solid.sh check
bash scripts/solid.sh start

# 2. 切换为 Cloud 微服务三壳 + VBen 前端并先编译打包
bash scripts/solid.sh --mode cloud start --web vben --build

# 3. 生产构建、原生 App / 桌面端离线门禁与本地预览验证
bash scripts/solid.sh build all --clean --with-tests
bash scripts/solid.sh check app
bash scripts/solid.sh build app --apk
bash scripts/solid.sh status app
bash scripts/solid.sh check desktop
bash scripts/solid.sh start desktop             # 后台启动桌面前端预览（28003）
bash scripts/solid.sh start desktop --native    # 前台拉起 Tauri v2 原生桌面窗口
bash scripts/solid.sh build desktop             # 8 步离线门禁（--frontend-only 仅跑前端 5 步，--bundle 追加原生打包）
bash scripts/solid.sh status desktop
bash scripts/solid.sh start mp                  # 可选启动小程序 H5 预览（28002）
bash scripts/solid.sh start portal-web          # 可选启动企业官网门户 SSR（28004，自动 /healthz 探活）
bash scripts/solid.sh build portal-web --with-tests
bash scripts/solid.sh start admin-web --preview

# 4. 单端前台调试与参数透传（--server-args / --web-args / 末尾 --）
bash scripts/solid.sh start server --port=28105 --jvm-opts="-Xms512m -Xmx1g" --fg -- --logging.level.root=DEBUG
bash scripts/solid.sh start --server-args "--spring.main.lazy-initialization=true" --web-args "--open"

# 5. 状态查看、聚合追踪日志与强制释放占用端口
bash scripts/solid.sh status
bash scripts/solid.sh logs -f --error
bash scripts/solid.sh stop --force

# 6. 双驱动结合测试（冒烟 / 扩展开关 / 双态矩阵）
bash scripts/solid.sh test all --smoke
bash scripts/solid.sh test all --mode cloud --suite cloud --captcha false --tenant matrix
bash scripts/solid.sh test all --suite ext-file
bash scripts/solid.sh test all --suite ext-notice
bash scripts/solid.sh test all --suite ext-openapi
bash scripts/solid.sh test all --suite ext-auth-otp
bash scripts/solid.sh test all --suite mp
bash scripts/solid.sh test all --mode cloud --suite mp
bash scripts/solid.sh test all --suite app
bash scripts/solid.sh test all --mode cloud --suite app
bash scripts/solid.sh test all --suite ext-desktop
bash scripts/solid.sh test all --suite ext-workspace
bash scripts/solid.sh test all --suite desktop
bash scripts/solid.sh test all --mode cloud --suite desktop
bash scripts/solid.sh test all --suite ext-portal
bash scripts/solid.sh test all --suite portal
bash scripts/solid.sh test all --mode cloud --suite portal
bash scripts/solid.sh test all --mode monolith --suite all --captcha matrix --tenant matrix --with-unit
```

### 3.5 关键防呆与容错边界

- **本地 `.yalc` 联动优化**：启动自研前端 `dev` 时若检测到 `ateng-solid-admin-web/.yalc/@atengk` 目录存在，会自动追加 Vite `--force` 参数清理预构建缓存（除非参数中已包含 `--force`）。
- **代理端口一致性预警**：`start all` 启动前会比对前端 `.env.local` / `.env.development` 中的 `VITE_PROXY_TARGET` 端口与当前后端目标端口，不一致时立即输出告警提示。
- **E2E 测试后自动还原现场**：`cmd_test` 注册了 `EXIT` / `INT` / `TERM` 信号清理钩子；所有按需临时拉起的前后端服务、跨模式切换或 `matrix` 开关调优，在测试结束或被 `Ctrl+C` 中断后均自动停止临时进程并恢复测试前初始服务状态。
- **`cloud` 模式边界约束**：Cloud 三壳编排模式下禁止通过 `solid.sh` 统一传 `--server-port`、`--jar` 或对 `server` 使用 `--fg` / 末尾 `--` 透传；如需单独控制单壳（`system` / `auth` / `gateway`），请直接调用 [`../ateng-solid-server/scripts/cloud.sh`](../ateng-solid-server/scripts/cloud.sh)。

---

## 4. `customize.sh`：脚手架白标定制统一入口

[`customize.sh`](./customize.sh) 是脚手架白标脱壳与架构裁剪工具的薄壳入口：会自动校验同目录下的 [`customize/index.mjs`](./customize/index.mjs) 是否存在，以及宿主机 `node` 版本是否 `>= 22`；若纯后端主机未安装 Node.js 22+，会在错误提示中直接给出 Docker 零安装兜底命令。

```bash
# 1. 查看全部支持选项（含 --mode / --server-mode / --admin-web / --extensions）
bash scripts/customize.sh --help

# 2. 交互式问答引导，或生成可微调的 JSON 清单模板
bash scripts/customize.sh --interactive
bash scripts/customize.sh --init-config customize.json

# 3. 演练（零磁盘写入）与正式全量脱壳（Schema 1.6：单体 + 自研前端 + 保留企业官网门户 + portal）
bash scripts/customize.sh --config customize.json --dry-run --json
bash scripts/customize.sh \
  --mode full --topology polyrepo \
  --server-mode monolith --admin-web admin-web --mp none --app none --desktop none --portal-web portal \
  --extensions portal \
  --slug acme-erp --package com.acme.erp \
  --brand "Acme ERP" --title "星辰 ERP 管理后台" --portal-title "星辰企业官网" --verify

# 4. 无 Node 22+ 主机兜底执行
docker run --rm -v "$PWD:/work" -w /work node:22-alpine \
  node scripts/customize/index.mjs --config customize.json --dry-run --json
```

> 完整输入契约 Schema `v1.6`（含 `mpVariant`/`appVariant`/`desktopVariant`/`portalWebVariant`/`single-portal-web`/3 项门户覆写与零反射 `PORTAL_PUBLIC_ORIGIN` 默认留空）、**23 项官方扩展**与 **5 项共享底座引用计数**、派生标识映射表及双红线自检机制，详见 [`./customize/README.md`](./customize/README.md)。

---

## 5. `commit.sh`：Conventional Commits 规范化提交助手

[`commit.sh`](./commit.sh) 兼容**终端交互向导**与**AI / 自动化非交互调用**，用于在任意子目录下规范组装 `<type>(<scope>)!: <subject>`、条目正文与 GitHub Issue Trailers（`Closes #N` / `Refs #N`），并在推送前执行受控变基防卫。

### 5.1 选项与支持提交类型

- **合法 `type`（11 种）**：`feat`、`fix`、`docs`、`style`、`refactor`、`perf`、`test`、`build`、`ci`、`chore`、`revert`。

| 选项 | 说明 |
| :--- | :--- |
| `-t`, `--type <type>` | 提交类型（传入后自动切换为非交互模式） |
| `-s`, `--scope <scope>` | 可选影响范围（如 `core`、`cli`、`api`、`workflow`、`deps`、`docs`） |
| `-m`, `--message <msg>` | 提交标题 Subject（非交互模式必填） |
| `-l`, `--item <text>` | 详细改动条目（可重复传入多次，自动生成 `- ` Markdown 列表） |
| `-d`, `--detail`, `--body <text>` | 详细正文描述（可与 `-l` 组合使用，多次传入以空行拼接） |
| `-c`, `--close`, `--closes <issues>` | 关联并自动关闭的 GitHub Issue（支持 `12`、`"12, 13"` 或多次传参，自动去 `#` 与去重生成 `Closes #N`） |
| `-i`, `--issue`, `--ref`, `--refs <issues>` | 仅关联引用的 Issue（自动跳过已在 `Closes` 中的编号，生成 `Refs #N`） |
| `-b`, `--breaking` | 标记破坏性更新（在 Header 冒号前追加 `!`） |
| `-n`, `--dry-run` | 演练模式：组装并预览完整 Commit 信息，不实际执行暂存、提交或推送 |
| `-a`, `--all` | 自动执行 `git add -A`（**高风险全量暂存，日常推荐先精确 `git add <file>` 后再调用**） |
| `-p`, `--push` | 提交成功后推送至 `origin/<当前分支>`（新分支自动追加 `-u` 建立追踪） |
| `-r`, `--rebase` | 当远端分支有新提交时，授权在提交后自动执行受控 `git pull --rebase` 再推送 |
| `-y`, `--yes` | 跳过最终交互确认，直接提交 |
| `-h`, `--help` | 显示帮助信息 |

### 5.2 用法示例与防呆守卫

```bash
# 1. 交互式提交向导（无参数启动）
bash scripts/commit.sh

# 2. 推荐用法：先显式精准暂存，再非交互演练与提交
git add scripts/README.md scripts/customize/README.md
bash scripts/commit.sh -t docs -s scripts -m "补充 scripts 与 customize 文档手册" -l "新增 scripts/README.md 全量脚本用法" -n
bash scripts/commit.sh -t docs -s scripts -m "补充 scripts 与 customize 文档手册" -y

# 3. 提交后同时推送与受控变基（若远程已领先本地）
bash scripts/commit.sh -t fix -s api -m "修复分页参数边界校验" -c "15, 16" -p -r -y
```

- **Hooks 自愈**：检测到仓库存在 `.githooks/` 但 `core.hooksPath` 未激活时，自动授予权限并注册 `.githooks`。
- **5 秒网络超时护栏**：推送前预检远端采用 `ConnectTimeout=5` + `BatchMode=yes` + `http.timeout=5`，杜绝 SSH/HTTPS 在离线环境挂起卡死。
- **脏工作区变基熔断 & 原子回滚**：若远端已领先本地且工作区仍有未暂存改动，脚本立即中止以防变基污染未暂存代码；自动化模式下未传 `-r` 禁止隐式变基；若 `git pull --rebase` 冲突，会自动执行 `git rebase --abort` 回滚并安全保留本地 Commit。

---

## 6. `release.sh`：SemVer 自动化发版防呆脚本

[`release.sh`](./release.sh) 用于在主干分支执行严格的 SemVer 版本号发布（支持交互选择 Patch / Minor / Major / Custom 或命令行直传），通过 5 项前置自检后创建附注 Tag 并原子推送触发 GitHub Actions 发版流水线。

### 6.1 选项、前置自检与插槽机制

| 参数 / 选项 | 说明 |
| :--- | :--- |
| `[版本号]` | 可选。符合 `vX.Y.Z`（或裸 `X.Y.Z`，脚本自动补 `v`）的语义化版本号，支持预发布与构建后缀；不传且在交互终端时启动向导 |
| `-y`, `--yes` | 跳过最终人工确认直接执行发版（非交互环境必须显式传版本号） |
| `-n`, `--dry-run` | 演练模式：执行全部前置检查并预览计划摘要，不创建提交或 Tag |
| `-h`, `--help` | 显示帮助说明 |

```bash
# 1. 交互式向导发版（自动识别最近历史 Tag 并推算下一 Patch / Minor / Major）
bash scripts/release.sh

# 2. 演练检查与非交互正式发版
bash scripts/release.sh v1.4.0 --dry-run
bash scripts/release.sh v1.4.0 -y
```

- **5 项 Pre-flight 前置自检**：
  1. **主干分支硬拦截**：当前必须位于 `main` 或 `master` 分支；
  2. **工作区绝对干净**：存在任何未提交或未跟踪文件即立刻拦截；
  3. **远端同步校验（5s 超时防挂起）**：若本地落后于 `origin/<branch>` 则禁止发版；若本地有已提交但未推送的超前提交，会在打标签后随标签一并原子推送；
  4. **严格 SemVer 校验**：正则校验 `^v[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.-]+)?(\+[0-9A-Za-z.-]+)?$`；
  5. **Tag 唯一性校验**：本地与 `origin` 远端均不得存在同名 Tag。
- **版本号更新插槽 (`custom_bump_version`)**：脚本顶部预留多语言版本更新钩子（各仓按生态同步更新：`server` 全部 45 份 `pom.xml`、`admin-web` / `portal-web` `package.json`、`admin-web-vben` 根与 `apps/web-solid/package.json`、`mp` `package.json` + `manifest.config.ts`、`app` `pubspec.yaml` 版本及自增 `+build`、`desktop` `package.json` + `src-tauri/tauri.conf.json` + `src-tauri/Cargo.toml`、`root` `e2e/package.json`）；若钩子改写了工程文件，会自动生成 `chore(release): bump version to vX.Y.Z` 提交。
- **推送失败原子回滚**：若 `git push` 失败，会自动执行 `git tag -d <version>` 清理本地标签，避免残留脏 Tag 阻塞重试。

### 6.2 八仓协同统一发版 Runbook（全工作区同版本发布）

当执行全工作区统一语义化版本（8 仓齐步发布同一 `vX.Y.Z`）并联动云端服务器自动部署时，按以下四阶段顺序推进：

1. **前置门禁与基础设施就绪（Stage 0）**：
   - 核验全部上游底座已锁定正式版（`ateng-boot` / `ateng-cloud` / `ateng-job` 零 `-SNAPSHOT`，`ateng-ui` 零 `.yalc` / `file:../`）；
   - 执行 `bash scripts/workspace.sh check-rules && bash scripts/workspace.sh check-tools` 确保 7 子仓规约与定制工具零漂移；
   - 将根仓最新 `deploy/compose/{compose.yaml,compose.cloud.yaml,deploy.sh,deploy-mp-h5.sh}` 同步至服务器部署目录，按需开启云端扩展开关并在存在新 Flyway 迁移的发版窗口临时设置 `SOLID_FLYWAY_ENABLED=true`；
   - 确认各仓 GitHub Actions 凭据与运行/构建期注入变量齐全（开源源码模板始终保持本地回环或留空中立，严禁把私有域名/IP 写入受跟踪源码）：

| 仓库 | 所需 GitHub Secrets | 所需 GitHub Variables | 发版产物与自动部署动作 |
| :--- | :--- | :--- | :--- |
| `ateng-solid-server` | `ACR_USERNAME`、`ACR_PASSWORD`、`SSH_HOST`、`SSH_PORT`、`SSH_USER`、`SSH_PRIVATE_KEY` | `ACR_REGISTRY`、`ACR_NAMESPACE`、可选 `DEPLOY_DIR` | 4 枚 Fat JAR + 4 套双架构镜像（GHCR ➔ ACR）➔ `deploy.sh update backend` |
| `ateng-solid-admin-web` | 同上 | 同上 | 静态归档 + 双架构镜像（GHCR ➔ ACR）➔ `deploy.sh update admin-web` |
| `ateng-solid-admin-web-vben` | 同上 | 同上 | 静态归档 + 双架构镜像（GHCR ➔ ACR）➔ `deploy.sh update admin-web-vben` |
| `ateng-solid-portal-web` | 同上 | 同上 | SSR 独立部署包 + 双架构镜像（GHCR ➔ ACR）➔ `deploy.sh update portal-web`（受 `COMPOSE_PROFILES=portal` 守卫） |
| `ateng-solid-mp` | `SSH_HOST`、`SSH_PORT`、`SSH_USER`、`SSH_PRIVATE_KEY` | 可选 `MP_API_BASE_URL`（注入微信小程序产物）、可选 `DEPLOY_DIR` | H5 & 微信静态归档 ➔ SSH 流式调用 `deploy-mp-h5.sh <tag>` 原子切换宿主机 Nginx 站点 |
| `ateng-solid-app` | 可选 Android / iOS 正式签名 Secrets（缺省自动降级 debug-signed APK / unsigned IPA） | 可选 `APP_API_BASE_URL`、`APP_CLIENT_APP_ID`、`APP_CLIENT_CHANNEL` 等 | 双端 APK / AAB / IPA + `checksums.txt` 发布至 GitHub Release |
| `ateng-solid-desktop` | 可选 `TAURI_SIGNING_PRIVATE_KEY`、`SOLID_DESKTOP_UPDATER_PUBKEY`（二档热更新）及 OS 代码签名 Secrets（三档） | 可选 `DESKTOP_DEFAULT_API_BASE_URL`、`DESKTOP_DEFAULT_WEB_ADMIN_URL` | 四平台安装包（配置二档密钥时自动开启 `createUpdaterArtifacts` 产出 `.sig`）+ `checksums.txt` 正式发布至 GitHub Release |
| `ateng-solid`（根仓） | 无（复用默认 `GITHUB_TOKEN`） | 无 | 静态脚本/Hooks 门禁 + `git-cliff` 变更日志发布至 GitHub Release |

2. **第一批核心服务与双管理端（Stage 1）**：
   - 先发布 `ateng-solid-server`（合并 `dev` ➔ `main` ➔ `bash scripts/release.sh vX.Y.Z -y`）并持续盯至 GitHub Actions 全绿、云端容器健康与 Flyway 迁移完成，随后将服务器 `SOLID_FLYWAY_ENABLED` 改回 `false`；
   - 并行发布 `ateng-solid-admin-web` 与 `ateng-solid-admin-web-vben`，验证双管理端登录与新增扩展治理页可用。
3. **第二批外围四端（Stage 2）**：
   - 并行合并 `main` 并打同版本 Tag 发布 `ateng-solid-portal-web`、`ateng-solid-mp`、`ateng-solid-app`、`ateng-solid-desktop`，盯至 4 条流水线全绿并核验云端门户（`:28004`）与 H5（`:28002`）实访正常、Release 制品与 `checksums.txt` 完整。
4. **根仓收口（Stage 3）**：
   - 待 7 个业务子仓全部绿灯后，合并根仓 `dev` ➔ `main` 并执行 `bash scripts/release.sh vX.Y.Z -y` 完成全仓版本对齐收口。
