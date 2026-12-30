import { expect, type Locator, type Page } from '@playwright/test';
import type { AdminLoginResponse, SolidApiClient } from '../clients/api-client';
import type { DesktopDeviceVO, DesktopReleaseVO } from '../clients/ext-desktop-api-client';
import { EXT_DESKTOP_ADMIN_ROUTES } from '../core/ext-desktop-rules';
import {
  fillTestIdInput,
  filterPageByPlaceholder,
  navigateMenuOrUrl,
  waitForLoginConfigResponse,
  type AdminWebVariant,
} from './admin-actions';
import { unwrapResultResponse } from './org-ui-shared';

/**
 * `ext-desktop` 跨平台桌面端发版与终端治理双轨管理端（`admin-web` / `admin-web-vben`）动作适配器：
 * 1. `ext=off` 纯内核端点拒止（匿名公开更新/擦除 + 认证管理端点）与双页路由 `404` 守卫；
 * 2. `68100` 桌面版本发布页（`/ext/desktop/releases`）新增草稿、发布/下线流转与草稿删除 UI 动作；
 * 3. `68200` 桌面终端治理页（`/ext/desktop/devices`）关键词筛选、仅吊销、恢复信任、远程擦除与详情抽屉核验。
 *
 * @author Ateng
 * @since 2026-12-30
 */

function assertDesktopExtOffRejected(
  status: number,
  code: number | undefined,
  msg: string | undefined,
  allowAnonymousReject: boolean,
  label: string,
): void {
  const accepted =
    status === 404 ||
    code === 404 ||
    (allowAnonymousReject && (status === 401 || code === 401 || status === 403 || code === 403));
  expect(
    status !== 200 && status !== 204 && accepted,
    `${label} 在 ext=off 纯内核模式下应被拒止（404 或匿名 401/403，且不可返回 200/204），实际 HTTP=${status}, code=${String(code)}, msg=${String(msg)}`,
  ).toBe(true);
}

/**
 * 校验 `ext=off` 纯内核模式下 `ext-desktop` 匿名公开更新/擦除端点与认证管理端点均被拒止；
 * 在 Cloud 网关模式下同步校验受保护 `/admin/ext/desktop/**` 匿名直返 `401`。
 *
 * @param anonApi      匿名客户端
 * @param authApi      已登录管理端客户端
 * @param contextLabel 报错上下文标识
 * @param options      可选 Cloud 网关匿名校验开关
 */
export async function verifyDesktopExtOffEndpointsRejected(
  anonApi: SolidApiClient,
  authApi: SolidApiClient,
  contextLabel: string,
  options: { checkGatewayAnonymous?: boolean } = {},
): Promise<void> {
  // 1. 匿名公开端点（单体 404 / Cloud 网关 404 或路由拒止，绝不可返回 200/204）
  const updateRaw = await anonApi.fetchRaw(
    'GET',
    '/public/ext/desktop/updates/stable/windows/x86_64/1.0.0',
  );
  const updateBody = (await updateRaw.json().catch(() => ({}))) as { code?: number; msg?: string };
  assertDesktopExtOffRejected(
    updateRaw.status(),
    updateBody.code,
    updateBody.msg,
    true,
    `${contextLabel} 匿名 GET /public/ext/desktop/updates/stable/windows/x86_64/1.0.0`,
  );

  const wipeCheckRaw = await anonApi.fetchRaw('POST', '/public/ext/desktop/devices/wipe-check', {
    data: {
      deviceRecordId: '1',
      deviceId: 'ext-off-probe-device',
      timestamp: Math.floor(Date.now() / 1000),
      nonce: 'ext_off_probe_nonce_001',
      signature: 'AAAA',
    },
  });
  const wipeCheckBody = (await wipeCheckRaw.json().catch(() => ({}))) as {
    code?: number;
    msg?: string;
  };
  assertDesktopExtOffRejected(
    wipeCheckRaw.status(),
    wipeCheckBody.code,
    wipeCheckBody.msg,
    true,
    `${contextLabel} 匿名 POST /public/ext/desktop/devices/wipe-check`,
  );

  // 2. 认证管理端点（带有效令牌必须返回 404）
  for (const adminGetPath of ['/admin/ext/desktop/releases/page', '/admin/ext/desktop/devices/my']) {
    const raw = await authApi.fetchRaw('GET', adminGetPath);
    const body = (await raw.json().catch(() => ({}))) as { code?: number; msg?: string };
    assertDesktopExtOffRejected(
      raw.status(),
      body.code,
      body.msg,
      false,
      `${contextLabel} GET ${adminGetPath}`,
    );
  }

  // 3. Cloud 网关模式额外验证匿名直击受保护管理端点返回 401
  if (options.checkGatewayAnonymous) {
    for (const protectedPath of [
      '/admin/ext/desktop/releases/page',
      '/admin/ext/desktop/devices/my',
    ]) {
      const gwRaw = await anonApi.fetchRaw('GET', protectedPath);
      const gwBody = (await gwRaw.json().catch(() => ({}))) as { code?: number; msg?: string };
      expect(
        gwRaw.status() === 401 || gwBody.code === 401,
        `${contextLabel} 网关匿名访问受保护路径 ${protectedPath} 应直返 401，实际 HTTP=${gwRaw.status()} code=${String(gwBody.code)}`,
      ).toBe(true);
    }
  }
}

/**
 * 校验 `ext=off` 纯内核模式下双轨管理端直访桌面端 2 页（`/ext/desktop/releases` 与 `/ext/desktop/devices`）
 * 均落入 `404` 兜底页且零桌面管理组件挂载。
 */
export async function verifyDesktopExtOffPagesNotFound(page: Page): Promise<void> {
  for (const routePath of EXT_DESKTOP_ADMIN_ROUTES) {
    await page.goto(routePath);
    await expect(page.getByText('404 · 页面不存在')).toBeVisible();
    await expect(
      page.locator('[data-testid^="ext-desktop-"], [data-testid^="desktop-"]'),
    ).toHaveCount(0);
  }
}

async function confirmDialogButton(page: Page, confirmLabels: string[]): Promise<void> {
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

async function closeActiveDrawer(page: Page, contentLocator: Locator): Promise<void> {
  const closeBtn = page
    .locator('.el-drawer__close-btn:visible, .at-drawer__close-btn:visible, .ant-drawer-close:visible')
    .last();
  if (await closeBtn.isVisible().catch(() => false)) {
    await closeBtn.click();
  } else {
    await page.keyboard.press('Escape');
  }
  await expect(contentLocator).toBeHidden({ timeout: 10_000 });
}

async function fillTextareaOrInputByTestId(
  page: Page,
  testId: string,
  value: string,
): Promise<void> {
  const host = page.getByTestId(testId);
  await expect(host).toBeVisible({ timeout: 10_000 });
  const tag = await host.evaluate((el) => el.tagName.toLowerCase());
  if (tag === 'input' || tag === 'textarea') {
    await host.fill(value);
    return;
  }
  const inner = host.locator('input, textarea').first();
  await expect(inner).toBeVisible({ timeout: 10_000 });
  await inner.fill(value);
}

/**
 * 启用 `ext-desktop` 场景通过双轨管理端登录页认证进入工作台。
 */
export async function loginForDesktopThroughUi(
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
    throw new Error('ext-desktop E2E 用例需在 SOLID_AUTH_CAPTCHA_ENABLED=false 下执行');
  }
  if (loginConfig.tenantEnabled && creds.tenantCode) {
    await fillTestIdInput(page, 'login-tenant-input', creds.tenantCode);
  }
  await fillTestIdInput(page, 'login-username-input', creds.username);
  await fillTestIdInput(page, 'login-password-input', creds.password);

  const loginRespPromise = page.waitForResponse(
    (resp) => resp.url().includes('/admin/auth/login') && resp.request().method() === 'POST',
    { timeout: 25_000 },
  );
  await page.getByTestId('login-submit-btn').click();
  const auth = await unwrapResultResponse<AdminLoginResponse>(
    await loginRespPromise,
    `${variant} ext-desktop 登录`,
  );
  await expect(page).toHaveURL(/\/dashboard/, { timeout: 20_000 });
  await expect(page.getByTestId('dashboard-page')).toBeVisible({ timeout: 15_000 });
  return auth;
}

/**
 * 导航至 `68100` 桌面版本发布页（`/ext/desktop/releases`）并等待页面与表格就绪。
 */
export async function openExtDesktopReleasesPage(page: Page): Promise<void> {
  const pageRespPromise = page.waitForResponse(
    (resp) =>
      resp.url().includes('/admin/ext/desktop/releases/page') && resp.request().method() === 'GET',
    { timeout: 20_000 },
  );
  await navigateMenuOrUrl(page, '版本发布', '/ext/desktop/releases');
  await expect(page.getByTestId('ext-desktop-releases-page')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId('desktop-releases-table')).toBeVisible({ timeout: 15_000 });
  await pageRespPromise.catch(() => {});
}

/**
 * 在 `68100` 桌面版本发布页通过弹窗新增一条 `stable / windows / x86_64` 草稿态版本记录。
 */
export async function createDesktopReleaseThroughUi(
  page: Page,
  variant: AdminWebVariant,
  input: {
    version: string;
    minSupportedVersion?: string;
    downloadUrl: string;
    signature: string;
    releaseNotes?: string;
    remark?: string;
  },
): Promise<DesktopReleaseVO> {
  await page.getByTestId('desktop-release-add-btn').click();
  await expect(page.getByTestId('desktop-release-form-dialog')).toBeVisible({ timeout: 10_000 });

  await fillTextareaOrInputByTestId(page, 'desktop-release-version-input', input.version);
  if (input.minSupportedVersion) {
    await fillTextareaOrInputByTestId(
      page,
      'desktop-release-min-version-input',
      input.minSupportedVersion,
    );
  }
  await fillTextareaOrInputByTestId(page, 'desktop-release-url-input', input.downloadUrl);
  await fillTextareaOrInputByTestId(page, 'desktop-release-signature-input', input.signature);
  if (input.releaseNotes) {
    await fillTextareaOrInputByTestId(page, 'desktop-release-notes-input', input.releaseNotes);
  }
  if (input.remark) {
    await fillTextareaOrInputByTestId(page, 'desktop-release-remark-input', input.remark);
  }

  const createRespPromise = page.waitForResponse(
    (resp) =>
      resp.url().endsWith('/admin/ext/desktop/releases') && resp.request().method() === 'POST',
    { timeout: 20_000 },
  );
  await page.getByTestId('desktop-release-submit-btn').click();
  const created = await unwrapResultResponse<DesktopReleaseVO>(
    await createRespPromise,
    `${variant} UI 新增桌面版本发布`,
  );
  await expect(page.getByTestId('desktop-release-form-dialog')).toBeHidden({ timeout: 10_000 });
  return created;
}

/**
 * 在 `68100` 版本发布页点击行内「发布」或「下线」并完成二次确认。
 */
export async function toggleDesktopReleasePublishThroughUi(
  page: Page,
  variant: AdminWebVariant,
  releaseId: string,
  action: '发布' | '下线',
): Promise<DesktopReleaseVO> {
  const btn = page.getByTestId(`desktop-release-publish-btn-${releaseId}`);
  await expect(btn).toBeVisible({ timeout: 15_000 });
  await btn.click();

  const statusRespPromise = page.waitForResponse(
    (resp) =>
      resp.url().includes(`/admin/ext/desktop/releases/${releaseId}/status`) &&
      resp.request().method() === 'PUT',
    { timeout: 20_000 },
  );
  await confirmDialogButton(page, [`确认${action}`, '确定']);
  return unwrapResultResponse<DesktopReleaseVO>(
    await statusRespPromise,
    `${variant} UI ${action}桌面版本`,
  );
}

/**
 * 在 `68100` 版本发布页点击草稿/下线态行的「删除」并完成二次确认。
 */
export async function deleteDesktopReleaseThroughUi(
  page: Page,
  variant: AdminWebVariant,
  releaseId: string,
): Promise<void> {
  const btn = page.getByTestId(`desktop-release-delete-btn-${releaseId}`);
  await expect(btn).toBeVisible({ timeout: 15_000 });
  await expect(btn).toBeEnabled({ timeout: 10_000 });
  await btn.click();

  const delRespPromise = page.waitForResponse(
    (resp) =>
      resp.url().includes(`/admin/ext/desktop/releases/${releaseId}`) &&
      resp.request().method() === 'DELETE',
    { timeout: 20_000 },
  );
  await confirmDialogButton(page, ['确认删除', '确定']);
  await unwrapResultResponse<unknown>(await delRespPromise, `${variant} UI 删除桌面版本`);
}

/**
 * 导航至 `68200` 桌面终端治理页（`/ext/desktop/devices`）并等待页面与表格就绪。
 */
export async function openExtDesktopDevicesPage(page: Page): Promise<void> {
  const pageRespPromise = page.waitForResponse(
    (resp) =>
      resp.url().includes('/admin/ext/desktop/devices/page') && resp.request().method() === 'GET',
    { timeout: 20_000 },
  );
  await navigateMenuOrUrl(page, '终端治理', '/ext/desktop/devices');
  await expect(page.getByTestId('ext-desktop-devices-page')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId('desktop-devices-table')).toBeVisible({ timeout: 15_000 });
  await pageRespPromise.catch(() => {});
}

/**
 * 在 `68200` 桌面终端治理页按员工账号/设备指纹关键词精准筛选，并等待列表刷新。
 */
export async function filterDesktopDevicesByKeyword(
  page: Page,
  keyword: string,
): Promise<void> {
  await filterPageByPlaceholder(
    page,
    '匹配员工账号、设备名称或设备指纹',
    keyword,
    '/admin/ext/desktop/devices/page',
  );
}

/**
 * 在 `68200` 桌面终端治理页点击「仅吊销」并提交吊销原因（`ACTIVE -> REVOKED`）。
 */
export async function revokeDesktopDeviceThroughUi(
  page: Page,
  variant: AdminWebVariant,
  deviceRecordId: string,
  reason: string,
): Promise<DesktopDeviceVO> {
  const revokeBtn = page.getByTestId(`desktop-device-revoke-btn-${deviceRecordId}`);
  await expect(revokeBtn).toBeVisible({ timeout: 15_000 });
  await revokeBtn.click();

  await expect(page.getByTestId('desktop-device-action-dialog')).toBeVisible({ timeout: 10_000 });
  await expect(page.getByTestId('desktop-device-revoke-alert')).toBeVisible();
  await fillTextareaOrInputByTestId(page, 'desktop-device-action-reason-input', reason);

  const revokeRespPromise = page.waitForResponse(
    (resp) =>
      resp.url().includes(`/admin/ext/desktop/devices/${deviceRecordId}/revoke`) &&
      resp.request().method() === 'POST',
    { timeout: 20_000 },
  );
  await page.getByTestId('desktop-device-action-confirm-btn').click();
  const updated = await unwrapResultResponse<DesktopDeviceVO>(
    await revokeRespPromise,
    `${variant} UI 吊销桌面终端`,
  );
  await expect(page.getByTestId('desktop-device-action-dialog')).toBeHidden({ timeout: 10_000 });
  await expect(page.getByTestId(`desktop-device-status-tag-${deviceRecordId}`)).toHaveText(
    '已吊销',
    { timeout: 15_000 },
  );
  return updated;
}

/**
 * 在 `68200` 桌面终端治理页点击「恢复信任」并完成二次确认（`REVOKED|WIPED -> ACTIVE`）。
 */
export async function trustDesktopDeviceThroughUi(
  page: Page,
  variant: AdminWebVariant,
  deviceRecordId: string,
): Promise<DesktopDeviceVO> {
  const trustBtn = page.getByTestId(`desktop-device-trust-btn-${deviceRecordId}`);
  await expect(trustBtn).toBeVisible({ timeout: 15_000 });
  await trustBtn.click();

  const trustRespPromise = page.waitForResponse(
    (resp) =>
      resp.url().includes(`/admin/ext/desktop/devices/${deviceRecordId}/trust`) &&
      resp.request().method() === 'PUT',
    { timeout: 20_000 },
  );
  await confirmDialogButton(page, ['确认恢复信任', '确定']);
  const updated = await unwrapResultResponse<DesktopDeviceVO>(
    await trustRespPromise,
    `${variant} UI 恢复桌面终端信任`,
  );
  await expect(page.getByTestId(`desktop-device-status-tag-${deviceRecordId}`)).toHaveText(
    '正常受信任',
    { timeout: 15_000 },
  );
  return updated;
}

/**
 * 在 `68200` 桌面终端治理页点击「远程擦除」并提交高危擦除原因（`ACTIVE|REVOKED -> WIPE_PENDING`）。
 */
export async function wipeDesktopDeviceThroughUi(
  page: Page,
  variant: AdminWebVariant,
  deviceRecordId: string,
  reason: string,
): Promise<DesktopDeviceVO> {
  const wipeBtn = page.getByTestId(`desktop-device-wipe-btn-${deviceRecordId}`);
  await expect(wipeBtn).toBeVisible({ timeout: 15_000 });
  await wipeBtn.click();

  await expect(page.getByTestId('desktop-device-action-dialog')).toBeVisible({ timeout: 10_000 });
  await expect(page.getByTestId('desktop-device-wipe-alert')).toBeVisible();
  await fillTextareaOrInputByTestId(page, 'desktop-device-action-reason-input', reason);

  const wipeRespPromise = page.waitForResponse(
    (resp) =>
      resp.url().includes(`/admin/ext/desktop/devices/${deviceRecordId}/wipe`) &&
      resp.request().method() === 'POST',
    { timeout: 20_000 },
  );
  await page.getByTestId('desktop-device-action-confirm-btn').click();
  const updated = await unwrapResultResponse<DesktopDeviceVO>(
    await wipeRespPromise,
    `${variant} UI 发起桌面终端远程擦除`,
  );
  await expect(page.getByTestId('desktop-device-action-dialog')).toBeHidden({ timeout: 10_000 });
  await expect(page.getByTestId(`desktop-device-status-tag-${deviceRecordId}`)).toHaveText(
    '待远程擦除',
    { timeout: 15_000 },
  );
  return updated;
}

/**
 * 在 `68200` 桌面终端治理页打开终端详情抽屉，断言 `WIPED` 态的 `wipedAt` 与擦除原因均已准确回显后关闭抽屉。
 */
export async function openDesktopDeviceDetailAndAssertWipedThroughUi(
  page: Page,
  deviceRecordId: string,
  expectedDeviceId: string,
  expectedReasonSubstring: string,
): Promise<void> {
  await expect(page.getByTestId(`desktop-device-status-tag-${deviceRecordId}`)).toHaveText(
    '已擦除',
    { timeout: 15_000 },
  );
  const detailRespPromise = page.waitForResponse(
    (resp) =>
      resp.url().includes(`/admin/ext/desktop/devices/${deviceRecordId}`) &&
      resp.request().method() === 'GET',
    { timeout: 20_000 },
  );
  await page.getByTestId(`desktop-device-detail-btn-${deviceRecordId}`).click();
  await detailRespPromise;

  const drawer = page.getByTestId('desktop-device-detail-drawer');
  await expect(drawer).toBeVisible({ timeout: 10_000 });
  await expect(page.getByTestId('desktop-device-detail-fingerprint')).toHaveText(expectedDeviceId);

  const wipedAtText = (await page.getByTestId('desktop-device-detail-wiped-at').innerText()).trim();
  expect(wipedAtText, '详情抽屉 wipedAt 必须回显有效回执时间').not.toBe('');
  expect(wipedAtText, '详情抽屉 wipedAt 不应为占位符 --').not.toBe('--');

  await expect(page.getByTestId('desktop-device-detail-reason')).toContainText(
    expectedReasonSubstring,
  );
  await closeActiveDrawer(page, drawer);
}
