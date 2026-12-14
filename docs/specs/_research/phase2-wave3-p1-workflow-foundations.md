# Phase 2 Wave 3 P1-2：轻量审批工作流（`ext-workflow`）三底座引擎契约、可视化编排与分层双轨调研报告

- **调研基准日**：`2026-12-13`
- **关联工单**：`#230`（Phase 2 Wave 3 · P1-2 `ext-workflow`）
- **调研方式**：全仓只读一手源码核查（零修改既有源码与配置）
- **仓位与基线状态**：
  - `ateng-boot`：`dev @ 3a9c1ee4`
  - `ateng-cloud`：`dev @ 519c804`
  - `ateng-ui`：`dev @ 8f240d6`
  - `ateng-solid`：`dev @ 1cf336f`
  - `ateng-solid-server`：`dev @ 8d9db63`
  - `ateng-solid-admin-web`：`dev @ 9439964`
  - `ateng-solid-admin-web-vben`：`dev @ bf14634`

---

## 1. 核心调研结论摘要

| 调研维度 | 核心实证结论 | 阻塞/缺口等级 | 对下阶段规格（Grilling / Spec）的直接决定 |
| :--- | :--- | :---: | :--- |
| **`ateng-boot` 引擎底座** | 现有 `ateng-boot-statemachine`（纯内存无状态 FSM）与 `ateng-boot-liteflow`（同步/异步计算规则链、非多租户裸 JDBC）均不具备持久化版本、人工任务暂停恢复、会签/或签/退回/转办/撤回能力；必须新建通用引擎 **`ateng-boot-workflow`**（零 Flowable/Activiti/Camunda/Warm-Flow 重型依赖），占用全仓无冲突错误码段 **`65001 ~ 65999`** | **高（新建底座）** | 新建 `ateng-boot-workflow` + 增强 `SpelUtil`（`MapAccessor` 与沙箱边界）+ 沿用 `MEDIUMTEXT`/`TEXT` JSON 存储或增强 `AtengJacksonTypeHandler` |
| **`ateng-ui` 编排组件** | `@atengk/flow-vue` 与 `@atengk/form-designer-vue` 尚未被 `ateng-solid-admin-web` 引入；两者均缺少轻量化子路径拆包，且存在实证缺陷：`AtengFlowPropertyPanel` 将 `service-task`/`cc-task` 误判为审批任务节点、`AtengFlowViewer` 状态清理与边流转动画更新不完整；`form-designer-vue` 存在**严重控件命名撕裂**（设计器用 `input`/`select`/`input-number`/`subform`，Element Plus 预设全用 `el-*` 且 `input-number`/`switch`/`date-picker` 无适配器）、EP 适配器将 `readonly` 退化为 `disabled`、`AtengSubForm` 缺乏字段级权限矩阵与单元格校验 | **高（阻断直接复用）** | `admin-web` 接入前需先修复 `U31`（`@atengk/flow-vue`）与 `U32`（`@atengk/form-designer-vue`），并在 `form-designer-vue` 抽离 `./renderer` 纯渲染子路径 |
| **双轨管理端可行性** | `ateng-solid-admin-web-vben`（严格零 `@atengk/*`、零 LogicFlow 编辑态）已拥有完整 `antdv-next` 基础表单组件、`useVbenForm`（含 `type: 'array'` 子表与 `dependencies.resolve` 联动引擎）及 `VxeTable`；同时 `@atengk/flow-vue` 导出的 LogicFlow `Polyline` 边自带 `pointsList` 折线坐标，VBen 端编写零 `@atengk/*` 的 **JSON Schema ➔ `useVbenForm` 适配器** + **~250 行纯 SVG 只读流程图预览组件** 完全可行 | **中（协议约束）** | 双端必须共同锁定**规范化工作流表单控件子集 + 规范化结构条件规则 DSL**，并要求设计器导出时保留节点宽高与边 `pointsList` |
| **`ateng-cloud` 与服务端边界** | `ateng-cloud-dubbo` `DubboContextPropagationFilter` 已完整透传四维上下文，**无需新增或修改 `ateng-cloud` 底座**；`ext-workflow` 在 Cloud 态首期应归口 **`ateng-solid-cloud-system`**（复用现有 `ext-*` 同源装配体系，保留纯契约模块 `ext-workflow-api`）；`RemoteRecipientService` 需补齐部门负责人与多级祖先汇报线解析；`NoticeSendService` 当前耦合在 `ext-notice`，需抽离下沉至 `ateng-solid-common` 或通过领域事件解耦 | **中（契约补齐）** | 服务端新增 `ateng-solid-ext-workflow-api` + `ateng-solid-ext-workflow`，复用 `ExtensionFlywayConventions` 双库隔离迁移与 `MessageSendService` / 抽象后的 `NoticeSendService` |

---

## 2. `ateng-boot` 一手核查与 `ateng-boot-workflow` 通用引擎契约论证

### 2.1 现有编排/状态机组件不可替代性实证

1. **`ateng-boot-statemachine`（纯内存无状态有限状态机）**：
   - `ateng-boot/ateng-boot-statemachine/src/main/java/io/github/atengk/boot/statemachine/core/StateMachine.java` 与 `StateMachineFactory.java` 将状态流转规则静态缓存于进程内存 `ConcurrentHashMap`，通过 `fireEvent(sourceState, event, context)` 同步单跳执行状态跃迁。
   - `StateMachineCasTemplate.java` 仅提供单表字段 CAS 状态更新辅助，不包含流程定义版本号、实例暂停/唤醒、人工待办表、多实例会签/或签计数、驳回/退回历史轨迹栈或抄送机制。
   - **结论**：适合订单/单据内部简单生命周期跃迁，无法承担动态可编排人工审批流引擎。

2. **`ateng-boot-liteflow`（嵌入式同步/异步规则链编排）**：
   - `ateng-boot/ateng-boot-liteflow/src/main/java/io/github/atengk/boot/liteflow/core/LiteflowTemplate.java` 封装 `com.yomahub.liteflow` `FlowExecutor` 执行 EL 表达式规则链；`ElExpressionAnalyzer.java` 针对 LiteFlow EL 语法做静态节点提取。
   - `ateng-boot/ateng-boot-liteflow/src/main/java/io/github/atengk/boot/liteflow/provider/JdbcLiteflowRuleSourceProvider.java` 与 `liteflow_rule_schema.sql` 直接以裸 JDBC 查询非多租户表 `sys_liteflow_rule`（仅含 `application_name`、`chain_name`、`el_data`），无 `tenant_id`、无不可变实例版本快照、不支持人工节点挂起等待外部信号恢复。
   - **结论**：适合同步/异步风控决策或业务计算编排，不适合人工审批挂起/恢复/会签/退回模型。

3. **前置锁定引擎定位**：在 `ateng-boot` 底座新建通用模块 **`ateng-boot-workflow`**，不引入 Flowable / Activiti / Camunda / Warm-Flow 等重型或第三方工作流引擎，不做复杂 BPMN 2.0 XML 全集兼容，原生面向 JSON 流程图 + JSON Schema 表单。

### 2.2 全仓 `IResultCode` 号段盘点与无冲突错码段分配

通过全仓扫描 `ateng-boot`（及 `ateng-cloud`）全部 `*ResultCode*.java`，实证当前底座错码占用情况如下：

| 模块 | 错误码类 | 已占用号段 | 备注 |
| :--- | :--- | :--- | :--- |
| `ateng-boot-core` | `CommonResultCode` | `200, 400, 401, 403, 404, 405, 406, 409, 413, 415, 429, 500, 503, 40003` | 通用 HTTP/基础状态码 |
| `ateng-boot-notification` / `sms` / `social` | `NotificationResultCode` / `SmsResultCode` / `SocialResultCode` | `5701..5710` / `5801..5809` / `7000..7013` | 早期通信/三方号段 |
| `ateng-cloud-{nacos,sentinel,traffic,seata}` | `NacosResultCode` / `SentinelResultCode` / `TrafficResultCode` / `SeataResultCode` | `4101..4108`, `4201..4212`, `5101..5114` | 遵循 `NETWORK_RPC (4xxx)` 与 `PERSISTENCE_TX (5xxx)` |
| `ateng-boot-{http,storage,milvus,ftp,mail,ssh,document,pay}` | 各模块 `*ResultCode` | `40001..58013`（离散子段） | 已有完整单测/分段边界 |
| `ateng-boot-datasource` / `statemachine` | `DatasourceResultCode` / `StateMachineResultCode` | `59001..59007` / `59001..59008` | **历史既撞号段（59xxx 重叠）** |
| `ateng-boot-search` / `ai` / `flyway` | `SearchResultCode` / `AiResultCode` / `FlywayResultCode` | `60001..60017` / `61001..61027` / `62001..62010` | 已占满 `60~62xxx` |
| `ateng-boot-mfa` | `MfaResultCode` | `63001..63009`（Javadoc 预留 `63001 ~ 63020`） | `contracts.md#L22` 已声明避让 |
| `ateng-boot-webhook` | `WebhookResultCode` | `64001..64020` | `contracts.md#L22` 已声明避让 |

- **分配结论**：**`65001 ~ 65999`** 在 `ateng-boot`、`ateng-cloud` 与 `ateng-solid-server` 全路径零碰撞。建议 `ateng-boot-workflow` 分配 **`65001 ~ 65999`**（首期实现 `WorkflowResultCode`：`65001 ~ 65040`），并在 `ateng-solid` `docs/agents/contracts.md#L22` 与 `ateng-solid-server` `ResultCodeSegmentTest.java` 的动态扫描机制中自动受检。

### 2.3 条件分支安全求值边界（`ateng-boot-core/util/SpelUtil` 一手审计）

核查 `ateng-boot/ateng-boot-core/src/main/java/io/github/atengk/boot/core/util/SpelUtil.java` 与 `SpelUtilTest.java`：

1. **已有防 RCE 基线**：`SpelUtil.java#L302` 构造了 `SimpleEvaluationContext.forReadOnlyDataBinding().build()`，阻断了 `T(java.lang.Runtime)`、构造器 `new ...()`、`TypeLocator` 类加载与危险反射调用。
2. **三项直接暴露的工作流缺口**：
   - **缺口 A（JSON `Map` 点语法失效）**：`SimpleEvaluationContext.forReadOnlyDataBinding()` 默认只内置 Bean 属性访问器，**未注册 Spring `org.springframework.context.expression.MapAccessor`**。当流程表单数据以 JSON 反序列化为 `Map<String, Object>` 挂载在根上下文（如 `form = { amount: 5000 }`）时，可视化表达式常见的 `form.amount > 3000` 会抛出属性读取异常（必须写成 `#form['amount'] > 3000`）。
   - **缺口 B（复杂表达式 DoS / ReDoS 风险）**：`SpelUtil` 未限制表达式字符串长度、未校验 AST 递归深度，且允许正则 `.matches(...)` 与复杂集合投影/嵌套调用，恶意或误配流程条件可能触发正则灾难性回溯（ReDoS）或 CPU 消耗。
   - **缺口 C（无结构化条件树 DSL）**：可视化分支设计器通常产出结构化 JSON 条件树（例如 `{"logic":"AND","conditions":[{"field":"amount","op":"gt","value":3000}]}`），直接拼装成 SpEL 字符串存在转义与注入风险。
3. **推荐架构（双层条件求值策略）**：
   - **首选模式（结构化条件树 DSL）**：`ateng-boot-workflow` 内置零反射纯 Java **结构化规则求值器**，支持逻辑组 `AND`/`OR` 与安全操作符 `eq`/`ne`/`gt`/`gte`/`lt`/`lte`/`in`/`notIn`/`contains`/`startsWith`/`isEmpty`/`isNotEmpty`，支持 `BigDecimal` 精确数值比较，彻底杜绝任何表达式语言解析与注入风险；
   - **兜底高级模式（受限 SpEL 沙箱）**：面向需要跨字段算术计算的高级网关条件，增强 `ateng-boot-core` `SpelUtil`（`[B63]`）提供只读 `MapAccessor` 支持、可配置表达式最大长度（如 `512` 字符）、AST 节点数上限及正则运算禁用开关。

### 2.4 持久层拦截器、JSON 存储类型、乐观锁与双库迁移实证

1. **MyBatis-Plus 拦截器链顺序（`ateng-boot/ateng-boot-mybatis-plus/.../AtengMybatisPlusAutoConfiguration.java#L230-L289`）**：
   1. `AtengTenantLineInnerInterceptor`（`DefaultTenantLineHandler`，租户 ID 自动转 `LongValue` 或 `StringValue`）
   2. `AtengDataPermissionInnerInterceptor`
   3. `AtengLogicDeleteInnerInterceptor`
   4. `PaginationInnerInterceptor`
   5. `BlockAttackInnerInterceptor`
   6. `OptimisticLockerInnerInterceptor`
   - 物理表全量包含 `tenant_id`、`deleted`、`version` 时，多租户隔离、逻辑删除、分页与乐观锁全自动生效。

2. **`AtengJacksonTypeHandler` 与 PostgreSQL `JSONB` 兼容陷阱**：
   - 实证 `ateng-boot/ateng-boot-mybatis-plus/.../AtengJacksonTypeHandler.java#L36-L38,#L73-L76`：
     - `@MappedJdbcTypes(value = {JdbcType.VARCHAR, JdbcType.OTHER}, includeNullJdbcType = true)`
     - `setNonNullParameter` 直接执行 **`ps.setString(i, toJson(parameter))`**。
   - **关键影响**：PostgreSQL JDBC 驱动对物理列类型为 `JSONB` 的占位符执行 `ps.setString(...)` 时会触发 `ERROR: column "..." is of type jsonb but expression is of type character varying` 异常！
   - 核查既有扩展先例 `ateng-solid-server/ateng-solid-ext-screen/src/main/resources/db/migration/ext_screen/mysql/V1.0.0__ext_screen_init.sql#L15-L16` 与 `postgresql/V1.0.0__ext_screen_init.sql#L15-L16`：MySQL 使用 `MEDIUMTEXT`，PostgreSQL 使用 `TEXT`。
   - **结论**：若 `ateng-boot-workflow` 流程 JSON 图、表单 Schema、表单提交数据、节点快照采用 **MySQL `MEDIUMTEXT` / PostgreSQL `TEXT`**，可零改造直接复用 `AtengJacksonTypeHandler`；若强求 PostgreSQL 原生 `JSONB` 索引查询，则需为 `AtengJacksonTypeHandler` 增加可选 `PGobject("jsonb")` 适配（见 `[B64]`）。

3. **乐观锁初始化与并发抢占（`DefaultMetaObjectHandler.java#L1-L179`）**：
   - 一手源码实证 `DefaultMetaObjectHandler` 仅自动填充 `createTime`、`updateTime`、`createBy`、`updateBy` 与 `tenantId`，**不会自动填充 `BaseFullEntity` 的 `@Version` 字段为 `0`**。
   - 当 `OptimisticLockerInnerInterceptor` 对 `version == null` 的记录执行更新时不会生效。因此 `ateng-boot-workflow` 的实体类必须显式赋予默认值 `version = 0` 且 DDL 定义 `DEFAULT 0 NOT NULL`；同时对核心状态跃迁（审批任务办结、撤回、会签计数器推进）推荐采用 `OptimisticLockTemplate` + 条件原子更新（`WHERE id = ? AND status = 'PENDING' AND version = ?`），辅以可选 `PessimisticLockUtil` 分布式锁（无 Redis 时单机降级本地分段锁）防止并发连点导致重复推进。

4. **双库对称迁移机制（`ateng-boot-flyway`）**：
   - `FlywayConfigurationSupport.java#L451-L650` 支持 `{vendor}` 占位符解析，包括对 `jdbc:h2:...;MODE=MySQL` / `MODE=PostgreSQL` 的方言推导，确保单元测试（H2 MySQL/PG 兼容模式）与生产双库脚本同源验证；
   - `FlywayModuleRegistration` 与 `ateng-solid-common/.../ExtensionFlywayConventions.java#L1-L102` 支持按扩展维度挂载 `flyway_schema_history_ext_workflow`（`baselineVersion = "0"`），彻底隔离内核迁移流，且 `flyway_schema_history_*` 表默认纳入多租户忽略列表。

### 2.5 新建通用底座模块 `ateng-boot-workflow` 的精确引擎模型设计

`ateng-boot-workflow` 必须保持 **100% 脱离 `ateng-solid` 独立可运行**（仅依赖 `ateng-boot-core`、可选 `ateng-boot-mybatis-plus` / `ateng-boot-redis` / `ateng-boot-flyway`）：

1. **不可变版本快照模型**：
   - 流程主模板（`wf_process_def` / `WorkflowDefinition`）按 `(tenant_id, process_key)` 区分，支持草稿编辑；**发布时生成不可变版本记录**（`wf_process_def_version` / `WorkflowDefinitionVersion`，含递增 `version`、`graph_json`、`form_schema_json`、`field_perm_matrix_json`、`publish_status`）。运行中的实例永久绑定 `def_version_id`，模板修改或下线不影响在途审批。
2. **标准节点/边模型（与可视化 JSON 图同构）**：
   - `START`（发起节点，配置发起表单权限）
   - `USER_TASK`（人工审批节点：`SINGLE`/或签 `OR_SIGN`/会签 `AND_SIGN`，含通过阈值 `ALL`/`PERCENT`/`COUNT`、空审批人兜底策略 `AUTO_PASS`/`ADMIN_TAKEOVER`/`REJECT`、允许动作开关 `approve`/`reject`/`return`/`transfer`、节点字段权限矩阵）
   - `CC_TASK`（自动抄送节点，不阻塞流程流转，自动写抄送待阅记录并立即流向后继节点）
   - `EXCLUSIVE_GATEWAY`（排他条件网关，按优先级顺序评估出边条件，支持 `isDefault` 默认兜底分支）
   - `PARALLEL_GATEWAY`（并行分叉/汇聚网关：采用轻量**`execution_token`（执行令牌）**模型支撑多分支并行激活与 Join 栅栏汇聚，退回与撤回时同步注销未决兄弟令牌）
   - `SERVICE_TASK`（自动节点，通过 `WorkflowServiceTaskHandler` SPI 执行轻量外部动作或自动变量回写）
   - `END`（结束节点，区分正常归档/驳回终止/发起撤回终止）
3. **运行态核心表/实体模型**：
   - `wf_instance`（流程实例：`def_id`、`def_version`、`biz_key`、`initiator_id`、`title`、`form_data_json`、`status`、`current_node_ids_json`、`version`）
   - `wf_execution_token`（运行执行游标：支撑串行及并行分支汇聚、`parent_token_id`、`node_id`、`status`、`join_group_id`、`version`）
   - `wf_task`（人工任务：`instance_id`、`token_id`、`node_id`、`node_name`、`assignee_id`、`assignee_type`、`sign_batch_id`、`sign_mode`、`status` (`PENDING`/`APPROVED`/`REJECTED`/`RETURNED`/`TRANSFERRED`/`CANCELED`/`WITHDRAWN`)、`due_time`、`version`）
   - `wf_task_history`（全量不可变审批轨迹：`action`、`operator_id`、`from_node_id`、`to_node_id`、`comment`、`form_snapshot_json`、`cost_ms`）
   - `wf_cc_record`（抄送已读/未读收件记录）
4. **必须具备的纯 Java SPI（`io.github.atengk.boot.workflow.spi`）**：
   - `WorkflowAssigneeResolver`：解析静态用户、角色、部门负责人、多级汇报线、表单指定人、发起人本人/自选；
   - `WorkflowConditionEvaluator`：可插拔条件求值器（默认实现内置 DSL + 受限 SpEL）；
   - `WorkflowEventPublisher`：发布实例/任务生命周期领域事件（默认使用 Spring `ApplicationEventPublisher`，上层可桥接 SSE/站内信/MQ/业务单据状态回调）；
   - `WorkflowTenantProvider` & `WorkflowOperatorProvider`：默认桥接 `TenantContextHolder` 与 `UserContextHolder`，允许调用方覆写；
   - `WorkflowStorageSpi`（或默认 MyBatis-Plus 仓储实现 + 可替换接口）。

---

## 3. `ateng-ui` 一手源码深度核查（`@atengk/flow-vue` 与 `@atengk/form-designer-vue`）

### 3.1 当前消费现状与打包隔离基础

- 核查 `ateng-solid-admin-web/package.json`：当前通过 `file:.yalc/@atengk/*` 引入了 `barcode-vue`、`core`、`echarts-vue`、`element-plus`、`grid-layout-vue`、`vue`，**尚未引入 `@atengk/flow-vue` 与 `@atengk/form-designer-vue`**。
- 核查 `ateng-solid-admin-web/vite.config.ts#L175-L188`：已将 `@atengk/echarts-vue`、`@atengk/grid-layout-vue`、`@atengk/barcode-vue` 从 `vendor-ateng-ui` 公共主包中显式剔除，改为随异步扩展路由按需独立分包，可零阻塞复用于 `@atengk/flow-vue` 与 `@atengk/form-designer-vue`。
- 核查 `ateng-solid-admin-web-vben/apps/web-solid/package.json`：严格零 `@atengk/*` 依赖，全部 UI 构建在 `@vben/*` 与 `antdv-next` 之上。

### 3.2 `@atengk/flow-vue` 一手源码核查与缺陷定位

核查 `ateng-ui/packages/flow-vue` 源码（基于 `@logicflow/core`、`@logicflow/extension` `2.x`）：

1. **导出结构与耦合现状**：
   - `package.json` 仅声明 `.` 与 `./style.css` 两个出口；
   - `src/index.ts` 一并导出 `AtengFlowDesigner`、`AtengFlowViewer`、`AtengFlowCanvas`、`AtengFlowPropertyPanel`、`BpmnAdapter`、`FlowSnapshot` 与 `@logicflow/extension` `MiniMap`。即使仅使用 `AtengFlowViewer`，构建时仍可能拉入设计器相关辅助模块，需新增 `./viewer` 轻量子路径导出（供需要 LF 预览但禁用编辑器的应用使用；注意 VBen 端因零 `@atengk/*` 约束完全不用它）。
2. **节点/边 Schema 与注册机制**：
   - `presets/constants.ts` 定义了完整审批节点枚举 `FlowNodeType`（`flow:start`、`flow:end`、`flow:user-task`、`flow:service-task`、`flow:cc-task`、`flow:exclusive-gateway`、`flow:parallel-gateway` 及短别名）以及状态高亮色板；
   - `ApprovalCardNode.vue` 基于 `VueNodeRegistry`（`HtmlNode` + `createVNode`）渲染带状态徽标与操作栏的审批卡片；
   - `presets/edges.ts` 定义 `FlowPolylineEdgeModel`，边对象 `properties` 携带 `condition`、`isDefault`/`default` 等分支信息；
   - `validator/index.ts` `FlowValidator` 已覆盖起止节点唯一性、DAG/图连通可达性、`exclusive-gateway` 至少两条出边且必配 `condition` 或 `isDefault`、无意死锁环路检测及自环/悬空边检查。
3. **四项已实证源码缺陷（阻塞直接上生产）**：
   - **缺陷 1（属性面板节点类型误判）**：`src/components/AtengFlowPropertyPanel.vue#L59-L62` 通过 `props.element.type === 'user-task' || props.element.type.includes('task')` 判断 `isTaskNode`。这会**错误匹配 `service-task` 与 `cc-task`**，导致自动任务和抄送节点错误显示审批人 `assignee` 与 `approvalMode`（`single`/`countersign`），同时又**漏匹配自定义 Vue 节点 `approval-card`**。
   - **缺陷 2（业务属性表单过度简化）**：`src/components/AtengFlowPropertyPanel.vue#L155-L192` 仅内置文本输入框 `assignee`、简易下拉 `approvalMode`（`single` / `countersign`）与纯文本边条件 `condition`。**缺乏**：多类型选人配置（指定人员/角色/部门负责人/连续多级汇报线/表单内人员字段/发起人自选）、会签阈值规则（全票/比例/指定票数）、驳回/退回允许范围策略、超时配置、以及最关键的**节点级表单字段权限矩阵编辑器**（需通过 `#panel` / `#extra` 插槽或扩展 Schema 支持）。
   - **缺陷 3（运行态高亮清理与边流转动画刷新缺陷）**：
     - `src/components/AtengFlowViewer.vue#L118-L140` 的 `applyStatusMap` 仅遍历当前传入 `statusMap` 的 Key 调用 `lf.setProperties(...)`，**未清理历史已着色但不再存在于新 `statusMap` 的节点/边状态**（例如退回/撤回刷新或实例切换时残留旧高亮）；
     - `FlowPolylineEdgeModel` 仅在初始化生命周期 `setAttributes()` 内调用 `setupEdgeStatusAttributes` 配置边虚线动画 `isAnimation`，当运行期通过 `lf.setProperties(edgeId, { status: 'active' })` 更新流转边状态时，动画标记不会稳定触发重绘；
     - `ApprovalCardNode.vue` 默认渲染卡片内 `✓ 通过` / `✕ 驳回` 交互按钮，仅当上层 `AtengFlowViewer` 开启 `isSilentMode: true` 且 `VueNodeRegistry` 透传 `disabled: true` 时才隐藏，若通过自定义只读配置易误露不可用按钮。
   - **缺陷 4（定义态 JSON 污染与坐标完整性）**：`AtengFlowCanvas.vue#L146` 使用 `JSON.stringify` 深对比画布数据，若预览态写入了运行期 `status`/`auditCount` 等瞬态属性并反向触发导出/保存，容易污染定义 JSON；同时为支撑 VBen 端零 LogicFlow 纯 SVG 只读预览，设计器保存图 JSON 时必须保留每条边的折线拐点 `pointsList` 与节点包围盒坐标 `(x, y, width, height)`。

### 3.3 `@atengk/form-designer-vue` 一手源码核查与缺陷定位

核查 `ateng-ui/packages/form-designer-vue` 源码：

1. **导出与拆包耦合**：
   - `package.json` 仅导出 `.`、`./presets/element-plus` 与 `./style.css`；
   - `src/index.ts#L73` 在主入口中**无条件同步导出 `./presets/element-plus` 与 `AtengFormDesigner`**，直接拉入 `sortablejs`、`CodeGenerator`、`AtengSignature` 等设计器/扩展组件，导致审批填单页即使仅引入 `AtengFormRenderer` 也无法通过 Tree-Shaking 剥离设计器重资产。必须新增 `./renderer` 纯渲染子路径出口。
2. **`FormSchema` 结构与字段权限矩阵能力**：
   - `src/types/index.ts#L224-L239` 定义 `FormSchema { version: '1.0', formConfig, widgetList: FormWidget[], id?, title?, description? }`，`CodeGenerator.ts` 另提供 Draft-07 标准 JSON Schema 输出；
   - `src/composables/useFormRenderer.ts#L246-L313,#L394-L465` 已原生实现节点级 **`FieldPermissionMatrix`**（`'editable' | 'readonly' | 'hidden' | 'required'`）：`hidden` 节点从渲染列表摘除并跳过校验、`readonly` 节点自动跳过校验并清理既有错误提示、`required` 自动注入必填规则。
3. **五项已实证严重缺陷与缺口（阻塞直接接入工作流）**：
   - **严重缺陷 1（控件 `type` 命名撕裂导致大量面板控件找不到渲染器）**：
     - `AtengFormStencil.vue#L34-L80`、`utils/designer.ts#L93-L130`、`utils/propertyPresets.ts#L18-L149` 与 `AtengFormCanvasLeaf.vue#L32-L67` 均采用无前缀短名：`input`、`textarea`、`input-number`、`select`、`checkbox`、`radio`、`switch`、`date-picker`、`rate`、`slider`、`subform`；
     - 然而 `widgets/native/index.ts#L86` 仅自动注册了 `input`、`textarea`、`select`、`checkbox`、`radio` 5 个原生控件；`presets/element-plus/widgets.ts` 全量注册了 15 个 **`el-` 前缀适配器**（`el-input`、`el-select`、`el-input-number` 等），调用 `installElementPlusPreset()` 时**既不覆盖 `input`/`select`，也完全缺失 `input-number`/`switch`/`date-picker`/`rate`/`slider` 的适配器**！
     - 同一包内还存在属性读写路径冲突：`CodeGenerator.ts#L45` 判定 `widget.type === 'sub-form'` 而画布与渲染器使用 `'subform'`；`createDefaultWidget` 将可选项写入 `widget.options`，而 `presets/element-plus/widgets.ts#L207` 与 `CodeGenerator.ts#L88` 从 `widget.props.options` 读取。
   - **严重缺陷 2（Element Plus 适配器将 `readonly` 退化为 `disabled`）**：
     - `NativeInput` 等 5 个原生控件在 `ctx.readonly` 为 `true` 时切换为简洁 `<span>` 只读文本；而 `presets/element-plus/widgets.ts` 15 个适配器一律写死 `disabled: ctx.disabled || ctx.readonly`（其中 `elTransferAdapter#L493-L498` 甚至遗漏了 `disabled` 属性），审批查看态下表单全部变灰、长文本无法滚动且交互体验差。
   - **缺陷 3（`AtengSubForm` 子表缺口）**：
     - `src/containers/AtengSubForm.vue#L206,#L222` 仅接受子表单级整体 `readonly` 控制，未将 `FieldPermissionMatrix` 向下传递至具体列字段（如允许某审批节点修改明细表中的“核准金额”列而锁定“项目名称”列）；且明细行单元格未绑定 `validateField` 触发校验。
   - **缺陷 4（上传与组织选人控件缺口）**：
     - `presets/element-plus/ecosystem.ts#L219-L261` 中 `ElUpload` 默认兜底 `autoUpload: false`，既无 `modelValue`/`fileList` 与表单数据结构的双向同步，也缺少鉴权头（Sa-Token Header）与自定义 `httpRequest` 钩子，无法直接接入 `ateng-solid-admin-web/src/modules/ext-file/composables/useExtFileUpload.ts` 的三态分片直传流程；
     - 缺少内置用户选择器、部门树选择器、角色选择器控件适配器，需通过 `FormWidgetRegistry` 注册业务桥接控件。
   - **缺陷 5（属性面板编辑能力不足）**：`AtengFormPropertyPanel.vue` 缺少可视化选项列表编辑器（静态 options / 字典码 / 远程接口）、正则/区间校验编辑器以及节点联动规则配置器。

---

## 4. 双轨管理端与 VBen 运行态可行性核查（`admin-web` 与 `admin-web-vben`）

### 4.1 路由架构、动态装配与 `ext-screen` 双轨先例

- **自研端（`ateng-solid-admin-web`）**：`src/extensions/viewResolver.ts` 依据后端动态下发菜单的 `component` 路径动态解析异步页面组件（规范路径 `ext/<id>/<page>/index`）；结合 `vite.config.ts#L175-L188` 可将 `@atengk/flow-vue`、`@atengk/form-designer-vue` 完全隔离于审批流程设计与表单设计异步分包中，不拖累首页首屏加载体积。
- **VBen 端（`ateng-solid-admin-web-vben`）**：
  - `apps/web-solid/src/extensions/view-resolver.ts` 已对各扩展页面执行异步路由注册与映射；
  - 核查既有复杂扩展 `ext-screen` 双轨实现先例：`admin-web/src/modules/ext-screen/views/designer.vue` 承载完整大屏拖拽设计器，而 `admin-web-vben/apps/web-solid/src/modules/ext-screen/components/screen-readonly-grid.vue` 在零 `@atengk/*` 约束下以轻量只读网格渲染同一后端 JSON Schema 与组件数据。
  - **结论**：`ext-workflow` 完全可复刻并深化这一分层双轨模式——后端存储一份单源 JSON 流程定义 + JSON 表单 Schema，`admin-web` 消费 `@atengk/flow-vue` + `@atengk/form-designer-vue` 承担完整可视化编排与运行态，`admin-web-vben` 承担流程列表管理（含 JSON 导入导出、版本启停发布）与完整日常审批运行态。

### 4.2 VBen 端轻量表单 Schema 适配器 ➔ `useVbenForm` 实证映射

核查 `ateng-solid-admin-web-vben/packages/@core/ui-kit/form-ui/src/types.ts`、`form-render/dependencies.ts` 及 `apps/web-solid/src/adapter/component/index.ts`：

- `VbenFormProps.schema`（`FormSchema<BaseFormComponentType>[]`）已原生支持：
  1. 完整 `antdv-next` 基础组件集合（`Input`、`Textarea`、`InputNumber`、`Select`、`RadioGroup`、`CheckboxGroup`、`Switch`、`DatePicker`、`RangePicker`、`TimePicker`、`Rate`、`TreeSelect`、`Cascader`、`Upload`、`DeptTreeSelect`、`DictSelect` 等）；
  2. 原生一等数组子表类型 `FormArraySchema`（`type: 'array'`，`VbenFormFieldArrayProps` 含 `schema` 子列、`min`/`max`、`showIndex`、`disabled`）；
  3. 声明式依赖联动内核 `FormItemDependenciesResolve`（`dependencies.resolve(ctx)` 返回 `{ if, show, disabled, required, rules, componentProps, help }`，精确驱动显隐、只读、必填与跨字段联动，且支持 `FormSchemaContext` 感知数组行级上下文 `row`/`rowIndex`）。
- **双端同源表单 Schema 映射契约（建议作为工作流表单规范化子集）**：

| 工作流表单规范 `widget.type` | 自研端（`form-designer-vue`） | VBen 运行态适配器（`useVbenForm`） | 节点权限与规则适配（`FieldPermissionMatrix` / `DynamicRule`） |
| :--- | :--- | :--- | :--- |
| `input` / `textarea` / `input-number` | `ElInput` / `ElInputNumber` | `Input` / `Textarea` / `InputNumber` | `hidden` ➔ `dependencies.if = false`（跳过 DOM 与校验） |
| `select` / `radio` / `checkbox` / `switch` | `ElSelect` / `ElRadio` / `ElCheckbox` / `ElSwitch` | `Select` / `RadioGroup` / `CheckboxGroup` / `Switch` | `readonly` ➔ 自定义静态文本展示或 `disabled: true` + `rules: null` |
| `date-picker` / `date-range` / `time-picker` | `ElDatePicker` / `ElTimePicker` | `DatePicker` / `RangePicker` / `TimePicker` | `required` ➔ 注入 `'required'` 或 Zod 规则；联动规则 ➔ `dependencies.resolve` |
| `dict-select` / `user-picker` / `dept-picker` | 业务自定义 `FormWidgetAdapter` | `DictSelect` / `ApiSelect` / `DeptTreeSelect` | 数据源统一走后端非敏感目录端点与字典缓存 |
| `file-upload` | 封装 `useExtFileUpload` 适配器 | VBen 业务附件控件对接 `ext-file` API | `formData` 中仅落库精简文件引用元数据 `{ fileId, fileName, size }` |
| `subform` | `AtengSubForm` | `type: 'array'`（`VbenFormFieldArrayProps`） | 支持 `subform.childField` 二级键权限透传至 `children` 列 `dependencies` |

> **关键约束**：`@atengk/form-designer-vue` 设计器在面向工作流使用时应裁剪或禁用不受双端共约子集支持的控件（如自由 HTML 注入、运行态任意 JS 脚本回调），条件与联动统一走**结构化规则 DSL**，由两端适配器确定性解释执行，方可确保 VBen 端 100% 零失真复现。

### 4.3 VBen 端零 LogicFlow 轻量只读流程图预览可行性

1. **图数据结构实证**：LogicFlow 导出边数据（`FlowEdge`）默认在 `graphData.edges[i]` 中包含节点中心坐标推导后的折线拐点集合 `pointsList: Array<{x: number, y: number}>`（含起点、折点、终点）及 `text: { x, y, value }`；节点对象包含 `id`、`type`、`x`、`y`、`text` 与可选 `width`/`height`。
2. **纯 SVG 预览器可行性**：
   - VBen 端只需一个约 `200~300` 行的纯 Vue 3 + 原生 `<svg>` 预览组件（无需引入 `@antv/g6`、`@logicflow/core`、`mermaid` 或任何第三方流程图依赖，新增压缩包体积 `< 5KB`）；
   - **渲染机制**：按节点与 `pointsList` 极值自动计算 `viewBox`，支持滚轮缩放与拖拽平移；`start`/`end` 绘制圆角胶囊，`user-task` 绘制圆角卡片，`exclusive-gateway`/`parallel-gateway` 绘制菱形符号，连线直接渲染 `<polyline :points="..." marker-end="url(#arrow)" />`；
   - **运行态着色与交互**：根据后端返回的实例运行状态映射（`approved` 绿色、当前 `active` 蓝色动态边框/呼吸态、`rejected`/`returned` 红色、`pending` 灰蓝未经过），支持点击节点弹出 `antdv-next` `Popover`/`Drawer` 展示该节点的候选/实际审批人、会签票决明细、审批时间与意见。
   - **唯一前提**：`admin-web` 设计器在提交保存流程图 JSON 时不得 strip 掉 `pointsList`、`text.x/y` 及节点 `width`/`height` 元数据；VBen 端导入外部 JSON 定义时，若缺少 `pointsList`，可用简单的起终点中线正交折线算法兜底生成。

---

## 5. `ateng-cloud` 与 `ateng-solid-server` 集成实证与架构边界

### 5.1 `ateng-cloud` 底座核查结论

核查 `ateng-cloud` 全量模块（`ateng-cloud-bom`、`nacos`、`dubbo`、`feign`、`gateway`、`sentinel`、`traffic`、`seata`）：
- `ateng-cloud/ateng-cloud-dubbo/src/main/java/io/github/atengk/cloud/dubbo/filter/DubboContextPropagationFilter.java#L1-L100` 已实现全链路四维上下文（`TRACE_ID`、`USER_ID`、`TENANT_ID`、`IGNORE_TENANT`）及流量染色标签在 Consumer/Provider 间的自动透传与 Netty 线程清理；
- `ateng-cloud-gateway` 路由与网关 `Sa-Token` `Same-Token` 透传机制（`ADR-0008`）已就绪。
- **结论**：P1-2 `ext-workflow` **无需新增或修改任何 `ateng-cloud` 底座模块**。

### 5.2 微服务拓扑评估：`ext-workflow` 归口 `ateng-solid-cloud-system` vs 独立第 4 启动壳

结合 `ateng-solid-server/ateng-solid-cloud/ateng-solid-cloud-system/pom.xml`、`CloudSystemArchitectureGuardTest.java`、`ArchitectureGuardTest.java#L268-L448`、`docs/adr/0008-cloud-shells-runtime-and-security-convergence.md`、`docs/adr/0009-unified-low-conflict-port-scheme.md` 及 `scripts/cloud.sh`：

| 评估维度 | 方案 A：归口 `ateng-solid-cloud-system`（首期强烈推荐） | 方案 B：独立第 4 壳 `ateng-solid-cloud-workflow` |
| :--- | :--- | :--- |
| **模块与守卫一致性** | 100% 遵循既有 `ext-file`/`ext-notice`/`ext-message`/`ext-open-platform` 同源双装配模式（`ateng-solid-ext-workflow` 同时引入 `bootstrap` 与 `cloud-system`）；遵守 `ArchitectureGuardTest` 规则 16/18（`ext-*` 严禁依赖 `system` 实现、`auth`、`security`、Cloud/Dubbo），**但同步抽离纯契约模块 `ateng-solid-ext-workflow-api`**（合规规则 2、8、14） | 需在 `ateng-solid-cloud/pom.xml` 新增第 4 子模块，重构 `scripts/cloud.sh`（原写死三壳 `system`/`auth`/`gateway` 启动逆停顺序）、新增 `CloudWorkflowArchitectureGuardTest`、分配端口 `28110/29110/30110`（`ADR-0009`）与独立网关路由 |
| **跨服事务与性能开销** | 与 `system` / `ext-file` / `ext-notice` / `ext-message` 同库本地 Spring 事务直调，**零分布式事务风险**；选人直接复用本机进程内 Spring Bean（或轻量封装）免序列化开销 | 选人与租户状态核查全部跨网络走 Dubbo Triple RPC，业务单据联动与待办提交跨库/跨服需引入 Seata 或本地消息表最终一致，运维与资源成本翻倍 |
| **未来可拆壳平滑度** | 通过提前拆分 `ateng-solid-ext-workflow-api`（纯 DTO + `RemoteWorkflowService` 接口）并在 `ext-workflow` 内禁止跨边界依赖，未来如因审批高并发需物理分壳，只需在 `cloud-system` 或新壳挂接 `DubboFacade` 即可无缝迁移 | 过度前置复杂性，打破当前极简三壳 +“MySQL + Redis + Nacos”最小部署栈 |

- **结论**：**首期采用方案 A（拆 `ext-workflow-api` + `ext-workflow`，同源挂载 `bootstrap` 与 `ateng-solid-cloud-system`）**；若需在 Cloud 态从 `cloud-system` 对外暴露远程流程接口供外部 `biz-*` 微服务调用，按 `CloudSystemArchitectureGuardTest` 规则 4（`#L140-L175`）只需在 `cloud-system/facade` 下补一个薄 `@DubboService RemoteWorkflowDubboFacade` 即可。

### 5.3 `system-api` 组织架构与审批选人 SPI 缺口实证

核查 `ateng-solid-system` 与 `ateng-solid-system-api` 源码：
1. **部门与用户实证数据结构**：
   - `SysDept.java#L35-L60` 包含 `tenantId`、`parentId`、`ancestors`（祖先链文本）、`deptName`、`sort`、**`leaderUserId`（`Long`，已存在）**、`status`；
   - `SysUser.java#L37-L42` 包含 `tenantId`、`deptId`、`username`、`nickname`、`status`，**无用户级直属上级 `leaderUserId`/`managerId` 字段**（汇报线依赖“用户所属部门 ➔ 部门 `leaderUserId` ➔ 沿 `SysDept.ancestors`/`parentId` 逐级上溯”）。
2. **`RemoteRecipientService` 现有方法与盲区**：
   - `RemoteRecipientService.java#L15-L81` 与 `RemoteRecipientServiceImpl.java#L181-L475` 已具备：`listActiveDeptOptions(tenantId)`、`listActiveRoleOptions(tenantId)`、`listActiveUserOptions(...)`、`listUsersByIds(...)`、`resolveActiveUserIdsByDeptIds(...)`、`resolveActiveUserIdsByRoleIds(...)`、`resolveActiveUserIdsByUserIds(...)`（均为非敏感摘要、自带租户校验与上限截断）。
   - **两处精确缺口**：
     1. `RecipientDeptOptionDTO` 未携带 `leaderUserId`（及其名称展示所需映射），前端/引擎无法直接获取部门负责人；
     2. 缺少**按指定部门解析部门负责人**、以及**按发起人（或指定人）解析第 N 级/连续多级部门负责人汇报线**（含发起人本人即为部门负责人时是否自动向上跳过一级的边界逻辑、空负责人跳过或降级管理员兜底逻辑）的远程契约方法。
   - **建议**：在 `ateng-solid-system-api` `RemoteRecipientService` 增量扩展选人能力（或在 `system-api` 补齐 `leaderUserId` 暴露 + `resolveDeptLeaderUserId` / `resolveReportingLineLeaderIds` 方法，保持不泄露手机号/邮箱的零敏感边界）。

### 5.4 与 `ext-notice` / `ext-message` 待办提醒零强耦合联动实证

核查通知与消息模块现状：
- `ateng-solid-common/src/main/java/io/github/atengk/solid/common/spi/message/MessageSendService.java#L11-L35` 已经沉淀在 `common` 公共 SPI 层（提供 `send`、`sendAsync` 与事务提交后触发 `sendAfterCommit`，且自带 `NoopMessageSendService` 空兜底实现），`ext-workflow` 可直接安全注入，在短信/邮件待办催办时零强耦合触发；
- **实证耦合缺口**：`NoticeSendService`（`ateng-solid-ext-notice/.../service/NoticeSendService.java#L11-L20`）与 `NoticeSendCommand.java#L1-L81` **当前仍停留在 `ateng-solid-ext-notice` 模块内部**，未下沉到 `ateng-solid-common`！由于可插拔扩展模块严禁互相硬依赖（保障物理裁剪某一扩展后仍可编译运行），`ext-workflow` 无法直接依赖 `ext-notice` 发送待办站内信与触发 SSE 红点推送。
- **解法**：参考 `MessageSendService` 的既成范式，将轻量化站内通知投递门面 SPI（`NoticeSendService` + `NoticeSendCommand` + `NoopNoticeSendService`）下沉至 `ateng-solid-common/spi/notice`；或由 `ext-workflow` 发布通用工作流事件（通过 `WorkflowEventPublisher` 桥接到 `ateng-solid-common` 标准领域事件），由 `ext-notice` 在启用时自行订阅派发（兼顾待办数实时 SSE 刷新）。

### 5.5 `ateng-solid` 错码与菜单种子号段顺延提醒

核查 `docs/agents/contracts.md#L26,#L76` 与 `docs/specs/phase2-wave3-p0-extensions-blueprint.md`：
- 已分配扩展错误码截至 `118000 ~ 118999`（`ext-message`），`119000 ~ 199999` 待分配；
- 已分配确定性菜单种子截至 `57000 ~ 57999`（`ext-message`），`58000 ~ 89999` 待分配；
- 因 Wave 3 P1 队列中 P1-1 为 `ext-task-center`（`#229`）、P1-2 为 `ext-workflow`（`#230`），为防止两项并行研发发生号段撞车，建议在 `contracts.md` 预先协同错开分配（例如 P1-1 `ext-task-center` 占 `119000~119999` / `58000~58999`，P1-2 `ext-workflow` 顺延占 **`120000 ~ 120999`** / **`59000 ~ 59999`**）。

---

## 6. 三大底座（`ateng-boot` / `ateng-cloud` / `ateng-ui`）缺口清单

> 编号严格接续 `docs/specs/foundation-enhancements-checklist.md` 既有末尾条目（`[B61]`、`[C18]`、`[U30]`）。所有底座设计必须保持通用性，**严禁包含任何 `ateng-solid` 专属约定或业务表/包名**。

### 6.1 建议新建底座模块

| 编号 | 所属底座 | 拟建模块 | 核心职责与通用契约要点 |
| :---: | :---: | :--- | :--- |
| **`[B62]`** | `ateng-boot` | **`ateng-boot-workflow`**（纳入 `ateng-boot-bom`） | 自研轻量持久化审批流引擎 Starter：<br>1. 错码段 `WorkflowResultCode`（`65001 ~ 65999`），绝不引入 Flowable/Activiti/Camunda/Warm-Flow；<br>2. 原生 JSON 流程定义（版本不可变快照）+ JSON Schema 表单数据载体 + 节点级字段权限矩阵；<br>3. 核心语义：`START` / `USER_TASK`（或签 `OR_SIGN`、会签 `AND_SIGN` 含全票/比例/指定票数阈值）/ `CC_TASK` / `EXCLUSIVE_GATEWAY` / `PARALLEL_GATEWAY`（令牌 Join 栅栏）/ `SERVICE_TASK` / `END`；完整流转动作：提交、同意、驳回、退回（上一节点/发起人/指定已过节点）、转办、抄送、撤回；<br>4. 并发与双库：`@Version` 乐观锁 + 条件更新为主（可选 `PessimisticLockUtil` 分布式锁），MySQL `MEDIUMTEXT` / PostgreSQL `TEXT` 对称 DDL + `FlywayModuleRegistration`；<br>5. 零业务耦合 SPI：`WorkflowAssigneeResolver`、`WorkflowConditionEvaluator`、`WorkflowEventPublisher`、`WorkflowServiceTaskHandler`、`WorkflowTenantProvider`、`WorkflowOperatorProvider`。 |

### 6.2 现有底座模块通用增强

| 编号 | 所属底座 | 现有模块 | 通用增强内容与根因锚点 |
| :---: | :---: | :--- | :--- |
| **`[B63]`** | `ateng-boot` | `ateng-boot-core` | **`SpelUtil` 安全只读求值增强**：保持 `SimpleEvaluationContext.forReadOnlyDataBinding()` 防 RCE 基线基础上，新增可选构造参数/配置：<br>1. 注入 Spring `MapAccessor` 支持 JSON 反序列化 `Map` 结构的点路径访问（如 `form.amount > 1000`）；<br>2. 增强防 DoS 护栏：限制表达式字符最大长度、AST 树深度上限，并支持禁用危险方法调用（如 `.matches(...)` 正则 ReDoS 防护）。 |
| **`[B64]`** | `ateng-boot` | `ateng-boot-mybatis-plus` | **`AtengJacksonTypeHandler` PostgreSQL `JSONB` 可选适配**（按需项）：实证当前 `setNonNullParameter` 直接调用 `ps.setString(...)`；若底座或业务期望物理列升级为 PostgreSQL `JSONB`（而非按 `ext-screen` 约定使用 `TEXT`），需提供方言感知或配置开关在 PostgreSQL 下自动封装 `PGobject(type="jsonb")` 写入。 |
| **`[U31]`** | `ateng-ui` | `@atengk/flow-vue` | **工作流设计器与只读预览器缺陷修复及拆包增强**：<br>1. 修复 `AtengFlowPropertyPanel.vue#L59-L62` `isTaskNode` 错误匹配 `service-task`/`cc-task` 与漏匹配自定义节点 `approval-card`；<br>2. 增强 `AtengFlowPropertyPanel` 属性扩展插槽与工作流常用属性（多模式选人、会签票决策略、退回范围、结构化条件规则、节点表单字段权限矩阵）；<br>3. 修复 `AtengFlowViewer.vue#L118-L140` `applyStatusMap` 未清理移除状态及 `FlowPolylineEdgeModel` 动态属性变更时 `isAnimation` 动画失效；<br>4. 修复运行态高亮属性回写污染定义 JSON 导出问题，确保导出完整保留 `pointsList` 与节点包围盒尺寸；<br>5. 拆出 `./viewer` 轻量子路径导出以支持无设计器轻量引入。 |
| **`[U32]`** | `ateng-ui` | `@atengk/form-designer-vue` | **表单设计器控件对齐、只读语义、子表与纯渲染拆包增强**：<br>1. **统一控件命名与选项读取路径**：对齐 `AtengFormStencil`/`designer.ts`/`propertyPresets.ts` 短名与 `presets/element-plus/widgets.ts`（`el-*`）及 `CodeGenerator.ts#L45`（`sub-form` vs `subform`），补全 `input-number`/`switch`/`date-picker`/`rate`/`slider` 适配器，统一从 `widget.props.options`（或兼容双向读取）读取选项；<br>2. **修复 `readonly` 语义退化**：将 Element Plus 适配器从强制 `disabled: ctx.disabled || ctx.readonly` 升级为区分 `readonly`（清晰只读文本态/可选控件只读渲染）与 `disabled`，补全 `elTransferAdapter` `disabled` 透传；<br>3. **增强 `AtengSubForm` 细粒度权限与校验**：支持将 `FieldPermissionMatrix` 透传至子表列级字段并触发行内 `validateField`；<br>4. **新增 `./renderer` 纯渲染子路径导出**：解耦 `AtengFormRenderer` / `useFormRenderer` / `DynamicRuleEngine` 与设计器重资产（`sortablejs`/`CodeGenerator`/设计面板）；<br>5. **增强 `ElUpload` 适配器钩子与属性面板**：暴露 `httpRequest` / `headers` / `fileList` 绑定钩子以接入业务直传队列，补全静态/字典选项与校验规则可视化配置面板。 |

- **`ateng-cloud` 底座结论**：经一手核查 `ateng-cloud-bom`、`ateng-cloud-dubbo`、`ateng-cloud-gateway` 等全部模块，现有分布式上下文透传与网关安全透传已 100% 满足 `ext-workflow` 单体与 `cloud-system` 同源挂载需求，**本轮 `ateng-cloud` 底座零新增、零增强缺口**。

---

## 7. 留待下游 Grilling 拍板的关键决策点

1. **决策点 1：`ateng-boot-workflow` 持久层封装形态**
   - *选项 A（推荐）*：定义纯仓储 SPI 接口，并提供开箱即用的 `ateng-boot-mybatis-plus` 实现（直接复用 `BaseFullEntity`、`@Version`、多租户拦截器与 `AtengJacksonTypeHandler`），`@ConditionalOnClass` 按需装配；
   - *选项 B*：引擎内核使用原生 `JdbcTemplate` 编写双库 SQL（脱离 MyBatis-Plus 依赖，需自行重写多租户 `tenant_id`、逻辑删除、乐观锁 SQL 与分页逻辑，维护成本高）。
2. **决策点 2：`ext-workflow` 表单 Schema 规范子集边界（双轨零失真约束）**
   - 需明确首期是否强制锁定**“工作流规范表单子集”**（主表 + 一级子表 `subform` + 12~14 个标准控件 + 结构化 `DynamicRule` DSL），严禁在工作流表单设计器中使用无双端等价实现的任意自定义 JS 脚本回调或非标容器，以保证 VBen `useVbenForm` 适配器 100% 确定性渲染。
3. **决策点 3：审批选人汇报线（`SysDept.leaderUserId`）语义边界**
   - 实证 `SysUser` 无直属上级字段，`SysDept` 已有 `leaderUserId` 与 `ancestors`：
     - 发起人本身就是其所属部门 `leaderUserId` 时，选“部门负责人”是命中自己还是自动向上追溯父部门负责人？
     - 当某层级部门未配置 `leaderUserId` 或该负责人已停用/离职时，采用“继续向上祖先部门跳过递补”、“自动通过”、“报错阻断发起”还是“转交流程兜底管理员”？
4. **决策点 4：首期业务单据挂载与回调形态**
   - *选项 A（推荐）*：首期聚焦**通用动态表单审批流**（自带完整请假/报销/用印等通用模板）+ 同步沉淀 `ateng-solid-ext-workflow-api`（定义 `RemoteWorkflowService`、`WorkflowStartCommand` 与审批结果事件/回调接口），确保不破坏后续 `biz-*` 业务单据扩展；
   - *选项 B*：首期同步开发外部单据混排挂载（需定义外置单据 URL 详情组件路由注册与跨服状态补偿）。
5. **决策点 5：首期审批高级动作裁剪范围（P1-2 vs P2）**
   - P1-2 已锁定核心语义：发起/提交、同意、驳回、退回（上一节点/发起人/指定前置已过节点）、会签、或签、条件分支、并行分支、抄送、转办、撤回；
   - 需确认**前加签/后加签、委托代理（离岗代签）、节点超时自动催办/自动通过**是否明确划入 Wave 3 之后的 P2 迭代，以控制首期复杂度。
6. **决策点 6：`NoticeSendService` 与 `ext-workflow` 待办通知解耦路径**
   - *选项 A（推荐，对齐 `ext-message`）*：将 `NoticeSendService` 与 `NoticeSendCommand`（附带 `NoopNoticeSendService`）下沉至 `ateng-solid-common/spi/notice`，`ext-workflow` 按配置按需同时触发站内信（含 SSE 实时红点）与 `MessageSendService`（短信/邮件）；
   - *选项 B*：`ext-workflow` 仅在 Spring/Common 层发布 `WorkflowTaskNotifyEvent`，由 `ext-notice` 与 `ext-message` 各自监听消费（解耦彻底但前端配置各通道模板与开关时需额外整合配置入口）。
7. **决策点 7：`ext-workflow` 与 `ext-task-center`（P1-1 #229）的资源号段预分配**
   - 需在下游 Spec 正式落盘前同步更新根仓 `docs/agents/contracts.md`，锁定 P1-1（`ext-task-center`）与 P1-2（`ext-workflow`）各自独占的 6 位错误码段（建议 `119000~119999` vs `120000~120999`）与 5 位确定性菜单号段（建议 `58000~58999` vs `59000~59999`）。
8. **决策点 8：数据库 JSON 列存储类型策略**
   - *选项 A（零阻塞推荐）*：延续 `ext-screen` 既成双库先例（MySQL `MEDIUMTEXT` / PostgreSQL `TEXT`），零改造直接复用 `AtengJacksonTypeHandler`；
   - *选项 B*：推进 `[B64]` 改造 `AtengJacksonTypeHandler` 支持 PostgreSQL `JSONB`，换取 JSONB 列侧索引查询能力（评估工作流查询主要依赖结构化列如 `tenant_id`/`status`/`assignee_id`/`def_key`，对大 JSON 本体做 SQL 内过滤需求极弱，建议优先选项 A）。
