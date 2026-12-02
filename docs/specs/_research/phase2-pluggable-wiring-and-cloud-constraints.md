# Phase 2 Wayfinder 调研报告 R2：双轨管理端模块化插拔、`customize.sh` 扩展裁剪接缝与 Cloud 扩展装配约束

- **关联工单**：`ateng-solid#120`（Phase 2 Wayfinder R2）
- **基线日期**：2026-12-02
- **调研范围**：`ateng-solid-admin-web`、`ateng-solid-admin-web-vben`（`apps/web-solid`）、`scripts/customize/`、`scripts/workspace.sh`、`ateng-solid-server`、`deploy/`，以及只读核查外部底座 `ateng-cloud`（`dev` 分支 `d8d98c5`，Tag `v1.1.1`）与 `ateng-boot`（`dev` 分支 `8143c724`，Tag `v1.2.1`）
- **核查方法**：严格以一手源码、`pom.xml`/`package.json`、`tsconfig.json`、`application*.yml`、ArchUnit 测试及 CLI/构建脚本为唯一事实来源（Primary Sources）

---

## 核心摘要（Executive Summary）

1. **双轨管理端模块化插拔现状与最小统一范式**：自研端（`ateng-solid-admin-web`）与 VBen 端（`ateng-solid-admin-web-vben/apps/web-solid`）当前均采用非 `eager` 的 `import.meta.glob('../views/**/*.vue')` 动态解析视图，且**两端的 `tsconfig.json` 均全量覆盖 `src/**/*`**；此外两端在**登录页、个人中心页**均无任何 UI 扩展插槽（`grantType` 亦均硬编码 `'password'`），自研端 `AdminHeader.vue` 也无顶栏插槽，仅 VBen `BasicLayout` 原生提供了 `#header-right-<N>`、`#notification` 与 `#user-dropdown`。要达成“零侵入接入 + 物理裁剪零冗余打包 + 运行期隐藏”，两端需收敛为**“`src/modules/<ext>/` 独立自包含目录 + 轻量元数据 `index.ts`（零静态 barrel 导出）+ `SolidSlotRegistry` 插槽注册表 + 后端能力接口驱动显隐”**，并在 VBen 端额外处理 `normalizeComponentPath` 硬剥 `/views` 前缀、`viteVueI18nPlugin` 固定 JSON 目录以及 `cspell`/循环依赖检查。
2. **`scripts/customize/` 扩展裁剪接缝与关键拦截陷阱**：现有 `customize` 引擎围绕 `serverMode × adminWebVariant` 裁剪，采用 `CUSTOMIZE_COMMON_FILES`（`scripts/workspace.sh`）向子仓同步。直接套用正则删目录会触发一处**高危误报拦截**：`guards.mjs` 在改造前后统计全仓底座锚点出现次数并要求 `after >= before`，若被裁剪删除的 `ext-*` 模块或前端 `src/modules/<ext>/` 内部引用过 `ateng.boot.`、`@atengk/vue` 或 `@vben/*` 锚点，删除后将导致 `verifyFoundationIntegrity` 失败阻断。此外 `adapters/server.mjs`、`release.yml`、`scripts/cloud.sh`、`compose.cloud.yaml` 与 `guards.mjs` 中多处硬编码模块清单、JAR 数量（`-ne 4`）与 `Solid*` 类名，扩展裁剪必须建立**多仓同步的声明式扩展清单（Manifest）**，并在改造前快照排除待删除扩展目录。
3. **后端双态装配、ArchUnit 守卫与 `ateng-cloud` 真实边界**：
   - `ArchitectureGuardTest` 扫描整个 `io.github.atengk.solid` 包（含后续 `io.github.atengk.solid.ext.*`），其中**规则 13（Controller 方法强制显式标注 `@SaCheck*` 或 `@Anonymous`）**和规则 16（共享核禁依赖 Cloud/Dubbo/Reactive）直接作用于扩展模块；`CloudSystemArchitectureGuardTest` 则**硬编码断言 `@DubboService` 数量为 `4L`** 并限制其位于 `cloud.system.facade..` 且以 `DubboFacade` 结尾。
   - **重要事实核正（`ateng-cloud-gateway` `v1.1.1`）**：
     - **SSE 长连接**：`GatewayCryptoFilter` 与 `GatewaySignGuardFilter` 已内置 `text/event-stream` 流式零缓冲旁路，`SaTokenGatewayFilter` 在白名单与已鉴权流量上均向后端透传 `Same-Token`/`SAME_TOKEN`/`SA-SAME-TOKEN`；但**全网网关响应超时 `ateng.cloud.gateway.response-timeout` 默认锁定 `10s`**（`ateng-solid-cloud-gateway` `application.yml` 亦显式设 `10s`），接入长连接 SSE 必须在路由层面覆写超时并配合后端心跳。
     - **OpenAPI / Swagger 网关聚合**：尽管 `ateng-cloud` ADR 文档提及 `springdoc-openapi-starter-webflux-ui`，但 **`ateng-cloud-gateway` v1.1.1 源码与 POM 实际仅实现 `OpenApiGuardFilter` 四模守卫与 `/docs` -> `/swagger-ui.html` 重定向，并未集成 `springdoc` 动态服务聚合**。
     - **SPI 落差**：`AuthGrantHandler` 与 `DomainEventPublisher` 已在 `ateng-solid-common` 落地，但 `ateng-solid-server` **尚未实现任何 `SaTokenWhitelistProvider`**，且 Cloud 网关白名单与下游 Servlet SPI 互不相通，需通过 `ateng.cloud.gateway.security.exclude-paths`（及 `gateway-routes.json`）双端对齐。
4. **可观测与缓存监控边界复盘**：`ADR-0007` 严格规定 `prod` 物理双端口隔离（业务 `28100~28102` vs `127.0.0.1:29100~29102`）与 `stealth-mode: true`（404 隐身）；实查 `ateng-boot-redis` `CaffeineL1MemoryCache` 与 `TwoLevelCacheManager` 源码确认**底座当前既未启用 Caffeine `.recordStats()`，也未向 Micrometer 注册任何缓存命中率指标**。若规划“轻量服务与缓存监控扩展页”，**严禁**在业务端口 `/admin/**` 转发或暴露 `/actuator/**`；合规边界应限定为**受 `@SaCheckPermission` 保护的只读受控白名单缓存治理（空间元信息、限流 `SCAN` 脱敏键巡检、定向驱逐触发 Pub/Sub L1 广播）与极简脱敏运行摘要**，全量 JVM/容器/线程池集群监控继续走 Prometheus + Grafana 抓取 `29100~29102` 独立管理口。

---

## 一、双轨管理端模块化装配与 UI 插槽接缝

### 1.1 动态路由扫描与组件解析机制对比

| 核查维度 | `ateng-solid-admin-web`（自研端） | `ateng-solid-admin-web-vben`（`apps/web-solid`） | 对模块化的工程影响 |
| :--- | :--- | :--- | :--- |
| **构建与校验范围** | `tsconfig.json:L28` 覆盖 `src/**/*.ts`, `src/**/*.vue`, `tests/**/*.ts` | `tsconfig.json:L10` 覆盖 `src/**/*.ts`, `src/**/*.tsx`, `src/**/*.vue`；根仓 `pnpm check` 含 `check-circular`、`check-dep`、`turbo typecheck`、`cspell`（`package.json:L30-L34`） | 任何留在 `src/` 下的代码即使未路由引用，也会被类型检查、Lint 与 VBen `cspell`/依赖检查扫描 |
| **动态视图 Glob** | `src/stores/permission.ts:L10-L13`：`import.meta.glob<RouteComponent>('../views/**/*.vue')`（懒加载） | `apps/web-solid/src/router/access.ts:L277`：`import.meta.glob('../views/**/*.vue')`（懒加载）；`src/router/routes/index.ts:L7-L9` 另有一个本地 `modules/**/*.ts`（`accessMode: 'backend'` 下不承载后端菜单路由） | 若模块视图放在 `src/modules/<ext>/views/**/*.vue`，现有 Glob **扫描不到**，需扩展 Glob 扫描边界 |
| **组件路径规范化** | `permission.ts:L17-L36`：去掉首部 `/` 与 `.vue` 后直接拼接 `../views/${normalized}.vue` 或 `../views/${normalized}/index.vue` | `access.ts:L38-L77`（与 `packages/utils/src/helpers/generate-routes-backend.ts:L96-L107`）：去除前导 `../`，补 `/` 后**正则剥离 `^\/views(?=\/)`**，再用 `.vue` 或 `/index.vue` 匹配 `knownPageKeys` | **关键路径冲突点**：若 VBen 直接对 `../modules/ext-job/views/task/index.vue` 调用原函数，会得到 `/modules/ext-job/views/task/index.vue`，无法匹配后端 `sys_menu.component` 约定的短路径（如 `ext/job/task/index`） |
| **未命中兜底策略** | `permission.ts:L14,L35`：降级为 `@/views/error/404.vue` | `access.ts:L33,L61,L76`：降级为 `COMING_SOON_COMPONENT`（`/_core/fallback/coming-soon`） | 若后端开启某扩展菜单而前端未装配该扩展模块，VBen 会显示“敬请期待”，自研端会显示 404 |
| **国际化（i18n）扫描** | 无硬编码 JSON 目录限制（纯中文 UI 文案为主） | `internal/vite-config/src/plugins/index.ts:L147-L155` 硬编码 `include: ['**/src/locales/langs/**/*.json', '**/packages/locales/src/langs/**/*.json']`；`apps/web-solid/src/locales/index.ts:L52` 仅扫 `./langs/**/*.json` | VBen 扩展模块若自持语言包（如 `src/modules/<ext>/locales/*.json`），不会自动进入 `viteVueI18nPlugin` 预编译或默认消息加载器，须在 `apps/web-solid/src/locales/index.ts` 补充模块语言扫描或内聚按需加载 |
| **图标离线兼容机制** | `src/utils/icon.ts:L3,L81` 全量导入 `@element-plus/icons-vue` | `apps/web-solid/src/utils/icon.ts:L3-L70` 离线注册 `@iconify/json/json/ep.json` 全集及 `OFFLINE_ICON_SUBSETS` 有限子集，双向转换无前缀 Element Plus 名（如 `Setting`、`Monitor`） | 扩展菜单种子若延续无前缀 Element Plus 图标名，两端天然离线兼容；若在 VBen 内新增 `lucide:*` 等图标名则需同步补充 `offline-icon-subsets.ts` |

### 1.2 核心页面与 UI 插槽（Slot）接缝现状

对两端关键壳页面的逐行核查表明，**当前均未为登录认证扩展、顶栏消息通知、个人中心三方绑定预留插槽**：

1. **登录页与认证链（关联 `ext-social` 等扩展登录）**：
   - 自研端：`ateng-solid-admin-web/src/views/login/index.vue:L249-L262` 在登录按钮 `el-button[data-testid="login-submit-btn"]` 后直接闭合 `</el-form>`，无第三方登录按钮区或回调页接缝；`useLoginAuth.ts` 提交载荷硬编码 `grantType: 'password'`。
   - VBen 端：`ateng-solid-admin-web-vben/apps/web-solid/src/views/_core/authentication/login.vue:L188-L200` 同样在 submit `Button` 后直接闭合 `</Form>`，且 `use-login-auth.ts` 硬编码 `grantType: 'password'`。
2. **顶部导航栏与用户下拉（关联 `ext-realtime` 消息铃铛等扩展）**：
   - 自研端：`ateng-solid-admin-web/src/layouts/AdminHeader.vue:L139-L190` 为纯内联模板，**没有任何 `<slot>`**；顶栏右侧写死搜索按钮、`TenantSwitcher`、`ThemeToggle` 与用户下拉菜单（`profile`/`password`/`logout`）。
   - VBen 端：`ateng-solid-admin-web-vben/packages/effects/layouts/src/basic/layout.vue:L394-L403` 与 `header/header.vue:L215-L244` 原生支持 `#header-left-<N>`、`#header-right-<N>`（按数字后缀排序插入，见 `header.vue:L216-L222`）、`#notification` 及 `#user-dropdown`；当前 `apps/web-solid/src/layouts/basic.vue:L23-L38,L103-L116` 仅使用了 `#header-right-1`（`TenantSwitcher`）、`#content-before`（`TenantObserveBanner`）和 `UserDropdown` `:menus` 数组，**具备开箱插槽基础设施，只缺动态插槽挂载器**。
3. **个人中心页（关联三方账号绑定等扩展）**：
   - 自研端：`ateng-solid-admin-web/src/views/profile/index.vue:L383-L401` 的 `<el-tabs>` 硬编码 `basic` 与 `password` 两个 `<el-tab-pane>`。
   - VBen 端：`ateng-solid-admin-web-vben/apps/web-solid/src/views/_core/profile/index.vue:L233-L251` 的 `<Tabs>` 同样硬编码 `basic` 与 `password` 两个 `<TabPane>`。

### 1.3 双端模块化“零侵入接入 + 零冗余打包 + 运行期隐藏”最小统一范式

#### (1) Vite Tree-shaking 实况与物理裁剪边界（防误判提醒）

- **静态 barrel 导入陷阱**：若在 `src/api/index.ts`、`src/components/index.ts`、`src/store/index.ts` 中显式 `export * from '@/modules/...'`，不仅会导致物理删除模块目录后 `vue-tsc` 立即报错，还会使静态引用的代码进入主入口分析图。**红线：严禁核心源码或 barrel 文件静态 `import` 任何具体 `src/modules/<ext>/` 路径**。
- **`import.meta.glob` 与“物理删 vs 开关关”的区别**：
  - `import.meta.glob('../modules/*/index.ts', { eager: true })` 仅扫描每个模块的**超轻量描述符文件**（只含模块 ID、插槽声明与能力检查函数，以及指向组件/路由的**箭头懒加载函数 `() => import('./components/...')`**）。
  - **关键认知**：只要 `.vue` 或 `.ts` 文件还留在磁盘且命中 Vite 的 `import.meta.glob('../modules/*/views/**/*.vue')`（哪怕是非 `eager` 且运行期开关关闭），Rollup/Rolldown 仍会为这些异步页面**生成独立的 JS/CSS chunk 文件放在 `dist/assets/` 中**（只是首屏不会请求加载）；若要求**构建产物连一个冗余 chunk 都不存在**，必须配合 `customize` **物理删除对应 `src/modules/<ext>/` 目录**（与 `ADR-0005` 装配期可插拔模型完全吻合），或在 `vite.config.ts` 中依据构建变量过滤模块（增加构建复杂度，不建议替代物理裁剪）。

#### (2) 最小统一模块契约（建议作为后续双端 Spec 设计基线）

建议双端采用一致的目录与零静态依赖契约（仅组件内部使用各自的 Element Plus / `antdv-next` UI 库，不跨端共享源码包，遵守 `ADR-0010`）：

1. **目录结构约定**：`src/modules/<ext>/` 内聚 `index.ts`（唯一契约入口）、`api/`、`views/`、`components/`、`stores/`（按需）、`routes.ts`（仅免鉴权公共路由如 OAuth 回调页才声明，菜单路由仍由后端 `/admin/auth/routes` 下发）。
2. **跨端对齐的动态视图路径归一化**：
   - 规定扩展页面在 `sys_menu.component` 中统一采用短路径格式（例如 `ext/job/task/index` 或 `modules/ext-job/task/index`，建议与 `system/user/index` 对称使用 **`ext/<domain>/<page>/index`** 映射到 `src/modules/ext-<domain>/views/<page>/index.vue`，或直接 `ext-<domain>/<page>/index`）。
   - 自研端 `permission.ts` 与 VBen 端 `access.ts` 同时扫描 `../views/**/*.vue` 与 `../modules/*/views/**/*.vue`，并在 `normalizeModuleComponentKey` 中显式把 `../modules/ext-<domain>/views/<rest>` 统一归一化为 `/ext/<domain>/<rest>`（VBen 需注意绕开原 `^/views` 正则局限）。
3. **轻量化 `SolidModuleDescriptor` 与 `SlotRegistry`**：
   - `index.ts` 仅导出默认描述符（含 `id`、`staticRoutes?: RouteRecordRaw[]`、`slots?: Array<{ target: 'login-extra' | 'header-right' | 'header-notification' | 'profile-tab' | 'app-root', key: string, label?: string, order?: number, loader: () => Promise<Component>, isAvailable?: (ctx) => boolean }>`）。
   - 核心壳仅在 `AdminHeader.vue`、`login/index.vue`、`profile/index.vue`、`basic.vue`、`login.vue`、`_core/profile/index.vue` 的指定锚点循环渲染对应 `target` 的异步组件（通过 `defineAsyncComponent` + `<Suspense>` 或组件条件 `v-if="item.isAvailable"`）。
   - **运行时隐藏依据**：不依赖“前端猜开关”，由扩展的 `isAvailable` 读取后端公开能力配置（登录前如 `/admin/auth/config` 或登录配置扩展接口、登录后如模块状态接口或动态权限/菜单存在性），当后端未装配或运行时关闭时，前端对应插槽完全不加载 chunk 且隐身。
   - **VBen 专项守护**：新增任何 `src/modules/<ext>/` 须同步纳入根目录 `cspell.json` 允许词表（或规范命名）、避免循环引入 `src/store`/`src/router`，图标继续沿用无前缀 `ep` 图标名。

---

## 二、`scripts/customize/` 扩展勾选与物理裁剪接缝

### 2.1 现有引擎架构、同步链路与工作流

1. **多仓同步与单仓独立执行约束**：
   - 根仓通过 `scripts/workspace.sh:L238-L294` 的 `CUSTOMIZE_COMMON_FILES` 数组向已检出的 `ateng-solid-server`、`ateng-solid-admin-web`、`ateng-solid-admin-web-vben` 同步 `scripts/customize.sh`、`index.mjs`、`schema.mjs`、`derive.mjs`、`guards.mjs`、`fs-ops.mjs`、`templates/downstream-docs.mjs` 与各自端专属 `adapters/<repo>.mjs`（注意 `templates/runtime-and-deploy.mjs` 仅存留于根仓）。
   - **硬约束**：未来若新增 `scripts/customize/extensions-manifest.mjs`（扩展裁剪声明清单），**必须同步登记到 `scripts/workspace.sh:L238-L246` 的 `CUSTOMIZE_COMMON_FILES`**，否则在单仓目录单独运行 `./scripts/customize.sh` 将缺少清单文件。
2. **现有执行主流程**（`scripts/customize/index.mjs:L626-L685` & `L382-L418`）：
   - 前置校验：`schema.mjs` 解析参数（`SCHEMA_VERSION = '1.1'`，`VALID_SERVER_MODES` 与 `VALID_ADMIN_WEB_VARIANTS`）➔ `derive.mjs` 生成 `identity` ➔ `guards.mjs` 执行 `checkGitClean` 与 `checkNoSnapshotOrYalcDeps` ➔ `captureFoundationSnapshot(...)` 记录改造前底座锚点总数。
   - 端适配执行：依次调用 `customizeServer`、`customizeAdminWeb`、`customizeAdminWebVben`、`customizeRootAndTopology`。
   - 事后双红线自检：`afterSnapshot` 与 `beforeSnapshot` 经 `verifyFoundationIntegrity` 比对；`scanResiduals` 扫描原厂残留；通过后根据 `--keep-customizer` 清理脚本自身。
   - `--verify` 后置验证（`index.mjs:L384-L416`）：若保留后端则在终态目录执行 `mvn clean test -B -T 1C -nsu`；对保留前端依次执行 `pnpm run typecheck`、`lint`、`test`、`build`。

### 2.2 现有引擎接缝与扩展裁剪必须解决的 5 大脆弱点

| 脆弱点 / 接缝 | 一手源码位置 | 现状问题分析 | 扩展裁剪改造要求 |
| :--- | :--- | :--- | :--- |
| **1. `captureFoundationSnapshot` 前后快照误报拦截（高危！）** | `scripts/customize/guards.mjs:L13-L16,L243-L300`；`index.mjs:L631-L680` | `beforeSnapshot` 默认扫描 `serverDir`（仅当 `!keepCloud` 时跳过 `/ateng-solid-cloud/` 与 `/deploy/nacos/`）和前端全目录统计 `io.github.atengk.boot.`、`ateng.boot.`、`@atengk/vue`、`@vben/preferences` 等锚点。**若 `ateng-solid-ext-*` 或 `src/modules/<ext>/` 内含上述锚点，一旦勾选裁剪删掉该扩展，改造后总数必小于改造前，直接触发 `foundationIntegrityOk = false` 阻断成功！** | 扩展 `captureFoundationSnapshot` 的 `skipSubDirs` 选项：在计算 `beforeSnapshot` 时，依据“本次待剔除的 `extensions`”提前跳过待删除扩展目录，使前后基线同口径可比 |
| **2. 后端 POM / Cloud / CI 硬编码模块表与 JAR 计数** | `scripts/customize/adapters/server.mjs:L194-L249,L747-L824`；`ateng-solid-server/.github/workflows/release.yml:L157-L181,L254-L310` | `server.mjs` 硬编码了 `sharedCoreModules`、`cloudShells`、`dirMappings`、`SOLID_CLASS_RENAMES`；`pruneServerReleaseYml` 用正则将 JAR 校验计数 `[ "${#jar_files[@]}" -ne 4 ]` 死板替换为 `-ne 1` 或 `-ne 3` | 若扩展引入独立 Cloud 壳，或者增删子模块，`pom.xml`、`bootstrap/pom.xml`、Cloud 壳 `pom.xml`、`release.yml` 与 `Dockerfile` 注释/参数不能靠散落正则，必须改由 Manifest 精确移除 `<module>`/`<dependency>` 并动态重算发布矩阵与 JAR 计数 |
| **3. 残留扫描 `scanResiduals` 硬编码类名白名单** | `scripts/customize/guards.mjs:L363-L378` | `fullChecks` 正则显式枚举了 `SolidApplication`、`SolidSystemProperties` 等 16 个类名，同时校验 `\bateng-solid\b`、`io\.github\.atengk\.solid\b`、`SOLID_[A-Z0-9_]+` 等 | 新增扩展若包含 `ateng-solid-ext-*`、配置前缀 `ateng.solid.ext.*`、环境变量 `SOLID_EXT_*` 与 `Solid*` 类名，须在 `server.mjs` 替换清单与 `guards.mjs` 残余扫描正则中统一纳入声明（或由 Manifest 导出附加类名列表） |
| **4. 多端资产耦合清除范围散落** | `scripts/customize/templates/runtime-and-deploy.mjs`、`adapters/root.mjs`、`adapters/admin-web*.mjs` | 当前 `admin-web` 与 `admin-web-vben` 适配器仅做品牌文本替换与 docs 生成，**尚未承担删目录与清引用逻辑**；`server.mjs` 亦未裁剪 `application*.yml` 片段、`deploy/nacos/*.yaml` 与 `gateway-routes.json` | 需在端适配器中引入基于 Manifest 的裁剪步骤：**后端**删模块目录、清根 `pom.xml` `<module>` 与 `<dependencyManagement>`、清宿主壳（`bootstrap`、`cloud-system`/`cloud-auth`）`<dependency>`、清独立 Nacos/Compose/Route/YAML 片段；**前端**删 `src/modules/<ext>/`（及对应单测/文档指针） |
| **5. Flyway / 种子数据与 `verify` 自洽闭环** | `index.mjs:L384-L416`；`ateng-solid-bootstrap/src/main/resources/application-test.yml:L17-L19` | `customize --verify` 会在 H2 离线模式跑完所有后端单元/集成/ArchUnit 测试，并对前端执行四合一校验 | 裁剪后若某扩展带有 Flyway `db/migration/<ext>/`，删掉扩展 Jar 即自动停止其迁移，但**测试夹具、ArchUnit 规则、前端路由/权限/i18n 测试**不得强引用可裁剪扩展，确保 `--extensions none` 与任意子集勾选后 `customize --verify` 100% 离线通过 |

### 2.3 建议的声明式扩展清单（`extensions-manifest.mjs`）结构模型

为避免后续每加一个扩展就到处手改 `server.mjs`/`admin-web.mjs`/`guards.mjs`，建议在 `scripts/customize/extensions-manifest.mjs` 中集中声明如下字段：

```text
ExtensionSpec {
  id: string                        // 如 'job' | 'social' | 'realtime'
  label: string                     // 交互勾选与摘要展示文案
  defaultSelected: boolean          // 开源默认是否保留
  requiresExtensions?: string[]     // 扩展间依赖闭环（如选中 B 必选 A，schema 层强校验）
  requiresServer?: boolean          // 若前端扩展强依赖后端接口，--server-mode none 时提示或联动阻断
  anchorsExclusionPaths: string[]   // 供 guards.mjs captureFoundationSnapshot 在裁剪前跳过扫描
  server?: {
    mavenModules: string[]          // 待删目录及根 pom <module> 项，如 ['ateng-solid-ext-job']
    hostDependencies: Array<{       // 从哪些保留宿主/测试壳 pom.xml 移除 <dependency>
      pomRelPath: string
      artifactId: string
    }>
    extraCloudShells?: Array<{      // 若含独立微服务壳（无则空），记录壳名/端口/release.yml 矩阵项
      shellName: string
      dirRelPath: string
      nacosYaml: string
    }>
    classNames?: string[]           // 供 full 模式按 classPrefix 改名并同步给 guards.mjs 扫描
    yamlMarkerBlocks?: Array<{      // 通过起止注释标记精确剔除 application*.yml / nacos yaml 配置段
      fileRelPath: string
      markerId: string              // 例如 # === EXT:JOB:START === ... # === EXT:JOB:END ===
    }>
    gatewayRouteIds?: string[]      // 从 deploy/nacos/gateway-routes.json JSON 解析精确剔除的 route id
  }
  adminWeb?: {
    moduleDirs: string[]            // 如 ['src/modules/ext-job']
    extraPaths?: string[]           // 可选测试/文档文件
  }
  adminWebVben?: {
    moduleDirs: string[]            // 如 ['apps/web-solid/src/modules/ext-job']
    cspellWords?: string[]          // 可选扩展白名单词清理
  }
}
```

> **防呆哨兵建议**：
> 1. `schema.mjs` 升版（如 `SCHEMA_VERSION = '1.2'`，向下兼容 `1.1` JSON 缺省为全保留或默认集），支持 `--extensions <all|none|csv>` 与交互式多选；当 `mode === 'brand'` 且显式传入待裁剪 `extensions` 时给出明确告警或仅允许 `full` 模式下做物理裁剪。
> 2. JSON 解析代替脆弱正则：对于 `deploy/nacos/gateway-routes.json` 与 `package.json`/`cspell.json`，优先用 `JSON.parse`/`JSON.stringify` 精确剔除路由对象而非多行正则；对于 YAML 片段优先采用显式围栏注释（`# === EXT:<ID>:START ===`）。

---

## 三、后端双态装配、ArchUnit 守卫与 Cloud 扩展边界

### 3.1 `ateng-solid-server` 模块拓扑、BOM 与双态装配机制

- **模块与 BOM 基线**（`ateng-solid-server/pom.xml:L23-L78`）：
  - 5 个共享业务与安全核：`common`、`system-api`、`security`、`system`、`auth`。
  - 双壳：`ateng-solid-bootstrap`（单体聚合启动壳）与 `ateng-solid-cloud`（`gateway`、`auth`、`system`）。
  - BOM 严格序：`ateng-boot-bom:1.2.1` 必须位于 `ateng-cloud-bom:1.1.1` 之前，之后接 `spring-boot-dependencies:3.3.13`。
- **Bean 扫描与 Mapper 自动发现**：
  - 单体壳 `SolidApplication.java:L13-L15` 位于根包 `io.github.atengk.solid`，使用 `@SpringBootApplication` + `@ConfigurationPropertiesScan("io.github.atengk.solid")`。
  - 微服务 `SolidCloudSystemApplication.java:L19-L23` 与 `SolidCloudAuthApplication.java:L14-L15` 均显式声明 `@SpringBootApplication(scanBasePackages = "io.github.atengk.solid")` 与 `@ConfigurationPropertiesScan("io.github.atengk.solid")`，其中 `cloud-system` 还显式声明 `@AutoConfigurationPackage(basePackages = "io.github.atengk.solid")` 以驱动 MyBatis-Plus 扫描到 `io.github.atengk.solid..` 下的全部 `@Mapper` 接口，并额外声明 `@EnableDubbo(scanBasePackages = "io.github.atengk.solid.cloud.system.facade")`（`SolidCloudSystemApplication.java:L22`）及 `BeanFactoryPostProcessor` 将 `facade.*` Bean 的 `autowireCandidate` 置 `false`（`L43-L54`），防止按类型注入时与原生实现冲突。
  - **对 `ext-*` 的装配含义**：只要 `ateng-solid-ext-*` 模块的包名置于 `io.github.atengk.solid.ext.<domain>..`，并保留清晰的 `META-INF/spring/org.springframework.boot.autoconfigure.AutoConfiguration.imports` 或 `@Component`/`@Mapper`/`@ConfigurationProperties`，无论是单体挂进 `bootstrap`，还是 Cloud 挂进 `cloud-system`/`cloud-auth`，均无需改动主启动类的包扫描路径；但若存在自定义 `@DubboService` 新包路径或租户免过滤全局表，则必须分别扩展 `@EnableDubbo` 扫描路径及 `ateng.boot.mybatis-plus.tenant.ignore-tables`。

### 3.2 4 套 ArchUnit 守卫对 `ext-*` 模块的真实约束边界

| 守卫套件与包作用域 | 一手源码位置 | 关键规则与对未来 `ext-*` 模块的影响 |
| :--- | :--- | :--- |
| **`ArchitectureGuardTest`（17 条全局规则）** | `ateng-solid-bootstrap/src/test/java/io/github/atengk/solid/ArchitectureGuardTest.java:L90-L390` | **范围覆盖全 `io.github.atengk.solid`（`L223-L225`）！** 只要 `ext-*` 在 `bootstrap`（或 Cloud 态 `core-tests`）的 classpath 上，即受以下硬门禁约束：<br>1. **规则 13（`L165-L169,L361-L364`）**：所有 `*Controller` HTTP 映射方法**必须在类或方法上显式标注 `@SaCheck*` 或 `@Anonymous`**；<br>2. **规则 3/4/6/7/9/12/15**：禁 `@Autowired`/`@Resource` 字段注入；Controller 禁收发 `.entity`；`..service..` 与 `..support..` 禁依赖 `jakarta.servlet`；`*Mapper` 禁依赖 Controller/Service；Controller 禁直调 `*Mapper`；禁 `@Value`/`@RefreshScope`（强制 `@ConfigurationProperties`）；<br>3. **规则 16（`L181-L199`）缺口提示**：当前仅约束 5 个核心包禁依赖 Cloud/Dubbo/Reactive/`bootstrap`，**尚未包含 `io.github.atengk.solid.ext..`**，后续规划 Phase 2 时建议将 `ext-*` 纳入规则 16 同源隔离守卫，同时保证新扩展 `ext-*` 不绕开既有规则 1/10/11/17。 |
| **`GatewayArchitectureGuardTest`** | `ateng-solid-cloud-gateway/.../GatewayArchitectureGuardTest.java:L43-L120` | 禁止 `cloud.gateway` 包内依赖 Servlet、持久层、Flyway、Dubbo、共享 5 核心或出现业务 Controller/自定义 `GatewayTenantSwitchValidator`。**因此任何扩展业务绝对不能落入网关壳**。 |
| **`CloudAuthArchitectureGuardTest`** | `ateng-solid-cloud-auth/.../CloudAuthArchitectureGuardTest.java:L38-L135` | **绝对无库红线**：禁止 `cloud.auth` 包依赖 `system` 实现（除 `system.api`）、`com.baomidou`、`org.flywaydb`、`javax.sql`、`org.springframework.jdbc`、`ateng-boot-storage`、`@DubboService` 及业务 Controller/Service/Mapper。 |
| **`CloudSystemArchitectureGuardTest`** | `ateng-solid-cloud-system/.../CloudSystemArchitectureGuardTest.java:L39-L141` | 禁 `auth`、WebFlux/Reactor、其他 cloud 组件；壳内禁直接编写 `@RestController`/`*Mapper`；**强约束 `EXPECTED_DUBBO_FACADE_COUNT = 4L`（`L41,L138`）** 且所有 `@DubboService` 必须位于 `io.github.atengk.solid.cloud.system.facade..` 并以 `DubboFacade` 结尾（`L98-L104`）。若未来扩展需由 `cloud-system` 新增 Dubbo 远程门面（如 `ext-social` 的用户绑定门面），必须同步升级该守卫断言或改由动态扩展探测。 |

### 3.3 既有扩展 SPI 真实落地核查（对照 `ADR-0005`）

| SPI / 扩展能力 | `ADR-0005` 规划表述 | 当前仓库实测落地状态（一手源码） | Phase 2 接缝结论 |
| :--- | :--- | :--- | :--- |
| **`AuthGrantHandler`** | 核心 `auth` 按 `grantType` 自动路由全部容器 Bean | **已落地**：`ateng-solid-common/.../spi/auth/AuthGrantHandler.java:L9-L25`；`AuthService.java:L84,L150` 自动收集并 Fail-Fast 校验 `grantType` 唯一性 | `ext-social` 等二期认证扩展直接实现该接口即可零侵入接入单体 `auth` 与 Cloud `cloud-auth` |
| **`DomainEventPublisher`** | 领域事件端口异步广播 | **已落地**：`ateng-solid-common/.../event/DomainEventPublisher.java`，在 Cloud 中由 `CloudDomainEventPublisher`（`cloud-auth`）桥接 Dubbo 异步持久化 | 扩展可通过 `@EventListener`（注意需区分单体同步/进程内 vs Cloud 下仅发布于触发节点所在微服务）订阅核心事件 |
| **`@IBaseEnum` + `EnumDictionaryRegistry`** | 扩展枚举自动汇聚至静态字典端点 | **已落地**：`ateng-solid-bootstrap/.../application.yml:L149-L151` 配置 `scan-packages: [io.github.atengk.solid, ...]`；`SysEnumController` 接管 `/admin/system/enums` | 包名在 `io.github.atengk.solid` 下的新扩展枚举自动可查 |
| **`SaTokenWhitelistProvider`** | 扩展通过 SPI 注册匿名放行路径 | **未在 `ateng-solid-server` 落地**：仅底层 `ateng-boot-satoken` 提供该接口，`ateng-solid-server` 暂无任何实现类；且微服务网关使用集中鉴权 `ateng.cloud.gateway.security.exclude-paths`（`cloud-gateway/application.yml:L124-L127`） | **极易踩坑的跨态不对称点！** 在单体模式下实现 `SaTokenWhitelistProvider`（或直接 `@Anonymous`）能放行，但**在 Cloud 模式下网关 `SaTokenGatewayFilter` 不会感知下游 MVC/SPI Bean**，必须同步配置 `cloud-gateway` `exclude-paths` 与 `gateway-routes.json` |

### 3.4 外部底座 `ateng-cloud`（`v1.1.1`）关键机制实测

#### (1) WebFlux 网关转发 SSE 长连接、缓冲、超时与 `SA-SAME-TOKEN` 透传

- **流式零缓冲透传已原生具备**：
  - `ateng-cloud-gateway/.../filter/GatewayCryptoFilter.java:L135,L226-L229,L586,L594-L613,L678-L692`：当入站 `Accept` 为显式流式类型（`text/event-stream` / `octet-stream`）或出站响应 `Content-Type` 为 `MediaType.TEXT_EVENT_STREAM` 时，直接跳过 `DataBufferUtils.join` 请求/响应加解密缓冲包装，按原生响应式流随到随推。
  - `ateng-cloud-gateway/.../filter/GatewaySignGuardFilter.java:L442,L498,L503-L517`：同步识别 `MediaType.TEXT_EVENT_STREAM` / `event-stream` 绕过签名全包体缓冲。
  - `ateng-cloud-gateway/.../filter/GatewayAccessLogFilter.java:L56`：仅用 Reactor `doFinally` 记录耗时，不拦截或缓存响应流。
  - 集成测试佐证：`ateng-cloud-samples/sample-cloud-gateway/.../SampleGatewayTrafficGuardIntegrationTest.java:L94-L111` 实测验证了 `text/event-stream` 逐块零缓冲透传。
- **Sa-Token 鉴权与 `SA-SAME-TOKEN` 内部同源凭证透传**：
  - 过滤器顺序（`GatewayConstants.java:L206-L271`）：`GatewayHeaderSanitizeFilter`（`ORDER_HEADER_SANITIZE = HIGHEST_PRECEDENCE + 3`）先清理客户端外部伪造的 `Same-Token`、`SAME_TOKEN`、`SA-SAME-TOKEN`（`AtengGatewaySecurityProperties.java:L42-L44`）。
  - 随后 `SaTokenGatewayFilter`（`ORDER_SA_TOKEN = -100`，`SaTokenGatewayFilter.java:L88-L128,L642-L653`）按 `login-type-mappings`（`cloud-gateway/application.yml:L121-L123` 将 `/admin/**` 映射为 `admin`）完成登录态核验（白名单路径跳过登录校验），并在**放行的白名单及已登录流量上统一向下游注入 `Same-Token`、`SAME_TOKEN`、`SA-SAME-TOKEN`**，以及 `X-User-Id`、`X-Tenant-Id`。下游开启 `ateng.boot.satoken.same-token.enabled: true` + `global-check: true` 即可无缝通过。
- **关键阻塞性约束（`10s` 全局 `response-timeout` 与浏览端 SSE 鉴权）**：
  - `AtengGatewayAutoConfiguration.java:L117-L128` 基于 `AtengGatewayProperties.responseTimeout`（默认 `10s`，见 `AtengGatewayProperties.java:L36`）为底层 Reactor Netty `HttpClient` 注入全局 `.responseTimeout(...)`；且 **`ateng-solid-cloud-gateway/src/main/resources/application.yml:L91` 显式锁定 `response-timeout: 10s`**，`deploy/nacos/gateway-routes.json` 当前也无任何路由级超时覆写。
  - **影响**：一旦部署 `ext-realtime` SSE 长连接接口，若首包延迟或连接窗口受全局 `response-timeout` 限制且无周期性 SSE 心跳帧，极易触发网关 `10s` 超时断开；此外浏览端原生 `EventSource` 无法携带 `satoken-admin` 自定义 Header，若采用前端 `@microsoft/fetch-event-source` / 原生 `fetch` ReadableStream 携带 Header 则需在网关及下游确认长响应体不触发超时或响应压缩缓冲（注意 Tomcat `server.compression` 对 `text/event-stream` 默认不包含在 `mime-types` 中，见 `bootstrap/application.yml:L7-L15`）。

#### (2) OpenAPI / Swagger 网关聚合机制真实状况

- **实查结论（重要纠偏）**：`ateng-cloud/docs/adr/0006` 曾提出用 `springdoc-openapi-starter-webflux-ui` 在网关自动发现 Nacos 微服务 `/v3/api-docs`，但经全文检索 `ateng-cloud/pom.xml`、`ateng-cloud-gateway/pom.xml:L1-L85`、`sample-cloud-gateway/pom.xml:L1-L45` 及 `ateng-solid-cloud-gateway/pom.xml`，**`ateng-cloud` `v1.1.1` 的网关模块并未引入任何 `springdoc` 依赖或 Swagger 聚合配置 Bean**。
- `ateng-cloud-gateway` 实际交付的是 **`OpenApiGuardFilter` (`ORDER_OPENAPI_GUARD = HIGHEST_PRECEDENCE + 6`)**：识别 `/docs/**`、`/v3/api-docs/**`、`/swagger-ui/**`、`doc.html` 等路径（`OpenApiGuardFilter.java:L50-L199`），实现 `DISABLED`（404 熔断）、`BASIC`、`SA_TOKEN`、`PUBLIC` 四模鉴权与 `/docs` -> `targetPath`（默认 `/swagger-ui.html`）302 跳转（`SampleGatewayEcosystemIntegrationTest.java:L169-L178` 仅测试该 302 跳转）。
- 与 `ateng-solid` 自身契约对齐：`ateng-solid-server/docs/agents/contracts.md:L9` 明确后端不强依赖 `ateng-boot-openapi`，且所有壳 `application-prod.yml` 均显式关闭 `springdoc`/`knife4j`/`ateng.cloud.gateway.openapi.enabled=false`。若二期需要面向开放平台的网关统一聚合 Swagger UI，属于独立增强项，目前网关侧只具备安全守卫而不具备聚合开箱能力。

### 3.5 `ateng-solid-ext-*` 在微服务模式下的挂载策略对比：挂载入现有壳 vs 独立新微服壳

| 评估维度 | 方案 A：挂载入现有壳（`cloud-system` / `cloud-auth`） | 方案 B：新增独立微服壳（`ateng-solid-cloud-<ext>`） |
| :--- | :--- | :--- |
| **典型适用模块** | 中小体量业务/能力扩展：如 `ext-social`（拆分无库鉴权适配器进 `cloud-auth`，绑定落库与管理接口进 `cloud-system`）、`ext-datasource`/参数拓展、`ext-job` 管理台（若不跑重调度引擎或调度器本身内聚运行） | 高资源隔离、有状态或跨协议独占引擎：如独立长连接推送节点（百万 SSE/WebSocket 连接隔离，避免压垮 `cloud-system` Tomcat 线程池）、独立任务执行调度中心 |
| **ArchUnit 守卫冲突与改造** | 1. 绝不能把含 DB/MyBatis/Flyway 的代码塞进 `cloud-auth`（直接触发 `CloudAuthArchitectureGuardTest` 失败）；<br>2. 若扩展需增加 `cloud-auth` ➔ `cloud-system` 跨服务调用，必须向 `cloud.system.facade` 新增薄 `DubboFacade` 并更新 `EXPECTED_DUBBO_FACADE_COUNT = 4L`；<br>3. 全局 `ArchitectureGuardTest` 规则 16 需补充纳管 `io.github.atengk.solid.ext..` | 须新增第 4 套 `Cloud<Ext>ArchitectureGuardTest`；新增网关路由转发至 `lb://ateng-solid-cloud-<ext>`；同时按需选择是否接入 Dubbo（需分配 `30103+` Triple 端口）与 `ateng-solid-ext-*-api` 契约 |
| **Flyway 迁移与数据库** | **当前配置存在单历史表裁剪摩擦！** `cloud-system/application.yml:L58-L64` 仅配单一 `locations: [classpath:db/migration/system/{vendor}]` 与单一 `flyway_schema_history`。若各扩展直接追加到同一张 `flyway_schema_history`，一旦按项目裁剪部分扩展，后续升级会因版本缺口触发 `validate-on-migrate=true` 失败；必须利用 `ateng-boot-flyway`（需事先核验同库多 `table` 历史表目标配置）实现每扩展独立 `flyway_schema_history_<ext>` | 独立库或独立 Schema / 独立 `SOLID_FLYWAY_TABLE: flyway_schema_history_<ext>` 迁移，与核心 `sys_*` 迁移生命周期彻底解耦，但需新增运维初始化与数据源环境变量配置 |
| **Nacos / 网关路由 / 鉴权** | 仅需在 `deploy/nacos/gateway-routes.json` 增加或复用 `/admin/<ext>/**` ➔ `lb://ateng-solid-cloud-system`（或 `cloud-auth`）路由；免登录白名单同步追加到 `cloud-gateway/application.yml` `exclude-paths` | 需新增 `deploy/nacos/ateng-solid-cloud-<ext>.yaml`，更新 `gateway-routes.json`，并配置其独立 Redis/DB/S3 连接占位符与 Sa-Token `same-token` 全局校验 |
| **Docker / CI / 运维脚本成本** | **极低**：不新增镜像、不新增端口段、`Dockerfile`（`MODULE_PATH` 参数化构建）与 `compose.cloud.yaml` 三容器编排、`scripts/cloud.sh`、`release.yml` 均无需扩容容器实例 | **高成本重改**：须修改 `scripts/cloud.sh`（硬编码 `system`/`auth`/`gateway` 启动顺序与 `28100~28102`/`29100~29102` 端口映射）、`deploy/docker/Dockerfile`、`deploy/compose/compose.cloud.yaml`、`.github/workflows/release.yml`（硬编码 `target_dirs`、`-ne 4` JAR 计数、Docker 矩阵），且必须同步改造 `scripts/customize` 裁剪脚本 |

> **G1/G2 架构定调建议**：Phase 2 官方扩展**默认优先采用方案 A（按“无库认证 SPI 挂载 `cloud-auth` + 有库持久化与控制台接口挂载 `cloud-system`”）**，确保 `compose.cloud.yaml` 维持精简三服务壳；仅当明确规划独立长连接网关后置服务或独立分布式执行节点时，才审慎评估方案 B。

---

## 四、现有可观测与缓存指标复盘（聚焦“服务与缓存监控页”安全边界）

### 4.1 `ateng-solid-server` 可观测治理基线（`ADR-0007` + 源码核实）

1. **编译依赖物理隔离**（`ateng-solid-bootstrap/pom.xml:L39-L43`、`ateng-solid-cloud-*/pom.xml`、`ateng-solid-server/AGENTS.md:L20`）：
   - 仅启动宿主（`bootstrap`、`cloud-gateway`、`cloud-auth`、`cloud-system`）允许引入 `ateng-boot-observability`；5 个共享业务核**零 Actuator / Micrometer 编译依赖**。
2. **双端口物理隔离与 404 隐身防线**：
   - `application-prod.yml`（`bootstrap:L50-L65,L147-L151`、`cloud-gateway:L49-L65,L88-L96`、`cloud-auth:L37-L53,L101-L109`、`cloud-system:L56-L72,L150-L158`）：
     - 独立管理口与本机绑定：`management.server.port` 分别为 `29100` (`bootstrap`/`gateway`)、`29101` (`auth`)、`29102` (`system`)，统一绑定 `management.server.address: 127.0.0.1`。
     - 主业务端口（`28100~28102`）对 `/actuator/**` 完全不可达（由 `CloudGatewayProdObservabilityStealthTest.java:L79-L83` 端到端验证返回 `404`）。
     - 安全过滤（`ActuatorSecurityEvaluator.java:L101-L158`）：白名单收敛为 `[health, info, prometheus]`，且 `show-details=never`、`management.info.env.enabled=false`（`ObservabilityActuatorIntegrationTest.java:L106-L134` 验证无 `env/java/os` 泄漏）；`prod` 默认开启 `stealth-mode: true`，未授权访问 `/actuator/pre-stop`、`/actuator/atengGateway`、`/actuator/nacosService` 等端点一律返回 `404` 并触发安全审计事件，网关额外开启 `hyphenated-path: false` 防短横线旁路。
3. **当前已采集指标盘点**（`AtengMetricsAutoConfiguration.java:L42-L103`）：
   - `ateng-boot-observability` 自动装配全局 `application` / `env` 标签、基数熔断护栏（`maxMeterCardinality = 1000`）、受管线程池指标 `ateng_threadpool_*` 以及可选 `@ObservedMetric` 切面。

### 4.2 现有缓存机制与监控指标实况核查

1. **业务缓存用法**（`ateng-solid-bootstrap/application.yml:L178-L198`、`AdaptiveRedisSupport.java:L55-L125`、`DictDataCache.java`、`SysConfigCache.java`）：
   - `bootstrap` 与 `cloud-{auth,system}` 均启用 `ateng.boot.redis.two-level.enabled: true` 与 `caffeine` 依赖，通过 `TwoLevelCacheManager` 托管 `[satoken:permissions]`（L1 上限 5000）、`dict`（L1 上限 2000）、`config`（L1 上限 5000）三个两级缓存空间，写操作自动通过 Redis Pub/Sub 广播全节点淘汰 L1；测试态无 Redis 时平滑降级 `ConcurrentLruCache`。
2. **重要缺口实证（`ateng-boot-redis` 源码核查）**：
   - `CaffeineL1MemoryCache.java:L20-L28` 构建 `Caffeine.newBuilder().maximumSize(maxSize)` 时**并未调用 `.recordStats()`**，`L1MemoryCache.java:L10-L46` 仅暴露 `get/put/evict/clear/size()` 5 个方法；
   - 检索整个 `ateng-boot-redis` 源码未发现任何 `MeterBinder`、`MeterRegistry` 或 `CaffeineCacheMetrics` 集成。
   - **客观事实**：在当前 `ateng-boot:1.2.1` 基线下，**后端无法直接从现有组件读出 L1 本地缓存命中率（hitRate）、missCount 或淘汰数（evictionCount）**，仅能获取 `L1.size()` 与空间配置元信息；若需真实 L1 命中率，必须先遵循“底层零补丁”原则向 `ateng-boot-redis` 提通用增强（可选 `.recordStats()` + `TwoLevelCache` 统计视图 / `MeterBinder`）。

### 4.3 客观边界评估：在业务口 `/admin/**` 提供“轻量服务与缓存监控扩展页”

| 方案边界 | 是否破坏 `ADR-0007` 红线 | 客观评估与风险提示 |
| :--- | :--- | :--- |
| **反模式（严禁）**：业务口 `/admin/**` 或网关路由代理 `/actuator/**`、直接输出 `env`/`beans`/`mappings`/`threaddump`/`heapdump` 或 Redis `KEYS *` / 原始配置明文 | **严重打破红线！** | 1. 彻底击穿 `127.0.0.1:29100~29102` 物理端口隔离与 `stealth-mode` 防扫描防线，使内网拓扑、依赖指纹、运行配置暴露于公网或横向渗透面；<br>2. 无限制 `KEYS *` 会阻塞线上 Redis；读取任意 Key 值可能泄漏 Sa-Token 会话令牌或 `sys_config` 业务敏感值。 |
| **合规极简边界（可选扩展页定位）**：`ext-monitor`（或并入系统监控域）仅提供**受权限保护的业务态缓存治理 + 极简脱敏进程摘要** | **可兼容红线（需满足严格前置约束）** | 1. **零 Actuator 耦合**：不依赖 `ateng-boot-observability`，不通过 HTTP 反调 `/actuator`；<br>2. **只读脱敏服务摘要**：仅读取 JVM 运行态只读摘要（堆内存使用率、活跃线程数、运行时长、`BuildProperties` 版本号）与 Redis `INFO` 白名单安全指标（连接数、已用内存、命中/未命中统计，严禁暴露 `CONFIG`、`CLIENT LIST`、IP/端口/密码）；<br>3. **白名单受控缓存治理**：仅针对已登记白名单空间（`dict`、`config`、`[satoken:permissions]`）展示配置容量/TTL/当前 L1 条目数，利用受限游标 `SCAN`（强制前缀 + `count` 上限）巡检键名，默认脱敏掩码或禁止读取敏感空间 Value，并提供**按空间/指定键的分布式清除按钮**（复用 `TwoLevelCache.evict/clear` 触发 Pub/Sub 全节点 L1 淘汰）；<br>4. **多实例语义透明声明**：必须明确告知使用者——在 `ateng-cloud` 多副本部署下，业务口采集的 JVM 指标与 L1 条目数**仅代表本次负载均衡命中的单个实例**，只有 Redis L2 视图为集群全局一致视图。 |
| **基础设施级可观测替代路线（强烈推荐维持）** | **100% 契合 `ADR-0007`** | **全量实例 CPU/JVM/GC/Hikari/Lettuce/线程池/多副本对比与告警** 继续由内网 Prometheus + Grafana 抓取 `127.0.0.1:29100~29102/actuator/prometheus` 承担，**不在业务后台复制“低配版监控面板”**，管理后台内仅在需要运维自助清缓存/查在线用户/查任务日志时切入轻量业务治理页。 |

---

## 五、给 G1 / G2 架构决策（Gate）的硬约束清单

1. **G1（扩展目录与 UI 插槽架构决策）硬约束**：
   - 前端扩展模块置于 `src/modules/<ext>/` 时，必须**彻底禁止在任何公共 barrel（`src/{api,components,store}/index.ts`）中静态导入具体扩展**，否则物理裁剪删目录会直接导致 `vue-tsc` 编译崩溃；
   - VBen 端接入 `src/modules/<ext>/views/**/*.vue` 时，必须重写路由组件路径归一化函数以兼容 `sys_menu.component` 的短路径约定（绕开原 `^/views` 剥离逻辑），并在 `apps/web-solid/src/locales/index.ts` 补齐模块级语言包扫描接缝；
   - 顶栏与表单扩展统一走**“前端 `SolidSlotRegistry` + 后端能力探测接口驱动显隐”**，避免无插槽页面（如双端登录页、个人中心页、自研端顶栏）被后续扩展反复侵入修改。
2. **G2（裁剪、Cloud 挂载、底座缺口与监控边界决策）硬约束**：
   - **`customize` 快照哨兵先改后用**：在 `scripts/customize/guards.mjs` 与 `extensions-manifest.mjs` 实现扩展物理裁剪时，必须先扩展 `captureFoundationSnapshot` 支持按待删扩展路径排除 `beforeSnapshot` 扫描，否则裁剪任意使用底座能力的扩展都会触发“底座锚点减少”红线报错；且 Manifest 必须同步进入 `scripts/workspace.sh` `CUSTOMIZE_COMMON_FILES`。
   - **Cloud 扩展装配优先级**：默认将扩展拆分为“无库认证 SPI（入 `cloud-auth`）+ 数据/控制台接口（入 `cloud-system`）”，避免轻易新建独立微服务壳导致运维/CI/Dockerfile 复杂度成倍膨胀；若新增 `cloud-system` 跨服务 RPC 门面，须同步调整 `CloudSystemArchitectureGuardTest` 的 `EXPECTED_DUBBO_FACADE_COUNT = 4L` 硬断言；同时评估将 `io.github.atengk.solid.ext..` 纳入 `ArchitectureGuardTest` 规则 16 同源隔离守卫。
   - **网关与底座前提条件**：
     - 若二期含 SSE（`ext-realtime`），须提前在路由级别覆写网关 `response-timeout: 10s` 默认上限，并规划浏览端非 `EventSource` 鉴权方式与下游心跳；
     - 网关对外部白名单路径需显式同步 `ateng.cloud.gateway.security.exclude-paths`（不能指望单体内 `SaTokenWhitelistProvider` 自动穿透到 WebFlux 网关）；
     - 目前 `ateng-cloud-gateway` v1.1.1 仅含 `OpenApiGuardFilter` 而不含 `springdoc` 聚合；`ateng-boot-redis` 的 `CaffeineL1MemoryCache` 未开启 `.recordStats()` 且无缓存 Micrometer 指标——若确认需要“缓存命中率统计”或“多扩展独立 Flyway 历史表隔离”或“网关聚合文档”，须按底座优先红线先核实/推进 `ateng-boot`/`ateng-cloud` 通用增强，严禁上层打补丁；
     - 若决策保留“服务与缓存监控页”，须以 **不透传 `/actuator/**`、不暴露 `env`/JDBC/Redis 明文凭据、不对全库执行 `KEYS *`、明确多副本单节点语义** 为刚性合规红线。
