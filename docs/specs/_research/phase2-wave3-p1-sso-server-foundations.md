# Phase 2 Wave 3 P1-4 一手调研报告：企业统一身份源（`ext-sso-server`）底座能力、三切片无库架构与网关穿透边界

> **调研基准日**：`2026-12-13`
> **关联范围**：Phase 2 Wave 3 P1-4 **企业统一身份源（`ext-sso-server`，工单 #232）**，锁定为标准 **OAuth 2.0 / OIDC 1.0 核心 IdP 子集**（`Authorization Code + PKCE`、`Refresh Token`、`Client Credentials`、OIDC Discovery `/.well-known/openid-configuration`、RS256 `id_token` + JWKS `/.well-known/jwks.json`、`/oauth2/userinfo`、授权同意页、令牌撤销 `/oauth2/revoke` 与单点登出），明确裁出 Implicit / ROPC / SAML 2.0 / CAS。
> **源码基准版本（均为只读盘点，未改动任何既有源码与配置）**：
> - `Sa-Token-1.46.0`：本地源码归档（`sa-token-oauth2`、`sa-token-jwt`）
> - `ateng-boot`：`dev` 分支 `@ 3a9c1ee4`（`pom.xml` 为 `1.2.1`，`ateng-solid-server` 消费 `1.2.2-SNAPSHOT`）
> - `ateng-cloud`：`dev` 分支 `@ 519c804`（`ateng-solid-server` 消费 `1.1.2-SNAPSHOT`）
> - `ateng-ui`：`dev` 分支 `@ 8f240d6`（`ateng-solid-admin-web` 消费 `file:.yalc/@atengk/*`）
> - `ateng-solid`：`dev` 分支 `@ 1cf336f`
> - `ateng-solid-server`：`dev` 分支 `@ 8d9db63`
> - `ateng-solid-admin-web`：`dev` 分支 `@ 9439964`
> - `ateng-solid-admin-web-vben`：`dev` 分支 `@ bf14634`

---

## 1. 核心调研结论摘要

1. **`Sa-Token 1.46.0`（`sa-token-oauth2`）与现网 `ateng-boot` 安全体系存在多处根本性契约冲突与标准缺口**
   - **`sa-token-oauth2` 对标目标 IdP 子集差距极深**：① **零 PKCE 支持**（全插件无 `code_challenge` / `code_verifier` / `S256`）；② **OIDC `id_token` 绑定错误 Scope 且仅支持对称 `HS256`**（`OidcScopeHandler` 绑定 `CommonScope.OIDC = "oidc"` 而非 `"openid"`，并强制调用 `SaJwtTemplate` `HS256` 对称密钥签发；而同仓 `ateng-boot-social` 的 `OidcJwsVerifier` 明确**无条件拒绝 `HS*` 与 `alg=none`**，仅信任 `RS256/PS256/ES256`）；③ **零 Discovery / JWKS / UserInfo / 单点登出端点**；④ **不支持 Public Client、恒定时间 Secret 校验、`#fragment` 拒绝与精确 `redirect_uri` 比对**（默认允许尾部 `*` 通配）；⑤ **Refresh Token 轮换不作废旧令牌且忽略 Scope 收窄**，`/oauth2/revoke` 使用非标准参数 `access_token` 而非 RFC 7009 `token`。
   - **异常与多账号冲突**：`ateng-boot-satoken` 的 `SaTokenExceptionHandler`（`@Order(HIGHEST_PRECEDENCE + 100)`）会将一切 `SaTokenException`（含 `SaOAuth2Exception`）包装为 **HTTP 200 + `Result.fail(...)`**，直接破坏 OAuth 2.0 RFC 6749 §5.2 要求的 HTTP 400/401 `{"error": "...", "error_description": "..."}` 协议契约；同时 `SaOAuth2Manager.getStpLogic()` 默认回落 `"login"` 而非 `"admin"`。
   - **底座定性结论**：新建独立通用底座 **`ateng-boot-oauth2-server`**（占有 `65001~65999` 错误码号段），基于纯 JDK 21 + `ateng-boot-core` 密码原语（`RsaUtil` / `CryptoUtil` / `DigestUtil`）与 Spring Data Redis 构建符合 RFC 6749/7636/7009 + OIDC Core 1.0/Discovery/JWKS 的轻量协议内核，仅在“识别当前登录主会话”边界轻量协同 `ateng-boot-satoken`，**避免硬套 `sa-token-oauth2` 导致双层 SPI 魔改与安全降级**。

2. **三切片无库拓扑与跨服零明文透传已完全打通可行路径**
   - 严格沿用 `ext-auth-mfa-{api,auth,storage}` 与 `ext-auth-social-{api,auth,storage}` 模式，划定 **`ext-sso-server-api`**（占用 `119001~119999` 业务码，纯 `Serializable` 契约与 Properties）、**`ext-sso-server-auth`**（挂载 `bootstrap` + `cloud-auth`，零数据库/零持久层，承载全部 OAuth2/OIDC 运行时协议端点与 Redis 短期凭据/令牌存储）与 **`ext-sso-server-storage`**（挂载 `bootstrap` + `cloud-system`，Flyway 建表与 `sys_menu` `58000~58999` 种子、JWK 私钥 `@FieldEncrypt` 落库、`client_secret` 哈希校验与后台台账管理）。
   - **跨服零明文底线**：JWK RSA 私钥（PKCS#8 PEM）与 `client_secret` 哈希/密文**永远留驻 `storage` 进程内**：`auth` 在生成 `id_token` 或校验机密客户端密钥时，通过 Dubbo `RemoteSsoCryptoService` / `RemoteSsoClientService`（`signIdToken`、`verifyClientSecret`）委托 `storage` 内部完成计算，`auth` 仅短暂缓存公钥 JWKS 与客户端公开元数据（`redirectUris`/`scopes`/`grantTypes`/`requirePkce` 等），彻底杜绝私钥与 `client_secret` 跨微服务传输。

3. **网关 `anonymous-only-paths`、`GatewayCryptoFilter` 与动态 CORS 是关键穿透红线**
   - `SaTokenGatewayFilter` 对 `exclude-paths` **仍执行 `populateAuthHeaders`**，而对 `anonymous-only-paths` 会清空会话并仅注入内部 `Same-Token`。因此 `/.well-known/openid-configuration`、`/.well-known/jwks.json`、`/oauth2/token`、`/oauth2/userinfo`、`/oauth2/revoke`、`/oauth2/logout` 与公开入口 `GET /oauth2/authorize` **必须进入 `anonymous-only-paths`**，严禁误放 `exclude-paths` 导致管理端会话头污染 OAuth2 Bearer 上下文。
   - 携带 `satoken-admin` 的授权探查/同意接口（`/admin/ext/sso-server/authorize/**`）及后台管理接口（`/admin/ext/sso-server/**`）走标准 `/admin/**` 受保护路由，分别以 `order: -10` 路由至 `cloud-auth`、`order: 0` 路由至 `cloud-system`。
   - **外部 SPA PKCE 跨域缺口**：`ateng-cloud-gateway` 目前仅支持静态 YAML `globalcors`（仅放行管理端 Origin），缺少按客户端动态配置 Origin 的 `DynamicCorsConfigurationSource` SPI；同时若生产开启 `GatewayCryptoFilter` / `GatewaySignGuardFilter`，须将 `/oauth2/**` 与 `/.well-known/**` 配入其 `exclude-paths`。

4. **`satoken-admin` 纯 `localStorage` 架构决定了授权端点须走 SPA 桥接（同时暴露双轨前端零菜单死锁）**
   - `ateng-solid-admin-web` 与 `ateng-solid-admin-web-vben` 均将 `satoken-admin` 存于 `localStorage`（非 Cookie），浏览器顶层访问 `GET /oauth2/authorize` 时**无法携带 `satoken-admin` 请求头**。采用 **`GET /oauth2/authorize` 校验请求参数并签发短时 `auth_req_id` 后 302 跳至 SPA `/sso/consent?auth_req_id=...`** 的桥接模式，可零 Cookie CSRF 风险地天然复用管理端多登录方式、租户选择与 **P0 `ext-auth-mfa` 二阶段挑战**。
   - **双轨前端现网阻断实证**：① `admin-web` `resolveAuthenticatedRedirectTarget` 仅放行 `/dashboard`/`/profile` 与菜单路径，会误删登录前 `?redirect=/sso/consent?...` 参数；② 双轨守卫对 **“零后台管理菜单（`hasAccessibleMenus === false`）的普通企业 SSO 员工”** 均会触发 `/403` 死锁（VBen 端甚至禁止访问非 `ignoreAccess` 扩展路由）。需在双轨路由守卫增加扩展交互豁免契约并同步抽取安全重定向工具至 `@atengk/core`。

---

## 2. `Sa-Token 1.46.0` 与 `ateng-boot` 一手源码核查与 `ateng-boot-oauth2-server` 边界

### 2.1 `Sa-Token 1.46.0`（`sa-token-oauth2` / `sa-token-jwt`）逐项核查实证

| 核查能力点 | 一手源码锚点 | 实证实现与关键缺陷 |
| :--- | :--- | :--- |
| **端点与路由分发** | `Sa-Token-1.46.0/sa-token-plugin/sa-token-oauth2/src/main/java/cn/dev33/satoken/oauth2/consts/SaOAuth2Consts.java#L30-L38`<br/>`.../processor/SaOAuth2ServerProcessor.java#L61-L100` | 仅内置 7 个端点：`/oauth2/authorize`、`/oauth2/token`、`/oauth2/refresh`、`/oauth2/revoke`、`/oauth2/client_token`、`/oauth2/doLogin`、`/oauth2/doConfirm`。**无 Discovery、无 JWKS、无 UserInfo、无单点登出端点**。 |
| **PKCE (`S256`)** | 全插件检索 `pkce` / `code_challenge` / `code_verifier`；`.../data/model/CodeModel.java#L29-L92`、`.../data/model/request/RequestAuthModel.java#L33-L71` | **0 处支持**。`RequestAuthModel` 与 `CodeModel` 均无 `codeChallenge` / `codeChallengeMethod` 字段，授权码换发不校 `code_verifier`。 |
| **OIDC Scope 与 `id_token` 签名算法** | `.../strategy/SaOAuth2Strategy.java#L75-L80`<br/>`.../scope/handler/OidcScopeHandler.java#L94-L181`<br/>`Sa-Token-1.46.0/sa-token-plugin/sa-token-jwt/src/main/java/cn/dev33/satoken/jwt/SaJwtTemplate.java#L183-L185` | ① Scope 映射错位：`OidcScopeHandler` 绑定 `CommonScope.OIDC = "oidc"` 而非标准 `"openid"`（`"openid"` 仅对应返回 MD5 `openid` 附加字段的 `OpenIdScopeHandler`）；② **仅支持 `HS256` 对称签名**：`generateJwtIdToken` 读取全局 `SaTokenConfig.jwtSecretKey` 并调用 `SaJwtUtil.createToken`（底层 `SaJwtTemplate#createSigner` 硬编码 `JWTSignerUtil.hs256(keyt.getBytes())`），无 `RS256/ES256` 非对称签名、无 `kid` 头；③ `getNonce()` 若请求缺失 `nonce` 会自生成随机串并调用 `SaSignManager.getSaSignTemplate().checkNonce(nonce)`，且 `getSessionByLoginId(at.loginId)` 在用户会话已销毁/刷新时存在空指针风险。 |
| **Public Client 与 Secret 校验** | `.../data/resolver/SaOAuth2DataResolverDefaultImpl.java#L53-L81`<br/>`.../strategy/SaOAuth2Strategy.java#L204-L206`<br/>`.../template/SaOAuth2Template.java#L74-L82` | `SaOAuth2Strategy#grantTypeAuth` 无条件调用 `checkClientSecretAndScope`，`SaOAuth2Template#checkClientSecret` 强制要求 `cm.clientSecret != null && cm.clientSecret.equals(clientSecret)`：**① 不支持无密钥 Public Client（SPA/Native+PKCE）**；② 明文等值比较而非慢哈希验证 + 常量时间比对 `MessageDigest.isEqual`。 |
| **`redirect_uri` 与 `state` 校验** | `.../template/SaOAuth2Template.java#L150-L266`<br/>`.../data/generate/SaOAuth2DataGenerateDefaultImpl.java#L244-L253` | ① `checkRedirectUri` 仅在配置含 `*` 时做 `/` 或 `:` 后的尾部通配匹配，且只剥离 `?query` 未阻止 `#fragment`，不符合 OAuth 2.1 严格精确匹配；② `checkState` 在 IdP Redis 全局存储使用过的 `state`，不同第三方应用偶然使用相同弱 `state` 会互相冲突报重放异常（不符合“RP 负责生成并校验自身 `state`”模型）。 |
| **Refresh Token 轮换与 Scope 收窄** | `.../data/generate/SaOAuth2DataGenerateDefaultImpl.java#L122-L151`<br/>`.../granttype/handler/RefreshTokenGrantTypeHandler.java#L44-L58` | `isNewRefresh=true` 时虽生成新 RT，但仅当列表超过 `maxRefreshTokenCount` 才剔除最旧条，**不立即失效刚被消费的旧 RT**（无法做 Reuse Detection 重放家族吊销）；`RefreshTokenGrantTypeHandler` 直接复用原 `rt.scopes`，**忽略请求参数中缩窄后的 `scope`**。 |
| **`/oauth2/revoke` 与响应封装** | `.../processor/SaOAuth2ServerProcessor.java#L199-L223`<br/>`.../data/resolver/SaOAuth2DataResolverDefaultImpl.java#L83-L201` | `/oauth2/revoke` 强读 `Param.access_token`（非 RFC 7009 `token` + `token_type_hint`），且不级联吊销关联 RT/授权；响应构建默认包 `SaResult`（须开启 `hideStatusField=true`）且 `client_credentials` 默认字段名为 `client_token`（须开启 `mode4ReturnAccessToken=true`）。 |
| **多账号 `StpLogic` 与存储序列化** | `.../SaOAuth2Manager.java#L171-L183`<br/>`.../dao/SaOAuth2Dao.java#L843-L845`<br/>`.../granttype/handler/PasswordGrantTypeHandler.java#L75-L81` | `SaOAuth2Manager.getStpLogic()` 默认归属 `"login"`（需显式切换至 `"admin"`）；`SaOAuth2Dao#getSaTokenConfig()` 直接读取全局 `SaManager.getConfig()`。 |

### 2.2 `ateng-boot` 底座实证：可复用原语与异常拦截冲突

1. **与 `ateng-boot-social` OIDC 客户端标准形成鲜明对照**
   - `ateng-boot/ateng-boot-social/src/main/java/io/github/atengk/boot/social/provider/oidc/OidcJwsVerifier.java#L20-L93` 与 `.../OidcOAuthProvider.java#L30-L89` 已完整实现纯 JDK OIDC RP 校验红线：**仅放行非对称算法（`RS256/384/512`、`PS256/384/512`、`ES256/384/512`），无条件拒绝 `alg=none` 与任何对称 `HS*`；强依赖 Discovery `/.well-known/openid-configuration`、`jwks_uri` 按 `kid` 轮换刷新、以及 `userinfo.sub == id_token.sub` 校验**。
   - 若未来使用本仓 `ateng-boot-social` 的 `OidcOAuthProvider` 对接自建 `ext-sso-server`，采用 `sa-token-oauth2` 默认的 `HS256` `id_token` **将直接被自研底座客户端验签拒绝**！

2. **现网 `ateng-boot-core` 已有高价值复用资产**
   - `ateng-boot/ateng-boot-core/src/main/java/io/github/atengk/boot/core/util/RsaUtil.java#L33-L220,L420-L575`：纯 JDK 原生实现 2048/3072/4096 位 RSA 密钥对生成、PKCS#8 私钥与 X.509 公钥 PEM 编解码（并带瞬态字节清零）、`SHA256withRSA` 与 `RSASSA-PSS` 签验；
   - `ateng-boot/ateng-boot-core/src/main/java/io/github/atengk/boot/core/util/CryptoUtil.java#L226,L240` 与 `DigestUtil.java#L78-L129`：提供 `constantTimeEquals`（委托 `MessageDigest.isEqual`）、`sha256` 与 Base64URL 编解码，**纯 JDK 21 即可实现 PKCE `S256` 与 Compact JWS `RS256` 签名，零新增 Nimbus JOSE+JWT / BouncyCastle 第三方依赖**；
   - **轻量缺口**：`RsaUtil` 尚未提供“从 `RSAPublicKey` 导出 JWK 所需无符号大端序 Base64URL `n`、`e` 参数及 RFC 7638 SHA-256 JWK Thumbprint（`kid`）”工具方法。

3. **`ateng-boot-satoken` 异常与多账号路由冲突实证**
   - **异常劫持冲突**：`ateng-boot/ateng-boot-satoken/src/main/java/io/github/atengk/boot/satoken/handler/SaTokenExceptionHandler.java#L32-L135` 声明 `@RestControllerAdvice` 与 `@Order(Ordered.HIGHEST_PRECEDENCE + 100)`，其中 `#L131-L135` 兜底捕获 `SaTokenException` 并固定返回 **HTTP 200 + `Result.fail(CommonResultCode.BAD_REQUEST.getCode(), e.getMessage())`**。而 `SaOAuth2Exception extends SaTokenException`（`SaOAuth2Exception.java#L26`），若不隔离，`/oauth2/token`、`/oauth2/userinfo`、`/oauth2/revoke` 在参数错误或令牌失效时会错误返回 HTTP 200 `{code: 400, msg: ...}` 而非 RFC 6749 §5.2 标准的 **HTTP 400/401 `{error, error_description}`**！
   - **多账号 `StpLogic` 路由**：`ateng-boot/ateng-boot-satoken/src/main/java/io/github/atengk/boot/satoken/util/LoginHelper.java#L232-L263` 动态构造 `new StpLogic("admin")` 并覆写 `splicingKeyTokenName()` 返回 `satoken-admin`；`SaTokenAnnotationAutoRouteRegistrar.java#L41-L100` 按 `路由命中 loginType > primaryLoginType > "login"` 自动切换注解处理器。因此 `ateng-boot-oauth2-server` 的管理台接入与会话探查需显式对齐 `primaryLoginType`（或由业务注入 `loginType = "admin"`）。
   - **底座错误码占用核查**：遍历 `ateng-boot` 全仓 `*ResultCode.java` 实测已占用到 `MfaResultCode`（`63001~63009`）与 `WebhookResultCode`（`64001~64020`）；**`65001~65999` 完全空闲**，可分配给 `ateng-boot-oauth2-server`。

### 2.3 新建底座模块 `ateng-boot-oauth2-server` 能力边界与核心 SPI 设计

定位为与 `ateng-boot-mfa`、`ateng-boot-webhook` 同级的通用纯 OAuth 2.0 / OIDC 1.0 IdP 底座 Starter（**严禁耦合 `ateng-solid` 多租户表或管理端路由前缀**）：

- **协议核心收敛范围（与前置锁定 1:1 对齐）**：
  - 授权流：`authorization_code`（强制/可选 `PKCE S256`，禁止 `plain` 降级）+ `refresh_token`（**一次一密轮换 + Reuse Detection 家族吊销 + Scope 只缩不扩**）+ `client_credentials`。
  - OIDC 1.0 能力：`/.well-known/openid-configuration` 元数据发布、`/.well-known/jwks.json` 多公钥平滑发布（支持 `ACTIVE` + `RETIRED_VERIFY_ONLY` 宽限期双 Key 共存）、`RS256` `id_token`（含 `iss`、`sub`、`aud`、`exp`、`iat`、`auth_time`、`nonce`、`azp` 及可选可扩展 Claims，Header 携带 `kid`）、`/oauth2/userinfo`（支持 Bearer Token 访问，按 Scope 裁剪并返回与 `id_token` 严格一致的 `sub`）。
  - 同意、撤销与登出：授权请求校验与同意决策原语；RFC 7009 `/oauth2/revoke`（标准 `token` + `token_type_hint` 参数，支持认证失败 401、无效令牌幂等 200 与 AT/RT 级联吊销）；单点登出原语（撤销关联令牌/可选 RP-Initiated `post_logout_redirect_uri` 精确校验与 Back-Channel `logout_token` JWS 构造）。
- **核心防篡改与安全基线**：
  - `redirect_uri` **零通配符精确字节比对**（规范化后禁止 `#fragment`、禁止通配符 `*`、强制 HTTPS（仅显式允许 `http://localhost` / 测试配置开关放行本地回调））；
  - Public Client（`token_endpoint_auth_method=none`）强制要求 PKCE `S256`；Confidential Client 支持 `client_secret_basic` 与 `client_secret_post` 并使用常量时间慢哈希核验；
  - 授权码（`code`）：单次原子消费（Redis Lua `GETDEL`）、短 TTL（默认 60s~120s）、绑定 `client_id` + 精确 `redirect_uri` + `code_challenge` + `nonce`；
  - 独立 OAuth2 异常体系（不继承 `SaTokenException` 或配 `@Order(Ordered.HIGHEST_PRECEDENCE + 50)` 专用处理器），确保 `/oauth2/**` 严格输出 RFC 6749/6750 规范的 HTTP 状态码（`400` / `401` / `403`）与 `WWW-Authenticate` / `Cache-Control: no-store`。
- **解耦 SPI（方便上层无库三切片接入）**：
  - `OAuth2ClientLoader`：加载客户端非机密元数据 + **抽象密钥校验钩子 `verifyClientSecret(clientId, rawSecret)`**（使密钥哈希永不跨出存储层）；
  - `OAuth2JwsSigner` & `OAuth2JwkSetProvider`：签发 `id_token` / `logout_token`（默认基于内存/配置 RSA 密钥对实现，上层可替换为 Dubbo 远端签名，实现私钥零出库）；
  - `OAuth2UserClaimsProvider`：按 `subjectId` 与已授权 `scopes` 加载 OIDC Claims（`profile`/`email`/`phone` 等自定义扩展字段）；
  - `OAuth2ConsentStore` & `OAuth2TokenStore`：授权请求上下文、用户历史记住同意、Authorization Code / Refresh Token Family / Access Token / Client Token 存储与按用户/会话批量吊销（底座内置 Redis Lua + 内存实现）。

---

## 3. `ateng-cloud` 网关穿透与 `ateng-solid-server` 三切片无库架构核查

### 3.1 `ateng-solid-server` 三切片拓扑与 ArchUnit 红线核查

1. **现网 ArchUnit 守卫约束实证**
   - **`ArchitectureGuardTest`**（`ateng-solid/ateng-solid-server/ateng-solid-bootstrap/src/test/java/io/github/atengk/solid/ArchitectureGuardTest.java`）：
     - Rule 13（`#L180-L185,L401-L404`）：所有 Controller HTTP 映射方法必须在类或方法上显式标注 `@SaCheck*` 或 `@Anonymous`。
     - Rule 14（`#L186-L189,L407-L412`）：`system-api` 与 `ext..api` 全部 DTO 与 Command 类必须实现 `Serializable`。
     - Rule 18（`#L235-L245,L432-L436`）：`io.github.atengk.solid.ext..` 严禁依赖 `system` 实现（除 `system.api..`）、`auth..` 与 `security..`。
   - **`CloudAuthArchitectureGuardTest`**（`ateng-solid/ateng-solid-server/ateng-solid-cloud/ateng-solid-cloud-auth/src/test/java/io/github/atengk/solid/cloud/auth/CloudAuthArchitectureGuardTest.java#L42-L99`）：
     - 严禁 `cloud-auth` 依赖 MyBatis-Plus / Flyway / JDBC / JPA / Reactive / Gateway；严禁 `@DubboService`、字段级 `@DubboReference`、`@Value`、`@RefreshScope`。
   - **`CloudSystemArchitectureGuardTest`**（`ateng-solid/ateng-solid-server/ateng-solid-cloud/ateng-solid-cloud-system/src/test/java/io/github/atengk/solid/cloud/system/CloudSystemArchitectureGuardTest.java#L52-L99`）：
     - 强制 `cloud-system` `facade` 包对 `system-api` 及各扩展 `-api` 中的 `Remote*Service` 做 1:1 `@DubboService` 薄委托映射，严禁在门面加 `@Transactional` 或直接引用 `*Mapper`。
   - **`ResultCodeSegmentTest` 与号段/菜单占有实证**（`.../ResultCodeSegmentTest.java#L32-L72`）：
     - 现网扩展错误码已占用 `110xxx`（`ext-file`）至 `118xxx`（`ext-message`），**`119000~119999`** 严格空闲，分配给 `ExtSsoServerResultCode`；
     - 现网扩展 `sys_menu` 确定性种子已占用 `51000`（`ext_file`）至 `57005`（`ext_message`），**`58000~58999`** 严格空闲，分配给 `ext_sso_server`。

2. **`ext-sso-server-{api,auth,storage}` 三切片职责切分与零私钥透传模型**

| 切片模块 | 物理挂载壳 | 核心职责与防泄露设计 |
| :--- | :--- | :--- |
| **`ateng-solid-ext-sso-server-api`** | 被 `auth`、`storage`、`cloud-auth`、`cloud-system` 共同依赖 | ① 定义 `ExtSsoServerResultCode`（`119001~119xxx`）与 `SolidExtSsoServerProperties`（`ateng.solid.ext.sso-server.*`）；② 定义 `RemoteSsoServerRuntimeService`（校验/加载公开客户端元数据、**远端校验 `client_secret` 哈希**、记录/查询用户授权同意、获取 JWKS 公钥集、**远端执行 RSA `id_token` / `logout_token` JWS 签名**）；③ 全部 DTO/Command 实现 `Serializable`，严禁包含私钥或 `client_secret` 摘要/密文字段。 |
| **`ateng-solid-ext-sso-server-auth`** | `bootstrap` + `cloud-auth`（纯无库运行时） | ① 注册 `SolidExtensionDescriptor`（`id = "sso-server"`）；② 装配 `ateng-boot-oauth2-server` 协议端点：`/.well-known/openid-configuration`、`/.well-known/jwks.json`、`/oauth2/authorize`、`/oauth2/token`、`/oauth2/userinfo`、`/oauth2/revoke`、`/oauth2/logout`（全部标注 `@Anonymous` 配合协议自身认证/Bearer 校验，满足 Rule 13）；③ 装配登录态授权探查与确认接口 `/admin/ext/sso-server/authorize/{inspect,confirm}`（受 `@SaCheckLogin` 保护）；④ 实现 `OAuth2TokenStore`（Redis 存储 Code/RT Family/AT）与登出/强退联动吊销监听器；⑤ **仅通过 Dubbo 消费 `RemoteSsoServerRuntimeService` 与 `RemoteUserService`，本地零数据库、零私钥、零 `client_secret` 副本**（`Auth` 可对非敏感客户端配置与 JWKS 公钥做短 TTL 本地/Redis 缓存，秘钥核验与 JWS 签名由 `storage` 远端执行）。 |
| **`ateng-solid-ext-sso-server-storage`** | `bootstrap` + `cloud-system`（同库持久化） | ① Flyway 迁移：`ext_sso_client`、`ext_sso_jwk_key`、`ext_sso_user_consent`（含 `58000~` 菜单与权限种子）；② **静态加密与单向哈希隔离**：参考 `ExtUserMfa.java#L50-L52` 与 `ExtOpenApp.java#L56-L65`，`ext_sso_jwk_key.private_key_pem` 强制 `@FieldEncrypt(failOnDecryptError = true)` + `StrictEncryptTypeHandler`；`ext_sso_client.client_secret_hash` 仅存慢哈希或加盐哈希（或主副双密钥宽限期密文），永不离开 `storage`；③ 提供管理台接口 `/admin/ext/sso-server/clients/**`、`/keys/**`、`/grants/**` 与个人中心页签接口 `/admin/ext/sso-server/personal/grants/**`；④ 提供 `ExtSsoStorageProdFailFastGuard`（仿 `ExtAuthMfaStorageProdFailFastGuard.java#L35-L90`，校验生产 Redis/AES 密钥就绪）与 `SsoUserDeletedListener`（仿 `MfaUserDeletedListener.java#L16-L31`，监听 `UserDeletedEvent` 清理授权同意记录）。 |

> **关键防泄漏权衡说明**：每次签发 `id_token`（授权码换牌频次远低于每次 API 调用）通过 Dubbo 调用 `storage` 的 `signIdToken` 接口完成签名，延迟仅 ~1–2ms，换来 **`cloud-auth` 节点被边缘攻破时依然绝对零数据库凭据与零 JWK RSA 私钥泄漏** 的纵深隔离收益。

### 3.2 `ateng-cloud-gateway` 五道过滤链精确穿透矩阵

基于 `SaTokenGatewayFilter.java#L119-L190`、`GatewayHeaderSanitizeFilter.java#L38-L99`、`GatewayCryptoFilter.java#L51-L99`、`GatewaySignGuardFilter.java#L84-L100`、`GatewaySecurityHeadersFilter.java#L32-L120` 与现网 `ateng-solid-cloud-gateway/src/main/resources/application.yml#L32-L157,L225-L284` 的一手实证：

1. **`anonymous-only-paths` vs `exclude-paths` 严格区分（高危红线）**
   - `SaTokenGatewayFilter#L129-L144`：**分支 1 `anonymous-only-paths` 优先级最高**，清空会话鉴权属性、**完全跳过 `populateAuthHeaders`**（不提取也不透传请求偶然携带的 `satoken-admin` Header/Cookie），且自动注入内部 `Same-Token`（满足下游 `ateng.boot.satoken.same-token.global-check=true`，见 `deploy/nacos/ateng-solid-cloud-auth.yaml#L109`）。
   - `SaTokenGatewayFilter#L159-L172`：**分支 3 `exclude-paths` 虽免登录放行，但仍执行 `populateAuthHeaders`**！若第三方客户端或浏览器同源携带了管理端 `satoken-admin` 访问 `/oauth2/userinfo` 或 `/oauth2/token`，网关会向 `cloud-auth` 注入管理端 `X-User-Id` 与 `X-Tenant-Id`，极易引发权限混淆或租户上下文篡改。
   - **最终路径分流矩阵**：

| 网关路径 / 端点 | 路由目标 | 网关 Sa-Token 策略 | 加解密/签名排除 | CORS 策略与注意事项 |
| :--- | :--- | :--- | :--- | :--- |
| `/.well-known/openid-configuration`<br/>`/.well-known/jwks.json` | `lb://ateng-solid-cloud-auth` | **`anonymous-only-paths`** | 若开启 `crypto`/`sign`，必须配入 `exclude-paths` | 公开可读元数据：需放行跨 Origin `GET`（`Allow-Origin: *`, `Allow-Credentials: false`）。 |
| `/oauth2/token`<br/>`/oauth2/userinfo`<br/>`/oauth2/revoke`<br/>`/oauth2/logout` | `lb://ateng-solid-cloud-auth` | **`anonymous-only-paths`**（绝不进 `exclude-paths`） | 若开启 `crypto`/`sign`，必须配入 `exclude-paths`（标准 `x-www-form-urlencoded` 与 Bearer JSON 不能被网关加密拦截） | `/oauth2/userinfo` 携带标准 `Authorization: Bearer <at>`；`/oauth2/token` 与 `/revoke` 对接外部 SPA PKCE 时依赖动态 `CorsOriginProvider` 放行合法客户端 Origin。 |
| `GET /oauth2/authorize` | `lb://ateng-solid-cloud-auth` | **`anonymous-only-paths`**（浏览器顶层跳转无 Header 且非管理端受保护 API） | 配入 `crypto`/`sign` `exclude-paths` | 仅校对授权请求参数后签发 `auth_req_id` 并 `302` 重定向至 SPA 前端 `/sso/consent?auth_req_id=...`。 |
| `/admin/ext/sso-server/authorize/**` | `lb://ateng-solid-cloud-auth`（`order: -10`） | **默认 `/admin/**` 受保护**（校验 `satoken-admin` 并透传 `X-User-Id`、`X-Tenant-Id`） | 正常沿用管理端 `/admin/**` 规则 | 由管理端 SPA 携 `satoken-admin` 请求头调用完成自动/手动授权同意并拿回回调 URL。 |
| `/admin/ext/sso-server/**` | `lb://ateng-solid-cloud-system`（`order: 0`） | **默认 `/admin/**` 受保护** | 正常沿用管理端 `/admin/**` 规则 | 承接客户端、密钥、授权记录与个人已授权应用治理。 |

2. **`GatewaySecurityHeadersFilter` 与 `globalcors` 一手实证风险**
   - `ateng-solid-cloud-gateway/src/main/resources/application-dev.yml#L19-L41` 仅在 `globalcors` 对 `[/**]` 静态配置了管理端开发端口（`localhost:28000`）；`ateng-cloud-gateway` 全仓检索 `Cors` 仅有 `GatewaySecurityHeadersFilter` 中的出站头去重（保留首项 `ACCESS_CONTROL_ALLOW_ORIGIN`），**缺少类似 `ateng-boot-web` `DynamicCorsConfigurationSource` 的响应式动态路径+客户端 Origin 白名单过滤器**。
   - `GatewaySecurityHeadersFilter` 默认注入 `X-Frame-Options: SAMEORIGIN`（`AtengGatewaySecurityHeadersProperties.java#L24`），对于独立顶层跳转的授权同意页可防御点击劫持，但若未来有第三方嵌入 iframe 静默认证需求需显式受控放开；首期子集仅做顶层跳转，保持 `SAMEORIGIN` 为最优解。

---

## 4. `ateng-solid-auth` 登录 / P0 MFA 协同与单点登出接缝核查

### 4.1 令牌存储实证：`localStorage` 与浏览器授权重定向的桥接模式

- 检索 `ateng-solid-server` 全仓配置文件（`application.yml` / `ateng-solid-cloud-auth.yaml`）及前端 `ateng-solid-admin-web/src/utils/http.ts`、`ateng-solid-admin-web-vben/apps/web-solid/src/api/request.ts` 实证：
  - 管理端令牌头名称固定为 `satoken-admin`（`SolidConstants.java#L60-L62`，由 `LoginHelper.getStpLogic("admin")` 派生，见 `LoginHelper.java#L244-L246`），**前端仅保存在 `localStorage` 中并通过 Axios 请求头注入，浏览器顶层页面跳转 `GET /oauth2/authorize` 时完全不会自动携带 `satoken-admin`！**
- **由此推导与 P0 `ext-auth-mfa` 零侵入协同的认证闭环**：
  1. 第三方 RP 将浏览器重定向至 `GET /oauth2/authorize?client_id=...&redirect_uri=...&response_type=code&scope=openid...&state=...&nonce=...&code_challenge=...&code_challenge_method=S256`；
  2. `ext-sso-server-auth` 在未验证主会话前**先严格校验 `client_id` 与精确 `redirect_uri`（先防开放重定向）**，将已验证请求封存至 Redis 签发短时 `auth_req_id`，然后 `302` 重定向至配置的管理端前端地址 `{adminFrontendOrigin}/sso/consent?auth_req_id=...`；
  3. 前端未登录态由路由守卫跳转至 `/login?redirect=%2Fsso%2Fconsent%3Fauth_req_id%3D...`，用户可自由使用账密、OTP、社交登录并**无缝经过 `AuthService#login` 的 `MfaAuthChallengeEvaluator` 二阶段 TOTP/强制绑定挑战**（无需在 `ext-sso-server` 重复造轮子实现登录页和 MFA UI！）；
  4. 登录成功跳回 `/sso/consent?auth_req_id=...` 后，SPA 使用 `localStorage` 中的 `satoken-admin` 请求头调用 `GET /admin/ext/sso-server/authorize/inspect?authReqId=...`：若满足免确认条件或已记住授权，接口直接签发 `code` 返回 `redirectTo` 由前端重定向回 RP；否则渲染授权范围确认页，用户点击同意后 `POST /admin/ext/sso-server/authorize/confirm` 完成 `code` 签发并返回最终回调 URI。

### 4.2 登出 / 强退接缝与 UserInfo Claims 字段核查

1. **登出与强退协同缺口**
   - `ateng-solid/ateng-solid-server/ateng-solid-auth/src/main/java/io/github/atengk/solid/auth/service/AuthService.java#L348-L360` 中 `logout()` 仅调用 `LoginHelper.logout(SolidConstants.ADMIN_LOGIN_TYPE)` 并发布 `LogoutSuccess` 审计事件；`OnlineSessionService`（`.../OnlineSessionService.java`）强退在线会话时同样仅踢除 `satoken-admin`。
   - 目前缺少 **`AuthPostLogoutHook`（或 `AdminSessionRevokedEvent` 领域事件）**。若用户点击管理端“退出登录”或被管理员踢下线，已签发的 SSO `access_token` / `refresh_token` 需要协同吊销（并在支持 Back-Channel Logout 时异步通知 RP）。在 `ateng-solid-common` 新增轻量化登出钩子 SPI（仿 `AuthPostAuthenticateHook.java#L11-L20`）可在不反向依赖 `ext` 包的前提下让 `ext-sso-server-auth` 订阅主会话注销/强退动作。
2. **OIDC UserInfo / `id_token` Claims 来源核查**
   - `AdminProfileDTO`（`ateng-solid-system-api/.../dto/AdminProfileDTO.java#L22-L76`）仅携带 `userId`、`tenantId`、`tenantName`、`username`、`nickname`、`avatarUrl`，**不含 `email`、`phone`、`gender`、`roles`**；
   - `PersonalProfileDTO`（`.../dto/PersonalProfileDTO.java#L26-L100`）已包含解密后的 `email`、`phone`、`gender` 与 `roles`（通过 `RemoteUserService#getPersonalProfile` 读取）。不过其同时耦合岗位/部门联查；建议按需复用 `getPersonalProfile`（或新增轻量 `getOidcClaims` 仅在授权 `email`/`phone` scope 时按需触发解密），并严格保证 `id_token.sub` 与 `/oauth2/userinfo` 返回的 `sub` 恒等。

---

## 5. `ateng-ui` 与双轨管理端一手源码核查

### 5.1 双轨管理端 1:1 对称架构与现网守卫阻断实证

1. **路由守卫两大阻塞（一手代码实证）**
   - **阻塞一（`admin-web` 抹除登录前扩展 `redirect`）**：`ateng-solid/ateng-solid-admin-web/src/router/guards.ts#L101-L115` 中 `resolveAuthenticatedRedirectTarget` 仅在 `STATIC_BUSINESS_PATHS.has(pathname) || permissionStore.hasMenuPath(pathname)` 时保留 `redirect`，否则强制回落 `/dashboard`。由于 `ext-sso-server` 独立于侧边栏菜单注册 `/sso/consent`（采用类似 `ext-screen` `protectedRoutes` 方式，见 `ext-screen/index.ts#L13-L36`），未加适配时，用户从 `/login?redirect=/sso/consent?...` 登录成功后 **会直接丢失授权参数并错误跳往 `/dashboard`**！
   - **阻塞二（双轨“零菜单企业员工”被锁死在 `/403`）**：企业统一身份源场景下，大量普通员工仅用于 SSO 登录第三方应用，在管理后台没有配置任何管理菜单（`hasAccessibleMenus === false`）。实测：
     - `ateng-solid-admin-web/src/router/guards.ts#L237-L242`：若 `!permissionStore.hasAccessibleMenus && Boolean(to.meta.extensionId) && !to.meta.extensionPublic`，直接重定向 `/403`；
     - `ateng-solid-admin-web-vben/apps/web-solid/src/router/guard.ts#L118-L128,L167-L171`：更严格，只要 `!authStore.hasAccessibleMenus`，任何非 `ignoreAccess` 路由（含 `protectedRoutes` 与 `/profile`）均直接强退 `/403`！
   - **解决路径**：两套前端的扩展描述符元数据（`SolidModuleDescriptor`）与守卫需支持显式标记（如 `allowZeroMenuAuth: true`），在“持有有效 `satoken-admin` 且命中带该标记的独立认证路由（如 `/sso/consent`）”时豁免零菜单 `/403` 拦截，并同步让 `resolveAuthenticatedRedirectTarget` 放行已注册的合规扩展路由。

2. **Vite 开发代理与前缀错开**
   - `ateng-solid-admin-web/vite.config.ts#L120-L146` 与 `ateng-solid-admin-web-vben/apps/web-solid/vite.config.ts#L30-L120` 均通过 `// === EXT:*_PROXY:START/END ===` 托管转发。
   - **前缀错开技巧**：协议级路径（`/.well-known`、`/oauth2`）配入 `vite.config.ts` 代理至网关（`28100`）或单体（`28080`）；而前端授权确认 SPA 页固定使用 `/sso/consent`（不与 `/oauth2/**` 代理冲突），避免刷新 SPA 页面被 Vite 反向代理转发给后端报错。

3. **双轨管理台 1:1 业务页面与复用盘点**
   - **`src/modules/ext-sso-server/index.ts`**：双轨一致注册 `protectedRoutes`（`/sso/consent`，全屏独立卡片无主布局）、`profile-tab`（“已授权应用”，允许个人查看与撤销第三方应用授权）、以及由 `sys_menu` `58000` 自动挂载的后台治理主页面 `views/index.vue`。
   - **可复用现网模式**：管理台客户端密钥创建与轮换可直接对齐 `ateng-solid-admin-web/src/modules/ext-open-platform/components/OpenSecretOnceDialog.vue#L1-L90` 的一次性明文弹窗与内存关闭清零范式；JWKS 与 Discovery JSON 只读展示可直接复用 `@atengk/element-plus` 的 `AtengCodeView`（`ateng-ui/packages/element-plus/src/components/code-view/index.ts#L1-L15`）。

### 5.2 `ateng-ui` 底座能力盘点

- `ateng-ui/packages/core/src/routing/router.ts#L1-L100` 仅提供网关路由匹配，**无通用安全站内重定向清洗原语**，导致 `admin-web` (`guards.ts#L47-L84`) 与 `admin-web-vben` (`redirect.ts#L52-L90`) 各自重复维护了几乎完全相同的 `sanitizeRedirectTarget` 实现。
- `ateng-ui/packages/core/src/auth/auth-manager.ts#L1-L90` 与 `.../security/` 仅封装 Token 存储及接口加签/RSA-AES 报文加密，**无标准浏览器 WebCrypto PKCE 生成原语**（供前端调试工具或后续 `portal-web`/SPAs 对接 OIDC IdP 复用）。

---

## 6. 三大底座（`ateng-boot` / `ateng-cloud` / `ateng-ui`）缺口清单

> 编号严格顺延 `docs/specs/foundation-enhancements-checklist.md` 既有最新编号（`[B61]` / `[C18]` / `[U30]`），所有底座增强严禁植入任何 `ateng-solid` 专属约定。

### 6.1 建议新建底座模块（仅 1 项）

| 编号 | 归属底座 | 新建模块名称 | 核心通用能力边界（零上层业务绑定） | 建议错误码号段 |
| :--- | :--- | :--- | :--- | :--- |
| **`[B62]`** | `ateng-boot` | **`ateng-boot-oauth2-server`** | 纯 OAuth 2.0 / OIDC 1.0 Core 通用授权服务器 Starter：① 授权码流 + 强制/可选 PKCE `S256`、`Refresh Token` 一次一密轮换与 Reuse Detection 家族吊销（含 Scope 只缩不扩）、`Client Credentials`；② OIDC Discovery `/.well-known/openid-configuration`、`/.well-known/jwks.json` 多密钥宽限轮换、纯 JDK `RS256` `id_token`（含 `kid`/`nonce`/`auth_time`）与 `/oauth2/userinfo`；③ 精确零通配 `redirect_uri` 比对、RFC 7009 `/oauth2/revoke`、标准 RFC HTTP 400/401 错误映射与 `Cache-Control: no-store`；④ 解耦 `OAuth2ClientLoader`（含远端 `verifyClientSecret`）、`OAuth2JwsSigner`、`OAuth2UserClaimsProvider`、`OAuth2TokenStore` / `OAuth2ConsentStore` SPI。 | `65001~65999` |

### 6.2 现有底座模块通用增强

| 编号 | 归属底座 | 目标模块 | 通用增强内容与一手缺口依据 |
| :--- | :--- | :--- | :--- |
| **`[B63]`** | `ateng-boot` | **`ateng-boot-satoken`** | `SaTokenExceptionHandler`（`#L32-L135`）增加路径排除或专用异常处理豁免策略，防止全局 `@RestControllerAdvice` 误劫持 OAuth2/OIDC 协议端点将 RFC 标准 HTTP 400/401 覆写为 HTTP 200 `Result.fail`；同步完善 `AtengSaTokenInterceptor` 与多账号自动路由对匿名协议端点的正交协同文档与单测。 |
| **`[B64]`** | `ateng-boot` | **`ateng-boot-core`**（轻量可选） | `RsaUtil`（`#L33-L220`）增补标准 JWK 公开参数导出与 RFC 7638 JWK SHA-256 Thumbprint（`kid`）计算工具方法（从 `RSAPublicKey` 提取无符号大端序 Base64URL `n` 与 `e`），消除 `ateng-boot-oauth2-server` 重复实现。 |
| **`[C19]`** | `ateng-cloud` | **`ateng-cloud-gateway`** | 新增响应式 **动态路径级 CORS 来源校验 SPI**（如 `ReactiveCorsOriginProvider` + `DynamicReactiveCorsFilter`/配置源，对齐 `ateng-boot-web` `DynamicCorsConfigurationSource`），解决当前仅支持静态 YAML `globalcors` 无法按已注册第三方客户端 Origin 动态放行 `/oauth2/token`、`/oauth2/userinfo`、`/oauth2/revoke` 跨域请求，以及公开只读放行 `/.well-known/**` 的缺口。 |
| **`[C20]`** | `ateng-cloud` | **`ateng-cloud-gateway`** | 在网关安全属性文档及 `GatewayPanoramaEndpoint` 诊断视图明确 `anonymous-only-paths` 与 `exclude-paths` 对外部协议端点的语义隔离规范；核查并增强 `GatewayCryptoFilter` / `GatewaySignGuardFilter` 对开放标准协议（如 `application/x-www-form-urlencoded` 端点）按 `exclude-paths` 跳过后零污染。 |
| **`[U31]`** | `ateng-ui` | **`@atengk/core`** | 在 `routing/` 与 `auth/` 或 `security/` 中下沉两项通用前端原语：① 站内安全重定向白名单校验函数 `sanitizeRedirectTarget`（消除自研端与 VBen 端重复代码）；② 浏览器原生 WebCrypto OAuth2 PKCE 辅助工具（`generateCodeVerifier`、`deriveS256CodeChallenge`、`generateOAuthState`）。 |
| **`[U32]`** | `ateng-ui` | **`@atengk/element-plus` / `@atengk/vue`**（可选） | 沉淀通用化的一次性明文凭据安全回显与剪贴板定时清理组件/Hook（抽象 `ext-open-platform` `OpenSecretOnceDialog` 与 `copyPlainText` 模式），统一服务开放平台密钥、MFA 恢复码与 SSO `client_secret` 展示。 |

*(注：`ateng-cloud` 与 `ateng-ui` 均无需新建独立子包；`ateng-solid-common` 与 `ateng-solid-auth` 需同步补充登出/强退后置协同 SPI 属上层项目自身改造。)*

---

## 7. 留待下游 Grilling 拍板的关键决策点

1. **Q1（`ateng-boot-oauth2-server` 内核路线）**：新建 `ateng-boot-oauth2-server` 时，采用 **方案 A（推荐）：纯 JDK 21 + Redis 自研轻量 RFC 6749/7636/7009 & OIDC 1.0 协议引擎（仅轻量协同 `ateng-boot-satoken` 识别会话）**，还是 **方案 B：引入 `sa-token-oauth2` 并强行替换全部 SPI（`SaOAuth2Strategy` / `OidcScopeHandler` / `SaOAuth2Template` / `SaOAuth2ServerProcessor` / `SaOAuth2DataGenerate` / `CodeModel`）**？
   - *实证提示*：`sa-token-oauth2` 原生缺 PKCE、HS256 硬编码、非标参数名、不作废旧 RT 等问题导致方案 B 几乎要架空原插件 80% 内部类，且模型扩展受限于原插件字段定义。
2. **Q2（浏览器 `/oauth2/authorize` 会话桥接方式）**：鉴于 `satoken-admin` 纯存 `localStorage`，推荐采用 **方案 A：`/oauth2/authorize` 校验请求参数并换发短时 `auth_req_id` 后 `302` 跳转 SPA `/sso/consent?auth_req_id=...`（前端带 `satoken-admin` Header 探查并提交同意，天然复用 `/login` 与 P0 MFA）**，还是 **方案 B：新增后端 `HttpOnly SameSite=Lax` IdP SSO Cookie 会话体系**？
3. **Q3（企业“零菜单”纯 SSO 员工访问授权同意页的守卫豁免）**：是否允许企业员工在**未分配任何管理端菜单（`hasAccessibleMenus === false`）**时成功登录并访问 `/sso/consent`（及可选个人中心“已授权应用”管理）？若允许，需拍板双轨路由守卫引入 `meta.allowZeroMenuAuth` 并在“未携带有效 `auth_req_id` 访问无权限路由”时仍保持 `/403` 防呆锁闭。
4. **Q4（多租户下的 OIDC `issuer` 与客户端归属域）**：开启 SaaS 多租户时，采用 **单全局统一 `issuer`（如 `https://sso.example.com`，员工在登录页选择归属租户，签发的 `id_token` 携带 `tenant_id` / `tenant_code` Claim；`ext_sso_client` 按租户隔离或平台租户统一托管）**，还是 **按租户区分路径级 `issuer`（`/{tenantCode}/.well-known/openid-configuration`）**？以及 JWK 签名密钥是由平台全局托管（`tenant_id = 0`）还是允许各租户独立轮换？
5. **Q5（`client_secret` 存储、轮换与回显策略）**：对齐 `ext-open-platform` 采用 **一次一密不可复查（仅存慢哈希或不可逆摘要 + 支持副密钥宽限期平滑轮换，创建/轮换弹窗一次性展示）**，还是采用可逆 `@FieldEncrypt` 密文允许管理员查看（注：`ateng-solid` 生产安全高敏基准倾向“不可查看、仅可轮换”）？
6. **Q6（`id_token` / `/oauth2/userinfo` 用户标识 `sub` 与敏感字段裁剪）**：
   - `sub` 稳定标识采用全局自增/雪花 `userId` 字符串（跨租户唯一，但需确保跨应用/跨租户一致性）还是 `tenantId:userId` 复合串，抑或提供按客户端开关的 Pairwise / Tenant-Scoped `sub`？
   - `email` / `phone` Scope 申请时，是否默认需经过用户授权同意才通过 `RemoteUserService#getPersonalProfile`（或专用 `OidcClaims` 远程接口）下发真明文，默认未授 `email`/`phone` scope 时严格不输出？
7. **Q7（单点登出范围）**：首期仅做 **RP-Initiated Logout（`/oauth2/logout` 注销 IdP 当前会话 + 精确匹配客户端 `post_logout_redirect_uri` 回跳）+ IdP 登出/强退自动联动吊销该会话签发的全部 OAuth2 Token**，还是首期同步交付 **OIDC Back-Channel Logout（服务端异步带重试签名推送 `logout_token` POST 至各客户端回调）**？
8. **Q8（外部 SPA Public Client 跨域策略）**：`/.well-known/*` 对全网公开放行 GET；对于 `/oauth2/token`、`/oauth2/userinfo`、`/oauth2/revoke`，是否通过 `[C19]` 网关动态 CORS SPI 按客户端配置的 `allowedOrigins` 白名单放行外部 SPA 跨域调用，或首期强制浏览器外部应用采用 BFF 后端代理换码？
