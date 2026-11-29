# 脚手架脱壳定制与 AI Agent 二开交接设计规格

> 本文档为 [`ADR-0008`](../adr/0008-scaffold-customization-and-agent-handoff.md) 的工程落地施工蓝图，定义集中式品牌单源重构（Track 1）、零依赖内置脱壳引擎与端适配器（Track 2）、AI Agent 原生交接与双态治理切换及全链路门禁验收矩阵。

---

## 1. 架构全景与领域边界

### 1.1 双轨交付与三层隔离拓扑

```mermaid
flowchart LR
    INPUT["五项核心输入或 JSON 清单 / 交互向导"] --> DERIVE["参数校验与 15+ 标识派生"]
    DERIVE --> PRE["前置防呆: Git 洁净度 + 底座锁版检查"]
    PRE --> T1["Track 1: 实例品牌单一真源同步"]
    PRE --> T2["Track 2: 项目身份骨架脱壳 (Adapters)"]
    PRE --> AI["AI 治理双态切换: 上游维护态 -> 下游二开态"]
    T1 --> GUARD["双红线自检: 底座完整性 + 残留零漏网"]
    T2 --> GUARD
    AI --> GUARD
    GUARD --> VERIFY["可选 --verify: mvn test + 前端四合一"]
    VERIFY --> CLEAN["full 态自清理一次性定制器与引导 Skill"]
```

### 1.2 三层概念正交边界

| 概念层级 | 归属载体 | 定制可改范围 | 代表标识 |
| :--- | :--- | :--- | :--- |
| **上游通用底座（Upstream Foundation）** | `ateng-boot`、`ateng-cloud`、`ateng-ui` | **绝对只读，零篡改** | `io.github.atengk:ateng-boot-bom`、`io.github.atengk.boot.*`、`ateng.boot.*`、`@atengk/*`、`Ateng*` |
| **项目身份（Project Identity）** | 构建配置、包目录、环境变量、仓库脚本 | 仅 `full` 模式全量改写（`brand` 模式仅改库名/Redis/应用名） | `projectSlug`、Maven 坐标、Java 根包、`Solid*` 业务类、`ateng.solid.*`、`SOLID_*`、浏览器存储前缀 |
| **实例品牌（Instance Brand）** | 前端界面入口、登录品牌区、视觉令牌、种子文案 | `full` 与 `brand` 均支持单源改写（仅限开发/构建/部署期静态配置） | `brandShortName`、`appTitle`、标语、页脚、Logo/Favicon、主色、`initPassword` |

### 1.3 双档改造深度与三种拓扑

| 维度 | 取值 | 适用场景与核心差异 |
| :--- | :--- | :--- |
| **改造深度（`mode`）** | `full`（默认） | 全量白标脱壳：改写**实例品牌** + **项目身份**（Maven 坐标、5 模块目录、Java 根包与类前缀、配置与环境变量前缀、种子口令、工作区脚本及 AI 双态文档），验收后自清理定制工具 |
| | `brand` | 轻度换标：改写**实例品牌**、应用名、Redis 前缀、DB 名与种子初始口令；保留 Java 根包、Maven 模块名与 `Solid*` 类名，默认保留定制器便于持续微调 |
| **目标拓扑（`topology`）** | `polyrepo`（默认） | 保持根仓与各子仓独立 Git 仓库；按新 `projectSlug` 重命名子仓目录并重写工作区同步地址 |
| | `monorepo` | 将根仓与子仓扁平合并为单一 Git 仓库（子工程保留 `<slug>-server/` 与 `<slug>-admin-web/`），清理嵌套 `.git`、重复副本并生成聚合 CI |
| | `single` | 仅针对单独检出的服务端或前端单一子仓库就地执行脱壳（复用根仓同步分发的单仓可执行入口） |

---

## 2. 输入契约与核心 5 项自动派生规则

### 2.1 三合一调用入口与 Bash 薄壳

引擎核心以**零第三方依赖 Node.js（>= 22）ESM** 实现，外层保留跨端 Bash 薄壳入口：
- **工作区入口**：`bash scripts/workspace.sh customize [options]`（或 `node scripts/customize/index.mjs [options]`）
- **单仓独立入口**：`bash scripts/customize.sh [options]`（由根仓单向分发至 `ateng-solid-server/scripts/` 与 `ateng-solid-admin-web/scripts/`）
- **无 Node 环境兜底（纯后端宿主场景）**：当检测到本机未安装 Node >= 22 时，Bash 薄壳立即中断并提示零安装容器命令：
  ```bash
  docker run --rm -v "$PWD:/work" -w /work node:22-alpine node scripts/customize/index.mjs --config customize.json
  ```

支持三种等价输入模式：
1. **声明式清单模式（推荐 AI Agent 使用）**：`--config <path/to/customize.json>`，配套 `--init-config [output]` 导出含完整注释与默认值的样例清单；
2. **非交互 CLI 参数模式**：直接传入 `--slug`、`--package`、`--brand`、`--title`、`--topology` 等参数，配合 `--dry-run --json` 预演；
3. **人类交互向导模式**：`--interactive`（使用 `node:readline/promises` 逐项确认；未传此标志时**严禁阻塞等待 stdin**）。

### 2.2 核心 5 参数与完整 JSON Manifest Schema

核心仅需确认 **5 项基础参数**，其余 15+ 工程标识自动派生并支持任意单项显式覆写：

| 参数键名 | 层级 | 必填性 | 校验约束与默认值 | 示例 |
| :--- | :--- | :---: | :--- | :--- |
| `projectSlug` | 项目身份 | 核心必填 | 小写 `kebab-case`：`^[a-z][a-z0-9-]{1,30}[a-z0-9]$`，禁含 `ateng-solid` | `"acme-erp"` |
| `javaPackage` | 项目身份 | 核心（`full`+含后端必填） | 合法 Java 包名（2~5 段小写字母数字，不含 Java 保留字），禁 `io.github.atengk.boot`/`cloud` | `"com.acme.erp"` |
| `brandShortName` | 实例品牌 | 核心必填 | 1~32 字符非空显示短名（用于侧栏组合标与登录面板） | `"Acme ERP"` |
| `appTitle` | 实例品牌 | 核心必填 | 1~64 字符非空应用全称（用于浏览器标题与环境变量） | `"星辰 ERP 管理后台"` |
| `topology` | 工程拓扑 | 核心（默认 `polyrepo`） | 枚举：`polyrepo` / `monorepo` / `single` | `"polyrepo"` |

完整 Manifest JSON Schema 附加可选覆写字段：

```json
{
  "schemaVersion": "1.0",
  "mode": "full",
  "topology": "polyrepo",
  "projectSlug": "acme-erp",
  "javaPackage": "com.acme.erp",
  "brandShortName": "Acme ERP",
  "appTitle": "星辰 ERP 管理后台",
  "overrides": {
    "groupId": "com.acme",
    "artifactPrefix": "acme-erp",
    "modulePrefix": "acme-erp",
    "classPrefix": "AcmeErp",
    "configPrefix": "acme.erp",
    "envPrefix": "ACME_ERP",
    "redisKeyPrefix": "acme_erp:",
    "dbName": "acme_erp",
    "storagePrefix": "acme-erp",
    "gitBaseUrl": "https://github.com/acme-org",
    "authorName": "Acme Team",
    "primaryColor": "#0f766e",
    "slogan": "精密业务底座 · 高效协同治理",
    "subSlogan": "面向企业级业务的统一认证、权限控制与运营管理平台。",
    "footerText": "星辰科技 · 企业运营平台",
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
    "allowPrerelease": false,
    "verify": false,
    "force": false
  }
}
```

### 2.3 15+ 工程标识确定性派生规则

以 `projectSlug = "acme-erp"`、`javaPackage = "com.acme.erp"` 为例（`slugCompact` 为去除首段组织词或全部 `-` 转驼峰/蛇形规则如下）：

| 派生标识 | 派生公式 | `acme-erp` 示例输出 | 说明 |
| :--- | :--- | :--- | :--- |
| `groupId` | 取 `javaPackage` 前 2 段（不足 2 段取全量） | `com.acme` | Maven `<groupId>` |
| `artifactPrefix` | `projectSlug` | `acme-erp` | 服务/前端工程目录与 `artifactId` 前缀 |
| `serverRepoName` | `${artifactPrefix}-server` | `acme-erp-server` | 后端仓库与根 POM `artifactId` |
| `adminWebRepoName` | `${artifactPrefix}-admin-web` | `acme-erp-admin-web` | 前端仓库与 `package.json` `name` |
| `moduleNames` | `${artifactPrefix}-{common,system-api,system,auth,bootstrap}` | `acme-erp-common` 等 5 模块 | 后端 Maven 子模块目录与 `artifactId` |
| `classPrefix` | `projectSlug` 按 `-` 转 `PascalCase` | `AcmeErp` | 替换业务类前缀 `Solid*`（如 `AcmeErpApplication`） |
| `configPrefix` | `projectSlug` 按 `-` 转 `.` 小写 | `acme.erp` | 替换 `@ConfigurationProperties(prefix = "ateng.solid.*")` |
| `envPrefix` | `projectSlug` 按 `-` 转 `_` 全大写 | `ACME_ERP` | 替换全部 `SOLID_*` 环境变量前缀 |
| `redisKeyPrefix` | `${slugSnake}:` | `acme_erp:` | 替换 `ateng.boot.redis.key-prefix` 默认 `solid:` |
| `dbName` | `slugSnake`（`projectSlug` `-` 转 `_`） | `acme_erp` | MySQL 库名与测试 H2 库名 `${dbName}_test` |
| `storagePrefix` | `projectSlug` | `acme-erp` | 替换前端 `localStorage` / `sessionStorage` 键前缀 `solid-` |
| `hikariPoolName` | `${artifactPrefix}-hikari` | `acme-erp-hikari` | 替换 `spring.datasource.hikari.pool-name` |
| `gitOrg` | 从 `gitBaseUrl` 末段提取（未传置空） | `acme-org` | 用于 `.cliff.toml`、`CODEOWNERS`、Issue/PR 模板与 `workspace.sh` |
| `testSecretPrefix` | `${artifactPrefix}-test` | `acme-erp-test` | 替换 `application-test.yml` 固定测试桩密钥前缀 |
| `primaryColor` | 合法 6 位 Hex `#RRGGBB`（默认保留 `#1d4ed8`） | `#0f766e` | 注入 `tokens.css` 与自动生成 `favicon.svg` |

**校验防呆**：
- `javaPackage` 每一段必须匹配 `^[a-z][a-z0-9_]*$` 且不得命中 Java 关键字（`class`、`public`、`static`、`default` 等）；
- `javaPackage` 不得等于或位于 `io.github.atengk.boot` / `io.github.atengk.cloud` 命名空间下；
- `initPassword` 若显式传入，必须满足项目口令复杂度基线（8~20 位，至少包含大小写字母、数字、特殊字符中的 3 类）；未传入时取中性占位 `ChangeMe@2026`（同样满足复杂度，保证测试与引导创建通过）。

---

## 3. Track 1：实例品牌单一真源重构规格

Track 1 先于脱壳引擎对现行仓库做架构收口，使“改一处配置即可全端换标”成为框架内生能力。

### 3.1 前端单一品牌真源（`ateng-solid-admin-web`）

1. **新建集中配置文件 `src/config/brand.ts`**：
   ```ts
   export type BrandMarkMode = 'default' | 'monogram' | 'custom';

   export interface BrandConfig {
     shortName: string;
     appTitle: string;
     metaDescription: string;
     slogan: string;
     subSlogan: string;
     footerBrandText: string;
     version: string;
     markMode: BrandMarkMode;
     customLogoUrl?: string;
     showLoginWatermark: boolean;
     storagePrefix: string;
   }
   ```
   - `brandStorageKey(suffix)` 辅助函数统一派生全部浏览器持久化键，彻底消除各模块硬编码 `solid-*`：
     - `${storagePrefix}-theme-mode`（替换 [app.ts](../../ateng-solid-admin-web/src/stores/app.ts) 中 `'solid-theme-mode'` 与 [index.html](../../ateng-solid-admin-web/index.html) 防闪烁脚本）
     - `${storagePrefix}-sidebar-collapsed`（替换 `'solid-sidebar-collapsed'`）
     - `${storagePrefix}-show-tabs`（替换 `'solid-show-tabs'`）
     - `${storagePrefix}-tenant-enabled`（替换 [auth.ts](../../ateng-solid-admin-web/src/stores/auth.ts) 中 `'solid-tenant-enabled'`）
     - `${storagePrefix}-sidebar-collapsed-groups`（替换 [AdminSidebar.vue](../../ateng-solid-admin-web/src/layouts/AdminSidebar.vue) 中 `'solid-sidebar-collapsed-groups'`）
     - `${storagePrefix}-pwd-reminder-dismissed:`（替换 [auth.ts](../../ateng-solid-admin-web/src/stores/auth.ts) 中 `'solid-pwd-reminder-dismissed:'`）
     - `${storagePrefix}-tenant-id`（替换 [http.ts](../../ateng-solid-admin-web/src/utils/http.ts) 中 `'solid-tenant-id'`）
     - `${storagePrefix}-login-remember`（替换 [useLoginAuth.ts](../../ateng-solid-admin-web/src/views/login/useLoginAuth.ts) 中 `'solid-login-remember'`）
   - 严禁替换 [AdminLayout.vue](../../ateng-solid-admin-web/src/layouts/AdminLayout.vue) 中消费底座 `@atengk/element-plus` 的 `ATENG_PRO_LAYOUT_KEY`。

2. **Vite HTML 构建注入（[vite.config.ts](../../ateng-solid-admin-web/vite.config.ts) + [index.html](../../ateng-solid-admin-web/index.html)）**：
   - 在 `vite.config.ts` 中增加轻量 `transformIndexHtml` 插件，读取品牌配置真源（优先 `VITE_APP_TITLE` 环境变量，回退 `BRAND_CONFIG.appTitle`），在开发与打包阶段将 `<title>`、`<meta name="description">` 及防闪烁内联脚本的 `THEME_MODE_STORAGE_KEY` 动态同步注入 `index.html`，确保零重复维护。

3. **品牌视觉组件与无图降级**：
   - **[BrandLogo.vue](../../ateng-solid-admin-web/src/components/BrandLogo.vue)**：默认 `wordmark` 读取 `BRAND_CONFIG.shortName`；支持三种渲染态：`default`（现行三阶精密基座 SVG）、`monogram`（自动取 `shortName` 首字母渲染几何圆角徽标）、`custom`（渲染 `BRAND_CONFIG.customLogoUrl` 指定图片/SVG，内置 `alt` 与尺寸对齐）。
   - **[LoginBrandPanel.vue](../../ateng-solid-admin-web/src/views/login/components/LoginBrandPanel.vue)**：标语与副标语读取 `BRAND_CONFIG.slogan` 与 `BRAND_CONFIG.subSlogan`；当 `BRAND_CONFIG.showLoginWatermark` 为 `false` 时隐藏原厂“三阶精密基座”大图线稿水印，保留建筑制图细网格背景。
   - **[AdminSidebar.vue](../../ateng-solid-admin-web/src/layouts/AdminSidebar.vue)** 与 **[views/login/index.vue](../../ateng-solid-admin-web/src/views/login/index.vue)**：页脚品牌文案、默认应用标题回退与版本号全部改由 `BRAND_CONFIG` 供给。
   - **[public/favicon.svg](../../ateng-solid-admin-web/public/favicon.svg)**：当用户未传 `--favicon` 时，引擎按目标主色与 `brandShortName` 首字母（大写英文字母或单汉字居中 SVG）重绘生成纯净 `favicon.svg` 覆盖原厂三阶图形。
   - **[tokens.css](../../ateng-solid-admin-web/src/styles/tokens.css)**：保持 `--solid-*` 变量名不动，在文件顶部划分明确的“品牌主色配置区块”；传入 `--primaryColor` 时同步更新 Light 主色（及对应 Hover/Soft/Border/`--el-color-primary-light-*` 派生色阶）与 Dark 适配主色，确保对比度与视觉一致。

### 3.2 前端存量单测去硬编码同步清单

| 测试文件 | 当前硬编码内容 | Track 1 改造要求 |
| :--- | :--- | :--- |
| [AdminLayout.spec.ts](../../ateng-solid-admin-web/tests/components/AdminLayout.spec.ts) | 硬编码断言 `'ateng-solid'` | 改用 `BRAND_CONFIG.shortName` |
| [LoginView.spec.ts](../../ateng-solid-admin-web/tests/components/LoginView.spec.ts) | 硬编码断言 `'ateng-solid'` 与 `'solid-tenant-enabled'` | 改用 `BRAND_CONFIG.shortName` 与导出存储键常量 |
| [ShellControls.spec.ts](../../ateng-solid-admin-web/tests/components/ShellControls.spec.ts) | 硬编码断言默认 `BrandLogo` 文案 `'ateng-solid'` | 改用 `BRAND_CONFIG.shortName` |
| [auth.spec.ts](../../ateng-solid-admin-web/tests/stores/auth.spec.ts) | 硬编码 `'solid-sidebar-collapsed'`、`'solid-theme-mode'`、`'solid-show-tabs'`、`'solid-tenant-enabled'` | 改用 `app.ts` / `auth.ts` 导出的存储键常量 |

### 3.3 后端种子与测试去硬编码（`ateng-solid-server`）

1. **Flyway 种子脚本（[V1.0.1__system_init_seed.sql](../../ateng-solid-server/ateng-solid-system/src/main/resources/db/migration/system/V1.0.1__system_init_seed.sql)）**：
   - 将 `sys_config`（`id = 20001`，`sys.user.initPassword`）的默认值由原厂 `'Ateng@2026'` 在脱壳时替换为用户指定的 `initPassword`（未指定时自动替换为中性占位 `'ChangeMe@2026'`），并在执行摘要中输出安全警告提醒上线前修改；
   - 默认租户名称 `'平台默认租户'`、顶级部门名称 `'平台总部'` 与超管账号 `superadmin` 支持经配置覆写（不传则保持原中性中文）。
2. **后端集成测试与 ArchUnit 解耦**：
   - [ConfigurationBaselineIntegrationTest.java](../../ateng-solid-server/ateng-solid-bootstrap/src/test/java/io/github/atengk/solid/ConfigurationBaselineIntegrationTest.java)、[FlywaySchemaAndSeedIntegrationTest.java](../../ateng-solid-server/ateng-solid-bootstrap/src/test/java/io/github/atengk/solid/FlywaySchemaAndSeedIntegrationTest.java) 以及 `ContactFieldEncryptPersistenceTest`、`SecurityHardeningMockMvcTest`、`SuperAdminBootstrapperIntegrationTest` 等文件中硬编码的 `Ateng@2026`、`Ateng@Test2026`、`ateng-solid-test-*` 均随脱壳引擎同步替换（测试占位口令改为中性可派生桩如 `${classPrefix}@Test2026` 或统一常量），确保脱壳后 `mvn clean test` 零失败。
   - [ArchitectureGuardTest.java](../../ateng-solid-server/ateng-solid-bootstrap/src/test/java/io/github/atengk/solid/ArchitectureGuardTest.java) 中的包扫描路径（`io.github.atengk.solid..`）与 Bootstrap 模块路径判断（`/ateng-solid-bootstrap/`）在 `full` 模式下同步改写为目标包名与 `/${artifactPrefix}-bootstrap/`。

---

## 4. Track 2：全栈脱壳引擎、适配器与精确替换/保护矩阵

### 4.1 引擎目录结构与单向同步分发

定制引擎唯一真源维护于根仓 `scripts/customize/`，按端插件化扩展：

```text
scripts/
├── workspace.sh                  # 新增 customize / sync-tools / check-tools 子命令
├── customize.sh                  # 根仓 Bash 薄壳入口（Node 版本检测 + 容器兜底）
└── customize/
    ├── index.mjs                 # CLI 解析、参数校验、工作流编排与 JSON 报告输出
    ├── schema.mjs                # Manifest Schema 校验与 --init-config 样例生成
    ├── derive.mjs                # 核心 5 参数到 15+ 标识的确定性派生
    ├── guards.mjs                # 前置门禁 + 事后底座完整性比对 & 残留零漏网扫描
    ├── fs-ops.mjs                # 原子文件读写、目录重命名、跨端包迁移、单仓同步自封装
    ├── adapters/
    │   ├── root.mjs              # 根仓脚本、.gitignore、.github、README/AI 双态文档与 Monorepo 合并
    │   ├── server.mjs            # 后端 Maven/Java/YAML/SQL/脚本/单仓 AI 文档脱壳
    │   └── admin-web.mjs         # 前端 package.json/brand.ts/favicon/tokens/env/单仓 AI 文档脱壳
    ├── templates/                # 下游二开态 AI 治理文档与 Monorepo 聚合 CI 模板
    └── tests/                    # node --test 离线单元测试（派生、边界防误伤、适配器、守卫）
```

**单向分发机制**：`scripts/workspace.sh sync-tools`（集成进 `sync-rules` 或独立执行，并由 `check-rules` 与 [ci.yml](../../.github/workflows/ci.yml) 校验防漂移）将单仓可独立运行的 `scripts/customize/` 精简包与 `scripts/customize.sh` 同步至 `ateng-solid-server/scripts/` 与 `ateng-solid-admin-web/scripts/`（仅包含通用内核与自身端适配器）。未来新增 `mp`/`app`/`desktop`/`portal-web` 时，只需在 `adapters/` 下注册对应端适配器并加入同步列表。

### 4.2 精确改造矩阵（分端、分档位）

| 作用域 | 改造目标 | `brand` 模式 | `full` 模式 |
| :--- | :--- | :---: | :---: |
| **Root** | `scripts/solid.sh` 重命名为 `scripts/${artifactPrefix}.sh` 并刷新子仓目录/日志/PID 文件名 | 不改名（仅提示） | 改名并重写 |
| **Root** | `scripts/workspace.sh` 子仓目录名、仓库 URL、`--pull` 与规则校验路径 | 仅替换 URL（如指定） | 全量更新（Monorepo 精简为单仓初始化） |
| **Root** | `.cliff.toml`、`.github/*`（`CODEOWNERS`、`config.yml`、`ci.yml`、`release.yml`） | 仅更新仓库坐标（如指定） | 更新坐标与工作流报告标题；Monorepo 重写聚合 CI |
| **Root** | `README.md` 与原厂过程文档（`docs/specs/`、`docs/prototypes/`、`docs/adr/`） | 保留结构仅刷新品牌与地址 | 清理原厂过程文档（除非 `--keep-upstream-docs`）并生成干净二开 `README.md` |
| **Server** | 根与 5 子模块 `pom.xml` 坐标、URL、模块名及 5 个模块目录名（`ateng-solid-*` -> `${artifactPrefix}-*`） | 仅改 `<description>` | 全量重命名目录、`<groupId>`、`<artifactId>`、`<module>` 及 `<url>` |
| **Server** | Java 源与测试根目录迁移（`io/github/atengk/solid` -> 目标 `javaPackage` 路径） | 不动 | 全量物理迁移目录并更新 `package`/`import` |
| **Server** | 8 个业务类与 2 个单测类重命名：`SolidApplication`、`SolidConstants`、`SolidTenantProperties`、`SolidAuthProperties`、`SolidSystemProperties`、`SolidDataPermissionHandler`、`SolidUserRolePermissionLoader`、`SolidOperateLogStorageProvider`、`SolidOperateLogStorageProviderTest`、`SolidDataPermissionHandlerTest` | 不动 | 按 `${classPrefix}*` 统一重命名类文件名、类名与全仓引用 |
| **Server** | 配置前缀 `@ConfigurationProperties(prefix = "ateng.solid.*")` 与 `@ConfigurationPropertiesScan` | 不动 | 替换为 `${configPrefix}` 与目标 `javaPackage` |
| **Server** | `application*.yml`（`spring.application.name`、Hikari 池名、枚举 `scan-packages`、`logging.level`、Redis 前缀、DB 名、测试密钥） | 改 `spring.application.name`、Redis 前缀、DB 名 | 全量更新（含配置前缀 `ateng.solid.*` -> `${configPrefix}.*` 与 30+ `SOLID_*` 环境变量前缀 -> `${envPrefix}_*`） |
| **Server** | `scripts/server.sh`（默认 JAR 匹配 `${artifactPrefix}-bootstrap-*.jar`、日志/PID/环境变量前缀 `SOLID_*`） | 不动 | 同步为 `${artifactPrefix}` 与 `${envPrefix}_*` |
| **Server** | `V1.0.1__system_init_seed.sql`（默认密码/可选租户与部门/超管账号）与测试桩口令 | 改写初始密码等种子项 | 改写种子项与全部测试桩口令/Test DB 名 |
| **Admin Web** | `package.json` `name` 与 `description`、`.env.*` 中的 `VITE_APP_TITLE` | 改写 `description` 与 `VITE_APP_TITLE` | 改写 `name`、`description` 与 `VITE_APP_TITLE` |
| **Admin Web** | `src/config/brand.ts`（品牌短名、全称、标语、页脚、Logo 模式、存储前缀）、`public/favicon.svg`、`tokens.css` 品牌主色 | 全量更新（`storagePrefix` 可选保持或改） | 全量更新并重写 `storagePrefix` 为 `${storagePrefix}` |
| **Admin Web** | `.cliff.toml`、`.github/*`、单仓 `README.md` | 更新仓库坐标（如指定） | 全量重写坐标与标题 |

### 4.3 强保护白名单与刻意不动边界

以下正则命中内容在任何替换阶段**绝对只读保护**（通过临时令牌隔离或在 AST/精准正则白名单中跳过，且在事后由守卫全量计数比对校验）：
1. **Maven 上游底座保护**：`<groupId>io\.github\.atengk</groupId>\s*<artifactId>ateng-(boot|cloud)-[a-z0-9-]+</artifactId>`、`<ateng-(boot|cloud)\.version>`；
2. **Java 上游包名与注解保护**：`io\.github\.atengk\.(boot|cloud)\b`；
3. **YAML 上游配置前缀保护**：`ateng\.boot\b`、`ateng\.cloud\b`、`ateng:\s*\n\s*(boot|cloud):`；
4. **前端上游依赖与组件保护**：`@atengk/(core|vue|element-plus)`、`vendor-ateng-ui`、`.yalc/@atengk`、`Ateng[A-Z][A-Za-z0-9]*`、`ATENG_PRO_LAYOUT_KEY`、`atengUiScopedHash`；
5. **刻意不动边界**：
   - 数据库物理表前缀 `sys_*`（如 `sys_user`、`sys_role`、`sys_tenant` 等 17 张系统表）保持原名不动；
   - 前端 CSS 自定义属性 `--solid-*` 与组件私有类名 `.solid-*` 保持原名不动（仅变更主色 Hex 值）；
   - 存量源码中的 `@author Ateng` 与 `@since` 默认保留（仅显式传入 `--replace-author` 时覆盖 `@author`）；
   - 本地隐私配置文件 `application-local.yml` 与 `.env.local` **默认不自动覆写其中真实连接串**（仅在 `--config` 显式要求且原文件不存在或仅含变量前缀调整时按最小变更处理，避免破坏本机调试环境；安全起见由报告提示开发者手工核对环境变量前缀变更）。

### 4.4 Monorepo 合并态收敛规则（`--topology monorepo`）

当目标拓扑为 `monorepo` 时，`adapters/root.mjs` 在两端各自脱壳完成后执行以下收敛动作：
1. 确保子工程目录按 `${artifactPrefix}-server/` 与 `${artifactPrefix}-admin-web/` 就位；
2. 删除根 [`.gitignore`](../../.gitignore) 中对 `/ateng-solid-server/`、`/ateng-solid-admin-web/` 及规划端目录的忽略规则，使前后端源码统一纳入根仓版本控制；
3. 删除子仓内的 `.git/`、嵌套 `.github/`、重复 `.githooks/`（保留根统一 `.githooks/` 并强化为同时检查前后端规范）与子仓内重复的 `docs/agents/{contracts,coding-standards,documentation-specification,domain,issue-tracker,triage-labels}.md`（保留后端独有的 `cloud-readiness.md` 与前端独有的 `styling-and-ateng-ui.md`）；
4. 合并更新 `scripts/workspace.sh`：移除 `sync` / `sync-rules` / `check-rules` / `sync-tools` 多仓同步逻辑，仅保留单仓 `init`（配置根 `.githooks` + 工具链巡检）；
5. 重写根 `.github/workflows/ci.yml`：按路径变更过滤分别触发 `${artifactPrefix}-server` 的 `mvn clean test -B -T 1C -nsu` 与 `${artifactPrefix}-admin-web` 的 `pnpm typecheck && pnpm lint && pnpm test && pnpm build`。

### 4.5 Git 历史处置与自清理机制

- **Git Remote 与历史（默认保守）**：
  - 未传 `--reset-git`（且非 `monorepo`）：若传入 `gitBaseUrl`，将根仓与各子仓的 `origin` 指向新坐标（否则移除指向 `atengk/*` 的 `origin` 并提示重新关联），**绝不销毁原有提交历史**；
  - 传入 `--reset-git` 或选择 `monorepo`：在 `--dry-run` 阶段输出 `DANGEROUS_GIT_RESET` 高危警告；实际执行时重新初始化干净 Git 仓库并生成初始提交骨架（不自动推送，遵循 Git 安全纪律）。
- **一次性工具自清理**：
  - `full` 模式在双红线自检通过后，默认删除根仓与各子仓的 `scripts/customize.sh`、`scripts/customize/` 及 `.agents/skills/project-customize/`（并清理 `workspace.sh` 中对 `customize` / `sync-tools` / `check-tools` 的引用）；传入 `--keep-customizer` 时保留；
  - `brand` 模式默认保留定制器以便后续微调品牌配置。

---

## 5. AI Agent 原生交接与双态治理规格

### 5.1 结构化 JSON 输出契约（`--json`）

无论是 `--dry-run --json` 还是实际执行 `--json`，均向 `stdout` 输出严格合法的单一 JSON 对象（日志写入 `stderr`，绝不污染 JSON 解析）：

```json
{
  "schemaVersion": "1.0",
  "dryRun": true,
  "mode": "full",
  "topology": "polyrepo",
  "derivedIdentity": {
    "projectSlug": "acme-erp",
    "javaPackage": "com.acme.erp",
    "classPrefix": "AcmeErp",
    "envPrefix": "ACME_ERP",
    "brandShortName": "Acme ERP",
    "appTitle": "星辰 ERP 管理后台"
  },
  "plannedOps": {
    "dirRenames": [],
    "fileRenames": [],
    "fileUpdatesCount": 142,
    "fileDeletes": [],
    "gitActions": []
  },
  "warnings": [],
  "guardReport": {
    "prereleaseBlocked": false,
    "foundationIntegrityOk": true,
    "residualHits": []
  },
  "verifyReport": {
    "executed": false,
    "serverPassed": null,
    "adminWebPassed": null
  },
  "nextSteps": []
}
```

### 5.2 一次性引导 Skill 规格（`.agents/skills/project-customize/SKILL.md`）

在工作区根仓 `.agents/skills/project-customize/` 预置专为 AI Agent 设计的一次性向导 Skill（支持中英文自然语言触发，如“把这个脚手架改成我的项目”“白标定制”“换项目名和品牌”）：
1. **第一步（需求采集）**：向用户确认核心 5 参数（`projectSlug`、`javaPackage`、`brandShortName`、`appTitle`、`topology`）以及改造档位（`full`/`brand`）、是否提供自定义 Logo/主色与初始密码覆写；
2. **第二步（生成清单与预演）**：将参数写入会话 Scratch 临时目录的 JSON 清单，执行 `--dry-run --json` 预演，向用户展示完整的派生标识对照表、目录变更清单及警告（如有未锁版底座依赖或 `--reset-git` 风险）；
3. **第三步（显式确认门禁）**：获得用户明确批准后再执行正式脱壳（如处在上游 `dev` 联调期且确认测试用途才询问是否允许 `--allow-prerelease`）；
4. **第四步（校验与交接摘要）**：执行双红线自检与 `--verify`（运行后端离线单测 + ArchUnit + 前端四合一门禁），确认全绿；
5. **第五步（自动退场）**：`full` 模式下由引擎自动移除该一次性引导 Skill（若用户保留了定制器则不删除），并向用户总结新项目的 AI 治理入口与安全提醒（如修改 `ChangeMe@2026`）。

### 5.3 全仓 AI 治理文档“上游维护态 ➔ 下游二开态”逐文件处置表

| 文件路径 | 上游维护态（原样） | 下游二开态（`full` 脱壳后处置） |
| :--- | :--- | :--- |
| [AGENTS.md](../../AGENTS.md)、[ateng-solid-server/AGENTS.md](../../ateng-solid-server/AGENTS.md)、[ateng-solid-admin-web/AGENTS.md](../../ateng-solid-admin-web/AGENTS.md) | 强约束底座零补丁、去外部底座建单、`-SNAPSHOT`/`yalc` 门禁 | **重写为二开业务规范**：保留架构红线（5 模块隔离、ArchUnit、构造器注入、雪花 `string`、Tailwind 无 Preflight、前端四合一门禁、零明文凭据），**彻底摘除**跨仓底座修改与 `-SNAPSHOT`/`yalc` 规则；明确业务扩展走 `biz-*` 模块 / 前端 `src/modules/*` 与 `biz_*` 表；同步写入开发者作者规范 |
| [docs/agents/foundation-first-gate.md](../agents/foundation-first-gate.md) | 底座提 Issue、`dev` 本地 `yalc`/`-SNAPSHOT` 联调 SOP | **在 `full` 模式中摘除/替换为二开扩展指南**（`docs/agents/extension-guide.md` 或重写内容）：指导二开 Agent 优先消费 `ateng-boot` / `@atengk/*` 既有能力，禁止侵入核心表与框架内核 |
| [docs/agents/issue-tracker.md](../agents/issue-tracker.md) | 硬编码 `-R atengk/ateng-solid` 与 `ateng-boot`/`ateng-ui` | **重写工单指南**：若提供 `gitBaseUrl` 则指向用户自有仓库；未提供则改用通用占位符或本地任务管理说明，**100% 清除 `atengk/ateng-solid`** |
| [docs/agents/contracts.md](../agents/contracts.md)、[coding-standards.md](../agents/coding-standards.md)、[documentation-specification.md](../agents/documentation-specification.md)、[domain.md](../agents/domain.md)、[triage-labels.md](../agents/triage-labels.md) | 跨端通信契约与规范（含大量 `ateng-solid` 示例名） | **保留核心工程规则并刷新示例标识**（替换模块名、包名、示例路径与仓库坐标）；`domain.md` 在 Monorepo 下去掉 Polyrepo 多仓同步说明 |
| [cloud-readiness.md](../../ateng-solid-server/docs/agents/cloud-readiness.md)、[styling-and-ateng-ui.md](../../ateng-solid-admin-web/docs/agents/styling-and-ateng-ui.md) | 前后端专属架构/UI 指南 | **保留核心约束并刷新模块名、品牌令牌说明及存储前缀**（保留 `@atengk/*` 上游组件与 `ateng-cloud` 说明） |
| [llms.txt](../../llms.txt)、[CONTEXT-MAP.md](../../CONTEXT-MAP.md)、子仓 `llms.txt`/`CONTEXT-MAP.md`/`CONTEXT.md` | 指向原厂 Specs/PRD/ADR 与原厂模块名 | **刷新导航与术语边界**：移除已清理的原厂阶段性 Specs 死链，更新模块名/包名/坐标，保留并同步核心领域术语 |
| [.agents/skills/solid-admin-ux/SKILL.md](../../.agents/skills/solid-admin-ux/SKILL.md) | 绑定 `ateng-solid` 名字与原厂 `design-system.md` 路径 | **保留高价值 UI 审计 Skill 并适配目标项目**：刷新品牌短名与主色/品牌真源引用（指向 `src/config/brand.ts` 与 `tokens.css`），消除对已清理原厂 PRD 路径的强依赖 |
| 原厂过程文档（`docs/specs/*`、`docs/prototypes/*`、`docs/adr/*`） | 记录首期立项 PRD、交互原型与底座增强状态 | **`full` 模式默认清理**（保留空骨架或可选 `--keep-upstream-docs` 移入 `docs/upstream-reference/` 留档），避免大量历史规划文档干扰二开 AI 检索优先级 |

---

## 6. 安全防呆门禁与双红线自检

### 6.1 前置三道门禁（执行前 Fail-Fast）

1. **Git 工作区洁净检查**：调用 `git status --porcelain` 检查根仓及已检出子仓；若存在未提交改动则中止并列出脏文件列表（传 `--force` 可放行，并在报告中标记 `DIRTY_WORKSPACE_BYPASSED`）。
2. **上游底座未锁版探测（关键防呆）**：
   - 扫描后端 `pom.xml` 中 `<ateng-(boot|cloud)\.version>` 及子模块是否包含 `-SNAPSHOT`；
   - 扫描前端 `package.json` 是否包含 `file:.yalc/`、`file:../`、`link:` 或 `.tgz`；
   - 任一命中时**默认 Fail-Fast 中止**，明确提示当前正处于上游框架联调态，建议切回 `main` 分支或正式发布 Tag 后再脱壳；仅显式传入 `--allow-prerelease` 时放行并写入报告警告。
3. **目标文件冲突与参数合法性检查**：校验 `projectSlug`、`javaPackage`、`primaryColor`、`initPassword`、`logoPath`、`faviconPath` 存在性与格式，检查重命名目标目录是否已存在碰撞。

### 6.2 事后双红线自检（改写后自动校验）

1. **上游底座引用完整性断言（Before/After Diff Count）**：改造前后分别统计每个上游底座关键词（`io.github.atengk:ateng-boot-bom`、`io.github.atengk.boot.`、`ateng.boot.`、`@atengk/core`、`@atengk/vue`、`@atengk/element-plus`、`AtengTable` 等组件引用）出现次数，必须 **100% 相等**；任意减少立即失败回滚或报错。
2. **白名单外残留零漏网扫描**：扫描目标项目除允许保留的声明（`LICENSE` 版权声明、存量 `@author Ateng`、可选保留的 `docs/upstream-reference/` 与 `.gitignore` 中的刻意保留前缀 `--solid-*`/`.solid-*`/`sys_*`）之外的全部源码、配置、脚本、CI 与 AI 文档，不得残存 `ateng-solid`、`io.github.atengk.solid`、`Ateng@2026`、`Ateng@Test2026`、`atengk/ateng-solid`、`SOLID_*` 或未更新的 `SolidApplication` 等标识符；任一命中直接置自检失败并列出精确 `file:line`。

---

## 7. 分阶段实施路线图（M1~M5）与验收测试矩阵

### 7.1 里程碑拆解

| 阶段 | 核心交付范围 | 完成判据 |
| :--- | :--- | :--- |
| **M1（前端品牌单一真源）** | 重构 `ateng-solid-admin-web` 建立 `src/config/brand.ts`、Vite HTML 注入、`BrandLogo` 三态、`LoginBrandPanel` 水印开关、`tokens.css` 主色块及 4 份存量单测去硬编码 | `pnpm typecheck && pnpm lint && pnpm test && pnpm build` 全绿 |
| **M2（后端测试与种子解耦）** | 解耦后端种子口令与测试夹具硬编码，确保 `V1.0.1` 默认值与 `ConfigurationBaseline` / `Flyway` / `ArchitectureGuardTest` 可被脱壳引擎安全重写 | `mvn clean test -B -T 1C -nsu` 全绿 |
| **M3（脱壳引擎与端适配器）** | 实现 `scripts/customize/*`（`schema`、`derive`、`guards`、`fs-ops`、`root`/`server`/`admin-web` 适配器）、Bash 薄壳与 `node --test` 全套单测 | `node --test scripts/customize/tests/*.test.mjs` 全绿 |
| **M4（AI 交接与同步闭环）** | 实现 `.agents/skills/project-customize/`、下游 AI 治理模板（含 `solid-admin-ux` 适配）、`workspace.sh sync-tools/check-tools` 及 [ci.yml](../../.github/workflows/ci.yml) 检查 | `bash scripts/workspace.sh check-rules` 全绿，Skill 与模板完整 |
| **M5（临时沙箱真机端到端验收）** | 在临时隔离沙箱中对工作区副本执行 5 大端到端脱壳场景，并跑通编译、单元测试与负例防呆测试 | 见下表 7.2 全部用例 100% 通过 |

### 7.2 M5 沙箱端到端验收矩阵

| 场景编号 | 组合配置 | 关键验证断言 |
| :---: | :--- | :--- |
| **E2E-1** | `polyrepo` + `full` + `--allow-prerelease`（模拟无 Logo 冷启动） | ① 双红线自检零告警零残留；② 自清理 `scripts/customize` 与引导 Skill；③ 后端 `mvn clean test`（含 ArchUnit）全绿；④ 前端四合一全绿且 `BrandLogo` 渲染 `monogram`、`favicon.svg` 含新首字母与主色；⑤ AI 文档不含 `atengk/ateng-solid` 与底座建单硬门禁 |
| **E2E-2** | `monorepo` + `full` + 自定义 SVG Logo + 自定义主色 | ① 子目录收敛为 `<slug>-server/` 与 `<slug>-admin-web/`，无嵌套 `.git`/冗余 `docs/agents` 副本；② 根 `ci.yml` 为按路径触发聚合 CI；③ 后端 `mvn clean test` 与前端四合一全绿 |
| **E2E-3** | `polyrepo` + `brand` | ① 保留 Java 包名与模块目录不变；② 品牌短名、标题、主色、种子初始密码与 DB/Redis 名称完成更新；③ 保留定制器可供再次运行 |
| **E2E-4** | `single`（独立检出 `server` 或 `admin-web` 单仓） | ① 仅在单仓内运行 `bash scripts/customize.sh` 即完成该端全量脱壳；② 单仓各自构建与测试全绿 |
| **E2E-5** | 负例防呆与门禁拦截测试 | ① 脏工作区无 `--force` 拦截；② 含 `-SNAPSHOT` / `file:.yalc` 无 `--allow-prerelease` 拦截；③ 非法 Java 关键字包名（`com.new.erp`）与底座包名（`io.github.atengk.boot.demo`）拦截；④ `--dry-run --json` 零落盘写入且输出合法 JSON |
