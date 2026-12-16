import {
  createHash,
  createPublicKey,
  type JsonWebKey,
  randomBytes,
  verify,
} from 'node:crypto';
import type { AdminProfileResponse, RouteMenuResponse } from '../clients/api-client';

/**
 * `ext-sso-server` 企业统一身份源（OAuth 2.0 / OIDC 1.0 Core IdP）纯规则与密码学校验库：
 * 集中收敛扩展常量、错误码（`122001~122020`）、PKCE `S256` 生成、纯 Node `RS256` JWKS 离线验签、
 * `at_hash` 核验、Discovery/JWKS 零私钥契约、方案 A Scope 声明严格裁剪、双模动态 CORS 校验与菜单权限契约。
 *
 * @author Ateng
 * @since 2026-12-15
 */

export const SSO_SERVER_EXTENSION_ID = 'sso-server';
export const SSO_SERVER_ROUTE_PATH = '/ext/sso-server';
export const SSO_CONSENT_ROUTE_PATH = '/sso/consent';
export const SSO_CORS_ORIGINS_REDIS_KEY = 'solid:ext:sso-server:cors:origins';

export const SSO_SERVER_MENU_IDS = {
  ROOT: '61000',
  LIST: '61001',
  CREATE: '61002',
  UPDATE: '61003',
  DELETE: '61004',
  ROTATE_SECRET: '61005',
  REVOKE_GRANT: '61006',
  ROTATE_KEY: '61007',
  ALL: ['61000', '61001', '61002', '61003', '61004', '61005', '61006', '61007'] as const,
} as const;

export const SSO_SERVER_PERMS = {
  LIST: 'ext:sso-server:list',
  CREATE: 'ext:sso-server:create',
  UPDATE: 'ext:sso-server:update',
  DELETE: 'ext:sso-server:delete',
  ROTATE_SECRET: 'ext:sso-server:rotate-secret',
  REVOKE_GRANT: 'ext:sso-server:revoke-grant',
  ROTATE_KEY: 'ext:sso-server:rotate-key',
} as const;

export const EXT_SSO_SERVER_ERROR_CODES = {
  CLIENT_NOT_FOUND: 122001,
  CLIENT_ID_DUPLICATE: 122002,
  CLIENT_CONFIG_INVALID: 122003,
  CLIENT_REDIRECT_URI_INVALID: 122004,
  CLIENT_ORIGIN_INVALID: 122005,
  CLIENT_CROSS_TENANT_FORBIDDEN: 122006,
  CLIENT_DISABLED: 122007,
  SECRET_ROTATE_NOT_SUPPORTED: 122008,
  SECRET_GRACE_HOURS_INVALID: 122009,
  JWK_KEY_NOT_FOUND: 122010,
  JWK_KEY_PLATFORM_ONLY: 122011,
  JWK_KEY_STATE_INVALID: 122012,
  JWK_SIGN_FAILED: 122013,
  CONSENT_NOT_FOUND: 122014,
  AUTH_REQUEST_INVALID: 122015,
  AUTH_CLIENT_TENANT_DENIED: 122016,
  AUTH_SUBJECT_MISMATCH: 122017,
  AUTH_SCOPE_INVALID: 122018,
  AUTH_REAUTH_REQUIRED: 122019,
  PROD_SECURITY_CONFIG_INVALID: 122020,
} as const;

export type SsoClientType = 'CONFIDENTIAL' | 'PUBLIC';
export type SsoSecretGraceHours = 0 | 1 | 6 | 24 | 72;
export type SsoJwkKeyStatus = 'ACTIVE' | 'RETIRED_VERIFY_ONLY' | 'EXPIRED';

export interface SsoClientVO {
  id: string;
  tenantId: string;
  clientId: string;
  clientName: string;
  clientType: SsoClientType;
  secretMask?: string | null;
  secondarySecretMask?: string | null;
  secondarySecretExpireTime?: string | null;
  tokenEndpointAuthMethods: string[];
  authorizedGrantTypes: string[];
  redirectUris: string[];
  postLogoutRedirectUris: string[];
  allowedOrigins: string[];
  allowedScopes: string[];
  requirePkce: boolean;
  autoApprove: boolean;
  allowCrossTenant: boolean;
  accessTokenTtlSeconds?: number | null;
  idTokenTtlSeconds?: number | null;
  refreshTokenTtlSeconds?: number | null;
  status: 0 | 1;
  logoUrl?: string | null;
  description?: string | null;
  version?: number;
  createTime?: string;
  updateTime?: string;
}

export interface SsoClientSecretOnceVO {
  client: SsoClientVO;
  plainSecret?: string | null;
}

export interface SsoGrantVO {
  id: string;
  tenantId: string;
  userId: string;
  clientId: string;
  clientName?: string | null;
  logoUrl?: string | null;
  grantedScopes: string[];
  grantedTime: string;
}

export interface SsoPersonalGrantVO {
  id: string;
  clientId: string;
  clientName?: string | null;
  logoUrl?: string | null;
  description?: string | null;
  grantedScopes: string[];
  grantedTime: string;
}

export interface SsoJwkKeyItemVO {
  id: string;
  kid: string;
  alg: string;
  keySize: number;
  status: SsoJwkKeyStatus;
  activatedTime: string;
  retiredTime?: string | null;
  expireTime?: string | null;
}

export interface JwkPublicKey {
  kty: string;
  use?: string;
  alg?: string;
  kid: string;
  n: string;
  e: string;
  [extra: string]: unknown;
}

export interface SsoJwkOverviewVO {
  issuer?: string | null;
  endpoints: Record<string, string>;
  keys: SsoJwkKeyItemVO[];
  publicJwks: JwkPublicKey[];
}

export interface SsoAuthorizeInspectVO {
  status: 'REDIRECT' | 'CONSENT_REQUIRED' | 'REAUTH_REQUIRED';
  authReqId?: string | null;
  redirectTo?: string | null;
  clientId?: string | null;
  clientName?: string | null;
  logoUrl?: string | null;
  description?: string | null;
  requestedScopes: string[];
  rememberableScopes: string[];
  tenantCode?: string | null;
  username?: string | null;
}

export interface SsoAuthorizeConfirmVO {
  status: 'REDIRECT';
  redirectTo: string;
}

export interface OidcDiscoveryDocument {
  issuer: string;
  authorization_endpoint: string;
  token_endpoint: string;
  userinfo_endpoint: string;
  jwks_uri: string;
  revocation_endpoint?: string;
  end_session_endpoint?: string;
  response_types_supported?: string[];
  grant_types_supported?: string[];
  id_token_signing_alg_values_supported?: string[];
  code_challenge_methods_supported?: string[];
  [extra: string]: unknown;
}

export interface OAuth2TokenResponse {
  access_token: string;
  token_type: string;
  expires_in: number;
  refresh_token?: string;
  id_token?: string;
  scope?: string;
  error?: string;
  error_description?: string;
}

export interface OidcUserInfoResponse {
  sub: string;
  tenant_id?: string;
  tenant_code?: string;
  preferred_username?: string;
  nickname?: string;
  name?: string;
  picture?: string;
  gender?: string;
  updated_at?: number;
  email?: string;
  phone_number?: string;
  email_verified?: boolean;
  phone_number_verified?: boolean;
  error?: string;
  error_description?: string;
  [extra: string]: unknown;
}

export interface PkceS256Pair {
  codeVerifier: string;
  codeChallenge: string;
  codeChallengeMethod: 'S256';
}

export interface DecodedJwt {
  header: Record<string, unknown>;
  payload: Record<string, unknown>;
  signingInput: string;
  signature: Buffer;
}

export interface ExpectedIdTokenClaims {
  issuer?: string;
  audience?: string;
  subject?: string;
  tenantId?: string;
  tenantCode?: string;
  nonce?: string;
  accessToken?: string;
  nowEpochSeconds?: number;
}

export interface VerifyJwtOptions {
  /** 可选预期 `issuer` */
  issuer?: string;
  /** 可选预期受众 `aud`（`client_id`） */
  audience?: string;
  /** 可选预期主体标识 `sub` */
  subject?: string;
  /** 可选预期归属租户 `tenant_id` */
  tenantId?: string;
  /** 可选预期归属租户编码 `tenant_code` */
  tenantCode?: string;
  /** 可选预期一次性防重放 `nonce` */
  nonce?: string;
  /** 可选配对签发的 `access_token`（传入时强制核验 `at_hash`） */
  accessToken?: string;
  /** 可选当前 Unix 秒时间（默认取本机当前秒） */
  nowEpochSeconds?: number;
}

const JWK_FORBIDDEN_PRIVATE_KEYS = new Set([
  'd',
  'p',
  'q',
  'dp',
  'dq',
  'qi',
  'oth',
  'privateKey',
  'private_key',
  'privateKeyPem',
  'private_key_pem',
]);

function trimTrailingSlashes(raw: string): string {
  return raw.trim().replace(/\/+$/, '');
}

function findHeaderIgnoreCase(headers: Record<string, string>, name: string): string | undefined {
  const lower = name.toLowerCase();
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === lower) {
      return v;
    }
  }
  return undefined;
}

function flattenRoutesAndIds(nodes: RouteMenuResponse[]): {
  paths: string[];
  ids: string[];
} {
  const paths: string[] = [];
  const ids: string[] = [];
  const walk = (list: RouteMenuResponse[]): void => {
    for (const node of list) {
      if (node.id !== undefined && node.id !== null) {
        ids.push(String(node.id));
      }
      if (node.path) {
        paths.push(node.path);
      }
      if (Array.isArray(node.children) && node.children.length > 0) {
        walk(node.children);
      }
    }
  };
  walk(nodes);
  return { paths, ids };
}

/**
 * 生成符合 RFC 7636 的高熵 PKCE `S256` 校验对。
 *
 * @return `{ codeVerifier, codeChallenge, codeChallengeMethod: 'S256' }`
 */
export function generatePkceS256Pair(): PkceS256Pair {
  const codeVerifier = randomBytes(32).toString('base64url');
  const codeChallenge = createHash('sha256').update(codeVerifier, 'ascii').digest('base64url');
  return {
    codeVerifier,
    codeChallenge,
    codeChallengeMethod: 'S256',
  };
}

/**
 * 按 OIDC Core §3.1.3.6 计算 `RS256` 对应的 `at_hash`（`SHA-256(access_token)` 左半 16 字节 Base64Url）。
 *
 * @param accessToken 原始 Access Token 字符串
 * @return Base64Url 无填充 `at_hash` 字符串
 */
export function computeOidcAtHash(accessToken: string): string {
  const digest = createHash('sha256').update(accessToken, 'ascii').digest();
  return digest.subarray(0, digest.length / 2).toString('base64url');
}

/**
 * 解码标准三段式 Compact JWS，不在此阶段放行签名校验。
 *
 * @param jwt Compact JWS 字符串
 * @return 结构化 Header、Payload、待签名原文与二进制签名
 * @throws {Error} JWT 非三段结构或 JSON 解码失败时抛出
 */
export function decodeCompactJws(jwt: string): DecodedJwt {
  const trimmed = jwt.trim();
  const parts = trimmed.split('.');
  if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) {
    throw new Error(`非法 Compact JWS 结构: 段数=${parts.length}`);
  }
  const [headerPart, payloadPart, sigPart] = parts;
  let header: Record<string, unknown>;
  let payload: Record<string, unknown>;
  try {
    header = JSON.parse(Buffer.from(headerPart, 'base64url').toString('utf8')) as Record<
      string,
      unknown
    >;
    payload = JSON.parse(Buffer.from(payloadPart, 'base64url').toString('utf8')) as Record<
      string,
      unknown
    >;
  } catch (err) {
    throw new Error('Compact JWS Header/Payload JSON 解析失败', { cause: err });
  }
  return {
    header,
    payload,
    signingInput: `${headerPart}.${payloadPart}`,
    signature: Buffer.from(sigPart, 'base64url'),
  };
}

/**
 * 断言 JWKS 公钥集符合零私钥契约（每把钥匙含 `kty`/`n`/`e`/`kid` 且零 RSA 私钥参数泄露）。
 *
 * @param jwks 待校验的 JWK 公钥数组
 * @param contextLabel 报错上下文标识
 * @throws {Error} 数组为空、缺少公钥必填字段或疑似包含私钥字段时抛出
 */
export function assertJwksZeroPrivateFields(
  jwks: readonly JwkPublicKey[],
  contextLabel = '/.well-known/jwks.json',
): void {
  if (!Array.isArray(jwks) || jwks.length === 0) {
    throw new Error(`${contextLabel} 返回的 JWKS 公钥列表不能为空`);
  }
  for (const jwk of jwks) {
    if (!jwk || typeof jwk !== 'object') {
      throw new Error(`${contextLabel} 存在非对象 JWK 条目`);
    }
    if (jwk.kty !== 'RSA' || !jwk.kid || !jwk.n || !jwk.e) {
      throw new Error(`${contextLabel} JWK 条目缺少必填 RSA 公钥字段: ${JSON.stringify(jwk)}`);
    }
    if (jwk.alg !== undefined && jwk.alg !== 'RS256') {
      throw new Error(`${contextLabel} JWK alg 必须为 RS256，实际: ${String(jwk.alg)}`);
    }
    for (const forbidden of JWK_FORBIDDEN_PRIVATE_KEYS) {
      if (forbidden in jwk && jwk[forbidden] !== undefined && jwk[forbidden] !== null) {
        throw new Error(`${contextLabel} 违禁暴露私钥字段 "${forbidden}" (kid=${jwk.kid})`);
      }
    }
  }
}

/**
 * 使用纯 Node `node:crypto` 对 OIDC `id_token` 执行完整 `RS256` JWKS 离线验签、过期检查及核心 Claims 校验。
 *
 * @param jwt      Compact JWS `id_token`
 * @param jwks     从 `/.well-known/jwks.json` 拉取的公钥清单
 * @param expected 可选期望声明集合（包含 `issuer`、`audience`、`subject`、`tenantId`、`tenantCode`、`nonce`、`accessToken`）
 * @return 验签通过后的 `{ header, payload, kid }`
 * @throws {Error} 算法非 `RS256`、缺失匹配 `kid`、签名校验失败、过期或任一预期声明失配时抛出
 */
export function verifyRs256JwtWithJwks(
  jwt: string,
  jwks: readonly JwkPublicKey[],
  expected: VerifyJwtOptions = {},
): { header: Record<string, unknown>; payload: Record<string, unknown>; kid: string } {
  assertJwksZeroPrivateFields(jwks, 'verifyRs256JwtWithJwks');
  const decoded = decodeCompactJws(jwt);
  const { header, payload, signingInput, signature } = decoded;

  if (header.alg !== 'RS256') {
    throw new Error(`id_token JWS alg 必须为 RS256，实际: ${String(header.alg)}`);
  }
  const kid = typeof header.kid === 'string' ? header.kid.trim() : '';
  if (!kid) {
    throw new Error('id_token JWS Header 缺少有效 kid');
  }
  const matchedJwk = jwks.find((item) => item.kid === kid);
  if (!matchedJwk) {
    throw new Error(
      `JWKS 中未找到与 id_token kid="${kid}" 匹配的公钥，可用 kid: [${jwks.map((k) => k.kid).join(', ')}]`,
    );
  }

  const publicKey = createPublicKey({
    key: {
      kty: 'RSA',
      n: matchedJwk.n,
      e: matchedJwk.e,
    } satisfies JsonWebKey,
    format: 'jwk',
  });
  const sigValid = verify(
    'RSA-SHA256',
    Buffer.from(signingInput, 'ascii'),
    publicKey,
    signature,
  );
  if (!sigValid) {
    throw new Error(`id_token RS256 签名校验失败 (kid=${kid})`);
  }

  const nowSec = expected.nowEpochSeconds ?? Math.floor(Date.now() / 1000);
  if (typeof payload.exp !== 'number' || payload.exp <= nowSec - 30) {
    throw new Error(`id_token 已过期或缺少合法 exp: exp=${String(payload.exp)}, now=${nowSec}`);
  }
  if (typeof payload.iat !== 'number') {
    throw new Error(`id_token 缺少合法 iat: ${String(payload.iat)}`);
  }

  if (expected.issuer !== undefined) {
    const actualIss = typeof payload.iss === 'string' ? trimTrailingSlashes(payload.iss) : '';
    const expectedIss = trimTrailingSlashes(expected.issuer);
    if (actualIss !== expectedIss) {
      throw new Error(`id_token iss 失配: 预期 "${expectedIss}"，实际 "${actualIss}"`);
    }
  }

  if (expected.audience !== undefined) {
    const audMatches =
      payload.aud === expected.audience ||
      (Array.isArray(payload.aud) && payload.aud.includes(expected.audience));
    if (!audMatches) {
      throw new Error(
        `id_token aud 失配: 预期 "${expected.audience}"，实际 "${JSON.stringify(payload.aud)}"`,
      );
    }
  }

  if (expected.subject !== undefined && String(payload.sub ?? '') !== expected.subject) {
    throw new Error(`id_token sub 失配: 预期 "${expected.subject}"，实际 "${String(payload.sub)}"`);
  }
  if (expected.tenantId !== undefined && String(payload.tenant_id ?? '') !== expected.tenantId) {
    throw new Error(
      `id_token tenant_id 失配: 预期 "${expected.tenantId}"，实际 "${String(payload.tenant_id)}"`,
    );
  }
  if (
    expected.tenantCode !== undefined &&
    String(payload.tenant_code ?? '') !== expected.tenantCode
  ) {
    throw new Error(
      `id_token tenant_code 失配: 预期 "${expected.tenantCode}"，实际 "${String(payload.tenant_code)}"`,
    );
  }
  if (expected.nonce !== undefined && payload.nonce !== expected.nonce) {
    throw new Error(
      `id_token nonce 失配: 预期 "${expected.nonce}"，实际 "${String(payload.nonce)}"`,
    );
  }
  if (expected.accessToken !== undefined) {
    const expectedAtHash = computeOidcAtHash(expected.accessToken);
    if (payload.at_hash !== expectedAtHash) {
      throw new Error(
        `id_token at_hash 失配: 预期 "${expectedAtHash}"，实际 "${String(payload.at_hash)}"`,
      );
    }
  }

  return { header, payload, kid };
}

/**
 * 校验 OIDC Discovery 文档完整暴露 7 项标准端点及 `RS256` / PKCE `S256` 算法能力声明。
 *
 * @param doc            Discovery JSON 文档
 * @param expectedIssuer 预期权威发行方基址
 * @throws {Error} 发行方失配、必需端点路径缺失或算法声明缺失时抛出
 */
export function assertDiscoveryDocumentValid(
  doc: OidcDiscoveryDocument,
  expectedIssuer: string,
): void {
  const actualIss = trimTrailingSlashes(String(doc.issuer ?? ''));
  const wantIss = trimTrailingSlashes(expectedIssuer);
  if (actualIss !== wantIss) {
    throw new Error(`Discovery issuer 失配: 预期 "${wantIss}"，实际 "${actualIss}"`);
  }

  const requiredEndpoints: Array<[keyof OidcDiscoveryDocument, string]> = [
    ['authorization_endpoint', '/oauth2/authorize'],
    ['token_endpoint', '/oauth2/token'],
    ['userinfo_endpoint', '/oauth2/userinfo'],
    ['jwks_uri', '/.well-known/jwks.json'],
    ['revocation_endpoint', '/oauth2/revoke'],
    ['end_session_endpoint', '/oauth2/logout'],
  ];
  for (const [key, suffix] of requiredEndpoints) {
    const val = String(doc[key] ?? '');
    if (!val.endsWith(suffix)) {
      throw new Error(`Discovery ${String(key)} 须以 "${suffix}" 结尾，实际 "${val}"`);
    }
  }

  if (
    !Array.isArray(doc.id_token_signing_alg_values_supported) ||
    !doc.id_token_signing_alg_values_supported.includes('RS256')
  ) {
    throw new Error(
      `Discovery id_token_signing_alg_values_supported 须包含 RS256: ${JSON.stringify(doc.id_token_signing_alg_values_supported)}`,
    );
  }
  if (
    !Array.isArray(doc.code_challenge_methods_supported) ||
    !doc.code_challenge_methods_supported.includes('S256')
  ) {
    throw new Error(
      `Discovery code_challenge_methods_supported 须包含 S256: ${JSON.stringify(doc.code_challenge_methods_supported)}`,
    );
  }
}

/**
 * 按方案 A 校验 `/oauth2/userinfo` 出参严格按已授权 Scope 裁剪，绝不虚标 `*_verified=true` 或泄漏角色权限内部字段。
 *
 * @param userInfo      UserInfo 响应 JSON 对象
 * @param grantedScopes 已授予的 Scope 集合
 * @param expected      可选预期用户归属字段
 * @throws {Error} 声明越界、缺必需字段、虚标 `*_verified=true` 或泄露 `roles`/`permissions` 时抛出
 */
export function assertUserInfoStrictlyScoped(
  userInfo: OidcUserInfoResponse,
  grantedScopes: readonly string[],
  expected: {
    subject?: string;
    tenantId?: string;
    tenantCode?: string;
    username?: string;
    nickname?: string;
    email?: string;
    phone?: string;
  } = {},
): void {
  const scopeSet = new Set(grantedScopes);
  if (expected.subject !== undefined && String(userInfo.sub ?? '') !== expected.subject) {
    throw new Error(`UserInfo sub 失配: 预期 "${expected.subject}"，实际 "${String(userInfo.sub)}"`);
  }
  if (expected.tenantId !== undefined && String(userInfo.tenant_id ?? '') !== expected.tenantId) {
    throw new Error(
      `UserInfo tenant_id 失配: 预期 "${expected.tenantId}"，实际 "${String(userInfo.tenant_id)}"`,
    );
  }
  if (
    expected.tenantCode !== undefined &&
    String(userInfo.tenant_code ?? '') !== expected.tenantCode
  ) {
    throw new Error(
      `UserInfo tenant_code 失配: 预期 "${expected.tenantCode}"，实际 "${String(userInfo.tenant_code)}"`,
    );
  }

  // 严禁虚标 *_verified=true 或泄露 RBAC/凭据字段
  if (userInfo.email_verified === true) {
    throw new Error('UserInfo 严禁在未经真实校验下虚标 email_verified=true');
  }
  if (userInfo.phone_number_verified === true) {
    throw new Error('UserInfo 严禁在未经真实校验下虚标 phone_number_verified=true');
  }
  for (const forbidden of ['roles', 'permissions', 'password']) {
    if (forbidden in userInfo && userInfo[forbidden] !== undefined) {
      throw new Error(`方案 A 禁止在 UserInfo 暴露内部字段 "${forbidden}"`);
    }
  }

  if (scopeSet.has('profile')) {
    if (expected.username !== undefined && userInfo.preferred_username !== expected.username) {
      throw new Error(
        `UserInfo preferred_username 失配: 预期 "${expected.username}"，实际 "${String(userInfo.preferred_username)}"`,
      );
    }
    if (expected.nickname !== undefined && userInfo.nickname !== expected.nickname) {
      throw new Error(
        `UserInfo nickname 失配: 预期 "${expected.nickname}"，实际 "${String(userInfo.nickname)}"`,
      );
    }
  } else {
    for (const profileClaim of [
      'preferred_username',
      'nickname',
      'name',
      'picture',
      'gender',
      'updated_at',
    ]) {
      if (profileClaim in userInfo && userInfo[profileClaim] !== undefined && userInfo[profileClaim] !== null) {
        throw new Error(`未授予 profile Scope 时严禁返回 "${profileClaim}" 声明`);
      }
    }
  }

  if (scopeSet.has('email')) {
    if (expected.email !== undefined && userInfo.email !== expected.email) {
      throw new Error(
        `UserInfo email 失配: 预期 "${expected.email}"，实际 "${String(userInfo.email)}"`,
      );
    }
  } else if (userInfo.email !== undefined && userInfo.email !== null) {
    throw new Error(`未授予 email Scope 时严禁返回 email="${userInfo.email}"`);
  }

  if (scopeSet.has('phone')) {
    if (expected.phone !== undefined && userInfo.phone_number !== expected.phone) {
      throw new Error(
        `UserInfo phone_number 失配: 预期 "${expected.phone}"，实际 "${String(userInfo.phone_number)}"`,
      );
    }
  } else if (userInfo.phone_number !== undefined && userInfo.phone_number !== null) {
    throw new Error(`未授予 phone Scope 时严禁返回 phone_number="${userInfo.phone_number}"`);
  }
}

/**
 * 校验开启态 `/admin/auth/info` 与 `/admin/auth/routes` 中的 `ext-sso-server` 能力、路由及平台密钥权限可见性。
 *
 * @param profile      身份摘要
 * @param routes       动态路由树
 * @param contextLabel 报错上下文标识
 * @param options      可选菜单与密钥权限预期
 * @throws {Error} 扩展缺失或权限/路由显隐不符合预期时抛出
 */
export function assertSsoServerEnabledInProfileAndRoutes(
  profile: AdminProfileResponse,
  routes: RouteMenuResponse[],
  contextLabel: string,
  options: { expectMenuRoute?: boolean; expectKeyRotatePerm?: boolean } = {},
): void {
  if (!Array.isArray(profile.enabledExtensions) || !profile.enabledExtensions.includes(SSO_SERVER_EXTENSION_ID)) {
    throw new Error(
      `${contextLabel} enabledExtensions 应包含 "${SSO_SERVER_EXTENSION_ID}"，实际: [${(profile.enabledExtensions ?? []).join(', ')}]`,
    );
  }
  const { paths } = flattenRoutesAndIds(routes);
  if (options.expectMenuRoute !== undefined) {
    const hasRoute = paths.includes(SSO_SERVER_ROUTE_PATH);
    if (options.expectMenuRoute && !hasRoute) {
      throw new Error(`${contextLabel} 动态路由应包含 ${SSO_SERVER_ROUTE_PATH}`);
    }
    if (!options.expectMenuRoute && hasRoute) {
      throw new Error(`${contextLabel} 动态路由不应包含 ${SSO_SERVER_ROUTE_PATH}`);
    }
  }
  if (options.expectKeyRotatePerm !== undefined) {
    const perms = Array.isArray(profile.permissions) ? profile.permissions : [];
    const hasKeyPerm =
      perms.includes(SSO_SERVER_PERMS.ROTATE_KEY) || perms.includes('*:*:*');
    if (options.expectKeyRotatePerm && !hasKeyPerm) {
      throw new Error(`${contextLabel} 平台管理员应持有 ${SSO_SERVER_PERMS.ROTATE_KEY}`);
    }
    if (!options.expectKeyRotatePerm && hasKeyPerm) {
      throw new Error(`${contextLabel} 非平台视角严禁持有 ${SSO_SERVER_PERMS.ROTATE_KEY}`);
    }
  }
}

/**
 * 校验关闭态或剥离态 `/admin/auth/info` 与 `/admin/auth/routes` 严禁暴露 `sso-server` 与 `/ext/sso-server`。
 *
 * @param profile      身份摘要
 * @param routes       动态路由树
 * @param contextLabel 报错上下文标识
 * @throws {Error} 检测到扩展标记或管理路由残留时抛出
 */
export function assertSsoServerAbsentInProfileAndRoutes(
  profile: AdminProfileResponse,
  routes: RouteMenuResponse[],
  contextLabel: string,
): void {
  if (Array.isArray(profile.enabledExtensions) && profile.enabledExtensions.includes(SSO_SERVER_EXTENSION_ID)) {
    throw new Error(`${contextLabel} enabledExtensions 严禁包含 "${SSO_SERVER_EXTENSION_ID}"`);
  }
  const { paths } = flattenRoutesAndIds(routes);
  if (paths.includes(SSO_SERVER_ROUTE_PATH)) {
    throw new Error(`${contextLabel} 动态路由严禁包含 ${SSO_SERVER_ROUTE_PATH}`);
  }
}

/**
 * 校验 Discovery / JWKS 公开只读 CORS 响应头（`*` 放行且禁 `Access-Control-Allow-Credentials: true`）。
 *
 * @param headers HTTP 响应头
 * @param label   端点说明
 */
export function assertCorsPublicReadOnlyHeaders(
  headers: Record<string, string>,
  label: string,
): void {
  const allowOrigin = findHeaderIgnoreCase(headers, 'Access-Control-Allow-Origin')?.trim();
  const allowCreds = findHeaderIgnoreCase(headers, 'Access-Control-Allow-Credentials')?.trim();
  if (allowOrigin !== '*') {
    throw new Error(`${label} Access-Control-Allow-Origin 应为 "*"，实际 "${String(allowOrigin)}"`);
  }
  if (allowCreds === 'true') {
    throw new Error(`${label} 公开协议端点严禁返回 Access-Control-Allow-Credentials: true`);
  }
}

/**
 * 校验动态白名单 CORS 响应头精确匹配 `expectedOrigin`、`Vary: Origin` 且绝无 `Allow-Credentials: true`。
 *
 * @param headers        HTTP 响应头
 * @param expectedOrigin 预期放行 Origin
 * @param label          端点说明
 */
export function assertCorsDynamicAllowHeaders(
  headers: Record<string, string>,
  expectedOrigin: string,
  label: string,
): void {
  const allowOrigin = findHeaderIgnoreCase(headers, 'Access-Control-Allow-Origin')?.trim();
  const allowCreds = findHeaderIgnoreCase(headers, 'Access-Control-Allow-Credentials')?.trim();
  const vary = findHeaderIgnoreCase(headers, 'Vary') ?? '';
  if (allowOrigin !== expectedOrigin) {
    throw new Error(
      `${label} Access-Control-Allow-Origin 应为 "${expectedOrigin}"，实际 "${String(allowOrigin)}"`,
    );
  }
  if (!vary.toLowerCase().includes('origin')) {
    throw new Error(`${label} 动态 CORS 响应须包含 Vary: Origin，实际 "${vary}"`);
  }
  if (allowCreds === 'true') {
    throw new Error(`${label} 严禁返回 Access-Control-Allow-Credentials: true`);
  }
}

/**
 * 校验未授权跨源 Origin 请求被 Fail-Closed 拒绝（HTTP `403` 且无 `Access-Control-Allow-Origin` 放行头）。
 *
 * @param status  HTTP 状态码
 * @param headers HTTP 响应头
 * @param label   端点说明
 */
export function assertCorsOriginDenied(
  status: number,
  headers: Record<string, string>,
  label: string,
): void {
  const allowOrigin = findHeaderIgnoreCase(headers, 'Access-Control-Allow-Origin');
  if (status !== 403 || allowOrigin !== undefined) {
    throw new Error(
      `${label} 未授权 Origin 必须 Fail-Closed 返回 403 且禁出 Allow-Origin 头，实际 status=${status}, Allow-Origin=${String(allowOrigin)}`,
    );
  }
}
