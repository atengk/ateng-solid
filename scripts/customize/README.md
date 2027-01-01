# scripts/customize · 零依赖脚手架白标定制与形态/扩展裁剪引擎

> 一句话定位：面向 `ateng-solid` 根工作区与 7 个独立业务子仓的零第三方依赖 Node.js 22+ ESM 白标脱壳引擎，负责输入 Schema **`v1.6`**（向下兼容 `1.0 ~ 1.5`）校验、全栈工程标识确定性派生、六端架构形态（`server` / `admin-web` / `mp` / `app` / `desktop` / `portal-web`）与 **23 项官方 `ext-xxx` 可插拔扩展**（含 **5 项 `SHARED_FOUNDATION_ASSETS` 共享底座引用计数**）无残留裁剪、移动端小程序 `adapters/mp.mjs`、跨平台原生 App `adapters/app.mjs`、跨平台企业桌面工作台 `adapters/desktop.mjs`、企业对外官网与多租户 CMS 门户 `adapters/portal-web.mjs`（静态品牌单源、`--solid-portal-*` 双态主色围栏、Logo/Favicon 槽位与零反射 `PORTAL_PUBLIC_ORIGIN` 默认留空）、上游底座只读哨兵保护以及双红线自检。

---

## 0. 引擎模块与测试全景速查矩阵

### 0.1 核心引擎模块（16 文件）

| 模块路径 | 分发属性 | 核心职责 | 关键导出 / 覆盖范围 |
| :--- | :--- | :--- | :--- |
| [`index.mjs`](./index.mjs) | 根仓 + 七子仓同步 | CLI 入口、运行上下文探测（8 模式，含 `single-portal-web` 排第 6 位严格置于 `single-admin-web` 之前）、参数合并、交互向导、`--dry-run` / `--json` / `--verify`（含小程序五步、自适应 Flutter 四步、双阶段桌面 8 步与门户四合一门禁）主调度 | `runCli`、`promptInteractive` |
| [`schema.mjs`](./schema.mjs) | 根仓 + 七子仓同步 | Schema `v1.6` 契约校验（兼容 `1.0 ~ 1.5`；含 `mpVariant`/`appVariant`/`desktopVariant`/`portalWebVariant`、桌面四域标识与 3 项门户覆写校验、六端禁全 `none`、显式门户强校 `portal` 扩展、旧清单 `<= 1.5` 与老 CLI 双重隐式收敛）与模板生成 | `SCHEMA_VERSION`、`validateAndNormalizeInput`、`generateExampleConfig` |
| [`derive.mjs`](./derive.mjs) | 根仓 + 七子仓同步 | 由核心参数派生全栈工程标识、单选 VBen 仓名收敛、`mp*`/`app*`/`desktop*` 与 `portalWeb*`（`portalWebRepoName`/`portalSiteTitle`/`portalPublicOrigin`/`portalStoragePrefix`，`full` 未传 `portalPublicOrigin` 留空 `""`）智能派生、扩展类后缀与色阶计算 | `deriveIdentity`、`computeBrandColorPalette` |
| [`extensions-manifest.mjs`](./extensions-manifest.mjs) | 根仓 + 七子仓同步 | `OFFICIAL_EXTENSIONS` 全量 **23 项官方扩展**声明清单（含第 23 项 `portal` 与增量 `e2e.extraPaths`）、`SHARED_FOUNDATION_ASSETS` **5 项共享底座引用计数**清单（新增 VBen `vben-markdown-sanitize`，`owners: ['ai', 'portal']`）、跨端裁剪与开关调优 | `OFFICIAL_EXTENSIONS`、`SHARED_FOUNDATION_ASSETS`、`resolvePrunedSharedAssets`、`parseExtensionSelection`、`pruneFrontendExtensionAssets`、`removePackageDependencies` |
| [`guards.mjs`](./guards.mjs) | 根仓 + 七子仓同步 | 前置 Git 洁净度门禁、未锁版底座检测（含 `mp`/`desktop`/`portal-web` `package.json`、`app/pubspec.yaml` `path: ../` 及 `src-tauri/Cargo.toml` `path = "../"`）、预排除待裁扩展与归零共享资产的底座锚点快照（含 `MP_ANCHORS` / `APP_ANCHORS` / `DESKTOP_ANCHORS` / `PORTAL_WEB_ANCHORS`）、全仓残留扫描（含 `solid[-_]portal`/`ateng-solid-portal-web`，精准豁免 `--solid-portal-*`/`.solid-portal-*`、`.env.{development,production}.local` 与 `.react-router`） | `checkGitClean`、`checkPrereleaseFoundation`、`captureFoundationSnapshot`、`verifyFoundationIntegrity`、`scanResiduals` |
| [`fs-ops.mjs`](./fs-ops.mjs) | 根仓 + 七子仓同步 | `OpRecorder` 演练/落盘记录器、Java/Kotlin 包目录迁移（`moveJavaPackageTree`）、上游底座只读哨兵保护替换、YAML 重组、Flutter/Tauri/Portal 忽略目录（含 `.react-router`）与工具自清理（含 `portalWebFinalDir`） | `OpRecorder`、`safeReplaceWithProtection`、`rewriteSolidConfigYamlBlock`、`cleanupCustomizerTools` |
| [`adapters/server.mjs`](./adapters/server.mjs) | 根仓 + `server` 子仓 | 后端脱壳、`monolith`/`cloud`/`both` 形态裁剪、`ext-*` 模块裁剪、桌面 Scheme 配置与测试占位改写、Flyway/YAML/Nacos/Dockerfile/Compose/CI 改造 | `customizeServer` |
| [`adapters/admin-web.mjs`](./adapters/admin-web.mjs) | 根仓 + `admin-web` 子仓 | 自研极简端脱壳、`src/config/brand.ts` / `tokens.css` / `index.html` / Favicon/Logo / `ext-*` 模块与 Vite 代理改造 | `customizeAdminWeb` |
| [`adapters/admin-web-vben.mjs`](./adapters/admin-web-vben.mjs) | 根仓 + `admin-web-vben` 子仓 | VBen 生态端脱壳、`packages/*`/`internal/*`/`scripts/vsh/` 严格只读隔离、`apps/web-solid` ➔ `apps/web-admin`、共享 `vben-markdown-sanitize` 词条与锁文件 importer 修复 | `customizeAdminWebVben` |
| [`adapters/mp.mjs`](./adapters/mp.mjs) | 根仓 + `mp` 子仓 | 移动端小程序与 H5 脱壳、`EXT:MALL` 7 处围栏与单裁商城缓存清理、无图首字母徽标降级、`--mp-appid` 仅写 `.env.local` 零凭据落盘与 `LICENSE`/`NOTICE` 保护 | `customizeMp` |
| [`adapters/app.mjs`](./adapters/app.mjs) | 根仓 + `app` 子仓 | 跨平台原生 App 脱壳、`EXT:MALL` 裁剪与 `pubspec.lock` 清理、Dart 导入与 5 处 l10n 重写、Android Gradle/`MainActivity.kt` 物理迁包/`AndroidManifest.xml`、iOS `project.pbxproj` 6 处标识/`Info.plist`/`Runner.entitlements` 占位保护、`BrandConfig` 单源与单源 Logo 槽位 | `customizeApp` |
| [`adapters/desktop.mjs`](./adapters/desktop.mjs) | 根仓 + `desktop` 子仓 | 跨平台桌面工作台脱壳、7 项零耦合桌面扩展 5 处围栏 + 独立 capabilities + 专属 npm 依赖裁剪、Rust lib/crate/`tauri.conf.json`/Scheme/公钥改写、双锁文件清理策略、`BrandConfig` 单源、本地忽略与 `LICENSE` 保护 | `customizeDesktop` |
| [`adapters/portal-web.mjs`](./adapters/portal-web.mjs) | 根仓 + `portal-web` 子仓 | 企业官网与多租户 CMS 门户端脱壳、`app/config/brand.ts` 静态兜底品牌单源、`--solid-portal-*` 双态主色围栏、Logo/Favicon 槽位、`.env` 同步（`.env*.local` 只读保护、`PORTAL_PUBLIC_ORIGIN` 默认留空）、完整保留 `pnpm-lock.yaml` 与 `docs/deployment.md`、Dockerfile/Compose/双工作流与下游文档切换 | `customizePortalWeb` |
| [`adapters/root.mjs`](./adapters/root.mjs) | 根仓独有 | 根工作区调度：物理删除未选端（含 `mp`/`app`/`desktop`/`portal-web`）与 `solid-admin-ux` Skill、放宽根 `deploy/compose/` 留存至任意可部署前端（含纯后端+门户）、收敛 `workspace.sh`/`.gitignore`/Compose/`solid.sh`/`e2e/`（保留后端 `portal` 扩展时仅裁 `portal-{core,collab}.spec.ts`）、切换下游 AI 文档与 Monorepo 合并 | `customizeRootAndTopology` |
| [`templates/downstream-docs.mjs`](./templates/downstream-docs.mjs) | 根仓 + 七子仓同步 | 生成去除上游干扰的下游二开态 `AGENTS.md`（含 `renderAppAgentsMd`、`renderDesktopAgentsMd`、`renderPortalWebAgentsMd`）、`README.md`、`CONTEXT-MAP.md`、`llms.txt`、`extension-guide.md`、`issue-tracker.md` 与 Monorepo 聚合 CI（含 `app-ci`、`desktop-ci` 与 `portal-web-ci`） | `renderRootAgentsMd`、`renderAppAgentsMd`、`renderDesktopAgentsMd`、`renderPortalWebAgentsMd`、`renderExtensionGuideMd`、`renderMonorepoCiYaml` 等 |
| [`templates/runtime-and-deploy.mjs`](./templates/runtime-and-deploy.mjs) | 根仓独有 | 按保留形态动态生成裁剪版根工作区运行时脚本（`scripts/<slug>.sh`，对称保留或裁净 `mp`/`app`/`desktop`/`portal-web` 目标与 `/healthz` 探活）与全栈容器编排（`deploy/compose/*`，含双管理端 `profiles: ["portal"]` 守卫与纯后端+门户独留自动去 Profile 规则） | `renderWorkspaceRuntimeSh`、`renderRootComposeYaml`、`renderRootComposeCloudYaml`、`renderRootDeploySh` 等 |

### 0.2 自动化单元测试套件（7 文件 · `node --test`）

| 测试文件 | 验证焦点 |
| :--- | :--- |
| [`tests/schema.test.mjs`](./tests/schema.test.mjs) | Schema `v1.6`（含 `1.0 ~ 1.5` 兼容）合法/非法输入、`slug` 保留字、Java/Kotlin/Dart/Rust 关键字、口令策略、`mpVariant`/`appVariant`/`desktopVariant`/`portalWebVariant`、桌面四域与门户 3 项覆写拦截、六端禁全 `none`、单仓约束与扩展参数报错 |
| [`tests/derive.test.mjs`](./tests/derive.test.mjs) | 全栈派生标识、VBen 单选收敛名、`mp*`/`app*`/`desktop*`/`portalWeb*` 智能派生（含 `full` 未传 `portalPublicOrigin` 留空 `""`）、Light/Dark 与 Element Plus 色阶派生准确性 |
| [`tests/protection-and-yaml.test.mjs`](./tests/protection-and-yaml.test.mjs) | 上游底座哨兵隔离替换（保护 `ateng-boot`/`ateng-cloud`/`@atengk/*`/`Ateng*`/`@author Ateng`）与 YAML `ateng.solid` 嵌套重组 |
| [`tests/guards.test.mjs`](./tests/guards.test.mjs) | 未锁版 `-SNAPSHOT`/`.yalc`/`path: ../`/`path = "../"` 拦截、`MP_ANCHORS`/`APP_ANCHORS`/`DESKTOP_ANCHORS`/`PORTAL_WEB_ANCHORS` 底座完整性快照校验与 `solid-mp`/`solid[-_]app`/`solid[-_]desktop`/`solid[-_]portal` 残留扫描白名单逻辑 |
| [`tests/e2e-dryrun.test.mjs`](./tests/e2e-dryrun.test.mjs) | `--dry-run --json` 零写盘保证、`--allow-prerelease` 门禁放行、`single-portal-web` 单仓正交探测及 `full`/`brand` 全量执行零残留验证 |
| [`tests/pruning-and-vben.test.mjs`](./tests/pruning-and-vben.test.mjs) | 六端架构形态组合裁剪、根仓 Compose 留存矩阵（含纯后端+门户无 Profile / 双管理端+门户带 Profile / `brand` 单裁门户净除）、Monorepo `portal-web-ci`、`--keep-e2e` 细粒度裁剪及生成脚本 `bash -n` 静态校验 |
| [`tests/extensions-pruning.test.mjs`](./tests/extensions-pruning.test.mjs) | 全量 23 项 `OFFICIAL_EXTENSIONS` 与 5 项 `SHARED_FOUNDATION_ASSETS` 引用计数裁剪、`e2e.extraPaths` 删除、`REAL-EXT-1 ~ 54`（含 **`REAL-EXT-51 ~ 54`** `portal` × `ai` 共享 `vben-markdown-sanitize` 四态交叉、全工作区 `v1.6` 多态矩阵与纯后端+门户无 Profile、`single-portal-web` 真实副本离线四合一实跑及 `v1.6` 负例与守卫自测）及交互选择 |

---

## 1. 模块定位、运行上下文与工具分发边界

### 1.1 零依赖设计 & 8 种上下文自动探测

本引擎完全使用 Node.js 22+ 原生内置模块（`node:fs`、`node:path`、`node:child_process`、`node:readline/promises`、`node:test`），零 `npm install` 前置依赖。运行时通过 `detectWorkspaceContext(cwd)`（可用 `--cwd` 指定目录）自动识别 **8 类**执行上下文（**`single-desktop`、`single-mp` 与 `single-portal-web` 均严格排在 `single-admin-web` 之前**，防止因同含 `package.json` 被误判为自研管理端）：

| 上下文模式 | 识别特征 | 允许的 `topology` | 默认/允许端形态 |
| :--- | :--- | :--- | :--- |
| `workspace` | 存在 `scripts/workspace.sh` 或任一标准子仓目录 | `polyrepo`（默认） / `monorepo`（禁 `single`） | `serverMode` 与 `adminWebVariant` 非交互默认 `both`；`mpVariant`/`appVariant`/`desktopVariant`/`portalWebVariant` 按显式/旧版兼容推导；**六端禁止同时为 `none`** |
| `single-server` | 存在 `pom.xml` 且含 `ateng-solid-bootstrap` / `ateng-solid-cloud` / `ateng-solid-core-tests` | 自动默认 `single` | `serverMode` 可选 `monolith`/`cloud`/`both`；其余五端必须 `none` |
| `single-app` | 存在 `pubspec.yaml` 且含 `sdk: flutter` | 自动默认 `single` | 仅 `appVariant` 必须 `app`；其余五端必须 `none`；`extensions` 必须包含 `member` |
| `single-desktop` | 存在 `src-tauri/tauri.conf.json` 与 `src-tauri/Cargo.toml` | 自动默认 `single` | 仅 `desktopVariant` 必须 `desktop`；其余五端必须 `none`；允许 `--extensions none`；`full` 模式无 `javaPackage` 时必填 `--desktop-id` |
| `single-mp` | 存在 `manifest.config.ts` / `pages.config.ts` 或 `package.json` 含 `@dcloudio/uni-mp-weixin` | 自动默认 `single` | 仅 `mpVariant` 必须 `mp`；其余五端必须 `none`；`extensions` 必须包含 `member` |
| `single-portal-web` | 存在 `package.json` 且（含 `react-router.config.{ts,mjs,js}` 或依赖含 `@react-router/node`）且不含 `@atengk/vue`（第 6 位，严格先于 `single-admin-web`） | 自动默认 `single` | 仅 `portalWebVariant` 必须 `portal`；其余五端必须 `none`；**不强制 `extensions` 包含 `portal`**（允许单仓纯换标零摩擦） |
| `single-admin-web` | 存在 `package.json` 且含 `src/config/brand.ts` | 自动默认 `single` | 仅 `adminWebVariant` 必须 `admin-web`；其余五端必须 `none` |
| `single-admin-web-vben` | 存在 `package.json` 且含 `apps/web-solid/src/preferences.ts` | 自动默认 `single` | 仅 `adminWebVariant` 必须 `admin-web-vben`；其余五端必须 `none` |

### 1.2 根仓单源同步与 AI 引导入口

- **单源分发**：根仓 [`../workspace.sh`](../workspace.sh) 的 `sync-tools` 将公共内核（`CUSTOMIZE_COMMON_FILES`）与各子仓专属适配器单向同步至全部 **7 个子仓**（`ateng-solid-server`、`ateng-solid-admin-web`、`ateng-solid-admin-web-vben`、`ateng-solid-mp`、`ateng-solid-app`、`ateng-solid-desktop`、`ateng-solid-portal-web`），保障独立下载单仓与全工作区拥有一致的脱壳契约；`check-tools` 在 CI 中校验一致性。修改公共模块后务必在根仓执行 `bash scripts/workspace.sh sync-tools`。
- **子仓工具静态扫描豁免**：`ateng-solid-mp`、`ateng-solid-app`、`ateng-solid-desktop` 与 `ateng-solid-portal-web` 均已在 ESLint / 裁剪守卫 / GitHub Workflows / Hooks 扫描中豁免 `scripts/customize/**`，防止同步的跨端锚点误报。
- **AI Agent 引导 Skill**：根仓提供 [`.agents/skills/project-customize/SKILL.md`](../../.agents/skills/project-customize/SKILL.md)，约束 AI 严格执行“参数采集 ➔ `--config` + `--dry-run --json` 预演 ➔ 用户批准拟删除清单 ➔ 正式脱壳 ➔ 离线构建验证”。
- **无 Node 22+ 主机兜底**：
  ```bash
  docker run --rm -v "$PWD:/work" -w /work node:22-alpine \
    node scripts/customize/index.mjs --config customize.json --dry-run --json
  ```

---

## 2. 核心架构与执行流水线

```mermaid
flowchart TD
    IN["输入合并<br/>JSON 清单 (--config) < CLI 显式参数 < 交互向导 (-i)"] --> VAL["validateAndNormalizeInput (Schema v1.6)"]
    VAL --> DER["deriveIdentity<br/>派生全栈标识 · App/Desktop/Portal 标识 · 色阶 · 扩展与共享底座清单"]
    DER --> G1["前置门禁 1: Git 洁净度 (--force 可绕过)"]
    G1 --> G2["前置门禁 2: 未锁版底座阻断 (--allow-prerelease 可放行)"]
    G2 --> SNAP1["采集改造前上游底座快照<br/>(预排除待裁剪端、未选扩展与引用归零共享底座)"]
    SNAP1 --> ADAPT["OpRecorder 调度执行 (dryRun 时全内存虚拟态不落盘)<br/>server / admin-web / admin-web-vben / mp / app / desktop / portal-web / root"]
    ADAPT --> GUARD["事后双红线自检 (非 dryRun)<br/>verifyFoundationIntegrity + scanResiduals"]
    GUARD --> CLEAN["full 模式自检全绿后自动清理<br/>scripts/customize* & project-customize Skill (--keep-customizer 可保留)"]
    CLEAN --> GIT["Git 动作: 更新/移除 origin 或 --reset-git / monorepo 重建仓库"]
    GIT --> VER["可选 --verify: mvn test + PC 四合一 + MP 五步 + 自适应 App 四步 + 双阶段 Desktop 8 步 + Portal 四合一"]
```

---

## 3. 输入契约（Schema v1.6）、CLI 参数与派生规则

### 3.1 完整 CLI 选项与清单字段映射

> **覆盖优先级**：交互确认（若开启 `-i`）`>` CLI 显式参数 `>` JSON 清单（`--config`）`>` Schema 默认值。所有布尔开关均支持 `--no-<flag>` 显式置 `false`（如 `--no-verify`）。

| CLI 选项 | JSON 路径 | 类型 / 枚举 / 默认值 | 说明 |
| :--- | :--- | :--- | :--- |
| `--mode` | `mode` | `'full'`（默认） / `'brand'` | `full` 全量白标脱壳与物理裁剪；`brand` 仅换标/改库名/调非 `prod` 扩展开关，保留原包名与源码结构 |
| `--topology` | `topology` | `'polyrepo'`（默认） / `'monorepo'` / `'single'` | 目标仓库拓扑；`monorepo` 合并为单 Git 仓并重建仓库历史 |
| `--server-mode` | `serverMode` | `'monolith'` / `'cloud'` / `'both'`（非交互默认） / `'none'` | 后端架构形态裁剪选型 |
| `--admin-web` / `--admin-web-variant` | `adminWebVariant` | `'admin-web'` / `'admin-web-vben'` / `'both'`（非交互默认） / `'none'` | 管理端前端选型；工作区模式下**六端**（`serverMode`/`adminWebVariant`/`mpVariant`/`appVariant`/`desktopVariant`/`portalWebVariant`）禁止同时为 `none` |
| `--mp` / `--mp-variant` | `mpVariant` | `'mp'` / `'none'`（交互与 `--init-config` 推荐 `'none'`） | 移动端小程序形态选型；显式 `'mp'` 且含后端时强校选中 `member`，未显式传入且旧清单排除 `member` 时自动收敛 `'none'` |
| `--app` / `--app-variant` | `appVariant` | `'app'` / `'none'`（交互与 `--init-config` 推荐 `'none'`） | 跨平台原生 App 形态选型；显式 `'app'` 且含后端时强校选中 `member`，未显式传入且旧清单 `1.0 ~ 1.3` 排除 `member` 时自动收敛 `'none'`（`APP_AUTO_PRUNED_WITHOUT_MEMBER`） |
| `--desktop` / `--desktop-variant` | `desktopVariant` | `'desktop'` / `'none'`（交互与 `--init-config` 推荐 `'none'`） | 跨平台桌面工作台选型；**独立于 `member`/`mall`**，支持 `--extensions none` 纯内核脱壳；消费显式 `schemaVersion <= '1.4'` 旧清单且未显式传入时自动收敛 `'none'`（`DESKTOP_PRUNED_FOR_LEGACY_SCHEMA`），省略版本或 `>= '1.5'` 且目录存在时默认保留 |
| `--portal-web` / `--portal-web-variant` | `portalWebVariant` | `'portal'` / `'none'`（交互与 `--init-config` 推荐 `'none'`） | 对外企业官网与多租户 CMS 门户端选型；显式 `'portal'` 且含后端时强校 `extensions` 包含 `portal`；未显式传入且消费 `schemaVersion <= '1.5'` 清单或后端排除 `portal` 扩展时双重隐式收敛 `'none'`（`PORTAL_WEB_PRUNED_FOR_LEGACY_SCHEMA` / `PORTAL_WEB_AUTO_PRUNED_WITHOUT_PORTAL`） |
| `--extensions` | `extensions` | `'all'`（非交互默认） / `'none'` / CSV / `string[]` | 可插拔扩展选择（传短 ID 如 `portal` 或 `desktop,workspace`；共 **23 项**官方扩展；`--init-config` 与交互向导默认推荐 `'none'`） |
| `--slug` | `projectSlug` | **必填**，3~32 位小写 `kebab-case` | 项目代号（如 `acme-erp`），禁止 `ateng-solid`/`ateng-boot`/`ateng-cloud`/`ateng-ui` 及包含 `ateng-solid` |
| `--package` | `javaPackage` | `full` 且保留后端时**必填**（2~5 段） | Java 根包名（如 `com.acme.erp`），禁用 Java 关键字及 `io.github.atengk.{boot,cloud,solid}` |
| `--brand` | `brandShortName` | **必填**，1~32 字符 | 侧栏与登录面板展示短品牌名（如 `Acme ERP`） |
| `--title` | `appTitle` | **必填**，1~64 字符 | 浏览器标题与系统显示全称（如 `星辰 ERP 管理后台`） |
| `--group-id` | `overrides.groupId` | 默认取 `javaPackage` 前两段 | 覆盖 Maven `<groupId>` |
| `--artifact-prefix` | `overrides.artifactPrefix` | 默认同 `projectSlug` | 覆盖产物名、仓库前缀、`scripts/<prefix>.sh` 与缓存前缀基础 |
| `--module-prefix` | `overrides.modulePrefix` | 默认同 `artifactPrefix` | 覆盖后端各 Maven 子模块目录与 `artifactId` 前缀 |
| `--admin-web-repo-name` | `overrides.adminWebRepoName` | 默认 `<artifactPrefix>-admin-web` | 显式覆写自研前端目录/仓库名 |
| `--admin-web-vben-repo-name` | `overrides.adminWebVbenRepoName` | 单选 VBen 收敛 `<artifactPrefix>-admin-web`，双选 `<artifactPrefix>-admin-web-vben` | 显式覆写 VBen 前端目录/仓库名 |
| `--mp-repo-name` | `overrides.mpRepoName` | 默认 `<artifactPrefix>-mp` | 显式覆写移动端小程序目录/仓库名 |
| `--mp-title` | `overrides.mpAppTitle` | 保留 `mall` 为 `${brandShortName} 商城`，单裁 `mall` 为 `${brandShortName}` | 显式覆写小程序/H5 应用显示标题 |
| `--mp-appid` | `overrides.mpAppId` | 可选，非空强校 `^wx[0-9a-f]{16}$` | 微信小程序 AppID（零凭据约束：**仅写入 `.gitignore` 忽略的 `ateng-solid-mp/.env.local`**，严禁写入受跟踪文件） |
| `--app-repo-name` | `overrides.appRepoName` | 默认 `<artifactPrefix>-app` | 显式覆写原生 App 目录/仓库名 |
| `--app-dart-package` | `overrides.appDartPackage` | 默认 `slugToSnake(projectSlug) + '_app'` | 校验 `^[a-z][a-z0-9_]{1,63}$` 且禁 Dart 关键字与上游包名 |
| `--app-title` | `overrides.appDisplayName` | 保留 `mall` 为 `${brandShortName} 商城`，单裁 `mall` 为 `${brandShortName}` | 显式覆写原生 App 显示名称 |
| `--app-id` | `overrides.appId` | 无 `javaPackage` 且保留 `app` 时必填（或同时提供双端 ID） | 统一双端应用 ID（2~5 段纯小写字母数字，严禁 `-`/`_`/Java 与 Kotlin 关键字/`com.example.*`） |
| `--app-android-id` | `overrides.appAndroidId` | 默认取 `appId` | Android 独立覆写 ID（允 `_` 严禁 `-`，禁关键字与 `com.example.*`） |
| `--app-ios-bundle-id` | `overrides.appIosBundleId` | 默认取 `appId` | iOS 独立覆写 Bundle ID（允 `-` 严禁 `_` 防 App Store 拒收，禁 `com.example.*`） |
| `--app-scheme` | `overrides.appUrlScheme` | 默认去连字符紧凑小写字母数字 | 校验 `^[a-z][a-z0-9]{2,31}$`，`full` 模式禁含 `atengsolid` |
| `--desktop-repo-name` | `overrides.desktopRepoName` | 默认 `<artifactPrefix>-desktop` | 显式覆写桌面端目录/仓库名 |
| `--desktop-title` | `overrides.desktopProductName` | 默认 `${brandShortName} Desktop` | 显式覆写 Tauri `productName`、窗口标题与 `BrandConfig.productName` |
| `--desktop-id` | `overrides.desktopIdentifier` | `full` 且保留 `desktop` 无 `javaPackage` 时必填 | 反向域名桌面应用标识（2~5 段，严禁 `_`、`com.tauri.*`、`com.example.*`、`io.github.atengk.*`；存在 `javaPackage` 时默认自动派生 `.desktop`） |
| `--desktop-rust-lib` | `overrides.desktopRustLib` | 默认 `${slugSnake}_desktop_lib` | Rust 库名，严格 `snake_case` 且禁用 Rust 保留关键字与上游标识（对应 crate 名 `${slug}_desktop`） |
| `--desktop-scheme` | `overrides.desktopUrlScheme` | 默认 `${projectSlug}-desktop` | 桌面深链与 SSO 回调 Scheme（允许单 `-`，拦截 `http`/`https`/`file`/`tauri` 等 23 项高危保留 Scheme；`full` 模式禁含 `solid-desktop`） |
| `--desktop-updater-pubkey` | `overrides.desktopUpdaterPubkey` | 可选（留空保持 `""` 并支持 CI `SOLID_DESKTOP_UPDATER_PUBKEY` 注入） | Minisign / Tauri Updater Base64 公钥（硬拦截私钥头与非法字符；更新源地址由运行时工作区配置，不设静态 `desktopUpdaterEndpoint`） |
| `--portal-web-repo-name` | `overrides.portalWebRepoName` | 默认 `<artifactPrefix>-portal-web` | 显式覆写企业官网门户端目录/仓库名（`SLUG_REGEX`，禁 `ateng-solid`） |
| `--portal-title` | `overrides.portalSiteTitle` | 默认 `${brandShortName} 官网` | 显式覆写门户端静态兜底站点标题（1~64 非空字符） |
| `--portal-origin` | `overrides.portalPublicOrigin` | 可选（`full` 未传默认留空 `""`） | 可选静态兜底公网基址（合法 `http(s)://` 根基址，禁路径/查询串/片段，自动去尾 `/`；默认留空契合零反射 SEO 基线） |
| `--class-prefix` | `overrides.classPrefix` | PascalCase，默认 `slugToPascal(projectSlug)` | 替换 `Solid*` 核心类与扩展类前缀（如 `AcmeErp`） |
| `--config-prefix` | `overrides.configPrefix` | 1~5 段点分小写，默认 `slugToDot(projectSlug)` | 替换 YAML `ateng.solid` 为独立顶层块（禁止 `ateng.boot` / `ateng.cloud`） |
| `--env-prefix` | `overrides.envPrefix` | 大写下划线，默认 `slugToEnv(projectSlug)` | 替换 `SOLID_*` 环境变量前缀（如 `ACME_ERP`） |
| `--redis-prefix` | `overrides.redisKeyPrefix` | 须以 `:` 结尾，默认 `<snake>:` | 替换 `ateng.boot.redis.key-prefix`（如 `acme_erp:`） |
| `--db-name` | `overrides.dbName` | 小写字母数字下划线，默认 `slugToSnake(projectSlug)` | 替换默认库名 `ateng_solid`（测试库同步派生 `<dbName>_test`） |
| `--storage-prefix` | `overrides.storagePrefix` | 默认同 `projectSlug` | 浏览器 `localStorage` 命名空间前缀与本地存储路径标识 |
| `--git-base-url` | `overrides.gitBaseUrl` | 可选 URL | 团队仓库前缀（如 `https://github.com/acme-org`），自动重写 `origin` 与 `workspace.sh` |
| `--author` | `overrides.authorName` | 默认取 Git 组织名 `Team` 或 `Maintainer` | 下游二开文档约定的默认作者名 |
| `--primary-color` | `overrides.primaryColor` | 6 位 Hex，缺省 `#1d4ed8` | 传入后自动派生 Light/Dark 双态及 Element Plus 色阶 |
| `--slogan` / `--sub-slogan` / `--footer-text` | `overrides.*` | 内置企业级中性默认文案 | 覆盖登录页主标语、副标语与页脚品牌文案 |
| `--logo` / `--favicon` | `overrides.logoPath` / `faviconPath` | 文件路径（支持 relative to config dir） | Logo 限 `.svg`/`.png`/`.webp`；Favicon 限 `.svg`/`.png`/`.webp`/`.ico`；不传自动切首字母几何徽标 |
| `--init-password` | `overrides.initPassword` | 默认 `ChangeMe@2026` | 8~20 位无空白、含大小写/数字/特殊字符至少 3 类，替换种子密码 |
| `--super-admin-username` / `--default-tenant-name` / `--root-dept-name` | `overrides.*` | `superadmin` / `平台默认租户` / `平台总部` | 覆盖初始种子超管用户名、默认租户名称与根部门名称 |
| `--reset-git` | `options.resetGit` | `false` | 清空原 `.git` 历史并初始化全新 `dev` 仓库（`monorepo` 根仓必触发） |
| `--replace-author` | `options.replaceAuthor` | `false` | 显式允许覆盖存量源码中的 `@author Ateng` |
| `--keep-upstream-docs` | `options.keepUpstreamDocs` | `false` | 将原厂 `docs/{adr,specs,prototypes}` 移入 `docs/upstream-reference/` 留存而非删除 |
| `--keep-customizer` | `options.keepCustomizer` | `false` | `full` 模式下保留 `scripts/customize*` 与 `project-customize` Skill（免于自清理） |
| `--keep-e2e` | `options.keepE2e` | `false` | `full` 模式下保留并全量改造 `e2e/` 套件（默认裁剪清理） |
| `--allow-prerelease` | `options.allowPrerelease` | `false` | 允许对仍含 `-SNAPSHOT` / `.yalc` / `link:` / `.tgz` 底座的工作区执行脱壳 |
| `--verify` | `options.verify` | `false` | 正式改造完成后自动运行留存端 `mvn clean test` 与前端四合一验证 |
| `--force` | `options.force` | `false` | 跳过工作区 Git 未提交变动检查 |
| `--config` / `--init-config` | — | JSON 文件路径 | 读取清单 / 导出样例清单（默认 `customize.json`） |
| `-i`, `--interactive` / `--dry-run` / `--json` / `--cwd` | — | 开关 / 目录路径 | 交互引导 / 零写盘演练 / JSON 报告输出 / 指定执行根目录 |

### 3.2 声明式 JSON 清单示例（Schema `v1.6`，向下兼容 `1.0 ~ 1.5`）

通过 `bash scripts/customize.sh --init-config customize.json` 生成的标准清单结构如下（凭据占位仅使用合法示例口令，禁止写入生产真实密钥）：

```json
{
  "schemaVersion": "1.6",
  "mode": "full",
  "topology": "polyrepo",
  "serverMode": "monolith",
  "adminWebVariant": "admin-web",
  "mpVariant": "none",
  "appVariant": "none",
  "desktopVariant": "none",
  "portalWebVariant": "none",
  "extensions": "none",
  "projectSlug": "acme-erp",
  "javaPackage": "com.acme.erp",
  "brandShortName": "Acme ERP",
  "appTitle": "星辰 ERP 管理后台",
  "overrides": {
    "groupId": "",
    "artifactPrefix": "",
    "modulePrefix": "",
    "adminWebRepoName": "",
    "adminWebVbenRepoName": "",
    "mpRepoName": "",
    "mpAppTitle": "",
    "mpAppId": "",
    "appRepoName": "",
    "appDartPackage": "",
    "appDisplayName": "",
    "appId": "",
    "appAndroidId": "",
    "appIosBundleId": "",
    "appUrlScheme": "",
    "desktopRepoName": "",
    "desktopProductName": "",
    "desktopIdentifier": "",
    "desktopRustLib": "",
    "desktopUrlScheme": "",
    "desktopUpdaterPubkey": "",
    "portalWebRepoName": "",
    "portalSiteTitle": "",
    "portalPublicOrigin": "",
    "classPrefix": "",
    "configPrefix": "",
    "envPrefix": "",
    "redisKeyPrefix": "",
    "dbName": "",
    "storagePrefix": "",
    "gitBaseUrl": "https://github.com/acme-org",
    "authorName": "Acme Team",
    "primaryColor": "#0f766e",
    "slogan": "稳固内核 · 精密治理",
    "subSlogan": "面向企业级业务的统一认证、权限控制与运营管理平台。",
    "footerText": "星辰 ERP 控制台",
    "logoPath": "",
    "faviconPath": "",
    "initPassword": "ChangeMe@2026",
    "superAdminUsername": "superadmin",
    "defaultTenantName": "平台默认租户",
    "rootDeptName": "平台总部"
  },
  "options": {
    "resetGit": false,
    "replaceAuthor": false,
    "keepUpstreamDocs": false,
    "keepCustomizer": false,
    "keepE2e": false,
    "allowPrerelease": false,
    "verify": false,
    "force": false
  }
}
```

### 3.3 核心标识确定性派生示例（以 `acme-erp` / `com.acme.erp` 为例）

| 派生维度 | `mode: 'full'` 输出示例 | `mode: 'brand'` 输出 |
| :--- | :--- | :--- |
| `groupId` / `artifactPrefix` | `com.acme` / `acme-erp` | `io.github.atengk` / `acme-erp` |
| `serverRepoName` / `adminWebRepoName` | `acme-erp-server` / `acme-erp-admin-web` | 保持 `ateng-solid-server` / `ateng-solid-admin-web` |
| `adminWebVbenRepoName` | 单选 VBen 自动收敛 `acme-erp-admin-web`；双选 `acme-erp-admin-web-vben` | 保持 `ateng-solid-admin-web-vben` |
| `mpRepoName` / `mpAppTitle` / `mpStoragePrefix` | `acme-erp-mp` / `Acme ERP 商城`（单裁商城为 `Acme ERP`） / `acme-erp-mp` | 保持 `ateng-solid-mp` / 同左派生标题 / 保持 `solid-mp` |
| `appRepoName` / `appDartPackage` / `appId` / `appUrlScheme` / `appStoragePrefix` | `acme-erp-app` / `acme_erp_app` / `com.acme.erp.app` / `acmeerp` / `acme_erp_app` | 保持 `ateng-solid-app` / `ateng_solid_app` / `io.github.atengk.solid.app` / `atengsolid` / `solid_app` |
| `desktopRepoName` / `desktopProductName` / `desktopIdentifier` / `desktopRustLib` / `desktopUrlScheme` / `desktopStoragePrefix` | `acme-erp-desktop` / `Acme ERP Desktop` / `com.acme.erp.desktop` / `acme_erp_desktop_lib` / `acme-erp-desktop` / `acme-erp-desktop` | 保持 `ateng-solid-desktop` / 同左派生产品名 / `io.github.atengk.solid.desktop` / `ateng_solid_desktop_lib` / `solid-desktop` / `solid-desktop` |
| `portalWebRepoName` / `portalSiteTitle` / `portalPublicOrigin` / `portalStoragePrefix` | `acme-erp-portal-web` / `Acme ERP 官网` / `""`（未传留空） / `acme-erp-portal` | 保持 `ateng-solid-portal-web` / 同左派生标题 / 仅显式传入时更新 / 保持 `solid-portal` |
| `vbenAppDir` / `vbenAppPkgName` | `apps/web-admin` / `@acme-erp/web-admin` | `apps/web-solid` / `@ateng-solid/web-solid` |
| `moduleNames.*` | `acme-erp-{common,system-api,security,system,auth,bootstrap,core-tests,cloud*}` | 保持 `ateng-solid-*` |
| `classPrefix` / `configPrefix` / `envPrefix` | `AcmeErp` / `acme.erp` / `ACME_ERP` | `AcmeErp` / `ateng.solid` / `SOLID` |
| `dbName` / `testDbName` / `redisKeyPrefix` | `acme_erp` / `acme_erp_test` / `acme_erp:` | `acme_erp` / `acme_erp_test` / `acme_erp:` |
| `vbenNamespace` / `vbenStoreSecureKey` | 单端 `acme-erp`（双端 `acme-erp-vben`） / `acme-erp-storage-key` | 单端 `solid`（双端 `solid-vben`） / `ateng-solid-vben-storage-key` |

---

## 4. 架构形态裁剪与拓扑收敛

| 选型参数 | 可选值 | 物理裁剪与重构行为 |
| :--- | :--- | :--- |
| `serverMode` | `monolith` | 保留单体 6 模块（5 共享核 + `bootstrap`）；删除 `ateng-solid-cloud/`、`deploy/nacos/`、`scripts/cloud.sh`、Server 与 Root 的 `compose.cloud.yaml` 及 Cloud CI 制品矩阵 |
| `serverMode` | `cloud` | 保留 5 共享核 + Cloud 三壳；将 `bootstrap` 的启动类/YAML 迁入 `src/test` 并删除 `bootstrap/src/main` 转为纯测试模块 `*-core-tests`，同时删除 `scripts/server.sh` 与单体 `compose.yaml` |
| `serverMode` | `both` | 保留单体壳 + Cloud 三壳同源双装配全部资产 |
| `serverMode` | `none` | 工作区删除整个后端目录与根 `deploy/compose/` |
| `adminWebVariant` | `admin-web` | 仅保留自研管理端；删除 `ateng-solid-admin-web-vben/` |
| `adminWebVariant` | `admin-web-vben` | 仅保留 VBen 端（单选 `full` 默认收敛目录/仓库名为 `<slug>-admin-web`）；删除 `ateng-solid-admin-web/` 与 `.agents/skills/solid-admin-ux/` |
| `adminWebVariant` | `both` | 双管理端并存（VBen 存储命名空间追加 `-vben` 隔离防碰撞） |
| `adminWebVariant` | `none` | 工作区删除全部 PC 管理端与 `solid-admin-ux` Skill；若同时未保留 `portal-web` 则移除根 `deploy/compose/`，若保留 `server + portal-web` 则保留根 `deploy/compose/` 并自动移除 `portal-web` 的 `profiles: ["portal"]` 与 Profile 守卫 |
| `mpVariant` | `mp` | 保留并脱壳 `ateng-solid-mp`（重命名为 `<mpRepoName>`），支持 `member` 单裁商城；显式传入且含后端时强校选中 `member` |
| `mpVariant` | `none` | 物理删除 `ateng-solid-mp/`，并在生成的 `scripts/<slug>.sh` 中裁净 `mp` 目标与 `28002` 编排 |
| `appVariant` | `app` | 保留并脱壳 `ateng-solid-app`（重命名为 `<appRepoName>`），支持 `member` 单裁商城；显式传入且含后端时强校选中 `member` |
| `appVariant` | `none` | 物理删除 `ateng-solid-app/`，并在生成的 `scripts/<slug>.sh` 中裁净 `app` 目标 |
| `desktopVariant` | `desktop` | 保留并脱壳 `ateng-solid-desktop`（重命名为 `<desktopRepoName>`），独立于 `member`/`mall`，支持 `--extensions none` 纯内核与 7 项扩展双向围栏裁剪 |
| `desktopVariant` | `none` | 物理删除 `ateng-solid-desktop/`，并在生成的 `scripts/<slug>.sh` 中裁净 `desktop` 目标与 `28003` 编排 |
| `portalWebVariant` | `portal` | 保留并脱壳 `ateng-solid-portal-web`（重命名为 `<portalWebRepoName>`），显式传入且含后端时强校选中 `portal` 扩展；与任意管理端共存时根 Compose 绑定 `profiles: ["portal"]` 与守卫，纯后端+门户独留时自动去 Profile 实现 `./deploy.sh start` 一步拉起 |
| `portalWebVariant` | `none` | 物理删除 `ateng-solid-portal-web/`，并在生成的 `scripts/<slug>.sh` 与根 `deploy/compose/*`（含 `brand` 单裁门户）中净除 `portal-web`、`28004` 与 Profile 守卫；`--keep-e2e` 保留后端 `portal` 扩展时仅保留 `ext-portal.spec.ts` 并精准剔除 `portal-{core,collab}.spec.ts` |
| `topology` | `monorepo` | `full` 模式清理保留子仓（含 `mp`/`app`/`desktop`/`portal-web`）各自 `.git`、`.github`、`.githooks` 及重复 `docs/agents/*`，生成单仓聚合 `ci.yml`（含小程序五步门禁、`app-ci`、`desktop-ci` 与 `ubuntu-latest` `portal-web-ci`）与 `workspace.sh`（`.gitignore` 自动追加 `.react-router/` 与 `build/`）并重新初始化根仓历史 |
| `options.keepE2e` | `false`（默认） / `true` | `full` 模式下默认删除 `e2e/` 与 CI `verify-e2e-static` 作业；传 `--keep-e2e` 时保留并替换包名/库名/前缀，同步删除未选扩展 `e2e.extraPaths`（非 Cloud 模式同步剔除 `@cloud` 测试文件） |

### 4.1 隐式旧清单兼容收敛与 `adapters/mp.mjs` 适配矩阵

- **显式拦截 vs 隐式兼容收敛**：
  - 显式传 `--mp mp`（或 JSON 显式 `mpVariant: 'mp'`）且 `serverMode !== 'none'` 时，未选 `member` 直接前置报错拦截；
  - 未显式传 `mpVariant`（含 `1.0 ~ 1.2` 旧清单）时：若无 `ateng-solid-mp/` 视作 `'none'`；若有仓且（`serverMode === 'none'` 或包含 `member`）则保留 `'mp'` 防误删；若有仓、含后端且显式排除 `member`（如 `--extensions none`）则自动收敛 `'none'`（物理移除 `ateng-solid-mp/`）并输出警告 `MP_AUTO_PRUNED_WITHOUT_MEMBER`。
- **`adapters/mp.mjs` 小程序适配矩阵**：
  - **品牌与无图降级**：重写 `src/config/brand.ts`（`storagePrefix: '${id.storagePrefix}-mp'`、`markMode: customLogo ? 'custom' : 'monogram'`、色阶派生）、`src/styles/main.scss`（保留 `--solid-mp-*` 变量名）、`pages.config.ts`、`uno.config.ts`、`manifest.config.ts`、`scripts/ensure-base-files.mjs`、`package.json`、`.env.{example,development,production}`；未传 `--logo` 时重绘 `public/favicon.svg` 与 `src/static/favicon.svg`；
  - **单裁 `mall` 清理项**：剥离 **7 处段级 `EXT:MALL` 围栏**（`vite.config.ts`、`pages.config.ts`、`scripts/ensure-base-files.mjs`、`src/tabbar/config.ts`、`src/App.vue`、`src/pages/home/index.vue`、`src/pages/mine/index.vue`，后两者含 HTML 围栏），删除 3 个目录（`src/pages/category`、`src/pages/cart`、`src/pages-mall`）、7 个文件（`src/api/mall.ts`、`src/stores/cart.ts`、`src/utils/sku.ts` 与 4 份商城单测）以及 3 份自动生成缓存（`src/pages.json`、`src/manifest.json`、`src/types/uni-pages.d.ts`）；
  - **零凭据与上游保护**：`--mp-appid` 仅写入 `.gitignore` 忽略的 `ateng-solid-mp/.env.local`（`VITE_WX_APPID=<mpAppId>`）；保护 `LICENSE` 与 `NOTICE`（上游 `skiyee/unibest` 与 `@wot-ui/ui` MIT 归属）；`guards.mjs` 校验 `MP_ANCHORS`（`@wot-ui/ui`、`@dcloudio/uni-app`）并扫描 `solid-mp` 命名空间残留（精准豁免 `--solid-mp-`）；开启 `--verify` 且保留 `mp` 时自动串跑 `pnpm typecheck && pnpm lint && pnpm test && pnpm build`（含 `check:size`）。

### 4.2 `adapters/app.mjs` 跨平台原生 App 适配矩阵

- **单裁 `mall` 与 `pubspec.lock` 清理**：未选 `mall` 时删除 `lib/features/mall`、`test/features/mall`、`test/live/live_mall_smoke_test.dart`，剥离 **4 处 Dart 围栏**（`mall_wiring.dart`、`app_routes.dart`、`app_router.dart`、`legal_docs_provider.dart`）与 **1 处 YAML 围栏**（`pubspec.yaml` 移除 `tobias`/`share_plus`）；`full` 模式下清理过期 `pubspec.lock`。
- **三域标识与双原生工程改写**：改写 `pubspec.yaml`、`lib/` 与 `test/` 全部 `package:ateng_solid_app/` 导入与 5 处 l10n 标题；改写 Android `build.gradle.kts`、`MainActivity.kt`（复用 `moveJavaPackageTree` 物理迁包并清理空目录）、`AndroidManifest.xml`；改写 iOS `project.pbxproj` 全量 **6 处** `PRODUCT_BUNDLE_IDENTIFIER`（3 `Runner` + 3 `RunnerTests`）与 `Info.plist` 4 字段，`Runner.entitlements` 保持 `applinks:example.com` 安全占位。
- **品牌单源、单源 Logo 与自适应 `--verify`**：更新 `BrandConfig`（含 `Color(0xFF...)` 主色；传 `--logo` 拷贝至 `assets/brand/logo.<ext>` 切 `custom`，未传切 `monogram`；零生成器依赖）；保护 `LICENSE`（不伪造不存在的 `NOTICE`）与本地忽略配置（`config/dart_defines.local.json`、`android/key.properties`、`android/local.properties`、`*.iml`）；开启 `--verify` 且保留 `app` 时检测 `flutter`——可用时执行四步离线门禁，缺失时在工作区告警放行（`VERIFY_APP_SKIPPED_NO_FLUTTER`）、在 `single-app` 下硬失败。

### 4.3 `adapters/desktop.mjs` 跨平台桌面工作台适配矩阵

- **7 项零耦合桌面扩展双向围栏裁剪**：面向 `desktop`、`workspace`、`notice`、`workflow`、`file`、`document`、`task-center` 7 项扩展，按选型物理删除 `src/modules/ext-*`、`test/modules/ext-*.test.tsx`、`src-tauri/src/modules/ext_*.rs`、`src-tauri/capabilities/ext-*.json`，剥离 **5 处围栏载体**（`src/core/extension-wiring.ts`、`src/bridge/index.ts`、`src-tauri/Cargo.toml`、`src-tauri/src/modules/mod.rs`、`src-tauri/src/lib.rs`）并移除独占 npm 依赖（`workspace` 6 项、`document` `pdfjs-dist`）；当任一桌面扩展被裁剪时同步删除 `test/modules/all-extensions-integration.test.tsx`，并规范化 Rust 尾行以保证 `cargo fmt --check` 通过。
- **四域标识、品牌单源与双锁文件策略**：改写 `package.json`、`src/config/brand.ts`、`index.html`、`src/styles/tokens.css`（保持 `--solid-desktop-*`）、`src-tauri/Cargo.toml`、`src-tauri/src/{main,lib}.rs`、`src-tauri/tauri.conf.json`、`src-tauri/capabilities/default.json` 与 `scripts/check-ext-prune.mjs`；传 `--logo` 拷贝至 `public/brand-logo.<ext>` 并切 `custom`（提示按需运行 `pnpm tauri icon` 刷新多分辨率原生图标），未传切 `monogram`；双锁文件策略：`full` 模式必删过期 `src-tauri/Cargo.lock`，仅在桌面 npm 依赖有增删时才删 `pnpm-lock.yaml`，`brand` 模式双锁全保留。
- **刻意稳定边界与双阶段 `--verify`**：保留 16 个进程内事件 `solid://*`（`tauri.emit` / `listen`）与 `--solid-desktop-*` CSS 变量名；保护 `LICENSE`、本地忽略文件（`src-tauri/tauri.local.conf.json`、`.env.local`）及签名密钥；`--verify` 拆分为 `desktopPassed`（前端 5 步始终执行）与 `desktopRustPassed`（检测 `cargo` 可用且 Windows 存在 MSVC `link.exe` 时执行 3 步 Rust 门禁；缺失 `cargo` 在工作区记 `VERIFY_DESKTOP_RUST_SKIPPED_NO_CARGO` 告警放行，在 `single-desktop` 下硬失败）。

### 4.4 `adapters/portal-web.mjs` 企业官网与多租户 CMS 门户适配矩阵

- **静态兜底品牌、双态主色围栏与 Logo/Favicon 槽位（`full` & `brand` 共用）**：改写 `app/config/brand.ts`（`shortName`、`siteTitle`、`metaDescription`、`footerText`、`storagePrefix`、`markMode`、`customLogoSrc`、`faviconSrc`、`primaryColorLight`/`primaryColorDark`）、经 `BRAND_PRIMARY_TOKENS_START/END` 围栏更新 `app/styles/tokens.css` 8 项主色基线（**刻意保留 `--solid-portal-*` 变量前缀**）；传 `--logo` 拷贝 `public/brand-logo.<ext>`，传 `--favicon` 拷贝 `public/favicon.<ext>`（非 `.svg` 时清理旧 `public/favicon.svg`），未传重绘零 `<rect>` 暗黑适配 `public/favicon.svg`；同步 `.env.{example,development,production}`（`full` 未传 `--portal-origin` 时显式置空 `PORTAL_PUBLIC_ORIGIN=` 守住零反射 SEO），严格只读保护 `.env.local` / `.env.development.local` / `.env.production.local`。
- **工程坐标、完整保留 `pnpm-lock.yaml` 与下游文档切换（`full` 模式）**：因门户端无后端扩展依赖增删，**完整保留 `pnpm-lock.yaml`** 保障下游离线四合一即刻通过；改写 `package.json`、`deploy/docker/Dockerfile`（保留参数化 `${BASE_IMAGE_REGISTRY}/library/node:${NODE_IMAGE_TAG}`）、子仓 Compose、双 GitHub 工作流（Monorepo 跳过）、`eslint.config.mjs`、`.cliff.toml`、`scripts/` 与源码元信息；保留并改写 `docs/deployment.md`，清理或归档 `docs/{adr,specs}`，并生成下游 `AGENTS.md`（`renderPortalWebAgentsMd`）、`README.md` 与 `llms.txt`。
- **`--verify` 门户四合一**：开启 `--verify` 且保留门户端时，自动串跑 `pnpm typecheck && pnpm lint && pnpm test && pnpm build` 并写入 `verifyReport.portalWebPassed`。

---

## 5. 可插拔扩展（`ext-xxx`）选择、双模裁剪与接入指南

### 5.1 官方内置扩展全量清单（`OFFICIAL_EXTENSIONS`，共 23 项）

调用 `--extensions` 或配置 `extensions` 字段时，传入的是**去掉 `ext-` 前缀的短 ID**（支持 `'all'`、`'none'`、逗号分隔如 `member,mall` 或 JSON 字符串数组 `["member", "mall"]`）。

| 扩展 ID | 名称 | 前置依赖 | 后端模块 | 围栏标记 ID（XML / YAML / Java / MP / Desktop） | Cloud 网关路由 ID | 端裁剪目录（自研 / VBen / MP / App / Desktop） | VBen `cspellWords` / `e2e` 清理数 |
| :--- | :--- | :---: | :--- | :--- | :--- | :--- | :--- |
| `file` | 文件与附件管理中心 | — | `ateng-solid-ext-file` | `FILE_DEP` / `FILE_CFG` / Desktop `FILE` | `solid-ext-file` | `ext-file` / `ext-file` / — / — / `ext-file` + `ext_file.rs` + `ext-file.json` | `extfile` / `7` |
| `notice` | 通知公告与站内信中心 | — | `ateng-solid-ext-notice` | `NOTICE_DEP` / `NOTICE_CFG` / Desktop `NOTICE` | `solid-ext-notice`、`solid-ext-notice-stream` | `ext-notice` / `ext-notice` / — / — / `ext-notice` + `ext_notice.rs` + `ext-notice.json` | — / `7` |
| `openapi` | 开发期接口文档开关（`skipProdFiles: true`） | — | `ateng-solid-ext-openapi` | `OPENAPI_DEP` / `OPENAPI_CFG` / `OPENAPI_PROXY` | — | `ext-openapi` / `ext-openapi` / — / — / — | — / `0` |
| `auth-otp` | 双通道验证码登录 | — | `ateng-solid-ext-auth-otp` | `AUTH_OTP_DEP` / `AUTH_OTP_CFG` | `solid-ext-auth-otp` | `ext-auth-otp` / `ext-auth-otp` / — / — / — | — / `0` |
| `job-local` | 轻量定时任务管理 | — | `ateng-solid-ext-job-local` | `JOB_LOCAL_DEP` / `JOB_LOCAL_CFG` | `solid-ext-job-local` | `ext-job-local` / `ext-job-local` / — / — / — | — / `0` |
| `auth-social` | 第三方社交登录与账号绑定 | — | `ateng-solid-ext-auth-social-{api,auth,storage}` | `AUTH_SOCIAL_DEP` / `AUTH_SOCIAL_CFG` | `solid-ext-auth-social-bindings`、`solid-ext-auth-social` | `ext-auth-social` / `ext-auth-social` / — / — / — | `dingtalk`/`feishu`/`gitee`/`oidc`/`wecom` / `6` |
| `auth-mfa` | TOTP 多因素认证与恢复码 | — | `ateng-solid-ext-auth-mfa-{api,auth,storage}` | `AUTH_MFA_DEP` / `AUTH_MFA_CFG` | `solid-ext-auth-mfa-manage`、`solid-ext-auth-mfa-setup` | `ext-auth-mfa` / `ext-auth-mfa` / — / — / — | `otpauth`/`totp` / `6` |
| `open-platform` | 对外开放平台与出站 Webhook | — | `ateng-solid-ext-open-platform` | `OPEN_PLATFORM_DEP` / `OPEN_PLATFORM_CFG` / Java | `solid-ext-open-platform-admin`、`solid-ext-open-platform-ingress` | `ext-open-platform` / `ext-open-platform` / — / — / — | `hmac`/`ssrf`/`whsec` / `6` |
| `screen` | 实时数据大屏 | — | `ateng-solid-ext-screen` | `SCREEN_DEP` / `SCREEN_CFG` / Java | `solid-ext-screen-ws`、`solid-ext-screen-public`、`solid-ext-screen` | `ext-screen` / `ext-screen` / — / — / — | `droppable`/`gridstack`/`passcode`/`rtkt`/`scalebox` / `6` |
| `message` | 多通道消息模板与触达中心 | — | `ateng-solid-ext-message` | `MESSAGE_DEP` / `MESSAGE_CFG` / Java | `solid-ext-message` | `ext-message` / `ext-message` / — / — / — | `extmsg` 等 17 词 / `6` |
| `task-center` | 异步任务与大文件导入导出中心 | — | `ateng-solid-ext-task-center` | `TASK_CENTER_DEP` / `TASK_CENTER_CFG` / Java / Desktop `TASK_CENTER` | `solid-ext-task-center` | `ext-task-center` / `ext-task-center` / — / — / `ext-task-center` | `taskcenter` / `5` |
| `audit-diff` | 字段级数据变更 Diff 审计 | — | `ateng-solid-ext-audit-diff` | `AUDIT_DIFF_DEP` / `AUDIT_DIFF_CFG` / Java | `solid-ext-audit-diff` | `ext-audit-diff` / `ext-audit-diff` / — / — / — | `auditdiff` / `5` |
| `sso-server` | 企业统一身份源（OAuth 2.0 / OIDC IdP） | — | `ateng-solid-ext-sso-server-{api,auth,storage}` | `SSO_SERVER_DEP` / `SSO_SERVER_CFG` / Java | `solid-ext-sso-server-{wellknown,protocol,auth-admin,manage}` | `ext-sso-server` / `ext-sso-server` / — / — / — | `jwks`/`pkce`/`reauth` 等 10 词 / `5` |
| `workflow` | 轻量审批工作流引擎 | — | `ateng-solid-ext-workflow-{api,workflow}` | `WORKFLOW_DEP` / `WORKFLOW_CFG` / Desktop `WORKFLOW` | `solid-ext-workflow` | `ext-workflow` / `ext-workflow` / — / — / `ext-workflow` | `jscode`/`spel` / `6` |
| `pay` | 多租户统一商业支付中心 | — | `ateng-solid-ext-pay` | `PAY_DEP` / `PAY_CFG` / Java | `solid-ext-pay-notify`、`solid-ext-pay-admin` | `ext-pay` / `ext-pay` / — / — / — | `alipay`/`extpay`/`jsapi`/`mchid`/`notifytoken`/`wechatpay` / `5` |
| `document` | 文档模板套打与 PDF 安全治理中心 | — | `ateng-solid-ext-document` | `DOCUMENT_DEP` / `DOCUMENT_CFG` / Java / Desktop `DOCUMENT` | `solid-ext-document` | `ext-document` / `ext-document` / — / — / `ext-document` + `ext_document.rs` + `ext-document.json` + `pdfjs-dist` | `acroform`/`extdoc`/`gotenberg` / `7` |
| `i18n` | 企业动态多语言国际化治理 | — | `ateng-solid-ext-i18n-{runtime,i18n}` | `I18N_DEP` / `I18N_CFG` / Java | `solid-ext-i18n-public`、`solid-ext-i18n` | `ext-i18n` / `ext-i18n` / — / — / — | — / `5` |
| `ai` | AI 知识库与企业助手 | — | `ateng-solid-ext-ai` | `AI_DEP` / `AI_CFG` / Java | `solid-ext-ai-stream`、`solid-ext-ai` | `ext-ai` / `ext-ai` / — / — / — | `dashscope`/`extai`/`linkify`/`milvus`/`ollama`/`rerank`/`vllm`（`dompurify` 归共享资产） / `6` |
| `member` | C 端会员底座与多端认证 | — | `ateng-solid-ext-member-{api,auth,storage}` | `MEMBER_DEP` / `MEMBER_CFG` / Java（3 处） | `solid-ext-member-{app-auth,app,admin}` | `ext-member` / `ext-member` / — / — / — | — / `10` |
| `mall` | 精简示范精品商城 | `member` | `ateng-solid-ext-mall` | `MALL_DEP` / `MALL_CFG` / Java / `MALL`（MP 7 JS + 2 HTML；App 4 Dart + 1 YAML） | `solid-ext-mall-{public,app,admin}` | `ext-mall` / `ext-mall` / `category`、`cart`、`pages-mall` + 10 项 / `lib/features/mall` + 2 项 / — | `skus` / `6` |
| `desktop` | 跨平台桌面端发版与终端治理 | — | `ateng-solid-ext-desktop` | `DESKTOP_DEP` / `DESKTOP_CFG` / Java（2 处） / Desktop `DESKTOP` | `solid-ext-desktop-public`、`solid-ext-desktop` | `ext-desktop` / `ext-desktop` / — / — / `ext-desktop` + `ext_desktop.rs` + `ext-desktop.json` | `tauri` / `7` |
| `workspace` | 个人效率工作空间与全局检索 | — | `ateng-solid-ext-workspace` | `WORKSPACE_DEP` / `WORKSPACE_CFG` / Java（1 处） / Desktop `WORKSPACE` | `solid-ext-workspace` | — / — / — / — / `ext-workspace` + `ext_workspace.rs` + `ext-workspace.json` + 6 项 npm 依赖 | — / `6` |
| `portal` | 企业官网与多租户 CMS 内容门户 | — | `ateng-solid-ext-portal` | `PORTAL_DEP` / `PORTAL_CFG`（12 YAML + 2 Java + 自研 `extensionArchitecture.spec.ts`） / `PORTAL_COMPOSE` | `solid-ext-portal-{public-write,public-read,admin}` | `ext-portal`（含 `@atengk/editor-vue`） / `ext-portal` / — / — / — | 共享 `dompurify` / `7` |

> **说明**：前端目录简写 `ext-xxx` 在自研端对应 `src/modules/ext-xxx`，在 VBen 端对应 `apps/web-solid/src/modules/ext-xxx`，在桌面端对应 `src/modules/ext-xxx`（配套 `src-tauri/src/modules/ext_*.rs` 与 `src-tauri/capabilities/ext-*.json`）。

### 5.2 共享底座引用计数清单（`SHARED_FOUNDATION_ASSETS`，共 5 项）

仅当 `owners` 中全部扩展均未选中（引用计数归零）时，引擎才清除对应共享依赖、配置围栏、VBen `pnpm-workspace.yaml` catalog 与 `cspell.json` 词条，并从底座完整性快照中豁免；单裁任一方扩展时，共享资产 100% 保留：

| 共享资产 ID | 持有者（`owners`） | 托管共享依赖 / 包 / 词条 | 围栏标记 ID / 清理目标 |
| :--- | :--- | :--- | :--- |
| `realtime` | `notice`、`screen` | `ateng-boot-realtime` | `REALTIME_SHARED_DEP` / `REALTIME_SHARED_CFG` |
| `sms-mail` | `auth-otp`、`message`、`member` | `ateng-boot-sms`、`ateng-boot-mail` | `SMS_MAIL_SHARED_DEP` / `SMS_MAIL_SHARED_CFG` |
| `barcode-qrcode` | `auth-mfa`、`pay` | 自研端 `@atengk/barcode-vue` | 按引用计数移除 `package.json` 依赖 |
| `document` | `ai`、`document` | `ateng-boot-document` | `DOCUMENT_SHARED_DEP` / `DOCUMENT_SHARED_CFG` |
| `vben-markdown-sanitize` | `ai`、`portal` | VBen 端 `markdown-it`、`dompurify` 与 `cspell.json` 词条 `dompurify` | 引用归零时移除 `package.json`、`apps/web-solid/package.json`、`pnpm-workspace.yaml` 顶层 catalog 与 `cspell.json` |

### 5.3 选择规则与双模式行为差异

1. **默认值差异**：
   - 未传 `extensions` 时，CLI/清单兼容默认为 `'all'`（全保留）；
   - `--init-config` 生成的示例模板及 `-i` 交互式向导默认推荐 `'none'`（仅保留纯粹极简内核）。
2. **`--mode full`（无残留物理裁剪）**：
   - **未选扩展**：物理删除后端 Maven 模块目录、宿主集成测试、POM `<module>` 与 `<dependency>`、YAML/Java/Compose/Vite 围栏块、Nacos `gateway-routes.json` 路由、`exclude-paths` / `anonymous-only-paths` 白名单、`.env.example` 变量、前端 `src/modules/ext-*` 与单测、VBen `cspell.json` 专有词条；
   - **已选扩展**：按 `<modulePrefix>-ext-*`、`<javaPackage>`、`<classPrefix>Ext*`、`<projectSlug>-ext-*` 路由与 `<envPrefix>_EXT_*` 完整白标重命名。
3. **`--mode brand`（保留源码 + 开关调优）**：
   - 保留全部扩展前后端源码与模块结构；仅在显式指定 `extensions` 时，改写非生产配置文件（`application.yml` / `application-dev.yml` / `application-test.yml` / `*-local.example.yml`）及根/服务端 `.env.example` 的运行期默认开关值；声明了 `skipProdFiles: true` 的扩展（如 `openapi`）在 `application-prod.yml` 与 Nacos 生产模板中自动跳过改写，防止误开开发文档开关。
4. **强依赖与纯前端告警**：
   - 若扩展声明了 `requiresExtensions`，未同时选中前置扩展将直接校验报错拦截；
   - 在 `serverMode=none` 纯前端脱壳时若选中了 `requiresServer: true` 的扩展，引擎会保留前端侧资产并输出 `EXTENSION_REQUIRES_SERVER` 告警。

### 5.4 新增自定义 `ext-xxx` 扩展声明与围栏指南

引擎完全由 [`extensions-manifest.mjs`](./extensions-manifest.mjs) 清单驱动，不会扫描未登记目录。新增扩展须完成以下两步：

1. **在宿主文件中用标准围栏包裹扩展片段**：
   - XML / `pom.xml`：`<!-- === EXT:<MARKER>:START === --> ... <!-- === EXT:<MARKER>:END === -->`
   - YAML / `.env` / Compose：`# === EXT:<MARKER>:START === ... # === EXT:<MARKER>:END ===`
   - JS / TS / Java 注释围栏（如 `vite.config.ts`、网关契约测试）：`// === EXT:<MARKER>:START === ... // === EXT:<MARKER>:END ===`
2. **在 `OFFICIAL_EXTENSIONS` 中登记 `ExtensionSpec`**：补全 `id`、`server`、`adminWeb`、`adminWebVben`、`mp`、`app`、`desktop`（`moduleDirs`/`extraPaths`/`packageDependencies`/`tsMarkerBlocks`/`rustMarkerBlocks`/`tomlMarkerBlocks`）、`compose`、`e2e` 与 `anchorsExclusion*`，随后在根仓执行：
   ```bash
   bash scripts/workspace.sh sync-tools
   node --test scripts/customize/tests/*.test.mjs
   ```

---

## 6. 安全门禁、保护哨兵、退出码与调试

### 6.1 上游底座只读哨兵与双红线自检

- **只读保护哨兵（`buildProtectionPatterns`）**：替换前自动隔离以下标识并在替换后原样回填，确保绝不误伤上游底座与构建基础设施：
  - Maven `io.github.atengk:ateng-{boot,cloud}-*` 依赖与 `<ateng-{boot,cloud}.version>`；
  - `io.github.atengk.{boot,cloud}.*`、`ateng.{boot,cloud}.*` 包名与配置命名空间；
  - `@atengk/*`、`.yalc/@atengk`、`vendor-ateng-ui`、`ATENG_PRO_LAYOUT_KEY`、`atengUiScopedHash`、`Ateng*` 组件、`@vben*` / `@vben-core/*`、`@wot-ui/ui`、`@dcloudio/uni-app` 与小程序 `NOTICE`；
  - 基础容器镜像（`ghcr.io` / `registry.cn-chengdu.aliyuncs.com` 下的 `atengk/openjdk21-jre` 与 `nginx-unprivileged`）、底座仓库 URL 与默认存量 `@author Ateng`（除非传 `--replace-author`）；
  - 核心物理表前缀 `sys_*`、CSS 变量 `--solid-*` / `--solid-mp-*` / `--solid-desktop-*` / `--solid-portal-*` / 类 `.solid-*` / `.solid-portal-*`、桌面进程内事件 `solid://*`、以及本地未跟踪文件 `application-local.yml` / `application-cloud-local.yml` / `.env.local` / `.env.development.local` / `.env.production.local` / `dart_defines.local.json` / `key.properties` / `local.properties` / `*.iml` / `src-tauri/tauri.local.conf.json`（`serverMode=cloud` 裁剪 `bootstrap/src/main` 时会提示告警）。
- **事后双红线自检与全端守卫**：非 `--dry-run` 落盘后强制执行 `verifyFoundationIntegrity`（改造前后拟保留端与保留模块的底座锚点频次不得减少，含 `MP_ANCHORS`、`APP_ANCHORS`、`DESKTOP_ANCHORS` 与 `PORTAL_WEB_ANCHORS = ['react', 'react-dom', 'react-router', '@react-router/node', '@react-router/express', '@base-ui/react']`）与 `scanResiduals`（白名单外不得残留 `ateng-solid`、`ateng-solid-portal-web`、`SOLID_*`、`Solid*`、`solid-mp`、`ateng_solid_app`、`solid[-_]app`、`atengsolid`、`ateng_solid_desktop`、`solid_desktop`、`solid-desktop`、`solid[-_]portal`、`io.github.atengk.solid` 等，精准豁免 `--solid-mp-`、`--solid-desktop-`、`--solid-portal-`、`.solid-portal-`、`solid://` 进程内事件、锁文件、生成文件与 `NOTICE`/`LICENSE`）；前置门禁同时拦截 `portal-web/package.json` 未锁版本地依赖、`appDir/pubspec.yaml` `path: ../` 及 `desktopDir/src-tauri/Cargo.toml` `path = "../"`。

### 6.2 进程退出码与 `--json` 报告字段

| 退出码 | 含义 | 典型排查处理 |
| :--- | :--- | :--- |
| `0` | 执行成功 | 演练通过，或正式脱壳 + 双红线自检（及可选 `--verify`）全部通过 |
| `1` | 参数或输入校验失败 | 检查 `report.errors`（如 `projectSlug`/`javaPackage`/`extensions` 格式或 `--cwd` 上下文非法） |
| `2` | Git 工作区存在未提交改动 | 提交/暂存所有仓库变更，或确认安全后传 `--force` |
| `3` | 拟保留端含未锁版联调底座 | 切回已锁版 `main` 分支，或测试联调确认后附加 `--allow-prerelease` |
| `4` | 双红线自检或 `--verify` 失败 | 检查 `report.guardReport.foundationDiffs`、`residualHits` 与 `verifyReport.errors` |

- **测试验证命令**：
  ```bash
  node --test scripts/customize/tests/*.test.mjs
  bash scripts/workspace.sh check-tools --allow-missing
  ```
