import { describe, expect, it } from 'vitest';
import {
  assertGatewayContractParity,
  assertGatewayTraceHeaderPresent,
  assertOrdinaryTenantSpoofBlocked,
  assertSameTokenRejected,
} from '../../src/core/cloud-parity-rules';

/**
 * Cloud 微服务双态等效与零信任拦截纯领域规则单元测试。
 *
 * @author Ateng
 * @since 2026-12-01
 */
describe('cloud parity and zero-trust rules', () => {
  it('accepts HTTP 200 or 403 with Result.code 403 for direct internal shell bypass attempts', () => {
    expect(() =>
      assertSameTokenRejected(
        {
          status: 200,
          headers: { 'content-type': 'application/json' },
          bodyText: JSON.stringify({
            code: 403,
            msg: '无权访问内部微服务资源',
            data: null,
            success: false,
          }),
        },
        'GET cloud-system /admin/system/enums/commonStatus',
      ),
    ).not.toThrow();

    expect(() =>
      assertSameTokenRejected(
        {
          status: 403,
          headers: { 'content-type': 'application/json' },
          bodyText: JSON.stringify({
            code: 403,
            msg: 'Same-Token invalid',
            data: null,
            success: false,
          }),
        },
        'GET cloud-auth /admin/auth/info',
      ),
    ).not.toThrow();
  });

  it('rejects 200 success, 5xx, non-JSON leaks, or Java stack traces on bypassed internal shells', () => {
    expect(() =>
      assertSameTokenRejected(
        {
          status: 200,
          headers: { 'content-type': 'application/json' },
          bodyText: JSON.stringify({ code: 200, msg: 'OK', data: [], success: true }),
        },
        'GET cloud-system /admin/system/enums/commonStatus',
      ),
    ).toThrow(/403/);

    expect(() =>
      assertSameTokenRejected(
        {
          status: 500,
          headers: { 'content-type': 'application/json' },
          bodyText: JSON.stringify({
            code: 500,
            msg: 'java.lang.NullPointerException: missing header',
            success: false,
          }),
        },
        'GET cloud-auth /admin/auth/captcha',
      ),
    ).toThrow(/状态码|403/);

    expect(() =>
      assertSameTokenRejected(
        {
          status: 200,
          headers: { 'content-type': 'application/json' },
          bodyText: JSON.stringify({
            code: 403,
            msg: 'java.lang.IllegalStateException: SameToken missing',
            success: false,
          }),
        },
        'GET cloud-system /storage/local/download',
      ),
    ).toThrow(/堆栈/);
  });

  it('validates X-Trace-Id bidirectional consistency and deduplicated CORS headers from gateway', () => {
    expect(() =>
      assertGatewayTraceHeaderPresent(
        {
          'X-Trace-Id': 'trace-cloud-101',
          'Access-Control-Allow-Origin': 'http://localhost:28000',
        },
        'trace-cloud-101',
        'GET /admin/auth/info',
      ),
    ).not.toThrow();

    expect(() =>
      assertGatewayTraceHeaderPresent(
        {
          'X-Trace-Id': 'trace-cloud-101',
          'Access-Control-Allow-Origin': 'http://localhost:28000',
        },
        'trace-cloud-101',
        'GET /admin/auth/info',
        'http://localhost:28000',
      ),
    ).not.toThrow();

    expect(() =>
      assertGatewayTraceHeaderPresent(
        {
          'X-Trace-Id': 'trace-cloud-101, trace-cloud-101',
          'Access-Control-Allow-Origin': 'http://localhost:28000',
        },
        'trace-cloud-101',
        'GET /admin/auth/info',
        'http://localhost:28000',
      ),
    ).toThrow(/重复|多段/);

    expect(() =>
      assertGatewayTraceHeaderPresent(
        {
          'X-Trace-Id': 'trace-cloud-101',
        },
        'trace-cloud-101',
        'GET /admin/auth/info',
        'http://localhost:28000',
      ),
    ).toThrow(/Access-Control-Allow-Origin/);

    expect(() =>
      assertGatewayTraceHeaderPresent(
        {
          'X-Trace-Id': 'trace-gw-1, trace-downstream-2',
        },
        'trace-gw-1',
        'GET /admin/auth/info',
      ),
    ).toThrow(/重复|多段/);

    expect(() =>
      assertGatewayTraceHeaderPresent(
        { 'Content-Type': 'application/json' },
        undefined,
        'GET /admin/auth/info',
      ),
    ).toThrow(/X-Trace-Id/);

    expect(() =>
      assertGatewayTraceHeaderPresent(
        { 'x-trace-id': 'trace-gw-1' },
        'trace-downstream-2',
        'GET /admin/auth/info',
      ),
    ).toThrow(/一致/);

    expect(() =>
      assertGatewayTraceHeaderPresent(
        {
          'x-trace-id': 'trace-gw-1',
          'access-control-allow-origin': 'http://localhost:28000, http://localhost:28000',
        },
        'trace-gw-1',
        'GET /admin/auth/info',
      ),
    ).toThrow(/CORS|重复/);
  });

  it('blocks ordinary tenant X-Tenant-Id spoofing when gateway allow-header is disabled', () => {
    expect(() => assertOrdinaryTenantSpoofBlocked('188001', '188001', '0')).not.toThrow();
    expect(() => assertOrdinaryTenantSpoofBlocked('0', '188001', '0')).toThrow(/伪造|越权/);
  });

  it('verifies gateway business contract parity including routes, enums, and ADR-0007 masking', () => {
    expect(() =>
      assertGatewayContractParity({
        username: 'e2e_user_gw',
        tenantId: '0',
        tenantEnabled: false,
        routePaths: ['/system/user', '/system/role', '/system/dept', '/system/dict', '/system/config', '/system/oper-log'],
        enumValues: ['0', '1'],
        expectedEnumValues: ['0', '1'],
        rawPhone: '13812345678',
        maskedPhone: '138****5678',
        rawEmail: 'alice_gw@example.com',
        maskedEmail: 'a***@example.com',
      }),
    ).not.toThrow();

    expect(() =>
      assertGatewayContractParity({
        username: 'e2e_user_gw',
        tenantId: '0',
        tenantEnabled: false,
        routePaths: ['/system/user', '/system/tenant'],
        enumValues: ['0', '1'],
        expectedEnumValues: ['0', '1'],
        rawPhone: '13812345678',
        maskedPhone: '138****5678',
        rawEmail: 'alice_gw@example.com',
        maskedEmail: 'a***@example.com',
      }),
    ).toThrow(/核心页面|\/system\/tenant/);

    expect(() =>
      assertGatewayContractParity({
        username: 'e2e_user_gw',
        tenantId: '0',
        tenantEnabled: false,
        routePaths: ['/system/user', '/system/role', '/system/dept', '/system/dict', '/system/config', '/system/oper-log'],
        enumValues: ['0', '1'],
        expectedEnumValues: ['0', '1'],
        rawPhone: '13812345678',
        maskedPhone: '13812345678',
        rawEmail: 'alice_gw@example.com',
        maskedEmail: 'a***@example.com',
      }),
    ).toThrow(/脱敏/);
  });
});
