import { expect, request as playwrightRequest } from '@playwright/test';
import { SolidApiClient } from '../../src/clients/api-client';
import { ExtFileApiClient } from '../../src/clients/ext-file-api-client';
import { RbacApiClient } from '../../src/clients/rbac-api-client';
import { TenantGovernanceApi } from '../../src/clients/tenant-api-client';
import {
  buildValidMinimalPdfBytes,
  buildValidPngBytes,
} from '../../src/core/ext-file-rules';
import { test } from '../../src/fixtures/test-fixtures';
import { preflightTenantMode } from '../../src/pages/tenant-actions';
import {
  filterExtFileByNameThroughUi,
  loginExtThroughUi,
  openExtFilePageThroughUi,
} from '../../src/pages/ext-file-actions';

/**
 * 工单 #142 `ext-file` 前端长尾交互真实浏览器 E2E 补充闭环（`@ext-file` `@ext-file-longtail`）：
 * 1. 验证上传队列实时取消联动后端 `POST /admin/ext/file/upload/abort` 及取消后点击“重试”完成入库；
 * 2. 验证上传中途通过顶栏切换工作租户触发前端队列自动中止与告警横幅，并校验跨租户篡改 `uploadToken` 触发 `110004` 拦截；
 * 3. 验证 PDF 文件上传与内联 `iframe` 原生预览渲染；
 * 4. 验证列表选中超 50 条记录触发批量删除上限防呆提示且不向后端发送 `DELETE` 请求。
 *
 * @author Ateng
 * @since 2026-12-05
 */

const FILE_ENABLED_PACKAGE_MENU_IDS = [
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
  '51000',
  '51001',
  '51002',
  '51003',
  '51004',
];

async function switchPageSizeTo100(
  page: import('@playwright/test').Page,
  variant: 'admin-web' | 'admin-web-vben',
): Promise<void> {
  const pageRespPromise = page.waitForResponse(
    (resp) => {
      if (!resp.url().includes('/admin/ext/file/page') || resp.request().method() !== 'GET') {
        return false;
      }
      try {
        return Number(new URL(resp.url()).searchParams.get('size') ?? 0) === 100;
      } catch {
        return false;
      }
    },
    { timeout: 15_000 },
  );

  if (variant === 'admin-web') {
    const sizesTrigger = page.locator('.el-pagination__sizes .el-select').first();
    await expect(sizesTrigger).toBeVisible();
    await sizesTrigger.click();
    await page
      .locator('.el-select-dropdown__item:visible')
      .filter({ hasText: /100/ })
      .first()
      .click();
  } else {
    const sizesTrigger = page.locator('.vxe-pager--sizes').first();
    await expect(sizesTrigger).toBeVisible();
    await sizesTrigger.click();
    await page
      .locator('.vxe-select--panel .vxe-select-option, .vxe-pager--sizes-select-option')
      .filter({ hasText: /100/ })
      .first()
      .click();
  }

  const resp = await pageRespPromise;
  expect(resp.status()).toBe(200);
}

test.describe('ext-file 前端长尾交互真实浏览器验收 @ext-file @ext-file-longtail', () => {
  test('队列取消abort与重试、上传中途切租户中止与110004防线、PDF iframe预览及超50条防呆提示', async ({
    page,
    e2eConfig,
    targetVariant,
    api,
    registerCleanup,
  }) => {
    test.setTimeout(240_000);
    await preflightTenantMode(api, true);

    const reqCtx = await playwrightRequest.newContext();
    registerCleanup(async () => reqCtx.dispose());

    const superLogin = await api.login({
      tenantCode: '000000',
      username: e2eConfig.adminUsername,
      password: e2eConfig.adminPassword,
    });
    const superAdminApi = api.withAuth(superLogin.tokenValue, '0');
    registerCleanup(async () => {
      await superAdminApi.logout().catch(() => {});
    });

    const tenantApi = new TenantGovernanceApi(superAdminApi);
    const suffix = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    const pkgName = `e2e_lt_pkg_${suffix}`;
    const tenantCode = `e2e_lt_${suffix}`;
    const tenantName = `e2e_长尾测试租户_${suffix}`;
    const tenantAdminUsername = `e2e_ltadm_${suffix}`;
    const tenantAdminPassword = `ExtLt#${Date.now().toString(36).slice(-4)}Az`;

    let packageDeleted = false;
    let tenantDeleted = false;
    const createdFileIds: string[] = [];

    const packageId = await tenantApi.createTestPackage({
      packageName: pkgName,
      menuIds: FILE_ENABLED_PACKAGE_MENU_IDS,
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

    const tenantCtx = await playwrightRequest.newContext();
    registerCleanup(async () => tenantCtx.dispose());
    const rawTenantClient = new SolidApiClient(tenantCtx, e2eConfig.apiBaseUrl);
    const tenantLogin = await rawTenantClient.login({
      tenantCode,
      username: tenantAdminUsername,
      password: tenantAdminPassword,
    });
    const tenantApiClient = rawTenantClient.withAuth(tenantLogin.tokenValue, tenantId);
    const tenantExtApi = new ExtFileApiClient(tenantApiClient, tenantCtx, e2eConfig.apiBaseUrl);

    registerCleanup(async () => {
      while (createdFileIds.length > 0) {
        const batch = createdFileIds.splice(0, 50);
        await tenantExtApi.deleteFiles(batch).catch(() => {});
      }
      await tenantApiClient.logout().catch(() => {});
      if (!tenantDeleted) {
        await tenantApi.deleteTestTenants([tenantId], [tenantCode]);
      }
    });

    // 确保新建测试租户下 tenant_admin 角色具备 51000~51004 菜单权限
    const superInTenantApi = api.withAuth(superLogin.tokenValue, tenantId);
    const tenantRbac = new RbacApiClient(superInTenantApi);
    const rolePage = await tenantRbac.pageRoles({ roleKey: 'tenant_admin' });
    const tenantAdminRole = rolePage.records.find((r) => r.roleKey === 'tenant_admin');
    expect(tenantAdminRole).toBeDefined();
    await superInTenantApi.call<void>('PUT', '/admin/system/role', {
      data: {
        id: tenantAdminRole!.id,
        roleName: tenantAdminRole!.roleName,
        roleKey: tenantAdminRole!.roleKey,
        sort: tenantAdminRole!.sort ?? 1,
        status: tenantAdminRole!.status ?? 0,
        menuCheckStrictly: true,
        menuIds: FILE_ENABLED_PACKAGE_MENU_IDS,
      },
    });

    // -------------------------------------------------------------------------
    // 1. 平台超管登录并验证“上传中途切换工作租户 -> 自动中止 & 告警”及“跨租户 uploadToken 110004”
    // -------------------------------------------------------------------------
    await loginExtThroughUi(
      page,
      targetVariant,
      { tenantCode: '000000', username: e2eConfig.adminUsername, password: e2eConfig.adminPassword },
      { expectExtFileOn: true, expectExtFileMenu: true },
    );
    await openExtFilePageThroughUi(page, { expectInitialFetch: true });

    await page.getByTestId('ext-file-upload-btn').click();
    const uploadBodyTestId =
      targetVariant === 'admin-web' ? 'ext-file-upload-dialog-body' : 'ext-file-upload-body';
    await expect(page.getByTestId(uploadBodyTestId)).toBeVisible();

    let releaseHeldUpload: (() => void) | null = null;
    let holdTriggered = false;
    const holdUploadHandler = async (route: import('@playwright/test').Route) => {
      const req = route.request();
      if (req.method() === 'PUT' && !holdTriggered) {
        holdTriggered = true;
        await new Promise<void>((resolve) => {
          releaseHeldUpload = resolve;
        });
      }
      await route.continue().catch(() => {});
    };
    await page.route('**/admin/ext/file/upload/proxy/**', holdUploadHandler);

    const fileInput =
      targetVariant === 'admin-web'
        ? page.getByTestId('ext-file-upload-native-input')
        : page.locator('[data-testid="ext-file-upload-dragger"] input[type="file"]').first();

    const abortRespOnTenantSwitch = page.waitForResponse(
      (resp) =>
        resp.url().includes('/admin/ext/file/upload/abort') && resp.request().method() === 'POST',
    );
    await fileInput.setInputFiles({
      name: `e2e_lt_tenant_hold_${suffix}.png`,
      mimeType: 'image/png',
      buffer: buildValidPngBytes(),
    });
    await expect.poll(() => holdTriggered, { timeout: 15_000 }).toBe(true);
    await expect(page.locator('[data-testid^="ext-file-upload-task-"]').first()).toContainText(
      /上传/,
    );

    // 触发顶栏切租户至已开通 ext-file 的测试租户（上传模态弹窗存在遮罩，经由真实 DOM 按钮点击驱动 TenantSwitcher 与 Pinia 联动）
    const triggerEl = page.getByTestId('tenant-switch-trigger');
    await triggerEl.evaluate((el: HTMLElement) => el.click());
    const targetOption = page.getByTestId(`tenant-option-${tenantId}`);
    await expect(targetOption).toBeAttached({ timeout: 10_000 });
    await targetOption.evaluate((el: HTMLElement) => el.click());

    const abortRespSwitch = await abortRespOnTenantSwitch;
    expect(abortRespSwitch.status()).toBe(200);
    const abortSwitchEnvelope = (await abortRespSwitch.json()) as { code: number; msg?: string };
    expect(
      abortSwitchEnvelope.code,
      `切租户后带新 X-Tenant-Id 中止旧会话应触发后端 110004 拦截，实际: ${JSON.stringify(abortSwitchEnvelope)}`,
    ).toBe(110004);
    await expect(page.getByTestId('tenant-observe-banner')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId(uploadBodyTestId)).toBeHidden({ timeout: 10_000 });

    if (releaseHeldUpload) {
      (releaseHeldUpload as () => void)();
      releaseHeldUpload = null;
    }
    await page.unroute('**/admin/ext/file/upload/proxy/**', holdUploadHandler).catch(() => {});

    // 后端跨租户会话劫持防线：租户 0 初始化的 uploadToken 切换 X-Tenant-Id 到测试租户确认必须返回 110004
    const superExtApi = new ExtFileApiClient(superAdminApi, reqCtx, e2eConfig.apiBaseUrl);
    const crossTenantInit = await superExtApi.initUpload({
      originalName: `e2e_cross_tenant_${suffix}.txt`,
      fileSize: 16,
      contentType: 'text/plain',
    });
    const superAsTargetTenantApi = api.withAuth(superLogin.tokenValue, tenantId);
    const crossTenantConfirmErr = await superAsTargetTenantApi.callExpectBizError<unknown>(
      'POST',
      '/admin/ext/file/upload/confirm',
      [110004],
      { data: { uploadToken: crossTenantInit.uploadToken } },
    );
    expect(crossTenantConfirmErr.code).toBe(110004);
    await superExtApi.abortUpload(crossTenantInit.uploadToken).catch(() => {});

    // -------------------------------------------------------------------------
    // 2. 使用测试租户登录并验证：队列取消 /upload/abort + 重试入库
    // -------------------------------------------------------------------------
    await page.evaluate(() => localStorage.clear());
    await loginExtThroughUi(
      page,
      targetVariant,
      { tenantCode, username: tenantAdminUsername, password: tenantAdminPassword },
      { expectExtFileOn: true, expectExtFileMenu: true },
    );
    await openExtFilePageThroughUi(page, { expectInitialFetch: true });

    await page.getByTestId('ext-file-upload-btn').click();
    await expect(page.getByTestId(uploadBodyTestId)).toBeVisible();

    let releaseCancelUpload: (() => void) | null = null;
    let cancelHoldReached = false;
    const cancelHoldHandler = async (route: import('@playwright/test').Route) => {
      const req = route.request();
      if (req.method() === 'PUT' && !cancelHoldReached) {
        cancelHoldReached = true;
        await new Promise<void>((resolve) => {
          releaseCancelUpload = resolve;
        });
      }
      await route.continue().catch(() => {});
    };
    await page.route('**/admin/ext/file/upload/proxy/**', cancelHoldHandler);

    const cancelRetryName = `e2e_lt_cancel_retry_${suffix}.png`;
    const abortRequestPromise = page.waitForResponse(
      (resp) =>
        resp.url().includes('/admin/ext/file/upload/abort') && resp.request().method() === 'POST',
    );
    await fileInput.setInputFiles({
      name: cancelRetryName,
      mimeType: 'image/png',
      buffer: buildValidPngBytes(),
    });
    await expect.poll(() => cancelHoldReached, { timeout: 15_000 }).toBe(true);

    const cancelBtn =
      targetVariant === 'admin-web'
        ? page.locator('[data-testid^="ext-file-upload-cancel-"]').first()
        : page.getByTestId('ext-file-upload-cancel').first();
    await expect(cancelBtn).toBeVisible();
    await cancelBtn.click();

    const abortResp = await abortRequestPromise;
    expect(abortResp.status()).toBe(200);
    await expect(page.locator('[data-testid^="ext-file-upload-task-"]').first()).toContainText(
      /已(?:手动)?取消/,
    );

    if (releaseCancelUpload) {
      (releaseCancelUpload as () => void)();
      releaseCancelUpload = null;
    }
    await page.unroute('**/admin/ext/file/upload/proxy/**', cancelHoldHandler).catch(() => {});

    const retryConfirmPromise = page.waitForResponse(
      (resp) =>
        resp.url().includes('/admin/ext/file/upload/confirm') && resp.request().method() === 'POST',
    );
    const retryBtn =
      targetVariant === 'admin-web'
        ? page.locator('[data-testid^="ext-file-upload-retry-"]').first()
        : page.getByTestId('ext-file-upload-retry').first();
    await expect(retryBtn).toBeVisible();
    await retryBtn.click();

    const retryConfirmResp = await retryConfirmPromise;
    expect(retryConfirmResp.status()).toBe(200);
    const retryEnvelope = (await retryConfirmResp.json()) as {
      code: number;
      data: { id: string };
    };
    expect(retryEnvelope.code).toBe(200);
    createdFileIds.push(retryEnvelope.data.id);

    await expect(page.locator('[data-testid^="ext-file-upload-task-"]').first()).toContainText(
      /完成/,
    );

    // -------------------------------------------------------------------------
    // 3. 在当前弹窗继续上传 PDF 文件，验证 PDF iframe 原生预览
    // -------------------------------------------------------------------------
    const pdfName = `e2e_lt_doc_${suffix}.pdf`;
    const pdfConfirmPromise = page.waitForResponse(
      (resp) =>
        resp.url().includes('/admin/ext/file/upload/confirm') && resp.request().method() === 'POST',
    );
    await fileInput.setInputFiles({
      name: pdfName,
      mimeType: 'application/pdf',
      buffer: buildValidMinimalPdfBytes(),
    });
    const pdfConfirmResp = await pdfConfirmPromise;
    expect(pdfConfirmResp.status()).toBe(200);
    const pdfEnvelope = (await pdfConfirmResp.json()) as {
      code: number;
      data: { id: string };
    };
    expect(pdfEnvelope.code).toBe(200);
    createdFileIds.push(pdfEnvelope.data.id);

    // 关闭上传弹窗
    const uploadDialog = page
      .locator(targetVariant === 'admin-web' ? '.el-dialog' : '[role="dialog"], .ant-modal')
      .filter({ has: page.getByTestId(uploadBodyTestId) })
      .last();
    await uploadDialog.getByRole('button', { name: /关\s*闭/ }).first().click();
    await expect(page.getByTestId(uploadBodyTestId)).toBeHidden();

    const pdfPage = await filterExtFileByNameThroughUi(page, pdfName);
    const pdfRecord = pdfPage.records.find((item) => item.originalName === pdfName);
    expect(pdfRecord).toBeDefined();

    const pdfAccessRespPromise = page.waitForResponse(
      (resp) =>
        resp.url().includes(`/admin/ext/file/${pdfRecord!.id}/access-url`) &&
        resp.request().method() === 'GET',
    );
    if (targetVariant === 'admin-web') {
      await page.getByTestId(`ext-file-preview-btn-${pdfRecord!.id}`).click();
    } else {
      const row = page.locator('.vxe-body--row').filter({ hasText: pdfName }).first();
      await row.getByTestId('ext-file-row-preview').click();
    }
    expect((await pdfAccessRespPromise).status()).toBe(200);

    const pdfIframeTestId =
      targetVariant === 'admin-web' ? 'ext-file-pdf-preview' : 'ext-file-preview-pdf';
    const pdfIframe = page.getByTestId(pdfIframeTestId);
    await expect(pdfIframe).toBeVisible();
    await expect(pdfIframe).toHaveAttribute('src', /^(https?:\/\/|\/storage\/local\/download)/);

    const previewDialog = page
      .locator(targetVariant === 'admin-web' ? '.el-dialog' : '[role="dialog"], .ant-modal')
      .filter({ has: page.getByTestId('ext-file-preview-body') })
      .last();
    await previewDialog.getByRole('button', { name: /关\s*闭/ }).first().click();
    await expect(page.getByTestId('ext-file-preview-body')).toBeHidden();

    // -------------------------------------------------------------------------
    // 4. 造 51 条轻量文件记录，切至 100 条/页全选触发 >50 条防呆提示且零 DELETE 请求
    // -------------------------------------------------------------------------
    const batchPrefix = `e2e_limit_${suffix}`;
    const sampleBytes = Buffer.from('limit_check_payload\n', 'utf8');
    const createIndexes = Array.from({ length: 51 }, (_, idx) => idx + 1);
    for (let i = 0; i < createIndexes.length; i += 6) {
      const chunkIndexes = createIndexes.slice(i, i + 6);
      const uploadedBatch = await Promise.all(
        chunkIndexes.map((idx) =>
          tenantExtApi.uploadFileComplete({
            fileName: `${batchPrefix}_${String(idx).padStart(2, '0')}.txt`,
            contentType: 'text/plain',
            bytes: sampleBytes,
            accessLevel: 'PRIVATE',
            auth: { token: tenantLogin.tokenValue, tenantId },
          }),
        ),
      );
      for (const item of uploadedBatch) {
        createdFileIds.push(item.file.id);
      }
    }

    await switchPageSizeTo100(page, targetVariant);
    const filtered51 = await filterExtFileByNameThroughUi(page, batchPrefix);
    expect(Number(filtered51.total)).toBe(51);

    let deleteCalled = false;
    const trackDelete = (req: import('@playwright/test').Request) => {
      if (req.url().includes('/admin/ext/file/') && req.method() === 'DELETE') {
        deleteCalled = true;
      }
    };
    page.on('request', trackDelete);

    try {
      if (targetVariant === 'admin-web') {
        const headerCheckbox = page.locator('.el-table__header-wrapper .el-checkbox').first();
        await expect(headerCheckbox).toBeVisible();
        await headerCheckbox.click();
      } else {
        const headerCheckbox = page
          .locator('.vxe-header--row .vxe-checkbox--icon:visible')
          .first();
        await expect(headerCheckbox).toBeVisible();
        await headerCheckbox.click();
      }

      const batchDeleteBtn = page.getByTestId('ext-file-batch-delete-btn');
      await expect(batchDeleteBtn).toBeEnabled();
      await batchDeleteBtn.click();

      await expect(page.getByText(/最多.*50|50\s*个/).first()).toBeVisible({ timeout: 10_000 });
      expect(deleteCalled, '超 50 条防呆触发时严禁发起任何 DELETE 请求').toBe(false);
    } finally {
      page.off('request', trackDelete);
    }

    // 清理临时上传记录与租户/套餐
    while (createdFileIds.length > 0) {
      const batch = createdFileIds.splice(0, 50);
      await tenantExtApi.deleteFiles(batch);
    }
    await tenantApiClient.logout().catch(() => {});
    await tenantApi.deleteTestTenants([tenantId], [tenantCode]);
    tenantDeleted = true;
    await tenantApi.deletePackages([packageId]);
    packageDeleted = true;
  });
});
