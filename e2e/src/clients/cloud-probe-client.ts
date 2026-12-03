import { expect, type APIRequestContext } from '@playwright/test';
import {
  assertGatewayTraceHeaderPresent,
  assertSameTokenRejected,
  type RawHttpProbeResult,
} from '../core/cloud-parity-rules';
import type { ApiRequestOptions, ResultEnvelope, SolidApiClient } from './api-client';

/**
 * Cloud 微服务网关头探测与绕过网关直击内部壳零信任校验客户端。
 *
 * @author Ateng
 * @since 2026-12-01
 */

const PROBE_TIMEOUT_MS = 10_000;

async function fetchRawEndpoint(
  request: APIRequestContext,
  baseUrl: string,
  method: 'GET' | 'POST' | 'PUT' | 'DELETE',
  endpoint: string,
  headers?: Record<string, string>,
): Promise<RawHttpProbeResult> {
  const cleanBase = baseUrl.replace(/\/+$/, '');
  const cleanPath = endpoint.startsWith('/') ? endpoint : `/${endpoint}`;
  const resp = await request.fetch(`${cleanBase}${cleanPath}`, {
    method,
    headers,
    timeout: PROBE_TIMEOUT_MS,
  });
  return {
    status: resp.status(),
    headers: resp.headers(),
    bodyText: await resp.text(),
  };
}

function parseJsonBody<T>(bodyText: string, label: string): T {
  try {
    return JSON.parse(bodyText) as T;
  } catch {
    throw new Error(`${label} 返回非 JSON 响应正文: ${bodyText.slice(0, 160)}`);
  }
}

/**
 * 确认 `cloud-auth` 与 `cloud-system` 内部壳均处于可达且健康状态（通过豁免 Same-Token 的 `/actuator/health/readiness`）。
 *
 * @param request        独立无会话 {@link APIRequestContext}
 * @param cloudAuthUrl   内部认证壳直连地址（如 `http://127.0.0.1:28101`）
 * @param cloudSystemUrl 内部系统壳直连地址（如 `http://127.0.0.1:28102`）
 * @throws {Error} 任一内部壳不可达、状态码非 200 或 `readiness` 状态非 `UP` 时抛出
 */
export async function assertCloudInternalShellsReady(
  request: APIRequestContext,
  cloudAuthUrl: string,
  cloudSystemUrl: string,
): Promise<void> {
  for (const [name, url] of [
    ['cloud-auth', cloudAuthUrl],
    ['cloud-system', cloudSystemUrl],
  ] as const) {
    let probe: RawHttpProbeResult;
    try {
      probe = await fetchRawEndpoint(request, url, 'GET', '/actuator/health/readiness');
    } catch (err) {
      throw new Error(
        `内部微服务壳 ${name} (${url}) 不可达，请通过 "bash scripts/solid.sh test --mode cloud --suite cloud --captcha false" 启动并执行；原始错误: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
    expect(probe.status, `${name} readiness 探针应返回 HTTP 200`).toBe(200);
    const parsed = parseJsonBody<{ status?: string }>(probe.bodyText, `${name} readiness`);
    expect(parsed.status, `${name} readiness 状态应为 UP`).toBe('UP');
  }
}

/**
 * 绕过网关直击内部微服务壳受保护接口与本地下载端点，校验因缺少 `SA-SAME-TOKEN` 全部返回 `403` 零信任拦截。
 *
 * @param request 独立无会话 {@link APIRequestContext}
 * @param options 内部壳直连地址与已登录会话令牌（用于验证即使持登录态绕过网关仍被拒）
 * @throws {Error} 任一直连内部壳接口未返回可控 `403` 拦截或透出异常堆栈时抛出
 */
export async function verifyDirectShellSameTokenZeroTrust(
  request: APIRequestContext,
  options: {
    cloudAuthUrl: string;
    cloudSystemUrl: string;
    adminToken: string;
  },
): Promise<void> {
  const targets: Array<{
    label: string;
    baseUrl: string;
    method: 'GET' | 'POST';
    endpoint: string;
    headers?: Record<string, string>;
  }> = [
    {
      label: '直连 cloud-auth /admin/auth/login-config (匿名无 SameToken)',
      baseUrl: options.cloudAuthUrl,
      method: 'GET',
      endpoint: '/admin/auth/login-config',
    },
    {
      label: '直连 cloud-auth /admin/auth/captcha (匿名无 SameToken)',
      baseUrl: options.cloudAuthUrl,
      method: 'GET',
      endpoint: '/admin/auth/captcha',
    },
    {
      label: '直连 cloud-auth /admin/auth/info (携 satoken-admin 但无 SameToken)',
      baseUrl: options.cloudAuthUrl,
      method: 'GET',
      endpoint: '/admin/auth/info',
      headers: { 'satoken-admin': options.adminToken, 'X-Tenant-Id': '0' },
    },
    {
      label: '直连 cloud-auth /admin/auth/login (匿名无 SameToken)',
      baseUrl: options.cloudAuthUrl,
      method: 'POST',
      endpoint: '/admin/auth/login',
    },
    {
      label: '直连 cloud-system /admin/system/enums/commonStatus (匿名无 SameToken)',
      baseUrl: options.cloudSystemUrl,
      method: 'GET',
      endpoint: '/admin/system/enums/commonStatus',
    },
    {
      label: '直连 cloud-system /admin/system/user/page (携 satoken-admin 但无 SameToken)',
      baseUrl: options.cloudSystemUrl,
      method: 'GET',
      endpoint: '/admin/system/user/page',
      headers: { 'satoken-admin': options.adminToken, 'X-Tenant-Id': '0' },
    },
    {
      label: '直连 cloud-system /storage/local/download (免登录白名单端点仍受 SameToken 保护)',
      baseUrl: options.cloudSystemUrl,
      method: 'GET',
      endpoint: '/storage/local/download?key=e2e-missing.png',
    },
  ];

  for (const target of targets) {
    const probe = await fetchRawEndpoint(
      request,
      target.baseUrl,
      target.method,
      target.endpoint,
      target.headers,
    );
    assertSameTokenRejected(probe, target.label);
  }
}

/**
 * 通过网关发起请求并同步校验 HTTP 200、统一 `Result<T>` 信封、`X-Trace-Id` 透传一致性与 CORS 去重头。
 *
 * @param client             绑定网关基地址的 {@link SolidApiClient}
 * @param method             HTTP 方法
 * @param endpoint           网关 `/admin/**` 接口路径
 * @param options            可选查询参数、载荷或请求头
 * @param expectedCorsOrigin 可选期望网关返回的精确单个 `Access-Control-Allow-Origin` 值
 * @return 解包后的业务数据 `data`
 * @throws {Error} 响应非 HTTP 200、非有效信封、追踪头不一致或 CORS 头校验失败时抛出
 */
export async function callThroughGatewayAndVerifyHeaders<T>(
  client: SolidApiClient,
  method: 'GET' | 'POST' | 'PUT' | 'DELETE',
  endpoint: string,
  options: ApiRequestOptions = {},
  expectedCorsOrigin?: string,
): Promise<T> {
  const resp = await client.fetchRaw(method, endpoint, options);
  const label = `${method} ${endpoint}`;
  expect(resp.status(), `${label} 经网关应返回 HTTP 200`).toBe(200);
  const envelope = parseJsonBody<ResultEnvelope<T>>(await resp.text(), label);
  expect(envelope.code, `${label} 经网关业务返回失败: ${envelope.msg}`).toBe(200);
  expect(envelope.success, `${label} success 标志应为 true`).toBe(true);
  assertGatewayTraceHeaderPresent(resp.headers(), envelope.traceId, label, expectedCorsOrigin);
  return envelope.data;
}
