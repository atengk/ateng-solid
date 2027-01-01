import crypto from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  assertAdminProfileExcludesJob,
  assertAdminProfileExtJobOn,
  assertExtJobBootstrapTrustedHeaders,
  assertExtJobEndpointNotFound,
  assertExtJobMetaContract,
  assertExtJobSseStreamEvents,
} from '../../src/core/ext-job-rules';
import { AtengJobMockClient, startAtengJobMockServer } from '../../src/mocks/mock-ateng-job-server';

/**
 * 第 33 档 `ext-job` 纯领域规则与离线回环 Mock `ateng-job-server` 单元测试。
 *
 * @author Ateng
 * @since 2027-01-01
 */

describe('ext-job rules & offline mock ateng-job-server', () => {
  it('validates enabledExtensions, meta redaction contract, trusted headers and SSE events', () => {
    expect(() =>
      assertAdminProfileExtJobOn({ enabledExtensions: ['file', 'job'] }, 'job-on'),
    ).not.toThrow();
    expect(() =>
      assertAdminProfileExtJobOn({ enabledExtensions: ['job-local'] }, 'job-off'),
    ).toThrow(/job/);
    expect(() =>
      assertAdminProfileExcludesJob({ enabledExtensions: ['job-local'] }, 'job-off'),
    ).not.toThrow();

    assertExtJobMetaContract(
      {
        mode: 'remote',
        consoleUrl: '/admin/ext/job/console/ateng-job/',
        authHeaderName: 'satoken-admin',
        authHeaderPrefix: '',
        tenantHeaderName: 'X-Ateng-Job-Tenant',
        multiTenantEnabled: true,
        initialTenantScope: '0',
        canSwitchTenant: true,
        workerEnabled: true,
        workerGroup: 'solid-server',
        workerRunning: true,
        workerAuthMode: 'HMAC_SHA256',
        upstreamConfigured: true,
        grantedPermissions: ['ext:job:read'],
        allowedWorkerGroups: [],
      },
      { expectedMode: 'remote' },
    );

    assertExtJobMetaContract(
      {
        mode: 'embedded',
        consoleUrl: '/admin/ext/job/console/ateng-job/',
        authHeaderName: 'satoken-admin',
        authHeaderPrefix: '',
        tenantHeaderName: 'X-Ateng-Job-Tenant',
        multiTenantEnabled: true,
        initialTenantScope: '0',
        canSwitchTenant: true,
        workerEnabled: true,
        workerGroup: 'solid-server',
        workerRunning: true,
        workerAuthMode: 'EMBEDDED',
        upstreamConfigured: true,
        grantedPermissions: ['ext:job:read'],
        allowedWorkerGroups: [],
      },
      { expectedMode: 'embedded' },
    );

    expect(() =>
      assertExtJobMetaContract({
        mode: 'unknown',
        consoleUrl: '/admin/ext/job/console/ateng-job/',
        authHeaderName: 'satoken-admin',
        authHeaderPrefix: '',
        tenantHeaderName: 'X-Ateng-Job-Tenant',
        multiTenantEnabled: false,
        initialTenantScope: 'default',
        canSwitchTenant: false,
        workerEnabled: false,
        workerGroup: 'solid-server',
        workerRunning: false,
        workerAuthMode: 'EMBEDDED',
        upstreamConfigured: true,
        grantedPermissions: [],
        allowedWorkerGroups: [],
      }),
    ).toThrow(/mode/);

    expect(() =>
      assertExtJobMetaContract({
        mode: 'remote',
        consoleUrl: '/admin/ext/job/console/ateng-job/',
        authHeaderName: 'satoken-admin',
        authHeaderPrefix: '',
        tenantHeaderName: 'X-Ateng-Job-Tenant',
        multiTenantEnabled: false,
        initialTenantScope: 'default',
        canSwitchTenant: false,
        workerEnabled: false,
        workerGroup: 'solid-server',
        workerRunning: false,
        workerAuthMode: 'HMAC_SHA256',
        upstreamConfigured: true,
        grantedPermissions: [],
        allowedWorkerGroups: [],
        proxySharedSecret: 'leaked',
      }),
    ).toThrow(/proxySharedSecret/);

    assertExtJobBootstrapTrustedHeaders(
      {
        user: 'superadmin',
        tenant: 'global',
        permissions: ['ateng-job:read', 'ateng-job:definition:write'],
        queryEcho: '?page=1',
      },
      {
        tenant: 'global',
        requiredPermissions: ['ateng-job:read'],
        forbiddenQueryParam: 'tenantId',
      },
    );

    expect(() =>
      assertExtJobBootstrapTrustedHeaders(
        { user: 'superadmin', tenant: '0', queryEcho: '?tenantId=999' },
        { tenant: '0', forbiddenQueryParam: 'tenantId' },
      ),
    ).toThrow(/tenantId/);

    assertExtJobSseStreamEvents('event: log\ndata: {"seq":1}\n\n', ['"seq":1']);
    assertExtJobEndpointNotFound({ status: 404 }, 'ext=off');
  });

  it('serves console static assets, enforces proxy secret & worker HMAC and streams SSE events', async () => {
    const server = await startAtengJobMockServer({
      proxySharedSecret: 'unit-proxy-secret',
      workerHmacSecret: 'unit-hmac-secret',
    });
    try {
      const client = new AtengJobMockClient(server.baseUrl);
      const health = await client.health();
      expect(health.status).toBe('ok');

      // 1. 静态资源无需密钥
      const htmlResp = await fetch(`${server.baseUrl}/ateng-job/`);
      expect(htmlResp.status).toBe(200);
      expect(await htmlResp.text()).toContain('mock-ateng-job-console');

      const sdkResp = await fetch(`${server.baseUrl}/ateng-job/embed-sdk.js`);
      expect(sdkResp.status).toBe(200);
      expect(await sdkResp.text()).toContain('AtengJobEmbed');

      // 2. 控制面 API 校验代理共享密钥并回显可信头
      const forbiddenApi = await fetch(`${server.baseUrl}/ateng-job/api/v1/bootstrap`);
      expect(forbiddenApi.status).toBe(403);

      const okApi = await fetch(`${server.baseUrl}/ateng-job/api/v1/bootstrap?page=2`, {
        headers: {
          'X-Ateng-Job-Proxy-Secret': 'unit-proxy-secret',
          'X-Forwarded-User': 'superadmin',
          'X-Forwarded-Tenant': '1001',
          'X-Forwarded-Available-Tenants': '0,1001',
          'X-Forwarded-Permissions': 'ateng-job:read,ateng-job:definition:write',
          'X-Forwarded-Worker-Groups': 'solid-server',
        },
      });
      expect(okApi.status).toBe(200);
      const bootJson = (await okApi.json()) as Record<string, unknown>;
      expect(bootJson.user).toBe('superadmin');
      expect(bootJson.tenant).toBe('1001');
      expect(bootJson.availableTenants).toEqual(['0', '1001']);
      expect(bootJson.permissions).toEqual(['ateng-job:read', 'ateng-job:definition:write']);
      expect(bootJson.workerGroups).toEqual(['solid-server']);

      // 3. SSE 流式日志响应
      const sseResp = await fetch(`${server.baseUrl}/ateng-job/api/v1/executions/exec-9/logs/stream`, {
        headers: { 'X-Ateng-Job-Proxy-Secret': 'unit-proxy-secret' },
      });
      expect(sseResp.status).toBe(200);
      expect(sseResp.headers.get('content-type')).toContain('text/event-stream');
      const sseText = await sseResp.text();
      assertExtJobSseStreamEvents(sseText, ['mock-log-line-1', 'mock-log-line-2', 'SUCCESS']);

      // 4. Worker 内部端点 HMAC 验签（1:1 对齐上游 WorkerHmacSigner 6 行规范串与 X-Ateng-Worker-* 请求头）
      const badWorker = await fetch(`${server.baseUrl}/internal/worker/handlers/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ handlers: [{ handlerName: 'solid.demo.echo' }] }),
      });
      expect(badWorker.status).toBe(401);

      const body = JSON.stringify({ handlers: [{ handlerName: 'solid.demo.echo' }] });
      const ts = String(Date.now());
      const nonce = 'n-1';
      const workerGroup = 'solid-server';
      const bodyHash = crypto.createHash('sha256').update(body, 'utf8').digest('hex');
      const sig = crypto
        .createHmac('sha256', 'unit-hmac-secret')
        .update(
          `POST\n/internal/worker/handlers/register\n${ts}\n${nonce}\n${workerGroup}\n${bodyHash}`,
          'utf8',
        )
        .digest('hex');
      const okWorker = await fetch(`${server.baseUrl}/internal/worker/handlers/register`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Ateng-Worker-Timestamp': ts,
          'X-Ateng-Worker-Nonce': nonce,
          'X-Ateng-Worker-Group': workerGroup,
          'X-Ateng-Worker-Signature': sig,
        },
        body,
      });
      expect(okWorker.status).toBe(200);
      const regJson = (await okWorker.json()) as { registeredCount: number; skippedCount: number };
      expect(regJson.registeredCount).toBe(1);
      expect(server.getRegisteredHandlers()).toContain('solid.demo.echo');

      // 5. Worker /internal/worker/claim 返回标准 ClaimBatchResponse
      const claimBody = JSON.stringify({ nodeId: 'n-1', workerGroup, maxTasks: 4 });
      const claimHash = crypto.createHash('sha256').update(claimBody, 'utf8').digest('hex');
      const claimSig = crypto
        .createHmac('sha256', 'unit-hmac-secret')
        .update(`POST\n/internal/worker/claim\n${ts}\nn-2\n${workerGroup}\n${claimHash}`, 'utf8')
        .digest('hex');
      const claimResp = await fetch(`${server.baseUrl}/internal/worker/claim`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Ateng-Worker-Timestamp': ts,
          'X-Ateng-Worker-Nonce': 'n-2',
          'X-Ateng-Worker-Group': workerGroup,
          'X-Ateng-Worker-Signature': claimSig,
        },
        body: claimBody,
      });
      expect(claimResp.status).toBe(200);
      const claimJson = (await claimResp.json()) as { executions: unknown[]; serverNowMs: number };
      expect(claimJson.executions).toEqual([]);
      expect(claimJson.serverNowMs).toBeGreaterThan(0);
    } finally {
      await server.close();
    }
  });
});
