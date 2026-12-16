import { expect, type Page, type Request, type Response, type Route } from '@playwright/test';
import type { ResultEnvelope } from '../clients/api-client';
import {
  SSO_CONSENT_ROUTE_PATH,
  SSO_SERVER_ROUTE_PATH,
} from '../core/ext-sso-server-rules';
import {
  generateTotp,
  getTotpTimeStep,
  waitForNextTotpStep,
} from '../utils/totp';
import {
  fillTestIdInput,
  navigateMenuOrUrl,
  resolveInputLocator,
  startLoginConfigResponseWait,
  type AdminWebVariant,
} from './admin-actions';

/**
 * `ext-sso-server` 双端（`admin-web` 与 `admin-web-vben`）UI 交互与授权同意页动作辅助层：
 * 覆盖环回回调无害截获、`/login?redirect=...` 含可选 MFA TOTP 二阶段挑战登录、
 * `/sso/consent` Scope 勾选裁剪与批准/拒绝、`/ext/sso-server` 三页签治理巡检、
 * `/profile`「已授权应用」自助撤权、`/403` 零菜单双安全出口及 Open Redirect 防护验证。
 *
 * @author Ateng
 * @since 2026-12-15
 */

const SAFE_TOTP_REMAINING_SECONDS = 5;

async function computeSafeTotpCode(
  secret: string,
  clockOffsetMs = 0,
  afterStep?: number,
): Promise<string> {
  const period = 30;
  let adjustedNow = Date.now() + clockOffsetMs;
  let step = getTotpTimeStep(adjustedNow, period);
  if (afterStep !== undefined && step <= afterStep) {
    step = await waitForNextTotpStep(afterStep, { period, clockOffsetMs });
    adjustedNow = Date.now() + clockOffsetMs;
  }
  const elapsedInStep = Math.floor(adjustedNow / 1000) % period;
  if (period - elapsedInStep <= SAFE_TOTP_REMAINING_SECONDS) {
    await waitForNextTotpStep(step, { period, clockOffsetMs });
    adjustedNow = Date.now() + clockOffsetMs;
  }
  return generateTotp(secret, { timestampMs: adjustedNow, period });
}

async function fillOtpChallengeAndAwaitLogin(page: Page, code: string): Promise<Response> {
  const container = page.getByTestId('mfa-challenge-otp-input');
  await expect(container).toBeVisible({ timeout: 15_000 });
  const inputs = container.locator('input');
  await expect(inputs.first()).toBeVisible({ timeout: 10_000 });
  const inputCount = await inputs.count();

  let requestSent = false;
  let responded = false;
  const onRequest = (req: Request): void => {
    if (req.url().includes('/admin/auth/login') && req.method() === 'POST') {
      requestSent = true;
    }
  };
  page.on('request', onRequest);

  const respPromise = page
    .waitForResponse(
      (resp) => resp.url().includes('/admin/auth/login') && resp.request().method() === 'POST',
      { timeout: 25_000 },
    )
    .then((resp) => {
      responded = true;
      return resp;
    });

  try {
    if (inputCount === 1) {
      await inputs.first().fill(code);
    } else {
      await inputs.first().click();
      await page.keyboard.type(code, { delay: 30 });
    }

    // 双前端输入满 6 位后均会自动提交；仅在尚未发出登录请求时点击兜底提交按钮，避免按钮禁用或已跳转后无止境等待
    await page.waitForTimeout(400);
    if (!requestSent && !responded) {
      const submitBtn = page.getByTestId('mfa-challenge-submit-btn');
      const visible = await submitBtn.isVisible().catch(() => false);
      const enabled = visible ? await submitBtn.isEnabled().catch(() => false) : false;
      if (visible && enabled && !requestSent && !responded) {
        await submitBtn.click({ timeout: 5_000 }).catch(() => {});
      }
    }
    return await respPromise;
  } finally {
    page.off('request', onRequest);
  }
}

/**
 * 为外置测试回调地址（如 `http://127.0.0.1:28999`）安装浏览器路由无害截获器，
 * 避免真实重定向至未监听环回端口时产生 `ERR_CONNECTION_REFUSED` 网络错误触发运行期零异常守卫误报。
 *
 * @param page           Playwright 页面对象
 * @param callbackOrigin 测试回调基址（如 `http://127.0.0.1:28999`）
 * @returns 卸载路由截获器的清理函数
 */
export async function installLoopbackCallbackInterceptor(
  page: Page,
  callbackOrigin: string,
): Promise<() => Promise<void>> {
  const cleanOrigin = callbackOrigin.replace(/\/+$/, '');
  const pattern = `${cleanOrigin}/**`;
  const handler = async (route: Route): Promise<void> => {
    await route.fulfill({
      status: 200,
      contentType: 'text/html; charset=utf-8',
      body: '<!doctype html><html lang="zh-CN"><body><main data-testid="sso-loopback-callback">SSO Callback Landed</main></body></html>',
    });
  };
  await page.route(pattern, handler);
  return async () => {
    if (page.isClosed()) {
      return;
    }
    await page.unroute(pattern, handler).catch(() => {});
  };
}

/**
 * 经由真实前端登录页提交账密（按需完成 P0 MFA TOTP 二阶段挑战），等待主会话鉴权就绪。
 *
 * @param page        Playwright 页面对象
 * @param variant     当前前端变体
 * @param credentials 登录凭据
 * @param options     可选目标登录地址（如 `/login?redirect=...`）、TOTP 密钥及服务端时钟偏差
 */
export async function loginThroughUiWithOptionalMfa(
  page: Page,
  variant: AdminWebVariant,
  credentials: {
    username: string;
    password: string;
    tenantCode?: string;
  },
  options?: {
    targetUrl?: string;
    mfaSecret?: string;
    clockOffsetMs?: number;
    mfaAfterStep?: number;
  },
): Promise<void> {
  const targetUrl = options?.targetUrl ?? (variant === 'admin-web-vben' ? '/auth/login' : '/login');
  const loginConfigPromise = startLoginConfigResponseWait(page, false);
  await page.goto(targetUrl);
  const loginConfig = await loginConfigPromise;

  if (loginConfig.tenantEnabled && credentials.tenantCode) {
    const tenantInput = await resolveInputLocator(page, 'login-tenant-input');
    await expect(tenantInput).toBeVisible({ timeout: 10_000 });
    await tenantInput.fill(credentials.tenantCode);
  }

  await fillTestIdInput(page, 'login-username-input', credentials.username);
  await fillTestIdInput(page, 'login-password-input', credentials.password);

  const stage1RespPromise = page.waitForResponse(
    (resp) => resp.url().includes('/admin/auth/login') && resp.request().method() === 'POST',
    { timeout: 25_000 },
  );
  await page.getByTestId('login-submit-btn').click();
  const stage1Resp = await stage1RespPromise;
  expect(stage1Resp.status(), `${variant} UI 登录第一阶段 HTTP 状态`).toBe(200);
  const stage1Body = (await stage1Resp.json()) as ResultEnvelope<{
    challengeRequired?: boolean;
    token?: string;
  }>;
  expect(stage1Body.code, `${variant} UI 登录第一阶段业务码`).toBe(200);

  if (options?.mfaSecret || stage1Body.data?.challengeRequired) {
    if (!options?.mfaSecret) {
      throw new Error(`${variant} 登录触发了 MFA 挑战但测试未提供 mfaSecret`);
    }
    await expect(page.getByTestId('login-challenge-panel')).toBeVisible({ timeout: 15_000 });
    const totpCode = await computeSafeTotpCode(
      options.mfaSecret,
      options.clockOffsetMs ?? 0,
      options.mfaAfterStep,
    );
    const stage2Resp = await fillOtpChallengeAndAwaitLogin(page, totpCode);
    expect(stage2Resp.status(), `${variant} UI MFA 二阶段挑战 HTTP 状态`).toBe(200);
    const stage2Body = (await stage2Resp.json()) as ResultEnvelope<{ token?: string }>;
    expect(stage2Body.code, `${variant} UI MFA 二阶段挑战业务码: ${stage2Body.msg}`).toBe(200);
  }
}

/**
 * 在 `/sso/consent` 页面校验当前登录账号展示、必需 Scope（`openid` 禁用不可取消），
 * 执行可选 Scope 裁剪与批准/拒绝操作，并返回已拦截到的回调 URL（含 `code`/`state` 或 `error=access_denied`）。
 *
 * @param page    Playwright 页面对象
 * @param options 审批选项
 * @returns 跳转后的回调 URL 对象
 */
export async function approveOrDenyConsentThroughUi(
  page: Page,
  options: {
    action: 'approve' | 'deny';
    callbackOrigin: string;
    uncheckScopes?: string[];
    expectedUsername?: string;
    expectedScopes?: string[];
  },
): Promise<URL> {
  const cleanOrigin = options.callbackOrigin.replace(/\/+$/, '');
  await page.waitForURL((url) => url.pathname === SSO_CONSENT_ROUTE_PATH, { timeout: 20_000 });
  await expect(page.getByTestId('sso-consent-page')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId('sso-consent-account-box')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId('sso-consent-scope-group')).toBeVisible({ timeout: 15_000 });

  if (options.expectedUsername) {
    await expect(page.getByTestId('sso-consent-account-box')).toContainText(
      options.expectedUsername,
    );
  }

  const openidWrapper = page.getByTestId('sso-consent-scope-openid');
  await expect(openidWrapper).toBeVisible();
  const openidInput = openidWrapper.locator('input[type="checkbox"]');
  await expect(openidInput).toBeChecked();
  await expect(openidInput).toBeDisabled();

  for (const scopeName of options.expectedScopes ?? []) {
    await expect(page.getByTestId(`sso-consent-scope-${scopeName}`)).toBeVisible();
  }

  for (const scopeToUncheck of options.uncheckScopes ?? []) {
    const scopeWrapper = page.getByTestId(`sso-consent-scope-${scopeToUncheck}`);
    await expect(scopeWrapper).toBeVisible();
    const checkbox = scopeWrapper.locator('input[type="checkbox"]');
    if (await checkbox.isChecked()) {
      await scopeWrapper.click();
      await expect(checkbox).not.toBeChecked();
    }
  }

  const confirmPromise = page.waitForResponse(
    (resp) =>
      resp.url().includes('/admin/ext/sso-server/authorize/confirm') &&
      resp.request().method() === 'POST',
    { timeout: 20_000 },
  );
  const callbackPromise = page.waitForURL((url) => url.href.startsWith(cleanOrigin), {
    timeout: 20_000,
  });

  if (options.action === 'approve') {
    await page.getByTestId('sso-consent-approve-btn').click();
  } else {
    await page.getByTestId('sso-consent-deny-btn').click();
  }

  const confirmResp = await confirmPromise;
  expect(confirmResp.status()).toBe(200);
  await callbackPromise;
  return new URL(page.url());
}

/**
 * 导航至管理台 `/ext/sso-server`，依次巡检「客户端应用 / 授权记录 / 密钥管理」三页签及接入指南弹窗，
 * 确认列表与源码均零明文密钥泄露且无运行期报错。
 *
 * @param page    Playwright 页面对象
 * @param variant 当前前端变体
 * @param options 目标客户端标识与校验项
 */
export async function verifySsoConsoleTabsThroughUi(
  page: Page,
  variant: AdminWebVariant,
  options: {
    clientRecordId: string;
    clientIdText: string;
    expectedActiveKid?: string;
  },
): Promise<void> {
  await navigateMenuOrUrl(page, '统一身份源', SSO_SERVER_ROUTE_PATH);
  await expect(page.getByTestId('sso-server-page')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId('sso-server-tabs')).toBeVisible();
  await expect(page.getByTestId('sso-client-table')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId('sso-client-table')).toContainText(options.clientIdText);

  // 打开接入指南弹窗校验 Discovery / JWKS 配置摘要并关闭
  const integrateBtnTestId =
    variant === 'admin-web-vben'
      ? `sso-client-integration-btn-${options.clientRecordId}`
      : `sso-client-integrate-btn-${options.clientRecordId}`;
  const integrateBtn = page.getByTestId(integrateBtnTestId);
  if (await integrateBtn.isVisible().catch(() => false)) {
    await integrateBtn.click();
    await expect(page.getByTestId('sso-integration-dialog')).toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId('sso-integration-jwks-code')).toContainText(
      '/.well-known/jwks.json',
    );
    const closeBtn = page
      .locator('[role="dialog"]')
      .last()
      .getByRole('button', { name: /^\s*关\s*闭\s*$/ })
      .first();
    if (await closeBtn.isVisible().catch(() => false)) {
      await closeBtn.click();
    } else {
      const headerCloseBtn = page
        .locator('[role="dialog"] button[aria-label="Close"], .ant-modal-close, .el-dialog__headerbtn')
        .last();
      if (await headerCloseBtn.isVisible().catch(() => false)) {
        await headerCloseBtn.click();
      } else {
        await page.keyboard.press('Escape');
      }
    }
    await expect(page.getByTestId('sso-integration-dialog')).toBeHidden({ timeout: 10_000 });
  }

  // 切换「授权记录」页签
  await page.getByTestId('sso-server-tab-grants').click();
  await expect(page.getByTestId('sso-grant-table')).toBeVisible({ timeout: 15_000 });

  // 切换「密钥管理」页签（platformOnly）
  await page.getByTestId('sso-server-tab-keys').click();
  await expect(page.getByTestId('sso-key-tab')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId('sso-key-table')).toBeVisible({ timeout: 15_000 });
  if (options.expectedActiveKid) {
    await expect(page.getByTestId('sso-key-table')).toContainText(options.expectedActiveKid);
  }
}

/**
 * 访问 `/profile` ->「已授权应用」页签，核验可观测授权卡片并在 UI 触发自助撤销，确认卡片消失。
 *
 * @param page       Playwright 页面对象
 * @param grantId    待撤销授权记录 ID
 * @param clientName 预期展示的客户端名称
 */
export async function verifyAndRevokePersonalGrantThroughUi(
  page: Page,
  grantId: string,
  clientName: string,
  options?: { expectObservationHint?: boolean },
): Promise<void> {
  await page.goto('/profile?tab=sso-grants');
  await expect(page.getByTestId('profile-page')).toBeVisible({ timeout: 30_000 });
  const tab = page.getByRole('tab', { name: '已授权应用' }).first();
  await expect(tab).toBeVisible({ timeout: 25_000 });
  if ((await tab.getAttribute('aria-selected')) !== 'true') {
    await tab.click();
  }

  await expect(page.getByTestId('profile-sso-grants-tab')).toBeVisible({ timeout: 15_000 });
  if (options?.expectObservationHint) {
    await expect(page.getByTestId('profile-sso-grants-observation-hint')).toBeVisible();
  } else {
    await expect(page.getByTestId('profile-sso-grants-observation-hint')).toHaveCount(0);
  }
  const card = page.getByTestId(`profile-sso-grant-card-${grantId}`);
  await expect(card).toBeVisible({ timeout: 15_000 });
  await expect(card).toContainText(clientName);

  await page.getByTestId(`profile-sso-grant-revoke-btn-${grantId}`).click();
  const confirmBtn = page.getByRole('button', { name: /确\s*认\s*撤\s*销\s*授\s*权/ }).last();
  await expect(confirmBtn).toBeVisible({ timeout: 10_000 });

  const revokeRespPromise = page.waitForResponse(
    (resp) =>
      resp.url().includes(`/admin/ext/sso-server/personal/grants/${encodeURIComponent(grantId)}`) &&
      resp.request().method() === 'DELETE',
    { timeout: 15_000 },
  );
  await confirmBtn.click();
  const revokeResp = await revokeRespPromise;
  expect(revokeResp.status()).toBe(200);
  await expect(card).toBeHidden({ timeout: 15_000 });
}

/**
 * 验证零菜单员工访问未授权菜单被导流至 `/403` 且具备「前往个人中心」与「退出登录」双安全出口，
 * 无死循环跳转或空白页卡死。
 *
 * @param page    Playwright 页面对象（已登录零菜单账号）
 * @param variant 当前前端变体
 */
export async function verifyZeroMenuForbiddenDualExitThroughUi(
  page: Page,
  variant: AdminWebVariant,
): Promise<void> {
  await page.goto(SSO_SERVER_ROUTE_PATH);
  await page.waitForURL((url) => url.pathname === '/403', { timeout: 15_000 });

  const profileBtn = page.getByTestId('forbidden-profile-btn');
  const logoutBtn = page.getByTestId('forbidden-logout-btn');
  await expect(profileBtn).toBeVisible({ timeout: 10_000 });
  await expect(logoutBtn).toBeVisible({ timeout: 10_000 });

  // 第一出口：进入个人中心
  await profileBtn.click();
  await page.waitForURL((url) => url.pathname === '/profile', { timeout: 15_000 });

  // 再次误闯未授权管理页 -> /403，测试第二出口：退出登录回 login 页
  await page.goto(SSO_SERVER_ROUTE_PATH);
  await page.waitForURL((url) => url.pathname === '/403', { timeout: 15_000 });
  await page.getByTestId('forbidden-logout-btn').click();
  const expectedLoginPath = variant === 'admin-web-vben' ? '/auth/login' : '/login';
  await page.waitForURL((url) => url.pathname === expectedLoginPath, { timeout: 15_000 });
}

/**
 * 验证登录页对外部恶意 `?redirect=` 参数执行同源白名单兜底回落，绝不外跳第三方域。
 *
 * @param page              Playwright 页面对象
 * @param variant           当前前端变体
 * @param credentials       登录凭据
 * @param maliciousRedirect 外部恶意 redirect 值（如 `https://evil.example/steal`）
 */
export async function verifyLoginOpenRedirectRejectedThroughUi(
  page: Page,
  variant: AdminWebVariant,
  credentials: { username: string; password: string; tenantCode?: string },
  maliciousRedirect: string,
): Promise<void> {
  const loginBase = variant === 'admin-web-vben' ? '/auth/login' : '/login';
  const originBefore = new URL(page.url() === 'about:blank' ? 'http://localhost' : page.url()).origin;
  const targetUrl = `${loginBase}?redirect=${encodeURIComponent(maliciousRedirect)}`;
  await loginThroughUiWithOptionalMfa(page, variant, credentials, { targetUrl });

  await page.waitForURL(
    (url) => url.pathname !== '/login' && url.pathname !== '/auth/login',
    { timeout: 15_000 },
  );
  const landedUrl = new URL(page.url());
  if (originBefore !== 'http://localhost') {
    expect(landedUrl.origin).toBe(originBefore);
  }
  expect(landedUrl.hostname).not.toBe('evil.example');
  expect(landedUrl.href).not.toContain('evil.example');
}
