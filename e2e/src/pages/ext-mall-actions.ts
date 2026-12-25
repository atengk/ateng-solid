import { expect, type Locator, type Page } from '@playwright/test';
import type {
  MallAfterSaleAdminDetailVO,
  MallAfterSaleVO,
  MallMockPayResultVO,
  MallOrderAdminDetailVO,
  MallOrderVO,
} from '../clients/ext-mall-api-client';
import type { MemberLoginVO } from '../clients/ext-member-api-client';
import {
  EXT_MALL_ADMIN_MENU_ENTRIES,
  assertRelativeEvidenceKeysOnly,
} from '../core/ext-mall-rules';
import { buildMpPageUrl } from '../fixtures/test-fixtures';
import {
  fillTestIdInput,
  navigateMenuOrUrl,
  type AdminWebVariant,
} from './admin-actions';
import { loginMpByMockThroughUi } from './ext-member-actions';
import { unwrapResultResponse } from './org-ui-shared';

/**
 * `ext-mall` 精简示范精品商城全端协同动作适配器：
 * 1. 双轨管理端（`admin-web` / `admin-web-vben`）5 页（`67100 ~ 67500`）导航渲染、脱敏详情、发货弹窗与售后审批/确认收货；
 * 2. `390×844` 手机视口 H5 游客浏览、缺货规格置灰、跳登录回跳、加购结算、沙箱模拟支付、私有凭证售后申请、退货物流回填、确认收货与 `128001` 纯会员降级。
 *
 * @author Ateng
 * @since 2026-12-25
 */

async function closeActiveDrawerOrDialog(page: Page, contentLocator?: Locator): Promise<void> {
  const closeBtn = page
    .locator(
      '.el-drawer__close-btn:visible, .at-drawer__close-btn:visible, .el-dialog__headerbtn:visible, .at-dialog__close-btn:visible, .ant-drawer-close:visible, .ant-modal-close:visible',
    )
    .last();
  if (await closeBtn.isVisible().catch(() => false)) {
    await closeBtn.click();
  } else {
    const visibleDialog = page.locator('[role="dialog"]:visible').last();
    if (await visibleDialog.isVisible().catch(() => false)) {
      const ariaBtn = visibleDialog
        .locator(
          'button[aria-label*="关闭"], button[aria-label*="Close" i], button[title="关闭"], button[title*="Close" i]',
        )
        .last();
      if (await ariaBtn.isVisible().catch(() => false)) {
        await ariaBtn.click();
      } else {
        await page.keyboard.press('Escape');
      }
    }
  }
  if (contentLocator) {
    await expect(contentLocator).toBeHidden({ timeout: 10_000 });
  }
}

async function confirmModalAction(page: Page, confirmLabels: string[]): Promise<void> {
  const container = page
    .locator('.el-message-box:visible, .ant-modal-confirm:visible, [role="dialog"]:visible')
    .last();
  await expect(container).toBeVisible({ timeout: 10_000 });
  for (const label of confirmLabels) {
    const btn = container.getByRole('button', { name: label }).first();
    if (await btn.isVisible().catch(() => false)) {
      await btn.click();
      return;
    }
  }
  await container.locator('button.el-button--primary, button.ant-btn-primary').last().click();
}

async function openMallMenuPageByIndex(page: Page, index: number): Promise<void> {
  const entry = EXT_MALL_ADMIN_MENU_ENTRIES[index]!;
  const listPromise = page
    .waitForResponse(
      (resp) =>
        resp.url().includes(entry.listApiSubstring) && resp.request().method() === 'GET',
      { timeout: 15_000 },
    )
    .catch(() => null);
  await navigateMenuOrUrl(page, entry.menuLabel, entry.routePath);
  await listPromise;
  await expect(page.getByTestId(entry.pageTestId)).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId(entry.tableTestId)).toBeVisible({ timeout: 15_000 });
}

export async function openExtMallBannersPage(page: Page): Promise<void> {
  await openMallMenuPageByIndex(page, 0);
}

export async function openExtMallCategoriesPage(page: Page): Promise<void> {
  await openMallMenuPageByIndex(page, 1);
}

export async function openExtMallProductsPage(page: Page): Promise<void> {
  await openMallMenuPageByIndex(page, 2);
}

export async function openExtMallOrdersPage(page: Page): Promise<void> {
  await openMallMenuPageByIndex(page, 3);
}

export async function openExtMallAfterSalesPage(page: Page): Promise<void> {
  await openMallMenuPageByIndex(page, 4);
}

/**
 * 依次巡检双轨管理端 `67100` 首页配置、`67200` 商品分类、`67300` 商品管理 3 页，确认运营配置数据已正确渲染。
 */
export async function verifyMallCatalogPagesRenderedThroughUi(
  page: Page,
  expected: {
    bannerId: string;
    bannerTitle: string;
    rootCategoryId: string;
    rootCategoryName: string;
    singleSpuId: string;
    multiSpuId: string;
  },
): Promise<void> {
  await openExtMallBannersPage(page);
  await expect(page.getByTestId(`mall-banner-edit-btn-${expected.bannerId}`)).toBeVisible({
    timeout: 15_000,
  });
  await expect(page.getByTestId('mall-banners-table')).toContainText(expected.bannerTitle);

  await openExtMallCategoriesPage(page);
  await expect(page.getByTestId(`mall-category-edit-btn-${expected.rootCategoryId}`)).toBeVisible({
    timeout: 15_000,
  });
  await expect(page.getByTestId('mall-categories-table')).toContainText(expected.rootCategoryName);

  await openExtMallProductsPage(page);
  await expect(page.getByTestId(`mall-product-edit-btn-${expected.singleSpuId}`)).toBeVisible({
    timeout: 15_000,
  });
  await expect(page.getByTestId(`mall-product-edit-btn-${expected.multiSpuId}`)).toBeVisible({
    timeout: 15_000,
  });
}

/**
 * 在 `67400` 订单管理页核验列表脱敏不含明文收货手机号，并打开详情抽屉核验 `ADR-0007` 明文手机号展示。
 */
export async function openMallOrderDetailAndVerifyPhoneThroughUi(
  page: Page,
  orderId: string,
  expectedRawPhone: string,
): Promise<MallOrderAdminDetailVO> {
  await openExtMallOrdersPage(page);
  const tableText = await page.getByTestId('mall-orders-table').innerText();
  expect(tableText, '67400 订单列表绝不可明文暴露收货手机号').not.toContain(expectedRawPhone);

  const detailPromise = page.waitForResponse(
    (resp) =>
      resp.url().includes(`/admin/ext/mall/orders/${orderId}`) &&
      resp.request().method() === 'GET',
    { timeout: 15_000 },
  );
  await page.getByTestId(`mall-order-detail-btn-${orderId}`).click();
  const detail = await unwrapResultResponse<MallOrderAdminDetailVO>(
    await detailPromise,
    'GET /admin/ext/mall/orders/{id}',
  );
  const drawer = page.getByTestId('mall-order-detail-drawer');
  await expect(drawer).toBeVisible({ timeout: 10_000 });
  await expect(page.getByTestId('mall-order-detail-phone')).toContainText(expectedRawPhone);
  expect(detail.receiverPhone).toBe(expectedRawPhone);
  await closeActiveDrawerOrDialog(page, drawer);
  return detail;
}

/**
 * 在 `67400` 订单管理页通过发货弹窗完成发货（兼容 `admin-web` Element Select 与 `admin-web-vben` antdv AutoComplete）。
 */
export async function shipMallOrderThroughUi(
  page: Page,
  targetVariant: AdminWebVariant,
  orderId: string,
  input: { shipCompany: string; shipNo: string },
): Promise<MallOrderAdminDetailVO> {
  await openExtMallOrdersPage(page);
  const shipBtn = page.getByTestId(`mall-order-ship-btn-${orderId}`);
  await expect(shipBtn).toBeVisible({ timeout: 15_000 });
  await shipBtn.click();

  const dialog = page.getByTestId('mall-order-ship-dialog');
  await expect(dialog).toBeVisible({ timeout: 10_000 });

  const companyHost = page.getByTestId('mall-order-ship-company-input');
  await expect(companyHost).toBeVisible({ timeout: 10_000 });

  if (targetVariant === 'admin-web') {
    await companyHost.click();
    const companyInput = companyHost.locator('input').first();
    if (await companyInput.isVisible().catch(() => false)) {
      await companyInput.fill(input.shipCompany);
    } else {
      await page.keyboard.type(input.shipCompany);
    }
    const dropdownOption = page
      .locator('.el-select-dropdown__item:visible')
      .filter({ hasText: input.shipCompany })
      .first();
    if (await dropdownOption.isVisible({ timeout: 2_500 }).catch(() => false)) {
      await dropdownOption.click();
    } else {
      await page.keyboard.press('Enter');
    }
  } else {
    const tagName = await companyHost.evaluate((el) => el.tagName.toLowerCase());
    const companyInput =
      tagName === 'input' ? companyHost : companyHost.locator('input').first();
    await companyInput.click();
    await companyInput.fill(input.shipCompany);
    const acOption = page
      .locator('.ant-select-item-option:visible')
      .filter({ hasText: input.shipCompany })
      .first();
    if (await acOption.isVisible({ timeout: 1_500 }).catch(() => false)) {
      await acOption.click();
    } else {
      await page.keyboard.press('Escape');
      await companyInput.blur();
    }
  }

  await fillTestIdInput(page, 'mall-order-ship-no-input', input.shipNo);

  const shipRespPromise = page.waitForResponse(
    (resp) =>
      resp.url().includes(`/admin/ext/mall/orders/${orderId}/ship`) &&
      resp.request().method() === 'POST',
    { timeout: 20_000 },
  );
  await page.getByTestId('mall-order-ship-submit-btn').click();
  const detail = await unwrapResultResponse<MallOrderAdminDetailVO>(
    await shipRespPromise,
    'POST /admin/ext/mall/orders/{id}/ship',
  );
  expect(detail.status).toBe('SHIPPED');
  expect(detail.shipCompany).toBe(input.shipCompany);
  expect(detail.shipNo).toBe(input.shipNo);
  await expect(dialog).toBeHidden({ timeout: 10_000 });
  return detail;
}

/**
 * 在 `67500` 售后退款台账页打开售后详情抽屉，核验私有凭证预览并提交审核结论。
 */
export async function auditMallAfterSaleThroughUi(
  page: Page,
  afterSaleId: string,
  input: {
    approved: boolean;
    returnInstructions?: string;
    auditRemark?: string;
    expectEvidenceCount?: number;
  },
): Promise<MallAfterSaleAdminDetailVO> {
  await openExtMallAfterSalesPage(page);
  const auditBtn = page.getByTestId(`mall-after-sale-audit-btn-${afterSaleId}`);
  const detailBtn = page.getByTestId(`mall-after-sale-detail-btn-${afterSaleId}`);
  const detailPromise = page.waitForResponse(
    (resp) =>
      resp.url().includes(`/admin/ext/mall/after-sales/${afterSaleId}`) &&
      resp.request().method() === 'GET',
    { timeout: 15_000 },
  );
  if (await auditBtn.isVisible().catch(() => false)) {
    await auditBtn.click();
  } else {
    await detailBtn.click();
  }
  await unwrapResultResponse<MallAfterSaleAdminDetailVO>(
    await detailPromise,
    'GET /admin/ext/mall/after-sales/{id}',
  );

  const drawer = page.getByTestId('mall-after-sale-detail-drawer');
  await expect(drawer).toBeVisible({ timeout: 10_000 });
  const auditPanel = page.getByTestId('mall-after-sale-audit-panel');
  await expect(auditPanel).toBeVisible({ timeout: 10_000 });

  if (input.expectEvidenceCount && input.expectEvidenceCount > 0) {
    const evidenceList = page.getByTestId('mall-after-sale-evidence-list');
    await expect(evidenceList).toBeVisible({ timeout: 10_000 });
    await expect(evidenceList.locator('img')).toHaveCount(input.expectEvidenceCount, {
      timeout: 10_000,
    });
  }

  if (!input.approved) {
    await auditPanel.getByText(/驳回申请/).first().click();
  }
  if (input.returnInstructions !== undefined) {
    await fillTestIdInput(
      page,
      'mall-after-sale-return-instructions-input',
      input.returnInstructions,
    );
  }
  if (input.auditRemark !== undefined) {
    await fillTestIdInput(page, 'mall-after-sale-audit-remark-input', input.auditRemark);
  }

  const auditRespPromise = page.waitForResponse(
    (resp) =>
      resp.url().includes(`/admin/ext/mall/after-sales/${afterSaleId}/audit`) &&
      resp.request().method() === 'POST',
    { timeout: 25_000 },
  );
  await page.getByTestId('mall-after-sale-audit-submit-btn').click();
  const updated = await unwrapResultResponse<MallAfterSaleAdminDetailVO>(
    await auditRespPromise,
    'POST /admin/ext/mall/after-sales/{id}/audit',
  );
  await closeActiveDrawerOrDialog(page, drawer);
  return updated;
}

/**
 * 在 `67500` 售后退款详情抽屉点击「确认收货并原路退款」并确认风险弹窗。
 */
export async function confirmMallAfterSaleReceiveThroughUi(
  page: Page,
  afterSaleId: string,
): Promise<MallAfterSaleAdminDetailVO> {
  await openExtMallAfterSalesPage(page);
  const detailPromise = page.waitForResponse(
    (resp) =>
      resp.url().includes(`/admin/ext/mall/after-sales/${afterSaleId}`) &&
      resp.request().method() === 'GET',
    { timeout: 15_000 },
  );
  await page.getByTestId(`mall-after-sale-detail-btn-${afterSaleId}`).click();
  await unwrapResultResponse<MallAfterSaleAdminDetailVO>(
    await detailPromise,
    'GET /admin/ext/mall/after-sales/{id}',
  );

  const drawer = page.getByTestId('mall-after-sale-detail-drawer');
  await expect(drawer).toBeVisible({ timeout: 10_000 });
  const confirmBtn = page.getByTestId('mall-after-sale-confirm-receive-btn');
  await expect(confirmBtn).toBeVisible({ timeout: 10_000 });

  const respPromise = page.waitForResponse(
    (resp) =>
      resp.url().includes(`/admin/ext/mall/after-sales/${afterSaleId}/confirm-receive`) &&
      resp.request().method() === 'POST',
    { timeout: 25_000 },
  );
  await confirmBtn.click();
  await confirmModalAction(page, ['确认收货并退款', '确认收货退款', '确定']);
  const updated = await unwrapResultResponse<MallAfterSaleAdminDetailVO>(
    await respPromise,
    'POST /admin/ext/mall/after-sales/{id}/confirm-receive',
  );
  await closeActiveDrawerOrDialog(page, drawer);
  return updated;
}

/**
 * 在 `390×844` 手机视口 H5 以游客态打开商城首页，校验 4 栏底栏、商品卡渲染且无危险注入节点。
 */
export async function openMpMallHomeGuestThroughUi(
  mpPage: Page,
  homeUrl: string,
  expected: { spuId: string; spuName: string },
): Promise<void> {
  const bootPromise = mpPage.waitForResponse(
    (resp) => resp.url().includes('/app/auth/boot-config') && resp.request().method() === 'GET',
    { timeout: 25_000 },
  );
  const homePromise = mpPage.waitForResponse(
    (resp) => resp.url().includes('/app/mall/public/home') && resp.request().method() === 'GET',
    { timeout: 25_000 },
  );
  await mpPage.goto(homeUrl, { waitUntil: 'domcontentloaded' });
  await bootPromise;
  await homePromise;

  await expect(mpPage.locator('.wd-tabbar-item')).toHaveCount(4, { timeout: 15_000 });
  const tabbarText = await mpPage.locator('.wd-tabbar').innerText();
  expect(tabbarText).toContain('首页');
  expect(tabbarText).toContain('分类');
  expect(tabbarText).toContain('购物车');
  expect(tabbarText).toContain('我的');

  const card = mpPage.getByTestId(`home-product-card-${expected.spuId}`);
  await expect(card).toBeVisible({ timeout: 15_000 });
  await expect(card).toContainText(expected.spuName);

  // 确保零富文本脚本注入节点
  await expect(mpPage.locator('script[data-mall-injected], iframe')).toHaveCount(0);
}

/**
 * 在手机视口 H5 多规格商品详情页核验纯结构化图文块与缺货规格置灰，并实测游客点击加购跳登录原路回跳。
 */
export async function verifyMpProductDetailAndGuestRedirectLoginThroughUi(
  mpPage: Page,
  options: {
    mpWebUrl: string;
    tenantId: string;
    spuId: string;
    expectedTextBlock: string;
    outOfStockSpecValue: string;
    mockPhone: string;
    mockNickname: string;
  },
): Promise<MemberLoginVO> {
  const detailUrl = buildMpPageUrl(options.mpWebUrl, '/#/pages-mall/product/detail', {
    tenantId: options.tenantId,
    id: options.spuId,
  });
  const detailPromise = mpPage.waitForResponse(
    (resp) =>
      resp.url().includes(`/app/mall/public/products/${options.spuId}`) &&
      !resp.url().endsWith('/skus') &&
      resp.request().method() === 'GET',
    { timeout: 25_000 },
  );
  await mpPage.goto(detailUrl, { waitUntil: 'domcontentloaded' });
  await detailPromise;

  await expect(mpPage.getByText(options.expectedTextBlock)).toBeVisible({ timeout: 15_000 });
  await expect(mpPage.locator('rich-text, [v-html]')).toHaveCount(0);

  // 打开规格选择弹层，校验实时 SKU 刷新及缺货规格置灰
  const skusPromise = mpPage.waitForResponse(
    (resp) =>
      resp.url().includes(`/app/mall/public/products/${options.spuId}/skus`) &&
      resp.request().method() === 'GET',
    { timeout: 20_000 },
  );
  await mpPage.getByText('规格', { exact: true }).first().click();
  await skusPromise;

  const outOfStockOpt = mpPage.getByTestId(`detail-spec-option-${options.outOfStockSpecValue}`);
  await expect(outOfStockOpt).toBeVisible({ timeout: 10_000 });
  const optionClass = (await outOfStockOpt.getAttribute('class')) ?? '';
  expect(
    optionClass.includes('opacity-40') || optionClass.includes('line-through'),
    `无货规格 "${options.outOfStockSpecValue}" 应具备置灰禁用样式，实际 class="${optionClass}"`,
  ).toBe(true);

  // 关闭规格弹层，触发游客态点击「加入购物车」拦截跳登录
  const popupClose = mpPage.locator('.wd-popup__close:visible').last();
  if (await popupClose.isVisible().catch(() => false)) {
    await popupClose.click();
    await expect(outOfStockOpt).toBeHidden({ timeout: 5_000 }).catch(() => {});
  } else {
    await mpPage.locator('.wd-overlay:visible').first().click({ position: { x: 10, y: 10 } }).catch(() => {});
  }

  await mpPage.getByTestId('detail-add-cart').click();
  await mpPage.waitForURL((url) => url.hash.includes('/pages/auth/login'), { timeout: 15_000 });

  const loginResult = await loginMpByMockThroughUi(mpPage, {
    phone: options.mockPhone,
    nickname: options.mockNickname,
  });

  // 断言登录成功后自动原路回跳商品详情页
  await mpPage.waitForURL(
    (url) => url.hash.includes('/pages-mall/product/detail') && url.hash.includes(options.spuId),
    { timeout: 20_000 },
  );
  return loginResult;
}

/**
 * 在手机视口 H5 单规格商品详情页通过 UI 点击加购并确认加入购物车。
 */
export async function addSingleSpecProductToCartThroughUi(
  mpPage: Page,
  mpWebUrl: string,
  tenantId: string,
  spuId: string,
): Promise<void> {
  const detailUrl = buildMpPageUrl(mpWebUrl, '/#/pages-mall/product/detail', {
    tenantId,
    id: spuId,
  });
  await mpPage.goto(detailUrl, { waitUntil: 'domcontentloaded' });
  await expect(mpPage.getByTestId('detail-add-cart')).toBeVisible({ timeout: 15_000 });

  const skusPromise = mpPage.waitForResponse(
    (resp) =>
      resp.url().includes(`/app/mall/public/products/${spuId}/skus`) &&
      resp.request().method() === 'GET',
    { timeout: 20_000 },
  );
  await mpPage.getByTestId('detail-add-cart').click();
  await skusPromise;

  const popup = mpPage.locator('.wd-popup:visible').last();
  await expect(popup).toBeVisible({ timeout: 10_000 });
  const addCartPromise = mpPage.waitForResponse(
    (resp) => resp.url().includes('/app/mall/cart/items') && resp.request().method() === 'POST',
    { timeout: 20_000 },
  );
  await popup.getByText('加入购物车', { exact: true }).last().click();
  await unwrapResultResponse<unknown>(await addCartPromise, 'POST /app/mall/cart/items');
}

/**
 * 在手机视口 H5 购物车页发起结算，提交订单后在收银台点击沙箱模拟支付穿透真实 HMAC 验签回调。
 */
export async function checkoutFromCartAndMockPayThroughUi(
  mpPage: Page,
  mpWebUrl: string,
  tenantId: string,
  options: { buyerRemark?: string } = {},
): Promise<{ order: MallOrderVO; mockPay: MallMockPayResultVO }> {
  const cartUrl = buildMpPageUrl(mpWebUrl, '/#/pages/cart/index', { tenantId });
  await mpPage.goto(cartUrl, { waitUntil: 'domcontentloaded' });
  const checkoutBtn = mpPage.getByTestId('cart-checkout-btn');
  await expect(checkoutBtn).toBeVisible({ timeout: 15_000 });

  const previewPromise = mpPage.waitForResponse(
    (resp) => resp.url().includes('/app/mall/orders/preview') && resp.request().method() === 'POST',
    { timeout: 20_000 },
  );
  const addressesPromise = mpPage.waitForResponse(
    (resp) => resp.url().includes('/app/mall/addresses') && resp.request().method() === 'GET',
    { timeout: 20_000 },
  );
  await checkoutBtn.click();
  await previewPromise;
  await addressesPromise;

  if (options.buyerRemark) {
    const remarkInput = mpPage.getByPlaceholder('填写配送偏好或其他备注信息');
    if (await remarkInput.isVisible().catch(() => false)) {
      await remarkInput.fill(options.buyerRemark);
    }
  }

  const createOrderPromise = mpPage.waitForResponse(
    (resp) =>
      resp.url().endsWith('/app/mall/orders') && resp.request().method() === 'POST',
    { timeout: 25_000 },
  );
  await mpPage.getByTestId('confirm-submit-order').click();
  const order = await unwrapResultResponse<MallOrderVO>(
    await createOrderPromise,
    'POST /app/mall/orders',
  );

  await mpPage.waitForURL((url) => url.hash.includes('/pages-mall/order/pay-result'), {
    timeout: 20_000,
  });
  const mockPayBtn = mpPage.getByTestId('pay-mock-confirm');
  await expect(mockPayBtn).toBeVisible({ timeout: 15_000 });

  const mockPayPromise = mpPage.waitForResponse(
    (resp) =>
      resp.url().includes(`/app/mall/orders/${order.orderNo}/mock-pay`) &&
      resp.request().method() === 'POST',
    { timeout: 25_000 },
  );
  await mockPayBtn.click();
  const mockPay = await unwrapResultResponse<MallMockPayResultVO>(
    await mockPayPromise,
    'POST /app/mall/orders/{orderNo}/mock-pay',
  );
  expect(mockPay.confirmed).toBe(true);
  expect(mockPay.orderStatus).toBe('PENDING_SHIP');
  await expect(mpPage.getByText('支付成功').first()).toBeVisible({ timeout: 15_000 });
  return { order, mockPay };
}

/**
 * 在手机视口 H5 售后申请页上传私有 PNG 凭证并提交退货退款申请，拦截并校验请求体仅提交相对 `evidenceKeys`。
 */
export async function applyReturnRefundWithEvidenceThroughUi(
  mpPage: Page,
  mpWebUrl: string,
  tenantId: string,
  orderNo: string,
  input: {
    reason: string;
    description?: string;
    evidencePngBuffer: Buffer;
  },
): Promise<{ afterSale: MallAfterSaleVO; submittedEvidenceKeys: string[] }> {
  const applyUrl = buildMpPageUrl(mpWebUrl, '/#/pages-mall/after-sale/apply', {
    tenantId,
    orderNo,
  });
  await mpPage.goto(applyUrl, { waitUntil: 'domcontentloaded' });
  await expect(mpPage.getByTestId('after-sale-apply-submit')).toBeVisible({ timeout: 15_000 });

  await mpPage.getByPlaceholder('点击上方快捷原因或手动输入具体原因').fill(input.reason);
  if (input.description) {
    await mpPage
      .getByPlaceholder('请补充描述商品问题或诉求细节，便于商家快速审核')
      .fill(input.description);
  }

  const uploadPromise = mpPage.waitForResponse(
    (resp) =>
      resp.url().includes('/app/mall/after-sales/evidence/upload') &&
      resp.request().method() === 'POST',
    { timeout: 25_000 },
  );
  const fileChooserPromise = mpPage.waitForEvent('filechooser', { timeout: 15_000 });
  await mpPage.getByTestId('after-sale-evidence-upload').click();
  const fileChooser = await fileChooserPromise;
  await fileChooser.setFiles({
    name: 'e2e-return-evidence.png',
    mimeType: 'image/png',
    buffer: input.evidencePngBuffer,
  });
  const uploadData = await unwrapResultResponse<{ objectKey: string; url: string }>(
    await uploadPromise,
    'POST /app/mall/after-sales/evidence/upload',
  );
  assertRelativeEvidenceKeysOnly([uploadData.objectKey], '私有凭证上传响应对象键');

  const applyRespPromise = mpPage.waitForResponse(
    (resp) =>
      resp.url().endsWith('/app/mall/after-sales') && resp.request().method() === 'POST',
    { timeout: 25_000 },
  );
  await mpPage.getByTestId('after-sale-apply-submit').click();
  const applyResp = await applyRespPromise;
  const reqBody = JSON.parse(applyResp.request().postData() ?? '{}') as {
    evidenceKeys?: unknown;
  };
  assertRelativeEvidenceKeysOnly(reqBody.evidenceKeys, 'H5 提交售后申请请求体 evidenceKeys');

  const afterSale = await unwrapResultResponse<MallAfterSaleVO>(
    applyResp,
    'POST /app/mall/after-sales',
  );
  expect(afterSale.afterSaleType).toBe('RETURN_REFUND');
  expect(afterSale.status).toBe('APPLIED');
  return {
    afterSale,
    submittedEvidenceKeys: reqBody.evidenceKeys as string[],
  };
}

/**
 * 在手机视口 H5 售后详情页回填退货物流信息并提交。
 */
export async function submitReturnLogisticsThroughUi(
  mpPage: Page,
  mpWebUrl: string,
  tenantId: string,
  afterSaleNo: string,
  input: { returnCompany: string; returnNo: string },
): Promise<MallAfterSaleVO> {
  const detailUrl = buildMpPageUrl(mpWebUrl, '/#/pages-mall/after-sale/detail', {
    tenantId,
    afterSaleNo,
  });
  await mpPage.goto(detailUrl, { waitUntil: 'domcontentloaded' });
  await expect(mpPage.getByTestId('after-sale-return-submit')).toBeVisible({ timeout: 15_000 });

  await mpPage.getByPlaceholder('请输入退货物流公司名称').fill(input.returnCompany);
  await mpPage.getByPlaceholder('请输入退货快递运单号').fill(input.returnNo);

  const submitPromise = mpPage.waitForResponse(
    (resp) =>
      resp.url().includes(`/app/mall/after-sales/${afterSaleNo}/return-logistics`) &&
      resp.request().method() === 'POST',
    { timeout: 20_000 },
  );
  await mpPage.getByTestId('after-sale-return-submit').click();
  const updated = await unwrapResultResponse<MallAfterSaleVO>(
    await submitPromise,
    'POST /app/mall/after-sales/{afterSaleNo}/return-logistics',
  );
  expect(updated.returnCompany).toBe(input.returnCompany);
  expect(updated.returnNo).toBe(input.returnNo);
  return updated;
}

/**
 * 在手机视口 H5 订单详情页点击「确认收货」并确认弹窗，断言主状态推进至 `COMPLETED`。
 */
export async function confirmOrderReceiveThroughUi(
  mpPage: Page,
  mpWebUrl: string,
  tenantId: string,
  orderNo: string,
): Promise<MallOrderVO> {
  const detailUrl = buildMpPageUrl(mpWebUrl, '/#/pages-mall/order/detail', {
    tenantId,
    orderNo,
  });
  await mpPage.goto(detailUrl, { waitUntil: 'domcontentloaded' });
  const confirmBtn = mpPage.getByTestId('order-confirm-receive-btn');
  await expect(confirmBtn).toBeVisible({ timeout: 15_000 });

  const receivePromise = mpPage.waitForResponse(
    (resp) =>
      resp.url().includes(`/app/mall/orders/${orderNo}/confirm-receive`) &&
      resp.request().method() === 'POST',
    { timeout: 20_000 },
  );
  await confirmBtn.click();

  const uniConfirm = mpPage.locator('.uni-modal__btn_primary:visible').first();
  if (await uniConfirm.isVisible({ timeout: 5_000 }).catch(() => false)) {
    await uniConfirm.click();
  } else {
    await mpPage.getByRole('button', { name: /确定|确认/ }).last().click();
  }

  const updated = await unwrapResultResponse<MallOrderVO>(
    await receivePromise,
    'POST /app/mall/orders/{orderNo}/confirm-receive',
  );
  expect(updated.status).toBe('COMPLETED');
  return updated;
}

/**
 * 在手机视口 H5 进入仅获授 `member` 扩展的门店首页，校验 `boot-config.mallEnabled=false` 并收敛回 2 栏纯会员底栏。
 */
export async function verifyMpDowngradeToPureMemberThroughUi(
  mpPage: Page,
  targetHomeUrl: string,
): Promise<void> {
  const mallRequestsAfterBoot: string[] = [];
  let bootSettled = false;
  const onRequest = (req: { url(): string }) => {
    if (bootSettled && req.url().includes('/app/mall/')) {
      mallRequestsAfterBoot.push(req.url());
    }
  };
  mpPage.on('request', onRequest);
  try {
    const bootRespPromise = mpPage.waitForResponse(
      (resp) => resp.url().includes('/app/auth/boot-config') && resp.request().method() === 'GET',
      { timeout: 25_000 },
    );
    await mpPage.goto(targetHomeUrl, { waitUntil: 'domcontentloaded' });
    const bootResp = await bootRespPromise;
    const bootBody = await unwrapResultResponse<{ mallEnabled: boolean }>(
      bootResp,
      'GET /app/auth/boot-config',
    );
    expect(bootBody.mallEnabled).toBe(false);
    bootSettled = true;

    await expect(mpPage.locator('.wd-tabbar-item')).toHaveCount(2, { timeout: 15_000 });
    const tabbarText = await mpPage.locator('.wd-tabbar').innerText();
    expect(tabbarText).toContain('首页');
    expect(tabbarText).toContain('我的');
    expect(tabbarText).not.toContain('分类');
    expect(tabbarText).not.toContain('购物车');
    expect(
      mallRequestsAfterBoot,
      `降级回纯会员壳态后严禁再发起 /app/mall/** 请求，实际观察到: ${mallRequestsAfterBoot.join(', ')}`,
    ).toHaveLength(0);
  } finally {
    mpPage.off('request', onRequest);
  }
}
