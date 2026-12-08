# 第二阶段 Wave 2 详细实施规格 — Spec 7B：平台级轻量定时任务与执行日志管理 (`ext-job-local`)

> **文档状态**：`待编码 · 已完成 /grill-with-docs 与 /to-spec 评审（关联主工单 #175）`（依据 [`AGENTS.md`](../../AGENTS.md) 重型任务门禁；本规格细化承接下游实施工单 `T1 ~ T6`，严守无业务源码提前侵入）。
>
> **上游蓝图与决策真源**：[Wave 2 总蓝图](./phase2-wave2-extensions-blueprint.md) · [R1 一手任务调度调研](./_research/phase2-wave2-job-and-snailjob-capabilities.md) · [`ADR-0005`](../adr/0005-kernel-plus-pluggable-extensions.md) · [`ADR-0014`（轻量定时任务白名单执行、异步日志与集群同步架构决策）](../../ateng-solid-server/docs/adr/0014-ext-job-local-whitelist-and-sync-architecture.md) · [`ateng-solid-ext-job-local/CONTEXT.md`](../../ateng-solid-server/ateng-solid-ext-job-local/CONTEXT.md) · [`contracts.md`](../agents/contracts.md) · [`foundation-enhancements-checklist.md`](./foundation-enhancements-checklist.md)
>
> **关联路线图与上游底座单**：[`atengk/ateng-solid#159`](https://github.com/atengk/ateng-solid/issues/159) / [`#164`](https://github.com/atengk/ateng-solid/issues/164) / [`#175`](https://github.com/atengk/ateng-solid/issues/175) · 上游底座 `B38`（[`atengk/ateng-boot#1206`](https://github.com/atengk/ateng-boot/issues/1206)，已合入 `ateng-boot dev` 提交 `f8940d6f` 并刷新至本地 `1.2.2-SNAPSHOT`）

---

## 1. 范围收敛、模块边界与非目标

### 1.1 本期交付范围（Spec 7B）

1. **共享内核最小增量接缝（`ateng-solid-system-api` / `ateng-solid-system` / `ateng-solid-cloud-system`）**：
   - 在 `RemoteTenantService`、`RemoteTenantServiceImpl` 与 `RemoteTenantDubboFacade` 增量新增 `listAvailableTenantIds()`，实时查询当前未软删、状态正常且未过授权有效期的租户主键清单（含平台默认租户 `0`），供 `JobTenantMode.ITERATE` 全租户轮询模态使用；
   - 菜单树权限零侵入沿用系统内核现有规则，不新增或改动跨扩展公共包。
2. **官方可插拔扩展 `ext-job-local`（平台级轻量定时任务与执行日志管理）**：
   - 新建独立后端模块 `ateng-solid-ext-job-local`（根包 `io.github.atengk.solid.ext.job.local..`），独占错误码段 **`114000 ~ 114999`**（实际分配 `114001 ~ 114012`）、独立多方言迁移 `ext_job_local/{vendor}`（历史表 `flyway_schema_history_ext_job_local`，顺位 `order = 120`）与 `2000 基础配置` 下平台专属菜单种子 **`53000 ~ 53006`**；
   - 单体装配于 `ateng-solid-bootstrap`，Cloud 微服务态归口装配于 `ateng-solid-cloud-system`，并在边缘网关声明独立路由 `solid-ext-job-local`（`/admin/ext/job-local/**`，零匿名白名单）；
   - 建立 `JobSource` 分层边界（`STATIC` / `DYNAMIC`）与 `SolidLocalJobHandler` 白名单执行 SPI、有界异步手动触发、双重保留键剥离与 `PARAM` 独立 `targetTenantId` 校验、平台无租户全局双表（`ext_job` / `ext_job_log`）、有界异步微批日志与单调 `last_*` 集群快照、单源内置清理任务 `@LocalJob("extJobLocalLogCleanupJob")`（ANSI 两步零方言分批删除）、`ExtJobLocalEnvironmentPostProcessor` 单开关防呆以及无副作用内置处理器 `solidDemoEchoHandler`。
3. **双轨管理后台、容器编排与脚手架裁剪闭环**：
   - 自研端（`ateng-solid-admin-web/src/modules/ext-job-local/`）与 VBen 生态端（`ateng-solid-admin-web-vben/apps/web-solid/src/modules/ext-job-local/`）零源码共享对称实现“单主表 + 三弹层”控制台；
   - 同步登记 `deploy/compose/.env.example`（`EXT:JOB_LOCAL_COMPOSE`）、双端后端配置与 Nacos 模板（`EXT:JOB_LOCAL_CFG` / `JOB_LOCAL_DEP`）、`scripts/customize/extensions-manifest.mjs` 与全栈双驱动 `e2e/` 黑盒用例。

### 1.2 明确非目标（Out of Scope）

1. **严禁自由文本 `invoke_target` 反射或 SpEL 执行**：后台不存储任何类名、方法名或脚本表达式，也不开放任意 Spring Bean 反射调用；
2. **不向普通业务租户开放自助定时任务**：`53000` 菜单与 `/admin/ext/job-local/**` 接口严格限平台默认租户管理员使用；
3. **不实现跨扩展通知告警联动**：不与 `ext-notice` 或短信/邮件扩展建立告警耦合（各扩展保持 `requiresExtensions: []`）；
4. **不引入 `ext-job-snail` / `ext-job-xxl` 外置重型调度**：维持 [Wave 2 总蓝图](./phase2-wave2-extensions-blueprint.md) §1.2 裁出边界；
5. **不直接修改 `ateng-boot` 上游底座源码**：`B38` 已合入底座 `dev`；若需锁版发布须等待 `ateng-boot` 正式发版；
6. **不支持手工清理接口传入 `0` 天全表清空**：`retentionDays` 强制限定 `1 ~ 365`。

---

## 2. 共享内核最小增量接缝与平台隔离边界

### 2.1 `RemoteTenantService#listAvailableTenantIds()`

在 `ateng-solid-system-api` 的 `RemoteTenantService` 增量新增方法（仅 1 处契约增量，无新增 DTO）：

```java
/**
 * 查询当前系统中所有有效可用租户主键列表（未逻辑删除、状态正常且尚未过授权有效期，按主键升序排列，包含平台默认租户 {@code 0}）。
 *
 * @return 可用租户主键集合（无匹配时返回空集合，严禁返回 {@code null}）
 */
List<Long> listAvailableTenantIds();
```

- **实现规范（`RemoteTenantServiceImpl`）**：
  1. 在 `TenantContextHolder.runWithoutTenant(...)` 中查询 `SysTenant`（仅投影 `SysTenant::getId`），条件为 `status = CommonStatusEnum.NORMAL.getCode()`（`0`）且 `(expireTime IS NULL OR expireTime > now)`，`orderByAsc(SysTenant::getId)`；
  2. 直接实时查库、**不引入本地缓存**，确保租户被停用、软删或过期后下一次周期轮询立即停止向其投递任务；无匹配时保底返回 `Collections.emptyList()`；
  3. 同步在 `ateng-solid-cloud-system` 的 `RemoteTenantDubboFacade` 补齐 1:1 透传。
- **底座 `TenantProvider` 桥接（`ext-job-local`）**：
  - 注册 `SolidTenantProvider implements TenantProvider`（声明于 `ExtJobLocalAutoConfiguration`，先于底座装配）：
    - 当 `SolidTenantProperties` 未启用多租户（`!enabled`）时：直接返回 `List.of(SolidConstants.PLATFORM_TENANT_ID_STR)`（即 `["0"]`，不触发数据库或 Dubbo 查询），保证单租户模式下 `JobTenantMode.ITERATE` 任务仍能为默认租户 `0` 执行一次；
    - 当开启多租户时：委托 `RemoteTenantService#listAvailableTenantIds()` 并转为字符串主键列表返回（空安全兜底 `Collections.emptyList()`）。

### 2.2 平台专属菜单与接口在观察态的边界声明

- **菜单零侵入内核**：内核 `RemotePermissionServiceImpl#getRouteMenusByUserId` 按工作租户 `effectiveTenantId == 0` 判定是否展示 `platform_only = 1` 菜单。本扩展严格保持该实现零修改——普通租户永远不可见 `53000 定时任务`，超级管理员在平台视角可见，切入业务租户观察态时随租户/套餐/菜单管理等其他 `platform_only = 1` 菜单同步收起。
- **管理接口按真实归属租户守卫**：`ExtJobLocalController` 统一校验：
  1. 管理端会话已登录（`LoginHelper.isLogin(SolidConstants.ADMIN_LOGIN_TYPE)`）；
  2. 会话真实归属租户主键 `LoginHelper.getTenantId(SolidConstants.ADMIN_LOGIN_TYPE)` 等于 `"0"`（多租户关闭且会话缺失租户键时按 `SolidConstants.PLATFORM_TENANT_ID` 处理，否则非 `"0"` 一律抛出 `403 FORBIDDEN`）；
  3. 命中各端点 `@SaCheckPermission("ext:job-local:*")`；
  4. **忽略 `X-Tenant-Id` 观察态请求头**，业务服务始终操作平台全局无租户台账与日志（`ext_job`、`ext_job_log`），使超级管理员即使携带观察态头直调 `/admin/ext/job-local/**` 仍保持平台全局运维视角。

---

## 3. `ateng-solid-ext-job-local` 后端详细设计

### 3.1 模块坐标、依赖边界、环境预处理与生产防呆

| 维度 | 规范值 |
| :--- | :--- |
| **Maven 坐标** | `io.github.atengk:ateng-solid-ext-job-local`（在 `ateng-solid-server/pom.xml` 注册 `<module>` 与 `<dependencyManagement>`） |
| **根包名** | `io.github.atengk.solid.ext.job.local..` |
| **允许向内依赖** | `ateng-solid-common`、`ateng-solid-system-api`、`ateng-boot-job-local`、`ateng-boot-web`、`ateng-boot-mybatis-plus`、`ateng-boot-satoken`、`ateng-boot-flyway`、`org.springframework.boot:spring-boot-starter-data-redis`（`optional=true`）、`jakarta.validation-api` |
| **禁止依赖（ArchUnit 守卫）** | 严禁依赖 `ateng-solid-auth`、`ateng-solid-security`、`ateng-solid-system`、`ateng-solid-bootstrap`、`ateng-cloud-*`、Dubbo；严格遵守 `ArchitectureGuardTest` 规则 16 / 18（禁止字段注入、`@Value`、`@RefreshScope`，所有 HTTP 映射方法显式标注 `@SaCheck*`） |
| **宿主装配** | 单体装配：`ateng-solid-bootstrap/pom.xml`；Cloud 装配：`ateng-solid-cloud/ateng-solid-cloud-system/pom.xml` |
| **错误码分配** | **`114000 ~ 114999`**（实际分配 `114001 ~ 114012`） |
| **菜单种子号段** | **`53000 ~ 53999`**（实际分配 `53000 ~ 53006`，均设 `platform_only = 1`） |

#### 3.1.1 `SolidExtensionDescriptor` 注册边界

仅当 `ateng.solid.ext.job-local.enabled=true` 时注册 `SolidExtensionDescriptor` Bean：
- `getExtensionId()`：`"job-local"`
- `exposeBeforeLogin()`：`false`
- `isMonolithOnlyForFrontend()`：`false`
- `isTenantPackageGated()`：`false`（平台专属能力，不进普通租户套餐授权，由 `platform_only=1` 与 `ownerTenantId==0` 守卫隔离）

#### 3.1.2 `ExtJobLocalEnvironmentPostProcessor` 单开关收敛

注册于 `META-INF/spring.factories`（`org.springframework.boot.env.EnvironmentPostProcessor`），执行顺位 `Ordered.LOWEST_PRECEDENCE - 20`（早于任何外部覆盖后生效，确保读到 YAML 与环境变量后准确收敛）：

1. **未显式开启态（`ateng.solid.ext.job-local.enabled` 非 `true`）**：
   - 使用 `propertySources.addFirst(new MapPropertySource("atengSolidExtJobLocalOverride", ...))` 强置写入 `ateng.boot.job.local.enabled = false`；
   - 彻底覆盖底座 `JobLocalProperties.enabled = true`（`matchIfMissing = true`）默认值，确保关闭扩展时零调度线程池创建、零 `@LocalJob` 扫描。
2. **显式开启态（`ateng.solid.ext.job-local.enabled = true`）**：
   - 使用 `propertySources.addLast(new MapPropertySource("atengSolidExtJobLocalDefaults", ...))` 以低优先级注入安全默认值（允许运维通过 YAML 或环境变量按需覆盖）：
     - `ateng.boot.job.local.enabled = true`
     - `ateng.boot.job.local.log-cleanup-interval = 0s`（关闭底座写入热路径清理，防双清理打架）
     - `ateng.boot.job.local.cluster-sync.enabled = true`
     - `ateng.boot.job.local.cluster-sync.type = AUTO`（有 Redis 自动激活 Pub/Sub，无 Redis/单测降级 `Noop`）
     - `ateng.boot.job.local.actuator.enabled = false`（关闭无 `@SaCheck*` 的 `/actuator/localjobs` 旁路）
     - `ateng.boot.job.local.persist-cluster-locked-log = false`
     - `ateng.boot.job.local.allow-context-override-from-params = false`
     - `ateng.boot.job.local.prefer-database-config = true`
3. **`prod` 强依赖 Fail-Fast**：
   - 当激活 `prod` / `production` / `prod-*` / `prod_*` Profile 且显式覆盖 `ateng.boot.job.local.cluster-lock.type=REDIS` 或 `cluster-sync.type=REDIS` 但容器缺少 `StringRedisTemplate` / `RedisConnectionFactory` 时，直接复用底座 `B38` `AtengJobLocalAutoConfiguration` 抛出的 `IllegalStateException` 启动期 Fail-Fast 阻断（不再另造重复检查器）。

---

### 3.2 数据建模与独立多方言 Flyway 迁移

- **Flyway 注册**：`FlywayModuleRegistration` 使用 `ExtensionFlywayConventions.moduleName("job-local")`（`ext_job_local`）、`locations("classpath:db/migration/ext_job_local/{vendor}")`、`table("flyway_schema_history_ext_job_local")`、`baselineOnMigrate(true)`、`baselineVersion("0")`、`order = ExtensionFlywayConventions.DEFAULT_MODULE_ORDER + 20`（`120`）。
- **多租户忽略表白名单 SPI**：注册 `TenantIgnoreTableProvider` Bean 返回 `Set.of("ext_job", "ext_job_log")`（独立历史表 `flyway_schema_history_ext_job_local` 已由底座自动豁免），彻底确保两张平台全局表免受 MyBatis-Plus 行级租户过滤拦截。

#### 3.2.1 台账表 `ext_job`（继承 `BaseLogicEntity`，无 `tenant_id`）

| 列名 | MySQL 类型 | PostgreSQL 类型 | 约束 / 默认值 | 说明 |
| :--- | :--- | :--- | :--- | :--- |
| `id` | `BIGINT` | `BIGINT` | `NOT NULL PRIMARY KEY` | 64 位雪花主键 |
| `job_name` | `VARCHAR(120)` | `VARCHAR(120)` | `NOT NULL` | 任务唯一名称（创建后不可改） |
| `job_source` | `VARCHAR(16)` | `VARCHAR(16)` | `NOT NULL` | 任务来源（`STATIC` / `DYNAMIC`） |
| `handler_code` | `VARCHAR(100)` | `VARCHAR(100)` | `NULL` | 白名单处理器编码（`DYNAMIC` 必填，`STATIC` 为空） |
| `trigger_type` | `VARCHAR(32)` | `VARCHAR(32)` | `NOT NULL` | 触发类型（`CRON` / `FIXED_RATE` / `FIXED_DELAY`） |
| `cron_expression` | `VARCHAR(100)` | `VARCHAR(100)` | `NULL` | 标准 Spring 6 位 Cron 表达式 |
| `fixed_rate_ms` | `BIGINT` | `BIGINT` | `NULL` | 固定频率间隔（毫秒） |
| `fixed_delay_ms` | `BIGINT` | `BIGINT` | `NULL` | 固定延迟间隔（毫秒） |
| `initial_delay_ms` | `BIGINT` | `BIGINT` | `NULL` | 首次启动延迟（毫秒） |
| `strategy` | `VARCHAR(32)` | `VARCHAR(32)` | `NOT NULL DEFAULT 'DISCARD'` | 重叠并发防卫策略 |
| `timeout_ms` | `BIGINT` | `BIGINT` | `NULL` | 单次执行硬超时阈值（毫秒） |
| `max_retries` | `INT` | `INT` | `NOT NULL DEFAULT 0` | 最大重试次数 |
| `retry_interval_ms` | `BIGINT` | `BIGINT` | `NOT NULL DEFAULT 1000` | 重试退避间隔（毫秒） |
| `cluster_lock` | `TINYINT` | `SMALLINT` | `NOT NULL DEFAULT 0` | 是否开启集群互斥锁（`0` 关 / `1` 开） |
| `cluster_lock_lease_ms` | `BIGINT` | `BIGINT` | `NOT NULL DEFAULT 300000` | 集群互斥锁租约时长（毫秒） |
| `cluster_lock_min_hold_ms` | `BIGINT` | `BIGINT` | `NULL` | 集群互斥锁最小持有时长（毫秒） |
| `fallback_method` | `VARCHAR(100)` | `VARCHAR(100)` | `NULL` | 静态注解声明的超时降级方法名（只读） |
| `tenant_mode` | `VARCHAR(32)` | `VARCHAR(32)` | `NOT NULL DEFAULT 'IGNORE'` | 多租户调度模态（`IGNORE` / `PARAM` / `ITERATE`） |
| `tenant_concurrency` | `INT` | `INT` | `NOT NULL DEFAULT 1` | 全租户轮询并发度 |
| `status` | `VARCHAR(32)` | `VARCHAR(32)` | `NOT NULL DEFAULT 'RUNNING'` | 运行生命周期状态（`RUNNING` / `PAUSED`） |
| `description` | `VARCHAR(500)` | `VARCHAR(500)` | `NULL` | 任务业务描述 |
| `default_params` | `TEXT` | `TEXT` | `NULL` | 动态任务持久化默认 JSON 参数（对象字符串，`<= 16KB`） |
| `remark` | `VARCHAR(500)` | `VARCHAR(500)` | `NULL` | 运维备注 |
| `last_fire_time` | `DATETIME` | `TIMESTAMP` | `NULL` | 集群最近触发时间（单调回写，不改人工更新时间） |
| `last_finish_time` | `DATETIME` | `TIMESTAMP` | `NULL` | 集群最近完成时间 |
| `last_duration_ms` | `BIGINT` | `BIGINT` | `NULL` | 集群最近执行耗时（毫秒） |
| `last_status` | `VARCHAR(32)` | `VARCHAR(32)` | `NULL` | 集群最近执行终态 |
| `last_trace_id` | `VARCHAR(64)` | `VARCHAR(64)` | `NULL` | 集群最近执行链路追踪 ID |
| `last_result_msg` | `VARCHAR(500)` | `VARCHAR(500)` | `NULL` | 集群最近执行结果摘要 |
| `create_by` / `create_time` / `update_by` / `update_time` / `deleted` | 标准 `BaseLogicEntity` | 标准 `BaseLogicEntity` | `deleted BIGINT NOT NULL DEFAULT 0` | 逻辑删除回填主键 ID |

- **索引**：`uk_ext_job_name_deleted (job_name, deleted)`、`idx_ext_job_source (job_source)`。

#### 3.2.2 执行日志表 `ext_job_log`（物理硬删表，无 `tenant_id`、无 `deleted`）

| 列名 | MySQL 类型 | PostgreSQL 类型 | 约束 / 默认值 | 说明 |
| :--- | :--- | :--- | :--- | :--- |
| `id` | `BIGINT` | `BIGINT` | `NOT NULL PRIMARY KEY` | 64 位雪花主键（避免外露 UUID 与路由冲突） |
| `job_name` | `VARCHAR(120)` | `VARCHAR(120)` | `NOT NULL` | 关联任务唯一名称 |
| `trace_id` | `VARCHAR(64)` | `VARCHAR(64)` | `NOT NULL` | MDC 链路追踪 ID（关联底座 `JobExecutionRecord.traceId`） |
| `trigger_type` | `VARCHAR(32)` | `VARCHAR(32)` | `NOT NULL` | 触发来源（`CRON` / `FIXED_RATE` / `FIXED_DELAY` / `MANUAL`） |
| `fire_time` | `DATETIME` | `TIMESTAMP` | `NOT NULL` | 调度触发时间 |
| `finish_time` | `DATETIME` | `TIMESTAMP` | `NULL` | 执行完成时间 |
| `duration_ms` | `BIGINT` | `BIGINT` | `NULL` | 执行耗时（毫秒） |
| `status` | `VARCHAR(32)` | `VARCHAR(32)` | `NOT NULL` | 执行终态 |
| `retry_count` | `INT` | `INT` | `NOT NULL DEFAULT 0` | 实际重试次数 |
| `result_msg` | `VARCHAR(1000)` | `VARCHAR(1000)` | `NULL` | 有界截断结果摘要（最长 `1000` 字符） |
| `error_message` | `VARCHAR(1000)` | `VARCHAR(1000)` | `NULL` | 有界截断异常摘要（最长 `1000` 字符） |
| `error_stack` | `MEDIUMTEXT` | `TEXT` | `NULL` | 有界截断异常堆栈（上限 `64KB`；仅详情接口返回） |
| `logs_text` | `MEDIUMTEXT` | `TEXT` | `NULL` | 换行拼接实时执行日志（上限 `64KB`；仅详情接口返回） |
| `create_time` | `DATETIME` | `TIMESTAMP` | `NOT NULL` | 日志入库时间 |

- **索引**：`idx_ext_job_log_job_fire (job_name, fire_time DESC)`、`idx_ext_job_log_fire_time (fire_time)`。
- **实体与 DTO 布尔约定**：`ext_job.cluster_lock` 在 ORM Entity 中映射 `Integer`（`0` / `1`），对外 Request / VO 映射 `Boolean`（遵守 `contracts.md` §6）。

#### 3.2.3 菜单与按钮权限确定性种子（`53000 ~ 53006`）

在 MySQL 与 PostgreSQL 双库 `V1.0.0__ext_job_local_init.sql` 结尾通过 `FROM (SELECT 1 AS seed_anchor) t WHERE NOT EXISTS (SELECT 1 FROM sys_menu WHERE id = ...)` 幂等写入（全部标记 `platform_only = 1`，严格对齐 `ExtensionMenuMatcher` 三前缀规则）：

| ID | 父 ID | 类型 | 名称 / 路由 / 组件 / 权限码 | 排序 / 图标 |
| :---: | :---: | :---: | :--- | :--- |
| `53000` | `2000` | `C` | title=`定时任务`, name=`ExtJobLocal`, path=`/ext/job-local`, component=`ext/job-local/index` | `sort=5`, `icon='Timer'`, `keep_alive=1` |
| `53001` | `53000` | `F` | title=`任务查询`, perms=`ext:job-local:list` | `sort=1` |
| `53002` | `53000` | `F` | title=`任务新增`, perms=`ext:job-local:create` | `sort=2` |
| `53003` | `53000` | `F` | title=`任务修改`, perms=`ext:job-local:update` | `sort=3` |
| `53004` | `53000` | `F` | title=`任务删除`, perms=`ext:job-local:delete` | `sort=4` |
| `53005` | `53000` | `F` | title=`手动触发`, perms=`ext:job-local:trigger` | `sort=5` |
| `53006` | `53000` | `F` | title=`日志查询`, perms=`ext:job-local:log` | `sort=6` |

---

### 3.3 `JobSource` 分层边界、白名单 SPI 与内置处理器

#### 3.3.1 `SolidLocalJobHandler` SPI（`io.github.atengk.solid.ext.job.local.spi`）

```java
public interface SolidLocalJobHandler {

    /** 唯一不可变处理器编码（仅限 [a-zA-Z0-9._-]，供后台下拉选择与落库引用） */
    String getHandlerCode();

    /** 控制台展示名称 */
    String getDisplayName();

    /** 功能用途与参数说明 */
    default String getDescription() {
        return "";
    }

    /** 参数示例 JSON 对象字符串（供前端自动填充模板） */
    default String getDefaultParamsExample() {
        return "{}";
    }

    /**
     * 执行业务逻辑。
     *
     * @param context         底座执行上下文（含 traceId、jobName、fireTime、log()）
     * @param effectiveParams 经剥离保留键及浅合并后的不可变有效参数映射（保证非 null）
     * @return 结果摘要字符串、JobResult 或 null
     */
    Object execute(JobContext context, Map<String, Object> effectiveParams) throws Exception;
}
```

- 启动时由 `SolidLocalJobHandlerRegistry` 收集所有容器 Bean 并按 `handlerCode` 建只读索引表，若出现重复非空 `handlerCode` 则启动期抛 `IllegalStateException` Fail-Fast。

#### 3.3.2 `JobSource` 编辑/同步/删除与孤儿态矩阵

| 维度 | `STATIC`（代码 `@LocalJob`） | `DYNAMIC`（白名单动态任务） |
| :--- | :--- | :--- |
| **入库时机** | 底座扫描注册调 `DbJobMetadataRepository#save` 时首次落库 | 管理员通过 `POST /admin/ext/job-local` 创建 |
| **命名规范** | 兼容代码注解默认值（含 `#` 如 `ClassName#method`） | 创建时强校验 `^[a-zA-Z0-9][a-zA-Z0-9._-]{1,99}$`，创建后不可改 |
| **允许在线修改** | 仅 `triggerType` + 对应周期（`cron`/`fixedRateMs`/`fixedDelayMs`）、`status`（`RUNNING`/`PAUSED`）、`description`、`remark` | 除 `jobName` 外全量可改（含 `handlerCode`、`defaultParams`、策略/超时/重试/锁/租户模态等） |
| **禁改字段与处置** | 改动 `handlerCode`/`defaultParams`/`strategy`/`timeoutMs`/`maxRetries`/`retryIntervalMs`/`clusterLock*`/`tenantMode`/`tenantConcurrency` 时直接抛出 `114007` | 修改 `jobName` 抛出 `114012` |
| **底层同步方式** | 修改周期调 `updateCron` / `updateFixedRate` / `updateFixedDelay`，启停调 `pause` / `resume`（**严禁调用 `reload`**） | 修改调 `LocalJobTemplate#reload(jobName)` 触发本机重建及 `B38` `RELOAD` 跨副本同步 |
| **删除权限** | `REGISTERED` 状态**严禁删除**（抛 `114006`）；仅代码移出注解呈孤儿态 `UNREGISTERED` 时允许软删清理 | 允许软删：删库后调用 `LocalJobTemplate#remove(jobName)` 触发跨副本注销 |
| **异常孤儿态 (`JobRuntimeState`)** | 本节点注册表不存在对应任务 ➔ `UNREGISTERED`（禁启停、禁修改周期、禁触发） | 缺少对应 `handlerCode` 或未注册 ➔ `MISSING_HANDLER`（不自动删库；禁恢复、禁触发，允许编辑更换处理器或删除） |

#### 3.3.3 参数校验与合并规则

1. **合法性约束**：`defaultParams` 与触发 `params` 均必须为空或**顶层 JSON Object**（拒绝 JSON Array、纯标量或语法错误），序列化字节/字符长度不超过 `maxParamsLength`（默认 `16384`），否则抛 `114005`。
2. **保留键剥离**：无论是保存持久化 `defaultParams`、周期调度还是手动触发传入 `params`，服务端统一剥离顶层 `"traceId"`、`"userId"`、`"tenantId"`（防御上下文伪造）。
3. **浅合并规则**：
   - `DYNAMIC` 周期调度：直接将持久化 `defaultParams` 解析后剥离保留键传给 `SolidLocalJobHandler#execute`；
   - `DYNAMIC` 手动触发：解析 `defaultParams` 剥离保留键为底图；若请求 `params` 非空，剥离保留键后执行 `putAll` 顶层浅覆盖；
   - `STATIC` 手动触发：无持久化 `defaultParams`，直接将剥离保留键后的 `params` 映射传给 `LocalJobTemplate#trigger(jobName, sanitizedParams)`。

#### 3.3.4 两个开箱内置任务/处理器

1. **`solidDemoEchoHandler`（无副作用内置白名单处理器）**：
   - 仅当 `ateng.solid.ext.job-local.demo-handler-enabled=true` 时注册为 Spring Bean（基础与 `prod` 默认 `false`，`dev`/`test` 默认 `true`）；
   - 零数据库写、零外部网络请求；
   - 仅读取 3 个受控参数：`message`（超 `200` 字符截断）、`sleepMs`（裁剪到 `[0, 5000]` 区间）、`simulateFailure`（布尔，**仅非 `prod` Profile 生效**，`prod` 下强制忽略）；
   - 通过 `JobContext.log(...)` 记录当前线程生效的 `tenantId = TenantContextHolder.getTenantId()`、`userId = UserContextHolder.get()` 与实际生效参数键清单，方便 E2E 精确验证防伪上下文与参数浅合并。
2. **`extJobLocalLogCleanupJob`（内置静态清理任务）**：
   - 标注 `@LocalJob(name = "extJobLocalLogCleanupJob", cron = "0 30 3 * * ?", clusterLock = true, description = "定期分批清理过期定时任务执行日志")`（管理员可在台账在线修改 Cron 或启停，重启后由 `preferDatabaseConfig` 持久化保持）；
   - 执行时读取 `SolidExtJobLocalProperties.getLogRetentionDays()`，调用共享分批清理服务 `ExtJobLogCleanupService#cleanExpiredLogs(retentionDays)`。

---

### 3.4 HTTP API 契约（`/admin/ext/job-local`）

所有接口位于 `ExtJobLocalController`（`@RequestMapping("/admin/ext/job-local")`），全部强制校验会话 `ownerTenantId == 0L` 与对应 `@SaCheckPermission`。

| 方法与路径 | 权限码 | 审计/防护 | 入参 / 出参契约与关键语义 |
| :--- | :--- | :--- | :--- |
| `GET /page` | `ext:job-local:list` | — | Query：`current`, `size`, `jobName`, `jobSource`, `status`, `triggerType`；出参：`PageResult<JobInfoVO>`（叠加本地 `LocalJobTemplate` 实时 `nextExecutionTime`/`executing`/`clusterLocked`/`runtimeState`） |
| `GET /{id:\\d+}` | `ext:job-local:list` | — | Path：`id`；出参：`JobDetailVO`（含 `defaultParams`、`remark`、`handlerDisplayName` 及全部可编辑/只读字段；不存在抛 `114001`） |
| `POST` | `ext:job-local:create` | `@Idempotent`<br>`@OperateLog` | Body：`JobCreateRequest`（`jobName`, `handlerCode`, `triggerType`, `cronExpression`/`fixedRateMs`/`fixedDelayMs`, `initialDelayMs`, `strategy`, `timeoutMs`, `maxRetries`, `retryIntervalMs`, `clusterLock`, `clusterLockLeaseMs`, `clusterLockMinHoldMs`, `tenantMode`, `tenantConcurrency`, `status`, `description`, `defaultParams`, `remark`）；创建 `DYNAMIC` 任务，若重名抛 `114002`、成功调 `reload` 并返回雪花主键 `Long` |
| `PUT /{id:\\d+}` | `ext:job-local:update` | `@OperateLog` | Body：`JobUpdateRequest`；按 `JobSource` 分层校检（`STATIC` 禁改受保护字段抛 `114007`，`DYNAMIC` 禁改 `jobName` 抛 `114012`）；动态任务走 `reload`，静态任务走 `updateCron`/`updateFixedRate`/`updateFixedDelay` + 启停转换 |
| `DELETE /{ids}` | `ext:job-local:delete` | `@OperateLog` | Path：逗号分隔雪花 ID（上限 `50`）；遇仍为 `REGISTERED` 状态的 `STATIC` 任务整批拒绝抛 `114006`；`UNREGISTERED` 静态任务与全部 `DYNAMIC` 任务软删并调 `LocalJobTemplate#remove` 跨副本注销 |
| `PUT /{id:\\d+}/status` | `ext:job-local:update` | `@OperateLog` | Body：`{ status: "RUNNING" | "PAUSED" }`；`UNREGISTERED` 或 `MISSING_HANDLER` 状态不可操作抛 `114008`；分别调用 `LocalJobTemplate#resume` / `pause`（若目标状态已一致可幂等成功） |
| `POST /{id:\\d+}/trigger` | `ext:job-local:trigger` | `@RateLimiter`<br>`@OperateLog` | Body：`JobTriggerRequest { params?: string, targetTenantId?: Long }`；不可运行状态抛 `114008`；校验 JSON 与 `targetTenantId`，通过 `extJobLocalTriggerExecutor` 异步投递并返回 `JobTriggerAcceptedVO { jobId, jobName, triggerTime, accepted: true }`（满队抛 `114009`） |
| `GET /handlers` | `ext:job-local:list` | — | 出参：`List<JobHandlerOptionVO> { handlerCode, displayName, description, defaultParamsExample }` |
| `GET /cron-preview` | `ext:job-local:list` | — | Query：`cron`（必填）、`count`（默认 `5`，范围 `1 ~ 20`）；校验 Cron 非法抛 `114004`，返回 `CronPreviewVO { valid, nextExecutionTimes }` |
| `GET /cluster-status` | `ext:job-local:list` | — | 出参：`JobClusterStatusVO { nodeId, clusterLockType, clusterSyncEnabled, clusterSyncProvider, clusterSyncTopic, asyncLogQueueSize, asyncLogQueueCapacity, asyncLogDroppedCount }` |
| `GET /logs/page` | `ext:job-local:log` | — | Query：`current`, `size`, `jobName`, `status`, `triggerType`, `traceId`, `fireTimeStart`, `fireTimeEnd`；出参：`PageResult<JobLogVO>`（**不含 `errorStack` 与 `logs`**） |
| `GET /logs/{logId:\\d+}` | `ext:job-local:log` | — | Path：`logId`；出参：`JobLogDetailVO`（在 `JobLogVO` 基础上返回 `errorStack` 与按行拆分的 `logs: List<String>`；不存在抛 `114011`） |
| `POST /logs/clean` | `ext:job-local:delete` | `@OperateLog` | Body：`{ retentionDays: Integer }`（校验 `@Min(1) @Max(365)`）；执行一轮有界 ANSI 两步分批清理，返回 `{ deletedCount, batchLimitReached }` |

- **JSON 数字序列化保护**：`JobInfoVO`、`JobDetailVO`、`JobLogVO`、`JobLogDetailVO`、`JobClusterStatusVO` 与 `JobLogCleanResultVO` 中的全部时长、队列计数、重试次数及删除条数 `Long`/`long` 字段统一标注 `@JsonSerialize(using = NumericLongSerializer.class)`，避免全局 `long-to-string` 误转；而 `id`、`jobId`、`targetTenantId` 保持雪花 ID 字符串序列化契约。

#### 3.4.1 异步手动触发与多租户上下文绑定时序

```mermaid
sequenceDiagram
    participant UI as 管理端
    participant CTRL as ExtJobLocalController
    participant SVC as ExtJobLocalManageService
    participant POOL as extJobLocalTriggerExecutor
    participant ENG as LocalJobTemplate

    UI->>CTRL: POST /admin/ext/job-local/{id}/trigger { params, targetTenantId }
    CTRL->>SVC: 校验 ownerTenantId==0 & 权限
    SVC->>SVC: 校验非孤儿态、params 为合法 JSON 对象、剥离 traceId/userId/tenantId
    alt DYNAMIC 且 tenantMode == PARAM 且开启多租户
        SVC->>SVC: 校验 targetTenantId 非空并调用 RemoteTenantService.isTenantAvailable()
    else 其他情形
        SVC->>SVC: targetTenantId 强制锁定为 0L
    end
    SVC->>POOL: AsyncContext.wrap 捕获操作人 userId 后提交任务（满队抛 114009）
    SVC-->>UI: 200 OK { jobId, jobName, triggerTime, accepted: true }
    POOL->>POOL: 按 targetTenantId 绑定 TenantContextHolder.runWithTenant(...)
    POOL->>ENG: LocalJobTemplate.trigger(jobName, sanitizedParams)
    ENG-->>POOL: 生成独立 traceId、执行并写入异步日志缓冲
```

---

### 3.5 业务错误码（`ExtJobLocalResultCode`）与静态枚举（`IBaseEnum`）

#### 3.5.1 错误码明细（`114001 ~ 114012`）

| 错误码 | 枚举常量 | 默认提示文案 |
| :---: | :--- | :--- |
| `114001` | `JOB_NOT_FOUND` | `定时任务不存在` |
| `114002` | `JOB_NAME_EXISTS` | `任务名称已存在` |
| `114003` | `JOB_HANDLER_NOT_FOUND` | `白名单任务处理器不存在或已下线` |
| `114004` | `JOB_TRIGGER_INVALID` | `Cron 表达式或调度周期参数不合法` |
| `114005` | `JOB_PARAMS_INVALID` | `任务参数必须为合法 JSON 对象且不超过大小上限` |
| `114006` | `JOB_STATIC_DELETE_FORBIDDEN` | `仍在运行的静态注解任务不允许删除` |
| `114007` | `JOB_STATIC_FIELD_READONLY` | `静态注解任务仅允许修改触发规则、启停状态与描述` |
| `114008` | `JOB_RUNTIME_UNAVAILABLE` | `任务未在调度引擎注册或处理器缺失，当前仅支持只读或清理` |
| `114009` | `JOB_TRIGGER_QUEUE_FULL` | `手动触发队列繁忙，请稍后再试` |
| `114010` | `JOB_TARGET_TENANT_INVALID` | `目标租户不存在或不可用` |
| `114011` | `JOB_LOG_NOT_FOUND` | `任务执行日志不存在` |
| `114012` | `JOB_NAME_IMMUTABLE` | `任务名称创建后不允许修改` |

#### 3.5.2 静态枚举字典（实现 `IBaseEnum`，自动纳入 `/admin/system/enums`）

在 `io.github.atengk.solid.ext.job.local.enums` 下定义以下枚举，保持后端校验与双端下拉选项/标签展示单一真源：
- `JobSourceEnum`：`STATIC`（静态注解）、`DYNAMIC`（白名单动态）
- `JobRuntimeStateEnum`：`REGISTERED`（正常调度）、`UNREGISTERED`（注解已移除）、`MISSING_HANDLER`（处理器缺失）
- `JobLogStatusEnum`：`SUCCESS`（成功）、`FAILED`（失败）、`TIMEOUT`（超时）、`DISCARDED`（并发丢弃）、`SKIPPED_CLUSTER_LOCKED`（抢锁跳过）、`CLUSTER_LOCK_ERROR`（锁存储异常）
- 镜像底座枚举编码：`LocalJobStatusEnum`（`RUNNING`/`PAUSED`）、`LocalJobTriggerTypeEnum`（`CRON`/`FIXED_RATE`/`FIXED_DELAY`/`MANUAL`）、`LocalJobStrategyEnum`（`DISCARD`/`QUEUE`/`CONCURRENT`/`INTERRUPT`）、`LocalJobTenantModeEnum`（`IGNORE`/`PARAM`/`ITERATE`）

---

### 3.6 强类型配置 Schema（`SolidExtJobLocalProperties`）

前缀 `ateng.solid.ext.job-local`（`@Validated`）：

| 配置键 | 类型 | 默认值 | 校验与说明 |
| :--- | :--- | :--- | :--- |
| `enabled` | `boolean` | `false` | 扩展总开关（关闭时前置处理器压低底座引擎） |
| `log-retention-days` | `int` | `30` | 内置夜间清理任务保留天数（`1 ~ 3650`） |
| `log-clean-batch-size` | `int` | `1000` | 单批 ANSI 两步删除主键批大小（`100 ~ 5000`） |
| `log-clean-max-batches-per-run` | `int` | `50` | 单次清理最大批次数上限（`1 ~ 500`） |
| `log-queue-capacity` | `int` | `2048` | 异步日志有界队列容量（`128 ~ 20000`） |
| `log-flush-batch-size` | `int` | `100` | 单次异步微批刷库条数（`10 ~ 500`） |
| `log-flush-interval` | `Duration` | `1s` | 异步微批最大刷盘等待间隔 |
| `log-max-text-bytes` | `int` | `65536` | `error_stack` 与 `logs_text` 最大保留字符/字节截断阈值（`64KB`） |
| `max-params-length` | `int` | `16384` | `defaultParams` 与触发 `params` JSON 文本最大长度（`16KB`） |
| `batch-delete-max-size` | `int` | `50` | 台账单次批量删除上限（`1 ~ 100`） |
| `trigger-pool-core-size` | `int` | `2` | 手动异步触发线程池核心线程数 |
| `trigger-pool-max-size` | `int` | `8` | 手动异步触发线程池最大线程数 |
| `trigger-queue-capacity` | `int` | `64` | 手动异步触发有界队列容量（满队抛 `114009`） |
| `demo-handler-enabled` | `boolean` | `false` | 是否注册内置 `solidDemoEchoHandler`（`dev`/`test` YAML 默认置 `true`） |

---

### 3.7 装配顺序、保列 UPSERT、异步日志与三段启停相序

1. **自动装配顺位**：
   - `ExtJobLocalAutoConfiguration` 声明 `@AutoConfiguration(afterName = "com.baomidou.mybatisplus.autoconfigure.MybatisPlusAutoConfiguration", beforeName = "io.github.atengk.boot.job.local.config.AtengJobLocalAutoConfiguration")`，保证 DB 仓储与 `TenantProvider` 在底座 `@ConditionalOnMissingBean` 评估前注册到位。
2. **`DbJobMetadataRepository` 并发与保列不变量**：
   - `save(JobDefinition)`：先按 `job_name` 查有效记录；无记录时按 `job_source = 'STATIC'` 构造实体插入，并捕获多副本冷启动同时注册同一静态任务的 `DuplicateKeyException` 重读转更新；**更新既有记录时仅覆盖 `JobDefinition` 所属底座调度/策略列，严格保留 `job_source`、`handler_code`、`default_params`、`remark` 与 `last_*` 列不被抹除**。
   - `updateStatus` / `updateCron` / `updateFixedRate` / `updateFixedDelay`：直接按 `job_name`（条件 `deleted = 0`）精准更新对应列。
3. **`DbJobLogStorageProvider` 异步微批与单调快照**：
   - `saveLog(JobExecutionRecord)` 将记录映射后入 `ArrayBlockingQueue(logQueueCapacity)`（`offer` 非阻塞入队；满队时直接丢弃新记录、原子递增 `droppedCount` 并按最小 10s 间隔降频打 `WARN`，**绝对不阻塞任务 Worker**）。
   - 后台单线程周期刷盘：每次 `drainTo` 至多 `logFlushBatchSize` 条，采用 `JdbcTemplate` / MyBatis 批写 `ext_job_log`；随后按 `job_name` 归并本批触发时间最新一条记录，对 `ext_job` 执行条件单调更新（`WHERE job_name = ? AND deleted = 0 AND (last_fire_time IS NULL OR last_fire_time <= ?)`），**严禁写入 `update_by` 与 `update_time`**。
   - 同步提供 `flushPending()` 供停机排空；`listLogs(jobName, limit)` 先调本地可观测或查数据库 `ext_job_log`（注意分页/详情控制器直接查 DB 支持集群跨节点日志查询）。
4. **ANSI 两步零方言分批清理**：
   - 每次循环：Step 1 查询 `SELECT id FROM ext_job_log WHERE fire_time < ? ORDER BY fire_time ASC, id ASC`（利用 `Page<>(1, batchSize, false)`）；Step 2 若非空则执行 `DELETE FROM ext_job_log WHERE id IN (...)` 累计删除计数；连续批数达 `logCleanMaxBatchesPerRun` 或返回不足一批时终止（标记 `batchLimitReached`）。
5. **`SmartLifecycle` 精确启停三段相序**：
   - **日志异步刷盘生命周期组件**：`phase = LocalJobLifecycleManager.LIFECYCLE_PHASE - 20`（先于业务任务加载启动；停机时**晚于**底座 `LocalJobLifecycleManager.stop()` 执行，确保运行中任务先排空写完末条日志后再由刷盘组件 `flushPending()` 将队列尾批安全落库）；
   - **动态任务启动加载器**：`phase = LocalJobLifecycleManager.LIFECYCLE_PHASE - 10`（启动时读取 `ext_job` 中 `job_source = 'DYNAMIC'` 记录逐条按 `handler_code` 装配后调 `LocalJobTemplate#register(...)`，单条缺失处理器或异常仅打 `WARN` 跳过不阻断容器启动；早于 `LocalJobLifecycleManager` 触发 `registry.startAll()`）。

---

## 4. Cloud 网关路由、YAML/Compose 围栏与 `customize.sh` 裁剪规范

### 4.1 Cloud 网关路由（无匿名放行）

| 配置载体 | 同步变更明细（包裹于 `# === EXT:JOB_LOCAL_CFG:START/END ===` 或 manifest 管理） |
| :--- | :--- |
| `ateng-solid-cloud-gateway/src/main/resources/application.yml` | 新增路由 `id: solid-ext-job-local`（`uri: lb://ateng-solid-cloud-system`、`order: 0`、`predicates: Path=/admin/ext/job-local/**`）；**`exclude-paths` 严禁添加任何路径** |
| `deploy/nacos/ateng-solid-cloud-gateway.yaml` | 同步新增 `solid-ext-job-local` 路由（无 `exclude-paths` 放行条目） |
| `deploy/nacos/gateway-routes.json` | 新增 `{ "id": "solid-ext-job-local", "uri": "lb://ateng-solid-cloud-system", "order": 0, "predicates": [{ "name": "Path", "args": { "_genkey_0": "/admin/ext/job-local/**" } }], "filters": [] }` |

### 4.2 YAML 与 Compose 围栏清单

- **YAML 围栏 `JOB_LOCAL_CFG`**：
  - 基础 `application.yml`（`bootstrap` 与 `cloud-system`）及 `deploy/nacos/ateng-solid-cloud-system.yaml` 配置 `enabled: ${SOLID_EXT_JOB_LOCAL_ENABLED:false}`、`log-retention-days: ${SOLID_EXT_JOB_LOCAL_LOG_RETENTION_DAYS:30}`、`demo-handler-enabled: ${SOLID_EXT_JOB_LOCAL_DEMO_HANDLER_ENABLED:false}`，并占位声明 `ateng.boot.job.local.cluster-sync.enabled: ${SOLID_EXT_JOB_LOCAL_CLUSTER_SYNC_ENABLED:true}`；
  - `bootstrap` 与 `cloud-system` 的 `application-dev.yml`、`application-test.yml` 在 `EXT:JOB_LOCAL_CFG` 围栏中默认置 `demo-handler-enabled: ${SOLID_EXT_JOB_LOCAL_DEMO_HANDLER_ENABLED:true}`；`application-prod.yml` 默认显式锁定 `demo-handler-enabled: ${SOLID_EXT_JOB_LOCAL_DEMO_HANDLER_ENABLED:false}`；
  - `bootstrap/application-local.example.yml`、`cloud-system/application-local.example.yml`、`application-cloud-local.example.yml` 补充可调优本地模板注释与开关；`cloud-gateway/application.yml` 与 `deploy/nacos/ateng-solid-cloud-gateway.yaml` 包裹 `solid-ext-job-local` 路由围栏。
- **Compose 围栏 `JOB_LOCAL_COMPOSE`**（`deploy/compose/.env.example`）：
  ```dotenv
  # === EXT:JOB_LOCAL_COMPOSE:START ===
  SOLID_EXT_JOB_LOCAL_ENABLED=false
  SOLID_EXT_JOB_LOCAL_LOG_RETENTION_DAYS=30
  SOLID_EXT_JOB_LOCAL_CLUSTER_SYNC_ENABLED=true
  SOLID_EXT_JOB_LOCAL_DEMO_HANDLER_ENABLED=false
  # === EXT:JOB_LOCAL_COMPOSE:END ===
  ```

### 4.3 `scripts/customize/extensions-manifest.mjs` 登记规格

在 `OFFICIAL_EXTENSIONS` 新增 `id: 'job-local'`（同步经 `workspace.sh sync-tools` 分发各子仓）：

```javascript
{
  id: 'job-local',
  label: '轻量定时任务管理',
  description: '平台级静态与白名单动态定时任务台账、异步手动触发、集群同步与分批清理执行日志',
  requiresExtensions: [],
  requiresServer: true,
  skipProdFiles: false,
  anchorsExclusionPaths: [],
  anchorsExclusionMarkerIds: ['JOB_LOCAL_DEP', 'JOB_LOCAL_CFG', 'JOB_LOCAL_COMPOSE'],
  anchorsExclusionPatterns: [/ateng\.boot\.job\.local\./g, /ateng-boot-job-local/g],
  runtimeToggleConfigKeys: [
    'ateng.solid.ext.job-local.enabled',
    'ateng.solid.ext.job-local.demo-handler-enabled',
    'ateng.boot.job.local.cluster-sync.enabled',
  ],
  runtimeToggleEnvVars: [
    'SOLID_EXT_JOB_LOCAL_ENABLED',
    'SOLID_EXT_JOB_LOCAL_LOG_RETENTION_DAYS',
    'SOLID_EXT_JOB_LOCAL_CLUSTER_SYNC_ENABLED',
    'SOLID_EXT_JOB_LOCAL_DEMO_HANDLER_ENABLED',
  ],
  server: {
    mavenModules: ['ateng-solid-ext-job-local'],
    hostDependencies: [
      { pomRelPath: 'ateng-solid-bootstrap/pom.xml', artifactId: 'ateng-solid-ext-job-local', markerId: 'JOB_LOCAL_DEP' },
      { pomRelPath: 'ateng-solid-cloud/ateng-solid-cloud-system/pom.xml', artifactId: 'ateng-solid-ext-job-local', markerId: 'JOB_LOCAL_DEP' },
    ],
    extraPaths: [
      // T2 / T3 新增的 bootstrap、cloud-system、cloud-gateway 对应集成与契约测试精确路径
    ],
    classSuffixes: ['ExtJobLocalProperties', 'LocalJobHandler'],
    yamlMarkerBlocks: [
      { fileRelPath: 'ateng-solid-bootstrap/src/main/resources/application.yml', markerId: 'JOB_LOCAL_CFG' },
      { fileRelPath: 'ateng-solid-bootstrap/src/main/resources/application-dev.yml', markerId: 'JOB_LOCAL_CFG' },
      { fileRelPath: 'ateng-solid-bootstrap/src/main/resources/application-test.yml', markerId: 'JOB_LOCAL_CFG' },
      { fileRelPath: 'ateng-solid-bootstrap/src/main/resources/application-prod.yml', markerId: 'JOB_LOCAL_CFG' },
      { fileRelPath: 'ateng-solid-bootstrap/src/main/resources/application-local.example.yml', markerId: 'JOB_LOCAL_CFG' },
      { fileRelPath: 'ateng-solid-cloud/ateng-solid-cloud-system/src/main/resources/application.yml', markerId: 'JOB_LOCAL_CFG' },
      { fileRelPath: 'ateng-solid-cloud/ateng-solid-cloud-system/src/main/resources/application-dev.yml', markerId: 'JOB_LOCAL_CFG' },
      { fileRelPath: 'ateng-solid-cloud/ateng-solid-cloud-system/src/main/resources/application-test.yml', markerId: 'JOB_LOCAL_CFG' },
      { fileRelPath: 'ateng-solid-cloud/ateng-solid-cloud-system/src/main/resources/application-prod.yml', markerId: 'JOB_LOCAL_CFG' },
      { fileRelPath: 'ateng-solid-cloud/ateng-solid-cloud-system/src/main/resources/application-local.example.yml', markerId: 'JOB_LOCAL_CFG' },
      { fileRelPath: 'ateng-solid-cloud/ateng-solid-cloud-gateway/src/main/resources/application.yml', markerId: 'JOB_LOCAL_CFG' },
      { fileRelPath: 'ateng-solid-cloud/application-cloud-local.example.yml', markerId: 'JOB_LOCAL_CFG' },
      { fileRelPath: 'deploy/nacos/ateng-solid-cloud-system.yaml', markerId: 'JOB_LOCAL_CFG' },
      { fileRelPath: 'deploy/nacos/ateng-solid-cloud-gateway.yaml', markerId: 'JOB_LOCAL_CFG' },
    ],
    gatewayRouteIds: ['solid-ext-job-local'],
    gatewayExcludePaths: [],
    securityExcludePaths: [],
  },
  adminWeb: {
    moduleDirs: ['src/modules/ext-job-local'],
    extraPaths: ['tests/extensions/extJobLocalViews.spec.ts'],
  },
  adminWebVben: {
    moduleDirs: ['apps/web-solid/src/modules/ext-job-local'],
    extraPaths: [],
    cspellWords: [],
  },
  compose: {
    markerIds: ['JOB_LOCAL_COMPOSE'],
    envVars: [
      'SOLID_EXT_JOB_LOCAL_ENABLED',
      'SOLID_EXT_JOB_LOCAL_LOG_RETENTION_DAYS',
      'SOLID_EXT_JOB_LOCAL_CLUSTER_SYNC_ENABLED',
      'SOLID_EXT_JOB_LOCAL_DEMO_HANDLER_ENABLED',
    ],
  },
}
```

---

## 5. 双轨管理端对称规格（`admin-web` & `admin-web-vben`）

### 5.1 自包含模块布局（零跨端共享源码）

- **自研端（`ateng-solid-admin-web/src/modules/ext-job-local/`）**：`index.ts`（`id: 'job-local'`, `name: '定时任务'`）、`api/jobLocal.ts`、`views/index.vue`、`components/JobFormDrawer.vue`、`components/JobTriggerDialog.vue`、`components/JobLogDrawer.vue`、`components/JobLogDetailDialog.vue`。
- **VBen 生态端（`ateng-solid-admin-web-vben/apps/web-solid/src/modules/ext-job-local/`）**：`index.ts`、`api/job-local.ts`、`locales/langs/{zh-CN,en-US}/extJobLocal.json`、`views/index.vue`、`components/job-form-drawer.vue`、`components/job-trigger-modal.vue`、`components/job-log-drawer.vue`、`components/job-log-detail-modal.vue`、`__tests__/ext-job-local.spec.ts`。
- 静态与字典枚举选项优先通过系统 `/admin/system/enums` 消费后端 `IBaseEnum`（离线或测试兜底对齐文案），视图路径统一 `ext/job-local/index`，零更改登录与顶栏插槽。

### 5.2 “单主表 + 三弹层”交互契约

1. **任务台账主表页（`views/index.vue`）**：
   - **顶部集群运行状态条**：调用 `GET /cluster-status` 只读展示集群锁类型、集群同步启用态/驱动/主题、`nodeId`、异步日志队列积压（`queueSize / queueCapacity`），若 `droppedCount > 0` 展示温和警告徽标；
   - **四维筛选栏**：关键词（`jobName` / `description`）、任务来源（`STATIC` / `DYNAMIC`）、启停状态（`RUNNING` / `PAUSED`）、触发类型（`CRON` / `FIXED_RATE` / `FIXED_DELAY`）；
   - **主表列**：任务名称（附来源徽标 `静态`/`动态` 与异常运行态警示标签 `未注册`/`处理器缺失`）、处理器/描述、触发规则（Cron 表达式或间隔友好看法）、集群最近执行（终态徽标 + 触发时间 + 耗时）、下次触发时间、启停开关（`v-permission="'ext:job-local:update'"`，切换失败自动回滚开关态）、行操作（触发 `ext:job-local:trigger`、日志 `ext:job-local:log`、编辑 `ext:job-local:update`、删除 `ext:job-local:delete`——其中 `REGISTERED` 态静态任务禁用删除与悬停提示）；
   - **顶部动作**：`新增动态任务`（`ext:job-local:create`）、`全部执行日志`（`ext:job-local:log`）、`刷新`。
2. **新增 / 编辑抽屉（`JobFormDrawer` / `job-form-drawer`）**：
   - 新建限定 `DYNAMIC`，选择 `handlerCode`（`GET /handlers`）自动展示处理器描述并填充默认参数示例 JSON；编辑 `STATIC` 时锁定 `jobName`、`handlerCode`、`defaultParams` 与高级策略区全部字段并显示说明横幅；编辑 `DYNAMIC` 时仅锁定 `jobName`；
   - **Cron 预设与后端预演**：提供常用快捷预设（每分钟、每 5 分钟、每小时、每天凌晨 3:30 等），输入或选定 Cron 后 300ms 防抖请求 `GET /cron-preview?cron=...&count=5` 实时展示未来 5 次触发时间（非法直接展示服务端错误文案）；`FIXED_RATE` / `FIXED_DELAY` 提供秒/分钟/毫秒友好输入并换算为 `*_ms` 提交；
   - **高级策略折叠区**（默认折叠）：重叠策略、超时、重试次数与退避间隔、集群互斥锁与租约/最小持有期、多租户调度模态与并发度、`remark`。
3. **手动触发弹窗（`JobTriggerDialog` / `job-trigger-modal`）**：
   - 显示目标任务名称、来源与多租户模态；`DYNAMIC` 展示 `defaultParams` 参考摘要；
   - 触发 JSON 输入框（校验合法 JSON 对象）并附显式防伪说明：`保留键 traceId、userId、tenantId 将由服务端强制剥离`；
   - 仅当任务 `tenantMode === 'PARAM'` 且全局 `tenantEnabled === true` 时展示可用租户下拉选择框（必填 `targetTenantId`）；
   - 提交成功弹出异步受理提示并附带一键跳转“查看执行日志”动作。
4. **执行日志抽屉 + 详情弹窗（`JobLogDrawer` + `JobLogDetailDialog`）**：
   - 从任务行进入时默认预填 `jobName`（支持点击清除切回全平台视角）；支持按 `status`、`triggerType`、`traceId`、`fireTimeStart ~ fireTimeEnd` 筛选与手动刷新；
   - 列表不加载大字段；点击行或“详情”按需调用 `GET /logs/{logId}` 在二级弹窗以等宽字体展示 `errorStack` 与 `logs` 行清单并提供一键复制；
   - 顶部提供受 `ext:job-local:delete` 门控的“清理过期日志”弹窗（限制保留天数 `1 ~ 365`，提交 `POST /logs/clean` 展示实际清理条数）。

### 5.3 双端对称 `data-testid` 契约

| 区域 | 对称 `data-testid` 标识 |
| :--- | :--- |
| **主表与头部** | `job-local-cluster-bar`、`job-local-create-btn`、`job-local-logs-btn`、`job-local-table`、`job-local-row-<jobName>`、`job-local-status-switch-<jobName>`、`job-local-trigger-btn-<jobName>`、`job-local-log-btn-<jobName>`、`job-local-edit-btn-<jobName>`、`job-local-delete-btn-<jobName>` |
| **新增 / 编辑抽屉** | `job-local-form-drawer`、`job-local-name-input`、`job-local-handler-select`、`job-local-cron-input`、`job-local-cron-preview-list`、`job-local-default-params-input`、`job-local-advanced-toggle`、`job-local-form-submit` |
| **手动触发弹窗** | `job-local-trigger-dialog`、`job-local-trigger-params-input`、`job-local-trigger-tenant-select`、`job-local-trigger-submit` |
| **日志抽屉与详情** | `job-local-log-drawer`、`job-local-log-clean-btn`、`job-local-log-clean-days-input`、`job-local-log-table`、`job-local-log-detail-btn-<logId>`、`job-local-log-detail-dialog`、`job-local-log-detail-copy-btn` |

---

## 6. 验证门禁与四层测试接缝验收矩阵

> 执行时机遵守仓库 [`AGENTS.md`](../../AGENTS.md) 规范：分步开发可跑受影响单测，最终合入/推送前运行全量门禁。

1. **后端 HTTP 契约、容器装配与双库/架构守卫接缝**：
   - `ateng-solid-system` / `ateng-solid-cloud-system`：`RemoteTenantService#listAvailableTenantIds` 单/多租户与过期停用排除、`RemoteTenantDubboFacade` 1:1 委托；
   - `ateng-solid-ext-job-local` & `ateng-solid-bootstrap`：`ExtJobLocalLifecycleAndApiIntegrationTest`（关闭态零调度线程池、开启态 H2 MySQL/PostgreSQL 双模迁移与 `53000~53006` 种子、平台 `ownerTenantId==0` 守卫与忽略 `X-Tenant-Id`、静态分层编辑与 `UNREGISTERED` 孤儿清理、动态全周期 `reload` 与 `MISSING_HANDLER`、异步触发剥离保留键 + 浅合并 + `PARAM` 校验 + 满队 `114009`、Cron 预演、异步日志微批与单调 `last_*` 快照、ANSI 两步分批清理）；补充单元/上下文测试覆盖 `ExtJobLocalEnvironmentPostProcessor`、`prod` 强制 `REDIS` 缺依赖 Fail-Fast、`DbJobMetadataRepository` 并发 `DuplicateKeyException` 自愈、`DbJobLogStorageProvider` 满队丢弃不阻塞 Worker 及 `SmartLifecycle` 三段排空顺序；
   - `ateng-solid-cloud-system` & `ateng-solid-cloud-gateway`：Cloud 系统壳关闭/开启双装配与 Dubbo `listAvailableTenantIds`、网关路由 `solid-ext-job-local` 零白名单契约测试、全套 ArchUnit 架构守卫 100% 通过。
2. **双轨管理后台界面交互与架构守卫接缝**：
   - 自研端（`tests/extensions/extJobLocalViews.spec.ts` + `extensionArchitecture.spec.ts`）与 VBen 端（`__tests__/ext-job-local.spec.ts` + `extension-architecture.spec.ts`）：在页面与抽屉弹窗真实组件驱动下（仅 mock HTTP 客户端）覆盖状态条渲染、静态受保护锁定、Cron 预设与预演防抖、开关切换失败回滚、触发弹窗保留键提示与 `PARAM` 租户选择器显隐、日志抽屉分页与详情按需加载/复制/清理弹窗及核心零直导守卫。
3. **脚手架 1.2 脱壳裁剪回归接缝**：
   - 更新 `scripts/customize/__tests__/`：CLI 黑盒验证 `--mode brand` 与 `--mode full`（全保留、仅裁 `job-local`、仅留 `job-local`）下后端模块、依赖、围栏、网关路由、双端模块与测试、`JOB_LOCAL_COMPOSE` 零残留，`SolidExtJobLocalProperties`/`SolidLocalJobHandler` 类名正常迁移且 `ateng-boot-job-local` 底座快照零误报。
4. **全栈双驱动 `e2e/` 结合测试接缝**：
   - 新增 `e2e/tests/e2e/ext-job-local.spec.ts`，在单体 + Cloud 三壳双态、自研 + VBen 双端验收：
     - `ext=off`：`2000 基础配置` 无 `53000 定时任务`、直调 `/admin/ext/job-local/**` 返回未开启/404；
     - `ext=on`：平台管理员可见与普通租户菜单不可见 + 直调 403、超管跨租户观察态接口仍返回全局台账；新增 `solidDemoEchoHandler` 任务 ➔ Cron 预演 ➔ 携带伪造 `{"tenantId":"999","userId":"1","message":"e2e-ok"}` 触发 ➔ 日志抽屉断言终态 `SUCCESS` 且日志内容证明 `tenantId="0"`、`userId` 为真实操作人、伪造键已剥离 ➔ 触发 `simulateFailure:true` 断言 `FAILED` 与详情堆栈展示 ➔ 启停、编辑与删除动态任务，以及内置 `extJobLocalLogCleanupJob` 禁删校验。

---

## 7. 实施工单拆解导航（`T1 ~ T6`）

| 工单顺位 | 归属仓库前缀 | 工单摘要 | 前置依赖 |
| :---: | :--- | :--- | :---: |
| **`T1`** | `[server]` | 增补 `RemoteTenantService#listAvailableTenantIds` 跨服务契约、实现与 `RemoteTenantDubboFacade` | `#175` |
| **`T2`** | `[server]` | 落地 `ateng-solid-ext-job-local` 全量模块（双库 Flyway/种子、白名单 SPI、异步微批日志、单源清理、环境后置处理器、REST 接口）与单体装配及集成测试 | `T1` |
| **`T3`** | `[server]` | 完成 `ateng-solid-cloud-system` 装配、网关 `solid-ext-job-local` 独立路由、Nacos 模板同步与扩展 `README.md` / `CONTEXT-MAP.md` 门面更新 | `T2` |
| **`T4`** | `[admin-web]` | 落地自研管理端 `src/modules/ext-job-local/`（单主表 + 三弹层 + 集群状态条 + Cron 预演）与 Vitest 测试 | `T2` |
| **`T5`** | `[admin-web-vben]` | 落地 VBen 生态端 `apps/web-solid/src/modules/ext-job-local/`（单主表 + 三弹层 + 中英双语包）与 Vitest 测试 | `T2` |
| **`T6`** | `[fullstack]` | 登记 Compose 围栏与脚手架 1.2 `extensions-manifest.mjs` 验证裁剪零残留，补齐全栈双驱动 `e2e/` 闭环验收与 `llms.txt` 同步 | `T3`、`T4`、`T5` |
