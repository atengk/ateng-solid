import {
  assertAdminProfileExtOff,
  assertMenuTreePureKernelExtOff,
} from '../../src/core/extension-off-rules';
import { expect, test } from '../../src/fixtures/test-fixtures';
import { loginThroughUi } from '../../src/pages/admin-actions';
import {
  assertSingleTenantUiHidden,
  collectRoutePaths,
  preflightTenantMode,
  verifyLoginTenantFieldVisibility,
} from '../../src/pages/tenant-actions';

/**
 * 多租户关闭态（`tenantEnabled = false`）双管理端端到端校验（`@tenant @tenant-off`）：
 * 校验登录页隐藏租户编码框、顶栏隐藏切换器/只读胶囊与租户菜单、直连页面拒绝访问、
 * 以及后端拒绝租户管理接口（`403`）与非法非 `"0"` `X-Tenant-Id` 会话/头部拦截（`100002`）。
 *
 * @author Ateng
 * @since 2026-12-01
 */

test.describe('多租户关闭态端到端闭环 @tenant @tenant-off', () => {
  test('登录页与工作台隐藏多租户入口且后端拦截非 0 租户视角请求', async ({
    page,
    e2eConfig,
    targetVariant,
    api,
    registerCleanup,
  }) => {
    if (!e2eConfig.adminPassword) {
      throw new Error(
        '未解析到超级管理员密码，请配置 E2E_ADMIN_PASSWORD 或在本地 application-local.yml 中设置 super-admin-password',
      );
    }

    await preflightTenantMode(api, false);

    // 1. 登录页依据 /admin/auth/login-config 返回 tenantEnabled=false 隐藏租户编码输入框
    await verifyLoginTenantFieldVisibility(page, false);

    // 2. 超管正常登录并核验顶栏无切换器、侧栏与动态路由无租户治理及扩展菜单
    const adminLogin = await loginThroughUi(page, targetVariant, {
      username: e2eConfig.adminUsername,
      password: e2eConfig.adminPassword,
    });
    expect(adminLogin.tenantId).toBe('0');

    const adminApi = api.withAuth(adminLogin.tokenValue, '0');
    registerCleanup(async () => {
      try {
        await adminApi.logout();
      } catch (err) {
        console.warn('[e2e cleanup] 超管测试会话登出忽略:', err instanceof Error ? err.message : err);
      }
    });

    await assertSingleTenantUiHidden(page);

    const routes = await adminApi.getAuthRoutes();
    assertMenuTreePureKernelExtOff(routes, `${targetVariant} 单租户 /admin/auth/routes`);
    const routePaths = collectRoutePaths(routes);
    expect(routePaths).not.toContain('/system/tenant');
    expect(routePaths).not.toContain('/system/tenant-package');

    // 直接访问租户治理地址应被前端路由守卫安全拦截（不得渲染页面内容）
    await page.goto('/system/tenant');
    await expect(page.getByTestId('sys-tenant-page')).toHaveCount(0);

    // 3. 后端在关闭多租户态下拦截平台租户/套餐管理接口（403）与非 "0" 租户头切换（100002）
    await adminApi.callExpectBizError('GET', '/admin/system/tenant/page', [403]);
    await adminApi.callExpectBizError('GET', '/admin/system/tenant/options', [403]);
    await adminApi.callExpectBizError('GET', '/admin/system/tenant-package/page', [403]);

    await adminApi.withTenant('999999').callExpectBizError('GET', '/admin/auth/info', [100002]);

    // 伪造头部被拦截后，超管自身平台租户 "0" 会话保持有效，且 enabledExtensions 保持空集
    const recoveredInfo = await adminApi.getAuthInfo();
    expect(recoveredInfo.tenantId).toBe('0');
    expect(recoveredInfo.tenantEnabled).toBe(false);
    assertAdminProfileExtOff(recoveredInfo, `${targetVariant} 单租户 /admin/auth/info`);

    // 关闭态下即使显式携带非 "0" tenantCode/X-Tenant-Id 登录，服务端也必须强制归并至默认租户 "0"
    const forcedSingleLogin = await api.login({
      username: e2eConfig.adminUsername,
      password: e2eConfig.adminPassword,
      tenantCode: '999999',
      headers: { 'X-Tenant-Id': '999999' },
    });
    expect(forcedSingleLogin.tenantId).toBe('0');
    await api.withAuth(forcedSingleLogin.tokenValue, '0').logout();
  });
});
