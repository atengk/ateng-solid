import { expect, type Locator, type Page } from '@playwright/test';
import type { AdminLoginResponse, PageResult, SolidApiClient } from '../clients/api-client';
import type {
  MemberAdminDetailVO,
  MemberAdminPageItemVO,
  MemberAppVersionPlatform,
  MemberAppVersionVO,
  MemberClientProbeVO,
  MemberClientVO,
  MemberLoginVO,
  MemberProfileVO,
} from '../clients/ext-member-api-client';
import {
  EXT_MALL_ADMIN_ROUTES,
  EXT_MEMBER_ADMIN_ROUTES,
  EXT_MEMBER_EXACT_PHONE_PLACEHOLDER,
  assertMemberClientSecretNeverLeaked,
  assertMemberPhoneMasked,
  assertPngMagicHeader,
} from '../core/ext-member-rules';
import {
  fillTestIdInput,
  filterPageByPlaceholder,
  navigateMenuOrUrl,
  resolveInputLocator,
  waitForLoginConfigResponse,
  type AdminWebVariant,
} from './admin-actions';
import { unwrapResultResponse } from './org-ui-shared';

/**
 * `ext-member` 与 `ext-mall` 扩展闭环动作适配器：
 * 1. `ext=off` 纯内核零回归门禁（会员与商城端点拒止 + 双端管理端 3+5 页路由 404 校验）；
 * 2. 双轨管理端（`admin-web` / `admin-web-vben`）终端应用配置（`66200`）与会员管理（`66100`）UI 协同动作；
 * 3. `390×844` 手机视口 H5 纯会员壳态底栏、模拟/短信登录、资料头像、平台切店与 `101005` 停用兜底视图校验。
 *
 * @author Ateng
 * @since 2026-12-25
 */

function assertExtOffRejected(
  status: number,
  code: number | undefined,
  msg: string | undefined,
  allowAnonymousAuthReject: boolean,
  label: string,
): void {
  const accepted =
    status === 404 ||
    code === 404 ||
    (allowAnonymousAuthReject && (status === 401 || code === 401 || status === 403 || code === 403));
  expect(
    accepted,
    `${label} 在 ext=off 下预期未挂载(404)或匿名拦截(401/403)，实际 HTTP=${status}, code=${String(code)}, msg=${String(msg)}`,
  ).toBe(true);
}

/**
 * 校验 `ext=off` 纯内核模式下 `ext-member` 后台管理与 C 端认证/资料全部核心端点均被拒止。
 * 在 Cloud 网关模式下同步核验受保护路径匿名直返 `401`。
 *
 * @param anonApi      匿名客户端
 * @param authApi      已登录管理端客户端
 * @param contextLabel 报错上下文标识
 * @param options      可选 Cloud 网关匿名校验开关
 */
export async function verifyMemberExtOffEndpointsRejected(
  anonApi: SolidApiClient,
  authApi: SolidApiClient,
  contextLabel: string,
  options: { checkGatewayAnonymous?: boolean } = {},
): Promise<void> {
  for (const adminGetPath of [
    '/admin/ext/member/users/page',
    '/admin/ext/member/clients/page',
    '/admin/ext/member/versions/page',
  ]) {
    const raw = await authApi.fetchRaw('GET', adminGetPath);
    const body = (await raw.json().catch(() => ({}))) as { code?: number; msg?: string };
    assertExtOffRejected(raw.status(), body.code, body.msg, false, `${contextLabel} GET ${adminGetPath}`);
  }

  for (const appGetPath of [
    '/app/auth/boot-config',
    '/app/auth/tenants',
    '/app/auth/app-version/check?platform=ANDROID&versionCode=1',
  ]) {
    const anonRaw = await anonApi.fetchRaw('GET', appGetPath);
    const anonBody = (await anonRaw.json().catch(() => ({}))) as { code?: number; msg?: string };
    assertExtOffRejected(
      anonRaw.status(),
      anonBody.code,
      anonBody.msg,
      true,
      `${contextLabel} 匿名 GET ${appGetPath}`,
    );
  }

  for (const appPost of [
    { path: '/app/auth/mock/login', data: {} },
    { path: '/app/auth/sms/send', data: { phone: '13800138000', scene: 'LOGIN' } },
    { path: '/app/auth/sms/login', data: { phone: '13800138000', code: '123456' } },
    { path: '/app/auth/wx-mp/login', data: { jsCode: 'ext-off-probe' } },
    { path: '/app/auth/wx-app/login', data: { code: 'ext-off-probe' } },
    { path: '/app/auth/apple/login', data: { identityToken: 'ext-off-probe' } },
    { path: '/app/member/account/delete', data: { confirmed: true } },
  ]) {
    const anonRaw = await anonApi.fetchRaw('POST', appPost.path, { data: appPost.data });
    const anonBody = (await anonRaw.json().catch(() => ({}))) as { code?: number; msg?: string };
    assertExtOffRejected(
      anonRaw.status(),
      anonBody.code,
      anonBody.msg,
      true,
      `${contextLabel} 匿名 POST ${appPost.path}`,
    );
  }

  for (const protectedGetPath of ['/app/member/profile', '/app/member/identities']) {
    const protectedRaw = await anonApi.fetchRaw('GET', protectedGetPath);
    const protectedBody = (await protectedRaw.json().catch(() => ({}))) as {
      code?: number;
      msg?: string;
    };
    assertExtOffRejected(
      protectedRaw.status(),
      protectedBody.code,
      protectedBody.msg,
      true,
      `${contextLabel} 匿名 GET ${protectedGetPath}`,
    );
  }

  if (options.checkGatewayAnonymous) {
    for (const protectedPath of [
      '/admin/ext/member/users/page',
      '/admin/ext/member/clients/page',
      '/admin/ext/member/versions/page',
      '/app/member/profile',
      '/app/member/identities',
    ]) {
      const gwRaw = await anonApi.fetchRaw('GET', protectedPath);
      const gwBody = (await gwRaw.json().catch(() => ({}))) as { code?: number; msg?: string };
      expect(
        gwRaw.status() === 401 || gwBody.code === 401,
        `${contextLabel} 网关匿名访问受保护路径 ${protectedPath} 应直返 401，实际 HTTP=${gwRaw.status()} code=${String(gwBody.code)}`,
      ).toBe(true);
    }

    const gwDeleteRaw = await anonApi.fetchRaw('POST', '/app/member/account/delete', {
      data: { confirmed: true },
    });
    const gwDeleteBody = (await gwDeleteRaw.json().catch(() => ({}))) as {
      code?: number;
      msg?: string;
    };
    expect(
      gwDeleteRaw.status() === 401 || gwDeleteBody.code === 401,
      `${contextLabel} 网关匿名访问受保护路径 POST /app/member/account/delete 应直返 401，实际 HTTP=${gwDeleteRaw.status()} code=${String(gwDeleteBody.code)}`,
    ).toBe(true);
  }
}

/**
 * 校验 `ext=off` 纯内核模式下双轨管理端直访会员中心 3 页（含 `66300` App 版本发布）均落入 `404` 兜底页且零会员组件挂载。
 *
 * @param page Playwright 页面实例
 */
export async function verifyMemberExtOffPagesNotFound(page: Page): Promise<void> {
  for (const routePath of EXT_MEMBER_ADMIN_ROUTES) {
    await page.goto(routePath);
    await expect(page.getByText('404 · 页面不存在')).toBeVisible();
    await expect(
      page.locator('[data-testid^="ext-member-"], [data-testid^="member-"]'),
    ).toHaveCount(0);
    await page.waitForLoadState('networkidle', { timeout: 10_000 }).catch(() => {});
  }
}

/**
 * 校验 `ext=off` 纯内核模式下 `ext-mall` 后台管理 5 域与 C 端公开/受保护端点均被拒止。
 * 在 Cloud 网关模式下同步核验受保护路径匿名直返 `401`。
 *
 * @param anonApi      匿名客户端
 * @param authApi      已登录管理端客户端
 * @param contextLabel 报错上下文标识
 * @param options      可选 Cloud 网关匿名校验开关
 */
export async function verifyMallExtOffEndpointsRejected(
  anonApi: SolidApiClient,
  authApi: SolidApiClient,
  contextLabel: string,
  options: { checkGatewayAnonymous?: boolean } = {},
): Promise<void> {
  for (const adminGetPath of [
    '/admin/ext/mall/banners/page',
    '/admin/ext/mall/categories/tree',
    '/admin/ext/mall/products/page',
    '/admin/ext/mall/orders/page',
    '/admin/ext/mall/after-sales/page',
  ]) {
    const raw = await authApi.fetchRaw('GET', adminGetPath);
    const body = (await raw.json().catch(() => ({}))) as { code?: number; msg?: string };
    assertExtOffRejected(raw.status(), body.code, body.msg, false, `${contextLabel} GET ${adminGetPath}`);
  }

  for (const appPublicPath of [
    '/app/mall/public/home',
    '/app/mall/public/categories/tree',
    '/app/mall/public/products/page',
  ]) {
    const raw = await anonApi.fetchRaw('GET', appPublicPath);
    const body = (await raw.json().catch(() => ({}))) as { code?: number; msg?: string };
    assertExtOffRejected(
      raw.status(),
      body.code,
      body.msg,
      true,
      `${contextLabel} 匿名 GET ${appPublicPath}`,
    );
  }

  for (const appProtectedPath of [
    '/app/mall/cart',
    '/app/mall/addresses',
    '/app/mall/orders/page',
    '/app/mall/after-sales/page',
  ]) {
    const raw = await anonApi.fetchRaw('GET', appProtectedPath);
    const body = (await raw.json().catch(() => ({}))) as { code?: number; msg?: string };
    assertExtOffRejected(
      raw.status(),
      body.code,
      body.msg,
      true,
      `${contextLabel} 匿名 GET ${appProtectedPath}`,
    );
  }

  if (options.checkGatewayAnonymous) {
    for (const protectedPath of [
      '/admin/ext/mall/products/page',
      '/admin/ext/mall/orders/page',
      '/app/mall/cart',
      '/app/mall/orders/page',
    ]) {
      const gwRaw = await anonApi.fetchRaw('GET', protectedPath);
      const gwBody = (await gwRaw.json().catch(() => ({}))) as { code?: number; msg?: string };
      expect(
        gwRaw.status() === 401 || gwBody.code === 401,
        `${contextLabel} 网关匿名访问受保护路径 ${protectedPath} 应直返 401，实际 HTTP=${gwRaw.status()} code=${String(gwBody.code)}`,
      ).toBe(true);
    }

    const gwDeleteRaw = await anonApi.fetchRaw('POST', '/app/member/account/delete', {
      data: { confirmed: true },
    });
    const gwDeleteBody = (await gwDeleteRaw.json().catch(() => ({}))) as {
      code?: number;
      msg?: string;
    };
    expect(
      gwDeleteRaw.status() === 401 || gwDeleteBody.code === 401,
      `${contextLabel} 网关匿名访问受保护路径 POST /app/member/account/delete 应直返 401，实际 HTTP=${gwDeleteRaw.status()} code=${String(gwDeleteBody.code)}`,
    ).toBe(true);
  }
}

/**
 * 校验 `ext=off` 纯内核模式下双轨管理端直访商城管理 5 页均落入 `404` 兜底页且零商城组件挂载。
 *
 * @param page Playwright 页面实例
 */
export async function verifyMallExtOffPagesNotFound(page: Page): Promise<void> {
  for (const routePath of EXT_MALL_ADMIN_ROUTES) {
    await page.goto(routePath);
    await expect(page.getByText('404 · 页面不存在')).toBeVisible();
    await expect(page.locator('[data-testid^="ext-mall-"], [data-testid^="mall-"]')).toHaveCount(0);
    await page.waitForLoadState('networkidle', { timeout: 10_000 }).catch(() => {});
  }
}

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

/**
 * 启用 `ext-member` 场景通过双轨管理端真实登录页登录进入工作台。
 */
export async function loginForMemberThroughUi(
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
    throw new Error('ext-member E2E 用例需在 SOLID_AUTH_CAPTCHA_ENABLED=false 下执行');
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
  const loginResp = await loginRespPromise;
  const loginData = await unwrapResultResponse<AdminLoginResponse>(loginResp, 'POST /admin/auth/login');
  await page.waitForURL((url) => !url.pathname.startsWith('/login'), { timeout: 25_000 });
  await expect(page.locator('body')).not.toBeEmpty();
  if (variant === 'admin-web') {
    await page.waitForLoadState('networkidle').catch(() => {});
  }
  return loginData;
}

/**
 * 导航进入后台 `66200` 终端应用配置页并等待列表首刷完成。
 */
export async function openExtMemberClientsPage(page: Page): Promise<void> {
  const listPromise = page
    .waitForResponse(
      (resp) =>
        resp.url().includes('/admin/ext/member/clients/page') && resp.request().method() === 'GET',
      { timeout: 15_000 },
    )
    .catch(() => null);
  await navigateMenuOrUrl(page, '终端应用配置', '/ext/member/clients');
  await listPromise;
  await expect(page.getByTestId('ext-member-clients-page')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId('member-clients-table')).toBeVisible({ timeout: 15_000 });
}

/**
 * 在 `66200` 页面通过新增抽屉创建微信小程序终端应用，并断言响应体与列表视图零明文密钥泄漏。
 */
export async function createWechatClientThroughUi(
  page: Page,
  input: {
    clientName: string;
    appId: string;
    appSecret: string;
    platformShared?: boolean;
  },
): Promise<MemberClientVO> {
  await page.getByTestId('member-client-add-btn').click();
  const drawer = page.getByTestId('member-client-form-drawer');
  await expect(drawer).toBeVisible({ timeout: 10_000 });

  await fillTestIdInput(page, 'member-client-name-input', input.clientName);
  await fillTestIdInput(page, 'member-client-appid-input', input.appId);
  await fillTestIdInput(page, 'member-client-secret-input', input.appSecret);

  if (input.platformShared) {
    const sharedSwitch = page.getByTestId('member-client-platform-shared-switch');
    await expect(sharedSwitch).toBeVisible({ timeout: 5_000 });
    await sharedSwitch.click();
  }

  const createRespPromise = page.waitForResponse(
    (resp) =>
      resp.url().endsWith('/admin/ext/member/clients') && resp.request().method() === 'POST',
    { timeout: 20_000 },
  );
  await page.getByTestId('member-client-submit-btn').click();
  const created = await unwrapResultResponse<MemberClientVO>(
    await createRespPromise,
    'POST /admin/ext/member/clients',
  );
  assertMemberClientSecretNeverLeaked(created, input.appSecret, '新增终端应用响应');
  await expect(drawer).toBeHidden({ timeout: 10_000 });
  await expect(page.getByTestId(`member-client-edit-btn-${created.id}`)).toBeVisible({
    timeout: 15_000,
  });
  const tableText = await page.getByTestId('member-clients-table').innerText();
  assertMemberClientSecretNeverLeaked(tableText, input.appSecret, '终端应用列表文本');
  return created;
}

/**
 * 在 `66200` 编辑抽屉中修改应用名称且保持密钥留空提交，断言掩码回显、零明文泄漏与编辑成功。
 */
export async function editWechatClientKeepSecretThroughUi(
  page: Page,
  clientId: string,
  newClientName: string,
  originalPlainSecret: string,
): Promise<MemberClientVO> {
  const detailRespPromise = page.waitForResponse(
    (resp) =>
      resp.url().includes(`/admin/ext/member/clients/${clientId}`) &&
      resp.request().method() === 'GET',
    { timeout: 15_000 },
  );
  await page.getByTestId(`member-client-edit-btn-${clientId}`).click();
  const detail = await unwrapResultResponse<MemberClientVO>(
    await detailRespPromise,
    'GET /admin/ext/member/clients/{id}',
  );
  assertMemberClientSecretNeverLeaked(detail, originalPlainSecret, '编辑态终端应用详情响应');

  const drawer = page.getByTestId('member-client-form-drawer');
  await expect(drawer).toBeVisible({ timeout: 10_000 });
  await expect(page.getByTestId('member-client-secret-masked')).toBeVisible({ timeout: 10_000 });
  const drawerText = await drawer.innerText();
  assertMemberClientSecretNeverLeaked(drawerText, originalPlainSecret, '编辑抽屉文本');

  await fillTestIdInput(page, 'member-client-name-input', newClientName);
  const updateRespPromise = page.waitForResponse(
    (resp) =>
      resp.url().includes(`/admin/ext/member/clients/${clientId}`) &&
      resp.request().method() === 'PUT',
    { timeout: 20_000 },
  );
  await page.getByTestId('member-client-submit-btn').click();
  const updated = await unwrapResultResponse<MemberClientVO>(
    await updateRespPromise,
    'PUT /admin/ext/member/clients/{id}',
  );
  assertMemberClientSecretNeverLeaked(updated, originalPlainSecret, '更新终端应用响应');
  await expect(drawer).toBeHidden({ timeout: 10_000 });
  return updated;
}

/**
 * 在 `66200` 列表点击探活按钮，校验连通性返回成功。
 */
export async function probeMemberClientThroughUi(
  page: Page,
  clientId: string,
): Promise<MemberClientProbeVO> {
  const probeRespPromise = page.waitForResponse(
    (resp) =>
      resp.url().includes(`/admin/ext/member/clients/${clientId}/probe`) &&
      resp.request().method() === 'POST',
    { timeout: 20_000 },
  );
  await page.getByTestId(`member-client-probe-btn-${clientId}`).click();
  const probe = await unwrapResultResponse<MemberClientProbeVO>(
    await probeRespPromise,
    'POST /admin/ext/member/clients/{id}/probe',
  );
  expect(probe.success, `终端应用探活应返回 success=true，实际 msg=${String(probe.message)}`).toBe(
    true,
  );
  return probe;
}

/**
 * 在 `66200` 打开小程序码弹窗并触发生成：支持正向 PNG 魔数预览与负向 `127016` 错误嗅探。
 */
export async function generateClientQrCodeThroughUi(
  page: Page,
  clientId: string,
  input: {
    scene: string;
    pagePath?: string;
    expectErrorCode?: number;
  },
): Promise<{ status: number; contentType: string; bytes: Buffer; errorCode?: number }> {
  const dialog = page.getByTestId('member-client-qrcode-dialog');
  if (!(await dialog.isVisible().catch(() => false))) {
    await page.getByTestId(`member-client-qrcode-btn-${clientId}`).click();
    await expect(dialog).toBeVisible({ timeout: 10_000 });
  }

  await fillTestIdInput(page, 'member-qrcode-scene-input', input.scene);
  if (input.pagePath !== undefined) {
    await fillTestIdInput(page, 'member-qrcode-page-input', input.pagePath);
  }

  const qrRespPromise = page.waitForResponse(
    (resp) =>
      resp.url().includes(`/admin/ext/member/clients/${clientId}/qrcode`) &&
      resp.request().method() === 'POST',
    { timeout: 25_000 },
  );
  await page.getByTestId('member-qrcode-generate-btn').click();
  const resp = await qrRespPromise;
  const status = resp.status();
  const contentType = (resp.headers()['content-type'] ?? '').toLowerCase();
  const bytes = Buffer.from(await resp.body());

  if (input.expectErrorCode !== undefined) {
    expect(contentType, '小程序码负测响应应返回 JSON 错误信封').toContain('application/json');
    const parsed = JSON.parse(bytes.toString('utf8')) as { code?: number; msg?: string };
    expect(parsed.code, `小程序码负测预期错误码 ${input.expectErrorCode}`).toBe(
      input.expectErrorCode,
    );
    await expect(page.getByTestId('member-qrcode-preview-img')).toHaveCount(0);
    await closeActiveDrawerOrDialog(page, dialog);
    return { status, contentType, bytes, errorCode: parsed.code };
  }

  expect(status, '小程序码正向生成预期 HTTP 200').toBe(200);
  expect(contentType, '小程序码正向生成预期 Content-Type 为 image/png').toContain('image/png');
  assertPngMagicHeader(bytes, '小程序码 UI 响应流');
  await expect(page.getByTestId('member-qrcode-preview-panel')).toBeVisible({ timeout: 10_000 });
  await expect(page.getByTestId('member-qrcode-preview-img')).toBeVisible({ timeout: 10_000 });
  await expect(page.getByTestId('member-qrcode-download-btn')).toBeVisible({ timeout: 10_000 });
  await closeActiveDrawerOrDialog(page, dialog);
  return { status, contentType, bytes };
}

/**
 * 导航进入后台 `66100` C 端会员管理页并验证精确检索提示文案可见。
 */
export async function openExtMemberUsersPage(page: Page): Promise<void> {
  const listPromise = page
    .waitForResponse(
      (resp) =>
        resp.url().includes('/admin/ext/member/users/page') && resp.request().method() === 'GET',
      { timeout: 15_000 },
    )
    .catch(() => null);
  await navigateMenuOrUrl(page, '会员管理', '/ext/member/users');
  await listPromise;
  await expect(page.getByTestId('ext-member-users-page')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId('member-users-table')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId('member-users-phone-hint')).toBeVisible({ timeout: 10_000 });
}

/**
 * 在 `66100` 页面通过完整 11 位手机号精确检索会员，断言分页结果脱敏且页面表格不泄漏明文手机号。
 */
export async function searchMemberByExactPhoneThroughUi(
  page: Page,
  rawPhone: string,
): Promise<MemberAdminPageItemVO> {
  const result = await filterPageByPlaceholder<PageResult<MemberAdminPageItemVO>>(
    page,
    EXT_MEMBER_EXACT_PHONE_PLACEHOLDER,
    rawPhone,
    '/admin/ext/member/users/page',
  );
  const records = result.records ?? [];
  expect(records.length, `精确手机号 ${rawPhone} 应命中至少 1 条会员记录`).toBeGreaterThanOrEqual(1);
  const matched = records[0]!;
  assertMemberPhoneMasked(rawPhone, matched.phone, '66100 会员列表分页响应');
  const tableText = await page.getByTestId('member-users-table').innerText();
  expect(tableText, '66100 会员列表单元格绝不可显示明文手机号').not.toContain(rawPhone);
  return matched;
}

/**
 * 在 `66100` 打开会员详情抽屉，核验 `ADR-0007` 详情明文手机号与渠道绑定表。
 */
export async function openMemberDetailAndVerifyPhoneThroughUi(
  page: Page,
  memberId: string,
  expectedRawPhone: string,
): Promise<MemberAdminDetailVO> {
  const detailRespPromise = page.waitForResponse(
    (resp) =>
      resp.url().includes(`/admin/ext/member/users/${memberId}`) &&
      resp.request().method() === 'GET',
    { timeout: 15_000 },
  );
  await page.getByTestId(`member-user-detail-btn-${memberId}`).click();
  const detail = await unwrapResultResponse<MemberAdminDetailVO>(
    await detailRespPromise,
    'GET /admin/ext/member/users/{id}',
  );
  const drawer = page.getByTestId('member-user-detail-drawer');
  await expect(drawer).toBeVisible({ timeout: 10_000 });
  await expect(page.getByTestId('member-detail-phone')).toContainText(expectedRawPhone);
  await expect(page.getByTestId('member-identities-table')).toBeVisible({ timeout: 10_000 });
  expect(detail.phone).toBe(expectedRawPhone);
  await closeActiveDrawerOrDialog(page, drawer);
  return detail;
}

/**
 * 在 `66100` 列表通过状态开关停用或启用指定会员（停用时自动确认风险弹窗）。
 */
export async function toggleMemberStatusThroughUi(
  page: Page,
  memberId: string,
  targetStatus: 0 | 1,
): Promise<MemberAdminDetailVO> {
  const statusRespPromise = page.waitForResponse(
    (resp) =>
      resp.url().includes(`/admin/ext/member/users/${memberId}/status`) &&
      resp.request().method() === 'PUT',
    { timeout: 20_000 },
  );
  await page.getByTestId(`member-user-status-switch-${memberId}`).click();
  if (targetStatus === 1) {
    await confirmModalAction(page, ['确认停用', '确定']);
  }
  const updated = await unwrapResultResponse<MemberAdminDetailVO>(
    await statusRespPromise,
    'PUT /admin/ext/member/users/{id}/status',
  );
  expect(updated.status).toBe(targetStatus);
  return updated;
}

/**
 * 在 `66100` 列表点击「强退离线」并确认弹窗，强制注销目标会员全部 C 端在线会话。
 */
export async function kickoutMemberThroughUi(page: Page, memberId: string): Promise<void> {
  const kickoutRespPromise = page.waitForResponse(
    (resp) =>
      resp.url().includes(`/admin/ext/member/users/${memberId}/kickout`) &&
      resp.request().method() === 'POST',
    { timeout: 20_000 },
  );
  await page.getByTestId(`member-user-kickout-btn-${memberId}`).click();
  await confirmModalAction(page, ['确认强退离线', '确认', '确定']);
  await unwrapResultResponse<void>(
    await kickoutRespPromise,
    'POST /admin/ext/member/users/{id}/kickout',
  );
}

/**
 * 在 `390×844` 手机视口 H5 打开纯会员壳态首页，验证：
 * 1. 全程零 `/app/mall/` 网络请求；
 * 2. 底部导航栏严格仅渲染「首页」与「我的」2 栏（无「分类」与「购物车」）。
 */
export async function openMpHomePureMemberThroughUi(
  mpPage: Page,
  targetUrl: string,
): Promise<void> {
  const mallRequests: string[] = [];
  const onRequest = (req: { url(): string }) => {
    if (req.url().includes('/app/mall/')) {
      mallRequests.push(req.url());
    }
  };
  mpPage.on('request', onRequest);
  try {
    const bootRespPromise = mpPage.waitForResponse(
      (resp) => resp.url().includes('/app/auth/boot-config') && resp.request().method() === 'GET',
      { timeout: 25_000 },
    );
    await mpPage.goto(targetUrl, { waitUntil: 'domcontentloaded' });
    await bootRespPromise;
    await expect(mpPage.locator('.wd-tabbar-item')).toHaveCount(2, { timeout: 15_000 });
    const tabbarText = await mpPage.locator('.wd-tabbar').innerText();
    expect(tabbarText).toContain('首页');
    expect(tabbarText).toContain('我的');
    expect(tabbarText).not.toContain('分类');
    expect(tabbarText).not.toContain('购物车');
    expect(
      mallRequests,
      `纯会员态首页严禁发起 /app/mall/** 请求，实际观察到: ${mallRequests.join(', ')}`,
    ).toHaveLength(0);
  } finally {
    mpPage.off('request', onRequest);
  }
}

async function ensureMpAgreementChecked(mpPage: Page): Promise<void> {
  const wrapper = mpPage.getByTestId('auth-agreement-checkbox');
  await expect(wrapper).toBeVisible({ timeout: 15_000 });
  const checked = await wrapper
    .locator('.is-checked, [aria-checked="true"], input:checked')
    .count();
  if (checked === 0) {
    await wrapper.click();
  }
}

/**
 * 填充 UniApp H5 / Wot UI v2（`wd-input` / `wd-textarea`）输入控件。
 * H5 编译产物常将 `placeholder` 渲染为兄弟占位文本节点而非原生 `<input placeholder>` 属性，
 * 此处优先兼容原生属性，其次按组件容器内的精确占位文本定位其真实输入控件；
 * 若输入框预先有值导致占位节点隐藏，可通过 `fallbackLocator` 精准兜底。
 */
export async function fillWdInputByPlaceholder(
  mpPage: Page,
  placeholder: string,
  value: string,
  options: { optional?: boolean; fallbackSelector?: string; fallbackIndex?: number } = {},
): Promise<void> {
  const nativeField = mpPage.getByPlaceholder(placeholder).first();
  const wdField = mpPage
    .locator('.wd-input, .wd-textarea, uni-input, uni-textarea')
    .filter({ has: mpPage.getByText(placeholder, { exact: true }) })
    .locator('input, textarea')
    .first();
  const fallbackField = options.fallbackSelector
    ? mpPage.locator(options.fallbackSelector).nth(options.fallbackIndex ?? 0)
    : null;

  const resolveVisibleField = async () => {
    const candidates = fallbackField
      ? [nativeField, wdField, fallbackField]
      : [nativeField, wdField];
    for (const candidate of candidates) {
      if ((await candidate.count()) > 0 && (await candidate.isVisible().catch(() => false))) {
        return candidate;
      }
    }
    return null;
  };

  if (options.optional) {
    const field = await resolveVisibleField();
    if (field) {
      await field.fill(value);
    }
    return;
  }

  await expect
    .poll(async () => (await resolveVisibleField()) !== null, {
      message: `未找到占位文本为「${placeholder}」的可见输入控件`,
      timeout: 15_000,
    })
    .toBe(true);
  const field = await resolveVisibleField();
  if (!field) {
    throw new Error(`占位文本为「${placeholder}」的可见输入控件在填写前消失`);
  }
  await field.fill(value);
}

/**
 * 在手机视口 H5 登录页勾选协议并完成演示模拟登录（支持自定义手机号与昵称）。
 */
export async function loginMpByMockThroughUi(
  mpPage: Page,
  options: { phone?: string; nickname?: string } = {},
): Promise<MemberLoginVO> {
  await expect(mpPage.getByTestId('auth-mock-card')).toBeVisible({ timeout: 15_000 });
  if (options.phone || options.nickname) {
    const expandBtn = mpPage.getByText('自定义手机号/昵称').first();
    if (await expandBtn.isVisible().catch(() => false)) {
      await expandBtn.click();
    }
    if (options.phone) {
      await fillWdInputByPlaceholder(mpPage, '可选：自定义 11 位演示手机号', options.phone, {
        fallbackSelector: '[data-testid="auth-mock-card"] input',
        fallbackIndex: 0,
      });
    }
    if (options.nickname) {
      await fillWdInputByPlaceholder(mpPage, '可选：自定义演示会员昵称', options.nickname, {
        fallbackSelector: '[data-testid="auth-mock-card"] input',
        fallbackIndex: 1,
      });
    }
  }
  await ensureMpAgreementChecked(mpPage);
  const loginRespPromise = mpPage.waitForResponse(
    (resp) => resp.url().includes('/app/auth/mock/login') && resp.request().method() === 'POST',
    { timeout: 25_000 },
  );
  await mpPage.getByTestId('auth-mock-submit').click();
  const loginVo = await unwrapResultResponse<MemberLoginVO>(
    await loginRespPromise,
    'POST /app/auth/mock/login',
  );
  // 等待前端 applyLoginResult 完成（fetchProfile/fetchCart 及 navigateAfterLogin），避免迟到跳转覆盖后续导航
  await mpPage.waitForURL((url) => !url.hash.includes('/pages/auth/login'), { timeout: 30_000 });
  return loginVo;
}

/**
 * 在手机视口 H5 登录页触发短信发码，交由调用方经只读 Redis 探针取码后输入并完成登录。
 */
export async function loginMpBySmsThroughUi(
  mpPage: Page,
  phone: string,
  readCodeAfterSend: () => Promise<string>,
): Promise<MemberLoginVO> {
  await expect(mpPage.getByTestId('auth-tab-sms')).toBeVisible({ timeout: 15_000 });
  await fillWdInputByPlaceholder(mpPage, '请输入 11 位手机号', phone);

  const sendRespPromise = mpPage.waitForResponse(
    (resp) => resp.url().includes('/app/auth/sms/send') && resp.request().method() === 'POST',
    { timeout: 20_000 },
  );
  await mpPage.getByText('获取验证码', { exact: true }).click();
  await unwrapResultResponse<unknown>(await sendRespPromise, 'POST /app/auth/sms/send');

  const smsCode = await readCodeAfterSend();
  await fillWdInputByPlaceholder(mpPage, '请输入短信验证码', smsCode);
  await ensureMpAgreementChecked(mpPage);

  const loginRespPromise = mpPage.waitForResponse(
    (resp) => resp.url().includes('/app/auth/sms/login') && resp.request().method() === 'POST',
    { timeout: 25_000 },
  );
  await mpPage.getByText('登录 / 注册', { exact: true }).click();
  const loginVo = await unwrapResultResponse<MemberLoginVO>(
    await loginRespPromise,
    'POST /app/auth/sms/login',
  );
  // 等待前端 applyLoginResult 完成（fetchProfile/fetchCart 及 navigateAfterLogin），避免迟到跳转覆盖后续导航
  await mpPage.waitForURL((url) => !url.hash.includes('/pages/auth/login'), { timeout: 30_000 });
  return loginVo;
}

/**
 * 在手机视口 H5 个人资料页修改昵称并保存，同时通过文件选择器直传 PNG 头像。
 */
export async function updateMpProfileAndUploadAvatarThroughUi(
  mpPage: Page,
  profileUrl: string,
  input: {
    nickname: string;
    avatarPngBuffer: Buffer;
  },
): Promise<{ profile: MemberProfileVO; avatarUrl: string }> {
  await mpPage.goto(profileUrl, { waitUntil: 'domcontentloaded' });
  await expect(mpPage.getByText('保存资料', { exact: true })).toBeVisible({ timeout: 15_000 });
  await fillWdInputByPlaceholder(mpPage, '请输入会员昵称', input.nickname, {
    fallbackSelector: '.wd-input input',
    fallbackIndex: 0,
  });
  const saveRespPromise = mpPage.waitForResponse(
    (resp) => resp.url().includes('/app/member/profile') && resp.request().method() === 'PUT',
    { timeout: 20_000 },
  );
  await mpPage.getByText('保存资料', { exact: true }).click();
  const profile = await unwrapResultResponse<MemberProfileVO>(
    await saveRespPromise,
    'PUT /app/member/profile',
  );
  expect(profile.nickname).toBe(input.nickname);

  const uploadRespPromise = mpPage.waitForResponse(
    (resp) => resp.url().includes('/app/member/avatar') && resp.request().method() === 'POST',
    { timeout: 25_000 },
  );
  const fileChooserPromise = mpPage.waitForEvent('filechooser', { timeout: 15_000 });
  await mpPage.getByText('会员头像', { exact: true }).click();
  const fileChooser = await fileChooserPromise;
  await fileChooser.setFiles({
    name: 'e2e-mp-avatar.png',
    mimeType: 'image/png',
    buffer: input.avatarPngBuffer,
  });
  const uploadData = await unwrapResultResponse<{ avatarKey: string; avatarUrl: string }>(
    await uploadRespPromise,
    'POST /app/member/avatar',
  );
  expect(uploadData.avatarKey).toBeTruthy();
  expect(uploadData.avatarUrl).toBeTruthy();
  return { profile, avatarUrl: uploadData.avatarUrl };
}

/**
 * 在手机视口 H5 首页点击门店切换入口，选择目标门店并确认单活会话清理弹窗。
 */
export async function switchMpStoreThroughUi(
  mpPage: Page,
  targetTenantId: string,
  options: { expectConfirmModal?: boolean } = {},
): Promise<void> {
  await expect(mpPage.getByTestId('home-store-switch')).toBeVisible({ timeout: 15_000 });
  const listTenantsPromise = mpPage.waitForResponse(
    (resp) => resp.url().includes('/app/auth/tenants') && resp.request().method() === 'GET',
    { timeout: 20_000 },
  );
  await mpPage.getByTestId('home-store-switch').click();
  await listTenantsPromise;

  const targetItem = mpPage.getByTestId(`tenant-switch-item-${targetTenantId}`);
  await expect(targetItem).toBeVisible({ timeout: 15_000 });

  const bootRespPromise = mpPage.waitForResponse(
    (resp) => resp.url().includes('/app/auth/boot-config') && resp.request().method() === 'GET',
    { timeout: 25_000 },
  );
  await targetItem.click();

  if (options.expectConfirmModal) {
    const confirmBtn = mpPage
      .locator('.uni-modal__btn_primary:visible, .uni-modal__btn:has-text("确定"):visible')
      .first();
    if (await confirmBtn.isVisible({ timeout: 5_000 }).catch(() => false)) {
      await confirmBtn.click();
    }
  }
  await bootRespPromise;
}

/**
 * 断言目标门店停用后手机视口 H5 进入全屏 `BootFallbackView`（「门店暂不可用」）且不死循环跳转登录页。
 */
export async function assertMpTenantUnavailableFallback(
  mpPage: Page,
  targetUrl: string,
): Promise<void> {
  // 先跳离同源 SPA 文档再进入目标 URL，强制冷启动触发 App.vue onLaunch 重拉 boot-config（仅 hash 变更不会重载）
  await mpPage.goto('about:blank', { waitUntil: 'domcontentloaded' });
  const bootRespPromise = mpPage.waitForResponse(
    (resp) => resp.url().includes('/app/auth/boot-config') && resp.request().method() === 'GET',
    { timeout: 25_000 },
  );
  await mpPage.goto(targetUrl, { waitUntil: 'domcontentloaded' });
  const resp = await bootRespPromise;
  const body = (await resp.json().catch(() => ({}))) as { code?: number };
  expect(body.code, '停用门店请求 boot-config 预期返回 101005').toBe(101005);

  await expect(mpPage.getByText('门店暂不可用')).toBeVisible({ timeout: 15_000 });
  await expect(mpPage.getByText('重新加载')).toBeVisible({ timeout: 10_000 });
  expect(mpPage.url(), '101005 兜底视图严禁循环跳转登录页').not.toContain('/pages/auth/login');
}

// ==============================================================================
// 双轨管理端 66200 四渠道终端与 66300 原生 App 三态版本发布 UI 动作（Spec 12A / 12D）
// ==============================================================================

const MEMBER_CLIENT_CHANNEL_LABELS = {
  WECHAT_MP: '微信小程序',
  WECHAT_APP: '微信 App',
  APPLE: 'Apple 登录',
  MOBILE_APP: '原生 App 壳',
} as const;

export type MemberClientChannelType = keyof typeof MEMBER_CLIENT_CHANNEL_LABELS;

async function selectMemberDropdownOption(
  page: Page,
  variant: AdminWebVariant,
  testId: string,
  optionLabel: string,
): Promise<void> {
  const trigger = page.getByTestId(testId);
  await expect(trigger).toBeVisible({ timeout: 10_000 });
  await trigger.click();
  const optionSelector =
    variant === 'admin-web-vben'
      ? '.ant-select-dropdown:visible .ant-select-item-option'
      : '.el-select-dropdown:visible .el-select-dropdown__item';
  const option = page.locator(optionSelector).filter({ hasText: optionLabel }).first();
  await expect(option).toBeVisible({ timeout: 10_000 });
  await option.click();
}

async function fillMemberNumberInput(page: Page, testId: string, value: number): Promise<void> {
  const input = await resolveInputLocator(page, testId);
  await input.fill(String(value));
  await input.blur();
}

async function selectMemberRadioOption(
  page: Page,
  testId: string,
  optionLabel: string,
): Promise<void> {
  const group = page.getByTestId(testId);
  await expect(group).toBeVisible({ timeout: 10_000 });
  await group.getByText(optionLabel, { exact: true }).click();
}

/**
 * 在双轨管理端 `66200` 新增四渠道任意类型终端应用，并断言响应体与列表视图零明文密钥/私钥泄漏。
 */
export async function createMemberClientByChannelThroughUi(
  page: Page,
  variant: AdminWebVariant,
  input: {
    channelType: MemberClientChannelType;
    clientName: string;
    appId: string;
    appSecret?: string;
    appleTeamId?: string;
    appleKeyId?: string;
    applePrivateKeyPem?: string;
    applePrivateKeySecretAnchor?: string;
    platformShared?: boolean;
  },
): Promise<MemberClientVO> {
  await page.getByTestId('member-client-add-btn').click();
  const drawer = page.getByTestId('member-client-form-drawer');
  await expect(drawer).toBeVisible({ timeout: 10_000 });

  if (input.channelType !== 'WECHAT_MP') {
    await selectMemberDropdownOption(
      page,
      variant,
      'member-client-channel-select',
      MEMBER_CLIENT_CHANNEL_LABELS[input.channelType],
    );
  }

  await fillTestIdInput(page, 'member-client-name-input', input.clientName);
  await fillTestIdInput(page, 'member-client-appid-input', input.appId);

  if (input.channelType === 'MOBILE_APP') {
    await expect(page.getByTestId('member-client-mobile-app-hint')).toBeVisible({ timeout: 5_000 });
    await expect(page.getByTestId('member-client-secret-input')).toHaveCount(0);
    await expect(page.getByTestId('member-client-apple-pem-input')).toHaveCount(0);
  } else if (input.channelType === 'APPLE') {
    await expect(page.getByTestId('member-client-apple-hint')).toBeVisible({ timeout: 5_000 });
    await expect(page.getByTestId('member-client-secret-input')).toHaveCount(0);
    if (input.appleTeamId) {
      await fillTestIdInput(page, 'member-client-apple-team-id-input', input.appleTeamId);
    }
    if (input.appleKeyId) {
      await fillTestIdInput(page, 'member-client-apple-key-id-input', input.appleKeyId);
    }
    if (input.applePrivateKeyPem) {
      await fillTestIdInput(page, 'member-client-apple-pem-input', input.applePrivateKeyPem);
    }
  } else if (input.appSecret) {
    await fillTestIdInput(page, 'member-client-secret-input', input.appSecret);
  }

  if (input.platformShared) {
    const sharedSwitch = page.getByTestId('member-client-platform-shared-switch');
    await expect(sharedSwitch).toBeVisible({ timeout: 5_000 });
    await sharedSwitch.click();
  }

  const createRespPromise = page.waitForResponse(
    (resp) =>
      resp.url().endsWith('/admin/ext/member/clients') && resp.request().method() === 'POST',
    { timeout: 20_000 },
  );
  await page.getByTestId('member-client-submit-btn').click();
  const created = await unwrapResultResponse<MemberClientVO>(
    await createRespPromise,
    'POST /admin/ext/member/clients',
  );

  const leakAnchor = input.appSecret ?? input.applePrivateKeySecretAnchor ?? '';
  if (leakAnchor) {
    assertMemberClientSecretNeverLeaked(created, leakAnchor, `新增 ${input.channelType} 响应`);
  }
  await expect(drawer).toBeHidden({ timeout: 10_000 });
  await expect(page.getByTestId(`member-client-edit-btn-${created.id}`)).toBeVisible({
    timeout: 15_000,
  });
  if (leakAnchor) {
    const tableText = await page.getByTestId('member-clients-table').innerText();
    assertMemberClientSecretNeverLeaked(tableText, leakAnchor, `终端应用列表文本(${input.channelType})`);
  }
  return created;
}

/**
 * 在双轨管理端 `66200` 编辑 `APPLE` 终端应用，保持 `.p8` 私钥留空提交并校验掩码保留且零明文泄漏。
 */
export async function editAppleClientKeepPrivateKeyThroughUi(
  page: Page,
  clientId: string,
  newClientName: string,
  originalPrivateKeySecretAnchor: string,
): Promise<MemberClientVO> {
  const detailRespPromise = page.waitForResponse(
    (resp) =>
      resp.url().includes(`/admin/ext/member/clients/${clientId}`) &&
      resp.request().method() === 'GET',
    { timeout: 15_000 },
  );
  await page.getByTestId(`member-client-edit-btn-${clientId}`).click();
  const detail = await unwrapResultResponse<MemberClientVO>(
    await detailRespPromise,
    'GET /admin/ext/member/clients/{id}',
  );
  assertMemberClientSecretNeverLeaked(detail, originalPrivateKeySecretAnchor, '编辑态 Apple 详情响应');

  const drawer = page.getByTestId('member-client-form-drawer');
  await expect(drawer).toBeVisible({ timeout: 10_000 });
  await expect(page.getByTestId('member-client-apple-pem-masked')).toBeVisible({ timeout: 10_000 });
  const drawerText = await drawer.innerText();
  assertMemberClientSecretNeverLeaked(drawerText, originalPrivateKeySecretAnchor, 'Apple 编辑抽屉文本');

  await fillTestIdInput(page, 'member-client-name-input', newClientName);
  const updateRespPromise = page.waitForResponse(
    (resp) =>
      resp.url().includes(`/admin/ext/member/clients/${clientId}`) &&
      resp.request().method() === 'PUT',
    { timeout: 20_000 },
  );
  await page.getByTestId('member-client-submit-btn').click();
  const updated = await unwrapResultResponse<MemberClientVO>(
    await updateRespPromise,
    'PUT /admin/ext/member/clients/{id}',
  );
  assertMemberClientSecretNeverLeaked(updated, originalPrivateKeySecretAnchor, '更新态 Apple 响应');
  expect(updated.clientName).toBe(newClientName);
  expect(updated.secretMasked).toBeTruthy();
  await expect(drawer).toBeHidden({ timeout: 10_000 });
  return updated;
}

/**
 * 导航进入后台 `66300` 原生 App 版本发布页并等待列表首刷完成。
 */
export async function openExtMemberVersionsPage(page: Page): Promise<void> {
  const listPromise = page
    .waitForResponse(
      (resp) =>
        resp.url().includes('/admin/ext/member/versions/page') && resp.request().method() === 'GET',
      { timeout: 15_000 },
    )
    .catch(() => null);
  await navigateMenuOrUrl(page, '版本发布', '/ext/member/versions');
  await listPromise;
  await expect(page.getByTestId('ext-member-versions-page')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId('member-versions-table')).toBeVisible({ timeout: 15_000 });
}

/**
 * 在双轨管理端 `66300` 新增原生 App 版本记录（支持草稿/直接发布）。
 */
export async function createAppVersionThroughUi(
  page: Page,
  input: {
    platform: MemberAppVersionPlatform;
    versionName: string;
    versionCode: number;
    minSupportedCode: number;
    downloadUrl: string;
    status?: 0 | 1;
    updateLog?: string;
    remark?: string;
  },
): Promise<MemberAppVersionVO> {
  await page.getByTestId('member-version-add-btn').click();
  const dialog = page.getByTestId('member-version-form-dialog');
  await expect(dialog).toBeVisible({ timeout: 10_000 });

  await selectMemberRadioOption(
    page,
    'member-version-platform-group',
    input.platform === 'IOS' ? 'iOS' : 'Android',
  );
  await fillTestIdInput(page, 'member-version-name-input', input.versionName);
  await fillMemberNumberInput(page, 'member-version-code-input', input.versionCode);
  await fillMemberNumberInput(page, 'member-version-min-code-input', input.minSupportedCode);
  await fillTestIdInput(page, 'member-version-url-input', input.downloadUrl);

  if (input.status !== undefined) {
    await selectMemberRadioOption(
      page,
      'member-version-status-group',
      input.status === 0 ? '已发布' : '草稿/下线',
    );
  }
  if (input.updateLog !== undefined) {
    await fillTestIdInput(page, 'member-version-log-input', input.updateLog);
  }
  if (input.remark !== undefined) {
    await fillTestIdInput(page, 'member-version-remark-input', input.remark);
  }

  const createRespPromise = page.waitForResponse(
    (resp) =>
      resp.url().endsWith('/admin/ext/member/versions') && resp.request().method() === 'POST',
    { timeout: 20_000 },
  );
  await page.getByTestId('member-version-submit-btn').click();
  const created = await unwrapResultResponse<MemberAppVersionVO>(
    await createRespPromise,
    'POST /admin/ext/member/versions',
  );
  await expect(dialog).toBeHidden({ timeout: 10_000 });
  await expect(page.getByTestId(`member-version-edit-btn-${created.id}`)).toBeVisible({
    timeout: 15_000,
  });
  return created;
}

/**
 * 在双轨管理端 `66300` 编辑既有原生 App 版本记录。
 */
export async function editAppVersionThroughUi(
  page: Page,
  versionId: string,
  patch: {
    versionName?: string;
    versionCode?: number;
    minSupportedCode?: number;
    downloadUrl?: string;
    updateLog?: string;
    remark?: string;
  },
): Promise<MemberAppVersionVO> {
  const detailRespPromise = page.waitForResponse(
    (resp) =>
      resp.url().includes(`/admin/ext/member/versions/${versionId}`) &&
      resp.request().method() === 'GET',
    { timeout: 15_000 },
  );
  await page.getByTestId(`member-version-edit-btn-${versionId}`).click();
  await unwrapResultResponse<MemberAppVersionVO>(
    await detailRespPromise,
    'GET /admin/ext/member/versions/{id}',
  );

  const dialog = page.getByTestId('member-version-form-dialog');
  await expect(dialog).toBeVisible({ timeout: 10_000 });

  if (patch.versionName !== undefined) {
    await fillTestIdInput(page, 'member-version-name-input', patch.versionName);
  }
  if (patch.versionCode !== undefined) {
    await fillMemberNumberInput(page, 'member-version-code-input', patch.versionCode);
  }
  if (patch.minSupportedCode !== undefined) {
    await fillMemberNumberInput(page, 'member-version-min-code-input', patch.minSupportedCode);
  }
  if (patch.downloadUrl !== undefined) {
    await fillTestIdInput(page, 'member-version-url-input', patch.downloadUrl);
  }
  if (patch.updateLog !== undefined) {
    await fillTestIdInput(page, 'member-version-log-input', patch.updateLog);
  }
  if (patch.remark !== undefined) {
    await fillTestIdInput(page, 'member-version-remark-input', patch.remark);
  }

  const updateRespPromise = page.waitForResponse(
    (resp) =>
      resp.url().includes(`/admin/ext/member/versions/${versionId}`) &&
      resp.request().method() === 'PUT',
    { timeout: 20_000 },
  );
  await page.getByTestId('member-version-submit-btn').click();
  const updated = await unwrapResultResponse<MemberAppVersionVO>(
    await updateRespPromise,
    'PUT /admin/ext/member/versions/{id}',
  );
  await expect(dialog).toBeHidden({ timeout: 10_000 });
  return updated;
}

/**
 * 在双轨管理端 `66300` 切换应用版本发布/下线状态（发布态额外断言删除按钮禁用）。
 */
export async function toggleAppVersionStatusThroughUi(
  page: Page,
  versionId: string,
  targetStatus: 0 | 1,
): Promise<MemberAppVersionVO> {
  await page.getByTestId(`member-version-publish-btn-${versionId}`).click();
  const statusRespPromise = page.waitForResponse(
    (resp) =>
      resp.url().includes(`/admin/ext/member/versions/${versionId}/status`) &&
      resp.request().method() === 'PUT',
    { timeout: 20_000 },
  );
  await confirmModalAction(
    page,
    targetStatus === 0 ? ['确认发布', '确定'] : ['确认下线', '确定'],
  );
  const updated = await unwrapResultResponse<MemberAppVersionVO>(
    await statusRespPromise,
    'PUT /admin/ext/member/versions/{id}/status',
  );
  expect(updated.status).toBe(targetStatus);
  if (targetStatus === 0) {
    await expect(page.getByTestId(`member-version-delete-btn-${versionId}`)).toBeDisabled({
      timeout: 10_000,
    });
  }
  return updated;
}
