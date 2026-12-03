import { expect, type Page } from '@playwright/test';
import type {
  AdminProfileResponse,
  ResultEnvelope,
  RouteMenuResponse,
  SolidApiClient,
} from '../clients/api-client';
import type { TenantPackageShrinkPreviewResponse } from '../clients/tenant-api-client';
import {
  assertAdminProfileExtOff,
  assertLoginConfigExtOff,
  assertMenuTreePureKernelExtOff,
} from '../core/extension-off-rules';
import {
  assertLoginExtOffUiClean,
  assertWorkspaceHeaderExtOffUiClean,
  filterPageByPlaceholder,
  navigateMenuOrUrl,
  waitForLoginConfigResponse,
  type AdminWebVariant,
} from './admin-actions';

/**
 * 双轨管理端多租户交互适配器：封装登录页租户显隐、顶栏切换、观察态警示条与套餐缩减预览裁剪 UI 动作。
 *
 * @author Ateng
 * @since 2026-12-01
 */

export const SIDEBAR_CONTAINER_SELECTOR = 'aside, nav[aria-label="主导航"], [role="menu"]';

/**
 * 递归收集动态路由树中所有非空路径字符串，用于鉴权与菜单裁剪断言。
 *
 * @param routes 动态路由树节点列表
 * @return 扁平化路由 `path` 数组
 */
export function collectRoutePaths(routes: RouteMenuResponse[]): string[] {
  const paths: string[] = [];
  const walk = (nodes: RouteMenuResponse[]) => {
    for (const node of nodes) {
      if (node.path) {
        paths.push(node.path);
      }
      if (Array.isArray(node.children) && node.children.length > 0) {
        walk(node.children);
      }
    }
  };
  walk(routes);
  return paths;
}

/**
 * 执行租户前置开关状态检查，确保后端当前 `tenantEnabled` 状态与当前用例分层一致。
 *
 * @param api             认证前/已认证 {@link SolidApiClient}
 * @param expectedEnabled 当前测试分层期望的 `tenantEnabled` 开关状态
 */
export async function preflightTenantMode(
  api: SolidApiClient,
  expectedEnabled: boolean,
): Promise<void> {
  const [preflight, loginConfig] = await Promise.all([api.getAuthCaptcha(), api.getLoginConfig()]);
  if (preflight.tenantEnabled !== expectedEnabled) {
    throw new Error(
      `当前后端多租户开关 (tenantEnabled=${String(preflight.tenantEnabled)}) 与用例要求 (${String(expectedEnabled)}) 不一致，请通过 SOLID_TENANT_ENABLED=${String(expectedEnabled)} 启动后端`,
    );
  }
  assertLoginConfigExtOff(loginConfig, {
    expectedTenantEnabled: expectedEnabled,
    captchaProbe: preflight,
  });
}

/**
 * 注册监听器以等待后端 `/admin/` 接口返回预期 HTTP 状态码或业务状态码（用于 `101005` / `100002` / `401` 拦截验证）。
 *
 * @param page       Playwright 页面实例
 * @param matcher    预期 HTTP 状态码集合或业务 `Result<T>.code` 集合
 * @param triggerNav 在监听器挂载后触发页面请求或跳转的异步动作
 */
export async function waitForAdminInterceptResponse(
  page: Page,
  matcher: { httpStatuses?: number[]; bizCodes?: number[] },
  triggerNav: () => Promise<unknown>,
): Promise<void> {
  const respPromise = page.waitForResponse(async (resp) => {
    if (!resp.url().includes('/admin/')) {
      return false;
    }
    if (matcher.httpStatuses?.includes(resp.status())) {
      return true;
    }
    if (matcher.bizCodes && matcher.bizCodes.length > 0 && resp.status() === 200) {
      const body = (await resp.json().catch(() => null)) as { code?: number } | null;
      return body?.code !== undefined && matcher.bizCodes.includes(body.code);
    }
    return false;
  });
  await triggerNav();
  await respPromise;
}

async function waitForTenantContextReload(
  page: Page,
  triggerAction: () => Promise<void>,
): Promise<RouteMenuResponse[]> {
  const infoRespPromise = page.waitForResponse(
    (resp) => resp.url().includes('/admin/auth/info') && resp.request().method() === 'GET',
  );
  const routesRespPromise = page.waitForResponse(
    (resp) => resp.url().includes('/admin/auth/routes') && resp.request().method() === 'GET',
  );

  await triggerAction();

  const [infoResp, routesResp] = await Promise.all([infoRespPromise, routesRespPromise]);
  expect(infoResp.status()).toBe(200);
  const infoEnvelope = (await infoResp.json()) as ResultEnvelope<AdminProfileResponse>;
  expect(infoEnvelope.code).toBe(200);
  assertAdminProfileExtOff(infoEnvelope.data, '租户上下文切换 /admin/auth/info');

  expect(routesResp.status()).toBe(200);
  const routesEnvelope = (await routesResp.json()) as ResultEnvelope<RouteMenuResponse[]>;
  expect(routesEnvelope.code).toBe(200);
  expect(Array.isArray(routesEnvelope.data), '切换租户后 /admin/auth/routes 不得为 null').toBe(true);
  assertMenuTreePureKernelExtOff(routesEnvelope.data, '租户上下文切换 /admin/auth/routes');
  return routesEnvelope.data;
}

/**
 * 访问 `/login` 并验证前端依据 `/admin/auth/login-config` 的 `tenantEnabled` 开关正确显隐租户编码输入框，同时校验无登录页扩展插槽。
 *
 * @param page                  Playwright 页面实例
 * @param expectedTenantEnabled 预期 `tenantEnabled` 状态
 */
export async function verifyLoginTenantFieldVisibility(
  page: Page,
  expectedTenantEnabled: boolean,
): Promise<void> {
  await waitForLoginConfigResponse(page, () => page.goto('/login'), { expectedTenantEnabled });
  await assertLoginExtOffUiClean(page);

  const tenantInput = page.getByTestId('login-tenant-input');
  if (expectedTenantEnabled) {
    await expect(tenantInput).toBeVisible();
  } else {
    await expect(tenantInput).toHaveCount(0);
  }
}

/**
 * 校验单租户关闭态下顶栏不渲染租户切换器/只读胶囊/观察态条，且双端真实侧栏均不展示租户管理与租户套餐菜单。
 *
 * @param page Playwright 页面实例
 */
export async function assertSingleTenantUiHidden(page: Page): Promise<void> {
  await expect(page.getByTestId('tenant-switch-trigger')).toHaveCount(0);
  await expect(page.getByTestId('tenant-readonly-capsule')).toHaveCount(0);
  await expect(page.getByTestId('tenant-observe-banner')).toHaveCount(0);
  const sidebar = page.locator(SIDEBAR_CONTAINER_SELECTOR);
  await expect(sidebar.getByText('租户管理', { exact: true })).toHaveCount(0);
  await expect(sidebar.getByText('租户套餐', { exact: true })).toHaveCount(0);
}

/**
 * 通过顶栏租户切换器切换到目标租户，等待 `/admin/auth/info` 与 `/admin/auth/routes` 重建并验证跨租户观察态警示条与平台专属菜单隔离。
 *
 * @param page         Playwright 页面实例
 * @param targetTenant 目标切换租户信息及可选搜索关键词
 * @return 切换后重载返回的动态路由集合
 */
export async function switchTenantThroughUi(
  page: Page,
  targetTenant: { tenantId: string; tenantName: string; searchKeyword?: string },
): Promise<RouteMenuResponse[]> {
  const trigger = page.getByTestId('tenant-switch-trigger');
  await expect(trigger).toBeVisible();
  await trigger.click();

  if (targetTenant.searchKeyword) {
    const searchInput = page.getByPlaceholder('搜索租户名称或编码').first();
    if (await searchInput.isVisible().catch(() => false)) {
      await searchInput.fill(targetTenant.searchKeyword);
    }
  }

  const routes = await waitForTenantContextReload(page, async () => {
    const optionBtn = page.getByTestId(`tenant-option-${targetTenant.tenantId}`);
    await expect(optionBtn).toBeVisible();
    await optionBtn.click();
  });

  const banner = page.getByTestId('tenant-observe-banner');
  await expect(banner).toBeVisible();
  await expect(banner).toContainText(targetTenant.tenantName);
  await expect(banner).toContainText(`X-Tenant-Id: ${targetTenant.tenantId}`);

  const sidebar = page.locator(SIDEBAR_CONTAINER_SELECTOR);
  await expect(sidebar.getByText('租户管理', { exact: true })).toHaveCount(0);
  await expect(sidebar.getByText('租户套餐', { exact: true })).toHaveCount(0);
  await expect(sidebar.getByText('菜单管理', { exact: true })).toHaveCount(0);
  await expect(sidebar.getByText('数据字典', { exact: true })).toHaveCount(0);
  await assertWorkspaceHeaderExtOffUiClean(page);

  return routes;
}

/**
 * 点击观察态警示条一键切回平台默认租户 `0`，校验警示条消失并返回重建后的平台路由树。
 *
 * @param page Playwright 页面实例
 * @return 切回平台租户 `0` 后重载返回的动态路由集合
 */
export async function resetToPlatformThroughBanner(page: Page): Promise<RouteMenuResponse[]> {
  const resetBtn = page.getByTestId('tenant-observe-reset-btn');
  await expect(resetBtn).toBeVisible();

  const routes = await waitForTenantContextReload(page, () => resetBtn.click());
  await expect(page.getByTestId('tenant-observe-banner')).toHaveCount(0);
  await assertWorkspaceHeaderExtOffUiClean(page);
  return routes;
}

/**
 * 在 `/system/tenant-package` 页面通过界面取消勾选指定菜单触发 `shrink-preview` 二次确认弹窗并确认缩减裁剪。
 *
 * @param page    Playwright 页面实例
 * @param variant 目标前端路线（`admin-web` 或 `admin-web-vben`）
 * @param params  待操作套餐与待裁剪菜单断言信息
 */
export async function shrinkPackageMenusThroughUi(
  page: Page,
  variant: AdminWebVariant,
  params: {
    packageId: string;
    packageName: string;
    uncheckMenuId: string;
    uncheckMenuTitle: string;
    expectedTenantName: string;
  },
): Promise<void> {
  const pageListPromise = page.waitForResponse(
    (resp) =>
      resp.url().includes('/admin/system/tenant-package/page') && resp.request().method() === 'GET',
  );
  await navigateMenuOrUrl(page, '租户套餐', '/system/tenant-package');
  expect((await pageListPromise).status()).toBe(200);

  await filterPageByPlaceholder<{ records: Array<{ id: string }> }>(
    page,
    '请输入套餐名称',
    params.packageName,
    '/admin/system/tenant-package/page',
  );

  const editBtn = page.locator(`[data-testid="pkg-edit-btn-${params.packageId}"]:visible`).first();
  await expect(editBtn).toBeVisible();

  const detailPromise = page.waitForResponse(
    (resp) =>
      resp.url().includes(`/admin/system/tenant-package/${params.packageId}`) &&
      resp.request().method() === 'GET',
  );
  const menuTreePromise = page.waitForResponse(
    (resp) => resp.url().includes('/admin/system/menu/tree') && resp.request().method() === 'GET',
  );
  await editBtn.click();
  expect((await detailPromise).status()).toBe(200);
  expect((await menuTreePromise).status()).toBe(200);

  const nodeLabel = page.getByTestId(`pkg-menu-node-${params.uncheckMenuId}`);
  await expect(nodeLabel).toBeVisible();
  const checkbox =
    variant === 'admin-web-vben'
      ? page
          .locator('.ant-tree-treenode')
          .filter({ has: nodeLabel })
          .locator('.ant-tree-checkbox')
          .first()
      : page
          .locator('.el-tree-node__content')
          .filter({ has: nodeLabel })
          .locator('.el-checkbox')
          .first();
  await expect(checkbox).toBeVisible();
  await checkbox.click();

  const shrinkPreviewPromise = page.waitForResponse(
    (resp) =>
      resp.url().includes('/admin/system/tenant-package/shrink-preview') &&
      resp.request().method() === 'POST',
  );
  await page.getByRole('button', { name: '保存套餐' }).last().click();

  const previewResp = await shrinkPreviewPromise;
  expect(previewResp.status()).toBe(200);
  const previewEnvelope =
    (await previewResp.json()) as ResultEnvelope<TenantPackageShrinkPreviewResponse>;
  expect(previewEnvelope.code).toBe(200);
  expect(previewEnvelope.data.removedMenuTitles).toContain(params.uncheckMenuTitle);
  expect(previewEnvelope.data.affectedTenantCount).toBeGreaterThanOrEqual(1);

  const confirmDialog = page.getByTestId(
    variant === 'admin-web-vben' ? 'pkg-shrink-confirm-modal' : 'pkg-shrink-confirm-dialog',
  );
  await expect(confirmDialog).toBeVisible();
  await expect(confirmDialog).toContainText(params.uncheckMenuTitle);
  await expect(confirmDialog).toContainText(params.expectedTenantName);

  const updatePromise = page.waitForResponse(
    (resp) =>
      resp.url().endsWith('/admin/system/tenant-package') && resp.request().method() === 'PUT',
  );
  await page.getByRole('button', { name: '确认缩减并裁剪权限' }).last().click();

  const updateResp = await updatePromise;
  expect(updateResp.status()).toBe(200);
  const updateEnvelope = (await updateResp.json()) as ResultEnvelope<unknown>;
  expect(updateEnvelope.code, `套餐裁剪更新失败: ${updateEnvelope.msg}`).toBe(200);
}
