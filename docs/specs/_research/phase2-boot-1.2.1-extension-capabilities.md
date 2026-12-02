# `ateng-boot 1.2.1` 候选扩展底座能力、依赖负担与多模块独立 Flyway 约束调研报告

> **工单来源**：`atengk/ateng-solid` 第二阶段 Wayfinder 调研单 R1（工单 `#119`）  
> **前置基线**：[`boot-1.2.1-engineering-constraints.md`](./boot-1.2.1-engineering-constraints.md)（一期 `#1171` / `#1172` 与核心持久化/加解密约束已收口于该报告，本文聚焦二期候选扩展底座的源码核查）  
> **一手信源基线**（只读核查确认）：
> - 上游底座仓库：`ateng-boot` `HEAD = 8143c724`（`dev` / `main` 分支与 `tag: v1.2.1` 完全一致，提交 `chore(release): bump version to v1.2.1`；`git log v1.2.1..HEAD` 为空，**不存在 `v1.2.1` 之后的新增提交**，工作区干净）
> - 网关参考底座：`ateng-cloud` `1.1.1`（对齐 `ateng-solid-server/pom.xml:L42`）
> - 业务工作区基线：`ateng-solid-server/pom.xml:L40-44`（`ateng-boot.version = 1.2.1`、`ateng-cloud.version = 1.1.1`、`spring-boot.version = 3.3.13`）

---

## 0. 六大调研方向核心结论与风险速查表

| 调研模块 | 一手源码核心结论 | 依赖与启动防呆风险 | 与 `ateng-solid` 接缝 / 底座缺口 |
| :--- | :--- | :--- | :--- |
| **① `ateng-boot-flyway`**<br>多模块独立迁移与双库方言 | **按数据源路由，非按功能模块路由**。主库单 `Flyway` Bean，辅库按 `datasources.<dsKey>` 对应独立物理/动态数据源；单数据源模式下配无独立 URL 的静态 `dsKey` 直接抛 `FlywayException(TARGET_NOT_FOUND)`；`JavaMigration`/`Callback` Bean 会广播至全部受管目标 | 单库扩多模块若硬并入 `spring.flyway.locations` 会在模块拆装时触发 `validate-on-migrate: true` 校验崩溃、版本号碰撞与 `out-of-order: false` 冲突 | **触发底座通用缺口 `G1`**：缺少“同库多插件模块独立 `locations` + 独立历史表”原语；上层可暂借 `FlywayConfigurationSupport.resolveLocations` + `ProductionSafetyGuard` + `FlywayLockProvider` 自建独立 `DatabaseInitializer`（历史表加 `ignore-tables`） |
| **② `ateng-boot-storage`**<br>对象存储扩展与附件中心 | 已具备元数据模型 `StorageObject`、分片上传、`StorageChunkCleaner`、预签名上传/下载、前缀删除与事务同步补偿（`uploadWithRollbackDelete` / `deleteAfterCommit`） | `ateng-solid` 现行配置将全局 `ateng.boot.storage.guard` 锁死为头像口径（`[jpg,jpeg,png,webp]` + `2MB`），且 `AvatarStorageHelper` 直接注入全局 `StorageGuard` | **4 项双驱动行为差与盲区**：`LocalDriver` 标签/用户元数据纯内存易失且分片合并后清空；`S3Driver` 非末片硬限 `5MB`；`S3Driver#getPresignedUploadUrl` 忽略 `maxSizeBytes`；`LocalStorageUploadController` 分片 `PUT` 绕过 `StorageGuard` 与 `maxBytes`。须先解耦头像守卫 |
| **③ `ateng-boot-realtime`**<br>SSE / WebSocket 与实时推送 | WS (`/ws/realtime`) + SSE (`/sse/realtime`) 双引擎，自带 Redisson `RTopic` 集群广播与 `Standalone` 内存降级、多租户 `sendToTenant`、群组/用户定向及 `*AfterCommit` | **默认 `enabled=true` 且 `cors.allowedOrigins=["*"]`**，未显式关闭即直接暴露端点；未引入 Redis 时静默退化单机 | **关键接缝冲突 `G2`**：`SaTokenRealtimeAuthProvider` 硬编码 `StpUtil`（非 `satoken-admin` 体系），`RealtimeSaTokenListener` 忽略 `loginType` 且未拆解 `tenantId_userId`；`/ws/realtime`、`/sse/realtime` 未在 Sa-Token 默认白名单内；原生无 `sendToRole` |
| **④ `ateng-boot-job-*`**<br>`job-local` vs `xxl`/`snail` | `job-local` 极轻量且支持动态 Cron 增删改查、手动触发、四阶防重、`RedisJobClusterLockProvider` 及 `JobMetadataRepository` / `JobLogStorageProvider` SPI | `job-local` 默认 `enabled=true`、内存历史上限 `100` 条；`job-xxl` 缺 `admin-addresses` 旁路；`job-snail` 未配 `ateng.boot.job.snail.server` 属性时不注入 `snail-job.enabled` | **关键多节点短板 `G3`**：`LocalJobRegistry` 的 `pause`/`resume`/`updateCron`/`remove` **仅变更本机 JVM 调度器**，无集群同步广播。企业后台默认开箱选型建议 **`job-local` + 自建 DB 持久化适配器 + 轻量 Redis Pub/Sub 节点同步**（零外部调度服务端） |
| **⑤ `social` / `sms` / `mail`**<br>多方式认证候选底座 | `social` 基于 `dromara-anduin:2.3.0` + `RestClient`；`sms` 纯自研 `RestClient` 多云适配 + 完整验证码 `SmsVerifyCodeTemplate`；`mail` 基于 `spring-boot-starter-mail` + 模板发信 | **`social` 传递依赖极重/侵入性强**（拉入 `guava 33.4.0`、`tools.jackson 3.2.4` Jackson 3.x 并全局覆写 `commons-lang3:3.18.0` / `jackson-annotations:2.22`）；`sms` 默认 `defaultChannel=mock` 存在误入生产风险；`mail` 凭 `MailConfiguredCondition` 安全退让但**无验证码能力** | 可无缝接入 `AuthGrantHandler` SPI（`AuthGrantCommand.extras` 已预留）；`social` 须保持 `controller.enabled=false` 并禁用 `SaTokenSocialSessionManager` 直接签发会话，统一收口 `AuthService` 完成 `satoken-admin` 签发与审计 |
| **⑥ `ateng-boot-openapi`**<br>文档治理与网关聚合 | 基于 `springdoc-openapi-starter-webmvc-ui:2.6.0`（Swagger UI 5.x，**非 Knife4j**），支持动态分组、`X-Trace-Id`/`X-Tenant-Id` 全局头、枚举字典与 `OpenApiGuardFilter` | `ateng.boot.openapi.enabled=false` 仅停用定制器并由 Filter 返 `404`，**不会关闭原生 `springdoc` 端点**（`ProductionSanityChecker` 仍报安全告警），`prod` 须双关 `springdoc.*` | **2 项兼容冲突 `G4`/`G5`**：`SaTokenSecurityCustomizer` 与 `OpenApiGuardFilter(SATOKEN)` 均硬编码默认 `satoken`/`StpUtil`，需改配 `security-schemes`；Sa-Token 默认白名单缺 `/docs`、`/doc`、`/swagger-ui/**`；`ateng-cloud-gateway` **无 SpringDoc 聚合能力**（仅守卫+302） |

---

## 1. 多模块独立 Flyway 迁移与 MySQL / PostgreSQL 双方言支持 (`ateng-boot-flyway`)

### 1.1 模块坐标与传递依赖重量

- 源码：`ateng-boot/ateng-boot-flyway/pom.xml:L19-L99`
- 强传递依赖（极轻）：
  - `io.github.atengk:ateng-boot-core`
  - `org.flywaydb:flyway-core`（由 BOM 通过 Spring Boot `3.3.13` 统管为 `10.10.0`）
  - `org.springframework.boot:spring-boot-starter-jdbc`
  - `org.springframework.boot:spring-boot-autoconfigure`
- 可选扩展依赖（`<optional>true</optional>`）：`flyway-mysql`、`flyway-database-postgresql`、`flyway-database-oracle`、`flyway-sqlserver`、`ateng-boot-datasource`、`spring-boot-starter-actuator`、`micrometer-core`。
- 双方言支持现状：`ateng-solid-bootstrap/pom.xml:L58-L77` 与 `ateng-solid-cloud-system/pom.xml:L61-L79` 已显式引入 `mysql-connector-j` + `flyway-mysql` 与 `postgresql` + `flyway-database-postgresql`。

### 1.2 核心源码路由模型核实：按“数据源”切分，而非按“模块”切分

1. **顶层属性结构**（`ateng-boot/ateng-boot-flyway/src/main/java/io/github/atengk/boot/flyway/properties/AtengFlywayProperties.java:L29-L97`）：
   - `enabled = true`（`mode = MIGRATE` / `VALIDATE_ONLY` / `DISABLED`）；
   - `datasources: Map<String, DataSourceMigrationProperties>`：语义为 **“数据源标识 `dsKey` -> 独立迁移参数/凭据覆盖”**（含 `locations`、`table`、`vendor`、`credential` 等）；
   - `tenant: TenantMigrationProperties`：SaaS 物理多租户（每租户一库）。
2. **容器 Bean 注册形态**（`ateng-boot/ateng-boot-flyway/src/main/java/io/github/atengk/boot/flyway/autoconfigure/AtengFlywayAutoConfiguration.java:L215-L272`）：
   - 正常模式下仅注册**唯一主目标 `@Bean Flyway atengFlyway`**（`@ConditionalOnMissingBean(Flyway.class)`），或隔离 DDL 凭据模式下注册 `TransientFlywayExecutor`；
   - `AtengFlywayMigrationInitializer` 通过 `FlywayTargetResolver` 解析多个 `MigrationTarget` 并依次构建局部 `Flyway` 实例执行迁移。
3. **单数据源路由器硬校验（无法复用于同库多模块）**（`ateng-boot/ateng-boot-flyway/src/main/java/io/github/atengk/boot/flyway/routing/SingleDataSourceFlywayTargetResolver.java:L93-L154`）：
   - 当工程未引入 `ateng-boot-datasource`（如 `ateng-solid` 当前单数据源态），容器装配 `SingleDataSourceFlywayTargetResolver`（`AtengFlywayAutoConfiguration.java:L144-L156`）；
   - 主目标 `PRIMARY` 使用唯一容器 `DataSource`；遍历 `ateng.boot.flyway.datasources.*` 额外条目时，代码强制要求配置独立连接 URL，**否则启动阶段直接抛出 `FlywayException` 阻断启动**（`SingleDataSourceFlywayTargetResolver.java:L138-L150`）：
     ```java
     if (cred != null && cred.isConfigured() && StringUtils.hasText(cred.getUrl())) { ... }
     else {
         throw new FlywayException(FlywayResultCode.TARGET_NOT_FOUND,
                 "单数据源模式下静态配置了额外目标 [" + dsKey + "]，但未提供独立 DDL 连接 URL");
     }
     ```
   - 即便引入 `ateng-boot-datasource` 使用 `DynamicDatasourceFlywayTargetResolver`，其 L2 `STATIC_DATASOURCE` 亦要求目标 `dsKey` 在 `DynamicRoutingDataSource` 中对应物理辅库连接或独立 `credential.url`（同库多逻辑模块复用同一物理 `DataSource` 需为每个模块虚构重复连接池配置）。
4. **JavaMigration / Callback 广播副作用**（`ateng-boot/ateng-boot-flyway/src/main/java/io/github/atengk/boot/flyway/config/FlywayConfigurationSupport.java:L143-L148`）：
   - 容器中所有 `JavaMigration`、`Callback` 与 `FlywayConfigurationCustomizer` Bean 会无条件注入给每一个构建出来的 `Flyway` 实例。
5. **`{vendor}` 方言解析机制**（`FlywayConfigurationSupport.java:L470-L545`）：
   - `resolveLocations(locations, dataSource, fallbackUrl, vendorProperties, targetVendorOverride)` 已支持优先级 `targetVendorOverride` > `vendor.override` > JDBC URL 自动探测（含 H2 `;MODE=MySQL` 兼容推导）+ `aliases`，在 `ateng-solid` 现行 `{vendor}` 目录约定下可直接复用。

### 1.3 与 `ateng-solid-system` 共存冲突分析与应对方案

`ateng-solid` 当前配置（`../../../ateng-solid-server/ateng-solid-bootstrap/src/main/resources/application.yml:L58-L63`、`../../../ateng-solid-server/ateng-solid-cloud/ateng-solid-cloud-system/src/main/resources/application.yml:L58-L64`、`../../../ateng-solid-server/docs/specs/database-and-flyway-spec.md:L10-L14`）：
- `spring.flyway.locations: [classpath:db/migration/system/{vendor}]`
- `spring.flyway.table: flyway_schema_history`
- `spring.flyway.validate-on-migrate: true`、`out-of-order: false`

若二期多个可插拔扩展模块（如 `ext_file`、`ext_job`、`ext_notice`）共享同一物理库，直接将各模块目录拼入 `spring.flyway.locations` 会产生 **3 类必现故障**：
1. **版本号碰撞**：各扩展模块均以 `V1.0.0__init.sql` 起步，共用单历史表直接报 `Found more than one migration with version 1.0.0`。
2. **`out-of-order: false` 死锁**：`system` 已执行 `V1.0.5`，后续新装 `ext_job` 的 `V1.0.0` 会被 Flyway `out-of-order=false` 拒绝执行；按模块划高号段则破坏模块自治性。
3. **可插拔卸载崩溃**：历史表已记录 `ext_file` 脚本校验和，当业务按需剔除 `ext_file` 模块后重启，`validate-on-migrate: true` 因类路径缺少已执行脚本而报错阻断启动。

> **[底座能力缺口登记 `G1`]**：`ateng-boot-flyway 1.2.1` **原生不支持**“共享同一主 `DataSource` 的多可插拔模块各自持有独立 `locations` 与独立迁移历史表（如 `flyway_schema_history_ext_*`）”。
> - **建议底座通用演进方向**：在 `ateng-boot-flyway` 新增 `FlywayModuleRegistration` SPI 与 `ateng.boot.flyway.modules.<moduleName>.{locations,table,enabled,order}` 配置模型，复用主数据源/隔离 DDL 凭据按顺序独立执行并接受 `ProductionSafetyGuard` 审计。
> - **现阶段 `ateng-solid` 上层落地方案**（若不等待底座发版）：
>   1. 保持 `ateng-boot-flyway` 专职接管 `system` 核心域（`spring.flyway.locations: classpath:db/migration/system/{vendor}`，历史表 `flyway_schema_history`）；
>   2. 在 `ateng-solid-common` 定义轻量 `SolidModuleMigrationProperties` / `SolidFlywayModuleDescriptor` SPI，在启动宿主装配独立 `SolidExtensionFlywayInitializer`（实现 `SmartInitializingSingleton` 或 `DatabaseInitializer` + `DependsOnDatabaseInitializationDetector`）；
>   3. 内部直接复用底座静态工具 `FlywayConfigurationSupport.resolveLocations(...)` 识别 `mysql`/`postgresql`/`h2(MODE=MySQL)` 的 `classpath:db/migration/<module>/{vendor}`，复用注入容器的 `ProductionSafetyGuard` 与 `FlywayLockProvider` 互斥锁；
>   4. **严禁向 Spring 容器注册额外的 `@Bean Flyway`**（避免破坏 `AtengFlywayAutoConfiguration` 的 `@ConditionalOnMissingBean(Flyway.class)`），由初始化器按 `Flyway.configure()...baselineOnMigrate(true).baselineVersion("0").table("flyway_schema_history_ext_" + module).load().migrate()` 局部实例化并即用即弃；
>   5. 所有扩展历史表名 `flyway_schema_history_ext_*` 必须登记至 `ateng.boot.mybatis-plus.tenant.ignore-tables`（参照 `application.yml:L253`），避免多租户拦截器改写历史表 SQL。

---

## 2. 对象存储底座扩展能力与附件中心适配 (`ateng-boot-storage`)

### 2.1 模块坐标与传递依赖重量

- 源码：`ateng-boot/ateng-boot-storage/pom.xml:L19-L94`
- 核心依赖：`ateng-boot-core` + `spring-boot-autoconfigure`；
- 全部重型三方依赖均声明为 `<optional>true</optional>`：`spring-web`、`jakarta.servlet-api`、`spring-boot-starter-aop`、`spring-boot-starter-actuator`、`ateng-boot-satoken`、`software.amazon.awssdk:s3`（根 POM `ateng-boot/pom.xml:L199-L208` 已排除 `netty-nio-client`）、`software.amazon.awssdk:apache-client`。整体传递负担极轻，与一期架构契约完全一致。

### 2.2 面向“文件与附件管理中心”现有 API 能力核查

源码锚点：`ateng-boot/ateng-boot-storage/src/main/java/io/github/atengk/boot/storage/template/StorageOperations.java`、`.../template/StorageTemplate.java`、`.../model/StorageObject.java`、`.../cleaner/StorageChunkCleaner.java`。

1. **元数据模型（`StorageObject.java:L23-L86`）**：
   - 原生持有 `path`（相对对象键）、`filename`、`size`（字节）、`contentType`、`etag`（MD5/ETag）、`lastModified`（`Instant`）、`userMetadata`（`Map<String, String>`）、`storageClass`、`serverSideEncryption`、`directory`；
   - 文件后缀需从 `filename`/`path` 截断或复用 `StorageSecurityUtil` 提取；完整业务属性（原始展示文件名、业务域、上传人、租户、SHA-256、引用计数）需由附件中心数据库台账承载。
2. **分片 / 大文件与碎片治理**：
   - 提供完整 4 步受管接口（`StorageOperations.java:L677-L717`、`StorageTemplate.java:L951-L966`）：`initiateChunkedUpload(path)`、`uploadChunk(uploadId, chunkIndex, in, size)`、`completeChunkedUpload(uploadId, targetPath, totalChunks)`、`abortChunkedUpload(uploadId)`；
   - `StorageChunkCleaner.java:L25-L139` 内置后台定时清理任务（默认每 `2h` 清理超过 `24h` 的 `.chunks` 本地碎片目录与 S3 未完成 Multipart 上传会话），并在 `destroy()` 优雅关闭；
   - `StorageProperties.java:L69` 限制单分片上限 `maxChunkSize = 100MB`防 OOM。
3. **预签名直传与直链下载（`StorageOperations.java:L553-L612`）**：
   - 支持下载外链 `getPresignedUrl(PresignedDownloadRequest)`（支持 `responseContentDisposition("inline")` / 附件下载文件名覆盖）、单文件直传 `getPresignedUploadUrl(PresignedUploadRequest)`、分片直传 `getPresignedUploadPartUrl(path, uploadId, chunkIndex, duration)`。
4. **目录前缀隔离与事务补偿删除**：
   - `deletePrefix(String prefix)` / `deleteDirectory(String dirPath)`（`StorageTemplate.java:L529-L540`）：支持按租户/业务模块前缀批量清理；
   - `uploadWithRollbackDelete(...)`（`StorageOperations.java:L183-L202`）与 `deleteAfterCommit(...)` / `deleteBatchAfterCommit(...)`（`StorageTemplate.java:L493-L513`）：绑定 Spring 事务同步回调，数据库事务回滚时自动删新文件、提交后异步安全删旧文件（异常受控隔离不破坏主事务）。

### 2.3 S3 / RustFS 与 `local` 双驱动行为差异及安全盲区核查

| 对比维度 | `S3Driver`（S3 / MinIO / RustFS） | `LocalDriver`（本地磁盘） | 对附件中心的工程约束 |
| :--- | :--- | :--- | :--- |
| **ETag / 哈希语义** | 单片上传返回 MD5（去引号 `stripQuotes`）；分片合并返回 **`<md5>-<partCount>`** 复合 ETag（`S3Driver.java:L534,573,708,1388`） | 读取全文件计算真实 MD5（`LocalDriver.java:L263,382,971`） | **不可将 `StorageObject.etag` 直接当作秒传去重哈希**；秒传需依赖上传侧/前端计算的 `SHA-256` 存入 DB 台账 |
| **UserMetadata / Tags 持久化** | 原生持久化于 S3 对象头与标签系统 | **`userMetadataMap`、`objectTagsMap`、`contentTypeMap` 均为纯内存 `ConcurrentHashMap`**（`LocalDriver.java:L102-L112`），重启即丢失；且 **`completeChunkedUpload` 主动执行 `userMetadataMap.remove` / `objectTagsMap.remove`**（`LocalDriver.java:L973-L975`） | 附件自定义元数据（原始文件名、租户、业务模块、归属人）**绝对禁止依赖存储驱动存储，必须统一落 DB 元数据表** |
| **分片最小体积限制** | `MIN_MULTIPART_PART_SIZE = 5 * 1024 * 1024`（`5MB`，`S3Driver.java:L107`），S3 协议强制非最后一片 >= `5MB` | 无最小分片限制（仅受 `maxChunkSize = 100MB` 上限约束） | 前端通用分片上传组件切片大小**必须默认 `>= 5MB`**（如固定 `5MB` 或 `8MB`），否则切换 S3/RustFS 合并分片必失败 |
| **预签名直传大小与魔数防卫** | `getPresignedUploadUrl(PresignedUploadRequest)` **完全未读取 `request.getMaxSizeBytes()`**（`S3Driver.java:L1221-L1268`），仅签名 `Content-Type` 与自定义 `headers`；直传绕过服务端 `StorageGuard` | 单文件 `PUT` (`LocalStorageUploadController.java:L149-L176`) 校验 `maxBytes` 与 `storageGuard.inspect`；但 **分片 `PUT`（`isChunked == true`，`L158-L162`）直接调 `localDriver.uploadChunk(...)` 返回 200，完全跳过 `storageGuard` 魔数嗅探**（且仅对单片生效的 `maxBytes` 未拦截分片总大小） | 若对用户开放预签名直传：<br>1. S3 场景客户端可无视 `maxSizeBytes` 上传超大文件，**必须在确认入库回调（Confirm）接口由服务端 `stat`/`exists` 核验真实 `size` 并在超限时立即删除回滚**；<br>2. 分片合并后如需强制魔数校验，须显式二次抽样头部字节过 `StorageGuard` |
| **全局 `StorageGuard` 耦合风险** | 共享同一全局 Bean `StorageGuard` | 同左 | **强烈预警**：`../../../ateng-solid-server/ateng-solid-bootstrap/src/main/resources/application.yml:L264-L272` 当前将全局 `ateng.boot.storage.guard` 锁死为头像标准（`allowed-extensions: [jpg,jpeg,png,webp]`、`max-file-size: 2MB`），且 `AvatarStorageHelper.java:L56-L64` 直接读取容器 `StorageGuard` Bean。二期开放附件中心（PDF/Office/压缩包/更大体积）前，**必须将 `AvatarStorageHelper` 解耦为头像专有独立 `StorageGuard` 实例（基于独立常量/配置构建，不复用全局 Bean）**，避免调大全局白名单导致头像上传被放宽为任意文件 |

> **对接 `#1172` 既有安全建议**：维持 `ateng.boot.storage.local.upload-endpoint-enabled: false`（`application.yml:L261`），避免未受限的内置 `PUT /storage/local/upload` 控制器暴露与同路径白名单冲突（详见 [`./boot-1.2.1-engineering-constraints.md`](./boot-1.2.1-engineering-constraints.md) §4）；预签名下载维持 `download-endpoint-enabled: true` + `whitelist-presigned-download: true` + 固定 `secret-key`，附件中心私有下载同样遵循“DB 仅存纯净相对对象键，访问时按权限动态签发短效预签名 URL”。

---

## 3. 实时消息与推送底座能力 (`ateng-boot-realtime`)

### 3.1 模块坐标与传递依赖重量

- 源码：`ateng-boot/ateng-boot-realtime/pom.xml:L19-L79`
- 强依赖：`ateng-boot-core`、`spring-boot-autoconfigure`、`spring-boot-starter-websocket`（对于已基于 Spring Boot WebMVC 的 `ateng-solid-bootstrap` / `ateng-solid-cloud-system`，仅增量引入 `spring-websocket` 与 `spring-messaging`，无重型三方中间件传递依赖）。
- 可选依赖：`<optional>true</optional>` 声明 `ateng-boot-satoken`、`ateng-boot-web`、`ateng-boot-redis`。

### 3.2 传输架构、定向推送、集群广播与安全接缝

1. **双引擎传输与路径**（`AtengRealtimeAutoConfiguration.java:L293-L384`、`RealtimeProperties.java:L124-L210`）：
   - **WebSocket**：`@EnableWebSocket`，默认端点 `/ws/realtime`，单会话 `ConcurrentWebSocketSessionDecorator` 并发安全包装（默认发送缓冲 `512KB`、单帧 `64KB`、心跳 `25s`、空闲驱逐 `60s`、`maxConnectionsPerUser = 10` FIFO 踢旧）。
   - **SSE**：`@RestController` `AtengSseController`（`GET /sse/realtime`），默认超时 `30m`，支持单向实时推送与优雅停机 `503` 拒收。
2. **多维推送与事务一致性**（`RealtimeTemplate.java:L193-L783`）：
   - 原生支持 `sendToSession`、`sendToUser(userId, msg)` / `sendToUser(userId, tenantId, msg)`、`sendToGroup(groupId, msg)`、`sendToTenant(tenantId, msg)`、`sendToAll(msg)`，以及全部对称的 `*AfterCommit` 事务提交后推送；
   - **不支持按角色直接推送（无 `sendToRole`）**：源码全仓无基于 `roleId`/`roleCode` 的原生组播 API；站内信/系统通知若需按角色广播，须由上层查询角色下用户列表调用 `sendToUser`，或在握手连接时由业务监听器将用户自动加入约定群组（如 `"tenant:" + tenantId + ":role:" + roleCode`）后走 `sendToGroup`。
3. **集群多节点广播机制**（`AtengRealtimeAutoConfiguration.java:L193-L288`、`RedissonRealtimeClusterBroadcaster.java:L41-L109`）：
   - `clusterMode = ClusterMode.AUTO`（默认）：当容器存在 `RedissonClient` 时自动升级为 **`RedissonRealtimeClusterBroadcaster`**（基于 Redisson `RTopic`，默认频道 `ateng:realtime:broadcast` 异步 `publishAsync` 跨节点投递），并同步装配 `RedissonRealtimeGroupManager` 与 `RedissonClusterMetricsReporter`（`ateng:realtime:cluster:nodes` Hash 上报）；
   - 当无 `RedissonClient`（如 `test` Profile 排除 Redis）时平滑降级为 `Standalone*` 内存实现；离线消息暂存默认关闭（`offline.enabled = false`，`RealtimeProperties.java:L299`）。
4. **认证鉴权与启动防呆风险（3 项硬冲突须治理）**：
   - **风险 1 — 默认全开 + 跨域宽放**：`RealtimeProperties.java:L27,L129,L199,L255` 默认 **`enabled = true`**、**`websocket.enabled = true`**、**`sse.enabled = true`** 且 **`cors.allowedOrigins = ["*"]`**（`AtengSseController.java:L39` 直接绑定 `@CrossOrigin`），而 `AtengRealtimeAutoConfiguration` 的 `@ConditionalOnProperty` 为 `matchIfMissing = true`（`L65,L296,L369`）。若在启动宿主引入依赖而暂不开放实时推送，必须在默认 `application.yml` 显式置 `ateng.boot.realtime.enabled: false`，上线启用时务必收窄 `cors.allowed-origins` 为前端真实域名！
   - **风险 2 — `SaTokenRealtimeAuthProvider` 与 `RealtimeSaTokenListener` 硬编码单体系（`G2`）**：
     - `ateng-solid` 管理端使用多账号体系 `loginType = "admin"`（请求头 **`satoken-admin`**，复合账号 ID 形态 `tenantId_userId`）。
     - 但 `SaTokenRealtimeAuthProvider.java:L33,L40,L51` 硬编码调用默认体系 **`StpUtil.getLoginIdByToken(token)` / `StpUtil.getTokenSessionByToken(token)`**，且 `RealtimeProperties.auth.cookieName` 默认 `"satoken"`（`L117`），导致持有效 `satoken-admin` 令牌在握手阶段直接鉴权失败（`allowAnonymous = false` 拒绝连接）！
     - 同时 `RealtimeSaTokenListener.java:L37-L55,L86-L97` 在监听到 `doLogout`/`doKickout`/`doReplaced`/`doDisable` 时**忽略 `loginType` 参数**，直接把原始 `loginId`（如 `"0_1"`）传入 `realtimeTemplate.kickoutUser(loginId)`——而 `SaTokenRealtimeAuthProvider.java:L62,L80-L87` 注册会话时已将 `userId` 拆解为纯用户主键 `"1"`，会导致强退踢人时因键不匹配无法切断长连接！
     - **上层接缝解药**：`AtengRealtimeAutoConfiguration.java:L178,L184` 均标配 `@ConditionalOnMissingBean`，`ateng-solid` 若接入必须在安全层覆盖提供自定义 `RealtimeAuthHandshakeProvider`（调用 `LoginHelper.getStpLogic("admin")` 解析）及自定义 `RealtimeSaTokenListener`（过滤 `loginType` 并对 `loginId` 对齐用户会话坐标）。
   - **风险 3 — Sa-Token 全域拦截器白名单与微服务网关路由**：
     - `ateng-solid` 开启 `ateng.boot.satoken.interceptor.check-login: true`（拦截 `/**`）。`SaTokenProperties` 默认白名单**未包含 `/ws/realtime` 与 `/sse/realtime`**。因 `AtengSseController` 属于 Spring MVC Handler 且 WebSocket 握手请求经过 DispatcherServlet/拦截器链，若浏览器 `EventSource` / `WebSocket` 客户端无法携带自定义 Header `satoken-admin` 而改走 URL 参数 `?token=...`，请求会在进入握手拦截器前被 `AtengSaTokenInterceptor` 拦截返回 `401`——此时需将 `/ws/realtime`、`/sse/realtime` 加入白名单并完全交由 `RealtimeAuthHandshakeProvider` 校验（注意维持 `allow-anonymous: false`），并同步在 `ateng-solid-cloud-gateway` 补充路由与 WebSocket 升级转发。

---

## 4. 定时任务底座能力对比 (`ateng-boot-job-local` vs `job-xxl` / `job-snail`)

### 4.1 `ateng-boot-job-local` 能力与依赖核查

- **依赖重量**（`ateng-boot/ateng-boot-job-local/pom.xml:L19-L85`）：核心仅依赖 `ateng-boot-core`、`spring-boot-starter`、`spring-boot-starter-validation`、`slf4j-api`；`spring-boot-starter-data-redis`、`spring-boot-starter-actuator`、`micrometer-core`、`ateng-boot-notification` 均为 `<optional>true</optional>`。**零外部调度中间件、零新增重型传递依赖**。
- **核心 API 完备度**（`LocalJobTemplate.java:L24-L229`、`JobLocalProperties.java:L20-L194`）：
  1. **动态调度全生命周期 CRUD**：原生提供 `register`、`updateCron(jobName, cronExpression)`、`updateFixedRate`、`updateFixedDelay`、`pause(jobName)`、`resume(jobName)`、`remove` 及手动触发 `trigger(jobName, params)`；
  2. **数据库配置优先生效**：`JobLocalProperties.preferDatabaseConfig = true`（`L33`），重启加载注解任务时优先尊重 `JobMetadataRepository` 持久化状态与 Cron，不被静态注解覆盖；
  3. **可插拔持久层 SPI**：底座默认提供 `InMemoryJobMetadataRepository` 与 `InMemoryJobLogStorageProvider`（每任务保留 `inMemoryLogCapacity = 100` 条，`L53`），且在 `AtengJobLocalAutoConfiguration` 均以 `@ConditionalOnMissingBean` 注册（可由上层 `sys_job` / `sys_job_log` 数据库实现无缝替换）；
  4. **集群防重复执行**：`clusterLock.enabled = true`、`type = ClusterLockType.AUTO`（`JobLocalProperties.java:L159-L169`），探测到 Redis 时自动装配 `RedisJobClusterLockProvider`（键前缀 `ateng:job:lock:`），触发时刻由 `ScheduledJobTask.java:L402-L427` 抢占分布式互斥锁，未抢到锁的从节点记录 `SKIPPED_CLUSTER_LOCKED` 并跳过执行；
  5. **企业级防护完备**：支持线程池调度与执行器隔离（`localJobTaskScheduler` / `localJobWorkerExecutor`）、四维上下文透传（`ContextCopyingTaskDecorator`）、`JobContext.log(...)` 单次行上限防爆（`500` 行）及 `/actuator/localjobs` 端点。
- **多节点动态同步核心短板（`G3`）**：
  - 核查 `LocalJobRegistry.java:L335-L425` 确认：`pause`、`resume`、`updateCron`、`remove` 等动态变更方法**仅操作本节点内存 `taskMap` 与本地 `ThreadPoolTaskScheduler`，再更新 `metadataRepository`**，**底座未内置跨节点 Pub/Sub 状态广播**！
  - 后果：在多实例集群中（含 `ateng-solid-cloud-system` 多副本），管理员通过后台修改某任务 Cron 或暂停某任务时，接收 HTTP 请求的节点 A 立即生效且更新了数据库，但节点 B 内存中的 `CronTrigger` **不会感知变更**，需重启节点 B 后才能通过 `preferDatabaseConfig = true` 同步。

### 4.2 三大任务底座横向对比

| 评估维度 | `ateng-boot-job-local` | `ateng-boot-job-xxl` | `ateng-boot-job-snail` |
| :--- | :--- | :--- | :--- |
| **底层依赖与中间件** | 仅 Spring `ThreadPoolTaskScheduler` + 可选 Redis 互斥锁（**零外部独立服务**） | `com.xuxueli:xxl-job-core:3.5.0`；需独立部署 `xxl-job-admin` + MySQL 调度表 | `com.aizuda:snail-job-client-starter:1.10.0` + `job-core` + `retry-core`；需独立部署 SnailJob Server + DB |
| **动态 Cron / 启停 / 手动触发** | 进程内完整支持（`LocalJobTemplate`），动态变更仅限单机，集群需补 Pub/Sub | 完整支持（经 `xxl-job-admin` 控制台或 `XxlJobAdminTemplate`） | 完整支持（经 SnailJob Server 或 `SnailJobAdminTemplate`） |
| **任务台账与执行日志持久化** | 底座内置 `InMemory*` 内存实现；**生产级管理后台须上层提供 DB 版 `JobMetadataRepository` & `JobLogStorageProvider`** | 持久化在 XXL-Job 独立调度库；本地日志文件需独立清理 | 持久化在 SnailJob 服务端库；支持 Logback 镜像上传 |
| **集群防重与分片能力** | 支持分布式互斥防重（`RedisJobClusterLockProvider`）；**不支持分片/DAG 工作流** | 支持集群路由（轮询/故障转移/分片广播）与失败告警 | 强项：支持 MapReduce 动态分片、DAG 工作流、独立分布式重试 `@Retryable` |
| **未配置/默认启用防呆** | `enabled = true`（`matchIfMissing = true`），纯内存自洽不会报错 | `enabled = true`，但执行器 Bean 带 `@ConditionalOnProperty(..., name = "admin-addresses")`（`AtengXxlJobAutoConfiguration.java:L73`），未配调度中心地址即跳过启动 | **`SnailJobEnvironmentPostProcessor.java:L52-L60` 仅当 `ateng.boot.job.snail.server` 在环境中显式配置时才桥接 `snail-job.enabled=true`**；未显式配置时不激活服务端连接（但 Java 类默认值 `server="127.0.0.1:17888"` 易造成误解，建议显式 `enabled: false`） |

### 4.3 `ateng-solid` 开箱实用选型建议

- **一期/二期默认内置“定时任务管理”模块推荐**：**采用 `ateng-boot-job-local` + 自建 DB 持久化适配器 + 轻量 Redis Pub/Sub 集群通知**。
  - **理由**：`ateng-solid` 作为开源管理脚手架强调单体/微服务轻量化“开箱即用”，强制依赖外部 XXL-Job / SnailJob Server 与第二套运维数据库会显著抬高新用户本地启动与 Docker Compose 门槛；而基于 `ateng-boot-job-local` 实现一套轻量 `sys_job` / `sys_job_log` 适配器，并复用既有 Redis `RTopic` 在 `pause`/`resume`/`updateCron`/`remove` 后广播重载信号给全集群节点，即可在**零外部新中间件**的前提下交付完整的“管理台增删改查/立即执行/日志查看 + 多实例互斥防重”。
- **重型批处理/大数据分片定位**：将 `ateng-boot-job-xxl` / `ateng-boot-job-snail` 保留为行业二开按需切换的可选执行器扩展，不默认捆绑入 `ateng-solid` 基础镜像。

---

## 5. 多方式认证候选底座能力 (`ateng-boot-social`、`ateng-boot-sms`、`ateng-boot-mail`)

### 5.1 三大模块源码结构、依赖负担与 Opt-in 安全性核查

#### (1) `ateng-boot-social`（第三方社交 OAuth2 登录）

- **POM 传递依赖负担（显著偏重/版本入侵高）**（`ateng-boot/ateng-boot-social/pom.xml:L26-L60`、`ateng-boot/pom.xml:L107,L113-L119`）：
  - 协议内核：`org.dromara.anduin:dromara-anduin:2.3.0`（JustAuth 衍生演化库）；
  - 因 `dromara-anduin` 将底座依赖声明为 `provided`，`ateng-boot-social` **直接传递引入**：
    - `com.google.guava:guava:33.4.0-jre`
    - `tools.jackson.core:jackson-databind:3.2.4`（**Jackson 3.x 字节码共存！**）
    - `org.apache.commons:commons-collections4:4.4`
    - 并推动根 POM 全局覆写 Spring Boot `3.3.13` 基线：`commons-lang3` 从 `3.14.0` 升至 `3.18.0`，`jackson-annotations` 从 `2.17.3` 升至 **`2.22`**（存在与部分传统二方包 Jackson 2.17 API 兼容性回归风险，引入前需在 `ateng-solid` 全模块跑兼容验证）；
  - HTTP 客户端：已由底座桥接为 Spring 6 原生 `RestClient`（`SpringRestClientHttpImpl`），可选复用 `httpclient5`、`ateng-boot-redis`、`ateng-boot-satoken`。
- **Opt-in 启动安全性**：
  - `AtengSocialProperties.enabled = true`（`AtengSocialProperties.java:L27`）、`AtengSocialProperties.controller.enabled = false`（`AtengSocialAutoConfiguration.java:L188`）；
  - `SocialAppFactory.java:L69-L98` 构造时不校验 `apps` 是否为空，仅按需懒解析 `appKey`；因此未配置任何第三方 `client-id`/`client-secret` 时**不会导致应用启动失败**。

#### (2) `ateng-boot-sms`（多云短信与 OTP 验证码）

- **POM 传递依赖负担（极轻）**（`ateng-boot/ateng-boot-sms/pom.xml:L20-L50`）：
  - **无 SMS4J 等重型第三方聚合 SDK**，全部云厂商驱动（阿里云/腾讯云/华为云等）基于 Spring 6 `RestClient` 纯原生 HTTP 签名直连实现；除 `ateng-boot-core` 与 `spring-web` 外无额外强制传递依赖（Redis/Servlet/Micrometer 均 `<optional>true</optional>`）。
- **核心能力与 Opt-in 风险**：
  - 原生提供 **`SmsVerifyCodeTemplate`**（`ateng-boot/ateng-boot-sms/src/main/java/io/github/atengk/boot/sms/template/SmsVerifyCodeTemplate.java:L29-L100`）：整合发送冷却、手机号+IP 滑动频控、防爆破输错冻结与原子核销防重放；
  - `SmsProperties.java:L26,L31` 默认 **`enabled = true`**、**`defaultChannel = "mock"`**，`callback.enabled = false`。
  - **安全启动隐患**：因默认 `defaultChannel = "mock"` 且 `MockSmsProvider` 自动装配（`AtengSmsAutoConfiguration.java:L73-L77`），若生产环境忘记关闭或忘配云厂商渠道而直接开放短信登录，**系统会静默使用 `MockSmsProvider` 打印日志放行或无真实送达**！接入时必须在 `application-prod.yml` 添加启动校验或禁用 `mock` 回退（如强制显式配置业务通道或关闭未开启的短信认证模式）。

#### (3) `ateng-boot-mail`（异步/事务感知邮件通知）

- **POM 传递依赖负担（轻量标准）**（`ateng-boot/ateng-boot-mail/pom.xml:L20-L78`）：
  - 强依赖仅 `ateng-boot-core` + `spring-boot-starter-mail`（`jakarta.mail-api` + `angus-mail`）；`thymeleaf-spring6`、`freemarker`、`spring-boot-starter-data-redis`、`micrometer-core` 均为 `<optional>true</optional>`。
- **Opt-in 启动安全性（最严谨）**：
  - `AtengMailAutoConfiguration.java:L83-L84` 双重守卫：`@ConditionalOnProperty(..., enabled=true, matchIfMissing=true)` + **`@Conditional(MailConfiguredCondition.class)`**；
  - `MailConfiguredCondition.java:L40-L91` 依次探测 `ateng.boot.mail.host`、`accounts.*`、`spring.mail.host`、`allow-empty-accounts=true`、`sandbox` 纯日志模式或自定义 `MailAccountProvider` Bean——**全部缺失时静默跳过整个自动装配并记 `WARN`**，绝不阻塞未配置邮箱节点的启动（注意：一旦跳过装配，上层依赖 `MailTemplate` 的业务 Bean 必须用 `ObjectProvider<MailTemplate>` 或 `@ConditionalOnBean` 弱注入，否则启动报缺 Bean）。
- **核心能力缺口（仅送信，无验证码）**：
  - 经全仓核查 `ateng-boot-mail/src/main`（无任何 `VerifyCode` / `Captcha` 类），`MailTemplate` 仅承担异步发信、模板渲染（Simple/Thymeleaf/Freemarker）、流式大附件、多账号故障转移与配额防爆。**邮箱登录验证码的生成、冷却、频控、防爆破冻结与原子校验须在 `ateng-solid` 上层基于 Redis + `MailTemplate` 自建（或抽取统一 OTP Store 同时服务邮箱与短信）**。

### 5.2 与 `ateng-solid` `AuthGrantHandler` SPI 集成接缝评估

`ateng-solid` 现有 SPI 契约（`../../../ateng-solid-server/ateng-solid-common/src/main/java/io/github/atengk/solid/common/spi/auth/AuthGrantHandler.java:L9-L25`、`AuthGrantCommand.java:L25-L80`、`../../../ateng-solid-server/ateng-solid-auth/src/main/java/io/github/atengk/solid/auth/service/AuthService.java:L138-L170`）：
- `AuthGrantHandler` 仅承担凭据核验并返回 `AuthenticatedPrincipal`；
- `AuthService#login` 统一承接 `grantType` 策略路由、登录成败全链路审计（`authAuditSupport.publishLoginFailure`/`publishLoginSuccess`）以及签发 `satoken-admin` 会话（`issueAdminSession`）。
- `AuthGrantCommand` 已通过 `@Builder.Default private Map<String, Object> extras = Collections.emptyMap()` 预留多方式登录扩展参数槽位。

**三种授权模式的接缝设计建议**：
1. **`sms`（`SmsAuthGrantHandler`）与 `email`（`EmailAuthGrantHandler`）**：
   - `AdminLoginRequest` 补充可选字段透传至 `AuthGrantCommand.extras`（如 `phone`/`email`/`code`）；
   - `Handler` 内核验验证码（分别调 `SmsVerifyCodeTemplate` / 上层邮箱验证码服务）➔ 校验租户与用户状态/角色 ➔ 返回 `AuthenticatedPrincipal`，完美复用 `AuthService` 审计与 `satoken-admin` 签发闭环。
   - **微服务架构提醒**：参考 `ateng-solid-cloud-auth/pom.xml:L17`（认证壳严禁引入持久层，用户查询走 `RemoteUserService` Dubbo RPC）。短信/邮件 OTP 发送与校验仅依赖 Redis + `RestClient`/`MailTemplate`，可直接落在 `ateng-solid-auth`（不碰 DB），或按需将邮件/短信发送下沉 `system` 服务避免敏感三方密钥暴露在多处。
2. **`social`（`SocialAuthGrantHandler`）安全接缝硬约束**：
   - **严禁启用 `ateng.boot.social.controller.enabled=true`**：内置 `SocialAuthController.java:L253` 硬编码默认 `StpUtil.isLogin()`，且未接入 `ateng-solid` 登录审计与租户防停用拦截；
   - **严禁让 `SocialAuthTemplate#login` 直接经 `SaTokenSocialSessionManager` 签发会话**：`SocialAuthTemplate.java:L915,L931` 在匹配到本地用户后会直接调用 `sessionManager.createSession(...)` 并返回 `TokenInfo`，这会**绕过 `AuthService` 的 `issueAdminSession`、`AdminLoginVO` 组装、IP/租户合法性检查与登录审计事件**！
   - **推荐集成模式**：
     - 保持 `controller.enabled: false`，容器内注册自定义 `NoopSocialSessionManager` 占位（覆盖默认 `SaTokenSocialSessionManager`）并自建 `/admin/auth/social/*` 端点；
     - 在 `SocialAuthTemplate` 仅使用其 OAuth2 `getAuthorizeUrl`、State 防重放与 `login`/`directLogin` 换码 + `bindTicket` 流程（`SocialUserDetailsService` 负责查库映射 `sys_user_social` 绑定关系），取得经第三方校验的 `userId`/`SocialUser` 后，**统一转入 `AuthService.login(grantType="social")` 由 `SocialAuthGrantHandler` 校验账号/租户状态并签发 `satoken-admin`**；
     - 同时若不希望全仓引入 `tools.jackson` Jackson 3.x 及 `guava`，需审慎评估是否将社交登录独立为可插拔可选 Maven 模块或评估是否仅针对主流微信/企微/钉钉/GitHub 轻量直连。

---

## 6. OpenAPI 文档底座能力与微服务聚合边界 (`ateng-boot-openapi`)

### 6.1 底层选型与传递依赖重量

- 源码：`ateng-boot/ateng-boot-openapi/pom.xml:L19-L52`、`ateng-boot/pom.xml:L91,L181-L186`
- 底层选型：**100% 基于官方 `org.springdoc:springdoc-openapi-starter-webmvc-ui:2.6.0`（内置 Swagger UI 5.x）**，**未集成 Knife4j**！
  - 注：`ateng-solid` 一期各配置中保留的 `knife4j.enable: false`（如 `../../../ateng-solid-server/ateng-solid-bootstrap/src/main/resources/application-prod.yml:L47-L48`）及 `ateng-boot-web` `DocDetectionHelper.java:L17-L28` 对 Knife4j 的弱探测仅为防御性兼容预留。

### 6.2 按环境彻底关闭开关与潜在泄漏风险

1. **`OpenApiAutoConfiguration` 与 `OpenApiGuardFilter` 机制**：
   - `ateng.boot.openapi.enabled=false` 时：
     - `customOpenAPI`、`GlobalHeaderCustomizer`、`SaTokenSecurityCustomizer`、分组扫描 `DynamicGroupedOpenApiRegistrar` 等 Bean 停止注册（`OpenApiAutoConfiguration.java:L63,L166-L250`、`DynamicGroupedOpenApiRegistrar.java:L50-L52`）；
     - `OpenApiGuardFilter`（`Order = Ordered.HIGHEST_PRECEDENCE + 15`，**即使 `enabled=false` 也恒定注册**，`OpenApiAutoConfiguration.java:L147-L156`）对 `/docs`、`/docs/**`、`/doc`、`/doc/**`、`/doc.html`、`/swagger-ui.html`、`/swagger-ui`、`/swagger-ui/**`、`/v3/api-docs`、`/v3/api-docs/**` 直接返回 **HTTP `404 Not Found`**（`OpenApiGuardFilter.java:L122-L126,L544-L558`）。
2. **必须叠加 `springdoc.*` 双重关闭的实证依据**：
   - 核查 `ateng-boot-openapi/src/main/resources` 确认**无 `EnvironmentPostProcessor`**：仅配 `ateng.boot.openapi.enabled=false` **不会**自动把 `springdoc.api-docs.enabled` 与 `springdoc.swagger-ui.enabled` 置为 `false`；
   - `ateng-boot-web` 的 `ProductionSanityChecker.java:L91-L97` 在检测到 `prod` Profile 且类路径存在 `springdoc` 时，会持续检查 `springdoc.api-docs.enabled` 与 `springdoc.swagger-ui.enabled` 并输出 `[SECURITY-WARN]`；且如果 `springdoc.swagger-ui.path` 被改写为非 `/swagger-ui/**` 自定义路径，`OpenApiGuardFilter` 硬编码路径白名单可能漏拦；
   - **生产铁律**：`application-prod.yml` 必须**同时显式关闭**：`ateng.boot.openapi.enabled: false` + `springdoc.api-docs.enabled: false` + `springdoc.swagger-ui.enabled: false`。

### 6.3 全局请求头、`satoken-admin` 鉴权及 `ateng-boot-web` / Sa-Token 兼容边界

1. **全局请求头注入**（`GlobalHeaderCustomizer.java:L90-L108`、`OpenApiProperties.java:L365-L380`）：
   - 默认开启 `headers.trace-id: true`（`X-Trace-Id`）与 `headers.tenant-id: true`（`X-Tenant-Id`），支持 `@IgnoreGlobalHeaders` 类/方法豁免，可通过 `headers.custom` 追加自定义请求头。
2. **`satoken-admin` 锁头与守卫模式不匹配（`G4`）**：
   - **双锁头与错头名问题**：
     - `ateng-boot-openapi` 的 `SaTokenSecurityCustomizer.java:L38,L85-L97` 通过 `SaManager.getConfig().getTokenName()` 获取全局 `tokenName`，在 `ateng-solid` 中读取结果为 **`satoken`**（而非管理端实际使用的 **`satoken-admin`**！）；
     - 同时 `ateng-boot-satoken` 在探测到 `GlobalOpenApiCustomizer` 类且 `ateng.boot.satoken.openapi.enabled=true`（`SaTokenProperties.java:L282`）时，还会装配第二个 **`SaTokenOpenApiCustomizer`**（`SaTokenOpenApiCustomizer.java:L30-L59`）。
     - **配置解法**：设置 `ateng.boot.satoken.openapi.enabled: false` 避免重复锁头；对 `ateng.boot.openapi` 则需通过自定义 `SaTokenSecurityCustomizer` Bean（`@ConditionalOnMissingBean`）或在 `ateng.boot.openapi.security-schemes` 注册 `{ key: "satoken-admin", name: "satoken-admin", type: "apiKey", in: "header", global: true }` 并将 `SaTokenSecurityCustomizer` 置空覆盖，避免接口页出现错误的 `satoken` 锁头误导联调。
   - **文档守卫 `GuardMode.SATOKEN` 不匹配**：
     - `OpenApiGuardFilter.java:L352,L375-L376` 的 `SATOKEN` 模式硬编码调用 `StpUtil.isLogin()`、`StpUtil::hasRole`、`StpUtil::hasPermission`（校验默认 `"login"` 体系而非 `"admin"`），且 Swagger UI 页面静态入口通常需先登录才能获取 Token。若 `dev`/`test` 需保护文档，应使用 `GuardMode.BASIC`、`GuardMode.TOKEN` 或 `GuardMode.IP_WHITELIST`（**不要使用 `GuardMode.SATOKEN`**）。
3. **与 `ateng-boot-web` 静态资源及 Sa-Token 路由白名单边界**：
   - **`ateng-boot-web` 兼容性**：`WebProperties.SecurityHeadersProperties` 默认 `frameOptions = "SAMEORIGIN"`、`contentSecurityPolicy = null`（`WebProperties.java:L555,L570`），`AtengWebAutoConfiguration` 未注册自定义 `WebMvcConfigurer` 拦截静态资源，与 Swagger UI 5.x 无样式/脚本冲突；
   - **Sa-Token 默认白名单缺口（极易踩坑！）**：
     - 核查 `SaTokenProperties.java:L54-L61,L142-L153`：默认 `whiteList` 与 `excludes` 仅放行 `/doc.html`、`/webjars/**`、`/swagger-resources/**`、`/v3/api-docs/**`、`/*.html`、`/*.css`、`/*.js`、`/*.ico`、`/*.png` 等，**明确遗漏了 `/docs`、`/doc`、`/swagger-ui.html`（若走 `/swagger-ui/index.html`）以及 `/swagger-ui/**`！**
     - 因 `ateng-solid` 开启了 `ateng.boot.satoken.interceptor.check-login: true`（`application.yml:L223`），若启用 `ateng-boot-openapi`，**必须**在 `dev`/`test` 环境的 `ateng.boot.satoken.white-list` 显式补充 `"/docs"`, `"/doc"`, `"/swagger-ui.html"`, `"/swagger-ui/**"`, `"/v3/api-docs/**"`，否则访问 `/docs` 重定向至 `/swagger-ui/index.html` 时会被 `AtengSaTokenInterceptor` 拦截返回 `401`。

### 6.4 多分组与 Spring Cloud Gateway 微服务聚合文档支持核查 (`G5`)

- **单服务多分组**：`DynamicGroupedOpenApiRegistrar.java:L45-L122` 完整支持按 `ateng.boot.openapi.groups[*]` 配置 `group`、`displayName`、`pathsToMatch`、`pathsToExclude`、`packagesToScan`、`packagesToExclude` 动态注册多个 `GroupedOpenApi` Bean（未配时兜底注册 `default` 全量分组）。
- **Spring Cloud Gateway 聚合现状（缺失引擎，仅存守卫）**：
  - 核查 `ateng-cloud/ateng-cloud-gateway/pom.xml:L19-L84`、`.../properties/AtengGatewayOpenApiProperties.java:L11-L66`、`.../filter/OpenApiGuardFilter.java:L50-L199` 及 `../../../ateng-solid-server/ateng-solid-cloud/ateng-solid-cloud-gateway/pom.xml:L19-L55`：
  - `ateng-cloud-gateway` **未引入 `springdoc-openapi-starter-webflux-ui` 或任何 Swagger/Knife4j 聚合依赖**；其 `ateng.cloud.gateway.openapi` 实质仅提供 `OpenApiGuardFilter` 响应式安全拦截（`DISABLED`/`BASIC`/`SA_TOKEN`/`PUBLIC` 四模，其中 `SA_TOKEN` 同样硬编码 `StpUtil.isLogin()`）与 `/docs -> /swagger-ui.html` 302 跳转（`SaTokenGatewayFilter.java:L65-L72` 已默认白名单放行 `/docs/**`、`/swagger-ui/**`、`/v3/api-docs/**`）。
  - **结论**：若需在 `ateng-solid-cloud` 经网关统一聚合 `cloud-auth` 与 `cloud-system` 接口文档，目前仅靠 `ateng-boot-openapi` + `ateng-cloud-gateway` **无法开箱自动聚合**，需在网关壳或 `ateng-cloud-gateway` 补齐 `springdoc-openapi-starter-webflux-ui` 与动态服务分组拉取配置（`/v3/api-docs/{service}` 路由代理 + `springdoc.swagger-ui.urls` 动态发现）。

---

## 7. 汇总：底座候选缺口 (`G1`~`G5`) 与 `ateng-solid` 落地防呆规范

### 7.1 客观底座能力缺口清单（供评估是否上提 `ateng-boot` / `ateng-cloud` Issue）

| 编号 | 归属底座 | 缺口现象与源码证据 | 上层临时规避 vs 底座演进建议 |
| :---: | :--- | :--- | :--- |
| **`G1`** | `ateng-boot-flyway` | 仅按 DataSource 路由（`SingleDataSourceFlywayTargetResolver.java:L138-L150`），不支持同库多个可插拔扩展模块各自持有独立 `locations` 与 `flyway_schema_history_*` | 上层可暂用不注册 `@Bean Flyway` 的模块独立 `DatabaseInitializer`；长期建议底座新增 `FlywayModuleRegistration` SPI |
| **`G2`** | `ateng-boot-realtime` | `SaTokenRealtimeAuthProvider.java:L33,40,51` 硬编码默认 `StpUtil`；`RealtimeSaTokenListener.java:L86-L97` 忽略 `loginType` 且未拆分 `tenantId_userId` | 上层可用 `@ConditionalOnMissingBean` 覆盖两个 Bean 适配 `"admin"` 体系；长期建议底座新增 `auth.login-type` 配置支持多账号体系 |
| **`G3`** | `ateng-boot-job-local` | `LocalJobRegistry.java:L335-L425` 变更仅作用于当前节点 JVM，无集群广播通知同步 | 上层可在 DB 持久化适配器上叠加 Redis `RTopic` 广播同步；长期建议底座内置可选 `ClusterSyncListener` |
| **`G4`** | `ateng-boot-openapi` | `SaTokenSecurityCustomizer.java:L85-L97` 仅读全局 `tokenName`；`OpenApiGuardFilter.java:L352` `SATOKEN` 模式硬编码 `StpUtil` | 上层覆写 `SaTokenSecurityCustomizer` / 配 `security-schemes` 为 `satoken-admin` 且禁用 `SaTokenOpenApiCustomizer`、禁用 `SATOKEN` 守卫模式 |
| **`G5`** | `ateng-cloud-gateway` | 有 `OpenApiGuardFilter`（同样硬编码 `StpUtil`）但无 `springdoc-openapi-starter-webflux-ui` 及微服务聚合器 | 微服务统一文档门户需引入 `springdoc-webflux-ui` + 网关路由转发 `/v3/api-docs/{service}`，或向 `ateng-cloud-gateway` 提增强 |

### 7.2 `ateng-solid` 引入上述扩展底座的强制防呆检查项（Preventive Checklist）

1. **Opt-in 安全门禁**：凡引入默认 `enabled=true` 的 `ateng-boot-realtime`、`ateng-boot-sms`、`ateng-boot-openapi`、`ateng-boot-job-local`、`ateng-boot-social`，必须在 `application.yml` / `application-prod.yml` 显式声明环境开关；**严禁在 `prod` 环境保留 `sms.default-channel: mock`、`realtime.cors.allowed-origins: [*]` 或仅关 `ateng.boot.openapi.enabled` 而不关 `springdoc.*`**。
2. **存储守卫解耦**：启动附件中心前，优先重构 `AvatarStorageHelper` 持有独立头像 `StorageGuard`，释放全局 `ateng.boot.storage.guard` 供通用附件校验，并在 S3 预签名直传 Confirm 环节强制复核文件大小与扩展名。
3. **依赖纯净度守卫**：`ateng-boot-social` 会引入 Jackson 3.x（`tools.jackson.core`）、Guava 并全局提升 `jackson-annotations:2.22` / `commons-lang3:3.18.0`，建议按需独立模块装配并在引入时强制验证全仓 JSON 序列化、Excel、Dubbo 序列化回归测试。
