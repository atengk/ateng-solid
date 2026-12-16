# Phase 2 Wave 3 / P2-1 AI 知识库与企业助手（`ext-ai`）三大底座与全端接缝一手调研报告

> **调研基准日**：`2026-12-16`  
> **对应议题**：`ateng-solid` #271（`ext-ai` AI 知识库与企业助手）  
> **各仓当前分支与基线**：
> - `ateng-boot`：`dev` @ `af4e1993`（`ateng-boot/pom.xml` 父版 `1.2.1`；`ateng-solid-server/pom.xml` 消费 `1.2.2-SNAPSHOT`）
> - `ateng-cloud`：`dev` @ `89db00e`（`ateng-solid-server/pom.xml` 消费 `1.1.2-SNAPSHOT`）
> - `ateng-ui`：`dev` @ `239f49c`
> - `ateng-solid`：`dev` @ `0007ccb`
> - `ateng-solid-server`：`dev` @ `bb8988d`
> - `ateng-solid-admin-web`：`dev` @ `7ed92a3`
> - `ateng-solid-admin-web-vben`：`dev` @ `a83976e`
>
> **号段与清单接续基准**（核实 `docs/agents/contracts.md`、`docs/specs/foundation-enhancements-checklist.md#L980-L1156` 与基线分配）：
> - `ateng-boot` 错码：`ateng-boot-ai` 已内置占用 `61001 ~ 61027`，新增底座错码 **`68001 ~ 68999` 空闲**；
> - `ateng-solid` 业务错码：**`123000 ~ 126999` 空闲**；
> - `ateng-solid` `sys_menu` 确定性种子：**`62000 ~ 65999` 空闲**；
> - `ateng-solid` 扩展 Flyway 执行顺位：**`220+` 空闲**（经由 `ExtensionFlywayConventions` + `FlywayModuleRegistration.order(...)` 注册）；
> - 底座增强清单现行编号：已登记至 `[B72]` / `[C21]` / `[U37]`，本次接续 **`[B73+]` / `[C22+]` / `[U38+]`**。

---

## 核心调研结论摘要

1. **`ateng-boot-ai` 底座能力完备且可承载 `ext-ai` 核心引擎，但存在五处阻碍多租户 DB 动态化生产落地的通用缺口**：
   - `ateng-boot-ai`（基于 LangChain4j `0.36.2`）已内建 `OpenAiModelFactory`（OkHttp 级物理取消拦截）、`DynamicRoutingChatLanguageModel` / `DynamicRoutingStreamingChatLanguageModel`、`PromptRegistry`（含 `PromptProvider` SPI）、`RagIngestionTemplate`（文档解析、分块、SHA-256 去重与 BM25 混合索引）、`RerankingContentRetriever`、`SseTokenStreamBridge`（10 类结构化 SSE 事件）与 `AtengAiObservabilityListener`（异步审计回调、PII 脱敏、取消态区分）。
   - 主要缺口在于：① `AiModelRegistry` / `EmbeddingModelRegistry` 仅是进程内纯内存 `ConcurrentHashMap`，缺乏 DB 懒加载 `Provider` SPI、TTL/LRU 驱逐回收（含底层 `OkHttpClient` 线程/连接资源释放）与集群刷新广播；`PromptRegistry` 缺少多租户隔离键 `(tenantId, code)` 与跨节点失效钩子。② `AiQuotaChecker` 与 `AiRateLimiter` 缺失 `userId` 维度与 DB 动态策略 SPI，且 `RedisAiQuotaChecker#buildKey` 未拼接 `modelName`；`DynamicRoutingStreamingChatLanguageModel` 缺失护栏、语义缓存与流中断（`onError`）部分 Token 结算。③ `VectorStoreFactory` 无外部向量库时仅回退至进程重启即丢失的易失 `InMemoryEmbeddingStore`，缺失持久化轻量余弦退避模式；`RagIngestionTemplate` 的 `checkDocumentHashExists` / `deleteDocument` 仅过滤 `doc_hash` / `doc_id` 而未叠加 `tenant_id`。④ `ReasonerTokenExtractor` 仅解析 `<think>...</think>` XML 标签，尚未兼容 `delta.reasoning_content` 协议字段。
2. **`ateng-boot-milvus` 自动装配会抢占 `@Primary EmbeddingStore`，须隔离管控并补齐异构维度与分区键选项**：
   - `AtengMilvusProperties.enabled` 默认 `true`，`MilvusLangChain4jAutoConfiguration` 将 `MilvusEmbeddingStore` 标记为 `@Primary`（`matchIfMissing = true`）。在未部署 Milvus 的开发/轻量 CI 环境下引入该依赖将直接劫持 `EmbeddingStore` 主 Bean 并导致 `MilvusHealthIndicator` 报 `DOWN`。
   - 此外，`MilvusTemplate#createCollectionAndIndex` 仅声明 `id` 与 `vector` 静态字段并启用 `enableDynamicField(true)`，`tenant_id` 退居 `$meta` 动态 JSON 内做标量过滤而非原生 PartitionKey；同时 `MilvusLangChain4jProperties` 将单套 `collectionName`（`langchain4j_embeddings`）与固定 `dimension`（`1536`）绑定，无法直接承载多知识库选用不同维度 Embedding 模型的场景。
3. **`ateng-cloud-gateway` 天然放行 `text/event-stream` 与 `POST` + `satoken-admin`，但 `10s` 全局超时与代理防缓冲头须对齐**：
   - `GatewayCryptoFilter` 与 `GatewaySignGuardFilter` 出站均经 `GatewayMediaTypeUtils.isBinaryOrStreamingContentType` 识别 `event-stream` 并直通 `writeAndFlushWith` 零缓冲下发；`SaTokenGatewayFilter` 针对 `/admin/**` 提取 `satoken-admin` 且支持 `POST` 长流，`GatewayTenantFilter` 自动清洗伪造并校验切换 `X-Tenant-Id`。
   - 风险在于：`AtengGatewayEnvironmentPostProcessor` 与 `ateng-solid-cloud-gateway` 默认全局 `response-timeout` 为 `10s`，必须仿照 `solid-ext-notice-stream` 为 AI 流式端点配置独立长超时路由；同时网关与 `SseTokenStreamBridge` 均未写入 `X-Accel-Buffering: no`，经由 Nginx 反代时存在缓冲卡顿风险。
4. **双轨前端存在 5 处协议与鉴权契约硬冲突：`@atengk/ai-chat-vue` 需通用增强，VBen 端零依赖 `@atengk/*` 自研轻工作台**：
   - `ateng-solid-admin-web` 尚未引入 `@atengk/ai-chat-vue`，引入时须避免将其并入主屏 `vendor-ateng-ui` 并为 SSE 开发代理放宽超时。
   - 核查 `@atengk/ai-chat-vue` 与 `@atengk/core` 发现 5 项阻塞对齐项：① `useAiChat.ts` 硬编码使用全局单例 `streamClient`（绑定 `Authorization: Bearer` + `token`，而非管理端 `satoken-admin` + `X-Tenant-Id`），`regenerate`/`editMessage` 还遗漏透传 `headers`/`extraBody`；② `useAiChat.ts` 的 `handleChunk` 丢弃 `SseEvent.event` 第二参数，导致后端 `SseTokenStreamBridge` 下发的 `reasoning` / `rag_retrieved` / `citation` / `done`（`[DONE]`）全部退化拼入正文且从不调用 `ReasoningDemuxer.feedReasoning()`；③ `ChatMessage` 与 `AtengChatMessage.vue` 缺少 RAG 引用溯源（`citations`）数据结构与 UI；④ `useAiChat.ts` 请求体丢弃已上传的 `attachments`；⑤ `useAiChat` / `useAiChatSessions` 同步读取 `StorageAdapter.getItem`，无法兼容异步服务端持久化。
   - `ateng-solid-admin-web-vben` 严禁依赖 `@atengk/*`，其 `ext-notice` 已验证原生 `fetch + ReadableStream` 携带 `satoken-admin` 与 `X-Tenant-Id` 消费 SSE 链路，首期可按“管理配置台 + 轻量自主 SSE/Markdown 对话台”双轨交付。
5. **底座模块划分与 `ateng-solid-server` 扩展接缝清晰**：
   - **建议新建底座模块：`0` 项**；**现有模块通用增强**：`ateng-boot` 5 项（`[B73]`~`[B77]`）、`ateng-cloud` 1 项（`[C22]`）、`ateng-ui` 2 项（`[U38]`~`[U39]`）。
   - `ateng-solid-system` 已常驻 `ateng-boot-storage` 与 `ateng-boot-excel`；全仓尚无 `ext-document` 与 `ateng-boot-document` 引用，`ext-ai` 可声明 `requiresExtensions: []` 并直连 `StorageOperations`（零耦合 `ext-file`），同时将轻量化跨模块调用契约与 `Noop*` 兜底收口至 `ateng-solid-common/spi/ai`。

---

## 1. `ateng-boot` 底座一手源码核查

### 1.1 `ateng-boot-ai`：多模型工厂、动态路由、配额限流与可观测

#### （1）多模型构造、动态注册表与 `PromptRegistry`

核查 `ateng-boot/pom.xml#L113`、`ateng-boot/ateng-boot-ai/pom.xml#L19-L99`、`OpenAiModelFactory.java`、`AiModelRegistry.java`、`EmbeddingModelRegistry.java`、`AiTenantModelResolver.java` 及 `PromptRegistry.java`：

- **依赖基线**：`ateng-boot-ai` 固定依赖 LangChain4j `0.36.2`（`langchain4j`、`langchain4j-open-ai`）与 LangGraph4j，将 `ateng-boot-redis`（`#L27-L31`）、`ateng-boot-document`（`#L34-L38`）、`ateng-boot-excel`（`#L39-L43`）、`ateng-boot-storage`（`#L46-L50`）、`spring-webmvc`（`#L59-L63`）与 `micrometer-core`（`#L88-L92`）全部声明为 `<optional>true</optional>`。
- **工厂构造与物理取消注入（`OpenAiModelFactory.java`）**：
  - `createChatModel(AiModelConfig, List<ChatModelListener>)`（`#L59-L96`）、`createEmbeddingModel(AiModelConfig, Integer)`（`#L115-L135`）与 `createStreamingChatModel(AiModelConfig, List<ChatModelListener>, ActiveStreamRegistry)`（`#L156-L199`）基于 `AiModelConfig`（支持 `baseUrl`、`apiKey`、`modelName`、`dimensions`、`fallbacks`、`totalTimeout`、`customHeaders` 等，见 `AiModelConfig.java#L121-L220`）构造 OpenAI 兼容实例。
  - `attachStreamCancellation`（`#L212-L293`）通过反射穿透 LangChain4j `OpenAiStreamingChatModel` 的 `client` -> `okHttpClient` 字段，替换并挂入 `StreamPropagatingExecutorService`、`StreamEventListener` 与 `StreamCancellationInterceptor` 以便 SSE 断连立即切断底层 Socket。
  - **缺口**：每次构造新模型均生成独立 `OkHttpClient` 及其后台 `Dispatcher` 线程池与连接池，工厂未提供对称的 `close`/`destroy` 资源释放辅助；动态增删改 DB 模型时若直接替换或逐出注册表，旧 `OkHttpClient` 连接池与调度线程存在泄漏风险。此外，由业务层直接调用 `OpenAiModelFactory` 构造模型时，还需自行收集容器内全部 `ChatModelListener` Bean（包括 `AtengAiObservabilityListener`）与 `ActiveStreamRegistry`，底座未提供一步包装辅助。
- **内存注册表与多租户解析（`AiModelRegistry.java` / `EmbeddingModelRegistry.java` / `AiTenantModelResolver.java`）**：
  - `AiModelRegistry`（`#L22-L236`）与 `EmbeddingModelRegistry`（`#L24-L161`）底层均仅为 `ConcurrentHashMap`，虽提供 `register`、`remove`/`unregister` 与 `clear`，但缺少：① 类似 `PromptProvider` 的外部动态加载 `Provider` SPI（无法在多租户请求首次命中且本地缓存未命中时从 DB 按需懒加载/恢复模型实例）；② 有界缓存（TTL / LRU）及逐出清理钩子；③ 多节点部署下当租户更新模型 `apiKey`/`baseUrl` 时的跨节点刷新/失效广播（Redis Pub/Sub 等）。
  - `AiTenantModelResolver#resolveModel(String tenantId, String requestedModel)`（`AiTenantModelResolver.java#L14-L24`、`DefaultAiTenantModelResolver.java#L15-L33`）本身已预留租户维度名称映射扩展点，便于 `ext-ai` 按 `tenantId:modelCode` 命名空间路由租户私有/共享模型。
- **提示词注册中心（`PromptRegistry.java#L1-L429`）**：
  - 相比模型注册表，`PromptRegistry` 已具备 `PromptProvider` SPI（`#L31,#L44-L50`）以及 `refresh(code)` / `refreshAll()` 热刷新入口，支持按 `version` 或 `label`（`prod` / `canary`）版本化渲染；但索引映射 `buckets` 仅按单一 `code` 字符串切分（`#L33,#L64`），缺少租户隔离维度（需上层拼装 `tenantId:code` 或扩展底座租户维键）以及集群广播自动失效机制。

#### （2）动态路由模型：同步链路完备，流式链路漏护栏、漏缓存、漏中止计费

对比 `DynamicRoutingChatLanguageModel.java#L40-L253` 与 `DynamicRoutingStreamingChatLanguageModel.java#L30-L194`：

- **同步链路（`#L146-L227`）**依次完整执行：入参预处理 ➔ `preGuardrail` ➔ `semanticCache` 命中检查 ➔ `AiRateLimiter.acquire(tenantId, modelName, promptTokens)` ➔ `AiQuotaChecker.checkQuota(tenantId, modelName, promptTokens)` ➔ 模型调用 ➔ `quotaChecker.recordUsage` ➔ 响应后处理 ➔ `postGuardrail` ➔ `semanticCache.put`。
- **流式链路（`#L115-L194`）存在明显不对称缺口**：
  1. 完全未装配 `preGuardrail`、`postGuardrail`（`GuardrailedTokenStream` 未接入模型路由层，仅部分代理模板链路使用）及 `semanticCache`；
  2. `RoutingStreamingQuotaTrackingHandler`（`#L145-L193`）仅在 `onComplete` 回调中调用 `quotaChecker.recordUsage(...)`，而当客户端点击“停止生成”或网络中断进入 `onError` 分支时，已实际消耗的输入 Prompt 与半程输出 Token **未回写配额台账**（尽管下游可观测监听器能记录 `CANCELLED` 审计记录）。

#### （3）配额、限流与可观测审计边界

核查 `AiQuotaChecker.java#L1-L64`、`RedisAiQuotaChecker.java#L21-L133`、`AtengAiQuotaProperties.java#L1-L93`、`AiRateLimiter.java#L1-L52`、`RedisAiRateLimiter.java#L29-L147`、`RateLimitRuleResolver.java#L15-L80`、`AtengAiObservabilityListener.java#L47-L569` 与 `AiResultCode.java#L8-L154`：

- **配额模块（`AiQuotaChecker` / `RedisAiQuotaChecker`）三处核心缺口**：
  1. 接口方法 `checkQuota` / `recordUsage` 仅接收 `(String tenantId, String modelName, int ...)`，**完全缺失 `userId` 维度**（无法直接实现“企业租户总额度 + 员工个人日/月配额”双层管控）；
  2. `RedisAiQuotaChecker#buildKey`（`#L129-L132`）实际拼键格式为 `prefix + tenantId + ":" + date + ":" + metricType`，**直接忽略了传入的 `modelName` 参数**，导致同一租户下昂贵推理模型与廉价小模型的配额计数器在 Redis 中混用同一个 Key；
  3. 限额值仅由 `resolveDailyRequestLimit` / `resolveDailyTokenLimit` 从静态 YAML 配置 `AtengAiQuotaProperties` 读取，缺少动态 DB 配额策略解析 SPI 与配额实际消耗持久化回调/监听器 SPI（难以将配额变动异步累加至 DB 汇总账单）。
- **限流模块（`AiRateLimiter` / `RedisAiRateLimiter` / `RateLimitRuleResolver`）**：
  - 按 `rps:{tenant}:{model}` 与 `tpm:{tenant}:{model}` 执行滑动/令牌限流，规则来自静态 `AtengAiRateLimitProperties`（`RateLimitRuleResolver#resolve`），同样缺少用户级并发/QPS 维度与动态 DB 规则 SPI。
- **可观测审计（`AtengAiObservabilityListener.java`）**：
  - `onRequest`（`#L110-L131`）读取 `UserContextHolder.getUserId()`、`TenantContextHolder.getTenantId()`、`MDC.get("traceId")` 并捕获 `AsyncContext.ContextSnapshot.capture()`；
  - `onResponse`（`#L153-L222`）与 `onError`（`#L224-L294`）在异步线程恢复上下文、支持 PII 脱敏、基于官方 `TokenUsage` 或 `FallbackTokenEstimator` 计算 Token 与成本、调用 `AiAuditLogHandler.handle(AiAuditRecord)` 并写入 Micrometer 指标；`onError`（`#L236-L259`）已精准将客户端取消识别为 `AiAuditRecord.STATUS_CANCELLED` 并估算部分输出 Token。
  - **结论**：`ext-ai` 的审计流水表（`ext_ai_audit_log`）可直接实现 `AiAuditLogHandler` 接口落库（同时补齐对账/模型费用快照与异步重试防丢机制），无需另造审计拦截器。
- **错码基线（`AiResultCode.java#L8-L154`）**：已定义并占用 `61001 ~ 61027`，对后续 `ateng-boot` 通用增强建议启用空闲号段 `68001 ~ 68999` 避免冲突。

### 1.2 `ateng-boot-ai`：RAG 摄取、解析、检索重排与 SSE 流式桥梁

#### （1）文档解析、图片资产上传与大文档入库边界

核查 `AtengAiRagAutoConfiguration.java#L716-L788`、`DocumentParserManager.java#L1-L314`、`WordDocumentParser.java#L1-L372`、`ExcelDocumentParser.java#L1-L206`、`PdfDocumentParser.java#L1-L261`、`RagIngestionTemplate.java#L145-L220,L380-L420,L585-L675` 与 `ateng-boot-document/pom.xml#L1-L86`：

- **解析器条件装配**：`AtengAiRagAutoConfiguration#L716-L756` 分别通过 `@ConditionalOnClass` 检测 `org.apache.pdfbox.pdmodel.PDDocument`（`PdfDocumentParser`）、`org.apache.poi.xwpf.usermodel.XWPFDocument`（`WordDocumentParser`）与 `org.apache.fesod.sheet.FesodSheet`（`ExcelDocumentParser`）进行装配，不强耦合 `ateng-boot-document` Spring Bean；但在 `ateng-solid-server` 中引入 `ateng-boot-document` 是为 `ateng-boot-ai` 提供 PDFBox 与 POI-TL（POI 5.x）运行时类库的最简规范路径（`ateng-boot-excel` 已随 `ateng-solid-system` 常驻提供 Fesod）。
- **直连 `ateng-boot-storage`**：`StorageIntegrationConfiguration`（`AtengAiRagAutoConfiguration#L761-L788`）在容器存在 `StorageTemplate` 时自动注册 `VisionCaptionEnhancer.ImageStorageUploader`，默认将 Word/PDF 提取图像写入 `rag/images/{uuid}_{safeName}`。结合 `StorageOperations.java#L1-L100` 提供的流式上传（`upload(path, InputStream, contentType, size, userMetadata)`）与 `StorageResource` 读取能力，`ext-ai` 知识库文件存储完全无需依赖 `ext-file`。
- **摄取安全与内存瓶颈（`RagIngestionTemplate.java`）**：
  1. **跨租户哈希碰撞与删除穿透隐患**：`checkDocumentHashExists`（`#L636-L673`）构造探针向量直接以 `doc_hash` 过滤 `store.search`，`deleteDocument`（`#L386-L402`）直接以 `doc_id` 过滤 `store.removeAll`——**两处均未主动写入 `tenant_id` 过滤条件**。若多个租户各自独立向量库未强制底层注入租户条件，或不同租户上传同一份公开 PDF（相同 `doc_hash`）时，`checkDocumentHashExists` 存在误判“已入库”并静默跳过摄取的串单风险。
  2. **全量字节入堆**：`ingest(Resource/File/InputStream)`（`#L158-L215`）先调用 `StreamUtils.copyToByteArray` / `Files.readAllBytes` 将整文件读入堆内存 `byte[]` 再做 SHA-256 与解析，面对数十 MB PDF/Excel 并发摄取时须在上层叠加文件大小/并发任务闸门保护。

#### （2）向量库退避模式、BM25 与引用溯源

核查 `VectorStoreFactory.java#L57-L340`、`VectorStoreType.java#L9-L46`、`Bm25KeywordRetriever.java#L37-L522`（`CorpusIndex` `#L435-L521`）、`DynamicFilterContentRetriever.java#L1-L122`、`DynamicFilterContextHolder.java#L86-L104`、`RerankingContentRetriever.java#L1-L99`、`OpenAiCompatibleReranker.java#L1-L210` 及 `CitationExtractor.java#L1-L346`：

- **无外部向量库退避模式的真实缺口**：`VectorStoreType` 枚举包含 `AUTO`、`IN_MEMORY`、`MILVUS`、`REDIS`、`PGVECTOR`、`ELASTICSEARCH`。当未部署外部向量引擎时，`VectorStoreFactory`（`AUTO`）退避构建 LangChain4j `InMemoryEmbeddingStore`，其内部完全基于堆内存存储且无持久化回放机制，服务重启后全部知识向量瞬间清零；同样，`Bm25KeywordRetriever` 索引存储在内存 `CorpusIndex` 中。要在开发/轻量 CI 环境实现“免 Milvus 集群且重启不丢检索能力”，底座或 `ext-ai` 需支持持久化载体（例如 `ext_ai_kb_chunk` DB 表保存分块文本 + 轻量向量 JSON/Float 字节，或通过向量库 SPI/内置适配器提供启动回灌或按知识库分片轻量余弦检索），并在应用启动或懒查询时同步加载 `Bm25KeywordRetriever`。
- **多租户检索过滤与重排**：`DynamicFilterContextHolder#L86-L104` 可在开启租户模式时自动注入 `tenant_id` `Filter` 给 `DynamicFilterContentRetriever`，配合 `RerankingContentRetriever`（支持 `OpenAiCompatibleReranker`）与 `CitationExtractor` 提取行内 `[1]` 引用编号与元数据，检索与溯源能力链路完整。

#### （3）SSE 流式桥梁与思考链解耦协议

核查 `SseTokenStreamBridge.java#L46-L608`、`AgentStreamEventType.java#L9-L75`、`AgentStreamEvent.java#L1-L160`、`ActiveStreamRegistry.java#L1-L135`、`StreamCancellationInterceptor.java#L1-L128` 及 `ReasonerTokenExtractor.java#L17-L145`：

- **服务端发射的真实 SSE 事件格式**：`SseTokenStreamBridge` 使用 Spring `SseEmitter.event().name(eventName).data(data)`（`#L571`）发出**命名 SSE 事件**，对应 `AgentStreamEventType` 枚举值：
  - `reasoning`（思考流增量文本）、`agent_thought`、`tool_call`、`tool_result`、`rag_retrieved`（`#L357-L368` 下发检索片段 `{text, metadata}` JSON 数组）、`text`（回答正文增量）、`citation`（`#L458-L475` 下发 `CitationExtractor` 提取的 `List<Citation>` JSON 数组）、`guardrail_replaced`、`done`（`#L444` 发送字面量 `"[DONE]"`）与 `error`（`#L498` 发送异常消息字符串）。
- **两项待对齐细节**：
  1. `ReasonerTokenExtractor`（`#L17-L145`）状态机仅能剥离正文中的 `<think>`/`</think>` 标签；部分兼容 OpenAI/DeepSeek API（非 `<think>` 内嵌风格，而是独立响应 JSON `choices[0].delta.reasoning_content`）时，LangChain4j `0.36.2` 需确认模型网关或底座是否映射该字段以免思考内容丢失。
  2. `SseTokenStreamBridge`（及 `ateng-boot-realtime` `AtengSseController`）未在返回 `SseEmitter` 时主动附加 `X-Accel-Buffering: no` 响应头，在 Nginx / Ingress 反向代理链路下需网关或服务端补齐防缓冲头。

---

### 1.3 `ateng-boot-milvus` 与敏感字段加密边界

#### （1）`ateng-boot-milvus` 自动装配、单集合限制与多租户隔离实况

核查 `ateng-boot/ateng-boot-milvus/pom.xml#L1-L90`、`AtengMilvusProperties.java#L21`、`AtengMilvusAutoConfiguration.java#L54,L104-L110`、`MilvusHealthIndicator.java#L27-L62`、`MilvusLangChain4jAutoConfiguration.java#L29-L43`、`MilvusLangChain4jProperties.java#L25,L55`、`MilvusEmbeddingStore.java#L119,L173`、`MilvusTemplate.java#L832-L855`、`MilvusTenantHelper.java#L33-L56` 及 `MilvusEntityMetadata.java#L109`：

1. **强硬 `@Primary` 抢占与默认启用风险**：`AtengMilvusProperties.enabled` 默认 `true`，`AtengMilvusAutoConfiguration` 采用 `matchIfMissing = true`；即使网络握手失败平滑退化为 `ManagedMilvusClientV2`，`MilvusHealthIndicator` 仍会向 `/actuator/health` 报告 `Health.down()`。更关键的是，`MilvusLangChain4jAutoConfiguration` 在未显式配置 `ateng.boot.milvus.langchain4j.enabled=false` 时直接注册带 **`@Primary`** 的 `MilvusEmbeddingStore`，一旦该依赖出现在类路径（如可插拔架构未关闭开关），会直接屏蔽 `VectorStoreFactory` 的 `AUTO` 轻量降级策略。
2. **多租户隔离机制（动态 JSON `$meta` 标量过滤 vs 原生 PartitionKey）**：
   - `MilvusEmbeddingStore` 建表时调用 `MilvusTemplate#createCollectionAndIndex`（`#L832-L855`），`CreateCollectionReq` **仅定义了 `id` 与 `vector` 两个静态 Schema 字段并开启 `enableDynamicField(true)`**；写入时 `MilvusTenantHelper#fillRecordTenantField`（`MilvusEmbeddingStore#L173`）把 `tenant_id` 写入动态属性（Milvus `$meta`），检索/删除通过 `MilvusTenantHelper`（`#L33-L56`）拼接 `tenant_id == '...'` 过滤表达式。
   - 相比在 `@MilvusPartitionKey` 实体中通过 `MilvusEntityMetadata#L109` 启用 `.isPartitionKey(true)` 带来的物理分桶加速，当前 `MilvusEmbeddingStore` 在千万级多租户混存场景下的动态字段过滤扫描开销更高；如需高隔离与性能，底座宜增加显式 `tenant_id` PartitionKey Schema 选项（向后兼容存量集合）。
3. **单集合与固定维度耦合**：`MilvusLangChain4jProperties` 仅提供单套全局变量 `collectionName`（默认 `langchain4j_embeddings`）与 `dimension`（默认 `1536`）。当企业在 `ext-ai` 内先后接入 `bge-m3`（1024 维）与 `text-embedding-3-large`（3072 维）或需按模型维度分表建库时，不能直接复用单一默认 Bean，须按维度或知识库按需从 `MilvusTemplate` / 动态工厂构造分集合 `EmbeddingStore`。

#### （2）模型 API Key 加密持久化与列表脱敏基线

核查 `ateng-boot-mybatis-plus/.../StrictEncryptTypeHandler.java#L1-L24` 及 `ateng-solid-server` 既有落地样本（`ExtSsoJwkKey.java#L55-L56`、`ExtMessageChannel.java#L1-L91`、`SysUser.java#L68,L75`）：

- 多模型配置表（`ext_ai_model`）中的 `api_key` 等敏感凭据可 100% 复用底座 `@FieldEncrypt(failOnDecryptError = true)` + `@TableField(typeHandler = StrictEncryptTypeHandler.class)` 落库密文（生产由 `StrictEncryptTypeHandler` 强校验密钥存在与合法性）；
- 对外列表/详情接口遵循 `ADR-0007` 与 `ext-message` 先例：列表及 VO 返回严格使用脱敏掩码（如 `sk-***abcd`）或“只写不回显明文（更新时若留空或保持掩码哨兵则沿用原库密文）”，杜绝 API Key 经接口明文回传前端。

---

## 2. `ateng-cloud` 底座与微服务网关核查

核查 `ateng-cloud/ateng-cloud-gateway` 全部核心过滤器与 `ateng-solid-server/ateng-solid-cloud/ateng-solid-cloud-gateway` 配置基线：

| 检查维度 | 一手源码与配置锚点 | 实证机制与对 `ext-ai` SSE 长流的影响 |
| :--- | :--- | :--- |
| **全局默认响应超时** | `AtengGatewayEnvironmentPostProcessor.java#L30,L52-L56`<br/>`ateng-solid-cloud-gateway/.../application.yml#L249` | 底座默认 `DEFAULT_RESPONSE_TIMEOUT = "10s"`，`ateng-solid-cloud-gateway` 同样设为 `10s`。大模型推理+首字等待+长文本生成极易超过 10 秒，**未单独设路由必触发网关 504 超时断开**。 |
| **单路由长超时覆写机制** | `ateng-solid-cloud-gateway/.../application.yml#L59-L65` | 现网 `solid-ext-notice-stream` 已示范通过独立路由 + `metadata.response-timeout: 1800000` 覆盖全局 10s 限制；`ext-ai` 的 SSE 接口（如 `/admin/ext/ai/chat/stream`）须拆分高优先级独立路由（`order: -10`）配置 `response-timeout`（建议 `300000ms`~`1800000ms`）。 |
| **响应加密与流式直通** | `GatewayCryptoFilter.java#L140-L146,L383-L386,L592-L595`<br/>`GatewayMediaTypeUtils.java#L36-L72`（`#L59`） | 出站 `writeWith` / `writeAndFlushWith` 调用 `shouldSkipResponseEncrypt`，经 `isBinaryOrStreamingContentType` 匹配 `event-stream` 后跳过 `DataBufferUtils.join`，直接 `super.writeAndFlushWith(body)` 零缓冲实时刷新分片。 |
| **入站 `POST` 加解密与签名边界** | `GatewayCryptoFilter.java#L232-L235,L598-L617`<br/>`GatewaySignGuardFilter.java#L613-L624,L673` | 现网未全局开启加密/签名过滤器；即便未来按路由开启 `REQUEST_SESSION_KEY` 加密模式，`POST` 请求体也可正常先解密再向下游转发，下游返回 `text/event-stream` 后出站自动豁免加密与验签缓冲。但须留意：`REQUEST_SESSION_KEY` 模式下若客户端未带加密头且下游异常先返回 JSON 会触发拒绝或明文回退策略，网关层面宜明确测试并文档化 SSE `POST` 兼容性。 |
| **代理防缓冲头（`X-Accel-Buffering`）** | `GatewaySecurityHeadersFilter.java#L56-L98`<br/>`SseTokenStreamBridge.java#L571` | `GatewaySecurityHeadersFilter` 仅注入常规安全响应头，**全链路均未自动注入 `X-Accel-Buffering: no`**；生产环境挂载 Nginx / K8s Ingress 时会因代理默认缓冲 SSE 分片导致前端长时间无响应直至流结束才一次性吐出。 |
| **`satoken-admin` 与 `X-Tenant-Id` 兼容** | `SaTokenGatewayFilter.java#L119-L150`<br/>`GatewayTenantFilter.java#L65-L108`<br/>`ateng-solid-cloud-gateway/.../application.yml#L208,L292-L295` | `/admin/**` 映射至 `admin` 登录态，Token 头固定为 `satoken-admin`，支持 `POST` SSE 携带请求头完成网关鉴权；`GatewayTenantFilter` 自动剥离匿名伪造的 `X-Tenant-Id` 并校验已认证租户/超管切换上下文，向 `ateng-solid-cloud-system` 透传合法租户标识。 |

---

## 3. `ateng-ui` 与双轨前端架构核查

### 3.1 `@atengk/ai-chat-vue` 与 `@atengk/core` 深度解剖（5 处关键协议/契约冲突）

核查 `ateng-ui/packages/ai-chat-vue` 与 `ateng-ui/packages/core` 源码：

| 核查项目 | 一手源码锚点 | 实证现状与对接 `ateng-solid-server` 阻塞点 |
| :--- | :--- | :--- |
| **1. 组件库与渲染栈完备性** | `packages/ai-chat-vue/package.json#L31-L46`<br/>`AtengAiChat.vue#L1-L100`<br/>`AtengMarkdownRenderer.vue#L1-L55`<br/>`MarkdownPipeline.ts#L1-L180`<br/>`styles/index.css` | 版本 `1.1.1`，内置 `markdown-it`（`^15.0.3`）、`katex`（`^0.19.1`）、`prismjs`（`^1.30.0`），可选 peer `mermaid`；支持视口智能滚底、打字机节流、`ReasoningDemuxer` / `ToolCallDemuxer` / `ArtifactDemuxer`、附件上传回调（`uploadHandler`）、斜杠指令及 `html.dark` / `.dark` 暗黑主题，视觉基线高度契合自研管理端。 |
| **2. 单例 `streamClient` 鉴权头锁死** | `core/src/auth/auth-manager.ts#L30-L40,L79-L89`<br/>`core/src/tenant/tenant-manager.ts#L26-L34,L84-L90`<br/>`core/src/stream/client.ts#L151-L158,L242,L371`<br/>`ai-chat-vue/src/composables/useAiChat.ts#L13,L354-L361` | `core` 全局默认 `streamClient` 绑定 `defaultAuthManager`（默认请求头为 **`token`** + **`Authorization: Bearer`**），而 `ateng-solid-admin-web` 管理员侧认证头为 **`satoken-admin`**（`X-Tenant-Id` 为租户头）。`useAiChat.ts#L13` 直接硬编码 import 单例 `streamClient`，**不提供传入自定义 `StreamClient` 实例选项**；且 `regenerate`（`#L685,#L697`）与 `editMessage`（`#L729`）重新发流时**遗漏透传 `headers` 与 `extraBody`**。 |
| **3. SSE 命名事件（`event.event`）被完全丢弃** | `core/src/stream/parser.ts#L1-L113`<br/>`core/src/stream/client.ts` (`onMessage(data, event)`)<br/>`useAiChat.ts#L287,L363`<br/>`ReasoningDemuxer.ts#L186`<br/>`SseTokenStreamBridge.java#L357-L571` | `core` SSE 解析器能完整解析 `event.event` 并通过 `onMessage(data, event)` 传递；但 `useAiChat.ts#L287` 定义 `const handleChunk = (chunk: string)` **忽略了第二参数 `event`**，且从不调用 `demuxer.feedReasoning()`（`#L186`）。结果是后端 `SseTokenStreamBridge` 发出的 `event: reasoning`、`event: rag_retrieved`（JSON 数组）、`event: citation`（JSON 数组）、`event: tool_call`、`event: done`（`"[DONE]"`）全部混入正文管道，既无法自动折叠思考链，又会把 `"[DONE]"` 与检索 JSON 裸串直接渲染成回复文本。 |
| **4. 缺失 RAG 引用溯源模型与组件槽位** | `ai-chat-vue/src/types/index.ts#L312-L367`<br/>`AtengAiChat.vue#L45-L59`<br/>`AtengChatMessage.vue#L1-L295` | `ChatMessage` 与消息组件无 `citations` 字段（文档 ID、标题、切片片段、页码/位置、相似度得分），无 `[1]` 行内可点击角标渲染，也缺少 `#citations` 专属渲染区域或折叠来源卡片。 |
| **5. `attachments` 断传 & 存储适配器不支持异步** | `useAiChat.ts#L63,L357-L361`<br/>`useAiChatSessions.ts#L56`<br/>`StorageAdapter.ts#L1-L25` | 发送请求体仅包含 `{ prompt, messages, ...sendOptions.extraBody }`，丢弃了 `sendOptions.attachments`；`useAiChat` 与 `useAiChatSessions` 在读取 `storage.getItem` 时同步判定 `typeof raw === 'string'`，面对返回 `Promise<string \| null>` 的服务端 DB 会话持久化适配器会静默失败（退化回空列表）。 |

### 3.2 双轨前端（自研端 vs VBen 端）分层接入实况

1. **`ateng-solid-admin-web`（自研端：完整消费 `@atengk/ai-chat-vue`）**：
   - `package.json#L25-L42` 目前通过 `file:.yalc/@atengk/*` 联调 `core`/`vue`/`element-plus`/`flow-vue` 等 8 个 `@atengk/*` 包，**尚未安装 `@atengk/ai-chat-vue`**。
   - `src/styles/main.css#L8-L16` 采用 Tailwind v4 无 Preflight + `@custom-variant dark (&:where(.dark, .dark *))`，与 `@atengk/ai-chat-vue/style.css` 的 `.dark` 选择器无缝兼容。
   - `vite.config.ts#L67-L101,#L182-L222`：需注意两处工程调整：① `manualChunks` 将全部 `@atengk/*` 默认合入 `vendor-ateng-ui`（`screen` 与 `workflow` 已单独拆包隔离），引入 `@atengk/ai-chat-vue` 及其 `markdown-it`/`katex`/`prismjs`/`mermaid` 时须单独拆为按需异步 chunk（如 `vendor-ai-chat` + `vendor-mermaid`），防止首屏加载膨胀；② `server.proxy['/admin']` 默认超时 `120_000ms`（仅 `ext-notice` SSE 流另配短路径超时），须为 AI 对话 SSE 代理路径增加长超时配置（`timeout: 300_000+`）。
   - 已有 SSE 先例：`src/modules/ext-notice/composables/useNoticeCenter.ts#L200-L330` 已完整示范通过 `useAuth()` / `getTenantId()` 注入 `satoken-admin` + `X-Tenant-Id` 驱动实时流。
2. **`ateng-solid-admin-web-vben`（VBen 端：严格零 `@atengk/*` 双轨轻量工作台）**：
   - `apps/web-solid/package.json#L28-L51` 与根 `pnpm-workspace.yaml` **零 `@atengk/*` 依赖**，且当前工作区 `catalog:` 中尚未引入 `markdown-it`、`katex`、`prismjs` 或 HTML 清洗库。
   - `apps/web-solid/src/modules/ext-notice/composables/use-notice-center.ts#L250-L360` 已稳定验证基于原生 `fetch` + `ReadableStream` + `TextDecoder` 携带 `AUTH_TOKEN_HEADER`（`satoken-admin`）与 `TENANT_ID_HEADER`（`X-Tenant-Id`）消费后端 SSE 事件流。
   - 因此 VBen 端可直接复用该原生 `fetch` SSE 解析模式（完整识别 `event: reasoning` / `text` / `rag_retrieved` / `citation` / `done` / `error`），配合企业级管理台（模型配置、提示词管理、知识库文档摄取与分块检视、配额审计大盘）及轻量对称对话测试台交付；Markdown 与代码高亮/安全清洗选型留待下游 Grilling 拍板。

---

## 4. `ateng-solid-server` 接缝、公共 SPI 与守卫核查

1. **底座依赖现状与 `SHARED_FOUNDATION_ASSETS`（`ateng-solid-server/pom.xml`、`ateng-solid-system/pom.xml`、`scripts/customize/extensions-manifest.mjs`）**：
   - 检索全仓确认：`ateng-solid-system/pom.xml#L46-L53` 已永久依赖 `ateng-boot-excel` 与 `ateng-boot-storage`；全仓任意 `pom.xml` 目前**零引用** `ateng-boot-ai`、`ateng-boot-milvus` 与 `ateng-boot-document`。
   - `scripts/customize/extensions-manifest.mjs#L82-L188` 中 `SHARED_FOUNDATION_ASSETS` 当前仅登记 `realtime`（`owners: ['notice', 'screen']`）与 `sms-mail`（`owners: ['auth-otp', 'message']`），全仓共 14 个官方扩展，**尚无 `ext-document`**。
   - **架构含义**：`ext-ai` 可安全声明 `requiresExtensions: []`，在 `ateng-solid-ext-ai/pom.xml` 直接引入 `ateng-boot-ai`、`ateng-boot-document`（及按需/可选引入 `ateng-boot-milvus`）并注入容器已有 `StorageOperations`，**彻底零耦合 `ext-file`**。在尚无第二个消费 `ateng-boot-document` 的官方扩展之前，裁剪 `ext-ai` 会直接随模块移除其专属依赖，暂无需将其提升入 `SHARED_FOUNDATION_ASSETS`（待未来新增 `ext-document` 时再升格为引用计数共享资产）。
2. **`ateng-solid-common` 轻量 SPI 惯例（`ateng-solid-common/src/main/java/io/github/atengk/solid/common/spi/`）**：
   - 参考 `spi/extension/SolidExtensionDescriptor.java#L1-L56` 与 `spi/task/SolidAsyncTaskSubmitter.java#L1-L27` / `NoopSolidAsyncTaskSubmitter` 范式，建议在 `ateng-solid-common/spi/ai/` 沉淀极简抽象 SPI（如 `SolidAiTextGenerator` / `SolidAiKnowledgeSearcher` 及其默认 `Noop*` 兜底实现），保证 `system` 或其他扩展能在零强依赖 `ateng-solid-ext-ai` 编译期包的前提下安全调用 AI 能力，并在扩展关闭/裁剪时平滑回退。
3. **双装配壳与 ArchUnit 架构红线（`ArchitectureGuardTest.java` & `CloudSystemArchitectureGuardTest.java`）**：
   - `ateng-solid-bootstrap/src/test/java/io/github/atengk/solid/ArchitectureGuardTest.java#L197-L246,#L284-L355,#L870-L964` 强制约束：① `ext.*` 包禁止直接依赖 `system` 实现包（仅可经 `ateng-solid-system-api`）、`auth`、`security` 及其他 `ext.*` 包；② Controller 严禁直连 Mapper，全部 HTTP 映射必须显式标注 `@SaCheck*` 或 `@Anonymous`，且禁止在接口签名暴露 `Result<T>`；③ 服务与引擎核心包严禁耦合 `jakarta.servlet..` 与 `StpUtil`（SSE 异步线程与后台摄取尤其须遵守该线程上下文解耦边界）；④ 全局禁用 `@Value` 与 `@RefreshScope`，统一收口 `@ConfigurationProperties`。
   - `ateng-solid-cloud-system`（`CloudSystemArchitectureGuardTest.java#L43-L100`）校验微服务系统壳纯净性并透传装配全部 `ateng-solid-ext-*` 模块，未来 `ext-ai` 需参照 `ext-task-center` 模式补充跨扩展隔离测试项。
   - **Flyway 与种子基准**：独立表与双库方言脚本（`mysql/` + `postgresql/`）沿用 `ExtensionFlywayConventions` 注册，使用顺位 `220+`、菜单种子 `62000 ~ 65999`、业务错码 `123000 ~ 126999`。

---

## 5. 三大底座（`ateng-boot` / `ateng-cloud` / `ateng-ui`）缺口清单

### 5.1 `ateng-boot` 缺口清单

#### A. 建议新建底座模块（`0` 项）

- **无需新建 `ateng-boot-*` 模块**。企业多模型配置表、提示词资产库、知识库文档/分块台账、配额与会话历史编排均属于有状态的多租户业务系统逻辑，应沉淀在 `ateng-solid-ext-ai`；通用推理、RAG 流水线、SSE 流桥与 Milvus 驱动已完整归口 `ateng-boot-ai` 与 `ateng-boot-milvus`。

#### B. 现有模块通用增强（5 项：`[B73]` ~ `[B77]`）

| 拟定编号 | 所属模块 | 源码缺口锚点 | 期望通用增强（100% 向后兼容） | 严格排除的上层业务逻辑 |
| :--- | :--- | :--- | :--- | :--- |
| **`[B73]`** | **`ateng-boot-ai`** | `OpenAiModelFactory.java#L59-L293`<br/>`AiModelRegistry.java#L22-L236`<br/>`EmbeddingModelRegistry.java#L24-L161`<br/>`PromptRegistry.java#L24-L429` | **【高优先级】** 补齐动态模型与提示词的多租户/跨节点生命周期治理：<br/>1. `AiModelRegistry` / `EmbeddingModelRegistry` 增加外部 `AiModelProvider` / `EmbeddingModelProvider` 懒加载 SPI 与可选 TTL/LRU 容量上限，并在移除/逐出时触发资源清理回调（释放 `OpenAiModelFactory` 创建的 `OkHttpClient` `Dispatcher`/连接池，防止动态更新模型触发线程泄漏）；<br/>2. `OpenAiModelFactory` 或通用辅助方法支持便捷注入容器全部 `ChatModelListener` 与 `ActiveStreamRegistry`，避免动态构建的模型绕过流式取消与可观测监听；<br/>3. `PromptRegistry` 支持可选租户维键（如 `(tenantId, code)`）或提供轻量失效通知钩子，配合外置缓存广播（如 Redis Pub/Sub）在集群多实例间同步模型/提示词变更。 | 不含 `ext_ai_model` / `ext_ai_prompt` 数据库表结构、不含 `StrictEncryptTypeHandler` 解密或租户开关校验。 |
| **`[B74]`** | **`ateng-boot-ai`** | `AiQuotaChecker.java#L14-L64`<br/>`RedisAiQuotaChecker.java#L21-L133`<br/>`AiRateLimiter.java#L16-L52`<br/>`RedisAiRateLimiter.java#L29-L147`<br/>`RateLimitRuleResolver.java#L15-L80` | **【高优先级】** 修复模型配额混用缺陷并补全“租户 + 用户”双维度与动态策略 SPI：<br/>1. **修复 `RedisAiQuotaChecker#buildKey`（`#L129-L132`）忽略 `modelName` 导致的计数串表 Bug**（保持旧单租户兼容前缀开关可选）；<br/>2. `AiQuotaChecker` 与 `AiRateLimiter` 新增支持 `userId`（或读取 `AiContextHolder` 用户上下文）与多级配额（小时/日/月/总余额）的校验重载；<br/>3. 新增动态 `AiQuotaPolicyResolver` 与 `AiRateLimitRuleProvider` SPI（缺省回退读取 YAML `AtengAiQuotaProperties` / `AtengAiRateLimitProperties`），以及消费完成/取消后的 `AiUsageSettlementListener` 回调 SPI，便于业务层将消费增量异步对账至 DB 配额余额表。 | 不含 `ext_ai_quota` 充值扣费规则、不含套餐等级定价或用户管理接口。 |
| **`[B75]`** | **`ateng-boot-ai`** | `DynamicRoutingStreamingChatLanguageModel.java#L30-L194`<br/>`ReasonerTokenExtractor.java#L17-L145`<br/>`SseTokenStreamBridge.java#L46-L608` | **【中/高优先级】** 对齐流式路由安全/缓存/中断结算与推理字段兼容性：<br/>1. `DynamicRoutingStreamingChatLanguageModel` 补齐 `preGuardrail`、`GuardrailedTokenStream` 实时出流安全检查与可选语义缓存命中短路，并在 `onError`（含客户端主动取消）分支对 `partialResponse` 或已估算输出调用 `recordUsage` 防止流式白嫖逃逸配额；<br/>2. `ReasonerTokenExtractor` 与 OpenAI 流式模型适配层兼容 `delta.reasoning_content` 独立思考字段（兼容 DeepSeek 官方及第三方 OpenAI 兼容网关非 `<think>` 标签输出模式）；<br/>3. `SseTokenStreamBridge`（及可选 `AtengSseController`）构造 SSE 响应时可配置自动注入 `X-Accel-Buffering: no` 响应头。 | 不含 `ext-ai` 敏感词库持久化、不含具体前端 SSE 业务协议包装。 |
| **`[B76]`** | **`ateng-boot-ai`** | `RagIngestionTemplate.java#L158-L215,L386-L402,L636-L673`<br/>`VectorStoreFactory.java#L57-L340`<br/>`Bm25KeywordRetriever.java#L37-L522` | **【高优先级 / 多租户安全红线】** 加固 RAG 租户级隔离并支持可插拔持久化轻量检索：<br/>1. **修复 `RagIngestionTemplate#checkDocumentHashExists`（`#L654-L661`）与 `#deleteDocument`（`#L392`）未叠加 `tenant_id` 过滤的条件缺陷**（当 `TenantContextHolder` 存在有效租户且未忽略租户时，强制组合 `tenant_id` `Filter` 防止跨租户文档哈希撞车跳过摄取或误删切片）；<br/>2. 评估为 `RagIngestionTemplate` 增加文档字节大小上限校验配置，预防超大文件 `copyToByteArray` 诱发 OOM；<br/>3. 扩展 `VectorStoreFactory` 支持 `VectorStoreProvider` SPI 或内置轻量持久化向量存储适配接口（便于 `ext-ai` 在无 Milvus 时接入 DB 分块余弦检索退避模式），并为 `Bm25KeywordRetriever` 开放启动恢复/按租户或知识库分片加载 `loadAll` / `clearByFilter` 辅助接口。 | 不含 `ext_ai_kb` / `ext_ai_doc` / `ext_ai_chunk` DDL 与存储路径治理规则。 |
| **`[B77]`** | **`ateng-boot-milvus`** | `AtengMilvusProperties.java#L21`<br/>`AtengMilvusAutoConfiguration.java#L54,L104-L110`<br/>`MilvusHealthIndicator.java#L27-L62`<br/>`MilvusLangChain4jAutoConfiguration.java#L29-L43`<br/>`MilvusTemplate.java#L832-L855` | **【中/高优先级】** 消除未配置 Milvus 时的装配抢占并支持多维度知识库集合：<br/>1. 优化 `MilvusLangChain4jAutoConfiguration` 条件装配：当 `ateng.boot.milvus.enabled=false` 或 `ateng.boot.milvus.langchain4j.enabled=false` 时完全不挂载 `@Primary EmbeddingStore`，且确保无地址配置或显式关闭时不破坏 `/actuator/health` 就绪探针；<br/>2. `MilvusTemplate` / `MilvusEmbeddingStore` 增强动态按 `(collectionName, dimension)` 创建与缓存多集合实例的能力（支持同一系统同时接入 1024 维与 1536 维等多模型知识库）；<br/>3. 新增可选开关允许 LangChain4j `EmbeddingStore` 建表时将 `tenant_id` 声明为原生静态 `PartitionKey` 字段（配合 `MilvusTenantHelper`）而不仅依赖动态 JSON `$meta` 过滤。 | 不含 `ext-ai` 知识库元数据同步或重索引任务调度。 |

---

### 5.2 `ateng-cloud` 缺口清单

#### A. 建议新建底座模块（`0` 项）

- **无需新建 `ateng-cloud-*` 模块**。AI 对话流式转发、超时调优与安全头控制全部属于 `ateng-cloud-gateway` 既有边缘代理职责范围。

#### B. 现有模块通用增强（1 项：`[C22]`）

| 拟定编号 | 所属模块 | 源码缺口锚点 | 期望通用增强（100% 向后兼容） | 严格排除的上层业务逻辑 |
| :--- | :--- | :--- | :--- | :--- |
| **`[C22]`** | **`ateng-cloud-gateway`** | `GatewaySecurityHeadersFilter.java#L56-L98`<br/>`GatewayCryptoFilter.java#L140-L146,L232-L235,L592-L617`<br/>`AtengGatewayEnvironmentPostProcessor.java#L30,L52-L56` | **【中优先级】** 强化网关对 `POST` SSE 反向代理链路的防缓冲与兼容性：<br/>1. 对下游返回 `Content-Type: text/event-stream` 的响应流，在网关响应提交前自动补充/透传防缓冲头（`X-Accel-Buffering: no` 与 `Cache-Control: no-cache, no-transform`），保障网关前置 Nginx/SLB 不积压 SSE 字符流；<br/>2. 补齐 `GatewayCryptoFilter` 在 `POST` SSE 路由开启请求加密/混合模式下的边界处理与契约单测，确保即使前置校验异常或流式建连阶段亦不损坏响应状态与流刷新特性；<br/>3. 维持路由级 `metadata.response-timeout` 覆写机制（并在 `ateng-solid-cloud-gateway` 路由基线中为 AI SSE 流单独声明独立高优先级路由配置）。 | 不含 `/admin/ext/ai/**` 专属路径硬编码在 `ateng-cloud-gateway` 源码中（具体路由配置归属 `ateng-solid-cloud-gateway` YAML）。 |

---

### 5.3 `ateng-ui` 缺口清单

#### A. 建议新建底座包（`0` 项）

- **无需新建独立 `@atengk/*` npm 包**。企业助手界面元素（对话容器、消息气泡、思考链折叠、工具/产物侧栏、Markdown/KaTeX/Code 高亮、会话管理与流式客户）均已在 `@atengk/ai-chat-vue` 与 `@atengk/core` 中成型，无另起炉灶必要。

#### B. 现有包通用增强（2 项：`[U38]` ~ `[U39]`）

| 拟定编号 | 所属包 | 源码缺口锚点 | 期望通用增强（100% 向后兼容） | 严格排除的上层业务逻辑 |
| :--- | :--- | :--- | :--- | :--- |
| **`[U38]`** | **`@atengk/ai-chat-vue`**<br/>**`@atengk/core`** | `core/src/stream/client.ts#L151-L158,L242,L371`<br/>`ai-chat-vue/src/composables/useAiChat.ts#L13,L186,L287,L354-L366,L685,L697,L729` | **【极高优先级 / 阻断对接】** 打通自定义鉴权 `StreamClient` 注入与命名 SSE 多事件分流：<br/>1. `UseAiChatOptions` 增加可选 `streamClient?: StreamClient`（或 `authManager`/`tenantManager` 透传工厂），告别硬编码消费绑定 `Authorization: Bearer` 的全局单例 `streamClient`；同步修复 `regenerate`/`editMessage` 丢失 `headers` 与 `extraBody`、以及发送请求体遗漏 `attachments` 的缺陷；<br/>2. `useAiChat` 的 `onMessage` 适配消费 `event?: SseEvent` 第二参数，新增可配置的 SSE 事件协议分发策略（兼容解析 `event: reasoning` ➔ `demuxer.feedReasoning`、`event: text`、`event: rag_retrieved`、`event: citation`、`event: tool_call`/`tool_result`、`event: guardrail_replaced`、`event: done`（拦截 `"[DONE]"` 不输出正文）、`event: error`（转为可读错误状态而非正文），同时向后兼容纯 `<think>` 单流字符串与主流 OpenAI delta JSON）。 | 不含 `satoken-admin` 业务头名称写死、不含 `ext-ai` 后端固定接口 URL、不耦合业务会话表字段。 |
| **`[U39]`** | **`@atengk/ai-chat-vue`** | `ai-chat-vue/src/types/index.ts#L312-L367`<br/>`AtengAiChat.vue#L45-L59`<br/>`AtengChatMessage.vue#L1-L295`<br/>`useAiChat.ts#L63`<br/>`useAiChatSessions.ts#L56` | **【高优先级】** 新增 RAG 引用溯源模型、展示插槽与异步持久化适配器支持：<br/>1. `ChatMessage` 新增可选 `citations?: CitationItem[]` 与 `retrievedDocs?: RetrievedDocItem[]` 类型；`AtengChatMessage.vue` 与 `AtengAiChat.vue` 增加 `#citations` 作用域插槽及默认折叠引用来源芯片/角标定位交互（兼容 `[1]` 行内锚点）；<br/>2. `useAiChat` 与 `useAiChatSessions` 在调用 `StorageAdapter.getItem` / `setItem` 时全面采用 `async/await`（兼容返回同步 `string` 与异步 `Promise<string \| null>`），使组件可直接挂载基于后端 DB 接口的远程会话历史适配器。 | 不含具体知识库切片预览接口调用、不含业务权限校验逻辑；VBen 端严守零 `@atengk/*`，通过对称轻量组件自研消费同等 SSE 契约。 |

---

## 6. 留待下游 Grilling 拍板的关键决策点

以下 7 项核心设计与工程边界决策须在进入 `Spec` 编写前由下游 Grilling 会话逐一拍板锁定：

1. **决策点 1：轻量化零外部向量库退避模式的实现形态**
   - *实证约束*：`VectorStoreFactory` 默认退避的 `InMemoryEmbeddingStore` 服务重启即丢全量向量，无法在开发/轻量单机部署下保持知识库可用。
   - *待拍板选项*：
     - **选项 A（推荐）**：生产支持 `ateng-boot-milvus`（按需启停且不抢占 `@Primary`），当关闭 Milvus 时采用 **“DB 持久化分块 + 向量载荷 + 按知识库/租户受控加载的轻量内存余弦/BM25 混合检索器”**（分块文本与嵌入向量持久化于 `ext_ai_kb_chunk`，启动按需懒加载至轻量隔离索引，彻底免外部向量中间件且重启不丢失）。
     - **选项 B**：开发/CI 期要求外部安装 Redis Stack 或 PgVector 替代。会增加 CI 与本地开发者宿主机依赖门槛。
2. **决策点 2：动态 DB 模型/提示词集群刷新与 `OkHttpClient` 生命周期治理机制**
   - 核实采用 `[B73]` 为 `AiModelRegistry` / `EmbeddingModelRegistry` / `PromptRegistry` 增加外部 `Provider` 与生命周期关闭钩子后，多实例节点间如何保持模型密钥/模型启用态/提示词版本的实时同步？是结合 Redis Pub/Sub（若未启用 Redis 则退化本地短 TTL 过期重载）立即驱逐旧缓存并释放旧 `OkHttpClient`，还是固定短 TTL 懒重载？
3. **决策点 3：知识库 Embedding 模型绑定策略与维度变更治理**
   - 鉴于 `MilvusEmbeddingStore` 单集合仅绑定单一向量维度（`1536` 等）且不同模型向量空间不可混用：**是否锁定“一个知识库创建时永久绑定一种 Embedding 模型（允许修改基础名称/切分参数，禁止直接更换不同维度模型；更换模型必须触发整库异步重建索引写入新版本集合）”**？
4. **决策点 4：大模型 SSE 协议规范与双轨前端对齐策略（`admin-web` vs `admin-web-vben`）**
   - 后端统一由 `SseTokenStreamBridge` 发射 10 类标准命名 SSE 事件（`reasoning`/`text`/`rag_retrieved`/`citation`/`tool_call`/`done`/`error` 等）。
   - 自研端落地 `[U38]`~`[U39]` 后直接复用 `@atengk/ai-chat-vue`；**VBen 端（零 `@atengk/*` 限制）的轻量对话工作台是否允许在 `pnpm-workspace.yaml` 纳入 `markdown-it` + XSS 清洗库（如 `dompurify`）渲染富文本回答**，还是首期仅保留轻量纯安全渲染器 + 完整管理配置台？
5. **决策点 5：知识库文档异步解析摄取引擎与 `ateng-boot-document` 依赖归属**
   - ① **`ateng-boot-document` 放置位置**：是先仅由 `ateng-solid-ext-ai/pom.xml` 直接依赖（保持现有 `SHARED_FOUNDATION_ASSETS` 零侵入，待未来立项 `ext-document` 时再升格为引用计数共享资产），还是提前登记进 `SHARED_FOUNDATION_ASSETS`？
   - ② **大文档摄取异步调度**：PDF/Word 解析+切片+批量 Embedding 耗时较长（数十秒级），是直接由 `ext-ai` 内部基于受控虚拟/有界线程池 + DB 文档状态轮询推进，还是可选通过 `ateng-solid-common` 的 `SolidAsyncTaskSubmitter` SPI 对接 `ext-task-center`？
6. **决策点 6：企业模型供给模式（BYOK vs 平台托管）与多级配额防线**
   - ① 多租户环境下模型池划分：是否同时支持**“平台托管全局共享模型（`tenant_id = 0` 或显式共享开关，仅超管维护，租户消费配额）”**与**“租户自建私有 BYOK 模型（租户管理员维护自身 `apiKey`，仅本租户可用）”**？
   - ② 配额防线（`[B74]`）：配额（按日/月 Token 或请求次）采用 **“租户总额度 + 部门/用户单人限额”** 双层拦截，还是先落 **“租户总额度 + 用户单日软/硬上限”**；超限时一律硬拦截（错码 `123xxx`）还是允许降级切换免费兜底模型？
7. **决策点 7：对话/审计留存脱敏边界、知识库可见性与初始号段分配**
   - 知识库权限模型：支持“全租户公开 / 指定角色或部门授权（复用组织范围）/ 仅个人私有”三档可见性。
   - 审计与会话隐私：`ext_ai_audit_log` 默认是否仅落盘脱敏 Prompt 摘要、Token 用量、估算成本、首字/总耗时与状态（还是按租户配置保留完整原文）；确认占用号段分配：`ateng-solid` 错码 `123000 ~ 123999`、`sys_menu` 种子 `62000 ~ 62999`、Flyway 顺位 `220`。
