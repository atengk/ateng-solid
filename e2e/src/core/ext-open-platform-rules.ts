import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { RouteMenuResponse } from '../clients/api-client';

/**
 * `ext-open-platform` 纯领域规则与无依赖 HMAC-SHA256 签名/验签助手：
 * 1:1 复刻服务端底座 {@code SignCanonicalUtil} + {@code HmacSha256Signer} 入站签名规范及
 * {@code WebhookSigner}（{@code t=...,v1=...,v0=...}）出站验签规范，并校验菜单、DB 密文、脱敏与零 PII 事件信封不变量。
 *
 * @author Ateng
 * @since 2026-12-12
 */

export const EXT_OPEN_PLATFORM_ERROR_CODES = {
  EXTENSION_DISABLED: 116001,
  AUTH_HEADERS_MISSING: 116002,
  APP_NOT_FOUND: 116003,
  APP_DISABLED: 116004,
  APP_EXPIRED: 116005,
  IP_FORBIDDEN: 116006,
  TIMESTAMP_EXPIRED: 116007,
  NONCE_REPLAYED: 116008,
  SIGNATURE_INVALID: 116009,
  TENANT_UNAVAILABLE: 116010,
  SCOPE_FORBIDDEN: 116011,
  RATE_LIMIT_EXCEEDED: 116012,
  BODY_TOO_LARGE: 116013,
  CONFIG_PARAM_INVALID: 116014,
  WEBHOOK_URL_BLOCKED: 116015,
  WEBHOOK_NOT_FOUND: 116016,
  WEBHOOK_CIRCUIT_OPEN: 116017,
  WEBHOOK_LOG_NOT_REPLAYABLE: 116018,
  WEBHOOK_APP_BIND_INVALID: 116019,
  WEBHOOK_TEST_DELIVERY_FAILED: 116020,
} as const;

export const OPEN_PLATFORM_MENU_IDS = [
  '55000',
  '55001',
  '55002',
  '55003',
  '55004',
  '55005',
  '55006',
  '55007',
] as const;

export const WEBHOOK_HEADERS = {
  WEBHOOK_ID: 'X-Webhook-Id',
  WEBHOOK_DELIVERY_ID: 'X-Webhook-Delivery-Id',
  WEBHOOK_TIMESTAMP: 'X-Webhook-Timestamp',
  WEBHOOK_SIGNATURE: 'X-Webhook-Signature',
} as const;

export interface OpenRequestSignatureInput {
  method: string;
  uri: string;
  timestamp: string;
  nonce: string;
  query?: Record<string, string | readonly string[]>;
  body?: string | Buffer;
}

export interface SignOpenRequestInput {
  method: string;
  uri: string;
  appKey: string;
  appSecret: string;
  timestamp?: string;
  nonce?: string;
  query?: Record<string, string | readonly string[]>;
  body?: string | Buffer;
}

export interface SignedOpenRequestResult {
  headers: {
    'X-App-Key': string;
    'X-Timestamp': string;
    'X-Nonce': string;
    'X-Signature': string;
  };
  canonical: string;
  timestamp: string;
  nonce: string;
  signature: string;
}

export interface ParsedWebhookSignatureHeader {
  timestamp: number;
  v1?: string;
  v0?: string;
}

export interface VerifyWebhookSignatureInput {
  rawBody: string | Buffer;
  webhookId: string;
  timestampHeader: string;
  signatureHeader: string;
  secrets: readonly string[];
  toleranceSeconds?: number;
  nowEpochSeconds?: number;
}

export interface VerifyWebhookSignatureResult {
  valid: boolean;
  matchedVersion?: 'v1' | 'v0';
  timestamp?: number;
  reason?: string;
}

export interface OpenCallLogDbRow extends Record<string, unknown> {
  id: string;
  tenant_id: string | number;
  app_id: string | number;
  app_key: string;
  http_method: string;
  request_path: string;
  client_ip: string;
  http_status: number;
  biz_code: number;
  error_msg: string | null;
  duration_ms: number;
  trace_id: string | null;
}

export interface OpenWebhookLogDbRow extends Record<string, unknown> {
  id: string;
  tenant_id: string | number;
  webhook_id: string | number;
  event_id: string;
  event_type: string;
  target_url_masked: string;
  payload_json: string;
  delivery_status: string;
  failure_category: string | null;
  http_status: number | null;
  resolved_ip: string | null;
  response_snippet: string | null;
  error_message: string | null;
  retry_count: number;
  max_retries: number;
  next_retry_time: unknown | null;
  is_test: number;
  replay_from_log_id: string | number | null;
}

export interface OpenWebhookDbRow extends Record<string, unknown> {
  id: string;
  tenant_id: string | number;
  app_id: string | number | null;
  webhook_name: string;
  webhook_secret: string;
  secondary_secret: string | null;
  status: string;
  consecutive_failures: number;
  skipped_count: string | number;
}

function compareLex(a: string, b: string): number {
  if (a < b) {
    return -1;
  }
  if (a > b) {
    return 1;
  }
  return 0;
}

/**
 * 计算原始请求体字节的小写十六进制 SHA-256 摘要（对齐底座 {@code DigestUtil.sha256Hex}）。
 *
 * @param body 请求体文本或字节缓冲区（空值等同空串 `""`）
 * @return 小写十六进制 SHA-256 摘要
 */
export function sha256Hex(body: string | Buffer = ''): string {
  const buf = typeof body === 'string' ? Buffer.from(body, 'utf8') : body;
  return createHash('sha256').update(buf).digest('hex').toLowerCase();
}

/**
 * 构建按键名与键值双重字典序排序的查询串（1:1 对齐底座 {@code SignCanonicalUtil.buildSortedQueryString}）。
 *
 * @param query 查询参数映射
 * @return `k1=v1&k2=v2` 格式的规范查询串（空参数返回 `""`）
 */
export function buildSortedQueryString(
  query?: Record<string, string | readonly string[]>,
): string {
  if (!query) {
    return '';
  }
  const keys = Object.keys(query).sort(compareLex);
  if (keys.length === 0) {
    return '';
  }
  const pairs: string[] = [];
  for (const key of keys) {
    const rawVal = query[key];
    const values =
      rawVal === undefined ? [] : typeof rawVal === 'string' ? [rawVal] : [...rawVal];
    if (values.length === 0) {
      pairs.push(`${key}=`);
      continue;
    }
    const sortedValues = [...values].sort(compareLex);
    for (const value of sortedValues) {
      pairs.push(`${key}=${value ?? ''}`);
    }
  }
  return pairs.join('&');
}

/**
 * 构建开放平台入站请求 6 行规范串（1:1 对齐 {@code SignCanonicalUtil.buildRequestCanonicalString}）：
 * `METHOD\nURI\nTIMESTAMP\nNONCE\nSORTED_QUERY\nBODY_SHA256_LOWERCASE`。
 *
 * @param input 请求方法、路径、时间戳、随机数、查询参数与请求体
 * @return 待执行 HMAC-SHA256 签名的规范串
 */
export function buildOpenRequestCanonicalString(input: OpenRequestSignatureInput): string {
  const method = input.method.trim() ? input.method.trim().toUpperCase() : 'GET';
  const uri = input.uri.trim() ? input.uri.trim() : '/';
  const timestamp = input.timestamp ?? '';
  const nonce = input.nonce ?? '';
  const sortedQuery = buildSortedQueryString(input.query);
  const bodyDigest = sha256Hex(input.body ?? '');
  return [method, uri, timestamp, nonce, sortedQuery, bodyDigest].join('\n');
}

/**
 * 生成符合 {@code OpenPlatformAuthFilter} + {@code HmacSha256Signer} 校验规范的入站请求鉴权头集合。
 *
 * @param input 应用凭据与请求要素
 * @return 可直接透传给 `/open/**` 的标准鉴权请求头与规范串明细
 */
export function signOpenRequest(input: SignOpenRequestInput): SignedOpenRequestResult {
  const timestamp = input.timestamp ?? String(Math.floor(Date.now() / 1000));
  const nonce = input.nonce ?? `nonce_${randomBytes(12).toString('hex')}`;
  const canonical = buildOpenRequestCanonicalString({
    method: input.method,
    uri: input.uri,
    timestamp,
    nonce,
    query: input.query,
    body: input.body,
  });
  const signature = createHmac('sha256', Buffer.from(input.appSecret, 'utf8'))
    .update(canonical, 'utf8')
    .digest('base64');

  return {
    headers: {
      'X-App-Key': input.appKey,
      'X-Timestamp': timestamp,
      'X-Nonce': nonce,
      'X-Signature': signature,
    },
    canonical,
    timestamp,
    nonce,
    signature,
  };
}

/**
 * 解析 {@code X-Webhook-Signature} 签名头（格式：{@code t=<unix_sec>,v1=<hex>[,v0=<hex>]}），
 * 存在重复键、空段或未知键时返回 `null`。
 *
 * @param header 原始签名头文本
 * @return 结构化时间戳与主/副十六进制摘要；非法返回 `null`
 */
export function parseWebhookSignatureHeader(header: string): ParsedWebhookSignatureHeader | null {
  if (!header || !header.trim()) {
    return null;
  }
  const parts = header.trim().split(',');
  let timestamp: number | undefined;
  let v1: string | undefined;
  let v0: string | undefined;

  for (const part of parts) {
    const trimmed = part.trim();
    const eqIndex = trimmed.indexOf('=');
    if (eqIndex <= 0 || eqIndex === trimmed.length - 1) {
      return null;
    }
    const key = trimmed.slice(0, eqIndex).trim();
    const val = trimmed.slice(eqIndex + 1).trim();
    if (!key || !val) {
      return null;
    }
    if (key === 't') {
      if (timestamp !== undefined || !/^\d+$/.test(val)) {
        return null;
      }
      const parsed = Number.parseInt(val, 10);
      if (!Number.isSafeInteger(parsed) || parsed < 0) {
        return null;
      }
      timestamp = parsed;
    } else if (key === 'v1') {
      if (v1 !== undefined) {
        return null;
      }
      v1 = val;
    } else if (key === 'v0') {
      if (v0 !== undefined) {
        return null;
      }
      v0 = val;
    } else {
      return null;
    }
  }

  if (timestamp === undefined || (v1 === undefined && v0 === undefined)) {
    return null;
  }
  return { timestamp, v1, v0 };
}

/**
 * 计算出站 Webhook 小写十六进制 HMAC-SHA256 签名（对齐 {@code WebhookSigner}: `{t}.{webhookId}.{rawBody}`）。
 *
 * @param timestamp Unix 秒级时间戳
 * @param webhookId 出站请求头中的 {@code X-Webhook-Id}
 * @param rawBody   原始请求体字符串或字节缓冲区
 * @param secret    明文 Webhook 签名密钥（`whsec_*`）
 * @return 小写十六进制 HMAC-SHA256 摘要
 */
export function computeWebhookSignatureHex(
  timestamp: number,
  webhookId: string,
  rawBody: string | Buffer,
  secret: string,
): string {
  const prefixBuf = Buffer.from(`${timestamp}.${webhookId.trim()}.`, 'utf8');
  const bodyBuf = typeof rawBody === 'string' ? Buffer.from(rawBody, 'utf8') : rawBody;
  const canonicalBytes = Buffer.concat([prefixBuf, bodyBuf]);
  return createHmac('sha256', Buffer.from(secret, 'utf8')).update(canonicalBytes).digest('hex');
}

function verifyHexConstantTime(expectedHex: string, candidateHex: string): boolean {
  const a = Buffer.from(expectedHex.trim().toLowerCase(), 'utf8');
  const b = Buffer.from(candidateHex.trim().toLowerCase(), 'utf8');
  if (a.length === 0 || a.length !== b.length) {
    return false;
  }
  return timingSafeEqual(a, b);
}

/**
 * 使用常量时间比对校验出站 Webhook 请求签名与防重放时间戳（支持单密钥 `v1` 与宽限双密钥 `v1`/`v0`）。
 *
 * @param input 原始体、请求头、候选密钥集合与容差秒数（默认 300s；传 0 跳过时效检查）
 * @return 验签结果与命中的签名版本
 */
export function verifyWebhookSignature(
  input: VerifyWebhookSignatureInput,
): VerifyWebhookSignatureResult {
  const nonBlankSecrets = input.secrets.filter((s) => typeof s === 'string' && s.trim().length > 0);
  if (nonBlankSecrets.length === 0) {
    return { valid: false, reason: 'EMPTY_SECRETS' };
  }
  if (!input.webhookId.trim() || !input.timestampHeader.trim() || !input.signatureHeader.trim()) {
    return { valid: false, reason: 'MISSING_HEADER' };
  }
  if (!/^\d+$/.test(input.timestampHeader.trim())) {
    return { valid: false, reason: 'INVALID_HEADER_FORMAT' };
  }
  const headerTs = Number.parseInt(input.timestampHeader.trim(), 10);
  const parsed = parseWebhookSignatureHeader(input.signatureHeader);
  if (!parsed) {
    return { valid: false, reason: 'INVALID_HEADER_FORMAT' };
  }
  if (headerTs !== parsed.timestamp) {
    return { valid: false, timestamp: parsed.timestamp, reason: 'TIMESTAMP_MISMATCH' };
  }
  const tolerance = input.toleranceSeconds ?? 300;
  if (tolerance > 0) {
    const nowSec = input.nowEpochSeconds ?? Math.floor(Date.now() / 1000);
    if (Math.abs(nowSec - parsed.timestamp) > tolerance) {
      return { valid: false, timestamp: parsed.timestamp, reason: 'TIMESTAMP_EXPIRED' };
    }
  }

  let matchedV1 = false;
  let matchedV0 = false;
  for (const secret of nonBlankSecrets) {
    const expectedHex = computeWebhookSignatureHex(
      parsed.timestamp,
      input.webhookId,
      input.rawBody,
      secret,
    );
    if (parsed.v1 && verifyHexConstantTime(expectedHex, parsed.v1)) {
      matchedV1 = true;
    }
    if (parsed.v0 && verifyHexConstantTime(expectedHex, parsed.v0)) {
      matchedV0 = true;
    }
  }

  if (matchedV1) {
    return { valid: true, matchedVersion: 'v1', timestamp: parsed.timestamp };
  }
  if (matchedV0) {
    return { valid: true, matchedVersion: 'v0', timestamp: parsed.timestamp };
  }
  return { valid: false, timestamp: parsed.timestamp, reason: 'SIGNATURE_MISMATCH' };
}

/**
 * 断言 `ext=off` 纯内核关闭态下 `ext-open-platform` 入站与管理端接口均被拒绝或未挂载。
 *
 * @param probe HTTP 状态码与可选 `Result<T>.code`
 * @param mode  路由模式（`'open'` 允许 404/401/116001；`'gateway-anon'` 要求 401；`'admin'` 要求 404/116001）
 * @param label 断言上下文描述
 */
export function assertOpenPlatformEndpointRejectedExtOff(
  probe: { status: number; code?: number; msg?: string },
  mode: 'open' | 'admin' | 'gateway-anon',
  label: string,
): void {
  const effectiveCode = probe.code ?? probe.status;
  if (mode === 'gateway-anon') {
    if (probe.status !== 401 && effectiveCode !== 401) {
      throw new Error(
        `${label} 在 ext=off Gateway 匿名模式下应返回 401，实际 HTTP=${probe.status} code=${String(probe.code)}`,
      );
    }
    return;
  }
  if (mode === 'open') {
    const allowed = new Set<number>([404, 401, EXT_OPEN_PLATFORM_ERROR_CODES.EXTENSION_DISABLED]);
    if (!allowed.has(probe.status) && !allowed.has(effectiveCode)) {
      throw new Error(
        `${label} 在 ext=off 模式下应拒绝放行（404/401/116001），实际 HTTP=${probe.status} code=${String(probe.code)}`,
      );
    }
    return;
  }
  const allowedAdmin = new Set<number>([404, EXT_OPEN_PLATFORM_ERROR_CODES.EXTENSION_DISABLED]);
  if (!allowedAdmin.has(probe.status) && !allowedAdmin.has(effectiveCode)) {
    throw new Error(
      `${label} 在 ext=off 模式下管理端端点应未挂载或拒绝（404/116001），实际 HTTP=${probe.status} code=${String(probe.code)}`,
    );
  }
}

/**
 * 断言扩展开启后 `GET /admin/auth/info` 返回的 `enabledExtensions` 包含 `'open-platform'`。
 *
 * @param profile 用户摘要响应对象
 * @param label   上下文标识
 */
export function assertAdminProfileExtOpenPlatformOn(
  profile: { enabledExtensions?: readonly string[] },
  label: string,
): void {
  const exts = Array.isArray(profile.enabledExtensions) ? profile.enabledExtensions : [];
  if (!exts.includes('open-platform')) {
    throw new Error(
      `${label} enabledExtensions 应包含 "open-platform"，实际=[${exts.join(', ')}]`,
    );
  }
}

function hasOpenPlatformRouteNode(nodes: readonly RouteMenuResponse[]): boolean {
  for (const node of nodes) {
    if (
      node.path === '/ext/open-platform' ||
      node.path === 'ext/open-platform' ||
      node.component === 'ext/open-platform/index'
    ) {
      return true;
    }
    if (Array.isArray(node.children) && hasOpenPlatformRouteNode(node.children)) {
      return true;
    }
  }
  return false;
}

/**
 * 断言已授权租户管理员动态路由树包含 `55000 开放平台`（`/ext/open-platform`）。
 *
 * @param nodes 路由菜单树
 * @param label 上下文标识
 */
export function assertMenuTreeHasOpenPlatform(
  nodes: readonly RouteMenuResponse[],
  label: string,
): void {
  if (!hasOpenPlatformRouteNode(nodes)) {
    throw new Error(`${label} 动态路由树应包含开放平台菜单 (/ext/open-platform)`);
  }
}

/**
 * 断言数据库中存储的 `app_secret` / `webhook_secret` 必须经过 AES 加密落库，严禁残留明文或前缀。
 *
 * @param cipherInDb     数据库列值
 * @param plaintext      一次性签发明文密钥
 * @param forbiddenPrefix 禁止出现的明文前缀（`sk_` 或 `whsec_`）
 * @param label          上下文标识
 */
export function assertSecretEncryptedInDb(
  cipherInDb: string | null | undefined,
  plaintext: string,
  forbiddenPrefix: 'sk_' | 'whsec_',
  label: string,
): void {
  if (!cipherInDb || !cipherInDb.trim()) {
    throw new Error(`${label} 数据库密文列不得为空`);
  }
  if (cipherInDb === plaintext) {
    throw new Error(`${label} 严禁以明文形式存储密钥`);
  }
  if (cipherInDb.startsWith(forbiddenPrefix)) {
    throw new Error(`${label} 数据库密文仍以 "${forbiddenPrefix}" 开头，疑似未触发 StrictEncrypt 加密`);
  }
}

/**
 * 断言入站调用审计日志严格脱敏，不包含应用签名密钥原文或敏感签名特征。
 *
 * @param row              数据库 `ext_open_call_log` 行记录
 * @param forbiddenSecrets 不得泄漏进错误摘要的明文密钥集合
 * @param label            上下文标识
 */
export function assertOpenCallLogDesensitized(
  row: Pick<OpenCallLogDbRow, 'error_msg' | 'request_path' | 'http_status' | 'biz_code'>,
  forbiddenSecrets: readonly string[],
  label: string,
): void {
  const errMsg = row.error_msg ?? '';
  for (const secret of forbiddenSecrets) {
    if (secret && errMsg.includes(secret)) {
      throw new Error(`${label} 调用日志 error_msg 不得泄漏密钥明文`);
    }
  }
}

/**
 * 断言 `system.user.deleted` 出站 Webhook 信封严格遵循 `v1` 契约与零 PII 最小骨架（仅含 `{ userId }`）。
 *
 * @param parsedBody       解析后的 JSON 信封对象
 * @param expectedUserId   被删除用户主键
 * @param expectedTenantId 所属工作租户主键
 * @param label            上下文标识
 */
export function assertWebhookUserDeletedEnvelopeZeroPii(
  parsedBody: unknown,
  expectedUserId: string,
  expectedTenantId: string,
  label: string,
): void {
  if (!parsedBody || typeof parsedBody !== 'object' || Array.isArray(parsedBody)) {
    throw new Error(`${label} Webhook 事件载荷必须为 JSON 对象`);
  }
  const env = parsedBody as Record<string, unknown>;
  if (typeof env.eventId !== 'string' || !env.eventId.startsWith('evt_')) {
    throw new Error(`${label} eventId 格式非法，实际=${String(env.eventId)}`);
  }
  if (env.eventType !== 'system.user.deleted') {
    throw new Error(`${label} eventType 应为 system.user.deleted，实际=${String(env.eventType)}`);
  }
  if (env.apiVersion !== 'v1') {
    throw new Error(`${label} apiVersion 应为 v1，实际=${String(env.apiVersion)}`);
  }
  if (String(env.tenantId ?? '') !== String(expectedTenantId)) {
    throw new Error(
      `${label} tenantId 应为 ${expectedTenantId}，实际=${String(env.tenantId)}`,
    );
  }
  const data = env.data;
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new Error(`${label} data 字段必须为对象`);
  }
  const dataKeys = Object.keys(data as Record<string, unknown>);
  if (dataKeys.length !== 1 || dataKeys[0] !== 'userId') {
    throw new Error(
      `${label} system.user.deleted 严禁携带 PII 字段，data 键集合必须严格为 ["userId"]，实际=[${dataKeys.join(', ')}]`,
    );
  }
  const actualUserId = String((data as Record<string, unknown>).userId ?? '');
  if (actualUserId !== String(expectedUserId)) {
    throw new Error(
      `${label} data.userId 应为 ${expectedUserId}，实际=${actualUserId}`,
    );
  }
}
