import { afterEach, describe, expect, it } from 'vitest';
import { buildMpPageUrl, MP_MOBILE_VIEWPORT } from '../../src/fixtures/test-fixtures';
import {
  createMinimalPngBytes,
  deriveDeterministicPhone,
  deriveDeterministicSession,
  startWechatMpMockServer,
  WechatMpMockClient,
  type WechatMpMockServerHandle,
} from '../../src/mocks/wechat-mp-mock-server';

/**
 * 离线微信协议替身 4 类开放接口、故障注入控制面与手机视口 URL 拼接纯函数单元测试。
 *
 * @author Ateng
 * @since 2026-12-25
 */

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

describe('wechat-mp-mock-server helpers and buildMpPageUrl', () => {
  it('generates valid PNG magic bytes and deterministic session/phone fixtures', () => {
    const png = createMinimalPngBytes();
    expect(png.subarray(0, 8)).toEqual(PNG_MAGIC);

    const sessionA = deriveDeterministicSession('wx1111111111111111', 'code-abc');
    const sessionB = deriveDeterministicSession('wx1111111111111111', 'code-abc');
    const sessionC = deriveDeterministicSession('wx1111111111111111', 'code-xyz');
    expect(sessionA).toEqual(sessionB);
    expect(sessionA.openid).not.toBe(sessionC.openid);
    expect(sessionA.openid.startsWith('o_e2e_')).toBe(true);
    expect(sessionA.unionid.startsWith('u_e2e_')).toBe(true);
    expect(sessionA.session_key.startsWith('sk_e2e_')).toBe(true);

    expect(deriveDeterministicPhone('phone-code-1', '13912345678')).toBe('13912345678');
    expect(deriveDeterministicPhone('wx_phone_13700137000')).toBe('13700137000');
    expect(deriveDeterministicPhone('random-code')).toMatch(/^138\d{8}$/);
  });

  it('builds mobile H5 URLs cleanly for standard and hash routes', () => {
    expect(MP_MOBILE_VIEWPORT).toEqual({ width: 390, height: 844 });
    expect(buildMpPageUrl('http://localhost:28002/', '/pages/home/index')).toBe(
      'http://localhost:28002/pages/home/index',
    );
    expect(
      buildMpPageUrl('http://localhost:28002', '/#/pages/home/index', {
        tenantId: '1001',
        ignored: undefined,
      }),
    ).toBe('http://localhost:28002/#/pages/home/index?tenantId=1001');
    expect(
      buildMpPageUrl('http://localhost:28002', '/#/pages/product/detail?id=99', {
        scene: 't=1',
      }),
    ).toBe('http://localhost:28002/#/pages/product/detail?id=99&scene=t%3D1');
    expect(
      buildMpPageUrl('http://localhost:28002', undefined, { mode: 'pure' }),
    ).toBe('http://localhost:28002/?mode=pure');
  });
});

describe('wechat-mp-mock-server protocols and fault injection', () => {
  let server: WechatMpMockServerHandle | null = null;

  afterEach(async () => {
    if (server) {
      await server.close();
      server = null;
    }
  });

  it('serves all 4 WeChat MP APIs, correlates watermark appid, and never records secrets', async () => {
    server = await startWechatMpMockServer();
    const client = new WechatMpMockClient(server.baseUrl);
    const appId = 'wx1234567890abcdef';
    const fakeSecret = 'placeholder-app-secret-value';

    const initHealth = await client.health();
    expect(initHealth).toEqual({
      status: 'ok',
      mode: 'ok',
      tokenInvalidConsumed: false,
      tokenIssueCount: 0,
      requestCount: 0,
    });

    // 1. stable_token
    const tokenResp = await fetch(`${server.baseUrl}/cgi-bin/stable_token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        grant_type: 'client_credential',
        appid: appId,
        secret: fakeSecret,
        force_refresh: true,
      }),
    });
    const tokenJson = (await tokenResp.json()) as { access_token: string; expires_in: number };
    expect(tokenJson.access_token).toBe('mock_tok_1');
    expect(tokenJson.expires_in).toBe(7200);

    // 2. jscode2session
    const sessionResp = await fetch(
      `${server.baseUrl}/sns/jscode2session?appid=${appId}&secret=${fakeSecret}&js_code=js-1&grant_type=authorization_code`,
    );
    const sessionJson = (await sessionResp.json()) as {
      openid: string;
      unionid: string;
      session_key: string;
    };
    expect(sessionJson).toEqual(deriveDeterministicSession(appId, 'js-1'));

    // 3. getuserphonenumber（自动关联 stable_token 对应的 appid 水印）
    const phoneResp = await fetch(
      `${server.baseUrl}/wxa/business/getuserphonenumber?access_token=${tokenJson.access_token}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: 'phone-ok-1' }),
      },
    );
    const phoneJson = (await phoneResp.json()) as {
      errcode: number;
      phone_info: { purePhoneNumber: string; watermark: { appid: string } };
    };
    expect(phoneJson.errcode).toBe(0);
    expect(phoneJson.phone_info.purePhoneNumber).toBe(deriveDeterministicPhone('phone-ok-1'));
    expect(phoneJson.phone_info.watermark.appid).toBe(appId);

    // 4. getwxacodeunlimit（返回合法 PNG 二进制流）
    const qrResp = await fetch(
      `${server.baseUrl}/wxa/getwxacodeunlimit?access_token=${tokenJson.access_token}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ scene: 't=1001', page: 'pages/home/index', width: 280 }),
      },
    );
    expect(qrResp.status).toBe(200);
    expect(qrResp.headers.get('content-type')).toContain('image/png');
    const qrBytes = Buffer.from(await qrResp.arrayBuffer());
    expect(qrBytes.subarray(0, 8)).toEqual(PNG_MAGIC);

    // 确认请求留痕中绝不包含 secret、access_token 或 session_key 明文
    const captured = await client.getRequests();
    expect(captured).toHaveLength(4);
    const serialized = JSON.stringify(captured);
    expect(serialized).not.toContain(fakeSecret);
    expect(serialized).not.toContain(tokenJson.access_token);
    expect(serialized).not.toContain(sessionJson.session_key);
  });

  it('supports token-invalid-once, code-invalid, phone-appid-mismatch, qrcode-error, and reset', async () => {
    server = await startWechatMpMockServer();
    const client = new WechatMpMockClient(server.baseUrl);
    const appId = 'wxabcdef1234567890';

    const tokenResp = await fetch(`${server.baseUrl}/cgi-bin/stable_token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        grant_type: 'client_credential',
        appid: appId,
        secret: 'placeholder-secret',
      }),
    });
    const { access_token: token } = (await tokenResp.json()) as { access_token: string };

    // 1. token-invalid-once：首次触发 40001，二次重试恢复正常
    await client.setMode({ mode: 'token-invalid-once' });
    const firstQr = await fetch(
      `${server.baseUrl}/wxa/getwxacodeunlimit?access_token=${token}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ scene: 's=1' }),
      },
    );
    const firstQrJson = (await firstQr.json()) as { errcode: number };
    expect(firstQrJson.errcode).toBe(40001);

    const secondQr = await fetch(
      `${server.baseUrl}/wxa/getwxacodeunlimit?access_token=${token}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ scene: 's=1' }),
      },
    );
    expect(secondQr.headers.get('content-type')).toContain('image/png');
    expect((await client.health()).tokenInvalidConsumed).toBe(true);

    // 2. code-invalid：返回 40029
    await client.setMode({ mode: 'code-invalid' });
    const badCodeResp = await fetch(
      `${server.baseUrl}/sns/jscode2session?appid=${appId}&js_code=bad`,
    );
    expect(((await badCodeResp.json()) as { errcode: number }).errcode).toBe(40029);

    // 3. phone-appid-mismatch：返回失配水印 appid
    await client.setMode({ mode: 'phone-appid-mismatch' });
    const mismatchResp = await fetch(
      `${server.baseUrl}/wxa/business/getuserphonenumber?access_token=${token}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: 'p-1' }),
      },
    );
    const mismatchJson = (await mismatchResp.json()) as {
      phone_info: { watermark: { appid: string } };
    };
    expect(mismatchJson.phone_info.watermark.appid).not.toBe(appId);

    // 4. qrcode-error：返回 41030 JSON 错
    await client.setMode({ mode: 'qrcode-error' });
    const errQrResp = await fetch(
      `${server.baseUrl}/wxa/getwxacodeunlimit?access_token=${token}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ scene: 's=bad' }),
      },
    );
    expect(errQrResp.headers.get('content-type')).toContain('application/json');
    expect(((await errQrResp.json()) as { errcode: number }).errcode).toBe(41030);

    // 5. reset 清空记录并恢复 ok 模式
    await client.reset();
    expect(await client.getRequests()).toHaveLength(0);
    const resetHealth = await client.health();
    expect(resetHealth.mode).toBe('ok');
    expect(resetHealth.tokenInvalidConsumed).toBe(false);
  });
});
