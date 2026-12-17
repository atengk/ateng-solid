# 第二阶段 Wave 3 详细实施规格 — Spec 10A：统一商业支付中心 (`ext-pay`)

> **文档状态**：`已定稿 · B76/B77 (ateng-boot 1.2.2-SNAPSHOT) 已在底座 dev 闭环并刷新本地联调环境，可按 T1 ~ T6 依次推进实现（合入 main 前仍须锁回底座正式版）`（依据 [`AGENTS.md`](../../AGENTS.md) 重型任务门禁）。
>
> **上游蓝图与决策真源**：[Wave 3 (P2) 总蓝图](./phase2-wave3-p2-extensions-blueprint.md) · [P2-4 统一商业支付中心三底座调研](./_research/phase2-wave3-p2-pay-foundations.md) · [`ADR-0005`（可插拔扩展模型）](../adr/0005-kernel-plus-pluggable-extensions.md) · [`ADR-0008`（脚手架脱壳与引用计数裁剪）](../adr/0008-scaffold-customization-and-agent-handoff.md) · [`ADR-0010`（双轨管理端架构）](../adr/0010-dual-admin-web-vben-architecture.md) · [`ADR-0024`（多租户统一支付网关与对账架构决策）](../../ateng-solid-server/docs/adr/0024-ext-pay-multi-tenant-gateway-and-reconcile-architecture.md) · [`contracts.md`](../agents/contracts.md) · [`foundation-enhancements-checklist.md`](./foundation-enhancements-checklist.md)
>
> **关联路线图与上游底座单**：Spec 主工单 [`atengk/ateng-solid#280`](https://github.com/atengk/ateng-solid/issues/280) · 总路线图 [`atengk/ateng-solid#190`](https://github.com/atengk/ateng-solid/issues/190) · 调研单 [`#274`](https://github.com/atengk/ateng-solid/issues/274) · Wave 3 P2 收口单 [`#279`](https://github.com/atengk/ateng-solid/issues/279) · 后端底座 [`B76` (`atengk/ateng-boot#1260`)](https://github.com/atengk/ateng-boot/issues/1260)、[`B77` (`#1261`)](https://github.com/atengk/ateng-boot/issues/1261)

---

## 1. 范围收敛、模块边界与明确非目标

### 1.1 本期交付范围（Spec 10A）

1. **共享内核纯 Java 支付 SPI 与安全围栏（`ateng-solid-common` + 宿主机）**：
   - 在 `ateng-solid-common` 新增 `io.github.atengk.solid.common.spi.pay` 包与 `PayCommonAutoConfiguration`（零 `ateng-boot-pay`/Web/ORM/Dubbo 依赖，枚举不实现 `IBaseEnum`），暴露 `PayGatewayService`（`isAvailable()`、`unifiedPay`、`queryOrder`、`closeOrder`、`refund`、`queryRefund`）、不可变命令/结果模型、默认 `NoopPayGatewayService` 以及事务提交后（`afterCommit`）标准领域事件（`PaySucceededEvent`、`PayClosedEvent`、`PayRefundedEvent`）；
   - 实现既有 `OpenWebhookEventDescriptor` 自动注册 `pay.order.succeeded`、`pay.order.closed`、`pay.refund.succeeded` 三项标准出站事件，并通过 `OpenWebhookEventPublisher`（裁剪或停用 `ext-open-platform` 时静默退化 `Noop`）幂等投递；
   - 在三壳 `ateng.boot.web.operate-log.default-exclude-params` 追加全部支付私钥、APIv3 密钥、证书内容及 `mockSecret` 键名；在 `bootstrap`、`cloud-system`（及 Nacos 模板）配置 `ateng.boot.web.xss.exclude-urls` 排除 `/public/ext/pay/notify/**`；在 `ArchitectureGuardTest` 强制校验 `/public/ext/pay/notify/**` 全部标注 `@Anonymous`。
2. **官方可插拔扩展 `ateng-solid-ext-pay`（单模块 · 双态同源）**：
   - 同源装配至 `ateng-solid-bootstrap` 与 **`ateng-solid-cloud-system`**（不拆分 `-api` 切片，不挂载 `cloud-auth`，坚守 `requiresExtensions: []`）；
   - 新增 `ExtPayEnvironmentPostProcessor` 按 `ateng.solid.ext.pay.enabled`（默认 `false`）单开关联动 `ateng.boot.pay.enabled`，并强制关闭底座内置控制器（`callback.enabled=false`）、转账（`transfer.enabled=false`）、分账（`profit-sharing.enabled=false`）与默认回退（`registry.fallback-to-default=false`）；`SolidExtensionDescriptor` 声明 `id = "pay"`、`exposeBeforeLogin = false`、`isTenantPackageGated() = true`；
   - 独立双库 Flyway（`ExtensionFlywayConventions`：`ext_pay`，历史表 `flyway_schema_history_ext_pay`，顺位 `order = 250`）独占 **6 表**：`ext_pay_merchant`、`ext_pay_order`（`@Version`）、`ext_pay_refund`（`@Version`）、`ext_pay_notify_log`（无软删只读）、`ext_pay_reconcile_batch`（无软删不可变批次）、`ext_pay_reconcile_diff`；在 `2000 基础配置` 下幂等写入确定性菜单与权限种子 **`65000 ~ 65011`**（`platform_only = 0`）；独占业务错误码段 **`126000 ~ 126999`**（实际使用 `126001 ~ 126022`）；
   - 落地多租户直连双模托管（微信平台公钥/自动平台证书 + 支付宝普通公钥/公钥证书 + `MOCK`）、入库私钥 PKCS#8 与 X.509 PEM 强校验、`StrictEncryptTypeHandler` 加密与模式切换废弃密文清洗、Redis Pub/Sub 集群热驱逐（含 `instanceId` 回环过滤）、防重付/防超退三段式无长事务状态机、高熵 24 位 `notifyToken` 防伪单入口与 `MOCK` HMAC-SHA256 验签、每 5 分钟先查单再关单超时扫描、每日 `02:30` 三源统一 `PayBillParser` 日终对账与差异补账/核销、每日 `04:05` `90d` 通知日志清理及 `prod` 4 项启动 Fail-Fast 守卫。
3. **Cloud 网关路由、围栏解耦、Compose 与共享前端引用计数**：
   - `ateng-solid-cloud-gateway` 与 Nacos 模板声明双路由 `solid-ext-pay-notify`（`order: -10`，`anonymous-only-paths` + 排除 `crypto`/`sign` + `#{@apiKeyResolver}` 限流）与 `solid-ext-pay-admin`（`order: 0`）；同步将 `crypto.exclude-paths` 与 `sign.exclude-paths` 父键抽离 `EXT:SSO_SERVER_CFG` 围栏实现多扩展安全解耦；
   - `deploy/compose/.env.example` 与 `compose*.yaml` 新增 `EXT:PAY_COMPOSE`；
   - 升级 `scripts/customize/extensions-manifest.mjs` 的 `SharedFoundationAssetSpec` 契约支持 `adminWebPackageDependencies`，新增共享资产 **`barcode-qrcode`**（`owners: ['auth-mfa', 'pay']`）并从 `auth-mfa` 移出 `@atengk/barcode-vue` 独占声明，注册 `id: 'pay'` 并通过 `workspace.sh sync-tools` 与交叉裁剪测试。
4. **分层双轨管理端 1:1 交付（`65000 支付中心`）与离线 E2E**：
   - 自研端 `admin-web` 与 VBen 端 `admin-web-vben` 1:1 对称落地 5 Tab 支付中心（商户通道配置 / 支付订单 / 退款单 / 异步通知日志 / 对账管理）、只写/掩码抽屉（复用 `ext-message` 范式）、离线对账单上传弹窗与「沙箱收银测试」弹窗（自研端复用 `@atengk/barcode-vue/qrcode` `<AtengQRCode>`，VBen 端严守 `ADR-0010` 零 `@atengk/*` 使用 `antdv-next` `<QRCode>`）；
   - 根仓 `e2e/` 落地离线零外部沙箱密钥双态双端全闭环验收与 `auth-mfa × pay` 交叉裁剪回归。

### 1.2 明确非目标（Out of Scope）

1. **严禁跨租户 `platform_shared` 商户兜底**：支付涉及真实资金入账与财务归集，每个租户（含平台默认租户 `0`）必须隔离使用自有商户配置；仅允许租户内按渠道设置 `is_default`。
2. **不做业务订单、钱包账户、转账与分账**：不做电商商品/购物车/业务订单、不做用户钱包/账户记账；物理禁用底座 `PayTransferService`（商家转账到零钱）与 `ProfitSharingService`（多方分账）；本期不接入 Stripe、银联等其他渠道，管理台首期不开放微信服务商/支付宝 ISV 配置表单（仅在 `public_config_json` 预留字段）。
3. **严禁混用本地静态 YAML 商户配置或回退默认商户**：生产/运行时全部商户配置由 `ext_pay_merchant` 数据库加密托管，强制 `ateng.boot.pay.registry.fallback-to-default=false`。
4. **严禁停用商户阻断在途交易闭环**：商户停用（`status=1`）仅禁止发起新单；已存在的在途支付单必须继续放行异步回调验签入账、主动查单、关单、退款与 T-1 对账；存在历史交易或退款单的商户严禁删除。
5. **严禁外调第三方支付渠道期间持有数据库长事务**：统一下单、退款、主动查单、关单、下载对账单全部采用“短事务预落/校验 ➔ 事务外网关调用 ➔ 短事务 CAS 回写”。
6. **严禁使用自建异步任务或变更内核 DDL**：严禁耦合 `ext-job-local`、`ext-task-center`、`ext-open-platform`、`ext-audit-diff`（保持 `requiresExtensions: []`）；严禁修改任何内核系统表结构或 Flyway 写入假凭据商户；严禁修改外部 `ateng-boot`/`ateng-cloud`/`ateng-ui` 三底座源码；VBen 端严禁引入任何 `@atengk/*` 依赖。

---

## 2. 共享内核与安全守卫最小增量深接缝

### 2.1 `ateng-solid-common` 纯 Java `spi/pay` 契约与 `Noop` 自动装配

在 `ateng-solid-common` 的 `io.github.atengk.solid.common.spi.pay` 包下新增以下纯 Java 契约（仅依赖 JDK 与 `ateng-solid-common` 已有事件基类 `DomainEvent`，**严禁引用 `ateng-boot-pay`、Spring Web、ORM 或 Dubbo 类型**；全部模型实现 `Serializable`；**全部枚举严禁实现 `IBaseEnum`** 防污染内核 `/admin/system/enums`）：

1. **正交支付领域枚举**：
   ```java
   package io.github.atengk.solid.common.spi.pay;

   /**
    * 统一商业支付渠道类型（非 IBaseEnum）。
    */
   public enum PayChannelType {
       WECHAT_PAY,
       ALIPAY,
       MOCK
   }

   /**
    * 统一支付交易场景类型（与渠道正交；PC_PAGE 映射底座 PayTradeType.PAGE）。
    */
   public enum PayTradeScene {
       NATIVE,
       JSAPI,
       H5,
       APP,
       PC_PAGE
   }

   /**
    * 支付单主生命周期状态（到达 SUCCESS 终态后不再被退款改写）。
    */
   public enum PayOrderState {
       WAITING,
       SUCCESS,
       CLOSED,
       EXPIRED
   }

   /**
    * 支付单正交退款聚合状态。
    */
   public enum PayOrderRefundState {
       NONE,
       PARTIAL,
       FULL
   }

   /**
    * 单笔退款单生命周期状态。
    */
   public enum PayRefundState {
       PENDING,
       SUCCESS,
       FAILED
   }
   ```

2. **命令与结果契约（不可变 `record`）**：
   ```java
   package io.github.atengk.solid.common.spi.pay;

   import java.io.Serializable;
   import java.math.BigDecimal;
   import java.time.LocalDateTime;

   /**
    * 统一下单指令（金额元，最多两位小数）。
    */
   public record PayUnifiedOrderCommand(
           Long tenantId,
           PayChannelType channel,
           PayTradeScene tradeScene,
           String merchantCode,
           String bizType,
           String bizOrderNo,
           String idempotencyKey,
           String subject,
           String description,
           BigDecimal amount,
           String clientIp,
           String openid,
           String buyerId,
           String returnUrl,
           String attach,
           Integer expireMinutes
   ) implements Serializable {}

   /**
    * 统一下单结果（含跨场景扁平支付凭据与标准字段）。
    */
   public record PayUnifiedOrderResult(
           boolean available,
           String payOrderNo,
           PayChannelType channel,
           PayTradeScene tradeScene,
           String merchantCode,
           PayOrderState status,
           BigDecimal amount,
           String qrCode,
           String payUrl,
           String formHtml,
           String orderString,
           String prepayId,
           String jsapiParamsJson,
           String appParamsJson,
           LocalDateTime expireTime
   ) implements Serializable {

       public static PayUnifiedOrderResult unavailable() {
           return new PayUnifiedOrderResult(false, null, null, null, null,
                   null, null, null, null, null, null, null, null, null, null);
       }
   }

   public record PayOrderQueryCommand(Long tenantId, String payOrderNo, boolean syncFromChannel)
           implements Serializable {}

   public record PayOrderDetailResult(
           boolean available,
           String payOrderNo,
           String bizType,
           String bizOrderNo,
           PayChannelType channel,
           PayTradeScene tradeScene,
           String merchantCode,
           PayOrderState status,
           PayOrderRefundState refundStatus,
           BigDecimal totalAmount,
           BigDecimal paidAmount,
           BigDecimal refundedAmount,
           String channelTradeNo,
           String attach,
           LocalDateTime payTime,
           LocalDateTime expireTime,
           LocalDateTime closeTime
   ) implements Serializable {

       public static PayOrderDetailResult unavailable() {
           return new PayOrderDetailResult(false, null, null, null, null, null, null,
                   null, null, null, null, null, null, null, null, null, null);
       }
   }

   public record PayOrderCloseCommand(Long tenantId, String payOrderNo, String reason)
           implements Serializable {}

   public record PayOrderCloseResult(boolean available, boolean closed, PayOrderState status)
           implements Serializable {}

   public record PayRefundCommand(
           Long tenantId,
           String payOrderNo,
           String outRefundBizNo,
           BigDecimal refundAmount,
           String reason
   ) implements Serializable {}

   public record PayRefundResult(
           boolean available,
           String refundNo,
           String payOrderNo,
           PayRefundState status,
           BigDecimal refundAmount,
           String channelRefundNo,
           String failReason,
           LocalDateTime refundTime
   ) implements Serializable {

       public static PayRefundResult unavailable() {
           return new PayRefundResult(false, null, null, null, null, null, null, null);
       }
   }

   public record PayRefundQueryCommand(Long tenantId, String refundNo, boolean syncFromChannel)
           implements Serializable {}
   ```

3. **门面接口与 `Noop` 自动装配**：
   ```java
   package io.github.atengk.solid.common.spi.pay;

   /**
    * 面向核心域与远期多端（mp / app / biz-*）开放的统一支付网关 SPI。
    */
   public interface PayGatewayService {

       default boolean isAvailable() {
           return false;
       }

       PayUnifiedOrderResult unifiedPay(PayUnifiedOrderCommand command);

       PayOrderDetailResult queryOrder(PayOrderQueryCommand command);

       PayOrderCloseResult closeOrder(PayOrderCloseCommand command);

       PayRefundResult refund(PayRefundCommand command);

       PayRefundResult queryRefund(PayRefundQueryCommand command);
   }
   ```
   - `NoopPayGatewayService`：`isAvailable()` 返回 `false`，`unifiedPay`/`queryOrder`/`refund`/`queryRefund` 返回 `*.unavailable()`，`closeOrder` 返回 `new PayOrderCloseResult(false, false, null)`；
   - `PayCommonAutoConfiguration`：在 `ateng-solid-common` `AutoConfiguration.imports` 注册，`@ConditionalOnMissingBean(PayGatewayService.class)` 装配 `NoopPayGatewayService`。

4. **标准 `afterCommit` 领域事件与出站 Webhook 目录注册**：
   - 新增领域事件：`PaySucceededEvent(Long tenantId, String payOrderNo, String bizType, String bizOrderNo, PayChannelType channel, String merchantCode, BigDecimal paidAmount, String channelTradeNo, String attach, LocalDateTime payTime)`、`PayClosedEvent(Long tenantId, String payOrderNo, String bizType, String bizOrderNo, PayOrderState closeStatus, LocalDateTime closeTime)`、`PayRefundedEvent(Long tenantId, String refundNo, String payOrderNo, String bizType, String bizOrderNo, BigDecimal refundAmount, BigDecimal totalRefundedAmount, PayOrderRefundState orderRefundStatus, LocalDateTime refundTime)`（均实现 `DomainEvent` + `Serializable`）；
   - `ExtPayWebhookEventDescriptor`（位于 `ateng-solid-ext-pay`，实现 `OpenWebhookEventDescriptor`）向开放平台自动暴露 3 项事件目录：
     - `pay.order.succeeded`（支付成功通知）
     - `pay.order.closed`（订单关闭/过期通知）
     - `pay.refund.succeeded`（退款成功通知）
   - 支付成功、关单/过期、退款成功事务提交后（`TransactionSynchronization#afterCommit`），同步通过 `DomainEventPublisher` 广播进程内领域事件，并调用可选 `OpenWebhookEventPublisher#publish(tenantId, deterministicEventId, eventType, payload)`（其中 `pay.order.succeeded` 使用 `payOrderNo + ":pay.order.succeeded"`、`pay.order.closed` 使用 `payOrderNo + ":pay.order.closed"`、`pay.refund.succeeded` 使用 `refundNo + ":pay.refund.succeeded"` 防重复投递）。

### 2.2 宿主机安全审计、XSS 排除与 ArchUnit 增量守卫

1. **三壳审计排除参数增量**：
   - 在 `ateng-solid-bootstrap/src/main/resources/application.yml`、`ateng-solid-cloud-system/src/main/resources/application.yml` 与 `deploy/nacos/ateng-solid-cloud-system.yaml` 的 `ateng.boot.web.operate-log.default-exclude-params` 追加：
     `apiV3Key`、`privateKey`、`alipayPublicKey`、`wechatPayPublicKey`、`appCertContent`、`alipayCertContent`、`alipayRootCertContent`、`mockSecret`（保留既有 `secretConfig`、`privateKeyPem`）。
2. **下游 `XssFilter` 豁免支付宝表单与微信验签头**：
   - 在 `ateng-solid-bootstrap/src/main/resources/application.yml`、`ateng-solid-cloud-system/src/main/resources/application.yml` 与 `deploy/nacos/ateng-solid-cloud-system.yaml` 的 `EXT:PAY_CFG` 围栏中声明：
     ```yaml
     # === EXT:PAY_CFG:START ===
     ateng:
       boot:
         web:
           xss:
             exclude-urls:
               - /public/ext/pay/notify/**
     # === EXT:PAY_CFG:END ===
     ```
   - 核实 `ateng-boot-web` `XssFilter` 配置绑定：当默认 `xss.enabled` 为 `false` 或后续开启 `true` 时，`/public/ext/pay/notify/**` 均跳过 `XssHttpServletRequestWrapper` 参数转义与请求头清洗，确保支付宝表单参数与 `Wechatpay-*` 请求头零损坏。
3. **`ArchitectureGuardTest` 守卫强化**：
   - 参照既有规则 20 对 `/public/ext/screen/**` 的强校验，在 `ArchitectureGuardTest`（含 `EXT:PAY_CFG` 或通配匿名路径守卫）强制断言所有挂载 `/public/ext/pay/notify/**` 的 Controller 方法或类均必须显式标注 `@Anonymous`。

---

## 3. 后端单模块架构、配置属性与 `prod` Fail-Fast 守卫 (`ateng-solid-ext-pay`)

### 3.1 模块定位与 `SolidExtensionDescriptor`

- 新建 Maven 模块 `ateng-solid-ext-pay`（同源装配至 `ateng-solid-bootstrap` 与 `ateng-solid-cloud-system` 的 `EXT:PAY_DEP` 围栏）：
  - 直接依赖：`ateng-solid-common`、`ateng-solid-system-api`、`ateng-boot-pay`（纳入 `ateng-boot-bom`）；
  - 严禁依赖 `ateng-solid-system`、`ateng-solid-auth`、`ateng-solid-ext-*`（`requiresExtensions: []`）；
  - `service`/`support`/`scheduler`/`provider` 包严禁引入 `jakarta.servlet.*`；Controller 禁止注入 `*Mapper` 或返回 Entity。
- `SolidExtensionDescriptor`：
  - `id()` = `"pay"`
  - `isEnabled()` = `properties.isEnabled()`
  - `exposeBeforeLogin()` = `false`
  - `isTenantPackageGated()` = `true`（多租户下受租户套餐内 `65000` 菜单授权门控；平台超管观察态与普通租户管理员按菜单权限正常治理）

### 3.2 `SolidExtPayProperties` 与 `ExtPayEnvironmentPostProcessor`

1. **`SolidExtPayProperties`**（`@ConfigurationProperties(prefix = "ateng.solid.ext.pay")`，严禁 `@Value`/`@RefreshScope`）：

| 配置键 | 类型 | 默认值 | 说明与约束 |
| :--- | :---: | :---: | :--- |
| `enabled` | `boolean` | `false` | 扩展总开关（默认闭关） |
| `allow-mock-in-prod` | `boolean` | `false` | 生产环境是否允许使用 `MOCK` 通道（`prod` 强制保持 `false`） |
| `public-notify-base-url` | `String` | `http://localhost:28100` | 对外异步回调基址（无尾斜杠、禁带 `?`/`#`；`prod` 必填合法 `https://` 非回环公网基址） |
| `default-expire-minutes` | `int` | `30` | 默认订单有效期（分钟，允许范围 `5 ~ 1440`） |
| `max-notify-body-bytes` | `int` | `262144` | 公开回调入站最大字节数（默认 `256KB`） |
| `notify-timestamp-window-seconds` | `long` | `300` | `MOCK` 回调时间戳防重放窗口（默认 `±300s`） |
| `expire-scan-enabled` | `boolean` | `true` | 是否启用超时未支付订单扫单关单调度 |
| `expire-scan-cron` | `String` | `0 */5 * * * ?` | 超时订单扫单 Cron（默认每 5 分钟） |
| `expire-scan-batch-size` | `int` | `200` | 单次扫单最大条数（`<= 500`） |
| `reconcile-enabled` | `boolean` | `true` | 是否启用每日自动 T-1 对账调度 |
| `reconcile-cron` | `String` | `0 30 2 * * ?` | 每日 T-1 对账 Cron（默认凌晨 `02:30`） |
| `max-reconcile-upload-bytes` | `long` | `20971520` | 人工上传本地对账单文件上限（默认 `20MB`） |
| `notify-log-retention-days` | `int` | `90` | 异步通知日志保留天数（`<= 0` 永久保留） |
| `notify-log-cleanup-cron` | `String` | `0 5 4 * * ?` | 通知日志清理 Cron（默认凌晨 `04:05`） |
| `notify-log-cleanup-batch-size` | `int` | `1000` | 日志分批清理单批上限（`<= 2000`） |
| `sandbox-real-channel-max-amount` | `BigDecimal` | `1.00` | 管理台沙箱试单针对真实渠道的单笔硬限额（元） |

2. **`ExtPayEnvironmentPostProcessor`**（注册于 `spring.factories`，`Ordered.LOWEST_PRECEDENCE - 15`）：
   - 仅当 `ateng.solid.ext.pay.enabled` 未由外部显式覆盖底座键时，在最低优先级 `MapPropertySource("atengSolidExtPayDefaults")` 写入：
     - `ateng.boot.pay.enabled` = `payEnabled`
     - `ateng.boot.pay.callback.enabled` = `false`（**永久禁用底座内置无 `@Anonymous` `PayWebhookController`**）
     - `ateng.boot.pay.callback.allow-default-route` = `false`
     - `ateng.boot.pay.transfer.enabled` = `false`
     - `ateng.boot.pay.profit-sharing.enabled` = `false`
     - `ateng.boot.pay.registry.fallback-to-default` = `false`（**严禁未命中商户回退默认商户，防资金串户**）
   - 若 `payEnabled == true` 且未显式配置 `ateng.boot.pay.wechat.enabled` / `alipay.enabled`，默认开启以便底座初始化 `WechatPayTemplate`/`AlipayTemplate` 供动态 `PayMerchantConfigProvider` 按需调用。

### 3.3 生产 `Fail-Fast` 启动守卫（`ExtPayProdFailFastGuard`）

当 Spring Active Profiles 包含 `prod` 且 `ateng.solid.ext.pay.enabled=true` 时，启动期（`ApplicationReadyEvent` 或 `SmartInitializingSingleton`）强制校验以下 **4 项硬守卫**，任一不满足直接抛出 `IllegalStateException` 阻断启动：

1. **合法强加密主密钥**：`ateng.boot.mybatis-plus.crypto.secret-key` 必须非空、非占位符（拒绝 `YOUR_*`/`CHANGE_ME`），且解码/字节长度为合法 `16`、`24` 或 `32` 字节；
2. **分布式协调 Redis 就绪**：Spring 上下文必须存在 `StringRedisTemplate`（确保回调锁、单订单退款锁、扫单/对账/清理调度锁及商户热驱逐 Pub/Sub 不退化为单机内存锁）；
3. **生产禁用 `MOCK` 通道**：`properties.isAllowMockInProd()` 必须为 **`false`**；
4. **合法 HTTPS 外部回调基址**：`properties.getPublicNotifyBaseUrl()` 必须非空、解析为合法 `https://` URI、无 query/fragment，且 host 严禁为 `localhost`、回环地址或空占位符。

---

## 4. 持久层双库模型与 Flyway（`ext_pay`，`order = 250`）

### 4.1 Flyway 注册与双库规则

- `ExtensionFlywayConventions`：`EXTENSION_ID = "pay"`，迁移历史表 `flyway_schema_history_ext_pay`，路径 `classpath:db/migration/ext_pay/{vendor}`（`mysql/` 与 `postgresql/` 完全独立维护），顺位 `PAY_FLYWAY_ORDER = ExtensionFlywayConventions.DEFAULT_MODULE_ORDER + 150`（即 **`250`**），`baselineVersion = "0"`、`validateOnMigrate = true`、`outOfOrder = false`；
- 所有 6 张表强制携带 `tenant_id BIGINT NOT NULL DEFAULT 0` 并受 `TenantLineInnerInterceptor` 守护（**严禁加入 `ignore-tables`**）；
- 所有 0/1 开关列在 MySQL 使用 `TINYINT`、在 PostgreSQL 使用 `SMALLINT`，Java Entity 统一映射为 `Integer`，对外 DTO/VO 保持 `Boolean`；金额统一 `DECIMAL(12,2)` / `NUMERIC(12,2)` 映射 `BigDecimal`；所有索引带 `ext_pay_*` 前缀兼容 H2 全局索引空间。

### 4.2 六张独占表详细结构（MySQL 8.x / PostgreSQL 15+）

#### 表 1：`ext_pay_merchant`（支付商户与渠道配置表 · `BaseFullEntity` + `TenantAware<Long>`）

| 列名 | MySQL 类型 | PostgreSQL 类型 | 约束与语义说明 |
| :--- | :--- | :--- | :--- |
| `id` | `BIGINT` | `BIGINT` | PK（雪花 ID） |
| `tenant_id` | `BIGINT` | `BIGINT` | `NOT NULL DEFAULT 0`，所属租户（严禁 `platform_shared` 跨租户共享） |
| `merchant_name` | `VARCHAR(120)` | `VARCHAR(120)` | `NOT NULL`，商户显示名称 |
| `merchant_code` | `VARCHAR(64)` | `VARCHAR(64)` | `NOT NULL`，租户内唯一编码（创建后不可变，组成逻辑键 `extpay:t{tenantId}:{merchantCode}`） |
| `channel_type` | `VARCHAR(32)` | `VARCHAR(32)` | `NOT NULL`，`WECHAT_PAY` / `ALIPAY` / `MOCK`（创建后不可变） |
| `app_id` | `VARCHAR(64)` | `VARCHAR(64)` | `NULL`，公开应用 AppId（冗余便于列表检索，与 `public_config_json` 一致） |
| `external_mch_id` | `VARCHAR(64)` | `VARCHAR(64)` | `NULL`，微信直连 `mchId` 等外部商户号冗余 |
| `notify_token` | `VARCHAR(64)` | `VARCHAR(64)` | `NOT NULL`，全局唯一 24 位 URL-safe 高熵防伪回调令牌 |
| `public_config_json` | `TEXT` | `TEXT` | `NOT NULL`，非敏感公开配置 JSON（验签模式、网关地址、公钥 ID、证书模式等） |
| `secret_config_json` | `TEXT` | `TEXT` | `NOT NULL`，`@FieldEncrypt(failOnDecryptError=true)` + `StrictEncryptTypeHandler` 加密密文 |
| `is_default` | `TINYINT` | `SMALLINT` | `NOT NULL DEFAULT 0`，租户内同渠道是否默认（0否 1是，同租户同渠道互斥唯一） |
| `status` | `TINYINT` | `SMALLINT` | `NOT NULL DEFAULT 0`，状态（0启用 1停用；停用仅禁新单，放行在途回调与退款） |
| `remark` | `VARCHAR(500)` | `VARCHAR(500)` | `NULL`，备注 |
| `version` | `INT` | `INT` | `NOT NULL DEFAULT 0`，乐观锁 |
| `create_by`/`create_time`/`update_by`/`update_time` | 标准审计列 | 标准审计列 | `BaseFullEntity` 标准字段 |
| `deleted` | `BIGINT` | `BIGINT` | `NOT NULL DEFAULT 0`，软删标识（存在关联订单/退款单禁止删除） |

- 索引：`uk_ext_pay_mch_code_deleted (tenant_id, merchant_code, deleted)`、`uk_ext_pay_mch_notify_token (notify_token)`、`idx_ext_pay_mch_tenant_ch (tenant_id, channel_type, status, is_default)`。

#### 表 2：`ext_pay_order`（统一支付订单台账 · `BaseFullEntity` + `TenantAware<Long>`）

| 列名 | MySQL 类型 | PostgreSQL 类型 | 约束与语义说明 |
| :--- | :--- | :--- | :--- |
| `id` | `BIGINT` | `BIGINT` | PK（雪花 ID） |
| `tenant_id` | `BIGINT` | `BIGINT` | `NOT NULL DEFAULT 0` |
| `pay_order_no` | `VARCHAR(64)` | `VARCHAR(64)` | `NOT NULL`，平台全局唯一支付单号（即发送至微信/支付宝的 `outTradeNo`） |
| `merchant_id` | `BIGINT` | `BIGINT` | `NOT NULL`，归属 `ext_pay_merchant.id` |
| `merchant_code` | `VARCHAR(64)` | `VARCHAR(64)` | `NOT NULL`，商户编码冗余快照 |
| `channel_type` | `VARCHAR(32)` | `VARCHAR(32)` | `NOT NULL`，`WECHAT_PAY` / `ALIPAY` / `MOCK` |
| `trade_scene` | `VARCHAR(32)` | `VARCHAR(32)` | `NOT NULL`，`NATIVE` / `JSAPI` / `H5` / `APP` / `PC_PAGE` |
| `biz_type` | `VARCHAR(64)` | `VARCHAR(64)` | `NOT NULL`，上游业务域标签（沙箱试单固定 `SANDBOX_TEST`） |
| `biz_order_no` | `VARCHAR(64)` | `VARCHAR(64)` | `NOT NULL`，上游业务单据号（非唯一，允许换渠道重试，已 `SUCCESS` 硬防重付） |
| `idempotency_key` | `VARCHAR(128)` | `VARCHAR(128)` | `NULL`，调用方显式幂等键（同租户有值时命中未过期 `WAITING` 直接复用） |
| `subject` | `VARCHAR(256)` | `VARCHAR(256)` | `NOT NULL`，商品/订单标题 |
| `description` | `VARCHAR(512)` | `VARCHAR(512)` | `NULL`，订单描述 |
| `total_amount` | `DECIMAL(12,2)` | `NUMERIC(12,2)` | `NOT NULL`，应付金额（元） |
| `paid_amount` | `DECIMAL(12,2)` | `NUMERIC(12,2)` | `NOT NULL DEFAULT 0.00`，实付确认金额（元） |
| `refunded_amount` | `DECIMAL(12,2)` | `NUMERIC(12,2)` | `NOT NULL DEFAULT 0.00`，累计成功已退款金额（元） |
| `currency` | `VARCHAR(16)` | `VARCHAR(16)` | `NOT NULL DEFAULT 'CNY'` |
| `status` | `VARCHAR(32)` | `VARCHAR(32)` | `NOT NULL`，主状态：`WAITING` / `SUCCESS` / `CLOSED` / `EXPIRED` |
| `refund_status` | `VARCHAR(32)` | `VARCHAR(32)` | `NOT NULL DEFAULT 'NONE'`，正交退款态：`NONE` / `PARTIAL` / `FULL` |
| `channel_trade_no` | `VARCHAR(128)` | `VARCHAR(128)` | `NULL`，渠道交易流水号（微信 `transaction_id` / 支付宝 `trade_no`） |
| `payer_identity` | `VARCHAR(128)` | `VARCHAR(128)` | `NULL`，渠道返回买家脱敏标识（如 openid / buyer_id） |
| `pay_payload_json` | `TEXT` | `TEXT` | `NULL`，前端调起支付所需凭据快照 JSON（`qrCode`、`payUrl` 等，幂等重放直接复用） |
| `attach` | `VARCHAR(256)` | `VARCHAR(256)` | `NULL`，透传附加数据 |
| `client_ip` | `VARCHAR(64)` | `VARCHAR(64)` | `NULL`，下单请求客户端 IP |
| `notify_url` | `VARCHAR(512)` | `VARCHAR(512)` | `NOT NULL`，本次实际外发回调地址快照 |
| `is_sandbox_test` | `TINYINT` | `SMALLINT` | `NOT NULL DEFAULT 0`，是否管理台沙箱试单（0正式 1沙箱） |
| `expire_time` | `DATETIME` | `TIMESTAMP` | `NOT NULL`，订单过期截止时间 |
| `pay_time` | `DATETIME` | `TIMESTAMP` | `NULL`，渠道支付成功时间 |
| `close_time` | `DATETIME` | `TIMESTAMP` | `NULL`，关单或过期关闭时间 |
| `close_reason` | `VARCHAR(256)` | `VARCHAR(256)` | `NULL`，关闭/过期原因 |
| `version`/`create_*`/`update_*`/`deleted` | 标准列 | 标准列 | `BaseFullEntity` 标准字段（`@Version` 并发保护） |

- 索引：`uk_ext_pay_ord_no (pay_order_no)`、`idx_ext_pay_ord_biz (tenant_id, biz_type, biz_order_no)`、`idx_ext_pay_ord_idemp (tenant_id, idempotency_key)`、`idx_ext_pay_ord_mch_time (tenant_id, merchant_id, create_time)`、`idx_ext_pay_ord_status_time (tenant_id, status, create_time)`、`idx_ext_pay_ord_expire (status, expire_time)`、`idx_ext_pay_ord_ch_no (tenant_id, channel_trade_no)`。

#### 表 3：`ext_pay_refund`（统一退款单台账 · `BaseFullEntity` + `TenantAware<Long>`）

| 列名 | MySQL 类型 | PostgreSQL 类型 | 约束与语义说明 |
| :--- | :--- | :--- | :--- |
| `id` | `BIGINT` | `BIGINT` | PK（雪花 ID） |
| `tenant_id` | `BIGINT` | `BIGINT` | `NOT NULL DEFAULT 0` |
| `refund_no` | `VARCHAR(64)` | `VARCHAR(64)` | `NOT NULL`，平台全局唯一退款单号（外发 `outRefundNo`） |
| `out_refund_biz_no` | `VARCHAR(64)` | `VARCHAR(64)` | `NULL`，调用方可选外部退款请求流水（用于同单幂等防重） |
| `pay_order_id` | `BIGINT` | `BIGINT` | `NOT NULL`，关联 `ext_pay_order.id` |
| `pay_order_no` | `VARCHAR(64)` | `VARCHAR(64)` | `NOT NULL`，关联 `ext_pay_order.pay_order_no` |
| `merchant_id` | `BIGINT` | `BIGINT` | `NOT NULL`，冗余商户主键 |
| `channel_type` | `VARCHAR(32)` | `VARCHAR(32)` | `NOT NULL`，`WECHAT_PAY` / `ALIPAY` / `MOCK` |
| `refund_amount` | `DECIMAL(12,2)` | `NUMERIC(12,2)` | `NOT NULL`，本次退款金额（元） |
| `status` | `VARCHAR(32)` | `VARCHAR(32)` | `NOT NULL`，`PENDING` / `SUCCESS` / `FAILED` |
| `reason` | `VARCHAR(256)` | `VARCHAR(256)` | `NULL`，退款原因 |
| `channel_refund_no` | `VARCHAR(128)` | `VARCHAR(128)` | `NULL`，渠道退款流水号 |
| `user_received_account` | `VARCHAR(128)` | `VARCHAR(128)` | `NULL`，渠道返回的退款入账账户描述 |
| `fail_reason` | `VARCHAR(500)` | `VARCHAR(500)` | `NULL`，退款失败原因摘要 |
| `refund_time` | `DATETIME` | `TIMESTAMP` | `NULL`，渠道确认退款成功时间 |
| `version`/`create_*`/`update_*`/`deleted` | 标准列 | 标准列 | `BaseFullEntity` 标准字段（`@Version`） |

- 索引：`uk_ext_pay_ref_no (refund_no)`、`idx_ext_pay_ref_order (tenant_id, pay_order_no, status)`、`idx_ext_pay_ref_biz (tenant_id, pay_order_no, out_refund_biz_no)`、`idx_ext_pay_ref_mch_time (tenant_id, merchant_id, create_time)`。

#### 表 4：`ext_pay_notify_log`（异步回调通知日志表 · `BaseIdEntity` + `TenantAware<Long>`，无软删、只读）

| 列名 | MySQL 类型 | PostgreSQL 类型 | 约束与语义说明 |
| :--- | :--- | :--- | :--- |
| `id` | `BIGINT` | `BIGINT` | PK（雪花 ID） |
| `tenant_id` | `BIGINT` | `BIGINT` | `NOT NULL DEFAULT 0`（令牌/租户无效拒收记 `0`） |
| `merchant_id` | `BIGINT` | `BIGINT` | `NULL`，命中商户 ID（未知令牌为 `NULL`） |
| `merchant_code` | `VARCHAR(64)` | `VARCHAR(64)` | `NULL`，商户编码冗余 |
| `channel_type` | `VARCHAR(32)` | `VARCHAR(32)` | `NOT NULL`，入站渠道标识 |
| `notify_token` | `VARCHAR(64)` | `VARCHAR(64)` | `NOT NULL`，入站令牌摘要/脱敏后缀或匹配令牌（仅脱敏展示后缀） |
| `notify_event_type` | `VARCHAR(32)` | `VARCHAR(32)` | `NOT NULL`，`PAYMENT` / `REFUND` / `ORDER_CLOSED` / `UNKNOWN` |
| `pay_order_no` | `VARCHAR(64)` | `VARCHAR(64)` | `NULL`，解析出的平台订单号 |
| `refund_no` | `VARCHAR(64)` | `VARCHAR(64)` | `NULL`，解析出的平台退款单号 |
| `channel_trade_no` | `VARCHAR(128)` | `VARCHAR(128)` | `NULL`，渠道交易号 |
| `verify_status` | `VARCHAR(32)` | `VARCHAR(32)` | `NOT NULL`，`VERIFIED` / `VERIFY_FAILED` / `REJECTED` |
| `process_status` | `VARCHAR(32)` | `VARCHAR(32)` | `NOT NULL`，`PROCESSED` / `IGNORED_DUPLICATE` / `FAILED` |
| `http_status` | `INT` | `INT` | `NOT NULL`，返回给渠道的 HTTP 状态码 |
| `client_ip` | `VARCHAR(64)` | `VARCHAR(64)` | `NULL`，来源 IP |
| `headers_json` | `TEXT` | `TEXT` | `NULL`，仅采集白名单请求头 JSON（`Wechatpay-*`、`X-Mock-Pay-*`、`Content-Type`） |
| `request_body` | `TEXT` | `TEXT` | `NULL`，原始入站回调报文截断快照（`<= 16KB`） |
| `response_body` | `VARCHAR(512)` | `VARCHAR(512)` | `NULL`，向渠道返回的应答报文 |
| `error_message` | `VARCHAR(500)` | `VARCHAR(500)` | `NULL`，失败或验签拒止摘要 |
| `duration_ms` | `BIGINT` | `BIGINT` | `NOT NULL DEFAULT 0` |
| `replay_count` | `INT` | `INT` | `NOT NULL DEFAULT 0`，人工重放次数 |
| `create_time` | `DATETIME` | `TIMESTAMP` | `NOT NULL` |

- 索引：`idx_ext_pay_nlog_tenant_time (tenant_id, create_time)`、`idx_ext_pay_nlog_order (tenant_id, pay_order_no)`、`idx_ext_pay_nlog_mch (tenant_id, merchant_id, verify_status, process_status)`、`idx_ext_pay_nlog_create_time (create_time)`。

#### 表 5：`ext_pay_reconcile_batch`（对账批次表 · `BaseIdEntity` + `TenantAware<Long>`，无软删、不可变批次）

| 列名 | MySQL 类型 | PostgreSQL 类型 | 约束与语义说明 |
| :--- | :--- | :--- | :--- |
| `id` | `BIGINT` | `BIGINT` | PK（雪花 ID） |
| `tenant_id` | `BIGINT` | `BIGINT` | `NOT NULL DEFAULT 0` |
| `batch_no` | `VARCHAR(64)` | `VARCHAR(64)` | `NOT NULL`，全局唯一对账批次号 |
| `merchant_id` | `BIGINT` | `BIGINT` | `NOT NULL` |
| `merchant_code` | `VARCHAR(64)` | `VARCHAR(64)` | `NOT NULL` |
| `channel_type` | `VARCHAR(32)` | `VARCHAR(32)` | `NOT NULL` |
| `bill_date` | `VARCHAR(10)` | `VARCHAR(10)` | `NOT NULL`，对账日期 `yyyy-MM-dd` |
| `bill_type` | `VARCHAR(32)` | `VARCHAR(32)` | `NOT NULL DEFAULT 'ALL'`，`ALL` / `SUCCESS` / `REFUND` |
| `source_mode` | `VARCHAR(32)` | `VARCHAR(32)` | `NOT NULL`，`CHANNEL_DOWNLOAD` / `MOCK_GENERATE` / `MANUAL_UPLOAD` |
| `is_latest` | `TINYINT` | `SMALLINT` | `NOT NULL DEFAULT 1`，同 `(tenant_id, merchant_id, bill_date, bill_type)` 是否最新批次 |
| `status` | `VARCHAR(32)` | `VARCHAR(32)` | `NOT NULL`，`RUNNING` / `MATCHED` / `HAS_DIFF` / `FAILED` |
| `channel_total_count` | `INT` | `INT` | `NOT NULL DEFAULT 0` |
| `channel_total_amount` | `DECIMAL(14,2)` | `NUMERIC(14,2)` | `NOT NULL DEFAULT 0.00` |
| `channel_refund_amount` | `DECIMAL(14,2)` | `NUMERIC(14,2)` | `NOT NULL DEFAULT 0.00` |
| `local_total_count` | `INT` | `INT` | `NOT NULL DEFAULT 0` |
| `local_total_amount` | `DECIMAL(14,2)` | `NUMERIC(14,2)` | `NOT NULL DEFAULT 0.00` |
| `local_refund_amount` | `DECIMAL(14,2)` | `NUMERIC(14,2)` | `NOT NULL DEFAULT 0.00` |
| `diff_count` | `INT` | `INT` | `NOT NULL DEFAULT 0` |
| `unresolved_diff_count` | `INT` | `INT` | `NOT NULL DEFAULT 0` |
| `error_message` | `VARCHAR(500)` | `VARCHAR(500)` | `NULL` |
| `create_by` / `create_time` / `finish_time` | 标准审计与时间 | 标准审计与时间 | 无 `deleted` 列 |

- 索引：`uk_ext_pay_rec_batch_no (batch_no)`、`idx_ext_pay_rec_mch_date (tenant_id, merchant_id, bill_date, bill_type, is_latest)`。

#### 表 6：`ext_pay_reconcile_diff`（对账差异明细表 · `BaseFullEntity` + `TenantAware<Long>`）

| 列名 | MySQL 类型 | PostgreSQL 类型 | 约束与语义说明 |
| :--- | :--- | :--- | :--- |
| `id` | `BIGINT` | `BIGINT` | PK（雪花 ID） |
| `tenant_id` | `BIGINT` | `BIGINT` | `NOT NULL DEFAULT 0` |
| `batch_id` | `BIGINT` | `BIGINT` | `NOT NULL`，关联 `ext_pay_reconcile_batch.id` |
| `merchant_id` | `BIGINT` | `BIGINT` | `NOT NULL` |
| `bill_date` | `VARCHAR(10)` | `VARCHAR(10)` | `NOT NULL` |
| `diff_type` | `VARCHAR(32)` | `VARCHAR(32)` | `NOT NULL`，`CHANNEL_ONLY` / `LOCAL_ONLY` / `AMOUNT_MISMATCH` / `STATUS_MISMATCH` / `REFUND_MISMATCH` |
| `pay_order_no` | `VARCHAR(64)` | `VARCHAR(64)` | `NULL` |
| `refund_no` | `VARCHAR(64)` | `VARCHAR(64)` | `NULL` |
| `channel_trade_no` | `VARCHAR(128)` | `VARCHAR(128)` | `NULL` |
| `channel_amount` | `DECIMAL(12,2)` | `NUMERIC(12,2)` | `NULL` |
| `local_amount` | `DECIMAL(12,2)` | `NUMERIC(12,2)` | `NULL` |
| `channel_state` | `VARCHAR(64)` | `VARCHAR(64)` | `NULL` |
| `local_state` | `VARCHAR(64)` | `VARCHAR(64)` | `NULL` |
| `raw_line_json` | `TEXT` | `TEXT` | `NULL`，渠道原始行快照 |
| `handle_status` | `VARCHAR(32)` | `VARCHAR(32)` | `NOT NULL DEFAULT 'PENDING'`，`PENDING` / `AUTO_FIXED` / `HANDLED` / `IGNORED` |
| `handle_remark` | `VARCHAR(500)` | `VARCHAR(500)` | `NULL`，人工处理/忽略备注或自动补账记录 |
| `handled_by` / `handled_time` | `VARCHAR(64)` / `DATETIME` | `VARCHAR(64)` / `TIMESTAMP` | `NULL` |
| `version`/`create_*`/`update_*`/`deleted` | 标准列 | 标准列 | `BaseFullEntity` 标准字段 |

- 索引：`idx_ext_pay_rdiff_batch (tenant_id, batch_id, handle_status, diff_type)`、`idx_ext_pay_rdiff_order (tenant_id, pay_order_no)`。

### 4.3 `sys_menu` 确定性种子规划（`65000 ~ 65011`，`platform_only = 0`）

| 主键 ID | 父级 ID | 类型 | 标题 / 权限标识 | 前端路由 / 组件 | 排序 |
| :---: | :---: | :---: | :--- | :--- | :---: |
| `65000` | `2000` | `C` | **支付中心** | `/ext/pay` · `ext/pay/index` (`ExtPay`) | `10` |
| `65001` | `65000` | `F` | 商户配置查询 (`ext:pay:merchant:query`) | — | `1` |
| `65002` | `65000` | `F` | 商户配置管理 (`ext:pay:merchant:manage`) | — | `2` |
| `65003` | `65000` | `F` | 支付订单查询 (`ext:pay:order:query`) | — | `3` |
| `65004` | `65000` | `F` | 订单查单关单 (`ext:pay:order:operate`) | — | `4` |
| `65005` | `65000` | `F` | 退款记录查询 (`ext:pay:refund:query`) | — | `5` |
| `65006` | `65000` | `F` | 发起原路退款 (`ext:pay:refund:create`) | — | `6` |
| `65007` | `65000` | `F` | 通知日志查询 (`ext:pay:notify:query`) | — | `7` |
| `65008` | `65000` | `F` | 通知失败重放 (`ext:pay:notify:replay`) | — | `8` |
| `65009` | `65000` | `F` | 对账记录查询 (`ext:pay:reconcile:query`) | — | `9` |
| `65010` | `65000` | `F` | 对账执行与处置 (`ext:pay:reconcile:operate`) | — | `10` |
| `65011` | `65000` | `F` | 沙箱收银测试 (`ext:pay:sandbox:test`) | — | `11` |

---

## 5. 核心引擎、安全验签与状态机详细设计

### 5.1 商户双列托管、格式校验与集群热驱逐

1. **双列 JSON 模型分离**：
   - **`public_config_json`（可回显明文配置）**：
     - 微信支付：`appId`、`mchId`、`merchantSerialNumber`、`verifyMode`（`PUBLIC_KEY` / `AUTO_CERT`）、`wechatPayPublicKeyId`、`notifyBaseUrl`（可选单商户覆写）；
     - 支付宝：`appId`、`signType`（默认 `RSA2`）、`certMode`（`false` / `true`）、`serverUrl`（默认正式网关 `https://openapi.alipay.com/gateway.do`，支持配置官方沙箱网关）、`returnUrl`（可选）、`notifyBaseUrl`（可选）；
     - `MOCK`：`defaultExpireMinutes`（可选）、`notifyBaseUrl`（可选）；
   - **`secret_config_json`（`@FieldEncrypt(failOnDecryptError=true)` + `StrictEncryptTypeHandler`，出网 VO 仅返回 `*Configured` 布尔与不可逆摘要）**：
     - 微信支付：`privateKeyPem`、`apiV3Key`、`wechatPayPublicKey`；
     - 支付宝：`privateKey`、`alipayPublicKey`、`appCertContent`、`alipayCertContent`、`alipayRootCertContent`；
     - `MOCK`：`mockSecret`（创建留空时服务端自动生成 32 字节安全随机 Base64URL 密钥）。
2. **入库强校验与模式切换清理（`PayMerchantConfigValidator`）**：
   - 所有私钥必须使用 `KeyFactory.getInstance("RSA").generatePrivate(new PKCS8EncodedKeySpec(...))` 实测解析通过，检测到 `-----BEGIN RSA PRIVATE KEY-----` 立即抛 `126005` 显式提示转换 PKCS#8；
   - 微信 `apiV3Key` 必须严格 32 字节 UTF-8/ASCII；`PUBLIC_KEY` 模式必传 `wechatPayPublicKeyId` 及合法 X.509 `SubjectPublicKeyInfo` PEM 公钥；
   - 支付宝 `certMode=false` 必传合法 `alipayPublicKey`；`certMode=true` 必传三份含 `-----BEGIN CERTIFICATE-----` 的完整 X.509 PEM 证书并经 `CertificateFactory.getInstance("X.509")` 实测解析；
   - 编辑提交经 `mergeSecrets` 保留留空项、支持显式清除标识后，立即校验当前模式必填项并**主动擦除废弃模式的旧密文字段**（`AUTO_CERT` 清除 `wechatPayPublicKey`；`certMode=true` 清除 `alipayPublicKey`；`certMode=false` 清除三证书），防止底座 `WechatMerchantProperties#hasPublicKey()` 等分支误判。
3. **动态懒加载与 Redis Pub/Sub 集群热驱逐**：
   - `ExtPayMerchantConfigProvider` 实现 `[B76]` `PayMerchantConfigProvider`，解析标准逻辑键 `extpay:t{tenantId}:{merchantCode}`（严格校验未软删，且在**发起新收单时检查 `status == 0`**；而在**回调/查单/关单/退款/对账链路**允许放行 `status == 1` 已停用商户的在途商户配置以保证闭环）；
   - 商户编辑、启停、删改或轮换 `notifyToken` 时，事务 `afterCommit` 向 Redis Topic `solid:ext:pay:merchant:evict` 广播 JSON 消息 `{ instanceId, tenantId, merchantCode, channelType, oldNotifyToken }`；
   - `ExtPayMerchantEvictSubscriber` 接收广播（跳过同 `instanceId` 自身防重放，本机触发前先同步清理本地）级联执行：
     - `namedMerchantRegistry.evictWechatMerchant(logicalKey)` / `evictAlipayApp(logicalKey)`（`[B76]` 已联动驱逐 `WechatPayTemplate`、`AlipayTemplate`、`WechatAutoCertificateManager` 与 `PayKeyLoader`）；
     - 清理本地 `notifyToken` 路由缓存；无 Redis 时自动在当前实例同步完成驱逐。

### 5.2 统一下单幂等防重付与无长事务三段式

```mermaid
flowchart LR
    A["短事务1: 锁/校验/幂等检查<br/>禁对停用商户开新单<br/>拦截已 SUCCESS 重复付<br/>匹配同参数 WAITING 幂等复用<br/>生成 pay_order_no 落盘 WAITING"] --> B["事务外调用渠道 API<br/>WechatPayTemplate / AlipayTemplate<br/>或 MockPayChannelExecutor<br/>(严禁持有 DB 连接)"]
    B -->|成功拿到凭据| C["短事务2: CAS 回写<br/>pay_payload_json & expire_time"]
    B -->|渠道明确拒单| D["短事务2: CAS 置 CLOSED<br/>记录 close_reason 并抛 126xxx"]
```

- **金额与边界防御**：入参 `amount` 必须先执行 `amount.stripTrailingZeros()` 校验 `scale() <= 2` 与 `compareTo(BigDecimal.ZERO) > 0`（对标 `[B77]` `CurrencyUtil` 与 `contracts.md`）；`bizType` + `bizOrderNo` 非唯一，但**同租户同 `(bizType, bizOrderNo)` 已存在 `status == SUCCESS` 订单时硬拦截抛出 `126008`（严防双付）**；存在未过期 `WAITING` 单且 `idempotencyKey` 一致（或未传幂等键时 `(merchantCode, tradeScene, amount)` 完全一致）直接幂等返回既有 `pay_payload_json`。
- **单笔 `is_default` 路由**：`PayUnifiedOrderCommand.merchantCode` 传空时按 `(tenantId, channel, status=0, is_default=1)` 解析租户内默认启用商户；未命中立即抛 `126001` Fail-Closed。

### 5.3 单订单互斥锁防超退三段式与超时扫单（`EXPIRED`）

1. **退款三段式（严防并发超退）**：
   - 经 `PayLockManager` 获取单订单互斥锁 `extpay:lock:refund:{payOrderNo}`（等待 `2s` / 租约 `15s`，获取失败抛 `126011`）；
   - **短事务 1**：重读 `ext_pay_order`，强校验 `status == SUCCESS`；若传入 `outRefundBizNo` 先查同 `(pay_order_no, out_refund_biz_no)` 是否已有非 `FAILED` 退款单直接幂等返回；校验 `refunded_amount + sum(PENDING refund_amount) + current <= paid_amount`（不满足抛 `126012`），生成全局唯一 `refund_no` 并插入 `ext_pay_refund(status = PENDING)`；
   - **事务外**：显式传入 `logicalKey`（及关联支付商户，即使商户已停用仍允许在途订单退款）调用 `PayTemplate.refund(...)` 或 `MockPayChannelExecutor.refund(...)`；
   - **短事务 2**：若渠道同步返回 `SUCCESS`（如支付宝或 `MOCK`），在同一本地短事务内 CAS 将退款单置 `SUCCESS`，并按实时成功退款总额更新 `ext_pay_order.refunded_amount` 与 `refund_status`（`PARTIAL` 或 `FULL`），`afterCommit` 发布 `PayRefundedEvent` 与 `pay.refund.succeeded`；若返回 `PROCESSING`，保持 `PENDING` 等待异步回调或人工/定时查单推进；若渠道明确失败，更新退款单 `FAILED` 释放待退额度。
2. **超时未支付扫单推进 `EXPIRED`**：
   - 每 5 分钟执行一次（可选 `RedisPaySchedulerLock`，每批 `<= 200` 条 `status = WAITING AND expire_time <= now()`）；
   - 对每笔超期单按 `payOrderNo` 获取短锁后**事务外先向渠道调用 `queryOrder`**：
     - 若渠道实际已支付（回调丢失兜底），立即短事务推进订单为 `SUCCESS` 并触发正常成功事件与 Webhook；
     - 确认未支付后再调用 `closeOrder` 并短事务 CAS 置 `status = EXPIRED`、`close_reason = "订单支付超时自动关闭"`，发布 `PayClosedEvent` 与 `pay.order.closed`。

### 5.4 防伪单入口异步回调、`MOCK` 验签与受控重放

1. **防伪单入口**：`POST /public/ext/pay/notify/{channel}/{notifyToken}`（控制器标注 `@Anonymous`；`channel` 仅接受 `wechat` / `alipay` / `mock`，其余返回 `404`/`400` 统一失败体）：
   - 先读取有限字节请求体（超 `maxNotifyBodyBytes` `256KB` 直接返回 HTTP `413`/`400` 并落 `REJECTED` 日志）；
   - 按 `notifyToken` 定位商户（**未命中、或 `merchant.deleted != 0`、或通道不匹配、或所属租户停用/软删**均直接拒绝返回 HTTP `400`/`404` 通用错误体，不泄露租户存在性，并记入 `ext_pay_notify_log(verify_status = REJECTED)`）；**命中但 `merchant.status == 1`（仅商户停用）时允许继续进入验签以保障在途订单正常结算**；
   - 在 `TenantContextHolder.runWithTenant(tenantId, ...)` 作用域内激活商户并委托：
     - **`wechat` / `alipay`**：调用 `PayCallbackHandler.handleWechat(logicalKey, headers, rawBody)` / `handleAlipay(logicalKey, params)`（`PayCallbackListener` 幂等落库并推进订单/退款/关单状态机，防重锁基于平台全局唯一 `payOrderNo`/`refundNo` 与 `logicalKey` 双隔离），最后直接透传返回 `PayCallbackResponse.toResponseEntity()`（**绝不包装 `Result<T>`**）；
     - **`mock`**：先检查 `prod && !allowMockInProd`（命中直接拒绝）；校验 `X-Mock-Pay-Timestamp` 与当前秒/毫秒差在 `±notifyTimestampWindowSeconds` 内；以 `mockSecret` 校验 `X-Mock-Pay-Signature == Hex/Base64(HMAC-SHA256(mockSecret, timestamp + "\n" + rawBody))`；通过后按负载 `eventType`（`PAYMENT` / `REFUND` / `ORDER_CLOSED`）执行同款事务状态机并返回 `{"code":"SUCCESS","message":"成功"}`。
2. **受控人工重放**：仅开放给 `verify_status == VERIFIED && process_status == FAILED` 的通知记录；后端读取落库的 `notify_event_type` 与 `request_body`（已验签事实），以相同幂等锁与状态机逻辑重新推进一次并递增 `replay_count`（记 `@OperateLog`）。

### 5.5 三源统一 `PayBillParser` 日终对账与 5 类差异处理

1. **三源统一解析入口**：
   - `CHANNEL_DOWNLOAD`：每日 `02:30` 定时调度（`RedisPaySchedulerLock`）遍历所有 `status = 0` 的 `WECHAT_PAY` / `ALIPAY` 商户或手工点击触发，经 `PayTemplate.downloadBillStream(PayBillDownloadRequest)` 拉取 T-1 原始账单流；
   - `MOCK_GENERATE`：`MOCK` 商户触发对账时，由 `MockPayBillGenerator` 基于本地 T-1 流水生成标准 UTF-8 CSV 账单流（支持沙箱/E2E 可选参数注入缺失或金额差异行）；
   - `MANUAL_UPLOAD`：管理台上传本地 `.csv` / `.zip` / `.gz` 对账单（限 `<= 20MB`），强制绑定所选商户与账单日期；
   - 三者全部交由底座 `PayBillParser#parse(inputStream, null, entryConsumer)` **`O(1)` 内存流式逐行解析**比对本地当日流水。
2. **5 类标准差异与处置策略**：
   - `CHANNEL_ONLY`（渠道有成功记录但本地无）：人工核销 `HANDLED` / `IGNORED`；
   - `LOCAL_ONLY`（本地记录成功但渠道账单无）：人工核销 `HANDLED` / `IGNORED`；
   - `AMOUNT_MISMATCH`（双方均存在但实付金额不一致）：人工核销 `HANDLED` / `IGNORED`；
   - `STATUS_MISMATCH`（单号存在但终态不一致）：支持一键调用**「实时复核补账」**（调 `queryOrder`/`queryRefund` 以渠道权威状态补推进，成功自动标记差异为 `AUTO_FIXED`）；
   - `REFUND_MISMATCH`（退款金额或状态存在差异）：支持同步退款复核或人工核销。
3. **批次不可变性**：同 `(tenant_id, merchant_id, bill_date, bill_type)` 重跑对账时，保留既有批次历史不可修改，仅将旧批次 `is_latest` 置 `0`，新生成独立 `batch_no` 批次置 `is_latest = 1`。

---

## 6. 业务错误码明细（`126001 ~ 126022`）与全量 REST API 契约

### 6.1 `ExtPayResultCode` 错误码明细（严格归属 `126000 ~ 126999`）

| 错码 | 常量名 | HTTP 映射 | 默认中文文案 | 触发场景说明 |
| :---: | :--- | :---: | :--- | :--- |
| `126001` | `PAY_MERCHANT_NOT_FOUND` | `404` | 支付商户配置不存在或未配置默认商户 | 按 ID/编码/渠道默认查找商户未命中 |
| `126002` | `PAY_MERCHANT_CODE_EXISTS` | `409` | 商户编码在当前租户下已存在 | 新增商户同租户 `merchantCode` 冲突 |
| `126003` | `PAY_MERCHANT_DISABLED` | `400` | 当前支付商户已停用，禁止发起新交易 | 对 `status=1` 商户发起 `unifiedPay` |
| `126004` | `PAY_MERCHANT_HAS_ORDERS` | `409` | 该商户已产生交易或退款记录，禁止删除（仅支持停用） | 删除存在支付单或退款单的商户 |
| `126005` | `PAY_CREDENTIAL_FORMAT_INVALID` | `400` | 支付密钥或证书格式不合法 | 传入 PKCS#1 私钥、非 32 字节 APIv3Key、非法 X.509 PEM 等 |
| `126006` | `PAY_CREDENTIAL_MISSING` | `400` | 当前验签或证书模式缺少必填敏感凭据 | 新建/切换模式后必填私钥/公钥/证书留空 |
| `126007` | `PAY_AMOUNT_INVALID` | `400` | 交易或退款金额必须大于 0 且不超过 2 位小数 | 非法金额或超过 `scale > 2` |
| `126008` | `PAY_BIZ_ORDER_ALREADY_PAID` | `409` | 业务订单已支付成功，请勿重复支付 | 锁内检测到同 `(bizType, bizOrderNo)` 已存在 `SUCCESS` |
| `126009` | `PAY_ORDER_NOT_FOUND` | `404` | 支付订单不存在 | 查单/关单/退款未找到订单 |
| `126010` | `PAY_ORDER_STATE_NOT_ALLOWED` | `409` | 当前订单状态不允许执行该操作 | 非 `WAITING` 关单、非 `SUCCESS` 退款或重复关单 |
| `126011` | `PAY_CONCURRENT_LOCK_BUSY` | `409` | 订单正在处理中，请稍后重试 | 退款/关单获取分布式锁失败 |
| `126012` | `PAY_REFUND_AMOUNT_EXCEEDED` | `400` | 累计申请退款金额超出订单可退实付金额 | `refunded + pending + current > paidAmount` |
| `126013` | `PAY_REFUND_NOT_FOUND` | `404` | 退款单不存在 | 查单未找到退款单 |
| `126014` | `PAY_CHANNEL_CALL_FAILED` | `502` | 调用支付渠道网关失败 | 微信/支付宝 SDK 返回通信或业务异常（返回脱敏摘要） |
| `126015` | `PAY_NOTIFY_TOKEN_INVALID` | `400` | 回调令牌无效或所属商户租户不可用 | 公开回调令牌未命中、通道不符或租户已停用 |
| `126016` | `PAY_NOTIFY_VERIFY_FAILED` | `400` | 异步回调签名或时间戳校验失败 | 官方回调/`MOCK` HMAC 验签或时间窗校验未通过 |
| `126017` | `PAY_NOTIFY_REPLAY_NOT_ALLOWED` | `409` | 仅允许重放已通过验签但处理失败的通知记录 | 对非 `VERIFIED + FAILED` 日志发起重放 |
| `126018` | `PAY_MOCK_FORBIDDEN_IN_PROD` | `403` | 生产环境禁止启用或触发 MOCK 模拟支付通道 | `prod` 且 `allow-mock-in-prod=false` 时操作 `MOCK` |
| `126019` | `PAY_SANDBOX_REAL_AMOUNT_EXCEEDED` | `400` | 真实支付渠道沙箱试单单笔金额上限为 1.00 元 | 沙箱测试真实微信/支付宝通道超额 |
| `126020` | `PAY_RECONCILE_BATCH_NOT_FOUND` | `404` | 对账批次或差异记录不存在 | 查批次/差异或操作未命中 |
| `126021` | `PAY_RECONCILE_FILE_INVALID` | `400` | 对账单文件超限、格式不支持或解析失败 | 上传超过 `20MB`、非 CSV/ZIP/GZ 或 `PayBillParser` 失败 |
| `126022` | `PAY_RECONCILE_DIFF_ALREADY_HANDLED` | `409` | 该对账差异已核销处理，请勿重复操作 | 重复处理非 `PENDING` 差异记录 |

### 6.2 全量 REST API 端点矩阵

#### A. 管理端端点（`/admin/ext/pay/**` · 全部强制 `@SaCheckLogin` + `@SaCheckPermission`）

| 分组 | 方法与路径 | 权限标识 | 核心说明与 `@OperateLog` |
| :--- | :--- | :--- | :--- |
| **商户** | `GET /admin/ext/pay/merchants/page` | `ext:pay:merchant:query` | 分页列表（不返回明文密钥，回 `*Configured` 状态） |
| **商户** | `GET /admin/ext/pay/merchants/options` | `ext:pay:merchant:query` | 当前租户启用态商户下拉选项（含供沙箱测试使用） |
| **商户** | `GET /admin/ext/pay/merchants/{id}` | `ext:pay:merchant:query` | 详情（仅回公开字段 + `*Configured` + 掩码摘要 + 完整只读回调 URL） |
| **商户** | `POST /admin/ext/pay/merchants` | `ext:pay:merchant:manage` | 新增商户（强校私钥/证书格式 + `@OperateLog`） |
| **商户** | `PUT /admin/ext/pay/merchants/{id}` | `ext:pay:merchant:manage` | 编辑商户（`mergeSecrets` 留空保留、支持清除并清理切换模式旧密文 + `@OperateLog`） |
| **商户** | `PUT /admin/ext/pay/merchants/{id}/status` | `ext:pay:merchant:manage` | 启停切换（`0`/`1`，立即 Pub/Sub 热驱逐 + `@OperateLog`） |
| **商户** | `POST /admin/ext/pay/merchants/{id}/rotate-notify-token` | `ext:pay:merchant:manage` | 轮换 24 位防伪 `notifyToken`（立即热驱逐旧令牌 + `@OperateLog`） |
| **商户** | `DELETE /admin/ext/pay/merchants/{ids}` | `ext:pay:merchant:manage` | 软删无流水商户（存在订单/退款单硬拒 `126004` + `@OperateLog`） |
| **订单** | `GET /admin/ext/pay/orders/page` | `ext:pay:order:query` | 支付订单分页（支持单号、业务单号、渠道、商户、状态、退款态、时间范围） |
| **订单** | `GET /admin/ext/pay/orders/{id}` | `ext:pay:order:query` | 订单详情（含关联退款单列表与实付/已退统计） |
| **订单** | `POST /admin/ext/pay/orders/{id}/sync` | `ext:pay:order:operate` | 主动向渠道查单同步最新状态（`@OperateLog`） |
| **订单** | `POST /admin/ext/pay/orders/{id}/close` | `ext:pay:order:operate` | 手动关闭 `WAITING` 订单（先查未付再关单 + `@OperateLog`） |
| **退款** | `GET /admin/ext/pay/refunds/page` | `ext:pay:refund:query` | 退款单分页 |
| **退款** | `GET /admin/ext/pay/refunds/{id}` | `ext:pay:refund:query` | 退款单详情 |
| **退款** | `POST /admin/ext/pay/refunds` | `ext:pay:refund:create` | 发起原路退款（单订单锁防超退三段式 + `@OperateLog`） |
| **退款** | `POST /admin/ext/pay/refunds/{id}/sync` | `ext:pay:refund:query` | 向渠道查询同步 `PENDING` 退款单终态 |
| **通知** | `GET /admin/ext/pay/notify-logs/page` | `ext:pay:notify:query` | 异步通知日志分页（只读） |
| **通知** | `GET /admin/ext/pay/notify-logs/{id}` | `ext:pay:notify:query` | 通知详情（含白名单头与截断原始报文） |
| **通知** | `POST /admin/ext/pay/notify-logs/{id}/replay` | `ext:pay:notify:replay` | 人工重放 `VERIFIED + FAILED` 通知（`@OperateLog`） |
| **对账** | `GET /admin/ext/pay/reconcile/batches/page` | `ext:pay:reconcile:query` | 对账批次分页 |
| **对账** | `POST /admin/ext/pay/reconcile/batches/trigger` | `ext:pay:reconcile:operate` | 手动触发指定商户/日期账单拉取对账（`@OperateLog`） |
| **对账** | `POST /admin/ext/pay/reconcile/batches/upload` | `ext:pay:reconcile:operate` | 上传本地 CSV/ZIP/GZIP 对账单文件离线对账（`<= 20MB` + `@OperateLog`） |
| **对账** | `GET /admin/ext/pay/reconcile/diffs/page` | `ext:pay:reconcile:query` | 对账差异明细分页（支持按批次 `batchId` 筛选） |
| **对账** | `POST /admin/ext/pay/reconcile/diffs/{id}/sync-fix` | `ext:pay:reconcile:operate` | 对 `STATUS_MISMATCH` 发起渠道实时复核自动补账（`@OperateLog`） |
| **对账** | `POST /admin/ext/pay/reconcile/diffs/{id}/handle` | `ext:pay:reconcile:operate` | 人工核销/忽略差异（必填备注 `handleStatus = HANDLED | IGNORED` + `@OperateLog`） |
| **沙箱** | `POST /admin/ext/pay/sandbox/create-order` | `ext:pay:sandbox:test` | 沙箱收银测试试单（`bizType="SANDBOX_TEST"`、真实渠道金额 `<= 1.00` + `@OperateLog`） |
| **沙箱** | `POST /admin/ext/pay/sandbox/mock-notify` | `ext:pay:sandbox:test` | 仅限 `MOCK` 商户一键代签触发成功/关单/退款回调（`@OperateLog`） |

#### B. 公开防伪回调端点（`/public/ext/pay/notify/**`）

- `POST /public/ext/pay/notify/{channel}/{notifyToken}`：标注 `@Anonymous`、跳过 `Result<T>` 包装直接输出原生 `ResponseEntity<String>`；受网关四重零篡改围栏与下游 `xss.exclude-urls` 保护。

---

## 7. Cloud 网关、Nacos、Compose 与共享资产引用计数裁剪

### 7.1 Cloud 双路由与网关 `crypto`/`sign` 围栏解耦

1. **三处同源网关配置**（`ateng-solid-cloud-gateway/src/main/resources/application.yml`、`deploy/nacos/ateng-solid-cloud-gateway.yaml`、`deploy/nacos/gateway-routes.json`）：
   - `solid-ext-pay-notify`：`uri: lb://ateng-solid-cloud-system`，`order: -10`，`Path=/public/ext/pay/notify/**`，挂载网关限流过滤器：
     - `RequestRateLimiter` 绑定 `key-resolver: "#{@apiKeyResolver}"`（按 `<Path>_<IP>` 独立限流单商户通道），`replenishRate: ${SOLID_EXT_PAY_NOTIFY_GW_REPLENISH:50}`、`burstCapacity: ${SOLID_EXT_PAY_NOTIFY_GW_BURST:150}`；
     - `metadata.response-timeout: 15000`。
   - `solid-ext-pay-admin`：`uri: lb://ateng-solid-cloud-system`，`order: 0`，`Path=/admin/ext/pay/**`，`metadata.response-timeout: 30000`。
2. **网关安全排除与 `crypto`/`sign` 父键围栏解耦重构（关键防误删）**：
   - 将当前被包裹在 `EXT:SSO_SERVER_CFG` 内的 `crypto:` / `sign:` 与 `exclude-paths:` 父键提取至围栏外部，仅以 `EXT:SSO_SERVER_CFG` 和 `EXT:PAY_CFG` 各自包裹内部列表项：
     ```yaml
         anonymous-only-paths:
           # === EXT:PAY_CFG:START ===
           - /public/ext/pay/notify/**
           # === EXT:PAY_CFG:END ===
       crypto:
         exclude-paths:
           # === EXT:SSO_SERVER_CFG:START ===
           - /.well-known/*
           - /oauth2/*
           # === EXT:SSO_SERVER_CFG:END ===
           # === EXT:PAY_CFG:START ===
           - /public/ext/pay/notify/**
           # === EXT:PAY_CFG:END ===
       sign:
         exclude-paths:
           # === EXT:SSO_SERVER_CFG:START ===
           - /.well-known/*
           - /oauth2/*
           # === EXT:SSO_SERVER_CFG:END ===
           # === EXT:PAY_CFG:START ===
           - /public/ext/pay/notify/**
           # === EXT:PAY_CFG:END ===
     ```
   - 配套新增 `CloudGatewayExtPayContractTest` 与 `CloudGatewayExtPayRouteIntegrationTest`（验证四处零篡改围栏、限流键解析、原样透传支付宝表单与 `Wechatpay-*` 请求头）。

### 7.2 Compose 编排围栏（`deploy/compose/`）

在 `deploy/compose/.env.example`、`compose.yaml` 与 `compose.cloud.yaml` 增加 `EXT:PAY_COMPOSE` 围栏：
- `SOLID_EXT_PAY_ENABLED=false`
- `SOLID_EXT_PAY_ALLOW_MOCK_IN_PROD=false`
- `SOLID_EXT_PAY_PUBLIC_NOTIFY_BASE_URL=https://pay-notify.example.com`（由 `.env.example` 默认保留占位或空值，`prod` 启用时必配）

### 7.3 `scripts/customize/extensions-manifest.mjs` 共享前端资产引用计数升级

1. **升级 `SharedFoundationAssetSpec` 契约与 `pruneFrontendExtensionAssets`**：
   - 在 `SharedFoundationAssetSpec` 新增可选字段 `adminWebPackageDependencies?: string[]` 与 `adminWebVbenPackageDependencies?: string[]`；
   - 在 `scripts/customize/adapters/admin-web.mjs`（与 `admin-web-vben.mjs` 对称调用）消费 `resolvePrunedSharedAssets(selectedIds, SHARED_FOUNDATION_ASSETS)`，当共享资产归零时，由 `removePackageDependencies` 移除对应前端 `package.json` 依赖；当共享资产任一 owner 保留时，保持该 npm 依赖完好并豁免 `guards.mjs` 底座快照校验。
2. **注册 `SHARED_FOUNDATION_ASSETS` 共享条目 `barcode-qrcode`**：
   - `id: 'barcode-qrcode'`、`label: '共享二维码组件基础设施 (@atengk/barcode-vue)'`
   - `owners: ['auth-mfa', 'pay']`
   - `anchorsExclusionMarkerIds: ['BARCODE_QRCODE_SHARED_DEP']`
   - `anchorsExclusionPatterns: [/@atengk\/barcode-vue/g]`
   - `adminWebPackageDependencies: ['@atengk/barcode-vue']`
   - **同步调整 `auth-mfa`**：将 `@atengk/barcode-vue` 从 `auth-mfa.adminWeb.packageDependencies` 与 `auth-mfa.anchorsExclusionPatterns` 移出，确保单裁 `auth-mfa` 而保留 `pay` 时 `@atengk/barcode-vue` 不被误删。
3. **注册 `OFFICIAL_EXTENSIONS` 条目 `id: 'pay'`**：
   - `requiresExtensions: []`、`requiresServer: true`、`skipProdFiles: false`
   - `anchorsExclusionMarkerIds: ['PAY_DEP', 'PAY_CFG', 'PAY_COMPOSE']`
   - `anchorsExclusionPatterns: [/ateng\.solid\.ext\.pay\./g, /ateng-solid-ext-pay/g, /ateng\.boot\.pay\./g, /ateng-boot-pay/g]`
   - `runtimeToggleConfigKeys: ['ateng.solid.ext.pay.enabled']`、`runtimeToggleEnvVars: ['SOLID_EXT_PAY_ENABLED']`
   - `server.mavenModules`: `['ateng-solid-ext-pay']`，`hostDependencies`: `bootstrap` & `cloud-system`（`PAY_DEP`），`gatewayRouteIds`: `['solid-ext-pay-notify', 'solid-ext-pay-admin']`，`gatewayExcludePaths`: `['/public/ext/pay/notify/**']`；
   - `adminWeb`: `moduleDirs: ['src/modules/ext-pay']`、`extraPaths: ['tests/extensions/extPayViews.spec.ts']`（**不重复声明 `@atengk/barcode-vue`，由 `barcode-qrcode` 统一引用计数托管**）；
   - `adminWebVben`: `moduleDirs: ['apps/web-solid/src/modules/ext-pay']`、`cspellWords: ['alipay', 'wechatpay', 'notifytoken']`；
   - 修改完成后运行 `bash scripts/workspace.sh sync-tools` 同步子仓并在 `extensions-pruning.test.mjs` 补充 `pay` 全裁与 `auth-mfa × pay` 交叉组合裁剪单测。

---

## 8. 分层双轨管理端 1:1 交互规格 (`admin-web` & `admin-web-vben`)

> 自研端路径 `ateng-solid-admin-web/src/modules/ext-pay/`；VBen 端路径 `ateng-solid-admin-web-vben/apps/web-solid/src/modules/ext-pay/`（严守 `ADR-0010` 零 `@atengk/*`）。

### 8.1 页面骨架：`65000 支付中心`（5 Tab + 沙箱收银弹窗）

1. **顶部标题区与主动作**：
   - 标题「支付中心」、右侧主操作按钮「沙箱收银测试」（受 `ext:pay:sandbox:test` 权限门控）。
2. **Tab 1 — 商户通道配置**：
   - 查询区：商户名称/编码、渠道类型（微信支付 / 支付宝 / MOCK）、状态；工具栏「新增商户」（`ext:pay:merchant:manage`）；
   - 列表列：商户名称、商户编码、渠道类型标签、`appId` / `mchId`、验签/证书模式、租户渠道默认标记（`isDefault`）、回调 URL 一键复制、状态开关、操作（编辑 / 轮换回调令牌 / 删除）；
   - **只写/掩码配置抽屉**（复用 `ext-message` 抽屉交互）：
     - 新建锁定渠道与 `merchantCode`；编辑模式所有敏感凭据输入置空并显示“已配置（留空则保持原凭据不变）”徽标与可选「清除」复选；
     - 微信动态切换「平台公钥模式（推荐）」与「自动平台证书模式」；支付宝动态切换「普通公钥模式」与「公钥证书模式」，并提示切换模式将清理旧模式残留密文；`MOCK` 通道提示 `mockSecret` 留空自动生成高熵密钥；
     - 编辑态顶部只读展示拼接后的完整回调 URL 并支持一键复制；「轮换回调令牌」需强二次确认弹窗提示旧回调地址即时失效。
3. **Tab 2 — 支付订单台账**：
   - 查询区：平台订单号 / 业务单号、渠道、商户、主状态（`WAITING` / `SUCCESS` / `CLOSED` / `EXPIRED`）、退款态（`NONE` / `PARTIAL` / `FULL`）、创建时间区间；
   - 列表列：平台订单号（附沙箱测试徽标）、业务单据（`bizType / bizOrderNo`）、商户/渠道/场景、应付/实付/已退金额（等宽 `tabular-nums`）、状态标签、退款态标签、创建时间、操作（详情 / 同步查单 / 关单 / 发起退款）；
   - 详情抽屉展示完整交易流水、关联退款单明细与可调退款弹框（强限制金额 `<= paidAmount - refundedAmount`）。
4. **Tab 3 — 退款单台账**：
   - 列表展示平台退款单号、关联支付订单号（点击可看订单）、渠道/商户、退款金额、状态（`PENDING` / `SUCCESS` / `FAILED`）、退款时间、同步查退按钮（对 `PENDING` 开放）。
5. **Tab 4 — 异步通知日志**：
   - 只读台账列表（支持按订单号、商户、验签状态 `VERIFIED`/`VERIFY_FAILED`/`REJECTED`、处理状态筛选）；详情抽屉展示 HTTP 状态、白名单请求头 JSON、截断原始请求体与应答报文；仅对 `verifyStatus === 'VERIFIED' && processStatus === 'FAILED'` 展示「幂等重放」按钮（`ext:pay:notify:replay`）。
6. **Tab 5 — 日终对账与差异**：
   - 上半区为对账批次列表（批次号、对账日期、商户/渠道、来源方式、`isLatest` 徽标、渠道/本地汇总笔数金额、差异总数/未决数、状态），工具栏提供「触发对账」弹窗与「上传对账单文件」弹窗（限制 `.csv`/`.zip`/`.gz` `<= 20MB`）；
   - 点击批次「查看差异」打开差异抽屉，按差异类型筛选并支持：`STATUS_MISMATCH` 一键「实时复核补账」，以及全部 `PENDING` 差异填写备注标记「已处理 / 忽略」。
7. **沙箱收银测试弹窗（1:1 双轨二维码渲染）**：
   - 选择启用态商户、交易场景与金额（真实微信/支付宝通道实时校验并提示单笔上限 `1.00` 元）发起试单；
   - 返回付款链接后：自研端使用 **`<AtengQRCode>`（`@atengk/barcode-vue/qrcode`）**，VBen 端使用 **`<QRCode>`（`antdv-next`）** 实时渲染二维码并启动 `2s` 短轮询刷新订单态（关闭弹窗立即销毁定时器）；
   - 当且仅当所选商户 `channelType === 'MOCK'` 且已生成订单时，弹窗底部显示「模拟支付成功」「模拟超时关单」「模拟部分退款」按钮触发 `/admin/ext/pay/sandbox/mock-notify` 完成离线全流程演练。

### 8.2 双轨对称 `data-testid` 契约

| 区域 | 对称 `data-testid` 标识 |
| :--- | :--- |
| **主页面与 Tabs** | `ext-pay-page`、`ext-pay-tabs`、`ext-pay-open-sandbox-btn` |
| **商户配置** | `pay-merchant-table`、`pay-merchant-add-btn`、`pay-merchant-drawer`、`pay-merchant-submit-btn`、`pay-merchant-copy-notify-btn-<id>`、`pay-merchant-rotate-token-btn-<id>` |
| **沙箱收银弹窗** | `pay-sandbox-dialog`、`pay-sandbox-merchant-select`、`pay-sandbox-amount-input`、`pay-sandbox-create-btn`、`pay-sandbox-qrcode`、`pay-sandbox-mock-pay-btn`、`pay-sandbox-mock-close-btn`、`pay-sandbox-mock-refund-btn`、`pay-sandbox-order-status` |
| **订单 / 退款 / 通知** | `pay-order-table`、`pay-order-sync-btn-<id>`、`pay-order-close-btn-<id>`、`pay-order-refund-btn-<id>`、`pay-refund-table`、`pay-notify-table`、`pay-notify-replay-btn-<id>` |
| **对账与差异** | `pay-reconcile-batch-table`、`pay-reconcile-trigger-btn`、`pay-reconcile-upload-btn`、`pay-reconcile-diff-drawer`、`pay-reconcile-diff-sync-fix-btn-<id>`、`pay-reconcile-diff-handle-btn-<id>` |

---

## 9. 离线零密钥 E2E 验收矩阵、裁剪回归与 `T1 ~ T6` 实施工单

### 9.1 离线双态双端黑盒 `e2e/` 验收矩阵（零外网沙箱依赖）

1. **`ext=off`（纯内核零回归）**：菜单隐藏 `65000`、直调 `/admin/ext/pay/**` 与 `/public/ext/pay/notify/**` 均未挂载/拒止、核心业务零回归。
2. **`ext=on`（单体 + Cloud 三壳双态 × 自研 + VBen 双端）**：
   - **商户托管安全与格式拦截**：新增微信 PKCS#1 私钥拒绝（`126005`）、X.509 非法 PEM 拒绝、新建 `MOCK` 商户与编辑留空校验密码未丢失、模式切换旧密文清理、有流水商户删除拒止（`126004`）；
   - **沙箱下单 + 防伪回调 + 状态机与防重付**：在沙箱弹窗渲染二维码（自研 `<AtengQRCode>` / VBen `antdv-next` `<QRCode>`）➔ 点击「模拟支付成功」穿透 `/public/ext/pay/notify/mock/{notifyToken}` 完成状态机置 `SUCCESS`、实付更新、释放 `PaySucceededEvent`/`pay.order.succeeded` ➔ 重复投递同回调验证 `IGNORED_DUPLICATE` 幂等 ➔ 验证伪造签名回 `VERIFY_FAILED`、未知/跨租户停用令牌回 `REJECTED` ➔ 验证同 `bizOrderNo` 二次下单被 `126008` 硬拒止；
   - **停用商户在途闭环 + 并发防超退**：将商户停用后验证新单被拒（`126003`），但对已付订单发起部分退款 + 并发超退拦截（`126012`）与剩余退款仍正常成功，主单 `status` 维持 `SUCCESS` 且 `refund_status` 由 `PARTIAL` 推进至 `FULL`；
   - **三源 `PayBillParser` 离线对账**：利用真实上传 CSV/ZIP/GZIP 与 `MOCK` 生成构造含 `STATUS_MISMATCH` 与 `AMOUNT_MISMATCH` 的对账单，验证对账批次生成、一键实时补账 `AUTO_FIXED`、人工备注核销 `HANDLED` 及重跑保留历史 `is_latest=0`；
   - **Cloud 与 `prod` 探针**：验证 Cloud 网关四处围栏原样透传（含支付宝表单编码体与 `Wechatpay-*` 头校验）、停用租户回调拒收、`prod` 模式配置 `allow-mock-in-prod=true` 或非法非 HTTPS 回调基址启动 Fail-Fast 阻断。
3. **`customize.sh --mode full` 交叉裁剪回归**：
   - 验证**单裁 `auth-mfa` 保留 `pay`** 时，自研端 `@atengk/barcode-vue` 完好留存且 `pnpm build` 通过；
   - 验证**单裁 `sso-server` 保留 `pay`** 时，网关 `crypto.exclude-paths` / `sign.exclude-paths` 中 `/public/ext/pay/notify/**` 完好留存；
   - 验证**双裁 `auth-mfa` × `pay`** 与全裁 P2 后，`ateng-solid-ext-pay`、`ateng-boot-pay`、`@atengk/barcode-vue` 与全部围栏 100% 净除且全端构建/ArchUnit 全绿。

### 9.2 有序实施工单拆解（Tickets `T0 ~ T6`）

| 顺位 | 工单标题与归属仓 | 前置依赖 | 核心交付物与完成后准入线 |
| :---: | :--- | :---: | :--- |
| **`T0`** | **上游底座 `B76`、`B77` 本地联调就绪**（外部底座） | 无 | **已完成刷新验真**：`ateng-boot-pay:1.2.2-SNAPSHOT`（提交 `4fd3cbfb` / `f9074193` / `502a8e72`）已在隔离副本无痕安装至本地 Maven 仓库并经 `javap` 验真 `PayMerchantConfigProvider`、`NamedMerchantRegistry.{unregister*,evict*}`、`PayContextSnapshotProvider` 等签名（外部底座源码维持只读，合入 `main` 前仍须锁回正式版） |
| **`T1`** | **共享内核 `common/spi/pay`、Webhook 目录契约与宿主机安全围栏**（`ateng-solid-server`） | `T0` | `common` 新增 `io.github.atengk.solid.common.spi.pay.*`（枚举/指令/结果/事件/`PayGatewayService`/`Noop`/`PayCommonAutoConfiguration`）；三壳 `operate-log.default-exclude-params` 追加支付敏感键名；`bootstrap`/`cloud-system`/Nacos 配置 `xss.exclude-urls`；`cloud-gateway` YAML/Nacos 解耦 `crypto`/`sign` 父键围栏；`ArchitectureGuardTest` 补齐 `/public/ext/pay/notify/**` `@Anonymous` 规则与 `ResultCodeSegmentTest` |
| **`T2`** | **`ateng-solid-ext-pay` 模块骨架、Flyway `250` 六表、商户托管与集群热驱逐**（`ateng-solid-server`） | `T1` | 新建 `ateng-solid-ext-pay` 挂入 `bootstrap` 与 `cloud-system`；双库（MySQL/PG）`ext_pay` `V1.0.0` 6 表 + `65000~65011` 种子；`SolidExtPayProperties`、`ExtPayEnvironmentPostProcessor`、`ExtPayProdFailFastGuard`（4 项硬守卫）、`SolidExtensionDescriptor`、`ExtPayResultCode`（`126001~126022`）；商户管理 CRUD + PKCS#8/PEM 强校验 + 模式切换清理 + `notifyToken` 轮换 + `ExtPayMerchantConfigProvider` + Pub/Sub 集群热驱逐与单测 |
| **`T3`** | **无长事务收单/退款引擎、防伪回调、定时扫单与三源 `PayBillParser` 对账**（`ateng-solid-server`） | `T2` | 统一下单幂等防重付、单订单锁防超退、`MOCK` 适配与 HMAC-SHA256 回调验签、`MockPayChannelExecutor`、`PayCallbackListener` 幂等落账、`OpenWebhookEventDescriptor`（3 项标准事件）、受控重放、每 5 分钟超时扫单（先查后关）、`02:30` 三源流式对账与补账/核销、`04:05` `90d` 清理及全套 H2 MySQL/PG 集成测试 |
| **`T4`** | **Cloud 双路由模板、Compose 围栏与 `barcode-qrcode` 共享前端引用计数**（`server` + 根仓） | `T2`–`T3` | `cloud-gateway` YAML、Nacos 模板与 `gateway-routes.json` 接入 `solid-ext-pay-notify`（`#{@apiKeyResolver}` 限流）与 `solid-ext-pay-admin` 及网关契约/路由集成测试；`deploy/compose/.env.example` 与 `compose*.yaml` 接入 `EXT:PAY_COMPOSE`；`extensions-manifest.mjs` 升级 `adminWebPackageDependencies` 并新增 `barcode-qrcode`（`owners: ['auth-mfa', 'pay']`）与注册 `pay`，运行 `workspace.sh sync-tools` 并落地交叉裁剪单测 |
| **`T5`** | **分层双轨管理端 1:1 支付中心（5 Tab + 沙箱收银弹窗 + 离线对账）**（`admin-web` + `admin-web-vben`） | `T3` | 两端对称落地 `modules/ext-pay/`（强类型 `api.ts`、雪花 ID `string`、只写/掩码抽屉、5 Tab、沙箱弹窗含双端二维码与 `MOCK` 闭环按钮、离线对账上传弹窗与差异处置抽屉）及双端 Vitest 组件/架构单测 |
| **`T6`** | **全栈离线 `e2e/` 双态双端验收与模块文档 1:1 收口**（全仓） | `T4`–`T5` | 根仓 `e2e/` 落地 `ext-pay` 黑盒验收（`ext=off` + `ext=on` 单体/Cloud × 双端）；推送前串行独占 CPU 执行后端与双前端全量门禁；按 [`documentation-specification.md`](../agents/documentation-specification.md) 补齐 `ateng-solid-ext-pay/README.md` 与 `CONTEXT.md` 并收口四仓 `llms.txt` |

---

## 10. 领域词汇表定稿锚点（同步沉淀至 `ateng-solid-common/CONTEXT.md`）

> 以下 6 项核心支付领域术语已在本轮 `/grill-with-docs` 访谈定稿并同步落盘至 [`ateng-solid-common/CONTEXT.md`](../../ateng-solid-server/ateng-solid-common/CONTEXT.md)；开发落地时严禁退化或混用 `_Avoid_` 反模式词：

- **支付网关口 (Pay Gateway SPI)**：定义于 `common/spi/pay` 的零支付底座与零持久层依赖纯接口边界（含默认 `Noop` 空实现及事务提交后领域事件），面向内核及未来 `mp`/`app`/`biz-*` 模块开放统一收单、查单、关单与退款契约。（_Avoid_: 上游业务模块直接依赖 `ateng-boot-pay` 模板类或直接跨模块注入 `ext-pay` 持久层 Service）
- **支付渠道类型 (Pay Channel Type)**：商业支付底层资金通道或离线模拟通道分类，严格收敛为 `WECHAT_PAY`、`ALIPAY` 与 `MOCK` 三项，在术语与数据结构上独立于交易场景。（_Avoid_: 将 `MOCK` 或具体支付通道混入交易场景枚举）
- **交易场景类型 (Pay Trade Scene)**：终端调用支付时的交互载体形态，包含 `NATIVE`（扫码）、`JSAPI`（小程序/公众号）、`H5`（手机网页）、`APP`（原生 App）与 `PC_PAGE`（电脑网站，内部映射底座 `PAGE`）。（_Avoid_: 用渠道名称代替支付交互场景，或将测试模拟归类为交易场景）
- **逻辑商户键 (Logical Merchant Key)**：注册表与缓存驱逐体系中严格按租户隔离的复合商户路由键，固定格式为 `extpay:t{tenantId}:{merchantCode}`，从物理命名空间上杜绝不同租户共用或复用同一微信商户号/支付宝 AppId 时发生配置串户或锁冲突。（_Avoid_: 直接以裸 `mchId`、`appId` 或无前缀 `merchantCode` 注册进全局注册表）
- **回调防伪令牌 (Pay Notify Token)**：系统为每条托管支付商户配置生成并建唯一索引的 24 位 URL-safe 高熵随机路径凭据，仅作为匿名入站定位租户与商户的防枚举凭证；真实交易变更裁决仍由渠道官方验签或 `MOCK` HMAC-SHA256 签名守门。（_Avoid_: 直接在公开回调 URL 暴露可枚举的 `tenantId` 或自增数字 `merchantId`，或裸凭令牌不验签即推进支付状态）
- **在途资金闭环 (In-Flight Settlement Continuity)**：当商户配置被管理员停用时，仅阻断新发起的收单请求，仍允许已存在订单的异步回调验签入账、主动查单、关单、原路退款与 T-1 日终对账继续推进至终态的财务完整性契约。（_Avoid_: 商户一经停用即硬拒收在途订单的异步支付通知或阻断售后原路退款）
