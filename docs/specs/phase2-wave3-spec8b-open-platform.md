# 第二阶段 Wave 3 详细实施规格 — Spec 8B：对外开放平台与出站 Webhook (`ext-open-platform`)

> **文档状态**：`已定稿 · B52/B53/B55/B56/B61（ateng-boot 1.2.2-SNAPSHOT）与 C14/C15（ateng-cloud 1.1.2-SNAPSHOT）均已在底座 dev 闭环并完成本地联调刷新，可按 T1 ~ T6 依次推进实现（合入 main 前仍须锁回底座正式版）`（依据 [`AGENTS.md`](../../AGENTS.md) 重型任务门禁）。
>
> **上游蓝图与决策真源**：[Wave 3 (P0) 总蓝图](./phase2-wave3-p0-extensions-blueprint.md) · [P0-1 & P0-2 底座调研](./_research/phase2-wave3-p0-mfa-and-open-foundations.md) · [Spec 8A 对照范式](./phase2-wave3-spec8a-auth-mfa.md) · [`ADR-0005`](../adr/0005-kernel-plus-pluggable-extensions.md) · [`ADR-0010`（双轨管理端架构）](../adr/0010-dual-admin-web-vben-architecture.md) · [`ADR-0017`（开放平台与出站 Webhook 架构决策）](../../ateng-solid-server/docs/adr/0017-ext-open-platform-architecture.md) · [`ext-openapi` 上下文边界](../../ateng-solid-server/ateng-solid-ext-openapi/CONTEXT.md) · [`contracts.md`](../agents/contracts.md) · [`foundation-enhancements-checklist.md`](./foundation-enhancements-checklist.md)
>
> **关联路线图与上游底座单**：Spec 主工单 [`atengk/ateng-solid#206`](https://github.com/atengk/ateng-solid/issues/206) · 总路线图 [`atengk/ateng-solid#190`](https://github.com/atengk/ateng-solid/issues/190) · Wave 3 收口单 [`atengk/ateng-solid#198`](https://github.com/atengk/ateng-solid/issues/198) · 底座 [`B52` (`atengk/ateng-boot#1219`)](https://github.com/atengk/ateng-boot/issues/1219)、[`B53` (`#1220`)](https://github.com/atengk/ateng-boot/issues/1220)、[`B55` (`#1222`)](https://github.com/atengk/ateng-boot/issues/1222)、[`B56` (`#1223`)](https://github.com/atengk/ateng-boot/issues/1223)、[`B61` (`#1228`)](https://github.com/atengk/ateng-boot/issues/1228) · 网关 [`C14` (`atengk/ateng-cloud#215`)](https://github.com/atengk/ateng-cloud/issues/215)、[`C15` (`#216`)](https://github.com/atengk/ateng-cloud/issues/216)

---

## 1. 范围收敛、模块边界与明确非目标

### 1.1 本期交付范围（Spec 8B）

1. **定名彻底区隔（零撞车边界）**：
   - 本扩展正式定名为 **`ext-open-platform`**（扩展 ID `"open-platform"`、模块 `ateng-solid-ext-open-platform`、根包 `io.github.atengk.solid.ext.open.platform`），与 Wave 1 已落盘的开发期接口文档开关 **`ext-openapi`**（`ateng-solid-ext-openapi`）彻底隔离；
   - 全仓新代码与 SPI 严禁出现 `OpenApi*` 命名（统一使用 `OpenPlatform*` / `OpenApp*` / `OpenWebhook*`），外部 API 入口保持短路径 **`/open/**`**，后台管理端点统一挂载 **`/admin/ext/open-platform/**`**。
2. **共享内核与安全守卫最小增量深接缝**：
   - **`ateng-solid-common`**：在 `io.github.atengk.solid.common.spi.open` 新增零 DB 轻量契约：`@OpenPlatformScope`、`ScopeMatchMode`、`OpenPlatformScopeDefinition`、`OpenPlatformScopeDescriptor` SPI、`OpenAppPrincipal`、`OpenAppContextHolder`、`OpenWebhookEventDefinition`、`OpenWebhookEventDescriptor` SPI、`OpenWebhookEventPublisher` SPI 及默认 `@ConditionalOnMissingBean` `NoopOpenWebhookEventPublisher`；
   - **操作日志脱敏增量**：在 `bootstrap`、`cloud-system` 及 `deploy/nacos/ateng-solid-cloud-system.yaml` 的 `operate-log.default-exclude-params` 追加 `appSecret`、`secondarySecret`、`webhookSecret`、`secondaryWebhookSecret`；
   - **ArchUnit 守卫强化**：维持 `ArchitectureGuardTest` 规则 13 零削弱（`/open/**` Controller 方法标注 `@Anonymous` 绕过后台 `satoken-admin` 拦截），并增补“所有 `/open/**` 控制器映射方法必含 `@OpenPlatformScope`”自动化守卫。
3. **官方可插拔扩展 `ateng-solid-ext-open-platform`（单模块双向合一，同源双装配）**：
   - 同时挂载至 `bootstrap` 与 **`ateng-solid-cloud-system`**（零 `cloud-auth` 切片、零新增 Dubbo Facade），独占错误码段 **`116000 ~ 116999`**（实际使用 `116001 ~ 116020`）；
   - 独立双库 Flyway（`ExtensionFlywayConventions`：`ext_open_platform`，历史表 `flyway_schema_history_ext_open_platform`，顺位 `order = 150`）维护 4 张简洁命名的表：**`ext_open_app`**、**`ext_open_webhook`**、**`ext_open_call_log`**、**`ext_open_webhook_log`**，并在 `2000 基础配置` 下幂等写入菜单与权限种子 **`55000 ~ 55007`**（`platform_only = 0`）；
   - 入站由路径级 **`OpenPlatformAuthFilter`**（有界 `1MB` 请求体缓存）+ **`OpenPlatformScopeInterceptor`** 执行 Fail-Closed 动态验签、租户可用性核验、IP 白名单、Redis Nonce Fail-Closed、单应用动态 `RateLimiterStore` 限流与 `@OpenPlatformScope` 授权，内置 `GET /open/v1/ping`；
   - 出站依托 `[B52]` `ateng-boot-webhook`（`WebhookTemplate`）实现主副双密钥宽限轮换（`ak_`/`sk_`/`whsec_` + `StrictEncryptTypeHandler` + `60s` 本地缓存 & Redis Pub/Sub 集群热驱逐）、`afterCommit` 异步推送、全链路 SSRF 硬防线、租约式 CAS 退避重试、熔断静默计数 `skipped_count` + 人工重置、不可变死信重放、内置事件 `open.ping.test` & `system.user.deleted`（监听 `UserDeletedEvent`）及双日志表每日低峰物理清理；
   - 提供 `ExtOpenPlatformEnvironmentPostProcessor` 单开关联动 `ateng.boot.webhook.*` 与 `ExtOpenPlatformProdFailFastGuard` 生产硬门禁。
4. **Cloud 网关双路由、匿名清洗通道与双轨四 Tab 管理台**：
   - 网关声明 `solid-ext-open-platform-admin`（`/admin/ext/open-platform/**`）与 `solid-ext-open-platform-ingress`（`/open/**`，纳入 `[C14]` `anonymous-only-paths` 与 `[C15]` `HeaderKeyResolver` `X-App-Key` 入口限流，**严禁放入常规 `exclude-paths`**）；
   - 自研端 `admin-web` 与 VBen 端 `admin-web-vben`（严守 `ADR-0010` 零 `@atengk/*`）1:1 对称落地 `modules/ext-open-platform/` 单页四 Tab 控制台；
   - 补齐 Compose 围栏 `EXT:OPEN_PLATFORM_COMPOSE`、`extensions-manifest.mjs`（`id: 'open-platform'`）物理裁剪与双端双态 `e2e/` 闭环验收。

### 1.2 明确非目标（Out of Scope）

1. **严禁改动 Wave 1 `ext-openapi`**：开发期接口文档开关保持模块名、路由、配置键与行为 100% 不变；
2. **不做入站非对称签名（RSA/SM2）、响应加签（`signResponse`）与 `@ApiEncrypt`**：首期入站收敛为 HMAC-SHA256 对称双密钥单向请求验签（`ext_open_app.sign_algorithm` 预留列默认值 `HMAC_SHA256`）；
3. **不做密钥二次解密查看接口**：`AppSecret` 与 `WebhookSecret` 仅在创建或轮换返回中一次性明文展示，后台永久不可回显明文；
4. **不将 `ext_open_webhook` 与 `ext_open_app` 强绑定**：`app_id` 允许为空弱关联，软删 App 时自动将关联 Webhook 的 `app_id` 置 `NULL` 解绑而非级联删停；
5. **不做自动 Half-Open 探活熔断与熔断期全量写日志**：`CIRCUIT_OPEN` 期间仅静默递增 `skipped_count`，由管理员测试连通后手动重置恢复；
6. **不向 `/open/**` 裸暴 `sys_user` / `sys_dept` 等敏感表，且严禁改动外部三底座仓库源码**：首期仅提供 `GET /open/v1/ping` 连通性探针，外部 `ateng-boot` / `ateng-cloud` / `ateng-ui` 源码维持只读红线。

---

## 2. 共享内核与安全守卫最小增量深接缝

### 2.1 `ateng-solid-common` 开放平台与 Webhook SPI 契约

在 `io.github.atengk.solid.common.spi.open` 新增以下零 DB 轻量契约与默认空实现（`OpenAppPrincipal`、`OpenPlatformScopeDefinition`、`OpenWebhookEventDefinition` 均实现 `Serializable`）：

1. **权限注解与匹配模式（`@OpenPlatformScope` & `ScopeMatchMode`）**：
   ```java
   package io.github.atengk.solid.common.spi.open;

   /**
    * 开放平台 Scope 多值校验匹配模式。
    */
   public enum ScopeMatchMode {
       /** 须同时拥有声明的全部 Scope（默认） */
       ALL,
       /** 拥有任意一个声明的 Scope 即放行 */
       ANY
   }

   /**
    * 声明对外开放 API（/open/**）所需的最小授权 Scope，未标注此注解的开放接口默认 Fail-Closed 拒止。
    */
   @Target({ElementType.METHOD, ElementType.TYPE})
   @Retention(RetentionPolicy.RUNTIME)
   @Documented
   public @interface OpenPlatformScope {

       /** 所需 Scope 编码数组（如 "open:ping:read"） */
       String[] value();

       /** 多 Scope 匹配模式，默认 ALL */
       ScopeMatchMode mode() default ScopeMatchMode.ALL;
   }
   ```

2. **开放应用主体与请求级上下文（`OpenAppPrincipal` & `OpenAppContextHolder`）**：
   ```java
   package io.github.atengk.solid.common.spi.open;

   /**
    * 当前入站开放 API 请求已验权通过的权威应用主体快照（不可变）。
    */
   public record OpenAppPrincipal(
           Long appId,
           String appKey,
           String appName,
           Long tenantId,
           Set<String> scopes
   ) implements Serializable {
   }

   /**
    * 基于 ThreadLocal 的开放应用上下文持有器，由 OpenPlatformAuthFilter 在 finally 块中强制清理。
    */
   public final class OpenAppContextHolder {
       public static void set(OpenAppPrincipal principal);
       public static OpenAppPrincipal get();
       public static Optional<OpenAppPrincipal> getOptional();
       public static void clear();
   }
   ```

3. **跨模块目录聚合 SPI（`OpenPlatformScopeDescriptor` & `OpenWebhookEventDescriptor`）**：
   ```java
   package io.github.atengk.solid.common.spi.open;

   public record OpenPlatformScopeDefinition(
           String scope,
           String group,
           String label,
           String description
   ) implements Serializable {}

   /** 供业务或扩展模块注册可控对外 Scope 目录供管理台勾选（严禁硬编码散落枚举）。 */
   public interface OpenPlatformScopeDescriptor {
       List<OpenPlatformScopeDefinition> getScopes();
   }

   public record OpenWebhookEventDefinition(
           String eventType,
           String group,
           String label,
           String description,
           String samplePayload
   ) implements Serializable {}

   /** 供业务或扩展模块声明允许外部订阅的标准化 Webhook 事件目录。 */
   public interface OpenWebhookEventDescriptor {
       List<OpenWebhookEventDefinition> getEventDefinitions();
   }
   ```

4. **出站事件发布 SPI 与 `Noop` 降级（`OpenWebhookEventPublisher` & `NoopOpenWebhookEventPublisher`）**：
   ```java
   package io.github.atengk.solid.common.spi.open;

   /**
    * 对外 Webhook 领域事件异步发布门面（扩展关闭或被裁剪时自动装配 Noop 空实现，零阻塞主业务）。
    */
   public interface OpenWebhookEventPublisher {

       /** 使用自动生成的 eventId 在所属租户上下文发布事件（事务内自动挂接 afterCommit）。 */
       void publish(Long tenantId, String eventType, Object data);

       /** 使用调用方显式提供的全局唯一 eventId 在所属租户上下文发布事件（防重复投递）。 */
       void publish(Long tenantId, String eventId, String eventType, Object data);
   }
   ```
   - `ateng-solid-common` 自动配置类 `CommonAutoConfiguration`（或 `OpenPlatformFallbackAutoConfiguration`）以 `@ConditionalOnMissingBean(OpenWebhookEventPublisher.class)` 注册 `NoopOpenWebhookEventPublisher`，保障关闭开关或物理裁剪 `ext-open-platform` 时上游业务零空指针、零启动失败。

### 2.2 操作日志脱敏与 ArchUnit 架构守卫增量

1. **`operate-log.default-exclude-params`**：在 `ateng-solid-bootstrap/src/main/resources/application.yml`、`ateng-solid-cloud/ateng-solid-cloud-system/src/main/resources/application.yml` 及 `deploy/nacos/ateng-solid-cloud-system.yaml` 中同步追加：
   `appSecret`、`secondarySecret`、`webhookSecret`、`secondaryWebhookSecret`。
2. **`ArchitectureGuardTest` 增补守卫**：
   - 继续保持规则 13（Controller 映射方法必须标注 `@SaCheck*` 或 `@Anonymous`），`/open/**` 控制器同时声明 `@Anonymous` + `@OpenPlatformScope`；
   - 在 `ArchitectureGuardTest` 新增一条规则（或扩展守卫测试）：扫描所有 `@RequestMapping`/`@GetMapping`/`@PostMapping` 等路径前缀含 `/open` 的控制器方法，断言其在类或方法上**必须存在 `@OpenPlatformScope` 注解**，从编译测试期彻底阻断新增 `/open/**` 接口漏标 Scope 权限。

---

## 3. `ateng-solid-ext-open-platform` 后端详细设计

### 3.1 模块坐标、依赖边界与 `SolidExtensionDescriptor`

| 维度 | 规范约定 |
| :--- | :--- |
| **Maven 模块与根包** | `ateng-solid-ext-open-platform` · `io.github.atengk.solid.ext.open.platform..` |
| **装配宿主** | 单体：`ateng-solid-bootstrap` · Cloud：**`ateng-solid-cloud-system`**（零 `cloud-auth` 切片、零新增 Dubbo Facade） |
| **允许向内依赖** | `ateng-solid-common`、`ateng-solid-system-api`（`RemoteTenantService`）、`ateng-boot-webhook`、`ateng-boot-web`、`ateng-boot-mybatis-plus`、`ateng-boot-flyway`、`ateng-boot-satoken`（仅使用 `@Anonymous` / `@SaCheck*` 与 `LoginHelper`）、`ateng-boot-redis`（`optional`） |
| **禁止依赖** | `ateng-solid-system`、`ateng-solid-auth`、`ateng-solid-security`、`ateng-solid-bootstrap`、`ateng-cloud-*`、Dubbo、`Sentinel`（受 `ArchitectureGuardTest` 规则 16/18 强制守护） |
| **`SolidExtensionDescriptor`** | 仅在 `ateng.solid.ext.open-platform.enabled=true` 时注册 Bean：<br>- `getExtensionId()`：`"open-platform"`<br>- `exposeBeforeLogin()`：`false`（登录前零暴露）<br>- `isMonolithOnlyForFrontend()`：`false`<br>- **`isTenantPackageGated()`：`true`**（受多租户套餐菜单权限管控） |

---

### 3.2 双库 Flyway DDL（MySQL 8.x & PostgreSQL 15+/18）与 `55000 ~ 55007` 种子

#### 3.2.1 `FlywayModuleRegistration` 与实体映射规则

- **Flyway 注册**（`ExtOpenPlatformAutoConfiguration`，受 `@ConditionalOnProperty(prefix = "ateng.solid.ext.open-platform", name = "enabled", havingValue = "true")` 守卫）：
  - `moduleName`: `ExtensionFlywayConventions.moduleName("open-platform")`（`ext_open_platform`）
  - `locations`: `ExtensionFlywayConventions.migrationLocation("open-platform")`（`classpath:db/migration/ext_open_platform/{vendor}`）
  - `table`: `ExtensionFlywayConventions.historyTableName("open-platform")`（`flyway_schema_history_ext_open_platform`，底座自动免租户）
  - `baselineOnMigrate(true)`、`baselineVersion("0")`、`order = ExtensionFlywayConventions.DEFAULT_MODULE_ORDER + 50`（`150`）
- **Entity 基类与字段加密映射**：
  - `ExtOpenApp extends BaseFullEntity implements TenantAware<Long>`（含 `version` 乐观锁、`deleted` 软删、`@TableName(value = "ext_open_app", autoResultMap = true)`，`@ToString(callSuper = true, exclude = {"appSecret", "secondarySecret"})`）；`appSecret` 与 `secondarySecret` 均标注 **`@FieldEncrypt(failOnDecryptError = true)` + `@TableField(typeHandler = StrictEncryptTypeHandler.class)`**；`status` 映射 `Integer`（对齐 `CommonStatusEnum`：`0=NORMAL`，`1=DISABLED`）；
  - `ExtOpenWebhook extends BaseLogicEntity implements TenantAware<Long>`（`@TableName(value = "ext_open_webhook", autoResultMap = true)`，`@ToString(callSuper = true, exclude = {"webhookSecret", "secondarySecret"})`）；`webhookSecret` 与 `secondarySecret` 同用 **`@FieldEncrypt(failOnDecryptError = true)` + `StrictEncryptTypeHandler`**；`appId` 允许 `NULL` 弱关联；`status` 使用 `String`（`ACTIVE` / `DISABLED` / `CIRCUIT_OPEN`）；
  - `ExtOpenCallLog extends BaseIdEntity implements TenantAware<Long>`（无软删）；
  - `ExtOpenWebhookLog extends BaseIdEntity implements TenantAware<Long>`（无软删，`isTest` 映射 `Integer`）；
  - **4 表全部受行级多租户插件隔离，严禁注册至 `TenantIgnoreTableProvider`**；跨租户检索唯一 `app_key`、后台扫描待重试/到期租约与物理清理使用 `TenantContextHolder.runWithoutTenant(...)`（或专用 `@IgnoreTenant` Mapper 方法）受控执行。

#### 3.2.2 MySQL 8.x (`classpath:db/migration/ext_open_platform/mysql/V1.0.0__ext_open_platform_init.sql`)

```sql
CREATE TABLE IF NOT EXISTS ext_open_app (
    id                          BIGINT        NOT NULL COMMENT '主键ID（雪花ID）',
    tenant_id                   BIGINT        NOT NULL DEFAULT 0 COMMENT '所属租户ID（0为平台默认租户）',
    app_name                    VARCHAR(120)  NOT NULL COMMENT '应用名称',
    app_key                     VARCHAR(64)   NOT NULL COMMENT '应用公钥标识（ak_前缀，全平台唯一）',
    app_secret                  VARCHAR(255)  NOT NULL COMMENT '主签名密钥（sk_前缀，随机IV AES密文，StrictEncrypt）',
    secondary_secret            VARCHAR(255)  NULL COMMENT '轮换宽限期副密钥（随机IV AES密文，StrictEncrypt）',
    secondary_secret_expire_time DATETIME     NULL COMMENT '副密钥宽限过期时间（NULL或已过期表示无效）',
    sign_algorithm              VARCHAR(32)   NOT NULL DEFAULT 'HMAC_SHA256' COMMENT '入站验签算法（首期固定HMAC_SHA256）',
    scopes_json                 TEXT          NOT NULL COMMENT '已授权Scope编码JSON数组',
    ip_whitelist                VARCHAR(2000) NULL COMMENT '允许调用源IP/CIDR白名单（逗号或换行分隔，空表示不限）',
    rate_limit_per_minute       INT           NULL COMMENT '单应用每分钟请求配额上限（NULL回落全局默认）',
    status                      TINYINT       NOT NULL DEFAULT 0 COMMENT '启停状态（0正常 1停用，对齐CommonStatusEnum）',
    expire_time                 DATETIME      NULL COMMENT '应用有效期截止时间（NULL表示永不过期）',
    last_call_time              DATETIME      NULL COMMENT '最近一次有效调用时间',
    remark                      VARCHAR(500)  NULL COMMENT '备注',
    version                     INT           NOT NULL DEFAULT 0 COMMENT '乐观锁版本号',
    create_by                   VARCHAR(64)   NOT NULL DEFAULT 'SYSTEM' COMMENT '创建人',
    create_time                 DATETIME      NOT NULL COMMENT '创建时间',
    update_by                   VARCHAR(64)   NOT NULL DEFAULT 'SYSTEM' COMMENT '更新人',
    update_time                 DATETIME      NOT NULL COMMENT '更新时间',
    deleted                     BIGINT        NOT NULL DEFAULT 0 COMMENT '逻辑删除标识（0未删除，删除后回填主键ID）',
    PRIMARY KEY (id),
    UNIQUE KEY uk_ext_open_app_key_deleted (app_key, deleted),
    KEY idx_ext_open_app_tenant_status (tenant_id, status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='开放平台入站应用凭据表';

CREATE TABLE IF NOT EXISTS ext_open_webhook (
    id                          BIGINT        NOT NULL COMMENT '主键ID（雪花ID）',
    tenant_id                   BIGINT        NOT NULL DEFAULT 0 COMMENT '所属租户ID',
    app_id                      BIGINT        NULL COMMENT '可选弱关联开放应用ID（软删App时自动置NULL解绑）',
    webhook_name                VARCHAR(120)  NOT NULL COMMENT '订阅名称',
    target_url                  VARCHAR(512)  NOT NULL COMMENT '出站回调目标URL（prod强制HTTPS）',
    webhook_secret              VARCHAR(255)  NOT NULL COMMENT '主签名密钥（whsec_前缀，随机IV AES密文，StrictEncrypt）',
    secondary_secret            VARCHAR(255)  NULL COMMENT '轮换宽限期副密钥（随机IV AES密文，StrictEncrypt）',
    secondary_secret_expire_time DATETIME     NULL COMMENT '副密钥宽限过期时间',
    subscribed_events_json      TEXT          NOT NULL COMMENT '订阅事件类型JSON数组',
    custom_headers_json         VARCHAR(2000) NULL COMMENT '可选自定义非保留出站请求头JSON对象',
    timeout_ms                  INT           NOT NULL DEFAULT 5000 COMMENT '单次读取超时毫秒数（受底座pool.max-read-timeout封顶）',
    max_retries                 INT           NOT NULL DEFAULT 5 COMMENT '最大自动退避重试次数（0~5）',
    status                      VARCHAR(32)   NOT NULL DEFAULT 'ACTIVE' COMMENT '状态（ACTIVE启用 / DISABLED停用 / CIRCUIT_OPEN已熔断）',
    consecutive_failures        INT           NOT NULL DEFAULT 0 COMMENT '连续失败次数（成功即归零，测试推送不计入）',
    skipped_count               BIGINT        NOT NULL DEFAULT 0 COMMENT '熔断期间静默跳过的投递事件计数',
    last_skipped_time           DATETIME      NULL COMMENT '最近一次熔断跳过时间',
    circuit_opened_time         DATETIME      NULL COMMENT '最近一次触发熔断时间',
    last_delivery_time          DATETIME      NULL COMMENT '最近一次物理投递时间',
    remark                      VARCHAR(500)  NULL COMMENT '备注',
    create_by                   VARCHAR(64)   NOT NULL DEFAULT 'SYSTEM' COMMENT '创建人',
    create_time                 DATETIME      NOT NULL COMMENT '创建时间',
    update_by                   VARCHAR(64)   NOT NULL DEFAULT 'SYSTEM' COMMENT '更新人',
    update_time                 DATETIME      NOT NULL COMMENT '更新时间',
    deleted                     BIGINT        NOT NULL DEFAULT 0 COMMENT '逻辑删除标识（0未删除，删除后回填主键ID）',
    PRIMARY KEY (id),
    KEY idx_ext_open_webhook_tenant_status (tenant_id, status),
    KEY idx_ext_open_webhook_tenant_app (tenant_id, app_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='开放平台出站Webhook订阅端点表';

CREATE TABLE IF NOT EXISTS ext_open_call_log (
    id           BIGINT       NOT NULL COMMENT '主键ID（雪花ID）',
    tenant_id    BIGINT       NOT NULL DEFAULT 0 COMMENT '归属租户ID',
    app_id       BIGINT       NOT NULL COMMENT '命中应用ID（未知AppKey默认不写库，配置开启时记0）',
    app_key      VARCHAR(64)  NOT NULL COMMENT '请求携带AppKey',
    http_method  VARCHAR(16)  NOT NULL COMMENT 'HTTP方法',
    request_path VARCHAR(512) NOT NULL COMMENT '请求URI路径',
    client_ip    VARCHAR(64)  NOT NULL COMMENT '客户端真实IP',
    http_status  INT          NOT NULL COMMENT 'HTTP响应状态码',
    biz_code     INT          NOT NULL COMMENT '业务错误码（200或116xxx等）',
    error_msg    VARCHAR(512) NULL COMMENT '截断失败原因摘要（不含签名与正文明文）',
    duration_ms  BIGINT       NOT NULL DEFAULT 0 COMMENT '服务端耗时（毫秒）',
    trace_id     VARCHAR(64)  NULL COMMENT '链路追踪ID',
    create_time  DATETIME     NOT NULL COMMENT '调用发生时间',
    PRIMARY KEY (id),
    KEY idx_ext_open_call_log_tenant_time (tenant_id, create_time DESC),
    KEY idx_ext_open_call_log_app_time (tenant_id, app_id, create_time DESC),
    KEY idx_ext_open_call_log_create_time (create_time)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='开放平台入站API调用审计日志表';

CREATE TABLE IF NOT EXISTS ext_open_webhook_log (
    id                  BIGINT        NOT NULL COMMENT '主键ID（雪花ID）',
    tenant_id           BIGINT        NOT NULL DEFAULT 0 COMMENT '归属租户ID',
    webhook_id          BIGINT        NOT NULL COMMENT '订阅端点ID',
    event_id            VARCHAR(64)   NOT NULL COMMENT '标准事件全局唯一ID',
    event_type          VARCHAR(120)  NOT NULL COMMENT '事件类型编码',
    target_url_masked   VARCHAR(512)  NOT NULL COMMENT '脱敏后的目标回调URL',
    payload_json        TEXT          NOT NULL COMMENT '原始出站JSON信封载荷（供重试与不可变重放）',
    delivery_status     VARCHAR(32)   NOT NULL COMMENT '投递状态（SUCCESS / PENDING_RETRY / RETRYING / DEAD_LETTER）',
    failure_category    VARCHAR(32)   NULL COMMENT '失败分类（对齐WebhookFailureCategory）',
    http_status         INT           NULL COMMENT '远端HTTP响应码',
    resolved_ip         VARCHAR(64)   NULL COMMENT 'DNS Pinning实际命中IP',
    response_snippet    VARCHAR(4096) NULL COMMENT '截断响应体片段（<=4KB）',
    error_message       VARCHAR(512)  NULL COMMENT '截断失败摘要',
    duration_ms         BIGINT        NOT NULL DEFAULT 0 COMMENT '本次投递耗时（毫秒）',
    retry_count         INT           NOT NULL DEFAULT 0 COMMENT '已完成重试次数',
    max_retries         INT           NOT NULL DEFAULT 5 COMMENT '最大允许重试次数',
    next_retry_time     DATETIME      NULL COMMENT '下一次计划退避重试时间',
    lock_until          DATETIME      NULL COMMENT 'CAS抢占RETRYING状态租约过期时间（防节点宕机卡死）',
    is_test             TINYINT       NOT NULL DEFAULT 0 COMMENT '是否管理台测试推送（0正式 1测试）',
    replay_from_log_id  BIGINT        NULL COMMENT '手动重放关联的原死信/失败日志ID',
    trace_id            VARCHAR(64)   NULL COMMENT '链路追踪ID',
    create_time         DATETIME      NOT NULL COMMENT '首推或重放创建时间',
    update_time         DATETIME      NOT NULL COMMENT '最近状态更新时间',
    PRIMARY KEY (id),
    KEY idx_ext_open_wh_log_tenant_time (tenant_id, create_time DESC),
    KEY idx_ext_open_wh_log_hook_time (tenant_id, webhook_id, create_time DESC),
    KEY idx_ext_open_wh_log_retry_scan (delivery_status, next_retry_time),
    KEY idx_ext_open_wh_log_lease_scan (delivery_status, lock_until),
    KEY idx_ext_open_wh_log_create_time (create_time)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='开放平台出站Webhook投递台账与死信重试表';

-- ----------------------------------------------------------------------------
-- ext-open-platform 确定性菜单与按钮权限种子（55000 ~ 55007，挂于 2000 基础配置目录）
-- ----------------------------------------------------------------------------

INSERT INTO sys_menu (
    id, parent_id, menu_type, title, name, path, component, redirect, perms, icon,
    sort, visible, status, keep_alive, is_external, platform_only,
    create_by, create_time, update_by, update_time, deleted
)
SELECT 55000, 2000, 'C', '开放平台', 'ExtOpenPlatform', '/ext/open-platform', 'ext/open-platform/index', NULL, NULL, 'Connection',
       6, 0, 0, 1, 0, 0,
       'SYSTEM', NOW(), 'SYSTEM', NOW(), 0
FROM (SELECT 1 AS seed_anchor) t
WHERE NOT EXISTS (SELECT 1 FROM sys_menu WHERE id = 55000);

INSERT INTO sys_menu (
    id, parent_id, menu_type, title, name, path, component, redirect, perms, icon,
    sort, visible, status, keep_alive, is_external, platform_only,
    create_by, create_time, update_by, update_time, deleted
)
SELECT 55001, 55000, 'F', '开放平台查询', NULL, NULL, NULL, NULL, 'ext:open-platform:list', NULL,
       1, 0, 0, 0, 0, 0,
       'SYSTEM', NOW(), 'SYSTEM', NOW(), 0
FROM (SELECT 1 AS seed_anchor) t
WHERE NOT EXISTS (SELECT 1 FROM sys_menu WHERE id = 55001);

INSERT INTO sys_menu (
    id, parent_id, menu_type, title, name, path, component, redirect, perms, icon,
    sort, visible, status, keep_alive, is_external, platform_only,
    create_by, create_time, update_by, update_time, deleted
)
SELECT 55002, 55000, 'F', '开放应用新增', NULL, NULL, NULL, NULL, 'ext:open-platform:create', NULL,
       2, 0, 0, 0, 0, 0,
       'SYSTEM', NOW(), 'SYSTEM', NOW(), 0
FROM (SELECT 1 AS seed_anchor) t
WHERE NOT EXISTS (SELECT 1 FROM sys_menu WHERE id = 55002);

INSERT INTO sys_menu (
    id, parent_id, menu_type, title, name, path, component, redirect, perms, icon,
    sort, visible, status, keep_alive, is_external, platform_only,
    create_by, create_time, update_by, update_time, deleted
)
SELECT 55003, 55000, 'F', '开放应用编辑', NULL, NULL, NULL, NULL, 'ext:open-platform:update', NULL,
       3, 0, 0, 0, 0, 0,
       'SYSTEM', NOW(), 'SYSTEM', NOW(), 0
FROM (SELECT 1 AS seed_anchor) t
WHERE NOT EXISTS (SELECT 1 FROM sys_menu WHERE id = 55003);

INSERT INTO sys_menu (
    id, parent_id, menu_type, title, name, path, component, redirect, perms, icon,
    sort, visible, status, keep_alive, is_external, platform_only,
    create_by, create_time, update_by, update_time, deleted
)
SELECT 55004, 55000, 'F', '开放应用删除', NULL, NULL, NULL, NULL, 'ext:open-platform:delete', NULL,
       4, 0, 0, 0, 0, 0,
       'SYSTEM', NOW(), 'SYSTEM', NOW(), 0
FROM (SELECT 1 AS seed_anchor) t
WHERE NOT EXISTS (SELECT 1 FROM sys_menu WHERE id = 55004);

INSERT INTO sys_menu (
    id, parent_id, menu_type, title, name, path, component, redirect, perms, icon,
    sort, visible, status, keep_alive, is_external, platform_only,
    create_by, create_time, update_by, update_time, deleted
)
SELECT 55005, 55000, 'F', '密钥轮换吊销', NULL, NULL, NULL, NULL, 'ext:open-platform:rotate-secret', NULL,
       5, 0, 0, 0, 0, 0,
       'SYSTEM', NOW(), 'SYSTEM', NOW(), 0
FROM (SELECT 1 AS seed_anchor) t
WHERE NOT EXISTS (SELECT 1 FROM sys_menu WHERE id = 55005);

INSERT INTO sys_menu (
    id, parent_id, menu_type, title, name, path, component, redirect, perms, icon,
    sort, visible, status, keep_alive, is_external, platform_only,
    create_by, create_time, update_by, update_time, deleted
)
SELECT 55006, 55000, 'F', 'Webhook治理', NULL, NULL, NULL, NULL, 'ext:open-platform:webhook', NULL,
       6, 0, 0, 0, 0, 0,
       'SYSTEM', NOW(), 'SYSTEM', NOW(), 0
FROM (SELECT 1 AS seed_anchor) t
WHERE NOT EXISTS (SELECT 1 FROM sys_menu WHERE id = 55006);

INSERT INTO sys_menu (
    id, parent_id, menu_type, title, name, path, component, redirect, perms, icon,
    sort, visible, status, keep_alive, is_external, platform_only,
    create_by, create_time, update_by, update_time, deleted
)
SELECT 55007, 55000, 'F', '日志查看与重放', NULL, NULL, NULL, NULL, 'ext:open-platform:log', NULL,
       7, 0, 0, 0, 0, 0,
       'SYSTEM', NOW(), 'SYSTEM', NOW(), 0
FROM (SELECT 1 AS seed_anchor) t
WHERE NOT EXISTS (SELECT 1 FROM sys_menu WHERE id = 55007);
```

#### 3.2.3 PostgreSQL 15+/18 (`classpath:db/migration/ext_open_platform/postgresql/V1.0.0__ext_open_platform_init.sql`)

与 MySQL 1:1 严格对称（同步兼容 H2 `MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE`）：
- `DATETIME` 统一替换为 `TIMESTAMP`、`TINYINT` 统一替换为 `SMALLINT`、移除 `ENGINE`/`CHARSET`/行内 `COMMENT`；
- 独立使用 `CREATE UNIQUE INDEX IF NOT EXISTS uk_ext_open_app_key_deleted ON ext_open_app (app_key, deleted);` 与对应普通索引 `CREATE INDEX IF NOT EXISTS ...`；
- 使用 `COMMENT ON TABLE` 与 `COMMENT ON COLUMN` 完整保留字段语义注解；
- 使用 `CURRENT_TIMESTAMP` 写入与 MySQL 完全对称的 `sys_menu` 种子 `55000 ~ 55007`。

---

### 3.3 全量 HTTP 端点契约表

#### 3.3.1 入站开放端点（`/open/**`）

| 端点 | 注解与授权 | 入参 / 出参契约 |
| :--- | :--- | :--- |
| **`GET /open/v1/ping`** | `@Anonymous`<br>`@OpenPlatformScope("open:ping:read")` | 返回 `Result<OpenPingVO>`：`{ appKey, appName, tenantId (string), scopes: string[], serverTime ("yyyy-MM-dd HH:mm:ss") }`，供对接方验签、限流与连通性自检。 |

#### 3.3.2 后台元数据与开放应用端点（`/admin/ext/open-platform/**`）

| 端点 | 权限标识 | 核心契约与行为规则 |
| :--- | :--- | :--- |
| **`GET /admin/ext/open-platform/scopes`** | `@SaCheckLogin`<br>`@SaCheckPermission("ext:open-platform:list")` | 聚合全部 `OpenPlatformScopeDescriptor` Bean，返回分组 Scope 目录列表。 |
| **`GET /admin/ext/open-platform/event-types`** | `@SaCheckLogin`<br>`@SaCheckPermission("ext:open-platform:list")` | 聚合全部 `OpenWebhookEventDescriptor` Bean，返回可订阅事件目录及 `samplePayload`。 |
| **`GET /admin/ext/open-platform/apps/page`** | `ext:open-platform:list` | 入参：`OpenAppPageQuery`（`appName?`, `appKey?`, `status?`）；出参：脱敏分页（含 `hasSecondarySecret`、`secondarySecretExpireTime`、`secretMasked`）。 |
| **`GET /admin/ext/open-platform/apps/{id}`** | `ext:open-platform:list` | 返回单个应用脱敏详情（**绝不含密钥明文**）。 |
| **`POST /admin/ext/open-platform/apps`** | `ext:open-platform:create`<br>`@OperateLog` | 创建应用并签发 `ak_` + `sk_`；校验 `scopes` 属于合法目录、`ipWhitelist` 合法 CIDR/IP；返回 `OpenAppSecretCreatedVO`（**唯一一次携带 `appSecret` 明文**）。 |
| **`PUT /admin/ext/open-platform/apps/{id}`** | `ext:open-platform:update`<br>`@OperateLog` | 编辑名称、Scopes、IP 白名单、限流配额、过期时间与备注（不可改 `appKey`），提交后驱逐缓存。 |
| **`PUT /admin/ext/open-platform/apps/{id}/status`** | `ext:open-platform:update`<br>`@OperateLog` | 切换启停状态（`0` 正常 / `1` 停用），立即驱逐缓存；**不影响关联 Webhook 投递**。 |
| **`DELETE /admin/ext/open-platform/apps/{id}`** | `ext:open-platform:delete`<br>`@OperateLog` | 逻辑删除应用，并在同库事务内**自动将当前租户下关联该 `appId` 的 `ext_open_webhook.app_id` 置 `NULL` 解绑**，随后驱逐缓存。 |
| **`POST /admin/ext/open-platform/apps/{id}/rotate-secret`** | `ext:open-platform:rotate-secret`<br>`@OperateLog` | 入参：`SecretRotateRequest { gracePeriodHours: 0\|1\|6\|24\|72 }`（默认 `24`）；将原主密钥下沉为副密钥（若 `0` 则副密钥直接置 `NULL`），生成新 `sk_` 并驱逐缓存，**一次性返回新 `appSecret` 明文**。 |
| **`POST /admin/ext/open-platform/apps/{id}/revoke-secondary-secret`** | `ext:open-platform:rotate-secret`<br>`@OperateLog` | 立即清零 `secondary_secret` 与 `secondary_secret_expire_time` 并驱逐集群缓存。 |

#### 3.3.3 出站 Webhook、日志与死信重放端点

| 端点 | 权限标识 | 核心契约与行为规则 |
| :--- | :--- | :--- |
| **`GET /admin/ext/open-platform/webhooks/page`** | `ext:open-platform:list` | 分页检索 Webhook（支持按 `webhookName`、`status`、`appId` 过滤；带 `skippedCount`、`consecutiveFailures`、`hasSecondarySecret` 与脱敏 `secretMasked`）。 |
| **`GET /admin/ext/open-platform/webhooks/{id}`** | `ext:open-platform:list` | 返回订阅详情（含关联应用名、脱敏密钥摘要、熔断指标）。 |
| **`POST /admin/ext/open-platform/webhooks`** | `ext:open-platform:webhook`<br>`@OperateLog` | 若填 `appId` 须校验其归属当前租户且未删；调用 `WebhookTemplate#validateEndpoint` 执行 SSRF/协议预检（遇拦截抛 `116011`/`116012`）；禁止 customHeaders 注入保留/内部头；签发 `whsec_` 并**一次性返回明文 `webhookSecret`**。 |
| **`PUT /admin/ext/open-platform/webhooks/{id}`** | `ext:open-platform:webhook`<br>`@OperateLog` | 更新订阅配置、URL（同走 SSRF 预检）、事件列表、超时/重试上限与可选 `appId`，提交后驱逐缓存。 |
| **`PUT /admin/ext/open-platform/webhooks/{id}/status`** | `ext:open-platform:webhook`<br>`@OperateLog` | 人工启停（`ACTIVE` / `DISABLED`）；处于 `CIRCUIT_OPEN` 时须走 `/reset-circuit` 明确复位（或允许 `DISABLED`）。 |
| **`DELETE /admin/ext/open-platform/webhooks/{id}`** | `ext:open-platform:webhook`<br>`@OperateLog` | 逻辑删除订阅并驱逐缓存。 |
| **`POST /admin/ext/open-platform/webhooks/{id}/rotate-secret`** | `ext:open-platform:rotate-secret`<br>`@OperateLog` | 主副平滑轮换（`0/1/6/24/72h`，默认 `24h`）并驱逐缓存，**一次性返回新 `whsec_` 明文**。 |
| **`POST /admin/ext/open-platform/webhooks/{id}/revoke-secondary-secret`** | `ext:open-platform:rotate-secret`<br>`@OperateLog` | 立即清零副密钥并驱逐集群缓存。 |
| **`POST /admin/ext/open-platform/webhooks/{id}/test`** | `ext:open-platform:webhook`<br>`@OperateLog` | 走 `WebhookTemplate` 全链路 SSRF 防护与真实 `WebhookSecret` 签名发送 `open.ping.test`；**无论成功失败均落库 `is_test = 1` 日志，不计入 `consecutive_failures` 且不触发自动重试**，同步返回 `WebhookTestResultVO`。 |
| **`POST /admin/ext/open-platform/webhooks/{id}/reset-circuit`** | `ext:open-platform:webhook`<br>`@OperateLog` | 仅限 `CIRCUIT_OPEN` 状态调用：置 `status = 'ACTIVE'`、`consecutive_failures = 0`、`skipped_count = 0`、`circuit_opened_time = NULL` 并驱逐缓存。 |
| **`GET /admin/ext/open-platform/call-logs/page`** | `ext:open-platform:log` | 按 `appId`、`appKey`、`httpMethod`、`httpStatus`、`bizCode`、时间范围分页检索调用日志。 |
| **`GET /admin/ext/open-platform/call-logs/{id}`** | `ext:open-platform:log` | 调用日志只读详情。 |
| **`GET /admin/ext/open-platform/webhook-logs/page`** | `ext:open-platform:log` | 按 `webhookId`、`eventId`、`eventType`、`deliveryStatus`、`isTest`、时间范围分页检索投递日志。 |
| **`GET /admin/ext/open-platform/webhook-logs/{id}`** | `ext:open-platform:log` | 投递日志详情（含 `payloadJson`、`responseSnippet`、`resolvedIp`、`failureCategory`）。 |
| **`POST /admin/ext/open-platform/webhook-logs/{id}/replay`** | `ext:open-platform:log`<br>`@OperateLog` | 对非 `SUCCESS` 且非 `RETRYING` 的正式日志（`is_test = 0`）执行不可变重放：**沿用原 `eventId` 与 `payloadJson`（`WebhookDeliveryRequest.ofRaw`）按当前有效端点配置与最新双密钥同步/异步投递，追加新建日志记录（`replay_from_log_id = id`），绝不覆写原历史行**；若目标端点已删或被禁用抛 `116015`/`116016`（允许端点在 `ACTIVE` 或刚修复后重放，如仍处于 `CIRCUIT_OPEN` 则拒绝抛 `116017`）。 |

---

### 3.4 核心引擎与状态机设计

#### 3.4.1 入站 `/open/**` 路径级 Fail-Closed 过滤链与上下文隔离

```mermaid
flowchart TD
    REQ["HTTP /open/** 请求<br/>(网关已走 C14 anonymous-only-paths 清头 + 签 Same-Token)"] --> WRAP["OpenPlatformAuthFilter<br/>有界 CachedBodyHttpServletRequest (<=1MB)"]
    WRAP --> HDR["校验必填头 X-App-Key / X-Timestamp / X-Nonce / X-Signature<br/>缺头立即 401 (116002)"]
    HDR --> LOOKUP["本地短TTL缓存 / TenantContextHolder.runWithoutTenant 查 ext_open_app"]
    LOOKUP -->|"不存在或已软删"| UNK["默认仅打结构化 WARN 不写库 (log-unknown-app=false)<br/>返回 401 (116003)"]
    LOOKUP -->|"命中 App"| STATE["核验状态=0 & 未过期 & RemoteTenantService.isTenantAvailable<br/>不满足返回 403 (116004/116005/116010)"]
    STATE --> IP["校验 IP 白名单 (CidrMatcher / IpMatcher)<br/>不匹配返回 403 (116006)"]
    IP --> TS["校验 X-Timestamp 时间窗 (默认 ±300s)<br/>超窗返回 401 (116007)"]
    TS --> NONCE["IdempotentKeyStore#tryLock (Fail-Closed 无Redis在prod禁降级)<br/>重复返回 401 (116008)"]
    NONCE --> SIGN["SignCanonicalUtil.buildRequestCanonicalString<br/>HmacSha256Signer.verify 主密钥 / 宽限内副密钥<br/>均失败返回 401 (116009)"]
    SIGN --> RL["RateLimiterStore#tryAcquire(open:rl:appKey, limitPerMin, 60s)<br/>超限返回 429 (116011)"]
    RL --> CTX["OpenAppContextHolder + TenantContextHolder.runWithTenant(app.tenantId)<br/>进入 MVC ➔ OpenPlatformScopeInterceptor 强检 @OpenPlatformScope (缺注解/无权限 403)"]
    CTX --> FINALLY["finally: 恢复 TenantContextHolder & clear OpenAppContextHolder<br/>异步写入 ext_open_call_log + 节流刷新 last_call_time"]
```

- **关键防御细节**：
  1. **有界请求体与 Nonce 顺序**：请求体缓存硬上限由 `max-body-size` 控制（默认 `1MB`，超限立即返回 `400` 避免内存打满）；仅当时间戳在窗口内时才写入 Nonce 键（键格式 `solid:ext:open:nonce:<appKey>:<nonce>`，TTL 与 `timestamp-tolerance-seconds` 一致），避免恶意过期报文塞满 Redis；
  2. **Nonce Fail-Closed**：当装配了 Redis（或 `prod` 守卫强控）而 `IdempotentKeyStore` 抛出 `DataAccessException` 时，严格拒绝放行并返回 `500`/`401` 安全错误（绝不降级放行）；
  3. **多租户零信任隔离**：在 `OpenPlatformAuthFilter` 捕获外层 `TenantSnapshot` 后使用 `TenantContextHolder.runWithTenant(app.getTenantId(), ...)` 执行下游调用链，并在 `finally` 块无条件调用 `OpenAppContextHolder.clear()` 与 `TenantContextHolder.restore(snapshot)`，杜绝虚拟线程复用污染；
  4. **异步刷新 `last_call_time`**：仅当距离上次刷新超过 `60s`（或按批节流）才异步更新 `ext_open_app.last_call_time`，避免高频开放 API 引发单行热点行锁冲突。

#### 3.4.2 双密钥轮换、加密模型与 Redis Pub/Sub 集群热驱逐

- **凭据生成规则**：
  - `appKey`：`"ak_" + 24位安全随机 Base62/Hex`；
  - `appSecret`：`"sk_" + 32字节密码学随机高熵字符串`；
  - `webhookSecret`：`WebhookHeaderConstants.SECRET_PREFIX`（`"whsec_"`）+ 32 字节安全随机高熵字符串（或委派 `WebhookTemplate#generateSecret()`）。
- **单向热缓存 + 跨节点即时失效**：
  - `OpenPlatformCacheService` 内建有界本地缓存（Caffeine / 有界 Lru，TTL 默认 `60s`，分别缓存 `appByKey` 与 `webhooksByTenantAndEvent`）；
  - 当集群任一节点修改/启停/轮换/吊销/删除 App 或 Webhook，或管理台/事件重置熔断时，在 `TransactionSynchronization#afterCommit` 发送一条仅含 `{ "nodeId": "...", "kind": "APP|WEBHOOK", "key": "..." }` 的 Redis Pub/Sub 消息至 `solid:ext:open-platform:cache-evict`；接收节点比对 `nodeId` 防回环并即时清除本地缓存。

#### 3.4.3 出站 Webhook 投递、租约 CAS 重试、熔断与不可变重放

```mermaid
stateDiagram-v2
    [*] --> 首推异步执行: afterCommit 触发
    首推异步执行 --> SUCCESS: HTTP 2xx
    首推异步执行 --> DEAD_LETTER: SSRF阻断 / 不可重试4xx (400/401/403/404)
    首推异步执行 --> PENDING_RETRY: 可重试失败 (超时/网络/5xx/429) 且 max_retries > 0
    首推异步执行 --> DEAD_LETTER: 可重试失败 且 max_retries == 0
    PENDING_RETRY --> RETRYING: "@Scheduled(15s) DB CAS抢占 & 写入 lock_until = now + 5m"
    RETRYING --> RETRYING: "节点宕机致 lock_until < now，超时租约重抢占"
    RETRYING --> SUCCESS: 重试成功 (连续失败归零)
    RETRYING --> PENDING_RETRY: 仍失败且 retry_count < max_retries (按退避阶梯推算 next_retry_time)
    RETRYING --> DEAD_LETTER: 达到最大重试次数或遭遇不可重试4xx/SSRF
    DEAD_LETTER --> [*]: 管理员人工重放 (保留原日志，追加 replay_from_log_id 新行)
```

1. **事务 `afterCommit` 防幽灵事件**：
   `OpenWebhookEventPublisher` 在 `TransactionSynchronizationManager.isSynchronizationActive()` 为真时，注册 `afterCommit()` 回调后再提交到受管异步线程池（`extOpenWebhookExecutor`），保证业务事务回滚绝不外发 Webhook。
2. **订阅匹配、租户可用性与熔断静默计数**：
   - 先校验目标 `tenantId`（非 `0` 时调用 `RemoteTenantService#isTenantAvailable(tenantId)`，不可用直接跳过）；
   - 查询当前租户下 `deleted = 0` 且订阅了 `eventType` 的有效端点：
     - `status == 'DISABLED'`：直接跳过；
     - **`status == 'CIRCUIT_OPEN'`**：**不插入 `ext_open_webhook_log`**，执行原子 SQL `UPDATE ext_open_webhook SET skipped_count = skipped_count + 1, last_skipped_time = ? WHERE id = ? AND status = 'CIRCUIT_OPEN'`；
     - `status == 'ACTIVE'`：构造 `WebhookEventEnvelope`（`eventId`, `eventType`, `timestamp`, `tenantId`, `apiVersion = "v1"`, `data`）序列化为 `payload_json`，调用 `WebhookTemplate#deliver`（传入 `WebhookSecret.of(primarySecret, validSecondarySecret)`，由底座自动签发 `X-Webhook-Id`、`X-Webhook-Delivery-Id`、`X-Webhook-Timestamp`、`X-Webhook-Signature: t=...,v1=...,v0=...` 及全链路 SSRF 硬拦截）。
3. **熔断阈值与连续失败计数规则**：
   - 仅**正式投递（`is_test = 0`）**参与熔断计数，**管理台测试推送（`is_test = 1`）绝不递增失败计数、绝不重置或触发熔断、绝不入重试队列**；
   - 正式投递成功时：原子重置 `consecutive_failures = 0`、`last_delivery_time = now`；
   - 正式投递失败时：在数据库原子递增 `consecutive_failures = consecutive_failures + 1`；当 `consecutive_failures >= circuitBreakerThreshold`（默认 `10`）且原状态为 `ACTIVE` 时，CAS 置 `status = 'CIRCUIT_OPEN'`、`circuit_opened_time = now` 并立即广播缓存驱逐。
4. **租约式 CAS 后台回收器（`@Scheduled(fixedDelay = 15000)`）**：
   - 每次批量捞取最多 `batchSize`（默认 `50`）条满足以下任一条件的 `ext_open_webhook_log`（用 `TenantContextHolder.runWithoutTenant` 跨租户扫描）：
     1. `delivery_status = 'PENDING_RETRY' AND next_retry_time <= now`；
     2. **`delivery_status = 'RETRYING' AND lock_until < now`**（接管宕机节点遗留卡死任务）。
   - 执行单条原子抢占更新：
     `UPDATE ext_open_webhook_log SET delivery_status = 'RETRYING', lock_until = :leaseEnd, update_time = :now WHERE id = :id AND ((delivery_status = 'PENDING_RETRY' AND next_retry_time <= :now) OR (delivery_status = 'RETRYING' AND lock_until < :now))`；影响行数 `== 1` 方可执行 HTTP 投递；
   - 根据 `WebhookDeliveryResult` 结果计算下次延迟（优先委托 `WebhookTemplate#getBackoffCalculator().nextRetryAt(attempt, retryAfterDuration)`，对应配置阶梯 `10s, 1m, 5m, 30m, 2h` + `EQUAL` Jitter）；重放使用 **`WebhookDeliveryRequest.ofRaw`** 保留原 `eventId` 与 `payload_json` 一字不改。
5. **每日低峰物理清理（`@Scheduled(cron = "0 30 3 * * ?")`）**：
   - 使用 Redisson / Redis 分布式锁（如 `solid:ext:open-platform:log-cleanup-lock`，持锁防多节点并发）；
   - 按 `log-retention-days`（默认 `30` 天）与单批上限 `1000` 条循环物理删除 `ext_open_call_log` 与 `ext_open_webhook_log` 中 `create_time < cutoff` 的过期记录，单批之间可控休眠防长事务与主从延迟。

---

### 3.5 配置 Schema、单开关处理器与 `prod` Fail-Fast 守卫

#### 3.5.1 `SolidExtOpenPlatformProperties`（`ateng.solid.ext.open-platform.*`）

| 配置路径 | 类型 | 默认值 | 说明与约束 |
| :--- | :--- | :--- | :--- |
| `ateng.solid.ext.open-platform.enabled` | `boolean` | `false` | 扩展总开关（对应环境变量 `SOLID_EXT_OPEN_PLATFORM_ENABLED`） |
| `ateng.solid.ext.open-platform.timestamp-tolerance-seconds` | `long` | `300` | 入站 `X-Timestamp` 允许时钟漂移与防重放时间窗（秒，范围 `30 ~ 900`） |
| `ateng.solid.ext.open-platform.max-body-size` | `DataSize` | `1MB` | 入站 `/open/**` 计算 `BodySha256` 的有界缓存上限（超限直返 `400`） |
| `ateng.solid.ext.open-platform.default-rate-limit-per-minute` | `int` | `600` | 应用未单配限流配额时的默认每分钟请求上限 |
| `ateng.solid.ext.open-platform.cache-ttl-seconds` | `long` | `60` | 本地热点应用与订阅缓存 TTL（秒，变更走 Redis Pub/Sub 提前驱逐） |
| `ateng.solid.ext.open-platform.log-unknown-app` | `boolean` | `false` | 是否将未知 `AppKey` 请求写入 `ext_open_call_log`（默认关闭防公网扫描打爆库） |
| `ateng.solid.ext.open-platform.log-retention-days` | `int` | `30` | 双日志表自动清理留存天数（`>= 1`） |
| `ateng.solid.ext.open-platform.default-grace-period-hours` | `int` | `24` | 密钥轮换默认宽限小时数 |
| `ateng.solid.ext.open-platform.webhook.circuit-breaker-threshold` | `int` | `10` | 出站端点触发 `CIRCUIT_OPEN` 的连续失败阈值 |
| `ateng.solid.ext.open-platform.webhook.max-retries` | `int` | `5` | 正式事件默认最大自动重试次数 |
| `ateng.solid.ext.open-platform.webhook.retry-poll-batch-size` | `int` | `50` | `@Scheduled(15s)` 单轮捞取重试批大小 |
| `ateng.solid.ext.open-platform.webhook.retry-lease-seconds` | `long` | `300` | 重试任务 `RETRYING` 独占租约秒数（`5m`） |

#### 3.5.2 `ExtOpenPlatformEnvironmentPostProcessor` 单开关联动

- 注册于 `META-INF/spring/org.springframework.boot.env.EnvironmentPostProcessor`，当 `ateng.solid.ext.open-platform.enabled=true` 时，以最低优先级（`addLast`）注入默认配置（扩展关闭时不插入任何覆盖，零干扰下游 `biz-*`）：
  - `ateng.boot.webhook.enabled=true`
  - `ateng.boot.webhook.retry.max-attempts=6`（含首推 1 次 + 最多 5 次重试）
  - `ateng.boot.webhook.retry.schedule[0..4]` = `10s`, `1m`, `5m`, `30m`, `2h`
  - `ateng.boot.webhook.security.max-response-bytes=16KB`

#### 3.5.3 `ExtOpenPlatformProdFailFastGuard`（`prod` 启动期 Fail-Fast 清单）

当 `ateng.solid.ext.open-platform.enabled=true` 且激活 `prod` / `production` / `prod-*` / `prod_*` Profile 时，启动期检查下列任一项失败即抛出 `IllegalStateException` 中止启动：
1. 必须存在 `StringRedisTemplate`（及 `RedisRateLimiterStore` / Redis Nonce 实现，严禁 `prod` 退化为单机内存限流/防重放）；
2. `ateng.boot.mybatis-plus.crypto.secret-key` 必须非空、非 `YOUR_*` 占位符且满足合法 AES 密钥长度；
3. `ateng.boot.webhook.security.require-https` 必须为 `true`、`block-private-addresses` 必须为 `true`；
4. `ateng.boot.webhook.security.http-allowed-hosts` 与 `ateng.boot.webhook.security.private-address-allowed-hosts` 均**必须为空集合**（严禁生产环境残留临时测试白名单）。

---

### 3.6 业务错误码（`ExtOpenPlatformResultCode`，`116001 ~ 116020`）

| 错误码 | 枚举常量 | HTTP 建议映射 | 触发场景与说明 |
| :---: | :--- | :---: | :--- |
| `116001` | `OPEN_PLATFORM_EXTENSION_DISABLED` | `403` | 开放平台扩展未启用 |
| `116002` | `OPEN_AUTH_HEADERS_MISSING` | `401` | 缺少必填签名头（`X-App-Key`/`X-Timestamp`/`X-Nonce`/`X-Signature`） |
| `116003` | `OPEN_APP_NOT_FOUND` | `401` | 请求对应的开放应用不存在或已删除 |
| `116004` | `OPEN_APP_DISABLED` | `403` | 开放应用处于停用状态 |
| `116005` | `OPEN_APP_EXPIRED` | `403` | 开放应用已超过有效期 |
| `116006` | `OPEN_IP_FORBIDDEN` | `403` | 请求来源 IP 未命中应用 IP 白名单 |
| `116007` | `OPEN_TIMESTAMP_EXPIRED` | `401` | `X-Timestamp` 格式非法或超出允许时间漂移窗口 |
| `116008` | `OPEN_NONCE_REPLAYED` | `401` | `X-Nonce` 重复使用或分布式防重放存储不可用 |
| `116009` | `OPEN_SIGNATURE_INVALID` | `401` | HMAC-SHA256 签名不匹配（主密钥与有效副密钥均未命中） |
| `116010` | `OPEN_TENANT_UNAVAILABLE` | `403` | 应用所属工作租户不存在、已删除或已停用/过期 |
| `116011` | `OPEN_SCOPE_FORBIDDEN` | `403` | 目标接口未声明 `@OpenPlatformScope` 或应用未获得对应 Scope 授权 |
| `116012` | `OPEN_RATE_LIMIT_EXCEEDED` | `429` | 超出应用每分钟请求配额或网关入口限流阈值 |
| `116013` | `OPEN_BODY_TOO_LARGE` | `400` | 入站 `/open/**` 请求体超过 `max-body-size` 上限 |
| `116014` | `OPEN_CONFIG_PARAM_INVALID` | `400` | Scope 非法、IP/CIDR 格式非法、自定义头含保留内部头或宽限期参数不合法 |
| `116015` | `OPEN_WEBHOOK_URL_BLOCKED` | `400` | 目标 URL 非法或命中 `WebhookTemplate` SSRF / 非 HTTPS / 保留地址硬拦截 |
| `116016` | `OPEN_WEBHOOK_NOT_FOUND` | `404` | 目标 Webhook 订阅端点不存在或不属于当前租户 |
| `116017` | `OPEN_WEBHOOK_CIRCUIT_OPEN` | `409` | 端点当前处于 `CIRCUIT_OPEN` 熔断态，须先确认连通后手动重置熔断再重放 |
| `116018` | `OPEN_WEBHOOK_LOG_NOT_REPLAYABLE` | `409` | 投递日志已成功、正在重试中或属于 `is_test=1` 测试记录，禁止重放 |
| `116019` | `OPEN_WEBHOOK_APP_BIND_INVALID` | `400` | 弱关联的 `appId` 不存在或不属于当前租户 |
| `116020` | `OPEN_WEBHOOK_TEST_DELIVERY_FAILED` | `502` | 后台测试推送执行失败时供结构化诊断参考（不中断日志落地） |

---

## 4. Cloud 网关双路由、匿名清洗通道、Compose 与 `customize.sh` 裁剪规范

### 4.1 网关双路由、`C14` 匿名清洗通道与 `C15` `HeaderKeyResolver` 限流

| 配置载体 | 同步变更明细（均包裹 `# === EXT:OPEN_PLATFORM_CFG:START/END ===`） |
| :--- | :--- |
| `ateng-solid-cloud-gateway/src/main/resources/application.yml` | 1. 路由 `id: solid-ext-open-platform-admin`（`uri: lb://ateng-solid-cloud-system`、`order: 0`、`predicates: Path=/admin/ext/open-platform/**`）；<br>2. 路由 `id: solid-ext-open-platform-ingress`（`uri: lb://ateng-solid-cloud-system`、`order: 0`、`predicates: Path=/open/**`，并挂接 `RequestRateLimiter` 过滤器：`key-resolver: "#{@headerKeyResolver}"`、`redis-rate-limiter.replenishRate: ${SOLID_EXT_OPEN_PLATFORM_GW_REPLENISH:100}`、`redis-rate-limiter.burstCapacity: ${SOLID_EXT_OPEN_PLATFORM_GW_BURST:200}`）；<br>3. 配置 `ateng.cloud.gateway.rate-limiter.header-name: X-App-Key` 与 `header-fallback-to-ip: true`；<br>4. 将 `"/open/**"` 写入 **`ateng.cloud.gateway.security.anonymous-only-paths`**（`[C14]`：清洗伪造头 + 签发 `Same-Token` + **强制跳过 `populateAuthHeaders`**），**严禁把 `/open/**` 写入 `exclude-paths`**！ |
| `deploy/nacos/ateng-solid-cloud-gateway.yaml` | 同步新增上述双路由、`rate-limiter` 参数与 `anonymous-only-paths: ["/open/**"]` |
| `deploy/nacos/gateway-routes.json` | 同步新增 `solid-ext-open-platform-admin` 与 `solid-ext-open-platform-ingress`（含 `RequestRateLimiter` 过滤器配置） |
| **契约测试联动提醒** | **必改**：同步校验 `GatewayYamlBaselineTest`（确认 `exclude-paths` 未混入 `/open/**`、核对新增 `anonymous-only-paths` 与基线路由）与 `CloudConfigTemplatesContractTest`（含 `gateway-routes.json` 反序列化通过与 `rate-limiter` / 脱敏键断言）。 |

### 4.2 YAML 围栏与 Compose 围栏清单

- **依赖围栏 `OPEN_PLATFORM_DEP`**：`ateng-solid-bootstrap/pom.xml` 与 `ateng-solid-cloud/ateng-solid-cloud-system/pom.xml` 引入 `ateng-solid-ext-open-platform`。
- **YAML 围栏 `OPEN_PLATFORM_CFG`**：
  - `ateng-solid-bootstrap/src/main/resources/application.yml` & `application-local.example.yml`、`ateng-solid-cloud-system/src/main/resources/application.yml` & `application-local.example.yml`、`ateng-solid-cloud/application-cloud-local.example.yml`、`deploy/nacos/ateng-solid-cloud-system.yaml`：写入 `ateng.boot.webhook.enabled: ${SOLID_EXT_OPEN_PLATFORM_ENABLED:false}` 及完整 `ateng.solid.ext.open-platform.*` 节点；
  - `ateng-solid-bootstrap/src/main/resources/application-prod.yml`、`ateng-solid-cloud-system/src/main/resources/application-prod.yml`：显式保持 `ateng.boot.webhook.security.require-https: true`、`block-private-addresses: true`；
  - `ateng-solid-cloud-gateway` 与 Nacos 网关模板：双路由、`anonymous-only-paths` 与限流参数。
- **Compose 围栏 `OPEN_PLATFORM_COMPOSE`**（`deploy/compose/.env.example`）：
  ```dotenv
  # === EXT:OPEN_PLATFORM_COMPOSE:START ===
  SOLID_EXT_OPEN_PLATFORM_ENABLED=false
  SOLID_EXT_OPEN_PLATFORM_LOG_RETENTION_DAYS=30
  SOLID_EXT_OPEN_PLATFORM_DEFAULT_RL_PER_MIN=600
  # === EXT:OPEN_PLATFORM_COMPOSE:END ===
  ```

### 4.3 `scripts/customize/extensions-manifest.mjs` 登记规格

在 `OFFICIAL_EXTENSIONS` 新增 `id: 'open-platform'`（并在 `T5` 运行 `workspace.sh sync-tools` 分发各子仓）：

```javascript
{
  id: 'open-platform',
  label: '对外开放平台与出站 Webhook',
  description: 'HMAC-SHA256 开放 API 验权、单应用动态限流、双密钥宽限轮换与 SSRF 防护出站 Webhook',
  requiresExtensions: [],
  requiresServer: true,
  skipProdFiles: false,
  anchorsExclusionPaths: [],
  anchorsExclusionMarkerIds: ['OPEN_PLATFORM_DEP', 'OPEN_PLATFORM_CFG', 'OPEN_PLATFORM_COMPOSE'],
  anchorsExclusionPatterns: [/ateng\.boot\.webhook\./g, /ateng-boot-webhook/g],
  runtimeToggleConfigKeys: ['ateng.solid.ext.open-platform.enabled', 'ateng.boot.webhook.enabled'],
  runtimeToggleEnvVars: ['SOLID_EXT_OPEN_PLATFORM_ENABLED'],
  server: {
    mavenModules: ['ateng-solid-ext-open-platform'],
    hostDependencies: [
      {
        pomRelPath: 'ateng-solid-bootstrap/pom.xml',
        artifactId: 'ateng-solid-ext-open-platform',
        markerId: 'OPEN_PLATFORM_DEP',
      },
      {
        pomRelPath: 'ateng-solid-cloud/ateng-solid-cloud-system/pom.xml',
        artifactId: 'ateng-solid-ext-open-platform',
        markerId: 'OPEN_PLATFORM_DEP',
      },
    ],
    extraPaths: [
      // T2 落地时补齐 bootstrap、cloud-system、cloud-gateway 新增集成与契约测试精确路径
    ],
    classSuffixes: ['ExtOpenPlatformProperties'],
    yamlMarkerBlocks: [
      { fileRelPath: 'ateng-solid-bootstrap/src/main/resources/application.yml', markerId: 'OPEN_PLATFORM_CFG' },
      { fileRelPath: 'ateng-solid-bootstrap/src/main/resources/application-local.example.yml', markerId: 'OPEN_PLATFORM_CFG' },
      { fileRelPath: 'ateng-solid-cloud/ateng-solid-cloud-system/src/main/resources/application.yml', markerId: 'OPEN_PLATFORM_CFG' },
      { fileRelPath: 'ateng-solid-cloud/ateng-solid-cloud-system/src/main/resources/application-local.example.yml', markerId: 'OPEN_PLATFORM_CFG' },
      { fileRelPath: 'ateng-solid-cloud/ateng-solid-cloud-gateway/src/main/resources/application.yml', markerId: 'OPEN_PLATFORM_CFG' },
      { fileRelPath: 'ateng-solid-cloud/application-cloud-local.example.yml', markerId: 'OPEN_PLATFORM_CFG' },
      { fileRelPath: 'deploy/nacos/ateng-solid-cloud-system.yaml', markerId: 'OPEN_PLATFORM_CFG' },
      { fileRelPath: 'deploy/nacos/ateng-solid-cloud-gateway.yaml', markerId: 'OPEN_PLATFORM_CFG' },
    ],
    gatewayRouteIds: ['solid-ext-open-platform-admin', 'solid-ext-open-platform-ingress'],
    gatewayExcludePaths: ['/open/**'],
    securityExcludePaths: [],
  },
  adminWeb: {
    moduleDirs: ['src/modules/ext-open-platform'],
    extraPaths: ['tests/extensions/extOpenPlatformViews.spec.ts'],
    jsMarkerBlocks: [],
  },
  adminWebVben: {
    moduleDirs: ['apps/web-solid/src/modules/ext-open-platform'],
    extraPaths: [],
    jsMarkerBlocks: [],
    cspellWords: ['whsec', 'HMAC', 'SSRF'],
  },
  e2e: {
    extraPaths: [
      'e2e/src/clients/ext-open-platform-api-client.ts',
      'e2e/src/mocks/webhook-mock-receiver.ts',
      'e2e/tests/e2e/ext-open-platform.spec.ts',
    ],
  },
  compose: {
    markerIds: ['OPEN_PLATFORM_COMPOSE'],
    envVars: [
      'SOLID_EXT_OPEN_PLATFORM_ENABLED',
      'SOLID_EXT_OPEN_PLATFORM_LOG_RETENTION_DAYS',
      'SOLID_EXT_OPEN_PLATFORM_DEFAULT_RL_PER_MIN',
    ],
    envDefaults: {
      SOLID_EXT_OPEN_PLATFORM_LOG_RETENTION_DAYS: '30',
      SOLID_EXT_OPEN_PLATFORM_DEFAULT_RL_PER_MIN: '600',
    },
  },
}
```
> **注**：裁剪阶段须确认 `extensions-manifest.mjs` 的网关清理逻辑能同时从 `anonymous-only-paths` 与 `exclude-paths` 安全移除 `gatewayExcludePaths` 声明的路径（如 `T5` 检查当前 `stripYamlMarkerBlocks` 已整块移除 `# === EXT:OPEN_PLATFORM_CFG:START/END ===` 则零遗漏，两者双保险）。

---

## 5. 双轨前端 `modules/ext-open-platform/` 1:1 对称实现规格

双轨管理端无需修改核心布局或登录壳位，仅在各自模块化目录下新增自发现模块 `ext-open-platform`（`id: 'open-platform'`, `name: '开放平台'`），由后端动态菜单 `55000` 自动挂载视图 `ext/open-platform/index`（自研端视图遵循 `1440px` 列宽与 `'fill'` 满高布局；VBen 端严守 `ADR-0010` 零引入 `@atengk/*`）：

### 5.1 单页四 Tab 信息架构与交互边界

1. **Tab 1 — 开放应用 (`apps`)**：
   - 查询栏单行收口（`应用名称` / `AppKey` / `状态`）+ `新建应用`（`ext:open-platform:create`）；
   - 表格列：`应用名称`、`AppKey`（带一键复制图标）、`授权 Scope`（Tag 计数悬浮/展开）、`每分钟限流`（`默认 (600)` 或自定义配额）、`副密钥宽限`（有效倒计时 Badge + `吊销副密钥` 按钮）、`状态`（启停开关，受 `ext:open-platform:update` 保护）、`最近调用时间`、`操作`（编辑、轮换密钥 `ext:open-platform:rotate-secret`、删除 `ext:open-platform:delete`）；
   - 抽屉/弹窗表单：多选分组 Scope（拉取 `/scopes`）、IP 白名单多行输入框、可选每分钟限流整数、可选过期时间；
   - **一次性密钥弹窗**：创建或轮换（可选 `0/1/6/24/72h` 宽限档位）后弹出不可随意误关的明文展示框，明文展示 `appKey` 与 `appSecret`，提供一键复制、明文安全警告与“我已妥善保存”确认关闭；关闭后页面内存立即清除明文。
2. **Tab 2 — Webhook 订阅 (`webhooks`)**：
   - 查询栏（`订阅名称` / `关联应用` / `状态`）+ `新建订阅`（`ext:open-platform:webhook`）；
   - 表格列：`订阅名称`、`关联应用`（未绑定展示“独立订阅”）、`回调地址`、`订阅事件`（Tag 摘要）、`端点状态`（正常 / 停用 / **`已熔断 (跳过 N 次)`** 醒目红标）、`副密钥宽限`（含 `吊销副密钥`）、`最近投递`、`操作`（编辑、测试推送、轮换密钥、重置熔断 [仅熔断态显示]、启停、删除）；
   - 编辑表单支持下拉关联同租户已有应用（可空）、动态拉取事件目录并展示选中事件 `samplePayload` 预览、自定义非保留 HTTP 头键值表、超时与重试上限配置；创建/轮换同样弹出一次性 `whsec_` 明文弹窗。
3. **Tab 3 — API 调用日志 (`call-logs`)**：
   - 只读表格（`ext:open-platform:log`）：`调用时间`、`AppKey`、`方法 & 路径`、`客户端 IP`、`HTTP 状态`、`业务码`、`耗时 (ms)`、`TraceId`、`操作`（详情抽屉，严禁出现请求体/签名字段）。
4. **Tab 4 — Webhook 投递日志 (`webhook-logs`)**：
   - 表格（`ext:open-platform:log`）：`触发时间`、`事件类型`、`EventId`、`目标地址 (脱敏)`、`类型`（`正式`/`测试`）、`投递状态`（`SUCCESS` / `PENDING_RETRY` / `RETRYING` / `DEAD_LETTER`）、`已重试`（`retryCount / maxRetries`）、`HTTP 状态`、`耗时`、`操作`（详情抽屉查看 `payloadJson` 与 `responseSnippet`、`重放投递` 按钮 [仅正式非成功非重试中状态可用]）。

### 5.2 双轨对称 `data-testid` 契约

| 区域 | 对称 `data-testid` 标识 |
| :--- | :--- |
| **Tab 与主视图** | `open-platform-tabs`、`open-platform-tab-apps`、`open-platform-tab-webhooks`、`open-platform-tab-call-logs`、`open-platform-tab-webhook-logs` |
| **应用管理与一次性密钥** | `open-app-create-btn`、`open-app-table`、`open-app-form-dialog`、`open-app-rotate-btn-<id>`、`open-app-revoke-secondary-btn-<id>`、`open-app-delete-btn-<id>`、`open-secret-once-dialog`、`open-secret-once-plaintext`、`open-secret-once-copy-btn`、`open-secret-once-confirm-btn` |
| **Webhook 与熔断运维** | `open-webhook-create-btn`、`open-webhook-table`、`open-webhook-form-dialog`、`open-webhook-test-btn-<id>`、`open-webhook-reset-circuit-btn-<id>`、`open-webhook-rotate-btn-<id>`、`open-webhook-revoke-secondary-btn-<id>` |
| **双日志与死信重放** | `open-call-log-table`、`open-webhook-log-table`、`open-webhook-log-detail-btn-<id>`、`open-webhook-log-replay-btn-<id>` |

---

## 6. 验证门禁、双端双态 `e2e/` 验收与裁剪回归矩阵

> 执行时机严格遵守 [`AGENTS.md`](../../AGENTS.md) 规范：日常增量开发跑受影响单测，最终推送前执行全量验证门禁。

1. **后端单元、H2 双模迁移与 Cloud/ArchUnit 验收**：
   - `ateng-solid-common` & 守卫测试：`OpenAppContextHolder` 清理、`NoopOpenWebhookEventPublisher` 默认装配、`ArchitectureGuardTest`（含新增 `/open/**` `@OpenPlatformScope` 强制守卫与规则 13 共同全绿）；
   - `ateng-solid-ext-open-platform`：H2 MySQL/PostgreSQL 双模迁移 4 表 + `55000 ~ 55007` 种子、严格加密、`OpenPlatformAuthFilter`（缺头 `401`、未知 AppKey 默认不写库、过期/停用/租户失效 `403`、IP 白名单 `403`、超窗/重放 Nonce `401`、主副密钥宽限期验签与吊销即失效、单应用动态限流 `429`、`>1MB` 请求体拦截 `400`、`finally` 租户上下文无泄漏、`OpenPlatformScopeInterceptor` Fail-Closed）、`ExtOpenPlatformProdFailFastGuard`（4 项全触发）、软删 App 自动解绑 Webhook `app_id`、SSRF 拦截、租约 CAS 重试与宕机租约超时接管、10 连败熔断 + `skipped_count` 静默递增 + 人工重置、不可变重放（新建行 + `replay_from_log_id`）、测试推送 `is_test=1` 隔离、日志清理与 `UserDeletedEvent -> system.user.deleted` 触发；
   - `ateng-solid-bootstrap` & `ateng-solid-cloud-*`：开关关/开集成测试、`anonymous-only-paths` 顺带 `satoken-admin` 访问 `/open/**` 零注入会话身份、`HeaderKeyResolver` 网关限流、`GatewayYamlBaselineTest` & `CloudConfigTemplatesContractTest` 全绿。
2. **双轨前端 Vitest 测试**：
   - 自研端 `tests/extensions/extOpenPlatformViews.spec.ts` 与 VBen 端 `__tests__/ext-open-platform.spec.ts`：覆盖 `55000` 动态组件映射、四 Tab 渲染、一次性密钥弹窗关闭清内存、熔断标签与重放按钮权限及可见态判定、核心无静态导入守卫。
3. **全栈双端双态 `e2e/` 与 `customize.sh --mode full` 裁剪回归**：
   - 在根仓 `e2e/` 新增本地可控轻量 HTTP/Mock Receiver（`e2e/src/mocks/webhook-mock-receiver.ts`，支持按路径切换 `200` / `500` / `302` 重定向模拟 SSRF 探测并记录签名头供断言）与 `e2e/tests/e2e/ext-open-platform.spec.ts`；
   - **`ext=off`**：`2000` 下无 `55000 开放平台`、调用 `GET /open/v1/ping` 与 `/admin/ext/open-platform/**` 均拒止/未挂载；
   - **`ext=on`（单体 + Cloud 三壳双态，自研 + VBen 双端）**：① 创建应用获取一次明文 `ak_`/`sk_` 并调通 `GET /open/v1/ping`；② 顺带管理员 `satoken-admin` Token 与伪造 `X-Tenant-Id` 访问 `/open/v1/ping` 验证租户上下文严格锁定应用权威租户且不透传操作员身份；③ 轮换密钥验证 `v0`/`v1` 或旧密钥宽限期可通、点击立即吊销副密钥后旧密钥即刻 `401`；④ 配低阈值限流验证触发 `429`；⑤ 配置 Webhook 拦截私网/元数据 IP，然后切至本地受控 Mock Receiver 验证测试推送（`is_test=1` 且不计入连续失败）➔ 删除一个测试用户验证 `system.user.deleted` 实时到达并含正确 `X-Webhook-Signature`（`t=...,v1=...`）➔ 模拟对端连续失败入 `PENDING_RETRY` ➔ 重放 `DEAD_LETTER` 验证生成 `replay_from_log_id` 新日志 ➔ 10 连败进 `CIRCUIT_OPEN` 后再发事件仅增 `skipped_count` 不增日志 ➔ 测试恢复并手动重置熔断恢复 `ACTIVE`；
   - **`customize.sh --mode full`**：验证物理剔除 `open-platform` 时模块、双路由、`anonymous-only-paths`、`OPEN_PLATFORM_*` 围栏、双前端目录与 E2E 文件零残留净除，且 `guards.mjs` 零误报、双端构建与全套 ArchUnit 全绿。

---

## 7. 有序实施工单拆解（Tickets `T0 ~ T6`）

| 顺位 | 工单标题与归属仓 | 前置依赖 | 核心交付物与完成后准入线 |
| :---: | :--- | :---: | :--- |
| **`T0`** | **上游底座 `B52`/`B53`/`B55`/`B56`/`B61` 与 `C14`/`C15` 本地联调就绪**（外部底座） | 无 | ✅ **本地联调已就绪**：`ateng-boot` `1.2.2-SNAPSHOT` 与 `ateng-cloud` `1.1.2-SNAPSHOT` 已安装至本地 Maven 仓库（合入 `main` 前仍须待两底座正式发版并锁回正式版本号） |
| **`T1`** | **共享内核 SPI、脱敏参数与 ArchUnit 守卫强化**（`ateng-solid-server`） | `T0` | `common` 新增 `io.github.atengk.solid.common.spi.open.*`（`@OpenPlatformScope`、`OpenAppContextHolder`、`OpenPlatformScopeDescriptor`、`OpenWebhookEventDescriptor`、`OpenWebhookEventPublisher` + `Noop`）；`bootstrap`/`cloud-system`/`deploy/nacos` 追加 4 个密钥脱敏参数；`ArchitectureGuardTest` 增补 `/open/**` 必含 `@OpenPlatformScope` 守卫 |
| **`T2`** | **`ateng-solid-ext-open-platform` 后端全栈与网关/Nacos/契约测试**（`ateng-solid-server`） | `T1` | 新建 `ateng-solid-ext-open-platform`（双库 MySQL/PG DDL + `55000~55007` 种子、`StrictEncryptTypeHandler`、路径级 `OpenPlatformAuthFilter` + `OpenPlatformScopeInterceptor` + `RateLimiterStore`、双密钥轮换与 Redis Pub/Sub 驱逐、Webhook 投递/租约 CAS 重试/熔断计数/不可变重放/低峰清理、`UserDeletedEvent` 监听、`ExtOpenPlatformEnvironmentPostProcessor` & `ProdFailFastGuard`）；挂载 `bootstrap` & `cloud-system`；配置网关双路由、`C14` `anonymous-only-paths`、`C15` `HeaderKeyResolver`、Nacos 模板、更新契约测试与模块 `CONTEXT.md` |
| **`T3`** | **自研管理端 `modules/ext-open-platform/` 控制台**（`ateng-solid-admin-web`） | `T2` | 新增 `src/modules/ext-open-platform/`（四 Tab 控制台、一次性明文弹窗、Scope/事件目录勾选、测试推送、熔断复位与重放交互、`data-testid` 对齐）与 Vitest 单元测试 |
| **`T4`** | **VBen 生态端 `modules/ext-open-platform/` 1:1 对称控制台**（`ateng-solid-admin-web-vben`） | `T2` | 在 `apps/web-solid/src/modules/ext-open-platform/` 1:1 对称实现（严守 `ADR-0010` 零 `@atengk/*`）与 Vitest 单元测试 |
| **`T5`** | **Compose 围栏与 `customize.sh` Manifest 集成及裁剪回归**（根仓 + 分发各子仓） | `T2`–`T4` | `deploy/compose/.env.example` 增加 `EXT:OPEN_PLATFORM_COMPOSE`；`extensions-manifest.mjs` 新增 `id: 'open-platform'` 并运行 `workspace.sh sync-tools` 分发；跑通 `--mode full` 物理裁剪回归 |
| **`T6`** | **全栈 E2E 验收套件与文档 1:1 逆向沉淀**（全仓） | `T5` | 落地 `webhook-mock-receiver.ts` 与 `ext-open-platform.spec.ts`（`ext=off`/`ext=on` 单体+Cloud 双端全闭环）；全量验证全绿后按 [`documentation-specification.md`](../agents/documentation-specification.md) 补齐 `ateng-solid-ext-open-platform/README.md` 并刷新子仓/根仓 `llms.txt` |

---

## 8. 领域词汇表定稿锚点（供 `T2` 建模块时落盘 `CONTEXT.md`）

> 以下术语经 `/grill-with-docs` 三轮访谈定稿；其中 `ext-openapi` 术语隔离边界已同步写入 [`ateng-solid-ext-openapi/CONTEXT.md`](../../ateng-solid-server/ateng-solid-ext-openapi/CONTEXT.md)，其余术语随 `T2` 创建 `ateng-solid-ext-open-platform/CONTEXT.md` 时原样落盘，严禁漂移至 `_Avoid_` 反模式词：

**开放平台 (Open Platform / `ext-open-platform`)**:
承载企业外部系统通过 `/open/**` 调用入站开放 API 与接收出站 Webhook 事件回调的双向集成扩展上下文，在术语、模块、配置与路由上与开发期接口文档开关 `ext-openapi` 彻底隔离。
_Avoid_: 在扩展 ID、代码类名、SPI 或路由命名中使用 `ext-open` 或 `OpenApi*` 导致与开发期接口文档开关混称

**路径级 Fail-Closed 守卫 (Path-Level Fail-Closed Guard)**:
覆盖全部 `/open/**` 请求的路径级强制过滤器与拦截器组合，要求接入方验签、租户可用性、IP 白名单、防重放 Nonce 与目标方法 `@OpenPlatformScope` 全部显式满足方能放行；任何漏标 Scope 注解、缺头或组件缺失均默认拒止。
_Avoid_: 仅依赖方法级 AOP 注解并在漏标注解时默认放行、或信任外部传入的 `X-Tenant-Id` 与顺带管理端会话身份

**双密钥平滑轮换 (Dual-Key Graceful Rotation)**:
主密钥（`sk_` / `whsec_`）轮换时将旧主密钥平滑下沉为带宽限失效时间（默认 `24h`，可设 `0` 或随时人工吊销）的副密钥、并经 Redis Pub/Sub 集群即时驱逐缓存的零停机密钥更新机制；明文仅在生成瞬间展示一次且绝不提供二次解密查询接口。
_Avoid_: 允许在详情页二次解密回显密钥明文，或轮换瞬间强硬作废旧密钥导致合作方在线中断

**Webhook 弱关联 (Weak App-Webhook Association)**:
`ext_open_webhook.app_id` 允许为空的可选归属关系，既支持将回调端点按应用归组筛选，也允许创建不依赖入站 `AppKey` 的纯出站订阅；禁用 App 不中断回调，软删 App 时自动将关联端点的 `app_id` 置空解绑。
_Avoid_: 强绑定 `app_id NOT NULL` 并在禁用或删除应用时级联误杀正在运行的事件订阅

**租约式 CAS 重试回收 (Leased CAS Retry Recovery)**:
针对 `PENDING_RETRY` 与宕机滞留 `RETRYING` 状态日志的数据库原子抢占补偿机制，抢占同时写入有界租约截止时间 `lock_until`，确保集群多副本下不重投且单节点意外宕机后到期可被其他节点自动接管。
_Avoid_: 无租约直接置 `RETRYING` 导致节点重启后任务永久卡死

**熔断静默计数与人工恢复 (Circuit-Open Silent Counting & Manual Reset)**:
当正式投递连续失败达到阈值置为 `CIRCUIT_OPEN` 后，后续匹配事件不再落满投递日志表，改为原子递增端点的 `skipped_count` 供运维感知影响量，待管理台测试推送确认恢复后由管理员显式重置熔断重启。
_Avoid_: 熔断期间全量写入跳过日志打爆数据库，或在未确认对端恢复前自动半开探活造成反复抖动

**不可变死信重放 (Immutable Dead-Letter Replay)**:
管理员对失败或死信 Webhook 日志执行手工重放时，严格沿用原 `event_id` 与原始序列化载荷 `payload_json` 并按当前最新有效双密钥投递，同时追加生成一条关联 `replay_from_log_id` 的新台账记录而非覆盖原历史记录。
_Avoid_: 重放时覆写原始失败日志行破坏审计溯源，或用新结构重新序列化改变历史事件内容
