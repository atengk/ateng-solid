# Phase 2 Wave 3 / P2-3 企业动态多语言国际化治理（`ext-i18n`）三大底座与全端接缝一手调研报告

> **调研基准日**：`2026-12-16`  
> **对应议题**：`ateng-solid` #273（`ext-i18n` 企业动态多语言国际化治理）  
> **各仓当前分支与基线**：
> - `ateng-boot`：`dev` @ `af4e1993`（`ateng-boot/pom.xml` 父版 `1.2.1`；`ateng-solid-server/pom.xml` 消费 `1.2.2-SNAPSHOT`）
> - `ateng-cloud`：`dev` @ `89db00e`（`ateng-solid-server/pom.xml` 消费 `1.1.2-SNAPSHOT`）
> - `ateng-ui`：`dev` @ `239f49c`
> - `ateng-solid`：`dev` @ `0007ccb`
> - `ateng-solid-server`：`dev` @ `bb8988d`
> - `ateng-solid-admin-web`：`dev` @ `7ed92a3`
> - `ateng-solid-admin-web-vben`：`dev` @ `a83976e`
>
> **号段与清单接续基准**（核实 `docs/agents/contracts.md` 与 `docs/specs/foundation-enhancements-checklist.md#L667,#L809,#L1139`）：
> - `ateng-boot` 错码：现已占用至 `67001 ~ 67999`（`ateng-boot-oauth2-server` `OAuth2ServerResultCode.java`），**`68001 ~ 68999` 空闲**（拟分配给新建底座 `ateng-boot-i18n`）；
> - `ateng-solid` 业务错码：现已占用至 `122000 ~ 122999`（`ext-sso-server`），**`123000 ~ 126999` 空闲**；
> - `ateng-solid` `sys_menu` 确定性种子：现已占用至 `61000 ~ 61999`（`ext-sso-server`），**`62000 ~ 65999` 空闲**；
> - `ateng-solid` 扩展 Flyway 执行顺位：现 **`220+` 空闲**（遵循 `ExtensionFlywayConventions` 独立历史表与 `{vendor}` 多方言规范）；
> - 底座增强清单现行编号：已登记至 `[B72]` / `[C21]` / `[U37]`，本次接续 **`[B73+]` / `[C22+]` / `[U38+]`**。
>
> **既定范围与前置裁出边界**：
> - **范围内**：新建纯技术通用底座 **`ateng-boot-i18n`**（动态 `MessageSource`、L1+L2 Redis 缓存与 Pub/Sub 集群失效、`Accept-Language` 解析、异常与校验消息翻译 SPI）+ 业务治理扩展 **`ext-i18n`**（多租户“平台基线 `tenant_id=0` 兜底 + 租户定制覆写”语种/词条治理、缺失译文筛查、JSON/Excel 导入导出、ETag 增量下发）+ 双轨管理端顶栏语言切换器、`Accept-Language` 透传与动态词条运行时热合并；
> - **前置裁出**：**不做** `ateng-solid-admin-web` 既有第一阶段与 Wave 1~3（P0/P1）存量页面的全量静态中文抽取改造；**严禁修改** `sys_menu`、`sys_dict_data` 等内核表 DDL 新增多语言列。

---

## 核心调研结论摘要

1. **`ateng-boot` 缺泛用动态国际化底座且 `EnumDictionaryRegistry` 存在缓存无法热刷新硬缺口**：
   - `ateng-boot-web` 既未自动装配 `LocaleResolver`（`AtengWebAutoConfiguration` 无相关 Bean），`GlobalExceptionHandler`（`#L107-L165,#L198-L263`）也仅注入 `GlobalExceptionCustomizer` 而无 `MessageSource` 翻译管线，`BusinessException`（`#L23-L40`）缺参数占位符载体 `args`；`AsyncContext`（`#L181-L241`）未捕获 `LocaleContextHolder`。
   - `EnumDictionaryRegistry`（`#L43-L59,#L278-L347`）已内置基于 `MessageSource` 与 `enum.{SimpleName}.{NAME}` 的本地化缓存 `localizedDictCache`，但**从未暴露失效刷新接口**，动态修改枚举译文后无法在线生效；`ateng-boot-excel` 的 `I18nHeadWriteHandler`（`#L37-L38,#L101-L226`）则已完备消费 Spring `MessageSource`，可直接复用新建 `ateng-boot-i18n` 的动态词条源。
2. **`ateng-cloud-dubbo` 遗漏 `LocaleContextHolder` 跨服透传，且 `cloud-auth` 须依托共享 Redis L2/PubSub 在零 DB 红线下复用动态错误译文**：
   - `DubboContextPropagationFilter`（`#L45-L55,#L84-L184`）仅透传 `TRACE_ID`、`USER_ID`、`TENANT_ID` 等上下文，**未透传 `LocaleContextHolder`**，导致 `cloud-auth -> cloud-system` 调 `getRouteMenusByUserId` 时丢失终端语种；`GatewayCryptoFilter`（`#L574-L596`）已放行 `304 NOT_MODIFIED`，而 `GatewaySignGuardFilter`（`#L613-L624`）未排除 `304`/`204`。
   - `CloudAuthArchitectureGuardTest`（`#L42-L67`）禁止 `ateng-solid-cloud-auth` 接入数据库或 `system` 实现，且 `CloudExtensionCatalogProvider.listBeforeLoginDescriptors()`（`#L80-L89`）**严禁在登录前发起 Dubbo RPC**。因此 `cloud-auth` 与 `cloud-system` 须借助 `ateng-boot-i18n` 共用同一 Redis L2 词条空间与 Pub/Sub 失效通道共享错误码/登录态译文；未登录前语种列表与公共词条包若归口 `cloud-system` 对外暴露，需经独立匿名端点探测或切分轻量 `auth` 侧描述符后方可联动登录页展示。
3. **双轨前端呈现“VBen 就绪但存在全量覆写覆盖风险、自研端零 i18n 依赖需最小接缝”格局**：
   - **VBen 端（`ateng-solid-admin-web-vben`）**：`api/request.ts`（`#L65,#L382-L385`）与 `bootstrap.ts`（`#L71`）已自动注入 `Accept-Language` 请求头；`@vben/locales`（`i18n.ts#L22-L314`）及 `setSupportLanguages`（`languages.ts#L81-L118`）完备，但 `i18n.ts#L212` 在切换语种时调用 `setLocaleMessage` **全量覆写**目标语言包，且 `preferences.ts#L44` 默认关闭了原生 `languageToggle`，`ext-i18n` 必须挂入 `createAppMessageLoader` / 切语钩子并用 `mergeLocaleMessage` 热合并。
   - **自研端（`ateng-solid-admin-web`）**：无 `vue-i18n`，`main.ts`（`#L4,#L42`）与 `App.vue`（`#L3,#L14`）硬编码 Element Plus `zhCn`，`utils/http.ts`（`#L223-L229`）与 `@atengk/core` `interceptors.ts`（`#L154-L171`）均未注入 `Accept-Language`。同时 `@atengk/element-plus` 组件目录内存在较多硬编码中文提示（如 `AtengTable` 工具栏/批量栏、`AtengUpload`、`AtengExcelFeedback`）且无全局 `locale` 注册体系。在严守“不重构存量页面中文”边界下，自研端与 `@atengk/core` 仅需补齐 `Accept-Language` 注入、`ElConfigProvider` 动态响应与轻量运行时词条桥接。
4. **“零改核表 DDL”前提下的菜单/字典多语言必须在读侧边缘收敛，严禁污染管理态 CRUD 与平台单语种缓存**：
   - `sys_menu.title`（`V1.0.0__system_init_schema.sql#L61`）与 `sys_dict_data.dict_label`（`#L105`）禁止扩列。`SysMenuService` 与 `SysDictQueryService.pageDictData` 等管理态接口须保留原文供编辑维护；仅 `RemotePermissionServiceImpl.toRouteMenuDTO`（`/admin/auth/routes`）与 `SysDictController.listDataByType`（`/system/dict/data/type/{dictType}`）在读侧或缓存包装层按当前 `Locale` 映射 `menu.{id}.title` / `dict.{dictType}.{dictValue}`，并严格避免把某语种译文回写进无语种键的 `DictDataCache`（`dict:{dictType}`）。

---

## 一、`ateng-boot` 底座核查与新建 `ateng-boot-i18n` 通用设计

### 1.1 现有模块（`core` / `web` / `excel` / `redis`）多语言现状与缺口实证

1. **`ateng-boot-core` 异常、响应与异步上下文原语**：
   - `IResultCode.java#L11-L25` 仅定义 `Integer getCode()` 与 `String getMsg()`，缺失规范化消息键（如 `codeKey`）或显式前缀约定；`CommonResultCode.java#L14-L95`（`200` ~ `40003` 共 14 个标准错误码）均为硬编码中文默认 `msg`。
   - `BusinessException.java#L23-L40,#L90-L96,#L150-L168` 仅维护 `code`、`msg`、`resultCode`、`writableStackTrace`、`traceId`，构造期静态调用 `resolveMessage` 固话文本（`customMsg != null ? customMsg : resultCode.getMsg()`），**不携带可延迟国际化的消息键 `i18nKey` 与格式化参数 `Object[] args`**。
   - `Result.java#L43-L73,#L343-L350` 对外 JSON 契约固定为 `{ code, msg, data, timestamp, success, traceId }`，其中 `msg` 由构造/静态工厂直接写入，适合在不改协议结构的前提下于响应切面或异常处理器出口改写 `msg`。
   - `AsyncContext.java#L14-L23,#L181-L241,#L266-L284` 仅快照恢复 `MDC`、`UserContextHolder`、`TenantContextHolder` 及通过 Spring/`ServiceLoader` 收集的 `AsyncContextSnapshotProvider`；全仓检索现有 5 个 `AsyncContextSnapshotProvider` 实现（`datasource`、`job-xxl`、`mybatis-plus`、`sms`、`storage`），**均未覆盖 `LocaleContextHolder`**，异步任务/异步操作日志切面内调用翻译会回退为 JVM 默认 `Locale`。
   - `MessageHeaderConstants.java#L18-L43` 定义了 `TRACE_ID`、`TENANT_ID`、`USER_ID`、`IGNORE_TENANT`、`SEND_TIMESTAMP`、`BIZ_KEY`，缺失跨中间件透传语言的 `ACCEPT_LANGUAGE` / `LOCALE` 标准常量。

2. **`ateng-boot-web` 异常处理器、Locale 解析与静态枚举字典**：
   - **缺失自动 `LocaleResolver`**：核查 `AtengWebAutoConfiguration.java#L185-L194,#L265-L269` 与 `WebProperties.java#L597,#L670-L716`：Web 自动装配注册了 `GlobalExceptionHandler` 与条件化 `ShallowEtagHeaderFilter`（`ateng.boot.web.etag.enabled=false` 默认关闭），**未注册 `AcceptHeaderLocaleResolver` 或任何可配置 `LocaleResolver` / `LocaleChangeInterceptor`**，依赖 Spring Boot 默认 `AcceptHeaderLocaleResolver`（无支持语种白名单校验、无自定义 `X-Locale` / Query 回退、无线程安全区域归一化）。
   - **`GlobalExceptionHandler` 无翻译 SPI 且含硬编码中文**：`GlobalExceptionHandler.java#L107-L165` 仅注入 `List<GlobalExceptionCustomizer> customizers`，`handleBusinessException`（`#L152-L165`）直接将 `e.getCode()` 与 `e.getMsg()` 传入 `Result.fail(...)` 与 `finalizeErrorResult(...)`；Bean Validation 异常（`MethodArgumentNotValidException` `#L198-L206`、`HandlerMethodValidationException` `#L215-L226`、`BindException` `#L235-L243`、`ConstraintViolationException` `#L252-L263`）直接抽取 `getDefaultMessage()`（`#L222,#L510`）或 `getMessage()`（`#L259`）；参数缺失/类型不匹配/超时降级（`#L62-L64,#L278,#L298,#L314,#L330,#L450`）仍直接拼接中文字符串。
   - **`EnumDictionaryRegistry` 已半步国际化但无法在线刷新**：`EnumDictionaryRegistry.java#L43-L59,#L80-L83,#L278-L347` 已实现 `MessageSourceAware` 并维护容量上限为 `64` 的 `localizedDictCache`（`ConcurrentHashMap<Locale, Map<String, List<OptionItem<Object>>>>`），按 `"enum." + clazz.getSimpleName() + "." + ((Enum<?>) constant).name()`（`#L325`）结合 `LocaleContextHolder.getLocale()`（`#L342`）查询译文；但该缓存仅在 `setMessageSource`（`#L82`）、`scanAndRegister`（`#L133`）与 `register`（`#L158`）时清空，**既无公共 `clearLocalizedCache()` 方法，也未监听任何缓存失效事件**，一旦词条在运行时经管理端动态修改，静态枚举接口 `/system/enums/**` 将永久返回旧缓存。

3. **`ateng-boot-excel` 国际化表头复用现状**：
   - `I18nHeadWriteHandler.java#L37-L38,#L101-L226` 已支持表头注解占位符 `{i18n:code}` 与 `{i18n:code:default}`，运行时按 `LocaleContextHolder.getLocale()` 调用注入的 `MessageSource`（若未显式传入则经 `SpringUtil.getBean(MessageSource.class)` 获取）；`AtengExcelAutoConfiguration.java#L31-L39` 显式声明 `@AutoConfigureAfter(... "org.springframework.boot.autoconfigure.context.MessageSourceAutoConfiguration")`。若将动态 `MessageSource` 作为 Spring 主 `@Primary` Bean 暴露，`ateng-boot-excel` **零改动即可直接消费动态译文**（前提是同步补齐 `AsyncContext` 对 `LocaleContextHolder` 的异步透传，保障异步导出线程可读取发起人的请求语种）。

4. **`ateng-boot-redis` 发布订阅与两级缓存原语评估**：
   - `RedisMessagePublisher.java#L42-L121` 与 `ChannelTopicBootstrap.java#L168-L242` 已支持动态 `publish(channel, message)`、`subscribe(channel, listener)` 及 `@ChannelTopicListener`（自带 `ContextCopyingTaskDecorator`），可直接承载集群节点间的词条缓存增量/全量失效广播。
   - `TwoLevelCacheManager.java#L54-L68,#L143-L198` 已提供 Caffeine/LRU L1 + Redis L2 + Redis Pub/Sub（默认 `topic = "ateng:cache:evict:topic"`，带 `instanceId` 回环过滤 `#L178`）能力，但是 `DefaultTwoLevelCache.java#L117,#L182-L248` 直接强依赖 `RedisTemplate`（Redis 故障时无自动降级），且受 `ateng.boot.redis.two-level.enabled=true` 门控。作为纯技术基础组件，`ateng-boot-i18n` 更适合采用**“L1 本地受控内存（`ConcurrentHashMap` / `Caffeine`）+ 可选 Redis Hash/版本键读兜底 + Redis Pub/Sub 失效通知 + `I18nMessageLoader` SPI + `spring-messages` 静态回退”**，确保脱离 Redis 也能独立运行并通过纯单机离线单测。

---

### 1.2 新建纯技术通用底座 `ateng-boot-i18n`（`68001 ~ 68999`）抽象边界与 SPI 设计

核查 `ateng-boot/pom.xml`、`ateng-boot-bom/pom.xml`、`ateng-boot-all/pom.xml` 及近期新增模块 `ateng-boot-oauth2-server`（错码 `OAuth2ServerResultCode` 占用 `67001 ~ 67999`）：新模块 **`ateng-boot-i18n`** 必须严格恪守“**零 `ateng-solid` 专属表结构、零租户业务逻辑硬编码、可独立离线单测**”准则。

#### （1）模块定位与可选依赖装配图谱

- **坐标**：`io.github.atengk:ateng-boot-i18n`，纳入 `ateng-boot/pom.xml`、BOM 与 `ateng-boot-all`（仅作依赖管理，错码分配独立分段 **`68001 ~ 68999`**）。
- **强依赖**：仅 `ateng-boot-core` 与 `spring-boot-autoconfigure`；**可选依赖（`<optional>true</optional>`）**：`spring-web` / `spring-webmvc`、`ateng-boot-web`、`spring-data-redis` / `ateng-boot-redis`、`jakarta.validation`。
- **装配条件**：通过 `ateng.boot.i18n.enabled`（默认 `true`）控制；若容器中已有自定义 `MessageSource` 且非 `ateng-boot-i18n` 管理或显式禁用，提供合理 `@ConditionalOnMissingBean` / `@Primary` 开关及 fallback delegate 包装既有 `ResourceBundleMessageSource`（保留 `classpath:messages` 静态资源兜底）。

#### （2）核心纯技术原语与 SPI 清单

| 层级 | 组件 / SPI 拟定接口 | 核心职责与零硬编码边界 |
| :--- | :--- | :--- |
| **错码段** | `I18nResultCode`（`68001 ~ 68999`） | 仅保留通用技术级错码（如无效 Locale 标签、消息加载源异常、模板格式化参数越界等），不包含业务域语义 |
| **语种解析** | `AtengLocaleResolver` + `I18nProperties` | 基于 `Accept-Language` / 可选自定义头（如 `X-Locale`）/ 可选 Query 参数解析 `Locale`，支持**语言标签归一化**（如 `zh_cn`/`zh-Hans-CN` -> `zh-CN`）、支持语种白名单、默认兜底 `Locale` 与**Locale 回退链**（如 `fr-CA -> fr -> en-US -> zh-CN`） |
| **数据加载 SPI** | `I18nMessageLoader` | `@FunctionalInterface` 或标准 SPI：`Map<String, String> loadMessages(String scope, Locale locale)` + `String getVersion(String scope, Locale locale)`；由上层应用自由决定从 DB、配置中心、Redis 或多租户规则加载，底座自身**零 JDBC/MyBatis 依赖** |
| **隔离作用域 SPI** | `I18nScopeResolver` | 默认返回 `"default"`（无状态单作用域）；多租户应用可通过实现该 SPI 将当前请求租户映射为组合作用域或回退链（如 `[tenantId, "0"]`），从而使底座实现**平台兜底 + 租户覆写**语义而完全不知晓 `TenantContextHolder` 具体业务概念 |
| **多级缓存消息源** | `DynamicMessageSource`（继承 `AbstractMessageSource`，实现 `HierarchicalMessageSource`） | 1. 维护 L1 本地缓存（`scope + locale` -> 不可变词条 Map + 版本号/ETag 摘要）；<br>2. 可选桥接 `StringRedisTemplate` 实现 L2 跨实例共享（使用独立 Hash/String 键前缀，如 `ateng:i18n:{scope}:{locale}`，避免强制依赖业务实体）；<br>3. 未命中动态源时自动委托父级静态 `MessageSource`（保留 Spring Boot 原生 `messages_*.properties` 兜底）；<br>4. 暴露 `invalidate(scope, locale)` / `invalidateAll()` 并发布容器事件 `I18nCacheInvalidatedEvent` |
| **集群失效同步** | `I18nInvalidationBroadcaster` | 若装配 `ateng-boot-redis` `RedisMessagePublisher` / `RedisMessageListenerContainer`，自动订阅与广播 `scope + locale` 失效事件（携带 `instanceId` 防自回环，复用 `ateng-boot-redis` 同类模式）；无 Redis 时退化为本地事件通知 |
| **异常/结果翻译 SPI** | `I18nErrorTranslator` / `ErrorMessageResolver` | 挂载至 `ateng-boot-web` `GlobalExceptionHandler`（通过 `ObjectProvider<ErrorMessageResolver>` 零破坏扩展）：支持三种渐进解析协议：<br>1. `code` 约定键：`error.{code}`（允许自动匹配 `IResultCode`/`BusinessException` 数字错码）；<br>2. 显式键标记：`i18n:{code}` 或 `{i18n:code:defaultMsg}`；<br>3. Bean Validation `ConstraintViolation` / `FieldError` 消息键提取与 `{0}`/`{field}` 占位符渲染 |
| **异步上下文透传** | `LocaleAsyncContextSnapshotProvider` | 实现 `ateng-boot-core` `AsyncContextSnapshotProvider`，在 `AsyncContext.capture()` / `restore()` 中自动捕获并恢复 `LocaleContextHolder.getLocaleContext()`（供 `ateng-boot-excel` 异步导出、`@Async` 邮件通知、`OperateLogAspect` 等异步场景精确感知原请求语言） |

---

## 二、`ateng-cloud` 跨服与网关透传核查

### 2.1 `ateng-cloud-gateway`：请求头过滤、匿名开放路径与 ETag/304 兼容

核查 `ateng-cloud-gateway` 核心过滤器与配置属性：

1. **`Accept-Language` 与条件请求头透传（安全可用）**：
   - `GatewayHeaderSanitizeFilter.java`（#L1-L177）依据 `AtengGatewaySecurityProperties.java#L39-L49,#L80-L88` 清洗列表，仅剥离客户端伪造的内部信任头（`X-User-Id`、`X-Tenant-Id`、`X-Ignore-Tenant`、`Same-Token` 等），**不会误删 `Accept-Language`、`If-None-Match`、`If-Modified-Since`、`ETag`**。
   - `GatewayConstants.java#L12-L151` 尚未收录 `Accept-Language` / `X-Locale` / `ETag` 常量，后续若需在网关全局异常处理 `GatewayGlobalExceptionHandler` 中做国际化或统一定位，建议补充常量。
2. **公开语言包接口匿名放行与防会话污染（`SaTokenGatewayFilter`）**：
   - `SaTokenGatewayFilter.java#L129-L172` 区分了两条路径配置：`anonymousOnlyPaths`（优先判定，命中后剥离并禁止 `satoken` 会话向下游传递）与 `excludePaths`（未登录可直接放行；若携带合法令牌仍会透传登录态与 `X-Tenant-Id`）。
   - **关键设计提醒**：未登录态拉取语言列表或登录页公开词条时若仍希望支持多租户识别（或仅依赖域名/Header `X-Tenant-Id`），不可放入会清空会话头的 `anonymousOnlyPaths`，应使用后端 `@Anonymous` + 网关 `excludePaths`（参考 `ateng-solid-cloud-gateway/src/main/resources/application.yml` 对 `/admin/auth/login-config`、`/admin/auth/captcha` 的放行方式）；反之若仅对外提供无会话静态字典则可评估匿名白名单。
3. **动态语言包 `ETag` / `304 Not Modified` 在网关安全过滤器链中的兼容性缺陷**：
   - **`GatewayCryptoFilter`（已安全跳过）**：`GatewayCryptoFilter.java#L574-L596` 的 `shouldSkipResponseEncrypt` 显式放行了 `HttpStatus.NO_CONTENT`（204）、`HttpStatus.NOT_MODIFIED`（304）、`1xx`、`HEAD` 及未开启错误加密的 `4xx/5xx`，不会对 `304` 空响应体尝试加密破坏协议。
   - **`GatewaySignGuardFilter`（存在 `304`/`204` 漏跳风险）**：`GatewaySignGuardFilter.java#L613-L624` 的 `shouldSkipResponseSign` 仅判断了 `statusCode.value() >= 400`、流式/二进制 Content-Type 与 `Content-Disposition: attachment`，**未跳过 `204 NO_CONTENT` 与 `304 NOT_MODIFIED`**！若未来开放平台 `/open/**`（启用了响应签名）对外提供带 `ETag` 的 `304` 词条接口，空响应体可能触发异常签名或头部干扰。

### 2.2 `ateng-cloud-dubbo`：`LocaleContextHolder` 丢失与跨服 `BusinessException` 译文策略

核查 `ateng-cloud-dubbo` 上下文透传与异常处理链：

1. **【高优先级通用缺口】`DubboContextPropagationFilter` 完全漏传 `LocaleContextHolder`**：
   - `DubboContextPropagationFilter.java#L45-L55,#L84-L184` 与 `AtengDubboContextProperties.java` 仅读写与清理 `TRACE_ID`、`USER_ID`、`TENANT_ID`、`IGNORE_TENANT`、`TRAFFIC_TAG`、`TRAFFIC_LANE`、`TRAFFIC_RULE`、`TX_XID`。
   - **受影响真实链路**：在 Cloud 模式下，前端向 `ateng-solid-cloud-auth` 发起 `GET /admin/auth/routes`（带有 `Accept-Language: en-US`），`AuthService` 通过 Dubbo Triple RPC 调用 `ateng-solid-cloud-system` 的 `RemotePermissionServiceImpl.getRouteMenusByUserId`（`#L133-L166`）。因 `DubboContextPropagationFilter` 未把 `LocaleContextHolder` 写入 `RpcContext` attachment 并于 Provider 端恢复，**`cloud-system` 线程中 `LocaleContextHolder.getLocale()` 永远退化为系统默认语种**，导致动态菜单翻译、远程调用校验错误译文全部失效！
2. **跨服务异常传播与双重翻译防踩坑**：
   - `AtengDubboExceptionFilter.java#L68-L93` 与 `DubboBusinessExceptionHandler.java#L27-L33` 会把 `BusinessException` 的 `code` 与 `msg` 原样跨 Triple RPC 传回消费端（如 `cloud-system` 抛 `SystemResultCode.DUPLICATE_RESOURCE` 给 `cloud-auth`）。
   - **重要边界**：当 `DubboContextPropagationFilter` 补齐 `Locale` 透传后，若 Provider 端异常未携带独立 `i18nKey` 而只在 `msg` 写入了定制中文（如 `"登录请求参数不能为空"` 或含动态参数的 `"不支持的认证授权模式: xxx"`），则 Consumer 端（`cloud-auth` / `gateway`）的 `GlobalExceptionHandler` 若再次按 `code` 覆盖 `msg`，会丢失动态参数或与 Provider 已翻译的文案形成错位。因此 `BusinessException` + `ateng-boot-i18n` 必须约定清晰的**翻译归属优先级与参数占位符保留契约**（详见第四章与 Grilling 议题）。

---

## 三、`ateng-ui` 与双轨前端 1:1 动态热加载接缝核查

### 3.1 `ateng-ui`（`@atengk/core` / `@atengk/vue` / `@atengk/element-plus`）底座核查

1. **`@atengk/core` 请求拦截与本地持久化能力**：
   - **缺少 `Accept-Language` 统一注入钩子**：`ateng-ui/packages/core/src/http/types.ts#L81-L156` 的 `HttpClientOptions` 与 `interceptors.ts#L154-L171` 仅自动注入 `authManager.getHeaders()` 与 `tenantManager.getHeaders()`，**没有 `localeProvider` / `getLocale` 配置项**，各业务前端若使用 `@atengk/core` 须自行外挂 Axios 请求拦截器或升级底座。
   - **响应错误消费契约**：`interceptors.ts#L350-L375` 优先抽取后端响应体的 `code`、`msg`、`message` 封装为 `BusinessException`，只要服务端基于请求头 `Accept-Language` 正确返回对应语种 `msg`，`@atengk/core` 即可直接透传展示。
   - **本地持久化就绪**：`ateng-ui/packages/core/src/cache/cache-storage.ts#L119-L150` 提供的 `CacheStorage` 支持命名空间、`localStorage` + 内存兜底与 TTL 控制，可直接用于前端按 `tenantId + locale` 持久化 ETag 与动态语言包快照（避免切页白屏闪烁或重复拉全量）。
2. **`@atengk/vue` 全局上下文**：
   - `ateng-ui/packages/vue/src/context/context.ts#L27-L35` 的 `DEFAULT_OPTIONS` 仅包含 `httpClient`、`authManager`、`tenantManager`、`superAdminRoles`、`defaultSize`、`autoConnectStream`、`autoConnectWebSocket`，缺少可选 `locale` / `onLocaleChange` 全局上下文联动。
3. **`@atengk/element-plus` 组件内置中文文案核查**：
   - 核查 `ateng-ui/packages/element-plus/src/installer.ts#L1-L60` 与全目录扫描：当前套件**没有任何内置 `locale` / `i18n` 配置提供者或文案字典**。
   - 多个通用高频组件模板存在硬编码中文，例如：
     - `AtengTable.vue#L1189-L1216,#L1327-L1481`：重试/空态默认文案、密度/刷新/斑马纹/全屏/还原/列设置 tooltips（`宽松`/`默认`/`紧凑`、`列展示`、`重置`）、多选提示栏（`已选择 X 项`、`清空`）均写死中文；
     - `AtengUpload.vue#L108`：内置文件校验错误提示硬编码中文；
     - 同理 `AtengExcelFeedback`、`AtengExcelExport`、`AtengQueryForm`、`AtengDialog`、`AtengFieldDiffTable`、`AtengSecretOnceDialog`、`AtengProLayout` 等均存在默认中文提示，仅局部暴露了单组件覆盖 Prop（如 `searchText`、`resetText`），缺乏统一轻量组件级 `AtengLocaleConfigProvider`（默认中文零破坏、传入词条覆写即国际化）。

### 3.2 `ateng-solid-admin-web`（Element Plus 自研端）最小接缝核查

1. **当前零 i18n 基础设施现状**：
   - `ateng-solid-admin-web/package.json#L25-L42` **未引入 `vue-i18n`**；
   - `ateng-solid-admin-web/src/main.ts#L4,#L42` 固定传入 `ElementPlus, { locale: zhCn }`，且 `src/App.vue#L3,#L14` 硬编码 `<el-config-provider :locale="zhCn">`，缺少响应式语种状态绑定；
   - `ateng-solid-admin-web/src/utils/http.ts#L223-L229` 创建 `adminHttpClient` 时未配置 `Accept-Language` 请求头；
   - `ateng-solid-admin-web/src/stores/permission.ts#L259-L288` 直接将 `/admin/auth/routes` 返回的 `menu.title` 写入路由 `meta.title`（无 `$t` 二次翻译转换）。
2. **扩展槽位核查（登录后已就绪，登录页顶栏暂无标准扩展槽位）**：
   - 登录后主框架 `src/layouts/AdminHeader.vue#L158-L160` 已通过 `<SolidSlotOutlet target="header-right" />` 开放顶栏右侧扩展位（当前 `ext-notice` 占位 `order: 10`、`ext-task-center` 占位 `order: 15`，见 `src/modules/ext-notice/index.ts#L25-L33` 与 `src/modules/ext-task-center/index.ts#L37-L45`），`ext-i18n` 可直接在 `header-right` 插入顶栏语言切换器。
   - **登录前缺缝**：`src/views/login/index.vue#L283-L290` 顶部右上角工具栏仅直接挂载 `<ThemeToggle />`，表单区虽有 `login-tab`、`login-extra`、`login-challenge`，但**顶栏未设 `SolidSlotOutlet`**。若需在登录页右上角提供语言切换，需由核心登录页补一个可控槽位或轻判断逻辑。
3. **不重构存量页面前提下的自研端最小接缝**：
   - 维持 `ext-i18n` 模块启用才展示语言切换器的扩展自治原则；
   - 引入轻量全局 `locale` Store / 响应式配置（默认 `'zh-CN'`），驱动 `App.vue` 的 `<el-config-provider :locale="currentElementLocale">`（`zh-CN` / `en` 等内置按需映射）与 `adminHttpClient` 请求头的 `Accept-Language`；
   - 提供轻量动态词条运行时（可选封装 `useI18n` / `$t` 挂件或按需引入轻量 `vue-i18n` 仅服务于登录态/公共壳、`ext-i18n` 模块自身及新开发扩展），切语时同步更新请求头并按需重新拉取 `/admin/auth/routes` 与失效字典缓存，**不对 Wave 1~3 存量静态中文页面做大范围重构**。

### 3.3 `ateng-solid-admin-web-vben`（VBen Antdv Next 端）1:1 动态热合并核查

1. **已具备的多语言基础设施（明显领先自研端）**：
   - **HTTP 请求头已打通**：`apps/web-solid/src/bootstrap.ts#L71` 与 `apps/web-solid/src/api/request.ts#L65,#L382-L385` **已通过 `getLocale: () => preferences.app.locale` 在每个请求自动注入 `Accept-Language` 请求头**！
   - **`vue-i18n` 引擎与扩展包深度合并机制**：`packages/locales/src/i18n.ts#L22-L314` 导出全局 `i18n`、`setupI18n`、`loadLocaleMessages`、`changeLocale`、`$t`、`$te`；`apps/web-solid/src/locales/extension-locales.ts#L54-L212` 实现 `createAppMessageLoader`，在加载本地核心 JSON 后自动深度合并 `ext-*/locales/**/*.json`；
   - **原生中文直写宽容度**：`apps/web-solid/src/locales/index.ts#L26,#L73` 定义了 `STANDARD_I18N_KEY_PATTERN`，使得路由或菜单 `meta.title`（`apps/web-solid/src/router/access.ts#L286-L292` 直接写入 `menu.title`）为中文原文时不会被 `vue-i18n` 报 `missingWarn`，而一旦为标准 key（如 `system.user.title` 或 `menu.1000.title`）则自动被 `$t` 翻译！
   - **动态支持语种列表能力**：`packages/@core/base/shared/src/constants/languages.ts#L81-L118` 已暴露 `setSupportLanguages(...)` 与 `onSupportLanguagesChange(...)`，可供 `ext-i18n` 在从后端拉取启用语种列表后动态刷新语言切换下拉选项；
   - **顶栏扩展槽位**：`apps/web-solid/src/layouts/basic.vue#L109-L114` 已提供 `#header-right-500` `<SolidSlotOutlet target="header-right" />`。

2. **VBen 端动态热加载必须绕开的 3 个源码级暗坑**：
   - **暗坑 1（全量覆写覆盖热合并）**：核查 `packages/locales/src/i18n.ts#L212`（`loadLocaleMessages` 内部）：每次切换语言或加载语言时，执行的是 `i18n.global.setLocaleMessage(lang, messages)`（**全量替换而非深度合并**）。若 `ext-i18n` 仅在应用启动时调用一次 `i18n.global.mergeLocaleMessage`，则在用户随后切换到另一门语言时，`setLocaleMessage` 会把后加载的动态词条彻底覆盖抹除！**正确接缝**是在 `apps/web-solid/src/locales/extension-locales.ts` 包装的 `loadMessages` 内部、或提供可注册的动态 `loadMessages` 钩子中先合并远端动态词条再交由 `setLocaleMessage`，并在管理端保存词条后实时调用 `mergeLocaleMessage` 热更新当前语种。
   - **暗坑 2（`widget.languageToggle` 开关与扩展裁剪冲突）**：`apps/web-solid/src/preferences.ts#L44` 当前显式设置了 `widget: { languageToggle: false }`，而 VBen 原生 `packages/effects/layouts/src/widgets/language-toggle.vue` 受该偏好开关控制且仅负责触发 `loadLocaleMessages`（不触发后端动态词条拉取、动态路由重建与表单/字典缓存刷新）。因此建议**继续保留原生 `languageToggle: false`**，由 `ext-i18n` 自身通过 `SolidSlotOutlet target="header-right"` 提供受扩展门禁控制、且内置“热拉动态词条 + 切语 + 触发 `refreshMenus`/清字典缓存”的统一切换器（或由登录页独立挂接）。
   - **暗坑 3（第三方库语言包与 `AppLocale` 类型映射局限）**：`apps/web-solid/src/locales/index.ts#L41-L58` 与 `languages.d.ts#L8` 仅静态声明了 `'zh-CN'` 与 `'en-US'` 两个第三方 adapter（`dayjs`、`antdv-next`、`vxe-table`），且 `languages.d.ts` 强类型绑定 `keyof typeof localeConfig.languages`。虽然 `prepareAdapters`（`locales/index.ts#L64-L66`）在找不到当前语言映射时会按 `fallbackChain` 回退到 `'zh-CN'`/`'en-US'` 不至于崩溃，但若企业动态新增第三语种（如 `'ja-JP'`、`'zh-TW'`），须设计优雅的第三方组件库 Locale Fallback / 动态映射规则。

---

## 四、`ateng-solid-server` 业务接缝核查

### 4.1 `ext-i18n` 归口、`cloud-auth` 共享与登录前能力暴露策略

1. **模块归口与 Cloud 架构守卫边界**：
   - `ext-i18n` 治理功能（语种管理、词条 CRUD、缺失检查、JSON/Excel 导入导出、ETag 语言包下发）天然归口于后端业务域服务（单体 `bootstrap` 同进程；Cloud 下归口 `ateng-solid-cloud-system`）。
   - 核查 `CloudAuthArchitectureGuardTest.java#L42-L67`：`ateng-solid-cloud-auth` 严禁依赖 Flyway、持久层及 `ateng-solid-system` 实现，但 `ateng-solid-cloud/ateng-solid-cloud-auth/src/main/resources/application.yml` 已接入 `ateng-boot-redis` 并开启 `two-level: enabled: true`（与 `cloud-system` 共享同一 Redis 集群）。
   - **`cloud-auth` 共享动态错误码与登录态译文最佳路径**：依托底座 **`ateng-boot-i18n`**！`cloud-system` 侧 `ext-i18n` 作为写入口将多租户/平台词条写入 DB 并同步维护 Redis L2 词条空间 + 广播 `ateng-boot-redis` Pub/Sub 失效通知；`cloud-auth` 仅编译依赖纯技术底座 `ateng-boot-i18n`（**零新增 DB/Flyway 依赖**），直接通过同一 Redis L2 只读词条缓存 + Pub/Sub 失效联动 `DynamicMessageSource` 实现零 RPC 毫秒级本地译文解析（必要时冷启动 Redis 未预热可配合可选 `RemoteI18nProvider` Dubbo 接口回源拉取一次）。
2. **登录前语种/公共词条暴露关键限制（`listBeforeLoginDescriptors`）**：
   - 核查 `AuthController.java#L48-L53`（`GET /admin/auth/login-config`）与 `CloudExtensionCatalogProvider.java#L80-L105`：`listBeforeLoginDescriptors()` **明确只读取 `cloud-auth` 本地 Spring 容器中的 `SolidExtensionDescriptor` Bean，绝不向 `cloud-system` 发起 Dubbo RPC**！
   - **由此推导出的明确架构约束**：
     - 如果 `ext-i18n` 仅部署在 `cloud-system`，则 `GET /admin/auth/login-config` 响应中的 `loginExtensions` **不会包含 `"i18n"`**！
     - 若需让登录页在未登录状态下精准得知 `ext-i18n` 已启用并加载启用的语种清单及登录页错误/按钮词条，存在两条合规路线（留待 Grilling 拍板）：
       - **路线 A（推荐，对齐 `ext-auth-social` / `ext-sso-server` 双包约定）**：将 `ext-i18n` 的核心纯描述符（或极轻量化 `ext-i18n-runtime` / `SolidExtensionDescriptor` + 只读匿名语言包消费能力）拆出供 `bootstrap` 与 `cloud-auth` 挂载（`exposeBeforeLogin = true`），从而让 `login-config` 原生透出 `i18n` 启用态与支持语种元信息；
       - **路线 B（单包归口 `cloud-system`）**：网关配置匿名放行 `GET /admin/i18n/public/bundle` 与 `/languages`（`@Anonymous`），登录页按需探测或由前端能力清单决定是否渲染语言切换。

### 4.2 零修改内核表 DDL 下的菜单、字典、枚举与业务错码翻译接缝

严格守护 `V1.0.0__system_init_schema.sql#L57-L84`（`sys_menu`）与 `#L102-L121`（`sys_dict_data`）不增改任何多语言列，逐一核查四大动态源的读侧接缝：

| 对象域 | 管理态接口（**严禁翻译，保持原文编辑**） | 运行态消费接口（**按请求语种动态映射**） | 既有源码关键制约与建议接入点 |
| :--- | :--- | :--- | :--- |
| **菜单标题** | `SysMenuService.listMenuTree` / `getDetail`（`#L74-L122`） | `AuthController.routes()`（`#L119-L123`）➔ `RemotePermissionServiceImpl.getRouteMenusByUserId` / `toRouteMenuDTO`（`#L133-L166,#L446-L464`） | 建议统一以确定性规范键 `menu.{id}.title`（或优先 `menu.{name}.title` / `menu.{id}.title`）查找 `MessageSource`，未配置对应语种译文时原样回退 `menu.getTitle()`。注意 `cloud-auth` 调 `RemotePermissionServiceImpl` 前需 `ateng-cloud-dubbo` 先透传 `LocaleContextHolder`！ |
| **动态字典标签** | `SysDictController.pageData` / `dataDetail`（`#L149-L165`） | `SysDictController.listDataByType`（`#L173-L177`）➔ `SysDictQueryService.listActiveDataByType`（`#L170-L227`） | **高危防踩坑**：`DictDataCache`（`DictDataCache.java`）当前以无语种 key `dict:{dictType}` 在 `TwoLevelCache` 中缓存 `List<DictDataVO>`（跨全租户共享平台基线）。**绝不可在 `loadActiveDataFromDb` 内直接覆盖 `dictLabel` 写入 `DictDataCache`**，否则首个请求语种会污染全系统缓存！应在 `DictDataCache` 返回副本后（或响应包装阶段）由扩展 SPI 按 `dict.{dictType}.{dictValue}` + 当前租户/请求 `Locale` 做只读视图复制与翻译回填。 |
| **静态枚举标签** | —（代码内定义） | `SysEnumController`（`#L44-L93`）➔ `EnumDictionaryRegistry`（`#L325,#L342`） | `EnumDictionaryRegistry` 已内建 `"enum." + SimpleName + "." + name()` 查找与按 `Locale` 隔离的 `localizedDictCache`，只要 `ateng-boot-web` 补齐 `clearLocalizedCache()` 并订阅 `ateng-boot-i18n` 的失效事件即可全自动动态生效，同时避免对未命中枚举重复破坏原有 fallback 文本。 |
| **业务错码与提示** | — | `GlobalExceptionHandler`（`#L152-L165,#L198-L263`） | 核查 `AuthService.java#L342-L351`、`AuthResultCode.java`、`SystemResultCode.java#L15-L61`：存在两类抛出写法——（1）枚举 `IResultCode`（如 `AuthResultCode`、`SystemResultCode`）；（2）`new BusinessException(code, "硬编码中文")`。`ateng-boot-i18n` 在 `GlobalExceptionHandler` 层可统一优先匹配 `error.{code}`（针对枚举型或无定制消息），而对带显式 `i18n:{key}` 前缀的异常按 key 解析；既保证老代码兼容，又为全系统错误码提供开箱即用的多语种覆写治理。 |

### 4.3 Flyway、号段、多租户模型与裁剪清单

- **扩展 Flyway 契约**：遵循 `ExtensionFlywayConventions.java#L18-L36`，使用独立历史表 `flyway_schema_history_ext_i18n`、基线 `"0"`、执行顺位 `220`、表前缀 `ext_i18n_*`，并同步提供 MySQL 与 PostgreSQL 双 `{vendor}` 脚本以保持与既有扩展 100% 一致。
- **核心表与多租户隔离模型**：建议采用 `ext_i18n_language`（语种字典：代码如 `zh-CN`/`en-US`/`ja-JP`、显示名称、排序、是否默认、状态，平台级或租户可见控制）+ `ext_i18n_message`（词条主表：`tenant_id`、`namespace`/`category` 如 `ui`/`error`/`menu`/`dict`/`enum`、`message_key`、`locale`、`message_value`、`status`、`remark`、`deleted` 逻辑删除），通过唯一索引 `(tenant_id, locale, message_key, deleted)` 保证并发幂等；读取时按“**当前租户 `tenant_id` 优先 ➔ 平台基线 `tenant_id = 0` 兜底 ➔ 内置静态资源回退**”三层叠加，确保普通租户仅覆写自有词条、绝不能篡改平台词条，且开箱即用无需每个新租户重复初始化全量语言包。
- **前端与服务端裁剪联动**：需同步纳入 `ateng-solid-bootstrap/pom.xml`、`ateng-solid-cloud-system/pom.xml`（及若拆分 `runtime` 时的 `cloud-auth/pom.xml`）、`scripts/customize/extensions-manifest.mjs` 与双轨前端 `modules/ext-i18n` 模块自注册。

---

## 三大底座（`ateng-boot` / `ateng-cloud` / `ateng-ui`）缺口清单

> 以下编号严格接续 `docs/specs/foundation-enhancements-checklist.md#L667,#L809,#L1139` 现有最高条目（`[B72]` / `[C21]` / `[U37]`），所有增强均保持**纯技术通用抽象、零 `ateng-solid` 专属约定、完全向后兼容**。

### A. 建议新建底座模块

| 归属底座与模块 | 建议编号与优先级 | 核心能力范围与边界约束 | 涉及下游契约 |
| :--- | :--- | :--- | :--- |
| **`ateng-boot` / 新模块 `ateng-boot-i18n`** | **`[B73]` 高优先级（Wave 3 P2-3 核心前置）** | 提供独立纯技术动态国际化基础设施：<br>1. `I18nMessageLoader` 与 `I18nScopeResolver` SPI（零 DB/零租户业务模型耦合，可脱离 Redis 独立单测）；<br>2. `DynamicMessageSource`（L1 内存 Map + 可选 Redis Hash L2 + Pub/Sub 集群缓存失效广播 + 父级静态 `MessageSource` 回退 + ETag 版本摘要）；<br>3. `AtengLocaleResolver`（标准化语言标签、支持语种与回退链解析）；<br>4. 错误翻译 SPI `ErrorMessageResolver` 与配套技术错码分段 **`68001 ~ 68999`**。 | `ateng-boot/pom.xml`、`ateng-boot-bom/pom.xml`、`ateng-boot-all/pom.xml`；`ateng-boot-oauth2-server/.../OAuth2ServerResultCode.java`（紧接 `67001~67999`） |

### B. 现有模块通用增强

| 清单编号 | 优先级 | 底座模块 | 问题描述与源码依据 | 通用增强设计（零业务硬编码） |
| :--- | :--- | :--- | :--- | :--- |
| **`[B74]`** | **高（阻断异步导出多语言）** | `ateng-boot-core` | `AsyncContext`（`AsyncContext.java#L181-L241`）未捕获与还原 `LocaleContextHolder`；`MessageHeaderConstants`（`#L18-L43`）缺少 `ACCEPT_LANGUAGE` 常量；`BusinessException`（`#L23-L40`）缺 `i18nKey`/`args` 延迟参数载体。 | 1. 在 `ateng-boot-core` 新增内置 `LocaleAsyncContextSnapshotProvider`（或由 `AsyncContext.ContextSnapshot` 原生捕获 `LocaleContextHolder.getLocaleContext()`）；<br>2. `MessageHeaderConstants` 增加 `ACCEPT_LANGUAGE = "Accept-Language"`；<br>3. `BusinessException` 可选扩展 `args` / `messageKey` 字段（兼容旧构造签名）。 |
| **`[B75]`** | **高（阻断后端异常与枚举热刷新）** | `ateng-boot-web` | 1. `GlobalExceptionHandler`（`#L107-L165,#L198-L263`）不感知 `MessageSource`/翻译器 SPI，直接输出默认中文或硬编码消息（`#L62-L64,#L278,#L298,#L314,#L330,#L450`）；<br>2. `AtengWebAutoConfiguration` 未配置 `LocaleResolver`；<br>3. `EnumDictionaryRegistry.localizedDictCache`（`#L58,#L82,#L133,#L158`）在词条动态变更后**永远无法刷新**。 | 1. `GlobalExceptionHandler` 通过 `ObjectProvider<ErrorMessageResolver>` 可选挂载动态翻译器 SPI（对 `BusinessException` 错码与校验错误按 `LocaleContextHolder` 重写 `msg`），将散落异常提示转为标准 key + 默认兜底；<br>2. `EnumDictionaryRegistry` 增加 `clearLocalizedCache()` 及按 `Locale` 精确清理方法，并可选监听通用刷新事件（如 Spring Event），零侵入支持枚举标签热更新。 |
| **`[C22]`** | **高（阻断 Cloud 跨服路由/异常国际化）** | `ateng-cloud-dubbo` | `DubboContextPropagationFilter`（`#L45-L55,#L84-L184`）与 `AtengDubboContextProperties` 仅透传用户/租户/链路/灰度标签，未透传 `LocaleContextHolder`，导致 `cloud-auth -> cloud-system` 远程调用丢失请求语种。 | 在 `DubboContextPropagationFilter` 双向透传 `Accept-Language`（经 `RpcContext.getClientAttachment` / `ServerAttachment` 写入 `LocaleContextHolder.setLocale` 并于 `finally` 精确恢复/清理），提供 `ateng.cloud.dubbo.context.propagate-locale` 开关（默认 `true`）。 |
| **`[C23]`** | **低（开放平台 ETag 预护）** | `ateng-cloud-gateway` | `GatewaySignGuardFilter.shouldSkipResponseSign`（`#L613-L624`）未跳过 `304 NOT_MODIFIED` 与 `204 NO_CONTENT`（而同级的 `GatewayCryptoFilter#L574-L596` 已正确跳过）。 | 在 `GatewaySignGuardFilter.shouldSkipResponseSign` 中补全 `HttpStatus.NOT_MODIFIED` 与 `HttpStatus.NO_CONTENT` 跳过判定，确保未来 `/open/**` 使用 `ETag`/`304` 协议时不误触响应签名逻辑。 |
| **`[U38]`** | **中（自研端及组件套件公共需求）** | `@atengk/core` & `@atengk/vue` | `@atengk/core` `HttpClientOptions`（`types.ts#L81-L156`）与 `interceptors.ts#L154-L171` 无统一 `localeProvider` 注入 `Accept-Language`；`@atengk/vue` 全局上下文（`context.ts#L27-L35`）缺失语种上下文管理。 | 在 `HttpClientOptions` 新增可选 `getLocale?: () => string | undefined`（与现有 `authManager`/`tenantManager` 同级自动注入 `Accept-Language`，未配置时零副作用），并在 `@atengk/vue` 上下文同步透出响应式 `locale`。 |
| **`[U39]`** | **中（组件内置文案可配置化）** | `@atengk/element-plus` | 组件套件无全局 `locale` 机制，`AtengTable`（`#L1189-L1216,#L1327-L1481`）、`AtengUpload`（`#L108`）、`AtengExcelFeedback`、`AtengExcelExport` 等存在大量硬编码中文（且缺非 Props 级全局词条覆盖）。 | 提供轻量只读默认中文包 + 全局 `AtengLocaleContext` / `provideAtengLocale` 注入机制（零强制外部 `vue-i18n` 依赖）：仅当上层注入词条包或函数时动态替换组件内部工具栏、分页、空态及校验提示，不注入时 100% 保持既有中文零回归。 |

---

## 留待下游 Grilling 拍板的关键决策点

1. **云模式未登录态与 `cloud-auth` 共享机制归属**：
   - 在严格遵循 `CloudAuthArchitectureGuardTest` 零 DB 红线与 `CloudExtensionCatalogProvider.listBeforeLoginDescriptors()` 零 Dubbo RPC 红线的前提下，`ext-i18n` 的**登录页语言切换**采用以下哪一种结构：
     - **方案 A（推荐，结构最工整）**：拆分轻量化 `ext-i18n-runtime`（含 `SolidExtensionDescriptor(exposeBeforeLogin=true)` 及消费 `ateng-boot-i18n` Redis L2 语言/公共词条读能力），供 `cloud-auth` 与 `bootstrap` 共同挂载；写与后台管理界面留在 `ext-i18n`（`cloud-system`）；
     - **方案 B（单包极简，匿名端点探测）**：后端仅在 `cloud-system` 落地单模块 `ext-i18n` 并经网关 `excludePaths` 开放 `/admin/i18n/public/**`；但须接受 `GET /admin/auth/login-config` 的 `loginExtensions` 不含 `"i18n"`，由登录页额外读取公共配置（`cloud-auth` 与 `cloud-system` 仍通过共享 `ateng-boot-i18n` Redis L2 + Pub/Sub 共享错码翻译）。
2. **`ateng-boot-i18n` 缓存与数据库缺省回退策略（单机无 Redis vs 集群 L1+L2）**：
   - 确立 `ateng-boot-i18n` 在“无 Redis”及“Redis 抖动降级”时的默认行为：是否要求所有业务词条通过 `I18nMessageLoader` 回源 DB 后驻留 L1 `ConcurrentHashMap`/`Caffeine`，仅在配置 Redis 时开启 L2 Hash 存储与 Pub/Sub 集群失效广播（避免像 `DefaultTwoLevelCache` 那样在 Redis 短暂异常时直接抛异常阻塞全站接口）？
3. **`GlobalExceptionHandler` 错误码重写优先级与显式硬编码异常边界**：
   - 当前代码中同时存在 `throw new BusinessException(SystemResultCode.RECORD_NOT_FOUND)` 与 `throw new BusinessException(CommonBizResultCode.PARAM_INVALID, "不支持的认证授权模式: " + grantType)`（`AuthService.java#L350`）。需拍板：当动态词条中存在 `error.{code}` 时，对于传入了**自定义动态拼接文案**的 `BusinessException`，是**优先保留显式自定义文案**（仅对无自定义文案 / 或显式使用 `i18n:{key}` 前缀的异常执行按码译文替换），还是逐步重构改造这些散落硬编码点以带参方式统一收敛至枚举/i18n key？
4. **菜单与动态字典翻译的服务端收敛粒度与缓存键边界**：
   - 确认运行态接口（`/admin/auth/routes`、`RemotePermissionServiceImpl.toRouteMenuDTO` 及 `/system/dict/data/type/{dictType}`）采用**后端按 `Accept-Language` 直接返回翻译后 `title`/`dictLabel`**（兼顾自研端零 `vue-i18n` 与 VBen 端天然中文宽容，需补充在语言切换后前端刷新路由+清前端字典缓存），还是仅下发 `menu.{id}.title` Key 由前端兜底？并明确：服务端读侧翻译必须绕开或外置于 `DictDataCache` 无语种平台缓存，严禁污染原始字典缓存或管理态 CRUD 列表。
5. **`ateng-boot-i18n` 与 `@atengk/element-plus`（`[U39]`）的排期与是否前置阻塞 Wave 3 P2-3**：
   - `ateng-boot-i18n`（`[B73]`）+ `[B74]`/`[B75]`/`[C22]` 属 P2-3 服务端与跨服多语言核心前提，必须随 P2-3 前置落地底座；而 **`[U39]`（`@atengk/element-plus` 组件内置中文抽离）** 涉及二十余个 UI 组件逐一排查抽取，是否列为本 Wave P2-3 前置改造项（仅先改造高频 `AtengTable`/`AtengUpload`/`AtengExcel*` 还是延迟至专项组件国际化工单），以及自研端 `ateng-solid-admin-web` 是否仅接通顶栏语言切换、`ElConfigProvider`、`Accept-Language` 与轻量词条挂件（不强制引入全套 `vue-i18n`）？
