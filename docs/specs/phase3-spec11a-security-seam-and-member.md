# 第三阶段详细实施规格 — Spec 11A：内核多端安全接缝与 C 端会员底座 (`ext-member`)

> **文档状态**：`已定稿 · B90/B91 (ateng-boot 1.2.3-SNAPSHOT) 与 C26 (ateng-cloud 1.2.1-SNAPSHOT) 已在底座 dev 闭环并完成本地验真就绪，可按 T0 ~ T6 依次推进实现（合入 main 前仍须锁回底座正式版）`（依据 [`AGENTS.md`](../../AGENTS.md) 重型任务门禁）。
>
> **上游蓝图与决策真源**：[第三阶段总蓝图](./phase3-mobile-mini-program-blueprint.md) · [`ADR-0013`（移动端小程序与 C 端双层扩展架构）](../adr/0013-mobile-mini-program-and-c-end-extension-architecture.md) · [`ADR-0002`（多租户 BIGINT 模型）](../adr/0002-multi-tenant-bigint-and-package-model.md) · [`ADR-0004`（底座零补丁演进）](../adr/0004-foundation-driven-framework-coevolution.md) · [`ADR-0005`（可插拔扩展模型）](../adr/0005-kernel-plus-pluggable-extensions.md) · [`ADR-0008`（脚手架脱壳与引用计数裁剪）](../adr/0008-scaffold-customization-and-agent-handoff.md) · [`ADR-0010`（双轨管理端架构）](../adr/0010-dual-admin-web-vben-architecture.md) · [`ADR-0028`（C 端会员底座架构决策）](../../ateng-solid-server/docs/adr/0028-ext-member-architecture.md) · [`contracts.md`](../agents/contracts.md) · [`foundation-enhancements-checklist.md`](./foundation-enhancements-checklist.md)
>
> **关联上游底座议题**：`B90`（[`atengk/ateng-boot#1285`](https://github.com/atengk/ateng-boot/issues/1285)，新建 `ateng-boot-wechat-mp`）· `B91`（[`atengk/ateng-boot#1286`](https://github.com/atengk/ateng-boot/issues/1286)，`allowAnonymousHeaderPaths`）· `C26`（[`atengk/ateng-cloud#227`](https://github.com/atengk/ateng-cloud/issues/227)，`allowHeaderPaths`）

---

## 1. 范围收敛、领域词汇表与明确非目标

### 1.1 本期交付范围（Spec 11A）

1. **共享内核与多端安全护栏最小增量接缝**：
   - `ateng-solid-common` `SolidConstants` 新增 `APP_LOGIN_TYPE = "app"`（对应请求头 `satoken-app`）与 `MP_APP_ID_HEADER_NAME = "X-Mp-App-Id"`；
   - `ateng-solid-system-api` 新增 `TenantSummaryDTO` 与 `RemoteTenantService#listAvailableTenants()`（由 `ateng-solid-system` 实现、`ateng-solid-cloud-system` `RemoteTenantDubboFacade` 1:1 透传）；
   - `ateng-solid-security` 升级 `TenantHeaderSwitchValidatorImpl`、`TenantAvailabilityInterceptor` 与 `SolidSecurityWebMvcConfigurer`，精确覆盖 `/app/**` 匿名租户校验与已登录 C 端会话租户停用 0 秒熔断（`101005`）；
   - `bootstrap`、`cloud-auth`、`cloud-system`、`cloud-gateway` 四壳统一开启原生 `sa-token.dynamic-active-timeout: true`，落地 C 端长会话（默认 `7d` / `active-timeout: -1`）与管理端严控会话（`24h` / `30m`）跨网关并存；
   - 消费底座 `B91` 与 `C26` 落地路径级匿名租户头放行（仅 `/app/**`），补齐 `cloud-gateway` 与 Nacos 三条路由及三壳操作日志脱敏键名；
   - 增量扩展 `ArchitectureGuardTest` 与 `ResultCodeSegmentTest`，守护三切片隔离、匿名注解红线与 `127000~127999` 错码段。
2. **官方可插拔扩展 `ext-member`（三切片 · 零密钥跨服 · 双态同源）**：
   - `ateng-solid-ext-member-api`：纯 Java 契约模块（`RemoteMemberService`、`RemoteMemberAuthService`、`ExtMemberResultCode`、`SolidExtMemberProperties`、`ExtMemberEnvironmentPostProcessor`），零 Web/ORM/Flyway/Dubbo 依赖；
   - `ateng-solid-ext-member-auth`：无库、无 ORM、无 `appSecret` 协议切片（装配至 `bootstrap` + `cloud-auth`），承载独立 `MemberSmsOtpStore`、`/app/auth/**` 7 个端点与 `ExtMemberAuthProdFailFastGuard`；
   - `ateng-solid-ext-member-storage`：持久层 + `ateng-boot-wechat-mp` 装配 + 个人资料 + 后台管理切片（装配至 `bootstrap` + `cloud-system`），独占双库 Flyway `ext_member`（顺位 `260`、3 张表）与确定性菜单权限种子 `66000 ~ 66999`，唯一注册 `SolidExtensionDescriptor`（`id = "member"`、`isTenantPackageGated = true`），提供 `DbWechatMpConfigProvider`、`MemberAvatarStorageHelper`、`/app/member/**` 5 个端点、`/admin/ext/member/**` 14 个端点与 `ExtMemberStorageProdFailFastGuard`。
3. **Cloud 三壳装配、双轨管理端 2 页与脚手架裁剪闭环**：
   - `cloud-auth` 新增 `ExtMemberDubboReferenceConfiguration`（仅消费 `RemoteMemberAuthService`）；`cloud-system` 对称暴露 `RemoteMemberDubboFacade` 与 `RemoteMemberAuthDubboFacade`；
   - 自研管理端 `ateng-solid-admin-web` 与 VBen 生态端 `ateng-solid-admin-web-vben` 1:1 交付 `src/modules/ext-member/`（`66100 会员管理`、`66200 终端应用配置`）；
   - `scripts/customize/extensions-manifest.mjs` 注册 `id: 'member'`（`requiresExtensions: []`）并将 `'member'` 并入 `SHARED_FOUNDATION_ASSETS['sms-mail'].owners`（`['auth-otp', 'message', 'member']`）；`deploy/compose/` 增补 `EXT:MEMBER_COMPOSE` 围栏变量。

### 1.2 统一领域词汇表（下游模块 `CONTEXT.md` 真源）

- **会员（Member / `ext_member_user`）**：面向外部消费端（小程序、H5 及未来原生 App）的租户内独立消费者档案，与内部管理端员工账号彻底物理隔离。_避免混用_：用户、客户、后台账号。
- **后台用户（Admin User / `sys_user`）**：仅归属内部管理端 `/admin/**` 的操作员主体，与会员不存在同表混存或会话互通关系。_避免混用_：会员、前台用户。
- **渠道身份（Member Identity / `ext_member_identity`）**：会员在特定外部终端渠道与应用（`channel_type` + `app_id`）下的开放标识绑定记录（如微信 `open_id`、`union_id`），无软删语义且不持久化临时会话密钥。_避免混用_：第三方账号、授权 Token。
- **终端应用（Member Client / `ext_member_client`）**：托管于数据库中的外部客户端应用配置（如微信小程序 `app_id` 与严格加密的 `app_secret`），承担租户路由锚点与渠道凭据隔离职责。_避免混用_：租户配置、开放平台应用。
- **独立小程序态（`STANDALONE`）**：`platform_shared = 0` 的租户专属终端应用；请求携带的 `X-Mp-App-Id` 强制锁定归属租户，拒绝跨租户访问。_避免混用_：私有应用、专属通道。
- **平台聚合态（`PLATFORM_AGGREGATED`）**：仅平台租户（`tenant_id = 0`）显式开启 `platform_shared = 1` 的聚合入口终端应用；允许配合有效 `X-Tenant-Id` 以平台凭证代为完成微信换码，但生成的会员与身份绑定仍严格落入目标商家租户。_避免混用_：全局会员池、共享会员。
- **无感多租户解析**：C 端在单租户下静默归属 `"0"`，在多租户下通过小程序 `AppID` 映射、场景码或受控门店选择器解析 `X-Tenant-Id`，全程不向消费者暴露管理后台式 `tenant_code` 文本输入框。
- **冲突拒绝不合并原则**：已建档会员在自助绑定或更换手机号时，若目标手机号已归属同租户其他会员，系统直接拒绝并返回冲突错误码，严禁在后台静默合并两个既有会员实体。

### 1.3 明确非目标（Out of Scope）

1. **不在本规格内创建 `ateng-solid-mp` 子仓或实现 `ext-mall` 商城业务**：`ext-mall` 归属下游 `Spec 11B`，`ateng-solid-mp` 建仓与页面开发归属 `Spec 11C`，全栈手机视口 E2E 与脱壳适配器归属 `Spec 11D`。
2. **不做 C 端自助注销账号**：暂不开放会员自主注销与数据擦除流程，避免提前耦合后续订单与售后保留期策略。
3. **禁止后台手工新建或删除会员**：会员档案仅允许由 C 端认证链路产生；后台仅支持查询、编辑备注、启停与强退离线。
4. **C 端认证流量不污染后台审计表**：C 端登录、换码与登出仅更新 `ext_member_user.last_login_time` / `last_login_ip` 并输出脱敏结构化日志，**严禁写入 `sys_login_log`**；仅 `/admin/ext/member/**` 后台运营动作挂载 `@OperateLog`。
5. **严禁落盘或打印微信 `session_key`**：`code2Session` 返回的 `session_key` 仅允许在当次内存链路瞬时使用，禁止入库、入缓存、入响应体或入日志。
6. **严禁修改外部底座源码与相互依赖扩展模块**：严禁直接改动 `ateng-boot`/`ateng-cloud`/`ateng-ui`；`ext-member` 严禁编译依赖 `ext-auth-otp`、`ext-message`、`ext-file`、`ext-pay` 或 `system` 实现。

---

## 2. 共享内核与多端安全护栏最小增量接缝

### 2.1 `ateng-solid-common` 常量增补

在 `io.github.atengk.solid.common.constant.SolidConstants` 中新增：

```java
/** C 端消费端多账号登录体系标识（对应请求头 satoken-app） */
public static final String APP_LOGIN_TYPE = "app";

/** 微信小程序客户端应用标识请求头名称 */
public static final String MP_APP_ID_HEADER_NAME = "X-Mp-App-Id";
```

### 2.2 `ateng-solid-system-api` / `system` / `cloud-system` 最小增量

1. 在 `io.github.atengk.solid.system.api.dto` 新增可序列化轻量摘要 `TenantSummaryDTO`（**仅含 `tenantId`、`tenantCode`、`tenantName` 三字段**，严禁携带套餐 ID、过期时间或启停状态）：
   ```java
   public record TenantSummaryDTO(Long tenantId, String tenantCode, String tenantName)
           implements Serializable {}
   ```
2. 在 `RemoteTenantService` 新增：
   ```java
   /**
    * 查询当前所有有效可用租户最小公开摘要列表（按 tenantId 升序，无匹配返回空列表）。
    */
   List<TenantSummaryDTO> listAvailableTenants();
   ```
3. `ateng-solid-system` `RemoteTenantServiceImpl` 在无租户拦截视图下查询 `status = 0`、`deleted = 0` 且未过期的租户投影为 `TenantSummaryDTO`；`ateng-solid-cloud-system` `RemoteTenantDubboFacade` 1:1 委托透传。

### 2.3 `ateng-solid-security` 两处精准安全升级

1. **`TenantHeaderSwitchValidatorImpl#validate(targetTenantId, currentTenantId, loginType, anonymous)`**：
   - 当 `anonymous == true` 时：
     - 仅当 `SolidConstants.APP_LOGIN_TYPE.equals(loginType)` 允许进入匿名校验分支；管理端（`"admin"`）与其他未授权体系继续硬拒绝抛出 `100002`（`CommonBizResultCode.INVALID_TENANT_SWITCH`），保证管理端行为零回归；
     - 在 `app` 匿名分支内：校验 `targetTenantId` 非空且为非负 `Long`；多租户关闭时仅放行 `0L`；多租户开启时调用 `remoteTenantService.isTenantAvailable(tenantId)`；任一校验失败统一抛出 **`101005`**（`SolidConstants.TENANT_UNAVAILABLE_CODE`，与已登录会员熔断口径一致）。
   - 当 `anonymous == false` 时：维持原有平台超管受控切租户校验与 `100002` 报错语义不变（且 `ext-member` 会员永不具备 `super_admin` 角色，`SolidUserRolePermissionLoader` 已对非 `"admin"` 体系返回空角色权限集）。
2. **`TenantAvailabilityInterceptor` 与 `SolidSecurityWebMvcConfigurer`**：
   - `SolidSecurityWebMvcConfigurer#addInterceptors` 将拦截模式扩展为 `/admin/**` 与 `/app/**`，并在排除列表增补匿名认证端点：
     - `/app/auth/boot-config`
     - `/app/auth/tenants`
     - `/app/auth/wx-mp/login`
     - `/app/auth/sms/send`
     - `/app/auth/sms/login`
     - `/app/auth/mock/login`
     - `/app/auth/logout`
   - `TenantAvailabilityInterceptor#preHandle` 根据请求路径（优先 `ServletPath`/`LookupPath`）解析目标体系：`/app/**` 使用 `SolidConstants.APP_LOGIN_TYPE`，其余使用 `SolidConstants.ADMIN_LOGIN_TYPE`；
   - 若对应体系已登录且归属租户非平台租户 `"0"`，实时核查多租户开关与 `remoteTenantService.isTenantAvailable(tenantId)`；不可用时立即调用 `LoginHelper.logout(targetLoginType)` 并抛出 `101005`；
   - **停用租户不反扫全量会员**：管理端停用或删除租户时，`SysTenantService` 维持仅强退 `sys_user` 会话，不反向扫描百万级 `ext_member_user` 表；在途 C 端会员请求依靠该拦截器在 0 秒内熔断失效并清理 `satoken-app`。

### 2.4 C 端长会话跨网关一致性方案（零底座改动）

`sa-token-core:1.46.0` 的 `StpLogic#getTokenUseActiveTimeout` 仅在 **`sa-token.dynamic-active-timeout = true`** 时才会读取单个 Token 写入的覆盖 `activeTimeout`，否则会静默退回全局 `active-timeout: 30m`。为此采用纯配置零补丁方案：

1. 在 `ateng-solid-bootstrap`、`ateng-solid-cloud-auth`、`ateng-solid-cloud-system` 与 `ateng-solid-cloud-gateway` 四壳 `application.yml` 统一显式开启：
   ```yaml
   sa-token:
     dynamic-active-timeout: true
   ```
2. 管理端登录（`/admin/**`）不覆盖单 Token 时长，继续默认执行全局 `timeout: 24h` / `active-timeout: 30m` 严控策略；
3. `ext-member-auth` 签发 `satoken-app` 会话时通过 `SaLoginParameter` 显式写入独立 C 端生命周期（默认 `timeout = 7d`、`activeTimeout = -1` 永不因静默冻结，均通过 `SolidExtMemberProperties` 可配置）；
4. 同一会员允许在小程序（`WECHAT_MP`）、H5（`H5`）与 Mock（`MOCK`）间按 `deviceType` 多端并发登录；后台停用或强退单个会员时，调用 `LoginHelper.kickoutByLoginType(SolidConstants.APP_LOGIN_TYPE, compositeLoginId)` 一次性踢除该会员全部 `app` 设备会话。

### 2.5 四壳路径级匿名租户放行、网关路由与脱敏配置

所有配置均以 `# === EXT:MEMBER_CFG:START/END ===` 围栏包裹，确保裁剪引擎可无残留剥离：

1. **`bootstrap`、`cloud-auth`、`cloud-system` `application.yml`（消费 `B91`）**：
   - `ateng.boot.satoken.tenant.allow-anonymous-header: false`（保持全局 Fail-Closed）；
   - `ateng.boot.satoken.tenant.allow-anonymous-header-paths`: `["/app/**"]`；
   - `ateng.boot.satoken.interceptor.login-type-routes.app`: `["/app/**"]`；
   - `ateng.boot.web.operate-log.default-exclude-params` 追加：`jsCode`、`phoneCode`、`sessionKey`、`secretConfigJson`（与既有 `appSecret`、`phone`、`code`、`verifyCode` 共同脱敏）。
2. **`cloud-gateway` `application.yml` 与 `deploy/nacos/gateway-routes.json`（消费 `C26`）**：
   - `ateng.cloud.gateway.tenant.allow-header: false`（保持全局 Fail-Closed）；
   - `ateng.cloud.gateway.tenant.allow-header-paths`: `["/app/**"]`；
   - `ateng.cloud.gateway.security.login-type-mappings.app`: `["/app/**"]`；
   - `ateng.cloud.gateway.security.exclude-paths` 追加（**严禁将 `/app/auth/logout` 或 `/app/member/**` 放入 `exclude-paths`**）：
     - `/app/auth/boot-config`
     - `/app/auth/tenants`
     - `/app/auth/wx-mp/login`
     - `/app/auth/sms/send`
     - `/app/auth/sms/login`
     - `/app/auth/mock/login`
   - 新增 3 条对称路由（同步写入 `cloud-gateway/application.yml` 与 `deploy/nacos/gateway-routes.json`）：

| 路由 ID | 目标服务 | 断言路径 | `order` | 响应超时 | 说明 |
| :--- | :--- | :--- | :---: | :---: | :--- |
| `solid-ext-member-app-auth` | `lb://ateng-solid-cloud-auth` | `/app/auth/**` | `0` | 默认 `10s` | C 端认证入口（`cloud-auth` 零 DB 零密钥） |
| `solid-ext-member-app` | `lb://ateng-solid-cloud-system` | `/app/member/**` | `0` | `30000` | 已登录会员个人资料、绑号与头像上传 |
| `solid-ext-member-admin` | `lb://ateng-solid-cloud-system` | `/admin/ext/member/**` | `0` | `30000` | 后台会员管理、应用探活与实时小程序码 |

### 2.6 ArchUnit 与号段守卫增量

1. `ArchitectureGuardTest` 新增规则：
   - `io.github.atengk.solid.ext.member.api..` 零 Web/ORM/Flyway/Dubbo 依赖，全部 DTO/Command 实现 `Serializable`；
   - `io.github.atengk.solid.ext.member.auth..` 零持久层/ORM/Flyway/`ateng-boot-wechat-mp` 依赖；
   - `io.github.atengk.solid.ext.member.storage..` 核心包（`service`/`support`/`guard`/`provider`/`autoconfigure`/`env`）零 `jakarta.servlet` 依赖；
   - `/app/member/**` 与 `/admin/ext/member/**` 控制器方法严禁标注 `@Anonymous`；`/app/auth/**` 全部方法须显式标注 `@Anonymous` 或 `@SaCheckLogin`。
2. `ResultCodeSegmentTest` 纳管 `ExtMemberResultCode` 独占号段 `127000 ~ 127999`（严禁与底座 `ateng-boot-wechat-mp` `70001 ~ 70999` 或其他扩展冲突）。

---

## 3. 三切片模块架构、配置体系、环境推导与错误码明细

```mermaid
flowchart LR
    subgraph AuthShell["bootstrap / cloud-auth (:28101 · 零 DB 零密钥)"]
        AUTH_CTRL["MemberAuthController\n/app/auth/**"]
        OTP_STORE["MemberSmsOtpStore\nRedis Lua / 有界内存"]
        AUTH_GUARD["ExtMemberAuthProdFailFastGuard"]
    end

    subgraph SysShell["bootstrap / cloud-system (:28102 · 持库托管密钥)"]
        STO_SVC["RemoteMemberAuthServiceImpl\nRemoteMemberServiceImpl"]
        WX_PROV["DbWechatMpConfigProvider\nWechatMpTemplate (B90)"]
        AVATAR["MemberAvatarStorageHelper\n独立 2MB 魔数守卫"]
        APP_CTRL["MemberProfileController\n/app/member/**"]
        ADM_CTRL["MemberAdminController\nMemberClientAdminController\n/admin/ext/member/**"]
        STO_GUARD["ExtMemberStorageProdFailFastGuard"]
        FACADE["RemoteMemberDubboFacade\nRemoteMemberAuthDubboFacade"]
    end

    subgraph ApiContract["ateng-solid-ext-member-api (纯 Java 契约)"]
        R_AUTH["RemoteMemberAuthService"]
        R_MEM["RemoteMemberService"]
        PROPS["SolidExtMemberProperties\nExtMemberResultCode (127xxx)"]
        EPP["ExtMemberEnvironmentPostProcessor"]
    end

    AUTH_CTRL --> OTP_STORE
    AUTH_CTRL -->|"进程内 / Dubbo"| R_AUTH
    FACADE --> STO_SVC
    STO_SVC --> WX_PROV
    APP_CTRL --> AVATAR
    APP_CTRL --> STO_SVC
    ADM_CTRL --> STO_SVC
    ADM_CTRL --> WX_PROV
    STO_SVC -.->|"实现"| R_MEM
    STO_SVC -.->|"实现"| R_AUTH
```

### 3.1 `ateng-solid-ext-member-api`（纯 Java 契约切片）

- **模块边界**：仅依赖 `ateng-solid-common`、Spring Boot 配置元数据与 Jakarta Validation；零 Spring Web、ORM、Flyway、Dubbo、`ateng-boot-wechat-mp` 依赖。
- **核心远程接口（严禁暴露 `Result<T>` 或持久层 Entity）**：
  1. `RemoteMemberService`（供 `ext-mall` 及后续业务域只读消费）：
     - `MemberSummaryDTO getMemberById(Long tenantId, Long memberId)`
     - `List<MemberSummaryDTO> listMembersByIds(Long tenantId, Collection<Long> memberIds)`（批量查询防 N+1，空入参返 `[]`）
     - `String findMemberOpenId(Long tenantId, Long memberId, String channelType, String appId)`（供下游微信 `JSAPI` 支付提取当前会员 `openId`）
     - `List<MemberIdentityDTO> listMemberIdentities(Long tenantId, Long memberId)`
  2. `RemoteMemberAuthService`（供 `ext-member-auth` 经进程内或 Dubbo 调用，隔离 `appSecret` 与 `session_key`）：
     - `MemberBootConfigDTO resolveBootConfig(ResolveMemberBootConfigCommand command)`
     - `MemberLoginResultDTO loginByWechatMp(WechatMpLoginCommand command)`
     - `MemberLoginResultDTO loginOrRegisterBySms(SmsMemberLoginCommand command)`
     - `boolean isPhoneDisabled(Long tenantId, String phone)`（供发码前拦截已停用会员）
     - `MemberLoginResultDTO loginByMock(MockMemberLoginCommand command)`
- **配置属性 `SolidExtMemberProperties`（前缀 `ateng.solid.ext.member`）**：

| 配置键 | 类型 | 默认值 | 说明 |
| :--- | :--- | :--- | :--- |
| `enabled` | `boolean` | `false` | 扩展总开关（`${SOLID_EXT_MEMBER_ENABLED:false}`） |
| `mock-login-enabled` | `boolean` | `false` | 非生产 Mock 登录开关（`${SOLID_EXT_MEMBER_MOCK_LOGIN_ENABLED:false}`） |
| `allow-mock-in-prod` | `boolean` | `false` | 生产 Mock 熔断开关，须永久为 `false`（`${SOLID_EXT_MEMBER_ALLOW_MOCK_IN_PROD:false}`） |
| `allow-public-tenant-list` | `boolean` | `false` | 是否开放匿名租户门店清单 `GET /app/auth/tenants`（默认防 SaaS 客户枚举） |
| `token-timeout` | `Duration` | `7d` | C 端 `satoken-app` 令牌绝对有效期 |
| `active-timeout` | `Duration` | `-1s`（逻辑 `-1`） | C 端令牌静默冻结时间（默认 `-1` 不因静默冻结） |
| `sms.enabled` | `boolean` | `false` | C 端短信验证码登录与绑号通道开关 |
| `sms.channel` | `String` | `""` | 指定 `ateng-boot-sms` 渠道别名，留空回落默认渠道 |
| `sms.template-id` | `String` | `""` | 短信平台模板编码 |
| `sms.code-param-name` | `String` | `"code"` | 模板验证码参数名 |
| `sms.expire-minutes-param-name` | `String` | `""` | 可选过期分钟数参数名 |
| `sms.code-length` | `int` | `6` | 验证码位数 |
| `sms.expire-seconds` | `int` | `300` | 验证码有效秒数 |
| `sms.resend-cooldown-seconds` | `int` | `60` | 同号同场景重发冷却秒数 |
| `sms.max-verify-attempts` | `int` | `5` | 单码最大试错次数 |
| `sms.dev-log-only` | `boolean` | `false` | 仅非生产允许本地日志模拟发信（`prod` 强熔断） |
| `sms.rate-limit.*` | 嵌套对象 | 小时 `5`/日 `10`/IP 小时 `30`/IP 日 `100` | 水位对齐 `ext-auth-otp` |
| `sms.in-memory-max-entries` | `int` | `10000` | 无 Redis 降级有界内存容量 |
| `avatar.max-size-bytes` | `long` | `2097152` | 会员头像大小上限（固定 `2MB` 默认） |

- **`ExtMemberEnvironmentPostProcessor`（双底座安全联动与关键前缀约束）**：
  - **`ateng-boot-wechat-mp` 点分前缀与 `matchIfMissing = true` 防护**：经源码字节码验真，`WechatMpProperties` 绑定前缀为 **`ateng.boot.wechat.mp`**（点分非连字符），且 `AtengWechatMpAutoConfiguration` 的 `@ConditionalOnProperty` 为 **`matchIfMissing = true`**。因此处理器必须向独立低优先级默认属性源 `atengSolidExtMemberWechatDefaults` 显式写入：
    - `ateng.boot.wechat.mp.enabled = <memberEnabled>`（确保关闭 `ext-member` 时不误装微信客户端与 Redis 监听）
    - `ateng.boot.wechat.mp.fallback-to-default = false`（严禁未知应用静默回落默认凭证）
    - `ateng.boot.wechat.mp.token.key-prefix = ${SOLID_REDIS_KEY_PREFIX:solid:}wechat:mp:`（隔离环境 Redis 键空间）
  - **三方对称短信底座布尔 OR 推导**：同步参与共享默认属性源 `atengSolidSharedMessagingDefaults`（`ORDER = Ordered.LOWEST_PRECEDENCE - 18`，紧随 `ExtMessageEnvironmentPostProcessor` 之后），同时在 `ExtAuthOtpEnvironmentPostProcessor` 与 `ExtMessageEnvironmentPostProcessor` 增补纯字符串键 `ateng.solid.ext.member.enabled` 与 `ateng.solid.ext.member.sms.enabled` 的布尔 OR 运算，保障三扩展任意单裁/组合时 `ateng.boot.sms.enabled` 均正确推导且扩展间零编译依赖。

### 3.2 `ateng-solid-ext-member-auth`（无库无密钥协议切片）

- **装配位置**：`bootstrap` 单体壳与 `ateng-solid-cloud-auth` 微服务壳（Cloud 下新增 `ExtMemberDubboReferenceConfiguration`，采用 `@Bean @DubboReference(check = false, timeout = 3000, retries = 0)` 工厂方法注入 `RemoteMemberAuthService`，严禁字段注入）。
- **独立 `MemberSmsOtpStore` 与无反向 RPC 核销边界**：不依赖 `ext-auth-otp`，遵循 `ArchitectureGuardTest` 规则 2（`ext..api..` 禁止引入 `org.springframework.data.redis..` 等框架依赖）：
  - `ext-member-api` 仅放置纯 Java 接口 `MemberSmsOtpStore`、场景枚举 `MemberSmsScene`（`LOGIN` / `BIND_PHONE`）与纯 JDK 键规范工具 `MemberSmsKeys`（键空间 `member:sms:{scene}:{tenantId}:{phone}`，零 Redis 依赖）；
  - `ext-member-auth` 实现完整 `RedisMemberSmsOtpStore`（Redis Lua 原子状态机）与 `InMemoryMemberSmsOtpStore`（有界内存降级），负责发送与登录校验（`60s` 冷却 + 手机号/IP 小时及日频控，验证失败达 `max-verify-attempts` 自动作废，核销成功原子删除，不强制要求前置图形验证码）；
  - `ext-member-storage` 承载 `POST /app/member/bind-phone` 时：单体态直接复用容器内 `ext-member-auth` 注册的同一 `MemberSmsOtpStore` Bean（内存降级也完全共享）；Cloud 态下 `ext-member-storage` 通过 `@ConditionalOnMissingBean(MemberSmsOtpStore.class)` 注册基于相同 `MemberSmsKeys` 规范的只读核销实现直接操作共享 Redis，彻底消除 `cloud-system ➔ cloud-auth` 反向 RPC。
- **控制器与守卫**：`MemberAuthController`（`/app/auth/**` 7 端点）与 `ExtMemberAuthProdFailFastGuard`（生产熔断检查见第 5.4 节）。

### 3.3 `ateng-solid-ext-member-storage`（持久层 + 微信协议 + 管理台）

- **装配位置**：`bootstrap` 单体壳与 `ateng-solid-cloud-system` 微服务壳（Cloud 下新增 `RemoteMemberDubboFacade` 与 `RemoteMemberAuthDubboFacade`，1:1 满足 `CloudSystemArchitectureGuardTest` 规则 4）。
- **单源描述符**：仅在本模块注册 `SolidExtensionDescriptor` Bean（`getExtensionId() = "member"`、`exposeBeforeLogin() = false`、`isMonolithOnlyForFrontend() = false`、`isTenantPackageGated() = true`），防止单体壳同时装配 `auth` 与 `storage` 时触发重复扩展 ID 启动报错。
- **动态微信配置提供器 `DbWechatMpConfigProvider`**：
  - 实现 `WechatMpConfigProvider`（`findByKey` / `findByAppId` / `evict` / `evictAll`）；
  - 逻辑应用键规范：`**extmember_t{tenantId}_{appId}**`（因 `ateng-boot-wechat-mp` 的 `WechatMpAppConfig` 禁止 `appKey` 含冒号 `:`，故以纯数字 `tenantId` + 首个下划线无歧义分隔）；
  - 仅加载 `channel_type = 'WECHAT_MP'` 且未删除记录；跨租户读取严格通过 `TenantContextHolder.runWithoutTenant` 按 `(channel_type, app_id)` 全局唯一检索；
  - 新增/编辑/启停/删除事务提交后（`afterCommit`），调用 `WechatMpTemplate#evictConfig(appKey, true)` 自动清空 `stable_token` 并通过底座 `WechatMpConfigEvictBroadcaster` 广播全集群节点热驱逐。
- **独立头像存储 `MemberAvatarStorageHelper`**：
  - 复刻 `AvatarStorageHelper` 独立 `StorageGuard` 范式，与全局附件守卫彻底解耦（零依赖 `ext-file` 与 `system` 实现）；
  - 仅放行 `jpg` / `jpeg` / `png` / `webp` 扩展名与严格二进制魔数校验，上限 `2MB`；
  - 对象键统一落私有路径 **`member-avatar/{tenantId}/{memberId}/{uuid}.{ext}`**，写库失败反向补偿删新对象，写库提交后异步删旧对象（跳过 `http://` / `https://` 外链）；
  - 读侧统一签发 2 小时 `inline` 预签名地址（存储未启用或异常时优雅降级返回对象键，外链直通）。
- **跨扩展弱感知**：`resolveBootConfig` 中的 `mallEnabled` 通过 `ObjectProvider<RemoteExtensionService>` 与容器扩展描述符探测计算目标租户是否启用并被套餐授权 `mall` 扩展，零依赖 `ext-mall`。

### 3.4 独占错误码明细（`ExtMemberResultCode`，号段 `127000 ~ 127999`）

| 错码 | 枚举常量 | 默认提示文案 | 典型触发场景 |
| :---: | :--- | :--- | :--- |
| `127001` | `MEMBER_NOT_FOUND` | 会员档案不存在 | 后台查询/启停/强退或 C 端读取已删会员 |
| `127002` | `MEMBER_DISABLED` | 会员账号已被停用，请联系客服处理 | 停用会员尝试微信/短信/Mock 登录、发登录短信码或调用受保护接口 |
| `127003` | `PHONE_ALREADY_BOUND` | 该手机号已被当前门店其他会员绑定 | 自助绑号/换绑命中同租户其他会员（拒绝自动合并） |
| `127004` | `PHONE_INVALID` | 手机号格式不合法 | 短信发码/登录/绑号传入非法手机号 |
| `127005` | `CLIENT_NOT_FOUND` | 终端应用配置不存在 | 管理台操作或 `X-Mp-App-Id` 未登记（绝不静默回退 `"0"`） |
| `127006` | `CLIENT_DISABLED` | 终端应用已停用 | 停用小程序尝试获取 `boot-config` 或登录换码 |
| `127007` | `CLIENT_APP_ID_DUPLICATE` | 该渠道下的 AppID 已存在 | 新建终端应用撞全局 `(channel_type, app_id, deleted)` 唯一键 |
| `127008` | `CLIENT_TENANT_MISMATCH` | 当前小程序与目标门店租户不匹配 | 独立小程序态（`platform_shared = 0`）携带了不一致的 `X-Tenant-Id` |
| `127009` | `CLIENT_PLATFORM_SHARED_FORBIDDEN` | 仅平台租户允许开启跨租户共享 | 非 `tenant_id = 0` 尝试设置 `platform_shared = 1` |
| `127010` | `CLIENT_HAS_IDENTITIES` | 该终端应用已绑定会员身份，禁止删除，请改为停用 | 删除已被 `ext_member_identity` 引用的终端应用 |
| `127011` | `CLIENT_SECRET_REQUIRED` | 新建终端应用必须填写密钥配置 | 新增 `WECHAT_MP` 应用未提供 `appSecret` |
| `127012` | `CLIENT_CONFIG_INVALID` | 终端应用配置不合法 | 非法渠道类型、空 JSON 或非法 `appSecret` 格式 |
| `127013` | `WECHAT_LOGIN_FAILED` | 微信小程序登录凭证校验失败 | `code2Session` 失败（映射底座 `70006`） |
| `127014` | `WECHAT_PHONE_FAILED` | 微信手机号获取失败或校验未通过 | `getPhoneNumber` 失败或水印 `appid` 不匹配（映射底座 `70007`） |
| `127015` | `WECHAT_API_FAILED` | 微信开放接口调用失败，请稍后重试 | `stable_token`、探活或其他底座 `70005`/`70010`/`70011`/`70012` 映射 |
| `127016` | `WECHAT_QRCODE_FAILED` | 微信小程序码生成失败 | `getUnlimitedQrCode` 失败或超 `2MB` 上限（映射底座 `70008`） |
| `127017` | `SMS_CHANNEL_DISABLED` | 短信验证通道未启用 | `sms.enabled = false` 时调用短信发码/登录/绑号 |
| `127018` | `SMS_CODE_INVALID` | 短信验证码错误或已过期 | 验证码不存在、过期、错误或超过试错上限作废 |
| `127019` | `SMS_RATE_LIMITED` | 验证码发送过于频繁，请稍后重试 | 触发 `60s` 冷却或手机号/IP 小时/日上限 |
| `127020` | `SMS_SEND_FAILED` | 短信验证码发送失败，请稍后重试 | `SmsTemplate` 缺失或上游发信异常 |
| `127021` | `MOCK_LOGIN_DISABLED` | 模拟登录未启用或当前环境禁止使用 | 非生产未开启或生产强制熔断拦截 |
| `127022` | `PUBLIC_TENANT_LIST_DISABLED` | 公开门店列表查询未启用 | `allow-public-tenant-list = false` 时请求 `GET /app/auth/tenants` |
| `127023` | `EXTENSION_NOT_GRANTED` | 当前门店未开通会员服务 | 多租户开启且目标租户套餐未授权 `member` 扩展 |

---

## 4. 数据建模、双库 Flyway 迁移与确定性种子（顺位 `260`）

- 迁移位置：`ateng-solid-ext-member-storage/src/main/resources/db/migration/ext_member/{mysql,postgresql}/V1.0.0__ext_member_init.sql`
- 注册参数：`ExtensionFlywayConventions.moduleName("member")`（`ext_member`）、历史表 `flyway_schema_history_ext_member`、顺位 `order = 260`。
- 全表携带 `tenant_id BIGINT NOT NULL DEFAULT 0`；全部索引携带表简名前缀（兼容 H2 全局索引作用域）；开关列统一 `TINYINT`（MySQL）/ `SMALLINT`（PostgreSQL）并映射 Java `Integer`。

### 4.1 MySQL 8.x 建表脚本（`mysql/V1.0.0__ext_member_init.sql` 核心表）

```sql
CREATE TABLE IF NOT EXISTS ext_member_user (
    id               BIGINT       NOT NULL COMMENT '主键ID（雪花ID）',
    tenant_id        BIGINT       NOT NULL DEFAULT 0 COMMENT '所属租户ID',
    member_no        VARCHAR(64)  NOT NULL COMMENT '会员编号（M+雪花ID，全局唯一）',
    phone            VARCHAR(128) NULL COMMENT '手机号（DeterministicEncryptTypeHandler 确定性密文）',
    nickname         VARCHAR(64)  NOT NULL COMMENT '会员昵称',
    avatar_url       VARCHAR(512) NULL COMMENT '头像相对对象键或外部HTTPS直链',
    gender           TINYINT      NOT NULL DEFAULT 2 COMMENT '性别（0男 1女 2未知）',
    status           TINYINT      NOT NULL DEFAULT 0 COMMENT '状态（0正常 1停用）',
    register_channel VARCHAR(32)  NOT NULL COMMENT '注册渠道（WECHAT_MP / SMS / MOCK）',
    last_login_time  DATETIME     NULL COMMENT '最近登录时间',
    last_login_ip    VARCHAR(64)  NULL COMMENT '最近登录IP',
    remark           VARCHAR(500) NULL COMMENT '后台客服备注',
    create_by        VARCHAR(64)  NOT NULL DEFAULT 'SYSTEM' COMMENT '创建人',
    create_time      DATETIME     NOT NULL COMMENT '创建时间',
    update_by        VARCHAR(64)  NOT NULL DEFAULT 'SYSTEM' COMMENT '更新人',
    update_time      DATETIME     NOT NULL COMMENT '更新时间',
    deleted          BIGINT       NOT NULL DEFAULT 0 COMMENT '逻辑删除标识',
    PRIMARY KEY (id),
    UNIQUE KEY uk_ext_mem_user_no (member_no),
    UNIQUE KEY uk_ext_mem_user_phone_del (tenant_id, phone, deleted),
    KEY idx_ext_mem_user_tenant_status (tenant_id, status, create_time)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='C端会员主表（与sys_user物理隔离）';

CREATE TABLE IF NOT EXISTS ext_member_identity (
    id              BIGINT       NOT NULL COMMENT '主键ID（雪花ID）',
    tenant_id       BIGINT       NOT NULL DEFAULT 0 COMMENT '所属租户ID',
    member_id       BIGINT       NOT NULL COMMENT '关联ext_member_user.id',
    channel_type    VARCHAR(32)  NOT NULL COMMENT '渠道类型（WECHAT_MP / WECHAT_APP / APPLE / ALIPAY_MP）',
    app_id          VARCHAR(64)  NOT NULL COMMENT '外部客户端AppID',
    open_id         VARCHAR(128) NOT NULL COMMENT '渠道应用下唯一OpenID',
    union_id        VARCHAR(128) NULL COMMENT '跨应用联合UnionID',
    bound_time      DATETIME     NOT NULL COMMENT '首次绑定时间',
    last_login_time DATETIME     NULL COMMENT '最近经该身份登录时间',
    create_by       VARCHAR(64)  NOT NULL DEFAULT 'SYSTEM' COMMENT '创建人',
    create_time     DATETIME     NOT NULL COMMENT '创建时间',
    update_by       VARCHAR(64)  NOT NULL DEFAULT 'SYSTEM' COMMENT '更新人',
    update_time     DATETIME     NOT NULL COMMENT '更新时间',
    PRIMARY KEY (id),
    UNIQUE KEY uk_ext_mem_id_open (tenant_id, channel_type, app_id, open_id),
    KEY idx_ext_mem_id_member (tenant_id, member_id),
    KEY idx_ext_mem_id_union (tenant_id, union_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='C端会员渠道身份绑定表（无软删物理表，禁存session_key）';

CREATE TABLE IF NOT EXISTS ext_member_client (
    id                 BIGINT       NOT NULL COMMENT '主键ID（雪花ID）',
    tenant_id          BIGINT       NOT NULL DEFAULT 0 COMMENT '所属租户ID',
    channel_type       VARCHAR(32)  NOT NULL COMMENT '渠道类型（首期 WECHAT_MP，创建后不可变）',
    client_name        VARCHAR(120) NOT NULL COMMENT '终端应用显示名称',
    app_id             VARCHAR(64)  NOT NULL COMMENT '外部应用AppID（创建后不可变，全局未删唯一）',
    public_config_json TEXT         NOT NULL COMMENT '非敏感公开配置JSON（预留扩展参数）',
    secret_config_json TEXT         NOT NULL COMMENT '严格加密密钥配置JSON（含appSecret，永不明文出网）',
    secret_masked      VARCHAR(64)  NULL COMMENT '不可逆脱敏密钥快照（如 ab12****ef89）',
    platform_shared    TINYINT      NOT NULL DEFAULT 0 COMMENT '是否平台聚合共享（0否 1是，仅tenant_id=0允许设为1）',
    is_default         TINYINT      NOT NULL DEFAULT 0 COMMENT '是否租户内同渠道默认应用（0否 1是）',
    status             TINYINT      NOT NULL DEFAULT 0 COMMENT '状态（0启用 1停用）',
    remark             VARCHAR(500) NULL COMMENT '备注说明',
    version            INT          NOT NULL DEFAULT 0 COMMENT '乐观锁版本号',
    create_by          VARCHAR(64)  NOT NULL DEFAULT 'SYSTEM' COMMENT '创建人',
    create_time        DATETIME     NOT NULL COMMENT '创建时间',
    update_by          VARCHAR(64)  NOT NULL DEFAULT 'SYSTEM' COMMENT '更新人',
    update_time        DATETIME     NOT NULL COMMENT '更新时间',
    deleted            BIGINT       NOT NULL DEFAULT 0 COMMENT '逻辑删除标识（存在关联身份绑定禁止删除）',
    PRIMARY KEY (id),
    UNIQUE KEY uk_ext_mem_cli_ch_app_del (channel_type, app_id, deleted),
    KEY idx_ext_mem_cli_tenant_ch (tenant_id, channel_type, status, is_default)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='C端外部终端应用配置表';
```

> **PostgreSQL 15+ 对称建表说明**：`postgresql/V1.0.0__ext_member_init.sql` 保持列名、索引名、约束完全对称，`TINYINT` 替换为 `SMALLINT`、`DATETIME` 替换为 `TIMESTAMP`、列注释采用 `COMMENT ON COLUMN`。**关键索引行为提醒**：MySQL 与 PostgreSQL 唯一索引均允许多行 `phone IS NULL`，确保纯 `wx.login` 未绑手机号会员不会触发 `uk_ext_mem_user_phone_del` 冲突（H2 `MODE=MySQL` 与 `MODE=PostgreSQL` 单测必须实证多条 `phone = NULL` 并发插入）。

> **实体继承约束**：`ext_member_user` 继承 `BaseLogicEntity implements TenantAware<Long>`（`phone` 标注 `@FieldEncrypt(deterministic = true)` 与 `@TableField(typeHandler = DeterministicEncryptTypeHandler.class)`，`@ToString` 排除 `phone`）；`ext_member_identity` 继承 `BaseEntity implements TenantAware<Long>`（无 `deleted` 列）；`ext_member_client` 继承 `BaseFullEntity implements TenantAware<Long>`（`secretConfigJson` 标注 `@FieldEncrypt(failOnDecryptError = true)` 与 `StrictEncryptTypeHandler`，`@ToString` 排除 `secretConfigJson`）。

### 4.2 确定性菜单与按钮权限种子（`66000 ~ 66999`，全量 `platform_only = 0`）

双库迁移脚本采用 `WHERE NOT EXISTS (SELECT 1 FROM sys_menu WHERE id = ...)` 幂等插入，所有节点精确命中 `ExtensionMenuMatcher` 三前缀（`/ext/member`、`ext/member/`、`ext:member:`）：

| ID | 父 ID | 类型 | 标题 | 路由路径 `path` | 组件 `component` | 权限标识 `perms` |
| :---: | :---: | :---: | :--- | :--- | :--- | :--- |
| `66000` | `0` | `M` | 会员中心 | `/ext/member` | `NULL`（一级目录） | `NULL` |
| `66100` | `66000` | `C` | 会员管理 | `/ext/member/users` | `ext/member/users/index` | `ext:member:user:list` |
| `66101` | `66100` | `F` | 会员详情查询 | `NULL` | `NULL` | `ext:member:user:query` |
| `66102` | `66100` | `F` | 会员编辑与启停 | `NULL` | `NULL` | `ext:member:user:update` |
| `66103` | `66100` | `F` | 会员强退离线 | `NULL` | `NULL` | `ext:member:user:kickout` |
| `66200` | `66000` | `C` | 终端应用配置 | `/ext/member/clients` | `ext/member/clients/index` | `ext:member:client:list` |
| `66201` | `66200` | `F` | 新增终端应用 | `NULL` | `NULL` | `ext:member:client:create` |
| `66202` | `66200` | `F` | 编辑与启停应用 | `NULL` | `NULL` | `ext:member:client:update` |
| `66203` | `66200` | `F` | 删除终端应用 | `NULL` | `NULL` | `ext:member:client:delete` |
| `66204` | `66200` | `F` | 连通性探活 | `NULL` | `NULL` | `ext:member:client:probe` |
| `66205` | `66200` | `F` | 生成小程序码 | `NULL` | `NULL` | `ext:member:client:qrcode` |

---

## 5. 全量接口契约、核心路由真值表、身份归并状态机与 `prod` Fail-Fast

### 5.1 多租户与终端应用（`X-Mp-App-Id` / `X-Tenant-Id`）路由裁决真值表

| 多租户开关 | 携带 `X-Mp-App-Id`（或 query `appId`） | 命中应用类型 | 携带 `X-Tenant-Id` | 最终 `effectiveTenantId` 与处理结果 |
| :---: | :---: | :--- | :--- | :--- |
| 关闭 (`false`) | 任意/空 | — | 空或 `"0"` | 强制锁 `"0"`；若非 `"0"` 直接抛 **`101005`** |
| 关闭 (`false`) | 非空 | 不存在/停用 | 空或 `"0"` | 抛 **`127005`** / **`127006`**（`boot-config` 与 `wx-mp/login` 一致） |
| 关闭 (`false`) | 非空 | 归属 `"0"` 且启用 | 空或 `"0"` | 锁 `"0"` 并使用该客户端凭证 |
| 开启 (`true`) | 非空 | 不存在/已停用 | 任意 | **Fail-Closed 抛 `127005` / `127006`**（绝不静默回落 `"0"`） |
| 开启 (`true`) | 非空 | `STANDALONE`（`platform_shared=0`，归属 `T`） | 空或等于 `T` | 锁 `T` 并用该客户端凭证；继续校验 `T` 可用与套餐含 `member` |
| 开启 (`true`) | 非空 | `STANDALONE`（`platform_shared=0`，归属 `T`） | 显式 `!= T` | **抛 `127008`（防串租户）** |
| 开启 (`true`) | 非空 | `PLATFORM_AGGREGATED`（`tenant_id=0 && platform_shared=1`） | 空或有效 `S` | `effectiveTenantId = S`（空回落 `"0"`），校验 `S` 可用与套餐含 `member`，用平台凭证调微信接口、会员落入租户 `S` |
| 开启 (`true`) | 空（如 H5 场景） | — | 空或有效 `S` | `effectiveTenantId = S`（空回落 `"0"`），校验 `S` 可用与套餐含 `member` |

> **套餐门禁校验规则**：当多租户开启且 `effectiveTenantId != 0L` 时，`resolveBootConfig`、`wx-mp/login`、`sms/send`、`sms/login` 与 `mock/login` 均调用 `RemoteExtensionService#resolveTenantGrantedExtensions(effectiveTenantId, List.of("member"))` 复核；未包含 `"member"` 时直接拒绝抛出 `127023`。

### 5.2 会员建档、自动归并、编号与手机号脱敏口径

1. **会员编号与默认昵称**：新建会员时使用 `"M" + IdWorker.getIdStr()` 生成全局唯一 `member_no`（零发号器、零重试、不暴露注册总量）；默认昵称按渠道生成脱敏占位（`微信用户_` + `openId` 末 4 位、`会员_` + 手机号末 4 位、`体验会员_` + 随机 4 位），严禁露出明文手机号。
2. **身份归并状态机（仅限同一 `tenant_id` 内）**：
   - `wx-mp/login` 仅传 `jsCode`：查 `(tenant_id, WECHAT_MP, app_id, open_id)` ➔ 命中则直接登录并刷新 `last_login_time`；未命中但 `union_id` 非空且命中同租户既有身份 ➔ 自动新增身份绑定并登录；仍未命中 ➔ 新建 `phone = NULL` 的会员档案 + 身份绑定并登录。
   - `wx-mp/login` 同时传 `jsCode` + `phoneCode`：先按 `open_id` / `union_id` 解析；若未绑定身份，再按解密得到的纯手机号精确匹配同租户既有会员（存在则自动挂接该 `member_id`，不存在则新建带手机号会员）。
   - `sms/login`：按 `(tenant_id, phone)` 精确匹配；命中则校验未停用后登录，未命中则自动建档并登录。
   - **冲突拒绝不合并**：会员已登录后调用 `POST /app/member/bind-wx-phone` 或 `POST /app/member/bind-phone`，若目标手机号已归属同租户**另一 `member_id`**，立即拒绝并抛 **`127003`**，严禁自动合并会员实体。
3. **手机号脱敏口径**：
   - 后台会员列表 `GET /admin/ext/member/users/page`：通过 `@FieldSensitive` 动态脱敏（如 `138****1234`），**检索入参标注为精确手机号匹配**（确定性加密不支持 `LIKE`）；
   - 后台会员详情 `GET /admin/ext/member/users/{id}`：遵循 `ADR-0007` 返回明文手机号便于客服核验；
   - C 端 `GET /app/member/profile`：仅返回脱敏手机号 `phoneMasked`（可空）与 `phoneBound: boolean`。

### 5.3 全量接口契约清单

#### A. C 端认证入口（`/app/auth/**`，挂载于 `ext-member-auth`）

| 方法与路径 | 鉴权 | 核心请求参数 | 核心响应载荷 |
| :--- | :---: | :--- | :--- |
| `GET /app/auth/boot-config` | `@Anonymous` | Header `X-Mp-App-Id` / query `appId`、`X-Tenant-Id` | `{ tenantEnabled, effectiveTenantId, tenantName, clientMode, wechatMpEnabled, smsLoginEnabled, mallEnabled, mockLoginEnabled, publicTenantListEnabled }` |
| `GET /app/auth/tenants` | `@Anonymous` | 可选 `keyword`（内存中或 SQL 过滤名称） | `TenantSummaryDTO[]`（受 `allow-public-tenant-list` 门控，默认关闭抛 `127022`） |
| `POST /app/auth/wx-mp/login` | `@Anonymous` | `{ jsCode, phoneCode?, appId? }`（`appId` 与 `X-Mp-App-Id` 二选一） | `{ tokenName: "satoken-app", tokenValue, expireIn, memberId, memberNo, nickname, avatarUrl, phoneBound, isNewMember }` |
| `POST /app/auth/sms/send` | `@Anonymous` | `{ phone, scene?: "LOGIN" \| "BIND_PHONE" }`（默认 `LOGIN`） | `{ cooldownSeconds: 60, expireSeconds: 300 }`（`LOGIN` 场景前置拦截已停用会员抛 `127002`） |
| `POST /app/auth/sms/login` | `@Anonymous` | `{ phone, code, deviceType?: "H5" \| "MP-WEIXIN" }` | 同 `wx-mp/login` 登录响应 |
| `POST /app/auth/mock/login` | `@Anonymous` | `{ phone?, nickname?, openId?, appId? }`（全可选，缺省填确定性演示值） | 同 `wx-mp/login` 登录响应（仅非 `prod` 且开关打开时放行，否则抛 `127021`） |
| `POST /app/auth/logout` | `@SaCheckLogin` | 请求头 `satoken-app` | `void`（注销当前 `app` 设备令牌） |

#### B. C 端会员个人中心（`/app/member/**`，挂载于 `ext-member-storage`，全量 `@SaCheckLogin`）

| 方法与路径 | 核心请求参数 | 核心响应载荷与说明 |
| :--- | :--- | :--- |
| `GET /app/member/profile` | — | `{ memberId, memberNo, nickname, avatarUrl, gender, phoneMasked, phoneBound, registerChannel, createTime }` |
| `PUT /app/member/profile` | `{ nickname?, gender?, avatarUrl? }`（`avatarUrl` 仅允许本系统对象键或 HTTPS 直链） | 更新后的个人资料 VO |
| `POST /app/member/avatar` | `multipart/form-data` `file`（`<= 2MB`，严格魔数） | `{ avatarKey, avatarUrl }`（2h `inline` 预签名地址） |
| `POST /app/member/bind-wx-phone` | `{ phoneCode, appId? }` | 换取微信手机号校验水印后绑定；冲突抛 `127003`，返回更新后资料 VO |
| `POST /app/member/bind-phone` | `{ phone, code }` | 核销 `BIND_PHONE` 场景短信码后绑定/更换；冲突抛 `127003`，返回更新后资料 VO |

#### C. 后台管理端（`/admin/ext/member/**`，挂载于 `ext-member-storage`，全量 `@SaCheckPermission` + 写操作 `@OperateLog`）

| 方法与路径 | 权限标识 | 说明 |
| :--- | :--- | :--- |
| `GET /admin/ext/member/users/page` | `ext:member:user:list` | 分页检索（`memberNo`、**精确 `phone`**、`nickname`、`status`、`registerChannel`、`createTime`）；`phone` 出参 `@FieldSensitive` 脱敏 |
| `GET /admin/ext/member/users/{id}` | `ext:member:user:query` | 详情（含 `ADR-0007` 明文 `phone`、备注与 `identities[]` 绑定列表） |
| `PUT /admin/ext/member/users/{id}` | `ext:member:user:update` | 仅允许编辑 `nickname` 与 `remark`（禁止改号/改编号） |
| `PUT /admin/ext/member/users/{id}/status` | `ext:member:user:update` | 启停切换（`status = 1` 时即刻强退该会员全部 `app` 设备会话） |
| `POST /admin/ext/member/users/{id}/kickout` | `ext:member:user:kickout` | 主动强退离线该会员全部 `app` 设备会话 |
| `GET /admin/ext/member/clients/page` | `ext:member:client:list` | 终端应用分页检索（仅返回 `secretMasked`，严禁返回 `secretConfigJson`） |
| `GET /admin/ext/member/clients/{id}` | `ext:member:client:list` | 应用详情（含 `secretMasked` 与 `publicConfigJson`，无明文密钥） |
| `POST /admin/ext/member/clients` | `ext:member:client:create` | 新增终端应用（校验 `platformShared` 仅限 `tenantId = 0`、全局 `appId` 唯一、必填 `appSecret`） |
| `PUT /admin/ext/member/clients/{id}` | `ext:member:client:update` | 编辑应用（锁定 `channelType`/`appId` 不可变；`appSecret` 留空保持原密文不覆盖；提交后触发集群热驱逐） |
| `DELETE /admin/ext/member/clients/{id}` | `ext:member:client:delete` | 逻辑删除（存在任意 `ext_member_identity` 绑定时抛 `127010` 拒绝删除） |
| `PUT /admin/ext/member/clients/{id}/status` | `ext:member:client:update` | 启停切换（提交后触发集群热驱逐） |
| `PUT /admin/ext/member/clients/{id}/default` | `ext:member:client:update` | 设为当前租户同渠道默认应用（事务内互斥清旧默认） |
| `POST /admin/ext/member/clients/{id}/probe` | `ext:member:client:probe` | 调 `WechatMpTemplate#forceRefreshAccessToken` 探活并返回 `{ success, latencyMs, message }` |
| `POST /admin/ext/member/clients/{id}/qrcode` | `ext:member:client:qrcode` | 入参 `{ scene, page?, envVersion?, width? }`，实时返回 **`image/png` 字节流**（不落库、不入 OSS，失败返 JSON `Result` 错误） |

### 5.4 `prod` 启动期四项硬熔断清单（双切片守卫）

当活跃 Profile 命中 `prod` / `production` / `prod-*` / `prod_*` 且 `ateng.solid.ext.member.enabled = true` 时，启动期立即阻断（Fail-Fast）：

1. **加密主密钥强校验**（`ExtMemberStorageProdFailFastGuard`）：MyBatis-Plus 字段加密主密钥须非空、非占位符且字节长度合法（`16` / `24` / `32`），保障 `StrictEncryptTypeHandler` 与 `DeterministicEncryptTypeHandler` 安全可用；
2. **模拟登录双锁死**（`ExtMemberAuthProdFailFastGuard`）：强制校验 `mock-login-enabled == false` 且 `allow-mock-in-prod == false`；
3. **短信生产合规**（`ExtMemberAuthProdFailFastGuard`，仅当 `sms.enabled == true`）：强校 `StringRedisTemplate` 可用、`SmsTemplate` 可用、`sms.channel` 非空且非 `"mock"`、`sms.template-id` 非空、`sms.dev-log-only == false`，且 `ateng.boot.sms.sandbox.{enabled,log-only}` 与 `ateng.boot.sms.allow-mock-in-prod` 均为 `false`；
4. **Redis 分布式基建可用**（`ExtMemberStorageProdFailFastGuard` + `ExtMemberAuthProdFailFastGuard`）：强制要求 `StringRedisTemplate` 已装配，保障 `stable_token` 分布式锁、短信防刷限流与 `WechatMpConfigEvictBroadcaster` 集群热驱逐可用。

---

## 6. 双轨管理端 1:1 实施规格

两端严格平行交付，组件路径对齐种子 `ext/member/{users,clients}/index`，严禁 VBen 端引入任何 `@atengk/*` 依赖：

| 维度 | 自研管理端 (`ateng-solid-admin-web`) | VBen 生态端 (`ateng-solid-admin-web-vben`) |
| :--- | :--- | :--- |
| 模块目录 | `src/modules/ext-member/` | `apps/web-solid/src/modules/ext-member/` |
| 接口契约层 | `src/modules/ext-member/api/member.ts` | `apps/web-solid/src/modules/ext-member/api/member.ts` |
| 视图入口 | `views/users/index.vue`、`views/clients/index.vue` | `views/users/index.vue`、`views/clients/index.vue` |
| 表格与抽屉 | `AtengTable` + `AtengQueryForm` + `AtengDrawer` | `VxeTable` + `VbenForm` + `Drawer` / `Modal` |

### 6.1 `66100 会员管理` 页面交互规范

- 查询表单：会员编号、**精确手机号（输入框占位与提示明确标注“输入完整 11 位手机号精确查询”）**、昵称、注册渠道、状态、注册时间区间；
- 列表列：头像 + 昵称、会员编号、脱敏手机号（`phone`）、性别、注册渠道标签、状态开关（受 `ext:member:user:update` 管控，停用需二次确认提示“停用将立即踢除全部端在线会话”）、最近登录时间/IP、操作（详情、强退离线）；
- 详情抽屉：展示完整头像、明文手机号（`ADR-0007`）、昵称与备注编辑保存按钮、已绑定渠道身份只读子表（渠道类型、AppID、`openId`、`unionId`、绑定时间、最近登录）。

### 6.2 `66200 终端应用配置` 页面交互规范

- 列表列：应用名称、渠道类型（`WECHAT_MP`）、AppID、`secretMasked` 掩码、默认标识、平台共享标签、状态开关、更新时间、操作（编辑、设为默认、探活、小程序码、删除）；
- 只写掩码新增/编辑抽屉：
  - 编辑态下 `channelType` 与 `appId` 锁定只读；
  - `appSecret` 密码输入框：新增必填，编辑态**留空提交代表保留原密文不覆盖**，页面显式展示当前 `secretMasked`；
  - `platformShared` 开关：**仅在当前工作租户为平台租户 `tenantId === '0'` 时渲染**；
- 删除防护：遇后端返回 `127010` 时明确弹窗提示改用停用；
- 探活反馈：点击后展示按钮加载态并弹出连通性结果（成功延迟毫秒或脱敏错误摘要）；
- 小程序码弹窗：输入 `scene`（必填 `<= 32` 字符）、`page`（选填）、`envVersion`（`release`/`trial`/`develop`），以 `responseType: 'blob'` 请求并走**Blob 双态异常嗅探**（返回 `application/json` 时自动转译业务错提示），渲染预览图片并提供本地下载按钮。

---

## 7. 脚手架裁剪清单、Compose 围栏与离线测试矩阵

### 7.1 `scripts/customize/extensions-manifest.mjs` 与 Compose 围栏

1. **共享底座引用计数扩展**：在 `SHARED_FOUNDATION_ASSETS` 中找到 `id: 'sms-mail'`，将 `owners` 从 `['auth-otp', 'message']` 更新为 **`['auth-otp', 'message', 'member']`**，防止单裁 `ext-auth-otp` 与 `ext-message` 保留 `ext-member` 时误删 `ateng-boot-sms`；
2. **新增扩展条目 `id: 'member'`**：
   - `requiresExtensions: []`；
   - `server.mavenModules`: `['ateng-solid-ext-member-api', 'ateng-solid-ext-member-auth', 'ateng-solid-ext-member-storage']`；
   - `server.yamlMarkerBlocks` / `hostDependencies`: 绑定 `EXT:MEMBER_DEP` 与 `EXT:MEMBER_CFG`（覆盖根 `pom.xml`、`bootstrap`、`cloud-auth`、`cloud-system`、`cloud-gateway` 与 `deploy/nacos/gateway-routes.json`）；
   - `adminWeb.moduleDirs`: `['src/modules/ext-member']`；
   - `adminWebVben.moduleDirs`: `['apps/web-solid/src/modules/ext-member']`；
   - `compose.markerIds`: `['EXT:MEMBER_COMPOSE']`；
   - `runtimeToggleEnvVars`: `['SOLID_EXT_MEMBER_ENABLED', 'SOLID_EXT_MEMBER_MOCK_LOGIN_ENABLED', 'SOLID_EXT_MEMBER_ALLOW_MOCK_IN_PROD']`；
   - 变更后运行 `bash scripts/workspace.sh sync-tools` 单向分发裁剪工具至各子仓。
3. **`deploy/compose/.env.example` 与 `compose*.yaml`**：新增 `EXT:MEMBER_COMPOSE` 围栏变量 `SOLID_EXT_MEMBER_ENABLED=false`、`SOLID_EXT_MEMBER_MOCK_LOGIN_ENABLED=false`、`SOLID_EXT_MEMBER_ALLOW_MOCK_IN_PROD=false`（默认关闭）。

### 7.2 离线验证与回归测试矩阵

1. **安全接缝与跨网关长会话测**：
   - `TenantHeaderSwitchValidatorImplTest`：断言 `admin` 匿名仍抛 `100002`、`app` 匿名非法/停用租户抛 `101005`、单租户非 `"0"` 抛 `101005`；
   - `TenantAvailabilityInterceptorTest`：断言 `/app/**` 已登录会员在租户停用后立即注销 `satoken-app` 并抛 `101005`，`/admin/**` 行为零回归；
   - `SaTokenDynamicActiveTimeoutIntegrationTest`：验证开启 `sa-token.dynamic-active-timeout: true` 后，`satoken-app` 覆盖 `active-timeout = -1` 生效且管理端 `30m` 冻结策略零影响。
2. **三切片核心与双库迁移测**：
   - H2 `MODE=MySQL` 与 `MODE=PostgreSQL` 分别执行 `ext_member` 顺位 `260` 建表与 `66000~66205` 种子幂等校验，验证多条 `phone = NULL` 不撞 `uk_ext_mem_user_phone_del`；
   - 路由真值表全分支测试（单租户、多租户未知/停用应用、独立小程序防串租户、平台聚合态切目标租户、套餐未授权拒访）；
   - 身份归并与冲突裁决测试（纯微信建档、同租户 `union_id`/手机号归并、自助绑号冲突 `127003` 不合并）；
   - 基于 `ateng.boot.wechat.mp.api-base-url` 指向本地 `HttpServer` Mock 微信接口，离线跑通 `stable_token`、`code2Session`、`getPhoneNumber`（含水印不匹配拒止）、`getUnlimitedQrCode`（PNG 流与 JSON 错嗅探）与配置变更热驱逐；
   - `MemberAvatarStorageHelperTest`（魔数/2MB/外链直通/失败补偿）、`MemberSmsOtpStoreTest`（场景隔离/冷却/限流/试错作废）、`ExtMemberProdFailFastGuardTest`（4 项熔断全覆盖）、`ExtMemberEnvironmentPostProcessorTest`（验证 `ateng.boot.wechat.mp.enabled` 默认 `false`、`fallback-to-default = false` 及 `sms-mail` 三方布尔 OR 推导）。
3. **架构守卫与裁剪零回归**：
   - `ArchitectureGuardTest`、`CloudAuthArchitectureGuardTest`、`CloudSystemArchitectureGuardTest`、`ResultCodeSegmentTest` 全绿；
   - `ext-member.enabled = false` 时 `/app/**` 与 `/admin/ext/member/**` 未装配、`66000` 菜单自动隐藏；
   - `customize.sh` 单裁 `auth-otp` + `message` 保留 `member` 时验证 `ateng-boot-sms` 保留，三者全裁时验证无残留清除。

---

## 8. 实施工单拆解（`T0 ~ T6`）

| 工单 | 依赖 | 范围与核心交付物 | 完成验收标准 |
| :---: | :---: | :--- | :--- |
| **`T0`** | — | **底座版本与内核安全接缝**：`server` 根 POM 切本地联调 `ateng-boot:1.2.3-SNAPSHOT` / `ateng-cloud:1.2.1-SNAPSHOT`（仅 `dev`），落地 `SolidConstants`、`TenantSummaryDTO`/`listAvailableTenants`、`TenantHeaderSwitchValidatorImpl`、`TenantAvailabilityInterceptor`、`SolidSecurityWebMvcConfigurer` 与四壳 `sa-token.dynamic-active-timeout: true` | 接缝单测 + 既有内核全量回归思路清晰，无破坏 `/admin/**` 语义 |
| **`T1`** | `T0` | **`ext-member-api` 纯契约与环境推导**：创建契约接口、DTO/Command、`SolidExtMemberProperties`、`ExtMemberResultCode`（`127001~127023`）、`ExtMemberEnvironmentPostProcessor`，同步补齐 `ExtAuthOtp`/`ExtMessage` 处理器三方布尔 OR 推导 | 零 Web/ORM/Dubbo 依赖；`ateng.boot.wechat.mp.*` 默认关闭与 `sms-mail` 推导单测通过 |
| **`T2`** | `T1` | **`ext-member-auth` 无库认证切片**：实现 `MemberSmsOtpStore`、`/app/auth/**` 7 端点、`ExtMemberAuthProdFailFastGuard` 与 `cloud-auth` `ExtMemberDubboReferenceConfiguration` | 无 DB 无密钥通过 `CloudAuthArchitectureGuardTest`；Mock/SMS/微信登录与防刷单测通过 |
| **`T3`** | `T1` | **`ext-member-storage` 持久层与微信装配**：双库 Flyway `260` 建表与 `66000~66205` 种子、3 张实体/Mapper、`DbWechatMpConfigProvider`、`MemberAvatarStorageHelper`、`RemoteMember*ServiceImpl`、`ExtMemberStorageProdFailFastGuard`、`SolidExtensionDescriptor` | H2 双库迁移幂等、本地 Mock 微信 API 闭环、路由真值表与冲突不合并全绿 |
| **`T4`** | `T2`,`T3` | **管理端/个人中心控制器、Cloud 门面与网关路由**：落地 `/app/member/**` 5 端点与 `/admin/ext/member/**` 14 端点、`cloud-system` 2 项 Dubbo Facade、网关与 Nacos 3 路由及 `B91`/`C26` 白名单、`ArchitectureGuardTest` 与 `ResultCodeSegmentTest` | 四套 ArchUnit 守卫、网关路由配置与脱敏键名完整对齐 |
| **`T5`** | `T4` | **双轨管理端 1:1 页面落地**：自研 `admin-web` 与 VBen `admin-web-vben` 对称实现 `ext-member`（`66100 会员管理`、`66200 终端应用配置`） | 精确手机号提示、只写掩码留空不覆盖、仅平台见 `platformShared`、Blob 小程序码预览齐全 |
| **`T6`** | `T4`,`T5` | **裁剪清单、Compose 围栏与模块文档沉淀**：更新 `extensions-manifest.mjs`（含 `sms-mail` 三方 `owners`）与 `deploy/compose/`、运行 `sync-tools`，补齐模块 `README.md`/`CONTEXT.md`/`llms.txt` 并执行推送前全量门禁 | 全量构建、单测、`sms-mail` 交叉裁剪测试通过，解锁下游 `Spec 11B (ext-mall)` |
