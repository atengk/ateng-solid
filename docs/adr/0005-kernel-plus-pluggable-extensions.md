# ADR-0005: “最小稳定内核 + 装配期可插拔扩展”框架扩展模型

- **状态**：`Accepted`
- **日期**：2026-11-20
- **修订**：2026-12-02（第二阶段演进升级：由纯装配期插拔升级为“装配期裁剪 + 运行期开关”双层可选全链路规范，对齐 `atengk/ateng-solid#121`）
- **作者**：Ateng
- **影响范围**：`ateng-solid` 全端内核与二期扩展域（`ateng-solid-server`、`ateng-solid-admin-web`、`ateng-solid-admin-web-vben`、`scripts/customize`）

---

## 1. 背景与痛点

`ateng-solid` 面向企业级二次开发，既需要开箱即用的基础管理功能，又必须在后续演进中接入 OAuth2 第三方登录、站内信/实时消息、定时任务、多数据源以及各类行业业务模块（`biz-*`）。若处理不当极易落入两类极端：
1. **耦合堆积**：将全部扩展逻辑硬写进核心 `auth` / `system` 与前端基础视图中，导致无需该功能的项目背负大量冗余依赖与死代码，且二开后内核无法升级；
2. **过度热插拔**：强行引入 OSGi、自定义 ClassLoader 热加载或前端微前端（qiankun / Module Federation），带来远超管理台收益的类加载隔离复杂度、上下文割裂与性能开销。

---

## 2. 核心决策

1. **采用“装配期可插拔（Assembly-Time Pluggable）”而非运行期热插拔**：
   - **后端**：核心 5 模块（`common`/`system-api`/`system`/`auth`/`bootstrap`）作为不可拆的稳定内核保持一体；扩展特性（`ateng-solid-ext-*`）与行业业务（`ateng-solid-biz-*`）做为独立 Maven 子模块，通过 Spring Boot `AutoConfiguration.imports` + `@ConditionalOnProperty` 在启动壳 `pom.xml` **增减 Maven 依赖即可插拔**（仅允许向内依赖 `common` 与 `*-api`，严禁反向依赖或修改 `auth`/`system`）。
   - **前端**：在单一 Vite SPA 内定义轻量 `SolidFeatureModule` 契约，扩展特性内聚于 `src/modules/<feature>/`（自包含 `api`/`views`/`stores`/`routes`），由核心通过 `import.meta.glob` 自动扫描注册并受开关/后端下发菜单驱动，**增删目录或关闭开关即可插拔**，由 Vite Tree-shaking 自动剔除未启用产物。
2. **内核与扩展归属界限**：
   - **最小稳定内核（不可插拔）**：管理端认证会话（账密登录/验证码/个人中心/在线会话）、可开关多租户与套餐、部门/岗位/角色/菜单/用户与 `@DataScope`、静态枚举/动态字典/系统参数、登录与操作审计、前端基础布局壳与动态路由框架；
   - **官方可插拔扩展（二期按需装配）**：第三方登录（`ext-social`）、站内信与 WebSocket/SSE（`ext-realtime`）、定时任务调度控制台（`ext-job`）、多数据源（`ext-datasource`）等；
   - **行业二开扩展（`biz-*`）**：全部业务领域实现。
3. **内核预留 4 项轻量插拔 SPI（零改源码接入）**：
   - **认证策略 SPI (`AuthGrantHandler`)**：核心 `auth` 内置 `password` 处理器并按 `grantType` 自动路由全部容器 Bean，后续扩展短信/社交登录零修改 `auth` 源码；
   - **领域事件端口 (`DomainEventPublisher` + `@EventListener`)**：生命周期动作广播事件，扩展模块被动订阅响应；
   - **安全白名单与枚举汇聚**：扩展模块通过 `SaTokenWhitelistProvider` SPI 注册匿名路径，通过 `@IBaseEnum` 自动进入静态枚举字典端点；
   - **模块级独立 Flyway 迁移**：带库表的扩展模块自持 `classpath:db/migration/<module>/` 与独立 `table` 历史表（依托 `ateng-boot-flyway` 多数据源/多目标能力），严禁改写内核迁移序列。
4. **核心实体防侵入扩展红线**：
   - 扩展模块需要向 `sys_user` / `sys_tenant` 等内核主体追加业务属性时，**严禁修改内核表结构与实体类**，统一通过独立扩展子表（`ext_*` / `biz_*`，以 `user_id` 等 `1:1`/`1:N` 关联）实现，保障框架内核平滑升级。
5. **规划期与 UI 插槽克制原则**：
   - 首期保持工程精简，不提前创建空的 `ext-*`、`biz-*` 模块或空目录；前端仅在核心页（如登录页/个人中心）按需预留轻量 Extension Slot，不提前造重型插件引擎。

### 2.1 第二阶段演进修订：双层可选与全链路可插拔规范（2026-12-02）

结合第二阶段实践要求（装配期自由勾选裁剪、运行期按需启用、严禁强行使用），在既有装配期插拔模型上增量锁定以下 **9 项全链路规范契约**（对齐 `atengk/ateng-solid#121`）：

1. **双层可选（Opt-in Pluggability）**：开发者在装配期可增删 Maven 模块与前端扩展目录，并在 `customize.sh --mode full` 执行物理裁剪；运行期全部官方扩展的总开关 `ateng.solid.ext.<id>.enabled` 在代码与默认配置中**统一默认为 `false`**（关闭时跳过装配 Controller、独立 Flyway 迁移、定时任务与实时端点；本仓 `dev` 联调按需显式置 `true`）。
2. **极简能力探测接缝与向后兼容**：
   - 新增匿名只读接口 `GET /admin/auth/login-config`（聚合 `tenantEnabled`、`captchaEnabled`、`enabledExtensions`、`enabledGrantTypes` 及允许公开的登录扩展元数据），驱动双轨前端登录页扩展插槽；
   - 既有 `GET /admin/auth/captcha` 保持 100% 向后兼容；
   - `GET /admin/auth/info`（`AdminProfileVO`）增量新增 `enabledExtensions: List<String>`（空集合兜底 `[]`），驱动顶栏与个人中心插槽。
3. **`SolidExtensionDescriptor` 单源 SPI 与 Cloud 跨壳并集聚合**：在 `ateng-solid-common` 定义 `SolidExtensionDescriptor`（仅当 `ateng.solid.ext.<id>.enabled=true` 时注册 Bean），在 `ateng-solid-system-api` 暴露 `system` 侧已启用扩展查询；单体态直接内存收集，Cloud 态由 `ateng-solid-cloud-auth` 收集本壳并经 Dubbo（附短缓存）与 `ateng-solid-cloud-system` 求并集。
4. **同库多扩展独立多方言 Flyway 迁移（零补丁原则）**：遵循 [ADR-0004](./0004-foundation-driven-framework-coevolution.md)，将同库多模块独立迁移（`FlywayModuleRegistration` SPI + 独立历史表 `flyway_schema_history_ext_<id>` + 自动复用 `{vendor}` 方言解析与 `ProductionSafetyGuard`）正式登记为 `ateng-boot-flyway` 底座通用增强（见 [底层基础设施待增强清单](../specs/foundation-enhancements-checklist.md) `B35`）；每个有库扩展自持 `classpath:db/migration/ext_<id>/{vendor}/`，独立历史表自动登记至多租户 `ignore-tables`。
5. **扩展确定性种子号段、菜单隔离与空目录剪枝**：在 `< 100,000` 保留号段中划定 **`50000 ~ 89999`** 归官方扩展确定性种子专用（每扩展分配 `1000` 连续 ID，统一覆盖菜单、字典与参数种子，集中登记于 [contracts.md](../agents/contracts.md)；`90000 ~ 99999` 预留给行业二开 `biz-*`）；扩展通过自身独立 Flyway 幂等写入 `sys_menu`（零改动内核 `sys_menu` 表结构、严禁写入内核 `V1.0.1__system_init_seed.sql`），按语义挂入已有内核一级目录或自带 `/ext/<id>` 一级目录；运行期按 `component` 前缀 `ext/<id>/` 与 `perms` 前缀 `ext:<id>:` 过滤停用扩展，并对无任何可见子菜单的 `M` 空目录执行递归剪枝。
6. **后端模块拓扑、错误码分段与 Cloud 归口三壳**：统一命名 `ateng-solid-ext-<id>`、根包 `io.github.atengk.solid.ext.<id>..`，仅向内依赖 `common`、`system-api` 及对应按需底座并纳入 `ArchitectureGuardTest` 规则 16 防污染守卫；6 位业务错误码划定 **`110000 ~ 199999`** 归官方扩展域（每扩展 `1000` 码段），**`200000+`** 预留给行业二开；Cloud 态默认归口挂载至 `ateng-solid-cloud-auth`（无库认证 SPI）与 `ateng-solid-cloud-system`（有库持久化与管理控制台），维持精简三壳拓扑（放宽或动态化 `CloudSystemArchitectureGuardTest` 的 `EXPECTED_DUBBO_FACADE_COUNT` 硬断言），仅高资源隔离或独立引擎诉求才破例单拆微服务壳。
7. **匿名白名单双端显式登记红线**：扩展若包含匿名端点（如 `/admin/auth/login-config`、OAuth 回调、SSE 握手等），必须同时完成下游 `@Anonymous`/白名单 SPI、`cloud-gateway` `exclude-paths`（含 Nacos 模板）以及 `extensions-manifest.mjs` 清单的同步登记。
8. **双轨前端对称扩展契约**：严守 [ADR-0010](./0010-dual-admin-web-vben-architecture.md) 零跨端共享包，自研端与 VBen 端扩展均独立内聚于 `src/modules/ext-<id>/`（VBen 位于 `apps/web-solid/src/modules/ext-<id>/`），严禁核心代码或 barrel 文件静态 `import` 具体扩展；动态页面路径统一 **`ext/<id>/<page>/index`**（补齐双端 `../modules/*/views/**/*.vue` 扫描，并修复 VBen `normalizeComponentPath` 硬剥 `^/views` 与模块语言包扫描接缝）；仅在登录页（`login-extra`）、顶栏（`header-right`）、个人中心（`profile-tab`）3 处核心壳挂接轻量异步 `SolidSlotRegistry`。
9. **`customize.sh` 声明式扩展裁剪边界**：新增纳入 `scripts/workspace.sh` `CUSTOMIZE_COMMON_FILES` 同步的声明式清单 `extensions-manifest.mjs`（升级至 `SCHEMA_VERSION = '1.2'`，向下兼容 `1.1`），改造 `guards.mjs` `captureFoundationSnapshot` 在采集前跳过待删扩展目录防误杀；仅 `--mode full` 支持物理删除扩展模块源码，`--mode brand` 保持框架结构可升级性、仅支持调整运行期 `enabled` 默认值（配套详细联动修订见 [ADR-0008](./0008-scaffold-customization-and-agent-handoff.md) 与 [contracts.md](../agents/contracts.md)）。

---

## 3. 后果与权衡

- **优点**：兼具极简维护成本与高度模块化裁剪能力；与 `ateng-cloud` 同源并存架构完全正交（独立 `biz-*` 模块既可随单体装配，也可单独挂接成微服务）；保障核心框架零冲突升级。
- **代价**：扩展业务若需向主列表补充展示字段或向核心表单加控件，需通过聚合查询/子表接口或前端扩展插槽对接，不允许图省事直接改核心表或核心 Controller。
