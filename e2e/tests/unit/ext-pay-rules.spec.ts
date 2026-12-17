import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import {
  EXT_PAY_CODES,
  EXT_PAY_EXTENSION_ID,
  EXT_PAY_MENU_IDS,
  EXT_PAY_TABLES,
  assertPayMerchantNoPlainSecretLeak,
  assertPaySnowflakeStringIds,
  assertRawNotifyNotResultEnvelope,
  buildReconcileCsv,
  buildReconcileGzip,
  buildReconcileZip,
  buildSignedMockNotifyRequest,
  extractNotifyTokenFromUrl,
  generateTestRsaFixtures,
  signMockNotify,
} from '../../src/core/ext-pay-rules';
import { readZipEntries } from '../../src/core/zip-archive';

/**
 * `ext-pay` 统一商业支付中心 E2E 纯规则、密钥夹具与三源账单构造离线单元测试（零 I/O）。
 *
 * @author Ateng
 * @since 2026-12-17
 */

describe('ext-pay pure E2E rules & offline crypto/bill builders', () => {
  it('locks 22 error codes (126001~126022), 12 menu seeds (65000~65011) and 6 Flyway tables', () => {
    const codeValues = Object.values(EXT_PAY_CODES);
    expect(EXT_PAY_EXTENSION_ID).toBe('pay');
    expect(codeValues).toHaveLength(22);
    expect(new Set(codeValues).size).toBe(22);
    expect(Math.min(...codeValues)).toBe(126001);
    expect(Math.max(...codeValues)).toBe(126022);
    expect(EXT_PAY_MENU_IDS).toEqual([
      '65000',
      '65001',
      '65002',
      '65003',
      '65004',
      '65005',
      '65006',
      '65007',
      '65008',
      '65009',
      '65010',
      '65011',
    ]);
    expect(EXT_PAY_TABLES).toHaveLength(6);
  });

  it('generates ephemeral 2048-bit PKCS#8, PKCS#1 and SPKI RSA key fixtures without static secrets', () => {
    const fixtures = generateTestRsaFixtures();
    expect(fixtures.pkcs8PrivateKeyPem).toContain('-----BEGIN PRIVATE KEY-----');
    expect(fixtures.pkcs8PrivateKeyPem).toContain('-----END PRIVATE KEY-----');
    expect(fixtures.pkcs1PrivateKeyPem).toContain('-----BEGIN RSA PRIVATE KEY-----');
    expect(fixtures.spkiPublicKeyPem).toContain('-----BEGIN PUBLIC KEY-----');
    expect(fixtures.rawPkcs8PrivateKeyBase64).not.toContain('BEGIN PRIVATE KEY');
    expect(fixtures.rawSpkiPublicKeyBase64).not.toContain('BEGIN PUBLIC KEY');
    expect(fixtures.invalidCertPem).toContain('-----BEGIN CERTIFICATE-----');
  });

  it('signs MOCK notify payloads deterministically with HMAC-SHA256 and detects tampering', () => {
    const secret = 'e2e_ephemeral_mock_secret_0123456789';
    const ts = '1797500000';
    const payload = { eventType: 'PAYMENT', payOrderNo: 'PO_TEST_1', amount: 8.88 };

    const signed = buildSignedMockNotifyRequest(secret, payload, { timestamp: ts });
    expect(signed.signature).toMatch(/^[0-9a-f]{64}$/);
    expect(signed.headers['X-Mock-Pay-Timestamp']).toBe(ts);
    expect(signed.headers['X-Mock-Pay-Signature']).toBe(
      signMockNotify(secret, ts, signed.rawBody),
    );

    const tamperedSig = buildSignedMockNotifyRequest(secret, payload, {
      timestamp: ts,
      tamperSignature: true,
    });
    expect(tamperedSig.signature).not.toBe(signed.signature);

    const tamperedBody = buildSignedMockNotifyRequest(secret, payload, {
      timestamp: ts,
      tamperBody: true,
    });
    expect(tamperedBody.rawBody).not.toBe(signed.rawBody);
    expect(signMockNotify(secret, ts, tamperedBody.rawBody)).not.toBe(tamperedBody.signature);
  });

  it('extracts and validates 24-char anti-spoof notifyToken from callback URLs', () => {
    const token = 'AbCdEf0123456789_-XyZwVu';
    expect(
      extractNotifyTokenFromUrl(`http://127.0.0.1:28100/public/ext/pay/notify/mock/${token}`),
    ).toBe(token);
    expect(() =>
      extractNotifyTokenFromUrl('http://127.0.0.1:28100/public/ext/pay/notify/mock/short'),
    ).toThrow(/防伪回调令牌/);
    expect(() =>
      extractNotifyTokenFromUrl('http://127.0.0.1:28100/admin/ext/pay/merchants'),
    ).toThrow(/防伪回调令牌/);
  });

  it('builds roundtrip-valid CSV, ZIP and GZIP bills compatible with PayBillParser', () => {
    const csv = buildReconcileCsv([
      {
        tradeTime: '2026-12-17 10:00:00',
        transactionId: 'MOCK_TX_PO_1',
        outTradeNo: 'PO_1',
        tradeType: 'MOCK',
        tradeState: 'SUCCESS',
        totalAmount: '10.00',
        settlementAmount: '10.00',
        refundAmount: '0.00',
        subject: '自动化测试商品',
      },
    ]);
    expect(csv.startsWith('交易时间,交易订单号,商户订单号')).toBe(true);
    expect(csv).toContain('MOCK_TX_PO_1,PO_1,,,MOCK,SUCCESS,10.00,10.00,0.00,0.00,自动化测试商品');

    const zipBuf = buildReconcileZip('bill_2026-12-17.csv', csv);
    const unzipped = readZipEntries(zipBuf);
    expect(unzipped.get('bill_2026-12-17.csv')?.toString('utf8')).toBe(csv);

    const gzBuf = buildReconcileGzip(csv);
    expect(gunzipSync(gzBuf).toString('utf8')).toBe(csv);
  });

  it('enforces snowflake string IDs, write-only secret masking and non-Result notify acks', () => {
    expect(() =>
      assertPaySnowflakeStringIds({ id: '1900000000000000001', merchantId: '10' }, ['id', 'merchantId'], 'order'),
    ).not.toThrow();
    expect(() =>
      assertPaySnowflakeStringIds({ id: 1900000000000000001 }, ['id'], 'order'),
    ).toThrow(/雪花数字字符串/);

    expect(() =>
      assertPayMerchantNoPlainSecretLeak(
        { id: '1', secretStatus: { mockSecretConfigured: true, mockSecretMasked: 'e2e_****abcd' } },
        ['e2e_super_secret_plain_value'],
        'merchant detail',
      ),
    ).not.toThrow();
    expect(() =>
      assertPayMerchantNoPlainSecretLeak(
        { leaked: 'e2e_super_secret_plain_value' },
        ['e2e_super_secret_plain_value'],
        'merchant detail',
      ),
    ).toThrow(/明文泄漏/);

    expect(() =>
      assertRawNotifyNotResultEnvelope('{"code":"SUCCESS","message":"成功"}', 'mock', 'mock ack'),
    ).not.toThrow();
    expect(() =>
      assertRawNotifyNotResultEnvelope('fail', 'alipay', 'alipay fail'),
    ).not.toThrow();
    expect(() =>
      assertRawNotifyNotResultEnvelope(
        '{"code":200,"data":{"ok":true},"success":true,"timestamp":1,"traceId":"abc"}',
        'mock',
        'wrapped ack',
      ),
    ).toThrow(/Result<T>/);
  });
});
