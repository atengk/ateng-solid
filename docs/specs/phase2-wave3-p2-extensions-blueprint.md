# 第二阶段 Wave 3 (P2) 可插拔扩展与三大底座共建架构蓝图 (Phase 2 Wave 3 P2 Blueprint)

> **阶段定位**：`Blueprint ➔ Spec ➔ Ticket`（依据 [`AGENTS.md`](../../AGENTS.md) 重型任务门禁）。本文档为 `ateng-solid` 第二阶段 **Wave 3 (P2)** 战略范围收敛与四项商业化与企业治理可插拔扩展架构蓝图唯一汇总真源；**详细字段级实施规格（`Spec 10A ~ 10D`）、高保真交互原型、`ready-for-agent` 编码工单与业务代码实现均在本文档下游另行拆解推进**。
>
> **关联路线图与决策真源**：[`atengk/ateng-solid#190`](https://github.com/atengk/ateng-solid/issues/190)（总路线图，P2 收口工单 [`#279`](https://github.com/atengk/ateng-solid/issues/279)，含子单 [`#271`](https://github.com/atengk/ateng-solid/issues/271) ~ [`#278`](https://github.com/atengk/ateng-solid/issues/278)） · [Wave 1 总蓝图](./phase2-pluggable-extensions-blueprint.md) · [Wave 2 总蓝图](./phase2-wave2-extensions-blueprint.md) · [Wave 3 (P0) 总蓝图](./phase2-wave3-p0-extensions-blueprint.md) · [Wave 3 (P1) 总蓝图](./phase2-wave3-p1-extensions-blueprint.md) · [`ADR-0004`](../adr/0004-foundation-driven-framework-coevolution.md) · [`ADR-0005`](../adr/0005-kernel-plus-pluggable-extensions.md) · [`ADR-0008`](../adr/0008-scaffold-customization-and-agent-handoff.md) · [`ADR-0010`](../adr/0010-dual-admin-web-vben-architecture.md) · [`contracts.md`](../agents/contracts.md) · [`foundation-enhancements-checklist.md`](./foundation-enhancements-checklist.md)

---

## 1. 战略定位、范围收敛与一手调研基线

### 1.1 Wave 3 (P2) 入选扩展总览（零跨扩展强耦合 · 双层严格可选）

延续 [Wave 1 总蓝图](./phase2-pluggable-extensions-blueprint.md)、[Wave 2 总蓝图](./phase2-wave2-extensions-blueprint.md)、[Wave 3 (P0) 总蓝图](./phase2-wave3-p0-extensions-blueprint.md) 与 [Wave 3 (P1) 总蓝图](./phase2-wave3-p1-extensions-blueprint.md) 既定演进准则（先强通用底座严禁上层补丁、装配期引用计数物理裁剪 + 运行期默认 `enabled=false` 双层可选、分层双轨管理端同步），**Wave 3 (P2)** 聚焦补齐企业应用在 **AI 知识库与企业助手、文档模板套打与 PDF 安全治理、企业动态多语言国际化治理、以及多租户统一商业支付中心** 四大商业化与企业深度能力，最终收敛锁定 **4 项相互独立（`requiresExtensions: []`）的可插拔扩展**：

| 路线顺位 | 扩展 ID | 定位摘要 | 核心依赖底座（新建 / 增强） | 下游实施顺位 |
| :---: | :--- | :--- | :--- | :---: |
| **9** | **`ext-ai`** | 企业多模型/提示词加密托管、直连存储零耦合 `ext-file` 的双模 RAG 知识库、命名 SSE 对话台与双层硬配额审计 | `ateng-boot-{ai,milvus}` (`B82`–`B86`)；`ateng-cloud-gateway` (`C25`)；`ateng-ui` (`U42`–`U43`, 仅自研端) | **`Spec 10D`** |
| **10** | **`ext-document`** | 文档模板套打（禁 `SpringEL`）与 PDF 治理（水印 / 视觉盖章 / 骑缝 / 涂黑 / 256-AES）、外置可选 Gotenberg 与共享预览打印 | `ateng-boot-document` (`B78`–`B81`)；`ateng-cloud-gateway` (`C24`)；`ateng-ui` (`U40`–`U41`, 仅自研端) | **`Spec 10B`** |
| **11** | **`ext-i18n`** | 多租户平台基线兜底与租户覆写、零改核表 DDL 读侧动态映射、`cloud-auth` 零库共享译文与双轨 1:1 热切换 | 新建 `ateng-boot-i18n` (`B73`, `68001~68999`) + `core` (`B74`) + `web` (`B75`)；`ateng-cloud` (`C22`–`C23`)；`ateng-ui` (`U38`–`U39`, 仅自研端) | **`Spec 10C`** |
| **12** | **`ext-pay`** | 多租户微信 v3 / 支付宝 / 沙箱 `MOCK` 托管、24 位令牌无鉴权防伪回调与四处围栏、防超退状态机与日终 `PayBillParser` 对账 | `ateng-boot-pay` (`B76`–`B77`)；根仓共享前端计数 `barcode-qrcode` | **`Spec 10A`** |

### 1.2 明确裁出与延后范围（Out of Scope）

1. **Wave 1/2/3(P0/P1) 既定裁出项维持裁出**：`ext-datasource`（物理动态多数据源分库）、`ext-job-snail`、`ext-job-xxl`、`ext-cache-ops` / JVM 监控页、网关 OpenAPI 聚合、`ateng-boot-admin`；垂直底层协议底座（`rabbitmq`/`kafka`/`mqtt`/`tcp`/`ftp`/`ssh`/`search`/`liteflow`/`statemachine`）交由具体行业二开（`biz-*`）按需直引。
2. **P2 四项扩展前置裁出红线**：
   - **`ext-ai`**：**不做**可视化 Agent/Workflow DAG 画布（Dify/Coze 风格）、MCP 市场、模型微调（Fine-tuning）与多模态生图/音视频生成；
   - **`ext-document`**：**不做**具备司法效力的法定 CA / PKCS#7 密码学数字签名及第三方电子签平台（e 签宝 / 法大大），**严禁在 JVM 或服务镜像中捆绑无头 LibreOffice**；
   - **`ext-i18n`**：**不做** `ateng-solid-admin-web` 既有第一阶段与 Wave 1~3 (P0/P1) 存量页面的全量静态中文抽取改造，**严禁修改 `sys_menu` / `sys_dict_data` 等内核表 DDL 新增多语言列**；
   - **`ext-pay`**：**不做**电商商品/购物车/业务订单、用户钱包/账户记账、商家转账到零钱（`PayTransferService`）、多方分账（`ProfitSharingService`）及 Stripe/银联等海外/其他支付渠道。
3. **跨仓与新端工程红线**：`ateng-solid-mp`、`ateng-solid-portal-web`、`ateng-solid-app`、`ateng-solid-desktop` 延后至纵向核心扩展稳定后另启阶段；本蓝图阶段严禁修改外部 `ateng-boot`、`ateng-cloud`、`ateng-ui` 三大底座源码，也不提前产出字段级详规或 `ready-for-agent` 编码工单。

### 1.3 一手源码与一级协议调研基线

- **P2-1 AI 知识库与企业助手三底座调研（[`#271`](https://github.com/atengk/ateng-solid/issues/271)）**：[`phase2-wave3-p2-ai-foundations.md`](./_research/phase2-wave3-p2-ai-foundations.md)
- **P2-2 文档模板套打与 PDF 治理三底座调研（[`#272`](https://github.com/atengk/ateng-solid/issues/272)）**：[`phase2-wave3-p2-document-foundations.md`](./_research/phase2-wave3-p2-document-foundations.md)
- **P2-3 企业动态多语言国际化与新建底座调研（[`#273`](https://github.com/atengk/ateng-solid/issues/273)）**：[`phase2-wave3-p2-i18n-foundations.md`](./_research/phase2-wave3-p2-i18n-foundations.md)
- **P2-4 统一商业支付中心三底座调研（[`#274`](https://github.com/atengk/ateng-solid/issues/274)）**：[`phase2-wave3-p2-pay-foundations.md`](./_research/phase2-wave3-p2-pay-foundations.md)

---

## 2. Wave 3 (P2) 共享内核最小增量深接缝（4 项服务端 SPI + 1 项双轨前端壳位）

为严格遵守 `ArchitectureGuardTest`、`CloudAuthArchitectureGuardTest` 无库零私钥红线、`CloudSystemArchitectureGuardTest` 精简三壳以及全部 4 项扩展 `requiresExtensions: []` 跨扩展零耦合约束，Wave 3 (P2) 在共享内核、微服务桥接与双轨前端壳位收口以下 **5 项最小深接缝**：

```mermaid
flowchart LR
    subgraph Clients["分层双轨前端与外部渠道端"]
        WEB["自研端 admin-web · AI Chat / FileViewer / QRCode / SolidI18n"]
        VBEN["VBen 端 admin-web-vben · 零 atengk 包 / markdown-it / iframe / QRCode"]
        CHANNEL["微信支付 v3 与支付宝异步通知源"]
    end

    subgraph GW["ateng-solid-cloud-gateway（零 DB）"]
        G_ADMIN["业务与流式路由 · AI 300s SSE / Document 60s / I18n / Pay Admin"]
        G_PUB_I18N["solid-ext-i18n-public · exclude-paths 保留登录态 · 排 crypto/sign · ETag 304"]
        G_PUB_PAY["solid-ext-pay-notify · anonymous-only-paths · 排 crypto/sign · ApiKeyResolver 限流"]
    end

    subgraph Kernel["ateng-solid-server 共享内核与双态切片"]
        COMMON["ateng-solid-common SPI & Noop · SolidAiService / SolidDocumentService / SolidI18nTranslator / PayGatewayService"]
        BOOT_CACHE["Redis L2 + Pub/Sub · 驱动 ateng-boot-i18n 跨壳译文与渠道/模型热驱逐"]
        AUTH_SHELL["ateng-solid-cloud-auth · 挂 ext-i18n-runtime 零 DB 薄切片"]
    end

    subgraph ExtSys["bootstrap 与 ateng-solid-cloud-system（精简三壳）"]
        AI["ext-ai（10 表）"]
        DOC["ext-document（3 表）"]
        I18N["ext-i18n（2 表）"]
        PAY["ext-pay（6 表 · 下游 xss.exclude-urls）"]
    end

    WEB & VBEN --> G_ADMIN --> AI & DOC & I18N & PAY
    WEB & VBEN --> G_PUB_I18N --> I18N
    WEB & VBEN --> AUTH_SHELL
    CHANNEL --> G_PUB_PAY --> PAY
    AUTH_SHELL <--> BOOT_CACHE
    I18N --> BOOT_CACHE
    AI & DOC & I18N & PAY --> COMMON
```

1. **`ateng-solid-common/spi/ai` 极简 AI 服务 SPI 接缝（`ext-ai`）**：
   - 新增纯 Java `Serializable` 接口 **`SolidAiService`**（含 `default boolean isEnabled() { return false; }`、`chat(AiChatCommand)`、`searchKnowledge(AiKnowledgeSearchCommand)`、`renderPrompt(String promptCode, Map<String, Object> variables)`）及默认 **`NoopSolidAiService`**（`@ConditionalOnMissingBean`）；`ateng-solid-system-api` 保持**零增量**（直接复用既有 `RemoteRecipientService` 等契约），使内核/工作流/二开域零强耦合消费企业 AI 能力。
2. **`ateng-solid-common/spi/document` 极简文档服务 SPI 接缝（`ext-document`）**：
   - 新增纯 Java 零底座/Servlet 依赖接口 **`SolidDocumentService`**（含 `default boolean isEnabled() { return false; }`、`isPdfConvertAvailable()`、`renderTemplate(...)`、`governPdf(...)`、`convertDocxToPdf(...)`）及默认 **`NoopSolidDocumentService`**；可按需通过已有 `common/spi/task` `SolidAsyncTaskSubmitter` 桥接异步批处理（物理裁剪 `ext-task-center` 时退化为同步 `<= 20` 份小批量，严守 `requiresExtensions: []`）。
3. **`ateng-solid-common/spi/i18n` 极简动态翻译 SPI 接缝（`ext-i18n`）**：
   - 新增纯 Java 极简接口 **`SolidI18nTranslator`**（`default boolean isEnabled() { return false; }`、`translate`、`translateBatch`）及 **`NoopSolidI18nTranslator`**；仅于系统读侧路由 `/admin/auth/routes` 与动态字典 `/admin/system/dict/data/type/{dictType}` 的只读视图副本上受 `if (isEnabled())` 守护映射（零开销、零改核表 DDL、`ateng-solid-system-api` 零增量）。
4. **`ateng-solid-common/spi/pay` 统一支付网关 SPI 与可选事件桥接（`ext-pay`）**：
   - 新增纯 Java `Serializable` 接口 **`PayGatewayService`**（`default boolean isAvailable() { return false; }`、`unifiedPay` 覆盖 `NATIVE`/`JSAPI`/`H5`/`APP`/`PC_PAGE`/`MOCK`、`queryOrder`、`closeOrder`、`refund`、`queryRefund`）及 **`NoopPayGatewayService`**，直接面向远期 `mp`/`app`/`biz-*` 开放；
   - 支付/退款终态在事务提交后发布标准 `afterCommit` 领域事件（`PaySucceededEvent`、`PayRefundedEvent`、`PayClosedEvent`），并支持可选零耦合桥接既成 `OpenWebhookEventPublisher`（发布 `pay.order.succeeded`、`pay.refund.succeeded`）。
5. **双轨前端第 7 标准核心壳位 `'login-header-right'`（`ext-i18n`，同步修订 `ADR-0005`）**：
   - 双轨管理端登录页右上角（`<ThemeToggle />` 旁）同步增补标准核心壳位 `<SolidSlotOutlet target="login-header-right" />`（`order: 10`），登录后主框架顶栏复用 `'header-right'`（`order: 20`，位于 `ext-notice: 10` 与 `ext-task-center: 15` 之后），扩展未启用或被物理裁剪时零渲染、零占位。

---

## 3. 四项 Wave 3 (P2) 可插拔扩展架构蓝图

### 3.1 扩展 `ext-ai`（AI 知识库与企业助手，后端 `Spec 10D`）

- **三底座零新包共建与五元领域模型**：
  - 零新建底座模块，收敛为 **`ateng-boot-ai`×4 + `ateng-boot-milvus`×1 + `ateng-cloud-gateway`×1 + `@atengk/{ai-chat-vue,core}`×2** 共 8 项通用增强（`B82`–`B86`、`C25`、`U42`–`U43`）；
  - 五元领域模型收敛为：**`AiModel`**（`CHAT` / `EMBEDDING` / `RERANK`）、**`AiPrompt`**（版本化提示词模板）、**`AiKnowledgeBase`**（知识库 ➔ 文档 ➔ 切片）、**`AiAssistant`**（一等员工消费聚合：绑定默认模型 + 系统提示词 + `0~N` 知识库 + 温度/`topK`/上下文轮数/开场白 + 可见范围，内置默认「通用助手」）与 **`AiSession` / `AiMessage`**；
  - 同时支持**平台托管全局共享模型**（`tenant_id = 0` + `platform_shared = true`，仅平台超管维护、租户只读消费）与**租户私有 BYOK 模型**（密钥经 `@FieldEncrypt(failOnDecryptError = true)` + `StrictEncryptTypeHandler` 落库，复用只写不回显/掩码编辑范式）；`baseUrl` 默认经 `SsrfGuard` 阻断元数据与私网地址，仅通过运维级 YAML 白名单 `ateng.solid.ext.ai.allowed-internal-hosts` 受控放行内网自部署推理网关（vLLM / Ollama / OneAPI）。
- **双模检索、不可变模型绑定与零耦合摄取**：
  - 支持 `ateng.solid.ext.ai.vector-store.mode = db | milvus`（默认 `db`）：`db` 模式将切片文本与向量载荷持久化在 `ext_ai_kb_chunk`，懒加载至受控轻量余弦索引 + `Bm25KeywordRetriever` 混合检索（单库默认上限 `20,000` 切片防 OOM，重启不丢失）；`milvus` 模式按 `(collectionName, dimension)` 动态管理多集合并可选静态 `tenant_id` `PartitionKey`；支持 `HYBRID` 与 `BM25_ONLY`；
  - 知识库创建时锁定 `EMBEDDING` 模型与维度，严禁就地更换不同维度模型（仅支持整库异步重建后借 `index_version` 原子切换）；
  - 原件直连 `StorageOperations`（`requiresExtensions: []`，零耦合 `ext-file` 与 `ext-task-center`），遵循 `5MB` Multipart 限额（`<= 20MB` 超限走 S3 预签名或 Local 分片代理），由自持受控线程池 + `AsyncContext.wrap` 驱动 `PENDING` ➔ `INDEXING` ➔ `READY` / `FAILED`（`5m` 租约自愈）；`ateng-boot-document` 正式纳入 `SHARED_FOUNDATION_ASSETS`（`owners: ['ai', 'document']`）。
- **双层硬配额、脱敏审计、10 表 Flyway 与分层双轨 UI**：
  - 租户 + 用户双层硬配额拦截（含流式主动取消或断线部分 Token 结算回写），超限硬拒绝返回 `123xxx` 语义错码；`ext_ai_audit_log` 写入 PII 脱敏截断摘要（`<= 256` 字）与费用耗时，后台只读且每日 **`04:00`** 低峰清理默认超过 `90d`（`<= 0` 永久保留）的流水；个人会话按 `(tenant_id, user_id)` 强隐私隔离；
  - 独立双库 Flyway（`ext_ai`，顺位 **`220`**，历史表 `flyway_schema_history_ext_ai`，MySQL `MEDIUMTEXT`/PG `TEXT`）独占 **10 表**：7 张资产表（`BaseFullEntity` + `TenantAware<Long>`：`ext_ai_model`/`ext_ai_prompt`/`ext_ai_kb`/`ext_ai_kb_doc`/`ext_ai_assistant`/`ext_ai_session`/`ext_ai_quota_policy`）+ 3 张无软删流水表（`BaseIdEntity` + `TenantAware<Long>`：`ext_ai_kb_chunk`/`ext_ai_message`/`ext_ai_audit_log`）；变更经 Redis Pub/Sub 热驱逐并释放旧 `OkHttpClient`（无 Redis 退化 `60s` 本地 TTL）；
  - 单模块 **`ateng-solid-ext-ai`** 归口 `bootstrap` + `ateng-solid-cloud-system`；统一命名 SSE（`POST /admin/ext/ai/chat/stream` + `cancel/{streamId}`）；分层双轨 UI（自研端消费 `@atengk/ai-chat-vue` + 异步拆包 `vendor-ai-chat`/`vendor-mermaid`，VBen 端零 `@atengk/*` 按需异步引 `markdown-it` + `dompurify`）；独立一级菜单 **`62000 AI 中心`**（5 子菜单 `62100~62500`，种子 **`62000 ~ 62999`**）；错码 **`123000 ~ 123999`**、默认 `enabled=false`；Cloud 双路由 `solid-ext-ai-stream`（`order: -10`, `300s`）& `solid-ext-ai`（`60s`）；`prod` 4 项 Fail-Fast 守卫；Compose `EXT:AI_COMPOSE`（不默认拉 Milvus）；`e2e/` 配套本地纯 Node OpenAI Mock Server 闭环验收。

### 3.2 扩展 `ext-document`（文档模板套打与 PDF 治理，后端 `Spec 10B`）

- **三底座零新包共建与三元领域模型**：
  - 零新建底座模块，收敛为 **`ateng-boot-document`×4 + `ateng-cloud-gateway`×1 + `@atengk/{file-viewer-vue,print-vue}`×3** 共 8 项通用增强（`B78`–`B81`、`C24`、`U40`–`U41`），并复用既有 `B67` 前缀清理能力；
  - 三元模型收敛为：**`DocTemplate`**（`WORD_DOCX` 经 `poi-tl` 逆向抽取字段 Schema、**永久强制关闭 `SpringEL` 严防 RCE**，支持 `PDF_FORM` 与 `platform_shared`）+ **`DocVisualSeal`**（`8KB` 魔数白名单 `PNG`/`WEBP`、`<= 2MB`、`TENANT_PUBLIC` 仅管理员 vs `PERSONAL` 仅本人自用，**显式声明仅作视觉盖章不具法定电签效力**）+ **`DocRecord`**（不可篡改只读归档台账，参数快照剥离全部 PDF 口令）；
- **外置 Gotenberg 降级、同步防爆、安全通道与 3 表 Flyway**：
  - 默认 `gotenberg.enabled=false`，通过 `DocumentConverter#isAvailable()` 向前端透出 `pdfConvertAvailable`；未启用时 `.docx` 套打与全部纯 PDF 治理（水印/坐标与关键字盖章/骑缝章/涂黑脱敏/256-AES 加密/AcroForm 展平）100% 独立可用；启用时支持 **“.docx 套打 ➔ Gotenberg 转 PDF ➔ 可选叠加水印/盖章/加密”** 一步流式管线；
  - 单次同步 PDF 治理强限 **`<= 50` 页**、单文件输入 **`<= 20MB`**（模板与印章图直传，超 `5MB` Multipart 限额原件走 S3 预签名或 Local 受控分片代理）；批量套打打包 ZIP 通过既有 `common/spi/task` `SolidAsyncTaskSubmitter` 可选桥接 `ext-task-center`（缺失时退化 `<= 20` 份同步上限）；
  - 在线预览走同源后端鉴权流（防 IDOR、`inline` + `no-store` + `SAMEORIGIN`，隐藏桶址）；下载现签 `5m` 短 TTL 预签名 `attachment`；后端 `PdfTemplate` 物理水印与 256-AES 为唯一权威防泄密防线，前端水印/DLP 仅作警示辅助；
  - 独立双库 Flyway（`ext_document`，顺位 **`230`**，历史表 `flyway_schema_history_ext_document`）独占 **3 表**：`ext_doc_template`、`ext_doc_seal`、`ext_doc_record`（无软删）；每日 **`03:55`** Redis 锁按 `TRIAL_TEMP`（`24h`）/ `STANDARD`（`7d`）/ `PERMANENT`（永存）清理产物；涂黑/去密/重加密/盖章强制 `@OperateLog` 且三壳排除 PDF 口令字段；
  - 单模块 **`ateng-solid-ext-document`** 归口 `bootstrap` + `ateng-solid-cloud-system`；`ateng-boot-document` 正式纳入 `SHARED_FOUNDATION_ASSETS`（`owners: ['ai', 'document']`）；分层双轨 UI（自研端异步拆包 `DOCUMENT_CHUNK` 消费 `@atengk/file-viewer-vue` + `@atengk/print-vue`，构建同步 `public/file-viewer/` 且 Nginx 配 `location ^~ /file-viewer/ { try_files $uri =404; }`；VBen 端零 `@atengk/*` 以原生 `<iframe>` 预览打印 PDF）；`2000 基础配置` 下 **`63000 文档中心`**（4 Tab，种子 **`63000 ~ 63999`**）；错码 **`124000 ~ 124999`**、默认 `enabled=false`；Cloud 路由 `solid-ext-document`（`60s`）；Compose `EXT:DOCUMENT_COMPOSE` 挂载 `profiles: ["document-convert"]` 可选 `gotenberg/gotenberg:8`；`prod` 强制启动期 CJK 字体探活并校验已启用 Gotenberg URL；`e2e/` 配套本地 Mock Gotenberg HTTP Server 验收。

### 3.3 扩展 `ext-i18n`（企业动态多语言国际化治理，后端 `Spec 10C`）

- **新建纯技术底座与跨底座横切共建**：
  - 新建纯技术底座 **`ateng-boot-i18n`**（`B73`，错码 **`68001 ~ 68999`**，强依赖仅 `ateng-boot-core` + `spring-boot-autoconfigure`，提供 `I18nMessageLoader`、`I18nScopeResolver`、`DynamicMessageSource` L1+可选 Redis L2 Hash+Pub/Sub 含 `instanceId` 回环过滤失效+父级静态回退+ETag 摘要且**无 Redis 或 Redis 抖动时自动平滑降级为 L1+Loader 绝不阻塞全站**、`AtengLocaleResolver`、`I18nInvalidationBroadcaster` 与 `ErrorMessageResolver`）；
  - 协同 6 项通用增强：`ateng-boot-core` (`B74`)、`ateng-boot-web` (`B75`)、`ateng-cloud-dubbo` (`C22`)、`ateng-cloud-gateway` (`C23`)、`@atengk/{core,vue}` (`U38`) 与 `@atengk/element-plus` (`U39`，先聚焦完成 6 大高频核心组件接入)；
- **Cloud 零 DB 双切片、防双重翻译与零改核表 DDL**：
  - 拆分零 DB/零 Flyway 薄切片 **`ateng-solid-ext-i18n-runtime`**（同源装配至 `bootstrap` + `cloud-auth` + `cloud-system`），注册 `SolidExtensionDescriptor(id="i18n", exposeBeforeLogin=true)` 让 `GET /admin/auth/login-config` 原生透出开关态，并通过 `[tenantId, "0"]` `I18nScopeResolver` 共享 `ateng-boot-i18n` Redis L2 词条与 Pub/Sub 失效，坚守 `cloud-auth` 零 DB 与登录前零 Dubbo RPC 双红线；主模块 **`ateng-solid-ext-i18n`** 装配至 `bootstrap` + `cloud-system` 承载持久层、写穿广播与全量 REST；
  - `GlobalExceptionHandler` 仅对带 `messageKey`/`i18n:` 与 `args` 或未传自定义覆写文案的 `IResultCode` 异常做 `error.{code}` 动态译文替换，**保留业务层显式传入的自定义动态拼接文案**防误覆盖与跨服双重改写；
  - **严禁改 `sys_menu` / `sys_dict_data` DDL**：管理态 CRUD 保持原文编辑；仅 `/admin/auth/routes`（`menu.{id}.title`）与 `/admin/system/dict/data/type/{dictType}`（`dict.{dictType}.{dictValue}`）在**只读视图副本**上经 `common/spi/i18n` `SolidI18nTranslator` 按 `Locale` 映射，**严禁将单语种译文回写污染 `DictDataCache`（`dict:{dictType}`）**；静态枚举 `/admin/system/enums` 由 `EnumDictionaryRegistry` 订阅失效事件实时刷新；
- **2 表双库 Flyway、公开协议、`login-header-right` 壳位与双轨 1:1 热切换**：
  - 独立双库 Flyway（`ext_i18n`，顺位 **`240`**）独占 **2 表**：`ext_i18n_language`（平台 `tenant_id=0` 集中维护、预置 `zh-CN`/`en-US`）与 `ext_i18n_message`（平台基线 + 租户覆写合并视图、删除覆写即还原基线、按基准语种筛查缺失行内补译、防原型污染 JSON & Excel 批量导入导出）；
  - `/public/ext/i18n/languages` 与 `/bundle` 标注 `@Anonymous`，在网关纳入 **`exclude-paths`（非 `anonymous-only-paths`）** 并排 `crypto`/`sign`，同时支持未登录回平台基线与已登录按 `satoken-admin` 返回租户合并包（`tenantId` 纳入强 `ETag` 支持 `If-None-Match` ➔ `304`）；
  - 双轨 1:1 对称：自研端保留存量页面静态中文，新增轻量响应式 `useSolidI18n`（含 `CacheStorage` ETag 快照）联动 `<el-config-provider>`、`getLocale` 请求头与 `provideAtengLocale`；VBen 端保持原生 `languageToggle=false` 由扩展接管并同步 `setSupportLanguages`，且**在 `createAppMessageLoader` 内挂入远端动态词条深度合并钩子**规避 `setLocaleMessage` 切语覆盖暗坑；`2000 基础配置` 下 **`64000 多语言管理`**（双 Tab，种子 **`64000 ~ 64999`**）；业务错码 **`125000 ~ 125999`**；Cloud 路由 `solid-ext-i18n-public`（`order: -10`）& `solid-ext-i18n`；`prod` Cloud 态校验 `StringRedisTemplate`（单体允许降级告警）；Compose `EXT:I18N_COMPOSE`。

### 3.4 扩展 `ext-pay`（统一商业支付中心，后端 `Spec 10A`）

- **底座共建边界与商户双模加密托管**：
  - 零新建底座模块，**`ateng-cloud` 与 `ateng-ui` 保持零代码改造**；聚焦 `ateng-boot-pay` 2 项通用增强（`B76` 动态 `PayMerchantConfigProvider` 懒加载 + 按键热驱逐 + `fallbackToDefault = false` 开关彻底消除未命中/停用回退默认商户串账风险；`B77` 回调防重锁拼入 `merchantKey`、禁用无参默认路由开关、`CurrencyUtil.validateAmount` 对齐 `stripTrailingZeros()` 及可选 `PayContextSnapshotProvider`）；同步扩展根仓 `scripts/customize/extensions-manifest.mjs` 为 `@atengk/barcode-vue` 增加前端共享引用计数 **`barcode-qrcode`（`owners: ['auth-mfa', 'pay']`）**；
  - 微信支付 v3 同时支持平台公钥模式（推荐）与自动平台证书模式；支付宝同时支持普通公钥与公钥证书模式；保存前强校验私钥必须 **PKCS#8**（拒绝旧 PKCS#1）、证书必须标准 **X.509 PEM**；`secret_config_json` 走 `@FieldEncrypt(failOnDecryptError = true)` + `StrictEncryptTypeHandler`；前端 100% 复用 `ext-message` 只写/掩码抽屉（零明文出网，编辑走 `mergeSecrets`），配置变更/停用经 Redis Pub/Sub 集群热驱逐（无 Redis 退化本地刷新）。
- **防伪回调与四处零篡改围栏、防超退状态机、日终对账与多端 SPI**：
  - 强制禁用底座内置 `PayWebhookController`（`ateng.boot.pay.callback.enabled=false`）；`ext-pay` 自建 `@Anonymous` 端点 **`POST /public/ext/pay/notify/{channel}/{notifyToken}`**，每商户生成全局唯一不可预测 **24 位 URL-safe 高熵 `notifyToken`** 防枚举；先验商户与所属租户可用性，再绑定 `TenantContextHolder` 并以逻辑键 `extpay:t{tenantId}:{merchantCode}` 委托 `PayCallbackHandler` 完成官方验签解密与全量写 `ext_pay_notify_log`；
  - **四处零篡改围栏**：① 网关 `anonymous-only-paths`；② 网关 `crypto.exclude-paths`；③ 网关 `sign.exclude-paths` + `RequestRateLimiter`（`#{@apiKeyResolver}` 按 `<Path>_<IP>` 限流）；④ 下游 Servlet `ateng.boot.web.xss.exclude-urls` 排除 `/public/ext/pay/notify/**`；
  - 全局唯一平台 `payOrderNo`/`refundNo` 作为外发 `outTradeNo`/`outRefundNo`；金额元存 `DECIMAL(12,2)` 并按 `stripTrailingZeros()` 校验 `<= 2` 位小数；订单 `WAITING` ➔ `SUCCESS` / `CLOSED` / `EXPIRED`（CAS + `@Version` + `PayLockManager` 回调幂等）；退款 `PENDING` ➔ `SUCCESS` / `FAILED`（单订单锁内强校 `refunded + pendingRefund + currentRefund <= paidAmount` 严防超退）；`MOCK` 渠道在 `ext-pay` 适配层 `MockPayChannelExecutor` 实现离线沙箱扫码模拟且生产硬锁 `allow-mock-in-prod = false` + Fail-Fast；
  - 内置 `@Scheduled(cron = "0 30 2 * * ?")` + 可选 Redis 锁零耦合 `ext-job-local` 调度日终 T-1 对账，经 `PayBillParser` O(1) 流式解析 GZIP/ZIP/CSV 账单归类差异并支持手工补账/核销；`ateng-solid-common/spi/pay` 暴露极简深接口 **`PayGatewayService`** + `Noop`、`afterCommit` 领域事件及可选 `OpenWebhookEventPublisher` 桥接。
- **6 表 Flyway、`65000` 菜单、双轨 1:1 与单模块三壳部署**：
  - 独立双库 Flyway（`ext_pay`，顺位 **`250`**，历史表 `flyway_schema_history_ext_pay`）建 **6 表**：`ext_pay_merchant`、`ext_pay_order`（`@Version`）、`ext_pay_refund`（`@Version`）、`ext_pay_notify_log`（无软删、只读、`04:05` Redis 锁清理默认 `90d` 可设 `<= 0` 永存）、`ext_pay_reconcile_batch`（无软删）、`ext_pay_reconcile_diff`；三壳审计排除表追加全部支付密钥/证书参数；
  - 单模块 **`ateng-solid-ext-pay`** 归口 `bootstrap` + `ateng-solid-cloud-system`（`ArchitectureGuardTest` 强制 `/public/ext/pay/notify/**` 标注 `@Anonymous`）；Cloud 双路由 `solid-ext-pay-notify`（`order: -10`）& `solid-ext-pay-admin`（`order: 0`）；`ExtPayProdFailFastGuard` 强校加密主密钥、`StringRedisTemplate` 与 `allow-mock-in-prod = false`；`2000 基础配置` 下 **`65000 支付中心`**（5 Tab + 沙箱收银测试弹窗，双轨 1:1 对称：自研端 `@atengk/barcode-vue/qrcode` 受 `barcode-qrcode` 计数保护，VBen 端用 `antdv-next` `<QRCode>`；种子 **`65000 ~ 65999`**，错码 **`126000 ~ 126999`**，默认 `enabled=false`）；Compose `EXT:PAY_COMPOSE`；`e2e/` 配套离线全闭环与 `auth-mfa` 裁剪交叉回归。

---

## 4. 全局配额终审矩阵、共享裁剪清单与 `e2e/` 验收矩阵

### 4.1 全局配额终审矩阵（均默认 `enabled=false`、`requiresExtensions: []`）

| 扩展 ID / 后端模块 | Cloud 归口与桥接 | 网关路由与放行策略 | 表 / Flyway / 菜单种子 | 错码段（业务 / 底座） | 默认开关、定时与裁剪围栏 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **`ai`**<br>`ateng-solid-ext-ai` | `cloud-system` | `solid-ext-ai-stream` (`/admin/ext/ai/chat/stream`, `order: -10`, `300s`)<br>`solid-ext-ai` (`/admin/ext/ai/**`, `60s`, 零白名单) | 10 表 (`ext_ai_{model,prompt,kb,kb_doc,kb_chunk,assistant,session,message,quota_policy,audit_log}`)<br>Flyway `ext_ai` (`220`)<br>一级 **`62000 AI 中心`** (`62100`~`62500`, 号段 `62000~62999`) | `123000 ~ 123999`<br>（零新建底座包） | `ateng.solid.ext.ai.enabled=false`<br>`04:00` 审计 `90d` 清理<br>`EXT:AI_COMPOSE` / `AI_{DEP,CFG}`（含 `document` 计数） |
| **`document`**<br>`ateng-solid-ext-document` | `cloud-system` | `solid-ext-document` (`/admin/ext/document/**`, `60s`, 零白名单) | 3 表 (`ext_doc_{template,seal,record}`)<br>Flyway `ext_document` (`230`)<br>`2000` 下 **`63000 文档中心`** (4 Tab, 号段 `63000~63999`) | `124000 ~ 124999`<br>（零新建底座包） | `ateng.solid.ext.document.enabled=false`<br>`03:55` 三级产物清理<br>`EXT:DOCUMENT_COMPOSE`（可选 `document-convert` profile） / `DOCUMENT_{DEP,CFG}`（含 `document` 计数） |
| **`i18n`**<br>`ateng-solid-ext-i18n-runtime` + `ateng-solid-ext-i18n` | `runtime` 挂 `cloud-auth` & `cloud-system`<br>主模块挂 `cloud-system` | `solid-ext-i18n-public` (`/public/ext/i18n/**`, `order: -10`, **`exclude-paths`** + 排 `crypto`/`sign` + `ETag`/`304`)<br>`solid-ext-i18n` (`/admin/ext/i18n/**`, `order: 0`) | 2 表 (`ext_i18n_{language,message}`)<br>Flyway `ext_i18n` (`240`)<br>`2000` 下 **`64000 多语言管理`** (2 Tab, 号段 `64000~64999`) + 第 7 壳位 `'login-header-right'` & `header-right`(`20`) | `125000 ~ 125999`<br>`ateng-boot-i18n`: **`68001 ~ 68999`** | `ateng.solid.ext.i18n.enabled=false`<br>`EXT:I18N_COMPOSE` / `I18N_{DEP,CFG}`（含双切片与公共路径） |
| **`pay`**<br>`ateng-solid-ext-pay` | `cloud-system` | `solid-ext-pay-notify` (`/public/ext/pay/notify/**`, `order: -10`, **`anonymous-only-paths`** + 排 `crypto`/`sign` + `ApiKeyResolver` 限流 + 下游 `xss.exclude-urls`)<br>`solid-ext-pay-admin` (`/admin/ext/pay/**`, `order: 0`) | 6 表 (`ext_pay_{merchant,order,refund,notify_log,reconcile_batch,reconcile_diff}`)<br>Flyway `ext_pay` (`250`)<br>`2000` 下 **`65000 支付中心`** (5 Tab + 沙箱弹窗, 号段 `65000~65999`) | `126000 ~ 126999`<br>（零新建底座包） | `ateng.solid.ext.pay.enabled=false`<br>`02:30` T-1 对账 · `04:05` `90d` 通知清理<br>`EXT:PAY_COMPOSE`（含 `allow-mock-in-prod=false`） / `PAY_{DEP,CFG}`（含 `barcode-qrcode` 计数） |

### 4.2 `extensions-manifest.mjs` 共享引用计数与 Compose 围栏

1. **新增 `SHARED_FOUNDATION_ASSETS` 两项共享资产**：
   - **后端 `document`（`ateng-boot-document`）**：`owners: ['ai', 'document']` —— `ext-ai` RAG 解析依赖 `ateng-boot-document` 中的 PDFBox / POI-TL 类库，`ext-document` 消费核心模板套打与 PDF 治理，仅当 `ai` 与 `document` 均被裁出时方允许移除 `hostDependencies` 与配置围栏；
   - **前端 `barcode-qrcode`（`@atengk/barcode-vue`）**：扩展 `SharedFoundationAssetSpec` 支持 `adminWebPackageDependencies` 与 `anchorsExclusionPatterns` 引用计数撤除，设置 `owners: ['auth-mfa', 'pay']`，并同步从 `auth-mfa.adminWeb.packageDependencies` 中移出该独占声明，确保单独裁掉 `auth-mfa` 而保留 `ext-pay` 时不误删 `@atengk/barcode-vue`。
2. **容器编排围栏**：`deploy/compose/.env.example` 与 `compose*.yaml` 新增 `SOLID_EXT_AI_ENABLED=false`、`SOLID_EXT_DOCUMENT_ENABLED=false`、`SOLID_DOCUMENT_GOTENBERG_ENABLED=false`、`SOLID_EXT_I18N_ENABLED=false`、`SOLID_EXT_PAY_ENABLED=false`、`SOLID_EXT_PAY_ALLOW_MOCK_IN_PROD=false`，分别受 `EXT:{AI,DOCUMENT,I18N,PAY}_COMPOSE` 包裹，不默认拉起外部 Milvus 与 Gotenberg 重型容器（Gotenberg 仅归属可选 Compose `profiles: ["document-convert"]`）。

### 4.3 `e2e/` 离线零密钥黑盒验收与裁剪回归矩阵

| 验证配置档 | 核心验证目标与必备检查点 |
| :--- | :--- |
| **`ext=off`（纯内核零回归）** | 一级 **`62000 AI 中心`** 及 **`63000~65000`** 菜单均隐身、登录页与顶栏无语言切换器、`login-config` 无 `"i18n"`、`/admin/ext/{ai,document,i18n,pay}/**` 与 `/public/ext/{i18n,pay/notify}/**` 均未挂载/拒止；核心认证、字典、枚举、组织 RBAC 及 Wave 1~3(P1) 既有回归全绿。 |
| **`ext=on`（Wave 3 P2 全栈双态双端，零外部密钥/重型容器）** | ① **`ext-pay`**：Mock 商户创建与只写掩码编辑（禁 PKCS#1/非法 PEM）➔ 沙箱二维码生成与经 `/public/ext/pay/notify/mock/{notifyToken}` 模拟回调 ➔ 重复回调幂等 ➔ 部分退款与并发超退拦截 ➔ 停用租户/伪造回调拒止 ➔ 离线 CSV/ZIP `PayBillParser` 对账差异与人工核销 ➔ `prod` `allow-mock-in-prod=true` 启动 Fail-Fast ➔ 双轨 1:1 对称；<br>② **`ext-document`**：禁 `SpringEL` Word 套打 ➔ `TENANT_PUBLIC`/`PERSONAL` 印章隔离 ➔ 离线 Pure-PDF 水印/坐标+骑缝盖章/涂黑/256-AES 与剥离口令只读记录 ➔ `<=50` 页/防 Zip 炸弹护栏 ➔ 同源预览流 + 5m 下载 ➔ 本地 Node Mock Gotenberg HTTP Server 一步转 PDF 管线 ➔ 分层双轨 UI 对称；<br>③ **`ext-i18n`**：登录页 `'login-header-right'` 切 `en-US` 错密触发 `cloud-auth` 零 DB 英文报错（保留动态自定义文案不误改写）➔ 登录后 Dubbo 透传 `Locale` 返回英文菜单 ➔ `/system/dict/data/type/*` 读侧翻译且切回 `zh-CN` 证 `DictDataCache` 零污染 ➔ 修改枚举译文热刷新 ➔ 租户覆写还原平台基线与 `ETag`/`304` ➔ VBen 切语不覆写热词条与自研 `<el-config-provider>` + `AtengTable` 同步切语；<br>④ **`ext-ai`**：本地 Node OpenAI Mock Server（SSE/Embeddings/Rerank）下 BYOK `@FieldEncrypt` 密钥脱敏 ➔ 直连存储异步摄取 ➔ `db` 模式 RAG 混合检索与 `[1]` 引用溯源 ➔ 思考链命名 SSE + 取消生成估算扣费 ➔ 租户+用户双层配额拦截 ➔ IDOR 防护 ➔ 脱敏只读审计 ➔ 分层双轨 UI。 |
| **`customize.sh --mode full` 裁剪回归** | 验证 P2 四项独立/组合物理裁剪：重点验证 `ai × document` 双裁时方移出 `ateng-boot-document`、单裁 `auth-mfa` 保留 `pay` 时 `@atengk/barcode-vue` 完好留存（双裁方移出）、`ext-i18n` 双切片及 `'login-header-right'` 壳位全净除、`guards.mjs` 零残留且全端构建与 ArchUnit 全绿。 |

---

## 5. 三大底座通用新建与增强台账（24 项已建单清单）

严格遵守 [`ADR-0004`](../adr/0004-foundation-driven-framework-coevolution.md) 与 [`foundation-first-gate.md`](../agents/foundation-first-gate.md)，以下 **24 项** 均保持 100% 脱离上层项目约定，已向三大上游仓库正式提交通用新建 / 增强 / 缺陷修复 Issue（外部三底座仓库源码保持 100% 零修改）：

### 5.1 `atengk/ateng-boot`（14 项：`B73` ~ `B86`）

| 编号 | 模块 / 类型 | 服务扩展 | 上游 Issue | 核心通用契约与改造摘要 |
| :---: | :--- | :--- | :---: | :--- |
| **`B73`** | **`ateng-boot-i18n`**（新建模块） | `ext-i18n` | [`#1257`](https://github.com/atengk/ateng-boot/issues/1257) | 纯技术动态国际化 Starter（`I18nResultCode` `68001~68999`）：`I18nMessageLoader`/`I18nScopeResolver` SPI、`DynamicMessageSource`（L1+可选 Redis L2 Hash+Pub/Sub 含 `instanceId` 回环过滤失效+父级静态回退+ETag 摘要+无 Redis/异常平滑降级）、`AtengLocaleResolver`、`I18nInvalidationBroadcaster` 与 `ErrorMessageResolver` |
| **`B74`** | `ateng-boot-core`（增强） | `ext-i18n` | [`#1258`](https://github.com/atengk/ateng-boot/issues/1258) | `LocaleAsyncContextSnapshotProvider`（跨异步线程保留 `LocaleContextHolder`）、`MessageHeaderConstants.ACCEPT_LANGUAGE`、`BusinessException` 可选 `messageKey`/`args` 与自定义覆写标记 |
| **`B75`** | `ateng-boot-web`（增强） | `ext-i18n` | [`#1259`](https://github.com/atengk/ateng-boot/issues/1259) | `GlobalExceptionHandler` 可选挂载 `ErrorMessageResolver` SPI（兼顾保留自定义动态文案防误覆写与 Validation 解析）+ `EnumDictionaryRegistry#clearLocalizedCache` 与刷新事件监听 |
| **`B76`** | `ateng-boot-pay`（阻断增强 1） | `ext-pay` | [`#1260`](https://github.com/atengk/ateng-boot/issues/1260) | `NamedMerchantRegistry` 懒加载 `PayMerchantConfigProvider` SPI、`unregister`/`evict(key)` 与 `fallbackToDefault=false` 防串户回退开关；微信/支付宝模板、`WechatAutoCertificateManager` 与 `PayKeyLoader` 按键热驱逐与重建 |
| **`B77`** | `ateng-boot-pay`（增强 2） | `ext-pay` | [`#1261`](https://github.com/atengk/ateng-boot/issues/1261) | `PayCallbackHandler` 防重锁拼入 `merchantKey` 并在结果透出命中键、`PayWebhookController` 禁无参默认路由开关、`CurrencyUtil.validateAmount` `stripTrailingZeros()` 对齐与可选 `PayContextSnapshotProvider` |
| **`B78`** | `ateng-boot-document`（缺陷修复 1） | `ext-document` | [`#1262`](https://github.com/atengk/ateng-boot/issues/1262) | 修复 `DocumentFontResolver.loadType0Font` 单文件 `.ttf`/`.otf` 中文字体硬编码 `embedSubset=false` 膨胀缺陷并新增 `WatermarkOptions.customFontPath` |
| **`B79`** | `ateng-boot-document`（缺陷修复 2） | `ext-document` | [`#1263`](https://github.com/atengk/ateng-boot/issues/1263) | 修复 `PdfTemplate` `drawStampImageOnPage`/`stampCrossPageSeal` 适配 `CropBox` + `90°/180°/270°` `/Rotate` 坐标变换 + `KeywordStampOptions.ignoreCase` |
| **`B80`** | `ateng-boot-document`（安全加固 3） | `ext-document` | [`#1264`](https://github.com/atengk/ateng-boot/issues/1264) | `WordTemplate` 可配 OOXML Zip 炸弹守卫（`ZipSecureFile`）、`PdfTemplate` 多操作最大页数防爆上限、`SecurityOptions` 源文档打开口令与 `RedactOptions` 元数据剥离 |
| **`B81`** | `ateng-boot-document`（增强 4） | `ext-document` | [`#1265`](https://github.com/atengk/ateng-boot/issues/1265) | `DocumentConverter#isAvailable()` 无异常探测及 `GotenbergDocumentConverter` 响应体积上限、禁 HTTP 3xx 自动重定向与透传参数重载 |
| **`B82`** | `ateng-boot-ai`（增强 1） | `ext-ai` | [`#1266`](https://github.com/atengk/ateng-boot/issues/1266) | `AiModelRegistry`/`EmbeddingModelRegistry` 懒加载 SPI、TTL/LRU 驱逐回收 `OkHttpClient` 连接池与线程、`OpenAiModelFactory` 监听/流取消绑定辅助、`PromptRegistry` 多租户键与刷新钩子 |
| **`B83`** | `ateng-boot-ai`（修复与增强 2） | `ext-ai` | [`#1267`](https://github.com/atengk/ateng-boot/issues/1267) | 修复 `RedisAiQuotaChecker#buildKey` 漏拼 `modelName` 串表缺陷；`AiQuotaChecker`/`AiRateLimiter` 补 `userId` 维度、动态策略解析与消费结算 SPI |
| **`B84`** | `ateng-boot-ai`（增强 3） | `ext-ai` | [`#1268`](https://github.com/atengk/ateng-boot/issues/1268) | 流式动态路由 `DynamicRoutingStreamingChatLanguageModel` 补齐护栏/缓存与取消/报错部分 Token 结算、兼容 `delta.reasoning_content` 与 `SseTokenStreamBridge` 可配 `X-Accel-Buffering: no` |
| **`B85`** | `ateng-boot-ai`（安全修复与增强 4） | `ext-ai` | [`#1269`](https://github.com/atengk/ateng-boot/issues/1269) | 修复 `RagIngestionTemplate#checkDocumentHashExists`/`#deleteDocument` 漏拼 `tenant_id` 安全缺陷、单文档字节上限防 OOM、`VectorStoreProvider` SPI 与 `Bm25KeywordRetriever` 分片辅助 |
| **`B86`** | `ateng-boot-milvus`（增强） | `ext-ai` | [`#1270`](https://github.com/atengk/ateng-boot/issues/1270) | 禁用时不抢占 `@Primary EmbeddingStore` 与 `/actuator/health`、支持 `(collectionName, dimension)` 动态多集合管理及可选原生 `tenant_id` 静态 `PartitionKey` |

### 5.2 `atengk/ateng-cloud`（4 项：`C22` ~ `C25`）

| 编号 | 模块 / 类型 | 服务扩展 | 上游 Issue | 核心通用契约与改造摘要 |
| :---: | :--- | :--- | :---: | :--- |
| **`C22`** | `ateng-cloud-dubbo`（增强） | `ext-i18n` | [`#223`](https://github.com/atengk/ateng-cloud/issues/223) | `DubboContextPropagationFilter` 双向透传 `LocaleContextHolder`（`propagate-locale=true` + `finally` 还原清理），打通 `cloud-auth ➔ cloud-system` 跨服语种 |
| **`C23`** | `ateng-cloud-gateway`（增强） | `ext-i18n` | [`#224`](https://github.com/atengk/ateng-cloud/issues/224) | `GatewaySignGuardFilter#shouldSkipResponseSign` 补全跳过 `304 NOT_MODIFIED` 与 `204 NO_CONTENT`（对齐 `GatewayCryptoFilter`） |
| **`C24`** | `ateng-cloud-gateway`（增强） | `ext-document` | [`#225`](https://github.com/atengk/ateng-cloud/issues/225) | `GatewayMediaTypeUtils#isBinaryOrStreamingContentType` 补放行非脚本栅格图像白名单（`png`/`jpeg`/`gif`/`webp`/`bmp`，严禁 `image/*` 与 `svg+xml`）及 `application/msword` |
| **`C25`** | `ateng-cloud-gateway`（增强） | `ext-ai` | [`#226`](https://github.com/atengk/ateng-cloud/issues/226) | 为 `text/event-stream` 流式响应自动补全/透传 `X-Accel-Buffering: no` 与 `Cache-Control: no-cache, no-transform` 并补齐 `POST` SSE 契约测试 |

### 5.3 `atengk/ateng-ui`（6 项：`U38` ~ `U43`）

> 注：`ateng-ui` 增强仅直接服务自研端（`ateng-solid-admin-web`）；VBen 端严守 `ADR-0010` 零 `@atengk/*` 约束，基于 `@vben/*` + `antdv-next` 按同等契约 1:1 / 分层对称自建。

| 编号 | 包 / 类型 | 服务端 | 上游 Issue | 核心通用契约与改造摘要 |
| :---: | :--- | :--- | :---: | :--- |
| **`U38`** | `@atengk/core` & `@atengk/vue`（增强） | 自研端 `ext-i18n` | [`#409`](https://github.com/atengk/ateng-ui/issues/409) | `HttpClientOptions#getLocale` 自动注入 `Accept-Language`，`@atengk/vue` 全局上下文暴露可选响应式 `locale` |
| **`U39`** | `@atengk/element-plus`（增强） | 自研端 `ext-i18n` | [`#410`](https://github.com/atengk/ateng-ui/issues/410) | 新建轻量零依赖 `AtengLocaleContext` / `provideAtengLocale`（不传保持 100% 中文默认）并优先完成 `AtengTable`/`AtengQueryForm`/`AtengUpload`/`AtengExcelFeedback`/`AtengExcelExport`/`AtengDialog` 6 大核心组件接入 |
| **`U40`** | `@atengk/file-viewer-vue`（修复+增强） | 自研端 `ext-document` | [`#411`](https://github.com/atengk/ateng-ui/issues/411) | `scripts/sync-assets.mjs` 补齐 `cmaps/`/`wasm/`/`standard_fonts/` 目录同步；`fetchRemoteFileStream` 支持 `maxSizeBytes` 流式前哨中止与同源自适应 `auth: 'auto'` |
| **`U41`** | `@atengk/print-vue`（增强） | 自研端 `ext-document` | [`#412`](https://github.com/atengk/ateng-ui/issues/412) | 将 `PdfExportDriver`（`jspdf` + `html2canvas`）与 `LodopDriver` 改造为按需动态 `import()` 懒实例化或拆分 `./pdf`/`./lodop` 轻量子路径入口 |
| **`U42`** | `@atengk/ai-chat-vue` & `@atengk/core`（修复+增强 1） | 自研端 `ext-ai` | [`#413`](https://github.com/atengk/ateng-ui/issues/413) | `UseAiChatOptions` 支持注入自定义 `StreamClient`、修复 `regenerate`/`editMessage` 丢头/体与 `attachments` 丢失、`onMessage` 消费命名 `SseEvent.event` 多路分流（拦截 `"[DONE]"`） |
| **`U43`** | `@atengk/ai-chat-vue`（增强 2） | 自研端 `ext-ai` | [`#414`](https://github.com/atengk/ateng-ui/issues/414) | `ChatMessage` 增量 `citations`/`retrievedDocs` 与 `#citations` 作用域插槽、`useAiChat`/`useAiChatSessions` 全面 `async/await` 兼容 `Promise` 形态 `StorageAdapter` |

---

## 6. 下游实施顺位（`Spec 10A ➔ 10B ➔ 10C ➔ 10D`）、总路线图收官与发版锁版硬门禁

按照 **「先轻后重、共享资产优先铺路、新建底座与重型模块压轴；每项均严格先建/改对应底座并刷新本地 `-SNAPSHOT`/`yalc` ➔ 再拆详规 Spec ➔ 编码与离线 E2E 验收」** 原则排定下游实施顺位：

1. **`Spec 10A` — `ext-pay`（首波推进）**：
   - **前置底座准入**：零新建底座、云/UI 零代码改造，仅须待 **`B76`**、**`B77`** 在 `ateng-boot dev` 闭环刷新 `-SNAPSHOT`；优先落地 `common/spi/pay`、`ateng-solid-ext-pay`、双路由四围栏、离线 `MOCK` E2E 以及根仓 `barcode-qrcode` 前端共享引用计数。
2. **`Spec 10B` — `ext-document`（第二波推进）**：
   - **前置底座准入**：须待 **`B78`~`B81`**（与已就绪 `B67`）、**`C24`** 与 **`U40`~`U41`** 刷新本地 `-SNAPSHOT` / `yalc`；落地 `common/spi/document`、`ateng-boot-document` `SHARED_FOUNDATION_ASSETS`（`owners: ['ai', 'document']`）为 `ext-ai` 铺路、纯 PDF 治理与 Mock Gotenberg 离线 E2E。
3. **`Spec 10C` — `ext-i18n`（第三波推进）**：
   - **前置底座准入**：须待唯一新建底座 **`B73`**（`ateng-boot-i18n`）+ 横切增强 **`B74`~`B75`**、**`C22`~`C23`**、**`U38`~`U39`** 刷新就绪；落地零 DB `ext-i18n-runtime`、主模块、第 7 壳位 `'login-header-right'` 与双轨 1:1 热切换（顺带覆盖前述扩展菜单、错码与枚举译文回归）。
4. **`Spec 10D` — `ext-ai`（第四波压轴收官）**：
   - **前置底座准入**：须待 **`B82`~`B86`**、**`C25`** 与 **`U42`~`U43`** 刷新就绪；落地 `common/spi/ai`、`ateng-solid-ext-ai` 10 表、`db`/`milvus` 双模向量与命名 SSE、复用 `ateng-boot-document` 共享资产与本地 OpenAI Mock E2E。
5. **总路线图正式收官与发版锁版硬门禁**：
   - 至此，[`atengk/ateng-solid#190`](https://github.com/atengk/ateng-solid/issues/190) 所规划的 **P0 ➔ P1 ➔ P2 全 12 项可插拔扩展**（`Spec 8A~8D`、`Spec 9A~9D`、`Spec 10A~10D`）已全部完成三底座一手源码调研、架构拍板、总蓝图定稿与三大底座 63 项通用新建/增强建单（Wave 3 P0 21 项 + P1 18 项 + P2 24 项，外加实测补充项），总路线图已完成使命并随 [`#279`](https://github.com/atengk/ateng-solid/issues/279) 一并正式关闭；
   - 严守 [`foundation-first-gate.md`](../agents/foundation-first-gate.md)：`dev` 分支允许携带 `-SNAPSHOT` / `yalc` 推进下游 Spec 编码、测试与关单；**任何向 `main` 合入与正式发版前，必须待 `ateng-boot`、`ateng-cloud`、`ateng-ui` 发布递进正式版本并回写锁版配置**。
