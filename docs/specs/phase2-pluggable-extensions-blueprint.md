# 第二阶段演进战略与首波可插拔扩展架构蓝图 (Phase 2 Blueprint)

> **阶段定位**：`Blueprint ➔ Spec ➔ Ticket`（依据 [`AGENTS.md`](../../AGENTS.md) 重型任务门禁）。本文档为 `ateng-solid` 第二阶段战略决策与 Wave 1 架构蓝图唯一汇总真源；**详细实施规格（Spec）、高保真交互原型、`ready-for-agent` 编码工单与业务代码实现均在本文档下游另行拆解推进**。
>
> **关联路线图与决策真源**：[`atengk/ateng-solid#118`](https://github.com/atengk/ateng-solid/issues/118)（含前置单 [`#119`](https://github.com/atengk/ateng-solid/issues/119) ~ [`#126`](https://github.com/atengk/ateng-solid/issues/126)） · [Wave 2 架构蓝图](./phase2-wave2-extensions-blueprint.md)（[`#159`](https://github.com/atengk/ateng-solid/issues/159)） · [`ADR-0005`](../adr/0005-kernel-plus-pluggable-extensions.md) · [`ADR-0008`](../adr/0008-scaffold-customization-and-agent-handoff.md) · [`contracts.md`](../agents/contracts.md) · [`foundation-enhancements-checklist.md`](./foundation-enhancements-checklist.md)

---

## 1. 战略原则、领域术语与前置依据

### 1.1 四大演进硬原则

1. **先纵后横（Vertical before Horizontal）**：优先在现有三大业务子仓（`ateng-solid-server`、`ateng-solid-admin-web`、`ateng-solid-admin-web-vben`）跑通真实可插拔扩展全链路闭环，再按序启动新终端子项目（`mp`、`portal-web`、`app`、`desktop`）。
2. **真实业务驱动底座选型（拒绝盲目验证底座）**：锚定目标场景为**通用企业管理系统 / B2B 内部平台 / 轻量 SaaS 后台（单体起步为主、按需平滑切 `ateng-cloud` 微服务、高频配合 AI Agent 二开）**；任何能力与底座模块的引入均须源自真实业务刚需，严禁为了“验证/打卡”底座组件而强行塞入低频重依赖。
3. **双层按需可选与严格可插拔（Opt-in Pluggability）**：全部第二阶段新增扩展必须同时满足两层可选，严禁强行启用：
   - **装配期裁剪（开发者层）**：可按需增减 Maven 依赖与前端扩展目录，并在 `customize.sh --mode full` 一键物理剪除未选扩展（零依赖、零建表、零冗余前端 Chunk、零遗留菜单）；
   - **运行期开关（运维/用户层）**：默认全部关闭（`ateng.solid.ext.<id>.enabled=false`），关闭时不装配 Controller、独立 Flyway 迁移、调度器、实时通道及菜单插槽。
4. **双轨管理端分层同步（Dual-Admin Parity）**：通用企业业务扩展须同时落地自研端（`ateng-solid-admin-web`）与生态端（`ateng-solid-admin-web-vben`）；仅当确因真实场景引入 `ateng-ui` 专有重组件能力时，方按 [`ADR-0010`](../adr/0010-dual-admin-web-vben-architecture.md) 界限限定单落自研端。

### 1.2 三分类规范术语与调研基线

- **内核增强（Kernel Enhancement）**：直接夯实认证、RBAC、租户、多库与双端壳核心稳定性与安全性的改动（不可插拔）。
- **可插拔扩展（Pluggable Extension，`ext-*`）**：在现有子仓内遵循全链路插拔规范接入的独立业务/工具模块（后端 `ateng-solid-ext-<id>` + 前端 `src/modules/ext-<id>/`）。
- **新终端子项目（New Client Sub-Repo）**：独立建仓的新端消费端工程（`mp`、`portal-web`、`app`、`desktop`），端间零私有前端共享包。
- **一手调研实证依据**：
  - 后端底座实况与缺口锚点：[`phase2-boot-1.2.1-extension-capabilities.md`](./_research/phase2-boot-1.2.1-extension-capabilities.md)（R1 / `#119`）
  - 双轨前端、Cloud 约束与脱壳接缝：[`phase2-pluggable-wiring-and-cloud-constraints.md`](./_research/phase2-pluggable-wiring-and-cloud-constraints.md)（R2 / `#120`）

---

## 2. 全链路可插拔扩展架构规范（9 项核心契约）

全链路设计已收敛写入 [`ADR-0005`](../adr/0005-kernel-plus-pluggable-extensions.md) 第 2.1 节，跨越前端双轨、认证能力探测、单体/Cloud 双态、独立 Flyway、ArchUnit 守卫与 `customize.sh` 裁剪全链路：

```mermaid
flowchart LR
    subgraph Web["双轨管理端（零共享包）"]
        MOD["src/modules/ext-&lt;id&gt;/<br/>views/ext/&lt;id&gt;/... + SolidSlotRegistry"]
        PROBE["登录前 GET /admin/auth/login-config (仅登录能力)<br/>登录后 AdminProfileVO.enabledExtensions"]
    end

    subgraph Server["ateng-solid-server（同源双装配）"]
        SPI["ateng-solid-common<br/>SolidExtensionDescriptor SPI (enabled=true 注册)"]
        AUTH["bootstrap 单体 / cloud-auth + cloud-system 并集<br/>/admin/ext/&lt;id&gt;/** · 110000~199999 · 50000~89999"]
        FLYWAY["独立 FlywayModuleRegistration (B35)<br/>db/migration/ext_&lt;id&gt;/{vendor}/ + flyway_schema_history_ext_&lt;id&gt;"]
    end

    subgraph Prune["脱壳裁剪 &amp; 容器"]
        MAN["scripts/customize/extensions-manifest.mjs<br/>SCHEMA_VERSION = '1.2' + guards.mjs 预排除"]
    end

    PROBE -->|驱动插槽显隐与认证策略| MOD
    MOD -->|"/admin/ext/** (satoken-admin, X-Tenant-Id)"| AUTH
    SPI --> AUTH
    AUTH --> FLYWAY
    MAN -.->|"--mode full 物理裁剪"| MOD
    MAN -.->|"--mode full 物理裁剪"| AUTH
```

1. **双层 Opt-in 开关规范**：所有官方扩展配置总开关收口为 `ateng.solid.ext.<id>.enabled`，代码与默认配置（含 `application.yml` 与 `deploy/compose/.env.example`）**统一默认为 `false`**（仓库 `dev` 环境可按需局部开启联调）；关闭时跳过 Controller、独立 Flyway 迁移、后台任务与实时端点装配。
2. **极简能力探测接缝与最小暴露面**：
   - 新增匿名只读接口 `GET /admin/auth/login-config`，**仅暴露登录前最小能力面**（`tenantEnabled`、`captchaEnabled`、`enabledGrantTypes` 及仅显式标记 `exposeBeforeLogin=true` 的登录扩展元数据；Wave 1 不暴露 `file`/`notice`/`openapi` 等后台能力，Cloud 态登录页零跨服 Dubbo 依赖）；
   - 原有 `GET /admin/auth/captcha` **保持 100% 向后兼容**；
   - `GET /admin/auth/info`（`AdminProfileVO`）增量新增 `enabledExtensions: List<String>`（空集合兜底 `[]`），多租户下结合登录人**归属租户（`ownerTenantId`）套餐**与运行态边界（如 `ext-openapi` 仅单体态返回）收敛，驱动顶栏与个人中心插槽。
3. **`SolidExtensionDescriptor` 单源 SPI 与 Cloud 跨壳并集**：在 `ateng-solid-common` 定义 `SolidExtensionDescriptor`（含 `default boolean exposeBeforeLogin() { return false; }`，仅 `enabled=true` 时注册 Bean）；在 `ateng-solid-system-api` 暴露 `system` 侧已启用扩展查询；单体直接内存收集，Cloud 态由 `ateng-solid-cloud-auth` 收集本壳并经 Dubbo 与 `ateng-solid-cloud-system` 求并集，采用 **Fail-Open 降级**（Dubbo 拉取失败仅记 `WARN` 并返回本壳集合、不缓存失败结果、不阻断登录；成功结果按短 TTL 如 `60s` 本地缓存）。
4. **同库多扩展独立多方言 Flyway（零补丁原则）**：依据 [`ADR-0004`](../adr/0004-foundation-driven-framework-coevolution.md)，将同库多模块迁移（`FlywayModuleRegistration` SPI + 独立历史表 `flyway_schema_history_ext_<id>`）提交至 `ateng-boot-flyway`（[`B35`](https://github.com/atengk/ateng-boot/issues/1198)）；每个有库扩展自持 `classpath:db/migration/ext_<id>/{vendor}/`（MySQL / PostgreSQL 严格对称），独立历史表自动登记进多租户 `ignore-tables`。
5. **确定性种子号段、菜单三前缀隔离、管理态隐藏与历史授权保护**：`< 100,000` 号段划定 **`50000 ~ 89999`** 归官方扩展专用（每扩展分配 `1000` 连续 ID，统一涵盖菜单、字典、参数种子；**`90000 ~ 99999`** 预留行业二开 `biz-*`）；扩展通过自身 Flyway 幂等写入 `sys_menu`（**零改动内核 `sys_menu` 结构及 `V1.0.1__system_init_seed.sql`**），按语义挂入既有内核一级目录或自带 `/ext/<id>` 一级目录；菜单归属采用 **`path` 前缀 `/ext/<id>`、`component` 前缀 `ext/<id>/` 与 `perms` 前缀 `ext:<id>:` 三前缀联合判定**（覆盖自带顶级 `M` 目录），在运行期（`RemotePermissionServiceImpl`）与管理态三树（菜单管理、套餐勾选树、角色授权树）**一致隐藏**未启用扩展节点，并对无可见子菜单的 `M` 空目录执行递归剪枝；**套餐与角色写操作落库时自动合并保留库中既有且归属“当前停用扩展”的绑定 ID**（不计入 `menuShrunk`、不触发跨租户清理），保证停用隐身、重开无损恢复。
6. **后端模块命名、错误码分段与 Cloud 归口三壳**：统一模块名 `ateng-solid-ext-<id>`、根包 `io.github.atengk.solid.ext.<id>..`，仅向内依赖 `common`、`system-api` 及对应按需底座，并纳入 `ArchitectureGuardTest` 规则 13 与规则 16 守卫；6 位错误码划定 **`110000 ~ 199999`** 归官方扩展域（每扩展 `1000` 码段），**`200000+`** 预留给行业二开 `biz-*`；Cloud 态默认归口挂载至 `ateng-solid-cloud-auth`（无库认证 SPI）与 `ateng-solid-cloud-system`（有库持久化与后台控制台），维持精简三壳拓扑（同步放宽或动态化 `CloudSystemArchitectureGuardTest` 对 `EXPECTED_DUBBO_FACADE_COUNT` 的硬断言），仅高隔离引擎例外单拆服务壳；`cloud-gateway` **不设笼统 `/admin/ext/**` 通配路由**，改为每扩展显式声明独立路由条目（如 `solid-ext-file`、`solid-ext-notice-stream`、`solid-ext-notice`）并统一纳入 `extensions-manifest.mjs` `gatewayRouteIds` 管理。
7. **匿名白名单双端显式登记红线**：扩展新增匿名端点时，必须同步登记至下游 `@Anonymous`/白名单 SPI、`ateng-solid-cloud-gateway` `exclude-paths`（含 Nacos 模板）以及 `extensions-manifest.mjs`。
8. **双轨前端对称扩展契约**：严守零前端共享包红线，两端扩展分别内聚于 `ateng-solid-admin-web/src/modules/ext-<id>/` 与 `ateng-solid-admin-web-vben/apps/web-solid/src/modules/ext-<id>/`，严禁核心源码或 barrel 文件静态 `import` 具体扩展；动态页面视图约定 **`ext/<id>/<page>/index`**（两端补齐 `../modules/*/views/**/*.vue` 扫描，并修复 VBen `normalizeComponentPath` 硬剥 `^/views` 与模块语言包扫描接缝）；仅在 **`login-extra`**（登录扩展区）、**`header-right`**（顶栏右侧工具位）、**`profile-tab`**（个人中心页签）3 处核心壳挂接轻量异步 `SolidSlotRegistry`。
9. **`customize.sh` 声明式扩展裁剪边界与默认策略**：详见 [`ADR-0008`](../adr/0008-scaffold-customization-and-agent-handoff.md) 第 2.3 节扩展声明式裁剪条款——根仓新增同步分发至各子仓的 `extensions-manifest.mjs`（`SCHEMA_VERSION = '1.2'`，向下兼容 `1.1`），`guards.mjs` `captureFoundationSnapshot` 在采集前跳过待裁剪扩展目录与专属扩展底座引用；**仅 `--mode full` 支持物理剪除扩展源码，`--mode brand` 仅调整运行期 `enabled` 默认值**；非交互 CLI 未传 `--extensions` 或消费 `1.1` 旧清单时缺省保留全部官方扩展（`all` 防误删），`--interactive` 交互向导与 `project-customize` Skill 必问勾选且默认全不选（`none`，极简纯内核起步）。

---

## 3. 第二阶段纵向演进分波次路线图与价值裁剪结论

依据 [`#122`](https://github.com/atengk/ateng-solid/issues/122) 及增补评审，对候选能力执行真实价值筛选与分波次编排：

| 归属波次 | 扩展标识 / 事项 | 底座选型与核心承载 | 前置门禁与主要约束 |
| :--- | :--- | :--- | :--- |
| **Wave 1**（首波落地） | **`ext-file`** | `ateng-boot-storage`（S3/RustFS 优先 + `local` 自动降级） | `B35` + `B40`；头像守卫先解耦；零新增外部中间件（复用已有存储） |
| **Wave 1**（首波落地） | **`ext-notice`** | 自建 DB 双表 + 可选 `ateng-boot-realtime`（仅 SSE）+ 预留通道 SPI | `B35` + `B36`（SSE 启用时，含 `B41` 登记跟进）；`enabled=false` & `realtime-enabled=false`；网关双独立 Route 超时覆写 |
| **Wave 1**（首波落地） | **`ext-openapi`** | `ateng-boot-openapi` + 双轨后台内嵌同源 iframe 自动鉴权（方案 B1） | `B37`；零 DB 表零种子；`prod` 三重物理熔断 |
| **Wave 2**（二波演进 · 详规待 `Spec 7B`） | **`ext-job-local`** | `ateng-boot-job-local` + `ext_job` / `ext_job_log` 平台全局双表 + 白名单 `SolidLocalJobHandler` | 阻塞依赖 [`B38`](https://github.com/atengk/ateng-boot/issues/1206)（轻量 `StringRedisTemplate` Pub/Sub 同步 + 4 项生产修补）；单开关 `EnvironmentPostProcessor` |
| **Wave 2**（二波演进 · 详规待 `Spec 7A`） | **`ext-auth-otp`** | `ateng-boot-sms` + `ateng-boot-mail` + 领域内聚通用 `OtpCodeStore` | 首波可优先推进（`B45`/`B46` 并行）；禁生产 `mock` 熔断；直挂 `cloud-auth` + `login-tab` |
| **Wave 2**（二波演进 · 详规待 `Spec 7C`） | **`ext-auth-social`** | `ateng-boot-social`（重构后 7 类平台纯 `RestClient` 适配器） | **强阻塞门禁 [`B39`](https://github.com/atengk/ateng-boot/issues/1207)** 与 `Spec 7A` 认证深接缝；三切片拆壳（`api`/`auth`/`storage`）+ 显式 `bindTicket` |

### 明确裁出范围（Out of Scope）

以下能力经价值评估判定在目标场景下冗余、低效或与既有定位冲突，**不纳入第二阶段建设**：
1. **服务 / JVM 监控页与 `ext-cache-ops` 受控缓存治理页**：专业运维监控坚守 `ADR-0007` 独立管理口（`29100~29102` + Prometheus/Grafana），且实测 `ateng-boot-redis` Caffeine L1 未开启 `recordStats()`，在业务后台自建简化看板投入产出比低；
2. **`ateng-cloud-gateway` OpenAPI 网关聚合**：`ateng-cloud-gateway v1.1.1` 仅含守卫与重定向，研发期接口联调由各服务直连 `ext-openapi` 满足，不做网关聚合；
3. **重型与低频底座模块**：`ateng-boot-datasource`（动态多数据源物理分库）、低代码表单/可视化流程/大屏（`form-designer-vue` / `flow-vue`）、AI 对话套件（`ateng-boot-ai` / `ai-chat-vue`）、分布式事务（`ateng-cloud-seata`）、支付（`ateng-boot-pay`）、`@atengk/monitor` 及传统模板代码生成器；
4. **Wave 1 期间提前建仓新终端**：`mp` / `portal-web` / `app` / `desktop` 延后至纵向扩展稳定后另启阶段；
5. **`ext-job-snail`（SnailJob 分布式任务与重试官方扩展）**：经 R1 一手源码实证（[`#160`](https://github.com/atengk/ateng-solid/issues/160) / [`#165`](https://github.com/atengk/ateng-solid/issues/165)），开源 `vsj1.10.0` 无原生 SSO/OIDC 免登、上游 OpenAPI 拦截器未挂载且客户端引入重依赖与外置 30+ 表服务端，不符合脚手架轻量化定位，正式移出官方扩展清单（保留底座通用修复 [`B47`](https://github.com/atengk/ateng-boot/issues/1210)）。

> **Wave 2 蓝图已独立定稿收口**：`ext-auth-otp`、`ext-job-local`、`ext-auth-social` 全量架构契约、共享内核深接缝、全局配额及 `Spec 7A ~ 7C` 实施顺位详见 [`phase2-wave2-extensions-blueprint.md`](./phase2-wave2-extensions-blueprint.md)。

---

## 4. Wave 1 首波三项可插拔扩展架构蓝图

### 4.1 标杆扩展 `ext-file`（文件与附件管理中心）

- **模块与配额边界**：
  - 模块坐标 `ateng-solid-ext-file`（`io.github.atengk.solid.ext.file..`），仅向内依赖 `common`、`system-api`（受 `ArchitectureGuardTest` 规则 18 守护），Cloud 态归口挂载至 `ateng-solid-cloud-system`；
  - 6 位错误码段 **`110000 ~ 110999`**（`ExtFileResultCode`：`110001 ~ 110009`）；确定性种子号段 **`51000 ~ 51999`**（挂入既有内核目录 `2000 基础配置` 下的 **`51000 文件管理`**，路由 `/ext/file`、视图 `ext/file/index`，按钮权限 `51001 ext:file:list`、`51002 ext:file:upload`、`51003 ext:file:download`、`51004 ext:file:delete`，不设 `ext:file:update`）；
  - 静态枚举字典 `FileAccessLevelEnum`（`fileAccessLevel`）与 `FileCategoryEnum`（`fileCategory`）；
  - 作为 `extensions-manifest.mjs`（`id: "file"`）首条裁剪验证标杆，Cloud 网关声明独立路由 `solid-ext-file`（`/admin/ext/file/**` ➔ `lb://ateng-solid-cloud-system`，单独覆写 `metadata.response-timeout: 60000`）。
- **头像守卫解耦与白名单安全底线**：彻底移除内核 `AvatarStorageHelper` 对全局 `StorageGuard` Bean 的注入，硬锁`头像独立守卫边界`（最大 `2MB`、仅 `[jpg, jpeg, png, webp]` + 魔数校验，随内核永久保留不因扩展裁剪回退）；全局 `ateng.boot.storage.guard` 放宽至 `500MB` 高危黑名单兜底；`ext-file` 内置独立白名单（默认 21 项安全扩展名，配置启动校验硬拦截 `svg`/`html`/`htm`/`xhtml`/`xml`/`js`/`mjs`/`jsp`/`aspx`/`php`/`sh`/`bat`/`ps1`/`exe`/`jar` 等高危后缀）+ `confirm` `8KB` 魔数一致性校验。
- **S3 / RustFS 优先三态自适应上传协议与模式覆写**：
  1. 提供 `ateng.solid.ext.file.upload-mode`（默认 `AUTO`：按驱动类型裁决 S3 直传或本地原始流代理；支持显式设为 `SERVER_PROXY` 强制服务端中转，适配 S3 仅在内网可达的封闭部署）；`POST /admin/ext/file/upload/init` 校验 `fileSize >= 1`（拦截 `0` 字节返回 `110003`）、允许白名单与容量边界后，按 `{private|public}/{tenantId}/{yyyy}/{MM}/{dd}/{uuid32}.{ext}` 生成对象键并签发**上传会话令牌 `uploadToken`**（启用 Redis 时强制走分布式会话 + Lua 原子抢占 `2h` TTL，Redis 故障严格 Fail-Closed 返回 `110008`；仅显式关闭/未装配 Redis 时退回有界内存会话；会话强绑定发起时**工作租户视角 `tenantId` 与 `userId`**，切换租户再调 `proxy`/`confirm`/`abort` 一律失效返回 `110004`）：
     - **`PRESIGNED_SINGLE`**（`AUTO` + `s3` 驱动且 `< 20MB`）：依托 [`B40`](https://github.com/atengk/ateng-boot/issues/1200) 签发绑定 `presignEndpoint` 与 `contentLength` 的预签名 `PUT` URL（直传响应剔除浏览器禁用头 `Content-Length`，前端直连不带 `satoken-admin` / `X-Tenant-Id`）；未完成 `/confirm` 遗留的孤儿对象可由 `/abort` 主动清理或交由对象存储生命周期策略兜底（不建上传临时表）；
     - **`PRESIGNED_MULTIPART`**（`AUTO` + `s3` 驱动且 `>= 20MB`，分片大小 `part-size >= 5MB` 默认 **`5MB`**，全局单文件默认上限 `500MB`）：初始化分片上传并一次性签发 `1..totalParts` 分片预签名 URL；
     - **`SERVER_PROXY`**（`local` 驱动或显式覆写）：统一经受 `@SaCheckPermission("ext:file:upload")` 与 `ExpectedLength` 有界计数流保护的 **`PUT /admin/ext/file/upload/proxy/{uploadToken}/{partNumber}`**（`Content-Type: application/octet-stream` 分片原始二进制流代理，**严禁标注 `@OperateLog`**；分片上限 **`<= 8MB`** 推荐 **`5MB`** 适配前端 Nginx `15m` 载荷与 S3 对齐，单片 `totalParts == 1` 直接落盘免建分片临时目录），**零放宽全局 `spring.servlet.multipart.max-file-size: 5MB` 防线**，并显式保持 `ateng.boot.storage.local.upload-endpoint-enabled: false`（封死底座无业务归属权校验的内置旁路接口）。
  2. **`POST /admin/ext/file/upload/confirm` 强制四步闭环安全闸**（并发抢占防重入；第 ②~④ 步或入库任一异常立即 Fail-Closed 删除对象/中止分片并销毁会话）：
     - ① 校验 `uploadToken` 归属当前 `tenantId` 与发起人 `userId` 并原子抢占确认态；
     - ② 若为分片模式，由后端调用 `completeChunkedUpload`（S3 内部主动 `listParts` 合并，**消除对浏览器响应 `ETag` 暴露 CORS 头的强依赖**）；
     - ③ 调用对象存储 `getMetadata` 核验真实落盘字节数与初始化申报严格一致且未超限；
     - ④ 通过 `storage.download(path, 0, Math.min(actualSize, 8192))` 读取对象前 `8KB` 字节（Byte-Range）交由独立魔数守卫完成头字节嗅探与脚本伪装拦截（规避全文件回拉内存 OOM）。
- **不可变附件台账、公开直链降级与租户级权限治理（防多端埋坑）**：
  - 仅建单表 `ext_file`（继承 `BaseLogicEntity` + `TenantAware<Long>`，联合唯一索引 `uk_ext_file_object_key_deleted`，冗余快照 `upload_user_name`、记录 `etag`、**不设 `sha256` 列**；无跨记录内容寻址引用计数，每条记录独占对象键；作为**不可变附件台账**不提供编辑接口与在线切换 `PRIVATE ↔ PUBLIC`；预留可选 `biz_type`/`biz_id` 弱关联字段；同租户内按 `ext:file:{list,upload,download,delete}` 功能权限统一治理，不强制叠加上层 `@DataScope`）；
  - Day 1 强制区分 `access_level`（`PRIVATE` / `PUBLIC`）与物理前缀隔离（`private/{tenantId}/...` 与 `public/{tenantId}/...`）：`GET /admin/ext/file/{id}/access-url` 与 `GET /admin/ext/file/{id}/text-preview` 统一受 **`ext:file:download`** 权限保护；访问链接接口返回 `FileAccessUrlVO`（显式携带 `urlType: PUBLIC_DIRECT | PRESIGNED` 及 `expireAt`）——`PRIVATE` 永久输出短效预签名链接，`PUBLIC` 仅在非 `local` 驱动且显式配置独立 `public-base-url`（不隐式复用 `ateng.boot.storage.s3.domain`）时输出 `PUBLIC_DIRECT`，否则执行**公开直链降级**返回 `PRESIGNED`；
  - 批量删除 `DELETE /admin/ext/file/{ids}` 限制单批上限 `50`（超限返回 `110009`，含无效或跨租户 ID 整批拒删返回 `110001`），事务内逻辑删除 + 提交后 `deleteBatchAfterCommit` 异步物理清理对象存储实体（兼容多租户软删不跨表级联基线）。
- **双轨原生轻量预览安全与容器/对象存储前置**：自研端与 VBen 端均遵循`1440px` 列宽预算与默认隐藏列收敛，内聚实现 2 文件 / 3 分片并发队列（支持 `abort` 取消、重试与切租户自动中止），内建图片、`iframe` PDF 与 `<pre>` 纯文本（仅 `txt`/`csv`/`md`/`json` 且 `<= 2MB` 转义渲染，严禁 `v-html`）原生预览（零引入重型 Office/Canvas 预览库）；S3/RustFS 存储桶须按运行文档配置允许源站跨域的 CORS 规则（`PUT`、`GET`、`HEAD`、`Access-Control-Allow-Origin`、`ETag` 可选）。

### 4.2 扩展 `ext-notice`（通知公告 / 站内信 + 可选 SSE）

- **模块与配额边界**：
  - 模块坐标 `ateng-solid-ext-notice`（`io.github.atengk.solid.ext.notice..`），Cloud 态归口挂载至 `ateng-solid-cloud-system`；
  - 6 位错误码段 **`111000 ~ 111999`**；确定性种子号段 **`52000 ~ 52999`**（挂入 `2000 基础配置` 下的 **`52000 通知公告`**，路由 `/ext/notice`、视图 `ext/notice/index`，按钮权限 `ext:notice:list`、`create`、`update`、`publish`、`revoke`、`delete`）；
  - 多租户套餐、观察态与零菜单隔离边界：多租户开启时，**个人侧通知能力**（`AdminProfileVO.enabledExtensions` 是否含 `"notice"` 及 `/admin/ext/notice/{inbox/**,unread-count,stream}` 接口准入校验）按登录人**归属租户（`ownerTenantId`）套餐**是否含 `ext-notice` 节点判定——归属 `"0"` 的平台超管恒定有效，切租户进入**跨租户观察态**时顶栏铃铛、个人收件箱与 SSE 始终锁定归属租户 `"0"` 保持不断连；管理侧 `/ext/notice` 菜单与管理接口仍按**工作租户（`effectiveTenantId`）套餐 + `ext:notice:*` 权限**控制；租户套餐包含后（或单租户模式下），该租户所有已登录非零菜单用户默认享有顶栏铃铛、下拉抽屉、个人收件箱 **`/ext/notice/inbox`**（`ext/notice/inbox/index`）与 SSE 能力，而无任何有效业务菜单的账号继续受 `零菜单安全隔离` 锁定 `/403` 不可绕过；
  - 作为全链路首个接入 **`header-right`** 异步插槽的扩展；在 `extensions-manifest.mjs` 注册为 `id: "notice"`。
- **三层自定义发信能力与业务不变量（仅内部管理域聚焦）**：
  1. **后台 UI 发信（`ANNOUNCEMENT` 公告 / `MESSAGE` 站内信）**：体裁与投递范围正交（UI 仅做默认引导）；正文统一采用纯文本存储与前端 `white-space: pre-wrap` 安全渲染（严禁存储及渲染原始未过滤 HTML，Wave 1 不引入 Markdown 解析库防 XSS 与双端依赖膨胀），支持级别分类（普通/重要/紧急）；可选跳转锚点 `bizUrl` 须经前后端双校验**仅允许站内相对路由**（单 `/` 开头，严禁 `//`、`..` 与 `javascript:`/`data:`/`http:`/`https:` 等协议头）；支持 `DRAFT`/`SCHEDULED`/`PUBLISHED`/`REVOKED` 生命周期——仅 `DRAFT`/`SCHEDULED` 可编辑、仅 `DRAFT`/`REVOKED` 可删除；Wave 1 定时发布采用内置轻 `@Scheduled`（如 `30s` 间隔）+ DB 原子 CAS（`SCHEDULED -> PUBLISHED`，零依赖 Wave 2 任务模块），提交预检后到期切租户实时解析（若超限退回 `DRAFT` 记 `fail_reason` 防死循环，`0` 人正常发布），`SCHEDULED` 触发前可退回 `DRAFT` 或修改，**`REVOKED` 为终态**（撤回后立即从全体收件人收件箱与未读数隐藏，禁止直接编辑撤回记录再重发以防篡改历史回执，需重发走前端复制新建）；投递对象支持 **`ALL`**（严格限定**当前租户内全体在职用户**，禁止跨租户广播）、**`DEPT`**（按部门，联动子树 `ancestors` 含子部门）、**`ROLE`**（按角色）、**`USER`**（指定用户），定向人群经 `ateng-solid-system-api` 新增只读收件人解析接口跨单体/Dubbo 解析（后台在 `ext-notice` 暴露受 `ext:notice:create|update` 保护的只读目标选择器，解耦系统用户列表权限），展开去重人数上限默认 **`5000`**（可配置，超限 **Fail-Fast 拒绝发布并提示改用 `ALL`**）；已读统计口径区分：定向投递精确展示 `已读数 / 投递总数`，`ALL` 公告主指标展示 **`已读人数` + `全员` 标签**（可附发布快照 `snapshot_recipient_count` 作参考，不强算易倒挂比率），管理端回执明细对 `ALL` 仅分页展示已读人员回执；
  2. **业务后端编程接口**：Wave 1 将 `NoticeSendService` 先内聚在 `ateng-solid-ext-notice` 内部（不提前拆空壳 `ext-notice-api`），待 Wave 2 出现真实跨模块/跨服触发源（如任务告警）时再独立抽离 `-api` 与 Dubbo 门面；
  3. **多通道 SPI 预留**：定义轻量 `NoticeChannelSender` SPI 内聚于 `ateng-solid-ext-notice`，Wave 1 仅自带内置站内信通道，后续可独立挂载 `ateng-boot-notification`、邮件或短信通道而不污染主表与核心依赖。
- **混合双表建模防写爆**：
  - 主表 `ext_notice` + 回执表 `ext_notice_receipt`（含唯一防重索引 `uk_ext_notice_receipt_pair` `(tenant_id, notice_id, user_id)`）；
  - 定向投递（`DEPT` / `ROLE` / `USER`）发布后异步分批写入回执；全员公告（`ALL`）**零扇出写爆**，收件箱与未读数通过 `LEFT JOIN` 动态聚合且仅纳入 **`publish_time >= currentUser.createTime`** 的有效 `ALL` 公告，在首次已读/隐藏时惰性幂等补写回执记录。
- **双级开关与仅 SSE 实时推流（独占收口）**：
  - 主开关 `ateng.solid.ext.notice.enabled=false` 控制整套模块装配；子开关 `ateng.solid.ext.notice.realtime-enabled=false` 独立控制 SSE 通道，且**显式关闭 WebSocket**（仅开放轻量 SSE，拒绝多全双工信道复杂性）；Wave 1 不提前拆空壳 `ext-realtime` 模块，由 `ext-notice` 独占承载 `ateng-boot-realtime` SSE 端点以确保裁剪时净除全部依赖；
  - 当实时开关关闭或前端断线降级时，仅在登录成功、超管切租户、窗口重获焦点及可控间隔同步 `GET /admin/ext/notice/unread-count`（零激进高频轮询风暴）；
  - 开启 SSE 后开放 `GET /admin/ext/notice/stream`：依赖 `ateng-boot-realtime` + [`B36`](https://github.com/atengk/ateng-boot/issues/1199) + Redisson `RTopic` 集群分发（并配合 `idle-timeout=35m` 与前置参数防伪造 `HandlerInterceptor` 兜底跟进 [`B41`](https://github.com/atengk/ateng-boot/issues/1202)）；前端使用模块级会话作用域单例封装原生 **`fetch` + `ReadableStream`** 手动消费 SSE 并通过标准 Header 携带 `satoken-admin` 与锁定归属租户的 `X-Tenant-Id`（**严禁把 Token 放入 URL Query，零额外匿名网关白名单风险**，且忽略切租户瞬态抖动防断连）；后端每 `25s` 发送 `:keepalive` 保活心跳，Cloud 网关通过独立路由 `solid-ext-notice` 与高优先级长超时路由 `solid-ext-notice-stream` 单独覆写长超时响应策略以突破全网默认 `10s` 截断。

### 4.3 扩展 `ext-openapi`（开发期接口文档开关 · 方案 B1 后台内嵌自动鉴权）

- **极简定位（零入侵负担）**：**零数据库表、零 Flyway 脚本、零 `sys_menu` 种子、零业务错误码段**；后端模块 `ateng-solid-ext-openapi` 默认 `ateng.solid.ext.openapi.enabled=false`。
- **生产环境三重物理熔断与白名单边界**：
  1. `prod` 配置与启动期双重锁定 `ateng.solid.ext.openapi.enabled=false` + `ateng.boot.openapi.enabled=false` + `springdoc.api-docs.enabled=false` + `springdoc.swagger-ui.enabled=false`；
  2. 叠加底座 [`B37`](https://github.com/atengk/ateng-boot/issues/1201) 的 `EnvironmentPostProcessor` 自动双关联动与 `ProductionSanityChecker` 拦截；
  3. 仅在 `dev` / `test` 环境放行文档白名单，分组收口为 `01-auth`（认证中心）、`02-system`（系统管理）、`03-extensions`（可插拔扩展）；**Cloud 态坚守零网关聚合红线**，`cloud-auth` 与 `cloud-system` 在 `dev`/`test` 各自直连端口（`28101`/`28102`）独立访问 Swagger UI，不向统一网关前端 `enabledExtensions` 暴露 B1 内嵌入口。
- **方案 B1 轻前端体验（仅单体态激活 · `super_admin` 专属入口）**：
  - 双轨管理端分别提供极轻模块 `src/modules/ext-openapi/`（在 `extensions-manifest.mjs` 注册 `id: "openapi"`），**仅当 `enabledExtensions.includes('openapi')`（仅单体态 `bootstrap` 且非 `prod` 返回）且当前登录人为 `super_admin` 角色时**在 `header-right` 渲染开发入口图标并注册内部路由 `/ext/openapi`（`prod` 环境下前端界面与路由完全不可见，Vite `/swagger-ui` 与 `/v3/api-docs` 代理仅存在开发/预览服务器 `vite.config.ts`，Nginx 生产镜像绝不代理文档路径）；
  - 点击入口直接打开后台内部页签 `/ext/openapi`，渲染同源 `<iframe src="/swagger-ui/index.html">`（复用后端既有 `X-Frame-Options: SAMEORIGIN` 策略，免除跨域限制）；
  - 通过同源回调注入 Swagger UI `requestInterceptor` / `fetch` 拦截器，自动从当前管理员 Pinia 会话读取实时 **`satoken-admin`** 令牌与 **`X-Tenant-Id`**（包含超管视角切换后的实时租户上下文），实现“零手工复制粘贴、Try-it-out 直接以当前登录人发起请求”，并在顶部工具条提供“跟随当前登录态（默认开启）”开关、刷新与新窗口打开兜底。

---

## 5. 远期新终端子项目演进顺位与后端防埋坑前置契约

依据 [`#123`](https://github.com/atengk/ateng-solid/issues/123) 收敛结论，新终端建仓严格在 Wave 1/2 纵向闭环后按需启动：

1. **演进优先级顺位**：
   - **第 1 顺位**：`ateng-solid-mp`（微信小程序端，消费 `/app/**`）—— 企业内外部移动扫码审批、消息触达与轻量业务高频入口；
   - **第 2 顺位**：`ateng-solid-portal-web`（门户官网端，消费 `/portal/**`）—— 对外展示、新闻公告外显与轻量公开申请接入；
   - **第 3 顺位**：`ateng-solid-app`（UniApp / 跨端 App，消费 `/app/**`）—— 复用第 1 顺位后端 `/app/**` 用户体系与接口契约，边际后端成本最低；
   - **第 4 顺位**：`ateng-solid-desktop`（Electron/Tauri 桌面端，消费 `/admin/**`）—— 仅在出现本地外设/串口/本地文件系统等真实刚需时启动，避免与浏览器端同质内卷。
2. **四条后端防埋坑前置红线（自 Wave 1 起即严格遵守）**：
   - **人员域永久物理隔离**：`sys_user` 永久仅归属内部后台操作员；未来 C 端或外部用户统一在独立扩展/模块域建表（如 `member_user` / `app_user`），严禁靠加 `user_type` 混用同表引发权限、数据范围、软删与密文校验事故；
   - **多端认证体系统一隔离**：管理端 `/admin/**`（`loginType = "admin"`，`satoken-admin`）、移动端 `/app/**`（`loginType = "app"`，`satoken-app`）、门户端 `/portal/**`（`loginType = "portal"`，`satoken-portal`）与开放 API `/open/**`（AK/SK + 规范签 + 响应加密）互不串用会话令牌；
   - **SPI 向后兼容扩展口**：Wave 2 认证扩展启动前，于 `ateng-solid-common` `AuthGrantHandler` 增量新增带默认实现的 `default String getLoginType() { return SolidConstants.ADMIN_LOGIN_TYPE; }`，认证策略路由升级为 `(loginType, grantType)` 复合键，平滑承接未来多端差异化登录方式；
   - **Wave 1 零过度设计与真隔离落位**：`ext-file` Day 1 落地 `PRIVATE` / `PUBLIC` 访问分层与对象前缀隔离以直接支撑未来多端素材与私有附件；`ext-notice` 则保持克制，专注企业内部后台人员与组织模型，待真正建仓 `/app/**` 时再派生独立的消费者端通知触达域，拒绝提前塞入悬空的 `recipient_type`。

---

## 6. 容器编排（`deploy/compose`）与 E2E 黑盒验收矩阵

### 6.1 容器默认装配策略（`deploy/compose/`）

1. **官方默认发布镜像**：内置 Wave 1 全部扩展模块包，确保企业通过单套 Docker 镜像即可按需启停能力，不分裂成多套镜像变体；
2. **运行期默认全部关闭**：根仓 [`deploy/compose/.env.example`](../../deploy/compose/.env.example) 增补扩展开关（受 `# === EXT:<ID>_COMPOSE:START/END ===` 围栏管理，默认全置 `false`），并将常规 S3 公网预签名端点环境变量留在围栏外通用对象存储段（扩展物理裁剪后仍保留供头像等功能使用）：
   - `SOLID_S3_PRESIGN_ENDPOINT=`（通用对象存储段，对接 `B40`，容器内网走 `SOLID_S3_ENDPOINT=http://host.docker.internal:9000` 时由运维填写浏览器可达域名；不列入扩展裁剪变量）
   - `SOLID_EXT_FILE_ENABLED=false`、`SOLID_EXT_FILE_PUBLIC_BASE_URL=`（受 `EXT:FILE_COMPOSE` 围栏管理）
   - `SOLID_EXT_NOTICE_ENABLED=false`、`SOLID_EXT_NOTICE_REALTIME_ENABLED=false`
   - `SOLID_EXT_OPENAPI_ENABLED=false`（`prod` 环境另受三重熔断强制锁死）
3. **脱壳裁剪同步清理**：当开发者执行 `customize.sh --mode full` 排除特定扩展时，引擎依据 `extensions-manifest.mjs` 自动同步移除对应后端启动壳模块/依赖、前端 `src/modules/ext-<id>/` 目录、`deploy/compose/.env.example` 对应变量以及网关/安全白名单项。

### 6.2 `e2e/` 双配置档全栈黑盒验收矩阵

沿袭 [`ADR-0011`](../adr/0011-workspace-dual-driven-e2e-testing.md) 零侵入外部双驱动测试定位，根仓 `e2e/` 建立**双配置档回归矩阵** + **裁剪闭环校验**：

| 验证配置档 | 核心验证目标与必备检查点 |
| :--- | :--- |
| **`ext=off`（纯内核零回归模式）** | ① `GET /admin/auth/login-config` 仅返回登录前最小能力面且 `AdminProfileVO.enabledExtensions` 返回 `[]`；<br>② 双轨前端侧栏与菜单管理/套餐/角色授权三树均零 `ext-file`/`ext-notice`/`ext-openapi` 节点、空 `M` 目录及任何顶栏铃铛/文档图标（且停用前既有套餐/角色绑定重开后无损恢复）；<br>③ 调用 `/admin/ext/**`（如 `/admin/ext/file/page`、`/admin/ext/notice/stream`）稳定返回未装配/关闭状态，且 `AvatarStorageHelper` 2MB 图片头像读写与全部既有阶段一 E2E 用例 100% 通过。 |
| **`ext=on`（Wave 1 全链路模式）** | ① **基础探测与双态**：`login-config` 不泄露后台非登录扩展，`AdminProfileVO` 单体态含 `openapi` 而 Cloud 态不含 B1 `openapi`；单体与 `cloud-gateway` 三壳双态功能等效且 Cloud 态含 `solid-ext-*` 独立路由；<br>② **`ext-file` 链路**：头像独立 `2MB` 守卫不受大附件策略放宽影响；`init -> PUT -> confirm` 单文件/分片直传与 `SERVER_PROXY` 原始二进制流分片代理（含恶意伪造后缀 `8KB` Range 魔数拦截、非合法令牌拦截、`PRIVATE`/`PUBLIC` 访问降级与软删后对象清理）；<br>③ **`ext-notice` 链路**：租户套餐未购 `ext-notice` 时通知与 SSE 自动隐身，超管跨租户观察态锁定归属租户 `"0"` 不断连，零菜单账号锁定 `/403`；全员 `ALL` 零扇出（含 `publish_time >= createTime` 新员工过滤）与 `REVOKED` 终态隐藏、定向超 `5000` 熔断、`bizUrl` 防外链校验、`realtime=true` 时 `fetch` SSE 收信与踢下线断连、`realtime=false` 时降级同步无报错；<br>④ **`ext-openapi` 链路**：单体态且为 `super_admin` 时显示入口，方案 B1 同源 `/ext/openapi` 内部页签打开即自动携带 `satoken-admin` 与切租户后 `X-Tenant-Id` 成功调通接口；Cloud 态仅直连 `cloud-auth`/`cloud-system` 端口访问；切换至 `prod` 配置后后端三重关停返回 `404` 且前端无入口。 |
| **`customize.sh` 扩展裁剪回归** | 基于 `extensions-manifest.mjs` 执行 `--mode full` 双向裁剪测试（全保留、仅留 `ext-file`、全剪除），校验 `captureFoundationSnapshot` 不误报、未选模块源码/依赖/`gatewayRouteIds`/`dist/assets/` Chunk 零残留且双端构建与 ArchUnit 守卫全绿。 |

---

## 7. 底座通用增强台账与 `Spec ➔ Ticket` 开工准入门禁

### 7.1 第二阶段底座（`ateng-boot`）通用增强台账

严格遵守 [`ADR-0004`](../adr/0004-foundation-driven-framework-coevolution.md) 与 [`foundation-first-gate.md`](../agents/foundation-first-gate.md)（**Wave 1 阻塞项均已在 `ateng-boot dev` 闭环合入并关闭外部 Issue，远端 Java 17/21 CI 全绿，外部底座当前保持待 `v1.2.2` 发版状态**）：

| 编号 | 对应底座模块 | 适用波次与扩展 | 外部 Issue 状态 | 已落地通用增强与精确契约摘要 |
| :--- | :--- | :--- | :--- | :--- |
| **`B35`** | `ateng-boot-flyway` / `core` | Wave 1 前置基建 | 🟢 `dev` 已闭环（[`#1198`](https://github.com/atengk/ateng-boot/issues/1198)，提交 `003ea616`，待 `v1.2.2` 锁版） | `FlywayModuleRegistration` SPI、`ateng.boot.flyway.modules.<name>.*`、`FlywayHistoryTableRegistry` + `TenantIgnoreTableProvider`（`auto-ignore-tenant-history-tables` 默认 `true`）及全局扩展隔离/禁 `clean` |
| **`B36`** | `ateng-boot-realtime` | Wave 1 `ext-notice` (SSE) | 🟢 `dev` 已闭环（[`#1199`](https://github.com/atengk/ateng-boot/issues/1199)，提交 `c35ad27a`，待 `v1.2.2` 锁版） | `ateng.boot.realtime.auth.{login-type,token-name}`、`RealtimeStpLogicResolver`/`RealtimeTokenExtractor`/`RealtimeUserIdResolver`（复合 `tenantId_userId` 拆分与租户级 `kickoutUser`）及统一 CORS 校验 |
| **`B37`** | `ateng-boot-openapi` | Wave 1 `ext-openapi` | 🟢 `dev` 已闭环（[`#1201`](https://github.com/atengk/ateng-boot/issues/1201)，提交 `1ecfcf90`，待 `v1.2.2` 锁版） | `ateng.boot.openapi.satoken.{enabled,login-type,token-name,auto-whitelist}` & `guard.satoken.login-type`、单向退让消重双锁头、`OpenApiEnvironmentPostProcessor` 双关 `springdoc.*` 与最小动态白名单 |
| **`B40`** | `ateng-boot-storage` | Wave 1 `ext-file` | 🟢 `dev` 已闭环（[`#1200`](https://github.com/atengk/ateng-boot/issues/1200)，提交 `23c8a553`，待 `v1.2.2` 锁版） | `S3StorageProperties#presignEndpoint`（原生 SigV4 签名并跳过 `applyDomain`）+ `PresignedUploadRequest#contentLength` 签入 `PutObjectRequest` 与 `LocalDriver` 对称字节校验 |
| **`B41`** | `ateng-boot-realtime` | Wave 1 `ext-notice` (SSE) | 🟢 `dev` 已闭环（[`#1202`](https://github.com/atengk/ateng-boot/issues/1202)，提交 `8a770c88`，待 `v1.2.2` 锁版） | `GhostConnectionDetector` 豁免 `SSE` 的 `idleTimeout` 误杀（仅写失败/关闭清理），`AtengSseController` 非匿名强制鉴权并拒绝冲突 `?userId`/`?tenantId` 参数 |
| **`B44`** | `ateng-boot-openapi` | Wave 1 `ext-openapi` | 🟢 `dev` 已闭环（[`#1205`](https://github.com/atengk/ateng-boot/issues/1205)，提交 `cbb98b62`，待 `v1.2.2` 锁版） | 修复全局 `OpenApiCustomizer` 未注入至 `DynamicGroupedOpenApiRegistrar` 动态分组导致 `/v3/api-docs/01-auth` 等缺失 `satoken-admin` 安全方案的问题 |
| **`B38`** | `ateng-boot-job-local` | Wave 2 `ext-job-local` | ⚪ 已建单（[`#1206`](https://github.com/atengk/ateng-boot/issues/1206)） | 轻量 `LocalJobClusterSyncProvider` SPI + `StringRedisTemplate` Pub/Sub（含 `RELOAD`、`sourceNodeId` 去重与任务锁）+ 4 项生产缺陷修补 |
| **`B39`** | `ateng-boot-social` / `bom` | Wave 2 `ext-auth-social` | ⚪ 已建单（[`#1207`](https://github.com/atengk/ateng-boot/issues/1207)） | 彻底剥离 `dromara-anduin` / Jackson 3.x / Guava 与 BOM 覆写，重构为纯 Spring 6 `RestClient` + 7 平台适配器 + 默认非直签多 `loginType` |
| **`B45`** | `ateng-boot-sms` / `web` | Wave 2 `ext-auth-otp` | ⚪ 已建单（[`#1208`](https://github.com/atengk/ateng-boot/issues/1208)） | 验证码/限流键支持租户隔离、拆分独立 IP 限流阈值及 `prod` 禁 `mock` 启动巡检 |
| **`B46`** | `ateng-boot-mail` | Wave 2 `ext-auth-otp` | ⚪ 已建单（[`#1209`](https://github.com/atengk/ateng-boot/issues/1209)） | 修复仅开启 `sandbox.log-only` 且无真实账号时 `sendInternal` 先调 `resolveAccount()` 抛 `MAIL_ACCOUNT_NOT_FOUND` |
| **`B47`** | `ateng-boot-job-snail` | 底座质量加固（`ext-job-snail` 已裁出） | ⚪ 已建单（[`#1210`](https://github.com/atengk/ateng-boot/issues/1210)） | 修复 `server` 默认值引发假激活 `Health.down()`、默认值覆写、优雅停机倒挂与入参上下文防伪造 |

### 7.2 下一阶段推进顺序与 `Spec ➔ Ticket` 开工准入门禁

Wave 1 全部底座通用增强（`B35`、`B36`、`B37`、`B40`、`B41` 及 [`B44`](https://github.com/atengk/ateng-boot/issues/1205)）均已在底座 `dev` 分支完成改造，**当前 `Spec 6A`、`Spec 6B`、`Spec 6C`、`Spec 6D` 均已完成双态全栈落地闭环**：

1. **`Spec 6A` — 全链路可插拔基建与 `customize.sh` 1.2（已落地闭环）**：
   - 准入门禁：`B35`（`#1198`）已在 `ateng-boot dev`（`003ea616`）闭环；详规可直接冻结 SPI，编码阶段待 `ateng-boot v1.2.2` 发布或经本地 `-SNAPSHOT` 联调；
   - 交付锚点：`GET /admin/auth/login-config`、`AdminProfileVO.enabledExtensions`、`SolidExtensionDescriptor` + Cloud 并集、菜单前缀过滤与空 `M` 目录剪枝、双端 `SolidSlotRegistry` & 视图 Glob / VBen 归一化修复、`extensions-manifest.mjs` (`SCHEMA_VERSION = '1.2'`) 与 `guards.mjs` 预排除。
2. **`Spec 6B` — `ext-file` 文件与附件管理中心（标杆扩展 · 已落地闭环）**：
   - 准入门禁：`Spec 6A` 核心 SPI 与 `B40`（`#1200`，`ateng-boot dev` `23c8a553` 已闭环）就绪，同步完成内核头像守卫解耦。
3. **`Spec 6C` — `ext-notice` 通知公告与站内信（+ 可选 SSE · 已落地闭环）**：
   - 准入门禁与交付锚点：`Spec 6A` `header-right` 插槽与 `B36`（`#1199`）、`B41`（`#1202`）已就绪；已落地后端 [`ateng-solid-ext-notice`](../../ateng-solid-server/ateng-solid-ext-notice/README.md)（[`ADR-0011`](../../ateng-solid-server/docs/adr/0011-ext-notice-hybrid-receipt-and-sse-isolation.md) / [`CONTEXT.md`](../../ateng-solid-server/ateng-solid-ext-notice/CONTEXT.md)）、Cloud 网关 SSE/常规双路由与双管理端 `ext-notice` 模块 + 全栈 E2E 闭环，清除了临时 `idle-timeout` 兜底并保留前置 SSE 拦截器。
4. **`Spec 6D` — `ext-openapi` 开发期文档开关（方案 B1 · 已落地闭环）**：
   - 准入门禁与交付锚点：`B37`（`#1201`，`ateng-boot dev` `1ecfcf90`）与 `B44`（`#1205`，`ateng-boot dev` `cbb98b62`）已闭环；已落地后端 [`ateng-solid-ext-openapi`](../../ateng-solid-server/ateng-solid-ext-openapi/README.md)（`prod` 三重物理熔断、动态非空三分组、Cloud 双壳直连白名单与零网关聚合）、双管理端 `ext-openapi` 同源 `iframe`（实时注入裸 `satoken-admin` 与观察租户 `X-Tenant-Id`、关闭“跟随当前登录态”时 `credentials: 'omit'` 彻底退让、非超管/零菜单 `/403` 守卫）及根仓 [`e2e/`](../../e2e/README.md) 双端双态全栈黑盒验收闭环。
5. **联调与发版锁版硬门禁**：编码联调前须先获得 `ateng-boot v1.2.2` 正式版（或经用户确认后严格按 [`foundation-first-gate.md`](../agents/foundation-first-gate.md) §4 将底座切至递进 `-SNAPSHOT` 如 `1.2.2-SNAPSHOT` 本地 `mvn install`，严禁覆盖已发布的 `1.2.1`；涉及 `ateng-ui` 修复项如 [`U23`](https://github.com/atengk/ateng-ui/issues/394) 同理经 `pnpm pack` + `yalc` 联调）。`dev` 分支允许依赖 `-SNAPSHOT` / `file:.yalc` 推进特性开发与关单，**任何 `main` 合入与正式发版前必须待底座发布正式版并在 `ateng-solid-server/pom.xml` / `ateng-solid-admin-web/package.json` 锁回正式版本号**。
