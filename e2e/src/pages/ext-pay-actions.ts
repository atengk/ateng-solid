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
 * `ext-pay` 统一商业支付中心双端（`admin-web` 与 `admin-web-vben`）UI 动作辅助层：
 * 覆盖 `ext=off` `/ext/pay` 路由 404 门禁、五页签与写后只读双列脱敏商户抽屉、
 * 双端 `<svg>` 二维码沙箱收银弹窗（`@atengk/barcode-vue` / `antdv-next`）与 `MOCK` 模拟闭环。
 *
 * @author Ateng
 * @since 2026-12-17
 */

async function closeActiveDrawer(page: Page, contentLocator?: Locator): Promise<void> {
  const elCloseBtn = page
    .locator('.el-drawer__close-btn:visible, .at-drawer__close-btn:visible, .el-dialog__headerbtn:visible, .at-dialog__close-btn:visible')
    .last();
  if (await elCloseBtn.isVisible().catch(() => false)) {
    await elCloseBtn.click();
  } else {
    const visibleDialog = page.locator('[role="dialog"]:visible').last();
    if (await visibleDialog.isVisible().catch(() => false)) {
      const ariaCloseBtn = visibleDialog
        .locator('button[aria-label*="关闭"], button[aria-label*="Close" i], button[title="关闭"], button[title*="Close" i]')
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
 * 校验 `ext=off` 纯内核模式下直访 `/ext/pay` 落入 404 兜底页且零支付组件挂载。
 *
 * @param page Playwright 页面实例
 */
export async function verifyPayExtOffPagesNotFound(page: Page): Promise<void> {
  await page.goto('/ext/pay');
  await expect(page.getByText('404 · 页面不存在')).toBeVisible();
  await expect(page.locator('[data-testid="ext-pay-page"], [data-testid^="pay-"]')).toHaveCount(0);
}

/**
 * 面向启用 `ext-pay` 场景通过真实登录页完成认证并进入工作台（不施加 `ext=off` 断言）。
 *
 * @param page    Playwright 页面实例
 * @param variant 目标管理端形态
 * @param creds   租户编码与账号凭据
 * @return 登录响应载荷
 */
export async function loginForPayThroughUi(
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
  const loginConfig = await waitForLoginConfigResponse(page, () => page.goto('/login'));
  if (loginConfig.captchaEnabled) {
    throw new Error('ext-pay E2E 用例需在 SOLID_AUTH_CAPTCHA_ENABLED=false 下执行');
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
    `${variant} 支付中心场景登录`,
  );
  await expect(page).toHaveURL(/\/dashboard/, { timeout: 15_000 });
  await expect(page.getByTestId('dashboard-page')).toBeVisible({ timeout: 10_000 });
  return auth;
}

/**
 * 导航至「支付中心」（65000 / `/ext/pay`）并等待商户分页首屏返回 200。
 *
 * @param page    Playwright 页面实例
 * @param variant 目标管理端形态
 */
export async function openExtPayPage(page: Page, variant: AdminWebVariant): Promise<void> {
  const merchantPagePromise = page.waitForResponse(
    (resp) =>
      resp.url().includes('/admin/ext/pay/merchants/page') && resp.request().method() === 'GET',
  );
  await navigateMenuOrUrl(page, '支付中心', '/ext/pay');
  const merchantPageResp = await merchantPagePromise;
  expect(merchantPageResp.status(), `${variant} 打开支付中心应返回 200`).toBe(200);
  await expect(page.getByTestId('ext-pay-page')).toBeVisible();
  await expect(page.getByTestId('ext-pay-tabs')).toBeVisible();
}

/**
 * 核验支付中心 5 个页签标签可见，商户列表操作按钮渲染，并开闭「新增支付商户」抽屉。
 *
 * @param page       Playwright 页面实例
 * @param variant    目标管理端形态
 * @param merchantId 当前租户默认商户主键
 */
export async function verifyPayTabsAndMerchantDrawerUi(
  page: Page,
  variant: AdminWebVariant,
  merchantId: string,
): Promise<void> {
  for (const tabTestId of [
    'ext-pay-tab-merchants',
    'ext-pay-tab-orders',
    'ext-pay-tab-refunds',
    'ext-pay-tab-notify-logs',
    'ext-pay-tab-reconcile',
  ]) {
    await expect(page.getByTestId(tabTestId)).toBeVisible();
  }

  await expect(page.getByTestId('pay-merchant-table')).toBeVisible();
  await expect(
    page.locator(`[data-testid="pay-merchant-copy-notify-btn-${merchantId}"]:visible`).first(),
  ).toBeVisible();
  await expect(
    page.locator(`[data-testid="pay-merchant-rotate-token-btn-${merchantId}"]:visible`).first(),
  ).toBeVisible();

  await page.getByTestId('pay-merchant-add-btn').click();
  const drawer = page.getByTestId('pay-merchant-drawer');
  await expect(drawer, `${variant} 商户配置抽屉应可见`).toBeVisible();
  await expect(page.getByTestId('pay-merchant-submit-btn')).toBeVisible();
  await closeActiveDrawer(page, drawer);
}

/**
 * 通过双端真实 UI 打开「沙箱收银测试」弹窗，下单并断言 `<svg>` 二维码真实渲染，
 * 随后点击「模拟支付成功」完成 `WAITING -> SUCCESS` 闭环并关闭弹窗。
 *
 * @param page    Playwright 页面实例
 * @param variant 目标管理端形态
 * @param options 试单金额配置
 * @return 试单生成的 `payOrderNo`
 */
export async function runSandboxMockPayFlowThroughUi(
  page: Page,
  variant: AdminWebVariant,
  options: { amount: string },
): Promise<{ payOrderNo: string }> {
  await page.getByTestId('ext-pay-open-sandbox-btn').click();
  const sandboxDialog = page.getByTestId('pay-sandbox-dialog');
  await expect(sandboxDialog).toBeVisible();
  await expect(page.getByTestId('pay-sandbox-merchant-select')).toBeVisible();

  await fillTestIdInput(page, 'pay-sandbox-amount-input', options.amount);

  const createOrderRespPromise = page.waitForResponse(
    (resp) =>
      resp.url().includes('/admin/ext/pay/sandbox/create-order') &&
      resp.request().method() === 'POST',
  );
  await page.getByTestId('pay-sandbox-create-btn').click();
  const createdOrder = await unwrapResultResponse<{ payOrderNo: string; status: string }>(
    await createOrderRespPromise,
    `${variant} 沙箱创建测试订单`,
  );
  expect(createdOrder.payOrderNo).toBeTruthy();

  const statusBox = page.getByTestId('pay-sandbox-order-status');
  await expect(statusBox).toBeVisible();
  await expect(statusBox).toContainText(createdOrder.payOrderNo);

  const qrBox = page.getByTestId('pay-sandbox-qrcode');
  await expect(qrBox).toBeVisible();
  await expect(qrBox.locator('svg').first(), `${variant} 沙箱二维码 SVG 应完成绘制`).toBeVisible();

  const mockPayBtn = page.getByTestId('pay-sandbox-mock-pay-btn');
  await expect(mockPayBtn).toBeEnabled();

  const mockNotifyRespPromise = page.waitForResponse(
    (resp) =>
      resp.url().includes('/admin/ext/pay/sandbox/mock-notify') &&
      resp.request().method() === 'POST',
  );
  await mockPayBtn.click();
  const mockResult = await unwrapResultResponse<{ orderStatus: string }>(
    await mockNotifyRespPromise,
    `${variant} 沙箱触发模拟支付回调`,
  );
  expect(mockResult.orderStatus).toBe('SUCCESS');

  await expect(statusBox).toContainText('已支付');
  await expect(mockPayBtn).toBeDisabled();
  await expect(page.getByTestId('pay-sandbox-mock-refund-btn')).toBeEnabled();

  const closeBtn = sandboxDialog
    .locator('..')
    .locator('button')
    .filter({ hasText: /^\s*关\s*闭\s*$/ })
    .last();
  if (await closeBtn.isVisible().catch(() => false)) {
    await closeBtn.click();
  } else {
    await page.keyboard.press('Escape');
  }
  await expect(sandboxDialog).toBeHidden({ timeout: 10_000 });
  return { payOrderNo: createdOrder.payOrderNo };
}

/**
 * 依次切换并验证「支付订单台账」「退款单台账」「异步通知日志」「日终对账与差异」四个页签真实加载渲染。
 *
 * @param page    Playwright 页面实例
 * @param variant 目标管理端形态
 * @param params  需在台账中核验出现的订单号
 */
export async function verifyPayRemainingTabsThroughUi(
  page: Page,
  variant: AdminWebVariant,
  params: { payOrderNo: string },
): Promise<void> {
  const ordersPromise = page.waitForResponse(
    (resp) => resp.url().includes('/admin/ext/pay/orders/page') && resp.request().method() === 'GET',
  );
  await page.getByTestId('ext-pay-tab-orders').click();
  expect((await ordersPromise).status(), `${variant} 订单台账加载应返回 200`).toBe(200);
  await expect(page.getByTestId('pay-order-table')).toBeVisible();
  await expect(page.getByText(params.payOrderNo).first()).toBeVisible();

  const refundsPromise = page.waitForResponse(
    (resp) =>
      resp.url().includes('/admin/ext/pay/refunds/page') && resp.request().method() === 'GET',
  );
  await page.getByTestId('ext-pay-tab-refunds').click();
  expect((await refundsPromise).status(), `${variant} 退款台账加载应返回 200`).toBe(200);
  await expect(page.getByTestId('pay-refund-table')).toBeVisible();

  const notifyPromise = page.waitForResponse(
    (resp) =>
      resp.url().includes('/admin/ext/pay/notify-logs/page') && resp.request().method() === 'GET',
  );
  await page.getByTestId('ext-pay-tab-notify-logs').click();
  expect((await notifyPromise).status(), `${variant} 通知日志加载应返回 200`).toBe(200);
  await expect(page.getByTestId('pay-notify-table')).toBeVisible();

  const reconcilePromise = page.waitForResponse(
    (resp) =>
      resp.url().includes('/admin/ext/pay/reconcile/batches/page') &&
      resp.request().method() === 'GET',
  );
  await page.getByTestId('ext-pay-tab-reconcile').click();
  expect((await reconcilePromise).status(), `${variant} 对账页签加载应返回 200`).toBe(200);
  await expect(page.getByTestId('pay-reconcile-batch-table')).toBeVisible();
  await expect(page.getByTestId('pay-reconcile-trigger-btn')).toBeVisible();
  await expect(page.getByTestId('pay-reconcile-upload-btn')).toBeVisible();
}
