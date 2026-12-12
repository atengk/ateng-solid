# 第二阶段 Wave 3 详细实施规格 — Spec 8C：实时数据大屏 (`ext-screen`) 与共享实时底座解耦及引用计数裁剪

> **文档状态**：`已定稿 · B54/B57 (ateng-boot 1.2.2-SNAPSHOT)、C14/C16 (ateng-cloud 1.1.2-SNAPSHOT) 与 U26~U28 (ateng-ui yalc) 均已在三底座 dev 闭环并刷新本地联调环境，可按 T1 ~ T7 依次推进实现（合入 main 前仍须锁回底座正式版）`（依据 [`AGENTS.md`](../../AGENTS.md) 重型任务门禁）。
>
> **上游蓝图与决策真源**：[Wave 3 (P0) 总蓝图](./phase2-wave3-p0-extensions-blueprint.md) · [P0-3 实时大屏三底座调研](./_research/phase2-wave3-p0-screen-realtime-foundations.md) · [Spec 8B 对照范式](./phase2-wave3-spec8b-open-platform.md) · [`ADR-0005`](../adr/0005-kernel-plus-pluggable-extensions.md) · [`ADR-0008`（引用计数裁剪演进）](../adr/0008-scaffold-customization-and-agent-handoff.md) · [`ADR-0010`（双轨管理端架构）](../adr/0010-dual-admin-web-vben-architecture.md) · [`ADR-0018`（实时大屏与共享实时底座解耦决策）](../../ateng-solid-server/docs/adr/0018-ext-screen-and-shared-realtime-architecture.md) · [`ext-notice` 上下文边界](../../ateng-solid-server/ateng-solid-ext-notice/CONTEXT.md) · [`contracts.md`](../agents/contracts.md) · [`foundation-enhancements-checklist.md`](./foundation-enhancements-checklist.md)
>
> **关联路线图与上游底座单**：Spec 主工单 [`atengk/ateng-solid#213`](https://github.com/atengk/ateng-solid/issues/213) · 总路线图 [`atengk/ateng-solid#190`](https://github.com/atengk/ateng-solid/issues/190) · Wave 3 收口单 [`atengk/ateng-solid#198`](https://github.com/atengk/ateng-solid/issues/198) · 底座 [`B54` (`atengk/ateng-boot#1221`)](https://github.com/atengk/ateng-boot/issues/1221)、[`B57` (`#1224`)](https://github.com/atengk/ateng-boot/issues/1224) · 网关 [`C14` (`atengk/ateng-cloud#215`)](https://github.com/atengk/ateng-cloud/issues/215)、[`C16` (`#217`)](https://github.com/atengk/ateng-cloud/issues/217) · 前端底座 [`U26` (`atengk/ateng-ui#397`)](https://github.com/atengk/ateng-ui/issues/397)、[`U27` (`#398`)](https://github.com/atengk/ateng-ui/issues/398)、[`U28` (`#399`)](https://github.com/atengk/ateng-ui/issues/399)

---

## 1. 范围收敛、模块边界与明确非目标

### 1.1 本期交付范围（Spec 8C）

1. **共享内核与安全守卫最小增量深接缝**：
   - **`ateng-solid-common`**：在 `io.github.atengk.solid.common.spi.screen` 新增零 DB 轻量强类型契约：`ScreenCardType`（6 类卡片）、`MetricDataShape`（5 种数据形态）、`MetricParamType`、`MetricParamDefinition`、`ScreenMetricDefinition`、5 种规范数据载荷（`KpiMetricData`、`TimeSeriesMetricData`、`CategoryProportionMetricData`、`GaugeMetricData`、`RankMetricData`）、`ScreenMetricPayload`、`SolidMetricDataProvider` SPI、`ScreenMetricPublisher` SPI 及默认 `@ConditionalOnMissingBean` `NoopScreenMetricPublisher`；
   - **安全与审计增量**：`SolidSecurityWebMvcConfigurer` 排除 `/admin/ext/screen/ws`；`bootstrap`/`cloud-system`/`deploy/nacos/ateng-solid-cloud-system.yaml` 的 `operate-log.default-exclude-params` 追加 `passcode`、`shareToken`、`shareAccessToken`；`ArchitectureGuardTest` 增补 `/public/ext/screen/**` 必标 `@Anonymous` 守卫（维持规则 13 零削弱）。
2. **`ateng-boot-realtime` 从 `ext-notice` 解耦与四态共存**：
   - 将 `ateng-boot-realtime` 从 `ateng-solid-ext-notice` 独占依赖上收为 `bootstrap` 与 `cloud-system` 共享基础设施（`EXT:REALTIME_SHARED_DEP` / `EXT:REALTIME_SHARED_CFG`），在 `ext-notice` 与 `ext-screen` POM 中标为 `<optional>true</optional>`；
   - 由 `ExtNoticeEnvironmentPostProcessor` 与 `ExtScreenEnvironmentPostProcessor` 各自独立幂等执行布尔 OR 推导 `ateng.boot.realtime.{enabled,sse.enabled,websocket.enabled}`（零人工总开关）；
   - 加固 `SseNoticeChannelSender` 联合判定 `sse.enabled=true`（或 `AtengSseController` Bean），并同步改造 `ext-notice` 写死 `websocket.enabled == false` 的旧契约测试。
3. **官方可插拔扩展 `ateng-solid-ext-screen`（单模块双向同源双装配）**：
   - 同时挂载至 `bootstrap` 与 **`ateng-solid-cloud-system`**（零 `cloud-auth` 切片、零新增 Dubbo Facade），独占错误码段 **`117000 ~ 117999`**（实际使用 `117001 ~ 117020`）；
   - 独立双库 Flyway（`ExtensionFlywayConventions`：`ext_screen`，历史表 `flyway_schema_history_ext_screen`，顺位 `order = 160`）维护 2 表：**`ext_screen`**（物理双列分离 `draft_schema_json` 与 `published_schema_json`）、**`ext_screen_share`**（仅存 SHA-256 `token_hash` 与加盐 `passcode_hash`），并在 `2000 基础配置` 下幂等写入菜单与权限种子 **`56000 ~ 56007`**（`platform_only = 0`）；
   - 依托 `B57` 实现双 WS 端点隔离（后台 `/admin/ext/screen/ws` 锁 `ws_ticket`，免登投屏 `/public/ext/screen/ws` 锁 `share_ticket` + `readOnly=true` + `maxConnectionsPerUser=0`）、统一 `meta -> unlock` 两步投屏解锁、`share:{shareId}` 全集群瞬断、屏幕级群组订阅（`RealtimeGroupAuthProvider` Fail-Closed）、`1s` 无人零空转跨屏去重单点采样 + `3s` 单指标隔离超时 + `300ms` `LATEST_ONLY` 合流推流、4 个内置无副作用演示指标与 1 套 `1920x1080` 开箱预设模板。
4. **Cloud 网关三路由、边缘代理、引用计数裁剪与双轨前端**：
   - 网关声明 `solid-ext-screen-ws`（`order: -10`）、`solid-ext-screen-public`（`order: -10`）与 `solid-ext-screen`（`order: 0`），将 `/admin/ext/screen/ws` 与 `/public/ext/screen/**` 纳入 `[C14]` `anonymous-only-paths`（**网关保持 `ws-ticket.enabled: false`**），配置 `ateng.cloud.gateway.websocket.max-frame-payload-length: 512KB`；
   - 双轨 Docker Nginx `default.conf.template` 与 `vite.config.ts` 新增 `EXT:SCREEN_PROXY` 围栏放行 WS `Upgrade`/`Connection` 与 `/public/ext/screen`；
   - 升级 `scripts/customize/extensions-manifest.mjs` 与 `guards.mjs` 为 **`SHARED_FOUNDATION_ASSETS` 引用计数裁剪模型**（纳管 `realtime` 归属 `['notice', 'screen']`，并预留 `Spec 8D`）；
   - 自研端 `admin-web`（补 `meta.noLayout: true` + `U26~U28` 落地设计器/运行态/投屏页）与 VBen 端 `admin-web-vben`（严守 `ADR-0010` 零 `@atengk/*`/`gridstack` 落地列表管理 + JSON 导入导出 + 同公式 CSS Grid 只读运行态/投屏页）。

### 1.2 明确非目标（Out of Scope）

1. **严禁任意裸 SQL、SpEL 表达式或任意远程抓取 URL**：所有大屏指标必须来自服务端静态注册的白名单 `SolidMetricDataProvider` Bean；
2. **严禁在 `ScreenSchema` 中透传裸 ECharts `option` JSON 或 JS 回调函数字符串**：仅允许白名单强类型 `visualConfig` 选项；
3. **不塞入 JVM/Redis/OS 运维监控大盘**：首期仅提供 4 个零副作用通用业务演示指标，行业业务指标由二开 `biz-*` 实现 `SolidMetricDataProvider` 扩展接入；
4. **VBen 端严禁引入 `@atengk/*`、`gridstack` 与编排设计器**：仅承载列表管理（含模板套用、JSON 导入导出与分享治理）与像素同构的只读运行态和公开投屏页；
5. **网关不开启 `ws-ticket.enabled`、后端不提供分享链接二次明文查看接口**：短票据统一由下游 `ateng-boot-realtime` 消费 `rtkt_`，完整分享 URL 仅创建时一次性展示；
6. **严禁直接改动外部三底座仓库源码**：`ateng-boot`、`ateng-cloud`、`ateng-ui` 源码在本次 `Spec 8C` 实施过程中维持只读红线。

---

## 2. 共享内核与安全守卫最小增量深接缝

### 2.1 `ateng-solid-common` 大屏指标 SPI 契约

在 `io.github.atengk.solid.common.spi.screen` 新增以下零 DB 轻量契约与默认空实现（全部 DTO/Record/Command 均实现 `Serializable`）：

1. **卡片类型、指标数据形态与参数 Schema**：
   ```java
   package io.github.atengk.solid.common.spi.screen;

   /**
    * 大屏标准卡片视觉形态枚举（6 类）。
    */
   public enum ScreenCardType {
       KPI, LINE, BAR, PIE, GAUGE, RANK
   }

   /**
    * 指标数据规范结构形态枚举（5 种，严格映射 6 类卡片）。
    */
   public enum MetricDataShape {
       KPI,
       TIME_SERIES,
       CATEGORY_PROPORTION,
       GAUGE,
       RANK
   }

   /**
    * 指标白名单参数类型枚举。
    */
   public enum MetricParamType {
       STRING, INTEGER, DECIMAL, BOOLEAN, ENUM
   }

   public record MetricParamDefinition(
           String name,
           String label,
           MetricParamType type,
           boolean required,
           Object defaultValue,
           List<String> enumValues,
           String description
   ) implements Serializable {}

   public record ScreenMetricDefinition(
           String metricCode,
           String name,
           String group,
           String description,
           MetricDataShape dataShape,
           Set<ScreenCardType> supportedCardTypes,
           int minIntervalSeconds,
           List<MetricParamDefinition> params
   ) implements Serializable {}
   ```
   > **约束不变量**：`ScreenMetricDefinition.minIntervalSeconds` 必须 `>= 1`；注册聚合时发现重复 `metricCode` 启动期 Fail-Fast 抛 `IllegalStateException`。

2. **5 种规范强类型数据载体（全部实现 `Serializable`）**：
   ```java
   package io.github.atengk.solid.common.spi.screen;

   /** KPI 数字指标（服务 kpi 卡片） */
   public record KpiMetricData(
           BigDecimal value,
           String unit,
           String trend,
           BigDecimal delta,
           BigDecimal target,
           String subtitle
   ) implements Serializable {}

   /** 时序折线/柱状指标（服务 line / bar 卡片） */
   public record TimeSeriesMetricData(
           List<String> categories,
           List<SeriesItem> series,
           String unit
   ) implements Serializable {
       public record SeriesItem(String name, List<BigDecimal> values) implements Serializable {}
   }

   /** 分类占比指标（服务 pie / bar 卡片） */
   public record CategoryProportionMetricData(
           List<ProportionItem> items,
           String unit
   ) implements Serializable {
       public record ProportionItem(String name, BigDecimal value) implements Serializable {}
   }

   /** 仪表盘进度指标（服务 gauge 卡片） */
   public record GaugeMetricData(
           BigDecimal value,
           BigDecimal min,
           BigDecimal max,
           String unit
   ) implements Serializable {}

   /** 排行榜指标（服务 rank 卡片） */
   public record RankMetricData(
           List<RankItem> items,
           String unit
   ) implements Serializable {
       public record RankItem(String label, BigDecimal value, String unit, String extra) implements Serializable {}
   }

   /** 大屏指标采样或业务主动推流统一输出载荷 */
   public record ScreenMetricPayload(
           String metricCode,
           MetricDataShape dataShape,
           Object data,
           String sampledAt
   ) implements Serializable {}
   ```

3. **指标提供者与事件推流 SPI（`SolidMetricDataProvider`、`ScreenMetricPublisher` & `Noop`）**：
   ```java
   package io.github.atengk.solid.common.spi.screen;

   /**
    * 白名单大屏指标数据提供者 SPI（业务或二开模块实现并注册为 Spring Bean）。
    */
   public interface SolidMetricDataProvider {

       /** 声明本提供者托管的白名单指标定义集合 */
       List<ScreenMetricDefinition> getDefinitions();

       /**
        * 按权威工作租户与白名单清洗后的参数执行单次指标采样。
        *
        * @param tenantId   权威租户ID（普通租户固定为所属租户，平台应用默认0）
        * @param metricCode 指标编码
        * @param params     经 Schema 清洗校验后的不可变参数映射
        * @return 规范指标载荷
        */
       ScreenMetricPayload query(Long tenantId, String metricCode, Map<String, Object> params);
   }

   /**
    * 大屏事件驱动指标推流门面（扩展关闭或裁剪时默认装配 Noop 空实现）。
    */
   public interface ScreenMetricPublisher {

       /** 向指定租户下引用了该 metricCode 的在线大屏群组推流（事务内自动挂接 afterCommit） */
       void publish(Long tenantId, String metricCode, Map<String, Object> params, Object data);

       /** 全字段精确载荷推流 */
       void publish(Long tenantId, String metricCode, Map<String, Object> params, ScreenMetricPayload payload);
   }
   ```
   - 在 `ateng-solid-common` 新增（或复用公共兜底配置类）`ScreenCommonAutoConfiguration`（注册于 `META-INF/spring/org.springframework.boot.autoconfigure.AutoConfiguration.imports`），以 `@ConditionalOnMissingBean(ScreenMetricPublisher.class)` 注册 `NoopScreenMetricPublisher`，保障关闭或裁剪 `ext-screen` 时业务侧零空指针。

### 2.2 拦截器排除、操作日志脱敏与 ArchUnit 守卫增量

1. **Sa-Token 动态白名单 & `TenantAvailabilityInterceptor`**：
   - `ExtScreenAutoConfiguration`（仅启用态）注册 `SaTokenWhitelistProvider` Bean（`screenSaTokenWhitelistProvider`），动态追加 **`/admin/ext/screen/ws`** 与 **`/public/ext/screen/**`** 至 `AtengSaTokenInterceptor`（**严禁在 YAML 覆写 `ateng.boot.satoken.white-list`**，防止丢弃底座默认的 `/actuator/**`、`/v3/api-docs/**` 等路径）；
   - [`SolidSecurityWebMvcConfigurer`](../../ateng-solid-server/ateng-solid-security/src/main/java/io/github/atengk/solid/security/SolidSecurityWebMvcConfigurer.java) 在 `.excludePathPatterns(...)` 追加 **`"/admin/ext/screen/ws"`**（位于 `// === EXT:SCREEN_CFG:START ===` ... `// === EXT:SCREEN_CFG:END ===` 内），避免尚未核销 `rtkt_` 票据的 WS 握手请求被 `TenantAvailabilityInterceptor` 误判。
2. **`operate-log.default-exclude-params`**：在 `bootstrap`、`cloud-system` 与 `deploy/nacos/ateng-solid-cloud-system.yaml` 同步追加 **`passcode`**、**`shareToken`**、**`shareAccessToken`**。
3. **`ArchitectureGuardTest` 增补守卫**：
   - 维持规则 13 零削弱（`/public/ext/screen/**` 控制器方法必须标注 `@Anonymous`）；
   - 增补规则校验所有路径前缀含 `/public/ext/screen` 的控制器映射方法必含 `@Anonymous`（严禁裸开或误标内部权限）。

---

## 3. `ateng-boot-realtime` 解耦与 `ext-notice` / `ext-screen` 四态共存设计

### 3.1 Maven 依赖上收与共享围栏拆分

1. **扩展模块改为可选编译依赖**：
   - 在 `ateng-solid-ext-notice/pom.xml` 与新建 `ateng-solid-ext-screen/pom.xml` 中，均将 `io.github.atengk:ateng-boot-realtime` 声明为 `<optional>true</optional>`；
   - 在 `ateng-solid-bootstrap/pom.xml` 与 `ateng-solid-cloud/ateng-solid-cloud-system/pom.xml` 中，新增共享实时基础设施围栏块：
     ```xml
     <!-- === EXT:REALTIME_SHARED_DEP:START === -->
     <dependency>
         <groupId>io.github.atengk</groupId>
         <artifactId>ateng-boot-realtime</artifactId>
     </dependency>
     <!-- === EXT:REALTIME_SHARED_DEP:END === -->
     ```

### 3.2 YAML 围栏拆分与双扩展幂等布尔 OR 推导

1. **拆分公共与专属配置围栏**：在 `bootstrap`（`application.yml`、`application-local.example.yml`）、`cloud-system`（`application.yml`、`application-local.example.yml`）、`application-cloud-local.example.yml` 与 `deploy/nacos/ateng-solid-cloud-system.yaml` 中：
   - 公共 `ateng.boot.realtime.{cluster-mode,cors,auth,heartbeat,coalesce}` 移入 `# === EXT:REALTIME_SHARED_CFG:START/END ===`（其中 `ateng.boot.realtime.enabled` 默认 `false`、`sse.enabled` 默认 `false`、`websocket.enabled` 默认 `false`、`cors.allowed-origins: []`、`auth.login-type: admin`、`auth.token-name: satoken-admin`、`auth.allow-anonymous: false`、`heartbeat.interval: 25s`、`coalesce.window: 300ms`）；
   - `EXT:NOTICE_CFG` 仅保留 `ateng.boot.realtime.sse.path: /admin/ext/notice/stream`、`ateng.boot.realtime.sse.default-timeout: 30m` 与 `ateng.solid.ext.notice.*`；
   - `EXT:SCREEN_CFG` 仅保留 `ateng.boot.realtime.websocket.*`（路径 `/admin/ext/screen/ws`、`endpoints.screen-public`、大帧 `512KB`、溢出策略 `DROP_OLDEST_DROPPABLE`、`group.*`）与 `ateng.solid.ext.screen.*`。
2. **双扩展各自独立幂等 `EnvironmentPostProcessor`（零多余总开关）**：
   - 在 `ext-notice`（`ExtNoticeEnvironmentPostProcessor`）与 `ext-screen`（`ExtScreenEnvironmentPostProcessor`）各自实现 `EnvironmentPostProcessor`（`ORDER = Ordered.LOWEST_PRECEDENCE - 20`，均**仅读取纯字符串属性键、零 `ateng-boot-realtime` 类编译硬依赖**，并写入共享属性源名称 `"atengSolidSharedRealtimeDefaults"`）；
   - 每次执行均先从 `MutablePropertySources` 移除旧 `"atengSolidSharedRealtimeDefaults"` 再幂等重算后调用 `addLast(...)`：
     - `sseEffective = isTrue(environment, "ateng.solid.ext.notice.enabled") && isTrue(environment, "ateng.solid.ext.notice.realtime-enabled")`
     - `wsEffective = isTrue(environment, "ateng.solid.ext.screen.enabled") && isTrue(environment, "ateng.solid.ext.screen.realtime-enabled")`
     - `realtimeEffective = sseEffective || wsEffective`
     - 写入 `{ "ateng.boot.realtime.enabled": realtimeEffective, "ateng.boot.realtime.sse.enabled": sseEffective, "ateng.boot.realtime.websocket.enabled": wsEffective }`。
   - **四态真值表（100% 自动收敛）**：

| 运行态模式 | `notice` + `notice.realtime` | `screen` + `screen.realtime` | `realtime.enabled` | `sse.enabled` | `websocket.enabled` | 装配表现 |
| :--- | :---: | :---: | :---: | :---: | :---: | :--- |
| **全关 / 双裁** | `false` | `false` | `false` | `false` | `false` | 0 `AtengSseController`、0 `AtengWebSocketHandler`、0 定时巡检与 `RTopic` |
| **单开 SSE** | `true + true` | 任意含 `false` | `true` | `true` | `false` | 仅挂载 `/admin/ext/notice/stream`（受 `ExtNoticeSseGuardInterceptor` 守卫） |
| **单开 WS** | 任意含 `false` | `true + true` | `true` | `false` | `true` | 仅挂载 `/admin/ext/screen/ws` + `/public/ext/screen/ws`；零 `AtengSseController` |
| **双开共存** | `true + true` | `true + true` | `true` | `true` | `true` | 共用 `RealtimeSessionManager` + `RedissonRealtimeClusterBroadcaster`，互不干扰 |

### 3.3 `ext-notice` 存量代码与契约测试最小适配

1. **`SseNoticeChannelSender` 联合条件加固**：在 `ExtNoticeAutoConfiguration.SseChannelConfiguration` 中，将 `sseNoticeChannelSender` 的启用条件收紧为同时要求 `ateng.boot.realtime.enabled=true`、`ateng.boot.realtime.sse.enabled=true` 且容器中存在 `AtengSseController`（`@ConditionalOnBean(AtengSseController.class)` 或联合 `@ConditionalOnProperty`），彻底消除当 `ext-screen` 开启 `realtime.enabled=true` 而 `notice.realtime-enabled=false` 时误发 SSE 的隐患。
2. **多端点租户解析器零冲突确认**：保留 [`ExtNoticeRealtimeTenantAutoConfiguration`](../../ateng-solid-server/ateng-solid-ext-notice/src/main/java/io/github/atengk/solid/ext/notice/autoconfigure/ExtNoticeRealtimeTenantAutoConfiguration.java)（仅当请求命中 `/admin/ext/notice/stream` 时强锁 `originTenantId`，其余路径自动委托给底座 `DefaultRealtimeTenantResolver`，且 `ext-screen` 走 `RealtimeHandshakeTicketAuthProvider` 直接读取票据中绑定的权威 `tenantId`）。
3. **重构既有强耦合测试断言**：更新 [`CloudSystemExtNoticeAssemblyIntegrationTest`](../../ateng-solid-server/ateng-solid-cloud/ateng-solid-cloud-system/src/test/java/io/github/atengk/solid/cloud/system/CloudSystemExtNoticeAssemblyIntegrationTest.java)、[`CloudGatewayExtNoticeContractTest`](../../ateng-solid-server/ateng-solid-cloud/ateng-solid-cloud-gateway/src/test/java/io/github/atengk/solid/cloud/gateway/CloudGatewayExtNoticeContractTest.java) 与 `ExtNoticeInboxAndSseIntegrationTest`：移除对 `ateng.boot.realtime.enabled == "${SOLID_EXT_NOTICE_REALTIME_ENABLED:false}"` 及 `ateng.boot.realtime.websocket.enabled == false` 的写死断言，改为验证解耦后的共享围栏与双扩展示意 OR 推导契约。

---

## 4. `ateng-solid-ext-screen` 后端详细设计

### 4.1 模块坐标、依赖边界与 `SolidExtensionDescriptor`

| 维度 | 规范约定 |
| :--- | :--- |
| **Maven 模块与根包** | `ateng-solid-ext-screen` · `io.github.atengk.solid.ext.screen..` |
| **装配宿主** | 单体：`ateng-solid-bootstrap` · Cloud：**`ateng-solid-cloud-system`**（零 `cloud-auth` 切片、零新增 Dubbo Facade） |
| **允许向内依赖** | `ateng-solid-common`、`ateng-solid-system-api`（`RemoteTenantService`）、`ateng-boot-web`、`ateng-boot-mybatis-plus`、`ateng-boot-flyway`、`ateng-boot-satoken`（`@Anonymous` / `@SaCheck*` / `SaTokenWhitelistProvider` / `LoginHelper`）、`ateng-boot-realtime`（`<optional>true</optional>`）、`ateng-boot-redis`（`optional`） |
| **禁止依赖** | `ateng-solid-system`、`ateng-solid-auth`、`ateng-solid-security`、`ateng-solid-bootstrap`、`ateng-cloud-*`、Dubbo、`Sentinel`（受 `ArchitectureGuardTest` 规则 16/18 强制守护） |
| **`SolidExtensionDescriptor`** | 仅在 `ateng.solid.ext.screen.enabled=true` 时注册 Bean：<br>- `getExtensionId()`：`"screen"`<br>- `exposeBeforeLogin()`：`false`（登录前零暴露）<br>- `isMonolithOnlyForFrontend()`：`false`<br>- **`isTenantPackageGated()`：`true`**（受多租户套餐菜单权限管控） |

---

### 4.2 双库 Flyway DDL（MySQL 8.x & PostgreSQL 15+/18）与 `56000 ~ 56007` 种子

#### 4.2.1 `FlywayModuleRegistration` 与实体映射规则

- **Flyway 注册**（`ExtScreenAutoConfiguration`，受 `@ConditionalOnProperty(prefix = "ateng.solid.ext.screen", name = "enabled", havingValue = "true")` 守卫）：
  - `moduleName`: `ExtensionFlywayConventions.moduleName("screen")`（`ext_screen`）
  - `locations`: `ExtensionFlywayConventions.migrationLocation("screen")`（`classpath:db/migration/ext_screen/{vendor}`）
  - `table`: `ExtensionFlywayConventions.historyTableName("screen")`（`flyway_schema_history_ext_screen`，底座自动免租户）
  - `baselineOnMigrate(true)`、`baselineVersion("0")`、`order = ExtensionFlywayConventions.DEFAULT_MODULE_ORDER + 60`（`160`）
- **Entity 基类与字段约束**：
  - `ExtScreen extends BaseFullEntity implements TenantAware<Long>`（含 `version` 乐观锁、`deleted` 软删、`status` 映射 `String` 枚举 `DRAFT` / `PUBLISHED` / `OFFLINE`）；
  - `ExtScreenShare extends BaseLogicEntity implements TenantAware<Long>`（`@ToString(callSuper = true, exclude = {"tokenHash", "passcodeHash"})`；`passcodeRequired` / `revoked` 为 `TINYINT`/`SMALLINT` 在 Entity 中映射 `Integer` `0`/`1`，DTO/VO 映射 `Boolean`）；
  - **2 张表全部受行级多租户插件隔离，严禁注册至 `TenantIgnoreTableProvider`**；公开投屏反查 `token_hash` 与后台定时扫描使用 `TenantContextHolder.runWithoutTenant(...)` 受控执行，解析出 `tenantId` 后立即回锁 `TenantContextHolder.runWithTenant(...)` 并校验 `RemoteTenantService#isTenantAvailable`。

#### 4.2.2 MySQL 8.x (`classpath:db/migration/ext_screen/mysql/V1.0.0__ext_screen_init.sql`)

```sql
CREATE TABLE IF NOT EXISTS ext_screen (
    id                    BIGINT        NOT NULL COMMENT '主键ID（雪花ID）',
    tenant_id             BIGINT        NOT NULL DEFAULT 0 COMMENT '所属租户ID（0为平台默认租户）',
    screen_name           VARCHAR(120)  NOT NULL COMMENT '大屏名称',
    screen_code           VARCHAR(64)   NOT NULL COMMENT '大屏编码（租户内唯一）',
    description           VARCHAR(500)  NULL COMMENT '大屏描述',
    status                VARCHAR(32)   NOT NULL DEFAULT 'DRAFT' COMMENT '生命周期状态（DRAFT草稿 / PUBLISHED已发布 / OFFLINE已下线）',
    canvas_width          INT           NOT NULL DEFAULT 1920 COMMENT '基准设计宽度（px）',
    canvas_height         INT           NOT NULL DEFAULT 1080 COMMENT '基准设计高度（px）',
    theme_code            VARCHAR(64)   NOT NULL DEFAULT 'ateng-screen-dark' COMMENT '画布主题标识',
    draft_schema_json     MEDIUMTEXT    NOT NULL COMMENT '草稿画布结构JSON（<=512KB）',
    published_schema_json MEDIUMTEXT    NULL COMMENT '已发布快照画布JSON（与草稿物理隔离）',
    draft_version         INT           NOT NULL DEFAULT 1 COMMENT '草稿递增版本号',
    published_version     INT           NOT NULL DEFAULT 0 COMMENT '已发布版本号（0表示尚未发布）',
    published_time        DATETIME      NULL COMMENT '最近一次发布时间',
    version               INT           NOT NULL DEFAULT 0 COMMENT '乐观锁版本号',
    create_by             VARCHAR(64)   NOT NULL DEFAULT 'SYSTEM' COMMENT '创建人',
    create_time           DATETIME      NOT NULL COMMENT '创建时间',
    update_by             VARCHAR(64)   NOT NULL DEFAULT 'SYSTEM' COMMENT '更新人',
    update_time           DATETIME      NOT NULL COMMENT '更新时间',
    deleted               BIGINT        NOT NULL DEFAULT 0 COMMENT '逻辑删除标识（0未删除，删除后回填主键ID）',
    PRIMARY KEY (id),
    UNIQUE KEY uk_ext_screen_code_deleted (tenant_id, screen_code, deleted),
    KEY idx_ext_screen_tenant_status (tenant_id, status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='实时数据大屏主表';

CREATE TABLE IF NOT EXISTS ext_screen_share (
    id                BIGINT       NOT NULL COMMENT '主键ID（雪花ID）',
    tenant_id         BIGINT       NOT NULL DEFAULT 0 COMMENT '所属租户ID',
    screen_id         BIGINT       NOT NULL COMMENT '关联大屏ID',
    share_name        VARCHAR(120) NOT NULL COMMENT '投屏分享名称',
    token_hash        CHAR(64)     NOT NULL COMMENT '投屏令牌SHA-256单向哈希（十六进制64位）',
    token_prefix      VARCHAR(24)  NOT NULL COMMENT '脱敏展示前缀（如scr_ab12****）',
    passcode_required TINYINT      NOT NULL DEFAULT 0 COMMENT '是否需要查看口令（0否 1是）',
    passcode_hash     VARCHAR(128) NULL COMMENT '加盐口令单向哈希（PasswordEncoder加密）',
    expire_time       DATETIME     NULL COMMENT '过期时间（NULL表示永不过期）',
    revoked           TINYINT      NOT NULL DEFAULT 0 COMMENT '是否已手动撤销（0正常 1已撤销）',
    last_access_time  DATETIME     NULL COMMENT '最近一次解锁访问时间（仅unlock阶段更新）',
    create_by         VARCHAR(64)  NOT NULL DEFAULT 'SYSTEM' COMMENT '创建人',
    create_time       DATETIME     NOT NULL COMMENT '创建时间',
    update_by         VARCHAR(64)  NOT NULL DEFAULT 'SYSTEM' COMMENT '更新人',
    update_time       DATETIME     NOT NULL COMMENT '更新时间',
    deleted           BIGINT       NOT NULL DEFAULT 0 COMMENT '逻辑删除标识（0未删除，删除后回填主键ID）',
    PRIMARY KEY (id),
    UNIQUE KEY uk_ext_screen_share_hash_deleted (token_hash, deleted),
    KEY idx_ext_screen_share_screen (tenant_id, screen_id, revoked)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='大屏免登录受控投屏分享表';

-- ----------------------------------------------------------------------------
-- ext-screen 确定性菜单与按钮权限种子（56000 ~ 56007，挂于 2000 基础配置目录）
-- ----------------------------------------------------------------------------

INSERT INTO sys_menu (
    id, parent_id, menu_type, title, name, path, component, redirect, perms, icon,
    sort, visible, status, keep_alive, is_external, platform_only,
    create_by, create_time, update_by, update_time, deleted
)
SELECT 56000, 2000, 'C', '实时大屏', 'ExtScreen', '/ext/screen', 'ext/screen/index', NULL, NULL, 'Monitor',
       7, 0, 0, 1, 0, 0,
       'SYSTEM', NOW(), 'SYSTEM', NOW(), 0
FROM (SELECT 1 AS seed_anchor) t
WHERE NOT EXISTS (SELECT 1 FROM sys_menu WHERE id = 56000);

INSERT INTO sys_menu (
    id, parent_id, menu_type, title, name, path, component, redirect, perms, icon,
    sort, visible, status, keep_alive, is_external, platform_only,
    create_by, create_time, update_by, update_time, deleted
)
SELECT 56001, 56000, 'F', '大屏查询', NULL, NULL, NULL, NULL, 'ext:screen:list', NULL,
       1, 0, 0, 0, 0, 0,
       'SYSTEM', NOW(), 'SYSTEM', NOW(), 0
FROM (SELECT 1 AS seed_anchor) t
WHERE NOT EXISTS (SELECT 1 FROM sys_menu WHERE id = 56001);

INSERT INTO sys_menu (
    id, parent_id, menu_type, title, name, path, component, redirect, perms, icon,
    sort, visible, status, keep_alive, is_external, platform_only,
    create_by, create_time, update_by, update_time, deleted
)
SELECT 56002, 56000, 'F', '大屏新建', NULL, NULL, NULL, NULL, 'ext:screen:create', NULL,
       2, 0, 0, 0, 0, 0,
       'SYSTEM', NOW(), 'SYSTEM', NOW(), 0
FROM (SELECT 1 AS seed_anchor) t
WHERE NOT EXISTS (SELECT 1 FROM sys_menu WHERE id = 56002);

INSERT INTO sys_menu (
    id, parent_id, menu_type, title, name, path, component, redirect, perms, icon,
    sort, visible, status, keep_alive, is_external, platform_only,
    create_by, create_time, update_by, update_time, deleted
)
SELECT 56003, 56000, 'F', '大屏编辑', NULL, NULL, NULL, NULL, 'ext:screen:update', NULL,
       3, 0, 0, 0, 0, 0,
       'SYSTEM', NOW(), 'SYSTEM', NOW(), 0
FROM (SELECT 1 AS seed_anchor) t
WHERE NOT EXISTS (SELECT 1 FROM sys_menu WHERE id = 56003);

INSERT INTO sys_menu (
    id, parent_id, menu_type, title, name, path, component, redirect, perms, icon,
    sort, visible, status, keep_alive, is_external, platform_only,
    create_by, create_time, update_by, update_time, deleted
)
SELECT 56004, 56000, 'F', '画布编排设计', NULL, NULL, NULL, NULL, 'ext:screen:design', NULL,
       4, 0, 0, 0, 0, 0,
       'SYSTEM', NOW(), 'SYSTEM', NOW(), 0
FROM (SELECT 1 AS seed_anchor) t
WHERE NOT EXISTS (SELECT 1 FROM sys_menu WHERE id = 56004);

INSERT INTO sys_menu (
    id, parent_id, menu_type, title, name, path, component, redirect, perms, icon,
    sort, visible, status, keep_alive, is_external, platform_only,
    create_by, create_time, update_by, update_time, deleted
)
SELECT 56005, 56000, 'F', '发布与下线', NULL, NULL, NULL, NULL, 'ext:screen:publish', NULL,
       5, 0, 0, 0, 0, 0,
       'SYSTEM', NOW(), 'SYSTEM', NOW(), 0
FROM (SELECT 1 AS seed_anchor) t
WHERE NOT EXISTS (SELECT 1 FROM sys_menu WHERE id = 56005);

INSERT INTO sys_menu (
    id, parent_id, menu_type, title, name, path, component, redirect, perms, icon,
    sort, visible, status, keep_alive, is_external, platform_only,
    create_by, create_time, update_by, update_time, deleted
)
SELECT 56006, 56000, 'F', '大屏删除', NULL, NULL, NULL, NULL, 'ext:screen:delete', NULL,
       6, 0, 0, 0, 0, 0,
       'SYSTEM', NOW(), 'SYSTEM', NOW(), 0
FROM (SELECT 1 AS seed_anchor) t
WHERE NOT EXISTS (SELECT 1 FROM sys_menu WHERE id = 56006);

INSERT INTO sys_menu (
    id, parent_id, menu_type, title, name, path, component, redirect, perms, icon,
    sort, visible, status, keep_alive, is_external, platform_only,
    create_by, create_time, update_by, update_time, deleted
)
SELECT 56007, 56000, 'F', '投屏分享治理', NULL, NULL, NULL, NULL, 'ext:screen:share', NULL,
       7, 0, 0, 0, 0, 0,
       'SYSTEM', NOW(), 'SYSTEM', NOW(), 0
FROM (SELECT 1 AS seed_anchor) t
WHERE NOT EXISTS (SELECT 1 FROM sys_menu WHERE id = 56007);
```

#### 4.2.3 PostgreSQL 15+/18 (`classpath:db/migration/ext_screen/postgresql/V1.0.0__ext_screen_init.sql`)

与 MySQL 1:1 严格对称（同步兼容 H2 `MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE`）：
- `MEDIUMTEXT` 统一替换为 `TEXT`、`DATETIME` 替换为 `TIMESTAMP`、`TINYINT` 替换为 `SMALLINT`、移除 `ENGINE`/`CHARSET`/行内 `COMMENT`；
- 独立使用 `CREATE UNIQUE INDEX IF NOT EXISTS uk_ext_screen_code_deleted ON ext_screen (tenant_id, screen_code, deleted);`、`CREATE UNIQUE INDEX IF NOT EXISTS uk_ext_screen_share_hash_deleted ON ext_screen_share (token_hash, deleted);` 及普通索引；
- 使用 `COMMENT ON TABLE` 与 `COMMENT ON COLUMN` 完整保留字段语义注解；
- 使用 `CURRENT_TIMESTAMP` 写入与 MySQL 完全对称的 `sys_menu` 种子 `56000 ~ 56007`。

---

### 4.3 `ScreenSchema v1` 强类型白名单 JSON 契约

1. **标准画布结构（前后端严格 1:1 对齐 `@atengk/grid-layout-vue` `GridLayoutItem<T>`）**：
   ```json
   {
     "version": 1,
     "canvas": {
       "width": 1920,
       "height": 1080,
       "columns": 24,
       "rowHeight": 40,
       "gap": 12,
       "scaleMode": "fit",
       "theme": "ateng-screen-dark",
       "backgroundColor": "#070b14",
       "showHeader": true,
       "subtitle": "实时业务监测驾驶舱"
     },
     "widgets": [
       {
         "id": "w-kpi-1",
         "x": 0,
         "y": 0,
         "w": 6,
         "h": 5,
         "minW": 4,
         "minH": 4,
         "locked": false,
         "data": {
           "title": "今日实时处理量",
           "cardType": "kpi",
           "metricCode": "demo.realtime_kpi",
           "params": { "scope": "all" },
           "refreshIntervalSec": 2,
           "visualConfig": {
             "unit": "次",
             "decimals": 0,
             "accentColor": "#38bdf8",
             "showTrend": true,
             "showSubtitle": true
           }
         }
       }
     ]
   }
   ```
2. **后端 `ScreenSchemaValidator` 强校验规则（保存草稿/导入/发布前强制执行）**：
   - **体量上限**：原始 JSON 字节数 `<= maxSchemaBytes`（默认 `512KB`），`widgets` 数量 `<= maxWidgetsPerScreen`（默认 `50`），`version == 1`；
   - **画布几何参数**：`width` 范围 `[640, 7680]`、`height` 范围 `[480, 4320]`、`columns == 24`、`rowHeight` `[20, 200]`、`gap` `[0, 48]`、`scaleMode` 仅允许 `fit` / `width` / `fill`、`theme` 仅允许 `ateng-screen-dark` / `ateng-dark` / `ateng-light`；
   - **网格边界与安全载荷**：每个 `widget.id` 唯一且非空、`0 <= x < 24`、`1 <= w <= 24`、`x + w <= 24`、`y >= 0`、`1 <= h <= 60`；
   - **白名单指标与防注入**：`metricCode` 必须命中已注册的 `SolidMetricDataProvider` 白名单、`cardType` 必须包含于该指标的 `supportedCardTypes`、`refreshIntervalSec >= Math.max(1, def.minIntervalSeconds())`、`params` 仅保留 Schema 声明的参数键并执行类型/枚举校验；`visualConfig` 仅允许预定义强类型字段（`unit`、`decimals`、`accentColor`、`colors`、`smooth`、`areaStyle`、`showLegend`、`maxPoints`、`thresholdWarn`、`thresholdDanger`、`showTrend`、`showSubtitle`、`topN`），**严格拒绝携带未知高危脚本键或 `option`/`formatter` 字符串函数**，并对 `title`/`subtitle` 执行 HTML 字符防 XSS 规范校验。

---

### 4.4 全量 HTTP 端点与 WebSocket 帧协议契约

#### 4.4.1 管理端 HTTP 接口（`/admin/ext/screen/**`）

| 端点 | 权限标识 | 核心契约与行为规则 |
| :--- | :--- | :--- |
| **`GET /admin/ext/screen/metrics`** | `@SaCheckLogin`<br>`ext:screen:list` | 聚合全部 `SolidMetricDataProvider` Bean，返回分组白名单指标目录（含 `dataShape`、`supportedCardTypes`、`minIntervalSeconds`、`params`）。 |
| **`GET /admin/ext/screen/templates/default`** | `ext:screen:list` | 返回 1 套基于内置演示指标的标准 `1920x1080` 24 列 `ScreenSchema v1` 预设模板。 |
| **`GET /admin/ext/screen/page`** | `ext:screen:list` | 入参：`ScreenPageQuery`（`screenName?`, `screenCode?`, `status?`）；出参：含 `hasUnpublishedChanges`（`draftVersion > publishedVersion`）、`activeShareCount`、`onlineViewerCount` 的分页视图。 |
| **`GET /admin/ext/screen/{id}`** | `ext:screen:list` | 返回大屏详情（含基础元信息、`draftSchema`、`publishedSchema`、`draftVersion`、`publishedVersion`）。 |
| **`POST /admin/ext/screen`** | `ext:screen:create`<br>`@OperateLog` | 新建大屏（支持 `applyDefaultTemplate: boolean`；若未传自定义草稿且 `applyDefaultTemplate=true` 则注入预设模板；校验租户内 `screenCode` 唯一，初始态 `DRAFT`）。 |
| **`PUT /admin/ext/screen/{id}`** | `ext:screen:update`<br>`@OperateLog` | 修改基础元信息（名称、描述、基准分辨率、主题；`screenCode` 与结构不可越界篡改）。 |
| **`DELETE /admin/ext/screen/{id}`** | `ext:screen:delete`<br>`@OperateLog` | 逻辑删除大屏：**同库事务内级联软删该屏全部关联 `ext_screen_share`**，事务提交后**驱逐关联分享 `shareAccessToken`、跨节点踢断全部后台与投屏 WS 连接并解散屏幕群组**。 |
| **`PUT /admin/ext/screen/{id}/draft`** | `ext:screen:design`<br>`@OperateLog` | 保存设计器画布至 `draft_schema_json`（走 `ScreenSchemaValidator` 全校验），同步递增 `draft_version`；**绝不覆盖运行中的 `published_schema_json`**；同时将当前设计器最新参数刷入 `:draft` 运行预览。 |
| **`POST /admin/ext/screen/{id}/draft/discard`** | `ext:screen:design`<br>`@OperateLog` | 放弃未发布修改：仅当 `published_schema_json` 非空时用 `published_schema_json` 覆盖回退 `draft_schema_json` 并置 `draft_version = published_version`。 |
| **`POST /admin/ext/screen/{id}/publish`** | `ext:screen:publish`<br>`@OperateLog` | 校验当前 `draft_schema_json` 合法后将其拷贝快照至 `published_schema_json`，置 `status = 'PUBLISHED'`、`published_version = draft_version`、`published_time = now`；同步向已订阅 `:published` 的在线群组下发刷新通知事件并更新采样计划。 |
| **`POST /admin/ext/screen/{id}/offline`** | `ext:screen:publish`<br>`@OperateLog` | 将 `PUBLISHED` 置为 `OFFLINE`（保留 `published_schema_json` 与 `ext_screen_share` 记录不删）；事务提交后**立即驱逐该屏全部分享 `shareAccessToken`、踢断全部关联在线投屏 WS 连接并推送下线通知**；再次调用 `/publish` 后未撤销未过期分享自动恢复。 |
| **`POST /admin/ext/screen/import`** | `ext:screen:create` 或 `ext:screen:design`<br>`@OperateLog` | 导入并校验完整大屏 JSON（`screenName`、`screenCode`、`schema`），通过 `ScreenSchemaValidator` 后落为新草稿或覆盖目标草稿（`mode` 参数可控）。 |
| **`GET /admin/ext/screen/{id}/export`** | `ext:screen:list` | 导出脱敏可移植的大屏 JSON 载体（不含内部主键、租户 ID 与分享令牌）。 |
| **`POST /admin/ext/screen/metrics/preview`** | `ext:screen:design` | 供设计器内拖入/修改卡片参数或刷新时按需查询单张或批量白名单指标数据（走 `3s` 超时隔离，零持久副作用）。 |
| **`GET /admin/ext/screen/{id}/runtime`** | `ext:screen:list`（`mode=draft` 额外强检 `ext:screen:design`） | 获取运行态元信息：`{ screenId, screenName, status, mode, version, groupId, schema, realtimeEnabled, wsPath }`（`mode=published` 且未发布时返回 `117003`；`mode=draft` 即使大屏处于 `DRAFT` 亦可查看草稿画布）。 |
| **`POST /admin/ext/screen/{id}/metrics/snapshot`** | `ext:screen:list`（`mode=draft` 强检 `ext:screen:design`） | 批量采集当前屏（`published` 或 `draft`）全部卡片首帧（或降级轮询）最新指标值，用于首屏秒开与无 WS 降级刷新。 |
| **`POST /admin/ext/screen/ws-ticket`** | `@SaCheckLogin`<br>`ext:screen:list` | 基于当前登录会话与工作租户签发 15s 一次性 `rtkt_` WS 短票据（绑定 `endpointId = "default"`、`authType = "ws_ticket"`、`readOnly = true`，若传 `mode=draft` 则额外校验 `ext:screen:design` 并将权限/授权视图写入 `RealtimeHandshakeTicket`）。 |
| **`GET /admin/ext/screen/{id}/shares`** | `ext:screen:share` | 列出当前大屏分享记录（含 `tokenPrefix`、`passcodeRequired`、`expireTime`、`revoked`、`lastAccessTime`、实时 `onlineCount`，**无完整链接明文**）。 |
| **`POST /admin/ext/screen/{id}/shares`** | `ext:screen:share`<br>`@OperateLog` | 仅限 `published_schema_json` 非空且活跃分享 `< 20` 时创建：生成 `scr_` 高熵令牌，存 SHA-256 `token_hash` 与加盐 `passcode_hash`；**返回值唯一一次携带明文 `shareToken` 与完整拼装路径**。 |
| **`POST /admin/ext/screen/shares/{shareId}/revoke`** | `ext:screen:share`<br>`@OperateLog` | 置 `revoked = 1`，同步清 Redis `shareAccessToken` 索引并调用 `RealtimeTemplate.kickoutUser("share:" + shareId)` 即时踢断全部在线投屏连接。 |
| **`DELETE /admin/ext/screen/shares/{shareId}`** | `ext:screen:share`<br>`@OperateLog` | 逻辑删除分享记录，同步执行清理 `shareAccessToken` 与跨节点踢断 WS。 |

#### 4.4.2 公开免登录投屏接口（`/public/ext/screen/**`）

> 以下全部控制器方法**强制标注 `@Anonymous`**（接受 `ArchitectureGuardTest` 守卫），且任何 `screenId` / `tenantId` 均仅能由后端根据有效 `shareToken` / `shareAccessToken` 反查锁定，**严禁信任外部请求参数或 `X-Tenant-Id`**；解析出非 `0` `tenantId` 时均强制调用 `RemoteTenantService#isTenantAvailable(tenantId)`。

| 端点 | 鉴权与防爆破规则 | 核心契约与行为规则 |
| :--- | :--- | :--- |
| **`GET /public/ext/screen/shares/{shareToken}/meta`** | `@Anonymous` | 校验 `shareToken` 哈希存在性、未删除、未撤销、未过期、所属大屏 `status == 'PUBLISHED'` 及租户可用；仅返回 `{ shareName, screenName, passcodeRequired, canvasWidth, canvasHeight, themeCode }`，**未解锁绝不返还画布 JSON 与指标**。 |
| **`POST /public/ext/screen/shares/{shareToken}/unlock`** | `@Anonymous`<br>防爆破限流 | 入参：`{ passcode?: string }`。无口令要求时传空通过；需口令时按 `shareId + clientIp` 统计失败次数（连续 5 次错误锁定 15 分钟返 `117014`）；校验通过后更新 `last_access_time`，生成绑死 `{ shareId, screenId, tenantId, publishedVersion }` 的 Redis 只读访问票据 `shareAccessToken`（TTL `min(分享剩余时长, 2h)`，同步写入 `shareId -> tokens` 反向集合）及首连 `15s` `rtkt_` WS 短票据，并返回完整已发布画布 `schema` 与 `realtimeEnabled`。 |
| **`POST /public/ext/screen/shares/{shareToken}/metrics/snapshot`** | `@Anonymous`<br>`X-Screen-Share-Token` | 校验请求头 `X-Screen-Share-Token` 与路径 `shareToken` 对应同一有效 `shareId`、分享未撤销、大屏处于 `PUBLISHED` 且租户可用；批量返回该屏已发布白名单指标当前数据（供首帧及无实时降级轮询消费）。 |
| **`POST /public/ext/screen/shares/{shareToken}/ws-ticket`** | `@Anonymous`<br>`X-Screen-Share-Token` | 校验 `X-Screen-Share-Token` 有效后，重新签发一枚新的 `15s` 一次性 `rtkt_`（绑定 `userId = "share:" + shareId`、`tenantId = share.tenantId`、`endpointId = "screen-public"`、`authType = "share_ticket"`、`readOnly = true`、`scopes = Set.of("screen:share:" + shareId)`），供 WS 断线自动重连换票。 |

#### 4.4.3 双 WebSocket 端点配置与上下行帧协议

1. **底座双端点配置（位于 `EXT:SCREEN_CFG`）**：
   - `ateng.boot.realtime.websocket.path: /admin/ext/screen/ws`
   - `ateng.boot.realtime.websocket.max-text-message-buffer-size: 512KB`
   - `ateng.boot.realtime.websocket.overflow-policy: DROP_OLDEST_DROPPABLE`
   - `ateng.boot.realtime.group.client-subscribe-enabled: true`
   - `ateng.boot.realtime.group.allow-subscribe-on-read-only: true`
   - `ateng.boot.realtime.websocket.endpoints.default`: `{ path: "/admin/ext/screen/ws", allowed-auth-types: ["ws_ticket"], allow-anonymous: false, read-only: true, token-query-param-names: ["ticket", "ws_ticket"] }`
   - `ateng.boot.realtime.websocket.endpoints.screen-public`: `{ path: "/public/ext/screen/ws", allowed-auth-types: ["share_ticket"], allow-anonymous: false, read-only: true, max-connections-per-user: 0, token-query-param-names: ["ticket", "ws_ticket"] }`
2. **上下行标准 JSON 帧协议（全部复用 `RealtimeMessage<T>`）**：
   - **客户端上行心跳**：`"ping"` 或 `{"event":"ping"}` ➔ 底座原样回 `"pong"` / `RealtimeMessage.pong()`；
   - **客户端上行订阅/退订（`$subscribe` / `$unsubscribe`）**：`{"id":"...","event":"$subscribe","data":{"groupId":"screen:0:123456:published"}}`，由底座内置动作处理器路由至 `ScreenRealtimeGroupAuthProvider#canJoin`；
   - **服务端下行指标更新（`screen:metrics`）**：`{"id":"...","event":"screen:metrics","data":{"screenId":"...","mode":"published","items":[{"widgetKey":"...","metricCode":"...","dataShape":"KPI","data":{...},"sampledAt":"...","errorMsg":null}]},"timestamp":...}`（标为 `RealtimeMessage.ofDroppable` + `CoalesceMode.LATEST_ONLY`）；
   - **服务端下行大屏生命周期事件（`screen:published` / `screen:offline`）**：仅在大屏重新发布或下线时向群组广播通知前端平滑重载画布或展示下线提示（非 `droppable`）。

---

### 4.5 核心引擎与状态机设计

#### 4.5.1 单体 & Cloud 同源 WS 握手与短票据核销流

```mermaid
flowchart LR
    C1["管理端运行态"] -->|"1. POST /admin/ext/screen/ws-ticket<br/>(satoken-admin + X-Tenant-Id)"| EP1["ScreenAdminController"]
    EP1 -->|"2. issueTicket (15s)<br/>endpointId=default, authType=ws_ticket"| REDIS["Redis rtkt_ Store"]
    C1 -->|"3. WS Upgrade /admin/ext/screen/ws?ticket=rtkt_..."| GW["Cloud Gateway (或直连单体)<br/>C14 anonymous-only-paths + C16 脱敏/绕行加密/512KB"]
    GW -->|"Same-Token + Query 透传"| HI["AtengHandshakeInterceptor<br/>➔ RealtimeHandshakeTicketAuthProvider"]
    HI -->|"4. Lua GET+DEL 核销 rtkt_<br/>校验 endpointId & allowedAuthTypes"| REDIS

    C2["公开免登投屏端"] -->|"1. meta ➔ unlock (口令校验)"| EP2["ScreenPublicController"]
    EP2 -->|"2. 签发 shareAccessToken + 15s rtkt_<br/>userId=share:{shareId}, endpointId=screen-public"| REDIS
    C2 -->|"3. WS Upgrade /public/ext/screen/ws?ticket=rtkt_..."| GW
```

#### 4.5.2 大屏三态状态机与草稿/发布/分享瞬断联动

```mermaid
stateDiagram-v2
    [*] --> DRAFT: 新建大屏
    DRAFT --> DRAFT: 保存草稿 (draft_version + 1)
    DRAFT --> PUBLISHED: 首次发布 (拷贝至 published_schema_json)
    PUBLISHED --> PUBLISHED: 修改草稿 (不影响线上投屏) / 再发布 / 放弃草稿
    PUBLISHED --> OFFLINE: 下线 (保留快照与分享, 即时踢断在线投屏)
    OFFLINE --> PUBLISHED: 重新发布 (未撤销/未过期分享恢复)
    DRAFT --> [*]: 逻辑删除
    PUBLISHED --> [*]: 逻辑删除 (级联软删分享 + 踢断全端 WS)
    OFFLINE --> [*]: 逻辑删除 (级联软删分享 + 踢断全端 WS)
```

#### 4.5.3 屏幕级群组鉴权与 `1s` 无人零空转去重单点采样引擎

1. **群组名规范与 `ScreenRealtimeGroupAuthProvider`**：
   - 合法群组格式严格限制为 `screen:{tenantId}:{screenId}:{published|draft}`；
   - `canJoin(RealtimeSession session, String groupId)` 校验逻辑（Fail-Closed）：
     1. 若 `session.getAuthType()` 为 `"share_ticket"`：仅允许 `mode == "published"` 且 `session.getScopes().contains("screen:share:" + shareId)` 对应分享绑定的唯一 `(tenantId, screenId)`，且分享有效、大屏为 `PUBLISHED`、租户可用；
     2. 若 `session.getAuthType()` 为 `"ws_ticket"`：必须满足群组 `tenantId` 等于 `session.getTenantId()`；`mode == "published"` 需大屏存在且已发布；`mode == "draft"` 需 `session.hasPermission("ext:screen:design")`；同时校验证书内租户可用性。
2. **后台按需采样调度器（`ScreenMetricSamplingScheduler`）**：
   - `@Scheduled(fixedDelay = 1000)` 仅在 `enabled && realtimeEnabled` 时启用；
   - **无人观看零空转**：首先遍历当前活跃的屏幕群组（结合本地群组注册表与 Redis 活跃索引），调用 `RealtimeTemplate.getClusterGroupMemberCount(groupId)`，人数 `<= 0` 直接跳过（0 查库、0 调用 `SolidMetricDataProvider`、0 广播）；
   - **跨屏去重 + 单点抢占**：对在线人数 `> 0` 的大屏卡片按上次采样时间戳与 `refreshIntervalSec` 判断到期指标，提取 `(tenantId, metricCode, canonicalParamsHash)` 统一去重合并；通过 Redisson 非阻塞短锁（锁时长 `Math.max(1, interval) * 900ms`）保证集群多副本下同一采集槽仅 1 个节点执行采样；
   - **`3s` 隔离超时与合流背压**：每个到期指标放入受管执行器以 `CompletableFuture.orTimeout(3, TimeUnit.SECONDS)` 隔离执行（超时或异常仅向关联屏幕回填对应卡片 `errorMsg`，不中断其他卡片）；经 `ScreenMetricPublisher` 组装 `RealtimeMessage.ofDroppable("screen:metrics", batchItems)` 提交至 `RealtimeTemplate.sendToGroupCoalesced(groupId, coalesceKey, msg, CoalesceMode.LATEST_ONLY)`（由 `300ms` 窗口合流并配合 `DROP_OLDEST_DROPPABLE`）。

#### 4.5.4 内置 4 个无副作用演示指标与开箱预设模板

- 当 `ateng.solid.ext.screen.demo-metrics-enabled=true`（仅 `application-dev.yml` 默认 `true`，主配置与 `prod` 默认 `false`）时自动注册 `DemoScreenMetricDataProvider`：
  1. `demo.realtime_kpi`（`KPI`，支持 `kpi`，返回实时处理总量、环比增长率、目标值与单位）；
  2. `demo.traffic_trend`（`TIME_SERIES`，支持 `line` / `bar`，支持可选枚举参数 `window: "15m" | "1h"`，返回双序列滑动时序点）；
  3. `demo.channel_share`（`CATEGORY_PROPORTION` / `RANK` — 注：内置提供 `demo.channel_share` 为 `CATEGORY_PROPORTION`（支持 `pie`/`bar`）或另设 `demo.service_rank`；为严格对应 Q3“4 个演示指标覆盖全部 6 类卡片”，4 个指标分别锁定：
     - `demo.realtime_kpi` ➔ `KPI`（覆盖 `kpi`）
     - `demo.traffic_trend` ➔ `TIME_SERIES`（覆盖 `line` / `bar`）
     - `demo.channel_share` ➔ `CATEGORY_PROPORTION`（覆盖 `pie` / `bar`）
     - `demo.system_load` ➔ `GAUGE` & 兼容排行榜展示 —— 更精确地说，因 `MetricDataShape` 中 `GAUGE` 与 `RANK` 为不同形态，**内置 4 个演示指标中建议 `demo.system_load` 负责 `GAUGE`（`gauge`），若需 `rank` 卡片开箱即可用，第 5 个演示指标 `demo.region_rank`（`RANK`）或让 `demo.channel_share`（`CATEGORY_PROPORTION`）在 `supportedCardTypes` 中同时支持 `pie` / `bar` / `rank` 并由 `ScreenCard` 适配器将 `items: [{ name, value }]` 自然映射为排名条**！这样既严格保持 4 个演示指标数量精简，又让开箱预设模板中的全部 6 类卡片开箱全能跑通数据！）
     > **明确约定**：`demo.channel_share`（`CATEGORY_PROPORTION`）声明 `supportedCardTypes = { PIE, BAR, RANK }`，规范排行榜 `rank` 卡片优先消费 `RANK` 形态并兼容适配 `CATEGORY_PROPORTION`（按 `value` 降序取 Top N）；业务/二开实现 `RANK` 形态时直接声明 `MetricDataShape.RANK`。
- **1 套开箱预设模板（`1920x1080` / `24` 列）**：顶部 4 枚 KPI 卡（每卡 `w=6, h=4`）、中部左 12 列时序折线图 + 右 12 列双序列柱状图（各 `h=8`）、底部左 8 列饼图 + 中 8 列仪表盘 + 右 8 列渠道排行（各 `h=8`），零手动配置即可一键创建并完整运行投屏。

---

### 4.6 配置 Schema、单开关处理器与 `prod` Fail-Fast 守卫

#### 4.6.1 `SolidExtScreenProperties`（`ateng.solid.ext.screen.*`）

| 配置路径 | 类型 | 默认值 | 说明与约束 |
| :--- | :--- | :--- | :--- |
| `ateng.solid.ext.screen.enabled` | `boolean` | `false` | 扩展总开关（对应环境变量 `SOLID_EXT_SCREEN_ENABLED`） |
| `ateng.solid.ext.screen.realtime-enabled` | `boolean` | `false` | WS 实时推流开关（对应 `SOLID_EXT_SCREEN_REALTIME_ENABLED`；关闭时自动降级 HTTP 轮询） |
| `ateng.solid.ext.screen.demo-metrics-enabled` | `boolean` | `false` | 内置 4 项无副作用演示指标开关（`application-dev.yml` 为 `true`，`prod` 默认 `false`） |
| `ateng.solid.ext.screen.ws-ticket-ttl-seconds` | `int` | `15` | 后台与公开 WS 一次性短票据有效期秒数（范围 `5 ~ 60`） |
| `ateng.solid.ext.screen.share-access-ttl-seconds` | `long` | `7200` | 解锁后 `X-Screen-Share-Token` 最大有效秒数（受分享自身过期时间封顶） |
| `ateng.solid.ext.screen.max-shares-per-screen` | `int` | `20` | 单张大屏允许同时存在的未撤销/未删除分享上限 |
| `ateng.solid.ext.screen.max-schema-bytes` | `int` | `524288` | 单个 `ScreenSchema` JSON 最大字节上限（`512KB`） |
| `ateng.solid.ext.screen.max-widgets-per-screen` | `int` | `50` | 单屏最大卡片数量上限 |
| `ateng.solid.ext.screen.sampling-poll-interval-ms` | `long` | `1000` | 后台采样调度扫描基础周期（毫秒） |
| `ateng.solid.ext.screen.metric-query-timeout-seconds` | `int` | `3` | 单次 `SolidMetricDataProvider#query` 隔离超时秒数 |
| `ateng.solid.ext.screen.passcode-max-attempts` | `int` | `5` | 公开投屏口令连续输错锁定阈值 |
| `ateng.solid.ext.screen.passcode-lock-minutes` | `int` | `15` | 口令防爆破锁定时长（分钟） |

#### 4.6.2 `ExtScreenEnvironmentPostProcessor` 与 `ExtScreenProdFailFastGuard`

- **`ExtScreenEnvironmentPostProcessor`**：注册于 `META-INF/spring/org.springframework.boot.env.EnvironmentPostProcessor`，与 `ExtNoticeEnvironmentPostProcessor` 共用纯字符串幂等布尔 OR 逻辑更新 `"atengSolidSharedRealtimeDefaults"`；当 `wsEffective == true` 时同时兜底写入双 WS 端点与 `DROP_OLDEST_DROPPABLE`、`512KB` 帧限制、`client-subscribe-enabled=true`、`allow-subscribe-on-read-only=true` 等底座基线。
- **`ExtScreenProdFailFastGuard`**：当 `ateng.solid.ext.screen.enabled=true && realtime-enabled=true` 且激活 `prod` / `production` / `prod-*` / `prod_*` Profile 时，启动期检查必须同时存在 `StringRedisTemplate` 与 `RedissonClient`（确保集群短锁、`shareAccessToken` 跨节点即时失效、口令防爆破、WS 票据核销与群组广播不退化为单机内存），缺失即抛出 `IllegalStateException` 中止启动。

---

### 4.7 业务错误码（`ExtScreenResultCode`，`117001 ~ 117020`）

| 错误码 | 枚举常量 | HTTP 建议映射 | 触发场景与说明 |
| :---: | :--- | :---: | :--- |
| `117001` | `SCREEN_EXTENSION_DISABLED` | `403` | 实时大屏扩展未启用 |
| `117002` | `SCREEN_NOT_FOUND` | `404` | 大屏不存在或不属于当前工作租户 |
| `117003` | `SCREEN_NOT_PUBLISHED` | `400` | 大屏尚未发布（草稿态禁建分享或请求 `published` 运行态） |
| `117004` | `SCREEN_OFFLINE` | `403` | 大屏已下线，公开投屏访问拒绝 |
| `117005` | `SCREEN_CODE_EXISTS` | `409` | 同租户下 `screenCode` 重复 |
| `117006` | `SCREEN_SCHEMA_INVALID` | `400` | 画布 JSON 格式非法、超出 `512KB`/50 卡上限或含禁传高危键 |
| `117007` | `SCREEN_METRIC_NOT_ALLOWED` | `400` | `metricCode` 未在白名单注册、卡片形态不匹配或参数/采样间隔非法 |
| `117008` | `SCREEN_METRIC_QUERY_FAILED` | `500` | 指标按需预览采样超时或底层计算失败 |
| `117009` | `SCREEN_SHARE_LIMIT_EXCEEDED` | `409` | 单屏活跃分享数量达到上限（默认 20） |
| `117010` | `SCREEN_SHARE_NOT_FOUND` | `404` | 投屏分享不存在、已被删除或不属于当前租户 |
| `117011` | `SCREEN_SHARE_REVOKED` | `403` | 投屏分享已被管理员手动撤销 |
| `117012` | `SCREEN_SHARE_EXPIRED` | `403` | 投屏分享已超过有效期 |
| `117013` | `SCREEN_SHARE_PASSCODE_INVALID` | `401` | 投屏查看口令缺失或错误 |
| `117014` | `SCREEN_SHARE_PASSCODE_LOCKED` | `429` | 投屏查看口令连续输错超限，触发临时锁定 |
| `117015` | `SCREEN_SHARE_ACCESS_TOKEN_INVALID` | `401` | `X-Screen-Share-Token` 缺失、无效、已过期或已被撤销驱逐 |
| `117016` | `SCREEN_TENANT_UNAVAILABLE` | `403` | 投屏大屏所属工作租户已停用或逻辑删除 |
| `117017` | `SCREEN_REALTIME_DISABLED` | `400` | `realtime-enabled=false` 时调用 WS 短票据接口拒止 |
| `117018` | `SCREEN_DRAFT_DISCARD_FORBIDDEN` | `409` | 尚未发布过任何快照，无法执行放弃草稿还原 |
| `117019` | `SCREEN_IMPORT_INVALID` | `400` | 导入的大屏 JSON 文件结构非法或版本不受支持 |
| `117020` | `SCREEN_VERSION_CONFLICT` | `409` | 大屏并发保存触发乐观锁冲突，请刷新后重试 |

---

## 5. Cloud 网关三路由、前端边缘代理、Compose 与引用计数共享裁剪规范

### 5.1 Cloud 网关三路由、`C14`/`C16` 加固与 Nacos 同步

| 配置载体 | 同步变更明细（均包裹 `# === EXT:SCREEN_CFG:START/END ===`） |
| :--- | :--- |
| `ateng-solid-cloud-gateway/src/main/resources/application.yml` | 1. 路由 `id: solid-ext-screen-ws`（`uri: lb://ateng-solid-cloud-system`、`order: -10`、`predicates: Path=/admin/ext/screen/ws`）；<br>2. 路由 `id: solid-ext-screen-public`（`uri: lb://ateng-solid-cloud-system`、`order: -10`、`predicates: Path=/public/ext/screen/**`）；<br>3. 路由 `id: solid-ext-screen`（`uri: lb://ateng-solid-cloud-system`、`order: 0`、`predicates: Path=/admin/ext/screen/**`）；<br>4. 将 `"/admin/ext/screen/ws"` 与 `"/public/ext/screen/**"` 写入 **`ateng.cloud.gateway.security.anonymous-only-paths`**（**维持 `ws-ticket.enabled: false`**，由下游 `AtengHandshakeInterceptor` 统一消费 `rtkt_`）；<br>5. 配置 `ateng.cloud.gateway.websocket.max-frame-payload-length: 512KB` 与 `proxy-ping: true`。 |
| `deploy/nacos/ateng-solid-cloud-gateway.yaml` | 同步新增上述三路由、`anonymous-only-paths` 两项路径与 `websocket.max-frame-payload-length: 512KB` |
| `deploy/nacos/gateway-routes.json` | 同步新增 `solid-ext-screen-ws`、`solid-ext-screen-public` 与 `solid-ext-screen` |
| **契约测试联动提醒** | 同步更新 `GatewayYamlBaselineTest` 与 `CloudConfigTemplatesContractTest`（含网关路由、WS 大帧参数与 `anonymous-only-paths` 断言）。 |

### 5.2 双轨 Docker Nginx 与 Vite 边缘代理围栏

1. **Docker Nginx（`ateng-solid-admin-web/deploy/docker/default.conf.template` & `ateng-solid-admin-web-vben/deploy/docker/default.conf.template`）**：
   - 在 `location ^~ /admin/` 之前、紧跟 SSE 块后包裹 `# === EXT:SCREEN_PROXY:START/END ===` 新增 3 个独立 `location`：
     - `location = /admin/ext/screen/ws` 与 `location = /public/ext/screen/ws`：配置 `proxy_http_version 1.1; proxy_set_header Upgrade $http_upgrade; proxy_set_header Connection "upgrade"; proxy_read_timeout 3600s; proxy_send_timeout 3600s;`（避免被 `location ^~ /admin/` 的 `Connection ""` 抹除升级头）；
     - `location ^~ /public/ext/screen/`：反代公开投屏后端 API（`proxy_pass ${API_UPSTREAM};`、`proxy_read_timeout 60s;`），与前端 SPA 路由 **`/screen/share/:shareToken`** 物理隔离零冲突。
2. **双轨 `vite.config.ts`（`EXT:SCREEN_PROXY` 围栏）**：
   - 新增 `/admin/ext/screen/ws`（`ws: true`）、`/public/ext/screen/ws`（`ws: true`）与 `/public/ext/screen` 代理规则，放在 `/admin` 之前确保优先级精确命中；并在 VBen 端延续 `changeOrigin: shouldChangeProxyOrigin(proxyTarget)` 防本地多端 CORS 403。

### 5.3 Compose 围栏（`deploy/compose/.env.example` & `compose*.yaml`）

```dotenv
# === EXT:SCREEN_COMPOSE:START ===
SOLID_EXT_SCREEN_ENABLED=false
SOLID_EXT_SCREEN_REALTIME_ENABLED=false
SOLID_EXT_SCREEN_DEMO_METRICS_ENABLED=false
# === EXT:SCREEN_COMPOSE:END ===
```

### 5.4 `scripts/customize/extensions-manifest.mjs` 与 `guards.mjs` 引用计数共享依赖裁剪规格

为解决 `notice` 与 `screen` 共用 `ateng-boot-realtime`（及后续 `Spec 8D` 中 `auth-otp` 与 `message` 共用 `ateng-boot-{sms,mail}`）在单独裁剪任一方时的误杀问题，在 [`extensions-manifest.mjs`](../../scripts/customize/extensions-manifest.mjs) 与 [`guards.mjs`](../../scripts/customize/guards.mjs) 升级以下声明式引用计数模型：

1. **新增顶层共享资产表 `SHARED_FOUNDATION_ASSETS`**：
   ```javascript
   export const SHARED_FOUNDATION_ASSETS = Object.freeze([
     {
       id: 'realtime',
       label: '共享实时通信基础设施 (ateng-boot-realtime)',
       owners: ['notice', 'screen'],
       anchorsExclusionMarkerIds: ['REALTIME_SHARED_DEP', 'REALTIME_SHARED_CFG'],
       anchorsExclusionPatterns: [/ateng\.boot\.realtime\./g, /ateng-boot-realtime/g],
       hostDependencies: [
         { pomRelPath: 'ateng-solid-bootstrap/pom.xml', artifactId: 'ateng-boot-realtime', markerId: 'REALTIME_SHARED_DEP' },
         { pomRelPath: 'ateng-solid-cloud/ateng-solid-cloud-system/pom.xml', artifactId: 'ateng-boot-realtime', markerId: 'REALTIME_SHARED_DEP' },
       ],
       yamlMarkerBlocks: [
         { fileRelPath: 'ateng-solid-bootstrap/src/main/resources/application.yml', markerId: 'REALTIME_SHARED_CFG' },
         { fileRelPath: 'ateng-solid-bootstrap/src/main/resources/application-local.example.yml', markerId: 'REALTIME_SHARED_CFG' },
         { fileRelPath: 'ateng-solid-cloud/ateng-solid-cloud-system/src/main/resources/application.yml', markerId: 'REALTIME_SHARED_CFG' },
         { fileRelPath: 'ateng-solid-cloud/ateng-solid-cloud-system/src/main/resources/application-local.example.yml', markerId: 'REALTIME_SHARED_CFG' },
         { fileRelPath: 'ateng-solid-cloud/application-cloud-local.example.yml', markerId: 'REALTIME_SHARED_CFG' },
         { fileRelPath: 'deploy/nacos/ateng-solid-cloud-system.yaml', markerId: 'REALTIME_SHARED_CFG' },
       ],
     },
   ]);
   ```
   - **引用计数归零裁决逻辑**：`resolvePrunedSharedAssets(selectedIds)` 仅返回 `owners.every(ownerId => !selectedSet.has(ownerId))` 的共享资产项；仅当归零时，裁剪引擎才移除对应 `hostDependencies` 与 `yamlMarkerBlocks`，且 `guards.mjs` `captureFoundationSnapshot` 仅将归零资产的 `anchorsExclusionMarkerIds` 与 `anchorsExclusionPatterns` 纳入快照预剥离；
   - **同步清理 `notice` 独占声明**：从 `OFFICIAL_EXTENSIONS` 中 `id: 'notice'` 的 `runtimeToggleConfigKeys` 移除 `'ateng.boot.realtime.enabled'`，确保单裁 `notice` 时不删公共 `REALTIME_SHARED_*`；
   - **为 `Spec 8D` 预留平滑扩展**：后续 `Spec 8D` 只需向 `SHARED_FOUNDATION_ASSETS` 追加 `id: 'messaging-channels'`（`owners: ['auth-otp', 'message']`）并将 `auth-otp` 中正则从独占移入共享表即可零冲突并存。
2. **新增 `OFFICIAL_EXTENSIONS` `id: 'screen'` 完整声明**：
   - `anchorsExclusionMarkerIds`: `['SCREEN_DEP', 'SCREEN_CFG', 'SCREEN_PROXY', 'SCREEN_COMPOSE']`
   - `runtimeToggleConfigKeys`: `['ateng.solid.ext.screen.enabled', 'ateng.solid.ext.screen.realtime-enabled', 'ateng.solid.ext.screen.demo-metrics-enabled']`
   - `runtimeToggleEnvVars`: `['SOLID_EXT_SCREEN_ENABLED', 'SOLID_EXT_SCREEN_REALTIME_ENABLED', 'SOLID_EXT_SCREEN_DEMO_METRICS_ENABLED']`
   - `server.mavenModules`: `['ateng-solid-ext-screen']`
   - `server.hostDependencies`: `bootstrap` 与 `cloud-system` POM 下的 `ateng-solid-ext-screen`（`SCREEN_DEP`）
   - `server.gatewayRouteIds`: `['solid-ext-screen-ws', 'solid-ext-screen-public', 'solid-ext-screen']`
   - `server.gatewayExcludePaths`: `['/admin/ext/screen/ws', '/public/ext/screen/**']`
   - `server.securityExcludePaths`: `['/admin/ext/screen/ws']`
   - `adminWeb`: `moduleDirs: ['src/modules/ext-screen']`、`jsMarkerBlocks`: `vite.config.ts` (`SCREEN_PROXY`)、`extraPaths`: `['deploy/docker/default.conf.template' 中的 SCREEN_PROXY 区块（可通过 nginxMarkerBlocks 或统一 marker 块剥离）]`、**`packageDependencies: ['@atengk/grid-layout-vue', '@atengk/echarts-vue', 'echarts']`**
   - `adminWebVben`: `moduleDirs: ['apps/web-solid/src/modules/ext-screen']`、`jsMarkerBlocks`: `apps/web-solid/vite.config.ts` (`SCREEN_PROXY`)、`cspellWords: ['scalebox', 'droppable', 'screen']`
   - `e2e.extraPaths`: `ext-screen` 对应 E2E 客户端、规则与测试文件。

> **注**：裁剪适配层需确保针对 `.template`（Docker Nginx 配置）同样支持 `# === EXT:SCREEN_PROXY:START/END ===` 围栏剥离（与 YAML 同语法 `# === EXT:<MARKER>:START/END ===` 可直接复用 `stripYamlMarkerBlocks`）。

---

## 6. 分层双轨前端 `modules/ext-screen/` 详细实现规格

### 6.1 自研管理端（`ateng-solid-admin-web` · 完整设计器 + 运行态 + 投屏）

1. **核心基础设施最小增强**：
   - `package.json` 增补依赖：`@atengk/grid-layout-vue`、`@atengk/echarts-vue`、`echarts`（与 `U26~U28` 本地 Yalc 对齐，发版前锁回 `ateng-ui` 正式版）；
   - `src/stores/permission.ts` 的 `syncExtensionProtectedRoutes` 对齐 VBen 端：当路由声明 `meta.noLayout === true` 时直接 `router.addRoute(route)` 挂载至顶层全屏视图，脱离 `RootLayout` 侧栏与顶栏。
2. **模块目录 `src/modules/ext-screen/`**：
   - **静态路由注册（`index.ts`）**：
     - `protectedRoutes`：`{ path: '/ext/screen/designer/:id', meta: { noLayout: true, title: '大屏编排设计' } }`、`{ path: '/ext/screen/view/:id', meta: { noLayout: true, title: '大屏运行态' } }`；
     - `publicRoutes`：`{ path: '/screen/share/:shareToken', meta: { public: true, title: '实时数据大屏投屏' } }`（彻底避碰 `/public/ext/screen/**` 后端代理前缀）。
   - **页面与交互架构**：
     1. **管理列表页（`views/index.vue`，菜单 `56000` 挂载 `ext/screen/index`）**：标准双卡列表（`1440px` 预算 + `'fill'` 满高）— 新建大屏（支持勾选「套用开箱示例模板」）、JSON 导入/导出、编辑元信息、一键进入设计器（`ext:screen:design`）、运行（`published` / `draft` 预览）、发布/下线（`ext:screen:publish`）、分享管理抽屉（创建生成一次性完整投屏链接防误关提示弹窗、在线连接数展示、撤销、删除）；
     2. **全屏拖拽编排设计器（`views/designer.vue`）**：消费 `U27` `<AtengScaleBox>` + `<AtengGridLayout :scale-ratio="scale" :layout="widgets" :column="24" ...>`，左侧指标物料面板（拉取 `/metrics`，按 `dataShape` 校验可拖拽卡片类型）、中间 24 列等比缩放画布、右侧卡片属性面板（标题、`visualConfig` 白名单表单、白名单参数绑定、采样周期），改参或点「刷新预览」调 `POST /metrics/preview`；提供「保存草稿」、「放弃草稿」、「保存并发布」与「草稿实时预览（新窗开 `/ext/screen/view/:id?mode=draft`）」；
     3. **全屏实时运行态（`views/viewer.vue`） & 公开免登投屏页（`views/share.vue`）**：消费 `U27` `@atengk/grid-layout-vue/readonly`（`<AtengScaleBox>` + `<AtengGridReadonlyRenderer align-mode="gridstack">`，零引入 `gridstack`）、`U28` `<AtengECharts :realtime="true" theme="ateng-screen-dark">` + `useStreamingWindow`（时序滑窗缓冲）及 `U26` `useWebSocket`（`eventField: ['event', 'type']`、`batching: true`、`jitterRatio` 重连、受管通道 `$subscribe` 自动复订）；
        - **首帧秒开 + 自动协商降级**：优先调批量快照秒出首帧 ➔ 若 `realtimeEnabled === true` 换取 15s `rtkt_` 短票据建连 WS ➔ 若 `realtimeEnabled === false` 或 WS 断连重连期自动切至受 `document.visibilitychange` 控制的轮询兜底；
        - **公开投屏解锁态**：先请求 `GET /meta`；需口令时呈现居中深色玻璃态口令解锁卡（429 锁定倒计时清晰提示）；无口令自动静默调 `POST /unlock` 换取 `shareAccessToken` 与首连 `rtkt_`；收到踢断（4002）或下线（`117004`/`117011`）立即展示停播提示并停止重连；
        - **超管切租户联动**：在运行态/设计器内监听 `tenantStore.activeTenantId` 变化，一旦切换立即 `ws.close()` 并自动路由回跳 `/ext/screen`。

### 6.2 VBen 生态端（`ateng-solid-admin-web-vben` · 列表 + 同构只读运行态 + 投屏）

1. **严格守卫 `ADR-0010`**：零引入任何 `@atengk/*` 与 `gridstack`；直接复用工作区内置 **`echarts ^6.1.0`**（在模块内按需调用 `echarts.use([GaugeChart, ...])` 补齐仪表盘等图表组件，封装轻量透明底深色主题 `ateng-screen-dark`）、**`@vueuse/core ^15.0.0`**（`useWebSocket` 封装约 80 行 `RealtimeMessage` + `ping`/`pong` + `$subscribe` 重连复订 + `rAF` 批刷适配）与原生 CSS Grid。
2. **像素级同构渲染公式**：
   - `ScaleBox` 组件采用与 `AtengScaleBox` 完全相同的 `transform: scale(scaleX, scaleY)` + `transform-origin: center center`（`fit`/`width`/`fill` 三态）；
   - `ScreenReadonlyGrid` 组件严格复刻 `AtengGridReadonlyRenderer` `alignMode: 'gridstack'` 几何公式：`margin = gap / 2`、`grid-template-columns: repeat(24, minmax(0, 1fr))`、卡片定位 `grid-column: (x + 1) / span w; grid-row: (y + 1) / span h;` + 内边距 `margin`，确保与自研端消费同一份 JSON 时 100% 像素对齐。
3. **视图范围对称落位**：
   - 列表管理页（菜单 `56000`）：1:1 对称具备新建大屏（含套用示例模板）、元信息编辑、**JSON 导入/导出**、发布/下线、放弃草稿、分享管理与一次性明文弹窗、进入只读运行态（`/ext/screen/view/:id`，`noBasicLayout: true`）；无拖拽编排设计器入口；
   - 公开投屏页（`/screen/share/:shareToken`，`ignoreAccess: true`）：与自研端 1:1 对称的两步解锁、首帧快照、`realtimeEnabled` 协商 WS/轮询与踢断/下线处理。

### 6.3 双轨对称 `data-testid` 契约

| 区域 | 对称 `data-testid` 标识 |
| :--- | :--- |
| **大屏列表与分享弹窗** | `screen-create-btn`、`screen-import-btn`、`screen-table`、`screen-form-dialog`、`screen-publish-btn-<id>`、`screen-offline-btn-<id>`、`screen-view-btn-<id>`、`screen-share-btn-<id>`、`screen-share-once-dialog`、`screen-share-once-url`、`screen-share-revoke-btn-<shareId>` |
| **自研设计器专属** | `screen-designer-canvas`、`screen-designer-metric-item-<code>`、`screen-designer-save-btn`、`screen-designer-publish-btn`、`screen-designer-preview-btn` |
| **全屏运行态与投屏页** | `screen-runtime-stage`、`screen-runtime-scale-box`、`screen-runtime-widget-<id>`、`screen-ws-status-badge`、`screen-share-passcode-form`、`screen-share-passcode-input`、`screen-share-unlock-btn`、`screen-share-unavailable-state` |

---

## 7. 验证门禁、双端双态 `e2e/` 验收与裁剪回归矩阵

> 执行时机严格遵守 [`AGENTS.md`](../../AGENTS.md) 规范：日常增量开发跑受影响单测，最终准备推送至远端前执行一次全量验证门禁。

1. **后端单元、H2 双模迁移与 Cloud/ArchUnit 验收**：
   - `ateng-solid-common` & 守卫测试：`NoopScreenMetricPublisher` 默认装配、`ArchitectureGuardTest`（含规则 13 与新增 `/public/ext/screen/**` 必标 `@Anonymous` 规则全绿）；
   - `ateng-boot-realtime` 解耦回归（`notice` × `screen` 四态组合）：验证全关 `0` 实时 Bean、单开 `notice`、单开 `screen`（`AtengSseController` 不装配）、双开共存（`SseNoticeChannelSender` 与 `ExtScreen` WS 双通道互补干扰），以及重构后的 `ExtNoticeInboxAndSseIntegrationTest`、`CloudSystemExtNoticeAssemblyIntegrationTest`、`CloudGatewayExtNoticeContractTest`；
   - `ateng-solid-ext-screen`：H2 MySQL/PostgreSQL 双模迁移 2 表 + `56000 ~ 56007` 种子、`ScreenSchemaValidator`（禁裸选项/超 `512KB`/超 50 卡/越界/非法指标/采样间隔 `<1s`）、三态状态机（`DRAFT` 禁建分享、`OFFLINE` 踢断 WS 并挂起、`PUBLISHED` 恢复、软删级联软删分享）、双端点 `rtkt_` 隔离与 `endpointId` 越权阻断、两步投屏 `meta -> unlock`（5 次错锁 15m）、屏幕级群组 `ScreenRealtimeGroupAuthProvider` Fail-Closed、`getClusterGroupMemberCount == 0` 零查库验证、单点去重采样 + `3s` 超时隔离、`ExtScreenProdFailFastGuard` 缺 Redis 启动熔断与租户可用性检验；
   - `ateng-solid-cloud-gateway`：`anonymous-only-paths` 顺带 `satoken-admin` 访问 WS 与公开接口零身份注入、`512KB` WS 大帧穿透、`GatewayYamlBaselineTest` & `CloudConfigTemplatesContractTest`。
2. **双轨前端 Vitest 测试**：
   - 自研端 `tests/extensions/extScreenViews.spec.ts`：覆盖 `56000` 视图解析、`meta.noLayout: true` 全屏路由、`useWebSocket` / `AtengGridReadonlyRenderer` / `AtengScaleBox` 集成、设计器预览、投屏两步解锁与超管切租户回跳；
   - VBen 端 `apps/web-solid/src/modules/ext-screen/__tests__/ext-screen.spec.ts`：覆盖列表 + JSON 导入导出 + 只读 CSS Grid 像素公式对齐 + `@vueuse/core` WS 适配 + 零 `@atengk/*` / `gridstack` 依赖检查。
3. **全栈双端双态 `e2e/` 与 `customize.sh --mode full` 引用计数裁剪回归**：
   - **`ext=off`**：`2000` 下无 `56000 实时大屏`、`/admin/ext/screen/**` 与 `/public/ext/screen/**` 均未挂载/拒止；
   - **`ext=on`（单体 + Cloud 三壳双态，自研 + VBen 双端）**：① 自研端新建套用模板大屏 ➔ 设计器拖拽修改并按需预览 ➔ 保存并发布 ➔ 打开全屏运行态验证 WS 连接成功且 URL 无长效 `satoken-admin`（并验证演示指标实时推流刷新）；② VBen 端打开同一发布大屏运行态验证同构渲染；③ 创建带口令分享 ➔ 校验完整链接一次性弹出与无口令请求 `meta` 不泄露画布 ➔ 5 次错口令触发锁定 ➔ 正确口令解锁打开 `/screen/share/:shareToken` 并验证 2 秒内收到 WS 实时数据；④ 后台撤销分享/下线大屏 ➔ 验证投屏页面毫秒级断连切至停播提示 ➔ 重新发布验证历史未撤销分享恢复；⑤ 验证 `realtime-enabled=false` 时双端运行态静默走 HTTP 轮询正常刷新；⑥ 验证超管切租户后 WS 立即断开并回跳列表页；
   - **`customize.sh --mode full` 四态组合裁剪回归**：① 单裁 `notice`（保留 `screen`：验证 `ateng-boot-realtime`、`REALTIME_SHARED_*`、`guards.mjs` 与大屏编译运行全绿）；② 单裁 `screen`（保留 `notice`：验证 `ateng-boot-realtime`、`notice` SSE 完好、`@atengk/{grid-layout-vue,echarts-vue}` 与 `echarts` 从自研端精准移除）；③ 同时裁剪 `notice` 与 `screen`（引用计数归零：验证 `ateng-boot-realtime`、`REALTIME_SHARED_*` 与全套实时代理净除，且 `guards.mjs` 零误报）；④ 全部保留下完整通过。

---

## 8. 有序实施工单拆解（Tickets `T0 ~ T7`）

| 顺位 | 工单标题与归属仓 | 前置依赖 | 核心交付物与完成后准入线 |
| :---: | :--- | :---: | :--- |
| **`T0`** | **上游底座 `B54`/`B57`、`C14`/`C16` 与 `U26~U28` 本地联调就绪**（外部底座） | 无 | ✅ **本地联调已就绪**：`ateng-boot` `1.2.2-SNAPSHOT`、`ateng-cloud` `1.1.2-SNAPSHOT` 与 `ateng-ui` Yalc 已刷新就绪（外部底座源码维持只读；合入 `main` 前仍须待三底座正式发版锁回正式版本号） |
| **`T1`** | **共享内核指标 SPI、拦截器排除、日志脱敏与 ArchUnit 守卫**（`ateng-solid-server`） | `T0` | `common` 新增 `io.github.atengk.solid.common.spi.screen.*` 与 `ScreenCommonAutoConfiguration`（`NoopScreenMetricPublisher`）；`security` 排除 `/admin/ext/screen/ws`；`bootstrap`/`cloud-system`/`nacos` 追加 `passcode`/`shareToken`/`shareAccessToken` 脱敏；`ArchitectureGuardTest` 增补 `/public/ext/screen/**` 必标 `@Anonymous` 守卫 |
| **`T2`** | **`ateng-boot-realtime` 从 `ext-notice` 解耦与双扩展示意前置适配**（`ateng-solid-server`） | `T1` | `ext-notice` POM 改 `<optional>true</optional>`、`bootstrap`/`cloud-system` POM 建 `REALTIME_SHARED_DEP`、YAML/Nacos 拆出 `REALTIME_SHARED_CFG`；落地 `ExtNoticeEnvironmentPostProcessor` 布尔 OR 推导、加固 `SseNoticeChannelSender`、更新 `ext-notice` 三组契约/集成测试验证四态解耦 |
| **`T3`** | **`ateng-solid-ext-screen` 后端全栈与网关三路由/Nacos 装配**（`ateng-solid-server`） | `T2` | 新建 `ateng-solid-ext-screen`（双库 MySQL/PG DDL + `56000~56007` 种子、`ScreenSchemaValidator`、管理/公开控制器、两步解锁与防爆破、`share:{shareId}` 跨节点踢断、`ScreenRealtimeGroupAuthProvider`、`1s` 去重单点采样 + `3s` 隔离超时 + `LATEST_ONLY` 合流、4 演示指标与 1 套开箱模板、`ExtScreenEnvironmentPostProcessor` & `ProdFailFastGuard`）；挂载 `bootstrap` & `cloud-system`；配置网关三路由、`anonymous-only-paths`、`512KB` 大帧、Nacos 模板、契约测试与模块 `CONTEXT.md` |
| **`T4`** | **自研管理端 `modules/ext-screen/`（设计器 + 运行态 + 投屏）与代理放行**（`ateng-solid-admin-web`） | `T3` | `permission.ts` 补齐 `meta.noLayout: true`、`package.json` 补齐 `U27/U28/echarts`；`default.conf.template` & `vite.config.ts` 补齐 `EXT:SCREEN_PROXY`；落地列表/全屏设计器/全屏运行态/投屏页（`U26~U28`、`realtimeEnabled` 降级、切租户回跳）与 Vitest 测试 |
| **`T5`** | **VBen 生态端 `modules/ext-screen/`（列表 + 同构只读运行态 + 投屏）与代理放行**（`ateng-solid-admin-web-vben`） | `T3` | 严守 `ADR-0010` 零 `@atengk/*`/`gridstack`；`default.conf.template` & `vite.config.ts` 补齐 `EXT:SCREEN_PROXY`；落地列表（含 JSON 导入导出与分享管理）、同公式 CSS Grid 只读运行态、`@vueuse/core` WS 适配、`echarts ^6.1.0` 与投屏页及 Vitest 测试 |
| **`T6`** | **Compose 围栏与 `extensions-manifest.mjs`/`guards.mjs` 引用计数裁剪升级**（根仓 + 分发各子仓） | `T3`–`T5` | `deploy/compose/.env.example` 增加 `EXT:SCREEN_COMPOSE`；`extensions-manifest.mjs` 新增 `SHARED_FOUNDATION_ASSETS`（`realtime` 归属 `['notice', 'screen']`）与 `id: 'screen'`，`guards.mjs` 升级归零剥离，`workspace.sh sync-tools` 分发并跑通 4 种组合 `--mode full` 裁剪回归 |
| **`T7`** | **全栈 `e2e/` 闭环验收与文档 1:1 逆向沉淀**（全仓） | `T6` | 落地 `ext-screen` E2E 全栈测试（`ext=off` + `ext=on` 单体/Cloud 双端全闭环，含两步解锁、5 次锁定、WS 实时刷新、撤销瞬断、下线/重发布与降级轮询）；全量门禁全绿后按 [`documentation-specification.md`](../agents/documentation-specification.md) 补齐 `ateng-solid-ext-screen/README.md` 并刷新子仓/根仓 `llms.txt` |

---

## 9. 领域词汇表定稿锚点（供 `T3` 建模块时落盘 `CONTEXT.md`）

> 以下术语经两轮 `/grill-with-docs` 访谈定稿；随 `T3` 创建 `ateng-solid-ext-screen/CONTEXT.md` 时原样落盘，严禁漂移至 `_Avoid_` 反模式词：

**实时大屏 (Realtime Screen)**:
基于固定基准设计分辨率（默认 `1920x1080`）、24 列栅格与 6 类标准可视化卡片构成的可编排监控看板聚合根，严格通过受管白名单指标取数并支持实时 WebSocket 推流或降级轮询展示。
_Avoid_: 在系统中使用任意 SQL 报表、自由代码看板或将大屏混同为 JVM/OS 运维监控页

**画布草稿与已发布快照 (Draft Schema vs Published Snapshot)**:
物理分离存储于 `ext_screen` 的两份版本化画布 JSON（`draft_schema_json` 与 `published_schema_json`）：设计器编排始终作用于草稿并递增 `draft_version`，显式发布后方同步至只读已发布快照供运行态与投屏分享消费。
_Avoid_: 编辑保存直接覆盖线上正在投屏的画布配置，或在未发布草稿上直接开放匿名分享

**白名单指标提供者 (Whitelisted Metric Provider)**:
系统内部或二开业务模块通过实现 `SolidMetricDataProvider` SPI 向大屏注册的安全指标源，显式声明 `metricCode`、5 种规范数据形态、合法参数 Schema 及最小采样间隔下限（`>= 1s`）。
_Avoid_: 允许后台配置裸 SQL、SpEL 表达式、任意外部抓取 URL 或原生 ECharts `option` 脚本回调

**屏幕订阅群组 (Screen Subscription Group)**:
由客户端在 WS 建连后通过 `$subscribe` 加入的屏幕级受管群组（`screen:{tenantId}:{screenId}:{published|draft}`），经 `ScreenRealtimeGroupAuthProvider` 执行 Fail-Closed 校验后承载该屏全部卡片的合流推流。
_Avoid_: 客户端按单张卡片或参数自由拼接群组名订阅，或在服务层使用 `RoomManager` 命名

**受控投屏分享 (Controlled Screen Share)**:
面向免登录大屏展示场景创建的单向哈希凭证分享记录（`ext_screen_share`），仅持久化 `token_hash` 与加盐口令哈希、完整投屏链接仅创建时一次性展示，逻辑主体编码为 `share:{shareId}` 以支持撤销或下线时全集群瞬断。
_Avoid_: 可逆存储并允许二次查询明文分享链接，或允许草稿态/下线态大屏继续被公开访问

**两步投屏解锁与只读访问票据 (Two-Step Share Unlock & Access Token)**:
公开投屏端统一遵循的 `GET /meta ➔ POST /unlock` 安全访问协议：通过解锁校验后颁发的短效只读 `shareAccessToken`（`X-Screen-Share-Token`）与 15 秒一次性 `rtkt_` WS 票据，分别用于快照轮询、WS 建连及断线重换票，并随分享撤销或大屏下线同步驱逐失效。
_Avoid_: 无口令场景跳过解锁直接用长效 `shareToken` 建连 WS，或允许绕过过期与撤销校验继续轮询快照

**跨屏去重单点采样 (Deduplicated Single-Node Metric Sampling)**:
后台调度器先检查屏幕群组在线观众数（`0` 人零查库零广播），再对到期活跃卡片按 `(tenantId, metricCode, paramsHash)` 跨屏合并并以 Redisson 非阻塞短锁在集群内单点采样、带 3 秒单指标超时隔离与 `300ms` `LATEST_ONLY` 合流推送的采集机制。
_Avoid_: 无观众时持续定时空转扫库、多副本节点重复采样同一指标，或使用 `MessageAggregator`/`DebounceBuffer` 命名

**共享实时基础设施 (Shared Realtime Foundation)**:
被剥离出单个业务扩展独占、由 `notice` 与 `screen` 共同按需消费的 `ateng-boot-realtime` 底座及其幂等布尔 OR 开关推导与脚手架 `SHARED_FOUNDATION_ASSETS` 引用计数裁剪机制，确保单裁任一扩展零误杀且仅在双裁归零时净除。
_Avoid_: 强迫运维额外手动配置第三个公共总开关，或在扩展清单中由单一扩展独占绑定共享底座导致裁剪误伤
