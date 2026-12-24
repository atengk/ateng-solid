# 第三阶段详细实施规格 — Spec 11B：精简示范精品商城 (`ext-mall`) 与支付弱耦合交易闭环

> **文档状态**：`已完成 T0 ~ T6 全栈实现、裁剪清册与全仓文档收口（按 /implement-fast 尚待补跑全量离线测试；合入 main 前仍须锁回底座正式版，已解锁 Spec 11C 建仓）`（依据 [`AGENTS.md`](../../AGENTS.md) 重型任务门禁）。
>
> **上游蓝图与决策真源**：[第三阶段总蓝图](./phase3-mobile-mini-program-blueprint.md) · [`Spec 11A`（安全接缝与会员底座）](./phase3-spec11a-security-seam-and-member.md) · [`ADR-0013`（移动端小程序与 C 端双层扩展架构）](../adr/0013-mobile-mini-program-and-c-end-extension-architecture.md) · [`ADR-0002`（多租户 BIGINT 模型）](../adr/0002-multi-tenant-bigint-and-package-model.md) · [`ADR-0004`（底座零补丁演进）](../adr/0004-foundation-driven-framework-coevolution.md) · [`ADR-0005`（可插拔扩展模型）](../adr/0005-kernel-plus-pluggable-extensions.md) · [`ADR-0008`（脚手架脱壳与引用计数裁剪）](../adr/0008-scaffold-customization-and-agent-handoff.md) · [`ADR-0010`（双轨管理端架构）](../adr/0010-dual-admin-web-vben-architecture.md) · [`ADR-0024`（统一商业支付中心架构）](../../ateng-solid-server/docs/adr/0024-ext-pay-multi-tenant-gateway-and-reconcile-architecture.md) · [`ADR-0028`（C 端会员底座架构）](../../ateng-solid-server/docs/adr/0028-ext-member-architecture.md) · [`ADR-0029`（精简示范商城架构）](../../ateng-solid-server/docs/adr/0029-ext-mall-architecture.md) · [`contracts.md`](../agents/contracts.md)

---

## 1. 范围收敛、领域词汇表与明确非目标

### 1.1 本期交付范围（Spec 11B）

1. **统一支付 SPI 最小增量（`common/spi/pay` & `ext-pay`）**：
   - 在 `ateng-solid-common` 新增 `PayMockConfirmCommand`、`PayMockConfirmResult`，并在 `PayGatewayService` 增补默认返回不可用结果的 `confirmMockPayment(PayMockConfirmCommand)`（`NoopPayGatewayService` 同步兜底）；
   - 在 `ateng-solid-ext-pay` `PayGatewayServiceImpl` 惰性注入 `ObjectProvider<PayNotifyService>`，受 `non-prod || allowMockInProd` 与 `MOCK` 渠道强校验保护，穿透真实 HMAC 回调验签与结算事件闭环。
2. **官方可插拔扩展 `ateng-solid-ext-mall`（单模块 · 双态同源 · 零强耦合）**：
   - 单模块装配至 `ateng-solid-bootstrap` 与 `ateng-solid-cloud-system`，仅向内依赖 `ateng-solid-common`、`ateng-solid-system-api` 与 `ateng-solid-ext-member-api`；
   - 独占双库 Flyway `ext_mall`（顺位 **`270`**、**9 张表**）与确定性菜单权限种子 **`67000 ~ 67504`**（预留号段 `67000 ~ 67999`），独占错误码段 **`128000 ~ 128999`**（实际 **`128001 ~ 128034`**）；
   - 交付 `SolidExtensionDescriptor`（`id = "mall"`、`isTenantPackageGated = true`）、`ExtMallStartupAndProdGuard`、双层独立媒体存储（`MallMediaStorageHelper` + `MallMediaUrlResolver`）、三合一 `60s` 扫表调度器（`MallOrderMaintenanceScheduler`）、`Pay*Event` 新事务幂等监听、公开浏览 5 端点（`/app/mall/public/**`）、C 端交易 23 端点（`/app/mall/**`）及后台运营 28 端点（`/admin/ext/mall/**`）。
3. **Cloud 网关路由、ArchUnit 守卫、双轨管理端 5 页与裁剪闭环**：
   - 补齐 `cloud-gateway` 与 `deploy/nacos/gateway-routes.json` 三条对称路由及 `exclude-paths`（严禁纳入 `anonymous-only-paths`）；
   - 增量扩展 `ArchitectureGuardTest`（规则 36~38）与 `ResultCodeSegmentTest`；
   - 自研管理端 `ateng-solid-admin-web` 与 VBen 生态端 `ateng-solid-admin-web-vben` 1:1 交付 `src/modules/ext-mall/` 5 页（`67100 首页配置`、`67200 商品分类`、`67300 商品管理`、`67400 订单管理`、`67500 售后退款`）；
   - `scripts/customize/extensions-manifest.mjs` 注册 `id: 'mall'`（`requiresExtensions: ['member']`）；`deploy/compose/` 增补 `EXT:MALL_COMPOSE` 围栏变量。

### 1.2 统一领域词汇表（下游 `ateng-solid-ext-mall/CONTEXT.md` 真源）

- **商品主体（SPU / `ext_mall_spu`）**：同一款商品的公共档案载体，承载名称、副标题、分类、封面图、轮播图、纯结构化详情图文块、规格模式、推荐标记与上下架状态。_避免混用_：物料、产品库条目。
- **规格单品（SKU / `ext_mall_sku`）**：SPU 下可独立定价、扣减库存与下单结算的最小销售单元；单规格商品仍持久化 1 条默认 SKU（展示文案 `"默认规格"`）。_避免混用_：型号、属性项。
- **结构化详情块（Detail Block）**：由纯 `TEXT` 文本段与 `IMAGE` 图片引用组成的有序 JSON 数组，严禁包含 HTML 富文本标签以天然免疫 XSS 并适配小程序原生渲染。_避免混用_：富文本、HTML 正文。
- **直购结算（`DIRECT_BUY`）**：从商品详情页跳过购物车、直接携带指定 `skuId + qty` 发起的结算预览与下单模式，不改动会员购物车记录。_避免混用_：快捷支付、免密下单。
- **购物车结算（`CART`）**：基于会员当前勾选且有效的购物车行发起的结算预览与下单模式，成单时同事务移除对应已结算购物车行。_避免混用_：合并下单、批量采购单。
- **商城订单（Mall Order / `ext_mall_order`）**：由会员在租户内发起的交易单据，具备五项主状态（`PENDING_PAY` / `PENDING_SHIP` / `SHIPPED` / `COMPLETED` / `CLOSED`）与独立正交的售后状态（`after_sale_status`）。_避免混用_：支付单（`ext_pay_order`）、交易流水。
- **正交售后状态（`after_sale_status`）**：挂载于订单主表上的售后聚合状态（`NONE` / `IN_PROGRESS` / `REFUNDED`），与订单主状态解耦；整单退款完成后主状态收口 `CLOSED` 且 `after_sale_status = REFUNDED`。_避免混用_：退款子状态、订单第六主态。
- **整单仅退款（`REFUND_ONLY`）**：仅适用于 `PENDING_SHIP` 待发货订单的整单售后类型，后台审核通过即刻触发原路退款，退款成功后自动原子回补商品库存。_避免混用_：部分退款、订单取消。
- **整单退货退款（`RETURN_REFUND`）**：仅适用于 `SHIPPED` 已发货或 `COMPLETED` 已收货（售后窗口期内）订单的整单售后类型，审核通过进入待退货阶段并由商家确认收货后触发原路退款，因实物需质检故不自动回补库存。_避免混用_：换货、自动回库退款。
- **迟到支付异常（`pay_anomaly`）**：商城订单已因超时关闭为 `CLOSED` 却收到支付渠道 `PaySucceededEvent` 的极端竞态标记；系统留痕高优告警交运营人工核退，绝不静默自动出账。_避免混用_：重复支付、渠道掉单。
- **公开运营素材（Public Mall Media）**：归属管理端上传、面向游客与会员展示的轮播图、分类图标、商品主图/轮播/详情图与 SKU 图，落盘于 `public/{tenantId}/mall/{folder}/...`。_避免混用_：系统附件、私有凭证。
- **私有售后凭证（After-Sale Evidence）**：由买家上传随售后申请提交的实物瑕疵或票据图片，落盘于私有路径 `mall-after-sale/{tenantId}/{memberId}/...`，读侧恒签发 2 小时 `inline` 预签名链接。_避免混用_：公开评论图、工单附件。

### 1.3 明确非目标（Out of Scope）

1. **不在本规格内创建 `ateng-solid-mp` 仓库或实现小程序前端页面**：建仓与移动端/H5 页面归属 `Spec 11C`；手机视口端到端测试与 `adapters/mp.mjs` 脱壳收口归属 `Spec 11D`。
2. **不做重型电商与营销能力**：明确排除拼团秒杀、分销裂变、优惠券/满减规则引擎、多仓多级运费模板、积分商城、商品评价晒图社区、拆单分批发货、多包裹物流与多次部分退款叠加运费分摊。
3. **不做 C 端 AI 导购客服**：既有 `ext-ai` 强绑定内部 `sys_user` 会话、配额与知识库可见性交集，不向 C 端商城开放。
4. **严禁 HTML 富文本详情与临时预签名 URL 入库**：所有详情图文仅支持结构化块数组；数据库仅持久化相对对象键或合法 `https://` 外链。
5. **C 端交易流量不污染后台审计表**：`/app/mall/**`（含 `/public/**`）全部接口严禁挂载 `@OperateLog`、严禁写入 `sys_oper_log` / `sys_login_log`；仅 `/admin/ext/mall/**` 后台运营写操作挂载 `@OperateLog`。
6. **严禁模块越界依赖**：`ateng-solid-ext-mall` 严禁编译依赖 `ext-member-storage`、`ext-member-auth`、`ext-pay`、`ext-file`、`ext-job-local`、`ateng-solid-system`、`ateng-solid-auth` 或 `ateng-solid-security` 实现。

---

## 2. 跨模块最小接缝、网关路由与 ArchUnit 守卫增量

### 2.1 `common/spi/pay` 最小增量与 `ext-pay` 实现规范

为使消费端 H5 预览与端到端测试在零真实商户密钥、零编译耦合 `ext-pay` 下独立走通真实支付回调链路，仅增量 2 个纯 Java Record 与 1 个默认方法：

1. **`io.github.atengk.solid.common.spi.pay.PayMockConfirmCommand`**（实现 `Serializable`）：
   - `Long tenantId`、`String payOrderNo`、`String reason`（可选备注）。
2. **`io.github.atengk.solid.common.spi.pay.PayMockConfirmResult`**（实现 `Serializable`）：
   - `boolean available`、`boolean confirmed`、`PayOrderState status`、`String message`；提供静态工厂 `unavailable()`。
3. **`PayGatewayService` 新增默认方法**：
   ```java
   /**
    * 仅限非生产环境（或显式放行测试）确认 MOCK 渠道支付单，内部经 HMAC 代签穿透真实回调验签与结算管道。
    */
   default PayMockConfirmResult confirmMockPayment(PayMockConfirmCommand command) {
       return PayMockConfirmResult.unavailable();
   }
   ```
   `NoopPayGatewayService` 显式覆写返回 `PayMockConfirmResult.unavailable()`。
4. **`ext-pay` `PayGatewayServiceImpl` 实现规则**：
   - 在 `ExtPayAutoConfiguration` 与 `PayGatewayServiceImpl` 中通过 **`ObjectProvider<PayNotifyService>`** 惰性注入回调服务（零构造函数循环依赖，保持全类零方法级 `@Transactional`）；
   - 执行前置强校验：① 调用 `assertMockAllowedIfNeeded(PayChannelType.MOCK)`（`prod` 且 `allowMockInProd = false` 抛 `1260xx` 生产禁用错）；② 按 `(tenantId, payOrderNo)` 查单，不存在抛 `PAY_ORDER_NOT_FOUND`；③ 渠道非 `MOCK` 抛 `PAY_ORDER_STATE_NOT_ALLOWED`；④ 若订单已达 `SUCCESS`，直接幂等返回 `confirmed = false, status = SUCCESS`；⑤ 非 `WAITING`（如 `CLOSED`/`EXPIRED`）返回 `confirmed = false, status = currentStatus`；
   - `WAITING` 态读取所属商户 `secret_config_json` 解密 `mockSecret`，构造 `MockNotifyPayload(eventType = "PAYMENT", payOrderNo, amount, channelTradeNo = "MOCK_TX_" + payOrderNo)`，调用 `mockExecutor.signMockNotify(...)` 生成签名头后交由 `payNotifyService.handleInboundNotify(...)` 完成真实防伪回调验签、CAS 结算与 `PaySucceededEvent` 释放；回查最新状态返回 `PayMockConfirmResult`。

### 2.2 网关路由、四壳配置与脱敏围栏

所有配置增量统一使用 `# === EXT:MALL_CFG:START/END ===` 围栏包裹，确保裁剪引擎无残留剥离：

1. **`cloud-gateway/application.yml` 与 `deploy/nacos/gateway-routes.json` 新增 3 条对称路由**：

| 路由 ID | 目标服务 | 断言路径 | `order` | 响应超时 | 说明 |
| :--- | :--- | :--- | :---: | :---: | :--- |
| `solid-ext-mall-public` | `lb://ateng-solid-cloud-system` | `/app/mall/public/**` | `-10` | `15000` | 游客与会员共用的商城公开只读浏览入口 |
| `solid-ext-mall-app` | `lb://ateng-solid-cloud-system` | `/app/mall/**` | `0` | `30000` | 会员购物车、地址、结算下单、支付与售后 |
| `solid-ext-mall-admin` | `lb://ateng-solid-cloud-system` | `/admin/ext/mall/**` | `0` | `30000` | 后台首页配置、分类、商品、订单与售后退款 |

2. **网关匿名白名单（复用 `Spec 11A` 的 `B91`/`C26` `/app/**` 配置，无需新增租户白名单键）**：
   - `ateng.cloud.gateway.security.exclude-paths` 追加 **`/app/mall/public/**`**（**严禁**加入 `anonymous-only-paths`——已登录会员仍须保留 `satoken-app` 并锁定归属租户，匿名游客按 `X-Tenant-Id` 受控解析）；
   - `ateng.cloud.gateway.security.login-type-mappings.app` 已包含 `/app/**`，自动将 `/app/mall/**` 归口 `loginType = "app"`；
   - `TenantAvailabilityInterceptor` 已覆盖 `/app/**`，零改动即可实现租户停用后已登录会员访问 `/app/mall/**` 0 秒熔断返回 `101005`。
3. **`bootstrap` 与 `cloud-system` `application.yml` 脱敏参数增补**：
   - `ateng.boot.web.operate-log.default-exclude-params` 追加：`receiverPhone`、`clientOrderToken`。

### 2.3 ArchUnit 与号段守卫增量

1. **`ArchitectureGuardTest` 新增规则 36 ~ 38**：
   - **规则 36（跨扩展单向白名单隔离）**：`io.github.atengk.solid.ext.mall..` 严禁依赖其他任何 `io.github.atengk.solid.ext..` 包，**唯一白名单放行 `io.github.atengk.solid.ext.member.api..`**；
   - **规则 37（核心包 Servlet 零依赖）**：`ext.mall.{service,support,scheduler,listener,guard,autoconfigure,env}..` 严禁依赖 `jakarta.servlet..`；
   - **规则 38（三类路径鉴权注解硬断言）**：`/app/mall/public/**` 控制器方法必须显式标注 `@Anonymous`；`/app/mall/**` 非公开受保护控制器方法必须标注 `@SaCheckLogin(type = "app")` 且严禁标注 `@Anonymous`；`/admin/ext/mall/**` 控制器方法必须标注 `@SaCheckPermission` 且严禁标注 `@Anonymous`。
2. **`ResultCodeSegmentTest`**：纳管 `ExtMallResultCode` 独占号段 **`128000 ~ 128999`**（校验枚举总数 `34` 项，且与全仓及底座全部 `IResultCode` 绝对零碰撞）。

---

## 3. 单模块架构、配置体系、启动红线、双层存储与错误码明细

### 3.1 模块边界与协作拓扑

```mermaid
flowchart LR
    subgraph AppShell["bootstrap 单体 / cloud-system (:28102)"]
        PUB["MallPublicController\n/app/mall/public/** (@Anonymous)"]
        APP["Mall{Cart,Address,Order,AfterSale}Controller\n/app/mall/** (@SaCheckLogin app)"]
        ADM["Mall{Media,Banner,Category,Product,Order,AfterSale}AdminController\n/admin/ext/mall/** (@SaCheckPermission)"]
        SVC["Mall 领域服务层\n(Product / Cart / Address / Order / Payment / AfterSale)"]
        SCHED["MallOrderMaintenanceScheduler\n(60s 三合一扫表 + 双层锁)"]
        LST["MallPayEventListener\n(REQUIRES_NEW + TenantContextHolder)"]
        MEDIA["MallMediaStorageHelper\n& MallMediaUrlResolver"]
        GUARD["ExtMallStartupAndProdGuard"]
    end

    MEM_API["ateng-solid-ext-member-api\nRemoteMemberService"]
    PAY_SPI["common/spi/pay\nPayGatewayService & Pay*Event"]
    STO["ateng-boot-storage\nStorageOperations"]

    PUB --> SVC
    APP --> SVC
    ADM --> SVC
    ADM --> MEDIA
    APP --> MEDIA
    SVC --> MEM_API
    SVC --> PAY_SPI
    SCHED --> SVC
    SCHED --> PAY_SPI
    PAY_SPI -.->|"afterCommit 广播"| LST
    LST --> SVC
    MEDIA --> STO
```

- **模块坐标**：`ateng-solid-ext-mall`（根 `pom.xml` `<module>` 与 `bootstrap`、`cloud-system` 宿主依赖均以 `<!-- === EXT:MALL_DEP:START/END === -->` 围栏包裹）；
- **单源描述符**：注册 `SolidExtensionDescriptor` Bean（`getExtensionId() = "mall"`、`exposeBeforeLogin() = false`、`isMonolithOnlyForFrontend() = false`、`isTenantPackageGated() = true`）；
- **Flyway 注册**：`ExtensionFlywayConventions.moduleName("mall")`（`ext_mall`）、历史表 `flyway_schema_history_ext_mall`、顺位 **`270`**（`DEFAULT_MODULE_ORDER + 170`）。

### 3.2 `SolidExtMallProperties` 配置体系（前缀 `ateng.solid.ext.mall`）

| 配置键 | 类型 | 默认值 | 说明与校验范围 |
| :--- | :--- | :--- | :--- |
| `enabled` | `boolean` | `false` | 扩展总开关（`${SOLID_EXT_MALL_ENABLED:false}`） |
| `mock-pay-enabled` | `boolean` | `false` | 非生产 C 端 `mock-pay` 开关（`${SOLID_EXT_MALL_MOCK_PAY_ENABLED:false}`） |
| `allow-mock-in-prod` | `boolean` | `false` | 生产 Mock 熔断开关，须永久为 `false`（`${SOLID_EXT_MALL_ALLOW_MOCK_IN_PROD:false}`） |
| `pay-merchant-code` | `String` | `""` | 可选逻辑商户编码覆写，留空交由 `ext-pay` 自动路由租户默认启用商户 |
| `public-base-url` | `String` | `""` | 可选公开运营素材外链域名（非 `local` 存储时启用直链拼接，禁含查询参数/片段） |
| `order-expire-minutes` | `int` | `30` | 未支付订单超时分钟数（夹紧区间 `[5, 1440]`） |
| `auto-receive-days` | `int` | `7` | 发货后无在途售后自动确认收货天数（`0` 关闭，`[0, 90]`） |
| `after-sale-window-days` | `int` | `7` | 确认收货后允许发起退货退款窗口天数（`0` 关闭，`[0, 90]`） |
| `scheduler.enabled` | `boolean` | `true` | 是否激活 `60s` 维护扫表调度器（测试可关闭后直调入口方法验证） |
| `scheduler.fixed-delay-ms` | `long` | `60000` | 扫表固定延迟毫秒数（最小 `5000`） |
| `scheduler.batch-size` | `int` | `200` | 单轮无 `COUNT` 分批上限（`[1, 500]`） |
| `scheduler.refund-sync-grace-seconds` | `int` | `120` | `REFUNDING` 售后单触发主动查单同步的宽限秒数 |
| `limits.max-cart-items` | `int` | `50` | 单会员购物车最大 SKU 种类数 |
| `limits.max-item-qty` | `int` | `99` | 单个 SKU 单次加购/直购数量上限 |
| `limits.max-addresses` | `int` | `20` | 单会员收货地址上限 |
| `limits.max-after-sale-evidence` | `int` | `6` | 单张售后单最大私有凭证图张数 |
| `limits.client-order-token-ttl-seconds` | `int` | `300` | `clientOrderToken` 会员维度防重去重键 TTL 秒数 |
| `media.max-size-bytes` | `long` | `5242880` | 商品与售后凭证单张图片上限（默认 `5MB`） |

### 3.3 `ExtMallStartupAndProdGuard` 启动期硬熔断（`SmartInitializingSingleton`）

1. **全环境前置扩展强校验（仅当 `ext.mall.enabled == true`）**：
   - 强校验 `ateng.solid.ext.member.enabled == true` 且容器已装配 `RemoteMemberService`（排除 `Noop` 或缺失场景）与 `member` 扩展描述符，否则立即抛出 `IllegalStateException` 阻断启动，拒绝出现静默跳过导致接口 404。
2. **生产 Profile 三项硬熔断（`prod` / `production` / `prod-*` / `prod_*`）**：
   - **加密主密钥合法**：强校 `ateng.boot.mybatis-plus.crypto.secret-key` 非空、非占位符且长度合法（`16` / `24` / `32` 字节，保障收货手机号确定性加密安全）；
   - **模拟支付双锁死**：强校 `mock-pay-enabled == false` 且 `allow-mock-in-prod == false`；
   - **Redis 分布式基建可用**：强校容器已装配 `StringRedisTemplate`（保障多节点调度锁、单订单/单售后互斥锁与防重 Token 跨实例生效；非生产无 Redis 时自动降级有界内存与本地锁）。

### 3.4 双层独立媒体存储隔离（`MallMediaStorageHelper` & `MallMediaUrlResolver`）

零依赖 `ext-file`，自建独立 `StorageGuard`（仅放行 `jpg` / `jpeg` / `png` / `webp` 扩展名并开启 `strictMagicCheck = true`，默认上限 `5MB`）：

| 媒体类别 | 上传入口 | 对象路径规范 | `publicRead` | 读侧 URL 解析规则 |
| :--- | :--- | :--- | :---: | :--- |
| **公开运营素材** | `POST /admin/ext/mall/media/upload`（参数 `file` + `folder` 白名单 `banner`/`category`/`product`/`sku`） | `public/{tenantId}/mall/{folder}/{uuid}.{ext}` | `true` | 非 `local` 存储且配置 `public-base-url` 时返回 `{publicBaseUrl}/{objectKey}` 直链；否则降级签发 2 小时 `inline` 预签名 URL；合法 `https://` 外链直通 |
| **私有售后凭证** | `POST /app/mall/after-sales/evidence/upload`（参数 `file`） | `mall-after-sale/{tenantId}/{memberId}/{uuid}.{ext}` | `false` | 恒签发 2 小时 `inline` 预签名 URL；提单时强校验所有传入对象键严格命中当前会员私有前缀且无 `..` / `\` 穿越，或为合法 `https://` 外链 |

- **入库单源不变量**：轮播图、分类图标、SPU 封面/轮播/详情图文块、SKU 图、订单明细快照图与售后凭证图**一律仅存储相对对象键或合法 `https://` 外链**，严禁持久化带签名查询参数的临时预签名 URL；写库失败时静默补偿删除新上传对象。

### 3.5 独占错误码明细（`ExtMallResultCode`，号段 `128000 ~ 128999`，共 `34` 项）

| 错码 | 枚举常量 | 默认提示文案 | 典型触发场景 |
| :---: | :--- | :--- | :--- |
| `128001` | `EXTENSION_NOT_GRANTED` | 当前门店未开通商城服务 | 多租户下目标租户套餐未同时获授 `member` 与 `mall` |
| `128002` | `BANNER_NOT_FOUND` | 首页轮播配置不存在 | 后台编辑/启停/删除不存在或跨租户轮播 |
| `128003` | `BANNER_TARGET_INVALID` | 轮播跳转目标无效或已删除 | `PRODUCT`/`CATEGORY` 目标未归属本租户或已删 |
| `128004` | `CATEGORY_NOT_FOUND` | 商品分类不存在 | 分类读取/修改/删除或商品挂载无效分类 |
| `128005` | `CATEGORY_LEVEL_EXCEEDED` | 商品分类最多支持两级 | 试图在二级分类下新建三级子分类 |
| `128006` | `CATEGORY_NAME_DUPLICATE` | 同级分类名称已存在 | 撞 `uk_ext_mall_cat_parent_name_del` 唯一键 |
| `128007` | `CATEGORY_HAS_CHILDREN_OR_PRODUCTS` | 该分类下存在子分类或商品，禁止删除 | 删除前存在未删子分类或任意未删 SPU |
| `128008` | `PRODUCT_NOT_FOUND` | 商品不存在 | 管理端操作或 C 端读取不存在/已删 SPU |
| `128009` | `PRODUCT_CODE_DUPLICATE` | 商品编码已存在 | 撞 `uk_ext_mall_spu_tenant_code_del` |
| `128010` | `PRODUCT_NOT_ON_SALE` | 商品已下架或暂不可售 | 浏览/加购/直购非 `ON_SALE` 商品 |
| `128011` | `PRODUCT_DELETE_FORBIDDEN` | 商品上架中或存在在途订单/售后，禁止删除 | 删除 `ON_SALE` 或仍有未终态履约的 SPU |
| `128012` | `PRODUCT_ON_SALE_INVALID` | 上架商品至少需要一个启用且售价大于零的规格 | 试图上架无有效 SKU 的商品 |
| `128013` | `SKU_NOT_FOUND` | 商品规格不存在 | 加购/结算/调库存命中无效或已停用 SKU |
| `128014` | `SKU_CODE_DUPLICATE` | 规格编码已存在 | 撞 `uk_ext_mall_sku_tenant_code_del` |
| `128015` | `STOCK_INSUFFICIENT` | 商品库存不足，请调整数量后重试 | 预览超库或下单原子条件扣库影响行数为 `0` |
| `128016` | `CART_LIMIT_EXCEEDED` | 购物车商品种类已达上限 | 超过 `max-cart-items`（默认 `50`） |
| `128017` | `CART_ITEM_INVALID` | 购物车中无有效可结算商品 | 勾选为空或含已下架/已删/无货 SKU |
| `128018` | `ADDRESS_NOT_FOUND` | 收货地址不存在 | 地址更新/删除/下单传入非本人或不存在地址 |
| `128019` | `ADDRESS_LIMIT_EXCEEDED` | 收货地址数量已达上限 | 超过 `max-addresses`（默认 `20`） |
| `128020` | `ITEM_QTY_INVALID` | 商品购买数量须在 1 到 99 之间 | 超过 `max-item-qty` 或非正整数 |
| `128021` | `ORDER_NOT_FOUND` | 订单不存在 | 按订单号或主键查无记录/非当前会员订单 |
| `128022` | `ORDER_STATE_NOT_ALLOWED` | 当前订单状态不支持此操作 | 非待付取消/支付、非待发发货、非已发确认收货等 |
| `128023` | `ORDER_PRICE_CHANGED` | 商品价格已变动，请确认最新金额后重新提交 | 提交订单传入 `expectedPayAmount` 与服务端实算不符 |
| `128024` | `ORDER_DUPLICATE_SUBMIT` | 订单已提交，请勿重复操作 | 命中 `clientOrderToken` 去重键或幂等拦截 |
| `128025` | `ORDER_EXPIRED` | 订单已超时关闭，请重新下单 | 支付发起前惰性检测到已过 `expire_time` 并已关单 |
| `128026` | `ORDER_HAS_ACTIVE_AFTER_SALE` | 该订单存在处理中的售后申请，暂不能发货或重复操作 | `PENDING_SHIP` 有在途售后尝试发货或重复确认收货 |
| `128027` | `PAY_SERVICE_UNAVAILABLE` | 支付服务未启用，暂不支持在线支付或退款 | `PayGatewayService#isAvailable()` 为 `false` |
| `128028` | `PAY_OPENID_REQUIRED` | 请先绑定微信账号后再使用微信支付 | `WECHAT_PAY + JSAPI` 无法解析当前会员 `openId` |
| `128029` | `MOCK_PAY_DISABLED` | 模拟支付未启用或当前环境禁止使用 | 非生产开关关闭或生产硬熔断拦截 |
| `128030` | `AFTER_SALE_NOT_FOUND` | 售后申请单不存在 | 查询/审核/退货/撤销命中无效或越权售后单 |
| `128031` | `AFTER_SALE_DUPLICATE` | 该订单已存在进行中的售后申请 | 同订单并发/重复发起在途售后 |
| `128032` | `AFTER_SALE_WINDOW_EXPIRED` | 订单已超过售后申请有效期 | `COMPLETED` 订单超过 `after-sale-window-days` |
| `128033` | `AFTER_SALE_STATE_NOT_ALLOWED` | 当前售后状态不支持此操作 | 非 `APPLIED` 审批、非 `APPROVED` 退货/收货、已发起退款撤销等 |
| `128034` | `AFTER_SALE_EVIDENCE_INVALID` | 售后凭证图片不合法或超过张数上限 | 超过 `6` 张、路径越权或非本人私有前缀 |

---

## 4. 数据建模、双库 Flyway 迁移与确定性种子（顺位 `270`）

- 迁移位置：`ateng-solid-ext-mall/src/main/resources/db/migration/ext_mall/{mysql,postgresql}/V1.0.0__ext_mall_init.sql`
- 全表携带 `tenant_id BIGINT NOT NULL DEFAULT 0`；全部索引带表简名前缀（兼容 H2 全局索引作用域）；金额统一 `DECIMAL(12,2)`；开关列统一 `TINYINT`（MySQL）/ `SMALLINT`（PostgreSQL）并映射 Java `Integer`。

### 4.1 MySQL 8.x 建表脚本（9 张核心表）

```sql
CREATE TABLE IF NOT EXISTS ext_mall_banner (
    id           BIGINT       NOT NULL COMMENT '主键ID（雪花ID）',
    tenant_id    BIGINT       NOT NULL DEFAULT 0 COMMENT '所属租户ID',
    title        VARCHAR(120) NOT NULL COMMENT '轮播标题',
    image_url    VARCHAR(512) NOT NULL COMMENT '图片相对对象键或HTTPS外链',
    link_type    VARCHAR(32)  NOT NULL DEFAULT 'NONE' COMMENT '站内白名单跳转类型（PRODUCT / CATEGORY / NONE）',
    link_target  VARCHAR(64)  NULL COMMENT '跳转目标ID（SPU或分类雪花ID字符串）',
    sort         INT          NOT NULL DEFAULT 0 COMMENT '排序号（升序）',
    status       TINYINT      NOT NULL DEFAULT 0 COMMENT '状态（0启用 1停用）',
    create_by    VARCHAR(64)  NOT NULL DEFAULT 'SYSTEM' COMMENT '创建人',
    create_time  DATETIME     NOT NULL COMMENT '创建时间',
    update_by    VARCHAR(64)  NOT NULL DEFAULT 'SYSTEM' COMMENT '更新人',
    update_time  DATETIME     NOT NULL COMMENT '更新时间',
    deleted      BIGINT       NOT NULL DEFAULT 0 COMMENT '逻辑删除标识',
    PRIMARY KEY (id),
    KEY idx_ext_mall_bnr_tenant_sort (tenant_id, status, sort)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='商城首页轮播配置表';

CREATE TABLE IF NOT EXISTS ext_mall_category (
    id            BIGINT       NOT NULL COMMENT '主键ID（雪花ID）',
    tenant_id     BIGINT       NOT NULL DEFAULT 0 COMMENT '所属租户ID',
    parent_id     BIGINT       NOT NULL DEFAULT 0 COMMENT '父分类ID（0为一级分类，最多两级）',
    category_name VARCHAR(64)  NOT NULL COMMENT '分类名称',
    icon_url      VARCHAR(512) NULL COMMENT '图标相对对象键或HTTPS外链',
    sort          INT          NOT NULL DEFAULT 0 COMMENT '排序号（升序）',
    status        TINYINT      NOT NULL DEFAULT 0 COMMENT '状态（0启用 1停用）',
    create_by     VARCHAR(64)  NOT NULL DEFAULT 'SYSTEM' COMMENT '创建人',
    create_time   DATETIME     NOT NULL COMMENT '创建时间',
    update_by     VARCHAR(64)  NOT NULL DEFAULT 'SYSTEM' COMMENT '更新人',
    update_time   DATETIME     NOT NULL COMMENT '更新时间',
    deleted       BIGINT       NOT NULL DEFAULT 0 COMMENT '逻辑删除标识',
    PRIMARY KEY (id),
    UNIQUE KEY uk_ext_mall_cat_parent_name_del (tenant_id, parent_id, category_name, deleted),
    KEY idx_ext_mall_cat_tenant_parent (tenant_id, parent_id, status, sort)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='商城两级商品分类表';

CREATE TABLE IF NOT EXISTS ext_mall_spu (
    id                 BIGINT        NOT NULL COMMENT '主键ID（雪花ID）',
    tenant_id          BIGINT        NOT NULL DEFAULT 0 COMMENT '所属租户ID',
    spu_code           VARCHAR(64)   NOT NULL COMMENT '商品编码（租户内未删唯一，留空生成SPU+雪花ID）',
    spu_name           VARCHAR(160)  NOT NULL COMMENT '商品名称',
    subtitle           VARCHAR(255)  NULL COMMENT '商品副标题/卖点',
    category_id        BIGINT        NOT NULL COMMENT '所属分类ID（一级或二级）',
    spec_mode          VARCHAR(16)   NOT NULL DEFAULT 'SINGLE' COMMENT '规格模式（SINGLE / MULTI）',
    spec_schema_json   TEXT          NOT NULL COMMENT '多规格维度定义JSON（单规格为[]）',
    cover_url          VARCHAR(512)  NOT NULL COMMENT '主封面图相对对象键或HTTPS外链',
    slider_images_json TEXT          NOT NULL COMMENT '轮播图数组JSON（仅存对象键或HTTPS外链）',
    detail_blocks_json TEXT          NOT NULL COMMENT '纯结构化详情图文块JSON（禁存HTML）',
    min_price          DECIMAL(12,2) NOT NULL DEFAULT 0.00 COMMENT '启用SKU最低售价快照（元）',
    max_price          DECIMAL(12,2) NOT NULL DEFAULT 0.00 COMMENT '启用SKU最高售价快照（元）',
    sales_count        INT           NOT NULL DEFAULT 0 COMMENT '净销量展示快照（支付加/退款减，下限0）',
    is_recommended     TINYINT       NOT NULL DEFAULT 0 COMMENT '是否首页推荐（0否 1是）',
    sale_status        VARCHAR(16)   NOT NULL DEFAULT 'DRAFT' COMMENT '上架状态（DRAFT / ON_SALE / OFF_SALE）',
    sort               INT           NOT NULL DEFAULT 0 COMMENT '排序号（升序）',
    version            INT           NOT NULL DEFAULT 0 COMMENT '乐观锁版本号',
    create_by          VARCHAR(64)   NOT NULL DEFAULT 'SYSTEM' COMMENT '创建人',
    create_time        DATETIME      NOT NULL COMMENT '创建时间',
    update_by          VARCHAR(64)   NOT NULL DEFAULT 'SYSTEM' COMMENT '更新人',
    update_time        DATETIME      NOT NULL COMMENT '更新时间',
    deleted            BIGINT        NOT NULL DEFAULT 0 COMMENT '逻辑删除标识',
    PRIMARY KEY (id),
    UNIQUE KEY uk_ext_mall_spu_tenant_code_del (tenant_id, spu_code, deleted),
    KEY idx_ext_mall_spu_tenant_sale (tenant_id, sale_status, is_recommended, sort),
    KEY idx_ext_mall_spu_tenant_cat (tenant_id, category_id, sale_status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='商城商品SPU主表';

CREATE TABLE IF NOT EXISTS ext_mall_sku (
    id               BIGINT        NOT NULL COMMENT '主键ID（雪花ID）',
    tenant_id        BIGINT        NOT NULL DEFAULT 0 COMMENT '所属租户ID',
    spu_id           BIGINT        NOT NULL COMMENT '所属SPU主键',
    sku_code         VARCHAR(64)   NOT NULL COMMENT 'SKU编码（租户内未删唯一，留空生成SKU+雪花ID）',
    spec_label       VARCHAR(160)  NOT NULL COMMENT '规格拼接展示文案（单规格为“默认规格”）',
    spec_values_json VARCHAR(512)  NOT NULL COMMENT '规格键值数组JSON（单规格为[]）',
    price            DECIMAL(12,2) NOT NULL COMMENT '销售单价（元）',
    market_price     DECIMAL(12,2) NULL COMMENT '划线参考价（元）',
    stock            INT           NOT NULL DEFAULT 0 COMMENT '可售原子扣减库存（无冗余locked_stock）',
    sold_count       INT           NOT NULL DEFAULT 0 COMMENT '净已售计数（支付加/退款减，下限0）',
    image_url        VARCHAR(512)  NULL COMMENT 'SKU专属图相对对象键或HTTPS外链',
    status           TINYINT       NOT NULL DEFAULT 0 COMMENT '状态（0启用 1停用）',
    version          INT           NOT NULL DEFAULT 0 COMMENT '乐观锁版本号',
    create_by        VARCHAR(64)   NOT NULL DEFAULT 'SYSTEM' COMMENT '创建人',
    create_time      DATETIME      NOT NULL COMMENT '创建时间',
    update_by        VARCHAR(64)   NOT NULL DEFAULT 'SYSTEM' COMMENT '更新人',
    update_time      DATETIME      NOT NULL COMMENT '更新时间',
    deleted          BIGINT        NOT NULL DEFAULT 0 COMMENT '逻辑删除标识',
    PRIMARY KEY (id),
    UNIQUE KEY uk_ext_mall_sku_tenant_code_del (tenant_id, sku_code, deleted),
    KEY idx_ext_mall_sku_tenant_spu (tenant_id, spu_id, status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='商城商品规格SKU表';

CREATE TABLE IF NOT EXISTS ext_mall_cart_item (
    id          BIGINT      NOT NULL COMMENT '主键ID（雪花ID）',
    tenant_id   BIGINT      NOT NULL DEFAULT 0 COMMENT '所属租户ID',
    member_id   BIGINT      NOT NULL COMMENT '会员ID（ext_member_user.id）',
    spu_id      BIGINT      NOT NULL COMMENT '所属SPU主键',
    sku_id      BIGINT      NOT NULL COMMENT '规格SKU主键',
    qty         INT         NOT NULL COMMENT '加购数量（1~99）',
    selected    TINYINT     NOT NULL DEFAULT 1 COMMENT '是否勾选（0否 1是）',
    create_by   VARCHAR(64) NOT NULL DEFAULT 'SYSTEM' COMMENT '创建人',
    create_time DATETIME    NOT NULL COMMENT '创建时间',
    update_by   VARCHAR(64) NOT NULL DEFAULT 'SYSTEM' COMMENT '更新人',
    update_time DATETIME    NOT NULL COMMENT '更新时间',
    PRIMARY KEY (id),
    UNIQUE KEY uk_ext_mall_cart_member_sku (tenant_id, member_id, sku_id),
    KEY idx_ext_mall_cart_member_time (tenant_id, member_id, update_time)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='商城会员购物车表（无软删物理表）';

CREATE TABLE IF NOT EXISTS ext_mall_address (
    id             BIGINT       NOT NULL COMMENT '主键ID（雪花ID）',
    tenant_id      BIGINT       NOT NULL DEFAULT 0 COMMENT '所属租户ID',
    member_id      BIGINT       NOT NULL COMMENT '会员ID（ext_member_user.id）',
    receiver_name  VARCHAR(64)  NOT NULL COMMENT '收货人姓名',
    receiver_phone VARCHAR(128) NOT NULL COMMENT '收货手机号（DeterministicEncryptTypeHandler加密）',
    province_name  VARCHAR(64)  NOT NULL COMMENT '省份名称',
    province_code  VARCHAR(16)  NULL COMMENT '省份行政编码（可选）',
    city_name      VARCHAR(64)  NOT NULL COMMENT '城市名称',
    city_code      VARCHAR(16)  NULL COMMENT '城市行政编码（可选）',
    district_name  VARCHAR(64)  NOT NULL COMMENT '区县名称',
    district_code  VARCHAR(16)  NULL COMMENT '区县行政编码（可选）',
    detail_address VARCHAR(255) NOT NULL COMMENT '详细门牌地址',
    is_default     TINYINT      NOT NULL DEFAULT 0 COMMENT '是否默认地址（0否 1是）',
    create_by      VARCHAR(64)  NOT NULL DEFAULT 'SYSTEM' COMMENT '创建人',
    create_time    DATETIME     NOT NULL COMMENT '创建时间',
    update_by      VARCHAR(64)  NOT NULL DEFAULT 'SYSTEM' COMMENT '更新人',
    update_time    DATETIME     NOT NULL COMMENT '更新时间',
    deleted        BIGINT       NOT NULL DEFAULT 0 COMMENT '逻辑删除标识',
    PRIMARY KEY (id),
    KEY idx_ext_mall_addr_member_def (tenant_id, member_id, is_default)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='商城会员收货地址表';

CREATE TABLE IF NOT EXISTS ext_mall_order (
    id                BIGINT        NOT NULL COMMENT '主键ID（雪花ID）',
    tenant_id         BIGINT        NOT NULL DEFAULT 0 COMMENT '所属租户ID',
    order_no          VARCHAR(64)   NOT NULL COMMENT '全局唯一商城订单号（MO+雪花ID）',
    member_id         BIGINT        NOT NULL COMMENT '下单会员ID',
    status            VARCHAR(24)   NOT NULL COMMENT '订单主状态（PENDING_PAY/PENDING_SHIP/SHIPPED/COMPLETED/CLOSED）',
    after_sale_status VARCHAR(24)   NOT NULL DEFAULT 'NONE' COMMENT '正交售后状态（NONE/IN_PROGRESS/REFUNDED）',
    goods_amount      DECIMAL(12,2) NOT NULL COMMENT '商品总金额（元）',
    freight_amount    DECIMAL(12,2) NOT NULL DEFAULT 0.00 COMMENT '运费金额（首期固定0.00默认包邮）',
    pay_amount        DECIMAL(12,2) NOT NULL COMMENT '实付/应付总金额（元）',
    receiver_name     VARCHAR(64)   NOT NULL COMMENT '收货人姓名快照',
    receiver_phone    VARCHAR(128)  NOT NULL COMMENT '收货手机号快照（DeterministicEncryptTypeHandler加密）',
    receiver_region   VARCHAR(192)  NOT NULL COMMENT '省市区拼接快照',
    receiver_address  VARCHAR(255)  NOT NULL COMMENT '详细地址快照',
    buyer_remark      VARCHAR(255)  NULL COMMENT '买家留言',
    merchant_remark   VARCHAR(500)  NULL COMMENT '后台商家备注',
    pay_order_no      VARCHAR(64)   NULL COMMENT '当前关联ext_pay支付单号',
    pay_channel       VARCHAR(32)   NULL COMMENT '支付渠道（WECHAT_PAY / MOCK 等）',
    pay_time          DATETIME      NULL COMMENT '支付成功时间',
    pay_anomaly       TINYINT       NOT NULL DEFAULT 0 COMMENT '极端迟到支付异常标记（0正常 1需人工核退）',
    expire_time       DATETIME      NOT NULL COMMENT '未支付自动关单截止时间',
    ship_company      VARCHAR(64)   NULL COMMENT '物流公司名称',
    ship_no           VARCHAR(64)   NULL COMMENT '物流运单号',
    ship_time         DATETIME      NULL COMMENT '商家发货时间',
    receive_time      DATETIME      NULL COMMENT '确认收货完成时间',
    close_time        DATETIME      NULL COMMENT '订单关闭时间',
    close_reason      VARCHAR(255)  NULL COMMENT '关单原因（取消/超时/售后退款完成）',
    version           INT           NOT NULL DEFAULT 0 COMMENT '乐观锁版本号',
    create_by         VARCHAR(64)   NOT NULL DEFAULT 'SYSTEM' COMMENT '创建人',
    create_time       DATETIME      NOT NULL COMMENT '创建时间',
    update_by         VARCHAR(64)   NOT NULL DEFAULT 'SYSTEM' COMMENT '更新人',
    update_time       DATETIME      NOT NULL COMMENT '更新时间',
    deleted           BIGINT        NOT NULL DEFAULT 0 COMMENT '逻辑删除标识',
    PRIMARY KEY (id),
    UNIQUE KEY uk_ext_mall_ord_no (order_no),
    KEY idx_ext_mall_ord_tenant_mem (tenant_id, member_id, create_time),
    KEY idx_ext_mall_ord_tenant_stat (tenant_id, status, after_sale_status, create_time),
    KEY idx_ext_mall_ord_expire_scan (status, expire_time, id),
    KEY idx_ext_mall_ord_auto_recv (status, after_sale_status, ship_time, id),
    KEY idx_ext_mall_ord_pay_no (tenant_id, pay_order_no),
    KEY idx_ext_mall_ord_phone (tenant_id, receiver_phone)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='商城订单主表';

CREATE TABLE IF NOT EXISTS ext_mall_order_item (
    id          BIGINT        NOT NULL COMMENT '主键ID（雪花ID）',
    tenant_id   BIGINT        NOT NULL DEFAULT 0 COMMENT '所属租户ID',
    order_id    BIGINT        NOT NULL COMMENT '所属订单主键',
    order_no    VARCHAR(64)   NOT NULL COMMENT '所属订单号快照',
    spu_id      BIGINT        NOT NULL COMMENT '商品SPU主键快照',
    sku_id      BIGINT        NOT NULL COMMENT '规格SKU主键快照',
    spu_name    VARCHAR(160)  NOT NULL COMMENT '下单时商品标题快照',
    spec_label  VARCHAR(160)  NOT NULL COMMENT '下单时规格文案快照',
    image_url   VARCHAR(512)  NOT NULL COMMENT '下单时主图相对对象键或HTTPS外链快照',
    unit_price  DECIMAL(12,2) NOT NULL COMMENT '下单时单价快照（元）',
    qty         INT           NOT NULL COMMENT '购买数量',
    subtotal    DECIMAL(12,2) NOT NULL COMMENT '小计金额快照（元）',
    PRIMARY KEY (id),
    KEY idx_ext_mall_oi_tenant_ord (tenant_id, order_id),
    KEY idx_ext_mall_oi_tenant_spu (tenant_id, spu_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='商城订单明细不可变快照表（无软删）';

CREATE TABLE IF NOT EXISTS ext_mall_after_sale (
    id                  BIGINT        NOT NULL COMMENT '主键ID（雪花ID）',
    tenant_id           BIGINT        NOT NULL DEFAULT 0 COMMENT '所属租户ID',
    after_sale_no       VARCHAR(64)   NOT NULL COMMENT '全局唯一售后单号（MA+雪花ID）',
    order_id            BIGINT        NOT NULL COMMENT '关联商城订单主键',
    order_no            VARCHAR(64)   NOT NULL COMMENT '关联商城订单号',
    member_id           BIGINT        NOT NULL COMMENT '申请会员ID',
    after_sale_type     VARCHAR(24)   NOT NULL COMMENT '售后类型（REFUND_ONLY / RETURN_REFUND）',
    status              VARCHAR(24)   NOT NULL COMMENT '售后状态（APPLIED/APPROVED/REJECTED/REFUNDING/REFUNDED/CANCELED）',
    refund_amount       DECIMAL(12,2) NOT NULL COMMENT '整单申请退款金额（元）',
    reason              VARCHAR(255)  NOT NULL COMMENT '申请原因',
    description         VARCHAR(500)  NULL COMMENT '补充说明',
    evidence_json       TEXT          NOT NULL COMMENT '私有凭证图对象键数组JSON（最多6张）',
    return_instructions VARCHAR(500)  NULL COMMENT '商家退货收件地址与寄回说明',
    return_company      VARCHAR(64)   NULL COMMENT '买家回填退货物流公司',
    return_no           VARCHAR(64)   NULL COMMENT '买家回填退货物流单号',
    audit_remark        VARCHAR(500)  NULL COMMENT '商家审核意见或驳回原因',
    audit_time          DATETIME      NULL COMMENT '审核时间',
    pay_refund_no       VARCHAR(64)   NULL COMMENT '关联ext_pay退款单号',
    out_refund_biz_no   VARCHAR(96)   NULL COMMENT '当前重试幂等流水号（{afterSaleNo}-R{retrySeq}）',
    retry_seq           INT           NOT NULL DEFAULT 0 COMMENT '退款发起重试序号',
    refund_fail_reason  VARCHAR(500)  NULL COMMENT '退款失败原因摘要',
    refund_time         DATETIME      NULL COMMENT '退款完成时间',
    version             INT           NOT NULL DEFAULT 0 COMMENT '乐观锁版本号',
    create_by           VARCHAR(64)   NOT NULL DEFAULT 'SYSTEM' COMMENT '创建人',
    create_time         DATETIME      NOT NULL COMMENT '创建时间',
    update_by           VARCHAR(64)   NOT NULL DEFAULT 'SYSTEM' COMMENT '更新人',
    update_time         DATETIME      NOT NULL COMMENT '更新时间',
    deleted             BIGINT        NOT NULL DEFAULT 0 COMMENT '逻辑删除标识',
    PRIMARY KEY (id),
    UNIQUE KEY uk_ext_mall_as_no (after_sale_no),
    KEY idx_ext_mall_as_tenant_ord (tenant_id, order_id, status),
    KEY idx_ext_mall_as_tenant_mem (tenant_id, member_id, create_time),
    KEY idx_ext_mall_as_tenant_stat (tenant_id, status, create_time),
    KEY idx_ext_mall_as_refund_scan (status, update_time, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='商城整单售后退款台账表';
```

### 4.2 PostgreSQL 15+ 对称说明、实体基类与标准 ANSI 库存 SQL

- **PostgreSQL 对称迁移**：`postgresql/V1.0.0__ext_mall_init.sql` 保持表名、列名、约束与索引名完全一致；`TINYINT` 替换 `SMALLINT`、`DATETIME` 替换 `TIMESTAMP`、注释改用 `COMMENT ON COLUMN`。
- **实体基类与注解规范**：
  - `ext_mall_banner`、`ext_mall_category`、`ext_mall_address` 继承 `BaseLogicEntity implements TenantAware<Long>`；
  - `ext_mall_spu`、`ext_mall_sku`、`ext_mall_order`、`ext_mall_after_sale` 继承 `BaseFullEntity implements TenantAware<Long>`（含 `@Version` 乐观锁）；
  - `ext_mall_cart_item` 继承 `BaseEntity implements TenantAware<Long>`（无软删物理表）；
  - `ext_mall_order_item` 继承 `BaseIdEntity implements TenantAware<Long>`（无软删不可变快照表）；
  - `ext_mall_address.receiverPhone` 与 `ext_mall_order.receiverPhone` 标注 `@FieldEncrypt(deterministic = true)`、`@TableField(typeHandler = DeterministicEncryptTypeHandler.class)` 及 `@ToString.Exclude`；所有 0/1 开关列映射 Java `Integer`。
- **跨库标准 ANSI 原子扣库与安全销量回减**：
  - 扣库存：`UPDATE ext_mall_sku SET stock = stock - #{qty} WHERE tenant_id = #{tenantId} AND id = #{skuId} AND status = 0 AND deleted = 0 AND stock >= #{qty}`（影响行数 `0` 立即抛出 `128015` 整单回滚）；
  - 回库存：`UPDATE ext_mall_sku SET stock = stock + #{qty} WHERE tenant_id = #{tenantId} AND id = #{skuId}`;
  - 扣销量防负数：`UPDATE ext_mall_sku SET sold_count = CASE WHEN sold_count >= #{qty} THEN sold_count - #{qty} ELSE 0 END WHERE tenant_id = #{tenantId} AND id = #{skuId}`（`ext_mall_spu.sales_count` 同理，100% ANSI SQL 零方言依赖）。

### 4.3 确定性菜单与按钮权限种子（`67000 ~ 67504`，预留号段 `67000 ~ 67999`，全量 `platform_only = 0`）

双库迁移脚本采用 `WHERE NOT EXISTS (SELECT 1 FROM sys_menu WHERE id = ...)` 幂等插入，全部命中 `ExtensionMenuMatcher` 三前缀（`/ext/mall`、`ext/mall/`、`ext:mall:`）：

| ID | 父 ID | 类型 | 标题 | 路由路径 `path` | 组件 `component` | 权限标识 `perms` |
| :---: | :---: | :---: | :--- | :--- | :--- | :--- |
| `67000` | `0` | `M` | 商城管理 | `/ext/mall` | `NULL`（重定向 `/ext/mall/products`） | `NULL` |
| `67100` | `67000` | `C` | 首页配置 | `/ext/mall/banners` | `ext/mall/banners/index` | `ext:mall:banner:list` |
| `67101` | `67100` | `F` | 新增轮播 | `NULL` | `NULL` | `ext:mall:banner:create` |
| `67102` | `67100` | `F` | 编辑与启停轮播 | `NULL` | `NULL` | `ext:mall:banner:update` |
| `67103` | `67100` | `F` | 删除轮播 | `NULL` | `NULL` | `ext:mall:banner:delete` |
| `67200` | `67000` | `C` | 商品分类 | `/ext/mall/categories` | `ext/mall/categories/index` | `ext:mall:category:list` |
| `67201` | `67200` | `F` | 新增分类 | `NULL` | `NULL` | `ext:mall:category:create` |
| `67202` | `67200` | `F` | 编辑与启停分类 | `NULL` | `NULL` | `ext:mall:category:update` |
| `67203` | `67200` | `F` | 删除分类 | `NULL` | `NULL` | `ext:mall:category:delete` |
| `67300` | `67000` | `C` | 商品管理 | `/ext/mall/products` | `ext/mall/products/index` | `ext:mall:product:list` |
| `67301` | `67300` | `F` | 新增商品 | `NULL` | `NULL` | `ext:mall:product:create` |
| `67302` | `67300` | `F` | 编辑商品 | `NULL` | `NULL` | `ext:mall:product:update` |
| `67303` | `67300` | `F` | 删除商品 | `NULL` | `NULL` | `ext:mall:product:delete` |
| `67304` | `67300` | `F` | 商品上下架 | `NULL` | `NULL` | `ext:mall:product:status` |
| `67305` | `67300` | `F` | 快捷调库存 | `NULL` | `NULL` | `ext:mall:product:stock` |
| `67400` | `67000` | `C` | 订单管理 | `/ext/mall/orders` | `ext/mall/orders/index` | `ext:mall:order:list` |
| `67401` | `67400` | `F` | 订单详情查询 | `NULL` | `NULL` | `ext:mall:order:query` |
| `67402` | `67400` | `F` | 订单发货与改物流 | `NULL` | `NULL` | `ext:mall:order:ship` |
| `67403` | `67400` | `F` | 订单商家备注 | `NULL` | `NULL` | `ext:mall:order:remark` |
| `67500` | `67000` | `C` | 售后退款 | `/ext/mall/after-sales` | `ext/mall/after-sales/index` | `ext:mall:after-sale:list` |
| `67501` | `67500` | `F` | 售后详情查询 | `NULL` | `NULL` | `ext:mall:after-sale:query` |
| `67502` | `67500` | `F` | 售后审核 | `NULL` | `NULL` | `ext:mall:after-sale:audit` |
| `67503` | `67500` | `F` | 确认退货并退款 | `NULL` | `NULL` | `ext:mall:after-sale:confirm-receive` |
| `67504` | `67500` | `F` | 同步退款状态 | `NULL` | `NULL` | `ext:mall:after-sale:sync-refund` |

---

## 5. 核心交易状态机、并发扣库、事件闭环、扫表与全量接口契约

### 5.1 订单主状态与售后状态机、库存销量真值表

```mermaid
stateDiagram-v2
    [*] --> PENDING_PAY: 下单原子扣库存 (after_sale=NONE)
    PENDING_PAY --> PENDING_SHIP: 支付成功/补单 (+销量)
    PENDING_PAY --> CLOSED: 买家取消/超时关单 (回补库存)
    PENDING_SHIP --> SHIPPED: 商家发货 (无在途售后)
    PENDING_SHIP --> CLOSED: REFUND_ONLY 退款成功 (回补库存, -销量, after_sale=REFUNDED)
    SHIPPED --> COMPLETED: 买家确认/7天自动收货 (无在途售后)
    SHIPPED --> CLOSED: RETURN_REFUND 退款成功 (不回库, -销量, after_sale=REFUNDED)
    COMPLETED --> CLOSED: RETURN_REFUND 窗口内退款成功 (不回库, -销量, after_sale=REFUNDED)
```

| 触发事件 | `order.status` | `after_sale_status` | SKU `stock` | SPU/SKU 销量 |
| :--- | :--- | :--- | :---: | :---: |
| 下单成功 | `PENDING_PAY` | `NONE` | `-qty` | 不变 |
| 未付取消 / 超时关单 | `CLOSED` | `NONE` | `+qty` | 不变 |
| 支付成功 / 扫表补单 | `PENDING_SHIP` | `NONE` | 不变 | `+qty` |
| `REFUND_ONLY` 退款成功 | `CLOSED`（`售后退款完成`） | `REFUNDED` | **`+qty`** | `-qty`（下限 `0`） |
| `RETURN_REFUND` 退款成功 | `CLOSED`（`售后退款完成`） | `REFUNDED` | **不变（人工质检）** | `-qty`（下限 `0`） |

- **单号规范（零发号器）**：订单号 `"MO" + IdWorker.getIdStr()`、售后单号 `"MA" + IdWorker.getIdStr()`、未填 SPU/SKU 编码时自动生成 `"SPU" / "SKU" + IdWorker.getIdStr()`。
- **双套餐门禁**：多租户开启且有效租户 `!= 0L` 时，`/app/mall/public/**` 与 `/app/mall/**` 均通过 `RemoteExtensionService#resolveTenantGrantedExtensions(tenantId, List.of("member", "mall"))` 校验同时获授两项扩展，否则抛 `128001`。
- **商品与分类删除护栏**：分类存在未删子分类或任意未删 SPU 时禁删（`128007`）；SPU 处于 `ON_SALE` 或关联存在在途订单（`PENDING_PAY`/`PENDING_SHIP`/`SHIPPED`）或进行中售后（`APPLIED`/`APPROVED`/`REFUNDING`）时禁删（`128011`），历史终态订单因有不可变快照不阻断已下架商品软删。

### 5.2 结算与下单防重防死锁引擎

1. **双源模式**：`POST /app/mall/orders/preview` 与 `POST /app/mall/orders` 均支持 `source = "CART"`（读取当前会员勾选购物车项，成单同事务删除对应行）与 `source = "DIRECT_BUY"`（仅接收 `skuId + qty`，不动购物车）。
2. **零前端传价与防跳价**：严格以库内实时 `ext_mall_sku.price` 乘以 `qty` 计算 `goodsAmount`，固定 `freightAmount = 0.00`，`payAmount = goodsAmount`；提交订单可选传 `expectedPayAmount`，服务端实算不一致立即抛 `128023` 拦截。
3. **防重提交**：控制器标注 `@Idempotent`；同时支持可选 `clientOrderToken`，在提交前按 `mall:order-token:{tenantId}:{memberId}:{token}` 写入短 TTL（默认 `300s`）去重标记（Redis 或有界内存降级），重复请求抛 `128024`（仅在下单事务异常回滚时释放以便重试）。
4. **防死锁有序原子扣库**：提交前将待购明细按 **`skuId` 升序排序**，逐条执行带 `stock >= qty` 条件的 ANSI 原子更新，任一行更新数为 `0` 即抛 `128015` 整单事务回滚；同事务落库订单主表、`ext_mall_order_item` 不可变快照与清理 `CART` 已购行。

### 5.3 支付发起、重拉支付、受控 `mock-pay` 与先查后关算法

1. **默认商户与 `openId` 解析**：
   - `POST /app/mall/orders/{orderNo}/pay` 接收 `{ channel: "WECHAT_PAY" | "MOCK", tradeScene?: "JSAPI" | "H5", appId? }`（`X-Mp-App-Id` 头优先），默认向 `PayGatewayService#unifiedPay` 传 `merchantCode = null`（可选配置 `pay-merchant-code` 覆写）；
   - 选择 `WECHAT_PAY` + `JSAPI` 时调用 `RemoteMemberService#findMemberOpenId(tenantId, memberId, "WECHAT_MP", effectiveAppId)`（缺省 `appId` 时通过 `listMemberIdentities` 回落最近登录的 `WECHAT_MP` 身份），为空则抛 `128028`。
2. **过期计算与重拉切换**：
   - `unifiedPay` 透传 `expireMinutes = Math.max(5, ceil(remainingSeconds / 60))`；若剩余时间 `<= 0` 先执行惰性关单并抛 `128025`；
   - 同渠道重拉支付直接复用 `ext-pay` 既有凭据；切换渠道时在事务外先调用先查后关尝试安全关闭旧 `pay_order_no`（若查到旧单已 `SUCCESS` 立即补推进 `PENDING_SHIP` 并拒绝新开单），确认未付后再发起新支付并更新 `ext_mall_order.pay_order_no`。
3. **取消与超时关单“先查后关”防 `126010` 算法**：
   - 对单笔 `PENDING_PAY` 订单加互斥锁 `mall:lock:order:{orderNo}`；
   - 若 `pay_order_no` 非空且 `payGatewayService.isAvailable()`：先事务外调用 `queryOrder(new PayOrderQueryCommand(tenantId, payOrderNo, true))`；
     - 返回 `SUCCESS`：调用补单服务幂等推进 `PENDING_SHIP`（`+销量`），返回未关单；
     - 返回 `WAITING`：事务外调用 `closeOrder(...)`，若并发抛出支付单状态异常（`126010`），再次 `queryOrder` 复核是否已付，已付则补推进，否则继续；
     - 返回 `CLOSED` / `EXPIRED`：直接跳过 `closeOrder`。
   - 确认未付后开启短事务 CAS（`WHERE status = 'PENDING_PAY'`）置 `status = 'CLOSED'`、写入 `close_time`/`close_reason`，按 `skuId` 升序原子回补库存。

### 5.4 `ext-pay` 领域事件监听（独立新事务幂等）

`MallPayEventListener` 对全部事件使用 `@EventListener` + 过滤 `"MALL_ORDER".equals(event.getBizType())` + **`@Transactional(propagation = Propagation.REQUIRES_NEW)`** + `TenantContextHolder.runWithTenant(event.getTenantId(), ...)`：

1. **`PaySucceededEvent`**：按 `(tenantId, bizOrderNo)` 查单——`PENDING_PAY` 时 CAS 置 `PENDING_SHIP`、`pay_order_no`/`pay_channel`/`pay_time` 并累加销量；已 `PENDING_SHIP`/`SHIPPED`/`COMPLETED` 时幂等忽略；若已 **`CLOSED`**，置 `pay_anomaly = 1`、记录关联支付单号/渠道/时间并打印 `ERROR` 高优告警交运营人工核退（不自动出账）。
2. **`PayClosedEvent`**：仅当 `closeStatus == PayOrderState.EXPIRED`、`event.getPayOrderNo()` 匹配当前 `order.pay_order_no`、订单仍为 `PENDING_PAY` 且当前时间已超过 `expire_time` 时，CAS 关闭商城单并回补库存。
3. **`PayRefundedEvent`**：按 `(tenantId, bizOrderNo)` 与 `refundNo` 定位 `ext_mall_after_sale`，CAS 置 `REFUNDED` 与 `refund_time`；同事务按类型决定库存回补（仅 `REFUND_ONLY` 回补 `stock`，`RETURN_REFUND` 不回库）、安全扣减 SPU/SKU 销量，并将主单置 `status = CLOSED`、`close_reason = "售后退款完成"`、`after_sale_status = REFUNDED`。

### 5.5 统一 `60s` 扫表调度器（`MallOrderMaintenanceScheduler`）

采用双层锁（Redis 调度锁，无 Redis 退化本地 `ReentrantLock`；单笔订单/售后互斥锁），在 `TenantContextHolder.runWithoutTenant` 下使用 `new Page<>(1, batchSize, false)` 无 `COUNT` 分批执行：

1. **超期未付关单与补单**：扫 `status = 'PENDING_PAY' AND expire_time <= now`，按 `expire_time ASC, id ASC` 逐笔走第 5.3 节“先查后关”闭环；
2. **`REFUNDING` 售后退款主动同步补偿**：扫 `status = 'REFUNDING' AND update_time <= now - refundSyncGraceSeconds` 且 `pay_refund_no IS NOT NULL`，逐笔调 `payGatewayService.queryRefund(new PayRefundQueryCommand(tenantId, payRefundNo, true))`；若返回 `SUCCESS` 幂等收敛 `REFUNDED`（执行同第 5.4 节闭环），若返回 `FAILED` 记录 `refund_fail_reason` 并回退至可重试态（`REFUND_ONLY` 回 `APPLIED`、`RETURN_REFUND` 回 `APPROVED`），再次触发退款递增 `retry_seq` 生成新 `outRefundBizNo = "{afterSaleNo}-R{retrySeq}"`；
3. **发货满期自动确认收货**：仅当 `auto-receive-days > 0` 时，扫 `status = 'SHIPPED' AND after_sale_status = 'NONE' AND ship_time <= now - autoReceiveDays`，CAS 推进 `COMPLETED` 并写入 `receive_time`。

### 5.6 全量接口契约清单

#### A. 公开只读浏览（`/app/mall/public/**`，全量 `@Anonymous`，零 `@OperateLog`）

| 方法与路径 | 核心参数 | 核心响应载荷与说明 |
| :--- | :--- | :--- |
| `GET /app/mall/public/home` | Header `X-Tenant-Id`（匿名态） | `{ banners[], featuredCategories[], recommendedProducts[] }`（轮播目标若已下架/删除自动降级 `linkType = "NONE"`） |
| `GET /app/mall/public/categories/tree` | — | 两级启用态分类树（空集返回 `[]`） |
| `GET /app/mall/public/products/page` | `keyword?`、`categoryId?`、`sort?: "DEFAULT" \| "SALES_DESC" \| "PRICE_ASC" \| "PRICE_DESC"`、`current`、`size` | `PageResult<MallProductCardVO>`（仅 `ON_SALE`） |
| `GET /app/mall/public/products/{id}` | 路径 `id` | SPU 详情（含 `specMode`、`specSchema`、`sliderImages[]`、`detailBlocks[]` 与启用 SKU 列表/实时库存） |
| `GET /app/mall/public/products/{id}/skus` | 路径 `id` | 实时 SKU 列表（价格、库存、规格值、状态），供客户端加购/直购前快速刷新 |

#### B. C 端会员交易（`/app/mall/**`，全量 `@SaCheckLogin(type = "app")`，零 `@OperateLog`）

- **购物车（4 端点）**：
  1. `GET /app/mall/cart`（返回明细列表、有效勾选汇总价、`totalQty` 与 `invalid` 失效标记）；
  2. `POST /app/mall/cart/items`（`{ skuId, qty }`，累加校验库存/上限 `99` 与种类上限 `50`）；
  3. `PUT /app/mall/cart/items`（支持单条修改 `qty`/`selected` 或 `selectAll` 批量勾选切换）；
  4. `DELETE /app/mall/cart/items`（入参 `skuIds[]`，物理删除指定项）。
- **收货地址（5 端点）**：
  5. `GET /app/mall/addresses`（本人地址列表，含明文 `receiverPhone` 供编辑维护）；
  6. `POST /app/mall/addresses`（上限 `20`，首条自动默认；省市区名称必填、编码可空）；
  7. `PUT /app/mall/addresses/{id}`（强校本人归属）；
  8. `PUT /app/mall/addresses/{id}/default`（事务内互斥清旧默认）；
  9. `DELETE /app/mall/addresses/{id}`（逻辑删除，删默认地址不报错）。
- **订单与支付（8 端点）**：
  10. `POST /app/mall/orders/preview`（`CART` / `DIRECT_BUY`，返回明细、`goodsAmount`、`freightAmount`、`payAmount`、`payAvailable`、`mockPayEnabled`）；
  11. `POST /app/mall/orders`（`@Idempotent` + 可选 `clientOrderToken` + 可选 `expectedPayAmount` + `addressId` + `buyerRemark?`）；
  12. `GET /app/mall/orders/page`（`status?` 分页列表，按本人 `memberId` 严格过滤）；
  13. `GET /app/mall/orders/{orderNo}`（读写侧惰性过期拦截，返回不可变快照、收银能力位与关联当前售后摘要）；
  14. `POST /app/mall/orders/{orderNo}/cancel`（先查后关 + 回补库存）；
  15. `POST /app/mall/orders/{orderNo}/confirm-receive`（仅 `SHIPPED` 且无在途售后）；
  16. `POST /app/mall/orders/{orderNo}/pay`（`{ channel, tradeScene?, appId? }`，返回 `PayUnifiedOrderResult` 凭据）；
  17. `POST /app/mall/orders/{orderNo}/mock-pay`（受 `mock-pay-enabled` 与 `prod` 双熔断保护，调用 `PayGatewayService#confirmMockPayment`）。
- **售后与私有凭证（6 端点）**：
  18. `POST /app/mall/after-sales/evidence/upload`（`multipart/form-data` `file`，私有路径 `<= 5MB` + 魔数守卫，返回 `{ objectKey, url }`）；
  19. `POST /app/mall/after-sales`（`{ orderNo, afterSaleType, reason, description?, evidenceKeys[] }`；强校单单无在途售后、类型与主态匹配及 `COMPLETED` 窗口期）；
  20. `GET /app/mall/after-sales/page`（本人售后分页列表）；
  21. `GET /app/mall/after-sales/{afterSaleNo}`（详情含 2h 预签名凭证地址与商家退货收件说明）；
  22. `POST /app/mall/after-sales/{afterSaleNo}/return-logistics`（仅 `RETURN_REFUND` 且 `APPROVED` 可回填/更新 `{ returnCompany, returnNo }`）；
  23. `POST /app/mall/after-sales/{afterSaleNo}/cancel`（仅 `APPLIED` 或 `RETURN_REFUND` 的 `APPROVED` 可撤销置 `CANCELED` 并重置主单 `after_sale_status = NONE`）。

#### C. 后台运营管理（`/admin/ext/mall/**`，全量 `@SaCheckPermission` + 写操作 `@OperateLog`，共 28 端点）

- **公开素材上传（1 端点）**：
  1. `POST /admin/ext/mall/media/upload`（`ext:mall:product:create` / `update` / `ext:mall:banner:create` / `category:create` 任一通过；校验 `folder` 白名单与魔数）。
- **首页轮播（5 端点）**：
  2. `GET /admin/ext/mall/banners/page`（`ext:mall:banner:list`）；
  3. `POST /admin/ext/mall/banners`（`ext:mall:banner:create`）；
  4. `PUT /admin/ext/mall/banners/{id}`（`ext:mall:banner:update`）；
  5. `PUT /admin/ext/mall/banners/{id}/status`（`ext:mall:banner:update`）；
  6. `DELETE /admin/ext/mall/banners/{id}`（`ext:mall:banner:delete`）。
- **商品分类（5 端点）**：
  7. `GET /admin/ext/mall/categories/tree`（`ext:mall:category:list`）；
  8. `POST /admin/ext/mall/categories`（`ext:mall:category:create`，强校最多两级）；
  9. `PUT /admin/ext/mall/categories/{id}`（`ext:mall:category:update`）；
  10. `PUT /admin/ext/mall/categories/{id}/status`（`ext:mall:category:update`）；
  11. `DELETE /admin/ext/mall/categories/{id}`（`ext:mall:category:delete`，有子分类或未删商品抛 `128007`）。
- **商品与 SKU（7 端点）**：
  12. `GET /admin/ext/mall/products/page`（`ext:mall:product:list`）；
  13. `GET /admin/ext/mall/products/{id}`（`ext:mall:product:list`，含完整 SKU 列表与图文块）；
  14. `POST /admin/ext/mall/products`（`ext:mall:product:create`，单事务 SPU + SKU 聚合创建）；
  15. `PUT /admin/ext/mall/products/{id}`（`ext:mall:product:update`，单事务差量更新/停用 SKU 保留历史库存与销量）；
  16. `PUT /admin/ext/mall/products/{id}/status`（`ext:mall:product:status`，上架强校存在启用且售价 `> 0` 的 SKU）；
  17. `PUT /admin/ext/mall/products/{id}/skus/{skuId}/stock`（`ext:mall:product:stock`，快捷增减或覆盖设置库存）；
  18. `DELETE /admin/ext/mall/products/{id}`（`ext:mall:product:delete`，上架中或在途单/售后抛 `128011`）。
- **订单管理（5 端点）**：
  19. `GET /admin/ext/mall/orders/page`（`ext:mall:order:list`，支持订单号、状态、售后态、异常支付标记、**精确 `receiverPhone`** 筛选；出参手机号 `@FieldSensitive` 脱敏）；
  20. `GET /admin/ext/mall/orders/{id}`（`ext:mall:order:query`，返回 `ADR-0007` 明文 `receiverPhone`、不可变明细、会员摘要与售后记录）；
  21. `POST /admin/ext/mall/orders/{id}/ship`（`ext:mall:order:ship`，仅 `PENDING_SHIP` 且无在途售后，填 `shipCompany + shipNo`）；
  22. `PUT /admin/ext/mall/orders/{id}/logistics`（`ext:mall:order:ship`，允许 `SHIPPED` 态确认收货前修正物流公司与单号并留痕 `@OperateLog`）；
  23. `PUT /admin/ext/mall/orders/{id}/remark`（`ext:mall:order:remark`）。
- **售后退款（5 端点）**：
  24. `GET /admin/ext/mall/after-sales/page`（`ext:mall:after-sale:list`）；
  25. `GET /admin/ext/mall/after-sales/{id}`（`ext:mall:after-sale:query`，含 2h 预签名私有凭证图与订单快照）；
  26. `POST /admin/ext/mall/after-sales/{id}/audit`（`ext:mall:after-sale:audit`，同意/驳回：`REFUND_ONLY` 同意即触发退款进 `REFUNDING` 乃至 `REFUNDED`；`RETURN_REFUND` 同意进 `APPROVED` 并填退货收件说明；支持失败回退后重审重发）；
  27. `POST /admin/ext/mall/after-sales/{id}/confirm-receive`（`ext:mall:after-sale:confirm-receive`，仅 `RETURN_REFUND` 且 `APPROVED` 确认收货并触发原路退款）；
  28. `POST /admin/ext/mall/after-sales/{id}/sync-refund`（`ext:mall:after-sale:sync-refund`，手动主动同步 `REFUNDING` 退款终态，遇 `FAILED` 回退重试）。

---

## 6. 双轨管理端 1:1 实施规格（5 页）

两端严格平行交付，组件路径对齐种子 `ext/mall/{banners,categories,products,orders,after-sales}/index`，严禁 VBen 端引入任何 `@atengk/*` 依赖：

| 维度 | 自研管理端 (`ateng-solid-admin-web`) | VBen 生态端 (`ateng-solid-admin-web-vben`) |
| :--- | :--- | :--- |
| 模块目录 | `src/modules/ext-mall/` | `apps/web-solid/src/modules/ext-mall/` |
| 接口契约层 | `src/modules/ext-mall/api/mall.ts` | `apps/web-solid/src/modules/ext-mall/api/mall.ts` |
| 视图入口 | `views/{banners,categories,products,orders,after-sales}/index.vue` | `views/{banners,categories,products,orders,after-sales}/index.vue` |
| 表格与弹层 | `AtengTable` + `AtengQueryForm` + `AtengDrawer` | `VxeTable` + `VbenForm` + `Drawer` / `Modal` |

1. **`67100 首页配置`**：轮播分页列表、上传图片（`folder=banner`）、站内白名单跳转目标选择器（按 `PRODUCT` / `CATEGORY` 动态拉选，禁手输非法链接）、排序与启停开关。
2. **`67200 商品分类`**：两级折叠树表、图标上传（`folder=category`）、新增子分类按钮仅在一级行渲染、删有子/商品分类提示改用停用。
3. **`67300 商品管理`**：分页检索（名称/编码/分类/上架态/推荐态）；全宽抽屉内单表单聚合维护 SPU 与 SKU——支持 `SINGLE` / `MULTI` 切换与笛卡尔规格表一键生成、保留历史库存与销量、结构化详情图文块增删上移/下移排序编辑（零富文本编辑器）；列表内配快捷上下架开关与快捷调库存弹窗。
4. **`67400 订单管理`**：查询表单明确标注“输入完整 11 位收货手机号精确查询”；列表高亮展示 **`pay_anomaly` 迟到支付异常徽标**与正交售后标签；详情抽屉按 `ADR-0007` 展示明文收货手机号、不可变明细与商家备注保存；`PENDING_SHIP`（无在途售后）显示发货按钮，`SHIPPED` 显示修正物流弹窗。
5. **`67500 售后退款`**：分页筛选售后类型与状态；详情抽屉渲染 2 小时预签名私有凭证图预览、买家退货物流与 `refundFailReason` 失败提示框；按状态动态呈现审核（含退货说明填写）、确认收货并原路退款、手动同步退款状态按钮。

---

## 7. 脚手架裁剪清单、Compose 围栏与离线验证测试矩阵

### 7.1 `scripts/customize/extensions-manifest.mjs` 与 Compose 围栏

1. **注册扩展条目 `id: 'mall'`**：
   - `requiresExtensions: ['member']`（声明前置依赖 `ext-member`，支撑“单裁商城保留纯会员底座”与“全裁回纯净后台”）；
   - `server.mavenModules`: `['ateng-solid-ext-mall']`；
   - `server.hostDependencies` / `server.yamlMarkerBlocks`: 绑定 `EXT:MALL_DEP` 与 `EXT:MALL_CFG`（覆盖根 `pom.xml`、`bootstrap`、`cloud-system`、`cloud-gateway` 与 `deploy/nacos/gateway-routes.json`）；
   - `server.gatewayRouteIds`: `['solid-ext-mall-public', 'solid-ext-mall-app', 'solid-ext-mall-admin']`；
   - `server.gatewayExcludePaths`: `['/app/mall/public/**']`；
   - `adminWeb.moduleDirs`: `['src/modules/ext-mall']`；
   - `adminWebVben.moduleDirs`: `['apps/web-solid/src/modules/ext-mall']`；
   - `compose.markerIds`: `['EXT:MALL_COMPOSE']`；
   - `runtimeToggleEnvVars`: `['SOLID_EXT_MALL_ENABLED', 'SOLID_EXT_MALL_MOCK_PAY_ENABLED', 'SOLID_EXT_MALL_ALLOW_MOCK_IN_PROD']`；
   - 修改后执行 `bash scripts/workspace.sh sync-tools` 单向分发裁剪工具至各子仓。
2. **`deploy/compose/.env.example` 与 `compose*.yaml`**：新增 `EXT:MALL_COMPOSE` 围栏变量 `SOLID_EXT_MALL_ENABLED=false`、`SOLID_EXT_MALL_MOCK_PAY_ENABLED=false`、`SOLID_EXT_MALL_ALLOW_MOCK_IN_PROD=false`（默认全关）。

### 7.2 离线验证与回归测试矩阵

1. **SPI 最小增量与支付闭环测**：
   - `PayGatewayServiceImpl#confirmMockPayment` 在 `non-prod` 下穿透 HMAC 验签、CAS 结算与 `PaySucceededEvent` 释放，`SUCCESS` 重复调幂等，非 `MOCK` 与 `prod` 硬拒绝。
2. **双库 Flyway 与并发事务测**：
   - H2 `MODE=MySQL` 与 `MODE=PostgreSQL` 分别执行 `ext_mall` 顺位 `270` 建 9 表与 `67000~67504` 种子幂等校验；
   - 多线程并发下单原子扣库防超卖测试（验证仅库存充足的请求成功、其余回 `128015` 零超卖零死锁）；
   - `CART` / `DIRECT_BUY` 双源结算、零前端传价、`expectedPayAmount` 防跳价（`128023`）与 `clientOrderToken` 防重（`128024`）。
3. **扫表、先查后关、`126010` 竞态与迟到支付测**：
   - 读写侧惰性过期拦截、先查已实付补推进 `PENDING_SHIP`、捕获并发 `126010` 回查确认；
   - `PayClosedEvent` 非当前 `pay_order_no` 或未过期 `CLOSED` 均不误关商城单；
   - 商城单已 `CLOSED` 后收到 `PaySucceededEvent` 验证 `pay_anomaly = 1` 且零自动退款调用；
   - `REQUIRES_NEW` 独立事务验证 `afterCommit` 广播后订单/售后状态真实落盘。
4. **售后分流、媒体隔离、守卫与裁剪回归**：
   - `REFUND_ONLY` 审核直退回补库存 + 扣销量 + 主单 `CLOSED`/`REFUNDED`，在途阻断发货；`RETURN_REFUND` 回填物流 + 确认收货退款不回库；`REFUNDING` 宽限同步遇 `FAILED` 回退重试并递增 `outRefundBizNo`；发货 `7 天`无在途售后自动收货；
   - 公开素材直链/预签名降级与私有凭证前缀防穿越拦截；
   - `ExtMallStartupAndProdGuard` 校验缺失 `ext-member` 阻断启动与 `prod` 三项硬熔断；多租户 `member + mall` 双套餐门禁校验；
   - `ArchitectureGuardTest`（规则 36~38）、`ResultCodeSegmentTest`、`ext=off` 零回归及 `customize.sh` 单裁 `mall` 保留 `member` 回归全绿。

---

## 8. 实施工单拆解（`T0 ~ T6`）

| 工单 | 依赖 | 范围与核心交付物 | 完成验收标准 |
| :---: | :---: | :--- | :--- |
| **`T0`** | — | **支付 SPI 最小增量**：在 `common/spi/pay` 新增 `PayMockConfirmCommand`/`PayMockConfirmResult` 与 `confirmMockPayment` 默认方法；在 `ext-pay` `PayGatewayServiceImpl` 与 `ExtPayAutoConfiguration` 完成惰性注入实现 | 零循环依赖；`confirmMockPayment` 离线穿透真实 HMAC 回调与生产硬拒绝单测通过 |
| **`T1`** | `T0` | **模块骨架、配置、双库建模与领域文档**：创建 `ateng-solid-ext-mall` 模块、**落盘 `ateng-solid-ext-mall/CONTEXT.md` 并登记至 `ateng-solid-server/CONTEXT-MAP.md`**、实现 `SolidExtMallProperties`/`ExtMallResultCode`（`128001~128034`）/`ExtMallStartupAndProdGuard`、双库 Flyway `270` 9 表与 `67000~67504` 种子及实体/Mapper | H2 MySQL/PG 双库迁移与种子幂等通过；缺失 `ext-member` 启动 Fail-Fast 与 `prod` 三项熔断单测通过 |
| **`T2`** | `T1` | **双层媒体存储与运营商品域**：实现 `MallMediaStorageHelper`/`MallMediaUrlResolver`、轮播/两级分类/SPU+SKU 聚合服务（含快捷上下架调库、删除护栏）及首页与商品公开浏览服务 | 魔数/5MB/私有前缀隔离、单多规格聚合保存与无 HTML 校验单测通过 |
| **`T3`** | `T1`,`T2` | **交易引擎、支付闭环、售后与三合一扫表**：实现购物车、地址（确定性加密）、`CART`/`DIRECT_BUY` 结算与并发原子扣库、先查后关与 `mock-pay`、两类售后状态机、`MallPayEventListener`（`REQUIRES_NEW`）与 `MallOrderMaintenanceScheduler` | 并发防超卖、`126010` 竞态、迟到支付 `pay_anomaly`、两类售后回库差异、退款失败重试与自动收货单测全绿 |
| **`T4`** | `T2`,`T3` | **三类控制器、Cloud 路由与 ArchUnit 守卫**：落地 `/app/mall/public/**` 5 端点、`/app/mall/**` 23 端点、`/admin/ext/mall/**` 28 端点，补齐 `bootstrap`/`cloud-system`/`cloud-gateway` 与 Nacos 3 路由围栏、脱敏键名、`ArchitectureGuardTest`（规则 36~38）及 `ResultCodeSegmentTest` | 全套 ArchUnit 守卫、网关配置基线与错误码号段校验通过 |
| **`T5`** | `T4` | **双轨管理端 1:1 实施（5 页）**：自研 `admin-web` 与 VBen `admin-web-vben` 对称实现 `ext-mall`（首页配置、商品分类、商品管理、订单管理、售后退款） | SPU+SKU 聚合表单、图文块编辑器、精确收货手机提示、`pay_anomaly` 徽标、`SHIPPED` 改物流与私有凭证预签名预览齐全 |
| **`T6`** | `T4`,`T5` | **裁剪清单、Compose 围栏与全仓收口**：更新 `extensions-manifest.mjs`（`requiresExtensions: ['member']`）与 `deploy/compose/`、运行 `sync-tools`，沉淀模块 `README.md`/`llms.txt` 并执行推送前全量验证门禁 | `ext=off` 零回归、单裁 `mall` 保留 `member` 测试通过，解锁下游 `Spec 11C`（建仓 `atengk/ateng-solid-mp`） |
