# 第二阶段 Wave 2 可插拔扩展架构蓝图 (Phase 2 Wave 2 Blueprint)

> **阶段定位**：`Blueprint ➔ Spec ➔ Ticket`（依据 [`AGENTS.md`](../../AGENTS.md) 重型任务门禁）。本文档为 `ateng-solid` 第二阶段 Wave 2 战略范围收敛与三项可插拔扩展架构蓝图唯一汇总真源；**详细字段级实施规格（`Spec 7A ~ 7C`）、高保真交互原型、`ready-for-agent` 编码工单与业务代码实现均在本文档下游另行拆解推进**。
>
> **关联路线图与决策真源**：[`atengk/ateng-solid#159`](https://github.com/atengk/ateng-solid/issues/159)（含子单 [`#160`](https://github.com/atengk/ateng-solid/issues/160) ~ [`#166`](https://github.com/atengk/ateng-solid/issues/166)） · [Wave 1 总蓝图](./phase2-pluggable-extensions-blueprint.md) · [`ADR-0005`](../adr/0005-kernel-plus-pluggable-extensions.md) · [`ADR-0008`](../adr/0008-scaffold-customization-and-agent-handoff.md) · [`contracts.md`](../agents/contracts.md) · [`foundation-enhancements-checklist.md`](./foundation-enhancements-checklist.md)

---

## 1. 战略定位、范围收敛与一手调研基线

### 1.1 入选扩展总览（零跨扩展强耦合 · 双层严格可选）

延续 [Wave 1 总蓝图](./phase2-pluggable-extensions-blueprint.md) 四大演进硬原则（先纵后横、真实业务驱动底座选型、装配期物理裁剪 + 运行期默认 `enabled=false` 双层可选、双轨管理端同步），Wave 2 聚焦补齐企业后台高频刚需的 **多方式认证域** 与 **内置轻量定时任务域**，最终收敛锁定 **3 项相互独立（`requiresExtensions: []`）的可插拔扩展**：

| 序号 | 扩展 ID | 定位摘要 | 核心依赖底座 | 下游 Spec 顺位 |
| :---: | :--- | :--- | :--- | :---: |
| **1** | **`auth-otp`** | 短信 / 邮箱双通道验证码登录（共享统一 `OtpCodeStore`，零库表零菜单） | `ateng-boot-sms` + `ateng-boot-mail`（均弱注入纯发信能力） | `Spec 7A` |
| **2** | **`job-local`** | 平台级轻量定时任务台账、白名单受控执行与异步/分批清理日志 | `ateng-boot-job-local`（含 `B38` 集群 Pub/Sub 与修补） | `Spec 7B` |
| **3** | **`auth-social`** | 7 大平台 OAuth2 / OIDC 扫码与授权登录、首次显式绑定与个人中心解绑 | `ateng-boot-social`（需先完成 `B39` 去重重构） | `Spec 7C` |

### 1.2 明确裁出范围（Out of Scope）

1. **外置重型分布式调度官方扩展（`ext-job-snail` 与 `ext-job-xxl`）**：
   - **`ext-job-snail`（SnailJob 分布式任务与重试）**（[`#165`](https://github.com/atengk/ateng-solid/issues/165)）：经 R1 一手核查 SnailJob `vsj1.10.0` 源码确认：① 开源版无原生 SSO / OIDC / 外部 Token 免登协议（23 种 SSO 为商业 PRO 专有），JWT 密钥直接复用数据库用户密码 SHA-256 哈希，强行伪造或注入 `localStorage` 存在高危安全耦合；② 上游 `SnailJobWebMvcOpenApiConfigurerAdapter` 因错误实现 `HandlerInterceptor` 导致 `OpenApiAuthenticationInterceptor` 未实际挂载至 Spring MVC；③ `ateng-boot-job-snail` 传递拉入 `grpc-netty-shaded`、`protobuf-java`、`guava:33.3.0-jre`、`fory-core`、`zstd-jni`、`hutool` 等重型依赖且强依赖外置独立调度服务端与 `30+` 张表，不符合通用脚手架轻量化与高 ROI 定位。
   - **`ext-job-xxl`（XXL-Job `3.5.0` 分布式执行器）**：经补充核查 `ateng-boot-job-xxl` 与 `xxl-job-core:3.5.0` 确认：① 其依赖显著轻于 SnailJob 且底座执行器加固较成熟，但仍强依赖外置 `xxl-job-admin` 服务端，且官方默认仅支持 MySQL，打破 `ateng-solid` MySQL/PostgreSQL 双库一等公民对称契约；② 官方 `3.5.0` `AdminJobBiz` OpenAPI 仅开放增删改、启停与触发 6 个写接口（无任务列表、单任务详情与执行日志分页查询），且控制台无原生 SSO/OIDC 免登，难以在双轨管理端构建完整原生调度台；③ 日常轻量调度已与 `ext-job-local` 重叠，Cloud 态分片批处理更适合由下游各 `biz-*` 业务服务各自按需装配 `ateng-boot-job-xxl`。
   - **演进边界与底座闭环**：轻量定时调度场景统一由 `ext-job-local` 完整覆盖；重型分布式分片/流式批处理推荐具备真实刚需的下游 `biz-*` 服务优先按需接入 `ateng-boot-job-xxl`（需 DAG 工作流或分布式重试时按需选用 `ateng-boot-job-snail`）；审计发现的两者底座自身缺陷均已向 `atengk/ateng-boot` 提报修复（`job-snail` [`B47`](https://github.com/atengk/ateng-boot/issues/1210)、`job-xxl` [`B48`](https://github.com/atengk/ateng-boot/issues/1211)）。
2. **跨扩展告警与多通道发信耦合**：本次不抽离 `ext-notice-api` 做任务失败站内信告警，不在 `ext-notice` 挂接短信/邮件多通道，也不抽取公共 `ext-channel` 扩展（3 项扩展与 Wave 1 扩展相互独立、可任意组合裁剪）。
3. **管理端自助注册、自动建号与静默合并**：严禁 `/admin/**` 通过 OTP 或社交登录自动创建新 `sys_user`（遵循 `sys_user` 仅归属内部后台操作员物理隔离红线），严禁仅凭第三方返回的邮箱/手机号未经实名核验即静默合并接管内部高权限账号。
4. **个人中心资料修改强制 OTP 二次验证**：Wave 2 保持内核 `ProfileService` 手机/邮箱修改契约 100% 向后兼容，不引入扩展反向侵入内核的改绑强验证流程。
5. **第三方 OAuth2 应用凭据后台 CRUD 与密钥入库**：OAuth2 `client-id` / `client-secret` / `corpid` / `issuer-uri` 统一走配置文件/Nacos/环境变量 + `ENC(...)` 运维配置管理，不建密钥后台管理页与数据库表。
6. **自由文本 `invoke_target` 反射/SpEL 执行与普通租户自助定时任务**：`ext-job-local` 锁定平台级受管白名单处理器，彻底杜绝后台反射 RCE 与共享 JVM 线程池滥用。

### 1.3 一手源码与一级协议调研基线

- **任务调度与 SnailJob `1.10.0` 专项调研（R1 / [`#160`](https://github.com/atengk/ateng-solid/issues/160)）**：[`phase2-wave2-job-and-snailjob-capabilities.md`](./_research/phase2-wave2-job-and-snailjob-capabilities.md)
- **认证底座与 7 平台 OAuth2/OIDC 接缝调研（R2 / [`#161`](https://github.com/atengk/ateng-solid/issues/161)）**：[`phase2-wave2-auth-otp-social-seams.md`](./_research/phase2-wave2-auth-otp-social-seams.md)

---

## 2. Wave 2 共享内核最小增量接缝（6 项深接缝）

为严格守住 `ArchitectureGuardTest` 规则 18（禁止 `ext-*` 依赖 `ateng-solid-auth` 与 `ateng-solid-system` 实现）及 `CloudAuthArchitectureGuardTest` 绝对无库红线，Wave 2 通过以下极简深接缝（Seam）支撑全部认证与调度扩展零侵入挂载：

```mermaid
flowchart LR
    subgraph Web["双轨管理端（零共享包）"]
        LTAB["第 4 壳位 login-tab<br/>密码 / 短信 / 邮箱主表单切换"]
        LEXTRA["login-extra 社交图标区<br/>+ 静态公开回调 /auth/social/callback"]
        PJTAB["profile-tab 社交绑定<br/>+ 53000 定时任务后台页"]
        GUARD["自研端 guards.ts 修复<br/>extensionPublic 前置放行"]
    end

    subgraph Kernel["ateng-solid-server 共享内核深接缝"]
        COMMON["ateng-solid-common<br/>AuthKernelSupport & AuthPostAuthenticateHook<br/>AuthGrantHandler#resolveAuditUsername"]
        AUTH["ateng-solid-auth<br/>唯一 POST /admin/auth/login (AdminLoginRequest.extras)<br/>PasswordAuthGrantHandler 下沉校验"]
        SYSAPI["ateng-solid-system-api<br/>RemoteUserService#getAuthUserByPhone/Email<br/>RemoteTenantService#listAvailableTenantIds"]
    end

    subgraph Ext["Wave 2 可插拔扩展（双态同源）"]
        OTP["ext-auth-otp (零表)<br/>bootstrap + cloud-auth"]
        SOC["ext-auth-social (-api/-auth/-storage)<br/>auth➔cloud-auth | storage➔cloud-system"]
        JOB["ext-job-local (平台双表)<br/>bootstrap + cloud-system"]
    end

    LTAB -->|"POST /admin/auth/login"| AUTH
    LEXTRA -->|"POST /admin/ext/auth-social/*"| SOC
    PJTAB -->|"GET/POST /admin/ext/job-local/*"| JOB
    AUTH <--> COMMON
    OTP --> COMMON
    SOC --> COMMON
    OTP --> SYSAPI
    JOB --> SYSAPI
    GUARD -.-> LEXTRA
```

1. **唯一登录入口与通用参数透传（[`#162`](https://github.com/atengk/ateng-solid/issues/162)）**：
   - 保持 `POST /admin/auth/login` 作为管理端唯一会话签发入口；`AdminLoginRequest` 移除 `username`/`password` 字段级 `@NotBlank`（下沉至 `PasswordAuthGrantHandler` 校验），增量新增 `Map<String, String> extras` 并透传至 `AuthGrantCommand.extras`（不往内核 DTO 堆砌扩展专属字段）；
   - `AuthGrantHandler` 增量新增可选方法 `default String resolveAuditUsername(AuthGrantCommand command)`，供无 `username` 的登录模式回传脱敏展示账号（如 `138****8000`、`a***@example.com`、`social:github:12345`）写入 `LoginAuditEvent`。
2. **`AuthKernelSupport` 与 `AuthPostAuthenticateHook` 双深度 SPI（[`#162`](https://github.com/atengk/ateng-solid/issues/162) · [`#163`](https://github.com/atengk/ateng-solid/issues/163)）**：
   - **`AuthKernelSupport`（定义于 `ateng-solid-common`，由 `ateng-solid-auth` 实现）**：向外收敛 4 项核心能力（可用租户解析、按全局开关校验并消费图形验证码、IP/账号防爆破检查/记失败并统一抛出 `101004` 锁定异常、认证成功清理失败计数），并同步收敛锁定异常/明细契约，使扩展零依赖 `ateng-solid-auth`；
   - **`AuthPostAuthenticateHook`（定义于 `ateng-solid-common`）**：在 `AuthService#login` 完成原生凭据核验得到 `AuthenticatedPrincipal` 之后、正式签发 `satoken-admin` 之前调用，供 `ext-auth-social` 在用户登录成功瞬间原子核销 `socialBindTicket` 并绑定 `ext_user_social`（天然兼容账密、短信、邮箱任意已启用认证方式，零独立 `/bind-login` 旁路、零扩展间耦合）。
3. **`ateng-solid-system-api` 最小跨服务契约增补（[`#162`](https://github.com/atengk/ateng-solid/issues/162) · [`#164`](https://github.com/atengk/ateng-solid/issues/164)）**：
   - `RemoteUserService`（含 `RemoteUserDubboFacade`）新增显式租户定界查询 **`getAuthUserByPhone(Long tenantId, String phone)`** 与 **`getAuthUserByEmail(Long tenantId, String email)`**（内部复用 `ContactFieldCrypto` 确定性密文检索），不做跨租户模糊扫描；
   - `RemoteTenantService`（含 `RemoteTenantDubboFacade`）新增 **`listAvailableTenantIds()`**（查询当前有效且未过授权有效期的租户主键集合），为 `ext-job-local` 桥接底座 `TenantProvider` 提供安全数据源。
4. **`CloudSystemArchitectureGuardTest` 扩展 Dubbo 契约动态兼容（[`#163`](https://github.com/atengk/ateng-solid/issues/163)）**：
   - 将 `CloudSystemArchitectureGuardTest` 第 4 条守卫由仅扫描 `system.api.service.Remote*Service` 升级为动态校验 `system.api.service.Remote*Service` + classpath 上存在的可选 `ext.*.api.Remote*Service` 的 1:1 覆盖，兼顾 `ext-auth-social` 保留与裁剪两态。
5. **双轨管理端第 4 标准壳位 `login-tab` 与 VBen 参数补齐（[`#162`](https://github.com/atengk/ateng-solid/issues/162)）**：
   - 增量修订 [`ADR-0005`](../adr/0005-kernel-plus-pluggable-extensions.md) §2.1 第 8 条，在双轨登录页增量新增轻量受控壳位 **`login-tab`**（当 `enabledGrantTypes` 仅含 `["password"]` 时零页签渲染，100% 保持现网纯内核界面无变化；当存在 `"sms"`/`"email"` 时顶部自动浮现切换页签、共用顶部租户编码输入并统一提交 `authStore.login`）；`login-extra` 专职承载底部社交登录图标区；补齐 VBen `login.vue` 向插槽透传 `tenantEnabled`。
6. **自研端公开路由守卫过期 Token 修复（[`#163`](https://github.com/atengk/ateng-solid/issues/163)）**：
   - 修复 `ateng-solid-admin-web/src/router/guards.ts`：对 `to.meta.extensionPublic === true` 路由执行前置放行（与 VBen 端 `ignoreAccess` 对齐），防止浏览器本地残留失效 Token 访问 `/auth/social/callback` 时被先发 `fetchUserInfo()` 401 打断并强跳 `/login`。

---

## 3. 三项 Wave 2 可插拔扩展架构蓝图

### 3.1 扩展 `ext-auth-otp`（短信 / 邮箱双通道验证码登录）

- **模块与配额边界**：
  - 模块坐标 **`ateng-solid-ext-auth-otp`**（根包 `io.github.atengk.solid.ext.auth.otp..`），**零数据库表、零 Flyway 脚本、零 `sys_menu` 种子**；仅向内依赖 `common`、`system-api`、`ateng-boot-sms` 与 `ateng-boot-mail`；
  - 6 位错误码段 **`112000 ~ 112999`**；单体挂 `bootstrap`，Cloud 态单模块直接挂载至 **`ateng-solid-cloud-auth`**（短信与 SMTP 凭据单点配置在 `cloud-auth`，零新增跨服发信 Dubbo 门面）；
  - Cloud 网关声明独立路由 **`solid-ext-auth-otp`**（`/admin/ext/auth-otp/** ➔ lb://ateng-solid-cloud-auth`），并在网关 YAML、Nacos 模板与 `extensions-manifest.mjs` `gatewayExcludePaths` 同步登记 `/admin/ext/auth-otp/send`。
- **三级 Opt-in 开关与内聚 `OtpCodeStore`**：
  - 总开关 `ateng.solid.ext.auth-otp.enabled=false` + 子开关 `sms.enabled=false`（`grantType="sms"`）+ `email.enabled=false`（`grantType="email"`）；
  - 模块内自建领域内聚通用 **`OtpCodeStore`**（按 `(tenantId, channel, target)` 三维定界 + Redis Lua 原子防爆破/防重放 + 目标/IP 独立频控），彻底规避底座 `SmsVerifyCodeTemplate` 缺租户维键、NAT IP 连坐误伤及邮箱无状态机问题；底层 `SmsOtpChannelSender` 与 `EmailOtpChannelSender` 均使用 `ObjectProvider<SmsTemplate>` / `ObjectProvider<MailTemplate>` 弱注入，仅复用底座纯发信能力。
- **匿名发码三重安全防线与 `login-config` 最小暴露面**：
  1. **图形验证码前移**：开启 `captchaEnabled=true` 时，在 `POST /admin/ext/auth-otp/send` 校验并消费图形验证码；后续 `POST /admin/auth/login`（`grantType=sms|email`）不再二次要求图形码；
  2. **零资损静默防枚举**：发码前先通过 `RemoteUserService#getAuthUserByPhone/Email` 校验当前定界租户下存量启用 `sys_user` 存在；不存在或停用时**绝不调用外部发信通道**，默认配置 `hide-account-not-found=true` 返回同口径脱敏成功响应（后台记 `WARN` 审计，支持开发/内网环境关开关改显式报错）；
  3. **双层防爆破与默认配额**：单码默认有效 `5m`、重发冷却 `60s`、错 `5` 次冻结该码并同步联动内核 `AuthKernelSupport`（定界目标键 + IP 双层 `101004` 锁号）；单目标默认 `5次/时 & 10次/天`，IP 独立宽松阈值默认 `30次/时 & 100次/天`；
  4. `GET /admin/auth/login-config` 仅当至少开启一个子通道时暴露对应 `enabledGrantTypes` 及 `id: "auth-otp"` 的最小只读元数据 `{ smsEnabled, emailEnabled, resendCooldownSeconds }`（绝不暴露渠道商/SMTP 主机等敏感运维信息）。
- **`prod` 启动期 Fail-Fast 与 `dev`/`test` 可测性**：
  - `prod` Profile 启用 `auth-otp` 时：① 缺 Redis（无 `StringRedisTemplate`）启动期 Fail-Fast 阻断；② 开启 `sms.enabled=true` 时启动期强制校验生效渠道非 `"mock"` 且已完成真实渠道配置（否则直接阻断启动）；
  - 非 `prod`（`dev`/`test`）允许无 Redis 降级有界单机内存存储，允许短信 `mock` 与邮件沙箱日志输出验证码便于本地联调与黑盒验收。

### 3.2 扩展 `ext-auth-social`（社交 OAuth2 / OIDC 登录与账号绑定）

- **模块三切片与 Cloud 无库红线**：
  - 严守 `CloudAuthArchitectureGuardTest` 绝对无库红线与 `CloudExtensionCatalogProvider` 登录前零跨服 RPC 要求，采用轻量化三切片拆分：
    1. **`ateng-solid-ext-auth-social-api`**：极薄纯接口契约（`RemoteSocialBindingService` + 绑定 DTO，零 DB 零 Spring 依赖，放 `io.github.atengk.solid.ext.social.api..`）；
    2. **`ateng-solid-ext-auth-social-auth`**：无库认证协议侧（依赖 `ateng-boot-social`、`common`、`system-api`、`ext-auth-social-api`；承载 `SocialAuthGrantHandler`、`/admin/ext/auth-social/{authorize,callback}`、`socialLoginTicket`/`bindTicket` 与登录前 `SolidExtensionDescriptor`；单体挂 `bootstrap`，Cloud 挂 **`ateng-solid-cloud-auth`**）；
    3. **`ateng-solid-ext-auth-social-storage`**：持久化与绑定管理侧（承载 `ext_user_social` 独立双库 Flyway `classpath:db/migration/ext_auth_social/{vendor}/`、Mapper、`RemoteSocialBindingService` 本地实现与个人中心 `/admin/ext/auth-social/bindings/**`；单体挂 `bootstrap`，Cloud 挂 **`ateng-solid-cloud-system`**）。
  - Cloud 侧仅放置 2 个独立可整文件净除的薄桥接文件：`cloud-auth` 放 `ExtAuthSocialDubboReferenceConfiguration`（`@ConditionalOnClass` 注册 `@DubboReference`），`cloud-system` 放 `RemoteSocialBindingDubboFacade`，统一列入 `extensions-manifest.mjs` `extraPaths` 一键裁剪。
- **7 大平台归一主键与 `ext_user_social` 不变量**：
  - 依托 `B39` 重构后的纯 Spring 6 `RestClient` 适配器支持首批 7 类平台：企业微信（扫码）、钉钉（新版 OAuth2）、飞书（网页应用）、微信开放平台（网站扫码 `snsapi_login`）、GitHub、Gitee、标准通用 OIDC（支持多实例）；
  - `ext_user_social`（继承 `BaseLogicEntity` + `TenantAware<Long>`，历史表 `flyway_schema_history_ext_auth_social` 自动免租户）采用统一三元组身份键 **`(provider_key, external_scope, external_user_id)`**（`external_scope` 存企微 `corpid` / OIDC `iss` / 通用平台 `""`；`external_user_id` 存稳定不可变主键：企微 `userid`/`open_userid`、钉钉 `unionId`、飞书 `union_id`、微信 `unionid` 无则退 `openid`、GitHub/Gitee 数字 `id`、OIDC `sub`），并锁定双唯一索引：
    1. `uk_ext_user_social_identity_deleted (tenant_id, provider_key, external_scope, external_user_id, deleted)` —— 同租户严防多人抢绑，跨租户允许同一人分别绑定各自租户 `sys_user`；
    2. `uk_ext_user_social_user_provider_deleted (tenant_id, user_id, provider_key, deleted)` —— 同租户单用户同通道唯一绑，换绑须先解绑。
- **防自动建号安全绑定闭环与 SPA 公开回调流**：
  1. **安全发起与 SPA 公开回调**：`POST /admin/ext/auth-social/authorize` 强校 `allowed-redirect-origins` 白名单防开放重定向，返回带加密防重放 `state`（绑定 `tenantId`、`mode`、`pkceVerifier`、`initiatorUserId`，TTL `5m`）的授权 URL；第三方跳回双轨前端 `publicRoutes` 静态路由 **`/auth/social/callback`**，前端经 **`POST /admin/ext/auth-social/callback`**（JSON Body）换码，确保任何票据与令牌绝不泄漏至 URL Query/历史/日志；
  2. **已绑定直登**：换码命中 `ext_user_social` 签发短效 `socialLoginTicket`（TTL `60s`，Redis Lua 原子消费）➔ 回调页自动调用 `POST /admin/auth/login`（`grantType="social"`、`extras: { ticket }`）➔ 经 `SocialAuthGrantHandler` + `AuthKernelSupport` 签发 `satoken-admin` 与落审计；
  3. **首次未绑定引导绑定**：换码未命中签发一次性 `bindTicket`（TTL `10m`）➔ 前端展示“绑定已有后台账号”引导页，用户输入已有内部账密（或已启用 OTP）调用统一 `POST /admin/auth/login`（`extras.socialBindTicket`）➔ 由 `AuthPostAuthenticateHook` 校验 `ticket.tenantId == principal.tenantId` 后原子落库 `ext_user_social` 并直接登录；
  4. **个人中心 `mode=bind` 锁定归属租户**：`mode=bind` 强制校验有效 `satoken-admin` 登录态，回调绑定与个人中心 `/bindings/**` 查询解绑**全部严格锁定登录人归属租户 `ownerTenantId` 与本人 `userId`**（验证发起人与回调登录主体一致，防 CSRF 劫持与超管跨租户观察态串绑）。
- **网关双路由、运维配置与 `prod` 熔断**：
  - 网关声明高优先级 **`solid-ext-auth-social-bindings`**（`/admin/ext/auth-social/bindings/** ➔ lb://ateng-solid-cloud-system`，需登录态严禁入白名单）与认证路由 **`solid-ext-auth-social`**（`/admin/ext/auth-social/** ➔ lb://ateng-solid-cloud-auth`，`gatewayExcludePaths` 仅精确放行 `/authorize` 与 `/callback`）；
  - 平台凭据收口于 `ateng.solid.ext.auth-social.providers.<providerKey>.*`（配合 `ENC(...)` / 环境变量），零 `sys_menu` 种子，预占错误码 **`113000 ~ 113999`**；`SolidExtensionDescriptor#isTenantPackageGated()` 为 `false`（非零菜单用户一致可用）；
  - `prod` Profile 启用时缺失 Redis 或 `allowed-redirect-origins` 为空/含 `*` 启动期 Fail-Fast 阻断；离线单测与 `e2e/` 在非 `prod` 态通过可控本地 OAuth2 模拟端点跑通全链路闭环。

### 3.3 扩展 `ext-job-local`（平台级轻量定时任务与执行日志管理）

- **模块、Cloud 归口与单开关防呆**：
  - 模块坐标 **`ateng-solid-ext-job-local`**（根包 `io.github.atengk.solid.ext.job.local..`），仅向内依赖 `common`、`system-api` 与 `ateng-boot-job-local`；单体挂 `bootstrap`，Cloud 归口挂 **`ateng-solid-cloud-system`**；独立网关路由 **`solid-ext-job-local`**（`/admin/ext/job-local/** ➔ lb://ateng-solid-cloud-system`）；
  - 内置轻量 **`ExtJobLocalEnvironmentPostProcessor`**：当主开关 `ateng.solid.ext.job-local.enabled`（默认 `false`）未显式开启时自动强制联动写入 `ateng.boot.job.local.enabled=false`（同步保留 YAML/Nacos 围栏双关），彻底防止误启动线程池；启用扩展且 `prod` 显式配分布式锁 `type=REDIS` 但缺 Redis 时启动 Fail-Fast，非 `prod` 无 Redis 平滑降级单机锁与 `Noop` 同步。
- **平台全局运维定位、白名单安全模型与防写爆治理**：
  - **平台级专属（`platform_only = 1`）**：菜单与接口仅平台租户（`ownerTenantId = 0`）且具备 `ext:job-local:*` 权限的管理员可见可用，超管跨租户观察态保持平台全局视角；`ext_job` 与 `ext_job_log` 为平台全局表（无 `tenant_id` 列，经 `TenantIgnoreTableProvider` SPI 自动豁免多租户拦截）；通过 `RemoteTenantService#listAvailableTenantIds()` 桥接底座 `TenantProvider` Bean，使声明 `JobTenantMode.ITERATE` 的 `@LocalJob` 自动安全遍历全部可用租户；
  - **受管白名单执行（零反射 RCE）**：严禁自由文本 `invoke_target` 类/方法反射或 SpEL；后台自动纳管代码 `@LocalJob` 静态任务（支持改触发规则/启停/触发/查日志，禁删静态任务），同时允许管理员从服务端静态白名单 SPI（`SolidLocalJobHandler` 注册表按 `handlerCode` 选择）新建/编辑/删除动态参数化任务（配合 `B38` `RELOAD(jobName)` 跨副本实时重建）；`POST /admin/ext/job-local/{id}/trigger` 在服务端强制剥离并覆写 `params` 保留键（`traceId`/`userId`/`tenantId`）并校合法 JSON 对象；
  - **双表与异步防写爆**：自持 `classpath:db/migration/ext_job_local/{vendor}/`（MySQL / PostgreSQL 严格对称，历史表 `flyway_schema_history_ext_job_local`）；`ext_job` 设 `uk_ext_job_name_deleted`，`ext_job_log` 非软删按 `(job_name, fire_time DESC)` 与 `(fire_time)` 建索引且正文/堆栈强制有界截断（如 `64KB`）；`DbJobLogStorageProvider` 采用受管异步有界缓冲落库、默认跳过 `SKIPPED_CLUSTER_LOCKED` 抢锁噪声；
  - **开箱内置任务与 E2E 处理器**：内置静态任务 `@LocalJob("extJobLocalLogCleanupJob")`（每天凌晨低峰按 `retention-days=30` 分批物理删除过期日志，如每批 `1000` 条防锁表）与无副作用白名单处理器 `solidDemoEchoHandler`（零 DB 写、零外网调用，支持 `demo-handler-enabled=false` 生产关闭）。
- **菜单配额与双轨管理台边界**：
  - 挂入既有内核一级目录 **`2000 基础配置`** 下 **`53000 定时任务`**（`platform_only = 1`，路由 `/ext/job-local`，视图 `ext/job-local/index`，按钮 `53001 ext:job-local:list`、`53002 create`、`53003 update`、`53004 delete`、`53005 trigger`、`53006 log`；预占种子号段 **`53000 ~ 53999`**、错误码段 **`114000 ~ 114999`**）；
  - 双轨前端对称内聚于 `src/modules/ext-job-local/`，提供任务 CRUD、触发规则配置（后端提供 `GET /admin/ext/job-local/cron-preview` 返回未来 5 次触发时间，前端零重型 Cron 库依赖）、启停/带参手动触发弹窗与执行日志分页抽屉。

---

## 4. 全局配额终审矩阵、容器编排与 `e2e/` 验收矩阵

### 4.1 全局配额终审矩阵

| 扩展 ID / 坐标 | Cloud 归口 | 独立路由 / 匿名白名单 | 表 / Flyway / 菜单种子 | 错误码段 | 默认开关与 Compose 围栏 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **`auth-otp`**<br>`ateng-solid-ext-auth-otp` | `cloud-auth` | `solid-ext-auth-otp` (`/admin/ext/auth-otp/**`)<br>白名单：`/admin/ext/auth-otp/send` | 零表 / 零 Flyway / 零菜单种子 | `112000 ~ 112999` | `ateng.solid.ext.auth-otp.{enabled,sms.enabled,email.enabled}=false`<br>`EXT:AUTH_OTP_COMPOSE` |
| **`auth-social`**<br>`ateng-solid-ext-auth-social-{api,auth,storage}` (+ 2 Cloud 薄桥接) | `cloud-auth` + `cloud-system` | `solid-ext-auth-social-bindings` (`/bindings/**`➔`cloud-system`, 需登录)<br>`solid-ext-auth-social` (`/**`➔`cloud-auth`, 白名单仅 `/authorize`、`/callback`) | `ext_user_social` / `ext_auth_social/{vendor}` / 零菜单种子 | `113000 ~ 113999` | `ateng.solid.ext.auth-social.enabled=false`<br>`EXT:AUTH_SOCIAL_COMPOSE` |
| **`job-local`**<br>`ateng-solid-ext-job-local` | `cloud-system` | `solid-ext-job-local` (`/admin/ext/job-local/**`)<br>无匿名白名单 | `ext_job` + `ext_job_log` / `ext_job_local/{vendor}` / `2000` 下 **`53000 定时任务`** (`platform_only=1`, 号段 `53000 ~ 53999`) | `114000 ~ 114999` | `ateng.solid.ext.job-local.enabled=false`（单开关联动底座）<br>`EXT:JOB_LOCAL_COMPOSE` |

### 4.2 容器编排（`deploy/compose/.env.example`）与 `customize.sh` 裁剪边界

1. 官方镜像继续维持单套镜像内置全部官方扩展与运行期默认关闭（`SOLID_EXT_AUTH_OTP_ENABLED=false`、`SOLID_EXT_AUTH_SOCIAL_ENABLED=false`、`SOLID_EXT_JOB_LOCAL_ENABLED=false`），均纳入各自 `# === EXT:<ID>_COMPOSE:START/END ===` 围栏管理；
2. 全部 3 项扩展与对应网关路由、网关白名单、`SolidSecurityWebMvcConfigurer` 排除路径、2 个 Cloud 薄桥接文件路径（`extraPaths`）及前端 `src/modules/ext-<id>/` 均纳入 `scripts/customize/extensions-manifest.mjs` 统一声明管理，支持 `--mode full` 物理净除。

### 4.3 `e2e/` 双配置档与裁剪回归黑盒验收矩阵

| 验证配置档 | 核心验证目标与必备检查点 |
| :--- | :--- |
| **`ext=off`（纯内核零回归）** | `login-config` 仅返回 `["password"]` 与 `[]`，双轨登录页零 `login-tab` / 社交入口，个人中心无社交页签，`2000 基础配置` 无 `53000 定时任务`；调用 `/admin/ext/{auth-otp,auth-social,job-local}/**` 稳定返回未装配/关闭；阶段一与 Wave 1 全用例 100% 通过。 |
| **`ext=on`（Wave 2 全链路）** | ① **`ext-auth-otp`**：图形验证码前移、静默防枚举零资损、5 次冻结 + `101004` 双层锁号、多租户显式定界登录及 `prod` 缺 Redis/`mock` 启动 Fail-Fast；<br>② **`ext-auth-social`**：依托非 `prod` 可控本地 OAuth2 模拟端点验证回调域名白名单 ➔ `/auth/social/callback` `POST` 换码（含自研端残留过期 Token 放行）➔ `bindTicket` 经统一登录口实名核验绑定 ➔ 二次直登 ➔ 个人中心锁定 `ownerTenantId` 解绑；<br>③ **`ext-job-local`**：平台专属权限隔离（普通租户不可见）➔ 白名单 `solidDemoEchoHandler` 新建/Cron 预览/带参触发（剥离伪造 `tenantId`/`userId`）/日志抽屉/启停与删除。 |
| **`customize.sh --mode full` 裁剪回归** | 重点验证物理裁剪 `ext-auth-social` 三切片 + 2 个 Cloud 薄桥接 + 双路由 + 白名单，以及全保留/单选/全剪除多组合下 `captureFoundationSnapshot` 零误报、双端四合一校验与后端全套 ArchUnit（含升级后的 `CloudSystemArchitectureGuardTest`）100% 通过。 |

---

## 5. 上游底座（`ateng-boot`）通用增强与缺陷台账

严格遵守 [`ADR-0004`](../adr/0004-foundation-driven-framework-coevolution.md) 与 [`foundation-first-gate.md`](../agents/foundation-first-gate.md)，以下 6 项通用能力与缺陷均已作为纯粹通用 Spring Boot Starter 需求向 **`atengk/ateng-boot`** 提报（外部底座源码保持待改造/发版状态）：

| 编号 | 对应底座模块 | 适用范围 | 外部 Issue 状态 | 核心通用契约与改造摘要 |
| :--- | :--- | :--- | :--- | :--- |
| **`B38`** | `ateng-boot-job-local` | Wave 2 `ext-job-local` | ⚪ 已建单（[`#1206`](https://github.com/atengk/ateng-boot/issues/1206)） | 零 Redisson 轻量 `LocalJobClusterSyncProvider` + `StringRedisTemplate` Pub/Sub（含 `RELOAD`、`sourceNodeId` 去重、纯本地 apply 与 `jobName` 锁）+ 修复 `params` 覆写、热路径删日志、`JobContext.log` 单行截断、`preferDatabaseConfig` 覆写与 `REDIS` 锁防呆 |
| **`B39`** | `ateng-boot-social` / `bom` | Wave 2 `ext-auth-social` | ⚪ 已建单（[`#1207`](https://github.com/atengk/ateng-boot/issues/1207)） | 彻底剥离 `dromara-anduin`/Guava/Jackson 3.x/Caffeine 及 BOM 全局覆写，重构为纯 Spring 6 `RestClient` + `SocialOAuthProvider` SPI（7 类平台）+ `SocialStateStore` + 默认非直签多 `loginType` 模式 |
| **`B45`** | `ateng-boot-sms` / `web` | Wave 2 `ext-auth-otp`（并行优化） | ⚪ 已建单（[`#1208`](https://github.com/atengk/ateng-boot/issues/1208)） | 验证码与限流键支持可选 `tenantId`/`namespace` 隔离、拆分独立 IP 限流阈值配置及 `prod` 环境禁 `mock` 巡检与防呆 |
| **`B46`** | `ateng-boot-mail` | Wave 2 `ext-auth-otp`（并行优化） | ⚪ 已建单（[`#1209`](https://github.com/atengk/ateng-boot/issues/1209)） | 修复仅开启 `sandbox.log-only=true` 或 `allow-empty-accounts=true` 且无真实账号时 `sendInternal` 先调 `resolveAccount()` 抛 `MAIL_ACCOUNT_NOT_FOUND` 缺陷 |
| **`B47`** | `ateng-boot-job-snail` | 底座质量加固（`ext-job-snail` 已裁出） | ⚪ 已建单（[`#1210`](https://github.com/atengk/ateng-boot/issues/1210)） | 修复 `SnailJobProperties.server` 默认值引发未配置假激活 `Health.down()`、`namespace`/`token` 默认值强覆写、多节点 CSV 截断、优雅停机顺序倒挂（补齐 `PreStop`）与入参上下文信任缺陷 |
| **`B48`** | `ateng-boot-job-xxl` | 底座质量加固（`ext-job-xxl` 已裁出，供下游按需选用） | ⚪ 已建单（[`#1211`](https://github.com/atengk/ateng-boot/issues/1211)） | 修复 `glueEnabled` 默认开启缺开关、`extractTenantId` 误吞普通入参、`LocalWatchdog` 线程丢 `XxlJobContext`、`AtengEmbedServer` 线程池 `core=0` 串行瓶颈、指标高基数缓存及旁路边界 6 项缺陷 |

---

## 6. 下游实施子波次（`Spec 7A ➔ 7B ➔ 7C`）与发版锁版硬门禁

1. **`Spec 7A` — 认证共享内核深接缝 + `ext-auth-otp`（首波优先推进）**：
   - **准入门禁**：无强底座重构阻塞，立即可开详规与编码；同步落地 `AdminLoginRequest.extras`、`AuthKernelSupport`、`AuthPostAuthenticateHook`、`RemoteUserService#getAuthUserByPhone/Email`、双轨 `login-tab` 壳位、自研端 `guards.ts` 修复与 `ext-auth-otp` 双端双态全链路（`B45`/`B46` 在上游并行推进，底座发版后按需清理或对齐）。
2. **`Spec 7B` — `ext-job-local`（第二波推进）**：
   - **准入门禁**：须等待 **`B38`**（[`#1206`](https://github.com/atengk/ateng-boot/issues/1206)）在 `ateng-boot dev` 闭环并刷新本地递进 `-SNAPSHOT`（同时落地 `RemoteTenantService#listAvailableTenantIds`）。
3. **`Spec 7C` — `ext-auth-social`（第三波推进）**：
   - **准入门禁**：须等待 **`Spec 7A`** 认证共享内核接缝落地，且 **`B39`**（[`#1207`](https://github.com/atengk/ateng-boot/issues/1207)）在 `ateng-boot dev` 完成重构与依赖清理（经递进 `-SNAPSHOT` 验证无 Jackson 3.x / Guava 残留）。
4. **发版锁版硬门禁**：严格遵守 [`foundation-first-gate.md`](../agents/foundation-first-gate.md) —— `dev` 分支允许依赖底座 `-SNAPSHOT` 推进开发、测试与关单；**任何向 `main` 合入与正式发版前必须待 `ateng-boot` 发布正式版本并在 `ateng-solid-server/pom.xml` 锁回正式版本号**。
