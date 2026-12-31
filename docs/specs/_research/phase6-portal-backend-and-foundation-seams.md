# Phase 6 · 企业门户公开端点 `/portal/**`、多租户站点解析、Cloud 网关防线与可扩展领域接缝一手源码调研报告

- **调研基准日**：`2026-12-31`
- **对应议题**：`ateng-solid #449`（`wayfinder:research` · 第六阶段后端公开门户 `/portal/**`、多租户站点解析、Cloud 网关防线与可扩展领域接缝实证调研，隶属路线图 `#447`）
- **核查仓库基线**：
  - `ateng-solid`：`dev` @ `b25a95c`
  - `ateng-solid-server`：`dev` @ `89019ff`（[`pom.xml#L73-L74`](../../../ateng-solid-server/pom.xml#L73-L74) 已正式锁版 `ateng-boot:1.3.0`、`ateng-cloud:1.3.0`）
  - `ateng-solid-admin-web`：`dev` @ `7104c7f`（[`package.json#L28-L38`](../../../ateng-solid-admin-web/package.json#L28-L38) 已正式锁版全部 11 个 `@atengk/*@^1.3.0`）
  - `ateng-solid-admin-web-vben`：`dev` @ `677872c`
  - 上游底座只读核查：`ateng-boot` `dev` @ `b7baf5a6`（`v1.3.0`）、`ateng-cloud` `dev` @ `4f4d5f6`（`v1.3.0`）、`ateng-ui` `dev` @ `9b6d42f`（`v1.3.0`）
- **号段与顺序接续实证基准**：
  - 现有官方可插拔扩展共 **22 项**（`file`、`notice`、`openapi`、`auth-otp`、`job-local`、`auth-social`、`auth-mfa`、`open-platform`、`screen`、`message`、`task-center`、`workflow`、`audit-diff`、`sso-server`、`ai`、`document`、`i18n`、`pay`、`member`、`mall`、`desktop`、`workspace`）；按路线图前置约束**永久排除 `ext-ai`**，**彻底废止独立 `satoken-portal` 账号体系**；
  - `sys_menu` 官方扩展确定性种子号段（总池 `50000 ~ 89999`，步长 `1000`）：已占 `51000 ~ 69999`（含 `ext-desktop` `68000 ~ 68204` 与 `ext-workspace` 预留 `69000 ~ 69999` 零菜单种子），**剩余可用 `70000 ~ 89999`（20 个扩展席位）**；
  - 业务错误码官方扩展段（总池 `110000 ~ 199999`，步长 `1000`）：已占 `110000 ~ 130999`（含 `ext-desktop` `129001 ~ 129013` 与 `ext-workspace` `130001 ~ 130008`），**剩余可用 `131000 ~ 199999`（69 个扩展席位）**；
  - Flyway 扩展迁移顺位（基数 `ExtensionFlywayConventions.DEFAULT_MODULE_ORDER = 100`，步长 `+10`）：已占 `100`（`ext-file`）至 `290`（`ext-workspace`）共 20 个有库扩展，**`300+` 充裕空闲**；
  - 上游底座增强台账（[`foundation-enhancements-checklist.md`](../foundation-enhancements-checklist.md)）：已全面锁版收口至 **`[B98]`**（`ateng-boot#1297`）与 **`[C27]`**（`ateng-cloud#228`）；第六阶段如有新增通用底座增强从 **`[B99+]` / `[C28+]`** 接续。
- **调研边界**：聚焦企业对外官网 + CMS 内容发布 + 商务留资线索门户的公开端点 `/portal/**`、多租户多站点解析与防串站防线、Cloud 精简三壳（`gateway`/`auth`/`system`）不增壳约束、`ADR-0004` 底座零补丁红线、既有扩展零耦合协作边界与双轨管理端内容编辑基线；所有结论均溯源至一手 Java / SQL / YAML / Vue / TS 源码核验，未修改任何业务或底座源码。

---

## 核心实证结论摘要

1. **`/portal/**` 在 Cloud 网关应走 `anonymous-only-paths` 而非 `exclude-paths`，且严禁开放 `allow-header-paths` / `allow-anonymous-header-paths`**：`SaTokenGatewayFilter#L166-L184` 对 `anonymous-only-paths` 强制清空会话属性、跳过 `populateAuthHeaders` 且正常签发内部 `Same-Token`，可彻底隔绝浏览器顺带携带 `satoken-admin`/`satoken-app` Cookie 或请求头污染公开站；同时 `/portal/**` 多租户路由应基于可信域名（`Host` / `X-Forwarded-Host` / `X-Portal-Host`）或受控站点编码反查，绝不应像 `/app/**` 那样放行客户端自由伪造 `X-Tenant-Id`。
2. **揭示单体模式一处隐蔽上下文串染风险，确立“显式反查 + 纯 L2 租户实时核验 + `runWithTenant` 切换”安全闭环**：`AtengSaTokenInterceptor#L303-L312` 在命中 `@Anonymous` 白名单时仍会调用 `syncContextIfLoggedIn`，导致单体同源场景下若管理员已登录后台，`TenantContextHolder` 仍会被填入管理员租户；同时 `TenantAvailabilityInterceptor`（[`SolidSecurityWebMvcConfigurer.java#L23`](../../../ateng-solid-server/ateng-solid-security/src/main/java/io/github/atengk/solid/security/SolidSecurityWebMvcConfigurer.java#L23)）仅拦截 `/admin/**` 与 `/app/**`。因此 `/portal/**` 服务层必须**完全忽略入站 `TenantContextHolder`**，严格复用 [`ScreenPublicService.java#L227-L250`](../../../ateng-solid-server/ateng-solid-ext-screen/src/main/java/io/github/atengk/solid/ext/screen/service/ScreenPublicService.java#L227-L250) 黄金范式——先经 `TenantContextHolder.runWithoutTenant` 反查域名映射，再调用 [`RemoteTenantServiceImpl#isTenantAvailable`](../../../ateng-solid-server/ateng-solid-system/src/main/java/io/github/atengk/solid/system/service/remote/RemoteTenantServiceImpl.java#L56-L59)（背后为纯 Redis L2 的 [`TenantStatusCache`](../../../ateng-solid-server/ateng-solid-system/src/main/java/io/github/atengk/solid/system/support/TenantStatusCache.java#L21-L94)，且 `SysTenantService` 停用/软删/改期即时 `evict`，无跨实例 L1 脏滞后）实时校验，未通过则直接阻断返回站点不可用（绝不回落平台默认站 `0`），通过后以 `TenantContextHolder.runWithTenant` 锁定执行。
3. **底座 `v1.3.0` 已 100% 原生满足门户主干需求，仅在“多租户独立域名浏览器直连单体跨域”场景下存在 1 项非阻塞潜在底座增强（`[B99]` 候选）**：多租户隔离闭包、网关 `anonymous-only-paths`、加解密/验签路径排除与 `304` 跳过、IP 限流（`IpKeyResolver` + `@RateLimiters`）、`@Idempotent`、`CaptchaTemplate(scene)` 与 `StorageOperations`/`StorageGuard` 均已就绪；唯有单体 `ateng-boot-web` 的 `DynamicCorsConfigurationSource#L32` 依赖路径不感知的单 Bean `CorsOriginProvider#isAllowed(origin)`，与 Cloud 网关的多 Bean 路径级 `ReactiveCorsOriginProvider`（`C21`/`C27`）不对称。若门户采用推荐的 **同源反代 / SSR BFF 接入拓扑**，浏览器请求与站点同源，**零底座改造即可闭环交付**；若确需允许自定义独立域名浏览器直调单体 `/portal/**`，则建议按 `ADR-0004` 向 `ateng-boot-web` 提报路径级 `ServletCorsPolicyProvider` SPI（并顺带收编 `ext-sso-server`）。
4. **开放式架构评估结论：推荐以单个内聚官方扩展 `ateng-solid-ext-portal` 承载全量门户业务，并以零编译耦合 SPI 弱联动 3 项既有扩展，绝不强绑 `ext-file`/`ext-i18n`/`ext-notice`/`ext-job-local`**：将站点/域名、结构化区块/单页、产品/案例/新闻/公告、帮助文档与公开下载、留资线索收敛为单一扩展 `ateng-solid-ext-portal`（挂 `cloud-system`、菜单 `70000~70999`、错误码 `131000~131999`、Flyway `300`），可避免跨扩展物理隔离守卫（`ArchitectureGuardTest`）引发的冗余 SPI 胶水并将双轨管理端与脱壳维护成本降到最低；媒体存储直调底座 `StorageOperations`（对齐 `ext-mall` 公开直链 + 预签名双层范式）、定时发布内置轻量 `@Scheduled` 扫表（对齐 `ExtNoticeScheduleJob`），并经既有 `common/spi` 无侵入弱联动 `NoticeSendService`（新留资站内信/SSE 通知）、`MessageSendService`（新留资邮件/群机器人告警）与 `AuditDiffService`（站点配置与发布变更审计）。
5. **匿名留资防刷可零新增底层依赖搭建五层纵深防线，且彻底隔离后台登录验证码**：实证 `AuthService#L316` 调 `captchaTemplate.generate()`（`scene=null`，键 `captcha:<key>`），而 `ateng-boot-web` `CaptchaTemplate#L111-L226` 已原生支持 `scene`（最大 32 字符 `^[A-Za-z0-9_-]{1,32}$`）、SVG 零字体渲染、原子 `getAndDelete` 一次一密与恒定时间比对；门户仅需独立挂载 `GET /portal/captcha` 并传入 `scene = "pl_" + siteTenantId`（最长 22 字符），即可在 Redis 键空间同时物理隔离后台登录验证码与其他租户站点验证码，配合独立开关 `ateng.solid.ext.portal.lead.captcha-enabled`、网关写路由独立 `ipKeyResolver` 限流、应用层 `@RateLimiters`（IP + 联系方式摘要）、蜜罐字段与 `@Idempotent` 防重完成闭环。
6. **双轨管理端编辑与编排储备远超预期，关键决策点在“正文存储格式（Markdown 原生 vs 受控 HTML 净化）”**：`ateng-ui` 已正式发版 **`@atengk/editor-vue@^1.3.0`**（TipTap v2 + ProseMirror + `tiptap-markdown`，支持 HTML / Markdown / JSON 三轨双向绑定、图片直传占位、表格与斜杠命令），`ateng-solid-admin-web` 仅需增配该正式依赖即可开箱；`ateng-solid-admin-web-vben` Monorepo 内 **`packages/effects/plugins/src/tiptap/`** 已内置 VBen TipTap v3 编辑器组件及 `use-sortable`（`sortablejs`）、`markdown-it`、`dompurify`；但后端 `ateng-solid-server` 当前**无 HTML 白名单净化依赖**（`ateng-boot-web` `XssCleaner` 仅支持纯文本 `ESCAPE`/`STRIP`），因此正文若存裸 HTML 必须补齐服务端白名单 HTML 净化器，而采用 Markdown 作为权威正文真源则天然零服务端 XSS 持久化风险且双端可低成本对齐。

---

## 一、公开端点 `/portal/**` 安全链路、Cloud 精简三壳防线与多租户站点解析实证

### 1.1 网关与下游安全防线 8 维行为实证矩阵

逐行核查 `ateng-solid-security`、`ateng-solid-bootstrap/src/main/resources/application*.yml`、`ateng-solid-cloud-gateway/src/main/resources/application*.yml`、`ateng-solid-cloud-system/src/main/resources/application.yml` 及上游 `ateng-boot` / `ateng-cloud` `v1.3.0` 源码，`/portal/**` 在各安全环节的现行行为与目标配置如下：

| 安全维度 | 一手源码与配置锚点 | 现行机理实证 | `/portal/**` 推荐安全策略 |
| :--- | :--- | :--- | :--- |
| **网关认证通道（`anonymous-only-paths` vs `exclude-paths`）** | `ateng-cloud/ateng-cloud-gateway/.../SaTokenGatewayFilter.java#L166-L184`<br>[`cloud-gateway/application.yml#L454-L506`](../../../ateng-solid-server/ateng-solid-cloud/ateng-solid-cloud-gateway/src/main/resources/application.yml#L454-L506) | `exclude-paths` 仅跳过强制登录拦截，但若请求顺带携带有效 Cookie/Token，仍会调用 `populateAuthHeaders` 注入 `X-User-Id`/`X-Tenant-Id`；`anonymous-only-paths` 优先级更高，**强制 `clearSessionAuthAttributes` 跳过主会话身份提取**，仅按开关签发内部 `Same-Token`。 | **必须配置 `anonymous-only-paths: [/portal/**]`**（同 `/open/**`、`/public/ext/screen/**`、`/public/ext/file/share/**`、`/public/ext/desktop/**`），彻底隔离管理员/会员登录态渗透。 |
| **网关与下游租户头白名单（`allow-header-paths` / `allow-anonymous-header-paths`）** | `ateng-cloud/.../GatewayHeaderSanitizeFilter.java#L103-L106`<br>`ateng-cloud/.../GatewayTenantFilter.java#L120-L128`<br>`ateng-boot/.../AtengSaTokenInterceptor.java#L665-L711`<br>[`TenantHeaderSwitchValidatorImpl.java#L32-L38`](../../../ateng-solid-server/ateng-solid-security/src/main/java/io/github/atengk/solid/security/TenantHeaderSwitchValidatorImpl.java#L32-L38) | 当前仅 `/app/**` 配置了网关 `allow-header-paths` 与下游 `allow-anonymous-header-paths`，且 `TenantHeaderSwitchValidatorImpl#L34` 对匿名 `X-Tenant-Id` 硬锁定仅放行 `loginType="app"`；其余路径入站 `X-Tenant-Id` 在网关边缘即被物理剥离，下游匿名请求亦直接忽略。 | **严禁将 `/portal/**` 加入 `allow-header-paths` 或 `allow-anonymous-header-paths`**！门户目标租户必须由服务端经域名/站点映射反查确定，绝不信任客户端直传的任意数字 `X-Tenant-Id`。 |
| **下游 Sa-Token 拦截器与单体隐蔽串染点** | `ateng-boot/.../AtengSaTokenInterceptor.java#L303-L313, L605-L627`<br>[`bootstrap/application.yml#L308-L317`](../../../ateng-solid-server/ateng-solid-bootstrap/src/main/resources/application.yml#L308-L317)<br>[`cloud-system/application.yml#L366-L375`](../../../ateng-solid-server/ateng-solid-cloud/ateng-solid-cloud-system/src/main/resources/application.yml#L366-L375) | 全域开启 `check-login: true`，`/portal/**` 控制器方法须逐一显式标注 `@Anonymous` 以进入 `anonymousRules` HTTP-Method 感知白名单。**关键实证风险**：`AtengSaTokenInterceptor#L308` 在命中白名单放行后仍会执行 `syncContextIfLoggedIn(request, null, false)`——单体模式下若管理员同域访问官网，线程 `TenantContextHolder` 与 `UserContextHolder` 会被注入管理员上下文！ | ① 严禁在 `/portal/**` 服务中直接消费 `TenantContextHolder.getTenantId()`；② 全部 `/portal/**` 业务读写强制包裹于域名/站点解析后的 `TenantContextHolder.runWithTenant(String.valueOf(siteTenantId), ...)` 栈帧内，确保 100% 屏蔽并发/同域登录态干扰。 |
| **租户运行时可用性拦截器（`TenantAvailabilityInterceptor` `101005`）** | [`TenantAvailabilityInterceptor.java#L29-L63`](../../../ateng-solid-server/ateng-solid-security/src/main/java/io/github/atengk/solid/security/TenantAvailabilityInterceptor.java#L29-L63)<br>[`SolidSecurityWebMvcConfigurer.java#L22-L45`](../../../ateng-solid-server/ateng-solid-security/src/main/java/io/github/atengk/solid/security/SolidSecurityWebMvcConfigurer.java#L22-L45) | 仅挂载于 `/admin/**` 与 `/app/**`，且仅在 `LoginHelper.isLogin(loginType)` 为 `true` 时生效；**不会拦截 `/portal/**`**，也不会校验匿名访问的目标站点所属租户是否已停用。 | 门户站点解析器**必须显式调用 `remoteTenantService.isTenantAvailable(siteTenantId)`** 复核停用/软删/过期状态（底层经纯 L2 `TenantStatusCache` 毫秒级生效），不可用时立即阻断，绝不降级平台站。 |
| **网关加解密与验签排除** | [`cloud-gateway/application.yml#L511-L546`](../../../ateng-solid-server/ateng-solid-cloud/ateng-solid-cloud-gateway/src/main/resources/application.yml#L511-L546)<br>`ateng-cloud/.../GatewaySignGuardFilter.java`（`[C23]`） | 公开端点与外部协议端点统一列入 `ateng.cloud.gateway.crypto.exclude-paths` 与 `sign.exclude-paths`；且 `GatewaySignGuardFilter` 与 `GatewayCryptoFilter` 已由 `[C23]` 跳过 `304 NOT_MODIFIED` 与 `204 NO_CONTENT`。 | 将 `/portal/**` 同步列入 `crypto.exclude-paths` 与 `sign.exclude-paths`（含 Nacos 模板同步），确保未来开启边缘加密/验签时不误伤官网公开访客、SEO 爬虫与 `ETag`/`304` 协商。 |
| **XSS 过滤器与富文本提交边界** | `ateng-boot/ateng-boot-web/.../WebProperties.java#L1015-L1020`<br>`ateng-boot/ateng-boot-web/.../AtengWebAutoConfiguration.java#L234-L354`<br>`ateng-boot/ateng-boot-web/.../XssCleaner.java#L55-L103` | `ateng.boot.web.xss.enabled` 默认 `false`（仅 `ext-pay` 预置了 `/public/ext/pay/notify/**` 的 `exclude-urls`）；若宿主主动开启全局 XSS，`XssCleaner` 仅提供 `ESCAPE`（全转义 HTML 实体）或 `STRIP`（全剥离标签），且支持方法/类级 `@XssIgnore` 与 `exclude-urls`。 | ① 公开留资端点 `/portal/leads/**` 即使开启全局 XSS 也完全兼容（纯文本字段可清洗/校验）；② 管理端内容保存接口（`/admin/ext/portal/**` 承载 Markdown/HTML/JSON 正文）应标注 `@XssIgnore` 防全局 XSS 误破坏代码块符号（如 `<>`、`&`），并由门户域按选定的正文格式执行专项白名单净化或纯 Markdown 校验。 |
| **网关与下游双层 IP 限流** | [`cloud-gateway/application.yml#L57-L69, L320-L332`](../../../ateng-solid-server/ateng-solid-cloud/ateng-solid-cloud-gateway/src/main/resources/application.yml#L57-L69)<br>`ateng-cloud/.../IpKeyResolver.java#L39-L71`<br>`ateng-boot/.../RateLimiterAspect.java#L173-L245` | 网关 `RequestRateLimiter` 配合 `#{@ipKeyResolver}` 基于可信反代真实 IP 限流，且 `[C18]` 已确保下游业务 `429` 完整透传不破坏 gzip；下游 `@RateLimiter` / `@RateLimiters` 支持 `IP`/`HEADER`/`TENANT`/SpEL 多维叠加并自动按路由模板隔离防串桶。 | Cloud 网关将 `/portal/**` 拆分为**读路由**（`order: 0`，宽限流如 `60/120`）与**写/验证码高敏路由**（`/portal/leads/**`、`/portal/captcha`，`order: -10`，紧限流如 `5/10`），下游叠加 `@RateLimiters` 纵深防刷（单体/Cloud 双态对称）。 |
| **CORS 与 `X-Frame-Options` 安全头** | [`bootstrap/application.yml#L214-L222`](../../../ateng-solid-server/ateng-solid-bootstrap/src/main/resources/application.yml#L214-L222)<br>[`cloud-gateway/application-prod.yml#L14-L33`](../../../ateng-solid-server/ateng-solid-cloud/ateng-solid-cloud-gateway/src/main/resources/application-prod.yml#L14-L33)<br>`ateng-boot/.../DynamicCorsConfigurationSource.java#L42-L83`<br>`ateng-cloud/.../GatewayDynamicCorsWebFilter.java#L138-L220` | `prod` 下单体与网关 `globalcors` 默认均关闭（Fail-Closed）；Cloud 网关已具备多 Bean 路径级 `ReactiveCorsOriginProvider`（`C21`/`C27`），而单体 `ateng-boot-web` 仅有路径不感知的单 Bean `CorsOriginProvider#isAllowed(origin)`（详见 §1.4）。 | **首选部署拓扑**：门户由 SSR BFF 或 Nginx 同源反代 `/portal/**`（零浏览器跨域）；若需支持多租户独立域名浏览器直连 API，Cloud 网关可通过独立 `PortalGatewayCorsOriginProvider`（仅管 `/portal/**`、`allowCredentials=false`）精准放行活跃站点域名，零污染 `/admin/**`。 |

### 1.2 多租户站点解析完整服务端链路与防伪造/防串站机制

#### 1. 网关 `Host` / `X-Forwarded-Host` / `X-Portal-Host` 透传实证

一手核查 `ateng-cloud-gateway` 与 `ateng-boot-web` 源码，确认以下转发头事实：
1. **边缘清洗不误杀站点域名头**：`AtengGatewaySecurityProperties#CORE_SANITIZE_HEADERS`（`#L27-L44`）与 `GatewayHeaderSanitizeFilter#resolveSanitizeHeaders`（`#L198-L250`）仅清洗内部信任头（`X-User-Id`、`X-Tenant-Id`、`Same-Token`、`X-Gateway-Caller`、`X-Sign-App-Id` 等），**不清洗** `Host`、`X-Forwarded-Host` 与自定义 `X-Portal-Host`。
2. **Spring Cloud Gateway 默认 `X-Forwarded-Host` 行为**：`ateng-cloud-gateway` 未关闭 Spring Cloud Gateway 默认的 `XForwardedHeadersFilter`，也未配置 `PreserveHostHeader`。因此请求经 `cloud-gateway` 负载均衡转发至 `cloud-system` 时：
   - 下游 `cloud-system` 收到的 HTTP `Host` 头已被 Netty 客户端改写为下游实例地址（如 `10.0.1.12:28102`），**不可在 Cloud 下游直接用 `request.getHeader("Host")` 识别外网站点域名**；
   - 原始外网域名会由网关 `XForwardedHeadersFilter` 写入 `X-Forwarded-Host`（或在多级反代 Nginx -> Gateway -> `cloud-system` 时以逗号串联最左项为原始外网 Host）；
   - 若前端采用 SSR 框架（如 Nuxt / Next.js / Astro）在服务端发起 BFF 请求至内网网关/单体，SSR 进程可在内网受控注入 `X-Portal-Host`（传入浏览器访问 SSR 的真实 `Host`）。
3. **防公网伪造 `X-Forwarded-Host` / `X-Portal-Host` 的信任边界**：
   - `ateng-boot-web` 的 [`IpUtil.java#L39-L163`](../../../ateng-solid-server/ateng-solid-bootstrap/src/main/resources/application.yml#L102) 已通过 `ateng.boot.web.trusted-proxies`（`${SOLID_TRUSTED_PROXIES:}`）建立全局授信代理 CIDR 基线（默认仅信任环回 `127.0.0.1` / `::1`）；`ateng-cloud-gateway` 的 `ClientIpResolver#isFromTrustedProxy`（`#L101-L112`）同理受 `trusted-proxy-cidrs` / `trusted-proxy-count` 守卫。
   - **安全采信规则（Fail-Closed）**：
     - 仅当当前请求的物理直连对端 IP 命中 `trusted-proxies`（含 Cloud 网关内网段、Nginx 反代或 SSR BFF 内网段）时，才按 **`X-Portal-Host` ➔ `X-Forwarded-Host` 首项 ➔ `Host`** 优先级提取待解析域名；
     - 若物理直连对端不在授信代理白名单内（例如公网直连单体或未配代理网段），**坚决忽略入站 `X-Portal-Host` 与 `X-Forwarded-Host`**，仅采信原生 HTTP `Host` 头；
     - **零反射铁律**：提取的域名**仅作为数据库站点映射表的精确查找键**（归一化规则：去前后空白、转小写 `Locale.ROOT`、剥离 `:port` 与尾点 `.`、校验 RFC 1035/1123 合法主机名并拒控制字符/路径符），绝不将其原样拼入重定向 URL、Canonical 链接、邮件链接或缓存响应体（对外绝对链接一律取自站点表已保存的权威 `primary_domain`），彻底根治 Host Header Injection 与缓存投毒。

#### 2. 多租户站点解析与停用拦截全链路

```mermaid
flowchart TD
    A["访客浏览器 / SEO 爬虫 / SSR BFF<br/>访问 /portal/**"] --> B{"部署形态?"}
    B -- "Cloud 微服务" --> C["cloud-gateway<br/>1. HeaderSanitize 物理剥离 X-Tenant-Id/X-User-Id<br/>2. anonymous-only-paths 强制跳过登录态提取 + 签发 Same-Token<br/>3. 读/写分路由 ipKeyResolver 限流<br/>4. 路由至 cloud-system 并透传 X-Forwarded-Host"]
    B -- "Monolith 单体" --> D["ateng-solid-bootstrap<br/>@Anonymous 白名单放行<br/>（注意：忽略可能存在的后台登录态上下文）"]
    C --> E["PortalSiteResolver.resolve(request, fallbackCode)"]
    D --> E
    E --> F{"ateng.solid.tenant.enabled ?"}
    F -- "false（默认单租户）" --> G["强制锁定 siteTenantId = 0<br/>零配置退化单官网，忽略 Host/tenantCode"]
    F -- "true（多租户多站点）" --> H["可信域名提取（Host / X-Forwarded-Host / X-Portal-Host）<br/>归一化去端口小写校验"]
    H --> I["域名映射 L1/L2 缓存（含负缓存）<br/>未命中则 TenantContextHolder.runWithoutTenant 查 ext_portal_site_domain"]
    I -- "命中域名" --> J["获取绑定 siteTenantId & siteId"]
    I -- "未命中域名" --> K{"允许回退 tenantCode / siteCode ?<br/>（开发默认开，生产默认关）"}
    K -- "否或未提供" --> L["Fail-Closed 返回 404 / 站点未配置<br/>（绝不静默串至其他租户）"]
    K -- "是且命中有效编码" --> M["经 RemoteTenantService.getTenantByCode 反查 siteTenantId"]
    M --> J
    G --> N["站点状态校验（已发布/未下线）"]
    J --> O["实时校验 RemoteTenantService.isTenantAvailable(siteTenantId)<br/>纯 Redis L2 TenantStatusCache（停用即时 evict）"]
    O -- "false（租户停用/过期/软删）" --> P["立即拦截返回 404 / 站点不可用错误码<br/>严禁降级至平台默认租户 0 防串站"]
    O -- "true（租户可用）" --> N
    N -- "站点已下线/维护" --> P
    N -- "站点正常" --> Q["TenantContextHolder.runWithTenant(siteTenantId, ...)<br/>执行全部内容读取 / 留资写入 / 缓存分桶"]
```

#### 3. 停用租户实时拦截不变量实证

经一手核查 [`RemoteTenantServiceImpl.java#L48-L59`](../../../ateng-solid-server/ateng-solid-system/src/main/java/io/github/atengk/solid/system/service/remote/RemoteTenantServiceImpl.java#L48-L59)、[`TenantStatusCache.java#L21-L94`](../../../ateng-solid-server/ateng-solid-system/src/main/java/io/github/atengk/solid/system/support/TenantStatusCache.java#L21-L94) 与 [`SysTenantService.java#L232,L283,L323,L352,L396`](../../../ateng-solid-server/ateng-solid-system/src/main/java/io/github/atengk/solid/system/service/SysTenantService.java#L352)：
- `TenantStatusCache` 在启用 Redis 时采用 **纯 L2 分布式缓存**（`solid:tenant:status:{tenantId}`，TTL 默认 `60s`，含负缓存哨兵与防击穿互斥锁），**无 JVM L1 副本**；
- `SysTenantService` 在新增、编辑、启停（`TransactionUtil.executeAfterCommit`）、延期与软删租户时均立即执行 `tenantStatusCache.evict(tenantId)`；
- 因此只要门户站点解析器**不将 `tenantAvailable` 缓存到门户本地 L1**，而是每次对命中的 `siteTenantId` 复核 `remoteTenantService.isTenantAvailable(siteTenantId)`，即可在单体与多实例 Cloud 集群下做到**管理员停用租户后毫秒级全集群生效截断官网访问，且 0 串站风险**。

### 1.3 Cloud 精简三壳硬边界与 ArchUnit 守卫核验

一手核查 4 份自动化架构守卫测试，确认第六阶段门户后端挂载拓扑：

| 守卫测试文件 | 核心红线锚点 | 对第六阶段门户扩展的刚性约束 |
| :--- | :--- | :--- |
| [`GatewayArchitectureGuardTest.java`](../../../ateng-solid-server/ateng-solid-cloud/ateng-solid-cloud-gateway/src/test/java/io/github/atengk/solid/cloud/gateway/GatewayArchitectureGuardTest.java#L48-L167) | 严禁依赖 Servlet/ORM/Dubbo/`solid.{common,system,auth,security}`；严禁业务 Controller/Service/Mapper；严禁自定义 `GatewayTenantSwitchValidator`。 | `cloud-gateway` **严禁**直连数据库查门户域名表！网关仅负责 `/portal/**` 路由转发（同步维护 `cloud-gateway/application.yml`、`deploy/nacos/ateng-solid-cloud-gateway.yaml` 与 `deploy/nacos/gateway-routes.json`）、`anonymous-only-paths`、加解密/验签排除、IP 限流与按需无库 Redis Set 动态 CORS Provider（对标 [`SsoServerGatewayCorsOriginProvider.java`](../../../ateng-solid-server/ateng-solid-cloud/ateng-solid-cloud-gateway/src/main/java/io/github/atengk/solid/cloud/gateway/config/SsoServerGatewayCorsOriginProvider.java#L38-L116)）。 |
| [`CloudAuthArchitectureGuardTest.java`](../../../ateng-solid-server/ateng-solid-cloud/ateng-solid-cloud-auth/src/test/java/io/github/atengk/solid/cloud/auth/CloudAuthArchitectureGuardTest.java#L42-L136) | 绝对零持久层/Flyway/Storage/系统实现依赖；严禁暴露 `@DubboService`。 | 已废止 `satoken-portal` 账号体系，门户**完全不介入 `cloud-auth`**，无需像 `ext-member`/`ext-sso-server` 那样拆分 `api`+`auth`+`storage` 三切片，极大简化微服务拓扑！ |
| [`CloudSystemArchitectureGuardTest.java`](../../../ateng-solid-server/ateng-solid-cloud/ateng-solid-cloud-system/src/test/java/io/github/atengk/solid/cloud/system/CloudSystemArchitectureGuardTest.java#L52-L175) | 严禁依赖 `auth`/WebFlux；`@DubboService` 仅限 `facade.*DubboFacade` 且与 `Remote*Service` 1:1 覆盖。 | 门户扩展单模块直挂 **`cloud-system`** 与 **`bootstrap`**；因其纯公开/后台管理均运行在 `cloud-system` 同进程内，**零新增 Dubbo 远程接口开销**，坚守精简三壳不增壳红线。 |
| [`ArchitectureGuardTest.java`](../../../ateng-solid-server/ateng-solid-bootstrap/src/test/java/io/github/atengk/solid/ArchitectureGuardTest.java#L184-L606) + [`ResultCodeSegmentTest.java`](../../../ateng-solid-server/ateng-solid-bootstrap/src/test/java/io/github/atengk/solid/ResultCodeSegmentTest.java#L80-L107) | Controller 全端点显式鉴权或 `@Anonymous`；扩展间物理零依赖；非 Web 边界包零 `jakarta.servlet`；错误码跨模块零碰撞。 | 新建 `ext-portal` 时须对称增补 4 项守卫：① 禁止依赖其他 `io.github.atengk.solid.ext.*` 包；② `service/support/mapper/scheduler/cache/...` 零 `jakarta.servlet` 依赖（仅 `controller`/`web` 边界读取 HTTP 头）；③ `/portal/**` 方法级强制 `@Anonymous` 且 `/admin/ext/portal/**` 严禁 `@Anonymous`；④ `ResultCodeSegmentTest` 锁定 `131000~131999` 独占码段。 |

### 1.4 底座 `1.3.0` 满足度裁决：上层优雅闭环 vs 底座真实通用缺口

严守 [`ADR-0004`](../../adr/0004-foundation-driven-framework-coevolution.md) 与 [底层零补丁规范](../../agents/foundation-first-gate.md)，将调研所见严格分层归类：

#### 1. 已实证 100% 由 `ateng-boot:1.3.0` / `ateng-cloud:1.3.0` 原生满足的能力（零底座改动）

- **多租户跨库隔离与嵌套切换**：`TenantContextHolder#runWithoutTenant` / `#runWithTenant` 栈式闭包（`TenantContextHolder.java#L193-L271`）与 `DefaultTenantLineHandler`（`DENY_ALL` + `LongValue` + `TenantIgnoreTableProvider`）完备就绪；
- **网关纯匿名零信任防线**：`SaTokenGatewayFilter#isAnonymousOnly`（`[C14]`）、`GatewayHeaderSanitizeFilter`、`GatewayCryptoFilter`/`GatewaySignGuardFilter` 路径排除与 `304`/`204` 跳过（`[C23]`）、`IpKeyResolver` + `RequestRateLimiter` + `[C18]` 下游 `429` 透传、以及 `GatewayDynamicCorsWebFilter` 多 Bean 路径级 `ReactiveCorsOriginProvider`（`[C21]`/`[C27]`）均已就绪；
- **匿名留资防刷原语**：`ateng-boot-web` `CaptchaTemplate`（`scene` 隔离 + SVG 零字体 + 原子 `getAndDelete` + 恒定时间比对）、`@RateLimiter`/`@RateLimiters`（IP/SpEL 多维叠加 + `Retry-After`）、`@Idempotent`（自动请求指纹防抖）均已就绪；
- **公开媒体与文档存储**：`ateng-boot-storage` `StorageOperations`（`publicRead` 上传、预签名下载、`calculateHash`）与 `StorageGuard`（白名单 + 严格魔数校验）完备就绪；
- **两级缓存与分布式失效**：`ateng-boot-redis` `RedisCacheTemplate`、`TwoLevelCacheManager` 与 Spring Data Redis `RedisMessageListenerContainer` Pub/Sub 均已就绪。

#### 2. 实证识别的 1 项非阻塞潜在通用底座缺口（候选 `[B99]`，视 CORS 拓扑拍板触发）

| 拟编序号 | 目标底座 / 模块 | 一手源码锚点 | 通用缺口与期望改造（严禁写死 `ateng-solid` 约定） | 触发条件与优先级 |
| :---: | :--- | :--- | :--- | :--- |
| **`[B99]`（按需候选）** | `ateng-boot` · `ateng-boot-web` | `DynamicCorsConfigurationSource.java#L32-L60`<br>`CorsOriginProvider.java#L10-L18`<br>`AtengWebAutoConfiguration.java#L396-L437`<br>对照：`ateng-cloud/.../GatewayDynamicCorsWebFilter.java#L78-L220` 与 [`ADR-0022`](../../../ateng-solid-server/docs/adr/0022-ext-sso-server-three-slice-and-oidc-idp-architecture.md#L18) | 单体 `DynamicCorsConfigurationSource` 仅接受单一全局 `CorsOriginProvider#isAllowed(String origin)`（无 `HttpServletRequest` 参数、路径不感知），导致多扩展（先是 `ext-sso-server`，现是多租户门户 `/portal/**`）无法在不污染 `/admin/**` 的前提下为各自路径动态放行不同来源集合（此前 `ext-sso-server` 不得不手写 `SsoServerMonolithCorsFilter`）。若需支撑多路径动态 CORS，建议在 `ateng-boot-web` 新增与网关 `ReactiveCorsOriginProvider` 对称的有序路径级 `ServletCorsPolicyProvider` SPI，由 `DynamicCorsConfigurationSource` 按 `Order` 优先求值、全部返回 `null` 时回退全局 `CorsOriginProvider`（100% 向后兼容）。 | **低/中（条件触发，不阻塞默认拓扑）**：① 若门户默认锁定 **同源反代 / SSR BFF 接入**，浏览器请求天然同源，**无需触发 `[B99]`**；② 仅当 `#452` 拍板要求“多租户自定义独立域名在单体模式下由浏览器直接跨域请求 `/portal/**`”时触发。 |

> **富文本 XSS 清洗边界说明（非底座缺口）**：`ateng-boot-web` 的 `XssCleaner` 定位为通用纯文本输入防卫（`ESCAPE`/`STRIP`），有意保持零第三方 HTML DOM 解析器重依赖；富文本白名单 HTML 净化属于内容发布领域的垂直诉求，不应强塞入 `ateng-boot-web` 通用 Web 底座。

---

## 二、既有 22 项官方扩展盘点与「新建独立扩展 vs 零耦合弱联动」客观评估

### 2.1 既有 22 项官方扩展全量号段、Flyway 与治理面实证台账

全部数据从 `ateng-solid-server` 源码（`pom.xml`、`*AutoConfiguration.java`、`*ResultCode.java`、`db/migration/ext_*/mysql/*.sql`、`scripts/customize/extensions-manifest.mjs`）及双轨前端 `src/modules/ext-*` 逐项核实：

| # | 扩展 ID | 后端模块拓扑 | Cloud 归属壳 | 错误码号段（实占范围） | `sys_menu` 号段（实占范围） | Flyway 顺位 | 与第六阶段门户关系 |
| :---: | :--- | :--- | :--- | :--- | :--- | :---: | :--- |
| 1 | `file` | 单模块 | `system` | `110000~110999` (`110001~110016`) | `51000~51999` (`51000~51007`) | `100` | **不强绑**（门户直调底座 `StorageOperations`，仅前端按需可选引用） |
| 2 | `notice` | 单模块 | `system` | `111000~111999` (`111001~111009`) | `52000~52999` (`52000~52006`) | `110` | **零耦合弱联动**（消费 `NoticeSendService` SPI 推新留资站内信/SSE；**绝不混用**为官网公告） |
| 3 | `openapi` | 单模块 | `auth`+`system` | 无 | 无 | 无 | 不涉及 |
| 4 | `auth-otp` | 单模块 | `auth` | `112000~112999` (`112001~112009`) | 无 | 无 | 不涉及（管理端登录） |
| 5 | `job-local` | 单模块 | `system` | `114000~114999` (`114001~114012`) | `53000~53999` (`53000~53006`) | `120` | **不强绑**（定时发布内置轻量 `@Scheduled` 扫表，零依赖 `ext-job-local`） |
| 6 | `auth-social` | `api`+`auth`+`storage` | `auth`+`system` | `113000~113999` (`113001~113012`) | 无 | `130` | 不涉及（管理端登录） |
| 7 | `auth-mfa` | `api`+`auth`+`storage` | `auth`+`system` | `115000~115999` (`115001~115014`) | `54000~54999` (`54000~54002`) | `140` | 不涉及（管理端登录） |
| 8 | `open-platform` | 单模块 | `system` | `116000~116999` (`116001~116020`) | `55000~55999` (`55000~55007`) | `150` | 仅可按需经 `OpenWebhookEventPublisher` 外发新留资事件（可选） |
| 9 | `screen` | 单模块 | `system` | `117000~117999` (`117001~117020`) | `56000~56999` (`56000~56007`) | `160` | **不复用**（仅借鉴其 `/public/ext/screen/**` 跨租户反查安全范式） |
| 10 | `message` | 单模块 | `system` | `118000~118999` (`118001~118022`) | `57000~57999` (`57000~57005`) | `170` | **零耦合弱联动**（消费 `MessageSendService` SPI 推新留资邮件/企微/钉钉/飞书告警） |
| 11 | `task-center` | 单模块 | `system` | `119000~119999` (`119001~119018`) | `58000~58999` (`58000~58002`) | `180` | 仅后台大批量线索导出/内容导入按需弱联动 `SolidAsyncTaskSubmitter` |
| 12 | `workflow` | `api`+impl | `system` | `120000~120999` (`120001~120025`) | `59000~59999` (`59000~59401`) | `190` | 首期不强绑（留待二期可选内容发布审批流） |
| 13 | `audit-diff` | 单模块 | `system` | `121000~121999` (`121001~121006`) | `60000~60999` (`60000~60001`) | `200` | **零耦合弱联动**（消费 `AuditDiffService` SPI 记录站点/域名/内容关键发布 Diff） |
| 14 | `sso-server` | `api`+`auth`+`storage` | `auth`+`system` | `122000~122999` (`122001~122020`) | `61000~61999` (`61000~61007`) | `210` | 不涉及（仅参考其网关 Redis 动态 CORS 范式） |
| 15 | `ai` | 单模块 | `system` | `123000~123999` (`123001~123026`) | `62000~62999` (`62000~62503`) | `220` | **明确永久排除** |
| 16 | `document` | 单模块 | `system` | `124000~124999` (`124001~124022`) | `63000~63999` (`63000~63012`) | `230` | 不涉及（面向内部套打与 PDF 治理） |
| 17 | `i18n` | `runtime`+impl | `auth`+`system` | `125000~125999` (`125001~125016`) | `64000~64999` (`64000~64802`) | `240` | **界面词条可选弱联动 / 内容长文必须门户自建**（详析见 §2.2） |
| 18 | `pay` | 单模块 | `system` | `126000~126999` (`126001~126022`) | `65000~65999` (`65000~65011`) | `250` | 不涉及 |
| 19 | `member` | `api`+`auth`+`storage` | `auth`+`system` | `127000~127999` (`127001~127034`) | `66000~66999` (`66000~66304`) | `260` | **首期不强绑**（仅在未来决策需“登录下载/自助查线索”时作为唯一合法身份源复用，绝不新建 `satoken-portal`） |
| 20 | `mall` | 单模块 | `system` | `128000~128999` (`128001~128034`) | `67000~67999` (`67000~67504`) | `270` | 不涉及（重点复用其 [`MallMediaStorageHelper`](../../../ateng-solid-server/ateng-solid-ext-mall/src/main/java/io/github/atengk/solid/ext/mall/support/MallMediaStorageHelper.java#L39-L170) 双层媒体存储范式） |
| 21 | `desktop` | 单模块 | `system` | `129000~129999` (`129001~129013`) | `68000~68999` (`68000~68204`) | `280` | 不涉及（内部员工桌面端） |
| 22 | `workspace` | 单模块 | `system` | `130000~130999` (`130001~130008`) | `69000~69999`（预留，零菜单） | `290` | 不涉及（员工个人空间与登录态全局搜索） |

**`ateng-solid-common/spi/*` 与 `ateng-solid-system-api` 可复用公共契约盘点**：
- `ateng-solid-common/spi/*` 现有 12 组公共纯 Java SPI（`ai`/`audit`/`auth`/`document`/`extension`/`i18n`/`member`/`message`/`notice`/`open`/`pay`/`screen`/`search`/`task`），其中门户可直接零耦合消费（均带 `Noop*` 退避实现）：
  - [`NoticeSendService`](../../../ateng-solid-server/ateng-solid-common/src/main/java/io/github/atengk/solid/common/spi/notice/NoticeSendService.java#L12-L30)（新留资即时站内信 + SSE 红点）；
  - [`MessageSendService`](../../../ateng-solid-server/ateng-solid-common/src/main/java/io/github/atengk/solid/common/spi/message/MessageSendService.java#L11-L35)（`sendAfterCommit` 异步推送邮件/企微/钉钉/飞书群机器人线索告警）；
  - [`AuditDiffService`](../../../ateng-solid-server/ateng-solid-common/src/main/java/io/github/atengk/solid/common/spi/audit/AuditDiffService.java#L13-L47)（站点配置/域名绑定/内容上下线字段级 Diff 审计）；
  - [`OpenWebhookEventPublisher`](../../../ateng-solid-server/ateng-solid-common/src/main/java/io/github/atengk/solid/common/spi/open/OpenWebhookEventPublisher.java)（可选对外开放平台外发 `portal.lead.created` Webhook）；
  - [`SolidExtensionDescriptor`](../../../ateng-solid-server/ateng-solid-common/src/main/java/io/github/atengk/solid/common/spi/extension/SolidExtensionDescriptor.java) & [`ExtensionFlywayConventions`](../../../ateng-solid-server/ateng-solid-common/src/main/java/io/github/atengk/solid/common/spi/extension/ExtensionFlywayConventions.java)（双层可选装配、套餐裁剪与独立双库 Flyway 迁移）；
- `ateng-solid-system-api` 现有 6 项远程契约（`RemoteTenantService`/`RemoteExtensionService`/`RemoteUserService`/`RemotePermissionService`/`RemoteRecipientService`/`RemoteAuditLogService`），其中门户直接消费：
  - [`RemoteTenantService`](../../../ateng-solid-server/ateng-solid-system-api/src/main/java/io/github/atengk/solid/system/api/service/RemoteTenantService.java#L14-L53)（`getTenantByCode`、`isTenantAvailable`）；
  - [`RemoteRecipientService`](../../../ateng-solid-server/ateng-solid-system-api/src/main/java/io/github/atengk/solid/system/api/service/RemoteRecipientService.java)（管理端线索分配跟进人、配置留资站内信接收人时选择租户内正常员工，遵循跨扩展禁止直调 `sys_user` 表红线）。

### 2.2 门户 9 大核心子域「自建闭环 vs 弱联动既有扩展」客观评估

| 门户子域 | 归属建议 | 深度评估依据（为何自建 / 为何不强绑 / 如何弱联动） |
| :--- | :--- | :--- |
| **1. 站点全局治理与多域名绑定**（品牌/Logo/Favicon/SEO/ICP/备案/页头页脚导航/浅深色默认主题/统计脚本白名单） | **新扩展自建闭环** | 强面向多租户多站点路由（`ext_portal_site` + `ext_portal_site_domain` + `ext_portal_nav`），须维护 `domain -> (tenant_id, site_id)` 全局唯一索引与负缓存；与后台 `sys_config`（键值平铺、面向内部管理参数）模型完全不匹配，切勿硬塞进 `sys_config`。 |
| **2. 结构化首页区块与品牌单页**（Hero/特性网格/核心数据/客户 Logo 墙/评价/FAQ/CTA + 关于我们/联系我们/隐私条款单页） | **新扩展自建闭环** | 首页与专题页需要**强类型受控区块模型**（如 `block_type` 白名单 + JSON Schema 校验 + 拖拽排序 + 显隐 + 定时生效），既保证前端设计系统一致性又防止任意脚本注入；**严禁硬套 `ext-screen`**（大屏面向自由坐标画布与实时指标卡片，与响应式 SEO 官网语义格格不入）。 |
| **3. 产品/解决方案、客户案例、新闻资讯与官网公告** | **新扩展自建闭环** | 具备统一的公开 CMS 特征：语义化 `slug`、SEO 标题/摘要/关键词/OG 封面、分类/标签、正文、浏览计数、置顶/推荐、**草稿 ➔ 定时发布 ➔ 已发布 ➔ 下线**生命周期。① **严禁复用 `ext-notice` 充当官网公告**：`ext-notice` 面向内部 `sys_user` 精准收件人回执与 SSE 红点，权限与数据域完全隔离；② **定时发布零强绑 `ext-job-local`**：参照 [`ExtNoticeScheduleJob.java#L25-L57`](../../../ateng-solid-server/ateng-solid-ext-notice/src/main/java/io/github/atengk/solid/ext/notice/job/ExtNoticeScheduleJob.java#L25-L57) 在扩展内自带轻量 `@Scheduled`（配 Redisson 分布式短锁或乐观 CAS 状态推进），即使裁剪 `ext-job-local` 仍开箱可用。 |
| **4. 帮助文档中心与公开下载资源** | **新扩展自建闭环** | 帮助中心需要多级文档树/集合（分类 ➔ 章节 ➔ 文档，支持目录 TOC 与上下篇导航）及公开白皮书/手册下载计数。公开资源与文章插图存储遵循 §2.2 第 9 项，零强绑 `ext-file`。 |
| **5. 商务咨询 / 试用留资与线索跟进** | **新扩展自建闭环** | 覆盖匿名留资表单（姓名/公司/手机或邮箱/意向产品/来源页面/UTM 参数）、防刷校验、线索状态机（待跟进 ➔ 跟进中 ➔ 已转化/无效）、跟进人指派与备注记录、敏感字段 `@FieldEncrypt` 落库 + `@FieldSensitive` 脱敏列表 + Fesod Excel 导出（`@ExcelSensitive`）。 |
| **6. 站内全文搜索**（跨产品/案例/新闻/文档公开聚合检索） | **新扩展自建闭环（预留 SPI）** | ① **严禁混用 `ext-workspace` 的 `SolidGlobalSearchProvider`**：后者绑定登录员工上下文与后台菜单权限；② `ateng-solid-server` 默认零 Elasticsearch 强依赖且以 MySQL 8.x + PostgreSQL 15+/18 为双一等公民（含 H2 离线测试），因此首期在门户扩展内自建跨实体聚合搜索服务，默认走标准 ANSI `LIKE #{...} ESCAPE '!'`（对齐 [`contracts.md §6`](../../agents/contracts.md#L106)），同时抽象内部 `PortalSearchEngine` 接口，允许后续按需接入 `// @db-dialect(postgresql)` `tsvector` / MySQL `FULLTEXT` 或 `ateng-boot-search` 外部搜索引擎。 |
| **7. 多语言内容与界面文案** | **动静分层：正文自建翻译，界面文案弱联动或静态化** | **一手实证不可硬套 `ext-i18n` 存正文**：[`I18nPublicService.java#L132-L167`](../../../ateng-solid-server/ateng-solid-ext-i18n/src/main/java/io/github/atengk/solid/ext/i18n/service/I18nPublicService.java#L132-L167) 将全部 `UI` 分类词条（单值上限 `4000` 字符，[`bootstrap/application.yml#L695`](../../../ateng-solid-server/ateng-solid-bootstrap/src/main/resources/application.yml#L695)）打包为单一 JSON 下发前端，仅适用于按钮/菜单/错误提示等短 UI 词条，**无法承载万字长文、SEO 字段、多语种独立发布状态与分页搜索**。因此：产品/案例/新闻/文档/站点区块正文必须在门户域自建多语言建模（推荐按 `locale_code` 建翻译子表或每语种分记录）；官网固定 UI 文案则由门户前端静态字典托管（或可选弱消费 `/public/ext/i18n/bundle`，且零强依赖 `ext-i18n`）。 |
| **8. 留资通知触达与变更审计** | **零耦合弱联动既有 SPI** | ① **站内实时提醒**：注入 `ObjectProvider<NoticeSendService>`（来自 `ateng-solid-common`），新留资事务提交后向预设销售跟进人发站内信（自动走 `ext-notice` SSE 推至管理后台与桌面工作台）；<br>② **外部渠道告警**：注入 `ObjectProvider<MessageSendService>`，调用 `sendAfterCommit` 经 `ext-message` 推送邮件、企微/钉钉/飞书群机器人通知；<br>③ **配置变更审计**：注入 `ObjectProvider<AuditDiffService>`，记录站点/域名/发布变更前后字段 Diff。三者均自带 `Noop*` 兜底，裁剪或停用对应扩展时零编译/运行期报错。 |
| **9. 媒体文件存储与可选会员联动** | **媒体直调底座存储；会员首期解耦** | ① **媒体存储**：一手核查 [`ExtFileAccessUrlSupport.java#L77-L132`](../../../ateng-solid-server/ateng-solid-ext-file/src/main/java/io/github/atengk/solid/ext/file/support/ExtFileAccessUrlSupport.java#L77-L132) 与 [`MallMediaStorageHelper.java#L39-L170`](../../../ateng-solid-server/ateng-solid-ext-mall/src/main/java/io/github/atengk/solid/ext/mall/support/MallMediaStorageHelper.java#L39-L170)——官网图片/公开下载资料需要高缓存命中的稳定公开直链（配置 `public-base-url` 时输出 `https://cdn.../public/{tenantId}/portal/...`；本地存储/私有桶自动降级 `inline` 或 `attachment` 预签名），且 `ArchitectureGuardTest` 严禁扩展间相互依赖！故应**对标 `ext-mall` 自建独立 `PortalMediaStorageHelper` + `PortalMediaUrlResolver`**（直调 `StorageOperations` + 独立 `StorageGuard` 魔数校验，支持图片与 PDF/ZIP 等公开下载白名单，零依赖 `ext-file`）；<br>② **会员联动**：`ext-member` 独占 `/app/**` + `satoken-app`（[`MemberAuthController.java#L63-L105`](../../../ateng-solid-server/ateng-solid-ext-member-auth/src/main/java/io/github/atengk/solid/ext/member/auth/controller/MemberAuthController.java#L63-L105)）。第六阶段首期保持 `/portal/**` 100% 纯公开匿名可最大化 CDN/SSR 缓存命中率与架构简洁性；未来若需会员登录后下载高价值资料，仅须在客户端复接既有 `/app/auth/**` 体系即可，永不引入第三套账号系统。 |

### 2.3 新建扩展切分架构对比：单扩展内聚模式 vs CMS 与线索双扩展拆分模式

| 评估维度 | 单扩展内聚模式（`ateng-solid-ext-portal`） | CMS 与线索双扩展拆分模式（`ext-portal` + `ext-lead`） |
| :--- | :--- | :--- |
| **架构隔离与跨模块胶水成本** | **极低**：站点域名解析、站点配置、内容/文档与留资表单共享同一 `PortalSiteResolver`、同一多租户缓存、同一错误码枚举与媒体解析器，**零新增 `common/spi` 胶水契约**。 | **高**：受 `ArchitectureGuardTest` 扩展间物理零依赖铁律约束，`ext-lead` 无法调用 `ext-portal` 的域名解析与站点配置（如站点是否开启留资、留资默认通知人、关联咨询产品名称校验），被迫向 `ateng-solid-common` 泄漏门户专属 `PortalSiteSpi`。 |
| **号段与迁移资产消耗** | 仅占 **1 席**：`sys_menu` `70000~70999`、错误码 `131000~131999`、Flyway `300`（`db/migration/ext_portal/{mysql,postgresql}/`）。 | 占 **2 席**（`70000`+`71000`、`131000`+`132000`、Flyway `300`+`310`），增加 Flyway 历史表与启动扫描开销。 |
| **可选裁剪灵活度** | 内置细粒度运行期子开关（如 `ateng.solid.ext.portal.lead.enabled` 默认 `true`、`doc.enabled` 默认 `true`），且纯官网不需要整个门户时一键整扩展物理裁剪。 | 仅当存在“不需要官网内容，但要单独使用匿名留资页”的罕见场景才具独立裁剪意义（实际上匿名表单仍依赖域名与站点外壳）。 |
| **双轨管理端与脱壳脚本维护成本** | **最优**：`admin-web` 与 `admin-web-vben` 各自只需维护 1 个自发现目录 `src/modules/ext-portal/`，在左侧「门户管理」目录下收敛站点配置、首页编排、内容/产品/案例、帮助文档与线索管理页；`extensions-manifest.mjs` 与 `e2e/` 仅增 1 组锚点。 | 双轨前端、Nacos 路由围栏、脱壳清单与 E2E 套件均翻倍维护，且后台操作员在站点配置与线索接收配置间切换割裂。 |
| **Cloud 三壳部署与路由** | 全部直挂 `cloud-system`；网关仅增 1 组 `# === EXT:PORTAL_CFG:START/END ===` 围栏（含公开读、公开写/验证码、管理端 3 条路由）。 | 同挂 `cloud-system`，却需拆出两组围栏、两套验证码限流与重复站点解析逻辑。 |

**一手实证推荐**：采纳**单扩展内聚模式（`ateng-solid-ext-portal`）**，在模块内部以清晰领域子包（`site`、`page`、`content`、`doc`、`lead`、`media`、`search`）解耦并预留 `ateng.solid.ext.portal.lead.enabled` 子开关，同时完全遵循 `ADR-0005`（装配期可整模块裁剪 + 运行期 `ateng.solid.ext.portal.enabled=false` 默认关闭 Opt-in）与双库（MySQL 8.x + PostgreSQL 15+/18）对称迁移规范（防 H2 全局索引冲突统一带 `uk_ep_*` / `idx_ep_*` 表简名前缀，0/1 开关列 Entity 统一 `Integer`，时间由 `DefaultMetaObjectHandler` 自动填充，软删主表继承 `BaseLogicEntity` + `TenantAware<Long>`）。

---

## 三、匿名防刷留资、公开只读缓存一致性与双轨管理端编辑基线实证

### 3.1 匿名留资五层纵深防刷与验证码物理隔离方案

核查 [`AuthController.java#L60-L65`](../../../ateng-solid-server/ateng-solid-auth/src/main/java/io/github/atengk/solid/auth/controller/AuthController.java#L60-L65)、[`AuthService.java#L312-L316`](../../../ateng-solid-server/ateng-solid-auth/src/main/java/io/github/atengk/solid/auth/service/AuthService.java#L312-L316)、[`DefaultAuthKernelSupport.java#L54-L61`](../../../ateng-solid-server/ateng-solid-auth/src/main/java/io/github/atengk/solid/auth/service/DefaultAuthKernelSupport.java#L54-L61) 与上游 `ateng-boot-web` 源码（`CaptchaTemplate.java#L85-L267, L396-L413`、`CaptchaProperties.java#L84`、`RateLimiterAspect.java#L173-L245`、`Idempotent.java#L19-L83`），得出实证设计与避坑清单：

1. **严禁复用 `/admin/auth/captcha` 或无场景 `captchaTemplate.generate()`**：
   - 后台登录验证码调用的是 `captchaTemplate.generate()` / `verify(key, code)`（`scene = null`，物理键 `captcha:<uuid>`），且受 `ateng.solid.auth.captcha-enabled`（E2E 测试常设为 `false`）控制，同时路由挂在 `cloud-auth`；
   - 若门户复用该端点，既会跨壳耦联 `cloud-auth`，又会引发**跨接口验证码重放**（攻击者用门户接口领码刷后台登录，或反之），且关闭登录验证码时会意外裸奔公网留资入口。
2. **原生 `CaptchaTemplate` 场景 + 站点双隔离（零新增依赖）**：
   - `CaptchaTemplate#buildFullKey`（`#L396-L413`）当传入 `scene` 时生成物理键 `captcha:s:<scene>:<uuid>`，并严格校验 `SAFE_SCENE_PATTERN = ^[A-Za-z0-9_-]{1,32}$`；
   - 门户在 `cloud-system` 挂载独立匿名端点 `GET /portal/captcha`，先解析目标 `siteTenantId`，再以 **`scene = "pl_" + siteTenantId`**（如 `pl_0` 或 `pl_1892345678901234567`，最长 `3 + 19 = 22 <= 32` 字符）调用 `captchaTemplate.generate(scene)`；提交留资 `POST /portal/leads` 时同样在解析出 `siteTenantId` 后调用 `captchaTemplate.verifyOrThrow("pl_" + siteTenantId, captchaKey, captchaCode)`；
   - 效果：**后台登录（`captcha:<key>`）与门户留资（`captcha:s:pl_<tenantId>:<key>`）以及不同租户站点之间 100% Redis 键空间物理隔离**，同时天然享受底座 SVG 零字体渲染、CSPRNG UUID、原子 `getAndDelete` 一次一密、恒定时间比对与独立配置开关 `ateng.solid.ext.portal.lead.captcha-enabled`（默认 `true`）。
3. **五层纵深匿名防刷组合**：
   - **L1 边缘网关限流**：`cloud-gateway` 为 `/portal/leads/**` 与 `/portal/captcha` 配置高优先级独立路由（`order: -10`）绑定 `RequestRateLimiter(key-resolver: "#{@ipKeyResolver}")`（如提交 `replenishRate=5, burstCapacity=10`，取码 `replenishRate=15, burstCapacity=30`），防止刷库牵连官网读路由；
   - **L2 应用层 `@RateLimiters` 多维叠加**：在 `POST /portal/leads` 叠加短窗 IP 限流（如 `3次/60s`）+ 长窗 IP 限流（如 `20次/3600s`）+ 联系方式摘要限流（服务层对归一化手机号/邮箱做 SHA-256 限制同目标 `3次/小时`，防恶意用他人手机号轰炸销售）；
   - **L3 场景隔离图形验证码**：默认必检，提交即原子焚毁；
   - **L4 无感反机器人 + 请求指纹防抖**：请求体支持可选蜜罐字段（如 `websiteTrap`，非空则静默拦截防简单爬虫批量灌水）+ 标注底座 `@Idempotent(prefix = "portal:lead:", timeout = 10)`（无 `userId` 时自动按路由 + 匿名 IP + 明文入参 SHA-256 生成防抖指纹，防止连点重复入库）；
   - **L5 隐私合规落库与审计**：联系手机/邮箱字段采用 `@FieldEncrypt` 加密持久化、管理列表 `@FieldSensitive` 脱敏、`operate-log.default-exclude-params` 同步纳入留资敏感入参键（遵循 `ADR-0007`）。

### 3.2 公开只读缓存一致性、`ETag`/`304` 与 SSR 联动范式

一手对照仓内已验证的两种缓存与集群失效范式：
- **`ext-i18n` 条件协商与集群广播范式**：[`I18nPublicController.java#L81-L100`](../../../ateng-solid-server/ateng-solid-ext-i18n/src/main/java/io/github/atengk/solid/ext/i18n/controller/I18nPublicController.java#L81-L100) 返回强 `ETag`（SHA-256 摘要）并在命中 `If-None-Match` 时直接返回 `304 NOT_MODIFIED`（空体零带宽）；[`I18nCacheSyncSupport.java#L67-L199`](../../../ateng-solid-server/ateng-solid-ext-i18n/src/main/java/io/github/atengk/solid/ext/i18n/support/I18nCacheSyncSupport.java#L67-L199) 严格通过 `TransactionSynchronization.afterCommit` 在数据库提交后再刷写 Redis L2、清理本机 L1 并广播集群失效，避免并发读回源把未提交旧数据写回缓存；
- **`ext-open-platform` / `ext-pay` Redis Pub/Sub 轻量热驱逐范式**：[`OpenPlatformCacheEvictRegistrar.java#L20-L60`](../../../ateng-solid-server/ateng-solid-ext-open-platform/src/main/java/io/github/atengk/solid/ext/open/platform/support/OpenPlatformCacheEvictRegistrar.java#L20-L60) 与 [`ExtPayMerchantEvictRegistrar.java#L55-L60`](../../../ateng-solid-server/ateng-solid-ext-pay/src/main/java/io/github/atengk/solid/ext/pay/support/ExtPayMerchantEvictRegistrar.java#L55-L60) 通过可选 `ObjectProvider<RedisMessageListenerContainer>` 条件订阅失效频道，单机无 Redis 环境自动退化为本机有界 LRU（`ConcurrentLruCache`）零报错。

面向企业门户高读低写与 SSR/CDN 友好场景，实证推荐如下缓存与一致性架构：

| 缓存层级 / 载荷 | 缓存键与隔离维度 | 失效与防穿透机制 | HTTP 协商头与 SSR 联动 |
| :--- | :--- | :--- | :--- |
| **域名路由缓存**（`domain -> siteId/tenantId`） | `portal:domain:{normalizedHost}`（L1 短缓存 30s + L2 10m + 负缓存哨兵 60s） | 站点绑定/解绑/停用域名后 `afterCommit` 删 L2 + Redis Pub/Sub 播全集群清 L1；**严禁缓存租户可用态**（始终实时核验纯 L2 `TenantStatusCache`）。 | 仅内部解析使用，不直接暴露给客户端。 |
| **站点全局引导 + 首页区块聚合包**（`GET /portal/bootstrap`、`GET /portal/home`） | `portal:snapshot:{tenantId}:{locale}:{siteVersion}`（L2 15m~30m + 随机抖动） | 每次站点配置、导航、首页区块发布/更新时，事务内递增 `site_version`（或写后刷新版本戳），`afterCommit` 清理 L2 + Pub/Sub 广播清 L1。 | 输出强 `ETag`（含 `tenantId + locale + siteVersion + payloadHash`）、`If-None-Match -> 304`、`Cache-Control: public, max-age=60, stale-while-revalidate=300`、`Vary: Host, X-Portal-Host, Accept-Language, X-Locale`。 |
| **详情与列表只读缓存**（产品/案例/新闻/公告/文档详情与 `sitemap`） | `portal:detail:{tenantId}:{locale}:{type}:{slug}`（L2 15m + 负缓存 60s 防无效 Slug 穿透） | 单条内容发布/更新/下线时定向驱逐详情键并递增列表版本号；**浏览量 `view_count` 不触发缓存失效**（采用 Redis `INCRBY` 异步批量回写数据库，彻底避免高并发阅读击穿缓存）。 | 同上输出强 `ETag` + `304` + 精确 `Vary`，确保 CDN 与浏览器绝不发生多租户或多语种缓存错配。 |
| **SSR / ISR 主动刷新（可选）** | 站点/内容发生发布、下线或导航变更时 | `afterCommit` 异步发布轻量内部事件；若配置了受控 `revalidate-webhook-url`（仅允许白名单/内网受控地址 + HMAC 签名防伪造），主动触发 `portal-web`（Nuxt/Next/Astro）按需失效对应 Tag/Path；未配置时依靠 SSR 短 TTL + `If-None-Match` 304 轻量回源自愈。 | 零强耦合，纯静态 SPA、SSR 服务端渲染与边缘 CDN 均无缝适配。 |

### 3.3 双轨管理端扩展自发现与内容编辑基线实证盘点

一手核查 [`ateng-solid-admin-web/package.json`](../../../ateng-solid-admin-web/package.json#L27-L47)、[`ateng-solid-admin-web/src/extensions/registry.ts`](../../../ateng-solid-admin-web/src/extensions/registry.ts#L22-L33)、[`ateng-solid-admin-web-vben/apps/web-solid/package.json`](../../../ateng-solid-admin-web-vben/apps/web-solid/package.json#L28-L53)、[`ateng-solid-admin-web-vben/pnpm-workspace.yaml`](../../../ateng-solid-admin-web-vben/pnpm-workspace.yaml#L49-L145) 与 `ateng-ui/packages/editor-vue`，双轨管理端 1:1 落地门户运营台（站点与域名、导航与首页区块编排、产品/案例/新闻/公告管理、帮助文档树、线索台账）的现成储备与精确增量如下：

| 能力项 | `ateng-solid-admin-web`（自研 `ateng-ui` 版） | `ateng-solid-admin-web-vben`（VBen v5 + `antdv-next` 版） | 1:1 对等落地增量评估 |
| :--- | :--- | :--- | :--- |
| **扩展自发现与动态路由** | [`registry.ts#L22`](../../../ateng-solid-admin-web/src/extensions/registry.ts#L22) `import.meta.glob('../modules/*/index.ts')` + [`viewResolver.ts#L16`](../../../ateng-solid-admin-web/src/extensions/viewResolver.ts#L16) 映射 `ext/<id>/<page>/index`，已验证 21 个扩展模块。 | [`registry.ts#L27-L32`](../../../ateng-solid-admin-web-vben/apps/web-solid/src/extensions/registry.ts#L27-L32) `import.meta.glob('../modules/ext-*/index.ts')` + [`view-resolver.ts#L17`](../../../ateng-solid-admin-web-vben/apps/web-solid/src/extensions/view-resolver.ts#L17) 1:1 对称。 | **零内核改动**：双端各新建 `src/modules/ext-portal/` 即可自动发现挂载，停用或裁剪零残留。 |
| **富文本与 Markdown 内容编辑器** | `ateng-ui` 已正式发布 **`@atengk/editor-vue@^1.3.0`**（`packages/editor-vue/package.json#L2-L61`，TipTap v2.27 + ProseMirror + `tiptap-markdown`，支持 `v-model` HTML / `v-model:markdown` / `v-model:json`、图片粘贴拖拽上传占位 `FileUploadExtension`、表格/图片/链接气泡、斜杠命令、六点拖拽、0x0 弹窗自愈、脱壳全屏、暗黑 0ms 跟随）。当前 `admin-web/package.json` **尚未引入**。 | Monorepo 内 **`packages/effects/plugins/src/tiptap/`** 已原生内置 VBen TipTap v3 富文本组件（[`tiptap.vue`](../../../ateng-solid-admin-web-vben/packages/effects/plugins/src/tiptap/tiptap.vue#L1-L158) + [`extensions.ts`](../../../ateng-solid-admin-web-vben/packages/effects/plugins/src/tiptap/extensions.ts#L1-L160)，支持工具栏、颜色/高亮/对齐/链接、图片上传进度占位 `imageUpload` 与预览弹窗）；`pnpm-workspace.yaml` catalog 已内置 `@tiptap/*@^3.32.0`、`markdown-it@^15.1.0`、`dompurify@^3.5.1`、`@tailwindcss/typography@^0.5.20`。 | **关键对齐点**：<br>1. `admin-web` 直接安装已正式发版的 `@atengk/editor-vue@^1.3.0`（遵守 `ADR-0004` 零三方替代）；<br>2. VBen 内置 `tiptap` 当前**仅输出 HTML**（缺表格扩展与 Markdown 双向绑定）。若正文锁定 **Markdown 权威存储**，VBen 端可基于现有 `markdown-it` + `dompurify` 封装双栏 Markdown 编辑器（或引入 TipTap Markdown 互转）；若正文锁定 **受控 HTML 存储**，VBen 端直接复用 `@vben/plugins/tiptap` 并按需补充表格扩展（后端须配白名单 HTML 净化）。 |
| **封面图与公开附件上传** | 已有成熟 [`MallImageUploader.vue`](../../../ateng-solid-admin-web/src/modules/ext-mall/components/MallImageUploader.vue#L1-L150) 范式（`el-upload` `:http-request` 走 `@atengk/core` `http` + 前端扩展名/体积校验 + 仅持久化 `objectKey`）与 `AtengUpload`。 | 已有对称 `mall-image-uploader.vue` 范式（`antdv-next` Upload + `@vben/request`）。 | **极低增量**：在 `ext-portal` 模块内复用同构 `PortalMediaUploader`（支持图片预览与白皮书/手册文件上传直调 `/admin/ext/portal/media/upload`）。 |
| **首页结构化区块编排与拖拽排序** | 已引入 `@atengk/grid-layout-vue`，**未引入 `sortablejs`**；但官网首页区块是一维垂直有序流（Section 列表 + 右侧表单抽屉编辑属性），不需要复杂二维自由画布。 | Monorepo 已内置 [`use-sortable.ts`](../../../ateng-solid-admin-web-vben/packages/@core/composables/src/use-sortable.ts)（`sortablejs@^1.15.7`）与 `draggable-list.vue`。 | **低增量**：采用“区块列表（上移/下移/置顶/拖拽排序 + 显隐开关 + 复制）+ 强类型 Schema 属性配置抽屉 + 轻量结构预览”即可在双端快速实现 1:1 稳定交互（`admin-web` 可纯按钮排序或轻量接入原生 Pointer/HTML5 Drag）。 |
| **树形文档目录与线索台账** | 已有 `AtengTable`（`fill` 满高、`defaultHiddenColumns`）、`AtengQueryForm`、`AtengExcelExport`（导出线索）与部门/菜单树交互范式。 | 已有 VxeTable、Vben Form、`excel-export-button.vue` 与树形分栏范式。 | **零基建缺口**：直接复用双端现有表格、分栏树、抽屉表单与 Excel 导出套件。 |

---

## 四、留待 `#452` 决策单拍板的显式问题清单

基于上述一手源码核验，提请下游 `#452` Grilling 决策单逐项拍板以下 **7 项** 核心架构边界：

1. **后端扩展组织形态**：是否锁定**单官方扩展内聚模式（`ateng-solid-ext-portal`）**（挂 `cloud-system`，号段 `sys_menu 70000~70999` / 错误码 `131000~131999` / Flyway `300`，内部按站点/区块/内容/文档/线索子包分层并提供 `lead.enabled` 子开关，弱联动 `NoticeSendService`/`MessageSendService`/`AuditDiffService`），而非拆分为门户内容与线索管理两项独立扩展？
2. **正文权威存储格式与 Stored XSS 治理路线**：面向新闻、产品详情、客户案例与帮助文档正文，拍板采用：
   - **Markdown 权威存储路线**（后端以纯净 Markdown 落库、免引入服务端 HTML 净化三方库、`admin-web` 消费 `@atengk/editor-vue` `v-model:markdown`、`vben` 配双栏 Markdown 编辑器、`portal-web` 统一经安全 Markdown 管线渲染）；还是
   - **受控富文本 HTML 存储路线**（双端 TipTap 富文本直出 HTML，后端显式引入白名单 HTML 净化库清洗后持久化，并在后台写接口标注 `@XssIgnore` 避让全局纯文本 `XssFilter`）？
3. **门户部署接入拓扑与单体路径级 CORS 触发判定**：是否将**同源反代 / SSR BFF 接入拓扑**（浏览器访问 `portal-web` 同域，服务端/Nginx 反代至 `/portal/**` 并由可信代理注入 `X-Forwarded-Host` / `X-Portal-Host`，零浏览器跨域、零底座改造阻塞）作为官方标准拓扑？若同时要求支持“多租户自定义独立域名在单体模式下由浏览器直接跨域调用 `/portal/**`”，是否同步向 `ateng-boot-web` 提报通用路径级动态 CORS SPI（`[B99]`）并在 Cloud 网关新增 `PortalGatewayCorsOriginProvider`？
4. **多租户未命中绑定域名时的兜底与本地开发策略**：当 `ateng.solid.tenant.enabled=true` 且入站 `Host` 未命中 `ext_portal_site_domain` 时，是否锁定**严格防串站策略**——非 `prod` 环境允许通过显式 `?tenantCode=` / `X-Portal-Tenant-Code` 解析便于本地联调，生产环境默认 Fail-Closed 返回 404（可选显式 Opt-in 兜底至平台默认站 `0` 或路径前缀 `/t/{tenantCode}`），且无论何种模式，**已绑定域名所属租户一旦停用/过期一律强制返回不可用、绝不回退平台默认站**？
5. **多语言内容数据建模方式**：官网静态界面文案由 `portal-web` 静态词典承载（可选弱消费 `ext-i18n`），而业务内容实体（站点配置/区块/产品/案例/新闻/文档）的多语言存储拍板采用：
   - **主表 + 多语言翻译子表模式**（同一内容主 ID 关联多条 `(content_id, locale_code)` 翻译记录，切换语言天然保持同路由与关联关系）；还是
   - **同表 `locale_code` 独立记录模式**（不同语种站点可独立发布差异化文章与栏目结构，无强 1:1 对译约束）？
6. **匿名留资防刷强度与触达策略**：是否确认采用五层纵深防刷（网关独立写路由 `ipKeyResolver` 限流 + `@RateLimiters` IP/联系方式摘要多维限流 + 独立 `GET /portal/captcha` 消费底座 `CaptchaTemplate` `scene="pl_"+siteTenantId` 隔离验证码 + 蜜罐字段 + `@Idempotent` 防抖），并默认在留资入库 `afterCommit` 后弱联动 `NoticeSendService`（站内信/SSE）与按配置弱联动 `MessageSendService`（邮件/企微/钉钉/飞书告警）？
7. **纯匿名边界、站内搜索与定时发布口径确认**：
   - 首期是否坚持 `/portal/**` **100% 纯公开匿名访问**（永久不建 `satoken-portal`，首期也不引入 `ext-member` 登录耦合，把会员登录后下载白皮书/查线索留待后续按需演进）？
   - 站内全文检索首期是否锁定**双库 ANSI `LIKE ESCAPE '!'` + 可选 `PortalSearchEngine` 扩展口**（零 ES 强依赖），定时发布锁定**扩展内轻量 `@Scheduled` + 分布式锁/CAS 扫表**（零强依赖 `ext-job-local`）？
