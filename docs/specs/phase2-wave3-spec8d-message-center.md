# 第二阶段 Wave 3 详细实施规格 — Spec 8D：多通道消息模板与触达中心 (`ext-message`) 与共享短信/邮件底座解耦

> **文档状态**：`已定稿 · B53/B55/B58~B61 (ateng-boot 1.2.2-SNAPSHOT) 与 U29 (ateng-ui yalc) 均已在底座 dev 闭环并刷新本地联调环境，可按 T1 ~ T7 依次推进实现（合入 main 前仍须锁回底座正式版）`（依据 [`AGENTS.md`](../../AGENTS.md) 重型任务门禁）。
>
> **上游蓝图与决策真源**：[Wave 3 (P0) 总蓝图](./phase2-wave3-p0-extensions-blueprint.md) · [P0-4 多通道消息中心三底座调研](./_research/phase2-wave3-p0-message-center-foundations.md) · [Spec 8C 共享底座与裁剪对照范式](./phase2-wave3-spec8c-screen-and-realtime-decouple.md) · [`ADR-0005`](../adr/0005-kernel-plus-pluggable-extensions.md) · [`ADR-0008`（引用计数裁剪演进）](../adr/0008-scaffold-customization-and-agent-handoff.md) · [`ADR-0010`（双轨管理端架构）](../adr/0010-dual-admin-web-vben-architecture.md) · [`ADR-0019`（消息中心与共享短信/邮件解耦决策）](../../ateng-solid-server/docs/adr/0019-ext-message-and-shared-sms-mail-architecture.md) · [`ext-message` 上下文边界](../../ateng-solid-server/ateng-solid-ext-message/CONTEXT.md) · [`ext-auth-otp` 上下文边界](../../ateng-solid-server/ateng-solid-ext-auth-otp/CONTEXT.md) · [`ext-notice` 上下文边界](../../ateng-solid-server/ateng-solid-ext-notice/CONTEXT.md) · [`contracts.md`](../agents/contracts.md) · [`foundation-enhancements-checklist.md`](./foundation-enhancements-checklist.md)
>
> **关联路线图与上游底座单**：Spec 主工单 [`atengk/ateng-solid#221`](https://github.com/atengk/ateng-solid/issues/221) · 总路线图 [`atengk/ateng-solid#190`](https://github.com/atengk/ateng-solid/issues/190) · Wave 3 收口单 [`atengk/ateng-solid#198`](https://github.com/atengk/ateng-solid/issues/198) · 底座 [`B53` (`atengk/ateng-boot#1220`)](https://github.com/atengk/ateng-boot/issues/1220)、[`B55` (`#1222`)](https://github.com/atengk/ateng-boot/issues/1222)、[`B58` (`#1225`)](https://github.com/atengk/ateng-boot/issues/1225)、[`B59` (`#1226`)](https://github.com/atengk/ateng-boot/issues/1226)、[`B60` (`#1227`)](https://github.com/atengk/ateng-boot/issues/1227)、[`B61` (`#1228`)](https://github.com/atengk/ateng-boot/issues/1228) · 前端底座 [`U29` (`atengk/ateng-ui#400`)](https://github.com/atengk/ateng-ui/issues/400)

---

## 1. 范围收敛、模块边界与明确非目标

### 1.1 本期交付范围（Spec 8D）

1. **共享内核与系统契约最小增量深接缝**：
   - **`ateng-solid-common`**：在 `io.github.atengk.solid.common.spi.message` 新增零数据库依赖、纯 POJO `Serializable` 契约 `MessageSendService`（提供同步 `send`、受管异步 `sendAsync` 与物理事务提交后 `sendAfterCommit`）、`MessageChannelType`（5 通道）、`MessageSendStatus`、`MessageSendCommand`、`MessageSendResult`、`MessageSendItemResult` 与默认 `@ConditionalOnMissingBean` `NoopMessageSendService`（扩展关闭或裁剪时静默返回 `SKIPPED`）；
   - **`ateng-solid-system-api` & `cloud-system`**：在 `RemoteUserService` 新增仅限服务端后台投递消费的 `listContactAddresses(Long tenantId, List<Long> userIds)`（按租户过滤 `deleted = 0` 且 `status = 0` 用户、硬上限 `<= 100`、`UserContactAddressDTO#toString` 屏蔽手机号与邮箱）并在 `RemoteUserDubboFacade` 1:1 透传；前端选人严禁调用此接口，统一复用既有零 PII `RemoteRecipientService#listActiveUserOptions`；
   - **安全审计脱敏**：`bootstrap`、`cloud-system` 与 `deploy/nacos/ateng-solid-cloud-system.yaml` 的 `operate-log.default-exclude-params` 追加 `secretConfig`、`webhookUrl`、`accessKeySecret`、`smtpPassword`、`receivers`、`variables`、`testReceiver`。
2. **`ateng-boot-{sms,mail}` 从 `ext-auth-otp` 解耦与多壳四态共存**：
   - 复刻 `Spec 8C` 解耦 `ateng-boot-realtime` 的已验证范式：在 `ateng-solid-ext-auth-otp/pom.xml` 与 `ateng-solid-ext-message/pom.xml` 将 `ateng-boot-sms` 与 `ateng-boot-mail` 统一改标为 `<optional>true</optional>`，并将其上收至 `bootstrap`、`cloud-auth`、`cloud-system` 的 `EXT:SMS_MAIL_SHARED_DEP` 共享围栏（`ateng-boot-notification` 归属 `ext-message` 独占直接依赖）；
   - 移除 `bootstrap`、`cloud-auth` 与 `deploy/nacos/ateng-solid-cloud-auth.yaml` `EXT:AUTH_OTP_CFG` 中硬编码的 `ateng.boot.sms.enabled: ${SOLID_SMS_ENABLED:false}`，落地 `ExtAuthOtpEnvironmentPostProcessor` 与 `ExtMessageEnvironmentPostProcessor` 对 `"atengSolidSharedMessagingDefaults"` 的幂等布尔 OR 推导（向下 100% 兼容 `SOLID_SMS_ENABLED` 环境变量，消除单体覆写陷阱与双壳环境变量互锁）；
   - 确立动态渠道运行时逻辑命名空间 `extmsg:t{tenantId}:{channelCode}`，实现与 `ext-auth-otp` 静态 YAML 渠道物理隔离且零混读。
3. **官方可插拔扩展 `ateng-solid-ext-message`（单模块双向同源双装配）**：
   - 同时挂载至 `bootstrap` 与 **`ateng-solid-cloud-system`**（零 `cloud-auth` 切片、零新增 Dubbo Facade），独占错误码段 **`118000 ~ 118999`**（实际使用 `118001 ~ 118022`）；
   - 独立双库 Flyway（`ExtensionFlywayConventions`：`ext_message`，历史表 `flyway_schema_history_ext_message`，顺位 `order = 170`）独占 3 表：**`ext_message_channel`**（公开配置 JSON + `StrictEncryptTypeHandler` 整块加密凭据 JSON，严禁混读静态 YAML）、**`ext_message_template`**（4 种体裁 + 结构化 `variable_schema_json` + 卡片结构配置）、**`ext_message_log`**（单目标单行台账、按需加密 `receiver_encrypted` 与 `resend_payload_json`、`root_log_id` 根行 CAS 不可变重发 + `03:45` ANSI 两步清理），并在 `2000 基础配置` 下幂等写入单菜单与权限种子 **`57000 ~ 57005`**（`platform_only = 0`）；
   - 全面接入三大底座增强：`B53` `TemplateRenderUtil` 防注入渲染、`B58` 群机器人直发试发 + 集群驱逐 + 分布式限流 + 无假官网外链、`B59` 短信直发试发 + 纯 DB `prod` 放行 + 分 `scope` `DailyBudgetBreaker`、`B60` 邮件注册表 TTL + Redis Pub/Sub 集群驱逐、`B61` 健康探针 `ignore-when-empty` 与 `StrictEncryptTypeHandler`；群机器人出站叠加官方域名白名单与 SSRF 地址阻断，显式 `platform_shared` 平台兜底仅限 `SMS`/`EMAIL` 且群机器人永久禁止跨租户共享。
4. **Cloud 网关路由、Compose、引用计数裁剪与双轨管理端**：
   - Cloud 网关声明 **`solid-ext-message`**（`/admin/ext/message/**` -> `lb://ateng-solid-cloud-system`，无匿名白名单），同步 Nacos 模板与契约测试；
   - 在 `scripts/customize/extensions-manifest.mjs` 的 `SHARED_FOUNDATION_ASSETS` 注册 `id: 'sms-mail'`（`owners: ['auth-otp', 'message']`），解除 `auth-otp` 对 `ateng-boot-{sms,mail}` 的独占正则，并完整注册 `id: 'message'`；
   - 自研端 `admin-web` 消费 `U29` `<AtengTemplateEditor>` 与 `@atengk/core` 模板校验工具，VBen 端严守 `ADR-0010` 零 `@atengk/*` 红线在模块内 1:1 对称手写变量 Chip 插入组件，双端同构落地「渠道配置 / 消息模板 / 发送记录」三 Tab 与试发/权威预览抽屉（HTML 邮件统一 `<iframe sandbox="">`）。

### 1.2 明确非目标（Out of Scope）

1. **严禁开放 `Platform.GENERIC` 通用 Webhook 渠道**：对外事件回调与自定义 HTTP Webhook 订阅统一归口 [`ext-open-platform`](./phase2-wave3-spec8b-open-platform.md)，`ext-message` 仅收敛 `WECOM`、`DINGTALK`、`FEISHU`、`SMS`、`EMAIL` 五类通道；
2. **严禁做成海量 C 端营销队列或组织级全员扇出平台**：不做重型 MQ 消息队列、不做长周期自动化延时重试调度，首期发送入口仅接受显式目标集合或有界内部 `userIds`（单批总目标数 `<= 100`），不开放按部门或角色展开群发；
3. **严禁混读静态 YAML / `ateng-solid-common.yaml` 渠道配置**：业务触达渠道全部在数据库加密托管，`ext-message` 绝不回退读取静态配置中的短信/邮件/机器人渠道；
4. **严禁与 `ext-auth-otp`、`ext-notice` 产生任何跨扩展耦合**：三者保持 `requiresExtensions: []` 100% 独立，`ext-auth-otp` 保持无库高可用静态认证发码，`ext-notice` 维持站内公告与零正文边界；
5. **严禁在 Flyway 种子写入带假凭据的预设渠道**：`V1.0.0__ext_message_init.sql` 仅建 3 表与写 `57000 ~ 57005` 菜单权限种子（且原生 SQL 绕过 TypeHandler，禁插密钥明文或占位渠道）；
6. **VBen 管理端严禁引入 `@atengk/*`**：模板变量编辑器与校验逻辑必须在模块内以纯 Vue 3 + `antdv-next` 1:1 对称实现；
7. **严禁直接改动外部三底座仓库源码**：`ateng-boot`、`ateng-cloud`、`ateng-ui` 源码在 `Spec 8D` 实施全程保持只读红线。

---

## 2. 共享内核与安全守卫最小增量深接缝

### 2.1 `ateng-solid-common` 编程式发信 SPI 契约

在 `io.github.atengk.solid.common.spi.message` 新增以下零数据库与发送框架依赖的纯 POJO 契约（全部类型实现 `Serializable`）：

1. **枚举与核心入参/出参模型**：
   ```java
   package io.github.atengk.solid.common.spi.message;

   /**
    * 消息中心支持的消息通道类型（严格收敛为五类官方触达出口，不含通用 Webhook）。
    */
   public enum MessageChannelType {
       WECOM,
       DINGTALK,
       FEISHU,
       SMS,
       EMAIL
   }

   /**
    * 批次消息发送汇总状态枚举。
    */
   public enum MessageSendStatus {
       SUCCESS,
       PARTIAL_SUCCESS,
       FAILED,
       SKIPPED
   }

   /**
    * 编程式发信指令（调用方严禁传入含嵌套 '.' 路径的对象作为变量，仅支持扁平 String 映射）。
    */
   public record MessageSendCommand(
           Long tenantId,
           String templateCode,
           String channelCode,
           List<String> receivers,
           List<Long> userIds,
           Map<String, String> variables,
           String bizType,
           String bizId,
           List<String> mentionMobiles,
           List<String> mentionUserIds,
           boolean mentionAll
   ) implements Serializable {}

   /**
    * 单个目标投递结果摘要（仅包含脱敏目标与状态，严禁透传明文联系地址或渠道密钥）。
    */
   public record MessageSendItemResult(
           Long logId,
           String receiverMasked,
           boolean success,
           String errorCode,
           String errorMessage
   ) implements Serializable {}

   /**
    * 批次消息发送返回结果。
    */
   public record MessageSendResult(
           String batchId,
           MessageSendStatus status,
           int totalCount,
           int successCount,
           int failedCount,
           List<MessageSendItemResult> items
   ) implements Serializable {}
   ```
   > **空安全与入参约定**：`tenantId` 为 `null` 时按当前 `TenantContextHolder` 解析（缺省回落 `0L`）；`receivers`、`userIds`、`variables`、`mentionMobiles`、`mentionUserIds` 为 `null` 时内部统一归一化为空集合/空映射；`MessageSendResult.items` 永不返回 `null`。

2. **发送门面 SPI 与无害兜底装配（`MessageSendService`、`NoopMessageSendService` & `MessageCommonAutoConfiguration`）**：
   ```java
   package io.github.atengk.solid.common.spi.message;

   /**
    * 跨模块编程式外部消息触达门面 SPI（扩展关闭或被物理裁剪时自动装配 Noop 空实现）。
    */
   public interface MessageSendService {

       /** 同步发送并逐目标记录台账，返回批次汇总与单目标明细 */
       MessageSendResult send(MessageSendCommand command);

       /** 在受管异步线程池中派发（自动透传租户/用户/链路上下文快照） */
       CompletableFuture<MessageSendResult> sendAsync(MessageSendCommand command);

       /** 若当前线程存在活跃 Spring 事务则挂接 afterCommit 异步触发，否则等价于 sendAsync */
       void sendAfterCommit(MessageSendCommand command);
   }
   ```
   - 在 `ateng-solid-common` 新增 `io.github.atengk.solid.common.autoconfigure.MessageCommonAutoConfiguration` 并注册于 `META-INF/spring/org.springframework.boot.autoconfigure.AutoConfiguration.imports`，以 `@ConditionalOnMissingBean(MessageSendService.class)` 注册 `NoopMessageSendService`（`send` 返回 `status = SKIPPED`、空 `items`；`sendAsync` 返回已完成 `Future`；`sendAfterCommit` 静默跳过）；
   - `ExtMessageAutoConfiguration` 声明 `@AutoConfiguration(beforeName = "io.github.atengk.solid.common.autoconfigure.MessageCommonAutoConfiguration")`，确保启用态优先注册真实实现 Bean。

### 2.2 `ateng-solid-system-api` 受权内部联系地址解析契约

为严格守住 `ADR-0011` 中 `RecipientUserDTO`（零手机号/邮箱）的最小权限契约，同时支撑服务端按内部 `userId` 定向发送短信或邮件：

1. **契约 DTO 与接口方法（`ateng-solid-system-api`）**：
   ```java
   package io.github.atengk.solid.system.api.dto;

   /**
    * 内部后台消息投递专用的用户联系地址解析结果（严禁透传至前端管理列表或序列化输出明文）。
    */
   public record UserContactAddressDTO(
           Long userId,
           String username,
           String nickname,
           String phone,
           String email
   ) implements Serializable {

       @Override
       public String toString() {
           return "UserContactAddressDTO[userId=" + userId
                   + ", username=" + username
                   + ", hasPhone=" + (phone != null && !phone.isBlank())
                   + ", hasEmail=" + (email != null && !email.isBlank()) + "]";
       }
   }
   ```
   - 在 [`RemoteUserService`](../../ateng-solid-server/ateng-solid-system-api/src/main/java/io/github/atengk/solid/system/api/service/RemoteUserService.java) 新增方法：
     ```java
     /**
      * 按租户与用户主键批量查询正常在职用户的内存真明文联系地址（仅限服务端后台投递消费，单次最多 100 人）。
      *
      * @param tenantId 显式定界的租户主键，不可为 {@code null}
      * @param userIds  去重前的目标用户主键列表（空列表直接返回空集合；去重后超过 100 条抛出 CommonBizResultCode.PARAM_INVALID（100001））
      * @return 命中且处于启用未删除状态的联系地址列表；无匹配时保底返回空集合
      */
     List<UserContactAddressDTO> listContactAddresses(Long tenantId, List<Long> userIds);
     ```
2. **`system` 实现与 `cloud-system` Dubbo 门面**：
   - `RemoteUserServiceImpl` 锁定 `TenantContextHolder.runWithTenant(tenantId, ...)` + 显式 `.eq(SysUser::getTenantId, tenantId)`、`.eq(SysUser::getDeleted, 0)`、`.eq(SysUser::getStatus, 0)`，对 `userIds` 去重保序且校验 `size() <= 100`（超限抛出 `CommonBizResultCode.PARAM_INVALID` `100001`），查询列仅投影 `id / username / nickname / phone / email`，其中 `phone` 与 `email` 经 `ContactFieldCrypto` 在内存解密；
   - [`RemoteUserDubboFacade`](../../ateng-solid-server/ateng-solid-cloud/ateng-solid-cloud-system/src/main/java/io/github/atengk/solid/cloud/system/facade/RemoteUserDubboFacade.java) 按 1:1 规则透明委托；
   - **严禁前端选人接口调此方法**：`ext-message` 提供给前端选人下拉的 `GET /admin/ext/message/recipient-users` 仅委派既有 [`RemoteRecipientService#listActiveUserOptions`](../../ateng-solid-server/ateng-solid-system-api/src/main/java/io/github/atengk/solid/system/api/service/RemoteRecipientService.java#L41)（无手机号、无邮箱）。

### 2.3 操作日志脱敏与 ArchUnit 守卫

1. **`operate-log.default-exclude-params`**：在 `bootstrap/src/main/resources/application.yml`、`cloud-system/src/main/resources/application.yml` 与 `deploy/nacos/ateng-solid-cloud-system.yaml` 同步追加 **`secretConfig`**、**`webhookUrl`**、**`accessKeySecret`**、**`smtpPassword`**、**`receivers`**、**`variables`**、**`testReceiver`**。
2. **`ArchitectureGuardTest`**：维持规则 13/16/18 零削弱（`/admin/ext/message/**` 全量控制器均须带 `@SaCheckLogin` / `@SaCheckPermission`，零 `@Anonymous` 端点；`ext.message` 仅允许依赖 `common`、`system-api` 与底座 Starter）。

---

## 3. `ateng-boot-{sms,mail}` 解耦与 `ext-auth-otp` / `ext-message` 多壳共存设计

### 3.1 Maven 依赖上收与共享围栏拆分

1. **扩展模块改为可选编译依赖**：
   - 在 [`ateng-solid-ext-auth-otp/pom.xml`](../../ateng-solid-server/ateng-solid-ext-auth-otp/pom.xml) 与新建 `ateng-solid-ext-message/pom.xml` 中，均将 `io.github.atengk:ateng-boot-sms` 与 `io.github.atengk:ateng-boot-mail` 声明为 `<optional>true</optional>`；
   - `io.github.atengk:ateng-boot-notification` 作为 `ext-message` 独占基础设施，直接声明在 `ateng-solid-ext-message/pom.xml`（不设 `<optional>`）。
2. **宿主 POM 上收共享依赖围栏**：
   - 在 `ateng-solid-bootstrap/pom.xml`、`ateng-solid-cloud/ateng-solid-cloud-auth/pom.xml` 与 `ateng-solid-cloud/ateng-solid-cloud-system/pom.xml` 中，统一新增共享围栏块：
     ```xml
     <!-- === EXT:SMS_MAIL_SHARED_DEP:START === -->
     <dependency>
         <groupId>io.github.atengk</groupId>
         <artifactId>ateng-boot-sms</artifactId>
     </dependency>
     <dependency>
         <groupId>io.github.atengk</groupId>
         <artifactId>ateng-boot-mail</artifactId>
     </dependency>
     <!-- === EXT:SMS_MAIL_SHARED_DEP:END === -->
     ```

### 3.2 YAML 围栏拆分与双扩展幂等布尔 OR 推导

1. **剥离硬编码 `ateng.boot.sms.enabled` 与拆出共享配置围栏**：
   - 在 `bootstrap/src/main/resources/application.yml`、`cloud-auth/src/main/resources/application.yml` 与 `deploy/nacos/ateng-solid-cloud-auth.yaml` 中：
     - 从 `EXT:AUTH_OTP_CFG` 中移除写死的 `ateng.boot.sms.enabled: ${SOLID_SMS_ENABLED:false}`（避免 YAML 高优先级 PropertySource 覆写 `EnvironmentPostProcessor` 推导结果），`EXT:AUTH_OTP_CFG` 仅保留 `ateng.solid.ext.auth-otp.*`；
     - 新增共享注释说明围栏 `# === EXT:SMS_MAIL_SHARED_CFG:START/END ===`（标注 `ateng.boot.sms.enabled` 与 `ateng.boot.mail.enabled` 由 `ExtAuthOtp` / `ExtMessage` `EnvironmentPostProcessor` 协同自动推导，同时完全兼容显式 `SOLID_SMS_ENABLED=true` 与显式 YAML 配置）；
     - `cloud-system/src/main/resources/application.yml`、`deploy/nacos/ateng-solid-cloud-system.yaml` 与 `application-local.example.yml` / `application-cloud-local.example.yml` 对齐追加 `EXT:SMS_MAIL_SHARED_CFG` 与 `EXT:MESSAGE_CFG` 围栏（其中 `ateng.solid.ext.message.*` **严禁写入 `ateng-solid-common.yaml` 或 `ateng-solid-cloud-auth.yaml`**）。
2. **双扩展各自独立幂等 `EnvironmentPostProcessor`（零互锁、保兼容）**：
   - 在 `ext-auth-otp`（`ExtAuthOtpEnvironmentPostProcessor`，`ORDER = Ordered.LOWEST_PRECEDENCE - 20`）与 `ext-message`（`ExtMessageEnvironmentPostProcessor`，`ORDER = Ordered.LOWEST_PRECEDENCE - 19`）各自实现 `EnvironmentPostProcessor`（均注册于各自 `META-INF/spring.factories`、纯字符串读取配置键、零对方扩展编译依赖），共享低优先级属性源 **`"atengSolidSharedMessagingDefaults"`**：
   - 每次执行先从 `MutablePropertySources` 移除旧 `"atengSolidSharedMessagingDefaults"`，再幂等重算后调用 `addLast(...)`：
     ```text
     otpSmsOn   = (isTrue("ateng.solid.ext.auth-otp.enabled") && isTrue("ateng.solid.ext.auth-otp.sms.enabled"))
                  || isTrue("SOLID_SMS_ENABLED")
     otpMailOn  = isTrue("ateng.solid.ext.auth-otp.enabled") && isTrue("ateng.solid.ext.auth-otp.email.enabled")
     msgOn      = isTrue("ateng.solid.ext.message.enabled")
     hasStaticMail = hasNonBlankText("ateng.boot.mail.host") || hasNonBlankText("spring.mail.host") || hasAnyKeyPrefix("ateng.boot.mail.accounts.")

     ateng.boot.sms.enabled          = otpSmsOn || msgOn
     ateng.boot.mail.enabled         = otpMailOn || msgOn || hasStaticMail
     ateng.boot.notification.enabled = msgOn
     ```
   - 当 `msgOn == true` 时，同步向 `"atengSolidSharedMessagingDefaults"` 注入低优先级安全兜底默认值（不覆盖显式更高优先级 YAML/环境变量）：
     - `ateng.boot.observability.health.sms.ignore-when-empty = true`（`B61`：避免纯 DB 模式无静态渠道导致 `/actuator/health` 报 `UNKNOWN`）；
     - `ateng.boot.observability.health.mail.ignore-when-empty = true`（`B61`）；
     - 若检测到未显式设定 `ateng.boot.sms.default-channel` 且不存在静态 `ateng.boot.sms.channels.*`，注入 `ateng.boot.sms.default-channel = load-balance`（配合 `B59` 放行纯 DB `SmsChannelProvider` 启动，不破坏与静态 `channels.aliyun` 共存的 `bootstrap` 场景）；
     - 若检测到 `spring.data.redis.host` 或 `spring.data.redis.url` 非空，注入 `ateng.boot.notification.rate-limit.distributed = true`（防多副本击穿企微/钉钉 `20条/分` 上限）。
   - **多壳六态推导真值表**：

| 宿主壳 / 场景 | `auth-otp` 开关（含 `SOLID_SMS_ENABLED`） | `ext.message.enabled` | `sms.enabled` | `mail.enabled` | `notification.enabled` | 运行态表现 |
| :--- | :---: | :---: | :---: | :---: | :---: | :--- |
| **`bootstrap` 全关** | 关 | `false` | `false` | `false`（无静态） | `false` | 0 发信池/调度器、`prod` 零阻断 |
| **`bootstrap` 仅开 OTP 短信** | 开 (`sms=true` 或 `SOLID_SMS_ENABLED=true`) | `false` | `true` | 视 `otp.email` | `false` | 仅 OTP 消费静态 YAML，不启动企微线程池 |
| **`bootstrap` 仅开 `ext-message`** | 关 | `true` | `true` | `true` | `true` | 放行纯 DB 动态渠道，`health` 返回 `UP (dynamic-only)` |
| **`bootstrap` 双开共存** | 开 | `true` | `true` | `true` | `true` | `extmsg:` 前缀隔离动态库表渠道与 OTP 静态渠道 |
| **`cloud-auth`** | 由 `auth-otp` 与 `SOLID_SMS_ENABLED` 决定 | 无该扩展 (`false`) | 仅随 `auth-otp` | 仅随 `auth-otp` | 无该组件 | 彻底免受 `cloud-system` 消息中心开关影响 |
| **`cloud-system`** | 无该扩展 (`false`) | 随 `message.enabled` | `message.enabled` | `message.enabled` | `message.enabled` | 零 `cloud-auth` 互锁、零静态 YAML 渠道 |

### 3.3 `ext-auth-otp` 存量测试最小适配与动静命名空间物理隔离

1. **既有测试契约同步微调**：
   - 更新 [`CloudAuthExtAuthOtpIntegrationTest`](../../ateng-solid-server/ateng-solid-cloud/ateng-solid-cloud-auth/src/test/java/io/github/atengk/solid/cloud/auth/CloudAuthExtAuthOtpIntegrationTest.java#L223-L252) 与 [`ExtAuthOtpLifecycleAndApiIntegrationTest`](../../ateng-solid-server/ateng-solid-bootstrap/src/test/java/io/github/atengk/solid/ExtAuthOtpLifecycleAndApiIntegrationTest.java)：将“YAML 存在字面量 `ateng.boot.sms.enabled == '${SOLID_SMS_ENABLED:false}'`”的断言改为验证 `EXT:SMS_MAIL_SHARED_CFG` + `ExtAuthOtpEnvironmentPostProcessor` 推导真值（同时专门保留 `--SOLID_SMS_ENABLED=true` 向下兼容断言）。
2. **`extmsg:` 逻辑命名空间隔离铁律**：
   - `ext-message` 向底座注册表注册的 `SmsChannelProvider`、`MailAccountProvider` 与 `NotificationChannelProvider` **仅接受格式为 `extmsg:t{tenantId}:{channelCode}` 的逻辑渠道名**（对其余名称直接返回 `null` 让位）；
   - `ext-message` 所有发送路径均优先显式传递直连模型（`sendWithChannel` / `sendWithAccount` / `NotificationOperations#send(channel, msg)`）或按 **`extmsg:t{tenantId}:{channelCode}`** 寻址，**严禁读取或回退静态 YAML 渠道（如 `default` / `aliyun`）**；
   - 渠道变更/停用/删除或轮换凭据时，在本地事务 `afterCommit` 内使用完整逻辑名 `extmsg:t{tenantId}:{channelCode}` 发布底座原生 `SmsChannelEvictEvent`、`MailAccountEvictEvent` 与调用 `NotificationOperations#evictChannelCache`，100% 复用 `B58`、`B60` 与 `B45` 的 Redis Pub/Sub 集群热失效机制。

---

## 4. `ateng-solid-ext-message` 后端详细设计

### 4.1 模块坐标、依赖边界与 `SolidExtensionDescriptor`

| 维度 | 规范约定 |
| :--- | :--- |
| **Maven 模块与根包** | `ateng-solid-ext-message` · `io.github.atengk.solid.ext.message..` |
| **装配宿主** | 单体：`ateng-solid-bootstrap` · Cloud：**`ateng-solid-cloud-system`**（零 `cloud-auth` 切片、零新增 Dubbo Facade） |
| **允许向内依赖** | `ateng-solid-common`、`ateng-solid-system-api`（`RemoteTenantService`、`RemoteRecipientService`、`RemoteUserService`）、`ateng-boot-web`、`ateng-boot-mybatis-plus`、`ateng-boot-flyway`、`ateng-boot-satoken`（`@SaCheck*` / `LoginHelper`）、`ateng-boot-notification`、`ateng-boot-sms`（`<optional>true</optional>`）、`ateng-boot-mail`（`<optional>true</optional>`）、`ateng-boot-redis`（`<optional>true</optional>`） |
| **禁止依赖** | `ateng-solid-system`、`ateng-solid-auth`、`ateng-solid-security`、`ateng-solid-bootstrap`、`ateng-cloud-*`、Dubbo、Sentinel 及任何其他 `ateng-solid-ext-*` 扩展（受 `ArchitectureGuardTest` 规则 16/18 强制守护） |
| **`SolidExtensionDescriptor`** | 仅在 `ateng.solid.ext.message.enabled=true` 时注册 Bean：<br>- `getExtensionId()`：`"message"`<br>- `exposeBeforeLogin()`：`false`（登录前零暴露）<br>- `isMonolithOnlyForFrontend()`：`false`<br>- **`isTenantPackageGated()`：`true`**（受多租户套餐菜单权限管控） |

---

### 4.2 双库 Flyway DDL（MySQL 8.x & PostgreSQL 15+/18）与 `57000 ~ 57005` 种子

#### 4.2.1 `FlywayModuleRegistration` 与实体映射规则

- **Flyway 注册**（`ExtMessageAutoConfiguration`，受 `@ConditionalOnProperty(prefix = "ateng.solid.ext.message", name = "enabled", havingValue = "true")` 守卫）：
  - `moduleName`: `ExtensionFlywayConventions.moduleName("message")`（`ext_message`）
  - `locations`: `ExtensionFlywayConventions.migrationLocation("message")`（`classpath:db/migration/ext_message/{vendor}`）
  - `table`: `ExtensionFlywayConventions.historyTableName("message")`（`flyway_schema_history_ext_message`，底座自动免租户）
  - `baselineOnMigrate(true)`、`baselineVersion("0")`、`order = ExtensionFlywayConventions.DEFAULT_MODULE_ORDER + 70`（`170`）
- **Entity 基类与安全约束**：
  - `ExtMessageChannel extends BaseFullEntity implements TenantAware<Long>`：标注 `@TableName(value = "ext_message_channel", autoResultMap = true)` 与 `@ToString(callSuper = true, exclude = {"secretConfigJson"})`；`secretConfigJson` 列标注 **`@FieldEncrypt(failOnDecryptError = true)`** 与 **`@TableField(typeHandler = StrictEncryptTypeHandler.class)`**；`status`、`isDefault`、`platformShared` 映射 `Integer`（`0`/`1`），VO/DTO 映射规范枚举/布尔；
  - `ExtMessageTemplate extends BaseFullEntity implements TenantAware<Long>`：标注 `@TableName("ext_message_template")`；`status`、`platformShared`、`allowMentionAll` 映射 `Integer`（`0`/`1`）；
  - `ExtMessageLog extends BaseIdEntity implements TenantAware<Long>`（无软删、`update_time` 仅内部管理重发解决状态，不设乐观锁以免阻塞日志高频写）：标注 `@TableName(value = "ext_message_log", autoResultMap = true)` 与 `@ToString(callSuper = true, exclude = {"receiverEncrypted", "resendPayloadJson"})`；`receiverEncrypted` 与 `resendPayloadJson` 均标注 **`@FieldEncrypt(failOnDecryptError = true)`** + **`@TableField(typeHandler = StrictEncryptTypeHandler.class)`**，且**严禁映射到任何前端/API VO 或日志文本**；
  - **3 张表全部受行级多租户插件隔离，严禁注册至 `TenantIgnoreTableProvider`**；平台兜底回源与后台 `03:45` 物理清理受控执行 `TenantContextHolder.runWithoutTenant(...)`（且非 `0` 租户兜底校验 `RemoteTenantService#isTenantAvailable`）。

#### 4.2.2 MySQL 8.x (`classpath:db/migration/ext_message/mysql/V1.0.0__ext_message_init.sql`)

```sql
CREATE TABLE IF NOT EXISTS ext_message_channel (
    id                 BIGINT        NOT NULL COMMENT '主键ID（雪花ID）',
    tenant_id          BIGINT        NOT NULL DEFAULT 0 COMMENT '所属租户ID（0为平台默认租户）',
    channel_name       VARCHAR(120)  NOT NULL COMMENT '渠道显示名称',
    channel_code       VARCHAR(64)   NOT NULL COMMENT '渠道唯一编码（租户内唯一，创建后不可变）',
    channel_type       VARCHAR(32)   NOT NULL COMMENT '通道类型（WECOM / DINGTALK / FEISHU / SMS / EMAIL）',
    provider_code      VARCHAR(64)   NULL COMMENT '细分厂商编码（如 aliyun / tencent / smtp 等，群机器人与通道同名）',
    public_config_json TEXT          NOT NULL COMMENT '非敏感公开配置JSON（主机/端口/签名/发件人/频控/日配额等）',
    secret_config_json TEXT          NOT NULL COMMENT '严格加密敏感凭据JSON（Webhook URL/Secret/AKSecret/SMTP口令等，v1:密文）',
    is_default         TINYINT       NOT NULL DEFAULT 0 COMMENT '是否租户内该通道默认渠道（0否 1是，同租户同类型互斥唯一）',
    platform_shared    TINYINT       NOT NULL DEFAULT 0 COMMENT '是否允许作为平台共享兜底渠道（0否 1是；仅tenant_id=0的SMS/EMAIL允许设为1）',
    status             TINYINT       NOT NULL DEFAULT 0 COMMENT '状态（0正常 1停用）',
    remark             VARCHAR(500)  NULL COMMENT '备注说明',
    version            INT           NOT NULL DEFAULT 0 COMMENT '乐观锁版本号',
    create_by          VARCHAR(64)   NOT NULL DEFAULT 'SYSTEM' COMMENT '创建人',
    create_time        DATETIME      NOT NULL COMMENT '创建时间',
    update_by          VARCHAR(64)   NOT NULL DEFAULT 'SYSTEM' COMMENT '更新人',
    update_time        DATETIME      NOT NULL COMMENT '更新时间',
    deleted            BIGINT        NOT NULL DEFAULT 0 COMMENT '逻辑删除标识（0未删除，删除后回填主键ID）',
    PRIMARY KEY (id),
    UNIQUE KEY uk_ext_msg_ch_code_deleted (tenant_id, channel_code, deleted),
    KEY idx_ext_msg_ch_tenant_type (tenant_id, channel_type, status, is_default)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='消息中心多通道渠道配置表';

CREATE TABLE IF NOT EXISTS ext_message_template (
    id                   BIGINT        NOT NULL COMMENT '主键ID（雪花ID）',
    tenant_id            BIGINT        NOT NULL DEFAULT 0 COMMENT '所属租户ID（0为平台默认租户）',
    template_name        VARCHAR(120)  NOT NULL COMMENT '模板显示名称',
    template_code        VARCHAR(64)   NOT NULL COMMENT '模板唯一编码（租户内唯一，创建后不可变）',
    channel_type         VARCHAR(32)   NOT NULL COMMENT '适用通道类型（WECOM / DINGTALK / FEISHU / SMS / EMAIL）',
    channel_id           BIGINT        NULL COMMENT '可选绑定的默认渠道ID（可空；强校验同租户与同通道类型）',
    content_type         VARCHAR(32)   NOT NULL COMMENT '正文体裁（TEXT / MARKDOWN / CARD / HTML）',
    provider_template_id VARCHAR(128)  NULL COMMENT '云短信厂商审核模板ID（SMS通道可用）',
    title_template       VARCHAR(255)  NULL COMMENT '标题/邮件主题/卡片标题模板（支持扁平${var}）',
    content_template     MEDIUMTEXT    NOT NULL COMMENT '正文/预览内容模板（仅支持扁平${var}）',
    variable_schema_json TEXT          NULL COMMENT '声明变量Schema JSON数组（定义key/label/exampleValue/defaultValue/required）',
    card_config_json     TEXT          NULL COMMENT '交互卡片扩展结构JSON（headerColor/btnOrientation/按钮列表等）',
    allow_mention_all    TINYINT       NOT NULL DEFAULT 0 COMMENT '群机器人是否允许显式@所有人（0禁止 1允许）',
    platform_shared      TINYINT       NOT NULL DEFAULT 0 COMMENT '是否允许作为平台共享兜底模板（0否 1是；仅tenant_id=0的SMS/EMAIL允许设为1）',
    status               TINYINT       NOT NULL DEFAULT 0 COMMENT '状态（0正常 1停用）',
    remark               VARCHAR(500)  NULL COMMENT '备注说明',
    version              INT           NOT NULL DEFAULT 0 COMMENT '乐观锁版本号',
    create_by            VARCHAR(64)   NOT NULL DEFAULT 'SYSTEM' COMMENT '创建人',
    create_time          DATETIME      NOT NULL COMMENT '创建时间',
    update_by            VARCHAR(64)   NOT NULL DEFAULT 'SYSTEM' COMMENT '更新人',
    update_time          DATETIME      NOT NULL COMMENT '更新时间',
    deleted              BIGINT        NOT NULL DEFAULT 0 COMMENT '逻辑删除标识（0未删除，删除后回填主键ID）',
    PRIMARY KEY (id),
    UNIQUE KEY uk_ext_msg_tpl_code_deleted (tenant_id, template_code, deleted),
    KEY idx_ext_msg_tpl_tenant_type (tenant_id, channel_type, status),
    KEY idx_ext_msg_tpl_channel (tenant_id, channel_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='消息中心模板中心表';

CREATE TABLE IF NOT EXISTS ext_message_log (
    id                  BIGINT        NOT NULL COMMENT '主键ID（雪花ID）',
    tenant_id           BIGINT        NOT NULL DEFAULT 0 COMMENT '发起租户ID（平台共享兜底发信亦记入发起租户）',
    batch_id            VARCHAR(64)   NOT NULL COMMENT '同批次共享发送批次号',
    root_log_id         BIGINT        NOT NULL COMMENT '重发链根日志ID（首发送时等于自身id）',
    retry_from_log_id   BIGINT        NULL COMMENT '本次重发直接来源的上一条失败日志ID',
    channel_id          BIGINT        NULL COMMENT '实际投递渠道ID（解析失败时可空）',
    channel_code        VARCHAR(64)   NULL COMMENT '实际投递渠道编码冗余',
    channel_tenant_id   BIGINT        NULL COMMENT '实际渠道所属租户ID（自有等于tenant_id，平台兜底为0）',
    channel_type        VARCHAR(32)   NOT NULL COMMENT '通道类型',
    template_id         BIGINT        NULL COMMENT '使用模板ID',
    template_code       VARCHAR(64)   NULL COMMENT '使用模板编码冗余',
    receiver_type       VARCHAR(32)   NOT NULL COMMENT '目标类型（PHONE / EMAIL / USER_ID / ROBOT）',
    receiver_user_id    BIGINT        NULL COMMENT '解析自系统内部用户时的用户ID',
    receiver_masked     VARCHAR(128)  NOT NULL COMMENT '脱敏收件人展示串（如 138****1234 / a***@example.com / 群名称）',
    receiver_encrypted  VARCHAR(512)  NULL COMMENT '加密存储的真实目标地址（仅非测试失败可重发行落库，永不出库至VO）',
    rendered_subject    VARCHAR(255)  NULL COMMENT '渲染后标题或邮件主题摘要',
    rendered_snippet    VARCHAR(4096) NULL COMMENT '脱敏/安全清洗后的渲染正文截断摘要（<=4096字符）',
    resend_payload_json TEXT          NULL COMMENT '严格加密的重发上下文JSON（仅is_test=0且可重发FAILED行落库，<=64KB）',
    status              VARCHAR(32)   NOT NULL COMMENT '发送状态（SUCCESS / FAILED）',
    error_code          VARCHAR(64)   NULL COMMENT '失败错误码',
    error_message       VARCHAR(500)  NULL COMMENT '脱敏失败原因摘要',
    provider_msg_id     VARCHAR(128)  NULL COMMENT '第三方网关返回消息回执ID',
    duration_ms         BIGINT        NOT NULL DEFAULT 0 COMMENT '外部投递耗时（毫秒）',
    is_test             TINYINT       NOT NULL DEFAULT 0 COMMENT '是否管理台试发或连通性测试（0正式 1测试；测试行禁止重发）',
    retryable           TINYINT       NOT NULL DEFAULT 0 COMMENT '是否具备重发资格（0否 1是）',
    retry_count         INT           NOT NULL DEFAULT 0 COMMENT '根记录累计已发起重发次数（上限3）',
    retry_resolved      TINYINT       NOT NULL DEFAULT 0 COMMENT '重发链是否已由后续重发成功闭环（0未闭环 1已闭环禁止再重发）',
    biz_type            VARCHAR(64)   NULL COMMENT '调用方业务类型标签',
    biz_id              VARCHAR(64)   NULL COMMENT '调用方业务单据ID',
    trace_id            VARCHAR(64)   NULL COMMENT '链路追踪ID',
    create_by           VARCHAR(64)   NOT NULL DEFAULT 'SYSTEM' COMMENT '触发人或系统账号',
    create_time         DATETIME      NOT NULL COMMENT '记录创建时间',
    update_time         DATETIME      NOT NULL COMMENT '记录更新时间',
    PRIMARY KEY (id),
    KEY idx_ext_msg_log_tenant_time (tenant_id, create_time),
    KEY idx_ext_msg_log_batch (tenant_id, batch_id),
    KEY idx_ext_msg_log_root (tenant_id, root_log_id),
    KEY idx_ext_msg_log_status (tenant_id, status, channel_type, create_time),
    KEY idx_ext_msg_log_create_time (create_time)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='消息中心单目标发送台账与不可变重发表';

-- ----------------------------------------------------------------------------
-- ext-message 确定性菜单与按钮权限种子（57000 ~ 57005，挂于 2000 基础配置目录，platform_only=0）
-- ----------------------------------------------------------------------------

INSERT INTO sys_menu (
    id, parent_id, menu_type, title, name, path, component, redirect, perms, icon,
    sort, visible, status, keep_alive, is_external, platform_only,
    create_by, create_time, update_by, update_time, deleted
)
SELECT 57000, 2000, 'C', '消息中心', 'ExtMessage', '/ext/message', 'ext/message/index', NULL, NULL, 'Message',
       8, 0, 0, 1, 0, 0,
       'SYSTEM', '2026-01-01 00:00:00', 'SYSTEM', '2026-01-01 00:00:00', 0
FROM (SELECT 1 AS seed_anchor) t
WHERE NOT EXISTS (SELECT 1 FROM sys_menu WHERE id = 57000);

INSERT INTO sys_menu (
    id, parent_id, menu_type, title, name, path, component, redirect, perms, icon,
    sort, visible, status, keep_alive, is_external, platform_only,
    create_by, create_time, update_by, update_time, deleted
)
SELECT 57001, 57000, 'F', '消息中心查询', NULL, NULL, NULL, NULL, 'ext:message:list', NULL,
       1, 0, 0, 0, 0, 0,
       'SYSTEM', '2026-01-01 00:00:00', 'SYSTEM', '2026-01-01 00:00:00', 0
FROM (SELECT 1 AS seed_anchor) t
WHERE NOT EXISTS (SELECT 1 FROM sys_menu WHERE id = 57001);

INSERT INTO sys_menu (
    id, parent_id, menu_type, title, name, path, component, redirect, perms, icon,
    sort, visible, status, keep_alive, is_external, platform_only,
    create_by, create_time, update_by, update_time, deleted
)
SELECT 57002, 57000, 'F', '渠道配置管理', NULL, NULL, NULL, NULL, 'ext:message:channel', NULL,
       2, 0, 0, 0, 0, 0,
       'SYSTEM', '2026-01-01 00:00:00', 'SYSTEM', '2026-01-01 00:00:00', 0
FROM (SELECT 1 AS seed_anchor) t
WHERE NOT EXISTS (SELECT 1 FROM sys_menu WHERE id = 57002);

INSERT INTO sys_menu (
    id, parent_id, menu_type, title, name, path, component, redirect, perms, icon,
    sort, visible, status, keep_alive, is_external, platform_only,
    create_by, create_time, update_by, update_time, deleted
)
SELECT 57003, 57000, 'F', '消息模板管理', NULL, NULL, NULL, NULL, 'ext:message:template', NULL,
       3, 0, 0, 0, 0, 0,
       'SYSTEM', '2026-01-01 00:00:00', 'SYSTEM', '2026-01-01 00:00:00', 0
FROM (SELECT 1 AS seed_anchor) t
WHERE NOT EXISTS (SELECT 1 FROM sys_menu WHERE id = 57003);

INSERT INTO sys_menu (
    id, parent_id, menu_type, title, name, path, component, redirect, perms, icon,
    sort, visible, status, keep_alive, is_external, platform_only,
    create_by, create_time, update_by, update_time, deleted
)
SELECT 57004, 57000, 'F', '消息发送与重发', NULL, NULL, NULL, NULL, 'ext:message:send', NULL,
       4, 0, 0, 0, 0, 0,
       'SYSTEM', '2026-01-01 00:00:00', 'SYSTEM', '2026-01-01 00:00:00', 0
FROM (SELECT 1 AS seed_anchor) t
WHERE NOT EXISTS (SELECT 1 FROM sys_menu WHERE id = 57004);

INSERT INTO sys_menu (
    id, parent_id, menu_type, title, name, path, component, redirect, perms, icon,
    sort, visible, status, keep_alive, is_external, platform_only,
    create_by, create_time, update_by, update_time, deleted
)
SELECT 57005, 57000, 'F', '发送记录查询', NULL, NULL, NULL, NULL, 'ext:message:log', NULL,
       5, 0, 0, 0, 0, 0,
       'SYSTEM', '2026-01-01 00:00:00', 'SYSTEM', '2026-01-01 00:00:00', 0
FROM (SELECT 1 AS seed_anchor) t
WHERE NOT EXISTS (SELECT 1 FROM sys_menu WHERE id = 57005);
```

> **零假凭据种子铁律**：`V1.0.0__ext_message_init.sql` 严禁插入任何含测试密钥、Mock Webhook URL 或占位邮箱密码的 `ext_message_channel` / `ext_message_template` 数据。

#### 4.2.3 PostgreSQL 15+/18 (`classpath:db/migration/ext_message/postgresql/V1.0.0__ext_message_init.sql`)

与 MySQL 1:1 严格对称（同步兼容 H2 `MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE`）：
- `MEDIUMTEXT` 替换为 `TEXT`、`DATETIME` 替换为 `TIMESTAMP`、`TINYINT` 替换为 `SMALLINT`、移除 `ENGINE`/`CHARSET`/行内 `COMMENT`；
- 独立使用 `CREATE UNIQUE INDEX IF NOT EXISTS uk_ext_msg_ch_code_deleted ON ext_message_channel (tenant_id, channel_code, deleted);`、`CREATE UNIQUE INDEX IF NOT EXISTS uk_ext_msg_tpl_code_deleted ON ext_message_template (tenant_id, template_code, deleted);` 与所有 `CREATE INDEX IF NOT EXISTS idx_ext_msg_*` 普通索引；
- 使用 `COMMENT ON TABLE` 与 `COMMENT ON COLUMN` 完整保留注释；
- 使用 `'2026-01-01 00:00:00'`（或 `CURRENT_TIMESTAMP`）幂等插入 `57000 ~ 57005`。

---

### 4.3 异构渠道配置、模板体裁与防注入变量 Schema 契约

#### 4.3.1 五类渠道双列 JSON 字段契约（`public_config_json` vs `secret_config_json`）

| 通道类型 | `public_config_json`（明文公开配置） | `secret_config_json`（`@FieldEncrypt` + `StrictEncryptTypeHandler` 加密，永不回传明文） |
| :--- | :--- | :--- |
| **`WECOM`** | `permitsPerMinute?`（整数，如 `20`）、`burstPermitsPerSecond?`、`connectTimeoutMs?`、`readTimeoutMs?` | `webhookUrl`（必填，含 `key=` 鉴权参数；企微底层置空 `secret`） |
| **`DINGTALK`** | `permitsPerMinute?`（整数，如 `20`）、`burstPermitsPerSecond?`、`connectTimeoutMs?`、`readTimeoutMs?` | `webhookUrl`（必填，含 `access_token=`）、`webhookSecret?`（可选加签 `SEC...`） |
| **`FEISHU`** | `permitsPerMinute?`（整数，如 `100`）、`burstPermitsPerSecond?`、`connectTimeoutMs?`、`readTimeoutMs?` | `webhookUrl`（必填）、`webhookSecret?`（可选签名校验密钥） |
| **`SMS`** | `supplier`（必填，映射 `SmsSupplier` 非 `MOCK` 厂商或 `CUSTOM`）、`providerCode?`、`accessKeyId?`、`signName`（默认签名）、`signId?`、`extCode?`、`appId?`、`region?`、`endpoint?`、`defaultTemplateId?`、`statusCallback?`、`dailyQuota?`（`0` 继承全局默认上限） | `accessKeySecret`（除无密钥自定义驱动外必填） |
| **`EMAIL`** | `host`（必填）、`port`（必填 `1~65535`）、`username?`、`authMode`（`AUTO`/`PASSWORD`/`XOAUTH2`/`NONE`）、`protocol`（默认 `smtp`）、`ssl`（默认 `true`）、`starttls`（默认 `false`）、`sslTrust?`、`defaultFrom`（发件邮箱）、`defaultFromName?`（发件昵称）、`archiveBcc?` | `password?`（SMTP 授权码或口令）、`accessToken?`（`XOAUTH2` 访问令牌） |

- **详情脱敏回显与编辑态留空不改契约**：
  - 后端详情 VO `MessageChannelDetailVO` 返回 `publicConfig` 完整结构，同时返回只读 `secretStatus: { webhookUrlConfigured: boolean, webhookUrlMasked?: string, webhookSecretConfigured: boolean, accessKeySecretConfigured: boolean, passwordConfigured: boolean, accessTokenConfigured: boolean }`（**绝对不包含明文秘钥与完整 Webhook Token**）；
  - 更新渠道时，`secretConfig` 中传入 `null` 或空白串 `""` 的字段保留数据库既有密文不变，传入非空白新值则覆写加密并清理该渠道缓存；前端在编辑态支持专门的“清除可选密钥”标记（如置空 `webhookSecret`）。

#### 4.3.2 通道 × 体裁合法组合与 `TemplateRenderUtil` 安全映射

| 通道类型 | 允许的 `content_type` | `title_template` 语义与转义 | `content_template` 语义与 `B53` 转义模式 |
| :--- | :--- | :--- | :--- |
| **`SMS`** | 仅 `TEXT` | 留空或仅作备注；正式发信透传 `provider_template_id` + 清洗后变量 | `ChannelEscapeMode.SMS`（剥离控制换行、`【】` ➔ `（）`、`[]` ➔ `()`）；`variable_schema_json` 按声明顺序生成 `SmsChannel#templateParamOrders` 对齐位置参数厂商 |
| **`EMAIL`** | `TEXT`、`HTML` | 必填，作为邮件主题；强制 `ChannelEscapeMode.EMAIL_HEADER` + `rejectEmailHeaderCrlf = true` 阻断 CRLF 注入 | `TEXT` 走 `PLAIN_TEXT`；`HTML` 走 `ChannelEscapeMode.HTML` 实体转义防 XSS；管理端预览 HTML 强制走 `<iframe sandbox="">` |
| **`WECOM` / `DINGTALK` / `FEISHU`** | `TEXT`、`MARKDOWN`、`CARD` | `TEXT` 留空；`MARKDOWN` 可选首行标题；`CARD` 必填主标题 | `TEXT` 走 `PLAIN_TEXT`（加中和群提及防护）；`MARKDOWN` 与 `CARD` 正文走 `ChannelEscapeMode.MARKDOWN`（默认 `escapeMarkdownMentions = true` + `sanitizeMarkdownDangerousProtocols = true`）；`CARD` 空按钮时不填充厂商官网伪链接 |

- **变量名交集正则与语法校验红线**：
  - 所有占位符仅允许 **`${varName}`**，变量名强制满足前后端（`TemplateRenderUtil` + `@atengk/core` `template`）交集规则 **`^[A-Za-z_][A-Za-z0-9_]*$`**（禁止 `.` 嵌套反射、禁止 `$!{...}` 裸输出、禁止 `-` 与数字开头）；
  - 保存模板时服务端调用 `TemplateRenderUtil.extractVariables` 扫描 `title_template`、`content_template` 与 `card_config_json` 内的文本与按钮 URL，要求**正文引用到的全部变量均已在 `variable_schema_json` 中显式声明**。
- **`variable_schema_json` & `card_config_json` 标准示例**：
  ```json
  // variable_schema_json
  [
    { "key": "orderNo", "label": "订单编号", "required": true, "defaultValue": "", "exampleValue": "SO20261213001" },
    { "key": "amount", "label": "金额", "required": true, "defaultValue": "0.00", "exampleValue": "199.00" }
  ]

  // card_config_json (contentType = "CARD" 时生效)
  {
    "headerColor": "BLUE",
    "btnOrientation": "VERTICAL",
    "singleActionText": "查看详情",
    "singleActionUrl": "https://ops.example.com/orders/${orderNo}",
    "buttons": []
  }
  ```

---

### 4.4 全量管理端 HTTP 端点契约（`/admin/ext/message/**`）

> 所有端点均挂载于管理端 `/admin/ext/message/**`，**零 `@Anonymous` 端点**，全部经过 `@SaCheckLogin`、`@SaCheckPermission`、`TenantAvailabilityInterceptor` 及多租户数据边界。

| 分组 | 端点 | 权限标识 | 核心契约与行为规则 |
| :--- | :--- | :--- | :--- |
| **渠道** | **`GET /admin/ext/message/channels/page`** | `ext:message:list` | 入参：`MessageChannelPageQuery`（`channelName?`, `channelCode?`, `channelType?`, `status?`）；出参：含 `secretStatus` 脱敏标记，零明文凭据 |
| **渠道** | **`GET /admin/ext/message/channels/options`** | `ext:message:list` | 入参：`channelType?`；返回当前租户所有启用渠道精简下拉选项（供模板与试发选择） |
| **渠道** | **`GET /admin/ext/message/channels/{id}`** | `ext:message:list` | 返回单渠道详情（`publicConfig` + `secretStatus` 脱敏摘要） |
| **渠道** | **`POST /admin/ext/message/channels`** | `ext:message:channel`<br>`@OperateLog` | 校验 `channelCode` 正则与租户内唯一、双列配置格式、群机器人禁 `platformShared=1` 及 SSRF/白名单校验；若 `isDefault=true` 事务互斥清除旧默认 |
| **渠道** | **`PUT /admin/ext/message/channels/{id}`** | `ext:message:channel`<br>`@OperateLog` | **`channelCode` 与 `channelType` 不可修改**；`secretConfig` 按字段“留空不改、填写覆写”；互斥维护 `isDefault`；`afterCommit` 发布对应底座 Evict 事件 |
| **渠道** | **`PUT /admin/ext/message/channels/{id}/status`** | `ext:message:channel`<br>`@OperateLog` | 启用/停用渠道；`afterCommit` 发布 Evict 事件集群驱逐 |
| **渠道** | **`DELETE /admin/ext/message/channels/{id}`** | `ext:message:channel`<br>`@OperateLog` | 若存在未删除模板绑定该 `channelId`，抛出 `118005` 阻断；否则逻辑删除并 `afterCommit` 驱逐缓存 |
| **渠道** | **`POST /admin/ext/message/channels/test`** | `ext:message:channel`<br>`@OperateLog` | 支持新建前直接传临时配置、或编辑态传 `channelId` 在后端合并已存解密密钥；按需校验收件人（`EMAIL` 可仅测 SMTP 连通或附带 `testReceiver` 发测试信；`SMS` 必填测试手机与模板参数；群机器人直发测试消息，禁用 `@all`）；统一记 `ext_message_log(is_test=1)` 并返回即时结果 |
| **模板** | **`GET /admin/ext/message/templates/page`** | `ext:message:list` | 入参：`MessageTemplatePageQuery`（`templateName?`, `templateCode?`, `channelType?`, `status?`） |
| **模板** | **`GET /admin/ext/message/templates/options`** | `ext:message:list` | 返回当前租户可用模板下拉选项（含 `variableSchema` 供发送抽屉动态生成表单） |
| **模板** | **`GET /admin/ext/message/templates/{id}`** | `ext:message:list` | 返回完整模板详情（含 `variableSchema`、`cardConfig`、`allowMentionAll`） |
| **模板** | **`POST /admin/ext/message/templates`** | `ext:message:template`<br>`@OperateLog` | 校验 `templateCode` 不可变唯一、通道×体裁组合、绑定 `channelId` 归属及同类型、提取占位符全在 `variableSchema` 声明且无 `.`/`$!{}`、禁非 `SMS`/`EMAIL` `platformShared=1` |
| **模板** | **`PUT /admin/ext/message/templates/{id}`** | `ext:message:template`<br>`@OperateLog` | **`templateCode` 与 `channelType` 不可修改**；若改 `SMS`/`EMAIL` 为 `platformShared=1` 时检查绑定渠道亦不冲突 |
| **模板** | **`PUT /admin/ext/message/templates/{id}/status`** | `ext:message:template`<br>`@OperateLog` | 启用/停用模板 |
| **模板** | **`DELETE /admin/ext/message/templates/{id}`** | `ext:message:template`<br>`@OperateLog` | 逻辑删除模板（不清除历史 `ext_message_log` 冗余记录） |
| **模板** | **`POST /admin/ext/message/templates/preview`** | `ext:message:list` | **唯一后端权威预览接口**：接收 `channelType`、`contentType`、`titleTemplate`、`contentTemplate`、`cardConfig`、`variableSchema` 与调试 `variables`（预览时对未传变量按 `exampleValue` > `defaultValue` > `KEEP` 回显并返回 `missingVariables: string[]`），执行真实 `TemplateRenderUtil` 分通道转义后返回 `{ renderedSubject, renderedContent, renderedCard, missingVariables }` |
| **发信** | **`GET /admin/ext/message/recipient-users`** | `ext:message:send` | 入参：`keyword?`, `limit?`（封顶 `50`）；仅委派 `RemoteRecipientService#listActiveUserOptions` 返回零 PII 选人选项（绝不返回手机/邮箱） |
| **发信** | **`POST /admin/ext/message/send`** | `ext:message:send`<br>`@OperateLog` | 管理台手动发送/试发入口：入参 `{ templateId / templateCode, channelId / channelCode?, receivers?, userIds?, variables?, isTest? }`；强制禁用 `@all` 当 `isTest=true`；复用核心发送引擎 |
| **台账** | **`GET /admin/ext/message/logs/page`** | `ext:message:log` | 入参：`MessageLogPageQuery`（`batchId?`, `channelType?`, `templateCode?`, `status?`, `isTest?`, `beginTime?`, `endTime?`）；仅返 `receiverMasked`、`renderedSubject`、`renderedSnippet`、`canResend`（严禁返 `receiverEncrypted`、`resendPayloadJson`） |
| **台账** | **`GET /admin/ext/message/logs/{id}`** | `ext:message:log` | 单条台账详情（含失败链 `rootLogId`/`retryFromLogId`/`retryCount`/`retryResolved`/`canResend` 及截断摘要，零 PII） |
| **台账** | **`POST /admin/ext/message/logs/{id}/resend`** | `ext:message:send`<br>`@OperateLog` | 人工不可变重发：校验 `isTest == 0 && status == 'FAILED' && retryable == 1`，对 `rootLogId` 执行 CAS 原子抢占（`retry_resolved = 0 AND retry_count < 3`）后解密真实目标与载荷以当前渠道配置重新投递并写入新日志行 |

---

### 4.5 核心引擎与状态机设计

#### 4.5.1 核心发送编排流（同步 / 异步 / `afterCommit` 同源收敛）

```mermaid
flowchart TD
    CMD["MessageSendService#send / 管理台 POST /send"] --> TPL["1. 解析启用模板<br/>(本租户优先; 仅受控时回落 platform_shared=1)"]
    TPL --> CH["2. 解析启用渠道<br/>(显式 channelCode > 模板绑定 > 租户默认 > 受控平台共享)"]
    CH --> GUARD_SMS{"3. 归属一致性校验<br/>SMS租户模板禁投平台共享渠道"}
    GUARD_SMS -- 通过 --> TGT["4. 解析并合并目标<br/>(显式目标去重 + RemoteUserService#listContactAddresses <= 100)"]
    TGT --> LOOP["5. 逐目标处理 (单目标单行台账)"]
    LOOP --> RND["6. TemplateRenderUtil.STRICT 渲染与分通道转义<br/>(校验 allow_mention_all / SSRF / 域名白名单 / SMS 日预算)"]
    RND --> SEND["7. 调用底层直发/extmsg:逻辑名<br/>(SmsTemplate / MailTemplate / NotificationOperations)"]
    SEND -- 成功 --> LOG_OK["落库 SUCCESS (receiver_encrypted & resend_payload_json = NULL)"]
    SEND -- 失败 --> LOG_FAIL["落库 FAILED<br/>(is_test=0 时加密存 receiver_encrypted & resend_payload_json)"]
```

#### 4.5.2 渠道路由与平台共享兜底守卫

1. **解析优先级**：`显式指定 channelCode/channelId` > `模板绑定 channel_id` > `发起租户同 channel_type 默认启用渠道 (is_default = 1)` > `平台共享兜底渠道`。
2. **平台共享兜底准入条件（必须同时满足 4 项）**：
   - 全局配置 `ateng.solid.ext.message.allow-platform-fallback == true`；
   - 发起租户 `tenantId != 0` 且在发起租户内未指定显式自有渠道、该类型下无自有启用渠道；
   - 通道类型为 **`SMS` 或 `EMAIL`**（**`WECOM` / `DINGTALK` / `FEISHU` 永久禁止回落平台渠道**）；
   - 平台租户（`tenant_id = 0`）存在对应类型且 `status = 0`、`platform_shared = 1`、`is_default = 1` 的唯一渠道。
3. **SMS 模板归属锁与配额/台账归属**：
   - 若解析出的渠道为 `SMS` 且 `channel.tenantId == 0`（平台共享渠道），而命中模板为业务租户自建模板（`template.tenantId != 0`），直接抛出 `118019` 阻断发送（避免用租户自建模板 ID 调平台云账号导致厂商报错）；此时必须使用同为 `tenant_id = 0 && platform_shared = 1` 的平台共享短信模板；
   - 无论走自有渠道还是平台共享渠道，`ext_message_log.tenant_id` 与 `DailyBudgetBreaker` 租户日配额始终记入**发起请求的业务租户 `tenantId`**，同时在日志记录 `channel_tenant_id` 便于审计溯源。

#### 4.5.3 群机器人出站 SSRF 硬防线、官方域名白名单与限流

1. **入库与投递前双重校验**：每次新建/修改/试发/发送群机器人（`WECOM` / `DINGTALK` / `FEISHU`）渠道时，强制校验 `webhookUrl`：
   - 仅允许 `https://`（仅非生产开启 `allow-private-webhook-in-non-prod=true` 时允许 `http://` 访问本地 Mock 服务）；
   - 默认启用 `webhook-host-whitelist-enabled=true`：校验 Host 精确命中内置官方白名单（`qyapi.weixin.qq.com`、`oapi.dingtalk.com`、`open.feishu.cn`、`open.larksuite.com`）或 `ateng.solid.ext.message.allowed-webhook-hosts` 显式配置列表；
   - 解析目标域名全部 DNS A/AAAA 记录，调用 `B53` **`NetUtil.isInternalOrReservedAddress(InetAddress)`**，发现回环、私网、Link-Local（`169.254.169.254`）、CGNAT、IPv6 ULA/Mapped IPv4 立即拦截抛出 `118007`（仅在非 `prod` Profile 且显式 `allow-private-webhook-in-non-prod=true` 时跳过本地内网地址阻断）。
2. **`@mention` 安全中和与授权**：
   - 通过 `TemplateRenderUtil` 默认开启 `escapeMarkdownMentions = true`，将用户输入变量值中自带的 `@xxx` 与 `<@all>` 中和（`@` 后插零宽空格 `\u200B`）；
   - 仅当命令显式传入结构化 `mentionMobiles` / `mentionUserIds` 时写入 `NotificationMessage#mention`；若 `mentionAll = true`，必须校验目标模板 `allow_mention_all == 1` 且非测试发送（`is_test == 0`），否则拒止或忽略。
3. **底座能力直调与分布式限流**：
   - 试发或直连调用 `B58` `NotificationOperations#send(NotificationChannel, NotificationMessage)`；启用 `ext-message` 且存在 Redis 时自动默认激活 `ateng.boot.notification.rate-limit.distributed=true` 保障多 Pod 共享 `20条/分` 限流桶。

#### 4.5.4 根行 CAS 不可变重发与 `03:45` ANSI 两步清理

```mermaid
stateDiagram-v2
    [*] --> FAILED_ROOT: 正式发送失败 (is_test=0, retryable=1, retry_count=0, retry_resolved=0)
    FAILED_ROOT --> CAS_ACQUIRED: 管理员发起重发\n原子更新 SET retry_count = retry_count + 1\nWHERE retry_resolved=0 AND retry_count < 3
    CAS_ACQUIRED --> RESEND_LOG_OK: 解密目标与载荷投递成功\n新增子行 (retry_from_log_id) & 根行置 retry_resolved=1
    CAS_ACQUIRED --> RESEND_LOG_FAIL: 投递再失败\n新增子行 (retry_from_log_id)
    RESEND_LOG_FAIL --> CAS_ACQUIRED: 未达 3 次且未闭环可继续重发
    RESEND_LOG_FAIL --> EXHAUSTED: retry_count == 3 终态不可重发
```

- **重发约束与存储控制**：
  - 仅在 `is_test == 0 && retryable == 1 && status == FAILED` 时加密落库 `receiver_encrypted` 与 `resend_payload_json`（体积上限 `64KB`），并按 `root_log_id` 锚定根日志；
  - 人工重发使用原渠道当前最新有效配置（若原渠道已删或停用则按通道报错提示先维护渠道，绝不强用已失效的旧凭据）；
  - 若目标最初解析自 `userId`，仍复用首次发信时加密封存的 `receiver_encrypted`（或按原 `userId` 重新拉取视情况不覆写历史目标，保证确定性重试语义；若原目标为停用用户缺失联系方式导致失败，则 `retryable = 0` 不开放重发）。
- **低峰清理调度（`MessageLogCleanupScheduler`）**：
  - 由 `ExtMessageAutoConfiguration` 内嵌 `@EnableScheduling` 配置类按开关激活，默认 Cron **`0 45 3 * * ?`**（每日 `03:45`）；
  - 使用 Redis `setIfAbsent("solid:ext:message:log-cleanup-lock", lockToken, 30m)` + Lua 比对释放抢占单副本执行；
  - 在 `TenantContextHolder.runWithoutTenant(...)` 内采用与 `ext-open-platform` 一致的 ANSI 两步法（`Page<>(1, 1000, false)` 查主键 + `deleteByIds`，单轮上限 `500` 批）物理清除早于 `now - logRetentionDays`（默认 `30` 天）的历史记录。

---

### 4.6 配置 Schema、`SolidExtMessageProperties` 与 `prod` Fail-Fast 守卫

#### 4.6.1 `SolidExtMessageProperties`（`ateng.solid.ext.message.*`）

| 配置路径 | 类型 | 默认值 | 说明与约束 |
| :--- | :--- | :--- | :--- |
| `ateng.solid.ext.message.enabled` | `boolean` | `false` | 扩展总开关（对应环境变量 `SOLID_EXT_MESSAGE_ENABLED`） |
| `ateng.solid.ext.message.allow-platform-fallback` | `boolean` | `false` | 是否允许无自有渠道租户回落平台（`tenant_id=0`）显式 `platform_shared=1` 的 `SMS`/`EMAIL` 渠道（`SOLID_EXT_MESSAGE_ALLOW_PLATFORM_FALLBACK`） |
| `ateng.solid.ext.message.max-receivers-per-batch` | `int` | `100` | 单次发送目标总人数/地址数硬上限（范围 `1 ~ 500`） |
| `ateng.solid.ext.message.max-resend-attempts` | `int` | `3` | 单条根失败记录最大人工重发次数上限 |
| `ateng.solid.ext.message.max-resend-payload-bytes` | `int` | `65536` | 加密重发上下文 `resend_payload_json` 最大字节数（`64KB`） |
| `ateng.solid.ext.message.rendered-snippet-max-chars` | `int` | `4096` | 日志列表展示正文截断摘要最大字符数 |
| `ateng.solid.ext.message.default-sms-daily-quota` | `long` | `0` | 租户/渠道短信默认每日发信配额上限（`0` 表示不额外封顶，以渠道 `dailyQuota` 或底座配置为准） |
| `ateng.solid.ext.message.webhook-host-whitelist-enabled` | `boolean` | `true` | 是否开启群机器人 Webhook 官方域名白名单校验 |
| `ateng.solid.ext.message.allowed-webhook-hosts` | `List<String>` | `[]` | 额外放行的企业私有化企微/钉钉/飞书域名白名单 |
| `ateng.solid.ext.message.allow-private-webhook-in-non-prod` | `boolean` | `false` | 仅非生产环境允许本地测试 Mock Webhook（允许 `http` 与回环地址）；`prod` 下设为 `true` 启动期直接阻断 |
| `ateng.solid.ext.message.log-retention-days` | `int` | `30` | 发送台账历史物理留存天数（范围 `1 ~ 3650`） |
| `ateng.solid.ext.message.log-cleanup-cron` | `String` | `"0 45 3 * * ?"` | 低峰清理 Cron 表达式 |

#### 4.6.2 `ExtMessageProdFailFastGuard`（`prod` 启动期强阻断）

当 `ateng.solid.ext.message.enabled=true` 且激活 `prod` / `production` / `prod-*` / `prod_*` Profile 时，`SmartInitializingSingleton` 执行以下 **4 项硬阻断**（任一违规直接抛出 `IllegalStateException` 中止启动）：
1. **Redis 分布式基建必填**：容器必须存在 `StringRedisTemplate`（保障群机器人分布式限流、`DailyBudgetBreaker` 分 `scope` 预算计数、清理锁及 `sms`/`mail`/`notification` 跨节点 Redis Pub/Sub 渠道驱逐广播可用）；
2. **持久层加密主密钥强校验**：`ateng.boot.mybatis-plus.crypto.secret-key` 必须非空、非模板占位符（排除 `${`、`YOUR_`、`CHANGE_ME`、`PLACEHOLDER`），且解码后为合法 `16/24/32` 字节长度；
3. **沙箱与 Mock 模式硬禁令**：`ateng.boot.sms.sandbox.enabled`、`ateng.boot.sms.sandbox.log-only`、`ateng.boot.sms.allow-mock-in-prod`、`ateng.boot.mail.sandbox.enabled`、`ateng.boot.mail.sandbox.log-only` 均必须为 `false`；
4. **出站 SSRF 豁免硬禁令**：`ateng.solid.ext.message.allow-private-webhook-in-non-prod` 必须为 `false`（且在 `application-prod.yml` 显式钉死为 `false`）。

---

### 4.7 业务错误码（`ExtMessageResultCode`，`118001 ~ 118022`）

| 错误码 | 枚举常量 | HTTP 建议映射 | 触发场景与说明 |
| :---: | :--- | :---: | :--- |
| `118001` | `MESSAGE_EXTENSION_DISABLED` | `403` | 消息中心扩展未启用 |
| `118002` | `MESSAGE_CHANNEL_NOT_FOUND` | `404` | 消息渠道不存在或无权访问 |
| `118003` | `MESSAGE_CHANNEL_DISABLED` | `400` | 目标消息渠道已停用 |
| `118004` | `MESSAGE_CHANNEL_CODE_EXISTS` | `409` | 同租户下 `channelCode` 重复 |
| `118005` | `MESSAGE_CHANNEL_IN_USE` | `409` | 渠道仍被有效消息模板绑定，禁止直接删除 |
| `118006` | `MESSAGE_CHANNEL_CONFIG_INVALID` | `400` | 渠道类型非法（含企图使用 `GENERIC`）、必填参数缺失或编码不可变字段被篡改 |
| `118007` | `MESSAGE_WEBHOOK_URL_BLOCKED` | `400` | 群机器人 Webhook 地址未命中白名单、非 HTTPS 或触发 SSRF 内网地址阻断 |
| `118008` | `MESSAGE_CHANNEL_SHARE_FORBIDDEN` | `400` | 非平台租户或群机器人渠道企图开启 `platform_shared` |
| `118009` | `MESSAGE_TEMPLATE_NOT_FOUND` | `404` | 消息模板不存在或无权访问 |
| `118010` | `MESSAGE_TEMPLATE_DISABLED` | `400` | 目标消息模板已停用 |
| `118011` | `MESSAGE_TEMPLATE_CODE_EXISTS` | `409` | 同租户下 `templateCode` 重复 |
| `118012` | `MESSAGE_TEMPLATE_CONTENT_TYPE_INVALID` | `400` | 通道与体裁组合非法（如 `SMS` 配 `HTML`）或渠道类型不匹配 |
| `118013` | `MESSAGE_TEMPLATE_VARIABLE_INVALID` | `400` | 模板含非法占位符（`.`/`$!{}`/非法字符）或引用未在 `variableSchema` 声明的变量 |
| `118014` | `MESSAGE_TEMPLATE_VARIABLE_MISSING` | `400` | 正式发送缺少模板必填变量或邮件头含非法 CRLF |
| `118015` | `MESSAGE_MENTION_ALL_FORBIDDEN` | `403` | 模板未授权 `allow_mention_all` 或测试发送时请求全员提及 |
| `118016` | `MESSAGE_RECEIVER_INVALID` | `400` | 目标列表为空、格式非法或单批目标数超出 `maxReceiversPerBatch`（默认 `100`） |
| `118017` | `MESSAGE_PLATFORM_FALLBACK_UNAVAILABLE` | `400` | 租户无可用自有渠道且未开启平台兜底或无平台共享渠道 |
| `118018` | `MESSAGE_SMS_TEMPLATE_CHANNEL_MISMATCH` | `400` | 禁止将业务租户自建短信模板路由至平台共享短信渠道 |
| `118019` | `MESSAGE_DAILY_QUOTA_EXCEEDED` | `429` | 租户或短信渠道今日发送配额已耗尽触发熔断 |
| `118020` | `MESSAGE_LOG_NOT_FOUND` | `404` | 发送台账记录不存在或不属于当前租户 |
| `118021` | `MESSAGE_LOG_RESEND_NOT_ALLOWED` | `409` | 台账非正式失败、不可重发、已由重发成功闭环或达到 `3` 次上限 |
| `118022` | `MESSAGE_DELIVERY_FAILED` | `502` | 渠道连通性探针测试或第三方发信网关调用失败（附脱敏摘要） |

---

## 5. Cloud 网关路由、Compose 与 `SHARED_FOUNDATION_ASSETS` 引用计数裁剪规范

### 5.1 Cloud 网关路由与 Nacos 模板同步

| 配置载体 | 同步变更明细（均包裹 `# === EXT:MESSAGE_CFG:START/END ===`） |
| :--- | :--- |
| `ateng-solid-cloud-gateway/src/main/resources/application.yml` | 新增唯一路由 `id: solid-ext-message`（`uri: lb://ateng-solid-cloud-system`、`order: 0`、`predicates: Path=/admin/ext/message/**`）；**无匿名白名单、`exclude-paths` 与 `anonymous-only-paths` 均零添加** |
| `deploy/nacos/ateng-solid-cloud-gateway.yaml` | 同步新增 `solid-ext-message` 路由条款 |
| `deploy/nacos/gateway-routes.json` | 同步新增 `solid-ext-message` 动态路由 JSON 条目 |
| `deploy/nacos/ateng-solid-cloud-system.yaml` | 同步新增 `EXT:SMS_MAIL_SHARED_CFG` 与 `EXT:MESSAGE_CFG` 围栏（含 `allow-platform-fallback: ${SOLID_EXT_MESSAGE_ALLOW_PLATFORM_FALLBACK:false}`、`operate-log.default-exclude-params` 追加敏感字段）；**严禁写入 `ateng-solid-common.yaml` 或 `ateng-solid-cloud-auth.yaml`** |
| **契约测试联动提醒** | 同步更新 `GatewayYamlBaselineTest` 与 `CloudConfigTemplatesContractTest` |

### 5.2 Compose 围栏（`deploy/compose/.env.example` & `compose*.yaml`）

```dotenv
# === EXT:MESSAGE_COMPOSE:START ===
SOLID_EXT_MESSAGE_ENABLED=false
SOLID_EXT_MESSAGE_ALLOW_PLATFORM_FALLBACK=false
# === EXT:MESSAGE_COMPOSE:END ===
```

### 5.3 `scripts/customize/extensions-manifest.mjs` 引用计数注册规格

在 [`extensions-manifest.mjs`](../../scripts/customize/extensions-manifest.mjs) 完成以下声明式注册，并同步分发各子仓副本：

1. **在 `SHARED_FOUNDATION_ASSETS` 追加 `id: 'sms-mail'` 共享底座资产**：
   ```javascript
   {
     id: 'sms-mail',
     label: '共享短信与邮件发送基础设施 (ateng-boot-sms / ateng-boot-mail)',
     owners: ['auth-otp', 'message'],
     anchorsExclusionPaths: [],
     anchorsExclusionMarkerIds: ['SMS_MAIL_SHARED_DEP', 'SMS_MAIL_SHARED_CFG'],
     anchorsExclusionPatterns: [/ateng\.boot\.(?:sms|mail)\./g, /ateng-boot-(?:sms|mail)/g],
     hostDependencies: [
       { pomRelPath: 'ateng-solid-bootstrap/pom.xml', artifactId: 'ateng-boot-sms', markerId: 'SMS_MAIL_SHARED_DEP' },
       { pomRelPath: 'ateng-solid-bootstrap/pom.xml', artifactId: 'ateng-boot-mail', markerId: 'SMS_MAIL_SHARED_DEP' },
       { pomRelPath: 'ateng-solid-cloud/ateng-solid-cloud-auth/pom.xml', artifactId: 'ateng-boot-sms', markerId: 'SMS_MAIL_SHARED_DEP' },
       { pomRelPath: 'ateng-solid-cloud/ateng-solid-cloud-auth/pom.xml', artifactId: 'ateng-boot-mail', markerId: 'SMS_MAIL_SHARED_DEP' },
       { pomRelPath: 'ateng-solid-cloud/ateng-solid-cloud-system/pom.xml', artifactId: 'ateng-boot-sms', markerId: 'SMS_MAIL_SHARED_DEP' },
       { pomRelPath: 'ateng-solid-cloud/ateng-solid-cloud-system/pom.xml', artifactId: 'ateng-boot-mail', markerId: 'SMS_MAIL_SHARED_DEP' },
     ],
     yamlMarkerBlocks: [
       { fileRelPath: 'ateng-solid-bootstrap/src/main/resources/application.yml', markerId: 'SMS_MAIL_SHARED_CFG' },
       { fileRelPath: 'ateng-solid-bootstrap/src/main/resources/application-local.example.yml', markerId: 'SMS_MAIL_SHARED_CFG' },
       { fileRelPath: 'ateng-solid-cloud/ateng-solid-cloud-auth/src/main/resources/application.yml', markerId: 'SMS_MAIL_SHARED_CFG' },
       { fileRelPath: 'ateng-solid-cloud/ateng-solid-cloud-auth/src/main/resources/application-local.example.yml', markerId: 'SMS_MAIL_SHARED_CFG' },
       { fileRelPath: 'ateng-solid-cloud/ateng-solid-cloud-system/src/main/resources/application.yml', markerId: 'SMS_MAIL_SHARED_CFG' },
       { fileRelPath: 'ateng-solid-cloud/ateng-solid-cloud-system/src/main/resources/application-local.example.yml', markerId: 'SMS_MAIL_SHARED_CFG' },
       { fileRelPath: 'ateng-solid-cloud/application-cloud-local.example.yml', markerId: 'SMS_MAIL_SHARED_CFG' },
       { fileRelPath: 'deploy/nacos/ateng-solid-cloud-auth.yaml', markerId: 'SMS_MAIL_SHARED_CFG' },
       { fileRelPath: 'deploy/nacos/ateng-solid-cloud-system.yaml', markerId: 'SMS_MAIL_SHARED_CFG' },
     ],
     javaMarkerBlocks: [],
   }
   ```
   - **同步移除 `auth-otp` 独占正则**：清空 `OFFICIAL_EXTENSIONS` 中 `id: 'auth-otp'` 的 `anchorsExclusionPatterns`（原 `[/ateng\.boot\.sms\./g, /ateng-boot-(?:sms|mail)/g]`），确保单裁 `auth-otp` 保留 `message` 时零误杀。
2. **新增 `OFFICIAL_EXTENSIONS` `id: 'message'` 完整声明**：
   - `requiresExtensions`: `[]`、`requiresServer`: `true`、`skipProdFiles`: `false`
   - `anchorsExclusionMarkerIds`: `['MESSAGE_DEP', 'MESSAGE_CFG', 'MESSAGE_COMPOSE']`
   - `anchorsExclusionPatterns`: `[/ateng\.boot\.notification\./g, /ateng-boot-notification/g]`
   - `runtimeToggleConfigKeys`: `['ateng.solid.ext.message.enabled', 'ateng.solid.ext.message.allow-platform-fallback']`
   - `runtimeToggleEnvVars`: `['SOLID_EXT_MESSAGE_ENABLED', 'SOLID_EXT_MESSAGE_ALLOW_PLATFORM_FALLBACK']`
   - `server.mavenModules`: `['ateng-solid-ext-message']`
   - `server.hostDependencies`: `bootstrap` 与 `cloud-system` POM 下的 `ateng-solid-ext-message`（`MESSAGE_DEP`）
   - `server.gatewayRouteIds`: `['solid-ext-message']`、`gatewayExcludePaths`: `[]`、`securityExcludePaths`: `[]`
   - `adminWeb.moduleDirs`: `['src/modules/ext-message']`、`extraPaths`: `['tests/extensions/extMessageViews.spec.ts']`
   - `adminWebVben.moduleDirs`: `['apps/web-solid/src/modules/ext-message']`、`cspellWords`: `['dingtalk', 'feishu', 'wecom', 'extmsg', 'retryable']`
   - `e2e.extraPaths`: `ext-message` 对应 E2E 客户端、Mock Receiver、规则与测试用例文件。

---

## 6. 分层双轨前端 `modules/ext-message/` 详细实现规格

> 两套管理端均依托既有动态路由机制自动承接 `2000 基础配置` 下的 **`57000 消息中心`**（`path: '/ext/message'`、`component: 'ext/message/index'`），均遵循**单主路由 + 三 Tab（渠道配置 / 消息模板 / 发送记录）+ 抽屉交互**、零私有共享代码包、严格手写强类型 `api.ts`。

### 6.1 自研管理端（`ateng-solid-admin-web` · 消费 `U29`）

1. **直接复用 `U29` 通用基础设施**：
   - 在模板编辑抽屉中使用 `@atengk/element-plus` **`<AtengTemplateEditor>`**（配置 `syntax="dollar-brace"`、`:allow-nested-path="false"`、`:variables="variableChips"`、`@validation-change="onValidationChange"`）以及 `@atengk/core` 的 **`parseTemplateVariables` / `validateTemplateVariables` / `insertVariableAtCursor`**（注意变量 Key 规则统一约束为 `^[A-Za-z_][A-Za-z0-9_]*$`，与 `@atengk/core` 与后端交集一致）；
   - 严禁引入 `@atengk/editor-vue` 或 `@atengk/code-editor-vue`。
2. **三 Tab 与交互细节（`src/modules/ext-message/`）**：
   - **Tab 1 — 渠道配置（权限 `ext:message:list` / `ext:message:channel`）**：
     - 标准 `1440px` 双卡满高列表（通道类型标签、编码、默认徽标、平台共享标识（仅平台租户 `tenantId === '0'` 且 `SMS`/`EMAIL` 可见）、密钥配置状态摘要）；
     - 新建/编辑抽屉：按所选 `channelType` 动态渲染对应配置字段与敏感凭据输入框；编辑态敏感字段展示“已配置（留空保持不变）”占位与脱敏摘要；顶部/底部提供 **「测试连通性 / 试发」** 触发面板（允许不保存先测，或编辑态直接带 `channelId` 使用已存密钥测试）。
   - **Tab 2 — 消息模板（权限 `ext:message:list` / `ext:message:template`）**：
     - 模板表格（名称、编码不可变展示、适用通道、内容体裁、关联默认渠道、`platformShared` 标记、状态）；
     - 模板编辑与实时权威预览抽屉：左侧编辑区维护元信息、可选绑定渠道、内容体裁（按 `channelType` 动态过滤可用体裁）、`variableSchema` 变量声明表（支持新增/排序变量名、标签、示例值、默认值、是否必填）、标题与正文（`<AtengTemplateEditor>` 顶部可一键点击变量 Chip 插入光标）及 `CARD` 结构表单；右侧/下方提供 **「后端实时权威预览」**（调用 `POST /admin/ext/message/templates/preview`：文本/Markdown 使用 `white-space: pre-wrap`、**HTML 邮件强制使用 `<iframe sandbox="" :srcdoc="previewResult.renderedContent" />`** 彻底阻断 DOM XSS，并高亮提示缺失变量）；
     - 行操作直接支持 **「试发 / 发送」** 打开统一发信抽屉。
   - **Tab 3 — 发送记录（权限 `ext:message:log` / `ext:message:send`）**：
     - 按 `batchId`、通道类型、模板编码、发送状态、是否测试与时间范围筛选；列表仅展示 `receiverMasked`、`renderedSubject`、`status`、`isTest`、`retryCount`、`durationMs`、`createTime`；
     - 详情抽屉展示完整截断摘要、报错脱敏信息与重发链信息（`rootLogId` / `retryFromLogId`）；满足 `canResend === true` 时提供二次确认的 **「重发」** 按钮（`POST /logs/{id}/resend`）。
   - **发送 / 试发抽屉**：
     - 选定模板后自动渲染变量表单（带默认/示例值提示）、可选指定覆盖渠道；按通道展示目标输入区（群机器人免收件人；`SMS`/`EMAIL` 支持“显式输入手机号/邮箱”与“选择系统内部用户”——下拉调用 `GET /recipient-users` 零手机号/邮箱暴露，选人总数前端协同提示 `<= 100`）；支持切换是否标记为试发（试发强制禁 `@all`）。

### 6.2 VBen 生态端（`ateng-solid-admin-web-vben` · 严守 `ADR-0010` 零 `@atengk/*`）

1. **零 `@atengk/*` 架构约束**：`apps/web-solid/src/modules/ext-message/` 严禁任何 `@atengk/*` 导入，通过 `src/modules/ext-message/components/TemplateVariableEditor.vue` 仅用纯 Vue 3 + `antdv-next`（`ATextarea`、`ATag`、`ATooltip`）以 ~120 行 1:1 对称复刻变量 Chip 光标插入（`selectionStart`/`selectionEnd`）、正则解析提取 `${var}`、未声明变量诊断提示与嵌套 `.` 路径拦截告警。
2. **视图与交互 1:1 对称**：三 Tab、动态分渠道表单、编辑态密钥留空不改、连通性测试、模板权威预览（`<iframe sandbox="">`）、零 PII 内部选人发信抽屉、不可变重发与按钮权限控制（`v-access:code`）与自研端完全对齐；菜单图标 `Message` 经 `resolveVbenMenuIcon` 自动映射为 `ep:message`。

### 6.3 双轨对称 `data-testid` 契约

| 区域 | 对称 `data-testid` 标识 |
| :--- | :--- |
| **总容器与 Tab 切换** | `message-tabs`、`message-tab-channels`、`message-tab-templates`、`message-tab-logs` |
| **渠道配置** | `message-channel-create-btn`、`message-channel-table`、`message-channel-drawer`、`message-channel-test-btn`、`message-channel-test-result`、`message-channel-delete-btn-<id>` |
| **消息模板与预览** | `message-template-create-btn`、`message-template-table`、`message-template-drawer`、`message-template-editor`、`message-template-var-chip-<key>`、`message-template-preview-btn`、`message-template-preview-iframe`、`message-template-send-btn-<id>` |
| **发送与台账重发** | `message-send-drawer`、`message-send-submit-btn`、`message-log-table`、`message-log-detail-btn-<id>`、`message-log-resend-btn-<id>` |

---

## 7. 验证门禁、双端双态 `e2e/` 验收与裁剪回归矩阵

> 执行时机严格遵守 [`AGENTS.md`](../../AGENTS.md) 规范：日常增量开发跑受影响单测，最终准备推送至远端前执行一次全量验证门禁。

1. **后端单元、H2 双模迁移、多壳四态与 ArchUnit 验收**：
   - `ateng-solid-common` & `system-api`：`NoopMessageSendService` 默认降级、`RemoteUserService#listContactAddresses` 租户隔离 + `<= 100` 上限拦截 + `toString()` 脱敏、`RemoteUserDubboFacade` 透传；
   - `ateng-boot-{sms,mail}` 解耦共存（`auth-otp` × `message` 四态组合）：验证全关 `0` 发信自动配置与 `prod` 零阻断、单开 `auth-otp`、单开 `message`（纯 DB 无静态渠道在 `prod` 放行且 `/actuator/health` 呈 `UP`）、单体双开共用（`SOLID_SMS_ENABLED=true` 向下兼容 + `extmsg:` 前缀动静隔离）、`cloud-auth` 与 `cloud-system` 独立启动开关互不干扰，以及改造后的 `CloudAuthExtAuthOtpIntegrationTest`、`ExtAuthOtpLifecycleAndApiIntegrationTest` 全绿；
   - `ateng-solid-ext-message`：H2 MySQL/PostgreSQL 双模迁移 3 表 + `57000 ~ 57005` 种子；五类渠道 `StrictEncryptTypeHandler` 密文落库、VO 零明文及留空不改；群机器人官方域名白名单 + SSRF 内网地址阻断；平台兜底仅限 `SMS`/`EMAIL` `platform_shared=1` 且禁群机器人串群、SMS 租户模板禁投平台共享渠道；`${var}` 防注入与 `.`/`$!{}`/CRLF 阻断；`userId` 缺失联系方式不阻断同批有效用户；`root_log_id` CAS 不可变重发 3 次上限 + `retry_resolved = 1` 闭环；`03:45` ANSI 两步清理；`ExtMessageProdFailFastGuard` 4 项阻断；
   - `ateng-solid-cloud-gateway`：`solid-ext-message` 路由连通且无匿名旁路、`GatewayYamlBaselineTest` & `CloudConfigTemplatesContractTest`。
2. **双轨前端 Vitest 测试**：
   - 自研端 `tests/extensions/extMessageViews.spec.ts`：覆盖 `57000` 视图解析、`AtengTemplateEditor` 变量插入与校验集成、三 Tab 分渠道表单、后端预览与 `<iframe sandbox="">`、发送及重发交互；
   - VBen 端 `apps/web-solid/src/modules/ext-message/__tests__/ext-message.spec.ts`：覆盖对称三 Tab、自研轻量 `TemplateVariableEditor` 光标插槽与校验、权威预览与零 `@atengk/*` 依赖守卫。
3. **全栈双端双态 `e2e/` 与 `customize.sh --mode full` 四态引用计数裁剪回归**：
   - **`ext=off`**：`2000` 下无 `57000 消息中心`、`/admin/ext/message/**` 均未挂载/拒止；
   - **`ext=on`（单体 + Cloud 三壳双态，自研 + VBen 双端）**：① 自研端新建本地可控 Mock 群机器人渠道（配置 `allow-private-webhook-in-non-prod=true` 指向 E2E 本地 Mock HTTP Receiver，核验真实发出的加签/Markdown/`@mention` 报文）与沙箱短信/邮件渠道 ➔ 连通性测试记 `is_test=1` 不可重发；② 新建 HTML 邮件与 Markdown 机器人模板 ➔ 校验未声明变量拦截、权威预览 `<iframe sandbox="">` 呈现；③ 通过显式目标与内部 `userId`（选人界面零 PII）发起混发，Mock Receiver 模拟首次 500 失败后点击「人工重发」成功，校验新建重发子行（`retry_from_log_id`）且根行置 `retry_resolved = 1` 按钮置灰；④ 开启 `allow-platform-fallback=true` 验证仅 `SMS`/`EMAIL` 共享生效且企微不串群、SMS 模板归属校验生效；
   - **`customize.sh --mode full` 四态组合裁剪回归**：① 单裁 `auth-otp`（保留 `message`：验证 `SMS_MAIL_SHARED_*`、`guards.mjs` 与 `ext-message` 编译测试全绿）；② 单裁 `message`（保留 `auth-otp`：验证 `ateng-boot-notification` 物理净除而 `ateng-boot-{sms,mail}` 与 `auth-otp` 完好保留）；③ 同时裁剪 `auth-otp` 与 `message`（引用计数归零：验证 `ateng-boot-{sms,mail,notification}` 与 `SMS_MAIL_SHARED_*` 全量净除，且 `guards.mjs` 零误报）；④ 全量保留下双端与全套 ArchUnit 100% 通过。

---

## 8. 有序实施工单拆解（Tickets `T0 ~ T7`）

| 顺位 | 工单标题与归属仓 | 前置依赖 | 核心交付物与完成后准入线 |
| :---: | :--- | :---: | :--- |
| **`T0`** | **上游底座 `B53`/`B55`/`B58~B61` 与 `U29` 本地联调就绪**（外部底座） | 无 | ✅ **本地联调已就绪**：`ateng-boot` `1.2.2-SNAPSHOT` 与 `ateng-ui` Yalc 已刷新就绪（外部底座源码维持只读；合入 `main` 前仍须待三底座正式发版锁回正式版本号） |
| **`T1`** | **共享内核发信 SPI、内部联系地址受权解析与审计脱敏**（`ateng-solid-server`） | `T0` | `common` 新增 `io.github.atengk.solid.common.spi.message.*` 与 `MessageCommonAutoConfiguration`（`NoopMessageSendService`）；`system-api` / `system` / `cloud-system` 新增 `RemoteUserService#listContactAddresses`（`<= 100`、`toString` 脱敏）；`bootstrap` / `cloud-system` / `nacos` 追加 7 项操作日志脱敏参数 |
| **`T2`** | **`ateng-boot-{sms,mail}` 从 `ext-auth-otp` 解耦与双壳开关推导适配**（`ateng-solid-server`） | `T1` | `ext-auth-otp` POM 改 `<optional>true</optional>`；`bootstrap` / `cloud-auth` / `cloud-system` POM 建 `EXT:SMS_MAIL_SHARED_DEP`、YAML/Nacos 建 `EXT:SMS_MAIL_SHARED_CFG` 并移除硬编码 `ateng.boot.sms.enabled`；落地 `ExtAuthOtpEnvironmentPostProcessor` 布尔 OR（保 `SOLID_SMS_ENABLED` 兼容），更新 `ext-auth-otp` 契约与集成测试验证四态共存 |
| **`T3`** | **`ateng-solid-ext-message` 后端全栈与网关路由 / Nacos 装配**（`ateng-solid-server`） | `T2` | 新建 `ateng-solid-ext-message`（双库 MySQL/PG DDL + `57000~57005` 种子、双列严格加密渠道实体、模板与 `${var}` 防注入校验、单目标与不可变重发台账、`platform_shared` 兜底与 SMS 归属守卫、域名白名单 + SSRF 防线、`DailyBudgetBreaker` 分 `scope` 扣减、`MessageSendService` 真实实现、`03:45` ANSI 清理、`ExtMessageEnvironmentPostProcessor` & `ExtMessageProdFailFastGuard`）；挂载 `bootstrap` & `cloud-system`；配置 `solid-ext-message` 网关路由、Nacos 模板与全套单元/集成/契约测试 |
| **`T4`** | **自研管理端 `modules/ext-message/`（消费 `U29`）与 Vitest 测试**（`ateng-solid-admin-web`） | `T3` | 接入 `U29` `<AtengTemplateEditor>` 与 `@atengk/core` 模板校验；落地三 Tab（渠道配置 + 连通性测试、模板编辑 + 后端权威 `<iframe sandbox="">` 预览、发送记录 + 不可变重发）与零 PII 内部选人发信抽屉及 Vitest 测试 |
| **`T5`** | **VBen 生态端 `modules/ext-message/`（纯 `antdv-next` 对称实现）与 Vitest 测试**（`ateng-solid-admin-web-vben`） | `T3` | 严守 `ADR-0010` 零 `@atengk/*`；模块内手写轻量 `TemplateVariableEditor.vue` 与 1:1 对称三 Tab / 抽屉 / 试发 / 权威预览 / 重发页面及 Vitest 架构与功能测试 |
| **`T6`** | **Compose 围栏与 `extensions-manifest.mjs` `sms-mail` 引用计数裁剪升级**（根仓 + 分发各子仓） | `T3`–`T5` | `deploy/compose/.env.example` 增加 `EXT:MESSAGE_COMPOSE`；`extensions-manifest.mjs` 在 `SHARED_FOUNDATION_ASSETS` 注册 `sms-mail`（`['auth-otp', 'message']`）、解除 `auth-otp` 独占正则并注册 `id: 'message'`；`workspace.sh sync-tools` 分发并跑通 4 种组合 `--mode full` 裁剪回归 |
| **`T7`** | **全栈 `e2e/` 闭环验收与文档 1:1 逆向沉淀**（全仓） | `T6` | 落地 `ext-message` E2E 全栈测试（`ext=off` + `ext=on` 单体/Cloud 双端，含本地 Mock Receiver 验真企微/钉钉/飞书报文、短信/邮件沙箱、不可变重发 3 次限流与平台共享兜底隔离）；全量门禁全绿后按 [`documentation-specification.md`](../agents/documentation-specification.md) 补齐 `ateng-solid-ext-message/README.md` 并刷新子仓/根仓 `llms.txt` |

---

## 9. 领域词汇表定稿锚点（已同步落盘至 `ateng-solid-ext-message/CONTEXT.md`）

> 以下术语经两轮 `/grill-with-docs` 访谈定稿并已同步落盘至 [`ateng-solid-ext-message/CONTEXT.md`](../../ateng-solid-server/ateng-solid-ext-message/CONTEXT.md)，`T3` 编码落地时严禁漂移至 `_Avoid_` 反模式词：

- **触达渠道 (Message Channel)**：面向企业外部触达托管的五类通信出口（`WECOM`、`DINGTALK`、`FEISHU`、`SMS`、`EMAIL`），全量凭据入库加密托管并按租户与类型互斥维护唯一默认出口，与静态配置文件渠道物理隔离。（_Avoid_: 通用 Webhook 订阅、在业务通知中混用登录静态发码渠道、把站内信当作外部触达渠道）
- **消息模板 (Message Template)**：承载多通道内容体裁（纯文本、Markdown、交互卡片、HTML）、扁平 `${var}` 变量声明契约及云短信厂商物理模板映射的可复用内容蓝图，编码创建后不可变。（_Avoid_: 富文本公告正文、带反射路径或裸输出脚本的模板表达式）
- **发送台账 (Delivery Log)**：以单目标为粒度记录每次外部触达事实的审计台账，同批次共享批次标识，对外仅展示脱敏收件人与截断摘要，并在满足失败可重发条件时独立加密封存重发上下文。（_Avoid_: 整批多目标合写单行日志、在管理端回显收件人明文联系地址或渠道密钥）
- **平台共享兜底 (Platform Shared Fallback)**：全局显式放行后，由平台默认租户（`tenant_id = 0`）针对 `SMS` / `EMAIL` 显式标记为共享的渠道与配套模板向无自有渠道租户提供的兜底发信机制；群机器人永久禁止跨租户共享，配额与发送台账始终归属发起租户。（_Avoid_: 允许群机器人跨租户兜底导致串群、将租户自建短信模板混投至平台共享短信渠道）
- **不可变重发 (Immutable Resend)**：管理员针对非测试、未解决且累计重发未达 3 次的失败发送台账发起的人工补发动作，在根失败行原子抢占重发名额后新增关联子台账行，永不覆写历史失败记录。（_Avoid_: 原地修改覆盖历史失败日志、允许测试发送或已成功补发的记录再次重发）
- **共享短信与邮件基础设施 (Shared SMS & Mail Foundation)**：由 `ext-auth-otp` 与 `ext-message` 共同按需消费的 `ateng-boot-{sms,mail}` 底座及其双扩展幂等布尔 OR 开关推导与脚手架 `SHARED_FOUNDATION_ASSETS` 引用计数裁剪机制，通过运行时逻辑命名空间隔离动态数据库渠道与静态配置渠道。（_Avoid_: 由单一扩展独占底座导致单裁误杀、让认证壳与系统壳共用未隔离的开关引发启动互锁）
- **受权内部联系解析 (Authorized Contact Resolution)**：仅限服务端后台投递阶段消费的租户内启用用户联系地址批量解析边界，前端选人仅消费零联系字段的轻量摘要，杜绝手机号与邮箱在管理台下拉列表或日志中暴露。（_Avoid_: 在前端收件人选择接口直接下发手机号/邮箱、为消息中心开放按部门或角色的大规模群发扇出）
