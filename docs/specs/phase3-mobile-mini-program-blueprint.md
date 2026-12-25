# 第三阶段：移动端小程序 (`ateng-solid-mp`) 与 C 端双层扩展架构蓝图 (Phase 3 Blueprint)

> **阶段定位**：`Blueprint ➔ Spec ➔ Ticket`（依据 [`AGENTS.md`](../../AGENTS.md) 重型任务门禁）。本文档为 `ateng-solid` 第三阶段首款移动消费端 **`ateng-solid-mp`** 及配套 C 端双层可插拔扩展（`ext-member` / `ext-mall`）的架构总蓝图唯一真源（当前状态：**`Spec 11A` / `Spec 11B` / `Spec 11C` 均已完成工程交付与文档收口；下游 [`Spec 11D`](./phase3-spec11d-e2e-and-customize.md) 详规已定稿并进入 `ready-for-agent` 就绪态，追踪父单 `#342` / 子工单 `#343 ~ #350`，待按 `T1 ~ T8` 闭环全栈双态 E2E 与脚手架脱壳 `v1.3` 收口**）。
>
> **关联架构决策与契约真源**：[`ADR-0013`](../adr/0013-mobile-mini-program-and-c-end-extension-architecture.md) · [`ADR-0002`](../adr/0002-multi-tenant-bigint-and-package-model.md) · [`ADR-0004`](../adr/0004-foundation-driven-framework-coevolution.md) · [`ADR-0005`](../adr/0005-kernel-plus-pluggable-extensions.md) · [`ADR-0008`](../adr/0008-scaffold-customization-and-agent-handoff.md) · [`ADR-0009`](../adr/0009-unified-low-conflict-port-scheme.md) · [`ADR-0010`](../adr/0010-dual-admin-web-vben-architecture.md) · [`ADR-0011`](../adr/0011-workspace-dual-driven-e2e-testing.md) · [`ADR-0012`](../adr/0012-container-delivery-and-dual-registry-release.md) · [`contracts.md`](../agents/contracts.md) · [`foundation-enhancements-checklist.md`](./foundation-enhancements-checklist.md)

---

## 1. 战略定位、端矩阵边界与显式裁出范围

### 1.1 第三阶段目标全景

在完成后端同源双装配（单体 + Cloud 三壳）、18 项官方后台扩展与双轨管理端闭环之后，第三阶段横向开启首个独立移动消费端 **`ateng-solid-mp`**，同步在 [`ateng-solid-server`](../../ateng-solid-server/CONTEXT-MAP.md) 同仓以双层可插拔模式补齐 **C 端通用会员底座 (`ext-member`)** 与 **精简示范精品商城 (`ext-mall`)**，达成三项核心价值：

1. **端到端验证全端架构红线**：完整闭环 `sys_user` ≠ `ext_member_user` 人员物理隔离、`/admin/**` (`satoken-admin`) ≠ `/app/**` (`satoken-app`) 会话隔离、无感多租户解析，以及既有 `ext-pay` (`PayGatewayService` SPI 微信 `JSAPI` / `MOCK`) 与 `ateng-boot-storage` 公开素材分层。
2. **兼顾“开箱热门参考闭环”与“行业中立一键裁剪”**：以精简版精品商城作为最贴合社区刚需的完整参考闭环（游客浏览 ➔ 会员登录 ➔ 加购下单 ➔ 支付回调 ➔ 后台发货/售后退款）；同时将 `ext-member` 与 `ext-mall` 物理分层，使预约、票务、医疗、教培等非电商二开团队可一键裁剪商城并完整保留纯净 C 端会员与小程序工程壳。
3. **为未来 `ateng-solid-app`（iOS / Android）铺平零后端重构之路**：`ext-member` 采用渠道无关第三方身份绑定与客户端配置托管，`/app/**` 与 `PayTradeScene.APP` 原生对齐，未来原生 App 子仓零改动复用全部后端接口与数据表。

### 1.2 六条不可妥协红线

1. **人员与会话永久物理隔离**：`sys_user` 永久仅归属内部后台操作员，严禁加 `user_type` 混存 C 端会员；`/app/**` 独占 `loginType = "app"`（请求头 `satoken-app`），与 `/admin/**`（`satoken-admin`）互不串号。
2. **前后端底座不对称治理（[`ADR-0013`](../adr/0013-mobile-mini-program-and-c-end-extension-architecture.md)）**：`ateng-solid-mp` 运行于非 DOM 小程序生态，显式豁免 [`ADR-0004`](../adr/0004-foundation-driven-framework-coevolution.md) 前端 `ateng-ui` 与 `yalc` 门禁，直接选用成熟开源生态；后端继续严守零补丁红线，通用微信小程序协议与路径级匿名租户能力必须先下沉至 `ateng-boot` / `ateng-cloud`。
3. **严守 `ateng-solid-mp` 与 `ateng-solid-app` 双仓分离**：`ateng-solid-mp` 仅面向**微信小程序（一等公民）+ H5（开发预览与 Playwright E2E 载体）**，严禁引入老版 `APP-PLUS` 条件编译与原生插件；端间零私有前端共享源码包。
4. **Cloud 态维持精简三壳与零密钥跨服**：后端同仓双扩展单体挂 `bootstrap`，Cloud 态归口既有 `gateway` / `auth` / `system` 三壳；`ext-member-auth` 坚守 `cloud-auth` 零 DB、零 ORM、零明文 `appSecret` 跨服红线。
5. **C 端多租户绝对无感**：单租户默认静默归属 `"0"`；多租户下严禁向 C 端用户呈现管理后台式 `tenant_code` 文本输入框，统一由小程序 `AppID` 映射、分享场景码或门店选择器无感解析 `X-Tenant-Id`。
6. **跨扩展弱耦合与双层可插拔**：默认全关（`enabled=false`）；`ext-mall` 仅声明前置依赖 `ext-member`（通过纯 Java `ext-member-api`），对 `ext-pay` 通过 `common/spi/pay` 弱耦合，对 `ext-file` / `ext-job-local` 零强依赖。

### 1.3 明确裁出范围（Out of Scope）

- **前端侧**：不做老版 `APP-PLUS` / 支付宝 / 抖音 / 鸿蒙等多端兼容适配（仅锁定 `mp-weixin` + `h5`）；不向 [`deploy/compose/`](../../deploy/compose/compose.yaml) 增发 H5 生产 Docker 镜像与双仓镜像流水线（仅源码交付，保留 `build:h5` 静态构建）。
- **商城业务侧**：不做拼团秒杀、分销裂变、优惠券/满减复杂规则引擎、多仓多级运费模板、积分商城、评价晒图社区、拆单分批发货与多包裹物流追踪、多次部分退款叠加运费分摊。
- **跨扩展侧**：**明确不做 C 端 AI 导购客服**（现有 `ext-ai` 会话、配额与知识库可见性交集强绑定内部 `sys_user`，不混入 C 端）；不做企业内部移动审批工作台（内部员工能力归属后续独立规划）。
- **蓝图阶段操作红线**：严禁在未经用户明确确认时直接修改外部 `ateng-boot` / `ateng-cloud` / `ateng-ui` 源码，严禁绕过 `Spec ➔ Ticket` 直接编写业务代码或提前空建半成品仓库。

---

## 2. 全栈拓扑与多端隔离架构

```mermaid
flowchart LR
    subgraph Clients["多端前端层（零共享前端包）"]
        MP["ateng-solid-mp (H5 :28002 / 微信小程序)\nunibest + Wot UI v2 + UnoCSS"]
        ADMIN1["ateng-solid-admin-web (:28000)\n自研管理端 ext-member / ext-mall"]
        ADMIN2["ateng-solid-admin-web-vben (:28001)\nVBen 管理端 ext-member / ext-mall"]
    end

    subgraph GW["ateng-solid-cloud-gateway (:28100 · 零 DB)"]
        GW_ADMIN["/admin/** -> loginType=admin\nallow-header=false"]
        GW_APP["/app/** -> loginType=app\nallow-header-paths=[/app/**] (C26)"]
        GW_PUB["/public/ext/pay/notify/**\nanonymous-only-paths"]
    end

    subgraph AuthShell["bootstrap 单体 / cloud-auth (:28101 · 零 DB 零密钥)"]
        AUTH_CORE["ateng-solid-auth (/admin/auth/**)"]
        MEM_AUTH["ateng-solid-ext-member-auth\n/app/auth/** (satoken-app 签发与风控)"]
    end

    subgraph SysShell["bootstrap 单体 / cloud-system (:28102 · 三壳归口)"]
        MEM_STO["ateng-solid-ext-member-storage\nFlyway 260 (3 表) + ateng-boot-wechat-mp (B90)"]
        MALL["ateng-solid-ext-mall\nFlyway 270 (9 表) + /app/mall/** + /admin/ext/mall/**"]
        PAY["ateng-solid-ext-pay (可选弱耦合)\nPayGatewayService SPI + 领域事件"]
        SYS["ateng-solid-system + ateng-solid-security"]
    end

    MP -->|"/app/** (satoken-app, X-Tenant-Id, X-Mp-App-Id)"| GW_APP
    ADMIN1 -->|"/admin/** (satoken-admin, X-Tenant-Id)"| GW_ADMIN
    ADMIN2 -->|"/admin/** (satoken-admin, X-Tenant-Id)"| GW_ADMIN

    GW_ADMIN --> AUTH_CORE
    GW_ADMIN --> MEM_STO
    GW_ADMIN --> MALL
    GW_ADMIN --> SYS
    GW_APP --> MEM_AUTH
    GW_APP --> MEM_STO
    GW_APP --> MALL
    GW_PUB --> PAY

    MEM_AUTH -->|"Dubbo: RemoteMemberAuthService (零 appSecret)"| MEM_STO
    MALL -.->|"SPI: PayGatewayService / Pay*Event"| PAY
    MALL -->|"纯 Java 契约: ext-member-api"| MEM_STO
```

### 2.1 共享内核与安全护栏最小增量接缝（基于一手源码实证）

核查 [`ateng-solid-security`](../../ateng-solid-server/ateng-solid-security/CONTEXT.md)、[`ateng-solid-common`](../../ateng-solid-server/ateng-solid-common/CONTEXT.md)、`ateng-boot-satoken` 与 `ateng-cloud-gateway` 源码后，发现既有安全体系需补齐以下 **4 处精准最小接缝**（零破坏既有 `/admin/**` 安全语义）：

1. **多账号登录体系常量与路由映射对齐**：
   - 在 `ateng-solid-common` `SolidConstants` 新增 `APP_LOGIN_TYPE = "app"`（对应请求头 `satoken-app`）；
   - 单体 `bootstrap`、微服务 `cloud-auth` / `cloud-system` 的 `ateng.boot.satoken.interceptor.login-type-routes` 与网关 `ateng.cloud.gateway.security.login-type-mappings` 同步登记 `app: ["/app/**"]`（受 `EXT:MEMBER_CFG` 裁剪围栏管理）。
   - **C 端长会话边界**：管理端维持 `timeout: 24h` / `active-timeout: 30m` 严控策略；`ext-member-auth` 签发 `app` 会话时通过 `SaLoginModel` 显式设置独立 C 端生命周期（默认 `timeout: 7d`、`active-timeout: -1` 可配置），避免小程序用户 30 分钟无操作即掉登录（需在 `Spec 11A` 验证单体与 `cloud-gateway` Redis 会话读取一致性）。
2. **路径级匿名租户头放行（双向对称底座增强 `B91` + `C26`）**：
   - 源码实测证实：`GatewayTenantFilter` 与 `AtengSaTokenInterceptor` 当前仅支持全局布尔 `allow-header` / `allow-anonymous-header`（均配置为 `false` 防未登录伪造），且 `GatewayTenantFilter` 匿名放行分支缺少 `isValidTenantIdFormat` 格式校验；
   - 通过向 `ateng-boot-satoken` 新增 `allow-anonymous-header-paths`（[`B91`](https://github.com/atengk/ateng-boot/issues/1286)）与向 `ateng-cloud-gateway` 新增 `allow-header-paths` + 格式校验（[`C26`](https://github.com/atengk/ateng-cloud/issues/227)），使 `/admin/**`、`/open/**`、`/public/ext/screen/**` 继续 100% Fail-Closed，仅精准放行 `/app/**` 匿名游客携带 `X-Tenant-Id`；
   - **已登录防篡改不变量保持不变**：一旦携带合法 `satoken-app`，网关与下游 `AtengSaTokenInterceptor` 自动忽略客户端任何 `X-Tenant-Id` 并强制锁死为会员会话归属租户（`ext-member` 永不具备 `super_admin` 角色，且 `SolidUserRolePermissionLoader` 已安全拦截非 `"admin"` 体系返回空集）。
3. **`TenantHeaderSwitchValidatorImpl` 受控支持 `app` 匿名租户校验**：
   - 核查源码发现 [`TenantHeaderSwitchValidatorImpl.java`](../../ateng-solid-server/ateng-solid-security/src/main/java/io/github/atengk/solid/security/TenantHeaderSwitchValidatorImpl.java#L29-L31) 当前无条件拒绝 `anonymous == true`；
   - 需升级为按 `loginType` 精准分支：`anonymous == true` 时，仅当 `"app".equals(loginType)` 才放行并校验目标租户合法性——单租户开关关闭时仅允许 `"0"`，多租户开启时校验租户存在、启用且未过期；其余体系（含 `"admin"`）继续硬拒绝。
4. **`TenantAvailabilityInterceptor` 覆盖 `/app/**` 已登录会员会话**：
   - 核查源码发现 [`SolidSecurityWebMvcConfigurer.java`](../../ateng-solid-server/ateng-solid-security/src/main/java/io/github/atengk/solid/security/SolidSecurityWebMvcConfigurer.java#L23) 与 [`TenantAvailabilityInterceptor.java`](../../ateng-solid-server/ateng-solid-security/src/main/java/io/github/atengk/solid/security/TenantAvailabilityInterceptor.java#L29-L43) 当前均写死 `/admin/**` 与 `ADMIN_LOGIN_TYPE`；
   - 需扩展使其同时守卫 `/app/**` 下的 `"app"` 已登录会话：当某 SaaS 租户在后台被停用或过期时，其 C 端在途会员请求立即熔断返回 `101005`，防止已停用商家继续收单。

---

## 3. 后端双层可插拔扩展架构 (`ext-member` & `ext-mall`)

### 3.1 扩展一：`ext-member`（行业中立 C 端会员与小程序入口底座）

- **三切片模块结构（严格对齐 `CloudAuthArchitectureGuardTest` 零 DB 零密钥红线）**：
  1. **`ateng-solid-ext-member-api`**（纯 Java 契约，零 Web/ORM/Flyway/Dubbo 注解）：
     - `RemoteMemberService`（按租户与会员 ID 批量/单条查询只读会员摘要与启停状态，供 `ext-mall` 及未来 `biz-*` 消费）；
     - `RemoteMemberAuthService`（由 `ext-member-auth` 经进程内或 Dubbo 调用 `ext-member-storage` 完成：① 微信小程序 `code2Session` 与 `getPhoneNumber` 换码并落库/登录注册；② 短信验证码账号查建；③ 根据 `X-Mp-App-Id` 解析启用的租户与客户端摘要，**确保 `app_secret` 永不离开 `cloud-system`**）；
     - `ExtMemberResultCode`（`127000 ~ 127999`）与 `SolidExtMemberProperties`（`ateng.solid.ext.member.*`，默认 `enabled=false`）。
  2. **`ateng-solid-ext-member-auth`**（无库、无 ORM、无私钥协议切片；装配至 `bootstrap` + `cloud-auth`）：
     - 挂载 `/app/auth/**` 全部端点并遵循 `ArchitectureGuardTest` Rule 13 显式标注 `@Anonymous` 或 `@SaCheckLogin`：
       - `GET /app/auth/boot-config`（`@Anonymous`）：按 `X-Mp-App-Id` / 查询参数 `appId` / `X-Tenant-Id` 解析有效租户信息（`tenantEnabled`、`effectiveTenantId`、`tenantName`、`enabledLoginModes`、`mallEnabled`、`mockLoginEnabled`）；
       - `POST /app/auth/wx-mp/login`（`@Anonymous`）：接收 `jsCode`（+ 可选 `phoneCode`），委托 `RemoteMemberAuthService` 验码建档并签发 `satoken-app` 复合登录态 `<tenantId>_<memberId>`；
       - `POST /app/auth/sms/send` & `POST /app/auth/sms/login`（`@Anonymous`）：复用 `ateng-boot-sms` + Redis 防刷与限流键（多租户与 `app` 维度隔离，遵循与 `ext-auth-otp` 同等安全水位）；
       - `POST /app/auth/mock/login`（`@Anonymous`，仅非 `prod` 且显式 `allow-mock-in-prod=false` 熔断开关放行）：支撑 H5 本地预览与 `e2e/` 离线黑盒验收；
       - `POST /app/auth/logout`（`@SaCheckLogin`）：注销当前 `satoken-app` 会话。
  3. **`ateng-solid-ext-member-storage`**（持久层 + 微信协议调用 + 个人资料 + 后台管理台；装配至 `bootstrap` + `cloud-system`）：
     - 独立双库 Flyway `ext_member`（顺位 **`260`**，历史表 `flyway_schema_history_ext_member`）建 **3 张核心表**（全带 `tenant_id BIGINT NOT NULL DEFAULT 0`）：
       - `ext_member_user`（`BaseLogicEntity` + `TenantAware<Long>`）：租户内独立会员档案（`member_no`、脱敏/加密 `phone` + 盲索引 `phone_hash`、`nickname`、`avatar_url`、`gender`、`status`、`last_login_time`、`last_login_ip`、`register_channel`）；
       - `ext_member_identity`（无软删或逻辑删物理唯一防重）：渠道无关第三方身份绑定表（`(tenant_id, channel_type, app_id, open_id)` 唯一索引 + `union_id` 索引），天然支持未来 `ateng-solid-app`（`WECHAT_APP` / `APPLE` / `ALIPAY_MP`）按手机号或 `union_id` 归并至同一 `member_id`；
       - `ext_member_client`（`BaseFullEntity` + `TenantAware<Long>`）：租户级外部客户端配置表（`channel_type` 如 `WECHAT_MP`、`client_name`、`app_id` 全局/租户唯一防冲突、双列加密 `secret_config_json` 含 `app_secret` 严禁明文出网与跨租户共享、`status`、`is_default`）；变更经 Redis Pub/Sub 触发 `WechatMpConfigProvider` 集群热驱逐。
     - 持有 `ateng-boot-wechat-mp`（[`B90`](https://github.com/atengk/ateng-boot/issues/1285)）装配，提供 `WechatMpConfigProvider` 数据库实现，确保私钥不出 `cloud-system`；在 Cloud 态由 `ateng-solid-cloud-system` 补齐 `RemoteMemberDubboFacade` 与 `RemoteMemberAuthDubboFacade` 满足 `CloudSystemArchitectureGuardTest` Rule 4 1:1 硬断言。
     - 挂载 `/app/member/**`（`@SaCheckLogin`）：当前会员资料查询/修改、绑定微信手机号、独立 `2MB` 魔数守卫头像上传（不强耦合 `ext-file`）；
     - 挂载 `/admin/ext/member/**`（`@SaCheckPermission("ext:member:*")`）：会员分页检索/启停/强退离线、终端应用配置（只写掩码抽屉 + 探活测试 + 小程序码生成预览）。
     - **种子与菜单**：独立一级目录 **`66000 会员中心`**（子菜单 `66100 会员管理`、`66200 终端应用配置`，号段 **`66000 ~ 66999`**）；`prod` 启动期执行 `ExtMemberProdFailFastGuard`（强校加密主密钥、`allow-mock-in-prod = false`、多租户 Cloud 态 Redis 可用性）。

### 3.2 扩展二：`ext-mall`（可独立裁剪精简示范精品商城）

- **单模块边界与严格去重耦合**：
  - 模块坐标 **`ateng-solid-ext-mall`**，装配至 `bootstrap` + `ateng-solid-cloud-system`；仅向内依赖 `common`、`system-api` 与 `ext-member-api`（零依赖 `ext-member-storage`、`ext-pay`、`ext-file`、`ext-job-local` 实现）；
  - 在 `extensions-manifest.mjs` 中显式声明 **`requiresExtensions: ['member']`**，支持“单裁商城保留纯会员底座”与“全裁回纯后台”两种裁剪组合；
  - 错误码段 **`128000 ~ 128999`**，配置总开关 `ateng.solid.ext.mall.enabled=false`。
- **9 张精简核心表（双库 Flyway `ext_mall`，顺位 `270`，全表携带 `tenant_id BIGINT NOT NULL DEFAULT 0`）**：

| 表名 | 实体基类 | 核心职责与关键约束 |
| :--- | :--- | :--- |
| `ext_mall_banner` | `BaseLogicEntity` | 首页轮播/推荐位配置（图片 `public/{tenantId}/...`、站内白名单跳转类型 `PRODUCT`/`CATEGORY`/`NONE`、排序、状态） |
| `ext_mall_category` | `BaseLogicEntity` | 精简两级商品分类树（`parent_id`、名称、图标、排序、状态；有子分类或上架商品时禁删） |
| `ext_mall_spu` | `BaseFullEntity` | 商品主表（编码、名称、副标题、分类 ID、封面图、轮播图 JSON、详情图文数组 JSON、上下架状态 `DRAFT`/`ON_SALE`/`OFF_SALE`、销量展示快照） |
| `ext_mall_sku` | `BaseFullEntity` | 商品规格 SKU（`spu_id`、SKU 编码、规格属性 JSON、售价 `DECIMAL(12,2)`、划线价、原子扣减库存 `stock`、冻结/已售计数、SKU 图、状态） |
| `ext_mall_cart_item` | `BaseEntity` | 会员购物车项（无软删物理表，唯一索引 `(tenant_id, member_id, sku_id)`、数量 `qty`、勾选状态 `selected`） |
| `ext_mall_address` | `BaseLogicEntity` | 会员收货地址（归属 `ext-mall` 保持 `ext-member` 行业中立；收货人、加密手机号、省市区名称/编码、详细地址、默认标记） |
| `ext_mall_order` | `BaseFullEntity` | 订单主表（`@Version` 乐观锁；全局唯一 `order_no`、`member_id`、金额拆解 `DECIMAL(12,2)`、状态机 `PENDING_PAY`/`PENDING_SHIP`/`SHIPPED`/`COMPLETED`/`CLOSED`、收货地址不可变快照、关联 `pay_order_no`/`pay_channel`/`pay_time`、`expire_time`、物流公司/单号/发货时间/收货时间、关单原因） |
| `ext_mall_order_item` | `BaseIdEntity` | 订单明细不可变快照（无软删；`order_id`、`spu_id`、`sku_id`、下单时商品标题/规格/主图/单价/数量/小计，彻底免疫商品改价与下架） |
| `ext_mall_after_sale` | `BaseFullEntity` | 整单售后申请台账（`@Version`；支持待发货 `REFUND_ONLY` 仅退款、已发货/已收货 `RETURN_REFUND` 退货退款；状态 `APPLIED`/`APPROVED`/`REJECTED`/`REFUNDING`/`REFUNDED`/`CANCELED`；申请原因、凭证图、审核意见、关联 `pay_refund_no`；驳回后允许重新发起，单订单同时至多存在一条在途售后单） |

- **接口分组与安全隔离**：
  - **游客/公开只读接口（`/app/mall/public/**`，`@Anonymous`）**：首页配置与推荐商品、分类树、商品搜索分页、商品详情（含 SKU 列表与实时可用库存）——网关纳入 `exclude-paths`（非 `anonymous-only-paths`）与 `allow-header-paths`，兼顾匿名游客按 `X-Tenant-Id` 浏览与已登录会员锁定归属租户浏览；
  - **会员交易接口（`/app/mall/**`，`@SaCheckLogin`）**：购物车增删改查、收货地址 CRUD、下单前结算预览、提交订单（`@Idempotent` 幂等防重提交 + 下单即数据库原子条件扣减库存 `stock >= qty`）、发起支付（调 `PayGatewayService#unifiedPay` 透传 `JSAPI`/`MOCK` + 会员 `openid`）、取消订单、确认收货、申请/查询/撤销售后；全部严格校验 `order.member_id == currentMemberId` 杜绝 IDOR 越权；
  - **后台运营接口（`/admin/ext/mall/**`，`@SaCheckPermission("ext:mall:*")`）**：首页轮播管理、商品分类、商品与 SKU 维护（含公开素材上传）、订单列表/详情/发货/备注、售后审批与触发 `PayGatewayService#refund` 原路退款。
- **与 `ext-pay` SPI 弱耦合及领域事件闭环（源码实证要点）**：
  - `ext-mall` 监听 `ateng-solid-common/spi/pay` 既有标准事件：**`PaySucceededEvent`**、**`PayClosedEvent`**、**`PayRefundedEvent`**；
  - **关键事务陷阱防护**：经核查，`SpringDomainEventPublisher` 在 `ext-pay` 物理事务 `TransactionSynchronization.afterCommit()` 回调中同步广播事件，因此 `ext-mall` 监听器必须：① 使用 `@EventListener`；② 严格按 `bizType == "MALL_ORDER"` 过滤；③ 写库方法必须标注 **`@Transactional(propagation = Propagation.REQUIRES_NEW)`** 并显式包裹 `TenantContextHolder.runWithTenant(event.getTenantId(), ...)`，防止原事务已提交导致更新静默不落库；④ 按 `(tenantId, bizOrderNo)` + CAS 状态机保证绝对幂等；
  - 当 `ext-pay` 未开启或被物理裁剪时，`PayGatewayService.isAvailable() == false`，调用发起支付与退款明确返回语义业务错码（如 `128010 支付服务未启用`），绝不阻断应用启动或商品浏览。
- **菜单与种子**：独立一级目录 **`67000 商城管理`**（子菜单 `67100 首页配置`、`67200 商品分类`、`67300 商品管理`、`67400 订单管理`、`67500 售后退款`，号段 **`67000 ~ 67999`**）。

---

## 4. 专项架构评估：`ext-mall` 未支付订单超时自动关单触发机制

> **评估定案**：业务不变量已在 [`ADR-0013`](../adr/0013-mobile-mini-program-and-c-end-extension-architecture.md) 锁定为「下单默认 `30 分钟`（可配置）未支付自动关单、原子回补库存并联动 `PayGatewayService#closeOrder`」。基于对 `ext-pay`、`ext-notice`、`ext-open-platform`、`ext-task-center` 与 `ateng-boot-redis` 的一手源码核查，本蓝图**正式定案采用「DB 定时扫表（`60s`）+ 读写侧实时惰性拦截 + 先查后关支付补单双保险」**并写入下游 `Spec 11B`。

| 候选机制 | 核心运作机理 | 关单时效性 | 一致性与容灾能力 | 依赖与裁剪纯净度 | 维护与测试复杂度 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **DB 定时扫表 + 读写侧实时惰性拦截 + 支付补单双保险（推荐）** | 1. **读写侧 0 秒拦截**：会员查询订单详情或点击“去支付”时，若 `status == PENDING_PAY && now > expireTime`，立即触发单笔“先查后关”CAS 关单回库；<br>2. **后台兜底扫表**：复刻 `ext-pay` `PayOrderExpireScanScheduler` 范式，在 `ext-mall` 局部启用 `@Scheduled(fixedDelay = 60s)` + 双层锁（Redis 调度锁无 Redis 退化本地锁 + 单订单互斥锁），`runWithoutTenant` 分批扫到期单（禁 COUNT，批 200），逐笔**先调 `PayGatewayService#queryOrder` 核查是否已实付**（若已付则顺手补推进 `PENDING_SHIP`，同时兜底进程内 `PaySucceededEvent` 偶发丢失！），确认未付后事务外调 `closeOrder`，再短事务 CAS 置 `CLOSED` 并原子回补库存 | 用户体感 **0 秒**（惰性拦截）；后台静默回库 **0~60 秒** | **极高**：DB 为唯一真源，应用重启/Redis 宕机零丢单；“先查后关”彻底杜绝卡点支付后被误关单，且一举解决内存事件补单问题 | **最优**：零新增中间件、零耦合 `ext-job-local`、无 Redis/H2 单测 100% 离线稳定 | **极低**：与 `ext-pay` / `ext-notice` / `ext-task-center` 既有工程范式完全同构 |
| **`RedisDelayedQueue` 延时队列 + 5 分钟 DB 扫表兜底** | 下单提交后（`afterCommit`）向 `ateng-boot-redis` 既有的 `RedisDelayedQueue` 投递 30m 延时任务，由 `@DelayedQueueListener` 到点秒级触发单笔“先查后关”；同时仍保留 5 分钟低频 DB 扫表防止 Redis 故障/投递失败漏单与补单 | 后台静默回库 **秒级准点** | **高**（前提是必须同时保留 DB 扫表作为兜底真源，否则 Redis 淘汰/重启丢消息会导致库存永久锁死） | **中**：强依赖 Redisson 客户端，需维护无 Redis 降级双路径；裁剪纯净度略逊于纯 DB 扫表 | **中高**：需同时维护延时队列监听器、死信告警处理、重启重连与低频 DB 扫表两套路径 |
| **托管给 `ext-job-local`（`SolidLocalJobHandler`）** | 将扫表封装为白名单任务交由 `ext-job-local` 调度并在任务中心看日志 | 取决于 Cron（通常 1m） | 高（同 DB 扫表） | **差**：引入 `ext-mall ➔ ext-job-local` 跨扩展耦合，破坏独立裁剪（除非仅做可选桥接、内置仍保留扫表） | 中 |
| **外部 MQ（RocketMQ / RabbitMQ）延迟消息** | 下单发延迟主题消息，消费端执行关单回库 | 秒级 | 高（仍需 DB 补单防投递异常） | **不可接受**：违背 `ateng-solid` 默认不捆绑 MQ 的极简外部中间件原则 | 高 |

### 最终定案结论

- **正式采用「DB 定时扫表（`60s`）+ 读写侧实时惰性拦截 + 先查后关支付补单双保险」**，并预留非耦合扩展口：
  1. 对精简精品商城（明确裁出秒杀抢购）而言，“用户点支付实时惰性判过期 + 后台 `60s` 回收库存”在用户体验与库存周转上已达生产级标准；
  2. 相比 `RedisDelayedQueue` 混合方案，彻底省去延时队列守护线程、死信补偿与无 Redis 退化双套代码的维护负担，同时天然兼顾 **`PaySucceededEvent` 内存事件防丢失补单**；
  3. 若后续二开项目确有高并发准点回库诉求，只需在 `ext-mall` 下单 `afterCommit` 处接入 `ateng-boot-redis` 既有的 `RedisDelayedQueue` 即可平滑叠加秒级触发，无需改表结构或状态机。

---

## 5. 前端小程序子仓架构 (`ateng-solid-mp`)

### 5.1 仓库定位、上游基线与合规裁剪

- **独立子仓**：`atengk/ateng-solid-mp`（检出至根工作区同级 `ateng-solid-mp/`，纳入根 `.gitignore`，`main` + `dev` 双分支），同步根仓 `docs/agents/{contracts,foundation-first-gate,coding-standards,documentation-specification}.md` 并自建独立 `AGENTS.md`、`CONTEXT.md`、`llms.txt`、`README.md` 与 `.github/workflows/ci.yml`。
- **上游基线与 Detach 快照策略**：基于 **`unibest`**（MIT，Vue 3 + Vite + TypeScript + UnoCSS + Pinia + pnpm）+ **`Wot UI v2` (`@wot-ui/ui`，MIT)**，遵循与 [`ADR-0010`](../adr/0010-dual-admin-web-vben-architecture.md) 一致的 Detach 裁剪策略：
  - 根 `LICENSE` 对齐 Apache License 2.0，新增 `NOTICE` 保留 `unibest` 与 `Wot UI` MIT 许可声明与锁定快照坐标；
  - 彻底移除 `app-plus` / `mp-alipay` / `mp-baidu` / `mp-toutiao` 等冗余平台脚本、演示 Mock 与无关依赖，仅保留 **`mp-weixin`**（一等公民）与 **`h5`**（开发预览与 `e2e/` 载体）；
  - 严格执行 `ADR-0013` 豁免：零 `@atengk/*` 依赖、与两套 `admin-web` 零前端源码共享。

### 5.2 目录与分包规划（严守微信小程序主包 `2MB` 体积上限与单裁商城能力）

```text
ateng-solid-mp/
├── src/
│   ├── api/
│   │   ├── request.ts               # 统一请求器：satoken-app / X-Tenant-Id / X-Mp-App-Id / X-Trace-Id / Result 解包
│   │   ├── member.ts                # /app/auth/** & /app/member/** 强类型手写契约
│   │   └── mall.ts                  # /app/mall/** 强类型手写契约（可随 ext-mall 整体裁剪）
│   ├── config/
│   │   └── brand.ts                 # 品牌单源：应用名、Logo、Cobalt #1d4ed8 主题令牌映射 Wot UI CSS 变量
│   ├── stores/
│   │   ├── tenant.ts                # 无感多租户状态（boot-config / AppID / scene / 门店切换）
│   │   ├── auth.ts                  # satoken-app 凭据、登录拦截回跳、401/101005 清理
│   │   └── cart.ts                  # 购物车计数与同步（ext-mall 启用时激活）
│   ├── pages/                       # 【主包】仅 4 TabBar + 登录页，严控主包体积
│   │   ├── home/index.vue           # 首页（轮播、分类入口、推荐商品；多租户聚合态顶栏含门店切换）
│   │   ├── category/index.vue       # 两级分类浏览
│   │   ├── cart/index.vue           # 购物车（未登录态引导登录）
│   │   ├── mine/index.vue           # 个人中心（会员卡片、订单入口、地址/设置入口）
│   │   └── auth/login.vue           # 登录页（微信一键/手机号、短信验证码、非生产 H5 Mock 开关）
│   ├── pages-member/                # 【分包 1：行业中立会员分包】
│   │   ├── profile/index.vue        # 资料编辑与头像上传
│   │   ├── tenant-switch/index.vue  # 门店/商家选择器（仅多租户聚合态显示，无手输租户码）
│   │   └── about/index.vue          # 协议与品牌信息
│   └── pages-mall/                  # 【分包 2：示范商城分包，customize.sh 可整体裁剪】
│       ├── product/list.vue         # 商品搜索与排序列表
│       ├── product/detail.vue       # 商品详情 + SKU 规格选择弹层 + 立即购买/加购
│       ├── order/confirm.vue        # 结算确认页（地址选择、金额明细、防重提交）
│       ├── order/pay-result.vue     # 收银台（微信 requestPayment / H5 Mock 模拟支付）与结果页
│       ├── order/list.vue           # 订单列表（状态 Tab + 待支付倒计时）
│       ├── order/detail.vue         # 订单详情（物流单号、取消/支付/确认收货/申请售后）
│       ├── after-sale/list.vue      # 售后单列表与申请/进度详情
│       └── address/list.vue         # 收货地址列表与新增/编辑
└── vite.config.ts                   # H5 端口 28002，/app 与 /storage/local/download 代理至 127.0.0.1:28100
```

### 5.3 核心跨端协议适配

- **鉴权与租户头**：请求拦截器注入裸 `satoken-app`（无 `Bearer ` 前缀）、`X-Tenant-Id`（由 `boot-config` 解析并缓存）、微信小程序环境自动注入 `X-Mp-App-Id`（`uni.getAccountInfoSync().miniProgram.appId`）；全站所有雪花主外键 ID 与 `tenantId` 严格声明为 `string`。
- **微信与 H5 双态条件编译边界**：严格收敛在极薄的 `src/utils/platform.ts` 适配层（仅 `loginByWechat`、`requestWechatPay`、`getMiniProgramAppId` 3 处 `#ifdef MP-WEIXIN` / `#ifdef H5`），其余业务页面与 Store 保持 100% 平台无关。
- **支付双态闭环**：微信小程序真机调用 `uni.requestPayment` 消费 `ext-pay` `JSAPI` 签名参数；H5 预览与 `e2e/` 走 `MOCK` 支付通道渲染沙箱确认收银弹窗并触发服务端回调，实现零真实商户密钥的全流程验收。
- **质量门禁**：子仓配置四合一命令 `pnpm typecheck && pnpm lint && pnpm test && pnpm build:h5 && pnpm build:mp-weixin`（Vitest 离线单测重点覆盖请求拦截、无感租户解析、登录回跳、SKU 规格选择与金额展示格式化）。

---

## 6. 全局配额矩阵、底座增强台账与工具链集成

### 6.1 新增官方扩展全局配额矩阵

| 扩展 ID / 后端模块 | 依赖前置 (`requiresExtensions`) | Cloud 归口与网关路由 | 独立 Flyway / 数据表 / 种子号段 | 错码段（业务 / 底座） | 默认开关与裁剪围栏 |
| :--- | :---: | :--- | :--- | :--- | :--- |
| **`member`**<br>`ateng-solid-ext-member-{api,auth,storage}` | `[]` | `auth` 挂 `cloud-auth`，`storage` 挂 `cloud-system`（2 项 Dubbo Facade）；<br>路由 `solid-ext-member-app-auth` (`/app/auth/**`, `exclude-paths` + `allow-header-paths`)、`solid-ext-member-app` (`/app/member/**`, `loginType=app`)、`solid-ext-member-admin` (`/admin/ext/member/**`) | Flyway `ext_member` (**`260`**)<br>3 表 (`ext_member_{user,identity,client}`)<br>一级 **`66000 会员中心`**（`66000 ~ 66999`） | `127000 ~ 127999`<br>底座 `ateng-boot-wechat-mp`: **`70001 ~ 70999`** | `ateng.solid.ext.member.enabled=false`<br>`allow-mock-in-prod=false`<br>`EXT:MEMBER_{DEP,CFG,COMPOSE}`（同步把 `'member'` 加入共享资产 `sms-mail` `owners`） |
| **`mall`**<br>`ateng-solid-ext-mall` | `['member']` | `cloud-system`；<br>路由 `solid-ext-mall-public` (`/app/mall/public/**`, `order: -10`, `exclude-paths` + `allow-header-paths`)、`solid-ext-mall-app` (`/app/mall/**`, `loginType=app`)、`solid-ext-mall-admin` (`/admin/ext/mall/**`) | Flyway `ext_mall` (**`270`**)<br>9 表 (`ext_mall_{banner,category,spu,sku,cart_item,address,order,order_item,after_sale}`)<br>一级 **`67000 商城管理`**（`67000 ~ 67999`） | `128000 ~ 128999`<br>（零新建底座包） | `ateng.solid.ext.mall.enabled=false`<br>`EXT:MALL_{DEP,CFG,COMPOSE}`（弱耦合 `PayGatewayService` SPI） |

### 6.2 上游底座通用新建与增强台账（3 项已建单登记）

严格遵循 [`ADR-0004`](../adr/0004-foundation-driven-framework-coevolution.md) 与 [`foundation-first-gate.md`](../agents/foundation-first-gate.md)：以下 **3 项** 100% 脱离 `ateng-solid` 专属约定，已正式向两座上游仓库提交通用 Issue 并登记至 [`foundation-enhancements-checklist.md`](./foundation-enhancements-checklist.md)（外部底座源码保持零修改，待获确认后协同推进底座实现与 `-SNAPSHOT` 联调）。

| 编号 | 目标底座与模块 | 类型 | 上游 Issue | 服务场景 | 通用能力与向后兼容设计摘要 |
| :---: | :--- | :---: | :---: | :--- | :--- |
| **`B90`** | `ateng-boot` / **`ateng-boot-wechat-mp`** | **新建轻量模块** | [`#1285`](https://github.com/atengk/ateng-boot/issues/1285) | `ext-member` | 纯 Spring 6 `RestClient` 零重依赖微信小程序协议 Starter（错误码 **`70001 ~ 70999`**，不进 `ateng-boot-all`，配 `ateng-boot-sample-wechat-mp`）：① `WechatMpConfigProvider` SPI（动态按 key/`appId` 解析与热驱逐、`fallbackToDefault=false`、`toString()` 永久掩码）；② `stable_token` Redis 集群锁/Lua 原子释锁与提前 300s 刷新 + 遇 `40001`/`40014`/`42001` 自动强刷重试 1 次；③ `code2Session`（零日志 `session_key`）；④ `getPhoneNumber`（强校 `watermark.appid`）；⑤ `getUnlimitedQrCode`（`2MB` 上限 + JSON 错误嗅探）；⑥ `sendSubscribeMessage`；⑦ 禁 3xx 重定向、可配 `apiBaseUrl` 支撑离线 Mock 与 `prod` 非 HTTPS Fail-Fast |
| **`B91`** | `ateng-boot` / `ateng-boot-satoken` | 通用增强 | [`#1286`](https://github.com/atengk/ateng-boot/issues/1286) | `/app/**` 游客多租户 | `SaTokenProperties.TenantProperties` 新增路径级白名单 `allowAnonymousHeaderPaths: List<String>`（默认空列表，100% 兼容全局 `allowAnonymousHeader`）；`AtengSaTokenInterceptor` 在未登录命中该路径清单时放行受控匿名租户头解析并回调 `TenantHeaderSwitchValidator`，保持其他路径默认 Fail-Closed |
| **`C26`** | `ateng-cloud` / `ateng-cloud-gateway` | 通用增强 | [`#227`](https://github.com/atengk/ateng-cloud/issues/227) | `/app/**` 游客多租户 | `AtengGatewayTenantProperties` 新增路径级白名单 `allowHeaderPaths: List<String>`（默认空列表，兼容全局 `allowHeader`）；`GatewayTenantFilter` 在未登录命中 `allowHeader \|\| match(allowHeaderPaths)` 时强制执行 `isValidTenantIdFormat` 格式校验（非法返回 `400`），未命中路径继续坚决剥离 `X-Tenant-Id` |

> 注：`ateng-ui` 本阶段**零改造需求**（`ateng-solid-mp` 显式豁免 `ateng-ui`；双管理端 `ext-member` / `ext-mall` 运营页直接复用既有 `AtengTable`、`AtengQueryForm`、`AtengDrawer`、上传与只写掩码抽屉组件）。

### 6.3 工作区脚本、`customize.sh`、`deploy/compose` 与 `e2e/` 集成边界

- **`scripts/workspace.sh`**：将 `ateng-solid-mp|https://github.com/atengk/ateng-solid-mp.git` 纳入 `REPOS` 与 4 份公共规约同步；
- **`scripts/solid.sh`**：新增可选目标 `mp`（支持 `start mp` / `stop mp` / `restart mp` / `status` / `logs mp` / `build mp` / `check`，默认端口 `28002`），保持 `solid.sh start`（`all`）缺省仅启 `server + admin-web` 不增内存开销；`test --suite` 新增 `mp` / `ext-member` / `ext-mall` 套件；
- **`scripts/customize/`**：
  - `extensions-manifest.mjs` 登记 `member`（`requiresExtensions: []`）与 `mall`（`requiresExtensions: ['member']`），并在 `SHARED_FOUNDATION_ASSETS['sms-mail'].owners` 增补 `'member'` 防单裁误删 `ateng-boot-sms`；
  - 新增前端形态开关与 `adapters/mp.mjs` 适配器，支持脱壳改名/改品牌主色/改 `appid`、按需保留或删除 `ateng-solid-mp` 仓库，以及单裁 `mall` 时同步移除 `src/pages-mall/`、`src/api/mall.ts` 与 `src/stores/cart.ts`；
- **`deploy/compose/`**：仅增补后端开关变量 `SOLID_EXT_MEMBER_ENABLED=false`、`SOLID_EXT_MEMBER_ALLOW_MOCK_IN_PROD=false`、`SOLID_EXT_MALL_ENABLED=false`（受 `EXT:{MEMBER,MALL}_COMPOSE` 围栏管理），不新增 H5 容器；
- **`e2e/` 全栈黑盒验收矩阵**：
  - **纯内核零回归（`ext=off`）**：`66000` / `67000` 菜单与 `/app/**`、`/admin/ext/{member,mall}/**` 均未装配/不可见，既有核心与 18 项扩展回归全绿；
  - **全链路双态双端闭环（`ext=on`，离线零真实微信与支付密钥）**：启动本地 Node Mock 微信 API Server（模拟 `stable_token`/`jscode2session`/`getuserphonenumber`/`getwxacodeunlimit`）+ `ext-pay` `MOCK` 通道；Playwright 串联双轨管理端配应用/上架商品 ➔ Playwright 手机视口 (`390×844`) 驱动 `ateng-solid-mp` H5 (`:28002`) 完成游客浏览、无感多租户切换、登录加购、防重下单、Mock 支付回调入账、后台发货与售后原路退款、超时关单库存回补、停用租户 `101005` 拦截与只读 DB/Redis 核验；同时覆盖单体与 Cloud 三壳双态等效及 `customize.sh` 单裁商城/全裁回归。

---

## 7. 下游分阶段实施路线图 (`Spec 11A ~ 11D`)

遵循「**底座先行 ➔ 后端会员底座 ➔ 后端精简商城 ➔ 小程序子仓 ➔ E2E 与脱壳收口**」顺位分四波推进：

| 实施阶段 | 下游详规 | 前置准入门禁 | 核心交付物与里程碑验收标准 |
| :---: | :--- | :--- | :--- |
| **前置门禁** | 底座增强 (`B90`/`B91`/`C26`) | 已完成（本地 `-SNAPSHOT` 就绪） | 已在 `ateng-boot` / `ateng-cloud` `dev` 完成实现与独立单测并刷新本地 `-SNAPSHOT` |
| **Phase 3-A** | **`Spec 11A`**：内核安全接缝 + `ext-member`（全栈后台） | 已完成（`T0 ~ T6` 闭环） | `ateng-solid-security` 多端守卫升级、`ext-member-{api,auth,storage}`（Flyway `260` 3 表、零密钥跨服、四态认证、双轨管理端 2 页）与双态离线单测全绿 |
| **Phase 3-B** | **`Spec 11B`**：`ext-mall`（全栈后台与 `ext-pay` 闭环） | 已完成（`T0 ~ T6` 闭环） | `ateng-solid-ext-mall`（Flyway `270` 9 表、下单原子扣库、`60s` 扫表 + 惰性拦截超时关单、整单售后退款、`Pay*Event` `REQUIRES_NEW` 幂等监听 + 补单、双轨管理端 5 页）与离线单测全绿 |
| **Phase 3-C** | **`Spec 11C`**：`ateng-solid-mp` 独立建仓与小程序/H5 闭环 | 已完成工程交付与文档收口（五步门禁与 9 组离线单测全绿；双态手工联调待闭环） | 已创建 `atengk/ateng-solid-mp`（`main` + `dev`），基于 `skiyee/unibest@base` Detach 裁剪（仅留 `mp-weixin + h5`）+ `Wot UI v2` + `UnoCSS` + `28002`、接入 `workspace.sh`/`solid.sh`，落地全量 40 项 `/app/**` 契约、全站 19 页、9 组离线单测（`33/33` 通过）、子仓 `ADR-0001` 与双仓 1:1 文档，并通过完整五步质量门禁与 `< 1.8MB` 主包体积守卫 |
| **Phase 3-D** | **[`Spec 11D`](./phase3-spec11d-e2e-and-customize.md)**：`e2e/` 移动端全链路验收与 `customize.sh` `v1.3` 裁剪收口 | 详规已定稿（`ready-for-agent`，`#342` / `T1 ~ T8` `#343 ~ #350`） | `ext-mall` 非 `prod` 秒级超时覆写与 `ateng-solid-mp` 4 项最小源头收口；根仓 `e2e/` 手机视口双态全端协同验收 + 本地微信协议替身全绿；脱壳引擎 `SCHEMA_VERSION = '1.3'`、`mpVariant` / `single-mp` / `adapters/mp.mjs` / 隐式旧清单兼容裁剪回归与全仓 1:1 文档收口 |

---

## 8. 蓝图审定结论与下游开工准入门禁

本蓝图已于 `2026-12-24` 完成审定定稿，冻结如下关键决议：

1. **超时自动关单机制定案**：正式采用 **DB 定时扫表（`60s`）+ 读写侧实时惰性拦截 + 先查后关支付补单双保险**，零新增延时队列运维负担并同步兜底内存支付事件。
2. **上游底座建单闭环**：`B90`（[`atengk/ateng-boot#1285`](https://github.com/atengk/ateng-boot/issues/1285)）、`B91`（[`atengk/ateng-boot#1286`](https://github.com/atengk/ateng-boot/issues/1286)）与 `C26`（[`atengk/ateng-cloud#227`](https://github.com/atengk/ateng-cloud/issues/227)）已正式提单并登记至 [`foundation-enhancements-checklist.md`](./foundation-enhancements-checklist.md)。
3. **建仓与分期顺位定案**：按 **`Spec 11A`（会员）➔ `Spec 11B`（商城）➔ `Spec 11C`（建仓 `atengk/ateng-solid-mp` 与小程序/H5）➔ `Spec 11D`（E2E 与脱壳）** 推进；待 `Spec 11A` 与 `Spec 11B` 后端 `/app/**` 契约冻结并通过离线单测后，在 `Spec 11C` 开工之初创建 `atengk/ateng-solid-mp` GitHub 仓库，避免前期接口变动造成空仓返工。
4. **发版锁版硬门禁**：严格执行 [`foundation-first-gate.md`](../agents/foundation-first-gate.md)——底座改造需在底座仓独立完成并通过单测，本地刷新 `-SNAPSHOT` 后解锁 `dev` 联调与关单，最终合入 `main` 与正式发版前必须完成 `ateng-boot` / `ateng-cloud` 递进正式发布与锁版。
