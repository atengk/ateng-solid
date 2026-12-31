# Phase 6 · 企业官网与内容门户 (`ateng-solid-portal-web`) 工作区脚本、容器交付 `ADR-0012`、双态 E2E 与脚手架脱壳 `v1.6` 一手源码调研报告

- **调研基准日**：`2026-12-31`
- **对应议题**：[`ateng-solid#450`](https://github.com/atengk/ateng-solid/issues/450)（归属第六阶段总路线图 [`#447`](https://github.com/atengk/ateng-solid/issues/447)，`wayfinder:research`）
- **核查仓库基线**：
  - `ateng-solid`（根工作区）：`dev` @ `b25a95c`
  - `ateng-solid-server`（后端单体与 Cloud 网关配置/多租户/CORS 核查）：`dev` @ `89019ff`
  - `ateng-solid-admin-web`（前端构建、容器交付与双仓发版参考）：`dev` @ `7104c7f`
  - `ateng-solid-admin-web-vben`（VBen 生态端容器交付与网关代理参考）：`dev` @ `677872c`
  - `ateng-solid-mp`（第三阶段 Web/H5 E2E 协同与脱壳参考）：`dev` @ `036cc57`
  - `ateng-solid-app`（第四阶段单仓定制与双速 CI 参考）：`dev` @ `a774bbf`
  - `ateng-solid-desktop`（第五阶段 React 19 + 脱壳 `v1.5` 与 30 档 E2E 参考）：`dev` @ `e91f544`
- **一手审计源码范围**：
  - 工作区治理与发版脚本：[`scripts/workspace.sh`](../../../scripts/workspace.sh)、[`scripts/solid.sh`](../../../scripts/solid.sh)、[`scripts/release.sh`](../../../scripts/release.sh)、[`scripts/commit.sh`](../../../scripts/commit.sh)、[`scripts/README.md`](../../../scripts/README.md)、[`.gitignore`](../../../.gitignore)、[`.github/workflows/ci.yml`](../../../.github/workflows/ci.yml)、[`ateng-solid-admin-web/scripts/release.sh`](../../../ateng-solid-admin-web/scripts/release.sh)、[`ateng-solid-admin-web/.github/workflows/{ci,release}.yml`](../../../ateng-solid-admin-web/.github/workflows/release.yml)
  - 架构决策真源：[`docs/adr/0008-scaffold-customization-and-agent-handoff.md`](../../adr/0008-scaffold-customization-and-agent-handoff.md)、[`docs/adr/0009-unified-low-conflict-port-scheme.md`](../../adr/0009-unified-low-conflict-port-scheme.md)、[`docs/adr/0011-workspace-dual-driven-e2e-testing.md`](../../adr/0011-workspace-dual-driven-e2e-testing.md)、[`docs/adr/0012-container-delivery-and-dual-registry-release.md`](../../adr/0012-container-delivery-and-dual-registry-release.md)
  - 全栈容器交付与网关代理基线：[`deploy/compose/compose.yaml`](../../../deploy/compose/compose.yaml)、[`deploy/compose/compose.cloud.yaml`](../../../deploy/compose/compose.cloud.yaml)、[`deploy/compose/deploy.sh`](../../../deploy/compose/deploy.sh)、[`deploy/compose/.env.example`](../../../deploy/compose/.env.example)、[`ateng-solid-admin-web/deploy/`](../../../ateng-solid-admin-web/deploy/docker/Dockerfile)、[`ateng-solid-admin-web-vben/deploy/`](../../../ateng-solid-admin-web-vben/deploy/docker/Dockerfile)、[`ateng-solid-bootstrap/src/main/resources/{application,application-dev,application-prod}.yml`](../../../ateng-solid-server/ateng-solid-bootstrap/src/main/resources/application.yml)、[`ateng-solid-cloud-gateway/src/main/resources/{application,application-dev,application-prod}.yml`](../../../ateng-solid-server/ateng-solid-cloud/ateng-solid-cloud-gateway/src/main/resources/application.yml)、[`ateng-solid-system/.../SysTenant.java`](../../../ateng-solid-server/ateng-solid-system/src/main/java/io/github/atengk/solid/system/entity/SysTenant.java)
  - 根仓双驱动 E2E 工程：[`e2e/README.md`](../../../e2e/README.md)、[`e2e/CONTEXT.md`](../../../e2e/CONTEXT.md)、[`e2e/package.json`](../../../e2e/package.json)、[`e2e/playwright.config.ts`](../../../e2e/playwright.config.ts)、[`e2e/src/core/{config,guards,invariants,orchestration,extension-off-rules}.ts`](../../../e2e/src/core/orchestration.ts)、[`e2e/src/fixtures/test-fixtures.ts`](../../../e2e/src/fixtures/test-fixtures.ts)
  - 脚手架白标脱壳引擎 `v1.5`：[`scripts/customize/{index,schema,derive,extensions-manifest,guards,fs-ops}.mjs`](../../../scripts/customize/index.mjs)、[`scripts/customize/adapters/{root,server,admin-web,desktop}.mjs`](../../../scripts/customize/adapters/root.mjs)、[`scripts/customize/templates/{runtime-and-deploy,downstream-docs}.mjs`](../../../scripts/customize/templates/runtime-and-deploy.mjs)、[`scripts/customize/tests/extensions-pruning.test.mjs`](../../../scripts/customize/tests/extensions-pruning.test.mjs)、[`scripts/customize/README.md`](../../../scripts/customize/README.md)、[`.agents/skills/project-customize/SKILL.md`](../../../.agents/skills/project-customize/SKILL.md)

---

## 核心调研结论摘要

1. **第 7 业务子仓 `ateng-solid-portal-web` 属于纯 Node 22+ / pnpm 栈，多仓治理与 `ADR-0009` `28004` 端口接入摩擦极低，但需专门补齐 SSR 运行态语义**：
   - 根 [`.gitignore`](../../../.gitignore) 第 8 行已预埋 `/ateng-solid-portal-web/`；[`scripts/workspace.sh`](../../../scripts/workspace.sh) 仅需在 `REPOS`（`#L34-L41`）与 `get_repo_adapter_file()`（`#L288-L298`）两处挂接即打通 7 子仓同步、公共规约与单仓定制工具分发，且不引入额外原生工具链负担。
   - [`ADR-0009`](../../adr/0009-unified-low-conflict-port-scheme.md)（`#L32, L56`）已为门户预留 `28004 ~ 28099`，直接划拨 **`28004`** 零撞口。[`scripts/solid.sh`](../../../scripts/solid.sh) 已在第五阶段将 `invoke_server_for_mode_with_flags`（`#L2945-L3063`）重构为 Bash 3.2 兼容的 `KEY=VALUE` 命名参数，可直接复用 `web_*` 函数族并增补 SSR 兼容点：端口/代理变量兼容 `PORT` 与 `PORTAL_API_UPSTREAM`/`API_UPSTREAM`、产物目录与 `--preview` 兼容生产 SSR `pnpm run start`、探活升级为 TCP 监听 + HTTP `/healthz` 就绪校验，并坚持 `start all`/`build all` 低内存基线不受影响。
2. **容器交付 `ADR-0012` 应以「Node 22 SSR Standalone 容器」承接真 SSR/SEO 与多租户自定义域名，并必须修正容器内网回源 `Host` 头覆写与双跳代理 IP 限流两大陷阱**：
   - 相比复用 `nginx-unprivileged` 的纯静态/SSG 容器，只有 **Node 22 SSR Standalone 非 root 容器**（UID `1000`、统一暴露容器端口 `8080`、映射到宿主机 `28004`、`NODE_OPTIONS=--max-old-space-size=256`、`node` 原生 `fetch` 健康检查 `/healthz`）才能同时支持“管理端发布文章 ➔ 门户秒级生效的真 SSR HTML/Meta/JSON-LD/`sitemap.xml`”与“单镜像按域名动态隔离多租户站点”。
   - **关键实证陷阱**：① 后端 `sys_tenant`（[`SysTenant.java#L24-L63`](../../../ateng-solid-server/ateng-solid-system/src/main/java/io/github/atengk/solid/system/entity/SysTenant.java)）无 `domain` 字段，多租户域名绑定宜由门户站点表独立承载；② SSR 容器内网请求 `http://server:28100` / `http://gateway:28100` 时，HTTP `Host` 会变成内网服务名，必须显式透传规范化的 `X-Forwarded-Host`（或专用 `X-Portal-Host`）并由后端严格按已发布域名白名单匹配（严禁未校验反射防 Host Header Injection）；③ 外层 HTTPS Nginx ➔ `portal-web` SSR 容器 ➔ 后端网关构成两层反代，Cloud 态须设 `SOLID_GATEWAY_TRUSTED_PROXY_COUNT=2`（单体须配 `SOLID_TRUSTED_PROXIES`），否则所有公网留资请求会挤爆同一个 `portal-web` 容器 IP 限流桶。
   - **镜像坐标与底座保护**：GHCR（`ghcr.io/<owner>/ateng-solid-portal-web`）+ 阿里云 ACR（`registry.cn-chengdu.aliyuncs.com/<ns>/ateng-solid-portal-web`）双架构（`provenance: false`、`sbom: false`、`crane v0.22.1` 同步）100% 沿用 `ADR-0012`；若新建自建 Node 22 基础镜像（而非直用 `${BASE_IMAGE_REGISTRY}/library/node:22-alpine`），必须同步扩展 `fs-ops.mjs#L325` 与 `guards.mjs#L39` 的只读基础镜像保护正则。
3. **根仓 `e2e/` 应复刻 `mp` 真实拉起服务范式（托管 `28004`），以「裸 HTTP 爬虫抓取 + Playwright 浏览器交互 + 双轨管理端协同 + 只读 DB/Redis 探针」闭环验证真 SEO 与多租户隔离**：
   - 不同于原生 `app`/`desktop`，`portal-web` 是标准 Web + SSR 端，必须在 `e2e/src/core/config.ts` 新增 `portalWebUrl`（默认 `http://localhost:28004`），在 `solid.sh` 新增 `ensure_test_portal_web_running()` 按需启停并还原，在 `test-fixtures.ts` 新增 `createPortalPage` 夹具（挂载零异常与水合告警监控）。
   - **零 DNS 零改 hosts 离线多租户域名校验**：`e2e/src/core/guards.ts#L10-L37` 严格拦截非回环主机名，因此 E2E 统一请求 `127.0.0.1:28004` 并通过 `extraHTTPHeaders` 注入 `X-Forwarded-Host`（叠加兜底租户路径），零外部 DNS 依赖即可稳定闭环多租户隔离、未登记域名拒止与停用租户拦截。
4. **白标脱壳引擎 `v1.5 ➔ v1.6` 存在 4 处高危接缝必须在立项与设计期前置锁死**：
   - **接缝一（`deploy/compose/` 条件留存边界扩充）**：现行 [`adapters/root.mjs#L250-L260`](../../../scripts/customize/adapters/root.mjs) 与 [`index.mjs#L906`](../../../scripts/customize/index.mjs) 规定“仅当同时保留 `server` 与至少一个 PC 管理端（`admin-web` / `admin-web-vben`）才保留根仓 `deploy/compose/`”。纳入可容器化交付的 `portal-web` 后，判定必须放宽为 **`id.keepServer && (id.keepAdminWeb || id.keepAdminWebVben || id.keepPortalWeb)`**，同步放宽 `adapters/root.mjs#L269` 的 `isPruned` 判定，避免 `server + portal-web`（`adminWebVariant=none`）误删全栈编排，或 `brand` 单裁门户后 Compose 残留 `portal-web` 服务。
   - **接缝二（`single-portal-web` 正交探测顺位防误抢）**：[`index.mjs#L182`](../../../scripts/customize/index.mjs) 对 `single-admin-web` 仅判定 `package.json && src/config/brand.ts`，而 `portal-web` 极可能持有相同路径！因此 `single-portal-web` **必须插入在 `single-desktop` / `single-mp` 之后、`single-admin-web` 之前**，基于选定 SSR 框架配置与依赖特征正交识别（零撞 `single-desktop` 的 `src-tauri/`）。
   - **接缝三（`<= 1.5` 旧清单与老 CLI 双重隐式收敛防击穿 `REAL-EXT-1 ~ 50`）**：既对显式 `schemaVersion <= '1.5'` 且未传 `portalWebVariant` 的旧清单自动收敛为 `'none'`（`PORTAL_WEB_PRUNED_FOR_LEGACY_SCHEMA`），也对未传 `schemaVersion` 且排除门户核心后端扩展的老 CLI 调用（如 `REAL-EXT-2` 的 `--extensions none`）自动收敛为 `'none'`（`PORTAL_WEB_AUTO_PRUNED_WITHOUT_PORTAL`），双重护航 50 组既有真实副本回归零击穿。
   - **接缝四（`.gitignore` 占位行改写与 SSR 构建缓存/锚点守卫）**：[`adapters/root.mjs#L232`](../../../scripts/customize/adapters/root.mjs) 当前在 `full` 模式会硬删 `.gitignore` 中的 `/ateng-solid-portal-web/`，升级 `v1.6` 须改为按 `id.keepPortalWeb` 条件保留/改名；`guards.mjs`、`fs-ops.mjs` 与 `copyRealWorkspaceWithoutHeavyDirs` 须同步补齐 `PORTAL_WEB_ANCHORS`、`solid[-_]portal` 残留校验（豁免 `--solid-portal-*`）、SSR 构建缓存忽略目录（`.next`/`.react-router`/`.output` 等）及 `REAL-EXT-51 ~ 54` 真实副本回归。

---

## 一、多仓治理脚本与端口规范接缝审计（`ADR-0009`）

### 1.1 `scripts/workspace.sh`、根 `.gitignore` 与 7 子仓工具分发精确改造点

逐行核查 [`scripts/workspace.sh`](../../../scripts/workspace.sh)（593 行）、[`.gitignore`](../../../.gitignore)（42 行）与 [`.github/workflows/ci.yml`](../../../.github/workflows/ci.yml)（195 行），纳管第 7 独立子仓 `ateng-solid-portal-web` 的改造点高度收口：

| 源码文件与精确行号 | 现行实现实况 | 纳管 `ateng-solid-portal-web` 精确改造 |
| :--- | :--- | :--- |
| `.gitignore#L8` | **已预埋 `/ateng-solid-portal-web/`** | 根仓原厂态零改动；但必须修正 `scripts/customize/adapters/root.mjs#L232` 无条件删除该行的既有代码，改为按 `id.keepPortalWeb` 条件保留或改名为 `/${id.portalWebRepoName}/` |
| `scripts/workspace.sh#L34-L41` | `REPOS` 数组登记 6 子仓（`server`/`admin-web`/`admin-web-vben`/`mp`/`app`/`desktop`） | 追加第 7 项 `"ateng-solid-portal-web\|https://github.com/atengk/ateng-solid-portal-web.git"`；`status`、`init`、`sync [--pull]`、`checkout`、`sync-rules`、`check-rules` 自动遍历生效，零额外分支 |
| `scripts/workspace.sh#L134-L199` | `check_toolchain()` 巡检必选 Java 21 / Maven 3.9+ / Node 22+ / pnpm 11+ 及可选 Flutter/Dart、Rust/Cargo | `ateng-solid-portal-web` 为纯 Node 22+ / pnpm Web 工程，**无需追加异构 SDK 巡检**；仅需在建仓时通过 `package.json` `packageManager` 明确锁定 pnpm 主版本 |
| `scripts/workspace.sh#L277-L298` | `CUSTOMIZE_COMMON_FILES`（8 份公共文件）+ `get_repo_adapter_file()` 映射 6 仓适配器 | 在 `get_repo_adapter_file()` 追加 `ateng-solid-portal-web) printf '%s\n' "scripts/customize/adapters/portal-web.mjs" ;;`；`sync-tools` 与 `check-tools` 立即覆盖全部 **7 子仓** |
| `.github/workflows/ci.yml#L103, L113` | 根仓 CI 传 `--allow-missing` 执行 `check-rules`、`check-tools` 与 `node --test scripts/customize/tests/*.test.mjs` | 零改动自动兼容 7 子仓 |
| `scripts/README.md#L11-L14, L32-L38, L54, L71, L102-L125, L158` | 现行文档记录 6 子仓、`v1.5` 与 30 档 `--suite` | 随第六阶段工程收口同步拉平为 7 子仓、`v1.6` 与最新 `--suite` 档数 |

> **子仓定制工具扫描豁免红线（对齐 `mp`/`app`/`desktop` 既有实践）**：`sync-tools` 分发至 `ateng-solid-portal-web/scripts/customize/` 的公共内核模块包含跨端锚点字面量（`@atengk/*`、`ateng-boot`、`ateng-solid-*`）。建仓时必须在 ESLint / Biome 忽略规则中排除 `scripts/customize/**`，并在子仓生态边界检查中加 `--exclude-dir=customize`。

---

### 1.2 `ADR-0009` `28004` 端口划拨、SSR 代理与后端 CORS 实证边界

核查 [`docs/adr/0009-unified-low-conflict-port-scheme.md`](../../adr/0009-unified-low-conflict-port-scheme.md)（67 行）、[`ateng-solid-bootstrap/src/main/resources/application-dev.yml`](../../../ateng-solid-server/ateng-solid-bootstrap/src/main/resources/application-dev.yml)（`#L48-L55`）、[`ateng-solid-cloud-gateway/src/main/resources/application-dev.yml`](../../../ateng-solid-server/ateng-solid-cloud/ateng-solid-cloud-gateway/src/main/resources/application-dev.yml)（`#L21-L41`）及双模式 `application-prod.yml`：

1. **端口矩阵顺位落位（零冲突、零断层）**：
   - `28000`：`ateng-solid-admin-web`
   - `28001`：`ateng-solid-admin-web-vben`
   - `28002`：`ateng-solid-mp`
   - `28003`：`ateng-solid-desktop`
   - **`28004`（第六阶段正式划拨）**：`ateng-solid-portal-web`（本地 `dev`、生产预演 `preview/start` 与容器宿主机默认映射端口三态一致；剩余 `28005 ~ 28099` 共 95 个预留端口留予远期端）。
2. **后端 CORS 实证核查与同源回源结论**：
   - 单体 `bootstrap/application-dev.yml#L50` 虽有 `allow-localhost: true`，但 **Cloud 网关 `cloud-gateway/application-dev.yml#L25-L27` 仅放行 `http://localhost:${SOLID_DEV_WEB_PORT:28000}` 与 `http://127.0.0.1:${SOLID_DEV_WEB_PORT:28000}`**，且单体与 Cloud 生产态 `application-prod.yml` 均严格 Fail-Closed（`${SOLID_CORS_ALLOWED_ORIGINS:}`）。
   - 因此 `ateng-solid-portal-web` 无论在开发态（`localhost:28004`）还是生产容器态，都应遵循与双管理端、`mp` 一致的**同源访问原则**：
     - **SSR 服务端渲染期**：由 Node 服务端经内网私有环境变量 `PORTAL_API_UPSTREAM`（兼容 `API_UPSTREAM`，本地默认 `http://127.0.0.1:28100`）直连后端，不存在浏览器 CORS 问题；
     - **浏览器客户端交互期**（提交留资表单、点赞/搜索、访问本地存储文件 `/storage/local/download` 等）：通过门户应用内置路由代理/Rewrite（或前置反代）以同源相对路径转发 `/public/ext/portal/**`、`/storage/local/download`（及按需 `/public/ext/i18n/**`）至后端 `28100`，**零需放宽后端开发或生产 CORS 白名单**。
3. **环境变量命名隔离红线**：
   - 严禁把内网后端回源地址（如 `http://server:28100` / `http://gateway:28100`）放入 `NEXT_PUBLIC_*` 或 `VITE_*` 等会打包进浏览器客户端 Bundle 的公开变量中，统一收敛至仅服务端可见的 `API_UPSTREAM` / `PORTAL_API_UPSTREAM`；公网规范域名则通过独立的 `PORTAL_PUBLIC_ORIGIN`（如 `https://www.example.com`）注入，用于生成 `<link rel="canonical">`、`og:url` 与 `sitemap.xml`。

---

### 1.3 `scripts/solid.sh` 纳管 `portal-web`（含 SSR 启停探活与双态编排）

逐行审计 [`scripts/solid.sh`](../../../scripts/solid.sh)（4706 行）与对称脱壳模板 [`scripts/customize/templates/runtime-and-deploy.mjs`](../../../scripts/customize/templates/runtime-and-deploy.mjs)（`renderWorkspaceRuntimeSh` `#L1665-L2484`），确认 `portal-web` 无需新建异构函数族，**直接复用既有 `web_*` 函数族并针对 SSR 补强 4 处精准扩展点**即可干净纳管：

| 锚点函数与行号 | 现行实现 | 纳管 `portal-web` 精确改造 |
| :--- | :--- | :--- |
| 路径常量（`#L33-L40`） | 定义 `SERVER_DIR` 至 `DESKTOP_DIR` 共 6 仓路径 | 追加 `PORTAL_WEB_DIR="$ROOT_DIR/ateng-solid-portal-web"` |
| 目标归一化与参数解析（`#L4420-L4431, L4484, L516-L525`） | `normalize_target` 支持 6 端及别名；`validate_runtime_args` 校验 Vite 参数冲突 | 追加目标 `portal-web` 及别名 `portal`（`portal-web\|portal`）；将 `portal-web` 纳入 `--web-args` / `--` 端口参数防冲突校验（同时拦截 `--port`/`-p` 透传冲突） |
| `web_*_for` 路由表（`#L758-L810`） | `web_dir_for`、`web_repo_name_for`、`web_env_dir_for`、`web_dist_dir_for`、`web_default_port_for`、`web_state_key_for` | 全部追加 `portal-web)` 分支：目录 `$PORTAL_WEB_DIR`、仓名 `ateng-solid-portal-web`、默认端口 `28004`、状态键 `portal-web`；**关键校准**：`web_dist_dir_for` 须与 `#451` 最终选定 SSR 框架构建输出目录对齐（如 `.next` / `build` / `dist`），防止 `web_start#L1144` 在 `--preview` 下误判未构建而重复触发全量 `pnpm build` |
| `resolve_web_port` & `resolve_web_proxy_target`（`#L812-L841`） | 仅读 `VITE_PORT` 与 `VITE_PROXY_TARGET` | 当 `variant == "portal-web"` 时按优先级依次探测 `PORT` ➔ `VITE_PORT`（兜底 `28004`）与 `API_UPSTREAM` ➔ `PORTAL_API_UPSTREAM` ➔ `VITE_PROXY_TARGET`（兜底 `http://127.0.0.1:28100`），避免被非 Vite SSR 框架的环境变量命名卡死 |
| `web_start` 启动命令与探活（`#L1152-L1244`） | `dev` 传 `pnpm run dev --port`；`preview` 传 `pnpm run preview --host --port`；仅用 `is_port_listening` 判定就绪 | ① `portal-web` 分支统一透传环境变量 `PORT=$web_port`：`dev` 调 `env PORT=$web_port pnpm run dev`，`--preview` 调 `env PORT=$web_port pnpm run start`（或统一约定 `package.json` 暴露标准 `dev`/`preview` 脚本并在内部透传 `PORT`，可实现与 `solid.sh` 零耦合！）；② 对 `portal-web` 增加**二次 HTTP 探活**：监听就绪后轮询 `http://127.0.0.1:${web_port}/healthz` 返回 `200`（最长等待剩余 timeout），消除 SSR 冷启动或首个路由编译窗口导致的瞬态 `502`/超时 |
| `cmd_start` / `cmd_stop` / `cmd_status` / `cmd_logs` / `cmd_build` / `cmd_check`（`#L1849-L2160`） | `all` 目标保持低内存（仅拉起 `server + $OPT_WEB_VARIANT`），`stop`/`logs`/`status`/`check` 按需聚合其他端 | ① **严守 `start all` / `build all` 低内存基线不变**（不默认拉起 `portal-web`）；② `cmd_stop all` 检测到 `$PID_DIR/portal-web.pid` 时自动补停；③ `cmd_logs_all` 检测到 `$LOG_DIR/portal-web.log` 时纳入彩色标签聚合；④ `cmd_status all` 与 `cmd_check all` 在 `$PORTAL_WEB_DIR` 存在时自动输出状态与巡检（缺失依赖 `node_modules` 拦截）；⑤ 单端 `start/stop/restart/status/logs/build/check portal-web` 全线打通，`build portal-web --with-tests` 执行四合一门禁 |
| 单体与 Cloud 双态编排与 E2E 开关注入（`#L2945-L3063, L3736-L4418`） | `invoke_server_for_mode_with_flags` 已完成 `KEY=VALUE` 命名参数重构 | ① `warn_proxy_port_mismatch` 兼容单体/Cloud 统一 `28100` 端口；② 在 `invoke_server_for_mode_with_flags`、`build_default_restore_kv_flags` 与 `prepare_test_server_flags` 按需追加门户扩展命名开关（如 `ext_portal`、门户限流/匿名测试覆写键）；③ 新增 `ensure_test_portal_web_running()` 纳入 E2E 临时拉起与测后清理闭环 |
| 脱壳模板对称同步（`runtime-and-deploy.mjs#L1665-L2484`） | `renderWorkspaceRuntimeSh(id)` 仅涵盖 5 端 | 完整同步 `id.keepPortalWeb` 对应的变量、帮助文本、归一化分支、`web_*` 分流与 `all` 聚合分支 |

---

### 1.4 `scripts/release.sh`、`scripts/commit.sh` 与子仓 GitHub Actions 规范对齐

核查 [`scripts/release.sh`](../../../scripts/release.sh)（394 行）、[`scripts/commit.sh`](../../../scripts/commit.sh)（748 行）及 [`ateng-solid-admin-web/scripts/release.sh`](../../../ateng-solid-admin-web/scripts/release.sh)（`#L20-L39`）与 [`ateng-solid-admin-web/.github/workflows/{ci,release}.yml`](../../../ateng-solid-admin-web/.github/workflows/release.yml)：

1. **子仓 `scripts/commit.sh`**：零改动直接复用根仓版本（支持交互向导与 AI 非交互调用、`.githooks` 自愈、5s 超时防假死与受控变基）。
2. **子仓 `scripts/release.sh`**：`ateng-solid-portal-web` 为单 `package.json` 的 Node 22 / pnpm 工程（无 Tauri 三文件同步复杂度），直接在 `custom_bump_version()` 中启用标准 Node SemVer 升版逻辑：
   - 对齐 `ateng-solid-admin-web/scripts/release.sh#L29`：`npm version "$RAW_VERSION" --no-git-tag-version --allow-same-version`（或使用零副作用的 `node -e` 仅重写 `package.json` 的 `version` 字段，避免某些环境下 `npm version` 意外修改换行符或触发旧式生命周期脚本）。
3. **子仓 GitHub Actions 双工作流（严格对齐 `admin-web` 生产容器发版范式）**：
   - **`.github/workflows/ci.yml`**：包含 `validate-pr-title`（Conventional Commits）、`detect-changes`（纯文档改动短路）、`foundation-lock-guard`（`main` 分支扫描 `package.json` & `pnpm-lock.yaml` 拦截 `file:.yalc/`/`file:../`/`link:`/`.tgz`）、`quality-gate`（Node 22 + pnpm `typecheck && lint && test && build` + `bash -n scripts/*.sh` + 生态隔离扫描排除 `scripts/customize`）与 `all-checks-passed`。
   - **`.github/workflows/release.yml`**：完整 6 阶段流水线（`gate-test` ➔ `build-artifacts` ➔ `publish-release` ➔ `publish-docker` ➔ `mirror-acr-images` ➔ `deploy-server`），其中 `publish-docker` 构建推送 `linux/amd64,linux/arm64` 双架构至 `ghcr.io/<owner>/ateng-solid-portal-web`（`provenance: false`、`sbom: false`），`mirror-acr-images` 通过 SHA-256 校验 `crane v0.22.1` 按 Digest 零重编同步至阿里云 ACR，`deploy-server` 在正式版同步成功后非阻断执行 `${DEPLOY_DIR}/deploy.sh update portal-web`（若采用 Profile 启停模式则同步透传启用条件）。

---

## 二、全栈生产容器交付与 Compose 编排审计（`ADR-0012`）

### 2.1 Node 22 SSR Standalone 容器 vs Nginx 静态容器生产形态对比

逐行审计 [`docs/adr/0012-container-delivery-and-dual-registry-release.md`](../../adr/0012-container-delivery-and-dual-registry-release.md)（91 行）及两套管理端 [`deploy/docker/{Dockerfile,default.conf.template}`](../../../ateng-solid-admin-web/deploy/docker/Dockerfile)，结合门户的核心定位（动态 CMS 发布即生效 + 真 SSR SEO + 多租户自定义域名隔离），两种生产形态的关键工程差异如下：

| 对比维度 | Node 22 SSR Standalone 容器形态（推荐主形态） | Nginx 静态 / SSG 容器形态（纯静态备选形态） |
| :--- | :--- | :--- |
| **适用框架与产出** | Next.js `output: 'standalone'` / React Router v7 Node Server / TanStack Start Node / Vite SSR Server | 纯静态构建（`dist/`）或构建期预渲染 SSG |
| **运行阶段基础镜像** | `${BASE_IMAGE_REGISTRY}/library/node:22-alpine`（内置非 root 用户 `node` UID `1000:1000`，建议预装 `tini` 或在 Compose 声明 `init: true` 保证 `SIGTERM` 优雅停机）；亦可在未来按需沉淀自建 `ghcr.io/atengk/node22-runtime:22-alpine` | 直接复用 `ADR-0012` 既有 `ghcr.io/atengk/nginx-unprivileged:1.30-alpine`（非 root UID `101:101`，端口 `8080`） |
| **容器内部端口与宿主机映射** | 统一暴露容器内非特权端口 **`8080`**（通过 `ENV PORT=8080 HOSTNAME=0.0.0.0`），宿主机默认映射 `${BIND_HOST:-0.0.0.0}:${PORTAL_WEB_PORT:-28004}:8080`（与 `admin-web`/`vben` 映射规范完全对称） | 固定容器内 **`8080`**，宿主机映射 `${BIND_HOST:-0.0.0.0}:${PORTAL_WEB_PORT:-28004}:8080` |
| **动态 CMS 实时 SEO 能力** | 管理端发布/修改/下线文章后，爬虫首屏 HTML `<title>`/`<meta>`/OG/JSON-LD 与 `/sitemap.xml` **秒级即时生效**，无需重新构建镜像 | 发布新文章需重新执行 SSG 静态生成或降级为 CSR（搜索引擎首屏不可见动态正文与 Meta） |
| **单镜像多租户自定义域名** | 支持按请求 `Host`/`X-Forwarded-Host` 动态拉取对应租户站点配置与内容并输出租户专属首屏 HTML 与 `sitemap.xml` | 无法在静态文件层按域名输出差异化 SSR 首屏 HTML，仅能靠客户端 JS 运行时切品牌（丧失 SEO） |
| **容器安全与资源基线** | 非 root `USER node`、`NODE_ENV=production`、`NODE_OPTIONS=--max-old-space-size=256`（适配 4G 云主机预算）、仅拷贝最小 `standalone` 运行产物与静态资源，严禁把源码/开发依赖/`devDependencies` 带入最终镜像 | 非 root `USER 101`、极低内存占用（约 15~30MB）、零 Node 运行时攻击面 |
| **健康检查机制** | `HEALTHCHECK` 探测 `http://127.0.0.1:8080/healthz`：推荐使用镜像自带 `node -e "fetch('http://127.0.0.1:8080/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"`（零额外安装 `curl`/`wget`）；**`/healthz` 必须为纯进程存活探针，严禁级联强探测后端/DB**，防后端重启引发门户容器雪崩重启 | `CMD wget -qO- http://127.0.0.1:8080/healthz >/dev/null \|\| exit 1`（完全复用 `admin-web/deploy/docker/Dockerfile#L49-L50`） |
| **静态资源缓存与反代分工** | 容器内置服务直出 `/_next/static/**` 或 `/assets/**` 不可变长缓存头（`Cache-Control: public, max-age=31536000, immutable`）与 HTML 短缓存/再验证头，并由外层宿主机 Nginx/CDN 承接 TLS 终止与可选页面级缓存 | 容器内 `default.conf.template` 经 `NGINX_ENVSUBST_FILTER=^API_UPSTREAM$` 承接静态资源缓存与 `/public/ext/portal/`、`/storage/local/download` 反代 |

> **底座镜像只读保护联动提示**：核查 [`scripts/customize/fs-ops.mjs#L325`](../../../scripts/customize/fs-ops.mjs) 与 [`scripts/customize/guards.mjs#L38-L39`](../../../scripts/customize/guards.mjs)，当前只读基础镜像保护正则仅匹配 `(?:ghcr\.io|registry\.cn-chengdu\.aliyuncs\.com)\/atengk\/(?:openjdk21-jre|nginx-unprivileged)`。若 `#454` 决策采用官方 `${BASE_IMAGE_REGISTRY}/library/node:22-alpine` 作为 Node 22 SSR 运行镜像，则天然零脱壳误伤；若决定自建 `ghcr.io/atengk/node22-runtime` 基础镜像，则必须在 `v1.6` 同步将该镜像名加入上述两处保护正则。

---

### 2.2 内网回源、外网反代与多租户域名 `Host` / `X-Forwarded-Host` 透传安全链

经实证审计 [`deploy/compose/compose.yaml`](../../../deploy/compose/compose.yaml)、[`deploy/compose/compose.cloud.yaml`](../../../deploy/compose/compose.cloud.yaml)、[`deploy/compose/.env.example`](../../../deploy/compose/.env.example)（`#L71-L94, L232-L233`）、[`ateng-solid-bootstrap/src/main/resources/application.yml#L102`](../../../ateng-solid-server/ateng-solid-bootstrap/src/main/resources/application.yml)、[`ateng-solid-cloud-gateway/src/main/resources/application.yml#L440, L547-L560`](../../../ateng-solid-server/ateng-solid-cloud/ateng-solid-cloud-gateway/src/main/resources/application.yml) 与 [`SysTenant.java#L24-L63`](../../../ateng-solid-server/ateng-solid-system/src/main/java/io/github/atengk/solid/system/entity/SysTenant.java)，门户生产流量必须打通并守护四条链路：

```mermaid
flowchart LR
    B["公网浏览器 / 搜索引擎爬虫<br/>Host: tenant-a.acme.com"] -->|"HTTPS 443"| EDGE["外层宿主机 Nginx / 云 SLB<br/>设 Host / X-Forwarded-Host / X-Forwarded-Proto / X-Forwarded-For"]
    EDGE -->|"HTTP 127.0.0.1:28004"| SSR["ateng-solid-portal-web 容器 (Node 22 SSR :8080)<br/>1. SSR 渲染回源 API_UPSTREAM<br/>2. 同源代理 /public/ext/portal/** & /storage/local/download"]
    SSR -->|"Docker 内网直连<br/>http://server:28100 (单体)<br/>或 http://gateway:28100 (Cloud)<br/>携带 X-Forwarded-Host + X-Forwarded-For"| BE["后端统一入口 (:28100)<br/>白名单精确匹配站点域名<br/>按可信代理跳数提取真实 IP 限流"]
```

1. **内网回源地址分层契约（对齐 `ADR-0012` 三场景一致）**：
   - **子仓独立 Compose（`ateng-solid-portal-web/deploy/compose/compose.yaml`）**：配置 `extra_hosts: ["host.docker.internal:host-gateway"]` 与 `API_UPSTREAM=${API_UPSTREAM:-http://host.docker.internal:28100}`；镜像内默认兜底 `http://127.0.0.1:28100`（防止无 DNS 启动失败）。
   - **根仓单体全栈 Compose（`deploy/compose/compose.yaml`）**：`API_UPSTREAM: ${API_UPSTREAM:-http://server:28100}`，`depends_on: { server: { condition: service_healthy } }`。
   - **根仓 Cloud 全栈 Compose（`deploy/compose/compose.cloud.yaml`）**：`API_UPSTREAM: ${CLOUD_API_UPSTREAM:-http://gateway:28100}`，`depends_on: { gateway: { condition: service_healthy } }`。
2. **多租户自定义域名透传与防 Host Header Injection 边界**：
   - **实证现状**：核心租户实体 [`SysTenant.java`](../../../ateng-solid-server/ateng-solid-system/src/main/java/io/github/atengk/solid/system/entity/SysTenant.java) 无 `domain` 字段，多租户域名归属应由门户扩展自有站点配置表（如 `ext_portal_site.custom_domain`）独立维护，严禁侵入改造 `sys_tenant` 基表。
   - **内网 `Host` 覆写问题**：`portal-web` 容器内 Node 发起 `fetch('http://server:28100/public/ext/portal/...')` 时，HTTP 请求的 `Host` 头必然是 `server:28100`（而非浏览器原始域名 `tenant-a.acme.com`）。因此：
     - 外层 Nginx 必须透传 `Host $http_host`、`X-Forwarded-Host $http_host`、`X-Forwarded-Proto $forwarded_proto`、`X-Forwarded-For $proxy_add_x_forwarded_for`、`X-Real-IP $remote_addr`；
     - `portal-web` SSR 层读取入站 `X-Forwarded-Host`（优先）或 `Host`，清洗端口号与非法字符后，作为规范化的 `X-Forwarded-Host`（或与 `#452` 约定的专用头 `X-Portal-Host`）透传给后端公开接口；
     - **零信任域名白名单校验**：后端仅对精确命中“已启用且所属租户正常未过期”的站点域名记录返回数据；SSR 生成 `<link rel="canonical">`、`og:url` 与 `sitemap.xml` 时，**严禁直接信任入站未校验的 `X-Forwarded-Host` 拼装绝对 URL**，必须使用后端返回的规范站点域名（或配置项 `PORTAL_PUBLIC_ORIGIN`），彻底杜绝 Host Header Injection 与缓存投毒。
3. **双层反代真实客户端 IP 与留资限流防踩坑（实证核查）**：
   - 核查 [`deploy/compose/.env.example#L93-L94, L232-L233`](../../../deploy/compose/.env.example)：当采用「外层 HTTPS Nginx ➔ `portal-web` 容器同源代理 ➔ 后端」链路提交匿名留资表单时，流量跨越两层反代：
     - **Cloud 模式**：[`gateway/application.yml#L440`](../../../ateng-solid-server/ateng-solid-cloud/ateng-solid-cloud-gateway/src/main/resources/application.yml) 依赖 `SOLID_GATEWAY_TRUSTED_PROXY_COUNT` 从 `X-Forwarded-For` 右侧剥离可信代理跳数供 `@ipKeyResolver` 限流，生产双层反代必须置为 **`2`**；
     - **单体模式**：[`bootstrap/application-prod.yml#L98`](../../../ateng-solid-server/ateng-solid-bootstrap/src/main/resources/application-prod.yml) 依赖 `SOLID_TRUSTED_PROXIES`（CIDR 逗号列表），生产须同时信任外层 Nginx IP 与 Docker Compose 网桥网段，避免全站留资访客共享同一 `portal-web` 容器 IP 触发误限流。
4. **媒体资源外链公网可达性**：
   - 对齐 [`deploy/compose/.env.example#L72-L73`](../../../deploy/compose/.env.example)：门户文章封面图与正文插图若走 S3/MinIO，严禁向公网渲染 `http://host.docker.internal:9000/...`，必须配置浏览器可达的 `SOLID_S3_DOMAIN`（或 `SOLID_EXT_FILE_PUBLIC_BASE_URL`）；若走后端 `local` 本地存储，由 `portal-web` 同源转发 `/storage/local/download` 即可公网直出。

---

### 2.3 双仓镜像坐标规范、`deploy/compose/` 编排与可选启停设计

1. **GHCR + 阿里云 ACR 两级镜像坐标（严格遵循 `ADR-0012` 第 2.5 节）**：
   - **权威主源（GHCR）**：`ghcr.io/<owner>/ateng-solid-portal-web:<ver|major.minor|latest>`
   - **国内加速源（阿里云 ACR 个人版两级路径）**：`registry.cn-chengdu.aliyuncs.com/<namespace>/ateng-solid-portal-web:<ver|major.minor|latest>`
   - 构建参数统一暴露：`BASE_IMAGE_REGISTRY`、`PNPM_REGISTRY`、`PNPM_VERSION`、`APP_IMAGE`；构建显式关闭 `provenance: false` 与 `sbom: false`，确保 `crane v0.22.1` 按 Digest 零重编同步双架构清单。
2. **根仓 `deploy/compose/` 中 `portal-web` 启停编排策略对比（待 `#454` 拍板）**：

| 编排策略 | Compose 声明方式 | `./deploy.sh` 体验与资源影响 | 适配改动复杂度 |
| :--- | :--- | :--- | :--- |
| **平等常驻服务模式**（与 `admin-web`/`admin-web-vben` 平级） | 在 `compose.yaml` 与 `compose.cloud.yaml` 直接声明 `portal-web` 服务（无 `profiles`） | `./deploy.sh start` / `switch` / `update` 一步到位全栈齐起；`./deploy.sh update portal-web` 零干扰后端滚动更新；4G 云主机多常驻 1 个约 80~150MB 内存的 Node 进程（`NODE_OPTIONS=--max-old-space-size=256` 下仍在 4G 预算内），但仅需纯后台的部署也会拉起门户 | 低：`deploy.sh` 仅需扩展 `detect_active_mode`（`#L155`）与 `resolve_services`（`#L275`） |
| **Compose Profile 按需启用模式**（参考 `gotenberg` `#L96`） | 在 `portal-web` 下声明 `profiles: ["portal"]`，通过 `.env` 中 `COMPOSE_PROFILES=portal`（默认留空关闭）按需激活 | 纯后台部署零额外内存开销；需要门户时在 `.env` 配置 `COMPOSE_PROFILES=portal` 后 `./deploy.sh start` / `switch` 自动纳入全栈；**注意事项**：`release.yml` 的 SSH 自动更新 `./deploy.sh update portal-web` 须处理未启用 `COMPOSE_PROFILES=portal` 时的静默跳过（或显式支持 `--profile portal`），避免未启门户的服务器执行 `update portal-web` 意外拉起未配置容器 | 中：`deploy.sh` 需统一读取 `.env` 的 `COMPOSE_PROFILES` 并在单目标 `update portal-web` 时判定是否已启用 Profile |

3. **`deploy/compose/` 四文件精确接缝清单**：
   - [`deploy/compose/compose.yaml`](../../../deploy/compose/compose.yaml)（`#L25-L49, L91`）：在 `server.environment` 增加 `# === EXT:PORTAL_COMPOSE:START/END ===` 扩展开关透传；新增 `portal-web` 服务（镜像、端口 `${BIND_HOST:-0.0.0.0}:${PORTAL_WEB_PORT:-28004}:8080`、`API_UPSTREAM: ${API_UPSTREAM:-http://server:28100}`、`PORT: "8080"`、`HOSTNAME: "0.0.0.0"`、`PORTAL_PUBLIC_ORIGIN`、`NODE_OPTIONS`、`init: true`、`depends_on: server (service_healthy)`）。
   - [`deploy/compose/compose.cloud.yaml`](../../../deploy/compose/compose.cloud.yaml)（`#L27-L50, L112-L120, L167`）：在 `system.environment` 增加门户扩展开关、在 `gateway.environment` 增加门户公开接口限流参数（参考 `EXT:FILE_COMPOSE` / `EXT:DESKTOP_COMPOSE` `#L112-L119`）；新增 `portal-web` 服务（指向 `CLOUD_API_UPSTREAM:-http://gateway:28100`，`depends_on: gateway (service_healthy)`）。
   - [`deploy/compose/.env.example`](../../../deploy/compose/.env.example)（`#L17, L30, L222`）：追加 `PORTAL_WEB_TAG=latest`、`PORTAL_WEB_PORT=28004`、`PORTAL_PUBLIC_ORIGIN=`、`PORTAL_NODE_OPTS=--max-old-space-size=256`（若走 Profile 模式追加注释项 `# COMPOSE_PROFILES=portal`），以及 `# === EXT:PORTAL_COMPOSE:START/END ===` 运行期开关与网关限流参数块。
   - [`deploy/compose/deploy.sh`](../../../deploy/compose/deploy.sh)（`#L64-L71, L155, L275`）：在 `show_help`、`detect_active_mode` 容器嗅探列表（`ateng-solid-portal-web`）与 `resolve_services`（`admin-web|admin-web-vben|portal-web`）补齐 `portal-web`。

---

## 三、根仓双驱动 E2E 结合测试接缝审计（`ADR-0011`）

### 3.1 `e2e/` 现有架构实况与门户驱动范式选型

核查 [`e2e/README.md`](../../../e2e/README.md)、[`e2e/CONTEXT.md`](../../../e2e/CONTEXT.md)、[`e2e/package.json`](../../../e2e/package.json)、[`e2e/playwright.config.ts`](../../../e2e/playwright.config.ts)、[`e2e/src/core/config.ts`](../../../e2e/src/core/config.ts)、[`e2e/src/core/guards.ts`](../../../e2e/src/core/guards.ts)、[`e2e/src/core/orchestration.ts`](../../../e2e/src/core/orchestration.ts) 与 [`e2e/src/fixtures/test-fixtures.ts`](../../../e2e/src/fixtures/test-fixtures.ts)：

1. **现行基线**：纯 Node 22 + `@playwright/test` + Vitest + 只读 `db-probe.ts`（MySQL/PostgreSQL）+ `redis-probe.ts` 单引擎，现已承载 **30 档 `--suite`**、47 份端到端套件与 33 份 Vitest 离线单测；`playwright.config.ts` 保持 `admin-web` 与 `admin-web-vben` 两个 Project（串行 `workers: 1`）。
2. **为什么门户 E2E 必须复刻 `mp`（真实拉起本地 `28004`），而非 `app`/`desktop` 的纯协议模式**：
   - 门户的核心交付价值在于**真实 SSR 首屏 HTML 渲染、爬虫 SEO 元信息/结构化数据、`sitemap.xml`/`robots.txt`、浏览器端 React 水合零告警以及留资表单交互**——这些均无法仅靠直调后端 `/public/ext/portal/**` JSON 接口验证，且 Playwright 原生即是最理想的浏览器 + 裸 HTTP 双驱动引擎。
   - **关键工程接缝（4 处精准扩展）**：
     1. [`e2e/src/core/config.ts`](../../../e2e/src/core/config.ts)（`#L21-L29, L248-L271, L283-L290`）：在 `E2eRuntimeConfig` 新增 `portalWebUrl`（读取 `E2E_PORTAL_WEB_URL`，默认 `http://localhost:28004`），并纳入 `assertSafeTargetUrl(portalWebUrl, allowRemote)` 回环守卫。
     2. [`scripts/solid.sh`](../../../scripts/solid.sh)（对称 `ensure_test_mp_running` `#L4213-L4226` 与 `#L4265-L4290`）：导出 `E2E_PORTAL_WEB_URL`，新增 `ensure_test_portal_web_running()` 仅在运行门户相关 `--suite` 时按需拉起 `ateng-solid-portal-web`（`28004`）并登记进 `TEST_STARTED_WEB_TARGETS+=("portal-web")` 供 `cleanup_test_server_state` 测后自动停止还原。**推荐支持环境变量 `E2E_PORTAL_RUN_MODE=preview|dev`**，使验收既可快速跑 `dev`，也可一键切生产构建 SSR `preview` 验证真实生产首屏 HTML 与缓存头。
     3. [`e2e/src/fixtures/test-fixtures.ts`](../../../e2e/src/fixtures/test-fixtures.ts)（对称 `createMpPage` `#L151-L201`）：新增 **`createPortalPage(options)`** 夹具：
        - 默认桌面端视口 `1440×900`（支持覆写为 `390×844` 验证响应式移动端布局），`isMobile: false`；
        - 支持传入 `hostHeader`（自动注入 `extraHTTPHeaders: { 'X-Forwarded-Host': hostHeader }`）模拟多租户自定义域名；
        - 自动挂载 `RuntimeInvariantTracker`（[`invariants.ts`](../../../e2e/src/core/invariants.ts)），强断言零 `pageerror`、零 `console.error`（天然捕获 React Hydration Mismatch 报错！）与零 `5xx`，并在用例结束 LIFO 关闭上下文。
     4. **离线多租户域名零 DNS 解决方案（实证规避 `guards.ts` 回环拦截）**：核查 [`e2e/src/core/guards.ts#L10-L37`](../../../e2e/src/core/guards.ts)，`LOOPBACK_HOSTS` 仅允许 `localhost`/`127.0.0.1`/`::1`。因此 E2E 严禁依赖外部通配 DNS（如 `*.lvh.me`）或篡改宿主机 `/etc/hosts`，而是统一请求 `http://127.0.0.1:28004` 并通过 `extraHTTPHeaders` / `APIRequestContext` 注入 `X-Forwarded-Host`（如 `e2e-t1.portal.test`），同时验证兜底路由（如 `/t/<tenantCode>`），保证离线、跨 OS 100% 确定性复现。

---

### 3.2 `portal-web` 套件分层拆分与 `orchestration.ts` 31+ 档编排接缝

延续 `e2e/` 既有的“单扩展独立档位 + 聚合跨扩展端级档位”双层规范（对称 `ext-member`/`ext-mall`/`mp` 与 `ext-desktop`/`ext-workspace`/`desktop`）：

1. **`TestSuiteTier` 增量档位（[`e2e/src/core/orchestration.ts#L12-L42, L199-L208, L658`](../../../e2e/src/core/orchestration.ts)）**：
   - **独立扩展档位**：按 `#452` 最终后端扩展划分新增对应档位（若单一后端扩展即 `--suite ext-portal` 对应 `@ext-portal`；若拆分如 `ext-cms` + `ext-portal` 则各自独立建档），默认 `tenant=true`、`captcha=false`，拒绝与 `--captcha true` 组合。
   - **聚合端级档位 `--suite portal`（对称 `--suite mp` / `--suite desktop`）**：
     - **切片 1（`@portal-core`）**：开启门户核心后端扩展（单租户/多租户核心闭环、真 SSR SEO、双管理端运营发布 ➔ 门户即时可见、留资防刷与后台跟进、Cloud 零信任）；
     - **切片 2（`@portal-collab`，按需启用）**：若门户与既有官方扩展联动（如 `ext-i18n` 多语言切换、`ext-file` 附件下载、`ext-notice` 新线索站内提醒），在切片 2 联合激活这些扩展验证跨扩展协作，全程**零新增外部 Mock 进程**。
   - **纯内核 `all` 隔离守卫**：将 `@ext-portal`、`@portal-core`、`@portal-collab` 同步加入 `buildAllCaptchaOffSteps`（`#L199-L208`）的 `grepInvert` 排除串，确保默认 `--suite all` 严守 `ext=off` 纯内核零干扰基线。
   - **领域词汇表微调（[`e2e/CONTEXT.md#L27-L29`](../../../e2e/CONTEXT.md)）**：将「全端协同验证」定义微调纳入“对外官网门户界面”，保持纯领域表述、零框架术语污染。

---

### 3.3 门户双驱动 E2E 六大核心断言矩阵

| 验证维度 | 驱动手段 | 必验核心断言与边界守卫 |
| :--- | :--- | :--- |
| **1. 真 SSR HTML / Meta / OG / JSON-LD / `sitemap.xml` 爬虫协议校验** | 裸 HTTP `request.get(portalWebUrl + path)`（不执行任何浏览器 JS） + `createPortalPage` 水合检验 | ① 首页、栏目页、文章详情页原始响应体 HTTP `200` 且直接包含后端已发布文章标题、摘要与正文文本（证明非空 `<div id="root"></div>` 客户端空壳）；② 精准解析断言 `<title>`、`<meta name="description">`、`og:title`/`og:description`/`og:url`/`og:image`、`<link rel="canonical">` 与合法可 `JSON.parse` 的 `<script type="application/ld+json">`（如 `Organization`/`Article`/`BreadcrumbList`）且含特殊字符 `<script>` 标题经安全转义防 XSS 注入；③ `GET /sitemap.xml` 返回 `application/xml` 且仅包含当前租户**已发布** URL（零草稿、零下线、零软删、零跨租户泄漏）；④ `GET /robots.txt` 含规范 `Sitemap:` 行与私有路径屏蔽；⑤ 浏览器打开后 `RuntimeInvariantTracker` 零 React Hydration Mismatch 报错与零 `5xx` |
| **2. 双管理端运营发布 ➔ 门户即时可见闭环** | Playwright `--project=admin-web` 与 `--project=admin-web-vben` 双 Project + `createPortalPage` + 裸 HTTP + `db-probe` | ① 双管理端配置站点信息、导航菜单、新建栏目与草稿文章（统一 `e2e_` 前缀）；② 草稿态下验证门户列表不可见、直访详情 slug 返回 `404`、`sitemap.xml` 不收录；③ 在管理端点击「发布」➔ 立即请求门户列表、详情页（SSR HTML + 浏览器渲染）与 `sitemap.xml` 断言秒级可见（验证后端缓存失效与 SSR 非过期脏读）；④ 编辑标题/摘要或执行「下线/撤回」➔ 门户立即同步变更或回退 `404`；⑤ 核验双管理端权限门控与租户套餐门控（未授套餐返回 `403`） |
| **3. 留资表单防刷、加密入库与后台跟进闭环** | `createPortalPage` 浏览器填单 + `APIRequestContext` 突发并发 + `db-probe` + `redis-probe` + 双管理端 UI | ① 门户留资页正常提交 `e2e_` 前缀姓名/手机号/邮箱/咨询内容 ➔ 前端提示成功且 `db-probe` 核验手机号/邮箱按 `@FieldEncrypt` 密文落库（零明文）；② 切回双管理端线索管理列表核验 `@FieldSensitive` 列表脱敏 vs 详情/编辑明文（`ADR-0007`），执行认领/跟进状态流转并校验 `@OperateLog` 异步审计落库；③ 负向防刷：触发蜜罐字段/非法参数拒止、同一客户端 IP 高频突发提交触发 HTTP `429` 限流（`redis-probe` 核验 `rate_limit:` 键并在 `registerCleanup` 安全清理） |
| **4. 多租户自定义域名 / 兜底路由隔离与停用租户拦截** | 双测试租户 `e2e_t1`/`e2e_t2` + `X-Forwarded-Host` 注入 + 兜底路径 + `tenant=false` 单租户对照 | ① `tenant=true` 下为 `e2e_t1`/`e2e_t2` 分别配置独立自定义域名与专属文章；通过 `X-Forwarded-Host` 分别访问 `portalWebUrl` 断言站点名称、导航、文章列表、详情页与 `sitemap.xml` 严格隔离；② 用 `e2e_t1` 域名直访 `e2e_t2` 文章 slug 稳定返回 `404`（零跨租户越权）；③ 平台停用 `e2e_t2` 后，再次请求其域名首页、详情页与留资提交均被安全拦截（受控停用提示/拒止，且禁止新增线索落库）；④ 发送未登记/伪造恶意域名 `evil.invalid` 时返回受控 `404`，且响应头与 HTML Canonical 绝不反射该未校验域名；⑤ `tenant=false` 单租户态免域名配置自动解析平台默认租户 `"0"` |
| **5. 单体 / Cloud 微服务双态等效与零信任** | `--mode monolith` 与 `--mode cloud` 同套套件 + `cloud-probe-client` | ① 经 `cloud-gateway` 访问 `/public/ext/portal/**` 与 `/admin/ext/portal/**` 行为与单体 1:1 等效（含 `X-Forwarded-Host` 透传与错误码一致性）；② 绕过网关直击 `cloud-system` 缺 `SA-SAME-TOKEN` 稳定返回 `403`；③ 匿名访问网关 `/admin/ext/portal/**` 稳定拦截 `401`；④ Cloud 异步操作日志经 Dubbo 跨壳落库 |
| **6. `ext=off` 纯内核零回归门禁** | `smoke.spec.ts` + `cloud-parity.spec.ts` + `extension-off-rules.ts` | ① 门户扩展关闭态下，`/admin/ext/portal/**` 与 `/public/ext/portal/**` 全路径拒止（单体 `404` / Cloud 网关管理口 `401`、公开口 `404`）；② `GET /admin/auth/info` 维持 `enabledExtensions: []`，动态菜单与路由树零 `/ext/portal` 与 `ext:portal:*` 三前缀残留，浏览器直访管理端 `/ext/portal/*` 落入 404 页 |

---

## 四、脚手架白标脱壳引擎 `SCHEMA_VERSION = '1.6'` 演进接缝审计（`ADR-0008`）

### 4.1 输入契约升级、六端拓扑约束与 `<= 1.5` 双重隐式兼容收敛

逐行审计 [`scripts/customize/schema.mjs`](../../../scripts/customize/schema.mjs)（1509 行）、[`scripts/customize/derive.mjs`](../../../scripts/customize/derive.mjs)（501 行）与 [`scripts/customize/index.mjs`](../../../scripts/customize/index.mjs)（1503 行）：

1. **常量与六端全量校验（`schema.mjs#L12-L21, L794-L1105`）**：
   - `SCHEMA_VERSION = '1.6'`，`SUPPORTED_SCHEMA_VERSIONS = ['1.0', '1.1', '1.2', '1.3', '1.4', '1.5', '1.6']`；
   - 新增 `VALID_PORTAL_WEB_VARIANTS = ['portal', 'none']`；
   - **六端禁全 `none`（`#L970-L979`）**：工作区模式下 `serverMode`、`adminWebVariant`、`mpVariant`、`appVariant`、`desktopVariant`、`portalWebVariant` 六端不得同时为 `'none'`；
   - **7 类单仓互斥强校验（`#L1002-L1104`）**：既有 6 种单仓模式（`single-server`、`single-admin-web`、`single-admin-web-vben`、`single-mp`、`single-app`、`single-desktop`）全部拦截 `portalWebVariant === 'portal'`；新增第 7 种单仓 **`single-portal-web`**，强校验其余五端均为 `'none'` 且 `portalWebVariant === 'portal'`。
2. **门户扩展强依赖校验与 `<= 1.5` 双重隐式兼容收敛（护航 `REAL-EXT-1 ~ 50` 零击穿）**：
   - **依赖特性分析**：`ateng-solid-portal-web` 消费门户后端公开内容与留资接口（如 `portal` 扩展，最终 ID 以 `#452` 为准），与 `mp`/`app` 依赖 `member` 扩展同构（不同于 `desktop` 可纯 `/admin/**` 内核运行）：
     - 若 `#454` 确认门户强依赖核心后端扩展 `<portalExtId>`：显式 `--portal-web portal` 且 `serverMode !== 'none'` 时强校 `extensions` 必须包含 `<portalExtId>`（对称 `#L980-L1001`）；`single-portal-web` 同步禁止排除 `<portalExtId>`（对称 `#L1066-L1068`）。
   - **关键实证发现——为什么必须做“旧 Schema 版本 + 缺失门户扩展”双重隐式收敛**：
     - 核查既有 `REAL-EXT-1 ~ 50` 测试发现：部分早期真实仓回归用例（如 `REAL-EXT-2`、`REAL-EXT-14`）直接通过 CLI 参数运行 `--mode full --extensions none`，**并未显式传入 `schemaVersion`**！
     - 当根工作区实际检出 `ateng-solid-portal-web/` 目录后，如果仅按 `isLegacySchemaBefore16`（`schemaVersion <= '1.5'`）收敛而不检查无 `schemaVersion` 场景，那些传入 `--extensions none` 的老测试会默认推导 `portalWebVariant = 'portal'`，要么触发强依赖报错、要么多留一仓导致断言击穿！
     - **零击穿收敛规则**（优先级自上而下）：
       1. `contextMode === 'single-portal-web'`：缺省 `'portal'`；
       2. 其他 6 种 `single-*`：缺省 `'none'`；
       3. 用户显式传 `--portal-web` / `portalWebVariant`：严格按显式值执行（并触发上述扩展强依赖校验）；
       4. 工作区不存在 `ateng-solid-portal-web/` 目录：`'none'`；
       5. 消费显式 `schemaVersion <= '1.5'` 旧清单：自动收敛为 `'none'` 并输出告警 **`PORTAL_WEB_PRUNED_FOR_LEGACY_SCHEMA`**；
       6. 未声明旧 `schemaVersion` 且 `serverMode !== 'none'` 且所选 `extensions` 不含必选门户扩展（且清单包含该扩展）：自动收敛为 `'none'` 并输出告警 **`PORTAL_WEB_AUTO_PRUNED_WITHOUT_PORTAL`**；
       7. 其余场景（非交互未传且满足扩展或 `serverMode === 'none'`）：默认 `'portal'`（保持防误删哲学）；交互向导（`promptInteractive`）、`--init-config`（`generateExampleConfig`）与 `project-customize` Skill 统一必问且默认推荐 `'none'`。

---

### 4.2 `single-portal-web` 正交探测顺位与冲突风险实证核查

逐行核查 [`scripts/customize/index.mjs#L33-L237`](../../../scripts/customize/index.mjs) 现行 7 级上下文探测链：

| 现行顺位 | 上下文模式 | 现行判定特征 | 与 `single-portal-web` 冲突风险分析 |
| :---: | :--- | :--- | :--- |
| 1 | `workspace` | `scripts/workspace.sh` 或任一标准子仓目录 | 追加 `portalWebSub = path.join(abs, 'ateng-solid-portal-web')`、`portalWebDir`、`hasPortalWeb` |
| 2 | `single-server` | `pom.xml` + `ateng-solid-{bootstrap,cloud,core-tests}` | 完全正交（无 `pom.xml`） |
| 3 | `single-app` | `pubspec.yaml` 含 `sdk: flutter` | 完全正交（无 `pubspec.yaml`） |
| 4 | `single-desktop` | `package.json` + `src-tauri/tauri.conf.json` + `src-tauri/Cargo.toml` | 完全正交（纯 Web 门户无 `src-tauri/`；虽同为 React，但不会误判） |
| 5 | `single-mp` | `package.json` + `manifest.config.ts` / `pages.config.ts` / `@dcloudio/uni-mp-weixin` | 完全正交（门户无 UniApp 文件与依赖） |
| **6（必须插入于此）** | **`single-portal-web`** | **`package.json` + 选定 SSR 框架配置/依赖指纹（且不含 `@atengk/vue`）** | **高危冲突防护点**：若排在第 7 位之后，一旦 `ateng-solid-portal-web` 同样采用 `src/config/brand.ts` 存放品牌单源，将被下方 `single-admin-web`（`#L182`）抢先误判！ |
| 7 | `single-admin-web` | `package.json` + `src/config/brand.ts` | 排在 `single-portal-web` 之后，安全承接 Vue 3 + `ateng-ui` 自研管理端 |
| 8 | `single-admin-web-vben` | `package.json` + `apps/web-solid/src/preferences.ts` | 完全正交 |

> **探测指纹锁定建议**：随 `#451` 拍板 React SSR 框架后，建议采用「**框架专属配置文件存在性 OR `package.json` 依赖/名称特征（同时排除 `@atengk/vue`）**」双重判定（例如 Next.js 判 `next.config.{ts,mjs,js}` 或 `dependencies.next`；React Router v7 判 `react-router.config.ts` 或 `@react-router/node`；Vite SSR 判 `src/entry-server.tsx` 且依赖含 `react` 不含 `src-tauri`），确保无论脱壳前还是单仓多次校验（如 `brand` 模式二次执行）均 100% 精准命中 `single-portal-web`。

---

### 4.3 门户标识派生、`adapters/portal-web.mjs` 与 `deploy/compose/` 留存边界重大变化

#### 1. 门户标识派生表（`derive.mjs` & `index.mjs` CLI 选项）

| 标识键名与 CLI 选项 | 载体文件 | `full` 默认派生（以 `acme-erp` 为例） | `brand` 模式行为 |
| :--- | :--- | :--- | :--- |
| `portalWebRepoName` (`--portal-web-repo-name`) | 目录名、`package.json` `name`、GHCR/ACR 镜像仓名、Compose `container_name`、`.cliff.toml` | `overrides.portalWebRepoName \|\| '<artifactPrefix>-portal-web'`（`acme-erp-portal-web`） | 保持 `ateng-solid-portal-web` |
| `portalSiteTitle` (`--portal-title`) | 品牌单源、首页默认 `<title>`、OG `og:site_name`、`.env*` | `overrides.portalSiteTitle \|\| '${brandShortName} 官网'`（1~64 字符） | 改写展示标题 |
| `portalPublicOrigin` (`--portal-origin`) | `.env.example`、`deploy/compose/.env.example`、Canonical / `sitemap.xml` / `robots.txt` 兜底基址 | 显式合法 `http(s)://` URL；未传时 `full` 清洗为 `https://portal.example.com`（**禁残留上游演示域名**） | 保留或按显式覆写更新 |
| `portalStoragePrefix` | 浏览器偏好存储键（主题/语言）前缀 | `${storagePrefix}-portal`（`acme-erp-portal`） | 保持 `solid-portal` |

#### 2. `scripts/customize/adapters/portal-web.mjs` 改写清册

参照 [`adapters/admin-web.mjs`](../../../scripts/customize/adapters/admin-web.mjs) 与 [`adapters/desktop.mjs`](../../../scripts/customize/adapters/desktop.mjs) 的 4 步结构化范式：

1. **步骤 0（`full` 可选扩展裁剪与条件锁文件清理）**：调用 `pruneFrontendExtensionAssets(portalWebDir, id.prunedExtensionSpecs, 'portalWeb', ops, prunedSharedAssets)`，剥离未选关联扩展（如 `i18n` 多语言、`member` 访客登录入口、`mall` 产品展厅等）对应的模块目录、路由围栏、`nginxMarkerBlocks`（若含 Nginx 模板）与独占 npm 依赖；当 `package.json` 依赖确因裁剪变化时删除过期 `pnpm-lock.yaml` 并在 `nextSteps` 提示 `pnpm install`。
2. **步骤 1（品牌单源、双态色阶与 Logo/Favicon/OG 槽位）**：
   - 更新品牌单源（如 `src/config/brand.ts`）：`shortName`、`siteTitle`、`metaDescription`、`footerText`、`storagePrefix`、`markMode`（有 `--logo` 拷贝并切 `custom`，无图降级 `monogram`）；
   - 通过 `/* === BRAND_PRIMARY_TOKENS_START/END === */` 围栏更新 `tokens.css` Light/Dark 主色阶（**刻意保持 `--solid-portal-*` CSS 变量前缀不变**，对齐 `ADR-0008` 第 2.4 节）；
   - 拷贝 `--logo` / `--favicon`（无图自动重绘匹配主色与首字母的 `favicon.svg`），同步替换默认 Open Graph 兜底分享图元信息。
3. **步骤 2（工程、环境变量与 `ADR-0012` 容器资产改写）**：
   - 改写 `package.json`（`name`/`description`/`repository`）、`.env.example`/`.env.development`/`.env.production`（**严格保护 `.env.local` 与 `.env.*.local` 不触碰**）；
   - 改写 `deploy/docker/*` 与 `deploy/compose/*`：将业务镜像坐标替换为 `ghcr.io/${id.imageOwner}/${id.portalWebRepoName}` 与 `registry.cn-chengdu.aliyuncs.com/${id.acrNamespace}/${id.portalWebRepoName}`，**经 `safeReplaceWithProtection` 严格保护通用基础运行镜像**；
   - 替换 `src/`、`tests/` 中 `SOLID_*` 环境变量前缀、`ateng-solid-portal-web`、`solid-portal` 与可选 `@author`。
4. **步骤 3（`full` 治理文件、CI 与下游 AI 文档切换）**：
   - 改写 `.cliff.toml`、`SECURITY.md`、`CONTRIBUTING.md`、`scripts/{release,commit}.sh`、`.github/`（`CODEOWNERS`、`ci.yml`、`release.yml`）；
   - 清理或归档（`--keep-upstream-docs`）`docs/{adr,specs}`，切换 `docs/agents/extension-guide.md`、`issue-tracker.md`、`AGENTS.md`（在 `templates/downstream-docs.mjs` 新增 `renderPortalWebAgentsMd(id)`）、`README.md`、`CONTEXT.md` 与 `llms.txt`。

#### 3. `deploy/compose/` 条件留存/裁剪矩阵重大边界变化（核心实证发现）

审计现行 [`adapters/root.mjs#L245-L299`](../../../scripts/customize/adapters/root.mjs)、[`index.mjs#L905-L908`](../../../scripts/customize/index.mjs) 与 [`templates/runtime-and-deploy.mjs#L2486-L2536, L2736-L3739`](../../../scripts/customize/templates/runtime-and-deploy.mjs)：

- **现行边界漏洞**：现行逻辑硬编码 `const hasAnyWeb = id.keepAdminWeb || id.keepAdminWebVben; if (!id.keepServer || !hasAnyWeb) { ops.deleteDir(composeDir); }`，且 `#L269` 的 `isPruned` 仅检测 `id.serverMode !== 'both' || id.adminWebVariant !== 'both'`。
- **纳入 `portal-web` 后的新留存公式**：
  - 定义可容器化 Web 端集合：**`const hasAnyDeployableWeb = id.keepAdminWeb || id.keepAdminWebVben || id.keepPortalWeb;`**
  - 根仓 `deploy/compose/` 留存判定：**`if (!id.keepServer || !hasAnyDeployableWeb) { 删除 deploy/compose/ }`**；
  - 重写触发条件（`adapters/root.mjs#L269`）：**`const isComposePruned = id.serverMode !== 'both' || id.adminWebVariant !== 'both' || id.portalWebVariant !== 'portal';`**（确保 `brand` 模式仅裁 `portal-web` 时也会重新渲染去掉 `portal-web` 服务，绝不残存孤儿编排项！）。
- **全组合裁剪矩阵（精确覆盖边界组合）**：

| 后端 `serverMode` | PC 管理端 `adminWebVariant` | 门户 `portalWebVariant` | 其他端 (`mp`/`app`/`desktop`) | 根仓 `deploy/compose/` 处置结果 |
| :--- | :--- | :--- | :--- | :--- |
| `monolith` / `cloud` / `both` | `admin-web` / `vben` / `both` | `portal` | 任意 | **保留并渲染**：后端 + 已选管理端 + `portal-web` |
| `monolith` / `cloud` / `both` | `admin-web` / `vben` / `both` | `none` | 任意 | **保留并裁剪**：后端 + 已选管理端（**净除 `portal-web` 服务、环境变量与 `deploy.sh` 目标**） |
| `monolith` / `cloud` / `both` | **`none`** | **`portal`** | 任意 | **新增保留并渲染**：后端 + `portal-web`（满足“纯后端 API + 对外官网/门户”独立容器交付场景！） |
| `monolith` / `cloud` / `both` | `none` | `none` | 任意（`mp`/`app`/`desktop` 均无容器镜像） | **删除 `deploy/compose/`**（单端后端使用子仓自带 `server/deploy/compose/`） |
| `none` | 任意 | 任意 | 任意 | **删除 `deploy/compose/`**（纯前端使用对应子仓自带 `deploy/compose/`） |

- **同步扩展 `templates/runtime-and-deploy.mjs`**：
  - `getDeployFrontendEntries(id)`（`#L2486-L2516`）：为每个条目增加 `kind: 'nginx-admin' | 'ssr-portal'`（或静态门户标记），使 `renderComposeWebService` 能按 `kind` 精确渲染 `portal-web` 的容器端口 `28004:8080`、SSR 环境变量（`PORT`、`HOSTNAME`、`NODE_OPTIONS`、`PORTAL_PUBLIC_ORIGIN`、`API_UPSTREAM`）、`init: true` 及可选 `profiles: ["portal"]`；
  - `renderRootDeployEnvExample(id)`（`#L2944-L3071`）与 `renderRootDeploySh(id)`（`#L3079-L3739`）：自动按 `id.keepPortalWeb` 渲染或剔除 `PORTAL_WEB_TAG`/`PORTAL_WEB_PORT`/`PORTAL_PUBLIC_ORIGIN`/`PORTAL_NODE_OPTS`、`portal-web` 目标、`detect_active_mode` 嗅探容器名。

---

### 4.4 `OFFICIAL_EXTENSIONS`、`guards.mjs`、`fs-ops.mjs`、根调度与 `--verify` 全量补齐清册

| 源码模块与精确行号 | 升级 `SCHEMA_VERSION = '1.6'` 精确改造点 |
| :--- | :--- |
| `extensions-manifest.mjs`（`#L60-L73, L265, L3011-L3157, L3450-L3454, L4046-L4180`） | ① 在 `ExtensionSpec`、`normalizeExtensionsManifest`、`collectExtensionExclusionPaths`、`pruneFrontendExtensionAssets` 新增 **`portalWeb`** 资产声明域（`moduleDirs`、`extraPaths`、`jsMarkerBlocks`、`nginxMarkerBlocks`、`packageDependencies`、`packageScripts`）；② 在 `OFFICIAL_EXTENSIONS` 追加第六阶段门户扩展（第 23+ 项，覆盖 `server` Maven 模块/宿主 POM/YAML/Gateway 路由与匿名白名单、`adminWeb`/`adminWebVben` 双管理端运营页与 `cspellWords`、`compose` 围栏与默认变量、`e2e.extraPaths`）；③ 若门户复用短信/邮件或文档基础设施，仅需把门户扩展 ID 追加进 `SHARED_FOUNDATION_ASSETS`（`#L99-L258`）对应 `owners`，引用计数算法零改动复用 |
| `guards.mjs`（`#L28-L127, L210-L345, L405-L567, L591-L700`） | ① 新增 `PORTAL_WEB_ANCHORS`（含 `react`、`react-dom` 及 `#451` 锁定框架核心包），接入 `ALL_FOUNDATION_ANCHORS` 与 `captureFoundationSnapshot({ portalWebDir, keepPortalWeb })`；② 在 `CODE_AND_BUILD_EXTS` 补 `.mjs`/`.cjs`/`.mts`，在 `TEXT_SCAN_EXTS` 补 `.cjs`/`.mts`/`.mdx`/`.template`；③ 在 `countAnchorsInDir` 与 `scanResiduals` 的 `ignoreDirs` 补充 SSR 构建产物目录（`.next`、`.react-router`、`.output`、`.nitro`、`.tanstack` 等，最终随 `#451` 精准收敛），在 `shouldScanTextFile` 豁免 `.env.development.local` / `.env.production.local`；④ `checkPrereleaseFoundation` 新增 `keepPortalWeb && targets.portalWebDir` 拦截 `package.json` 的 `file:.yalc/`/`file:../`/`link:`/`.tgz`；⑤ `scanResiduals` `fullChecks` 追加 `/(?<![-a-zA-Z0-9_])solid[-_]portal(?![a-zA-Z0-9_])/g`（不误伤 `--solid-portal-*` 与 `.solid-portal-*`）与 `/ateng-solid-portal-web\b/g`；⑥ 若新增自建 Node 22 基础运行镜像，同步扩展 `PROTECTED_BASE_IMAGE_REGEX`（`#L39`）与 `fs-ops.mjs#L325` |
| `fs-ops.mjs`（`#L200-L216, L325, L585-L642`） | ① `walkFiles` 默认 `ignoreDirs` 补充门户 SSR 构建目录；② `cleanupCustomizerTools` 补 `portalWebFinalDir`，保障 `full` 脱壳后 7 个子仓的 `scripts/customize*` 全部自清理完毕 |
| `adapters/root.mjs`（`#L83-L299, L412-L752`） | ① `isPruned`（`#L506-L511`）追加 `\|\| id.portalWebVariant !== 'portal'`；② 物理删仓（`#L538`）补 `!id.keepPortalWeb`；③ `updateRootWorkspaceScript` 补 `REPOS` 与 `get_repo_adapter_file` 第 7 项；④ `updateRootGitignore`（`#L218-L234`）在 Polyrepo 下按 `keepPortalWeb` 删除或重命名为 `/${id.portalWebRepoName}/`（移除 `#L232` 无条件删除！），Monorepo 下追加 `.next/` 等忽略条目；⑤ `solid.sh` 替换与 `rootReplacements`（`#L548-L617`）补 `ateng-solid-portal-web`、`solid[-_]portal`；⑥ Monorepo 子仓清理（`#L705-L712`）与目录重命名（`#L734-L751`）补 `portalWebDir`；⑦ `renderRootScriptsReadmeMd` 补 `portal-web` |
| `templates/downstream-docs.mjs`（`#L49-L397, L789-L1195`） | ① `renderRootAgentsMd`、`renderRootReadmeMd`、`renderRootContextMapMd`、`renderRootLlmsTxt` 按 `id.keepPortalWeb` 输出门户条目与 `28004` 端口说明；② 新增 `renderPortalWebAgentsMd(id)`；③ `renderMonorepoCiYaml(id)` 新增 `portal_web_changed` 与 `portal-web-ci`（`ubuntu-latest` + Node 22 + pnpm `typecheck && lint && test && build`）；④ `renderMonorepoWorkspaceSh(id)` 将 `id.keepPortalWeb` 纳入 `node`/`pnpm` 巡检与子仓脚本 `chmod` |
| `index.mjs`（`#L248-L307, L457-L875, L981-L1490`） | ① CLI 参数映射新增 `--portal-web`/`--portal-web-variant`、`--portal-web-repo-name`、`--portal-title`、`--portal-origin`；② `promptInteractive` 新增 `5d. 对外企业官网与门户形态 (portal/none)` 与门户标题/公网基址询问；③ `resolveFinalDirs`、`repoDirs`、`checkPrereleaseFoundation`、`captureFoundationSnapshot`、`applyGitAction`、JSON 报告 `stackProfile`/`derivedIdentity` 全线补齐 `portalWeb*`；④ `runVerification`（`#L687-L742`）在 `verifyReport` 新增 `portalWebPassed: null`，将 `['企业官网与门户', finalPortalWebDir, 'portalWebPassed']` 直接纳入现有 `pnpm` 四合一循环验证并写入 `nextSteps` |
| `.agents/skills/project-customize/SKILL.md` & `scripts/customize/README.md` | 同步升级文档说明至 Schema `v1.6`、8 类上下文（含 `single-portal-web`）、7 子仓单仓工具分发、六端选型指引与 `deploy/compose/` 新留存矩阵 |

---

### 4.5 `v1.6` 单元测试与真实副本回归套件设计（`REAL-EXT-51 ~ 54`）

1. **前置更新既有测试文件**：
   - 更新 `scripts/customize/tests/{schema,derive,guards,pruning-and-vben,e2e-dryrun}.test.mjs` 中的 `SCHEMA_VERSION` 断言至 `'1.6'`，并补充六端禁全 `none`、`single-portal-web` 先于 `single-admin-web` 探测、`server + portal-web (adminWebVariant=none)` 保留 Compose 等轻量合成夹具单测；
   - 更新 [`scripts/customize/tests/extensions-pruning.test.mjs#L1410-L1467`](../../../scripts/customize/tests/extensions-pruning.test.mjs) 的 `copyRealWorkspaceWithoutHeavyDirs`，在 `skipDirs` 加入门户 SSR 构建目录（如 `.next`/`.react-router`/`.output`），在 `skipFiles` 加入 `.env.development.local` / `.env.production.local`。
2. **新增 4 组真实副本端到端回归（紧接现有 `REAL-EXT-50`）**：
   - **`REAL-EXT-51`（门户后端扩展声明与双态 Compose 渲染单测）**：校验 `OFFICIAL_EXTENSIONS` 新增门户扩展声明完整性、Cloud 网关路由与公开/管理匿名白名单拆分、`deploy/compose/` 环境变量与限流参数在 `full` / `brand` 下的对称渲染。
   - **`REAL-EXT-52`（全工作区 `v1.6` 门户多态组合矩阵）**：
     - `--dry-run --json` 核验 `schemaVersion: '1.6'`、门户 `e2e.extraPaths` 删除列表与零磁盘写入；
     - `polyrepo` 全量保留 `--portal-web portal`：断言 `ateng-solid-portal-web` 重命名为 `<slug>-portal-web`、Compose 服务名/镜像坐标/端口 `28004` 与品牌单源正确更新、通用基础运行镜像未篡改、双红线守卫 0 残留；
     - **`server + portal-web` 且 `--admin-web none` 关键边界回归**：断言根仓 `deploy/compose/` 完整留存且仅含后端 + `portal-web`（零 `admin-web` 残留），且 `deploy.sh` 通过 `bash -n` 语法校验；
     - 旧 `v1.5` 清单与无 `schemaVersion` + `--extensions none` 双重兼容性验证：断言自动触发 `PORTAL_WEB_PRUNED_FOR_LEGACY_SCHEMA` / `PORTAL_WEB_AUTO_PRUNED_WITHOUT_PORTAL` 且物理净除门户目录与 Compose 服务；
     - `monorepo` 聚合含 `--portal-web portal`：断言生成 `portal-web-ci` 作业且根 `.gitignore` 补齐 SSR 构建缓存忽略；
     - `brand` 换标保留门户与 `brand` 单裁门户（`--portal-web none`）：断言保留时仅改品牌与开关、单裁时同步重写 `deploy/compose/` 剔除 `portal-web`。
   - **`REAL-EXT-53`（`single-portal-web` 独立单仓真实副本回归）**：
     - 验证单仓上下文精确识别为 `single-portal-web`（绝不误判为 `single-admin-web`）；
     - 覆盖 `--logo`/`--favicon`/`--portal-title`/`--portal-origin` 改写、`.env.local` 保护与可选关联扩展（如 `i18n`）裁剪；
     - 对真实脱壳裁剪后的独立门户副本执行 `pnpm typecheck && pnpm lint && pnpm test && pnpm build` 真实四合一构建验证。
   - **`REAL-EXT-54`（`v1.6` 门户强校验与守卫专项）**：
     - 六端全 `none` 硬拦截、既有 6 种单仓误传 `--portal-web portal` 硬拦截、显式 `--portal-web portal` 缺必选门户后端扩展硬拦截；
     - `package.json` 注入 `file:.yalc/` 或 `file:../` 触发退出码 `3` 未锁版拦截及 `--allow-prerelease` 放行；
     - `PORTAL_WEB_ANCHORS` 防降断言、`solid-portal` 残留精准拦截且豁免 `--solid-portal-*` CSS 变量、拷贝过滤器精准跳过 SSR 缓存与本地私有 `.env.*.local`。

---

## 五、留待 `#454` 决策单拍板的显式问题清单

本调研已完成全部一线源码实证，以下 **7 项**跨模块边界依赖上游选型与产品取舍，建议在架构决策单（[`#454`](https://github.com/atengk/ateng-solid/issues/454)）逐一显式拍板锁定后再进入详细规格（Spec）编制：

1. **生产容器镜像运行形态与基础镜像路线（联动 `#451`）**：
   - 是否锁定 **Node 22 SSR Standalone 非 root 容器**作为 `ateng-solid-portal-web` 唯一官方生产镜像形态（放弃纯静态 Nginx 容器）？
   - 若走 Node 22 SSR 容器，运行阶段直接基于官方 `${BASE_IMAGE_REGISTRY}/library/node:22-alpine`，还是沉淀自建 `ghcr.io/atengk/node22-runtime:22-alpine` 并在脱壳引擎 `fs-ops.mjs#L325` / `guards.mjs#L39` 扩展只读基础镜像白名单？
2. **根仓 `deploy/compose/` 中 `portal-web` 的启停装配模式**：
   - 采用**平等常驻服务模式**（与 `admin-web`、`admin-web-vben` 平级，`./deploy.sh start` 一步拉起含门户全栈，4G 云主机多占约 80~150MB 内存），还是采用 **Compose Profile 按需启用模式**（`profiles: ["portal"]`，默认不启、通过 `.env` `COMPOSE_PROFILES=portal` 激活并同步扩展 `deploy.sh` 与 `release.yml` SSH 更新的 Profile 感知）？
3. **多租户自定义域名透传头协议与双层反代 IP 限流规范（联动 `#452`）**：
   - `portal-web` SSR 容器内网回源 `http://server:28100` / `http://gateway:28100` 时，采用标准 `X-Forwarded-Host` 头还是专用业务头 `X-Portal-Host` 传递公网原始域名？
   - 是否统一规定：外层 Nginx ➔ `portal-web` SSR ➔ 后端双层反代下，Cloud 态 `SOLID_GATEWAY_TRUSTED_PROXY_COUNT=2`、单体态将 Docker 内网网段纳入 `SOLID_TRUSTED_PROXIES`，以确保留资防刷限流精准命中公网访客真实 IP？
4. **门户 E2E 结合测试的运行形态与套件边界**：
   - `solid.sh` 的 `ensure_test_portal_web_running()` 默认以**生产构建 SSR 模式（`preview`/`start`）**运行验收真 SEO/缓存头/水合，还是默认以 **`dev` 热更新模式**运行（提供 `E2E_PORTAL_RUN_MODE` 切换）？
   - E2E 套件归口单一 `--suite portal`，还是沿用既有范式拆分为独立后端扩展档（如 `--suite ext-portal`）+ 双切片聚合端级档（`--suite portal`，含 `@portal-core` 与可选 `@portal-collab`）？
5. **门户后端扩展拆分粒度与 `portalWebVariant` 依赖强弱规则（联动 `#452`）**：
   - 后端是沉淀为单一官方扩展（如 `ext-portal`），还是拆分为内容域与门户/线索域（如 `ext-cms` + `ext-portal`）？
   - `v1.6` 脱壳中 `--portal-web portal` 是否强校验必须选中核心门户后端扩展（同 `mp`/`app` 强绑 `member` 范式，含无 `schemaVersion` + `--extensions none` 自动收敛），还是允许门户在 `--extensions none` 下以纯静态兜底页运行？
6. **根仓 `deploy/compose/` 脱壳条件留存边界放宽确认**：
   - 是否确认将 `adapters/root.mjs#L250-L260` 与 `index.mjs#L906` 的全栈 Compose 留存前提从“后端 + 管理后台”正式扩展为“**后端 + 任一可容器化 Web 端（`admin-web` / `admin-web-vben` / `portal-web`）**”，从而支持 `server + portal-web`（`adminWebVariant=none`）场景保留精简版全栈 Compose 编排？
7. **`single-portal-web` 正交探测指纹、SSR 构建目录与 `PORTAL_WEB_ANCHORS` 锁定（联动 `#451`）**：
   - 待 `#451` 拍板具体 React SSR 框架（如 Next.js / React Router v7 / TanStack Start / Vite SSR）后，同步锁死三项工程常量：① `index.mjs` 中排在 `single-admin-web` 之前的 `single-portal-web` 精确探测指纹；② `guards.mjs`、`fs-ops.mjs` 与 `copyRealWorkspaceWithoutHeavyDirs` 需跳过的 SSR 构建缓存目录；③ `PORTAL_WEB_ANCHORS` 核心底座包列表与 `solid.sh` `web_dist_dir_for("portal-web")` 路径。
