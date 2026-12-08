import { createPublicKey, createVerify } from 'node:crypto';
import { afterEach, describe, expect, it } from 'vitest';
import {
  assertAdminProfileExtAuthSocialOn,
  assertExtUserSocialRowMinimalAndZeroPii,
  assertLoginConfigExtAuthSocialOn,
  assertMenuTreeExcludesExtAuthSocial,
  assertSocialCallbackStatus,
  assertSocialEndpointRejectedExtOff,
  assertSocialGrantRejectedExtOff,
  assertSocialLoginSuccessAuditRow,
  assertSocialLoginUrlHasNoBindTicket,
  assertSocialUnbindOperLogRow,
  buildSocialBindTicketRedisKey,
  buildSocialLoginTicketRedisKey,
  computePkceS256Challenge,
  EXT_AUTH_SOCIAL_CODES,
} from '../../src/core/ext-auth-social-rules';
import { type OidcMockIdpHandle, startOidcMockIdp } from '../../src/mocks/oidc-mock-idp';

/**
 * `ext-auth-social` 纯领域规则与本地 RS256 OIDC Mock IdP 协议离线单元测试。
 *
 * @author Ateng
 * @since 2026-12-08
 */

describe('ext-auth-social rules', () => {
  it('builds ticket redis keys and RFC 7636 PKCE S256 challenges deterministically', () => {
    expect(buildSocialLoginTicketRedisKey(' tok_abc ')).toBe(
      'solid:ext:auth-social:login-ticket:tok_abc',
    );
    expect(buildSocialBindTicketRedisKey(' bind_xyz ')).toBe(
      'solid:ext:auth-social:bind-ticket:bind_xyz',
    );
    // RFC 7636 Appendix B 标准测试向量
    expect(computePkceS256Challenge('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk')).toBe(
      'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM',
    );
  });

  it('validates login-config auth-social public metadata and blocks any secret leakage', () => {
    const valid = {
      tenantEnabled: true,
      captchaEnabled: false,
      enabledGrantTypes: ['password', 'social'],
      loginExtensions: [
        {
          id: 'auth-social',
          metadata: {
            providers: [
              {
                providerKey: 'oidc-e2e',
                providerType: 'OIDC',
                displayName: 'OIDC-E2E',
                icon: 'oidc',
                sort: 10,
              },
            ],
          },
        },
      ],
    };
    const parsed = assertLoginConfigExtAuthSocialOn(valid, {
      expectedTenantEnabled: true,
      expectedCaptchaEnabled: false,
      expectedProviderKey: 'oidc-e2e',
      expectedProviderType: 'OIDC',
    });
    expect(parsed).toHaveLength(1);

    expect(() =>
      assertLoginConfigExtAuthSocialOn({
        ...valid,
        loginExtensions: [
          {
            id: 'auth-social',
            metadata: {
              providers: [
                {
                  providerKey: 'oidc-e2e',
                  providerType: 'OIDC',
                  displayName: 'OIDC-E2E',
                  clientSecret: 'leak-secret',
                },
              ],
            },
          },
        ],
      }),
    ).toThrow(/敏感字段|clientSecret/);

    expect(() =>
      assertLoginConfigExtAuthSocialOn({
        ...valid,
        enabledGrantTypes: ['password'],
      }),
    ).toThrow(/social/);
  });

  it('validates admin profile enabledExtensions and rejects ext-auth-social menu pollution', () => {
    assertAdminProfileExtAuthSocialOn(
      { enabledExtensions: ['auth-otp', 'auth-social'] },
      'auth/info',
    );
    expect(() =>
      assertAdminProfileExtAuthSocialOn({ enabledExtensions: ['auth-otp'] }, 'auth/info'),
    ).toThrow(/auth-social/);

    assertMenuTreeExcludesExtAuthSocial(
      [{ id: '1', path: '/system/user', perms: 'system:user:list', children: [] }],
      'routes',
    );
    expect(() =>
      assertMenuTreeExcludesExtAuthSocial(
        [{ id: '2', path: '/ext/auth-social/bindings', children: [] }],
        'routes',
      ),
    ).toThrow(/ext-auth-social/);
  });

  it('enforces ext=off endpoint and grant rejections, callback statuses, and URL safety', () => {
    assertSocialEndpointRejectedExtOff({ status: 401, code: 401 }, 'anonymous', 'anon');
    assertSocialEndpointRejectedExtOff({ status: 404, code: 404 }, 'authenticated', 'auth');
    expect(() =>
      assertSocialEndpointRejectedExtOff({ status: 200, code: 200 }, 'authenticated', 'auth'),
    ).toThrow(/404/);

    assertSocialGrantRejectedExtOff(
      { status: 200, code: EXT_AUTH_SOCIAL_CODES.UNSUPPORTED_GRANT_TYPE },
      'social grant',
    );
    expect(() =>
      assertSocialGrantRejectedExtOff({ status: 200, code: 200 }, 'social grant'),
    ).toThrow(/100001/);

    assertSocialCallbackStatus(
      { mode: 'login', status: 'LOGIN_READY', loginTicket: 'lt-1' },
      'LOGIN_READY',
      'login ready',
    );
    assertSocialCallbackStatus(
      { mode: 'login', status: 'BIND_REQUIRED', bindTicket: 'bt-1' },
      'BIND_REQUIRED',
      'bind required',
    );
    assertSocialCallbackStatus({ mode: 'bind', status: 'BOUND' }, 'BOUND', 'bound');
    assertSocialCallbackStatus({ mode: 'login', status: 'CANCELLED' }, 'CANCELLED', 'cancelled');
    expect(() =>
      assertSocialCallbackStatus(
        { mode: 'login', status: 'BIND_REQUIRED', bindTicket: 'bt-1', loginTicket: 'lt-1' },
        'BIND_REQUIRED',
        'mutually exclusive',
      ),
    ).toThrow(/loginTicket/);

    assertSocialLoginUrlHasNoBindTicket('http://localhost:28000/login?redirect=%2Fdashboard', 'clean');
    expect(() =>
      assertSocialLoginUrlHasNoBindTicket(
        'http://localhost:28000/login?bindTicket=secret-ticket',
        'leak',
      ),
    ).toThrow(/bindTicket/);
  });

  it('enforces ext_user_social 19-column minimal storage, zero PII persistence, and audit contracts', () => {
    const validRow = {
      id: '100',
      tenant_id: '0',
      user_id: '200',
      provider_key: 'oidc-e2e',
      provider_type: 'OIDC',
      external_scope: 'http://127.0.0.1:41234',
      external_user_id: 'sub-1',
      external_union_id: null,
      external_open_id: null,
      external_username: 'social_u1',
      external_nickname: 'Nick',
      external_avatar: 'https://avatars.example.com/a.png',
      bound_time: '2026-12-08 12:00:00',
      last_login_time: '2026-12-08 12:01:00',
      create_by: '1',
      create_time: '2026-12-08 12:00:00',
      update_by: '1',
      update_time: '2026-12-08 12:01:00',
      deleted: 0,
    };
    assertExtUserSocialRowMinimalAndZeroPii(
      validRow,
      {
        tenantId: '0',
        userId: '200',
        providerKey: 'oidc-e2e',
        providerType: 'OIDC',
        externalScope: 'http://127.0.0.1:41234',
        externalUserId: 'sub-1',
        deleted: 0,
      },
      ['secret@example.com', '+8613800138000'],
      'valid row',
    );

    expect(() =>
      assertExtUserSocialRowMinimalAndZeroPii(
        { ...validRow, access_token: 'raw-tok' },
        { providerKey: 'oidc-e2e' },
        [],
        'forbidden col',
      ),
    ).toThrow(/access_token/);

    expect(() =>
      assertExtUserSocialRowMinimalAndZeroPii(
        { ...validRow, external_nickname: 'secret@example.com' },
        { providerKey: 'oidc-e2e' },
        ['secret@example.com'],
        'pii leak',
      ),
    ).toThrow(/secret@example\.com/);

    assertSocialLoginSuccessAuditRow(
      { username: 'e2e_u1', status: 0, msg: '社交账号登录成功' },
      'e2e_u1',
      'login audit',
    );
    assertSocialUnbindOperLogRow(
      { user_name: 'superadmin', module: '社交账号绑定', status: 0 },
      'superadmin',
      'unbind audit',
    );
  });
});

describe('local RS256 OIDC mock IdP loopback protocol', () => {
  const activeHandles: OidcMockIdpHandle[] = [];

  afterEach(async () => {
    while (activeHandles.length > 0) {
      const handle = activeHandles.pop();
      if (handle) {
        await handle.close();
      }
    }
  });

  it('serves discovery, JWKS, PKCE S256 token exchange, RS256 ID token verification, userinfo, and cancel', async () => {
    const idp = await startOidcMockIdp({
      clientId: 'unit-client',
      clientSecret: 'unit-secret',
      initialSubject: {
        sub: 'unit-sub-1',
        name: 'Unit User',
        preferredUsername: 'unit_u1',
        email: 'unit@example.com',
      },
    });
    activeHandles.push(idp);

    const discResp = await fetch(`${idp.issuer}/.well-known/openid-configuration`);
    expect(discResp.status).toBe(200);
    const discovery = (await discResp.json()) as Record<string, unknown>;
    expect(discovery.issuer).toBe(idp.issuer);
    expect(discovery.id_token_signing_alg_values_supported).toEqual(['RS256']);

    const jwksResp = await fetch(String(discovery.jwks_uri));
    expect(jwksResp.status).toBe(200);
    const jwks = (await jwksResp.json()) as { keys: Array<Record<string, string>> };
    expect(jwks.keys).toHaveLength(1);

    const codeVerifier = 'unit-pkce-verifier-string-1234567890-abcdef';
    const codeChallenge = computePkceS256Challenge(codeVerifier);
    const dynamicRedirectUri = 'http://localhost:28000/auth/social/callback';
    const nonce = 'nonce-unit-1';
    const state = 'state-unit-1';

    const authUrl = new URL(String(discovery.authorization_endpoint));
    authUrl.searchParams.set('response_type', 'code');
    authUrl.searchParams.set('client_id', 'unit-client');
    authUrl.searchParams.set('redirect_uri', dynamicRedirectUri);
    authUrl.searchParams.set('scope', 'openid profile email');
    authUrl.searchParams.set('state', state);
    authUrl.searchParams.set('nonce', nonce);
    authUrl.searchParams.set('code_challenge', codeChallenge);
    authUrl.searchParams.set('code_challenge_method', 'S256');

    const authResp = await fetch(authUrl, { redirect: 'manual' });
    expect(authResp.status).toBe(302);
    const location = authResp.headers.get('location');
    expect(location).toBeTruthy();
    const callbackUrl = new URL(location!);
    expect(callbackUrl.origin + callbackUrl.pathname).toBe(dynamicRedirectUri);
    expect(callbackUrl.searchParams.get('state')).toBe(state);
    const authCode = callbackUrl.searchParams.get('code')!;
    expect(authCode).toBeTruthy();

    // 错误 code_verifier 应被拒绝并消费一次性 code
    const badTokenResp = await fetch(String(discovery.token_endpoint), {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code: authCode,
        client_id: 'unit-client',
        client_secret: 'unit-secret',
        redirect_uri: dynamicRedirectUri,
        code_verifier: 'wrong-verifier',
      }),
    });
    expect(badTokenResp.status).toBe(400);

    // 重新授权并正常兑换 RS256 ID Token
    const authResp2 = await fetch(authUrl, { redirect: 'manual' });
    const authCode2 = new URL(authResp2.headers.get('location')!).searchParams.get('code')!;
    const tokenResp = await fetch(String(discovery.token_endpoint), {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code: authCode2,
        client_id: 'unit-client',
        client_secret: 'unit-secret',
        redirect_uri: dynamicRedirectUri,
        code_verifier: codeVerifier,
      }),
    });
    expect(tokenResp.status).toBe(200);
    const tokenBody = (await tokenResp.json()) as { access_token: string; id_token: string };
    expect(tokenBody.access_token).toBeTruthy();
    expect(tokenBody.id_token).toBeTruthy();

    // 用 /jwks 导出的公钥真实校验 RS256 JWS 签名与标准 Claims
    const [rawHeader, rawPayload, rawSig] = tokenBody.id_token.split('.');
    const header = JSON.parse(Buffer.from(rawHeader!, 'base64url').toString('utf8')) as {
      alg: string;
      kid: string;
    };
    const payload = JSON.parse(Buffer.from(rawPayload!, 'base64url').toString('utf8')) as {
      iss: string;
      sub: string;
      aud: string;
      nonce: string;
    };
    expect(header.alg).toBe('RS256');
    expect(header.kid).toBe(jwks.keys[0]!.kid);
    expect(payload.iss).toBe(idp.issuer);
    expect(payload.sub).toBe('unit-sub-1');
    expect(payload.aud).toBe('unit-client');
    expect(payload.nonce).toBe(nonce);

    const publicKey = createPublicKey({ key: jwks.keys[0]!, format: 'jwk' });
    const verifier = createVerify('RSA-SHA256');
    verifier.update(`${rawHeader}.${rawPayload}`);
    expect(verifier.verify(publicKey, Buffer.from(rawSig!, 'base64url'))).toBe(true);

    // Bearer UserInfo 核验
    const userInfoResp = await fetch(String(discovery.userinfo_endpoint), {
      headers: { Authorization: `Bearer ${tokenBody.access_token}` },
    });
    expect(userInfoResp.status).toBe(200);
    const userInfo = (await userInfoResp.json()) as { sub: string; email: string };
    expect(userInfo.sub).toBe('unit-sub-1');
    expect(userInfo.email).toBe('unit@example.com');

    // 动态切换为取消授权模式
    const subjResp = await fetch(`${idp.issuer}/__mock/subject`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sub: 'unit-cancel', outcome: 'cancel' }),
    });
    expect(subjResp.status).toBe(200);

    const cancelAuthResp = await fetch(authUrl, { redirect: 'manual' });
    expect(cancelAuthResp.status).toBe(302);
    const cancelLoc = new URL(cancelAuthResp.headers.get('location')!);
    expect(cancelLoc.searchParams.get('error')).toBe('access_denied');
    expect(cancelLoc.searchParams.get('state')).toBe(state);

    const stats = idp.getStats();
    expect(stats.discoveryCount).toBe(1);
    expect(stats.jwksCount).toBe(1);
    expect(stats.pkceVerifiedCount).toBe(1);
    expect(stats.cancelCount).toBe(1);
    expect(stats.lastTokenRedirectUri).toBe(dynamicRedirectUri);
  });
});
