# 第二阶段 Wave 3 详细实施规格 — Spec 9A：异步任务中心与大数据导入导出 (`ext-task-center`)

> **文档状态**：`已定稿 · B65~B67 (ateng-boot 1.2.2-SNAPSHOT)、C19 (ateng-cloud 1.1.2-SNAPSHOT) 与 U31~U33 (ateng-ui yalc) 均已在底座 dev 闭环并刷新本地联调环境，可按 T1 ~ T6 依次推进实现（合入 main 前仍须锁回底座正式版）`（依据 [`AGENTS.md`](../../AGENTS.md) 重型任务门禁）。
>
> **上游蓝图与决策真源**：[Wave 3 (P1) 总蓝图](./phase2-wave3-p1-extensions-blueprint.md) · [P1-1 异步任务中心三底座调研](./_research/phase2-wave3-p1-task-center-foundations.md) · [`ADR-0005`（可插拔扩展模型）](../adr/0005-kernel-plus-pluggable-extensions.md) · [`ADR-0007`（列表脱敏与详情真明文契约）](../adr/0007-api-list-masking-and-detail-plaintext-contract.md) · [`ADR-0008`（脚手架脱壳与引用计数裁剪）](../adr/0008-scaffold-customization-and-agent-handoff.md) · [`ADR-0010`（双轨管理端架构）](../adr/0010-dual-admin-web-vben-architecture.md) · [`ADR-0020`（异步任务中心架构决策）](../../ateng-solid-server/docs/adr/0020-ext-task-center-architecture.md) · [`contracts.md`](../agents/contracts.md) · [`foundation-enhancements-checklist.md`](./foundation-enhancements-checklist.md)
>
> **关联路线图与上游底座单**：Spec 主工单 [`atengk/ateng-solid#238`](https://github.com/atengk/ateng-solid/issues/238) · 总路线图 [`atengk/ateng-solid#190`](https://github.com/atengk/ateng-solid/issues/190) · 调研单 [`#229`](https://github.com/atengk/ateng-solid/issues/229) · 拍板单 [`#233`](https://github.com/atengk/ateng-solid/issues/233) · P1 收口单 [`#237`](https://github.com/atengk/ateng-solid/issues/237) · 后端底座 [`B65` (`atengk/ateng-boot#1236`)](https://github.com/atengk/ateng-boot/issues/1236)、[`B66` (`#1237`)](https://github.com/atengk/ateng-boot/issues/1237)、[`B67` (`#1238`)](https://github.com/atengk/ateng-boot/issues/1238) · 网关底座 [`C19` (`atengk/ateng-cloud#220`)](https://github.com/atengk/ateng-cloud/issues/220) · 前端底座 [`U31` (`atengk/ateng-ui#402`)](https://github.com/atengk/ateng-ui/issues/402)、[`U32` (`#403`)](https://github.com/atengk/ateng-ui/issues/403)、[`U33` (`#404`)](https://github.com/atengk/ateng-ui/issues/404)

---

## 1. 范围收敛、模块边界与明确非目标

### 1.1 本期交付范围（Spec 9A）

1. **共享内核与系统契约最小增量深接缝**：
   - **`ateng-solid-common`**：在 `io.github.atengk.solid.common.spi.task` 新增零数据库与存储底座依赖的纯 Java SPI 契约（`SolidAsyncTaskHandler`、`SolidAsyncTaskContext`、`SolidAsyncTaskSubmitter`、默认 `@ConditionalOnMissingBean` `NoopSolidAsyncTaskSubmitter`、`TaskCommonAutoConfiguration`、3 个纯 Java 枚举、`AsyncTaskSubmitCommand`/`AsyncTaskResultSummary`/`AsyncTaskPreviewError` 及领域事件 `AsyncTaskFinishedEvent`），使业务域模块与 `ext-task-center` 彻底解耦；
   - **`ateng-solid-system-api` & `cloud-system`**：在 `RemotePermissionService` 微增 1 个零密文聚合核验契约 `checkActorExecution(Long ownerTenantId, Long effectiveTenantId, Long userId, String requiredPermission)`（返回 `ActorExecutionCheckDTO`，同步在 `cloud-system` 补齐 `RemotePermissionDubboFacade` 1:1 透传），消除异步开跑前调 `getAuthUserById` 暴露 `passwordHash` 及跨租户超管重复查表的隐患（同时可直接复用于后续 `Spec 9D ext-workflow`）；
   - **安全审计脱敏**：`bootstrap`、`cloud-system` 与 `deploy/nacos/ateng-solid-cloud-system.yaml` 的 `operate-log.default-exclude-params` 追加 `uploadToken` 与 `params`（防止 `POST /my/tasks` 参数对象中携带的手机号/邮箱明文落入 `sys_oper_log`）。
2. **官方可插拔扩展 `ateng-solid-ext-task-center`（后端零新底座包、双向同源双装配）**：
   - 同源挂载至 `ateng-solid-bootstrap` 与 **`ateng-solid-cloud-system`**，直连内核已常驻的 `ateng-boot-storage`（`StorageOperations` + `[B67]` 前缀过期清理）与 `ateng-boot-excel`（`[B66]` 流式取消/批校验行号进度/抗 OOM `StreamingFailSplitWriter`），坚守 `requiresExtensions: []`（物理与逻辑均完全独立于 `ext-file` 围栏）；
   - 独立双库 Flyway（`ExtensionFlywayConventions`：`ext_task_center`，历史表 `flyway_schema_history_ext_task_center`，顺位 `order = 180`）独占单表 **`ext_async_task`**（继承 `BaseIdEntity` + `TenantAware<Long>`，无软删/无乐观锁字段，全部状态跃迁靠显式条件 CAS SQL）；在 `2000 基础配置` 下幂等写入确定性菜单与权限种子 **`58000 ~ 58002`**（`platform_only = 0`）；独占业务错误码段 **`119000 ~ 119999`**（首期收敛 `119001 ~ 119018`）；
   - 落地双层隔离 API：**个人任务自服务 `/admin/ext/task-center/my/**`**（`@SaCheckLogin` 强锁本人 + 当前工作租户，业务动作实时复核 `Handler#getRequiredPermission()`）与 **全租户任务治理 `/admin/ext/task-center/manage/**`**（`@SaCheckPermission("ext:task-center:manage")`，硬禁跨人下载他人导出/纠错产物）；
   - 落地三模上传 + `POST /my/tasks` 一步原子消费 `uploadToken` 四步安全闸、受控临时文件流式写产物、异步安全复核 + `[B65]` 超管透传、DB CAS + Redis 短标记 + Pub/Sub 跨实例取消、`5m` 租约与 `2m` 两类孤儿自愈、不可变只读重跑、`UserDeletedEvent` 自动取消及每日 `03:45` 三级清理 + `[B67]` 编程式前缀兜底；单开关 `ateng.solid.ext.task-center.enabled=false`、`prod` 缺 Redis / 非法加密主密钥启动期 Fail-Fast。
3. **`ateng-solid-system` 示范接入 `sys_user` 万级异步导出与导入（零破坏现有同步路径）**：
   - 在 `ateng-solid-system` 新增 `SysUserAsyncExportHandler`（`sys_user_export`，支持 ≤ 100,000 行、`@DataScope` + `[B65]`、`@ExcelSensitive` 与可重跑）与 `SysUserAsyncImportHandler`（`sys_user_import`，支持 ≤ 50MB / ≤ 100,000 行、前置轻量计行、每批 500 行 `PARTIAL_COMMIT` 独立短事务、配额截断落库、并发 `DuplicateKeyException` 单批降级剔除及抗 OOM 流式《纠错清单.xlsx》+ 前 200 条脱敏预览）；
   - 原 `POST /admin/system/user/import`（≤ 2MB / ≤ 500 行整批原子）与 `POST /admin/system/user/export`（≤ 50,000 行同步流式）保持 100% 向后兼容。
4. **Cloud 网关路由、Compose 围栏、裁剪清单与分层双轨前端**：
   - Cloud 网关新增 `solid-ext-task-center`（`/admin/ext/task-center/**`, `response-timeout: 60000`, 零白名单），同步为核心既有路由 `solid-storage-local`（`/storage/local/download`）补齐 `response-timeout: 60000`；
   - `deploy/compose/.env.example` 与 `scripts/customize/extensions-manifest.mjs` 注册 `id: 'task-center'`（无新增 `SHARED_FOUNDATION_ASSETS`）；
   - 双轨管理端 1:1 对称落地 `modules/ext-task-center/`（`header-right` 壳位 `order: 15` 轻量抽屉、主控制台 `/ext/task-center` 及 `sys_user` 导入导出双模式接入）：自研端消费 `[U31]`~`[U33]`，VBen 端严守 `ADR-0010` 零 `@atengk/*` 对称自建。

### 1.2 明确非目标（Out of Scope）

1. **严禁新建 `ateng-boot-task` 后端底座模块**：不抽取重型通用任务 Starter，亦不改动外部三大底座（`ateng-boot`、`ateng-cloud`、`ateng-ui`）源码；
2. **严禁混入 Cron 周期调度或审批待办**：周期定时任务归 [`ext-job-local`](./phase2-wave2-spec7b-job-local.md)，审批待办归后续 `ext-workflow`（`Spec 9D`），本扩展仅服务用户触发的异步批处理与导入导出；
3. **严禁对写库型异步导入开放自动重跑或手工重跑**：写库型导入存在部分提交与外部状态变更，失败后仅允许下载流式《纠错清单.xlsx》修改后重新上传；
4. **严禁管理台 `/manage/**` 跨人下载他人导出或纠错产物文件**：持有 `ext:task-center:manage` 权限的管理员仅可查看租户全员任务元信息、脱敏参数、脱敏预览与强制取消未决任务，绝对禁止下载他人产物绕过 `@DataScope` 隔离；
5. **严禁异步线程调用 `StpUtil` / `LoginHelper`，严禁使用全量 DOM `WorkbookFactory.create` 回写大导入错误文件**：所有异步执行线程仅依赖持久化上下文与实时 `system-api` 复核；所有大导入差错导出统一走 `[B66]` `StreamingFailSplitWriter` 流式隔离输出；
6. **严禁修改全局 `ateng.boot.storage.lifecycle-cleaner.*` 开关配置**：防止单扩展开关耦合全局存储或触发裁剪污染，`task-center/input/` 与 `task-center/artifact/` 兜底清理统一由任务中心 `03:45` 调度直接调用 `[B67]` 编程式 API；
7. **严禁在后台开放手工删改历史任务台账接口**：任务台账由系统在 `task-retention-days`（默认 `30` 天）到期后统一按 ANSI 两步法自动归档清理；
8. **VBen 管理端严禁引入 `@atengk/*`**：退避轮询状态机、安全直链下载、分片直传及组件增强均须在 `ateng-solid-admin-web-vben` 内部以纯 Vue 3 + `antdv-next` 1:1 对称实现。

---

## 2. 共享内核与安全守卫最小增量深接缝

### 2.1 `ateng-solid-common` 异步任务 SPI 契约（`io.github.atengk.solid.common.spi.task`）

在 `ateng-solid-common` 的 `io.github.atengk.solid.common.spi.task` 包新增以下零数据库、零 Web、零存储底座依赖的纯 Java POJO 契约（全部 DTO / Command / Event 实现 `Serializable`）：

1. **纯 Java 枚举（刻意不实现 `IBaseEnum`）**：
   > **防枚举污染守卫**：`ateng.boot.web.enum.scan-packages` 全局扫描 `io.github.atengk.solid` 暴露给 `/admin/system/enums`。为防止 `ext-task-center` 运行期停用或物理裁剪后在纯内核暴露废弃任务枚举，以下 3 个任务领域枚举**禁止实现 `IBaseEnum`**（与 `MessageChannelType` 同构），供任务中心与前后端契约直接消费。

   ```java
   package io.github.atengk.solid.common.spi.task;

   /**
    * 异步任务业务大类枚举。
    */
   public enum AsyncTaskType {
       IMPORT,
       EXPORT,
       BATCH
   }

   /**
    * 异步任务写入提交模式枚举。
    */
   public enum AsyncTaskCommitMode {
       /** 按批次独立短事务提交合法行，允许部分成功并输出纠错文件 */
       PARTIAL_COMMIT,
       /** 整批校验全部通过后再统一落库 */
       VALIDATE_ALL_FIRST,
       /** 只读类任务（如大数据查询导出） */
       READ_ONLY
   }

   /**
    * 异步任务 6 态纯净执行状态枚举（产物生命周期由独立清理字段正交追踪）。
    */
   public enum AsyncTaskStatus {
       PENDING,
       RUNNING,
       SUCCESS,
       PARTIAL_SUCCESS,
       FAILED,
       CANCELLED;

       /**
        * 判断当前状态是否已进入不可逆终态。
        *
        * @return 处于终态返回 {@code true}
        */
       public boolean isTerminal() {
           return this == SUCCESS || this == PARTIAL_SUCCESS || this == FAILED || this == CANCELLED;
       }
   }
   ```

2. **结构化载体与提交指令（均实现 `Serializable`）**：
   ```java
   package io.github.atengk.solid.common.spi.task;

   /**
    * 异步导入单条截断预览错误条目（PII 字段须由具体 Handler 在写入前完成掩码）。
    */
   public record AsyncTaskPreviewError(
           Integer rowNum,
           String columnName,
           String errorMessage,
           String rawValue
   ) implements Serializable {
   }

   /**
    * 异步任务结构化结果摘要（写入 result_summary_json）。
    */
   public record AsyncTaskResultSummary(
           long totalCount,
           long processedCount,
           long successCount,
           long failCount,
           boolean previewTruncated,
           List<AsyncTaskPreviewError> previewErrors,
           Map<String, Object> extra
   ) implements Serializable {
       public AsyncTaskResultSummary {
           previewErrors = previewErrors == null ? Collections.emptyList() : List.copyOf(previewErrors);
           extra = extra == null ? Collections.emptyMap() : Collections.unmodifiableMap(new LinkedHashMap<>(extra));
       }
   }

   /**
    * 编程式异步任务提交指令（经 SolidAsyncTaskSubmitter 发起）。
    */
   public record AsyncTaskSubmitCommand(
           Long tenantId,
           Long operatorUserId,
           String operatorUsername,
           Long operatorOwnerTenantId,
           boolean operatorSuperAdmin,
           String taskCode,
           String taskName,
           String paramsJson,
           String sourceObjectKey,
           String sourceFilename,
           long sourceFileSize
   ) implements Serializable {
   }
   ```

3. **处理器 SPI 与执行上下文（`SolidAsyncTaskHandler` & `SolidAsyncTaskContext`）**：
   ```java
   package io.github.atengk.solid.common.spi.task;

   /**
    * 业务域异步任务处理器 SPI（注册为 Spring Bean 即自动纳管至任务中心白名单）。
    */
   public interface SolidAsyncTaskHandler {

       long DEFAULT_MAX_SOURCE_FILE_BYTES = 50L * 1024 * 1024;
       int DEFAULT_MAX_ROWS = 100_000;

       /** 唯一任务编码（小写字母/数字/下划线，如 "sys_user_export"） */
       String getTaskCode();

       /** 面向用户的任务类型展示名（如 "用户数据异步导出"） */
       String getDisplayName();

       /** 任务业务大类 */
       AsyncTaskType getTaskType();

       /** 事务提交模式 */
       AsyncTaskCommitMode getCommitMode();

       /** 发起/重跑及开跑前实时复核所需的业务权限标识（如 "system:user:export"，非空） */
       String getRequiredPermission();

       /** 是否允许用户对已达终态的任务按原参数新建重跑（默认仅只读导出允许） */
       default boolean isRerunnable() {
           return getTaskType() == AsyncTaskType.EXPORT && getCommitMode() == AsyncTaskCommitMode.READ_ONLY;
       }

       /** 提交任务时是否必须预先上传源文件（默认 IMPORT 任务必填） */
       default boolean isSourceFileRequired() {
           return getTaskType() == AsyncTaskType.IMPORT;
       }

       /** 允许上传的源文件小写扩展名白名单（不含点） */
       default Set<String> getAllowedSourceExtensions() {
           return Set.of("xlsx");
       }

       /** 允许上传的源文件字节上限（默认 50MB） */
       default long getMaxSourceFileBytes() {
           return DEFAULT_MAX_SOURCE_FILE_BYTES;
       }

       /** 允许处理的单任务最大业务数据行数（默认 100,000） */
       default int getMaxRows() {
           return DEFAULT_MAX_ROWS;
       }

       /** 提交前校验并规范化业务 JSON 参数，返回待加密落库的规范化 JSON（不合法时抛出 BusinessException） */
       default String normalizeAndValidateParams(String rawParamsJson) {
           return rawParamsJson == null || rawParamsJson.isBlank() ? "{}" : rawParamsJson;
       }

       /** 基于规范化参数生成供前端与管理台展示的脱敏摘要 JSON（严禁保留手机号/邮箱/密钥等明文） */
       default String formatDisplayParams(Long tenantId, String normalizedParamsJson) {
           return "{}";
       }

       /** 执行异步任务核心逻辑（不得在内部调用 StpUtil 或 LoginHelper） */
       void execute(SolidAsyncTaskContext context) throws Exception;
   }
   ```

   ```java
   package io.github.atengk.solid.common.spi.task;

   /**
    * 异步任务受控执行上下文（隔离任务中心数据库与对象存储实现细节）。
    */
   public interface SolidAsyncTaskContext {

       @FunctionalInterface
       interface ArtifactWriter {
           void write(OutputStream out) throws Exception;
       }

       Long getTaskId();
       Long getTenantId();
       Long getOperatorUserId();
       String getOperatorUsername();
       Long getOperatorOwnerTenantId();
       boolean isOperatorSuperAdmin();
       String getTaskCode();
       String getParamsJson();
       String getSourceObjectKey();
       String getSourceFilename();
       long getSourceFileSize();

       /** 实时探测取消标记（DB/Redis 双轨标记 + 线程中断） */
       boolean isCancelled();

       /** 命中取消信号时立即中断并抛出任务取消受控异常 */
       void throwIfCancelled();

       /** 预扫或查询得出精确总行数后回填 totalCount */
       void reportTotal(long totalCount);

       /** 节流上报当前执行进度（processedCount、successCount、failCount 及阶段文案） */
       void reportProgress(long processedCount, long successCount, long failCount, String stageMessage);

       /** 打开导入源文件的只读流（用完须由调用方关闭） */
       InputStream openSourceStream() throws IOException;

       /**
        * 流式写出产物（由任务中心以受控本地临时文件承载 OutputStream，写出成功后按精确长度流式上传 StorageOperations 并即刻删除临时文件；
        * 若 writer 抛出异常或任务已取消，绝不上传半成品产物）。
        */
       void writeArtifact(String filename, String contentType, ArtifactWriter writer) throws Exception;

       /** 设置结构化执行结果摘要（截断错误预览等） */
       void setResultSummary(AsyncTaskResultSummary summary);
   }
   ```

4. **提交门面 SPI、无害兜底装配与终态领域事件**：
   - `SolidAsyncTaskSubmitter`：暴露 `default boolean isAvailable() { return false; }` 与 `Long submit(AsyncTaskSubmitCommand command)`；
   - `NoopSolidAsyncTaskSubmitter`：实现 `SolidAsyncTaskSubmitter`，`isAvailable()` 返回 `false`，调用 `submit(...)` 抛出 `new BusinessException(CommonResultCode.SERVICE_UNAVAILABLE, "异步任务中心未启用")`（防止静默吞任务）；
   - `TaskCommonAutoConfiguration`（注册于 `ateng-solid-common` 的 `AutoConfiguration.imports`）：`@AutoConfiguration` + `@Bean @ConditionalOnMissingBean(SolidAsyncTaskSubmitter.class)` 注册 `NoopSolidAsyncTaskSubmitter`；
   - `AsyncTaskFinishedEvent`（位于 `io.github.atengk.solid.common.event` 或 `spi.task`，实现 `DomainEvent`）：在终态落库提交后经 `DomainEventPublisher#publishAfterCommit`（或非事务直发）发布，字段含 `eventId`、`occurredAt`、`tenantId`、`traceId`、`taskId`、`operatorUserId`、`taskCode`、`taskName`、`taskType`、`finalStatus`、`totalCount`、`successCount`、`failCount`、`hasArtifact`、`errorMessage`、`finishedAt`（供未来如站内信提醒等扩展按需零耦合订阅）。

### 2.2 `ateng-solid-system-api` 与 `cloud-system` 最小增量（异步开跑前零密文安全复核）

> **与原总蓝图对比修正**：原蓝图预期 `system-api` 零增量，但一手核查证实：现有 `getAuthUserById` 会向非认证模块暴露 `passwordHash` 慢哈希密文，且 `RemotePermissionService` 缺少单点权限/超管聚合判定。故微增 1 个纯净无密文契约并同步更新 [Wave 3 (P1) 总蓝图](./phase2-wave3-p1-extensions-blueprint.md)（本契约亦可直接复用于 `Spec 9D ext-workflow`）。

1. **`io.github.atengk.solid.system.api.dto.ActorExecutionCheckDTO`**：
   ```java
   public record ActorExecutionCheckDTO(
           boolean userActive,
           boolean superAdmin,
           boolean permitted
   ) implements Serializable {
   }
   ```
2. **`RemotePermissionService#checkActorExecution` & `RemotePermissionDubboFacade`**：
   - 在 `RemotePermissionService` 新增方法：
     `ActorExecutionCheckDTO checkActorExecution(Long ownerTenantId, Long effectiveTenantId, Long userId, String requiredPermission)`；
   - 在 `ateng-solid-cloud-system` `RemotePermissionDubboFacade` 补齐 1:1 `@DubboService` 委托透传；
   - **`RemotePermissionServiceImpl` 内部实现精确规则**：
     1. 判空：`ownerTenantId == null || effectiveTenantId == null || userId == null` 返回 `(false, false, false)`；
     2. 核验账号在职：在 `TenantContextHolder.runWithTenant(ownerTenantId, ...)` 且 `DataPermissionContextHolder.runWithoutPermission(...)` 下按主键与租户查 `sys_user`（仅 `select(SysUser::getId, SysUser::getStatus)`，自动附加 `deleted = 0`，**零加载 `passwordHash` 等敏感列**），若不存在或 `status != 0` 直接返回 `(false, false, false)`；
     3. 判定平台超管与防越权跨租户：仅当 `0L.equals(ownerTenantId)` 时查 `sysUserRoleMapper.selectActiveRolesByUserId(0L, userId)` 是否含有效 `super_admin` 角色，得出 `superAdmin`；若 `!Objects.equals(ownerTenantId, effectiveTenantId) && !superAdmin` 直接返回 `(true, false, false)`；
     4. 权限码匹配：若 `requiredPermission` 为空白返回 `(true, superAdmin, true)`；若 `superAdmin == true` 返回 `(true, true, true)`（与线上 Sa-Token `*:*:*` 语义一致）；否则一次查询该用户在 `effectiveTenantId` 下的有效角色菜单集合，结合 `effectiveTenantId` 套餐权限与停用扩展菜单过滤（复用既有 `MenuFilterContext` + `collectReachablePermissions`），支持精确匹配与通配符 `*:*:*` 匹配后返回 `(true, false, permitted)`（零 N+1）。

### 2.3 操作日志脱敏参数与架构守卫对齐

1. **审计日志脱敏**：在 `ateng-solid-bootstrap/src/main/resources/application.yml`、`ateng-solid-cloud-system/src/main/resources/application.yml` 及 `deploy/nacos/ateng-solid-cloud-system.yaml` 的 `ateng.boot.web.operate-log.default-exclude-params` 追加：
   - `uploadToken`
   - `params`（防止 `POST /admin/ext/task-center/my/tasks` 请求体中的筛选明文如 `params.phone` 落入 `sys_oper_log`）
2. **ArchUnit 架构守卫要求**：
   - `ateng-solid-ext-task-center` 严格位于 `io.github.atengk.solid.ext.taskcenter..`，受 `ArchitectureGuardTest` 规则 18 约束：**严禁依赖 `system` 实现包、`auth`、`security`、任何 `cloud-*` 或任何其他 `ext-*` 模块**；
   - `service` / `support` / `scheduler` / `handler` 包零 `jakarta.servlet` 导入，Controller 全部显式标注 `@SaCheckLogin` / `@SaCheckPermission`；
   - `ext-task-center` 与业务 `Handler` 异步工作线程中**严禁引用 `cn.dev33.satoken.stp.StpUtil` 或 `io.github.atengk.boot.satoken.util.LoginHelper`**。

---

## 3. `ateng-solid-ext-task-center` 后端详细设计与 `sys_user` 示范接入

### 3.1 模块坐标、依赖边界与自动装配

1. **模块坐标与边界**：
   - Maven 坐标：`io.github.atengk:ateng-solid-ext-task-center`，同源挂载至 `ateng-solid-bootstrap/pom.xml` 与 `ateng-solid-cloud/ateng-solid-cloud-system/pom.xml`（均包裹 `<!-- === EXT:TASK_CENTER_DEP:START === -->` 围栏）。
   - **允许依赖**：`ateng-solid-common`、`ateng-solid-system-api`、`ateng-boot-web`、`ateng-boot-mybatis-plus`、`ateng-boot-satoken`、`ateng-boot-storage`、`ateng-boot-excel`、`ateng-boot-flyway`（`<optional>true</optional>`）、`ateng-boot-redis`（`<optional>true</optional>`）。
   - **绝对禁止依赖**：`ateng-solid-system`、`ateng-solid-auth`、`ateng-solid-security`、`ateng-solid-ext-file`、`ateng-solid-ext-notice`、`ateng-solid-ext-job-local` 及其他任何 `ext-*`（严格 `requiresExtensions: []`）。
2. **`SolidExtensionDescriptor`**：
   - `getExtensionId()` 返回 `"task-center"`；
   - `exposeBeforeLogin()` 返回 `false`；
   - `isMonolithOnlyForFrontend()` 返回 `false`；
   - `isTenantPackageGated()` 返回 `true`（开启多租户时，需归属租户套餐授予对应权限/菜单）。
3. **`ExtTaskCenterAutoConfiguration`**：
   - 标注 `@AutoConfiguration(beforeName = "io.github.atengk.solid.common.autoconfigure.TaskCommonAutoConfiguration", afterName = "com.baomidou.mybatisplus.autoconfigure.MybatisPlusAutoConfiguration")` 与 `@ConditionalOnProperty(prefix = "ateng.solid.ext.task-center", name = "enabled", havingValue = "true")`；
   - 注册 `ExtTaskCenterEnvironmentPostProcessor`（可选或直用属性类默认值，无跨扩展共享底座冲突）与 `FlywayModuleRegistration`（`@ConditionalOnClass(FlywayModuleRegistration.class)` 守卫）：
     - `moduleName`: `ExtensionFlywayConventions.moduleName("task-center")`（即 `ext_task_center`）
     - `historyTable`: `ExtensionFlywayConventions.historyTableName("task-center")`（即 `flyway_schema_history_ext_task_center`）
     - `locations`: `ExtensionFlywayConventions.migrationLocation("task-center")`（即 `classpath:db/migration/ext_task_center/{vendor}`）
     - `order`: `ExtensionFlywayConventions.DEFAULT_MODULE_ORDER + 80`（即 **`180`**）
     - `baselineVersion`: `ExtensionFlywayConventions.DEFAULT_BASELINE_VERSION`（`"0"`）。

### 3.2 双库 Flyway DDL 与确定性菜单种子（`V1.0.0__ext_task_center_init.sql`）

1. **实体基类与多租户规则**：
   - `ExtAsyncTask` 实体继承 `io.github.atengk.boot.mybatisplus.entity.BaseIdEntity`（无 `deleted`、无 `version`）并实现 `TenantAware<Long>`，严禁向 `TenantIgnoreTableProvider` 注册 `ext_async_task`。
   - 标志位列 `operator_super_admin`、`source_cleaned`、`artifact_cleaned` 在持久化层统一存储 `0`/`1`（Entity 为 `Integer`），对外 VO 映射为 `Boolean`；
   - `params_json` 标注 `@FieldEncrypt(failOnDecryptError = true)` 并指定 `StrictEncryptTypeHandler` 加密落库，永不直接映射至任何前端 VO。
2. **MySQL 8.x 完整建表与种子脚本**（`classpath:db/migration/ext_task_center/mysql/V1.0.0__ext_task_center_init.sql`）：

   ```sql
   -- ============================================================================
   -- ext-task-center 异步任务中心 MySQL 初始化脚本 (V1.0.0)
   -- 独占单表 ext_async_task（行级多租户隔离）与 58000 ~ 58002 确定性菜单权限种子
   -- ============================================================================

   CREATE TABLE IF NOT EXISTS ext_async_task (
       id                         BIGINT        NOT NULL COMMENT '主键ID（雪花ID）',
       tenant_id                  BIGINT        NOT NULL DEFAULT 0 COMMENT '任务所属工作租户ID',
       task_code                  VARCHAR(64)   NOT NULL COMMENT '业务处理器唯一编码（如 sys_user_export）',
       task_name                  VARCHAR(128)  NOT NULL COMMENT '面向用户的任务展示名称',
       task_type                  VARCHAR(16)   NOT NULL COMMENT '任务类型（IMPORT / EXPORT / BATCH）',
       commit_mode                VARCHAR(32)   NOT NULL COMMENT '提交模式（PARTIAL_COMMIT / VALIDATE_ALL_FIRST / READ_ONLY）',
       rerun_from_task_id         BIGINT        NULL COMMENT '重跑来源任务ID（仅不可变重跑新建时回填）',
       status                     VARCHAR(32)   NOT NULL COMMENT '6态执行状态（PENDING / RUNNING / SUCCESS / PARTIAL_SUCCESS / FAILED / CANCELLED）',
       progress                   INT           NOT NULL DEFAULT 0 COMMENT '执行进度百分比（0~100）',
       stage_message              VARCHAR(255)  NULL COMMENT '当前阶段可读提示文案',
       total_count                BIGINT        NOT NULL DEFAULT 0 COMMENT '总数据条数',
       processed_count            BIGINT        NOT NULL DEFAULT 0 COMMENT '已处理条数',
       success_count              BIGINT        NOT NULL DEFAULT 0 COMMENT '成功条数',
       fail_count                 BIGINT        NOT NULL DEFAULT 0 COMMENT '失败条数',
       error_code                 VARCHAR(32)   NULL COMMENT '终态失败错误码',
       error_message              VARCHAR(500)  NULL COMMENT '终态脱敏错误摘要',
       operator_user_id           BIGINT        NOT NULL COMMENT '提交操作人用户ID',
       operator_username          VARCHAR(64)   NOT NULL COMMENT '提交操作人账号快照',
       operator_owner_tenant_id   BIGINT        NOT NULL DEFAULT 0 COMMENT '提交操作人自身归属租户ID（用于开跑前安全复核）',
       operator_super_admin       TINYINT       NOT NULL DEFAULT 0 COMMENT '提交瞬间是否平台超级管理员（0否 1是，开跑前须实时复核）',
       params_json                MEDIUMTEXT    NULL COMMENT '严格加密的规范化业务参数JSON（v1:密文，仅执行与重跑反序列化，永不出库至VO）',
       params_display_json        TEXT          NULL COMMENT '脱敏后的可读参数摘要JSON（供个人与管理台查看）',
       result_summary_json        MEDIUMTEXT    NULL COMMENT '结构化执行结果摘要JSON（含前200条脱敏纠错预览）',
       source_object_key          VARCHAR(512)  NULL COMMENT '导入源文件对象存储键（task-center/input/...）',
       source_filename            VARCHAR(255)  NULL COMMENT '导入源文件原始文件名',
       source_file_size           BIGINT        NOT NULL DEFAULT 0 COMMENT '导入源文件字节大小',
       source_cleaned             TINYINT       NOT NULL DEFAULT 0 COMMENT '导入源文件是否已物理清理（0否 1是，无源文件记1或随终态置1）',
       artifact_object_key        VARCHAR(512)  NULL COMMENT '产物或纠错清单对象存储键（task-center/artifact/...）',
       artifact_filename          VARCHAR(255)  NULL COMMENT '产物下载显示文件名',
       artifact_content_type      VARCHAR(128)  NULL COMMENT '产物MIME类型',
       artifact_file_size         BIGINT        NOT NULL DEFAULT 0 COMMENT '产物文件字节大小',
       artifact_expire_time       DATETIME      NULL COMMENT '产物过期时间（与status正交，过期不改写status）',
       artifact_cleaned           TINYINT       NOT NULL DEFAULT 0 COMMENT '产物文件是否已物理清理（0未清理 1已清理/过期）',
       worker_node                VARCHAR(128)  NULL COMMENT '当前持有租约的执行节点标识',
       lease_expire_time          DATETIME      NULL COMMENT '运行中租约过期时间（5分钟续租，超期由2分钟扫描收敛为FAILED）',
       started_at                 DATETIME      NULL COMMENT '实际开始执行时间',
       finished_at                DATETIME      NULL COMMENT '进入终态时间',
       trace_id                   VARCHAR(64)   NULL COMMENT '提交请求链路追踪ID',
       create_by                  VARCHAR(64)   NOT NULL DEFAULT 'SYSTEM' COMMENT '创建人',
       create_time                DATETIME      NOT NULL COMMENT '创建时间',
       update_time                DATETIME      NOT NULL COMMENT '更新时间',
       PRIMARY KEY (id),
       KEY idx_ext_task_my (tenant_id, operator_user_id, create_time),
       KEY idx_ext_task_manage (tenant_id, status, task_type, create_time),
       KEY idx_ext_task_lease (status, lease_expire_time),
       KEY idx_ext_task_status_create (status, create_time),
       KEY idx_ext_task_artifact_clean (artifact_cleaned, artifact_expire_time),
       KEY idx_ext_task_create_time (create_time)
   ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='异步任务中心任务台账表';

   -- ----------------------------------------------------------------------------
   -- ext-task-center 确定性菜单与按钮权限种子（58000 ~ 58002，挂于 2000 基础配置目录，platform_only=0）
   -- ----------------------------------------------------------------------------

   INSERT INTO sys_menu (
       id, parent_id, menu_type, title, name, path, component, redirect, perms, icon,
       sort, visible, status, keep_alive, is_external, platform_only,
       create_by, create_time, update_by, update_time, deleted
   )
   SELECT 58000, 2000, 'C', '异步任务中心', 'ExtTaskCenter', '/ext/task-center', 'ext/task-center/index', NULL, NULL, 'List',
          9, 0, 0, 1, 0, 0,
          'SYSTEM', '2026-01-01 00:00:00', 'SYSTEM', '2026-01-01 00:00:00', 0
   FROM (SELECT 1 AS seed_anchor) t
   WHERE NOT EXISTS (SELECT 1 FROM sys_menu WHERE id = 58000);

   INSERT INTO sys_menu (
       id, parent_id, menu_type, title, name, path, component, redirect, perms, icon,
       sort, visible, status, keep_alive, is_external, platform_only,
       create_by, create_time, update_by, update_time, deleted
   )
   SELECT 58001, 58000, 'F', '任务中心查询', NULL, NULL, NULL, NULL, 'ext:task-center:list', NULL,
          1, 0, 0, 0, 0, 0,
          'SYSTEM', '2026-01-01 00:00:00', 'SYSTEM', '2026-01-01 00:00:00', 0
   FROM (SELECT 1 AS seed_anchor) t
   WHERE NOT EXISTS (SELECT 1 FROM sys_menu WHERE id = 58001);

   INSERT INTO sys_menu (
       id, parent_id, menu_type, title, name, path, component, redirect, perms, icon,
       sort, visible, status, keep_alive, is_external, platform_only,
       create_by, create_time, update_by, update_time, deleted
   )
   SELECT 58002, 58000, 'F', '全租户任务治理', NULL, NULL, NULL, NULL, 'ext:task-center:manage', NULL,
          2, 0, 0, 0, 0, 0,
          'SYSTEM', '2026-01-01 00:00:00', 'SYSTEM', '2026-01-01 00:00:00', 0
   FROM (SELECT 1 AS seed_anchor) t
   WHERE NOT EXISTS (SELECT 1 FROM sys_menu WHERE id = 58002);
   ```

3. **PostgreSQL 15+/18（兼容 H2 PG 模式）对称映射要点**（`classpath:db/migration/ext_task_center/postgresql/V1.0.0__ext_task_center_init.sql`）：
   - `TINYINT` ➔ `SMALLINT`（`operator_super_admin`、`source_cleaned`、`artifact_cleaned`）；
   - `DATETIME` ➔ `TIMESTAMP`（`artifact_expire_time`、`lease_expire_time`、`started_at`、`finished_at`、`create_time`、`update_time`）；
   - `MEDIUMTEXT` ➔ `TEXT`（`params_json`、`result_summary_json`）；
   - 建表体内仅留 `PRIMARY KEY (id)`，禁止内联 `COMMENT` 与 `KEY`，独立使用 `CREATE INDEX IF NOT EXISTS idx_ext_task_* ON ext_async_task (...);`（6 个索引名与列名 1:1 一致）以及 `COMMENT ON TABLE / COLUMN`；
   - `sys_menu` 幂等种子采用与 MySQL 完全一致的标准 ANSI `INSERT INTO sys_menu ... SELECT ... FROM (SELECT 1 AS seed_anchor) t WHERE NOT EXISTS (...)` 写法。

### 3.3 对象存储隔离前缀与“三模上传 + 提交一步原子消费”协议

1. **对象键规范（严禁 `.tmp` 后缀）**：
   - **导入源文件**：`task-center/input/{tenantId}/{yyyyMMdd}/{uploadToken}.{ext}`（保留真实小写后缀如 `.xlsx`，适配 `StorageGuard` 魔数检查）；
   - **导出/纠错产物**：`task-center/artifact/{tenantId}/{yyyyMMdd}/{taskId}.{ext}`（如 `.xlsx`）。
2. **三模自适应上传裁决与会话绑定**：
   - 上传初始化 `POST /admin/ext/task-center/my/upload/init` 必传 `{ taskCode, originalName, contentType?, fileSize }`：
     1. 校验 `Handler` 存在、允许源文件、`originalName` 合法且扩展名命中 `handler.getAllowedSourceExtensions()`、`fileSize` 落入 `(0, Math.min(properties.getMaxFileSize(), handler.getMaxSourceFileBytes())]`；
     2. 校验当前登录人实时拥有 `handler.getRequiredPermission()`；
     3. 复刻 `ext-file` 裁决模式：当 `uploadMode == SERVER_PROXY` 或底层驱动为 `local` ➔ `SERVER_PROXY`（按 `partSize` 切片，代理单片硬上限 `8MB`）；否则 S3 驱动下 `fileSize < presignedSingleThreshold (20MB)` ➔ `PRESIGNED_SINGLE`（直签 PUT URL），否则 `PRESIGNED_MULTIPART`（`storage.initiateChunkedUpload` + 逐片直签 PUT URL，自动剥离浏览器禁传头 `Content-Length`/`Host`/`Connection`）；
     4. 上传会话强绑定 `(tenantId, operatorUserId, taskCode, objectKey, declaredSize, uploadMode, multipartUploadId?)`：Redis 可用时强制走 Redis Lua 原子状态机并严格 Fail-Closed（异常抛 `119017`）；单机无 Redis 时降级有界内存映射。
3. **`POST /my/tasks` 一步原子消费 `uploadToken` 四步安全闸（无多余 `/upload/confirm` 端点）**：
   - 若提交要求源文件的任务，前端携带上传完成后的 `uploadToken` 直接请求 `POST /admin/ext/task-center/my/tasks`：
     1. **原子抢占会话**：校验 `uploadToken` 属于当前 `(tenantId, operatorUserId)` 且 `session.taskCode == request.taskCode`，原子从 `INIT` 置为 `CONSUMING`（防并发提交双消费同一文件）；
     2. **分片服务端合并**：若 `uploadMode != PRESIGNED_SINGLE && totalParts > 1`，后端主动调用 `storage.completeChunkedUpload`；
     3. **真实落盘字节核对**：调用 `storage.getMetadata(objectKey)` 校验存储对象存在且真实字节数 `== declaredSize && <= maxSourceFileBytes`；
     4. **前 `8KB` 魔数嗅探**：调用 `storage.download(objectKey, 0, 8192)` 校验真实内容符合 `.xlsx`（ZIP `PK` 头）或目标白名单格式（防止伪装脚本/空壳文件进入执行池）；
   - 任一步校验失败立即删除已写存储对象（或中止未决分片）并清除会话，随后拒单抛错；若用户上传中途放弃未调 `/my/tasks`，弃传对象由每日 `03:45` `[B67]` `cleanExpiredObjects("task-center/input/", Duration.ofHours(24))` 自动回收。

### 3.4 全量管理端 HTTP 端点契约（`/admin/ext/task-center/**`）

> 全部端点位于 `/admin/ext/task-center/**`，**零 `@Anonymous` 端点**，全部经由 `TenantAvailabilityInterceptor` 与工作租户边界保护。

| 分组 | 端点 | 鉴权与切面 | 核心契约与安全规则 |
| :--- | :--- | :--- | :--- |
| **个人上传** | **`GET /admin/ext/task-center/my/handlers`** | `@SaCheckLogin` | 返回当前用户在当前工作租户下拥有 `requiredPermission` 的处理器元数据列表 `List<TaskHandlerMetaVO>`（`taskCode`, `displayName`, `taskType`, `commitMode`, `rerunnable`, `sourceFileRequired`, `allowedSourceExtensions`, `maxSourceFileBytes`, `maxRows`） |
| **个人上传** | **`POST /admin/ext/task-center/my/upload/init`** | `@SaCheckLogin`<br>`@RateLimiter(USER, 60/60s)` | 入参：`TaskUploadInitRequest(taskCode, originalName, contentType?, fileSize)`；校验权限/扩展名/体积后返回 `TaskUploadInitVO`（`uploadToken`, `uploadMode`, `objectKey`, `partSize`, `totalParts`, `uploadUrl`, `uploadHeaders`, `partUrls`, `expireAt`） |
| **个人上传** | **`PUT /admin/ext/task-center/my/upload/proxy/{uploadToken}/{partNumber}`** | `@SaCheckLogin`<br>`consumes=application/octet-stream`<br>（免 `@OperateLog`） | Local/代理模式流式分片代理端点；强制校验 `Content-Length` 匹配 `ExactLengthInputStream` 与 `(tenantId, operatorUserId)` 归属；返回 `TaskUploadPartVO` |
| **个人上传** | **`POST /admin/ext/task-center/my/upload/abort`** | `@SaCheckLogin` | 入参：`TaskUploadAbortRequest(uploadToken)`；校验归属后幂等中止分片、清理已上传对象并删会话 |
| **个人任务** | **`POST /admin/ext/task-center/my/tasks`** | `@SaCheckLogin`<br>`@RateLimiter(USER, 30/60s)`<br>`@OperateLog(INSERT)` | 入参：`TaskCreateRequest(taskCode, taskName?, params?, uploadToken?)`；一步消费 `uploadToken` 安全闸 + 实时权限校验 + 参数规范化 + 分布式锁原子判并发配额 + 落库 `PENDING` + 事务提交后派发；返回 `TaskCreateVO(taskId, taskCode, status, message)`（实现前端 `AsyncExportReceipt` 对接） |
| **个人任务** | **`GET /admin/ext/task-center/my/tasks/page`** | `@SaCheckLogin` | 入参：`MyTaskPageQuery`（继承 `PageQuery`，含 `taskCode?`, `taskType?`, `status?`, `keyword?`, `beginTime?`, `endTime?`）；强制锁定 `tenant_id` 与 `operator_user_id == 当前用户`；返回 `PageResult<TaskItemVO>`（仅含轻量列与脱敏展示摘要，叠加 Redis 热进度覆盖） |
| **个人任务** | **`GET /admin/ext/task-center/my/tasks/recent`** | `@SaCheckLogin` | 入参：`limit?`（默认 `20`，夹逼 `[1, 20]`）；供顶栏 `header-right` 轻量抽屉消费，按“进行中优先 + 创建时间倒序”返回 `TaskRecentOverviewVO(runningCount, items: List<TaskItemVO>)`（不含大 JSON 预览） |
| **个人任务** | **`GET /admin/ext/task-center/my/tasks/{id}`** | `@SaCheckLogin` | 校验归属 `tenant_id` 与 `operator_user_id == 当前用户`（越权返回 `119001`）；融合 Redis 热进度返回 `TaskDetailVO`（含 `paramsDisplay`、`resultSummary` 前 200 条脱敏预览、`canCancel`/`canDownload`/`canRerun`，严禁返回 `paramsJson`） |
| **个人任务** | **`POST /admin/ext/task-center/my/tasks/{id}/cancel`** | `@SaCheckLogin`<br>`@OperateLog(UPDATE)` | 校验本人归属；执行 DB CAS + Redis 短标帜 + Pub/Sub 跨实例广播；若已达终态抛出 `119007` |
| **个人任务** | **`GET /admin/ext/task-center/my/tasks/{id}/download-url`** | `@SaCheckLogin` | 校验本人归属、`artifactObjectKey` 非空、`artifactCleaned == 0`（已清理抛 `119010`）且 `artifactExpireTime` 未过；现签 `5m` `StorageOperations.getPresignedUrl`（强制 `attachment` + 清洗后安全文件名），返回 `TaskDownloadUrlVO(taskId, url, filename, fileSize, expireAt)` |
| **个人任务** | **`POST /admin/ext/task-center/my/tasks/{id}/rerun`** | `@SaCheckLogin`<br>`@RateLimiter(USER, 20/60s)`<br>`@OperateLog(INSERT)` | 校验本人归属、原任务处于终态、`handler.isRerunnable() == true`（写库导入抛出 `119008`）、实时重验业务权限；解密原 `params_json` 重新校验后**新建独立任务行**（记 `rerunFromTaskId`），返回 `TaskCreateVO` |
| **全租户治理** | **`GET /admin/ext/task-center/manage/tasks/page`** | `@SaCheckPermission("ext:task-center:manage")` | 入参：`ManageTaskPageQuery`（含 `taskCode?`, `taskType?`, `status?`, `operatorUsername?`, `beginTime?`, `endTime?`）；查当前工作租户全员任务分页 `PageResult<TaskItemVO>`（`canDownload` 强制恒 `false`，无敏感明文） |
| **全租户治理** | **`GET /admin/ext/task-center/manage/tasks/{id}`** | `@SaCheckPermission("ext:task-center:manage")` | 返回当前工作租户下任意任务的脱敏 `TaskDetailVO`（含 `paramsDisplay` 与脱敏 `resultSummary`，`canDownload = false`、`canRerun = false`） |
| **全租户治理** | **`POST /admin/ext/task-center/manage/tasks/{id}/cancel`** | `@SaCheckPermission("ext:task-center:manage")`<br>`@OperateLog(UPDATE)` | 入参：`TaskForceCancelRequest(reason?)`；在当前工作租户内对他人/本人未决任务执行 CAS 强制取消（`errorMessage` 记录 `"管理员强制取消[: 原因]"`）并广播跨实例中断 |

> **跨端 ID 与权限标记契约**：`TaskItemVO`、`TaskDetailVO`、`TaskCreateVO`、`TaskDownloadUrlVO` 中所有主键/任务 ID（`id`, `taskId`, `rerunFromTaskId`, `operatorUserId`, `tenantId`）在 Jackson 序列化时统一转为 JSON `string`；`canCancel`（`status IN {PENDING, RUNNING}`）、`canDownload`（仅 `/my/**` 且 `!artifactCleaned && artifactObjectKey != null && 未过期`）、`canRerun`（仅 `/my/**` 且终态且 `handler.isRerunnable()`）全部由服务端权威计算下发。

### 3.5 核心任务引擎、6 态状态机与运行态治理

1. **6 态执行状态机与独立产物生命周期**：
   ```mermaid
   stateDiagram-v2
       [*] --> PENDING: "提交/重跑落库 PENDING"
       PENDING --> RUNNING: "工作线程抢占 CAS (写 workerNode 与 5m 租约)"
       PENDING --> CANCELLED: "用户/管理员/删人事件 CAS 取消"
       PENDING --> FAILED: "开跑安全复核失败 / 15m 排队滞留孤儿收敛"
       RUNNING --> SUCCESS: "全部成功 (或导出成功无误)"
       RUNNING --> PARTIAL_SUCCESS: "PARTIAL_COMMIT 部分批次落库成功且存在失败行"
       RUNNING --> FAILED: "异常中止 / 0成功 / 5m 租约失联孤儿收敛 / 停机超 15s"
       RUNNING --> CANCELLED: "跨实例取消穿透 (保留已提交批次与已有纠错文件)"
   ```

2. **异步全链路调度与并发控制流**：
   ```mermaid
   flowchart TD
       SUB["1. POST /my/tasks 提交"] --> GATE["2. 一步消费 uploadToken 四步安全闸<br/>+ 参数校验 & 脱敏摘要"]
       GATE --> LOCK["3. 租户级分布式锁判并发配额<br/>(单用户<=3, 单租户<=10) & 落库 PENDING"]
       LOCK --> DISP["4. 事务提交后派发至受管虚拟线程池<br/>(单节点并发信号量默认 4)"]
       DISP --> RECHECK["5. 异步开跑前实时安全复核<br/>(多租户开关 + RemoteTenant + checkActorExecution)"]
       RECHECK -- 复核未通过 --> FAIL_AUTH["CAS 置 FAILED (119018)"]
       RECHECK -- 通过 --> CTX["6. 重建线程上下文<br/>(Tenant/User + DataPermissionSuperAdmin + B65)"]
       CTX --> RUN["7. CAS PENDING->RUNNING (5m租约/60s心跳)<br/>执行 Handler#execute"]
       RUN --> PROG["8. Redis 热进度缓存 + 5%/2s DB 节流写库<br/>监听 DB/Redis/PubSub 取消信号"]
       RUN --> ART["9. 受控临时文件写出产物<br/>精确长度传 StorageOperations -> 立即删临时文件"]
       ART --> FIN["10. 终态 CAS 落库 + 立即删除导入源文件<br/>发布 AsyncTaskFinishedEvent"]
   ```

3. **8 项核心运行态治理机制**：
   - **提交配额锁与单节点并发控制**：提交临界区获取 `solid:ext:task-center:submit-lock:{tenantId}` 分布式锁（无 Redis 降级同键值 JVM 分段锁），原子统计 `status IN ('PENDING', 'RUNNING')` 的当前用户数（`<= 3`）与当前租户数（`<= 10`）后 `INSERT PENDING`；工作池采用 Java 21 虚拟线程并受单节点信号量（默认 `max-node-concurrency = 4`）有界保护，防止多任务并发压垮 Hikari 连接池与容器堆内存（`sys_user` 导入密码哈希仍复用内核 `password-hash` 平台线程池）。
   - **异步安全复核与 `[B65]` 上下文防漏**：工作线程开跑前禁止调用 `StpUtil`/`LoginHelper`；必须先校验多租户开关一致性（`!tenantProperties.isEnabled() && !0L.equals(tenantId)` 直接阻断）、`RemoteTenantService.isTenantAvailable(tenantId)` 与 `RemotePermissionService.checkActorExecution(ownerTenantId, tenantId, operatorUserId, handler.getRequiredPermission())`；复核通过后在 `try` 块重建 `TenantContextHolder`、`UserContextHolder` 与（当 `check.superAdmin()` 为真时）`DataPermissionContextHolder.setSuperAdmin(true)`，依赖 `[B65]` `DataPermissionAsyncContextSnapshotProvider` 透传至子异步任务，并在 `finally` 彻底清理全部 `ThreadLocal`。
   - **进度双写与防 DB 热点**：`reportProgress(...)` 实时写入 Redis 热键 `solid:ext:task-center:progress:{taskId}`（TTL `15m`），同时仅当进度增幅 `>= 5%` 或距上次刷库 `>= 2s` 时执行一次 `UPDATE ... WHERE id = ? AND status = 'RUNNING'`；任务进入终态时强制刷库并立即删除 Redis 热缓存键。
   - **跨实例实时取消穿透**：取消入口执行 DB CAS `WHERE id = ? AND status IN ('PENDING', 'RUNNING')` ➔ 写入 Redis 短标帜 `solid:ext:task-center:cancel:{taskId}`（TTL `30m`）➔ 发布 Redis Pub/Sub 频道 `solid:ext:task-center:cancel` 携带 `taskId`；全集群节点订阅该频道后若本机 `runningFutures` 命中则立即 `future.cancel(true)`；执行循环内 `context.isCancelled()` 同时检查线程中断、本地原子位与 Redis 取消键（限频缓存防高频打穿 Redis）。
   - **租约续租与两类孤儿自愈**：`RUNNING` 期由轻量守护/虚拟调度器每 `60s` 续租 `lease_expire_time = now + 5m`；每 `2m` 由 Redis 分布式单点锁驱动扫描两类孤儿并 CAS 收敛为 `FAILED`：① `status = 'RUNNING' AND lease_expire_time < now`（节点宕机失联）；② `status = 'PENDING' AND create_time < now - 15m`（落库后实例瞬崩永卡排队态）。优雅停机（`SmartLifecycle`）拒绝新派发并为本机运行中任务预留 `15s` 中断窗口，超时未退出则置 `FAILED`（`"服务实例重启中断"`）。
   - **受控临时文件写产物与安全短链下载**：`context.writeArtifact(...)` 创建前缀受控临时文件 `Files.createTempFile("solid-task-", "." + safeExt)`，在 `try-with-resources` 中流式写出后校验未取消且未抛异常，取真实字节长度调用 `StorageOperations.upload(artifactKey, in, contentType, size)`，随后 `finally` 确定性删除本地临时文件；下载时仅对本人现签 `5m` `StorageOperations.getPresignedUrl(PresignedDownloadRequest)`，强制设置 `Content-Disposition: attachment` 与过滤控制字符/路径穿越的安全文件名。
   - **不可变重跑与 `UserDeletedEvent` 联动**：仅 `handler.isRerunnable() == true`（写库导入硬禁）且终态由本人重跑时，使用 `@FieldEncrypt` 实体自动解密出的原 `paramsJson` 重新执行 `normalizeAndValidateParams` 校验与并发配额抢占，**新建独立任务行**并记录 `rerun_from_task_id`；监听 `UserDeletedEvent` 时对被删用户在该租户下所有 `PENDING`/`RUNNING` 任务执行 CAS 取消并广播跨节点中断，已完成历史台账保留至自然清理以维持审计可追溯。
   - **每日 `03:45` 三级 TTL 清理 + `[B67]` 前缀兜底**：由 `ExtTaskCenterAutoConfiguration` 按开关激活低峰调度（默认 `0 45 3 * * ?`，抢占 `solid:ext:task-center:cleanup-lock` 分布式锁）：
     1. **源文件立删 + 补扫**：终态即时清理时同步置 `source_cleaned = 1`；调度兜底扫描 `status IN 终态 AND source_cleaned = 0` 的漏网源文件并物理删除；
     2. **过期产物清理（默认 7 天）**：分页查 `artifact_cleaned = 0 AND artifact_expire_time < now`（每批 `1000` 条），调用 `storage.delete` 清理对象后置 `artifact_cleaned = 1`（严禁改动 `status`）；
     3. **台账归档删除（默认 30 天）**：采用 ANSI 两步法（`Page(1, 1000, false)` 查 `create_time < now - taskRetentionDays` 主键 + `deleteByIds`，单轮上限 `500` 批）物理清理过期任务记录；
     4. **`[B67]` 前缀 TTL 兜底清扫**：调用 `storageOperations.cleanExpiredObjects("task-center/input/", properties.getSourceOrphanTtl())`（默认 `24h`）与 `storageOperations.cleanExpiredObjects("task-center/artifact/", Duration.ofDays(properties.getArtifactRetentionDays() + 1L))` 清扫弃传或孤儿残留对象。

### 3.6 `ateng-solid-system` 示范接入（`sys_user_export` & `sys_user_import`）

> 两个处理器实现位于 `ateng-solid-system`（包 `io.github.atengk.solid.system.task`），仅实现 `ateng-solid-common/spi/task` `SolidAsyncTaskHandler` 并注册为 Spring Bean，**对 `ateng-solid-ext-task-center` 零编译依赖**。

1. **`SysUserAsyncExportHandler`（`taskCode = "sys_user_export"`）**：
   - 元数据：`taskType = EXPORT`、`commitMode = READ_ONLY`、`isRerunnable() = true`、`requiredPermission = "system:user:export"`、`maxRows = 100_000`；
   - 参数规范化与脱敏摘要：反序列化为 `UserExportRequest`，校验时间范围并复用 `SysUserExcelService#prepareExportContext(request, 100_000L)` 做超限拦截（`> 100_000` 行提交期即阻断）；`formatDisplayParams` 对 `phone` 用 `DesensitizeUtil` 掩码，解析部门名称、状态文案与时间区间存入 `params_display_json`；
   - 执行期流式导出与取消：调用 `context.writeArtifact(...)` 创建 `[B66]` `StreamingPageExportTemplate<UserExportVO>`（`defaultPageSize(500)`、`expectedTotalRows(totalRows)`、`cancelledChecker(context::isCancelled)`、`onProgressDetail` 回写 `context.reportProgress`），循环拉取带 `@DataScope` 约束的 `sysUserQueryService.pageUsersForExport(...)`（超管观察态经 `[B65]` 自动透传不查空），`@ExcelSensitive` 自动生效；若捕获 `ExcelCancelledException` 直接上抛，由外层引擎置 `CANCELLED` 并自动丢弃临时文件不上传存储。

2. **`SysUserAsyncImportHandler`（`taskCode = "sys_user_import"`）**：
   - 元数据：`taskType = IMPORT`、`commitMode = PARTIAL_COMMIT`、`isRerunnable() = false`、`requiredPermission = "system:user:import"`、`maxSourceFileBytes = 50MB`、`maxRows = 100_000`；
   - **阶段 1 — 前置轻量计行与表头预扫**：打开源文件流执行一遍轻量 Fesod 预扫描（仅验证表头合规并统计有效数据行，不构造校验集合、10 万行耗时 `< 1s`），若 `totalRows == 0` 或 `totalRows > 100_000` 在**零写库前直接抛出 `BusinessException` 收敛为 `FAILED`**；通过后调用 `context.reportTotal(totalRows)` 锁定精确进度分母；
   - **阶段 2 — 任务级轻量字典缓存 + 跨批文件内查重**：一次性加载本租户 `deptIndex`、启用岗位/角色、动态性别字典、越权角色黑名单及初始密码（不预先拉取全库用户唯一键，仅在单任务作用域维护 `seenUsernames`/`seenPhones`/`seenEmails` 跨批去重集）；
   - **阶段 3 — 每批 `500` 行流式校验、并行哈希与独立短事务 `PARTIAL_COMMIT`**：
     - 重新打开 `context.openSourceStream()`，通过 `[B66]` `BatchValidationListener.builder(UserImportDTO.class)` 注册 `batchSize(500)`、`rowDataConsumer`（精确接收 `List<ExcelRowData<UserImportDTO>>` 1-based 行号）、`streamingErrorConsumer`（自动无限错误收集，不触发 500 行熔断）、`progressConsumer` 与 `cancelledChecker(context::isCancelled)`；
     - 批内仅按本批 500 行的账号、确定性加密手机号与邮箱查 DB 既有唯一键（零 N+1、零全库拉取）；
     - 若发现格式/重复/越权/非法关联错误行，直接流式写入 `[B66]` `StreamingFailSplitWriter<UserImportDTO>`（懒初始化受控临时文件、`includeRowIndexColumn(true)`、`enableCellComments(false)` 防 OOM、`maxPreviewErrors(200)`）；
     - 批内合法行复用 `UserImportSemaphoreCoordinator` + `password-hash` 池并行计算 PBKDF2 慢哈希后，调用独立短事务 `UserBatchPersistHelper#persistBatch` 落库，并处理 **2 项并发边缘语义**：
       1. **租户配额中途不足**：若事务内查得剩余可建账号名额 `remaining < batchPrepared.size()`，**仅截取前 `remaining` 行落库吃满配额**，本批余下合法行及后续所有批次合法行统一标记失败原因 `"租户账号配额已满"` 并流式写入《纠错清单.xlsx》，后续批次直接跳过哈希与落库；
       2. **毫秒级并发 `DuplicateKeyException` 降级剔除**：若落库抛出唯一键冲突，立即重查本批 `500` 行对应的库内 `username`/`phone`/`email`，仅将真实冲突行追加错误信息至《纠错清单.xlsx》，其余合法行自动重试落库一次（不连坐同批无辜行）；
   - **阶段 4 — 脱敏预览与取消封存**：
     - 对 `StreamingFailSplitWriter.getPreviewErrors()`（最多前 `200` 条）按列判断：若 `columnName` 命中手机号或邮箱字段，调用 `DesensitizeUtil` 对 `rawValue` 掩码后再写入 `AsyncTaskResultSummary`；完整《纠错清单.xlsx》仍保留原错填输入以便操作人核改重传；
     - 若全部完成且 `successCount == 0 && failCount > 0`，最终状态为 `FAILED`；若 `successCount > 0 && failCount > 0` 为 `PARTIAL_SUCCESS`；若 `failCount == 0` 为 `SUCCESS`；
     - 若运行中被取消（`ExcelCancelledException`）：已提交独立短事务批次**不回滚**，如实统计 `processedCount`/`successCount`/`failCount`；若取消前已采集到任何错误行（`failCount > 0`），仍在退出前完成《纠错清单.xlsx》上传并挂接至该已取消任务记录，供用户下载核查。

### 3.7 配置 Schema（`SolidExtTaskCenterProperties`）与 `ExtTaskCenterProdFailFastGuard`

1. **`SolidExtTaskCenterProperties`**（前缀 `ateng.solid.ext.task-center`）：

   | 配置路径 | 类型 | 默认值 | 说明与边界 |
   | :--- | :--- | :--- | :--- |
   | `enabled` | `boolean` | `false` | 扩展总开关（对应 `SOLID_EXT_TASK_CENTER_ENABLED`） |
   | `upload-mode` | `UploadMode` | `AUTO` | `AUTO \| SERVER_PROXY`（S3 自动预签名直传；Local 自动走流式分片代理） |
   | `max-file-size` | `DataSize` | `50MB` | 异步导入源文件物理体积上限（范围 `1MB ~ 200MB`） |
   | `presigned-single-threshold` | `DataSize` | `20MB` | S3 单直传与分片直传切换阈值 |
   | `part-size` | `DataSize` | `5MB` | 分片大小（S3 硬下限 `5MB`；`SERVER_PROXY` 模式下硬上限 `8MB`） |
   | `upload-session-ttl` | `Duration` | `2h` | 上传会话有效时长 |
   | `presigned-upload-ttl` | `Duration` | `1h` | 预签名上传 URL 有效时长（不得超过 `upload-session-ttl`） |
   | `download-url-ttl` | `Duration` | `5m` | 产物下载短链有效期（强制现签 `attachment`） |
   | `max-concurrent-per-user` | `int` | `3` | 单用户同工作租户下活跃（`PENDING + RUNNING`）任务并发上限 |
   | `max-concurrent-per-tenant` | `int` | `10` | 单租户下活跃任务总并发上限 |
   | `max-node-concurrency` | `int` | `4` | 单服务实例受管执行池最大并发任务信号量 |
   | `max-rows-per-task` | `int` | `100000` | 单任务最大处理行数默认上限 |
   | `import-batch-size` | `int` | `500` | 流式导入分批大小 |
   | `preview-error-limit` | `int` | `200` | JSON 摘要截断预览错误条数上限 |
   | `progress-flush-percent-step` | `int` | `5` | 进度写库百分比步长阈值 |
   | `progress-flush-interval` | `Duration` | `2s` | 进度写库最小时间间隔 |
   | `lease-duration` | `Duration` | `5m` | `RUNNING` 任务分布式租约时长 |
   | `heartbeat-interval` | `Duration` | `60s` | 运行中租约续期心跳间隔 |
   | `orphan-scan-interval` | `Duration` | `2m` | 孤儿任务扫描收敛周期 |
   | `pending-timeout` | `Duration` | `15m` | `PENDING` 排队滞留孤儿收敛超时阈值 |
   | `shutdown-grace-period` | `Duration` | `15s` | 优雅停机等待在跑任务中断退出的宽限时间 |
   | `source-orphan-ttl` | `Duration` | `24h` | 未消费弃传导入源文件 `[B67]` 兜底清理时长 |
   | `artifact-retention-days` | `int` | `7` | 导出/纠错产物保留天数 |
   | `task-retention-days` | `int` | `30` | 任务台账物理保留天数 |
   | `cleanup-cron` | `String` | `"0 45 3 * * ?"` | 低峰清理调度 Cron 表达式 |

2. **`ExtTaskCenterProdFailFastGuard`（`prod` 启动期强阻断）**：
   当 `ateng.solid.ext.task-center.enabled=true` 且激活 `prod` / `production` / `prod-*` / `prod_*` Profile 时，`SmartInitializingSingleton` 执行以下 **2 项硬阻断**（任一不满足直接抛出 `IllegalStateException` 中止启动）：
   1. **Redis 分布式基建必填**：容器必须存在 `StringRedisTemplate`（保障上传会话 Fail-Closed、提交配额锁、热进度缓存、跨实例取消 Pub/Sub 及孤儿/清理分布式单点锁）；
   2. **持久层加密主密钥强校验**：`ateng.boot.mybatis-plus.crypto.secret-key` 必须非空、非占位符（排除 `${`、`YOUR_`、`CHANGE_ME`、`PLACEHOLDER`），且解码后符合合法 `16/24/32` 字节密钥长度（保障 `params_json` `StrictEncryptTypeHandler` 安全读写）。

### 3.8 独占业务错误码（`ExtTaskCenterResultCode`，`119001 ~ 119018`）

| 错误码 | 枚举常量 | HTTP 建议映射 | 触发场景与说明 |
| :---: | :--- | :---: | :--- |
| `119001` | `TASK_NOT_FOUND` | `404` | 任务记录不存在，或不属于当前工作租户 / 当前操作人（防 IDOR 越权探测） |
| `119002` | `TASK_CODE_UNSUPPORTED` | `400` | 提交或初始化上传时传入未注册的任务编码 `taskCode` |
| `119003` | `TASK_PERMISSION_DENIED` | `403` | 当前用户缺少目标任务处理器声明的业务权限 `requiredPermission` |
| `119004` | `TASK_PARAMS_INVALID` | `400` | 任务业务参数非法、缺失必填源文件、数据行为 0 或超出 `maxRows` 上限 |
| `119005` | `TASK_USER_CONCURRENCY_EXCEEDED` | `429` | 当前用户在当前工作租户下的未决任务数已达上限（默认 `3`） |
| `119006` | `TASK_TENANT_CONCURRENCY_EXCEEDED` | `429` | 当前工作租户下的全局活跃任务数已达上限（默认 `10`） |
| `119007` | `TASK_STATUS_CONFLICT` | `409` | 任务当前已处于终态或不可变更状态，拒绝取消/状态转换 |
| `119008` | `TASK_RERUN_FORBIDDEN` | `400` | 该任务类型不允许重跑（如写库型导入）或当前尚未达到终态 |
| `119009` | `TASK_ARTIFACT_NOT_READY` | `404` | 任务未产出或无可供下载的产物文件 |
| `119010` | `TASK_ARTIFACT_EXPIRED` | `404` | 任务产物已超过保留期并被物理清理（`artifact_cleaned = 1`） |
| `119011` | `TASK_UPLOAD_SESSION_NOT_FOUND` | `404` | 上传会话令牌无效、已过期、与当前用户/租户或 `taskCode` 不匹配 |
| `119012` | `TASK_UPLOAD_SESSION_CONFLICT` | `409` | 上传会话正在被消费或已完成/已中止，禁止重复提交或续传 |
| `119013` | `TASK_UPLOAD_FILE_TYPE_INVALID` | `400` | 源文件扩展名不在白名单或文件头 `8KB` 魔数嗅探校验未通过（如非真实 `.xlsx`） |
| `119014` | `TASK_UPLOAD_FILE_TOO_LARGE` | `400` | 上传源文件声明或实际落盘字节数超过 `maxSourceFileBytes`（默认 `50MB`） |
| `119015` | `TASK_UPLOAD_PART_INVALID` | `400` | 分片序号越界、`Content-Length` 缺失或真实流长度与声明分片大小不匹配 |
| `119016` | `TASK_UPLOAD_STORAGE_VERIFY_FAILED` | `400` | 多分片合并失败或存储对象落盘真实字节核对不一致 |
| `119017` | `TASK_UPLOAD_SESSION_STORE_UNAVAILABLE` | `503` | 分布式上传会话 Redis 存储异常触发 Fail-Closed 熔断 |
| `119018` | `TASK_EXECUTION_SECURITY_REJECTED` | `403` | 异步开跑前实时复核未通过（工作租户停用过期、提交人离职停用或业务权限已被回收） |

---

## 4. Cloud 网关路由、Compose 与 `extensions-manifest.mjs` 裁剪规范

### 4.1 Cloud 网关路由与 Nacos 模板同步

> 所有仅归属任务中心的路由与配置项均包裹 `# === EXT:TASK_CENTER_CFG:START/END ===`；对核心路由 `solid-storage-local` 补齐 `60s` 超时属于通用存储下载优化，**严禁放入任务中心裁剪围栏**。

| 配置载体 | 同步变更明细 |
| :--- | :--- |
| `ateng-solid-cloud/ateng-solid-cloud-gateway/src/main/resources/application.yml` | 1. （围栏外核心优化）为 `solid-storage-local`（`Path=/storage/local/download`）新增 `metadata.response-timeout: 60000`；<br/>2. （`EXT:TASK_CENTER_CFG` 内）新增 `id: solid-ext-task-center`（`uri: lb://ateng-solid-cloud-system`、`order: 0`、`predicates: Path=/admin/ext/task-center/**`、`metadata.response-timeout: 60000`），**零匿名白名单** |
| `deploy/nacos/ateng-solid-cloud-gateway.yaml` | 同步新增 `solid-storage-local` `60000` 超时与 `EXT:TASK_CENTER_CFG` 下的 `solid-ext-task-center` |
| `deploy/nacos/gateway-routes.json` | 同步在 `solid-storage-local` 补充 `"metadata": { "response-timeout": 60000 }`，并新增 `solid-ext-task-center`（含 `"metadata": { "response-timeout": 60000 }`） |
| `deploy/nacos/ateng-solid-cloud-system.yaml` | 同步新增 `EXT:TASK_CENTER_CFG` 配置段（`ateng.solid.ext.task-center.enabled: ${SOLID_EXT_TASK_CENTER_ENABLED:false}`）与审计排除参数 `uploadToken`、`params` |
| `bootstrap` & `cloud-system` `application*.yml` | 在 `application.yml` 与 `application-local.example.yml` 挂接 `EXT:TASK_CENTER_CFG` 默认配置块并同步审计脱敏参数 |
| **契约测试联动提醒** | 同步更新 `GatewayYamlBaselineTest`、`CloudConfigTemplatesContractTest`（新增 `CloudGatewayExtTaskCenterContractTest` 与 `CloudGatewayExtTaskCenterRouteIntegrationTest`） |

### 4.2 Compose 围栏（`deploy/compose/.env.example` & `compose*.yaml`）

```dotenv
# === EXT:TASK_CENTER_COMPOSE:START ===
SOLID_EXT_TASK_CENTER_ENABLED=false
# === EXT:TASK_CENTER_COMPOSE:END ===
```

### 4.3 `scripts/customize/extensions-manifest.mjs` 注册规格

在 [`extensions-manifest.mjs`](../../scripts/customize/extensions-manifest.mjs) 的 `OFFICIAL_EXTENSIONS` 注册 `id: 'task-center'`，完成后执行 `workspace.sh sync-tools` 单向分发各子仓副本：
- `requiresExtensions`: `[]`、`requiresServer`: `true`、`skipProdFiles`: `false`（**不向 `SHARED_FOUNDATION_ASSETS` 新增任何条目**，`ateng-boot-storage`/`ateng-boot-excel` 为内核常驻依赖，`task-center` 与 `file` 围栏 100% 正交隔离）；
- `anchorsExclusionMarkerIds`: `['TASK_CENTER_DEP', 'TASK_CENTER_CFG', 'TASK_CENTER_COMPOSE']`；
- `anchorsExclusionPatterns`: `[/ateng\.solid\.ext\.task-center\./g, /ateng-solid-ext-task-center/g]`；
- `runtimeToggleConfigKeys`: `['ateng.solid.ext.task-center.enabled']`、`runtimeToggleEnvVars`: `['SOLID_EXT_TASK_CENTER_ENABLED']`；
- `server`:
  - `mavenModules`: `['ateng-solid-ext-task-center']`
  - `hostDependencies`: `ateng-solid-bootstrap/pom.xml` 与 `ateng-solid-cloud/ateng-solid-cloud-system/pom.xml` 中的 `ateng-solid-ext-task-center`（`markerId: 'TASK_CENTER_DEP'`）
  - `extraPaths`: 任务中心在 `bootstrap`/`cloud-system`/`cloud-gateway` 中的专属集成测试与契约测试类路径
  - `classSuffixes`: `['ExtTaskCenterProperties']`
  - `yamlMarkerBlocks`: 覆盖 `bootstrap/{application,application-local.example}.yml`、`cloud-system/{application,application-local.example}.yml`、`cloud-gateway/application.yml`、`application-cloud-local.example.yml`、`deploy/nacos/{ateng-solid-cloud-system,ateng-solid-cloud-gateway}.yaml`（均为 `TASK_CENTER_CFG`）
  - `gatewayRouteIds`: `['solid-ext-task-center']`、`gatewayExcludePaths`: `[]`、`securityExcludePaths`: `[]`
- `adminWeb`:
  - `moduleDirs`: `['src/modules/ext-task-center']`
  - `extraPaths`: `['tests/extensions/extTaskCenterViews.spec.ts']`
  - `jsMarkerBlocks`: `[]`（`UserImportDialog.vue` 与 `views/system/user/index.vue` 中仅通过运行时 `authStore.hasExtension('task-center')` + 动态路由/插槽通信接入，零硬编码静态导入 `ext-task-center` 源码，裁后零报错；若有跨包引用或直接耦合位点再补标记）
- `adminWebVben`:
  - `moduleDirs`: `['apps/web-solid/src/modules/ext-task-center']`
  - `extraPaths`: `[]`
  - `jsMarkerBlocks`: `[]`
  - `cspellWords`: `['taskcenter']`
- `e2e.extraPaths`: `['e2e/src/clients/ext-task-center-api-client.ts', 'e2e/tests/e2e/ext-task-center.spec.ts']`（按实际落地补充辅助页面对象）
- `compose`: `markerIds: ['TASK_CENTER_COMPOSE']`、`envVars: ['SOLID_EXT_TASK_CENTER_ENABLED']`。

---

## 5. 分层双轨前端 `modules/ext-task-center/` 与 `sys_user` 双模式接入规格

> 两套管理端均保持零私有共享代码包、手写强类型 `api.ts`、所有 ID 字段声明 `string`。

### 5.1 自研管理端（`ateng-solid-admin-web` · 消费 `U31~U33`）

1. **顶栏 `header-right` 壳位与模块级单例 Store（`order: 15`）**：
   - 在 `src/modules/ext-task-center/index.ts` 注册 `target: 'header-right'`、`key: 'task-center-drawer-entry'`、`order: 15`（位于 `notice` `10` 与 `openapi` `20` 之间）；仅依赖 `hasExtension('task-center')`，任何已登录用户均可打开本人顶栏任务抽屉；
   - 模块级单例 Store（`effectScope(true)`）严格监听 **`tenantStore.activeTenantId` 与 `tenantStore.switching`**：当切换工作租户或登出时立即重置任务队列、清空未决轮询并重拉新工作租户个人近期任务；
   - 轮询接入 **`[U31]` `useAsyncTask`**：默认 `backoff: [1000, 2000, 5000]`、`pauseWhenHidden: true`；**仅当本人存在 `PENDING`/`RUNNING` 任务时激活退避轮询**，全部任务达到终态立即自停零空转；提交/取消/触发后主动刷新 `GET /my/tasks/recent` 更新角标计数；
   - 下载产物统一使用 **`[U32]` `triggerUrlDownload(downloadVo.url, downloadVo.filename)`**（先行 `isSafeDownloadUrl` 校验，浏览器直链落盘，严禁把 50MB+ 大文件载入 JS `Blob` 堆内存）；
   - 抽屉底部当 `authStore.hasPermission('ext:task-center:list')` 为真时展示「进入任务中心」入口跳转 `/ext/task-center`。
2. **主控制台页面（`58000` `/ext/task-center` · `ext/task-center/index`）**：
   - 双视角 Tab 结构：
     - **Tab 1 —「我的任务」**（`ext:task-center:list`）：检索区支持任务编码、类型（`IMPORT`/`EXPORT`/`BATCH`）、状态、关键字与时间范围；`1440px` 双卡满高表格展示任务名称、编码、类型、进度条、计数（总/成/败）、状态徽标、耗时与操作（详情 / 取消 / 下载 / 重跑）；
     - **Tab 2 —「全租户任务」**（仅 `authStore.hasPermission('ext:task-center:manage')` 渲染）：支持按提交人账号、类型、状态检索租户全员任务；行操作仅含「脱敏详情」与「强制取消（支持输入取消原因）」，**物理不渲染任何下载或重跑按钮**；
   - **任务详情抽屉与纠错预览**：展示脱敏参数摘要 `paramsDisplay`、统计计数、错误原因；若任务为异步导入且存在失败预览（`resultSummary.previewErrors.length > 0`），点击「查看纠错明细」复用 **`[U33]` `<AtengExcelFeedback>`**，传入 `:errors`、`:total-fail-count="detail.failCount"` 与 `:download-action`（内部请求 `/my/tasks/{id}/download-url` 后调用 `triggerUrlDownload`），当 `detail.failCount > previewErrors.length` 时自动激活 `U33` 截断引导文案。
3. **`sys_user` 导入导出双模式平滑接入（由 `authStore.hasExtension('task-center')` 门控）**：
   - **`UserImportDialog.vue`**：
     - 当 `hasExtension('task-center') === true` 时，弹窗顶部渲染「极速同步导入（≤ 2MB / ≤ 500 行，整批原子）」与「大批量异步导入（≤ 50MB / ≤ 10 万行，部分提交）」分段切换（默认停留在同步模式）；
     - 同步模式下选中 `> 2MB` 文件或同步提交返回超 500 行校验报错时，弹窗提示并提供一键切换至异步模式并保留当前文件直接提交；
     - 异步模式下调用三模上传 composable（支持 S3 `fetch(credentials: 'omit')` 直传与 `Local` 代理分片进度）➔ 调 `POST /admin/ext/task-center/my/tasks`（`taskCode: 'sys_user_import'`）➔ 通知任务中心 Store `attach(taskId)` 并关闭弹窗展示顶栏进度入口；
   - **`views/system/user/index.vue` 导出入口**：
     - 借助 **`[U33]` `<AtengExcelExport>`**（保留同步「导出全部」「导出勾选」），当 `hasExtension('task-center') === true` 时在下拉选项增加「后台异步导出全部（≤ 10 万行）」「后台异步导出勾选」；
     - 异步选项命中时 `action` 调用 `POST /admin/ext/task-center/my/tasks`（`taskCode: 'sys_user_export'`）返回 `AsyncExportReceipt`；`<AtengExcelExport>` 自动跳过默认 `'导出数据成功'` toast 并在 `@async-queued` 回调中触发任务中心 Store `attach(receipt.taskId)` + 轻量「已加入后台异步任务」提示；
   - 当 `ext-task-center` 未启用或被物理裁剪时，双开关守卫零渲染、100% 保留原有同步交互且无静态导入依赖。

### 5.2 VBen 生态端（`ateng-solid-admin-web-vben` · 严守 `ADR-0010` 零 `@atengk/*`）

1. **零 `@atengk/*` 对称基础设施自建**：
   - 在 `apps/web-solid/src/modules/ext-task-center/` 内自建零 `@atengk/*` 对称实现：
     - `composables/use-async-task.ts`：复刻 `[U31]` 状态机契约（`[1000, 2000, 5000]` 退避、`visibilitychange` 隐藏暂停/恢复立查、`stopWhen` 自停、卸载 `AbortController` 清理）；
     - `utils/safe-url-download.ts`：复刻 `[U32]` `isSafeDownloadUrl`（校验 `http:`/`https:`/`blob:`/相对路径，拦截危险协议与控制字符）与 `triggerUrlDownload`；
     - `composables/use-task-upload.ts`：对称实现 S3 纯净 `fetch` 直传 + `SERVER_PROXY` 流式分片上传协议；
   - 在公共组件 `src/components/` 执行对称最小增强：
     - `excel-export-button.vue`：识别返回的 `AsyncExportReceipt` 并新增 `@async-queued` Emit，命中时跳过默认成功提示（未传异步选项时完全向后兼容）；
     - `excel-feedback-modal.vue`：当 `result.failCount > result.errors.length` 时展示对称截断引导 `AAlert` 文案（`"总计失败 X 条，当前仅预览前 Y 条，完整出错行请下载纠错/批注文件"`）。
2. **1:1 对称页面与接缝**：
   - `header-right`（`order: 15`）轻量任务抽屉、`/ext/task-center` 双视角控制台、详情与纠错反馈弹窗、`views/system/user/` 同步/异步导入导出切换与菜单图标 `List`（自动映射 `ep:list`）与自研端保持 1:1 功能与契约对齐；按钮权限使用 `useAccess().hasAccessByCodes` / `v-access:code`。

### 5.3 双轨对称 `data-testid` 契约

| 区域 | 对称 `data-testid` 标识 |
| :--- | :--- |
| **顶栏入口与抽屉** | `task-center-header-trigger`、`task-center-header-badge`、`task-center-drawer`、`task-center-drawer-item-<id>`、`task-center-drawer-enter-btn` |
| **主控制台与双 Tab** | `task-center-tabs`、`task-center-tab-my`、`task-center-tab-manage`、`task-center-my-table`、`task-center-manage-table` |
| **任务操作按钮** | `task-center-detail-btn-<id>`、`task-center-cancel-btn-<id>`、`task-center-download-btn-<id>`、`task-center-rerun-btn-<id>`、`task-center-force-cancel-btn-<id>` |
| **详情与纠错反馈** | `task-center-detail-drawer`、`task-center-detail-feedback-btn`、`task-center-feedback-modal` |
| **`sys_user` 双模式接入** | `user-import-mode-switch`、`user-import-mode-sync`、`user-import-mode-async`、`user-import-switch-async-hint`、`user-export-async-all`、`user-export-async-selected` |

---

## 6. 验证门禁、双端双态 `e2e/` 验收与裁剪回归矩阵

> 执行时机严格遵守 [`AGENTS.md`](../../AGENTS.md) 规范：日常增量开发不每次跑全量门禁，仅按需跑受影响单测；最终准备推送至远端前严格**串行独占 CPU** 执行一次后端与双前端全量验证门禁。

1. **后端单元、H2 双模迁移与 ArchUnit 验收**：
   - `ateng-solid-common` & `system-api`：`NoopSolidAsyncTaskSubmitter` 默认降级、`RemotePermissionService#checkActorExecution` 零密文加载 + 停用拒止 + 跨租户拦截 + 超管与套餐权限判定、`RemotePermissionDubboFacade` 1:1 透传；
   - `ateng-solid-ext-task-center`：H2 MySQL / PostgreSQL 双模迁移单表 `ext_async_task` + `58000~58002` 种子；`params_json` `StrictEncryptTypeHandler` 密文落库与 VO 零明文泄露；三模上传会话 Fail-Closed + `POST /my/tasks` 一步四步安全闸（含损坏/脚本伪装 `.xlsx` 阻断）；并发配额锁（单人 3 / 单租户 10）；跨实例取消 DB CAS + Redis 标记 + Pub/Sub 唤醒；`5m` 租约与 `2m` 两类孤儿（`RUNNING` 超租约 + `PENDING` 超 `15m`）自愈；`/manage/**` 硬禁跨人下载；写库导入硬禁重跑与只读导出不可变重跑；`UserDeletedEvent` 自动取消未决任务；每日 `03:45` 三级清理 + `[B67]` 前缀兜底；`ExtTaskCenterProdFailFastGuard` 2 项硬阻断；
   - `ateng-solid-system` 示范处理器：`SysUserAsyncExportHandler` 验证平台 `super_admin` 切观察租户下 `@DataScope` 异步导出非空数据（验真 `[B65]` 修复）与取消中断不上传半成品；`SysUserAsyncImportHandler` 验证前置 `> 100,000` 行零写库拦截、`PARTIAL_COMMIT` 跨批去重 + 配额中途截断落库 + 并发 `DuplicateKeyException` 单批降级剔除 + 流式《纠错清单.xlsx》+ 预览前 200 条 PII 掩码 + 运行中取消保留已提交批次与已有纠错文件 + 原 `<= 500` 行同步路径零回归；
   - `ateng-solid-cloud-gateway`：`solid-storage-local` & `solid-ext-task-center` `60000ms` 超时配置、零匿名白名单、`GatewayYamlBaselineTest`、`CloudConfigTemplatesContractTest`、`CloudGatewayExtTaskCenterContractTest` 与 `ArchitectureGuardTest`。
2. **双轨前端 Vitest 测试**：
   - 自研端 `tests/extensions/extTaskCenterViews.spec.ts`：覆盖 `header-right` `order: 15` 注册、切租户清空刷新、`useAsyncTask` 退避轮询与终态停表、`triggerUrlDownload` 直链下载、双视角控制台（`/manage` 禁下载）、`AtengExcelFeedback` `totalFailCount` 截断文案及 `sys_user` 双模式导入导出；
   - VBen 端 `apps/web-solid/src/modules/ext-task-center/__tests__/ext-task-center.spec.ts`：覆盖 1:1 对称能力、自建 `use-async-task` / `safe-url-download`、`ExcelExportButton` 异步回执、`ExcelFeedbackModal` 截断 Alert 及零 `@atengk/*` 守卫。
3. **全栈双端双态 `e2e/` 与 `customize.sh --mode full` 裁剪回归**：
   - **`ext=off`（纯内核零回归）**：顶栏无任务入口、`2000` 下无 `58000` 菜单、用户导入弹窗与导出下拉无异步模式切换、`/admin/ext/task-center/**` 未挂载/拒止；既有用户同步 导入/导出 100% 通过；
   - **`ext=on`（单体 + Cloud 三壳双态 × 自研 + VBen 双端）**：
     1. 平台 `super_admin` 切至普通观察租户发起 `sys_user_export` 异步导出 ➔ 验证非空带脱敏 `.xlsx` 导出成功与直链下载、`5m` 短链有效、切换租户立即清空抽屉角标；
     2. 上传 `> 500` 行含混合合法/错误行 `.xlsx` 发起 `sys_user_import` ➔ 验证 `PARTIAL_SUCCESS`、`AtengExcelFeedback` / `ExcelFeedbackModal` 前 200 条掩码预览 + 下载流式《纠错清单.xlsx》；
     3. 发起大任务运行中触发取消（跨节点与管理台强退）➔ 验证状态转 `CANCELLED`、非本人调用 `/my/tasks/{id}/download-url` 返回 `404`、管理员 `/manage/**` 无下载通道、对导出任务发起不可变重跑新建独立记录；
   - **`customize.sh --mode full` 裁剪回归**：① 单裁 `task-center`（验证 `ext-file`、`ateng-boot-storage`、`ateng-boot-excel` 与 `solid-storage-local` `60s` 超时均完好保留）；② 单裁 `ext-file` 保留 `task-center`（验证 `ext-task-center` 编译与单测 100% 正常，双向零依赖）；③ 全保留下双端与全套 ArchUnit 100% 通过。

---

## 7. 有序实施工单拆解（Tickets `T0 ~ T6`）

| 顺位 | 工单标题与归属仓 | 前置依赖 | 核心交付物与完成后准入线 |
| :---: | :--- | :---: | :--- |
| **`T0`** | **上游底座 `B65~B67`、`C19`、`U31~U33` 本地联调就绪**（外部底座） | 无 | **本地联调已就绪**：`ateng-boot` `1.2.2-SNAPSHOT`、`ateng-cloud` `1.1.2-SNAPSHOT` 与 `ateng-ui` Yalc 已刷新就绪（外部底座源码维持只读；合入 `main` 前仍须待三底座正式发版锁回正式版本号） |
| **`T1`** | **共享内核 SPI、零密文复核契约与审计脱敏**（`ateng-solid-server`） | `T0` | `common` 新增 `io.github.atengk.solid.common.spi.task.*`（3 纯枚举 + SPI + `NoopSolidAsyncTaskSubmitter` + `TaskCommonAutoConfiguration` + `AsyncTaskFinishedEvent`）；`system-api` / `system` / `cloud-system` 新增 `RemotePermissionService#checkActorExecution` 与 `ActorExecutionCheckDTO`（1:1 Dubbo 透传）；`bootstrap` / `cloud-system` / `nacos` 追加 `uploadToken`、`params` 脱敏参数；补齐单元与 ArchUnit 测试 |
| **`T2`** | **`ateng-solid-ext-task-center` 后端全栈、`sys_user` 示范处理器与网关配置**（`ateng-solid-server`） | `T1` | 新建 `ateng-solid-ext-task-center`（双库 Flyway `180` DDL + `58000~58002` 种子、`StrictEncryptTypeHandler` 参数加密、三模上传 + 一步消费安全闸、双层 `/my/**` & `/manage/**` 端点、并发配额锁、受控临时文件落盘、跨实例取消、租约两类孤儿自愈、`03:45` 清理 + `[B67]`、`UserDeletedEvent` 监听、`ProdFailFastGuard`、模块 `CONTEXT.md`）；`system` 落地 `SysUserAsyncExportHandler` & `SysUserAsyncImportHandler`；挂载 `bootstrap` & `cloud-system`；配置 `solid-ext-task-center` 与 `solid-storage-local` `60s` 超时网关/Nacos 模板及全套测试 |
| **`T3`** | **自研管理端 `modules/ext-task-center/`（消费 `U31~U33`）与 `sys_user` 接入**（`ateng-solid-admin-web`） | `T2` | 接入 `U31` `useAsyncTask`、`U32` `triggerUrlDownload`、`U33` `AtengExcelFeedback`(`totalFailCount`) & `AtengExcelExport`(`AsyncExportReceipt`)；落地 `header-right`（`order: 15`）切租户隔离抽屉、`/ext/task-center` 双视角控制台与 `UserImportDialog`/导出下拉双模式接入及 Vitest 测试 |
| **`T4`** | **VBen 生态端 `modules/ext-task-center/`（纯 `antdv-next` 对称实现）与 `sys_user` 接入**（`ateng-solid-admin-web-vben`） | `T2` | 严守 `ADR-0010` 零 `@atengk/*`；模块内手写对称 `use-async-task`、`safe-url-download`、`use-task-upload`；增强 `ExcelExportButton` & `ExcelFeedbackModal`；1:1 对称落地顶栏抽屉、双视角控制台、`sys_user` 双模式接入及 Vitest 架构与功能测试 |
| **`T5`** | **Compose 围栏与 `extensions-manifest.mjs` 裁剪注册及回归**（根仓 + 分发各子仓） | `T2`–`T4` | `deploy/compose/.env.example` 增加 `EXT:TASK_CENTER_COMPOSE`；`extensions-manifest.mjs` 注册 `id: 'task-center'`（无新增共享资产）；运行 `workspace.sh sync-tools` 分发各仓并跑通单裁 `task-center`、单裁 `file`、双裁与全保留 `--mode full` 裁剪回归 |
| **`T6`** | **全栈 `e2e/` 闭环验收与文档 1:1 逆向沉淀**（全仓） | `T5` | 落地 `ext-task-center` E2E 测试（`ext=off` + `ext=on` 单体/Cloud 双态 × 自研/VBen 双端）；推送前串行独占 CPU 跑通四仓全量门禁；按 [`documentation-specification.md`](../agents/documentation-specification.md) 补齐 `ateng-solid-ext-task-center/README.md` 并刷新子仓/根仓 `llms.txt` |

---

## 8. 领域词汇表定稿锚点（待 `T2` 建模块时落盘至 `ateng-solid-ext-task-center/CONTEXT.md`）

> 以下 8 项领域术语经两轮 `/grill-with-docs` 访谈收敛定稿，待 `T2` 创建 `ateng-solid-ext-task-center` 模块时同步落盘至 `ateng-solid-ext-task-center/CONTEXT.md`；编码落地时严禁漂移至 `_Avoid_` 反模式词：

- **异步任务台账 (Async Task Ledger)**：以 `ext_async_task` 单表承载由用户显式触发的导入、导出及批处理任务全生命周期状态、计数统计与脱敏摘要的可审计记录，不包含周期性 Cron 调度或审批待办。（_Avoid_: 复用 `ateng-boot-excel` 仅内存/单流导出模型、把定时作业或审批流混入任务台账）
- **执行态与产物清理正交 (Orthogonal Status & Artifact Cleanup)**：任务执行态（6 态终态）与产物文件存储保留状态解耦追踪；产物超期物理清理仅置位独立清理标记，永不改写已达成终态。（_Avoid_: 用“已过期”状态覆盖 `SUCCESS` 或 `PARTIAL_SUCCESS`、在物理删产物时破坏历史执行结论）
- **异步开跑安全复核 (Pre-Execution Security Recheck)**：异步工作线程真正执行业务逻辑前，不依赖已脱离的 HTTP 会话上下文，通过纯后端契约实时核验目标工作租户可用性、提交人账号在职状态、当前是否具备目标业务权限及真实跨租户超管身份的安全闸。（_Avoid_: 在异步线程调用 `StpUtil`/`LoginHelper`、通过含口令密文的 `AdminAuthUserDTO` 验活、或盲信排队前的旧权限快照放行已离职/降权用户）
- **个人任务自服务与全租户治理分离 (Self-Service vs Tenant Governance Isolation)**：面向任务发起人本人与当前工作租户的 `/my/**` 自助操作域与面向治理管理员的 `/manage/**` 租户视角监管域严格分离；治理域可查脱敏元信息与强制取消未决任务，但硬性禁止跨人下载他人业务产物。（_Avoid_: 赋予 `ext:task-center:manage` 下载任意租户成员导出文件或纠错清单的能力造成 `@DataScope` 越权）
- **一步消费上传安全闸 (One-Step Upload Consumption Gate)**：异步导入源文件经三模自适应上传至受控前缀后，不设独立确认入库端点，而是在任务提交 `POST /my/tasks` 瞬间原子抢占上传令牌并依次完成分片合并、真实字节核对与前 `8KB` 魔数校验的安全闭环。（_Avoid_: 使用 `.tmp` 临时后缀、放宽全局 5MB Multipart 限制或允许未绑定任务编码的游离文件确认接口）
- **前置计行与部分提交 (Pre-Count & Partial Commit)**：大数据集导入前通过轻量流式预扫拦截空文件或超上限文件并锁定精确分母，随后按独立小批次短事务依次落库合法行、配额不足按余量截断、并发唯一冲突仅剔除冲突行，并通过流式《纠错清单.xlsx》沉淀全量失败行与前 200 条脱敏预览。（_Avoid_: `WorkbookFactory.create` 全量 DOM 载入引发 OOM、超 10 万行未拦截即开启写库、或全文件单大长事务锁表）
- **租约与两类孤儿自愈 (Lease & Dual-Orphan Recovery)**：运行中任务持续续租 `5m` 分布式租约，配合 `2m` 分布式单点扫描自动将“超租约运行态”与“超 `15m` 排队滞留态”两类孤儿任务安全 CAS 收敛为失败终态。（_Avoid_: 依赖进程内 `FutureMap`、忽略落库后瞬间宕机的 `PENDING` 孤儿或等待 `30m` 过长假死窗口）
- **不可变重跑 (Immutable Rerun)**：仅允许任务发起人对已达终态且声明可重跑的只读任务按加密还原的原参数新建一条关联来源任务 ID 的独立台账记录，严禁原地修改历史记录或对写库型导入开放重跑。（_Avoid_: 原地重置历史任务状态覆写审计轨迹、对存在部分提交的导入任务提供自动或手工重跑）
