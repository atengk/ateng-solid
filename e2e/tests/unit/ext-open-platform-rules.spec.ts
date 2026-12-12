import { afterEach, describe, expect, it } from 'vitest';
import {
  assertAdminProfileExtOpenPlatformOn,
  assertMenuTreeHasOpenPlatform,
  assertOpenCallLogDesensitized,
  assertOpenPlatformEndpointRejectedExtOff,
  assertSecretEncryptedInDb,
  assertWebhookUserDeletedEnvelopeZeroPii,
  buildOpenRequestCanonicalString,
  buildSortedQueryString,
  computeWebhookSignatureHex,
  parseWebhookSignatureHeader,
  sha256Hex,
  signOpenRequest,
  verifyWebhookSignature,
} from '../../src/core/ext-open-platform-rules';
import {
  startWebhookMockReceiver,
  WebhookMockReceiverClient,
  type WebhookMockReceiverHandle,
} from '../../src/mocks/webhook-mock-receiver';

/**
 * `ext-open-platform` 纯签名验签规则、不变量断言与本地可控 Webhook Mock Receiver 离线单元测试。
 *
 * @author Ateng
 * @since 2026-12-12
 */

const UNIT_APP_KEY = 'ak_unit_open_platform_01';
const UNIT_APP_SECRET_PRIMARY = 'sk_unit_primary_secret_alpha';
const UNIT_WHSEC_PRIMARY = 'whsec_unit_primary_secret_alpha';
const UNIT_WHSEC_SECONDARY = 'whsec_unit_secondary_secret_beta';

describe('ext-open-platform HMAC signing and invariants', () => {
  it('builds sorted query strings and canonical request strings matching SignCanonicalUtil', () => {
    expect(buildSortedQueryString(undefined)).toBe('');
    expect(
      buildSortedQueryString({
        z: '1',
        a: ['3', '1'],
        m: '',
      }),
    ).toBe('a=1&a=3&m=&z=1');

    const canonical = buildOpenRequestCanonicalString({
      method: 'post',
      uri: '/open/v1/orders',
      timestamp: '1760000000',
      nonce: 'n-123',
      query: { b: '2', a: '1' },
      body: '{"ok":true}',
    });
    const expectedBodyDigest = sha256Hex('{"ok":true}');
    expect(canonical).toBe(
      `POST\n/open/v1/orders\n1760000000\nn-123\na=1&b=2\n${expectedBodyDigest}`,
    );

    const signed = signOpenRequest({
      method: 'GET',
      uri: '/open/v1/ping',
      appKey: UNIT_APP_KEY,
      appSecret: UNIT_APP_SECRET_PRIMARY,
      timestamp: '1760000000',
      nonce: 'nonce-fixed',
    });
    expect(signed.headers['X-App-Key']).toBe(UNIT_APP_KEY);
    expect(signed.headers['X-Timestamp']).toBe('1760000000');
    expect(signed.headers['X-Nonce']).toBe('nonce-fixed');
    expect(signed.headers['X-Signature'].length).toBeGreaterThan(20);
  });

  it('parses and verifies single v1 and dual v1+v0 webhook HMAC-SHA256 headers accurately', () => {
    const rawBody = JSON.stringify({
      eventId: 'evt_test_001',
      eventType: 'system.user.deleted',
      apiVersion: 'v1',
      tenantId: '100',
      data: { userId: '200' },
    });
    const ts = 1765500000;
    const webhookId = '88001';
    const v1Hex = computeWebhookSignatureHex(ts, webhookId, rawBody, UNIT_WHSEC_PRIMARY);
    const v0Hex = computeWebhookSignatureHex(ts, webhookId, rawBody, UNIT_WHSEC_SECONDARY);
    const header = `t=${ts},v1=${v1Hex},v0=${v0Hex}`;

    expect(parseWebhookSignatureHeader(header)).toEqual({
      timestamp: ts,
      v1: v1Hex,
      v0: v0Hex,
    });
    expect(parseWebhookSignatureHeader('t=abc,v1=123')).toBeNull();
    expect(parseWebhookSignatureHeader('t=100,v1=a,v1=b')).toBeNull();

    expect(
      verifyWebhookSignature({
        rawBody,
        webhookId,
        timestampHeader: String(ts),
        signatureHeader: header,
        secrets: [UNIT_WHSEC_PRIMARY],
        toleranceSeconds: 300,
        nowEpochSeconds: ts + 60,
      }),
    ).toMatchObject({ valid: true, matchedVersion: 'v1', timestamp: ts });

    expect(
      verifyWebhookSignature({
        rawBody,
        webhookId,
        timestampHeader: String(ts),
        signatureHeader: header,
        secrets: [UNIT_WHSEC_SECONDARY],
        toleranceSeconds: 300,
        nowEpochSeconds: ts + 60,
      }),
    ).toMatchObject({ valid: true, matchedVersion: 'v0', timestamp: ts });

    expect(
      verifyWebhookSignature({
        rawBody: `${rawBody} `,
        webhookId,
        timestampHeader: String(ts),
        signatureHeader: header,
        secrets: [UNIT_WHSEC_PRIMARY, UNIT_WHSEC_SECONDARY],
        toleranceSeconds: 300,
        nowEpochSeconds: ts,
      }),
    ).toMatchObject({ valid: false, reason: 'SIGNATURE_MISMATCH' });

    expect(
      verifyWebhookSignature({
        rawBody,
        webhookId,
        timestampHeader: String(ts),
        signatureHeader: header,
        secrets: [UNIT_WHSEC_PRIMARY],
        toleranceSeconds: 300,
        nowEpochSeconds: ts + 600,
      }),
    ).toMatchObject({ valid: false, reason: 'TIMESTAMP_EXPIRED' });

    expect(
      verifyWebhookSignature({
        rawBody,
        webhookId,
        timestampHeader: String(ts + 1),
        signatureHeader: header,
        secrets: [UNIT_WHSEC_PRIMARY],
      }),
    ).toMatchObject({ valid: false, reason: 'TIMESTAMP_MISMATCH' });
  });

  it('validates DB ciphertext, desensitization, ext=off, and zero-PII webhook invariants', () => {
    expect(() =>
      assertOpenPlatformEndpointRejectedExtOff({ status: 404, code: 404 }, 'admin', 'admin off'),
    ).not.toThrow();
    expect(() =>
      assertOpenPlatformEndpointRejectedExtOff(
        { status: 401, code: 401 },
        'gateway-anon',
        'gw anon',
      ),
    ).not.toThrow();
    expect(() =>
      assertOpenPlatformEndpointRejectedExtOff({ status: 200, code: 200 }, 'open', 'open on'),
    ).toThrow();

    expect(() =>
      assertAdminProfileExtOpenPlatformOn({ enabledExtensions: ['open-platform'] }, 'profile'),
    ).not.toThrow();
    expect(() =>
      assertAdminProfileExtOpenPlatformOn({ enabledExtensions: [] }, 'profile'),
    ).toThrow();

    expect(() =>
      assertMenuTreeHasOpenPlatform(
        [
          {
            id: '2000',
            parentId: '0',
            menuType: 'M',
            title: '基础配置',
            children: [
              {
                id: '55000',
                parentId: '2000',
                menuType: 'C',
                title: '开放平台',
                path: '/ext/open-platform',
                component: 'ext/open-platform/index',
              },
            ],
          },
        ],
        'routes',
      ),
    ).not.toThrow();

    expect(() =>
      assertSecretEncryptedInDb('ENC_AES_CIPHER_HEX_TEXT', 'sk_plain', 'sk_', 'app_secret'),
    ).not.toThrow();
    expect(() =>
      assertSecretEncryptedInDb('sk_plain', 'sk_plain', 'sk_', 'app_secret'),
    ).toThrow();

    expect(() =>
      assertOpenCallLogDesensitized(
        { http_status: 401, biz_code: 116009, request_path: '/open/v1/ping', error_msg: '验签失败' },
        [UNIT_APP_SECRET_PRIMARY],
        'callLog',
      ),
    ).not.toThrow();

    expect(() =>
      assertWebhookUserDeletedEnvelopeZeroPii(
        {
          eventId: 'evt_123456',
          eventType: 'system.user.deleted',
          apiVersion: 'v1',
          tenantId: '42',
          data: { userId: '9001' },
        },
        '9001',
        '42',
        'envelope',
      ),
    ).not.toThrow();

    expect(() =>
      assertWebhookUserDeletedEnvelopeZeroPii(
        {
          eventId: 'evt_123456',
          eventType: 'system.user.deleted',
          apiVersion: 'v1',
          tenantId: '42',
          data: { userId: '9001', phone: '13800138000' },
        },
        '9001',
        '42',
        'envelope',
      ),
    ).toThrow(/PII/);
  });
});

describe('local WebhookMockReceiver HTTP control & capture', () => {
  const handles: WebhookMockReceiverHandle[] = [];

  afterEach(async () => {
    while (handles.length > 0) {
      const handle = handles.pop();
      if (handle) {
        await handle.close();
      }
    }
  });

  it('captures webhook requests and dynamically switches 200 / 500 / 302 responses', async () => {
    const handle = await startWebhookMockReceiver({ host: '127.0.0.1', port: 0 });
    handles.push(handle);
    const client = new WebhookMockReceiverClient(handle.baseUrl);

    // 1. 默认 200 捕获请求与签名头
    const resp200 = await fetch(`${handle.baseUrl}/hook/main`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Webhook-Id': '10',
        'X-Webhook-Signature': 't=100,v1=abcd',
      },
      body: JSON.stringify({ eventId: 'evt_1', eventType: 'system.user.deleted', data: { userId: '1' } }),
    });
    expect(resp200.status).toBe(200);

    // 2. 动态切换 500
    await client.setRoute({ path: '/hook/main', status: 500, body: '{"err":"boom"}' });
    const resp500 = await fetch(`${handle.baseUrl}/hook/main`, {
      method: 'POST',
      body: JSON.stringify({ eventId: 'evt_2', eventType: 'system.user.deleted' }),
    });
    expect(resp500.status).toBe(500);
    expect(await resp500.text()).toBe('{"err":"boom"}');

    // 3. 动态配置 302 重定向
    await client.setRoute({
      path: '/hook/redir',
      status: 302,
      location: 'http://169.254.169.254/latest/meta-data',
    });
    const resp302 = await fetch(`${handle.baseUrl}/hook/redir`, {
      method: 'POST',
      redirect: 'manual',
      body: '{}',
    });
    expect(resp302.status).toBe(302);
    expect(resp302.headers.get('location')).toBe('http://169.254.169.254/latest/meta-data');

    const captured = await client.getRequests({ path: '/hook/main', eventType: 'system.user.deleted' });
    expect(captured).toHaveLength(2);
    expect(captured[0]?.headers['x-webhook-signature']).toBe('t=100,v1=abcd');
    expect(captured[1]?.respondedStatus).toBe(500);

    await client.reset({ resetRoutes: true });
    expect(await client.getRequests()).toEqual([]);
  });
});
