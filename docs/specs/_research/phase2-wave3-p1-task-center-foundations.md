# Phase 2 Wave 3 / P1-1 异步任务中心（`ext-task-center`）三大底座与全端接缝一手调研报告

> **调研基准日**：`2026-12-13`  
> **对应议题**：`ateng-solid` #229（`ext-task-center` 异步任务中心）  
> **各仓当前分支与基线**：
> - `ateng-boot`：`dev` @ `3a9c1ee4`（`ateng-boot/pom.xml` 父版 `1.2.1`；`ateng-solid-server/pom.xml` 消费 `1.2.2-SNAPSHOT`）
> - `ateng-cloud`：`dev` @ `519c804`（`ateng-solid-server/pom.xml` 消费 `1.1.2-SNAPSHOT`）
> - `ateng-ui`：`dev` @ `8f240d6`
> - `ateng-solid`：`dev` @ `1cf336f`
> - `ateng-solid-server`：`dev` @ `8d9db63`
> - `ateng-solid-admin-web`：`dev` @ `9439964`
> - `ateng-solid-admin-web-vben`：`dev` @ `bf14634`
>
> **号段与清单接续基准**（核实 `docs/agents/contracts.md#L22-L26,#L76` 与 `docs/specs/foundation-enhancements-checklist.md#L983-L990`）：
> - `ateng-boot` 错码：现已占用至 `64001~64020`（`ateng-boot-webhook`），**`65001 ~ 65999` 空闲**；
> - `ateng-solid` 业务错码：已占用 `110000 ~ 118999`，**`119000 ~ 119999` 空闲**；
> - `ateng-solid` `sys_menu` 确定性种子：已占用 `51000 ~ 57999`，**`58000 ~ 58999` 空闲**；
> - `ateng-solid` 扩展 Flyway 执行顺位：现最高顺位为 `170`（`ext-message`，`DEFAULT_MODULE_ORDER + 70`），下一空闲顺位 **`180`**；
> - 底座增强清单现行编号：已登记至 `[B61]` / `[C18]` / `[U30]`，本次接续 **`[B62+]` / `[C19+]` / `[U31+]`**。

---

## 核心调研结论摘要

1. **`ateng-boot-excel` 既有 `async/` 模型不可直接充当通用异步任务中心，需在底座补齐取消信号、流式进度、行号视图与抗 OOM 差错导出**：
   - `ateng-boot-excel` 现行 `AsyncExportTaskService` / `ExportTask` 仅面向单 `OutputStream` 导出场景，且 `RedisAsyncExportTaskService.cancel()` 仅中断本机 `localFutureMap`，跨节点部署（提交在节点 A、取消在节点 B）下任务线程**无法提前中止**；`LocalFileSystemStorage` 硬编码 `/api/excel/async-download?taskId=` 且未桥接 `ateng-boot-storage`。
   - 面向 >500 行大数据集异步导入，`BatchValidationListener` 流式消费 `Consumer<List<T>>` 丢弃了 `validRowRecords` 中携带 1-based 物理行号的 `ExcelRowData<T>`、缺少进度与取消钩子；`ExcelFeedbackUtil.renderErrorFeedback` 使用 `WorkbookFactory.create` 将整本原工作簿载入堆内存，大文件必触发 **OOM**。
2. **`AsyncContext` 漏传 `DataPermissionContextHolder`，构成后台导出静默空数据或越权高危 Bug**：
   - `AtengSaTokenInterceptor` 通过 `MyBatisPlusDataPermissionBridge` 将超级管理员免检状态写入 `DataPermissionContextHolder`（`SUPER_ADMIN_DEPTH`），但全仓 `ateng-boot-mybatis-plus` 与 `ateng-boot-satoken` 均未向 `AsyncContext` 注册 `AsyncContextSnapshotProvider`（而 `datasource`/`sms`/`storage` 均已注册）。
   - 在 `ateng-solid-system` 中，`SysUserMapper.selectUserPageWithDataScope` 与 `countUsersWithDataScope` 均标注 `@DataScope`；若平台 `super_admin` 切入普通观察租户发起异步导出，工作线程因 `DataPermissionContextHolder.isSuperAdmin()` 变为 `false` 且目标租户无 `sys_user_role` 记录，将命中 `SolidDataPermissionHandler#L88-L90` 的 `denyAll()`（`1 = 0`），静默导出 0 行。
3. **直连 `ateng-boot-storage` 完全可行且零破坏 `ext-file` 裁剪，但网关 `10s` 超时与多模态上传通道须前置对齐**：
   - `ateng-solid-system` 已直接依赖 `ateng-boot-excel` 与 `ateng-boot-storage`；`scripts/customize/extensions-manifest.mjs` 中 `ext-file` 仅剥离自身模块与 `FILE_DEP`/`FILE_CFG`，`ext-task-center` 可安全声明 `requiresExtensions: []` 并直连 `StorageOperations` 管理临时任务产物。
   - 阻塞点在于：`ateng-boot-storage` 缺少通用的按前缀对象 TTL 过期清理器（现有 `StorageChunkCleaner` 仅清理 `.chunks` 孤儿分片）；`ateng-cloud-gateway` 全局 `response-timeout` 默认 `10s` 且 `bootstrap`/`cloud-system` 默认 `multipart.max-file-size = 5MB`，大于 `5MB` 的异步导入源文件须通过 S3 预签名直传或应用层流式分片代理绕行限制。
4. **双轨管理端具备完整 `header-right` 扩展壳位与下载纠错原语，缺泛用异步任务状态机与直连大文件下载辅助**：
   - `ateng-solid-admin-web`（`AdminHeader.vue`）与 `ateng-solid-admin-web-vben`（`basic.vue`）均已开放 `SolidSlotOutlet target="header-right"`；自研端与 VBen 端分别具备 `AtengExcelFeedback` / `ExcelFeedbackModal` 与 `AtengExcelExport` / `ExcelExportButton`。
   - `@atengk/vue` 的 `useRequest` 仅提供固定间隔递归轮询，缺少终态自停（`stopWhen`）、标签页失焦降频/暂停、指数退避与多任务协同管理原语（`useAsyncTask`）；`@atengk/core` 缺少跳过内存 `Blob` 缓冲的原生 URL 安全下载入口。
5. **底座模块划分建议**：
   - **建议新建底座模块：`0` 项**（`ext-task-center` 的核心价值在于 DB 任务台账、租户/创建人隔离及业务 SPI 编排，与 `ext-file` 复用 `ateng-boot-storage`、`ext-notice` 复用 `ateng-boot-realtime` 同构；同时将“是否抽离纯内存/Redis 的通用 `ateng-boot-task`”保留为下游 Grilling 拍板项）。
   - **现有模块通用增强**：`ateng-boot` 3 项（`[B62]`~`[B64]`）、`ateng-cloud` 1 项（`[C19]`）、`ateng-ui` 3 项（`[U31]`~`[U33]`）。

---

## 1. `ateng-boot` 底座一手源码核查

### 1.1 `ateng-boot-excel`：异步模型、流式导出、批校验与差错回写

#### （1）`async/` 异步导出基础设施实证

核查 `ateng-boot/ateng-boot-excel/src/main/java/io/github/atengk/boot/excel/async/` 目录下全部 9 个源文件及 `AtengExcelAutoConfiguration.java`：

1. **只支持单一 `OutputStream` 导出契约，无取消信号与结构化进度统计**：
   - `ExportTask.java#L24-L90` 仅定义 `taskId`、`taskName`、`status`（`PENDING`/`PROCESSING`/`SUCCESS`/`FAILED`/`CANCELLED`）、`progress`（`0~100`）、`filePath`、`downloadUrl`、`storageKey`、`leaseExpireTime`、`fileSize`、`errorMsg`、`createTime`、`finishTime`。**缺失** `taskType`（区分导入/导出/自定义批处理）、`tenantId`、`creatorUserId`、`totalCount`/`processedCount`/`successCount`/`failCount` 及结构化结果摘要字段。
   - `AsyncExportTaskService.java#L15-L60` 与 `ExportTaskExecutor.java#L12-L21` 的核心提交接口 `submit(String taskName, ExportTaskExecutor executor)` 回调签名写死为 `void execute(OutputStream outputStream) throws Exception`。`InMemoryAsyncExportTaskService.java#L144-L155` 与 `RedisAsyncExportTaskService.java#L198-L210` 在执行业务回调前无条件创建本地临时文件 `.tmp`/`.xlsx` 并打开 `FileOutputStream`，随后强行拼接 `finalTaskName + ".xlsx"` 存入存储层。该契约无法承载**异步导入**（输入源是文件流、输出可能是零文件或 JSON 汇总+差错文件）或其他通用批处理任务。
   - 执行回调不接收 `TaskContext`（无 `taskId`、无 `updateProgress`、无 `isCancelled()` 轮询探针），长耗时循环无法优雅提前退出。

2. **多实例下 `RedisAsyncExportTaskService` 取消穿透失效与调度隔离缺陷**：
   - `RedisAsyncExportTaskService.java#L66` 使用进程内 `ConcurrentHashMap<String, Future<?>> localFutureMap` 保存执行句柄；`cancel(String taskId)`（`#L361-L390`）仅将 Redis JSON 置为 `CANCELLED` 并调用本机 `localFutureMap.remove(taskId)` 的 `future.cancel(true)`。
   - **多实例场景缺陷**：若请求在节点 A 提交执行，用户在节点 B 调用 `cancel(taskId)`，节点 B 的 `localFutureMap` 为空，**无法中断节点 A 上正在运行的线程**；节点 A 仅在 `executor.execute(fos)` **彻底跑完后**才会在 `#L203-L206` 复查 `latestTask.getStatus() == CANCELLED`，导致数据库与存储计算资源白白耗尽。
   - **无队列持久化与无列表检索**：任务仅按 `ateng:excel:async-task:{taskId}` 单 Key（`#L264`）+ `expire-index` ZSet（`#L401`）存 Redis，`ThreadPoolExecutor` 使用内存 `LinkedBlockingQueue`（`#L118-L126`）。服务滚动重启时（`destroy()` `#L488-L492` 对任务池仅等待 `5s`），排队中 `PENDING` 任务直接丢失，运行中任务需等待长达默认 `30m` 的 `leaseTimeout`（`#L99,#L276-L280`）才会懒探测转 `FAILED`。此外，全包**没有任何分页查询与租户/操作人归属鉴权**（任意已知 `taskId` 均可被 `getTask`/`cancel` 访问）。

3. **存储解耦与本地默认实现缺陷**：
   - `ateng-boot/ateng-boot-excel/pom.xml#L19-L71` 仅依赖 `ateng-boot-core` 与可选 Redis，**完全未依赖 `ateng-boot-storage`**。
   - `AtengExcelAutoConfiguration.java#L64-L69` 仅在缺失 `ExportFileStorage` Bean 时装配 `LocalFileSystemStorage`。核查 `LocalFileSystemStorage.java#L48-L50,#L74,#L87-L89`：`downloadUrlPrefix` 默认硬编码 `"/api/excel/async-download?taskId="`（框架内并不存在该内置端点），且 `store()` 返回操作系统本地绝对路径字符串 `targetPath.toAbsolutePath().toString()` 存入 `storageKey`。

#### （2）流式导出模板与动态写盘引擎实证

- **`StreamingPageExportTemplate.java`**：
  - 支持分页 `exportByPage(Function<Integer, PageResult<T>>)`（`#L427-L451`）、定长分页 `exportByPage(int, Function<Integer, List<T>>)`（`#L460-L480`）与主键/游标拉取 `exportByCursor(...)`（`#L492-L520`），内置多 Sheet 百万行自动切分、`@ExcelSensitive`、I18n、防公式注入与进度回调 `notifyBatchProgress()`（`#L622-L645`，无 `expectedTotalRows` 时渐近封顶 `95%`）。
  - **关键缺口**：
    1. 上述三大循环中均**没有取消判定钩子**（如 `BooleanSupplier cancelledChecker`），无法在页间/批间及时终止超大数据量流式导出；
    2. `notifyCompletionProgress()`（`#L647-L660`）向 `progressConsumer`/`detailedProgressConsumer` 通知 `100%`，但未通知 `boundTaskService.updateProgress`（虽属防覆盖 `SUCCESS` 的刻意设计，但在外部托管任务上下文中仍需明确进度终态契约）；
    3. 动态无实体表头仅存在于 `ExcelBuilder.sheetDynamic(...)`（`ExcelBuilder.java#L351-L384`），不支持大数据量流式分批追加写与自动多 Sheet 切分。

#### （3）大文件流式导入校验与差错批注 OOM 风险实证

- **`BatchValidationListener.java` & `ExcelUtil.readBatchWithValidation`**：
  - `ExcelUtil.java#L1513-L1543` 提供 `readBatchWithValidation(...)` 流式分批读取与 JSR-303 校验（`maxSyncRows` 不受限于流式模式 `dataConsumer != null`，见 `BatchValidationListener.java#L237`）。
  - **大数据集异步导入 3 项硬缺口**：
    1. **物理行号在流式业务校验中丢失**：`BatchValidationListener.java#L254-L261` 同时维护 `validDataList` 与 `validRowRecords`（后者包装了 `ExcelRowData<>(rowIndex, data)`），但在达到 `batchSize` 回调 `dataConsumer.accept(new ArrayList<>(validDataList))` 后直接双双 `clear()`，**未向调用方暴露 `Consumer<List<ExcelRowData<T>>>` 重载**。除非导入 DTO 被迫实现 `ExcelRowAware`（如当前 `UserImportDTO` 并未实现该接口），否则业务层做 DB 唯一性/部门映射校验时无法获知精确的 1-based Excel 物理行号。
    2. **缺乏进度回调与取消熔断**：`BatchValidationListener.hasNext(AnalysisContext)`（`#L225-L227`）仅判断 `!circuitBroken`，既无法响应外部任务取消信号中断 Fesod 解析，也没有暴露逐批/逐行已解析进度回调。
    3. **批注回写 OOM 与单 Sheet 硬编码**：`ExcelFeedbackUtil.renderErrorFeedback(...)`（`ExcelFeedbackUtil.java#L42-L107`）调用 `WorkbookFactory.create(originalExcelStream)` **将整个原始 `.xlsx` 解析为全量 DOM (`XSSFWorkbook`) 驻留堆内存**并硬编码 `workbook.getSheetAt(0)`（`#L49`）。在 `deploy/compose/compose.yaml#L22` 默认 JVM 堆仅 `-Xmx512m` 的限制下，对万级行异步导入文件执行原工作簿批注回写必然引发 `OutOfMemoryError`。相比之下，`ExcelUtil.exportFailedRows(...)`（`ExcelUtil.java#L1590-L1623`）配合 `FailSplitRowWriteHandler`（`FailSplitRowWriteHandler.java#L25-L229`）仅导出出错行并追加【失败原因】列及单元格浅粉标红与悬浮批注，使用 Fesod 写出，内存显著可控——但现行 `exportFailedRows` 要求一次性传入内存 `List<ExcelErrorRow>` 与 `List<T>`，若失败行数上万仍需配合流式写出或合理上限控制。

---

### 1.2 `ateng-boot-storage`：直接对接临时任务产物的可行性与缺口

核查 `ateng-boot-storage` 核心接口与双驱动（`StorageOperations.java`、`LocalDriver.java`、`S3Driver.java`、`LocalStorageDownloadController.java`、`StorageGuard.java`、`StorageFileType.java`、`StorageChunkCleaner.java`）：

1. **直接复用 `StorageOperations` 完全满足零 `ext-file` 依赖的产物管理需求**：
   - **流式防 OOM 上传**：`StorageOperations.upload(path, in, contentType, size)`（`StorageOperations.java#L60`）支持传入 `size = -1` 未知长度流；在 `S3Driver` 中通过 `uploadAdaptiveStream` 复用固定 `5MB` 缓冲区走 S3 Multipart Upload，不缓冲整文件入堆内存。
   - **双模预签名下载外链**：`StorageOperations.getPresignedUrl(PresignedDownloadRequest)`（`#L579`）支持指定 `duration`、`downloadFilename`（自动生成 RFC 5987 `Content-Disposition` 防止头注入与中文乱码）、`responseContentType` 与 `responseContentDisposition`：
     - **S3 模式**：直签对象存储预签名 URL（支持 `ateng.boot.storage.s3.presign-endpoint` 公私网分离），浏览器直连 OSS/MinIO/RustFS 下载大文件，**不占用应用服务器带宽与内存**；
     - **Local 模式**：签发含 HMAC-SHA256 签名与 Unix 过期时间戳的 `/storage/local/download?path=...&expires=...&signature=...` URL，由 `LocalStorageDownloadController` 提供流式 `Resource` 下载，且 `ateng-solid-bootstrap/src/main/resources/application.yml#L290-L293` 已默认开启 `download-endpoint-enabled: true`、`whitelist-presigned-download: true`。
   - **安全防卫 `StorageGuard` 兼容性**：核查 `ateng-solid` 默认配置（`strict-magic-check: true`、`max-file-size: 500MB`）。在 `StorageFileType.java#L31` 与 `StorageGuard.java#L30-L34,#L140-L145` 中，`.xlsx` 归属 `ZIP` 族（嗅探 `PK` 头部魔数），`.xls` 归属 `OLE2`，均通过严格魔数校验；`.csv` 不在 `STRICT_CHECK_EXTENSIONS` 强校验集合中亦可直接通过。**需注意**：若向 `StorageOperations` 上传源文件或临时产物，**严禁使用 `.tmp` 作为对象 Key 后缀名**（推荐保留原始/目标扩展名如 `task-center/temp/{tenantId}/{yyyyMMdd}/{taskId}.xlsx`），否则或触发后续按扩展名做魔数策略拦截时的误判。

2. **`ateng-boot-storage` 面向异步任务中心的 2 项通用缺口**：
   - **缺口 1：缺少按对象前缀与保留期（TTL）清理临时文件的通用机制**：`StorageChunkCleaner.java#L18-L25,#L106-L140` 仅遍历 `.chunks` 孤儿分片目录/S3 未决 Multipart 会话，并不扫描业务或临时前缀（如 `task-center/temp/`）。虽然 `StorageOperations.list(prefix, recursive)`（`#L515`）返回的 `StorageObject` 已携带 `lastModified`，但底层缺少统一的高效前缀过期批量清理原语/可选配置调度（且单机 `list()` 在海量文件下无游标分页删除，S3 下通常建议辅以 Bucket Lifecycle 规则协同）。
   - **缺口 2：`local` 模式下预签名直传端点默认关闭导致上传分叉**：`ateng-solid` 各环境默认 `ateng.boot.storage.local.upload-endpoint-enabled=false`、`whitelist-presigned-upload=false`（`application.yml#L291-L293`）。当运维启用 `type=local` 时，`StorageOperations.getPresignedUploadUrl` 虽能签发 URL（`LocalDriver.java#L730-L770`），但服务端无对应控制器接收 PUT 请求，必须像 `ext-file` 一样降级走受控业务接口代理流式写入 `StorageOperations`。

---

### 1.3 `ateng-boot-core` / `satoken` / `mybatis-plus` / `web`：异步上下文透传与运行态拦截

1. **【严重阻断性发现】`AsyncContext` 遗漏 `DataPermissionContextHolder` 快照传播**：
   - 核查 `AsyncContext.java#L23-L35,#L181-L241` 与 `AtengAsyncAutoConfiguration.java#L67-L80`：`AsyncContext.ContextSnapshot` 固定捕获并还原 `MDC`（`traceId` 等）、`UserContextHolder`、`TenantContextHolder`（含 `IGNORE_DEPTH`）以及通过 `ServiceLoader` / Spring 容器自动收集的所有 `AsyncContextSnapshotProvider` Bean。
   - 全仓扫描 `ateng-boot` 发现：仅 `ateng-boot-datasource`、`ateng-boot-job-xxl`、`ateng-boot-sms`、`ateng-boot-storage` 实现了 `AsyncContextSnapshotProvider`；**`ateng-boot-mybatis-plus`（`DataPermissionContextHolder`）与 `ateng-boot-satoken`（`SaTokenRouteContextHolder` / `DataPermissionBridge`）均未实现 `AsyncContextSnapshotProvider`**。
   - **实证故障链**：
     1. HTTP 请求进入时，`AtengSaTokenInterceptor.java#L572-L586` 解析登录态，将 `tenantId`、`userId` 写入 `TenantContextHolder`/`UserContextHolder`，并通过 `syncDataPermissionSuperAdmin(superAdmin)` 调 `MyBatisPlusDataPermissionBridge.java#L45-L61` 置位 `DataPermissionContextHolder.setSuperAdmin(true)`。
     2. 任务提交至异步池，虽然 `RedisAsyncExportTaskService.java#L180` 与 `AtengAsyncAutoConfiguration` 均调用 `AsyncContext.wrap(...)` 透传了 `MDC`/`User`/`TenantId`/`Storage`，但**后台线程 `DataPermissionContextHolder.isSuperAdmin()` 与 `isIgnore()` 全部丢失归零**！
     3. 当后台任务执行带有 `@DataScope` 的查询（如 `SysUserMapper.java#L81,#L123`）进入 `SolidDataPermissionHandler.java#L70-L90` 时：
        - 情况 A（平台 `super_admin` 跨租户切入租户 `100` 发起导出）：`isSuperAdmin()` 返回 `false` ➔ 进入 `resolveActorScope(100L, superAdminUserId)` 查询租户 `100` 下 `sys_user_role` ➔ 返回 `ScopeResolution.EMPTY` ➔ **命中 `#L88-L90` 返回 `denyAll()`（`WHERE 1 = 0`）** ➔ **导出空表格（0 行）且无任何报错**！
        - 情况 B（定时取消校验或管理员已离线）：若在异步线程依赖 `LoginHelper` 读取 Sa-Token 会话（无 Web 请求上下文且若会话过期），`SaTokenCurrentUserProvider`/`SaTokenCurrentTenantProvider` 将失败，因此业务层**必须仅依赖显式持久化上下文或透传后的 `TenantContextHolder`/`UserContextHolder`**，不得在异步执行体内调用 `StpUtil`/`LoginHelper`。
     4. 同理，`AsyncContext` 亦应由底座 `ateng-boot-mybatis-plus` 补齐 `DataPermissionAsyncContextSnapshotProvider`（捕获并精确还原 `IGNORE_DEPTH` 与 `SUPER_ADMIN_DEPTH`），彻底消除全框异步 `@DataScope` 上下文断链隐患。

2. **`ateng-boot-core` 异步线程池与 `ateng-boot-web` 慢请求过滤器**：
   - `ateng-solid-bootstrap/src/main/resources/application.yml#L34-L36,#L189-L199` 全局开启 Java 21 虚拟线程（`spring.threads.virtual.enabled=true`）并配置 `ateng.boot.async.pools.password-hash`（`mode: platform`、`core=4, max=6, queue=1000`、`await-termination=30s`）。异步导入中 CPU 密集型密码 PBKDF2 哈希可继续复用该池，而任务编排主流程可按 `ateng.boot.async` 挂载专属受管工作池（带 `ContextCopyingTaskDecorator`）。
   - `SlowRequestFilter.java#L123-L202`：`skipDownloadResponses` 默认 `true` 且对 `isDownloadResponse`（`attachment`、Excel/CSV/PDF Content-Type）与 `request.isAsyncStarted()` 自动跳过慢请求告警；对返回任务回执 `taskId` 的异步接口，HTTP 请求将在毫秒级返回，天然规避慢请求与同步超长事务锁定。

---

## 2. `ateng-cloud` 底座一手源码核查

### 2.1 `ateng-cloud-gateway`：大文件流式穿透、加解密绕行与超时瓶颈

核查 `ateng-cloud/ateng-cloud-gateway` 核心源码及 `ateng-solid-server/ateng-solid-cloud/ateng-solid-cloud-gateway/src/main/resources/application.yml`：

1. **全局 10s 响应超时硬瓶颈（高危）**：
   - `AtengGatewayProperties.java#L36` 与 `AtengGatewayEnvironmentPostProcessor.java#L30,#L52-L56` 默认注入全局 `spring.cloud.gateway.httpclient.response-timeout = 10s`。
   - 核查 `ateng-solid-cloud-gateway/src/main/resources/application.yml#L35-L55`：`solid-ext-file` 路由通过 `metadata.response-timeout: 60000` 放宽至 60s，但 **`solid-storage-local`（`/storage/local/download` `#L44-L47`）与 `solid-system`（`/admin/system/**` `#L40-L43`）均未设置 `metadata.response-timeout`**！若走网关代理上传大文件或下载大导出产物（Local 模式经网关下载 `/storage/local/download`）耗时超过 10 秒，网关将直接返回 **504 Gateway Timeout**。

2. **Netty `maxInMemorySize` 与 `GatewayCryptoFilter` / `GatewaySignGuardFilter` 穿透行为**：
   - `AtengGatewayAutoConfiguration.java#L106-L111` 通过 `CodecCustomizer` 将 WebFlux 编解码器 `maxInMemorySize` 设为 `2MB`（`AtengGatewayProperties.java#L26`），常规 `NettyRoutingFilter` 直传 HTTP 流时不会触及 WebFlux `HttpMessageReader` 缓存，但一旦被边缘过滤链主动读体就会受 `2MB`（或过滤器的 `MAX_BODY_SIZE = 2MB`）熔断。
   - **核查 `GatewayCryptoFilter.java#L140-L145,#L591-L596,#L683-L697`**：
     - 入站方向：`isBinaryOrStreamingContentType` 跳过 `multipart/*`、`*octet-stream*`、`*event-stream*`；
     - 出站方向：`shouldSkipResponseEncrypt` 放行 `isBinaryOrStreamingContentType` 及响应头包含 `Content-Disposition: attachment` 的响应；
     - **潜在缝隙**：`isBinaryOrStreamingContentType` 未显式包含 `application/vnd.openxmlformats-officedocument.*`、`application/vnd.ms-excel`、`application/zip`、`application/pdf` 等常见导出媒体类型（当前完全依赖业务侧一定下发 `Content-Disposition: attachment` 才能避免被 `GatewayCryptoFilter` 当作 JSON 缓冲或加密）。同理，`GatewaySignGuardFilter.java#L88-L91` 存在 `2MB` 体内缓冲上限，虽然管理端 `/admin/**` 当前未开启网关签名验签，但若下游对特定路径开启签名或加解密，`application/octet-stream` 或 `multipart/form-data` 需要明确豁免路径或按流式媒体类型跳过。

3. **下游 Tomcat Servlet Multipart 5MB 硬上限**：
   - 核查 `ateng-solid-bootstrap/src/main/resources/application.yml#L22,#L38-L40` 与 `ateng-solid-cloud-system/src/main/resources/application.yml#L22,#L38-L40`：两端均锁定 `spring.servlet.multipart.max-file-size: 5MB`、`max-request-size: 10MB`、`server.tomcat.max-swallow-size: 2MB`。
   - **结论**：大文件异步导入（如 10MB~100MB `.xlsx`）**绝对不能依赖常规 Multipart 表单直传给后端 MVC Controller**，必须在协议设计上优先采用 **S3 预签名直传（直连存储零过网关/Tomcat）+ `application/octet-stream` 分片代理兜底（`Local` 模式，参考 `ExtFileUploadController.proxyPart`）**。

### 2.2 微服务多实例部署协同与路由挂载实证

1. **路由拓扑归属**：任务中心需要访问数据库（`ext_async_task`）及各域业务数据处理器（如 `sys_user` 导入导出 SPI），在 Cloud 形态下**必须同源装配于 `ateng-solid-cloud-system`**（与 `ext-file`、`ext-notice`、`ext-job-local`、`ext-message` 保持一致），并在 `ateng-solid-cloud-gateway` 与 `deploy/nacos/gateway-routes.json` 新增 `solid-ext-task-center`（`/admin/ext/task-center/**` ➔ `lb://ateng-solid-cloud-system`）。
2. **节点 A 提交、节点 B 查询/取消的多实例协同要求**：
   - **状态查询**：不可依赖进程内存 `ConcurrentHashMap`，必须落库（`ext_async_task` 主台账，承载分页列表、租户/创建人权限隔离与产物 `objectKey`）+ Redis（可选高频进度热读缓存，写库节流防 DB 热点写放大）。
   - **跨节点取消穿透**：`cancel(taskId)` 落库置 `CANCELLED`（CAS 仅允许 `PENDING`/`PROCESSING` 转移）后，应**双轨同步**写入 `Redis` 取消标记键（短 TTL，供其他实例上运行中的任务循环通过 `taskContext.isCancelled()` O(1) 实时感知并主动抛出取消异常退出）+ 可选 Redis Pub/Sub 唤醒本机执行句柄 `Future.cancel(true)`；无 Redis 降级单机态下直接查库或内存原子标记。
   - **节点宕机/发布摘流恢复**：依赖心跳租约时间 `lease_expire_time`（需可控缩短并在分布式扫描任务或详情查询时，对 `PROCESSING` 且租约超时且无活跃心跳的任务安全收敛为 `FAILED` 并记录节点失联原因）；优雅停机时主动将本机正在执行的未决任务标记释放或置中断。

---

## 3. `ateng-ui` 与双轨管理端一手源码核查

### 3.1 `ateng-ui` 基础设施盘点（`@atengk/core` / `@atengk/vue` / `@atengk/element-plus`）

1. **`@atengk/core`（`ateng-ui/packages/core/src/`）**：
   - **HTTP 客户端与下载**（`http/client.ts#L243-L261`、`file/save-file.ts#L21-L65`、`file/blob-error.ts#L24-L87`）：
     - `DefaultHttpClient` 继承 `AxiosRequestConfig`（支持传 `onUploadProgress`/`onDownloadProgress`），内置 `checkBlobForJsonError` 防 JSON 错误流落地损坏文件，提供 `saveBlobAsFile(blob, filename)` 与 `URL.revokeObjectURL` 回收。
     - **缺口**：`client.download(url, filename, config)` 写死 `method: 'GET'` 且走内存 `responseType: 'blob'`；对于 `ext-task-center` 下发预签名存储下载链接（尤其是大文件 50MB+ `.xlsx`），前端应直接通过安全隐藏 `<a>` 链接或受控导航触发浏览器流式下载，避免先把几十 MB 文件全量读入 JS `Blob` 堆内存！`file/` 目录目前没有平台守卫型 `triggerUrlDownload(url, filename)` 辅助。
   - **大文件分片上传**（`file/upload-coordinator.ts#L45-L95`、`file/chunks.ts`）：已具备工业级切片、并发数控制、单分片指数退避重试与 `AbortSignal` 级联取消。

2. **`@atengk/vue`（`ateng-ui/packages/vue/src/`）**：
   - 核查 `packages/vue/src/index.ts#L1-L24`：已导出 `useRequest`、`usePagination`、`useExcel`、`useUpload`、`useStream`、`useWebSocket` 等 14 个模块。
   - **缺口（无 `useAsyncTask`）**：核查 `packages/vue/src/request/useRequest.ts#L59-L66,#L204-L240`：`useRequest` 虽有 `pollingInterval`，但仅为固定间隔无限轮询，**缺少**：① 按终态条件自动停止轮询（如 `SUCCESS`/`FAILED`/`CANCELLED`）；② 页面后台不可见（`document.hidden`）暂停/降频与恢复可见立即校准；③ 渐进退避间隔（防止海量长任务造成后台无效轮询风暴）；④ 任务“提交 ➔ 轮询 ➔ 取消 ➔ 进度展示”标准状态机（`useAsyncTask`）。

3. **`@atengk/element-plus`（`ateng-ui/packages/element-plus/src/`）**：
   - 核查组件清单：已有 `AtengDialog`、`AtengDrawer`、`AtengUpload`（`AtengUpload.vue#L37-L125` 绑定 `useUpload` 并渲染 `ElProgress`）、`AtengExcelExport`、`AtengExcelFeedback`，**无独立的 `AtengProgress` 或任务列表抽屉原语**（常规进度条可直接使用 `ElProgress`）。
   - **可复用性评估与微小缺口**：
     - `AtengExcelFeedback.vue#L35-L83,#L171-L192` 已同时支持 `errors[]` 分页展示、`copyErrors`、CSV UTF-8 BOM 本地兜底导出，以及 `fileUrl` / `downloadAction` 两种标红批注下载模式，**非常契合异步导入任务完成后的错误查看弹窗**；唯一缺口是在大规模异步导入（例如失败 2,000 行，接口仅截断返回前 200 条详情预览，全量在批注下载文件）时，`#L297` 固定显示 `共校验发现 ${safeErrors.length} 条错误记录`，缺少可选 `totalErrorCount` 属性提示“仅展示前 N 条，完整明细请下载纠错文件”。
     - `AtengExcelExport.vue#L107-L125` 的 `action` 目前默认期待返回 `Blob` 并在成功分支无条件提示 `ElMessage.success('导出数据成功')`，不支持“当后端转异步任务返回任务回执或由调用方接管通知时跳过默认完成 toast”的受控结果分流。

### 3.2 双轨管理端现状与 1:1 对称改造面

核查自研端（`ateng-solid-admin-web`）与 VBen 端（`ateng-solid-admin-web-vben/apps/web-solid`）：

| 维度 | `ateng-solid-admin-web` 现状实证 | `ateng-solid-admin-web-vben` 现状实证 | `ext-task-center` 1:1 对称改造面 |
| :--- | :--- | :--- | :--- |
| **顶栏扩展壳位** | `src/layouts/AdminHeader.vue#L158-L160` 已挂载 `<SolidSlotOutlet target="header-right" />`；`ext-notice`（`src/modules/ext-notice/index.ts#L25-L33`）以 `order: 10` 注册铃铛、`ext-openapi` 以 `order: 20` 注册文档入口。 | `src/layouts/basic.vue#L109-L114` 已挂载 `<SolidSlotOutlet target="header-right" />`；`ext-notice`（`src/modules/ext-notice/index.ts#L24-L32`）以 `order: 10` 注册铃铛。 | 两端均可在 `src/modules/ext-task-center/index.ts` 注册 `target: 'header-right'`（建议 `order: 15` 紧邻通知铃铛）轻量任务浮层/抽屉插槽 + 受保护路由 `/ext/task-center`（菜单视图 `ext/task-center/index`）。 |
| **`sys_user` 导入实现** | `src/views/system/user/index.vue#L403-L411` 打开 `UserImportDialog.vue`（`#L18` 引入 `IMPORT_MAX_BYTES = 2MB`, `IMPORT_MAX_ROWS = 500`）；`src/api/system/user.ts#L153-L160` 强制 `timeout: 120_000` POST Multipart，失败时打开 `AtengExcelFeedback`。 | `src/views/system/user/index.vue#L103-L160` 复用 `ExcelImportModal.vue`（`#L32-L33` 默认 `2MB`/`500` 行，支持 `maxBytes`/`maxRows`/`importAction` Props）；`src/api/system/user.ts#L17` 配置 `USER_IMPORT_TIMEOUT_MS = 120_000`，失败打开 `ExcelFeedbackModal`。 | ① 保留原有 ≤500 行同步极速路径作为默认兜底（确保裁剪 `ext-task-center` 后系统管理零退化）；<br/>② 若检测 `hasExtension('task-center')` 可在导入弹窗提供“大文件异步导入模式（或超限自动/确认转异步任务）”入口与提交后快捷跳转任务中心抽屉/页面。 |
| **`sys_user` 导出实现** | `src/views/system/user/index.vue#L412-L421` 使用 `AtengExcelExport`（支持全部/勾选导出），直下 `Blob`。 | `src/components/excel-export-button.vue#L29-L95`（`ExcelExportButton`）在 `UserToolbar` 使用，直下 `Blob`。 | 当启用 `ext-task-center` 时，用户导出可提供“异步后台导出（突破大数量限制/不阻塞当前页面）”动作或超阈值引导提交任务中心，并在任务完成后通过顶栏任务中心下载产物。 |
| **HTTP 与大文件直传底座** | `src/utils/http.ts#L197,#L223-L229` 默认 `timeout = 15_000ms`；`src/modules/ext-file/composables/useExtFileUpload.ts` 与 `api/file.ts#L291-L307` 已验证 `fetch(uploadUrl, { method: 'PUT', credentials: 'omit' })` 零管理端头纯净 S3 直传及代理分片进度回传。 | `src/api/request.ts#L45` 默认 `DEFAULT_API_TIMEOUT_MS = 15_000ms`；`src/modules/ext-file/composables/use-ext-file-upload.ts` 与 `api/file.ts#L243-L290` 完全对称实现 `fetch` 纯净直传与分片代理上传进度。 | `ext-task-center` 大文件上传应复用或对称实现纯净 S3 `fetch` 直传 + `local` 代理上传双模协议，严禁给预签名直传 URL 附带 `satoken-admin` / `X-Tenant-Id` 头；VBen 端严禁依赖 `@atengk/*`。 |
| **全局切换租户安全性** | `ext-notice` 通过会话级单例维护状态并在切租户瞬间隔离抖动，但**任务中心列表严格归属当前工作租户**（`X-Tenant-Id` 变更时须重置/刷新当前任务队列与角标计数）。 | 同左（`tenantStore.activeTenantId` 变更联动重新同步运行中任务数与列表）。 | 两端统一在切租户事件中清空旧租户缓存任务并按新工作租户重新拉取。 |

---

## 4. `ateng-solid-server` 接缝、SPI 设计与裁剪边界核查

### 4.1 `sys_user` 现网 500 行导入/导出耦合点核查

核查 `ateng-solid-system` 相关源码（`SysUserImportExportController.java`、`SysUserExcelService.java`、`SysUserQueryService.java`、`ImportFeedbackStore.java`、`UserImportSemaphoreCoordinator.java`、`SysUserMapper.java`、`SolidDataPermissionHandler.java`）：

1. **500 行硬限制与 OOM 耦合链路**：
   - `SysUserImportExportController.java#L90-L104` 一次性调用 `file.getBytes()` 读入内存字节数组并限制 `MAX_IMPORT_FILE_BYTES = 2MB`；
   - `SysUserExcelService.java#L102-L120,#L203-L212` 使用 `ExcelUtil.readWithResult(..., importMaxRows)`（默认 `SolidSystemProperties.UserProperties.importMaxRows = 500`）全量读取到内存 `List<UserImportDTO>`；
   - 出错时调用 `renderFeedbackBytes`（`#L263-L270` 调 `ExcelFeedbackUtil.renderErrorFeedback`，DOM 全量载入原文件）再转 Base64 存入 `ImportFeedbackStore`（`ImportFeedbackStore.java#L53,#L100`，`MAX_FEEDBACK_BYTES = 4MB` 单 String Redis 值）；
   - 导出端 `SysUserExcelService.java#L74,#L156-L178` 虽已支持分页流式写出，但同步 HTTP 连接仍受限于 `MAX_EXPORT_ROWS = 50_000` 及网关/前端超时。

2. **可复用的业务资产 vs 需改造点**：
   - **可直接复用的业务校验与批写核**：`UserImportValidator`、`ImportDeptPathResolver`、`ImportReferenceCatalogSupport`、`UserBatchPersistHelper` 与 `SysUserQueryService.pageUsersForExport` 均已解耦 `jakarta.servlet`（满足 `ArchitectureGuardTest` 规则 6）。
   - **异步大导入的关键改造要求**：
     - 超过 500 行（如 5,000 ~ 50,000 行）时，**不可沿用整文件 `byte[]` 全量读入 + `UserImportValidator` 单批全表拉取所有行入内存校验**：必须基于 `ExcelUtil.readBatchWithValidation`（或增强后的流式分批校验接口）按批次（如每批 500 行）校验并累积/写出差错行，结合进度更新与取消信号检查；PBKDF2 密码哈希与 `UserBatchPersistHelper` 需避免整批上万行一次性塞入单个大长事务锁表；
     - 且如果异步导出调用 `SysUserQueryService.pageUsersForExport`（底层调 `@DataScope` 的 `SysUserMapper`），**必须修复前文发现的 `DataPermissionContextHolder` 跨线程丢失 Bug**（或由任务上下文在提交期固化有效 `DataPermissionContextHolder` 快照并在执行线程恢复）。

### 4.2 `ateng-solid-common` 轻量 SPI 接缝与 ArchUnit 红线约束

核查 `ateng-solid-bootstrap/src/test/java/io/github/atengk/solid/ArchitectureGuardTest.java` 与 `ateng-solid-cloud-system/src/test/java/io/github/atengk/solid/cloud/system/CloudSystemArchitectureGuardTest.java`：

1. **模块隔离红线**：
   - `ArchitectureGuardTest.java#L235-L245`（`EXTENSION_MODULE_ISOLATION_RULE`）：`io.github.atengk.solid.ext..` **严禁依赖 `system` 实现包**，仅可依赖 `ateng-solid-common` 与 `ateng-solid-system-api`（及未来可能的其他 `*-api`）。
   - `ateng-solid-system` 本身亦**严禁反向依赖任何 `ext-*` 模块**，确保扩展可独立裁剪。
   - 参照 `ateng-solid-common/src/main/java/io/github/atengk/solid/common/spi/screen/SolidMetricDataProvider.java`（及 `ext-job-local` 的 `SolidLocalJobHandler` 风格），**在 `ateng-solid-common` 新增轻量 SPI（如 `io.github.atengk.solid.common.spi.task.*`）** 是唯一零耦合正交路径：
     - `SolidAsyncTaskHandler`（声明不可变白名单 `getTaskCode()`、展示名、任务类型 `IMPORT` / `EXPORT` / `BATCH`、最大并发度/参数校验、`execute(SolidAsyncTaskContext context)`）；
     - `SolidAsyncTaskContext`（提供 `getTaskId()`、`getTenantId()`、`getOperatorUserId()`、`getParamsJson()`、`getSourceObjectKey()` / `openSourceStream()`、`isCancelled()`、`reportProgress(int processed, int total, String stageMessage)`、`writeArtifact(...)`、`setResultSummary(...)`）；
     - `SolidAsyncTaskSubmitter` / `NoopSolidAsyncTaskSubmitter`（可选供 `system` 等业务模块在存在 `ext-task-center` 时提交业务异步任务；当 `ext-task-center` 未启用或被裁剪时由 `TaskCommonAutoConfiguration` 自动退避为 `Noop` 或降级）。
     - **零业务硬编码收益**：`SysUserAsyncImportHandler`、`SysUserAsyncExportHandler` 实现于 `ateng-solid-system` 并注册为 Spring Bean；`ateng-solid-ext-task-center` 在装配期通过 `ObjectProvider<List<SolidAsyncTaskHandler>>` 收集白名单注册表并托管生命周期、重试、取消、台账分页与产物下载。**`ext-task-center` 对 `system` 业务表和 `UserImportDTO` 零编译依赖，`system` 对 `ext-task-center` 零编译依赖**。

2. **其他架构守卫必过核查项**：
   - **DTO/Command 可序列化**：`system-api` / `ext..api` 包中若出现暴露契约类，需实现 `Serializable` 且禁暴露 `Result<T>`。
   - **Service 包零 `jakarta.servlet`**：Controller 层与文件流下载/响应头隔离在 `controller` 包，`service`、`support` 包严禁引入 `HttpServletRequest` / `HttpServletResponse`。
   - **Controller 全鉴权**：所有 `/admin/ext/task-center/**` 端点必须标注 `@SaCheckPermission`（如 `ext:task-center:list`、`ext:task-center:create`、`ext:task-center:cancel`、`ext:task-center:download`、`ext:task-center:delete`）或 `@SaCheckLogin`（个人任务边界策略待 Grilling 拍板）。
   - **同库独立 Flyway 与号段锁定**：
     - 独立历史表 `flyway_schema_history_ext_task_center`，迁移路径 `classpath:db/migration/ext_task_center/{vendor}`（`mysql` + `postgresql` 对称），执行顺位 **`180`**（`ExtensionFlywayConventions.DEFAULT_MODULE_ORDER + 80`）；
     - 业务错码号段：**`119000 ~ 119999`**；
     - `sys_menu` 确定性种子号段：**`58000 ~ 58999`**，路径前缀 `/ext/task-center`、视图路径 `ext/task-center/index`、权限前缀 `ext:task-center:*`（符合 `contracts.md#L76` 三前缀隔离）；
     - 配置前缀收口于 `ateng.solid.ext.task-center.*`（默认 `enabled=false`，严禁 `@Value` / `@RefreshScope`）。

### 4.3 `scripts/customize/extensions-manifest.mjs` 与共享依赖裁剪边界核查

1. **共享底层依赖无裁剪碰撞**：
   - 核查 `ateng-solid-server/ateng-solid-system/pom.xml#L47-L53`：**内核模块 `ateng-solid-system` 自身已经直接依赖 `ateng-boot-excel` 与 `ateng-boot-storage`**（且 `ateng-solid-bootstrap` 与 `ateng-solid-cloud-system` 均传递引入 `ateng-solid-system`）。
   - 核查 `scripts/customize/extensions-manifest.mjs#L197-L268`：`ext-file` 仅声明剥离 `ateng-solid-ext-file` 依赖、`FILE_DEP`、`FILE_CFG` 及 `FILE_PROXY` 等 Marker，**并未将 `ateng-boot-storage` 列入 `SHARED_FOUNDATION_ASSETS` 排除清单**。
   - **结论**：即便下游开发者在 `project-customize` 中裁剪删除了 `ext-file`，`ateng-boot-storage` 依然完整保留在 `ateng-solid-system` 与运行时启动壳中！因此 `ateng-solid-ext-task-center` **可直接依赖 `ateng-boot-storage` 与 `ateng-boot-excel` 并保持 `requiresExtensions: []`**，与 `ext-file` 实现 **100% 物理与逻辑双向解耦**。
2. **建议预留 Marker 锚点**：在 `bootstrap/pom.xml`、`cloud-system/pom.xml`、`bootstrap/application*.yml`、`cloud-system/application*.yml`、`cloud-gateway/application.yml`、`gateway-routes.json` 及 `admin-web`/`admin-web-vben` 模块入口中按既有范式预留 `TASK_CENTER_DEP` / `TASK_CENTER_CFG` Marker，确保 `ext-task-center` 支持完整一键裁剪。

---

## 5. 三大底座（`ateng-boot` / `ateng-cloud` / `ateng-ui`）缺口清单

> 编号延续 `docs/specs/foundation-enhancements-checklist.md`（现行至 `[B61]` / `[C18]` / `[U30]`）。遵循 **Zero Workaround, Lock on `main`** 原则：所有底座改造均须保持 100% 向后兼容且严禁夹带任何 `ateng-solid` 专属约定（如表名 `ext_async_task`、路径 `/admin/ext/task-center/**`、租户默认 `"0"` 等）。

### 5.1 `ateng-boot` 缺口清单

#### A. 建议新建底座模块（`0` 项）

- **调研评估结论**：**不建议**为 P1-1 新建重型 `ateng-boot-task` 新 Starter。
  - **原因**：① 通用无状态并发与流式读写底座已在 `ateng-boot-core`（`AsyncContext`/线程池）、`ateng-boot-excel` 与 `ateng-boot-storage` 就位；② 任务中心核心职责包含持久层任务台账（`ext_async_task`）、多租户/创建人数据权限过滤及与业务 SPI（`SolidAsyncTaskHandler`）协同，这与 `ext-file` 复用 `ateng-boot-storage`、`ext-notice` 复用 `ateng-boot-realtime` 的分层边界完全一致；③ 若新建 `ateng-boot-task` 而不含 DB 台账，则会与 `ateng-boot-excel/async` 及 `ateng-boot-job-local` 形成能力重叠。
  - **备用保留**：若经下游 Grilling 评审确认需跨多独立项目复用“零 DB 纯 Redis 通用任务提交-分布式取消-进度条驱动引擎”（错码号段 **`65001 ~ 65999`** 经核实空闲可用），可将其从 `ateng-boot-excel/async` 抽象抽离为轻量化 `ateng-boot-task`；否则按下方 **B 类既有模块增强** 演进即可。

#### B. 现有模块通用增强（3 项：`[B62]` ~ `[B64]`）

| 拟定编号 | 所属模块 | 源码缺口锚点 | 期望通用增强（100% 向后兼容） | 严格排除的上层业务逻辑 |
| :--- | :--- | :--- | :--- | :--- |
| **`[B62]`** | **`ateng-boot-mybatis-plus`** | `DataPermissionContextHolder.java#L17-L23`<br/>`AsyncContext.java#L23-L35,L181-L241` | **【极高优先级 / 阻断性】** 新增并自动注册 `DataPermissionAsyncContextSnapshotProvider`（实现 `AsyncContextSnapshotProvider`，通过 `AtengMybatisPlusAutoConfiguration` Bean 或 SPI 加载），在 `AsyncContext.wrap` 跨线程调度时完整捕获并精确自恢复 `DataPermissionContextHolder` 的 `IGNORE_DEPTH` 与 `SUPER_ADMIN_DEPTH`，彻底修复异步线程中 `@DataScope` 超管/免检态静默丢失导致查空的问题。 | 不含 `SolidDataPermissionHandler` 具体表规则、不含 `sys_user_role` 查询。 |
| **`[B63]`** | **`ateng-boot-excel`** | `StreamingPageExportTemplate.java#L427-L520`<br/>`BatchValidationListener.java#L225-L263`<br/>`ExcelUtil.java#L1513-L1623`<br/>`ExcelFeedbackUtil.java#L42-L107`<br/>`ExcelBuilder.java#L351-L384` | **【高优先级】** 补齐大数据集流式异步导入导出通用能力：<br/>1. `StreamingPageExportTemplate` 新增可选取消探针 `cancelledChecker(BooleanSupplier)`（在 `exportByPage`/`exportByCursor` 批次边界检测，触发后中断写出并抛出受控取消异常）；<br/>2. `BatchValidationListener` 与 `ExcelUtil.readBatchWithValidation` 补充：① 流式回调暴露携带 1-based 物理行号的 `Consumer<List<ExcelRowData<T>>>` 重载（无需强制侵入业务 DTO 实现 `ExcelRowAware`）；② 可选进度回调（已解析行数/错误行数）与外部取消探针 `BooleanSupplier`（在 `hasNext()` 中实时阻断 Fesod 继续读取）；<br/>3. 新增基于流式/SXSSF 或上限保护的差错提取导出辅助（支持增量写入差错行至 `exportFailedRows` 对应 `ExcelWriter`，避免大文件下依赖全量 DOM `WorkbookFactory.create` 引发 OOM，同时保留既有 `ExcelFeedbackUtil.renderErrorFeedback` 向后兼容）；<br/>4. （若上层仍可选复用 `AsyncExportTaskService`）在 `RedisAsyncExportTaskService` 增加分布式取消信号广播/轮询钩子与 `ExportFileStorage` 的可选通用存储适配契约。 | 不含 `ext_async_task` 数据库表、不含 `SolidAsyncTaskHandler`、不含 `ateng-boot-storage` 强制传递依赖（可通过 `@ConditionalOnClass` 或上层装配接入）。 |
| **`[B64]`** | **`ateng-boot-storage`** | `StorageChunkCleaner.java#L18-L140`<br/>`StorageOperations.java#L515-L536` | **【中/高优先级】** 补齐通用临时前缀生命周期清理能力：<br/>1. 新增可配置的前缀对象过期清理引擎/调度能力（例如 `StorageProperties` 下支持注册或配置多组 `{ prefix, maxAge }`，基于 `StorageDriver` 按前缀流式/分页列举 `lastModified` 超期对象并幂等清理，复用 `StorageChunkCleaner` 的 `TaskScheduler` 生命周期治理规范）；<br/>2. 确保 `LocalDriver` 与 `S3Driver` 在多存储源下按前缀批量扫描清理语义一致且防止误删根目录/非临时目录。 | 不含 `ext-task-center` 业务过期策略（如失败保留 30 天 vs 产物保留 7 天）或任务表状态回写。 |

---

### 5.2 `ateng-cloud` 缺口清单

#### A. 建议新建底座模块（`0` 项）

- 无需新建 `ateng-cloud-*` 模块。

#### B. 现有模块通用增强（1 项：`[C19]`）

| 拟定编号 | 所属模块 | 源码缺口锚点 | 期望通用增强（100% 向后兼容） | 严格排除的上层业务逻辑 |
| :--- | :--- | :--- | :--- | :--- |
| **`[C19]`** | **`ateng-cloud-gateway`** | `GatewayCryptoFilter.java#L140-L145,L591-L596,L683-L697`<br/>`GatewaySignGuardFilter.java#L88-L91`<br/>`AtengGatewayEnvironmentPostProcessor.java#L30,L52-L56` | **【中/高优先级】** 增强边缘网关大文件与流式文档穿透稳健性：<br/>1. `GatewayCryptoFilter` 的 `isBinaryOrStreamingContentType` 补充识别常见办公文档与压缩归档流媒体类型（`application/vnd.openxmlformats-officedocument.*`、`application/vnd.ms-excel`、`application/zip`、`application/pdf` 等），防止下游偶发漏设 `Content-Disposition: attachment` 时大导出流被缓冲加解密导致内存激增或损坏；<br/>2. 评估为 `GatewaySignGuardFilter` 补充一致的二进制/流式媒体类型放行边界；<br/>3. 维持并发扬路由级 `metadata.response-timeout` 覆写能力，并在 `ateng-solid-cloud-gateway` 路由基线中为本地预签名下载 `/storage/local/download` 与任务中心大上传代理路径显式放宽超时（如 `60000ms`）。 | 不含 `/admin/ext/task-center/**` 专属路由写死在 `ateng-cloud-gateway` 源码中（路由归 `ateng-solid-cloud-gateway` 配置维护）。 |

---

### 5.3 `ateng-ui` 缺口清单

#### A. 建议新建底座包（`0` 项）

- 无需新建独立 `@atengk/*` npm 包。

#### B. 现有包通用增强（3 项：`[U31]` ~ `[U33]`）

| 拟定编号 | 所属包 | 源码缺口锚点 | 期望通用增强（100% 向后兼容） | 严格排除的上层业务逻辑 |
| :--- | :--- | :--- | :--- | :--- |
| **`[U31]`** | **`@atengk/vue`** | `packages/vue/src/index.ts#L1-L24`<br/>`packages/vue/src/request/useRequest.ts#L59-L66,L204-L240` | **【高优先级】** 新增通用任务轮询状态机 `useAsyncTask`（或增强 `useRequest`）：<br/>1. 支持 `stopWhen: (task) => boolean` 终态判定自动停止轮询；<br/>2. 支持渐进退避轮询间隔与标签页失焦自动暂停（`visibilitychange`：隐藏暂停/恢复时立即拉取一次校准）；<br/>3. 统一暴露只读 `status`/`progress`/`data`/`error`/`isRunning`/`submit`/`cancel`/`reset`，并在组件作用域销毁时确定性清理定时器与取消在途查询请求（`AbortController`）。 | 不含具体后端 REST 路径、不含 `satoken-admin`/`X-Tenant-Id`、不耦合业务任务类型枚举（`VBen` 端不引入 `@atengk/*`，需参考同等契约对称自研）。 |
| **`[U32]`** | **`@atengk/core`** | `packages/core/src/file/save-file.ts#L21-L65`<br/>`packages/core/src/http/client.ts#L243-L261` | **【中/高优先级】** 增强大文件下载与进度体验：<br/>1. `file/save-file.ts` 新增平台守卫型 `triggerUrlDownload(url, filename?)`（优先利用受控隐藏 `<a download>` 或浏览器直链触发流式落盘，避免对大文件预签名 URL 二次加载为堆内存 `Blob`）；<br/>2. `DefaultHttpClient.download` 放开可选 `method`（兼容 `POST` 导出下载）并暴露 `onDownloadProgress` 透传，完全向后兼容原有三参数签名。 | 不含具体签名头或业务文件鉴权逻辑。 |
| **`[U33]`** | **`@atengk/element-plus`** | `AtengExcelFeedback.vue#L35-L83,L297`<br/>`AtengExcelExport.vue#L107-L128` | **【低/中优先级】** 适配异步导入导出反馈闭环：<br/>1. `AtengExcelFeedback` 新增可选 `totalFailCount?: number` 属性，当大导入后端截断仅下发前 N 条 JSON 预览而实际失败数更多时，在警示条明确提示“共校验失败 X 条，当前仅预览前 Y 条，完整错误请下载批注文件”；<br/>2. `AtengExcelExport` 支持 `action` 返回非 `Blob` 结构（如 `{ async: true, taskId }`）或暴露 `silentSuccessMessage` 开关，使上层可无缝切换同步直下与异步入队反馈而不触发误导性的 `导出数据成功` toast。 | 不含异步任务中心抽屉业务 UI（任务中心抽屉/列表属扩展页面业务组件）。 |

---

## 6. 留待下游 Grilling 拍板的关键决策点

以下 8 项关键架构与产品决策须在进入 Spec 编写前由下游 Grilling 会话拍板锁定：

1. **决策点 1：异步任务调度/状态引擎形态——是否在 `ateng-boot` 抽离独立 `ateng-boot-task`（错码 `65001~`）还是由 `ext-task-center` 自研 DB+Redis 协同引擎？**
   - *选项 A（推荐）*：`ateng-boot` 不新建模块，仅落地 `[B62]`~`[B64]` 通用增强；由 `ext-task-center` 基于 `ext_async_task`（MySQL/PG 主台账）+ `Redis`（高频进度缓存 & 跨节点取消标帜）自研闭环，直接对接 `ateng-boot-storage` 与 `ateng-boot-excel` 流式引擎（与 `ext-file`/`ext-notice` 同构）。
   - *选项 B*：在 `ateng-boot` 新建轻量 `ateng-boot-task`（提供通用 SPI + Redis 取消/租约协调器），`ext-task-center` 实现其 DB Store。需注意会拉长发版前置周期。

2. **决策点 2：大文件异步导入的上传协议（面向 >5MB 源文件）**
   - *选项 A（推荐，复用 `ext-file` 验证过的三态思路）*：若存储为 `S3`，客户端优先向任务中心申请临时预签名上传凭证直传 S3（零经网关与 Tomcat），上传成功后携带 `objectKey` 提交任务；若存储为 `Local`（`upload-endpoint-enabled=false`），降级走任务中心流式分片代理端点（`application/octet-stream` 分片写 `StorageOperations`，并在网关为该路径放宽 `response-timeout` 至 `60000ms`）。
   - *选项 B*：仅允许调高 Tomcat `max-file-size` + 网关代理全量转发 Multipart。但会在高并发下撑爆网关/系统壳堆外内存或引发 504。

3. **决策点 3：大文件异步导入（>500 行，如 1 万~10 万行）的错误反馈文件形态**
   - *实证约束*：`ExcelFeedbackUtil.renderErrorFeedback` 全量 DOM 解析原文件在 512MB 容器堆下必然 OOM。
   - *待拍板方案*：异步导入失败时，是否**统一改用 Fesod 流式差错隔离导出**（对齐 `ExcelUtil.exportFailedRows` + `FailSplitRowWriteHandler`：只将校验失败的行流式写出到专属《纠错清单.xlsx》，末尾追加【失败原因】列并单元格标红加批注，同时入库/预览截断只保留前 N 条如 200 条）？并确定**整批原子性 vs 部分成功**策略（例如用户管理导入：是保持 100% 整批原子校验通过才落库，还是在任务中心支持按 Handler 声明允许部分成功并导出失败纠错文件？）。

4. **决策点 4：异步导入/导出进度实时推送机制**
   - *选项 A（推荐基线）*：纯 HTTP 退避短轮询（`useAsyncTask` 1s ➔ 2s ➔ 5s，标签页隐藏暂停，终态自停）+ 顶栏按需抽屉拉取；零长连接依赖、零网关 WebSocket/SSE 配额消耗、天然多实例无粘滞会话要求。
   - *选项 B（可选增强）*：任务完成或进度的实时刷新额外可选接入 `ateng-boot-realtime` SSE（或仅在启用 `ext-notice` 时任务完成发送一条站内信提醒），需注意 `ext-task-center` `requiresExtensions: []` 不能强依赖 `ext-notice`。

5. **决策点 5：异步执行线程的 `@DataScope` 与认证上下文透传边界**
   - 核实确认 `[B62]` 修复 `DataPermissionContextHolder` 在 `AsyncContext` 中的透传后，在任务队列延迟执行场景（如用户提交后排队 3 分钟期间管理员变更了该操作人的角色权限或部门范围，甚至被停用）：
     - 是**在提交瞬间解析并快照固化** `actorScope` / `superAdmin` / `tenantId` / `actorUserId`，还是**执行时再从 DB 重新核验操作人是否仍有效且重算数据权限**？（后者安全性更高，防止离职/降权用户利用排队窗口提权或越权导出，但需确定 `sys_user` 等处理器从上下文取值的统一约束）。

6. **决策点 6：`sys_user` 现有导入/导出的切换交互策略**
   - **保留兼容底线**：当 `ext-task-center` 未启用或被裁剪时，`sys_user` 必须 100% 维持现网 ≤500 行同步导入与 ≤50,000 行同步流式导出。
   - **启用 `ext-task-center` 时**：
     - 导入超过 500 行（或文件 >2MB）：是改为统一提示“已自动转入异步任务处理，可前往任务中心查看进度”，还是在导入弹窗显式区分“同步极速导入（≤500 行）”与“异步大批量导入”两个模式？
     - 导出：是否保留同步导出按钮并增加“后台异步导出”下拉选项（或在预检超出同步上限如 5,000/50,000 行时弹窗一键转为异步任务）？

7. **决策点 7：临时源文件与产物文件的过期时间（TTL）及存储清理策略**
   - 需锁定三类存储对象的保留期默认值：① 异步导入上传的原始文件（执行完成且失败文件生成后是否立即清理，或保留短时如 24h 排障？）；② 导出/纠错结果产物文件（如默认保留 7 天，过期后标记任务产物已过期失效且物理删除 `StorageOperations` 对象，保留任务台账记录）；③ 任务台账主记录清理策略（如默认保留 30~90 天由管理员或可配置周期清理）。

8. **决策点 8：任务中心权限隔离边界与菜单归属**
   - **菜单号段已预留 `58000 ~ 58999`**（`platform_only = 0`，普通租户也可使用，挂载于目录 `2000` 或系统工具目录，权限前缀 `ext:task-center:*`）。
   - **数据可见性边界**：普通用户在任务中心（含顶栏快捷入口）**仅可见本人创建的任务**，还是拥有 `ext:task-center:manage`（或租户管理员/超管）权限的角色可查看并强制取消本租户下所有成员的任务（且不可删除/篡改他人已完成审计记录）？
