/**
 * `ext-workflow` 轻量审批工作流 E2E 纯领域规则、契约常量与场景夹具构建器（零 I/O）。
 *
 * 常量与错误码 1:1 对齐后端 `ExtWorkflowResultCode`（`120001~120025`）、
 * Flyway `ext_workflow`（顺位 `190`）8 张物理表与 `59000~59401` 确定性菜单权限种子。
 *
 * @author Ateng
 * @since 2026-12-15
 */

export const EXT_WORKFLOW_EXTENSION_ID = 'workflow' as const;

export const EXT_WORKFLOW_CODES = {
  WORKFLOW_NOT_ENABLED: 120001,
  WORKFLOW_PARAM_INVALID: 120002,
  OBSERVATION_PERSONAL_ACTION_FORBIDDEN: 120003,
  WORKFLOW_INSTANCE_ACCESS_DENIED: 120004,
  DEFINITION_LIMIT_EXCEEDED: 120005,
  FORM_SCHEMA_INVALID: 120006,
  WORKFLOW_STARTER_SCOPE_DENIED: 120007,
  STARTER_SELECTED_ASSIGNEE_INVALID: 120008,
  ASSIGNEE_NOT_ACTIVE_IN_TENANT: 120009,
  NODE_ACTION_DISABLED: 120010,
  SERVICE_HANDLER_NOT_REGISTERED: 120011,
  SPEL_CONDITION_FORBIDDEN: 120012,
  INTERVENE_REASON_REQUIRED: 120013,
  ATTACHMENT_UPLOAD_INVALID: 120014,
  ATTACHMENT_OWNERSHIP_DENIED: 120015,
  ATTACHMENT_ACCESS_DENIED: 120016,
  ATTACHMENT_NOT_FOUND: 120017,
  ATTACHMENT_UPLOAD_PART_INVALID: 120018,
  ATTACHMENT_STORAGE_ERROR: 120019,
  PRESET_NOT_FOUND: 120020,
  PROD_REDIS_REQUIRED: 120021,
  PROD_STORAGE_MODE_INVALID: 120022,
  REPORT_LINE_DEPTH_EXCEEDED: 120023,
  TASK_OPERATOR_NOT_MATCH: 120024,
  UPLOAD_SESSION_UNAVAILABLE: 120025,
  BATCH_APPROVE_REQUIRED_FIELD_MISSING: 120026,
  BATCH_APPROVE_LIMIT_EXCEEDED: 120027,
  APPROVAL_PHRASE_NOT_FOUND: 120028,
  APPROVAL_PHRASE_LIMIT_EXCEEDED: 120029,
  /** 对齐底座 EmptyAssigneePolicy.FAIL_FAST 空审批人快速失败异常码（ADR-0023） */
  EMPTY_ASSIGNEE_FAIL_FAST: 65018,
} as const;

export const EXT_WORKFLOW_MENU_IDS = [
  '59000',
  '59100',
  '59200',
  '59300',
  '59301',
  '59400',
  '59401',
] as const;

export const EXT_WORKFLOW_PERMS = [
  'ext:workflow:start',
  'ext:workflow:approve',
  'ext:workflow:definition',
  'ext:workflow:publish',
  'ext:workflow:monitor',
  'ext:workflow:intervene',
] as const;

export const EXT_WORKFLOW_TABLES = [
  'ext_wf_process_def',
  'ext_wf_process_def_version',
  'ext_wf_instance',
  'ext_wf_execution_token',
  'ext_wf_task',
  'ext_wf_task_history',
  'ext_wf_cc_record',
  'ext_wf_attachment',
  'ext_wf_approval_phrase',
] as const;

export const EXT_WORKFLOW_PRESET_KEYS = {
  LEAVE_APPLY: 'preset_leave_apply',
  EXPENSE_CLAIM: 'preset_expense_claim',
} as const;

export const EXT_WORKFLOW_SERVICE_HANDLER_KEY = 'workflow_amount_risk_tag' as const;

export const CANONICAL_WIDGET_TYPES = new Set<string>([
  'input',
  'textarea',
  'input-number',
  'select',
  'radio',
  'checkbox',
  'switch',
  'date-picker',
  'date-range',
  'time-picker',
  'dict-select',
  'user-picker',
  'dept-picker',
  'file-upload',
  'grid',
  'card',
  'subform',
]);

export interface WorkflowPoint {
  x: number;
  y: number;
}

export interface WorkflowEdgeLike {
  edgeId: string;
  edgeName?: string;
  sourceNodeId: string;
  targetNodeId: string;
  priority?: number;
  defaultEdge?: boolean;
  conditionGroup?: Record<string, unknown>;
  spelExpression?: string;
  properties?: Record<string, unknown>;
}

export interface WorkflowNodeLike {
  nodeId: string;
  nodeName: string;
  nodeType:
    | 'START'
    | 'USER_TASK'
    | 'SERVICE_TASK'
    | 'EXCLUSIVE_GATEWAY'
    | 'PARALLEL_GATEWAY'
    | 'CC_TASK'
    | 'END';
  signType?: 'SINGLE' | 'AND_SIGN' | 'OR_SIGN';
  andSignConfig?: Record<string, unknown>;
  assigneeConfig?: Record<string, unknown>;
  emptyAssigneePolicy?: 'FAIL_FAST' | 'AUTO_PASS' | 'AUTO_REJECT' | 'FALLBACK_ASSIGNEE';
  fallbackAssigneeIds?: string[];
  gatewayRole?: 'FORK' | 'JOIN';
  handlerKey?: string;
  endStatus?: string;
  properties?: Record<string, unknown>;
}

export interface WorkflowGraphLike {
  nodes: WorkflowNodeLike[];
  edges: WorkflowEdgeLike[];
}

export interface WorkflowDefinitionPayload {
  processKey: string;
  name: string;
  category: string;
  graph: WorkflowGraphLike;
  formSchema: {
    version: string;
    widgets: Array<Record<string, unknown>>;
    dynamicRules?: Array<Record<string, unknown>>;
    formConfig?: Record<string, unknown>;
  };
  fieldPermissions: Record<string, Record<string, 'EDITABLE' | 'READONLY' | 'REQUIRED' | 'HIDDEN'>>;
  policy?: Record<string, unknown>;
}

const SNOWFLAKE_STRING_RE = /^\d+$/;

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * 断言对象上的全部雪花主外键字段严格以纯数字 `string` 序列化（防止 JS number 精度丢失）。
 *
 * @param record       待核验对象
 * @param fields       需核验的字段名集合
 * @param contextLabel 报错定位上下文
 */
export function assertSnowflakeStringIds(
  record: unknown,
  fields: readonly string[],
  contextLabel: string,
): void {
  if (!isPlainRecord(record)) {
    throw new Error(`${contextLabel} 预期为对象，实际收到 ${typeof record}`);
  }
  for (const field of fields) {
    if (!(field in record) || record[field] === null || record[field] === undefined) {
      continue;
    }
    const val = record[field];
    if (typeof val !== 'string' || !SNOWFLAKE_STRING_RE.test(val)) {
      throw new Error(
        `${contextLabel}.${field} 必须为纯数字字符串（杜绝 19 位雪花精度丢失），实际类型=${typeof val} 值=${String(val)}`,
      );
    }
  }
}

/**
 * 校验读侧 `formData` 已彻底剥离当前视角下的 `HIDDEN` 字段（支持顶层键与 `subformKey.childKey` 二级列）。
 *
 * @param formData     读侧返回的表单数据
 * @param hiddenKeys   期望被剥离的字段路径列表（如 `['secretNote', 'items.internalCost']`）
 * @param contextLabel 报错定位上下文
 */
export function assertHiddenFieldStripped(
  formData: unknown,
  hiddenKeys: readonly string[],
  contextLabel: string,
): void {
  if (!isPlainRecord(formData)) {
    if (hiddenKeys.length === 0) {
      return;
    }
    return;
  }
  for (const rawKey of hiddenKeys) {
    const key = rawKey.trim();
    if (!key) {
      continue;
    }
    if (!key.includes('.')) {
      if (Object.hasOwn(formData, key) && formData[key] !== undefined) {
        throw new Error(`${contextLabel} 泄漏了 HIDDEN 顶层字段: "${key}"`);
      }
      continue;
    }
    const [parentKey, childKey] = key.split('.', 2);
    if (!parentKey || !childKey) {
      continue;
    }
    const rows = formData[parentKey];
    if (!Array.isArray(rows)) {
      continue;
    }
    for (let idx = 0; idx < rows.length; idx += 1) {
      const row = rows[idx];
      if (isPlainRecord(row) && Object.hasOwn(row, childKey) && row[childKey] !== undefined) {
        throw new Error(`${contextLabel} 泄漏了 HIDDEN 子表列: "${parentKey}[${idx}].${childKey}"`);
      }
    }
  }
}

function collectWidgetTypes(widgets: unknown, found: string[]): void {
  if (!Array.isArray(widgets)) {
    return;
  }
  for (const item of widgets) {
    if (!isPlainRecord(item)) {
      continue;
    }
    const widgetType = String(item.type ?? '');
    if (widgetType) {
      found.push(widgetType);
    }
    if (Array.isArray(item.children)) {
      collectWidgetTypes(item.children, found);
    }
  }
}

/**
 * 校验只读预设模板具备完整画布坐标、折线锚点、14+3 规范控件白名单及零脚本注入。
 *
 * @param preset 预设模板对象
 */
export function assertWorkflowPresetValid(preset: {
  presetKey?: string;
  graph?: WorkflowGraphLike;
  formSchema?: Record<string, unknown>;
}): void {
  const label = `预设模板(${String(preset.presetKey ?? 'unknown')})`;
  const nodes = preset.graph?.nodes ?? [];
  const edges = preset.graph?.edges ?? [];
  if (nodes.length < 2) {
    throw new Error(`${label} 节点数量异常，至少应包含 START 与 END`);
  }
  for (const node of nodes) {
    const props = node.properties ?? {};
    if (typeof props.x !== 'number' || typeof props.y !== 'number') {
      throw new Error(`${label} 节点 ${node.nodeId} 缺失画布坐标 properties.{x,y}`);
    }
  }
  for (const edge of edges) {
    const props = edge.properties ?? {};
    const points = props.pointsList;
    if (!Array.isArray(points) || points.length < 2) {
      throw new Error(`${label} 连线 ${edge.edgeId} 缺失有效 properties.pointsList`);
    }
  }
  const foundTypes: string[] = [];
  collectWidgetTypes(preset.formSchema?.widgets, foundTypes);
  for (const widgetType of foundTypes) {
    if (!CANONICAL_WIDGET_TYPES.has(widgetType)) {
      throw new Error(`${label} 包含非白名单控件类型: "${widgetType}"`);
    }
  }
  const serialized = JSON.stringify(preset.formSchema ?? {});
  if (/\b(?:eval|Function)\s*\(|<script\b/i.test(serialized)) {
    throw new Error(`${label} formSchema 检测到禁止的脚本特征`);
  }
}

/**
 * 校验流程草稿保存或发布往返前后，节点坐标尺寸与边折线 `pointsList` 几何信息完整保真。
 *
 * @param beforeGraph  保存前流程图
 * @param afterGraph   回读流程图
 * @param contextLabel 报错定位上下文
 */
export function assertWorkflowGraphGeometryPreserved(
  beforeGraph: WorkflowGraphLike,
  afterGraph: WorkflowGraphLike,
  contextLabel: string,
): void {
  const afterNodes = new Map(afterGraph.nodes.map((node) => [node.nodeId, node]));
  for (const node of beforeGraph.nodes) {
    const match = afterNodes.get(node.nodeId);
    if (!match) {
      throw new Error(`${contextLabel} 丢失节点 ${node.nodeId}`);
    }
    const bx = node.properties?.x;
    const by = node.properties?.y;
    const ax = match.properties?.x;
    const ay = match.properties?.y;
    if (bx !== ax || by !== ay) {
      throw new Error(
        `${contextLabel} 节点 ${node.nodeId} 坐标漂移: (${String(bx)},${String(by)}) -> (${String(ax)},${String(ay)})`,
      );
    }
  }
  const afterEdges = new Map(afterGraph.edges.map((edge) => [edge.edgeId, edge]));
  for (const edge of beforeGraph.edges) {
    const match = afterEdges.get(edge.edgeId);
    if (!match) {
      throw new Error(`${contextLabel} 丢失连线 ${edge.edgeId}`);
    }
    const beforePts = edge.properties?.pointsList;
    const afterPts = match.properties?.pointsList;
    if (JSON.stringify(beforePts) !== JSON.stringify(afterPts)) {
      throw new Error(`${contextLabel} 连线 ${edge.edgeId} pointsList 折线锚点未完整保留`);
    }
  }
}

/**
 * 校验 `ext=off` 纯内核态下工作流端点被拒止（`404`/`120001`，或网关匿名场景允许 `401`/`403`）。
 *
 * @param probe              实际响应快照
 * @param allowAnonymous401  是否允许匿名路径返回 `401`/`403`
 * @param contextLabel       报错定位上下文
 */
export function assertWorkflowExtOffRejected(
  probe: { status: number; code?: number; msg?: string },
  allowAnonymous401: boolean,
  contextLabel: string,
): void {
  const accepted =
    probe.status === 404 ||
    probe.code === 404 ||
    probe.code === EXT_WORKFLOW_CODES.WORKFLOW_NOT_ENABLED ||
    (allowAnonymous401 &&
      (probe.status === 401 || probe.code === 401 || probe.status === 403 || probe.code === 403));
  if (!accepted) {
    throw new Error(
      `${contextLabel} 在 ext=off 下预期 404/120001${allowAnonymous401 ? '/401/403' : ''}，实际 status=${probe.status} code=${String(probe.code)} msg=${String(probe.msg)}`,
    );
  }
}

/**
 * 构建覆盖全部 7 组全栈 E2E 场景的费用报销并行 Fork-Join 定义（含 `SERVICE_TASK` 风控打标、
 * 排他分支、财务 `AND_SIGN(COUNT=2)` 短路、法务 `OR_SIGN`、自选候选范围、`subform` + 附件及 `HIDDEN`/`READONLY` 矩阵）。
 */
export function buildExpenseForkJoinDefinition(params: {
  processKey: string;
  name: string;
  starterRoleId?: string;
  financeUserIds: readonly string[];
  legalUserIds: readonly string[];
  normalApproverCandidateIds: readonly string[];
}): WorkflowDefinitionPayload {
  return {
    processKey: params.processKey,
    name: params.name,
    category: 'FINANCE',
    policy: {
      fieldPermissionMode: 'REJECT',
      withdrawPolicy: 'BEFORE_FIRST_APPROVAL',
      preventDuplicateActiveBusinessKey: false,
    },
    formSchema: {
      version: '1.0',
      widgets: [
        {
          id: 'w_title',
          type: 'input',
          modelKey: 'reason',
          label: '报销事由',
          props: { maxLength: 100 },
        },
        {
          id: 'w_amount',
          type: 'input-number',
          modelKey: 'amount',
          label: '报销总金额',
          props: { min: 0, precision: 2 },
        },
        {
          id: 'w_readonly_code',
          type: 'input',
          modelKey: 'budgetCode',
          label: '预算编码',
          defaultValue: 'BUD-2026-INIT',
          props: {},
        },
        {
          id: 'w_secret_note',
          type: 'textarea',
          modelKey: 'secretNote',
          label: '内部风控备注',
          props: {},
        },
        {
          id: 'w_receipt',
          type: 'file-upload',
          modelKey: 'receiptFiles',
          label: '发票附件',
          props: { multiple: true },
        },
        {
          id: 'w_secret_file',
          type: 'file-upload',
          modelKey: 'secretFiles',
          label: '内审密件',
          props: { multiple: false },
        },
        {
          id: 'w_items',
          type: 'subform',
          modelKey: 'items',
          label: '报销明细',
          props: {},
          children: [
            {
              id: 'w_item_desc',
              type: 'input',
              modelKey: 'desc',
              label: '摘要',
              props: {},
            },
            {
              id: 'w_item_amount',
              type: 'input-number',
              modelKey: 'lineAmount',
              label: '明细金额',
              props: { min: 0 },
            },
            {
              id: 'w_item_internal',
              type: 'input-number',
              modelKey: 'internalCost',
              label: '内部核算成本',
              props: { min: 0 },
            },
          ],
        },
      ],
    },
    fieldPermissions: {
      start: {
        reason: 'REQUIRED',
        amount: 'REQUIRED',
        budgetCode: 'READONLY',
        secretNote: 'EDITABLE',
        receiptFiles: 'EDITABLE',
        secretFiles: 'EDITABLE',
        items: 'EDITABLE',
        'items.internalCost': 'EDITABLE',
      },
      finance_sign: {
        reason: 'READONLY',
        amount: 'READONLY',
        budgetCode: 'READONLY',
        secretNote: 'HIDDEN',
        receiptFiles: 'READONLY',
        secretFiles: 'HIDDEN',
        items: 'READONLY',
        'items.internalCost': 'HIDDEN',
      },
      legal_sign: {
        reason: 'READONLY',
        amount: 'READONLY',
        budgetCode: 'READONLY',
        secretNote: 'READONLY',
        receiptFiles: 'READONLY',
        secretFiles: 'READONLY',
        items: 'READONLY',
        'items.internalCost': 'READONLY',
      },
      dept_normal: {
        reason: 'READONLY',
        amount: 'READONLY',
        budgetCode: 'READONLY',
        secretNote: 'HIDDEN',
        receiptFiles: 'READONLY',
        secretFiles: 'HIDDEN',
        items: 'READONLY',
        'items.internalCost': 'HIDDEN',
      },
    },
    graph: {
      nodes: [
        {
          nodeId: 'start',
          nodeName: '发起报销',
          nodeType: 'START',
          properties: {
            x: 100,
            y: 260,
            width: 120,
            height: 60,
            ...(params.starterRoleId
              ? { starterScope: { roleIds: [params.starterRoleId] } }
              : {}),
          },
        },
        {
          nodeId: 'risk_tag',
          nodeName: '金额风控打标',
          nodeType: 'SERVICE_TASK',
          handlerKey: EXT_WORKFLOW_SERVICE_HANDLER_KEY,
          properties: {
            x: 280,
            y: 260,
            width: 150,
            height: 64,
            handlerParams: { amountField: 'amount', threshold: 5000 },
          },
        },
        {
          nodeId: 'risk_gateway',
          nodeName: '风险等级分流',
          nodeType: 'EXCLUSIVE_GATEWAY',
          properties: { x: 470, y: 260, width: 64, height: 64 },
        },
        {
          nodeId: 'fork_review',
          nodeName: '并行会签分叉',
          nodeType: 'PARALLEL_GATEWAY',
          gatewayRole: 'FORK',
          properties: { x: 620, y: 180, width: 64, height: 64 },
        },
        {
          nodeId: 'finance_sign',
          nodeName: '财务会签(2票短路)',
          nodeType: 'USER_TASK',
          signType: 'AND_SIGN',
          andSignConfig: {
            thresholdType: 'COUNT',
            thresholdValue: 2,
            rejectPolicy: 'IMPOSSIBLE_TO_PASS',
          },
          assigneeConfig: {
            type: 'USERS',
            values: [...params.financeUserIds],
          },
          emptyAssigneePolicy: 'FAIL_FAST',
          properties: {
            x: 820,
            y: 110,
            width: 170,
            height: 68,
            actions: {
              allowReject: true,
              allowReturn: true,
              returnScope: 'START',
              allowTransfer: true,
              allowCc: true,
            },
          },
        },
        {
          nodeId: 'legal_sign',
          nodeName: '法务或签',
          nodeType: 'USER_TASK',
          signType: 'OR_SIGN',
          assigneeConfig: {
            type: 'USERS',
            values: [...params.legalUserIds],
          },
          emptyAssigneePolicy: 'FAIL_FAST',
          properties: {
            x: 820,
            y: 250,
            width: 170,
            height: 68,
            actions: {
              allowReject: true,
              allowReturn: true,
              returnScope: 'START',
              allowTransfer: true,
              allowCc: true,
            },
          },
        },
        {
          nodeId: 'join_review',
          nodeName: '并行汇聚',
          nodeType: 'PARALLEL_GATEWAY',
          gatewayRole: 'JOIN',
          properties: { x: 1050, y: 180, width: 64, height: 64 },
        },
        {
          nodeId: 'dept_normal',
          nodeName: '常规审批(发起人自选)',
          nodeType: 'USER_TASK',
          signType: 'SINGLE',
          assigneeConfig: {
            type: 'STARTER_SELECT',
            params: {
              candidateType: 'USER',
              candidateIds: [...params.normalApproverCandidateIds],
              multiple: false,
            },
          },
          emptyAssigneePolicy: 'FAIL_FAST',
          properties: {
            x: 780,
            y: 380,
            width: 180,
            height: 68,
            actions: {
              allowReject: true,
              allowReturn: true,
              returnScope: 'START',
              allowTransfer: true,
              allowCc: true,
            },
          },
        },
        {
          nodeId: 'end_approved',
          nodeName: '审批通过',
          nodeType: 'END',
          endStatus: 'APPROVED',
          properties: { x: 1220, y: 260, width: 120, height: 60 },
        },
      ],
      edges: [
        {
          edgeId: 'e_start_risk',
          sourceNodeId: 'start',
          targetNodeId: 'risk_tag',
          properties: {
            pointsList: [
              { x: 160, y: 260 },
              { x: 205, y: 260 },
            ],
          },
        },
        {
          edgeId: 'e_risk_gw',
          sourceNodeId: 'risk_tag',
          targetNodeId: 'risk_gateway',
          properties: {
            pointsList: [
              { x: 355, y: 260 },
              { x: 438, y: 260 },
            ],
          },
        },
        {
          edgeId: 'e_gw_high',
          edgeName: '高风险',
          sourceNodeId: 'risk_gateway',
          targetNodeId: 'fork_review',
          priority: 1,
          conditionGroup: {
            logic: 'AND',
            rules: [{ fieldPath: 'riskLevel', operator: 'EQ', value: 'HIGH' }],
          },
          properties: {
            pointsList: [
              { x: 502, y: 260 },
              { x: 550, y: 180 },
              { x: 588, y: 180 },
            ],
          },
        },
        {
          edgeId: 'e_gw_normal',
          edgeName: '常规',
          sourceNodeId: 'risk_gateway',
          targetNodeId: 'dept_normal',
          priority: 99,
          defaultEdge: true,
          properties: {
            pointsList: [
              { x: 502, y: 260 },
              { x: 550, y: 380 },
              { x: 690, y: 380 },
            ],
          },
        },
        {
          edgeId: 'e_fork_fin',
          sourceNodeId: 'fork_review',
          targetNodeId: 'finance_sign',
          properties: {
            pointsList: [
              { x: 652, y: 180 },
              { x: 735, y: 110 },
            ],
          },
        },
        {
          edgeId: 'e_fork_legal',
          sourceNodeId: 'fork_review',
          targetNodeId: 'legal_sign',
          properties: {
            pointsList: [
              { x: 652, y: 180 },
              { x: 735, y: 250 },
            ],
          },
        },
        {
          edgeId: 'e_fin_join',
          sourceNodeId: 'finance_sign',
          targetNodeId: 'join_review',
          properties: {
            pointsList: [
              { x: 905, y: 110 },
              { x: 1018, y: 180 },
            ],
          },
        },
        {
          edgeId: 'e_legal_join',
          sourceNodeId: 'legal_sign',
          targetNodeId: 'join_review',
          properties: {
            pointsList: [
              { x: 905, y: 250 },
              { x: 1018, y: 180 },
            ],
          },
        },
        {
          edgeId: 'e_join_end',
          sourceNodeId: 'join_review',
          targetNodeId: 'end_approved',
          properties: {
            pointsList: [
              { x: 1082, y: 180 },
              { x: 1160, y: 260 },
            ],
          },
        },
        {
          edgeId: 'e_normal_end',
          sourceNodeId: 'dept_normal',
          targetNodeId: 'end_approved',
          properties: {
            pointsList: [
              { x: 870, y: 380 },
              { x: 1160, y: 260 },
            ],
          },
        },
      ],
    },
  };
}

/**
 * 构建 `DEPT_LEADER`（本人自动上溯 + 缺人 `FAIL_FAST` 回滚）定义。
 */
export function buildDeptLeaderFailFastDefinition(params: {
  processKey: string;
  name: string;
}): WorkflowDefinitionPayload {
  return {
    processKey: params.processKey,
    name: params.name,
    category: 'HR',
    policy: {
      fieldPermissionMode: 'REJECT',
      withdrawPolicy: 'ANYTIME_RUNNING',
    },
    formSchema: {
      version: '1.0',
      widgets: [
        {
          id: 'w_leave_days',
          type: 'input-number',
          modelKey: 'days',
          label: '请假天数',
          props: { min: 1 },
        },
      ],
    },
    fieldPermissions: {
      start: { days: 'REQUIRED' },
      dept_leader_approve: { days: 'READONLY' },
    },
    graph: {
      nodes: [
        {
          nodeId: 'start',
          nodeName: '发起申请',
          nodeType: 'START',
          properties: { x: 120, y: 180, width: 120, height: 60 },
        },
        {
          nodeId: 'dept_leader_approve',
          nodeName: '部门负责人审批',
          nodeType: 'USER_TASK',
          signType: 'SINGLE',
          assigneeConfig: {
            type: 'DEPT_LEADER',
            level: 1,
            params: { skipSelf: true, skipEmptyUpward: false },
          },
          emptyAssigneePolicy: 'FAIL_FAST',
          properties: { x: 360, y: 180, width: 160, height: 64 },
        },
        {
          nodeId: 'end_ok',
          nodeName: '结束',
          nodeType: 'END',
          endStatus: 'APPROVED',
          properties: { x: 600, y: 180, width: 120, height: 60 },
        },
      ],
      edges: [
        {
          edgeId: 'e_s_l',
          sourceNodeId: 'start',
          targetNodeId: 'dept_leader_approve',
          properties: {
            pointsList: [
              { x: 180, y: 180 },
              { x: 280, y: 180 },
            ],
          },
        },
        {
          edgeId: 'e_l_e',
          sourceNodeId: 'dept_leader_approve',
          targetNodeId: 'end_ok',
          properties: {
            pointsList: [
              { x: 440, y: 180 },
              { x: 540, y: 180 },
            ],
          },
        },
      ],
    },
  };
}

/**
 * 构建 4 组负向流程定义载荷，验证发布强校验与干跑拦截（超上限 / 非白名单控件 / 禁用 SpEL / 未注册处理器）。
 */
export function buildInvalidWorkflowPayloads(): {
  tooManyNodes: WorkflowDefinitionPayload;
  forbiddenWidget: WorkflowDefinitionPayload;
  spelExpression: WorkflowDefinitionPayload;
  unknownServiceHandler: WorkflowDefinitionPayload;
} {
  const baseStartEnd = {
    nodes: [
      { nodeId: 'start', nodeName: '发起', nodeType: 'START' as const, properties: { x: 100, y: 100 } },
      { nodeId: 'end', nodeName: '结束', nodeType: 'END' as const, properties: { x: 400, y: 100 } },
    ],
    edges: [
      {
        edgeId: 'e1',
        sourceNodeId: 'start',
        targetNodeId: 'end',
        properties: { pointsList: [{ x: 140, y: 100 }, { x: 360, y: 100 }] },
      },
    ],
  };

  const overLimitNodes: WorkflowNodeLike[] = [
    { nodeId: 'start', nodeName: '发起', nodeType: 'START', properties: { x: 0, y: 0 } },
  ];
  const overLimitEdges: WorkflowEdgeLike[] = [];
  for (let i = 1; i <= 105; i += 1) {
    const id = `n_${i}`;
    overLimitNodes.push({
      nodeId: id,
      nodeName: `节点${i}`,
      nodeType: 'SERVICE_TASK',
      handlerKey: EXT_WORKFLOW_SERVICE_HANDLER_KEY,
      properties: { x: i * 10, y: 0 },
    });
    const prev = i === 1 ? 'start' : `n_${i - 1}`;
    overLimitEdges.push({
      edgeId: `e_${i}`,
      sourceNodeId: prev,
      targetNodeId: id,
      properties: { pointsList: [{ x: (i - 1) * 10, y: 0 }, { x: i * 10, y: 0 }] },
    });
  }
  overLimitNodes.push({ nodeId: 'end', nodeName: '结束', nodeType: 'END', properties: { x: 1100, y: 0 } });
  overLimitEdges.push({
    edgeId: 'e_end',
    sourceNodeId: 'n_105',
    targetNodeId: 'end',
    properties: { pointsList: [{ x: 1050, y: 0 }, { x: 1100, y: 0 }] },
  });

  return {
    tooManyNodes: {
      processKey: 'e2e_invalid_nodes',
      name: '超上限流程',
      category: 'GENERAL',
      graph: { nodes: overLimitNodes, edges: overLimitEdges },
      formSchema: { version: '1.0', widgets: [] },
      fieldPermissions: {},
    },
    forbiddenWidget: {
      processKey: 'e2e_invalid_widget',
      name: '非白名单控件流程',
      category: 'GENERAL',
      graph: baseStartEnd,
      formSchema: {
        version: '1.0',
        widgets: [{ id: 'bad_w', type: 'rich-text', modelKey: 'htmlBody', label: '富文本', props: {} }],
      },
      fieldPermissions: {},
    },
    spelExpression: {
      processKey: 'e2e_invalid_spel',
      name: '禁用SpEL流程',
      category: 'GENERAL',
      graph: {
        nodes: baseStartEnd.nodes,
        edges: [
          {
            edgeId: 'e_spel',
            sourceNodeId: 'start',
            targetNodeId: 'end',
            spelExpression: '#amount > 100',
            properties: { pointsList: [{ x: 140, y: 100 }, { x: 360, y: 100 }] },
          },
        ],
      },
      formSchema: { version: '1.0', widgets: [] },
      fieldPermissions: {},
    },
    unknownServiceHandler: {
      processKey: 'e2e_invalid_handler',
      name: '未注册处理器流程',
      category: 'GENERAL',
      graph: {
        nodes: [
          { nodeId: 'start', nodeName: '发起', nodeType: 'START', properties: { x: 100, y: 100 } },
          {
            nodeId: 'svc_bad',
            nodeName: '非法节点',
            nodeType: 'SERVICE_TASK',
            handlerKey: 'unregistered_e2e_handler',
            properties: { x: 250, y: 100 },
          },
          { nodeId: 'end', nodeName: '结束', nodeType: 'END', properties: { x: 400, y: 100 } },
        ],
        edges: [
          {
            edgeId: 'e1',
            sourceNodeId: 'start',
            targetNodeId: 'svc_bad',
            properties: { pointsList: [{ x: 140, y: 100 }, { x: 210, y: 100 }] },
          },
          {
            edgeId: 'e2',
            sourceNodeId: 'svc_bad',
            targetNodeId: 'end',
            properties: { pointsList: [{ x: 290, y: 100 }, { x: 360, y: 100 }] },
          },
        ],
      },
      formSchema: { version: '1.0', widgets: [] },
      fieldPermissions: {},
    },
  };
}
