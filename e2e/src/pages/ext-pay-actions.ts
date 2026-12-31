import { expect, type Locator, type Page } from '@playwright/test';
import type { AdminLoginResponse } from '../clients/api-client';
import type { PayMerchantDetailVO } from '../clients/ext-pay-api-client';
import { assertPayMerchantNoPlainSecretLeak } from '../core/ext-pay-rules';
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

  // 先给予关闭动画短窗口自然卸载，避免在淡出竞态期无超时点击即将消失的遮罩导致整条测试挂死
  const overlayLocator = page.locator('[data-dismissable-drawer]:visible, .el-overlay.is-drawer:visible');
  let closedNaturally = false;
  if (contentLocator) {
    closedNaturally = await contentLocator
      .waitFor({ state: 'hidden', timeout: 2_000 })
      .then(() => true)
      .catch(() => false);
  }
  if (!closedNaturally) {
    const dismissOverlay = page.locator('[data-dismissable-drawer]:visible').first();
    if (await dismissOverlay.isVisible().catch(() => false)) {
      await dismissOverlay.click({ position: { x: 20, y: 20 }, timeout: 2_000 }).catch(() => {});
    }
    if (await overlayLocator.count()) {
      await page.keyboard.press('Escape');
    }
  }

  if (contentLocator) {
    await expect(contentLocator).toBeHidden({ timeout: 10_000 });
  }
  await expect(overlayLocator).toHaveCount(0, { timeout: 10_000 });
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
  await page.waitForLoadState('networkidle', { timeout: 10_000 }).catch(() => {});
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

async function resolveAppPayAppIdInput(drawer: Locator): Promise<Locator> {
  const host = drawer.getByTestId('pay-merchant-wechat-app-pay-appid-input');
  await expect(host).toBeVisible({ timeout: 10_000 });
  const isNativeInput = await host.evaluate((el) => el.tagName.toLowerCase() === 'input');
  return isNativeInput ? host : host.locator('input').first();
}

async function clickMerchantEditBtn(page: Page, merchantId: string): Promise<void> {
  // 借助带稳定 data-testid 的“轮换”按钮锚定同一行操作区，兼容 Element Plus 与 VxeTable 固定右侧列
  const rotateBtn = page
    .locator(`[data-testid="pay-merchant-rotate-token-btn-${merchantId}"]:visible`)
    .first();
  await expect(rotateBtn).toBeVisible({ timeout: 15_000 });
  const editBtn = rotateBtn
    .locator('..')
    .locator('button')
    .filter({ hasText: /^\s*编\s*辑\s*$/ })
    .first();
  await expect(editBtn).toBeVisible({ timeout: 10_000 });
  await editBtn.click();
}

async function selectPayMerchantChannel(
  page: Page,
  variant: AdminWebVariant,
  drawer: Locator,
  optionLabel: string,
): Promise<void> {
  if (variant === 'admin-web-vben') {
    const trigger = drawer.getByTestId('pay-merchant-channel-select');
    await expect(trigger).toBeVisible({ timeout: 10_000 });
    await trigger.click();
    const option = page
      .locator('.ant-select-dropdown:visible .ant-select-item-option')
      .filter({ hasText: optionLabel })
      .first();
    await expect(option).toBeVisible({ timeout: 10_000 });
    await option.click();
    return;
  }

  // 自研端 PayMerchantFormDrawer.vue 渠道下拉无 data-testid，通过表单项标题定位 el-select
  const trigger = drawer
    .locator('.el-form-item')
    .filter({ hasText: '支付渠道类型' })
    .locator('.el-select')
    .first();
  await expect(trigger).toBeVisible({ timeout: 10_000 });
  await trigger.click();
  const option = page
    .locator('.el-select-dropdown:visible .el-select-dropdown__item')
    .filter({ hasText: optionLabel })
    .first();
  await expect(option).toBeVisible({ timeout: 10_000 });
  await option.click();
}

/**
 * 在双轨管理端商户抽屉编辑 `WECHAT_PAY` 商户的可选 `appPayAppId`，
 * 校验留空编辑不丢失既有敏感凭据、零明文泄漏与再次打开抽屉回显一致。
 *
 * @param page    Playwright 页面实例
 * @param variant 目标管理端形态
 * @param input   目标商户主键、预期原值、新值与防泄漏原始密钥锚点
 * @return 更新后的商户详情视图
 */
export async function updateWechatMerchantAppPayAppIdThroughUi(
  page: Page,
  variant: AdminWebVariant,
  input: {
    merchantId: string;
    expectedInitialAppPayAppId: string;
    nextAppPayAppId: string;
    secretValuesToGuard: readonly string[];
  },
): Promise<PayMerchantDetailVO> {
  const detailRespPromise = page.waitForResponse(
    (resp) =>
      resp.url().includes(`/admin/ext/pay/merchants/${input.merchantId}`) &&
      resp.request().method() === 'GET',
    { timeout: 15_000 },
  );
  await clickMerchantEditBtn(page, input.merchantId);
  const initialDetail = await unwrapResultResponse<PayMerchantDetailVO>(
    await detailRespPromise,
    `${variant} 读取微信商户详情`,
  );
  assertPayMerchantNoPlainSecretLeak(
    initialDetail,
    input.secretValuesToGuard,
    `${variant} 编辑态读取微信商户详情`,
  );

  const drawer = page.getByTestId('pay-merchant-drawer');
  await expect(drawer).toBeVisible({ timeout: 10_000 });
  await expect(drawer.getByTestId('pay-merchant-readonly-meta')).toBeVisible({ timeout: 10_000 });

  const appPayInput = await resolveAppPayAppIdInput(drawer);
  await expect(appPayInput).toHaveValue(input.expectedInitialAppPayAppId);
  await appPayInput.fill(input.nextAppPayAppId);

  const updateRespPromise = page.waitForResponse(
    (resp) =>
      resp.url().includes(`/admin/ext/pay/merchants/${input.merchantId}`) &&
      resp.request().method() === 'PUT',
    { timeout: 20_000 },
  );
  // 提交按钮渲染在抽屉 #footer 插槽，与 body 内的 pay-merchant-drawer 为兄弟节点
  await page.getByTestId('pay-merchant-submit-btn').click();
  const updated = await unwrapResultResponse<PayMerchantDetailVO>(
    await updateRespPromise,
    `${variant} 更新微信商户 appPayAppId`,
  );
  expect(updated.publicConfig?.appPayAppId).toBe(input.nextAppPayAppId);
  expect(updated.secretStatus.privateKeyPemConfigured).toBe(true);
  expect(updated.secretStatus.apiV3KeyConfigured).toBe(true);
  expect(updated.secretStatus.wechatPayPublicKeyConfigured).toBe(true);
  assertPayMerchantNoPlainSecretLeak(
    updated,
    input.secretValuesToGuard,
    `${variant} 更新微信商户回执`,
  );
  await expect(drawer).toBeHidden({ timeout: 10_000 });

  // 再次打开编辑抽屉核验持久化回显
  const echoDetailPromise = page.waitForResponse(
    (resp) =>
      resp.url().includes(`/admin/ext/pay/merchants/${input.merchantId}`) &&
      resp.request().method() === 'GET',
    { timeout: 15_000 },
  );
  await clickMerchantEditBtn(page, input.merchantId);
  await unwrapResultResponse<PayMerchantDetailVO>(
    await echoDetailPromise,
    `${variant} 二次读取微信商户回显`,
  );
  await expect(drawer).toBeVisible({ timeout: 10_000 });
  const echoInput = await resolveAppPayAppIdInput(drawer);
  await expect(echoInput).toHaveValue(input.nextAppPayAppId);
  await closeActiveDrawer(page, drawer);
  return updated;
}

/**
 * 在双轨管理端新增商户抽屉先填写微信 `appPayAppId`，再依次切换至非微信渠道（`ALIPAY` -> `MOCK`），
 * 断言输入框隐藏、提交载荷及持久化响应均自动置空/不透传 `appPayAppId`。
 *
 * @param page    Playwright 页面实例
 * @param variant 目标管理端形态
 * @param input   残留值测试样本与拟创建的非默认 `MOCK` 商户标识
 * @return 创建成功的 `MOCK` 商户详情视图
 */
export async function verifyNonWechatChannelClearsAppPayAppIdThroughUi(
  page: Page,
  variant: AdminWebVariant,
  input: {
    staleAppPayAppId: string;
    merchantName: string;
    merchantCode: string;
  },
): Promise<PayMerchantDetailVO> {
  await page.getByTestId('pay-merchant-add-btn').click();
  const drawer = page.getByTestId('pay-merchant-drawer');
  await expect(drawer).toBeVisible({ timeout: 10_000 });

  const appPayInput = await resolveAppPayAppIdInput(drawer);
  await appPayInput.fill(input.staleAppPayAppId);

  await selectPayMerchantChannel(page, variant, drawer, '支付宝');
  await expect(drawer.getByTestId('pay-merchant-wechat-app-pay-appid-input')).toHaveCount(0);

  await selectPayMerchantChannel(page, variant, drawer, 'MOCK 模拟');
  await expect(drawer.getByTestId('pay-merchant-wechat-app-pay-appid-input')).toHaveCount(0);

  await drawer.locator('input[placeholder*="商城直连微信主商户"]').first().fill(input.merchantName);
  await drawer.locator('input[placeholder*="wechat_main"]').first().fill(input.merchantCode);

  const createRespPromise = page.waitForResponse(
    (resp) =>
      resp.url().endsWith('/admin/ext/pay/merchants') && resp.request().method() === 'POST',
    { timeout: 20_000 },
  );
  // 提交按钮渲染在抽屉 #footer 插槽，与 body 内的 pay-merchant-drawer 为兄弟节点
  await page.getByTestId('pay-merchant-submit-btn').click();
  const createResp = await createRespPromise;
  const payload = createResp.request().postDataJSON() as {
    channelType?: string;
    publicConfig?: Record<string, unknown>;
  } | null;
  expect(
    payload?.publicConfig?.appPayAppId ?? null,
    `${variant} 切至非微信渠道后提交载荷应自动置空/剥离 appPayAppId`,
  ).toBeNull();

  const created = await unwrapResultResponse<PayMerchantDetailVO>(
    createResp,
    `${variant} 新增 MOCK 商户校验 appPayAppId 置空`,
  );
  expect(created.channelType).toBe('MOCK');
  expect(created.publicConfig?.appPayAppId ?? null).toBeNull();
  await expect(drawer).toBeHidden({ timeout: 10_000 });
  return created;
}
