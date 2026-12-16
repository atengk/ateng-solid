import type { AdminProfileResponse } from '../clients/api-client';
import type {
  CronPreviewVO,
  JobClusterStatusVO,
  JobLogDetailVO,
} from '../clients/ext-job-local-api-client';
import type { ExtCheckableMenuNode } from './extension-off-rules';

/**
 * `ext-job-local` 平台轻量定时任务与执行日志扩展全栈验收纯领域规则。
 *
 * @author Ateng
 * @since 2026-12-08
 */

export const EXT_JOB_LOCAL_EXTENSION_ID = 'job-local';
export const EXT_JOB_LOCAL_MENU_IDS = [
  '53000',
  '53001',
  '53002',
  '53003',
  '53004',
  '53005',
  '53006',
] as const;
export const DEMO_ECHO_HANDLER_CODE = 'solidDemoEchoHandler';
export const BUILTIN_CLEANUP_JOB_NAME = 'extJobLocalLogCleanupJob';
export const RESERVED_JOB_PARAM_KEYS = ['traceId', 'userId', 'tenantId'] as const;

export const EXT_JOB_LOCAL_CODES = {
  JOB_NOT_FOUND: 114001,
  JOB_NAME_EXISTS: 114002,
  JOB_HANDLER_NOT_FOUND: 114003,
  JOB_TRIGGER_INVALID: 114004,
  JOB_PARAMS_INVALID: 114005,
  JOB_STATIC_DELETE_FORBIDDEN: 114006,
  JOB_STATIC_FIELD_READONLY: 114007,
  JOB_RUNTIME_UNAVAILABLE: 114008,
  JOB_TRIGGER_QUEUE_FULL: 114009,
  JOB_TARGET_TENANT_INVALID: 114010,
  JOB_LOG_NOT_FOUND: 114011,
  JOB_NAME_IMMUTABLE: 114012,
} as const;

export interface JobLocalProbeResult {
  status: number;
  code?: number | string;
  msg?: string;
}

export interface AntiSpoofingExpectation {
  expectedTenantId: string;
  expectedUserId: string;
  expectedMessage: string;
  forgedTraceId?: string;
  requiredParamKeys?: readonly string[];
}

export interface ExtJobDbRow extends Record<string, unknown> {
  id: string | number;
  job_name: string;
  job_source: string;
  handler_code: string | null;
  zone?: string | null;
  cluster_lock_auto_renew?: number | string | null;
  status: string;
  last_fire_time: unknown;
  last_finish_time: unknown;
  last_duration_ms: number | string | null;
  last_status: string | null;
  last_trace_id: string | null;
  last_result_msg?: string | null;
  deleted?: number | string;
}

export interface ExtJobLogDbRow extends Record<string, unknown> {
  id: string | number;
  job_name: string;
  trace_id: string;
  node_id?: string | null;
  execution_tenant_id?: string | null;
  trigger_type: string;
  fire_time: unknown;
  finish_time: unknown;
  duration_ms: number | string | null;
  status: string;
  result_msg?: string | null;
  error_message?: string | null;
  error_stack?: string | null;
  logs_text?: string | null;
}

function normalizeExtensions(raw: readonly string[] | undefined): string[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  return raw.map((item) => item.trim().toLowerCase()).filter(Boolean);
}

function isJobLocalMenuNode(node: ExtCheckableMenuNode): boolean {
  const idVal = typeof node.id === 'string' ? node.id.trim() : '';
  const pathVal = typeof node.path === 'string' ? node.path.trim().toLowerCase() : '';
  const compVal = typeof node.component === 'string' ? node.component.trim().toLowerCase() : '';
  const permsVal = typeof node.perms === 'string' ? node.perms.trim().toLowerCase() : '';
  return (
    (EXT_JOB_LOCAL_MENU_IDS as readonly string[]).includes(idVal) ||
    pathVal === '/ext/job-local' ||
    pathVal === 'ext/job-local' ||
    pathVal.startsWith('/ext/job-local/') ||
    compVal.startsWith('ext/job-local/') ||
    permsVal.startsWith('ext:job-local:')
  );
}

function collectExtJobLocalNodes(
  nodes: readonly ExtCheckableMenuNode[],
  matched: ExtCheckableMenuNode[] = [],
): ExtCheckableMenuNode[] {
  for (const node of nodes) {
    if (isJobLocalMenuNode(node)) {
      matched.push(node);
    }
    if (Array.isArray(node.children) && node.children.length > 0) {
      collectExtJobLocalNodes(node.children, matched);
    }
  }
  return matched;
}

function parseParamKeysFromLogs(fullLogText: string, contextLabel: string): string[] {
  const matched = fullLogText.match(/paramKeys=\[([^\]]*)\]/);
  if (!matched) {
    throw new Error(`${contextLabel} 日志中缺少 paramKeys=[...] 上下文审计输出`);
  }
  const inner = (matched[1] ?? '').trim();
  if (!inner) {
    return [];
  }
  return inner
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

/**
 * 断言 `GET /admin/auth/info` 的 `enabledExtensions` 包含 `'job-local'`。
 *
 * @param profile      用户身份摘要对象
 * @param contextLabel 报错上下文标识
 */
export function assertAdminProfileExtJobLocalOn(
  profile: Pick<AdminProfileResponse, 'enabledExtensions'>,
  contextLabel: string,
): void {
  const extensions = normalizeExtensions(profile.enabledExtensions);
  if (!extensions.includes(EXT_JOB_LOCAL_EXTENSION_ID)) {
    throw new Error(
      `${contextLabel} 期望 enabledExtensions 包含 "${EXT_JOB_LOCAL_EXTENSION_ID}"，实际为: ${JSON.stringify(extensions)}`,
    );
  }
}

/**
 * 断言 `GET /admin/auth/info` 的 `enabledExtensions` 不包含 `'job-local'`。
 *
 * @param profile      用户身份摘要对象
 * @param contextLabel 报错上下文标识
 */
export function assertAdminProfileExcludesJobLocal(
  profile: Pick<AdminProfileResponse, 'enabledExtensions'>,
  contextLabel: string,
): void {
  const extensions = normalizeExtensions(profile.enabledExtensions);
  if (extensions.includes(EXT_JOB_LOCAL_EXTENSION_ID)) {
    throw new Error(
      `${contextLabel} 意外暴露了扩展 "${EXT_JOB_LOCAL_EXTENSION_ID}": ${JSON.stringify(extensions)}`,
    );
  }
}

/**
 * 断言路由树中包含 `53000 定时任务`（`/ext/job-local`）菜单节点。
 *
 * @param nodes        动态路由树根节点列表
 * @param contextLabel 报错上下文标识
 */
export function assertMenuTreeHasExtJobLocal(
  nodes: readonly ExtCheckableMenuNode[],
  contextLabel: string,
): void {
  const matched = collectExtJobLocalNodes(nodes);
  const hasPageRoute = matched.some((node) => {
    const idVal = typeof node.id === 'string' ? node.id.trim() : '';
    const pathVal = typeof node.path === 'string' ? node.path.trim().toLowerCase() : '';
    const compVal = typeof node.component === 'string' ? node.component.trim().toLowerCase() : '';
    return (
      idVal === '53000' ||
      pathVal === '/ext/job-local' ||
      pathVal === 'ext/job-local' ||
      compVal === 'ext/job-local/index'
    );
  });
  if (!hasPageRoute) {
    throw new Error(`${contextLabel} 缺少 ext-job-local 页面路由节点 (/ext/job-local)`);
  }
}

/**
 * 断言路由/菜单树中完全不包含 `ext-job-local` 菜单节点（`53000~53006`、`ext/job-local` 或 `ext:job-local:`）。
 *
 * @param nodes        路由或菜单树根节点列表
 * @param contextLabel 报错上下文标识
 */
export function assertMenuTreeExcludesExtJobLocal(
  nodes: readonly ExtCheckableMenuNode[],
  contextLabel: string,
): void {
  const matched = collectExtJobLocalNodes(nodes);
  if (matched.length > 0) {
    const labels = matched.map((node) => node.title ?? node.path ?? node.perms ?? node.id);
    throw new Error(`${contextLabel} 意外暴露了平台专属定时任务菜单节点: ${JSON.stringify(labels)}`);
  }
}

/**
 * 断言 `ext=off` 纯内核态访问 `/admin/ext/job-local/**` 稳定返回 `404`。
 *
 * @param probe        原始 HTTP / 信封探测结果
 * @param contextLabel 报错上下文标识
 */
export function assertJobLocalEndpointNotFoundExtOff(
  probe: JobLocalProbeResult,
  contextLabel: string,
): void {
  const numericCode = probe.code !== undefined ? Number(probe.code) : undefined;
  const isNotFound = probe.status === 404 || numericCode === 404;
  if (!isNotFound) {
    throw new Error(
      `${contextLabel} 在 ext=off 模式下期望返回 404，实际 HTTP=${probe.status}, code=${String(probe.code)}, msg=${String(probe.msg)}`,
    );
  }
}

/**
 * 断言非平台租户管理员越权访问 `/admin/ext/job-local/**` 被拒绝返回 `403`。
 *
 * @param probe        原始 HTTP / 信封探测结果
 * @param contextLabel 报错上下文标识
 */
export function assertJobLocalForbidden(
  probe: JobLocalProbeResult,
  contextLabel: string,
): void {
  const numericCode = probe.code !== undefined ? Number(probe.code) : undefined;
  const isForbidden = probe.status === 403 || numericCode === 403;
  if (!isForbidden) {
    throw new Error(
      `${contextLabel} 期望无权/跨租户访问返回 403，实际 HTTP=${probe.status}, code=${String(probe.code)}, msg=${String(probe.msg)}`,
    );
  }
}

/**
 * 校验后端 `cron-preview` 返回指定数量、非空且时间严格递增的未来触发时刻列表；可选校验目标时区回显。
 *
 * @param preview       Cron 预演返回值
 * @param expectedCount 预期返回条数（如 `5`）
 * @param contextLabel  报错上下文标识
 * @param expectedZone  可选预期生效 IANA 时区 ID
 */
export function assertCronPreviewValid(
  preview: Pick<CronPreviewVO, 'valid' | 'nextExecutionTimes' | 'zone'>,
  expectedCount: number,
  contextLabel: string,
  expectedZone?: string,
): void {
  if (!preview.valid) {
    throw new Error(`${contextLabel} 返回 valid=false，预期为合法 Cron 表达式`);
  }
  if (expectedZone?.trim() && preview.zone !== expectedZone.trim()) {
    throw new Error(
      `${contextLabel} 期望返回 zone="${expectedZone.trim()}"，实际为 "${String(preview.zone)}"`,
    );
  }
  const times = preview.nextExecutionTimes ?? [];
  if (times.length !== expectedCount) {
    throw new Error(
      `${contextLabel} 期望返回 ${expectedCount} 条触发时间，实际为 ${times.length} 条`,
    );
  }
  let previousMs = -Infinity;
  for (const item of times) {
    if (typeof item !== 'string' || !item.trim()) {
      throw new Error(`${contextLabel} 存在空白触发时间项: ${JSON.stringify(times)}`);
    }
    const normalized = item.trim().replace(' ', 'T');
    const parsedMs = Date.parse(normalized);
    if (!Number.isFinite(parsedMs)) {
      throw new Error(`${contextLabel} 触发时间格式无法解析: "${item}"`);
    }
    if (parsedMs <= previousMs) {
      throw new Error(`${contextLabel} 触发时间未按严格递增顺序返回: ${JSON.stringify(times)}`);
    }
    previousMs = parsedMs;
  }
}

/**
 * 校验 `/cluster-status` 返回的核心运行态字段完整性（节点 ID、默认时区、执行器模式及非负任务计数）。
 *
 * @param status       集群运行状态视图
 * @param contextLabel 报错上下文标识
 */
export function assertClusterRuntimeInfoValid(
  status: Pick<
    JobClusterStatusVO,
    'nodeId' | 'zone' | 'workerMode' | 'activeExecutionCount' | 'registeredJobCount'
  >,
  contextLabel: string,
): void {
  if (!status.nodeId?.trim()) {
    throw new Error(`${contextLabel} 缺少非空 nodeId`);
  }
  if (!status.zone?.trim()) {
    throw new Error(`${contextLabel} 缺少非空默认时区 zone`);
  }
  if (!status.workerMode?.trim()) {
    throw new Error(`${contextLabel} 缺少非空执行器模式 workerMode`);
  }
  const registered = status.registeredJobCount;
  if (registered === undefined || !Number.isFinite(registered) || registered < 0) {
    throw new Error(`${contextLabel} registeredJobCount 非法: ${String(registered)}`);
  }
  const active = status.activeExecutionCount;
  if (active === undefined || !Number.isFinite(active) || active < 0) {
    throw new Error(`${contextLabel} activeExecutionCount 非法: ${String(active)}`);
  }
}

/**
 * 断言 `solidDemoEchoHandler` 正常执行日志详情严格生效了防伪造上下文：
 * `tenantId`、`userId`、去重剥离 `traceId`/`userId`/`tenantId` 保留键以及 `echoMessage` 与 `resultMsg` 回显均准确无误。
 *
 * @param detail       执行日志详情视图
 * @param expected     预期真实租户、操作人、回显消息及待排伪 `traceId`
 * @param contextLabel 报错上下文标识
 */
export function assertDemoEchoAntiSpoofingLog(
  detail: Pick<JobLogDetailVO, 'status' | 'traceId' | 'resultMsg' | 'logs'>,
  expected: AntiSpoofingExpectation,
  contextLabel: string,
): void {
  if (detail.status !== 'SUCCESS') {
    throw new Error(`${contextLabel} 期望日志终态为 SUCCESS，实际为 ${String(detail.status)}`);
  }
  const traceId = (detail.traceId ?? '').trim();
  if (!traceId) {
    throw new Error(`${contextLabel} 执行日志缺少服务端 traceId`);
  }
  if (expected.forgedTraceId && traceId === expected.forgedTraceId) {
    throw new Error(`${contextLabel} 服务端违规采信了外部伪造 traceId: "${traceId}"`);
  }

  const fullText = (detail.logs ?? []).join('\n');
  const expectedTenantMarker = `tenantId=${expected.expectedTenantId}`;
  const expectedUserMarker = `userId=${expected.expectedUserId}`;
  const expectedEchoMarker = `echoMessage=${expected.expectedMessage}`;

  if (!fullText.includes(expectedTenantMarker)) {
    throw new Error(
      `${contextLabel} 执行日志未记录预期 ${expectedTenantMarker}，实际日志:\n${fullText}`,
    );
  }
  if (!fullText.includes(expectedUserMarker)) {
    throw new Error(
      `${contextLabel} 执行日志未记录真实触发操作人 ${expectedUserMarker}，实际日志:\n${fullText}`,
    );
  }
  if (!fullText.includes(expectedEchoMarker)) {
    throw new Error(
      `${contextLabel} 执行日志缺少预期 ${expectedEchoMarker}，实际日志:\n${fullText}`,
    );
  }

  const paramKeys = parseParamKeysFromLogs(fullText, contextLabel);
  for (const reserved of RESERVED_JOB_PARAM_KEYS) {
    if (paramKeys.includes(reserved)) {
      throw new Error(
        `${contextLabel} 参数保留键 "${reserved}" 未被服务端剥离，实际 paramKeys=${JSON.stringify(paramKeys)}`,
      );
    }
  }
  const requiredKeys = expected.requiredParamKeys ?? ['message'];
  for (const requiredKey of requiredKeys) {
    if (!paramKeys.includes(requiredKey)) {
      throw new Error(
        `${contextLabel} paramKeys 缺少业务键 "${requiredKey}"，实际=${JSON.stringify(paramKeys)}`,
      );
    }
  }

  const resultMsg = detail.resultMsg ?? '';
  if (
    !resultMsg.includes(`echo=${expected.expectedMessage}`) ||
    !resultMsg.includes(expectedTenantMarker)
  ) {
    throw new Error(
      `${contextLabel} resultMsg 回显不符合预期，实际 resultMsg="${resultMsg}"`,
    );
  }
}

/**
 * 断言 `solidDemoEchoHandler` 开启非生产 `simulateFailure` 后的 `FAILED` 执行日志详情包含业务错误、异常堆栈与日志轨迹。
 *
 * @param detail                  执行日志详情视图
 * @param expectedMessageFragment 预期异常中包含的标识消息片段
 * @param contextLabel            报错上下文标识
 */
export function assertDemoEchoFailureLog(
  detail: Pick<JobLogDetailVO, 'status' | 'errorMessage' | 'errorStack' | 'logs'>,
  expectedMessageFragment: string,
  contextLabel: string,
): void {
  if (detail.status !== 'FAILED') {
    throw new Error(`${contextLabel} 期望模拟失败终态为 FAILED，实际为 ${String(detail.status)}`);
  }
  const errMsg = detail.errorMessage ?? '';
  if (!errMsg.includes(expectedMessageFragment)) {
    throw new Error(
      `${contextLabel} errorMessage 未包含 "${expectedMessageFragment}"，实际="${errMsg}"`,
    );
  }
  const stack = detail.errorStack ?? '';
  if (!stack.includes('IllegalStateException') || !stack.includes(expectedMessageFragment)) {
    throw new Error(
      `${contextLabel} errorStack 缺少 IllegalStateException 堆栈或标识片段 "${expectedMessageFragment}"`,
    );
  }
  const fullLog = (detail.logs ?? []).join('\n');
  if (!fullLog.includes('simulateFailure=true')) {
    throw new Error(`${contextLabel} 实时执行日志缺少 simulateFailure=true 记录`);
  }
}

/**
 * 校验只读数据库探针读取到的 `ext_job` 集群最近快照字段与最新 `ext_job_log` 流水严格对齐。
 *
 * @param jobRow       `ext_job` 数据库行
 * @param logRow       `ext_job_log` 数据库行
 * @param contextLabel 报错上下文标识
 */
export function assertExtJobSnapshotMatchesLog(
  jobRow: ExtJobDbRow | null | undefined,
  logRow: ExtJobLogDbRow | null | undefined,
  contextLabel: string,
): void {
  if (!jobRow) {
    throw new Error(`${contextLabel} ext_job 台账记录不存在`);
  }
  if (!logRow) {
    throw new Error(`${contextLabel} ext_job_log 执行流水记录不存在`);
  }
  if (jobRow.job_name !== logRow.job_name) {
    throw new Error(
      `${contextLabel} ext_job.job_name (${jobRow.job_name}) 与 ext_job_log.job_name (${logRow.job_name}) 不匹配`,
    );
  }
  if (jobRow.last_status !== logRow.status) {
    throw new Error(
      `${contextLabel} ext_job.last_status (${String(jobRow.last_status)}) 与 ext_job_log.status (${logRow.status}) 不一致`,
    );
  }
  if (jobRow.last_trace_id !== logRow.trace_id) {
    throw new Error(
      `${contextLabel} ext_job.last_trace_id (${String(jobRow.last_trace_id)}) 与 ext_job_log.trace_id (${logRow.trace_id}) 不一致`,
    );
  }
  if (!jobRow.last_fire_time || !jobRow.last_finish_time) {
    throw new Error(`${contextLabel} ext_job 缺少 last_fire_time 或 last_finish_time 快照时间戳`);
  }
  const duration = Number(jobRow.last_duration_ms);
  if (!Number.isFinite(duration) || duration < 0) {
    throw new Error(
      `${contextLabel} ext_job.last_duration_ms 非法: ${String(jobRow.last_duration_ms)}`,
    );
  }
}
