# 第二阶段 Wave 3 (P1) 可插拔扩展与三大底座共建架构蓝图 (Phase 2 Wave 3 P1 Blueprint)

> **阶段定位**：`Blueprint ➔ Spec ➔ Ticket`（依据 [`AGENTS.md`](../../AGENTS.md) 重型任务门禁）。本文档为 `ateng-solid` 第二阶段 **Wave 3 (P1)** 战略范围收敛与四项中/高优先级可插拔扩展架构蓝图唯一汇总真源；**详细字段级实施规格（`Spec 9A ~ 9D`）、高保真交互原型、`ready-for-agent` 编码工单与业务代码实现均在本文档下游另行拆解推进**。
>
> **关联路线图与决策真源**：[`atengk/ateng-solid#190`](https://github.com/atengk/ateng-solid/issues/190)（总路线图，P1 收口工单 [`#237`](https://github.com/atengk/ateng-solid/issues/237)，含子单 [`#229`](https://github.com/atengk/ateng-solid/issues/229) ~ [`#236`](https://github.com/atengk/ateng-solid/issues/236)） · [Wave 1 总蓝图](./phase2-pluggable-extensions-blueprint.md) · [Wave 2 总蓝图](./phase2-wave2-extensions-blueprint.md) · [Wave 3 (P0) 总蓝图](./phase2-wave3-p0-extensions-blueprint.md) · [`ADR-0004`](../adr/0004-foundation-driven-framework-coevolution.md) · [`ADR-0005`](../adr/0005-kernel-plus-pluggable-extensions.md) · [`ADR-0008`](../adr/0008-scaffold-customization-and-agent-handoff.md) · [`ADR-0010`](../adr/0010-dual-admin-web-vben-architecture.md) · [`contracts.md`](../agents/contracts.md) · [`foundation-enhancements-checklist.md`](./foundation-enhancements-checklist.md)

---

## 1. 战略定位、范围收敛与一手调研基线

### 1.1 Wave 3 (P1) 入选扩展总览（零跨扩展强耦合 · 双层严格可选）

延续 [Wave 1 总蓝图](./phase2-pluggable-extensions-blueprint.md)、[Wave 2 总蓝图](./phase2-wave2-extensions-blueprint.md) 与 [Wave 3 (P0) 总蓝图](./phase2-wave3-p0-extensions-blueprint.md) 既定演进准则（先强通用底座严禁上层补丁、装配期零冗余物理裁剪 + 运行期默认 `enabled=false` 双层可选、分层双轨管理端同步），**Wave 3 (P1)** 聚焦补齐企业后台在 **大数据异步导入导出任务调度、轻量可编排审批工作流、字段级变更 Diff 审计溯源与企业统一 OAuth2 / OIDC 身份源** 四大中/高频治理底座能力，最终收敛锁定 **4 项相互独立（`requiresExtensions: []`）的可插拔扩展**：

| 路线顺位 | 扩展 ID | 定位摘要 | 核心依赖底座（新建 / 增强） | 下游实施顺位 |
| :---: | :--- | :--- | :--- | :---: |
| **5** | **`ext-task-center`** | 用户触发的大数据集异步 Excel 导入导出与通用批处理中心（后端零新包，直连存储/Excel 流式底座） | `ateng-boot` (`B65`–`B67`: `mybatis-plus` / `excel` / `storage`)；`ateng-cloud-gateway` (`C19`)；`ateng-ui` (`U31`–`U33`) | **`Spec 9A`** |
| **6** | **`ext-workflow`** | 原生面向 JSON 图与表单的轻量审批流（7 类节点/7 类动作、版本不可变快照与分层双轨运行态） | 新建 `ateng-boot-workflow` (`B62`, `65001~`) + `core` (`B68`)；`ateng-ui` (`U35`–`U36`, 仅自研端) | **`Spec 9D`** |
| **7** | **`ext-audit-diff`** | 路线 A 显式对象级字段变更 Diff 审计（三道敏感脱敏防线、同步译文双存与 `sys_oper_log` 弱关联） | 新建 `ateng-boot-audit-diff` (`B63`, `66001~`) + `web` (`B69`)；`ateng-cloud-gateway` (`C20`)；`ateng-ui` (`U34`) | **`Spec 9B`** |
| **8** | **`ext-sso-server`** | 企业统一身份源标准 OAuth 2.0 / OIDC 1.0 Core IdP（`RS256`/PKCE `S256`/三切片零私钥透传） | 新建 `ateng-boot-oauth2-server` (`B64`, `67001~`) + `core` (`B68`) + `satoken` (`B70`)；`ateng-cloud-gateway` (`C21`)；`ateng-ui` (`U32`–`U33`) | **`Spec 9C`** |

### 1.2 明确裁出与延后范围（Out of Scope）

1. **Wave 1/2/3(P0) 既定裁出项维持裁出**：`ext-datasource`（动态多数据源物理分库）、`ext-job-snail`、`ext-job-xxl`、`ext-cache-ops` / JVM 监控页、网关 OpenAPI 聚合、`ateng-boot-admin`；垂直传输协议底座（`rabbitmq`/`kafka`/`mqtt`/`tcp`/`ftp`/`ssh`/`search`/`liteflow`/`statemachine`）维持由二开工程 `biz-*` 按需直引。
2. **P1 四项扩展非目标复杂化裁出**：
   - **`ext-task-center`**：**不新建 `ateng-boot-task` 后端模块**；语义严格限定为“用户触发的异步批处理与大数据导入导出中心”，不混入 `ext-job-local` 周期 Cron 调度或 `ext-workflow` 审批待办；严禁对写库型异步导入执行后台自动失败重跑（仅提供下载流式《纠错清单.xlsx》修正重传）。
   - **`ext-workflow`**：**严禁引入 Flowable / Activiti / Camunda / Warm-Flow 重型第三方引擎，不做完整 BPMN 2.0 XML 标准兼容**；表单严格锁定双端同源规范子集（主表 + 一级 `subform` + 14 类标准控件 + 结构化联动 DSL，严禁自由 JS 脚本与裸 HTML）；前加签 / 后加签、离岗委托代理、节点超时自动催办 / 自动通过延后至后续迭代。
   - **`ext-audit-diff`**：**严禁修改 `sys_oper_log` 等内核表 DDL，不做 MyBatis 底层全表 `UPDATE` 自动反查拦截（Keep `@AuditChange` disabled）**；后台接口保持 100% 只读无人工删改；首期仅默认纳管 `ateng-solid-system` 8 大核心治理域（其余扩展按需经 `common` SPI 自接入）。
   - **`ext-sso-server`**：**不引入并魔改 `sa-token-oauth2`**，不引入前端/后端 IdP Cookie SSO 会话；**明确裁出已废弃的 OAuth 2.0 Implicit 与 ROPC（`password`）授权流、SAML 2.0 与 CAS 协议**；异步带重试队列的 OIDC Back-Channel Logout 延后至后续迭代。
3. **P2 梯队与新终端建仓**：P2 四项（`9. ext-ai`、`10. ext-document`、`11. ext-i18n`、`12. ext-pay`）保留在总路线图 [`#190`](https://github.com/atengk/ateng-solid/issues/190) `## Not yet specified` 中开放跟踪，待 P1 定稿后由维护者按节奏开启下一轮 `/wayfinder` 推进；外部三大底座源码当前保持 100% 零修改。

### 1.3 一手源码与一级协议调研基线

- **P1-1 异步任务中心三底座调研（[`#229`](https://github.com/atengk/ateng-solid/issues/229)）**：[`phase2-wave3-p1-task-center-foundations.md`](./_research/phase2-wave3-p1-task-center-foundations.md)
- **P1-2 轻量审批工作流三底座调研（[`#230`](https://github.com/atengk/ateng-solid/issues/230)）**：[`phase2-wave3-p1-workflow-foundations.md`](./_research/phase2-wave3-p1-workflow-foundations.md)
- **P1-3 字段级变更 Diff 审计三底座调研（[`#231`](https://github.com/atengk/ateng-solid/issues/231)）**：[`phase2-wave3-p1-audit-diff-foundations.md`](./_research/phase2-wave3-p1-audit-diff-foundations.md)
- **P1-4 企业统一身份源 OAuth2/OIDC 三底座调研（[`#232`](https://github.com/atengk/ateng-solid/issues/232)）**：[`phase2-wave3-p1-sso-server-foundations.md`](./_research/phase2-wave3-p1-sso-server-foundations.md)

---

## 2. Wave 3 (P1) 共享内核最小增量深接缝（5 项服务端 + 2 项双轨前端）

为严格遵守 `ArchitectureGuardTest` 规则 11/14/16/18、`CloudAuthArchitectureGuardTest` 无库红线、`CloudSystemArchitectureGuardTest` `1:1` 门面映射以及全部 4 项扩展 `requiresExtensions: []` 零耦合约束，Wave 3 (P1) 在共享内核、微服务桥接与双轨前端壳位层收口以下 **7 项最小深接缝**：

```mermaid
flowchart LR
    subgraph Clients["分层双轨前端 & 外部 OIDC 接入端"]
        WEB["自研端 admin-web<br/>TaskCenter · AuditDiff/oper-log-detail<br/>Workflow设计+运行 · SSO Console/Consent"]
        VBEN["VBen端 admin-web-vben<br/>TaskCenter · AuditDiff/oper-log-detail<br/>Workflow列表JSON+运行SVG · SSO Console/Consent"]
        RP["第三方 OAuth2/OIDC RP & SPA<br/>AuthCode+PKCE S256 / ClientCredentials"]
    end

    subgraph GW["ateng-solid-cloud-gateway（零 DB）"]
        G_SYS["业务路由 60s流式 & 强制登录<br/>solid-ext-task-center · solid-storage-local<br/>solid-ext-workflow · solid-ext-audit-diff<br/>solid-ext-sso-server-manage & -auth-admin"]
        G_SSO["OAuth2/OIDC 纯匿名协议通道<br/>/.well-known/* & /oauth2/* -> cloud-auth<br/>anonymous-only-paths + C21动态CORS + 免crypto/sign"]
        G_INF["C19 办公流MIME · C20 TraceId对齐"]
    end

    subgraph Kernel["ateng-solid-server 共享内核最小接缝"]
        COMMON["ateng-solid-common SPI & Noop<br/>spi/task SolidAsyncTask* · spi/notice NoticeSendService<br/>spi/audit AuditDiffService · spi/auth AuthPostLogoutHook"]
        SYSAPI["ateng-solid-system-api<br/>RemotePermissionService#checkActorExecution<br/>RemoteRecipientService 部门负责人/连续汇报线<br/>RecipientDeptOptionDTO.leaderUserId + 1:1 Dubbo门面"]
        AUTH_CORE["ateng-solid-auth<br/>logout/OnlineSessionService -> AuthPostLogoutHook"]
    end

    subgraph Ext["Wave 3 (P1) 官方扩展（双态同源）"]
        TASK["ext-task-center<br/>(bootstrap + cloud-system)"]
        AUDIT["ext-audit-diff<br/>(bootstrap + cloud-system)"]
        WF["ext-workflow-{api,workflow}<br/>(bootstrap + cloud-system)"]
        SSO["ext-sso-server-{api,auth,storage}<br/>(auth无库->cloud-auth | storage->cloud-system)"]
    end

    WEB & VBEN --> G_INF --> G_SYS
    RP --> G_SSO
    WEB & VBEN -. "/sso/consent 桥接" .-> G_SYS
    G_SYS --> TASK & AUDIT & WF
    G_SYS -. "/authorize/*" .-> SSO
    G_SSO --> SSO
    AUTH_CORE <--> COMMON
    TASK & AUDIT & WF & SSO --> COMMON
    TASK & WF --> SYSAPI
```

1. **`ateng-solid-common/spi/task` 异步任务 SPI 接缝（`ext-task-center`）**：
   - 新增纯 Java SPI 包 `io.github.atengk.solid.common.spi.task.*`：`SolidAsyncTaskHandler`（声明 `taskCode`/`displayName`/`taskType`/`requiredPermission`/`commitMode`、`validateParams`、`execute`）、`SolidAsyncTaskContext`（只读任务上下文、`isCancelled()`、`reportProgress(...)`、`openSourceStream()`、`writeArtifact(...)`、`setResultSummary(...)`）、`SolidAsyncTaskSubmitter`（默认 **`NoopSolidAsyncTaskSubmitter`** 零侵入退避）及领域事件 **`AsyncTaskFinishedEvent`**；
   - `ateng-solid-system-api` 微增 1 个零密文聚合核验契约：**`RemotePermissionService#checkActorExecution(Long ownerTenantId, Long effectiveTenantId, Long userId, String requiredPermission)`**（返回 `ActorExecutionCheckDTO`，同步在 `cloud-system` `RemotePermissionDubboFacade` 1:1 透传，消除口令哈希外泄与跨租户超管/权限重复查表，且可复用于 `Spec 9D`），同时直接复用既有 `RemoteTenantService`。
2. **`ateng-solid-common/spi/notice` 站内通知 SPI 下沉（`ext-workflow` & `ext-notice` 解耦）**：
   - 参考既成 `MessageSendService` 范式，将原耦合于 `ext-notice` 内部的轻量 `NoticeSendService` 与 `NoticeSendCommand` 提取下沉至 `ateng-solid-common/spi/notice` 并提供 `@ConditionalOnMissingBean` 的 `NoopNoticeSendService`；`ext-notice` 启用时实现该公共 SPI，实现工作流待办提醒（站内信红点 SSE + `MessageSendService` 多渠道）零跨扩展编译耦合。
3. **`ateng-solid-system-api` 组织与汇报线最小增量（`ext-workflow`）**：
   - `RecipientDeptOptionDTO` 增量新增 `leaderUserId` 字段；`RemoteRecipientService` 增量新增 **`resolveDeptLeaderUserId(Long tenantId, Long deptId)`** 与 **`resolveReportingLineLeaderIds(Long tenantId, Long userId, int maxDepth, boolean skipSelf)`**（同步在 `cloud-system` 补齐 `1:1` `@DubboService` 委托门面，保持零手机号/邮箱暴露）。
4. **`ateng-solid-common/spi/audit` 零开销变更 Diff SPI 接缝（`ext-audit-diff`）**：
   - 新增无底座/ORM/Web 依赖的 `AuditDiffService`（含 `default boolean isEnabled() { return false; }` 卫语句、编程式比对/手工记录入口）与 `NoopAuditDiffService` / `AuditDiffCommonAutoConfiguration`（`@ConditionalOnMissingBean`）；核心 `system` 服务写操作均由 `if (auditDiffService.isEnabled())` 守护，扩展停用或裁剪时零快照组装、零反查、零额外开销。
5. **`ateng-solid-common/spi/auth` 登出联动 SPI 接缝（`ext-sso-server`）**：
   - 仿 `AuthPostAuthenticateHook` 在 `ateng-solid-common/spi/auth` 新增 **`AuthPostLogoutHook`**，由 `ateng-solid-auth` `AuthService#logout` 与 `OnlineSessionService` 强退会话触发调用，保障主会话注销或管理员强退时关联 SSO `access_token` / `refresh_token` 家族同步级联吊销。
6. **双轨前端第 6 标准核心壳位 `'oper-log-detail'`（`ext-audit-diff`，同步更新 `ADR-0005`）**：
   - 双轨管理端同步扩充 `SolidSlotTarget` 新增 `'oper-log-detail'`，增强 `SolidSlotOutlet` 支持渲染 `'oper-log-detail'` 并透传 `{ traceId, operLogId, module }`；核心 `OperLogDetailDrawer` 内嵌该插槽位，`ext-audit-diff` 按 `traceId` 非空懒加载请求并渲染 `0~N` 张变更对比卡片（扩展停用或物理裁剪时零渲染、零网络请求、零报错）。
7. **双轨前端零菜单纯 SSO 员工豁免与路径/代理防撞车（`ext-sso-server`，同步更新 `ADR-0005`）**：
   - 双轨扩展描述符与路由守卫同步引入 **`meta.allowZeroMenuAuth: true`**，允许企业“零管理菜单纯 SSO 员工”在持有效 `satoken-admin` 登录态下访问 `/sso/consent` 与个人“已授权应用”受控交互（访问其余无权路径依然严守 `/403` 防呆拦截）；
   - 修复自研端 `resolveAuthenticatedRedirectTarget` 放行已注册合规扩展受保护路由（保留 `?auth_req_id=...`），双轨 Vite/Nginx 代理同步转发 `/.well-known` 与 `/oauth2` 指向后端，同意页统一使用 `/sso/consent` 避开反代撞车。

---

## 3. 四项 Wave 3 (P1) 可插拔扩展架构蓝图

### 3.1 扩展 `ext-task-center`（异步任务中心与大数据导入导出，后端 `Spec 9A`）

- **模块归属与零新包底座策略**：
  - 不新建独立 `ateng-boot-task` 模块；单模块 **`ateng-solid-ext-task-center`** 同源装配至 `bootstrap` + **`ateng-solid-cloud-system`**，直连内核已常驻依赖的 `ateng-boot-storage`（`StorageOperations`）与 `ateng-boot-excel`，与 `ext-file`/`ext-notice`/`ext-message` 坚守 **`requiresExtensions: []`** 互不干扰（严禁触碰 `ext-file` 裁剪围栏）。
- **大文件双模上传、流式《纠错清单》与 `PARTIAL_COMMIT` 事务语义**：
  - 严守核心服务 `5MB` Multipart 限额，采用与 `ext-file` 同构但物理独立的双模上传：`S3` 态申请预签名 PUT URL 走纯净 `fetch(credentials: 'omit')` 直传（零经网关/Tomcat）；`Local` 态降级走受控 `application/octet-stream` 分片代理写入 `StorageOperations`。对象 Key 严格保留真实后缀（如 `task-center/input/{tenantId}/{yyyyMMdd}/{uploadId}.xlsx`，禁用 `.tmp`）；
  - 异步导入失败严禁调用全量 DOM `WorkbookFactory.create` 回写原文件，统一借助 `[B66]` 抗 OOM 流式写出《纠错清单.xlsx》（失败行 +【失败原因】批注列）至 `StorageOperations`，任务摘要仅截断预览前 `200` 条；
  - `SolidAsyncTaskHandler` 同时支持 `PARTIAL_COMMIT`（批量合法行独立小事务入库，终态 `PARTIAL_SUCCESS`）与 `VALIDATE_ALL_FIRST`（整批校验全过才落库）；首期示范接入的 **`sys_user` 万级大导入采用 `PARTIAL_COMMIT`**（每批 `500` 行，原 `<= 500` 行同步导入 100% 维持整批原子与双态兼容）。
- **零 HTTP 会话执行重验、退避轮询与 `ext_async_task` 单表状态机**：
  - 提交期固化持久化工作 `tenantId`、提交人 `operatorUserId`、`operatorOwnerTenantId`、`operatorSuperAdmin` 与 `paramsJson`；**异步工作线程严禁调用 `StpUtil` / `LoginHelper`**，开跑前必须重验目标工作租户可用、提交人账号可用及实时 `Handler#getRequiredPermission()`；普通租户按执行瞬间实时角色部门评估 `@DataScope`，平台 `super_admin` 观察态经复核后经 `[B65]` `DataPermissionAsyncContextSnapshotProvider` 自动透传；
  - 进度同步以纯 HTTP 渐进退避轮询（`1s ➔ 2s ➔ 5s`，标签页不可见暂停，终态自停 `[U31]`）+ Redis 高频进度缓存 + DB 节流写库（每 `5%` 或 `2s`）为唯一必选基线；
  - 独立双库 Flyway（`ext_task_center`，顺位 **`180`**，历史表 `flyway_schema_history_ext_task_center` 自动免租户）独占单表 **`ext_async_task`**（`BaseIdEntity` + `TenantAware<Long>`，无软删）：`status` 维持 6 态（`PENDING`/`RUNNING`/`SUCCESS`/`PARTIAL_SUCCESS`/`FAILED`/`CANCELLED`），产物过期独立记于 `artifact_expire_time` + `artifact_cleaned`；取消走 DB CAS + Redis 短 TTL 标帜 `ext:task:cancel:{taskId}` + Redis Pub/Sub 唤醒；`RUNNING` 持有 `5m` 租约 `lease_expire_time`，每 `2m` 分布式单点锁将失联孤儿 CAS 收敛为 `FAILED`；严禁自动重跑写库型导入（只读导出支持按原参数新建重跑）。
- **安全配额、三级 TTL 清理、双层端点与双轨对称**：
  - 默认配额：单用户并发 `<= 3`、单租户并发 `<= 10`、源文件 `<= 50MB`、单任务 `<= 100,000` 行（`sys_user` 异步导出上限 `100,000` 行）；产物下载每次现签 `5m` 短链并强制 `Content-Disposition: attachment`；
  - 每日 `03:45` Redis 锁低峰批 `1000` 条清理（辅以 `[B67]` 前缀 TTL 兜底）：导入源文件终态立删（孤儿上传 `24h` 删）、导出/纠错产物默认 `7` 天删、台账保留 `30` 天归档删（后台零手工删改台账接口）；
  - `/admin/ext/task-center/my/**`（`@SaCheckLogin` 锁定提交人+工作租户，支撑顶栏 `header-right` `order: 15` 轻量抽屉）与 `/admin/ext/task-center/manage/**`（`@SaCheckPermission("ext:task-center:manage")`）；
  - Cloud 网关新增 `solid-ext-task-center`（`/admin/ext/task-center/**`, `response-timeout: 60000`, 零白名单）并为既有 `solid-storage-local` 补齐 `response-timeout: 60000`；`2000 基础配置` 下 **`58000 异步任务中心`**（号段 **`58000 ~ 58999`**，首期收敛为 `58000` 菜单 + `58001 ext:task-center:list` + `58002 ext:task-center:manage`；个人自服务 `/my/**` 走 `@SaCheckLogin` + 业务 `Handler` 实时权限，硬禁跨人下载他人产物），双轨 1:1 对称；错码 **`119000 ~ 119999`**、开关 `ateng.solid.ext.task-center.enabled=false`、`prod` 缺 Redis / 非法加密主密钥启动 Fail-Fast。

### 3.2 扩展 `ext-workflow`（轻量审批工作流，后端 `Spec 9D`）

- **轻量引擎自研与双模块归口**：
  - 依托新建底座 **`ateng-boot-workflow`**（`[B62]`，错码 `65001~65999`）与 `SpelUtil` 安全增强（`[B68]`），绝不引入 Flowable/Activiti/Camunda/Warm-Flow；拆出纯契约 **`ateng-solid-ext-workflow-api`**（`RemoteWorkflowService`、`WorkflowStartCommand`、`WorkflowStatusChangedEvent` 预留 `bizType`+`bizKey` 外部业务单据接入）与实现 **`ateng-solid-ext-workflow`** 同源装配至 `bootstrap` + **`ateng-solid-cloud-system`**（按需挂薄 `RemoteWorkflowDubboFacade`）；Cloud 网关声明 `solid-ext-workflow`（`/admin/ext/workflow/**` ➔ `lb://ateng-solid-cloud-system`，强制登录零白名单）。
- **核心引擎语义、并发防线与双端规范表单防篡改**：
  - 支持 **7 类节点**（`START`、`USER_TASK` 含单人/或签 `OR_SIGN`/会签 `AND_SIGN` 全票・比例・指定票数阈值、`CC_TASK`、`EXCLUSIVE_GATEWAY`、`PARALLEL_GATEWAY` 基于 `execution_token` 分叉/Join 汇聚、`SERVICE_TASK` 静态白名单 SPI、`END`）与 **7 类动作**（提交、同意、驳回终止、退回上一节点/发起人/指定已过节点并注销未决兄弟令牌、转办、抄送、发起人撤回）；
  - 核心实体 DDL 与代码显式 `version = 0 NOT NULL` + 条件原子更新 + 实例级短锁防连点与 Join 竞态；
  - 锁定双端同源表单子集（主表 + 一级 `subform` + 14 类标准控件 + 结构化联动 DSL，禁自由 JS 与裸 HTML）；提交与审批期服务端依据当前版本字段权限矩阵（支持 `subform.childField`）执行**防篡改白名单合并**并剥离 `hidden` 字段；附件 `file-upload` 直连自持受控端点 `/admin/ext/workflow/attachments/**`（底层复用内核 `StorageOperations`，仅限实例参与人/流程管理员现签 `5m` 短链，保持与 `ext-file` 零耦合）；
  - 6 类选人模式（用户/角色/指定部门负责人/发起人连续 N 级汇报线/候选范围自选/表单内选人），部门负责人为本人时默认自动向上级跳过（可配允许自审），空/离职审批人支持 `SKIP_UPWARD`/`TRANSFER_TO_FALLBACK`/`AUTO_PASS`/`REJECT`（默认 `REJECT` 防静默放行）。
- **7 表双库 Flyway、发布强校验、IDOR 隔离与分层双轨 UI**：
  - 配置 `table-prefix: ext_wf_`，独立双库 Flyway（`ext_workflow`，顺位 **`190`**）独占 7 表：**`ext_wf_process_def`**、`ext_wf_process_def_version`、`ext_wf_instance`、`ext_wf_execution_token`（无软删）、`ext_wf_task`、`ext_wf_task_history`（无软删）、`ext_wf_cc_record`（无软删），JSON 列统一 MySQL `MEDIUMTEXT` / PostgreSQL `TEXT`；
  - 发布时强校验图唯一起止、连通无死锁、子表深度 `<= 1`、控件命中规范子集、单图节点 `<= 100`、JSON `<= 512KB`，并固化不可变版本快照；运行实例严格按“发起人 OR 任意节点待/已办审批人 OR 抄送人”防越权；管理员（`ext:workflow:intervene`）支持工作租户内强制终止与强制改派并强制写原因及 `@OperateLog`；
  - 分层双轨 UI（严守 `ADR-0010`）：**自研端（`admin-web`）** 消费 `[U35]`/`[U36]` 承载流程设计器（独立全屏受保护路由 `/ext/workflow/designer/:id`）+ 表单设计器 + 运行态；**VBen 端（`admin-web-vben`，零 `@atengk/*`、零 LogicFlow 编辑态）** 承载流程定义管理列表（含标准 JSON 导入导出/发布停用）+ 100% 完整日常审批运行态（`useVbenForm` 规范表单适配器 + ~250 行纯 SVG 只读流程图高亮预览，保留 `pointsList` 折线拐点及正交折线兜底）；
  - 独立一级目录 **`59000 审批中心`**（4 子菜单 `59100 发起申请` `/ext/workflow/start`、`59200 我的审批` `/ext/workflow/workbench`、`59300 流程定义` `/ext/workflow/definition`、`59400 实例监控` `/ext/workflow/instance`，种子 **`59000 ~ 59999`**，`platform_only=0`，权限 `ext:workflow:{start,approve,definition,publish,monitor,intervene}`）；错码 **`120000 ~ 120999`**（底座 `65001~65999`）、开关 `ateng.solid.ext.workflow.enabled=false`、`prod` 缺 Redis 启动 Fail-Fast。

### 3.3 扩展 `ext-audit-diff`（字段级数据变更 Diff 审计，后端 `Spec 9B`）

- **显式对象级路线 A 与三道敏感防线**：
  - 依托新建轻量底座 **`ateng-boot-audit-diff`**（`[B63]`，错码 `66001~66999`）与 `OperateLogAspect` `AsyncContext.wrap` 加固（`[B69]`）+ 网关入站 `traceId` 对齐（`[C20]`）；单模块 **`ateng-solid-ext-audit-diff`** 同源装配至 `bootstrap` + **`ateng-solid-cloud-system`**；
  - 严禁修改 `sys_oper_log` 表结构，严禁启用 MyBatis 自动 SQL 拦截回查；通过 `ateng-solid-common/spi/audit` `AuditDiffService`（带 `isEnabled()` 卫语句 + `Noop` 降级）首批零耦合纳管 `system` **8 大核心治理域**写操作：用户（含 `ProfileController` 跨服 `traceId` 穿透）、角色与权限/数据权限（显式比对 `existingRoleMenuIds` vs 合并停用扩展后的 `finalMenuIds` 防误报删菜单）、菜单、部门、岗位、租户（平台视角记 `tenant_id = 0`）、租户套餐（`tenant_id = 0`）、系统参数与数据字典；
  - **三道 Fail-Safe 敏感防线 + 双存固化**：① PII 联系字段（`phone`/`email`）对比确认改变后委托 `DesensitizeUtil` 落盘掩码变化；② `@FieldEncrypt`（无脱敏配置）、`@DiffField(encrypted = true)` 与口令/密钥类字段变化一律仅记 **`***[ENCRYPTED_CHANGED]`**；③ `DiffFieldRedactor` 针对动态键值对（如 `sys.user.initPassword` 或密码/密钥类 `configKey`）强制遮蔽为 **`***[PROTECTED]`**；记录瞬间同步解析并双存枚举/字典/部门/角色/岗位原始值与可读译文；单实体聚合基本属性与关联集为 1 条，批量删除/修改按 `bizId` 拆为 N 条共享同一 `traceId`。
- **事务一致性、单表留存与双轨第 6 壳位联动**：
  - 主业务线程同步计算 Diff 并固化 `traceId`/`tenantId`/`operatorId`/`originalUserId`/`occurredAt`，活跃事务严格挂接 `TransactionSynchronization#afterCommit` 后异步写入，异步故障旁路隔离绝不回滚主业务；
  - 独立双库 Flyway（`ext_audit_diff`，顺位 **`200`**）独占只读单表 **`ext_audit_diff`**（`BaseIdEntity` + `TenantAware<Long>`，无软删，`trace_id` 允许为 `NULL` 并建 `(tenant_id, trace_id)` 非唯一索引，兼容 `1:0`/`1:N`/`0:1` 弱关联；`diff_items_json` 采用 MySQL `MEDIUMTEXT` / PostgreSQL `TEXT`，默认单字段 `2048` 字符、单次 `200` 变更项截断保护）；后台零删改接口，默认留存 `180` 天（可设 `<= 0` 永久保留）每日 `03:50` Redis 锁按批 `1000` 条物理清理；
  - Cloud 网关声明 `solid-ext-audit-diff`（`/admin/ext/audit-diff/**` ➔ `lb://ateng-solid-cloud-system`，强制登录）；`4000 审计安全` 下 **`60000 数据变更审计`**（`/ext/audit-diff`，`ext/audit-diff/index`，种子 **`60000 ~ 60999`**，唯一只读权限 `ext:audit-diff:list`）；自研端消费 `[U34]` `<AtengFieldDiffTable>`（零 Monaco）、VBen 端内以 `antdv-next` `Table`/`Tag` 1:1 对称实现，并通过第 6 核心壳位 `'oper-log-detail'` 与 `OperLogDetailDrawer` 无缝联动；错码 **`121000 ~ 121999`**（底座 `66001~66999`）、开关 `ateng.solid.ext.audit-diff.enabled=false`。

### 3.4 扩展 `ext-sso-server`（企业统一身份源 OAuth2 / OIDC IdP，后端 `Spec 9C`）

- **纯 JDK 21 协议内核与三切片零私钥跨服架构**：
  - 依托新建 **`ateng-boot-oauth2-server`**（`[B64]`，错码 `67001~67999`）、`SaTokenExceptionHandler` 协议路径豁免（`[B70]`）、`RsaUtil` JWK/`kid`（`[B68]`）、网关动态 CORS SPI（`[C21]`）与 `@atengk/core` PKCE/重定向清洗工具（`[U32]`）；
  - **`ateng-solid-ext-sso-server-api`**：纯 `Serializable` 契约 `RemoteSsoServerRuntimeService`（公开元数据、**远端 `verifyClientSecret` 哈希校验**、授权同意、JWKS 公钥、**远端代签 `RS256` `id_token` JWS**）、`ExtSsoServerResultCode`（`122001~`）与 `SolidExtSsoServerProperties`，DTO 物理剥离私钥 PEM 与密钥哈希；
  - **`ateng-solid-ext-sso-server-auth`**（`bootstrap` + `cloud-auth` + 可裁剪薄桥接）：绝对零 DB、零私钥、零密钥哈希副本，承载全部 OAuth2/OIDC 协议端点、Redis 协议票据存储、`AuthPostLogoutHook` 登出联动吊销及登录态授权确认接口；
  - **`ateng-solid-ext-sso-server-storage`**（`bootstrap` + `cloud-system` + 可裁剪薄 Dubbo Facade）：承载 3 表 Flyway、进程内密码学签名/慢哈希核验及后台/个人中心授权治理接口。
- **SPA `/sso/consent` 桥接、多租户 OIDC、网关 5 路由与三表模型**：
  - **SPA 授权桥接**：`GET /oauth2/authorize` 先严校 `client_id` + 零通配精确 `redirect_uri`（防开放重定向），暂存 Redis 签发 `auth_req_id`（`5m`）并 `302` 跳转 `{adminOrigin}/sso/consent?auth_req_id=...`，未登录由前端跳 `/login?redirect=...` 零 CSRF 复用账密/OTP/社交登录与 **P0 MFA 二阶段挑战**，再携 `satoken-admin` 调用 `/admin/ext/sso-server/authorize/{inspect,confirm}`；双轨守卫通过 `meta.allowZeroMenuAuth: true` 放行零菜单纯 SSO 员工；
  - **多租户与密钥/同意治理**：单全局 `issuer` + `id_token`/UserInfo 携带 `tenant_id` 与 `tenant_code` Claim、`sub` 统一全局雪花 `userId`、`email`/`phone` 按已同意 Scope 按需解密下发；`ext_sso_client` 按 `tenant_id` 隔离（平台客户端可配 `allow_cross_tenant`）；`ext_sso_jwk_key` 由平台 `tenant_id = 0` 集中维护（`ACTIVE` + `RETIRED_VERIFY_ONLY` 宽限 `7` 天共存，私钥 PEM `@FieldEncrypt(failOnDecryptError = true)`，首次启用分布式锁自生 RSA-2048）；`client_secret`（`ssosec_`）不可逆慢哈希 + 一次展示 + 主副双密钥宽限轮换（`0/1h/6h/24h/72h`，默认 `24h`）；`ext_sso_user_consent` 记住已同意 Scope 并监听 `UserDeletedEvent` 清理及联动吊销令牌；默认寿命 `code 60s`（Redis Lua `GETDEL`）、`AT 1h`、`id_token 1h`、`RT 7d`（一次一密 + Reuse Detection 家族吊销）；支持 RP-Initiated Logout（`/oauth2/logout`）；
  - **Cloud 网关 5 组精确路由**：`solid-ext-sso-server-wellknown`（`/.well-known/openid-configuration`、`/.well-known/jwks.json`）与 `solid-ext-sso-server-protocol`（`/oauth2/{authorize,token,userinfo,revoke,logout}`）路由至 `cloud-auth`，**全部进 `anonymous-only-paths`（严禁进 `exclude-paths`）**并排除加密/验签、公开/按客户端 `allowed_origins` 动态 CORS 放行；`solid-ext-sso-server-auth-admin`（`/admin/ext/sso-server/authorize/**`, `order: -10` ➔ `cloud-auth`）与 `solid-ext-sso-server-manage`（`/admin/ext/sso-server/**`, `order: 0` ➔ `cloud-system`）走 `/admin/**` 受保护路由；
  - **Flyway & 菜单**：独立双库 Flyway（`ext_sso_server`，顺位 **`210`**）建 3 表；`1000 组织权限` 下单一菜单 **`61000 统一身份源`**（`/ext/sso-server`，种子 **`61000 ~ 61999`**，三 Tab 管理台 + 个人中心 `profile-tab`「已授权应用」+ SPA `/sso/consent`，双轨 1:1 对称）；错码 **`122000 ~ 122999`**（底座 `67001~67999`）、开关 `ateng.solid.ext.sso-server.enabled=false`；`prod` 启用缺 Redis、非法 `@FieldEncrypt` 密钥、非 HTTPS `issuer` 或生产放开非 HTTPS `redirect_uri` 启动期 Fail-Fast 阻断。

---

## 4. 全局配额终审矩阵、裁剪清单与 `e2e/` 验收矩阵

### 4.1 全局配额终审矩阵（均默认 `enabled=false`、`requiresExtensions: []`）

| 扩展 ID / 后端模块 | Cloud 归口与桥接 | 网关路由与匿名白名单 | 表 / Flyway / 菜单种子 | 业务错码 / 底座错码 | 默认开关与裁剪/Compose 围栏 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **`task-center`**<br>`ateng-solid-ext-task-center` | `cloud-system` | `solid-ext-task-center` (`/admin/ext/task-center/**`, `response-timeout: 60000`, 零白名单) + 补齐 `solid-storage-local` (`60000`) | `ext_async_task`<br>Flyway `ext_task_center` (`180`)<br>`2000` 下 **`58000 异步任务中心`** (`58000~58002` / 号段 `58000~58999`, `/my/**` 自服务 + `manage`) + `header-right` (`order: 15`) | `119000 ~ 119999`<br>（无新增后端底座包） | `ateng.solid.ext.task-center.enabled=false`<br>`EXT:TASK_CENTER_COMPOSE`<br>`TASK_CENTER_{DEP,CFG}` |
| **`workflow`**<br>`ateng-solid-ext-workflow-{api,workflow}` | `cloud-system`<br>（按需挂薄 `RemoteWorkflowDubboFacade`） | `solid-ext-workflow` (`/admin/ext/workflow/**`, 零白名单) | `ext_wf_{process_def,process_def_version,instance,execution_token,task,task_history,cc_record}` (`table-prefix: ext_wf_`)<br>Flyway `ext_workflow` (`190`)<br>一级 **`59000 审批中心`** (`59100`~`59400`, `59000~59999`) | `120000 ~ 120999`<br>`ateng-boot-workflow`: `65001 ~ 65999` | `ateng.solid.ext.workflow.enabled=false`<br>`EXT:WORKFLOW_COMPOSE`<br>`WORKFLOW_{DEP,CFG}`<br>`adminWeb.packageDependencies`: `@atengk/flow-vue`, `@atengk/form-designer-vue` |
| **`audit-diff`**<br>`ateng-solid-ext-audit-diff` | `cloud-system` | `solid-ext-audit-diff` (`/admin/ext/audit-diff/**`, 零白名单) | `ext_audit_diff`<br>Flyway `ext_audit_diff` (`200`)<br>`4000` 下 **`60000 数据变更审计`** (`60000~60999`) + 第 6 壳位 `'oper-log-detail'` | `121000 ~ 121999`<br>`ateng-boot-audit-diff`: `66001 ~ 66999` | `ateng.solid.ext.audit-diff.enabled=false`<br>`EXT:AUDIT_DIFF_COMPOSE`<br>`AUDIT_DIFF_{DEP,CFG}` |
| **`sso-server`**<br>`ateng-solid-ext-sso-server-{api,auth,storage}` | `cloud-auth` + `cloud-system`<br>（+ 2 Cloud 薄桥接） | `solid-ext-sso-server-wellknown` (`/.well-known/*`) & `-protocol` (`/oauth2/*`) ➔ `cloud-auth` (`anonymous-only-paths` + 禁 crypto/sign + 动态 CORS)<br>`-auth-admin` (`/admin/ext/sso-server/authorize/**`, `order:-10` ➔ `cloud-auth`)<br>`-manage` (`/admin/ext/sso-server/**`, `order:0` ➔ `cloud-system`) | `ext_sso_{client,jwk_key,user_consent}`<br>Flyway `ext_sso_server` (`210`)<br>`1000` 下 **`61000 统一身份源`** (`61000~61999`) + `profile-tab` + SPA `/sso/consent` | `122000 ~ 122999`<br>`ateng-boot-oauth2-server`: `67001 ~ 67999` | `ateng.solid.ext.sso-server.enabled=false`<br>`EXT:SSO_SERVER_COMPOSE`<br>`SSO_SERVER_{DEP,CFG}`（含三切片与 2 薄桥接） |

### 4.2 `extensions-manifest.mjs` 裁剪边界与 Compose 围栏

1. **零跨扩展耦合与零新增 `SHARED_FOUNDATION_ASSETS`**：
   - Wave 3 (P1) 四项扩展全部满足 `requiresExtensions: []`，**无需在 `scripts/customize/extensions-manifest.mjs` 中新增任何 `SHARED_FOUNDATION_ASSETS` 引用计数资产**（`ateng-boot-storage`/`ateng-boot-excel` 为内核常驻基础设施，`ateng-boot-workflow` / `ateng-boot-audit-diff` / `ateng-boot-oauth2-server` 各自随单一扩展同裁，自研端 `@atengk/flow-vue` 与 `@atengk/form-designer-vue` 仅登记在 `ext-workflow` `adminWeb.packageDependencies` 并配置于 `admin-web` 独立异步拆包）；
   - **`ext-task-center` 独立于 `ext-file` 围栏**，各自维护独立 `TASK_CENTER_{DEP,CFG,COMPOSE}`，互不干扰。
2. **容器编排**：`deploy/compose/.env.example` 与 `compose*.yaml` 新增 `SOLID_EXT_TASK_CENTER_ENABLED=false`、`SOLID_EXT_WORKFLOW_ENABLED=false`、`SOLID_EXT_AUDIT_DIFF_ENABLED=false`、`SOLID_EXT_SSO_SERVER_ENABLED=false` 并分别包入独立 `EXT:*_COMPOSE` 围栏内。

### 4.3 `e2e/` 三配置档与裁剪回归黑盒验收矩阵

| 验证配置档 | 核心验证目标与必备检查点 |
| :--- | :--- |
| **`ext=off`（纯内核零回归）** | 顶栏无任务抽屉、`58000~61000` 菜单与一级「审批中心」均隐身、`OperLogDetailDrawer` 对 `ext-audit-diff` 零发请求、`login-config`/个人中心无 SSO 页签；`/admin/ext/{task-center,workflow,audit-diff,sso-server}/**`、`/oauth2/**`、`/.well-known/**` 均未挂载/拒止；第一阶段及 Wave 1/2/3(P0) 既有回归全绿。 |
| **`ext=on`（Wave 3 P1 全栈双端双态）** | ① **`ext-task-center`**：`super_admin` 切观察租户异步 `@DataScope` 导出验证 `[B65]` 修复、>500 行 `PARTIAL_COMMIT` 大导入与流式《纠错清单.xlsx》、运行中跨实例取消、IDOR 越权下载拒止、双轨 1:1 对称；<br>② **`ext-audit-diff`**：PII `phone`/`email` 脱敏对照 + 聚合关联译文、改密 `***[ENCRYPTED_CHANGED]`、角色修改合并停用扩展不误报删菜单、`sys.user.initPassword` 动态遮蔽、事务回滚零幻影 Diff、`OperLogDetailDrawer` 第 6 壳位联动与双轨 1:1 对称；<br>③ **`ext-sso-server`**：`Authorization Code + PKCE S256` 经 SPA `/sso/consent` ➔ `/login` ➔ **P0 MFA** ➔ 同意换码 ➔ 使用 `ateng-boot-social` 同标准 `RS256` JWKS 验签 `id_token` + `/oauth2/userinfo` Scope 裁剪 + RT 一次一密与 Reuse Detection 家族吊销 + `Client Credentials` + `AuthPostLogoutHook` 登出联动吊销 + 零菜单员工 SSO 成功 + `redirect_uri` 开放重定向拒止 + `anonymous-only-paths` 携带 `satoken-admin` 零污染 + 双轨 1:1 对称；<br>④ **`ext-workflow`**：发布强校验拦截断路图/非法控件、服务端防篡改拒止 `readonly`/`hidden` 提交与响应剥离 `hidden` 字段、条件分支 + 并行分叉汇聚 + 会签/或签阈值 + 退回清理兄弟令牌 + 部门负责人跳本人上溯汇报线、附件参与人防 IDOR、管理员强终/改派写 `@OperateLog`、自研端设计发布 ➔ VBen 端完整填单审批与纯 SVG 流程图高亮跨端联调。 |
| **`customize.sh --mode full` 裁剪回归** | 验证 P1 四项各自独立物理裁剪与联合裁剪：重点验证 `ext-sso-server` 三切片 + 2 薄桥接全净除、`ext-workflow` 双向 `-api`/门面与前端 2 专属依赖清理、`OperLogDetailDrawer` 第 6 壳位与 `meta.allowZeroMenuAuth` 在无扩展时零报错、`guards.mjs` 零残留且全端四合一与全套 ArchUnit 100% 通过。 |

---

## 5. 三大底座通用新建与增强台账（18 项已建单清单）

严格遵守 [`ADR-0004`](../adr/0004-foundation-driven-framework-coevolution.md) 与 [`foundation-first-gate.md`](../agents/foundation-first-gate.md)，以下 **18 项** 均保持 100% 脱离上层项目约定，已向三大上游仓库正式提交通用建仓 / 增强 Issue（外部三底座仓库源码保持 100% 零修改）：

### 5.1 `atengk/ateng-boot`（9 项：`B62` ~ `B70`）

| 编号 | 模块 / 类型 | 服务扩展 | 上游 Issue | 核心通用契约与改造摘要 |
| :---: | :--- | :--- | :---: | :--- |
| **`B62`** | **`ateng-boot-workflow`**（新建模块） | `ext-workflow` | [`#1233`](https://github.com/atengk/ateng-boot/issues/1233) | 自研轻量持久化审批流引擎（`WorkflowResultCode` `65001~65999`）：JSON 图/表单与不可变版本、7 类节点/7 类动作、结构化条件 DSL、MyBatis-Plus 默认仓储 SPI + `@Version` 条件更新 + 可配 `table-prefix`（默认 `wf_`）、双库 `MEDIUMTEXT`/`TEXT`、零重引擎依赖 |
| **`B63`** | **`ateng-boot-audit-diff`**（新建模块） | `ext-audit-diff` | [`#1234`](https://github.com/atengk/ateng-boot/issues/1234) | 轻量显式对象级 Diff 与脱敏 Starter（`AuditDiffResultCode` `66001~66999`）：`@DiffObject`/`@DiffField`/`@DiffIgnore` & `AuditDiffEngine`、高精度/集合差集、`IBaseEnum`+`DiffDictResolver`、三道 Fail-Safe 脱敏防线、截断与 `afterCommit`+`AsyncContext.wrap` 异步分发 SPI |
| **`B64`** | **`ateng-boot-oauth2-server`**（新建模块） | `ext-sso-server` | [`#1235`](https://github.com/atengk/ateng-boot/issues/1235) | 纯 JDK 21 + Redis Lua RFC 6749/7636/7009 & OIDC 1.0 Core 引擎（`OAuth2ServerResultCode` `67001~67999`）：PKCE `S256`、Discovery、多密钥 JWKS、`RS256` `id_token`、UserInfo、RT 一次一密与 Reuse Detection、RP-Initiated Logout、零通配 `redirect_uri` 及远端签名/密钥校验 SPI |
| **`B65`** | `ateng-boot-mybatis-plus`（阻断修复） | `ext-task-center` | [`#1236`](https://github.com/atengk/ateng-boot/issues/1236) | 新增并自动注册 `DataPermissionAsyncContextSnapshotProvider`，在 `AsyncContext.wrap` 透传并还原清理 `IGNORE_DEPTH` 与 `SUPER_ADMIN_DEPTH` |
| **`B66`** | `ateng-boot-excel`（增强） | `ext-task-center` | [`#1237`](https://github.com/atengk/ateng-boot/issues/1237) | `StreamingPageExportTemplate` 取消探针 `cancelledChecker`、`BatchValidationListener` 流式 `ExcelRowData<T>` 物理行号 + 进度/实时取消重载、抗 OOM 流式差错导出辅助 |
| **`B67`** | `ateng-boot-storage`（增强） | `ext-task-center` | [`#1238`](https://github.com/atengk/ateng-boot/issues/1238) | 新增可配置前缀 `{ prefix, maxAge }` 对象 TTL 过期清理调度（`LocalDriver`/`S3Driver` 一致且强防误删根目录） |
| **`B68`** | `ateng-boot-core`（增强） | `ext-workflow`, `ext-sso-server` | [`#1239`](https://github.com/atengk/ateng-boot/issues/1239) | `SpelUtil` 新增只读 `MapAccessor`、长度（`512`）/AST 深度/禁 `.matches(...)` ReDoS 护栏；`RsaUtil` 增补标准无符号大端 Base64URL `n`/`e` JWK 导出与 RFC 7638 `kid` Thumbprint |
| **`B69`** | `ateng-boot-web`（增强） | `ext-audit-diff` | [`#1240`](https://github.com/atengk/ateng-boot/issues/1240) | `OperateLogAspect#dispatchLog` 异步提交时显式包裹 `AsyncContext.wrap(...)` 保留自定义池链路与租户/用户上下文 |
| **`B70`** | `ateng-boot-satoken`（增强） | `ext-sso-server` | [`#1241`](https://github.com/atengk/ateng-boot/issues/1241) | `SaTokenExceptionHandler` 新增可配协议路径豁免能力，防止全局包装器劫持标准 HTTP `400`/`401` 协议响应 |

### 5.2 `atengk/ateng-cloud`（3 项：`C19` ~ `C21`）

| 编号 | 模块 / 类型 | 服务扩展 | 上游 Issue | 核心通用契约与改造摘要 |
| :---: | :--- | :--- | :---: | :--- |
| **`C19`** | `ateng-cloud-gateway`（增强） | `ext-task-center` | [`#220`](https://github.com/atengk/ateng-cloud/issues/220) | `GatewayCryptoFilter` / `GatewaySignGuardFilter` 补充识别办公文档（`openxml`/`ms-excel`）及归档（`zip`/`pdf`）流式 MIME 防误缓冲损坏 |
| **`C20`** | `ateng-cloud-gateway`（修复） | `ext-audit-diff` | [`#221`](https://github.com/atengk/ateng-cloud/issues/221) | `GatewayTraceFilter#resolveTraceId` 对齐下游 `TraceFilter#isValidTraceId` 长度（`<= 64`）与安全字符集（`[a-zA-Z0-9\-_.:]`）校验 |
| **`C21`** | `ateng-cloud-gateway`（增强） | `ext-sso-server` | [`#222`](https://github.com/atengk/ateng-cloud/issues/222) | 新增响应式动态路径级 CORS 来源校验 SPI `ReactiveCorsOriginProvider`，并加固标准表单协议端点的 `anonymous-only-paths` 与加解密排除诊断 |

### 5.3 `atengk/ateng-ui`（6 项：`U31` ~ `U36`）

> 注：`ateng-ui` 增强仅直接服务自研端（`ateng-solid-admin-web`）；VBen 端严守 `ADR-0010` 零 `@atengk/*` 约束，基于 `@vben/*` + `antdv-next` 按同等契约 1:1 / 分层对称自建。

| 编号 | 包 / 类型 | 服务端 | 上游 Issue | 核心通用契约与改造摘要 |
| :---: | :--- | :--- | :---: | :--- |
| **`U31`** | `@atengk/vue`（新 Hook） | 自研端 `task-center` | [`#402`](https://github.com/atengk/ateng-ui/issues/402) | 新增通用异步任务轮询状态机 `useAsyncTask`（`stopWhen` 终态自停、失焦暂停与复位立查、退避间隔、取消与卸载 `AbortController` 清理） |
| **`U32`** | `@atengk/core`（增强） | 自研端 `task-center`, `sso-server` | [`#403`](https://github.com/atengk/ateng-ui/issues/403) | 新增直链下载 `triggerUrlDownload`、`download` 可选 `POST`/进度、安全重定向清洗 `sanitizeRedirectTarget` 与浏览器 WebCrypto PKCE 工具 |
| **`U33`** | `@atengk/element-plus`（增强） | 自研端 `task-center`, `sso-server` | [`#404`](https://github.com/atengk/ateng-ui/issues/404) | `AtengExcelFeedback` 支持 `totalFailCount` 截断计数提示、`AtengExcelExport` 支持异步任务回执与静默开关，并沉淀一次性敏感凭据弹窗原语 |
| **`U34`** | `@atengk/element-plus`（新组件） | 自研端 `audit-diff` | [`#405`](https://github.com/atengk/ateng-ui/issues/405) | 新建零 `monaco-editor` 轻量结构化字段对比表格组件 `<AtengFieldDiffTable>`（标签/变化动作/`onlyChanged`/集合芯片/折展复制/暗黑适配） |
| **`U35`** | `@atengk/flow-vue`（修复+拆包） | 自研端 `workflow` | [`#406`](https://github.com/atengk/ateng-ui/issues/406) | 修复 `AtengFlowPropertyPanel` `isTaskNode` 误判并开扩展槽；修复 `AtengFlowViewer` 状态重置与边动画；导出剥离瞬态保留 `pointsList`/宽高；拆出 `./viewer` 子路径 |
| **`U36`** | `@atengk/form-designer-vue`（修复+拆包） | 自研端 `workflow` | [`#407`](https://github.com/atengk/ateng-ui/issues/407) | 统一控件短名与 `props.options`；修复 EP 适配器 `readonly` 退化与 `elTransferAdapter`；增强 `AtengSubForm` 列权限与校验；暴露 `ElUpload` 钩子与属性面板；拆出 `./renderer` 子路径 |

---

## 6. 下游实施顺位（`Spec 9A ➔ 9B ➔ 9C ➔ 9D`）、P2 毕业衔接与发版锁版硬门禁

按照 **「由轻到重、先高频基础单表再三切片协议最后压轴重型编排，每项严格先建/改底座并刷新本地 `-SNAPSHOT`/`yalc` ➔ 再拆详规 Spec ➔ 编码双态验收」** 原则推进：

1. **`Spec 9A` — `ext-task-center`（首波推进）**：
   - **前置底座准入**：须待 **`B65`**（`DataPermissionAsyncContextSnapshotProvider`）、**`B66`**（`ateng-boot-excel` 流式取消/行号/差错导出）、**`B67`**（前缀 TTL 清理）、**`C19`**（流式办公 MIME）与 **`U31`~`U33`** 在三底座 `dev` 闭环刷新 `-SNAPSHOT` / `yalc`；落地 `common/spi/task`、`ext-task-center` 单表与 `sys_user` 大数据流式接缝。
2. **`Spec 9B` — `ext-audit-diff`（第二波推进）**：
   - **前置底座准入**：须待 **`B63`**（`ateng-boot-audit-diff`）、**`B69`**（`OperateLogAspect` 异步透传）、**`C20`**（网关 `traceId` 对齐）与 **`U34`**（`<AtengFieldDiffTable>`）就绪；同步落地 `common/spi/audit`、`system` 8 大治理域显式接入及双轨前端第 6 核心壳位 `'oper-log-detail'`。
3. **`Spec 9C` — `ext-sso-server`（第三波推进）**：
   - **前置底座准入**：须待 **`B64`**（`ateng-boot-oauth2-server`）、**`B68`**（`RsaUtil` JWK/`kid`）、**`B70`**（`SaTokenExceptionHandler` 协议路径豁免）、**`C21`**（网关动态 CORS SPI）与 **`U32`** / **`U33`** 就绪；同步落地 `common/spi/auth` `AuthPostLogoutHook`、双轨 `meta.allowZeroMenuAuth`、Vite/Nginx 代理与三切片零私钥体系。
4. **`Spec 9D` — `ext-workflow`（第四波压轴推进）**：
   - **前置底座准入**：须待 **`B62`**（`ateng-boot-workflow`）、**`B68`**（`SpelUtil` `MapAccessor`+ReDoS 护栏）与 **`U35`** / **`U36`**（双编排包修复+子路径拆分）就绪；同步落地 `common/spi/notice` 下沉、`system-api` 部门负责人/连续汇报线接口、`ext-workflow-{api,workflow}` 及自研全功能 + VBen 规范运行态/纯 SVG 分层双轨。
5. **P2 梯队毕业衔接与发版锁版硬门禁**：
   - 总路线图 [`#190`](https://github.com/atengk/ateng-solid/issues/190) 继续保持 `OPEN`，P2 四项（`9. ext-ai`、`10. ext-document`、`11. ext-i18n`、`12. ext-pay`）保留在 `## Not yet specified` 暂不预先拆单，待维护者按节奏开启下一轮 `/wayfinder #190`；
   - 严格遵守 [`foundation-first-gate.md`](../agents/foundation-first-gate.md)：`dev` 分支允许依赖底座 `-SNAPSHOT` / `yalc` 推进编码、验收与关单；**任何向 `main` 合入与正式发版前，必须待 `ateng-boot`、`ateng-cloud`、`ateng-ui` 发布递进正式版本并回写锁版配置**。
