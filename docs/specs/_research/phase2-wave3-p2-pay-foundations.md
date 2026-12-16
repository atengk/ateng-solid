# Phase 2 Wave 3 · P2-4 统一商业支付中心 (`ext-pay`) 一手源码调研报告

- **调研基准日**：`2026-12-16`
- **对应议题**：`ateng-solid` #274（`ext-pay` 统一商业支付中心）
- **核查仓库基线**：
  - `ateng-boot`：`dev` @ `af4e1993`（`ateng-boot/pom.xml#L9` 父版本 `1.2.1`；`ateng-solid-server/pom.xml#L62` 消费 `1.2.2-SNAPSHOT`）
  - `ateng-cloud`：`dev` @ `89db00e`（`ateng-solid-server/pom.xml#L63` 消费 `1.1.2-SNAPSHOT`）
  - `ateng-ui`：`dev` @ `239f49c`
  - `ateng-solid`：`dev` @ `0007ccb`
  - `ateng-solid-server`：`dev` @ `bb8988d`
  - `ateng-solid-admin-web`：`dev` @ `7ed92a3`
  - `ateng-solid-admin-web-vben`：`dev` @ `a83976e`
- **号段接续基准**：
  - `ateng-boot` 错误码：`68001 ~ 68999` 空闲（`ateng-boot-pay` 既有错码占用 `58001 ~ 58013`）
  - `ateng-solid` 业务错误码：`123000 ~ 126999` 空闲
  - `sys_menu` 种子主键：`62000 ~ 65999` 空闲
  - Flyway 扩展迁移顺位：`220+` 空闲（现有最高为 `ext-sso-server-storage` 的 `DEFAULT_MODULE_ORDER + 110 = 210`）
  - 增强清单编号接续：`[B73+]` / `[C22+]` / `[U38+]`
- **已确认范围边界**：
  - **范围内**：多租户支付商户/渠道加密托管（微信支付 v3 + 支付宝 + 零密钥离线/E2E 联调用 `MOCK` 模拟通道）+ 统一支付单/退款单台账与幂等状态机 + 无鉴权回调多租户防伪路由（`/public/ext/pay/notify/**`）+ 日终账单对账与差异台账 + 面向远期 `mp`/`app`/`biz-*` 的 `common` 支付 SPI + 管理台沙箱模拟收银测试。
  - **明确裁出**：电商商品/购物车/业务订单、用户钱包/账户记账、商家转账到零钱（`PayTransferService`）、多方分账（`ProfitSharingService`）及 Stripe/银联等海外/其他渠道。

---

## 核心调研结论摘要

1. **`ateng-boot-pay` 已就绪单通道 SDK 封装与对账解析引擎，但原生按“启动期静态多商户”设计，直接用于多租户 DB 托管存在 5 项阻塞缺口**：
   - `NamedMerchantRegistry` 仅支持启动期 YAML 装载与动态覆盖写，缺乏缓存未命中懒加载 SPI（如 `PayMerchantConfigProvider`）、注销/精准驱逐及跨节点失效机制；且未命中租户商户时会**静默回退到全局 `defaultWechatMerchant` / `defaultAlipayApp`**，在多租户下存在资金串户高危隐患。
   - `WechatPayTemplate`、`AlipayTemplate` 与 `WechatAutoCertificateManager` 的内部客户端/任务缓存均以 `mchId` 或 `appId` 单键永久驻留，缺少按商户配置键/租户粒度精准驱逐与证书下载任务热重建闭环。
   - `PayCallbackHandler` 防重锁键为 `WECHAT_PAY:<outTradeNo>` / `ALIPAY:<outTradeNo>`，未拼接商户或租户维度；内置 `PayWebhookController` 缺少 `@Anonymous` 注解且开放无 `merchantId` 兜底路径，必须关闭底座内置控制器并由 `ext-pay` 自建防伪路由接管。
   - `PayChannel` 与 `PayTemplate` 为封闭枚举/分支，尚不支持 `MOCK` 离线联调通道，首期需由 `ext-pay` 在应用适配层拦截分流（或待底座增补策略 SPI）。
   - `CurrencyUtil.validateAmount` 未先调用 `stripTrailingZeros()` 即校验 `scale() > 2`（与同模块 `PayTemplate` 行为不一致），而 `PayBillParser` 的 GZIP/ZIP 魔数识别与 `O(1)` 内存流式对账单解析能力可直接复用。
2. **`ateng-cloud-gateway` 与 Servlet 安全过滤器可实现原始回调字节零修改透传，但必须同步配置四处白名单围栏**：
   - 网关侧将 `/public/ext/pay/notify/**` 纳入 `anonymous-only-paths`（C14）可清洗伪造内部头并保留 `Wechatpay-*` 验签头；但若下游开启传输层加密或签名防刷，必须在网关基线显式同步写入 `ateng.cloud.gateway.crypto.exclude-paths` 与 `ateng.cloud.gateway.sign.exclude-paths`，才能保证 `NettyRoutingFilter` 字节级原样透传而不触发 `400` 拦截。
   - 下游 Servlet 侧 `XssFilter` 在开启态会对 `application/x-www-form-urlencoded` 表单参数（支付宝回调核心载体）执行 HTML 实体转义且可清洗未豁免请求头，因此必须将 `/public/ext/pay/notify/**` 加入 `ateng.boot.web.xss.exclude-urls`。
3. **`ateng-ui` 与脚手架裁剪清单存在共享资产归属错配风险**：
   - 自研前端 `admin-web` 仅由 `auth-mfa` 独占声明了 `@atengk/barcode-vue` 依赖，尚未纳入 `scripts/customize/extensions-manifest.mjs` 的 `SHARED_FOUNDATION_ASSETS` 引用计数体系，且现有共享资产契约尚不支持前端 npm 依赖字段；VBen 前端 `admin-web-vben` 则直接内置 `antdv-next` `QRCode`，无需引入 `@atengk/barcode-vue`。
4. **`ateng-solid-server` 归口 `cloud-system` 与 `common` SPI 零耦合路线可完全成立**：
   - `ext-pay` 作为单扩展模块直接装配至 `ateng-solid-bootstrap` 与 `ateng-solid-cloud-system`（不新增独立 `-api` 模块时，不触发 `CloudSystemArchitectureGuardTest` `@DubboService` 1:1 校验），`ateng-solid-common` 新增纯契约 `PayGatewayService` SPI 与 `NoopPayGatewayService` 兜底即可面向未来 `mp`/`app`/`biz-*` 模块提供收单、退款、查单、关单与领域事件复用；日终对账直接采用 `@Scheduled` + 可选 Redis 分布式锁 + `TenantContextHolder` 遍历，与 `ext-job-local` 保持物理零耦合。

---

## 一、`ateng-boot-pay` 与底座安全链路深度核查

> 模块位置：`ateng-boot/ateng-boot-pay`；`ateng-boot/pom.xml#L60` 与 `ateng-boot/ateng-boot-bom/pom.xml#L130-L134, L257-L265` 已正式纳管 `ateng-boot-pay`（`wechatpay-java` `0.2.17`、`alipay-sdk-java` `4.40.1044.ALL`），但 `ateng-solid-server` 全仓 `pom.xml` 当前均未引入该依赖。

### 1.1 自动装配开关与多租户注册表 (`NamedMerchantRegistry`)

| 核查点 | 一手源码事实 | 对 `ext-pay` 的影响与风险评级 |
| :--- | :--- | :--- |
| 默认自动装配策略 | `ateng-boot/ateng-boot-pay/src/main/java/io/github/atengk/boot/pay/autoconfigure/AtengPayAutoConfiguration.java#L49` 使用 `@ConditionalOnProperty(prefix = "ateng.boot.pay", name = "enabled", havingValue = "true", matchIfMissing = true)`；微信模板 `#L80`、支付宝模板 `#L104` 与回调控制器 `#L213` 亦均为 `matchIfMissing = true`。 | **高**：引入 `ateng-boot-pay` 后即使 `ateng.solid.ext.pay.enabled=false` 也会默认创建回调端点与模板 Bean，必须通过 `EnvironmentPostProcessor` 默认关闭底座，并在开启态强制关闭内置 `callback.enabled` 及裁出的 `transfer`/`profit-sharing` 特性。 |
| 启动期静态装配 vs 运行期动态注册 | `ateng-boot/ateng-boot-pay/src/main/java/io/github/atengk/boot/pay/core/merchant/NamedMerchantRegistry.java#L38-L133`：构造期 `initFromProperties()` 从 YAML 写入 `wechatMerchantMap` 与 `alipayAppMap`；运行期仅提供 `registerWechatMerchant` / `registerAlipayApp` (`#L109-L133`)。 | **严重阻塞**：**无 `unregister`/`evict` 方法**，**无缓存未命中动态加载 SPI（如 `PayMerchantConfigProvider`）**，亦**无 Redis Pub/Sub 集群缓存失效**。无法直接按“DB 按需懒加载 + 编辑/停用热驱逐”模式服务多集群节点。 |
| 上下文级联与静默默认回退 | `NamedMerchantRegistry.resolveWechatMerchant` (`#L173-L203`) 与 `resolveAlipayApp` (`#L217-L247`)：1. 显式 key；2. `PayContextHolder.getMerchantId()`/`getAppId()`（`PayContextHolder.java#L68-L74` 未设置时自动回退读取 `TenantContextHolder.getTenantId()`）；3. 仍未命中则回退 `defaultWechatMerchant` / `defaultAlipayApp` (`#L196-L199, L240-L243`)。 | **严重越权隐患**：若租户 B 尚未配置商户或刚停用商户，而注册表中存在平台/其他默认商户，不传显式键或仅依赖 `TenantContextHolder` 将导致**静默回退到默认商户**，引发跨租户收款串账。 |
| 异步上下文穿透 | `ateng-boot/ateng-boot-core/src/main/java/io/github/atengk/boot/core/context/AsyncContextSnapshotProvider.java#L11-L42` 定义异步快照扩展 SPI；`ateng-boot-pay` 尚未实现 `PayContextHolder` 快照提供者。 | **中**：业务层异步线程调用底层前若依赖 `PayContextHolder` 绑定上下文，须注意显式传递显式商户键或在任务内局部 `try/finally` 绑定清理。 |

### 1.2 模板与证书客户端缓存一致性 (`WechatPayTemplate` / `AlipayTemplate` / `WechatAutoCertificateManager`)

1. **`WechatPayTemplate` 客户端缓存不可驱逐**：
   - `ateng-boot/ateng-boot-pay/src/main/java/io/github/atengk/boot/pay/core/WechatPayTemplate.java#L160` 维护 `holderCache = new ConcurrentHashMap<>()`；`getServiceHolder` (`#L3192-L3198`) 仅以 `props.getMchId()` 为键执行 `computeIfAbsent`。
   - 除 `setCustomHttpClient` (`#L296-L299`) 会清空全缓存外，**无任何公开 `clearClientCache()` 或按 key/mchId 定向驱逐方法**；若商户更换私钥、`apiV3Key`、平台公钥或证书序列号，旧 SDK 客户端长期驻留不刷新。
2. **`WechatAutoCertificateManager` 下载任务闭包锁定旧密钥**：
   - `ateng-boot/ateng-boot-pay/src/main/java/io/github/atengk/boot/pay/core/certificate/WechatAutoCertificateManager.java#L173-L225`：`registerMerchantIfReady` 一旦检测到 `downloadTaskMap.containsKey(merchantId)` (`#L180`) 即早退跳过，且定时下载线程闭包直接捕获了注册瞬间的 `serialNumber`、`apiV3Key`、`keySource` (`#L183-L223`)。
   - 虽具备 `unregisterMerchant(String merchantId)` (`#L291-L298`)，但未与 `NamedMerchantRegistry` 或客户端缓存联动；多租户共用同商户号测试或轮换密钥时必须先强制 `unregisterMerchant` 并同步驱动多节点失效。
3. **`AlipayTemplate` 客户端缓存仅支持全量清理**：
   - `ateng-boot/ateng-boot-pay/src/main/java/io/github/atengk/boot/pay/core/AlipayTemplate.java#L87, L1834-L1836, L1854-L1857`：`holderCache` 同样以 `properties.getAppId()`（缺失默认 `"default"`）为键，仅提供全清方法 `clearClientCache()` (`#L1834-L1836`)，缺乏单应用定向驱逐 `evictApp(...)`。

### 1.3 数据库解密后纯字符串密钥与证书加载 (`PayKeyLoader`)

- **可用基础**：`ateng-boot/ateng-boot-pay/src/main/java/io/github/atengk/boot/pay/util/PayKeyLoader.java#L81-L156` 在非 `PayCertificateProvider`、`classpath:`、`file:` 分支下，自动识别包含 `-----BEGIN` / `\n` / `\r` 的 PEM 文本块 (`#L139-L142`) 及纯文本/Base64 (`#L155`)。结合属性类：
  - 微信 (`WechatMerchantProperties.java#L48, L63, L104-L112, L80-L88`)：`privateKeyPem`（私钥 PEM）、`wechatPayPublicKey`（平台公钥 PEM）。
  - 支付宝 (`AlipayAppProperties.java#L26, L36, L46-L56` 与 `AlipayTemplate.java#L1885-L1895`)：`privateKey`、`alipayPublicKey`，以及证书模式 `appCertPath`/`alipayCertPath`/`alipayRootCertPath`（均经 `PayKeyLoader.loadString` 读取，因此**实际可传入解密后的完整 PEM 证书内容字符串**）。
- **需前置防御的三项边界限制**：
  1. **PKCS#1 私钥不兼容**：`PayKeyLoader.loadPrivateKey` (`#L197-L210`) 固定使用 `PKCS8EncodedKeySpec` (`#L202`)；尽管 `cleanPrivateKeyPem` (`#L364-L365`) 剥离了 `-----BEGIN RSA PRIVATE KEY-----` 标头，若管理员粘贴传统 PKCS#1 私钥仍会抛出 `InvalidKeySpecException` (`#L207-L208`)。管理台入库校验须强制检测/要求 PKCS#8 私钥。
  2. **支付宝证书回调验签对证书格式严格要求**：`PayCallbackHandler.java#L827-L834` 在 `certMode = true` 时直接调用 `PayKeyLoader.loadCertificate(app.getAlipayCertPath())` (`PayKeyLoader.java#L328-L338`)，由 `CertificateFactory.getInstance("X.509")` 解析；该方式要求字符串必须为完整 X.509 PEM（含 `-----BEGIN CERTIFICATE-----` / `-----END CERTIFICATE-----`）或原始 DER 字节，不支持无标头的单行 Base64 字符串。
  3. **静态公钥缓存无精准失效接口**：`PayKeyLoader.PUBLIC_KEY_CACHE` (`#L51, L277-L295`) 上限 1024，缓存键为原始 `locationOrContent`，满容前不主动驱逐；若借助 `PayCertificateProvider` 按逻辑 ID 加载公钥并在热更新时轮换内容，必须显式调用 `PayKeyLoader.clearPublicKeyCache()` (`#L307-L309`)。

### 1.4 异步回调路线、多租户路由防伪与防重锁 (`PayWebhookController` / `PayCallbackHandler`)

| 核查点 | 一手源码事实 | 安全隐患与落地结论 |
| :--- | :--- | :--- |
| 底座控制器路径与鉴权标注 | `ateng-boot/ateng-boot-pay/src/main/java/io/github/atengk/boot/pay/controller/PayWebhookController.java#L27-L83`：映射 `${ateng.boot.pay.callback.path-prefix:/ateng-pay/callback}` 下 `/{channel}/{merchantId}`、`/{channel}`、`/{channel}/{merchantId}/refund`、`/{channel}/refund` 四类路径；**未标注 `@Anonymous`**。 | 触发 `ArchitectureGuardTest` 规则 13（`#L401-L405`）；无参数路径默认映射 `DEFAULT_KEY = "default"` (`#L58-L65`) 会打破多租户路由边界。 |
| `PayCallbackHandler` 锁键未隔离租户 | `ateng-boot/ateng-boot-pay/src/main/java/io/github/atengk/boot/pay/core/callback/PayCallbackHandler.java#L152, L245, L266, L680, L727, L748`：统一采用 `WECHAT_PAY:<outTradeNo>` / `ALIPAY:<outTradeNo>` / `WECHAT_PAY:CLOSED:<outTradeNo>` 作为 `PayLockManager` 锁键。 | **跨租户锁碰撞**：若不同租户各自系统生成撞号 `outTradeNo`，回调处理将相互竞争锁导致短暂拒收或误拦截；`ext-pay` 建议统一签发全局唯一平台交易单号作为出站 `outTradeNo`。 |
| `PayCallbackHandler` 监听回调无租户上下文 | `PayCallbackHandler.java#L358, L1005-L1034`：将 `merchantKeyOrId` 原样传给 `NamedMerchantRegistry`，随后同步遍历调用全部 `PayCallbackListener` Bean，**全程未维护 `TenantContextHolder`**。 | **多租户防伪方案**：关闭底座控制器（`ateng.boot.pay.callback.enabled=false`），由 `ext-pay` 自建 `@Anonymous` 控制器接收 `POST /public/ext/pay/notify/{channel}/{merchantCode}`（携带租户+商户唯一路径码或随机防猜码），先行校验商户与所属租户有效性（停用租户/停用商户直接拒绝）并激活对应 `TenantContextHolder` + 动态装载商户至临时/命名注册键 `extpay:t{tenantId}:{merchantCode}`，再委托 `PayCallbackHandler` 执行官方签名验证与 AES-GCM 解密。 |

### 1.5 `MOCK` 模拟通道、`CurrencyUtil` 精度与 `PayBillParser` 对账能力

- **`MOCK` 通道缺失**：`PayChannel` (`ateng-boot/ateng-boot-pay/src/main/java/io/github/atengk/boot/pay/enums/PayChannel.java#L14-L25`) 仅包含 `WECHAT_PAY` 与 `ALIPAY`；`PayTemplate` (`ateng-boot/ateng-boot-pay/src/main/java/io/github/atengk/boot/pay/core/PayTemplate.java#L95-L174`) 内部采用封闭 `switch (channel)` 分发，无法插件化扩展 `MOCK` 渠道。**`ext-pay` 首期应于应用网关服务层优先识别 `MOCK` 通道并分发至内置 `MockPayChannelExecutor`（零外部网络依赖、生成沙箱伪二维码 `payOrderNo`、管理台一键模拟回调闭环）**；同时建议在 `ateng-boot-pay` 后续增强通道 SPI，解除硬编码耦合。
- **`CurrencyUtil` 与 `contracts.md` 对齐偏差**：`ateng-boot/ateng-boot-pay/src/main/java/io/github/atengk/boot/pay/util/CurrencyUtil.java#L109-L119` 直接判断 `amount.scale() > 2` 抛错 (`#L116`)，未先做 `stripTrailingZeros()`（对比 `PayTemplate.java#L846` 已先 `stripTrailingZeros()`），导致数值合法但尾随零多余的 `BigDecimal`（如 `10.500`）在调用 `CurrencyUtil.yuanToFen` 时抛出 `PAY_AMOUNT_INVALID` (58005)。`ext-pay` 在边界入参归一化阶段须显式先执行 `amount.stripTrailingZeros()` 再以 `HALF_UP` 校验/缩放至 2 位小数，对齐 `docs/agents/contracts.md` `BigDecimal` 与 `WebProperties.JacksonProperties#L84` (`writeBigDecimalAsPlain = true`) 契约。
- **可无改造复用的对账单流式解析引擎**：`PayBillParser` (`ateng-boot/ateng-boot-pay/src/main/java/io/github/atengk/boot/pay/core/bill/PayBillParser.java#L23-L98`) 支持魔数探测自动内存解压（GZIP 微信 / ZIP 支付宝 / 裸 CSV）、UTF-8/GBK 自动识别及 `Consumer<PayBillEntry>` `O(1)` 内存流式消费回调，可直接承载 `ext-pay` 日终自动对账核心流水逐行比对，避免 OOM。

---

## 二、`ateng-cloud` 网关零改写透传、匿名防伪与防刷核查

> 核查模块：`ateng-cloud/ateng-cloud-gateway` 与 `ateng-solid-server/ateng-solid-cloud/ateng-solid-cloud-gateway`。

### 2.1 过滤器链执行顺序与匿名请求头保护

`GatewayConstants` (`ateng-cloud/ateng-cloud-gateway/src/main/java/io/github/atengk/cloud/gateway/constant/GatewayConstants.java#L241-L311`) 严格锁定过滤器执行顺序：

1. `ORDER_PATH_VALIDATION (+1)` -> `ORDER_TRACE (+2)` -> `ORDER_HEADER_SANITIZE (+3)` -> `ORDER_CLIENT_IP (+4)` -> `ORDER_IP_FILTER (+5)` -> `ORDER_OPENAPI_GUARD (+6)` -> `ORDER_DYNAMIC_CORS (+7)`
2. `ORDER_SIGN_GUARD (-101)` -> `ORDER_SA_TOKEN (-100)` -> `ORDER_CRYPTO (-95)` -> `ORDER_TENANT (-90)` -> `ORDER_RATE_LIMIT_RESPONSE (-20)` -> `ORDER_ACCESS_LOG (LOWEST)`

关键链路表现如下：

- **纯匿名放行 (`C14`)**：将 `/public/ext/pay/notify/**` 加入 `ateng.cloud.gateway.security.anonymous-only-paths`（参照 `ateng-solid-server/ateng-solid-cloud/ateng-solid-cloud-gateway/src/main/resources/application.yml#L311-L322`），`SaTokenGatewayFilter` (`ateng-cloud/ateng-cloud-gateway/src/main/java/io/github/atengk/cloud/gateway/filter/SaTokenGatewayFilter.java#L129-L144`) 会主动丢弃任何携带的认证上下文属性、跳过 `populateAuthHeaders`、仅注入内部微服务防直连的 `Same-Token`。
- **伪造内部头清洗与 `Wechatpay-*` 零丢失**：`GatewayHeaderSanitizeFilter` 搭配 `ateng.cloud.gateway.tenant.allow-header: false` (`ateng-solid-cloud-gateway/src/main/resources/application.yml#L340`、`GatewayTenantFilter.java#L88-L105`) 清除外部入站伪造的 `X-User-Id`、`X-Tenant-Id`、`X-Ignore-Tenant`、`Same-Token` 等内部受信任请求头，但**不会过滤或改写微信支付回调必备的 `Wechatpay-Signature`、`Wechatpay-Timestamp`、`Wechatpay-Nonce`、`Wechatpay-Serial` 请求头**。

### 2.2 原始请求体字节零修改透传验证（关键防雷区）

微信支付 v3 回调的 RSA-SHA256 验签与 AEAD-AES-256-GCM 解密均直接计算入站原始 HTTP Body 字节摘要，任何反序列化重编码、字符转义或信封拦截都将立即导致 `58001` 验签失败：

1. **`GatewayCryptoFilter` 与 `GatewaySignGuardFilter` 隐性拦截风险**：
   - `GatewayCryptoFilter` (`ateng-cloud/ateng-cloud-gateway/src/main/java/io/github/atengk/cloud/gateway/filter/GatewayCryptoFilter.java#L117-L119, L276-L286`) 与 `GatewaySignGuardFilter` (`GatewaySignGuardFilter.java#L733-L752`) 默认 `enabled = false`；**但若下游应用启用传输加密或网关验签且 `include-paths` 留空，将默认拦截全站路径**（`GatewayCryptoFilter` 对缺信封头请求直接返回 `400 缺少请求加密信封标头`）。
   - 仅当请求明确命中 `exclude-paths` 绕行后，网关才完全不缓存/重编码 Request Body，由 `NettyRoutingFilter` 直接流式字节级原样透传给下游 `cloud-system`。因此必须在网关基线 YAML（参考 `application.yml#L327-L336` 与 `deploy/nacos/ateng-solid-cloud-gateway.yaml`）同步补充：
     - `ateng.cloud.gateway.crypto.exclude-paths: [..., /public/ext/pay/notify/**]`
     - `ateng.cloud.gateway.sign.exclude-paths: [..., /public/ext/pay/notify/**]`
2. **下游 `ateng-boot-web` `XssFilter` 对支付宝表单回调的破坏风险**：
   - 支付宝支付异步通知采用 `application/x-www-form-urlencoded` 表单 POST，`ContentCachingFilter` (`ateng-boot/ateng-boot-web/src/main/java/io/github/atengk/boot/web/filter/ContentCachingFilter.java#L76-L82`) 已显式跳过表单而不干扰参数解析。
   - 但若下游开启 `ateng.boot.web.xss.enabled=true`，`XssFilter` (`ateng-boot/ateng-boot-web/src/main/java/io/github/atengk/boot/web/xss/XssFilter.java#L76-L85`) 会通过 `XssHttpServletRequestWrapper` 对 `getParameterMap()` 参数执行 `HtmlUtils.htmlEscape` (`XssCleaner.java#L82`)，且若 `cleanHeaders=true`，`WebProperties.XssProperties.excludeHeaders` (`WebProperties.java#L749-L752`) **未豁免 `Wechatpay-*` 请求头**。**必须强制将 `/public/ext/pay/notify/**` 纳入 `ateng.boot.web.xss.exclude-urls`**（跳过请求包装并设置 `XSS_SKIP_ATTRIBUTE`）。

### 2.3 路由拆分、限流防刷与配置基线对齐

- **双路由拆分**：遵循 `CloudGatewayExtOpenPlatformContractTest` (`ateng-solid-cloud-gateway/src/test/java/.../CloudGatewayExtOpenPlatformContractTest.java#L38-L80`) 与 `CloudConfigTemplatesContractTest` (`#L110-L148`) 的三处同源约束（网关 `application.yml`、Nacos `ateng-solid-cloud-gateway.yaml`、动态路由 `deploy/nacos/gateway-routes.json`），需拆分为两项独立路由，均指向 `lb://ateng-solid-cloud-system`：
  - `solid-ext-pay-admin`：`Path=/admin/ext/pay/**`（走 `admin` 登录态校验）；
  - `solid-ext-pay-notify`：`Path=/public/ext/pay/notify/**`（走 `anonymous-only-paths` + `crypto/sign exclude-paths` + 网关 `RequestRateLimiter`）。
- **限流键选型**：网关 `ateng-cloud-gateway` 已内置 `ApiKeyResolver` (`ateng-cloud/ateng-cloud-gateway/src/main/java/io/github/atengk/cloud/gateway/ratelimit/ApiKeyResolver.java#L25-L39`)，按 `<Path>_<IP>` 构建限流键；因回调路径包含 `{channel}/{merchantCode}`，采用 `#{@apiKeyResolver}` 可精准把单租户/单渠道高频并发隔离在局部路径，避免影响其他商户正常收款通知，触发限流时经 `GatewayRateLimitResponseFilter` (`-20`) 转为 JSON `Result` 响应。注意配置合理突发额度，以免误拦截微信/支付宝平台集群的重试脉冲。

---

## 三、`ateng-ui` 与双轨管理端 (`admin-web` / `admin-web-vben`) 核查

### 3.1 二维码生成能力与脚手架共享资产引用计数缺口（重要发现）

| 维度 | `ateng-solid-admin-web`（自研端） | `ateng-solid-admin-web-vben`（VBen 端） |
| :--- | :--- | :--- |
| 当前二维码方案 | 依赖 `ateng-ui` 的 `@atengk/barcode-vue` (`ateng-solid-admin-web/package.json#L26`)；`MfaProfileTab.vue` (`#L24-L25, L529-L536`) 按独立子路径 `@atengk/barcode-vue/qrcode` 引入 `<AtengQRCode>`（物理剥离 `jsbarcode` 与 `html5-qrcode`，见 `ateng-ui/packages/barcode-vue/src/qrcode.ts#L1-L53`、`vite.config.ts#L25-L35`）。 | 直接消费 `antdv-next` 原生导出的 `<QRCode>` 组件（`ateng-solid-admin-web-vben/apps/web-solid/src/modules/ext-auth-mfa/components/MfaProfileTab.vue#L22, L564-L570`）；`package.json` **完全不依赖 `@atengk/barcode-vue`**。 |
| 扩展裁剪声明现状 | `scripts/customize/extensions-manifest.mjs#L800, L856-L861` 将 `@atengk/barcode-vue` 仅登记在 `auth-mfa.adminWeb.packageDependencies` 下，**未进入 `SHARED_FOUNDATION_ASSETS`**（`#L82-L188`）。 | 无额外 npm 包依赖冲突。 |
| 多扩展共用风险 | 若 `ext-pay` 管理台在沙箱扫码收银弹窗同样复用 `@atengk/barcode-vue/qrcode` 渲染 Native/Mock 付款码，当用户保留 `pay` 但物理裁剪 `auth-mfa` 时，裁剪脚本（`#L2687-L2713`）会从 `admin-web/package.json` **误删 `@atengk/barcode-vue`**，导致构建报错。 | 无裁剪依赖冲突。 |
| 演进修补方案 | **必须扩展 `scripts/customize/extensions-manifest.mjs` 的 `SharedFoundationAssetSpec` 契约**：为共享资产增加 `adminWebPackageDependencies` 与 `anchorsExclusionPatterns` 引用计数撤除能力，新增 `id: 'barcode-qrcode'`（`owners: ['auth-mfa', 'pay']`），同步从 `auth-mfa.adminWeb.packageDependencies` 移出该包名。 | 保持复用 `antdv-next` `QRCode`，无需改造。 |

### 3.2 加密凭据掩码/只写编辑范式与沙箱收银弹窗边界

1. **商户敏感凭据 UI 范式（严格对齐 `ext-message` 既有双端实现）**：
   - `ext-open-platform` 的 `OpenSecretOnceDialog` / `open-secret-once-modal` 仅适用于系统随机签发密钥（`sk_`/`whsec_`）的一次性回显；支付商户的微信私钥/APIv3 密钥、支付宝私钥与证书均由商户自第三方平台获取并录入托管，**应 100% 复用 `ext-message` 渠道抽屉范式**（`ateng-solid-admin-web/src/modules/ext-message/components/MessageChannelFormDrawer.vue#L53-L142`、`ateng-solid-admin-web-vben/apps/web-solid/src/modules/ext-message/components/message-channel-form-drawer.vue#L55-L120`）：
     - 公开配置（商户编码、渠道类型、`appId`、`mchId`、费率/环境/通知地址模式等）正常回显；
     - 敏感凭据列（私钥 PEM、APIv3 密钥、平台公钥/三证书 PEM）**查询与详情 VO 仅返回 `*Configured` 布尔状态或掩码摘要（绝对零明文下行）**；
     - 编辑态输入框置空，提示“已配置（留空则保持原凭据不变）”，并提供可选“显式清除”开关与服务端 `mergeSecrets` 增量合并。
2. **沙箱模拟收银台测试弹窗（1:1 对称双端）**：
   - 支持选择当前租户启用态商户（`MOCK` / 微信 / 支付宝）发起试单；
   - 若为 `NATIVE` 或 `MOCK` 场景，自研端通过 `<AtengQRCode>`、VBen 端通过 `antdv-next` `<QRCode>` 实时渲染付款码；针对 `MOCK` 通道附加“模拟买家支付成功 / 模拟超时关单 / 模拟原路退款”闭环操作按钮并配合短间隔状态轮询刷新，确保离线端到端验收无需外部支付沙箱网络。

---

## 四、`ateng-solid-server` 服务接缝、SPI 与安全护栏核查

### 4.1 `common` 支付 SPI 设计边界（面向 `mp` / `app` / `biz-*`）

参照 `ateng-solid-common/spi/message/` (`MessageSendService.java#L11-L35`、`MessageCommonAutoConfiguration.java#L15-L28`) 与 `ateng-solid-common/spi/task/` (`SolidAsyncTaskSubmitter.java#L9-L27`) 既有无耦合门面范式：

- 在 `ateng-solid-common` 新增 `io.github.atengk.solid.common.spi.pay` 包与 `PayCommonAutoConfiguration`（`enabled=false` 或 `ext-pay` 被物理裁剪时自动兜底装配 `NoopPayGatewayService`，提供 `default boolean isAvailable() { return false; }`）；
- 门面接口 `PayGatewayService` 提供轻量契约方法：`isAvailable()`、`unifiedPay(PayOrderCommand)`、`queryOrder(PayOrderQueryCommand)`、`closeOrder(PayOrderCloseCommand)`、`refund(PayRefundCommand)`、`queryRefund(PayRefundQueryCommand)`；
- **状态变化回传解耦**：支付/退款终态达成后，`ext-pay` 在事务提交后（`afterCommit`）通过 `ApplicationEventPublisher`（或现有 `DomainEventPublisher`）发布标准领域事件（`PaySucceededEvent`、`PayRefundedEvent`、`PayClosedEvent`），并可按需可选联动 `OpenWebhookEventPublisher` (`ateng-solid-common/spi/open/OpenWebhookEventPublisher.java#L9-L29`) 向外推送开放平台 Webhook 事件；
- **ArchUnit 规则硬约束**：所有契约 `Command`/`Result`/`Event` 必须实现 `Serializable`（规则 14）、严禁出现 `Result<T>`（规则 8）、严禁引用 `ateng-boot-pay` 内部类型或 Spring Web/ORM/Cloud/Dubbo（规则 2、11、16）。

### 4.2 归口 `cloud-system` 与 `ArchitectureGuardTest` / `CloudSystemArchitectureGuardTest` 影响

| 守卫测试 | 检查维度 | 对 `ext-pay` 落地的具体约束 |
| :--- | :--- | :--- |
| `ArchitectureGuardTest` (`ateng-solid-bootstrap/.../ArchitectureGuardTest.java`) | 规则 3/4/6/9/12/13/15/16/18/20 | 1. 强制构造器注入，禁止 `@Autowired`/`@Resource`/`@Value`/`@RefreshScope`；<br>2. Controller 禁直调 `*Mapper`、禁返回/接收 `entity`；<br>3. `service`/`support`/`scheduler`/`provider` 禁止引入 `jakarta.servlet.*`；<br>4. `/admin/ext/pay/**` 必须显式标注 `@SaCheckLogin` + `@SaCheckPermission`；`/public/ext/pay/notify/**` **必须显式标注 `@Anonymous`**（强烈建议参照规则 20 `#L254-L258` 为 `/public/ext/pay/notify/**` 新增专属 `@Anonymous` 守卫规则）。 |
| `CloudSystemArchitectureGuardTest` (`ateng-solid-cloud-system/.../CloudSystemArchitectureGuardTest.java#L140-L184`) | `@DubboService` 1:1 契约覆盖 | `ext-pay` 首期同源单模块（`ateng-solid-ext-pay`）同时装配进 `bootstrap` 与 `cloud-system`，不拆 `ateng-solid-ext-pay-api` 远程接口（未来多端各自独立运行网关/微服务时，优先由 `biz-*` 或 BFF 走统一 `common` SPI 或再拆 `-api` 补齐 `RemotePayDubboFacade`），因此**首期不触发 `cloud-system` 额外 Dubbo 门面强制要求**。 |

### 4.3 `@FieldEncrypt` 密钥托管、操作日志脱敏与 `ext-job-local` 零耦合调度

1. **数据库密钥加密与生产 `Fail-Fast` 守卫**：
   - 商户敏感凭据列（`secretConfigJson`）严格标注 `@FieldEncrypt(failOnDecryptError = true)` 与 `@TableField(typeHandler = StrictEncryptTypeHandler.class)`（对标 `ExtMessageChannel.java#L67-L69` 与 `ExtOpenApp.java#L56-L65`）。
   - `EncryptTypeHandler` (`ateng-boot/ateng-boot-mybatis-plus/.../EncryptTypeHandler.java#L38-L130`) 在未配置 `ateng.boot.mybatis-plus.crypto.secret-key` 时会回退到静态默认派生密钥 `DEFAULT_SECRET_KEY_BYTES`；因此 `ext-pay` 必须参照 `ExtMessageProdFailFastGuard` (`#L37-L120`) 与 `ExtSsoStorageProdFailFastGuard` (`#L26-L113`) 实现 `ExtPayProdFailFastGuard`：生产环境启用 `ext-pay` 时**强硬校验**：
     - 已显式配置合法非占位符的 16/24/32 字节 `ateng.boot.mybatis-plus.crypto.secret-key`；
     - 已装配 `StringRedisTemplate`（确保回调防重锁与日终对账分布式锁不退化为单机内存锁）；
     - 严禁生产开启沙箱/Mock 支付（`ateng.solid.ext.pay.allow-mock-in-prod = false`）。
   - 操作审计排除表：在三壳 `ateng.boot.web.operate-log.default-exclude-params` (`ateng-solid-bootstrap/src/main/resources/application.yml#L122-L180`) 增补支付敏感键名（`apiV3Key`、`privateKey`、`alipayPublicKey`、`wechatPayPublicKey`、`appCertContent`、`alipayCertContent`、`alipayRootCertContent` 等；`secretConfig` 与 `privateKeyPem` 已在 `#L160, L171` 存在）。
2. **与 `ext-job-local` 物理零耦合的日终对账调度**：
   - 完全复用 `AuditDiffCleanupScheduler` (`ateng-solid-ext-audit-diff/.../AuditDiffCleanupScheduler.java#L33-L139`) 模式：使用 `@Scheduled(cron = "${ateng.solid.ext.pay.reconcile-cron:0 30 2 * * ?}")` + 可选 `ObjectProvider<PayReconcileLock>`（`RedisPayReconcileLock` 基于 `StringRedisTemplate` 获取分布式锁），内部用 `TenantContextHolder.runWithoutTenant(...)` 扫描所有活跃开启对账的商户后，逐个切换 `TenantContextHolder.runWithTenant(tenantId, ...)` 拉取对账单交由 `PayBillParser` 解析并对账入库。该设计确保即使物理裁剪掉 `ext-job-local`，支付日终对账仍稳定工作，同时对账 `Service` 方法可按需手动触发补账。
3. **Flyway 顺位与隔离表规范**：
   - `ExtensionFlywayConventions` (`ateng-solid-common/.../ExtensionFlywayConventions.java#L13-L102`)：`EXTENSION_ID = "pay"`，历史表名 `flyway_schema_history_ext_pay`（底座自动免租户），迁移路径 `classpath:db/migration/ext_pay/{vendor}`（MySQL / PostgreSQL 双库同步），迁移顺位 `PAY_FLYWAY_ORDER = ExtensionFlywayConventions.DEFAULT_MODULE_ORDER + 120`（即 **`220`**）；全部业务台账表（商户配置、支付单、退款单、异步通知日志、对账批次、差异明细）均强制含 `tenant_id` 并严禁列入 `ignore-tables`。

---

## 三大底座（`ateng-boot` / `ateng-cloud` / `ateng-ui`）缺口清单

> 现有增强清单末尾已达 `[B72]` / `[C21]` / `[U37]`（`docs/specs/foundation-enhancements-checklist.md#L650-L900, L1050-L1156`）；下方建议编号从 `[B73+]` / `[C22+]` / `[U38+]` 起接续，待需求规格确认时合入底座增强清单。**严格原则**：底层未升级前严禁在上层写永久性绕行补丁；可明确标注“首期 `ext-pay` 内部自建规避路径 vs 建议底座同步增强”。

### A. 建议新建底座模块（评估结论：**暂不建议为本波新建独立底座模块**）

- 经排查，`ateng-boot-pay` 已内置微信支付 v3 + 支付宝收单、回调验签解密与 `PayBillParser` 对账解析；`ateng-cloud-gateway` 已内置路由过滤、安全清洗、C14 匿名通道与 `ApiKeyResolver` 限流；`ateng-ui` 已有 `@atengk/barcode-vue/qrcode`（且 VBen 端直接使用 `antdv-next` `QRCode`）。**三底座均无新开独立 Starter/包模块的必要性**，应全部收敛至现有模块的通用增强与业务扩展封装。

### B. 现有模块通用增强清单

| 接续编号 | 所属底座与模块 | 缺口定位（依据行号） | 通用增强诉求 | 首期 `ext-pay` 对接/规避策略 |
| :--- | :--- | :--- | :--- | :--- |
| **`[B73]`** | `ateng-boot`<br>`ateng-boot-pay` | `NamedMerchantRegistry.java#L38-L247`、`WechatPayTemplate.java#L160, L3192-L3198`、`AlipayTemplate.java#L87, L1834-L1857`、`WechatAutoCertificateManager.java#L180-L298` | 新增通用 `PayMerchantConfigProvider` 动态懒加载 SPI（参考 `NotificationChannelProvider`），为注册表、微信/支付宝客户端缓存及平台证书下载任务提供**按键精准驱逐/注销 `evict(key)`** 及可选关闭 `fallbackToDefault` 开关（消除未命中时静默回退默认商户风险）。 | 强烈建议先在 `ateng-boot-pay` 落地该通用 SPI 增强；或首期由 `ext-pay` 统一注册逻辑键 `extpay:t{tenantId}:{merchantCode}`、停用时强制驱逐并在未找到活跃商户前提前拦截阻断进入 `NamedMerchantRegistry`。 |
| **`[B74]`** | `ateng-boot`<br>`ateng-boot-pay` | `PayChannel.java#L14-L25`、`PayTemplate.java#L95-L174` | 引入通用 `PayChannelExecutor` 策略 SPI（解耦封闭 `switch(channel)`，支持外部插拔扩展通道，或内置可受控关闭的通用通道扩展点）；`PayResultCode` 新错码可接续 `68001 ~ 68999`。 | 首期 `ext-pay` 在自有应用网关服务层前置识别 `MOCK` 通道走本地沙箱模拟器，不修改 `ateng-boot-pay` 枚举亦可交付；`WECHAT_PAY`/`ALIPAY` 正常下传 `PayTemplate`。 |
| **`[B75]`** | `ateng-boot`<br>`ateng-boot-pay` | `PayCallbackHandler.java#L152, L245, L266, L680, L727, L748, L1005-L1034`、`PayWebhookController.java#L27-L83` | `PayCallbackHandler` 并发防重锁键拼接商户键维度（`channel:merchantKey:outTradeNo`），并在回调上下文/结果对象携带命中的 `merchantKey`；`PayWebhookController` 可选配置禁用默认无 `merchantId` 回退路由。 | `ext-pay` 关闭底座内置控制器（`callback.enabled=false`），自建 `@Anonymous` 控制器做租户/商户前置鉴活，并以全局唯一 `payOrderNo` 作为出站 `outTradeNo` 规避多租户撞号抢锁。 |
| **`[B76]`** | `ateng-boot`<br>`ateng-boot-pay` | `CurrencyUtil.java#L109-L119` | `CurrencyUtil.validateAmount` 对齐同包 `PayTemplate.java#L846`，先执行 `amount.stripTrailingZeros()` 再校验 `scale() > 2`（避免 `10.500` 误拒）。 | `ext-pay` 在所有入参边界统一先做 `stripTrailingZeros()` 规范化与 2 位小数校验后传入 `PayTemplate` / `CurrencyUtil`。 |
| **`[B77]`** | `ateng-boot`<br>`ateng-boot-pay` | `PayContextHolder.java#L68-L74`（对比 `AsyncContextSnapshotProvider.java#L11-L42`） | 提供可选 `PayContextSnapshotProvider` 自动装配，使 `PayContextHolder` 在 `@Async` 与受管线程池中随五维上下文快照安全透传与还原。 | `ext-pay` 首期全程显式传入规范商户键而非依赖 `ThreadLocal` 隐式级联，可规避异步上下文丢失。 |
| **`[B78]`** | `ateng-boot`<br>`ateng-boot-web` | `WebProperties.java#L749-L752`、`XssFilter.java#L76-L85` | 文档或默认基线明确非 JSON 回调验签路径应加入 `xss.exclude-urls`，避免 Form 表单与签名头在 `xss.enabled=true` 时被转义破坏。 | `ext-pay` 文档与宿主机配置模板（开启 XSS 时）显式配置 `ateng.boot.web.xss.exclude-urls` 排除 `/public/ext/pay/notify/**`。 |
| **`[C22]`** | `ateng-cloud`<br>`ateng-cloud-gateway` | `GatewayCryptoFilter.java#L276-L286`、`GatewaySignGuardFilter.java#L733-L752` | （**无需改造网关代码，属模板契约强化**）若未来网关支持“命中 `anonymous-only-paths` 自动关联跳过内置 `crypto/sign` 或显式配置”，可进一步防漏；当前须在网关模板强制三处同步排外。 | `ateng-solid-cloud-gateway/application.yml`、`deploy/nacos/ateng-solid-cloud-gateway.yaml` 与 `gateway-routes.json` 严格写入 `/public/ext/pay/notify/**`。 |
| **`[U38]`** | `ateng-solid` 根仓裁剪引擎 / `ateng-ui` 联动 | `scripts/customize/extensions-manifest.mjs#L65-L188, L856-L861` | **脚手架工程增强**：扩展 `SharedFoundationAssetSpec` 支持前端 `adminWebPackageDependencies` 引用计数，将 `@atengk/barcode-vue` 从 `auth-mfa` 独占迁入共享资产 `barcode-qrcode`（`owners: ['auth-mfa', 'pay']`），防止裁剪掉 `auth-mfa` 时误删 `ext-pay` 所需的二维码包。 | `ateng-ui/packages/barcode-vue/qrcode` 组件能力已完全满足需求；仅需同步补齐 `ateng-solid` 根仓裁剪清单引用计数规则。 |

---

## 留待下游 Grilling 拍板的关键决策点

1. **底座 `[B73]`（动态商户加载 SPI 与精准驱逐）是否作为 `ext-pay` 前置联调项同步改入 `ateng-boot-pay`？**
   - **选项 A（底座增强优先）**：在 `ateng-boot-pay` `1.2.2-SNAPSHOT` 直接补齐 `PayMerchantConfigProvider` + `evict(key)` + `allowDefaultFallback=false`，`ext-pay` 直接简洁消费（彻底遵循 `foundation-first-gate.md`）。
   - **选项 B（仅靠 `register*` + 外部协调暂缓改造底座）**：首期用 `extpay:t{tenantId}:{merchantCode}` 显式键在调用前检测并同步全量 `AlipayTemplate.clearClientCache()`；但因 `WechatPayTemplate` 缺公开 `evict`/`clear` 方法且按 `mchId` 单键缓存，**若同一 `mchId` 修改密钥/证书仍无法无重启热更新**，因此强烈推荐选项 A。
2. **异步回调 URL 租户与商户标识策略（防猜防刷防伪路由设计）**：
   - **方案 A**：`/public/ext/pay/notify/{channel}/{merchantCode}`（可读编码如 `t1001_wx_main` 或 `tenantId` 组合编码，依赖第三方平台官方验签做真实性裁决，控制器前缀前置核验商户编码存在且启用）。
   - **方案 B**：`/public/ext/pay/notify/{channel}/{notifyToken}`（每个商户托管配置自动生成高熵随机 `notifyToken`，如 24 位随机串并建确定性唯一索引），防外部枚举与撞库扫描；管理台只读展示完整回调 URL 供商户一键复制到微信/支付宝商户平台。
3. **微信支付新版“平台公钥模式” vs 传统“自动平台证书模式”在配置表单的承载策略**：
   - `WechatMerchantProperties` 同时支持 `wechatPayPublicKey` + `wechatPayPublicKeyId`（新版公钥模式，无定时下载依赖）与 `autoCertificate = true`（自动轮换平台证书模式）。需明确配置抽屉是双模式切换 Tab（强推荐：适配新老商户并兼容老商户向平台公钥平滑灰度），还是首期仅开放其中一种。
4. **`MOCK` 模拟通道的边界定位与生产隔离红线**：
   - **范围确认**：`MOCK` 通道是否定位为“租户商户表单可选的显式通道类型（仅非生产环境或受 `allow-mock-in-prod=false` 严格锁死，生产启动 Fail-Fast 阻断启用）”，并且仅面向沙箱收银弹窗与自动化 E2E（支持一键触发异步 `MOCK` 支付成功/关单/退款回调完整走通状态机与通知日志台账）？
5. **支付管理台前端菜单挂载结构与 `sys_menu` 种子号段规划**：
   - 确认一级菜单/Tab 拆分粒度（如“支付中心”目录下拆分“商户通道配置”、“支付订单台账”、“退款单台账”、“异步通知日志”、“对账批次与差异”）以及从空闲号段 `62000 ~ 65999` 分配的具体种子范围与权限标识前缀（`ext:pay:merchant:*`、`ext:pay:order:*`、`ext:pay:refund:*`、`ext:pay:bill:*`、`ext:pay:sandbox:*`）。
6. **支付状态变更对下游（含未来 `mp` / `app` / `biz-*`）的回调通知机制**：
   - 确认 `ext-pay` 收到渠道异步通知并完成状态机幂等推进后：同进程内除 Spring `ApplicationEvent`（`PaySucceededEvent` / `PayRefundedEvent`）外，是否同步通过现有 `OpenWebhookEventPublisher` (`common` SPI) 抛出标准外部 Webhook 事件（如 `pay.order.succeeded`、`pay.refund.succeeded`），以便外部独立部署应用无需等待后续微服务拆包即可实时接入支付终态通知？
