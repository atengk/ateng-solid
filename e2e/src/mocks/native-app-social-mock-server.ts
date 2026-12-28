import { createHash, generateKeyPairSync, sign, type KeyObject } from 'node:crypto';
import fs from 'node:fs';
import http, { type IncomingMessage, type ServerResponse } from 'node:http';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

/**
 * 本地回环原生 App 聚合离线社交协议替身服务：
 * 同时托管微信开放平台移动应用（`/sns/oauth2/access_token`、`/sns/userinfo`）与
 * Sign in with Apple（`/auth/keys`、`/auth/token`、`/auth/revoke`）两套协议，
 * 启动时动态生成 RSA-2048 密钥对并在控制面提供标准 `RS256` `identityToken` 签发、
 * 故障注入（`wx-code-invalid`、`apple-token-sub-mismatch`、`apple-token-error`、
 * `apple-revoke-error`）、请求留痕查询与按用例重置能力；
 * 严禁在请求留痕与标准输出中记录 `secret`、`client_secret`、`access_token`、`refresh_token` 或 `token` 明文。
 *
 * @author Ateng
 * @since 2026-12-28
 */

export type NativeAppSocialMockMode =
  | 'ok'
  | 'wx-code-invalid'
  | 'apple-token-sub-mismatch'
  | 'apple-token-error'
  | 'apple-revoke-error';

export interface NativeAppSocialMockModeConfig {
  mode: NativeAppSocialMockMode;
  wxOpenId?: string;
  wxUnionId?: string;
  wxNickname?: string;
  wxHeadImgUrl?: string;
  wxSex?: number;
  wxErrcode?: number;
  wxErrmsg?: string;
  appleTokenSub?: string;
  appleMismatchSub?: string;
  appleError?: string;
  appleErrorDescription?: string;
}

export interface SignAppleIdTokenInput {
  aud: string;
  sub: string;
  iss?: string;
  email?: string;
  emailVerified?: boolean;
  rawNonce?: string;
  nonce?: string;
  expiresInSeconds?: number;
  kid?: string;
}

export interface SignAppleIdTokenResult {
  identityToken: string;
  kid: string;
  iss: string;
  aud: string;
  sub: string;
  nonce?: string;
  exp: number;
}

export interface Es256ClientSecretInspection {
  valid: boolean;
  alg?: string;
  kid?: string;
  teamId?: string;
  subject?: string;
  audience?: string;
  exp?: number;
  reason?: string;
}

export interface CapturedNativeAppSocialRequest {
  id: number;
  receivedAt: string;
  method: string;
  path: string;
  mode: NativeAppSocialMockMode;
  respondedStatus: number;
  injectedFault?: string;
  errcode?: number;
  error?: string;
  appId?: string;
  code?: string;
  grantType?: string;
  lang?: string;
  hasSecret?: boolean;
  hasAccessToken?: boolean;
  hasClientSecret?: boolean;
  hasToken?: boolean;
  clientId?: string;
  clientSecretValid?: boolean;
  clientSecretAlg?: string;
  clientSecretKid?: string;
  clientSecretTeamId?: string;
  tokenTypeHint?: string;
  tokenSha256?: string;
  issuedRefreshTokenSha256?: string;
}

export interface NativeAppSocialMockHealth {
  status: string;
  mode: NativeAppSocialMockMode;
  kid: string;
  issuer: string;
  tokenIssueCount: number;
  revokeCount: number;
  requestCount: number;
}

export interface NativeAppSocialMockResetOptions {
  resetMode?: boolean;
  resetCounters?: boolean;
}

export interface StartNativeAppSocialMockServerOptions {
  host?: string;
  port?: number;
  kid?: string;
  initialMode?: NativeAppSocialMockModeConfig;
}

export interface NativeAppSocialMockServerHandle {
  readonly baseUrl: string;
  readonly host: string;
  readonly port: number;
  readonly kid: string;
  setMode(config: NativeAppSocialMockModeConfig): void;
  getMode(): NativeAppSocialMockModeConfig;
  signAppleIdToken(input: SignAppleIdTokenInput): SignAppleIdTokenResult;
  getRequests(filter?: { afterId?: number; path?: string }): CapturedNativeAppSocialRequest[];
  reset(options?: NativeAppSocialMockResetOptions): void;
  close(): Promise<void>;
}

interface WechatAppUserRecord {
  openid: string;
  unionid: string;
  nickname: string;
  headimgurl: string;
  sex: number;
}

interface AppleRsaJwk {
  kty: string;
  kid: string;
  use: string;
  alg: string;
  n: string;
  e: string;
}

const DEFAULT_HOST = '127.0.0.1';
const DEFAULT_KID = 'apple-e2e-rs256-1';
const DEFAULT_APPLE_EMAIL = 'relay@privaterelay.appleid.com';
const DEFAULT_WX_AVATAR_URL = 'https://cdn.example.com/e2e-wxapp-avatar.png';
const DEFAULT_MAX_REQUEST_BYTES = 1024 * 1024;
const DEFAULT_ID_TOKEN_TTL_SECONDS = 300;
const ALLOWED_MODES = new Set<string>([
  'ok',
  'wx-code-invalid',
  'apple-token-sub-mismatch',
  'apple-token-error',
  'apple-revoke-error',
]);

// ==============================================================================
// 确定性派生与校验纯函数
// ==============================================================================

/**
 * 计算 UTF-8 文本的 lowercase SHA-256 十六进制摘要（用于 Apple nonce 与脱敏令牌留痕关联）。
 */
export function sha256Hex(raw: string): string {
  return createHash('sha256').update(raw, 'utf8').digest('hex');
}

/**
 * 依据微信开放平台 `appId` 与一次性授权 `code` 派生确定性 `openid` / `unionid`。
 */
export function deriveWechatAppSession(
  appId: string,
  code: string,
): { openid: string; unionid: string } {
  const digest = sha256Hex(`wxapp:${appId}:${code}`);
  return {
    openid: `o_wxapp_e2e_${digest.slice(0, 16)}`,
    unionid: `u_e2e_${digest.slice(16, 32)}`,
  };
}

/**
 * 依据 Apple `clientId` 与 `code` 派生确定性测试主体 `sub`。
 */
export function deriveAppleSubject(clientId: string, code: string): string {
  const digest = sha256Hex(`apple:${clientId}:${code}`);
  return `000000.${digest.slice(0, 32)}.0000`;
}

function toBase64UrlJson(value: unknown): string {
  return Buffer.from(JSON.stringify(value), 'utf8').toString('base64url');
}

function parseBase64UrlJson(segment: string): Record<string, unknown> | null {
  try {
    const raw = Buffer.from(segment, 'base64url').toString('utf8');
    const parsed = JSON.parse(raw) as unknown;
    return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

/**
 * 解析并校核 Apple `/auth/token` 或 `/auth/revoke` 入参中的 `ES256` `client_secret` JWT 结构。
 * 不校验真实 Apple 团队私钥归属，仅确保头部、载荷声明与原始签名段结构完整合规。
 */
export function inspectEs256ClientSecret(
  clientSecret: string,
  expectedClientId?: string,
): Es256ClientSecretInspection {
  const trimmed = clientSecret.trim();
  if (!trimmed) {
    return { valid: false, reason: 'client_secret 为空' };
  }
  const parts = trimmed.split('.');
  if (parts.length !== 3) {
    return { valid: false, reason: 'client_secret 不是三段式 JWT' };
  }
  const [headerSeg, payloadSeg, sigSeg] = parts;
  if (!headerSeg || !payloadSeg || !sigSeg) {
    return { valid: false, reason: 'client_secret 存在空段' };
  }

  const header = parseBase64UrlJson(headerSeg);
  const payload = parseBase64UrlJson(payloadSeg);
  if (!header || !payload) {
    return { valid: false, reason: 'client_secret 头部或载荷不是合法 JSON' };
  }

  const alg = typeof header.alg === 'string' ? header.alg.trim() : '';
  const kid = typeof header.kid === 'string' ? header.kid.trim() : '';
  const teamId = typeof payload.iss === 'string' ? payload.iss.trim() : '';
  const subject = typeof payload.sub === 'string' ? payload.sub.trim() : '';
  const audience = typeof payload.aud === 'string' ? payload.aud.trim() : '';
  const exp = typeof payload.exp === 'number' && Number.isFinite(payload.exp) ? payload.exp : undefined;

  if (alg !== 'ES256') {
    return { valid: false, alg, kid, teamId, subject, audience, exp, reason: `alg 必须为 ES256，实际为 ${alg || '空'}` };
  }
  if (!kid) {
    return { valid: false, alg, teamId, subject, audience, exp, reason: 'JWT header 缺少 kid' };
  }
  if (!teamId) {
    return { valid: false, alg, kid, subject, audience, exp, reason: 'JWT payload 缺少 iss(teamId)' };
  }
  if (!subject) {
    return { valid: false, alg, kid, teamId, audience, exp, reason: 'JWT payload 缺少 sub(client_id)' };
  }
  if (!audience) {
    return { valid: false, alg, kid, teamId, subject, exp, reason: 'JWT payload 缺少 aud' };
  }
  if (exp === undefined || exp <= 0) {
    return { valid: false, alg, kid, teamId, subject, audience, reason: 'JWT payload 缺少合法 exp' };
  }
  if (expectedClientId && subject !== expectedClientId.trim()) {
    return {
      valid: false,
      alg,
      kid,
      teamId,
      subject,
      audience,
      exp,
      reason: `sub(${subject}) 与 client_id(${expectedClientId.trim()}) 不一致`,
    };
  }

  const sigBytes = Buffer.from(sigSeg, 'base64url');
  if (sigBytes.length < 64) {
    return {
      valid: false,
      alg,
      kid,
      teamId,
      subject,
      audience,
      exp,
      reason: `ES256 签名段字节长度不足 64（实际 ${sigBytes.length}）`,
    };
  }

  return { valid: true, alg, kid, teamId, subject, audience, exp };
}

function buildAppleRsaJwk(publicKey: KeyObject, kid: string): AppleRsaJwk {
  const jwk = publicKey.export({ format: 'jwk' });
  if (!jwk.n || !jwk.e) {
    throw new Error('生成 Apple RSA-2048 JWKS 失败：缺少 n 或 e 分量');
  }
  return {
    kty: 'RSA',
    kid,
    use: 'sig',
    alg: 'RS256',
    n: jwk.n,
    e: jwk.e,
  };
}

function signRs256Jwt(
  privateKey: KeyObject,
  kid: string,
  input: {
    iss: string;
    aud: string;
    sub: string;
    email?: string;
    emailVerified?: boolean;
    nonce?: string;
    expiresInSeconds: number;
  },
): { identityToken: string; exp: number } {
  const nowSec = Math.floor(Date.now() / 1000);
  const exp = nowSec + input.expiresInSeconds;
  const headerSeg = toBase64UrlJson({ alg: 'RS256', kid, typ: 'JWT' });
  const claims: Record<string, unknown> = {
    iss: input.iss,
    aud: input.aud,
    sub: input.sub,
    iat: nowSec - 5,
    exp,
    email: input.email ?? DEFAULT_APPLE_EMAIL,
    email_verified: input.emailVerified ?? true,
  };
  if (input.nonce) {
    claims.nonce = input.nonce;
  }
  const payloadSeg = toBase64UrlJson(claims);
  const signingInput = `${headerSeg}.${payloadSeg}`;
  const sig = sign('RSA-SHA256', Buffer.from(signingInput, 'ascii'), privateKey).toString('base64url');
  return { identityToken: `${signingInput}.${sig}`, exp };
}

// ==============================================================================
// HTTP 协议辅助函数
// ==============================================================================

function sendJson(res: ServerResponse, statusCode: number, body: unknown): void {
  const payload = Buffer.from(JSON.stringify(body), 'utf8');
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': String(payload.length),
    'Cache-Control': 'no-store',
  });
  res.end(payload);
}

async function readBodyText(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > DEFAULT_MAX_REQUEST_BYTES) {
      throw new Error('请求体超过允许上限 (1MB)');
    }
    chunks.push(buf);
  }
  return Buffer.concat(chunks).toString('utf8');
}

async function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const raw = await readBodyText(req);
  if (!raw.trim()) {
    return {};
  }
  const parsed = JSON.parse(raw) as unknown;
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('请求体必须为 JSON 对象');
  }
  return parsed as Record<string, unknown>;
}

function validateModeConfig(raw: unknown): NativeAppSocialMockModeConfig {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('mode 配置必须为 JSON 对象');
  }
  const obj = raw as Record<string, unknown>;
  const mode = typeof obj.mode === 'string' ? obj.mode.trim() : '';
  if (!ALLOWED_MODES.has(mode)) {
    throw new Error(
      `不支持的 mock 模式 "${mode}"，可选值: ${Array.from(ALLOWED_MODES).join(', ')}`,
    );
  }
  const cfg: NativeAppSocialMockModeConfig = { mode: mode as NativeAppSocialMockMode };
  const stringFields = [
    'wxOpenId',
    'wxUnionId',
    'wxNickname',
    'wxHeadImgUrl',
    'wxErrmsg',
    'appleTokenSub',
    'appleMismatchSub',
    'appleError',
    'appleErrorDescription',
  ] as const;
  for (const field of stringFields) {
    const val = obj[field];
    if (typeof val === 'string' && val.trim() !== '') {
      cfg[field] = val.trim();
    }
  }
  if (typeof obj.wxSex === 'number' && Number.isFinite(obj.wxSex)) {
    cfg.wxSex = Math.trunc(obj.wxSex);
  }
  if (typeof obj.wxErrcode === 'number' && Number.isFinite(obj.wxErrcode)) {
    cfg.wxErrcode = Math.trunc(obj.wxErrcode);
  }
  return cfg;
}

// ==============================================================================
// 替身服务主体
// ==============================================================================

/**
 * 启动本地回环原生 App 聚合离线社交协议替身服务（默认 `127.0.0.1:0` 自动分配空闲端口）。
 */
export async function startNativeAppSocialMockServer(
  options: StartNativeAppSocialMockServerOptions = {},
): Promise<NativeAppSocialMockServerHandle> {
  const host = options.host ?? DEFAULT_HOST;
  const requestedPort = options.port ?? 0;
  const kid = options.kid?.trim() || DEFAULT_KID;

  // 进程级持久化 RSA-2048 密钥对；reset 不重建以兼容后端 JWKS 缓存
  const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwk = buildAppleRsaJwk(publicKey, kid);
  const jwksPayload = { keys: [jwk] };

  let currentMode: NativeAppSocialMockModeConfig = options.initialMode
    ? validateModeConfig(options.initialMode)
    : { mode: 'ok' };
  let requestSeq = 0;
  let wxTokenSeq = 0;
  let appleTokenSeq = 0;
  let revokeCount = 0;
  let lastSignedSubject = '';
  const lastSignedSubjectByAud = new Map<string, string>();
  const wxUserByToken = new Map<string, WechatAppUserRecord>();
  const wxUserByOpenId = new Map<string, WechatAppUserRecord>();
  const requests: CapturedNativeAppSocialRequest[] = [];
  let baseUrl = '';

  const recordRequest = (
    entry: Omit<CapturedNativeAppSocialRequest, 'id' | 'receivedAt'>,
  ): CapturedNativeAppSocialRequest => {
    requestSeq += 1;
    const captured: CapturedNativeAppSocialRequest = {
      id: requestSeq,
      receivedAt: new Date().toISOString(),
      ...entry,
    };
    requests.push(captured);
    return captured;
  };

  const signAppleIdToken = (input: SignAppleIdTokenInput): SignAppleIdTokenResult => {
    const aud = input.aud.trim();
    const sub = input.sub.trim();
    if (!aud || !sub) {
      throw new Error('signAppleIdToken 需要非空 aud 与 sub');
    }
    const iss = input.iss?.trim() || baseUrl;
    const effectiveKid = input.kid?.trim() || kid;
    const ttl =
      typeof input.expiresInSeconds === 'number' && Number.isFinite(input.expiresInSeconds)
        ? Math.trunc(input.expiresInSeconds)
        : DEFAULT_ID_TOKEN_TTL_SECONDS;
    const effectiveNonce = input.rawNonce ? sha256Hex(input.rawNonce) : input.nonce?.trim() || undefined;
    const { identityToken, exp } = signRs256Jwt(privateKey, effectiveKid, {
      iss,
      aud,
      sub,
      email: input.email?.trim() || undefined,
      emailVerified: input.emailVerified,
      nonce: effectiveNonce,
      expiresInSeconds: ttl,
    });
    lastSignedSubject = sub;
    lastSignedSubjectByAud.set(aud, sub);
    return {
      identityToken,
      kid: effectiveKid,
      iss,
      aud,
      sub,
      nonce: effectiveNonce,
      exp,
    };
  };

  const resetState = (opts: NativeAppSocialMockResetOptions = {}): void => {
    requests.length = 0;
    lastSignedSubject = '';
    lastSignedSubjectByAud.clear();
    wxUserByToken.clear();
    wxUserByOpenId.clear();
    if (opts.resetMode !== false) {
      currentMode = { mode: 'ok' };
    }
    if (opts.resetCounters) {
      wxTokenSeq = 0;
      appleTokenSeq = 0;
      revokeCount = 0;
    }
  };

  const server = http.createServer(async (req, res) => {
    try {
      const method = (req.method ?? 'GET').toUpperCase();
      const parsedUrl = new URL(req.url ?? '/', `http://${host}`);
      const pathname = parsedUrl.pathname;

      // 1. 控制面路由
      if (pathname === '/__mock/health' && method === 'GET') {
        const health: NativeAppSocialMockHealth = {
          status: 'ok',
          mode: currentMode.mode,
          kid,
          issuer: baseUrl,
          tokenIssueCount: wxTokenSeq + appleTokenSeq,
          revokeCount,
          requestCount: requests.length,
        };
        sendJson(res, 200, health);
        return;
      }

      if (pathname === '/__mock/mode' && method === 'GET') {
        sendJson(res, 200, { ...currentMode });
        return;
      }

      if (pathname === '/__mock/mode' && method === 'POST') {
        const body = await readJsonBody(req);
        currentMode = validateModeConfig(body);
        sendJson(res, 200, { ...currentMode });
        return;
      }

      if (pathname === '/__mock/requests' && method === 'GET') {
        const afterIdRaw = parsedUrl.searchParams.get('afterId');
        const pathFilter = parsedUrl.searchParams.get('path')?.trim() ?? '';
        const afterId = afterIdRaw ? Number.parseInt(afterIdRaw, 10) : 0;
        const filtered = requests.filter((item) => {
          if (Number.isFinite(afterId) && item.id <= afterId) {
            return false;
          }
          if (pathFilter && !item.path.includes(pathFilter)) {
            return false;
          }
          return true;
        });
        sendJson(res, 200, { requests: filtered });
        return;
      }

      if (pathname === '/__mock/reset' && method === 'POST') {
        const body = await readJsonBody(req);
        resetState({
          resetMode: typeof body.resetMode === 'boolean' ? body.resetMode : true,
          resetCounters: typeof body.resetCounters === 'boolean' ? body.resetCounters : false,
        });
        sendJson(res, 200, { status: 'ok', mode: currentMode.mode, kid });
        return;
      }

      if (pathname === '/__mock/apple/sign-id-token' && method === 'POST') {
        const body = await readJsonBody(req);
        const aud = typeof body.aud === 'string' ? body.aud : '';
        const sub = typeof body.sub === 'string' ? body.sub : '';
        const signed = signAppleIdToken({
          aud,
          sub,
          iss: typeof body.iss === 'string' ? body.iss : undefined,
          email: typeof body.email === 'string' ? body.email : undefined,
          emailVerified: typeof body.emailVerified === 'boolean' ? body.emailVerified : undefined,
          rawNonce: typeof body.rawNonce === 'string' ? body.rawNonce : undefined,
          nonce: typeof body.nonce === 'string' ? body.nonce : undefined,
          expiresInSeconds:
            typeof body.expiresInSeconds === 'number' ? body.expiresInSeconds : undefined,
          kid: typeof body.kid === 'string' ? body.kid : undefined,
        });
        sendJson(res, 200, signed);
        return;
      }

      // 2. 微信开放平台 App 授权换码接口
      if (pathname === '/sns/oauth2/access_token' && method === 'GET') {
        const appId = parsedUrl.searchParams.get('appid')?.trim() ?? '';
        const secret = parsedUrl.searchParams.get('secret') ?? '';
        const code = parsedUrl.searchParams.get('code')?.trim() ?? '';
        const grantType = parsedUrl.searchParams.get('grant_type')?.trim() ?? '';

        if (currentMode.mode === 'wx-code-invalid') {
          const errcode = currentMode.wxErrcode ?? 40029;
          const errmsg = currentMode.wxErrmsg ?? 'invalid code';
          recordRequest({
            method,
            path: pathname,
            mode: currentMode.mode,
            respondedStatus: 200,
            injectedFault: 'wx-code-invalid',
            errcode,
            appId: appId || undefined,
            code: code || undefined,
            grantType: grantType || undefined,
            hasSecret: secret.length > 0,
          });
          sendJson(res, 200, { errcode, errmsg });
          return;
        }

        const derived = deriveWechatAppSession(appId || 'wx_default', code || 'default');
        const openid = currentMode.wxOpenId ?? derived.openid;
        const unionid = currentMode.wxUnionId ?? derived.unionid;
        wxTokenSeq += 1;
        const accessToken = `mock_wxapp_at_${wxTokenSeq}`;
        const refreshToken = `mock_wxapp_rt_${wxTokenSeq}`;
        const userRecord: WechatAppUserRecord = {
          openid,
          unionid,
          nickname: currentMode.wxNickname ?? `微信App测试会员_${openid.slice(-6)}`,
          headimgurl: currentMode.wxHeadImgUrl ?? DEFAULT_WX_AVATAR_URL,
          sex: currentMode.wxSex ?? 1,
        };
        wxUserByToken.set(accessToken, userRecord);
        wxUserByOpenId.set(openid, userRecord);

        recordRequest({
          method,
          path: pathname,
          mode: currentMode.mode,
          respondedStatus: 200,
          appId: appId || undefined,
          code: code || undefined,
          grantType: grantType || undefined,
          hasSecret: secret.length > 0,
          issuedRefreshTokenSha256: sha256Hex(refreshToken),
        });
        sendJson(res, 200, {
          access_token: accessToken,
          expires_in: 7200,
          refresh_token: refreshToken,
          openid,
          scope: 'snsapi_userinfo',
          unionid,
        });
        return;
      }

      // 3. 微信开放平台 App 用户资料接口
      if (pathname === '/sns/userinfo' && method === 'GET') {
        const accessToken = parsedUrl.searchParams.get('access_token')?.trim() ?? '';
        const openIdParam = parsedUrl.searchParams.get('openid')?.trim() ?? '';
        const lang = parsedUrl.searchParams.get('lang')?.trim() ?? '';
        const matched =
          (accessToken ? wxUserByToken.get(accessToken) : undefined) ??
          (openIdParam ? wxUserByOpenId.get(openIdParam) : undefined);
        const fallbackDerived = deriveWechatAppSession('wx_fallback', openIdParam || 'default');
        const userRecord: WechatAppUserRecord = matched ?? {
          openid: currentMode.wxOpenId ?? (openIdParam || fallbackDerived.openid),
          unionid: currentMode.wxUnionId ?? fallbackDerived.unionid,
          nickname: currentMode.wxNickname ?? '微信App测试会员',
          headimgurl: currentMode.wxHeadImgUrl ?? DEFAULT_WX_AVATAR_URL,
          sex: currentMode.wxSex ?? 1,
        };

        recordRequest({
          method,
          path: pathname,
          mode: currentMode.mode,
          respondedStatus: 200,
          lang: lang || undefined,
          hasAccessToken: accessToken.length > 0,
        });
        sendJson(res, 200, {
          openid: userRecord.openid,
          nickname: userRecord.nickname,
          sex: userRecord.sex,
          province: '',
          city: '',
          country: 'CN',
          headimgurl: userRecord.headimgurl,
          privilege: [],
          unionid: userRecord.unionid,
        });
        return;
      }

      // 4. Apple JWKS 公钥集合接口
      if (pathname === '/auth/keys' && method === 'GET') {
        recordRequest({
          method,
          path: pathname,
          mode: currentMode.mode,
          respondedStatus: 200,
        });
        sendJson(res, 200, jwksPayload);
        return;
      }

      // 5. Apple 授权码换取 refresh_token / id_token 接口
      if (pathname === '/auth/token' && method === 'POST') {
        const rawBody = await readBodyText(req);
        const form = new URLSearchParams(rawBody);
        const clientId = form.get('client_id')?.trim() ?? '';
        const clientSecret = form.get('client_secret') ?? '';
        const code = form.get('code')?.trim() ?? '';
        const grantType = form.get('grant_type')?.trim() ?? '';
        const inspection = inspectEs256ClientSecret(clientSecret, clientId || undefined);

        if (currentMode.mode === 'apple-token-error') {
          const error = currentMode.appleError ?? 'invalid_grant';
          const errorDescription = currentMode.appleErrorDescription ?? 'mock apple token exchange rejected';
          recordRequest({
            method,
            path: pathname,
            mode: currentMode.mode,
            respondedStatus: 400,
            injectedFault: 'apple-token-error',
            error,
            clientId: clientId || undefined,
            code: code || undefined,
            grantType: grantType || undefined,
            hasClientSecret: clientSecret.length > 0,
            clientSecretValid: inspection.valid,
            clientSecretAlg: inspection.alg,
            clientSecretKid: inspection.kid,
            clientSecretTeamId: inspection.teamId,
          });
          sendJson(res, 400, { error, error_description: errorDescription });
          return;
        }

        if (grantType !== 'authorization_code' || !clientId || !code || !inspection.valid) {
          recordRequest({
            method,
            path: pathname,
            mode: currentMode.mode,
            respondedStatus: 400,
            error: 'invalid_request',
            clientId: clientId || undefined,
            code: code || undefined,
            grantType: grantType || undefined,
            hasClientSecret: clientSecret.length > 0,
            clientSecretValid: inspection.valid,
            clientSecretAlg: inspection.alg,
            clientSecretKid: inspection.kid,
            clientSecretTeamId: inspection.teamId,
          });
          sendJson(res, 400, {
            error: 'invalid_request',
            error_description: inspection.valid ? 'missing required token parameters' : inspection.reason,
          });
          return;
        }

        const expectedSub =
          currentMode.appleTokenSub ??
          lastSignedSubjectByAud.get(clientId) ??
          (lastSignedSubject || deriveAppleSubject(clientId, code));
        const tokenSub =
          currentMode.mode === 'apple-token-sub-mismatch'
            ? (currentMode.appleMismatchSub ?? `${expectedSub}-mismatch`)
            : expectedSub;
        const { identityToken } = signRs256Jwt(privateKey, kid, {
          iss: baseUrl,
          aud: clientId,
          sub: tokenSub,
          expiresInSeconds: DEFAULT_ID_TOKEN_TTL_SECONDS,
        });
        appleTokenSeq += 1;
        const accessToken = `mock_apple_at_${appleTokenSeq}`;
        const refreshToken = `mock_apple_rt_${appleTokenSeq}`;

        recordRequest({
          method,
          path: pathname,
          mode: currentMode.mode,
          respondedStatus: 200,
          injectedFault:
            currentMode.mode === 'apple-token-sub-mismatch' ? 'apple-token-sub-mismatch' : undefined,
          clientId,
          code,
          grantType,
          hasClientSecret: true,
          clientSecretValid: true,
          clientSecretAlg: inspection.alg,
          clientSecretKid: inspection.kid,
          clientSecretTeamId: inspection.teamId,
          issuedRefreshTokenSha256: sha256Hex(refreshToken),
        });
        sendJson(res, 200, {
          access_token: accessToken,
          token_type: 'Bearer',
          expires_in: 3600,
          refresh_token: refreshToken,
          id_token: identityToken,
        });
        return;
      }

      // 6. Apple 刷新令牌吊销接口
      if (pathname === '/auth/revoke' && method === 'POST') {
        const rawBody = await readBodyText(req);
        const form = new URLSearchParams(rawBody);
        const clientId = form.get('client_id')?.trim() ?? '';
        const clientSecret = form.get('client_secret') ?? '';
        const token = form.get('token') ?? '';
        const tokenTypeHint = form.get('token_type_hint')?.trim() ?? '';
        const inspection = inspectEs256ClientSecret(clientSecret, clientId || undefined);
        const tokenSha256 = token ? sha256Hex(token) : undefined;

        if (!clientId || !token || !inspection.valid) {
          recordRequest({
            method,
            path: pathname,
            mode: currentMode.mode,
            respondedStatus: 400,
            error: 'invalid_request',
            clientId: clientId || undefined,
            hasClientSecret: clientSecret.length > 0,
            hasToken: token.length > 0,
            tokenTypeHint: tokenTypeHint || undefined,
            tokenSha256,
            clientSecretValid: inspection.valid,
            clientSecretAlg: inspection.alg,
            clientSecretKid: inspection.kid,
            clientSecretTeamId: inspection.teamId,
          });
          sendJson(res, 400, {
            error: 'invalid_request',
            error_description: inspection.valid ? 'missing required revoke parameters' : inspection.reason,
          });
          return;
        }

        revokeCount += 1;
        if (currentMode.mode === 'apple-revoke-error') {
          recordRequest({
            method,
            path: pathname,
            mode: currentMode.mode,
            respondedStatus: 500,
            injectedFault: 'apple-revoke-error',
            error: 'server_error',
            clientId,
            hasClientSecret: true,
            hasToken: true,
            tokenTypeHint: tokenTypeHint || undefined,
            tokenSha256,
            clientSecretValid: true,
            clientSecretAlg: inspection.alg,
            clientSecretKid: inspection.kid,
            clientSecretTeamId: inspection.teamId,
          });
          sendJson(res, 500, { error: 'server_error' });
          return;
        }

        recordRequest({
          method,
          path: pathname,
          mode: currentMode.mode,
          respondedStatus: 200,
          clientId,
          hasClientSecret: true,
          hasToken: true,
          tokenTypeHint: tokenTypeHint || undefined,
          tokenSha256,
          clientSecretValid: true,
          clientSecretAlg: inspection.alg,
          clientSecretKid: inspection.kid,
          clientSecretTeamId: inspection.teamId,
        });
        sendJson(res, 200, {});
        return;
      }

      sendJson(res, 404, { error: 'not_found', path: pathname });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      sendJson(res, 400, { error: 'bad_request', message: msg });
    }
  });

  await new Promise<void>((resolve, reject) => {
    const onError = (err: Error): void => {
      server.off('listening', onListening);
      reject(err);
    };
    const onListening = (): void => {
      server.off('error', onError);
      resolve();
    };
    server.once('error', onError);
    server.once('listening', onListening);
    server.listen(requestedPort, host);
  });

  const addr = server.address();
  if (!addr || typeof addr === 'string') {
    server.close();
    throw new Error('未能获取原生 App 社交替身监听地址');
  }
  const boundHost = addr.address.includes(':') ? `[${addr.address}]` : addr.address;
  const boundPort = addr.port;
  baseUrl = `http://${boundHost}:${boundPort}`;

  return {
    baseUrl,
    host: addr.address,
    port: boundPort,
    kid,
    setMode(config: NativeAppSocialMockModeConfig): void {
      currentMode = validateModeConfig(config);
    },
    getMode(): NativeAppSocialMockModeConfig {
      return { ...currentMode };
    },
    signAppleIdToken,
    getRequests(filter?: { afterId?: number; path?: string }): CapturedNativeAppSocialRequest[] {
      const afterId = filter?.afterId ?? 0;
      const pathFilter = filter?.path?.trim() ?? '';
      return requests
        .filter((item) => item.id > afterId && (!pathFilter || item.path.includes(pathFilter)))
        .map((item) => ({ ...item }));
    },
    reset(opts?: NativeAppSocialMockResetOptions): void {
      resetState(opts);
    },
    close(): Promise<void> {
      return new Promise<void>((resolve, reject) => {
        server.close((err) => {
          if (err) {
            reject(err);
            return;
          }
          resolve();
        });
      });
    },
  };
}

// ==============================================================================
// 控制面 HTTP 客户端
// ==============================================================================

/**
 * 原生 App 聚合离线社交协议替身控制面 HTTP 客户端。
 */
export class NativeAppSocialMockClient {
  private readonly baseUrl: string;

  constructor(baseUrl: string) {
    this.baseUrl = baseUrl.replace(/\/+$/, '');
  }

  /**
   * 探测替身服务健康状态与计数器快照。
   */
  async health(): Promise<NativeAppSocialMockHealth> {
    const resp = await fetch(`${this.baseUrl}/__mock/health`, {
      method: 'GET',
      signal: AbortSignal.timeout(10_000),
    });
    if (!resp.ok) {
      throw new Error(`NativeAppSocialMockClient health 失败: HTTP ${resp.status}`);
    }
    return (await resp.json()) as NativeAppSocialMockHealth;
  }

  /**
   * 查询当前故障注入模式与覆写配置。
   */
  async getMode(): Promise<NativeAppSocialMockModeConfig> {
    const resp = await fetch(`${this.baseUrl}/__mock/mode`, {
      method: 'GET',
      signal: AbortSignal.timeout(10_000),
    });
    if (!resp.ok) {
      throw new Error(`NativeAppSocialMockClient getMode 失败: HTTP ${resp.status}`);
    }
    return (await resp.json()) as NativeAppSocialMockModeConfig;
  }

  /**
   * 切换替身服务响应模式或故障注入配置。
   */
  async setMode(config: NativeAppSocialMockModeConfig): Promise<NativeAppSocialMockModeConfig> {
    const resp = await fetch(`${this.baseUrl}/__mock/mode`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(config),
      signal: AbortSignal.timeout(10_000),
    });
    if (!resp.ok) {
      throw new Error(`NativeAppSocialMockClient setMode 失败: HTTP ${resp.status}`);
    }
    return (await resp.json()) as NativeAppSocialMockModeConfig;
  }

  /**
   * 调用替身 RSA-2048 私钥动态签发标准 Apple `RS256` JWT `identityToken`。
   */
  async signAppleIdToken(input: SignAppleIdTokenInput): Promise<SignAppleIdTokenResult> {
    const resp = await fetch(`${this.baseUrl}/__mock/apple/sign-id-token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
      signal: AbortSignal.timeout(10_000),
    });
    if (!resp.ok) {
      throw new Error(`NativeAppSocialMockClient signAppleIdToken 失败: HTTP ${resp.status}`);
    }
    return (await resp.json()) as SignAppleIdTokenResult;
  }

  /**
   * 拉取脱敏后的入站协议请求留痕。
   */
  async getRequests(
    filter: { afterId?: number; path?: string } = {},
  ): Promise<CapturedNativeAppSocialRequest[]> {
    const url = new URL(`${this.baseUrl}/__mock/requests`);
    if (filter.afterId !== undefined) {
      url.searchParams.set('afterId', String(filter.afterId));
    }
    if (filter.path) {
      url.searchParams.set('path', filter.path);
    }
    const resp = await fetch(url, {
      method: 'GET',
      signal: AbortSignal.timeout(10_000),
    });
    if (!resp.ok) {
      throw new Error(`NativeAppSocialMockClient getRequests 失败: HTTP ${resp.status}`);
    }
    const payload = (await resp.json()) as { requests?: CapturedNativeAppSocialRequest[] };
    return Array.isArray(payload.requests) ? payload.requests : [];
  }

  /**
   * 清空请求留痕与主体关联映射，默认同步恢复至 `ok` 模式（保持 RSA-2048 密钥对不变）。
   */
  async reset(options: NativeAppSocialMockResetOptions = {}): Promise<void> {
    const resp = await fetch(`${this.baseUrl}/__mock/reset`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(options),
      signal: AbortSignal.timeout(10_000),
    });
    if (!resp.ok) {
      throw new Error(`NativeAppSocialMockClient reset 失败: HTTP ${resp.status}`);
    }
  }
}

// ==============================================================================
// 独立 CLI 入口
// ==============================================================================

function printCliHelp(): void {
  process.stdout.write(
    [
      '用法: node e2e/src/mocks/native-app-social-mock-server.ts [选项]',
      '',
      '选项:',
      '  --host <host>         监听主机地址（默认 127.0.0.1）',
      '  --port <port>         监听端口（默认 0 自动分配空闲端口）',
      '  --ready-file <path>   原子写入就绪 JSON ({ baseUrl, host, port, kid, pid }) 的文件路径',
      '  -h, --help            显示本帮助信息并退出',
      '',
    ].join('\n'),
  );
}

function parseCliFlags(argv: string[]): Record<string, string> {
  const result: Record<string, string> = {};
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i] ?? '';
    if (token === '-h' || token === '--help') {
      result.help = 'true';
      continue;
    }
    if (!token.startsWith('--')) {
      continue;
    }
    const eqIndex = token.indexOf('=');
    if (eqIndex > 2) {
      result[token.slice(2, eqIndex)] = token.slice(eqIndex + 1);
      continue;
    }
    const key = token.slice(2);
    const nextToken = argv[i + 1];
    if (nextToken !== undefined && !nextToken.startsWith('--')) {
      result[key] = nextToken;
      i += 1;
    } else {
      result[key] = 'true';
    }
  }
  return result;
}

async function runCli(argv: string[]): Promise<void> {
  const flags = parseCliFlags(argv);
  if (flags.help === 'true') {
    printCliHelp();
    process.exit(0);
    return;
  }

  const host = flags.host || DEFAULT_HOST;
  const rawPort = flags.port ? Number.parseInt(flags.port, 10) : 0;
  const port = Number.isFinite(rawPort) && rawPort >= 0 ? rawPort : 0;
  const readyFile = flags['ready-file'] || '';

  const handle = await startNativeAppSocialMockServer({ host, port });

  if (readyFile) {
    const absReady = path.resolve(readyFile);
    fs.mkdirSync(path.dirname(absReady), { recursive: true });
    const tmpReady = `${absReady}.tmp`;
    fs.writeFileSync(
      tmpReady,
      JSON.stringify({
        baseUrl: handle.baseUrl,
        host: handle.host,
        port: handle.port,
        kid: handle.kid,
        pid: process.pid,
      }),
      'utf8',
    );
    fs.renameSync(tmpReady, absReady);
  }

  process.stdout.write(`NativeApp Social Mock Server ready on ${handle.baseUrl}\n`);

  const shutdown = (): void => {
    void handle.close().finally(() => {
      process.exit(0);
    });
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

const isEntrypoint =
  process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isEntrypoint) {
  void runCli(process.argv.slice(2));
}
