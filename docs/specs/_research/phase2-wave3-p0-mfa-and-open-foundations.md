# Phase 2 Wave 3 P0 一手调研报告：MFA 多因素认证（`ext-auth-mfa`）与对外开放平台及 Webhook（`ext-open`）三大底座边界与缺口分析

> **调研基准日**：`2026-12-09`
> **关联范围**：Phase 2 Wave 3 P0-1 **MFA 多因素认证（`ext-auth-mfa`）** 与 P0-2 **对外开放平台与出站 Webhook（`ext-open`，对齐 `/open/**`）**
> **源码基准版本（均为只读盘点，未改动任何既有源码）**：
> - `ateng-boot`：`dev` 分支（本地 `pom.xml` 消费 `1.2.2-SNAPSHOT`）
> - `ateng-cloud`：`dev` 分支（本地 `pom.xml` 消费 `1.1.2-SNAPSHOT`）
> - `ateng-ui`：`dev` 分支（`ateng-solid-admin-web` 消费 `^1.1.1` 正式版）
> - `ateng-solid` 根仓 / `ateng-solid-server` / `ateng-solid-admin-web` / `ateng-solid-admin-web-vben`：`dev` 分支

---

## 1. 核心调研结论摘要

1. **`ateng-boot`：MFA 与安全出站 Webhook 均为零基础，API 验签/限流面向单应用切面设计**
   - `ateng-boot-core` 具备 HMAC-SHA1/256/512 与常量时间比对（`MessageDigest.isEqual`），但**无 RFC 6238 TOTP、无 Base32 编解码、无恢复码生成与防重放步长窗口**，且 `NetUtil` / `CidrMatcher` **无 SSRF 内网/保留地址拦截判定工具**。
   - `ateng-boot-satoken` 的 `LoginHelper.*Safe` 仅包装 Sa-Token 登录后二级认证（SafeMode），`TempTokenHelper` 仅包装非原子的 `SaTempUtil.getValue` + `deleteToken`，且无 MFA 预认证挑战态/错误次数限制。
   - `ateng-boot-web` 的 `@ApiSign` / `ApiSignAspect` / `SignKeyProvider` 存在三大 `/open/**` 阻塞缺口：① `X-App-Id` 缺失时静默回退 `"default"`；② 应用/密钥缺失直接抛 `500 INTERNAL_SERVER_ERROR`；③ `SignKeyProvider` 无应用启停状态、过期时间、IP 白名单、Scope 与归属租户模型，且 `@RateLimiter` 不支持 HTTP 请求头（`X-App-Key`）维度。
   - `ateng-boot-http` 与 `ateng-boot-notification` **均不可直接承载不可信租户 URL 的出站 Webhook**：`ApacheHttpClient5Factory` 默认跟随 3xx 重定向、两者均无 DNS Pinning/私有 IP 与云元数据段拦截，`TraceContextInterceptor` 默认向外网请求泄漏 `X-Tenant-Id`/`X-User-Id`，`HttpRetryInterceptor` 仅同步睡眠重试且默认排除 `POST`。
   - **底座落位建议**：新建独立 **`ateng-boot-mfa`** 与 **`ateng-boot-webhook`** Starter，同时对 `ateng-boot-core`、`ateng-boot-satoken`、`ateng-boot-web`、`ateng-boot-http` 做向后兼容通用增强。

2. **`ateng-cloud`：`/open/**` 若仅配网关白名单会泄漏管理端身份；按 `X-App-Key` 限流缺少网关与 Sentinel 原语**
   - `GatewayHeaderSanitizeFilter` 在 `ORDER_HEADER_SANITIZE` 处会剥离伪造的 `X-User-Id`/`X-Tenant-Id`/`X-Ignore-Tenant`/`Same-Token`，但 `SaTokenGatewayFilter` 在命中 `exclude-paths`（白名单）分支时**仍会调用 `populateAuthHeaders`**：若 `/open/**` 请求附带合法 `satoken-admin` Token/Cookie，网关会向 `/open/**` 下游错误注入管理端用户与租户身份并覆盖 `X-Tenant-Id`。
   - `GatewaySignGuardFilter` 仅面向固定配置 `PropertiesGatewaySignKeyProvider` 与 `X-App-Id`（缺头同样回退静态 `appId`），无动态多应用验签/Scope/租户解析机制。
   - `ateng-cloud-gateway` 仅有 `IpKeyResolver` / `UserKeyResolver` / `ApiKeyResolver`（`Path + IP`），**无按请求头（`X-App-Key`）限流的 `HeaderKeyResolver`**；`ateng-cloud-sentinel` 为纯 Servlet WebMVC 组件（ArchUnit 严禁网关、认证壳、系统壳依赖 Sentinel），且 `AtengRequestOriginParser` 尚不支持按自定义通用请求头提取 Origin 或参数流控提取请求头。

3. **`ateng-ui` 与双轨管理端：缺分段 OTP 输入原语，单段登录流需升级支持二阶段 MFA 挑战**
   - `ateng-ui` 无 6 位分段 OTP/TOTP 输入组件（`@atengk/element-plus`）；`@atengk/barcode-vue` 虽提供 `AtengQRCode`，但单入口包绑定了 `jsbarcode` 与 `html5-qrcode` 重依赖且 `ateng-solid-admin-web` 尚未接入该包。
   - `ateng-solid-admin-web-vben`（不消费 `@atengk/*`）底层 `antdv-next` 已原生提供 `QRCode` 与 `InputOTP`，`@vben-core/shadcn-ui` 亦提供 `PinInput`（注：`VbenPinInput` 硬编码了发送验证码按钮）。
   - 双轨管理端 `useLoginAuth` / `use-login-auth` 与 Auth Store 均假设 `POST /admin/auth/login` 一次性直接签发 `AdminLoginVO.tokenValue` 并立刻请求 `/admin/auth/info`；需扩展二阶段 MFA 挑战状态机与渲染接缝（同时补齐 VBen 端登录扩展缺少 `reportNotice`/`clearNotice` 的缺口）。

4. **`ateng-solid` 现网认证接缝：`AuthService#login` 缺原生二阶段短停机，`ext-auth-mfa` 须沿用 3 切片守住 `cloud-auth` 无库红线**
   - `CloudAuthArchitectureGuardTest` 严禁 `cloud-auth` 引入 JDBC/Flyway/Mapper/`@DubboService`，`CloudSystemArchitectureGuardTest` 强制系统侧对等暴露 `Remote*Service` Dubbo Facade；`ext-auth-mfa` 必须复制 `ext-auth-social` 的 **`-api` + `-auth` + `-storage` 三切片模式**。
   - `AuthService#login` 在 `handler.authenticate` 后直接执行 `postAuthenticateHooks` 并签发 `satoken-admin` 会话，Hooks 若抛异常会被 `catch (RuntimeException)` 当作登录失败审计；必须确定由 `AuthService` 支持 MFA 挑战中断响应，还是扩展挑战专用返回契约/独立接口。

---

## 2. `ateng-boot` 一手源码核查与新建底座边界

### 2.1 `ateng-boot-core`：密码学原语、网络工具与分段错误码现状

| 能力域 | 现网实现与源码锚点 | 实证能力与缺口 |
| :--- | :--- | :--- |
| HMAC 与常量时间比对 | `ateng-boot/ateng-boot-core/src/main/java/io/github/atengk/boot/core/util/HmacUtil.java#L22-L117`<br/>`ateng-boot/ateng-boot-core/src/main/java/io/github/atengk/boot/core/util/CryptoUtil.java#L222-L244` | 具备 `HMAC_SHA1` / `HMAC_SHA256` / `HMAC_SHA512` / `HMAC_SM3` 与 `CryptoUtil.constantTimeEquals`（委托 `MessageDigest.isEqual` 防时序侧信道）。**缺口**：全仓搜索 `base32`/`totp`/`rfc6238` 均为 `0` 命中，无 Base32 编解码与 TOTP 算法。 |
| 网络 / CIDR / SSRF 防护 | `ateng-boot/ateng-boot-core/src/main/java/io/github/atengk/boot/core/util/NetUtil.java#L1-L717`<br/>`ateng-boot/ateng-boot-core/src/main/java/io/github/atengk/boot/core/util/CidrMatcher.java#L1-L200` | 仅提供本机网卡探测、端口检查、Socket 探测与 IPv4/IPv6 CIDR 匹配（`isNumericIp` 不查 DNS）。**缺口**：无用于校验出站目标是否落入 Loopback（`127.0.0.0/8`, `::1`）、RFC1918 私网、Link-Local（`169.254.0.0/16` 含云元数据 `169.254.169.254`, `fe80::/10`）、CGNAT（`100.64.0.0/10`）、IPv6 ULA（`fc00::/7`）、Multicast/Reserved/IPv4-mapped IPv6 的通用 SSRF IP 安全判别工具。 |
| 退避重试 | `ateng-boot/ateng-boot-core/src/main/java/io/github/atengk/boot/core/util/RetryUtil.java#L1-L250` | 提供 `RetryConfig`（`maxAttempts`/`delay`/`multiplier`/`maxDelay`/`jitter`），仅适用于短时内存同步调用（`Thread.sleep` 阻塞调用线程），无法支撑长周期 Webhook 退避（分钟/小时级）与持久化死信。 |
| 错误码号段 | `ateng-boot/ateng-boot-core/src/main/java/io/github/atengk/boot/core/code/ResultCodeSegment.java#L21-L51`<br/>`ateng-boot/ateng-boot-flyway/src/main/java/io/github/atengk/boot/flyway/enums/FlywayResultCode.java#L20-L60` | 底座枚举除 `1000~9999` 外，各专业 Starter 已使用 `50000~62999`（如 `MailResultCode` `52001~52012`、`SshResultCode` `56001~`、`DocumentResultCode` `57000~57014`、`AiResultCode` `61001~61027`、`FlywayResultCode` `62001~62009`）；全仓实测 **`63000~64999` 未被占用**。注意 `ateng-solid` `contracts.md` 与 `ResultCodeSegmentTest` 会做跨仓全量碰撞扫描，底座新建 Starter 必须避开已占用号段并同步登记避让区间。 |

### 2.2 `ateng-boot-satoken`：二级认证与临时令牌现状

- **`LoginHelper`（SafeMode 非 MFA）**：`ateng-boot/ateng-boot-satoken/src/main/java/io/github/atengk/boot/satoken/util/LoginHelper.java#L1917-L2072` 仅封装了 Sa-Token `StpLogic` 的登录后二级安全认证（`openSafe` / `isSafe` / `checkSafe` / `closeSafe` 及 `*ByLoginType`），`SaTokenExceptionHandler.java#L95-L99` 将 `NotSafeException` 映射为 `403`；该机制要求主会话已登录，无法替代“未签发正式 `satoken-admin` 前的登录期 MFA 二阶段挑战”，也无 TOTP/恢复码校验能力。
- **`TempTokenHelper`（非原子且缺试错保护）**：`ateng-boot/ateng-boot-satoken/src/main/java/io/github/atengk/boot/satoken/util/TempTokenHelper.java#L32-L131` 包装了 Sa-Token `SaTempUtil` + `JsonUtil`；其 `parseTempToken` 只读取不销毁，调用方须另行 `deleteTempToken`，在 Redis 下**不具备“验证成功即原子消费”与“失败计数/冻结锁定”的单 Lua 事务语义**（对比 `ateng-solid-ext-auth-otp` 已自建 `RedisOtpCodeStore` 单 Lua 脚本 `RedisOtpCodeStore.java#L56-L100`）。
- **`SaTokenProperties`**：`ateng-boot/ateng-boot-satoken/src/main/java/io/github/atengk/boot/satoken/properties/SaTokenProperties.java#L1-L476` 包含 `primaryLoginType`、`loginTypeRoutes`、`sameToken`、`loginDefense`、`tenant`、`onlineSession`，无任何 MFA/TOTP 配置项。

### 2.3 `ateng-boot-web`：签名 `@ApiSign`、传输加解密 `@ApiEncrypt` 与限流 `@RateLimiter`

1. **`@ApiSign` 验签机制的 `/open/**` 局限**：
   - **默认请求头与空头回退风险**：`ApiSignAspect.java#L59-L62` 硬编码默认头为 `X-App-Id`、`X-Timestamp`、`X-Nonce`、`X-Signature`；`#L449-L457` `resolveAppId` 在请求未传 `X-App-Id` 且注解未配 `appId` 时**静默回退到全局配置 `webProperties.getSign().getAppId()`（默认 `"default"`，见 `WebProperties.java#L226`）**。在多租户多应用 `/open/**` 场景下，缺少应用标识时静默落入 `"default"` 会产生越权/误验风险。
   - **密钥查询模型过窄且缺失报错语义失真**：`SignKeyProvider.java#L20-L62` 仅提供 `getSecretKey(appId)`、`getPublicKey(appId)`、`getPrivateKey(appId)`、`getVerifyKey(appId, algorithm)`、`getSignKey(appId, algorithm)`；`ApiSignAspect.java#L287-L296` 查不到密钥直接抛出 `CommonResultCode.INTERNAL_SERVER_ERROR`（`500`）而非 `401/403`；模型完全缺少 **应用启停状态、密钥生效/过期/双密钥轮换宽限期、IP 白名单、权限 Scope 列表、归属 `tenantId`**。
   - **Nonce 降级隐患**：`ApiSignAspect.java#L254-L271,L424` 依赖可选 `IdempotentKeyStore` 按 `prefix + appId + ":" + nonce` 防重放，但若容器未装配 `IdempotentKeyStore` 仅打印 warn 并**直接放行（Fail-Open）**。
   - **AOP 接入与上下文缺失**：`ApiSignAspect`（`#L142-L165`）仅拦截显式标注 `@ApiSign` 的 Controller 方法/类，缺少针对 `/open/**` 路径的统一 `Filter`/`Interceptor` 守卫或标准请求级 `OpenAppContext` 上下文（用于下游校验 `@RequireScope` 与获取权威 `appKey`/`tenantId`）。
   - **可复用的规范串资产**：`SignCanonicalUtil.java#L36-L69` 已实现 `Method\nURI\nTimestamp\nNonce\nSortedQueryString\nBodySha256` 入站规范串与 `Timestamp\nNonce\nResponseBodySha256` 出站回包规范串（并与 `ateng-ui` `@atengk/core` `DefaultRequestSigner` `canonicalPreset: 'standard'` 对齐，见 `foundation-enhancements-checklist.md#L757-L767`）。
2. **`@ApiEncrypt` / `@ApiDecrypt`（可与 `/open/**` 正交复用）**：
   - `ApiCryptoFilter.java` + `ApiCryptoKeyProvider` 支持基于 `X-Key-Id` 的密钥轮换与 **Encrypt-then-Sign** 物理序协同，但目前与 `SignKeyProvider` 各自独立，若 `/open/**` 需按应用独立开启传输加密，可通过应用凭据 SPI 联动复用。
3. **`@RateLimiter` 缺少请求头维度**：
   - `LimitType.java#L9-L30` 仅定义 `DEFAULT`、`IP`、`USER`、`TENANT` 四种枚举，**无 `HEADER` 维度**；
   - `RateLimiterAspect.java#L246-L250` 构建 SpEL `EvaluationContext` 时仅绑定控制器方法参数名 `paramNames`，**未绑定 `#request` 或 `#headers`**，无法通过 SpEL `@RateLimiter(key = "#headers['X-App-Key']")` 对开放平台应用独立限流。

### 2.4 `ateng-boot-http` 与 `ateng-boot-notification`：出站 HTTP 与 Webhook 边界核查

1. **`ateng-boot-http` 直发不可信租户 Webhook URL 的四大高危风险**：
   - **3xx 重定向 SSRF 绕过**：`ApacheHttpClient5Factory.java#L116-L169` 未调用 `.disableRedirectHandling()`，Apache HttpClient 5 默认跟随 301/302/307/308 重定向，攻击者可配外网回调返回 `302 http://169.254.169.254/...` 穿透内网探测；`JdkHttpClientFactory.java#L67-L154` 亦未显式声明与强制校验重定向策略。
   - **DNS Rebinding 与 TOCTOU 风险**：两套客户端工厂均未注入自定义安全 `DnsResolver` / IP Pinning `SocketFactory`，即使应用层预解析域名通过检查，实际 TCP 建连时的二次 DNS 解析仍可被重绑定至内网/Loopback/元数据 IP。
   - **内部上下文请求头默认外泄**：`TraceContextInterceptor.java#L108-L195`（`#L176, #L194`）的 `resolvePropagateContext` 默认返回 `true`，向任意未在 `clients` 显式关闭 `propagateContext=false` 的外部 URL 发请求时，会自动透传内部 `X-Tenant-Id`、`X-User-Id` 等敏感上下文头（与外部第三方 Webhook 投递严重冲突）。
   - **重试模型不适配异步 Webhook**：`HttpRetryProperties.java#L48-L56` 与 `HttpRetryInterceptor.java#L60-L120` 默认仅重试 `["GET", "HEAD"]`（`POST` Webhook 被跳过），且依赖调用线程同步 `sleep` 重试，无法支撑秒/分/小时级指数退避调度、端点级熔断降级与持久死信队列（DLQ）。
2. **`ateng-boot-notification` 定位边界清晰，不应混用**：
   - `AtengNotificationAutoConfiguration.java` 与 `NotificationResultCode.java#L20-L65`（`5701~5710`）专职运维/协同群机器人告警推送（企业微信、钉钉、飞书、通用 Alert Bot），其底层直接 `HttpClient.newBuilder().followRedirects(Redirect.NORMAL)`，无事件信封规范、无 HMAC-SHA256 签名头、无多密钥轮换、无 SSRF 拦截、无投递回执与死信重试，不应改造为租户开放平台 Webhook 底座。

### 2.5 新建底座 vs 现有底座增强边界评估（`ateng-boot`）

- **建议新建 `ateng-boot-mfa`**：聚焦**纯协议/算法/无状态防重放原语**，不绑定用户表与多租户 SaaS 登录流：
  - 纯 JDK RFC 6238 TOTP 生成与校验（默认 SHA1 / 6 位 / 30s，支持 SHA256/SHA512、可配时间偏移窗口 `±skew`、`constantTimeEquals`）；
  - RFC 4648 Base32 密钥生成与编解码（可下沉基础编解码至 `ateng-boot-core`）、`otpauth://totp/{issuer}:{account}?secret=...` 标准 URI 生成（按 RFC 3986 编码防注入）；
  - 一次性恢复码（Recovery Code）安全生成、单向加盐哈希/摘要与常量时间校验；
  - 同一时间步（`acceptedStep`）抗重放接口与 Redis Lua 原子实现（严格防同一个 30s 窗口内 TOTP 码被二次复用）。
- **建议新建 `ateng-boot-webhook`**：聚焦**安全可靠的通用出站 Webhook 基础设施**，不绑定租户管理后台表结构：
  - 标准事件信封 `WebhookEventEnvelope<T>`（`eventId`, `eventType`, `timestamp`, `tenantId`, `apiVersion`, `data`）与签名头规范（`X-Webhook-Id`, `X-Webhook-Timestamp`, `X-Webhook-Signature` 如 `t=...,v1=...,v0=...` 支持主副双密钥平滑轮换）；
  - **SSRF 硬防线**：强制 HTTPS（可配测试开关）、禁止跟随重定向、构建期/连接期原子 DNS 解析校验 + IP Pinning（拒绝私有/回环/链路本地/CGNAT/ULA/组播及 IPv4-mapped IPv6，防 DNS Rebinding）、剥离内部租户/用户/Same-Token 头、强超时与响应体截断上限（防大响应体 OOM）；
  - 指数退避延迟计算器（带 Jitter）与投递日志/重试调度/死信回调函数式 SPI，供 `ateng-solid-ext-open` 接入表存储与定时重试队列。
- **现有模块通用增强**：`ateng-boot-core`（Base32 工具、`NetUtil` SSRF 内网/保留 IP 判定）、`ateng-boot-satoken`（`TempTokenHelper` 原子消费/试错限流或 `MfaChallengeStore`）、`ateng-boot-web`（`SignKeyProvider`/应用凭据扩展与 Fail-Closed 配置、`@RateLimiter` 支持请求头限流）、`ateng-boot-http`（可选 `disableRedirects` 与自定义 `DnsResolver` 钩子）。

---

## 3. `ateng-cloud` 网关与限流一手源码核查

### 3.1 `ateng-cloud-gateway` 全局过滤链与安全边界现状

1. **过滤链精确顺序**：`ateng-cloud/ateng-cloud-gateway/src/main/java/io/github/atengk/cloud/gateway/constant/GatewayConstants.java#L206-L271` 定义如下（数值越小越先执行）：
   - `ORDER_SECURITY_HEADERS (MIN)` ➔ `ORDER_PATH_VALIDATION (MIN+1)` ➔ `ORDER_TRACE (MIN+2)` ➔ `ORDER_HEADER_SANITIZE (MIN+3)` ➔ `ORDER_CLIENT_IP (MIN+4)` ➔ `ORDER_IP_FILTER (MIN+5)` ➔ `ORDER_OPENAPI_GUARD (MIN+6)` ➔ `ORDER_SIGN_GUARD (-101)` ➔ `ORDER_SA_TOKEN (-100)` ➔ `ORDER_CRYPTO (-95)` ➔ `ORDER_TENANT (-90)` ➔ `ORDER_TRAFFIC_TAG (-80)` ➔ `ORDER_RATE_LIMIT_RESPONSE (-20)` ➔ `ORDER_ACCESS_LOG (MAX)`。
2. **内部受信头清洗现状**：
   - `GatewayHeaderSanitizeFilter.java#L50-L102` 读取 `AtengGatewaySecurityProperties.java#L38-L48` 配置，入站即剥离客户端伪造的 `X-User-Id`、`X-Tenant-Id`（当 `tenant.allowHeader=false`）、`X-Ignore-Tenant`、`Same-Token`、`SAME_TOKEN`、`SA-SAME-TOKEN`、`TX_XID`、`X-Traffic-Lane`、`X-Traffic-Rule` 等内部头，保护下游零信任。
3. **`/open/**` 走 `exclude-paths` 绕过管理端登录时的重大隐患**：
   - 核查 `SaTokenGatewayFilter.java#L95-L109` 与 `#L133-L164` 发现：当请求路径命中 `exclude-paths`（即 `isWhitelisted(path) == true`）时，过滤器虽然跳过 `StpLogic#checkLogin()`，**依然进入 `SaReactorSyncHolder.setContext(exchange)` 并调用 `populateAuthHeaders(exchange, reqBuilder, stp, loginType)`**！
   - `populateAuthHeaders` 会检查 `if (stp.isLogin())`，且由于 `ateng-solid-cloud-gateway` 的 `default-login-type` 为 `"admin"`，一旦调用 `/open/**` 的外部请求顺带携带了有效的管理端 `satoken-admin` Token 或 Cookie，网关就会向 `/open/**` 下游注入管理端用户的 `X-User-Id`、`X-Tenant-Id` 与 `ATTR_AUTHENTICATED=true`，进而触发 `GatewayTenantFilter.java#L76-L85` 用该管理员租户覆盖工作租户！
   - 反之，若请求不带 `satoken-admin`，`injectSameTokenHeaders(reqBuilder)`（`#L133-L164`）依然会正常签发 `Same-Token` / `SAME_TOKEN` / `SA-SAME-TOKEN`（满足下游 `global-check` 零信任拦截）。因此，必须在 `ateng-cloud-gateway` 补充**“匿名/非用户会话白名单路径策略（`anonymousOnlyPaths` 或按路径模式禁用 `populateAuthHeaders`，仅清洗内部头 + 签发 `Same-Token`）”**。
4. **`GatewaySignGuardFilter` 对开放平台动态多应用的差距**：
   - `GatewaySignGuardFilter.java#L171-L173` 在缺少请求头时同样会回退至静态 `properties.getAppId()`；默认绑定基于本地 YAML 静态映射的 `PropertiesGatewaySignKeyProvider`，请求头按 `X-App-Id` 处理而非可配 `X-App-Key`，不支持状态/有效期/IP 白名单/Scope 校验，也无法在网关验签通过后向网关下文与下游注入受信任的 `X-Open-App-Id` / `X-Open-App-Scopes` / 权威 `X-Tenant-Id`。
5. **`ateng-solid-cloud-gateway` 现网路由**：
   - `ateng-solid-server/ateng-solid-cloud/ateng-solid-cloud-gateway/src/main/resources/application.yml` 与 `deploy/nacos/gateway-routes.json`、`deploy/nacos/ateng-solid-cloud-gateway.yaml` 目前仅挂载 `/admin/auth/**` ➔ `ateng-solid-cloud-auth` 与 `/admin/**` ➔ `ateng-solid-cloud-system`，**尚无 `/open/**` 路由与归属服务壳定义**。

### 3.2 `ateng-cloud-gateway` 限流与 `ateng-cloud-sentinel` 按 `X-App-Key` 限流核查

| 组件 | 现网源码锚点 | 实证能力与缺口 |
| :--- | :--- | :--- |
| `ateng-cloud-gateway` 限流解析器 | `ateng-cloud/ateng-cloud-gateway/src/main/java/io/github/atengk/cloud/gateway/ratelimit/ApiKeyResolver.java#L1-L39`<br/>`ateng-cloud/ateng-cloud-gateway/pom.xml` | 网关内置 `IpKeyResolver`、`UserKeyResolver`、`ApiKeyResolver`（`Path + "_" + IP`），依托 Spring Cloud Gateway + Redis `RequestRateLimiter` 令牌桶实现网关限流；**缺口**：无按指定请求头（如 `X-App-Key`/`X-App-Id`）或“路径 + AppKey”维度限流的 `HeaderKeyResolver`。网关工程本身**不引入** `ateng-cloud-sentinel`。 |
| `ateng-cloud-sentinel` | `ateng-cloud/ateng-cloud-sentinel/pom.xml#L33-L56`<br/>`ateng-cloud/ateng-cloud-sentinel/src/main/java/io/github/atengk/cloud/sentinel/parser/AtengRequestOriginParser.java#L35-L77`<br/>`ateng-cloud/ateng-cloud-sentinel/src/main/java/io/github/atengk/cloud/sentinel/nacos/SentinelNacosRuleSubscriber.java#L96-L107` | ① **仅面向 Servlet WebMVC**（依赖 `spring-cloud-starter-alibaba-sentinel` + `sentinel-datasource-nacos`），**无网关 Reactive 适配器**；且 `ateng-solid` 的 `CloudGateway`/`CloudAuth`/`CloudSystem` 三壳 ArchUnit 守卫当前均显式禁用 Sentinel；<br/>② `SentinelNacosRuleSubscriber` 已完整支持从 Nacos JSON 动态订阅 `FlowRule`、`DegradeRule`、`ParamFlowRule`、`SystemRule`、`AuthorityRule`；<br/>③ **核心缺口**：`AtengRequestOriginParser` 写死了四级优先级：`originHeader`（`X-Origin-Service`）>`gatewayHeader`（`X-Gateway-Caller`）>`TenantContextHolder`>`ClientIp`>`"default"`。若直接复用 `originHeader`/`gatewayHeader` 会与微服务内部调用来源语义混淆且易被网关头策略影响；底座尚**不支持独立、可配置优先级的自定义应用标识头（如 `X-App-Key`）作为 Origin 或 Nacos `ParamFlowRule` 参数提取器**。 |

---

## 4. `ateng-ui` 底座与双轨管理端现状核查

### 4.1 `ateng-ui` 底座组件与工具库核查

| 资产 | 现网位置与锚点 | 实证能力与缺口 |
| :--- | :--- | :--- |
| 二维码渲染（`otpauth://`） | `ateng-ui/packages/barcode-vue/package.json#L37-L39`<br/>`ateng-ui/packages/barcode-vue/src/index.ts`<br/>`ateng-ui/packages/barcode-vue/src/components/AtengQRCode.vue`<br/>`ateng-ui/packages/barcode-vue/vite.config.ts` | `AtengQRCode` + `useQRCode` 基于 `qr-code-styling` 已可直接渲染 TOTP `otpauth://` URI。**工程缺口**：`barcode-vue` 的唯一入口 `src/index.ts` 将 `AtengQRCode` 与 `AtengBarcode`（`jsbarcode`）、`AtengCodeScanner`（`html5-qrcode` 扫码摄像头）全量聚合导出且全部列为强依赖，同时 `ateng-solid-admin-web/package.json` 尚未安装 `@atengk/barcode-vue`。直接整包引入会将扫码摄像头重依赖带入轻量化管理端登录/个人中心，建议增加子路径导出（如 `@atengk/barcode-vue/qrcode` 将 `jsbarcode`/`html5-qrcode` 设为可选/分离入口）或在 `@atengk/element-plus` 提供纯轻量 QR 组件。 |
| 6 位分段 OTP/TOTP 输入框 | `ateng-ui/packages/element-plus/src/index.ts`<br/>`ateng-ui/packages/element-plus/src/components/captcha/AtengCaptcha.vue#L1-L100` | 全仓库搜遍所有包**无任何分段 OTP/PinCode 输入组件**（`AtengCaptcha` 仅为倒计时获取按钮与图形验证码点击刷新组件）。需在 `@atengk/element-plus` 新建通用受控组件 `AtengOtpInput`（支持 6 位默认长度、自动聚焦跳格、整串粘贴自动拆分填充、Backspace 回退、纯数字与 Recovery Code 模式切换、无障碍 `autocomplete="one-time-code"`）。 |
| 明文脱敏工具 | `ateng-ui/packages/core/src/mask/mask.ts#L28-L192` | 已具备 `formatMask(value, startKeep, endKeep, maskChar)`、`formatMaskPhone`、`formatMaskIdCard`、`formatMaskEmail`、`formatMaskName`；开放平台 AK/SK 遮掩（如 `formatMask(secret, 6, 4)`）与显隐切换可直接复用 `formatMask`，无需重造轮子。 |

### 4.2 双轨管理端接入接缝与不对称现状

| 维度 | `ateng-solid-admin-web`（Element Plus + `@atengk/*`） | `ateng-solid-admin-web-vben`（VBen 5 + `antdv-next`） |
| :--- | :--- | :--- |
| 底层 UI 依赖差异 | `ateng-solid-admin-web/package.json` 消费 `@atengk/core` / `@atengk/vue` / `@atengk/element-plus`（`^1.1.1`），**不依赖 `@atengk/barcode-vue`**。 | `ateng-solid-admin-web-vben/apps/web-solid/package.json` **完全不消费 `@atengk/*`**；底层 `antdv-next`（`apps/web-solid/node_modules/antdv-next/dist/index.d.ts`）已直接内置 `QRCode` 与 `InputOTP`；`@vben-core/shadcn-ui`（`packages/@core/ui-kit/shadcn-ui/src/components/pin-input/input.vue#L110-L119`）亦有 `PinInput`/`PinInputGroup`/`PinInputSlot` 原语（但高层 `VbenPinInput` 内置发送验证码按钮）。 |
| 登录流程与挑战状态机 | `src/views/login/index.vue#L377-L416` 与 `src/views/login/useLoginAuth.ts#L537-L598` 仅存在针对社交绑定的 `loginOverlay` 与 `login-tab` / `login-extra` 插槽；`stores/auth.ts` 与 `useLoginAuth.ts` 默认 `POST /admin/auth/login` 立刻返回带 `tokenValue` 的 `AdminLoginVO` 并直接执行 `finalizeAuthenticatedLogin`。 | `apps/web-solid/src/views/_core/authentication/login.vue`、`use-login-auth.ts` 与 `src/store/auth.ts#L193-L217` 同样预设单阶段直发令牌。**双端对称性缺口**：`use-login-auth.ts#L376-L390` 当前仅向扩展传入 `reportError`/`clearError`，尚未同步透传 `admin-web` 已有的 `reportNotice`/`clearNotice`（`login/index.vue#L640-L641`）。 |
| 个人中心与路由守卫 | `src/views/profile/index.vue#L453-L467` 支持 `profile-tab` 扩展页签与 `?tab=` 双向同步（参考 `modules/ext-auth-social/components/SocialProfileTab.vue`）；`src/router/guards.ts#L181-L192` 对 `meta.extensionPublic === true` 跳过登录检查。 | `apps/web-solid/src/views/_core/profile/index.vue` 同样原生挂载 `profile-tab` 扩展页签；`src/router/guard.ts` 路由守卫逻辑对称，后续增加强制 MFA 绑定引导或新开登录内阶段切换可平滑扩展。 |
| 错误与会话拦截 | `src/utils/http.ts#L85-L99,L157-L228` 将非 `200` 转译为 `BusinessException`，对 `401` 和 `101005` 触发清态；若采用登录响应返回 `mfaRequired=true`（`code=200`），两套客户端均需兼容“收到临时挑战态时不写入 `satoken-admin`”。 | `apps/web-solid/src/api/request.ts`（`AdminRequestConfig` + `AdminApiError`）及 `store/auth.ts#L193-L217` 在未拿到 `tokenValue` 时禁止触发 `accessStore.setAccessToken` 与 `fetchUserInfo()`。 |

---

## 5. `ateng-solid` 现网认证接缝、ArchUnit 红线与契约边界

### 5.1 认证内核 SPI 与 `AuthService#login` 关键接缝

1. **现有认证 SPI（`ateng-solid-common`）**：
   - `AuthGrantHandler`：负责按 `(loginType, grantType)` 执行主凭据认证并返回 `AuthenticatedPrincipal`（`password`、`sms_otp`、`email_otp`、`social` 已使用）。
   - `AuthPostAuthenticateHook`：在主凭据认证通过之后、签发 `satoken-admin` 会话之前执行（`ext-auth-social` 用于绑定社交账号 `SocialBindPostAuthenticateHook`）。
   - `AuthKernelSupport`：向外暴露租户可用性解析、防爆破锁定/失败计数、验证码校验等复用能力。
2. **`AuthService#login` 二阶段 MFA 挑战核心障碍**：
   - 核查 `ateng-solid-server/ateng-solid-auth/src/main/java/io/github/atengk/solid/auth/service/AuthService.java#L235-L273`：`login()` 执行 `handler.authenticate(command)` ➔ 循环调用 `postAuthenticateHooks` ➔ 立刻调用 `issueAdminSession(principal, clientIp)` 签发正式 `satoken-admin` 令牌；并在 `catch (RuntimeException ex)`（`#L264-L267`）中将任意未拦截异常统一记录为**登录失败审计日志**。
   - **架构影响**：在现有 SPI 下，`AuthPostAuthenticateHook` **无法在不记为登录失败的前提下优雅中断登录并返回“需要 MFA 二阶段验证 + `mfaChallengeToken`”的结构化正常响应**。若要兼容所有一阶段登录方式（`password` / `ext-auth-otp` / `ext-auth-social`），需要审慎设计内核挑战短停接缝（例如引入可选 SPI 回调/挑战结果返回，或扩展 `AdminLoginVO` 携带 `mfaRequired`、`challengeToken`、`availableMethods`，在触发挑战时跳过 `issueAdminSession` 且不误写失败审计）。
3. **管理员与登录配置接缝**：
   - `ateng-solid-server/ateng-solid-auth/src/main/java/io/github/atengk/solid/auth/controller/AuthController.java#L108-L112` 的 `GET /admin/auth/login-config`（`LoginConfigVO`）仅暴露 `exposeBeforeLogin=true` 的登录扩展元数据；`ateng-solid-server/ateng-solid-auth/src/main/java/io/github/atengk/solid/auth/controller/ProfileController.java#L108-L114` 的 `GET /admin/auth/info`（`AdminProfileVO`）返回登录态生效的 `enabledExtensions`。
   - `ateng-solid-server/ateng-solid-security/src/main/java/io/github/atengk/solid/security/SolidSecurityWebMvcConfigurer.java#L21-L34` 对 `/admin/**` 挂载 `TenantAvailabilityInterceptor`，后续 `/admin/ext/auth-mfa/**` 登录期二阶段挑战接口需按匿名白名单路径谨慎放行（仅凭合法一次性 `mfaChallengeToken` 校验，且不泄漏租户上下文）。

### 5.2 ArchUnit 架构守卫红线与 `ext-auth-mfa` 三切片强制边界

1. **红线 1 — `cloud-auth` 绝对无库（`CloudAuthArchitectureGuardTest`）**：
   - `ateng-solid-cloud-auth` 严禁依赖 `ateng-solid-system` 实现类、`mybatis`、`flyway`、`jdbc`、DataSource 及 `@DubboService` / `@RestController` / `@Service` / `@Repository` / `*Mapper` 类。
   - 同时，`CloudExtensionCatalogProvider` 要求认证前置扩展必须装配在 `cloud-auth` 进程。因此 **`ext-auth-mfa` 绝对不能做成单模块落库结构**，必须严格复制 `ext-auth-social` 的三切片形态：
     - `ateng-solid-ext-auth-mfa-api`：纯 Java 契约与 `RemoteMfaCredentialService` 接口（无 Web/ORM/RPC 注解）；
     - `ateng-solid-ext-auth-mfa-auth`：挂载于 `bootstrap` 与 `cloud-auth`，负责登录二阶段 MFA 挑战、TOTP/恢复码运行时核验、Redis 防重放与安全锁定，通过 `RemoteMfaCredentialService`（单体直调 / Cloud 下走 `@DubboReference`）获取加密后的用户 TOTP 秘钥与恢复码；
     - `ateng-solid-ext-auth-mfa-storage`：挂载于 `bootstrap` 与 `cloud-system`，负责独立双库 Flyway（`ext_auth_mfa`）、`ext_user_mfa` / `ext_user_mfa_recovery` 表管理、个人中心绑定/解绑/重置恢复码 Controller、删除用户事件清理监听，以及 `cloud-system` 对等注册 `RemoteMfaCredentialDubboFacade`（满足 `ateng-solid-server/ateng-solid-cloud/ateng-solid-cloud-system/src/test/java/io/github/atengk/solid/cloud/system/CloudSystemArchitectureGuardTest.java#L140-L175` 的 1:1 Dubbo Facade 校验）。
2. **红线 2 — 扩展隔离原则（`ArchitectureGuardTest` Rule 18）**：
   - `ateng-solid-server/ateng-solid-bootstrap/src/test/java/io/github/atengk/solid/ArchitectureGuardTest.java#L232-L242` 规定 `io.github.atengk.solid.ext..` 禁止直接依赖 `system` 实现包、`auth`、`security`，所有跨域查询只能依赖 `common` 与 `*-api`。`ext-open` 若需读取系统用户信息、审计日志或发送事件通知，必须通过 `system-api` / SPI 交互。
3. **契约资源号段分配边界（`docs/agents/contracts.md#L26,L73`）**：
   - **业务错误码（6 位连续段）**：`110xxx`（`ext-file`）、`111xxx`（`ext-notice`）、`112xxx`（`ext-auth-otp`）、`113xxx`（`ext-auth-social`）、`114xxx`（`ext-job-local`）已占用；**`115000 ~ 115999` 建议分配给 `ext-auth-mfa`**，**`116000 ~ 116999` 建议分配给 `ext-open`**。
   - **`sys_menu` 确定性种子号段（`50000 ~ 89999`）**：`51000~51004`（`ext-file`）、`52000~52006`（`ext-notice`）、`53000~53006`（`ext-job-local`）已占用，`ext-auth-otp` / `ext-auth-social` 为零菜单种子；**`54000 ~ 54999` 建议分配给 `ext-open`**（权限码前缀 `ext:open:*`，视图路径 `ext/open/<page>/index`），而 `ext-auth-mfa` 默认优先复用个人中心 `profile-tab`（若后续增设管理员“用户 MFA 状态/强制解绑/全局策略页”再评估占用 `55000` 或复用用户列表增强）。

---

## 6. 三大底座（`ateng-boot` / `ateng-cloud` / `ateng-ui`）缺口清单

> 编号延续 `docs/specs/foundation-enhancements-checklist.md`（现行至 `[B50]` / `[C13]` / `[U23]`）。遵循 **Zero Workaround** 原则：以下通用底座能力均严禁在 `ateng-solid` 业务仓打临时补丁绕过。

### 6.1 `ateng-boot` 缺口清单

#### A. 建议新建底座模块（2 项）

| 拟定编号 | 新建模块 | 核心职责与通用能力定位 | 严格排除的上层业务逻辑 |
| :--- | :--- | :--- | :--- |
| **`[B51]`** | **`ateng-boot-mfa`** | 纯 JDK RFC 6238 TOTP 生成与校验（HmacSHA1/256/512、可配位数/步长/时间容差窗口、`MessageDigest.isEqual` 常量时间比对）、RFC 3986 安全的 `otpauth://totp/` URI 构建器、一次性恢复码生成与单向哈希校验工具、TOTP 同时间步防重放校验 SPI（含 Redis Lua 原子实现，错误码建议规划 `63001~`）。 | 不含 `ext_user_mfa` 数据库表、不含租户/角色强制 MFA 策略、不含登录期挑战态 Controller。 |
| **`[B52]`** | **`ateng-boot-webhook`** | 标准化出站事件信封（`eventId`/`eventType`/`timestamp`/`tenantId`/`data`）、HMAC-SHA256 签名与主副密钥轮换头（`X-Webhook-Id`/`X-Webhook-Timestamp`/`X-Webhook-Signature`）、**SSRF 硬防线**（禁 3xx 重定向、DNS Pinning 校验阻断内网/回环/元数据 IP、禁内部 `X-Tenant-Id`/`X-User-Id`/`Same-Token` 头外泄、强超时与响应体截断）、指数退避时间计算与投递状态/死信回调 SPI（错误码建议规划 `64001~`）。 | 不含订阅端点的 DB 表与管理端 CRUD、不含特定消息队列/定时表调度实现。 |

#### B. 现有模块通用增强（4 项）

| 拟定编号 | 所属模块 | 源码缺口锚点 | 期望通用增强（100% 向后兼容） |
| :--- | :--- | :--- | :--- |
| **`[B53]`** | **`ateng-boot-core`** | `CryptoUtil.java#L222-L244`（缺 Base32）<br/>`NetUtil.java` / `CidrMatcher.java`（缺保留地址判别） | ① 新增 RFC 4648 `Base32Util`（或并入 `CryptoUtil`），支持无填充/有填充标准 Base32 编解码；<br/>② `NetUtil` 新增 `isInternalOrReservedAddress(InetAddress)`（覆盖 Loopback、RFC1918 私网、Link-Local 含 `169.254.169.254`、CGNAT `100.64.0.0/10`、IPv6 ULA/Site-Local/Multicast/IPv4-mapped IPv6），作为 `ateng-boot-webhook` 与 `ateng-boot-http` 共用安全底座。 |
| **`[B54]`** | **`ateng-boot-satoken`** | `TempTokenHelper.java#L32-L131` | 增强 `TempTokenHelper`（或同包 `ChallengeTokenHelper`），支持基于 Redis Lua 的“单次原子读取消费（`consumeTempToken`）”及“带试错上限计数与自动销毁的挑战令牌”（满足 MFA 登录挑战防暴力枚举与并发重放，保持既有 `parseTempToken` 向后兼容）。 |
| **`[B55]`** | **`ateng-boot-web`** | `ApiSignAspect.java#L254-L296,L449-L457`<br/>`SignKeyProvider.java#L20-L62`<br/>`LimitType.java#L9-L30` & `RateLimiterAspect.java#L246-L250` | ① `@ApiSign` / `WebProperties.SignProperties` 新增 `allowDefaultFallback`（默认保持兼容，OpenAPI 场景可关停禁落 `"default"`）、支持自定义标识头名（兼容 `X-App-Id`/`X-App-Key`）、缺失密钥/禁用应用区分映射为 `401`/`403`（不再裸抛 `500`）且可选开启 Nonce Store Fail-Closed；<br/>② 扩展可选 `OpenSignPrincipal` / 应用状态与 IP/Scope 前置校验 SPI（向后兼容原 `SignKeyProvider`）；<br/>③ `LimitType` 增加 `HEADER` 维度，且 `RateLimiter` / `RateLimiterAspect` 支持从 HTTP 请求头（如 `X-App-Key`）与可选上下文提取限流键。 |
| **`[B56]`** | **`ateng-boot-http`** | `ApacheHttpClient5Factory.java#L116-L169`<br/>`JdkHttpClientFactory.java#L67-L154`<br/>`TraceContextInterceptor.java#L176,L194` | ① 为客户端配置 `HttpClientItemProperties` 与 `RequestOptions` 增加 opt-in 的 `followRedirects`（支持显式禁用重定向）与自定义安全 `DnsResolver` / IP 黑名单校验钩子；<br/>② 支持默认或按模板显式禁用内部上下文透传（防止未配置白名单的外呼场景意外泄露 `X-Tenant-Id`/`X-User-Id`）。 |

### 6.2 `ateng-cloud` 缺口清单

> 结论判断：无需为 Wave 3 新建 `ateng-cloud-*` 独立 Starter，均属既有模块通用增强（延续 `[C13]` 编号至 `[C14]` ~ `[C16]`）。

| 拟定编号 | 所属模块 | 源码缺口锚点 | 期望通用增强（100% 向后兼容） |
| :--- | :--- | :--- | :--- |
| **`[C14]`** | **`ateng-cloud-gateway`** | `SaTokenGatewayFilter.java#L95-L109,L133-L164` | 针对白名单路径新增可选“纯匿名通道”配置（如 `anonymous-only-paths: ["/open/**"]` 或等效策略）：命中的路径执行 `GatewayHeaderSanitizeFilter` 清头并继续向微服务签发 `Same-Token`，但**强制跳过 `populateAuthHeaders` 会话身份注入**，彻底杜绝请求顺带携带 `satoken-admin` Token/Cookie 时向 `/open/**` 下游泄漏管理端用户与租户身份。 |
| **`[C15]`** | **`ateng-cloud-gateway`** | `GatewaySignGuardFilter.java#L171-L173`<br/>`ApiKeyResolver.java#L1-L39` | ① `GatewaySignGuardFilter` 支持关闭缺失 App 标识头的静态 `"default"` 回退，支持自定义请求头名（如 `X-App-Key`）、动态应用校验 SPI 结果注入受信下游头（如 `X-Open-App-Id` / `X-Tenant-Id`）并在未通过时规范输出 JSON `401`/`403`；<br/>② 新增通用 `HeaderKeyResolver`（支持按请求头如 `X-App-Key` 或 `Header + Path` 组合维度），配合网关 Redis `RequestRateLimiter` 实现网关入口级应用限流。 |
| **`[C16]`** | **`ateng-cloud-sentinel`** | `AtengRequestOriginParser.java#L35-L77`<br/>`AtengSentinelProperties.java` | 新增通用可配置请求头列表 `origin-headers`（如映射 `X-App-Key` 并可选加前缀 `app:`），使其优先级可与 `X-Origin-Service`/`X-Gateway-Caller` 解耦配置（并支持 Nacos `AuthorityRule` / `FlowRule` 按来源应用鉴权与限流）；若后续引入网关 Sentinel 适配，再评估补充 Reactive Gateway 限流 Starter 与 ArchUnit 放行。 |

### 6.3 `ateng-ui` 缺口清单

> 注：`ateng-ui` 缺口仅直接影响消费 `@atengk/*` 的 `ateng-solid-admin-web`（延续 `[U23]` 编号至 `[U24]` ~ `[U25]`）；`ateng-solid-admin-web-vben` 已通过 `antdv-next` 原生具备 `QRCode` 与 `InputOTP`。

| 拟定编号 | 所属包/类型 | 源码缺口锚点 | 期望通用改造与边界说明 |
| :--- | :--- | :--- | :--- |
| **`[U24]`** | **`@atengk/element-plus`**<br/>（新建通用组件） | `ateng-ui/packages/element-plus/src/index.ts`<br/>`ateng-ui/packages/element-plus/src/components/captcha/AtengCaptcha.vue#L1-L100` | 新建纯受控分段 OTP/TOTP 输入框组件 **`AtengOtpInput`**（支持可配位数默认 `6`、自动聚焦下一格、整串粘贴填充、退格回退、支持纯数字或字母数字恢复码切换、无障碍 `one-time-code` 与大字号等宽样式），同时补全 `GlobalComponents` 与 `.vue.d.ts` 类型声明。 |
| **`[U25]`** | **`@atengk/barcode-vue`**<br/>（现有模块导出裁剪增强）<br/>*或 `@atengk/element-plus`* | `ateng-ui/packages/barcode-vue/package.json#L37-L39`<br/>`ateng-ui/packages/barcode-vue/src/index.ts`<br/>`ateng-ui/packages/barcode-vue/vite.config.ts` | 将 `@atengk/barcode-vue` 拆分独立子路径入口（如 `./qrcode` 仅引用 `qr-code-styling`，将 `jsbarcode` 与 `html5-qrcode` 设为 `peerDependencies` 可选依赖或独立分包出口），避免 `ateng-solid-admin-web` 仅为了渲染 `otpauth://` TOTP 二维码而被迫捆绑扫码摄像头等无关重依赖。 |

---

## 7. 留待下游 Grilling 拍板的关键决策点

为确保下一步进入 `Spec` 拆解与底座建单时前后端及多端契约零返工，以下 **7 项核心架构决策**建议通过 `/grill-me` 逐一拍板：

1. **MFA 二阶段登录协议形态与 `AuthService#login` 改造边界**
   - **选项 A（二阶段标准状态返回，推荐）**：扩展 `AdminLoginVO` 增加 `mfaRequired`、`mfaChallengeToken`、`mfaMethods`（如 `["totp", "recovery_code"]`），`AuthService` 新增挑战短路判定（一阶段通过但触发 MFA 时跳过 `issueAdminSession`，以 `code=200` 返回挑战态且不触发失败审计）；前端拿到 `mfaChallengeToken` 后原地切换二阶段 OTP/恢复码视图并调用 `/admin/ext/auth-mfa/verify` 完成换票签发正式 `satoken-admin`。
   - **选项 B（特定业务异常码中断，如 `115001`）**：通过扩展 Hook 抛特定异常拦截签发，需修改 `AuthService#login` catch 块避免误记登录失败审计，且前端须按特殊异常码拦截处理（`AdminLoginVO` 无需改字段，但异常通道承载正常二阶段分支语义较重）。

2. **MFA 适用范围与认证方式正交策略**
   - **`ext-auth-otp`（短信/邮箱验证码登录）与 `ext-auth-social`（OAuth2/OIDC 社交登录）是否也受 MFA 约束？**（全部强制叠加二次验证 / 仅密码登录强制而 OTP 与可信 IdP 可选或豁免 / 按租户安全策略配置）。
   - **MFA 策略层级**：仅支持用户个人在安全中心自愿开启/解绑，还是需要内置“全平台/指定租户/指定角色（如 `super_admin`）强制开启 MFA + 首次登录强制引导绑定流”？以及管理员强行重置/解绑他人 MFA 是否需要独立管理菜单或仅扩展用户管理操作列？

3. **对外开放平台 `ext-open` 的进程装配落位与多应用验签执行点**
   - **装配位置**：短期是复用单体 `bootstrap` + Cloud `ateng-solid-cloud-system`（网关新增 `/open/**` ➔ `ateng-solid-cloud-system`，通过 `Remote*Service` 或本地表直查），还是直接独立拆分为第四微服务壳 `ateng-solid-cloud-open`（端口 `28110+`）？
   - **网关 vs 业务服务双态验签一致性（同源双装配关键！）**：单体无网关而 Cloud 有 `ateng-cloud-gateway`。开放平台 AppKey/Secret 动态验签、Timestamp/Nonce 防重放与 Scope 校验应统一收敛在下游业务核 Filter/Aspect（网关仅做路径透传、清头、`Same-Token` 签发与基础按 `X-App-Key` 限流），还是让网关在边缘直接验签（若网关边缘验签，则网关必将引入 Redis 应用密钥缓存约定及动态应用加载规则同步）？

4. **`/open/**` 开放 API 鉴权协议、请求头命名与限流技术栈对齐**
   - **请求头与签名规范统一**：采用既有 `ateng-boot-web` `SignCanonicalUtil` 的 `X-App-Id`（与 `@atengk/core` `'standard'` 兼容），还是为开放平台显式命名 `X-App-Key`（需底座 `[B55]`/`[C15]` 支持自定义头名）？多租户开放应用归属如何解析（通过 AppKey 反查应用绑定 `tenantId` 权威覆盖 `TenantContextHolder`，严格拒绝请求外部传入 `X-Tenant-Id` 串租户）？
   - **按 `X-App-Key` 限流底座落位**：当前三壳 ArchUnit 严禁网关/认证/系统引入 `ateng-cloud-sentinel`。P0 限流究竟走 **“网关 Redis `HeaderKeyResolver` + 业务核 `@RateLimiter(LimitType.HEADER)`”**（严格匹配当前零 Sentinel 三壳架构），还是正式开启微服务 `ateng-cloud-sentinel` + 放行 ArchUnit（启动 `[C16]`）？

5. **开放平台密钥（AppSecret / WebhookSecret）存储与明文展示策略**
   - **AppSecret 验签存储**：由于 HMAC-SHA256 验签需要服务端持有效验密钥，AppSecret 应使用 `@FieldEncrypt`（AES/SM4 对称密文入库 + 运行时内存解密验签）还是采用非对称公私钥模式免存服务端共享秘钥？Webhook 签名密钥同理。
   - **前端显隐策略（参考 `formatMask`）**：新建/重置密钥时是仅一次性弹窗明文展示且之后永久脱敏（`sk_****abcd`），还是允许拥有特定高危权限（并受 Sa-Token SafeMode 或二次密码/MFA 校验保护）在详情内按需解密回显？

6. **出站 Webhook 调度器选择与死信重推设计**
   - Wave 2 已落地 `ext-job-local`（或独立轻量定时扫表队列），`ext-open` 出站 Webhook 的异步队列投递与指数退避重试（如 `10s -> 1m -> 5m -> 30m -> 2h`）是依托 `Spring @Async`/Redis 延迟队列 + DB 重试表由扩展内聚调度，还是直接复用 `ext-job-local` 调度内核执行补偿？以及端点连续失败达到阈值时是否自动熔断暂停投递（Circuit Breaker）并发送站内信告警？

7. **双轨前端组件策略（`admin-web` vs `admin-web-vben`）**
   - `admin-web` 是待 `ateng-ui` 完成 `[U24]`（`AtengOtpInput`）和 `[U25]`（`@atengk/barcode-vue` 子路径裁剪）后同步接底座，还是允许 VBen 先行复用 `antdv-next` 的 `InputOTP` / `QRCode` 并同步补齐 `use-login-auth.ts` 的 `reportNotice`/`clearNotice` 能力对齐？
