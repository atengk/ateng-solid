import { expect } from '@playwright/test';
import type { AdminProfileResponse, RouteMenuResponse } from '../clients/api-client';
import type { ParsedXlsxWorkbook } from './xlsx-codec';

/**
 * `ext-task-center` 异步任务中心纯规则与不变量断言库：
 * 集中收敛错误码（`119001~119018`）、菜单种子（`58000~58002`）、权限与能力开关断言、
 * VO 零 `paramsJson` 泄漏防线、`ext_async_task` `v1:` 密文落库、脱敏纠错预览、流式《纠错清单.xlsx》结构校验与不可变重跑链校验。
 *
 * @author Ateng
 * @since 2026-12-15
 */

export const TASK_CENTER_EXTENSION_ID = 'task-center';
export const TASK_CENTER_ROUTE_PATH = '/ext/task-center';

export const TASK_CENTER_MENU_IDS = {
  ROOT: '58000',
  LIST: '58001',
  MANAGE: '58002',
  ALL: ['58000', '58001', '58002'] as const,
} as const;

export const TASK_CENTER_PERMS = {
  LIST: 'ext:task-center:list',
  MANAGE: 'ext:task-center:manage',
} as const;

export const TASK_CENTER_TASK_CODES = {
  USER_EXPORT: 'sys_user_export',
  USER_IMPORT: 'sys_user_import',
} as const;

export const EXT_TASK_CENTER_ERROR_CODES = {
  TASK_NOT_FOUND: 119001,
  TASK_CODE_UNSUPPORTED: 119002,
  TASK_PERMISSION_DENIED: 119003,
  TASK_PARAMS_INVALID: 119004,
  TASK_USER_CONCURRENCY_EXCEEDED: 119005,
  TASK_TENANT_CONCURRENCY_EXCEEDED: 119006,
  TASK_STATUS_CONFLICT: 119007,
  TASK_RERUN_FORBIDDEN: 119008,
  TASK_ARTIFACT_NOT_READY: 119009,
  TASK_ARTIFACT_EXPIRED: 119010,
  TASK_UPLOAD_SESSION_NOT_FOUND: 119011,
  TASK_UPLOAD_SESSION_CONFLICT: 119012,
  TASK_UPLOAD_FILE_TYPE_INVALID: 119013,
  TASK_UPLOAD_FILE_TOO_LARGE: 119014,
  TASK_UPLOAD_PART_INVALID: 119015,
  TASK_UPLOAD_STORAGE_VERIFY_FAILED: 119016,
  TASK_UPLOAD_SESSION_STORE_UNAVAILABLE: 119017,
  TASK_EXECUTION_SECURITY_REJECTED: 119018,
} as const;

export type AsyncTaskStatus =
  | 'PENDING'
  | 'RUNNING'
  | 'SUCCESS'
  | 'PARTIAL_SUCCESS'
  | 'FAILED'
  | 'CANCELLED';

export type AsyncTaskType = 'IMPORT' | 'EXPORT' | 'BATCH';

export interface PreviewErrorRecord {
  rowNum: number | null;
  columnName?: string | null;
  errorMessage: string;
  rawValue?: string | null;
}

export type ExtAsyncTaskDbRow = {
  id: string | number;
  tenant_id: string | number;
  task_code: string;
  task_name: string;
  task_type: string;
  commit_mode: string;
  rerun_from_task_id: string | number | null;
  status: string;
  progress: number | string;
  total_count: number | string;
  processed_count: number | string;
  success_count: number | string;
  fail_count: number | string;
  error_code: string | null;
  error_message: string | null;
  operator_user_id: string | number;
  operator_username: string;
  params_json: string | null;
  params_display_json: string | null;
  result_summary_json: string | null;
  source_object_key: string | null;
  source_cleaned: number | string;
  artifact_object_key: string | null;
  artifact_filename: string | null;
  artifact_cleaned: number | string;
};

function flattenRoutePaths(nodes: RouteMenuResponse[]): string[] {
  const paths: string[] = [];
  const walk = (list: RouteMenuResponse[]): void => {
    for (const node of list) {
      if (node.path) {
        paths.push(node.path);
      }
      if (Array.isArray(node.children) && node.children.length > 0) {
        walk(node.children);
      }
    }
  };
  walk(nodes);
  return paths;
}

function collectForbiddenKeys(value: unknown, trail: string, hits: string[]): void {
  if (!value || typeof value !== 'object') {
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item, idx) => collectForbiddenKeys(item, `${trail}[${idx}]`, hits));
    return;
  }
  for (const [key, nested] of Object.entries(value as Record<string, unknown>)) {
    if (key === 'paramsJson' || key === 'params_json') {
      hits.push(`${trail}.${key}`);
    }
    collectForbiddenKeys(nested, `${trail}.${key}`, hits);
  }
}

/**
 * 断言已启用且获套餐授权账号在 `/admin/auth/info` 与 `/admin/auth/routes` 中正确激活 `task-center` 扩展。
 *
 * @param profile 用户信息响应
 * @param routes  动态路由树
 * @param label   诊断上下文标签
 */
export function assertTaskCenterEnabledInProfileAndRoutes(
  profile: Pick<AdminProfileResponse, 'enabledExtensions'>,
  routes: RouteMenuResponse[],
  label: string,
): void {
  const extensions = profile.enabledExtensions ?? [];
  expect(
    extensions,
    `${label} enabledExtensions 应包含 ${TASK_CENTER_EXTENSION_ID}`,
  ).toContain(TASK_CENTER_EXTENSION_ID);
  const paths = flattenRoutePaths(routes);
  expect(
    paths,
    `${label} 动态路由应包含 ${TASK_CENTER_ROUTE_PATH}`,
  ).toContain(TASK_CENTER_ROUTE_PATH);
}

/**
 * 断言未获 `task-center` 套餐授权的租户账号不含扩展能力标志与 `/ext/task-center` 路由。
 *
 * @param profile 用户信息响应
 * @param routes  动态路由树
 * @param label   诊断上下文标签
 */
export function assertTaskCenterAbsentInProfileAndRoutes(
  profile: Pick<AdminProfileResponse, 'enabledExtensions'>,
  routes: RouteMenuResponse[],
  label: string,
): void {
  const extensions = profile.enabledExtensions ?? [];
  expect(
    extensions,
    `${label} enabledExtensions 不应包含 ${TASK_CENTER_EXTENSION_ID}`,
  ).not.toContain(TASK_CENTER_EXTENSION_ID);
  const paths = flattenRoutePaths(routes);
  expect(
    paths,
    `${label} 动态路由不应包含 ${TASK_CENTER_ROUTE_PATH}`,
  ).not.toContain(TASK_CENTER_ROUTE_PATH);
}

/**
 * 断言任何响应视图对象（分页、抽屉概览或详情）均绝对未序列化 `paramsJson` / `params_json` 字段。
 *
 * @param payload 响应原始 JSON 数据对象
 * @param label   诊断上下文标签
 */
export function assertTaskVoZeroParamsJsonLeak(payload: unknown, label: string): void {
  const hits: string[] = [];
  collectForbiddenKeys(payload, 'root', hits);
  expect(hits, `${label} 响应禁止泄漏 paramsJson 加密/原始业务参数字段`).toHaveLength(0);
}

/**
 * 断言全租户只读治理视角返回的视图严格置 `canDownload = false` 与 `canRerun = false` 且无 `paramsJson` 泄漏。
 *
 * @param item  任务列表项或详情视图
 * @param label 诊断上下文标签
 */
export function assertManageTaskVoReadOnly(
  item: { canDownload?: boolean | null; canRerun?: boolean | null },
  label: string,
): void {
  assertTaskVoZeroParamsJsonLeak(item, label);
  expect(item.canDownload, `${label} 全租户治理视角 canDownload 必须恒为 false`).toBe(false);
  expect(item.canRerun, `${label} 全租户治理视角 canRerun 必须恒为 false`).toBe(false);
}

/**
 * 断言数据库 `ext_async_task` 记录的状态、租户、操作人、`params_json` `v1:` 密文及存储清理不变量。
 *
 * @param row     数据库行对象
 * @param options 预期状态、归属、禁止出现的明文与对象键约束
 */
export function assertTaskDbRowEncryptedAndClean(
  row: ExtAsyncTaskDbRow,
  options: {
    expectedStatus: AsyncTaskStatus;
    expectedTenantId: string;
    expectedOperatorUserId?: string;
    forbiddenPlaintexts?: readonly string[];
    expectSourceCleaned?: boolean;
    expectArtifactPrefix?: boolean;
    expectedRerunFromTaskId?: string | null;
  },
): void {
  expect(row.status, `任务 ${String(row.id)} 终态应为 ${options.expectedStatus}`).toBe(
    options.expectedStatus,
  );
  expect(String(row.tenant_id), `任务 ${String(row.id)} 所属工作租户不匹配`).toBe(
    options.expectedTenantId,
  );
  if (options.expectedOperatorUserId !== undefined) {
    expect(String(row.operator_user_id), `任务 ${String(row.id)} 操作人 ID 不匹配`).toBe(
      options.expectedOperatorUserId,
    );
  }

  const rawParamsJson = (row.params_json ?? '').trim();
  if (rawParamsJson.length > 0) {
    expect(
      /^(?:v1:|v2:[A-Z0-9_]+:[^:]+:).+/.test(rawParamsJson),
      `ext_async_task.params_json 必须以 StrictEncrypt 'v1:/v2:' 密文落库，实际=${rawParamsJson.slice(0, 24)}`,
    ).toBe(true);
    for (const forbidden of options.forbiddenPlaintexts ?? []) {
      const token = forbidden.trim();
      if (token.length > 0) {
        expect(
          rawParamsJson.includes(token),
          `ext_async_task.params_json 禁止保留明文敏感字 "${token}"`,
        ).toBe(false);
      }
    }
  }

  if (options.expectSourceCleaned) {
    expect(
      Number(row.source_cleaned),
      `任务 ${String(row.id)} 达终态后 source_cleaned 应置 1`,
    ).toBe(1);
  }
  if (options.expectArtifactPrefix) {
    const artifactKey = (row.artifact_object_key ?? '').trim();
    expect(
      artifactKey.startsWith('task-center/artifact/'),
      `产物对象键必须隔离于 task-center/artifact/ 前缀下，实际="${artifactKey}"`,
    ).toBe(true);
  }
  if (options.expectedRerunFromTaskId !== undefined) {
    const actualRerunFrom =
      row.rerun_from_task_id === null ? null : String(row.rerun_from_task_id);
    expect(actualRerunFrom, 'rerun_from_task_id 关联不匹配').toBe(
      options.expectedRerunFromTaskId,
    );
  }
}

/**
 * 断言 `resultSummary.previewErrors` 已严格对敏感联系方式执行脱敏，严禁下发完整明文手机号或邮箱。
 *
 * @param previewErrors       截断纠错预览条目集合
 * @param rawSensitiveValues  原始明文敏感值列表（不得在摘要中明文重现）
 */
export function assertPreviewErrorsMasked(
  previewErrors: readonly PreviewErrorRecord[],
  rawSensitiveValues: readonly string[],
): void {
  expect(previewErrors.length, '存在失败行时 previewErrors 不应为空').toBeGreaterThan(0);
  const nonEmptySensitive = rawSensitiveValues
    .map((item) => item.trim())
    .filter((item) => item.length > 0);

  for (const err of previewErrors) {
    expect(err.errorMessage.trim().length, 'previewError.errorMessage 不能为空').toBeGreaterThan(0);
    const rawValue = (err.rawValue ?? '').trim();
    for (const secret of nonEmptySensitive) {
      expect(
        rawValue.includes(secret),
        `previewError.rawValue 不得明文暴露 "${secret}"，实际="${rawValue}"`,
      ).toBe(false);
      expect(
        err.errorMessage.includes(secret),
        `previewError.errorMessage 不得明文暴露 "${secret}"`,
      ).toBe(false);
    }
  }
}

/**
 * 校验流式生成的《纠错清单.xlsx》无悬浮批注、表头合规、包含预期出错行数与诊断内容。
 *
 * @param workbook             通过 `parseXlsxBuffer` 解包后的工作簿对象
 * @param expectedMinErrorRows 最小期望包含的失败数据行数量
 * @param expectedMarkers      可选期望能在工作表内容中命中的标识片段（如错行账号）
 * @return 校验结论（`valid` 为 `false` 时附带 `reason`）
 */
export function validateErrorSplitWorkbook(
  workbook: ParsedXlsxWorkbook,
  expectedMinErrorRows: number,
  expectedMarkers: readonly string[] = [],
): { valid: boolean; reason?: string } {
  const sheet = workbook.sheets[0];
  if (!sheet) {
    return { valid: false, reason: '《纠错清单.xlsx》缺少主工作表' };
  }
  const dataRowComments = sheet.comments.filter((c) => c.row > 1);
  if (dataRowComments.length > 0) {
    return {
      valid: false,
      reason: `流式纠错清单禁止在数据行写入单元格悬浮批注（当前检测到 ${dataRowComments.length} 条数据行批注）`,
    };
  }
  const headers = sheet.rows[0] ?? [];
  if (headers.length === 0 || !headers.some((h) => h.includes('用户账号'))) {
    return {
      valid: false,
      reason: `《纠错清单.xlsx》表头缺少核心业务列: [${headers.join(', ')}]`,
    };
  }
  const dataRows = sheet.rows.slice(1).filter((row) => row.some((cell) => cell.trim() !== ''));
  if (dataRows.length < expectedMinErrorRows) {
    return {
      valid: false,
      reason: `《纠错清单.xlsx》实际失败行数不足: expected>=${expectedMinErrorRows}, actual=${dataRows.length}`,
    };
  }

  if (expectedMarkers.length > 0) {
    const joinedText = dataRows.map((row) => row.join('\t')).join('\n');
    for (const marker of expectedMarkers) {
      if (!joinedText.includes(marker)) {
        return {
          valid: false,
          reason: `《纠错清单.xlsx》未命中预期失败记录标识 "${marker}"`,
        };
      }
    }
  }

  return { valid: true };
}

/**
 * 断言只读任务不可变重跑链：新建任务独立成行并回填 `rerun_from_task_id`，来源历史任务保持只读完整。
 *
 * @param sourceRow        来源历史任务数据库行
 * @param rerunRow         新建重跑任务数据库行
 * @param sourceSnapshot   重跑前记录的来源任务核心字段快照
 */
export function assertRerunChainImmutable(
  sourceRow: ExtAsyncTaskDbRow,
  rerunRow: ExtAsyncTaskDbRow,
  sourceSnapshot: {
    status: string;
    totalCount: number;
    successCount: number;
    failCount: number;
  },
): void {
  expect(String(rerunRow.id), '重跑必须生成独立新任务主键 ID').not.toBe(String(sourceRow.id));
  expect(String(rerunRow.rerun_from_task_id ?? ''), '重跑任务必须回填 rerun_from_task_id').toBe(
    String(sourceRow.id),
  );
  expect(rerunRow.task_code, '重跑任务编码应与来源任务一致').toBe(sourceRow.task_code);
  expect(sourceRow.status, '不可变重跑不得覆写来源任务状态').toBe(sourceSnapshot.status);
  expect(Number(sourceRow.total_count)).toBe(sourceSnapshot.totalCount);
  expect(Number(sourceRow.success_count)).toBe(sourceSnapshot.successCount);
  expect(Number(sourceRow.fail_count)).toBe(sourceSnapshot.failCount);
}

/**
 * 断言 Redis `solid:ext:task-center:*` 命名空间缓存值中不存在明文密码或敏感业务明文。
 *
 * @param entries             键值对数组
 * @param forbiddenPlaintexts 严禁出现的敏感明文串
 */
export function assertRedisTaskCenterValuesZeroPlaintext(
  entries: ReadonlyArray<{ key: string; value: string }>,
  forbiddenPlaintexts: readonly string[],
): void {
  const sanitizedTargets = forbiddenPlaintexts
    .map((item) => item.trim())
    .filter((item) => item.length > 0);

  for (const entry of entries) {
    for (const secret of sanitizedTargets) {
      expect(
        entry.value.includes(secret),
        `Redis 键 ${entry.key} 不得明文暴露敏感信息 "${secret}"`,
      ).toBe(false);
    }
  }
}
