# `ateng-boot-job-local`、`ateng-boot-job-snail` 与 SnailJob 1.10.0 能力边界及多态适配调研报告

> **工单来源**：`atengk/ateng-solid` 第二阶段 Wave 2 调研工单 R1（工单 `#160`）  
> **前置基线**：[`phase2-boot-1.2.1-extension-capabilities.md`](./phase2-boot-1.2.1-extension-capabilities.md)（其中初步识别了 `job-local` 多节点状态同步缺口 `G3` / 对应增强需求 `B38`，本文基于最新工作基线执行全量一手源码与 `1.10.0` 官方实现核查）  
> **一手信源基线**（只读核查确认）：
> - 上游底座仓库：`ateng-boot` `dev` 分支 `HEAD = 9085ee4c`（`pom.xml` 父版本号声明 `1.2.1`，工作区承载 `1.2.2-SNAPSHOT` 联调演进；`ateng-boot/pom.xml:L106` 锁定 `<snail-job.version>1.10.0</snail-job.version>`）
> - 官方调度服务端/客户端：`aizuda/snail-job` 发布标签 `vsj1.10.0`（Maven 制品 `com.aizuda:snail-job-client-starter:1.10.0`、`snail-job-client-{common,job-core,retry-core}:1.10.0` 及 `https://github.com/aizuda/snail-job/tree/vsj1.10.0` 服务端全量源码）
> - 业务工作区基线：`../../../ateng-solid-server/pom.xml:L44-L46`（`ateng-boot.version = 1.2.2-SNAPSHOT`、`ateng-cloud.version = 1.1.2-SNAPSHOT`、`spring-boot.version = 3.3.13`）

---

## 0. 五大调研维度核心结论与风险速查表

| 调研维度 | 一手源码核心实证结论 | 关键约束 / 隐藏陷阱 | 对 `ateng-solid` 落地与底座 `B38` 的输入 |
| :--- | :--- | :--- | :--- |
| **① `job-local` 装配与 `B38` 集群同步** | `AtengJobLocalAutoConfiguration` 由 `ateng.boot.job.local.enabled`（默认 `true`，`matchIfMissing = true`）门控整棵配置树；集群锁使用 **`StringRedisTemplate`（非 Redisson）** | `LocalJobRegistry` 的 `pause`/`resume`/`updateCron`/`updateFixedRate`/`updateFixedDelay`/`remove` 无按 `jobName` 细粒度锁，且直接写仓储并仅更新本机 `taskMap`；`RedisJobClusterLockProvider` 遇 Redis 异常返回 `failed` 导致全节点跳过 | 上层扩展须默认显式置 `enabled: false`；`B38` 须补充 `LocalJobClusterSyncProvider` SPI、本地纯内存应用路径（禁二次写库/广播）、`sourceNodeId` 去重、单调版本/DB 校对与任务级并发锁；注意 `RedissonClient` 在无 Redis 测试态不可用 |
| **② `job-local` 安全执行与上下文透传** | 调度目标仅来自 `@LocalJob`（**非 `@AtengLocalJob`**）扫描的 Spring Bean 或编程式 `JobHandler`；`AsyncContext` + `ContextCopyingTaskDecorator` 透传 `MDC`/`User`/`Tenant`/数据源（**不透传 Sa-Token**）；`JobContext.bind` 已禁用 `activateDefaultTyping` 并做 JSR-303 校验 | `ScheduledJobTask` 直接信任 `params` 中的 `traceId`/`userId`/`tenantId`（且缺 `null` 判空）；`JobContext.log` 仅限行数（`500`）**不限单行长度**；`saveExecutionRecord` 同步写日志且**每次执行都同步全量清理过期日志** | Web 新增/编辑任务严禁引入任意类/方法反射 `invokeTarget`，必须采用强枚举或 Spring Bean 白名单；触发接口必须校验并覆写 `traceId`/`userId`/`tenantId`；DB 日志适配器须实现异步/批量与独立清理，避免在同步执行路径阻塞任务线程 |
| **③ `job-snail` 与官方 `1.10.0` 客户端** | `SnailJobEnvironmentPostProcessor` 在 `server` 为空或 `enabled=false` 时不注入 `snail-job.enabled=true`，可阻断官方 Netty/gRPC 启动；重传递依赖引入 `grpc-netty-shaded:1.76.0`、`protobuf-java:3.25.8`、`guava:33.3.0-jre`、`fory-core:0.13.0`、`zstd-jni` 等 | **`SnailJobProperties.server` 默认值为 `"127.0.0.1:17888"` 且 `enabled=true`**，导致仅不配 `server` 而不设 `enabled=false` 时出现“假激活”：`HealthIndicator` 报 `DOWN`、Logback 追加器误挂载；`namespace`/`token` 默认值与官方 `1.10.0` 不一致；停机存在 `ContextClosedEvent` 早于 `SmartLifecycle` 的销毁倒挂与线程泄漏 | `ateng-solid` 引入 `ateng-boot-job-snail` 时**必须强制同时显式配置 `ateng.boot.job.snail.enabled=false` 与 `snail-job.enabled=false`**；多节点 `server` 逗号配置当前会被底座截断为首节点，生产须依赖 VIP/Ingress；优雅排空与 `PreStop` 需在底座侧补齐优先级对齐 |
| **④ SnailJob Server `1.10.0` Web 控制台与集成** | OSS `vsj1.10.0` 登录为 `POST /auth/login`（SHA-256 口令校验，JWT 使用用户口令哈希作 HMAC256 密钥）；请求头强制校验 `SNAIL-JOB-AUTH` 与 `SNAIL-JOB-NAMESPACE-ID`；UI 构建写死 `VITE_BASE_URL=/snail-job`、`hash` 路由与 `/snail-job/assets/*` | **OSS `1.10.0` 零 SSO/OIDC/外部免登能力**（23 种 SSO 为商业 PRO 专有）；前端无 URL token 免登且无 `/auth/refreshToken` 后端接口；服务端不输出 `X-Frame-Options`（但 `ateng-solid` 网关/Web 默认加 `SAMEORIGIN`）；**上游 `vsj1.10.0` `OpenApiAuthenticationInterceptor` 因配置类实现接口错误未真正挂载** | **不推荐强行做统一 SSO 免登内嵌 `iframe`（方案①）或免登跳转（方案②）**；推荐**方案③（管理台轻封装客户端状态/OpenAPI 受控操作摘要 + RBAC 保护的独立外链跳转）**，并严禁将 SnailJob `/api/**` OpenAPI 或 `8080/snail-job` 暴露至公网 |
| **⑤ `ateng-solid` 双态装配与多租户接缝** | 可复用 `SolidExtensionDescriptor`、`ExtensionFlywayConventions`、`ExtensionMenuMatcher` 实现单体（`bootstrap`）与微服务（`cloud-system` + `cloud-gateway`）同源双装配及 `flyway_schema_history_ext_*` 自动免租户 | Cloud `cloud-system` 为多副本，若在各微服务挂载 `job-snail` 会与单端口 `17889` 产生同宿冲突；`ateng-solid` 尚无面向 `TenantProvider` / `TenantListProvider` 的桥接 Bean；Compose 严格不捆绑外部中间件 | `ext-job-local` 适合直接内建（依托 `B38` + DB 适配 + `TenantProvider` 桥接）；`ext-job-snail` 的 `namespace` **必须映射环境/应用域而非租户 ID**；SnailJob Server 在 `deploy/compose` 中只能作可选 `profile` 或外置依赖 |

---

## 1. `ateng-boot-job-local` 一手源码深度核查与 `B38` 输入边界

### 1.1 模块定位与依赖结构

- **源码坐标**：`ateng-boot/ateng-boot-job-local/pom.xml:L19-L97`
- **强依赖（轻量纯内存/Spring 原语）**：
  - `io.github.atengk:ateng-boot-core`（提供统一 `BusinessException`、`AsyncContext`、`TenantContextHolder`、`UserContextHolder`、`JsonUtil`、`ValidatorUtil`、`RetryUtil`）
  - `org.springframework.boot:spring-boot-starter`（`ThreadPoolTaskScheduler`、`Trigger`、`SmartLifecycle`）
  - `org.springframework.boot:spring-boot-starter-validation`
  - `org.slf4j:slf4j-api`
- **全可选扩展（`<optional>true</optional>`）**：
  - `org.springframework.boot:spring-boot-starter-data-redis`（`L40-L43`，**注意：未引入 Redisson，也不依赖 `ateng-boot-redis`**）
  - `org.springframework.boot:spring-boot-starter-actuator`（`L60-L63`）
  - `io.micrometer:micrometer-core`（`L66-L70`）
  - `io.github.atengk:ateng-boot-notification`（`L73-L77`）

### 1.2 `enabled` 开关默认值与显式置 `false` 退让安全性核查

1. **默认值高危提醒（默认开启）**：
   - `JobLocalProperties`（`ateng-boot/ateng-boot-job-local/src/main/java/io/github/atengk/boot/job/local/properties/JobLocalProperties.java:L25`）定义 `private boolean enabled = true;`。
   - `AtengJobLocalAutoConfiguration`（`ateng-boot/ateng-boot-job-local/src/main/java/io/github/atengk/boot/job/local/config/AtengJobLocalAutoConfiguration.java:L65`）类级别标注：
     ```java
     @ConditionalOnProperty(prefix = "ateng.boot.job.local", name = "enabled", havingValue = "true", matchIfMissing = true)
     ```
   - 影响：任何未配置 `ateng.boot.job.local.enabled` 的模块一旦在类路径引入 `ateng-boot-job-local`，将立即创建调度/执行两套线程池并扫描激活全部 `@LocalJob`。因此 **`ateng-solid` 扩展模块（或宿主 `application.yml`）必须在默认配置中显式关闭**。
2. **显式置 `ateng.boot.job.local.enabled=false` 时的彻底退让性（已核实完全安全）**：
   - 全部核心 Bean 与嵌套配置类（`localJobTaskScheduler`、`localJobWorkerExecutor`、`jobMetadataRepository`、`jobLogStorageProvider`、`RedisJobClusterLockAutoConfiguration`、`jobClusterLockProvider`、`tenantProvider`、`localJobRegistry`、`localJobTemplate`、`localJobAnnotationBeanPostProcessor`、`localJobLifecycleManager`、`LocalJobActuatorAutoConfiguration`、`LocalJobAlertAutoConfiguration`、`LocalJobMetricsAutoConfiguration`）均声明在 `AtengJobLocalAutoConfiguration` 内部（`AtengJobLocalAutoConfiguration.java:L66-L346`）。
   - `META-INF/spring/org.springframework.boot.autoconfigure.AutoConfiguration.imports` 仅注册该入口类；因此置 `false` 后**零线程池创建、零 `@LocalJob` 扫描、零定时线程与锁 Bean 注册**。
   - 唯一前提：业务侧与扩展模块内注入 `LocalJobTemplate` / `LocalJobRegistry` 时必须使用 `ObjectProvider` 或配合扩展总开关条件装配。

### 1.3 动态操作方法锚点与 `B38`（`LocalJobClusterSyncProvider` + 集群广播）设计边界

逐一核查 `LocalJobRegistry`（`ateng-boot/ateng-boot-job-local/src/main/java/io/github/atengk/boot/job/local/registry/LocalJobRegistry.java`）与 `DefaultLocalJobTemplate`（`ateng-boot/ateng-boot-job-local/src/main/java/io/github/atengk/boot/job/local/template/DefaultLocalJobTemplate.java`）的每一处动态变更点：

| 操作入口 | 方法精确锚点 | 本地内存与调度器变更 | 仓储持久化调用 | `B38` 是否广播 & 目标策略 |
| :--- | :--- | :--- | :--- | :--- |
| **暂停** | `LocalJobRegistry#pause`（`L335-L347`） | `cancelSchedule(task)` + `task.setStatus(JobStatus.PAUSED)` | `metadataRepository.updateStatus(jobName, PAUSED)` | **必须广播**（`PAUSE`）：全节点取消本地 `ScheduledFuture` 并设 `PAUSED` |
| **恢复** | `LocalJobRegistry#resume`（`L355-L372`） | 仅 `PAUSED` 时设 `RUNNING` + `scheduleTask(task)` | `metadataRepository.updateStatus(jobName, RUNNING)` | **必须广播**（`RESUME`）：全节点重注册 `Trigger` 到本机调度器 |
| **改 Cron** | `LocalJobRegistry#updateCron`（`L396-L412`）→ `applyScheduleUpdate`（`L464-L484`） | 校验 `new CronTrigger`，取消旧调度、修改 `definition` 与 `trigger`，若 `RUNNING` 则重调度 | `metadataRepository.updateCron(jobName, trimmedCron)` | **必须广播**（`UPDATE_CRON`）：携带 `cron` 字符串与版本戳 |
| **改 FixedRate** | `LocalJobRegistry#updateFixedRate`（`L421-L437`）→ `applyScheduleUpdate` | 校验正时长，构造 `PeriodicTrigger(fixedRate=true)` 并重调度 | `metadataRepository.updateFixedRate(jobName, newFixedRate)` | **必须广播**（`UPDATE_FIXED_RATE`）：携带毫秒时长 |
| **改 FixedDelay** | `LocalJobRegistry#updateFixedDelay`（`L446-L462`）→ `applyScheduleUpdate` | 校验正时长，构造 `PeriodicTrigger(fixedRate=false)` 并重调度 | `metadataRepository.updateFixedDelay(jobName, newFixedDelay)` | **必须广播**（`UPDATE_FIXED_DELAY`）：携带毫秒时长 |
| **移除注销** | `LocalJobRegistry#remove`（`L492-L504`） | `taskMap.remove(jobName)`、`cancelSchedule`、设 `STOPPED` | `metadataRepository.delete(jobName)` | **必须广播**（`REMOVE`）：注意静态 `@LocalJob` 重启后仍会被扫描重新注册 |
| **手动单次触发** | `LocalJobRegistry#trigger`（`L381-L387`） | 调用 `task.triggerOnce(params)` 在当前节点立即执行 | 无元数据变更（仅产生 `JobExecutionRecord`） | **严禁默认广播**：否则 N 副本同时重复执行单次触发（如需集群择一执行，应由上层走网关/单次 RPC 或锁选主） |
| **注册任务** | `LocalJobRegistry#register`（`L193-L247`）；`DefaultLocalJobTemplate#registerCron/FixedRate/FixedDelay`（`L94-L139`） | 初始化检查 `taskMap.containsKey`、读 DB 仲裁、写入 `taskMap` 并按需调度 | `findByJobName` + `save(definition)` | **不可直接广播 `JobHandler`/`Runnable`**：Lambda 与 Bean 引用不可跨 JVM 序列化；仅上层依托 DB 元数据+白名单 Handler 机制时，可由各节点监听并按 Handler 名重建任务 |

基于源码核查，`B38` 实现 `LocalJobClusterSyncProvider` + Redis 广播时必须遵守 **5 条硬设计边界**：

1. **广播回调必须走“纯本地态应用路径”（严禁回环与重复写库）**：
   - 若远端收到广播后直接调用 `LocalJobRegistry#pause` / `resume` / `updateCron` / `remove`，会引发两个严重故障：① 触发无限广播风暴；② 对同一共享 MySQL/PG 发起 N 倍并发写（尤其 `remove()` 会反复 `delete`，导致后续节点判定 `taskMap.remove == null` 或 DB 返回 `false`）。
   - 锚点建议：`LocalJobRegistry` 需将核心本地操作拆为 `applyLocalPause` / `applyLocalResume` / `applyLocalScheduleUpdate` / `applyLocalRemove`（仅变更本机 `taskMap` 与 `ScheduledFuture`，不调 `metadataRepository`、不发 `clusterSyncProvider.publish(...)`），仅供同步消费者回调使用。
2. **本节点自发消息去重（`sourceNodeId` 过滤）**：
   - 参照底座同类实现 `ateng-boot/ateng-boot-realtime/src/main/java/io/github/atengk/boot/realtime/cluster/RedissonRealtimeClusterBroadcaster.java:L347-L353`：每条广播消息携带实例启动期生成的唯一 `sourceNodeId`（如 UUID），监听侧在 `onMessage` 入口首行判断 `Objects.equals(nodeId, event.getSourceNodeId())` 并直接忽略自身回环消息。
3. **缺少任务级互斥锁导致的并发竞态缺口**：
   - 核查发现 `LocalJobRegistry.java:L335-L504` 中所有变更方法对 `taskMap` 仅依赖 `ConcurrentHashMap` 查找，**对同一个 `ScheduledJobTask` 的 `cancelSchedule`、`definition` 字段修改、`task.setStatus`、`task.setTrigger` 与 `scheduleTask` 之间完全无锁**。并发下（如 HTTP 请求改 Cron 与 `RTopic` 到达 `pause` 交错）可能出现已 `PAUSED` 任务仍被 `scheduleTask` 重新提交。
   - `B38` 落地时应在 `LocalJobRegistry` 为每个 `jobName`（或在 `ScheduledJobTask` 内部）增加独立调度变更 `ReentrantLock` 串行化本地状态迁移与持久化。
4. **Redis Pub/Sub（`RTopic` / `convertAndSend`）非持久化的乱序与丢消息兜底**：
   - `RTopic` 为即发即忘（Fire-and-Forget），若某节点处于重启窗口、网络抖动或刚发布的新调度任务在本地未扫描前收到同步消息，`RTopic` 会丢失或乱序覆盖。
   - **必须配对解决**：① 广播消息附带单调递增版本号或时间戳（`version` / `updatedAtEpochMs`），若仓储有更高版本状态则丢弃旧事件；② 节点消费到变更事件时可直接反查 `metadataRepository.findByJobName(jobName)` 作为最终状态真源（Read-Your-Writes 读库为准），同时兼顾 `startup` 阶段 `preferDatabaseConfig` 对齐。
5. **依赖选型冲突预警（`StringRedisTemplate` vs `RedissonClient`）**：
   - 当前 `ateng-boot-job-local/pom.xml:L38-L43` **仅可选依赖 `spring-boot-starter-data-redis`，不依赖 `Redisson`**（且 `ateng-boot/ateng-boot-job-local/CONTEXT.md` 明确记录了轻量锁刻意规避 Redisson 重依赖的设计取向）。
   - 若 `B38` 采用 `StringRedisTemplate#convertAndSend` + `RedisMessageListenerContainer` 实现集群广播，则无需为 `job-local` 新增 Redisson 依赖，与既有轻量架构一致；若选用 Redisson `RTopic`，则必须在 `AtengJobLocalAutoConfiguration` 中独立做 `@ConditionalOnClass(RedissonClient.class)` 隔离并保留默认 `NoopLocalJobClusterSyncProvider` 降级。

### 1.4 有/无 Redis 环境下的锁行为与隐性故障风险

1. **真实锁实现核查（无 Redisson）**：
   - `AtengJobLocalAutoConfiguration.java:L139-L173`：`RedisJobClusterLockAutoConfiguration` 检查 `@ConditionalOnClass(StringRedisTemplate.class)` 与 `@ConditionalOnBean(StringRedisTemplate.class)`，当 `ateng.boot.job.local.cluster-lock.enabled=true`（默认）且 `type != LOCAL`（默认 `AUTO`）时，装配 `RedisJobClusterLockProvider`；否则兜底装配单机内存实现 `LocalJobClusterLockProvider`。
   - `RedisJobClusterLockProvider`（`ateng-boot/ateng-boot-job-local/src/main/java/io/github/atengk/boot/job/local/lock/RedisJobClusterLockProvider.java:L38-L57, L99, L130, L201`）：完全基于 `StringRedisTemplate.opsForValue().setIfAbsent(redisKey, lockOwner, effectiveLease)`（`SET NX PX`）+ Lua 原子校验持有者释放（`UNLOCK_LUA_SCRIPT`）/ 续期收缩（`PEXPIRE_LUA_SCRIPT`）。
2. **`test` 离线环境（无 Redis）表现**：
   - `ateng-solid` 单测基线（`../../../ateng-solid-server/ateng-solid-bootstrap/src/main/resources/application-test.yml:L1-L6, L38-L39` 与 `cloud-system/src/main/resources/application-test.yml:L1-L6, L62-L63`）排除了 `RedisAutoConfiguration` 且置 `ateng.boot.redis.enabled=false`，容器内无 `StringRedisTemplate` Bean。此时自动平滑降级为 `LocalJobClusterLockProvider`，不会启动报错。
   - **缺口警告**：若在配置中人为设置 `ateng.boot.job.local.cluster-lock.type=REDIS`，`AtengJobLocalAutoConfiguration.java:L152` 仅判 `ClusterLockType.LOCAL`，当 `StringRedisTemplate` 缺失时仍会静默回退到 `LocalJobClusterLockProvider` 而不会按配置意图 Fail-Fast！
3. **Redis 瞬断静默吞错导致集群任务“全军跳过”（需重点关注）**：
   - `RedisJobClusterLockProvider.java:L108-L111`：当 Redis 超时或不可达抛出异常时，`tryLock` 捕获 `Exception` 仅打印 `log.error` 并返回 `JobLockHandle.failed(rawJobName)`。
   - `ScheduledJobTask.java:L407-L416` 无法区分“锁正被其他节点持有”与“Redis 连接故障”，统一视作锁被占用而记录 `SKIPPED_CLUSTER_LOCKED` 并返回 `success(true)`——Redis 短暂波动期间整个集群所有节点都会跳过定时任务且不触发失败告警。

### 1.5 数据库持久化适配器契约与 `preferDatabaseConfig` 时序边界

上层通过实现以下两个 SPI Bean 即可自动覆盖默认内存实现（`AtengJobLocalAutoConfiguration.java:L118-L134` 均有 `@ConditionalOnMissingBean`）：

1. **`JobMetadataRepository` 契约**（`ateng-boot/ateng-boot-job-local/src/main/java/io/github/atengk/boot/job/local/storage/JobMetadataRepository.java:L19-L89`）：
   - 方法清单：
     - `void save(JobDefinition definition)`
     - `Optional<JobDefinition> findByJobName(String jobName)`
     - `boolean updateStatus(String jobName, JobStatus status)`
     - `boolean updateCron(String jobName, String newCron)`
     - `default boolean updateFixedRate(String jobName, Duration newFixedRate)`
     - `default boolean updateFixedDelay(String jobName, Duration newFixedDelay)`
     - `List<JobDefinition> findAll()`
     - `boolean delete(String jobName)`
   - **并发与事务注意**：`LocalJobRegistry#register`（`L193-L230`）在应用启动时由单线程或 `BeanPostProcessor` 注册（先查 `findByJobName` 再调用 `save`）；运行期 `pause`/`resume`/`applyScheduleUpdate`/`remove` 均可能在 Web 管理员并发操作下直接触发。DB 适配器应做好幂等 `UPSERT`（按唯一键 `job_name`）以及与 MyBatis-Plus 行级多租户的隔离（见第 5 节）。
2. **`JobLogStorageProvider` 契约**（`ateng-boot/ateng-boot-job-local/src/main/java/io/github/atengk/boot/job/local/storage/JobLogStorageProvider.java:L18-L55`）：
   - 方法清单：
     - `void saveLog(JobExecutionRecord record)`
     - `List<JobExecutionRecord> listLogs(String jobName, int limit)`
     - `int cleanExpiredLogs(Instant expireBefore)`（提供 `default int cleanExpiredLogs(Duration retentionDuration)`）
   - **高频写放大警告**：`ScheduledJobTask#saveExecutionRecord`（`L1157-L1187`）在任务线程上**同步**依次调用 `logStorageProvider.saveLog(record)` 与 `logStorageProvider.cleanExpiredLogs(logRetention)`；且 `DISCARDED`（`L330`）和 `SKIPPED_CLUSTER_LOCKED`（`L412`）都会写入执行记录。一旦接入数据库仓储，**高频（秒级）多副本任务每次抢锁失败都会对数据库产生一次 `INSERT` + 一次全表范围 `DELETE WHERE fire_time < ?`**，极易引发数据库行锁与连接池耗尽。
   - **落地要求**：DB 版 `JobLogStorageProvider` 内部必须采用受管异步/批量缓冲队列落库（并过滤或抽样降级 `SKIPPED_CLUSTER_LOCKED` 空记录），且将 `cleanExpiredLogs` 从 `saveLog` 旁剥离为低频定时清理（如限流间隔或独立任务），避免单次调度链放大为库级扫描。
3. **`preferDatabaseConfig` 启动仲裁时序与字段覆盖缺口**：
   - 时序：`LocalJobAnnotationBeanPostProcessor`（`postProcessAfterInitialization` 收集 `@LocalJob`，若 `LocalJobRegistry` 尚未就绪则入 `pendingRegistrations`，在 `afterSingletonsInstantiated` 刷新注册，见 `LocalJobAnnotationBeanPostProcessor.java:L47-L118`）→ `LocalJobRegistry#register` 读取 `metadataRepository.findByJobName(jobName)`（`L204-L230`）→ `LocalJobLifecycleManager#start`（`SmartLifecycle` phase = `Integer.MAX_VALUE - 100`，在容器就绪末尾调用 `registry.startAll()`，见 `LocalJobLifecycleManager.java:L29, L56-L63`）。
   - **字段仲裁缺口（核实源码 `LocalJobRegistry.java:L207-L229`）**：
     - 当 `preferDatabaseConfig = true`（默认）且数据库已有该任务时，代码 **仅覆盖 5 项调度与启停字段**：`status`/`enabled`、`triggerType`、`cron`、`fixedRate`、`fixedDelay`；
     - **以下字段完全被代码注解强行覆盖回去**：`strategy`、`timeout`、`maxRetries`、`retryInterval`、`clusterLock`、`clusterLockLeaseTime`、`clusterLockMinHoldTime`、`description`、`fallbackMethod`、`tenantMode`、`tenantConcurrency`、`initialDelay`，随后立即调用 `metadataRepository.save(definition)`（`L229`）刷回数据库！
     - 若上层管理后台允许在线修改任务描述、超时时间、并发策略或集群锁开关，**`job-local` 重启时注解会静默覆写数据库中的这些配置**，上层适配器在 `save()` 时或底座 `register()` 时须明确“受管只读元数据 vs 可在线变更字段”边界。

---

## 2. `ateng-boot-job-local` 安全执行模型与上下文透传

### 2.1 执行目标定位机制与 RCE 防线

1. **注解名称勘误**：
   - 一手源码核实不存在 `@AtengLocalJob`，声明式注解全限定名为 `io.github.atengk.boot.job.local.annotation.LocalJob`（`ateng-boot/ateng-boot-job-local/src/main/java/io/github/atengk/boot/job/local/annotation/LocalJob.java:L24`）。
2. **执行目标定位路径（全静态 Spring 容器发现，无任意类加载）**：
   - **注解任务**：`LocalJobAnnotationBeanPostProcessor#postProcessAfterInitialization`（`L47-L84`）遍历 Spring 受管 Bean 方法，构造 `MethodInvokingJobHandler(bean, method)`（`ateng-boot/ateng-boot-job-local/src/main/java/io/github/atengk/boot/job/local/handler/MethodInvokingJobHandler.java:L33-L112`），支持 `()`、`(JobContext)`、`(DTO)`、`(DTO, JobContext)` / `(JobContext, DTO)` 四种签名，并在 `execute()` 中通过 `context.bind(dtoType)` 绑定参数。
   - **超时降级反射**：`LocalJobTimeoutFallbackSupport`（`ateng-boot/ateng-boot-job-local/src/main/java/io/github/atengk/boot/job/local/registry/LocalJobTimeoutFallbackSupport.java:L44-L102`）仅在同一目标 `targetBean` 的方法表上匹配同名 `fallbackMethod`，不跨类扫描。
   - **编程式任务**：`LocalJobTemplate#register(JobDefinition, JobHandler)` 或 `registerCron/FixedRate/FixedDelay(..., Runnable)`（`DefaultLocalJobTemplate.java:L87-L146`）。
   - **核实结果**：`ateng-boot-job-local` 自身**不存在** `Class.forName`、OGNL/SpEL 任意方法调用字符串（如 `invokeTarget`）；`JobDefinition`（`JobDefinition.java:L24-L127`）也不存储任何类名或 Bean 名字段。
3. **上层动态注册安全边界（RCE 预防）**：
   - 当 `ateng-solid` 实现管理后台“新增/编辑本地任务”时，**严禁借鉴传统若依模式在表结构中设计自由文本 `invoke_target` 并经反射或 `SpringUtil.getBean(...)` + `Method.invoke` 解析调用**——一旦后台权限失守或接口越权，可直接演变出任意 Spring Bean 危险方法执行漏洞（RCE）。
   - **强制白名单防线**：动态注册仅允许从后端静态预置的 **受管 `JobHandler` SPI 处理器目录（或带白名单校验的 Bean 标识枚举）** 下拉选择 `handlerCode`，服务端按固定映射查表获取 `JobHandler` 实例后调用 `LocalJobTemplate#register`。
4. **Actuator `/actuator/localjobs` 旁路风控**：
   - `LocalJobEndpoint`（`ateng-boot/ateng-boot-job-local/src/main/java/io/github/atengk/boot/job/local/actuator/LocalJobEndpoint.java:L28-L169`）暴露 `@WriteOperation`（`trigger` / `pause` / `resume`）且未标注 `@SaCheck*`。生产环境必须依赖 `ateng-solid` 的管理端口隔离（`management.server.address: 127.0.0.1`、`stealth-mode: true`、`whitelisted-endpoints` 不含 `localjobs`）守牢防线。

### 2.2 上下文透传全景核查（`ContextCopyingTaskDecorator` & `AsyncContext`）

1. **真实透传维度**：
   - `AtengJobLocalAutoConfiguration.java:L106` 为 `localJobWorkerExecutor` 挂载 `new ContextCopyingTaskDecorator()`，同时 `ScheduledJobTask.java:L746, L951` 在投递租户并发任务与 Worker 任务前显式调用 `AsyncContext.wrap(...)`。
   - `ContextCopyingTaskDecorator.java:L20-L23` 直接委托 `AsyncContext.wrap(runnable)`；`AsyncContext.ContextSnapshot`（`ateng-boot/ateng-boot-core/src/main/java/io/github/atengk/boot/core/context/AsyncContext.java:L181-L304`）捕获并恢复以下维度：
     1. **SLF4J `MDC`**（`MDC.getCopyOfContextMap()`，包含 `traceId` 等）；
     2. **`UserContextHolder`**（`UserSnapshot`）；
     3. **`TenantContextHolder`**（`TenantSnapshot`，同时保留租户调用栈与重入忽略深度 `ignoreDepth`，见 `TenantContextHolder.java:L274-L346`）；
     4. **`AsyncContextSnapshotProvider` SPI 扩展列表**（如 `ateng-boot-datasource` 的 `DataSourceAsyncContextSnapshotProvider` 维护动态数据源键）。
   - **显式未透传维度**：**不会透传 Sa-Token Web 会话上下文（`SaTokenContext` / `SaHolder`）**；若任务体内部调用依赖当前 HTTP 请求的 `StpUtil` / `LoginHelper`（且当前线程未设置 `UserContextHolder`），在定时后台线程会因非 Web 上下文失败。而在手动 HTTP 触发路径下，由于 `AsyncContext` 捕获前父线程已存在登录态，`UserContextHolder` 会正确捕获操作人并在子线程内生效。
2. **双层包装与清理防污染安全性**：
   - `AsyncContext.wrap`（`L112-L126, L136-L149`）通过 `WrappedRunnable` / `WrappedCallable` 标记接口实现**幂等防重**，外层 `AsyncContext.wrap` 遇 `ContextCopyingTaskDecorator` 时直接透传不重复抓取；
   - `AsyncContext.ContextSnapshot#installSnapshot`（`L266-L284`）采用三层嵌套 `try-finally` 对称还原原始现场；
   - `ScheduledJobTask#executeInternal`（`L293-L296, L370-L383`）在调度线程入口也捕获并在 `finally` 完整恢复 `MDC("traceId")`、`UserContextHolder` 和 `TenantContextHolder.restore(previousTenant)`；
   - `ScheduledJobTask#executeDirectlyWithWatchdog`（`L918-L921`）在看门狗超时中断后额外调用 `Thread.interrupted()` 清除遗留中断标识位，防止污染复用的池化线程。

### 2.3 任务日志、`logStorageProvider` 契约与 `params` 注入边界

1. **`JobContext.log` 内存截断盲区**：
   - `JobContext.log(String)`（`ateng-boot/ateng-boot-job-local/src/main/java/io/github/atengk/boot/job/local/model/JobContext.java:L118-L137`）使用 `ReentrantLock` 保护，限制每次执行最大收集行数 `maxLogLinesPerExecution`（默认 `500` 行，超出后追加第 `501` 行 `[LOG_TRUNCATED]` 标记）。
   - **缺口**：仅限制行数，**对单行日志字符串的字符/字节长度无任何截断上限**。若业务代码单行打印超大 JSON/异常报文，仍可突破日志单行内存防线并在 DB 落库时触发 `TEXT`/`VARCHAR` 超长报错。
2. **`params` 绑定反序列化安全与上下文欺骗高危边界**：
   - **反序列化防线完备**：`JobContext.bind(Class<T>)`（`JobContext.java:L147-L202`）底层调用 `JsonUtil`（`ateng-boot/ateng-boot-core/src/main/java/io/github/atengk/boot/core/util/JsonUtil.java:L139` 显式关闭 `DefaultTyping`，杜绝 Jackson 多态反序列化 gadget），并强制触发 `ValidatorUtil.validate(instance)` JSR-303 校验。
   - **隐蔽漏洞：无校验信任 `params` 覆写三维上下文**（`ScheduledJobTask.java:L300-L318`）：
     ```java
     if (params != null && params.containsKey("traceId")) {
         traceId = String.valueOf(params.get("traceId"));
     }
     ...
     if (params != null && params.containsKey("userId")) {
         UserContextHolder.set(String.valueOf(params.get("userId")));
     }
     ...
     if (definition.getTenantMode() == JobTenantMode.IGNORE) {
         TenantContextHolder.setIgnoreTenant(true);
     } else if (params != null && params.containsKey("tenantId") && params.get("tenantId") != null) {
         TenantContextHolder.setTenantId(String.valueOf(params.get("tenantId")));
     }
     ```
     这里存在 **2 项风险**：
     1. **`null` 值强转 `"null"`**：`traceId` 与 `userId` 未判 `params.get(...) != null`，若请求 JSON 携带 `{"userId": null}`，则操作人会被设为字符串 `"null"`；
     2. **越权上下文伪造**：若管理台触发任务接口直接透传前端传入的 `params` Map，普通租户操作员只需提交 `{"tenantId": "2", "userId": "1"}` 即可在 `JobTenantMode.PARAM` 任务中**伪造操作人并跨租户越权读写其他租户数据**！管理台触发接口必须过滤或强制服务端覆写 `traceId`、`userId` 与 `tenantId`。

---

## 3. `ateng-boot-job-snail` 与官方 `snail-job-client:1.10.0` 一手源码核查

### 3.1 依赖重量核查（`mvn dependency:tree` 实测）

基于 `ateng-boot/ateng-boot-job-snail/pom.xml:L26-L38` 强引入 `com.aizuda:snail-job-client-starter:1.10.0`、`snail-job-client-job-core:1.10.0`、`snail-job-client-retry-core:1.10.0`，经 `mvn dependency:tree` 实测拉入显著体量的重型传递依赖，明显区别于轻量的 `job-local`：

- **gRPC 与 Netty 全套原生传输栈**：`io.grpc:grpc-netty-shaded:1.76.0`、`grpc-protobuf:1.76.0`、`grpc-stub:1.76.0`、`grpc-api:1.76.0`、`grpc-core:1.76.0`、`grpc-util:1.76.0`、`com.google.protobuf:protobuf-java:3.25.8`、`com.google.api.grpc:proto-google-common-protos:2.62.0`
- **序列化与压缩**：`org.apache.fory:fory-core:0.13.0`、`com.github.luben:zstd-jni:1.5.7-6`（含本地 JNI 动态库）
- **通用工具与通信**：`com.google.guava:guava:33.3.0-jre`、`com.github.rholder:guava-retrying:2.0.0`、`cn.hutool:hutool-core:5.8.40`、`hutool-http:5.8.40`、`jakarta.mail` / `org.eclipse.angus:angus-mail`

### 3.2 环境后置桥接、自动装配与客户端退让真相

1. **`SnailJobEnvironmentPostProcessor` 桥接机制**（`ateng-boot/ateng-boot-job-snail/src/main/java/io/github/atengk/boot/job/snail/env/SnailJobEnvironmentPostProcessor.java:L27-L131`）：
   - 执行顺序 `Ordered.LOWEST_PRECEDENCE - 10`（保证读到 `application*.yml` 最终属性）；
   - 读取 `Environment` 中 `ateng.boot.job.snail.enabled`（默认 `true`，`L52`）及 `ateng.boot.job.snail.server`（`L57`，**注意此时 `Environment` 不读 Java 类字段默认值**！）；
   - 当 `enabled == false` 或配置中未显式给出非空 `ateng.boot.job.snail.server` 时直接 `return`，不写入 `snail-job.enabled=true`；反之，则以 `addLast`（最低优先级 `MapPropertySource("atengSnailJobDefaults")`）注入 `snail-job.enabled=true`、`snail-job.server.host/port`、`group`、`namespace`、`token`、`port`、`openapi.*`。
2. **官方 `snail-job-client:1.10.0` 启动/连接门禁**（Local Maven `-sources.jar` 一手源码核查）：
   - `SnailJobClientJobCoreAutoConfiguration`（`com.aizuda:snail-job-client-job-core:1.10.0`:L20）与 `SnailJobClientRetryCoreAutoConfiguration`（`com.aizuda:snail-job-client-retry-core:1.10.0`:L20）均通过 `@ConditionalOnProperty(prefix = "snail-job", name = "enabled", havingValue = "true")`（`matchIfMissing = false`）控制官方客户端装配；
   - 只要业务代码**未使用 `@EnableSnailJob`**（`SnailJobClientsRegistrar:L53` 会强制触发配置/注册逻辑）且 `snail-job.enabled` 不为 `true`，官方 `SnailJobStartListener`、`SnailGrpcServer`、`SnailJobGrpcClient` 与 `ClientRegister` **绝不会加载或发起任何 gRPC/TCP 连接**。
3. **高危陷阱：`ateng-boot-job-snail` 未设 `enabled=false` 且未配 `server` 时的“假激活”分裂状态**：
   - `SnailJobProperties`（**注：类名是 `SnailJobProperties`，不是 `JobSnailProperties`**，`ateng-boot/ateng-boot-job-snail/src/main/java/io/github/atengk/boot/job/snail/properties/SnailJobProperties.java:L22-L48`）将 Java 字段 `enabled` 默认设为 `true`（`L27`）、`server` 默认硬编码为 `"127.0.0.1:17888"`（`L32`）！
   - 同时 `AtengSnailJobAutoConfiguration`（`ateng-boot/ateng-boot-job-snail/src/main/java/io/github/atengk/boot/job/snail/autoconfigure/AtengSnailJobAutoConfiguration.java:L86`）的门控条件为 `@ConditionalOnProperty(prefix = "ateng.boot.job.snail", name = "enabled", havingValue = "true", matchIfMissing = true)`。
   - **由此触发严重分裂后果**（当开发者引入 Starter 但既未写 `server` 也未写 `enabled: false` 时）：
     - `SnailJobEnvironmentPostProcessor` 看 `Environment` 无 `server` → **官方客户端未启用**；
     - 但 `AtengSnailJobAutoConfiguration` 看到 `matchIfMissing = true` → **ateng 包装层全量激活**！
     - `snailJobPropertiesBridge`（`AtengSnailJobAutoConfiguration.java:L110-L126`）读到 `properties.getServer()` 为非空默认值 `"127.0.0.1:17888"`，**错误绕过 L110 旁路分支**并返回 `serverConfigured = true`；
     - `SnailJobHealthIndicator`（`ateng-boot/ateng-boot-job-snail/src/main/java/io/github/atengk/boot/job/snail/actuator/SnailJobHealthIndicator.java:L76-L110`）用默认 `"127.0.0.1:17888"` 发起 Socket 探测失败，**直接向 `/actuator/health` 报告 `Health.down()`，导致 K8s Readiness / 容器健康检查雪崩**！
     - `SnailJobLogbackAppenderRegistrar`（`AtengSnailJobAutoConfiguration.java:L270-L273`）仍在 Logback `ROOT` Logger 挂载 `SNAIL_JOB_LOGBACK_APPENDER`；
     - 调用 `SnailJobAdminTemplate` 构造默认客户端代理时因官方 `SnailJobProperties` Bean 缺失或连接未初始化导致运行时 `NullPointerException` / 调用报错（`HttpClientInvokeHandler:L87`）。
   - **结论**：显式配置 `ateng.boot.job.snail.enabled=false` 可安全退让所有包装 Bean 与后台连接；但**绝对不能依赖“留空 `server` 自动旁路”**，且强烈建议向上游底座反馈将 `SnailJobProperties.server` 默认改为空字符串 `""`。

### 3.3 `namespace`/`token` 默认值失配、多节点解析截断与停机生命周期缺陷

1. **默认值与 SnailJob Server `1.10.0` 官方默认种子不对齐**：
   - 官方 `SystemConstants`（`com.aizuda:snail-job-common-core:1.10.0`:L240, L245 及 `doc/sql/snail_job_mysql.sql:L22-L23`）定义默认空间与令牌为：`DEFAULT_NAMESPACE = "764d604ec6fc45f68cd92514c40e9e1a"`、`DEFAULT_TOKEN = "SJ_Wyz3dmsdbDOkDujOTSSoBjGQP1BMsVnj"`。
   - 而 `SnailJobProperties.java:L42, L47` 默认为 `namespace = "default"`、`token = "default_token"`，且 `AtengSnailJobAutoConfiguration#syncNativeProperties`（`L547-L552`）无条件将其同步覆盖原生配置，开箱不改配置直接对接默认服务端会鉴权失败。
2. **多服务端节点地址被静默截断**：
   - `SnailJobEnvironmentPostProcessor.java:L70` 与 `AtengSnailJobAutoConfiguration.java:L526` 均对逗号分隔的 `server` 列表只取 `split(",")[0]` 首节点并丢弃其余节点（`SnailJobHealthIndicator` 会探测所有节点，但 gRPC 与 OpenAPI 请求只会连接首节点），生产集群高可用必须依靠负载均衡/VIP/Service DNS。
3. **优雅排空顺序倒挂与非守护线程泄漏（且无 `PreStop` 集成）**：
   - 全模块源码确认**不存在任何 `PreStop` Hook 集成**。
   - `GracefulDrainStateMachine`（`ateng-boot/ateng-boot-job-snail/src/main/java/io/github/atengk/boot/job/snail/drain/GracefulDrainStateMachine.java:L33, L140-L187`）实现 `SmartLifecycle` 且 `getPhase() = Integer.MAX_VALUE`。
   - 核查 Spring Framework `AbstractApplicationContext#doClose()`（`L1139-L1148`）：容器销毁时**先发布 `ContextClosedEvent`，后调用 `lifecycleProcessor.onClose()`**。
   - 官方 `SnailJobCloseListener`（`com.aizuda:snail-job-client-common:1.10.0`:L26-L36）监听 `ContextClosedEvent` 立即调用 `SnailGrpcServer.close()`（`server.shutdownNow()`）与 `SnailJobGrpcClient.close()`（`channel.shutdownNow()`），早于 `GracefulDrainStateMachine.stop()` 执行排空！且官方 `ClientRegister.close()`（`ClientRegister.java:L63`）为空实现、`SnailJobGrpcClient.close()` 未关闭 `SCHEDULE_EXECUTOR`（`sj-client-check`），导致客户端停机残留 `sj-client-register` / `sj-client-check` 线程。

### 3.4 租户桥接、`@AtengSnailJob`/`@AtengSnailRetry` 与 `SnailJobAdminTemplate` 核查

1. **`TenantListProvider` 桥接与四维上下文透传**：
   - `TenantListProvider`（`ateng-boot/ateng-boot-job-snail/src/main/java/io/github/atengk/boot/job/snail/tenant/TenantListProvider.java:L15-L23`）为 `@FunctionalInterface`，提供 `List<String> getTenantIds()`，供 `TenantJobTemplate`（`TenantJobTemplate.java:L348-L351`）在 `JobTenantMode.ITERATE` 下并发轮询租户。
   - `SnailJobContextAspect`（`ateng-boot/ateng-boot-job-snail/src/main/java/io/github/atengk/boot/job/snail/aspect/SnailJobContextAspect.java:L311-L448, L562-L607`）拦截 `@JobExecutor` / `@AtengSnailJob`，围绕 `MDC(traceId/taskName)`、`UserContextHolder`、`TenantContextHolder` 做进入注入与 `finally` 还原，并在 `maxPayloadSize` 超限检验、看门狗硬超时（`defaultJobTimeout` 默认 `1h`、`watchdogGracePeriod` 默认 `2s`）及 `SnailJobRuntimeGovernor` 节点级暂停治理后返回。**注意：同 `ScheduledJobTask` 类似，`extractTraceId` / `extractUserId` / `extractTenantId`（`L838-L933`）在 `PARAM` 模式下直接信任任务入参 JSON 字段**。
2. **`@AtengSnailRetry` 与跨时间上下文保真**：
   - `AtengSnailRetry`（`ateng-boot/ateng-boot-job-snail/src/main/java/io/github/atengk/boot/job/snail/annotation/AtengSnailRetry.java:L40-L108`）配合 `AtengSnailRetryScanner`、`AtengSnailRetryInterceptor` 与 `SnailRetryContextAspect`（`SnailRetryContextAspect.java:L54-L120`）自动捕获并持久化（Redis `RedisSnailRetryContextStore` 或有界内存 `InMemorySnailRetryContextStore`）四维现场快照（默认 TTL `24h`），使远程异机延迟重试时能还原租户/用户/`traceId` 避免查错租户或丢失隔离。
3. **`SnailJobAdminTemplate` 覆盖边界**（`ateng-boot/ateng-boot-job-snail/src/main/java/io/github/atengk/boot/job/snail/template/SnailJobAdminTemplate.java:L49-L991`）：
   - 仅封装官方 `JobOpenApiClientV2` 与 `RetryOpenApiClientV2`，提供基于数字 ID 与 `BizId` 的 Job / Workflow / Retry 增改查删、手动触发与状态启停，并在 Core 受管线程池下带超时重试封装；
   - **未封装** SnailJob 控制台页面接口（执行器在线节点列表、分片/任务日志实时流、命名空间 CRUD、用户权限、系统配置、大盘统计均不可通过该 Template 获取）；
   - `SnailJobEndpoint`（`/actuator/snailjobs`，`SnailJobEndpoint.java:L195-L318`）提供脱机手动反射执行本地 `@JobExecutor` / `@AtengSnailJob` 方法的能力，且未标注 `@SaCheck*`，依赖 Actuator 管理端隔离。

---

## 4. SnailJob Server `1.10.0` 官方 Web 控制台与鉴权协议专项调研

本节全部事实基于 `aizuda/snail-job` GitHub 官方仓库 Tag `vsj1.10.0` 源码与 `opensnail.com` 官方文档直接核查。

### 4.1 Web 控制台登录接口、JWT 协议与权限校验

1. **登录接口与加密校验**：
   - Controller：`SystemUserController#login`（`https://github.com/aizuda/snail-job/blob/vsj1.10.0/snail-job-server-interface/snail-job-server-web/src/main/java/com/aizuda/snailjob/server/web/controller/SystemUserController.java#L34-L37`）暴露 **`POST /auth/login`**（受 `context-path` 影响完整路径为 `/snail-job/auth/login`），接收 JSON `{username, password}`。
   - **不存在 `GET /login` 或表单重定向登录接口**（仅存在无鉴权信息端点 `GET /system/version`，见 `SystemInfoController.java#L20-L23`）。
   - 口令校验：`SystemUserServiceImpl#validateUserPassword`（`https://github.com/aizuda/snail-job/blob/vsj1.10.0/snail-job-server-interface/snail-job-server-web/src/main/java/com/aizuda/snailjob/server/web/service/impl/SystemUserServiceImpl.java#L56-L64`）对明文密码做 `SecureUtil.sha256(password)` 比对 `sj_system_user.password`。
   - SQL 默认种子（`https://github.com/aizuda/snail-job/blob/vsj1.10.0/doc/sql/snail_job_mysql.sql#L22-L23` 与 `L274-L275`）：内置 `admin` 用户密码哈希 `465c194afb65670f38322df087f0a9bb225cc257e43eb4ac5a0c98ef5b3173ac`（即 `admin` 的 SHA-256），默认命名空间 ID `764d604ec6fc45f68cd92514c40e9e1a`。
2. **JWT Token 签发与验签**：
   - `SystemUserServiceImpl#getToken`（`L327-L332`）：使用 `com.auth0:java-jwt`，过期时间 `EXPIRE_TIME = 3600 * 24 * 1000`（24 小时），`Audience` 写入用户对象 JSON，**HMAC256 签名密钥直接复用 `systemUser.getPassword()`（该用户的 SHA-256 密码哈希）**！
   - 鉴权拦截器：`AuthenticationInterceptor#preHandle`（`https://github.com/aizuda/snail-job/blob/vsj1.10.0/snail-job-server-interface/snail-job-server-web/src/main/java/com/aizuda/snailjob/server/web/interceptor/AuthenticationInterceptor.java#L44-L135`）拦截所有标注 `@LoginRequired` 的接口，强制校验：
     - 请求头 `SNAIL-JOB-AUTH`（JWT Token）
     - 请求头 `SNAIL-JOB-NAMESPACE-ID`（命名空间唯一 ID，必须存在 DB `sj_namespace` 表中；普通 `RoleEnum.USER` 用户还校验 `sj_system_user_permission` 表授权的 `groupNames`）
   - 若直接调用静态签发伪造 Token，外部系统必须掌握目标用户在 SnailJob 数据库中的 SHA-256 密码哈希，安全耦合极高。

### 4.2 SSO / OIDC / 外部 Token 免登支持真相

- **开源版（OSS `vsj1.10.0`）实证结论**：
  - 全量检索 `snail-job-server-web`、`snail-job-server-openapi`、`snail-job-server-ui`（含已构建前端 Bundle `index-DrjO7DLg.js`）：**完全不存在任何 OAuth2、OIDC、SAML、CAS、Sa-Token SSO 或 URL 参数免登后端控制器与前端逻辑**。
  - 虽前端 SoybeanAdmin 框架残留 `kQ(e)` 调用 `/auth/refreshToken` 的模板函数与 `"8888,8889"` / `"9999,9998,3333"` 状态码拦截，但后端 `SystemUserController.java` 中**并未实现 `/auth/refreshToken`**。
- **官方商业版对比（来自 `opensnail.com` 官方文档检索）**：
  - SnailJob 官方文档明确标注“支持 23 种类型 SSO 单点登录（如 OAuth2/OIDC、RuoYi-Vue-Plus 等）”属于 **SnailJob PRO 企业版专有特性**，非 Apache-2.0 开源版内置能力。

### 4.3 前端 SPA 静态资源路径与反向代理子路径兼容性

1. **官方默认子路径打包特征**：
   - 服务端默认配置：`snail-job-server-starter/src/main/resources/application.yml:L1-L4` 与 `L57-L59` 设置 `server.port: 8080`、`server.servlet.context-path: /snail-job`、`spring.web.resources.static-locations: classpath:admin/`。
   - 构建产物 `snail-job-server-ui/src/main/resources/admin/index.html:L6, L10-L11`：
     - `<link rel="icon" href="/snail-job/favicon.svg" />`
     - `<script type="module" crossorigin src="/snail-job/assets/index-DrjO7DLg.js"></script>`
     - `<link rel="stylesheet" crossorigin href="/snail-job/assets/index-FEg4F2qd.css">`
   - JS Bundle（`index-DrjO7DLg.js`）中静态固化常量：
     - `VITE_SERVICE_BASE_URL: "/snail-job"`
     - `VITE_BASE_URL: "/snail-job"`
     - `VITE_ROUTER_HISTORY_MODE: "hash"`
     - `VITE_ICONIFY_URL: "/snail-job/iconify"`
2. **反代部署影响**：
   - 若将反代前缀设为 **`/snail-job/` 且不剥离前缀直接透传至 `http://snailjob-server:8080/snail-job/`**，预编译的 HTML、Iconify、API 请求路径与服务端 `context-path` 天然精确匹配，**开箱可运行**；
   - 若需挂载至任意其他子路径（如 `/ext/snail-job/` 或根路径 `/`），因为官方 UI 构建产物写死了 `/snail-job` 前缀，**必须从 `snail-job-admin` 源码仓库重新修改 `.env` 并重打前端包**（或依赖易脆的 Nginx `sub_filter` 全文替换，不推荐）。

### 4.4 服务端安全响应头（`X-Frame-Options` / `CSP`）与 CORS

1. **`X-Frame-Options` / `CSP`（服务端源码核查）**：
   - `snail-job-server-web/pom.xml:L34-L45` 未引入 `spring-boot-starter-security`，服务端全代码仓库亦无添加 `X-Frame-Options` 或 `Content-Security-Policy` 响应头的过滤器。
   - **宿主冲突点**：虽然 SnailJob 自身未加拦截头，但 `ateng-solid` 自身前端容器 Nginx（若配了安全头）以及后端网关/单体端均默认输出 `frame-options: SAMEORIGIN`（`../../../ateng-solid-server/ateng-solid-bootstrap/src/main/resources/application.yml:L141` 与 `cloud-gateway/src/main/resources/application.yml:L137`）。因此若跨端口/跨子域嵌套 `iframe` 会被浏览器的同源策略或前置反代安全头阻断；仅同源反代路径 `/snail-job/` 下 `SAMEORIGIN` 允许同源嵌入。
2. **CORS 配置缺陷（源码缺陷实证）**：
   - `CORSInterceptor.java:L18-L20`（`https://github.com/aizuda/snail-job/blob/vsj1.10.0/snail-job-server-interface/snail-job-server-web/src/main/java/com/aizuda/snailjob/server/web/interceptor/CORSInterceptor.java#L18-L20`）硬编码：`Access-Control-Allow-Origin: *`，`Access-Control-Allow-Headers: X-Requested-With,content-type,token,snail-job-auth` —— **漏列了实际必传的 `snail-job-namespace-id` 头**，且在 `SnailJobWebMvcConfigurerAdapter.java:L30-L32` 中排在 `authenticationInterceptor` **之后**注册（浏览器独立跨源前端访问会触发 Preflight 拦截）。

### 4.5 OpenAPI REST 接口与鉴权隐患（`vsj1.10.0` 实证发现）

- **OpenAPI 覆盖面**（`snail-job-server-interface/snail-job-server-openapi`）：包含 `JobApi`、 `JobBatchApi`、`RetryApi`、`WorkflowApi`、`WorkflowBatchApi` 5 组 Controller，覆盖任务/工作流的增删改查、存在校验、手工触发、启停、`JobBatch`/`WorkflowBatch` 详情查询及重试状态更新/触发（路径前缀 `/api/job/*`、`/api/job-batch/*`、`/api/workflow/*`、`/api/workflow-batch/*`、`/api/retry/*`）。**不含系统信息、命名空间管理、Group 管理、在线执行器查询或实时日志拉取 API**。
- **鉴权协议与重大上游源码缺陷**：
  - `OpenApiAuthenticationInterceptor.java:L24-L40`（`https://github.com/aizuda/snail-job/blob/vsj1.10.0/snail-job-server-interface/snail-job-server-openapi/src/main/java/com/aizuda/snailjob/server/openapi/interceptor/OpenApiAuthenticationInterceptor.java#L24-L40`）设计通过请求头 `namespace`、`group-name`、`token`（`HeadersEnum`）与内存 `CacheToken` 校验客户端组令牌；
  - **但在 `vsj1.10.0` 源码中，`SnailJobWebMvcOpenApiConfigurerAdapter.java:L14-L15` 错误地实现了 `HandlerInterceptor`（且类体完全为空），而非实现 `WebMvcConfigurer` 的 `addInterceptors` 方法**；全仓库也无其他配置类将 `OpenApiAuthenticationInterceptor` 注册至 Spring MVC `InterceptorRegistry`！
  - **高危安全含义**：在未经二次定制或升级修复的官方 `1.10.0` Server 上，OpenAPI `/api/**` 接口在网络可达的情况下实际处于拦截器未挂载的裸露风险中。**因此 SnailJob Server 的 `8080` Web/OpenAPI 端口严禁暴露给公网，必须限制在内网 VPC 或前置带认证的反向代理后**。

### 4.6 3 条 UI 集成路径客观对比评估

| 评估维度 | 路径 ①：同源反代 + 统一鉴权免登内嵌 `iframe` | 路径 ②：独立页面 / Token 免登跳转 | 路径 ③：**管理台轻封装状态摘要 + 受权限保护外链（推荐）** |
| :--- | :--- | :--- | :--- |
| **OSS `1.10.0` 原生可行性** | **不可行（高阻断）**：OSS 无 SSO/OIDC 协议；强行伪造 `SNAIL-JOB-AUTH` JWT 须共享用户密码 SHA-256 哈希并向 `localStorage` 跨脚本注入，且无法自动接管租户/Group 菜单权限 | **不可行（高阻断）**：`snail-job-admin` 前端只认本地存储的 `token`/`namespaceId`，不识别 URL Query Token；强行 URL 传参不仅不生效，还会在日志/Referer 泄露凭据 | **100% 原生可行**：不改上游一行业务代码；状态、注册任务数、开关、手动健康探针由 `ateng-boot-job-snail` / `SnailJobEndpoint` 或内网 OpenAPI 摘要聚合 |
| **反代与静态资源成本** | 必须把网关/Nginx 前缀锁定为 `/snail-job/`，并剥离/重写外层头；长连接监控/WebSocket 或 SSE 须透传 | 需要单独暴露 SnailJob 登录域名或 `/snail-job/` 反代，仍有二次登录割裂感 | 控制面不强耦合 SnailJob 前端资源路由；运维/平台管理员经 RBAC 门控（`platform_only=1`）外链打开内网/VPN/跳板代理后的 `/snail-job/` |
| **安全性与升级维护性** | 若硬改前端或注入密码签名 JWT，安全隐患极高且每次升级 SnailJob 前端均需重新编译维护 | Token 外露风险大，且用户跳转后依然面对登录表单 | 零跨系统凭据泄露；可将 OpenAPI `/api/**` 死锁在内网微服务之间调用，符合 `ateng-solid` 生产安全基线 |
| **适用场景定位** | 仅当客户采购 **SnailJob PRO 企业版（启用官方 OIDC/OAuth2）** 或企业内部维护长期 Fork 时再考虑 | 不建议采用 | **`ateng-solid` 开源版一期集成 `ext-job-snail` 的唯一稳妥主推方案** |

---

## 5. `ateng-solid` 双态装配与多租户接缝核查

### 5.1 单体（`bootstrap`）与微服务（`cloud-system` + `cloud-gateway`）双态架构约束

1. **模块与 ArchUnit 架构红线**（`../../../ateng-solid-server/ateng-solid-bootstrap/src/test/java/io/github/atengk/solid/ArchitectureGuardTest.java` 与 `cloud-system/.../CloudSystemArchitectureGuardTest.java`）：
   - **包隔离规则**：新扩展（`ateng-solid-ext-job-local`、`ateng-solid-ext-job-snail`）代码必须位于 `io.github.atengk.solid.ext..`，仅允许依赖 `ateng-solid-common` 与 `ateng-solid-system-api`，严禁反向依赖 `system` 实现、`auth`、`security`、`cloud` 或 `bootstrap`（`ArchitectureGuardTest.java:L186-L235`）。
   - **Web 控制器鉴权强制门禁**：`CONTROLLER_HTTP_MAPPINGS_AUTH_RULE`（`L170-L174`）强制 `io.github.atengk.solid.ext..` 下每个 HTTP 映射方法都必须显式标注 `@SaCheck*` 或 `@SaIgnore`。
   - **禁止写法**：全核心与扩展包禁止字段 `@Autowired`/`@Resource`、禁止 `@Value` 与 `@RefreshScope`（`ArchitectureGuardTest.java:L158-L163`、`CloudSystemArchitectureGuardTest.java:L71-L89`）。
   - **同源双装配接入模式**：参考 `ext-file` 与 `ext-notice`（`bootstrap/pom.xml:L32-L49`、`cloud-system/pom.xml:L28-L45`、`cloud-gateway/application.yml:L48-L69`），在 `bootstrap` 与 `cloud-system` 均引入扩展 JAR，由 `cloud-gateway` 新增对应静态路由（如 `/admin/ext/job-local/**`、`/admin/ext/job-snail/**` → `lb://ateng-solid-cloud-system`），且扩展默认开关保持 `false`。
2. **`ext-job-local` 与 `ext-job-snail` 在 Cloud 多副本形态下的重大分化**：
   - **`ext-job-local`（非常契合双态）**：
     - 挂载于 `bootstrap`（多实例）或 `cloud-system`（多副本）时，依托 `RedisJobClusterLockProvider` 实现任务抢锁防重，再补齐 `B38` Redis 集群状态广播 + DB 仓储（`ext_job_local_*`）即可实现多副本状态一致与全链路审计。
   - **`ext-job-snail`（Cloud 模式存在执行器分散与端口冲突接缝）**：
     - 在 Cloud 模式中，若只有 `cloud-system` 引入 `ateng-boot-job-snail`，则仅能调度 `cloud-system` 内的 `@JobExecutor`，`cloud-auth` 等其他域服务无法直接被调度；若多个服务都引入客户端，各自需要独立 `group`（`spring.application.name`）和独立 gRPC 本地监听端口 `ateng.boot.job.snail.port`（若同宿部署，默认 `17889` 会端口冲突！）。
     - 同时，`SnailJobAdminTemplate` 每个服务实例仅持有单一默认 `group` 与 `namespace`，若需要在统一后台聚合管理多个微服务的任务，OpenAPI 必须按目标服务 `groupName` 切换请求头。

### 5.2 多租户（`TenantContextHolder` / `TenantProvider` / `namespace`）接缝核查

1. **缺失的 `TenantProvider` / `TenantListProvider` 平台桥接 Bean**：
   - 当前 `ateng-solid-server` 尚未向容器提供 `io.github.atengk.boot.job.local.tenant.TenantProvider` 或 `io.github.atengk.boot.job.snail.tenant.TenantListProvider` 实现。
   - 在开启 `ateng.solid.tenant.enabled=true` 时，若任务声明 `JobTenantMode.ITERATE`，底层 `DefaultTenantProvider` 仅返回空列表导致跳过全租户任务。必须在 `ext-job-*` 中通过 `system-api`（`RemoteTenantService` 或扩展专用的启用有效租户列表契约，注意 `TenantContextHolder.runWithoutTenant` 查询平台 `sys_tenant` 表）桥接提供有效且未过期租户 ID 集合。
2. **SnailJob `namespace` 与多租户概念的严格解耦（不可混淆）**：
   - SnailJob 客户端的 `namespace`（`SnailJobProperties.namespace`）是**JVM 级静态启动绑定属性**，用于在调度中心隔离 `dev` / `test` / `prod` 环境或大型系统域，**不支持按请求动态切换，也不等价于 SaaS 租户表行级隔离**。
   - 因此，**禁止**将 `sys_tenant.id` 映射为 SnailJob `namespace`；正确映射应为：`namespace` = 运行环境/项目命名空间（如 `solid-dev`/`solid-prod`），而业务维度的租户隔离则继续交给 `SnailJobContextAspect` / `ScheduledJobTask` 的 `JobTenantMode.ITERATE` 或受校验的 `JobTenantMode.PARAM` + `TenantContextHolder`。
3. **Flyway 独立迁移表与 MyBatis-Plus 租户过滤边界**：
   - **扩展历史表自动免过滤**：核查 `AtengFlywayAutoConfiguration.java:L316-L322` 与 `DefaultTenantLineHandler.java:L46-L61` 确认，`ateng-boot-flyway` 已通过 `TenantIgnoreTableProvider`（`flywayHistoryTenantIgnoreTableProvider`）将所有注册模块历史表自动加入免租户过滤清单。若扩展 `extensionId` 定为 `job-local`，`ExtensionFlywayConventions`（`ExtensionFlywayConventions.java:L66-L100`）自动推导出：`moduleName = ext_job_local`、`historyTableName = flyway_schema_history_ext_job_local`、`locations = classpath:db/migration/ext_job_local/{vendor}`，无需手动修改 `application.yml` 的 `ignore-tables`。
   - **菜单权限与租户套餐门控选择**：
     - 参照 `ExtensionMenuMatcher.java:L10-L21`，路由 `/ext/job-local`、组件 `ext/job-local/index` 与权限 `ext:job-local:*` 将被自动关联到 `extensionId = "job-local"`。
     - **关键归属裁决**：基础任务调度引擎（如系统日志清理、分布式任务管理）通常属于平台运维能力（`sys_menu.platform_only = 1`、`SolidExtensionDescriptor#isTenantPackageGated() = false`，即仅平台租户 `0` 可见可用）；若扩展 `ext_job_local_info` / `ext_job_local_log` 为平台级全局表，务必将业务表加入 `ateng.boot.mybatis-plus.tenant.ignore-tables`；反之若需向普通租户开放自定义任务，则表设计须带 `tenant_id` 字段且按租户严格鉴权（并封堵上文 `params["tenantId"]` 跨租户欺骗漏洞）。

### 5.3 Docker Compose 启动与离线测试门禁约束

- **现有部署架构红线**（`../../../deploy/compose/compose.yaml`、`compose.cloud.yaml`、`../../../deploy/compose/.env.example`）：
  - `deploy/compose` 显式遵循“不捆绑数据库 / Redis / Nacos / S3，轻量化向 4G 云主机对齐（单体后端仅分配 `-Xms256m -Xmx512m`）”，且所有中间件通过 `host.docker.internal` 外部接入。
  - 全部默认扩展（`SOLID_EXT_FILE_ENABLED`、`SOLID_EXT_NOTICE_ENABLED`、`SOLID_EXT_OPENAPI_ENABLED`）在 `.env.example:L100-L110` 均默认为 `false`。
- **对两套任务扩展的部署影响**：
  - **`ext-job-local`**：**零外部新中间件成本**（复用现有 DB + Redis），完全契合 `ateng-solid` 默认 4G 云主机编排及 H2 离线单测（无 Redis 自动降级 `LocalJobClusterLockProvider`）。
  - **`ext-job-snail` / SnailJob Server**：SnailJob Server 需独立 JVM 容器 + 独立数据库 Schema（`doc/sql/snail_job_mysql.sql` 包含 `sj_*` 30 余张表）+ 双端口（`8080` Web + `17888` gRPC），不可并入核心必选服务，在 `deploy/compose` 中**仅可作为可选 `profiles: ["snailjob"]` 独立服务或外置独立集群**，且在 `ateng-solid` 自身 `test` / 默认 `prod` 配置中必须同时双关 `ateng.boot.job.snail.enabled=false` 与 `snail-job.enabled=false` 以防客户端启动阻塞或健康探针误报 `DOWN`。

---

## 6. 本次调研新识别的 `ateng-boot` 底座缺口与安全风险汇总（`B38` 之外）

除已知的 **`B38`（`ateng-boot-job-local` 集群状态同步广播缺口）** 外，本次一手源码审计新增识别以下需反馈或在上层严密兜底的问题：

| 编号 | 归属模块 | 严重级 | 一手源码精确位置 | 缺口/风险描述与处置建议 |
| :--- | :--- | :--- | :--- | :--- |
| **`G-JL-01`** | `ateng-boot-job-local` | **P0 安全** | `ScheduledJobTask.java:L300-L318` | `params` 中的 `traceId`/`userId`/`tenantId` 被直接注入上下文（且 `traceId`/`userId` 缺 `null` 判空变 `"null"`），`PARAM` 模式下存在**跨租户与操作人身份伪造风险**；建议底座增加开关或由上层网关/Trigger API 强制清理与覆盖保留键 |
| **`G-JL-02`** | `ateng-boot-job-local` | **P1 并发** | `LocalJobRegistry.java:L335-L504` | `pause`、`resume`、`applyScheduleUpdate`、`remove` 对同一任务无细粒度锁同步，接入 `B38` 远端同步事件并发变更时易发生调度态撕裂；需在 `B38` 改造中引入按 `jobName` 分段锁及纯本地态 apply 方法 |
| **`G-JL-03`** | `ateng-boot-job-local` | **P1 性能** | `ScheduledJobTask.java:L330, L412, L1157-L1187` | `saveExecutionRecord` 同步调用 `saveLog` 并**每次执行都同步触发 `cleanExpiredLogs`**，且抢锁跳过（`SKIPPED_CLUSTER_LOCKED`）也会落盘；接入 DB 仓储后高并发高频任务将造成库压放大，须在 DB 适配器做异步批量落盘与限频清理 |
| **`G-JL-04`** | `ateng-boot-job-local` | **P1 功能/一致** | `LocalJobRegistry.java:L207-L229`、`JobContext.java:L118-L137` | ① `preferDatabaseConfig` 重启仅同步 5 个触发/状态字段，会静默覆盖 DB 中改过的 `strategy`/`timeout`/`clusterLock`/`description`；② `JobContext.log` 只限行数（`500`）不限单行长度；③ `RedisJobClusterLockProvider` 在 `type=REDIS` 且无 Redis 时未 Fail-Fast 且 Redis 异常返 `failed` 导致全节点跳过 |
| **`G-JS-01`** | `ateng-boot-job-snail` | **P0 装配缺陷** | `SnailJobProperties.java:L32, L42, L47`、`AtengSnailJobAutoConfiguration.java:L86, L110-L126`、`SnailJobHealthIndicator.java:L76-L110` | **`server` 字段 Java 默认值 `"127.0.0.1:17888"` 与 `EnvironmentPostProcessor` 旁路意图冲突**：仅缺省 `server` 未显式设 `enabled=false` 时触发假激活，`HealthIndicator` 探测 `127.0.0.1:17888` 报 `Health.down()` 打挂容器探针；`namespace`/`token` 默认值与官方 `1.10.0` 不一致且强覆盖原生配置；多节点 CSV 被截断为首节点 |
| **`G-JS-02`** | `ateng-boot-job-snail` | **P1 停机缺陷** | `GracefulDrainStateMachine.java:L33, L184-L187`、`snail-job-client-common:1.10.0` `SnailJobCloseListener:L26-L36` | 无 `PreStop` 集成；且 Spring 6 `ContextClosedEvent` 早于 `SmartLifecycle.stop()` 触发，官方 `SnailJobCloseListener` 在排空前已执行 `shutdownNow()` 强杀 gRPC，并遗留 `sj-client-check` / `sj-client-register` 线程 |
| **`G-SJ-01`** | `snail-job:vsj1.10.0`（上游外部） | **P0 安全** | `SnailJobWebMvcOpenApiConfigurerAdapter.java:L14-L15`、`OpenApiAuthenticationInterceptor.java:L21-L42`、`CORSInterceptor.java:L18-L20` | 上游 `1.10.0` 的 `SnailJobWebMvcOpenApiConfigurerAdapter` 错误实现 `HandlerInterceptor` 导致 `OpenApiAuthenticationInterceptor` 未注册到 Spring MVC；Web 端 `CORSInterceptor` 缺 `snail-job-namespace-id` 放行头。**部署 SnailJob Server 时严禁公网暴露 Web/OpenAPI 端口** |
| **`G-SOL-01`** | `ateng-solid-server`（上层缺口） | **P1 接缝** | `../../../ateng-solid-server/ateng-solid-system` | 尚无适配 `ateng-boot-job-local` `TenantProvider` 与 `ateng-boot-job-snail` `TenantListProvider` 的平台多租户清单提供者 Bean，需在调度扩展/系统契约中补齐 |
