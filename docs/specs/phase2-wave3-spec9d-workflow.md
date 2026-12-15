# 第二阶段 Wave 3 详细实施规格 — Spec 9D：轻量审批工作流 (`ext-workflow`)

> **文档状态**：`已定稿 · T0 已闭环解锁（B62/B68/B72 已于隔离副本无痕刷新本地 ateng-boot 1.2.2-SNAPSHOT [提交 e997c440]，U35/U36 已重建 dist 并经 pnpm pack + yalc publish --push --replace 推送本地 Yalc [提交 4211e10]），具备按 T1 ~ T6 依次推进条件（合入 main 前须锁回三底座正式版）`（依据 [`AGENTS.md`](../../AGENTS.md) 重型任务门禁）。
>
> **上游蓝图与决策真源**：[Wave 3 (P1) 总蓝图](./phase2-wave3-p1-extensions-blueprint.md) · [P1-2 轻量审批工作流三底座调研](./_research/phase2-wave3-p1-workflow-foundations.md) · [`ADR-0002`（行级多租户 BIGINT 模型）](../adr/0002-multi-tenant-bigint-and-package-model.md) · [`ADR-0004`（零补丁底座协同）](../adr/0004-foundation-driven-framework-coevolution.md) · [`ADR-0005`（可插拔扩展模型）](../adr/0005-kernel-plus-pluggable-extensions.md) · [`ADR-0008`（脚手架脱壳与引用计数）](../adr/0008-scaffold-customization-and-agent-handoff.md) · [`ADR-0010`（双轨管理端架构）](../adr/0010-dual-admin-web-vben-architecture.md) · [`ADR-0023`（轻量审批工作流引擎与治理边界）](../../ateng-solid-server/docs/adr/0023-ext-workflow-engine-and-governance-architecture.md) · [`contracts.md`](../agents/contracts.md) · [`foundation-enhancements-checklist.md`](./foundation-enhancements-checklist.md)
>
> **关联路线图与上游底座单**：总路线图 [`atengk/ateng-solid#190`](https://github.com/atengk/ateng-solid/issues/190) · 调研单 [`#230`](https://github.com/atengk/ateng-solid/issues/230) · P1 收口单 [`#237`](https://github.com/atengk/ateng-solid/issues/237) · 后端底座 [`B62` (`atengk/ateng-boot#1233`)](https://github.com/atengk/ateng-boot/issues/1233)、[`B68` (`#1239`)](https://github.com/atengk/ateng-boot/issues/1239)、[`B72` (`#1255`)](https://github.com/atengk/ateng-boot/issues/1255) · 前端底座 [`U35` (`atengk/ateng-ui#406`)](https://github.com/atengk/ateng-ui/issues/406)、[`U36` (`#407`)](https://github.com/atengk/ateng-ui/issues/407)

---

## 1. 范围收敛、模块边界与明确非目标

### 1.1 本期交付范围（Spec 9D）

1. **共享内核最小增量深接缝（`common` / `system-api` / `system` / `ext-notice`）**：
   - **`ateng-solid-common/spi/notice`**：将原耦合于 `ext-notice` 内部的 `NoticeSendService` 与 `NoticeSendCommand` 抽离下沉至公共层（零耦合 `ext-notice` 内部枚举，默认提供 `@ConditionalOnMissingBean` `NoopNoticeSendService` 与 `NoticeCommonAutoConfiguration`）；`ext-notice` 启用时切换实现公共接口，实现待办/抄送/退回/归档站内信提醒零跨扩展编译耦合；
   - **`ateng-solid-system-api` & `system` & `cloud-system`**：`RecipientDeptOptionDTO` 增量新增 `leaderUserId`；`RemoteRecipientService` 增量新增 **`resolveDeptLeaderUserId(Long tenantId, Long deptId)`** 与 **`resolveReportingLineLeaderIds(Long tenantId, Long userId, int maxDepth, boolean skipSelf, boolean skipEmptyUpward)`**，同步在 `ateng-solid-cloud-system` `RemoteRecipientDubboFacade` 补齐 `1:1` `@DubboService` 薄委托。
2. **官方可插拔扩展 `ext-workflow`（双模块同源装配 + 单轨 Flyway + 8 表体系）**：
   - 新建纯契约模块 **`ateng-solid-ext-workflow-api`**（`io.github.atengk.solid.ext.workflow.api`）与业务实现模块 **`ateng-solid-ext-workflow`**（`io.github.atengk.solid.ext.workflow`），同源装配至 `bootstrap` + `ateng-solid-cloud-system`（按需挂薄 `RemoteWorkflowDubboFacade`），坚守 `requiresExtensions: []`，独占业务错误码段 **`120000 ~ 120999`**（首期收敛 `120001 ~ 120025`）；
   - `ExtWorkflowEnvironmentPostProcessor` 单开关（`ateng.solid.ext.workflow.enabled`，默认 `false`）联动推导 `ateng.boot.workflow.*`，并关闭底座重复 Flyway 自动装配（`ateng.boot.workflow.flyway.enabled=false`）；`SolidExtensionDescriptor` 声明 `id = "workflow"`、`isTenantPackageGated() = true`、`isExposeBeforeLogin() = false`；
   - 由上层注册单轨双库 `ExtensionFlywayConventions`（`ext_workflow`，顺位 **`190`**，基线 `"0"`，历史表 `flyway_schema_history_ext_workflow`）：初始化 7 张引擎物理表（`ext_wf_{process_def,process_def_version,instance,execution_token,task,task_history,cc_record}`，显式登记为 `ADR-0002` `VARCHAR(64)` 授权例外）+ 1 张上层防越权附件台账表 **`ext_wf_attachment`**（坚守 `tenant_id BIGINT`），并在独立一级目录 **`59000 审批中心`** 下幂等写入确定性菜单与 6 项精简权限种子 **`59000 ~ 59401`**（`platform_only = 0`）；
   - 完整交付 7 类节点、7 类动作、6 类选人全量在职/租户/候选池守卫、`EmptyAssigneePolicy.FAIL_FAST` 默认兜底、节点动作策略、双端同源 14+3 规范表单发布强校验与防篡改、受控 `/admin/ext/workflow/attachments/**` 附件端点、读侧多视角 `HIDDEN` 仲裁、`afterCommit` 通知联动、只读内置预设模板库及 `prod` 启动 Fail-Fast 守卫。
3. **Cloud 网关路由、Compose 与裁剪回归**：
   - `ateng-solid-cloud-gateway` 与 Nacos 模板声明 `solid-ext-workflow`（`/admin/ext/workflow/**` ➔ `lb://ateng-solid-cloud-system`，强制登录零白名单，`response-timeout: 60000`）；
   - `deploy/compose/` 围栏 `EXT:WORKFLOW_COMPOSE` 与 `scripts/customize/extensions-manifest.mjs` 完整纳管（`adminWeb.packageDependencies: ['@atengk/flow-vue', '@atengk/form-designer-vue']`、无新增 `SHARED_FOUNDATION_ASSETS`）。
4. **分层双轨前端（严守 `ADR-0010`，零新增第 7 核心壳位）**：
   - **自研端（`admin-web`）**：消费 `@atengk/flow-vue` / `@atengk/form-designer-vue` 根入口实现全屏 `/ext/workflow/designer/:id` 设计器，运行态页（`59100`/`59200`/`59400`）仅消费轻量 `./viewer` & `./renderer` 子路径并配置 `vite.config.ts` 独立异步拆包；
   - **VBen 端（`admin-web-vben`，零 `@atengk/*`、零 LogicFlow 编辑态）**：`59300` 承担列表、预设创建、标准 JSON 导入导出（前置干跑校验）与发布治理；`59100`/`59200`/`59400` 100% 对称交付完整运行态（`WorkflowSchemaForm` ➔ `useVbenForm` + ~250 行纯 SVG `<WorkflowSvgViewer>`）。

### 1.2 明确非目标（Out of Scope）

1. **严禁引入重型第三方引擎或做 BPMN 2.0 XML 兼容**：绝不引入 Flowable / Activiti / Camunda / Warm-Flow，原生面向 JSON 图与 JSON Schema 表单；
2. **明确延后至 Wave 3 之后迭代的高级流转特性**：前加签 / 后加签、离岗委托代理、节点超时自动催办 / 自动通过；
3. **表单严格禁止非规范扩展**：严禁在工作流表单中放入自由 JS 脚本回调、裸 HTML、富文本 `editor` / 代码 `code-editor` / 手写签名 `signature` 等超出双端 14+3 白名单的控件；
4. **首期不强绑 `AuditDiffService`（`ext-audit-diff`）**：治理与特权干预写操作全部标 `@OperateLog`，实例全量动作记入不可变 `ext_wf_task_history`，维持 `Spec 9B`「首期仅默认纳管 `system` 8 大治理域」边界；
5. **不新增前端第 7 核心壳位或顶栏待办冗余入口**：待办提醒通过 `NoticeSendService` 复用既有顶栏通知铃铛 SSE 与 `bizUrl` 跳 `/ext/workflow/workbench`，`59200` 四 Tab 内建计数徽标；
6. **不经 Flyway 向业务表写入示范流程脏数据**：预设示范流程通过只读 API `GET /admin/ext/workflow/definitions/presets` 按需一键创建草稿；
7. **严禁直接透传底座带 `NumericLongSerializer` 的 VO 至管理端 HTTP 响应**：所有雪花 `Long` 主外键在 `ext-workflow` 出参 VO 层重映射为普通 `Long`（遵循 `contracts.md` 序列化为 JSON `string`），彻底杜绝前端 19 位主键精度丢失；
8. **严禁在上层为底座缺口打绕过补丁**：发现的 `[B72]`（`WorkflowEdge.properties` 与 `FieldPermissionGuard` 二级列权限）先经底座 `dev` 闭环后推进编码，外部三底座源码非经确认保持只读，VBen 端严禁引入任何 `@atengk/*` 包。

---

## 2. 共享内核最小增量深接缝（`common` / `system-api` / `system` / `ext-notice`）

### 2.1 `ateng-solid-common/spi/notice` 站内通知 SPI 下沉

参考既有 `io.github.atengk.solid.common.spi.message` 与 `MessageCommonAutoConfiguration` 范式，在 `ateng-solid-common` 新增纯 Java 站内通知契约（绝不引用 `ext-notice` 模块内部枚举类）：

```java
package io.github.atengk.solid.common.spi.notice;

/**
 * 面向后端内部业务域的站内通知投递门面（SPI）：默认生成站内信（MESSAGE）并协同 SSE 红点推送。
 * 扩展 ext-notice 未启用或被裁剪时自动退化为 NoopNoticeSendService，保证零跨扩展强耦合。
 *
 * @author Ateng
 * @since 2026-12-15
 */
public interface NoticeSendService {

    /**
     * 指示底层站内通知服务是否已真正装配启用（Noop 默认实现返回 false）。
     *
     * @return true 表示通知中心可用
     */
    default boolean isAvailable() {
        return false;
    }

    /**
     * 按命令立即发送或定时发送内部通知（未传 noticeType 时默认体裁为 MESSAGE）。
     *
     * @param command 内部发信命令参数
     * @return 生成的通知主键（Noop 退化实现返回 null）
     */
    Long sendNotice(NoticeSendCommand command);
}
```

```java
package io.github.atengk.solid.common.spi.notice;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.io.Serial;
import java.io.Serializable;
import java.time.LocalDateTime;
import java.util.List;

/**
 * 内部业务域站内通知投递命令（纯 Java 载荷，零 ext-notice 枚举强依赖）。
 *
 * @author Ateng
 * @since 2026-12-15
 */
@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class NoticeSendCommand implements Serializable {

    @Serial
    private static final long serialVersionUID = 1L;

    /** 目标租户主键（为空时回退当前上下文生效租户） */
    private Long tenantId;
    /** 通知标题（必填） */
    private String title;
    /** 通知纯文本正文（必填） */
    private String content;
    /** 通知体裁编码（默认 MESSAGE，可选 ANNOUNCEMENT） */
    @Builder.Default
    private String noticeType = "MESSAGE";
    /** 重要程度编码（默认 NORMAL，可选 IMPORTANT / URGENT） */
    @Builder.Default
    private String level = "NORMAL";
    /** 投递范围（ALL / DEPT / ROLE / USER，必填） */
    private String targetType;
    /** 定向目标主键列表（ALL 时可空） */
    private List<Long> targetIds;
    /** 可选站内相对路由（如 /ext/workflow/workbench?tab=todo&instanceId=...） */
    private String bizUrl;
    /** 可选定时发布时间（为空立即发布） */
    private LocalDateTime publishTime;
    /** 可选发布人用户主键快照 */
    private Long publishUserId;
    /** 可选发布人名称快照 */
    private String publishUserName;
}
```

- **Noop 兜底与自动装配**：
  - `NoopNoticeSendService implements NoticeSendService`：`isAvailable()` 返回 `false`、`sendNotice(command)` 直接静默返回 `null`（满足待办提醒非阻断静默降级契约）；
  - `io.github.atengk.solid.common.autoconfigure.NoticeCommonAutoConfiguration`（注册至 `ateng-solid-common/.../AutoConfiguration.imports`）：`@Bean @ConditionalOnMissingBean(NoticeSendService.class)` 注册 `NoopNoticeSendService`；
- **`ext-notice` 协同切换**：删除原 `ateng-solid-ext-notice/.../{service/NoticeSendService.java,spi/NoticeSendCommand.java}`，`ExtNoticeManageService` 改实现 `io.github.atengk.solid.common.spi.notice.NoticeSendService`（并覆写 `isAvailable()` 返回 `true`），确保 `@ConditionalOnMissingBean` 自动让位；全仓检索 `NoticeSendService`/`NoticeSendCommand` 确认零外部调用破坏性影响。

### 2.2 `ateng-solid-system-api` + `system` + `cloud-system` 组织与汇报线最小增量

1. **`RecipientDeptOptionDTO` 增量**：在 `io.github.atengk.solid.system.api.dto.RecipientDeptOptionDTO` 新增可选字段 `private Long leaderUserId;`（`RemoteRecipientServiceImpl` 填充 `dept.getLeaderUserId()`，零手机号/邮箱外泄）。
2. **`RemoteRecipientService` & `RemoteRecipientDubboFacade` 新增 2 个契约方法**（`cloud-system` `RemoteRecipientDubboFacade` 同步 `1:1` 委托透传）：

```java
/**
 * 解析指定租户内某个部门当前的有效负责人用户主键（校验部门启用未删且负责人用户启用未删、归属同租户）。
 *
 * @param tenantId 显式定界的租户主键，不可为 {@code null}
 * @param deptId   目标部门主键，不可为 {@code null}
 * @return 合法在职负责人用户主键；部门/负责人不存在、已停用或已删除时返回 {@code null}
 */
Long resolveDeptLeaderUserId(Long tenantId, Long deptId);

/**
 * 解析指定用户所属部门起算的连续汇报线部门负责人有序列表（由近及远逐级上溯祖先部门）。
 *
 * @param tenantId        显式定界的租户主键，不可为 {@code null}
 * @param userId          起始用户主键（通常为流程发起人），不可为 {@code null}
 * @param maxDepth        最多解析返回的上级层级数（小于等于 0 返回空列表，服务端限制上界不超过 10）
 * @param skipSelf        若部门负责人恰好为 {@code userId} 本人，是否自动跳过并继续向父部门上溯
 * @param skipEmptyUpward 当某级部门未设负责人或负责人已停用/离职时，是否跳过该级继续向更高层祖先部门递补；
 *                        为 {@code false} 时若遇中间部门有效负责人缺失则停止继续上溯或留空由上层空策略处理
 * @return 去重且按汇报层级从低到高排序的有效负责人用户主键列表（均校验同租户在职未删；无匹配返回空集合）
 */
List<Long> resolveReportingLineLeaderIds(Long tenantId, Long userId, int maxDepth,
                                         boolean skipSelf, boolean skipEmptyUpward);
```

- **`RemoteRecipientServiceImpl` 实现精确规约**：
  1. 在 `TenantContextHolder.runWithTenant(tenantId, ...)` 且 `DataPermissionContextHolder.runWithoutPermission(...)` 下查 `sys_user`（核对用户存在、启用未删、`tenantId` 一致）取得起始 `deptId`；
  2. 加载当前租户全量部门索引（一次查询，**零 N+1**），以起始 `deptId` 为起点沿 `parentId` 逐级上溯（配 `Set<Long> visitedDepts` 防环死循环）；
  3. 对途经部门仅当部门未删且 `status == 0` 时纳入判断：若存在 `leaderUserId` 且批量核验该用户在同租户启用未删（`status == 0 && deleted == 0`），结合 `skipSelf`（当 `Objects.equals(leaderUserId, userId) && skipSelf` 时跳过本级继续上溯）收集并保序去重；
  4. 若某级部门未设 `leaderUserId` 或负责人非在职启用状态：`skipEmptyUpward == true` 时继续上溯父部门；`skipEmptyUpward == false` 时若本级就是第 1 级（如 `DEPT_LEADER` 直属负责人场景）或已中断连续链则立即停止追加并由调用方决定空策略；达到 `maxDepth`（硬上限 `10`）即停。

---

## 3. `ext-workflow` 后端双模块、8 表模型、安全边界与全量 API 契约

### 3.1 双模块边界、单开关联动与 `prod` Fail-Fast

1. **模块划分与依赖边界**（严守 `ArchitectureGuardTest` 规则 2/8/14/16/18 与 `CloudSystemArchitectureGuardTest`）：

| 模块 | 根包与挂载壳 | 允许依赖 | 严禁依赖 |
| :--- | :--- | :--- | :--- |
| **`ateng-solid-ext-workflow-api`** | `io.github.atengk.solid.ext.workflow.api`<br>（被 `-workflow`、`cloud-system`、`biz-*` 共引） | `ateng-solid-common`、`ateng-boot-core`、`ateng-boot-workflow`（仅引入公开模型/SPI 接口，零 Web/MyBatis/Flyway/Dubbo 注解） | `spring-boot-starter-web`、`mybatis-plus`、`system`、`auth`、`security` |
| **`ateng-solid-ext-workflow`** | `io.github.atengk.solid.ext.workflow`<br>（同源装配至 `bootstrap` + `ateng-solid-cloud-system`） | `common`、`system-api`、`ext-workflow-api`、`ateng-boot-workflow`、`ateng-boot-web`、`ateng-boot-satoken`、`ateng-boot-mybatis-plus`、`ateng-boot-storage`、`ateng-boot-flyway`(`optional`)、`ateng-boot-redis`(`optional`) | `system` 实现、`auth`、`security`、`ext-file`、`ext-notice`、`ext-message`、`ext-audit-diff`、`cloud-*` |

2. **`ateng-solid-ext-workflow-api` 纯契约核心导出**：
   - **`RemoteWorkflowService`（纯 Java 远程契约，支持 `bizType` + `bizKey` 外部业务单据按需接入）**：
     - `WorkflowRemoteInstanceDTO startProcess(WorkflowRemoteStartCommand command)`（含 `tenantId`、`starterUserId`、`processKey`、`versionNo`、`bizType`、`bizKey`、`title`、`formData`、`variables`、`starterSelectedAssignees`、`ccUserIds`、`comment`、`preventDuplicateActiveBusinessKey`）；
     - `WorkflowRemoteInstanceDTO getInstance(Long tenantId, Long instanceId)`；
     - `WorkflowRemoteInstanceDTO withdraw(Long tenantId, Long operatorUserId, Long instanceId, String comment)`；
     - `WorkflowRemoteInstanceDTO terminate(Long tenantId, Long operatorUserId, Long instanceId, String reason)`；
     - `List<WorkflowRemoteHistoryDTO> listTaskHistories(Long tenantId, Long instanceId)`；
   - **`WorkflowStatusChangedEvent`（`DomainEvent`，`afterCommit` 派发）**：含 `eventId`、`occurredAt`、`tenantId`、`instanceId`、`processKey`、`versionNo`、`bizType`、`bizKey`、`previousStatus`、`currentStatus`、`operatorUserId`（供下游 `biz-*` 扩展监听更新单据状态）；
   - **`SolidWorkflowServiceTaskHandler extends WorkflowServiceTaskHandler`**：增量提供 `default String getDisplayName()` 与 `default String getDescription()`，供白名单列表发现接口展示中文名与说明（向下兼容直接注册底座 `WorkflowServiceTaskHandler`）；
   - **`WorkflowCategoryEnum implements IBaseEnum<String>`（`@EnumAlias("workflowCategory")`）**：
     `GENERAL("GENERAL", "综合行政")`、`HR("HR", "人事考勤")`、`FINANCE("FINANCE", "财务费控")`、`IT("IT", "研发运维")`、`PURCHASE("PURCHASE", "采购合同")`、`OTHER("OTHER", "其他")`——自动经内核 `/admin/system/enums` 暴露，零多租户字典种子负担；
   - **`ExtWorkflowResultCode`（`120001 ~ 120025`）**、**`SolidExtWorkflowProperties`**、**`ExtWorkflowEnvironmentPostProcessor`**。

3. **`SolidExtWorkflowProperties`（前缀 `ateng.solid.ext.workflow`）**：

| 配置键 | 类型 | 默认值 | 说明与边界 |
| :--- | :--- | :---: | :--- |
| `enabled` | `boolean` | `false` | 双层可选运行总开关（对应 `SOLID_EXT_WORKFLOW_ENABLED`） |
| `max-nodes-per-graph` | `int` | `100` | 单流程定义图最大节点数硬上限 |
| `max-definition-json-bytes` | `int` | `524288` | `graph + formSchema + fieldPermissions + policy` 序列化 JSON 合计字节上限（`512KB`） |
| `max-report-line-depth` | `int` | `5` | 连续汇报线选人最大解析层级上限（范围 `1 ~ 10`） |
| `attachment.upload-mode` | `UploadMode` | `AUTO` | `AUTO \| SERVER_PROXY`（S3 态直传；Local 态受控流分片代理，守住全局 `5MB` Multipart） |
| `attachment.max-file-size` | `DataSize` | `20MB` | 单个审批附件体积上限（`1MB ~ 100MB`） |
| `attachment.part-size` | `DataSize` | `5MB` | 分片大小（S3 下限 `5MB`；`SERVER_PROXY` 上限 `8MB`） |
| `attachment.upload-session-ttl` | `Duration` | `1h` | 附件上传票据有效时长 |
| `attachment.download-url-ttl` | `Duration` | `5m` | 现签下载短链 TTL（强制 `Content-Disposition: attachment`） |
| `attachment.draft-retention` | `Duration` | `24h` | 未绑定（`DRAFT`）孤儿附件保留时长 |
| `attachment.cleanup-cron` | `String` | `"0 55 3 * * ?"` | 每日低峰清理过期 `DRAFT` 附件 Cron |
| `attachment.allowed-extensions` | `List<String>` | `pdf,doc,docx,xls,xlsx,ppt,pptx,txt,csv,png,jpg,jpeg,webp,zip` | 附件白名单小写扩展名（严格禁 `html/svg/js/exe/sh` 等可执行脚本扩展名） |
| `notify.notice-enabled` | `boolean` | `true` | 是否通过 `NoticeSendService` 发送待办/抄送/退回/结果站内信（无 `ext-notice` 自动 Noop） |
| `notify.message-template-codes` | `MessageTemplateCodes` | 全 `null` | Opt-in 外部消息模板编码：`taskCreated` / `ccCreated` / `returned` / `processCompleted`（非空才调用 `MessageSendService#sendAfterCommit`） |

4. **`ExtWorkflowEnvironmentPostProcessor`（注册于 `-api` 的 `META-INF/spring.factories`）**：
   - 采用最低优先级 `addLast` 注入（`DEFAULTS_PROPERTY_SOURCE_NAME = "atengSolidExtWorkflowDefaults"`）；
   - **`enabled = false`**：注入 `ateng.boot.workflow.enabled = false` 与 `ateng.boot.workflow.flyway.enabled = false`（确保底座零挂载、零建表）；
   - **`enabled = true`**：默认注入以下锁定参数（显式高优先级配置仍可按需覆盖）：
     - `ateng.boot.workflow.enabled = true`
     - `ateng.boot.workflow.flyway.enabled = false`（**关闭底座重复 Flyway 注册，由上层单轨 `ext_workflow` 接管**）
     - `ateng.boot.workflow.table-prefix = ext_wf_`
     - `ateng.boot.workflow.storage-mode = MYBATIS_PLUS`
     - `ateng.boot.workflow.field-permission-mode = REJECT`
     - `ateng.boot.workflow.default-empty-assignee-policy = FAIL_FAST`
     - `ateng.boot.workflow.condition.spel-enabled = false`
     - `ateng.boot.workflow.max-auto-steps = 64`
     - `ateng.boot.workflow.max-condition-depth = 16`
     - `ateng.boot.workflow.metrics.enabled = true`

5. **`SolidExtensionDescriptor` & `ExtWorkflowProdFailFastGuard`**：
   - **`SolidExtensionDescriptor`**：`getExtensionId()` 返回 `"workflow"`；`isTenantPackageGated()` 返回 **`true`**（由租户套餐菜单边界管控）；`isExposeBeforeLogin()` 返回 `false`；
   - **`ExtWorkflowProdFailFastGuard`**（仅 `enabled=true` 且激活 `prod`/`production`/`prod-*`/`prod_*` Profile 触发 `SmartInitializingSingleton`）：
     1. 容器必须存在 `StringRedisTemplate`（确保 `RedisWorkflowLockProvider` 激活，严禁生产多实例退化单机锁导致 Join/会签竞态，缺失抛 `IllegalStateException`）；
     2. `ateng.boot.workflow.storage-mode` 必须等于 `MYBATIS_PLUS`（严禁退化至 `IN_MEMORY`，否则抛 `IllegalStateException`）；
     3. 若显式开启 `ateng.boot.workflow.condition.spel-enabled=true`，启动打印显式安全 `WARN` 提示（不阻断运维自主显式配置）。

### 3.2 单轨双库 Flyway（`ext_workflow`，顺位 `190`）、8 表 DDL 与 `59000 ~ 59401` 种子

- **迁移注册**：使用 `ExtensionFlywayConventions` 注册唯一扩展迁移模块：`module = "ext_workflow"`、`order = 190`、`baselineVersion = "0"`、`historyTable = "flyway_schema_history_ext_workflow"`、`locations = "classpath:db/migration/ext_workflow/{vendor}"`（`mysql/` 与 `postgresql/` 完全对称）。

> **对 [`ADR-0002`](../adr/0002-multi-tenant-bigint-and-package-model.md) 的显式授权例外声明**：
> 1. 7 张引擎物理表（`ext_wf_process_def`、`ext_wf_process_def_version`、`ext_wf_instance`、`ext_wf_execution_token`、`ext_wf_task`、`ext_wf_task_history`、`ext_wf_cc_record`）直接承接底座 `ateng-boot-workflow` 通用仓储模型（`tenant_id VARCHAR(64)`、`starter_id`/`assignee_id`/`operator_id` `VARCHAR(64)`、JSON 列 MySQL `MEDIUMTEXT` / PG `TEXT`、并经 `WorkflowTenantIgnoreTableProvider` 豁免全局行级拦截器由仓储显式追加等值约束），已作为授权例外登记于 [`ADR-0023`](../../ateng-solid-server/docs/adr/0023-ext-workflow-engine-and-governance-architecture.md)，`ext-workflow` 上层服务始终向底座 `WorkflowTenantProvider` / `WorkflowOperatorProvider` 注入严格校验后的 `String.valueOf(tenantId)` 与 `String.valueOf(userId)`；
> 2. 上层新增第 8 张附属台账表 **`ext_wf_attachment`** 严格回归并遵守 `ADR-0002`（`tenant_id BIGINT NOT NULL DEFAULT 0`、`TenantAware<Long>`、`BaseIdEntity`）。

1. **7 张引擎表结构（与 `ateng-boot-workflow` `V1__init_workflow_tables.sql` + `table-prefix=ext_wf_` 100% 同构，索引均带 `ext_wf_` 前缀防 H2 冲突）**：
   - `ext_wf_process_def`（主模板与草稿 JSON、`latest_version`、`published_version`、`version`、`deleted`；`UNIQUE uk_ext_wf_def_key (tenant_id, process_key, deleted)`）；
   - `ext_wf_process_def_version`（不可变发布快照；`UNIQUE uk_ext_wf_ver_key (tenant_id, process_key, version_no)`）；
   - `ext_wf_instance`（运行实例、`form_data_json` & `variables_json` & `starter_selected_assignees_json`、`version`、`deleted`）；
   - `ext_wf_execution_token`（执行令牌树、`parent_token_id`、`fork_node_id`、`join_node_id`、`version`、`deleted`）；
   - `ext_wf_task`（待/已办任务、`sign_type`、`status`、`due_time`、`finish_time`、`version`、`deleted`）；
   - `ext_wf_task_history`（全量不可变审批流水，无软删）；
   - `ext_wf_cc_record`（抄送收件箱、`read_status`、`read_time`，无软删）。

2. **第 8 表：`ext_wf_attachment`（`BaseIdEntity` + `TenantAware<Long>`，无软删）**：

| 列名 | MySQL 类型 | PG 类型 | 约束与语义说明 |
| :--- | :--- | :--- | :--- |
| `id` | `BIGINT` | `BIGINT` | 主键（雪花 ID，即接口出参 `fileId`） |
| `tenant_id` | `BIGINT` | `BIGINT` | `NOT NULL DEFAULT 0`；所属工作租户 ID（遵守 `ADR-0002`） |
| `instance_id` | `BIGINT` | `BIGINT` | `NULL`；`DRAFT` 上传期为 `NULL`，提交/审批绑定后固化实例 ID |
| `field_key` | `VARCHAR(128)` | `VARCHAR(128)` | `NULL`；绑定时记录所属表单字段路径（顶层 `fieldKey` 或子表 `subformKey.childKey`） |
| `uploader_id` | `BIGINT` | `BIGINT` | `NOT NULL`；上传人用户 ID |
| `object_key` | `VARCHAR(512)` | `VARCHAR(512)` | `NOT NULL`；`StorageOperations` 对象键（`workflow/attachments/{tenantId}/{yyyyMMdd}/{id}.{ext}`） |
| `file_name` | `VARCHAR(255)` | `VARCHAR(255)` | `NOT NULL`；过滤控制字符/路径穿越后的安全原始文件名 |
| `file_ext` | `VARCHAR(16)` | `VARCHAR(16)` | `NOT NULL`；小写扩展名 |
| `content_type` | `VARCHAR(128)` | `VARCHAR(128)` | `NOT NULL`；核验魔数后的安全 MIME 类型 |
| `file_size` | `BIGINT` | `BIGINT` | `NOT NULL`；真实落盘字节大小 |
| `status` | `VARCHAR(16)` | `VARCHAR(16)` | `NOT NULL`；`DRAFT`（未绑表单）/ `BOUND`（已绑实例，不可再改绑） |
| `create_time` | `DATETIME` | `TIMESTAMP` | `NOT NULL`；创建时间 |
| `update_time` | `DATETIME` | `TIMESTAMP` | `NOT NULL`；更新时间 |

- **索引**：`UNIQUE uk_ext_wf_att_obj (object_key(255))`（PG 上为 `UNIQUE (object_key)`）、`KEY idx_ext_wf_att_inst (tenant_id, instance_id, field_key)`、`KEY idx_ext_wf_att_draft (status, create_time)`。

3. **确定性一级目录、子菜单与精简 6 权限种子（`59000 ~ 59401`，挂于根目录 `0`，`platform_only = 0`）**：

| ID | 父 ID | 类型 | 名称 | `path` / `component` / `redirect` | `perms` |
| :---: | :---: | :---: | :--- | :--- | :--- |
| `59000` | `0` | `M` | `审批中心` | `/ext/workflow` · `NULL` · `/ext/workflow/workbench` (`sort=5`, `icon='Stamp'`, `platform_only=0`) | `NULL` |
| `59100` | `59000` | `C` | `发起申请` | `/ext/workflow/start` · `ext/workflow/start/index` (`sort=1`, `keep_alive=1`, `icon='EditPen'`) | `ext:workflow:start` |
| `59200` | `59000` | `C` | `我的审批` | `/ext/workflow/workbench` · `ext/workflow/workbench/index` (`sort=2`, `keep_alive=1`, `icon='Finished'`) | `ext:workflow:approve` |
| `59300` | `59000` | `C` | `流程定义` | `/ext/workflow/definition` · `ext/workflow/definition/index` (`sort=3`, `keep_alive=1`, `icon='Share'`) | `ext:workflow:definition` |
| `59301` | `59300` | `F` | `流程发布与启停` | `NULL` | `ext:workflow:publish` |
| `59400` | `59000` | `C` | `实例监控` | `/ext/workflow/instance` · `ext/workflow/instance/index` (`sort=4`, `keep_alive=1`, `icon='DataAnalysis'`) | `ext:workflow:monitor` |
| `59401` | `59400` | `F` | `实例强终与改派` | `NULL` | `ext:workflow:intervene` |

> **细粒度权限与目录访问规则**：
> - `59000` 顶级 `M` 目录默认 `redirect: '/ext/workflow/workbench'`（双轨动态路由生成时自动将首跳重定向收敛至当前用户有权的第一个可见子菜单，防止仅持 `ext:workflow:start` 无 `approve` 权限的用户点击顶级目录跳 `/403`）；
> - 持有 `ext:workflow:start` **或** `ext:workflow:approve` 任一权限均可调用本人关联实例详情、撤回、重提、查看「我发起的」列表；`ext:workflow:approve` 同时覆盖待我审批、我已审批、抄送给我与待办办理操作。

### 3.3 多租户观察态隔离、参与人 IDOR 与读侧 `HIDDEN` 字段剥离仲裁

1. **平台 `super_admin` 跨租户观察态严格分离**：
   - 当当前登录态归属租户 `ownerTenantId == 0L` 且 `X-Tenant-Id` 解析的生效工作租户 `effectiveTenantId != 0L` 时（跨租户观察态）：
     - **允许**：`59300` 流程定义治理（查询/预设/校验/保存草稿/发布/挂起/恢复/删除）、`59400` 实例监控治理（分页/详情/流水/流程图/强制改派/强制终止）与白名单发现查询；
     - **明确拒止**（抛出 `120003 OBSERVATION_PERSONAL_ACTION_FORBIDDEN`）：`59100` 发起申请（`POST /instances/start`、`resubmit`、`withdraw`）、`59200` 办理任务/人工抄送/读抄送收件箱、以及提交前上传 `DRAFT` 审批附件（超管在租户 `T` 组织树中无归属部门与汇报线，禁止污染业务待办与组织架构）；
     - 同步确保底座 `WorkflowTenantProvider` / `WorkflowOperatorProvider` 从当前请求上下文获取 `effectiveTenantId`（`String.valueOf`）与真实 `userId`（`String.valueOf`）。
2. **实例防越权（IDOR）可见性校验**：
   - 任何个人侧接口（`/instances/{id}`、`/instances/{id}/diagram`、`/instances/{id}/histories`）必须先校验当前用户满足下列四条件之一（否则一律按 `120004 WORKFLOW_INSTANCE_ACCESS_DENIED` 拒止，禁止探测他人实例存在性）：
     1. 当前用户为实例 `starterId`；
     2. 当前用户为该实例下任意一条 `ext_wf_task`（无论 `PENDING`/`APPROVED`/`REJECTED`/`RETURNED`/`TRANSFERRED`/`CANCELED`/`WITHDRAWN`）的 `assigneeId`；
     3. 当前用户为该实例下任意一条 `ext_wf_cc_record` 的 `receiverId`；
     4. 当前请求携带 `ext:workflow:monitor` 权限且经监控入口/监控视图访问。
3. **读侧 `HIDDEN` 字段剥离仲裁器（`WorkflowFormReadMasker`）**：
   - **待办办理视图**（`GET /tasks/{taskId}`）：严格读取该 `task.nodeId` 的有效字段权限矩阵，递归剥离 `formData` 中所有标记为 `HIDDEN` 的顶层字段及 `subformKey.childKey` 明细列键；
   - **个人实例详情视图**（`GET /instances/{instanceId}` 非监控视角）：收集当前用户在该实例的**真实关联节点集合**：
     - 若为 `starterId`，纳入 `START`；
     - 若为该实例任意 `ext_wf_task` 的 `assigneeId`，纳入对应 `task.nodeId`；
     - 若通过自动节点 `CC_TASK` 收到抄送（`cc.nodeId` 为 `CC_TASK`），纳入对应节点矩阵（或若未单独配则继承可见并集）。
     - **可见并集仲裁**：对每一个字段（含 `subformKey.childKey`），只要在用户关联节点集合中**存在至少一个节点**权限不为 `HIDDEN` 即保留展示；若全部关联节点均标 `HIDDEN`，则从响应 `formData` 中彻底删除该键（同时在返回的只读脱敏权限提示中亦隐藏该字段）；
     - **人工抄送（无节点矩阵，且无其他关联节点）最小权限**：剥离所有在 `START` 或版本内任意节点曾标记为 `HIDDEN` 的字段，严防通过人工抄送泄露发起或财务隐藏隐私字段；
   - **实例监控视图**（`GET /manage/instances/{instanceId}`，需 `ext:workflow:monitor`）：保留完整 `formData` 与全部节点状态供排查及干预。

### 3.4 全选人守卫、节点动作策略、规范表单强校验、`SERVICE_TASK` 与离职协同

1. **全选人类型守卫（`SolidWorkflowAssigneeResolver`）**：
   - 覆写 `supports(AssigneeType)` 返回 **`true`**（**接管全部 7 类选人类型**：`USERS`、`ROLES`、`DEPT_LEADER`、`REPORT_LINE`、`FORM_FIELD`、`STARTER`、`STARTER_SELECT`；暂不开放 `CUSTOM` 或无内置实现），彻底堵死未经过滤的原生旁路：
     - `USERS` / `FORM_FIELD`：解析用户 ID 字符串并按当前租户调用 `RemoteRecipientService#resolveActiveUserIdsByUserIds(tenantId, ids, limit)` 过滤，剔除跨租户、已停用、已删除用户；
     - `STARTER`：核验发起人在当前工作租户在职启用（超管观察态已被拦截）；
     - `STARTER_SELECT`：提取用户发起/重提提交的 `starterSelectedAssignees[nodeId]` 后，必须校验两点：① 若节点 `assigneeConfig.values` 或 `params.candidateType`（`USER`/`ROLE`/`DEPT`）配置了候选池，提交人选必须是候选池有效交集（超范围立即拦截抛 `120008`）；② 全量经过 `resolveActiveUserIdsByUserIds` 校验在职同租户；
     - `ROLES`：调用 `RemoteRecipientService#resolveActiveUserIdsByRoleIds(tenantId, roleIds, limit)`；
     - `DEPT_LEADER`：取 `config.values[0]`（指定部门 ID，支持或省略时回落发起人所属部门）+ 从 `config.params` 读取 `skipSelf`（默认 `true`）与 `skipEmptyUpward`（默认 `true`）：若指定部门或起算部门负责人有效且（非本人或 `!skipSelf`）直接返回；若命中本人且 `skipSelf=true` 或部门负责人空/停用且 `skipEmptyUpward=true`，调用 `RemoteRecipientService#resolveReportingLineLeaderIds(tenantId, ...)` 取首级有效递补负责人；
     - `REPORT_LINE`：取 `config.level`（范围 `1 ~ maxReportLineDepth`，默认 `1`）、`skipSelf`（默认 `true`）与 `skipEmptyUpward`（默认 `true`），调用 `resolveReportingLineLeaderIds(tenantId, starterId, level, skipSelf, skipEmptyUpward)` 并取最后一级（第 N 级）或连续链（由 `config.params.mode = "NTH" | "CHAIN"` 控制，默认 `"NTH"` 仅取第 N 级主管，避免误把多级全塞进单节点）；
   - **空审批人兜底**：经上述守卫解析后结果为空时，严格委托底座 `EmptyAssigneePolicy` 执行（全局默认 **`FAIL_FAST`** 抛 `65018` 回滚当前提交，绝不静默跳过或废单；各节点可在属性面板显式选配 `FAIL_FAST` / `FALLBACK_ASSIGNEE` / `AUTO_PASS` / `AUTO_REJECT`）。

2. **节点级动作策略与可退回范围（`WorkflowNode.properties`）**：

| 属性键 | 类型与默认值 | 服务端强制规则 |
| :--- | :---: | :--- |
| `allowReject` | `boolean` (默认 `true`) | `false` 时调用 `rejectTask` 直接拒止 `120010` |
| `allowReturn` | `boolean` (默认 `true`) | `false` 时 `getReturnableNodes` 返回空且 `returnTask` 拒止 `120010` |
| `returnScope` | `ANY_PASSED \| PREVIOUS \| START` (默认 `ANY_PASSED`) | `PREVIOUS` 仅保留当前节点最邻近前置已过 `USER_TASK`（无前置审批任务则仅含 `START`）；`START` 仅保留 `START`；双向过滤 `getReturnableNodes` 出参并在 `returnTask` 强校验目标是否在受限列表内 |
| `allowTransfer` | `boolean` (默认 `true`) | `false` 时调用 `transferTask` 直接拒止 `120010`；转办目标亦必经 `resolveActiveUserIdsByUserIds` 校验在职同租户 |
| `allowCc` | `boolean` (默认 `true`) | `false` 时 `ccProcess` 与审批附带 `ccUserIds` 均拒止 `120010`；抄送接收人必经 `resolveActiveUserIdsByUserIds` 校验在职同租户 |

- **发起范围策略（`START` 节点 `properties`）**：支持可选 `starterScopeType`（`ALL` 默认 / `DEPT` / `ROLE`）与 `starterScopeIds: string[]`；在 `GET /definitions/available` 列表中静默过滤不可发起流程，在 `POST /instances/start` 与 `RemoteWorkflowService#startProcess` 入口强校验（不满足抛 `120007 WORKFLOW_STARTER_SCOPE_DENIED`）。

3. **规范化表单 14+3 白名单与发布期强校验（`WorkflowDefinitionValidator`）**：
   - 在 `POST /definitions/validate` 干跑与 `POST /definitions/{processKey}/publish` 发布前，叠加执行服务端上层强校验（**任何前端绕过直接注入脚本/超大图/非白名单控件均拦截抛 `120005`/`120006`**）：
     1. **体积与规模上限**：节点数 `<= maxNodesPerGraph`（默认 `100`）；`graph + formSchema + fieldPermissions + policy` 序列化 JSON 总字节数 `<= maxDefinitionJsonBytes`（默认 `512KB`）；
     2. **表单结构与 14+3 规范白名单**：
        - 允许叶子控件（14）：`input`、`textarea`、`input-number`、`select`、`radio`、`checkbox`、`switch`、`date-picker`、`date-range`、`time-picker`、`dict-select`、`user-picker`、`dept-picker`、`file-upload`；
        - 允许容器（3）：`grid`、`card`（纯布局容器）、`subform`（明细数据容器）；
        - 严禁出现白名单外类型（如 `editor`、`code-editor`、`signature`、`html`、`slot` 等），且任意控件 `props`/`rules` 严禁包含 `validator`/`asyncValidator` 脚本字符串或 HTML 危险事件属性；
        - 叶子控件 `modelKey` 必填且全表单路径唯一（`subform` 内为 `<subformKey>.<childKey>`）；`subform` 最大嵌套深度 **`<= 1`**（子表内部严禁再嵌套 `subform`）；
     3. **节点配置一致性**：
        - 图中所有 `SERVICE_TASK.handlerKey` 必须存在于当前已注册 `WorkflowServiceTaskHandler` Bean 白名单中（否则发布拦截抛 `120011`）；
        - `START` 节点外若存在 `USER_TASK` 节点，若 `assigneeConfig.type == USERS` / `ROLES` / `DEPT_LEADER`（指定部门）/ `STARTER_SELECT` 候选池等静态配置引用的目标格式非法则阻断发布；
        - `fieldPermissions` 中出现的字段键（顶层键或 `subform.childKey`）必须在 `formSchema` 中真实存在；
        - 若全局 `ateng.boot.workflow.condition.spel-enabled == false` 且任意连线配置了 `spelExpression`，发布即立即拦截阻断（提示改用结构化条件树 DSL）。
   - **`SERVICE_TASK` 内置实用处理器**：内置 `workflow_amount_risk_tag`（实现 `SolidWorkflowServiceTaskHandler`）：从 `node.properties.amountField`（默认 `"amount"`）与 `node.properties.threshold`（默认 `5000`）读取数值，通过 `BigDecimal` 精确比较向 `variables` 写入 `riskLevel = "HIGH" | "NORMAL"` 及 `riskThreshold`，供排他条件网关分流与 E2E 全节点覆盖。

4. **员工离职/停用协同（`UserDeletedEvent` 不破坏在途单）**：
   - 监听 `UserDeletedEvent` 或员工状态停用时，**绝对禁止自动删除、自动通过或自动废止任何在途 `ext_wf_instance` / `ext_wf_task`**，保障合规审计链 100% 完整；
   - `59400 实例监控` 查询实例详情及在途待办列表时，通过 `RemoteRecipientService#listUsersByIds` 核查 `PENDING` 任务受派人状态，对已停用/已删除用户标记 `assigneeInactive = true` 并在前端醒目标注「受派人已停用/离职，请改派」，引导具备 `ext:workflow:intervene` 权限的管理员调用改派接口；历史流水查不到用户名称时平滑降级展示 `#<userId>`。

### 3.5 受控审批附件端点（`/admin/ext/workflow/attachments/**`）与孤儿清理

严格与 `ext-file` 物理零耦合，直接复用内核 `ateng-boot-storage` `StorageOperations`：

1. **三模自适应安全上传**（对齐 `Spec 9A` 已验证三模门禁，守住核心服务 `5MB` Multipart 限额）：
   - `POST /admin/ext/workflow/attachments/upload-init`（需 `@SaCheckLogin` 且非观察态个人阻塞）：校验扩展名命中 `allowedExtensions`（禁 `html/svg/js` 等）且 `fileSize <= maxFileSize`（默认 `20MB`），基于安全临时对象键 `workflow/attachments/{tenantId}/{yyyyMMdd}/{snowflakeId}.{ext}` 生成上传会话票据（Redis 短 TTL `1h`，无 Redis 降级本地有界会话，记录 `tenantId`/`uploaderId`/`objectKey`/`expectedSize`/`expectedExt`）；
     - `S3` 态下返回单次预签名 PUT URL（或 `< 5MB` 一致走预签名 PUT `credentials: 'omit'`）及 `uploadToken`；
     - `Local` / `SERVER_PROXY` 态下返回 `SERVER_PROXY` 分片指令，前端经 `PUT /admin/ext/workflow/attachments/upload-parts/{uploadToken}/{partNumber}` 发送原生 `application/octet-stream` 二进制分片（单片 `<= 5MB`）；
   - `POST /admin/ext/workflow/attachments/upload-complete`：校验前 `8KB` 文件头魔数与声明扩展名匹配（`TaskUploadSecurityGuard` 同级无依赖轻工具）、核对存储真实落盘字节一致后，向 `ext_wf_attachment` 插入 `status = 'DRAFT'` 记录并返回 `{ fileId, fileName, fileSize, contentType }`（**绝不向前端暴露内部原始存储桶路径**，仅返供业务记录的 `fileId` 与脱敏展示信息）。
2. **`DRAFT ➔ BOUND` 原子绑定防嫁接**：
   - `startProcess` / `resubmit` / `approveTask` 提交包含 `file-upload` 字段的值（标准 `FormUploadFileItem[]`，提取 `fileId`）前，服务端按 `formSchema` 找出当前节点实际可写入的 `file-upload` 字段（含 `subform` 明细列）；
   - 校验所有新提交 `fileId` 在当前租户 `ext_wf_attachment` 中必须存在，且要么“归属 `uploader_id == 当前操作人` 且 `status == 'DRAFT'`”，要么“已 `BOUND` 于当前 `instance_id` 与同一 `field_key`”；**任何盗用他人 `DRAFT` 或其他实例 `BOUND` `fileId` 的嫁接攻击立即拦截抛 `120015 ATTACHMENT_OWNERSHIP_DENIED`**；
   - 在同一事务内执行 CAS `UPDATE ext_wf_attachment SET status = 'BOUND', instance_id = ?, field_key = ? WHERE id = ? AND tenant_id = ? AND uploader_id = ? AND status = 'DRAFT'`。
3. **现签防越权下载**：
   - `GET /admin/ext/workflow/attachments/{fileId}/download-url`：
     - 若为 `DRAFT`：仅允许 `uploader_id == 当前用户`；
     - 若为 `BOUND`：先校验当前用户为关联 `instance_id` 合法参与人或持 `ext:workflow:monitor` 权限，再按 **§3.3 读侧 `HIDDEN` 仲裁规则**检查该附件 `field_key` 对当前视角是否 `HIDDEN`（`HIDDEN` 附件直接拒止 `120016`）；
     - 校验通过后现签 `5m` 短链（`StorageOperations.getPresignedUrl`，强制 `Content-Disposition: attachment` 与安全文件名，严禁 `inline` 执行潜在恶意脚本）。
4. **低峰孤儿清理**：每日 `03:55`（Cron `0 55 3 * * ?`）抢占分布式锁扫描 `status = 'DRAFT' AND create_time < now - draftRetention`（默认 `24h`）分批清理存储对象并物理删记录；同步调用 `[B67]` 前缀兜底。

### 3.6 `afterCommit` 通知联动、预设示范模板与全量 REST 端点 / 错误码

1. **`afterCommit` 通知联动（`WorkflowNotificationListener`）**：
   - 监听 `ateng-boot-workflow` 提交后事件（异常统一 `try/catch` + `log.warn`，绝不回滚审批）：
     - `TaskCreatedEvent`：向 `assigneeId` 发站内信（标题 `【待办审批】{instanceTitle}`，正文含节点名，深链 `/ext/workflow/workbench?tab=todo&instanceId={id}&taskId={taskId}`）；
     - `CcCreatedEvent`：向 `receiverIds` 发站内信（深链 `/ext/workflow/workbench?tab=cc&instanceId={id}`）；
     - `TaskCompletedEvent`：当 `actionType == WorkflowActionType.RETURN` 时查询实例状态，若已转为 `RETURNED`（退回至发起节点），向 `instance.starterId` 发站内信通知修改重提（深链 `/ext/workflow/workbench?tab=started&instanceId={id}`）；
     - `ProcessCompletedEvent`：按 `finalStatus`（`APPROVED` / `REJECTED` / `WITHDRAWN` / `TERMINATED`）向发起人发送最终结果站内信（`WITHDRAWN` 本人主动撤回免发）；
   - 当配置了 `notify.message-template-codes.*` 且容器中 `MessageSendService.isAvailable()` 为真时，同步触发 `sendAfterCommit`。

2. **内置只读预设示范模板（`GET /admin/ext/workflow/definitions/presets`）**：
   - 返回 2 套双端 1:1 兼容的标准示范 JSON 定义（含完整节点坐标、折线 `pointsList` 锚点、规范表单 `FormSchema`、字段权限矩阵与策略），供前端一键初始化草稿（不写入任何 Flyway 业务表）：
     1. **`preset_leave_apply`（通用请假审批）**：`START`（请假类型 `select`、开始/结束日期 `date-range`、请假天数 `input-number`、事由 `textarea`、证明附件 `file-upload`） ➔ `USER_TASK(DEPT_LEADER, skipSelf=true)` ➔ `EXCLUSIVE_GATEWAY`（条件树 `form.days > 3` 走二级汇报线 `REPORT_LINE(level=2)` + `CC_TASK` 知会人事，默认边直接归档）➔ `END`；
     2. **`preset_expense_claim`（费用报销审批）**：`START`（报销事由 `input`、总金额 `input-number`、明细子表 `subform(items: category dict-select, itemAmount input-number, note input)`、发票附件 `file-upload`） ➔ `SERVICE_TASK(workflow_amount_risk_tag)` ➔ `EXCLUSIVE_GATEWAY`（`vars.riskLevel == 'HIGH'` 进 `PARALLEL_GATEWAY(FORK)` 财务会签 + 法务或签 ➔ `JOIN`，`subform.itemAmount` 展示二级列权限控制）➔ `END`。

3. **全量 `/admin/ext/workflow/**` REST API 矩阵（严禁透传带 `NumericLongSerializer` 的底座 VO，所有 `id`/`*Id` 在上层 VO 输出为 `string`）**：

| HTTP 方法与路径 | 权限注解 | `@OperateLog` | 核心职责与返回 |
| :--- | :--- | :---: | :--- |
| `GET /admin/ext/workflow/service-handlers` | `@SaCheckPermission("ext:workflow:definition")` | 否 | 发现已注册白名单 `SERVICE_TASK` 处理器元数据 |
| `GET /admin/ext/workflow/definitions/presets` | `@SaCheckPermission("ext:workflow:definition")` | 否 | 获取内置 2 套只读预设示范模板 |
| `GET /admin/ext/workflow/definitions/page` | `@SaCheckPermission("ext:workflow:definition")` | 否 | 流程定义管理分页（当前工作租户） |
| `GET /admin/ext/workflow/definitions/{processKey}` | `@SaCheckPermission("ext:workflow:definition")` | 否 | 获取流程定义及草稿详情 |
| `GET /admin/ext/workflow/definitions/{processKey}/versions` | `@SaCheckPermission("ext:workflow:definition")` | 否 | 查询全部已发布不可变版本列表 |
| `GET /admin/ext/workflow/definitions/{processKey}/versions/{versionNo}` | `@SaCheckPermission("ext:workflow:definition")` | 否 | 查询指定不可变版本快照（不含 `spelEnabled` 时透传能力标记） |
| `POST /admin/ext/workflow/definitions/validate` | `@SaCheckPermission("ext:workflow:definition")` | 否 | 干跑校验图/表单/权限/体积/服务节点白名单 |
| `POST /admin/ext/workflow/definitions/draft` | `@SaCheckPermission("ext:workflow:definition")` | 是 | 保存/更新流程定义草稿（含版本乐观锁） |
| `POST /admin/ext/workflow/definitions/{processKey}/publish` | `@SaCheckPermission("ext:workflow:publish")` | 是 | 全量硬校验后发布生成新不可变版本快照 |
| `PUT /admin/ext/workflow/definitions/{processKey}/suspend` | `@SaCheckPermission("ext:workflow:publish")` | 是 | 挂起已发布流程 |
| `PUT /admin/ext/workflow/definitions/{processKey}/resume` | `@SaCheckPermission("ext:workflow:publish")` | 是 | 恢复已挂起流程 |
| `DELETE /admin/ext/workflow/definitions/{processKey}` | `@SaCheckPermission("ext:workflow:definition")` | 是 | 软删流程定义（在途实例拦截 `65009`） |
| `GET /admin/ext/workflow/recipients/options` | `@SaCheckPermission(value = {"ext:workflow:definition", "ext:workflow:start", "ext:workflow:approve", "ext:workflow:intervene"}, mode = SaMode.OR)` | 否 | 统一选人非敏感选项聚合（部门树含 `leaderUserId` / 角色 / 关键字用户检索） |
| `GET /admin/ext/workflow/definitions/available` | `@SaCheckPermission("ext:workflow:start")` | 否 | 发起申请页已发布且命中 `starterScope` 的可用流程列表（含 `START` 权限与候选自选范围） |
| `POST /admin/ext/workflow/instances/start` | `@SaCheckPermission("ext:workflow:start")` | 是 | 发起申请（非观察态 + `starterScope` + 候选人校 + 附件 `DRAFT➔BOUND`） |
| `POST /admin/ext/workflow/instances/{instanceId}/resubmit` | `@SaCheckPermission(value = {"ext:workflow:start", "ext:workflow:approve"}, mode = SaMode.OR)` | 是 | 发起人重提 `RETURNED` 实例（非观察态 + 附件绑定） |
| `POST /admin/ext/workflow/instances/{instanceId}/withdraw` | `@SaCheckPermission(value = {"ext:workflow:start", "ext:workflow:approve"}, mode = SaMode.OR)` | 是 | 发起人撤回实例 |
| `GET /admin/ext/workflow/instances/my-started/page` | `@SaCheckPermission(value = {"ext:workflow:start", "ext:workflow:approve"}, mode = SaMode.OR)` | 否 | 「我发起的」分页列表 |
| `GET /admin/ext/workflow/instances/{instanceId}` | `@SaCheckPermission(value = {"ext:workflow:start", "ext:workflow:approve", "ext:workflow:monitor"}, mode = SaMode.OR)` | 否 | 个人视角实例详情（IDOR 校验 + 按 §3.3 剥离 `HIDDEN` 字段 + 节点高亮状态字典 + 审批流水 + 当前待办） |
| `GET /admin/ext/workflow/tasks/todo/page` | `@SaCheckPermission("ext:workflow:approve")` | 否 | 「待我审批」分页列表 |
| `GET /admin/ext/workflow/tasks/done/page` | `@SaCheckPermission("ext:workflow:approve")` | 否 | 「我已审批」分页列表 |
| `GET /admin/ext/workflow/tasks/workbench-counts` | `@SaCheckPermission(value = {"ext:workflow:start", "ext:workflow:approve"}, mode = SaMode.OR)` | 否 | 返回 `{ todoCount, unreadCcCount, returnedCount }` 供工作台 Tab 徽标 |
| `GET /admin/ext/workflow/tasks/{taskId}` | `@SaCheckPermission("ext:workflow:approve")` | 否 | 待办办理详情（含该任务节点字段权限、剥离 `HIDDEN` 的表单、`availableActions`） |
| `POST /admin/ext/workflow/tasks/{taskId}/approve` | `@SaCheckPermission("ext:workflow:approve")` | 是 | 同意通过（非观察态 + 新附件 `DRAFT➔BOUND`） |
| `POST /admin/ext/workflow/tasks/{taskId}/reject` | `@SaCheckPermission("ext:workflow:approve")` | 是 | 驳回终止（校 `allowReject`） |
| `GET /admin/ext/workflow/tasks/{taskId}/returnable-nodes` | `@SaCheckPermission("ext:workflow:approve")` | 否 | 计算受 `allowReturn`/`returnScope` 约束的可退回节点 |
| `POST /admin/ext/workflow/tasks/{taskId}/return` | `@SaCheckPermission("ext:workflow:approve")` | 是 | 退回指定前置节点或 `START` |
| `POST /admin/ext/workflow/tasks/{taskId}/transfer` | `@SaCheckPermission("ext:workflow:approve")` | 是 | 转办给同租户在职同事（校 `allowTransfer` 与目标人有效） |
| `POST /admin/ext/workflow/instances/{instanceId}/cc` | `@SaCheckPermission("ext:workflow:approve")` | 是 | 人工抄送（IDOR + 校 `allowCc` + 目标人在职校） |
| `GET /admin/ext/workflow/cc/page` | `@SaCheckPermission("ext:workflow:approve")` | 否 | 「抄送给我」分页收件箱 |
| `PUT /admin/ext/workflow/cc/{ccId}/read` & `PUT /admin/ext/workflow/cc/read-batch` | `@SaCheckPermission("ext:workflow:approve")` | 否 | 标记单条/批量抄送已读 |
| `GET /admin/ext/workflow/manage/instances/page` | `@SaCheckPermission("ext:workflow:monitor")` | 否 | 实例监控全租户分页 |
| `GET /admin/ext/workflow/manage/instances/{instanceId}` | `@SaCheckPermission("ext:workflow:monitor")` | 否 | 监控全量详情（不过滤 `HIDDEN`、标记 `PENDING` 任务 `assigneeInactive` 状态） |
| `POST /admin/ext/workflow/manage/tasks/{taskId}/reassign` | `@SaCheckPermission("ext:workflow:intervene")` | 是 | 管理员强制改派（强制写原因、目标人在职校验） |
| `POST /admin/ext/workflow/manage/instances/{instanceId}/terminate` | `@SaCheckPermission("ext:workflow:intervene")` | 是 | 管理员强制终止实例（强制写原因） |
| `POST /admin/ext/workflow/attachments/upload-init` | `@SaCheckLogin` | 否 | 初始化附件上传（校扩展名/大小、非观察态阻塞） |
| `PUT /admin/ext/workflow/attachments/upload-parts/{uploadToken}/{partNumber}` | `@SaCheckLogin` | 否 | `SERVER_PROXY` 原始二进制分片上传（`<= 5MB`） |
| `POST /admin/ext/workflow/attachments/upload-complete` | `@SaCheckLogin` | 否 | 魔数 + 大小核验后落库 `DRAFT` 记录返回 `fileId` |
| `GET /admin/ext/workflow/attachments/{fileId}/download-url` | `@SaCheckLogin` | 否 | 参与人/监控权 + 非 `HIDDEN` 校验后现签 `5m` 短链 |

4. **`ExtWorkflowResultCode`（`120001 ~ 120025`，避让底座 `65001~65999` 并受 `ResultCodeSegmentTest` 扫描守卫）**：

| 错误码 | 枚举名 | HTTP | 触发场景说明 |
| :---: | :--- | :---: | :--- |
| `120001` | `WORKFLOW_NOT_ENABLED` | `404` | 审批工作流扩展未启用 |
| `120002` | `WORKFLOW_PARAM_INVALID` | `400` | 请求参数缺失、越界或非法格式 |
| `120003` | `OBSERVATION_PERSONAL_ACTION_FORBIDDEN` | `403` | 平台超管在跨租户观察态禁止发起、办理、抄送或上传个人草案附件 |
| `120004` | `WORKFLOW_INSTANCE_ACCESS_DENIED` | `403` | 当前用户非实例发起人、审批人、抄送人或授权监控管理员（防 IDOR） |
| `120005` | `DEFINITION_LIMIT_EXCEEDED` | `400` | 单图节点数超 `100` 或定义 JSON 总大小超 `512KB` |
| `120006` | `FORM_SCHEMA_INVALID` | `400` | 包含白名单外控件、超深子表（`>1`）、重名/缺失 `modelKey`、脚本规则或非法权限矩阵 |
| `120007` | `WORKFLOW_STARTER_SCOPE_DENIED` | `403` | 当前用户不在流程 `START` 节点允许的部门或角色发起范围内 |
| `120008` | `STARTER_SELECTED_ASSIGNEE_INVALID` | `400` | 发起人自选审批人超出节点预设候选范围或目标人员已停用离职 |
| `120009` | `ASSIGNEE_NOT_ACTIVE_IN_TENANT` | `400` | 指定受派人/转办目标/抄送人在当前租户不存在或已停用/删除 |
| `120010` | `NODE_ACTION_DISABLED` | `403` | 当前审批节点配置禁止执行驳回、退回（或目标超范围）、转办或抄送动作 |
| `120011` | `SERVICE_HANDLER_NOT_REGISTERED` | `400` | 发布校验发现自动节点引用的 `handlerKey` 未在服务端白名单注册 |
| `120012` | `SPEL_CONDITION_FORBIDDEN` | `400` | 全局未开启 SpEL 求值时禁止发布含 `spelExpression` 的流程图 |
| `120013` | `INTERVENE_REASON_REQUIRED` | `400` | 管理员强制改派或强制终止必须填写原因说明 |
| `120014` | `ATTACHMENT_UPLOAD_INVALID` | `400` | 附件扩展名、体积、`8KB` 魔数校验未通过或上传票据已过期失效 |
| `120015` | `ATTACHMENT_OWNERSHIP_DENIED` | `403` | 表单提交的 `fileId` 非本人 `DRAFT` 附件或企图跨实例盗链嫁接 |
| `120016` | `ATTACHMENT_ACCESS_DENIED` | `403` | 无权下载附件或该附件所属字段在当前查看视角下为 `HIDDEN` |
| `120017` | `ATTACHMENT_NOT_FOUND` | `404` | 附件记录或底层对象不存在 |
| `120018` | `ATTACHMENT_UPLOAD_PART_INVALID` | `400` | `SERVER_PROXY` 分片序号或分片真实字节数与声明不符 |
| `120019` | `ATTACHMENT_STORAGE_ERROR` | `500` | 底层对象存储读写或预签名签发异常 |
| `120020` | `PRESET_NOT_FOUND` | `404` | 请求的预设示范模板标识不存在 |
| `120021` | `PROD_REDIS_REQUIRED` | `500` | 生产环境启用工作流缺少 Redis `StringRedisTemplate` |
| `120022` | `PROD_STORAGE_MODE_INVALID` | `500` | 生产环境启用工作流严禁使用内存仓储模式 |
| `120023` | `REPORT_LINE_DEPTH_EXCEEDED` | `400` | 汇报线解析深度超过允许上限 |
| `120024` | `TASK_OPERATOR_NOT_MATCH` | `403` | 当前用户不是该待办任务合法受派人 |
| `120025` | `UPLOAD_SESSION_UNAVAILABLE` | `503` | 附件上传会话存储不可用 |

---

## 4. Cloud 微服务桥接、网关路由、Compose 与 `extensions-manifest.mjs` 裁剪规范

1. **Cloud 三壳归属与薄门面**：
   - `ateng-solid-ext-workflow-api` 与 `ateng-solid-ext-workflow` 均在 `pom.xml` 中挂载于 `ateng-solid-bootstrap` 与 `ateng-solid-cloud/ateng-solid-cloud-system`（`<!-- === EXT:WORKFLOW_DEP:START/END === -->`）；
   - 按需在 `ateng-solid-cloud-system/facade/` 新增条件薄门面 `RemoteWorkflowDubboFacade`（`@DubboService` + `@ConditionalOnBean(RemoteWorkflowService.class)` 仅 1:1 委托至原生 `RemoteWorkflowService`，登记至 `extraPaths` 整文件裁剪）。
2. **Cloud 网关路由与 Nacos 模板**（包入 `# === EXT:WORKFLOW_CFG:START/END ===`）：
   - 新增精确路由 **`solid-ext-workflow`**：`id: solid-ext-workflow`、`uri: lb://ateng-solid-cloud-system`、`predicates: [Path=/admin/ext/workflow/**]`、`metadata.response-timeout: 60000`（兼容附件流式校验），**零匿名白名单**；
   - `ateng-solid-bootstrap/src/main/resources/application.yml`、`ateng-solid-cloud-system/src/main/resources/application.yml` 与 `deploy/nacos/ateng-solid-cloud-system.yaml` 同步声明默认配置块（`ateng.solid.ext.workflow.enabled: ${SOLID_EXT_WORKFLOW_ENABLED:false}`）。
3. **容器编排（`deploy/compose/`）**：
   - `.env.example` 与 `compose*.yaml` 包入 `# === EXT:WORKFLOW_COMPOSE:START/END ===`：`SOLID_EXT_WORKFLOW_ENABLED=false`（默认关）。
4. **`scripts/customize/extensions-manifest.mjs` 条目（`id: 'workflow'`，零新增 `SHARED_FOUNDATION_ASSETS`）**：
   - `requiresExtensions: []`、`requiresServer: true`；
   - `anchorsExclusionMarkerIds: ['WORKFLOW_DEP', 'WORKFLOW_CFG', 'WORKFLOW_COMPOSE', 'WORKFLOW_CHUNK']`；
   - `anchorsExclusionPatterns: [/ateng\.boot\.workflow\./g, /ateng-boot-workflow/g, /ateng\.solid\.ext\.workflow\./g, /ateng-solid-ext-workflow(?:-api)?/g]`；
   - `server.mavenModules: ['ateng-solid-ext-workflow-api', 'ateng-solid-ext-workflow']`；
   - `server.extraPaths`: `RemoteWorkflowDubboFacade.java` 及其对应集成/契约测试路径；
   - `server.gatewayRouteIds: ['solid-ext-workflow']`、`gatewayExcludePaths: []`、`securityExcludePaths: []`；
   - `adminWeb`: `moduleDirs: ['src/modules/ext-workflow']`、`packageDependencies: ['@atengk/flow-vue', '@atengk/form-designer-vue']`、`jsMarkerBlocks: [{ fileRelPath: 'vite.config.ts', markerId: 'WORKFLOW_CHUNK' }]`（独立异步拆包围栏）；
   - `adminWebVben`: `moduleDirs: ['apps/web-solid/src/modules/ext-workflow']`、`packageDependencies: []`、`cspellWords` 按实际拼写最小补齐（如 `['subform', 'returnable', 'intervene']`）；
   - `e2e.extraPaths`: `ext-workflow` 客户端/规则/页面对象与用例文件。

---

## 5. 分层双轨管理端规格（`admin-web` 与 `admin-web-vben`）

### 5.1 双端同源 14+3 规范表单控件与结构联动映射表

| 规范 `widget.type` | 自研端 (`@atengk/form-designer-vue`) | VBen 端 (`WorkflowSchemaForm` ➔ `useVbenForm`) | 联动 / 节点权限映射规则 |
| :--- | :--- | :--- | :--- |
| `input` / `textarea` / `input-number` | `el-input` / `el-textarea` / `el-input-number` | `Input` / `Textarea` / `InputNumber` | `hidden` ➔ 移除渲染与校验；`readonly` ➔ 清晰文本态不灰显；`required` ➔ 注入必填校验 |
| `select` / `radio` / `checkbox` / `switch` | `el-select` / `el-radio` / `el-checkbox-group` / `el-switch` | `Select` / `RadioGroup` / `CheckboxGroup` / `Switch` | 统一读写 `widget.props.options`（含标签与值映射） |
| `date-picker` / `date-range` / `time-picker` | `el-date-picker` / `date-range`（自定义适配器：`type='daterange'`, `valueFormat='YYYY-MM-DD'`） / `el-time-picker` | `DatePicker` / `RangePicker` / `TimePicker` | 统一字符串日期格式；`readonly` 渲染纯文本区间 |
| `dict-select` | 自定义业务适配器（消费 `DictManager`） | `DictSelect` | 读取 `widget.props.dictCode` |
| `user-picker` / `dept-picker` | 自定义业务适配器（调 `/recipients/options`） | `ApiSelect` / `DeptTreeSelect`（对接 `/recipients/options`） | `multiple` 可配，仅返回非敏感展示名与 ID |
| `file-upload` | 自定义适配器对接 `/attachments/**` 三模直传 | VBen 附件组件对接 `/attachments/**` 三模直传 | 值落盘精简 `FormUploadFileItem[]`（含 `fileId`、`fileName`、`fileSize`），下载走现签短链 |
| `grid` / `card` | `AtengFormGrid` / `AtengFormCard` | 扁平合并至 `Schema` 分组/栅格 `formItemClass` | 纯布局容器，子控件平铺绑定根 `formData` |
| `subform` | `AtengSubForm`（`U36` 二级列权限 & 行内 `validateField`） | `type: 'array'`（`VbenFormFieldArrayProps`） | 支持 `subformKey.childKey` 透传至列级显隐/只读/必填 |

- **结构化 `DynamicRule`**：双端按统一规则表（`conditions: [{ sourceKey, operator, value }]`、`logic: 'and'|'or'`、`actions` / `otherwise` 支持 `visible`/`disabled`/`required`/`value`）确定性解释执行，严禁任何自由脚本与 `eval`。

### 5.2 自研端 `admin-web` 架构（`src/modules/ext-workflow/`）

1. **`vite.config.ts` 异步拆包隔离**：在 `// === EXT:WORKFLOW_CHUNK:START/END ===` 围栏内将 `/node_modules/@atengk/flow-vue/`、`/@atengk/form-designer-vue/`、`/@logicflow/` 与 `/sortablejs/` 显式返回 `undefined`，使其仅随异步页面懒加载分包，绝不进入 `vendor-ateng-ui` 主包。
2. **`index.ts`（`SolidModuleDescriptor`）**：仅注册全屏设计器受保护路由 `/ext/workflow/designer/:id`（`noLayout: true`、`requiresAuth: true`、`meta.extensionId = 'workflow'`），**不新增任何顶栏或核心壳位插槽**。
3. **视图与业务适配器**：
   - `views/designer.vue`（全屏独立设计器）：消费 `@atengk/flow-vue` + `@atengk/form-designer-vue` 根入口，分 Step 承载「基础与策略 / 表单设计器（仅暴露 14+3 白名单控件面板）/ 流程编排（通过 `#node-fields` 与 `#edge-fields` 扩展插槽注入：6 类选人、会签阈值、空策略、`SERVICE_TASK` 下拉、动作策略、`returnScope`、发起范围、结构化条件树 DSL 编辑器、`nodeId` 表单字段权限矩阵编辑器）」，并当后端返回 `spelEnabled == false` 时隐藏 SpEL 表达式输入框；保存调用 `getDefinitionGraph()` 剥离瞬态且完整保留节点宽高与边 `pointsList`；
   - `views/definition/index.vue`（`59300`）：分页列表、从预设模板一键新建、导入/导出标准 JSON、调 `/designer/:id`、版本历史弹窗、发布/挂起/恢复/删除；
   - `views/start/index.vue`（`59100`）：分类过滤卡片、填报弹窗/全屏抽屉（`./renderer` 轻量渲染器、`START` 权限矩阵、自选审批人候选范围选择器、手动抄送选择器、提交）；
   - `views/workbench/index.vue`（`59200`）：四 Tab（「待我审批 / 我已审批 / 抄送给我 / 我发起的」）+ 实时计数徽标 + 一体化办理抽屉（左栏 `./renderer` 表单 + 右栏流程追踪 `./viewer` `AtengFlowViewer` 含状态重置与节点审计浮层 + 审批流水 + 动作工具栏动态受 `availableActions` 控制，退回前拉 `returnable-nodes`，退至 `START` 后在「我发起的」支持原发起人修订重提）；
   - `views/instance/index.vue`（`59400`）：全租户实例监控列表、完整表单+流程追踪详情、高亮显示 `assigneeInactive: true` 失联待办并支持 `reassign` 改派与 `terminate` 强终（强制填原因）。

### 5.3 VBen 端 `admin-web-vben` 架构（`apps/web-solid/src/modules/ext-workflow/`，严格零 `@atengk/*`）

1. **`59300 流程定义`（`views/definition/index.vue`）**：
   - **完整交付**：分页筛选、从 2 套内置预设模板一键新建草稿、标准定义 JSON 导入（导入后立即调服务端 `POST /definitions/validate` 逐条展示检验问题、通过后保存草稿）与 JSON 导出、版本快照列表预览（内嵌纯 SVG 流程图 + 表单字段清单）、发布/挂起/恢复/删除；
   - 点击「编排」提示说明「可视化拖拽编排请使用自研管理端设计器，当前端支持标准 JSON 导入导出、预设创建与版本治理」。
2. **100% 完整运行态（`59100` / `59200` / `59400`）**：
   - **`components/WorkflowSchemaForm.vue`**：纯 `useVbenForm` + `antdv-next` 适配器，完整解析 14 控件 + 3 容器（含 `type: 'array'` 一级 `subform`）、`FieldPermissionMatrix`（含 `subformKey.childKey` 二级列控制）、`DynamicRule`（`dependencies.resolve`）与 `/attachments/**` 上传下载；
   - **`components/WorkflowSvgViewer.vue`（~250 行纯原生 `<svg>` 预览器，零第三方图形库）**：
     - 根据节点坐标与 `edge.properties.pointsList` 计算自适应 `viewBox`，支持拖拽平移与滚轮缩放；
     - 优先使用 `edge.properties.pointsList` 绘制 `<polyline>` 与 `text.{x,y}`；当外部导入 JSON 缺失 `pointsList` 时自动按起止节点中心坐标计算正交折线兜底；
     - 按后端五态状态映射表着色节点/边（`completed` 绿、`processing` 蓝脉冲、`rejected`/`terminated` 红、`pending` 灰），点击节点弹出 `antdv-next` `Popover` 展示审批轨迹与会签明细。

---

## 6. 测试接缝、验证门禁、双端双态 `e2e/` 验收与裁剪回归矩阵

1. **后端必测清单（单元 + 集成 + ArchUnit）**：
   - `ArchitectureGuardTest`（规则 2/8/14/16/18）、`CloudSystemArchitectureGuardTest`（验证 `RemoteRecipientDubboFacade` 新增 2 方法与可选 `RemoteWorkflowDubboFacade` `1:1` 透传）、`ResultCodeSegmentTest`（校验 `120001~120025` 零碰撞）；
   - `ExtWorkflowEnvironmentPostProcessorTest`（关/开默认参数及 `flyway.enabled=false`、`table-prefix=ext_wf_`、`spel-enabled=false`）、`ExtWorkflowProdFailFastGuardTest`（`prod` 缺 Redis / `IN_MEMORY` 阻断）；
   - `ExtWorkflowEngineAndSecurityIntegrationTest`（7 类节点、并行嵌套 Fork-Join 与退回清理兄弟令牌、会签阈值短路、全选人租户/在职/候选池/`skipSelf`/`skipEmptyUpward` 守卫、`EmptyAssigneePolicy.FAIL_FAST`、观察态拦截、IDOR、多视角 `HIDDEN` 读侧剥离、附件 `DRAFT➔BOUND` 防嫁接与 `HIDDEN` 下载拒止、`UserDeletedEvent` 不废单标注 `assigneeInactive`、`NoticeSendService` `afterCommit` 触发与无 `ext-notice` 退化、两套预设模板全链路 H2 MySQL/PG 双模跑通，以及 JSON VO 主键严格为字符串）。
2. **双轨前端必测**：自研端 Vitest（`useAsync` 表单/白名单/坐标保持/`./viewer` & `./renderer` 拆包、`vite build` 验证主包零 `@logicflow` 与 `sortablejs`）；VBen 端 Vitest（`WorkflowSchemaForm` 14+3 映射 & 二级列权限、`WorkflowSvgViewer` `pointsList` 与缺省正交兜底渲染、`pnpm build` 零 `@atengk/*` 校验）。
3. **`e2e/` 三配置档黑盒验收矩阵**：

| 配置档 | 必备验收检查点 |
| :--- | :--- |
| **`ext=off`** | `59000` 一级「审批中心」及 `59100~59400` 均隐身，无 `/ext/workflow/**` 路由；`/admin/ext/workflow/**` 全部未挂载或拒止；第一阶段与 Wave 1/2/3(P0)/`9A`~`9C` 回归全绿。 |
| **`ext=on`**（单体 & Cloud × 自研 & VBen） | ① 自研端打开「费用报销审批」预设，设计器拖改保存发布（验证防篡改/节点上限/禁用控件拦截）➔ 在 VBen 端发起申请、传附件、填 `subform`、测试自选候选范围超界拦截；② 验证 `SERVICE_TASK(workflow_amount_risk_tag)` 自动打标 ➔ 排他网关分支 ➔ 并行 Fork 财务会签（阈值短路）+ 法务或签 ➔ Join 汇聚；③ 验证 `DEPT_LEADER` 本人自动上溯与空审批人 `FAIL_FAST`；④ 验证退回 `START` 清兄弟分支 ➔ 发起人收到站内信深链重提；⑤ 验证 `READONLY`/`HIDDEN` 提交防篡改、多视角 `HIDDEN` 读侧剥离与 `HIDDEN` 字段附件下载拒止、非参与人 IDOR 拒止；⑥ 验证超管切租户观察态可治理禁个人办理、停用审批人后在实例监控高亮并成功改派/强终（记 `@OperateLog`）、VBen 端 JSON 导入导出与纯 SVG 高亮预览；⑦ 验证雪花主键长串在双端无精度丢失。 |
| **`customize.sh --mode full`** | 单独裁剪 `workflow` 及联合裁剪 P0/P1 全部扩展：校验 `ext-workflow-{api,workflow}`、`RemoteWorkflowDubboFacade`、`solid-ext-workflow` 网关路由、`WORKFLOW_*` 围栏、自研端 `@atengk/flow-vue` / `@atengk/form-designer-vue` 依赖及双轨前端模块目录全净除；`guards.mjs` 零残留且全端四合一与 ArchUnit 全绿。 |

---

## 7. 有序实施工单拆解（Tickets `T0 ~ T6`）

| 工单 | 标题与核心交付物 | 前置依赖 |
| :---: | :--- | :---: |
| **`T0`** | ✅ **已闭环 · 底座增量 `[B72]`（[`atengk/ateng-boot#1255`](https://github.com/atengk/ateng-boot/issues/1255)）与本地 `-SNAPSHOT` / `U35~U36` Yalc 刷新**：`ateng-boot dev` 已落地 `B72`（提交 `e997c440`，隔离副本已刷新 `1.2.2-SNAPSHOT` 并经 `javap` 验真 `WorkflowEdge.properties` / `FieldPermissionGuard.stripHiddenFields` / `WorkflowTemplate`）；`@atengk/flow-vue` 与 `@atengk/form-designer-vue`（提交 `4211e10`）已重建 `dist` 并经 `pnpm pack` + `yalc publish --push --replace` 推送本地 Yalc 就绪 | 准入门禁（已通过） |
| **`T1`** | **共享内核最小接缝与 `ext-notice` 切换**：`ateng-solid-common/spi/notice`（`NoticeSendService`/`NoticeSendCommand`/`NoopNoticeSendService`/`NoticeCommonAutoConfiguration`）、`ext-notice` 切换实现公共 SPI、`system-api` + `system` + `cloud-system`（`leaderUserId` + `resolveDeptLeaderUserId` + `resolveReportingLineLeaderIds` + 1:1 门面） | `T0` |
| **`T2`** | **`ateng-solid-ext-workflow-api` 与 `ext-workflow` 存储/安全内核**：新建 `-api`（契约/枚举/`120001~120025`/`SolidExtWorkflowProperties`/`ExtWorkflowEnvironmentPostProcessor`）与 `-workflow` 核心（单轨 Flyway `190` 8 表与 `59000~59401` 种子、`ProdFailFastGuard`、全选人守卫、读侧 `HIDDEN` 仲裁、发布强校验、附件台账与清理、内置处理器与预设模板库、双 `CONTEXT.md` 落盘） | `T1` |
| **`T3`** | **REST API 控制器、通知联动与单体/Cloud 桥接**：实现全量 `/admin/ext/workflow/**` Controller（上层 VO 主键正常字符串化）、`afterCommit` 通知联动、装配 `bootstrap` + `cloud-system` + 可选 `RemoteWorkflowDubboFacade` | `T2` |
| **`T4`** | **Cloud 网关路由、Compose 与裁剪清单**：`cloud-gateway` + Nacos 模板新增 `solid-ext-workflow`（`60s` 超时，零白名单）、`deploy/compose/` `EXT:WORKFLOW_COMPOSE` 围栏及 `scripts/customize/extensions-manifest.mjs` | `T3` |
| **`T5`** | **分层双轨管理端落地**：自研端异步拆包、14+3 适配器（含 `date-range`）、全屏设计器与 3 运行态页；VBen 端列表/预设/JSON 导入导出/治理与 `WorkflowSchemaForm` + ~250 行纯 SVG `<WorkflowSvgViewer>` 完整运行态 | `T4` |
| **`T6`** | **`e2e/` 全栈三档验收、文档沉淀与推送前全量门禁**：执行 `ext=off`、`ext=on`（含跨端联调）、`customize.sh --mode full` 回归，补齐模块 `README.md` 与 `llms.txt`，执行推送前全量门禁 | `T5` |

---

## 8. 领域词汇表定稿锚点（供 `T2` 建模块时落盘 `CONTEXT.md`）

本轮已同步沉淀公共术语至 [`ateng-solid-common/CONTEXT.md`](../../ateng-solid-server/ateng-solid-common/CONTEXT.md)（新增「站内通知发送口 (Notice Send SPI)」）。`T2` 创建工作流双模块时需补齐以下模块词汇表并登记至 [`ateng-solid-server/CONTEXT-MAP.md`](../../ateng-solid-server/CONTEXT-MAP.md)：

- **`ateng-solid-ext-workflow-api/CONTEXT.md`**：定义「工作流业务单据契约（Workflow Business Contract）」与「工作流静态分类（Workflow Category）」。
- **`ateng-solid-ext-workflow/CONTEXT.md`**：定义「单轨工作流迁移（Single-Track Workflow Flyway）」、「草稿绑定防嫁接附件（Draft-to-Bound Attachment）」、「规范化表单白名单（Canonical Workflow Form Subset）」、「多视角隐藏字段仲裁（Multi-Role Hidden Field Arbitration）」与「审批流执行令牌（Execution Token）」。
