# Phase 2 Wave 2 认证与第三方登录扩展接缝调研报告（R2 / #161）

> **调研工单**：R2（#161）｜Wave 2（`ext-auth-otp` 短信/邮箱验证码登录 & `ext-auth-social` 第三方社交登录）前置技术可行性与接缝调研  
> **调研时间**：2026-12-06  
> **核查基线**：`ateng-boot` (`1.2.1` 源码树)、`ateng-solid-server` (`1.1.0`，引用 `ateng-boot.version=1.2.2-SNAPSHOT` / `ateng-cloud.version=1.1.2-SNAPSHOT`)、`ateng-solid-admin-web`、`ateng-solid-admin-web-vben`、`scripts/customize` 全部一手源码及 7 大平台官方一级 OAuth2 / OIDC 文档  
> **前序输入**：[R1 底座能力盘点](./phase2-boot-1.2.1-extension-capabilities.md)、[Wave 1 扩展接缝与 Cloud 约束](../phase2-pluggable-extensions-blueprint.md)、[底座增强清单](../foundation-enhancements-checklist.md)

---

## 执行摘要（Executive Summary）

本次围绕 Wave 2 认证域扩展（`ext-auth-otp` 与 `ext-auth-social`）完成五维一手源码穿透核查，核心结论如下：

1. **`ateng-boot-sms` 存在多租户键缺失、IP 误伤与生产 Mock 防呆盲区（需推进新增底座通用增强，待 G5 统一编号提单）**：
   - `SmsVerifyCodeTemplate` 与 `RedisSmsRateLimiter` 的 Redis 键（`ateng:sms:code:{phone}:{bizType}`、`ateng:sms:rate:verify:{phone}`、`ateng:sms:rate:verify:ip:{ip}`）**均无 `tenantId` 维度**；当未装配 `StringRedisTemplate` 时降级为单机有界 `ConcurrentHashMap`（上限 `50,000`），多实例集群下会彻底失效。
   - `SmsRateLimiter.acquire(namespace, phone, ip)` 对 `verify:ip:{ip}` 复用与手机号完全相同的 `1/分钟、5/小时、10/天` 极严阈值，企业 NAT 出口或集中测试机房极易大面积误伤熔断。
   - `ateng.boot.sms.enabled` 默认 `true`、`default-channel` 默认 `"mock"`，`MockSmsProvider` 无条件注册且 `SmsChannelRegistry.get("mock")` 永不失败并固定返回 `SmsResult.success=true`；同时 `ProductionSanityChecker` 对 `sms` 零检查，**生产漏配通道会静默放行“虚假发信成功”**，在 OTP 登录场景等同于重大认证旁路/业务假死隐患。
2. **`ateng-boot-mail` 依赖条件装配、存在无账号沙箱 Bug，且邮箱 OTP 不宜耦合 `ateng-boot-sms`**：
   - `AtengMailAutoConfiguration` 受 `MailConfiguredCondition` 守卫，未配置邮箱时不注册 `MailTemplate` Bean，上层必须统一使用 `ObjectProvider<MailTemplate>` 弱注入，否则启动即炸。
   - 当仅开启 `sandbox.log-only=true` 或 `allow-empty-accounts=true` 而未配置账号时，`MailConfiguredCondition` 会放行装配，但 `MailTemplate.sendInternal` 在执行拦截器之前先调用 `resolveAccount()` 并抛出 `MAIL_ACCOUNT_NOT_FOUND`。
   - `MailTemplateProperties.htmlEscape` 默认 `false`，HTML 邮件模板中未转义动态变量存在注入风险；`ateng-boot-mail` 无任何验证码状态机，**应由 `ext-auth-otp` 独立抽象通用 `OtpCodeStore`（Redis Lua + 有界内存，天然带 `tenantId` 隔离）与双通道 `OtpChannelSender`**，避免在 `ateng-boot-sms` 上强挂邮箱语义。
3. **`ateng-boot-social` 必须完成 `B39` 去重型依赖重构并改造成非直签解析态**：
   - `ateng-boot-bom` 目前向全仓全局覆写 `commons-lang3:3.18.0` 与 `jackson-annotations:2.22`，且 `ateng-boot-social` 直接引入 `dromara-anduin:2.3.0`、`guava:33.4.0-jre`、`tools.jackson.core:jackson-databind:3.2.4`（Jackson 3.x）、`commons-collections4:4.4` 与 `caffeine`；但底层 `SpringRestClientHttpImpl` 已经完全基于 Spring 6 `RestClient` 写出，可直接转正替换 Anduin。
   - 现网 `SocialAuthTemplate` 默认依赖 `SaTokenSocialSessionManager` 在换码后直接调用 `LoginHelper.login` 且 `SocialAuthController` 硬编码 `StpUtil`（忽略 `loginType = "admin"`），无法接入 `ateng-solid` 的 `AuthService` 租户解析、防爆破锁定与双阶段绑定工作流；`B39` 应抽象 `SocialOAuthProvider` SPI + PKCE/State 存储 + 非直签纯用户信息返回。
4. **`ateng-solid-server` 存在请求 DTO 强校验阻塞、`RemoteUserService` 缺按手机/邮箱查询及 `cloud-auth` 无库硬红线**：
   - `AdminLoginRequest` 对 `username`/`password` 标有 `@NotBlank`，且 `AuthService.buildGrantCommand` 仅透传 `tenantIdHeader`，导致非密码 `AuthGrantHandler` 无法直接通过标准 `/admin/auth/login` 入口接管参数。
   - `sys_user` 已建有 `(tenant_id, phone, deleted)` 与 `(tenant_id, email, deleted)` 唯一索引及 `ContactFieldCrypto` 确定性加密检索辅助方法，但 `RemoteUserService`（及其 Cloud 门面 `RemoteUserDubboFacade`）仅有按用户名/ID 查询接口，**缺按 `(tenantId, phone)` 与 `(tenantId, email)` 查询的远程契约**。
   - **最关键架构红线**：`CloudAuthArchitectureGuardTest` 严禁 `cloud-auth` 含 DB/JDBC/Flyway/Mapper/`@DubboService`，`CloudExtensionCatalogProvider.listBeforeLoginDescriptors()` 又要求登录前可见扩展必须装配在 `cloud-auth` 本地（零跨服 RPC），而 `CloudSystemArchitectureGuardTest` 强制 `cloud-system` 仅允许为 `system-api` 中 `Remote*Service` 暴露 `@DubboService`。因此 `ext-auth-social` 若引入 `ext_user_social` 持久化表，**不能把 Mapper/Flyway 直接放进挂载于 `cloud-auth` 的单一模块**，必须做好纯协议登录侧与 `system-api` / `cloud-system` 持久化侧的跨壳解耦，并同步维护网关 `exclude-paths` 与 `SolidSecurityWebMvcConfigurer`。
5. **双轨管理端具备三壳位与公开路由基础，但多方式登录切换与静默残余 Token 边界需补齐**：
   - 两套前端均已实现 `SolidSlotRegistry`、`login-extra` / `profile-tab` 插槽及 `getPublicRoutes()`，但 `login-extra` 位于原账号密码 `<el-form>` 下方，若要做“账密 / 验证码”主表单页签切换，需在登录视图与 `AdminLoginRequest` 上做最小可扩展接缝。
   - 自研端 `router/guards.ts` 在浏览器持有旧/失效 Token 时，访问 `extensionPublic: true` 的 OAuth 回调页会先触发 `fetchUserInfo()` 并在 401 时强跳 `/login`，易打断社交登录回调换码（VBen 端 `ignoreAccess` 直接放行则无此问题）。
   - `scripts/customize` 已内建 `hostDependencies`（含 `cloud-auth`）、`gatewayExcludePaths`、`securityExcludePaths`、`jsMarkerBlocks` 及底座锚点豁免机制，Wave 2 扩展只要按规范包裹围栏即可实现零残留物理裁剪。

---

## 1. `ateng-boot-sms` 一手源码深度核查

### 1.1 自动装配开关与默认装配行为

- **默认开启**：`SmsProperties` 中 `enabled` 默认值为 `true`，`defaultChannel` 默认值为 `"mock"`（`ateng-boot/ateng-boot-sms/src/main/java/io/github/atengk/boot/sms/properties/SmsProperties.java:L26-L31`）。
- **无配置即装配**：`AtengSmsAutoConfiguration` 使用 `@ConditionalOnProperty(prefix = "ateng.boot.sms", name = "enabled", havingValue = "true", matchIfMissing = true)`（`ateng-boot/ateng-boot-sms/src/main/java/io/github/atengk/boot/sms/config/AtengSmsAutoConfiguration.java:L58`）。这意味着只要工程类路径引入 `ateng-boot-sms`，即使 YAML 完全未声明 `ateng.boot.sms.*`，也会自动激活整套 SMS 基础设施。

### 1.2 `SmsVerifyCodeTemplate` 存储、限流、防爆破与原子核销细节

1. **前置依赖与存储降级机制**：
   - `ateng-boot/ateng-boot-sms/pom.xml:L19-L51` 仅强依赖 `ateng-boot-core`、`spring-boot-autoconfigure` 与 `spring-web`（`RestClient`）；`spring-boot-starter-data-redis`、`spring-tx`、`jakarta.servlet-api` 均为 `<optional>true</optional>`。
   - `AtengSmsAutoConfiguration` 中的 `RedisSmsConfiguration`（`ateng-boot/ateng-boot-sms/src/main/java/io/github/atengk/boot/sms/config/AtengSmsAutoConfiguration.java:L512-L540`）仅当容器存在 `StringRedisTemplate` Bean 时装配 `RedisSmsVerifyCodeRepository` 与 `RedisSmsRateLimiter`。
   - 若缺失 `StringRedisTemplate`，`InMemorySmsConfiguration`（`ateng-boot/ateng-boot-sms/src/main/java/io/github/atengk/boot/sms/config/AtengSmsAutoConfiguration.java:L627-L680`）自动降级为 `InMemorySmsVerifyCodeRepository` 与 `InMemorySmsRateLimiter`：
     - 内存存储采用 `ConcurrentHashMap` + 单机定时惰性清理，最大条目数受 `ateng.boot.sms.guard.in-memory-max-entries`（默认 `50_000`，见 `SmsGuardProperties.java:L81`）限制，**满额后仅打印警告日志而非逐出老记录或抛出异常**，在多实例部署时各节点内存孤岛导致验证码发在 A 节点、核销落在 B 节点必失败，且限流/防爆破计数各自为战。
2. **Redis 键结构与租户隔离缺失实证**：
   - `RedisSmsVerifyCodeRepository`（`ateng-boot/ateng-boot-sms/src/main/java/io/github/atengk/boot/sms/repository/RedisSmsVerifyCodeRepository.java:L28,L82-L97,L194-L196`）的 Key 固定为 `ateng:sms:code:{phone}:{bizType}`（`bizType` 缺省为 `"default"`），底层使用 Redis Hash 存储 `code`、`resendAfter`、`remainingAttempts`、`frozen`，并通过 `expire` 绑定 TTL（默认 `5m`）。
   - `RedisSmsRateLimiter`（`ateng-boot/ateng-boot-sms/src/main/java/io/github/atengk/boot/sms/limiter/RedisSmsRateLimiter.java:L25,L94-L127`）使用 `ateng:sms:rate:{key}`。当 `SmsVerifyCodeTemplate` 调用 `rateLimiter.acquire("verify", phone, ip)`（`SmsVerifyCodeTemplate.java:L112` -> `SmsRateLimiter.java:L67-L73`）时，分别申请 `"verify:" + phone` 与 `"verify:ip:" + ip.trim()` 两个 Key，**全链路均未嵌入 `tenantId`**。
   - **安全与业务影响**：多租户场景下，若同一手机号注册于租户 A 与租户 B，不仅验证码互相覆盖、核销互抢，在租户 A 触发限流或冻结也会连带封锁租户 B。
3. **冷却、频控、发送回滚与 Lua 防爆破核销流程**：
   - **发送前检验**：`SmsVerifyCodeTemplate.send`（`ateng-boot/ateng-boot-sms/src/main/java/io/github/atengk/boot/sms/template/SmsVerifyCodeTemplate.java:L100-L165`）先后执行：
     1. `repository.checkCooldown(phone, bizType)`（`L107`）：校验 `resendAfter` 时间戳，默认 `resendInterval = 60s`（`SmsVerifyCodeProperties.java:L26-L38`），未到冷却期抛 `SmsVerifyCodeException(SMS_RATE_LIMIT_EXCEEDED = 5802)`；
     2. `rateLimiter.acquire("verify", phone, ip)`（`L112`）：底层 `SmsRateLimitProperties` 默认 `perMinute = 1`、`perHour = 5`、`perDay = 10`（`SmsRateLimitProperties.java:L21-L31`）。**关键缺陷**：手机号与客户端 IP 共享同一个 `SmsRateLimitProperties` 对象（即同享 `5/小时、10/天` 上限），当多人从同一企业网关 NAT 或代理出口访问时极易被 IP 维度秒封；另 `RedisSmsRateLimiter` 在 Redis 异常时采用 Fail-Open（`L124-L126`）；
     3. `repository.save(...)` 落盘后再调用 `smsTemplate.sendTemplate(...)`；若短信渠道抛出异常或返回失败，`catch`/`else` 会执行 `repository.remove(phone, bizType)`（`L150-L162`）回滚验证码与冷却，**但已消耗的 `rateLimiter` 小时/天配额不退还**。
   - **核销防爆破与原子防重放**：`RedisSmsVerifyCodeRepository.VERIFY_LUA`（`RedisSmsVerifyCodeRepository.java:L31-L59`）以单条 Lua 脚本原子完成校验、失败扣减与成功删除：
     - Key 不存在或已过期（`-1`）➔ `SMS_VERIFY_CODE_INVALID (5803)`；
     - 已处于冻结状态 `frozen == "1"`（`-2`）➔ `SMS_VERIFY_CODE_FROZEN (5804)`；
     - 验证码匹配（忽略大小写，`1`）➔ Lua 内直接 `DEL key`，天然防重放并发双花；
     - 错误且 `remainingAttempts` 归零（`-3`）➔ `HSET frozen '1'`，抛 `SMS_VERIFY_CODE_FROZEN (5804)`；
     - 错误且仍有剩余次数（`-4`）➔ 扣减 `remainingAttempts`（默认上限 `5`，见 `SmsVerifyCodeProperties.java:L34`），抛 `SMS_VERIFY_CODE_INVALID (5803)`。
   - 错误码体系定义于 `SmsResultCode.java:L20-L60`，占用底座区间 `5801`~`5809`。

### 1.3 `defaultChannel = "mock"` 与生产环境防呆现状

核查 `ateng-boot-sms` 与 `ateng-boot-web` 全部源码，生产环境误启用 Mock 存在明显防呆盲区：

1. **无条件 Mock 通道兜底**：`AtengSmsAutoConfiguration`（`L72-L77`）无任何 `@Profile` 或环境变量限制地注册 `MockSmsProvider` Bean；同时 `SmsChannelRegistry`（`ateng-boot/ateng-boot-sms/src/main/java/io/github/atengk/boot/sms/registry/SmsChannelRegistry.java:L185-L193,L206-L209`）针对 `"mock"`（大小写不敏感）内置硬编码回退——即使 `channels` 未配置任何渠道，`contains("mock")` 恒返回 `true` 并动态构造 `SmsSupplier.MOCK` 通道对象。
2. **返回“假成功”结果**：`MockSmsProvider`（`ateng-boot/ateng-boot-sms/src/main/java/io/github/atengk/boot/sms/provider/MockSmsProvider.java:L64-L111`）仅打印脱敏 INFO 日志并调用 `SmsResult.mock(...)`（`SmsResult.java:L99-L111`），返回 `success = true`、`deliveryStatus = SmsDeliveryStatus.MOCKED`、`rawCode = "OK"`。
3. **`ProductionSanityChecker` 完全未覆盖 SMS**：检查 `ateng-boot/ateng-boot-web/src/main/java/io/github/atengk/boot/web/ready/ProductionSanityChecker.java:L83-L111`，该启动巡检器目前仅检测 `SpringDoc`、`Knife4j`、`payload-log` 及 `h2.console`，**对 `ateng.boot.sms.default-channel=mock`、`MockSmsProvider` 及 `ateng.boot.sms.sandbox.enabled=true` 零检查**。
4. **安全风险结论**：在 `prod` Profile 下，若运维漏配置真实短信网关（如阿里云/腾讯云密钥），系统既不会启动报错，也不会发送失败回滚，而是直接签发验证码并在控制台打印日志后返回 HTTP 200，构成严重的生产故障与潜在伪认证隐患（若有人能访问日志即等于拿到万能登录码）。

### 1.4 建议向底座提出的 `ateng-boot-sms` 新增通用增强清单（待 G1/G5 收口编号）

1. **租户与业务命名空间支持**：为 `SmsVerifyCodeTemplate` / `SmsVerifyCodeRepository` / `SmsRateLimiter` 增加可选 `namespace` 或 `tenantId` 维度的重载或上下文隔离（不破坏已有方法签名），防止跨租户验证码与限流计数串号。
2. **IP 维度独立限流配置**：在 `SmsRateLimitProperties` 中拆出独立的 `ipPerMinute` / `ipPerHour` / `ipPerDay`（或支持关闭/放宽 NAT IP 校验），与单手机号频控解耦。
3. **`prod` 环境禁 Mock / 防呆机制**：
   - 在 `SmsProperties` 增加 `allowMockInProd`（默认 `false`）或由 `AtengSmsAutoConfiguration` + `ProductionSanityChecker` 在激活 `prod` Profile 且 `defaultChannel` 为 `mock` 或 `sandbox.enabled=true` 时触发强制启动失败（Fail-Fast）或 `WARN/ERROR` 熔断告警，并允许禁用 `MockSmsProvider` 兜底注册。

---

## 2. `ateng-boot-mail` 一手源码深度核查

### 2.1 `MailConfiguredCondition` 装配边界与弱注入约束

1. **六路探测条件**：`AtengMailAutoConfiguration`（`ateng-boot/ateng-boot-mail/src/main/java/io/github/atengk/boot/mail/autoconfigure/AtengMailAutoConfiguration.java:L82-L86`）挂载 `@ConditionalOnClass(JavaMailSender.class)`、`@ConditionalOnProperty(prefix = "ateng.boot.mail", name = "enabled", havingValue = "true", matchIfMissing = true)` 及 `@Conditional(MailConfiguredCondition.class)`。
2. **实际匹配逻辑**（`ateng-boot/ateng-boot-mail/src/main/java/io/github/atengk/boot/mail/autoconfigure/MailConfiguredCondition.java:L40-L91`）：以下 6 项满足任意一项即放行装配，否则**跳过整个自动装配（不注册 `MailTemplate` Bean）**，仅打印一条警告日志：
   - `ateng.boot.mail.host` 非空；
   - `ateng.boot.mail.accounts` 映射非空；
   - `spring.mail.host` 非空；
   - `ateng.boot.mail.allow-empty-accounts=true`；
   - `ateng.boot.mail.sandbox.enabled=true` **且** `ateng.boot.mail.sandbox.log-only=true`；
   - 容器已注册自定义 `MailAccountProvider` Bean（在 `REGISTER_BEAN` 阶段评估）。
3. **上层注入约束**：由于默认无 SMTP 配置的开箱环境（如本地开发、CI 或仅启用短信不启用邮件的场景）不会装配 `MailTemplate`，`ext-auth-otp` 及任何消费侧 **严禁使用强制构造函数注入 `MailTemplate`**，必须统一声明为 `ObjectProvider<MailTemplate>` 并在发送前显式判空返回明确错误码（如“未配置邮件发送服务”）。
4. **源码级隐蔽缺陷实证**：即使通过第 4 项（`allow-empty-accounts=true`）或第 5 项（`sandbox.enabled=true` + `sandbox.log-only=true`）绕过了 `MailConfiguredCondition`，`MailTemplate.sendInternal`（`ateng-boot/ateng-boot-mail/src/main/java/io/github/atengk/boot/mail/template/MailTemplate.java:L259,L426-L435`）中**先调用 `resolveAccount(message)` 解析发信账号，随后才在 `prepareForDelivery` 中执行 `applyInterceptors`（含 `MailSandboxInterceptor` 的 `logOnly` 拦截）**。在无任何真实账号的情况下，`MailAccountRegistry.getDefault()`（`MailAccountRegistry.java:L133-L142`）会直接抛出 `MailSendException(MAIL_ACCOUNT_NOT_FOUND)`，导致 `sandbox.log-only` 单独开启却不配假账号时无法空跑。

### 2.2 同步、异步与事务提交后发信异常语义

- **同步发送**：`MailTemplate` 对底层 `MailException` / `MessagingException` 通过 `mapPhysicalException` 统一映射为 `MailSendException`（携带 `MailResultCode`：`40001-40009`、`50001-50003`），并触发熔断保护 `triggerFailureSafetyNet`（`MailTemplate.java:L388-L395,L456-L470`）。
- **异步发送（`sendAsync` / `sendTemplateAsync`）**：
  - 前置校验（如 `message == null` 或 `ateng.boot.mail.async.enabled=false` 导致 `executor == null`）会**在调用线程直接同步抛出异常**；真正进入线程池后若发送失败，则将异常包装进返回的 `CompletableFuture`（以 `CompletionException` / `MailSendException` 形式体现，`MailTemplate.java:L808-L829`）。
  - `sendTemplateAsync`（`MailTemplate.java:L1585-L1588`）会先**同步执行** `renderTemplate(...)`（渲染报错立即同步抛出 `MAIL_TEMPLATE_RENDER_ERROR`），然后再调用 `sendHtmlAsync` 提交异步发信。
- **事务提交后发送（`*AfterCommit`）**：在事务同步回调内部捕获所有发信异常并仅打印日志（`MailTemplate.java:L2603-L2625`），**异常绝不会再抛出给调用方**。对于需要向前端反馈发信结果并在失败时回滚 OTP 状态码/冷却的登录场景，**必须使用同步发信或自行监听 `CompletableFuture` 结果，严禁使用 `*AfterCommit`**。

### 2.3 模板渲染与 SSTI / HTML 注入风险

1. **路径穿越已防护**：`MailTemplateResourceUtil.java:L206-L214` 对模板名中的 `..` 与 `\0` 做了校验拦截。
2. **默认未开启 HTML 转义（XSS/HTML 注入面）**：`MailTemplateProperties.htmlEscape` 默认值为 `false`（`ateng-boot/ateng-boot-mail/src/main/java/io/github/atengk/boot/mail/properties/MailTemplateProperties.java:L19`），且 `MailTemplate.sendTemplate` 固定以 `isHtml = true` 投递；`SimpleMailTemplateRenderer`（`SimpleMailTemplateRenderer.java:L24,L32-L34,L55-L61,L71-L82`）默认不对 `${var}` 做 HTML 实体转义（即使配置开启 `html-escape=true`，`$!{var}` 语法仍刻意绕过转义）。若模板中插入了外部可控字段（如租户名称、用户昵称或登录请求来源），会直接产生 HTML 邮件钓鱼/样式篡改风险。
3. **内联启发式与 SSTI 风险**：`SimpleMailTemplateRenderer.loadTemplate`（`SimpleMailTemplateRenderer.java:L103-L133`）规定：若 `templateName` 包含 `<`、`\n`、`${`、`$!{` 且不以 `.html/.htm/.ftl` 结尾，即将其作为**内联字符串模板**直接求值（配合反射调用模型 Getter）。若工程额外引入了可选依赖 `thymeleaf-spring6` 或 `freemarker`，则 `ThymeleafMailTemplateRenderer` / `FreemarkerMailTemplateRenderer` 会启动完整模板引擎，一旦 `templateName` 或动态模板内容可由租户后台自由配置，即存在 SSTI（服务端模板注入）高危风险。
4. **安全基线建议**：OTP 验证码邮件正文禁止拼接未转义用户输入；若仅发纯固定 6 位数字验证码+系统品牌名+有效期分钟数，推荐采用固定白名单模板或强制开启 `htmlEscape=true` 并过滤品牌/租户展示文本。

### 2.4 邮箱 OTP 承载架构研判（`ateng-boot-sms` vs 独立通用存储）

- **结论**：**绝对不应将邮箱验证码挂靠或强耦合至 `ateng-boot-sms`（`SmsVerifyCodeTemplate`）**。理由如下：
  1. `ateng-boot-sms` 的核心接口 `SmsVerifyCodeTemplate` 在方法签名、异常类（`SmsVerifyCodeException`）、错误码（`5801`~`5809`）、黑名单/号码归属地归一化（`SmsPhoneNormalizer`）均强绑定手机号码语义；硬把邮箱地址传入 `phone` 参数会污染短信预算指标并受 `SmsGuardProperties` 干扰，且目前无租户维度隔离。
  2. `ateng-boot-mail` 定位为通用邮件发送器，内部零验证码或限流存储逻辑，保持无状态最轻量化。
  3. **推荐设计**：在 `ateng-solid-ext-auth-otp` 模块内部自建领域内聚的 **通用 `OtpCodeStore` + 双通道 `OtpChannelSender`**：
     - `OtpCodeStore`：面向 `(tenantId, channel, bizType, target)` 四维建模，内置与底座同等安全的 Redis Lua 原子脚本（冷却检查、错误次数上限冻结、成功即原子 `DEL`）及可配置有界 `ConcurrentHashMap` 单机降级（`prod` 环境下无 Redis 应显式告警或按需拦截），彻底摆脱跨租户串号和 NAT IP 连坐误伤。
     - `OtpChannelSender`：分别封装 `SmsOtpChannelSender`（可选注入 `ObjectProvider<SmsTemplate>`，仅复用 `SmsTemplate` 纯发信能力或由开关显式控制）与 `EmailOtpChannelSender`（可选注入 `ObjectProvider<MailTemplate>`），使短信与邮箱通道完全平行、独立启停与可插拔。

---

## 3. `ateng-boot-social` 一手源码、`B39` 重构基线与 7 大平台协议核查

### 3.1 依赖入侵与版本覆写全量清单

核查 `ateng-boot/pom.xml`、`ateng-boot/ateng-boot-bom/pom.xml` 与 `ateng-boot/ateng-boot-social/pom.xml`，现有依赖污染分布如下：

| 作用域 | 坐标 / 属性 | 版本 | 污染类型与实证来源 |
| :--- | :--- | :--- | :--- |
| **全局 BOM 覆写** | `org.apache.commons:commons-lang3` | `3.18.0` | 在 `ateng-boot/pom.xml:L113-L115` 与 `ateng-boot-bom/pom.xml:L352-L358` 全局声明，**强制覆盖 Spring Boot 3.3 原生托管的 `3.14.0`**，波及全部 `ateng-solid` 模块 |
| **全局 BOM 覆写** | `com.fasterxml.jackson.core:jackson-annotations` | `2.22` | 在 `ateng-boot/pom.xml:L116-L119` 与 `ateng-boot-bom/pom.xml:L359-L364` 全局声明，**强制跨主次版本覆盖 Spring Boot 3.3 托管的 Jackson `2.17.3`**，仅因迁就 `tools.jackson` 引入风险极高 |
| **BOM 托管声明** | `org.dromara.anduin:dromara-anduin` | `2.3.0` | 登记于 `ateng-boot/pom.xml:L107,L217-L220` 与 `ateng-boot-bom/pom.xml:L217-L220` |
| **Social 直接传递** | `org.dromara.anduin:dromara-anduin` | `2.3.0` | `ateng-boot/ateng-boot-social/pom.xml:L28-L31`；间接拉入下述多套异构工具库 |
| **Social 直接/显式** | `org.apache.commons:commons-collections4` | `4.4` | `ateng-boot/ateng-boot-social/pom.xml:L32-L35`（`Anduin` 等生态强依赖） |
| **Social 直接/显式** | `com.google.guava:guava` | `33.4.0-jre` | `ateng-boot/ateng-boot-social/pom.xml:L36-L40`；且源码直接 import Checker Framework `@NonNegative`（来自 Guava 传递依赖） |
| **Social 直接/显式** | `tools.jackson.core:jackson-databind` | `3.2.4` | `ateng-boot/ateng-boot-social/pom.xml:L45-L49`；将 **Jackson 3.x (`tools.jackson.*`)** 与 Boot 3.3 默认 Jackson 2.x 并存混用 |
| **Social 直接/显式** | `com.github.ben-manes.caffeine:caffeine` | BOM 托管 | `ateng-boot/ateng-boot-social/pom.xml:L55-L58`，仅用于单机 State / BindTicket 缓存 |

### 3.2 `ateng-boot-social` 源码耦合点与可复用资产诊断

1. **Anduin 深度耦合点（需在 `B39` 中全面剥离）**：
   - 全模块共有 14 个类直接 import `org.dromara.anduin.*`，包括 `AtengSocialAutoConfiguration.java:L20-L22,L48`、`SocialAppFactory.java:L12-L22,L50-L53,L153-L178`、`SocialAuthTemplate.java:L32-L37`、`SocialUser.java:L7-L8,L127,L223` 等。
   - `AnduinHttpBridge.java:L4-L5,L26` 甚至通过**暴力反射修改 `UnifiedHttpClient.httpClientAdapter` 静态字段**来桥接 Spring `RestClient`。
   - `SocialUser.java:L9,L234-L270` 的 `rawUserInfo` 字段强绑定 `tools.jackson.databind.JsonNode`，一旦去除 Jackson 3.x 将直接破坏签名。
   - `InMemorySocialAuthStateCache.java:L3-L5,L8` 与 `InMemoryBindTicketStore.java:L3-L5,L8` 依赖 `caffeine` 及 `org.checkerframework.checker.index.qual.NonNegative`。
2. **会话接管与控制器耦合缺陷**：
   - `AtengSocialProperties.java:L27,L105` 中 `enabled` 默认 `true`、`controller.enabled` 默认 `false`。
   - `SaTokenSocialSessionConfiguration.java:L20-L28` 只要类路径存在 `LoginHelper` 即自动装配 `SaTokenSocialSessionManager`；在 `SocialAuthTemplate.login` / `directLogin` / `bind`（`SocialAuthTemplate.java:L401,L915,L931`）中，**一旦存在 `SocialSessionManager`，会在模块内部自动签发 Sa-Token 会话**，从而绕过上层 `ateng-solid` 的 `AuthService` 租户状态核验、密码过期提醒、登录审计事件和防爆破锁。
   - `SocialAuthController.java:L253` 的 `SaTokenAccessor` **硬编码 `StpUtil.isLogin()` / `StpUtil.getLoginIdAsString()`**，未感知 `loginType`（如 `ateng-solid` 使用 `"admin"`），且方法上未标注 `@Anonymous` 与 `@SaCheckLogin`。
3. **可直接保留升级的优良基座资产**：
   - `SpringRestClientHttpImpl.java:L128-L143,L227-L271` **本身已完整基于 Spring 6 `RestClient` 实现**，内置 `SimpleClientHttpRequestFactory` 连接/读取超时、HTTP 代理、`SocialTraceInterceptor`（透传 `X-Trace-Id`）及按 `appKey` 隔离的 `RestClient` 缓存；重构 `B39` 时只需将 HTTP Client 接口收归 `ateng-boot-social` 自有 SPI，即可实现零 Anduin 依赖平移。
   - `SocialAuthTemplate.getSocialUser(...)` / `getDirectSocialUser(...)`（`SocialAuthTemplate.java:L630-L672`）**已具备“只换码拉取 `SocialUser` 不自动签发会话”的旁路入口**，这是上层双阶段绑定与 `AuthGrantHandler` 集成的理想设计基线。

### 3.3 `B39` 轻量重构技术接口输入建议

建议 `B39` 对 `ateng-boot-social` 做彻底去重型依赖重构，输出供 `ateng-solid-ext-auth-social` 安全复用的最小内核：

1. **依赖收敛**：移除 `dromara-anduin`、`guava`、`commons-collections4`、`tools.jackson.core:jackson-databind` 及全局 BOM 对 `commons-lang3:3.18.0` / `jackson-annotations:2.22` 的强覆盖；统一复用 Boot 3.3 原生 Jackson 2.x（`ObjectMapper` / `JsonNode`）、`ateng-boot-core` `JsonUtil` 与 `ConcurrentLruCache`（替代 Caffeine），单机/集群状态存续复用 `StringRedisTemplate` + 轻量有界内存实现。
2. **精简 SPI 与标准化模型**：
   - 定义 `SocialOAuthProvider`（单向职责：`String providerType()`、`String buildAuthorizeUrl(SocialAuthorizeRequest)`、`SocialUser exchangeUser(SocialCallbackRequest)`，内部全权使用 Spring 6 `RestClient` 完成 `code` 换 `token` 与 `userinfo` 拉取、以及可选 PKCE `code_verifier` 校验与 OIDC `id_token` 基础解析）。
   - `SocialUser` 移除 `AuthUser` 与 Jackson 3.x 类型依赖，`rawAttributes` 收敛为 `Map<String, Object>` 或 Boot 2.x `JsonNode`；统一标准化字段：`provider`、`tenantScopeId`（如企业微信 `corpid` / OIDC `iss`）、`unionId`、`openId`、`providerUserId`（规范后用于唯一绑定主键的推荐值）、`nickname`、`avatar`、`email`、`emailVerified`、`phone`、`phoneVerified`、`token`。
3. **非直签纯解析模式优先 + 多 `loginType` 支持**：
   - 新增开关 `ateng.boot.social.session.auto-issue=false`（或默认装配 `NoopSocialSessionManager`，由 `ateng.boot.social.session.enabled=true` 显式开启），默认仅作为纯粹的 OAuth2/OIDC 协议客户端与 State 防篡改校验器运行，交由 `ateng-solid` 认证核签发最终 Sa-Token 会话。
   - 若开启内置 `SaTokenSocialSessionManager`，支持配置或每次调用显式指定 `loginType`（不再硬编码 `StpUtil`），并支持通过自定义 `SocialStateStore`（默认校验单次消费 + TTL + 防 CSRF `state`）携带脱敏元信息（如 `tenantId`、`mode=login|bind`、`redirectUri`、PKCE `codeVerifier`）。

### 3.4 七大平台官方一级 OAuth2 / OIDC 协议实证对比矩阵

以下 7 类平台全部经由官方一级文档与协议端点检索核实（含各平台跨应用唯一标识稳定性与联系信息获取前置约束）：

| 平台 | 授权 / 扫码端点 | Token 与身份端点 | State / PKCE 支持 | 跨应用 `unionid` vs 本地标识（推荐绑定主键） | 邮箱 / 手机号获取前置条件与注意事项 | 官方一级文档参考 URL |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **1. 企业微信（扫码登录）** | `https://login.work.weixin.qq.com/wwlogin/sso/login`（或 `@wecom/jssdk` `createWWLoginPanel`；参数 `login_type=CorpApp\|ServiceApp`） | 自建：先 `GET https://qyapi.weixin.qq.com/cgi-bin/gettoken` 获取应用 `access_token`，再 `GET https://qyapi.weixin.qq.com/cgi-bin/auth/getuserinfo`；第三方服务商：`getuserinfo3rd` | 原生支持 `state`（防 CSRF）；不支持标准 PKCE；`code` 一次性 5 分钟有效且须成员在应用可见范围内 | **自建应用返回 `(corpid, userid)`**（注：`getuserinfo` 返 `userid`，`open_userid` 为服务商跨应用标识）；**多租户场景绝不可只存裸 `userid`，必须组合 `(corpid, userid)` 或服务商 `open_userid`** | 须在授权链接声明 `scope=snsapi_privateinfo`，且在管理后台勾选成员敏感权限，随后持 `getuserinfo` 返回的 `user_ticket` 调用 `POST https://qyapi.weixin.qq.com/cgi-bin/auth/getuserdetail`（第三方为 `getuserdetail3rd`）才返 `mobile`/`email` | `https://developer.work.weixin.qq.com/` |
| **2. 钉钉（新版 OAuth2）** | `https://login.dingtalk.com/oauth2/auth`（`response_type=code`、`scope=openid` 或 `openid corpid`） | `POST https://api.dingtalk.com/v1.0/oauth2/userAccessToken`（JSON camelCase Body）；再 `GET https://api.dingtalk.com/v1.0/contact/users/me`（请求头 `x-acs-dingtalk-access-token`） | 支持 `state`；Token 换取使用应用级 `clientId` + `clientSecret` JSON 请求体 | **`unionId`（同开发者主体下跨应用稳定唯一）** vs `openId`（单应用级隔离）。若带 `scope=openid corpid` 则 `userAccessToken` 同步返 `corpId` | **须在钉钉开放平台申请并审批通过** `Contact.User.Read` 与字段权限 `Contact.User.mobile` 等，否则 `/v1.0/contact/users/me` 不返回 `mobile` / `email`；返回 `stateCode` + `mobile` 需做格式归一化 | `https://open.dingtalk.com/` |
| **3. 飞书（网页应用登录）** | `https://accounts.feishu.cn/open-apis/authen/v1/authorize`（`client_id`、`scope`、`state`，可选 PKCE） | `POST https://open.feishu.cn/open-apis/authen/v2/oauth/token`（支持 `code_verifier`）；用户信息 `GET https://open.feishu.cn/open-apis/authen/v1/user_info`（Bearer `user_access_token`） | **原生支持 `state` 与 PKCE**（`code_challenge` + `code_challenge_method=S256`） | **`union_id`（同一企业/ISV 主体下跨应用唯一）** vs `open_id`（应用内隔离） vs `user_id`（企业工号，需权限） | 须在飞书开放平台开通 `contact:user.base:readonly`（基础资料）及敏感通讯录读取权限，`/authen/v1/user_info` 才返回 `mobile`、`email`/`enterprise_email`；**外部注册或未验证邮箱场景需谨慎核验** | `https://open.feishu.cn/` |
| **4. 微信开放平台（网站扫码）** | `https://open.weixin.qq.com/connect/qrconnect?appid=...&scope=snsapi_login&state=...#wechat_redirect` | `GET https://api.weixin.qq.com/sns/oauth2/access_token`；刷新 `refresh_token`；资料 `GET https://api.weixin.qq.com/sns/userinfo` | 支持 `state`；不支持标准 PKCE；AppSecret 服务端换码 | **`unionid`（同一微信开放平台账号下多应用全局唯一）** vs `openid`（单 `AppID` 隔离）。**前提：网站应用必须绑定至已认证微信开放平台账号才返 `unionid`** | **`snsapi_login` 网站扫码登录不返回手机号与邮箱**（仅返 `openid`、`unionid`、`nickname`、`headimgurl` 等基础展示资料）；无法依赖微信网站扫码直接按手机/邮箱自动匹配已有系统账号，**必须支持扫码后首登绑定或用户先登录后绑定** | `https://open.weixin.qq.com/`、`https://developers.weixin.qq.com/` |
| **5. GitHub OAuth Apps** | `https://github.com/login/oauth/authorize` | `POST https://github.com/login/oauth/access_token`；用户 `GET https://api.github.com/user` | 支持 `state`；**原生支持 PKCE，且仅允许 `code_challenge_method=S256`**（拒绝 `plain`） | **必须使用不可变数字主键 `id`（如 `1`）或全局 `node_id`**；**严禁以 `login`（用户名）作为持久化主键**（GitHub 允许用户随时改名） | 若用户主页设为私有邮箱，`/user` 中 `email` 为 `null`；须申请 `user:email` Scope 并额外调用 `GET https://api.github.com/user/emails`，筛选 **`verified == true && primary == true`** 的邮箱方可用于自动识别或绑定提示 | `https://docs.github.com/en/apps/oauth-apps` |
| **6. Gitee OAuth2 (API v5)** | `https://gitee.com/oauth/authorize` | `POST https://gitee.com/oauth/token`（含 `client_id`、`client_secret`、`redirect_uri`、`code`）；用户 `GET https://gitee.com/api/v5/user` | 支持 `state`；标准 OAuth2 授权码流 | **使用不可变数字用户 `id`**（避免依赖可能变更的 `login` 路径名） | `/api/v5/user` 仅当用户公开邮箱且申请 `user_info` 时可能含邮箱；通常需申请 `emails` Scope 并调用 `GET https://gitee.com/api/v5/emails`（Swagger 文档标注端点 `/v5/emails`）取绑定邮箱列表并检查验证状态 | `https://gitee.com/api/v5/swagger` |
| **7. 标准通用 OIDC** | Discovery 自动发现：`{issuer}/.well-known/openid-configuration` 中的 `authorization_endpoint` | `token_endpoint`（返回 `access_token` + JWT `id_token`）、`userinfo_endpoint`、`jwks_uri`（验签公钥集） | 支持 `state`、`nonce`（防 `id_token` 重放）及 PKCE (`S256`) | **强制使用复合键 `(iss, sub)`**：`sub` 仅在单一 `iss`（Issuer）作用域内全局唯一且永不重分配；**若同时拉取 UserInfo，OIDC Core 5.3.2 规定必须校验 `userinfo.sub == id_token.sub`**，否则丢弃防替换攻击 | 须申请 `email` / `phone` Scope，**且严禁直接采信未验证的 `email` 或 `phone_number` Claim 进行无感合并登录——必须严格校验 `email_verified == true` / `phone_number_verified == true`**，否则存在账号劫持风险 | `https://openid.net/specs/openid-connect-core-1_0.html` |

---

## 4. `ateng-solid-server` 认证内核与 Cloud 跨壳接缝核查

### 4.1 无密码登录请求契约与安全审计链路阻断分析

1. **`AdminLoginRequest` 强校验阻断非密码模式**：
   - `ateng-solid-server/ateng-solid-auth/src/main/java/io/github/atengk/solid/auth/request/AdminLoginRequest.java:L33,L40` 上对 `username` 与 `password` 硬标注了 `@NotBlank`（而 `AuthController.login` 在 `AuthController.java:L79` 触发 `@Valid`）。此外，该请求类仅有 `tenantCode`、`username`、`password`、`captchaKey`、`captchaCode`、`grantType`，**没有扩展字段 `extras` 或 `phone`/`email`/`otpCode`/`socialProvider`/`socialTicket` 等参数槽**。
   - 同时 `AuthService.buildGrantCommand`（`AuthService.java:L282-L304`）构造 `AuthGrantCommand` 时仅将 `X-Tenant-Id` 请求头写入 `command.extras`，并未透传其它扩展登录参数。
   - **接缝建议**：在保证现有账密登录接口 100% 向后兼容前提下，`AdminLoginRequest` 移除字段级 `@NotBlank`（同步新增 `Map<String, String> extras` 或透传拓展参数），并将 `username`/`password` 非空校验下沉到 `PasswordAuthGrantHandler`；同时为每个 `AuthGrantHandler` 增加或明确图形验证码前置裁决钩子（例如短信/社交登录通常在发送验证码前防刷而非登录提交再输图形码，或按策略可控）。
2. **`AuthService` 路由与能力暴露已就绪**：
   - `AuthGrantHandler`（`ateng-solid-common/.../AuthGrantHandler.java:L18-L20`）已经预留 `default String getLoginType() { return SolidConstants.ADMIN_LOGIN_TYPE; }`；
   - `AuthService`（`ateng-solid-auth/.../AuthService.java:L46-L106`）已实现按 `GrantRouteKey(loginType, grantType)` 自动收集所有 `AuthGrantHandler` Bean，并将 `adminGrantTypes` 自动下发至 `GET /admin/auth/login-config` 的 `LoginConfigVO.enabledGrantTypes`。
3. **无 `username` 场景下的防爆破锁定与审计事件行为**：
   - `LoginFailureLockService.buildScopedAccountKey`（`ateng-boot/ateng-boot-satoken/src/main/java/io/github/atengk/boot/satoken/defense/LoginFailureLockService.java:L365-L376,L424-L452`）：当传入的 `account` 为空时返回 `null`，自动跳过账号维度锁定，**但仍正常执行 `recordIpFailure` IP 维度熔断**。因此 `ext-auth-otp` 应当将“归一化目标（如 `otp:sms:+86138...` 或手机号/邮箱）”作为 `username`（或由登录扩展主动向 `AuthService` 反馈目标账号标识）参与账号+IP 双重防爆破。
   - `AuthAuditSupport`（`AuthAuditSupport.java:L64-L89`）在异常分支直接取 `command.getUsername()` 兜底空串 `""` 写入 `LoginAuditEvent`，`LoginAuditEventListener`（`ateng-solid-system/.../LoginAuditEventListener.java:L32-L56`）异步写入 `sys_login_log`。因此无密码处理器若能通过约定（如登录前或异常上下文）填充脱敏展示账号（如掩码手机号 `138****8000` 或 `social:github:12345`），可避免审计日志出现空用户名。
4. **多租户默认回落陷阱**：
   - `TenantResolutionSupport.lookupTenantByCommand`（`TenantResolutionSupport.java:L100-L115`）在多租户开启且请求未携带 `tenantCode` 与 `X-Tenant-Id` 时，默认回落至平台默认租户 `"000000"`。对于仅存在于非默认租户（如租户 B）且通过社交扫码直接回跳、或忘记手填租户编码的 OTP 登录，若没有携带或解析出准确 `tenantCode` / `tenantId`，将默认查 `"000000"` 导致用户不存在（见 4.2）。

### 4.2 `SysUser` 确定性加密检索、租户唯一性与 `RemoteUserService` 缺口

1. **数据库唯一约束现状**：
   - MySQL（`ateng-solid-system/src/main/resources/db/migration/system/mysql/V1.0.0__system_init_schema.sql:L189-L217`）与 PostgreSQL（`.../postgresql/V1.0.0__system_init_schema.sql:L214-L242`）均定义了复合唯一索引：
     - `uk_user_tenant_phone_deleted (tenant_id, phone, deleted)`
     - `uk_user_tenant_email_deleted (tenant_id, email, deleted)`
   - **含义实证**：在同一 `tenant_id` 下未删除用户的手机与邮箱保证绝对唯一；**但跨不同 `tenant_id` 允许同一手机号/邮箱在多个租户分别建号**！
     - 单租户关闭多租户模式下，全库用户均位于 `tenant_id = 0`，`(0, phone, 0)` 天然全库唯一；
     - SaaS 多租户开启模式下，按手机号/邮箱登录**必须配合明确租户上下文 `(tenantId, phone)` / `(tenantId, email)`**（或若跨租户仅绑定唯一租户时才可反查，否则必须要求登录页先输入/选择租户，或社交账号绑定表绑定精确 `(tenant_id, user_id)`）。
2. **确定性加密检索契约**：
   - `SysUser`（`SysUser.java:L29,L68-L77`）中 `phone` 与 `email` 标注 `@FieldEncrypt(deterministic = true)` 并挂载 `DeterministicEncryptTypeHandler`（`ateng-boot-mybatis-plus/.../DeterministicEncryptTypeHandler.java:L1-L23`）；`ContactFieldCrypto`（`ContactFieldCrypto.java:L18-L26,L42-L100`）规定空白统一转 `NULL`、邮箱统一转 `Locale.ROOT` 小写；`UserContactAndDictSupport` 规定手机号严格校验 `^1[3-9]\d{9}$`、邮箱长度 `<= 64`。
   - 如 `SysUserService.assertUniqueUserFields`（`ateng-solid-system/src/main/java/io/github/atengk/solid/system/service/SysUserService.java:L384-L391`）所示，MyBatis-Plus 3.5+ `LambdaQueryWrapper` 不会对查询条件参数自动套用 `TypeHandler`，**必须先调用 `ContactFieldCrypto.encryptPhoneForQuery(phone)` / `ContactFieldCrypto.encryptEmailForQuery(email)` 生成确定性密文再做 `.eq(...)` 检索**。
3. **`RemoteUserService` 接口缺口**：
   - 检查 `RemoteUserService.java` 与 `RemoteUserDubboFacade.java:L23-L66`，当前仅对外提供 `getAuthUserByUsername(tenantId, username)` 与 `getAuthUserById(tenantId, userId)` 等 8 个方法，**完全缺少 `getAuthUserByPhone(Long tenantId, String phone)` 与 `getAuthUserByEmail(Long tenantId, String email)`**。
   - **接缝建议**：在 `ateng-solid-system-api` `RemoteUserService` 增补按 `(tenantId, phone)` 与 `(tenantId, email)` 查找 `AdminAuthUserDTO` 的标准方法，由 `RemoteUserServiceImpl`（调用 `ContactFieldCrypto` + `TenantContextHolder.runWithTenant`）与 `RemoteUserDubboFacade` 同步实现。注意需同步评估多租户关闭态（`tenantId = 0L`）与开启态未传 `tenantCode` 的体验边界。

### 4.3 `ateng-solid-cloud` 与 `ArchitectureGuardTest` 跨壳硬约束

核查单体及微服务全部 ArchUnit 守卫测试与网关/Nacos 配置，存在以下不可违背的硬约束：

1. **包依赖隔离红线（`ArchitectureGuardTest`）**：
   - `ArchitectureGuardTest.java:L170-L174`（Rule 13）：Controller 所有 HTTP 接口必须显式标注 `@SaCheck*` 或 `@Anonymous`；
   - `L181-L205`（Rule 15/16）：禁止 `service`/`support`/`grant`/`security` 依赖 `jakarta.servlet`；禁止 `ext..` 依赖 Cloud、Dubbo、Reactive、`bootstrap`；
   - `L225-L235`（Rule 18）：**严禁 `io.github.atengk.solid.ext..` 依赖 `io.github.atengk.solid.auth..`、`io.github.atengk.solid.security..` 与 `io.github.atengk.solid.system..`（仅允许依赖 `system.api..` 与 `common..`）**。因此 `ext-auth-otp` 与 `ext-auth-social` **只能通过 `ateng-solid-common` 中的 `AuthGrantHandler` & `SolidExtensionDescriptor` 以及 `ateng-solid-system-api` 与内核对话**。
2. **微服务端跨壳分裂冲突（`CloudAuthArchitectureGuardTest` vs `CloudExtensionCatalogProvider` vs `CloudSystemArchitectureGuardTest`）**：
   - `CloudExtensionCatalogProvider.listBeforeLoginDescriptors()`（`CloudExtensionCatalogProvider.java:L80-L89`）规定登录前（`login-config`）**只扫描 `cloud-auth` 本进程内的 `SolidExtensionDescriptor`，零跨服 Dubbo RPC**；且 `POST /admin/auth/login` 全部路由到 `cloud-auth`（`ateng-solid-cloud-gateway/src/main/resources/application.yml:L36-L39`）。因此 **凡参与登录前 `login-config` 曝光或提供 `AuthGrantHandler` 登录入口的扩展，在 Cloud 模式下必须装配在 `ateng-solid-cloud-auth` 进程中**。
   - 但是，`CloudAuthArchitectureGuardTest.java:L42-L80` 严厉禁止 `cloud-auth` 包含任何 `system` 实现、JDBC / MyBatis-Plus / Flyway / JPA 依赖或 `@Mapper` 类（`cloud-auth` 是纯无库容器）。
   - 同时，`CloudSystemArchitectureGuardTest.java:L139-L174` 强制规定 `cloud-system` 中所有 `@DubboService` 必须位于 `cloud.system.facade..`、以 `DubboFacade` 结尾，且**与 `io.github.atengk.solid.system.api.service.Remote*Service` 数量 1:1 严格相等**（见 `CloudAuthDubboReferenceConfiguration.java:L36-L84` 消费端逐一声明 `@DubboReference`）。
3. **网关边缘鉴权白名单与 MVC 租户拦截器双层机制**：
   - **边缘网关 Sa-Token 白名单**：Cloud Gateway 在边缘开启 `sa-token-enabled: true`（`deploy/nacos/ateng-solid-cloud-gateway.yaml:L142,L150-L154` 与 `ateng-solid-cloud-gateway/src/main/resources/application.yml:L156-L160`），仅硬放行 `/admin/auth/login-config`、`/admin/auth/captcha`、`/admin/auth/login`、`/storage/local/download` 4 条路径。**它不会自动读取下游 Controller 上的 `@Anonymous` 注解！**
   - **下游 MVC 自动汇聚 + 租户守卫**：在 `bootstrap` / `cloud-auth` / `cloud-system` 中，`AnonymousUrlProcessor.java:L97-L160` 会自动扫描 `@Anonymous` 接口加入 `AtengSaTokenInterceptor` 白名单；`SolidSecurityWebMvcConfigurer.java:L21-L30` 挂载 `TenantAvailabilityInterceptor`（`order = 10`），其在未登录态直接返回 `true`（`TenantAvailabilityInterceptor.java:L29-L31`），但为了语义明确及兼容裁剪，`SolidSecurityWebMvcConfigurer` 亦按惯例显式排除匿名 auth 路径。

### 4.4 `ext-auth-otp` 与 `ext-auth-social` 模块拆分可行性定论

基于上述 ArchUnit 与 Cloud 拓扑实证，两项 Wave 2 扩展的服务端落位方案必然分化：

| 扩展模块 | 数据库表与 Flyway 需求 | 跨壳部署结论 | Cloud 跨壳接缝处理方式 |
| :--- | :--- | :--- | :--- |
| **`ateng-solid-ext-auth-otp`** | **零库表**（仅 Redis / 内存临时存储 OTP 与限流，依赖 `ateng-boot-sms` / `ateng-boot-mail`） | 直接单模块同时挂载 `bootstrap` + **`cloud-auth`** | 无 DB 依赖，天然通过 `CloudAuthArchitectureGuardTest`；通过 `RemoteUserService`（新增按手机/邮箱查用户）跨 Dubbo 到 `cloud-system` 查用户；匿名端点如 `/admin/auth/otp/send` 标 `@Anonymous` 并同步配进 Gateway `exclude-paths` |
| **`ateng-solid-ext-auth-social`** | **有库表 `ext_user_social`**（需独立 Flyway `db/migration/ext_auth_social/{vendor}` + MyBatis Mapper + 个人中心绑定/解绑管理接口） | **禁止把含 Mapper/Flyway 的整包直接塞进 `cloud-auth`**！需采用**职责分离/契约解耦**： | **方案要点**：① `ext_user_social` 表、Flyway、Mapper 及个人中心绑定管理端点 `/admin/ext/social/**` 落在 `cloud-system` 侧（网关增加 `Path=/admin/ext/social/** -> lb://ateng-solid-cloud-system` 路由）；② `cloud-auth` 侧仅保留零 DB 的 OAuth 协议客户端（`ateng-boot-social`）、`SocialAuthGrantHandler`、登录前能力描述符与 `/admin/auth/social/**` 匿名端点；③ 跨壳读写 `ext_user_social` 绑定关系通过**纯接口契约（放在 `system-api` 的 `RemoteSocialBindingService` 或独立 `ext-auth-social-api` + 显式同步调整 `CloudAuthDubboReferenceConfiguration` 与 `CloudSystemArchitectureGuardTest`）**桥接，单体模式直接本地 Spring Bean 注入、Cloud 模式走 Dubbo 3 Triple（且可配 `ateng.solid.ext.social.enabled` 条件守卫或 Fail-Open 降级）。 |

> [!IMPORTANT]
> 若 `ext-auth-social` 拆分了 `ext-auth-social-auth`（纯协议+Grant，无 DB，挂 `bootstrap` & `cloud-auth`）与 `ext-auth-social-storage` / `system` 持久化侧（`ext_user_social` + Mapper + Flyway + 绑定管理，挂 `bootstrap` & `cloud-system`），需同步评估 `customize.sh` 的全量裁剪机制，确保当用户裁剪 `social` 扩展时，两个相关子模块及对应的 `system-api` / `DubboFacade` / 网关路由 / `exclude-paths` 能被无残留一并清理，或通过 `RemoteSocialUserService` 的零侵入条件装配方式保留最小契约。

---

## 5. 双轨管理端（`admin-web` / `admin-web-vben`）与 `customize.sh` 接缝核查

### 5.1 核心插槽、登录页与 `AdminLoginRequest` 现状对比

| 核查点 | `ateng-solid-admin-web`（自研 Element Plus 端） | `ateng-solid-admin-web-vben`（VBen Antdv-Next 端） |
| :--- | :--- | :--- |
| **三核心壳位定义** | `['login-extra', 'header-right', 'profile-tab']`（`src/extensions/types.ts:L15`） | `['login-extra', 'header-right', 'profile-tab']`（`apps/web-solid/src/extensions/types.ts:L14-L18`） |
| **目录发现与零直导守卫** | `import.meta.glob('../modules/*/index.ts')`（`src/extensions/registry.ts:L22`）；核心文件禁止静态导入 `modules/ext-*`（`tests/extensions/extensionArchitecture.spec.ts`） | `import.meta.glob('../modules/*/index.ts')`；`extension-architecture.spec.ts:L971-L995` 强守卫核心零静态导入 `modules/ext-*` 与零 `@atengk/*` |
| **登录页 `login-extra` 定位** | 渲染于主账号密码 `<el-form>` **底部外部**（`src/views/login/index.vue:L266-L269`）；传入 `:slot-props="{ tenantEnabled: captcha.tenantEnabled, tenantCode: form.tenantCode }"` | 渲染于主账号密码 `<Form>` **底部外部**（`apps/web-solid/src/views/_core/authentication/login.vue:L203-L206`）；传入 `:slot-props="{ tenantCode: form.tenantCode }"`（**缺 `tenantEnabled`，扩展需从 `context.tenantEnabled` 读取**） |
| **多登录方式切换接缝** | 主表单固定为账密表单（`useLoginAuth.ts:L161-L236`），`login-extra` **无能力隐藏主账密表单或向主提交框注回认证 Token**；若要支持“密码登录 / 验证码登录”页签平滑切换或并存弹窗，需扩展 `login/index.vue` 的多模式切换能力或由 `login-extra` 自建独立子弹窗/跳转面板并调用 `authStore.login` | 同左（`use-login-auth.ts:L162-L212`）；`login.vue:L203-L206` 同样不支持由插槽反向隐藏密码表单；`authStore.login` 在 `apps/web-solid/src/store/auth.ts:L193-L217` 写死调用 `loginApi(payload)` 并要求立即成功拉取 `/admin/auth/info` |
| **`AdminLoginRequest` 与认证 API** | `src/api/auth/types.ts:L81-L106` 仅含 `tenantCode`、`username`（必填）、`password`（必填）、`captchaKey`、`captchaCode`、`grantType`（**缺 `extras`**）；`login()`（`src/api/auth/index.ts:L138-L140`）直接 POST `/admin/auth/login` | `apps/web-solid/src/api/auth/types.ts:L34-L41` 同样强制 `username: string`、`password: string`（**缺 `extras`**）；`loginApi`（`src/api/auth/index.ts:L161-L166`）在请求拦截器设置了 `skipAuthHeader: true` |

> **关键对接细节**：两端的 `SolidSlotContext`（自研端 `useExtensionSlots.ts:L30-L48`；VBen 端 `use-extension-slots.ts:L40-L61`）在 `'login'` 模式下**已经实时下发了 `enabledGrantTypes` 与 `loginExtensionMetadata`**！因此无论是 OTP 扩展还是社交登录扩展，登录前均可直接依托后端下发的 `loginExtensions` 元数据（如启用的登录渠道 `sms`/`email`、启用的第三方平台列表 `wechat`/`dingtalk`/`github` 等）实现零冗余探测的 Fail-Closed 动态展示；但扩展完成登录换码拿到 `AdminLoginVO`（`tokenValue` 等）后，目前核心尚未对外暴露“直接接管签发 Token 写入会话”的稳定 helper（自研端 `authStore.login` 绑死了 `/admin/auth/login` 接口调用；VBen 端 `useAuthStore.login` 同样绑死了 `loginApi`），因此扩展要么统一走 `POST /admin/auth/login`（带 `grantType` 与 `extras`）复用 `authStore.login`，要么在核心 AuthStore 增补轻量化 `completeExtensionLogin(session: AdminLoginVO)` 原语。

### 5.2 OAuth2 公开回调路由、白名单守卫与已登录绑定冲突排查

1. **匿名静态路由注册已原生就绪**：
   - 两端均在模块描述符 `SolidModuleDescriptor` 中支持 `publicRoutes?: RouteRecordRaw[]`，并在创建 Router 时自动插入到 `NotFound` 兜底通配路由**之前**（自研端 `src/router/index.ts:L13-L29`；VBen 端 `apps/web-solid/src/router/routes/index.ts:L34-L57`）。
   - 自研端 `solidSlotRegistry.getPublicRoutes()`（`registry.ts:L291-L307`）自动附加 `{ public: true, extensionPublic: true, extensionId: mod.id }`；VBen 端（`registry.ts:L348-L371`）自动附加 `{ ignoreAccess: true, extensionPublic: true, hideInMenu: true, hideInBreadcrumb: true, hideInTab: true, extensionId: mod.id }`。
   - **需要注意**：VBen 端 `routes/index.ts:L37-L48` 会检查 `route.name` 不得为空且不得与 `coreRouteNames` 碰撞，因此扩展声明 `publicRoutes` 时**必须提供唯一显式 `name`**（如 `ExtSocialOAuthCallback`）。
2. **重要守卫行为差异（未登录 vs 残留旧 Token vs 已登录绑定态）**：
   - **VBen 端（表现完美）**：`router/guard.ts:L89-L103` 第一步即判定 `if (to.meta?.ignoreAccess)`：仅当目标是 `/login` 且已有 Token 时才重定向首页；对于其他 `ignoreAccess: true` 路由（如 `/auth/social/callback`），**无论当前是否有 Token 或 Token 是否已过期，均直接 `return true` 放行进入回调组件处理逻辑**（既支持未登录第三方登录回跳，也支持已登录从个人中心发起账号绑定回跳，还不会被本地残留的过期 Token 阻断）。
   - **自研端（存在已过期 Token 阻断盲区）**：`src/router/guards.ts:L182-L201` 仅在 `if (!authStore.isAuthenticated)` 分支内才放行 `to.meta.extensionPublic === true`。一旦浏览器 `localStorage` 残留了一个服务端已过期的旧 Token（此时前端 `isAuthenticated` 仍为 `true`），用户点击第三方登录跳回 `/auth/social/callback?code=...&state=...` 时，守卫会直接进入第 2 步去调 `fetchUserInfo()`（`L195-L201`），触发 401 报错后执行 `clearLocalSession` 并重定向至 `/login?redirect=/auth/social/callback...`，不仅多绕一圈甚至可能导致一次性 `code` 在某些交互下错过即时消费或直接丢失状态。**建议 Wave 2 对自研端 `guards.ts` 补一条前置放行：当 `to.meta.extensionPublic === true` 且不需要强登录初始化时（或明确区分回调路径）允许先进入回调页执行换码/绑定裁决**。

### 5.3 个人中心 `profile-tab` 绑定管理接缝

1. **页签动态挂载与 `?tab=` 路由联动**：
   - 自研端（`src/views/profile/index.vue:L48-L66,L100-L157,L453-L467`）与 VBen 端（`apps/web-solid/src/views/_core/profile/index.vue:L135-L203,L338-L350`）均实现了核心保留键校验（禁止扩展篡改 `basic` / `password`）、重名键自动附加 `${moduleId}:${key}` 命名空间，以及双向同步 URL `?tab=<key>`（含未就绪/切租户瞬态防误删保护）。
   - **天然利好**：已登录用户从个人中心“社交账号绑定”页签跳转到第三方授权页、授权完毕重定向回前端回调页处理完绑定后，可直接 `router.replace('/profile?tab=social')` 精确回到原绑定管理页签。
2. **两个约束边界需注意**：
   - **零菜单账号锁死**：两端 `useExtensionSlots`（自研端 `L50-L55`；VBen 端 `L63-L68`）均在 `!hasAccessibleMenus` 时将全部登录后插槽置空（Fail-Closed）。这意味着“完全无任何动态菜单”的受限账号在个人中心也看不到扩展绑定页签（与 Wave 1 规范一致）。
   - **仅单向传递 `:context` 与 `:profile`**：`profile` 组件未向 `profile-tab` 插槽传入 `@saved` 重载事件；社交绑定/解绑本身自闭环在 `ext_user_social` 独立表内，不直接修改 `sys_user` 资料，因此无刷新阻断。

### 5.4 `scripts/customize` 物理裁剪支持度盘点

核查 `scripts/customize/extensions-manifest.mjs`、`adapters/server.mjs`、`adapters/admin-web.mjs`、`adapters/admin-web-vben.mjs` 与 `guards.mjs`，`customize.sh` 针对 Wave 2 认证扩展所需的核心原语**绝大部分已提前建成**：

1. **宿主 POM 与 `cloud-auth` 挂载支持**：`hostDependencies` 支持任意 `pomRelPath`（已可用于 `ateng-solid-bootstrap/pom.xml`、`ateng-solid-cloud/ateng-solid-cloud-auth/pom.xml` 与 `ateng-solid-cloud/ateng-solid-cloud-system/pom.xml`），当裁剪某扩展且 `keepCloud=true` 时会自动剔除依赖与 `<!-- === EXT:*_DEP:START/END === -->` 围栏（`adapters/server.mjs:L434-L448`）。
2. **边缘网关 `exclude-paths` 与共享 `SolidSecurityWebMvcConfigurer` 裁剪支持**：
   - `server.gatewayExcludePaths` 已由 `removeYamlExcludePaths`（`extensions-manifest.mjs:L830-L863`）自动同步清理 `ateng-solid-cloud-gateway/src/main/resources/application.yml` 与 `deploy/nacos/ateng-solid-cloud-gateway.yaml` 两处文件。
   - `server.securityExcludePaths` 已由 `removeJavaExcludePaths`（`extensions-manifest.mjs:L872-L881`）自动清理 `SolidSecurityWebMvcConfigurer.java` 多行 `excludePathPatterns(...)` 并维持合法逗号闭合。
3. **YAML / Compose / JS 围栏与 VBen 词典清理**：
   - `server.yamlMarkerBlocks`、`compose.markerIds`、`compose.envVars`、`adminWeb.jsMarkerBlocks`、`adminWebVben.jsMarkerBlocks`、`adminWebVben.cspellWords` 均已就绪；且 `guards.mjs:L213-L221,L314-L340` 会自动按 `anchorsExclusionMarkerIds` 与 `moduleDirs`/`mavenModules` 在快照前后剥离底座锚点，保证裁剪后底座锚点校验（`ateng-boot-bom` / `ateng.boot.*` 等）零误报。
4. **Vite 开发代理零改动适配**：两端 `vite.config.ts`（自研端 `L58-L63`；VBen 端 `L38-L44`）已全量代理 `/admin` 前缀至后端网关/单体端口，只要 Wave 2 服务端扩展端点保持在 `/admin/auth/**` 或 `/admin/ext/**` 下，**无需修改 `vite.config.ts`** 即可走通代理（前端公开路由 `/auth/social/callback` 如需刷新直达由前端 SPA Fallback 接管，切忌与后端 API 路径冲突）。
5. **需留意的细微边界**：
   - 若 `ext-auth-social` 在 `ateng-solid-system-api`（新增接口如 `RemoteSocialBindingService`）及 `ateng-solid-cloud-system`（新增 `RemoteSocialBindingDubboFacade`）引入了跨壳新接口，**而该扩展被用户裁剪**：目前 `extensions-manifest.mjs` **尚未实现从 `system-api` 接口文件内部/Cloud `DubboReferenceConfiguration` 自动剔除单个扩展方法或 Facade 的精细 Java AST 删改**（仅支持整文件删除 `server.extraPaths`、整 POM/YAML 围栏删除、`SolidSecurityWebMvcConfigurer` 路径删除）。若 `ext-auth-social` 拆分引入了独立可删文件（如单独的 `RemoteSocialBindingService.java`、`RemoteSocialBindingServiceImpl.java`、`RemoteSocialBindingDubboFacade.java` 放在 `extraPaths` 中），还需注意 **`CloudAuthDubboReferenceConfiguration.java` 与 `CloudSystemArchitectureGuardTest.java` 如何随之兼容**——**最佳实践是在 `CloudAuthDubboReferenceConfiguration` 复用 Spring 围栏或利用 `ObjectProvider` + `@ConditionalOnClass` 按需加载独立 `SocialDubboReferenceConfiguration`**（放入独立文件并列为 `extraPaths`，不直接写死在常驻 `CloudAuthDubboReferenceConfiguration` 中）！

---

## 6. 新识别缺口与风险汇总台账（Gap & Risk Ledger）

### 6.1 `ateng-boot` 底座缺口清单（需归口或随 `B39` / 新增底座单跟进）

| 编号 | 所属模块 | 缺口 / 风险描述 | 严重级别 | 一手源码锚点 | 建议处置动作 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **G-B-01** | `ateng-boot-sms` | `SmsVerifyCodeTemplate` 与 `RedisSmsRateLimiter` 的 Redis 键缺 `tenantId` 维度，多租户同手机号发送/限流/冻结串号 | **High** | `RedisSmsVerifyCodeRepository.java:L194-L196`<br>`RedisSmsRateLimiter.java:L25` | 新增底座通用单（或在自建 OTP Store 兜底）：增加带 `tenantId`/`namespace` 键隔离重载与可选上下文注入 |
| **G-B-02** | `ateng-boot-sms` | `SmsRateLimiter.acquire("verify", phone, ip)` 让客户端 IP 与单手机号共用 `1/分、5/时、10/天` 极严阈值，企业 NAT/机房出口大面积误伤，且发信失败仅回滚验证码不退还限流次数 | **High** | `SmsRateLimiter.java:L67-L73`<br>`SmsVerifyCodeTemplate.java:L112,L150-L162` | 新增底座通用单：独立 `ipPerMinute/ipPerHour/ipPerDay` 配置，支持按场景关闭或放宽 IP 限流 |
| **G-B-03** | `ateng-boot-sms` / `ateng-boot-web` | `defaultChannel="mock"` + `MockSmsProvider` 无条件生效且 `SmsChannelRegistry.get("mock")` 硬兜底返回 `success=true`；`ProductionSanityChecker` 零巡检，生产漏配通道静默放行“假成功” | **Critical** | `SmsProperties.java:L31`<br>`SmsChannelRegistry.java:L185-L193`<br>`MockSmsProvider.java:L64-L111`<br>`ProductionSanityChecker.java:L83-L111` | 新增底座通用单：`prod` Profile 默认禁 Mock（Fail-Fast 启动报错或强制校验显式允许），并纳入 `ProductionSanityChecker` |
| **G-B-04** | `ateng-boot-mail` | `MailConfiguredCondition` 在无 SMTP 时跳过 `MailTemplate` 装配；且当仅开 `sandbox.log-only=true` 或 `allow-empty-accounts=true` 而无真实账号时，`MailTemplate.sendInternal` 先调 `resolveAccount()` 导致必抛 `MAIL_ACCOUNT_NOT_FOUND` | **Medium** | `MailConfiguredCondition.java:L40-L91`<br>`MailTemplate.java:L259,L426-L435`<br>`MailAccountRegistry.java:L133-L142` | 记录向底座提 Issue：允许 `sandbox.log-only` 短路在 `resolveAccount` 之前或构造虚拟日志账号；上层严格使用 `ObjectProvider<MailTemplate>` |
| **G-B-05** | `ateng-boot-mail` | `MailTemplateProperties.htmlEscape` 默认 `false`，HTML 邮件动态参数未经转义存在注入风险；`*AfterCommit` 吞异常 | **Medium** | `MailTemplateProperties.java:L19`<br>`SimpleMailTemplateRenderer.java:L24,L71-L82`<br>`MailTemplate.java:L2622-L2624` | 上层 OTP 邮件严禁使用 `*AfterCommit`，固定模板只插白名单安全字段并开启转义 |
| **G-B-06** | `ateng-boot-social` & `ateng-boot-bom` | BOM 全局覆写 `commons-lang3:3.18.0` & `jackson-annotations:2.22`；Social 模块传递 `dromara-anduin`、`guava`、Jackson 3.x (`tools.jackson`)、`caffeine`；`SocialAuthController` 硬编码 `StpUtil` 且自动签发会话绕过 `AuthService` | **Critical** | `ateng-boot/pom.xml:L107,L113-L119`<br>`ateng-boot-social/pom.xml:L26-L60`<br>`SocialAuthController.java:L253`<br>`SaTokenSocialSessionConfiguration.java:L20-L28`<br>`SocialUser.java:L9,L234-L270` | 并入 **`B39`**：移除 Anduin/Guava/Jackson3/Caffeine 与 BOM 污染；切为 Spring 6 `RestClient` + `SocialOAuthProvider` SPI + PKCE/State + 可选不自动签发 + 多 `loginType` |

### 6.2 `ateng-solid` 上层架构、Cloud 与双端接缝风险清单

| 编号 | 所属模块 / 端 | 缺口 / 风险描述 | 严重级别 | 一手源码锚点 | Wave 2 设计应对建议 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **G-S-01** | `ateng-solid-auth` | `AdminLoginRequest` 对 `username`/`password` 强注解 `@NotBlank` 且无 `extras`；`AuthService.buildGrantCommand` 仅透传 `tenantIdHeader`，拦截所有无密码 `AuthGrantHandler`；验证码校验目前绑死于主流程 | **High** | `../../../ateng-solid-server/ateng-solid-auth/src/main/java/io/github/atengk/solid/auth/request/AdminLoginRequest.java:L33-L40`<br>`../../../ateng-solid-server/ateng-solid-auth/src/main/java/io/github/atengk/solid/auth/service/AuthService.java:L282-L304` | 下沉 `@NotBlank` 校验至 `PasswordAuthGrantHandler`；`AdminLoginRequest` 增加 `extras`（或扩展字段）并透传至 `AuthGrantCommand`；支持 `AuthGrantHandler` 声明是否需图形验证码 |
| **G-S-02** | `ateng-solid-system-api` / `system` / `cloud-system` | `RemoteUserService`（含 `RemoteUserDubboFacade`）缺乏按 `(tenantId, phone)` 与 `(tenantId, email)` 查 `AdminAuthUserDTO` 的接口；`SysUser` 手机号/邮箱强依赖 `ContactFieldCrypto` 确定性加密且在多租户下允许跨租户重复 | **High** | `../../../ateng-solid-server/ateng-solid-cloud/ateng-solid-cloud-system/src/main/java/io/github/atengk/solid/cloud/system/facade/RemoteUserDubboFacade.java:L23-L66`<br>`../../../ateng-solid-server/ateng-solid-system/src/main/java/io/github/atengk/solid/system/support/ContactFieldCrypto.java:L18-L100` | 在 `RemoteUserService` 增补 `getAuthUserByPhone` 与 `getAuthUserByEmail`；多租户模式严格携带 `tenantId` 检索并提示用户选择租户 |
| **G-S-03** | `cloud-auth` / `cloud-system` / `ArchitectureGuardTest` | `CloudAuthArchitectureGuardTest` 禁止 `cloud-auth` 含 DB/Flyway/Mapper/`@DubboService`，但 `CloudExtensionCatalogProvider` 要求登录前扩展必须在 `cloud-auth` 注册，而 `ext_user_social` 需要表与绑定管理接口；且 `CloudSystemArchitectureGuardTest` 强制 `Remote*Service` 与 `@DubboService` 数量 1:1 | **Critical** | `../../../ateng-solid-server/ateng-solid-cloud/ateng-solid-cloud-auth/src/test/java/io/github/atengk/solid/cloud/auth/CloudAuthArchitectureGuardTest.java:L42-L80`<br>`../../../ateng-solid-server/ateng-solid-cloud/ateng-solid-cloud-auth/src/main/java/io/github/atengk/solid/cloud/auth/extension/CloudExtensionCatalogProvider.java:L80-L89`<br>`../../../ateng-solid-server/ateng-solid-cloud/ateng-solid-cloud-system/src/test/java/io/github/atengk/solid/cloud/system/CloudSystemArchitectureGuardTest.java:L139-L174` | `ext-auth-social` 采用**登录协议侧与持久化侧职责拆分**，跨壳绑定读写通过独立可选 `RemoteSocialBindingService` 契约 + 独立 Dubbo 配置/门面实现，并在 `customize.sh` 配置完整联动剔除 |
| **G-S-04** | `cloud-gateway` / `nacos` / `security` | 边缘网关 `exclude-paths` 为静态 YAML 列表，不会扫描下游 `@Anonymous`，新增匿名接口若漏配在 Cloud 下会被网关拦截返回 401 | **High** | `../../../ateng-solid-server/ateng-solid-cloud/ateng-solid-cloud-gateway/src/main/resources/application.yml:L156-L160`<br>`../../../ateng-solid-server/deploy/nacos/ateng-solid-cloud-gateway.yaml:L150-L154` | 新增匿名端点（如 `/admin/auth/otp/send`、`/admin/auth/social/**`）必须同步写入上述两份网关配置，并登记进 `extensions-manifest.mjs` 的 `gatewayExcludePaths` |
| **G-S-05** | 邮箱/OTP 防爆破与审计 | 无 `username` 场景下 `LoginFailureLockService` 会跳过账号锁，`AuthAuditSupport` 会写入空用户名审计记录 | **Medium** | `ateng-boot/ateng-boot-satoken/src/main/java/io/github/atengk/boot/satoken/defense/LoginFailureLockService.java:L365-L376`<br>`../../../ateng-solid-server/ateng-solid-auth/src/main/java/io/github/atengk/solid/auth/service/AuthAuditSupport.java:L64-L89` | `ext-auth-otp` / `ext-auth-social` 在查得或标准化主体标识后，写入脱敏安全标识到命令/锁定键，确保 IP+主体双维防爆破与可追溯审计 |
| **G-S-06** | `admin-web`（自研端）路由守卫 | 当本地残留失效 Token（`isAuthenticated=true` 但 `isInitialized=false`）时访问 `extensionPublic: true` 的 OAuth 回调页，会先触发 `fetchUserInfo()` 401 并强跳 `/login`，干扰第三方回调换码 | **Medium** | `../../../ateng-solid-admin-web/src/router/guards.ts:L182-L201`<br>对比 `../../../ateng-solid-admin-web-vben/apps/web-solid/src/router/guard.ts:L89-L103` | 对自研端 `guards.ts` 为 `to.meta.extensionPublic === true` 增加未强制鉴权豁免（类似 VBen `ignoreAccess` 逻辑） |
| **G-S-07** | 双轨管理端登录页形态 | `login-extra` 插槽固定位于密码表单下方，无主登录方式页签切换能力；VBen `login.vue` 仅向 `login-extra` 传入 `tenantCode` 未传 `tenantEnabled` | **Medium** | `../../../ateng-solid-admin-web/src/views/login/index.vue:L266-L269`<br>`../../../ateng-solid-admin-web-vben/apps/web-solid/src/views/_core/authentication/login.vue:L203-L206` | 若做账密/OTP 切换，需在双端扩展登录页模式状态或由核心 `AdminLoginRequest` + `authStore.login` 统一支持 `grantType` + `extras` |
