# scripts/customize · 零依赖脚手架白标定制与形态/扩展裁剪引擎

> 一句话定位：面向 `ateng-solid` 根工作区与独立业务子仓的零第三方依赖 Node.js 22+ ESM 白标脱壳引擎，负责输入 Schema v1.2 校验、15+ 工程标识确定性派生、架构形态与 `ext-xxx` 可插拔扩展无残留裁剪、上游底座只读哨兵保护以及双红线自检。

---

## 0. 引擎模块与测试全景速查矩阵

### 0.1 核心引擎模块（12 文件）

| 模块路径 | 分发属性 | 核心职责 | 关键导出 / 覆盖范围 |
| :--- | :--- | :--- | :--- |
| [`index.mjs`](./index.mjs) | 根仓 + 三子仓同步 | CLI 入口、运行上下文探测（4 模式）、参数合并、交互向导、`--dry-run` / `--json` / `--verify` 主调度 | `runCli`、`promptInteractive` |
| [`schema.mjs`](./schema.mjs) | 根仓 + 三子仓同步 | Schema v1.2 契约校验（`slug`/`javaPackage`/口令策略/Hex 主色/图标资产/形态约束）与模板生成 | `SCHEMA_VERSION`、`validateAndNormalizeInput`、`generateExampleConfig` |
| [`derive.mjs`](./derive.mjs) | 根仓 + 三子仓同步 | 由 5 核心参数派生 15+ 工程标识、单选 VBen 仓库名收敛、扩展类后缀与 Light/Dark/Element Plus 色阶计算 | `deriveIdentity`、`computeBrandColorPalette` |
| [`extensions-manifest.mjs`](./extensions-manifest.mjs) | 根仓 + 三子仓同步 | `OFFICIAL_EXTENSIONS` 声明清单（`file`/`notice`/`openapi`/`auth-otp`/`job-local`/`auth-social`/`auth-mfa`/`open-platform`/`screen`）、`SHARED_FOUNDATION_ASSETS` 引用计数共享基础设施清单、POM/YAML/Java/JS/Nginx/`package.json`/`cspell.json`/Env 裁剪与运行期开关调优 | `OFFICIAL_EXTENSIONS`、`SHARED_FOUNDATION_ASSETS`、`resolvePrunedSharedAssets`、`parseExtensionSelection`、`pruneFrontendExtensionAssets`、`removePackageDependencies` |
| [`guards.mjs`](./guards.mjs) | 根仓 + 三子仓同步 | 前置 Git 洁净度门禁、未锁版底座检测（`-SNAPSHOT`/`.yalc`）、改造前后底座锚点快照比对、全仓残留扫描 | `checkGitClean`、`checkPrereleaseFoundation`、`captureFoundationSnapshot`、`verifyFoundationIntegrity`、`scanResiduals` |
| [`fs-ops.mjs`](./fs-ops.mjs) | 根仓 + 三子仓同步 | `OpRecorder` 演练/落盘记录器、Java 包目录迁移、上游底座只读哨兵保护替换、YAML `ateng.solid` 重组、Git 操作与工具自清理 | `OpRecorder`、`safeReplaceWithProtection`、`rewriteSolidConfigYamlBlock`、`cleanupCustomizerTools` |
| [`adapters/server.mjs`](./adapters/server.mjs) | 根仓 + `server` 子仓 | 后端脱壳、`monolith`/`cloud`/`both` 形态裁剪、`ext-*` 模块裁剪、Flyway/YAML/Nacos/Dockerfile/Compose/CI 改造 | `customizeServer` |
| [`adapters/admin-web.mjs`](./adapters/admin-web.mjs) | 根仓 + `admin-web` 子仓 | 自研极简端脱壳、`src/config/brand.ts` / `tokens.css` / `index.html` / Favicon/Logo / `ext-*` 模块与 Vite 代理改造 | `customizeAdminWeb` |
| [`adapters/admin-web-vben.mjs`](./adapters/admin-web-vben.mjs) | 根仓 + `admin-web-vben` 子仓 | VBen 生态端脱壳、`packages/*`/`internal/*`/`scripts/vsh/` 严格只读隔离、`apps/web-solid` ➔ `apps/web-admin`、锁文件 importer 修复 | `customizeAdminWebVben` |
| [`adapters/root.mjs`](./adapters/root.mjs) | 根仓独有 | 根工作区调度：物理删除未选端与 `solid-admin-ux` Skill、收敛 `workspace.sh`/`.gitignore`/Compose/`solid.sh`/`e2e/`、切换下游 AI 文档与 Monorepo 合并 | `customizeRootAndTopology` |
| [`templates/downstream-docs.mjs`](./templates/downstream-docs.mjs) | 根仓 + 三子仓同步 | 生成去除上游干扰的下游二开态 `AGENTS.md`、`README.md`、`CONTEXT-MAP.md`、`llms.txt`、`extension-guide.md`、`issue-tracker.md` 与 Monorepo CI | `renderRootAgentsMd`、`renderExtensionGuideMd`、`renderMonorepoCiYaml` 等 |
| [`templates/runtime-and-deploy.mjs`](./templates/runtime-and-deploy.mjs) | 根仓独有 | 按保留形态动态生成裁剪版根工作区运行时脚本（`scripts/<slug>.sh`）与全栈容器编排（`deploy/compose/*`） | `renderWorkspaceRuntimeSh`、`renderRootComposeYaml`、`renderRootComposeCloudYaml` 等 |

### 0.2 自动化单元测试套件（7 文件 · `node --test`）

| 测试文件 | 验证焦点 |
| :--- | :--- |
| [`tests/schema.test.mjs`](./tests/schema.test.mjs) | Schema v1.2 合法/非法输入、`slug` 保留字、Java 关键字、口令策略、单仓约束与扩展参数报错 |
| [`tests/derive.test.mjs`](./tests/derive.test.mjs) | 15+ 派生标识、VBen 单选收敛名、Light/Dark 与 Element Plus 色阶派生准确性 |
| [`tests/protection-and-yaml.test.mjs`](./tests/protection-and-yaml.test.mjs) | 上游底座哨兵隔离替换（保护 `ateng-boot`/`ateng-cloud`/`@atengk/*`/`Ateng*`/`@author Ateng`）与 YAML `ateng.solid` 嵌套重组 |
| [`tests/guards.test.mjs`](./tests/guards.test.mjs) | 未锁版 `-SNAPSHOT`/`.yalc` 拦截、底座完整性快照校验与残留扫描白名单逻辑 |
| [`tests/e2e-dryrun.test.mjs`](./tests/e2e-dryrun.test.mjs) | `--dry-run --json` 零写盘保证、`--allow-prerelease` 门禁放行与全量执行零残留验证 |
| [`tests/pruning-and-vben.test.mjs`](./tests/pruning-and-vben.test.mjs) | `serverMode` × `adminWebVariant` 组合裁剪、单仓适配、VBen 只读隔离及生成脚本 `bash -n` 静态校验 |
| [`tests/extensions-pruning.test.mjs`](./tests/extensions-pruning.test.mjs) | `OFFICIAL_EXTENSIONS` 与合成扩展的 `full` 无残留物理裁剪、`brand` 非 `prod` 开关调优、`skipProdFiles`、底座快照预排除及交互选择 |

---

## 1. 模块定位、运行上下文与工具分发边界

### 1.1 零依赖设计 & 4 种上下文自动探测

本引擎完全使用 Node.js 22+ 原生内置模块（`node:fs`、`node:path`、`node:child_process`、`node:readline/promises`、`node:test`），零 `npm install` 前置依赖。运行时通过 `detectWorkspaceContext(cwd)`（可用 `--cwd` 指定目录）自动识别 4 类执行上下文：

| 上下文模式 | 识别特征 | 允许的 `topology` | 默认/允许端形态 |
| :--- | :--- | :--- | :--- |
| `workspace` | 存在 `scripts/workspace.sh` 或任一标准子仓目录 | `polyrepo`（默认） / `monorepo`（禁 `single`） | `serverMode` 与 `adminWebVariant` 默认 `both`，禁止同时为 `none` |
| `single-server` | 存在 `pom.xml` 且含 `ateng-solid-bootstrap` / `ateng-solid-cloud` / `ateng-solid-core-tests` | 自动默认 `single` | `serverMode` 可选 `monolith`/`cloud`/`both`；`adminWebVariant` 必须 `none` |
| `single-admin-web` | 存在 `package.json` 且含 `src/config/brand.ts` | 自动默认 `single` | `serverMode` 必须 `none`；`adminWebVariant` 必须 `admin-web` |
| `single-admin-web-vben` | 存在 `package.json` 且含 `apps/web-solid/src/preferences.ts` | 自动默认 `single` | `serverMode` 必须 `none`；`adminWebVariant` 必须 `admin-web-vben` |

### 1.2 根仓单源同步与 AI 引导入口

- **单源分发**：根仓 [`../workspace.sh`](../workspace.sh) 的 `sync-tools` 将公共内核（`CUSTOMIZE_COMMON_FILES`）与各子仓专属适配器单向同步至 `ateng-solid-server`、`ateng-solid-admin-web` 与 `ateng-solid-admin-web-vben`，保障独立下载单仓与全工作区拥有一致的脱壳契约；`check-tools` 在 CI 中校验一致性。修改公共模块后务必在根仓执行 `bash scripts/workspace.sh sync-tools`。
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
    IN["输入合并<br/>JSON 清单 (--config) < CLI 显式参数 < 交互向导 (-i)"] --> VAL["validateAndNormalizeInput (Schema v1.2)"]
    VAL --> DER["deriveIdentity<br/>派生 15+ 标识 · 色阶 · 保留/裁剪扩展清单"]
    DER --> G1["前置门禁 1: Git 洁净度 (--force 可绕过)"]
    G1 --> G2["前置门禁 2: 未锁版底座阻断 (--allow-prerelease 可放行)"]
    G2 --> SNAP1["采集改造前上游底座快照<br/>(预排除待裁剪端与未选扩展锚点)"]
    SNAP1 --> ADAPT["OpRecorder 调度执行 (dryRun 时全内存虚拟态不落盘)<br/>server.mjs / admin-web.mjs / admin-web-vben.mjs / root.mjs"]
    ADAPT --> GUARD["事后双红线自检 (非 dryRun)<br/>verifyFoundationIntegrity + scanResiduals"]
    GUARD --> CLEAN["full 模式自检全绿后自动清理<br/>scripts/customize* & project-customize Skill (--keep-customizer 可保留)"]
    CLEAN --> GIT["Git 动作: 更新/移除 origin 或 --reset-git / monorepo 重建仓库"]
    GIT --> VER["可选 --verify: mvn clean test & pnpm 四合一"]
```

---

## 3. 输入契约（Schema v1.2）、CLI 参数与派生规则

### 3.1 完整 CLI 选项与清单字段映射

> **覆盖优先级**：交互确认（若开启 `-i`）`>` CLI 显式参数 `>` JSON 清单（`--config`）`>` Schema 默认值。所有布尔开关均支持 `--no-<flag>` 显式置 `false`（如 `--no-verify`）。

| CLI 选项 | JSON 路径 | 类型 / 枚举 / 默认值 | 说明 |
| :--- | :--- | :--- | :--- |
| `--mode` | `mode` | `'full'`（默认） / `'brand'` | `full` 全量白标脱壳与物理裁剪；`brand` 仅换标/改库名/调非 `prod` 扩展开关，保留原包名与源码结构 |
| `--topology` | `topology` | `'polyrepo'`（默认） / `'monorepo'` / `'single'` | 目标仓库拓扑；`monorepo` 合并为单 Git 仓并重建仓库历史 |
| `--server-mode` | `serverMode` | `'monolith'` / `'cloud'` / `'both'`（非交互默认） / `'none'` | 后端架构形态裁剪选型 |
| `--admin-web` / `--admin-web-variant` | `adminWebVariant` | `'admin-web'` / `'admin-web-vben'` / `'both'`（非交互默认） / `'none'` | 管理端前端选型；工作区模式下不可与 `serverMode=none` 同时为 `none` |
| `--extensions` | `extensions` | `'all'`（非交互默认） / `'none'` / CSV / `string[]` | 可插拔扩展选择（传短 ID 如 `file,notice`；`--init-config` 与交互向导默认推荐 `'none'`） |
| `--slug` | `projectSlug` | **必填**，3~32 位小写 `kebab-case` | 项目代号（如 `acme-erp`），禁止 `ateng-solid`/`ateng-boot`/`ateng-cloud`/`ateng-ui` 及包含 `ateng-solid` |
| `--package` | `javaPackage` | `full` 且保留后端时**必填**（2~5 段） | Java 根包名（如 `com.acme.erp`），禁用 Java 关键字及 `io.github.atengk.{boot,cloud,solid}` |
| `--brand` | `brandShortName` | **必填**，1~32 字符 | 侧栏与登录面板展示短品牌名（如 `Acme ERP`） |
| `--title` | `appTitle` | **必填**，1~64 字符 | 浏览器标题与系统显示全称（如 `星辰 ERP 管理后台`） |
| `--group-id` | `overrides.groupId` | 默认取 `javaPackage` 前两段 | 覆盖 Maven `<groupId>` |
| `--artifact-prefix` | `overrides.artifactPrefix` | 默认同 `projectSlug` | 覆盖产物名、仓库前缀、`scripts/<prefix>.sh` 与缓存前缀基础 |
| `--module-prefix` | `overrides.modulePrefix` | 默认同 `artifactPrefix` | 覆盖后端各 Maven 子模块目录与 `artifactId` 前缀 |
| `--admin-web-repo-name` | `overrides.adminWebRepoName` | 默认 `<artifactPrefix>-admin-web` | 显式覆写自研前端目录/仓库名 |
| `--admin-web-vben-repo-name` | `overrides.adminWebVbenRepoName` | 单选 VBen 收敛 `<artifactPrefix>-admin-web`，双选 `<artifactPrefix>-admin-web-vben` | 显式覆写 VBen 前端目录/仓库名 |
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

### 3.2 声明式 JSON 清单示例（Schema v1.2）

通过 `bash scripts/customize.sh --init-config customize.json` 生成的标准清单结构如下（凭据占位仅使用合法示例口令，禁止写入生产真实密钥）：

```json
{
  "schemaVersion": "1.2",
  "mode": "full",
  "topology": "polyrepo",
  "serverMode": "monolith",
  "adminWebVariant": "admin-web",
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
| `adminWebVariant` | `none` | 工作区删除全部管理端、`solid-admin-ux` Skill 及根 `deploy/compose/` |
| `topology` | `monorepo` | `full` 模式清理保留子仓各自 `.git`、`.github`、`.githooks` 及重复 `docs/agents/*`，生成单仓聚合 `ci.yml` 与 `workspace.sh` 并重新初始化根仓历史 |
| `options.keepE2e` | `false`（默认） / `true` | `full` 模式下默认删除 `e2e/` 与 CI `verify-e2e-static` 作业；传 `--keep-e2e` 时保留 `e2e/` 并替换其中包名/库名/前缀（非 Cloud 模式同步剔除 `@cloud` 测试文件） |

---

## 5. 可插拔扩展（`ext-xxx`）选择、双模裁剪与接入指南

### 5.1 官方内置扩展清单（`OFFICIAL_EXTENSIONS`）

调用 `--extensions` 或配置 `extensions` 字段时，传入的是**去掉 `ext-` 前缀的短 ID**（支持 `'all'`、`'none'`、逗号分隔如 `file,notice` 或 JSON 字符串数组 `["file", "notice"]`）。

| 扩展 ID | 说明 | 后端模块与宿主依赖 | 前端模块目录（自研 / VBen） | 围栏标记 ID | 网关路由 ID | 运行期开关配置键 / Env 变量 |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `file` | 文件与附件管理中心 | `ateng-solid-ext-file`（挂入 `bootstrap` & `cloud-system`） | `src/modules/ext-file` / `apps/web-solid/src/modules/ext-file`（含 VBen `cspellWords`: `extfile`） | `FILE_DEP`、`FILE_CFG`、`FILE_COMPOSE` | `solid-ext-file` | `ateng.solid.ext.file.enabled` / `SOLID_EXT_FILE_ENABLED`（另含 `SOLID_EXT_FILE_PUBLIC_BASE_URL`） |
| `notice` | 通知公告与站内信中心 | `ateng-solid-ext-notice`（挂入 `bootstrap` & `cloud-system`） | `src/modules/ext-notice` / `apps/web-solid/src/modules/ext-notice` | `NOTICE_DEP`、`NOTICE_CFG`、`NOTICE_COMPOSE` | `solid-ext-notice`、`solid-ext-notice-stream` | `ateng.solid.ext.notice.enabled`、`ateng.solid.ext.notice.realtime-enabled`、`ateng.boot.realtime.enabled` / `SOLID_EXT_NOTICE_ENABLED`、`SOLID_EXT_NOTICE_REALTIME_ENABLED` |
| `openapi` | 开发期接口文档开关（`skipProdFiles: true`） | `ateng-solid-ext-openapi`（挂入 `bootstrap` & `cloud-auth` & `cloud-system`） | `src/modules/ext-openapi` / `apps/web-solid/src/modules/ext-openapi`（含 `vite.config.ts` 代理） | `OPENAPI_DEP`、`OPENAPI_CFG`、`OPENAPI_COMPOSE`、`OPENAPI_PROXY` | — | `ateng.solid.ext.openapi.enabled` / `SOLID_EXT_OPENAPI_ENABLED` |
| `auth-otp` | 双通道验证码登录 | `ateng-solid-ext-auth-otp`（挂入 `bootstrap` & `cloud-auth`） | `src/modules/ext-auth-otp` / `apps/web-solid/src/modules/ext-auth-otp` | `AUTH_OTP_DEP`、`AUTH_OTP_CFG`、`AUTH_OTP_COMPOSE` | `solid-ext-auth-otp` | `ateng.solid.ext.auth-otp.enabled`、`ateng.solid.ext.auth-otp.sms.enabled`、`ateng.solid.ext.auth-otp.email.enabled` / `SOLID_EXT_AUTH_OTP_ENABLED`、`SOLID_EXT_AUTH_OTP_SMS_ENABLED`、`SOLID_EXT_AUTH_OTP_EMAIL_ENABLED` |
| `job-local` | 轻量定时任务管理 | `ateng-solid-ext-job-local`（挂入 `bootstrap` & `cloud-system`） | `src/modules/ext-job-local` / `apps/web-solid/src/modules/ext-job-local` | `JOB_LOCAL_DEP`、`JOB_LOCAL_CFG`、`JOB_LOCAL_COMPOSE` | `solid-ext-job-local` | `ateng.solid.ext.job-local.enabled`、`ateng.boot.job.local.cluster-sync.enabled` / `SOLID_EXT_JOB_LOCAL_ENABLED`、`SOLID_EXT_JOB_LOCAL_CLUSTER_SYNC_ENABLED`（另含安全默认 `SOLID_EXT_JOB_LOCAL_LOG_RETENTION_DAYS=30`、`SOLID_EXT_JOB_LOCAL_DEMO_HANDLER_ENABLED=false`） |
| `auth-social` | 第三方社交登录与账号绑定 | `ateng-solid-ext-auth-social-{api,auth,storage}`（挂入 `bootstrap`、`cloud-auth` & `cloud-system` + 双薄桥接） | `src/modules/ext-auth-social` / `apps/web-solid/src/modules/ext-auth-social`（含 VBen `cspellWords`: `dingtalk`/`feishu`/`gitee`/`oidc`/`wecom`） | `AUTH_SOCIAL_DEP`、`AUTH_SOCIAL_CFG`、`AUTH_SOCIAL_COMPOSE` | `solid-ext-auth-social-bindings`、`solid-ext-auth-social` | `ateng.solid.ext.auth-social.enabled`、`ateng.boot.social.enabled` / `SOLID_EXT_AUTH_SOCIAL_ENABLED`、`SOLID_SOCIAL_BOOT_ENABLED`（另含白名单与 7 平台凭据占位符） |
| `auth-mfa` | TOTP 多因素认证与恢复码 | `ateng-solid-ext-auth-mfa-{api,auth,storage}`（挂入 `bootstrap`、`cloud-auth` & `cloud-system` + 双薄桥接） | `src/modules/ext-auth-mfa`（含可选包依赖 `packageDependencies`: `@atengk/barcode-vue`） / `apps/web-solid/src/modules/ext-auth-mfa`（含 VBen `cspellWords`: `otpauth`/`totp`） | `AUTH_MFA_DEP`、`AUTH_MFA_CFG`、`AUTH_MFA_COMPOSE` | `solid-ext-auth-mfa-manage`、`solid-ext-auth-mfa-setup` | `ateng.solid.ext.auth-mfa.enabled`、`ateng.boot.mfa.enabled` / `SOLID_EXT_AUTH_MFA_ENABLED`（另含 `SOLID_EXT_AUTH_MFA_ENFORCE_POLICY=OPTIONAL`、`SOLID_EXT_AUTH_MFA_ISSUER`） |
| `open-platform` | 对外开放平台与出站 Webhook | `ateng-solid-ext-open-platform`（挂入 `bootstrap` & `cloud-system` + `gateway` 契约围栏） | `src/modules/ext-open-platform` / `apps/web-solid/src/modules/ext-open-platform`（含 VBen `cspellWords`: `hmac`/`ssrf`/`whsec`） | `OPEN_PLATFORM_DEP`、`OPEN_PLATFORM_CFG`、`OPEN_PLATFORM_COMPOSE` | `solid-ext-open-platform-admin`、`solid-ext-open-platform-ingress` | `ateng.solid.ext.open-platform.enabled`、`ateng.boot.webhook.enabled` / `SOLID_EXT_OPEN_PLATFORM_ENABLED`（另含 `SOLID_EXT_OPEN_PLATFORM_LOG_RETENTION_DAYS=30`、`SOLID_EXT_OPEN_PLATFORM_DEFAULT_RL_PER_MIN=600`） |

### 5.2 选择规则与双模式行为差异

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

### 5.3 新增自定义 `ext-xxx` 扩展声明与围栏指南

引擎完全由 [`extensions-manifest.mjs`](./extensions-manifest.mjs) 清单驱动，不会扫描未登记目录。新增扩展须完成以下两步：

1. **在宿主文件中用标准围栏包裹扩展片段**：
   - XML / `pom.xml`：`<!-- === EXT:<MARKER>:START === --> ... <!-- === EXT:<MARKER>:END === -->`
   - YAML / `.env` / Compose：`# === EXT:<MARKER>:START === ... # === EXT:<MARKER>:END ===`
   - JS / TS / Java 注释围栏（如 `vite.config.ts`、网关契约测试）：`// === EXT:<MARKER>:START === ... // === EXT:<MARKER>:END ===`
2. **在 `OFFICIAL_EXTENSIONS` 中登记 `ExtensionSpec`**：补全 `id`、`server`（`mavenModules`、`hostDependencies`、`extraPaths`、`classSuffixes`、`yamlMarkerBlocks`、`javaMarkerBlocks`、`gatewayRouteIds`、`gatewayExcludePaths`、`securityExcludePaths`）、`adminWeb`（含 `packageDependencies`）、`adminWebVben`（含 `cspellWords`/`packageDependencies`）、`compose` 与 `anchorsExclusion*`，随后在根仓执行：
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
  - `@atengk/*`、`.yalc/@atengk`、`vendor-ateng-ui`、`ATENG_PRO_LAYOUT_KEY`、`atengUiScopedHash`、`Ateng*` 组件、`@vben*` / `@vben-core/*`；
  - 基础容器镜像（`ghcr.io` / `registry.cn-chengdu.aliyuncs.com` 下的 `atengk/openjdk21-jre` 与 `nginx-unprivileged`）、底座仓库 URL 与默认存量 `@author Ateng`（除非传 `--replace-author`）；
  - 核心物理表前缀 `sys_*`、CSS 变量 `--solid-*` / 类 `.solid-*`、以及本地未跟踪文件 `application-local.yml` / `application-cloud-local.yml` / `.env.local`（`serverMode=cloud` 裁剪 `bootstrap/src/main` 时会提示告警）。
- **事后双红线自检**：非 `--dry-run` 落盘后强制执行 `verifyFoundationIntegrity`（改造前后拟保留端与保留模块的底座锚点频次不得减少）与 `scanResiduals`（白名单外不得残留原厂标识 `ateng-solid`、`SOLID_*`、`Solid*`、`io.github.atengk.solid` 等）。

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
