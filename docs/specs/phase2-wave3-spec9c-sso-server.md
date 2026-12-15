# 第二阶段 Wave 3 详细实施规格 — Spec 9C：企业统一身份源 OAuth 2.0 / OIDC 1.0 Core IdP (`ext-sso-server`)

> **文档状态**：`已定稿 · B64/B68/B70/B71 (ateng-boot 1.2.2-SNAPSHOT，含 #1254 / 1ab2f20b)、C21 (ateng-cloud 1.1.2-SNAPSHOT) 与 U32/U33 (ateng-ui 本地 Yalc) 均已在底座 dev 闭环并刷新本地联调环境，T0 已满足准入，可按 T1 ~ T6 依次推进实现（合入 main 前仍须锁回三底座正式版）`（依据 [`AGENTS.md`](../../AGENTS.md) 重型任务门禁）。
>
> **上游蓝图与决策真源**：[Wave 3 (P1) 总蓝图](./phase2-wave3-p1-extensions-blueprint.md) · [P1-4 企业统一身份源三底座调研](./_research/phase2-wave3-p1-sso-server-foundations.md) · [`ADR-0005`（可插拔扩展模型）](../adr/0005-kernel-plus-pluggable-extensions.md) · [`ADR-0008`（脚手架脱壳与引用计数裁剪）](../adr/0008-scaffold-customization-and-agent-handoff.md) · [`ADR-0010`（双轨管理端架构）](../adr/0010-dual-admin-web-vben-architecture.md) · [`ADR-0022`（企业统一身份源三切片与 OIDC IdP 架构决策）](../../ateng-solid-server/docs/adr/0022-ext-sso-server-three-slice-and-oidc-idp-architecture.md) · [`contracts.md`](../agents/contracts.md) · [`foundation-enhancements-checklist.md`](./foundation-enhancements-checklist.md)
>
> **关联路线图与上游底座单**：Spec 主工单 [`atengk/ateng-solid#254`](https://github.com/atengk/ateng-solid/issues/254) · 总路线图 [`atengk/ateng-solid#190`](https://github.com/atengk/ateng-solid/issues/190) · 调研单 [`#232`](https://github.com/atengk/ateng-solid/issues/232) · 确立单 [`#236`](https://github.com/atengk/ateng-solid/issues/236) · P1 收口单 [`#237`](https://github.com/atengk/ateng-solid/issues/237) · 后端底座 [`B64` (`atengk/ateng-boot#1235`)](https://github.com/atengk/ateng-boot/issues/1235)、[`B68` (`#1239`)](https://github.com/atengk/ateng-boot/issues/1239)、[`B70` (`#1241`)](https://github.com/atengk/ateng-boot/issues/1241)、[`B71` (`#1254`)](https://github.com/atengk/ateng-boot/issues/1254) · 网关底座 [`C21` (`atengk/ateng-cloud#222`)](https://github.com/atengk/ateng-cloud/issues/222) · 前端底座 [`U32` (`atengk/ateng-ui#403`)](https://github.com/atengk/ateng-ui/issues/403)、[`U33` (`#404`)](https://github.com/atengk/ateng-ui/issues/404)

---

## 1. 范围收敛、模块边界与明确非目标

### 1.1 本期交付范围（Spec 9C）

1. **共享内核最小增量深接缝（`common` / `system-api` / `auth` / `system`）**：
   - **`ateng-solid-common/spi/auth`**：新增纯 Java **`AuthPostLogoutHook`** 与 **`AuthLogoutReasons`** 常量集，解耦主会话注销/强退与 SSO 令牌家族级联吊销，避免核心域反向依赖扩展模块；
   - **`ateng-solid-auth` & `ateng-solid-system`**：在 4 处注销/强退入口（`AuthService#logout`、`OnlineSessionService#kickout`、`UserRelationSupport#evictAndLogoutAfterCommit`、`SysTenantService#kickoutSingleTenantSessions`）触发 `AuthPostLogoutHook`（非阻断异常隔离）；
   - **`ateng-solid-system-api` & `ateng-solid-system`**：新增轻量 **`RemoteUserService#getOidcUserClaims(Long ownerTenantId, Long userId, boolean includeEmail, boolean includePhone)`** 与 **`OidcUserClaimsDTO`**（零部门/岗位冗余 JOIN、按需解密 `email`/`phone`），同步在 `cloud-system` `RemoteUserDubboFacade` 做 `1:1` `@DubboService` 委托；
   - **`@OperateLog` 脱敏清单扩充**：在 `bootstrap`、`cloud-auth`、`cloud-system` 及 `deploy/nacos/` 模板 `default-exclude-params` 追加 9 项 SSO 敏感字段。
2. **官方可插拔扩展 `ext-sso-server`（后端三切片 + 3 个可整文件裁剪 Cloud 桥接）**：
   - 新建 **`ateng-solid-ext-sso-server-api`**、**`ateng-solid-ext-sso-server-auth`**、**`ateng-solid-ext-sso-server-storage`**，统一根包 **`io.github.atengk.solid.ext.sso.server.{api,auth,storage}`**，坚守 `requiresExtensions: []`，独占业务错误码段 **`122000 ~ 122999`**（首期收敛 `122001 ~ 122020`）；
   - `ExtSsoServerEnvironmentPostProcessor` 单开关（`ateng.solid.ext.sso-server.enabled`，默认 `false`）联动推导 `ateng.boot.oauth2.server.*`；`SolidExtensionDescriptor` 声明 `id = "sso-server"`、`isTenantPackageGated() = false`；
   - `storage` 持独立双库 Flyway（`ext_sso_server`，顺位 **`210`**，历史表 `flyway_schema_history_ext_sso_server`）独占 3 表：**`ext_sso_client`**、**`ext_sso_jwk_key`**、**`ext_sso_user_consent`**，在 `1000 组织权限` 下幂等写入确定性菜单与三段式权限种子 **`61000 ~ 61007`**（`61007 rotate-key` `platform_only = 1`）；
   - `auth` 绝对零 DB、零私钥、零密钥哈希副本，承载全部 7 个标准 RFC/OIDC 协议端点、Redis 协议存储、两阶段 SPA `/sso/consent` 桥接接口 `/admin/ext/sso-server/authorize/{inspect,confirm}`、`AuthPostLogoutHook` 联动、`OAuth2LogoutEvent` 主会话注销联动、运行期 Fail-Closed 实时状态复核与 Redis Pub/Sub 热同步监听；
   - `auth` + `storage` 双切片 `prod` 启动期 6 项 Fail-Fast 守卫。
3. **双态路径级动态 CORS、Cloud 网关路由与 `customize.sh` 裁剪闭环**：
   - Redis Set（`solid:ext:sso-server:cors:origins`）投影启用客户端 `allowed_origins` 并集（缺失懒重建）；Cloud 态经 `[C21]` `SsoServerGatewayCorsOriginProvider` 边缘放行，单体态经 `ext-sso-server-auth` 注册高优先级路径级 `CorsFilter` 隔离放行，严禁污染 `/admin/**`；
   - Cloud 网关声明 4 条精确 `RouteDefinition`（覆盖 5 类协议与管理通道：`/.well-known/openid-configuration`、`/.well-known/jwks.json`、`/oauth2/**`、`/admin/ext/sso-server/authorize/**`、`/admin/ext/sso-server/**`），公开协议端点全部进 `anonymous-only-paths` 并排除加解密/验签；
   - `deploy/compose/` 围栏 `EXT:SSO_SERVER_COMPOSE` 与 `scripts/customize/extensions-manifest.mjs` 完整纳管三切片及 3 个可整文件裁剪 Cloud 桥接（无新增 `SHARED_FOUNDATION_ASSETS`）。
4. **分层/对称双轨前端与零菜单纯 SSO 员工闭环**：
   - 双轨管理端同步引入 `meta.allowZeroMenuAuth: true` 解封三处门禁（受保护路由注册、路由守卫、插槽挂载），精确放行 `/sso/consent` 与 `/profile`（其余路径维持 `/403`）；
   - 双轨 `/403` 页零菜单态补充「个人中心」与「退出登录」双安全出口；自研端 `guards.ts` 收口改用 `[U32]` `@atengk/core` `sanitizeRedirectTarget` 并修复 `resolveAuthenticatedRedirectTarget`；
   - 双轨 Vite/Nginx 代理转发 `/.well-known/` 与 `/oauth2/` 避开 `/sso/consent` 撞车；各自对称落地 `modules/ext-sso-server/`（全屏 `/sso/consent`、`61000` 三 Tab 管理台、个人中心 `profile-tab`「已授权应用」）。自研端复用 `[U33]` `<AtengSecretOnceDialog>` 与 `<AtengCodeView>`；VBen 端严守 `ADR-0010` 零 `@atengk/*` 以 `antdv-next` 1:1 对称实现。

### 1.2 明确非目标（Out of Scope）

1. **严禁引入或魔改 `sa-token-oauth2`**：统一基于纯 JDK 21 + Redis Lua 的 `ateng-boot-oauth2-server`（`[B64]`）构建；
2. **严禁新增后端 `HttpOnly` IdP SSO Cookie 会话**：坚持无 Cookie 的 `localStorage` `satoken-admin` + SPA `/sso/consent` 桥接方案；
3. **严禁支持已废弃流与非首期协议**：明确裁出 OAuth 2.0 Implicit、`password`（ROPC）、SAML 2.0、CAS 以及异步带重试队列的 OIDC Back-Channel Logout；
4. **不支持 `prompt=none` 隐藏 iframe 静默认证**：无 Cookie 架构下 `prompt=none` 一律按 OIDC 规范回跳 `error=login_required`，维持 `X-Frame-Options: SAMEORIGIN`；
5. **不引入 `address` 与业务 `roles` Scope**：首期锁定标准 4 Scope（`openid`、`profile`、`email`、`phone`），且 `email_verified`/`phone_number_verified` 不虚标为 `true`；
6. **不在管理台 Tab 1 内嵌交互式 OIDC / PKCE 在线调试器**：Tab 3 仅提供 Discovery 端点与参数只读展示和一键复制（`[U32]` WebCrypto PKCE 工具留作 E2E 或外部 RP 使用）；
7. **首期不强绑 `AuditDiffService`（`ext-audit-diff`）**：`ext-sso-server-storage` 管理台写操作全部标 `@OperateLog`，维持 `Spec 9B`「首期仅默认纳管 `system` 8 大治理域」边界；
8. **严禁修改外部三大底座（`ateng-boot`、`ateng-cloud`、`ateng-ui`）源码，VBen 端严禁引入任何 `@atengk/*` 包**。

---

## 2. 共享内核最小增量深接缝（`common` / `system-api` / `auth` / `system`）

### 2.1 `ateng-solid-common/spi/auth` 登出后置钩子 SPI

在 `io.github.atengk.solid.common.spi.auth` 新增以下两个纯 Java 类型（零业务依赖、零底座新增耦合）：

```java
package io.github.atengk.solid.common.spi.auth;

/**
 * 登出与强制踢出后置协作钩子（SPI）：在主会话主动注销、在线强退或用户/租户状态变更强退时按序执行。
 * 任一钩子抛出的异常均由调用方捕获并记录 WARN 日志，严禁阻断主会话注销流程。
 *
 * @author Ateng
 * @since 2026-12-15
 */
@FunctionalInterface
public interface AuthPostLogoutHook {

    /**
     * 执行主会话注销或强退后的扩展级联清理动作（例如吊销关联 OAuth2/OIDC 令牌家族）。
     *
     * @param ownerTenantId 目标用户归属租户主键（不可为 null；无法解析时调用方跳过）
     * @param userId        目标用户主键（为 null 时表示整租户级强退，由实现方按需处理或忽略）
     * @param reason        触发原因编码，取值对齐 {@link AuthLogoutReasons}
     */
    void afterLogout(Long ownerTenantId, Long userId, String reason);
}
```

```java
package io.github.atengk.solid.common.spi.auth;

/**
 * {@link AuthPostLogoutHook} 标准触发原因常量（非 IBaseEnum，避免污染内核静态枚举接口）。
 *
 * @author Ateng
 * @since 2026-12-15
 */
public final class AuthLogoutReasons {

    public static final String USER_LOGOUT = "USER_LOGOUT";
    public static final String ADMIN_KICKOUT = "ADMIN_KICKOUT";
    public static final String USER_DISABLED = "USER_DISABLED";
    public static final String USER_DELETED = "USER_DELETED";
    public static final String PASSWORD_RESET = "PASSWORD_RESET";
    public static final String TENANT_UNAVAILABLE = "TENANT_UNAVAILABLE";

    private AuthLogoutReasons() {
    }
}
```

- **非阻断遍历规则**：`auth` 与 `system` 均通过 `ObjectProvider<AuthPostLogoutHook>` 按 `AnnotationAwareOrderComparator` 排序收集 `0..N` 个实现（保留旧构造器重载兼容既有单测），逐个 `try/catch (Exception ex)` 记录 `log.warn(...)`，确保扩展异常或停用时主会话注销 100% 成功。

### 2.2 双域 4 处触发点精确锚定

| 触发位置 | 所属模块 / Cloud 壳 | 调用时机与 `reason` | 关键防坑要求 |
| :--- | :--- | :--- | :--- |
| **`AuthService#logout`** | `ateng-solid-auth`（`bootstrap` / `cloud-auth`） | `LoginHelper.logout(...)` 之后，`USER_LOGOUT` | `ownerTenantId` 与 `userId` 在注销前先提取并判非空 |
| **`OnlineSessionService#kickout`** | `ateng-solid-auth`（`bootstrap` / `cloud-auth`） | `LoginHelper.kickoutByTokenForTenant(...)` 之前先提取目标身份、执行后触发，`ADMIN_KICKOUT` | **强退前必须先通过 `realToken` 反查目标登录态的 `ownerTenantId` 与 `userId`**（`OnlineSessionService` 入参仅含 `sessionId` 句柄，严禁误传当前管理员自己的 `userId`！） |
| **`UserRelationSupport#evictAndLogoutAfterCommit`** | `ateng-solid-system`（`bootstrap` / `cloud-system`） | 事务提交后 `forceLogout == true` 分支对每个被强退 `userId` 触发 | 需重载接收显式 `reason`（由 `SysUserService` 按调用点传入 `USER_DISABLED` / `USER_DELETED` / `PASSWORD_RESET`；旧签名保留委托默认 `USER_DISABLED`） |
| **`SysTenantService#kickoutSingleTenantSessions`** | `ateng-solid-system`（`bootstrap` / `cloud-system`） | 批次强退租户用户会话时逐 `userId` 触发，`TENANT_UNAVAILABLE` | 批量查出活跃用户 ID 列表后按用户触发；仅当存在 `AuthPostLogoutHook` Bean 时执行，避免空遍历开销 |

### 2.3 `ateng-solid-system-api` 轻量 OIDC 取数契约

在 `io.github.atengk.solid.system.api.dto` 新增 `OidcUserClaimsDTO`（实现 `Serializable`，严禁包含口令哈希/密文），并在 `RemoteUserService` 末尾追加 1 个契约方法（同步在 `ateng-solid-cloud-system` `RemoteUserDubboFacade` 补齐 `1:1` `@DubboService` 薄委托）：

```java
package io.github.atengk.solid.system.api.dto;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;
import lombok.ToString;

import java.io.Serial;
import java.io.Serializable;
import java.time.LocalDateTime;

/**
 * OIDC 身份源专用轻量用户声明传输对象（零部门/岗位冗余联表，联系字段按授权 Scope 按需解密）。
 *
 * @author Ateng
 * @since 2026-12-15
 */
@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
@ToString(exclude = {"email", "phone"})
public class OidcUserClaimsDTO implements Serializable {

    @Serial
    private static final long serialVersionUID = 1L;

    private Long userId;
    private Long tenantId;
    private String tenantCode;
    private boolean tenantAvailable;
    private boolean userEnabled;
    private String username;
    private String nickname;
    private String avatarUrl;
    private String gender;
    private String email;
    private String phone;
    private LocalDateTime updateTime;
}
```

```java
/**
 * 按归属租户与用户主键加载 OIDC 轻量声明及实时可用态（零部门/岗位冗余 JOIN）。
 * 仅当 {@code includeEmail}/{@code includePhone} 为 {@code true} 时才对对应联系字段执行解密返回。
 *
 * @param ownerTenantId 用户真实归属租户主键，不可为 {@code null}
 * @param userId        用户主键，不可为 {@code null}
 * @param includeEmail  是否按已授权 email Scope 解密并返回电子邮箱
 * @param includePhone  是否按已授权 phone Scope 解密并返回手机号码
 * @return 用户声明与实时可用态；用户或租户不存在/已删除时返回 {@code null}
 */
OidcUserClaimsDTO getOidcUserClaims(Long ownerTenantId, Long userId, boolean includeEmail, boolean includePhone);
```

- **实现约束（`RemoteUserServiceImpl`）**：显式使用 `TenantContextHolder.runWithTenant(ownerTenantId, ...)` 查 `sys_user` 主表与 `remoteTenantService.getTenantInfo`（或 `sys_tenant` 校验未删、启用且未过期）组装 `tenantCode` 与 `tenantAvailable`/`userEnabled`；当 `includeEmail == false` 时显式将 `email` 置 `null`，`includePhone == false` 时显式将 `phone` 置 `null`；若用户启用头像且 `avatarUrl` 为对象键则按需签发预览 URL 或返回空值（若未配存储直接返回 `null` 不抛异常）。

### 2.4 `@OperateLog` 敏感参数脱敏扩展

在 `ateng-solid-bootstrap/src/main/resources/application.yml`、`ateng-solid-cloud/ateng-solid-cloud-auth/src/main/resources/application.yml`、`ateng-solid-cloud/ateng-solid-cloud-system/src/main/resources/application.yml` 及 `deploy/nacos/ateng-solid-cloud-{auth,system}.yaml` 的 `ateng.boot.web.operate-log.default-exclude-params` 中增量追加（已存在项保持幂等不重复）：

- `clientSecret`、`client_secret`、`secondarySecret`、`privateKeyPem`、`codeVerifier`、`code_verifier`、`idToken`、`id_token`、`idTokenHint`、`id_token_hint`、`rawSecret`、`refreshToken`、`refresh_token`、`accessToken`、`access_token`、`code`

---

## 3. `ateng-solid-ext-sso-server` 三切片后端详细设计

### 3.1 模块拓扑、依赖边界、配置属性与单开关联动

1. **三切片模块与依赖矩阵**（严守 `ArchitectureGuardTest` 规则 14/18、`CloudAuthArchitectureGuardTest` 与 `CloudSystemArchitectureGuardTest`）：

| 模块 | 挂载启动壳 | 允许依赖 | 严禁依赖 |
| :--- | :--- | :--- | :--- |
| **`ateng-solid-ext-sso-server-api`** | 被 `-auth`、`-storage`、`cloud-auth`、`cloud-system` 共引 | `common`、`ateng-boot-core`（零 Spring Web/MyBatis/Flyway/Dubbo 注解） | 持久层、Web、`system`、`auth`、`security` |
| **`ateng-solid-ext-sso-server-auth`** | `bootstrap` + `cloud-auth` | `common`、`system-api`、`ext-sso-server-api`、`ateng-boot-oauth2-server`、`ateng-boot-satoken`、`spring-boot-starter-data-redis` | **数据库/JDBC/MyBatis/Flyway、`system`、`auth`、`security`、任何私钥 PEM 或 `client_secret` 哈希** |
| **`ateng-solid-ext-sso-server-storage`** | `bootstrap` + `cloud-system` | `common`、`system-api`、`ext-sso-server-api`、`ateng-boot-core`、`ateng-boot-mybatis-plus`、`ateng-boot-flyway`、`ateng-boot-redis` | `auth`、`security`、`system` 实现（除 `system-api`） |

2. **`SolidExtSsoServerProperties`（`ateng.solid.ext.sso-server.*`）**：

| 配置键 | 类型 | 默认值 | 说明 |
| :--- | :--- | :--- | :--- |
| `enabled` | `boolean` | `false` | 双层可选运行总开关（关闭时不挂载端点、迁移、监听器与白名单） |
| `issuer` | `String` | `null` | 静态权威发行方（`prod` 必填且强制 `https://`；`dev` 未填可回落请求源） |
| `admin-frontend-origin` | `String` | `http://localhost:28000` | 管理端 SPA 基址（`prod` 必填且强制 `https://`），拼接 `/sso/consent` |
| `allow-insecure-http-redirect` | `boolean` | `false` | 是否允许本地回环 HTTP 回调（`prod` 启用直接启动 Fail-Fast 阻断） |
| `jwk-retire-grace-duration` | `Duration` | `7d` | RSA 签名密钥轮换后旧公钥留在 JWKS 宽限验签时长 |
| `default-secret-grace-hours` | `int` | `24` | 客户端密钥轮换默认副密钥宽限小时数（允许 `0/1/6/24/72`） |
| `runtime-cache-ttl` | `Duration` | `30s` | `auth` 切片本地客户端公开元数据与 JWKS 公钥短缓存 TTL |
| `cors-origins-redis-key` | `String` | `solid:ext:sso-server:cors:origins` | 启用客户端 `allowed_origins` 并集 Redis Set 投影键 |
| `runtime-sync-channel` | `String` | `solid:ext:sso-server:runtime-sync` | 跨节点 `storage ➔ auth` 缓存驱逐与令牌吊销 Pub/Sub 频道 |
| `jwk-init-lock-key` | `String` | `solid:ext:sso-server:jwk:init-lock` | 首次启动自动生成 RSA-2048 主密钥 Redisson 分布式锁键 |

3. **`ExtSsoServerEnvironmentPostProcessor`（注册于 `-api` 的 `META-INF/spring.factories`）**：
   - 采用最低优先级 `addLast` 注入（`DEFAULTS_PROPERTY_SOURCE_NAME = "atengSolidExtSsoServerDefaults"`，参考 `ExtAuditDiffEnvironmentPostProcessor` 范式，高优先级 YAML/环境变量显式覆写自动胜出）；
   - **`enabled = false`**：强制默认注入 `ateng.boot.oauth2.server.enabled = false`（确保 `B64` 默认 `matchIfMissing=true` 行为不会在关闭态误挂载 `/oauth2/**` 与白名单）；
   - **`enabled = true`**：默认注入以下校准参数：
     - `ateng.boot.oauth2.server.enabled = true`
     - `ateng.boot.oauth2.server.issuer = <ext.issuer>`（仅非空时写入）
     - `ateng.boot.oauth2.server.allow-insecure-http-redirect = <ext.allow-insecure-http-redirect>`
     - `ateng.boot.oauth2.server.include-user-claims-in-id-token = true`
     - `ateng.boot.oauth2.server.custom-scope-claims.openid[0] = tenant_id`
     - `ateng.boot.oauth2.server.custom-scope-claims.openid[1] = tenant_code`
     - `ateng.boot.oauth2.server.login-page-url = <trimmed adminFrontendOrigin>/sso/consent`
     - `ateng.boot.oauth2.server.consent-page-url = <trimmed adminFrontendOrigin>/sso/consent`
     - `ateng.boot.oauth2.server.token.authorization-request-ttl = 5m`
     - `ateng.boot.oauth2.server.token.authorization-code-ttl = 60s`
     - `ateng.boot.oauth2.server.token.access-token-ttl = 1h`
     - `ateng.boot.oauth2.server.token.id-token-ttl = 1h`
     - `ateng.boot.oauth2.server.token.refresh-token-ttl = 7d`
     - `ateng.boot.oauth2.server.token.refresh-token-max-lifetime = 30d`
     - `ateng.boot.oauth2.server.token.jwks-cache-max-age = 600s`
     - `ateng.boot.oauth2.server.logout.revocation-scope = ALL_CLIENTS`
     - `ateng.boot.oauth2.server.logout.logout-primary-session = false`（由上层 `OAuth2LogoutEvent` 在确认存在合法验签 `id_token_hint` 时精确调用 `LoginHelper.logout(ADMIN_LOGIN_TYPE, compositeLoginId)`，防止无 `id_token_hint` 仅凭请求误踢无关联主会话）
     - `ateng.boot.oauth2.server.satoken.login-type = admin`
     - `ateng.boot.oauth2.server.jwk.auto-generate-dev-key = false`（由 `ext-sso-server-storage` 统一持久化管理 `ext_sso_jwk_key`，严禁 `auth` 内存自生漂移密钥）
     - `ateng.boot.oauth2.server.store.redis-key-prefix = solid:ext:sso-server:`

4. **`SolidExtensionDescriptor`**：
   - `getExtensionId()` 返回 `"sso-server"`；`exposeBeforeLogin()` 返回 `false`；`isMonolithOnlyForFrontend()` 返回 `false`；**`isTenantPackageGated()` 返回 `false`**（确保套餐未勾选 `61000` 的普通租户员工仍可完成 `/sso/consent` 与个人中心撤权）。

### 3.2 错误码（`122001 ~ 122020`）与零私钥跨服契约 `RemoteSsoServerRuntimeService`

1. **`ExtSsoServerResultCode`（`122000 ~ 122999`，对齐 `contracts.md` 与 `ResultCodeSegmentTest`）**：

| 错误码 | 枚举名 | HTTP | 语义说明 |
| :---: | :--- | :---: | :--- |
| `122001` | `CLIENT_NOT_FOUND` | `404` | 客户端应用不存在或已删除 |
| `122002` | `CLIENT_ID_DUPLICATE` | `409` | 客户端 `client_id` 全局已存在 |
| `122003` | `CLIENT_CONFIG_INVALID` | `400` | 客户端参数非法（类型/认证方式/PKCE/Scope/TTL 越界或超配额） |
| `122004` | `CLIENT_REDIRECT_URI_INVALID` | `400` | `redirect_uri` 或 `post_logout_redirect_uri` 非法（含通配/片段/生产 HTTP） |
| `122005` | `CLIENT_ORIGIN_INVALID` | `400` | `allowed_origins` 非合法规范化 Origin（禁通配/路径/查询串） |
| `122006` | `CLIENT_CROSS_TENANT_FORBIDDEN` | `403` | 仅平台默认租户（`0`）客户端允许开启跨租户登录 |
| `122007` | `CLIENT_DISABLED` | `403` | 客户端应用已停用 |
| `122008` | `SECRET_ROTATE_NOT_SUPPORTED` | `400` | 公开客户端（`PUBLIC`）不支持生成或轮换客户端密钥 |
| `122009` | `SECRET_GRACE_HOURS_INVALID` | `400` | 副密钥宽限小时数仅允许 `0`、`1`、`6`、`24`、`72` |
| `122010` | `JWK_KEY_NOT_FOUND` | `404` | 签名密钥记录不存在 |
| `122011` | `JWK_KEY_PLATFORM_ONLY` | `403` | 仅平台默认租户管理员可执行签名密钥轮换或提前退役 |
| `122012` | `JWK_KEY_STATE_INVALID` | `409` | 仅处于宽限验签态（`RETIRED_VERIFY_ONLY`）的密钥允许提前退役 |
| `122013` | `JWK_SIGN_FAILED` | `500` | JWK 签名密钥不可用或 RS256 签名失败 |
| `122014` | `CONSENT_NOT_FOUND` | `404` | 授权同意记录不存在 |
| `122015` | `AUTH_REQUEST_INVALID` | `400` | 授权请求 `auth_req_id` 不存在、已消费或已过期 |
| `122016` | `AUTH_CLIENT_TENANT_DENIED` | `403` | 当前账号归属租户无权登录该客户端应用 |
| `122017` | `AUTH_SUBJECT_MISMATCH` | `403` | 当前登录账号与授权请求绑定主体不一致 |
| `122018` | `AUTH_SCOPE_INVALID` | `400` | 批准的 Scope 非法、超出请求范围或错误剔除 `openid` |
| `122019` | `AUTH_REAUTH_REQUIRED` | `401` | 满足 `prompt=login` 或 `max_age` 要求，需重新认证 |
| `122020` | `PROD_SECURITY_CONFIG_INVALID` | `500` | 生产环境启动安全前置检查未通过 |

2. **`RemoteSsoServerRuntimeService`（纯 `Serializable`，所有 DTO 物理剥离 `privateKeyPem`、`clientSecretHash` 与 `secondarySecretHash`）**：

```java
public interface RemoteSsoServerRuntimeService {

    /** 加载零密钥客户端公开元数据（含 enabled/tenantId/allowCrossTenant/allowedOrigins 等） */
    SsoClientRuntimeDTO getClientByClientId(String clientId);

    /** 在 storage 进程内以 PBKDF2 慢哈希恒定时间核验主/未过期副密钥 */
    boolean verifyClientSecret(String clientId, String rawSecret);

    /** 查询全部启用中客户端的规范化 allowed_origins 并集（供 Redis Set 缺失时懒重建） */
    List<String> listAllEnabledAllowedOrigins();

    /** 查询当前有效 JWKS 公钥列表（仅含 ACTIVE 与未过期 RETIRED_VERIFY_ONLY 公钥参数） */
    List<SsoJwkPublicDTO> listVerificationPublicJwks();

    /** 获取当前 ACTIVE 签名密钥 kid（缺省时由 storage 加分布式锁幂等自生 RSA-2048） */
    String getActiveKeyId();

    /** 在 storage 进程内委托 RSA 私钥签发 Compact JWS（RS256），私钥永不出库/不跨服 */
    String signIdTokenJws(Map<String, Object> header, Map<String, Object> claims);

    /** 查询用户历史授权同意记录（按 ownerTenantId + userId + clientId 精确匹配） */
    SsoConsentRuntimeDTO findConsent(Long ownerTenantId, Long userId, String clientId);

    /** 保存并集合并用户授权同意范围（增量授权绝不覆盖掉既有已同意 Scope） */
    void saveMergedConsent(Long ownerTenantId, Long userId, String clientId, List<String> approvedScopes);

    /** 物理撤销授权同意记录 */
    void revokeConsent(Long ownerTenantId, Long userId, String clientId);
}
```

### 3.3 双库 Flyway（顺位 `210`）、三表字段级契约与 `61000 ~ 61007` 种子

- **迁移注册**：遵循 `ExtensionFlywayConventions`，`module = "ext_sso_server"`，路径 `classpath:db/migration/ext_sso_server/{vendor}/V1.0.0__ext_sso_server_init.sql`（`mysql/` 与 `postgresql/` 完全对称），历史表 `flyway_schema_history_ext_sso_server` 自动纳入多租户 `ignore-tables`，顺位 `order = 210`。

1. **表 1：`ext_sso_client`（`BaseLogicEntity` + `@Version` + `TenantAware<Long>`）**：

| 列名 | MySQL 类型 | PG 类型 | 约束与语义说明 |
| :--- | :--- | :--- | :--- |
| `id` | `BIGINT` | `BIGINT` | 主键（雪花 ID） |
| `tenant_id` | `BIGINT` | `BIGINT` | `NOT NULL DEFAULT 0`；归属租户 ID（`0` 为平台默认租户） |
| `client_id` | `VARCHAR(64)` | `VARCHAR(64)` | `NOT NULL`；创建可填（`^[a-zA-Z0-9][a-zA-Z0-9._-]{2,63}$`）或自动 `ssocli_<24位>`，创建后不可改 |
| `client_name` | `VARCHAR(120)` | `VARCHAR(120)` | `NOT NULL`；客户端展示名称 |
| `client_type` | `VARCHAR(16)` | `VARCHAR(16)` | `NOT NULL`；`CONFIDENTIAL` / `PUBLIC` |
| `client_secret_hash` | `VARCHAR(255)` | `VARCHAR(255)` | `NULL`；仅 `CONFIDENTIAL`，存 `PasswordUtil.encode`（`$pbkdf2-sha256$...`） |
| `secret_mask` | `VARCHAR(64)` | `VARCHAR(64)` | `NULL`；如 `ssosec_ab****xy`，供列表安全展示 |
| `secondary_secret_hash` | `VARCHAR(255)` | `VARCHAR(255)` | `NULL`；宽限期内副密钥慢哈希 |
| `secondary_secret_mask` | `VARCHAR(64)` | `VARCHAR(64)` | `NULL`；副密钥掩码 |
| `secondary_secret_expire_time` | `DATETIME` | `TIMESTAMP` | `NULL`；副密钥宽限过期时刻（空或过期视为无效） |
| `token_endpoint_auth_methods_json` | `VARCHAR(255)` | `VARCHAR(255)` | `NOT NULL`；`PUBLIC` 强锁 `["none"]`；`CONFIDENTIAL` 支持 `client_secret_basic`/`client_secret_post` |
| `authorized_grant_types_json` | `VARCHAR(255)` | `VARCHAR(255)` | `NOT NULL`；允许 `authorization_code`/`refresh_token`/`client_credentials`（`PUBLIC` 禁 `client_credentials`） |
| `redirect_uris_json` | `TEXT` | `TEXT` | `NOT NULL`；精确回调 URI JSON 数组（上限 `20` 条，禁 `*` 与 `#`） |
| `post_logout_redirect_uris_json` | `TEXT` | `TEXT` | `NULL`；精确登出回调 URI JSON 数组（上限 `20` 条） |
| `allowed_origins_json` | `TEXT` | `TEXT` | `NULL`；规范化 Origin JSON 数组（上限 `20` 条，禁通配与路径） |
| `allowed_scopes_json` | `TEXT` | `TEXT` | `NOT NULL`；允许 Scope JSON 数组（上限 `30` 个，单个 `<= 64` 字符） |
| `require_pkce` | `TINYINT` | `SMALLINT` | `NOT NULL DEFAULT 1`；ORM 映射 `Integer`（`PUBLIC` 强锁 `1`） |
| `auto_approve` | `TINYINT` | `SMALLINT` | `NOT NULL DEFAULT 0`；ORM 映射 `Integer`（是否跳过授权确认） |
| `allow_cross_tenant` | `TINYINT` | `SMALLINT` | `NOT NULL DEFAULT 0`；ORM 映射 `Integer`（仅 `tenant_id=0` 允许设为 `1`） |
| `access_token_ttl_seconds` | `INT` | `INTEGER` | `NULL`；覆写区间 `60 ~ 86400`，为空继承全局 `3600s` |
| `id_token_ttl_seconds` | `INT` | `INTEGER` | `NULL`；覆写区间 `60 ~ 86400`，为空继承全局 `3600s` |
| `refresh_token_ttl_seconds` | `INT` | `INTEGER` | `NULL`；覆写区间 `300 ~ 7776000`，为空继承全局 `604800s` |
| `status` | `TINYINT` | `SMALLINT` | `NOT NULL DEFAULT 0`；`0` 正常、`1` 停用（对齐 `CommonStatusEnum`） |
| `logo_url` / `description` | `VARCHAR(512)` | `VARCHAR(512)` | `NULL`；同意页可选图标（仅 `http(s)://` 或 `/` 相对路径）与简介 |
| `version` | `INT` | `INTEGER` | `NOT NULL DEFAULT 0`；乐观锁 |
| `create_by`/`create_time`/`update_by`/`update_time`/`deleted` | 标准审计与软删列 | 标准审计与软删列 | `deleted BIGINT NOT NULL DEFAULT 0` |

- **索引**：`UNIQUE uk_sso_client_client_id_deleted (client_id, deleted)`、`KEY idx_sso_client_tenant_status (tenant_id, status)`。

2. **表 2：`ext_sso_jwk_key`（`BaseEntity`，平台 `tenant_id = 0` 全局托管，无软删保留审计追溯）**：

| 列名 | MySQL 类型 | PG 类型 | 约束与语义说明 |
| :--- | :--- | :--- | :--- |
| `id` | `BIGINT` | `BIGINT` | 主键（雪花 ID） |
| `kid` | `VARCHAR(128)` | `VARCHAR(128)` | `NOT NULL`；RFC 7638 SHA-256 Thumbprint |
| `alg` | `VARCHAR(16)` | `VARCHAR(16)` | `NOT NULL DEFAULT 'RS256'` |
| `key_size` | `INT` | `INTEGER` | `NOT NULL DEFAULT 2048` |
| `public_key_pem` | `TEXT` | `TEXT` | `NOT NULL`；X.509 公钥 PEM |
| `private_key_pem` | `TEXT` | `TEXT` | `NOT NULL`；PKCS#8 私钥 PEM（`@FieldEncrypt(failOnDecryptError = true)` + `StrictEncryptTypeHandler`） |
| `status` | `VARCHAR(32)` | `VARCHAR(32)` | `NOT NULL`；`ACTIVE`（全库至多 1 把）/ `RETIRED_VERIFY_ONLY` / `EXPIRED` |
| `activated_time` | `DATETIME` | `TIMESTAMP` | `NOT NULL`；激活时间 |
| `retired_time` | `DATETIME` | `TIMESTAMP` | `NULL`；转入宽限退役时间 |
| `expire_time` | `DATETIME` | `TIMESTAMP` | `NULL`；宽限到期时间（过期后自动从 JWKS 移出） |
| `create_by`/`create_time`/`update_by`/`update_time` | 标准审计列 | 标准审计列 | 无软删，保留历史轨迹 |

- **索引**：`UNIQUE uk_sso_jwk_kid (kid)`、`KEY idx_sso_jwk_status_expire (status, expire_time)`。
- **多租户忽略表**：`ext_sso_jwk_key` 与 `ext_sso_user_consent` 均显式按自身契约查询（`ext_sso_jwk_key` 为无 `tenant_id` 平台全局表，需加入多租户 `ignore-tables` 防止 SQL 自动拼接 `tenant_id` 列；`ext_sso_user_consent` 携带显式 `tenant_id` 列并受租户隔离保护）。

3. **表 3：`ext_sso_user_consent`（无软删物理表，`BaseIdEntity` + `TenantAware<Long>`）**：

| 列名 | MySQL 类型 | PG 类型 | 约束与语义说明 |
| :--- | :--- | :--- | :--- |
| `id` | `BIGINT` | `BIGINT` | 主键（雪花 ID） |
| `tenant_id` | `BIGINT` | `BIGINT` | `NOT NULL DEFAULT 0`；用户归属租户 ID（强绑定 `ownerTenantId`） |
| `user_id` | `BIGINT` | `BIGINT` | `NOT NULL`；授权用户 ID |
| `client_id` | `VARCHAR(64)` | `VARCHAR(64)` | `NOT NULL`；客户端 `client_id` |
| `granted_scopes_json` | `TEXT` | `TEXT` | `NOT NULL`；已同意 Scope JSON 数组（增量授权并集合并） |
| `granted_time` | `DATETIME` | `TIMESTAMP` | `NOT NULL`；最近确认同意时间 |
| `create_time` / `update_time` | `DATETIME` | `TIMESTAMP` | `NOT NULL`；审计时间 |

- **索引**：`UNIQUE uk_sso_consent_tenant_user_client (tenant_id, user_id, client_id)`、`KEY idx_sso_consent_tenant_client (tenant_id, client_id)`、`KEY idx_sso_consent_user (user_id)`。

4. **确定性菜单与三段式权限种子（`61000 ~ 61007`，挂于 `1000 组织权限`）**：

| ID | 父 ID | 类型 | 名称 | `path` / `component` | `perms` | `platform_only` |
| :---: | :---: | :---: | :--- | :--- | :--- | :---: |
| `61000` | `1000` | `C` | `统一身份源` | `/ext/sso-server` · `ext/sso-server/index` (`keep_alive=0`, `icon='Key'`) | `NULL` | `0` |
| `61001` | `61000` | `F` | `身份源查询` | `NULL` | `ext:sso-server:list` | `0` |
| `61002` | `61000` | `F` | `客户端新增` | `NULL` | `ext:sso-server:create` | `0` |
| `61003` | `61000` | `F` | `客户端编辑` | `NULL` | `ext:sso-server:update` | `0` |
| `61004` | `61000` | `F` | `客户端删除` | `NULL` | `ext:sso-server:delete` | `0` |
| `61005` | `61000` | `F` | `客户端密钥轮换` | `NULL` | `ext:sso-server:rotate-secret` | `0` |
| `61006` | `61000` | `F` | `强制撤销授权` | `NULL` | `ext:sso-server:revoke-grant` | `0` |
| `61007` | `61000` | `F` | `签名密钥轮换` | `NULL` | `ext:sso-server:rotate-key` | **`1`** |

### 3.4 SPA `/sso/consent` 两阶段 `auth_req_id` 状态机

```mermaid
sequenceDiagram
    autonumber
    actor User as 浏览器 / 用户
    participant RP as 第三方 RP / SPA
    participant GW as cloud-gateway
    participant Auth as ext-sso-server-auth
    participant SPA as 管理端 SPA (/sso/consent)
    participant Sys as ext-sso-server-storage

    RP->>User: 跳转 GET /oauth2/authorize?client_id=...&PKCE...
    User->>GW: 匿名顶层请求 (anonymous-only-paths)
    GW->>Auth: 剥离伪造头 + Same-Token
    Auth->>Sys: 加载公开客户端元数据 (30s短缓存)
    Note over Auth: 严校 client_id + 精确 redirect_uri + PKCE<br/>暂存 req1 (subjectId=null, 5m)
    alt prompt=none
        Auth-->>User: 302 redirect_uri?error=login_required&state=...
    else 正常交互流
        Auth-->>User: 302 {adminOrigin}/sso/consent?auth_req_id=req1
        User->>SPA: 若无 satoken-admin → /login?redirect=/sso/consent?auth_req_id=req1
        SPA->>GW: POST /admin/ext/sso-server/authorize/inspect {authReqId: req1}
        GW->>Auth: 校验 satoken-admin (order:-10)
        alt 命中 prompt=login(authTime < req1.createdAt) 或 max_age 超期
            Auth-->>SPA: {status: "REAUTH_REQUIRED"} (不消费 req1)
            SPA-->>User: 清理本地会话 → /login?redirect=/sso/consent?auth_req_id=req1
        else 准入通过 → resumeAuthorization(req1)
            Auth->>Sys: 校验 ownerTenantId 准入与历史同意
            alt 免同意 / 历史同意全覆盖
                Auth-->>SPA: {status: "REDIRECT", redirectTo: "cb?code=...&state=..."}
                SPA-->>User: window.location.assign(redirectTo)
            else 需要人工确认
                Note over Auth: 原子消费 req1，签发绑定 subjectId 的 req2
                Auth-->>SPA: {status: "CONSENT_REQUIRED", authReqId: req2, ...}
                Note over SPA: router.replace 更新 URL 为 auth_req_id=req2 (刷新幂等)
                User->>SPA: 勾选 Scope 并点击同意/拒绝
                SPA->>Auth: POST /admin/ext/sso-server/authorize/confirm {authReqId: req2, approved, approvedScopes}
                Auth->>Sys: 若 approved → saveMergedConsent (并集合并)
                Auth-->>SPA: {status: "REDIRECT", redirectTo: "cb?code=...&state=..."}
                SPA-->>User: window.location.assign(redirectTo)
            end
        end
    end
```

- **核心接口契约（均标注 `@SaCheckLogin`，位于 `ext-sso-server-auth`）**：
  - `POST /admin/ext/sso-server/authorize/inspect`：入参 `{ authReqId: string }`；出参 `{ status: 'REDIRECT' | 'CONSENT_REQUIRED' | 'REAUTH_REQUIRED', authReqId?: string, redirectTo?: string, clientId?: string, clientName?: string, logoUrl?: string, description?: string, requestedScopes?: string[], rememberableScopes?: string[], tenantCode?: string, username?: string }`。
  - `POST /admin/ext/sso-server/authorize/confirm`：入参 `{ authReqId: string, approved: boolean, approvedScopes?: string[] }`；出参 `{ status: 'REDIRECT', redirectTo: string }`。当 `approved = true` 时校验 `approvedScopes` 必为原请求子集且不可剔除 `openid`；当 `approved = false` 时调用 `denyAuthorization` 回跳 `error=access_denied`。
  - **强绑定防线**：上述两接口严禁读取请求头 `X-Tenant-Id` 覆盖身份，一律以 `LoginHelper.getTenantId(ADMIN_LOGIN_TYPE)` 真实 `ownerTenantId` 与 `userId` 为准。

### 3.5 多租户准入矩阵、4 标准 Scope 与运行期 Fail-Closed 复核

1. **租户准入判定**：
   - `client.status != 0` ➔ 拒止 `122007`；
   - `ownerTenantId == client.tenantId` ➔ 允许；
   - `client.tenantId == 0L && client.allowCrossTenant == 1` 且 `remoteTenantService.isTenantAvailable(ownerTenantId)` ➔ 允许（签发该用户真实 `ownerTenantId`/`tenant_code`）；
   - 其他情况 ➔ 拒止 `122016`（`AUTH_CLIENT_TENANT_DENIED`）。
2. **标准 4 Scope 与 Claims 映射（方案 A：`include-user-claims-in-id-token = true`）**：

| Scope | 输出 Claim | 数据来源 |
| :--- | :--- | :--- |
| `openid`（必选，不可在同意页取消勾选） | `sub`（雪花 `userId` 字符串）、`tenant_id`（`ownerTenantId` 字符串）、`tenant_code` | `OAuth2ServerTemplate` + `custom-scope-claims.openid` |
| `profile` | `preferred_username`、`nickname`、`name`（取 `nickname` 兜底 `username`）、`picture`、`gender`、`updated_at`（Epoch 秒） | `RemoteUserService#getOidcUserClaims` |
| `email` | `email`（不虚标 `email_verified`） | `includeEmail = true` 时按需解密 |
| `phone` | `phone_number`（不虚标 `phone_number_verified`） | `includePhone = true` 时按需解密 |

3. **运行期 Fail-Closed 二道防线**：
   - `/oauth2/userinfo` 及 `refresh_token` 重签 `id_token` 调用 `OAuth2UserClaimsProvider` 时，若 `getOidcUserClaims` 返回 `null`、`!tenantAvailable` 或 `!userEnabled`，立即吊销当前令牌家族并抛出 `401 invalid_token` / `invalid_grant`；
   - **纯 OAuth2（不含 `openid` Scope）刷新兜底**：在 `OAuth2TokenEndpoint` 或 `OAuth2ServerTemplate` 前置封装校验（仅针对 `grant_type=refresh_token`），实时校验客户端启用态与对应主体用户/租户可用性，防止已停用员工靠非 `openid` 刷新令牌无限续期。

### 3.6 JWK 与密钥轮换、统一 Pub/Sub 热同步及全链路单点登出

1. **JWK 生命周期**：
   - `storage` 在首次调用 `getActiveKeyId` 或 `signIdTokenJws` 发现无 `ACTIVE` 密钥时，获取 Redisson 分布式锁 `jwk-init-lock-key` 双重检查后调用 `RsaUtil`（`[B68]`）自生 RSA-2048 密钥对并按 RFC 7638 计算 `kid`，私钥以 `@FieldEncrypt(failOnDecryptError = true)` 落库；
   - 平台超管轮换密钥时，事务内将旧 `ACTIVE` 置为 `RETIRED_VERIFY_ONLY`（`expire_time = now + jwkRetireGraceDuration`）并插入新 `ACTIVE`，提交后发布 Pub/Sub 事件驱动各 `auth` 实例立即清 JWKS 缓存；
   - 宽限期满（按 `expire_time > now` 过滤）或人工「提前退役」置 `EXPIRED` 后，立即从 `/.well-known/jwks.json` 移出。
2. **`client_secret` 慢哈希与宽限轮换**：
   - `CONFIDENTIAL` 客户端创建与轮换生成 `ssosec_<32位安全随机>`，以 `PasswordUtil.encode` 存库（与底座 `OAuth2SecretVerifier` 100% 原生兼容），仅在创建/轮换接口返回值一次性下发原文（`plainSecret`）；
   - 轮换时按 `graceHours`（`0` 表示立即作废旧密钥；`1/6/24/72` 将旧哈希移入 `secondary_secret_hash` 并设到期时刻）；`verifyClientSecret` 先常量时间比对主哈希、未匹配且副密钥未过期时再核验副哈希。
3. **统一 Redis Pub/Sub（复用容器 `RedisMessageListenerContainer`，频道 `solid:ext:sso-server:runtime-sync`）**：
   - 事件类型载荷（JSON）：`{ type: 'CLIENT_EVICT' | 'CLIENT_REVOKE' | 'JWK_EVICT' | 'CORS_REFRESH' | 'SUBJECT_REVOKE' | 'CONSENT_REVOKE', clientId?, tenantId?, userId? }`；
   - 触发源：客户端编辑/启停/删除、密钥轮换/退役、管理台/个人中心撤销同意、`UserDeletedEvent`（物理删同意 + 广播 `SUBJECT_REVOKE`）、纯 `cloud-system` 壳触发 `AuthPostLogoutHook`；
   - `ext-sso-server-auth` 订阅后瞬时淘汰对应本地 `30s` 缓存并执行 `tokenStore.revokeTokenFamiliesBySubject(...)`（`CLIENT_REVOKE` 时同时更新客户端停用缓存即时拒签）。
4. **RP-Initiated Logout 联动主会话与 `B71`**：
   - `auth` 监听底座 `OAuth2LogoutEvent`：仅当原请求携带了经 `RS256` 验签通过的 `id_token_hint`（通过请求线程上下文或事件载荷安全核定）时，调用 `LoginHelper.logoutByLoginType(SolidConstants.ADMIN_LOGIN_TYPE, compositeLoginId)` 注销用户主会话；严禁无 `id_token_hint` 时凭裸 `client_id` 踢出主会话；
   - 跨租户客户端匿名登出的租户桶定位依赖 **`[B71]`（[`atengk/ateng-boot#1254`](https://github.com/atengk/ateng-boot/issues/1254)）**。

### 3.7 全量 REST 端点矩阵与双切片 `prod` 6 项 Fail-Fast 守卫

| HTTP 方法与路径 | 归属切片 | 鉴权注解 | `@OperateLog` | 核心职责 |
| :--- | :---: | :--- | :---: | :--- |
| `GET /.well-known/openid-configuration` | `auth`（底座） | `@Anonymous` | 否 | OIDC Discovery 元数据（`Cache-Control: max-age=600`） |
| `GET /.well-known/jwks.json` | `auth`（底座） | `@Anonymous` | 否 | RS256 JWKS 公钥集（`ACTIVE` + 未过期宽限公钥） |
| `GET /oauth2/authorize` | `auth`（底座） | `@Anonymous` | 否 | 参数校验、`req1` 暂存与 `302` 跳转 SPA `/sso/consent` |
| `POST /oauth2/token` | `auth`（底座） | `@Anonymous` | 否 | `authorization_code` / `refresh_token` / `client_credentials` |
| `GET/POST /oauth2/userinfo` | `auth`（底座） | `@Anonymous` | 否 | Bearer 校验 + Scope 裁剪 + 实时可用态复核 |
| `POST /oauth2/revoke` | `auth`（底座） | `@Anonymous` | 否 | RFC 7009 吊销（跨客户端隔离，无效令牌幂等 200） |
| `GET/POST /oauth2/logout` | `auth`（底座） | `@Anonymous` | 否 | RP-Initiated Logout（依赖 `B71` 跨租户定位） |
| `POST /admin/ext/sso-server/authorize/inspect` | `auth` | `@SaCheckLogin` | 否 | 探测/推进 `req1 ➔ req2`、`REAUTH_REQUIRED` 或免同意直跳 |
| `POST /admin/ext/sso-server/authorize/confirm` | `auth` | `@SaCheckLogin` | 否 | 用户同意/拒绝确认、并集合并 `consent` 与回跳 `code` |
| `GET /admin/ext/sso-server/clients/page` | `storage` | `@SaCheckPermission("ext:sso-server:list")` | 否 | 当前租户客户端分页（脱敏掩码，零哈希） |
| `GET /admin/ext/sso-server/clients/{id}` | `storage` | `@SaCheckPermission("ext:sso-server:list")` | 否 | 客户端详情 |
| `POST /admin/ext/sso-server/clients` | `storage` | `@SaCheckPermission("ext:sso-server:create")` | 是 | 新增客户端（机密客户端一次性返回 `plainSecret`） |
| `PUT /admin/ext/sso-server/clients/{id}` | `storage` | `@SaCheckPermission("ext:sso-server:update")` | 是 | 编辑客户端（禁改 `client_id`/`client_type`） |
| `PUT /admin/ext/sso-server/clients/{id}/status` | `storage` | `@SaCheckPermission("ext:sso-server:update")` | 是 | 启停切换 + 停用即广播驱逐与吊销 |
| `DELETE /admin/ext/sso-server/clients/{id}` | `storage` | `@SaCheckPermission("ext:sso-server:delete")` | 是 | 软删客户端 + 清理 CORS 投影与驱逐缓存 |
| `POST /admin/ext/sso-server/clients/{id}/rotate-secret` | `storage` | `@SaCheckPermission("ext:sso-server:rotate-secret")` | 是 | 轮换客户端密钥（宽限期 `0/1/6/24/72`h，一次展示） |
| `POST /admin/ext/sso-server/clients/{id}/revoke-secondary-secret` | `storage` | `@SaCheckPermission("ext:sso-server:rotate-secret")` | 是 | 立即作废副密钥 |
| `GET /admin/ext/sso-server/grants/page` | `storage` | `@SaCheckPermission("ext:sso-server:list")` | 否 | 当前租户授权同意记录分页 |
| `DELETE /admin/ext/sso-server/grants/{id}` | `storage` | `@SaCheckPermission("ext:sso-server:revoke-grant")` | 是 | 强制撤销用户授权同意并级联吊销活跃令牌家族 |
| `GET /admin/ext/sso-server/keys/overview` | `storage` | `@SaCheckPermission("ext:sso-server:list")` | 否 | Discovery 端点摘要 + 公钥清单（含宽限/退役时间，零私钥） |
| `POST /admin/ext/sso-server/keys/rotate` | `storage` | `@SaCheckPermission("ext:sso-server:rotate-key")` + 平台 `tenantId==0` | 是 | 轮换生成新 RSA-2048 主密钥 |
| `POST /admin/ext/sso-server/keys/{id}/expire` | `storage` | `@SaCheckPermission("ext:sso-server:rotate-key")` + 平台 `tenantId==0` | 是 | 提前退役 `RETIRED_VERIFY_ONLY` 密钥 |
| `GET /admin/ext/sso-server/personal/grants` | `storage` | `@SaCheckLogin` | 否 | 本人（`ownerTenantId` + `userId`）已授权应用列表 |
| `DELETE /admin/ext/sso-server/personal/grants/{id}` | `storage` | `@SaCheckLogin` | 是 | 本人自助撤销指定应用授权并级联吊销令牌家族 |

- **`prod` 6 项启动期 Fail-Fast 守卫（`ExtSsoAuthProdFailFastGuard` + `ExtSsoStorageProdFailFastGuard`）**：
  1. 缺少 `StringRedisTemplate` 或 Redisson 客户端 ➔ 阻断（`122020`）；
  2. 缺少合法 `@FieldEncrypt` 加密主密钥（校验 `EncryptProperties` 非空且合法） ➔ 阻断；
  3. 缺少显式静态 `issuer` 或非 `https://` 协议头 ➔ 阻断（防 Host Header 注入）；
  4. 缺少显式 `admin-frontend-origin` 或非 `https://` 协议头 ➔ 阻断；
  5. `allow-insecure-http-redirect == true` ➔ 阻断；
  6. `ateng.boot.oauth2.server.jwk.auto-generate-dev-key == true` ➔ 阻断。

---

## 4. 双态路径级动态 CORS、Cloud 网关路由、Compose 与 `extensions-manifest.mjs` 裁剪规范

### 4.1 双态正交动态 CORS 投影

- **Redis Set 投影（唯一来源）**：`ext-sso-server-storage` 启动与每次客户端增改/启停/软删/收到 `CORS_REFRESH` 后，全量汇总启用中（`deleted=0 AND status=0`）客户端的规范化 `allowed_origins` 并集，原子重建 `solid:ext:sso-server:cors:origins`；当读取方发现该键不存在时触发一次受控懒重建并短时缓存 `30s`。
- **Cloud 态（`ateng-solid-cloud-gateway` `SsoServerGatewayCorsOriginProvider`）**：实现 `[C21]` `ReactiveCorsOriginProvider`，仅接管以下路径，其余路径一律返回 `Mono.empty()` 零干扰 `/admin/**`：
  - `/.well-known/openid-configuration`、`/.well-known/jwks.json` ➔ 返回 `GatewayCorsPolicy.publicReadOnly()`（仅 `GET`/`HEAD`、`*`、禁凭证）；
  - `/oauth2/token`、`/oauth2/userinfo`、`/oauth2/revoke` ➔ 异步读响应式 Redis Set `SMEMBERS`（配合短本地缓存 `10s`），构造 `allowedOrigins` 且 `allowCredentials = false`（未命中即 `403` Fail-Closed 且不退让 `globalcors`）。
- **单体态（`ext-sso-server-auth` `SsoServerMonolithCorsConfiguration`）**：仅在非 Cloud 网关场景（或独立运行 `bootstrap`）注册高优先级 `FilterRegistrationBean<CorsFilter>`，精确绑定 URL Pattern `/.well-known/openid-configuration`、`/.well-known/jwks.json`、`/oauth2/token`、`/oauth2/userinfo`、`/oauth2/revoke`，消费同一启用客户端 `allowed_origins` 白名单、`allowCredentials = false`；**严禁写入 `ateng-boot-web` 全局 `CorsOriginProvider`**，杜绝第三方 SPA Origin 泄漏至 `/admin/**`。

### 4.2 Cloud 网关路由（4 条 `RouteDefinition` 覆盖 5 类通道）与匿名隔离

在 `ateng-solid-cloud-gateway/src/main/resources/application.yml` 与 `deploy/nacos/ateng-solid-cloud-gateway.yaml` 的 `# === EXT:SSO_SERVER_CFG:START/END ===` 围栏内同步配置：

| 路由 ID | `order` | Predicates | 目标 URI | Sa-Token 策略 | 加解密 / 验签排除 |
| :--- | :---: | :--- | :--- | :--- | :--- |
| `solid-ext-sso-server-wellknown` | `0` | `Path=/.well-known/openid-configuration,/.well-known/jwks.json` | `lb://ateng-solid-cloud-auth` | **`anonymous-only-paths`** | `crypto`/`sign` `exclude-paths` |
| `solid-ext-sso-server-protocol` | `0` | `Path=/oauth2/authorize,/oauth2/token,/oauth2/userinfo,/oauth2/revoke,/oauth2/logout` | `lb://ateng-solid-cloud-auth` | **`anonymous-only-paths`** | `crypto`/`sign` `exclude-paths` |
| `solid-ext-sso-server-auth-admin` | **`-10`** | `Path=/admin/ext/sso-server/authorize/**` | `lb://ateng-solid-cloud-auth` | 默认 `/admin/**` 受保护 | 随 `/admin/**` |
| `solid-ext-sso-server-manage` | `0` | `Path=/admin/ext/sso-server/**` | `lb://ateng-solid-cloud-system` | 默认 `/admin/**` 受保护 | 随 `/admin/**` |

> **安全红线**：`/.well-known/*` 与 `/oauth2/*` **严禁误放入 `exclude-paths`**（`exclude-paths` 仍会执行 `populateAuthHeaders` 泄漏同源 `satoken-admin` 头至下游），必须全部登记至 `anonymous-only-paths`。

### 4.3 Cloud 3 个可整文件裁剪桥接与 Manifest/Compose 围栏

1. **Cloud 可整文件裁剪桥接（登记至 `extraPaths`）**：
   - `ateng-solid-cloud-auth/.../config/ExtSsoServerDubboReferenceConfiguration.java`（提供 `RemoteSsoServerRuntimeService` `@DubboReference` Bean）；
   - `ateng-solid-cloud-system/.../facade/RemoteSsoServerRuntimeDubboFacade.java`（`1:1` `@DubboService` 委托门面）；
   - `ateng-solid-cloud-gateway/.../config/SsoServerGatewayCorsOriginProvider.java`（动态路径级 CORS SPI 实现）。
2. **`deploy/compose/` 围栏（`EXT:SSO_SERVER_COMPOSE`）**：
   - 在 `.env.example` 与 `compose*.yaml` 新增 `SOLID_EXT_SSO_SERVER_ENABLED=false`、`SOLID_EXT_SSO_SERVER_ISSUER=`、`SOLID_EXT_SSO_SERVER_ADMIN_ORIGIN=http://localhost:28000`、`SOLID_EXT_SSO_SERVER_ALLOW_INSECURE_HTTP=false`。
3. **`scripts/customize/extensions-manifest.mjs`（`id: 'sso-server'`，无新增 `SHARED_FOUNDATION_ASSETS`）**：
   - `requiresExtensions: []`、`requiresServer: true`、`anchorsExclusionMarkerIds: ['SSO_SERVER_DEP', 'SSO_SERVER_CFG', 'SSO_SERVER_COMPOSE', 'SSO_SERVER_PROXY']`、`anchorsExclusionPatterns: [/ateng\.boot\.oauth2\.server\./g, /ateng-boot-oauth2-server/g]`；
   - `server.mavenModules`: `['ateng-solid-ext-sso-server-api', 'ateng-solid-ext-sso-server-auth', 'ateng-solid-ext-sso-server-storage']`；
   - `server.hostDependencies`: `bootstrap` 引入 `-auth` + `-storage`、`cloud-auth` 引入 `-auth`、`cloud-system` 引入 `-storage`（全部包入 `SSO_SERVER_DEP`）；
   - `server.gatewayRouteIds`: `['solid-ext-sso-server-wellknown', 'solid-ext-sso-server-protocol', 'solid-ext-sso-server-auth-admin', 'solid-ext-sso-server-manage']`；
   - `adminWeb.moduleDirs`: `['src/modules/ext-sso-server']`、`adminWebVben.moduleDirs`: `['apps/web-solid/src/modules/ext-sso-server']`、`adminWebVben.cspellWords`: `['jwks', 'pkce', 'oidc', 'ssosec', 'ssocli', 'authreq']`（按实际拼写检查最小补齐）。

---

## 5. 双轨管理端最小接缝与 `modules/ext-sso-server/` 1:1 对称规格

### 5.1 零菜单纯 SSO 员工三处门禁解封与安全重定向修复

双轨扩展路由元数据新增可选字段 `allowZeroMenuAuth?: boolean`，**严格仅豁免 `/sso/consent`（带 `meta.allowZeroMenuAuth: true`）与 `/profile`（个人中心）**：

| 门禁位置 | 自研端 `ateng-solid-admin-web` 精确锚点 | VBen 端 `ateng-solid-admin-web-vben` 精确锚点 |
| :--- | :--- | :--- |
| **1. 受保护路由挂载** | `src/stores/permission.ts#L177-L199`：当 `!hasAccessibleMenus` 时，仅继续挂载 `route.meta?.allowZeroMenuAuth === true` 的受保护路由（其余仍拦截） | `apps/web-solid/src/router/access.ts#L579-L584`：权限重刷时若当前处于 `meta.allowZeroMenuAuth === true` 或 `/profile` 则不强跳 `/403` |
| **2. 路由守卫与重定向** | `src/router/guards.ts#L47-L115`：删除手写 `sanitizeRedirectTarget` 改用 **`[U32]` `@atengk/core` `sanitizeRedirectTarget`**；`resolveAuthenticatedRedirectTarget` 放行已注册受保护扩展路由（保留 `?auth_req_id=...`）；`#L237-L242` 放行 `to.meta.allowZeroMenuAuth === true \|\| to.path === '/profile'` | `apps/web-solid/src/router/guard.ts#L93-L100,#L118-L128,#L167-L171`：零菜单态仅放行 `to.meta?.allowZeroMenuAuth === true \|\| to.path === '/profile'` 与 `/403`，已登录访问 `/login?redirect=/sso/consent?...` 保留目标回跳 |
| **3. 插槽渲染** | `src/extensions/useExtensionSlots.ts#L50-L69`：在受限零菜单态下仍允许 `profile-tab` 槽位消费 `allowZeroMenuAuth` 标识渲染「已授权应用」 | `apps/web-solid/src/extensions/use-extension-slots.ts#L63-L85`：对称放行 `profile-tab` 的零菜单安全自管理渲染 |
| **4. `/403` 双出口** | `src/views/error/403.vue#L63-L68`：零菜单态将次按钮改为「个人中心」（`router.replace('/profile')`），保留主按钮「退出登录」 | `apps/web-solid/src/views/_core/fallback/forbidden.vue#L71-L79`：零菜单态新增「个人中心」按钮（直达 `/profile`），保留「退出登录」 |

### 5.2 Vite 开发代理与 Nginx 模板防撞车

- 在 `ateng-solid-admin-web/vite.config.ts`、`ateng-solid-admin-web-vben/apps/web-solid/vite.config.ts` 与两仓 `deploy/docker/nginx.conf.template` 的 `EXT:SSO_SERVER_PROXY` 围栏内，仅代理 `/.well-known/` 与 `/oauth2/` 至后端（`28100`）；
- SPA 授权确认页固定为 `/sso/consent`（与后端协议前缀零重叠，刷新页面永远命中前端 SPA）。

### 5.3 `modules/ext-sso-server/` 目录树与 5 视图交互规格

两仓保持 1:1 对称结构（自研端 `src/modules/ext-sso-server/`，VBen 端 `apps/web-solid/src/modules/ext-sso-server/`）：

- **`index.ts`**：注册全屏独立 `protectedRoutes`（`/sso/consent`，`noLayout: true`、`meta: { extensionId: 'sso-server', allowZeroMenuAuth: true }`）与 `profile-tab`「已授权应用」（支持零菜单态展示）；
- **`api/sso-server.ts`**：手写强类型对齐 §3.7 全部端点（雪花 ID 一律 `string`，TTL 为 `number | null`）；
- **`views/consent.vue`**：独立居中授权卡片，展示应用图标/名称/简介、当前登录账号与归属租户编码、待确认 Scope 复选框（`openid` 强制勾选禁用取消，其余 `profile`/`email`/`phone` 可按需取消）；处理 `REAUTH_REQUIRED`（清本地会话跳 `/login?redirect=...`）、`REDIRECT`（`window.location.assign`）与 `CONSENT_REQUIRED`（`router.replace` 替换 URL 为 `req2`）；
- **`views/index.vue`（`61000 统一身份源`，三 Tab）**：
  - **Tab 1「客户端应用」**（`ext:sso-server:list`）：检索（关键字/类型/状态）+ 分页列表（`1440px` 列宽收敛，掩码展示 `secretMask`）+ 新增/编辑抽屉（含 `allowCrossTenant` 仅平台租户可见可勾、`PUBLIC`/`CONFIDENTIAL` 联动约束、精确 URL/Origin 多标签录入）+ 轮换密钥弹窗（宽限 `0/1h/6h/24h/72h` 默认 `24h`）+ 一次性密钥展示弹窗（自研端消费 **`[U33]` `<AtengSecretOnceDialog>`**，VBen 端以 `antdv-next` Modal 对称实现，关闭内存清零）+ 立即撤销副密钥 + 启停/软删；
  - **Tab 2「授权记录」**（`ext:sso-server:list`）：按租户分页查看 `ext_sso_user_consent`（用户、客户端、已授权 Scope 芯片、授权时间），具备 `ext:sso-server:revoke-grant` 可一键强制撤销并级联吊销活跃令牌；
  - **Tab 3「密钥与端点」**（`ext:sso-server:list`）：上半区展示 Discovery 全部标准端点地址（一键复制）与 `RS256` / `PKCE S256` / `POST /oauth2/logout` 接入提示；下半区展示当前 JWKS 公钥列表（`kid`、状态、激活/退役/过期时间、只读 JWKS JSON——自研端消费 **`<AtengCodeView>`**，VBen 端对称代码卡片）；仅平台视角（`tenantId === '0'`）且持有 `ext:sso-server:rotate-key` 展示「轮换签名密钥」与宽限密钥「提前退役」按钮；
- **`components/ProfileSsoGrantsTab.vue`**：个人中心「已授权应用」页签，列出本人授权应用与范围，支持自助一键撤销（级联吊销活跃令牌）。

---

## 6. 测试接缝、验证门禁、双端双态 `e2e/` 验收与裁剪回归矩阵

### 6.1 单元 / 集成与 ArchUnit 守卫必测点

1. **架构守卫**：`ArchitectureGuardTest` 规则 14/18、`CloudAuthArchitectureGuardTest`（验证 `-auth` 零 DB/零私钥/零密钥哈希）、`CloudSystemArchitectureGuardTest`（验证 `RemoteSsoServerRuntimeDubboFacade` 与 `RemoteUserDubboFacade` 新增方法 `1:1` 透传）、`ResultCodeSegmentTest`（校验 `122001~122020` 不越界冲突）；
2. **开关与前置护栏**：`ExtSsoServerEnvironmentPostProcessorTest`（关闭态推导 `boot.oauth2.server.enabled=false`，开启态推导 `code=60s`/`AT=1h`/`ALL_CLIENTS`/`include-user-claims-in-id-token=true` 等）、`auth`/`storage` 双切片 `prod` 6 项 Fail-Fast 测试；
3. **协议与状态机**：两阶段 `req1 ➔ req2` 替换与刷新幂等、`REAUTH_REQUIRED` 不消费 `req1`、`prompt=none` 返回 `login_required`、跨租户准入矩阵与观察态 `X-Tenant-Id` 免疫、增量授权并集合并、非 `openid` `refresh_token` 停用用户拒续、`AuthPostLogoutHook` 双域触发与 `OnlineSessionService#kickout` 目标身份反查、双态 CORS（确认第三方 SPA Origin 仅放行指定 `/oauth2/*` 且不泄漏至 `/admin/**`）。

### 6.2 `e2e/` 三配置档黑盒验收矩阵

| 配置档 | 必备验收检查点 |
| :--- | :--- |
| **`ext=off`** | 双端无 `61000` 菜单、无 `/sso/consent`、个人中心无「已授权应用」页签；`/.well-known/*`、`/oauth2/*`、`/admin/ext/sso-server/**` 均未挂载/拒止；第一阶段及 Wave 1/2/3(P0)/`9A`/`9B` 既有回归全绿。 |
| **`ext=on`**（覆盖单体与 Cloud 三壳 × 双轨前端） | ① `Authorization Code + PKCE S256` 经 `/sso/consent` ➔ `/login` ➔ **P0 MFA** ➔ 同意换码；② `RS256` JWKS 验签 `id_token`（含 `tenant_id`/`tenant_code`/`kid`/`at_hash`，对齐 `ateng-boot-social` `OidcJwsVerifier` 红线）；③ `/oauth2/userinfo` 按已授权 Scope 裁剪（未授 `email`/`phone` 绝对不返回）；④ 增量授权并集合并、跳过重复确认；⑤ RT 一次一密轮换 + Reuse Detection 家族全量自毁；⑥ `Client Credentials` 机密流（禁发 RT/`id_token`，禁调 UserInfo）；⑦ 主副双密钥宽限轮换与立即撤销副密钥；⑧ JWK 轮换双公钥共存与提前退役移出 JWKS；⑨ **`AuthPostLogoutHook`**：主动登出、在线强退、用户停用/删人、租户停用均级联吊销活跃 SSO 令牌；⑩ **RP-Initiated Logout**（依赖 `B71`）：跨租户平台客户端下业务租户用户携带验签 `id_token_hint` 匿名登出，精准吊销对应租户家族并注销主会话（无 `id_token_hint` 不误踢主会话）；⑪ 零菜单纯 SSO 员工可访问 `/sso/consent` 与 `/profile`（访问 `/dashboard` 落 `/403` 并含「个人中心」与「退出登录」双出口）；⑫ `prompt=login`/`max_age` 触发 `REAUTH_REQUIRED`、`prompt=none` 回跳 `login_required`；⑬ 零通配 `redirect_uri` 开放重定向拒止、超管观察态 `X-Tenant-Id` 不伪造签发租户；⑭ `anonymous-only-paths` 携带 `satoken-admin` 零污染 + 动态 CORS 放行合法 Origin / 403 拒止非法 Origin 且不放行 `/admin/**`。 |
| **`customize.sh --mode full`** | 验证 `ext-sso-server` 单独裁剪及与 `9A`/`9B` 联合裁剪：三切片 Maven 模块、3 个 Cloud 桥接文件、4 条网关路由、`anonymous-only-paths`、Vite/Nginx 代理、`EXT:SSO_SERVER_*` 围栏与双轨前端目录全净除；零菜单 `/403` 与 `allowZeroMenuAuth` 在无扩展时零报错；`guards.mjs` 零残留且全端四合一与 ArchUnit 全绿。 |

---

## 7. 有序实施工单拆解（Tickets `T0 ~ T6`）

| 工单 | 标题与核心交付物 | 前置依赖 |
| :---: | :--- | :---: |
| **`T0`** | **✅ 已闭环 — 底座修复单 `[B71]` 闭环与本地 `-SNAPSHOT` 刷新**：[`atengk/ateng-boot#1254`](https://github.com/atengk/ateng-boot/issues/1254)（提交 `1ab2f20b`）已在底座 `dev` 闭环，并通过隔离副本无痕刷新本地 `1.2.2-SNAPSHOT`（`javap` 验真通过） | 已满足准入 |
| **`T1`** | **共享内核最小接缝与 `@OperateLog` 脱敏**：`common`（`AuthPostLogoutHook`/`AuthLogoutReasons`）、`system-api` + `system` + `cloud-system`（`getOidcUserClaims` + `OidcUserClaimsDTO`）、`auth` + `system` 4 处登出/强退触发点、三壳与 Nacos 脱敏清单 | `T0` |
| **`T2`** | **`ext-sso-server-{api,storage}` 与三表双库 Flyway**：新建 `-api`（契约/属性/`ExtSsoServerEnvironmentPostProcessor`/`122001~122020`）、`-storage`（Flyway `210` 三表 + `61000~61007` 种子 + JWK/Secret/Consent 治理 + Pub/Sub 广播 + Redis CORS Set 投影 + `prod` 守卫 + `CONTEXT.md` 落盘） | `T1` |
| **`T3`** | **`ext-sso-server-auth` 与单体/Cloud 桥接**：新建无库 `-auth`（Redis 存储、Remote 适配器、`inspect`/`confirm` 两阶段桥接、非 `openid` RT 复核、`AuthPostLogoutHook`/`OAuth2LogoutEvent`、Pub/Sub 监听、单体路径级 `CorsFilter`、`prod` 守卫），装配 `bootstrap`、`cloud-auth`、`cloud-system` 与 2 个 Dubbo 桥接文件 | `T2` |
| **`T4`** | **Cloud 网关路由、动态 CORS 与裁剪/Compose 围栏**：`cloud-gateway` + `deploy/nacos` 4 条路由、`anonymous-only-paths`、`crypto`/`sign` 排除、`SsoServerGatewayCorsOriginProvider`、`deploy/compose/` 围栏与 `scripts/customize/extensions-manifest.mjs` | `T3` |
| **`T5`** | **双轨管理端零菜单解封与 `modules/ext-sso-server/` 对称落地**：双端 `allowZeroMenuAuth` 三处门禁解封、自研端改用 `[U32]` `sanitizeRedirectTarget`、双端 `/403` 双出口、Vite/Nginx 代理、`consent.vue`、三 Tab 管理台（自研复用 `[U33]` `<AtengSecretOnceDialog>` / `<AtengCodeView>`）、`profile-tab`「已授权应用」 | `T4` |
| **`T6`** | **`e2e/` 全栈三档验收、文档同步与推送前全量门禁**：执行 `ext=off`、`ext=on`（含单体+Cloud+双轨）、`customize.sh --mode full` 裁剪回归，沉淀模块 `README.md` 与 `llms.txt` 并执行推送前全量校验 | `T5` |

---

## 8. 领域词汇表定稿锚点（供 `T2` 建模块时落盘 `CONTEXT.md`）

本轮已同步更新根仓及双端核心术语表（[admin-web/CONTEXT.md](../../ateng-solid-admin-web/CONTEXT.md)、[common/CONTEXT.md](../../ateng-solid-server/ateng-solid-common/CONTEXT.md)、[auth/CONTEXT.md](../../ateng-solid-server/ateng-solid-auth/CONTEXT.md)）。`T2` / `T3` 创建三切片模块时需补齐对应 `CONTEXT.md` 并登记至 [ateng-solid-server/CONTEXT-MAP.md](../../ateng-solid-server/CONTEXT-MAP.md)：

- **`ateng-solid-ext-sso-server-api/CONTEXT.md`**：定义「零私钥跨服契约（Zero-Private-Key Runtime Contract）」与「单开关联动环境推导」。
- **`ateng-solid-ext-sso-server-auth/CONTEXT.md`**：定义「两阶段授权请求（`req1`/`req2`）」、「纯匿名协议通道（`anonymous-only-paths`）」与「无 Cookie `prompt=none` 边界」。
- **`ateng-solid-ext-sso-server-storage/CONTEXT.md`**：定义「主副双密钥宽限轮换」、「平台托管 JWK 生命周期（`ACTIVE` / `RETIRED_VERIFY_ONLY` / `EXPIRED`）」与「启用客户端来源投影（Redis Set）」。
