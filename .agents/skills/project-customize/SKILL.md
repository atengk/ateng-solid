---
name: project-customize
description: >-
  Guides AI Agents and developers through one-shot white-label customization and
  stack profile pruning of this open-source scaffold (renaming Project Identity,
  switching Instance Brand, pruning monolith/cloud server and admin-web/vben
  frontends, choosing polyrepo/monorepo/single topology, switching AI governance
  docs from upstream maintainer mode to downstream consumer mode, and verifying builds).
  Use when the user asks to customize, rebrand, fork, rename, prune unused
  backend/frontend stacks, or initialize a new project from ateng-solid.
---

# 脚手架二开定制与形态裁剪引导 Skill (Project Customize)

本 Skill 帮助开发者通过 AI Agent 将本开源脚手架安全改造为目标企业或个人自有项目，并按选定架构形态**精准裁掉未选用的后端/前端工程与模块**（完成后在 `full` 模式下默认自清理）。

---

## 执行纪律（严禁绕过）

1. **绝不手工全局搜索替换与手动删目录**：必须调用内置确定性引擎（`scripts/customize/index.mjs`），以防误伤 `ateng-boot`、`ateng-cloud`、`@atengk/*`、`@vben/*` 上游底座或容器基础运行镜像，或遗漏 `Cloud` / `VBen` 关联脚本、Compose 编排、Pom 依赖与 `pnpm-lock.yaml`。
2. **绝不在项目工作区内创建临时文件**：生成的 JSON 清单与中间检查产物统一写入会话 Scratch 临时目录或系统临时目录。
3. **非交互调用**：始终使用 `--config <file>` + `--dry-run --json` 或显式 CLI 参数，严禁不带参数触发阻塞式交互。
4. **先预演、获确认、再落盘**：必须先展示派生标识表、**待保留架构形态**与**拟物理删除的目录/模块高危清单**，并得到用户显式批准，方可移除 `--dry-run` 正式执行。

---

## 五步标准操作流程

### 第 1 步：采集核心参数、架构形态与可选项

向用户一次性确认以下信息（给出清晰推荐默认值）：

- **必填核心参数**：
  1. `projectSlug`：项目代号（小写 `kebab-case`，如 `acme-erp`）
  2. `serverMode`：后端形态（必问，交互推荐 `monolith`）：
     - `monolith`（仅保留单体 6 模块，删除 `cloud/`、`nacos/`、`cloud.sh`、`compose.cloud.yaml`）
     - `cloud`（保留 Cloud 三壳 + `<slug>-core-tests` 纯测试模块，删除单体生产代码与 `server.sh`）
     - `both`（保留同源双装配） / `none`（仅前端项目，移除后端）
  3. `adminWebVariant`：管理端形态（必问，交互推荐 `admin-web`；`serverMode`、`adminWebVariant`、`mpVariant`、`appVariant`、`desktopVariant`、`portalWebVariant` 六端禁止同时为 `none`）：
     - `admin-web`（仅保留自研极简版，删除 `admin-web-vben/`）
     - `admin-web-vben`（仅保留 VBen 生态版并收敛仓名为 `<slug>-admin-web`，删除 `admin-web/` 与 `solid-admin-ux` Skill）
     - `both`（保留双管理端） / `none`（仅后端、移动端、桌面端或独立官网门户项目，移除 PC 管理端）
  4. `mpVariant`：移动端小程序与 H5 形态（必问，Schema `1.3+`，默认推荐 `none`）：
     - `mp`（保留 `ateng-solid-mp` 并按 `projectSlug` 派生 `<slug>-mp`；开启后端时 `extensions` 必须包含 `member`，可单选 `member` 单裁商城或同时选 `member,mall`）
     - `none`（物理移除 `ateng-solid-mp/`）
  5. `appVariant`：跨平台原生 App 形态（必问，Schema `1.4+`，默认推荐 `none`）：
     - `app`（保留 `ateng-solid-app` 并按 `projectSlug` 派生 `<slug>-app`；开启后端时 `extensions` 必须包含 `member`，可单选 `member` 单裁商城或同时选 `member,mall`）
     - `none`（物理移除 `ateng-solid-app/`）
  6. `desktopVariant`：跨平台企业桌面工作台形态（必问，Schema `1.5+`，默认推荐 `none`）：
     - `desktop`（保留 `ateng-solid-desktop` 并按 `projectSlug` 派生 `<slug>-desktop`；**独立于 `member`/`mall`**，支持 `--extensions none` 纯内核脱壳，按 `extensions` 双向裁齐 7 项零耦合桌面扩展）
     - `none`（物理移除 `ateng-solid-desktop/`）
  7. `portalWebVariant`：对外企业官网与多租户 CMS 内容门户形态（必问，Schema `1.6`，默认推荐 `none`）：
     - `portal`（保留 `ateng-solid-portal-web` 并按 `projectSlug` 派生 `<slug>-portal-web`；开启后端时 `extensions` 必须包含 `portal`；若仅留后端+门户无管理端，根 Compose 自动去 `profiles: ["portal"]` 开箱直起）
     - `none`（物理移除 `ateng-solid-portal-web/`；支持反方向仅留后端 `portal` 扩展自研官网）
  8. `extensions`：可插拔扩展选择（全量共 **23 项**官方扩展，清单见 `scripts/customize/README.md`；必问，交互/新开项目默认 `none` 极简内核；若启用 `mp`/`app` 且含后端须含 `member`，启用 `portal-web` 且含后端须含 `portal`）：
     - `full` 模式下将对未选扩展执行前后端/小程序/原生 App/桌面端/网关/POM/YAML/`cspell.json` 物理无残留裁剪（VBen `markdown-it`/`dompurify` 受第 5 项共享资产 `vben-markdown-sanitize` 引用计数保护）；
     - `brand` 模式下保留全部扩展源码，仅按选型更新非 `prod` 配置与 `.env.example` 的运行期默认开关
  9. `javaPackage`：Java 根包名（如 `com.acme.erp`；`brand` 模式或 `serverMode === 'none'` 可省略）
  10. `brandShortName`：侧栏与登录面板品牌短名（如 `Acme ERP`）
  11. `appTitle`：应用显示全称（如 `星辰 ERP 管理后台`；`single-portal-web` 单仓可省略并由 `portalSiteTitle` 兜底）
  12. `topology`：目标仓库拓扑（`polyrepo` 保持多仓 / `monorepo` 合并为单 Git 仓 / `single` 仅改单仓，含 `single-portal-web` 等 8 类上下文）
- **可选定制项**：
  - `mode`：`full`（默认全量白标脱壳）或 `brand`（仅换标换库名，保留包名，仍支持裁剪）
  - `keepE2e`：`full` 模式默认 `false` 删除 `e2e/` 与测试子命令；需要保留则设为 `true`（仅留后端 `portal` 扩展而裁 `portal-web` 时自动保留 `ext-portal.spec.ts` 并净除 `portal-{core,collab}.spec.ts`）
  - `adminWebRepoName` / `adminWebVbenRepoName` / `mpRepoName` / `appRepoName` / `desktopRepoName` / `portalWebRepoName`：显式覆写对应前端/移动端/桌面端/门户端仓库目录名（单选 VBen 收敛 `<slug>-admin-web`，其余默认 `<slug>-{mp,app,desktop,portal-web}`）
  - `portalSiteTitle` / `portalPublicOrigin`：门户静态兜底站点标题（默认 `${brandShortName} 官网`）与可选静态公网基址（`http(s)://` 根基址，禁路径/查询串/片段；**`full` 模式未传默认留空 `""`** 守住零反射 SEO 基线，多租户站群以运行态 `primaryDomain` 为准；门户端完整保留 `pnpm-lock.yaml` 与 `--solid-portal-*` CSS 变量前缀）
  - `mpAppTitle` / `mpAppId`：小程序标题（留空按是否保留 `mall` 自动派生）与微信小程序 AppID（零凭据约束：**仅写入本地 `.env.local`，严禁写入受跟踪文件或报告输出**）
  - `appDisplayName` / `appDartPackage` / `appId` / `appAndroidId` / `appIosBundleId` / `appUrlScheme`：原生 App 标题、Dart 包名（`snake_case` + 禁关键字）、统一双端 ID 与双端独立覆写（Android 允 `_` 禁 `-`；iOS 允 `-` 禁 `_`）；**无 `javaPackage` 且保留 `app` 时必填 `appId` 或双端 ID**（禁 `com.example.*`）
  - `desktopProductName` / `desktopIdentifier` / `desktopRustLib` / `desktopUrlScheme` / `desktopUpdaterPubkey`：桌面应用名称、反向域名应用标识（禁 `_`/`com.tauri.*`/`com.example.*`；**无 `javaPackage` 且保留 `desktop` 时必填 `desktopIdentifier`**）、Rust 库名（`snake_case` 禁关键字）、深链 Scheme（禁 23 项高危保留 Scheme）与 Updater Minisign 公钥（禁私钥，不设静态更新源）；进程内事件 `solid://*` 与 `--solid-desktop-*` CSS 变量刻意保持稳定
  - `primaryColor`：6 位 Hex 主色（如 `#0f766e`，不填保留默认钴蓝）
  - `logoPath` / `faviconPath`：自定义图形路径（不传则自动降级为首字母几何徽标与匹配主色 Favicon；原生 App 拷贝至 `assets/brand/logo.<ext>`，桌面端拷贝至 `public/brand-logo.<ext>` 并按需运行 `pnpm tauri icon` 刷新多分辨率原生图标）
  - `initPassword`：`sys.user.initPassword` 初始密码（默认中性占位 `ChangeMe@2026`）
  - `gitBaseUrl`：目标团队仓库前缀（如 `https://github.com/acme-org`）
  - `authorName`：下游二开新建源码默认作者名

### 第 2 步：写入清单并执行 `--dry-run --json` 预演

将参数写为 JSON 清单（置入会话 Scratch 临时目录），执行预演并解析 JSON 输出：

```bash
node scripts/customize/index.mjs --config "<scratch>/customize.json" --dry-run --json
```

向用户清晰呈现预演报告核心摘要：
- `stackProfile`（选定的 `serverMode`、`adminWebVariant`、`mpVariant`、`appVariant`、`desktopVariant`、`portalWebVariant`、`keepE2e`、`extensionsSpec`、`selectedExtensions`、`prunedExtensions`）与 **拟物理删除目录/文件清单**（`plannedOps.dirDeletes` / `plannedOps.fileDeletes`）；
- 派生标识全表（`groupId`、`serverRepoName`、`adminWebRepoName`、`adminWebVbenRepoName`、`mpRepoName`、`mpAppTitle`、`appRepoName`、`appDartPackage`、`appDisplayName`、`appAndroidId`、`appIosBundleId`、`appUrlScheme`、`desktopRepoName`、`desktopProductName`、`desktopIdentifier`、`desktopRustLib`、`desktopUrlScheme`、`portalWebRepoName`、`portalSiteTitle`、`portalPublicOrigin`、`portalStoragePrefix`、`classPrefix`、`configPrefix`、`envPrefix`、`redisKeyPrefix`、`dbName`、`storagePrefix`）；
- 计划重命名目录/文件数、更新文件数；
- 任何阻塞或警告（特别关注 `prereleaseBlocked` 是否因拟保留端含 `-SNAPSHOT`/`file:.yalc` 触发——若处于联调测试且用户明确同意，方可在正式执行时附加 `--allow-prerelease`；若选 `monorepo` 或 `--reset-git`，必须高亮提示 `DANGEROUS_GIT_RESET`）。

### 第 3 步：获得用户确认后正式执行脱壳与裁剪

得到用户确认后移除 `--dry-run`（按需附加 `--allow-prerelease`）执行正式改造：

```bash
node scripts/customize/index.mjs --config "<scratch>/customize.json" --json
```

核对返回 JSON：
- `ok === true`
- `guardReport.foundationIntegrityOk === true`
- `guardReport.residualHits.length === 0`

### 第 4 步：执行离线全量构建与测试验证

若第 3 步未附加 `--verify`，请立即在脱壳裁剪后的保留目录验证：
- **后端**（若保留）：进入新服务端目录运行 `mvn clean test -B -T 1C -nsu`
- **前端**（若保留 `admin-web` 或 `admin-web-vben`，含单选收敛名）：进入对应前端目录运行 `pnpm typecheck && pnpm lint && pnpm test && pnpm build`
- **小程序**（若保留 `mp`）：进入对应小程序目录运行 `pnpm typecheck && pnpm lint && pnpm test && pnpm build:h5 && pnpm build:mp-weixin && pnpm check:size`
- **原生 App**（若保留 `app`）：进入对应原生 App 目录运行 `flutter pub get && dart format --output=none --set-exit-if-changed . && flutter analyze --fatal-infos && flutter test --exclude-tags live-backend`（如保留 `mall`，加跑 `bash scripts/check-mall-prune.sh`；`pubspec.lock` 在 `full` 脱壳后已清理需经 `flutter pub get` 重建）
- **桌面工作台**（若保留 `desktop`）：进入对应桌面目录先执行前端 5 步离线门禁 `pnpm typecheck && pnpm lint && pnpm test && pnpm build && pnpm check:ext-prune`，再于 `src-tauri/` 执行 Rust 3 步门禁 `cargo fmt --all -- --check && cargo clippy --all-targets -- -D warnings && cargo test`（`full` 脱壳已清理 `Cargo.lock`，如裁剪了含独占 npm 依赖的扩展则需先 `pnpm install` 刷新 `pnpm-lock.yaml`）
- **企业官网门户**（若保留 `portal-web`）：进入对应门户目录直接执行四合一离线门禁 `pnpm typecheck && pnpm lint && pnpm test && pnpm build`（已完整保留 `pnpm-lock.yaml`）并校验 `node --check build/server-entry.mjs`

### 第 5 步：交接与退场汇报

`full` 模式自检通过后会自动清理 `scripts/customize/`、`scripts/customize.sh` 及本引导 Skill，并将留存的 `AGENTS.md` / `llms.txt` / `docs/agents/` 切换为下游二开态。向用户汇报：
- 最终保留的工程目录与新的工作区入口（`AGENTS.md`、`docs/agents/extension-guide.md`）；
- 后端/前端/小程序/原生 App/桌面端/企业官网门户验证通过情况；
- 安全提醒：首次建库后尽快更改 `sys.user.initPassword`（默认 `ChangeMe@2026`）及生产环境敏感凭据；如保留 `mp` 且传入了 `mpAppId`，提醒核对本机 `.env.local` 中的 `VITE_WX_APPID`；如保留 `app`，提醒上架前补齐本地 `config/dart_defines.local.json`、`android/key.properties`、`Runner.entitlements` 与备案占位并刷新多分辨率图标（详见 `docs/deployment.md`）；如保留 `desktop`，提醒按需执行 `pnpm tauri icon <1024x1024.png>` 生成多分辨率桌面图标，并按桌面端 `docs/deployment.md` 配置 Tauri Updater Ed25519 密钥、代码签名 Secrets 与服务端自定义 Scheme/CORS 白名单；如保留 `portal-web`，提醒按门户端 `docs/deployment.md` 配置外层 HTTPS 双跳反代（`PORTAL_TRUST_PROXY` + 后端 `SOLID_TRUSTED_PROXIES` / `SOLID_GATEWAY_TRUSTED_PROXY_COUNT=2`）、租户主域名与生产媒体 HTTPS 基址（与管理端共存时需在 `.env` 配对开启 `COMPOSE_PROFILES=portal` 与 `<ENV_PREFIX>_EXT_PORTAL_ENABLED=true`）。
