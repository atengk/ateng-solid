import { createHmac } from 'node:crypto';
import type { RouteMenuResponse } from '../clients/api-client';

/**
 * `ext-message` 多通道消息中心纯规则与不变量断言库：
 * 集中收敛错误码（`118001~118022`）、菜单种子（`57000~57005`）、通道×体裁矩阵、`ext=off` 拒止、
 * 零 PII / 零密文响应、数据库加解密落库与不可变重发链及群机器人加签离线验真逻辑。
 *
 * @author Ateng
 * @since 2026-12-13
 */

export const MESSAGE_EXTENSION_ID = 'message';
export const MESSAGE_ROUTE_PATH = '/ext/message';

export const MESSAGE_MENU_IDS = {
  ROOT: '57000',
  LIST: '57001',
  CHANNEL: '57002',
  TEMPLATE: '57003',
  SEND: '57004',
  LOG: '57005',
  ALL: ['57000', '57001', '57002', '57003', '57004', '57005'] as const,
} as const;

export const MESSAGE_PERMS = {
  LIST: 'ext:message:list',
  CHANNEL: 'ext:message:channel',
  TEMPLATE: 'ext:message:template',
  SEND: 'ext:message:send',
  LOG: 'ext:message:log',
} as const;

export const EXT_MESSAGE_ERROR_CODES = {
  MESSAGE_EXTENSION_DISABLED: 118001,
  MESSAGE_CHANNEL_NOT_FOUND: 118002,
  MESSAGE_CHANNEL_DISABLED: 118003,
  MESSAGE_CHANNEL_CODE_EXISTS: 118004,
  MESSAGE_CHANNEL_IN_USE: 118005,
  MESSAGE_CHANNEL_CONFIG_INVALID: 118006,
  MESSAGE_WEBHOOK_URL_BLOCKED: 118007,
  MESSAGE_CHANNEL_SHARE_FORBIDDEN: 118008,
  MESSAGE_TEMPLATE_NOT_FOUND: 118009,
  MESSAGE_TEMPLATE_DISABLED: 118010,
  MESSAGE_TEMPLATE_CODE_EXISTS: 118011,
  MESSAGE_TEMPLATE_CONTENT_TYPE_INVALID: 118012,
  MESSAGE_TEMPLATE_VARIABLE_INVALID: 118013,
  MESSAGE_TEMPLATE_VARIABLE_MISSING: 118014,
  MESSAGE_MENTION_ALL_FORBIDDEN: 118015,
  MESSAGE_RECEIVER_INVALID: 118016,
  MESSAGE_PLATFORM_FALLBACK_UNAVAILABLE: 118017,
  MESSAGE_SMS_TEMPLATE_CHANNEL_MISMATCH: 118018,
  MESSAGE_DAILY_QUOTA_EXCEEDED: 118019,
  MESSAGE_LOG_NOT_FOUND: 118020,
  MESSAGE_LOG_RESEND_NOT_ALLOWED: 118021,
  MESSAGE_DELIVERY_FAILED: 118022,
} as const;

export type ExtMessageChannelType = 'WECOM' | 'DINGTALK' | 'FEISHU' | 'SMS' | 'EMAIL';
export type ExtMessageContentType = 'TEXT' | 'MARKDOWN' | 'CARD' | 'HTML';

export const ALLOWED_CONTENT_TYPES_BY_CHANNEL: Record<
  ExtMessageChannelType,
  readonly ExtMessageContentType[]
> = {
  WECOM: ['TEXT', 'MARKDOWN', 'CARD'],
  DINGTALK: ['TEXT', 'MARKDOWN', 'CARD'],
  FEISHU: ['TEXT', 'MARKDOWN', 'CARD'],
  SMS: ['TEXT'],
  EMAIL: ['TEXT', 'HTML'],
};

export type MessageChannelDbRow = {
  id: string | number;
  tenant_id: string | number;
  channel_code: string;
  channel_type: string;
  public_config_json: string;
  secret_config_json: string;
  platform_shared: number | string;
  status: number | string;
  deleted?: number | string;
};

export type MessageLogDbRow = {
  id: string | number;
  tenant_id: string | number;
  batch_id: string;
  root_log_id: string | number;
  retry_from_log_id: string | number | null;
  channel_id: string | number | null;
  channel_code: string | null;
  channel_tenant_id: string | number | null;
  channel_type: string;
  template_id: string | number | null;
  template_code: string | null;
  receiver_type: string;
  receiver_user_id: string | number | null;
  receiver_masked: string;
  receiver_encrypted: string | null;
  rendered_subject: string | null;
  rendered_snippet: string | null;
  resend_payload_json: string | null;
  status: string;
  error_code: string | null;
  error_message: string | null;
  provider_msg_id: string | null;
  is_test: number | string;
  retryable: number | string;
  retry_count: number | string;
  retry_resolved: number | string;
};

function flattenRoutes(nodes: RouteMenuResponse[]): RouteMenuResponse[] {
  const result: RouteMenuResponse[] = [];
  for (const node of nodes) {
    result.push(node);
    if (Array.isArray(node.children) && node.children.length > 0) {
      result.push(...flattenRoutes(node.children));
    }
  }
  return result;
}

/**
 * 校验体裁是否允许用于指定通道类型。
 */
export function isContentTypeAllowedForChannel(
  channelType: ExtMessageChannelType,
  contentType: ExtMessageContentType,
): boolean {
  return ALLOWED_CONTENT_TYPES_BY_CHANNEL[channelType].includes(contentType);
}

/**
 * 断言登录态 `/admin/auth/info` 的 `enabledExtensions` 包含 `message`。
 */
export function assertAdminProfileExtMessageOn(
  profile: { enabledExtensions?: string[] },
  contextLabel: string,
): void {
  const extensions = profile.enabledExtensions ?? [];
  if (!extensions.includes(MESSAGE_EXTENSION_ID)) {
    throw new Error(
      `${contextLabel} enabledExtensions 应包含 '${MESSAGE_EXTENSION_ID}'，实际为 [${extensions.join(', ')}]`,
    );
  }
}

/**
 * 断言 `ext=off` 下 `/admin/auth/info` 的 `enabledExtensions` 不得暴露 `message`。
 */
export function assertAdminProfileExcludesMessage(
  profile: { enabledExtensions?: string[] },
  contextLabel: string,
): void {
  const extensions = profile.enabledExtensions ?? [];
  if (extensions.includes(MESSAGE_EXTENSION_ID)) {
    throw new Error(
      `${contextLabel} enabledExtensions 在 ext=off 下意外暴露 '${MESSAGE_EXTENSION_ID}'`,
    );
  }
}

/**
 * 断言动态路由树包含 `57000 消息中心`（`/ext/message`）。
 */
export function assertMenuTreeHasMessage(
  routes: RouteMenuResponse[],
  contextLabel: string,
): void {
  const flat = flattenRoutes(routes);
  const matched = flat.some(
    (node) => String(node.id) === MESSAGE_MENU_IDS.ROOT || node.path === MESSAGE_ROUTE_PATH,
  );
  if (!matched) {
    throw new Error(`${contextLabel} 动态路由树缺少消息中心入口 (${MESSAGE_ROUTE_PATH})`);
  }
}

/**
 * 断言 `ext=off` 下动态路由树完全隐藏消息中心菜单与按钮权限。
 */
export function assertMenuTreeExcludesMessage(
  routes: RouteMenuResponse[],
  contextLabel: string,
): void {
  const flat = flattenRoutes(routes);
  const leaked = flat.filter(
    (node) =>
      MESSAGE_MENU_IDS.ALL.includes(String(node.id) as (typeof MESSAGE_MENU_IDS.ALL)[number]) ||
      (node.path ?? '').startsWith(MESSAGE_ROUTE_PATH) ||
      (node.perms ?? '').startsWith('ext:message:'),
  );
  if (leaked.length > 0) {
    throw new Error(
      `${contextLabel} 在 ext=off 下意外暴露消息中心路由或权限: ${leaked.map((item) => item.id).join(', ')}`,
    );
  }
}

/**
 * 断言 `/admin/ext/message/**` 在 `ext=off` 下呈受控拒止态（404 / 118001，网关匿名态含 401）。
 */
export function assertMessageEndpointRejectedExtOff(
  result: { status: number; code?: number; msg?: string },
  mode: 'admin' | 'gateway-anon',
  contextLabel: string,
): void {
  const { status, code, msg } = result;
  if (status === 404 || code === 404) {
    return;
  }
  if (code === EXT_MESSAGE_ERROR_CODES.MESSAGE_EXTENSION_DISABLED) {
    return;
  }
  if (mode === 'gateway-anon' && (status === 401 || code === 401)) {
    return;
  }
  throw new Error(
    `${contextLabel} 在 ext=off 下预期未挂载或拒绝，实际收到 status=${status}, code=${String(code)}, msg=${String(msg)}`,
  );
}

/**
 * 断言渠道分页或详情 JSON 载荷绝对零明文凭据外泄。
 */
export function assertChannelDetailZeroPlaintext(
  detailPayload: unknown,
  plainSecrets: string[],
  contextLabel: string,
): void {
  const serialized = JSON.stringify(detailPayload ?? {});
  const forbiddenKeys = [
    'secretConfig',
    'secretConfigEncrypted',
    'secret_config_json',
    'webhookSecret',
    'accessKeySecret',
    'password',
    'accessToken',
    'webhookUrl',
  ];
  const checkObjectKeys = (obj: unknown): void => {
    if (!obj || typeof obj !== 'object') {
      return;
    }
    if (Array.isArray(obj)) {
      for (const item of obj) {
        checkObjectKeys(item);
      }
      return;
    }
    for (const [key, val] of Object.entries(obj as Record<string, unknown>)) {
      if (forbiddenKeys.includes(key) && val !== null && val !== undefined && val !== '') {
        throw new Error(`${contextLabel} 渠道响应非法回显敏感字段 ${key}`);
      }
      checkObjectKeys(val);
    }
  };
  checkObjectKeys(detailPayload);

  for (const secret of plainSecrets) {
    const trimmed = secret.trim();
    if (trimmed.length >= 6 && serialized.includes(trimmed)) {
      throw new Error(`${contextLabel} 渠道响应检测到未脱敏明文凭据泄漏`);
    }
  }
}

const ALLOWED_RECIPIENT_KEYS = new Set(['userId', 'username', 'nickname', 'deptId', 'deptName']);
const FORBIDDEN_PII_KEYS = new Set([
  'phone',
  'mobile',
  'email',
  'mail',
  'phonenumber',
  'idCard',
  'password',
]);

/**
 * 断言 `/admin/ext/message/recipient-users` 响应严格遵循零 PII 最小契约。
 */
export function assertRecipientUsersZeroPii(
  rawUsers: unknown,
  forbiddenPiiValues: string[],
  contextLabel: string,
): void {
  if (!Array.isArray(rawUsers)) {
    throw new Error(`${contextLabel} 收件人响应必须是 JSON 数组`);
  }
  const serialized = JSON.stringify(rawUsers);
  for (const entry of rawUsers) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      throw new Error(`${contextLabel} 收件人条目结构异常`);
    }
    for (const key of Object.keys(entry as Record<string, unknown>)) {
      if (FORBIDDEN_PII_KEYS.has(key) || !ALLOWED_RECIPIENT_KEYS.has(key)) {
        throw new Error(`${contextLabel} 收件人接口违反零 PII 最小契约，包含越权字段: ${key}`);
      }
    }
  }
  for (const pii of forbiddenPiiValues) {
    const trimmed = pii.trim();
    if (trimmed && serialized.includes(trimmed)) {
      throw new Error(`${contextLabel} 收件人响应中泄漏敏感联系方式: ${trimmed.slice(0, 3)}***`);
    }
  }
}

/**
 * 断言 `ext_message_channel.secret_config_json` 密文落库且不泄露原始凭据明文。
 */
export function assertChannelDbRowEncrypted(
  row: MessageChannelDbRow,
  plainSecrets: string[],
  contextLabel: string,
): void {
  const cipherText = (row.secret_config_json ?? '').trim();
  if (!cipherText) {
    throw new Error(`${contextLabel} 数据库 secret_config_json 不得为空`);
  }
  if (cipherText.startsWith('{') && cipherText.endsWith('}')) {
    throw new Error(`${contextLabel} 数据库 secret_config_json 疑似明文 JSON 存储`);
  }
  for (const secret of plainSecrets) {
    const trimmed = secret.trim();
    if (trimmed.length >= 4 && cipherText.includes(trimmed)) {
      throw new Error(`${contextLabel} 数据库 secret_config_json 泄漏明文凭据`);
    }
  }
}

/**
 * 断言正式失败可重发台账已在库内加密暂存 `receiver_encrypted` 与 `resend_payload_json`，且未泄漏明文。
 */
export function assertFailedLogRetryPayloadEncrypted(
  row: MessageLogDbRow,
  plainSecretsOrTargets: string[],
  contextLabel: string,
): void {
  if (row.status !== 'FAILED') {
    throw new Error(`${contextLabel} 预期台账状态 FAILED，实际 ${row.status}`);
  }
  if (Number(row.is_test) !== 0) {
    throw new Error(`${contextLabel} 失败可重发台账必须 is_test=0，实际 ${String(row.is_test)}`);
  }
  if (Number(row.retryable) !== 1) {
    throw new Error(`${contextLabel} 失败台账必须 retryable=1，实际 ${String(row.retryable)}`);
  }
  const encryptedPayload = (row.resend_payload_json ?? '').trim();
  if (!encryptedPayload) {
    throw new Error(`${contextLabel} 可重发失败台账缺少 resend_payload_json 加密快照`);
  }
  if (encryptedPayload.startsWith('{') && encryptedPayload.includes('"variables"')) {
    throw new Error(`${contextLabel} resend_payload_json 疑似未加密明文 JSON`);
  }
  const encryptedReceiver = (row.receiver_encrypted ?? '').trim();
  for (const sensitive of plainSecretsOrTargets) {
    const trimmed = sensitive.trim();
    if (trimmed.length >= 4) {
      if (encryptedPayload.includes(trimmed)) {
        throw new Error(`${contextLabel} resend_payload_json 泄漏未加密明文目标或变量`);
      }
      if (encryptedReceiver && encryptedReceiver.includes(trimmed)) {
        throw new Error(`${contextLabel} receiver_encrypted 泄漏未加密明文目标`);
      }
    }
  }
}

/**
 * 断言成功态日志行已主动抹除 `receiver_encrypted` 与 `resend_payload_json`，实现最小化存储。
 */
export function assertSuccessLogPayloadCleared(
  row: MessageLogDbRow,
  contextLabel: string,
): void {
  if (row.status !== 'SUCCESS') {
    throw new Error(`${contextLabel} 预期状态 SUCCESS，实际 ${row.status}`);
  }
  if (row.resend_payload_json && row.resend_payload_json.trim() !== '') {
    throw new Error(`${contextLabel} 成功台账不得保留 resend_payload_json 密文载荷`);
  }
  if (row.receiver_encrypted && row.receiver_encrypted.trim() !== '') {
    throw new Error(`${contextLabel} 成功台账不得保留 receiver_encrypted 密文目标`);
  }
}

/**
 * 断言根失败行与不可变重发子行间的状态转移、血缘外键、CAS 闭环标记与载荷清理完全闭合。
 */
export function assertResendChainResolved(
  rootRow: MessageLogDbRow,
  resendRow: MessageLogDbRow,
  contextLabel: string,
): void {
  if (rootRow.status !== 'FAILED') {
    throw new Error(`${contextLabel} 原失败根行必须保持不可变 FAILED 状态`);
  }
  if (Number(rootRow.retry_resolved) !== 1) {
    throw new Error(
      `${contextLabel} 原失败根行在重发成功后必须置 retry_resolved=1，实际 ${String(rootRow.retry_resolved)}`,
    );
  }
  if (Number(rootRow.retry_count) < 1) {
    throw new Error(
      `${contextLabel} 原失败根行 retry_count 应递增至 >= 1，实际 ${String(rootRow.retry_count)}`,
    );
  }
  if (rootRow.resend_payload_json && rootRow.resend_payload_json.trim() !== '') {
    throw new Error(`${contextLabel} 已闭环根行应当清空 resend_payload_json`);
  }
  if (String(resendRow.id) === String(rootRow.id)) {
    throw new Error(`${contextLabel} 不可变重发必须生成新主键行，不得原地覆写原行`);
  }
  if (String(resendRow.retry_from_log_id) !== String(rootRow.id)) {
    throw new Error(
      `${contextLabel} 重发子行 retry_from_log_id 应指向 ${String(rootRow.id)}，实际 ${String(resendRow.retry_from_log_id)}`,
    );
  }
  if (String(resendRow.root_log_id) !== String(rootRow.root_log_id)) {
    throw new Error(
      `${contextLabel} 重发子行 root_log_id 应继承 ${String(rootRow.root_log_id)}，实际 ${String(resendRow.root_log_id)}`,
    );
  }
  assertSuccessLogPayloadCleared(resendRow, `${contextLabel} 重发子行`);
}

/**
 * 计算钉钉自定义机器人 Webhook 加签值：`Base64(HmacSHA256(timestamp + "\n" + secret, secret))`。
 */
export function computeDingTalkWebhookSign(timestampMs: string | number, secret: string): string {
  const stringToSign = `${String(timestampMs)}\n${secret}`;
  return createHmac('sha256', secret).update(stringToSign, 'utf8').digest('base64');
}

/**
 * 核验 Mock 接收器捕获的钉钉加签查询参数是否与渠道密钥精确匹配。
 */
export function verifyDingTalkWebhookSignature(
  query: Record<string, string>,
  secret: string,
): boolean {
  const timestamp = query['timestamp']?.trim() ?? '';
  const sign = query['sign']?.trim() ?? '';
  if (!timestamp || !sign) {
    return false;
  }
  return computeDingTalkWebhookSign(timestamp, secret) === sign;
}

/**
 * 计算飞书自定义机器人 v2 加签值：`Base64(HmacSHA256("", timestamp + "\n" + secret))`。
 */
export function computeFeishuWebhookSign(timestampSec: string | number, secret: string): string {
  const stringToSign = `${String(timestampSec)}\n${secret}`;
  return createHmac('sha256', stringToSign).digest('base64');
}

/**
 * 核验飞书机器人加签时间戳与签名是否匹配。
 */
export function verifyFeishuWebhookSignature(
  timestamp: string | number,
  sign: string,
  secret: string,
): boolean {
  const ts = String(timestamp).trim();
  const s = sign.trim();
  if (!ts || !s) {
    return false;
  }
  return computeFeishuWebhookSign(ts, secret) === s;
}

/**
 * 断言 Redis 消息相关键的值中绝对不包含敏感凭据明文。
 */
export function assertRedisMessageValuesZeroPlaintext(
  entries: Array<{ key: string; value: string | null }>,
  plainSecrets: string[],
  contextLabel: string,
): void {
  for (const entry of entries) {
    if (!entry.value) {
      continue;
    }
    for (const secret of plainSecrets) {
      const trimmed = secret.trim();
      if (trimmed.length >= 6 && entry.value.includes(trimmed)) {
        throw new Error(`${contextLabel} Redis 键 ${entry.key} 值泄漏明文凭据`);
      }
    }
  }
}
