# Phase 4 · Flutter 原生 App（Android + iOS，纯 C 端）后端与上游底座一手源码调研报告

- **调研基准日**：`2026-12-26`
- **对应议题**：`ateng-solid #352`（`wayfinder:research` · 第四阶段原生 App 后端契约复用度、最小增量缺口与底座能力边界评估）
- **核查仓库基线**：
  - `ateng-solid`：`dev` @ `7acf32c`
  - `ateng-solid-server`：`dev` @ `61ba3c2`（[`pom.xml#L71-L72`](../../../ateng-solid-server/pom.xml#L71-L72) 当前消费 `ateng-boot:1.2.3-SNAPSHOT`、`ateng-cloud:1.2.1-SNAPSHOT`）
  - `ateng-solid-mp`：`dev` @ `41075b4`（已对接全部 40 项 `/app/**` C 端接口契约）
  - `ateng-boot`：`dev` @ `8cd4d0fc`（同级只读上游底座）
  - `ateng-cloud`：`dev` @ `80794a8`（同级只读上游底座）
- **号段与顺序接续基准**：
  - `ext-member` 错误码已占用 `127001 ~ 127023`（空闲 `127024 ~ 127999`）；`ext-mall` 错误码已占用 `128001 ~ 128034`（空闲 `128035 ~ 128999`）；新扩展业务错误码 `129000+` 空闲；
  - `sys_menu` 确定性种子已占用 `66000 ~ 66205`（`ext-member`）与 `67000 ~ 67504`（`ext-mall`），`68000+` 空闲；
  - Flyway 扩展迁移顺位已占用 `260`（`ext-member`）与 `270`（`ext-mall`），`280+` 空闲；
  - 上游底座增强清单编号接续：`[B92+]`（最近为 `B90`/`B91`）、`[C27+]`（最近为 `C26`）。
- **调研范围与前提**：
  - 面向纯 C 端 Flutter 原生 App（Android + iOS），完整承接 `ext-member` + `ext-mall` + `ext-pay` 核心消费链路；
  - 本报告全部结论均溯源至一手 Java / SQL / YAML / TypeScript 源码与配置文件，不含任何业务或底座代码修改。

---

## 核心调研结论摘要

1. **现有 `/app/**` 40 项契约面向 Flutter 原生 App 具备极高直接复用率（34/40 零改造直接复用，4/40 小幅增量兼容，仅 2/40 为微信小程序独占协议）**：
   - `ext-mall` 28 项接口中 26 项（公开浏览 5 + 购物车 4 + 收货地址 5 + 订单主流程 5 + 模拟确认支付 1 + 售后凭证 6）仅依赖 `satoken-app` + `X-Tenant-Id`，可直接 1:1 复用于 Flutter；仅 `POST /app/mall/orders/preview`（缺可用支付通道探测）与 `POST /app/mall/orders/{orderNo}/pay`（多端微信支付商户路由、同渠道切场景关旧单与支付宝超时格式）需后端小幅增量修正。
   - `ext-member` 12 项接口中 8 项（`/auth/tenants`、`/auth/sms/{send,login}`、`/auth/logout`、`/member/profile` GET/PUT、`/member/avatar`、`/member/bind-phone`）可零改造直接复用，2 项（`/auth/boot-config`、`/auth/mock/login`）需小幅兼容多端客户端路由与能力位，仅 `/app/auth/wx-mp/login` 与 `/app/member/bind-wx-phone` 属于微信小程序独占接口。
2. **`ext-member` 数据表已为多端预留扩展位，但应用代码在 4 处核心路径写死 `WECHAT_MP`，且缺失 Apple 审核两大硬红线能力**：
   - `ext_member_identity`（`V1.0.0`）注释与唯一键已预留 `WECHAT_APP` / `APPLE` / `ALIPAY_MP` 且跨端 `union_id` 索引已就绪；`ext_member_client` 表结构通用，但 `MemberClientAdminService`、`MemberTenantRouteResolver`、`RemoteMemberAuthServiceImpl` 与 `MemberCryptoSupport` 均硬编码拦截非 `WECHAT_MP` 渠道。
   - 原生 App 上架 Apple App Store 的两项硬合规红线——**账号自助注销（Guideline 5.1.1(v)）**与**Sign in with Apple（Guideline 4.8：接入微信登录即强制同等提供 Apple 登录）**——在当前后端完全空白；同时缺失微信 App 登录（`WECHAT_APP`）、C 端第三方身份列表/绑定/解绑，以及独立品牌 App 形态下不依赖 `X-Mp-App-Id` 的客户端租户锁定机制。
3. **`ateng-boot-pay` 已完整实现微信 V3 App 支付与支付宝 App 支付，`ext-pay` 凭据字段已透传，但存在 3 项必须先修的隐蔽生产缺口**：
   - `WechatPayTemplate#payApp`（返回 `WechatAppParams`）与 `AlipayTemplate#payApp`（返回 `orderString`）以及 `MockPayChannelExecutor` 的 `APP` 分支全部已实现，`PayGatewayServiceImpl` 已将二者分别落入 `PayUnifiedOrderResult.appParamsJson` 与 `orderString`。
   - **缺口 1（必现 Bug）**：`PayGatewayServiceImpl#L730-L733` 向所有渠道一律以 RFC3339 格式下发 `timeExpire`，但 `AlipayTemplate#L311` 原样透传给支付宝，违背支付宝 `yyyy-MM-dd HH:mm:ss` 协议规范；
   - **缺口 2（双端共存阻塞）**：微信 V3 小程序 `JSAPI` 与原生 `APP` 支付分别要求绑定不同的微信 `appid`（小程序 AppID vs 开放平台移动应用 AppID），但当前 `ext_pay_merchant` 单行仅存 1 个 `app_id`、同租户同渠道默认商户唯一，且 `MallOrderPayService#L187-L189` 无法按 `tradeScene` 或客户端切换商户编码，底座 `UnifiedPayRequest` 亦未透传 `WechatPayRequest.appId`；
   - **缺口 3（并发双付隐患）**：`MallOrderPayService#L171-L184` 仅在切换 `channel` 时先查后关旧支付单，若用户在同一订单下从 `WECHAT_PAY:JSAPI` 切至 `WECHAT_PAY:APP`，会跳过关旧单直接创建第二笔 `WAITING` 支付单。
4. **网关与安全多租户护栏对 `/app/**` 与 `satoken-app` 已就绪，但新增 App 请求头严禁命名为 `X-App-Id`**：
   - 单体与微服务四壳均已全局开启 `sa-token.dynamic-active-timeout: true`，C 端 7 天长会话（`active-timeout: -1s`）跨网关不触发 30 分钟静默误踢；网关 `allow-header-paths: [/app/**]`、下游 `allow-anonymous-header-paths: [/app/**]`、`TenantHeaderSwitchValidatorImpl` 与 `TenantAvailabilityInterceptor` 已形成匿名游客与登录态双重防线。
   - **命名避坑**：`ateng-cloud-gateway` 已将 `X-App-Id`（`GatewayConstants#L110`）与 `X-App-Key`（`GatewayConstants#L115`）占用为开放平台签名与限流头，原生 App 客户端标识头必须避开冲突（建议 `X-Client-App-Id` + `X-Client-Channel`，向下兼容 `X-Mp-App-Id`）；新增任何匿名登录端点均须同步登记网关 `exclude-paths`（本地 YAML + Nacos 模板双处同步）。
5. **上游底座能力分化明确：`sms`/`storage`/`pay` 主干就绪，`social`/`realtime` 存在原生 App 适配缺口，移动 Push 与 App 版本发布完全空白**：
   - `ateng-boot-social` 虽已有 `WechatOpenOAuthProvider` 与纯 JDK 17 `OidcJwsVerifier`，但两者均**未覆写 `directExchangeUser`**（默认抛 `7011`），缺乏直接验签 Apple `identityToken` 入口与 `.p8` ES256 `client_secret` 生成器（注销调用 Apple `auth/revoke` 必需），且 `SocialAppFactory#L65` 仅支持单一 `SocialAppConfigProvider` Bean（在单体中已被 B 端 `ext-auth-social` 占用）。
   - `ateng-boot-realtime` 的 `SaTokenRealtimeAuthProvider` 全局单值绑定 `login-type: admin`，无法同进程直接承接 `satoken-app` 实时推送；`ateng-boot-notification` 仅面向钉钉/企微/飞书群机器人，**无** APNs / FCM / 国产厂商 Push 能力；全底座无 App 版本更新管理模块。

---

## 一、现有 `/app/**` 40 项契约面向原生 App 的直接复用度矩阵

> 统计口径：覆盖 `ateng-solid-server` 全部 `/app/**` 端点（`ext-member` 12 项 + `ext-mall` 28 项 = **40 项**），与 [`ateng-solid-mp/src/api/member.ts`](../../../ateng-solid-mp/src/api/member.ts)（12 项）及 [`ateng-solid-mp/src/api/mall.ts`](../../../ateng-solid-mp/src/api/mall.ts)（28 项）1:1 对齐。
>
> **复用度分级定义**：
> - **A · 零改造直接复用**：后端契约、请求头与返回体可直接供 Flutter Dio 客户端消费，无需改动后端；
> - **B · 小幅增量兼容**：端点主干可直接复用，但在原生 App 形态下需增补可选字段/分支或修复隐蔽缺陷；
> - **C · 微信小程序独占（App 端不调用）**：绑定微信小程序专有凭证（`jsCode` / `getPhoneNumber` `phoneCode`），原生 App 应由平行新端点替代。

### 1.1 复用度总览统计

| 所属扩展 | 控制器 | 端点数 | A · 直接复用 | B · 小幅增量兼容 | C · 小程序独占 |
| :--- | :--- | :---: | :---: | :---: | :---: |
| `ext-member-auth` | `MemberAuthController` (`/app/auth`) | 7 | 4 | 2 | 1 |
| `ext-member-storage` | `MemberProfileController` (`/app/member`) | 5 | 4 | 0 | 1 |
| `ext-mall` | `MallPublicController` (`/app/mall/public`) | 5 | 5 | 0 | 0 |
| `ext-mall` | `MallCartController` (`/app/mall/cart`) | 4 | 4 | 0 | 0 |
| `ext-mall` | `MallAddressController` (`/app/mall/addresses`) | 5 | 5 | 0 | 0 |
| `ext-mall` | `MallOrderController` (`/app/mall/orders`) | 8 | 6 | 2 | 0 |
| `ext-mall` | `MallAfterSaleController` (`/app/mall/after-sales`) | 6 | 6 | 0 | 0 |
| **合计** | **7 个控制器** | **40** | **34 (85.0%)** | **4 (10.0%)** | **2 (5.0%)** |

### 1.2 `ext-member` 12 项契约明细矩阵

| # | Method & Path | 鉴权注解 | 复用评级 | 源码锚点 | 原生 App 适配要点与缺口说明 |
| :---: | :--- | :--- | :---: | :--- | :--- |
| 1 | `GET /app/auth/boot-config` | `@Anonymous` | **B** | [`MemberAuthController.java#L78-L92`](../../../ateng-solid-server/ateng-solid-ext-member-auth/src/main/java/io/github/atengk/solid/ext/member/auth/controller/MemberAuthController.java#L78-L92) | 当前仅识别 `X-Mp-App-Id` / query `appId` 查 `WECHAT_MP` 客户端；原生 App 需扩展识别新客户端头（或通用 `appId` + 渠道），并在 `MemberBootConfigDTO` 增补 `wechatAppEnabled`、`appleLoginEnabled`、`passwordLoginEnabled` 等能力位。 |
| 2 | `GET /app/auth/tenants` | `@Anonymous` | **A** | [`MemberAuthController.java#L101-L127`](../../../ateng-solid-server/ateng-solid-ext-member-auth/src/main/java/io/github/atengk/solid/ext/member/auth/controller/MemberAuthController.java#L101-L127) | 受 `allow-public-tenant-list` 门控，平台聚合型 App 门店切换器可直接复用（返回 `tenantId`/`tenantCode`/`tenantName`）。 |
| 3 | `POST /app/auth/wx-mp/login` | `@Anonymous` | **C** | [`MemberAuthController.java#L139-L158`](../../../ateng-solid-server/ateng-solid-ext-member-auth/src/main/java/io/github/atengk/solid/ext/member/auth/controller/MemberAuthController.java#L139-L158) | 微信小程序 `jscode2session` 独占协议；原生 App 需新增平行接口 `POST /app/auth/wx-app/login` 与 `POST /app/auth/apple/login`。 |
| 4 | `POST /app/auth/sms/send` | `@Anonymous` | **A** | [`MemberAuthController.java#L170-L179`](../../../ateng-solid-server/ateng-solid-ext-member-auth/src/main/java/io/github/atengk/solid/ext/member/auth/controller/MemberAuthController.java#L170-L179) | 支持 `LOGIN`/`BIND_PHONE` 场景与租户隔离频控；注意若独立品牌 App 绑定 `ext_member_client` 则需同 `#1` 一并泛化客户端路由；若引入短信注销二次校验，需在 `MemberSmsScene` 追加 `DELETE_ACCOUNT`（当前 `LOGIN`/`BIND_PHONE` 已可直用）。 |
| 5 | `POST /app/auth/sms/login` | `@Anonymous` | **A** | [`MemberAuthController.java#L191-L200`](../../../ateng-solid-server/ateng-solid-ext-member-auth/src/main/java/io/github/atengk/solid/ext/member/auth/controller/MemberAuthController.java#L191-L200) | `SmsLoginRequest.deviceType` 服务端无枚举硬阻断（`RemoteMemberAuthServiceImpl#L147-L149` 转大写透传 Sa-Token），Flutter 可直接传 `APP-IOS` / `APP-ANDROID` 签发独立 `satoken-app` 令牌。 |
| 6 | `POST /app/auth/mock/login` | `@Anonymous` | **B** | [`MemberAuthController.java#L212-L233`](../../../ateng-solid-server/ateng-solid-ext-member-auth/src/main/java/io/github/atengk/solid/ext/member/auth/controller/MemberAuthController.java#L212-L233) | 非生产环境离线/联调可直接复用；小幅瑕疵为 `RemoteMemberAuthServiceImpl#L217, L221` 固定写入 `deviceType = "MOCK"`（不影响业务，如独立品牌 App 传客户端标识亦需同步泛化路由解析）。 |
| 7 | `POST /app/auth/logout` | `@SaCheckLogin("app")` | **A** | [`MemberAuthController.java#L240-L245`](../../../ateng-solid-server/ateng-solid-ext-member-auth/src/main/java/io/github/atengk/solid/ext/member/auth/controller/MemberAuthController.java#L240-L245) | 仅注销当前设备持有的 `satoken-app` 令牌（`MemberSessionService#L74-L76`），不影响同账号其他端在线会话，完美适配多端并行登录。 |
| 8 | `GET /app/member/profile` | `@SaCheckLogin("app")` | **A** | [`MemberProfileController.java#L52-L55`](../../../ateng-solid-server/ateng-solid-ext-member-storage/src/main/java/io/github/atengk/solid/ext/member/storage/controller/MemberProfileController.java#L52-L55) | 返回脱敏 `phoneMasked`、`phoneBound` 与 2 小时 `inline` 预签名 `avatarUrl`；注意若开启本地存储（`local`）返回相对下载路径 `/storage/local/download?...`，Flutter 端须像 `ateng-solid-mp/src/api/request.ts#L124-L146` 一样拼接 `API_BASE_URL`。 |
| 9 | `PUT /app/member/profile` | `@SaCheckLogin("app")` | **A** | [`MemberProfileController.java#L63-L66`](../../../ateng-solid-server/ateng-solid-ext-member-storage/src/main/java/io/github/atengk/solid/ext/member/storage/controller/MemberProfileController.java#L63-L66) | 更新昵称、性别与本系统对象键/HTTPS 头像地址，零端差异。 |
| 10 | `POST /app/member/avatar` | `@SaCheckLogin("app")` | **A** | [`MemberProfileController.java#L74-L92`](../../../ateng-solid-server/ateng-solid-ext-member-storage/src/main/java/io/github/atengk/solid/ext/member/storage/controller/MemberProfileController.java#L74-L92) | 标准 `multipart/form-data`（字段 `file`），独立守卫限定 `jpg`/`jpeg`/`png`/`webp` 且 `<= 2MB`（[`MemberAvatarStorageHelper.java#L39`](../../../ateng-solid-server/ateng-solid-ext-member-storage/src/main/java/io/github/atengk/solid/ext/member/storage/support/MemberAvatarStorageHelper.java#L39)）；**iOS 端需在 Flutter 选图后自动将 `HEIC` 转为 JPEG/WebP 再上传**。 |
| 11 | `POST /app/member/bind-wx-phone` | `@SaCheckLogin("app")` | **C** | [`MemberProfileController.java#L101-L107`](../../../ateng-solid-server/ateng-solid-ext-member-storage/src/main/java/io/github/atengk/solid/ext/member/storage/controller/MemberProfileController.java#L101-L107) | 依赖微信小程序 `button open-type="getPhoneNumber"` 临时 `phoneCode`，原生 App 不可调用（原生 App 改走 `#12` 短信验证码绑号）。 |
| 12 | `POST /app/member/bind-phone` | `@SaCheckLogin("app")` | **A** | [`MemberProfileController.java#L115-L118`](../../../ateng-solid-server/ateng-solid-ext-member-storage/src/main/java/io/github/atengk/solid/ext/member/storage/controller/MemberProfileController.java#L115-L118) | 校验 `BIND_PHONE` 场景短信码并执行冲突拒绝不合并（撞号抛 `127003`），原生 App 直接复用。 |

### 1.3 `ext-mall` 28 项契约明细矩阵

| # | Method & Path | 鉴权注解 | 复用评级 | 源码锚点 | 原生 App 适配要点与缺口说明 |
| :---: | :--- | :--- | :---: | :--- | :--- |
| 13 | `GET /app/mall/public/home` | `@Anonymous` | **A** | [`MallPublicController.java#L50-L55`](../../../ateng-solid-server/ateng-solid-ext-mall/src/main/java/io/github/atengk/solid/ext/mall/controller/MallPublicController.java#L50-L55) | 仅依赖 `X-Tenant-Id`（已登录自动锁定会话租户），返回轮播/分类/推荐商品，零 HTML 富文本。 |
| 14 | `GET /app/mall/public/categories/tree` | `@Anonymous` | **A** | [`MallPublicController.java#L64-L69`](../../../ateng-solid-server/ateng-solid-ext-mall/src/main/java/io/github/atengk/solid/ext/mall/controller/MallPublicController.java#L64-L69) | 两级启用分类树，零端差异。 |
| 15 | `GET /app/mall/public/products/page` | `@Anonymous` | **A** | [`MallPublicController.java#L79-L85`](../../../ateng-solid-server/ateng-solid-ext-mall/src/main/java/io/github/atengk/solid/ext/mall/controller/MallPublicController.java#L79-L85) | 支持关键字、分类、4 种排序与分页，直接复用。 |
| 16 | `GET /app/mall/public/products/{id}` | `@Anonymous` | **A** | [`MallPublicController.java#L95-L101`](../../../ateng-solid-server/ateng-solid-ext-mall/src/main/java/io/github/atengk/solid/ext/mall/controller/MallPublicController.java#L95-L101) | 返回纯结构化 `detailBlocks`（`TEXT`/`IMAGE`）而非富文本 HTML，对 Flutter 原生 `ListView` 极其友好。 |
| 17 | `GET /app/mall/public/products/{id}/skus` | `@Anonymous` | **A** | [`MallPublicController.java#L111-L117`](../../../ateng-solid-server/ateng-solid-ext-mall/src/main/java/io/github/atengk/solid/ext/mall/controller/MallPublicController.java#L111-L117) | 实时价格与库存刷新接口，直接复用。 |
| 18 | `GET /app/mall/cart` | `@SaCheckLogin("app")` | **A** | [`MallCartController.java#L44-L47`](../../../ateng-solid-server/ateng-solid-ext-mall/src/main/java/io/github/atengk/solid/ext/mall/controller/MallCartController.java#L44-L47) | 购物车聚合视图（含 `invalid`/`invalidReason`），直接复用。 |
| 19 | `POST /app/mall/cart/items` | `@SaCheckLogin("app")` | **A** | [`MallCartController.java#L55-L58`](../../../ateng-solid-server/ateng-solid-ext-mall/src/main/java/io/github/atengk/solid/ext/mall/controller/MallCartController.java#L55-L58) | 加购/累加 SKU，直接复用。 |
| 20 | `PUT /app/mall/cart/items` | `@SaCheckLogin("app")` | **A** | [`MallCartController.java#L66-L69`](../../../ateng-solid-server/ateng-solid-ext-mall/src/main/java/io/github/atengk/solid/ext/mall/controller/MallCartController.java#L66-L69) | 改数量/勾选/全选，直接复用。 |
| 21 | `DELETE /app/mall/cart/items` | `@SaCheckLogin("app")` | **A** | [`MallCartController.java#L77-L80`](../../../ateng-solid-server/ateng-solid-ext-mall/src/main/java/io/github/atengk/solid/ext/mall/controller/MallCartController.java#L77-L80) | 批量删除购物车 SKU（注意带 JSON Body 的 `DELETE`，Dio 原生支持）。 |
| 22 | `GET /app/mall/addresses` | `@SaCheckLogin("app")` | **A** | [`MallAddressController.java#L45-L48`](../../../ateng-solid-server/ateng-solid-ext-mall/src/main/java/io/github/atengk/solid/ext/mall/controller/MallAddressController.java#L45-L48) | 返回本人收货地址列表（明文手机号供本人编辑），直接复用。 |
| 23 | `POST /app/mall/addresses` | `@SaCheckLogin("app")` | **A** | [`MallAddressController.java#L56-L59`](../../../ateng-solid-server/ateng-solid-ext-mall/src/main/java/io/github/atengk/solid/ext/mall/controller/MallAddressController.java#L56-L59) | 新增地址（上限 20 条，首条自动默认），直接复用。 |
| 24 | `PUT /app/mall/addresses/{id}` | `@SaCheckLogin("app")` | **A** | [`MallAddressController.java#L68-L74`](../../../ateng-solid-server/ateng-solid-ext-mall/src/main/java/io/github/atengk/solid/ext/mall/controller/MallAddressController.java#L68-L74) | 编辑地址，直接复用。 |
| 25 | `PUT /app/mall/addresses/{id}/default` | `@SaCheckLogin("app")` | **A** | [`MallAddressController.java#L82-L85`](../../../ateng-solid-server/ateng-solid-ext-mall/src/main/java/io/github/atengk/solid/ext/mall/controller/MallAddressController.java#L82-L85) | 互斥设为默认地址，直接复用。 |
| 26 | `DELETE /app/mall/addresses/{id}` | `@SaCheckLogin("app")` | **A** | [`MallAddressController.java#L93-L97`](../../../ateng-solid-server/ateng-solid-ext-mall/src/main/java/io/github/atengk/solid/ext/mall/controller/MallAddressController.java#L93-L97) | 删除本人收货地址，直接复用。 |
| 27 | `POST /app/mall/orders/preview` | `@SaCheckLogin("app")` | **B** | [`MallOrderController.java#L56-L59`](../../../ateng-solid-server/ateng-solid-ext-mall/src/main/java/io/github/atengk/solid/ext/mall/controller/MallOrderController.java#L56-L59) | 主干直接复用；但 `MallOrderPreviewVO`（[`MallOrderService.java#L122-L131`](../../../ateng-solid-server/ateng-solid-ext-mall/src/main/java/io/github/atengk/solid/ext/mall/service/MallOrderService.java#L122-L131)）仅返回 `payAvailable` 与 `mockPayEnabled`，未返回租户实际可用的支付渠道清单（如 `WECHAT_PAY` / `ALIPAY`），建议小幅补充以便 App 收银台动态展示通道。 |
| 28 | `POST /app/mall/orders` | `@SaCheckLogin("app")` | **A** | [`MallOrderController.java#L67-L71`](../../../ateng-solid-server/ateng-solid-ext-mall/src/main/java/io/github/atengk/solid/ext/mall/controller/MallOrderController.java#L67-L71) | 叠加 `@Idempotent`、`clientOrderToken` 防重与 `expectedPayAmount` 防跳价，直接复用。 |
| 29 | `GET /app/mall/orders/page` | `@SaCheckLogin("app")` | **A** | [`MallOrderController.java#L79-L82`](../../../ateng-solid-server/ateng-solid-ext-mall/src/main/java/io/github/atengk/solid/ext/mall/controller/MallOrderController.java#L79-L82) | 分页查询本人订单，直接复用。 |
| 30 | `GET /app/mall/orders/{orderNo}` | `@SaCheckLogin("app")` | **A** | [`MallOrderController.java#L90-L93`](../../../ateng-solid-server/ateng-solid-ext-mall/src/main/java/io/github/atengk/solid/ext/mall/controller/MallOrderController.java#L90-L93) | 含惰性过期检查与售后摘要，可直接用于 App 支付返回后的状态轮询收口。 |
| 31 | `POST /app/mall/orders/{orderNo}/cancel` | `@SaCheckLogin("app")` | **A** | [`MallOrderController.java#L101-L104`](../../../ateng-solid-server/ateng-solid-ext-mall/src/main/java/io/github/atengk/solid/ext/mall/controller/MallOrderController.java#L101-L104) | 先查后关并原子回补库存，直接复用。 |
| 32 | `POST /app/mall/orders/{orderNo}/confirm-receive` | `@SaCheckLogin("app")` | **A** | [`MallOrderController.java#L112-L115`](../../../ateng-solid-server/ateng-solid-ext-mall/src/main/java/io/github/atengk/solid/ext/mall/controller/MallOrderController.java#L112-L115) | 仅 `SHIPPED` 且无进行中售后允许确认收货，直接复用。 |
| 33 | `POST /app/mall/orders/{orderNo}/pay` | `@SaCheckLogin("app")` | **B** | [`MallOrderController.java#L126-L137`](../../../ateng-solid-server/ateng-solid-ext-mall/src/main/java/io/github/atengk/solid/ext/mall/controller/MallOrderController.java#L126-L137) | 已接受 `channel=WECHAT_PAY/ALIPAY/MOCK` + `tradeScene=APP` 并返回 `appParamsJson` / `orderString`；但必须修复：① 支付宝 `timeExpire` RFC3339 错配；② 微信 `JSAPI`/`APP` 双 `appId` 商户路由；③ 同渠道跨 `tradeScene` 切换漏关旧支付单。 |
| 34 | `POST /app/mall/orders/{orderNo}/mock-pay` | `@SaCheckLogin("app")` | **A** | [`MallOrderController.java#L147-L157`](../../../ateng-solid-server/ateng-solid-ext-mall/src/main/java/io/github/atengk/solid/ext/mall/controller/MallOrderController.java#L147-L157) | 非生产环境穿透真实 HMAC 回调与结算闭环；App 先调 `#33`（`MOCK + APP`）再调 `#34` 可保留 `APP` 交易场景台账。 |
| 35 | `POST /app/mall/after-sales/evidence/upload` | `@SaCheckLogin("app")` | **A** | [`MallAfterSaleController.java#L52-L70`](../../../ateng-solid-server/ateng-solid-ext-mall/src/main/java/io/github/atengk/solid/ext/mall/controller/MallAfterSaleController.java#L52-L70) | 独立守卫限定 `jpg`/`jpeg`/`png`/`webp` 且 `<= 5MB`（[`MallMediaStorageHelper.java#L41`](../../../ateng-solid-server/ateng-solid-ext-mall/src/main/java/io/github/atengk/solid/ext/mall/support/MallMediaStorageHelper.java#L41)），iOS 端同样须先将 `HEIC` 转为 JPEG/WebP。 |
| 36 | `POST /app/mall/after-sales` | `@SaCheckLogin("app")` | **A** | [`MallAfterSaleController.java#L78-L81`](../../../ateng-solid-server/ateng-solid-ext-mall/src/main/java/io/github/atengk/solid/ext/mall/controller/MallAfterSaleController.java#L78-L81) | 整单售后申请，直接复用。 |
| 37 | `GET /app/mall/after-sales/page` | `@SaCheckLogin("app")` | **A** | [`MallAfterSaleController.java#L89-L92`](../../../ateng-solid-server/ateng-solid-ext-mall/src/main/java/io/github/atengk/solid/ext/mall/controller/MallAfterSaleController.java#L89-L92) | 分页查询本人售后单，直接复用。 |
| 38 | `GET /app/mall/after-sales/{afterSaleNo}` | `@SaCheckLogin("app")` | **A** | [`MallAfterSaleController.java#L100-L103`](../../../ateng-solid-server/ateng-solid-ext-mall/src/main/java/io/github/atengk/solid/ext/mall/controller/MallAfterSaleController.java#L100-L103) | 售后单详情（含 2h `inline` 预签名私有凭证），直接复用。 |
| 39 | `POST /app/mall/after-sales/{afterSaleNo}/return-logistics` | `@SaCheckLogin("app")` | **A** | [`MallAfterSaleController.java#L112-L120`](../../../ateng-solid-server/ateng-solid-ext-mall/src/main/java/io/github/atengk/solid/ext/mall/controller/MallAfterSaleController.java#L112-L120) | 回填退货物流单号，直接复用。 |
| 40 | `POST /app/mall/after-sales/{afterSaleNo}/cancel` | `@SaCheckLogin("app")` | **A** | [`MallAfterSaleController.java#L128-L131`](../../../ateng-solid-server/ateng-solid-ext-mall/src/main/java/io/github/atengk/solid/ext/mall/controller/MallAfterSaleController.java#L128-L131) | 退款发起前主动撤销售后申请，直接复用。 |

---

## 二、核心模块一手源码深度核查实证

### 2.1 `ext-member`（Flyway 260 表结构、`WECHAT_MP` 硬编码与多租户路由）

#### 1. Flyway `260` 三张表结构与索引审计

迁移顺位确认：[`ExtMemberStorageAutoConfiguration.java#L83`](../../../ateng-solid-server/ateng-solid-ext-member-storage/src/main/java/io/github/atengk/solid/ext/member/storage/autoconfigure/ExtMemberStorageAutoConfiguration.java#L83) 定义 `MEMBER_FLYWAY_ORDER = DEFAULT_MODULE_ORDER + 160`（即 `260`），双库脚本位于 [`mysql/V1.0.0__ext_member_init.sql`](../../../ateng-solid-server/ateng-solid-ext-member-storage/src/main/resources/db/migration/ext_member/mysql/V1.0.0__ext_member_init.sql) 与 [`postgresql/V1.0.0__ext_member_init.sql`](../../../ateng-solid-server/ateng-solid-ext-member-storage/src/main/resources/db/migration/ext_member/postgresql/V1.0.0__ext_member_init.sql)：

| 表名 | 唯一索引 / 核心普通索引 | 原生 App 承载度与结构缺口 |
| :--- | :--- | :--- |
| `ext_member_user` | `uk_ext_mem_user_no (member_no)`<br>`uk_ext_mem_user_phone_del (tenant_id, phone, deleted)`<br>`idx_ext_mem_user_tenant_status (tenant_id, status, create_time)` | 1. 手机号经 `DeterministicEncryptTypeHandler` 确定性加密且允许多行 `NULL`，软删采用主键占位 `deleted = id`（`BaseLogicEntity`），注销软删后可天然释放 `(tenant_id, phone, 0)` 重新注册；<br>2. **无 `password_hash` 列**（若支持账号密码登录需 Flyway `V1.0.2` 增列）；<br>3. **无注销审计时间戳列**（如 `canceled_time` / 留痕标识，可选通过状态或软删+匿名化处理）。 |
| `ext_member_identity` | `uk_ext_mem_id_open (tenant_id, channel_type, app_id, open_id)`<br>`idx_ext_mem_id_member (tenant_id, member_id)`<br>`idx_ext_mem_id_union (tenant_id, union_id)` | 1. **表结构已天然适配多端**：DDL 注释第 34 行明确预留 `WECHAT_MP / WECHAT_APP / APPLE / ALIPAY_MP`；`idx_ext_mem_id_union` 支持同租户 `WECHAT_MP` 与 `WECHAT_APP` 按 `union_id` 自动归并到同一 `ext_member_user`；<br>2. **无软删物理表**：会员自助注销时**必须物理删除**该会员名下全部 `ext_member_identity` 行（否则原 Apple `sub` 或微信 `openId` 再次登录会命中指向已软删 `member_id` 的悬空记录并报错 `127001 MEMBER_NOT_FOUND`）。 |
| `ext_member_client` | `uk_ext_mem_cli_ch_app_del (channel_type, app_id, deleted)`<br>`idx_ext_mem_cli_tenant_ch (tenant_id, channel_type, status, is_default)` | 1. 表结构本身支持多渠道（`channel_type VARCHAR(32)` + `public_config_json TEXT` + 严格加密 `secret_config_json TEXT` + `platform_shared`）；<br>2. 需留意：`uk_ext_mem_cli_ch_app_del` 允许不同渠道共用标识，但同渠道内 `app_id` 全局未删唯一；Apple 登录场景下若配置 `.p8` 私钥供注销吊销使用，[`MemberClientCreateRequest.java#L50`](../../../ateng-solid-server/ateng-solid-ext-member-storage/src/main/java/io/github/atengk/solid/ext/member/storage/request/MemberClientCreateRequest.java#L50) 当前 `@Size(max = 256)` 过窄且仅单字段 `appSecret`，需扩展为按渠道类型的结构化配置模型。 |

#### 2. `WECHAT_MP` 硬编码完整清单（逐文件精确行号）

| 文件 | 精确行号 | 硬编码内容 | 面向原生 App 的影响 |
| :--- | :--- | :--- | :--- |
| [`MemberCryptoSupport.java`](../../../ateng-solid-server/ateng-solid-ext-member-storage/src/main/java/io/github/atengk/solid/ext/member/storage/support/MemberCryptoSupport.java#L26) | `#L26` | 仅定义 `CHANNEL_WECHAT_MP = "WECHAT_MP"` | 缺少 `WECHAT_APP`、`APPLE`（及可选逻辑终端 `MOBILE_APP`）渠道常量。 |
| [`MemberClientAdminService.java`](../../../ateng-solid-server/ateng-solid-ext-member-storage/src/main/java/io/github/atengk/solid/ext/member/storage/service/MemberClientAdminService.java#L423-L432) | `#L428-L430`、`#L293-L356` | `normalizeAndValidateChannel` 拒绝一切非 `WECHAT_MP` 渠道；`probeClient` / `generateQrCode` 强绑 `WechatMpTemplate` | 后台无法录入微信 App / Apple / 独立原生 App 终端配置；探活与二维码需按渠道分发或仅对 `WECHAT_MP` 开放。 |
| [`MemberTenantRouteResolver.java`](../../../ateng-solid-server/ateng-solid-ext-member-storage/src/main/java/io/github/atengk/solid/ext/member/storage/support/MemberTenantRouteResolver.java#L156-L170) | `#L159` | `requireActiveClient` 固定 `.eq(ExtMemberClient::getChannelType, CHANNEL_WECHAT_MP)` | `/app/auth/boot-config`、`/sms/*`、`/mock/login` 传入原生 App 的 `appId` 会一律抛出 `127005 CLIENT_NOT_FOUND`。 |
| [`RemoteMemberAuthServiceImpl.java`](../../../ateng-solid-server/ateng-solid-ext-member-storage/src/main/java/io/github/atengk/solid/ext/member/storage/service/RemoteMemberAuthServiceImpl.java#L89) | `#L59-L61`、`#L89`、`#L309,L340,L351,L361,L365` | `wechatMpEnabled(route.client() != null)` 将任意命中客户端等同于微信小程序可用；归并逻辑写死 `CHANNEL_WECHAT_MP` 与 `DEVICE_MP_WEIXIN` | 需拆分 `boot-config` 多渠道探测逻辑，并为 `WECHAT_APP` / `APPLE` 抽象公共身份归并方法（保留同租户 `unionId` 跨小程序与 App 自动归并能力）。 |
| [`DbWechatMpConfigProvider.java`](../../../ateng-solid-server/ateng-solid-ext-member-storage/src/main/java/io/github/atengk/solid/ext/member/storage/provider/DbWechatMpConfigProvider.java#L43) | `#L43, #L58` | 过滤 `channel_type = 'WECHAT_MP'` | **合理保留**：专供 `ateng-boot-wechat-mp` 使用，不应加载非小程序配置。 |
| [`MemberProfileService.java`](../../../ateng-solid-server/ateng-solid-ext-member-storage/src/main/java/io/github/atengk/solid/ext/member/storage/service/MemberProfileService.java#L256) | `#L256,L271,L284,L300` | `resolveClientForBindPhone` / `findActiveClientByAppId` 过滤 `WECHAT_MP` | **合理保留**：仅服务微信小程序 `bind-wx-phone`，原生 App 走 `bind-phone`。 |
| [`MallOrderPayService.java`](../../../ateng-solid-server/ateng-solid-ext-mall/src/main/java/io/github/atengk/solid/ext/mall/service/MallOrderPayService.java#L49) | `#L49,L275,L284` | 仅在 `WECHAT_PAY && JSAPI` 时按 `WECHAT_MP` 查 `openId` | **合理保留**：微信 `APP` 支付协议无需 `openId`，已于 `#L264` 自动跳过。 |

#### 3. 独立品牌 App vs 平台聚合 App 无感多租户路由缺口分析

核查 [`MemberAuthController.java#L78-L92`](../../../ateng-solid-server/ateng-solid-ext-member-auth/src/main/java/io/github/atengk/solid/ext/member/auth/controller/MemberAuthController.java#L78-L92) 与 [`MemberTenantRouteResolver.java#L58-L118`](../../../ateng-solid-server/ateng-solid-ext-member-storage/src/main/java/io/github/atengk/solid/ext/member/storage/support/MemberTenantRouteResolver.java#L58-L118)：

- **平台聚合 App（多门店切换模式）**：若不携带 `X-Mp-App-Id`，请求落入 `MemberTenantRouteResolver#L112-L117`（H5 兜底分支），直接依据 `X-Tenant-Id`（默认 `0`）解析有效租户并强检租户可用性及 `member` 套餐授权。此路径已可支撑聚合型 App 的游客逛店与短信登录，但**无法同时承载聚合型 App 的微信 App / Apple 平台共享凭证探测**（`clientMode` 返回 `null`）。
- **独立品牌 App（白标单商家打包模式）**：当前机制存在硬缺口——由于 `X-Mp-App-Id` 仅能命中 `WECHAT_MP` 客户端，独立品牌 App 若不注册 `ext_member_client`（`platform_shared = 0`）并携带客户端标识头，服务端无法像独立小程序那样**在服务端强制锁定 `effectiveTenantId = client.tenantId` 并拦截篡改 `X-Tenant-Id`（`127008 CLIENT_TENANT_MISMATCH`）**。
- **跨切片架构纪律制约**：[`ArchitectureGuardTest.java#L457-L479`](../../../ateng-solid-server/ateng-solid-bootstrap/src/test/java/io/github/atengk/solid/ArchitectureGuardTest.java#L457-L479) 与 [`CloudAuthArchitectureGuardTest.java#L64`](../../../ateng-solid-server/ateng-solid-cloud/ateng-solid-cloud-auth/src/test/java/io/github/atengk/solid/cloud/auth/CloudAuthArchitectureGuardTest.java#L64) 严禁 `ext-member-auth` 依赖 `ext-member-storage`，所有新增原生 App 第三方换码（微信 App `appSecret`、Apple `.p8` 私钥与 JWKS 验签）**必须**继续沿用 `ext-member-auth -> RemoteMemberAuthService (Dubbo/本地直调) -> ext-member-storage` 零密钥出境模式。

#### 4. 登录、绑号与合规生命周期核查

- **当前支持**：微信静默/手机号一键登录（仅 MP）、短信验证码登录/自动建档（`^1[3-9]\d{9}$`，[`MemberCryptoSupport.java#L39`](../../../ateng-solid-server/ateng-solid-ext-member-storage/src/main/java/io/github/atengk/solid/ext/member/storage/support/MemberCryptoSupport.java#L39)）、非生产 Mock 登录、单设备注销、短信绑号（冲突拒合 `127003`）、微信手机号绑号（仅 MP）。
- **明确缺失**：
  1. **账号自助注销**（Apple App Store Guideline 5.1.1(v) 强审红线）：全模块无任何自助注销接口与服务逻辑；需同时设计：**① 资产/在途交易前置阻断**（通过无编译耦合 SPI 或事件检查 `ext-mall` 是否存在未完结订单 `PENDING_PAY`/`PENDING_SHIP`/`SHIPPED` 或进行中售后，阻断风险注销）；**② 二次身份确认**（短信验证码或近期重认证）；**③ 不可逆数据脱敏与清理**（匿名化 `nickname`/`avatar_url`/`phone=null` + 软删 `ext_member_user` + **物理删除 `ext_member_identity`** + 调用 `LoginHelper.kickoutByLoginType("app", ...)` 全端强退）；**④ Apple 令牌吊销**（若绑定 Apple 身份且留存/现换取了 `refresh_token`，按 Apple 要求调用 `https://appleid.apple.com/auth/revoke`）。
  2. **Sign in with Apple**（Apple App Store Guideline 4.8 强审红线：凡提供微信等第三方登录，iOS 必须提供等价 Apple 登录）：缺失 `POST /app/auth/apple/login`、原生 `identityToken` 验签与 `authorizationCode` 交换能力；注意 Apple 仅在首次授权回调客户端时返回 `fullName` 与 `email`（后续登录为空），后端登录入参须支持可选 `nickname` 透传供首登建档使用，且 `ext_member_identity.open_id` 存稳定 `sub`。
  3. **微信 App 原生登录（`WECHAT_APP`）**：缺失 `POST /app/auth/wx-app/login`，需基于微信开放平台移动应用 `appId` + `appSecret` 完成 `sns/oauth2/access_token` 换码并按 `openId -> unionId -> 新建` 归并会员（实现与 `WECHAT_MP` 同主体账号互通）。
  4. **C 端第三方身份视图、绑定与解绑**：[`MemberProfileVO.java#L20-L31`](../../../ateng-solid-server/ateng-solid-ext-member-storage/src/main/java/io/github/atengk/solid/ext/member/storage/vo/MemberProfileVO.java#L20-L31) 未暴露已绑定渠道列表，缺少查询/绑定/解绑接口及“禁止解绑最后一个可用登录凭证”保护。
  5. **账号密码登录/改密/找回**：当前完全缺失（`ext_member_user` 无密码列），待 Grilling 拍板是否保持纯免密或按需补齐。

---

### 2.2 `ext-mall`、`ext-pay` 与 `ateng-boot-pay` 支付闭环核查

#### 1. 底座 `ateng-boot-pay` `PayTradeType.APP` 真实实现核实

| 通道 | 底层实现锚点 | 返回凭据结构 | `ext-pay` 透传情况 | 就绪判定 |
| :--- | :--- | :--- | :--- | :---: |
| **微信支付 V3 App** | `ateng-boot/ateng-boot-pay/.../WechatPayTemplate.java#L775-L898`（直连 `AppServiceExtension` + 服务商 `PartnerAppServiceExtension`） | `PayResponse.wechatApp`（`WechatAppParams.java#L22-L77`）：`appid`、`partnerid`、`prepayid`、`package`（`@JsonProperty("package")`，值为 `Sign=WXPay`）、`noncestr`、`timestamp`、`sign`；同时回填 `prepayId` 与 `orderString = prepayId` | [`PayGatewayServiceImpl.java#L748-L749, L938`](../../../ateng-solid-server/ateng-solid-ext-pay/src/main/java/io/github/atengk/solid/ext/pay/service/PayGatewayServiceImpl.java#L748-L749) 已映射 `APP -> PayTradeType.APP` 并将 `wechatApp` JSON 序列化写入 `PayUnifiedOrderResult.appParamsJson` | 底座 SDK 完整就绪；上层存在双 `appId` 路由缺口 |
| **支付宝 App** | `ateng-boot/ateng-boot-pay/.../AlipayTemplate.java#L293-L336`（`AlipayTradeAppPayRequest` + `QUICK_MSECURITY_PAY` + `sdkExecute`） | `PayResponse.orderString = rawResp.getBody()`（可直接传入 Flutter `tobias` 等支付宝原生 SDK） | [`PayGatewayServiceImpl.java#L746, L938`](../../../ateng-solid-server/ateng-solid-ext-pay/src/main/java/io/github/atengk/solid/ext/pay/service/PayGatewayServiceImpl.java#L746) 已直接透传至 `PayUnifiedOrderResult.orderString` | 底座 SDK 完整就绪；`ext-pay` 存在 `timeExpire` 格式 Bug |
| **`MOCK` 离线模拟通道** | [`MockPayChannelExecutor.java#L70-L72`](../../../ateng-solid-server/ateng-solid-ext-pay/src/main/java/io/github/atengk/solid/ext/pay/support/MockPayChannelExecutor.java#L70-L72) | `scene == PayTradeScene.APP` 时同步生成 `orderString` 与 `appParamsJson`，并由 [`PayGatewayServiceImpl.java#L439-L511`](../../../ateng-solid-server/ateng-solid-ext-pay/src/main/java/io/github/atengk/solid/ext/pay/service/PayGatewayServiceImpl.java#L439-L511) 通过 HMAC-SHA256 穿透 [`PayNotifyService.java#L379-L460`](../../../ateng-solid-server/ateng-solid-ext-pay/src/main/java/io/github/atengk/solid/ext/pay/service/PayNotifyService.java#L379-L460) 完成真实异步回调与结算闭环 | 全链路已贯通，可零外部密钥完成 Flutter E2E 闭环 | **已完全就绪** |

#### 2. 经一手源码实证暴露的 4 项支付侧具体缺口 / Bug

1. **【严重 Bug】`ext-pay` 支付宝 `timeExpire` 误传 RFC3339 格式**：
   - [`PayGatewayServiceImpl.java#L730-L733`](../../../ateng-solid-server/ateng-solid-ext-pay/src/main/java/io/github/atengk/solid/ext/pay/service/PayGatewayServiceImpl.java#L730-L733) 无条件执行 `req.setTimeExpire(odt.format(RFC3339))`；
   - `ateng-boot/ateng-boot-pay/.../PayTemplate.java#L144` 与 `AlipayTemplate.java#L311` 均未做格式转换，直接写入 `AlipayTradeAppPayModel.setTimeExpire`；而 `UnifiedPayRequest.java#L118` 注释已写明支付宝要求 `"yyyy-MM-dd HH:mm:ss"`，RFC3339 在真实支付宝下单时会被网关拒单。
   - **修复方案**：在 `PayGatewayServiceImpl#L730-L733` 按渠道分支格式化——`WECHAT_PAY` 用 `ISO_OFFSET_DATE_TIME`（RFC3339），`ALIPAY` 用 `DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss")`。
2. **【架构缺口】同租户下微信小程序（`JSAPI`）与原生 App（`APP`）双 `appId` 支付路由冲突**：
   - 微信支付 V3 硬性规定：小程序 `JSAPI` 下单的 `appid` 必须是小程序 `appId`，移动 App `APP` 下单的 `appid` 必须是微信开放平台移动应用 `appId`（二者虽可挂在同一 `mchId` 下，但 `appid` 必然不同）。
   - 现状障碍链：
     - `ext_pay_merchant`（[`V1.0.0__ext_pay_init.sql#L12`](../../../ateng-solid-server/ateng-solid-ext-pay/src/main/resources/db/migration/ext_pay/mysql/V1.0.0__ext_pay_init.sql#L12)）与 [`PayMerchantPublicConfig.java#L23`](../../../ateng-solid-server/ateng-solid-ext-pay/src/main/java/io/github/atengk/solid/ext/pay/model/PayMerchantPublicConfig.java#L23) 每条商户仅维护单个 `appId`，且同租户同渠道 `is_default = 1` 互斥唯一（[`PayMerchantService.java#L175-L177`](../../../ateng-solid-server/ateng-solid-ext-pay/src/main/java/io/github/atengk/solid/ext/pay/service/PayMerchantService.java#L175-L177)）；
     - [`MallOrderPayService.java#L187-L189`](../../../ateng-solid-server/ateng-solid-ext-mall/src/main/java/io/github/atengk/solid/ext/mall/service/MallOrderPayService.java#L187-L189) 仅支持单一全局静态属性 `payMerchantCode`（默认空），调用 [`PayGatewayServiceImpl.java#L851-L860`](../../../ateng-solid-server/ateng-solid-ext-pay/src/main/java/io/github/atengk/solid/ext/pay/service/PayGatewayServiceImpl.java#L851-L860) 时永远落入同一条默认商户，**无法区分 `JSAPI` 与 `APP` 的 `appId`**；
     - 核查底座发现：`WechatPayRequest.java#L41` 与 `WechatPayTemplate.java#L3214-L3219`（`resolveAppId`）**其实已经原生支持单次下单动态覆写 `appId` 并复用同商户号 `mchId` 客户端证书**，但上层聚合入参 `UnifiedPayRequest.java` 与 `PayTemplate.java#L100-L117` 未透传 `appId` 字段！
3. **【并发 Bug】`ext-mall` 同渠道跨 `tradeScene` 重拉支付漏关旧支付单**：
   - [`MallOrderPayService.java#L171-L184`](../../../ateng-solid-server/ateng-solid-ext-mall/src/main/java/io/github/atengk/solid/ext/mall/service/MallOrderPayService.java#L171-L184) 仅以 `!channel.name().equalsIgnoreCase(order.getPayChannel())` 判定是否切换并执行 `queryAndClosePayOrderSafely`；而 `ext_mall_order` 表未记录上次 `tradeScene`，且 `idempotencyKey = orderNo + ":" + channel + ":" + tradeScene`。若买家先在小程序拉起 `WECHAT_PAY:JSAPI` 未支付，再打开 Flutter App 拉起 `WECHAT_PAY:APP`，会跳过先查后关直接新建第二笔 `WAITING` 支付单，埋下并发双付风险。
4. **【附带 Bug】`PayGatewayServiceImpl#L939` `H5` 场景错映为 `PayTradeType.PAGE`**：
   - [`PayGatewayServiceImpl.java#L934-L941`](../../../ateng-solid-server/ateng-solid-ext-pay/src/main/java/io/github/atengk/solid/ext/pay/service/PayGatewayServiceImpl.java#L934-L941) 将 `H5` 与 `PC_PAGE` 一并映射为 `PayTradeType.PAGE`，导致微信 `H5` 直接触发 `PayTemplate.java#L125` 抛错、支付宝 `H5` 误调 `payPage` 而非 `payWap`。虽不影响原生 `APP` 主链路（`#L938` 正确），若 App 内嵌 H5 或多端共用应顺手拆为 `case H5 -> PayTradeType.H5; case PC_PAGE -> PayTradeType.PAGE;`。
5. **【收银台体验缺口】`ext-mall` 缺少当前租户可用支付渠道明细探测**：
   - [`MallOrderService.java#L129-L130`](../../../ateng-solid-server/ateng-solid-ext-mall/src/main/java/io/github/atengk/solid/ext/mall/service/MallOrderService.java#L129-L130) 仅返回 `payAvailable` 与 `mockPayEnabled`；建议在 `PayGatewayService` 增加轻量只读查询（如 `listAvailableChannels(tenantId)`），使 `preview` / `orderDetail` 返回租户实际启用且配置完整的渠道集合（`WECHAT_PAY` / `ALIPAY` / `MOCK`），避免 App 收银台展示未配置商户的支付选项。

---

### 2.3 `ateng-solid-cloud-gateway` 与 `ateng-solid-security` 透传与安全护栏核查

| 核查项 | 一手源码与配置依据 | 原生 App 适配现状与注意事项 |
| :--- | :--- | :--- |
| **路由转发拓扑** | [`cloud-gateway/application.yml#L263-L305`](../../../ateng-solid-server/ateng-solid-cloud/ateng-solid-cloud-gateway/src/main/resources/application.yml#L263-L305)、[`deploy/nacos/ateng-solid-cloud-gateway.yaml#L254-L282`](../../../ateng-solid-server/deploy/nacos/ateng-solid-cloud-gateway.yaml#L254-L282) | `/app/auth/**` -> `cloud-auth`；`/app/member/**`、`/app/mall/public/**`、`/app/mall/**` -> `cloud-system`。**所有 `/app/**` 新增子端点自动命中既有路由前缀，无需新增路由段**。 |
| **多账号 `satoken-app` 鉴权与长会话** | [`cloud-gateway/application.yml#L318,L405-L406`](../../../ateng-solid-server/ateng-solid-cloud/ateng-solid-cloud-gateway/src/main/resources/application.yml#L318)、[`bootstrap/application.yml#L733-L734,L781`](../../../ateng-solid-server/ateng-solid-bootstrap/src/main/resources/application.yml#L733-L734)、`ateng-cloud/ateng-cloud-gateway/.../SaTokenGatewayFilter.java#L288-L323` | 网关按 `login-type-mappings.app: [/app/**]` 自动注册 `satoken-app` `StpLogic`；全四壳均已配置 `sa-token.dynamic-active-timeout: true`，配合 `MemberSessionService#L45-L47` 显式写入 `timeout=7d` / `activeTimeout=-1s`，原生 App 长会话跨网关**不会**被后台 30m 静默超时误踢。 |
| **匿名白名单同步红线** | [`cloud-gateway/application.yml#L426-L436`](../../../ateng-solid-server/ateng-solid-cloud/ateng-solid-cloud-gateway/src/main/resources/application.yml#L426-L436)、[`deploy/nacos/ateng-solid-cloud-gateway.yaml#L418-L428`](../../../ateng-solid-server/deploy/nacos/ateng-solid-cloud-gateway.yaml#L418-L428) | 当前 `exclude-paths` 为**逐端点精确列举**（非 `/app/auth/**` 通配，因 `/app/auth/logout` 需登录）。因此凡新增匿名端点（如 `/app/auth/wx-app/login`、`/app/auth/apple/login`、`/app/auth/password/login` 等），**必须**同步追加至网关本地 `application.yml` 与 Nacos `ateng-solid-cloud-gateway.yaml`，否则微服务模式下会被网关直接拦 401。 |
| **匿名 `X-Tenant-Id` 透传与登录态锁死** | `ateng-cloud/ateng-cloud-gateway/.../GatewayHeaderSanitizeFilter.java#L72-L75`、`GatewayTenantFilter.java#L80-L100`、[`TenantHeaderSwitchValidatorImpl.java#L32-L52`](../../../ateng-solid-server/ateng-solid-security/src/main/java/io/github/atengk/solid/security/TenantHeaderSwitchValidatorImpl.java#L32-L52)、[`TenantAvailabilityInterceptor.java#L29-L63`](../../../ateng-solid-server/ateng-solid-security/src/main/java/io/github/atengk/solid/security/TenantAvailabilityInterceptor.java#L29-L63) | 网关 `allow-header-paths: [/app/**]` 与下游 `allow-anonymous-header-paths: [/app/**]` 已完整贯通：匿名态放行并实时校验租户可用性（停用/非法抛 `101005`）；登录态下网关以会话 `tenantId` 覆写出站头、下游 `TenantAvailabilityInterceptor` 对 `/app/**` 实时检测停用租户并立即注销 `app` 会话。 |
| **新增 App 自定义请求头透传与冲突边界** | `ateng-cloud/ateng-cloud-gateway/.../AtengGatewaySecurityProperties.java#L39-L49`、`GatewayConstants.java#L110,L115` | 网关默认仅剥离 9 个内部受信头（`X-User-Id`、`X-Tenant-Id`、`X-Ignore-Tenant`、`Same-Token` 等），**默认原样透传**自定义业务头（如 `X-Client-App-Id`、`X-Client-Channel`、`X-App-Platform`、`X-App-Version`）。**高危避坑**：`X-App-Id` 已被 `GatewayConstants#L110` 占用为 API 签名默认头，`X-App-Key` 已被网关限流器占用（`cloud-gateway/application.yml#L367`），**严禁复用这两个头名**！ |
| **ArchUnit 安全守卫约束** | [`ArchitectureGuardTest.java#L781-L801, L1217-L1225, L1506-L1515`](../../../ateng-solid-server/ateng-solid-bootstrap/src/test/java/io/github/atengk/solid/ArchitectureGuardTest.java#L781-L801) | 规则 35 要求 `/app/auth/**` 逐方法显式标注 `@Anonymous` 或 `@SaCheckLogin`、`/app/member/**` 严禁出现 `@Anonymous`；规则 38 要求 `/app/mall/**`（除 `public`）严禁 `@Anonymous` 且须 `@SaCheckLogin(type="app")`。所有新增 C 端接口须严格遵守。 |

---

## 三、后端（`ext-member` / `ext-mall` / `ext-pay` / `cloud-gateway`）最小增量缺口清单

> 原则：严守“最小必要增量”，不破坏既有小程序（`ateng-solid-mp`）40 项契约与 100% 向后兼容。

| 优先级 | 编号 | 归属模块 | 最小增量改造内容 | 关键源码锚点与依赖 |
| :---: | :---: | :--- | :--- | :--- |
| **P0 · 合规红线** | `G1` | `ext-member-{api,auth,storage}` + `ext-mall` | **会员账号自助注销闭环（Apple Guideline 5.1.1(v)）**：<br>1. `ext-member-storage` 新增 `POST /app/member/account/delete`（或 `DELETE /app/member/account`），前置校验二次认证（短信验证码 `DELETE_ACCOUNT` 或近期安全确认）；<br>2. 在 `ateng-solid-common` 新增无耦合 SPI（如 `MemberAccountDeletionGuard`），由 `ext-mall` 实现拦截存在未完结订单（`PENDING_PAY`/`PENDING_SHIP`/`SHIPPED`）或进行中售后的账号注销；<br>3. 事务内匿名化 `ext_member_user`（置空 `phone`、覆写脱敏昵称/清空头像）、软删主记录、**物理删除 `ext_member_identity`**，提交后强退全端 `satoken-app` 会话，并在绑定 Apple 身份时触发 Apple `auth/revoke`。 | [`MemberProfileController.java`](../../../ateng-solid-server/ateng-solid-ext-member-storage/src/main/java/io/github/atengk/solid/ext/member/storage/controller/MemberProfileController.java)、[`MemberSmsScene.java`](../../../ateng-solid-server/ateng-solid-ext-member-api/src/main/java/io/github/atengk/solid/ext/member/api/enums/MemberSmsScene.java) |
| **P0 · 合规红线** | `G2` | `ext-member-{api,auth,storage}` + `cloud-gateway` | **Sign in with Apple 原生登录（Apple Guideline 4.8）**：<br>1. `ext_member_client` 开放 `APPLE` 渠道配置（存储 `appId`=BundleID/ServiceID、`publicConfigJson` 含 `teamId`/`keyId`、`secretConfigJson` 加密存 `.p8` 私钥供注销吊销使用）；<br>2. 新增 `POST /app/auth/apple/login`（接原生 `identityToken`、可选 `nonce`、`authorizationCode`、首登可选 `nickname`），在 `ext-member-storage` 验签 Apple OIDC JWT（`iss=https://appleid.apple.com`、`aud=appId`、`exp`、JWKS 轮换），以 `sub` 作为 `open_id` 写入 `ext_member_identity(channel_type='APPLE')`；<br>3. 同步写入网关 `exclude-paths`（本地 YAML + Nacos）。 | [`MemberAuthController.java`](../../../ateng-solid-server/ateng-solid-ext-member-auth/src/main/java/io/github/atengk/solid/ext/member/auth/controller/MemberAuthController.java)、[`RemoteMemberAuthService.java`](../../../ateng-solid-server/ateng-solid-ext-member-api/src/main/java/io/github/atengk/solid/ext/member/api/service/RemoteMemberAuthService.java) |
| **P0 · 支付必现 Bug** | `G3` | `ext-pay` | **修复支付宝 `timeExpire` 格式错配（及 `H5` 场景错映）**：<br>1. `PayGatewayServiceImpl#L730-L733` 按渠道分支格式化 `timeExpire`（微信用 RFC3339，支付宝用 `yyyy-MM-dd HH:mm:ss`）；<br>2. 顺带修正 `PayGatewayServiceImpl#L939` 将 `H5` 映射至 `PayTradeType.H5`、`PC_PAGE` 映射至 `PayTradeType.PAGE`。 | [`PayGatewayServiceImpl.java#L730-L733, L934-L941`](../../../ateng-solid-server/ateng-solid-ext-pay/src/main/java/io/github/atengk/solid/ext/pay/service/PayGatewayServiceImpl.java#L730-L733) |
| **P0 · 双端支付阻断** | `G4` | `ext-pay` + `ext-mall`（+ 可选 `ateng-boot-pay`） | **打通同租户微信 `JSAPI` 与 `APP` 双 `appId` 支付路由，并修复同渠道换 `tradeScene` 漏关旧单**：<br>1. 解决微信双端 `appId` 路由（二选一待 Grilling 拍板：**单商户动态覆写 `appId` 路线**——在 `ateng-boot-pay` `UnifiedPayRequest` 透传 `appId` 并在 `ext-pay` 商户公开配置扩展场景 `appId` 映射；或**多商户按场景编码路由路线**——在 `ext_pay_merchant` 录入独立商户记录并由 `MallOrderPayService` 按 `tradeScene` / 客户端选择 `merchantCode`）；<br>2. 修复 `MallOrderPayService#L171-L184`：将“是否需先查后关旧支付单”条件从仅比对 `channel` 升级为比对 `(channel, tradeScene)`（或在重拉前对 `order.getPayOrderNo()` 比对现有支付单场景），杜绝小程序与 App 交替支付产生并发双付单。 | [`MallOrderPayService.java#L171-L207`](../../../ateng-solid-server/ateng-solid-ext-mall/src/main/java/io/github/atengk/solid/ext/mall/service/MallOrderPayService.java#L171-L207)、[`PayMerchantPublicConfig.java#L23`](../../../ateng-solid-server/ateng-solid-ext-pay/src/main/java/io/github/atengk/solid/ext/pay/model/PayMerchantPublicConfig.java#L23) |
| **P0 · 核心登录/多租户** | `G5` | `ext-member-{api,auth,storage}` + `cloud-gateway` | **解除 `WECHAT_MP` 渠道硬编码，补齐微信 App 登录与双形态 App 引导路由**：<br>1. `SolidConstants` 新增无冲突请求头常量（如 `X-Client-App-Id` + `X-Client-Channel`，保留 `X-Mp-App-Id` 100% 兼容）；<br>2. `MemberClientAdminService` 放行 `WECHAT_APP`、`APPLE`（及可选独立 App 逻辑壳渠道），按渠道分别校验 `secretConfigJson` 结构并约束 `probe`/`qrcode` 仅限支持渠道，扩宽敏感凭据长度校验；<br>3. `MemberTenantRouteResolver#L159` 按 `(channelType, appId)` 解析客户端，完整支持独立品牌 App（`STANDALONE` 强制锁租户）与平台聚合 App（`PLATFORM_AGGREGATED` 允许切门店）；<br>4. `MemberBootConfigDTO` 增补原生 App 能力位（`wechatAppEnabled`、`appleLoginEnabled` 等）；<br>5. 新增 `POST /app/auth/wx-app/login`（在 `ext-member-storage` 换取 `openId`/`unionId`，复用同租户 `unionId` 与既有 `WECHAT_MP` 会员无缝归并）并同步加入网关 `exclude-paths`。 | [`MemberTenantRouteResolver.java#L156-L170`](../../../ateng-solid-server/ateng-solid-ext-member-storage/src/main/java/io/github/atengk/solid/ext/member/storage/support/MemberTenantRouteResolver.java#L156-L170)、[`MemberClientAdminService.java#L423-L432`](../../../ateng-solid-server/ateng-solid-ext-member-storage/src/main/java/io/github/atengk/solid/ext/member/storage/service/MemberClientAdminService.java#L423-L432)、[`MemberBootConfigDTO.java`](../../../ateng-solid-server/ateng-solid-ext-member-api/src/main/java/io/github/atengk/solid/ext/member/api/dto/MemberBootConfigDTO.java) |
| **P1 · 体验完善** | `G6` | `ext-member-storage` + `ext-mall` + `ext-pay` | **补齐 C 端身份管理与收银台动态通道探测**：<br>1. `ext-member-storage` 新增 `GET /app/member/identities`、绑定微信 App/Apple、解绑第三方身份（带“最后登录方式防锁死”校验）；<br>2. `PayGatewayService` 新增 `listAvailableChannels(tenantId)` 轻量只读能力，`MallOrderPreviewVO` 与 `MallOrderVO` 增补 `availablePayChannels` 列表供 Flutter 收银台按实况渲染支付方式；<br>3. `SmsLoginRequest` / `RemoteMemberAuthServiceImpl` 规范化 `APP-IOS` / `APP-ANDROID` 设备类型常量（`mock/login` 可选透传 `deviceType`）。 | [`MemberProfileController.java`](../../../ateng-solid-server/ateng-solid-ext-member-storage/src/main/java/io/github/atengk/solid/ext/member/storage/controller/MemberProfileController.java)、[`MallOrderService.java#L122-L131`](../../../ateng-solid-server/ateng-solid-ext-mall/src/main/java/io/github/atengk/solid/ext/mall/service/MallOrderService.java#L122-L131) |
| **P2 · 按需增强** | `G7` | `ext-member` / 未来新扩展 | **账号密码登录、App 版本发布/强更与设备 Push Token 管理**（均为可选项，首期 C 端纯免密+商城骨架可不强依赖，留待 Grilling 确定是否纳入 Phase 4 首期范围）。 | Flyway `V1.0.2` 或独立轻量扩展模块（顺位 `280+`） |

---

## 四、上游底座（`ateng-boot` / `ateng-cloud`）通用能力现状与潜在缺口评估

> 严格遵循 [`docs/agents/foundation-first-gate.md`](../../agents/foundation-first-gate.md)（底层零补丁、通用能力沉淀至底座、严禁底座写死 `ateng-solid` 专属约定）。下表严格按 **已直接就绪 / 现有模块小幅增强 / 建议新建或暂缓** 三档归类。

### 4.1 已直接就绪（零底座改造即可承载）

| 底座模块 | 核实能力与源码锚点 | 原生 App 消费方式 |
| :--- | :--- | :--- |
| **`ateng-boot-sms`** | 15+ 主流短信厂商 + `MockSmsProvider` + `SmsTemplate`（`ateng-boot/ateng-boot-sms/.../SmsTemplate.java`） | 已被 `ext-member-auth` 封装为 `AtengSmsTemplateMemberSmsSender`，Flutter 端直接复用 `/app/auth/sms/{send,login}` 与 `/app/member/bind-phone`。 |
| **`ateng-boot-storage`** | `StorageOperations`（`ateng-boot/ateng-boot-storage/.../StorageOperations.java#L548-L614`）已完整支持服务端中转上传、2h `inline` 预签名下载、预签名 PUT 直传（`getPresignedUploadUrl`）与分片预签名直传（`getPresignedUploadPartUrl`）+ `StorageGuard` 魔数守卫 | 头像与售后凭证直接复用现有中转上传接口；后续若 App 有短视频/大图直传需求，可直接基于 `getPresignedUploadUrl` 开放直传签发端点。 |
| **`ateng-boot-satoken`** | 多账号 `StpLogic`（`satoken-app`）、`dynamic-active-timeout` 单令牌覆写长会话、路径级匿名租户头白名单 `allowAnonymousHeaderPaths`（`B91`）与 `TenantHeaderSwitchValidator` SPI | 全链路已由第三阶段闭环就绪，支持 Android/iOS 与小程序多设备并行在线及单设备注销/全端强退。 |
| **`ateng-cloud-gateway`** | `SaTokenGatewayFilter` 多账号动态 `StpLogic`、`GatewayTenantFilter` 路径级 `allowHeaderPaths`（`C26`）、`GatewayHeaderSanitizeFilter` 仅剥离内部敏感头且透传自定义业务头、`GatewayCryptoFilter`/`GatewaySignGuardFilter` | 直接承载 `/app/**` 流量、自定义 App 标识头（避开 `X-App-Id`/`X-App-Key`）与 `satoken-app` 长会话；零底座改造需求。 |
| **`ateng-boot-wechat-mp`** | 微信小程序专有协议（`jscode2session`、`getuserphonenumber`、`getwxacodeunlimit`、`subscribe/send`，`B90`） | 维持专职服务微信小程序端；**不建议**强塞微信 App / Apple 协议破坏模块高内聚。 |

### 4.2 现有模块小幅增强（建议提通用底座 Issue `[B92+]`，按 Grilling 结果决定是否触发）

| 建议编号 | 底座模块 | 源码锚点与现状缺口 | 建议通用增强方向 | 是否阻塞 Phase 4 首期 |
| :---: | :--- | :--- | :--- | :---: |
| **`[B92]`** | **`ateng-boot-pay`** | `WechatPayRequest.java#L41` 与 `WechatPayTemplate.java#L3214-L3219` 已支持单次收单动态覆写 `appId`（同 `mchId` 复用证书与 HTTP 客户端），但顶层 `UnifiedPayRequest.java` 与 `PayTemplate.java#L100-L117` 未透传 `appId` 字段。 | 在 `UnifiedPayRequest` 增加可选 `appId` 字段并在 `PayTemplate#pay`（微信分支）透传至 `WechatPayRequest.appId`，使同一直连商户号可零密钥冗余同时服务小程序（`JSAPI`）与原生 App（`APP`）。 | **取决于 Grilling 支付商户建模决策**（若采纳单商户多 `appId` 复用则高优；若采纳双商户记录路由则非阻塞） |
| **`[B93]`** | **`ateng-boot-social`** | 1. `SocialOAuthProvider#L82-L84` 默认 `directExchangeUser` 抛 `7011`，且 `WechatOpenOAuthProvider`（`#L29-L184`）未覆写直传 `code` 换码；<br>2. `OidcOAuthProvider`（`#L116-L154`）仅支持浏览器 `authorization_code` 换码，未暴露直接验签原生 SDK `identityToken` 入口，且缺少 Apple `private_key_jwt`（`.p8` ES256 动态签发 `client_secret`）能力以调用 Apple `auth/token` 与 `auth/revoke`；<br>3. `SocialAppFactory.java#L65` 仅注入单个 `SocialAppConfigProvider` Bean（`getIfAvailable()`），单体下 `ext-auth-social`（B 端）与 `ext-member`（C 端）无法同时注册各自动态供给器。 | 1. 为 `WechatOpenOAuthProvider` 补齐 `directExchangeUser`（支持移动端 SDK 授权 `code` 跳过 `state`/`redirect_uri` 直接换取 `openid`/`unionid`/资料）；<br>2. 新增通用 `AppleOAuthProvider`（或增强 `OidcOAuthProvider`）：支持原生 `identityToken` 无状态 JWKS 验签（复用既有纯 JDK 17 `OidcJwsVerifier` + `OidcMetadataManager`）与 ES256 `private_key_jwt` 动态签发 `client_secret`（用于换码及 `revokeToken`）；<br>3. `SocialAppFactory` 升级为 `ObjectProvider<SocialAppConfigProvider>` 链式遍历（`orderedStream()` 首个非空命中），彻底消除多业务域共存冲突。 | **高优先级（若选择复用于底座）**；遵循零补丁纪律，严禁在 `ext-member` 复制一套手写 HTTP/JWKS 验签补丁绕过底座 |
| **`[B94]`** | **`ateng-boot-realtime`** | `SaTokenRealtimeAuthProvider.java#L19, L80, L172-L178` 仅读取全局唯一 `ateng.boot.realtime.auth.login-type`（`ateng-solid` 已绑定为 `admin` / `satoken-admin` 供 `ext-notice` 与 `ext-screen` 使用），无法在同进程内为 C 端 `/app/**` WS/SSE 端点独立校验 `satoken-app`。 | 在 `RealtimeProperties.EndpointProperties` 增加端点级可选 `loginType` / `tokenName` 覆写，使 `SaTokenRealtimeAuthProvider` 优先按命中端点解析 `StpLogic`。 | **非阻塞**（仅当 Phase 4 明确要求 App 内实时 WS/SSE 长连接时触发） |

### 4.3 建议新建或暂缓（当前底座完全空白）

| 能力领域 | 底座核查实证 | 处置建议 |
| :--- | :--- | :--- |
| **移动端系统级离线推送（APNs / FCM / 华为 / 小米 / OPPO / vivo / 荣耀 / 聚合 Push）** | `ateng-boot-notification`（`Platform.java#L16-L37`）定位明确为 B 端群机器人 Webhook（`DINGTALK`/`WECOM`/`FEISHU`/`GENERIC`）；全仓检索 `apns`/`fcm`/`getui`/`jpush`/`umeng` 零实现。 | **建议暂缓（Phase 4 首期裁出）**：国内 Android 多厂商通道证书/资质/SDK 维护成本极高，待真正需要离线促活/发货强提醒时，在 `ateng-boot` 独立孵化通用 `ateng-boot-push`（或优先对接厂商聚合/个推/极光）而非塞进 `ateng-boot-notification`。 |
| **App 版本发布、强制升级策略与渠道包管理** | `ateng-boot` / `ateng-cloud` / `ateng-solid-server` 全仓无任何版本检查、强更/软更弹窗、渠道包元数据能力。 | **按业务需要评估（属业务扩展域，非 `ateng-boot` 底座职责）**：若首期上架商店需要“强制更新/维护公告”兜底，建议在 `ateng-solid-server` 作为轻量独立扩展或 `ext-member` 附加只读配置能力实现，无需沉淀至 `ateng-boot`。 |
| **App 设备登记与安全风控（设备指纹 / Push Token / 在线设备列表）** | Sa-Token 已记录 `deviceType` 与单设备 Token（支持多设备并行与单端登出），但无设备信息台账表。 | **建议暂缓**：首期依赖 Sa-Token 多设备会话机制即可；待接入移动 Push 时再统一建 `ext_member_device` 设备令牌表。 |

---

## 五、留待下游 Grilling 拍板的关键决策点

以下 7 项核心架构与范围边界决策直接影响 Phase 4 蓝图、底座 Issue 编排及后端最小增量范围，留待 Grilling 阶段逐项敲定：

1. **决策点 1：Phase 4 首期登录矩阵与合规范围**
   - **背景**：Apple App Store 审核红线要求：只要 iOS App 包含微信等第三方登录，就**必须**同等提供 Sign in with Apple（Guideline 4.8）；只要支持账号创建，就**必须**提供 App 内自助账号注销（Guideline 5.1.1(v)）。
   - **待拍板**：首期登录方式是采用 **「短信验证码 + 非生产 Mock」（最小闭环，可暂不触发 Apple 4.8，但仍须做自助注销）**，还是 **「短信 + 微信 App + Sign in with Apple + Mock」（完整国内上架态）**？以及是否需要补充 **C 端账号密码登录/改密**（当前 `ext_member_user` 无密码列）？
2. **决策点 2：微信 App / Sign in with Apple 协议层归属（底座优先 vs 范围裁剪）**
   - **背景**：`ateng-boot-social` 已有 `WechatOpenOAuthProvider` 与纯 JDK 17 `OidcJwsVerifier`，但缺失 `directExchangeUser`、原生 Apple `identityToken` 验签、`.p8` ES256 `client_secret` 签发及多 `SocialAppConfigProvider` 链式加载（`[B93]`）。
   - **待拍板**：若首期纳入微信 App 与 Apple 登录，是否严格按零补丁门禁先向 `ateng-boot` 提 `[B93]` 并在 `1.2.3-SNAPSHOT` 联调？抑或首期先以短信 + Mock 跑通 Flutter 完整业务骨架，将第三方原生登录拆为 Wave 2 增量单？
3. **决策点 3：多租户 App 形态与自定义请求头契约**
   - **背景**：独立品牌白标 App 需要服务端通过客户端标识强锁 `effectiveTenantId`（类似独立小程序的 `X-Mp-App-Id`），而 `X-App-Id` / `X-App-Key` 已被网关开放平台签名与限流占用。
   - **待拍板**：Phase 4 是否同时支持**独立品牌 App（`STANDALONE`）与平台聚合 App（`PLATFORM_AGGREGATED`）双形态**？若是，客户端标识请求头是否统一拍板为 `X-Client-App-Id` + `X-Client-Channel`（并向下 100% 兼容 `X-Mp-App-Id`），`ext_member_client` 开放哪些 `channel_type` 枚举值？
4. **决策点 4：微信支付 `JSAPI`（小程序）与 `APP`（移动应用）双 `appId` 同租户共存模型**
   - **背景**：同一租户同时运营小程序与 Flutter App 时，微信支付 V3 要求二者使用不同 `appid`（通常共享同一 `mchId` 证书/私钥）。
   - **待拍板**：采用 **单商户动态覆写 `appId` 路线**（底座 `[B92]` `UnifiedPayRequest` 透传可选 `appId` + `ext-pay` 单商户按场景/附加 `appId` 映射，一份证书零重复配置），还是 **多商户按场景编码路由路线**（`ext_pay_merchant` 录入两条商户记录 + `ext-mall` 按 `tradeScene` 配置/路由不同 `merchantCode`）？
5. **决策点 5：账号自助注销（Apple 5.1.1(v)）的业务边界与校验强度**
   - **背景**：`ext_member_identity` 为物理表无软删，且会员可能在 `ext-mall` 存在在途订单/售后。
   - **待拍板**：注销是否采用**即时不可逆注销**（强校验零在途订单/售后 + 短信或近期登录二次验证 + 匿名化主表 + 物理删身份表 + 强退全端会话），还是需要**冷静期延迟注销**（如 7/15 天定时任务清理）？
6. **决策点 6：移动端图片格式（iOS `HEIC`）与本地存储 URL 策略**
   - **背景**：后端 `MemberAvatarStorageHelper` 与 `MallMediaStorageHelper` 魔数守卫均限定 `jpg`/`jpeg`/`png`/`webp`。
   - **待拍板**：是否锁定为**Flutter 客户端上传前统一压缩并转码为 JPEG/WebP**（推荐，兼顾带宽、跨端兼容性与服务端零改造），还是要求后端增加 `HEIC` 魔数放行？
7. **决策点 7：App 版本更新检查、实时长连接（WS/SSE）与离线 Push 的分期边界**
   - **背景**：当前后端与底座均无 App 版本管理与移动厂商 Push；`ateng-boot-realtime` 单实例锁定 `admin` 登录体系（`[B94]`）。
   - **待拍板**：确认 Phase 4 首期是否明确**裁出**离线厂商 Push 与 App 内实时 WS/SSE 推送（仅用短轮询收口支付状态），并决定是否将极简 **App 版本检查接口（强更/软更提示）** 纳入首期范围或一并留待二期？
