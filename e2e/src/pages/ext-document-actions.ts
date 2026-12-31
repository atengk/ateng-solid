import { expect, type Locator, type Page, type Response } from '@playwright/test';
import type { AdminLoginResponse } from '../clients/api-client';
import {
  fillTestIdInput,
  navigateMenuOrUrl,
  resolveInputLocator,
  waitForLoginConfigResponse,
  type AdminWebVariant,
} from './admin-actions';
import { unwrapResultResponse } from './org-ui-shared';

/**
 * `ext-document` 文档中心双端（`admin-web` 与 `admin-web-vben`）UI 动作辅助层：
 * 覆盖四页签巡检、模板上传/套打/批量弹窗开闭、双域印章合规警示与原图回显、
 * PDF 治理工作台与独立去密弹窗、双端差异化预览闭环（自研端 `/file-viewer/` 防 SPA 回退，
 * VBen 端原生 `<iframe>` Blob 预览）及二次治理联动跳转。
 *
 * @author Ateng
 * @since 2026-12-17
 */

async function closeActiveOverlay(page: Page, contentLocator?: Locator): Promise<void> {
  const elDrawerClose = page.locator('.el-drawer__close-btn:visible, .at-drawer__close-btn:visible').last();
  const elDialogClose = page.locator('.el-dialog__headerbtn:visible, .at-dialog__close-btn:visible').last();
  if (await elDrawerClose.isVisible().catch(() => false)) {
    await elDrawerClose.click();
  } else if (await elDialogClose.isVisible().catch(() => false)) {
    await elDialogClose.click();
  } else {
    const visibleDialog = page.locator('[role="dialog"]:visible').last();
    if (await visibleDialog.isVisible().catch(() => false)) {
      const ariaCloseBtn = visibleDialog
        .locator(
          'button[aria-label*="关闭"], button[aria-label*="Close" i], button[title="关闭"], button[title*="Close" i], .ant-modal-close',
        )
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
  if (
    await page
      .locator('[data-dismissable-drawer]:visible, .el-overlay.is-drawer:visible, .el-overlay-dialog:visible')
      .count()
  ) {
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
 * 面向启用 `ext-document` 场景通过真实登录页完成认证并进入工作台（不施加 `ext=off` 断言）。
 *
 * @param page    Playwright 页面实例
 * @param variant 目标管理端形态
 * @param creds   租户编码与账号凭据
 * @return 登录响应载荷
 */
export async function loginForDocumentThroughUi(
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
    throw new Error('ext-document E2E 用例需在 SOLID_AUTH_CAPTCHA_ENABLED=false 下执行');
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
    `${variant} 文档中心场景登录`,
  );
  await expect(page).toHaveURL(/\/dashboard/, { timeout: 15_000 });
  await expect(page.getByTestId('dashboard-page')).toBeVisible({ timeout: 10_000 });
  return auth;
}

/**
 * 导航至「文档中心」（63000 / `/ext/document`）并等待能力探测与模板分页首屏返回 200。
 *
 * @param page    Playwright 页面实例
 * @param variant 目标管理端形态
 */
export async function openExtDocumentPage(page: Page, variant: AdminWebVariant): Promise<void> {
  const capPromise = page.waitForResponse(
    (resp) =>
      resp.url().includes('/admin/ext/document/capabilities') && resp.request().method() === 'GET',
  );
  const tplPromise = page.waitForResponse(
    (resp) =>
      resp.url().includes('/admin/ext/document/templates/page') && resp.request().method() === 'GET',
  );
  await navigateMenuOrUrl(page, '文档中心', '/ext/document');
  expect((await capPromise).status(), `${variant} capabilities 探测应返回 200`).toBe(200);
  expect((await tplPromise).status(), `${variant} 模板列表首屏应返回 200`).toBe(200);
  await expect(page.getByTestId('ext-document-page')).toBeVisible();
  await expect(page.getByTestId('ext-document-tabs')).toBeVisible();
  await expect(page.getByTestId('ext-document-gotenberg-badge')).toBeVisible();
}

/**
 * 全量巡检文档中心四页签、抽屉弹窗开闭、印章原图预览、双端 PDF 预览及二次治理联动跳转。
 *
 * @param page    Playwright 页面实例
 * @param variant 目标管理端形态
 * @param params  待核验的模板、印章与 PDF 记录主键
 */
export async function verifyDocumentTabsAndUploadDrawersUi(
  page: Page,
  variant: AdminWebVariant,
  params: {
    templateId: string;
    sealId: string;
    pdfRecordId: string;
  },
): Promise<void> {
  // 1. 核验四页签标签均渲染可见
  for (const tabTestId of [
    'ext-document-tab-templates',
    'ext-document-tab-seals',
    'ext-document-tab-govern',
    'ext-document-tab-records',
  ]) {
    await expect(page.getByTestId(tabTestId)).toBeVisible();
  }

  // 2. 模板管理 Tab：表格、新增抽屉、套打与批量弹窗开闭
  await expect(page.getByTestId('doc-tpl-table')).toBeVisible();
  await page.getByTestId('doc-tpl-add-btn').click();
  const tplDrawer = page.getByTestId('doc-tpl-drawer');
  await expect(tplDrawer, `${variant} 模板新增抽屉应可见`).toBeVisible();
  await closeActiveOverlay(page, tplDrawer);

  const renderBtn = page.locator(`[data-testid="doc-tpl-render-btn-${params.templateId}"]:visible`).first();
  if (await renderBtn.isVisible().catch(() => false)) {
    await renderBtn.click();
    const renderDialog = page.getByTestId('doc-render-dialog');
    await expect(renderDialog, `${variant} 单份套打弹窗应可见`).toBeVisible();
    await expect(page.getByTestId('doc-render-submit-btn')).toBeVisible();
    await closeActiveOverlay(page, renderDialog);
  }

  const batchBtn = page.locator(`[data-testid="doc-tpl-batch-btn-${params.templateId}"]:visible`).first();
  if (await batchBtn.isVisible().catch(() => false)) {
    await batchBtn.click();
    const batchDialog = page.getByTestId('doc-batch-dialog');
    await expect(batchDialog, `${variant} 批量套打弹窗应可见`).toBeVisible();
    await closeActiveOverlay(page, batchDialog);
  }

  // 3. 视觉印章库 Tab：合规警示横幅、作用域切换、原图预览与新增抽屉
  const sealPagePromise = page.waitForResponse(
    (resp) =>
      resp.url().includes('/admin/ext/document/seals/page') && resp.request().method() === 'GET',
  );
  await page.getByTestId('ext-document-tab-seals').click();
  expect((await sealPagePromise).status(), `${variant} 印章列表加载应返回 200`).toBe(200);
  await expect(page.getByTestId('doc-seal-disclaimer')).toBeVisible();
  await expect(page.getByTestId('doc-seal-scope-tabs')).toBeVisible();
  await expect(page.getByTestId('doc-seal-table')).toBeVisible();
  await expect(
    page.locator(`[data-testid="doc-seal-preview-img-${params.sealId}"]:visible`).first(),
  ).toBeVisible();

  await page.getByTestId('doc-seal-add-btn').click();
  const sealDrawer = page.getByTestId('doc-seal-drawer');
  await expect(sealDrawer, `${variant} 印章新增抽屉应可见`).toBeVisible();
  await closeActiveOverlay(page, sealDrawer);

  // 4. PDF 治理工作台 Tab：源切换与独立去密弹窗开闭
  await page.getByTestId('ext-document-tab-govern').click();
  await expect(page.getByTestId('doc-govern-workbench')).toBeVisible();
  await expect(page.getByTestId('doc-govern-source-tabs')).toBeVisible();
  await expect(page.getByTestId('doc-govern-execute-btn')).toBeVisible();

  const openDecryptBtn = page.getByTestId('doc-govern-open-decrypt-btn');
  await expect(openDecryptBtn).toBeVisible();
  await openDecryptBtn.click();
  const decryptDialog = page.getByTestId('doc-govern-decrypt-dialog');
  await expect(decryptDialog, `${variant} 独立去密弹窗应可见`).toBeVisible();
  await closeActiveOverlay(page, decryptDialog);

  // 5. 生成与治理台账 Tab：双端差异化 PDF 预览闭环与二次治理联动
  const recordPagePromise = page.waitForResponse(
    (resp) =>
      resp.url().includes('/admin/ext/document/records/page') && resp.request().method() === 'GET',
  );
  await page.getByTestId('ext-document-tab-records').click();
  expect((await recordPagePromise).status(), `${variant} 归档台账加载应返回 200`).toBe(200);
  await expect(page.getByTestId('doc-record-table')).toBeVisible();

  const fileViewerAssetResponses: Array<{ url: string; contentType: string }> = [];
  const captureViewerAsset = (resp: Response): void => {
    if (resp.url().includes('/file-viewer/')) {
      fileViewerAssetResponses.push({
        url: resp.url(),
        contentType: resp.headers()['content-type'] ?? '',
      });
    }
  };
  page.on('response', captureViewerAsset);

  try {
    const previewStreamPromise = page.waitForResponse(
      (resp) =>
        resp.url().includes(`/admin/ext/document/records/${params.pdfRecordId}/preview`) &&
        resp.request().method() === 'GET',
    );
    await page
      .locator(`[data-testid="doc-record-preview-btn-${params.pdfRecordId}"]:visible`)
      .first()
      .click();
    const previewDialog = page.getByTestId('doc-preview-dialog');
    await expect(previewDialog, `${variant} 文档预览弹窗应可见`).toBeVisible();

    const previewStreamResp = await previewStreamPromise;
    expect(previewStreamResp.status(), `${variant} 文档同源预览流应返回 200`).toBe(200);

    if (variant === 'admin-web-vben') {
      const iframe = page.getByTestId('doc-preview-pdf-iframe');
      await expect(iframe, 'VBen 原生 PDF iframe 应挂载').toBeVisible({ timeout: 15_000 });
      await expect(iframe).toHaveAttribute('src', /^blob:/);
    } else {
      await page.waitForTimeout(800);
      for (const asset of fileViewerAssetResponses) {
        expect(
          asset.contentType.toLowerCase().includes('text/html'),
          `自研端静态资产 ${asset.url} 不得回退为 HTML (content-type=${asset.contentType})`,
        ).toBe(false);
      }
    }

    await closeActiveOverlay(page, previewDialog);
  } finally {
    page.off('response', captureViewerAsset);
  }

  // 6. 二次治理按钮联动切回治理工作台页签
  const regovernBtn = page
    .locator(`[data-testid="doc-record-regovern-btn-${params.pdfRecordId}"]:visible`)
    .first();
  if (await regovernBtn.isVisible().catch(() => false)) {
    await regovernBtn.click();
    await expect(page.getByTestId('doc-govern-workbench')).toBeVisible();
  }
}

/**
 * 在双轨管理端 `/ext/document` 模板抽屉中展开「本机打印预设」折叠区，配置纸张规格与最大打印次数并保存，
 * 断言 `PUT /admin/ext/document/templates/{id}` 成功落库返回对应 `printPreset`。
 *
 * @param page    已登录具备模板编辑权限的页面
 * @param variant 目标管理端形态（`admin-web` / `admin-web-vben`）
 * @param options 待编辑模板 ID、名称及目标打印预设参数
 * @return 更新后后端返回的模板详情
 */
export async function configureTemplatePrintPresetThroughUi(
  page: Page,
  variant: AdminWebVariant,
  options: {
    templateId: string;
    templateCode: string;
    paperSizeLabelRegex: RegExp;
    maxPrintCount: number;
  },
): Promise<{ printPreset?: { paperSize?: string | null; maxPrintCount?: number | null } | null }> {
  // 1. 确保停留在模板管理 Tab 并定位目标模板行
  await page.getByTestId('ext-document-tab-templates').click();
  const tplTable = page.getByTestId('doc-tpl-table');
  await expect(tplTable).toBeVisible({ timeout: 15_000 });

  const targetRow = tplTable.locator('tr').filter({ hasText: options.templateCode }).first();
  await expect(targetRow, `${variant} 模板列表应命中 ${options.templateCode}`).toBeVisible({
    timeout: 15_000,
  });

  // 2. 点击行内「配置」(admin-web) / 「编辑」(vben) 打开模板编辑抽屉
  const detailPromise = page
    .waitForResponse(
      (resp) =>
        resp.url().includes(`/admin/ext/document/templates/${options.templateId}`) &&
        resp.request().method() === 'GET',
      { timeout: 10_000 },
    )
    .catch(() => null);
  await targetRow.getByRole('button', { name: /^(?:配\s*置|编\s*辑)$/ }).first().click();
  await detailPromise;

  const drawer = page.getByTestId('doc-tpl-drawer');
  await expect(drawer, `${variant} 模板编辑抽屉应打开`).toBeVisible({ timeout: 15_000 });

  // 3. 展开折叠的「本机打印预设」区域并开启开关
  const presetSection = page.getByTestId('doc-tpl-print-preset-section');
  const isOpen = await presetSection.evaluate((el) => el.hasAttribute('open'));
  if (!isOpen) {
    await page.getByTestId('doc-tpl-print-preset-toggle').click();
  }
  await expect(page.getByTestId('doc-tpl-print-preset-body')).toBeVisible({ timeout: 10_000 });

  const enableHost = page.getByTestId('doc-tpl-print-preset-enabled');
  const alreadyChecked = await enableHost.evaluate((el) => {
    const inner = el.matches('[role="switch"], input[type="checkbox"]')
      ? el
      : el.querySelector('[role="switch"], input[type="checkbox"]');
    if (inner?.getAttribute('aria-checked') === 'true') return true;
    if (inner instanceof HTMLInputElement && inner.checked) return true;
    return el.classList.contains('is-checked') || el.classList.contains('ant-switch-checked');
  });
  if (!alreadyChecked) {
    await enableHost.click();
  }

  // 4. 选择纸张规格并填入打印次数硬上限
  const paperSelect = page.getByTestId('doc-tpl-print-paper-size');
  await expect(paperSelect).toBeVisible();
  await paperSelect.click();
  if (variant === 'admin-web') {
    await page
      .locator('.el-select-dropdown__item:visible')
      .filter({ hasText: options.paperSizeLabelRegex })
      .first()
      .click();
  } else {
    await page
      .locator('.ant-select-item-option')
      .filter({ hasText: options.paperSizeLabelRegex })
      .first()
      .click();
  }

  const maxCountInput = await resolveInputLocator(page, 'doc-tpl-print-max-count');
  await maxCountInput.fill(String(options.maxPrintCount));

  // 5. 点击保存并断言 PUT /templates/{id} 落库成功
  const saveRespPromise = page.waitForResponse(
    (resp) =>
      resp.url().includes(`/admin/ext/document/templates/${options.templateId}`) &&
      resp.request().method() === 'PUT',
  );
  const saveBtn =
    variant === 'admin-web'
      ? page.getByRole('button', { name: /保存配置|保\s*存/ }).last()
      : page.locator('[role="dialog"]:visible').last().getByRole('button', { name: /确\s*认|保\s*存/ }).last();
  await saveBtn.click();

  const updated = await unwrapResultResponse<{
    printPreset?: { paperSize?: string | null; maxPrintCount?: number | null } | null;
  }>(await saveRespPromise, `${variant} 保存模板打印预设`);
  await expect(drawer).toBeHidden({ timeout: 10_000 });
  return updated;
}

/**
 * 在双轨管理端 `/ext/document` 归档台账页签及详情抽屉中核验打印累计次数与末次打印时间回显。
 *
 * @param page    已登录具备文档记录查询权限的页面
 * @param variant 目标管理端形态（`admin-web` / `admin-web-vben`）
 * @param options 待核验记录 ID、预期打印次数与可选上限
 * @return 无返回值
 */
export async function verifyRecordPrintAuditInUi(
  page: Page,
  variant: AdminWebVariant,
  options: {
    recordId: string;
    expectedPrintCount: number;
    expectedMaxPrintCount?: number;
  },
): Promise<void> {
  // 1. 切换至「生成与治理台账」Tab 并等待记录分页接口刷新
  const recordPagePromise = page.waitForResponse(
    (resp) =>
      resp.url().includes('/admin/ext/document/records/page') && resp.request().method() === 'GET',
  );
  await page.getByTestId('ext-document-tab-records').click();
  expect((await recordPagePromise).status(), `${variant} 台账列表刷新应返回 200`).toBe(200);
  await expect(page.getByTestId('doc-record-table')).toBeVisible({ timeout: 15_000 });

  // 2. 断言表格行内打印次数与末次打印时间列均回显非空实值
  const rowCountCell = page.getByTestId(`doc-record-print-count-${options.recordId}`).first();
  const rowTimeCell = page.getByTestId(`doc-record-last-printed-at-${options.recordId}`).first();
  await expect(rowCountCell, `${variant} 台账列表应展示记录打印次数`).toBeVisible({
    timeout: 15_000,
  });
  await expect(rowCountCell).toContainText(`${options.expectedPrintCount} 次`);
  await expect(rowTimeCell).toBeVisible();
  const rowTimeText = (await rowTimeCell.innerText()).trim();
  expect(rowTimeText, `${variant} 台账列表末次打印时间不得为占位符 "--"`).not.toBe('--');
  expect(rowTimeText).toMatch(/\d{4}-\d{2}-\d{2}/);

  // 3. 点击该行「详情」按钮打开记录详情抽屉，核验 printCount / maxPrintCount / lastPrintedAt
  const targetRow = page
    .getByTestId('doc-record-table')
    .locator('tr')
    .filter({ has: page.getByTestId(`doc-record-print-count-${options.recordId}`) })
    .first();
  const detailRespPromise = page.waitForResponse(
    (resp) =>
      resp.url().includes(`/admin/ext/document/records/${options.recordId}`) &&
      resp.request().method() === 'GET',
  );
  await targetRow.getByRole('button', { name: /详\s*情/ }).first().click();
  expect((await detailRespPromise).status(), `${variant} 获取记录详情应返回 200`).toBe(200);

  const detailCount = page.getByTestId('doc-record-detail-print-count');
  const detailTime = page.getByTestId('doc-record-detail-last-printed-at');
  await expect(detailCount, `${variant} 详情抽屉应显示打印次数`).toBeVisible({ timeout: 15_000 });
  await expect(detailCount).toContainText(`${options.expectedPrintCount} 次`);
  if (options.expectedMaxPrintCount !== undefined) {
    await expect(detailCount).toContainText(`上限 ${options.expectedMaxPrintCount} 次`);
  }
  await expect(detailTime).toBeVisible();
  const detailTimeText = (await detailTime.innerText()).trim();
  expect(detailTimeText, `${variant} 详情抽屉末次打印时间不得为空占位`).not.toBe('--');
  expect(detailTimeText).toMatch(/\d{4}-\d{2}-\d{2}/);

  await closeActiveOverlay(page, detailCount);
}
