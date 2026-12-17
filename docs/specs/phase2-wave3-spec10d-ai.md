# 第二阶段 Wave 3 详细实施规格 — Spec 10D：AI 知识库与企业助手 (`ext-ai`)

> **文档状态**：`已定稿 · B82~B86 (ateng-boot 1.2.2-SNAPSHOT)、C25 (ateng-cloud 1.1.2-SNAPSHOT) 与 U42~U43 (ateng-ui local yalc) 已在三底座 dev 闭环刷新就绪，可按 T0 ~ T6 依次推进实现（合入 main 前仍须锁回底座正式版）`（依据 [`AGENTS.md`](../../AGENTS.md) 重型任务门禁）。
>
> **上游蓝图与决策真源**：[Wave 3 (P2) 总蓝图](./phase2-wave3-p2-extensions-blueprint.md) · [P2-1 AI 知识库与企业助手三底座调研](./_research/phase2-wave3-p2-ai-foundations.md) · [`ADR-0005`（可插拔扩展模型）](../adr/0005-kernel-plus-pluggable-extensions.md) · [`ADR-0008`（脚手架脱壳与引用计数裁剪）](../adr/0008-scaffold-customization-and-agent-handoff.md) · [`ADR-0010`（双轨管理端架构）](../adr/0010-dual-admin-web-vben-architecture.md) · [`ADR-0027`（AI 知识库与企业助手架构决策）](../../ateng-solid-server/docs/adr/0027-ext-ai-multi-model-rag-and-quota-architecture.md) · [`contracts.md`](../agents/contracts.md) · [`foundation-enhancements-checklist.md`](./foundation-enhancements-checklist.md)
>
> **关联路线图与上游底座单**：Spec 主工单 [`atengk/ateng-solid#308`](https://github.com/atengk/ateng-solid/issues/308) · 总路线图 [`atengk/ateng-solid#190`](https://github.com/atengk/ateng-solid/issues/190) · 调研单 [`#271`](https://github.com/atengk/ateng-solid/issues/271) · Wave 3 P2 收口单 [`#279`](https://github.com/atengk/ateng-solid/issues/279) · 后端底座 [`B82` (`atengk/ateng-boot#1266` / `#1275`~`#1278`)](https://github.com/atengk/ateng-boot/issues/1266)、[`B83` (`#1267` / `#1279`)](https://github.com/atengk/ateng-boot/issues/1267)、[`B84` (`#1268`)](https://github.com/atengk/ateng-boot/issues/1268)、[`B85` (`#1269`)](https://github.com/atengk/ateng-boot/issues/1269)、[`B86` (`#1270`)](https://github.com/atengk/ateng-boot/issues/1270) · 云底座 [`C25` (`atengk/ateng-cloud#226`)](https://github.com/atengk/ateng-cloud/issues/226) · 前端底座 [`U42` (`atengk/ateng-ui#413`)](https://github.com/atengk/ateng-ui/issues/413)、[`U43` (`#414`)](https://github.com/atengk/ateng-ui/issues/414)

---

## 1. 范围收敛、模块边界与明确非目标

### 1.1 本期交付范围（Spec 10D）

1. **共享内核纯 Java `spi/ai` 契约与宿主机安全围栏（`ateng-solid-common` + 三壳宿主）**：
   - 在 `ateng-solid-common` 新增 `io.github.atengk.solid.common.spi.ai` 包与 `AiCommonAutoConfiguration`（纯 Java 零 `ateng-boot-ai` / `ateng-boot-milvus` / `jakarta.servlet` / ORM / Dubbo 依赖；所有命令/结果实现 `Serializable`；全部枚举严禁实现 `IBaseEnum`），暴露 `SolidAiService`（`isEnabled()`、`chat(...)`、`searchKnowledge(...)`、`renderPrompt(...)`）及缺省安全退避 `NoopSolidAiService`；`ateng-solid-system-api` 保持**零增量**（直接复用已有 `RemoteRecipientService` 等契约）；
   - 在三壳（`bootstrap`、`cloud-system` 与 Nacos `ateng-solid-cloud-system.yaml`）`ateng.boot.web.operate-log.default-exclude-params` 追加 `apiKey`、`customHeaders`、`customHeadersJson` 脱敏排密键；在 `ArchitectureGuardTest` 与 `ResultCodeSegmentTest` 纳入 `ateng-solid-ext-ai` 模块隔离与 `123000 ~ 123999` 错码守卫。
2. **官方可插拔扩展 `ateng-solid-ext-ai`（单模块 · 双态同源）**：
   - 同源装配至 `ateng-solid-bootstrap` 与 **`ateng-solid-cloud-system`**（不拆分 `-api` 切片，不挂载 `cloud-auth`，严守 `requiresExtensions: []` 零跨扩展耦合）；消费已在 `SHARED_FOUNDATION_ASSETS` 登记的共享文档底座 `ateng-boot-document`（`owners: ['ai', 'document']`）；
   - 新增 `ExtAiEnvironmentPostProcessor` 对称写入共享属性源 `atengSolidSharedDocumentDefaults` 与 `atengSolidDocumentSecurityBaseline`（确保单裁 `ext-document` 保留 `ext-ai` 时 `ateng.boot.document.enabled` OR 推导仍完好且 `SpringEL` 物理锁死），联动 `ateng.boot.ai.*`、`SOLID_REDIS_KEY_PREFIX`、关闭双写记忆与语义缓存，并**最高优先级永久锁死 `ateng.boot.milvus.langchain4j.enabled = false`**，全程经 `MilvusEmbeddingStoreFactory` 动态管理多维集合；`SolidAiExtensionDescriptor` 声明 `id = "ai"`、`exposeBeforeLogin = false`、`isTenantPackageGated() = true`；
   - 独立双库 Flyway（`ExtensionFlywayConventions`：`ext_ai`，历史表 `flyway_schema_history_ext_ai`，顺位 `order = 220`）独占 **10 张表**（**6 张带软删资产表**：`ext_ai_model`/`ext_ai_prompt`/`ext_ai_kb`/`ext_ai_kb_doc`/`ext_ai_assistant`/`ext_ai_session` + **4 张无软删物理表**：`ext_ai_quota_policy`/`ext_ai_kb_chunk`/`ext_ai_message`/`ext_ai_audit_log`）；在一级目录 **`62000 AI 中心`** 下幂等写入 5 个子菜单（`62100 ~ 62500`）与 11 项权限种子（号段 `62000 ~ 62999`，均 `platform_only = 0`）；独占业务错码段 **`123000 ~ 123999`**（实际使用 `123001 ~ 123026`）；
   - 落地五大业务引擎：多模型加密托管（只写掩码 + SSRF 双检 + 仅测已存模型 + `OkHttpClient` 驱逐释放）、单表多行版本化提示词（`DRAFT`/`CANARY`/`PROD` + 一键克隆平台模板）、双模 RAG 知识库（`db` 有界 LRU + `milvus` 分区键多集合、三模上传 5 类格式白名单、异构多库按模型分组召回 + RRF + Rerank、`index_version` 原子重建、`5m` 租约超时转 `FAILED`、切片在线编辑重算）、企业助手与命名 SSE 对话（懒初始化 `default` 通用助手、助手×知识库可见性交集防御、首帧 `event: meta` + 归属校验跨节点流取消、DB 唯一真源上下文、引用落库与内置 `AiGuardrail`）、双层硬配额（`TENANT_DEFAULT` / `USER_OVERRIDE` 映射到 `B83` 12 维、`NULL`/`0`/`>0` 语义、完结/取消精准结算）与永久脱敏只读审计（`04:00` 清理 + `UserDeletedEvent` 自动清理个人会话与 `PRIVATE` 库/助手）。
3. **Cloud 双路由、Nacos、Compose 与 Manifest 裁剪闭环**：
   - `ateng-solid-cloud-gateway`、Nacos 模板与 `gateway-routes.json` 三处同源新增受保护双路由：`solid-ext-ai-stream`（`order: -10`，`Path=/admin/ext/ai/chat/stream`，`response-timeout: 300000`，吃透 `[C25]` 防缓冲头透传）与 `solid-ext-ai`（`order: 0`，`Path=/admin/ext/ai/**`，`response-timeout: 60000`，零匿名白名单）；
   - `deploy/compose/.env.example` 与 `compose*.yaml` 新增 `EXT:AI_COMPOSE` 围栏（默认 `enabled=false`、`vector-mode=db`，不默认拉起外部 Milvus 容器）；
   - `scripts/customize/extensions-manifest.mjs` 注册 `id: 'ai'` 完整声明式裁剪条目，与已登记的 `SHARED_FOUNDATION_ASSETS` `document`（`owners: ['ai', 'document']`）共同守护单裁留存、双裁净除。
4. **分层双轨管理端交付（`62000 AI 中心` 5 子页面）与离线 Mock E2E**：
   - `admin-web` 与 `admin-web-vben` 对等交付 5 个子页面与对称 `data-testid`；自研端安装 `@atengk/ai-chat-vue`（吃透 `U42`~`U43`，注入带 `satoken-admin` + `X-Tenant-Id` 自定义 `StreamClient` 与 `onSseEvent` 分流、受控 REST 历史、不强塞 `mermaid`、拆包 `vendor-ai-chat` 与 `EXT:AI_PROXY`）；VBen 端严守零 `@atengk/*`，在工作区仅异步增量引入 `markdown-it` + `dompurify`（受 Manifest 裁剪托管）配合原生 `fetch + ReadableStream` 命名 SSE 解析器；
   - 根仓 `e2e/` 新增纯 Node 本地多协议 `e2e/src/mocks/openai-mock-server.ts`，覆盖 `ext=off`、`ext=on`（双态双端）与 `customize.sh --mode full`（含 `ai × document` 交叉裁剪与 VBen 依赖净除）。

### 1.2 明确非目标（Out of Scope）

1. **不做可视化 Workflow / Agent DAG 编排画布、MCP 市场与模型微调**：不包含 Dify/Coze 式节点连线编排器、外部 MCP 工具注册发现市场、LoRA/SFT 训练微调作业以及多模态文生图/音视频生成。
2. **不做对话内临时附件上传与复杂树状多分支消息**：首期所有企业文档统一先入知识库切片检索；对话输入框不开放临时文件/图片上传，消息流采用单线顺序历史，仅支持对最后一条助手回复执行重新生成。
3. **关闭首期 Vision 多模态图片转述、语义缓存与独立敏感词表**：文档解析仅抽取文本与表格，显式锁死 `ateng.boot.ai.rag.parser.multimodal.enabled = false`；默认关闭语义缓存（`ateng.boot.ai.cache.enabled = false`）防跨权限 RAG 串答；复用底座 `AiGuardrail` YAML 能力，不额外建造第 11 张“敏感词库管理表”。
4. **严禁知识库/助手 `platform_shared`、严禁观察态窥视/代聊他人会话、严禁开放未存 URL 裸探活**：`ext_ai_kb` 与 `ext_ai_assistant` 绝对租户隔离；任何管理员与平台超管观察态严禁查看/操作他人个人会话或代为发起对话；模型探活仅面向已持久化模型 ID，绝不接收任意未入库 URL 探测内网。
5. **严禁租户绕过审计脱敏与直接改写外部三底座源码**：`ext_ai_audit_log` 永久硬锁 PII 脱敏截断摘要（`<= 256` 字）；`requiresExtensions: []` 零强耦合其他扩展；严禁改写 `sys_*` 内核表 DDL 与外部 `ateng-boot` / `ateng-cloud` / `ateng-ui` 源码；VBen 端严禁引入任何 `@atengk/*` 依赖。

---

## 2. 共享内核与安全守卫最小增量深接缝

### 2.1 `ateng-solid-common` 纯 Java `spi/ai` 契约与 `Noop` 自动装配

在 `ateng-solid-common` 的 `io.github.atengk.solid.common.spi.ai` 包下新增以下纯 Java 契约（仅依赖 JDK 标准库与 Spring 条件装配，**严禁引用 `ateng-boot-ai`、`ateng-boot-milvus`、`jakarta.servlet`、ORM 或 Dubbo 类型**；全部模型实现 `Serializable`；**全部枚举严禁实现 `IBaseEnum`** 防污染内核 `/admin/system/enums`）：

```java
package io.github.atengk.solid.common.spi.ai;

import java.io.Serial;
import java.io.Serializable;
import java.util.Collections;
import java.util.List;
import java.util.Map;

/**
 * 面向内核、审批流及行业扩展开放的企业同步对话入参。
 */
public record AiChatCommand(
        Long tenantId,
        Long operatorUserId,
        String operatorUsername,
        String assistantCode,
        String modelCode,
        String promptCode,
        Map<String, Object> promptVariables,
        String systemPrompt,
        String userMessage,
        List<String> kbCodes,
        Double temperature,
        Integer maxOutputTokens
) implements Serializable {
    @Serial
    private static final long serialVersionUID = 1L;
}

/**
 * RAG 引用溯源条目（纯 SPI 视图）。
 */
public record AiCitation(
        Integer index,
        Long kbId,
        Long docId,
        String docName,
        Long chunkId,
        String snippet,
        Double score
) implements Serializable {
    @Serial
    private static final long serialVersionUID = 1L;
}

/**
 * 企业同步对话出参。
 */
public record AiChatResult(
        boolean available,
        String content,
        String reasoningContent,
        String modelCode,
        Integer promptTokens,
        Integer completionTokens,
        Integer totalTokens,
        List<AiCitation> citations
) implements Serializable {
    @Serial
    private static final long serialVersionUID = 1L;

    public static AiChatResult unavailable() {
        return new AiChatResult(false, null, null, null, 0, 0, 0, Collections.emptyList());
    }
}

/**
 * 知识库召回检索入参（自动执行调用人可见性校验）。
 */
public record AiKnowledgeSearchCommand(
        Long tenantId,
        Long operatorUserId,
        List<String> kbCodes,
        String query,
        Integer topK,
        Double minScore,
        String rerankModelCode
) implements Serializable {
    @Serial
    private static final long serialVersionUID = 1L;
}

/**
 * 知识库单条召回命中片段。
 */
public record AiKnowledgeHit(
        Long kbId,
        String kbCode,
        Long docId,
        String docName,
        Long chunkId,
        String content,
        Double score,
        Map<String, Object> metadata
) implements Serializable {
    @Serial
    private static final long serialVersionUID = 1L;
}

/**
 * 版本化提示词渲染入参（优先匹配租户编码并受控决定是否允许回退平台共享版本）。
 */
public record AiPromptRenderCommand(
        Long tenantId,
        String promptCode,
        String label,
        Map<String, Object> variables
) implements Serializable {
    @Serial
    private static final long serialVersionUID = 1L;
}

/**
 * 面向内核与二开域开放的企业 AI 服务 SPI（缺省由 NoopSolidAiService 安全退避）。
 */
public interface SolidAiService {

    default boolean isEnabled() {
        return false;
    }

    AiChatResult chat(AiChatCommand command);

    List<AiKnowledgeHit> searchKnowledge(AiKnowledgeSearchCommand command);

    String renderPrompt(AiPromptRenderCommand command);
}
```

- **`NoopSolidAiService`**：`isEnabled()` 返回 `false`，`chat` 返回 `AiChatResult.unavailable()`，`searchKnowledge` 返回 `Collections.emptyList()`，`renderPrompt` 返回 `null`；
- **`AiCommonAutoConfiguration`**：注册至 `ateng-solid-common/src/main/resources/META-INF/spring/org.springframework.boot.autoconfigure.AutoConfiguration.imports`，通过 `@ConditionalOnMissingBean(SolidAiService.class)` 注册 `NoopSolidAiService`。
- **SPI 内部约束**：`ext-ai` 实现 `SolidAiService` 时，若按 `modelCode` 路由（未指定具体 `assistantCode`），优先匹配当前租户启用的模型，仅当 `ateng.solid.ext.ai.allow-platform-model-fallback = true` 时才回落平台共享模型（默认 `false`）；并严格对 `operatorUserId` 执行知识库可见性校验与双层配额预检/结算及脱敏审计写入。

### 2.2 宿主机审计脱敏清单与 ArchUnit 守卫增量

1. **三壳审计排除参数增量**：
   - 在 `ateng-solid-bootstrap/src/main/resources/application.yml`、`ateng-solid-cloud/ateng-solid-cloud-system/src/main/resources/application.yml` 与 `deploy/nacos/ateng-solid-cloud-system.yaml` 的 `ateng.boot.web.operate-log.default-exclude-params` 追加：
     `apiKey`、`customHeaders`、`customHeadersJson`。
2. **`ArchitectureGuardTest` 与 `ResultCodeSegmentTest` 增量守卫**：
   - `ResultCodeSegmentTest` 校验 `io.github.atengk.solid.ext.ai..` 下全部 `IResultCode` 枚举严格落入 `123000 ~ 123999`，且其余模块严禁占用该号段；
   - `ArchitectureGuardTest` 将 `ateng-solid-ext-ai` 纳入全套规范守卫：仅允许依赖 `common` 与 `system-api`（严禁依赖 `system`、`auth`、`security` 及其他 `ext-*` 包）；非 `controller` 包严禁依赖 `jakarta.servlet..` 或 `StpUtil`/`LoginHelper`；Controller 方法必标 `@SaCheck*`（本扩展零 `@Anonymous` 端点）；全局严禁 `@Autowired`/`@Resource`/`@Value`/`@RefreshScope`。

---

## 3. 后端单模块架构、配置属性与 `prod` Fail-Fast 守卫 (`ateng-solid-ext-ai`)

### 3.1 模块装配、`SolidExtensionDescriptor` 与事件驱动

- 新建 Maven 模块 `ateng-solid-ext-ai`，纳入 `ateng-solid-server/pom.xml` `<modules>`，通过 `EXT:AI_DEP` 围栏同源装配至 `ateng-solid-bootstrap/pom.xml` 与 `ateng-solid-cloud/ateng-solid-cloud-system/pom.xml`（不装配 `cloud-auth`）。
- **共享文档底座与可选依赖**：
  - 两启动壳 `pom.xml` 通过已有 `EXT:DOCUMENT_SHARED_DEP` 围栏（`SHARED_FOUNDATION_ASSETS` `document`，`owners: ['ai', 'document']`）托管 `ateng-boot-document`；`ateng-solid-ext-ai/pom.xml` 引入 `ateng-boot-ai`、`ateng-boot-document`（消费文档解析运行库 PDFBox / POI-TL）、`ateng-boot-milvus`（通过 `ExtAiEnvironmentPostProcessor` 默认关闭，仅 `vector-store.mode = milvus` 时由工厂按需建连）、`ateng-boot-storage`、`ateng-boot-redis`（可选 `<optional>true</optional>`）。
- **`SolidAiExtensionDescriptor`**：
  - `getExtensionId()` = `"ai"`
  - `exposeBeforeLogin()` = `false`
  - `isTenantPackageGated()` = `true`（多租户下受租户套餐是否授权 `62000 AI 中心` 菜单约束）
- **离职事件清理（`UserDeletedEvent`）**：
  - 监听 `common/event/UserDeletedEvent`：逻辑删除离职用户在目标租户下的全部 `ext_ai_session`（`user_id = deletedUserId`）及 `visibility_scope = PRIVATE` 的 `ext_ai_assistant` / `ext_ai_kb`（含 `ext_ai_kb_doc`），并在事务 `afterCommit` 异步删除对应的 `ext_ai_kb_chunk`、Milvus 集合切片、BM25 内存分片及 `ext-ai/kb/{tenantId}/{kbId}/` 对象文件；**永久保留只读 `ext_ai_audit_log`** 以保障合规与费用审计溯源。

### 3.2 `SolidExtAiProperties`（`@ConfigurationProperties(prefix = "ateng.solid.ext.ai")`，严禁 `@Value`/`@RefreshScope`）

| 配置键 | 类型 | 默认值 | 说明与硬约束 |
| :--- | :---: | :---: | :--- |
| `enabled` | `boolean` | `false` | 扩展总开关（默认关闭） |
| `allow-platform-model-fallback` | `boolean` | `false` | 仅 `SolidAiService` SPI 按 `modelCode` 调用未命中本租户模型时是否允许回落平台共享模型 |
| `allowed-internal-hosts` | `List<String>` | `[]` | 运维级白名单（域名/精确 IP/CIDR），仅命中有权限放行内网自部署推理网关；永禁 `*` 与云元数据地址 |
| `model-test-timeout` | `Duration` | `10s` | 已保存模型连通性探活强限超时 |
| `cache-ttl-seconds` | `int` | `60` | 无 Redis 环境下模型/提示词/知识库索引元数据本地回退缓存 TTL |
| `vector-store.mode` | `VectorStoreMode` | `db` | 向量检索引擎模式：`db`（持久化切片与余弦/BM25 内存缓存）\| `milvus` |
| `vector-store.db-max-chunks-per-kb` | `int` | `20000` | `db` 模式单个知识库允许加载进内存检索的最大切片上限（防 OOM） |
| `vector-store.db-max-total-chunks` | `int` | `100000` | `db` 模式单节点全局内存向量缓存总切片预算上限（LRU 驱逐） |
| `vector-store.db-cache-ttl-seconds` | `int` | `600` | `db` 模式单知识库向量缓存空闲过期时间 |
| `vector-store.milvus-collection-prefix` | `String` | `ext_ai_kb_` | `milvus` 模式按模型/维度与索引版本划分的集合前缀 |
| `vector-store.milvus-enable-tenant-partition-key` | `boolean` | `true` | `milvus` 建表时将 `tenant_id` 建为原生静态 `PartitionKey` 字段（吃透 `[B86]`） |
| `upload.mode` | `UploadMode` | `AUTO` | 知识库文档（`<= 20MB`）三模上传裁决策略：`AUTO` \| `SERVER_PROXY` |
| `upload.max-file-bytes` | `long` | `20971520` | 知识库单文件上传上限（默认 `20MB`） |
| `upload.presigned-single-threshold` | `long` | `20971520` | S3 单直传阈值（`<= 20MB` 走直传或代理） |
| `upload.part-size` | `long` | `4194304` | `SERVER_PROXY` 二进制分片尺寸（`4MB`，守住全局 `5MB` 限制） |
| `upload.session-ttl` | `Duration` | `2h` | 上传会话令牌 TTL |
| `upload.tmp-orphan-ttl` | `Duration` | `24h` | `ext-ai/tmp/` 临时文件孤儿清理 TTL |
| `ingest.core-pool-size` | `int` | `2` | 知识库异步摄取有界线程池核心数（包装 `AsyncContext`） |
| `ingest.max-pool-size` | `int` | `4` | 知识库异步摄取有界线程池最大并发数 |
| `ingest.queue-capacity` | `int` | `64` | 摄取队列容量（队列满抛 `123xxx` 明确繁忙，禁无界堆积） |
| `ingest.lease-seconds` | `int` | `300` | `INDEXING` 状态分布式租约时长（默认 `5m`） |
| `ingest.orphan-scan-interval` | `Duration` | `2m` | 超时孤儿扫描周期（超时直接置 `FAILED`，禁自动死循环重试） |
| `ingest.default-chunk-size` | `int` | `500` | 默认分块长度（字符/Token 估算） |
| `ingest.default-chunk-overlap` | `int` | `80` | 默认分块重叠长度 |
| `chat.stream-timeout-seconds` | `int` | `300` | SSE 流式发射器默认超时（对齐网关 `solid-ext-ai-stream` `300s`） |
| `chat.default-history-turns` | `int` | `6` | 助手默认携带多轮上下文轮数 |
| `chat.max-history-turns` | `int` | `20` | 单助手允许配置的最大历史轮数硬上限 |
| `chat.max-context-tokens` | `int` | `16000` | 组装历史上下文硬 Token 预算（超出从最旧轮次裁剪） |
| `chat.citation-snippet-max-chars` | `int` | `300` | 持久化 `citations_json` 中每条片段摘录截断长度 |
| `audit.summary-max-chars` | `int` | `256` | `ext_ai_audit_log` 脱敏摘要硬截断字符上限 |
| `audit.retention-days` | `int` | `90` | 审计流水保留天数（`<= 0` 永久保留） |
| `audit.cleanup-cron` | `String` | `0 0 4 * * ?` | 每日低峰审计清理 Cron（凌晨 `04:00`） |
| `audit.cleanup-batch-size` | `int` | `1000` | 单批清理上限行数 |

### 3.3 `ExtAiEnvironmentPostProcessor`（对称共享推导、锁死全局 Milvus 与底座收口）

注册于 `META-INF/spring.factories`（`ORDER = Ordered.LOWEST_PRECEDENCE - 18`）：

1. **对称共享文档底座推导与 `SpringEL` 物理锁死（防单裁 `ext-document` 断链）**：
   - 在最高优先级 `atengSolidDocumentSecurityBaseline` 同样注入并锁死 `ateng.boot.document.word.spring-el-enabled = false` 与 `spring-el-strict = false`；
   - 通过纯字符串键读取 `ateng.solid.ext.document.enabled` 与 `ateng.solid.ext.ai.enabled` 执行幂等布尔 OR，向约定低优先级默认属性源 `atengSolidSharedDocumentDefaults` 写入 `ateng.boot.document.enabled = docOn || aiOn`（与 `ExtDocumentEnvironmentPostProcessor` 完全对称幂等，任意一个扩展被裁剪均独立成立）。
2. **最高优先级隔离锁定（防止底座默认行为越权抢占）**：
   - 在高优先级属性源 `atengSolidAiIsolationBaseline` 中**永久锁死 `ateng.boot.milvus.langchain4j.enabled = false`**（绝不触发 `MilvusLangChain4jAutoConfiguration` 注册单集合 `@Primary EmbeddingStore`，全程由 `ext-ai` 调用 `[B86]` `MilvusEmbeddingStoreFactory` 按 `(collectionName, dimension)` 动态管控）。
3. **默认联动配置（`atengSolidAiDefaults`）**：
   - `ateng.boot.ai.enabled` = `aiOn`
   - `ateng.boot.milvus.enabled` = `aiOn && "milvus".equalsIgnoreCase(vectorMode)`（并置 `ateng.boot.milvus.only-when-configured = true`）
   - 若 `aiOn == true`：
     - 锁死不使用的底座可选开关避免隐式开销或错连：`ateng.boot.ai.chat-memory.enabled = false`、`ateng.boot.ai.episodic-memory.enabled = false`、`ateng.boot.ai.cache.enabled = false`、`ateng.boot.ai.rag.parser.multimodal.enabled = false`、`ateng.boot.ai.graph.enabled = false`、`ateng.boot.ai.mcp.enabled = false`；
     - 收口限流配额前缀与防缓冲：`ateng.boot.ai.quota.isolate-by-model = true`、`ateng.boot.ai.quota.key-prefix = ${SOLID_REDIS_KEY_PREFIX:solid:}ai:quota:`、`ateng.boot.ai.rate-limit.key-prefix = ${SOLID_REDIS_KEY_PREFIX:solid:}ai:ratelimit:`、`ateng.boot.ai.streaming.anti-buffering-enabled = true`、`ateng.boot.ai.streaming.disable-proxy-cache = true`、`ateng.boot.ai.rag.ingestion.max-document-size = 20MB`、`ateng.boot.ai.audit.mask-pii = true`、`ateng.boot.ai.audit.log-payload = false`、`ateng.boot.ai.audit.max-payload-chars = 256`。

### 3.4 `ExtAiProdFailFastGuard`（`prod` 且 `enabled = true` 4 项硬守卫）

当 Spring Active Profiles 包含 `prod` 且 `ateng.solid.ext.ai.enabled = true` 时，启动期强制校验以下 4 项，任一不满足直接抛出 `IllegalStateException` 阻断启动：

1. **字段加密主密钥强校验**：校验 `@FieldEncrypt` 使用的加密主密钥（`ateng.boot.mybatis-plus.encrypt.password` / `secret-key` 等有效属性）非空、非占位符且非常见弱默认值（如 `change-me`/`123456`/`ateng-solid-dev-key`）；
2. **分布式协调 `StringRedisTemplate` 就绪**：上下文必须存在可用 `StringRedisTemplate`，保障双层硬配额计数、模型/提示词/知识库 Pub/Sub 热驱逐与跨实例流式取消不退化；
3. **Milvus 模式地址强校验**：若 `vector-store.mode = milvus`，校验 `ateng.boot.milvus.uri` 或 `host` 非空且非占位默认值/回环未配置占位（严禁隐式退化连本机 `127.0.0.1` 启动后运行时雪崩）；
4. **SSRF 内网白名单安全红线**：校验 `ateng.solid.ext.ai.allowed-internal-hosts` 严禁包含通配符 `*`（或 `0.0.0.0/0`、`::/0`）或云元数据硬黑名单主机/IP（`169.254.169.254`、`fd00:ec2::254`、`metadata.google.internal`）。

---

## 4. 持久层双库模型、对象键前缀与 Flyway (`ext_ai`, `order = 220`)

### 4.1 Flyway 注册与双库规则

- `ExtensionFlywayConventions`：`EXTENSION_ID = "ai"`，历史表 `flyway_schema_history_ext_ai`，脚本路径 `classpath:db/migration/ext_ai/{vendor}`（`mysql/` 与 `postgresql/` 各自独立维护），执行顺位 **`AI_FLYWAY_ORDER = ExtensionFlywayConventions.DEFAULT_MODULE_ORDER + 120`（即 `220`）**，`baselineVersion = "0"`、`validateOnMigrate = true`、`outOfOrder = false`。
- 所有 **10 张表** 均携带 `tenant_id BIGINT NOT NULL DEFAULT 0` 并受 `TenantLineInnerInterceptor` 守护（**严禁将任何 `ext_ai_*` 表加入 `ignore-tables`**）；平台共享模型与提示词跨租户只读查询在专门的 Mapper 方法使用 `@InterceptorIgnore(tenantLine = "true")` 并显式拼接 `(tenant_id = #{workTenantId} OR (tenant_id = 0 AND platform_shared = 1))`。
- 0/1 开关列 MySQL 使用 `TINYINT`、PostgreSQL 使用 `SMALLINT`，Java Entity 映射 `Integer`，DTO/VO 映射 `Boolean`；长文本字段 MySQL 使用 `MEDIUMTEXT`、PostgreSQL 使用 `TEXT`；所有索引命名均带 `ext_ai_*` 前缀兼容 H2 全局作用域。

### 4.2 十张独占表详细结构（6 资产软删表 + 4 无软删物理表）

#### 表 1：`ext_ai_model`（AI 模型加密托管表 · `BaseFullEntity` + `TenantAware<Long>`）

| 列名 | MySQL 类型 | PostgreSQL 类型 | 约束与语义说明 |
| :--- | :--- | :--- | :--- |
| `id` | `BIGINT` | `BIGINT` | PK（雪花 ID） |
| `tenant_id` | `BIGINT` | `BIGINT` | `NOT NULL DEFAULT 0`，归属租户主键 |
| `model_code` | `VARCHAR(64)` | `VARCHAR(64)` | `NOT NULL`，租户内唯一编码（创建后不可变） |
| `model_name` | `VARCHAR(120)` | `VARCHAR(120)` | `NOT NULL`，显示名称 |
| `model_type` | `VARCHAR(32)` | `VARCHAR(32)` | `NOT NULL`，`CHAT` / `EMBEDDING` / `RERANK`（不可变） |
| `provider_code` | `VARCHAR(32)` | `VARCHAR(32)` | `NOT NULL`，如 `OPENAI_COMPATIBLE` / `DEEPSEEK` / `DASHSCOPE` / `OLLAMA` / `VLLM` / `MOCK` |
| `base_url` | `VARCHAR(255)` | `VARCHAR(255)` | `NOT NULL`，API 基址（保存与运行期双检 SSRF） |
| `model_identifier` | `VARCHAR(128)` | `VARCHAR(128)` | `NOT NULL`，上游实际模型名（如 `gpt-4o-mini`、`bge-m3`） |
| `api_key_encrypted` | `VARCHAR(1024)` | `VARCHAR(1024)` | `NULL`，`@FieldEncrypt(failOnDecryptError=true)` + `StrictEncryptTypeHandler` |
| `api_key_masked` | `VARCHAR(64)` | `VARCHAR(64)` | `NULL`，脱敏快照（如 `sk-****1234`），列表/详情仅出此字段 |
| `custom_headers_encrypted` | `TEXT` | `TEXT` | `NULL`，加密 JSON 附加请求头（`StrictEncryptTypeHandler`） |
| `embedding_dimension` | `INT` | `INT` | `NULL`，`EMBEDDING` 类型必填（如 `1024`/`1536`） |
| `rerank_protocol` | `VARCHAR(32)` | `VARCHAR(32)` | `NULL`，`RERANK` 类型：`AUTO` / `OPENAI_COMPATIBLE` / `DASHSCOPE` |
| `max_context_tokens` | `INT` | `INT` | `NOT NULL DEFAULT 8192`，上下文窗口参考上限 |
| `supports_reasoning` | `TINYINT` | `SMALLINT` | `NOT NULL DEFAULT 0`，是否支持思考链输出 |
| `input_price_per_million` | `DECIMAL(12,6)` | `NUMERIC(12,6)` | `NOT NULL DEFAULT 0.000000`，输入百万 Token 参考单价 |
| `output_price_per_million` | `DECIMAL(12,6)` | `NUMERIC(12,6)` | `NOT NULL DEFAULT 0.000000`，输出百万 Token 参考单价 |
| `timeout_seconds` | `INT` | `INT` | `NOT NULL DEFAULT 60`，调用超时秒数 |
| `platform_shared` | `TINYINT` | `SMALLINT` | `NOT NULL DEFAULT 0`，仅平台非观察态可置 `1` |
| `status` | `TINYINT` | `SMALLINT` | `NOT NULL DEFAULT 0`，`0`启用 `1`停用 |
| `remark` | `VARCHAR(500)` | `VARCHAR(500)` | `NULL` |
| `version` / `create_*` / `update_*` / `deleted` | 标准列 | 标准列 | `BaseFullEntity` 标准字段 |

- 索引：`uk_ext_ai_model_code_del (tenant_id, model_code, deleted)`、`idx_ext_ai_model_type_shared (model_type, platform_shared, status, deleted)`。

#### 表 2：`ext_ai_prompt`（单表多行版本化提示词表 · `BaseFullEntity` + `TenantAware<Long>`，草稿支持物理删防碰撞）

| 列名 | MySQL 类型 | PostgreSQL 类型 | 约束与语义说明 |
| :--- | :--- | :--- | :--- |
| `id` | `BIGINT` | `BIGINT` | PK（雪花 ID） |
| `tenant_id` | `BIGINT` | `BIGINT` | `NOT NULL DEFAULT 0` |
| `prompt_code` | `VARCHAR(64)` | `VARCHAR(64)` | `NOT NULL`，提示词业务编码 |
| `prompt_name` | `VARCHAR(120)` | `VARCHAR(120)` | `NOT NULL`，展示名称 |
| `category` | `VARCHAR(64)` | `VARCHAR(64)` | `NULL`，业务分类 |
| `version_no` | `INT` | `INT` | `NOT NULL DEFAULT 1`，同编码下递增版本号 |
| `label` | `VARCHAR(16)` | `VARCHAR(16)` | `NOT NULL DEFAULT 'DRAFT'`，`DRAFT` / `CANARY` / `PROD`（同编码至多一行 `PROD`） |
| `content` | `MEDIUMTEXT` | `TEXT` | `NOT NULL`，模板正文（支持 `{{var}}` 占位符） |
| `variables_schema_json` | `TEXT` | `TEXT` | `NULL`，变量描述 JSON 数组 |
| `platform_shared` | `TINYINT` | `SMALLINT` | `NOT NULL DEFAULT 0`，仅平台非观察态可设为 `1` |
| `status` | `TINYINT` | `SMALLINT` | `NOT NULL DEFAULT 0`，`0`启用 `1`停用 |
| `remark` | `VARCHAR(500)` | `VARCHAR(500)` | `NULL` |
| `version` / `create_*` / `update_*` / `deleted` | 标准列 | 标准列 | `BaseFullEntity` 标准字段 |

- 索引：`uk_ext_ai_prompt_code_ver_del (tenant_id, prompt_code, version_no, deleted)`、`idx_ext_ai_prompt_lookup (tenant_id, prompt_code, label, status)`、`idx_ext_ai_prompt_shared (platform_shared, label, status, deleted)`。

#### 表 3：`ext_ai_kb`（知识库定义与索引版本表 · `BaseFullEntity` + `TenantAware<Long>`，严禁 `platform_shared`）

| 列名 | MySQL 类型 | PostgreSQL 类型 | 约束与语义说明 |
| :--- | :--- | :--- | :--- |
| `id` | `BIGINT` | `BIGINT` | PK（雪花 ID） |
| `tenant_id` | `BIGINT` | `BIGINT` | `NOT NULL DEFAULT 0`，绝对租户隔离 |
| `kb_code` | `VARCHAR(64)` | `VARCHAR(64)` | `NOT NULL`，租户内唯一编码（创建后不可变） |
| `kb_name` | `VARCHAR(120)` | `VARCHAR(120)` | `NOT NULL` |
| `description` | `VARCHAR(500)` | `VARCHAR(500)` | `NULL` |
| `retrieval_mode` | `VARCHAR(32)` | `VARCHAR(32)` | `NOT NULL DEFAULT 'HYBRID'`，`HYBRID`（向量+BM25）\| `BM25_ONLY`（免嵌入模型） |
| `embedding_model_id` | `BIGINT` | `BIGINT` | `NULL`，`HYBRID` 必填（引用唯一模型主键，就地不可直改） |
| `embedding_dimension` | `INT` | `INT` | `NOT NULL DEFAULT 0`，创建时锁定的向量维度快照 |
| `splitter_type` | `VARCHAR(32)` | `VARCHAR(32)` | `NOT NULL DEFAULT 'RECURSIVE'`，`RECURSIVE` \| `MARKDOWN_HEADER` |
| `chunk_size` | `INT` | `INT` | `NOT NULL DEFAULT 500` |
| `chunk_overlap` | `INT` | `INT` | `NOT NULL DEFAULT 80` |
| `active_index_version` | `INT` | `INT` | `NOT NULL DEFAULT 1`，当前线上激活索引版本 |
| `rebuilding_index_version` | `INT` | `INT` | `NULL`，重建中目标索引版本 |
| `rebuild_status` | `VARCHAR(16)` | `VARCHAR(16)` | `NOT NULL DEFAULT 'IDLE'`，`IDLE` \| `REBUILDING` \| `FAILED` |
| `visibility_scope` | `VARCHAR(32)` | `VARCHAR(32)` | `NOT NULL DEFAULT 'ALL_TENANT'`，`ALL_TENANT` \| `SPECIFIED_DEPT_ROLE` \| `PRIVATE` |
| `visibility_dept_ids_json` | `TEXT` | `TEXT` | `NULL`，授权部门 ID JSON 数组 |
| `visibility_role_ids_json` | `TEXT` | `TEXT` | `NULL`，授权角色 ID JSON 数组 |
| `owner_user_id` | `BIGINT` | `BIGINT` | `NOT NULL DEFAULT 0`，创建人/私有库归属人 ID |
| `doc_count` | `INT` | `INT` | `NOT NULL DEFAULT 0`，冗余文档计数 |
| `chunk_count` | `INT` | `INT` | `NOT NULL DEFAULT 0`，激活版本有效切片计数 |
| `status` | `TINYINT` | `SMALLINT` | `NOT NULL DEFAULT 0`，`0`启用 `1`停用 |
| `version` / `create_*` / `update_*` / `deleted` | 标准列 | 标准列 | `BaseFullEntity` 标准字段 |

- 索引：`uk_ext_ai_kb_code_del (tenant_id, kb_code, deleted)`、`idx_ext_ai_kb_vis (tenant_id, visibility_scope, owner_user_id, status)`。

#### 表 4：`ext_ai_kb_doc`（知识库文档与摄取状态租约表 · `BaseFullEntity` + `TenantAware<Long>`）

| 列名 | MySQL 类型 | PostgreSQL 类型 | 约束与语义说明 |
| :--- | :--- | :--- | :--- |
| `id` | `BIGINT` | `BIGINT` | PK（雪花 ID） |
| `tenant_id` | `BIGINT` | `BIGINT` | `NOT NULL DEFAULT 0` |
| `kb_id` | `BIGINT` | `BIGINT` | `NOT NULL`，所属知识库 ID |
| `source_type` | `VARCHAR(16)` | `VARCHAR(16)` | `NOT NULL DEFAULT 'FILE'`，`FILE` \| `MANUAL_TEXT` |
| `doc_name` | `VARCHAR(255)` | `VARCHAR(255)` | `NOT NULL`，文档标题/文件名 |
| `file_format` | `VARCHAR(16)` | `VARCHAR(16)` | `NOT NULL`，`PDF`/`DOCX`/`XLSX`/`TXT`/`MD` |
| `object_key` | `VARCHAR(255)` | `VARCHAR(255)` | `NULL`，存储对象键（`ext-ai/kb/...`，手工文本文档可空） |
| `file_size` | `BIGINT` | `BIGINT` | `NOT NULL DEFAULT 0` |
| `doc_hash` | `VARCHAR(64)` | `VARCHAR(64)` | `NOT NULL`，文件/正文 SHA-256（库内防重） |
| `manual_content` | `MEDIUMTEXT` | `TEXT` | `NULL`，手工文本文档原始内容（重建时复用） |
| `parse_status` | `VARCHAR(16)` | `VARCHAR(16)` | `NOT NULL DEFAULT 'PENDING'`，`PENDING` / `INDEXING` / `READY` / `FAILED` |
| `chunk_count` | `INT` | `INT` | `NOT NULL DEFAULT 0` |
| `error_message` | `VARCHAR(500)` | `VARCHAR(500)` | `NULL`，摄取失败或租约超时说明 |
| `index_version` | `INT` | `INT` | `NOT NULL DEFAULT 1`，最近完成摄取的索引版本 |
| `lease_owner` | `VARCHAR(128)` | `VARCHAR(128)` | `NULL`，当前摄取节点标识 |
| `lease_expire_at` | `DATETIME` | `TIMESTAMP` | `NULL`，摄取租约过期时刻（`5m`） |
| `version` / `create_*` / `update_*` / `deleted` | 标准列 | 标准列 | `BaseFullEntity` 标准字段 |

- 索引：`uk_ext_ai_doc_hash_del (tenant_id, kb_id, doc_hash, deleted)`、`idx_ext_ai_doc_kb_status (tenant_id, kb_id, parse_status)`、`idx_ext_ai_doc_lease (parse_status, lease_expire_at)`。

#### 表 5：`ext_ai_assistant`（企业 AI 助手聚合表 · `BaseFullEntity` + `TenantAware<Long>`，严禁 `platform_shared`）

| 列名 | MySQL 类型 | PostgreSQL 类型 | 约束与语义说明 |
| :--- | :--- | :--- | :--- |
| `id` | `BIGINT` | `BIGINT` | PK（雪花 ID） |
| `tenant_id` | `BIGINT` | `BIGINT` | `NOT NULL DEFAULT 0`，绝对租户隔离 |
| `assistant_code` | `VARCHAR(64)` | `VARCHAR(64)` | `NOT NULL`，租户内唯一编码（内置默认助手固定 `default`） |
| `assistant_name` | `VARCHAR(120)` | `VARCHAR(120)` | `NOT NULL` |
| `description` | `VARCHAR(500)` | `VARCHAR(500)` | `NULL` |
| `icon` | `VARCHAR(128)` | `VARCHAR(128)` | `NULL` |
| `built_in` | `TINYINT` | `SMALLINT` | `NOT NULL DEFAULT 0`，`1` 表示系统预置通用助手（不可删、不可改编码） |
| `chat_model_id` | `BIGINT` | `BIGINT` | `NULL`，绑定 `CHAT` 模型 ID（默认助手初建可空，发起对话前校验可用） |
| `prompt_code` | `VARCHAR(64)` | `VARCHAR(64)` | `NULL`，绑定版本化提示词编码 |
| `prompt_version_label` | `VARCHAR(16)` | `VARCHAR(16)` | `NOT NULL DEFAULT 'PROD'`，`PROD` \| `CANARY` |
| `system_prompt_override` | `MEDIUMTEXT` | `TEXT` | `NULL`，可选自定义系统提示词（未绑提示词模板时使用） |
| `kb_ids_json` | `TEXT` | `TEXT` | `NULL`，绑定知识库 ID JSON 数组（`0~N`） |
| `rerank_model_id` | `BIGINT` | `BIGINT` | `NULL`，可选精排 `RERANK` 模型 ID |
| `top_k` | `INT` | `INT` | `NOT NULL DEFAULT 5` |
| `rerank_top_n` | `INT` | `INT` | `NOT NULL DEFAULT 5` |
| `min_score` | `DECIMAL(5,4)` | `NUMERIC(5,4)` | `NOT NULL DEFAULT 0.3500` |
| `temperature` | `DECIMAL(4,2)` | `NUMERIC(4,2)` | `NOT NULL DEFAULT 0.70` |
| `max_output_tokens` | `INT` | `INT` | `NULL` |
| `history_turns` | `INT` | `INT` | `NOT NULL DEFAULT 6`，最大 `20` |
| `opening_message` | `VARCHAR(1000)` | `VARCHAR(1000)` | `NULL`，开场白 |
| `suggested_questions_json` | `TEXT` | `TEXT` | `NULL`，推荐问题 JSON 字符串数组 |
| `visibility_scope` | `VARCHAR(32)` | `VARCHAR(32)` | `NOT NULL DEFAULT 'ALL_TENANT'`，`ALL_TENANT` \| `SPECIFIED_DEPT_ROLE` \| `PRIVATE` |
| `visibility_dept_ids_json` | `TEXT` | `TEXT` | `NULL` |
| `visibility_role_ids_json` | `TEXT` | `TEXT` | `NULL` |
| `owner_user_id` | `BIGINT` | `BIGINT` | `NOT NULL DEFAULT 0` |
| `sort` | `INT` | `INT` | `NOT NULL DEFAULT 0` |
| `status` | `TINYINT` | `SMALLINT` | `NOT NULL DEFAULT 0`，`0`启用 `1`停用 |
| `version` / `create_*` / `update_*` / `deleted` | 标准列 | 标准列 | `BaseFullEntity` 标准字段 |

- 索引：`uk_ext_ai_asst_code_del (tenant_id, assistant_code, deleted)`、`idx_ext_ai_asst_vis (tenant_id, visibility_scope, owner_user_id, status)`。

#### 表 6：`ext_ai_session`（个人隐私对话会话表 · `BaseFullEntity` + `TenantAware<Long>`）

| 列名 | MySQL 类型 | PostgreSQL 类型 | 约束与语义说明 |
| :--- | :--- | :--- | :--- |
| `id` | `BIGINT` | `BIGINT` | PK（雪花 ID） |
| `tenant_id` | `BIGINT` | `BIGINT` | `NOT NULL DEFAULT 0` |
| `user_id` | `BIGINT` | `BIGINT` | `NOT NULL`，唯一归属用户 ID（严禁管理员/观察态读写他人会话） |
| `assistant_id` | `BIGINT` | `BIGINT` | `NOT NULL`，所属助手 ID |
| `title` | `VARCHAR(120)` | `VARCHAR(120)` | `NOT NULL`，会话标题（默认截断首条用户提问） |
| `override_model_id` | `BIGINT` | `BIGINT` | `NULL`，会话内可选临时切换且有权访问的 `CHAT` 模型 ID |
| `message_count` | `INT` | `INT` | `NOT NULL DEFAULT 0` |
| `last_message_time` | `DATETIME` | `TIMESTAMP` | `NOT NULL` |
| `pinned` | `TINYINT` | `SMALLINT` | `NOT NULL DEFAULT 0`，置顶标记 |
| `version` / `create_*` / `update_*` / `deleted` | 标准列 | 标准列 | `BaseFullEntity` 标准字段 |

- 索引：`idx_ext_ai_sess_user_time (tenant_id, user_id, deleted, pinned, last_message_time)`。

#### 表 7：`ext_ai_quota_policy`（双层硬配额无软删物理策略表 · `BaseEntity` + `TenantAware<Long>`，无 `deleted` 列）

| 列名 | MySQL 类型 | PostgreSQL 类型 | 约束与语义说明 |
| :--- | :--- | :--- | :--- |
| `id` | `BIGINT` | `BIGINT` | PK（雪花 ID） |
| `tenant_id` | `BIGINT` | `BIGINT` | `NOT NULL DEFAULT 0` |
| `scope_type` | `VARCHAR(32)` | `VARCHAR(32)` | `NOT NULL`，`TENANT_DEFAULT` \| `USER_OVERRIDE` |
| `target_user_id` | `BIGINT` | `BIGINT` | `NOT NULL DEFAULT 0`，`TENANT_DEFAULT` 恒 `0`；`USER_OVERRIDE` 为指定用户 ID |
| `model_id` | `BIGINT` | `BIGINT` | `NOT NULL DEFAULT 0`，`0` 表示全局汇总限额；`>0` 表示特定模型限额 |
| `daily_request_limit` | `BIGINT` | `BIGINT` | `NULL`，租户或用户当日请求次数上限（`NULL`=不限，`0`=禁止，`>0`=硬上限） |
| `daily_token_limit` | `BIGINT` | `BIGINT` | `NULL`，日 Token 上限 |
| `monthly_request_limit` | `BIGINT` | `BIGINT` | `NULL`，月请求次数上限 |
| `monthly_token_limit` | `BIGINT` | `BIGINT` | `NULL`，月 Token 上限 |
| `user_default_daily_request_limit` | `BIGINT` | `BIGINT` | `NULL`，仅 `TENANT_DEFAULT` 生效：租户内默认单用户日请求上限 |
| `user_default_daily_token_limit` | `BIGINT` | `BIGINT` | `NULL`，仅 `TENANT_DEFAULT` 生效：租户内默认单用户日 Token 上限 |
| `user_default_monthly_request_limit` | `BIGINT` | `BIGINT` | `NULL`，仅 `TENANT_DEFAULT` 生效：租户内默认单用户月请求上限 |
| `user_default_monthly_token_limit` | `BIGINT` | `BIGINT` | `NULL`，仅 `TENANT_DEFAULT` 生效：租户内默认单用户月 Token 上限 |
| `status` | `TINYINT` | `SMALLINT` | `NOT NULL DEFAULT 0`，`0`启用 `1`停用 |
| `remark` | `VARCHAR(500)` | `VARCHAR(500)` | `NULL` |
| `create_by`/`create_time`/`update_by`/`update_time` | 标准审计列 | 标准审计列 | `BaseEntity` 标准字段（物理删防碰撞，变更留存 `@OperateLog`） |

- 索引：`uk_ext_ai_quota_scope (tenant_id, scope_type, target_user_id, model_id)`。

#### 表 8：`ext_ai_kb_chunk`（知识切片与持久向量载荷无软删物理表 · `BaseIdEntity` + `TenantAware<Long>`）

| 列名 | MySQL 类型 | PostgreSQL 类型 | 约束与语义说明 |
| :--- | :--- | :--- | :--- |
| `id` | `BIGINT` | `BIGINT` | PK（雪花 ID） |
| `tenant_id` | `BIGINT` | `BIGINT` | `NOT NULL DEFAULT 0` |
| `kb_id` | `BIGINT` | `BIGINT` | `NOT NULL` |
| `doc_id` | `BIGINT` | `BIGINT` | `NOT NULL` |
| `index_version` | `INT` | `INT` | `NOT NULL DEFAULT 1` |
| `chunk_no` | `INT` | `INT` | `NOT NULL` |
| `content` | `MEDIUMTEXT` | `TEXT` | `NOT NULL`，切片正文 |
| `token_count` | `INT` | `INT` | `NOT NULL DEFAULT 0` |
| `embedding_vector_b64` | `MEDIUMTEXT` | `TEXT` | `NULL`，小端 `float32[]` 字节的 Base64 向量载荷（`db` 模式持久化；`BM25_ONLY` 可空） |
| `embedding_dimension` | `INT` | `INT` | `NOT NULL DEFAULT 0` |
| `metadata_json` | `TEXT` | `TEXT` | `NULL`，附加元数据（含页码/标题路径等） |
| `enabled` | `TINYINT` | `SMALLINT` | `NOT NULL DEFAULT 1`，`1`启用 `0`禁用（供管理员在线微调启停） |
| `create_time` | `DATETIME` | `TIMESTAMP` | `NOT NULL` |
| `update_time` | `DATETIME` | `TIMESTAMP` | `NOT NULL` |

- 索引：`idx_ext_ai_chunk_kb_ver (tenant_id, kb_id, index_version, enabled)`、`idx_ext_ai_chunk_doc (tenant_id, doc_id, index_version)`。

#### 表 9：`ext_ai_message`（单线对话消息无软删物理表 · `BaseIdEntity` + `TenantAware<Long>`）

| 列名 | MySQL 类型 | PostgreSQL 类型 | 约束与语义说明 |
| :--- | :--- | :--- | :--- |
| `id` | `BIGINT` | `BIGINT` | PK（雪花 ID） |
| `tenant_id` | `BIGINT` | `BIGINT` | `NOT NULL DEFAULT 0` |
| `session_id` | `BIGINT` | `BIGINT` | `NOT NULL` |
| `user_id` | `BIGINT` | `BIGINT` | `NOT NULL`，冗余归属校验 |
| `role` | `VARCHAR(16)` | `VARCHAR(16)` | `NOT NULL`，`USER` \| `ASSISTANT` |
| `content` | `MEDIUMTEXT` | `TEXT` | `NOT NULL`，消息正文（若触发输出护栏替换则保存最终安全文本） |
| `reasoning_content` | `MEDIUMTEXT` | `TEXT` | `NULL`，思考链文本 |
| `citations_json` | `TEXT` | `TEXT` | `NULL`，精简 RAG 引用溯源 JSON（`[{index, kbId, docId, docName, chunkId, snippet, score}]`） |
| `status` | `VARCHAR(16)` | `VARCHAR(16)` | `NOT NULL DEFAULT 'COMPLETED'`，`STREAMING` / `COMPLETED` / `CANCELLED` / `FAILED` |
| `replaced` | `TINYINT` | `SMALLINT` | `NOT NULL DEFAULT 0`，末尾重生成时将旧轮次标为 `1`（或逻辑隐藏不进上下文） |
| `model_id` | `BIGINT` | `BIGINT` | `NULL`，实际命中模型 ID |
| `model_name_snapshot` | `VARCHAR(128)` | `VARCHAR(128)` | `NULL`，模型名称快照 |
| `prompt_tokens` | `INT` | `INT` | `NOT NULL DEFAULT 0` |
| `completion_tokens` | `INT` | `INT` | `NOT NULL DEFAULT 0` |
| `total_tokens` | `INT` | `INT` | `NOT NULL DEFAULT 0` |
| `duration_ms` | `BIGINT` | `BIGINT` | `NOT NULL DEFAULT 0` |
| `trace_id` | `VARCHAR(64)` | `VARCHAR(64)` | `NULL` |
| `error_message` | `VARCHAR(500)` | `VARCHAR(500)` | `NULL` |
| `create_time` | `DATETIME` | `TIMESTAMP` | `NOT NULL` |

- 索引：`idx_ext_ai_msg_sess_time (tenant_id, session_id, replaced, create_time)`。

#### 表 10：`ext_ai_audit_log`（AI 调用脱敏只读审计流水表 · `BaseIdEntity` + `TenantAware<Long>`，无软删、不可篡改）

| 列名 | MySQL 类型 | PostgreSQL 类型 | 约束与语义说明 |
| :--- | :--- | :--- | :--- |
| `id` | `BIGINT` | `BIGINT` | PK（雪花 ID） |
| `tenant_id` | `BIGINT` | `BIGINT` | `NOT NULL DEFAULT 0` |
| `trace_id` | `VARCHAR(64)` | `VARCHAR(64)` | `NULL` |
| `session_id` | `BIGINT` | `BIGINT` | `NULL` |
| `assistant_id` | `BIGINT` | `BIGINT` | `NULL` |
| `user_id` | `BIGINT` | `BIGINT` | `NOT NULL DEFAULT 0` |
| `username` | `VARCHAR(64)` | `VARCHAR(64)` | `NOT NULL` |
| `invoke_source` | `VARCHAR(32)` | `VARCHAR(32)` | `NOT NULL`，`CHAT_STREAM` / `SPI_CHAT` / `SPI_SEARCH` / `MODEL_TEST` / `KB_INGEST` |
| `model_id` | `BIGINT` | `BIGINT` | `NULL` |
| `model_code` | `VARCHAR(64)` | `VARCHAR(64)` | `NULL` |
| `model_type` | `VARCHAR(32)` | `VARCHAR(32)` | `NULL` |
| `prompt_summary` | `VARCHAR(300)` | `VARCHAR(300)` | `NULL`，**永久硬锁 PII 脱敏截断（`<= 256` 字），禁存原文** |
| `response_summary` | `VARCHAR(300)` | `VARCHAR(300)` | `NULL`，**永久硬锁 PII 脱敏截断（`<= 256` 字），禁存原文** |
| `prompt_tokens` | `INT` | `INT` | `NOT NULL DEFAULT 0` |
| `completion_tokens` | `INT` | `INT` | `NOT NULL DEFAULT 0` |
| `total_tokens` | `INT` | `INT` | `NOT NULL DEFAULT 0` |
| `estimated` | `TINYINT` | `SMALLINT` | `NOT NULL DEFAULT 0`，是否为取消/断线估算用量 |
| `estimated_cost` | `DECIMAL(12,6)` | `NUMERIC(12,6)` | `NOT NULL DEFAULT 0.000000`，基于模型单价估算费用 |
| `first_token_ms` | `BIGINT` | `BIGINT` | `NULL`，流式首字耗时（毫秒） |
| `duration_ms` | `BIGINT` | `BIGINT` | `NOT NULL DEFAULT 0` |
| `status` | `VARCHAR(32)` | `VARCHAR(32)` | `NOT NULL`，`SUCCESS` / `CANCELLED` / `CLIENT_ABORTED` / `ERROR` |
| `error_code` | `VARCHAR(64)` | `VARCHAR(64)` | `NULL` |
| `error_message` | `VARCHAR(500)` | `VARCHAR(500)` | `NULL` |
| `create_time` | `DATETIME` | `TIMESTAMP` | `NOT NULL` |

- 索引：`idx_ext_ai_audit_tenant_time (tenant_id, create_time)`、`idx_ext_ai_audit_user_time (tenant_id, user_id, create_time)`、`idx_ext_ai_audit_status_time (tenant_id, status, create_time)`。

### 4.3 分层对象键前缀物理隔离矩阵（严禁 `.tmp` 伪扩展名）

| 分层用途 | 对象键前缀与格式（保留真实小写扩展名） | 清理时机 | `B67` 孤儿清理 |
| :--- | :--- | :--- | :---: |
| **三模上传暂存源** | `ext-ai/tmp/{tenantId}/{yyyyMM}/{uuid}.{pdf\|docx\|xlsx\|txt\|md}` | 摄取提交即归档转存至正式前缀并删暂存 | **`24h` 孤儿自动清扫** |
| **知识库正式归档源** | `ext-ai/kb/{tenantId}/{kbId}/{uuid}.{pdf\|docx\|xlsx\|txt\|md}` | 仅删除文档 / 删除知识库 / `UserDeletedEvent` 清理私有库时回收 | **永久排除（禁入 `B67` 前缀）** |

### 4.4 `sys_menu` 确定性种子规划（`62000 ~ 62999`，全部 `platform_only = 0`）

| 主键 ID | 父级 ID | 类型 | 标题 / 权限标识 | 前端路由 / 组件 | 排序 |
| :---: | :---: | :---: | :--- | :--- | :---: |
| `62000` | `0` | `M` | **AI 中心** | `/ext/ai` · `Layout` (`ExtAiRoot`) | `10` |
| `62100` | `62000` | `C` | **智能对话** | `/ext/ai/chat` · `ext/ai/chat/index` (`ExtAiChat`) | `1` |
| `62101` | `62100` | `F` | 对话消费 (`ext:ai:chat:use`) | — | `1` |
| `62200` | `62000` | `C` | **知识库** | `/ext/ai/kb` · `ext/ai/kb/index` (`ExtAiKb`) | `2` |
| `62201` | `62200` | `F` | 知识库查询 (`ext:ai:kb:list`) | — | `1` |
| `62202` | `62200` | `F` | 知识库管理 (`ext:ai:kb:manage`) | — | `2` |
| `62300` | `62000` | `C` | **助手与提示词** | `/ext/ai/assistant` · `ext/ai/assistant/index` (`ExtAiAssistant`) | `3` |
| `62301` | `62300` | `F` | 助手查询 (`ext:ai:assistant:list`) | — | `1` |
| `62302` | `62300` | `F` | 助手管理 (`ext:ai:assistant:manage`) | — | `2` |
| `62303` | `62300` | `F` | 提示词查询 (`ext:ai:prompt:list`) | — | `3` |
| `62304` | `62300` | `F` | 提示词管理 (`ext:ai:prompt:manage`) | — | `4` |
| `62400` | `62000` | `C` | **模型管理** | `/ext/ai/model` · `ext/ai/model/index` (`ExtAiModel`) | `4` |
| `62401` | `62400` | `F` | 模型查询 (`ext:ai:model:list`) | — | `1` |
| `62402` | `62400` | `F` | 模型管理 (`ext:ai:model:manage`) | — | `2` |
| `62500` | `62000` | `C` | **配额与审计** | `/ext/ai/quota` · `ext/ai/quota/index` (`ExtAiQuota`) | `5` |
| `62501` | `62500` | `F` | 配额查询 (`ext:ai:quota:list`) | — | `1` |
| `62502` | `62500` | `F` | 配额管理 (`ext:ai:quota:manage`) | — | `2` |
| `62503` | `62500` | `F` | 审计查询 (`ext:ai:audit:list`) | — | `3` |

---

## 5. 核心引擎、安全防线与流式编排详细设计

### 5.1 模型加密托管、SSRF 双检、Pub/Sub 热驱逐与资源释放（`B82`）

1. **只写掩码编辑与操作日志防泄**：
   - 新增时强制要求 `apiKey` 非空并密文入库（`api_key_encrypted` + 不可逆掩码 `api_key_masked`）；详情/列表 VO 仅返回 `apiKeyMasked`、`hasApiKey` 与 `customHeaderKeys`（**零明文出网**）；更新时若 `apiKey` 为空或与哨兵掩码一致则原封保留旧密文，`customHeaders` 同理采用密钥级保留或显式清空；
   - `platform_shared` 仅允许 `ownerTenantId == 0 && effectiveTenantId == 0` 的平台管理员设置（观察态禁止）；业务租户列表中仅只读可见 `platform_shared = 1` 模型（禁用修改/克隆密钥/删停/探活修改，违者抛 `123005`）。
2. **SSRF 双检与受限已存模型探活**：
   - 保存与运行发起请求前，均通过 `AiEndpointSsrfGuard`（封装 `ateng-boot-core` `NetUtil.isInternalOrReservedAddress` + 解析全部 DNS A/AAAA 记录）校验 `baseUrl`：仅放行 `http`/`https`（`prod` 且未命中内网白名单强制 `https`），严禁 `userinfo@`、多跳转及云元数据黑名单；仅精确命中运维 YAML `allowed-internal-hosts` 时放行私有推理网关（vLLM/Ollama/OneAPI）；
   - `POST /admin/ext/ai/models/{id}/test` 仅接受已落库且具备管理权的 `modelId`（`CHAT` 发单句最小 1-token 探活、`EMBEDDING` 发 `"ping"` 验证向量维度、`RERANK` 发单句验证响应），强限 `modelTestTimeout`（`10s`），**严禁提供传入任意未保存 URL 的裸探活接口**。
3. **注册表懒加载与 `OkHttpClient` 回收**：
   - 对接 `[B82]` 注册实现 `AiModelProvider`、`EmbeddingModelProvider`，结合 `AiModelRegistry` / `EmbeddingModelRegistry` 注册表键值 `m:{modelId}` 懒加载装配（绑定 `OpenAiModelFactory` 收集全部 `ChatModelListener` 与 `ActiveStreamRegistry`）；
   - 任何增删改、启停或取消 `platform_shared` 均在事务 `afterCommit` 发布 Redis Pub/Sub（`solid:ext:ai:evict` 频道携带 `instanceId` 过滤本机重复回环）触发全集群从注册表驱逐并释放旧 `OkHttpClient` 连接池与 `Dispatcher` 线程（无 Redis 时按 `cacheTtlSeconds` `60s` 自动过期淘汰）。
4. **被引用禁删保护**：
   - 删除模型前强制扫描租户内未删除的 `ext_ai_kb`（`embedding_model_id = id`）、`ext_ai_assistant`（`chat_model_id = id` 或 `rerank_model_id = id`）与 `ext_ai_quota_policy`（`model_id = id`），存在任意未解绑引用即拒绝删除并报错 `123006`。

### 5.2 单表多行版本化提示词引擎（`B82`）

1. **版本流转与强约束**：
   - 同编码下支持多版本并存（`version_no` 单调递增），生命周期支持 `DRAFT`（可就地编辑内容与物理删除）、`CANARY` 与 `PROD`；同一 `(tenantId, promptCode)` 下通过应用层行锁（`SELECT ... FOR UPDATE` 归属记录组）严格保证至多存在一条 `label = PROD` 版本，支持一键发布切流与选择任意历史版本瞬间回滚为 `PROD`；
   - **不可变 `promptCode` 与被引用删空防线**：已被未删 `ext_ai_assistant` 绑定的 `promptCode` 禁止全量删空最后一行可用版本；
   - 平台共享提示词支持普通租户在列表中只读消费或点击「克隆至本租户」创建为本租户独立 `v1 DRAFT`/`PROD` 副本继续迭代（修改原平台条目抛 `123009`）。
2. **注册表热同步**：
   - 实现 `PromptProvider` 对接 `[B82]` `PromptRegistry#getScoped(tenantScope, code, label)`，提示词发布/修改/删除/克隆后事务 `afterCommit` 触发 `PromptRegistry.invalidate(...)` + Redis Pub/Sub 集群同步（或按 `cacheTtlSeconds` 自动过期）。

### 5.3 双模 RAG 知识库、异构多库融合与零耦合摄取（`B85` / `B86`）

1. **三模自适应上传一步消费与安全校验**：
   - 复刻 `Spec 9A` / `Spec 10B` 三模上传闭环：`POST /kbs/{kbId}/docs/upload-init` ➔ `PUT /kbs/upload-parts/{uploadToken}/{partNumber}`（`SERVER_PROXY` 单片 `<= 4MB`）➔ `POST /kbs/{kbId}/docs/upload-commit`；
   - 原子消费安全闸严格校验：① `<= maxFileBytes`（`20MB`）；② 扩展名与前 `8KB` 真实魔数严格匹配白名单（`.pdf` `%PDF-`、`.docx` ZIP 魔数 + 含 `word/document.xml` + `[B80]` `ZipSecureFile` 防炸弹、`.xlsx` ZIP 魔数 + 含 `xl/workbook.xml`、`.txt`/`.md` UTF-8 可读校验无 NUL 二进制伪装，拒绝 `.doc`/`.xls`/脚本）；③ 同库内计算 `docHash`（SHA-256）在 `(tenantId, kbId, docHash, deleted = 0)` 排重（重复抛 `123013`）；④ 合并对象落入 `ext-ai/kb/{tenantId}/{kbId}/` 并删暂存 `ext-ai/tmp/`，写入 `ext_ai_kb_doc(parse_status = PENDING)` 后投递受管有界摄取线程池。
2. **纯文本解析、分块与手工 FAQ / 单切片微调**：
   - 首期显式禁用 `VisionCaptionEnhancer`，使用 `DocumentParserManager` 抽取纯正文与表格，并按库配置 `splitter_type`（`RECURSIVE` / `MARKDOWN_HEADER`）切分；支持直接 `POST /kbs/{kbId}/docs/manual` 创建 `MANUAL_TEXT` 文档跳过文件上传；
   - 支持管理员在切片检视页直接**启用/禁用单条切片**或**编辑切片正文**：编辑保存后若属 `HYBRID` 模式立即重新调用该库 `embedding_model_id` 计算新向量写回 `ext_ai_kb_chunk` / Milvus 并刷新 BM25 与发送 `kb_evict` 广播。
3. **`db` / `milvus` 双模向量库与防 OOM / `5m` 租约自愈**：
   - **`db` 模式**：切片与 Base64 向量写入 `ext_ai_kb_chunk`。进程内维护有界 **LRU + TTL 内存索引缓存**（`dbMaxChunksPerKb = 20000`，`dbMaxTotalChunks = 100000`）；新增文档/重建/单切片变更后若超单库 `20,000` 上限提前拦截报错 `123012` 引导切换 `milvus`；检索时先由 `Bm25KeywordRetriever` 按租户/知识库/索引版本分片过滤，再并行执行原生 `float32[]` 余弦相似度检索并 RRF 合并；
   - **`milvus` 模式**：经 `[B86]` `MilvusEmbeddingStoreFactory#getOrCreate(collectionName, dimension, COSINE, HNSW, enableTenantPartitionKey)` 按 `(milvusCollectionPrefix + "d" + dimension + "_v" + indexVersion)` 组织动态多维集合（开启 `tenant_id` 原生静态 `PartitionKey`），配合 `[B85]` `RagIngestionTemplate` 强制租户隔离写入与删除，并将切片文本冗余落 `ext_ai_kb_chunk` 供界面分页检视与 BM25 索引恢复；
   - **摄取线程租约**：工作线程置 `parse_status = INDEXING`、`lease_expire_at = now + 5m`；每 `2m` 扫描超时 `INDEXING` 记录自动翻为 `FAILED`（标注“摄取超时，请人工重试”），绝不自动死循环重试消耗嵌入额度；支持用户对 `FAILED` 文档点击一键重试。
4. **异构多库检索与 `index_version` 原子换模重建**：
   - **不可变模型绑定**：创建 `HYBRID` 知识库时锁定 `embedding_model_id` 及维度 snapshot；常规更新禁止直改模型/维度（`BM25_ONLY` 切 `HYBRID` 或更换 `EMBEDDING` 模型必须调用独立重建接口 `POST /kbs/{id}/rebuild`）；
   - **双版本原子重建**：发起重建置 `rebuild_status = REBUILDING`、`rebuilding_index_version = active_index_version + 1`；期间**互斥禁止并发上传/删除/改切片**（抛 `123011`），旧版本继续在线提供只读检索；后台重解析文档写新版切片与向量，全部成功后原子更新 `active_index_version`、`embedding_model_id`、`embedding_dimension` 与 `rebuild_status = IDLE`，再异步回收旧版本切片与 Milvus 旧版集合/分区数据；
   - **异构多库融合检索**：检索多个知识库时（如助手绑定了 1024 维与 1536 维库），**按 `(retrievalMode, embeddingModelId)` 分组**，每组仅调用 1 次对应 Embedding 模型获取查询向量，分别召回各自 TopK 切片，再经底座 `ReciprocalRankFuser` 做倒数排名融合，最后按需交由助手级 `Reranker`（兼容 `[B82]` `RerankProtocol` `OPENAI_COMPATIBLE` / `DASHSCOPE`）统一精排与 `minScore` 过滤。

### 5.4 企业助手聚合、可见性交集防御与懒初始化（`ext_ai_assistant`）

1. **内置 `default` 通用助手懒初始化**：
   - 租户首次访问 `GET /assistants/available`、`GET /assistants/page` 或 `GET /sessions/page` 时，若租户下不存在 `assistant_code = "default"` 且 `deleted = 0` 的助手，由带 Redis 短锁/唯一约束兜底的幂等引导器自动插入一条 `built_in = 1`、`assistant_code = "default"`、`assistant_name = "通用助手"`、`visibility_scope = "ALL_TENANT"`、默认 `history_turns = 6`、`top_k = 5`、`min_score = 0.35`（`chat_model_id` 自动选取本租户首个可用 `CHAT` 模型，无可用模型时留空并在对话前明确提示 `123002`）的实表记录；`built_in = 1` 严禁删除或修改编码。
2. **助手 × 知识库可见性双重纵深防御**：
   - **写侧阻断**：创建/更新助手时校验操作人有权访问所选每项知识库；且当助手 `visibility_scope != 'PRIVATE'` 时，硬禁止绑定任意 `visibility_scope == 'PRIVATE'` 的知识库（抛 `123017`）；
   - **读侧交集裁剪**：运行期执行对话或 SPI 检索前，实时查询调用人有权访问且启用、且 `active_index_version` 就绪的租户知识库 ID 集合 `visibleKbIds`，对助手绑定的 `kbIds` 取交集后传入检索引擎；交集为空时自动无报错降级为纯大模型对话，绝不通过宽权限助手越权访问他人私有或事后收紧部门权限的知识库。

### 5.5 命名 SSE、跨节点流取消、DB 唯一真源上下文与内置护栏（`B84` / `C25`）

```mermaid
sequenceDiagram
    autonumber
    participant UI as 双轨前端 (U42 / fetch)
    participant GW as Cloud Gateway (C25 · 300s)
    participant SYS as cloud-system / bootstrap
    participant REDIS as Redis (配额 · Pub/Sub)
    participant LLM as 上游模型 / Mock Server

    UI->>GW: POST /admin/ext/ai/chat/stream (satoken-admin, X-Tenant-Id)
    GW->>SYS: 路由转发 solid-ext-ai-stream (禁缓冲)
    SYS->>SYS: 1. 强校会话本人归属 / 自动新建会话 (观察态禁入)
    SYS->>SYS: 2. 解析模型 & 交集裁剪知识库 & 校验双层硬配额
    SYS->>SYS: 3. 落库 USER 与占位 STREAMING ASSISTANT 消息
    SYS-->>UI: SSE event: meta {streamId, sessionId, userMsgId, assistantMsgId}
    SYS->>SYS: 4. 前置 AiGuardrail 检查 & RAG 混合召回融合
    opt 命中知识片段
        SYS-->>UI: SSE event: rag_retrieved ([...])
    end
    SYS->>LLM: 流式推理 (OkHttp + ActiveStreamRegistry 挂载取消钩子)
    loop 增量吐出
        LLM-->>SYS: delta.reasoning_content / <think> / text
        SYS-->>UI: SSE event: reasoning / event: text
    end
    alt 用户点击停止生成 (POST /chat/cancel/{streamId})
        UI->>SYS: 请求取消 (可命中任意后端节点)
        SYS->>SYS: 校验 (tenantId, userId) 归属
        SYS->>REDIS: 本机 cancel + Pub/Sub 广播跨节点 ActiveStreamRegistry.cancel
        SYS-->>UI: SSE event: done ("[DONE]") & 半程入库 CANCELLED
    else 正常完成 / 输出护栏替换
        SYS->>SYS: CitationExtractor 提取 [1] 溯源 & 落库 COMPLETED + citations_json
        SYS-->>UI: SSE event: citation / guardrail_replaced / done ("[DONE]")
    end
    SYS->>REDIS: AiUsageSettlementListener 结算配额 & 写入脱敏 ext_ai_audit_log
```

1. **命名 SSE 协议与 `meta` 首帧握手**：
   - 支持不传 `sessionId` 直接发起首问（在同事务先创建 `ext_ai_session` 并截断首问作标题，再建 `USER` 与占位 `STREAMING` `ASSISTANT` 消息）；
   - 设置响应头 `X-Ai-Stream-Id`、`X-Ai-Session-Id` 并经 `[B84]`/`[C25]` 自动输出 `X-Accel-Buffering: no` 与 `Cache-Control: no-cache, no-transform`；**首帧立即发射自定义事件 `event: meta`**，随后严格遵循底座 `SseTokenStreamBridge` 10 类命名事件语义（`rag_retrieved` / `reasoning` / `text` / `citation` / `guardrail_replaced` / `done` [payload 固定 `"[DONE]"`] / `error`），并吃透 `[B84]` `delta.reasoning_content` 与 `<think>` 双协议解析。
2. **跨节点归属校验流取消**：
   - 启动流式生成时将 `(streamId -> {tenantId, userId})` 元数据写入短 TTL Redis 键（`solid:ext:ai:stream:{streamId}`，对齐 `300s`），并在 `finally` 清除；
   - `POST /admin/ext/ai/chat/cancel/{streamId}` 强校当前登录 `(tenantId, userId)` 匹配归属（不匹配抛 `123020`），若匹配则先执行本机 `ActiveStreamRegistry.cancel(streamId)`，再向 Redis Pub/Sub 频道 `solid:ext:ai:stream-cancel` 广播让真正持有长连接的实例立刻切断 `OkHttpClient` Call；取消或网络中断时已输出文本落库 `ext_ai_message(status = CANCELLED)`。
3. **DB 唯一真源上下文、引用落库与末尾重生成**：
   - 历史对话不写入 Redis `ChatMemoryManager`；每次发起新对话直接从 `ext_ai_message` 查出最近 `replaced = 0` 且 `status IN ('COMPLETED', 'CANCELLED')`（`content` 非空）的消息，按 `assistant.history_turns` 截断并受 `maxContextTokens` 预算从最旧一轮丢弃；
   - 仅支持针对会话最后一条助手消息发起重生成：置旧轮次助手记录 `replaced = 1` 后按既定用户提问重推流，确保重新生成无任何 Redis 脏上下文残留；
   - 流结束时由 `CitationExtractor` 提取行内 `[1]` 引用编号映射的 `citations_json` 写入 `ext_ai_message`（单片段截断至 `citationSnippetMaxChars = 300`）。

### 5.6 双层硬配额映射（`B83`）、完结结算与永久脱敏审计

1. **12 维配额优先级合并**：
   - 通过实现 `[B83]` `AiQuotaPolicyResolver` 从 `ext_ai_quota_policy` 构造 `AiQuotaPolicy`（搭配本地 Caffeine + Redis Pub/Sub 失效缓存）：
     - 租户总上限：取 `TENANT_DEFAULT` + `model_id = targetModelId` 与 `model_id = 0`（同维度取非空更严格/专属模型优先规则合并）；
     - 用户级上限：**当存在 `USER_OVERRIDE` 启用记录时覆盖 `TENANT_DEFAULT.user_default_*` 对应字段**（`USER_OVERRIDE` 未设值的字段保持对租户默认值退让或取专属覆盖）；任意维度值为 `0` 直接等效硬禁额，`NULL` 表示该维不设限；
   - 发起流式或 SPI 调用前调用 `AiQuotaChecker.checkQuota(tenantId, modelKey, userId, estimatedPromptTokens)`（其中 `modelKey = String.valueOf(modelId)` 结合 `[B83]` 彻底规避同租户多模型串表缺陷）；超限直接硬拒返回 `123021`~`123024`；
   - **单次宽容与结算回写**：流式生成中途若突破余量不强行腰斩当轮回答，待完成或取消时经 `[B83]`/`[B84]` `AiUsageSettlementListener#onSettled(AiUsageSettlementEvent)` 回写真实或估算 `totalTokens` 与请求次数，下一次调用前立即硬拒。
2. **永久脱敏审计与 `04:00` 清理**：
   - 实现 `AiAuditLogHandler` 接收底座 `AtengAiObservabilityListener` 回调（含取消估算态 `STATUS_CANCELLED` / `STATUS_CLIENT_ABORTED`），强制执行 PII 脱敏并截断至 `<= 256` 字符写入 `ext_ai_audit_log`，结合模型单价计算 `estimated_cost`；
   - 每日 `04:00` 通过 Redis 分布式锁（`solid:ext:ai:audit-cleanup-lock`）分批清理超 `audit.retentionDays`（`<= 0` 跳过）历史流水，并同步清扫 `ext-ai/tmp/` 下超过 `24h` 的未提交孤儿对象（严禁传入 `ext-ai/kb/`）。

---

## 6. 业务错误码明细（`123001 ~ 123026`）与全量 REST API 契约

### 6.1 `ExtAiResultCode` 错误码明细（严格归属 `123000 ~ 123999`）

| 错码 | 常量名 | HTTP 映射 | 默认中文文案 | 触发场景说明 |
| :---: | :--- | :---: | :--- | :--- |
| `123001` | `AI_MODEL_NOT_FOUND` | `404` | AI 模型不存在或无权访问 | 按 ID/编码未命中本租户或平台共享模型 |
| `123002` | `AI_MODEL_UNAVAILABLE` | `400` | 当前未配置可用对话模型或模型已停用 | 默认助手未配模型、模型停用或平台取消共享（Fail-Closed） |
| `123003` | `AI_MODEL_CODE_EXISTS` | `409` | 模型编码在当前租户下已存在 | 同租户 `modelCode` 重复 |
| `123004` | `AI_MODEL_SSRF_BLOCKED` | `400` | 模型服务地址不合法或未通过内网安全白名单校验 | 非 HTTP/HTTPS、含凭据、命中黑名单或未配白名单的私网地址 |
| `123005` | `AI_PLATFORM_MODEL_READONLY` | `403` | 平台共享模型仅平台管理员可编辑或删除 | 普通租户/观察态修改、删除、启停或设共享平台模型 |
| `123006` | `AI_MODEL_IN_USE` | `409` | 该模型已被知识库、助手或配额规则引用，请先解绑后再删除 | 删除仍被引用的模型 |
| `123007` | `AI_MODEL_TEST_FAILED` | `502` | 模型连通性探测失败，请检查密钥、地址或模型标识 | 已存模型探活超时、上游鉴权失败或维度不匹配 |
| `123008` | `AI_PROMPT_NOT_FOUND` | `404` | 提示词版本不存在或无权访问 | 未找到指定提示词版本 |
| `123009` | `AI_PLATFORM_PROMPT_READONLY` | `403` | 平台共享提示词仅平台管理员可修改，请先克隆至本租户 | 普通租户试图改删平台共享提示词 |
| `123010` | `AI_PROMPT_IN_USE` | `409` | 该提示词已被启用助手引用，禁止删空全部版本 | 删除助手仍在消费的提示词编码最后一个版本 |
| `123011` | `AI_KB_NOT_FOUND_OR_REBUILDING` | `409` | 知识库不存在或正在重建索引中，请稍后再试 | 重建锁期间试图上传/删改文档，或访问不存在的知识库 |
| `123012` | `AI_KB_CAPACITY_EXCEEDED` | `400` | 知识库切片数超出当前轻量存储模式上限，请精简文档或启用 Milvus | `db` 模式单库超 `20,000` 切片或总预算超上限 |
| `123013` | `AI_KB_DOC_DUPLICATE` | `409` | 当前知识库已存在相同内容的文档，请勿重复上传 | 同库 SHA-256 哈希重复校验命中 |
| `123014` | `AI_KB_DOC_FORMAT_INVALID` | `400` | 文档格式不受支持、魔数校验失败或超出 20MB 限制 | 非 `.pdf`/`.docx`/`.xlsx`/`.txt`/`.md`、超限或触发 Zip 炸弹 |
| `123015` | `AI_KB_UPLOAD_SESSION_INVALID` | `400` | 文档上传会话不存在、已过期或归属无效 | 三模上传令牌缺失、越权、分片残缺或已消费 |
| `123016` | `AI_KB_DOC_INDEXING_CONFLICT` | `409` | 文档正在解析切片中，请勿并发删除或重复提交 | `INDEXING` 租约有效期内执行冲突删改 |
| `123017` | `AI_ASSISTANT_PRIVATE_KB_FORBIDDEN` | `400` | 非私有可见的助手严禁绑定个人私有知识库 | 创建/更新 `ALL_TENANT`/`SPECIFIED_DEPT_ROLE` 助手绑 `PRIVATE` 库 |
| `123018` | `AI_ASSISTANT_BUILTIN_PROTECTED` | `403` | 系统内置通用助手不可删除或修改编码 | 删除 `built_in = 1` 助手或篡改 `default` 编码 |
| `123019` | `AI_SESSION_FORBIDDEN` | `403` | 无权访问他人个人对话会话或禁止跨租户观察态发起对话 | 他人越权读取会话、或超管非零观察态建聊/重生成 |
| `123020` | `AI_STREAM_CANCEL_FORBIDDEN` | `403` | 流式会话不存在或无权中止该生成任务 | 取消不存在或归属他人的 `streamId` |
| `123021` | `AI_QUOTA_TENANT_REQUEST_EXCEEDED` | `429` | 当前租户 AI 调用次数已达上限，请明日再试或联系管理员调整 | 触发租户日/月请求次数硬上限或 `0` 禁额 |
| `123022` | `AI_QUOTA_TENANT_TOKEN_EXCEEDED` | `429` | 当前租户 AI Token 配额已耗尽，请明日再试或联系管理员调整 | 触发租户日/月 Token 硬上限 |
| `123023` | `AI_QUOTA_USER_REQUEST_EXCEEDED` | `429` | 您的个人 AI 调用次数已达今日或本月上限 | 触发用户个人请求次数硬上限或 `0` 禁额 |
| `123024` | `AI_QUOTA_USER_TOKEN_EXCEEDED` | `429` | 您的个人 AI Token 配额已达上限 | 触发用户个人 Token 硬上限 |
| `123025` | `AI_RATE_LIMIT_EXCEEDED` | `429` | AI 请求过于频繁，请稍后重试 | 触发 `AiRateLimiter` RPS / TPM 瞬时流控 |
| `123026` | `AI_GUARDRAIL_BLOCKED` | `400` | 请求内容触发安全合规护栏拦截，已中止本次请求 | `preGuardrail` 命中拦截规则或超长度硬限 |

### 6.2 全量 REST API 端点矩阵（`/admin/ext/ai/**` · 零匿名白名单，全部 `@SaCheckLogin` + `@SaCheckPermission`）

| 分组 | 方法与路径 | 权限标识 | 核心说明与 `@OperateLog` |
| :--- | :--- | :--- | :--- |
| **模型** | `GET /admin/ext/ai/models/page` | `ext:ai:model:list` | 分页（可选含 `platform_shared=1`；仅返 `apiKeyMasked`、`hasApiKey`） |
| **模型** | `GET /admin/ext/ai/models/options` | `ext:ai:chat:use` \|\| `ext:ai:kb:manage` \|\| `ext:ai:assistant:manage` | 按 `modelType` 过滤启用且可见的模型轻量选项（含维度与单价，零凭据） |
| **模型** | `GET /admin/ext/ai/models/{id}` | `ext:ai:model:list` | 模型详情（`apiKeyMasked` + `customHeaderKeys`，严禁出明文） |
| **模型** | `POST /admin/ext/ai/models` | `ext:ai:model:manage` | 新建模型（SSRF 检查、加密落库、Pub/Sub 广播 + `@OperateLog`） |
| **模型** | `PUT /admin/ext/ai/models/{id}` | `ext:ai:model:manage` | 编辑模型（只写掩码留空保留旧密文、禁改共享平台模型 + `@OperateLog`） |
| **模型** | `PUT /admin/ext/ai/models/{id}/status` | `ext:ai:model:manage` | 启停切换 + 驱逐 `OkHttpClient` 广播（`@OperateLog`） |
| **模型** | `DELETE /admin/ext/ai/models/{ids}` | `ext:ai:model:manage` | 软删模型（校验无引用 + `@OperateLog`） |
| **模型** | `POST /admin/ext/ai/models/{id}/test` | `ext:ai:model:manage` | 仅对已落库模型发最小探活（`10s` 超时） |
| **提示词** | `GET /admin/ext/ai/prompts/page` | `ext:ai:prompt:list` | 分页（含本租户与 `platform_shared` 提示词组汇总与生产版本） |
| **提示词** | `GET /admin/ext/ai/prompts/{code}/versions` | `ext:ai:prompt:list` | 查询同编码全部历史版本列表（`versionNo` 倒序） |
| **提示词** | `GET /admin/ext/ai/prompts/options` | `ext:ai:assistant:manage` | 可选启用提示词编码下拉 |
| **提示词** | `POST /admin/ext/ai/prompts` | `ext:ai:prompt:manage` | 新建提示词首个版本或为现有编码追加新版本（`@OperateLog`） |
| **提示词** | `PUT /admin/ext/ai/prompts/{id}` | `ext:ai:prompt:manage` | 编辑草稿/指定版本内容与变量定义（`@OperateLog`） |
| **提示词** | `POST /admin/ext/ai/prompts/{id}/promote` | `ext:ai:prompt:manage` | 将指定版本发布为 `PROD`（原子切流旧 `PROD` 退历史）或 `CANARY`（`@OperateLog`） |
| **提示词** | `POST /admin/ext/ai/prompts/{id}/clone` | `ext:ai:prompt:manage` | 一键克隆平台共享提示词至本租户（`@OperateLog`） |
| **提示词** | `DELETE /admin/ext/ai/prompts/{id}` | `ext:ai:prompt:manage` | 物理删草稿 / 软删非唯一绑定版本（`@OperateLog`） |
| **知识库** | `GET /admin/ext/ai/kbs/page` | `ext:ai:kb:list` | 分页（管理视域/可见性过滤 + 索引与重建状态） |
| **知识库** | `GET /admin/ext/ai/kbs/options` | `ext:ai:assistant:manage` | 返回调用人当前可见启用知识库选项（含维度与检索模式） |
| **知识库** | `GET /admin/ext/ai/kbs/{id}` | `ext:ai:kb:list` | 知识库详情与容量指标 |
| **知识库** | `POST /admin/ext/ai/kbs` | `ext:ai:kb:manage` | 新建知识库（锁定 `embedding_model_id` 与维度 + `@OperateLog`） |
| **知识库** | `PUT /admin/ext/ai/kbs/{id}` | `ext:ai:kb:manage` | 修改名称、默认分块策略与可见性授权（不可直改模型维度 + `@OperateLog`） |
| **知识库** | `POST /admin/ext/ai/kbs/{id}/rebuild` | `ext:ai:kb:manage` | 触发异步更换 Embedding 模型/重建 `index_version + 1`（`@OperateLog`） |
| **知识库** | `DELETE /admin/ext/ai/kbs/{ids}` | `ext:ai:kb:manage` | 软删知识库并异步回收切片、Milvus 集合与对象（`@OperateLog`） |
| **知识库** | `POST /admin/ext/ai/kbs/{id}/search-test` | `ext:ai:kb:list` | 单库召回命中效果测试（支持临时下拉指定可见 `RERANK` 模型对比） |
| **文档** | `POST /admin/ext/ai/kbs/{kbId}/docs/upload-init` | `ext:ai:kb:manage` | 三模文档上传会话初始化（`<= 20MB`、5 类格式声明） |
| **文档** | `PUT /admin/ext/ai/kbs/upload-parts/{uploadToken}/{partNumber}` | `ext:ai:kb:manage` | `SERVER_PROXY` 原始二进制分片上传（`<= 4MB`/片） |
| **文档** | `POST /admin/ext/ai/kbs/{kbId}/docs/upload-commit` | `ext:ai:kb:manage` | 一步消费上传令牌、魔数/Zip 炸弹/SHA-256 排重并异步摄取（`@OperateLog`） |
| **文档** | `POST /admin/ext/ai/kbs/{kbId}/docs/manual` | `ext:ai:kb:manage` | 直接新建纯文本/Markdown FAQ 文档并入库切片（`@OperateLog`） |
| **文档** | `GET /admin/ext/ai/kbs/{kbId}/docs/page` | `ext:ai:kb:list` | 知识库文档分页与解析进度状态 |
| **文档** | `POST /admin/ext/ai/kbs/docs/{docId}/retry` | `ext:ai:kb:manage` | 重试 `FAILED` 文档（`@OperateLog`） |
| **文档** | `DELETE /admin/ext/ai/kbs/docs/{docId}` | `ext:ai:kb:manage` | 删文档并清理对应版本切片、向量及原文件（`@OperateLog`） |
| **切片** | `GET /admin/ext/ai/kbs/docs/{docId}/chunks/page` | `ext:ai:kb:list` | 分页检视指定文档当前索引版本切片与启停态 |
| **切片** | `PUT /admin/ext/ai/kbs/chunks/{chunkId}` | `ext:ai:kb:manage` | 编辑单条切片正文/启用态并自动重算嵌入与刷索引（`@OperateLog`） |
| **助手** | `GET /admin/ext/ai/assistants/page` | `ext:ai:assistant:list` | 管理端助手分页（含自动懒初始化 `default` 通用助手） |
| **助手** | `GET /admin/ext/ai/assistants/available` | `ext:ai:chat:use` | 对话消费端：返回调用人当前可见且启用的助手列表（含开场白与推荐提问） |
| **助手** | `GET /admin/ext/ai/assistants/{id}` | `ext:ai:assistant:list` | 助手详情 |
| **助手** | `POST /admin/ext/ai/assistants` | `ext:ai:assistant:manage` | 新建助手（拦截非私有助手绑 `PRIVATE` 知识库 + `@OperateLog`） |
| **助手** | `PUT /admin/ext/ai/assistants/{id}` | `ext:ai:assistant:manage` | 修改助手配置与知识库绑定（`@OperateLog`） |
| **助手** | `PUT /admin/ext/ai/assistants/{id}/status` | `ext:ai:assistant:manage` | 启停助手（`@OperateLog`） |
| **助手** | `DELETE /admin/ext/ai/assistants/{ids}` | `ext:ai:assistant:manage` | 软删助手（硬禁止删 `built_in=1` 默认助手 + `@OperateLog`） |
| **对话** | `GET /admin/ext/ai/sessions/page` | `ext:ai:chat:use` | 本人个人会话列表（强锁 `(tenantId, userId)`，禁止观察态代看） |
| **对话** | `GET /admin/ext/ai/sessions/{sessionId}/messages` | `ext:ai:chat:use` | 本人单会话完整历史消息（含 `reasoningContent` 与持久化 `citations`） |
| **对话** | `POST /admin/ext/ai/sessions` | `ext:ai:chat:use` | 显式新建个人空会话（观察态硬拒 `123019`） |
| **对话** | `PUT /admin/ext/ai/sessions/{sessionId}` | `ext:ai:chat:use` | 重命名/置顶/切换允许的临时模型 |
| **对话** | `DELETE /admin/ext/ai/sessions/{sessionId}` | `ext:ai:chat:use` | 软删本人个人会话 |
| **流式** | `POST /admin/ext/ai/chat/stream` | `ext:ai:chat:use` | 命名 SSE 流式对话（支持首问建会话、末尾重生成 `regenerateMessageId`、双层硬配额拦截） |
| **流式** | `POST /admin/ext/ai/chat/cancel/{streamId}` | `ext:ai:chat:use` | 归属校验 + 本机取消 + Redis Pub/Sub 跨实例中止流 |
| **配额** | `GET /admin/ext/ai/quotas/policies` | `ext:ai:quota:list` | 查询租户默认与用户覆写配额策略列表 |
| **配额** | `GET /admin/ext/ai/quotas/my-summary` | `ext:ai:chat:use` | 当前登录用户在当前租户今日/本月实时余量摘要（供对话台角标展示） |
| **配额** | `PUT /admin/ext/ai/quotas/policies` | `ext:ai:quota:manage` | 创建或幂等更新 `TENANT_DEFAULT`/`USER_OVERRIDE` 策略（`@OperateLog`） |
| **配额** | `DELETE /admin/ext/ai/quotas/policies/{id}` | `ext:ai:quota:manage` | 物理删除指定配额策略还原默认规则（`@OperateLog`） |
| **审计** | `GET /admin/ext/ai/audit/logs/page` | `ext:ai:audit:list` | 只读脱敏调用审计分页（按时间/用户/模型/状态/来源筛选） |
| **审计** | `GET /admin/ext/ai/audit/summary` | `ext:ai:audit:list` | 租户维度请求数、Token 消耗与估算费用汇总统计 |

---

## 7. Cloud 双路由、Nacos、Compose 与 `extensions-manifest.mjs` 裁剪契约

### 7.1 Cloud 双网关路由与三处同源配置

1. 在 `ateng-solid-cloud/ateng-solid-cloud-gateway/src/main/resources/application.yml`、`deploy/nacos/ateng-solid-cloud-gateway.yaml` 与 `deploy/nacos/gateway-routes.json` 新增 `EXT:AI_CFG` 围栏内的受保护双路由（**零 `exclude-paths` / `anonymous-only-paths` 放行**）：
   ```yaml
   # === EXT:AI_CFG:START ===
   - id: solid-ext-ai-stream
     uri: lb://ateng-solid-cloud-system
     order: -10
     predicates:
       - Path=/admin/ext/ai/chat/stream
     metadata:
       response-timeout: 300000
   - id: solid-ext-ai
     uri: lb://ateng-solid-cloud-system
     order: 0
     predicates:
       - Path=/admin/ext/ai/**
     metadata:
       response-timeout: 60000
   # === EXT:AI_CFG:END ===
   ```
2. 配套新增 `CloudGatewayExtAiContractTest` 与 `CloudGatewayExtAiRouteIntegrationTest`，验证路由顺序匹配、`401` 拦截、吃透 `[C25]` 对 `POST text/event-stream` 自动补齐 `X-Accel-Buffering: no` 与 `Cache-Control: no-cache, no-transform` 的零缓冲直通穿透。

### 7.2 Compose 编排围栏（`deploy/compose/`）

在 `deploy/compose/.env.example`、`compose.yaml` 与 `compose.cloud.yaml` 增加 `EXT:AI_COMPOSE` 围栏（默认关闭、默认 `db` 向量模式，**不默认拉起外部 Milvus 容器**）：

```dotenv
# === EXT:AI_COMPOSE:START ===
SOLID_EXT_AI_ENABLED=false
SOLID_EXT_AI_VECTOR_MODE=db
# === EXT:AI_COMPOSE:END ===
```

### 7.3 `scripts/customize/extensions-manifest.mjs` 声明式裁剪条目（`id: 'ai'`）

- 复合并激活已提前在 `SHARED_FOUNDATION_ASSETS` 登记的 `id: 'document'`（`owners: ['ai', 'document']`，`DOCUMENT_SHARED_DEP` / `DOCUMENT_SHARED_CFG`）：仅当 `ai` 与 `document` **同时**被裁出时方允许剥离 `ateng-boot-document`。
- 在 `OFFICIAL_EXTENSIONS` 新增 `id: 'ai'` 条目：
  - `requiresExtensions: []`、`requiresServer: true`、`skipProdFiles: false`
  - `anchorsExclusionMarkerIds: ['AI_DEP', 'AI_CFG', 'AI_COMPOSE', 'AI_PROXY', 'AI_CHUNK']`
  - `anchorsExclusionPatterns`: `[/ateng\.solid\.ext\.ai\./g, /ateng-solid-ext-ai/g, /ateng\.boot\.(?:ai|milvus)\./g, /ateng-boot-(?:ai|milvus)/g, /@atengk\/ai-chat-vue/g]`
  - `runtimeToggleConfigKeys: ['ateng.solid.ext.ai.enabled']`、`runtimeToggleEnvVars: ['SOLID_EXT_AI_ENABLED']`
  - `server`: `mavenModules: ['ateng-solid-ext-ai']`、`hostDependencies`（`bootstrap` 与 `cloud-system` 的 `AI_DEP`）、`yamlMarkerBlocks`（含 `bootstrap`/`cloud-system`/`cloud-gateway` 及 Nacos 模板中的 `AI_CFG`）、`javaMarkerBlocks`（`CloudConfigTemplatesContractTest`）、`gatewayRouteIds: ['solid-ext-ai-stream', 'solid-ext-ai']`、`gatewayExcludePaths: []`、`securityExcludePaths: []`、`classSuffixes: ['ExtAiProperties']`；
  - `adminWeb`: `moduleDirs: ['src/modules/ext-ai']`、`packageDependencies: ['@atengk/ai-chat-vue']`、`jsMarkerBlocks`（`vite.config.ts` 中的 `AI_PROXY` 与 `AI_CHUNK`）、`nginxMarkerBlocks`（`default.conf.template` 中的 `AI_PROXY`）；
  - `adminWebVben`: `moduleDirs: ['apps/web-solid/src/modules/ext-ai']`、`packageDependencies: ['markdown-it', 'dompurify']`、`jsMarkerBlocks`（`apps/web-solid/vite.config.ts` 中的 `AI_PROXY`）、`nginxMarkerBlocks`（`deploy/docker/default.conf.template` 中的 `AI_PROXY`）、`cspellWords: ['rerank', 'milvus', 'dashscope', 'dompurify', 'extai']`；
  - `e2e`: `extraPaths: ['e2e/src/mocks/openai-mock-server.ts', 'e2e/src/clients/ext-ai-api-client.ts', 'e2e/src/core/ext-ai-rules.ts', 'e2e/src/pages/ext-ai-actions.ts', 'e2e/tests/e2e/ext-ai.spec.ts', 'e2e/tests/unit/ext-ai-rules.spec.ts']`；
  - `compose`: `markerIds: ['AI_COMPOSE']`、`envVars: ['SOLID_EXT_AI_ENABLED', 'SOLID_EXT_AI_VECTOR_MODE']`。

---

## 8. 分层双轨管理端交互规格 (`admin-web` & `admin-web-vben`)

> 自研端路径 `ateng-solid-admin-web/src/modules/ext-ai/`；VBen 端路径 `ateng-solid-admin-web-vben/apps/web-solid/src/modules/ext-ai/`（严守 `ADR-0010` 零 `@atengk/*` 约束）。两端统一配置 `/admin/ext/ai/chat/stream` `300s` 代理超时且关闭 Nginx `proxy_buffering`/`gzip`。

### 8.1 页面骨架：`62000 AI 中心`（5 子菜单信息架构）

1. **`62100 智能对话`（面向全员消费）**：
   - 左侧会话边栏（新建、置顶、重命名、删除个人会话，只查本人历史）+ 顶部助手切换下拉（展示可见助手与可选临时模型切换）+ 实时个人配额余额徽标（调用 `GET /quotas/my-summary`）；
   - 中间对话流：支持开场白与推荐追问芯片、思考链独立折叠区（`event: reasoning` 实时展开、完成自动收敛计时）、正文富文本流、行内 `[1]` 引用编号点击展开/跳转底层切片来源抽屉（`citations`）、停止生成按钮（持有 `meta.streamId` 调用 `/chat/cancel/{streamId}`）与最后一条助手回复「重新生成」按钮；**首期对话输入框不显示本地文件/图片附件上传按钮**。
2. **`62200 知识库`**：
   - 知识库列表（展示编码、名称、检索模式 `HYBRID`/`BM25_ONLY`、绑定嵌入模型与维度、可见范围、激活索引版本 `v{activeIndexVersion}` 与重建状态）；
   - 知识库详情抽屉（含 3 Tab）：① 文档管理（三模自适应拖拽上传 `<= 20MB` 五格式白名单、新建手工纯文本 FAQ、失败文档一键重试、删文档）；② 切片检视（按文档筛选切片列表、在线启停开关与正文编辑重算向量）；③ 召回命中测试（输入问题实时展示混合召回得分与可选临时 `RERANK` 模型重排效果对比）；独立「更换模型并异步重建」确认弹窗。
3. **`62300 助手与提示词`（双 Tab）**：
   - Tab A — 企业助手管理：配置名称、编码（`default` 不可删/改）、可见范围（`ALL_TENANT` / `SPECIFIED_DEPT_ROLE` / `PRIVATE`，选非 `PRIVATE` 时禁用选私有库）、绑定对话模型、版本化提示词（`PROD`/`CANARY`）、多知识库（支持跨维度异构库混绑）、可选 `RERANK` 模型、`topK`/`rerankTopN`/`minScore`/`temperature`/`historyTurns`（`<= 20`）、开场白与推荐提问；
   - Tab B — 版本化提示词库：列表与历史版本抽屉（新建草稿、编辑、一键发布 `PROD`/`CANARY` 与任意历史版本回滚、一键克隆平台共享提示词）。
4. **`62400 模型管理`**：
   - 分页与筛选（`CHAT` / `EMBEDDING` / `RERANK`、租户自建 / 平台共享只读徽标）；新增/编辑抽屉采用只写不回显掩码（`apiKey` 留空保留原密文）、按类型动态显示维度（`EMBEDDING`）或重排协议（`RERANK`：`AUTO`/`OPENAI_COMPATIBLE`/`DASHSCOPE`）、百万 Token 定价；仅对已保存模型开放「连通性探活」按钮。
5. **`62500 配额与审计`（双 Tab）**：
   - Tab A — 双层配额策略：分区展示「租户默认上限与默认单人配额（`TENANT_DEFAULT`）」与「指定用户覆写策略（`USER_OVERRIDE`）」，清晰标注留空不限 / `0` 显式禁止 / 正整数硬上限，支持一键删除覆写还原默认；
   - Tab B — 只读脱敏调用审计：顶部统计概览卡片（调用总次、总 Token、估算总费用）+ 只读分页流水（展示脱敏截断摘要、状态、首字耗时与追踪 `traceId`，严禁修改或删除）。

### 8.2 自研端（`admin-web`）特有工程隔离

1. **受控驱动 `@atengk/ai-chat-vue`（`U42` / `U43`）**：
   - 消费 `@atengk/ai-chat-vue` 与自定义 `StreamClient`（注入动态 `defaultHeaders` 获取最新 `satoken-admin` + `X-Tenant-Id`），通过 `onSseEvent` 完整分流 `meta`（保存 `streamId`/`sessionId`）、`rag_retrieved`、`reasoning`、`text`、`citation`、`guardrail_replaced`、`done`、`error`；会话切页直接由后端 REST 驱动受控 `messages`；**首期不引入 `mermaid` 可选依赖**。
2. **`vite.config.ts` 与 Nginx 代理拆包围栏**：
   - `vite.config.ts` 新增 `EXT:AI_PROXY`（`/admin/ext/ai/chat/stream` `timeout: 300_000`、`proxyTimeout: 300_000`）与 `EXT:AI_CHUNK`（`@atengk/ai-chat-vue`、`markdown-it`、`katex`、`prismjs` 返回 `undefined` 随动态路由懒加载，不打入 `vendor-ateng-ui` 或首屏）；
   - `deploy/docker/default.conf.template` 在 `location ^~ /admin/` 之前新增 `EXT:AI_PROXY`（`location = /admin/ext/ai/chat/stream` 配 `proxy_buffering off; proxy_cache off; gzip off; proxy_read_timeout 300s; proxy_send_timeout 300s;`）。

### 8.3 VBen 端（`admin-web-vben`）特有实现规范

- 严守 `ADR-0010` 零 `@atengk/*`：
  - 在 `pnpm-workspace.yaml` `catalog:` 与 `apps/web-solid/package.json` 仅按需引入 **`markdown-it`** 与 **`dompurify`**（`@types/dompurify` 随 dev），并通过异步 `import()` 封装纯安全 Markdown 渲染组件（禁止使用 `v-html` 未清洗渲染，不引 `katex`/`prismjs`/`mermaid`）；
  - 复用 `ext-notice` 已验证的原生 `fetch + ReadableStream + TextDecoder` 解析器，精确按双换行分帧解析 `event:` 与 `data:`（完整处理 `meta`/`rag_retrieved`/`reasoning`/`text`/`citation`/`guardrail_replaced`/`done`/`error`），支持 `AbortController` 与主动调用 `/cancel/{streamId}`；
  - `apps/web-solid/vite.config.ts` 与 `deploy/docker/default.conf.template` 对称增补 `EXT:AI_PROXY` 围栏（`300s` + 禁用缓冲/gzip）。

### 8.4 双轨对称 `data-testid` 契约

| 区域 | 对称 `data-testid` 标识 |
| :--- | :--- |
| **智能对话 (`62100`)** | `ext-ai-chat-page`、`ai-chat-session-list`、`ai-chat-new-session-btn`、`ai-chat-assistant-select`、`ai-chat-quota-badge`、`ai-chat-messages`、`ai-chat-reasoning-toggle-<id>`、`ai-chat-citations-panel-<id>`、`ai-chat-input`、`ai-chat-send-btn`、`ai-chat-stop-btn`、`ai-chat-regenerate-btn` |
| **知识库 (`62200`)** | `ext-ai-kb-page`、`ai-kb-table`、`ai-kb-add-btn`、`ai-kb-rebuild-btn-<id>`、`ai-kb-detail-drawer`、`ai-kb-doc-upload`、`ai-kb-doc-manual-btn`、`ai-kb-doc-table`、`ai-kb-chunk-table`、`ai-kb-search-test-input`、`ai-kb-search-test-btn` |
| **助手与提示词 (`62300`)** | `ext-ai-assistant-page`、`ai-assistant-table`、`ai-assistant-add-btn`、`ai-assistant-drawer`、`ai-prompt-table`、`ai-prompt-add-btn`、`ai-prompt-versions-drawer`、`ai-prompt-promote-btn-<id>`、`ai-prompt-clone-btn-<id>` |
| **模型管理 (`62400`)** | `ext-ai-model-page`、`ai-model-table`、`ai-model-add-btn`、`ai-model-drawer`、`ai-model-test-btn-<id>` |
| **配额与审计 (`62500`)** | `ext-ai-quota-page`、`ai-quota-policy-table`、`ai-quota-add-btn`、`ai-quota-drawer`、`ai-audit-table`、`ai-audit-summary-cards` |

---

## 9. 离线零密钥 E2E 验收矩阵、裁剪回归与 `T0 ~ T6` 实施工单

### 9.1 离线双态双端黑盒 `e2e/` 验收矩阵（零外网 / 零真实模型密钥 / 零外部 Milvus 容器）

1. **`ext=off`（纯内核零回归）**：菜单隐藏一级 `62000 AI 中心`（及 `62100 ~ 62500`）、直调 `/admin/ext/ai/**` 全部拒止/未挂载、核心认证/系统与既有扩展回归全绿。
2. **`ext=on`（单体 + Cloud 三壳双态 × 自研 + VBen 双端，配合本地 Node `e2e/src/mocks/openai-mock-server.ts`）**：
   - **本地多协议 Mock Server**：仿真 `/v1/chat/completions`（流式发射 `delta.reasoning_content` 思考增量与含 `[1]` 引用标记回复，支持指定关键词可控慢速流出用于测试取消）、`/v1/embeddings`（按模型标识返回 64 维 / 128 维确定性归一化向量用于异构多库与换模重建测试）、`/v1/rerank`（OpenAI 兼容重排）与 `/api/v1/services/rerank/text-rerank/text-rerank`（百炼原生重排协议）；
   - **模型安全与只写掩码**：新增模型验证 `ext_ai_model.api_key_encrypted` 为密文且列表/详情仅出掩码 `sk-****`、编辑留空保留原密钥、SSRF 拦截私网/元数据地址且仅测已存模型、平台共享模型对普通租户只读禁改、操作日志 `sys_oper_log` 零 `apiKey` 明文；
   - **版本化提示词与知识库摄取重建**：提示词发版 `PROD` 切流/回滚与平台克隆；三模上传 `.pdf`/`.docx`/`.txt`/`.md`/`.xlsx`（拦截非法魔数与重复 SHA-256 `123013`）+ 手工文档入库 ➔ 验证 `db` 模式重启服务或内存清理后重启懒加载仍可命中召回 ➔ 编辑单切片重算向量验证召回内容实时更新 ➔ 同助手绑定 64 维 + 128 维异构多库验证 RRF + Rerank 精排 ➔ 触发更换模型异步重建 `index_version = 2` 验证旧版本检索无断档且并发删改被互斥拦截；
   - **可见性防御、流式取消与双层硬配额**：验证非私有助手禁绑 `PRIVATE` 库（`123017`）；先绑全租户库后将该库收紧为 `PRIVATE`/其他部门，普通员工提问验证交集裁剪静默跳过该库无泄露；流式发起首帧校验 `event: meta` + 思考链折叠 + `[1]` 引用落库刷新仍可见；点击停止生成触发跨节点 `/chat/cancel/{streamId}` 后状态落库 `CANCELLED` 并按估算结算配额；验证用户级 `0` 禁额与超配额硬拒（`123021`~`123024`）、物理删策略还原默认、只读 `ext_ai_audit_log` 脱敏截断（`<= 256` 字）、观察态禁代聊他人会话（`123019`）与 `UserDeletedEvent` 清理私有库/个人会话；
   - **双轨 UI 与 `prod` 守卫**：自研端（`@atengk/ai-chat-vue`）与 VBen 端（`markdown-it` + `dompurify` 安全清洗防 XSS）1:1 对称闭环；验证 `prod` 下缺失加密密钥、缺失 Redis 或通配符内网白名单触发启动 Fail-Fast。
3. **`customize.sh --mode full` 交叉裁剪回归**：
   - 验证**单独裁出 `document` 而保留 `ai`**：`SHARED_FOUNDATION_ASSETS.document` 引用计数仍为 `1`，`ateng-boot-document` 与 `DOCUMENT_SHARED_DEP` 完好留存，`ext-ai` 文档解析测试全绿；
   - 验证**单独裁出 `ai` 而保留 `document`**：仅移出 `ext-ai` 与 `ateng-boot-{ai,milvus}`、`@atengk/ai-chat-vue`、`markdown-it`、`dompurify` 及 `AI_*` 围栏；
   - 验证 **`ai × document` 双裁**：引用计数归零，完整净除 `ateng-boot-document`、`DOCUMENT_SHARED_*` 及全部 AI/文档双端资产，双前端构建与 ArchUnit 全部通过。

### 9.2 有序实施工单拆解（Tickets `T0 ~ T6`）

| 顺位 | 工单标题与归属仓 | 前置依赖 | 核心交付物与完成后准入线 |
| :---: | :--- | :---: | :--- |
| **`T0`** | **上游三底座 `B82~B86`、`C25`、`U42~U43` 本地联调就绪**（外部三底座） | 无 | **已完成刷新验真**：`ateng-boot-{ai,milvus}:1.2.2-SNAPSHOT`、`ateng-cloud-gateway:1.1.2-SNAPSHOT` 与 `@atengk/{ai-chat-vue,core}` 本地 Yalc 已在隔离副本无痕刷新并验真导出类型（外部三底座源码保持只读，合入 `main` 前仍须锁回正式版） |
| **`T1`** | **共享内核 `common/spi/ai` 与宿主机脱敏/架构守卫**（`ateng-solid-server`） | `T0` | `common` 新增 `io.github.atengk.solid.common.spi.ai.*`（命令/结果/4 方法 `SolidAiService`/`Noop`/`AiCommonAutoConfiguration`，零 `IBaseEnum`）；三壳 `operate-log.default-exclude-params` 追加 `apiKey`/`customHeaders`/`customHeadersJson`；`ArchitectureGuardTest` 与 `ResultCodeSegmentTest` 补齐 `ext-ai` 与 `123000~123999` 守卫 |
| **`T2`** | **`ateng-solid-ext-ai` 骨架、Flyway `220` 十表、模型与版本化提示词引擎**（`ateng-solid-server`） | `T1` | 新建 `ateng-solid-ext-ai` 挂入 `bootstrap` 与 `cloud-system`（`AI_DEP`）；双库 `ext_ai` `V1.0.0` 10 表（6 软删 + 4 物理）+ `62000~62503` 种子；`SolidExtAiProperties`、`ExtAiEnvironmentPostProcessor`（对称 OR 推导共享文档底座 + 最高优锁死 `milvus.langchain4j.enabled=false` + 关双写记忆/语义缓存）、`ExtAiProdFailFastGuard`（4 项硬守卫）、`SolidAiExtensionDescriptor`、`ExtAiResultCode`（`123001~123026`）；模型只写加密/SSRF 双检/已存探活/引用禁删/PubSub 驱逐、`ext_ai_prompt` 单表多行发版回滚克隆及模块 `CONTEXT.md`/`CONTEXT-MAP.md` |
| **`T3`** | **双模 RAG 知识库、三模文档摄取与索引原子重建引擎**（`ateng-solid-server`） | `T2` | 实现三模自适应上传一步消费（5 类格式魔数/Zip 炸弹/SHA-256 防重）+ 手工纯文本 FAQ + 关闭 Vision 转述；`db` 有界 LRU/TTL + Redis `kb_evict` 与 `milvus` `[B86]` 动态多集合分区键；按 `embeddingModelId` 分组召回 + RRF + `[B82]` Rerank 精排；单切片启停编辑重算；`5m` 摄取租约超时自愈；`index_version + 1` 互斥异步换模重建与 `ext-ai/{tmp,kb}/` 双前缀隔离 |
| **`T4`** | **企业助手、命名 SSE、跨节点取消、双层硬配额、Cloud/Compose 与 Manifest**（`server` + 根仓） | `T2`–`T3` | 实现 `default` 助手懒初始化、助手×知识库写阻断+读交集防御、`POST /chat/stream`（首帧 `meta`/DB 上下文/引用落库/内置护栏）+ 归属校验跨节点 Pub/Sub 取消；`TENANT_DEFAULT`/`USER_OVERRIDE` 12 维硬配额预检与 `AiUsageSettlementListener` 结算；永久脱敏审计 + `04:00` 清理 + `UserDeletedEvent` 清理；实现 `SolidAiService` SPI；Cloud 双路由（`solid-ext-ai-stream` `300s` `[C25]` & `solid-ext-ai`）+ 网关契约/集成测试；Compose `EXT:AI_COMPOSE`；`extensions-manifest.mjs` 注册 `id: 'ai'` 与交叉裁剪单测 |
| **`T5`** | **分层双轨管理端 `62000 AI 中心` 5 子页面与构建代理闭环**（`admin-web` + `admin-web-vben`） | `T3`–`T4` | 两端对称落地 5 子页面与 `data-testid`；自研端安装 `@atengk/ai-chat-vue` 受控驱动（注入自定义 `StreamClient` + `onSseEvent`、不引 `mermaid`）、`vite.config.ts` `EXT:AI_PROXY`/`EXT:AI_CHUNK` 与 Nginx `EXT:AI_PROXY`（`300s` 关缓冲/gzip）；VBen 端引入 `markdown-it` + `dompurify` 异步安全渲染与原生 `fetch` SSE 解析 + `EXT:AI_PROXY`；补齐双端 Vitest 单测 |
| **`T6`** | **全栈离线 Mock OpenAI `e2e/` 验收、交叉裁剪回归与四仓文档 1:1 收口**（全仓） | `T4`–`T5` | 新增 `e2e/src/mocks/openai-mock-server.ts` 并落地 `ext=off`、`ext=on`（单体/Cloud × 双端）与 `customize.sh --mode full`（`ai × document` 交叉裁剪 & VBen 净除）回归；推送前串行独占 CPU 执行全仓验证门禁；按 [`documentation-specification.md`](../agents/documentation-specification.md) 补齐 `ateng-solid-ext-ai/README.md` 与四仓 `llms.txt` |

---

## 10. 领域词汇表定稿锚点（已沉淀至 `ateng-solid-common/CONTEXT.md`）

> 以下 7 项核心 AI 领域术语已在本轮 `/grill-with-docs` 访谈定稿并同步落盘至 [`ateng-solid-common/CONTEXT.md`](../../ateng-solid-server/ateng-solid-common/CONTEXT.md)；开发落地时严禁退化或混用 `_Avoid_` 反模式词：

- **AI 服务口 (AI Service SPI)**：定义于公共层的纯 Java 抽象对话、知识检索与提示词渲染边界（含缺省零开销空实现），供系统内核、工作流及其他扩展在不引入底层 AI SDK 或扩展持久层的前提下安全消费企业 AI 能力。（_Avoid_: 在核心模块或其他扩展中直接依赖 `ateng-boot-ai`、`ateng-boot-milvus` 或跨模块注入 `ext-ai` 内部服务）
- **平台只读共享模型 (Platform Shared AI Model)**：由平台默认租户（`tenant_id = 0`）托管并显式标记向全平台租户只读开放的模型配置资产，租户仅可在消费配额内引用其全局主键而严禁克隆配置、编辑或回传其加密凭据。（_Avoid_: 将平台模型明文或密文密钥克隆到业务租户表、允许业务租户修改停用平台模型，或在实体停用后静默切换其他模型）
- **版本化提示词 (Versioned Prompt)**：在单张数据表内按同编码递增版本行托管多阶段生命周期（草稿、灰度、生产）且同编码至多唯一生效一个生产版本的提示词资产，支持一键发布切流与无损回滚，平台共享版本支持租户一键克隆为自有副本。（_Avoid_: 就地直接覆盖正在被线上助手消费的提示词正文，或以软删除草稿行导致同版本唯一索引二次冲突）
- **知识库与索引版本 (Knowledge Base & Index Version)**：以租户内隔离边界托管多格式文档切片与向量索引的知识聚合体，创建即锁定所属嵌入模型及向量维度并严格绑定当前激活索引版本号；更换嵌入模型时须后台异步新建下一索引版本并在全部就绪后原子切换。（_Avoid_: 开放知识库跨租户 `platform_shared` 共享、向同一集合写入异构维度向量，或在旧库未重建完成前阻断线上检索）
- **企业助手与可见性交集防御 (AI Assistant & Visibility Intersection Defense)**：聚合对话模型、版本化提示词、零至多个异构知识库与生成参数的企业消费端配置实体，严禁跨租户共享；在写侧禁止非私有助手绑定私有知识库，并在读侧实时计算助手绑定集合与调用人当前有权且就绪知识库的交集以阻断间接越权检索。（_Avoid_: 以助手创建者权限委托代理访问已被收紧或标为私有的知识库，或强迫助手仅绑定单一向量维度的知识库）
- **强隐私个人会话 (Personal Chat Session)**：严格绑定所属租户与归属用户本人读写的单线流式对话上下文与消息历史实体，禁止任何租户管理员或平台超管观察态窥视、导出或代为发起对话，并作为多轮上下文裁剪的唯一事实来源。（_Avoid_: 在跨租户观察态下浏览代聊他人会话、开启 Redis 与数据库双写历史导致重新生成漂移，或在首期对话中混入复杂树状分支与临时文件附件）
- **双层硬配额策略 (Two-Tier Hard Quota Policy)**：以无软删除物理表承接租户默认规则与指定用户覆写规则的两级用量限额契约，以空值表示不限、零值表示显式禁止、正整数表示硬上限；请求前按余额硬拒超限调用，单次已放行流式回答允许完整结束并在终态或中止时精准核算入账。（_Avoid_: 使用软删除存储覆写策略导致删建冲突、超限时静默切换兜底模型，或在客户端主动停止生成时漏记已消耗输入与部分输出用量）
