import { createHash, createSign, generateKeyPairSync, type JsonWebKey } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { AdminProfileResponse, RouteMenuResponse } from '../../src/clients/api-client';
import {
  assertCorsDynamicAllowHeaders,
  assertCorsOriginDenied,
  assertCorsPublicReadOnlyHeaders,
  assertDiscoveryDocumentValid,
  assertJwksZeroPrivateFields,
  assertSsoServerAbsentInProfileAndRoutes,
  assertSsoServerEnabledInProfileAndRoutes,
  assertUserInfoStrictlyScoped,
  computeOidcAtHash,
  decodeCompactJws,
  EXT_SSO_SERVER_ERROR_CODES,
  generatePkceS256Pair,
  SSO_SERVER_EXTENSION_ID,
  SSO_SERVER_PERMS,
  SSO_SERVER_ROUTE_PATH,
  verifyRs256JwtWithJwks,
  type JwkPublicKey,
  type OidcDiscoveryDocument,
} from '../../src/core/ext-sso-server-rules';

/**
 * `ext-sso-server` 纯规则与离线密码学断言单测（零外部服务依赖、运行时临时生成测试密钥对）：
 * 验证 PKCE `S256`、`at_hash`、纯 Node `RS256` JWKS 离线验签与零私钥契约、Discovery 元数据、
 * 方案 A Scope 严格裁剪与 `*_verified` 防虚标、动态 CORS 协议头及管理端路由/扩展能力校验。
 *
 * @author Ateng
 * @since 2026-12-15
 */

function toBase64Url(input: Buffer | string): string {
  return Buffer.from(input).toString('base64url');
}

function createEphemeralRsaSigner(kid: string) {
  const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const pubJwk = publicKey.export({ format: 'jwk' }) as JsonWebKey;
  const jwk: JwkPublicKey = {
    kty: String(pubJwk.kty ?? 'RSA'),
    use: 'sig',
    alg: 'RS256',
    kid,
    n: String(pubJwk.n ?? ''),
    e: String(pubJwk.e ?? ''),
  };

  const signJwt = (payload: Record<string, unknown>, headerKid = kid): string => {
    const headerPart = toBase64Url(JSON.stringify({ alg: 'RS256', typ: 'JWT', kid: headerKid }));
    const payloadPart = toBase64Url(JSON.stringify(payload));
    const signingInput = `${headerPart}.${payloadPart}`;
    const signer = createSign('RSA-SHA256');
    signer.update(signingInput, 'ascii');
    signer.end();
    const signature = signer.sign(privateKey).toString('base64url');
    return `${signingInput}.${signature}`;
  };

  return { jwk, signJwt };
}

function createBaseProfile(overrides: Partial<AdminProfileResponse> = {}): AdminProfileResponse {
  return {
    userId: '100001',
    tenantId: '0',
    tenantName: '默认平台',
    username: 'e2e_sso_user',
    nickname: 'SSO 测试员',
    roles: ['e2e_role'],
    permissions: [],
    enabledExtensions: [SSO_SERVER_EXTENSION_ID],
    tenantEnabled: true,
    passwordNeedsChange: false,
    ...overrides,
  };
}

function createSsoRouteTree(): RouteMenuResponse[] {
  return [
    {
      id: '1000',
      parentId: '0',
      menuType: 'M',
      path: '/system',
      title: '系统管理',
      children: [
        {
          id: '61000',
          parentId: '1000',
          menuType: 'C',
          path: SSO_SERVER_ROUTE_PATH,
          title: '统一身份源',
          children: [],
        },
      ],
    },
  ];
}

describe('ext-sso-server-rules 离线纯规则与密码学核验', () => {
  it('generatePkceS256Pair 与 computeOidcAtHash 符合 RFC 7636 / OIDC Core S256 规范', () => {
    const pkce = generatePkceS256Pair();
    expect(pkce.codeChallengeMethod).toBe('S256');
    expect(pkce.codeVerifier.length).toBeGreaterThanOrEqual(43);
    const recomputedChallenge = createHash('sha256').update(pkce.codeVerifier, 'ascii').digest('base64url');
    expect(pkce.codeChallenge).toBe(recomputedChallenge);

    const sampleToken = 'at_e2e_sample_access_token_value';
    const expectedAtHash = createHash('sha256').update(sampleToken, 'ascii').digest().subarray(0, 16).toString('base64url');
    expect(computeOidcAtHash(sampleToken)).toBe(expectedAtHash);
  });

  it('assertJwksZeroPrivateFields 放行合法公钥并阻断私钥或 CRT 参数泄漏', () => {
    const { jwk } = createEphemeralRsaSigner('k-safe-1');
    expect(() => assertJwksZeroPrivateFields([jwk], '安全公钥集')).not.toThrow();

    for (const secretField of ['d', 'p', 'q', 'dp', 'dq', 'qi', 'oth', 'privateKey']) {
      expect(() =>
        assertJwksZeroPrivateFields([{ ...jwk, [secretField]: 'secret-val' }], `泄露 ${secretField}`),
      ).toThrow(/零私钥|私钥/);
    }
    expect(() => assertJwksZeroPrivateFields([], '空 JWKS')).toThrow(/为空/);
  });

  it('verifyRs256JwtWithJwks 完成签名、Claims、at_hash 及防篡改/过期校验', () => {
    const { jwk, signJwt } = createEphemeralRsaSigner('kid-rot-1');
    const nowSec = 1_780_000_000;
    const accessToken = 'opaque_or_jwt_access_token';
    const token = signJwt({
      iss: 'http://127.0.0.1:28100',
      sub: '100001',
      aud: 'e2e_client_conf',
      nonce: 'n-abc-123',
      tenant_id: '0',
      tenant_code: 'master',
      at_hash: computeOidcAtHash(accessToken),
      iat: nowSec - 10,
      exp: nowSec + 600,
    });

    const decoded = verifyRs256JwtWithJwks(token, [jwk], {
      issuer: 'http://127.0.0.1:28100/',
      audience: 'e2e_client_conf',
      subject: '100001',
      tenantId: '0',
      tenantCode: 'master',
      nonce: 'n-abc-123',
      accessToken,
      nowEpochSeconds: nowSec,
    });
    expect(decoded.kid).toBe('kid-rot-1');
    expect(decodeCompactJws(token).payload.sub).toBe('100001');

    // 篡改载荷必须失败
    const [hdr, , sig] = token.split('.');
    const tamperedPayload = toBase64Url(
      JSON.stringify({
        iss: 'http://127.0.0.1:28100',
        sub: '999999',
        aud: 'e2e_client_conf',
        iat: nowSec - 10,
        exp: nowSec + 600,
      }),
    );
    expect(() =>
      verifyRs256JwtWithJwks(`${hdr}.${tamperedPayload}.${sig}`, [jwk], { nowEpochSeconds: nowSec }),
    ).toThrow(/签名校验失败/);

    // 未知 kid 必须失败
    const unknownKidToken = signJwt({ iss: 'http://127.0.0.1:28100', sub: '100001', iat: nowSec, exp: nowSec + 60 }, 'kid-retired-gone');
    expect(() =>
      verifyRs256JwtWithJwks(unknownKidToken, [jwk], { nowEpochSeconds: nowSec }),
    ).toThrow(/未找到.*kid/);

    // 过期 token 必须失败
    const expiredToken = signJwt({ iss: 'http://127.0.0.1:28100', sub: '100001', iat: nowSec - 200, exp: nowSec - 60 });
    expect(() =>
      verifyRs256JwtWithJwks(expiredToken, [jwk], { nowEpochSeconds: nowSec }),
    ).toThrow(/已过期/);

    // 错误 at_hash 必须失败
    expect(() =>
      verifyRs256JwtWithJwks(token, [jwk], {
        accessToken: 'different_access_token',
        nowEpochSeconds: nowSec,
      }),
    ).toThrow(/at_hash 失配/);
  });

  it('assertDiscoveryDocumentValid 精确校验标准 7 端点路径与 RS256/S256 声明', () => {
    const validDoc: OidcDiscoveryDocument = {
      issuer: 'http://127.0.0.1:28100',
      authorization_endpoint: 'http://127.0.0.1:28100/oauth2/authorize',
      token_endpoint: 'http://127.0.0.1:28100/oauth2/token',
      userinfo_endpoint: 'http://127.0.0.1:28100/oauth2/userinfo',
      jwks_uri: 'http://127.0.0.1:28100/.well-known/jwks.json',
      revocation_endpoint: 'http://127.0.0.1:28100/oauth2/revoke',
      end_session_endpoint: 'http://127.0.0.1:28100/oauth2/logout',
      id_token_signing_alg_values_supported: ['RS256'],
      code_challenge_methods_supported: ['S256'],
    };
    expect(() => assertDiscoveryDocumentValid(validDoc, 'http://127.0.0.1:28100')).not.toThrow();

    expect(() =>
      assertDiscoveryDocumentValid({ ...validDoc, code_challenge_methods_supported: ['plain'] }, 'http://127.0.0.1:28100'),
    ).toThrow(/S256/);
  });

  it('assertUserInfoStrictlyScoped 执行方案 A Scope 裁剪并严禁虚标 *_verified=true 或泄漏 RBAC 字段', () => {
    expect(() =>
      assertUserInfoStrictlyScoped(
        {
          sub: '100001',
          tenant_id: '0',
          tenant_code: 'master',
          preferred_username: 'e2e_user',
          nickname: '测试员',
        },
        ['openid', 'profile'],
        { subject: '100001', tenantId: '0', tenantCode: 'master', username: 'e2e_user', nickname: '测试员' },
      ),
    ).not.toThrow();

    // 未授予 email 时泄露 email 必须被拦截
    expect(() =>
      assertUserInfoStrictlyScoped(
        {
          sub: '100001',
          tenant_id: '0',
          tenant_code: 'master',
          preferred_username: 'e2e_user',
          email: 'leak@example.com',
        },
        ['openid', 'profile'],
      ),
    ).toThrow(/未授予 email/);

    // 严禁虚标 *_verified=true 或泄漏 roles/permissions
    expect(() =>
      assertUserInfoStrictlyScoped(
        { sub: '100001', email: 'a@example.com', email_verified: true },
        ['openid', 'email'],
      ),
    ).toThrow(/email_verified=true/);

    expect(() =>
      assertUserInfoStrictlyScoped(
        { sub: '100001', roles: ['admin'] },
        ['openid'],
      ),
    ).toThrow(/内部字段 "roles"/);
  });

  it('assertCors* 校验公开只读 * 策略、动态 Origin 精确回显及未知源 403 Fail-Closed 拦截', () => {
    expect(() =>
      assertCorsPublicReadOnlyHeaders({ 'access-control-allow-origin': '*' }, 'Discovery'),
    ).not.toThrow();
    expect(() =>
      assertCorsPublicReadOnlyHeaders(
        { 'access-control-allow-origin': '*', 'access-control-allow-credentials': 'true' },
        'Discovery',
      ),
    ).toThrow(/Allow-Credentials/);

    expect(() =>
      assertCorsDynamicAllowHeaders(
        { 'access-control-allow-origin': 'https://app.example.com', vary: 'Origin' },
        'https://app.example.com',
        '/oauth2/token',
      ),
    ).not.toThrow();

    expect(() => assertCorsOriginDenied(403, {}, '/oauth2/token')).not.toThrow();
    expect(() =>
      assertCorsOriginDenied(403, { 'access-control-allow-origin': '*' }, '/oauth2/token'),
    ).toThrow(/Fail-Closed/);
  });

  it('assertSsoServerEnabledInProfileAndRoutes / Absent 与错误码表保持契约对齐', () => {
    expect(EXT_SSO_SERVER_ERROR_CODES.CLIENT_NOT_FOUND).toBe(122001);
    expect(EXT_SSO_SERVER_ERROR_CODES.PROD_SECURITY_CONFIG_INVALID).toBe(122020);

    const platformProfile = createBaseProfile({ permissions: [SSO_SERVER_PERMS.ROTATE_KEY] });
    const routes = createSsoRouteTree();
    expect(() =>
      assertSsoServerEnabledInProfileAndRoutes(platformProfile, routes, '平台管理员', {
        expectMenuRoute: true,
        expectKeyRotatePerm: true,
      }),
    ).not.toThrow();

    const superAdminProfile = createBaseProfile({ permissions: ['*:*:*'] });
    expect(() =>
      assertSsoServerEnabledInProfileAndRoutes(superAdminProfile, routes, '超级管理员', {
        expectMenuRoute: true,
        expectKeyRotatePerm: true,
      }),
    ).not.toThrow();

    const tenantProfile = createBaseProfile({ permissions: [SSO_SERVER_PERMS.LIST] });
    expect(() =>
      assertSsoServerEnabledInProfileAndRoutes(tenantProfile, routes, '租户管理员', {
        expectMenuRoute: true,
        expectKeyRotatePerm: false,
      }),
    ).not.toThrow();

    expect(() =>
      assertSsoServerAbsentInProfileAndRoutes(
        createBaseProfile({ enabledExtensions: ['file'] }),
        [],
        'ext=off',
      ),
    ).not.toThrow();
  });
});
