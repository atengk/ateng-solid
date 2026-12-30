# scripts/customize · 零依赖脚手架白标定制与形态/扩展裁剪引擎

> 一句话定位：面向 `ateng-solid` 根工作区与 5 个独立业务子仓的零第三方依赖 Node.js 22+ ESM 白标脱壳引擎，负责输入 Schema **`v1.4`**（向下兼容 `1.0 ~ 1.3`）校验、15+ 工程标识确定性派生、架构形态与 **22 项官方 `ext-xxx` 可插拔扩展**（含 **4 项 `SHARED_FOUNDATION_ASSETS` 共享底座引用计数**）无残留裁剪、移动端小程序 `adapters/mp.mjs`（`--mp-appid` 零凭据落盘）、跨平台原生 App `adapters/app.mjs`（三域 ID 交集派生与双端独立覆写、`mall.app` 裁剪与 `pubspec.lock` 清理）、上游底座只读哨兵保护以及双红线自检。

---

## 0. 引擎模块与测试全景速查矩阵

### 0.1 核心引擎模块（14 文件）

| 模块路径 | 分发属性 | 核心职责 | 关键导出 / 覆盖范围 |
| :--- | :--- | :--- | :--- |
| [`index.mjs`](./index.mjs) | 根仓 + 五子仓同步 | CLI 入口、运行上下文探测（6 模式，新增正交 `single-app`）、参数合并、交互向导、`--dry-run` / `--json` / `--verify`（含小程序五步门禁与自适应原生 App 四步门禁）主调度 | `runCli`、`promptInteractive` |
| [`schema.mjs`](./schema.mjs) | 根仓 + 五子仓同步 | Schema `v1.4` 契约校验（兼容 `1.0 ~ 1.3`；含 `mpVariant`/`mpAppId`/`appVariant`/Dart-Android-iOS 三域 ID 与双端覆写/无 `javaPackage` 必填 `--app-id`/四端禁全 `none`/显式与隐式 `member` 校验）与模板生成 | `SCHEMA_VERSION`、`validateAndNormalizeInput`、`generateExampleConfig` |
| [`derive.mjs`](./derive.mjs) | 根仓 + 五子仓同步 | 由核心参数派生 15+ 工程标识、单选 VBen 仓名收敛、`mp*` 与 `app*`（`appRepoName`/`appDartPackage`/`appDisplayName`/`appStoragePrefix`/`appUrlScheme`/`appId`/`appAndroidId`/`appIosBundleId`）智能派生、扩展类后缀与色阶计算 | `deriveIdentity`、`computeBrandColorPalette` |
| [`extensions-manifest.mjs`](./extensions-manifest.mjs) | 根仓 + 五子仓同步 | `OFFICIAL_EXTENSIONS` 全量 **22 项官方扩展**声明清单（含 `mall.app` 4 处 Dart + 1 处 YAML 围栏、`member.server` Spec 12A 路径及 `desktop`/`workspace` 桌面与工作空间扩展）、`SHARED_FOUNDATION_ASSETS` **4 项共享底座引用计数**清单、跨端裁剪（含 `e2e.extraPaths`）与开关调优 | `OFFICIAL_EXTENSIONS`、`SHARED_FOUNDATION_ASSETS`、`resolvePrunedSharedAssets`、`parseExtensionSelection`、`pruneFrontendExtensionAssets`、`removePackageDependencies` |
| [`guards.mjs`](./guards.mjs) | 根仓 + 五子仓同步 | 前置 Git 洁净度门禁、未锁版底座检测（含 `mp/package.json` 与 `app/pubspec.yaml` `path: ../`）、预排除待裁扩展与归零共享资产的底座锚点快照（含 `MP_ANCHORS` / `APP_ANCHORS`）、全仓残留扫描（含 `solid-mp` / `ateng_solid_app` / `solid[-_]app` / `atengsolid`，豁免锁文件/本地忽略/生成文件） | `checkGitClean`、`checkPrereleaseFoundation`、`captureFoundationSnapshot`、`verifyFoundationIntegrity`、`scanResiduals` |
| [`fs-ops.mjs`](./fs-ops.mjs) | 根仓 + 五子仓同步 | `OpRecorder` 演练/落盘记录器、Java/Kotlin 包目录迁移（`moveJavaPackageTree`）、上游底座只读哨兵保护替换、YAML 重组、Flutter/原生忽略目录与工具自清理（含 `appFinalDir`） | `OpRecorder`、`safeReplaceWithProtection`、`rewriteSolidConfigYamlBlock`、`cleanupCustomizerTools` |
| [`adapters/server.mjs`](./adapters/server.mjs) | 根仓 + `server` 子仓 | 后端脱壳、`monolith`/`cloud`/`both` 形态裁剪、`ext-*` 模块裁剪、Flyway/YAML/Nacos/Dockerfile/Compose/CI 改造 | `customizeServer` |
| [`adapters/admin-web.mjs`](./adapters/admin-web.mjs) | 根仓 + `admin-web` 子仓 | 自研极简端脱壳、`src/config/brand.ts` / `tokens.css` / `index.html` / Favicon/Logo / `ext-*` 模块与 Vite 代理改造 | `customizeAdminWeb` |
| [`adapters/admin-web-vben.mjs`](./adapters/admin-web-vben.mjs) | 根仓 + `admin-web-vben` 子仓 | VBen 生态端脱壳、`packages/*`/`internal/*`/`scripts/vsh/` 严格只读隔离、`apps/web-solid` ➔ `apps/web-admin`、锁文件 importer 修复 | `customizeAdminWebVben` |
| [`adapters/mp.mjs`](./adapters/mp.mjs) | 根仓 + `mp` 子仓 | 移动端小程序与 H5 脱壳、`EXT:MALL` 7 处围栏与单裁商城缓存清理、无图首字母徽标降级、`--mp-appid` 仅写 `.env.local` 零凭据落盘与 `LICENSE`/`NOTICE` 保护 | `customizeMp` |
| [`adapters/app.mjs`](./adapters/app.mjs) | 根仓 + `app` 子仓 | 跨平台原生 App 脱壳、`EXT:MALL` 裁剪与 `pubspec.lock` 清理、Dart 导入与 5 处 l10n 重写、Android Gradle/`MainActivity.kt` 物理迁包/`AndroidManifest.xml`、iOS `project.pbxproj` 6 处标识/`Info.plist`/`Runner.entitlements` 占位保护、`BrandConfig` 单源与单源 Logo 槽位 | `customizeApp` |
| [`adapters/root.mjs`](./adapters/root.mjs) | 根仓独有 | 根工作区调度：物理删除未选端（含 `mp`/`app`）与 `solid-admin-ux` Skill、收敛 `workspace.sh`/`.gitignore`/Compose/`solid.sh`/`e2e/`、切换下游 AI 文档与 Monorepo 合并 | `customizeRootAndTopology` |
| [`templates/downstream-docs.mjs`](./templates/downstream-docs.mjs) | 根仓 + 五子仓同步 | 生成去除上游干扰的下游二开态 `AGENTS.md`（含 `renderAppAgentsMd`）、`README.md`、`CONTEXT-MAP.md`、`llms.txt`、`extension-guide.md`、`issue-tracker.md` 与 Monorepo 聚合 CI（含 `ubuntu-latest` `app-ci`） | `renderRootAgentsMd`、`renderAppAgentsMd`、`renderExtensionGuideMd`、`renderMonorepoCiYaml` 等 |
| [`templates/runtime-and-deploy.mjs`](./templates/runtime-and-deploy.mjs) | 根仓独有 | 按保留形态动态生成裁剪版根工作区运行时脚本（`scripts/<slug>.sh`，对称保留或裁净 `mp`/`app` 目标）与全栈容器编排（`deploy/compose/*`） | `renderWorkspaceRuntimeSh`、`renderRootComposeYaml`、`renderRootComposeCloudYaml` 等 |

### 0.2 自动化单元测试套件（7 文件 · `node --test`）

| 测试文件 | 验证焦点 |
| :--- | :--- |
| [`tests/schema.test.mjs`](./tests/schema.test.mjs) | Schema `v1.4`（含 `1.0 ~ 1.3` 兼容）合法/非法输入、`slug` 保留字、Java/Kotlin/Dart 关键字、口令策略、`mpVariant`/`mpAppId`/`appVariant`/三域 ID 与双端覆写、单仓约束与扩展参数报错 |
| [`tests/derive.test.mjs`](./tests/derive.test.mjs) | 15+ 派生标识、VBen 单选收敛名、`mp*` 与 `app*` 智能派生、Light/Dark 与 Element Plus 色阶派生准确性 |
| [`tests/protection-and-yaml.test.mjs`](./tests/protection-and-yaml.test.mjs) | 上游底座哨兵隔离替换（保护 `ateng-boot`/`ateng-cloud`/`@atengk/*`/`Ateng*`/`@author Ateng`）与 YAML `ateng.solid` 嵌套重组 |
| [`tests/guards.test.mjs`](./tests/guards.test.mjs) | 未锁版 `-SNAPSHOT`/`.yalc`/`path: ../` 拦截、`MP_ANCHORS`/`APP_ANCHORS` 底座完整性快照校验与 `solid-mp`/`solid[-_]app` 残留扫描白名单逻辑 |
| [`tests/e2e-dryrun.test.mjs`](./tests/e2e-dryrun.test.mjs) | `--dry-run --json` 零写盘保证、`--allow-prerelease` 门禁放行与全量执行零残留验证 |
| [`tests/pruning-and-vben.test.mjs`](./tests/pruning-and-vben.test.mjs) | `serverMode` × `adminWebVariant` × `mpVariant` × `appVariant` 组合裁剪、单仓适配、VBen 只读隔离及生成脚本 `bash -n` 静态校验 |
| [`tests/extensions-pruning.test.mjs`](./tests/extensions-pruning.test.mjs) | 全量 22 项 `OFFICIAL_EXTENSIONS` 与 4 项 `SHARED_FOUNDATION_ASSETS` 引用计数裁剪、`e2e.extraPaths` 删除、`REAL-EXT-37 ~ 47`（含 `single-mp`、`single-app`、`--logo`/双端独立 ID/单裁 `mall`、旧 `v1.2`/`v1.3` 兼容收敛、Monorepo `app-ci` 零 `macos-latest`、三域 ID 硬拦截、拷贝过滤器自测、自适应真实 Flutter 校验及 `desktop` × `workspace` 五向交叉裁剪零残留）及交互选择 |

---

## 1. 模块定位、运行上下文与工具分发边界

### 1.1 零依赖设计 & 6 种上下文自动探测

本引擎完全使用 Node.js 22+ 原生内置模块（`node:fs`、`node:path`、`node:child_process`、`node:readline/promises`、`node:test`），零 `npm install` 前置依赖。运行时通过 `detectWorkspaceContext(cwd)`（可用 `--cwd` 指定目录）自动识别 6 类执行上下文（**`single-mp` 判定必须排在 `single-admin-web` 之前**，`single-app` 通过 `pubspec.yaml` + `sdk: flutter` 与 Node/Maven 正交探测）：

| 上下文模式 | 识别特征 | 允许的 `topology` | 默认/允许端形态 |
| :--- | :--- | :--- | :--- |
| `workspace` | 存在 `scripts/workspace.sh` 或任一标准子仓目录 | `polyrepo`（默认） / `monorepo`（禁 `single`） | `serverMode` 与 `adminWebVariant` 非交互默认 `both`；`mpVariant`/`appVariant` 按显式/隐式兼容推导；四端禁止同时为 `none` |
| `single-server` | 存在 `pom.xml` 且含 `ateng-solid-bootstrap` / `ateng-solid-cloud` / `ateng-solid-core-tests` | 自动默认 `single` | `serverMode` 可选 `monolith`/`cloud`/`both`；其余三端必须 `none` |
| `single-app` | 存在 `pubspec.yaml` 且含 `sdk: flutter` | 自动默认 `single` | 仅 `appVariant` 必须 `app`；其余三端必须 `none`；`extensions` 必须包含 `member`（支持 `--extensions member` 单裁商城，禁止 `--extensions none`） |
| `single-mp` | 存在 `manifest.config.ts` / `pages.config.ts` 或 `package.json` 含 `@dcloudio/uni-mp-weixin` | 自动默认 `single` | 仅 `mpVariant` 必须 `mp`；其余三端必须 `none`；`extensions` 必须包含 `member`（支持 `--extensions member` 单裁商城，拦截 `--extensions none`） |
| `single-admin-web` | 存在 `package.json` 且含 `src/config/brand.ts` | 自动默认 `single` | 仅 `adminWebVariant` 必须 `admin-web`；其余三端必须 `none` |
| `single-admin-web-vben` | 存在 `package.json` 且含 `apps/web-solid/src/preferences.ts` | 自动默认 `single` | 仅 `adminWebVariant` 必须 `admin-web-vben`；其余三端必须 `none` |

### 1.2 根仓单源同步与 AI 引导入口

- **单源分发**：根仓 [`../workspace.sh`](../workspace.sh) 的 `sync-tools` 将公共内核（`CUSTOMIZE_COMMON_FILES`）与各子仓专属适配器单向同步至全部 5 个子仓（`ateng-solid-server`、`ateng-solid-admin-web`、`ateng-solid-admin-web-vben`、`ateng-solid-mp`、`ateng-solid-app`），保障独立下载单仓与全工作区拥有一致的脱壳契约；`check-tools` 在 CI 中校验一致性。修改公共模块后务必在根仓执行 `bash scripts/workspace.sh sync-tools`。
- **小程序仓工具豁免**：`ateng-solid-mp` 已在 `eslint.config.mjs` 忽略 `'scripts/customize/**'` 并在 GitHub Workflows `grep` 扫描中排除 `--exclude-dir=customize`，防止同步的跨端锚点误报。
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
    IN["输入合并<br/>JSON 清单 (--config) < CLI 显式参数 < 交互向导 (-i)"] --> VAL["validateAndNormalizeInput (Schema v1.4)"]
    VAL --> DER["deriveIdentity<br/>派生 15+ 标识 · 三域 App ID · 色阶 · 扩展与共享底座清单"]
    DER --> G1["前置门禁 1: Git 洁净度 (--force 可绕过)"]
    G1 --> G2["前置门禁 2: 未锁版底座阻断 (--allow-prerelease 可放行)"]
    G2 --> SNAP1["采集改造前上游底座快照<br/>(预排除待裁剪端、未选扩展与引用归零共享底座)"]
    SNAP1 --> ADAPT["OpRecorder 调度执行 (dryRun 时全内存虚拟态不落盘)<br/>server / admin-web / admin-web-vben / mp / app / root"]
    ADAPT --> GUARD["事后双红线自检 (非 dryRun)<br/>verifyFoundationIntegrity + scanResiduals"]
    GUARD --> CLEAN["full 模式自检全绿后自动清理<br/>scripts/customize* & project-customize Skill (--keep-customizer 可保留)"]
    CLEAN --> GIT["Git 动作: 更新/移除 origin 或 --reset-git / monorepo 重建仓库"]
    GIT --> VER["可选 --verify: mvn clean test + PC 四合一 + MP 五步 + 自适应 Flutter 四步"]
```

---

## 3. 输入契约（Schema v1.4）、CLI 参数与派生规则

### 3.1 完整 CLI 选项与清单字段映射

> **覆盖优先级**：交互确认（若开启 `-i`）`>` CLI 显式参数 `>` JSON 清单（`--config`）`>` Schema 默认值。所有布尔开关均支持 `--no-<flag>` 显式置 `false`（如 `--no-verify`）。

| CLI 选项 | JSON 路径 | 类型 / 枚举 / 默认值 | 说明 |
| :--- | :--- | :--- | :--- |
| `--mode` | `mode` | `'full'`（默认） / `'brand'` | `full` 全量白标脱壳与物理裁剪；`brand` 仅换标/改库名/调非 `prod` 扩展开关，保留原包名与源码结构 |
| `--topology` | `topology` | `'polyrepo'`（默认） / `'monorepo'` / `'single'` | 目标仓库拓扑；`monorepo` 合并为单 Git 仓并重建仓库历史 |
| `--server-mode` | `serverMode` | `'monolith'` / `'cloud'` / `'both'`（非交互默认） / `'none'` | 后端架构形态裁剪选型 |
| `--admin-web` / `--admin-web-variant` | `adminWebVariant` | `'admin-web'` / `'admin-web-vben'` / `'both'`（非交互默认） / `'none'` | 管理端前端选型；工作区模式下四端（`serverMode`/`adminWebVariant`/`mpVariant`/`appVariant`）禁止同时为 `none` |
| `--mp` / `--mp-variant` | `mpVariant` | `'mp'` / `'none'`（交互与 `--init-config` 推荐 `'none'`） | 移动端小程序形态选型；显式 `'mp'` 且含后端时强校选中 `member`，未显式传入且旧清单排除 `member` 时自动收敛 `'none'` |
| `--app` / `--app-variant` | `appVariant` | `'app'` / `'none'`（交互与 `--init-config` 推荐 `'none'`） | 跨平台原生 App 形态选型；显式 `'app'` 且含后端时强校选中 `member`，未显式传入且旧清单 `1.0 ~ 1.3` 排除 `member` 时自动收敛 `'none'`（`APP_AUTO_PRUNED_WITHOUT_MEMBER`） |
| `--extensions` | `extensions` | `'all'`（非交互默认） / `'none'` / CSV / `string[]` | 可插拔扩展选择（传短 ID 如 `member,mall`；共 20 项官方扩展；`--init-config` 与交互向导默认推荐 `'none'`） |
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

### 3.2 声明式 JSON 清单示例（Schema `v1.4`，向下兼容 `1.0 ~ 1.3`）

通过 `bash scripts/customize.sh --init-config customize.json` 生成的标准清单结构如下（凭据占位仅使用合法示例口令，禁止写入生产真实密钥）：

```json
{
  "schemaVersion": "1.4",
  "mode": "full",
  "topology": "polyrepo",
  "serverMode": "monolith",
  "adminWebVariant": "admin-web",
  "mpVariant": "none",
  "appVariant": "none",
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
| `adminWebVariant` | `none` | 工作区删除全部 PC 管理端、`solid-admin-ux` Skill 及根 `deploy/compose/`（纯后端+小程序直接使用后端 Compose） |
| `mpVariant` | `mp` | 保留并脱壳 `ateng-solid-mp`（重命名为 `<mpRepoName>`），支持 `member` 单裁商城；显式传入且含后端时强校选中 `member` |
| `mpVariant` | `none` | 物理删除 `ateng-solid-mp/`，并在生成的 `scripts/<slug>.sh` 中裁净 `mp` 目标与 `28002` 编排 |
| `appVariant` | `app` | 保留并脱壳 `ateng-solid-app`（重命名为 `<appRepoName>`），支持 `member` 单裁商城；显式传入且含后端时强校选中 `member` |
| `appVariant` | `none` | 物理删除 `ateng-solid-app/`，并在生成的 `scripts/<slug>.sh` 中裁净 `app` 目标 |
| `topology` | `monorepo` | `full` 模式清理保留子仓（含 `mp`/`app`）各自 `.git`、`.github`、`.githooks` 及重复 `docs/agents/*`，生成单仓聚合 `ci.yml`（含小程序五步门禁与 `ubuntu-latest` `app-ci`，不硬塞 `macos-latest`）与 `workspace.sh` 并重新初始化根仓历史 |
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

---

## 5. 可插拔扩展（`ext-xxx`）选择、双模裁剪与接入指南

### 5.1 官方内置扩展全量清单（`OFFICIAL_EXTENSIONS`，共 22 项）

调用 `--extensions` 或配置 `extensions` 字段时，传入的是**去掉 `ext-` 前缀的短 ID**（支持 `'all'`、`'none'`、逗号分隔如 `member,mall` 或 JSON 字符串数组 `["member", "mall"]`）。

| 扩展 ID | 名称 | 前置依赖 | 后端模块 | 围栏标记 ID（XML / YAML / Java / MP） | Cloud 网关路由 ID | 端裁剪目录（自研 / VBen / MP） | VBen `cspellWords` / `e2e` 清理数 |
| :--- | :--- | :---: | :--- | :--- | :--- | :--- | :--- |
| `file` | 文件与附件管理中心 | — | `ateng-solid-ext-file` | `FILE_DEP` / `FILE_CFG` | `solid-ext-file` | `ext-file` / `ext-file` / — | `extfile` / `0` |
| `notice` | 通知公告与站内信中心 | — | `ateng-solid-ext-notice` | `NOTICE_DEP` / `NOTICE_CFG` | `solid-ext-notice`、`solid-ext-notice-stream` | `ext-notice` / `ext-notice` / — | — / `0` |
| `openapi` | 开发期接口文档开关（`skipProdFiles: true`） | — | `ateng-solid-ext-openapi` | `OPENAPI_DEP` / `OPENAPI_CFG` / `OPENAPI_PROXY` | — | `ext-openapi` / `ext-openapi` / — | — / `0` |
| `auth-otp` | 双通道验证码登录 | — | `ateng-solid-ext-auth-otp` | `AUTH_OTP_DEP` / `AUTH_OTP_CFG` | `solid-ext-auth-otp` | `ext-auth-otp` / `ext-auth-otp` / — | — / `0` |
| `job-local` | 轻量定时任务管理 | — | `ateng-solid-ext-job-local` | `JOB_LOCAL_DEP` / `JOB_LOCAL_CFG` | `solid-ext-job-local` | `ext-job-local` / `ext-job-local` / — | — / `0` |
| `auth-social` | 第三方社交登录与账号绑定 | — | `ateng-solid-ext-auth-social-{api,auth,storage}` | `AUTH_SOCIAL_DEP` / `AUTH_SOCIAL_CFG` | `solid-ext-auth-social-bindings`、`solid-ext-auth-social` | `ext-auth-social` / `ext-auth-social` / — | `dingtalk`/`feishu`/`gitee`/`oidc`/`wecom` / `6` |
| `auth-mfa` | TOTP 多因素认证与恢复码 | — | `ateng-solid-ext-auth-mfa-{api,auth,storage}` | `AUTH_MFA_DEP` / `AUTH_MFA_CFG` | `solid-ext-auth-mfa-manage`、`solid-ext-auth-mfa-setup` | `ext-auth-mfa` / `ext-auth-mfa` / — | `otpauth`/`totp` / `6` |
| `open-platform` | 对外开放平台与出站 Webhook | — | `ateng-solid-ext-open-platform` | `OPEN_PLATFORM_DEP` / `OPEN_PLATFORM_CFG` / Java | `solid-ext-open-platform-admin`、`solid-ext-open-platform-ingress` | `ext-open-platform` / `ext-open-platform` / — | `hmac`/`ssrf`/`whsec` / `6` |
| `screen` | 实时数据大屏 | — | `ateng-solid-ext-screen` | `SCREEN_DEP` / `SCREEN_CFG` / Java | `solid-ext-screen-ws`、`solid-ext-screen-public`、`solid-ext-screen` | `ext-screen` / `ext-screen` / — | `droppable`/`gridstack`/`passcode`/`rtkt`/`scalebox` / `6` |
| `message` | 多通道消息模板与触达中心 | — | `ateng-solid-ext-message` | `MESSAGE_DEP` / `MESSAGE_CFG` / Java | `solid-ext-message` | `ext-message` / `ext-message` / — | `extmsg` 等 17 词 / `6` |
| `task-center` | 异步任务与大文件导入导出中心 | — | `ateng-solid-ext-task-center` | `TASK_CENTER_DEP` / `TASK_CENTER_CFG` / Java | `solid-ext-task-center` | `ext-task-center` / `ext-task-center` / — | `taskcenter` / `6` |
| `audit-diff` | 字段级数据变更 Diff 审计 | — | `ateng-solid-ext-audit-diff` | `AUDIT_DIFF_DEP` / `AUDIT_DIFF_CFG` / Java | `solid-ext-audit-diff` | `ext-audit-diff` / `ext-audit-diff` / — | `auditdiff` / `5` |
| `sso-server` | 企业统一身份源（OAuth 2.0 / OIDC IdP） | — | `ateng-solid-ext-sso-server-{api,auth,storage}` | `SSO_SERVER_DEP` / `SSO_SERVER_CFG` / Java | `solid-ext-sso-server-{wellknown,protocol,auth-admin,manage}` | `ext-sso-server` / `ext-sso-server` / — | `jwks`/`pkce`/`reauth` 等 10 词 / `5` |
| `workflow` | 轻量审批工作流引擎 | — | `ateng-solid-ext-workflow-{api,workflow}` | `WORKFLOW_DEP` / `WORKFLOW_CFG` | `solid-ext-workflow` | `ext-workflow` / `ext-workflow` / — | `jscode`/`spel` / `5` |
| `pay` | 多租户统一商业支付中心 | — | `ateng-solid-ext-pay` | `PAY_DEP` / `PAY_CFG` / Java | `solid-ext-pay-notify`、`solid-ext-pay-admin` | `ext-pay` / `ext-pay` / — | `alipay`/`extpay`/`jsapi`/`mchid`/`notifytoken`/`wechatpay` / `5` |
| `document` | 文档模板套打与 PDF 安全治理中心 | — | `ateng-solid-ext-document` | `DOCUMENT_DEP` / `DOCUMENT_CFG` / Java | `solid-ext-document` | `ext-document` / `ext-document` / — | `acroform`/`extdoc`/`gotenberg` / `6` |
| `i18n` | 企业动态多语言国际化治理 | — | `ateng-solid-ext-i18n-{runtime,i18n}` | `I18N_DEP` / `I18N_CFG` / Java | `solid-ext-i18n-public`、`solid-ext-i18n` | `ext-i18n` / `ext-i18n` / — | — / `5` |
| `ai` | AI 知识库与企业助手 | — | `ateng-solid-ext-ai` | `AI_DEP` / `AI_CFG` / Java | `solid-ext-ai-stream`、`solid-ext-ai` | `ext-ai` / `ext-ai` / — | `dashscope`/`dompurify`/`extai`/`linkify`/`milvus`/`ollama`/`rerank`/`vllm` / `6` |
| `member` | C 端会员底座与多端认证 | — | `ateng-solid-ext-member-{api,auth,storage}` | `MEMBER_DEP` / `MEMBER_CFG` / Java（3 处） | `solid-ext-member-{app-auth,app,admin}` | `ext-member` / `ext-member` / — | — / `10` |
| `mall` | 精简示范精品商城 | `member` | `ateng-solid-ext-mall` | `MALL_DEP` / `MALL_CFG` / Java / `MALL`（MP 7 JS + 2 HTML；App 4 Dart + 1 YAML） | `solid-ext-mall-{public,app,admin}` | `ext-mall` / `ext-mall` / `category`、`cart`、`pages-mall` + 10 项（App: `lib/features/mall`、`test/features/mall` + `live_mall_smoke_test.dart`） | `skus` / `6` |
| `desktop` | 跨平台桌面端发版与终端治理 | — | `ateng-solid-ext-desktop` | `DESKTOP_DEP` / `DESKTOP_CFG` / Java（2 处） | `solid-ext-desktop-public`、`solid-ext-desktop` | `ext-desktop` / `ext-desktop` / — | `tauri` / `0` |
| `workspace` | 个人效率工作空间与全局检索 | — | `ateng-solid-ext-workspace` | `WORKSPACE_DEP` / `WORKSPACE_CFG` / Java（1 处） | `solid-ext-workspace` | — / — / — | — / `0` |

> **说明**：前端目录简写 `ext-xxx` 在自研端对应 `src/modules/ext-xxx`，在 VBen 端对应 `apps/web-solid/src/modules/ext-xxx`。

### 5.2 共享底座引用计数清单（`SHARED_FOUNDATION_ASSETS`，共 4 项）

仅当 `owners` 中全部扩展均未选中（引用计数归零）时，引擎才清除对应共享依赖、配置围栏并从底座完整性快照中豁免；单裁任一方扩展时，共享资产 100% 保留：

| 共享资产 ID | 持有者（`owners`） | 托管共享依赖 / 包 | 围栏标记 ID |
| :--- | :--- | :--- | :--- |
| `realtime` | `notice`、`screen` | `ateng-boot-realtime` | `REALTIME_SHARED_DEP` / `REALTIME_SHARED_CFG` |
| `sms-mail` | `auth-otp`、`message`、`member` | `ateng-boot-sms`、`ateng-boot-mail` | `SMS_MAIL_SHARED_DEP` / `SMS_MAIL_SHARED_CFG` |
| `barcode-qrcode` | `auth-mfa`、`pay` | 自研端 `@atengk/barcode-vue` | 按引用计数移除 `package.json` 依赖 |
| `document` | `ai`、`document` | `ateng-boot-document` | `DOCUMENT_SHARED_DEP` / `DOCUMENT_SHARED_CFG` |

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
2. **在 `OFFICIAL_EXTENSIONS` 中登记 `ExtensionSpec`**：补全 `id`、`server`、`adminWeb`、`adminWebVben`、`mp`、`app`（`moduleDirs`/`extraPaths`/`dartMarkerBlocks`/`yamlMarkerBlocks`）、`compose`、`e2e` 与 `anchorsExclusion*`，随后在根仓执行：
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
  - 核心物理表前缀 `sys_*`、CSS 变量 `--solid-*` / `--solid-mp-*` / 类 `.solid-*`、以及本地未跟踪文件 `application-local.yml` / `application-cloud-local.yml` / `.env.local` / `dart_defines.local.json` / `key.properties` / `local.properties` / `*.iml`（`serverMode=cloud` 裁剪 `bootstrap/src/main` 时会提示告警）。
- **事后双红线自检与原生 App 守卫**：非 `--dry-run` 落盘后强制执行 `verifyFoundationIntegrity`（改造前后拟保留端与保留模块的底座锚点频次不得减少，含 `MP_ANCHORS` 与 `APP_ANCHORS = ['sdk: flutter', 'flutter_riverpod', 'go_router', 'dio']`）与 `scanResiduals`（白名单外不得残留 `ateng-solid`、`SOLID_*`、`Solid*`、`solid-mp`、`ateng_solid_app`、`solid[-_]app`、`atengsolid`、`io.github.atengk.solid` 等，豁免 `--solid-mp-`、锁文件、生成文件与 `NOTICE`/`LICENSE`）；前置门禁同时拦截 `appDir/pubspec.yaml` 中未注释的 `path: ../` 本地联调依赖。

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
