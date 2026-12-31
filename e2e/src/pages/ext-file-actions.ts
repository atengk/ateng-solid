import { expect, type Page } from '@playwright/test';
import type {
  AdminLoginResponse,
  AdminProfileResponse,
  PageResult,
  ResultEnvelope,
  RouteMenuResponse,
  SolidApiClient,
} from '../clients/api-client';
import type { ExtFileVO, FileAccessUrlVO } from '../clients/ext-file-api-client';
import {
  assertAdminProfileExtFileOn,
  assertExtFileAccessUrlContract,
  assertMenuTreeExcludesExtFile,
  assertMenuTreeHasExtFile,
  type ExtFileAccessLevel,
} from '../core/ext-file-rules';
import {
  assertLoginExtOffUiClean,
  fillTestIdInput,
  navigateMenuOrUrl,
  resolveInputLocator,
  waitForLoginConfigResponse,
  type AdminWebVariant,
} from './admin-actions';

/**
 * 双轨管理端 `ext-file` 扩展交互适配器：
 * 封装开启态登录校验、附件页面导航/检索/上传/安全预览/复制提示/批量删除及个人头像 2MB 拦截动作。
 *
 * @author Ateng
 * @since 2026-12-04
 */

export interface ExtLoginUiResult {
  auth: AdminLoginResponse;
  profile: AdminProfileResponse;
  routes: RouteMenuResponse[];
}

export async function loginExtThroughUi(
  page: Page,
  variant: AdminWebVariant,
  creds: { tenantCode?: string; username: string; password: string },
  options: {
    expectExtFileOn: boolean;
    expectExtFileMenu: boolean;
  },
): Promise<ExtLoginUiResult> {
  const loginConfig = await waitForLoginConfigResponse(page, () => page.goto('/login'), false);
  if (loginConfig.captchaEnabled) {
    throw new Error('ext-file 用例需在 SOLID_AUTH_CAPTCHA_ENABLED=false 下执行');
  }
  await assertLoginExtOffUiClean(page);
  expect(
    loginConfig.loginExtensions ?? [],
    `${variant} 登录前置配置不应暴露后台非登录扩展 ext-file`,
  ).toEqual([]);

  if (loginConfig.tenantEnabled && creds.tenantCode) {
    await fillTestIdInput(page, 'login-tenant-input', creds.tenantCode);
  }
  await fillTestIdInput(page, 'login-username-input', creds.username);
  await fillTestIdInput(page, 'login-password-input', creds.password);

  const loginRespPromise = page.waitForResponse(
    (resp) => resp.url().includes('/admin/auth/login') && resp.request().method() === 'POST',
  );
  const infoRespPromise = page.waitForResponse(
    (resp) => resp.url().includes('/admin/auth/info') && resp.request().method() === 'GET',
  );
  const routesRespPromise = page.waitForResponse(
    (resp) => resp.url().includes('/admin/auth/routes') && resp.request().method() === 'GET',
  );

  await page.getByTestId('login-submit-btn').click();

  const loginResp = await loginRespPromise;
  expect(loginResp.status()).toBe(200);
  const loginEnvelope = (await loginResp.json()) as ResultEnvelope<AdminLoginResponse>;
  expect(loginEnvelope.code, `${variant} 登录失败: ${loginEnvelope.msg}`).toBe(200);

  const infoResp = await infoRespPromise;
  expect(infoResp.status()).toBe(200);
  const infoEnvelope = (await infoResp.json()) as ResultEnvelope<AdminProfileResponse>;
  expect(infoEnvelope.code).toBe(200);
  if (options.expectExtFileOn) {
    assertAdminProfileExtFileOn(infoEnvelope.data, `${variant} 登录后 /admin/auth/info`);
  } else {
    expect(infoEnvelope.data.enabledExtensions ?? []).not.toContain('file');
  }

  const routesResp = await routesRespPromise;
  expect(routesResp.status()).toBe(200);
  const routesEnvelope = (await routesResp.json()) as ResultEnvelope<RouteMenuResponse[]>;
  expect(routesEnvelope.code).toBe(200);
  const routes = routesEnvelope.data ?? [];
  if (options.expectExtFileMenu) {
    assertMenuTreeHasExtFile(routes, `${variant} 登录后 /admin/auth/routes`);
  } else {
    assertMenuTreeExcludesExtFile(routes, `${variant} 登录后 /admin/auth/routes`);
  }

  await expect(page).toHaveURL(/\/dashboard/);
  await expect(page.getByTestId('dashboard-page')).toBeVisible();
  return { auth: loginEnvelope.data, profile: infoEnvelope.data, routes };
}

export async function openExtFilePageThroughUi(
  page: Page,
  options?: { expectInitialFetch?: boolean },
): Promise<PageResult<ExtFileVO> | undefined> {
  const pageRespPromise = options?.expectInitialFetch
    ? page.waitForResponse(
        (resp) => resp.url().includes('/admin/ext/file/page') && resp.request().method() === 'GET',
      )
    : undefined;
  await navigateMenuOrUrl(page, '文件管理', '/ext/file');
  await expect(page.getByTestId('ext-file-page')).toBeVisible({ timeout: 20_000 });
  if (!pageRespPromise) {
    return undefined;
  }
  const pageResp = await pageRespPromise;
  expect(pageResp.status()).toBe(200);
  const envelope = (await pageResp.json()) as ResultEnvelope<PageResult<ExtFileVO>>;
  expect(envelope.code, `进入文件管理页列表查询失败: ${envelope.msg}`).toBe(200);
  return envelope.data;
}

export async function filterExtFileByNameThroughUi(
  page: Page,
  fileName: string,
): Promise<PageResult<ExtFileVO>> {
  const nameInput = await resolveInputLocator(page, 'ext-file-query-name');
  await nameInput.fill(fileName);
  const pageRespPromise = page.waitForResponse(
    (resp) => {
      if (!resp.url().includes('/admin/ext/file/page') || resp.request().method() !== 'GET') {
        return false;
      }
      try {
        return new URL(resp.url()).searchParams.get('originalName') === fileName;
      } catch {
        return true;
      }
    },
  );
  const searchBtn = page
    .locator('main')
    .getByRole('button', { name: /^(?:查\s*询|搜\s*索)$/ })
    .first();
  if (await searchBtn.isVisible().catch(() => false)) {
    await expect(searchBtn).toBeEnabled();
    await searchBtn.click();
  } else {
    await nameInput.press('Enter');
  }
  const pageResp = await pageRespPromise;
  expect(pageResp.status()).toBe(200);
  const envelope = (await pageResp.json()) as ResultEnvelope<PageResult<ExtFileVO>>;
  expect(envelope.code).toBe(200);
  return envelope.data;
}

async function selectUploadAccessLevel(
  page: Page,
  variant: AdminWebVariant,
  accessLevel: ExtFileAccessLevel,
): Promise<void> {
  const trigger = page.getByTestId('ext-file-upload-access-level');
  await trigger.click();
  const labelRegex = accessLevel === 'PUBLIC' ? /公开/ : /私有/;
  if (variant === 'admin-web') {
    await page
      .locator('.el-select-dropdown__item:visible')
      .filter({ hasText: labelRegex })
      .first()
      .click();
  } else {
    await page
      .locator('.ant-select-item-option')
      .filter({ hasText: labelRegex })
      .first()
      .click();
  }
}

async function closeModalByBodyTestId(
  page: Page,
  variant: AdminWebVariant,
  bodyTestId: string,
): Promise<void> {
  const dialogSelector =
    variant === 'admin-web' ? '.el-dialog' : '[role="dialog"], .ant-modal';
  const dialogRoot = page
    .locator(dialogSelector)
    .filter({ has: page.getByTestId(bodyTestId) })
    .last();

  const closeBtn = dialogRoot.getByRole('button', { name: /关\s*闭/ }).first();
  if (await closeBtn.isVisible().catch(() => false)) {
    await closeBtn.click();
  } else {
    await dialogRoot
      .locator(
        variant === 'admin-web'
          ? '.el-dialog__headerbtn'
          : 'button[aria-label="Close"], .ant-modal-close',
      )
      .first()
      .click();
  }
  await expect(page.getByTestId(bodyTestId)).toBeHidden({ timeout: 10_000 });
}

async function closeUploadDialog(page: Page, variant: AdminWebVariant): Promise<void> {
  const bodyTestId =
    variant === 'admin-web' ? 'ext-file-upload-dialog-body' : 'ext-file-upload-body';
  await closeModalByBodyTestId(page, variant, bodyTestId);
}

export async function uploadFileThroughUi(
  page: Page,
  variant: AdminWebVariant,
  options: {
    fileName: string;
    mimeType: string;
    bytes: Buffer;
    accessLevel?: ExtFileAccessLevel;
    bizType?: string;
    remark?: string;
    expectRejectedCodes?: readonly number[];
  },
): Promise<{ file?: ExtFileVO; rejectedEnvelope?: ResultEnvelope<unknown> }> {
  await page.getByTestId('ext-file-upload-btn').click();
  const bodyTestId =
    variant === 'admin-web' ? 'ext-file-upload-dialog-body' : 'ext-file-upload-body';
  await expect(page.getByTestId(bodyTestId)).toBeVisible();

  if (options.accessLevel) {
    await selectUploadAccessLevel(page, variant, options.accessLevel);
  }
  if (options.bizType) {
    const bizInput = await resolveInputLocator(page, 'ext-file-upload-biz-type');
    await bizInput.fill(options.bizType);
  }
  if (options.remark) {
    const remarkInput = await resolveInputLocator(page, 'ext-file-upload-remark');
    await remarkInput.fill(options.remark);
  }

  const fileInput =
    variant === 'admin-web'
      ? page.getByTestId('ext-file-upload-native-input')
      : page.locator('[data-testid="ext-file-upload-dragger"] input[type="file"]').first();

  let initPayload: ResultEnvelope<unknown> | undefined;
  let failedProxyPayload: ResultEnvelope<unknown> | undefined;
  let confirmPayload: ResultEnvelope<ExtFileVO> | undefined;
  const captureUploadResponses = async (resp: import('@playwright/test').Response) => {
    const method = resp.request().method();
    if (method === 'POST' && resp.url().includes('/admin/ext/file/upload/init')) {
      expect(resp.status()).toBe(200);
      initPayload = (await resp.json()) as ResultEnvelope<unknown>;
    } else if (method === 'PUT' && resp.url().includes('/admin/ext/file/upload/proxy/')) {
      expect(resp.status()).toBe(200);
      const body = (await resp.json()) as ResultEnvelope<unknown>;
      if (body.code !== 200) {
        failedProxyPayload = body;
      }
    } else if (method === 'POST' && resp.url().includes('/admin/ext/file/upload/confirm')) {
      expect(resp.status()).toBe(200);
      confirmPayload = (await resp.json()) as ResultEnvelope<ExtFileVO>;
    }
  };
  page.on('response', captureUploadResponses);

  try {
    await fileInput.setInputFiles({
      name: options.fileName,
      mimeType: options.mimeType,
      buffer: options.bytes,
    });

    await expect.poll(() => initPayload, { timeout: 30_000 }).toBeDefined();
    if (initPayload!.code !== 200) {
      if (options.expectRejectedCodes !== undefined) {
        expect(options.expectRejectedCodes).toContain(initPayload!.code);
        await closeUploadDialog(page, variant);
        return { rejectedEnvelope: initPayload };
      }
      throw new Error(`上传初始化意外失败 (${initPayload!.code}): ${initPayload!.msg}`);
    }

    await expect
      .poll(() => confirmPayload ?? failedProxyPayload, { timeout: 60_000 })
      .toBeDefined();

    if (failedProxyPayload) {
      if (options.expectRejectedCodes !== undefined) {
        expect(options.expectRejectedCodes).toContain(failedProxyPayload.code);
        await expect(page.locator('[data-testid^="ext-file-upload-task-"]').first()).toContainText(
          /失败|已拒绝/,
        );
        await expect(page.locator('[data-testid^="ext-file-upload-retry"]').first()).toBeVisible();
        await closeUploadDialog(page, variant);
        return { rejectedEnvelope: failedProxyPayload };
      }
      throw new Error(`上传代理意外失败 (${failedProxyPayload.code}): ${failedProxyPayload.msg}`);
    }

    const confirmEnvelope = confirmPayload!;

    if (options.expectRejectedCodes !== undefined) {
      expect(
        options.expectRejectedCodes,
        `预期上传确认被拦截返回 ${JSON.stringify(options.expectRejectedCodes)}，实际为 ${confirmEnvelope.code}`,
      ).toContain(confirmEnvelope.code);
      await expect(page.locator('[data-testid^="ext-file-upload-task-"]').first()).toContainText(
        /失败|已拒绝/,
      );
      await expect(page.locator('[data-testid^="ext-file-upload-retry"]').first()).toBeVisible();
      await closeUploadDialog(page, variant);
      return { rejectedEnvelope: confirmEnvelope };
    }

    expect(
      confirmEnvelope.code,
      `上传确认失败 (${confirmEnvelope.code}): ${confirmEnvelope.msg}`,
    ).toBe(200);
    const uploaded = confirmEnvelope.data;
    const postCloseRefreshPromise = page
      .waitForResponse(
        (resp) => resp.url().includes('/admin/ext/file/page') && resp.request().method() === 'GET',
        { timeout: 5_000 },
      )
      .catch(() => null);
    await closeUploadDialog(page, variant);
    await postCloseRefreshPromise;
    await filterExtFileByNameThroughUi(page, uploaded.originalName);
    await expect(page.getByText(uploaded.originalName).first()).toBeVisible();
    return { file: uploaded };
  } finally {
    page.off('response', captureUploadResponses);
  }
}

export async function verifyCopyUrlAndToastThroughUi(
  page: Page,
  variant: AdminWebVariant,
  file: ExtFileVO,
  expectedPublicBaseUrl: string,
): Promise<FileAccessUrlVO> {
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']).catch(() => {});

  const accessRespPromise = page.waitForResponse(
    (resp) =>
      resp.url().includes(`/admin/ext/file/${file.id}/access-url`) &&
      resp.request().method() === 'GET',
  );

  if (variant === 'admin-web') {
    await page.getByTestId(`ext-file-copy-btn-${file.id}`).click();
  } else {
    const row = page.locator('.vxe-body--row').filter({ hasText: file.originalName }).first();
    await row.getByTestId('ext-file-row-copy').click();
  }

  const accessResp = await accessRespPromise;
  expect(accessResp.status()).toBe(200);
  const envelope = (await accessResp.json()) as ResultEnvelope<FileAccessUrlVO>;
  expect(envelope.code).toBe(200);

  assertExtFileAccessUrlContract(envelope.data, {
    accessLevel: file.accessLevel,
    expectedPublicBaseUrl,
    storageType: file.storageType,
  });

  if (envelope.data.urlType === 'PUBLIC_DIRECT') {
    await expect(page.getByText(/已复制公开直链（永久有效）/).first()).toBeVisible();
  } else {
    await expect(page.getByText(/已复制临时访问链接/).first()).toBeVisible();
  }
  return envelope.data;
}

export async function verifyPreviewThroughUi(
  page: Page,
  variant: AdminWebVariant,
  file: ExtFileVO,
  kind: 'image' | 'text',
  expectedTextMarker?: string,
): Promise<void> {
  const previewRespPromise =
    kind === 'text'
      ? page.waitForResponse(
          (resp) =>
            resp.url().includes(`/admin/ext/file/${file.id}/text-preview`) &&
            resp.request().method() === 'GET',
        )
      : page.waitForResponse(
          (resp) =>
            resp.url().includes(`/admin/ext/file/${file.id}/access-url`) &&
            resp.request().method() === 'GET',
        );

  if (variant === 'admin-web') {
    await page.getByTestId(`ext-file-preview-btn-${file.id}`).click();
  } else {
    const row = page.locator('.vxe-body--row').filter({ hasText: file.originalName }).first();
    await row.getByTestId('ext-file-row-preview').click();
  }

  const previewResp = await previewRespPromise;
  expect(previewResp.status()).toBe(200);
  const bodyTestId = 'ext-file-preview-body';
  await expect(page.getByTestId(bodyTestId)).toBeVisible();

  if (kind === 'image') {
    const imgContainerTestId =
      variant === 'admin-web' ? 'ext-file-image-preview' : 'ext-file-preview-image-wrap';
    const container = page.getByTestId(imgContainerTestId);
    await expect(container).toBeVisible();
    const img = container.locator('img').first();
    await expect(img).toBeVisible();
    await expect(img).toHaveAttribute('src', /^(https?:\/\/|\/storage\/local\/download)/);
  } else {
    const preTestId =
      variant === 'admin-web' ? 'ext-file-text-preview' : 'ext-file-preview-text';
    const pre = page.getByTestId(preTestId);
    await expect(pre).toBeVisible();
    if (expectedTextMarker) {
      await expect(pre).toContainText(expectedTextMarker);
    }
    expect(await pre.locator('script, img, iframe, svg').count()).toBe(0);
    const xssFlag = await page.evaluate(
      () => (window as { __e2eXssExecuted?: boolean }).__e2eXssExecuted,
    );
    expect(xssFlag).toBeUndefined();
  }

  await closeModalByBodyTestId(page, variant, bodyTestId);
}

export async function batchDeleteThroughUi(
  page: Page,
  variant: AdminWebVariant,
  fileNames: readonly string[],
): Promise<void> {
  for (const fileName of fileNames) {
    if (variant === 'admin-web') {
      const row = page.locator('.el-table__row').filter({ hasText: fileName }).first();
      await expect(row).toBeVisible();
      await row.locator('.el-checkbox').first().click();
    } else {
      const row = page.locator('.vxe-body--row').filter({ hasText: fileName }).first();
      await expect(row).toBeVisible();
      await row.locator('.vxe-checkbox--icon, input[type="checkbox"]').first().click();
    }
  }

  const batchDeleteBtn = page.getByTestId('ext-file-batch-delete-btn');
  await expect(batchDeleteBtn).toBeEnabled();
  await batchDeleteBtn.click();

  const deleteRespPromise = page.waitForResponse(
    (resp) => resp.url().includes('/admin/ext/file/') && resp.request().method() === 'DELETE',
  );
  await page.getByRole('button', { name: '确认删除' }).last().click();

  const deleteResp = await deleteRespPromise;
  expect(deleteResp.status()).toBe(200);
  const envelope = (await deleteResp.json()) as ResultEnvelope<void>;
  expect(envelope.code).toBe(200);
}

export async function verifyOversizedAvatarBlockedThroughUi(
  page: Page,
  variant: AdminWebVariant,
  oversizedPng: Buffer,
): Promise<void> {
  const profileRespPromise = page.waitForResponse(
    (resp) => resp.url().includes('/admin/auth/profile') && resp.request().method() === 'GET',
  );
  await page.goto('/profile');
  await expect(page.getByTestId('profile-page')).toBeVisible();
  expect((await profileRespPromise).status()).toBe(200);

  const fileInputSelector =
    variant === 'admin-web-vben'
      ? '[data-testid="profile-avatar-upload-input"] input[type="file"]'
      : '[data-testid="profile-overview-card"] input[type="file"]';

  const avatarRespPromise = page
    .waitForResponse(
      (resp) =>
        resp.url().includes('/admin/auth/profile/avatar') && resp.request().method() === 'POST',
      { timeout: 15_000 },
    )
    .catch(() => null);

  await page.locator(fileInputSelector).first().setInputFiles({
    name: 'e2e_oversized_avatar.png',
    mimeType: 'image/png',
    buffer: oversizedPng,
  });

  const avatarResp = await avatarRespPromise;
  if (avatarResp) {
    const body = (await avatarResp.json().catch(() => null)) as ResultEnvelope<unknown> | null;
    if (body) {
      expect(body.code).toBe(100004);
    } else {
      expect(avatarResp.status()).toBeGreaterThanOrEqual(400);
    }
  }
  await expect(page.getByTestId('profile-avatar-error')).toBeVisible();
}

export async function verifyDirectApiBlockedWithoutAuthOrPerm(
  api: SolidApiClient,
): Promise<void> {
  const raw = await api.fetchRaw('GET', '/admin/ext/file/page');
  expect([401, 403]).toContain(raw.status);
}

/**
 * 在双轨管理端 `/ext/file` 切至「外链分享」Tab，校验目标外链展示与提取码零明文脱敏，并通过二次确认弹窗完成撤销。
 *
 * @param page    已登录且具备 `ext:file:share:manage` 权限的页面
 * @param variant 目标管理端形态（`admin-web` / `admin-web-vben`）
 * @param options 待校验与撤销的目标外链标识与明文提取码（用于断言 DOM 零泄漏）
 * @return 无返回值
 */
export async function verifyFileShareTabAndRevokeThroughUi(
  page: Page,
  variant: AdminWebVariant,
  options: {
    shareId: string;
    shareCode: string;
    originalName: string;
    rawExtractCode?: string;
  },
): Promise<void> {
  // 1. 切换至「外链分享」Tab 并等待分页接口返回
  const sharePagePromise = page.waitForResponse(
    (resp) =>
      resp.url().includes('/admin/ext/file/shares/page') && resp.request().method() === 'GET',
  );
  const sharesTab = page.getByTestId('ext-file-tab-shares');
  await expect(sharesTab, `${variant} 外链分享 Tab 应对授权管理员可见`).toBeVisible({
    timeout: 15_000,
  });
  await sharesTab.click();
  const sharePageResp = await sharePagePromise;
  expect(sharePageResp.status()).toBe(200);
  const pageEnvelope = (await sharePageResp.json()) as ResultEnvelope<
    PageResult<{ id: string; shareCode: string; extractCode?: string | null }>
  >;
  expect(pageEnvelope.code, `${variant} 外链分享分页失败: ${pageEnvelope.msg}`).toBe(200);
  for (const item of pageEnvelope.data.records ?? []) {
    expect(item.extractCode ?? null, '后台外链分享列表接口严禁回传明文 extractCode').toBeNull();
  }

  // 2. 按短码检索精确定位目标行，避免分页干扰
  const codeInput = await resolveInputLocator(page, 'ext-file-share-query-code');
  await codeInput.fill(options.shareCode);
  const filteredPromise = page.waitForResponse(
    (resp) =>
      resp.url().includes('/admin/ext/file/shares/page') && resp.request().method() === 'GET',
  );
  const searchBtn = page
    .locator('main')
    .getByRole('button', { name: /^(?:查\s*询|搜\s*索)$/ })
    .first();
  if (await searchBtn.isVisible().catch(() => false)) {
    await searchBtn.click();
  } else {
    await codeInput.press('Enter');
  }
  expect((await filteredPromise).status()).toBe(200);

  // 3. 核验表格包含短码与文件名，且整个外链表格 DOM 严禁泄漏明文提取码
  const shareTable = page.getByTestId('ext-file-share-table');
  await expect(shareTable).toBeVisible({ timeout: 10_000 });
  await expect(shareTable.getByText(options.shareCode).first()).toBeVisible({ timeout: 10_000 });
  await expect(shareTable.getByText(options.originalName).first()).toBeVisible({ timeout: 10_000 });
  if (options.rawExtractCode) {
    const tableText = await shareTable.innerText();
    expect(
      tableText.includes(options.rawExtractCode),
      `${variant} 外链分享表格不得渲染明文提取码 "${options.rawExtractCode}"`,
    ).toBe(false);
  }

  // 4. 点击「撤销」并经二次确认弹窗提交，校验接口返回 200 且按钮转为禁用态
  const revokeBtn = page.getByTestId(`ext-file-share-revoke-btn-${options.shareId}`).first();
  await expect(revokeBtn).toBeVisible({ timeout: 10_000 });
  await expect(revokeBtn).toBeEnabled();
  await revokeBtn.click();

  await expect(page.getByText('撤销外链分享确认').filter({ visible: true }).first()).toBeVisible({
    timeout: 10_000,
  });
  const revokeRespPromise = page.waitForResponse(
    (resp) =>
      resp.url().includes(`/admin/ext/file/shares/${options.shareId}/revoke`) &&
      resp.request().method() === 'PUT',
  );
  await page.getByRole('button', { name: '确认撤销' }).last().click();

  const revokeResp = await revokeRespPromise;
  expect(revokeResp.status()).toBe(200);
  const revokeEnvelope = (await revokeResp.json()) as ResultEnvelope<void>;
  expect(revokeEnvelope.code, `${variant} 撤销外链分享失败: ${revokeEnvelope.msg}`).toBe(200);
  await expect(revokeBtn).toBeDisabled({ timeout: 10_000 });
}
