import { createHash, createSign, generateKeyPairSync, randomBytes } from 'node:crypto';
import fs from 'node:fs';
import http, { type IncomingMessage, type ServerResponse } from 'node:http';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

/**
 * 本地零后门 RS256 OIDC + PKCE S256 Mock IdP 服务：
 * 为全栈黑盒 E2E 与单元测试提供标准 `openid-configuration`、`/jwks`、`/authorize`、`/token`、`/userinfo`
 * 协议闭环及本机环回主体/授权结果动态切换控制端点（`/__mock/*`），严禁引入外部 Mock 依赖或修改被测服务端源码。
 *
 * @author Ateng
 * @since 2026-12-08
 */

export interface OidcMockSubjectProfile {
  sub: string;
  name?: string;
  preferredUsername?: string;
  picture?: string;
  email?: string;
  emailVerified?: boolean;
  phoneNumber?: string;
  outcome?: 'approve' | 'cancel';
  cancelError?: string;
  cancelErrorDescription?: string;
}

export interface OidcMockIdpStats {
  discoveryCount: number;
  jwksCount: number;
  authorizeCount: number;
  tokenCount: number;
  userinfoCount: number;
  pkceVerifiedCount: number;
  cancelCount: number;
  lastAuthorizeRedirectUri: string | null;
  lastTokenRedirectUri: string | null;
  lastSubject: string | null;
}

export interface StartOidcMockIdpOptions {
  host?: string;
  port?: number;
  clientId?: string;
  clientSecret?: string;
  initialSubject?: OidcMockSubjectProfile;
}

export interface OidcMockIdpHandle {
  readonly issuer: string;
  readonly port: number;
  readonly host: string;
  readonly clientId: string;
  readonly clientSecret: string;
  setSubject(profile: OidcMockSubjectProfile): void;
  getStats(): OidcMockIdpStats;
  reset(): void;
  close(): Promise<void>;
}

interface AuthCodeRecord {
  clientId: string;
  redirectUri: string;
  nonce?: string;
  codeChallenge?: string;
  codeChallengeMethod?: string;
  scope: string;
  subject: OidcMockSubjectProfile;
  createdAt: number;
}

interface AccessTokenRecord {
  subject: OidcMockSubjectProfile;
  createdAt: number;
}

const DEFAULT_HOST = '127.0.0.1';
const DEFAULT_CLIENT_ID = 'e2e-oidc-client';
const DEFAULT_CLIENT_SECRET = 'e2e-oidc-test-secret';
const JWK_KEY_ID = 'oidc-e2e-rs256-1';
const CODE_TTL_MS = 5 * 60 * 1000;
const TOKEN_TTL_MS = 10 * 60 * 1000;
const MOCK_AVATAR_PNG_BYTES = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  'base64',
);

function createDefaultSubject(baseIssuer = ''): OidcMockSubjectProfile {
  return {
    sub: 'oidc-e2e-sub-default',
    name: 'OIDC 测试用户',
    preferredUsername: 'oidc_e2e_user',
    picture: baseIssuer ? `${baseIssuer}/__mock/avatar/oidc-e2e-default.png` : undefined,
    email: 'oidc-e2e-default@example.com',
    emailVerified: true,
    phoneNumber: '+8613800138000',
    outcome: 'approve',
  };
}

function sendJson(res: ServerResponse, statusCode: number, body: unknown): void {
  const payload = JSON.stringify(body);
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(payload);
}

function sendRedirect(res: ServerResponse, location: string): void {
  res.statusCode = 302;
  res.setHeader('Location', location);
  res.setHeader('Cache-Control', 'no-store');
  res.end();
}

function isAllowedHttpUrl(rawUri: string): boolean {
  try {
    const parsed = new URL(rawUri);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

async function readRequestBodyText(req: IncomingMessage, maxBytes = 64 * 1024): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    const chunks: Buffer[] = [];
    let totalBytes = 0;

    req.on('data', (chunk: Buffer) => {
      totalBytes += chunk.length;
      if (totalBytes > maxBytes) {
        reject(new Error('Request body too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function extractClientCredentials(
  req: IncomingMessage,
  formParams: URLSearchParams,
): { clientId: string; clientSecret: string } {
  const authHeader = req.headers.authorization;
  if (typeof authHeader === 'string' && authHeader.toLowerCase().startsWith('basic ')) {
    const rawCreds = Buffer.from(authHeader.slice(6).trim(), 'base64').toString('utf8');
    const sepIndex = rawCreds.indexOf(':');
    if (sepIndex >= 0) {
      return {
        clientId: decodeURIComponent(rawCreds.slice(0, sepIndex)),
        clientSecret: decodeURIComponent(rawCreds.slice(sepIndex + 1)),
      };
    }
  }
  return {
    clientId: formParams.get('client_id') ?? '',
    clientSecret: formParams.get('client_secret') ?? '',
  };
}

function buildUserInfoPayload(subject: OidcMockSubjectProfile): Record<string, unknown> {
  return {
    sub: subject.sub,
    name: subject.name ?? subject.preferredUsername ?? subject.sub,
    preferred_username: subject.preferredUsername ?? subject.sub,
    picture: subject.picture,
    email: subject.email,
    email_verified: subject.emailVerified ?? true,
    phone_number: subject.phoneNumber,
  };
}

/**
 * 启动本地零后门 RS256 OIDC Mock IdP 服务器，返回带动态主体切换与统计断言能力的句柄。
 *
 * @param options 监听主机、端口、客户端凭据与初始模拟主体
 * @return 已就绪的 {@link OidcMockIdpHandle} 实例
 */
export async function startOidcMockIdp(
  options: StartOidcMockIdpOptions = {},
): Promise<OidcMockIdpHandle> {
  const host = options.host?.trim() || DEFAULT_HOST;
  const requestedPort = options.port ?? 0;
  const clientId = options.clientId?.trim() || DEFAULT_CLIENT_ID;
  const clientSecret = options.clientSecret?.trim() || DEFAULT_CLIENT_SECRET;

  // 启动期生成内存临时 2048 位 RSA 密钥对，用于标准 RS256 ID Token 签发与 /jwks 验签发布
  const { publicKey, privateKey } = generateKeyPairSync('rsa', {
    modulusLength: 2048,
  });
  const exportedJwk = publicKey.export({ format: 'jwk' }) as Record<string, unknown>;
  const publicJwk = {
    kty: String(exportedJwk.kty ?? 'RSA'),
    use: 'sig',
    alg: 'RS256',
    kid: JWK_KEY_ID,
    n: String(exportedJwk.n ?? ''),
    e: String(exportedJwk.e ?? ''),
  };

  let currentSubject: OidcMockSubjectProfile = options.initialSubject
    ? { outcome: 'approve', ...options.initialSubject }
    : createDefaultSubject();

  const authCodes = new Map<string, AuthCodeRecord>();
  const accessTokens = new Map<string, AccessTokenRecord>();

  const stats: OidcMockIdpStats = {
    discoveryCount: 0,
    jwksCount: 0,
    authorizeCount: 0,
    tokenCount: 0,
    userinfoCount: 0,
    pkceVerifiedCount: 0,
    cancelCount: 0,
    lastAuthorizeRedirectUri: null,
    lastTokenRedirectUri: null,
    lastSubject: currentSubject.sub,
  };

  let issuer = '';

  const purgeExpired = (nowMs: number): void => {
    for (const [code, record] of authCodes.entries()) {
      if (nowMs - record.createdAt > CODE_TTL_MS) {
        authCodes.delete(code);
      }
    }
    for (const [token, record] of accessTokens.entries()) {
      if (nowMs - record.createdAt > TOKEN_TTL_MS) {
        accessTokens.delete(token);
      }
    }
  };

  const signIdToken = (subject: OidcMockSubjectProfile, nonce?: string): string => {
    const nowSeconds = Math.floor(Date.now() / 1000);
    const headerSegment = Buffer.from(
      JSON.stringify({ alg: 'RS256', typ: 'JWT', kid: JWK_KEY_ID }),
      'utf8',
    ).toString('base64url');
    const claims: Record<string, unknown> = {
      iss: issuer,
      sub: subject.sub,
      aud: clientId,
      iat: nowSeconds,
      exp: nowSeconds + 300,
      ...buildUserInfoPayload(subject),
    };
    if (nonce) {
      claims.nonce = nonce;
    }
    const payloadSegment = Buffer.from(JSON.stringify(claims), 'utf8').toString('base64url');
    const signingInput = `${headerSegment}.${payloadSegment}`;
    const signatureSegment = createSign('RSA-SHA256')
      .update(signingInput, 'utf8')
      .sign(privateKey, 'base64url');
    return `${signingInput}.${signatureSegment}`;
  };

  const handleRequest = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const method = (req.method ?? 'GET').toUpperCase();
    const requestUrl = new URL(req.url ?? '/', issuer);
    const pathname = requestUrl.pathname;
    purgeExpired(Date.now());

    // 1. OIDC Discovery 元数据文档
    if (method === 'GET' && pathname === '/.well-known/openid-configuration') {
      stats.discoveryCount += 1;
      sendJson(res, 200, {
        issuer,
        authorization_endpoint: `${issuer}/authorize`,
        token_endpoint: `${issuer}/token`,
        userinfo_endpoint: `${issuer}/userinfo`,
        jwks_uri: `${issuer}/jwks`,
        response_types_supported: ['code'],
        grant_types_supported: ['authorization_code'],
        subject_types_supported: ['public'],
        id_token_signing_alg_values_supported: ['RS256'],
        scopes_supported: ['openid', 'profile', 'email'],
        token_endpoint_auth_methods_supported: ['client_secret_post', 'client_secret_basic'],
        code_challenge_methods_supported: ['S256'],
      });
      return;
    }

    // 2. 公钥 JWKS 发布端点
    if (method === 'GET' && pathname === '/jwks') {
      stats.jwksCount += 1;
      sendJson(res, 200, { keys: [publicJwk] });
      return;
    }

    // 2b. 本地环回模拟头像图片（避免真实浏览器加载外部保留域名触发控制台网络报错）
    if (method === 'GET' && pathname.startsWith('/__mock/avatar/')) {
      res.statusCode = 200;
      res.setHeader('Content-Type', 'image/png');
      res.setHeader('Content-Length', String(MOCK_AVATAR_PNG_BYTES.byteLength));
      res.setHeader('Cache-Control', 'no-store');
      res.end(MOCK_AVATAR_PNG_BYTES);
      return;
    }

    // 3. 授权端点（支持同意授权 code 下发与取消授权 error 回跳）
    if (method === 'GET' && pathname === '/authorize') {
      stats.authorizeCount += 1;
      const reqClientId = requestUrl.searchParams.get('client_id') ?? '';
      const redirectUri = requestUrl.searchParams.get('redirect_uri') ?? '';
      const responseType = requestUrl.searchParams.get('response_type') ?? '';
      const state = requestUrl.searchParams.get('state') ?? '';
      const nonce = requestUrl.searchParams.get('nonce') ?? undefined;
      const codeChallenge = requestUrl.searchParams.get('code_challenge') ?? undefined;
      const codeChallengeMethod = requestUrl.searchParams.get('code_challenge_method') ?? undefined;
      const scope = requestUrl.searchParams.get('scope') ?? 'openid profile email';

      if (reqClientId !== clientId) {
        sendJson(res, 400, { error: 'unauthorized_client', error_description: 'client_id mismatch' });
        return;
      }
      if (!isAllowedHttpUrl(redirectUri)) {
        sendJson(res, 400, { error: 'invalid_request', error_description: 'invalid redirect_uri' });
        return;
      }
      if (responseType !== 'code') {
        sendJson(res, 400, { error: 'unsupported_response_type' });
        return;
      }
      if (codeChallenge && codeChallengeMethod !== 'S256') {
        sendJson(res, 400, { error: 'invalid_request', error_description: 'only S256 supported' });
        return;
      }

      stats.lastAuthorizeRedirectUri = redirectUri;
      const redirectTarget = new URL(redirectUri);

      if (currentSubject.outcome === 'cancel') {
        stats.cancelCount += 1;
        if (state) {
          redirectTarget.searchParams.set('state', state);
        }
        redirectTarget.searchParams.set('error', currentSubject.cancelError || 'access_denied');
        redirectTarget.searchParams.set(
          'error_description',
          currentSubject.cancelErrorDescription || 'user_cancelled',
        );
        sendRedirect(res, redirectTarget.toString());
        return;
      }

      const authCode = randomBytes(24).toString('base64url');
      authCodes.set(authCode, {
        clientId: reqClientId,
        redirectUri,
        nonce,
        codeChallenge,
        codeChallengeMethod,
        scope,
        subject: { ...currentSubject },
        createdAt: Date.now(),
      });
      stats.lastSubject = currentSubject.sub;

      redirectTarget.searchParams.set('code', authCode);
      if (state) {
        redirectTarget.searchParams.set('state', state);
      }
      sendRedirect(res, redirectTarget.toString());
      return;
    }

    // 4. Token 兑换端点（验证 client 凭据、单次 code、精确 redirect_uri 与 PKCE S256，签发 RS256 ID Token）
    if (method === 'POST' && pathname === '/token') {
      stats.tokenCount += 1;
      const rawBody = await readRequestBodyText(req);
      const formParams = new URLSearchParams(rawBody);
      const creds = extractClientCredentials(req, formParams);

      if (creds.clientId !== clientId || creds.clientSecret !== clientSecret) {
        sendJson(res, 401, { error: 'invalid_client', error_description: 'client credentials mismatch' });
        return;
      }

      const grantType = formParams.get('grant_type') ?? '';
      if (grantType !== 'authorization_code') {
        sendJson(res, 400, { error: 'unsupported_grant_type' });
        return;
      }

      const code = formParams.get('code') ?? '';
      const record = authCodes.get(code);
      if (!record) {
        sendJson(res, 400, { error: 'invalid_grant', error_description: 'code missing or already consumed' });
        return;
      }
      authCodes.delete(code);

      const tokenRedirectUri = formParams.get('redirect_uri') ?? '';
      if (!tokenRedirectUri || tokenRedirectUri !== record.redirectUri) {
        sendJson(res, 400, { error: 'invalid_grant', error_description: 'redirect_uri mismatch' });
        return;
      }
      stats.lastTokenRedirectUri = tokenRedirectUri;

      if (record.codeChallenge) {
        const codeVerifier = formParams.get('code_verifier') ?? '';
        const computedChallenge = createHash('sha256').update(codeVerifier, 'utf8').digest('base64url');
        if (!codeVerifier || computedChallenge !== record.codeChallenge) {
          sendJson(res, 400, { error: 'invalid_grant', error_description: 'pkce verification failed' });
          return;
        }
        stats.pkceVerifiedCount += 1;
      }

      const idToken = signIdToken(record.subject, record.nonce);
      const accessToken = randomBytes(24).toString('base64url');
      const refreshToken = randomBytes(24).toString('base64url');
      accessTokens.set(accessToken, {
        subject: record.subject,
        createdAt: Date.now(),
      });

      sendJson(res, 200, {
        access_token: accessToken,
        refresh_token: refreshToken,
        token_type: 'Bearer',
        expires_in: 3600,
        scope: record.scope,
        id_token: idToken,
      });
      return;
    }

    // 5. UserInfo 端点
    if (method === 'GET' && pathname === '/userinfo') {
      stats.userinfoCount += 1;
      const authHeader = req.headers.authorization;
      if (typeof authHeader !== 'string' || !authHeader.startsWith('Bearer ')) {
        sendJson(res, 401, { error: 'invalid_token', error_description: 'missing bearer token' });
        return;
      }
      const token = authHeader.slice('Bearer '.length).trim();
      const tokenRecord = accessTokens.get(token);
      if (!tokenRecord) {
        sendJson(res, 401, { error: 'invalid_token', error_description: 'unknown or expired token' });
        return;
      }
      sendJson(res, 200, buildUserInfoPayload(tokenRecord.subject));
      return;
    }

    // 6. E2E 本地编排控制端点（仅供测试动态切换主体、读取协议计数与健康探测）
    if (method === 'GET' && pathname === '/__mock/health') {
      sendJson(res, 200, {
        ok: true,
        issuer,
        port: Number(new URL(issuer).port),
        clientId,
      });
      return;
    }

    if (method === 'POST' && pathname === '/__mock/subject') {
      const rawBody = await readRequestBodyText(req);
      const parsed = JSON.parse(rawBody || '{}') as Partial<OidcMockSubjectProfile>;
      if (!parsed.sub || typeof parsed.sub !== 'string' || !parsed.sub.trim()) {
        sendJson(res, 400, { ok: false, error: 'sub is required' });
        return;
      }
      currentSubject = {
        outcome: parsed.outcome === 'cancel' ? 'cancel' : 'approve',
        sub: parsed.sub.trim(),
        name: parsed.name,
        preferredUsername: parsed.preferredUsername,
        picture: parsed.picture,
        email: parsed.email,
        emailVerified: parsed.emailVerified,
        phoneNumber: parsed.phoneNumber,
        cancelError: parsed.cancelError,
        cancelErrorDescription: parsed.cancelErrorDescription,
      };
      stats.lastSubject = currentSubject.sub;
      sendJson(res, 200, { ok: true, subject: currentSubject });
      return;
    }

    if (method === 'GET' && pathname === '/__mock/stats') {
      sendJson(res, 200, { ...stats });
      return;
    }

    if (method === 'POST' && pathname === '/__mock/reset') {
      const rawBody = await readRequestBodyText(req);
      let preserveDiscoveryStats = false;
      if (rawBody.trim()) {
        try {
          const parsed = JSON.parse(rawBody) as { preserveDiscoveryStats?: unknown };
          preserveDiscoveryStats = parsed.preserveDiscoveryStats === true;
        } catch {
          preserveDiscoveryStats = false;
        }
      }
      authCodes.clear();
      accessTokens.clear();
      currentSubject = options.initialSubject
        ? { outcome: 'approve', ...options.initialSubject }
        : createDefaultSubject(issuer);
      if (!preserveDiscoveryStats) {
        stats.discoveryCount = 0;
        stats.jwksCount = 0;
      }
      stats.authorizeCount = 0;
      stats.tokenCount = 0;
      stats.userinfoCount = 0;
      stats.pkceVerifiedCount = 0;
      stats.cancelCount = 0;
      stats.lastAuthorizeRedirectUri = null;
      stats.lastTokenRedirectUri = null;
      stats.lastSubject = currentSubject.sub;
      sendJson(res, 200, { ok: true });
      return;
    }

    sendJson(res, 404, { error: 'not_found', path: pathname });
  };

  const server = http.createServer((req, res) => {
    void handleRequest(req, res).catch((err: unknown) => {
      if (!res.headersSent) {
        sendJson(res, 500, {
          error: 'mock_idp_internal_error',
          message: err instanceof Error ? err.message : String(err),
        });
      } else {
        res.end();
      }
    });
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(requestedPort, host, () => {
      server.off('error', reject);
      resolve();
    });
  });

  const addr = server.address();
  if (!addr || typeof addr === 'string') {
    server.close();
    throw new Error('Failed to bind OIDC Mock IdP TCP port');
  }
  const actualPort = addr.port;
  issuer = `http://${host}:${actualPort}`;

  return {
    issuer,
    port: actualPort,
    host,
    clientId,
    clientSecret,
    setSubject(profile: OidcMockSubjectProfile): void {
      currentSubject = { outcome: 'approve', ...profile };
      stats.lastSubject = currentSubject.sub;
    },
    getStats(): OidcMockIdpStats {
      return { ...stats };
    },
    reset(): void {
      authCodes.clear();
      accessTokens.clear();
      currentSubject = options.initialSubject
        ? { outcome: 'approve', ...options.initialSubject }
        : createDefaultSubject();
      stats.discoveryCount = 0;
      stats.jwksCount = 0;
      stats.authorizeCount = 0;
      stats.tokenCount = 0;
      stats.userinfoCount = 0;
      stats.pkceVerifiedCount = 0;
      stats.cancelCount = 0;
      stats.lastAuthorizeRedirectUri = null;
      stats.lastTokenRedirectUri = null;
      stats.lastSubject = currentSubject.sub;
    },
    async close(): Promise<void> {
      server.closeAllConnections?.();
      await new Promise<void>((resolve) => {
        server.close(() => resolve());
      });
    },
  };
}

function parseCliFlags(argv: string[]): Record<string, string> {
  const result: Record<string, string> = {};
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i] ?? '';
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
  const host = flags.host || DEFAULT_HOST;
  const rawPort = flags.port ? Number.parseInt(flags.port, 10) : 0;
  const port = Number.isFinite(rawPort) && rawPort >= 0 ? rawPort : 0;
  const clientId = flags['client-id'] || DEFAULT_CLIENT_ID;
  const clientSecret = flags['client-secret'] || DEFAULT_CLIENT_SECRET;
  const readyFile = flags['ready-file'] || '';

  const handle = await startOidcMockIdp({
    host,
    port,
    clientId,
    clientSecret,
  });

  if (readyFile) {
    const absReady = path.resolve(readyFile);
    fs.mkdirSync(path.dirname(absReady), { recursive: true });
    const tmpReady = `${absReady}.tmp`;
    fs.writeFileSync(
      tmpReady,
      JSON.stringify({
        issuer: handle.issuer,
        port: handle.port,
        host: handle.host,
        clientId: handle.clientId,
      }),
      'utf8',
    );
    fs.renameSync(tmpReady, absReady);
  }

  process.stdout.write(`OIDC Mock IdP ready on ${handle.issuer}\n`);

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
