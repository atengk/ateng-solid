# Wave 3 P0-3 实时数据大屏（`ext-screen`）三大底座能力、缺口与跨端网关穿透一手调研报告

> **调研日期**：2026-12-09
> **调研目标**：为 Wave 3 P0-3 **实时数据大屏 / 监控看板（`ext-screen`）**（方案 1：白名单指标 SPI 禁裸 SQL + WebSocket 实时推流 + 拖拽网格大屏；双轨前端：自研端承载设计器与运行态，VBen 端承载管理列表与只读运行态）提供一手源码实证、现网配置解耦审计、跨端零信任网关边界核查、三大底座精确缺口清单与下游架构拍板输入。
> **源码基线**：
> - `ateng-boot`：`dev` 分支 `@cb775999`（`ateng-solid-server` 通过 `pom.xml` 引用 `1.2.2-SNAPSHOT`，模块 `ateng-boot-realtime/pom.xml` 父级为 `1.2.1`）
> - `ateng-cloud`：`dev` 分支 `@351e50c`（`ateng-solid-server` 引用 `1.1.2-SNAPSHOT`）
> - `ateng-ui`：`dev` 分支 `@f46e11f`（`@atengk/*` `1.1.1`）
> - `ateng-solid`：`dev` 分支 `@8aa38bb`；`ateng-solid-server`：`dev` `@596d56d`；`ateng-solid-admin-web`：`dev` `@c886d9f`；`ateng-solid-admin-web-vben`：`dev` `@aabd269`

---

## 0. 核心实证结论总览

| 评估维度 | 现状判定 | 核心实证结论与卡点摘要 |
| :--- | :--- | :--- |
| **`ateng-boot-realtime` 核心能力** | 🟡 可用但缺高频推流与细粒度房间治理 | 已具备 WS/SSE 双引擎、并发发送装饰器、Redisson 分布式群组与 `RTopic` 集群广播、`@RealtimeAction` 与 `RealtimeActionInterceptor`；但**单端点+单 `RealtimeAuthHandshakeProvider` 模型**无法原生并存“登录后台 WS + 免登录投屏短效令牌”，`RealtimeGroupManager` **无订阅鉴权钩子与内置订阅动作**，`RealtimeTemplate` 推流**无节流合流与批量预序列化**，WS 帧处理线程**未绑定 Sa-Token Web 上下文**。 |
| **`ateng-solid-server` 现网耦合** | 🔴 强耦合阻塞（`ext-notice` 独占锁定） | `ateng-boot-realtime` 仅由 `ateng-solid-ext-notice/pom.xml` 引入，裁剪 `notice` 会直接删除实时底座；所有 YAML 与 Nacos 将 `ateng.boot.realtime.*` 封入 `# === EXT:NOTICE_CFG:START/END ===`，绑定 `SOLID_EXT_NOTICE_REALTIME_ENABLED` 并锁死 `websocket.enabled: false`，且多组契约测试显式断言该绑定。 |
| **`ateng-cloud-gateway` WS 穿透** | 🟡 路由结构可通，存在安全与边缘代理缺口 | `WebsocketRoutingFilter` 可将 `lb://ateng-solid-cloud-system` 升级为 `ws://` 并透传 `Same-Token`、`X-User-Id`、`X-Tenant-Id` 与 `Sec-WebSocket-Protocol`；但浏览器原生 `WebSocket` 禁设自定义 Header，走 URL Query 传 `satoken-admin` 会触发**长效令牌泄露**且 `GatewayQuerySanitizer` **未脱敏 `satoken`/`satoken-admin`/`ticket`**；同时 `GatewayCryptoFilter` 未绕开 `Upgrade: websocket`、`X-Tenant-Id` 超管切租户无法通过 Query/WS 握手生效、Nginx/Vite 默认配置直接抹除了 `Upgrade`/`Connection` 头。 |
| **`ateng-ui` 与自研端能力** | 🟡 基础骨架齐备，缺大屏画布与流式协议适配 | `@atengk/core` (`WebSocketClient`) 与 `@atengk/vue` (`useWebSocket`) 存在 **`type` vs `RealtimeMessage.event` 协议错位**、无断线自动重订阅、无退避抖动、`useWebSocket` 漏注 `authManager`/`tenantManager`；`@atengk/grid-layout-vue` 缺固定画布等比缩放容器 `ScaleBox` 与外部 `props.layout` 变更同步；`@atengk/echarts-vue` 默认 `notMerge: true` 且缺流式滑窗缓冲。自研端尚未安装 `grid-layout-vue` 与 `echarts-vue`。 |
| **VBen 端只读运行态成本** | 🟢 成本低（约 2–4 人日） | VBen 端已内置 `echarts ^6.1.0`、`@vben/plugins/echarts`（含 `updateData(opt, false, true)` 增量刷新）、`@vueuse/core ^15.0.0` 与 `solidSlotRegistry.getPublicRoutes()` 免菜单全屏路由机制；**无需引入 `gridstack` 或 `@atengk/grid-layout-vue`**，基于同构 `GridLayoutItem<T>[]` JSON 编写轻量 CSS Grid 只读渲染器即可。 |

---

## 1. `ateng-boot-realtime` 深度源码核查

### 1.1 自动装配边界与“单端点 / 单鉴权提供者”约束

1. **总开关与子通道开关**：
   - `ateng-boot/ateng-boot-realtime/src/main/java/io/github/atengk/boot/realtime/properties/RealtimeProperties.java#L21-L27` 定义根配置前缀 `ateng.boot.realtime`，默认 `enabled = true`。
   - WebSocket 子引擎配置在 `AtengRealtimeAutoConfiguration.java#L380-L446`，以 `@ConditionalOnProperty(prefix = "ateng.boot.realtime.websocket", name = "enabled", havingValue = "true", matchIfMissing = true)` 控制；默认路径 `/ws/realtime`，单帧文本/二进制缓冲区 `64KB`，`asyncSendTimeout = 10s`，`sendBufferLimit = 512KB`，`sendTimeout = 10s`（`RealtimeProperties.java#L139-L175`）。
   - SSE 子引擎配置在 `AtengRealtimeAutoConfiguration.java#L452-L499`，以 `@ConditionalOnProperty(prefix = "ateng.boot.realtime.sse", name = "enabled", havingValue = "true", matchIfMissing = true)` 控制；默认路径 `/sse/realtime`，默认超时 `30m`（`RealtimeProperties.java#L209-L219`）。
   - 启动期 CORS 校验 `AtengRealtimeAutoConfiguration.java#L84-L86` 调用 `RealtimeCorsSupport.java#L91-L96`：若 `allowCredentials = true` 且 `allowedOrigins` 包含无界 `*`，启动直接抛 `IllegalStateException`。

2. **关键结构约束（单 WS 端点 + 单 AuthProvider Bean）**：
   - `AtengWebSocketConfigurer.java#L40-L50` 仅调用一次 `registry.addHandler(decoratedHandler, properties.getWebsocket().getPath())`，外层包装 `ConcurrentWebSocketHandlerDecorator(sendTimeout, sendBufferLimit)`。
   - `AtengRealtimeAutoConfiguration.java#L240-L247` 注册默认 `saTokenRealtimeAuthProvider` 时标注 `@ConditionalOnMissingBean(RealtimeAuthHandshakeProvider.class)`，且 `AtengHandshakeInterceptor` 与 `AtengSseController` 构造器均为**单一 `RealtimeAuthHandshakeProvider`（`ObjectProvider#getIfAvailable`），而非责任链集合**（`AtengRealtimeAutoConfiguration.java#L145,L465`）。
   - **影响**：若 `ext-screen` 既需要后台登录态大屏（`Sa-Token` `admin` 会话），又需要免登录受控投屏（短效只读投屏令牌 / 分享口令），甚至在双开模式下与 `ext-notice` SSE 共存：
     - 同一微服务进程内 `AtengSseController` 与 `AtengHandshakeInterceptor` 共用同一个 `RealtimeAuthHandshakeProvider` Bean 与同一套 `RealtimeProperties.AuthProperties`（`loginType`、`tokenName`、`allowAnonymous`）；
     - 上层必须要么在底座将 `RealtimeAuthHandshakeProvider` 升级为可组合认证链（按端点路径/令牌前缀路由认证策略），要么由业务侧接管自定义 `RealtimeAuthHandshakeProvider` 统一分发 `Sa-Token` 与投屏令牌（同时仍受单 `websocket.path` 限制，无法分路径隔离网关白名单）。

### 1.2 握手提取、Sa-Token 衔接与多模式令牌冲突分析

1. **握手阶段执行流（`AtengHandshakeInterceptor.java#L69-L123`）**：
   - `L69-L73`：若 `RealtimeGracefulShutdownHandler.isDraining()` 为 `true`，直接返回 HTTP `503`。
   - `L76, L183-L192`：`handleSecWebSocketProtocol` 盲回显请求头 `Sec-WebSocket-Protocol` 的首个逗号分段。**安全隐患**：若前端将原始认证 Token 写入 `Sec-WebSocket-Protocol` 请求头，服务端会在 `101 Switching Protocols` 响应头中原样回显该凭据；浏览器仅需协议握手成功时，该设计会暴露凭据给同域调试脚本或代理日志（对比标准做法应使用固定子协议名如 `v1.screen` 或双段约定且仅回显协议名）。
   - `L98`：调用 `RealtimeTokenExtractor.extract(request, queryParams)`，严格按 **Query ➔ Header（含 `Authorization: Bearer` 与 `Sec-WebSocket-Protocol`）➔ Cookie** 顺序提取（`RealtimeTokenExtractor.java#L58-L60, L139-L165`）。默认 Query 参数名为 `[token, satoken, access_token]`，另自动拼接动态 `StpLogic.getTokenName()`（如 `satoken-admin`）（`RealtimeProperties.java#L109-L127`、`AtengRealtimeAutoConfiguration.java#L225-L238`）。
   - `L101-L123`：调用 `RealtimeAuthHandshakeProvider.authenticate(token, attributes)`，成功则绑定 `SESSION_KEY_ATTR`（`SessionKey(userId, deviceType, clientId)`，见 `SessionKey.java#L67-L81`）与 `TENANT_ID_ATTR`，失败返回 HTTP `401`（`L154-L161`）。

2. **Sa-Token 前置 MVC 拦截与超管切租户断裂点**：
   - **MVC 拦截器先行拦截问题**：在 Spring MVC 中，`SaTokenWebMvcConfigurer.java#L45-L73` 注册 `AtengSaTokenInterceptor` 覆盖 `/**`，`SolidSecurityWebMvcConfigurer.java#L21-L34` 注册 `TenantAvailabilityInterceptor` 覆盖 `/admin/**`。在 `ateng-solid-bootstrap/src/main/resources/application.yml#L209,L230-L235` 中 `check-login: true`、`primary-login-type: admin`、`login-type-routes.admin: [/admin/**]`。Servlet 容器处理 WebSocket 握手请求时，`AtengSaTokenInterceptor.preHandle`（`AtengSaTokenInterceptor.java#L212-L270`）先于 `AtengHandshakeInterceptor.beforeHandshake` 执行。若大屏投屏模式使用非 `satoken-admin` 的短效投屏令牌且未将投屏 WS 路径加入 `white-list` / `excludes` 及 `TenantAvailabilityInterceptor` 排除清单，请求根本无法到达 `AtengHandshakeInterceptor`。
   - **超管切租户未同步至 WS 会话**：`SaTokenRealtimeAuthProvider.java#L100-L113` 解析出的 `tenantId` 仅来自 Sa-Token 会话内登录用户原属 `tenantId`（如平台超管为 `0L`），**未读取网关校验签发或切换后的 `X-Tenant-Id` 请求头**（`AtengSaTokenInterceptor` 对 HTTP 请求支持超管切租户，但 `SaTokenRealtimeAuthProvider` 未做同等读取与超管资格判定）。
   - **`TempTokenHelper` 复用可行性**：`ateng-boot-satoken/src/main/java/io/github/atengk/boot/satoken/util/TempTokenHelper.java#L32-L131` 已内置基于 `SaTempUtil` + Redis 的 TTL 临时令牌（`createTempToken` / `parseTempToken` / `deleteTempToken`），可作为“WS 一次性握手短票据”及“受控投屏短效只读令牌”的通用底层存储载体，但当前 `ateng-boot-realtime` 对该能力零感知。

### 1.3 群组订阅、动作分发与心跳活跃度核查

1. **群组能力现状与鉴权缺失**：
   - `RealtimeGroupManager.java#L42-L53` 与 `RedissonRealtimeGroupManager.java` 提供本地索引 + Redis `Set`（`ateng:realtime:cluster:group:{groupId}`）的 `joinGroup` / `leaveGroup` / `getGroupSessions` 原语，但在整个 `ateng-boot-realtime` 模块内**无任何内置 `@RealtimeAction` 实现类**，也没有面向客户端订阅动作的 `RealtimeGroupAuthProvider` 鉴权 SPI。`ext-screen` 必须自行实现 `screen.subscribe` / `screen.unsubscribe` 动作并完成屏幕归属、租户隔离与指标权限校验。
   - 需要注意：`RealtimeGroupManager` 内部按 `SessionKey` 管理订阅；而 `GhostConnectionDetector.java#L128-L146` 与 `AtengWebSocketHandler` 会清理失活连接。

2. **WS 帧分发线程上下文缺口**：
   - `RealtimeMessageDispatcher.java#L152-L184, L346-L377` 已提供 `RealtimeActionInterceptor`（`preHandle` / `afterCompletion`），且 `bindDispatchContext` 会绑定 `MDC("traceId")`、`UserContextHolder` 与 `TenantContextHolder`。
   - **缺口**：WS 帧线程不是 HTTP Servlet 请求，**Sa-Token `SaHolder.getRequest()` / Web 上下文为空**；在 `@RealtimeAction` 方法上直接标注 `@SaCheckPermission` 将无法自动读取 HTTP 会话。若需动作级权限校验，需通过自定义 `RealtimeActionInterceptor` 调用 `StpLogic.getPermissionList(loginId)` 或直接校验 `RealtimeSession` 中的扩展鉴权载荷。
   - **正面发现（活跃度统计）**：`RealtimeSession.java#L181-L206` 在上行收包（`AtengWebSocketHandler.java#L192,L254,L322`）与**下行发包（`sendMessage` / `sendBinary`）**均会更新 `lastActiveTime`；`AtengWebSocketHandler.java#L195-L212` 原生将 `"ping"` 与 JSON `event="ping"` 豁免于 `SessionRateLimiter` 并直接回 `"pong"` / `RealtimeMessage.pong()`，可与前端心跳平滑配合。

### 1.4 高并发指标推流缺口（节流、合流与序列化放大）

在 `ext-screen` 多看板 × 高频指标（如 1s 级监控采集）场景下，审阅 `RealtimeTemplate.java#L450-L465, L1184-L1212` 与 `RedissonRealtimeClusterBroadcaster.java#L87-L88` 发现明显性能缺口：
1. **逐会话重复 JSON 序列化**：`RealtimeTemplate#sendToSessions`（`L1184-L1212`）遍历本地命中会话调用 `session.sendMessage(message)`，而 `RealtimeSession#sendMessage`（`L181-L206`）内部在每条连接上**重复执行 `JsonUtil.toJsonString(message)`**。当某大屏房间同时有 100 名观众时，同一批指标包会被重复序列化 100 次。
2. **无时间窗节流与状态覆盖合流（Throttling / Coalescing）**：每次调用 `sendToGroup` 都会同步穿透至本地全部连接并发起一次 Redis `RTopic.publishAsync`（`RedissonRealtimeClusterBroadcaster.java#L87-L88`），无“按 `(groupId, metricKey)` 时间窗合并最新值（Last-Write-Wins）”或“微批打包发送（Batch Frame）”原语。
3. **无静默/背压丢帧分级策略**：`ConcurrentWebSocketSessionDecorator`（`sendBufferLimit = 512KB`、`sendTimeout = 10s`）溢出时会触发慢连接熔断断开；对于可容忍跳过旧帧的高频时序指标（如仪表盘瞬时值），底座缺少“慢客户端丢弃旧帧而非断连”或“批量消息包协议”能力。

---

## 2. `ateng-solid-server` 中 `ateng.boot.realtime` 与 `ext-notice` 现网耦合审计及解耦方案

### 2.1 现网耦合全景（实证锚点）

经全域检索 `ateng-solid-server` 与 `scripts/customize/extensions-manifest.mjs`，`ateng.boot.realtime` 当前被完全视作 `ext-notice` 的私有子资产：

1. **Maven 依赖传递脆弱（裁剪 `notice` 会直接删除底座）**：
   - `ateng-solid-ext-notice/pom.xml#L46-L48` 是 `ateng-solid-server` 唯一直接声明 `<artifactId>ateng-boot-realtime</artifactId>` 的模块；
   - `ateng-solid-bootstrap/pom.xml` 与 `ateng-solid-cloud-system/pom.xml` 仅依赖 `ateng-solid-ext-notice`，未直接声明 `ateng-boot-realtime`。一旦执行脚手架裁剪移除 `notice`，`ateng-boot-realtime` 将从运行态类路径彻底消失，`ext-screen` 会直接编译/装配失败。

2. **YAML 与 Nacos 围栏强绑定 + 锁死关闭 WS**：
   - 下列 6 份配置均把整段 `ateng.boot.realtime:` 置于 `# === EXT:NOTICE_CFG:START ===` 与 `# === EXT:NOTICE_CFG:END ===` 之间，将 `ateng.boot.realtime.enabled` 绑定 `${SOLID_EXT_NOTICE_REALTIME_ENABLED:false}` 并硬编码 `websocket.enabled: false`、`sse.path: /admin/ext/notice/stream`（见 `ateng-solid-bootstrap/src/main/resources/application.yml#L287-L305` 与 `extensions-manifest.mjs#L169-L190`）：
     - `ateng-solid-server/ateng-solid-bootstrap/src/main/resources/application.yml`（`#L287-L305`）
     - `ateng-solid-server/ateng-solid-bootstrap/src/main/resources/application-local.example.yml`
     - `ateng-solid-server/ateng-solid-cloud/ateng-solid-cloud-system/src/main/resources/application.yml`
     - `ateng-solid-server/ateng-solid-cloud/ateng-solid-cloud-system/src/main/resources/application-local.example.yml`
     - `ateng-solid-server/ateng-solid-cloud/application-cloud-local.example.yml`
     - `ateng-solid-server/deploy/nacos/ateng-solid-cloud-system.yaml`

3. **守卫与测试契约硬锁定**：
   - `ateng-solid-server/ateng-solid-cloud/ateng-solid-cloud-system/src/test/java/io/github/atengk/solid/cloud/system/CloudSystemExtNoticeAssemblyIntegrationTest.java#L24-L42` 与 `CloudGatewayExtNoticeContractTest.java` 直接断言 `ateng.boot.realtime.enabled == "${SOLID_EXT_NOTICE_REALTIME_ENABLED:false}"` 及 `ateng.boot.realtime.websocket.enabled == false`。
   - `ExtNoticeAutoConfiguration.java#L353` 使用 `@ConditionalOnProperty(prefix = "ateng.boot.realtime", name = "enabled", havingValue = "true", matchIfMissing = true)` 控制 `SseNoticeChannelSender` 装配；若将来因 `ext-screen` 开启了总开关 `ateng.boot.realtime.enabled=true` 而 `ext-notice` 仅关闭了 `sse.enabled=false`，当前条件注解在 `notice.enabled=true && notice.realtime-enabled=false` 时仍可能误装配 `SseNoticeChannelSender`（需改为联合判断 `sse.enabled` 与 `notice.realtime-enabled`）。
   - `ExtNoticeSseGuardInterceptor`（`ExtNoticeAutoConfiguration.java` 在 `AtengSseController` Bean 存在时挂载）：守卫路径绑定 `/admin/ext/notice/stream` 与 `properties.getSse().getPath()`，**不拦截 WebSocket 路径**；但若 `sse.enabled=false` 时不创建 `AtengSseController`，该拦截器自然不装配。

4. **脚手架裁剪清单 (`extensions-manifest.mjs`) 与 `deploy/compose` 编排联动**：
   - `ateng-solid/scripts/customize/extensions-manifest.mjs#L140-L210` 将 `'ateng.boot.realtime.enabled'` 划归 `notice.runtimeToggleConfigKeys`，并将 8 份配置文件（含上述 6 份声明 `ateng.boot.realtime` 的文件及 2 份网关路由配置）中的 `NOTICE_CFG` 围栏、两条网关路由（`solid-ext-notice` / `solid-ext-notice-stream`）以及 `compose` 编排的 `NOTICE_COMPOSE` 围栏和 `SOLID_EXT_NOTICE_REALTIME_ENABLED` 环境变量全部绑定至 `notice`。一旦按 `notice` 执行裁剪，实时通道相关配置与容器环境变量将一并剥离。

### 2.2 四种开关组合与解耦装配目标态设计

解耦原则：**将 `ateng.boot.realtime` 从 `ext-notice` 剥离为可按扩展复用/裁剪的共享实时基础设施**，遵循 Spring Boot 开关正交组合：

| 组合模式 | 业务开关 | `ateng.boot.realtime.enabled` | `sse.enabled` (`ext-notice`) | `websocket.enabled` (`ext-screen`) | 预期装配与边界表现 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **全关 / 双裁剪** | `notice=false`, `screen=false` | `false` | `false` | `false` | 零 `AtengSseController`、零 `AtengWebSocketHandler`、零 Redis `RTopic` 订阅；`/admin/ext/notice/stream` 与 WS 端点均 `404`。 |
| **单开 SSE（`ext-notice`）** | `notice.realtime=true`, `screen=false` | `true` | `true` | `false` | 仅挂载 `/admin/ext/notice/stream`（`ExtNoticeSseGuardInterceptor` 守卫）；WS 端点不装配返回 `404`。 |
| **单开 WS（`ext-screen`）** | `notice=false`, `screen.realtime=true` | `true` | `false` | `true` | 仅挂载 WS 端点（如 `/admin/ext/screen/ws`）；`AtengSseController` 与 `ExtNoticeSseGuardInterceptor` 不装配。 |
| **双开共存（SSE + WS）** | `notice.realtime=true`, `screen.realtime=true` | `true` | `true` | `true` | 同一 `RealtimeSessionManager` + `RedissonRealtimeClusterBroadcaster` 共享底座支撑双传输通道；**关键前提**：`RealtimeAuthHandshakeProvider` 须兼容两者鉴权需求，且 `SseNoticeChannelSender` 须叠加判断 `sse.enabled=true` 与 `notice.realtime-enabled=true`。 |

### 2.3 解耦落地改造点（非本文改码，供后续 Spec 拆票）

1. **Maven 依赖上收**：将 `ateng-boot-realtime`（设为 `<optional>true</optional>` 或仅在 `bootstrap`/`cloud-system` 由共享配置/双扩展按需声明）解耦出 `ext-notice` 独占，确保 `customize.sh` 仅裁剪 `notice` 而保留 `screen` 时 `ateng-boot-realtime` 仍在编译与运行期类路径中（`extensions-manifest.mjs` 中为 `realtime` 建立共享锚点或采用双扩展条件保留逻辑）。
2. **YAML 配置拆块**：将 `# === EXT:NOTICE_CFG ===` 中的共享 `ateng.boot.realtime.*` 拆分为共享实时块（总开关建议采用 `${SOLID_REALTIME_ENABLED:true}` 配合两子开关均默认 `false`，或由两扩展环境变量任意为真时激活，避免误开空白端点）：
   - `ateng.boot.realtime.sse.enabled: ${SOLID_EXT_NOTICE_REALTIME_ENABLED:false}`
   - `ateng.boot.realtime.websocket.enabled: ${SOLID_EXT_SCREEN_REALTIME_ENABLED:false}`
   - 注意：若仅设 `realtime.enabled: true` 而 `sse.enabled: false` 且 `websocket.enabled: false`，`AtengRealtimeAutoConfiguration` 仍会装配 `RealtimeSessionManager`、`GhostConnectionDetector` 与 `RedissonRealtimeClusterBroadcaster`（占用定时任务与 Redis `RTopic`），因此**生产基线推荐仅当任一子开关或共享环境变量为 `true` 时才置 `ateng.boot.realtime.enabled=true`**（例如 `${SOLID_REALTIME_ENABLED:false}` 或通过 `EnvironmentPostProcessor`/Spring 条件衍生）。
3. **同步重构契约测试**：更新 `CloudSystemExtNoticeAssemblyIntegrationTest` 与 `CloudGatewayExtNoticeContractTest`，移除对 `websocket.enabled == false` 的写死断言，改为验证解耦后的独立开关契约。

---

## 3. `ateng-cloud-gateway` `ws://` 升级透传与零信任边界核查

### 3.1 网关 Filter 全链路排序与 WebSocket 路由机制

经核查 `ateng-cloud/ateng-cloud-gateway` 全部 Filter 源码与 `Spring Cloud Gateway 4.1.9` 字节码行为：

1. **全链路执行序（`GatewayConstants.java#L206-L271`）**：
   `GatewaySecurityHeadersFilter` (`HIGHEST_PRECEDENCE`) ➔ `GatewayPathValidationFilter` (`+1`) ➔ `GatewayTraceFilter` (`+2`) ➔ `GatewayHeaderSanitizeFilter` (`+3`) ➔ `GatewayClientIpFilter` (`+4`) ➔ `GatewayIpFilter` (`+5`) ➔ `OpenApiGuardFilter` (`+6`) ➔ `GatewaySignGuardFilter` (`-101`) ➔ `SaTokenGatewayFilter` (`-100`) ➔ `GatewayCryptoFilter` (`-95`) ➔ `GatewayTenantFilter` (`-90`) ➔ `GatewayTrafficTagFilter` (`-80`) ➔ `GatewayRateLimitResponseFilter` (`-20`) ➔ `GatewayAccessLogFilter` (`LOWEST_PRECEDENCE`) ➔ Spring Cloud Gateway `WebsocketRoutingFilter` (`LOWEST_PRECEDENCE - 1`) / `NettyRoutingFilter` (`LOWEST_PRECEDENCE`)。

2. **路由与协议自动升级**：
   - `ateng-solid-cloud-gateway/src/main/resources/application.yml#L57-L68` 当前为 `ext-notice` 配了 `solid-ext-notice-stream`（`uri: lb://ateng-solid-cloud-system`, `order: -10`, `metadata.response-timeout: 1800000`）。
   - `GatewayRouteValidator.java#L60-L63` 仅校验路由 `URI` Scheme 非空，允许 `lb://` 与 `lb:ws://`。Spring Cloud Gateway `WebsocketRoutingFilter` 检测到请求头 `Upgrade: websocket` 时，会自动将目标 `lb://ateng-solid-cloud-system` 转换为 `ws://` 交给 `ReactorNettyWebSocketClient` 发起后端升级握手，**网关路由本身无需另配独立注册中心协议**，只需为 WS 路径配置更高优先级路由（如 `order: -10`）。

3. **零信任身份头与 `Same-Token` 透传实证**：
   - `GatewayHeaderSanitizeFilter.java#L49-L102` 先剥离外部伪造的 `X-User-Id`、`X-Tenant-Id`、`Same-Token`、`SAME_TOKEN`、`SA-SAME-TOKEN`（在 `allowSuperAdminSwitch` 开启时暂存原始 `X-Tenant-Id` 至交换属性，供后续校验）。
   - `SaTokenGatewayFilter.java#L133-L164, L642-L653` 借助 `AtengGatewaySaTokenRedisAutoConfiguration.java#L46-L88` 共享 Redis `SaTokenDao` 完成集中鉴权后，向出站 `ServerHttpRequest` 注入真实 `X-User-Id`、`X-Tenant-Id` 与 `Same-Token`/`SAME_TOKEN`/`SA-SAME-TOKEN`。
   - `GatewayTenantFilter.java#L78, L193-L199` 完成最终 `X-Tenant-Id` 落头与超管切换判定。
   - **实证结论**：在 WS `HTTP GET Upgrade` 握手阶段，`WebsocketRoutingFilter` 会将上述过滤与重写后的请求头（含 `Same-Token`、`X-User-Id`、`X-Tenant-Id`、`X-Trace-Id`）以及 `Sec-WebSocket-Protocol` 一并透传到 `ateng-solid-cloud-system` 的 `AtengHandshakeInterceptor` 与 Tomcat/Reactor 容器。

### 3.2 浏览器原生 `WebSocket` 约束与五大网关精确缺口

由于浏览器原生 `new WebSocket(url, protocols)` API **物理禁止设置任意自定义 HTTP Header**（无法像 `fetch`/`Axios` 那样设置 `satoken-admin`、`Authorization` 或 `X-Tenant-Id`），实证核查暴露以下 5 项精确缺口：

1. **缺口 G1（高危安全隐患）：URL Query 传长效 `satoken-admin` 暴露 + `GatewayQuerySanitizer` 脱敏遗漏 + 缺乏短效 WS 握手票据机制**
   - `ateng-solid-cloud-gateway/src/main/resources/application.yml#L178-L181` 配置 `login-type-mappings.admin: [/admin/**]`，`SaTokenGatewayFilter.java#L222-L257` 据此创建 `StpLogic("admin")`（其 `getTokenName()` 为 `satoken-admin`）。
   - `Sa-Token 1.46.0` 默认 `isReadBody = true`，会从 URL Query 参数 `?satoken-admin=...` 读取令牌。若前端在 WS URL 拼接长效（24h）`satoken-admin`，不仅会残留在浏览器历史与反向代理访问日志中，**`GatewayQuerySanitizer.java#L53-L66` 的 `DEFAULT_MASK_KEYS` 仅包含 `token`、`access_token`、`authorization`、`auth` 等，遗漏了 `satoken`、`satoken-admin`、`ticket`！** 当 `access-log.include-query=true` 时，网关访问日志会明文打印 `satoken-admin`。
   - 同时，`SaTokenGatewayFilter` **不支持读取 `Sec-WebSocket-Protocol` 中的 Bearer Token**（仅 `ateng-boot-realtime` 的 `RealtimeTokenExtractor.java#L139-L147` 支持），也不支持**一次性短效 WS 握手票据（Ticket）校验与上下文还原**，亦无法直接校验“免登录投屏短效只读令牌”（若投屏 WS 路径直接配进 `exclude-paths`，则网关放弃校验完全裸透传给下游，与“网关集中鉴权、内部同源防穿透”架构原则存在张力；但若网关放行仅注入 `Same-Token` 交由 `cloud-system` 验签，则属受控白名单路由，类似 `/admin/ext/auth-social/callback`）。

2. **缺口 G2（功能阻断）：超管跨租户切换 `X-Tenant-Id` 在 WS 握手中失效**
   - 浏览器 `new WebSocket()` 无法携带 `X-Tenant-Id` Header；而 `GatewayHeaderSanitizeFilter.java#L64-L69` 与 `GatewayTenantFilter.java#L78, L193-L199` 仅从 HTTP Header 读取超管切换目标租户。
   - 即便前端使用同源 Cookie 携带 `satoken-admin` 建立 WS 连接，超管切换租户后的实时大屏 WS 也只能拿到平台默认租户 `0`，无法订阅目标租户的隔离数据流（且下游 `SaTokenRealtimeAuthProvider` 同样忽略切换后的 `X-Tenant-Id` Header）。

3. **缺口 G3（潜在 400 阻断）：`GatewayCryptoFilter` 未识别 `Upgrade: websocket`**
   - 核查 `GatewayCryptoFilter.java#L135, L221-L224, L233-L236, L568-L613, L678-L692`：
     - 过滤器对 `multipart/*`、`octet-stream`、`text/event-stream` 与 `1xx` 响应状态码做了流式跳过判断；
     - 但若未来开启全站传输加密（`crypto.enabled=true`）且配置路径覆盖 `/admin/ext/screen/**`：在 `REQUEST_SESSION_KEY` 模式下，`isExplicitStreamingAccept`（`L594-L613`）仅检查 `Accept: text/event-stream | application/octet-stream`，未检查 `Upgrade: websocket`，若 `required=true` 将在 `L233-L236` 直接抛出 `400 缺少请求加密信封标头` 阻断 WS 握手；且默认模式下也会将响应包装进 `ServerHttpResponseDecorator`（`L221-L224`），而浏览器 `WebSocket` 握手请求无法按规范附加加密信封头。

4. **缺口 G4（长连接与大帧治理缺口）：`response-timeout` 与 `max-frame-payload-length` 未透出治理**
   - `AtengGatewayEnvironmentPostProcessor.java#L47-L54` 将全局 `spring.cloud.gateway.httpclient.response-timeout` 锁为 `10s`，该值作用于 `NettyRoutingFilter`（HTTP/SSE）。`WebsocketRoutingFilter` 使用 `ReactorNettyWebSocketClient`，不直接读取 `metadata.response-timeout`，其默认 `maxFramePayloadLength` 为 Reactor Netty 默认的 `65536` 字节（64KB），而 `AtengGatewayProperties` 未暴露 `websocket` 配置项（如大屏初始化全量快照或一次性订阅大量指标时若单帧超 64KB 会触发网关侧 `CorruptedFrameException` / 断连；同时后端 `ateng.boot.realtime.websocket.max-text-message-buffer-size` 默认同样为 `64KB`）。

5. **缺口 G5（边缘代理与开发代理默认拦截 WS）**：
   - `ateng-solid-admin-web/deploy/docker/default.conf.template#L49-L60` 与 `ateng-solid-admin-web-vben/deploy/docker/default.conf.template#L49-L60` 在 `location ^~ /admin/` 中显式配置了 `proxy_http_version 1.1; proxy_set_header Connection "";`——这会**直接清空 `Connection: Upgrade`**，导致任何挂载在 `/admin/**` 下的 WS 在 Docker Nginx 生产环境握手 100% 失败（需独立增加 WS `location` 设置 `Upgrade $http_upgrade` 与 `Connection "upgrade"`，或按 `$http_upgrade` 条件映射）。
   - `ateng-solid-admin-web-vben/apps/web-solid/vite.config.ts#L43` 显式配置了 `ws: false`，`ateng-solid-admin-web/vite.config.ts#L58-L63` 未开启 `ws: true`，本地联调会直接阻断 WS 代理。
   - `bootstrap` 与 `cloud-system` 默认 `ateng.boot.realtime.cors.allowed-origins: []`，在非同域直连（若不走 Vite/Nginx 同源代理）时会直接返回 403。

---

## 4. `ateng-ui` 实时通信、大屏网格/图表与双端（自研端 + VBen 端）评估

### 4.1 `@atengk/core` (`WebSocketClient`) 与 `@atengk/vue` (`useWebSocket`) 核查

1. **已具备能力**：
   - `ateng-ui/packages/core/src/websocket/client.ts#L106, L364-L616, L665` 与 `url.ts#L89-L156` 已实现连接状态机、重连前动态重构 URL 与查询参数（支持读取 `authManager` / `tenantManager`）、连接中缓冲队列（上限 100 条）、`"ping"`/`"pong"` 心跳与 `5s` Pong 超时探测、指数退避重连（`baseDelay=1000`, `factor=2`, `maxDelay=30000`）及大数 Snowflake JSON 解析。

2. **精确缺口与缺陷**：
   - **协议字段名错位（阻塞性）**：`client.ts#L621-L645` 的 `dispatchTopicMessage` 按 **`record['type']`** 分发 `subscribe(topic, handler)` 订阅回调；而后端 `ateng-boot-realtime` 的标准消息包 `RealtimeMessage.java#L76` 字段名为 **`event`**（如 `{"id":"...","event":"screen:metrics","data":{...}}`），导致开箱即用的 `subscribe()` 对底座消息完全失效。
   - **无断线重连自动重订阅机制**：`subscribe` 仅维护客户端内存监听表，不感知服务端 `groupId` 订阅关系，WS 闪断重连成功后无法自动重发订阅帧恢复推流。
   - **无指数退避随机抖动（Jitter）**：`client.ts#L542-L616` 使用确定性 `1000 * 2^attempt`，服务端重启发布期间大量大屏同时在整秒点发起重连易引发雪崩（对应后端 `RealtimeCloseStatus.SERVICE_RESTART` 1012 状态码注释亦明确要求带随机抖动重连）。
   - **无客户端节流/批刷队列**：`ws.onmessage`（`client.ts#L154-L159`）与 `useWebSocket` 对每一帧同步触发 Vue `data` ref 变更与所有监听器，面对大屏 20+ 图表高频异步推流易造成单帧内多次布局抖动（缺少 `requestAnimationFrame` 合流或按事件键节流防线）。
   - **`useWebSocket` 工程缺陷**：`ateng-ui/packages/vue/src/websocket/useWebSocket.ts#L59-L73` 中 `UseWebSocketOptions` 声明了 `tokenParamName`/`tenantParamName`（`types.ts#L64,L69`），但实现层**未从 `useAtengConfig()`（`context.ts#L103`）注入 `authManager` 与 `tenantManager`**；且 `tryOnScopeDispose`（`L135-L143`）仅调用 `close()` 而非 `destroy()`。

### 4.2 `@atengk/grid-layout-vue` 网格能力核查

1. **已具备能力**：
   - 基于 `gridstack ^10.3.1`，定义标准契约 `GridLayoutItem<T>`（`id, x, y, w, h, minW, minH, maxW, maxH, locked, noResize, noMove, static, autoPosition, data: T`，见 `ateng-ui/packages/grid-layout-vue/src/types/index.ts#L16-L47`）；
   - `AtengGridLayout.vue#L30,L219-L282,L381,L486` 支持 `editable` 切换底层 `staticGrid`、`AtengGridPaletteItem` / `vGridDragIn` 拖入新增卡片、网格参考线 `showGridLines`、`useGridLayout.ts#L84-L139` 撤销/重做栈、`sanitizeLayout`（`sanitizer.ts#L35-L134`）；
   - `AtengGridItem.vue#L90-L163` 通过 `useGridItem` 注入 `ResizeObserver` 测量出的实时 `pixelWidth` / `pixelHeight` 及拖拽防抖后的 `onResize`（100ms），可直接喂给内部图表重排。

2. **面向大屏设计的精确缺口**：
   - **缺少固定分辨率大屏等比缩放容器（`ScaleBox`）与坐标系适配**：`AtengGridLayout.vue#L122-L156,L498` 为流式 `width: 100%` + 响应式列数断点模型，无法固定 `1920x1080` / `3840x2160` 大屏比例并自适应投屏屏幕比例（Contain / Cover / FitWidth）。且若在业务层用 CSS `transform: scale()` 硬包 `AtengGridLayout`，会导致设计态下 GridStack 指针拖拽计算偏移错位，同时 `ResizeObserver` 报出的 CSS 布局尺寸在缩放下不随外框等比变化；
   - **缺少外部 `props.layout` 异步替换监听**：核查 `AtengGridLayout.vue` 全文（`L1-L501`），仅在 `onMounted` 初始化 `GridStack` 并通过 `makeWidget` 挂载子项，**缺失 `watch(() => props.layout, ...)` 对外部异步加载大屏模板 JSON 后的增量重对齐支持**，若不加 `key` 强制重建或手动调用控制器 `setLayout`，模板切换时组件树与 GridStack 内部状态会脱节。
   - **缺失大屏画布配置契约扩展**：当前 `GridLayoutItem<T>` 只管卡片格子，缺少大屏级画布元信息规范（设计宽高、缩放模式、网格背景、深色主题、内边距等）。

### 4.3 `@atengk/echarts-vue` 与 `@atengk/element-plus` 核查

1. **已具备能力**：
   - `ateng-ui/packages/echarts-vue/src/composables/useECharts.ts#L1-L95` 使用 `shallowRef` 持有实例、内置 `ResizeObserver`（150ms 防抖 + rAF）、零尺寸挂起与自愈、`ateng-light`/`ateng-dark` 主题热切换与全屏导出（`AtengECharts.vue`、`presets/index.ts` 导出 `trend`/`donut`/`funnel`/`gauge`/`radar`/`map`）；
   - `ateng-ui/packages/element-plus/src/index.ts#L50` 提供基础统计值组件 `AtengStatistic`，但无大屏专用数字翻牌器、告警滚动列表或大屏深色玻璃态视觉包裹组件。

2. **实时高频刷新精确缺口**：
   - `AtengECharts.vue#L40` 默认 `notMerge: true`：若大屏直接通过响应式 `:option="chartOption"` 接收后端每秒推流，会触发 ECharts **全量重绘与状态重置**（销毁过渡动画、`dataZoom` 缩放区间、图例开关与 Tooltip 悬浮态），必须强制改走 `notMerge: false, lazyUpdate: true` 或命令式 `setOption`；
   - 缺少内置实时时序滑窗缓冲器（RingBuffer / 固定 N 点推进 + rAF 合并 `setOption`）、大屏深色指挥中心主题（透明底色、荧光霓虹色板与科技感坐标轴 token）以及 ECharts 事件联动总线封装。

### 4.4 自研端 vs VBen 端依赖现状与 VBen“只读运行态”成本精算

1. **双端现状对比**：
   - **自研端（`ateng-solid-admin-web/package.json#L25-L34`）**：已装 `@atengk/core: ^1.1.1`、`@atengk/vue: ^1.1.1`、`@atengk/element-plus`，**尚未安装 `@atengk/grid-layout-vue`、`@atengk/echarts-vue` 与 `echarts`**。承载设计器 + 运行态须在 `ext-screen` 落位时补齐依赖。
   - **VBen 端（`ateng-solid-admin-web-vben/pnpm-workspace.yaml#L79,L99`、`apps/web-solid/package.json#L45`、`packages/effects/plugins/package.json#L24-L70`）**：
     - 已内置 **`echarts ^6.1.0`** 与 **`@vueuse/core ^15.0.0`**；
     - `@vben/plugins/echarts`（`packages/effects/plugins/src/echarts/use-echarts.ts#L35-L98`）已开箱提供 `EchartsUI` + `useEcharts`（自带 `isDark` 透明底、200ms 防抖 `useResizeObserver`、隐藏容器延时自愈，及 `updateData(opt, notMerge=false, lazyUpdate=true)` 增量刷新）；仅 `echarts.ts` 当前只注册了 `Bar`、`Line`、`Pie`、`Radar` 四类，缺 `Gauge`、`Funnel`、`Map`、`EffectScatter` 等（业务侧调用 `echarts.use([...])` 按需追加即可）；
     - 已具备 `solidSlotRegistry.getPublicRoutes()` 机制，可直接注册脱离侧边栏/顶栏的纯全屏运行态及免登录投屏页；
     - 未安装且**不需要安装** `gridstack`、`@atengk/grid-layout-vue`、`@atengk/core` 或 `@atengk/vue`。

2. **VBen 端实现“只读实时大屏运行态”精确成本评估**：
   - 因为 VBen 端不承载编辑设计器，使用后端同构的 `GridLayoutItem<T>[]`（`x, y, w, h`）即可用 **50–100 行纯 CSS Grid 容器**（`display: grid; grid-template-columns: repeat(columns, minmax(0, 1fr)); grid-column: span w; grid-row: y + 1 / span h;` + `ScaleBox` 等比外壳）100% 像素级还原同一份大屏配置，彻底省去 `gridstack` 运行时体积与事件开销；
   - 实时通信层可直接用 VBen 已有 `@vueuse/core` 的 `useWebSocket` 包装一层约 80 行的 `RealtimeMessage`（`event`/`data`/`ping`/`pong`/自动重订阅/rAF 批刷）适配器；
   - **总体工程量估算**：VBen 只读运行态（CSS Grid 只读渲染器 + `ScaleBox` + WS 适配 + 增量 ECharts 卡片适配器 + 投屏全屏路由）**仅需约 2–4 人日**，且与自研端保持零跨仓私有代码共享与 JSON 契约单源同构。

---

## 5. 三大底座（`ateng-boot` / `ateng-cloud` / `ateng-ui`）缺口清单

> 严格遵循“底层零业务定制（`ateng-boot`/`ateng-cloud`/`ateng-ui` 严禁写死 `ext-screen` 或 `ateng-solid` 专属约定）”与“先通用增强底座、不堆上层临时补丁”原则，区分“现有模块通用增强”与“建议新建底座模块/组件”。

### 5.1 现有模块通用增强

| 编号 | 所属底座与模块 | 优先级 | 现状源码锚点 | 通用能力缺口与建议增强设计 |
| :--- | :--- | :--- | :--- | :--- |
| **BOOT-1** | `ateng-boot-realtime` | **P0** | `AtengRealtimeAutoConfiguration.java#L145,L240-L247,L465`；`AtengHandshakeInterceptor.java#L98-L123` | **复合握手鉴权链与多令牌路由**：将单一 `RealtimeAuthHandshakeProvider` 演进为可排序的 `List<RealtimeAuthHandshakeProvider>` 链（或支持按请求路径/Token 前缀匹配的 `supports(request, token)` 接口），使同一服务实例可并存标准 `Sa-Token` 会话认证、短效一次性票据及外部受控临时令牌认证，且 `RealtimeAuthPayload` 补充 `authType` 与 `scopes`（只读范围）字段。 |
| **BOOT-2** | `ateng-boot-realtime` | **P0** | `SaTokenRealtimeAuthProvider.java#L100-L113`；`AtengHandshakeInterceptor.java#L76,L183-L192` | **超管切租户同步与子协议安全收敛**：① 允许 `SaTokenRealtimeAuthProvider` 通过可注入上下文或校验后属性读取目标租户，使超管切租户在 WS 握手期正确落库 `SessionKey`/`TENANT_ID_ATTR`；② 收敛 `handleSecWebSocketProtocol`，增加白名单/前缀提取回调（如协议子段剥离鉴权后**仅回显固定子协议名**而非原样回显 Token）。 |
| **BOOT-3** | `ateng-boot-realtime` | **P0** | `RealtimeGroupManager.java#L42-L53`；`RealtimeMessageDispatcher.java#L152-L184,L353-L377` | **内置群组订阅协议与订阅鉴权 SPI**：提供 `RealtimeGroupAuthProvider`（`canJoin(session, groupId)`）与可选开启的内置系统动作处理器（如 `$subscribe` / `$unsubscribe`）；同时补充 `RealtimeSession` 会话级权限/登录态查询辅助器，解决 WS 帧工作线程因无 Servlet Request 而无法直接做权限判定与租户核验的痛点。 |
| **BOOT-4** | `ateng-boot-realtime` | **P1** | `RealtimeTemplate.java#L1184-L1212`；`RealtimeSession.java#L181-L206`；`RedissonRealtimeClusterBroadcaster.java#L87-L88` | **推流预序列化、时间窗合流（Coalescing）与慢连接丢帧**：① 提供 `sendTextBatch` / 预序列化 `PreparedRealtimeMessage` 避免 1 传 N 次重复 `JsonUtil.toJsonString`；② 增加通用的键控微批合流调度器（按 `(groupId, coalesceKey)` 在可配置窗口如 `200ms–1000ms` 内保留最新值或打包数组批量推送 + 合并跨节点 `RTopic` 广播）；③ 提供对可丢弃高频实时消息的缓冲区超限静默降级策略。 |
| **BOOT-5** | `ateng-boot-realtime` + `ateng-boot-satoken` | **P0** | `AtengWebSocketConfigurer.java#L40-L50`；`AtengSaTokenInterceptor.java#L212-L270`；`TempTokenHelper.java#L32-L131` | **多 WS 端点注册与 WS 握手短票据原语**：① 支持 `RealtimeProperties.WebsocketProperties` 注册多组命名端点或路径映射（便于分离后台长连接与免登公开投屏端点）；② 在 `ateng-boot-satoken` 或 `ateng-boot-realtime` 提供基于 `TempTokenHelper`（`SaTempUtil`）的通用**一次性 WS 握手票据签发/核销服务**（TTL 15–30s，一次性 `deleteTempToken` 防重放，携带 `userId`/`loginType`/`switchedTenantId`）。 |
| **CLOUD-1** | `ateng-cloud-gateway` | **P0** | `GatewayQuerySanitizer.java#L53-L66`；`SaTokenGatewayFilter.java#L100-L164` | **WS 握手票据还原、Query 脱敏与超管切租户透传**：① `GatewayQuerySanitizer.DEFAULT_MASK_KEYS` 补充 `satoken`、`satoken-admin`、`ticket`、`ws_ticket` 等，杜绝日志明文泄露；② 在 `SaTokenGatewayFilter`（或前置 WS Filter）支持当检测到 `Upgrade: websocket` 且携带短效一次性票据 Query 时，直接核销 Redis 票据并还原身份与切换后的 `X-Tenant-Id`、`X-User-Id`、`Same-Token`，彻底消灭 URL 暴露长效 `satoken-admin` 及超管切租户失效问题；可选补充从 `Sec-WebSocket-Protocol` 受控提取 Bearer Token 的开关。 |
| **CLOUD-2** | `ateng-cloud-gateway` | **P0** | `GatewayCryptoFilter.java#L135,L221-L236,L594-L613` | **`Upgrade: websocket` 加密过滤器短路放行**：在 `GatewayCryptoFilter` 入口及 `isExplicitStreamingAccept` 中显式识别 `Upgrade: websocket`（大小写不敏感）并短路跳过请求解密校验与响应包装，避免开启全局加密或 `REQUEST_SESSION_KEY` 模式时误杀 WS 握手返回 `400`。 |
| **CLOUD-3** | `ateng-cloud-gateway` | **P1** | `AtengGatewayEnvironmentPostProcessor.java#L47-L54`；`AtengGatewayProperties.java` | **网关 WS 帧负载与超时配置暴露**：在 `AtengGatewayProperties` 暴露 `spring.cloud.gateway.httpclient.websocket.max-frame-payload-length`（如默认支持调优至 `256KB`–`1MB` 以匹配大屏快照帧）、`proxy-ping` 等配置提示与校验，避免仅默认 64KB 导致大屏初始帧被网关强制断开。 |
| **UI-1** | `@atengk/core` & `@atengk/vue` | **P0** | `packages/core/src/websocket/client.ts#L542-L645`；`packages/vue/src/websocket/useWebSocket.ts#L59-L143` | **协议事件字段适配、重连重订阅与抖动退避**：① 支持可配置事件分发字段（`eventField: 'event' | 'type'` 或兼容提取 `record.event ?? record.type`），对齐 `RealtimeMessage`；② 增加带随机抖动的指数退避（Jittered Backoff）；③ 增加受管频道/群组订阅表 `joinGroup`/`leaveGroup`，在每次重连 `open` 时自动按队列重发订阅动作；④ 修复 `useWebSocket` 从 `useAtengConfig()` 注入 `authManager`/`tenantManager` 并在 `scopeDispose` 正确销毁监听器，新增客户端节流 / `requestAnimationFrame` 合流选项。 |
| **UI-2** | `@atengk/grid-layout-vue` | **P0** | `AtengGridLayout.vue#L122-L156,L365-L498` | **外部布局同步与缩放坐标系修正**：补充 `watch(() => props.layout, ...)` 支持异步模板/快照热加载并同步 `GridStack` 实例；增加 `scaleRatio`（缩放比例）属性以修正包在缩放画布内拖拽与 `ResizeObserver` 测量时的鼠标坐标偏差。 |
| **UI-3** | `@atengk/echarts-vue` | **P1** | `AtengECharts.vue#L40`；`useECharts.ts#L1-L95` | **高频实时增量刷新模式与流式缓冲原语**：提供 `realtime` / 增量合并配置预设（默认或按需 `notMerge: false, lazyUpdate: true`）、时序数据定长滑窗推流函数 `appendSeriesData`（内部用 rAF 批刷）与大屏深色指挥中心透明背景内置主题 `ateng-screen-dark`。 |

### 5.2 建议新建底座模块 / 组件

经核查后端与前端现有模块边界：
- **后端（`ateng-boot` / `ateng-cloud`）不建议新建独立模块**：所有缺失能力均属于 `ateng-boot-realtime`（复合鉴权、群组鉴权、推流合流、多端点）、`ateng-boot-satoken`（短效票据复用）与 `ateng-cloud-gateway`（WS 票据核销、`Upgrade` 绕行、`Query` 脱敏）的固有通用职责，强行拆新模块反而割裂自动装配并增加版本依赖复杂度。
- **前端（`ateng-ui`）建议新建 2 个轻量通用组件 / 导出能力（不另建新 npm 包，合入现有包即可）**：
  1. **`@atengk/grid-layout-vue` 新增 `AtengScaleBox`（固定比例大屏等比缩放容器组件）**：支持设置基准设计分辨率（如 `1920x1080`）、缩放模式（`fit` 等比留白、`width` 宽适应滚屏、`fill` 铺满）、居中对齐与实时向外提供当前 `scale` 值（通过 Provide/Inject 与 `AtengGridLayout` 联动修正拖拽步长）。
  2. **`@atengk/grid-layout-vue` 新增 `AtengGridReadonlyRenderer`（零 GridStack 依赖只读网格渲染器，或通过子路径 `@atengk/grid-layout-vue/readonly` 导出）**：消费完全相同的 `GridLayoutItem<T>[]` JSON，内部仅使用原生 CSS Grid 渲染只读布局，避免生产大屏运行态与轻量展示端加载 `gridstack` 库。

---

## 6. 留待下游 Grilling 拍板的关键决策点

以下决策涉及跨端协议、安全红线与资源边界，建议在进入 Spec / Ticket 拆解前通过 `/grill-me` 一次性拍板：

1. **决策 D1：浏览器 WS 建连鉴权采用“一次性短票据交换”还是“同源 Cookie + 子协议”？**
   - *选项 A（推荐）*：HTTP `POST /admin/realtime/ws-ticket`（走常规 `satoken-admin` Header 与 `X-Tenant-Id` 校验）换取 15s 有效、一次性消费的 `?ticket=...`，网关核销票据后注入 `X-User-Id`、`X-Tenant-Id`、`Same-Token` 并透传。彻底杜绝 URL 泄露 24h `satoken-admin`，天然兼容超管切租户与跨站部署。
   - *选项 B*：依赖同源 Cookie 携带 `satoken-admin` 或固定用 `Sec-WebSocket-Protocol` 传令牌（需改造 `AtengHandshakeInterceptor` 严禁回显 Token 且要求 `Sa-Token` 开启 Cookie 或网关解析子协议，跨子域受限且超管切租户仍缺载体）。
2. **决策 D2：免登录受控投屏的安全边界与生命周期模型如何收敛？**
   - 投屏链接需要绑定哪类凭据：仅带签名与失效时间的分享令牌 `shareToken`（可配查看口令校验），其对应大屏的指标刷新数据是否严格锁定为**创建该分享时锁定的单租户 + 该大屏已发布绑定白名单指标集合**（只读、禁切换指标参数/禁止加入未授权 `groupId`）？
   - 投屏连接在后端归属到 `ateng-boot-realtime` 的单独公开 WS 端点（如 `/public/ext/screen/ws`，网关白名单放行、仅由 `ScreenShareTokenProvider` 验签）还是复用主端点通过前缀区分？
3. **决策 D3：超管切换租户（`X-Tenant-Id`）时，已连接的实时大屏 WS 是“重连切流”还是“动作指令切流”？**
   - 当平台超管在后台切换顶部租户上下文后，设计器/运行态是否强制断开当前 WS 并用新 `X-Tenant-Id` 重新申请短票据建连（推荐，会话态 `SessionKey` 与 `TENANT_ID_ATTR` 天然单租户不可变，防止跨租户残余订阅泄漏）？
4. **决策 D4：大屏画布坐标模型采用“固定分辨率等比缩放（`1920x1080` + `ScaleBox`）”还是“响应式流式栅格（随视口重排）”？**
   - 若自研端设计器与 VBen 端运行态必须**像素级所见即所得一致**（典型监控大屏、拼接屏/TV 投屏需求），应锁定“固定设计画布 + `ScaleBox` 等比缩放 + 内部固定 24 列栅格”；若偏向后台运营驾驶舱（随浏览器窗口伸缩重排），则用纯流式栅格。亦可允许大屏元数据二选一但须明确首期 P0 主模式。
5. **决策 D5：指标推流节流合流归属“底座通用原语”还是“首期先由 `ext-screen` 调度合并 + 底座先做预序列化”？**
   - **工期与依赖权衡**：`ateng-boot-realtime` 增强需跨仓发版/联调（`dev` 允许 `-SNAPSHOT`，`main` 须锁版）。需拍板 P0 期哪些必须先入 `ateng-boot`/`ateng-cloud`/`ateng-ui` 底座（如 `BOOT-1/2/3/5`、`CLOUD-1/2`、`UI-1/2`），哪些可作为 `P1` 随 `ext-screen` 首版并进或暂由 `ext-screen` 指标采集聚合层按 1s 合并后再调用底座广播。
6. **决策 D6：`ext-notice`（SSE）与 `ext-screen`（WS）的开关及裁剪解耦粒度**
   - 是否确认把 `ateng-boot-realtime` 正式从 `ext-notice` 剥离为共享可选基础设施：即两模块任一启用或裁剪保留时均保留 `ateng-boot-realtime`，仅当两模块均未启用（或双双被裁剪）时才剥离实时底座依赖与配置？以及对应同步改造 `CloudSystemExtNoticeAssemblyIntegrationTest` 与 `CloudGatewayExtNoticeContractTest` 的范围确认。
