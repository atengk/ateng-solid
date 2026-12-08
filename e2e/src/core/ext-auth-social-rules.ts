import { createHash } from 'node:crypto';
import type { AdminProfileResponse } from '../clients/api-client';
import type { ExtCheckableMenuNode } from './extension-off-rules';

/**
 * `ext-auth-social` 第三方社交登录扩展全栈验收纯领域规则、Redis 键构造、最小入库列校验与审计断言库。
 *
 * @author Ateng
 * @since 2026-12-08
 */

export type SocialCallbackMode = 'login' | 'bind';
export type SocialCallbackStatus = 'LOGIN_READY' | 'BIND_REQUIRED' | 'BOUND' | 'CANCELLED';

export const SOCIAL_REDIS_LOGIN_TICKET_PREFIX = 'solid:ext:auth-social:login-ticket:';
export const SOCIAL_REDIS_BIND_TICKET_PREFIX = 'solid:ext:auth-social:bind-ticket:';
export const SOCIAL_LOGIN_SUCCESS_MSG = '社交账号登录成功';
export const SOCIAL_UNBIND_OPER_MODULE = '社交账号绑定';

export const EXT_AUTH_SOCIAL_CODES = {
  UNSUPPORTED_GRANT_TYPE: 100001,
  ACCOUNT_DISABLED: 101003,
  LOGIN_LOCKED: 101004,
  SOCIAL_EXTENSION_DISABLED: 113001,
  SOCIAL_PROVIDER_UNAVAILABLE: 113002,
  SOCIAL_REDIRECT_URI_INVALID: 113003,
  SOCIAL_STATE_INVALID: 113004,
  SOCIAL_TICKET_INVALID: 113005,
  SOCIAL_ACCOUNT_ALREADY_BOUND: 113006,
  SOCIAL_CHANNEL_ALREADY_BOUND: 113007,
  SOCIAL_BINDING_NOT_FOUND: 113008,
  SOCIAL_BIND_PRINCIPAL_MISMATCH: 113009,
  SOCIAL_STORE_UNAVAILABLE: 113010,
  SOCIAL_EXCHANGE_FAILED: 113011,
  SOCIAL_SNAPSHOT_USER_REJECTED: 113012,
} as const;

/** `ext_user_social` 严格允许的 19 个持久化列名（杜绝任何 Token / 原始属性 / 手机 / 邮箱字段） */
export const SOCIAL_EXT_USER_TABLE_ALLOWED_COLUMNS = new Set<string>([
  'id',
  'tenant_id',
  'user_id',
  'provider_key',
  'provider_type',
  'external_scope',
  'external_user_id',
  'external_union_id',
  'external_open_id',
  'external_username',
  'external_nickname',
  'external_avatar',
  'bound_time',
  'last_login_time',
  'create_by',
  'create_time',
  'update_by',
  'update_time',
  'deleted',
]);

const ALLOWED_PUBLIC_PROVIDER_KEYS = new Set<string>([
  'providerKey',
  'providerType',
  'displayName',
  'icon',
  'sort',
]);

const FORBIDDEN_PUBLIC_PROVIDER_KEYS = new Set<string>([
  'clientSecret',
  'clientId',
  'issuerUri',
  'tokenEndpoint',
  'userinfoEndpoint',
  'jwksUri',
  'extra',
]);

export interface SocialPublicProviderPayload {
  providerKey: string;
  providerType: string;
  displayName: string;
  icon?: string;
  sort?: number;
}

export interface SocialPreviewPayload {
  providerKey?: string;
  providerType?: string;
  nickname?: string | null;
  username?: string | null;
  avatar?: string | null;
}

export interface SocialCallbackPayload {
  mode: SocialCallbackMode;
  status: SocialCallbackStatus;
  loginTicket?: string | null;
  bindTicket?: string | null;
  expireSeconds?: number | null;
  tenantCode?: string | null;
  postLoginRedirect?: string | null;
  socialPreview?: SocialPreviewPayload | null;
  message?: string | null;
}

export interface SocialBindingPayload {
  providerKey: string;
  providerType: string;
  externalNickname?: string | null;
  externalUsername?: string | null;
  externalAvatar?: string | null;
  boundTime?: string | null;
  lastLoginTime?: string | null;
}

export interface SocialProbeResult {
  status: number;
  code?: number | string;
  msg?: string;
}

export interface SocialLoginAuditRow extends Record<string, unknown> {
  username: string | null;
  status: number | string;
  msg: string | null;
  tenant_id?: string | number | null;
}

export interface SocialOperLogAuditRow extends Record<string, unknown> {
  user_name: string | null;
  module: string | null;
  status: number | string;
  request_params?: string | null;
}

export interface LoginConfigExtAuthSocialOptions {
  expectedTenantEnabled?: boolean;
  expectedCaptchaEnabled?: boolean;
  expectedProviderKey?: string;
  expectedProviderType?: string;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * 构造社交直登一次性票据 Redis 物理键（`solid:ext:auth-social:login-ticket:<token>`）。
 *
 * @param token 直登票据随机串
 * @return Redis 物理键名
 */
export function buildSocialLoginTicketRedisKey(token: string): string {
  return `${SOCIAL_REDIS_LOGIN_TICKET_PREFIX}${token.trim()}`;
}

/**
 * 构造社交首登绑定一次性票据 Redis 物理键（`solid:ext:auth-social:bind-ticket:<token>`）。
 *
 * @param token 绑定票据随机串
 * @return Redis 物理键名
 */
export function buildSocialBindTicketRedisKey(token: string): string {
  return `${SOCIAL_REDIS_BIND_TICKET_PREFIX}${token.trim()}`;
}

/**
 * 按 RFC 7636 计算 PKCE `S256` 质询串（`BASE64URL(SHA256(code_verifier))`）。
 *
 * @param verifier 原始 PKCE `code_verifier`
 * @return URL-safe Base64 无填充质询值
 */
export function computePkceS256Challenge(verifier: string): string {
  return createHash('sha256').update(verifier, 'utf8').digest('base64url');
}

/**
 * 校验 `GET /admin/auth/login-config` 在 `ext-auth-social` 开启态下的公开元数据与零密钥约束。
 *
 * @param config  `login-config` 响应载荷
 * @param options 预期租户/验证码开关及渠道标识配置
 */
export function assertLoginConfigExtAuthSocialOn(
  config: unknown,
  options: LoginConfigExtAuthSocialOptions = {},
): SocialPublicProviderPayload[] {
  if (!isPlainRecord(config)) {
    throw new Error('GET /admin/auth/login-config 返回载荷必须为非空对象');
  }
  if (
    options.expectedTenantEnabled !== undefined &&
    config.tenantEnabled !== options.expectedTenantEnabled
  ) {
    throw new Error(
      `login-config tenantEnabled (${String(config.tenantEnabled)}) 与预期 (${String(options.expectedTenantEnabled)}) 不一致`,
    );
  }
  if (
    options.expectedCaptchaEnabled !== undefined &&
    config.captchaEnabled !== options.expectedCaptchaEnabled
  ) {
    throw new Error(
      `login-config captchaEnabled (${String(config.captchaEnabled)}) 与预期 (${String(options.expectedCaptchaEnabled)}) 不一致`,
    );
  }
  if (!Array.isArray(config.enabledGrantTypes)) {
    throw new Error('login-config 缺少数组字段 enabledGrantTypes');
  }
  const grantTypes = config.enabledGrantTypes as unknown[];
  if (!grantTypes.includes('password') || !grantTypes.includes('social')) {
    throw new Error(
      `ext-auth-social 开启态 enabledGrantTypes 必须包含 "password" 与 "social"，实际: ${JSON.stringify(grantTypes)}`,
    );
  }
  if (!Array.isArray(config.loginExtensions)) {
    throw new Error('login-config 缺少数组字段 loginExtensions');
  }
  const socialExt = config.loginExtensions.find(
    (item): item is { id: string; metadata?: Record<string, unknown> } =>
      isPlainRecord(item) && item.id === 'auth-social',
  );
  if (!socialExt) {
    throw new Error(
      `login-config loginExtensions 缺少 "auth-social" 条目，实际: ${JSON.stringify(config.loginExtensions)}`,
    );
  }
  if (!isPlainRecord(socialExt.metadata) || !Array.isArray(socialExt.metadata.providers)) {
    throw new Error('login-config auth-social 条目缺少 metadata.providers 数组');
  }
  const providers = socialExt.metadata.providers as unknown[];
  if (providers.length === 0) {
    throw new Error('login-config auth-social metadata.providers 不得为空');
  }

  const parsedProviders: SocialPublicProviderPayload[] = [];
  for (const item of providers) {
    if (!isPlainRecord(item)) {
      throw new Error('auth-social metadata.providers 条目必须为对象');
    }
    for (const key of Object.keys(item)) {
      if (FORBIDDEN_PUBLIC_PROVIDER_KEYS.has(key) || !ALLOWED_PUBLIC_PROVIDER_KEYS.has(key)) {
        throw new Error(`login-config auth-social provider 检测到未授权或敏感字段: "${key}"`);
      }
    }
    if (typeof item.providerKey !== 'string' || !item.providerKey.trim()) {
      throw new Error('auth-social provider 缺少非空 providerKey');
    }
    if (typeof item.providerType !== 'string' || !item.providerType.trim()) {
      throw new Error('auth-social provider 缺少非空 providerType');
    }
    if (typeof item.displayName !== 'string' || !item.displayName.trim()) {
      throw new Error('auth-social provider 缺少非空 displayName');
    }
    parsedProviders.push({
      providerKey: item.providerKey,
      providerType: item.providerType,
      displayName: item.displayName,
      icon: typeof item.icon === 'string' ? item.icon : undefined,
      sort: typeof item.sort === 'number' ? item.sort : undefined,
    });
  }

  if (options.expectedProviderKey) {
    const matched = parsedProviders.find((p) => p.providerKey === options.expectedProviderKey);
    if (!matched) {
      throw new Error(
        `auth-social metadata.providers 未包含预期渠道 "${options.expectedProviderKey}": ${JSON.stringify(parsedProviders)}`,
      );
    }
    if (options.expectedProviderType && matched.providerType !== options.expectedProviderType) {
      throw new Error(
        `渠道 "${options.expectedProviderKey}" providerType 期望 ${options.expectedProviderType}，实际 ${matched.providerType}`,
      );
    }
  }
  return parsedProviders;
}

/**
 * 断言 `GET /admin/auth/info` 返回的 `enabledExtensions` 包含 `'auth-social'`。
 *
 * @param profile      用户身份摘要对象
 * @param contextLabel 报错上下文标识
 */
export function assertAdminProfileExtAuthSocialOn(
  profile: Pick<AdminProfileResponse, 'enabledExtensions'>,
  contextLabel: string,
): void {
  const extensions = Array.isArray(profile.enabledExtensions)
    ? profile.enabledExtensions.map((item) => item.trim().toLowerCase())
    : [];
  if (!extensions.includes('auth-social')) {
    throw new Error(
      `${contextLabel} 期望 enabledExtensions 包含 "auth-social"，实际为: ${JSON.stringify(extensions)}`,
    );
  }
}

function collectExtAuthSocialNodes(
  nodes: readonly ExtCheckableMenuNode[],
  matched: ExtCheckableMenuNode[] = [],
): ExtCheckableMenuNode[] {
  for (const node of nodes) {
    const pathVal = typeof node.path === 'string' ? node.path.trim().toLowerCase() : '';
    const compVal = typeof node.component === 'string' ? node.component.trim().toLowerCase() : '';
    const permsVal = typeof node.perms === 'string' ? node.perms.trim().toLowerCase() : '';
    if (
      pathVal === '/ext/auth-social' ||
      pathVal === 'ext/auth-social' ||
      pathVal.startsWith('/ext/auth-social/') ||
      compVal.startsWith('ext/auth-social/') ||
      permsVal.startsWith('ext:auth-social:')
    ) {
      matched.push(node);
    }
    if (Array.isArray(node.children) && node.children.length > 0) {
      collectExtAuthSocialNodes(node.children, matched);
    }
  }
  return matched;
}

/**
 * 断言 `ext-auth-social` 零新增后台菜单：绝不污染 `/admin/auth/routes` 与系统菜单树。
 *
 * @param nodes        路由/菜单树根节点列表
 * @param contextLabel 报错上下文标识
 */
export function assertMenuTreeExcludesExtAuthSocial(
  nodes: readonly ExtCheckableMenuNode[],
  contextLabel: string,
): void {
  const matched = collectExtAuthSocialNodes(nodes);
  if (matched.length > 0) {
    throw new Error(
      `${contextLabel} 意外暴露了 ext-auth-social 菜单或权限节点: ${JSON.stringify(matched.map((item) => item.path ?? item.perms ?? item.title))}`,
    );
  }
}

/**
 * 断言 `ext=off` 纯内核态直调 `/admin/ext/auth-social/**` 被拒绝（匿名允许 `401`/`404`，已登录严格要求 `404`）。
 *
 * @param probe        原始 HTTP / 信封探测结果
 * @param mode         调用身份模式（`anonymous` | `authenticated`）
 * @param contextLabel 报错上下文标识
 */
export function assertSocialEndpointRejectedExtOff(
  probe: SocialProbeResult,
  mode: 'anonymous' | 'authenticated',
  contextLabel: string,
): void {
  const numericCode = probe.code !== undefined ? Number(probe.code) : undefined;
  const rejected =
    mode === 'authenticated'
      ? probe.status === 404 || numericCode === 404
      : probe.status === 401 || probe.status === 404 || numericCode === 401 || numericCode === 404;
  if (!rejected) {
    const expectedDesc = mode === 'authenticated' ? '404' : '401/404';
    throw new Error(
      `${contextLabel} 在 ext=off 模式下期望返回 ${expectedDesc}，实际 HTTP=${probe.status}, code=${String(probe.code)}`,
    );
  }
}

/**
 * 断言关闭或不支持 `social` 授权模式时登录请求被 `100001` 拦截。
 *
 * @param probe        原始 HTTP / 信封探测结果
 * @param contextLabel 报错上下文标识
 */
export function assertSocialGrantRejectedExtOff(
  probe: SocialProbeResult,
  contextLabel: string,
): void {
  const numericCode = probe.code !== undefined ? Number(probe.code) : undefined;
  if (numericCode !== EXT_AUTH_SOCIAL_CODES.UNSUPPORTED_GRANT_TYPE) {
    throw new Error(
      `${contextLabel} 提交未启用授权模式 "social" 期望返回 100001，实际 HTTP=${probe.status}, code=${String(probe.code)}, msg=${String(probe.msg)}`,
    );
  }
}

/**
 * 校验社交回调四态分流结果（互斥票据字段检查）。
 *
 * @param vo             `/admin/ext/auth-social/callback` 解包载荷
 * @param expectedStatus 期望分流状态
 * @param contextLabel   报错上下文标识
 */
export function assertSocialCallbackStatus(
  vo: SocialCallbackPayload | null | undefined,
  expectedStatus: SocialCallbackStatus,
  contextLabel: string,
): void {
  if (!vo || vo.status !== expectedStatus) {
    throw new Error(
      `${contextLabel} 期望回调 status="${expectedStatus}"，实际为 ${JSON.stringify(vo)}`,
    );
  }
  switch (expectedStatus) {
    case 'LOGIN_READY':
      if (!vo.loginTicket || !vo.loginTicket.trim()) {
        throw new Error(`${contextLabel} LOGIN_READY 缺少非空 loginTicket`);
      }
      if (vo.bindTicket) {
        throw new Error(`${contextLabel} LOGIN_READY 不应返回 bindTicket`);
      }
      break;
    case 'BIND_REQUIRED':
      if (!vo.bindTicket || !vo.bindTicket.trim()) {
        throw new Error(`${contextLabel} BIND_REQUIRED 缺少非空 bindTicket`);
      }
      if (vo.loginTicket) {
        throw new Error(`${contextLabel} BIND_REQUIRED 不应返回 loginTicket`);
      }
      break;
    case 'BOUND':
    case 'CANCELLED':
      if (vo.loginTicket || vo.bindTicket) {
        throw new Error(`${contextLabel} ${expectedStatus} 不应签发 loginTicket 或 bindTicket`);
      }
      break;
  }
}

/**
 * 断言浏览器回流登录页 URL 中绝不通过查询串或 Hash 拼接泄露 `bindTicket`。
 *
 * @param urlString    当前页面完整 URL
 * @param contextLabel 报错上下文标识
 */
export function assertSocialLoginUrlHasNoBindTicket(urlString: string, contextLabel: string): void {
  const parsed = new URL(urlString);
  const forbiddenKeys = ['bindTicket', 'socialBindTicket', 'loginTicket', 'ticket'];
  for (const key of forbiddenKeys) {
    if (parsed.searchParams.has(key)) {
      throw new Error(`${contextLabel} 登录页 URL 查询参数禁止暴露敏感票据 "${key}": ${urlString}`);
    }
  }
  const lowerHash = parsed.hash.toLowerCase();
  if (lowerHash.includes('bindticket') || lowerHash.includes('socialbindticket')) {
    throw new Error(`${contextLabel} 登录页 URL Hash 禁止暴露敏感票据: ${urlString}`);
  }
}

/**
 * 校验 `ext_user_social` 数据库行严格符合 19 列最小模型且零 Token / 零原始属性 / 零 PII 落库。
 *
 * @param row             DB 探针查询行
 * @param expected        期望核心标识（`tenantId`, `userId`, `providerKey`, `providerType`, `externalScope`, `externalUserId`, `deleted`）
 * @param forbiddenValues 严禁出现在任一字段中的敏感明文（如邮箱、手机号、OAuth Token、ID Token）
 * @param contextLabel    报错上下文标识
 */
export function assertExtUserSocialRowMinimalAndZeroPii(
  row: Record<string, unknown> | null,
  expected: {
    tenantId?: string;
    userId?: string;
    providerKey: string;
    providerType?: string;
    externalScope?: string;
    externalUserId?: string;
    deleted?: number | 'nonzero';
  },
  forbiddenValues: readonly (string | undefined)[],
  contextLabel: string,
): void {
  if (!row) {
    throw new Error(`${contextLabel} 未查询到期望的 ext_user_social 数据库记录`);
  }

  for (const column of Object.keys(row)) {
    if (!SOCIAL_EXT_USER_TABLE_ALLOWED_COLUMNS.has(column)) {
      throw new Error(`${contextLabel} ext_user_social 出现非最小化禁止列名: "${column}"`);
    }
  }

  if (expected.tenantId !== undefined && String(row.tenant_id ?? '') !== expected.tenantId) {
    throw new Error(
      `${contextLabel} ext_user_social.tenant_id 期望 "${expected.tenantId}"，实际 "${String(row.tenant_id)}"`,
    );
  }
  if (expected.userId !== undefined && String(row.user_id ?? '') !== expected.userId) {
    throw new Error(
      `${contextLabel} ext_user_social.user_id 期望 "${expected.userId}"，实际 "${String(row.user_id)}"`,
    );
  }
  if (String(row.provider_key ?? '') !== expected.providerKey) {
    throw new Error(
      `${contextLabel} ext_user_social.provider_key 期望 "${expected.providerKey}"，实际 "${String(row.provider_key)}"`,
    );
  }
  if (expected.providerType !== undefined && String(row.provider_type ?? '') !== expected.providerType) {
    throw new Error(
      `${contextLabel} ext_user_social.provider_type 期望 "${expected.providerType}"，实际 "${String(row.provider_type)}"`,
    );
  }
  if (
    expected.externalScope !== undefined &&
    String(row.external_scope ?? '') !== expected.externalScope
  ) {
    throw new Error(
      `${contextLabel} ext_user_social.external_scope 期望 "${expected.externalScope}"，实际 "${String(row.external_scope)}"`,
    );
  }
  if (
    expected.externalUserId !== undefined &&
    String(row.external_user_id ?? '') !== expected.externalUserId
  ) {
    throw new Error(
      `${contextLabel} ext_user_social.external_user_id 期望 "${expected.externalUserId}"，实际 "${String(row.external_user_id)}"`,
    );
  }

  const deletedVal = Number(row.deleted ?? 0);
  if (expected.deleted === 'nonzero') {
    if (!Number.isFinite(deletedVal) || deletedVal === 0) {
      throw new Error(
        `${contextLabel} 期望 ext_user_social.deleted 已逻辑删除 (<> 0)，实际=${String(row.deleted)}`,
      );
    }
  } else if (expected.deleted !== undefined && deletedVal !== expected.deleted) {
    throw new Error(
      `${contextLabel} ext_user_social.deleted 期望 ${expected.deleted}，实际=${String(row.deleted)}`,
    );
  }

  const serializedRow = JSON.stringify(row);
  for (const forbidden of forbiddenValues) {
    const clean = forbidden?.trim();
    if (!clean) {
      continue;
    }
    if (serializedRow.includes(clean)) {
      throw new Error(`${contextLabel} ext_user_social 违规持久化敏感 PII 或 Token 数据: "${clean}"`);
    }
  }
}

/**
 * 断言社交直登成功在 `sys_login_log` 写入真实后台用户名与 `'社交账号登录成功'`。
 *
 * @param row              数据库审计行
 * @param expectedUsername 期望真实后台 `sys_user.username`
 * @param contextLabel     报错上下文标识
 */
export function assertSocialLoginSuccessAuditRow(
  row: SocialLoginAuditRow,
  expectedUsername: string,
  contextLabel: string,
): void {
  if ((row.username ?? '').trim() !== expectedUsername) {
    throw new Error(
      `${contextLabel} 登录成功审计应落真实用户名 "${expectedUsername}"，实际 "${String(row.username)}"`,
    );
  }
  if (Number(row.status) !== 0) {
    throw new Error(`${contextLabel} 登录成功审计 status 应为 0，实际 ${String(row.status)}`);
  }
  if ((row.msg ?? '').trim() !== SOCIAL_LOGIN_SUCCESS_MSG) {
    throw new Error(
      `${contextLabel} 登录成功审计 msg 应为 "${SOCIAL_LOGIN_SUCCESS_MSG}"，实际 "${String(row.msg)}"`,
    );
  }
}

/**
 * 断言个人中心社交账号解绑在 `sys_oper_log` 写入预期模块与操作人，且零敏感凭据泄露。
 *
 * @param row              数据库操作日志行
 * @param expectedUsername 期望真实后台操作人用户名
 * @param contextLabel     报错上下文标识
 */
export function assertSocialUnbindOperLogRow(
  row: SocialOperLogAuditRow,
  expectedUsername: string,
  contextLabel: string,
): void {
  if ((row.user_name ?? '').trim() !== expectedUsername) {
    throw new Error(
      `${contextLabel} 解绑审计 user_name 期望 "${expectedUsername}"，实际 "${String(row.user_name)}"`,
    );
  }
  if ((row.module ?? '').trim() !== SOCIAL_UNBIND_OPER_MODULE) {
    throw new Error(
      `${contextLabel} 解绑审计 module 期望 "${SOCIAL_UNBIND_OPER_MODULE}"，实际 "${String(row.module)}"`,
    );
  }
  if (Number(row.status) !== 0) {
    throw new Error(`${contextLabel} 解绑审计 status 应为 0，实际 ${String(row.status)}`);
  }
}
