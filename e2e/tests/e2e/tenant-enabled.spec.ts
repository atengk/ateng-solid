import { RbacApiClient } from '../../src/clients/rbac-api-client';
import {
  assertAdminProfileExtOff,
  assertMenuTreePureKernelExtOff,
} from '../../src/core/extension-off-rules';
import { expect, test } from '../../src/fixtures/test-fixtures';
import { TenantGovernanceApi } from '../../src/clients/tenant-api-client';
import { assertProfileExtOffUiClean, loginThroughUi } from '../../src/pages/admin-actions';
import {
  collectRoutePaths,
  preflightTenantMode,
  resetToPlatformThroughBanner,
  shrinkPackageMenusThroughUi,
  switchTenantThroughUi,
  verifyLoginTenantFieldVisibility,
  waitForAdminInterceptResponse,
} from '../../src/pages/tenant-actions';
import type { DbProbe } from '../../src/probes/db-probe';

/**
 * 多租户开启态全生命周期双驱动闭环校验（`@tenant @tenant-on`）：
 * 串联 `platform_only` 菜单拦截（`102006`）、租户 4 步原子初始化、`account_count` 配额超限（`102006`）、
 * 套餐 `shrink-preview` 二次确认与 `sys_role_menu`/缓存裁剪、跨租户观察态警示条与 `sys.user.initPassword`
 * 平台 `"0"` 参数兜底、租户过期/停用触发 `101005`/`401` 注销跳转与 `100002` 无登出自动复位 `"0"`，以及软删除非级联归档边界。
 *
 * @author Ateng
 * @since 2026-12-01
 */

function formatBeijingTimestamp(baseMs: number, offsetMs: number): string {
  const target = new Date(baseMs + offsetMs);
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  })
    .formatToParts(target)
    .reduce<Record<string, string>>((acc, part) => {
      if (part.type !== 'literal') {
        acc[part.type] = part.value;
      }
      return acc;
    }, {});
  const hour = parts.hour === '24' ? '00' : parts.hour;
  return `${parts.year}-${parts.month}-${parts.day} ${hour}:${parts.minute}:${parts.second}`;
}

async function verifyAtomicProvisioningInDb(
  db: DbProbe,
  params: {
    tenantId: string;
    tenantCode: string;
    packageId: string;
    accountCount: number;
    adminUsername: string;
  },
): Promise<{ rootDeptId: string; tenantAdminRoleId: string; initAdminUserId: string }> {
  const tenantRow = await db.queryOne<{
    tenant_code: string;
    package_id: string | number;
    account_count: number;
  }>('SELECT tenant_code, package_id, account_count FROM sys_tenant WHERE id = ? AND deleted = 0', [
    params.tenantId,
  ]);
  expect(tenantRow?.tenant_code).toBe(params.tenantCode);
  expect(String(tenantRow?.package_id)).toBe(params.packageId);
  expect(Number(tenantRow?.account_count)).toBe(params.accountCount);

  const rootDeptRow = await db.queryOne<{ id: string | number }>(
    'SELECT id FROM sys_dept WHERE tenant_id = ? AND parent_id = 0 AND deleted = 0',
    [params.tenantId],
  );
  expect(rootDeptRow).not.toBeNull();
  const rootDeptId = String(rootDeptRow?.id);

  const roleRow = await db.queryOne<{ id: string | number }>(
    'SELECT id FROM sys_role WHERE tenant_id = ? AND role_key = ? AND deleted = 0',
    [params.tenantId, 'tenant_admin'],
  );
  expect(roleRow).not.toBeNull();
  const tenantAdminRoleId = String(roleRow?.id);

  const initAdminRow = await db.queryOne<{ id: string | number }>(
    'SELECT id FROM sys_user WHERE tenant_id = ? AND username = ? AND deleted = 0',
    [params.tenantId, params.adminUsername],
  );
  expect(initAdminRow).not.toBeNull();
  const initAdminUserId = String(initAdminRow?.id);

  const postMenuCountRow = await db.queryOne<{ cnt: number | string }>(
    'SELECT COUNT(*) AS cnt FROM sys_role_menu WHERE tenant_id = ? AND role_id = ? AND menu_id IN (1500, 1501, 1502, 1503, 1504)',
    [params.tenantId, tenantAdminRoleId],
  );
  expect(Number(postMenuCountRow?.cnt ?? 0)).toBe(5);

  return { rootDeptId, tenantAdminRoleId, initAdminUserId };
}

async function verifySoftDeleteArchiveBoundaryInDb(
  db: DbProbe,
  params: { tenantId: string; initAdminUserId: string },
): Promise<void> {
  const deletedTenantRow = await db.queryOne<{ deleted: number | string }>(
    'SELECT deleted FROM sys_tenant WHERE id = ?',
    [params.tenantId],
  );
  expect(Number(deletedTenantRow?.deleted ?? 0)).not.toBe(0);

  const preservedDeptRow = await db.queryOne<{ cnt: number | string }>(
    'SELECT COUNT(*) AS cnt FROM sys_dept WHERE tenant_id = ? AND deleted = 0',
    [params.tenantId],
  );
  expect(Number(preservedDeptRow?.cnt ?? 0)).toBeGreaterThanOrEqual(1);

  const preservedRoleRow = await db.queryOne<{ cnt: number | string }>(
    'SELECT COUNT(*) AS cnt FROM sys_role WHERE tenant_id = ? AND deleted = 0',
    [params.tenantId],
  );
  expect(Number(preservedRoleRow?.cnt ?? 0)).toBeGreaterThanOrEqual(1);

  const preservedUserRow = await db.queryOne<{ cnt: number | string }>(
    'SELECT COUNT(*) AS cnt FROM sys_user WHERE tenant_id = ? AND id = ? AND deleted = 0',
    [params.tenantId, params.initAdminUserId],
  );
  expect(Number(preservedUserRow?.cnt ?? 0)).toBe(1);

  const preservedLoginLogRow = await db.queryOne<{ cnt: number | string }>(
    'SELECT COUNT(*) AS cnt FROM sys_login_log WHERE tenant_id = ?',
    [params.tenantId],
  );
  expect(Number(preservedLoginLogRow?.cnt ?? 0)).toBeGreaterThanOrEqual(1);
}

test.describe('多租户开启态与观察态全生命周期闭环 @tenant @tenant-on', () => {
  test('完整验证租户初始化、配额与套餐裁剪、观察态兜底、101005/100002 运行态守卫及软删边界', async ({
    browser,
    page,
    e2eConfig,
    targetVariant,
    invariants,
    api,
    db,
    redis,
    registerCleanup,
  }) => {
    if (!e2eConfig.adminPassword) {
      throw new Error(
        '未解析到超级管理员密码，请配置 E2E_ADMIN_PASSWORD 或在本地 application-local.yml 中设置 super-admin-password',
      );
    }

    await preflightTenantMode(api, true);

    const suffix = `${targetVariant === 'admin-web-vben' ? 'vb' : 'aw'}_${Date.now().toString(36)}`;
    const pkgName = `e2e_pkg_${suffix}`;
    const tenantCode = `e2e_tc_${suffix}`.slice(0, 32);
    const tenantName = `e2e_租户_${suffix}`;
    const tenantAdminUsername = `e2e_ta_${suffix}`.slice(0, 30);
    const tenantAdminPassword = 'E2eTenant@2026';
    const quotaUserUsername = `e2e_u2_${suffix}`.slice(0, 30);
    const overQuotaUsername = `e2e_u3_${suffix}`.slice(0, 30);

    let tenantDeleted = false;
    let packageDeleted = false;

    // 1. 验证开启多租户时登录页展示租户输入框，并用超管身份登录平台租户 0
    await verifyLoginTenantFieldVisibility(page, true);
    const adminLogin = await loginThroughUi(page, targetVariant, {
      username: e2eConfig.adminUsername,
      password: e2eConfig.adminPassword,
      tenantCode: '000000',
    });
    expect(adminLogin.tenantId).toBe('0');

    const adminApi = api.withAuth(adminLogin.tokenValue, '0');
    const tenantApi = new TenantGovernanceApi(adminApi);
    registerCleanup(async () => {
      try {
        await adminApi.logout();
      } catch (err) {
        console.warn('[e2e cleanup] 超管测试会话登出忽略:', err instanceof Error ? err.message : err);
      }
    });

    await expect(page.getByTestId('tenant-switch-trigger')).toBeVisible();
    await expect(page.getByTestId('tenant-observe-banner')).toHaveCount(0);

    // 2. 验证租户套餐禁止勾选 platform_only 菜单（102006），随后创建合规测试套餐
    await adminApi.callExpectBizError('POST', '/admin/system/tenant-package', [102006], {
      data: {
        packageName: `e2e_bad_pkg_${suffix}`,
        menuCheckStrictly: true,
        status: 0,
        menuIds: ['1000', '1300'],
      },
    });

    const basePackageMenus = [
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
      '1502',
      '1503',
      '1504',
      '2000',
      '2200',
      '2201',
      '4000',
      '4100',
      '4101',
      '4300',
      '4301',
    ];
    const packageId = await tenantApi.createTestPackage({
      packageName: pkgName,
      menuCheckStrictly: true,
      status: 0,
      menuIds: basePackageMenus,
    });
    registerCleanup(async () => {
      if (!packageDeleted) {
        await tenantApi.deletePackages([packageId]);
      }
    });

    // 3. 创建配额为 2 的测试租户，通过 DB 只读探针核验 4 步原子初始化
    const createdTenant = await tenantApi.createTestTenant({
      tenantCode,
      tenantName,
      packageId,
      accountCount: 2,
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

    const { rootDeptId, tenantAdminRoleId, initAdminUserId } = await verifyAtomicProvisioningInDb(
      db,
      {
        tenantId,
        tenantCode,
        packageId,
        accountCount: 2,
        adminUsername: tenantAdminUsername,
      },
    );

    // 4. 校验子租户未覆盖 sys.user.initPassword 时自动兜底读取平台租户 0 参数，并验证 account_count=2 配额超限拦截 (102006)
    const tenantConfigCountRow = await db.queryOne<{ cnt: number | string }>(
      'SELECT COUNT(*) AS cnt FROM sys_config WHERE tenant_id = ? AND config_key = ? AND deleted = 0',
      [tenantId, 'sys.user.initPassword'],
    );
    expect(Number(tenantConfigCountRow?.cnt ?? 0)).toBe(0);

    const platformInitPwd = await adminApi.getConfigByKey('sys.user.initPassword');
    const tenantFallbackInitPwd = await adminApi
      .withTenant(tenantId)
      .getConfigByKey('sys.user.initPassword');
    expect(platformInitPwd).toBeTruthy();
    expect(tenantFallbackInitPwd).toBe(platformInitPwd);

    const genderOptions = await adminApi.getActiveDictDataByType('sys_user_gender');
    const selectedGender = genderOptions[0]?.dictValue ?? '0';

    const tenantAdminLogin = await api.login({
      username: tenantAdminUsername,
      password: tenantAdminPassword,
      tenantCode,
    });
    const tenantAdminApi = api.withAuth(tenantAdminLogin.tokenValue, tenantId);
    const tenantAdminRbacApi = new RbacApiClient(tenantAdminApi);
    const [infoBeforeShrink, grantableBeforeShrink] = await Promise.all([
      tenantAdminApi.getAuthInfo(),
      tenantAdminRbacApi.getRoleGrantableMenuTree(),
    ]);
    expect(infoBeforeShrink.permissions).toContain('system:post:list');
    assertAdminProfileExtOff(infoBeforeShrink, '租户管理员套餐缩减前 /admin/auth/info');
    assertMenuTreePureKernelExtOff(
      grantableBeforeShrink,
      '租户管理员套餐缩减前 /admin/system/role/menu-tree',
    );

    const permCacheKeysBefore = await redis.scanKeys(`satoken:permissions:*${tenantId}*`);
    expect(permCacheKeysBefore.length).toBeGreaterThan(0);

    await adminApi.withTenant(tenantId).createTestUser({
      username: quotaUserUsername,
      nickname: `配额成员_${suffix}`,
      password: tenantAdminPassword,
      deptId: rootDeptId,
      roleIds: [tenantAdminRoleId],
      gender: selectedGender,
    });

    await adminApi.withTenant(tenantId).callExpectBizError('POST', '/admin/system/user', [102006], {
      data: {
        username: overQuotaUsername,
        nickname: `超额成员_${suffix}`,
        deptId: rootDeptId,
        roleIds: [tenantAdminRoleId],
        postIds: [],
        gender: selectedGender,
        status: 0,
      },
    });

    // 5. 在真实 UI 操作套餐缩减（移除 1500 岗位管理），核验 shrink-preview 弹窗确认后 DB sys_role_menu 裁剪与权限缓存清理
    await shrinkPackageMenusThroughUi(page, targetVariant, {
      packageId,
      packageName: pkgName,
      uncheckMenuId: '1500',
      uncheckMenuTitle: '岗位管理',
      expectedTenantName: tenantName,
    });

    const postMenuCountAfterRow = await db.queryOne<{ cnt: number | string }>(
      'SELECT COUNT(*) AS cnt FROM sys_role_menu WHERE tenant_id = ? AND menu_id IN (1500, 1501, 1502, 1503, 1504)',
      [tenantId],
    );
    expect(Number(postMenuCountAfterRow?.cnt ?? 0)).toBe(0);

    const permCacheKeysAfterShrink = await redis.scanKeys(`satoken:permissions:*${tenantId}*`);
    expect(permCacheKeysAfterShrink).toHaveLength(0);

    const [infoAfterShrink, grantableAfterShrink] = await Promise.all([
      tenantAdminApi.getAuthInfo(),
      tenantAdminRbacApi.getRoleGrantableMenuTree(),
    ]);
    expect(infoAfterShrink.permissions).not.toContain('system:post:list');
    assertAdminProfileExtOff(infoAfterShrink, '租户管理员套餐缩减后 /admin/auth/info');
    assertMenuTreePureKernelExtOff(
      grantableAfterShrink,
      '租户管理员套餐缩减后 /admin/system/role/menu-tree',
    );
    await tenantAdminApi.logout();

    // 6. 验证超管 UI 切入测试租户进入跨租户观察态：警示条、平台专属菜单隐藏、观察态下读参数兜底与一键切回平台 0
    await page.goto('/dashboard');
    const observedRoutes = await switchTenantThroughUi(page, {
      tenantId,
      tenantName,
      searchKeyword: tenantCode,
    });
    const observedPaths = collectRoutePaths(observedRoutes);
    expect(observedPaths).not.toContain('/system/tenant');
    expect(observedPaths).not.toContain('/system/tenant-package');
    expect(observedPaths).not.toContain('/system/menu');
    expect(observedPaths).not.toContain('/system/dict');

    const observedInitPwd = await adminApi
      .withTenant(tenantId)
      .getConfigByKey('sys.user.initPassword');
    expect(observedInitPwd).toBe(platformInitPwd);

    const restoredRoutes = await resetToPlatformThroughBanner(page);
    const restoredPaths = collectRoutePaths(restoredRoutes);
    expect(restoredPaths).toContain('/system/tenant');
    expect(restoredPaths).toContain('/system/tenant-package');

    await switchTenantThroughUi(page, {
      tenantId,
      tenantName,
      searchKeyword: tenantCode,
    });

    // 7. 打开纯净浏览器上下文：先验证自然过期触发 101005 强退，再验证管理员停用租户踢下线（401/101005）与超管 100002 无登出复位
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

      const serverClockMs = await api.getServerClockMs();
      await tenantApi.updateTestTenant({
        id: tenantId,
        tenantCode,
        tenantName,
        packageId,
        accountCount: 2,
        expireTime: formatBeijingTimestamp(serverClockMs, 6_000),
        status: 0,
      });

      await tenantUserPage.waitForTimeout(7_500);
      await waitForAdminInterceptResponse(
        tenantUserPage,
        { bizCodes: [101005] },
        () => tenantUserPage.goto('/profile'),
      );
      await expect(tenantUserPage).toHaveURL(/\/login/);

      // 恢复有效期后以第 2 名活跃用户登录，再执行租户停用验证运行期强制踢出（401）与拦截跳转
      await tenantApi.updateTestTenant({
        id: tenantId,
        tenantCode,
        tenantName,
        packageId,
        accountCount: 2,
        expireTime: null,
        status: 0,
      });
      await loginThroughUi(tenantUserPage, targetVariant, {
        username: quotaUserUsername,
        password: tenantAdminPassword,
        tenantCode,
      });
      await expect(tenantUserPage.getByTestId('tenant-readonly-capsule')).toBeVisible();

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

    await api.callExpectBizError('POST', '/admin/auth/login', [101005], {
      data: {
        username: tenantAdminUsername,
        password: tenantAdminPassword,
        tenantCode,
      },
    });

    await waitForAdminInterceptResponse(page, { bizCodes: [100002] }, () => page.reload());
    await expect(page.getByTestId('tenant-observe-banner')).toHaveCount(0);
    await expect(page.getByTestId('tenant-switch-trigger')).toBeVisible();
    await expect(page.getByTestId('tenant-switch-trigger')).toContainText('(0)');
    expect(page.url()).not.toContain('/login');

    // 8. 软删除测试租户，核验 sys_tenant 逻辑删除且业务子表与审计日志保留不级联归档边界，同时可释放删除测试套餐
    await tenantApi.deleteTestTenants([tenantId], [tenantCode]);
    tenantDeleted = true;

    await verifySoftDeleteArchiveBoundaryInDb(db, { tenantId, initAdminUserId });

    await tenantApi.deletePackages([packageId]);
    packageDeleted = true;
  });
});
