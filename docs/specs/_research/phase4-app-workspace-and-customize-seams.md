# Phase 4 · Flutter 原生 App (`ateng-solid-app`) 工作区治理、脱壳引擎 `v1.4` 与 E2E 分工一手源码调研报告

- **调研基准日**：`2026-12-26`
- **对应议题**：`ateng-solid` #354（`wayfinder:research`）
- **核查仓库基线**：
  - `ateng-solid`（根工作区）：`dev` @ `7acf32c`
  - `ateng-solid-mp`（第三阶段独立子仓参考范式）：`dev` @ `41075b4`
  - `ateng-solid-server`（后端 `/app/**` 协议与扩展参考）：`dev` @ `61ba3c2`
- **核查源码范围**：
  - 根工作区脱壳引擎：[`scripts/customize/`](../../../scripts/customize/README.md)（13 个核心模块与 7 组 `node --test` 回归套件）、[`scripts/customize.sh`](../../../scripts/customize.sh)、[`.agents/skills/project-customize/SKILL.md`](../../../.agents/skills/project-customize/SKILL.md)
  - 根工作区运维与 CI：[`scripts/workspace.sh`](../../../scripts/workspace.sh)、[`scripts/solid.sh`](../../../scripts/solid.sh)、[`.gitignore`](../../../.gitignore)、[`.github/workflows/ci.yml`](../../../.github/workflows/ci.yml)、[`.github/workflows/release.yml`](../../../.github/workflows/release.yml)
  - 第三阶段落地范式与 ADR：[`docs/adr/0008-scaffold-customization-and-agent-handoff.md`](../../adr/0008-scaffold-customization-and-agent-handoff.md)、[`docs/adr/0009-unified-low-conflict-port-scheme.md`](../../adr/0009-unified-low-conflict-port-scheme.md)、[`docs/adr/0011-workspace-dual-driven-e2e-testing.md`](../../adr/0011-workspace-dual-driven-e2e-testing.md)、[`docs/adr/0013-mobile-mini-program-and-c-end-extension-architecture.md`](../../adr/0013-mobile-mini-program-and-c-end-extension-architecture.md)、[`docs/specs/phase3-spec11d-e2e-and-customize.md`](../phase3-spec11d-e2e-and-customize.md)、[`ateng-solid-mp/`](../../../ateng-solid-mp/README.md)
  - 根仓黑盒测试体系：[`e2e/`](../../../e2e/README.md)（`README.md`、`CONTEXT.md`、`playwright.config.ts`、`src/core/config.ts`、`src/core/orchestration.ts`、`src/fixtures/test-fixtures.ts`、`tests/e2e/ext-{member,mall}.spec.ts`）

---

## 核心调研结论摘要

1. **脱壳引擎 `v1.3` 骨架高度规整、零第三方依赖，升级 `v1.4` 可完整复用 `mpVariant` 的架构范式，但须先补齐 5 项面向 Dart/Android/iOS 的底座守卫缺口**：
   - 现有引擎核心收敛在 `scripts/customize/{index,schema,derive,extensions-manifest,guards,fs-ops}.mjs`、5 枚 `adapters/*.mjs` 及 2 枚 `templates/*.mjs`（无单独 `cli.mjs`/`engine.mjs`/`distribute.mjs`，单仓分发直接由 `scripts/workspace.sh#L239-L353` 的 `CUSTOMIZE_COMMON_FILES` + `get_repo_adapter_file()` 完成）。
   - `guards.mjs` 当前的 `CODE_AND_BUILD_EXTS`（`#L37-L49`）、`TEXT_SCAN_EXTS`（`#L51-L73`）、`stripExtensionAnchors`（`#L231-L262`）与 `ignoreDirs`（`#L272-L284, L458-L470`）均未纳入 `.dart`/`.kt`/`.kts`/`.gradle`/`.plist`/`.pbxproj`/`.swift` 与 `.dart_tool`/`build`/`.gradle`/`Pods`；不先补齐上述扩展名与目录黑名单，双红线守卫将对 Flutter 源码和原生壳配置完全盲扫或触发缓存假阳性。
   - 顺手核查发现既有 `fs-ops.mjs#L593` `cleanupCustomizerTools` 存在笔误（单仓分支误写 `id.mpDir` 而非 `context.mpDir`，单仓仅因 `context.rootDir` 兜底才未暴露），接入 `app` 时应一并修正。
2. **Flutter 白标脱壳存在 Dart `snake_case`、Android `applicationId` 与 iOS `PRODUCT_BUNDLE_IDENTIFIER` 三域字符集互斥深坑**：
   - Dart `pubspec.yaml` `name` 仅允许 `snake_case`（`^[a-z_][a-z0-9_]*$` 且禁用 Dart 关键字），与 `projectSlug` 的 `kebab-case` 不同；改写 `name` 时须同步重写全仓 `package:<old_dart_pkg>/...` 导入语句。
   - **Android `applicationId` / `namespace` 允许 `_` 但严禁 `-`；iOS `PRODUCT_BUNDLE_IDENTIFIER` 允许 `-` 但 App Store Connect 严禁 `_`**。若沿用 `projectSlug` 简单派生带连字符或带下划线的统一 ID，必然在 Gradle 编译或苹果商店分发阶段失败；必须设计无分隔符字母数字安全派生或双端独立覆写字段，并同步迁移 `MainActivity.kt` 的 `package` 声明与物理目录路径（可复用 `fs-ops.mjs#L228` `moveJavaPackageTree`）。
3. **多仓运维脚本 `workspace.sh` 接入成本极低，且根 `.gitignore#L5` 已预埋 `/ateng-solid-app/`**：
   - `scripts/workspace.sh` 仅需在 `REPOS`（`#L34-L39`）与 `get_repo_adapter_file()`（`#L250-L258`）各追加一行，并在 `check_toolchain`（`#L132-L161`）增加可选 `flutter` / `dart` 提示，即可天然获得 `sync`/`init`/`status`/`checkout`/`sync-rules`/`check-rules`/`sync-tools`/`check-tools` 全套多仓治理能力。
   - `ateng-solid-app` 子仓须仿照 `ateng-solid-mp/eslint.config.mjs#L22` 与 `ateng-solid-mp/.github/workflows/ci.yml#L84`，在 `analysis_options.yaml` 与子仓 CI 边界扫描中豁免 `scripts/customize/**`。
4. **`scripts/solid.sh` 应将 `app` 定位为“只做巡检与构建的非 Web 静态目标”，且 `ADR-0009` 无需为原生 Flutter App 占用 `28003`**：
   - 现有 `scripts/solid.sh`（`#L701-L1624`）将所有前端抽象为“持有一个 Vite Dev Server 端口与 PID 的 `web_*` 生命周期”，与原生移动 App（依赖模拟器/真机与编译产物，无常驻本地 HTTP 端口）本质不匹配；`solid.sh` 应为 `app` 增设独立的 `app_check` / `app_build`（保持 `start all` 严守仅拉起低内存 `server + admin-web`），并确保 `check all` 在未装 Flutter SDK 的纯后端/Web 开发机上仅输出 `WARN` 而不阻断退出。
   - 原生 Flutter App 通过原生 HTTP 客户端直连 `28100` 后端入口（Android 模拟器 `10.0.2.2:28100` / 真机 `adb reverse` / iOS 模拟器 `127.0.0.1:28100`）；`ADR-0009`（`#L26-L36, L53`）预留的 `28003 ~ 28099` 号段应完整留给未来需要本地 Web Dev Server 的端（如 `portal-web`），原生 App 不应占用 `28003`。
5. **根仓 `e2e/` 与 `ateng-solid-app` 须坚持“协议契约与双态归根仓，UI 交互与真机归子仓”的双层分工**：
   - 根仓 `e2e/` 基于纯 Node 22 + Playwright 浏览器引擎（`e2e/playwright.config.ts#L16-L31`），适合继续通过 `APIRequestContext` + 只读 DB/Redis 探针 + 本地回环离线协议替身验证面向原生 App 的 `/app/**` 增量契约（后端 `PayTradeScene.java#L29` 已预留 `APP`、`ExtMemberIdentity.java#L41` 已预留 `WECHAT_APP`/`APPLE` 渠道）以及单体/Cloud 双态与 `ext=off` 纯内核零回归。
   - Flutter 原生界面交互、状态机、Widget 渲染与设备能力测试应完全收敛在 `ateng-solid-app` 子仓（CI 必跑毫秒级 `flutter test` 单元/Widget 套件 + 按需本地模拟器 `integration_test/` + 仿照 `Spec 11D` 第 6 章沉淀真机人工签收清单），避免向根仓 `e2e/` 引入 Appium/Android Emulator/macOS Runner 等重型异构依赖。

---

## 一、`scripts/customize/` `v1.3 ➔ v1.4` 改造点与 Flutter 脱壳锚点清单

### 1.1 现状文件布局与真实模块分工核实

经逐文件核查 `scripts/customize/`，当前 `v1.3` 引擎共计 **13 个源码文件 + 7 个自动化单测文件**，全部采用零第三方依赖的 Node.js 22+ 原生 ESM 模块（入口薄壳为 `scripts/customize.sh#L1-L34`）：

| 实际源码路径 | 实际承担职责（与行号锚点） | 单仓分发状态（`workspace.sh#L239-L258`） |
| :--- | :--- | :--- |
| `scripts/customize.sh` (`#L1-L34`) | Bash 薄壳入口：校验 Node `>= 22`，缺失时输出 `node:22-alpine` 容器零安装兜底命令 | `CUSTOMIZE_COMMON_FILES`（全子仓同步） |
| `scripts/customize/index.mjs` (`#L1-L1053`) | **CLI 解析 + 上下文探测 + 交互向导 + 主引擎调度 + `--verify` 执行器**（`detectWorkspaceContext#L33-L156`、`parseCliArgs#L158-L286`、`promptInteractive#L344-L462`、`runVerification#L499-L546`、`runCli#L588-L1043`） | `CUSTOMIZE_COMMON_FILES`（全子仓同步） |
| `scripts/customize/schema.mjs` (`#L1-L593`) | Schema `v1.3`（支持 `1.0 ~ 1.3`）校验、旧清单兼容归一化与 `--init-config` 样例生成（`SCHEMA_VERSION#L12`、`validateAndNormalizeInput#L182-L534`、`generateExampleConfig#L541-L593`） | `CUSTOMIZE_COMMON_FILES`（全子仓同步） |
| `scripts/customize/derive.mjs` (`#L1-L432`) | 15+ 确定性工程标识派生、扩展与共享底座裁剪集合计算及 Hex 色阶派生（`slugToSnake#L38-L40`、`deriveIdentity#L227-L432`） | `CUSTOMIZE_COMMON_FILES`（全子仓同步） |
| `scripts/customize/extensions-manifest.mjs` (`#L1-L3681`) | 20 项 `OFFICIAL_EXTENSIONS` 与 4 项 `SHARED_FOUNDATION_ASSETS` 声明式裁剪清单及围栏剥离原语（`member#L2215-L2378`、`mall#L2380-L2509`、`normalizeExtensionsManifest#L2546-L2702`、`pruneFrontendExtensionAssets#L3571-L3681`） | `CUSTOMIZE_COMMON_FILES`（全子仓同步） |
| `scripts/customize/guards.mjs` (`#L1-L525`) | 前置 Git 洁净度、未锁版依赖拦截、底座锚点快照完整性校验与全仓残留扫描（`MP_ANCHORS#L26`、`CODE_AND_BUILD_EXTS#L37-L49`、`TEXT_SCAN_EXTS#L51-L73`、`captureFoundationSnapshot#L327-L388`、`scanResiduals#L456-L525`） | `CUSTOMIZE_COMMON_FILES`（全子仓同步） |
| `scripts/customize/fs-ops.mjs` (`#L1-L603`) | `OpRecorder`（支持 `dryRun` 全内存虚拟视图）、`moveJavaPackageTree#L228-L247`、`safeReplaceWithProtection#L325-L353`、`rewriteSolidConfigYamlBlock#L362-L459`、`applyGitAction#L487-L557`、`cleanupCustomizerTools#L566-L603` | `CUSTOMIZE_COMMON_FILES`（全子仓同步） |
| `scripts/customize/adapters/mp.mjs` (`#L1-L531`) | 第三阶段小程序端适配器范式：扩展裁剪、缓存清理、无图首字母徽标降级、`--mp-appid` 仅写 `.env.local` 零凭据落盘、`LICENSE`/`NOTICE` 保护与下游 AI 文档生成 | 仅同步至 `ateng-solid-mp` |
| `scripts/customize/adapters/root.mjs` (`#L1-L661`) | 根工作区调度：物理删未选端、收敛 `workspace.sh`/`.gitignore`/`deploy/compose`/`solid.sh`/`e2e/`、Monorepo 嵌套 `.git`/`.github`/`.githooks`/重复规约清理与子仓目录重命名 | 根仓独有（动态 `import`） |
| `scripts/customize/templates/downstream-docs.mjs` (`#L1-L902`) | 下游二开态全仓/各子仓 `AGENTS.md`/`README.md`/`CONTEXT-MAP.md`/`llms.txt`/`extension-guide.md`/`issue-tracker.md`、`renderMonorepoCiYaml#L617-L840` 与 `renderMonorepoWorkspaceSh#L848-L902` | `CUSTOMIZE_COMMON_FILES`（全子仓同步） |
| `scripts/customize/templates/runtime-and-deploy.mjs` (`#L1-L3156`) | 按保留形态动态生成裁剪版 `scripts/<slug>.sh`（`renderWorkspaceRuntimeSh#L1328-L1981`）与根 `deploy/compose/*` | 根仓独有（动态 `import`） |
| `scripts/customize/tests/*.test.mjs`（7 文件） | 原生 `node --test` 回归套件（含 `extensions-pruning.test.mjs#L11623-L12020` `REAL-EXT-41`/`REAL-EXT-42` 真实仓拷贝端到端回归） | 根仓独有（挂根仓 CI `#L114`） |

> **附带发现的既有源码隐患**：`scripts/customize/fs-ops.mjs#L588-L593` 的 `cleanupCustomizerTools` 中，单仓分支写为 `id.mpDir`（而 `id` 对象无 `mpDir` 属性，正确值应为 `context.mpDir`，参照上方 `serverFinalDir`/`webFinalDir`/`vbenFinalDir` 的 `#L575, L581, L587`）。当前 `single-mp` 之所以未漏删，仅是因为 `targets` 数组首个元素 `context.rootDir` 恰好等于 `mpDir`（`#L595`）。升级 `v1.4` 新增 `appFinalDir` 时必须修正该笔误并统一读取 `context.mpDir` / `context.appDir`。

---

### 1.2 从 `v1.3 (mpVariant)` 对照推演 `v1.4 (appVariant)` 精确改造点清单

参照第三阶段 `mpVariant` / `single-mp` / `adapters/mp.mjs` / `MP_ANCHORS` 的完整落地路径，将 `ateng-solid-app` 纳入脱壳引擎 `SCHEMA_VERSION = '1.4'` 共涉及 **12 处源码模块 + 1 处运维同步 + 1 份引导 Skill + 回归测试** 的精确改动：

| 源码文件 | 精确行号锚点 | 现行 `v1.3` 实现 | 升级 `v1.4` 所需精确改造 |
| :--- | :--- | :--- | :--- |
| `scripts/customize/schema.mjs` | `#L12-L18` | `SCHEMA_VERSION = '1.3'`、`SUPPORTED_SCHEMA_VERSIONS = ['1.0', '1.1', '1.2', '1.3']`、`VALID_MP_VARIANTS = ['mp', 'none']` | 升级 `SCHEMA_VERSION = '1.4'`、`SUPPORTED_SCHEMA_VERSIONS` 追加 `'1.4'`；新增 `VALID_APP_VARIANTS = ['app', 'none']` |
| `scripts/customize/schema.mjs` | `#L20-L96` | 校验正则含 `SLUG_REGEX`、`JAVA_SEGMENT_REGEX`、`JAVA_KEYWORDS` 等 | 新增 Dart 包名校验正则（`^[a-z][a-z0-9_]*$`）与 Dart 关键字黑名单；新增 Android `applicationId` 与 iOS `PRODUCT_BUNDLE_IDENTIFIER` 合法性校验（详述见 1.4 节） |
| `scripts/customize/schema.mjs` | `#L182-L350` | `validateAndNormalizeInput` 处理 `contextMode`（5 态）、`mpVariant` 显式/隐式推断、全 `none` 校验与单仓强约束 | 新增 `hasApp = Boolean(context.hasApp)`、`single-app` 上下文默认 `serverMode/adminWebVariant/mpVariant='none'` & `appVariant='app'`；对称实现 `appVariant` 显式强校 `member` 与旧清单（`1.0 ~ 1.3`）隐式收敛（`appAutoPrunedWithoutMember`）；全 `none` 判定扩展为四端不可同时为 `none`；`single-server`/`single-admin-web`/`single-admin-web-vben`/`single-mp` 均拦截 `appVariant !== 'none'`；`single-app` 强校 `appVariant === 'app'` 且 `extensions` 包含 `member`（允许 `--extensions member` 单裁商城，禁止 `--extensions none`） |
| `scripts/customize/schema.mjs` | `#L374-L406, L473-L593` | `mpAppTitle`/`mpRepoName`/`mpAppId` 归一化、`normalized` 输出结构与 `generateExampleConfig` | `single-app` 下 `appTitle` 缺省回落 `${brandShortName} 商城` 或 `appDisplayName`；新增 `overrides`：`appRepoName`、`appDartPackage`、`appDisplayName`、`appId`（及/或 `appAndroidId` / `appIosBundleId`）、`appStoragePrefix` 等；`generateExampleConfig` 默认 `appVariant: 'none'` |
| `scripts/customize/derive.mjs` | `#L227-L432` | 派生 `keepMp`、`keepMallInMp`、`hasAnyFrontend`、`mpRepoName`/`mpAppTitle`/`mpStoragePrefix` | 派生 `keepApp = appVariant === 'app'`、`keepMallInApp = isFull ? selectedIdSet.has('mall') : true`、`hasAnyFrontend = hasAnyAdminWeb || keepMp || keepApp`；派生 `appRepoName`（`full`: `overrides.appRepoName \|\| '<artifactPrefix>-app'`；`brand`: `'ateng-solid-app'`）、`appDartPackage`（`snake_case`）、`appDisplayName`（保留 `mall` 为 `${brandShortName} 商城`，单裁为 `${brandShortName}`）、`appAndroidId` / `appIosBundleId`、`appStoragePrefix` |
| `scripts/customize/index.mjs` | `#L33-L156` | `detectWorkspaceContext` 探测 5 种模式（`workspace`、`single-server`、`single-mp`、`single-admin-web`、`single-admin-web-vben`） | 根工作区探测增加 `appSub = path.join(abs, 'ateng-solid-app')` 与 `hasApp` / `appDir`；新增 `single-app` 探测分支（`pubspec.yaml` 存在且含 `flutter:` 依赖或存在 `lib/core/config/brand_config.dart` / `android` / `ios`），由于不依赖 `package.json`，与现有 4 种单仓零碰撞 |
| `scripts/customize/index.mjs` | `#L167-L209, L288-L334, L344-L462` | CLI `flagToKey`、`showHelp()`、`promptInteractive()` | 注册 `--app` / `--app-variant`、`--app-repo-name`、`--app-dart-package`、`--app-title`（或 `--app-display-name`）、`--app-id`（及按需 `--app-android-id` / `--app-ios-bundle-id`）；交互向导追加原生 App 选型问答（默认推荐 `none`；选 `app` 时 `extensions` 默认种子同步升级为 `member,mall`） |
| `scripts/customize/index.mjs` | `#L469-L579, L646-L1042` | `resolveFinalDirs`、`runVerification`、`collectPruningSummary`、`topLevelKeys`、门禁调用、`customizeApp` 调度、Git 动作、报告字段 | 全链补齐 `appDir`/`finalAppDir`/`appVariant`/`keepApp`/`appPassed`；`warnings` 追加 `APP_AUTO_PRUNED_WITHOUT_MEMBER`；`runVerification` 接入 Flutter 验证（或宿主缺 `flutter` 时按决策处理）；`report.stackProfile`/`derivedIdentity`/`verifyReport` 补齐 `app` 字段 |
| `scripts/customize/extensions-manifest.mjs` | `#L14-L60, L2460-L2487, L2565-L2700, L2951-L2985, L3571-L3681` | 仅声明 `server`/`adminWeb`/`adminWebVben`/`mp`/`e2e`/`compose` 资产域 | 新增 `app: { moduleDirs, extraPaths, dartMarkerBlocks, yamlMarkerBlocks, pubspecDependencies }`；在 `mall` 扩展（`#L2380-L2509`）登记 Flutter 商城特征目录（如 `lib/features/mall`、`test/features/mall`）与 Dart 注释围栏（复用 `stripJsMarkerBlocks` 处理 `// === EXT:MALL:START/END ===`）；同步更新 `normalizeExtensionsManifest`、`collectExtensionExclusionPaths`（支持 `'app'` 作用域）与 `pruneFrontendExtensionAssets`（支持 `targetKey = 'app'`） |
| `scripts/customize/guards.mjs` | `#L22-L73, L122-L222, L231-L388, L412-L525` | 底座锚点、前置未锁版检查、快照采集、残留扫描 | 补齐 5 项 Flutter/原生守卫缺口（详述见 1.5 节） |
| `scripts/customize/fs-ops.mjs` | `#L198, L228-L247, L566-L603` | `walkFiles` 默认忽略目录、`moveJavaPackageTree`、`cleanupCustomizerTools` | `walkFiles` 默认忽略目录追加 `.dart_tool`/`build`/`.gradle`/`Pods`/`.symlinks`/`ephemeral`/`DerivedData`；修复 `#L593` `id.mpDir` 笔误并加入 `appFinalDir` 清理 |
| `scripts/customize/adapters/app.mjs` | 新增文件 | 无 | 仿照 `adapters/mp.mjs` 新建 Flutter 独立适配器 `customizeApp(appDir, id, ops, warnings)`（详述见 1.4 节） |
| `scripts/customize/adapters/root.mjs` | `#L83-L189, L358-L370, L445-L661` | 编排 `server`/`admin-web`/`admin-web-vben`/`mp` 裁剪、重命名、`workspace.sh`/`.gitignore`/CI/Monorepo 收敛 | 同步纳入 `appDir`/`keepApp`/`appRepoName`：`!id.keepApp` 物理删 `ateng-solid-app/`；更新 `workspace.sh` `REPOS` 与 `get_repo_adapter_file()`；更新 `.gitignore`（保留则替换 `/ateng-solid-app/` ➔ `/<appRepoName>/`，裁剪或 monorepo 则删除）；`rootReplacements` 追加 `ateng-solid-app`；`monorepo` 清理 `appDir/{.git,.github,.githooks,docs/agents/<dup>}`；末尾执行 `ops.renameDir(appDir, path.join(rootDir, id.appRepoName))` |
| `scripts/customize/templates/downstream-docs.mjs` | `#L14-L35, L43-L440, L582-L902` | 文档模板与 Monorepo CI 仅涵盖 4 端 | 补齐 `keepApp` 文档条目、新增 `renderAppAgentsMd(id)`、`renderMonorepoCiYaml` 追加 `app_changed` + `app-ci`（`subosito/flutter-action` 执行 `flutter analyze && flutter test`）、`renderMonorepoWorkspaceSh` 追加可选 `flutter`/`dart` 巡检 |
| `scripts/customize/templates/runtime-and-deploy.mjs` | `#L11-L131, L1328-L1981` | 裁剪版 `scripts/<slug>.sh` 仅支持 `server`/`admin-web`/`admin-web-vben`/`mp` | 若 `solid.sh` 纳入 `app` 静态巡检/构建目标，需同步在 `renderWorkspaceRuntimeSh` 按 `id.keepApp` 保留或彻底裁净 `APP_DIR` 及 `app_check`/`app_build` 分支；`deploy/compose/*` 维持仅面向 `server` + PC 管理端不变 |

---

### 1.3 隐式旧清单向后兼容、`single-app` 探测与单仓分发契约

1. **隐式旧清单（`1.0 ~ 1.3`）向后兼容矩阵**：
   - 完全对称复用 `schema.mjs#L260-L305` 对 `mpVariant` 已经验证成熟的收敛逻辑：
     - **显式 `--app app`（或清单显式 `appVariant: 'app'`）**：当 `serverMode !== 'none'` 且 `extensions` 未包含 `member` 时，直接前置校验报错（防止生成调用 `/app/**` 全 `404` 的无效工程）；
     - **未显式传 `appVariant`（含 `1.0 ~ 1.3` 旧清单及非交互缺省）**：
       - 工作区不存在 `ateng-solid-app/` ➔ 归一为 `'none'`；
       - 工作区存在 `ateng-solid-app/` 且（`serverMode === 'none'` 或 `extensions` 含 `member`，含缺省 `'all'`）➔ 默认 `'app'` 防误删；
       - 工作区存在 `ateng-solid-app/`、`serverMode !== 'none'` 且显式排除了 `member`（如旧清单 `extensions: 'none'` 或 `extensions: 'file'`）➔ 自动收敛为 `'none'`（物理移除 `ateng-solid-app/`）并记录告警 `APP_AUTO_PRUNED_WITHOUT_MEMBER`，确保既有 `REAL-EXT-1 ~ 41` 回归与旧版 `v1.0 ~ v1.3` 清单零破坏。
2. **`single-app` 探测顺位与单仓校验**：
   - 在 `index.mjs#L33-L156` 的 `detectWorkspaceContext(cwd)` 中，`single-app` 依靠 `fs.existsSync(path.join(abs, 'pubspec.yaml'))` 且（`pubspec.yaml` 包含 `sdk: flutter` 或存在 `lib/`）判定，与 `pom.xml`（`single-server`）及 `package.json`（`single-mp`/`single-admin-web`/`single-admin-web-vben`）完全正交，无顺序抢占风险。
   - `single-app` 强校验规则对齐 `single-mp`（`schema.mjs#L336-L349`）：`serverMode`、`adminWebVariant`、`mpVariant` 均须为 `'none'`，`appVariant` 必须为 `'app'`，`extensions` 必须包含 `member`（允许 `--extensions member` 单裁商城保留纯会员 App，禁止 `--extensions none`）。
3. **单仓分发与纯 Flutter 宿主机执行契约**：
   - `scripts/workspace.sh#L239-L258` 将 `CUSTOMIZE_COMMON_FILES`（8 份公共文件，含 `scripts/customize.sh`）与 `scripts/customize/adapters/app.mjs` 单向同步至 `ateng-solid-app/scripts/`。
   - 同步落盘的 `ateng-solid-app/scripts/customize.sh`（源自 `scripts/customize.sh#L19-L32`）已自带宿主机无 Node.js 22+ 时的容器零安装兜底提示（`docker run --rm -v "$PWD:/work" -w /work node:22-alpine node scripts/customize/index.mjs ...`），对只装了 Flutter/Xcode/Android Studio 的纯移动开发机开箱友好。
   - **子仓静态分析与 CI 豁免（对齐 `ateng-solid-mp` 先例）**：由于 `scripts/customize/` 公共文件包含跨端底座保护模式（如 `@atengk/*`、`ateng-boot`、`ateng-solid-*`），`ateng-solid-app` 建仓时须仿照 `ateng-solid-mp/eslint.config.mjs#L22` 与 `ateng-solid-mp/.github/workflows/ci.yml#L84`，在 `analysis_options.yaml` 排除 `scripts/customize/**`（Dart Analyzer 默认只扫 `.dart` 但仍建议显式忽略构建/脚本杂项）并在子仓生态边界 `grep` 扫描命令中增加 `--exclude-dir=customize`。

---

### 1.4 Flutter 工程白标脱壳全部标识锚点与三域字符集风险盘点

#### 1.4.1 核心冲突：Dart `snake_case` × Android `applicationId` × iOS `PRODUCT_BUNDLE_IDENTIFIER` 三域字符集矩阵

这是本次 `v1.4` 升级相较 `v1.3`（纯 npm/Vite 生态）最本质、最容易埋坑的工程差异：

| 标识域 | 载体文件 | 平台硬性格式规范 | 与 `projectSlug`（`acme-erp`）及 `javaPackage`（`com.acme.erp`）的兼容性分析 | 风险评级 |
| :--- | :--- | :--- | :--- | :---: |
| **仓库目录名** (`appRepoName`) | 目录名、CI、`.cliff.toml`、`README.md` | `kebab-case`，`SLUG_REGEX`（`schema.mjs#L20`：`^[a-z][a-z0-9-]{1,30}[a-z0-9]$`） | `<artifactPrefix>-app`（如 `acme-erp-app`），天然兼容 | 低 |
| **Dart Package 名** (`appDartPackage`) | `pubspec.yaml` `name:`、全仓 `package:<pkg>/...` 导入 | **严格 `snake_case`**（`^[a-z_][a-z0-9_]*$`，推荐小写字母开头 `^[a-z][a-z0-9_]*$`），**严禁连字符 `-`、严禁大写、严禁 Dart 保留关键字**（如 `class`/`default`/`switch`/`var`/`is`/`in`/`super`/`enum`/`async`/`await`/`factory` 等） | `slugToSnake(projectSlug) + '_app'`（如 `acme_erp_app`）天然带 `_app` 后缀可规避关键字冲突；但若允许 `--app-dart-package` 自定义覆写，必须同时做正则与 Dart 关键字黑名单校验 | **高** |
| **Android `namespace` & `applicationId`** | `android/app/build.gradle.kts`（或 `build.gradle`）、`MainActivity.kt` `package` 与源码目录路径 | 至少 2 段点分；每段须以字母开头，仅允许 **`[a-zA-Z0-9_]`**，**严禁连字符 `-`**，严禁 Java/Kotlin 关键字 | 若 `javaPackage` 存在（如 `com.acme.erp`），因已通过 `validateJavaPackage`（`schema.mjs#L129-L157`），天然合法；但当 `serverMode=none` 或 `single-app` 未传 `javaPackage` 时，不可直接拼 `projectSlug`（含 `-` 会致 Gradle 构建失败） | **高** |
| **iOS `PRODUCT_BUNDLE_IDENTIFIER`** | `ios/Runner.xcodeproj/project.pbxproj`（Debug/Release/Profile + `RunnerTests`）、`Info.plist` / 签名配置 | Reverse-DNS UTI 格式；每段仅允许 **`[a-zA-Z0-9-]`**；**Apple Developer Portal / App Store Connect 明确拒绝含下划线 `_` 的 Bundle ID** | **高危互斥点**：若直接复用含下划线的 `javaPackage`（如 `com.acme.acme_erp`）或 `slugToSnake` 派生结果写入 iOS `PRODUCT_BUNDLE_IDENTIFIER`，本地模拟器可能勉强运行，但**归档上传 TestFlight / App Store Connect 时会被强制拒绝**！ | **极高** |

> **关键设计结论**：Android（禁 `-`、许 `_`）与 iOS（许 `-`、App Store 禁 `_`）的允许字符集交集为 **纯小写字母与数字（`^[a-z][a-z0-9]*$`）**。若 `javaPackage` 含下划线或 `projectSlug` 含连字符，统一派生必须做字符收敛（例如将 `_`/`-` 移除或按点分段，如 `acme-erp` ➔ `com.example.acmeerp` 或由 `javaPackage` 的 `_` 在 iOS 侧转为 `-`），且最好同时支持双端独立覆写（`appAndroidId` / `appIosBundleId`）与校验拦截。

#### 1.4.2 Flutter 工程分域脱壳锚点全清单

| 分域 | 目标文件（相对 `ateng-solid-app/`） | 精准脱壳改写点 | 关键边界与风险提示 |
| :--- | :--- | :--- | :--- |
| **Dart 包与导入** | `pubspec.yaml` | `name: ateng_solid_app` ➔ `name: <appDartPackage>`；`description:` 同步改写品牌描述 | 严禁误伤 `dependencies`/`dev_dependencies` 中的第三方包名及版本锁；同步核查 `pubspec.yaml` 中是否有本地 `path: ../` 联调依赖 |
| **Dart 全仓导入** | `lib/**/*.dart`、`test/**/*.dart`、`integration_test/**/*.dart` | `package:ateng_solid_app/` ➔ `package:<appDartPackage>/`（覆盖 `import`/`export`/`part` 等引用） | 须确保**不误改** `package:flutter/`、`package:dio/`、`package:go_router/` 等第三方包；若项目启用了 `build_runner` 生成的 `*.g.dart` / `*.freezed.dart`，必须核查生成文件是否含 `package:ateng_solid_app/` 或仅使用相对 `part of` 引用（若包含绝对包导入则必须一并替换，否则无 Flutter SDK 环境下无法直接编译） |
| **Android Gradle** | `android/app/build.gradle.kts`（Flutter 3.29+ 默认）或 `android/app/build.gradle` | `namespace = "io.github.atengk.solid.app"` ➔ `<appAndroidId>`；`applicationId = "io.github.atengk.solid.app"` ➔ `<appAndroidId>` | 需同时兼容 Kotlin DSL（`namespace = "..."`）与 Groovy DSL（`namespace "..."`）；`applicationId` 与 `namespace` 均不可含 `-` |
| **Android 入口与目录** | `android/app/src/main/kotlin/<old_pkg_slash>/MainActivity.kt`（及 `android/app/src/debug`、`profile`、`test` 若存在） | 修改顶部 `package io.github.atengk.solid.app` ➔ `package <appAndroidId>`，并**物理迁移目录树**至 `android/app/src/main/kotlin/<new_pkg_slash>/MainActivity.kt` 并清理变空的 `io/github/atengk/...` 父目录 | 可直接复用 `fs-ops.mjs#L228-L247` `moveJavaPackageTree`；**硬约束**：`AndroidManifest.xml` 中 `android:name=".MainActivity"` 相对 `namespace` 解析，若 `namespace` 与 `MainActivity.kt` 包名失配将直接导致 Android 启动崩溃（`ClassNotFoundException`） |
| **Android 应用名与权限清单** | `android/app/src/main/AndroidManifest.xml`（及可选 `android/app/src/main/res/values/strings.xml`） | `android:label="Ateng Solid"`（或 `@string/app_name`）➔ `<appDisplayName>`；若存在 Deep Link `android:scheme="atengsolid"` 同步改写为 `<projectSlug>` 合规 scheme | 不可改动 `io.flutter.embedding.*` 引擎元信息与 `androidx.*` 类名 |
| **iOS Xcode 工程** | `ios/Runner.xcodeproj/project.pbxproj` | 替换全部 `PRODUCT_BUNDLE_IDENTIFIER = io.github.atengk.solid.app;` ➔ `<appIosBundleId>`，同步替换 `RunnerTests` 目标的 `PRODUCT_BUNDLE_IDENTIFIER = io.github.atengk.solid.app.RunnerTests;` ➔ `<appIosBundleId>.RunnerTests` | `project.pbxproj` 中同一键会在 `Debug`/`Release`/`Profile` × `Runner`/`RunnerTests` 出现 **6 处以上**；须按精确前缀替换（避免误伤第三方扩展或 Pod 配置），且严格禁止写入带 `_` 的 ID |
| **iOS Info.plist** | `ios/Runner/Info.plist` | 更新 `CFBundleDisplayName` 与 `CFBundleName` 下的 `<string>...</string>` ➔ `<appDisplayName>`（及 `<brandShortName>`）；若配置了自定义 `CFBundleURLSchemes` 同步改写 | `CFBundleName` 过长或含特殊字符可能影响旧版工具链，建议取短名 `brandShortName` 或 `appDisplayName`；严禁破坏 XML 转义（复用 `escapeXml`） |
| **品牌单一真源** | `lib/core/config/brand_config.dart`（规划路径） | 替换 `shortName`、`appTitle`（`<appDisplayName>`）、`storagePrefix`（`full`: `<storagePrefix>_app` 或 `<storagePrefix>-app`；`brand`: 保持原厂）、`markMode`（有自定义 Logo 切 `custom`，无图切 `monogram`）、`primaryColor`（`Color(0xFF<RRGGBB>)`）及 Light/Dark 派生色阶 | 注意 Dart 十六进制色值格式为 **`0xFF` + 6 位大写 Hex**（如 `Color(0xFF0F766E)`），与 Web CSS `#0f766e` 不同，须在 `adapters/app.mjs` 做专用格式转换 |
| **原生图标与闪屏** | `assets/brand/`（源图）及 Android `mipmap-*` / iOS `AppIcon.appiconset` / `LaunchImage` | 源图替换（`--logo` 拷贝至 `assets/brand/`）或无图降级（Dart 首字母几何徽标）；原生多分辨率位图由下游按需执行生成器刷新或约定边界 | 零依赖 Node 引擎不内置图像光栅化缩放库（无 `sharp`/`canvas`），因此原生 Android/iOS 多尺寸位图无法由纯 Node 实时缩放重绘（列为第三章核心 Grilling 决策点） |
| **本地隐私配置与治理文档** | `.env.local` / `config/dart_defines.local.json`（被 `.gitignore` 忽略）、`.github/`、`.cliff.toml`、`SECURITY.md`、`CONTRIBUTING.md`、`AGENTS.md`、`README.md`、`CONTEXT.md`、`llms.txt`、`docs/agents/*` | 保护 `LICENSE` / `NOTICE` 与本地忽略的密钥/签名配置（如 `android/key.properties`、`android/local.properties`、`dart_defines.local.json`）；`full` 模式下将 AI 治理文档切换为下游二开态 | 对齐 `adapters/mp.mjs#L428-L530` 完整范式 |

---

### 1.5 `EXT:MALL` 裁剪与 `guards.mjs` 双红线守卫的 5 项必补缺口

#### 1.5.1 Flutter 侧 `EXT:MALL` 声明式裁剪接缝

参照 `extensions-manifest.mjs#L2460-L2487` 对 `mp` 的裁剪模型，在 `OFFICIAL_EXTENSIONS` 的 `mall` 项新增 `app` 资产域：
- **整目录删除（`app.moduleDirs`）**：`['lib/features/mall', 'test/features/mall']`（确保商城 API、Model、Provider、页面与商城单测物理净除）；
- **附带文件删除（`app.extraPaths`）**：商城专属路由、公共组件或测试夹具文件（如 `lib/app/router/mall_routes.dart`、`test/fixtures/mall_fixtures.dart`）；
- **Dart 注释围栏剥离（`app.dartMarkerBlocks`）**：在宿主文件（如路由装配 `lib/app/router/app_router.dart`、底栏导航配置 `lib/app/shell/tabbar_config.dart`、首页与个人中心商城入口、启动初始化注册处）统一使用既有标准注释围栏：
  ```dart
  // === EXT:MALL:START ===
  ...
  // === EXT:MALL:END ===
  ```
  该语法与 `extensions-manifest.mjs#L3143-L3156` 既有 `stripJsMarkerBlocks` 的正则 `^[ \t]*\/\/\s*===\s*EXT:${idRe}:START\s*===...` **100% 原生兼容**，零需新写正则解析器，仅需在 `pruneFrontendExtensionAssets`（`#L3571-L3681`）将 `dartMarkerBlocks` 并入 `jsMarkersByFile` 管道执行即可；
- **可选 `pubspec.yaml` 依赖清理**：若商城引入仅商城独占的 Dart 包（首期精简商城通常零独占三方包），可在 `app.pubspecDependencies` 预留字段或使用行级 YAML 清理函数。

#### 1.5.2 `guards.mjs` 与 `fs-ops.mjs` 面向 Flutter 的 5 项硬缺口

经逐行核查 `scripts/customize/guards.mjs` 与 `scripts/customize/fs-ops.mjs`，当前双红线守卫无法直接覆盖 Flutter 工程，存在以下 5 处精确缺口必须补齐：

1. **底座快照源码扩展名缺失（`guards.mjs#L37-L49`）**：
   - 现状 `CODE_AND_BUILD_EXTS` 仅包含 `.java/.xml/.yml/.yaml/.sql/.ts/.vue/.css/.scss/.html/.json`，**缺少 `.dart`**（以及按需 `.kts`/`.gradle`）。
   - 影响：若 `APP_ANCHORS` 包含 `package:flutter/`、`package:flutter_riverpod/`、`package:go_router/`、`package:dio/` 等 Dart 导入锚点，仅靠 `pubspec.yaml`（`.yaml`）仅能统计到声明频次 1 次，漏扫全部 `lib/**/*.dart` 引用完整性。须将 `.dart` 加入 `CODE_AND_BUILD_EXTS`。
2. **底座快照预剥离未覆盖 `.dart`（`guards.mjs#L231-L262`）**：
   - 现状 `stripExtensionAnchors` 仅对 `.java/.js/.mjs/.ts/.mts/.jsx/.tsx/.vue` 调用 `stripJsMarkerBlocks`（`#L241-L251`），**未包含 `.dart`**。
   - 影响：单裁 `mall` 时，宿主 `.dart` 文件中 `// === EXT:MALL:START/END ===` 围栏内的 `package:flutter/` 等引用在改造前快照中未被预剥离，导致改造后快照频次下降，直接触发 `verifyFoundationIntegrity` 误报失败！必须将 `.dart` 并入 `#L241-L251` 分支。
3. **残留扫描扩展名盲区（`guards.mjs#L51-L73`）**：
   - 现状 `TEXT_SCAN_EXTS` **缺少 `.dart`、`.kt`、`.kts`、`.gradle`、`.plist`、`.pbxproj`、`.swift`、`.xcconfig`、`.arb`、`.entitlements`**。
   - 影响：`scanResiduals`（`#L456-L525`）在 `full` 模式下将完全漏检 Dart 源码里的 `package:ateng_solid_app/`、`solid_app`、Android `build.gradle.kts` / `MainActivity.kt` 里的 `io.github.atengk.solid.app`，以及 iOS `project.pbxproj` / `Info.plist` 里的 `Ateng Solid` / `io.github.atengk.solid.app` 残留！须将上述原生与 Dart 文本扩展名全部纳入 `TEXT_SCAN_EXTS`；并在 `shouldScanTextFile`（`#L412-L446`）显式豁免本地签名/构建生成文件（`pubspec.lock`、`Podfile.lock`、`local.properties`、`key.properties`、`dart_defines.local.json`、`GeneratedPluginRegistrant.*`）。
4. **忽略构建缓存目录缺失（`guards.mjs#L272-L284, L458-L470` 与 `fs-ops.mjs#L198`）**：
   - 现状 `ignoreDirs` 仅覆盖 Maven/Node 生态（`.git`/`node_modules`/`target`/`dist`/`.yalc`/`.idea`/`.turbo` 等），**缺少 Flutter/Android/iOS 构建与依赖缓存目录**：`.dart_tool`、`build`、`.gradle`、`Pods`、`.symlinks`、`ephemeral`、`DerivedData`、`.fvm`、`coverage`。
   - 影响：一旦本地跑过 `flutter pub get` 或 `flutter build`，`build/` 与 `.dart_tool/` 内生成的构建中间文件会大量命中旧包名残留，且 `ios/Pods` 与 `android/.gradle` 会严重拖慢全仓文件遍历。
5. **底座锚点、残留正则与未锁版检查补齐（`guards.mjs#L22-L33, L122-L222, L473-L490`）**：
   - 新增 `APP_ANCHORS`（例如 `['sdk: flutter', 'flutter_riverpod', 'go_router', 'dio']`，最终列表以蓝图选型锁定为准）并纳入 `ALL_FOUNDATION_ANCHORS` 与 `captureFoundationSnapshot({ appDir, keepApp })`；
   - `scanResiduals` `fullChecks` 追加 `/(?<![-a-zA-Z0-9_])solid[-_]app(?![a-zA-Z0-9_])/g` 与 `/\bateng_solid_app\b/g`（精准防漏）；
   - `checkPrereleaseFoundation` 增加 `keepApp && targets.appDir` 分支：扫描 `pubspec.yaml` 中是否存在 `path: ../` 或本地相对路径依赖（对应 npm 的 `file:../` / `.yalc` 语义）。

---

## 二、`workspace.sh` / `solid.sh`、`ADR-0009` 端口与 `e2e/` 协同分工评估

### 2.1 `scripts/workspace.sh` 接入 `ateng-solid-app` 精确改动面

核查 `scripts/workspace.sh`（共 553 行），其多仓治理完全由顶部 `REPOS` 数组驱动，接入 `ateng-solid-app` 改动极小且高度内聚：

| 位置锚点 | 当前内容 | 接入 `ateng-solid-app` 改动说明 |
| :--- | :--- | :--- |
| `scripts/workspace.sh#L34-L39` | `REPOS` 含 4 仓：`server`、`admin-web`、`admin-web-vben`、`mp` | 追加 `"ateng-solid-app\|https://github.com/atengk/ateng-solid-app.git"` |
| `scripts/workspace.sh#L132-L161` | `check_toolchain` 仅巡检 Java 21 / Maven / Node 22+ / pnpm | 当 `[[ -d "$ROOT_DIR/ateng-solid-app/.git" ]]`（或按需）时增加可选 `flutter` / `dart` 版本检测；**未安装时仅 `log_warn` 不报错**，确保纯后端/Web 开发者 `workspace.sh init` 零阻断 |
| `scripts/workspace.sh#L163-L236` | `sync_rules` 与 `check_rules` 遍历 `REPOS` 同步/校验 4 份公共规约 | **零代码改动自动生效**（将根仓 `docs/agents/{contracts,foundation-first-gate,coding-standards,documentation-specification}.md` 单向同步至 `ateng-solid-app/docs/agents/`） |
| `scripts/workspace.sh#L250-L258` | `get_repo_adapter_file()` 映射 4 仓适配器 | 追加 `ateng-solid-app) printf '%s\n' "scripts/customize/adapters/app.mjs" ;;`（在 `adapters/app.mjs` 落盘后启用；未落盘前默认走 `*) ""` 自动跳过，不会破坏 `check-tools`） |
| `scripts/workspace.sh#L260-L496` | `sync_tools`、`check_tools`、`cmd_status`、`cmd_init`、`cmd_sync`、`cmd_checkout` | **零代码改动自动复用 `REPOS` 矩阵** |
| `.gitignore#L5` | 已预埋 `/ateng-solid-app/` | **现成可用，零改动** |
| `.github/workflows/ci.yml#L103, L113` | `workspace.sh check-rules --allow-missing` 与 `check-tools --allow-missing` | **零改动自动兼容**（根仓独立跑 CI 未检出子仓时由 `--allow-missing` 安全跳过） |

> **附带发现的文档小漂移**：[`scripts/README.md`](../../../scripts/README.md) 第 `#L32, L52, L69, L106-L113, L149, L247` 仍停留在 `v1.2` 与 3 子仓描述（未同步第三阶段 `mp` 与 `v1.3`），建议在第四阶段文档收口时一并拉平。

---

### 2.2 `scripts/solid.sh` 现状核查与纳入 `app` 目标评估

核查 `scripts/solid.sh`（共 3733 行），当前对 `server`、`admin-web`、`admin-web-vben`、`mp` 的处理模式高度依赖“本地常驻端口进程”抽象：

1. **现行处理模式源码实况**：
   - **路径与端口映射**（`#L31-L36, L701-L797`）：`admin-web`（`28000`）、`admin-web-vben`（`28001`）、`mp`（`28002`）全部共用 `web_dir_for` / `web_default_port_for` / `web_start` / `web_stop` / `web_status` / `web_logs` / `web_build` / `web_check`（`#L966-L1329`），前置强校验 `package.json`、`node >= 22`、`pnpm`、`node_modules` 与 Vite 端口监听。
   - **低内存默认启停约定**（`#L129, L1476-L1496, L1501-L1522, L1578-L1590`）：
     - `start all` / `build all` 默认仅启动/构建 `server` + `$OPT_WEB_VARIANT`（缺省 `admin-web`，可 `--web vben` 切换），**不会默认启动或构建 `mp`**（仅当显式 `solid.sh start mp` / `build mp` 或 E2E `--suite mp` 时按需拉起）；
     - `stop all` 仅在 `$PID_DIR/mp.pid` 存在时补停 `mp`（`#L1508-L1510`）；
     - `status all` / `check all` 在 `$MP_DIR` 目录存在时顺带展示状态或巡检（`#L1550-L1552, L1610-L1612`）。
2. **原生 Flutter App (`app`) 纳入 `solid.sh` 的语义差异与建议方案**：
   - **为什么绝不能把 `app` 塞进 `web_*` 函数族**：Flutter 原生 App 没有 `package.json`、不使用 Node/pnpm、不启动本地 Vite HTTP 端口监听，也不存在 `nohup` 后台守护态与 `PID_DIR/app.pid` 端口探活语义（`flutter run` 是交互式绑定模拟器/真机的前台热重载会话）。
   - **推荐引入独立轻量函数族 `app_*`（最小侵入、清晰边界）**：
     - 在顶部新增 `APP_DIR="$ROOT_DIR/ateng-solid-app"`，在 `normalize_target`（`#L3465-L3474`）与 `parse_args`（`#L3527`）注册 `app|flutter` 别名；
     - **`check app`**（`app_check`）：检查 `$APP_DIR/pubspec.yaml`、`flutter --version`、`dart --version`、`.dart_tool/package_config.json`（依赖是否已 `flutter pub get`）与本地配置文件（如 `config/dart_defines.local.json`）；在 **`check all`** 中，若 `$APP_DIR` 存在但宿主机未安装 Flutter SDK，应**仅输出 `WARN` 提示跳过而不置 `check_ok=false`**，防止拖垮纯 Java/Vue 开发者的 `solid.sh check`；
     - **`build app`**（`app_build`）：进入 `$APP_DIR` 执行质量门禁与构建——当传 `--with-tests` 时执行 `flutter pub get && flutter analyze && flutter test`（及可选平台构建），默认执行 `flutter analyze && flutter test` 或指定目标产物构建（具体默认构建产物如 `apk --debug` 还是静态检查+单测由 Grilling 拍板）；**`build all` 保持不变，不自动拉起 Flutter 构建**；
     - **`start app` / `stop app` / `restart app` / `logs app` / `test app`**：显式给出友好中文引导并拒绝（如提示原生 App 需绑定模拟器/真机，请在 `ateng-solid-app` 目录使用 `flutter run` 或 IDE 运行调试，以及 `flutter test` 运行客户端测试），严禁伪造无意义的后台 PID 生命周期；
     - **`status all` / `status app`**：仅输出 `ateng-solid-app` 检出状态、Flutter 工具链就绪摘要与建议调试后端地址（`http://127.0.0.1:28100` / Android 模拟器 `http://10.0.2.2:28100`），不显示虚假端口占用；
     - **`start all` / `stop all` / `restart all`**：**100% 保持现行低内存默认约定（仅拉起 `server + admin-web`）**。
   - **联动同步**：`scripts/customize/templates/runtime-and-deploy.mjs`（`renderWorkspaceRuntimeSh` `#L1328-L1981`）须按 `id.keepApp` 对称生成或裁净 `APP_DIR` 与 `app_*` 分支；`deploy/compose/` 维持 `ADR-0013` 边界不变（原生 App 通过应用商店/APK/IPA 分发，无 Docker 镜像服务）。

---

### 2.3 `ADR-0009` 端口矩阵评估（`28003` 是否占用）

核查 [`docs/adr/0009-unified-low-conflict-port-scheme.md`](../../adr/0009-unified-low-conflict-port-scheme.md)（`#L26-L36, L52-L53`）：
- 当前已分配前端口：`28000`（`admin-web`）、`28001`（`admin-web-vben`）、`28002`（`ateng-solid-mp` H5 开发预览与 E2E 载体）；
- 剩余未来前端预留号段：`28003 ~ 28099`；
- 后端入口统一端口：`28100`（单体 `bootstrap` 与 Cloud `gateway` 对称复用），微服务内部壳 `28101`（`cloud-auth`）、`28102`（`cloud-system`）。

**评估结论：若 `ateng-solid-app` 定位为原生移动端（iOS / Android），不应占用 `28003` 端口**：
1. 原生 Flutter App 在本地联调与真机调试时不启动本地 Web Dev Server，而是通过原生 HTTP 客户端（Dio）直接访问后端 `28100` 入口：
   - iOS 模拟器：`http://127.0.0.1:28100`
   - Android 模拟器：`http://10.0.2.2:28100`（宿主机回环映射地址）
   - Android 真机 USB 调试：`adb reverse tcp:28100 tcp:28100` 后直连 `http://127.0.0.1:28100`
   - 局域网真机：经本地忽略的 `dart_defines.local.json` 配置 `API_BASE_URL=http://<LAN_IP>:28100`
2. 原生 App 不存在浏览器同源限制（CORS），亦无需改写后端 `application-dev.yml` 的 `SOLID_DEV_WEB_PORT` 白名单（`ADR-0009#L43`）。
3. 将 `28003 ~ 28099` 完整留给后续真正需要本地 HTTP Dev Server 的 Web 端（如 `ateng-solid-portal-web`），可避免空占号段与文档语义混乱；仅需在 `ADR-0009` 第 3 节追加一条演进注记，明确 `ateng-solid-app`（原生 iOS/Android）复用 `28100` 后端入口、不消耗 `28003 ~ 28099` 号段。（例外前提：仅当 Grilling 明确要求启用 Flutter Web 预览或浏览器 E2E 载体时，才需另行分配 `28003`。）

---

### 2.4 根仓 `e2e/` 与 `ateng-solid-app` 子仓测试协同分工边界

核查根仓 `e2e/` 一手源码（`e2e/README.md`、`e2e/CONTEXT.md`、`e2e/playwright.config.ts#L16-L57`、`e2e/src/core/config.ts#L18-L45`、`e2e/src/core/orchestration.ts#L12-L39, L556-L595`、`e2e/src/fixtures/test-fixtures.ts#L18-L39, L151-L201`、`e2e/tests/e2e/ext-member.spec.ts#L50-L65`、`e2e/tests/e2e/ext-mall.spec.ts#L50-L65`）与后端 `/app/**` 预留契约：

1. **为什么第三阶段 `mp` 能进根仓 Playwright，而第四阶段原生 `app` 不宜强塞进 Playwright**：
   - `ateng-solid-mp` 天生具备 `build:h5` / `dev:h5`（端口 `28002`），可被 Playwright 在同一浏览器进程中通过 `createMpPage`（`390×844` 手机视口 + `isMobile: true` + `hasTouch: true`）直接渲染并串联 PC 双管理端操作（`test-fixtures.ts#L151-L201`）。
   - Flutter 原生 App 渲染于 Skia/Impeller 原生画布而非 DOM，无法被 Playwright 驱动；若在根仓 `e2e/` 引入 Appium / Patrol / Android Emulator / macOS iOS Simulator，会彻底打破 `ADR-0011`“纯 Node 22 + Playwright 单引擎、跨 Windows/Linux CI 轻量化运行”的核心决策，并引入高昂的环境维护成本。
2. **后端 `/app/**` 已为原生 App 预留的契约基础（可直接由根仓 `e2e/` 黑盒验证）**：
   - 认证与会话：`ateng-solid-server/ateng-solid-ext-member-auth/.../MemberAuthController.java#L56-L246` 已开放 `/app/auth/{boot-config,tenants,wx-mp/login,sms/send,sms/login,mock/login,logout}`，使用 `satoken-app` 请求头与无感 `X-Tenant-Id`；`SmsMemberLoginCommand.java#L39` 与 `MemberLoginResultDTO.java#L62` 已支持 `deviceType` 字段，`ExtMemberIdentity.java#L41` 与 `MemberIdentityDTO.java#L43` 已预留 `WECHAT_APP` / `APPLE` 渠道建模。
   - 支付交易：`ateng-solid-server/ateng-solid-common/.../spi/pay/PayTradeScene.java#L29` 与 `MockPayChannelExecutor.java#L70`、`MallOrderPayRequest.java#L33` 均已原生支持 `PayTradeScene.APP` 交易场景。
3. **推荐双层协同分工矩阵（零重叠、零跨仓源码耦合）**：

| 验证维度 | 归属位置 | 运行引擎与环境前置 | 覆盖内容与守卫职责 | CI 定位 |
| :--- | :--- | :--- | :--- | :--- |
| **后端 `/app/**` App 专属增量契约 + 双轨管理端配置 + 单体/Cloud 双态等效 + DB/Redis 只读核验** | 根仓 `e2e/`（复用现有 `ExtMemberAppApiClient` / `ExtMallAppApiClient` + `APIRequestContext`） | Node 22 + Playwright + 本地回环 `node:http` 离线协议替身（零模拟器、零外网） | ① 验证 `PayTradeScene.APP` 下单、沙箱支付回调与售后闭环；② 验证原生 App 专属 `deviceType`（如 `APP-IOS` / `APP-ANDROID`）多端会话并发/踢线与安全头；③ 若后端为 App 新增渠道（如微信 App 登录 / Apple ID / 客户端配置或版本更新端点），在根仓 `e2e/` 补齐离线协议替身、双轨管理端运营配置、单体/Cloud 网关零信任 `403`/匿名 `401` 与 `ext=off` 纯内核零回归 | `typecheck` + `test:unit` 挂根仓 CI；Playwright 实跑作为按需/发版前回归（`solid.sh test`） |
| **Flutter 客户端业务状态、协议解码与全页 UI 交互** | `ateng-solid-app` 子仓（`test/`） | 纯 Dart / Flutter SDK（无模拟器、秒级离线） | ① 单元测试：Dio 拦截器（`satoken-app`、`X-Tenant-Id`、`101005` 停用门店熔断、`401` 游客回跳）、雪花 `String` ID 与 `BigDecimal` 金额格式化、单活切店清态、路由守卫；② Widget 测试：Mock HTTP 响应验证 4/2 Tab 动态切换（`mallEnabled`）、游客浏览/登录回跳、SKU 规格选择、购物车、结构化详情块（零 HTML 注入）、无图首字母徽标降级（`BrandConfig` 动态断言） | **子仓 CI 必跑门禁**（`flutter analyze && flutter test`，纯 Linux `ubuntu-latest` 毫秒/秒级稳定执行） |
| **Flutter 客户端真机/模拟器端到端联调与原生宿主能力** | `ateng-solid-app` 子仓（`integration_test/` + 人工签收清单） | 本地 Android 模拟器 / iOS 模拟器 / 真机 + 本机 `28100` 后端 | ① 按需运行 `flutter test integration_test/` 对接本地 `28100` 单体/Cloud 后端冒烟；② 仿照 [`phase3-spec11d-e2e-and-customize.md`](../phase3-spec11d-e2e-and-customize.md) 第 6 章沉淀真机人工签收清单（安全存储 Keychain/Keystore、深链拉起、真实微信/支付宝 App SDK 支付、键盘避让与全面屏安全区） | 按需本地执行 + 发版前人工签收（不阻塞常规自动化 CI） |

---

## 三、留待下游 Grilling 拍板的关键决策点

以下 9 项关键分叉直接牵动蓝图定调、`SCHEMA_VERSION = '1.4'` 契约冻结与工具链改造边界，建议在下游 Grilling 阶段逐项明确拍板：

1. **Android `applicationId` 与 iOS `PRODUCT_BUNDLE_IDENTIFIER` 字符集互斥解法**：
   - **冲突事实**：Android 严禁连字符 `-`（允许 `_`），iOS App Store Connect 严禁下划线 `_`（允许 `-`）。
   - **备选路径**：
     - **纯字母数字紧凑默认 + 双端独立可选覆写**：提供统一 `--app-id`（默认优先复用去下划线后的 `javaPackage`，无 `javaPackage` 时派生 `com.example.<compactSlug>`，每段仅 `[a-z0-9]` 双端天然通用），同时开放 `--app-android-id` 与 `--app-ios-bundle-id` 独立覆写，并在 `schema.mjs` 分别硬校验 Android 禁 `-`、iOS 禁 `_`。
     - **单字段严苛交集约束**：仅暴露单一 `--app-id`，强制要求每段仅含 `[a-z0-9]`（同时禁 `-` 与 `_`），放弃单端差异化包名支持。
   - **推荐倾向**：优先采用“纯字母数字紧凑默认 + 双端独立可选覆写”，既保 95% 场景零配置直出双端合规 ID，又兼容企业既有 Android/iOS 包名不一致的真实存量诉求。

2. **无后端（`serverMode=none`）或 `single-app` 脱壳时的默认应用 ID 来源**：
   - **冲突事实**：`single-app` 或纯移动端场景无必填 `javaPackage`，若省略应用 ID 需决定回落或强制输入。
   - **备选路径**：
     - **强校验必填 `--app-id`**：`full` 模式且保留 `app` 且无 `javaPackage` 时要求显式提供 `--app-id`，避免下游误把 `com.example.*` 带入应用商店构建；
     - **回落 `com.example.<compactSlug>` + 显式告警**：允许零参数快速脱壳并在 `report.warnings` 输出 `APP_ID_DEFAULT_EXAMPLE_DOMAIN` 警示。
   - **推荐倾向**：优先“强校验必填或仅在 `single-app` 无 `javaPackage` 时要求 `--app-id`”，避免生产构建遗留 Google Play / App Store 明确禁止上架的 `com.example.*` 占位域。

3. **Dart 代码生成（`build_runner`：`*.g.dart` / `*.freezed.dart`）选型对脱壳引擎的影响**：
   - **冲突事实**：脱壳引擎承诺纯 Node 22+ 零 Flutter SDK 即可完成脱壳与双红线自检。若 `ateng-solid-app` 依赖 `json_serializable`/`freezed`/`riverpod_generator` 且将 `*.g.dart` 提交入库，裁剪 `lib/features/mall/` 或改写 Dart 包名时须确保生成文件不残留旧包名且不破坏 `part`/`part of` 关联；若不提交 `*.g.dart`，则脱壳后无 Flutter SDK 环境也无编译负担但克隆后须先执行 `dart run build_runner build`。
   - **待拍板项**：`ateng-solid-app` 首期采用“零代码生成手写轻量模型 + Riverpod（推荐，编译极快且脱壳零生成文件耦合）”还是引入 `build_runner`（若引入，须明确 `*.g.dart` 是否入库及 `adapters/app.mjs` 清理/重写策略）。

4. **原生启动图标与闪屏多分辨率位图的脱壳边界**：
   - **冲突事实**：`scripts/customize/` 坚守零第三方 npm 依赖，无法在 Node 内对 `--logo` 执行多分辨率 PNG 缩放切片生成 Android `mipmap-{mdpi..xxxhdpi}` 与 iOS `AppIcon.appiconset`。
   - **备选路径**：
     - **单源素材替换 + 生成器命令指引**：`adapters/app.mjs` 替换 `lib/core/config/brand_config.dart`（品牌色/无图首字母徽标）与单一源图 `assets/brand/app_icon.png`（若传 `--logo`）并改写 `flutter_launcher_icons`/`flutter_native_splash` 配置文件中的背景色，同时在 `nextSteps` 明确提示运行 `dart run flutter_launcher_icons && dart run flutter_native_splash:create` 刷新原生位图；
     - **仅换 Dart 运行时品牌层**：原生图标与闪屏完全交由二开团队手工替换。
   - **推荐倾向**：采用“单源素材与配置改写 + 生成器命令指引”，兼具零依赖纯净性与二开一键刷新体验。

5. **`ateng-solid-app` 底座生态豁免与 `APP_ANCHORS` 锚点锁定**：
   - **待拍板项**：确认 `ateng-solid-app` 参照 `ADR-0010`（VBen）与 `ADR-0013`（MP）正式写入前端 `ateng-ui` / `yalc` 豁免注记；并随技术栈蓝图一并拍板 `guards.mjs` `APP_ANCHORS` 的确切锚点列表（如 `sdk: flutter` + 状态管理/路由/网络三大核心包）以及 `checkPrereleaseFoundation` 是否对 `pubspec.yaml` 中本地 `path: ../` 依赖执行 Fail-Fast 拦截。

6. **双 C 端并存时的隐式旧清单兼容与 `--verify` 无 Flutter SDK 宿主机行为**：
   - **待拍板项**：
     - 确认 `appVariant` 完全对称沿用 `mpVariant` 的隐式收敛逻辑（`1.0 ~ 1.3` 旧清单未传 `appVariant` 且排除 `member` 时自动收敛 `'none'` 并输出 `APP_AUTO_PRUNED_WITHOUT_MEMBER`）；
     - 明确在全栈工作区执行 `customize.sh --verify` 时，若保留了 `app` 但宿主机未安装 `flutter` 命令，是标记 `appPassed: false` 硬失败（严格门禁），还是记录告警提示跳过并由人工在移动端环境补跑。

7. **`scripts/solid.sh` 对 `app` 目标的支持范围与未装 Flutter SDK 容错语义**：
   - **待拍板项**：
     - 确认 `solid.sh` 仅对 `app` 开放 `check app`、`build app`、`status app`（拒绝 `start`/`stop`/`restart`/`logs`/`test` 并输出原生运行引导），且 `start all` / `build all` 继续严守仅编排低内存 `server + admin-web`；
     - 确认 `solid.sh build app` 默认执行 `flutter analyze && flutter test` 还是同时构建 `flutter build apk --debug`（需考虑无 Android SDK 的 macOS/Linux 机器）；
     - 确认 `solid.sh check all` 遇到 `ateng-solid-app` 已检出但未安装 Flutter SDK 时仅 `WARN` 放行而非 `exit 1` 阻断。

8. **`ateng-solid-app` 目标平台范围（纯 iOS + Android vs 附带 Flutter Web）与 `ADR-0009` 端口裁决**：
   - **待拍板项**：确认 `ateng-solid-app` 严格聚焦原生移动双端（iOS + Android，不启用 Flutter Web，因 Web 消费端已有 `ateng-solid-mp` H5 覆盖），由此锁定 **`ADR-0009` 不为 `app` 分配 `28003` 端口**（`28003 ~ 28099` 留给未来 `portal-web` 等真正 Web 端）。

9. **根仓 `e2e/` 对原生 App 后端增量协议的套件归口方式**：
   - **待拍板项**：若后端仅为 App 增量验证 `PayTradeScene.APP` 与 `APP-IOS`/`APP-ANDROID` 设备类型（无独立新后端模块），建议直接并入既有 `e2e/tests/e2e/ext-member.spec.ts` 与 `ext-mall.spec.ts` 覆盖；仅当后端为原生 App 新增独立认证渠道（如微信 App OAuth / Apple Sign-In）或版本更新/设备推送子能力时，再在 `e2e/src/core/orchestration.ts` 评估新增离线协议替身及对应切片归属。
