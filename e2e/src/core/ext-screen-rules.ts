import { createHash } from 'node:crypto';
import type { RouteMenuResponse } from '../clients/api-client';

/**
 * `ext-screen` 实时数据大屏纯领域规则、身份防泄露与 DB/Redis 零明文断言工具：
 * 1:1 对齐后端 {@code ExtScreenResultCode}（`117001~117020`）、`56000~56007` 菜单种子、
 * `GET /public/ext/screen/shares/{shareToken}/meta` 最小零泄露契约、`ScreenExportVO` 脱敏载体，
 * 以及 `ext_screen_share` 与 Redis `solid:ext:screen:*` 零明文持久化不变量。
 *
 * @author Ateng
 * @since 2026-12-12
 */

export const EXT_SCREEN_ERROR_CODES = {
  SCREEN_EXTENSION_DISABLED: 117001,
  SCREEN_NOT_FOUND: 117002,
  SCREEN_NOT_PUBLISHED: 117003,
  SCREEN_OFFLINE: 117004,
  SCREEN_CODE_EXISTS: 117005,
  SCREEN_SCHEMA_INVALID: 117006,
  SCREEN_METRIC_NOT_ALLOWED: 117007,
  SCREEN_METRIC_QUERY_FAILED: 117008,
  SCREEN_SHARE_LIMIT_EXCEEDED: 117009,
  SCREEN_SHARE_NOT_FOUND: 117010,
  SCREEN_SHARE_REVOKED: 117011,
  SCREEN_SHARE_EXPIRED: 117012,
  SCREEN_SHARE_PASSCODE_INVALID: 117013,
  SCREEN_SHARE_PASSCODE_LOCKED: 117014,
  SCREEN_SHARE_ACCESS_TOKEN_INVALID: 117015,
  SCREEN_TENANT_UNAVAILABLE: 117016,
  SCREEN_REALTIME_DISABLED: 117017,
  SCREEN_DRAFT_DISCARD_FORBIDDEN: 117018,
  SCREEN_IMPORT_INVALID: 117019,
  SCREEN_VERSION_CONFLICT: 117020,
} as const;

export const SCREEN_MENU_IDS = [
  '56000',
  '56001',
  '56002',
  '56003',
  '56004',
  '56005',
  '56006',
  '56007',
] as const;

export const SCREEN_DEMO_METRIC_CODES = [
  'demo.realtime_kpi',
  'demo.traffic_trend',
  'demo.channel_share',
  'demo.system_load',
] as const;

export const PUBLIC_SCREEN_META_ALLOWED_KEYS = new Set<string>([
  'shareName',
  'screenName',
  'passcodeRequired',
  'canvasWidth',
  'canvasHeight',
  'themeCode',
]);

export interface ScreenShareDbRow extends Record<string, unknown> {
  id: string;
  tenant_id: string | number;
  screen_id: string | number;
  share_name: string;
  token_hash: string;
  token_prefix: string;
  passcode_required: number;
  passcode_hash: string | null;
  revoked: number;
  deleted: string | number;
}

export interface ParsedScreenWsFrame {
  event?: string;
  type?: string;
  data?: Record<string, unknown>;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * 计算原始字符串 UTF-8 字节的小写 64 位十六进制 SHA-256 摘要（对齐后端 `DigestUtil.sha256Hex`）。
 *
 * @param raw 原始输入字符串
 * @return 小写十六进制 SHA-256 摘要
 */
export function sha256HexLower(raw: string): string {
  return createHash('sha256').update(Buffer.from(raw, 'utf8')).digest('hex').toLowerCase();
}

/**
 * 构造后端受控屏幕订阅群组唯一标识 `screen:{tenantId}:{screenId}:{published|draft}`。
 *
 * @param tenantId 工作租户 ID
 * @param screenId 大屏 ID
 * @param mode     运行模式（`published` 或 `draft`）
 * @return 规范群组标识
 */
export function buildScreenGroupId(
  tenantId: string,
  screenId: string,
  mode: 'published' | 'draft',
): string {
  return `screen:${tenantId.trim()}:${screenId.trim()}:${mode}`;
}

/**
 * 断言 `ext=off` 纯内核关闭态下 `ext-screen` 管理端、公开投屏及 Cloud 网关匿名访问均被拒绝或未挂载。
 *
 * @param probe HTTP 状态码与可选 `Result<T>.code`
 * @param mode  路由视角（`'public'` 允许 404/401/117001；`'gateway-anon'` 要求 401；`'admin'` 要求 404/117001）
 * @param label 报错上下文描述
 */
export function assertScreenEndpointRejectedExtOff(
  probe: { status: number; code?: number; msg?: string },
  mode: 'public' | 'admin' | 'gateway-anon',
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
  if (mode === 'public') {
    const allowed = new Set<number>([404, 401, EXT_SCREEN_ERROR_CODES.SCREEN_EXTENSION_DISABLED]);
    if (!allowed.has(probe.status) && !allowed.has(effectiveCode)) {
      throw new Error(
        `${label} 在 ext=off 模式下应拒绝放行（404/401/117001），实际 HTTP=${probe.status} code=${String(probe.code)}`,
      );
    }
    return;
  }
  const allowedAdmin = new Set<number>([404, EXT_SCREEN_ERROR_CODES.SCREEN_EXTENSION_DISABLED]);
  if (!allowedAdmin.has(probe.status) && !allowedAdmin.has(effectiveCode)) {
    throw new Error(
      `${label} 在 ext=off 模式下管理端端点应未挂载或拒绝（404/117001），实际 HTTP=${probe.status} code=${String(probe.code)}`,
    );
  }
}

/**
 * 断言扩展开启且授权生效时 `GET /admin/auth/info` 返回的 `enabledExtensions` 包含 `'screen'`。
 */
export function assertAdminProfileExtScreenOn(
  profile: { enabledExtensions?: readonly string[] },
  label: string,
): void {
  const exts = Array.isArray(profile.enabledExtensions)
    ? profile.enabledExtensions.map((item) => item.trim().toLowerCase())
    : [];
  if (!exts.includes('screen')) {
    throw new Error(`${label} enabledExtensions 应包含 "screen"，实际=[${exts.join(', ')}]`);
  }
}

/**
 * 断言关闭态或未购套餐视角下 `enabledExtensions` 不得暴露 `'screen'`。
 */
export function assertAdminProfileExcludesScreen(
  profile: { enabledExtensions?: readonly string[] },
  label: string,
): void {
  const exts = Array.isArray(profile.enabledExtensions)
    ? profile.enabledExtensions.map((item) => item.trim().toLowerCase())
    : [];
  if (exts.includes('screen')) {
    throw new Error(`${label} 意外暴露了扩展 "screen": [${exts.join(', ')}]`);
  }
}

function collectScreenMenuNodes(
  nodes: readonly RouteMenuResponse[],
  matched: RouteMenuResponse[] = [],
): RouteMenuResponse[] {
  for (const node of nodes) {
    const pathVal = typeof node.path === 'string' ? node.path.trim().toLowerCase() : '';
    const compVal = typeof node.component === 'string' ? node.component.trim().toLowerCase() : '';
    const permsVal = typeof node.perms === 'string' ? node.perms.trim().toLowerCase() : '';
    if (
      pathVal === '/ext/screen' ||
      pathVal === 'ext/screen' ||
      pathVal.startsWith('/ext/screen/') ||
      compVal.startsWith('ext/screen/') ||
      permsVal.startsWith('ext:screen:')
    ) {
      matched.push(node);
    }
    if (Array.isArray(node.children) && node.children.length > 0) {
      collectScreenMenuNodes(node.children, matched);
    }
  }
  return matched;
}

/**
 * 断言已授权租户管理员动态路由树包含 `56000 实时大屏`（`/ext/screen`）。
 */
export function assertMenuTreeHasScreen(
  nodes: readonly RouteMenuResponse[],
  label: string,
): void {
  if (collectScreenMenuNodes(nodes).length === 0) {
    throw new Error(`${label} 动态路由树应包含实时大屏菜单 (/ext/screen)`);
  }
}

/**
 * 断言未授权或关闭态动态路由树严禁出现 `/ext/screen` 或 `ext:screen:*` 节点。
 */
export function assertMenuTreeExcludesScreen(
  nodes: readonly RouteMenuResponse[],
  label: string,
): void {
  const matched = collectScreenMenuNodes(nodes);
  if (matched.length > 0) {
    throw new Error(
      `${label} 意外暴露了实时大屏菜单/权限节点: ${JSON.stringify(matched.map((m) => m.path ?? m.perms ?? m.title))}`,
    );
  }
}

/**
 * 断言未解锁前 `GET /public/ext/screen/shares/{shareToken}/meta` 严格遵守最小白名单，
 * 绝不泄露画布 `schema`、卡片列表、`metrics`、业务数据或内部凭证字段。
 */
export function assertPublicMetaZeroLeak(meta: unknown, label: string): void {
  if (!isPlainObject(meta)) {
    throw new Error(`${label} meta 响应载荷必须为 JSON 对象`);
  }
  const unexpectedKeys = Object.keys(meta).filter((key) => !PUBLIC_SCREEN_META_ALLOWED_KEYS.has(key));
  if (unexpectedKeys.length > 0) {
    throw new Error(
      `${label} 未解锁 meta 存在越界字段泄漏: [${unexpectedKeys.join(', ')}]`,
    );
  }
  if (typeof meta.shareName !== 'string' || !meta.shareName.trim()) {
    throw new Error(`${label} meta 缺少非空 shareName`);
  }
  if (typeof meta.screenName !== 'string' || !meta.screenName.trim()) {
    throw new Error(`${label} meta 缺少非空 screenName`);
  }
  if (typeof meta.passcodeRequired !== 'boolean') {
    throw new Error(`${label} meta 缺少布尔字段 passcodeRequired`);
  }
  if (typeof meta.canvasWidth !== 'number' || typeof meta.canvasHeight !== 'number') {
    throw new Error(`${label} meta 缺少数值画布尺寸 canvasWidth/canvasHeight`);
  }
  if (typeof meta.themeCode !== 'string' || !meta.themeCode.trim()) {
    throw new Error(`${label} meta 缺少非空 themeCode`);
  }
}

/**
 * 断言数据库 `ext_screen_share` 记录绝不存任何明文分享令牌或明文查看口令：
 * `token_hash` 须等于 64 位 SHA-256 摘要，`token_prefix` 仅保留前缀，`passcode_hash` 不包含原口令。
 */
export function assertShareRowZeroPlaintextInDb(
  row: ScreenShareDbRow | null | undefined,
  plaintextShareToken: string,
  plaintextPasscode: string | undefined,
  label: string,
): void {
  if (!row) {
    throw new Error(`${label} 数据库中未查询到对应 ext_screen_share 记录`);
  }
  const expectedHash = sha256HexLower(plaintextShareToken);
  if (row.token_hash !== expectedHash || row.token_hash === plaintextShareToken) {
    throw new Error(
      `${label} ext_screen_share.token_hash 未正确存储 SHA-256 摘要: actual=${String(row.token_hash)}`,
    );
  }
  if (!row.token_prefix || row.token_prefix.includes(plaintextShareToken)) {
    throw new Error(`${label} ext_screen_share.token_prefix 不得包含完整明文令牌`);
  }
  if (plaintextPasscode && plaintextPasscode.trim()) {
    if (Number(row.passcode_required) !== 1) {
      throw new Error(`${label} 有口令分享的 passcode_required 应为 1`);
    }
    if (!row.passcode_hash || !row.passcode_hash.trim()) {
      throw new Error(`${label} 有口令分享的 passcode_hash 不得为空`);
    }
    if (
      row.passcode_hash === plaintextPasscode ||
      row.passcode_hash.includes(plaintextPasscode)
    ) {
      throw new Error(`${label} 严禁在 ext_screen_share.passcode_hash 中持久化口令明文`);
    }
  }
}

/**
 * 断言扫描到的 `solid:ext:screen:share:*` Redis 键与值严禁包含任何明文投屏令牌、明文口令或明文 `sat_*` 访问凭证。
 */
export function assertRedisValuesZeroPlaintext(
  entries: ReadonlyArray<{ key: string; value: string }>,
  forbiddenPlaintexts: readonly string[],
  label: string,
): void {
  for (const entry of entries) {
    for (const secret of forbiddenPlaintexts) {
      if (!secret) {
        continue;
      }
      if (entry.key.includes(secret) || entry.value.includes(secret)) {
        throw new Error(
          `${label} Redis 键/值疑似残留明文凭据 (key=${entry.key})`,
        );
      }
    }
  }
}

/**
 * 断言运行态 / 公开投屏 WebSocket 建连 URL 严格仅携带 `rtkt_` 一次性短票据，
 * 严禁携带或泄露后台主会话 `satoken-admin`、`X-Tenant-Id` 等静态凭据。
 */
export function assertWsUrlZeroSessionLeak(
  wsUrl: string,
  adminToken: string | undefined,
  label: string,
  expectedPathSuffix?: '/admin/ext/screen/ws' | '/public/ext/screen/ws',
): void {
  let parsed: URL;
  try {
    parsed = new URL(wsUrl);
  } catch {
    throw new Error(`${label} WebSocket URL 非法: ${wsUrl}`);
  }
  if (expectedPathSuffix && !parsed.pathname.endsWith(expectedPathSuffix)) {
    throw new Error(
      `${label} WebSocket 路径应以 ${expectedPathSuffix} 结尾，实际=${parsed.pathname}`,
    );
  }
  const ticket = parsed.searchParams.get('ticket') || parsed.searchParams.get('ws_ticket') || '';
  if (!ticket.startsWith('rtkt_')) {
    throw new Error(`${label} WebSocket URL 缺少合法 rtkt_ 短票据参数: ${wsUrl}`);
  }
  const lowerUrl = wsUrl.toLowerCase();
  if (lowerUrl.includes('satoken') || lowerUrl.includes('x-tenant-id')) {
    throw new Error(`${label} WebSocket URL 严禁包含 satoken 或 X-Tenant-Id: ${wsUrl}`);
  }
  if (adminToken && wsUrl.includes(adminToken)) {
    throw new Error(`${label} WebSocket URL 严禁泄露管理员会话令牌`);
  }
}

/**
 * 断言 `realtime-enabled=false` 时调用 WS 短票据接口被 `117017` / `400` / `403` / `404` 拒绝。
 */
export function assertScreenWsDisabledRejected(
  probe: { status: number; code?: number; msg?: string },
  label: string,
): void {
  const effectiveCode = probe.code ?? probe.status;
  const allowed = new Set<number>([
    EXT_SCREEN_ERROR_CODES.SCREEN_REALTIME_DISABLED,
    400,
    403,
    404,
  ]);
  if (!allowed.has(probe.status) && !allowed.has(effectiveCode)) {
    throw new Error(
      `${label} 在 realtime=false 下应拒绝签发 WS 票据（117017），实际 HTTP=${probe.status} code=${String(probe.code)} msg=${String(probe.msg)}`,
    );
  }
}

/**
 * 断言导出的 `ScreenExportVO` JSON 载体遵循标准脱敏可移植契约，且不含任何租户/分享密钥字段。
 */
export function assertScreenExportSanitized(
  exported: unknown,
  expectedScreenCode: string,
  label: string,
): void {
  if (!isPlainObject(exported)) {
    throw new Error(`${label} 导出载体必须为 JSON 对象`);
  }
  if (exported.format !== 'ateng-solid-screen') {
    throw new Error(`${label} 导出 format 应为 ateng-solid-screen，实际=${String(exported.format)}`);
  }
  if (exported.schemaVersion !== 1) {
    throw new Error(`${label} schemaVersion 应为 1，实际=${String(exported.schemaVersion)}`);
  }
  if (exported.screenCode !== expectedScreenCode) {
    throw new Error(
      `${label} screenCode 应为 ${expectedScreenCode}，实际=${String(exported.screenCode)}`,
    );
  }
  const schema = exported.schema;
  if (!isPlainObject(schema) || schema.version !== 1) {
    throw new Error(`${label} 导出 schema.version 必须为 1`);
  }
  const canvas = schema.canvas;
  if (!isPlainObject(canvas) || canvas.columns !== 24) {
    throw new Error(`${label} 导出 schema.canvas.columns 必须为 24`);
  }
  if (!Array.isArray(schema.widgets) || schema.widgets.length === 0) {
    throw new Error(`${label} 导出 schema.widgets 不得为空`);
  }
  const serialized = JSON.stringify(exported).toLowerCase();
  for (const forbiddenKey of [
    '"tenantid"',
    '"tenant_id"',
    '"tokenhash"',
    '"passcodehash"',
    '"sharetoken"',
    '"shareaccesstoken"',
    'satoken',
  ]) {
    if (serialized.includes(forbiddenKey)) {
      throw new Error(`${label} 导出载体疑似泄露敏感或租户绑定标识: ${forbiddenKey}`);
    }
  }
}

/**
 * 解析 WebSocket 下行文本帧（自动忽略纯心跳 `'pong'`）。
 */
export function parseScreenWsFrame(raw: string): ParsedScreenWsFrame | null {
  const trimmed = raw.trim();
  if (!trimmed || trimmed === 'pong') {
    return null;
  }
  try {
    const parsed = JSON.parse(trimmed) as unknown;
    if (!isPlainObject(parsed)) {
      return null;
    }
    const event = typeof parsed.event === 'string' ? parsed.event : undefined;
    const type = typeof parsed.type === 'string' ? parsed.type : undefined;
    const data = isPlainObject(parsed.data) ? parsed.data : undefined;
    return {
      ...(event !== undefined ? { event } : {}),
      ...(type !== undefined ? { type } : {}),
      ...(data !== undefined ? { data } : {}),
    };
  } catch {
    return null;
  }
}
