import { createPublicKey, generateKeyPairSync, sign, verify, type JsonWebKey } from 'node:crypto';
import { afterEach, describe, expect, it } from 'vitest';
import {
  deriveAppleSubject,
  deriveWechatAppSession,
  inspectEs256ClientSecret,
  NativeAppSocialMockClient,
  sha256Hex,
  startNativeAppSocialMockServer,
  type NativeAppSocialMockServerHandle,
} from '../../src/mocks/native-app-social-mock-server';

/**
 * 原生 App 聚合离线社交协议替身离线单元测试：
 * 覆盖控制面、RSA-2048 `RS256` 签发与 JWKS 验签、微信开放平台换码/资料与 `wx-code-invalid`、
 * Apple `ES256` `client_secret` 校验、换票/吊销与全部故障注入模式及零明文密钥留痕约束。
 *
 * @author Ateng
 * @since 2026-12-28
 */

function createTestEs256ClientSecret(
  clientId: string,
  teamId = 'TEAM123456',
  keyId = 'KEY1234567',
): string {
  const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const nowSec = Math.floor(Date.now() / 1000);
  const header = Buffer.from(JSON.stringify({ alg: 'ES256', kid: keyId }), 'utf8').toString(
    'base64url',
  );
  const payload = Buffer.from(
    JSON.stringify({
      iss: teamId,
      iat: nowSec - 5,
      exp: nowSec + 300,
      aud: 'https://appleid.apple.com',
      sub: clientId,
    }),
    'utf8',
  ).toString('base64url');
  const signingInput = `${header}.${payload}`;
  const sig = sign('sha256', Buffer.from(signingInput, 'ascii'), {
    key: privateKey,
    dsaEncoding: 'ieee-p1363',
  }).toString('base64url');
  return `${signingInput}.${sig}`;
}

function decodeJwtPayload(jwt: string): Record<string, unknown> {
  const payloadSeg = jwt.split('.')[1] ?? '';
  return JSON.parse(Buffer.from(payloadSeg, 'base64url').toString('utf8')) as Record<
    string,
    unknown
  >;
}

describe('native-app-social-mock-server pure helpers', () => {
  it('derives deterministic WeChat App and Apple subjects and validates ES256 client_secret', () => {
    const wxA = deriveWechatAppSession('wxapp1111', 'code-1');
    const wxB = deriveWechatAppSession('wxapp1111', 'code-1');
    const wxC = deriveWechatAppSession('wxapp1111', 'code-2');
    expect(wxA).toEqual(wxB);
    expect(wxA.openid).not.toBe(wxC.openid);
    expect(wxA.openid.startsWith('o_wxapp_e2e_')).toBe(true);
    expect(wxA.unionid.startsWith('u_e2e_')).toBe(true);

    expect(deriveAppleSubject('com.acme.app', 'c1')).toBe(deriveAppleSubject('com.acme.app', 'c1'));
    expect(deriveAppleSubject('com.acme.app', 'c1')).not.toBe(
      deriveAppleSubject('com.acme.app', 'c2'),
    );

    const validSecret = createTestEs256ClientSecret('com.acme.app');
    const ok = inspectEs256ClientSecret(validSecret, 'com.acme.app');
    expect(ok.valid).toBe(true);
    expect(ok.alg).toBe('ES256');
    expect(ok.teamId).toBe('TEAM123456');

    expect(inspectEs256ClientSecret(validSecret, 'com.other.app').valid).toBe(false);
    expect(inspectEs256ClientSecret('not-a-jwt').valid).toBe(false);
  });
});

describe('native-app-social-mock-server protocols and fault injection', () => {
  let server: NativeAppSocialMockServerHandle | null = null;

  afterEach(async () => {
    if (server) {
      await server.close();
      server = null;
    }
  });

  it('signs RS256 identityToken verifiable by /auth/keys JWKS and preserves nonce SHA-256 hex', async () => {
    server = await startNativeAppSocialMockServer();
    const client = new NativeAppSocialMockClient(server.baseUrl);
    const clientId = 'com.acme.solid.app';
    const rawNonce = 'raw-nonce-value-001';

    const signed = await client.signAppleIdToken({
      aud: clientId,
      sub: '001122.apple-sub-001.3344',
      rawNonce,
      email: 'member-e2e@privaterelay.appleid.com',
    });

    const jwksResp = await fetch(`${server.baseUrl}/auth/keys`);
    expect(jwksResp.status).toBe(200);
    const jwks = (await jwksResp.json()) as { keys: Array<JsonWebKey & { kid: string; alg: string }> };
    const matchedKey = jwks.keys.find((item) => item.kid === signed.kid);
    expect(matchedKey).toBeDefined();
    expect(matchedKey?.alg).toBe('RS256');

    const [headerSeg, payloadSeg, sigSeg] = signed.identityToken.split('.');
    const publicKey = createPublicKey({ key: matchedKey!, format: 'jwk' });
    const verified = verify(
      'RSA-SHA256',
      Buffer.from(`${headerSeg}.${payloadSeg}`, 'ascii'),
      publicKey,
      Buffer.from(sigSeg ?? '', 'base64url'),
    );
    expect(verified).toBe(true);

    const claims = decodeJwtPayload(signed.identityToken);
    expect(claims.iss).toBe(server.baseUrl);
    expect(claims.aud).toBe(clientId);
    expect(claims.sub).toBe('001122.apple-sub-001.3344');
    expect(claims.nonce).toBe(sha256Hex(rawNonce));
  });

  it('serves WeChat Open App OAuth token/userinfo, supports unionid override and wx-code-invalid', async () => {
    server = await startNativeAppSocialMockServer();
    const client = new NativeAppSocialMockClient(server.baseUrl);
    const fakeSecret = 'placeholder-wx-open-secret';

    await client.setMode({
      mode: 'ok',
      wxUnionId: 'u_shared_cross_client',
      wxNickname: '跨端归并测试会员',
    });
    const tokenResp = await fetch(
      `${server.baseUrl}/sns/oauth2/access_token?appid=wxopen001&secret=${fakeSecret}&code=code-1&grant_type=authorization_code`,
    );
    const tokenJson = (await tokenResp.json()) as {
      access_token: string;
      refresh_token: string;
      openid: string;
      unionid: string;
    };
    expect(tokenJson.unionid).toBe('u_shared_cross_client');
    expect(tokenJson.access_token.startsWith('mock_wxapp_at_')).toBe(true);

    const userResp = await fetch(
      `${server.baseUrl}/sns/userinfo?access_token=${tokenJson.access_token}&openid=${tokenJson.openid}&lang=zh_CN`,
    );
    const userJson = (await userResp.json()) as {
      openid: string;
      unionid: string;
      nickname: string;
      headimgurl: string;
    };
    expect(userJson.openid).toBe(tokenJson.openid);
    expect(userJson.unionid).toBe('u_shared_cross_client');
    expect(userJson.nickname).toBe('跨端归并测试会员');
    expect(userJson.headimgurl.startsWith('https://')).toBe(true);

    await client.setMode({ mode: 'wx-code-invalid' });
    const badResp = await fetch(
      `${server.baseUrl}/sns/oauth2/access_token?appid=wxopen001&secret=${fakeSecret}&code=bad&grant_type=authorization_code`,
    );
    const badJson = (await badResp.json()) as { errcode: number };
    expect(badJson.errcode).toBe(40029);

    const captured = await client.getRequests();
    const serialized = JSON.stringify(captured);
    expect(serialized).not.toContain(fakeSecret);
    expect(serialized).not.toContain(tokenJson.access_token);
    expect(serialized).not.toContain(tokenJson.refresh_token);
  });

  it('handles Apple /auth/token, /auth/revoke, fault injection modes, reset, and secret redaction', async () => {
    server = await startNativeAppSocialMockServer();
    const client = new NativeAppSocialMockClient(server.baseUrl);
    const clientId = 'com.acme.solid.app';
    const clientSecret = createTestEs256ClientSecret(clientId);
    const expectedSub = '009988.apple-sub-002.7766';

    await client.signAppleIdToken({ aud: clientId, sub: expectedSub });

    // 1. 正常换票
    const okTokenResp = await fetch(`${server.baseUrl}/auth/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        code: 'auth-code-ok',
        grant_type: 'authorization_code',
      }),
    });
    expect(okTokenResp.status).toBe(200);
    const okTokenJson = (await okTokenResp.json()) as {
      access_token: string;
      refresh_token: string;
      id_token: string;
    };
    expect(decodeJwtPayload(okTokenJson.id_token).sub).toBe(expectedSub);

    // 2. apple-token-sub-mismatch 注入
    await client.setMode({ mode: 'apple-token-sub-mismatch' });
    const mismatchResp = await fetch(`${server.baseUrl}/auth/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        code: 'auth-code-mismatch',
        grant_type: 'authorization_code',
      }),
    });
    expect(mismatchResp.status).toBe(200);
    const mismatchJson = (await mismatchResp.json()) as { id_token: string };
    expect(decodeJwtPayload(mismatchJson.id_token).sub).not.toBe(expectedSub);

    // 3. apple-token-error 注入（HTTP 400）
    await client.setMode({ mode: 'apple-token-error' });
    const errTokenResp = await fetch(`${server.baseUrl}/auth/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        code: 'auth-code-err',
        grant_type: 'authorization_code',
      }),
    });
    expect(errTokenResp.status).toBe(400);

    // 4. 非法 client_secret 拦截（HTTP 400）
    await client.setMode({ mode: 'ok' });
    const invalidSecretResp = await fetch(`${server.baseUrl}/auth/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: clientId,
        client_secret: 'invalid.secret.token',
        code: 'auth-code-bad',
        grant_type: 'authorization_code',
      }),
    });
    expect(invalidSecretResp.status).toBe(400);

    // 5. 正常吊销与 tokenSha256 关联留痕
    const okRevokeResp = await fetch(`${server.baseUrl}/auth/revoke`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        token: okTokenJson.refresh_token,
        token_type_hint: 'refresh_token',
      }),
    });
    expect(okRevokeResp.status).toBe(200);

    // 6. apple-revoke-error 注入（HTTP 500）
    await client.setMode({ mode: 'apple-revoke-error' });
    const errRevokeResp = await fetch(`${server.baseUrl}/auth/revoke`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        token: okTokenJson.refresh_token,
        token_type_hint: 'refresh_token',
      }),
    });
    expect(errRevokeResp.status).toBe(500);

    const captured = await client.getRequests();
    const revokeLogs = captured.filter((item) => item.path === '/auth/revoke');
    expect(revokeLogs).toHaveLength(2);
    expect(revokeLogs[0]?.tokenSha256).toBe(sha256Hex(okTokenJson.refresh_token));
    expect(revokeLogs[1]?.injectedFault).toBe('apple-revoke-error');

    const serialized = JSON.stringify(captured);
    expect(serialized).not.toContain(clientSecret);
    expect(serialized).not.toContain(okTokenJson.refresh_token);
    expect(serialized).not.toContain(okTokenJson.access_token);

    // 7. reset 清理留痕与模式，保持 RSA-2048 JWKS kid 不变
    const healthBefore = await client.health();
    await client.reset();
    const healthAfter = await client.health();
    expect(healthAfter.mode).toBe('ok');
    expect(healthAfter.requestCount).toBe(0);
    expect(healthAfter.kid).toBe(healthBefore.kid);
  });
});
