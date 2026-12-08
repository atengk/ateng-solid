# 第二阶段 Wave 2 详细实施规格 — Spec 7C：社交 OAuth2 / OIDC 登录与账号绑定 (`ext-auth-social`)

> **文档状态**：`已定稿 · B50 已于 ateng-boot dev 落地（cb775999）并刷新本地 1.2.2-SNAPSHOT，可按 T1 ~ T6 依次推进实现（合入 main 前仍须锁回底座正式版）`（依据 [`AGENTS.md`](../../AGENTS.md) 重型任务门禁）。
>
> **上游蓝图与决策真源**：[Wave 2 总蓝图](./phase2-wave2-extensions-blueprint.md) · [R2 一手认证接缝调研](./_research/phase2-wave2-auth-otp-social-seams.md) · [`ADR-0005`](../adr/0005-kernel-plus-pluggable-extensions.md) · [`ADR-0013`（认证共享内核深接缝）](../../ateng-solid-server/docs/adr/0013-auth-kernel-seam-and-ext-auth-otp-store.md) · [`ADR-0015`（社交登录三切片与身份归一决策）](../../ateng-solid-server/docs/adr/0015-ext-auth-social-three-slice-and-identity-architecture.md) · [`contracts.md`](../agents/contracts.md) · [`foundation-enhancements-checklist.md`](./foundation-enhancements-checklist.md)
>
> **关联路线图与上游底座单**：Spec 主工单 [`atengk/ateng-solid#183`](https://github.com/atengk/ateng-solid/issues/183)（承接 [`#159`](https://github.com/atengk/ateng-solid/issues/159) / [`#163`](https://github.com/atengk/ateng-solid/issues/163)）· 上游底座 [`B39` (`atengk/ateng-boot#1207`)](https://github.com/atengk/ateng-boot/issues/1207)（已合入 `ateng-boot dev`）· 新增底座增强 [`B50` (`atengk/ateng-boot#1217`)](https://github.com/atengk/ateng-boot/issues/1217)（已合入 `ateng-boot dev` `cb775999` 并刷新本地 `1.2.2-SNAPSHOT`）

---

## 1. 范围收敛、模块边界与非目标

### 1.1 本期交付范围（Spec 7C）

1. **共享内核与上游底座最小增量接缝**：
   - **`ateng-solid-common` / `ateng-solid-system`**：在 `common` 新增 `UserDeletedEvent(tenantId, userIds)`，由 `SysUserService#deleteUsers` 在同物理事务内发布，供同库持久化扩展自动清理孤立绑定；
   - **上游底座 `B50`（前置准入）**：向 `ateng-boot-social` 提通用增强，支持 `SocialAuthorizeContext` / `StateContext` 按次覆写 `callbackRedirectUri` 并在 7 平台换码阶段一致回放（使双轨端 `28000` / `28001` 与多域名共享单 `providerKey`）；
   - **双层 ArchUnit 守卫升级**：升级 `CloudSystemArchitectureGuardTest` 规则 4 动态扫描 `system.api.service.Remote*Service` + 可选 `ext..api..Remote*Service` 的 `1:1` 覆盖，并扩展 `ArchitectureGuardTest` 将 `ext..api..` 纳入纯契约守卫；
   - **操作日志脱敏清单扩展**：在 `bootstrap`/`cloud-auth`/`cloud-system` 及 `deploy/nacos/` 模板 `operate-log.default-exclude-params` 增补 `authCode`、`state`、`loginTicket`、`bindTicket`。
2. **官方可插拔扩展 `ext-auth-social`（后端三切片 + 2 个可裁剪 Cloud 薄桥接）**：
   - 新建 **`ateng-solid-ext-auth-social-api`**、**`ateng-solid-ext-auth-social-auth`**、**`ateng-solid-ext-auth-social-storage`**，统一根包 **`io.github.atengk.solid.ext.auth.social.{api,auth,storage}`**，独占错误码段 **`113000 ~ 113999`**（实际使用 `113001 ~ 113012`），**零 `sys_menu` 种子**；
   - `storage` 持独立双库 Flyway（`classpath:db/migration/ext_auth_social/{vendor}/`，历史表 `flyway_schema_history_ext_auth_social`，顺位 `order = 130`）与 `ext_user_social` 租户隔离表；
   - 支持首批 7 大平台（`WECOM`、`DINGTALK`、`FEISHU`、`WECHAT_OPEN`、`GITHUB`、`GITEE`、`OIDC` 多实例）身份归一、单源配置桥接、`SocialTicketStore` 双票据、`SocialAuthGrantHandler` 直登、`SocialBindPostAuthenticateHook` 原子绑定、`prod` 6 项启动熔断，以及 Cloud 双路由优先级与 `cloud-system` 零 OAuth 密钥设计。
3. **双轨管理端、容器编排与脚手架裁剪闭环**：
   - 自研端与 VBen 生态端对称在登录页增设扩展无关的 `login-extra` 增强 Props 与 `SolidLoginOverlay` 覆盖层接缝（零耦合复用账密与 `ext-auth-otp` 短信/邮箱登录绑定），并各自对称落地 `modules/ext-auth-social/`（含单一公开静态回调 `/auth/social/callback` 与个人中心 `profile-tab`）；
   - 同步纳入 `deploy/compose/.env.example`（`EXT:AUTH_SOCIAL_COMPOSE`）、YAML 围栏（`EXT:AUTH_SOCIAL_CFG`）、`scripts/customize/extensions-manifest.mjs` 与全栈 `e2e/`（本地轻量 Node RS256 OIDC Mock IdP，零服务端测试后门）。

### 1.2 明确非目标（Out of Scope）

1. **严禁自助注册、自动建号与静默合并**：`/admin/**` 严禁通过第三方扫码自动新建 `sys_user`，亦严禁仅凭第三方返回的邮箱/手机号未经核验静默合并后台高权限账号；
2. **不建第三方 OAuth2 应用凭据后台 CRUD 与密钥表**：全部平台凭据统一收口至配置文件 / Nacos / 环境变量（配合 `ENC(...)`），不建应用配置管理页面与数据库表；
3. **零 `sys_menu` 种子与零管理员代解绑页**：社交绑定管理仅在个人中心 `profile-tab` 自助提供（因内核 `sys_user.password NOT NULL` 无孤儿账号风险，解绑仅做二次确认；删除用户由 `UserDeletedEvent` 自动清理绑定）；
4. **绝不持久化第三方令牌与联系隐私字段**：`ext_user_social` 不保存 `access_token`、`refresh_token`、`id_token`、`rawAttributes` 与第三方 `email`/`phone`；
5. **服务端绝不内置 Mock 适配器或 `!prod` 测试端点**：E2E 通过外部本地轻量 RS256 OIDC Mock IdP 穿透真实生产代码；
6. **不擅自修改外部 `ateng-boot` 源码**：严格遵守 [`foundation-first-gate.md`](../agents/foundation-first-gate.md)；`B50`（[`atengk/ateng-boot#1217`](https://github.com/atengk/ateng-boot/issues/1217)）已于底座 `dev` 实施完成（提交 `cb775999`）并已刷新本地 `1.2.2-SNAPSHOT`，本仓会话仍严守外部底座源码只读红线。

---

## 2. 共享内核与上游底座最小增量接缝

### 2.1 `ateng-solid-common` 新增 `UserDeletedEvent`（同库异步前/事务内自动清理）

在 `io.github.atengk.solid.common.event` 新增标准领域事件（实现 `DomainEvent`，风格与 `LoginAuditEvent` 对齐）：

```java
@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class UserDeletedEvent implements DomainEvent {

    @Serial
    private static final long serialVersionUID = 1L;

    @Builder.Default
    private String eventId = UUID.randomUUID().toString();

    @Builder.Default
    private LocalDateTime occurredAt = LocalDateTime.now();

    /**
     * 被删除用户所属工作租户主键（非空）
     */
    private Long tenantId;

    /**
     * 全链路追踪标识
     */
    private String traceId;

    /**
     * 已逻辑删除的用户主键集合（非空且去重）
     */
    @Builder.Default
    private List<Long> userIds = Collections.emptyList();
}
```

- **发布时机**：`SysUserService#deleteUsers` 在 `transactionTemplate.executeWithoutResult(...)` 内执行 `sysUserMapper.deleteByIds(idList)` 与 `relationSupport.clearUserAssociationsOnDelete(tenantId, idList)` 之后，立即通过 `DomainEventPublisher#publish`（或 `ApplicationEventPublisher` 同步广播）发布 `UserDeletedEvent`；
- **同进程同库不变量**：在单体模式（`bootstrap`）与微服务模式（`cloud-system`）下，`SysUserService` 与 `ext-auth-social-storage` 均运行在**同一进程且共用同一数据库连接**，`@EventListener` 在同一物理事务内原子逻辑删除 `ext_user_social`，零跨服 RPC、零分布式事务；未装配或关闭 `ext-auth-social` 时零监听者、零副作用。

### 2.2 上游底座 `B50` 准入契约（`ateng-boot-social`）

- **现状核查结论**：当前 `ateng-boot-social:1.2.2-SNAPSHOT` 7 个内置 `SocialOAuthProvider` 在 `buildAuthorizeUrl` 与 `exchangeUser` 中均硬读取静态 `appConfig.getRedirectUri()`，而 `StateContext.redirectUrl` 仅记录授权后的前端深链，无法支持双轨端（`28000` / `28001`）或多域名共享同一 `appKey`。
- **要求改造的纯通用契约**（100% 向后兼容）：
  1. `SocialAuthorizeContext`、`StateContext`、`SocialExchangeContext`（含 `resolveCallbackRedirectUri()`）与 `SocialAuthTemplate#getAuthorizeUrl` 新增可选字段 `String callbackRedirectUri`（缺省 `null` 时回退 `appConfig.getRedirectUri()`）；
  2. 新增 `SocialRedirectUriValidator#validateAbsoluteCallbackUri`（保留原 `validate` 对站内相对路径的兼容行为），当传入非空 `callbackRedirectUri` 时强制校验合法绝对 `http(s)` 格式与 `allowedRedirectDomains` 白名单、拒绝相对路径并固化进 `StateContext`；
  3. 7 个内置适配器（`Wecom`/`Dingtalk`/`Feishu`/`WechatOpen`/`Github`/`Gitee`/`Oidc`）在 `buildAuthorizeUrl` 与 `exchangeUser` 阶段统一按 `firstNonBlank(exchangeContext.resolveCallbackRedirectUri(), config.getRedirectUri())` 解析 `redirect_uri`，严格符合 RFC 6749 §4.1.3 换码一致性要求。

### 2.3 双层 ArchUnit 架构守卫升级

1. **`CloudSystemArchitectureGuardTest` 规则 4 升级**（`ateng-solid-cloud-system`）：
   - 原逻辑仅扫描 `io.github.atengk.solid.system.api.service` 包下的 `Remote*Service`；
   - 升级为同时扫描 `io.github.atengk.solid.system.api.service` **以及**类路径上可选存在的 `io.github.atengk.solid.ext..api..`（`simpleName.startsWith("Remote") && simpleName.endsWith("Service")`）；
   - 当保留 `ext-auth-social` 时强制校核 `RemoteSocialBindingDubboFacade` 与 `RemoteSocialBindingService` `1:1` 覆盖且位于 `facade` 包；当 `--mode full` 物理裁剪 `ext-auth-social`（含删除 `ext-auth-social-api` 与 `RemoteSocialBindingDubboFacade`）后，扫描结果自动缩减回系统核契约并 100% 通过。
2. **`ArchitectureGuardTest` 扩围**（`ateng-solid-bootstrap`）：
   - 将规则 2（禁依赖 Web/ORM/Redis/Feign/Dubbo/Servlet）、规则 8（禁暴露 `Result<T>`）与规则 14（DTO/Command 必须 `implements Serializable`）的包范围由仅 `io.github.atengk.solid.system.api..` 扩展为同时覆盖 `io.github.atengk.solid.ext..api..`。

### 2.4 操作日志脱敏字段扩充

在 `ateng-solid-bootstrap`、`ateng-solid-cloud-auth`、`ateng-solid-cloud-system` 的 `application.yml` 及 `deploy/nacos/ateng-solid-cloud-{auth,system}.yaml` 中，`ateng.boot.web.operate-log.default-exclude-params` 追加：
`authCode`、`state`、`loginTicket`、`bindTicket`（与 `Spec 7A` 已预置的 `extras`、`code`、`ticket`、`socialBindTicket` 共同构成全认证域零明文审计防线）。

---

## 3. `ateng-solid-ext-auth-social` 三切片后端详细设计

### 3.1 模块三切片坐标、依赖边界与 Cloud 双薄桥接

| 切片模块 | Maven 坐标与根包 | 允许向内依赖 | 禁止依赖 | 宿主装配（单体 / Cloud） |
| :--- | :--- | :--- | :--- | :--- |
| **API 契约切片** | `ateng-solid-ext-auth-social-api`<br>`io.github.atengk.solid.ext.auth.social.api..` | 纯 JDK（可选 Lombok 编译期） | Web、ORM、Redis、Dubbo、Spring MVC、`common` 以外任何壳 | 被 `auth`、`storage`、`cloud-auth`、`cloud-system` 依赖 |
| **认证协议切片** | `ateng-solid-ext-auth-social-auth`<br>`io.github.atengk.solid.ext.auth.social.auth..` | `common`、`system-api`、`ext-auth-social-api`、`ateng-boot-social`、`ateng-boot-web`、`ateng-boot-satoken`、`ateng-boot-redis`（`optional`） | `auth`、`security`、`system`、`storage`、`bootstrap`、`ateng-cloud-*`、Dubbo、**JDBC / MyBatis-Plus / Flyway** | 单体：`bootstrap`<br>Cloud：**`ateng-solid-cloud-auth`**（严守 `CloudAuthArchitectureGuardTest` 无库红线） |
| **持久化切片** | `ateng-solid-ext-auth-social-storage`<br>`io.github.atengk.solid.ext.auth.social.storage..` | `common`、`system-api`、`ext-auth-social-api`、`ateng-boot-web`、`ateng-boot-mybatis-plus`、`ateng-boot-flyway`、`ateng-boot-satoken` | `auth`、`security`、`system`、`ext-auth-social-auth`、`bootstrap`、`ateng-cloud-*`、Dubbo、**`ateng-boot-social`** | 单体：`bootstrap`<br>Cloud：**`ateng-solid-cloud-system`** |

#### 3.1.1 两个可整文件净除的 Cloud 薄桥接

1. **认证壳消费侧**：`ateng-solid-cloud-auth/src/main/java/io/github/atengk/solid/cloud/auth/config/ExtAuthSocialDubboReferenceConfiguration.java`
   - 标注 `@Configuration(proxyBeanMethods = false)`、`@ConditionalOnClass(RemoteSocialBindingService.class)` 与 `@ConditionalOnProperty(prefix = "ateng.solid.cloud.dubbo", name = "consumer-enabled", havingValue = "true", matchIfMissing = true)`；
   - 以静态 `@Bean @DubboReference(check = false, timeout = 3000, retries = 0)` 工厂方法注册 `ReferenceBean<RemoteSocialBindingService>`（遵守 `CloudAuthArchitectureGuardTest` 零字段注入红线）。
2. **系统壳提供侧**：`ateng-solid-cloud-system/src/main/java/io/github/atengk/solid/cloud/system/facade/RemoteSocialBindingDubboFacade.java`
   - 标注 `@DubboService`（位于 `cloud.system.facade` 包，命名以 `DubboFacade` 结尾）；
   - 构造器注入 **`ObjectProvider<RemoteSocialBindingService>`**：当 `ext-auth-social.enabled=false` 未装配本地实现时，确保 `cloud-system` 照常启动；若在跨壳配置漂移状态下被调用（`getIfAvailable() == null`），立即 Fail-Closed 抛出 `BusinessException(113001, "社交登录服务未启用或跨服务配置不一致")`。

#### 3.1.2 `SolidExtensionDescriptor` 注册边界

仅在 `ext-auth-social-auth` 中当 `ateng.solid.ext.auth-social.enabled=true` **且** `providers` 中至少存在 1 个 `enabled=true` 渠道时，注册 `SolidExtensionDescriptor` Bean：
- `getExtensionId()`：`"auth-social"`
- `exposeBeforeLogin()`：`true`
- `isMonolithOnlyForFrontend()`：`false`
- `isTenantPackageGated()`：`false`（认证登录方式与个人绑定不进租户菜单套餐门禁）
- `getBeforeLoginMetadata()` 返回只读 Map（`providers` 数组按 `sort ASC, providerKey ASC` 排序，绝不暴露任何 `clientId`/`clientSecret`/`issuerUri`/`tokenUri`）：
  ```json
  {
    "providers": [
      { "providerKey": "github", "providerType": "GITHUB", "displayName": "GitHub", "icon": "github", "sort": 10 },
      { "providerKey": "wecom-main", "providerType": "WECOM", "displayName": "企业微信", "icon": "wecom", "sort": 20 }
    ]
  }
  ```

---

### 3.2 `ateng-solid-ext-auth-social-api` 纯接口契约

#### 3.2.1 `RemoteSocialBindingService`（仅 3 个跨壳方法）

```java
package io.github.atengk.solid.ext.auth.social.api.service;

public interface RemoteSocialBindingService {

    /**
     * 按租户与归一化外部身份三元组精确查询有效绑定记录。
     *
     * @param tenantId       显式定界的租户主键，不可为 {@code null}
     * @param providerKey    社交渠道配置键（小写），不可为空白
     * @param externalScope  归一化外部作用域（无作用域平台固定空串 {@code ""}）
     * @param externalUserId 归一化不可变外部用户标识，不可为空白
     * @return 绑定摘要；未匹配时返回 {@code null}
     */
    SocialBindingDTO findByIdentity(
            Long tenantId,
            String providerKey,
            String externalScope,
            String externalUserId
    );

    /**
     * 原子绑定本地用户与外部社交身份（内部强校同租户双唯一冲突，同身份幂等刷新快照）。
     *
     * @param command 绑定命令
     * @return 生效后的绑定摘要
     */
    SocialBindingDTO bind(BindSocialAccountCommand command);

    /**
     * 社交直登成功后 best-effort 刷新展示快照与最近登录时间。
     *
     * @param command 刷新命令
     */
    void touchLoginSnapshot(TouchSocialLoginCommand command);
}
```

#### 3.2.2 `SocialBindingDTO`、`BindSocialAccountCommand` 与 `TouchSocialLoginCommand`

均位于 `io.github.atengk.solid.ext.auth.social.api.{dto,command}` 并实现 `Serializable`：
- `SocialBindingDTO`：`Long id`、`Long tenantId`、`Long userId`、`String providerKey`、`String providerType`、`String externalScope`、`String externalUserId`、`String externalUnionId`、`String externalOpenId`、`String externalUsername`、`String externalNickname`、`String externalAvatar`、`LocalDateTime boundTime`、`LocalDateTime lastLoginTime`；
- `BindSocialAccountCommand`：`Long tenantId`、`Long userId`、`String providerKey`、`String providerType`、`String externalScope`、`String externalUserId`、`String externalUnionId`、`String externalOpenId`、`String externalUsername`、`String externalNickname`、`String externalAvatar`、`LocalDateTime loginTime`；
- `TouchSocialLoginCommand`：`Long tenantId`、`Long bindingId`、`String externalUsername`、`String externalNickname`、`String externalAvatar`、`LocalDateTime lastLoginTime`。

---

### 3.3 7 大平台身份归一规则与 `ext_user_social` 独立双库 DDL

#### 3.3.1 7 平台 `(external_scope, external_user_id)` 显式归一表

在 `ext-auth-social-auth` 通过统一的 `SocialIdentityNormalizer` 将 `B39` 返回的 `SocialUser` 映射为持久化不变量（所有字符串执行 `trim`，`external_scope` 为 `null` 统一归一为 `""`）：

| `providerType` | `B39` 原始字段来源 | `external_scope` 归一规则 | `external_user_id` 归一规则 | `external_union_id` / `external_open_id` |
| :--- | :--- | :--- | :--- | :--- |
| **`WECOM`** | `tenantScopeId=corpid`，`providerUserId=firstNonBlank(userid, open_userid, openid)` | 取 `corpid`（不能为空白，否则抛 `113011`） | 取 `providerUserId`（`userid`/`open_userid`） | 记录 `openId`（无 `unionId`） |
| **`DINGTALK`** | `providerUserId=firstNonBlank(unionId, openId)`，`tenantScopeId` 随是否配 `corpId` 波动 | **固定 `""`**（防增减 `corpid` Scope 造成断绑） | 取 `providerUserId`（优先 `unionId`） | 分别落库 `unionId` / `openId` |
| **`FEISHU`** | `tenantScopeId=tenant_key`，`providerUserId=firstNonBlank(union_id, open_id)` | 取 `tenant_key`（稳定存在时保留隔离，空回退 `""`） | 取 `providerUserId`（优先 `union_id`） | 分别落库 `union_id` / `open_id` |
| **`WECHAT_OPEN`** | `B39` 设 `providerUserId=openId`、`unionId` 独立 | **固定 `""`** | **`firstNonBlank(unionId, providerUserId)`**（优先跨应用 `unionid`，未认证回退 `openid`） | 分别落库 `unionid` / `openid` |
| **`GITHUB`** | `providerUserId=String.valueOf(id)`（不可变数字 ID） | **固定 `""`** | 取 `providerUserId` | `openId` 同 `id`（`unionId=null`） |
| **`GITEE`** | `providerUserId=String.valueOf(id)`（不可变数字 ID） | **固定 `""`** | 取 `providerUserId` | `openId` 同 `id`（`unionId=null`） |
| **`OIDC`** | `tenantScopeId=verifiedIssuer(iss)`，`providerUserId=id_token.sub` | 取 `iss`（不能为空白，否则抛 `113011`） | 取 `sub` | `openId` 同 `sub`（`unionId=null`） |

> **关键约束**：`external_avatar` 入库前统一校验仅允许 `http://` 或 `https://` 且截断至 `512` 字符（非法协议直接丢弃置 `null`，防存储型 XSS / `javascript:` 伪协议）。`external_username` / `external_nickname` 限长 `128` 字符截断。

#### 3.3.2 Flyway 注册与双库对称 DDL

- **Flyway 注册**（`ExtAuthSocialStorageAutoConfiguration`，`@ConditionalOnProperty(prefix = "ateng.solid.ext.auth-social", name = "enabled", havingValue = "true")`）：
  - `moduleName`: `ExtensionFlywayConventions.moduleName("auth-social")`（`ext_auth_social`）
  - `locations`: `classpath:db/migration/ext_auth_social/{vendor}`
  - `table`: `flyway_schema_history_ext_auth_social`（底座 `B35` 自动免租户）
  - `baselineOnMigrate(true)`、`baselineVersion("0")`、`order = ExtensionFlywayConventions.DEFAULT_MODULE_ORDER + 30`（`130`）
- **租户过滤与 Entity**：`ExtUserSocial extends BaseLogicEntity implements TenantAware<Long>`，**严禁注册** `TenantIgnoreTableProvider`，全面受 MyBatis-Plus 行级租户隔离保护。

**MySQL 8.x (`classpath:db/migration/ext_auth_social/mysql/V1.0.0__ext_auth_social_init.sql`)**：
```sql
CREATE TABLE IF NOT EXISTS ext_user_social (
    id                BIGINT       NOT NULL COMMENT '主键ID（雪花ID）',
    tenant_id         BIGINT       NOT NULL DEFAULT 0 COMMENT '所属租户ID（0为平台默认租户）',
    user_id           BIGINT       NOT NULL COMMENT '关联 sys_user 主键ID',
    provider_key      VARCHAR(64)  NOT NULL COMMENT '社交渠道配置键（小写，如 github/wecom-main/oidc-keycloak）',
    provider_type     VARCHAR(32)  NOT NULL COMMENT '社交平台协议类型（WECOM/DINGTALK/FEISHU/WECHAT_OPEN/GITHUB/GITEE/OIDC）',
    external_scope    VARCHAR(255) NOT NULL DEFAULT '' COMMENT '归一化外部作用域（企微corpid/OIDC iss/飞书tenant_key/其余空串）',
    external_user_id  VARCHAR(191) NOT NULL COMMENT '归一化不可变外部主标识（微信优先unionid退openid）',
    external_union_id VARCHAR(191) NULL COMMENT '原始跨应用联合标识（可选溯源列）',
    external_open_id  VARCHAR(191) NULL COMMENT '原始应用级开放标识（可选溯源列）',
    external_username VARCHAR(128) NULL COMMENT '外部登录名展示快照',
    external_nickname VARCHAR(128) NULL COMMENT '外部昵称展示快照',
    external_avatar   VARCHAR(512) NULL COMMENT '外部头像安全URL快照（仅限http/https）',
    bound_time        DATETIME     NOT NULL COMMENT '首次绑定时间',
    last_login_time   DATETIME     NULL COMMENT '最近一次社交登录时间',
    create_by         VARCHAR(64)  NOT NULL DEFAULT 'SYSTEM' COMMENT '创建人',
    create_time       DATETIME     NOT NULL COMMENT '创建时间',
    update_by         VARCHAR(64)  NOT NULL DEFAULT 'SYSTEM' COMMENT '更新人',
    update_time       DATETIME     NOT NULL COMMENT '更新时间',
    deleted           BIGINT       NOT NULL DEFAULT 0 COMMENT '逻辑删除标识（0未删除，删除后回填主键ID）',
    PRIMARY KEY (id),
    UNIQUE KEY uk_ext_user_social_identity_deleted (tenant_id, provider_key, external_scope, external_user_id, deleted),
    UNIQUE KEY uk_ext_user_social_user_provider_deleted (tenant_id, user_id, provider_key, deleted)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='管理端用户第三方社交账号绑定表';
```
> **索引预算核算**：`uk_ext_user_social_identity_deleted` 在 InnoDB `utf8mb4` 下最大键长 = `8 + (64×4+2) + (255×4+2) + (191×4+2) + 8 = 2062B <= 3072B`；`uk_ext_user_social_user_provider_deleted` 以 `(tenant_id, user_id, ...)` 领衔，天然覆盖按用户查询绑定列表场景，零冗余索引。

**PostgreSQL 15+/18 (`classpath:db/migration/ext_auth_social/postgresql/V1.0.0__ext_auth_social_init.sql`)**：
- 与 MySQL 严格对称（时间列用 `TIMESTAMP`，去掉 `ENGINE`/`COMMENT` 内联改用 `CREATE UNIQUE INDEX IF NOT EXISTS` 与 `COMMENT ON TABLE / COLUMN`，兼容 H2 `MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE`）。

---

### 3.4 HTTP 4 端点契约与 `login-config` 暴露规则

#### 3.4.1 认证协议侧端点（挂 `bootstrap` / `cloud-auth`，均标注 `@Anonymous` + `@RateLimiter(LimitType.IP, 60, 60)`）

| 端点 | 入参契约 | 出参契约 & 核心校验规则 |
| :--- | :--- | :--- |
| **`POST /admin/ext/auth-social/authorize`** | `SocialAuthorizeRequest`:<br>- `providerKey` (`@NotBlank @Size(max=64)`)<br>- `mode` (`"login" \| "bind"`, 默认 `"login"`)<br>- `tenantCode` (`@Size(max=32)`, 可选)<br>- `redirectUri` (`@Size(max=512)`, 可选动态回调地址，路径须严格为 `/auth/social/callback`)<br>- `postLoginRedirect` (`@Size(max=512)`, 可选站内单斜杠安全回跳路径) | `SocialAuthorizeVO { authorizeUrl: String }`<br>1. 校验扩展与渠道均已启用（否则抛 `113002`）；<br>2. 校验 `redirectUri`（若非空）必须命中 `allowed-redirect-origins` 且路径精确为 `/auth/social/callback`（防 Open Redirect 抛 `113003`）；<br>3. 若 `mode="bind"`：方法内部强校 `LoginHelper.isLogin("admin")`（未登录抛 `401`），强制锁定 `ownerTenantId` 与 `initiatorUserId` 写入 `StateContext`（**忽略入参 `tenantCode` 与 `X-Tenant-Id`**）；<br>4. 若 `mode="login"`：调用 `AuthKernelSupport#resolveAvailableTenant(tenantCode, X-Tenant-Id)` 固化 `tenantId`/`tenantCode`（不可用抛 `101005`）；<br>5. 通过 `SocialAuthTemplate#getAuthorizeUrl(providerKey, stateContext)`（携带 `B50` `callbackRedirectUri`）返回授权链接。 |
| **`POST /admin/ext/auth-social/callback`** | `SocialCallbackRequest`:<br>- `state` (`@NotBlank @Size(max=256)`)<br>- `code` (`@Size(max=1024)`)<br>- `authCode` (`@Size(max=1024)`, 兼容钉钉)<br>- `error` (`@Size(max=128)`)<br>- `errorDescription` (`@Size(max=512)`)<br>- `providerKey` (`@Size(max=64)`, 可选；缺省由服务端先通过 `SocialStateStore#get(state)` 还原并二次核验) | `SocialCallbackVO`:<br>`{ mode, status: "LOGIN_READY"\|"BIND_REQUIRED"\|"BOUND"\|"CANCELLED", loginTicket?, bindTicket?, expireSeconds?, tenantCode?, postLoginRedirect?, socialPreview?: { providerKey, providerType, nickname?, avatar?, username? }, message? }`<br>1. 先预查 `state` 获取关联 `appKey`（不存在/过期或与入参 `providerKey` 冲突抛 `113004`）；<br>2. 若 `error` 非空（用户取消或拒绝授权）：原子消费 `state`（`SocialStateStore#consume`）后返回 `status = "CANCELLED"`（附原 `mode` 与提示信息）；<br>3. 否则调用 `SocialAuthTemplate#exchangeUser(appKey, callback)` 原子消费 `state` + PKCE/OIDC 换码拉取 `SocialUser` 并执行 `SocialIdentityNormalizer`（平台通信或验签异常脱敏映射 `113011`、快照号映射 `113012`）；<br>4. **`mode="bind"`**：强校当前会话仍为登录态且 `(ownerTenantId, currentUserId)` 与 `stateContext` 中的 `(tenantId, initiatorUserId)` 完全一致（否则抛 `113009`）；调 `RemoteSocialBindingService#bind` 落库并返回 `status="BOUND"`；<br>5. **`mode="login"`**：调 `RemoteSocialBindingService#findByIdentity`：<br>   - **已绑定**：签发 `socialLoginTicket`（`60s`）返回 `LOGIN_READY`（**不在此处校验停用态或签发会话**，交由 `/admin/auth/login` 收口审计）；<br>   - **未绑定**：签发 `socialBindTicket`（`10m`）返回 `BIND_REQUIRED` + `tenantCode` + `socialPreview`。 |

#### 3.4.2 绑定管理侧端点（挂 `bootstrap` / `cloud-system`，强制 `@SaCheckLogin`）

| 端点 | 注解与视角守卫 | 契约与语义 |
| :--- | :--- | :--- |
| **`GET /admin/ext/auth-social/bindings`** | `@SaCheckLogin` | **严格锁定归属租户 `ownerTenantId` 与本人 `userId`**（忽略超管观察态 `X-Tenant-Id`），返回 `List<SocialBindingVO>`（含 `providerKey`、`providerType`、`externalNickname`、`externalUsername`、`externalAvatar`、`boundTime`、`lastLoginTime`；空集合返回 `[]`）。 |
| **`DELETE /admin/ext/auth-social/bindings/{providerKey}`** | `@SaCheckLogin`<br>`@OperateLog` | 严格锁定本人 `(ownerTenantId, userId, providerKey)` 执行逻辑删除（不修改 `sys_user`）；未命中绑定记录抛出 `113008`。 |

> **零密钥拉取清单**：个人中心 `SocialProfileTab` 并行请求 `GET /admin/ext/auth-social/bindings` 与 `GET /admin/auth/login-config`，由前端合并渲染已绑定与可用渠道；若历史已绑定某渠道随后被运维关闭，前端仍保留展示该绑定并标注“渠道已停用 · 仅支持解绑”。

---

### 3.5 双票据存储、授权处理器与绑定后置钩子状态机

#### 3.5.1 全链路交互流转

```mermaid
flowchart TD
    U["用户点击社交图标"] --> AUTHZ["POST /authorize<br/>校验 origins + 写 StateContext"]
    AUTHZ --> IDP["第三方平台授权页"]
    IDP -->|"重定向至 /auth/social/callback"| CB["POST /callback<br/>GETDEL 消费 state + 换码归一"]
    CB -->|"error 非空"| CANCEL["返回 CANCELLED 回退原入口"]
    CB -->|"mode=bind"| BIND_NOW["核验发起人一致 ➔ bind()<br/>返回 BOUND 跳转 /profile?tab=social"]
    CB -->|"mode=login 且已绑定"| LOGIN_TKT["签发 socialLoginTicket (60s)<br/>返回 LOGIN_READY"]
    LOGIN_TKT --> DO_LOGIN["前端调 POST /admin/auth/login<br/>grantType=social + extras.ticket"]
    DO_LOGIN --> GRANT_H["SocialAuthGrantHandler<br/>GETDEL 票据 + 锁/停用校验 + 刷新快照"]
    CB -->|"mode=login 且未绑定"| BIND_TKT["签发 socialBindTicket (10m)<br/>返回 BIND_REQUIRED"]
    BIND_TKT --> OVERLAY["写入 sessionStorage ➔ 跳 /login<br/>激活 SolidLoginOverlay 锁定租户"]
    OVERLAY --> REAL_LOGIN["用户输入账密或 OTP 登录<br/>POST /admin/auth/login + extras.socialBindTicket"]
    REAL_LOGIN --> HOOK["SocialBindPostAuthenticateHook<br/>主凭据通过后 GETDEL 消费票据并原子 bind()"]
```

#### 3.5.2 `SocialTicketStore` 设计

在 `ext-auth-social-auth` 内部定义统一票据存储接口及 `RedisSocialTicketStore`（存在 `StringRedisTemplate` 时激活）与 `InMemorySocialTicketStore`（非 `prod` 无 Redis 降级）：
- **Redis 键空间**：
  - `solid:ext:auth-social:login-ticket:<256bitToken>`（TTL `login-ticket-expire-seconds`，默认 `60s`）
  - `solid:ext:auth-social:bind-ticket:<256bitToken>`（TTL `bind-ticket-expire-seconds`，默认 `10m`）
- **原子消费与 Fail-Closed**：采用 Lua `GETDEL` 原子读取并销毁；开启 Redis 时遇到 `DataAccessException` 严禁静默降级，立即抛出 `113010 SOCIAL_STORE_UNAVAILABLE`。
- **载荷边界**：`SocialLoginTicketPayload` 包含 `{ tenantId, tenantCode, userId, providerKey, providerType, externalScope, externalUserId, externalUsername, externalNickname, externalAvatar }`；`SocialBindTicketPayload` 额外包含 `externalUnionId`、`externalOpenId`。

#### 3.5.3 `SocialAuthGrantHandler`（`grantType = "social"`）

1. 当 `ateng.solid.ext.auth-social.enabled=true` 时注册为 Spring Bean；
2. 校验 `command.getExtras().get("ticket")` 非空（缺失抛 `400 BAD_REQUEST`）；
3. 原子 `consumeLoginTicket(ticket)`（不存在或过期抛 `113005`）；
4. 调用 `AuthKernelSupport#resolveAvailableTenant` 复核 `tenantId` 仍有效（**多租户态若与票据 `tenantId` 冲突抛 `113005`**；单租户或前端缺省传参时以票据 `tenantId` 对齐复核）；
5. 构造通道隔离锁定键 `lockAccountKey = "social:" + providerKey + ":" + externalUserId`，调用 `AuthKernelSupport#assertNotLocked`；
6. 调用 `RemoteUserService#getAuthUserById(tenantId, userId)`：不存在记录失败计数并抛 `113005`，停用用户抛出 `BusinessException(101003)`（进入 `AuthService#login` 统一记录 `sys_login_log` 失败流水）；
7. 复核 `RemoteSocialBindingService#findByIdentity`（确保在 `60s` 票据期内未被个人中心解绑）；
8. 清理失败计数、查询角色列表构建 `AuthenticatedPrincipal`，并 best-effort 调用 `RemoteSocialBindingService#touchLoginSnapshot`（快照刷新失败仅打 `WARN` 不阻断登录）；
9. `resolveAuditUsername` 返回 `"social:" + providerKey + ":" + mask(externalUserId)`；`resolveLoginSuccessMessage` 返回 `"社交账号登录成功"`。

#### 3.5.4 `SocialBindPostAuthenticateHook`（绑定后置钩子）

1. 检查 `command.getExtras().get("socialBindTicket")`：若为空白直接 `return`（不影响普通账密与 OTP 登录）；
2. 若 `grantType == "social"`：直接抛 `113005` 禁止套娃链式绑定（**不消费原票据**）；
3. 先调 `AuthKernelSupport#assertNotLocked(principal.getTenantId(), principal.getLoginType(), "social-bind:" + principal.getUserId(), command.getClientIp())`；
4. 原子 `consumeBindTicket(bindTicket)`（**无论后续校验成功与否，进入 Hook 后票据一次性失效防重放与并发双绑**；注意主凭据如密码/OTP 错误时根本不会进入 Hook，因此主凭据输错不会误吞 `socialBindTicket`）：
   - 票据为空/过期或 `!Objects.equals(ticket.tenantId(), principal.getTenantId())`：调用 `AuthKernelSupport#recordLoginFailureOrThrowLock`（按 `social-bind:<userId>` 防暴力试探票据）并抛 `113005`；
   - 校验通过则清理 `social-bind:<userId>` 计数并调用 `RemoteSocialBindingService#bind(command)`：
     - 同租户同 `(providerKey, externalScope, externalUserId)` 已绑定同一 `userId`：幂等刷新快照并放行登录；
     - 已被同租户其他用户占用：抛 `113006` 原子阻断令牌签发；
     - 当前用户在该 `providerKey` 已绑定其他外部账号：抛 `113007` 原子阻断令牌签发。

---

### 3.6 配置 Schema、单源桥接与 `prod` 6 项启动期 Fail-Fast

#### 3.6.1 `SolidExtAuthSocialProperties`（`ateng.solid.ext.auth-social.*`）

| 配置路径 | 类型 | 默认值 | 说明与约束 |
| :--- | :--- | :--- | :--- |
| `ateng.solid.ext.auth-social.enabled` | `boolean` | `false` | 扩展总开关（默认关闭） |
| `ateng.solid.ext.auth-social.allowed-redirect-origins` | `List<String>` | `[]` | 允许的动态前端回调/回跳 Origin 白名单（精确 `scheme://host[:port]`，生产严禁为空或含 `*`） |
| `ateng.solid.ext.auth-social.login-ticket-expire-seconds` | `int` | `60` | `socialLoginTicket` 有效期（`15 ~ 300`） |
| `ateng.solid.ext.auth-social.bind-ticket-expire-seconds` | `int` | `600` | `socialBindTicket` 有效期（`60 ~ 1800`） |
| `ateng.solid.ext.auth-social.in-memory-max-entries` | `int` | `10000` | 非生产无 Redis 降级单机票据缓存上限 |
| `ateng.solid.ext.auth-social.reject-snapshot-user` | `boolean` | `true` | 全局是否拒绝第三方快照虚拟账号（后台管理默认严拒） |
| `ateng.solid.ext.auth-social.providers.<key>.enabled` | `boolean` | `false` | 单渠道启用开关（`<key>` 须小写 `[a-z0-9][a-z0-9_-]*`） |
| `ateng.solid.ext.auth-social.providers.<key>.provider` | `String` | — | 平台协议类型枚举（`WECOM`/`DINGTALK`/`FEISHU`/`WECHAT_OPEN`/`GITHUB`/`GITEE`/`OIDC`） |
| `ateng.solid.ext.auth-social.providers.<key>.display-name` | `String` | — | 前端展示名称（如 `GitHub`、`企业微信`） |
| `ateng.solid.ext.auth-social.providers.<key>.icon` | `String` | — | 前端图标标识（未填回退归一化平台标识） |
| `ateng.solid.ext.auth-social.providers.<key>.sort` | `int` | `100` | 前端按钮展示排序（升序，次序按 `providerKey` 字典序） |
| `ateng.solid.ext.auth-social.providers.<key>.client-id` | `String` | — | OAuth2 `client_id` / `appid` / 企微 `corpid` |
| `ateng.solid.ext.auth-social.providers.<key>.client-secret` | `String` | — | OAuth2 密钥（配置占位符 + `ENC(...)`） |
| `ateng.solid.ext.auth-social.providers.<key>.redirect-uri` | `String` | `""` | 静态兜底回调 URL（动态传入经 `B50` 覆盖） |
| `ateng.solid.ext.auth-social.providers.<key>.scopes` | `List<String>` | `[]` | 可选覆写授权 Scope 列表 |
| `ateng.solid.ext.auth-social.providers.<key>.pkce` | `Boolean` | `null` | 可选覆写 PKCE 开关（默认由适配器决定） |
| `ateng.solid.ext.auth-social.providers.<key>.ignore-check-state` | `boolean` | `false` | 严禁在生产环境设为 `true` |
| `ateng.solid.ext.auth-social.providers.<key>.reject-snapshot-user` | `Boolean` | `null` | 单渠道覆盖全局 `reject-snapshot-user` |
| `ateng.solid.ext.auth-social.providers.<key>.wecom` / `dingtalk` / `github` / `gitee` / `oidc` / `proxy` | 复用底座 `*AppConfig` / `SocialProxyConfig` | — | 零重复造轮子，原样透传给 `SocialAppConfig` |

- **`SocialAppConfigProvider` 桥接**：`SolidSocialAppConfigProvider` 仅从 `providers` 中筛选 `enabled=true` 的配置项组装 `SocialAppConfig`（强制透传 `rejectSnapshotUser`、`loginType = "admin"`、`autoSignUp = false`），未匹配返回 `null` 退回底座兜底；
- **非侵入式底座默认值**：YAML 围栏 `EXT:AUTH_SOCIAL_CFG` 默认写入 `ateng.boot.social.enabled: ${SOLID_SOCIAL_BOOT_ENABLED:false}`，不使用高优先级 `EnvironmentPostProcessor` 压死下游 `biz-*` 独立使用 `ateng-boot-social`。

#### 3.6.2 `prod` 启动期 6 项 Fail-Fast 阻断清单

当 `ateng.solid.ext.auth-social.enabled=true` 且激活 `prod` / `production` / `prod-*` / `prod_*` Profile 时，启动期检查器命中任一项直接抛出 `IllegalStateException`：

| 序号 | 阻断条件 | 防护目标 |
| :---: | :--- | :--- |
| **1** | 容器缺失 `StringRedisTemplate` | 防止多副本退化为单机内存孤岛导致 `state`/票据失效 |
| **2** | `allowed-redirect-origins` 为空、含 `*` 通配符或含非 `http`/`https` Origin | 彻底堵死生产环境开放重定向与 CSRF 回调劫持 |
| **3** | 容器缺失 `SocialAuthTemplate`（如误未开启 `ateng.boot.social.enabled`） | 防止开扩展却漏开底层 OAuth 协议客户端导致运行期瘫痪 |
| **4** | 任一启用渠道缺 `provider`/`client-id`/`client-secret`，或 `WECOM` 缺 `wecom.agent-id`，或 `OIDC` 既缺 `oidc.issuer-uri` 又未配齐静态四端点 | 启动期暴露残缺密钥配置，避免上线后才报错 |
| **5** | 任一启用 `OIDC` 渠道或全局 `ateng.boot.social.oidc` 开启 `allow-insecure-http=true` | 禁止生产环境使用明文 `http://` 传输 OIDC 令牌与 JWKS 公钥 |
| **6** | 任一启用渠道开启 `ignore-check-state=true`，或底座开启 `ateng.boot.social.session.auto-issue=true` / `ateng.boot.social.controller.enabled=true` | 彻底封闭绕过 `AuthService` 会话体系及匿名默认控制器的高危旁路 |

---

### 3.7 业务错误码（`ExtAuthSocialResultCode`，`113001 ~ 113012`）与底座异常映射

| 错误码 | 枚举常量 | 触发条件与安全脱敏映射 | 默认提示文案 |
| :---: | :--- | :--- | :--- |
| `113001` | `SOCIAL_EXTENSION_DISABLED` | 扩展未启用或 Cloud 跨壳配置漂移（`RemoteSocialBindingDubboFacade` 弱注入为空） | `社交登录扩展未启用` |
| `113002` | `SOCIAL_PROVIDER_UNAVAILABLE` | 请求的 `providerKey` 未配置、未启用或底座报 `SocialProviderNotFoundException`/`SocialAppNotFoundException` | `当前社交登录渠道不可用` |
| `113003` | `SOCIAL_REDIRECT_URI_INVALID` | 动态 `redirectUri`/`postLoginRedirect` 非法、路径非 `/auth/social/callback` 或不在 `allowed-redirect-origins` 白名单（转译 `SocialRedirectUriInvalidException`） | `授权回调或回跳地址不合法` |
| `113004` | `SOCIAL_STATE_INVALID` | OAuth `state` 缺失、过期、已消费或跨 `providerKey` 串用（转译 `SocialStateExpiredException`） | `授权状态已过期或无效，请重新发起授权` |
| `113005` | `SOCIAL_TICKET_INVALID` | `socialLoginTicket` / `socialBindTicket` 非法/过期、禁止 `social` 链式绑定、跨租户不匹配或用户已在期间删除/解绑 | `社交登录或绑定凭证已失效，请重新授权` |
| `113006` | `SOCIAL_ACCOUNT_ALREADY_BOUND` | 该第三方身份三元组已被同租户其他 `sys_user` 绑定（或并发触发 `uk_ext_user_social_identity_deleted` 转译） | `该第三方账号已被其他后台账号绑定` |
| `113007` | `SOCIAL_CHANNEL_ALREADY_BOUND` | 当前 `sys_user` 在同租户下该 `providerKey` 已绑定其他第三方账号（或并发触发 `uk_ext_user_social_user_provider_deleted` 转译） | `当前账号已绑定该渠道的其他第三方账号，请先解绑` |
| `113008` | `SOCIAL_BINDING_NOT_FOUND` | 个人中心 `DELETE /bindings/{providerKey}` 时对应绑定记录不存在或已逻辑删除 | `未找到对应的社交账号绑定记录` |
| `113009` | `SOCIAL_BIND_PRINCIPAL_MISMATCH` | `mode=bind` 回调时未登录，或当前 `(ownerTenantId, userId)` 与 `/authorize` 发起人不一致（防 CSRF 劫持与跨租户串绑） | `绑定会话主体与授权发起人不匹配，请重新发起绑定` |
| `113010` | `SOCIAL_STORE_UNAVAILABLE` | Redis `state` / `SocialTicketStore` 执行时抛出 `DataAccessException`（严格 Fail-Closed） | `社交认证状态服务暂时不可用，请稍后重试` |
| `113011` | `SOCIAL_EXCHANGE_FAILED` | 上游换码/OIDC 验签/HTTP 失败（转译 `SocialAuthException`、`SocialOidcTokenException`、`SocialHttpException` 等），**严禁向前端透传 `clientSecret`/Token/内部异常栈** | `第三方平台授权校验失败，请稍后重试` |
| `113012` | `SOCIAL_SNAPSHOT_USER_REJECTED` | 第三方返回快照虚拟账号（如微信未关注快照页账号，转译 `SocialSnapshotUserException`） | `当前为第三方快照虚拟账号，请完成完整授权后再试` |

---

## 4. Cloud 网关双路由、白名单、Compose 与 `customize.sh` 裁剪规范

### 4.1 网关双路由优先级、边缘白名单与共享安全拦截同步

| 配置载体 | 同步变更明细（均包裹 `# === EXT:AUTH_SOCIAL_CFG:START/END ===` 或 manifest 管理） |
| :--- | :--- |
| `ateng-solid-cloud-gateway/src/main/resources/application.yml` | 1. 路由 `id: solid-ext-auth-social-bindings`（`uri: lb://ateng-solid-cloud-system`、`order: -10`、`predicates: Path=/admin/ext/auth-social/bindings/**`）；<br>2. 路由 `id: solid-ext-auth-social`（`uri: lb://ateng-solid-cloud-auth`、`order: 0`、`predicates: Path=/admin/ext/auth-social/**`）；<br>3. `exclude-paths` 仅精确放行 `/admin/ext/auth-social/authorize` 与 `/admin/ext/auth-social/callback`（**严禁放行 `/bindings/**`**）。 |
| `deploy/nacos/ateng-solid-cloud-gateway.yaml` | 同步新增上述双路由与两条 `exclude-paths` 条目 |
| `deploy/nacos/gateway-routes.json` | 同步新增 `solid-ext-auth-social-bindings`（`order: -10`）与 `solid-ext-auth-social`（`order: 0`）两条 JSON 路由对象 |
| `ateng-solid-security/.../SolidSecurityWebMvcConfigurer.java` | 在 `excludePathPatterns(...)` 同步登记 `"/admin/ext/auth-social/authorize"` 与 `"/admin/ext/auth-social/callback"` |
| **契约测试联动提醒** | **必改**：同步更新 `GatewayYamlBaselineTest`（L74-86 精确白名单长度断言）、`CloudConfigTemplatesContractTest`（L392-398 `exclude-paths` 断言）与 `SolidSecuritySpiTest`（L184-190）。 |

### 4.2 YAML 围栏与 Compose 围栏清单

- **YAML 围栏 `AUTH_SOCIAL_CFG`**：
  - `ateng-solid-bootstrap/src/main/resources/application.yml` & `application-local.example.yml`：含 `ateng.boot.social.enabled: ${SOLID_SOCIAL_BOOT_ENABLED:false}`、`ateng.solid.ext.auth-social.enabled: ${SOLID_EXT_AUTH_SOCIAL_ENABLED:false}`、`allowed-redirect-origins` 及示例 `providers` 配置；
  - `ateng-solid-cloud/ateng-solid-cloud-auth/src/main/resources/application.yml`、`application-local.example.yml`、`deploy/nacos/ateng-solid-cloud-auth.yaml`：同上认证端配置（完整渠道凭据仅置 `cloud-auth`）；
  - `ateng-solid-cloud/ateng-solid-cloud-system/src/main/resources/application.yml`、`application-local.example.yml`、`deploy/nacos/ateng-solid-cloud-system.yaml`：**仅含 `ateng.solid.ext.auth-social.enabled: ${SOLID_EXT_AUTH_SOCIAL_ENABLED:false}`，零 `providers` / OAuth 密钥 / `ateng.boot.social` 配置**；
  - `ateng-solid-cloud/ateng-solid-cloud-gateway/src/main/resources/application.yml`、`deploy/nacos/ateng-solid-cloud-gateway.yaml`、`ateng-solid-cloud/application-cloud-local.example.yml`：网关双路由、匿名白名单与云端本地样例开关。
- **Compose 围栏 `AUTH_SOCIAL_COMPOSE`**（`deploy/compose/.env.example`）：
  ```dotenv
  # === EXT:AUTH_SOCIAL_COMPOSE:START ===
  SOLID_EXT_AUTH_SOCIAL_ENABLED=false
  SOLID_SOCIAL_BOOT_ENABLED=false
  # === EXT:AUTH_SOCIAL_COMPOSE:END ===
  ```

### 4.3 `scripts/customize/extensions-manifest.mjs` 登记规格

在 `OFFICIAL_EXTENSIONS` 新增 `id: 'auth-social'`（经 `workspace.sh sync-tools` 单向分发各子仓）：

```javascript
{
  id: 'auth-social',
  label: '第三方社交登录与绑定',
  description: '支持企微/钉钉/飞书/微信/GitHub/Gitee/OIDC 七平台授权登录、首登实名绑定与个人中心解绑',
  requiresExtensions: [],
  requiresServer: true,
  skipProdFiles: false,
  anchorsExclusionPaths: [],
  anchorsExclusionMarkerIds: ['AUTH_SOCIAL_DEP', 'AUTH_SOCIAL_CFG', 'AUTH_SOCIAL_COMPOSE'],
  anchorsExclusionPatterns: [/ateng\.boot\.social\./g, /ateng-boot-social/g],
  runtimeToggleConfigKeys: ['ateng.solid.ext.auth-social.enabled'],
  runtimeToggleEnvVars: ['SOLID_EXT_AUTH_SOCIAL_ENABLED'],
  server: {
    mavenModules: [
      'ateng-solid-ext-auth-social-api',
      'ateng-solid-ext-auth-social-auth',
      'ateng-solid-ext-auth-social-storage',
    ],
    hostDependencies: [
      { pomRelPath: 'ateng-solid-bootstrap/pom.xml', artifactId: 'ateng-solid-ext-auth-social-auth', markerId: 'AUTH_SOCIAL_DEP' },
      { pomRelPath: 'ateng-solid-bootstrap/pom.xml', artifactId: 'ateng-solid-ext-auth-social-storage', markerId: 'AUTH_SOCIAL_DEP' },
      { pomRelPath: 'ateng-solid-cloud/ateng-solid-cloud-auth/pom.xml', artifactId: 'ateng-solid-ext-auth-social-auth', markerId: 'AUTH_SOCIAL_DEP' },
      { pomRelPath: 'ateng-solid-cloud/ateng-solid-cloud-system/pom.xml', artifactId: 'ateng-solid-ext-auth-social-storage', markerId: 'AUTH_SOCIAL_DEP' },
    ],
    extraPaths: [
      'ateng-solid-cloud/ateng-solid-cloud-auth/src/main/java/io/github/atengk/solid/cloud/auth/config/ExtAuthSocialDubboReferenceConfiguration.java',
      'ateng-solid-cloud/ateng-solid-cloud-system/src/main/java/io/github/atengk/solid/cloud/system/facade/RemoteSocialBindingDubboFacade.java',
      // 同步补齐 T1 / T2 新增的 bootstrap、cloud-auth、cloud-system、cloud-gateway 集成测试精确路径
    ],
    classSuffixes: ['ExtAuthSocialProperties', 'SocialBindingDTO', 'BindSocialAccountCommand', 'TouchSocialLoginCommand'],
    yamlMarkerBlocks: [
      { fileRelPath: 'ateng-solid-bootstrap/src/main/resources/application.yml', markerId: 'AUTH_SOCIAL_CFG' },
      { fileRelPath: 'ateng-solid-bootstrap/src/main/resources/application-local.example.yml', markerId: 'AUTH_SOCIAL_CFG' },
      { fileRelPath: 'ateng-solid-cloud/ateng-solid-cloud-auth/src/main/resources/application.yml', markerId: 'AUTH_SOCIAL_CFG' },
      { fileRelPath: 'ateng-solid-cloud/ateng-solid-cloud-auth/src/main/resources/application-local.example.yml', markerId: 'AUTH_SOCIAL_CFG' },
      { fileRelPath: 'ateng-solid-cloud/ateng-solid-cloud-system/src/main/resources/application.yml', markerId: 'AUTH_SOCIAL_CFG' },
      { fileRelPath: 'ateng-solid-cloud/ateng-solid-cloud-system/src/main/resources/application-local.example.yml', markerId: 'AUTH_SOCIAL_CFG' },
      { fileRelPath: 'ateng-solid-cloud/ateng-solid-cloud-gateway/src/main/resources/application.yml', markerId: 'AUTH_SOCIAL_CFG' },
      { fileRelPath: 'ateng-solid-cloud/application-cloud-local.example.yml', markerId: 'AUTH_SOCIAL_CFG' },
      { fileRelPath: 'deploy/nacos/ateng-solid-cloud-auth.yaml', markerId: 'AUTH_SOCIAL_CFG' },
      { fileRelPath: 'deploy/nacos/ateng-solid-cloud-system.yaml', markerId: 'AUTH_SOCIAL_CFG' },
      { fileRelPath: 'deploy/nacos/ateng-solid-cloud-gateway.yaml', markerId: 'AUTH_SOCIAL_CFG' },
    ],
    gatewayRouteIds: ['solid-ext-auth-social-bindings', 'solid-ext-auth-social'],
    gatewayExcludePaths: ['/admin/ext/auth-social/authorize', '/admin/ext/auth-social/callback'],
    securityExcludePaths: ['/admin/ext/auth-social/authorize', '/admin/ext/auth-social/callback'],
  },
  adminWeb: {
    moduleDirs: ['src/modules/ext-auth-social'],
    extraPaths: ['tests/extensions/extAuthSocialViews.spec.ts'],
    jsMarkerBlocks: [],
  },
  adminWebVben: {
    moduleDirs: ['apps/web-solid/src/modules/ext-auth-social'],
    extraPaths: [],
    jsMarkerBlocks: [],
    cspellWords: ['wecom', 'dingtalk', 'feishu', 'gitee'],
  },
  compose: {
    markerIds: ['AUTH_SOCIAL_COMPOSE'],
    envVars: ['SOLID_EXT_AUTH_SOCIAL_ENABLED', 'SOLID_SOCIAL_BOOT_ENABLED'],
  },
}
```

---

## 5. 双轨前端最小接缝与 `modules/ext-auth-social/` 对称实现规格

### 5.1 双轨登录页扩展无关接缝（`login-extra` 与 `SolidLoginOverlay`）

在不静态引入任何 `modules/ext-*`、保持核心完全扩展无关的前提下，对双端 `login/index.vue`（自研）& `login.vue`（VBen）、`useLoginAuth` / `use-login-auth` 与 `extensions/types.ts` 做极简对称扩展：

1. **`SolidLoginOverlay` 契约定义**：
   ```ts
   export interface SolidLoginOverlay {
     /** 顶部绑定引导提示标题（如“绑定 GitHub 账号：Alice”） */
     title: string;
     /** 补充引导说明文案 */
     description?: string;
     /** 多租户模式下强锁定的目标租户编码（锁定后宿主租户输入框只读禁改） */
     lockedTenantCode?: string;
     /** 登录提交时自动并入 POST /admin/auth/login 的附加 extras（底层与请求载荷合并且优先权受控） */
     extras: Record<string, string>;
     /** 遇指定业务错误码时由宿主自动撤销覆盖层并触发 onCancel 回调（如 [113005, 113006, 113007]） */
     clearOnErrorCodes?: number[];
     /** 用户点击取消或被 clearOnErrorCodes 自动撤回时的清理回调 */
     onCancel?: () => void;
   }
   ```
2. **宿主能力编排**：
   - `useLoginAuth` 维护 `loginOverlay` 状态：当 `loginOverlay?.lockedTenantCode` 非空且开启多租户时同步写入 `form.tenantCode` 并将租户输入框置为只读锁定；
   - 宿主表单区上方（错误横幅之下、租户/表单之上）渲染受控提示横幅（`data-testid="login-overlay-banner"`），右侧提供“取消绑定”（`data-testid="login-overlay-cancel-btn"`）按钮；
   - `handleSubmit`（账密）与 `submitGrantLogin`（所有 `login-tab` 扩展如短信/邮箱 OTP）提交时自动合并 `{ ...loginOverlay?.extras, ...payload.extras }`；登录成功后自动清理 `loginOverlay`；捕获异常命中 `clearOnErrorCodes` 时自动清理 `loginOverlay` 并触发 `onCancel()`（保留错误横幅向用户明确展示 `113005`/`113006`/`113007` 原因）。
3. **`login-extra` 补齐透传 `slotProps`**：
   - 双端登录页向 `SolidSlotOutlet[target="login-extra"]` 统一透传：
     `{ tenantEnabled, tenantCode, configReady, submitting, isLocked, isIpLocked, validateTenantCode, reportError, clearError, onTenantUnavailable, setLoginOverlay, clearLoginOverlay }`。

### 5.2 双端 `modules/ext-auth-social/` 对称结构与路由

- **自研端**（`ateng-solid-admin-web/src/modules/ext-auth-social/`）与 **VBen 生态端**（`ateng-solid-admin-web-vben/apps/web-solid/src/modules/ext-auth-social/`，注意目录须以 `ext-` 开头以匹配 VBen `registry.ts`）：
  - `index.ts`：导出 `SolidModuleDescriptor`（`id: 'auth-social'`）：
    - `publicRoutes`：`[{ path: '/auth/social/callback', name: 'ExtAuthSocialCallback', component: () => import('./views/SocialCallbackView.vue') }]`（唯一 `name` 不与核心碰撞，两端守卫均已无条件放行 `extensionPublic: true` 公开路由）；
    - `slots`：
      1. `target: 'login-extra'`, `key: 'social-login'`, `order: 10`, `isAvailable: ctx => ctx.hasExtension('auth-social') && Array.isArray(ctx.loginExtensionMetadata['auth-social']?.providers) && (ctx.loginExtensionMetadata['auth-social'].providers as unknown[]).length > 0`, `loader: () => import('./components/SocialLoginExtra.vue')`；
      2. `target: 'profile-tab'`, `key: 'social'`, `label: '社交账号绑定'`, `order: 20`, `isAvailable: ctx => ctx.hasExtension('auth-social')`, `loader: () => import('./components/SocialProfileTab.vue')`；
  - `api.ts`：强类型封装 `/admin/ext/auth-social/{authorize,callback}` 与 `/bindings`、`/bindings/{providerKey}`；
  - `storage.ts`：安全封装 `sessionStorage` 暂存待绑定态（独立键前缀 `solid-ext-auth-social-pending-bind` / VBen `solid-vben-ext-auth-social-pending-bind`，读取即校验未过期否则自动清除，绝不写入 `localStorage` 或 URL Query）；
  - `components/SocialLoginExtra.vue`、`components/SocialProfileTab.vue`、`views/SocialCallbackView.vue`。

### 5.3 `/auth/social/callback` 四态处理与双端登录水合差异对齐

1. **挂载读取参数**：解析 `route.query.state`（缺失报错引导返回 `/login`）、`code || authCode`（兼容钉钉）、`error`、`error_description` 与可选 `providerKey` ➔ 调用 `POST /admin/ext/auth-social/callback`（提示“正在完成社交账号验证...”）；
2. **四态分支**：
   - **`CANCELLED`**：显示取消/拒绝授权提示，按 `mode === 'bind'` 返回 `/profile?tab=social` 或返回 `/login`；
   - **`BOUND`**：提示绑定成功，立即 `router.replace('/profile?tab=social')`；
   - **`BIND_REQUIRED`**：将 `{ bindTicket, expiresAt, tenantCode, providerKey, providerType, socialPreview, postLoginRedirect }` 写入 `sessionStorage`，立即 `router.replace('/login')`（若带安全站内 `postLoginRedirect` 可作为 `/login?redirect=...` 传递给宿主，绝不带 `bindTicket`）；`SocialLoginExtra` 在 `onMounted` 读取有效待绑定数据并调用 `setLoginOverlay(...)` 激活提示横幅与 `extras.socialBindTicket`；
   - **`LOGIN_READY`**：调用 `authStore.login({ tenantCode, grantType: 'social', extras: { ticket: loginTicket } })` 后按双端架构契约各自收口：
     - **自研端（`admin-web`）**：`authStore.login` 仅写入 Token，回调页须紧接着调用 `await awaitAllSettledRequests([authStore.fetchUserInfo(), permissionStore.buildRoutes(router)])` + `permissionStore.syncExtensionProtectedRoutes(router, authStore.enabledExtensions)` ➔ `resolveAuthenticatedRedirectTarget(postLoginRedirect, permissionStore)` 跳转（任一步抛错立即回滚 `authStore.clearLocalSession(router)` 并展示内联重试/返回登录页）；
     - **VBen 端（`admin-web-vben`）**：`authStore.login` 已内置 `fetchUserInfo()` 与异常回滚，回调页仅校对 `resolveSafePostLoginPath(postLoginRedirect)` 后直接 `router.replace(safeTarget)`，交由 `guard.ts` 完成动态路由生成 `generateAccess`。

### 5.4 个人中心 `profile-tab`（`SocialProfileTab`）交互规范

- 进入页签后并发拉取 `GET /admin/ext/auth-social/bindings` 与公开渠道列表（优先读取 `authStore.loginConfig`，为空时补调 `authStore.fetchLoginConfig()`）；
- **超管跨租户观察态提示**：通过比较工作租户与当前归属租户（或结合 `useTenantStore` 观察态标识），当处于跨租户观察态时顶部展示温和提示横幅：“社交账号绑定始终归属当前登录账号所属租户，不受工作租户切换影响”；
- **渠道卡片清单**：按 `sort ASC` 渲染全部启用渠道（显示平台图标、名称、已绑定外部昵称/账号/头像/绑定时间，提供“去绑定”或“解绑”按钮）；对于“已绑定但现已停用”的历史渠道，单独归类展示并标记“渠道已停用 · 仅支持解绑”；
- **绑定与解绑**：点击“去绑定”调用 `POST /admin/ext/auth-social/authorize`（`mode: 'bind'`、`redirectUri: `${window.location.origin}/auth/social/callback``）后跳转授权页；点击“解绑”弹窗二次确认后调用 `DELETE /admin/ext/auth-social/bindings/{providerKey}` 并刷新列表。

### 5.5 双轨对称 `data-testid` 契约

| 区域 | 对称 `data-testid` 标识 |
| :--- | :--- |
| **登录页社交区与覆盖层** | `login-social-section`、`login-social-btn-<providerKey>`、`login-overlay-banner`、`login-overlay-cancel-btn` |
| **静态回调页** | `social-callback-status`、`social-callback-error`、`social-callback-back-btn` |
| **个人中心社交页签** | `profile-social-observation-hint`、`profile-social-list`、`profile-social-item-<providerKey>`、`profile-social-bind-<providerKey>`、`profile-social-unbind-<providerKey>` |

---

## 6. 验证门禁、零后门 `e2e/` 验收与裁剪回归矩阵

> 执行时机遵守仓库 [`AGENTS.md`](../../AGENTS.md) 规范：分步开发可跑受影响单测，最终合入/推送前运行全量门禁。

1. **后端单元、MockMvc 与 Cloud/ArchUnit 验收**：
   - `ateng-solid-common` & `ateng-solid-system`：`UserDeletedEvent` 发布与同事务一致性；
   - `ateng-solid-ext-auth-social-auth`：基于 OkHttp `MockWebServer` 离线验证 7 平台协议适配器接入、`SocialIdentityNormalizer`（重点覆盖微信 `unionId` 优先、钉钉固定 `""`、企微 `corpid`、OIDC `iss` 缺失拦截）、`SocialTicketStore` Lua `GETDEL` 与 Fail-Closed (`113010`)、`SocialAuthGrantHandler` 停用 `101003` 与通道隔离锁、`SocialBindPostAuthenticateHook` 禁链式绑定/主凭据失败不消费/跨租户 `113005`/抢绑 `113006`/同渠道 `113007`/同身份幂等、以及 `prod` 6 项启动期 Fail-Fast 全部精确触发；
   - `ateng-solid-ext-auth-social-storage`：H2 MySQL/PostgreSQL 双模迁移 `ext_user_social`、多租户过滤、双唯一索引并发冲突精准转译 `113006`/`113007`、`UserDeletedEvent` 自动软删联动、个人中心 `ownerTenantId` 越权隔离（观察态不受影响）；
   - `ateng-solid-bootstrap` / `ateng-solid-cloud-*`：开关关/开双态集成测试、跨壳 Dubbo 弱注入漂移 `113001`、网关双路由优先级（`/bindings/**` 走 `cloud-system` 且拦截匿名，`/authorize` & `/callback` 走 `cloud-auth` 放行）、`GatewayYamlBaselineTest`/`CloudConfigTemplatesContractTest`/`SolidSecuritySpiTest` 及升级后全套 ArchUnit 100% 通过。
2. **双轨前端 Vitest 测试**：
   - 自研端（`tests/extensions/extAuthSocialViews.spec.ts` + `extensionArchitecture.spec.ts`）与 VBen 端（`__tests__/ext-auth-social.spec.ts` + `extension-architecture.spec.ts`）：验证 `login-extra` 按配置动态显隐、`SolidLoginOverlay` 锁定多租户编码 + 账密/OTP 绑定合入 `extras` + 命中 `[113005,113006,113007]` 自动清除、`/auth/social/callback` 4 状态转换及双端 `authStore` 水合差异、`profile-tab` 合并停用渠道及观察态提示、以及核心源码零静态导入守卫。
3. **全栈零后门 `e2e/` 与 `customize.sh --mode full` 裁剪回归**：
   - 新增 `e2e/src/mocks/oidc-mock-idp.ts`（纯本地 Node RS256 OIDC Mock IdP，支持 Discovery、JWKS、PKCE `S256`、Authorization Code、RS256 `id_token` + `nonce` 与 `/userinfo`）及 `e2e/tests/e2e/ext-auth-social.spec.ts`；
   - `ext=off` 态：双端登录页无 `login-social-section`、个人中心无社交页签、直调 `/admin/ext/auth-social/**` 返回未开启/404；
   - `ext=on` 态（单体 + Cloud 三壳双态，自研 + VBen 双端）：① 浏览器残留过期 Token 访问 `/auth/social/callback` 放行验证（自研端修复联动）；② 首次扫码 `BIND_REQUIRED` ➔ `sessionStorage` 回流 `/login`（URL 无 `bindTicket`）➔ 分别使用账密与短信/邮箱 OTP（若开启）完成绑定并校验 `ext_user_social` 落库；③ 再次扫码 `LOGIN_READY` 直登成功并核验 `sys_login_log` 与 `last_login_time`；④ 跨账号抢绑触发 `113006` 阻断；⑤ 个人中心直接绑定 `mode=bind` 与解绑 `DELETE`（含超管跨租户观察态锁定 `ownerTenantId`）；⑥ 管理员软删用户触发 `UserDeletedEvent` 自动释放 `ext_user_social` 占坑后允许重建用户重绑；
   - `customize.sh --mode full` 裁剪验证：验证 `auth-social` 全剪除 / 单留 / 全选多组合下三切片、2 个 Cloud 薄桥接、双路由与白名单、YAML/Compose 围栏及双端目录零残留净除，且 `captureFoundationSnapshot` 零误报、双端构建与全套 ArchUnit 全绿。

---

## 7. 有序实施工单拆解（Tickets `T0 ~ T6`）

| 顺位 | 工单标题与归属仓 | 前置依赖 | 核心交付物与完成后准入线 |
| :---: | :--- | :---: | :--- |
| **`T0`** | **上游底座 `B50` 通用增强闭环**（外部 `atengk/ateng-boot`） | 无 | ✅ **本地联调就绪**：[`atengk/ateng-boot#1217`](https://github.com/atengk/ateng-boot/issues/1217) 已合入 `ateng-boot dev`（提交 `cb775999`）并完成本地 `1.2.2-SNAPSHOT` 刷新（合入 `main` 前仍须待 `v1.2.2` 正式发布并锁回正式版） |
| **`T1`** | **共享内核最小增量与 `api` / `storage` 切片落地**（`ateng-solid-server`） | 无 | `common` 新增 `UserDeletedEvent`、`SysUserService#deleteUsers` 同事务发布；升级 `CloudSystemArchitectureGuardTest` 与 `ArchitectureGuardTest`；新建 `ext-auth-social-api`（3 方法）与 `ext-auth-social-storage`（MySQL/PG DDL + `ExtUserSocial` + `UserDeletedEvent` 监听 + 个人中心 `/bindings/**` + H2 双模单测） |
| **`T2`** | **`ext-auth-social-auth`、Cloud 双薄桥接、网关双路由与 YAML 围栏**（`ateng-solid-server`） | `T0`、`T1` | 新建 `ext-auth-social-auth`（7 平台 `SocialIdentityNormalizer`、`SocialTicketStore`、`SocialAuthGrantHandler`、`SocialBindPostAuthenticateHook`、`/authorize` & `/callback`、`prod` 6 项 Fail-Fast、`113001~113012`）；挂载 `bootstrap` & `cloud-auth` & `cloud-system` 及 2 个 Cloud 薄桥接；更新网关双路由/白名单、`SolidSecurityWebMvcConfigurer`、脱敏参数、契约测试、[`ADR-0015`](../../ateng-solid-server/docs/adr/0015-ext-auth-social-three-slice-and-identity-architecture.md) 与 `CONTEXT.md` / `CONTEXT-MAP.md` |
| **`T3`** | **自研管理端 `login-extra` 覆盖层与社交模块**（`ateng-solid-admin-web`） | `T2` | 扩展 `login/index.vue`、`useLoginAuth.ts`、`extensions/types.ts` 支持增强 `login-extra` Props 与 `SolidLoginOverlay`；新增 `src/modules/ext-auth-social/` 与 Vitest 单测 |
| **`T4`** | **VBen 生态端 `login-extra` 覆盖层与社交模块**（`ateng-solid-admin-web-vben`） | `T2` | 扩展 `login.vue`、`use-login-auth.ts`、`extensions/types.ts` 对称支持增强 `login-extra` Props 与 `SolidLoginOverlay`；新增 `apps/web-solid/src/modules/ext-auth-social/` 与 Vitest 单测 |
| **`T5`** | **Compose 围栏与 `customize.sh` Manifest 集成及裁剪回归**（根仓 + 分发各子仓） | `T2`–`T4` | `deploy/compose/.env.example` 增加 `AUTH_SOCIAL_COMPOSE`；`extensions-manifest.mjs` 登记 `auth-social` 并运行 `workspace.sh sync-tools` 分发；跑通 `--mode full` 裁剪回归 |
| **`T6`** | **本地 RS256 OIDC Mock E2E 与模块文档逆向沉淀**（全仓） | `T5` | 落地 `e2e/src/mocks/oidc-mock-idp.ts` 与 `ext-auth-social.spec.ts` 双态双端全闭环验收；全测试全绿后按 [`documentation-specification.md`](../agents/documentation-specification.md) 补齐三切片 `README.md` 并刷新子仓/根仓 `llms.txt` |

---

## 8. 领域词汇表定稿锚点（供 `T2` 建模块时落盘 `CONTEXT.md`）

> 以下术语经 `/grill-with-docs` 双轮访谈定稿，严禁实施时回退到 `_Avoid_` 反模式词：

**社交渠道标识 (providerKey)**:
运维在扩展配置中声明的第三方渠道实例唯一键（小写，如 `github`、`wecom-main`、`oidc-keycloak`），映射底座 `appKey`，用于支持同平台多实例接入并作为 `ext_user_social` 唯一索引锚点。
_Avoid_: 将配置实例键与底层协议枚举混称，或写死每平台仅允许单实例

**社交平台类型 (providerType)**:
底层 OAuth2 / OIDC 协议适配器的强类型枚举（`WECOM`、`DINGTALK`、`FEISHU`、`WECHAT_OPEN`、`GITHUB`、`GITEE`、`OIDC`），决定协议换码报文与外部身份字段归一规则。
_Avoid_: 用平台枚举代替渠道配置键，导致无法同时接入多个 OIDC IdP

**外部身份三元组 (External Identity Tuple)**:
由 `(providerKey, externalScope, externalUserId)` 构成的同租户不可变外部身份联合键；其中 `externalScope` 按平台协议严格收敛（企微取 `corpid`、OIDC 取 `iss`、飞书取 `tenant_key`、其余固定空串 `""`），`externalUserId` 优先取跨应用不可变标识（微信开放平台优先 `unionid` 回退 `openid`）。
_Avoid_: 盲目透传可选 Scope 字段导致运维调整 Scope 后断绑，或直接以第三方可改名昵称/用户名作为唯一主键

**一次性社交票据 (Social Ticket)**:
由服务端 `SocialTicketStore` 基于 256-bit 随机熵签发并经原子 `GETDEL` 单次消费的短效凭证，严格区分为直登票据（`socialLoginTicket`，60 秒）与待绑定票据（`socialBindTicket`，10 分钟），绝不经过 URL Query 传输。
_Avoid_: 将一次性票据写入 URL 查询参数、复用同一票据同时充当登录与绑定凭证，或遇 Redis 异常降级内存

**实名核验绑定闭环 (Verified Bind Flow)**:
首次社交登录未命中绑定记录时，经 `sessionStorage` 暂存 `socialBindTicket` 并激活登录页覆盖层引导用户通过已启用的内部账号凭据（账密或 OTP）完成身份核验后，由认证后置钩子原子消费票据并建立绑定的安全闭环。
_Avoid_: 社交登录自动建号 `sys_user`、仅凭第三方未验证邮箱静默合并后台账号，或在回调页另造脱离核心认证体系的绑定旁路

**零密钥绑定视图 (Secret-Free Binding View)**:
微服务架构下 `cloud-system` 完全不持有任何 OAuth2 `clientSecret` 或渠道清单，个人中心社交绑定管理页通过并发聚合本壳绑定列表接口与认证壳登录前置能力接口实现可用渠道与历史停用渠道展示的跨壳解耦模式。
_Avoid_: 将 OAuth2 应用密钥双写复制到 `cloud-system`，或让 `cloud-system` 反向 RPC 探测 `cloud-auth` 配置
