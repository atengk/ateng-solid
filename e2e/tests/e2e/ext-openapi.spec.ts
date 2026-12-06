import { expect, request as playwrightRequest, type APIRequestContext, type Page } from '@playwright/test';
import { type SolidApiClient } from '../../src/clients/api-client';
import {
  assertCloudInternalShellsReady,
  callThroughGatewayAndVerifyHeaders,
} from '../../src/clients/cloud-probe-client';
import { RbacApiClient } from '../../src/clients/rbac-api-client';
import { TenantGovernanceApi } from '../../src/clients/tenant-api-client';
import { assertSameTokenRejected } from '../../src/core/cloud-parity-rules';
import type { E2eRuntimeConfig } from '../../src/core/config';
import {
  assertAdminProfileExcludesOpenApi,
  assertAdminProfileExtOpenApiOn,
  assertOpenApiEndpointNotFound,
  assertOpenApiSecuritySchemeSatokenAdmin,
  assertOpenApiSwaggerConfigGroups,
} from '../../src/core/ext-openapi-rules';
import type { RuntimeInvariantTracker } from '../../src/core/invariants';
import { test } from '../../src/fixtures/test-fixtures';
import type { AdminWebVariant } from '../../src/pages/admin-actions';
import {
  executeAuthInfoInSwaggerUi,
  isFollowSessionSwitchChecked,
  loginOpenApiThroughUi,
  openOpenApiDocsFromHeader,
  setFollowSessionSwitch,
  switchTenantAndEnsureOpenApiPage,
} from '../../src/pages/ext-openapi-actions';
import { preflightTenantMode } from '../../src/pages/tenant-actions';

/**
 * 工单 #158 `ext-openapi` 双端双态全栈 E2E 黑盒验收（`@ext-openapi`）：
 * 1. 单体模式（方案 B1）：验证 `super_admin` 顶栏入口显现、`/ext/openapi` 同源 Swagger UI iframe 实时携带
 *    `satoken-admin` 与观察租户切换后最新 `X-Tenant-Id` 调通 `/admin/auth/info`、关闭“跟随当前登录态”开关后剥离 Cookie 退让返 `401`，
 *    以及普通租户管理员与零菜单账号顶栏无入口且直访 `/ext/openapi` 重定向 `/403`；
 * 2. Cloud 微服务模式（零网关聚合边界）：验证双管理端 `enabledExtensions` 不含 `"openapi"` 且顶栏无入口、
 *    经网关访问文档路径稳定返回 `404`、直连 `cloud-auth` (`28101`) 仅暴露 `01-auth`、直连 `cloud-system` (`28102`)
 *    仅暴露 `02-system`（及非空 `03-extensions`），且内部壳 `/admin/**` 保持缺失 `SA-SAME-TOKEN` 返回 `403`。
 *
 * @author Ateng
 * @since 2026-12-06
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

type CleanupRegistrar = (fn: () => Promise<void>) => void;

async function fetchJsonEndpoint(
  reqCtx: APIRequestContext,
  baseUrl: string,
  endpoint: string,
): Promise<{ status: number; json: unknown; bodyText: string }> {
  const cleanBase = baseUrl.replace(/\/+$/, '');
  const cleanPath = endpoint.startsWith('/') ? endpoint : `/${endpoint}`;
  const resp = await reqCtx.fetch(`${cleanBase}${cleanPath}`, {
    method: 'GET',
    timeout: 15_000,
  });
  const bodyText = await resp.text();
  let json: unknown = null;
  try {
    json = JSON.parse(bodyText);
  } catch {
    json = null;
  }
  return { status: resp.status(), json, bodyText };
}

function logCleanupWarn(label: string, err: unknown): void {
  console.warn(`[e2e cleanup] ${label} 忽略:`, err instanceof Error ? err.message : err);
}

async function verifyCloudOpenApiBoundary(params: {
  page: Page;
  e2eConfig: E2eRuntimeConfig;
  targetVariant: AdminWebVariant;
  api: SolidApiClient;
  reqCtx: APIRequestContext;
  registerCleanup: CleanupRegistrar;
}): Promise<void> {
  const { page, e2eConfig, targetVariant, api, reqCtx, registerCleanup } = params;
  await assertCloudInternalShellsReady(
    reqCtx,
    e2eConfig.cloudAuthUrl,
    e2eConfig.cloudSystemUrl,
  );

  // 1. 双管理端超管经网关登录：enabledExtensions 不含 "openapi"、顶栏无入口、直访 /ext/openapi 落入 404 兜底页
  const cloudUi = await loginOpenApiThroughUi(
    page,
    targetVariant,
    {
      tenantCode: '000000',
      username: e2eConfig.adminUsername,
      password: e2eConfig.adminPassword,
    },
    { expectOpenApiOn: false, expectHeaderTrigger: false },
  );
  const gwAdminApi = api.withAuth(cloudUi.auth.tokenValue, '0');
  registerCleanup(async () => {
    await gwAdminApi.logout().catch((err) => logCleanupWarn('Cloud 超管登出', err));
  });
  assertAdminProfileExcludesOpenApi(cloudUi.profile, `Cloud ${targetVariant} /admin/auth/info`);

  await page.goto('/ext/openapi');
  await expect(page.getByText('404 · 页面不存在')).toBeVisible();
  await expect(page.getByTestId('openapi-iframe')).toHaveCount(0);
  await expect(page.getByTestId('openapi-swagger-iframe')).toHaveCount(0);

  // 2. 经网关访问文档静态资产、Swagger Config 与 OpenAPI Schema 全部稳定返回 404
  for (const gwDocPath of [
    '/swagger-ui/index.html',
    '/v3/api-docs',
    '/v3/api-docs/swagger-config',
    '/v3/api-docs/01-auth',
    '/v3/api-docs/02-system',
    '/docs',
  ]) {
    const gwProbe = await fetchJsonEndpoint(reqCtx, e2eConfig.apiBaseUrl, gwDocPath);
    const envelopeCode =
      typeof gwProbe.json === 'object' && gwProbe.json !== null && 'code' in gwProbe.json
        ? (gwProbe.json as { code?: number | string }).code
        : undefined;
    assertOpenApiEndpointNotFound(
      { status: gwProbe.status, code: envelopeCode },
      `Cloud 网关 ${gwDocPath}`,
    );
  }
  await callThroughGatewayAndVerifyHeaders(gwAdminApi, 'GET', '/admin/auth/info');

  // 3. 直连 cloud-auth (28101)：仅暴露 01-auth 非空分组，/admin/** 仍受 Same-Token 403 零信任保护
  const authUiProbe = await fetchJsonEndpoint(reqCtx, e2eConfig.cloudAuthUrl, '/swagger-ui/index.html');
  expect(authUiProbe.status, '直连 cloud-auth /swagger-ui/index.html 应返回 200').toBe(200);

  const authSwaggerCfg = await fetchJsonEndpoint(
    reqCtx,
    e2eConfig.cloudAuthUrl,
    '/v3/api-docs/swagger-config',
  );
  expect(authSwaggerCfg.status).toBe(200);
  assertOpenApiSwaggerConfigGroups(
    authSwaggerCfg.json,
    { requiredGroups: ['01-auth'], allowedGroups: ['01-auth'] },
    '直连 cloud-auth swagger-config',
  );

  const authOpenApiDoc = await fetchJsonEndpoint(
    reqCtx,
    e2eConfig.cloudAuthUrl,
    '/v3/api-docs/01-auth',
  );
  expect(authOpenApiDoc.status).toBe(200);
  assertOpenApiSecuritySchemeSatokenAdmin(authOpenApiDoc.json, '直连 cloud-auth 01-auth', {
    requiredPathPrefix: '/admin/auth/',
    forbiddenPathPrefix: '/admin/system/',
  });

  const directAuthAdminResp = await reqCtx.fetch(
    `${e2eConfig.cloudAuthUrl.replace(/\/+$/, '')}/admin/auth/info`,
    {
      method: 'GET',
      headers: { 'satoken-admin': cloudUi.auth.tokenValue, 'X-Tenant-Id': '0' },
      timeout: 10_000,
    },
  );
  assertSameTokenRejected(
    {
      status: directAuthAdminResp.status(),
      headers: directAuthAdminResp.headers(),
      bodyText: await directAuthAdminResp.text(),
    },
    '直连 cloud-auth /admin/auth/info (缺 SA-SAME-TOKEN)',
  );

  // 4. 直连 cloud-system (28102)：仅暴露 02-system（及非空 03-extensions），绝不暴露 01-auth
  const sysUiProbe = await fetchJsonEndpoint(reqCtx, e2eConfig.cloudSystemUrl, '/swagger-ui/index.html');
  expect(sysUiProbe.status, '直连 cloud-system /swagger-ui/index.html 应返回 200').toBe(200);

  const sysSwaggerCfg = await fetchJsonEndpoint(
    reqCtx,
    e2eConfig.cloudSystemUrl,
    '/v3/api-docs/swagger-config',
  );
  expect(sysSwaggerCfg.status).toBe(200);
  const sysGroups = assertOpenApiSwaggerConfigGroups(
    sysSwaggerCfg.json,
    {
      requiredGroups: ['02-system'],
      allowedGroups: ['02-system', '03-extensions'],
    },
    '直连 cloud-system swagger-config',
  );

  const sysOpenApiDoc = await fetchJsonEndpoint(
    reqCtx,
    e2eConfig.cloudSystemUrl,
    '/v3/api-docs/02-system',
  );
  expect(sysOpenApiDoc.status).toBe(200);
  assertOpenApiSecuritySchemeSatokenAdmin(sysOpenApiDoc.json, '直连 cloud-system 02-system', {
    requiredPathPrefix: '/admin/system/',
    forbiddenPathPrefix: '/admin/auth/',
  });

  if (sysGroups.includes('03-extensions')) {
    const extOpenApiDoc = await fetchJsonEndpoint(
      reqCtx,
      e2eConfig.cloudSystemUrl,
      '/v3/api-docs/03-extensions',
    );
    expect(extOpenApiDoc.status).toBe(200);
    assertOpenApiSecuritySchemeSatokenAdmin(extOpenApiDoc.json, '直连 cloud-system 03-extensions', {
      requiredPathPrefix: '/admin/ext/',
      forbiddenPathPrefix: '/admin/auth/',
    });
  }

  const directSysAdminResp = await reqCtx.fetch(
    `${e2eConfig.cloudSystemUrl.replace(/\/+$/, '')}/admin/system/user/page`,
    {
      method: 'GET',
      headers: { 'satoken-admin': cloudUi.auth.tokenValue, 'X-Tenant-Id': '0' },
      timeout: 10_000,
    },
  );
  assertSameTokenRejected(
    {
      status: directSysAdminResp.status(),
      headers: directSysAdminResp.headers(),
      bodyText: await directSysAdminResp.text(),
    },
    '直连 cloud-system /admin/system/user/page (缺 SA-SAME-TOKEN)',
  );
}

async function verifyMonolithOpenApiB1(params: {
  page: Page;
  e2eConfig: E2eRuntimeConfig;
  targetVariant: AdminWebVariant;
  invariants: RuntimeInvariantTracker;
  api: SolidApiClient;
  reqCtx: APIRequestContext;
  registerCleanup: CleanupRegistrar;
}): Promise<void> {
  const { page, e2eConfig, targetVariant, invariants, api, reqCtx, registerCleanup } = params;

  // 1. 核验后端 OpenAPI 契约与分组安全方案就绪
  const [swaggerUiProbe, swaggerConfigProbe, authDocProbe, systemDocProbe] = await Promise.all([
    fetchJsonEndpoint(reqCtx, e2eConfig.apiBaseUrl, '/swagger-ui/index.html'),
    fetchJsonEndpoint(reqCtx, e2eConfig.apiBaseUrl, '/v3/api-docs/swagger-config'),
    fetchJsonEndpoint(reqCtx, e2eConfig.apiBaseUrl, '/v3/api-docs/01-auth'),
    fetchJsonEndpoint(reqCtx, e2eConfig.apiBaseUrl, '/v3/api-docs/02-system'),
  ]);
  expect(swaggerUiProbe.status, '单体 /swagger-ui/index.html 应返回 200').toBe(200);
  expect(swaggerConfigProbe.status).toBe(200);
  assertOpenApiSwaggerConfigGroups(
    swaggerConfigProbe.json,
    {
      requiredGroups: ['01-auth', '02-system'],
      allowedGroups: ['01-auth', '02-system', '03-extensions'],
    },
    '单体 swagger-config',
  );
  expect(authDocProbe.status).toBe(200);
  assertOpenApiSecuritySchemeSatokenAdmin(authDocProbe.json, '单体 01-auth OpenAPI 规范');
  expect(systemDocProbe.status).toBe(200);
  assertOpenApiSecuritySchemeSatokenAdmin(systemDocProbe.json, '单体 02-system OpenAPI 规范');

  // 2. 准备隔离测试租户、普通租户管理员与零菜单账号
  const superLogin = await api.login({
    tenantCode: '000000',
    username: e2eConfig.adminUsername,
    password: e2eConfig.adminPassword,
  });
  const superAdminApi = api.withAuth(superLogin.tokenValue, '0');
  registerCleanup(async () => {
    await superAdminApi.logout().catch((err) => logCleanupWarn('超管清理登出', err));
  });

  const tenantApi = new TenantGovernanceApi(superAdminApi);
  const suffix = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const pkgName = `e2e_openapi_pkg_${suffix}`;
  const tenantCode = `e2e_oa_${suffix}`;
  const tenantName = `e2e_文档测试租户_${suffix}`;
  const tenantAdminUsername = `e2e_oaadm_${suffix}`;
  const tenantAdminPassword = `ExtOpenApi#${Date.now().toString(36).slice(-4)}Az`;

  const packageId = await tenantApi.createTestPackage({
    packageName: pkgName,
    menuIds: [...BASE_TENANT_PACKAGE_MENU_IDS],
  });
  registerCleanup(async () => {
    await tenantApi.deletePackages([packageId]).catch((err) => logCleanupWarn('删除测试套餐', err));
  });

  const createdTenant = await tenantApi.createTestTenant({
    tenantCode,
    tenantName,
    packageId,
    accountCount: 10,
    adminUsername: tenantAdminUsername,
    adminPassword: tenantAdminPassword,
  });
  const tenantId = createdTenant.tenantId;
  registerCleanup(async () => {
    await tenantApi
      .deleteTestTenants([tenantId], [tenantCode])
      .catch((err) => logCleanupWarn('删除测试租户', err));
  });

  const scopedSuperApi = superAdminApi.withTenant(tenantId);
  const rbacApi = new RbacApiClient(scopedSuperApi);
  const deptTree = await rbacApi.getDeptTree();
  expect(deptTree.length, '测试租户至少存在一个根部门').toBeGreaterThan(0);
  const rootDeptId = deptTree[0]!.id;
  const genders = await scopedSuperApi.getActiveDictDataByType('sys_user_gender');
  const genderVal = genders[0]?.dictValue ?? '0';

  const zeroMenuRoleId = await scopedSuperApi.createTestRole({
    roleName: `e2e_oa_zero_${suffix}`,
    roleKey: `e2e_oa_zero_${suffix}`,
    menuIds: [],
  });
  registerCleanup(async () => {
    await scopedSuperApi.deleteRoles([zeroMenuRoleId]).catch((err) => logCleanupWarn('删除零菜单角色', err));
  });

  const zeroUsername = `e2e_oaz_${suffix}`;
  const zeroUserId = await scopedSuperApi.createTestUser({
    username: zeroUsername,
    nickname: `零菜单_${suffix}`,
    password: tenantAdminPassword,
    deptId: rootDeptId,
    roleIds: [zeroMenuRoleId],
    gender: genderVal,
  });
  registerCleanup(async () => {
    await scopedSuperApi
      .deleteUsers([zeroUserId], [zeroUsername])
      .catch((err) => logCleanupWarn('删除零菜单用户', err));
  });

  // 3. 平台 super_admin 登录双管理端：校验顶栏入口显现并进入 /ext/openapi 同源 iframe
  const superUi = await loginOpenApiThroughUi(
    page,
    targetVariant,
    {
      tenantCode: '000000',
      username: e2eConfig.adminUsername,
      password: e2eConfig.adminPassword,
    },
    { expectOpenApiOn: true, expectHeaderTrigger: true },
  );
  assertAdminProfileExtOpenApiOn(superUi.profile, `单体 ${targetVariant} super_admin /admin/auth/info`);

  const uiAdminApi = api.withAuth(superUi.auth.tokenValue, '0');
  registerCleanup(async () => {
    await uiAdminApi.logout().catch((err) => logCleanupWarn('UI 超管登出', err));
  });

  const frameOnPlatform = await openOpenApiDocsFromHeader(page, targetVariant, '0');
  expect(await isFollowSessionSwitchChecked(page)).toBe(true);

  // 3.1 平台 "0" 视角跟随开关开启态：通过 Swagger UI Execute 实调 GET /admin/auth/info
  const platformExec = await executeAuthInfoInSwaggerUi(page, frameOnPlatform);
  expect(platformExec.httpStatus, '跟随开关开启时 Swagger UI 调 /admin/auth/info 应返回 HTTP 200').toBe(200);
  expect(platformExec.bodyJson?.code).toBe(200);
  expect(platformExec.bodyJson?.data.tenantId).toBe('0');
  expect(platformExec.bodyJson?.data.username).toBe(e2eConfig.adminUsername);
  expect(platformExec.requestHeaders['x-tenant-id']).toBe('0');
  expect(platformExec.requestHeaders['satoken-admin']).toBe(superUi.auth.tokenValue);

  // 3.2 切换观察租户至测试租户后，无需重新登录，再次 Execute 实时携带新 X-Tenant-Id
  const frameOnObservedTenant = await switchTenantAndEnsureOpenApiPage(page, targetVariant, {
    tenantId,
    tenantName,
    searchKeyword: tenantName,
  });
  const observedExec = await executeAuthInfoInSwaggerUi(page, frameOnObservedTenant);
  expect(observedExec.httpStatus, '观察租户切换后 Swagger UI 调 /admin/auth/info 应返回 HTTP 200').toBe(200);
  expect(observedExec.bodyJson?.code).toBe(200);
  expect(observedExec.bodyJson?.data.tenantId).toBe(tenantId);
  expect(observedExec.requestHeaders['x-tenant-id']).toBe(tenantId);
  expect(observedExec.requestHeaders['satoken-admin']).toBe(superUi.auth.tokenValue);

  // 3.3 关闭“跟随当前登录态”开关：完整退让并剥离同源 Cookie，未手填 Authorize 时返回 401
  invariants.allowConsole(/status of 401|Failed to load resource/i);
  await setFollowSessionSwitch(page, false);
  const manualExec = await executeAuthInfoInSwaggerUi(page, frameOnObservedTenant);
  expect(manualExec.requestHeaders['satoken-admin']).toBeUndefined();
  expect(manualExec.requestHeaders['authorization']).toBeUndefined();
  expect(manualExec.requestHeaders['x-tenant-id']).toBeUndefined();
  expect(manualExec.requestHeaders['cookie'] ?? '').not.toContain('satoken-admin');
  expect(
    manualExec.httpStatus === 401 || manualExec.bodyJson?.code === 401,
    `关闭跟随开关后未手填授权应返回 401，实际 HTTP=${manualExec.httpStatus} code=${String(manualExec.bodyJson?.code)}`,
  ).toBe(true);

  // 3.4 重新开启开关，验证即时恢复注入且返回 200
  await setFollowSessionSwitch(page, true);
  const resumedExec = await executeAuthInfoInSwaggerUi(page, frameOnObservedTenant);
  expect(resumedExec.httpStatus).toBe(200);
  expect(resumedExec.bodyJson?.code).toBe(200);
  expect(resumedExec.bodyJson?.data.tenantId).toBe(tenantId);
  expect(resumedExec.requestHeaders['satoken-admin']).toBe(superUi.auth.tokenValue);

  // 4. 普通租户管理员（非 super_admin）：顶栏无文档入口，直访 /ext/openapi 重定向 /403
  const tenantAdminUi = await loginOpenApiThroughUi(
    page,
    targetVariant,
    {
      tenantCode,
      username: tenantAdminUsername,
      password: tenantAdminPassword,
    },
    { expectOpenApiOn: true, expectHeaderTrigger: false },
  );
  const tenantAdminUiApi = api.withAuth(tenantAdminUi.auth.tokenValue, tenantId);
  registerCleanup(async () => {
    await tenantAdminUiApi.logout().catch((err) => logCleanupWarn('租户管理员登出', err));
  });
  await page.goto('/ext/openapi');
  await expect(page).toHaveURL(/\/403/);
  await expect(page.getByTestId('openapi-header-trigger')).toHaveCount(0);

  // 5. 零菜单账号：锁定 /403 且直访 /ext/openapi 仍为 /403，退出按钮可用
  const zeroUi = await loginOpenApiThroughUi(
    page,
    targetVariant,
    {
      tenantCode,
      username: zeroUsername,
      password: tenantAdminPassword,
    },
    { expectOpenApiOn: true, expectHeaderTrigger: false, expectZeroMenu: true },
  );
  const zeroUiApi = api.withAuth(zeroUi.auth.tokenValue, tenantId);
  registerCleanup(async () => {
    await zeroUiApi.logout().catch((err) => logCleanupWarn('零菜单用户登出', err));
  });
  await page.goto('/ext/openapi');
  await expect(page).toHaveURL(/\/403/);
  const zeroLogoutBtn = page.getByTestId('forbidden-logout-btn');
  await expect(zeroLogoutBtn).toBeVisible();
  await zeroLogoutBtn.click();
  await expect(page).toHaveURL(/\/login/);
}

test.describe('ext-openapi 双端双态全栈黑盒验收 @ext-openapi', () => {
  test('单体 B1 同源内嵌/跨租户跟随/关开关退让/权限守卫与 Cloud 零网关聚合边界', async ({
    page,
    e2eConfig,
    targetVariant,
    invariants,
    api,
    registerCleanup,
  }) => {
    test.setTimeout(300_000);
    await preflightTenantMode(api, true);

    const reqCtx = await playwrightRequest.newContext();
    registerCleanup(async () => reqCtx.dispose());

    if (e2eConfig.serverMode === 'cloud') {
      await verifyCloudOpenApiBoundary({
        page,
        e2eConfig,
        targetVariant,
        api,
        reqCtx,
        registerCleanup,
      });
      return;
    }

    await verifyMonolithOpenApiB1({
      page,
      e2eConfig,
      targetVariant,
      invariants,
      api,
      reqCtx,
      registerCleanup,
    });
  });
});
