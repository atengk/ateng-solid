# Wave 3 P0-4 多通道消息模板与触达中心（`ext-message`）三大底座、多壳冲突与零耦合边界一手调研

> **调研日期**：`2026-12-09`
> **调研范围**：`ateng-boot`（`notification` / `sms` / `mail` / `observability` / `web` / `mybatis-plus` / `core`）、`ateng-cloud`、`ateng-ui`、`ateng-solid-server`、`ateng-solid-admin-web`、`ateng-solid-admin-web-vben`
> **服务对象**：Wave 3 P0-4 可插拔扩展 `ateng-solid-ext-message` 下游 Blueprint ➔ Grilling ➔ Spec ➔ Ticket 决策输入
> **基线坐标**：`ateng-solid-server/pom.xml` 当前联调锁定 `ateng-boot.version = 1.2.2-SNAPSHOT`、`ateng-cloud.version = 1.1.2-SNAPSHOT`；已落地前置修复含 `B45`（`SmsChannelProvider` 动态加载与 LRU+TTL+Redis 广播）与 `B46` / `B49`（`MailTemplate` 纯日志沙箱虚拟账号兜底与 `52001~52012` 错误码迁移）。

---

## 0. 执行摘要（核心结论速览）

1. **`ateng-boot` 三大发送底座现状呈“邮件最完备、短信缺临时直传与纯 DB 生产放行、协同通知缺动态安全治理”的显著不对称**：
   - **`ateng-boot-mail`**：唯一已提供 `sendWithAccount(MailAccount, MailMessage)` 与 `forDynamicAccount(MailAccount)`（`DynamicMailSession` 含 `testConnectionOrThrow()`）的模块，适合“测试发信”与动态账号直发；但其 `MailAccountRegistry` 动态 LRU（上限 `100`）**无 TTL 淘汰**，且仅消费本地 `MailAccountEvictEvent`，**缺失跨节点 Redis Pub/Sub 驱逐广播**。
   - **`ateng-boot-sms`**：`B45` 已补齐 `SmsChannelProvider` + `BoundedLruMap(1024, 30m)` + `RedisSmsChannelEvictBroadcaster` + `TenantSmsChannelResolver`；但 **`SmsTemplate` 无 `sendWithChannel(SmsChannel, SmsRequest)` 临时直传重载**（未落库前无法校验连通性），`RedisDailyBudgetBreaker` 为全局配额（非租户隔离），且 **`AtengSmsAutoConfiguration#validateProductionSmsSafety` 在 `default-channel=mock` 时直接抛异常阻断 `prod` 启动（未豁免 `SmsChannelProvider != null` 的纯 DB 托管模式）**。
   - **`ateng-boot-notification`**：虽然底层 `NotificationProvider` 无状态且支持 `NotificationChannelProvider` SPI，但门面 **`NotificationOperations`/`NotificationTemplate` 不支持直传 `NotificationChannel`**；**`NotificationChannelRegistry` 为无界 `ConcurrentHashMap`、无 LRU、无 TTL、无 Redis 集群驱逐广播**；**`AlertStormSuppressor` 仅单机内存聚合**；**`NotificationRateLimitProperties.distributed` 默认 `false`**（多实例会击穿企微/钉钉 `20条/分` 限额）；`SimpleNotificationTemplateRenderer` 无变量防注入清洗，且企微/钉钉卡片按钮空置时会静默填充厂商官网链接。
2. **`ateng-cloud` 多壳共用发送底座存在 4 类高危冲突与裁剪碰撞**：
   - `ateng-boot-sms`（`matchIfMissing=true`）与 `ateng-boot-notification`（`matchIfMissing=true`）默认自启；若 `ext-message` 挂入 `cloud-system` 而直接沿用现有 `SOLID_SMS_ENABLED` 或静态 YAML 围栏，将触发：① 扩展关闭态下 `prod` 启停阻断；② `cloud-auth`（`ext-auth-otp`）与 `cloud-system`（`ext-message`）环境变量交叉耦合；③ `extensions-manifest.mjs` 中 `auth-otp` 独占 `anchorsExclusionPatterns: [/ateng\.boot\.sms\./g, /ateng-boot-(?:sms|mail)/g]` 导致双向裁剪互相破坏；④ 双壳自动注册 `SmsSafeHealthIndicator`/`MailSafeHealthIndicator` 与 Nacos `common.yaml` 泄露风险。
   - **解法路径**：借鉴 `ext-job-local` / `ext-openapi` 已验证的 **`EnvironmentPostProcessor` 单开关收敛范式** + 将底座裁剪规则升级为多扩展引用计数/共享宿主块模型。
3. **`ateng-solid` 零耦合与 `ateng-ui` 双轨对称约束**：
   - `ext-message` 可严格遵守 `requiresExtensions: []` 自洽闭环，通过 `ArchitectureGuardTest` 规则 16/18；现有 `ext-notice` 的 `NoticeDispatchContext` **刻意不含正文 `content`**，`system-api` 的 `RecipientUserDTO` **刻意不含 `phone`/`email`**，若未来与 `ext-notice`/`ext-job-local` 联动，必须通过显式可选 SPI/事件或 `system-api` 独立受权契约，绝不可直接跨扩展依赖。
   - 前端 `@atengk/editor-vue`（捆绑 14 个 TipTap 扩展 + `lowlight` + `docx`）与 `@atengk/code-editor-vue`（捆绑 `monaco-editor`）过重；且 **`ateng-solid-admin-web-vben` 架构测试硬禁任何 `@atengk/*` 导入**。因此建议 `ateng-ui` 在 `@atengk/core` 补齐轻量纯 TS 模板变量解析/安全转义工具、在 `@atengk/element-plus` 按需补齐轻量变量输入框（仅供自研端），而 VBen 端 1:1 对称实现轻量纯文本域 + 变量 Chip 快速插入条，渲染预览统一收敛至后端安全沙箱。

---

## 一、`ateng-boot` 发送底座与核心/持久层能力一手核查

### 1.1 `ateng-boot-notification`（企微 / 钉钉 / 飞书 / 通用 Webhook）

#### 1.1.1 自动装配与单开关条件
- `ateng-boot/ateng-boot-notification/src/main/java/io/github/atengk/boot/notification/autoconfigure/AtengNotificationAutoConfiguration.java#L67-L68`：主装配类标注 `@ConditionalOnProperty(prefix = "ateng.boot.notification", name = "enabled", havingValue = "true", matchIfMissing = true)` 与 `@Conditional(NotificationConfiguredCondition.class)`。
- `ateng-boot/ateng-boot-notification/src/main/java/io/github/atengk/boot/notification/autoconfigure/NotificationConfiguredCondition.java#L29-L47`：只要 `ateng.boot.notification.enabled` **未显式设为 `false`**，即使没有任何静态 YAML `channels.*` 配置，也会返回 `ConditionOutcome.match(...)`（允许动态 `NotificationChannelProvider` 接管）。
- **隐含资源开销**：一旦装配生效，`AtengNotificationAutoConfiguration#L333-L335` 无条件创建 `notificationAlertTaskScheduler`（`ThreadPoolTaskScheduler`），`L376-L378` 默认启用 `notifyAlertAspect`（`ateng.boot.notification.alert.enabled` 同为 `matchIfMissing = true`）。因此上层扩展关闭时，必须显式将 `ateng.boot.notification.enabled=false`。

#### 1.1.2 四平台发送门面、加签与消息体构建
- **平台驱动与加签**：
  - 支持 `Platform`（`WECOM`、`DINGTALK`、`FEISHU`、`GENERIC_WEBHOOK`），门面统一实现 `NotificationOperations`（`ateng-boot/ateng-boot-notification/src/main/java/io/github/atengk/boot/notification/template/NotificationOperations.java#L17-L120`）。
  - `NotificationChannel` 构造阶段在 `ateng-boot/ateng-boot-notification/src/main/java/io/github/atengk/boot/notification/channel/NotificationChannel.java#L98-L100` 对企微强制置空密钥：`this.secret = (platform != Platform.WECOM && secret != null && !secret.isBlank()) ? secret.trim() : null;`。
  - `NotificationSignUtil`（`ateng-boot/ateng-boot-notification/src/main/java/io/github/atengk/boot/notification/util/NotificationSignUtil.java#L37-L100`）已标准化实现：
    - `signDingTalk(secret, timestampMillis)`：13 位毫秒时间戳 + `\n` + `secret` 进行 `HmacSHA256`，Base64 后 RFC3986 URLEncode（拼接在 Webhook URL 查询参数）；
    - `signFeishu(secret, timestampSeconds)`：10 位秒级时间戳 + `\n` + `secret` 作为密钥对空字节做 `HmacSHA256` 并 Base64（写入请求体 `timestamp` + `sign`）；
    - `signHmacSha256Hex(secret, content)`：通用 Webhook 十六进制 HMAC-SHA256 签名。
- **Markdown 清洗与卡片消息体隐含陷阱**：
  - `WeComMarkdownSanitizer#sanitize`（`ateng-boot/ateng-boot-notification/src/main/java/io/github/atengk/boot/notification/adapter/WeComMarkdownSanitizer.java#L32-L92`）会将 `![alt](url)` 转为 `[图片: alt](url)`、剥离 `<font>`/`</font>` 以外 HTML 标签、将 Markdown 表格转译为 `> **表头**: 值` 引用行；**但并未过滤或转义企微 `<@all>` / `@userid` 提及指令**。
  - **静默外链兜底缺陷**：在 `CardMessage` 未传入任何按钮或 `singleUrl` 时，`WeComPayloadBuilder`（`ateng-boot/ateng-boot-notification/src/main/java/io/github/atengk/boot/notification/adapter/WeComPayloadBuilder.java#L143-L183`）默认将卡片跳转 URL 填为 `"https://work.weixin.qq.com"`；`DingTalkPayloadBuilder`（`ateng-boot/ateng-boot-notification/src/main/java/io/github/atengk/boot/notification/adapter/DingTalkPayloadBuilder.java#L115-L119`）默认生成一个 `"查看详情"` -> `"https://open.dingtalk.com"` 按钮。上层模板系统若允许管理员创建“无跳转卡片”，最终点击会跳去厂商官网，造成误导与合规瑕疵。

#### 1.1.3 `@NotifyAlert` 防风暴、限流与动态 Webhook/Secret 关键核查
- **`@NotifyAlert` 三阶聚合仅限单机内存**：
  - `AlertStormSuppressor`（`ateng-boot/ateng-boot-notification/src/main/java/io/github/atengk/boot/notification/alert/AlertStormSuppressor.java#L43,L71-L122,L266-L323`）采用 `activeWindows = new ConcurrentHashMap<>()` 实现 Stage 1（首条同步直发）➔ Stage 2（窗口内原子计数 `incrementSuppressed`）➔ Stage 3（窗口结束在捕获 `AsyncContext.ContextSnapshot` 下异步发送尾波汇总）。在单体会话稳定可用，但在 `ateng-solid-cloud` 多 Pod 部署下无法跨节点聚合。
- **限流默认非分布式**：
  - `NotificationRateLimitProperties`（`ateng-boot/ateng-boot-notification/src/main/java/io/github/atengk/boot/notification/properties/NotificationRateLimitProperties.java#L24-L64`）内置企微 `20条/分`、钉钉 `20条/分`、飞书 `100条/分`（突发 `5条/秒`）基准配额，但 **`distributed` 默认 `false`**；多节点共享同一企业群 Webhook 时若未开启分布式限流，单机各算各的配额会直接触发企微/钉钉 `errcode=45009 / 130101` 封禁。
- **按租户/业务动态传入 Webhook URL 与 Secret 发信能力核查（核心差距）**：
  1. **现有动态 SPI**：已具备 `NotificationChannelProvider`（按 `channelName` 懒加载 `NotificationChannel`）与 `NotificationChannelResolver` / `NotificationContextHolder`（从线程上下文推导渠道名）。
  2. **不支持门面直传渠道对象**：`NotificationOperations`（`#L17-L120`）与 `NotificationTemplate` 全部 `send` / `sendAsync` / `sendAfterCommit` / `sendTemplate` / `sendBroadcast` 方法均只接收 `String channelName`（或无参走默认），**无 `send(NotificationChannel channel, NotificationMessage message)` 重载**——尽管底层 `NotificationProvider.send(NotificationChannel, NotificationMessage, RestClient)` 完全无状态且只消费传入的 `NotificationChannel`。
  3. **动态缓存治理存在严重内存与一致性缺陷**：`NotificationChannelRegistry`（`ateng-boot/ateng-boot-notification/src/main/java/io/github/atengk/boot/notification/channel/NotificationChannelRegistry.java#L59-L140`）将 `NotificationChannelProvider.loadChannel(targetName)` 的结果直接永久写入无界 `ConcurrentHashMap channels`（`L129` calls `register(loaded)`）：
     - **无容量上限（无 LRU）与无 TTL**：多租户频繁增删改或按业务动态 `channelName`（如 `t_{tenantId}_{code}`）将导致 JVM 内存持续增长；
     - **无集群驱逐广播**：`register` / `unregister` 仅发布本地 Spring `NotificationChannelEvictEvent`（`L63, L87`），没有 `ateng-boot-sms` 式的 Redis Pub/Sub 广播器；管理台在 Pod-A 修改或轮换 Webhook Secret / URL 后，Pod-B 会永久命中过期渠道缓存！

---

### 1.2 `ateng-boot-sms`（短信多厂商、B45 动态路由与预算熔断）

#### 1.2.1 多厂商适配、模板规范与 `B45` 落地现状
- **多厂商与参数模型**：支持多厂商 `SmsSupplier` 驱动，请求体 `SmsRequest` 通过 `templateId` + `SmsParam` 传递模板参数，支持 `channel` 指定、`urgent` 与 `skipRateLimit` 标记（已在 `SmsOtpChannelSender.java#L64-L72` 验证）。
- **`B45` 动态能力已落地清单**：
  - `SmsChannelRegistry`（`ateng-boot/ateng-boot-sms/src/main/java/io/github/atengk/boot/sms/registry/SmsChannelRegistry.java#L37,L66-L73,L194-L201,L260-L293`）：静态 `channelMap` 与动态缓存分离；动态 `SmsChannelProvider` 懒加载结果存入受控 **`BoundedLruMap`（默认 `dynamicCacheMaxSize=1024`）** 并附带 **`TTL`（默认 `dynamicCacheTtl=30m`）**；
  - **跨节点热失效**：`RedisSmsChannelEvictBroadcaster`（`ateng-boot/ateng-boot-sms/src/main/java/io/github/atengk/boot/sms/registry/RedisSmsChannelEvictBroadcaster.java#L26-L84`）基于 Redis Pub/Sub（默认 topic `ateng:sms:channel:evict`）与唯一 `nodeId` 防回环广播 `SmsChannelEvictEvent`；
  - **多租户自动寻址**：`TenantSmsChannelResolver` 支持依据租户上下文自动推导候选渠道名，配合 `SmsFailoverChain` 支持负载均衡与短时熔断摘除。

#### 1.2.2 临时凭据发信与 `prod` 纯 DB 渠道阻塞核查（关键缺口）
- **不支持门面直传临时 `SmsChannel` 试发**：
  - `SmsTemplate#resolveChannel(String)`（`ateng-boot/ateng-boot-sms/src/main/java/io/github/atengk/boot/sms/template/SmsTemplate.java#L1161-L1177`）所有发送路径均通过 `channelRegistry.get(targetName)` 查找渠道，**没有提供类似 `MailTemplate#sendWithAccount(MailAccount, MailMessage)` 的 `sendWithChannel(SmsChannel, SmsRequest)` 门面方法**。管理员在控制台录入新短信渠道后、保存入库前的“测试发送/连通性探针”，无法在不污染注册表的前提下直传临时凭据运行。
- **日预算熔断器非租户隔离**：
  - `RedisDailyBudgetBreaker`（`ateng-boot/ateng-boot-sms/src/main/java/io/github/atengk/boot/sms/guard/RedisDailyBudgetBreaker.java#L25,L71-L90`）固定拼接全局 Redis Key：`ateng:sms:guard:budget:YYYY-MM-DD`。只能兜底全平台总成本，**不支持按租户 ID 或渠道维度统计与熔断每日发送配额**。
- **`prod` 环境纯 DB 动态渠道启动阻断（高危陷阱）**：
  - `AtengSmsAutoConfiguration#validateProductionSmsSafety`（`ateng-boot/ateng-boot-sms/src/main/java/io/github/atengk/boot/sms/config/AtengSmsAutoConfiguration.java#L329-L359`）在激活 `prod`/`production`/`prod-*`/`prod_*` 且 `enabled=true`、`allowMockInProd=false` 时执行硬检查：
    - 第 `335~342` 行：若 `ateng.boot.sms.default-channel` 未配（默认回退 `"mock"`）或显式为 `"mock"`，**直接抛出 `IllegalStateException("[SECURITY-BLOCK] ...")`，且该分支完全没有检查 `channelProvider != null`**！
    - 仅第 `344~352` 行 `load-balance` 分支检查了 `if (!hasRealChannel && channelProvider == null)`；但即使在 YAML 设 `default-channel=load-balance` 绕过启动异常，**`ateng-boot-web` 的 `ProductionSanityChecker`（`ateng-boot/ateng-boot-web/src/main/java/io/github/atengk/boot/web/ready/ProductionSanityChecker.java#L137`）仍因只扫描配置属性而不感知 Spring 容器内的 `SmsChannelProvider` Bean，导致 `hasOnlyMockOrNoChannels(environment) == true` 并在每次 `prod` 启动打印虚假 `[SECURITY-WARN]`**！

---

### 1.3 `ateng-boot-mail`（多账号、模板渲染 SPI、B46 与动态会话）

#### 1.3.1 已落地完备能力（含 `B46` / `B49`）
- **多账号与动态直发**：
  - `MailConfiguredCondition`（`ateng-boot/ateng-boot-mail/src/main/java/io/github/atengk/boot/mail/autoconfigure/MailConfiguredCondition.java#L40-L91`）具备极友好的 6 级探测条件（单账号 `host` / 多账号 `accounts` / `spring.mail.host` / `allow-empty-accounts` / `sandbox.log-only` / 容器中存在 `MailAccountProvider` Bean），任一不满足时平滑跳过装配而非强行启动报错。
  - `MailTemplate`（`ateng-boot/ateng-boot-mail/src/main/java/io/github/atengk/boot/mail/template/MailTemplate.java#L291-L377`）不仅支持 `MailAccountProvider` + `TenantMailAccountResolver` 三级检索（静态表 ➔ 动态 LRU ➔ Provider 懒加载），还提供 **`sendWithAccount(MailAccount, MailMessage)`**（`L375`）与 **`forDynamicAccount(MailAccount)`** -> `DynamicMailSession`（`ateng-boot/ateng-boot-mail/src/main/java/io/github/atengk/boot/mail/template/DynamicMailSession.java#L52-L84`），支持直接执行 **`testConnection()` / `testConnectionOrThrow()`**（零封信即可验证 SMTP 认证与连通性！）。
- **`B46` / `B49` 闭环**：
  - `MailTemplate#resolveAccountForDelivery`（`#L291-L336`）：当开启沙箱纯日志模式时传入 `allowSandboxLogOnlyFallback=true`，若无默认账号则自动回退 `createSandboxVirtualAccount()`（`name="sandbox-log-only"`），解决 `dev` 无 SMTP 配置起沙箱报账号不存在的问题。
  - `MailResultCode` 已采用无冲突 `52001~52012`。
- **模板渲染 SPI**：
  - `SimpleMailTemplateRenderer`（`ateng-boot/ateng-boot-mail/src/main/java/io/github/atengk/boot/mail/template/renderer/SimpleMailTemplateRenderer.java#L24-L170`）支持 `${var}` 与不转义原样 `$!{var}` 占位符，以及路径遍历防御（拦截 `\0` 与 `../`）和 `loadTemplate` 内联字符串自动识别（含 `${` / `$!{` / `<` / `\n` 且非 `.html/.htm/.ftl` 后缀时直接按内联模板渲染）。

#### 1.3.2 `ateng-boot-mail` 残余增强点
1. **动态 LRU 缺 TTL 与跨节点 Redis 驱逐广播**：`MailAccountRegistry`（`ateng-boot/ateng-boot-mail/src/main/java/io/github/atengk/boot/mail/registry/MailAccountRegistry.java#L54-L88`）采用 `LinkedHashMap` LRU（默认 `maxDynamicAccounts = 100`），但**无过期 TTL**；且 `MailAccountEvictListener`（`ateng-boot/ateng-boot-mail/src/main/java/io/github/atengk/boot/mail/listener/MailAccountEvictListener.java#L36-L49`）仅监听本地 Spring 事件，**无 Redis Pub/Sub 集群驱逐广播**（集群环境修改邮箱密码后需依赖节点自发 TTL 或逐节点重启）。
2. **`SimpleMailTemplateRenderer` 默认与安全边界**：
   - 无参构造 `SimpleMailTemplateRenderer()` 默认 **`htmlEscape = false`**（`#L28-L30`），若直接用于 `ext-message` 渲染管理员编辑的 HTML 邮件模板且未显式开启 `htmlEscape=true`，用户输入参数会直接触发 XSS / HTML 结构破坏；
   - `resolveValue` 遇到 `.` 路径（如 `${user.class}`）会通过 **`getProperty` 反射调用任意无参 `get*()`/`is*()` 方法**（`#L158-L169`），若变量模型中误塞入非纯数据对象，存在反射越权读取风险（若强制限制仅允许扁平 `Map<String, String>` / 限制基础包装类路径可消除该风险）。
3. **生产沙箱巡检缺失**：`ateng-boot-web` 的 `ProductionSanityChecker`（`#L110-L148`）仅巡检 H2 与 `ateng.boot.sms` 的 Mock/沙箱状态，**未巡检 `ateng.boot.mail.sandbox.enabled=true` 或 `log-only=true`**。

---

### 1.4 `ateng-boot-mybatis-plus`（`@FieldEncrypt`）与 `ateng-boot-core`（变量替换与防注入）

#### 1.4.1 `@FieldEncrypt` 与加解密边界（渠道密钥库设计铁律）
基于对 `ateng-boot-mybatis-plus`（`FieldEncrypt`、`EncryptTypeHandler`、`AtengMybatisPlusAutoConfiguration`）及 `ateng-solid-system` `ContactFieldCrypto` 的源码核查：
- **实体映射与双模加密**：
  - `@TableField(typeHandler = EncryptTypeHandler.class)` 生效的前提是实体类标注 **`@TableName(autoResultMap = true)`**；密文统一带前缀 `"v1:"`。
  - **重要边界**：渠道凭据（`apiSecret` / SMTP `password` / Webhook `url`（含 access_token 查询串） / Webhook `secret`）无需按密文等值检索，应使用默认随机 IV 模式的 `EncryptTypeHandler`（而非 `DeterministicEncryptTypeHandler`），避免同密钥下不同租户配置相同占位值或测试密码产生密文碰撞特征。
- **三大高危陷阱**：
  1. **Flyway 种子脚本绕过 TypeHandler**：Flyway 原生 SQL 不经过 MyBatis `EncryptTypeHandler`，因此 **`ext-message` 绝对不可在 `V1.0.0__*.sql` 中明文插入包含凭据的预设渠道行**（预设仅限空模板或无密钥占位逻辑；或由业务初始化逻辑通过 Mapper 落库）。
  2. **密钥缺失或错配时静默降级返回密文**：`EncryptTypeHandler#decrypt` 在捕获加解密异常后仅输出 WARN 并**原样返回 `"v1:..."` 密文字符串**。若多个微服务节点 `SOLID_CRYPTO_SECRET_KEY` 不一致，不会在反序列化时立即报错，而是把 `"v1:..."` 当成真实 SMTP 密码或 Webhook URL 发出导致诡异鉴权失败；建议在 `ext-message` 解密后增加前缀异常断言或统一使用显式解密失败告警拦截。
  3. **VO 隔离不可松懈**：实体读出内存时 TypeHandler 已将其还原为真明文，因此管理端列表/详情 VO 与前端展示模型**严禁直接复用 Entity 或回传明文密码/Webhook Secret/Token**（统一脱敏掩码或完全不返回，编辑采用“留空不修改、填写则覆写”契约，与 `ext-auth-social` / `ContactFieldCrypto` 口径一致）。

#### 1.4.2 轻量模板变量替换与防注入工具缺失
- `ateng-boot-core` 的 `StringUtil` 当前仅提供 `{}` 顺序占位符插值，**无统一的命名占位符 `${var}` / `{{var}}` 模板引擎**。
- 结果导致 `ateng-boot-notification`（`SimpleNotificationTemplateRenderer#L16-L36`）与 `ateng-boot-mail`（`SimpleMailTemplateRenderer#L24-L82`）各自重复实现正则替换，且功能与安全策略完全割裂：
  - `SimpleNotificationTemplateRenderer` 无缺失变量告警/严格模式（未命中 key 时原样保留 `${key}` 还是报错/置空不统一）、无长度截断、**无通道专属防注入清洗**（例如：邮件 Subject Header `\r\n` CRLF 注入；HTML 邮件 XSS；企微/钉钉 `<@all>` / `@所有人` / Markdown 伪造链接 `[钓鱼](https://...)`；短信变量注入多余签名 `【】` 或超长换行）。
- 结论：**急需在 `ateng-boot-core` 沉淀统一的 `TemplateRenderUtil`（或轻量无状态通道转义与占位符渲染工具）**，供 `mail`/`notification`/`ext-message` 统一复用，消除重复造轮子与注入隐患。

---

## 二、`ateng-cloud` 多壳共用发送底座冲突排查

### 2.1 现网宿主拓扑与扩展占用现状

通过核查 `ateng-solid-server` 全仓配置文件、`pom.xml`、`deploy/nacos/*.yaml` 与裁剪引擎，现网三大运行壳对发送底座的占用现状如下：

| 宿主壳 / 配置模板 | 已挂发送相关扩展 | 当前 `ateng-boot-{sms,mail,notification}` 引入情况 | 当前开关与围栏锚点位置 |
| :--- | :--- | :--- | :--- |
| **`ateng-solid-bootstrap`**（单体壳） | `ext-auth-otp`（现网）、`ext-message`（拟挂） | 经 `ext-auth-otp` 间接引入 `sms` + `mail`；尚无 `notification` | `ateng-solid-server/ateng-solid-bootstrap/pom.xml#L50-L55`（`EXT:AUTH_OTP_DEP`）；`application.yml#L306-L309`（`EXT:AUTH_OTP_CFG` 内配置 `ateng.boot.sms.enabled: ${SOLID_SMS_ENABLED:false}`） |
| **`ateng-solid-cloud-auth`**（认证壳） | `ext-auth-otp`（现网） | 经 `ext-auth-otp` 间接引入 `sms` + `mail`；**无 `notification`** | `ateng-solid-server/ateng-solid-cloud/ateng-solid-cloud-auth/pom.xml#L34-L39`；`application.yml#L278-L281` 与 `deploy/nacos/ateng-solid-cloud-auth.yaml#L118-L121`（均含 `ateng.boot.sms.enabled: ${SOLID_SMS_ENABLED:false}`） |
| **`ateng-solid-cloud-system`**（系统壳） | `ext-message`（拟挂） | **当前完全未引入 `sms` / `mail` / `notification`**；`application.yml` / `ateng-solid-cloud-system.yaml` **无任何 `ateng.boot.sms.enabled` 或 `notification.enabled` 兜底** | — |
| **`ateng-cloud` 底座仓** | — | **零直接引用** `sms` / `mail` / `notification` / `HealthIndicator` | 经全局检索 `ateng-cloud/**/src/main/**` 确认无耦合 |

> 此外，在 `ateng-solid-server/scripts/customize/extensions-manifest.mjs#L328-L329` 中，`auth-otp` 当前独占声明了：
> `anchorsExclusionMarkerIds: ['AUTH_OTP_DEP', 'AUTH_OTP_CFG', 'AUTH_OTP_COMPOSE']`
> `anchorsExclusionPatterns: [/ateng\.boot\.sms\./g, /ateng-boot-(?:sms|mail)/g]`

### 2.2 `ext-message` 引入 `sms` + `mail` + `notification` 后触发的 5 类冲突风险

当 `ext-message` 挂载于 `ateng-solid-cloud-system`（同时引入 `ateng-boot-sms`、`ateng-boot-mail`、`ateng-boot-notification`）并与挂于 `ateng-solid-cloud-auth` 的 `ext-auth-otp` 共存时，将爆发以下 **5 类确定性冲突**：

#### 风险 1：`ext-message` 关闭态导致 `cloud-system` 在 `prod` 环境启动直接崩溃
- **根因**：`AtengSmsAutoConfiguration` 与 `AtengNotificationAutoConfiguration` 的 `enabled` 均声明为 `matchIfMissing = true`（`AtengSmsAutoConfiguration.java#L72`、`AtengNotificationAutoConfiguration.java#L68`）。
- **后果**：若 `cloud-system` 引入了 `ateng-boot-sms`，即使运维未启用 `ext-message`（`SOLID_EXT_MESSAGE_ENABLED=false`），只要 `cloud-system` 的 `application.yml` / `ateng-solid-cloud-system.yaml` 漏配或延迟加载 `ateng.boot.sms.enabled=false`，`AtengSmsAutoConfiguration#validateProductionSmsSafety` 会立即因默认 `default-channel=mock` 在 `prod` 抛出 `[SECURITY-BLOCK]` 异常，**导致 `cloud-system` 启动失败**；同时 `AtengNotificationAutoConfiguration` 也会白白拉起 `notificationAlertTaskScheduler` 线程池与 AOP 切面。

#### 风险 2：共享环境变量 `SOLID_SMS_ENABLED` 引发双壳策略互锁与 `cloud-auth` 误炸
- **根因**：现网 `cloud-auth` 已将 `ateng.boot.sms.enabled` 绑定到全局环境变量 `${SOLID_SMS_ENABLED:false}`（`CloudAuthExtAuthOtpIntegrationTest.java#L244` 契约强断言）。
- **后果**：如果 `cloud-system` 的 `ext-message` 也绑定同一个 `${SOLID_SMS_ENABLED:false}`：
  - 场景 A：业务仅开启 `ext-message` 短信通知、而关闭 `ext-auth-otp` 短信登录（或 `cloud-auth` 本身未配置任何 YAML 静态短信通道，仅 `ext-message` 从 `cloud-system` 的数据库加载渠道）：设置 `SOLID_SMS_ENABLED=true` 会迫使 **`cloud-auth` 节点也同步激活 `AtengSmsAutoConfiguration`**；由于 `cloud-auth` 无直连数据库、既无静态 YAML 短信通道又无 DB `SmsChannelProvider` Bean，`cloud-auth` 在 `prod` 启动时直接被 `AtengSmsAutoConfiguration#validateProductionSmsSafety`（`L338-L351`）硬阻断崩溃！
  - 场景 B：反之，若仅开启 `ext-auth-otp`（使用静态 YAML 短信通道）而不开启 `ext-message`，在单体 `bootstrap` 或共享 `.env` 中也会被动激活不必要的发送组件与调度器。
- **结论**：必须隔离环境开关粒度，**禁止 `cloud-auth` 与 `cloud-system` 共用一个未分壳的 `SOLID_SMS_ENABLED` 来控制 `ext-message`**（或者完全改用 `EnvironmentPostProcessor` 按当前微服务角色/扩展开关自动收敛各自进程内底座开关，仅在单体 `bootstrap` 中做逻辑 OR 合并！）。

#### 风险 3：`customize.sh --mode full` 双向裁剪相互破坏底座完整性校验
- **根因**：`guards.mjs#L314-L368` 的 `captureFoundationSnapshot` 在评估裁剪 `auth-otp` 时，会把 `auth-otp` 声明的 `anchorsExclusionPatterns`（`/ateng\.boot\.sms\./g`、`/ateng-boot-(?:sms|mail)/g`）和 `AUTH_OTP_CFG` 从**全仓所有保留文件**中预先剥离。
- **后果**：
  1. 若用户裁剪 `auth-otp` 保留 `message`：裁剪器会删除 `ateng-solid-bootstrap/application.yml` 中的 `AUTH_OTP_CFG` 块（里面恰好写着唯一的 `ateng.boot.sms.enabled: ${SOLID_SMS_ENABLED:false}`），导致单体 `bootstrap` 失去 `ateng.boot.sms.enabled=false` 护栏并在 `prod` 启动崩溃；同时 `auth-otp` 的正则剥离模式若保留在全局清单中，会对 `ext-message` 内引入的 `ateng-boot-sms`/`mail` 计数造成基线误算。
  2. 若用户裁剪 `message` 保留 `auth-otp`：`ext-message` 决不能借用 `AUTH_OTP_CFG` 围栏或共享同一个 `SOLID_SMS_ENABLED` 围栏块，否则裁剪任一方都会波及另一方的配置文件或 Compose 变量（`deploy/compose/.env.example`）。

#### 风险 4：双壳 `HealthIndicator` 默认装配、Nacos `common.yaml` 泄露与 Redis 驱逐广播串台
1. **`SmsSafeHealthIndicator` 与 `MailSafeHealthIndicator` 默认注入（`matchIfMissing=true`）**：
   - 核查 `AtengHealthAutoConfiguration`（`ateng-boot/ateng-boot-observability/.../AtengHealthAutoConfiguration.java#L252-L291`）确认：只要类路径存在 `SmsChannelRegistry`/`MailAccountRegistry`，默认自动注册 `/actuator/health` 下的 `sms` 与 `mail` 探针。
   - 幸运的是，现网 `bootstrap`、`cloud-auth`、`cloud-system` 的 `readiness` 分组显式只包含 `readinessState[,dynamicDatasource],redis`（不含 `sms`/`mail`），**不会直接阻断 K8s Readiness**；但外部全量抓取 `/actuator/health` 总态时，**只要静态注册表为空，两个探针均返回 `UNKNOWN`**（`SmsSafeHealthIndicator.java#L29-L31`、`MailSafeHealthIndicator.java#L24-L26`），如果运维将 `ateng.boot.sms.channels.*` 错配进 `ateng-solid-common.yaml`（共享 Nacos），就会导致 **`cloud-auth` 意外暴露业务通知账号或 `cloud-system` 意外暴露 OTP 发信通道并对公网发起冗余 SMTP/余额探活**。
2. **`RedisSmsChannelEvictBroadcaster` 集群广播串台边界**：
   - `RedisSmsChannelEvictBroadcaster` 默认订阅固定 Redis 频道 `ateng:sms:channel:evict`（`RedisSmsChannelEvictBroadcaster.java#L40`）。`cloud-auth`（静态 YAML 通道）若与 `cloud-system`（DB 动态通道）各自启用 `ateng-boot-sms` 并连接同一套 Redis：虽然 `SmsChannelRegistry` 的静态与动态缓存分离使得“逐出动态缓存”不会伤及静态通道，但仍属于跨微服务的无意义广播；若两壳未来均启用动态渠道则可通过配置不同 `topic` 或共享同一 `SmsChannelProvider` 契约隔离命名空间（例如 `ext_message_sms:` 前缀 vs `auth_otp:`）。

#### 风险 5：`ext-message` 开启纯 DB 渠道下，与 `ateng-boot-sms` `prod` 安全检查与 `ProductionSanityChecker` 冲突
- 在 `ext-message` 场景下，所有短信渠道**应当且只应当**通过管理后台动态录入数据库（加密落库）并由 `SmsChannelProvider` 懒加载，**不强制在 Nacos YAML 中预配置一条真实静态短信渠道**。
- 但如第 `1.2.2` 节所述，现网 `AtengSmsAutoConfiguration#validateProductionSmsSafety`（`L338`）在 `default-channel=mock`（默认值）时不管容器里有没有 `SmsChannelProvider` Bean 都直接抛异常拒绝启动；必须通过增强底座或 `ext-message` 显式默认置 `default-channel=load-balance` + 增强 `ProductionSanityChecker` 来消解。

### 2.3 冲突消解收敛架构（借鉴 `ext-job-local` / `ext-openapi` 先例）

为了彻底根除上述 5 类冲突，结合 `ateng-solid-ext-job-local` 与 `ateng-solid-ext-openapi` 的已落地先例（`ExtJobLocalEnvironmentPostProcessor.java#L26-L78`、`ExtOpenApiEnvironmentPostProcessor.java#L29-L98`）：
1. **双模式/双壳 `EnvironmentPostProcessor` 自动收敛（核心机制）**：
   - 引入 `ExtMessageEnvironmentPostProcessor`（`Ordered.LOWEST_PRECEDENCE - 20`），且在单体 `bootstrap` 与微服务的各自装配中采用**协同判定逻辑**：
     - 对 **`ateng.boot.notification.enabled`**：`ext-message` 是目前工作区唯一消费方——只要 `ateng.solid.ext.message.enabled != true`（含扩展关闭态），直接高优先级强制压低 `ateng.boot.notification.enabled=false`；开启时低优先级注入分布式限流安全默认值（`ateng.boot.notification.rate-limit.distributed=true` 仅在有 Redis 时，或由环境决定）。
     - 对 **`ateng.boot.sms.enabled` 与 `ateng.boot.mail.enabled`**：**绝不能单方面强置为 `false`!** 因为单体 `bootstrap` 中 `ext-auth-otp` 可能开启着 `SOLID_SMS_ENABLED=true` 或配置了静态 `ateng.boot.mail.*`！
       - 规则：**“双扩展协同布尔或（OR）” + “缺省兜底置 `false`”**：若 `ext.message.enabled == true` 且配置了启用短信/邮件，或未显式关闭、而 `ext-auth-otp` 在本进程开启了对应底座时放行；仅当本进程中“所有已挂载扩展（`ext-message` 与 `ext-auth-otp`）均未开启且用户未显式在配置文件/Nacos 配置静态短信/邮件参数”时，才收敛兜底 `ateng.boot.sms.enabled=false` / `ateng.boot.mail.enabled=false`！
       - 在微服务拆壳部署下天然自洽：`cloud-system` 进程没有 `ext-auth-otp`，其收敛完全由 `ext-message` 主导；`cloud-auth` 进程没有 `ext-message`，其收敛完全由 `ext-auth-otp` 与 `SOLID_SMS_ENABLED` 主导，彻底消除环境开关互锁。
2. **专属独立配置围栏与 `extensions-manifest.mjs` 裁剪规则升级**：
   - `ext-message` 在 `pom.xml`、`application.yml`、Nacos（仅 `ateng-solid-cloud-system.yaml`，**严禁写入 `ateng-solid-common.yaml` 或 `ateng-solid-cloud-auth.yaml`**）使用专属围栏 `EXT:MESSAGE_DEP`、`EXT:MESSAGE_CFG`、`EXT:MESSAGE_COMPOSE`。
   - `extensions-manifest.mjs` 需要消除 `auth-otp` 对 `ateng-boot-sms`/`mail` 全局正则的独占假定：或者将共享底座锚点剔除全局 `anchorsExclusionPatterns`（改为仅剥离带专属围栏的块 `EXT:*_CFG`），或者由 `guards.mjs` 支持仅当**所有声明使用 `ateng-boot-{sms,mail}` 的扩展（`auth-otp` 与 `message`）均被同时裁剪**时，才在底座快照中扣除对应共享依赖计数！

---

## 三、`ateng-solid` 现网零强耦合预留与 `ateng-ui` 核查

### 3.1 `ateng-solid` 现网 SPI 缝隙与零跨扩展强耦合评估

#### 3.1.1 建筑守卫红线与跨模块边界实证
- **`ArchitectureGuardTest` 硬约束**（`ateng-solid-server/ateng-solid-bootstrap/src/test/java/io/github/atengk/solid/ArchitectureGuardTest.java#L193-L243,L405-L421`）：
  - **规则 16**：`common`、`system-api`、`security`、`system`、`auth`、`ext..` 禁止依赖 Spring Cloud、Dubbo、Reactive 或任何 `bootstrap`/`cloud` 启动壳类型；
  - **规则 18**：`io.github.atengk.solid.ext..` 严禁依赖 `system` 实现（只能依赖 `system-api`）、`auth`、`security`；
  - **跨扩展零强耦合原则（`requiresExtensions: []`）**：已落地扩展 `file`、`notice`、`openapi`、`auth-otp`、`job-local`、`auth-social` 在 `extensions-manifest.mjs` 中全部为 `requiresExtensions: []`，任一扩展被 `customize.sh --mode full` 物理删除时，其余扩展必须编译通过、零引用报错。

#### 3.1.2 与现网扩展（`ext-notice`、`ext-job-local`、`ext-auth-otp`）的真实衔接边界
逐一核查现网代码后，发现 **3 个极易被想当然忽略的源码边界**：

1. **`ateng-solid-ext-notice` 现状与 `NoticeChannelSender` SPI 边界**：
   - 依赖：`ateng-solid-ext-notice/pom.xml#L19-L48` 仅依赖 `common`、`system-api` 及 `ateng-boot-{web,mybatis-plus,satoken,flyway,realtime}`。
   - **关键限制**：`NoticeChannelSender#sendAfterCommit(NoticeDispatchContext)`（`ateng-solid-server/ateng-solid-ext-notice/src/main/java/io/github/atengk/solid/ext/notice/spi/NoticeChannelSender.java#L10-L18`）的入参 **`NoticeDispatchContext`（`NoticeDispatchContext.java#L24-L74`）特意声明“严禁包含敏感内容或完整富文本正文”**——它只包含 `tenantId`、`noticeId`、`title`、`noticeType`、`level`、`targetType`、`bizUrl`、`publishTime`、`recipientUserIds`，**完全没有 `content`（正文）字段！**
   - 内置唯一实现 `SseNoticeChannelSender`（`SseNoticeChannelSender.java#L33-L67`）只推送轻量桌面唤醒信封，不带正文。
   - **对 `ext-message` 的架构含义**：`ext-notice` 主攻“站内公告与收件箱回执”，而 `ext-message` 主攻“多通道外部触达（模板变量渲染 + SMS/Mail/企微/钉钉/飞书投递 + 发送日志）”；在保持 `requiresExtensions: []` 下，`ext-message` **绝不能反向依赖 `ext-notice` 实现，也不应在首期强行把外部渠道绑定到 `NoticeDispatchContext`（缺正文且无收件人手机/邮箱）**。

2. **`ateng-solid-system-api` `RemoteRecipientService` 的联系字段屏蔽边界**：
   - 核查 `RemoteRecipientService.java#L15-L80` 与 `RecipientUserDTO.java#L21-L50`（依据 `ADR-0011`）：为坚持最小授权原则，**`RecipientUserDTO` 故意不包含手机号和邮箱字段**（仅含 `userId`、`username`、`nickname`、`deptId`、`deptName`）。
   - **对 `ext-message` 的架构含义**：如果 `ext-message` 需要支持“向系统内部 `userId` 定向发送短信或邮件”，`ext-message` 在 `ArchitectureGuardTest` 规则 18 约束下无法直接查询 `SysUserMapper`（位于 `system` 包）；必须在 `ateng-solid-system-api` 的 `RemoteUserService` 或 `RemoteRecipientService` 慎重评估是否新增“仅内部后端服务调用、禁止暴露到前端列表接口的批量联系路由查找契约（如按 `userIds` 批量解析脱敏前可投递的脱敏后路由句柄或直接联系方式，并由 `cloud-system` 补齐 1:1 Dubbo Facade）”，或者首期明确“触达 API 由业务调用方显式传入目标标识（手机号/邮箱/Webhook 群机器人渠道）”，将内部用户联系表关联留待策略拍板！

3. **`ateng-solid-ext-job-local` 与 `ateng-solid-ext-auth-otp` 现状**：
   - `ext-job-local`（`SolidLocalJobHandler.java#L17-L60`、`ExtJobLocalAutoConfiguration.java#L67-L100`）：纯定时任务白名单调度与日志台账，**当前无内置失败告警发送代码**（经全模块检索 `alarm|notify|mail|sms|notice|webhook` 确认零匹配）。
   - `ext-auth-otp`（`SmsOtpChannelSender.java#L40-L93`、`EmailOtpChannelSender.java#L55-L100`）：运行在 `cloud-auth` 壳内，直接强硬绑定 `SmsTemplate` 与静态 HTML 邮件模板（零 DB 查询，确保登录高频无库依赖与极低延迟）；**Auth 壳没有业务数据库，因此 `ext-auth-otp` 不应强制改为调用 `cloud-system` 上的 `ext-message`**。

4. **未来可选编程式发送 SPI 演进预留（Zero Coupling Seam）**：
   - 如何让 `ext-message` 首期完全独立自洽（`requiresExtensions: []`），同时在未来支持系统业务（如定时任务失败告警、工单审批、或独立桥接）编程式发信？
   - **推荐零耦合架构分层**：
     - **方案 A（`ateng-solid-common` 轻量编程式 SPI — 推荐基准）**：在共享底座 `ateng-solid-common` 的 `io.github.atengk.solid.common.spi.message` 包下定义纯 POJO 无框架依赖的轻量 `MessageSendService` 接口 + `MessageSendCommand` + `MessageSendResult`（全 `Serializable`、`Optional` 防御禁止作入参）。`ext-message` 启动且开启时注册默认实现 Bean；任意业务模块（甚至 `ext-job-local`）通过 `ObjectProvider<MessageSendService>` 弱注入即可平滑发信，裁剪掉 `ext-message` 时调用方零报错自动静默降级！
     - **方案 B（仅在 `ext-message` 内部暴露 `MessageSendService` + 可选事件监听）**：若不提前下沉到 `common`，外部扩展无法引用其接口类，只能通过 `ext-message-api` 契约模块（`ext..api` 符合 `ArchitectureGuardTest` 规则 2/8/14，在 `cloud` 模式下也可由 `cloud-system` 暴露 Dubbo Facade 供其它未来微服务消费！）。**对比来看，`ext-message-api` 模块化契约（类似 `ext-auth-social-api` 的成功模式）既不污染 `common`、又天然支持 Cloud Dubbo 跨微服务 RPC 调用！**

---

### 3.2 `ateng-ui` 与双轨管理端（`admin-web` / `admin-web-vben`）能力核查

#### 3.2.1 现有组件库重量与架构红线核查
1. **`@atengk/editor-vue` 过重且错配（`ateng-ui/packages/editor-vue/package.json#L35-L61`、`default-extensions.ts#L10-L35`）**：
   - 直接强依赖 `@tiptap/core`、`@tiptap/pm`、`@tiptap/starter-kit`、`14` 个 TipTap 功能扩展、`lowlight ^3.3.0`（代码高亮语言包）、`docx ^9.15.0`（Word 导入导出）、`tippy.js`、`tiptap-markdown`。
   - 为“短信/企微/钉钉/飞书变量模板录入”引入数百 KB 级的富文本+DOCX 引擎属于严重过度设计，且 TipTap 产出带任意样式的富文本 HTML，与短信纯文本、企微/飞书有限 Markdown 子集及 `ext-notice` 防存储型 XSS 基线冲突。
2. **`@atengk/code-editor-vue` 同样过重（`ateng-ui/packages/code-editor-vue/package.json#L31-L38`）**：强依赖 `monaco-editor >= 0.50.0`，不适合常规后台抽屉表单中的模板录入框。
3. **`@atengk/element-plus` 与 `@atengk/core` 无变量模板编辑/解析设施**：
   - 核查 `ateng-ui/packages/element-plus/src/components/` 共 31 个组件目录（`table`、`query-form`、`code-view`、`stream-text` 等）及 `ateng-ui/packages/core/src/` 共 17 个子目录：均未包含轻量模板占位符输入、变量标签插入或 `${var}` 解析工具。
4. **双轨管理端的技术栈硬隔离红线（决定底座能否跨双端复用）**：
   - 自研版 `ateng-solid-admin-web/package.json#L25-L34` 使用 `element-plus` + `@atengk/{core,vue,element-plus}`（受 `ADR-0004` 约束）。
   - VBen 版 `ateng-solid-admin-web-vben/apps/web-solid/package.json#L28-L51` 使用 `antdv-next` + `@vben/*`，且 **`ateng-solid-admin-web-vben/apps/web-solid/src/extensions/__tests__/extension-architecture.spec.ts#L1000-L1002` 单测源码级硬性拦截任何 `@atengk/` 与 `ant-design-vue` 导入**（`/(?:@atengk\/|['"]ant-design-vue['"])/`），明确依据 `docs/specs/admin-web-vben-blueprint.md#L17-L26` 豁免 `ateng-ui` 并禁止引入 `@atengk/*`。
   - 现网双端表单实践对比：`admin-web` 通知正文采用原生 `<el-input type="textarea" :rows="7" show-word-limit />`（`ateng-solid-admin-web/src/modules/ext-notice/components/NoticeFormDrawer.vue#L564-L572`），VBen 版采用 `useVbenForm` 的 `'Textarea'`（`ateng-solid-admin-web-vben/apps/web-solid/src/modules/ext-notice/components/notice-form-drawer.vue#L228-L236`），纯文本加正则校验在双端高度轻量且一致。

#### 3.2.2 双端 1:1 对称可行性评估
由于 VBen 版禁止引入 `@atengk/*`，无论 `ateng-ui` 是否新增组件，**`admin-web-vben` 都无法直接 import `@atengk/element-plus` 或 `@atengk/core`**：
- **纯文本 + 变量标签（Variable Chip Insert）+ 示例值即时预览方案的可行性**：
  1. 在文本域上方/侧边提供**“点击插入变量芯片（Click-to-Insert Chip）”**：点击 `{{userName}}` / `${code}` 后自动插入光标位置（`selectionStart`/`selectionEnd`），配合实时正则提取当前正文引用的变量清单与未知变量高亮提示，零第三方重依赖，在 Element Plus 与 Antdv-Next 下均可做到视觉与交互 **1:1 像素级对称**；
  2. **实时预览安全收口**：严禁前端用 `v-html` 直接拼接预览未转义邮件 HTML（防止自建编辑预览触发 DOM XSS）。普通文本/Markdown（短信/企微/钉钉/飞书）预览可纯文本安全渲染（`white-space: pre-wrap`）或由后端提供 `POST /admin/ext/message/templates/preview` 接口执行与真发送完全一致的安全渲染与转义后再返回结构化预览结果；对于 HTML 邮件模板若需预览，应通过沙箱 `<iframe sandbox="">` 或后端渲染转义后只读展示。
  3. **底座沉淀策略区分**：对 `ateng-solid-admin-web`（自研端），按照 `ADR-0004` 通用基础设施优先原则，可在 `ateng-ui` 的 `@atengk/core` 沉淀零依赖纯 TS 占位符解析/校验函数，在 `@atengk/element-plus` 沉淀通用 `<AtengTemplateInput>` 轻量组件；而 `admin-web-vben` 则在 `apps/web-solid/src/modules/ext-message` 内部用纯 Vue 3 + `antdv-next` 实现完全对称的轻量逻辑与结构（两仓零私有前端共享包）。

---

## 四、三大底座（`ateng-boot` / `ateng-cloud` / `ateng-ui`）缺口清单

严格区分**“建议新建底座模块/组件”**与**“现有模块通用增强”**：

### 4.1 建议新建底座模块 / 组件

| 所属底座 | 建议新建模块/组件 | 能力定位与核心原因 | 紧迫度 / 落地定位 |
| :--- | :--- | :--- | :--- |
| **`ateng-ui`** | **`@atengk/element-plus` 新组件 `AtengTemplateEditor`（或 `AtengVariableTextarea`）** | 面向自研 `admin-web` 的轻量纯文本/Markdown 变量模板输入框：支持自定义光标处点击/指令插入变量 Chip、自动提取已使用占位符清单、未声明变量校验提示、字符计数；**零 TipTap/Monaco 重量依赖**（保持 `< 15KB`）。*注：`ateng-solid-admin-web-vben` 遵循纯 VBen 栈红线豁免引入，自行 1:1 封装对称表单控件*。 | **可选中优（P1）**：若先以本地表单控件快速验证可由业务模块先行，但依 `ADR-0004` 长期建议上收 `@atengk/element-plus`。 |
| **`ateng-ui`** | **`@atengk/core` 新工具域 `template`（如 `parseTemplateVariables` / `insertVariableAtCursor`）** | Framework-agnostic 纯 TS 占位符语法解析、变量去重提取、缺失/冗余变量校验与光标定位辅助，服务 `@atengk/element-plus` 及所有自研应用。 | **可选中优（P1）**：与 `AtengTemplateEditor` 配套沉淀。 |
| **`ateng-boot`** | *无需新建独立 Maven 子模块* | 协同群机器人（`notification`）、短信（`sms`）、邮件（`mail`）、模板核心工具（`core`）、安全检查（`web`/`observability`）均已有对应模块，**严禁叠床架屋再造新发送模块**，所有能力通过现有模块增强闭环。 | — |
| **`ateng-cloud`** | *无需新建独立 Maven 子模块* | 经源码全量排查，`ateng-cloud` 底座各模块对 `sms`/`mail`/`notification` 完全无侵入、无耦合，多壳共存治理应在 `ateng-boot` 条件开关与 `ateng-solid-server` 宿主机工程完成，**无需改造或新建 `ateng-cloud` 模块**。 | — |

### 4.2 现有模块通用增强清单

#### 4.2.1 `ateng-boot` 通用增强（按影响度分级）

| 目标模块 | 具体缺口与源码锚点 | 通用增强建议 | 是否阻断 `ext-message` 开发 |
| :--- | :--- | :--- | :---: |
| **`ateng-boot-notification`** | 1. `NotificationOperations`/`NotificationTemplate` 仅有按 `channelName` 发送方法，**无直传 `NotificationChannel` 发送重载**（`NotificationOperations.java#L17-L120`）。<br>2. `NotificationChannelRegistry.channels` 为**无界 `ConcurrentHashMap`，无 LRU、无 TTL、无 Redis Pub/Sub 集群驱逐广播**（`NotificationChannelRegistry.java#L59-L140`）。<br>3. `AlertStormSuppressor` 仅单机内存聚合（`AlertStormSuppressor.java#L43`）；`NotificationRateLimitProperties.distributed` 默认 `false`（`#L24`）。<br>4. 卡片按钮为空时 `WeComPayloadBuilder`（`#L143-L183`）与 `DingTalkPayloadBuilder`（`#L115-L119`）静默跳转厂商官网 URL；`WeComMarkdownSanitizer` 未防 `<@all>`/`@userid` 提及注入。 | ① 在 `NotificationOperations` & `NotificationTemplate` 新增 `send(NotificationChannel, NotificationMessage)` 与 `sendAsync(NotificationChannel, NotificationMessage)` 直发重载，直接复用无状态 `NotificationProvider` 解决“未落库前测试发信”与业务直传场景；<br>② 对齐 `ateng-boot-sms` (`B45`)，为 `NotificationChannelRegistry` 增加静态/动态缓存隔离、`BoundedLruMap` + `TTL` 过期 + `RedisNotificationChannelEvictBroadcaster`；<br>③ 提供基于 Redis 的可选分布式聚合 `AlertStormSuppressor`（或明确降级告警），并允许自动检测存在 `StringRedisTemplate` 时提供可配默认或日志警示；<br>④ 卡片无操作按钮时允许省略 `card_action` / 跳转按钮而非强制伪造厂商官网 URL，增强 `WeComMarkdownSanitizer` 对非授权 `<@all>` 的可选过滤。 | **①② 强阻断前置增强**（否则群机器人配置无法“先测后存”且 Cloud 多节点改密/删渠道永久读脏缓存，并发会 OOM） |
| **`ateng-boot-sms`** | 1. `SmsTemplate` 缺失直传 `SmsChannel` 的测试/临时发送方法（`SmsTemplate.java#L1161-L1177`）。<br>2. `AtengSmsAutoConfiguration#validateProductionSmsSafety`（`#L335-L342`）在 `default-channel=mock` 时直接阻断 `prod` 启动，**未校验 `channelProvider != null`（纯 DB 动态渠道模式）**。<br>3. `RedisDailyBudgetBreaker` 仅全局单 Key（`#L25,L72`），无法按租户/渠道维度隔离日预算。 | ① 在 `SmsTemplate` 增加受控 `sendWithChannel(SmsChannel, SmsRequest)` 门面重载（对标 `MailTemplate#sendWithAccount`）；<br>② 修复 `validateProductionSmsSafety`：当存在 `SmsChannelProvider` Bean（且 `sandbox.enabled=false`、`mockFallbackAllowed=false`）时，允许 `prod` 环境零静态 YAML `channels` 启动；<br>③ 增强 `DailyBudgetBreaker` 接口/实现支持可选 `scope`（租户/渠道维度的日配额熔断）。 | **①② 强阻断前置增强**（② 也可暂时靠 YAML 设为 `load-balance` 绕过但会触发 `ProductionSanityChecker` 假告警） |
| **`ateng-boot-mail`** | `MailAccountRegistry` 动态账号 LRU（上限 `100`）**无过期 TTL 淘汰**，且仅监听本地 `MailAccountEvictEvent`（`MailAccountEvictListener.java#L36-L49`），**缺 Redis Pub/Sub 集群驱逐广播**。 | ① 为 `MailAccountRegistry` 动态账号条目引入可配 TTL；<br>② 补齐基于 Redis Pub/Sub 的 `RedisMailAccountEvictBroadcaster`（对称 `ateng-boot-sms` 的 `RedisSmsChannelEvictBroadcaster`），确保集群更新 SMTP 密码后秒级热刷新。 | **中高优先建议增强**（否则 Cloud 多 Pod 下修改邮箱账号密码需等待 LRU 挤出或重启） |
| **`ateng-boot-core`** | 缺少统一的 `${var}` 命名占位符模板解析、缺失变量策略（严格报错/置空/保留）与通道防注入转义工具（目前 `mail` 与 `notification` 各自重复正则实现且安全性不对齐）。 | 抽象纯原生零外部依赖的 `TemplateRenderUtil`（支持扁平变量替换、防路径穿越、严格禁止反射任意 getter、支持 HTML 转义 / CRLF Header 清洗 / Markdown 危险符号及 `<@all>` 转义）。 | **高优先建议增强**（避免 `ext-message` 与底座重复编写三套模板引擎） |
| **`ateng-boot-web`** | `ProductionSanityChecker`（`#L110-L148`）：① 判定 `load-balance` 无真实渠道时不感知容器中的 `SmsChannelProvider` Bean（误报 `[SECURITY-WARN]`）；② 未巡检 `ateng.boot.mail.sandbox.enabled=true` 或 `log-only=true` 的生产误开风险。 | ① 结合 `ObjectProvider<SmsChannelProvider>` 豁免纯 DB 动态渠道误告警；<br>② 增补 `checkMailSandboxSanity` 对生产环境开启 `mail.sandbox` 发出 `[SECURITY-WARN]`。 | 中（不影响运行但消除 `prod` 假告警并补强邮件沙箱告警） |
| **`ateng-boot-observability`** | `SmsSafeHealthIndicator` / `MailSafeHealthIndicator` 均 `matchIfMissing = true`，且当存在 `ateng-boot-notification` 时暂无对应探针约定；多壳共用下若错把账号放进公共配置会泄漏健康探活。 | 文档明确并可选提供 `ateng.boot.observability.health.{sms,mail}.ignore-when-empty=true`（空静态表返回 `UP` + `details.mode=dynamic-only` 而非 `UNKNOWN`，避免监控平台误报降级）。 | 低（非阻断） |
| **`ateng-boot-mybatis-plus`** | `EncryptTypeHandler#decrypt` 解密失败吞异常并返回原密文 `"v1:..."`，在加密密钥轮换或不同节点环境不一致时导致静默错用密文。 | 建议补充可配 `failOnDecryptError`（默认兼容或对特定敏感业务显式抛异常）或提供状态诊断工具，便于早期暴露 `SOLID_CRYPTO_SECRET_KEY` 不一致。 | 低（可在上层先做 `"v1:"` 异常告警防呆） |

#### 4.2.2 `ateng-cloud` & `ateng-ui` 现有模块增强清单
- **`ateng-cloud`**：经全仓库扫描（`ateng-cloud/**/src/main/**`），`ateng-cloud-nacos`、`ateng-cloud-dubbo`、`ateng-cloud-gateway`、`ateng-cloud-sentinel` 等均**无任何现有模块需要修改**（`ext-message` 若需对外暴露 HTTP 路由，仅需在 `ateng-solid-server/deploy/nacos/gateway-routes.json` 增加对应路由条款，属于 `ateng-solid-server` 范围）。
- **`ateng-ui`**：除第 `4.1` 节建议在 `@atengk/element-plus` 与 `@atengk/core` 新建轻量变量模板能力外，现有 `@atengk/editor-vue` 与 `@atengk/code-editor-vue` 定位为重型富文本/IDE，**无需改动，也禁止强塞入基础消息模板表单**。

---

## 五、留待下游 Grilling 拍板的关键决策点

为防止 Wave 3 Spec 7D/8A 设计阶段反复返工，以下 **6 个关键架构分叉**需在 Grilling 阶段明确拍板：

1. **决策点 1：`ext-message` 的核心定位与现网发送扩展职责切分**
   - `ext-message` 是定位为**“纯模板引擎 + 统一渠道管理 + 多通道外发与审计记录中心”**（同步/异步调用 `ateng-boot-{sms,mail,notification}`），还是同时托管面向海量 C 端营销的**异步批量任务队列/延迟重试调度**？
   - **与 `ext-auth-otp` 关系**：`cloud-auth` 现网独立使用静态/低延迟 `SmsOtpChannelSender` 与 `EmailOtpChannelSender`。是否保持 `ext-auth-otp` 独立不依赖 `ext-message`（坚持 `requiresExtensions: []` 且保 `cloud-auth` 无库高性能）？
   - **与 `ext-notice` 关系**：站内信（`ext-notice`）与外部通道触达（`ext-message`）是否各自完全独立（均 `requiresExtensions: []`）？若业务希望“同一事件同时发站内信 + 邮件/企微”，是由业务调用方分别/编排触发，还是未来另行定义可选桥接策略？

2. **决策点 2：`ateng-boot` 前置增强的落地边界与依赖策略**
   - 对 4.2.1 节列出的 **4 个强/高优先底座增强**（① `NotificationOperations` 直传 `NotificationChannel` + 注册表 LRU/TTL/Redis 驱逐；② `SmsTemplate#sendWithChannel` + `validateProductionSmsSafety` 放行纯 DB `SmsChannelProvider`；③ `MailAccountRegistry` TTL + Redis 驱逐广播；④ `ateng-boot-core` 统一 `TemplateRenderUtil`），是否作为 `ext-message` 编码启动前的 **Wave 3 前置底座工单（`B51+`）在 `ateng-boot` `dev` 先行闭环并刷新 `1.2.2-SNAPSHOT`**？
   - 若先不改 `ateng-boot` 底座部分能力（如日预算租户隔离、分布式 AlertStorm），在 `ext-message` 业务层兜底（如业务层先在 Redis 做租户级发送配额、试发 Mail 直接调 `forDynamicAccount`、试发 Notification 先仅通过扩展封装直调 `NotificationProvider` 等）是否接受？

3. **决策点 3：双壳共存（`cloud-auth` + `cloud-system` + `bootstrap`）开关与裁剪模型定型**
   - 是否采纳第 `2.3` 节方案：**新增 `ExtMessageEnvironmentPostProcessor`** 实现“关闭态自动压低 `ateng.boot.notification.enabled=false`，协同 `ext-auth-otp` 在本壳全关态压低 `sms`/`mail`，全用各自独立环境开关”，并将 `scripts/customize/extensions-manifest.mjs` 中 `auth-otp` 独占的 `ateng-boot-{sms,mail}` 正则剔除模式重构为**“跨扩展共享底座引用计数”**？
   - `cloud-system` 上的 `ext-message` 是否彻底禁止从静态 YAML 读取 `channels/accounts`，强制全量配置入库（DB + `@FieldEncrypt`），仅通过配置文件/环境变量控制全局并发、超时、限流与沙箱安全开关？

4. **决策点 4：多租户渠道归属模式与内部用户联系方式获取边界**
   - **渠道隔离策略**：多租户下业务租户发信，是严格要求“每租户自备自付渠道（完全租户隔离）”，还是允许“租户无自定义渠道时受控回落使用平台默认（`tenant_id = 0`）兜底渠道（配额记账归属谁）”？
   - **目标收件人体系**：`ext-message` 的发送接口只接收**显式目标地址**（手机号 / 邮箱 / 已配置的企微钉钉飞书机器人渠道），还是需要支持传入系统内部 **`userId` 集合自动反查联系地址**？注意 `RemoteRecipientService` 故意屏蔽了手机号和邮箱；若需按 `userId` 外发，需拍板在 `ateng-solid-system-api` 新增受严格权限与内部调用标识保护的联系方式解析契约（仅服务端后台投递消费，严禁外泄至管理端回显 VO）。

5. **决策点 5：对外编程式 SPI 与失败重试/补偿边界**
   - 如果未来需要让其它业务域或 `ext-job-local` 任务失败告警通过统一门面发信，是优先在 `ateng-solid-ext-message-api` 定义纯契约模块（天然兼容单体 Spring Bean 与 Cloud Dubbo RPC，类似 `ext-auth-social-api`），还是在 `ateng-solid-common` 下沉轻量无依赖 SPI `MessageSendService`？
   - **发送失败重试与状态机**：外部网关超时/限流失败后，仅记录 `ext_message_log` 失败明细供人工/调用方重发，还是在 `ext-message` 内部引入有界异步补偿队列（需评估不引入重型 MQ 下的重试风暴边界）？

6. **决策点 6：模板正文体裁防注入与双端 UI 组件投入度**
   - **模板变量与体裁边界**：短信（纯参数透传或预览拼装）、企微/钉钉/飞书（纯文本 / 受控安全 Markdown / 卡片字段模板）、邮件（纯文本 vs 受白名单清理/后端转义的安全 HTML），是否统一采用 `${var}`（禁用 `$!{var}` 裸输出与 POJO reflection getter），并由后端提供唯一权威渲染预览接口？
   - **双轨前端组件路径**：首期是否直接在自研版 `admin-web` 与 VBen 版 `admin-web-vben` 各自按 1:1 交互规范构建轻量“变量 Chip 点击插入 + 后端实时渲染预览”表单组件（最快零阻塞、完全符合 VBen 禁 `@atengk/*` 红线），还是同步在 `ateng-ui` 新立 `@atengk/element-plus` 的 `AtengTemplateEditor`（仅服务自研版）并刷新 `yalc`？
