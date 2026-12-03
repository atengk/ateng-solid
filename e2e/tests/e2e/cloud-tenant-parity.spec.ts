import { expect, request as playwrightRequest } from '@playwright/test';
import { SolidApiClient } from '../../src/clients/api-client';
import { assertCloudInternalShellsReady } from '../../src/clients/cloud-probe-client';
import { RbacApiClient } from '../../src/clients/rbac-api-client';
import { TenantGovernanceApi } from '../../src/clients/tenant-api-client';
import { assertOrdinaryTenantSpoofBlocked } from '../../src/core/cloud-parity-rules';
import {
  assertAdminProfileExtOff,
  assertMenuTreePureKernelExtOff,
} from '../../src/core/extension-off-rules';
import { test } from '../../src/fixtures/test-fixtures';
import { assertProfileExtOffUiClean, loginThroughUi } from '../../src/pages/admin-actions';
import { initSuperAdminOrgContext } from '../../src/pages/org-ui-shared';
import {
  preflightTenantMode,
  switchTenantThroughUi,
  waitForAdminInterceptResponse,
} from '../../src/pages/tenant-actions';

/**
 * 工单 #111 Cloud 网关态多租户防伪造与 101005/100002 透传闭环验证（`@cloud @cloud-tenant`）：
 * 验证多租户开启态下经网关的普通租户 `allow-header: false` 防伪造头、停用租户触发 `101005`/`401` 强退与不可复登、
 * 以及超管跨租户切入停用租户经网关透传返回 `100002` 且不断线自动复位。
 *
 * @author Ateng
 * @since 2026-12-01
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

test.describe('Cloud 网关态多租户防伪造与 101005/100002 透传闭环 @cloud @cloud-tenant', () => {
  test('校验普通租户 allow-header:false 防伪造、停用强退 101005 与超管切租户 100002 透传', async ({
    browser,
    page,
    e2eConfig,
    targetVariant,
    invariants,
    api,
    redis,
    registerCleanup,
  }) => {
    await preflightTenantMode(api, true);
    const directCtx = await playwrightRequest.newContext();
    registerCleanup(async () => directCtx.dispose());
    await assertCloudInternalShellsReady(
      directCtx,
      e2eConfig.cloudAuthUrl,
      e2eConfig.cloudSystemUrl,
    );

    const { suffix, adminApi } = await initSuperAdminOrgContext(
      page,
      e2eConfig,
      targetVariant,
      api,
    );
    registerCleanup(async () => {
      try {
        await adminApi.logout();
      } catch {
        // 清理阶段容错忽略
      }
    });

    const tenantApi = new TenantGovernanceApi(adminApi);
    const pkgName = `e2e_cl_pkg_${suffix}`;
    const tenantCode = `e2e_clt_${suffix}`;
    const tenantName = `e2e_Cloud租户_${suffix}`;
    const tenantAdminUsername = `e2e_cladm_${suffix}`;
    const tenantAdminPassword = `CloudTenant#${Date.now().toString(36).slice(-4)}Az`;

    let packageDeleted = false;
    let tenantDeleted = false;

    const packageId = await tenantApi.createTestPackage({
      packageName: pkgName,
      menuIds: BASE_TENANT_PACKAGE_MENU_IDS,
    });
    registerCleanup(async () => {
      if (!packageDeleted) {
        await tenantApi.deletePackages([packageId]);
      }
    });

    const createdTenant = await tenantApi.createTestTenant({
      tenantCode,
      tenantName,
      packageId,
      accountCount: 5,
      status: 0,
      adminUsername: tenantAdminUsername,
      adminPassword: tenantAdminPassword,
    });
    const tenantId = createdTenant.tenantId;
    registerCleanup(async () => {
      if (!tenantDeleted) {
        await tenantApi.deleteTestTenants([tenantId], [tenantCode]);
      }
    });

    // 1. 普通租户管理员登录并试图伪造 X-Tenant-Id: 0，校验网关 allow-header:false 锁定原租户且拒绝平台接口
    const tenantCtx = await playwrightRequest.newContext();
    registerCleanup(async () => tenantCtx.dispose());
    const tenantBaseClient = new SolidApiClient(tenantCtx, e2eConfig.apiBaseUrl);
    const tenantAdminLogin = await tenantBaseClient.login({
      username: tenantAdminUsername,
      password: tenantAdminPassword,
      tenantCode,
    });
    const tenantAdminApi = tenantBaseClient.withAuth(tenantAdminLogin.tokenValue, tenantId);
    const tenantAdminRbacApi = new RbacApiClient(tenantAdminApi);
    const [spoofedInfo, tenantGrantableTree] = await Promise.all([
      tenantAdminApi.withTenant('0').getAuthInfo(),
      tenantAdminRbacApi.getRoleGrantableMenuTree(),
    ]);
    assertOrdinaryTenantSpoofBlocked(spoofedInfo.tenantId, tenantId, '0');
    assertAdminProfileExtOff(spoofedInfo, 'Cloud 普通租户 /admin/auth/info');
    assertMenuTreePureKernelExtOff(
      tenantGrantableTree,
      'Cloud 普通租户 /admin/system/role/menu-tree',
    );
    await tenantAdminApi.withTenant('0').callExpectBizError('GET', '/admin/system/tenant/page', [403]);

    // 2. 超管 UI 切入该测试租户观察态，随后在独立上下文以租户管理员登录浏览器
    await page.goto('/dashboard');
    await switchTenantThroughUi(page, { tenantId, tenantName, searchKeyword: tenantCode });

    const tenantUserContext = await browser.newContext({
      baseURL: targetVariant === 'admin-web-vben' ? e2eConfig.vbenWebUrl : e2eConfig.adminWebUrl,
      viewport: { width: 1440, height: 900 },
    });
    const tenantUserPage = await tenantUserContext.newPage();
    const detachTenantUserInvariants = invariants.attachToPage(tenantUserPage);
    try {
      await loginThroughUi(tenantUserPage, targetVariant, {
        username: tenantAdminUsername,
        password: tenantAdminPassword,
        tenantCode,
      });
      await expect(tenantUserPage.getByTestId('tenant-readonly-capsule')).toBeVisible();
      const tenantProfileRespPromise = tenantUserPage.waitForResponse(
        (resp) => resp.url().includes('/admin/auth/profile') && resp.request().method() === 'GET',
      );
      await tenantUserPage.goto('/profile');
      expect((await tenantProfileRespPromise).status()).toBe(200);
      await assertProfileExtOffUiClean(tenantUserPage);

      // 3. 停用测试租户，核验经网关普通租户触发 101005/401 注销强退、Redis 令牌失效与复登 101005
      detachTenantUserInvariants();
      await tenantApi.updateTestTenantStatus(tenantId, 1);

      await waitForAdminInterceptResponse(
        tenantUserPage,
        { httpStatuses: [401], bizCodes: [401, 101005] },
        () => tenantUserPage.goto('/profile'),
      );
      await expect(tenantUserPage).toHaveURL(/\/login/);
    } finally {
      detachTenantUserInvariants();
      await tenantUserContext.close();
    }

    await tenantAdminApi.callExpectBizError('GET', '/admin/system/user/page', [401, 101005]);
    const tokenValAfterDisable = await redis.get(
      `satoken:admin:token:${tenantAdminLogin.tokenValue}`,
      false,
    );
    expect(['-5', null]).toContain(tokenValAfterDisable);

    await tenantBaseClient.callExpectBizError('POST', '/admin/auth/login', [101005], {
      data: { username: tenantAdminUsername, password: tenantAdminPassword, tenantCode },
    });

    // 4. 校验超管持失效 X-Tenant-Id 经网关透传命中 100002 且不登出自动复位平台 "0"
    await adminApi.withTenant(tenantId).callExpectBizError('GET', '/admin/auth/info', [100002]);
    await adminApi.withTenant(tenantId).callExpectBizError('GET', '/admin/system/user/page', [100002]);
    await waitForAdminInterceptResponse(page, { bizCodes: [100002] }, () => page.reload());
    await expect(page.getByTestId('tenant-observe-banner')).toHaveCount(0);
    await expect(page.getByTestId('tenant-switch-trigger')).toContainText('(0)');
    expect(page.url()).not.toContain('/login');
    const resetAdminInfo = await adminApi.getAuthInfo();
    expect(resetAdminInfo.tenantId).toBe('0');
    assertAdminProfileExtOff(resetAdminInfo, 'Cloud 超管复位 /admin/auth/info');

    // 5. 清理测试租户与测试套餐
    await tenantApi.deleteTestTenants([tenantId], [tenantCode]);
    tenantDeleted = true;
    await tenantApi.deletePackages([packageId]);
    packageDeleted = true;
  });
});
