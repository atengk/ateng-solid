import type { ParsedXlsxWorkbook } from './xlsx-codec';

/**
 * 用户敏感字段脱敏、确定性加密、9 列模板与导出校验及批注工作簿/Redis TTL 规则核验器。
 *
 * @author Ateng
 * @since 2026-12-01
 */

export const USER_IMPORT_TEMPLATE_HEADERS = [
  '用户账号',
  '用户昵称',
  '归属部门',
  '岗位编码',
  '角色编码',
  '手机号码',
  '电子邮箱',
  '性别',
  '状态',
] as const;

export const USER_EXPORT_HEADERS = [
  '用户ID',
  '用户账号',
  '用户昵称',
  '归属部门',
  '手机号码',
  '电子邮箱',
  '性别',
  '状态',
  '创建时间',
] as const;

const FORBIDDEN_EXPORT_HEADERS = new Set(['密码', 'password', 'pwd', '密码哈希']);
const FEEDBACK_MAX_TTL_SECONDS = 900;
const EXPORT_COL_USERNAME = 1;
const EXPORT_COL_PHONE = 4;
const EXPORT_COL_EMAIL = 5;

/** 规则校验结论 */
export interface ValidationCheckResult {
  /** 是否校验通过 */
  valid: boolean;
  /** 失败时的诊断说明 */
  reason?: string;
}

/** 导出工作簿预期命中用户断言项 */
export interface ExpectedExportedUserRow {
  /** 期望命中的用户账号 */
  username: string;
  /** 原始明文手机号（传入时校验脱敏展示） */
  plainPhone?: string;
  /** 原始明文电子邮箱（传入时校验脱敏展示） */
  plainEmail?: string;
}

/** Redis 批注暂存记录校验入参 */
export interface FeedbackRedisCheckInput {
  /** Redis `meta` 键原始 JSON 字符串 */
  metaRaw: string | null;
  /** Redis `meta` 键剩余 TTL（秒） */
  metaTtlSeconds: number;
  /** Redis `bin` 键剩余 TTL（秒） */
  binTtlSeconds: number;
  /** 期望的工作租户 ID */
  expectedTenantId: string;
  /** 期望的操作人用户 ID */
  expectedOperatorUserId: string;
}

/** 批注元数据结构体 */
interface FeedbackMetaPayload {
  tenantId?: string | number;
  operatorUserId?: string | number;
}

/** 动态性别字典条目最小切片 */
export interface GenderDictEntry {
  /** 字典显示标签 */
  dictLabel: string;
  /** 字典编码值 */
  dictValue: string;
  /** 是否为默认选项（`1` 为默认） */
  isDefault: number;
}

function matchesHeaderColumns(
  actual: readonly string[],
  expected: readonly string[],
  requireExactLength: boolean,
): boolean {
  if (requireExactLength ? actual.length !== expected.length : actual.length < expected.length) {
    return false;
  }
  return expected.every((col, idx) => actual[idx] === col);
}

const ENCRYPTED_CIPHER_PATTERN = /^(?:v1:|v2:[A-Z0-9_]+:[^:]+:).+/;
const ENCRYPTED_CIPHER_PREFIX = /^(?:v1:|v2:[A-Z0-9_]+:[^:]+:)/;

/**
 * 校验列表或导出手机号是否严格符合脱敏格式（保留前 3 后 4 位且含 `****`，非明文、非 `v1:/v2:` 密文）。
 *
 * @param actual             实际返回值
 * @param expectedPlainPhone 原始 11 位明文手机号
 * @return 合法脱敏返回 `true`
 */
export function isMaskedPhone(
  actual: string | null | undefined,
  expectedPlainPhone: string,
): boolean {
  const value = (actual ?? '').trim();
  const plain = expectedPlainPhone.trim();
  if (!value || !plain || value === plain || ENCRYPTED_CIPHER_PREFIX.test(value)) {
    return false;
  }
  return value === `${plain.slice(0, 3)}****${plain.slice(-4)}`;
}

/**
 * 校验列表或导出邮箱是否严格符合脱敏格式（本地部分含 `*` 掩码、保留域名，且非明文或 `v1:/v2:` 密文）。
 *
 * @param actual             实际返回值
 * @param expectedPlainEmail 原始明文邮箱
 * @return 合法脱敏返回 `true`
 */
export function isMaskedEmail(
  actual: string | null | undefined,
  expectedPlainEmail: string,
): boolean {
  const value = (actual ?? '').trim();
  const plain = expectedPlainEmail.trim().toLowerCase();
  const atIdx = plain.indexOf('@');
  if (
    !value ||
    atIdx <= 0 ||
    ENCRYPTED_CIPHER_PREFIX.test(value) ||
    value.toLowerCase() === plain
  ) {
    return false;
  }
  const valueAt = value.indexOf('@');
  if (valueAt <= 0) {
    return false;
  }
  const maskedLocal = value.slice(0, valueAt);
  const valueDomain = value.slice(valueAt + 1).toLowerCase();
  return maskedLocal.includes('*') && valueDomain === plain.slice(atIdx + 1);
}

/**
 * 校验数据库列值是否以确定性密文（`v1:` 或 `v2:<ALGO>:<keyId>:` 前缀）落盘且不泄漏明文。
 *
 * @param dbValue    数据库存储值
 * @param plainValue 对应明文值
 * @return 为合法密文且不含明文时返回 `true`
 */
export function isDeterministicCiphertext(
  dbValue: string | null | undefined,
  plainValue: string,
): boolean {
  const raw = (dbValue ?? '').trim();
  const plain = plainValue.trim();
  return ENCRYPTED_CIPHER_PATTERN.test(raw) && Boolean(plain) && !raw.includes(plain);
}

/**
 * 依据启用态 `sys_user_gender` 动态字典条目解析空性别导入时的后端期望默认编码。
 *
 * @param items 启用态性别字典条目列表
 * @return 默认性别字典编码
 */
export function resolveDefaultGenderCode(items: readonly GenderDictEntry[]): string {
  const markedDefault = items.find((item) => item.isDefault === 1)?.dictValue;
  if (markedDefault) {
    return markedDefault;
  }
  return items.find((item) => item.dictLabel === '未知')?.dictValue ?? '2';
}

/**
 * 校验下载的用户导入模板工作簿是否符合 9 列契约、表头批注及性别/状态下拉验证约束。
 *
 * @param workbook 解析后的模板工作簿
 * @return 模板结构核验结论
 */
export function validateTemplateWorkbook(workbook: ParsedXlsxWorkbook): ValidationCheckResult {
  const sheet = workbook.sheets[0];
  if (!sheet) {
    return { valid: false, reason: '模板工作簿缺少工作表' };
  }
  const headers = sheet.rows[0] ?? [];
  if (!matchesHeaderColumns(headers, USER_IMPORT_TEMPLATE_HEADERS, true)) {
    return {
      valid: false,
      reason: `模板表头与 9 列契约不符: [${headers.join(', ')}]`,
    };
  }
  if (sheet.comments.length === 0) {
    return { valid: false, reason: '模板工作簿缺少表头批注说明' };
  }
  if (sheet.dataValidations.length < 2) {
    return { valid: false, reason: '模板工作簿缺少性别与状态下拉数据校验约束' };
  }
  return { valid: true };
}

/**
 * 校验流式导出的用户工作簿表头安全（不含密码列）及敏感列 `@ExcelSensitive` 脱敏效果。
 *
 * @param workbook      解析后的导出工作簿
 * @param expectedUsers 期望在导出结果中校验脱敏的行定义
 * @return 导出工作簿核验结论
 */
export function validateExportedUserWorkbook(
  workbook: ParsedXlsxWorkbook,
  expectedUsers: readonly ExpectedExportedUserRow[],
): ValidationCheckResult {
  const sheet = workbook.sheets[0];
  if (!sheet) {
    return { valid: false, reason: '导出工作簿缺少工作表' };
  }
  const headers = sheet.rows[0] ?? [];
  if (headers.some((h) => FORBIDDEN_EXPORT_HEADERS.has(h.trim().toLowerCase()))) {
    return { valid: false, reason: `导出表头违规包含密码列: [${headers.join(', ')}]` };
  }
  if (!matchesHeaderColumns(headers, USER_EXPORT_HEADERS, true)) {
    return {
      valid: false,
      reason: `导出表头与 9 列契约不符: [${headers.join(', ')}]`,
    };
  }

  for (const expected of expectedUsers) {
    const matchedRow = sheet.rows
      .slice(1)
      .find((row) => row[EXPORT_COL_USERNAME] === expected.username);
    if (!matchedRow) {
      return { valid: false, reason: `导出工作簿未包含期望用户账号: ${expected.username}` };
    }
    if (expected.plainPhone && !isMaskedPhone(matchedRow[EXPORT_COL_PHONE], expected.plainPhone)) {
      return {
        valid: false,
        reason: `用户 ${expected.username} 导出手机号未脱敏: "${matchedRow[EXPORT_COL_PHONE] ?? ''}"`,
      };
    }
    if (expected.plainEmail && !isMaskedEmail(matchedRow[EXPORT_COL_EMAIL], expected.plainEmail)) {
      return {
        valid: false,
        reason: `用户 ${expected.username} 导出邮箱未脱敏: "${matchedRow[EXPORT_COL_EMAIL] ?? ''}"`,
      };
    }
  }
  return { valid: true };
}

/**
 * 校验批注反馈工作簿表头完整性、错误行批注标红以及合法行未被误标红/误加批注。
 *
 * @param workbook             解析后的批注工作簿
 * @param expectedErrorRowNums 期望包含错误批注与标红填充的 1-based 物理行号
 * @param cleanRowNums         可选期望保持无批注无标红的合法 1-based 物理行号
 * @return 批注工作簿核验结论
 */
export function validateFeedbackWorkbook(
  workbook: ParsedXlsxWorkbook,
  expectedErrorRowNums: readonly number[],
  cleanRowNums: readonly number[] = [],
): ValidationCheckResult {
  const sheet = workbook.sheets[0];
  if (!sheet) {
    return { valid: false, reason: '批注工作簿缺少工作表' };
  }
  const headers = sheet.rows[0] ?? [];
  if (!matchesHeaderColumns(headers, USER_IMPORT_TEMPLATE_HEADERS, false)) {
    return {
      valid: false,
      reason: `批注工作簿表头损坏: [${headers.join(', ')}]`,
    };
  }

  for (const rowNum of expectedErrorRowNums) {
    const hasComment = sheet.comments.some((c) => c.row === rowNum && c.text.trim().length > 0);
    if (!hasComment) {
      return { valid: false, reason: `批注工作簿第 ${rowNum} 行缺少单元格错误批注` };
    }
    const hasRedCell = [...sheet.cells.values()].some(
      (cell) => cell.row === rowNum && cell.hasRedFill,
    );
    if (!hasRedCell) {
      return { valid: false, reason: `批注工作簿第 ${rowNum} 行缺少标红填充样式` };
    }
  }

  for (const rowNum of cleanRowNums) {
    if (sheet.comments.some((c) => c.row === rowNum)) {
      return { valid: false, reason: `批注工作簿合法第 ${rowNum} 行误加了错误批注` };
    }
    if ([...sheet.cells.values()].some((cell) => cell.row === rowNum && cell.hasRedFill)) {
      return { valid: false, reason: `批注工作簿合法第 ${rowNum} 行误应用了标红填充` };
    }
  }

  return { valid: true };
}

function unwrapRedisFeedbackMeta(metaRaw: string): FeedbackMetaPayload | null {
  try {
    const parsed: unknown = JSON.parse(metaRaw);
    if (Array.isArray(parsed) && parsed.length === 2 && parsed[1] && typeof parsed[1] === 'object') {
      return parsed[1] as FeedbackMetaPayload;
    }
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as FeedbackMetaPayload;
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * 校验 Redis 中导入错误批注元数据的租户归属、操作人归属与 15 分钟 TTL 约束。
 *
 * @param input Redis 元数据与双键 TTL 核验参数
 * @return Redis 暂存约束核验结论
 */
export function validateFeedbackRedisRecord(
  input: FeedbackRedisCheckInput,
): ValidationCheckResult {
  if (!input.metaRaw) {
    return { valid: false, reason: 'Redis 批注元数据键缺失' };
  }
  const meta = unwrapRedisFeedbackMeta(input.metaRaw);
  if (!meta) {
    return { valid: false, reason: 'Redis 批注元数据 JSON 结构异常' };
  }
  if (String(meta.tenantId ?? '') !== input.expectedTenantId) {
    return {
      valid: false,
      reason: `批注归属租户不匹配: expected=${input.expectedTenantId}, actual=${String(meta.tenantId ?? '')}`,
    };
  }
  if (String(meta.operatorUserId ?? '') !== input.expectedOperatorUserId) {
    return {
      valid: false,
      reason: `批注归属操作人不匹配: expected=${input.expectedOperatorUserId}, actual=${String(meta.operatorUserId ?? '')}`,
    };
  }
  if (input.metaTtlSeconds <= 0 || input.metaTtlSeconds > FEEDBACK_MAX_TTL_SECONDS) {
    return { valid: false, reason: `meta 键 TTL 越界: ${input.metaTtlSeconds}s` };
  }
  if (input.binTtlSeconds <= 0 || input.binTtlSeconds > FEEDBACK_MAX_TTL_SECONDS) {
    return { valid: false, reason: `bin 键 TTL 越界: ${input.binTtlSeconds}s` };
  }
  return { valid: true };
}
