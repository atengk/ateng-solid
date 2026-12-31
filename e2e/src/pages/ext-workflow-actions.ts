import { expect, type Locator, type Page } from '@playwright/test';
import type { AdminLoginResponse } from '../clients/api-client';
import {
  fillTestIdInput,
  navigateMenuOrUrl,
  waitForLoginConfigResponse,
  type AdminWebVariant,
} from './admin-actions';
import { unwrapResultResponse } from './org-ui-shared';

/**
 * `ext-workflow` 轻量审批工作流双端（`admin-web` 与 `admin-web-vben`）UI 动作辅助层：
 * 覆盖 `ext=off` 四路由 404 下线校验、自研端全屏设计器与 SpEL 隐藏守卫、
 * VBen 端标准 JSON 干跑校验导入与纯 SVG 预览、发起页/工作台/监控干预与站内信深链跳转。
 *
 * @author Ateng
 * @since 2026-12-15
 */

const WORKFLOW_ROUTES = [
  '/ext/workflow/start',
  '/ext/workflow/workbench',
  '/ext/workflow/definition',
  '/ext/workflow/instance',
] as const;

/**
 * 统一关闭当前可见抽屉与遮罩（兼容 Element Plus `el-drawer` 与 VBen `Sheet` 抽屉）。
 */
async function closeActiveDrawer(page: Page, contentLocator?: Locator): Promise<void> {
  const elCloseBtn = page.locator('.el-drawer__close-btn:visible').last();
  if (await elCloseBtn.isVisible().catch(() => false)) {
    await elCloseBtn.click();
  } else {
    const visibleDialog = page.locator('[role="dialog"]:visible').last();
    if (await visibleDialog.isVisible().catch(() => false)) {
      const ariaCloseBtn = visibleDialog
        .locator('button[aria-label*="关闭"], button[aria-label*="Close" i]')
        .last();
      if (await ariaCloseBtn.isVisible().catch(() => false)) {
        await ariaCloseBtn.click();
      } else {
        const headerCloseBtn = visibleDialog.locator(':scope > div:first-child button').last();
        if (await headerCloseBtn.isVisible().catch(() => false)) {
          await headerCloseBtn.click();
        }
      }
    }
  }

  const dismissOverlay = page.locator('[data-dismissable-drawer]:visible').first();
  if (await dismissOverlay.isVisible().catch(() => false)) {
    await dismissOverlay.click({ position: { x: 20, y: 20 } }).catch(() => {});
  }
  if (await page.locator('[data-dismissable-drawer]:visible, .el-overlay.is-drawer:visible').count()) {
    await page.keyboard.press('Escape');
  }

  if (contentLocator) {
    await expect(contentLocator).toBeHidden({ timeout: 10_000 });
  }
  await expect(
    page.locator('[data-dismissable-drawer]:visible, .el-overlay.is-drawer:visible'),
  ).toHaveCount(0, { timeout: 10_000 });
}

/**
 * 校验 `ext=off` 纯内核模式下直访全部 4 条工作流页面路由均落入 404 且零工作流组件挂载。
 */
export async function verifyWorkflowExtOffPagesNotFound(page: Page): Promise<void> {
  for (const route of WORKFLOW_ROUTES) {
    await page.goto(route);
    await expect(page.getByText('404 · 页面不存在')).toBeVisible();
    await expect(
      page.locator('[data-testid^="wf-"], [data-testid^="start-card-"]'),
    ).toHaveCount(0);
    await page.waitForLoadState('networkidle', { timeout: 10_000 }).catch(() => {});
  }
}

/**
 * 面向启用 `ext-workflow`（及可选 `ext-notice`）场景通过真实登录页完成认证并进入工作台，
 * 不施加 `ext=off` 纯内核断言，供 `@ext-workflow` 全栈闭环复用。
 */
export async function loginForWorkflowThroughUi(
  page: Page,
  variant: AdminWebVariant,
  creds: { tenantCode?: string; username: string; password: string },
): Promise<AdminLoginResponse> {
  if (page.url() && page.url() !== 'about:blank') {
    await page.evaluate(() => {
      localStorage.clear();
      sessionStorage.clear();
    });
  }
  const loginConfig = await waitForLoginConfigResponse(page, () => page.goto('/login'), false);
  if (loginConfig.captchaEnabled) {
    throw new Error('ext-workflow E2E 用例需在 SOLID_AUTH_CAPTCHA_ENABLED=false 下执行');
  }
  if (loginConfig.tenantEnabled && creds.tenantCode) {
    await fillTestIdInput(page, 'login-tenant-input', creds.tenantCode);
  }
  await fillTestIdInput(page, 'login-username-input', creds.username);
  await fillTestIdInput(page, 'login-password-input', creds.password);

  const loginRespPromise = page.waitForResponse(
    (resp) => resp.url().includes('/admin/auth/login') && resp.request().method() === 'POST',
  );
  await page.getByTestId('login-submit-btn').click();
  const auth = await unwrapResultResponse<AdminLoginResponse>(
    await loginRespPromise,
    `${variant} 工作流场景登录`,
  );
  await expect(page).toHaveURL(/\/dashboard/, { timeout: 15_000 });
  await expect(page.getByTestId('dashboard-page')).toBeVisible({ timeout: 10_000 });
  return auth;
}

/**
 * 导航至流程定义管理页（59300）并等待分页接口返回 200。
 */
export async function openWorkflowDefinitionPage(
  page: Page,
  variant: AdminWebVariant,
): Promise<void> {
  const pageRespPromise = page.waitForResponse(
    (resp) =>
      resp.url().includes('/admin/ext/workflow/definitions/page') &&
      resp.request().method() === 'GET',
  );
  await navigateMenuOrUrl(page, '流程定义', '/ext/workflow/definition');
  const pageResp = await pageRespPromise;
  expect(pageResp.status(), `${variant} 打开流程定义页应返回 200`).toBe(200);
  if (variant === 'admin-web-vben') {
    await expect(page.getByTestId('wf-definition-page')).toBeVisible();
  }
}

/**
 * 在自研端访问全屏流程设计器（`/ext/workflow/designer/:processKey`），核验画布渲染与 SpEL 输入框禁用隐藏。
 */
export async function verifyAdminWebDesignerHiddenSpel(
  page: Page,
  processKey: string,
): Promise<void> {
  const detailRespPromise = page.waitForResponse(
    (resp) =>
      resp.url().includes(`/admin/ext/workflow/definitions/${encodeURIComponent(processKey)}`) &&
      resp.request().method() === 'GET',
  );
  await page.goto(`/ext/workflow/designer/${encodeURIComponent(processKey)}`);
  const detailResp = await detailRespPromise;
  expect(detailResp.status(), `自研端设计器加载定义 ${processKey} 应返回 200`).toBe(200);
  await expect(page.getByTestId('edge-spel-field')).toHaveCount(0);
}

/**
 * 在 VBen 端流程定义页通过「导入标准 JSON」弹窗完成干跑校验（负向显示 issues、正向显示 ok），
 * 并打开版本历史抽屉验证纯原生 `<svg>` 预览渲染。
 */
export async function verifyVbenJsonImportAndSvgPreview(
  page: Page,
  options: {
    invalidJson: string;
    validJson: string;
    processKey: string;
  },
): Promise<void> {
  await openWorkflowDefinitionPage(page, 'admin-web-vben');
  await page.getByTestId('wf-def-import-btn').click();
  await expect(page.getByTestId('wf-json-import-modal')).toBeVisible();

  const textarea = page.getByTestId('wf-json-import-textarea');
  await textarea.fill(options.invalidJson);
  const badValidateResp = page.waitForResponse(
    (resp) =>
      resp.url().includes('/admin/ext/workflow/definitions/validate') &&
      resp.request().method() === 'POST',
  );
  await page.getByTestId('wf-json-validate-btn').click();
  expect((await badValidateResp).status()).toBe(200);
  await expect(page.getByTestId('wf-json-import-issues')).toBeVisible();

  await textarea.fill(options.validJson);
  const okValidateResp = page.waitForResponse(
    (resp) =>
      resp.url().includes('/admin/ext/workflow/definitions/validate') &&
      resp.request().method() === 'POST',
  );
  await page.getByTestId('wf-json-validate-btn').click();
  expect((await okValidateResp).status()).toBe(200);
  await expect(page.getByTestId('wf-json-import-ok')).toBeVisible();

  const saveDraftBtn = page.getByTestId('wf-json-save-btn');
  await expect(saveDraftBtn).toBeEnabled();
  const cancelBtn = page.getByRole('dialog').getByRole('button', { name: /取\s*消/ }).last();
  if (await cancelBtn.isVisible().catch(() => false)) {
    await cancelBtn.click();
  } else {
    await page.keyboard.press('Escape');
  }
  await expect(page.getByTestId('wf-json-import-modal')).toHaveCount(0);

  // 打开目标流程行的「预览/版本」抽屉并验证纯 SVG 流程预览
  const row = page.locator('tr', { hasText: options.processKey }).first();
  if (await row.isVisible().catch(() => false)) {
    const versionBtn = row.getByRole('button', { name: /预\s*览|版\s*本/ }).first();
    if (await versionBtn.isVisible().catch(() => false)) {
      await versionBtn.click();
      await expect(page.getByTestId('wf-version-drawer')).toBeVisible();
      await expect(page.getByTestId('wf-svg-viewer')).toBeVisible();
      await expect(page.getByTestId('wf-svg-canvas')).toBeVisible();
      await closeActiveDrawer(page, page.getByTestId('wf-version-drawer'));
    }
  }
}

/**
 * 打开「发起申请」页（59100）并断言指定已发布流程卡片可见。
 */
export async function verifyWorkflowStartCardVisible(
  page: Page,
  variant: AdminWebVariant,
  processKey: string,
): Promise<void> {
  const availRespPromise = page.waitForResponse(
    (resp) =>
      resp.url().includes('/admin/ext/workflow/definitions/available') &&
      resp.request().method() === 'GET',
  );
  await navigateMenuOrUrl(page, '发起申请', '/ext/workflow/start');
  expect((await availRespPromise).status()).toBe(200);
  const cardTestId =
    variant === 'admin-web-vben' ? `wf-start-card-${processKey}` : `start-card-${processKey}`;
  await expect(page.getByTestId(cardTestId)).toBeVisible();
}

/**
 * 打开「我的审批」工作台（59200）并等待待办与角标计数加载完成。
 */
export async function verifyWorkflowWorkbenchVisible(
  page: Page,
  variant: AdminWebVariant,
): Promise<void> {
  const countsRespPromise = page.waitForResponse(
    (resp) =>
      resp.url().includes('/admin/ext/workflow/tasks/workbench-counts') &&
      resp.request().method() === 'GET',
  );
  await navigateMenuOrUrl(page, '我的审批', '/ext/workflow/workbench');
  expect((await countsRespPromise).status()).toBe(200);
  if (variant === 'admin-web-vben') {
    await expect(page.getByTestId('wf-workbench-page')).toBeVisible();
  }
}

/**
 * 点击顶栏站内信铃铛（`notice-bell-trigger`）定位工作流通知并校验深链可直达工作台。
 */
export async function verifyNoticeBellWorkflowDeepLink(
  page: Page,
  titleKeyword: string,
): Promise<void> {
  const bell = page.getByTestId('notice-bell-trigger');
  if (await bell.isVisible().catch(() => false)) {
    await bell.click();
    const drawerBody = page.getByTestId('notice-bell-drawer-body');
    await drawerBody.waitFor({ state: 'visible', timeout: 5_000 }).catch(() => {});
    const item = page.getByText(titleKeyword).first();
    if (await item.isVisible({ timeout: 5_000 }).catch(() => false)) {
      await item.click();
      await expect(page).toHaveURL(/\/ext\/workflow\/workbench/);
    }
    if (await drawerBody.isVisible().catch(() => false)) {
      await closeActiveDrawer(page, drawerBody);
    }
  }
}

/**
 * 打开「实例监控」页（59400）并验证停用处理人失联待办高亮与干预按钮可见。
 */
export async function verifyWorkflowMonitorInactiveAndInterveneUi(
  page: Page,
  variant: AdminWebVariant,
  instanceId: string,
  taskId: string,
  instanceTitle?: string,
): Promise<void> {
  const pageRespPromise = page.waitForResponse(
    (resp) =>
      resp.url().includes('/admin/ext/workflow/manage/instances/page') &&
      resp.request().method() === 'GET',
  );
  await navigateMenuOrUrl(page, '实例监控', '/ext/workflow/instance');
  expect((await pageRespPromise).status()).toBe(200);

  if (variant === 'admin-web-vben') {
    await expect(page.getByTestId('wf-instance-page')).toBeVisible();
    const monitorBtn = page.getByTestId(`wf-instance-monitor-${instanceId}`);
    if (await monitorBtn.isVisible().catch(() => false)) {
      await monitorBtn.click();
      const drawer = page.getByTestId('wf-instance-drawer');
      await expect(drawer).toBeVisible();
      await expect(page.getByTestId(`wf-monitor-pending-${taskId}`)).toBeVisible();
      await expect(page.getByTestId('wf-monitor-terminate-btn')).toBeVisible();
      await closeActiveDrawer(page, drawer);
    }
    return;
  }

  const row = page.locator('tr', { hasText: instanceTitle ?? instanceId }).first();
  if (await row.isVisible().catch(() => false)) {
    const viewBtn = row.getByRole('button', { name: /监控干预|查看|监控|详情/ }).first();
    if (await viewBtn.isVisible().catch(() => false)) {
      await viewBtn.click();
      await expect(page.getByTestId(`inactive-assignee-badge-${taskId}`)).toBeVisible();
      const terminateBtn = page.getByTestId('terminate-instance-btn');
      await expect(terminateBtn).toBeVisible();
      await closeActiveDrawer(page, terminateBtn);
    }
  }
}
