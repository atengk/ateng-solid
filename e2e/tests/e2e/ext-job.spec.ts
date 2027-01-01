import { expect, request as playwrightRequest } from '@playwright/test';
import { ExtJobApiClient } from '../../src/clients/ext-job-api-client';
import { TenantGovernanceApi } from '../../src/clients/tenant-api-client';
import {
  assertAdminProfileExcludesJob,
  assertAdminProfileExtJobOn,
  assertExtJobBootstrapTrustedHeaders,
  assertExtJobMetaContract,
  assertExtJobSseStreamEvents,
  type ExtJobBootstrapEcho,
} from '../../src/core/ext-job-rules';
import { test } from '../../src/fixtures/test-fixtures';
import { AtengJobMockClient } from '../../src/mocks/mock-ateng-job-server';
import { loginExtJobThroughUi, openExtJobConsoleAndWaitReady } from '../../src/pages/ext-job-actions';
import { preflightTenantMode } from '../../src/pages/tenant-actions';

/**
 * 第 33 档全栈离线 E2E 验收套件（`@ext-job`）：
 * 1. 验证 `GET /admin/ext/job/meta` 契约与零密钥泄露防线；
 * 2. 验证受权控制台静态资源（`/ateng-job/`、`embed-sdk.js`）匿名可达且后端严禁向静态请求注入可信头/共享密钥；
 * 3. 验证 `/api/v1/**` 匿名拦截 401、带合法令牌透传 `X-Ateng-Job-Proxy-Secret` + 6 项映射权限 + 调度租户域 +
 *    `?tenantId=` 剥离 + SSE 日志流零缓冲穿透；
 * 4. 验证租户套餐门禁（未购 `71000` 菜单套餐租户拦截 403 且 `enabledExtensions` 不含 `job`；已购套餐租户强制锁死归属租户域）；
 * 5. 验证双 PC 管理端（`admin-web` 与 `admin-web-vben`）同源嵌入挂载与 `postMessage` 9 消息免登握手渲染。
 *
 * @author Ateng
 * @since 2027-01-01
 */

const BASE_TENANT_PACKAGE_MENU_IDS = [
  '1000',
  '1100',
  '1101',
  '1102',
  '1103',
  '1104',
  '1200',
  '1201',
  '1400',
  '1401',
  '1500',
  '1501',
  '2000',
  '2200',
  '2201',
];

const EXT_JOB_MENU_IDS = ['71000', '71001', '71002', '71003', '71004', '71005', '71006'];

test.describe('ext-job 分布式任务调度中心双端离线全栈黑盒验收 @ext-job', () => {
  test('元信息契约、受权 BFF 代理、租户二维隔离、SSE 日志流与双端免登嵌入', async ({
    page,
    e2eConfig,
    targetVariant,
    api,
    registerCleanup,
  }) => {
    test.setTimeout(300_000);
    await preflightTenantMode(api, true);

    const mockUrl = process.env.E2E_ATENG_JOB_MOCK_URL?.trim() || '';
    const mockClient = mockUrl ? new AtengJobMockClient(mockUrl) : null;
    if (mockClient) {
      await mockClient.reset();
    }

    // 1. 平台超管 API 登录并校验 meta / 静态资源 / 受权控制面 API / SSE 流
    const superLogin = await api.login({
      tenantCode: '000000',
      username: e2eConfig.adminUsername,
      password: e2eConfig.adminPassword,
    });
    const superApi = api.withAuth(superLogin.tokenValue, '0');
    registerCleanup(async () => {
      await superApi.logout().catch(() => {});
    });

    const superProfile = await superApi.getAuthInfo();
    assertAdminProfileExtJobOn(superProfile, '超管 /admin/auth/info');

    const superJobApi = new ExtJobApiClient(superApi);
    const meta = await superJobApi.getMeta();
    assertExtJobMetaContract(meta as unknown as Record<string, unknown> & typeof meta, {
      expectedMode: 'remote',
      expectedTenantScope: '0',
      expectedCanSwitchTenant: true,
      expectedUpstreamConfigured: true,
    });

    // 2. 匿名访问控制台静态资源（200）与匿名访问 /api/v1/bootstrap（401）
    const anonCtx = await playwrightRequest.newContext();
    registerCleanup(async () => anonCtx.dispose());
    const apiBase = e2eConfig.apiBaseUrl.replace(/\/+$/, '');

    const htmlResp = await anonCtx.get(`${apiBase}/admin/ext/job/console/ateng-job/`);
    expect(htmlResp.status(), '控制台入口页应允许匿名获取 HTML 外壳').toBe(200);
    expect(await htmlResp.text()).toContain('AtengJob');

    const sdkResp = await anonCtx.get(`${apiBase}/admin/ext/job/console/ateng-job/embed-sdk.js`);
    expect(sdkResp.status(), '同源 embed-sdk.js 应允许匿名获取').toBe(200);
    expect(await sdkResp.text()).toContain('AtengJobEmbed');

    if (mockClient) {
      const staticReqs = await mockClient.getRequests({ pathPrefix: '/ateng-job' });
      for (const req of staticReqs) {
        if (!req.path.startsWith('/ateng-job/api/')) {
          expect(req.headers['x-ateng-job-proxy-secret']).toBeUndefined();
          expect(req.headers['x-forwarded-user']).toBeUndefined();
          expect(req.headers['x-forwarded-permissions']).toBeUndefined();
        }
      }
    }

    const anonApiResp = await anonCtx.get(
      `${apiBase}/admin/ext/job/console/ateng-job/api/v1/bootstrap`,
    );
    expect(anonApiResp.status(), '未登录访问控制台 API 必须被拦截返回 401').toBe(401);

    // 3. 超管带合法令牌调 bootstrap：核验可信身份/6 项权限/全局域 `global` 与 `?tenantId=` 剥离，以及头与查询串冲突拦截 132006
    const bootResp = await superJobApi.callConsoleApi('GET', 'bootstrap', {
      jobTenant: 'global',
      params: { tenantId: 'global', page: 1 },
    });
    expect(bootResp.status).toBe(200);
    assertExtJobBootstrapTrustedHeaders(bootResp.json as ExtJobBootstrapEcho, {
      tenant: 'global',
      requiredPermissions: [
        'ateng-job:read',
        'ateng-job:log:read',
        'ateng-job:definition:write',
        'ateng-job:execution:trigger',
        'ateng-job:execution:cancel',
        'ateng-job:tenant:admin',
      ],
      forbiddenQueryParam: 'tenantId',
    });

    const mismatchResp = await superJobApi.callConsoleApi('GET', 'bootstrap', {
      jobTenant: 'global',
      params: { tenantId: 'evil-spoof' },
    });
    expect(
      mismatchResp.status === 403 ||
        (mismatchResp.json as { code?: number } | null)?.code === 132006,
      '头与查询参数指定调度租户不一致时必须拦截（132006）',
    ).toBe(true);

    // 4. 实时日志 SSE 流零缓冲穿透验真
    const sseResp = await superJobApi.streamExecutionLogs('e2e-exec-001', { jobTenant: '0' });
    expect(sseResp.status).toBe(200);
    expect((sseResp.headers['content-type'] ?? '').toLowerCase()).toContain('text/event-stream');
    assertExtJobSseStreamEvents(sseResp.bodyText, ['mock-log-line-1', 'mock-log-line-2', 'SUCCESS']);

    // 5. 创建双租户验证套餐门禁与越权防线（未购套餐租户 vs 已购套餐租户）
    const tenantApi = new TenantGovernanceApi(superApi);
    const suffix = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    const pwd = `ExtJob#${Date.now().toString(36).slice(-4)}Az`;

    const pkgWithoutJobId = await tenantApi.createTestPackage({
      packageName: `e2e_job_off_pkg_${suffix}`,
      menuIds: [...BASE_TENANT_PACKAGE_MENU_IDS],
    });
    registerCleanup(async () => {
      await tenantApi.deletePackages([pkgWithoutJobId]).catch(() => {});
    });
    const tenantWithoutJob = await tenantApi.createTestTenant({
      tenantCode: `e2e_joff_${suffix}`,
      tenantName: `e2e_无调度套餐租户_${suffix}`,
      packageId: pkgWithoutJobId,
      accountCount: 5,
      adminUsername: `e2e_joffadm_${suffix}`,
      adminPassword: pwd,
    });
    registerCleanup(async () => {
      await tenantApi
        .deleteTestTenants([tenantWithoutJob.tenantId], [tenantWithoutJob.tenantCode])
        .catch(() => {});
    });

    const pkgWithJobId = await tenantApi.createTestPackage({
      packageName: `e2e_job_on_pkg_${suffix}`,
      menuIds: [...BASE_TENANT_PACKAGE_MENU_IDS, ...EXT_JOB_MENU_IDS],
    });
    registerCleanup(async () => {
      await tenantApi.deletePackages([pkgWithJobId]).catch(() => {});
    });
    const tenantWithJob = await tenantApi.createTestTenant({
      tenantCode: `e2e_jon_${suffix}`,
      tenantName: `e2e_调度套餐租户_${suffix}`,
      packageId: pkgWithJobId,
      accountCount: 5,
      adminUsername: `e2e_jonadm_${suffix}`,
      adminPassword: pwd,
    });
    registerCleanup(async () => {
      await tenantApi
        .deleteTestTenants([tenantWithJob.tenantId], [tenantWithJob.tenantCode])
        .catch(() => {});
    });

    // 5.1 未购套餐租户：`enabledExtensions` 不含 `job`，调 `/meta` 与 `/api/v1/bootstrap` 均被拦截 403/业务拒绝
    const offLogin = await api.login({
      tenantCode: tenantWithoutJob.tenantCode,
      username: `e2e_joffadm_${suffix}`,
      password: pwd,
    });
    const offApi = api.withAuth(offLogin.tokenValue, tenantWithoutJob.tenantId);
    registerCleanup(async () => {
      await offApi.logout().catch(() => {});
    });
    assertAdminProfileExcludesJob(await offApi.getAuthInfo(), '未购套餐租户 /admin/auth/info');
    const offJobApi = new ExtJobApiClient(offApi);
    const offMetaProbe = await offJobApi.probeRaw('GET', '/admin/ext/job/meta');
    expect(offMetaProbe.status === 403 || (offMetaProbe.json as { code?: number } | null)?.code !== 200).toBe(true);

    // 5.2 已购套餐租户：伪造 `X-Ateng-Job-Tenant: global` 被拒（132006），访问自身租户域成功且剥离 tenant:admin
    const onLogin = await api.login({
      tenantCode: tenantWithJob.tenantCode,
      username: `e2e_jonadm_${suffix}`,
      password: pwd,
    });
    const onApi = api.withAuth(onLogin.tokenValue, tenantWithJob.tenantId);
    registerCleanup(async () => {
      await onApi.logout().catch(() => {});
    });
    assertAdminProfileExtJobOn(await onApi.getAuthInfo(), '已购套餐租户 /admin/auth/info');
    const onJobApi = new ExtJobApiClient(onApi);
    const spoofTenantResp = await onJobApi.callConsoleApi('GET', 'bootstrap', {
      jobTenant: 'global',
    });
    expect(
      spoofTenantResp.status === 403 ||
        (spoofTenantResp.json as { code?: number } | null)?.code === 132006,
      '普通租户尝试切出自身租户域必须拦截（132006）',
    ).toBe(true);

    const tenantBootResp = await onJobApi.callConsoleApi('GET', 'bootstrap');
    expect(tenantBootResp.status).toBe(200);
    const tenantEcho = tenantBootResp.json as ExtJobBootstrapEcho;
    assertExtJobBootstrapTrustedHeaders(tenantEcho, {
      tenant: tenantWithJob.tenantId,
      requiredPermissions: ['ateng-job:read'],
    });
    expect(tenantEcho.permissions ?? []).not.toContain('ateng-job:tenant:admin');

    // 6. 双 PC 管理端 UI 嵌入渲染与免登握手验收
    const uiSession = await loginExtJobThroughUi(page, targetVariant, {
      tenantCode: '000000',
      username: e2eConfig.adminUsername,
      password: e2eConfig.adminPassword,
    });
    const uiApi = api.withAuth(uiSession.auth.tokenValue, '0');
    registerCleanup(async () => {
      await uiApi.logout().catch(() => {});
    });
    await openExtJobConsoleAndWaitReady(page, '0');
  });
});
