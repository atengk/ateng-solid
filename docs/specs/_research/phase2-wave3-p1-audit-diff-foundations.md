# Phase 2 Wave 3 P1 一手调研报告：字段级数据变更 Diff 审计（`ext-audit-diff`）三底座采集原语、脱敏联动与前端对比边界分析

> **调研基准日**：`2026-12-13`
> **关联范围**：Phase 2 Wave 3 P1-3 **字段级数据变更 Diff 审计（`ext-audit-diff`）**（对应工单 `#231`）
> **已锁定架构路线**：**路线 A（显式注解 / 编程式 SPI 对象级 Diff + 独立扩展表通过 `traceId`/`bizType`/`bizId` 弱关联 `sys_oper_log`）**；严禁修改 `sys_oper_log` 内核表结构，严禁使用 MyBatis 底层全表 `UPDATE` 自动回查拦截，保持双轨管理端 `1:1` 完整对称。
> **源码基准版本（均为只读盘点，未改动任何既有源码）**：
> - `ateng-boot`：`dev` 分支（`3a9c1ee4`；`ateng-solid-server/pom.xml` 当前消费 `1.2.2-SNAPSHOT`）
> - `ateng-cloud`：`dev` 分支（`519c804`；`ateng-solid-server/pom.xml` 当前消费 `1.1.2-SNAPSHOT`）
> - `ateng-ui`：`dev` 分支（`8f240d6`；`ateng-solid-admin-web/package.json` 通过 `file:.yalc/@atengk/*` 联调）
> - `ateng-solid` 根仓：`dev` 分支（`1cf336f`）
> - `ateng-solid-server`：`dev` 分支（`8d9db63`）
> - `ateng-solid-admin-web`：`dev` 分支（`9439964`）
> - `ateng-solid-admin-web-vben`：`dev` 分支（`bf14634`）

---

## 1. 核心调研结论摘要

1. **`ateng-boot`：底层已有 ORM `UPDATE/DELETE` 审计拦截器但存在结构性缺陷，需新建轻量 `ateng-boot-audit-diff`**
   - **既有 `ateng-boot-mybatis-plus` `@AuditChange` 实证不可直接复用**：`ateng-boot-mybatis-plus` 虽已存在 `@AuditChange`、`DataChangeAuditInterceptor`（`901` 行）、`FieldDiff` 与 `DataChangeRecord`，但其仅拦截 `UPDATE`/`DELETE` 跳过 `INSERT`、仅用 `Objects.equals`（误报 `BigDecimal` 标度且忽略 `set(field, null)`）、**零 `@FieldSensitive` 脱敏与 `@FieldEncrypt` 密文拦截防线**（会把加密列或原始快照明文装入 `FieldDiff`）、依赖 `executor.clearLocalCache()` + 逐行 `SELECT_BY_ID` 引发 N+1 回查，且无法感知业务聚合关联关系（`roleIds`/`menuIds`/`postIds`）及枚举/字典中文语义。
   - **链路追踪与异步传递现状**：TraceId 并非由 `ateng-boot-observability` 产生，而是由 `ateng-boot-web` 的 `TraceFilter`（`ORDER = HIGHEST_PRECEDENCE`）读取或生成 `X-Trace-Id` 并写入 `MDC("traceId")`。`ateng-boot-core` 的 `AsyncContext` 与 `ContextCopyingTaskDecorator` 完整支持 `MDC`/用户/租户快照传播，但实测发现 **`OperateLogAspect#dispatchLog` 在 `executor.execute(...)` 时未显式套用 `AsyncContext.wrap(...)`**，且后台定时任务/引导线程无 `TraceFilter` 入口时 `MDC("traceId")` 为 `null`。
   - **底座落位建议**：新建轻量 **`ateng-boot-audit-diff`** Starter（仅强依赖 `ateng-boot-core` + `spring-boot-autoconfigure`，可选依赖 `spring-tx`，号段建议分配 **`65001 ~ 65020`**，现全仓 `65000+` 未占用），提供 `@DiffObject` / `@DiffField` / `@DiffIgnore`、编程式 `AuditDiffEngine`、高精度类型比对、枚举/字典解析 SPI、**三道安全防线（`@FieldSensitive` 脱敏 + `@FieldEncrypt`/凭据字段零明文占位 + 动态条件脱敏钩子）**与截断防爆库原语；同时对 `ateng-boot-web` `OperateLogAspect` 补齐 `AsyncContext.wrap` 异步加固（`[B63]`）。

2. **`ateng-cloud`：`GatewayTraceFilter` 与 `DubboContextPropagationFilter` 已打通 `X-Trace-Id`，但存在入站校验不对称与 `1:0` / `1:N` 弱关联边界**
   - `ateng-cloud-gateway` 的 `GatewayTraceFilter` 在 `ORDER_TRACE`（`HIGHEST_PRECEDENCE + 2`）提取或生成 `X-Trace-Id` 并下传下游、回写响应头；`ateng-cloud-dubbo` 的 `DubboContextPropagationFilter`（`@Activate(order = -10000)`）双向透传 `X-Trace-Id` 与 `MDC("traceId")` 并在 `finally` 清理。
   - **跨端 `traceId` 裂变隐患**：`GatewayTraceFilter#resolveTraceId` 未校验入站 `X-Trace-Id` 长度与字符集，而下游 `ateng-boot-web` `TraceFilter#isValidTraceId` 强校验 `<= 64` 且仅允许 `[a-zA-Z0-9\-_.:]`，非法外站头在网关放行回写响应头后会被下游重写为新 UUID，导致网关日志与 `sys_oper_log`/`ext_audit_diff` 断链（建议增强 `[C19]`）。
   - **弱关联模型边界**：`sys_oper_log` 原生已具备 `trace_id VARCHAR(64)` 与 `idx_oper_log_tenant_trace (tenant_id, trace_id)` 索引，无需改动内核表结构；但因“失败事务回滚不产生 Diff 对应 `1:0`”、“批量/多实体修改产生多条 Diff 对应 `1:N`”、“`ext-job-local`/开放接口未加 `@OperateLog` 产生无主 Diff”，`ext_audit_diff` 必须允许 `trace_id` 可空并作为独立查询真源。

3. **`ateng-ui` 与双轨管理端：缺少轻量字段对比表格组件，`OperLogDetailDrawer` 缺第 6 个扩展插槽位**
   - `ateng-ui` 仅在 `@atengk/code-editor-vue` 提供基于 `monaco-editor >= 0.50.0` 的 `AtengCodeDiffEditor.vue`，体量过重且面向源码文本行对比；`@atengk/element-plus` 与 `@atengk/core` 均无结构化字段对比表格组件。
   - 双轨管理端均有不可逾越的架构红线：`admin-web-vben` 的 `extension-architecture.spec.ts` 硬性禁止导入任何 `@atengk/*`，双端内核页面均禁止静态 `import .../modules/ext-*`。目前双端 `SolidSlotTarget` 仅开放 `5` 个核心壳位，**`OperLogDetailDrawer`（720px）内部尚无扩展挂载槽位**。
   - **落地接缝**：在双轨两端同步扩展第 6 个核心壳位 `'oper-log-detail'` 并增强 `SolidSlotOutlet` 透传 `traceId`/`operLogId`（关闭或物理裁剪扩展时零渲染、零报错）；自研端建议在 `@atengk/element-plus` 新建轻量 `<AtengFieldDiffTable>`（`[U31]`），VBen 端在 `src/modules/ext-audit-diff` 内以 `antdv-next` `Table`/`Tag` `1:1` 对称自建。

4. **`ateng-solid-server`：复用 `ext-message` 零侵入 SPI 范式，解决 `SysUser` PII 与 `SysConfig` 敏感配置值陷阱**
   - 在 `ateng-solid-common` 新增纯 POJO 契约 `AuditDiffService` + `NoopAuditDiffService`（配合 `isEnabled()` 卫语句），可在 `ext-audit-diff` 关闭或被 `customize.sh --mode full` 物理删除时使 `system` 实现零运行开销、零编译耦合且 `100%` 通过 `ArchitectureGuardTest` 规则 11/16/18。
   - 核查 `ateng-solid-system` 核心业务实体实证：**`SysUser` 与 `SysDept` 仅标了 `@FieldEncrypt(deterministic = true)` 而未在 Entity 标 `@FieldSensitive`**（`@FieldSensitive` 仅标在 `UserVO`/`DeptTreeVO`），`SysUser.password`（PBKDF2 散列）无任何脱敏/加密注解，`SysConfig.configValue` 在 `sys.user.initPassword` 等键下承载初始明文口令，`SysRole.updateRole` 还会自动合并停用扩展菜单 `preservedDisabledIds`。`ateng-boot-audit-diff` 必须同时支撑“安全默认降级 + 实体脱敏标注/字段配置 + 业务上下文忽略合并保护 + 动态键敏感脱敏”。
   - 契约号段分配：`ext-audit-diff` 可无缝顺延使用业务错误码 **`119000 ~ 119999`** 与 `sys_menu` 确定性种子 **`58000 ~ 58999`**。

---

## 2. `ateng-boot` 一手源码核查与新建 `ateng-boot-audit-diff` 模块边界

### 2.1 `ateng-boot-web` 与 `ateng-boot-observability`：操作审计、TraceId 产生与异步传递实证

| 能力域 | 现网实现与源码锚点 | 一手实证与边界结论 |
| :--- | :--- | :--- |
| 操作审计注解与切面 | `ateng-boot/ateng-boot-web/src/main/java/io/github/atengk/boot/web/annotation/OperateLog.java#L23-L91`<br/>`ateng-boot/ateng-boot-web/src/main/java/io/github/atengk/boot/web/aspect/OperateLogAspect.java#L52-L413` | `OperateLogAspect`（`ORDER = HIGHEST_PRECEDENCE + 500`）仅环绕拦截 Controller 的 `@OperateLog`。在方法返回或抛异常后的 `finally` 块采集耗时、结果/异常、User-Agent（`#L170-L185`）与 `RunAs` 状态（`#L210-L251`），构建 22 字段 `OperateLogModel`。入参脱敏由 `AuditParamSanitizer`（`AuditParamSanitizer.java#L41-L280`）完成，**不采集 DB 层前后值变化**。 |
| 审计模型与存储 SPI | `ateng-boot/ateng-boot-core/src/main/java/io/github/atengk/boot/core/audit/OperateLogModel.java#L29-L168`<br/>`ateng-boot/ateng-boot-web/src/main/java/io/github/atengk/boot/web/audit/OperateLogStorageProvider.java#L13-L21` | `OperateLogModel` 已包含 `traceId`、`tenantId`、`userId`、`originalUserId`、`userName`、`module`、`operateType`、`extra` 等字段；`OperateLogStorageProvider` 为 `@FunctionalInterface`，由上层 `SolidOperateLogStorageProvider` 实现跨壳落库。**隐患**：`OperateLogAspect#dispatchLog`（`#L269-L284`）在执行 `executor.execute(() -> safeStore(logModel))` 时**未显式包裹 `AsyncContext.wrap(...)`**；若容器或扩展注册了未绑定 `ContextCopyingTaskDecorator` 的自定义线程池，异步线程内的 `MDC`/`TenantContextHolder`/`UserContextHolder` 将丢失（虽不影响已提前写入 `logModel` 的字段，但会影响下游 Dubbo/Logger 链路上下文）。 |
| 可观测性模块定位 | `ateng-boot/ateng-boot-observability/src/main/java/io/github/atengk/boot/observability/autoconfigure/AtengObservabilityAutoConfiguration.java#L19-L28` | 全模块检索 `traceId` / `X-Trace-Id` 为 `0` 命中。`ateng-boot-observability` 专职 Actuator 端点安全、健康探针、Micrometer 指标及 SBA 客户端，**不承担 TraceId 生成或透传**。 |
| HTTP `TraceId` 产生与校验 | `ateng-boot/ateng-boot-web/src/main/java/io/github/atengk/boot/web/trace/TraceFilter.java#L23-L206`<br/>`ateng-boot/ateng-boot-web/src/main/java/io/github/atengk/boot/web/trace/TraceUtil.java#L12-L45`<br/>`ateng-boot/ateng-boot-web/src/main/java/io/github/atengk/boot/web/properties/WebProperties.java#L92-L116` | `TraceFilter` 注册为最高优先级 Servlet 过滤器（`ORDER = Ordered.HIGHEST_PRECEDENCE`，`matchIfMissing = true`）。读取配置头（默认 `X-Trace-Id`，兼容 `header` 与 `headerName`）并执行严格校验 `isValidTraceId`（`#L117-L132`：长度 `<= 64`，字符集仅允许 `[a-zA-Z0-9\-_.:]`），不合法或缺失则生成 32 位 UUID；写入 `MDC("traceId")` 与响应头，出口在 `finally` 中 `MDC.remove("traceId")`。**非 HTTP 场景（如定时任务、初始化引导、内部事件）未经过 `TraceFilter`，`TraceUtil.getTraceId()` 返回 `null`**。 |
| 异步上下文与线程池 | `ateng-boot/ateng-boot-core/src/main/java/io/github/atengk/boot/core/context/AsyncContext.java#L21-L305`<br/>`ateng-boot/ateng-boot-core/src/main/java/io/github/atengk/boot/core/autoconfigure/AtengAsyncAutoConfiguration.java#L53-L131`<br/>`ateng-boot/ateng-boot-core/src/main/java/io/github/atengk/boot/core/autoconfigure/AsyncExecutorFactory.java#L85-L138` | `AtengAsyncAutoConfiguration`（默认 `matchIfMissing = true`）为平台线程池和虚拟线程执行器均挂载 `ContextCopyingTaskDecorator`（委托 `AsyncContext.wrap`），在异步线程自动快照/恢复 `MDC`、`UserContextHolder`、`TenantContextHolder` 与 `AsyncContextSnapshotProvider`（含多数据源）。但注意：直接使用 `CompletableFuture.supplyAsync(...)` 或自建 `Executors.newVirtualThreadPerTaskExecutor()`（如部分并发工具未套 `AsyncContext.wrap`）仍会丢失 `MDC`。 |

### 2.2 `ateng-boot-core` 与 `ateng-boot-mybatis-plus`：脱敏/加密/拷贝原语、错误码与既有 `@AuditChange` 实证

1. **脱敏、加密与基础工具原语盘点**：
   - **出界脱敏注解与算法（`ateng-boot-core`）**：
     - `@FieldSensitive`（`ateng-boot/ateng-boot-core/src/main/java/io/github/atengk/boot/core/annotation/FieldSensitive.java#L22-L70`）通过 `@JacksonAnnotationsInside` + `SensitiveJsonSerializer`（`SensitiveJsonSerializer.java#L22-L84`）在序列化期动态掩码，不修改内存实体。
     - `SensitiveType`（`ateng-boot/ateng-boot-core/src/main/java/io/github/atengk/boot/core/enums/SensitiveType.java#L14-L143`）内置 `18` 种脱敏枚举（`CHINESE_NAME`、`MOBILE_PHONE`、`FIXED_PHONE`、`ID_CARD`、`EMAIL`、`BANK_CARD`、`PASSWORD`、`ADDRESS`、`CAR_LICENSE`、`IPV4`、`IPV6`、`SOCIAL_CREDIT_CODE`、`UNIFIED_CREDIT_CODE`、`SECRET_KEY`、`PASSPORT`、`KEEP_HEAD_TAIL`、`CUSTOM`、`NONE`），底层全部由纯 JDK 算法 **`DesensitizeUtil`**（`ateng-boot/ateng-boot-core/src/main/java/io/github/atengk/boot/core/util/DesensitizeUtil.java#L10-L471`）实现。注：全仓**无 `SensitiveUtil` 类名**，标准工具类名为 `DesensitizeUtil`，且 `SensitiveType#mask(value, startInclude, endExclude, keepHead, keepTail, maskChar)` 可直接在非 Jackson 的 Diff 引擎中编程调用。
   - **持久层透明加密（`ateng-boot-mybatis-plus`）**：
     - `@FieldEncrypt`（`ateng-boot/ateng-boot-mybatis-plus/src/main/java/io/github/atengk/boot/mybatisplus/annotation/FieldEncrypt.java#L22-L45`）位于 `ateng-boot-mybatis-plus`（含 `deterministic` 与 `failOnDecryptError` 属性），配合 `EncryptTypeHandler`（`EncryptTypeHandler.java#L31-L330`）、`StrictEncryptTypeHandler`、`DeterministicEncryptTypeHandler` 与 `StrictDeterministicEncryptTypeHandler` 在读写库时透明加解密。
     - **架构耦合关键发现**：由于 `@FieldEncrypt` 属于 `ateng-boot-mybatis-plus` 而非 `ateng-boot-core`，若新建轻量 `ateng-boot-audit-diff` 不强依赖 `ateng-boot-mybatis-plus`，则 `audit-diff` 必须通过**基于类名字符串的安全反射探测或可扩展注解探测 SPI**（`io.github.atengk.boot.mybatisplus.annotation.FieldEncrypt`）来识别该注解，保持零 ORM 强编译耦合。
   - **`BeanUtil`、`JsonUtil` 与 `IBaseEnum`（`ateng-boot-core`）**：
     - `BeanUtil`（`ateng-boot/ateng-boot-core/src/main/java/io/github/atengk/boot/core/util/BeanUtil.java#L23-L116`）仅封装 `Spring BeanUtils` 拷贝与 `getNullPropertyNames`，无字段 Diff 能力。
     - `JsonUtil`（`ateng-boot/ateng-boot-core/src/main/java/io/github/atengk/boot/core/util/JsonUtil.java#L48-L635`）内置 3 个安全加固 `ObjectMapper`（默认、Long 转 String、`createCloneObjectMapper` 屏蔽 `SensitiveJsonSerializer` 保持内存真明文），统一东八区与 `yyyy-MM-dd HH:mm:ss` 且禁用 `@class`。
     - `IBaseEnum`（`ateng-boot/ateng-boot-core/src/main/java/io/github/atengk/boot/core/enums/IBaseEnum.java#L18-L79`）与 `EnumUtil`（`EnumUtil.java#L25-L276`）内置 `ConcurrentHashMap` 元数据缓存，可直接通过 `EnumUtil.getLabelByCode` / `fromCode` 为 Diff 引擎提供枚举标签自动翻译。
   - **全仓错误码号段占用现状**：
     - `1000~9999` 归核心及早期垂直模块（如 `notification` `5701~5710`、`sms` `5801~5809`、`social` `7000~7013`）；
     - `50000~64999` 已占用至 `64020`：`milvus`（`50010~`）、`ftp`（`51001~`）、`mail`（`52001~`）、`ssh`（`56001~`）、`document`（`57000~`）、`pay`（`58001~`）、`datasource`/`statemachine`（`59001~`）、`search`（`60001~`）、`ai`（`61001~`）、`flyway`（`62001~`）、`mfa`（`63001~63009`）、`webhook`（`64001~64020`）。
     - **实证空闲号段**：全仓核查 **`65000 ~ 65999` 处于完全未占用状态**，适合分配给新建 `ateng-boot-audit-diff` 模块（拟定 `AuditDiffResultCode`：`65001 ~ 65020`）。

2. **既有 `@AuditChange` / `DataChangeAuditInterceptor` 一手核查及路线 A 禁止复用依据**：
   - `ateng-boot-mybatis-plus` 已存在 `AuditChange`（`ateng-boot/ateng-boot-mybatis-plus/src/main/java/io/github/atengk/boot/mybatisplus/annotation/AuditChange.java#L19-L48`）、`DataChangeAuditInterceptor`（`ateng-boot/ateng-boot-mybatis-plus/src/main/java/io/github/atengk/boot/mybatisplus/audit/DataChangeAuditInterceptor.java#L73-L901`）、`FieldDiff`、`DataChangeRecord`、`DataChangeAuditProvider`、`DataChangeEvent` 与默认关闭的 `AuditChangeProperties`（`enabled = false`）。
   - **一手代码实证其与路线 A（显式对象级 Diff）不兼容的五大结构性缺陷**：
     1. **缺失新增链路**：`DataChangeAuditInterceptor.java#L123` 直接放行 `INSERT`，仅拦截 `UPDATE` 和 `DELETE`。
     2. **比对失真与漏判**：`computeDiffs`（`#L360-L391`）直接使用 `Objects.equals(oldVal, newVal)`，会导致 `BigDecimal("10.0")` 与 `BigDecimal("10.00")` 误报变更；`#L376` 无条件跳过 `newVal == null`，导致清空字段值或部分 `LambdaUpdateWrapper.set(..., null)` 漏审；不支持嵌套对象与集合元素对比。
     3. **严重敏感明文泄漏风险**：`#L384-L385` 与 `#L396-L412` 将 `oldVal`/`newVal` 原始明文直接塞入 `FieldDiff` 与 `beforeSnapshot`/`afterSnapshot`，**既不识别 `@FieldSensitive`，也不拦截 `@FieldEncrypt` 密钥/密码散列**，若业务漏配 `excludeFields` 将直接把明文手机号、密钥或口令哈希写入审计存储。
     4. **回查性能与降级盲区**：`#L347` 为规避 MyBatis 一级缓存脏读在每次回查前执行 `executor.clearLocalCache()` 并逐主键发起 `SELECT_BY_ID`（存在 N+1 隐患）；条件更新仅靠正则解析单主键（`#L725`），批量或 Wrapper 条件更新极易因匹配不到快照而退化为 `degraded=true, diffs=[]` 空记录。
     5. **语义割裂**：只能记录单表物理列名，无法表达跨表业务聚合对象（如修改用户的同时重设 `roleIds`/`postIds`，或修改角色同时更新 `menuIds`/`deptIds`），也无字段中文名、枚举/字典标签译文与长度防爆截断机制。

### 2.3 新建轻量 `ateng-boot-audit-diff` 模块精确边界设计评估

`ateng-boot-audit-diff` 应定位为**纯 Java / Spring 轻量级对象变更计算与安全脱敏基础设施 Starter**（仅强依赖 `ateng-boot-core` 与 `spring-boot-autoconfigure`，可选依赖 `spring-tx` 以支持事务提交后调度，**零 ORM、零 HTTP、零具体存储表依赖**）：

| 设计维度 | 精确模块能力边界 | 严格排除的上层/ORM 逻辑 |
| :--- | :--- | :--- |
| **元数据注解体系** | - `@DiffObject(bizType, label)`：声明可对比业务对象类型及中文名称；<br/>- `@DiffField(label, order, enumClass, dictType, sensitive, startInclude, endExclude, keepHead, keepTail, maskChar, maskMode, encrypted, nested, itemKey, maxLength)`：声明字段中文名、排序、静态枚举或动态字典码、脱敏策略、加密标记、嵌套下钻与集合对象识别键；<br/>- `@DiffIgnore`：显式排除 `passwordHash`、`version`、`updateTime`、`updateBy` 等非业务噪音或禁止外泄字段。 | 不耦合 MyBatis-Plus `@TableField` / `TableInfoHelper`，不自动扫描数据库实体表结构。 |
| **编程式引擎 `AuditDiffEngine`** | - 提供 `diff(before, after)`、`diff(AuditDiffContext, before, after)`；<br/>- 提供流式/Builder API `AuditDiffEngine.compare(bizType, bizId)` 支持在无统一 VO 时显式追加普通字段、集合字段（`compareCollection("roleIds", "分配角色", oldRoles, newRoles)`）、或自定义字段条目；<br/>- 统一输出标准 `AuditDiffResult`（`bizType`、`bizId`、`action`、`hasChanged`、`changedCount`、`truncated`、`summary`、`items: List<AuditDiffItem>`）。 | 不直接拦截 `Executor.update`，不主动向 DB 发起前置 `SELECT` 回查。 |
| **精准值比对与集合策略** | - **数值/高精度**：`BigDecimal` 使用 `compareTo == 0` 判等（可选保留 `toPlainString()` 防科学计数法）；<br/>- **时间与枚举**：`LocalDateTime`/`LocalDate`/`Instant` 按时区归一化格式化对比；`IBaseEnum` 自动调用 `EnumUtil` 提取 `code` 与 `label`；<br/>- **集合与嵌套**：`Set`/无序 `List` 输出 `ADDED`/`REMOVED` 语义化元素差集（支持元素对象按键 `itemKey` 或通过 `DiffLabelFormatter` 将 ID 映射为可读名）；嵌套对象支持扁平点号路径（如 `profile.city`）与深度/环引用保护（`IdentityHashMap`）。 | 不引入重型文本行级 Diff 库或字节码增强代理。 |
| **枚举与字典翻译 SPI** | - 定义 `DiffDictResolver` SPI（`Optional<String> resolveLabel(String dictType, Object rawValue)`），供上层接入 `SysDictQueryService` 缓存；<br/>- 对实现 `IBaseEnum` 的字段或 `@DiffField(enumClass = ...)` 零配置自动解析文本标签；同时在 `AuditDiffItem` 保留 `oldRawValue`/`newRawValue` 与 `oldDisplayValue`/`newDisplayValue`（或格式化标签），避免仅记录干瘪数字。 | 底座内不包含 `sys_dict_data` 数据库查询或 Redis 缓存实现。 |
| **三道安全防线（默认拒绝泄漏）** | 1. **`@FieldSensitive` 自动脱敏联动**：比对真实内存值判断确实发生变化后，入库/出结果前读取 `ateng-boot-core` 的 `@FieldSensitive`（或 `@DiffField(sensitive)`）委托 `SensitiveType#mask`（底层 `DesensitizeUtil`）脱敏，确保“变更可见但明文绝不入审计库”；<br/>2. **零耦合 `@FieldEncrypt` 与密钥/口令熔断**：通过类名安全反射识别 `@FieldEncrypt`（`io.github.atengk.boot.mybatisplus.annotation.FieldEncrypt`）以及 `@DiffField(encrypted = true)` 与内置高敏字段名防御基线（如 `password`、`secret`、`token`、`privateKey`、`salt`）：<br/>   - **安全默认规则（Fail-Safe）**：若字段存在 `@FieldEncrypt` **但未显式指定 `@FieldSensitive` / `@DiffField(sensitive)`（高敏密钥如 `appSecret`、`totpSecret`、`secretConfig`），或标记了 `encrypted=true` / 命中 `password` 类字段**，**严禁将明文或真实密文写入审计结果**；仅当确认前后值不等时产出 `oldValue = null`（或 `"***[PROTECTED]"`）、`newValue = "***[ENCRYPTED_CHANGED]"`、`maskMode = ENCRYPTED_CHANGED`；<br/>   - 若字段同时配置了 `@FieldSensitive` / `@DiffField(sensitive)`（如 `phone`、`email`），按脱敏规则输出可识别的局部掩码（如 `138****1234 -> 139****5678`）；<br/>3. **动态条件脱敏钩子 `DiffFieldRedactor`**：允许业务按上下文动态判定某字段是否须强制遮蔽（如 `SysConfig` 仅当 `configKey` 命中 `sys.user.initPassword` 或 `*secret*`/`*password*` 时对 `configValue` 强制替换为 `"***[PROTECTED]"`，其余常规配置正常展示明文变化）。 | 严禁在此模块存储加密主密钥，严禁把未脱敏的 AES 密文或 PBKDF2/BCrypt 散列写入审计记录。 |
| **截断防爆库与异步落盘 SPI** | - **体积护栏**：可配置单字段值最大字符数（如 `maxValueLength = 2048`，超出截断并附带 `...[TRUNCATED:totalLen]`）、单次对比最大变更字段数（如 `maxDiffItems = 200`，超出标记 `truncated = true`）；<br/>- **上下文固化与异步分发**：`AuditDiffDispatcher` 在业务方法调用瞬间**同步捕获 `traceId`、`tenantId`、`userId`、`userName`、`originalUserId`、`occurredAt`** 写入不可变 `AuditDiffRecord`；支持 `AuditDiffStorageProvider` SPI 与 Spring `AuditDiffRecordedEvent`，若存在活跃事务且开启 `afterCommit` 则挂接 `TransactionSynchronization#afterCommit` 后经 `AsyncContext.wrap` 投递至托管异步池执行，异常旁路隔离绝不阻断主事务。 | 不包含 `ext_audit_diff` 建表 SQL、分表清理任务与管理后台检索端点。 |

---

## 3. `ateng-cloud` 与 `ateng-solid-cloud` 链路透传及弱关联可靠性核查

### 3.1 `ateng-cloud-gateway` 与 `ateng-cloud-dubbo` 链路追踪与异步透传实证

1. **边缘网关 `X-Trace-Id` 产生与透传（`ateng-cloud-gateway`）**：
   - `GatewayConstants`（`ateng-cloud/ateng-cloud-gateway/src/main/java/io/github/atengk/cloud/gateway/constant/GatewayConstants.java#L20,L157,L251`）固定 `ORDER_TRACE = Ordered.HIGHEST_PRECEDENCE + 2`（在 `GatewaySecurityHeadersFilter` 与 `GatewayPathValidationFilter` 之后、`GatewayHeaderSanitizeFilter` 之前）。
   - `GatewayTraceFilter`（`ateng-cloud/ateng-cloud-gateway/src/main/java/io/github/atengk/cloud/gateway/filter/GatewayTraceFilter.java#L36-L81`）按优先级提取入站 `X-Trace-Id` ➔ W3C `traceparent`（提取 `parts[1]`）➔ 生成无连字符 32 位 UUID；写入 Exchange 属性、`Reactor ContextView` 及下游请求头 `X-Trace-Id`，并通过 `beforeCommit` 强制单值覆写响应头 `X-Trace-Id`（消除 `[C12]` 双写叠加）。
   - **已实证的跨端校验裂变隐患**：`GatewayTraceFilter#resolveTraceId`（`#L63-L81`）**未校验入站 `X-Trace-Id` 长度及合法字符集**（仅做 `StringUtils.hasText` + `trim()`）。而下游 `ateng-solid-cloud-auth` / `ateng-solid-cloud-system` 均加载 `ateng-boot-web` `TraceFilter`，其 `isValidTraceId`（`TraceFilter.java#L117-L132`）要求 `length <= 64` 且仅允许 `[a-zA-Z0-9\-_.:]`。若外部客户端携带超长或含空格/特殊符的 `X-Trace-Id`，网关会将其原样透传给下游并在网关访问日志与响应头记录该值，但下游微服务 `TraceFilter` 会拒收并重新生成新的 32 位 UUID 注入 `MDC("traceId")`，直接导致网关追踪号与 `sys_oper_log`/`ext_audit_diff` 的 `traceId` 彻底脱节。

2. **微服务间 Dubbo RPC 透传与现有装配（`ateng-cloud-dubbo` & `ateng-solid-cloud`）**：
   - `ateng-solid-cloud-system`（`ateng-solid-server/ateng-solid-cloud/ateng-solid-cloud-system/pom.xml#L100-L111`）仅使用 `ateng-cloud-nacos` 与 `ateng-cloud-dubbo`（**不依赖 `ateng-cloud-feign`**）。
   - `DubboContextPropagationFilter`（`ateng-cloud/ateng-cloud-dubbo/src/main/java/io/github/atengk/cloud/dubbo/filter/DubboContextPropagationFilter.java#L38-L219`）在 Consumer 侧通过 `DubboAttachmentSupport.resolveMdcTraceId()`（`DubboAttachmentSupport.java#L111-L118`）将 `MDC("traceId")` 写入 `X-Trace-Id` Attachment；在 Provider 侧还原写入 `MDC("traceId")` 与 `MDC("X-Trace-Id")`，以及 `UserContextHolder`、`TenantContextHolder`、`X-Traffic-Tag`、Seata `TX_XID`，并在 `finally` 与 `onResponse`/`onError` 中确定性清理（`injvm` 协议自动跳过）。
   - `ateng-solid-cloud-system/src/main/resources/application.yml#L159-L161` 与 `ateng-solid-bootstrap/src/main/resources/application.yml#L103-L105` 均启用 `ateng.boot.web.trace.enabled: true` 与 `header-name: X-Trace-Id`，`ateng-solid-cloud-gateway/src/main/resources/application.yml#L234` 启用 `ateng.cloud.gateway.security.trace-enabled: true`。

3. **跨进程典型链路（以 `cloud-auth` 个人中心更新资料为例）**：
   - 客户端 ➔ `cloud-gateway`（生成/透传 `X-Trace-Id`）➔ `cloud-auth`（`TraceFilter` 写 `MDC`，`ProfileController` `@OperateLog` 记录主操作审计）➔ Dubbo RPC `RemoteUserService` ➔ `cloud-system`（`DubboContextPropagationFilter` 还原 `MDC("traceId")` ➔ `SysUserService` 更新数据并触发 `AuditDiffService` 记录 Diff）。
   - 随后 `cloud-auth` 的 `OperateLogAspect` 完成执行后，通过 `SolidOperateLogStorageProvider`（`ateng-solid-security/.../SolidOperateLogStorageProvider.java#L48-L72`）携带捕获的 `logModel.getTraceId()` 走 Dubbo `RemoteAuditLogService#recordOperateLog` 写入 `cloud-system` 的 `sys_oper_log`。两条记录虽然跨两个微服务进程且异步落库时间先后不定，但天然拥有完全一致的 `traceId`。

### 3.2 单体与 Cloud 双态下 `sys_oper_log` 与 `ext_audit_diff` 弱关联的四大边界实证

核查 `sys_oper_log` DDL（`ateng-solid-server/ateng-solid-system/src/main/resources/db/migration/system/mysql/V1.0.0__system_init_schema.sql#L286-L313`）、`SysOperLog`（`SysOperLog.java#L25-L129`）及 `SysLogQueryService#pageOperLogs`（`SysLogQueryService.java#L47-L76`）：`sys_oper_log` 原生包含 `trace_id VARCHAR(64)` 字段与 `KEY idx_oper_log_tenant_trace (tenant_id, trace_id)` 索引，且 `OperLogQueryRequest` 已支持 `traceId` 精确筛选。基于一线实证，按 `(traceId, bizType, bizId)` 弱关联必须应对以下 4 类必然场景：

| 边界场景 | 实证机制分析 | 对 `ext_audit_diff` 的刚性约束 |
| :--- | :--- | :--- |
| **1. 异步落盘时 `traceId` 丢失风险** | `OperateLogAspect#dispatchLog`（`OperateLogAspect.java#L276`）在未包 `AsyncContext.wrap` 的池下会丢线程 `MDC`；在 `ext_audit_diff` 侧，若业务通过 `TransactionSynchronization#afterCommit` 提交异步任务（或子线程执行内部回调），若等到异步线程执行持久化时再去取 `MDC.get("traceId")`、`TenantContextHolder`、`UserContextHolder`，一旦遇到非托管线程或 `afterCompletion` 清理后延迟触发，上下文会全部归 `null`。 | **上下文必须在主业务线程计算 Diff 时同步快照固化**：构造 `AuditDiffRecord` 时即刻写入 `traceId`、`tenantId`、`userId`、`userName`、`originalUserId`、`occurredAt`，同时底层异步派发强制经 `AsyncContext.wrap` 包装。 |
| **2. 单次 `@OperateLog` 对应 `N` 条 Diff（`1:N`）** | `SysUserService#executeUserUpdate`（`SysUserService.java#L254-L307`）一次请求更新 `sys_user` 主字段 + `sys_user_role` + `sys_user_post`；批量操作如 `deleteUsers`（`#L227-L252`）或批量状态更新在一个 HTTP 请求（同一 `traceId`）下会操作多个 `bizId`。 | 严禁把 `trace_id` 设计为 `ext_audit_diff` 的 `UNIQUE KEY`。`(tenant_id, trace_id)` 应建普通组合检索索引 `idx_ext_diff_tenant_trace`，`sys_oper_log` 详情页需支持**展示 `0~N` 条聚合变更卡片**。 |
| **3. 无 `@OperateLog` 或无 `traceId` 的写操作（`0:1`）** | 例如 `ext-job-local` 定时任务调用核心服务、引导初始化器、`OpenPlatform` `/open/**` 接口或未来新增的未挂 `@OperateLog` 的 Controller，均不会向 `sys_oper_log` 写记录；甚至定时任务/MQ 消费者因未走 `TraceFilter` 而 `MDC("traceId") == null`。 | ① `ext_audit_diff.trace_id` 允许为 `NULL`（或由引擎兜底生成以关联同批次多实体并区分 `source_type`），绝不能强绑定 `sys_oper_log.id` 外键；② 必须提供独立“数据变更审计”菜单页支持脱离 `sys_oper_log` 按 `bizType`/`bizId`/`operator`/`time`/`traceId` 检索。 |
| **4. 事务回滚或未改动保存（`1:0`）** | 若请求在 Controller 抛出业务异常或事务回滚，`OperateLogAspect` 会在 `finally` 写入一条 `status = 1` 的失败 `sys_oper_log`；而 `ext_audit_diff` 依赖事务提交后才落地，不产生幻影 Diff；或者用户点击“保存”但未改任何字段，Diff 引擎识别 `hasChanged == false` 不落无意义空记录。 | `sys_oper_log` 详情抽屉内反查 `ext_audit_diff` 返回空数组 `[]` 属于合法常态（展示轻量“本次操作未产生受审计字段变更”提示，而非报错）。 |

---

## 4. `ateng-ui` 与双轨管理端一手核查

### 4.1 `ateng-ui` 底座组件与工具库核查

| 资产域 | 源码位置与锚点 | 一手核查结论与能力差距 |
| :--- | :--- | :--- |
| **`@atengk/code-editor-vue`** | `ateng-ui/packages/code-editor-vue/package.json#L31-L34`<br/>`ateng-ui/packages/code-editor-vue/src/components/AtengCodeDiffEditor.vue#L1-L90`<br/>`ateng-ui/packages/code-editor-vue/src/types/index.ts` | 包内已实现 `AtengCodeDiffEditor.vue` 与 `useCodeDiff`，支持 `split`/`inline` 视图与差异行导航。**不适用原因**：① 强绑定重型 `monaco-editor >= 0.50.0`，且 `ateng-solid-admin-web/package.json` **并未安装 `@atengk/code-editor-vue`**；② 仅针对纯文本/代码行级 Diff，**不具备结构化业务字段列表、中文标签列、变更动作标签（`新增`/`修改`/`删除`/`脱敏保护`）、枚举文本对照与集合芯片对比能力**。 |
| **`@atengk/element-plus`** | `ateng-ui/packages/element-plus/src/index.ts#L26-L68` | 共包含 `33` 个组件目录（含 `table`、`descriptions`、`code-view`、`log-viewer`、`template-editor` 等），全仓检索 `diff`/`compare` **无任何字段级变更对比表格或结构化 Diff 展示组件**。 |
| **`@atengk/core` 与 `@atengk/vue`** | `ateng-ui/packages/core/src/mask/mask.ts`<br/>`ateng-ui/packages/core/src/`（18 目录）<br/>`ateng-ui/packages/vue/src/`（15 目录） | `@atengk/core` 具备 `formatMask` 脱敏辅助工具，但全库无对象/结构化 Diff 格式化或展示原语。 |

### 4.2 双轨管理端 `sys_oper_log` 现状、架构红线与 `1:1` 对称接缝

1. **双轨管理端 `sys_oper_log` 现网实现对比**：
   - **`ateng-solid-admin-web`**：列表页 `ateng-solid-admin-web/src/views/system/oper-log/index.vue#L1-L256`（含 `TraceId` 列与 `AuditTraceCell` 复制）；详情抽屉 `ateng-solid-admin-web/src/views/system/oper-log/components/OperLogDetailDrawer.vue#L1-L256`（`720px` 宽度 `AtengDrawer` + `AtengDescriptions` + 3 个可折叠 `<pre>` 报文面板 `requestParams`/`responseResult`/`extraJson` + 错误摘要告警块）。
   - **`ateng-solid-admin-web-vben`**：列表页 `ateng-solid-admin-web-vben/apps/web-solid/src/views/system/oper-log/index.vue#L1-L158`（`useVbenVxeGrid`）；详情抽屉 `ateng-solid-admin-web-vben/apps/web-solid/src/views/system/oper-log/components/oper-log-detail-drawer.vue#L1-L303`（`720px` `useVbenDrawer` + `antdv-next` `Descriptions` + 3 个可折叠 `<pre>` 面板 + `Alert` 错误块）。
   - **API 契约对称**：两端分别在 `ateng-solid-admin-web/src/api/system/log.ts` 与 `ateng-solid-admin-web-vben/apps/web-solid/src/api/system/log.ts` 消费 `GET /admin/system/log/oper/page` 和 `GET /admin/system/log/oper/{id}`。

2. **前端可插拔隔离红线与核心壳位缺口（关键发现！）**：
   - **隔离红线 1（禁 `@atengk/*` 跨端污染）**：`ateng-solid-admin-web-vben/apps/web-solid/src/extensions/__tests__/extension-architecture.spec.ts#L1012-L1014` 源码级正则硬禁 VBen 端出现任何 `@atengk/` 或 `ant-design-vue` 导入，决定**VBen 端只能基于 `antdv-next` + `@vben/*` 原生自写对比视图组件，绝不可复用 `ateng-ui`**。
   - **隔离红线 2（禁核心直接导入扩展模块）**：双端架构守卫（`extension-architecture.spec.ts#L1005-L1011`）严禁核心页面静态或动态 `import` 任何 `modules/ext-*` 路径。扩展与核心宿主间的运行期耦合只能通过两套标准机制完成：
     - **动态菜单路由页**：后端 Flyway 写入 `58000+` 确定性菜单，前端通过 `src/modules/ext-audit-diff/views/index.vue`（视图路径 `ext/audit-diff/index`）自动发现挂载独立“数据变更审计”页面。
     - **核心壳位异步插槽（`SolidSlotOutlet`）**：核查 `ateng-solid-admin-web/src/extensions/types.ts#L15-L21`、`SolidSlotOutlet.vue#L16-L36` 与 `ateng-solid-admin-web-vben/apps/web-solid/src/extensions/types.ts#L14-L20`、`solid-slot-outlet.vue#L26-L46` 发现，**双轨目前均只开放了 `5` 个核心壳位**（`'login-tab' | 'login-extra' | 'login-challenge' | 'header-right' | 'profile-tab'`），且 `SolidSlotOutlet` 仅接收 `'login-extra'` 与 `'header-right'`！
   - **接缝改造结论**：要在 `OperLogDetailDrawer` 中同步/按需拉取并嵌入关联的字段级变更对比视图，同时保证在 `ext-audit-diff` 关闭或被 `customize.sh --mode full` 物理裁剪后操作日志抽屉零报错、零发请求，**必须在双轨管理端核心插槽体系中对等增设第 6 个标准壳位 `'oper-log-detail'`**（并将 `SolidSlotOutlet` 扩展为支持渲染 `'oper-log-detail'` 并透传 `{ traceId: detail.traceId, operLogId: detail.id, module: detail.module }`），由 `ext-audit-diff` 模块声明对应 `SolidExtensionSlot` 按需加载渲染（内部再按 `traceId` 非空触发接口查询）。

---

## 5. `ateng-solid-server` 零侵入接入接缝、ArchUnit 红线与契约边界

### 5.1 `ateng-solid-common` 轻量 SPI 与扩展裁剪零开销方案

1. **架构红线复核**：
   - `ArchitectureGuardTest`（`ateng-solid-server/ateng-solid-bootstrap/src/test/java/io/github/atengk/solid/ArchitectureGuardTest.java`）：
     - **规则 11（`#L378-L392`）**：`common` 严禁反向依赖 `system`、`auth`、`security`、`cloud`、`bootstrap`。
     - **规则 16（`#L421-L424`）**：共享核（含 `common`、`system`、`auth`、`ext..`）严禁依赖 Spring Cloud、Dubbo、Reactive。
     - **规则 18（`#L433-L436`）**：`ext..` 扩展包严禁依赖 `system` 实现（只能依赖 `common` 与 `system-api`）、`auth`、`security`；且必须满足 `requiresExtensions: []` 可独立物理裁剪。
   - `CloudSystemArchitectureGuardTest`（`ateng-solid-server/ateng-solid-cloud/ateng-solid-cloud-system/src/test/java/io/github/atengk/solid/cloud/system/CloudSystemArchitectureGuardTest.java#L140-L175`）：一旦扩展在 `ext..api` 或 `system-api` 声明了 `Remote*Service` 接口，`cloud-system` 必须有 `1:1` 对应的 `*DubboFacade` 薄委托门面。

2. **推荐零侵入接缝方案（复制 `ext-message` 已验证的 `common` SPI + `Noop` 降级模式）**：
   - 参考 `ateng-solid-common/.../spi/message/MessageSendService.java`、`NoopMessageSendService.java` 与 `MessageCommonAutoConfiguration.java#L15-L28`（以及 `ExtMessageAutoConfiguration.java#L66-L76,L350-L378`）：
   - 在 `ateng-solid-common` 的 `io.github.atengk.solid.common.spi.audit` 包下定义纯 POJO 编程式契约（仅引用 JDK 与 `ateng-boot-core`，**绝不引用 `ateng-boot-audit-diff`、ORM 或 Web 类**）：
     - `AuditDiffService` 接口：含 `default boolean isEnabled() { return false; }`、`recordDiff(AuditDiffCommand command)`（或 `compareAndRecord(AuditDiffCompareCommand command)`）；
     - `NoopAuditDiffService`：全部方法为空操作，`isEnabled()` 恒返回 `false`；
     - `AuditDiffCommonAutoConfiguration`：`@ConditionalOnMissingBean(AuditDiffService.class)` 注册 `NoopAuditDiffService`。
   - **零运行开销保证**：核心业务（如 `SysUserService`）通过构造器注入 `AuditDiffService`；执行变更记录前先检查 `if (auditDiffService.isEnabled())`，**在 `ateng.solid.ext.audit-diff.enabled=false` 或物理裁剪 `ateng-solid-ext-audit-diff` 后，业务代码不会构造成批对比快照 DTO、不会查询冗余关联标签、不会触发任何反射与数据库写入**。
   - **扩展开启态接管**：`ateng-solid-ext-audit-diff` 的 `ExtAuditDiffAutoConfiguration` 通过 `@AutoConfiguration(beforeName = "io.github.atengk.solid.common.autoconfigure.AuditDiffCommonAutoConfiguration")` + `@ConditionalOnProperty(prefix = "ateng.solid.ext.audit-diff", name = "enabled", havingValue = "true")` 装配真实实现，覆盖 `NoopAuditDiffService` 并委托 `ateng-boot-audit-diff` 的 `AuditDiffEngine` 完成比对、脱敏与事务提交后异步写库 `ext_audit_diff`。

### 5.2 `ateng-solid-system` 核心业务写操作接缝盘点与脱敏边界

核查 `ateng-solid-system/src/main/java/io/github/atengk/solid/system/controller/` 与 `service/` 全量写操作现状：

| 业务域 | 写操作接口与方法（Controller / Service） | 关键字段、关联关系与安全防线特殊处理要求 |
| :--- | :--- | :--- |
| **用户管理** | `SysUserController`（`create`/`update`/`updateStatus`/`resetPassword`/`delete`；`SysUserImportExportController#importUsers`）<br/>`SysUserService`（`SysUserService.java#L67-L333`） | - **`password` 严禁入 Diff 明文与哈希**：`SysUser.password` 为 PBKDF2-HMAC-SHA256 散列（无 `@FieldEncrypt`），`create`/`resetPassword` 仅允许记操作动作或 `***[ENCRYPTED_CHANGED]` 摘要；<br/>- **`phone` / `email` 脱敏保留可读变化**：`SysUser` 上标注的是 `@FieldEncrypt(deterministic = true)` 而非 `@FieldSensitive`（`SysUser.java#L68-L77`），写入 Diff 时须显式按 `MOBILE_PHONE`/`EMAIL` 掩码输出；<br/>- **跨表关联聚合**：`updateUser` 同时更新 `deptId`/`status` 及中间表 `roleIds`/`postIds`（均在 `executeUserUpdate` 内存中就绪），建议同次聚合并翻译角色/岗位/部门名称。 |
| **角色与权限** | `SysRoleController`（`create`/`update`/`updateStatus`/`assignDataScope`/`delete`）<br/>`SysRoleService`（`SysRoleService.java#L70-L160`） | - **停用扩展菜单防误报陷阱**：`SysRoleService#updateRole`（`#L132-L139`）会自动保留已停用扩展的隐藏菜单 ID（`preservedDisabledIds`）并合入 `finalMenuIds`；Diff 必须比对 **`existingRoleMenuIds` vs `finalMenuIds`**，严禁拿前端原始提交的 `request.getMenuIds()` 对比导致误报删除；<br/>- **数据权限与部门**：`dataScope`（`DataScopeType` 枚举）+ `deptIds`（`CUSTOM` 时生效）需联动对比。 |
| **菜单管理** | `SysMenuController`（`create`/`update`/`updateStatus`/`delete`）<br/>`SysMenuService` | - 含 `menuType`（`M`/`C`/`F`）、`parentId`、`perms`、`path`、`component`、`visible`、`status`、`keepAlive`、`platformOnly`，需对枚举与父菜单名友好翻译。 |
| **部门与岗位** | `SysDeptController`、`SysPostController`<br/>`SysDeptService`、`SysPostService` | - `SysDept` 同样包含 `@FieldEncrypt(deterministic = true)` 的 `phone`、`email`（`SysDept.java#L65,L72`），须按 PII 脱敏输出；含 `leaderUserId` 负责人、父级 `parentId` 调整。 |
| **租户与套餐** | `SysTenantController`（`create`/`update`/`updateStatus`/`delete`）<br/>`SysTenantPackageController`（`create`/`update`/`updateStatus`/`delete`）<br/>`SysTenantService`、`SysTenantPackageService` | - **无 `tenant_id` 平台级表边界**：两张表在库中为平台共享表（走 `runWithoutTenant`），但写操作记录在 `ext_audit_diff` 中应按操作发生视角写入 `tenant_id = 0L`；<br/>- **`SysTenantService#createTenant` 含 `adminPassword`**：严禁入 Diff 明文；<br/>- **套餐缩容（`updatePackage`）**：涉及 `menuIds`（同样需剔除停用扩展干扰），若直接用显式对象 Diff 记一条 `sys_tenant_package` 变更即可清晰呈现“菜单缩容增减项”，避免下钻成几十条 `sys_role_menu` 级联噪声。 |
| **系统参数** | `SysConfigController`（`create`/`update`/`delete`）<br/>`SysConfigService`（`SysConfigService.java#L135-L260`） | - **高危动态脱敏场景（极关键！）**：`SysConfigController` 在 `@OperateLog` 中无差别排除了 `configValue`（`excludeParams = {"configValue"}`），因为 `sys.user.initPassword` 等配置值就是默认密码明文！在 `ext_audit_diff` 中若要保留普通配置项的可视化对比（如站点名称、开关），必须通过 **`DiffFieldRedactor` 动态钩子**判定：当 `configKey` 命中 `sys.user.initPassword` 或包含敏感关键字（`password`/`secret`/`token`/`key`/`pwd`）时，强制将 `configValue` 遮蔽为 `"***[PROTECTED]"`（变更时标为变化而不落明文）。 |
| **数据字典** | `SysDictController`（`type` 与 `data` 的增删改启停）<br/>`SysDictService` | - `sys_dict_type` 与 `sys_dict_data` 同样为平台全局共享表（`tenant_id` 仅在审计表标记操作视角 `0L`），常规字段直接可比，注意修改字典后若使用了本地 `DictCache` 注意缓存刷新不影响历史审计可读性。 |

### 5.3 契约资源号段分配与脚手架裁剪约束

1. **契约号段分配（`docs/agents/contracts.md#L26,L76`）**：
   - **业务错误码（6 位连续段）**：`110xxx ~ 118xxx` 已分别占用至 `ext-message`（`118000 ~ 118999`）；**`119000 ~ 119999` 建议分配给 `ext-audit-diff`**。
   - **`sys_menu` 确定性种子号段（`50000 ~ 89999`）**：`51000 ~ 57999` 已分别占用至 `ext-message`（`57000 ~ 57999`）；**`58000 ~ 58999` 建议分配给 `ext-audit-diff`**（菜单路径 `/ext/audit-diff`，视图路径 `ext/audit-diff/index`，权限码前缀 `ext:audit-diff:*`；查询需严格只读权限 `ext:audit-diff:list`，严禁提供增删改清理接口除非策略明确允许）。
2. **双态装配与 `extensions-manifest.mjs` 裁剪围栏**：
   - `ext-audit-diff` 定位为单模块 `ateng-solid-ext-audit-diff`（若需要 `cloud-auth` 也直接记录 Diff 而非通过调用 `cloud-system` 服务，则按需评估是否拆 `-api`/`-storage`，否则与 `ext-job-local`/`ext-message` 一致仅挂载于 `ateng-solid-bootstrap` 与 `ateng-solid-cloud-system`）；
   - 配置使用独立围栏 `EXT:AUDIT_DIFF_DEP` / `EXT:AUDIT_DIFF_CFG`（开关 `ateng.solid.ext.audit-diff.enabled: ${SOLID_EXT_AUDIT_DIFF_ENABLED:false}`），Flyway 遵循 `db/migration/ext_audit_diff/{mysql,postgresql}/` 双库对称。

---

## 6. 三大底座（`ateng-boot` / `ateng-cloud` / `ateng-ui`）缺口清单

> 编号延续 `docs/specs/foundation-enhancements-checklist.md` 现行台账（已用至 `[B61]`、`[C18]`、`[U30]`）。遵循 **Zero Workaround** 原则：底座严禁任何 `ateng-solid` 专属约定，所有增强保持 `100%` 向后兼容。

### 6.1 `ateng-boot` 缺口清单

#### A. 建议新建底座模块（1 项）

| 拟定编号 | 新建模块 | 核心职责与通用能力定位 | 严格排除的上层业务逻辑 |
| :--- | :--- | :--- | :--- |
| **`[B62]`** | **`ateng-boot-audit-diff`** | 纯 Java / Spring 轻量显式对象级字段变更 Diff 计算与安全脱敏基础设施 Starter（仅依赖 `ateng-boot-core` + `spring-boot-autoconfigure`，可选 `spring-tx`；错误码拟定 `65001 ~ 65020`）：<br/>① `@DiffObject`/`@DiffField`/`@DiffIgnore` 注解与编程式 `AuditDiffEngine`（支持普通 POJO 字段比对 + 集合/关联关系编程式追加）；<br/>② 精准类型比对器（`BigDecimal.compareTo`、`LocalDateTime`/`Instant`、集合 `ADDED/REMOVED` 差集、嵌套对象环防御）；<br/>③ `IBaseEnum` 自动解析与动态 `DiffDictResolver` SPI 钩子；<br/>④ **三道安全防线**：自动识别 `@FieldSensitive` 脱敏输出、零强依赖反射探测 `@FieldEncrypt` / `encrypted=true` / 敏感字段黑名单强制走 `"***[ENCRYPTED_CHANGED]"`（禁明文及密文入库）、支持 `DiffFieldRedactor` 动态条件遮蔽；<br/>⑤ `maxValueLength`/`maxDiffItems` 防爆库截断与同步上下文固化 + `afterCommit` + `AsyncContext.wrap` 异步分发 SPI（`AuditDiffStorageProvider` & `AuditDiffRecordedEvent`）。 | 不含 `ext_audit_diff` 数据库表 DDL 与 Flyway 脚本、不含管理端查询 Controller、不含 MyBatis-Plus SQL 拦截回查、不含 `ateng-solid` 特定租户表名或业务权限码。 |

#### B. 现有模块通用增强（1 项）

| 拟定编号 | 所属模块 | 源码缺口锚点 | 期望通用增强（`100%` 向后兼容） |
| :--- | :--- | :--- | :--- |
| **`[B63]`** | **`ateng-boot-web`** | `ateng-boot/ateng-boot-web/src/main/java/io/github/atengk/boot/web/aspect/OperateLogAspect.java#L269-L284` | `OperateLogAspect#dispatchLog` 在将 `safeStore(logModel)` 提交至 `Executor` 时显式套用 `AsyncContext.wrap(() -> safeStore(logModel))`，确保即使用户/应用层注入未绑定 `ContextCopyingTaskDecorator` 的自定义线程池，异步持久化及 `OperateLogEvent` 消费线程（含下游微服务调用）也能完整继承当前请求的 `MDC("traceId")`、`UserContextHolder` 与 `TenantContextHolder`。 |

*(注：经核查，`ateng-boot-core` 的 `DesensitizeUtil`/`SensitiveType`、`BeanUtil`、`JsonUtil`、`AsyncContext` 与 `EnumUtil` 能力完备，无需为 P1-3 额外修改 `ateng-boot-core`；`ateng-boot-mybatis-plus` 既有的 `@AuditChange`/`DataChangeAuditInterceptor` 保持默认关闭并明确不作为路线 A 引擎使用。)*

### 6.2 `ateng-cloud` 缺口清单

> 结论判断：无需新建 `ateng-cloud-*` 独立 Starter，包含 1 项既有模块通用增强（顺延至 `[C19]`）。

| 拟定编号 | 所属模块 | 源码缺口锚点 | 期望通用增强（`100%` 向后兼容） |
| :--- | :--- | :--- | :--- |
| **`[C19]`** | **`ateng-cloud-gateway`** | `ateng-cloud/ateng-cloud-gateway/src/main/java/io/github/atengk/cloud/gateway/filter/GatewayTraceFilter.java#L63-L81` | 在 `GatewayTraceFilter#resolveTraceId` 提取入站 `X-Trace-Id` 与 W3C `traceparent` 时，补齐与 `ateng-boot-web` `TraceFilter#isValidTraceId`（`TraceFilter.java#L117-L132`）对称的长度上限（默认 `<= 64`）与安全字符集（`[a-zA-Z0-9\-_.:]`）校验；对超长或含非法/CRLF 字符的外部输入自动丢弃并重生成 32 位 UUID，消除网关访问日志/响应头与下游微服务 `MDC("traceId")` 出现口径裂变的隐患。 |

### 6.3 `ateng-ui` 缺口清单

> 注：`ateng-ui` 缺口仅直接服务消费 `@atengk/*` 的 `ateng-solid-admin-web`（顺延至 `[U31]`）；`ateng-solid-admin-web-vben` 因硬性隔离禁止任何 `@atengk/*` 导入，将在业务模块内采用 `antdv-next` `1:1` 对称自建。

#### A. 建议新建底座组件（1 项）

| 拟定编号 | 所属包 | 源码缺口锚点 | 期望通用改造与边界说明 |
| :--- | :--- | :--- | :--- |
| **`[U31]`** | **`@atengk/element-plus`**<br/>（新建通用组件） | `ateng-ui/packages/element-plus/src/index.ts#L26-L68`<br/>`ateng-ui/packages/code-editor-vue/src/components/AtengCodeDiffEditor.vue`（太重且仅限源码行级对比） | 新建纯展示、零 Monaco 重依赖的轻量结构化字段变更对比组件 **`AtengFieldDiffTable`**（支持展示字段标签、变更类型标签 `新增`/`修改`/`删除`/`脱敏`、变更前/变更后值、`onlyChanged` 过滤切换、集合芯片增删差异展示、超长文本折叠与一键复制、暗黑模式与 `GlobalComponents` / `.vue.d.ts` 导出），支撑后台操作日志详情抽屉与独立变更审计列表的统一渲染。 |

#### B. 现有模块通用增强（0 项）

- 经核查，`@atengk/core`（`formatMask`）与 `@atengk/vue`（`usePagination`）已满足前端脱敏与分页复用需求，无阻塞性既有模块改造缺口。

---

## 7. 留待下游 Grilling 拍板的关键决策点

为确保下一步进入 `Blueprint ➔ Spec ➔ Ticket` 拆解时前后端与底座契约零返工，以下 **7 项核心边界决策**建议通过 `/grill-me` 逐一拍板：

1. **事务一致性与异步落盘时机（应对 `1:0` 与故障隔离）**
   - `ext_audit_diff` 是否**严格绑定 `TransactionSynchronization#afterCommit`**（在业务事务内同步计算 Diff 并快照 `traceId`/`tenantId`/`userId`/`originalUserId`，事务提交后再投入异步线程池写库），从而杜绝异常回滚产生“幻影 Diff”？
   - 对于非事务方法或非 `@Transactional` 的简单单条更新，是降级为调用后直接异步落盘，还是统一包裹短事务控制？

2. **首批纳管范围与“对象聚合 vs 子表拆分”粒度口径（应对 `1:N`）**
   - **首批纳管清单**：除用户、角色、菜单、部门、岗位、租户、租户套餐、系统参数、数据字典外，**个人中心自助改资料/改密码**（`ProfileController` 跑在 `cloud-auth`，部分走 `RemoteUserService`）和 **其他官方扩展（`ext-open-platform`/`ext-message`/`ext-job-local`）**是否纳管？若 `cloud-auth` 侧直调对象也需审计，是否要求 `ext-audit-diff` 同步提供 `-api` Dubbo 契约供 `cloud-auth` 跨壳投递，还是首期仅由 `system` 进程本地服务承接？
   - **聚合粒度**：修改用户同时改了基本属性 + `roleIds` + `postIds` 时，是**聚合为 1 条 `ext_audit_diff` 记录**（`bizType="sys_user"`，`items` 里含 `"角色"`、`“岗位”`），还是拆分为多条记录？批量操作（如批量删除 `N` 个用户）是拆成 `N` 条对应各自 `bizId` 的 Diff，还是记 1 条摘要？

3. **敏感字段（PII vs `@FieldEncrypt` 密钥 vs `SysConfig` 动态敏感值）脱敏尺度**
   - 对于 `SysUser` / `SysDept` 上标注了 `@FieldEncrypt(deterministic = true)` 的 `phone`、`email`，是否明确通过配置/注解按 `@FieldSensitive` 规则保留可辨识脱敏对比（`138****1234 -> 139****5678`），而对其余未配脱敏策略的 `@FieldEncrypt` 列与 `password` 一律强制记录 `***[ENCRYPTED_CHANGED]`（且永远不存原始密文或散列）？
   - `SysConfig.configValue` 的动态敏感键判定规则（如 `sys.user.initPassword` 及匹配 `password`/`secret`/`token`/`key`/`private` 后缀的配置键）是否按动态遮蔽处理，审计记录内是固定不可逆脱敏还是允许超级管理员查看？

4. **枚举与关联 ID 集合的“译文固化 vs 动态反查”策略**
   - 当修改 `roleIds`、`menuIds`、`deptId`、`status`（字典/枚举）时，是在审计发生瞬间**同步解析并双存**（在 Diff 明细中同时固化原始值 `raw` 与当时名称/标签 `label`，如 `"1024 (运营专员)"`，保证即便未来角色改名或被删，历史审计仍可真实回溯当时含义），还是仅存 ID/编码交由前端列表动态查字典（会导致关联对象删除后显示孤儿 ID）？

5. **数据表存储形态、字段上限与保留期**
   - `ext_audit_diff` 是采用**单主表 + `diff_items_json`（JSON 数组文本）+ `change_summary`（摘要列）**（查询分页性能极优、零跨表 Join，配合每字段值截断上限如 `2048` 字符与单次最多 `200` 个字段防爆库），还是设计主表 + `ext_audit_diff_item` 明细子表（支持按被改字段名检索但写入翻倍）？
   - **只读与保留边界**：`ext_audit_diff` 是否与 `sys_oper_log` 保持同样绝对不可变只读（零删除/清理接口），还是引入类似 `ext-message` 的可配置 `retention-days` 低峰自动归档清理？

6. **双轨管理端 `OperLogDetailDrawer` 扩展壳位与展示模式**
   - 是否在双轨管理端 `SolidSlotTarget` 正式新增第 6 个标准壳位 **`'oper-log-detail'`**，由 `ext-audit-diff` 注册异步插槽组件并在 `OperLogDetailDrawer` 打开且 `traceId` 非空时按需拉取关联 Diff 明细卡片（无变更时静默或展示轻量空态，支持点击跳转 `/ext/audit-diff?traceId=...` 独立菜单页）？
   - 在详情对比渲染上，除结构化字段表格（`<AtengFieldDiffTable>` / VBen 对称 `Table`）外，针对大文本字段（如长备注、JSON 参数文本），是否仅提供折行折叠对比 + 一键复制，确定**不引入** `@atengk/code-editor-vue`（避免引入沉重的 `monaco-editor` 依赖）？
