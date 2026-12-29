# Phase 5 · 跨平台桌面工作台后端核心、现有企业扩展接缝与底座门禁一手源码调研报告

- **调研基准日**：`2026-12-29`
- **对应议题**：`ateng-solid #394`（`wayfinder:research` · 第五阶段跨平台桌面工作台后端核心与现有企业扩展接缝及多模块增强空间实证调研，隶属路线图 `#392`）
- **核查仓库基线**：
  - `ateng-solid`：`dev` @ `a755528`
  - `ateng-solid-server`：`dev` @ `4a52c5d`（[`pom.xml#L71-L72`](../../../ateng-solid-server/pom.xml#L71-L72) 当前消费 `ateng-boot:1.2.3-SNAPSHOT`、`ateng-cloud:1.2.1-SNAPSHOT`）
  - `ateng-boot`：`dev` @ `b5e5224c`（同级只读上游底座源码核查）
  - `ateng-cloud`：`dev` @ `777084a`（同级只读上游底座源码核查）
- **号段与顺序接续实证基准**：
  - 现有官方可插拔扩展共 **20 项**（`file`、`notice`、`openapi`、`auth-otp`、`job-local`、`auth-social`、`auth-mfa`、`open-platform`、`screen`、`message`、`task-center`、`workflow`、`audit-diff`、`sso-server`、`ai`、`document`、`i18n`、`pay`、`member`、`mall`），已排除 `ext-ai`、`ext-member`、`ext-mall`；
  - `sys_menu` 官方扩展确定性种子号段（总池 `50000 ~ 89999`，步长 `1000`）：已分配 `51000 ~ 67999`（最新 `ext-member` `66000 ~ 66304`、`ext-mall` `67000 ~ 67504`），**剩余可用 `68000 ~ 89999`（22 个扩展席位）**；
  - 业务错误码官方扩展段（总池 `110000 ~ 199999`，步长 `1000`）：已分配 `110000 ~ 128999`（最新 `ext-member` `127001 ~ 127034`、`ext-mall` `128001 ~ 128034`），**剩余可用 `129000 ~ 199999`（71 个扩展席位）**；
  - Flyway 扩展迁移顺位（基数 `ExtensionFlywayConventions.DEFAULT_MODULE_ORDER = 100`，步长 `+10`）：已占用 `100`（`ext-file`）至 `270`（`ext-mall`）共 18 个有库扩展，**`280+` 充裕空闲**；
  - 上游底座增强台账（[`foundation-enhancements-checklist.md`](../foundation-enhancements-checklist.md)）当前已占用至 **`[B96]`**（`ateng-boot#1295`）与 **`[C26]`**（`ateng-cloud#227`），第五阶段新增底座增强从 **`[B97+]` / `[C27+]`** 接续。
- **调研边界**：聚焦内部员工（`sys_user`）桌面工作台复用 `/admin/**` + `satoken-admin` 体系、坚守 Cloud 精简三壳（`gateway`/`auth`/`system`）与 `ADR-0004` 底座零补丁红线；全部结论均溯源至一手 Java / SQL / YAML 源码与 JVM 字节码核验，未改动任何业务或底座代码。

---

## 核心实证结论摘要

1. **多设备隔离底盘已就绪，但 `ateng-solid-auth` 尚未接线 `deviceType` / 长会话与个人设备自管**：全四壳已全局启用 `sa-token.dynamic-active-timeout: true`、`is-concurrent: true`、`is-share: false`，`OnlineSessionVO` 已返回 `loginDevice` 且按单 Token 精准强退；但 `AuthService#issueAdminSession` 未传入 `deviceType`/`deviceId`/`timeout`/`activeTimeout`（全员落入默认 `"DEF"` + `24h` / `30m`），`OnlineSessionQuery` 未透传底座已有的 `OnlineUserQuery.loginDevice`，且缺失普通员工自助查看/下线本人其他设备接口；另需警惕 `AuthService#logout` 无条件触发 `SsoAuthPostLogoutHook` 导致单端登出误吊销用户全量 OAuth2 令牌家族。
2. **Tauri 原生 Origin（`tauri://localhost`）在单体与 Cloud 动态 CORS 层均被底座硬编码 403 阻断**：`ateng-boot-web` `DefaultCorsOriginProvider#parseStrictOrigin`（`#L93-L96`）与 `DynamicCorsConfigurationSource#L53` 以及 `ateng-cloud-gateway` `GatewayCorsPolicy#normalizeOrigin`（`#L176-L179`）均硬编码仅放行 `http`/`https` 协议，即便配置白名单或自定义 `CorsOriginProvider` Bean 仍被拦截；Windows 下的 `http://tauri.localhost` 亦不命中 `allow-localhost` 精确回环判定。建议采用 **“Rust 原生 HTTP/SSE 通道规避 WebView CORS + 底座 Opt-in 放行自定义安全 Origin Scheme（`[B97]`/`[C27]`）”** 双保险；自定义请求头 `X-Client-Device` / `X-Device-Id` / `X-App-Platform` / `X-App-Version` 均不会被网关清洗，但严禁复用开放平台占用的 `X-App-Id` / `X-App-Key`。
3. **SSO 与第三方登录深链：底座 `oauth2-server` 已支持 PKCE `S256` 与自定义 Scheme，但上层 `ext-sso-server` 与 `ext-auth-social` 硬阻断非 `http(s)`**：`ateng-boot-oauth2-server` 的 `OAuth2PkceVerifier` 已强制公开客户端使用 `S256`，`OAuth2RedirectUriValidator#L119` 已原生具备 `allowCustomSchemeRedirect` 开关（但尚不支持 RFC 8252 §7.3 回环动态端口）；而上层 `ext-sso-server` 未透传该开关且 `SsoClientValidationSupport#L235-L242` 硬拒绝自定义 Scheme。桌面端主认证优先直走 `/admin/auth/login`（原生支持密码/`ext-auth-otp`/`ext-auth-mfa`），SSO 与社交扫码登录经少量上层接缝打通即可支持 `solid-desktop://` 深链回流。
4. **5 大现有企业扩展复用度极高，核心短板集中在“增量同步/实时桥接/秒传续传与外链/打印回执”**：
   - `ext-notice` 实为 **SSE** 实时通道（`/admin/ext/notice/stream`，非 `rtkt_` WS），7 项个人收件箱接口可直接零改复用，缺 `RealtimeOfflineMessageProvider` 断线重放、`sinceTime` 增量游标与免打扰偏好；
   - `ext-workflow` 22 项工作台/发起/附件接口几乎可 1:1 零改复用，且已通过 `WorkflowNotificationListener` 经 `ext-notice` SSE 推送含结构化 `bizUrl` 的实时审批通知；
   - `ext-file` **已内置三模 500MB 分片上传与 4 步安全闸**且 `ateng-boot-storage` 已完备支持 `listUploadedChunks`/`copy`/`calculateHash(SHA256)`（底座零缺口），缺断点续传会话查询、SHA-256 秒传去重、受控外链分享（`ext_file_share`）与个人截屏快传视图；
   - `ext-document` 29 项接口已覆盖套打、PDF 六步治理与零凭据预览流（适配原生打印），仅缺打印纸张/边距预设与打印次数回执审计；
   - `ext-task-center` 11 项个人侧任务/上传接口零管理权限门槛可直接复用，仅缺 `AsyncTaskFinishedEvent -> NoticeSendService` 完成通知桥接。
5. **后端多模块扩展空间充裕，建议收敛为“2 个独立新扩展 + 2 个既有扩展增强 + 内核最小接缝”，避免过度碎片化**：菜单/错误码/Flyway 剩余配额均远超需求；综合双轨管理端同步治理成本与 Cloud 三壳隔离红线，建议：**① 新建 `ateng-solid-ext-desktop`**（桌面端 Tauri 签名版本发布/灰度更新清单 + 终端设备信任登记与远程安全擦除/踢出）；**② 新建 `ateng-solid-ext-workspace`**（Local-First 个人便签/待办/工作空间收藏增量同步 + 员工通讯录轻量只读查询与基于 `SolidGlobalSearchProvider` SPI 的企业全局聚合检索，无重管理台 CRUD 成本）；**③ 增强 `ext-file`**（补断点续传、SHA-256 秒传、受控外链分享与个人快传视图）；**④ 增强 `ext-document`**（补打印参数预设与打印审计）；**⑤ 内核最小接缝**（`auth` 多设备会话与个人设备自管、`ext-notice` 增量同步、`ext-task-center` 终态通知桥）。
6. **上游底座缺口收敛且清晰（`[B97]`~`[B99]`、`[C27]`），存储/实时/文档/分片均零底座阻塞**：仅跨源 Scheme 放行（`[B97]` `ateng-boot-web`、`[C27]` `ateng-cloud-gateway`）属于 WebView 直连形态下的硬缺口；OIDC 回环动态端口（`[B98]`）与 `OnlineUser.deviceId`（`[B99]`）为按需增强项；`ateng-boot-storage`、`ateng-boot-realtime`、`ateng-boot-document` 与 `ateng-boot-satoken` 核心多设备/动态超时机制均零缺口。

---

## 一、认证、多设备会话、CORS 与 SSO 深链接缝实证审计

### 1.1 Sa-Token 多设备会话、长会话超时与在线治理现状

核查 `ateng-solid-auth`、全四壳 `application*.yml` 与上游 `ateng-boot-satoken` 源码，逐项对照如下：

| 审计维度 | 实证现状与源码锚点 | 桌面端承载判定与缺口 |
| :--- | :--- | :--- |
| **多设备并发与独立 Token** | 全四壳均已配置 `is-concurrent: true`、`is-share: false`（[`bootstrap/application.yml#L284-L285`](../../../ateng-solid-server/ateng-solid-bootstrap/src/main/resources/application.yml#L284-L285)、[`cloud-gateway/application.yml#L319-L320`](../../../ateng-solid-server/ateng-solid-cloud/ateng-solid-cloud-gateway/src/main/resources/application.yml#L319-L320)、[`cloud-auth/application.yml#L275-L276`](../../../ateng-solid-server/ateng-solid-cloud/ateng-solid-cloud-auth/src/main/resources/application.yml#L275-L276)、[`cloud-system/application.yml#L343-L344`](../../../ateng-solid-server/ateng-solid-cloud/ateng-solid-cloud-system/src/main/resources/application.yml#L343-L344)）；底座默认单账号最大并发 `max-login-count = 12`（`ateng-boot/ateng-boot-satoken/.../SaTokenProperties.java#L745`）。 | **底座与配置已就绪**：Web 与 Desktop 登录各自签发独立 `satoken-admin` Token，互不顶号。 |
| **动态长会话超时（`dynamic-active-timeout`）** | 全四壳均已显式开启 `sa-token.dynamic-active-timeout: true`（[`bootstrap/application.yml#L784-L785`](../../../ateng-solid-server/ateng-solid-bootstrap/src/main/resources/application.yml#L784-L785)、[`cloud-gateway/application.yml#L318`](../../../ateng-solid-server/ateng-solid-cloud/ateng-solid-cloud-gateway/src/main/resources/application.yml#L318)、[`cloud-auth/application.yml#L434-L435`](../../../ateng-solid-server/ateng-solid-cloud/ateng-solid-cloud-auth/src/main/resources/application.yml#L434-L435)、[`cloud-system/application.yml#L800-L801`](../../../ateng-solid-server/ateng-solid-cloud/ateng-solid-cloud-system/src/main/resources/application.yml#L800-L801)），底座 `AtengSaTokenAutoConfiguration.java#L640-L646` 已双向桥接；C 端 [`MemberSessionService.java#L51-L53`](../../../ateng-solid-server/ateng-solid-ext-member-auth/src/main/java/io/github/atengk/solid/ext/member/auth/service/MemberSessionService.java#L51-L53) 已验证 `SaLoginParameter#setTimeout`/`setActiveTimeout` 跨网关生效。全局管理端默认 `timeout: 24h`、`active-timeout: 30m`（`dev: 2h`）。 | **底座已就绪，上层未接线**：桌面端长会话（如 `timeout: 7d`、`active-timeout: -1s` 或 `24h`）零改网关配置即可通过 `SaLoginParameter` 覆写，但 `AuthService` 尚未按设备类型差异化设置。 |
| **登录 `deviceType` / `deviceId` 透传** | [`AuthService.java#L654-L658`](../../../ateng-solid-server/ateng-solid-auth/src/main/java/io/github/atengk/solid/auth/service/AuthService.java#L654-L658) `issueAdminSession` 仅执行 `new SaLoginParameter()` + `setTerminalExtra("loginIp", clientIp)`，**完全未设置 `deviceType`（落入 Sa-Token 默认 `"DEF"`）与 `deviceId`**；[`AdminLoginRequest.java#L20-L69`](../../../ateng-solid-server/ateng-solid-auth/src/main/java/io/github/atengk/solid/auth/request/AdminLoginRequest.java#L20-L69)、[`AuthGrantCommand.java#L25-L85`](../../../ateng-solid-server/ateng-solid-common/src/main/java/io/github/atengk/solid/common/spi/auth/AuthGrantCommand.java#L25-L85) 与 [`SolidAuthProperties.java#L16-L27`](../../../ateng-solid-server/ateng-solid-auth/src/main/java/io/github/atengk/solid/auth/properties/SolidAuthProperties.java#L16-L27) 均无设备类型/指纹与桌面会话超时配置字段。 | **缺口（内核最小接缝）**：需由 `AuthController#login` 读取可信白名单设备头（`X-Client-Device` 归一化为 `WEB`/`DESKTOP`，缺省回退 `WEB` 或保留兼容）与可选 `X-Device-Id`，在 `issueAdminSession` 中设置 `deviceType`/`deviceId` 及桌面独立 `timeout`/`activeTimeout`；同步检查 MFA 二阶段透传。 |
| **在线会话展示与精准强退** | [`OnlineSessionVO.java#L66`](../../../ateng-solid-server/ateng-solid-auth/src/main/java/io/github/atengk/solid/auth/vo/OnlineSessionVO.java#L66) **已返回 `loginDevice`**，[`OnlineSessionService.java#L229`](../../../ateng-solid-server/ateng-solid-auth/src/main/java/io/github/atengk/solid/auth/service/OnlineSessionService.java#L229) 已映射 `onlineUser.getLoginDevice()`；强退 `DELETE /admin/auth/online/{sessionId}` 调用 `LoginHelper.kickoutByTokenForTenant`（`#L168-L169`），按单 Token 精准踢出且不误伤同账号其他设备。底座 `LoginHelper` 已提供 `OnlineUserQuery.loginDevice`（`OnlineUserQuery.java#L65`）、`kickoutByDevice`（`#L976`）与 `kickoutByDeviceIdByLoginType`（`#L3176`）。 | **2 项应用缺口 + 1 项可选底座缺口**：① [`OnlineSessionQuery.java#L18-L34`](../../../ateng-solid-server/ateng-solid-auth/src/main/java/io/github/atengk/solid/auth/request/OnlineSessionQuery.java#L18-L34) 未接收/透传 `loginDevice` 筛选条件；② [`OnlineSessionController.java#L39,L51`](../../../ateng-solid-server/ateng-solid-auth/src/main/java/io/github/atengk/solid/auth/controller/OnlineSessionController.java#L39) 强制校验管理权 `auth:online:{list,kickout}`，普通员工无法在桌面端查看/强退自己名下其他在线终端；③ 底座 `OnlineUser.java` 未携带 `deviceId` 字段（对应可选底座增强 `[B99]`）。 |
| **单端注销 vs 全端强退与 SSO 联动副作用** | ① 改密 [`ProfileService.java#L161`](../../../ateng-solid-server/ateng-solid-auth/src/main/java/io/github/atengk/solid/auth/service/ProfileService.java#L161) 调用 `LoginHelper.logoutByLoginType("admin", compositeLoginId)`，可一次性注销 Web + Desktop 全部端（安全合规）；<br>② 主动登出 [`AuthService.java#L409`](../../../ateng-solid-server/ateng-solid-auth/src/main/java/io/github/atengk/solid/auth/service/AuthService.java#L409) 调用 `LoginHelper.logout("admin")`，Sa-Token 默认 `logoutRange=TOKEN` 仅注销当前设备令牌；**但 `#L414-L416` 无条件触发 `AuthPostLogoutHook`**，导致 [`SsoAuthPostLogoutHook.java#L39-L44`](../../../ateng-solid-server/ateng-solid-ext-sso-server-auth/src/main/java/io/github/atengk/solid/ext/sso/server/auth/listener/SsoAuthPostLogoutHook.java#L39-L44) 在用户仅退出桌面端（或仅退出 Web 端）时，直接按 `(userId, ownerTenantId)` 吊销该用户全部 OAuth2/OIDC 令牌家族！ | **隐蔽多端联动风险**：建议在 `AuthService#logout` 触发 `USER_LOGOUT` 后置钩子前核查 `StpLogic#getTokenValueListByLoginId` 是否已无剩余活跃会话（或在 `AuthLogoutReasons` 区分单端退出与账号全退），避免桌面端退出意外踢掉浏览器正在使用的第三方 SSO 子系统。 |

### 1.2 单体与 Cloud 网关 CORS 边界、Tauri 原生 Origin 与自定义请求头实证

Tauri v2 桌面端在开发态与生产打包态的 WebView 默认 `Origin` 分别为：
- **开发态**：`http://localhost:<devPort>` / `http://127.0.0.1:<devPort>`；
- **生产打包态（macOS / Linux）**：**`tauri://localhost`**；
- **生产打包态（Windows WebView2）**：默认 **`http://tauri.localhost`**（配置 `useHttpsScheme: true` 时为 **`https://tauri.localhost`**）。

逐层核查后端 4 处 CORS 与 Origin 守卫实现，结果如下：

| 拦截层 | 一手源码锚点 | `tauri://localhost` | `http(s)://tauri.localhost` | 核心机理与结论 |
| :--- | :--- | :---: | :---: | :--- |
| **单体全局 CORS（`ateng-boot-web`）** | `ateng-boot/ateng-boot-web/.../DefaultCorsOriginProvider.java#L93-L96, L114-L118`<br>`DynamicCorsConfigurationSource.java#L53-L55` | ❌ **硬编码 403 阻断** | ⚠️ **配置白名单可通，`allow-localhost` 不匹配** | `parseStrictOrigin` 硬写 `if (!"http".equals(lowerScheme) && !"https".equals(lowerScheme)) return null;`，且 `DynamicCorsConfigurationSource#L53` 在调用自定义 `CorsOriginProvider` SPI **之前**就执行该校验并直接返回 `DENY_CORS_CONFIGURATION`！即使配置 `allowed-origins` 或自定义 Bean 亦完全无法放行 `tauri://localhost`。同时 `isExactLocalhost` 仅认 `localhost`/`127.0.0.1`/`::1`，不认 `tauri.localhost`。 |
| **Cloud 网关静态 `globalcors`（Spring Cloud Gateway）** | [`cloud-gateway/application-dev.yml#L20-L41`](../../../ateng-solid-server/ateng-solid-cloud/ateng-solid-cloud-gateway/src/main/resources/application-dev.yml#L20-L41)<br>[`cloud-gateway/application-prod.yml#L14-L33`](../../../ateng-solid-server/ateng-solid-cloud/ateng-solid-cloud-gateway/src/main/resources/application-prod.yml#L14-L33)<br>`spring-web` `CorsConfiguration` 字节码核验 | ✅ **显式列入 `allowed-origins` 可通** | ✅ **显式列入 `allowed-origins` 可通** | Spring 6 `CorsConfiguration.checkOrigin` 按字符串精确比对，不限制 scheme；但当前 `dev` 仅放行 `localhost:${SOLID_DEV_WEB_PORT:28000}`，`prod` 默认 `SOLID_CORS_ENABLED=false` 且白名单留空。 |
| **Cloud 网关动态路径 CORS（`ateng-cloud-gateway`）** | `ateng-cloud/ateng-cloud-gateway/.../GatewayCorsPolicy.java#L176-L179`<br>`GatewayDynamicCorsWebFilter.java#L186`<br>[`SsoServerGatewayCorsOriginProvider.java#L44-L48`](../../../ateng-solid-server/ateng-solid-cloud/ateng-solid-cloud-gateway/src/main/java/io/github/atengk/solid/cloud/gateway/config/SsoServerGatewayCorsOriginProvider.java#L44-L48) | ❌ **硬编码 403 阻断** | ⚠️ **白名单可通** | `GatewayCorsPolicy.normalizeOrigin` 同样硬写仅允许 `http`/`https`，任何命动态 CORS 策略的路径（含 `/oauth2/{token,userinfo,revoke}` 与 YAML `cors.rules`）都会在 `tauri://localhost` 上直接 403；若请求不携带 `Origin`（如 Rust `reqwest` 客户端）则于 `GatewayDynamicCorsWebFilter#L151-L165` 直接放行。 |
| **实时通道 CORS（`ateng-boot-realtime`）** | `ateng-boot/ateng-boot-realtime/.../RealtimeCorsSupport.java#L62-L109`<br>`AtengWebSocketConfigurer.java#L93-L105`<br>[`bootstrap/application.yml#L368-L370`](../../../ateng-solid-server/ateng-solid-bootstrap/src/main/resources/application.yml#L368-L370) | ✅ **配置可通**（当前配置为空 `[]`） | ✅ **配置可通**（当前配置为空 `[]`） | 经 `javap` 验证 Spring 6 `CorsConfiguration$OriginPattern` 与 `RealtimeCorsSupport` 均不限定 `http`/`https`；但当前 `ateng.boot.realtime.cors.allowed-origins: []` 为空，且 `AtengSseController` 在 WebView 原生 `EventSource` 下无法传自定义 `satoken-admin` Header。 |

**网络通道与自定义请求头实证结论**：
1. **推荐网络形态（双保险）**：桌面端核心 REST / SSE / 大文件传输优先走 **Tauri Rust 侧原生 HTTP 客户端（`@tauri-apps/plugin-http` / `reqwest`）**——天然免受浏览器 WebView CORS 限制、无 `Origin` 头干扰、支持自由携带 `satoken-admin` Header 建立 SSE 长连接且支持系统代理与私有证书信任；同时向底座申报 Opt-in `allowed-custom-schemes` 增强（`[B97]` / `[C27]`），使开发期或 WebView 直连预览/OAuth 场景在单体与 Cloud 网关保持 100% 行为一致。
2. **自定义请求头放行边界**：核查 `ateng-cloud/ateng-cloud-gateway/.../AtengGatewaySecurityProperties.java#L27-L44`（`CORE_SANITIZE_HEADERS`）与 `GatewayHeaderSanitizeFilter.java#L198-L250`，网关必洗头仅含内部信任头（`X-User-Id`/`X-Tenant-Id`/`Same-Token`/`X-Sign-App-Id`/`X-Gateway-Caller` 等）；**严禁复用已被开放平台/网关签名限流占用的 `X-App-Id` 与 `X-App-Key`**（`GatewayConstants.java#L155,L160`）。
3. **推荐桌面端标准请求头契约**（对齐 [`SolidConstants.java#L90-L107`](../../../ateng-solid-server/ateng-solid-common/src/main/java/io/github/atengk/solid/common/constant/SolidConstants.java#L90-L107)）：
   - `satoken-admin`：复用管理端鉴权头；
   - `X-Tenant-Id`：多租户工作租户头（遵循现有登录态锁定与平台超管受控切换规则）；
   - `X-Client-Device`（新增，如 `DESKTOP`）：用于登录识别 Sa-Token `deviceType` 与长会话策略；
   - `X-Device-Id`（新增，如本地持久 UUIDv4 或硬件派生哈希）：用于绑定 Sa-Token `deviceId` 与桌面终端设备台账；
   - `X-App-Platform` / `X-App-Version`（复用 `SolidConstants` 已有常量名，平台值按需扩展 `WINDOWS` / `MACOS` / `LINUX`）。
   上述头在单体与网关 `allowed-headers: ["*"]` 下均天然放行，且不会被 `GatewayHeaderSanitizeFilter` 剥离。

### 1.3 `ext-auth-otp` / `ext-auth-social` / `ext-auth-mfa` / `ext-sso-server` 认证与深链接缝

| 扩展模块 | 真实端点与校验源码锚点 | 桌面端可用性与实证缺口 |
| :--- | :--- | :--- |
| **`ext-auth-otp`** | [`ExtAuthOtpController.java#L48-L55`](../../../ateng-solid-server/ateng-solid-ext-auth-otp/src/main/java/io/github/atengk/solid/ext/auth/otp/controller/ExtAuthOtpController.java#L48-L55)（`POST /admin/ext/auth-otp/send`）+ `POST /admin/auth/login` (`grantType=sms\|email`) | **直接零改复用**（短信/邮箱验证码登录，随内核登录接口补齐 `deviceType` 即可）。 |
| **`ext-auth-mfa`** | [`MfaAuthChallengeEvaluator.java#L83-L190`](../../../ateng-solid-server/ateng-solid-ext-auth-mfa-auth/src/main/java/io/github/atengk/solid/ext/auth/mfa/auth/evaluator/MfaAuthChallengeEvaluator.java#L83-L190)、[`MfaAuthGrantHandler.java#L95-L220`](../../../ateng-solid-server/ateng-solid-ext-auth-mfa-auth/src/main/java/io/github/atengk/solid/ext/auth/mfa/auth/grant/MfaAuthGrantHandler.java#L95-L220)、`POST /admin/ext/auth-mfa/setup/init` | **主干直接复用，1 处最小接缝**：桌面端可原生渲染 6 位 TOTP 与恢复码输入，并基于 `otpauth://` 本地渲染首绑二维码；**注意缺口**：[`AuthService.java#L64`](../../../ateng-solid-server/ateng-solid-auth/src/main/java/io/github/atengk/solid/auth/service/AuthService.java#L64) `PRESERVED_EXTRA_KEYS` 仅封存 `socialBindTicket`，二阶段 `grantType=mfa` 提交时必须继续携带 `X-Client-Device`/`X-Device-Id` 头（或一并封存至 `MfaChallengePayload`）以防退化为 `"DEF"` 会话。 |
| **`ext-auth-social`** | [`ExtAuthSocialController.java#L44-L65`](../../../ateng-solid-server/ateng-solid-ext-auth-social-auth/src/main/java/io/github/atengk/solid/ext/auth/social/auth/controller/ExtAuthSocialController.java#L44-L65)、[`SocialRedirectOriginValidator.java#L26,L38-L65,L143-L161`](../../../ateng-solid-server/ateng-solid-ext-auth-social-auth/src/main/java/io/github/atengk/solid/ext/auth/social/auth/support/SocialRedirectOriginValidator.java#L26)、[`SocialAuthGrantHandler.java#L83-L162`](../../../ateng-solid-server/ateng-solid-ext-auth-social-auth/src/main/java/io/github/atengk/solid/ext/auth/social/auth/grant/SocialAuthGrantHandler.java#L83-L162) | **存在回调约束，可经安全中继或增补校验打通**：`SocialRedirectOriginValidator` 硬锁 `http(s)` + 固定路径 `/auth/social/callback` + 白名单 Origin（拒 `tauri://` 与 `solid-desktop://`）。实务上桌面端调用企微/钉钉/飞书/OIDC 扫码登录，最安全路径是拉起系统浏览器复用既有 HTTPS `admin-web/auth/social/callback` 完成换票取得 60s 一次性 `socialLoginTicket`，再经 `solid-desktop://auth/social?ticket=...` 唤起桌面端调 `POST /admin/auth/login`（`grantType=social`），无需在第三方平台重复配置非 HTTPS 回调地址。 |
| **`ext-sso-server`** | 底座：`ateng-boot/ateng-boot-oauth2-server/.../OAuth2PkceVerifier.java#L44-L45`、`OAuth2RedirectUriValidator.java#L52-L58,L107-L123`、`OAuth2ServerProperties.java#L45-L50`<br>上层：[`SolidExtSsoServerProperties.java#L57`](../../../ateng-solid-server/ateng-solid-ext-sso-server-api/src/main/java/io/github/atengk/solid/ext/sso/server/api/properties/SolidExtSsoServerProperties.java#L57)、[`ExtSsoServerEnvironmentPostProcessor.java#L44-L103`](../../../ateng-solid-server/ateng-solid-ext-sso-server-api/src/main/java/io/github/atengk/solid/ext/sso/server/api/env/ExtSsoServerEnvironmentPostProcessor.java#L44-L103)、[`SsoClientValidationSupport.java#L232-L242,L285-L290`](../../../ateng-solid-server/ateng-solid-ext-sso-server-storage/src/main/java/io/github/atengk/solid/ext/sso/server/storage/support/SsoClientValidationSupport.java#L232-L242)、[`ExtSsoAuthProdFailFastGuard.java#L70`](../../../ateng-solid-server/ateng-solid-ext-sso-server-auth/src/main/java/io/github/atengk/solid/ext/sso/server/auth/guard/ExtSsoAuthProdFailFastGuard.java#L70) | **底座已具核心能力，上层存在 2 处精确阻断与 1 处 RFC 8252 边界**：<br>1. **PKCE `S256` 已完备**：底座对 `PUBLIC` 客户端无条件强制 `S256`、禁 `plain`；<br>2. **自定义 Scheme（如 `solid-desktop://auth/callback`）**：底座 `OAuth2RedirectUriValidator#L119` **已原生支持 `allowCustomSchemeRedirect`** 并内置危险协议黑名单（`javascript`/`data`/`vbscript`/`file`/`about`/`blob`），但上层 `ext-sso-server` 未暴露/桥接该属性，且 `SsoClientValidationSupport#L235-L242` 硬拒绝一切非 `https://`（及开发期回环 `http://`）的回调 URI；<br>3. **回环回调（`http://127.0.0.1:<port>/callback`）**：① 底座 `OAuth2RedirectUriValidator#L53` 采用字节级精确比对，**不支持 RFC 8252 §7.3 回环任意临时端口**（固定端口易在员工本机冲突）；② `ExtSsoAuthProdFailFastGuard#L70` 在 `prod` 启动期禁止开启 `allow-insecure-http-redirect=true`。<br>**架构建议**：桌面端直连业务 `/admin/**` 仍优先采用 `POST /admin/auth/login` 签发 `satoken-admin`（零二次换票开销）；若需支持“通过系统浏览器免密登录桌面端”或对外展示标准 OIDC 原生客户端接入，则在 `ext-sso-server` 增量桥接 `allow-custom-scheme-redirect`（限定 `PUBLIC` + PKCE `S256` + 非危险 Scheme）并由桌面 Rust 侧无 `Origin` 直调 `/oauth2/token` 换票即可闭环。 |

---

## 二、现有可复用企业扩展接口与增强缺口审计

> 已按路线图既定基线排除 `ext-ai`、`ext-member`、`ext-mall`。下表基于全部 5 项扩展的真实 Controller / Service / DDL 一手源码逐端点盘点。

### 2.1 总览矩阵：直接零改复用 vs 存在缺口需增强

| 扩展模块 | 员工侧 / 桌面高频可用端点数 | 直接零改复用能力 | 存在缺口（需后端增强） | 是否触发底座改造 |
| :--- | :---: | :--- | :--- | :---: |
| **`ext-notice`** | 7 个人收件箱 + 1 SSE 流 | 收件箱分页/最近/详情/未读数/已读/全读/隐藏 + **SSE 实时推送**（`event=notice`，25s 心跳） | ① 缺 `RealtimeOfflineMessageProvider` 断线补偿与 `sincePublishTime` 增量游标；② 缺跨端同步的免打扰/静音偏好接口；③ 若 WebView 直连 SSE 需放开 `realtime.cors` | **否**（底座 `ateng-boot-realtime` 已具 `Last-Event-ID` 与多设备 `SessionKey`） |
| **`ext-workflow`** | 22（工作台 12 + 发起/实例 6 + 附件 4） | 待办/已办/三徽标计数/详情/同意/驳回/退回/转办/抄送/发起/重提/撤回/附件三模上传下载 + **审批事件已自动推 `ext-notice` SSE** | ① 缺快捷批量同意接口（仅限无必填表单节点）与个人常用审批语；② 需确保普通员工默认角色分配 `ext:workflow:{start,approve}` | **否** |
| **`ext-file`** | 9（台账 5 + 三模上传 4） | **已内置三模 500MB 分片上传**（单直传/分片直传/流式代理）+ 4 步安全闸 + 15m 预签名访问/下载 + 纯文本预览 | ① 缺断点续传会话查询与分片预签名续签端点；② 缺 SHA-256 秒传去重；③ 缺可控外链分享（短码/提取码/有效期/次数/公开页）；④ 缺“我的文件/截屏快传”个人自服务视角（当前强绑租户全量管理权） | **否**（底座 `ateng-boot-storage` 已全量具备 `listUploadedChunks`/`copy`/`calculateHash`） |
| **`ext-document`** | 29（其中个人高频 14） | 能力探测、模板套打（单份/批量）、PDF 6 步安全治理（合并/拆分/水印/盖章/加密/去密）、个人印章、**零凭据同源预览流与页面 PNG 底图** | ① 缺模板打印布局元数据（纸张/方向/边距/默认份数）；② 缺本机打印完成回执与次数防重审计接口 | **否** |
| **`ext-task-center`** | 11 个人侧（+ 3 管理侧） | 仅需 `@SaCheckLogin`：近期任务概览、个人任务分页/详情/提交/取消/重跑、5 分钟短链产物下载、三模导入上传 | ① `AsyncTaskFinishedEvent` 已发布但**零监听器桥接至 `NoticeSendService` / SSE**，导出/批量任务完成无法触发桌面实时完成通知 | **否** |

### 2.2 逐扩展一手契约明细与实证要点

#### 1. `ext-notice`（实证纠偏：SSE 通道而非 WS `rtkt_`）
- **源码锚点**：[`ExtNoticeInboxController.java#L28-L116`](../../../ateng-solid-server/ateng-solid-ext-notice/src/main/java/io/github/atengk/solid/ext/notice/controller/ExtNoticeInboxController.java#L28-L116)、[`ExtNoticeSseGuardInterceptor.java#L24-L81`](../../../ateng-solid-server/ateng-solid-ext-notice/src/main/java/io/github/atengk/solid/ext/notice/interceptor/ExtNoticeSseGuardInterceptor.java#L24-L81)、[`SseNoticeChannelSender.java#L33-L67`](../../../ateng-solid-server/ateng-solid-ext-notice/src/main/java/io/github/atengk/solid/ext/notice/spi/SseNoticeChannelSender.java#L33-L67)、[`ExtNoticeInboxService.java#L55-L215`](../../../ateng-solid-server/ateng-solid-ext-notice/src/main/java/io/github/atengk/solid/ext/notice/service/ExtNoticeInboxService.java#L55-L215)。
- **实时通道真实机制**：`ext-notice` 挂载 `ateng-boot-realtime` 的 **SSE** 控制器 `GET /admin/ext/notice/stream`（`default-timeout: 30m`、`heartbeat: 25s`；Cloud 网关 [`cloud-gateway/application.yml#L59-L65`](../../../ateng-solid-server/ateng-solid-cloud/ateng-solid-cloud-gateway/src/main/resources/application.yml#L59-L65) 已配独立路由 `solid-ext-notice-stream` 与 `response-timeout: 1800000`）。`rtkt_` 一次性票据握手属于 `ext-screen` 的 WebSocket 端点（`/admin/ext/screen/ws`），并非 `ext-notice`。
- **桌面端接入优势**：`AtengSseController#connect`（`ateng-boot/ateng-boot-realtime/.../AtengSseController.java#L129-L235`）原生支持从 HTTP Header 提取 `satoken-admin` 并以 `SessionKey.of(userId, deviceType, clientId)` 隔离会话。Tauri 桌面端由 Rust 客户端直接携带 `satoken-admin` Header + `?deviceType=DESKTOP&clientId=<uuid>` 建连，即可与 Web 端并行接收 `event = "notice"` 信封（含 `noticeId`/`title`/`noticeType`/`level`/`publishTime`/`bizUrl`），无 URL Query 泄漏 Token 风险。
- **精确缺口**：
  1. **断线补偿缺口**：虽然底座 `AtengSseController#L210,L386-L411` 已实现 W3C `Last-Event-ID` 断点只读重放钩子，但全仓无任何 `RealtimeOfflineMessageProvider` 实现；且 [`NoticeInboxQueryRequest.java#L16-L40`](../../../ateng-solid-server/ateng-solid-ext-notice/src/main/java/io/github/atengk/solid/ext/notice/request/NoticeInboxQueryRequest.java#L16-L40) 仅支持 `title`/`noticeType`/`level`/`isRead`，**无 `sincePublishTime` / `afterNoticeId` 增量游标**；[`ExtNoticeInboxService#L101`](../../../ateng-solid-server/ateng-solid-ext-notice/src/main/java/io/github/atengk/solid/ext/notice/service/ExtNoticeInboxService.java#L101) `/inbox/recent` 上限锁定为 `inboxRecentLimit = 8`。休眠唤醒重连后，增量同步必须补齐 `sincePublishTime` 游标（或实现 `RealtimeOfflineMessageProvider`）。
  2. **免打扰偏好缺口**：无个人免打扰时段/分类静音配置表及接口（若仅单机静音可存桌面端本地 SQLite，若需多设备同步免打扰则需在 `ext-notice` 补轻量用户偏好接口）。

#### 2. `ext-workflow`（全流程员工审批工作台 + 实时事件已贯通）
- **源码锚点**：[`WorkflowWorkbenchController.java#L52-L251`](../../../ateng-solid-server/ateng-solid-ext-workflow/src/main/java/io/github/atengk/solid/ext/workflow/controller/WorkflowWorkbenchController.java#L52-L251)、[`WorkflowInstanceController.java#L44-L136`](../../../ateng-solid-server/ateng-solid-ext-workflow/src/main/java/io/github/atengk/solid/ext/workflow/controller/WorkflowInstanceController.java#L44-L136)、[`WorkflowAttachmentController.java#L49-L173`](../../../ateng-solid-server/ateng-solid-ext-workflow/src/main/java/io/github/atengk/solid/ext/workflow/controller/WorkflowAttachmentController.java#L49-L173)、[`WorkflowNotificationListener.java#L61-L243`](../../../ateng-solid-server/ateng-solid-ext-workflow/src/main/java/io/github/atengk/solid/ext/workflow/listener/WorkflowNotificationListener.java#L61-L243)。
- **直接复用度**：22 项接口全部使用标准 JSON REST + `@SaCheckLogin` + `@SaCheckPermission("ext:workflow:{start,approve}")`，完整覆盖：
  - 桌面托盘徽标聚合：`GET /admin/ext/workflow/tasks/workbench-counts` 直接返回 `todoCount` / `unreadCcCount` / `returnedCount`；
  - 审批办理：`GET /tasks/todo/page`、`GET /tasks/done/page`、`GET /tasks/{taskId}`、`POST /tasks/{taskId}/{approve,reject,return,transfer}`、`GET /tasks/{taskId}/returnable-nodes`、`POST /instances/{id}/cc`、`GET /cc/page`、`PUT /cc/{ccId}/read`、`PUT /cc/read-batch`；
  - 发起与跟踪：`GET /definitions/available`、`POST /instances/start`、`POST /instances/{id}/{resubmit,withdraw}`、`GET /instances/my-started/page`、`GET /instances/{id}`；
  - 附件流转：与 `ext-file` 物理零耦合，自带三模上传与 5 分钟短链下载（`/attachments/{upload-init,upload-parts,upload-complete,{fileId}/download-url}`）。
- **实时推送信道已闭环**：`WorkflowNotificationListener` 已监听 `TaskCreatedEvent`、`CcCreatedEvent`、`TaskCompletedEvent(RETURN)`、`ProcessCompletedEvent`，经 `NoticeSendService` 派发带结构化 `bizUrl`（如 `/ext/workflow/workbench?tab=todo&instanceId=<id>&taskId=<taskId>`）的站内信并自动走 `ext-notice` SSE 触达桌面端，天然支持原生系统通知弹窗一键直达审批抽屉。
- **缺口**：仅缺“无必填表单节点快捷批量审批”与“个人常用审批语”两项可选效率增强（且默认权限配置需保证普通员工角色持有 `ext:workflow:{start,approve}`）。

#### 3. `ext-file`（大文件三模分片已落地，缺断点续传、秒传、外链分享与个人快传视角）
- **源码锚点**：[`ExtFileController.java#L34-L103`](../../../ateng-solid-server/ateng-solid-ext-file/src/main/java/io/github/atengk/solid/ext/file/controller/ExtFileController.java#L34-L103)、[`ExtFileUploadController.java#L42-L115`](../../../ateng-solid-server/ateng-solid-ext-file/src/main/java/io/github/atengk/solid/ext/file/controller/ExtFileUploadController.java#L42-L115)、[`ExtFileUploadService.java#L76-L350`](../../../ateng-solid-server/ateng-solid-ext-file/src/main/java/io/github/atengk/solid/ext/file/service/ExtFileUploadService.java#L76-L350)、[`ExtFileService.java#L62-L211`](../../../ateng-solid-server/ateng-solid-ext-file/src/main/java/io/github/atengk/solid/ext/file/service/ExtFileService.java#L62-L211)、[`SolidExtFileProperties.java#L63-L108`](../../../ateng-solid-server/ateng-solid-ext-file/src/main/java/io/github/atengk/solid/ext/file/properties/SolidExtFileProperties.java#L63-L108)、[`V1.0.0__ext_file_init.sql#L5-L33`](../../../ateng-solid-server/ateng-solid-ext-file/src/main/resources/db/migration/ext_file/mysql/V1.0.0__ext_file_init.sql#L5-L33)。
- **已具备能力（一手核实）**：
  - 已完整实现三模自适应分片上传：`PRESIGNED_SINGLE`（S3 `<= 20MB`）、`PRESIGNED_MULTIPART`（S3 `> 20MB`，分片 `5MB`，单文件上限 `500MB`）、`SERVER_PROXY`（原始 `application/octet-stream` 分片 `<= 8MB`，绕开全局 `5MB` Multipart 限制）；
  - 确认阶段执行四步 Fail-Closed 安全闸（原子抢占会话 -> 服务端主动列片合并 -> 核对真实字节大小 -> 前 8KB 魔数嗅探防脚本伪装）；
  - 底座 `ateng-boot-storage` `StorageOperations`（`StorageOperations.java#L277,L427,L696,L751-L892`）及 `S3Driver` / `LocalDriver` **已全量实现 `listUploadedChunks`、`getPresignedUploadPartUrl`、`copy`、`calculateHash(SHA256)` 与字节区间下载**，无底座缺口。
- **实证 4 项关键缺口（适合在 `ext-file` 内部增量演进）**：
  1. **断点续传会话查询与续签缺口**：`FileUploadSession` 虽持久化已传分片号（TTL 2h，预签名 URL TTL 1h），但无 `GET /admin/ext/file/upload/session/{uploadToken}` 查询已传分片与重新签发过期分片预签名 URL 的接口，笔记本休眠/断网后大文件续传受阻；
  2. **SHA-256 秒传去重缺口**：`ext_file` 表仅有对象存储 `etag`（S3 多分片上传的 `etag` 并非文件内容哈希），无 `content_sha256` 列与秒传校验流程；且 [`ExtFileService.java#L202-L210`](../../../ateng-solid-server/ateng-solid-ext-file/src/main/java/io/github/atengk/solid/ext/file/service/ExtFileService.java#L202-L210) 删除记录后直接调用 `storage.deleteBatchAfterCommit(objectKeys)` 物理删对象，故秒传实现应基于 `storage.copy(srcKey, newKey)` 生成独立对象键（或引入引用计数）避免误删他人文件；
  3. **可控外链分享缺口**：`GET /admin/ext/file/{id}/access-url` 仅面向登录态签发 15 分钟链接，无 `ext_file_share` 短码外链、可选提取码、自定义过期时间、最大下载次数、访问统计、随时撤销及匿名公开提取端点 `/public/ext/file/share/**`；
  4. **个人快传/截屏库权限隔离缺口**：现有 9 端点全部要求 `ext:file:{list,upload,download,delete}` 且 `GET /page` 暴露全租户文件台账，普通员工无法仅凭个人身份使用“桌面拖放/截屏快传”与管理本人快传历史。

#### 4. `ext-document`（套打、PDF 六步治理与零凭据预览天然适配本机打印）
- **源码锚点**：[`DocCapabilityController.java#L40-L44`](../../../ateng-solid-server/ateng-solid-ext-document/src/main/java/io/github/atengk/solid/ext/document/controller/DocCapabilityController.java#L40-L44)、[`DocTemplateController.java#L81-L326`](../../../ateng-solid-server/ateng-solid-ext-document/src/main/java/io/github/atengk/solid/ext/document/controller/DocTemplateController.java#L81-L326)、[`DocGovernController.java#L61-L152`](../../../ateng-solid-server/ateng-solid-ext-document/src/main/java/io/github/atengk/solid/ext/document/controller/DocGovernController.java#L61-L152)、[`DocRecordController.java#L53-L148`](../../../ateng-solid-server/ateng-solid-ext-document/src/main/java/io/github/atengk/solid/ext/document/controller/DocRecordController.java#L53-L148)、[`DocSealController.java#L66-L210`](../../../ateng-solid-server/ateng-solid-ext-document/src/main/java/io/github/atengk/solid/ext/document/controller/DocSealController.java#L66-L210)。
- **直接复用能力**：
  - 模板列表/套打（单份 + JSON/Excel 批量，支持 Gotenberg 转 PDF + 6 步治理）；
  - 大 PDF（`<= 20MB` / `<= 50 页`）三模上传、可视化页图底图渲染（`DPI <= 150`）、合并/拆分/水印/盖章/加密/去密；
  - 个人印章自管（`PERSONAL` 作用域天然隔离他人不可窥视）；
  - **零凭据同源预览流**（`GET /admin/ext/document/records/{id}/preview?download=false|true`）与 5 分钟短链下载，天然可供桌面端一键拉取 PDF 字节流进行原生预览或送入操作系统打印队列。
- **缺口**：缺少模板级打印预设元数据（纸张尺寸、方向、边距、默认份数）与本机打印回执审计接口（防重要单据/凭证无痕重复打印）。

#### 5. `ext-task-center`（个人异步任务中心开箱即用，缺完成态实时推送桥接）
- **源码锚点**：[`MyTaskController.java#L38-L142`](../../../ateng-solid-server/ateng-solid-ext-task-center/src/main/java/io/github/atengk/solid/ext/taskcenter/controller/MyTaskController.java#L38-L142)、[`MyTaskUploadController.java#L41-L118`](../../../ateng-solid-server/ateng-solid-ext-task-center/src/main/java/io/github/atengk/solid/ext/taskcenter/controller/MyTaskUploadController.java#L41-L118)、[`AsyncTaskExecutionEngine.java#L228-L243`](../../../ateng-solid-server/ateng-solid-ext-task-center/src/main/java/io/github/atengk/solid/ext/taskcenter/engine/AsyncTaskExecutionEngine.java#L228-L243)。
- **直接复用能力**：个人侧全部 11 端点仅注解 `@SaCheckLogin`（零后台管理权限门槛！），支持任务提交、进度轮询（含 Redis 热进度 `progress`/`stageMessage`）、近期概览（`/my/tasks/recent`）、取消、只读重跑及 5 分钟附件短链下载，桌面端可直接将其嵌入原生下载/任务进度浮窗并支持产物下载后“在文件管理器中打开”。
- **缺口**：`AsyncTaskExecutionEngine#publishFinishedEventSafely` 虽已发布 `AsyncTaskFinishedEvent`（`ateng-solid-common`），但全仓实证检索无任何监听器订阅该事件转发至 `NoticeSendService`。建议在 `ext-task-center` 增补可选的 `TaskNoticeBridgeListener`（参照 `WorkflowNotificationListener`），使耗时导出/批量套打完结时实时推送桌面系统通知。

---

## 三、后端多模块扩展承载空间、候选模块切分与底座门禁核验

### 3.1 现有 20 项官方扩展全量号段、Flyway 与治理面实证台账

以下数据全部从 `ateng-solid-server` 源码（`*AutoConfiguration.java`、`*ResultCode.java`、`db/migration/ext_*/mysql/*.sql`）及双轨前端（`ateng-solid-admin-web/src/modules/ext-*`、`ateng-solid-admin-web-vben/apps/web-solid/src/modules/ext-*`）逐项核实：

| # | 扩展 ID | 后端模块切片拓扑 | Cloud 归属壳 | 错误码号段（实占范围） | `sys_menu` 号段（实占范围） | Flyway 顺位 | 桌面端关系 |
| :---: | :--- | :--- | :--- | :--- | :--- | :---: | :--- |
| 1 | `file` | 单模块 | `system` | `110000~110999` (`110001~110009`) | `51000~51999` (`51000~51004`) | `100` | **复用并增强** |
| 2 | `notice` | 单模块 | `system` | `111000~111999` (`111001~111009`) | `52000~52999` (`52000~52006`) | `110` | **复用并增强** |
| 3 | `openapi` | 单模块 | `auth`+`system` | 无 | 无 | 无 | 不涉及 |
| 4 | `auth-otp` | 单模块 | `auth` | `112000~112999` (`112001~112009`) | 无 | 无 | **直接复用** |
| 5 | `job-local` | 单模块 | `system` | `114000~114999` (`114001~114012`) | `53000~53999` (`53000~53006`) | `120` | 仅后台治理 |
| 6 | `auth-social` | `api`+`auth`+`storage` | `auth`+`system` | `113000~113999` (`113001~113012`) | 无 | `130` | **经回调中继复用** |
| 7 | `auth-mfa` | `api`+`auth`+`storage` | `auth`+`system` | `115000~115999` (`115001~115014`) | `54000~54999` (`54000~54002`) | `140` | **复用（补设备透传）** |
| 8 | `open-platform` | 单模块 | `system` | `116000~116999` (`116001~116020`) | `55000~55999` (`55000~55007`) | `150` | 仅后台治理 |
| 9 | `screen` | 单模块 | `system` | `117000~117999` (`117001~117020`) | `56000~56999` (`56000~56007`) | `160` | 仅后台/投屏 |
| 10 | `message` | 单模块 | `system` | `118000~118999` (`118001~118022`) | `57000~57999` (`57000~57005`) | `170` | 底层联动 |
| 11 | `task-center` | 单模块 | `system` | `119000~119999` (`119001~119018`) | `58000~58999` (`58000~58002`) | `180` | **复用并补推送桥** |
| 12 | `workflow` | `api`+impl | `system` | `120000~120999` (`120001~120025`) | `59000~59999` (`59000~59401`) | `190` | **核心直接复用** |
| 13 | `audit-diff` | 单模块 | `system` | `121000~121999` (`121001~121006`) | `60000~60999` (`60000~60001`) | `200` | 仅后台治理 |
| 14 | `sso-server` | `api`+`auth`+`storage` | `auth`+`system` | `122000~122999` (`122001~122020`) | `61000~61999` (`61000~61007`) | `210` | **补自定义 Scheme 复用** |
| 15 | `ai` | 单模块 | `system` | `123000~123999` (`123001~123026`) | `62000~62999` (`62000~62503`) | `220` | **明确排除** |
| 16 | `document` | 单模块 | `system` | `124000~124999` (`124001~124022`) | `63000~63999` (`63000~63012`) | `230` | **复用并补打印协同** |
| 17 | `i18n` | `runtime`+impl | `auth`+`system` | `125000~125999` (`125001~125016`) | `64000~64999` (`64000~64802`) | `240` | 可选多语言词条消费 |
| 18 | `pay` | 单模块 | `system` | `126000~126999` (`126001~126022`) | `65000~65999` (`65000~65011`) | `250` | C 端/财务域 |
| 19 | `member` | `api`+`auth`+`storage` | `auth`+`system` | `127000~127999` (`127001~127034`) | `66000~66999` (`66000~66304`) | `260` | **明确排除** |
| 20 | `mall` | 单模块 | `system` | `128000~128999` (`128001~128034`) | `67000~67999` (`67000~67504`) | `270` | **明确排除** |

**配额与治理约束核实**：
1. **号段充裕**：菜单种子剩余 **`68000 ~ 89999`（22 席）**，错误码剩余 **`129000 ~ 199999`（71 席）**，Flyway 顺位 **`280+` 无限**；
2. **`SolidExtensionDescriptor` 单源能力探测**：[`SolidExtensionDescriptor.java#L12-L56`](../../../ateng-solid-server/ateng-solid-common/src/main/java/io/github/atengk/solid/common/spi/extension/SolidExtensionDescriptor.java#L12-L56) 通过 `GET /admin/auth/info` 的 `enabledExtensions: string[]` 下发当前用户所属租户生效的扩展清单，桌面端可据此动态显隐工作台导航与命令面板插件（完全复用既有机制，零新增探测契约）；
3. **Cloud 精简三壳硬守卫**：核查 [`GatewayArchitectureGuardTest.java#L48-L88`](../../../ateng-solid-server/ateng-solid-cloud/ateng-solid-cloud-gateway/src/test/java/io/github/atengk/solid/cloud/gateway/GatewayArchitectureGuardTest.java#L48-L88)、[`CloudAuthArchitectureGuardTest.java#L42-L81`](../../../ateng-solid-server/ateng-solid-cloud/ateng-solid-cloud-auth/src/test/java/io/github/atengk/solid/cloud/auth/CloudAuthArchitectureGuardTest.java#L42-L81) 与 [`CloudSystemArchitectureGuardTest.java#L52-L101`](../../../ateng-solid-server/ateng-solid-cloud/ateng-solid-cloud-system/src/test/java/io/github/atengk/solid/cloud/system/CloudSystemArchitectureGuardTest.java#L52-L101)：
   - `cloud-gateway` 绝对零业务类/零 DB/零 Dubbo；新增扩展须在 `cloud-gateway/application.yml`、`deploy/nacos/ateng-solid-cloud-gateway.yaml` 与 `deploy/nacos/gateway-routes.json` 同步路由与白名单；
   - `cloud-auth` 绝对零 DB/零 Flyway/零 Storage；凡含持久化表的桌面端新扩展，全部直挂 **`cloud-system`**（若确需介入登录认证环节，才按 `api`+`auth`+`storage` 三切片拆分）；
4. **双轨管理端治理成本**：目前 `ateng-solid-admin-web/src/modules/ext-*` 与 `ateng-solid-admin-web-vben/apps/web-solid/src/modules/ext-*` 严格 1:1 维护全部 20 项扩展。每新增一个带后台治理菜单的扩展，均需同步建设双轨管理页与裁剪锚点；而纯员工自服务型扩展（零或极简后台管理页）可将双轨前端维护成本降至最低。

### 3.2 桌面端 5 大候选新能力：后端架构切分评估

| 候选能力域 | 推荐承载归属 | 核心职责边界与架构理由 | 预估号段 / 挂载 | 双轨管理端同步成本 |
| :--- | :--- | :--- | :--- | :---: |
| **① 桌面应用版本发布 / 签名自动更新清单与终端设备信任治理** | **新建独立官方扩展 `ateng-solid-ext-desktop`** | 与 Phase 4 C 端商店跳转模型（[`ExtMemberAppVersion.java`](../../../ateng-solid-server/ateng-solid-ext-member-storage/src/main/java/io/github/atengk/solid/ext/member/storage/entity/ExtMemberAppVersion.java)）协议与人员域均完全不同：需承载 Tauri v2 Updater 签名 JSON 更新清单（`GET /public/ext/desktop/updates/{target}/{arch}/{current_version}` 返回 `204` 或 `{version, notes, pub_date, url, signature}`，支持 `windows-x86_64` / `darwin-aarch64` / `darwin-x86_64` / `linux-x86_64`、灰度通道 `stable`/`beta`、强制最低版本与安装产物托管），以及内部员工桌面终端台账（`ext_desktop_device`：设备指纹、OS/版本心跳、信任状态、管理员/本人远程吊销并联动 `LoginHelper.kickoutByDeviceIdByLoginType` + 下发本地 SQLite 远程擦除指令）。 | 菜单 `68000~68999`<br>错误码 `129000~129999`<br>Flyway `280`<br>挂 `cloud-system`（公开更新端点走网关 `anonymous-only-paths`） | **中**（版本发布 + 终端设备治理 2 页，高企业治理价值） |
| **② Local-First 个人效率工作台（便签 / 待办 / 收藏与工作空间配置增量同步）** | **新建独立官方扩展 `ateng-solid-ext-workspace`** | 强个人状态化 + 双向增量同步协议（单调递增 `sync_cursor` / `revision`、`POST /admin/ext/workspace/sync/pull` 与 `/sync/push` 批接口、逻辑删除墓碑 `deleted_at`、基于 `BaseFullEntity` 乐观锁 `version` 冲突回传），数据严格按 `(tenant_id, user_id)` 物理隔离；完全不与任何既有后台管理扩展耦合，桌面离线优先 + 多台电脑自动漫游同步。 | 菜单 `69000~69999`（零或极简统计）<br>错误码 `130000~130999`<br>Flyway `290`<br>挂 `cloud-system` | **极低**（纯员工自服务，零后台 CRUD 页面） |
| **③ 企业全局聚合检索（`Cmd/Ctrl+K`）与员工通讯录快捷查询** | **并入 `ext-workspace`（或拆轻量只读模块）+ `ateng-solid-common` 检索 SPI** | 实证确认普通员工**无权**调用 `SysUserController`（需 `system:user:list` + `@DataScope`），而 `SysDeptController#options` 已向 `@SaCheckLogin` 开放、[`RemoteRecipientService.java`](../../../ateng-solid-server/ateng-solid-system-api/src/main/java/io/github/atengk/solid/system/api/service/RemoteRecipientService.java) 已有非敏感同事查询基建。建议：① 在 `system-api` 增量补齐面向全员的脱敏同事卡片只读契约（姓名、昵称、头像、部门、岗位、受控脱敏工作联系），由 `ext-workspace` 暴露 `/admin/ext/workspace/directory/**`；② 在 `ateng-solid-common` 新增轻量无耦合 `SolidGlobalSearchProvider` SPI，由已启用的 `ext-workflow` / `ext-notice` / `ext-file` / `ext-document` / `ext-workspace` 自愿注册搜索提供者，在服务端一次性聚合返回分组结果（**零 Elasticsearch 强依赖，离线 H2/MySQL/PG 即可开箱运行**）。 | 复用 `ext-workspace` 号段与路由（减少模块碎片化） | **零**（纯工作台只读能力，无后台管理页） |
| **④ 大文件分片秒传、断点续传与快捷外链 / 截屏快传库** | **增强现有 `ext-file`（严禁另起炉灶）** | `ext-file` 已拥有 90% 的三模 500MB 分片上传与四步安全闸基建，且 `ateng-boot-storage` 零缺口。在 `ext-file` 内经 `V1.0.1` 增量补齐：① `GET /upload/session/{uploadToken}` 断点续传进度查询与分片预签名续签；② `content_sha256` 秒传（通过 `storage.copy` 生成独立对象键防删错）；③ `ext_file_share` 受控外链分享（短码/提取码/过期/限次/撤销 + `/public/ext/file/share/**`）；④ `/admin/ext/file/my/**` 个人快传/截屏空间（仅需 `@SaCheckLogin` 或个人权限，隔离他人文件）。 | 复用 `ext-file` 号段（`51000` / `110000` / Flyway `100` `V1.0.1`） | **低**（仅在现有文件管理页增量增加外链分享管理 Tab） |
| **⑤ 本机打印模板参数与打印回执协同** | **增强现有 `ext-document`（不新建独立扩展）** | `ext-document` 已完备支持套打、PDF 治理与零凭据同源预览流；在 `ext_doc_template` 增量补齐打印布局预设 JSON（纸张/方向/边距/默认份数），在 `ext_doc_record` 补齐 `print_count` 与 `POST /admin/ext/document/records/{id}/print-audit` 回执计数，实际本机打印机枚举与 PDF 静默渲染由桌面端 Rust 原生壳完成。 | 复用 `ext-document` 号段（`63000` / `124000` / Flyway `230` `V1.0.1`） | **极低**（模板表单增补打印配置折叠区） |

> **内核最小接缝收口清单**（非新扩展，直接补齐既有核心模块）：
> 1. `ateng-solid-common` / `ateng-solid-auth`：`AdminLoginRequest` / `AuthGrantCommand` / `AuthService#issueAdminSession` 接入 `deviceType`（`WEB`/`DESKTOP`）、`deviceId` 与可配桌面长会话 `timeout`/`activeTimeout`；MFA 二阶段透传设备信息；`OnlineSessionQuery` 补 `loginDevice` 筛选；`ProfileController` 新增本人在线会话列表与单端强退自服务端点（`GET /admin/auth/profile/sessions`、`DELETE /admin/auth/profile/sessions/{sessionId}`）；修正 `AuthService#logout` 仅在无剩余活跃会话时级联吊销 SSO 令牌。
> 2. `ext-notice`：补齐 `NoticeInboxQueryRequest.sincePublishTime` 增量同步游标（或实现 `RealtimeOfflineMessageProvider`）。
> 3. `ext-task-center`：新增 `TaskNoticeBridgeListener` 桥接 `AsyncTaskFinishedEvent -> NoticeSendService`。
> 4. `ext-sso-server`：在 `SolidExtSsoServerProperties`、`ExtSsoServerEnvironmentPostProcessor` 与 `SsoClientValidationSupport` 透传并放行受控 `allow-custom-scheme-redirect`（限定 `PUBLIC` + PKCE `S256`）。

### 3.3 上游底座通用缺口核验（遵循 `ADR-0004` · 接续 `B97+` / `C27+`）

经一手核查同级只读 `ateng-boot`（`@b5e5224c`）与 `ateng-cloud`（`@777084a`）源码及 [`foundation-enhancements-checklist.md`](../foundation-enhancements-checklist.md)（最新已至 `B96` / `C26`），研判如下：

#### 1. 需提报上游底座的通用候选增强清单

| 拟编序号 | 目标底座 / 模块 | 源码锚点 | 通用缺口与期望改造（严禁写死 `ateng-solid` 约定） | 触发条件与优先级 |
| :---: | :--- | :--- | :--- | :--- |
| **`[B97]`** | `ateng-boot` · `ateng-boot-web` | `DefaultCorsOriginProvider.java#L93-L96`<br>`DynamicCorsConfigurationSource.java#L53-L55`<br>`WebProperties.java#L186-L237` | `CorsProperties` 新增 Opt-in `List<String> allowedCustomSchemes`（默认空集合 Fail-Closed，永久黑名单阻断 `javascript`/`data`/`file`/`blob`/`vbscript`/`about`）；`parseStrictOrigin` 按配置放行合法非 HTTP 桌面/混合壳 Scheme（如 `tauri`、`capacitor`、`app`）并同步支持精确主机匹配，保持默认行为 100% 向后兼容。 | **中高（条件强触发）**：只要单体模式下允许 Tauri WebView 直接发起跨源 `fetch`/预检/流请求即必触发；纯 Rust HTTP 客户端可绕过但建议补齐以实现全栈对称。 |
| **`[C27]`** | `ateng-cloud` · `ateng-cloud-gateway` | `GatewayCorsPolicy.java#L176-L179`<br>`AtengGatewayCorsProperties.java#L89-L105` | 与 `[B97]` 语义对称：`GatewayCorsPolicy` 与动态 CORS 属性支持 Opt-in `allowedCustomSchemes`（默认空集合、严禁危险 Scheme），使 `GatewayDynamicCorsWebFilter`（含 `SsoServerGatewayCorsOriginProvider`）与单体一致兼容 `tauri://localhost`。 | **中高（与 `[B97]` 成对）**：Cloud 模式下 WebView 直调动态 CORS 保护端点（如 `/oauth2/*`）时触发。 |
| **`[B98]`** | `ateng-boot` · `ateng-boot-oauth2-server` | `OAuth2RedirectUriValidator.java#L52-L58,L107-L117`<br>`OAuth2ServerProperties.java#L45-L51` | 可选新增 RFC 8252 §7.3 回环临时端口匹配开关（如 `allowLoopbackDynamicPort`，默认 `false`）：仅对 `PUBLIC` 客户端已注册的 `http://127.0.0.1/<path>` 或 `http://[::1]/<path>` 放行运行期随机端口回调并保持 `/oauth2/token` 阶段与授权码原始 `redirect_uri` 全串一致。 | **中（可选按需）**：若桌面 SSO 锁定自定义 Scheme（`solid-desktop://`）或直走 `/admin/auth/login`，则**不阻塞、可免提**；仅当拍板采用 RFC 8252 本地回环临时端口登录时触发。 |
| **`[B99]`** | `ateng-boot` · `ateng-boot-satoken` | `OnlineUser.java#L26-L80`<br>`OnlineUserQuery.java#L27-L85`<br>`LoginHelper.java`（`buildOnlineUser`） | `OnlineUser` 增量补齐可选 `deviceId` 字段（直接映射 `SaTerminalInfo#getDeviceId()`），`OnlineUserQuery` 增量补齐 `deviceId` 精确筛选；100% 向后兼容，便于将 Sa-Token 在线会话与 `ext_desktop_device` 终端台账 1:1 关联展示。 | **低/中（体验增强）**：不阻塞登录与 `kickoutByDeviceIdByLoginType` 强退（底座已有该方法），仅影响在线会话列表精准关联展示设备名/操作系统。 |

#### 2. 已实证零底座缺口模块（直接消费 `1.2.3-SNAPSHOT` / `1.2.1-SNAPSHOT`）

- **`ateng-boot-storage`**：分片上传、预签名分片、断点已传分片查询 `listUploadedChunks`、对象复制 `copy`、零拷贝流式 `calculateHash(SHA256)`、字节区间下载均已在 `S3Driver` 与 `LocalDriver` 完备落地，**零缺口**；
- **`ateng-boot-satoken`**：多设备并发、`dynamic-active-timeout` 按次覆写、按 `loginDevice` 筛选、单 Token/按 `deviceType`/按 `deviceId` 精准强退均已就绪，**核心零缺口**（仅 `[B99]` 可选展示补齐）；
- **`ateng-boot-realtime`**：SSE Header 鉴权、多设备 `SessionKey`、`Last-Event-ID` 重放框架、25s 心跳、防反代缓冲头与 `OriginPattern` 均已就绪，**零缺口**；
- **`ateng-boot-oauth2-server`**：PKCE `S256` 强制校验、自定义 Scheme 开关 `allow-custom-scheme-redirect` 与危险协议黑名单均已就绪，**自定义 Scheme 路径零缺口**；
- **`ateng-boot-document`**：PDF 治理管道、模板渲染与页图渲染均已就绪，**零缺口**。

---

## 四、供下游 Grilling 决策单重点收敛的 4 项问题

1. **桌面端 HTTP/SSE 网络层策略**：是否锁定由 Tauri Rust 侧（`@tauri-apps/plugin-http` / 原生 SSE）承接全部后端 API 与长连接（零 WebView CORS 依赖），同时仍同步提报 `[B97]`/`[C27]` 作为架构完备性保障？
2. **桌面端登录方式组合**：主认证锁定直连 `/admin/auth/login`（支持密码 + OTP + MFA + 社交中继票据），是否同步在 `ext-sso-server` 打通 `solid-desktop://` 自定义 Scheme 实现“复用系统浏览器会话一键 SSO 免输密登录”？
3. **后端新增模块范围拍板**：是否采纳“**2 个独立新扩展（`ext-desktop` + `ext-workspace`）+ 2 个现有扩展增强（`ext-file` 断点续传/秒传/外链/个人快传 + `ext-document` 打印预设与审计）+ 内核最小接缝**”的 5 块收敛布局，还是将通讯录与全局聚合检索拆分为独立第 3 扩展？
4. **桌面端长会话与远程安全策略口径**：`DESKTOP` 设备默认 `timeout` / `activeTimeout`（如 `7d` 绝对有效 + `-1s` 免静默冻结，或 `7d` + `24h` 活跃续签）及终端被远程吊销/离职时的本地 SQLite 加密库远程擦除机制边界。
