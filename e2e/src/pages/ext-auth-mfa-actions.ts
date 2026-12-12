import { expect, type Page, type Response } from '@playwright/test';
import type {
  AdminLoginResponse,
  LoginConfigResponse,
  PageResult,
  ResultEnvelope,
} from '../clients/api-client';
import type { MfaRawEnvelopeResult } from '../clients/ext-auth-mfa-api-client';
import {
  assertLoginConfigWithMfaEnabled,
  assertMfaChallengeResponseValid,
  assertMfaRecordSanitized,
  assertMfaRecoveryCodesValid,
  assertMfaSetupOrBindInitValid,
  type MfaAdminRecordPayload,
  type MfaBindInitPayload,
  type MfaRecoveryCodesPayload,
  type MfaSetupInitPayload,
  type PersonalMfaStatusPayload,
} from '../core/ext-auth-mfa-rules';
import { generateTotp, getTotpTimeStep, waitForNextTotpStep } from '../utils/totp';
import {
  type AdminWebVariant,
  fillTestIdInput,
  filterPageByPlaceholder,
  navigateMenuOrUrl,
  resolveInputLocator,
  startLoginConfigResponseWait,
} from './admin-actions';

/**
 * 双轨管理端（`admin-web` Element Plus 与 `admin-web-vben` Antdv-Next）`ext-auth-mfa` 页面动作适配器：
 * 封装登录期 `login-challenge` 强制首绑与二次验证、恢复码确认防吞面板、个人中心绑定/重生成/解绑，
 * 以及管理台 `54000` 台账检索与二次确认强退交互。
 *
 * @author Ateng
 * @since 2026-12-11
 */

async function enterOtpDigitsAndAwaitResponse(
  page: Page,
  otpContainerTestId: string,
  code: string,
  waitUrlPart: string,
  fallbackSubmitTestId?: string,
): Promise<Response> {
  const container = page.getByTestId(otpContainerTestId);
  await expect(container).toBeVisible({ timeout: 15_000 });

  const inputs = container.locator('input');
  await expect(inputs.first()).toBeVisible({ timeout: 10_000 });
  const inputCount = await inputs.count();

  let responded = false;
  const respPromise = page
    .waitForResponse(
      (resp) => resp.url().includes(waitUrlPart) && resp.request().method() === 'POST',
      { timeout: 25_000 },
    )
    .then((resp) => {
      responded = true;
      return resp;
    });

  if (inputCount === 1) {
    await inputs.first().fill(code);
  } else {
    await inputs.first().click();
    await page.keyboard.type(code, { delay: 30 });
  }

  // 双前端（AtengOtpInput @complete 与 Antdv InputOTP @change）会在输入满 6 位时自动提交，
  // 仅在 350ms 内未观察到自动提交时点击按钮，避免并发重复请求。
  await page.waitForTimeout(350);
  if (!responded && fallbackSubmitTestId) {
    const submitBtn = page.getByTestId(fallbackSubmitTestId);
    const visible = await submitBtn.isVisible().catch(() => false);
    const enabled = visible ? await submitBtn.isEnabled().catch(() => false) : false;
    if (visible && enabled) {
      await submitBtn.click();
    }
  }

  return respPromise;
}

async function computeFreshTotp(
  secret: string,
  serverOffsetMs: number,
  options: { afterStep?: number; minRemainingMs?: number } = {},
): Promise<{ code: string; step: number }> {
  const period = 30;
  const minRemainingMs = options.minRemainingMs ?? 6_000;
  let nowAdjusted = Date.now() + serverOffsetMs;
  let step = getTotpTimeStep(nowAdjusted, period);

  if (options.afterStep !== undefined && step <= options.afterStep) {
    step = await waitForNextTotpStep(options.afterStep, {
      period,
      clockOffsetMs: serverOffsetMs,
    });
    nowAdjusted = Date.now() + serverOffsetMs;
  } else {
    const remainingMs = (step + 1) * period * 1_000 - nowAdjusted;
    if (remainingMs < minRemainingMs) {
      step = await waitForNextTotpStep(step, {
        period,
        clockOffsetMs: serverOffsetMs,
      });
      nowAdjusted = Date.now() + serverOffsetMs;
    }
  }

  return {
    code: generateTotp(secret, { timestampMs: nowAdjusted, period }),
    step,
  };
}

async function assertRecoveryPanelCodesMatch(
  page: Page,
  expectedCodes: readonly string[],
  contextLabel: string,
): Promise<void> {
  const panel = page.getByTestId('mfa-recovery-codes-panel');
  await expect(panel, `${contextLabel} 应停留展示恢复码面板`).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId('mfa-recovery-copy-btn')).toBeVisible();
  await expect(page.getByTestId('mfa-recovery-download-btn')).toBeVisible();
  await expect(page.getByTestId('mfa-recovery-confirm-enter-btn')).toBeVisible();

  const displayedCodes = (await panel.locator('code').allInnerTexts()).map((item) => item.trim());
  assertMfaRecoveryCodesValid(displayedCodes, expectedCodes.length, `${contextLabel} DOM 恢复码`);
  expect(displayedCodes, `${contextLabel} DOM 恢复码须与接口签发一致`).toEqual([...expectedCodes]);
}

/**
 * 打开开启 `ext-auth-mfa` 的登录页，校验 `/admin/auth/login-config` 元数据与无密钥泄漏契约。
 *
 * @param page                  Playwright 页面实例
 * @param expectedTenantEnabled 可选预期租户开关
 * @return 登录前配置载荷
 */
export async function openMfaLoginPage(
  page: Page,
  expectedTenantEnabled?: boolean,
): Promise<LoginConfigResponse> {
  const loginConfigPromise = startLoginConfigResponseWait(page, false);
  await page.goto('/login');
  const loginConfig = await loginConfigPromise;

  assertLoginConfigWithMfaEnabled(loginConfig);
  if (expectedTenantEnabled !== undefined) {
    expect(loginConfig.tenantEnabled).toBe(expectedTenantEnabled);
  }
  await expect(page.getByTestId('login-username-input')).toBeVisible();
  return loginConfig;
}

/**
 * 在 `/login` 提交主凭据（含可选 `socialBindTicket` 覆盖层场景）并校验进入二阶段 `login-challenge-panel`。
 *
 * @param page          Playwright 页面实例
 * @param variant       目标前端路线
 * @param creds         登录账号、密码及可选租户编码
 * @param expectedStage 预期挑战阶段（`VERIFY` | `SETUP`）
 * @param options       可选导航控制（已在登录绑定叠加态时置 `skipNavigate: true`）
 * @return 二阶段挑战响应载荷
 */
export async function submitPasswordForMfaChallenge(
  page: Page,
  variant: AdminWebVariant,
  creds: { username: string; password: string; tenantCode?: string },
  expectedStage: 'VERIFY' | 'SETUP',
  options: { skipNavigate?: boolean } = {},
): Promise<AdminLoginResponse> {
  if (!options.skipNavigate) {
    const loginConfig = await openMfaLoginPage(
      page,
      creds.tenantCode ? true : undefined,
    );
    if (loginConfig.tenantEnabled && creds.tenantCode) {
      await fillTestIdInput(page, 'login-tenant-input', creds.tenantCode);
    }
  } else if (creds.tenantCode) {
    const tenantHost = page.getByTestId('login-tenant-input');
    if (await tenantHost.isVisible().catch(() => false)) {
      const tenantInput = await resolveInputLocator(page, 'login-tenant-input');
      if (await tenantInput.isEditable().catch(() => false)) {
        await tenantInput.fill(creds.tenantCode);
      } else {
        await expect(tenantInput).toHaveValue(creds.tenantCode);
      }
    }
  }

  await fillTestIdInput(page, 'login-username-input', creds.username);
  await fillTestIdInput(page, 'login-password-input', creds.password);

  const loginRespPromise = page.waitForResponse(
    (resp) => resp.url().includes('/admin/auth/login') && resp.request().method() === 'POST',
    { timeout: 25_000 },
  );
  await page.getByTestId('login-submit-btn').click();

  const loginResp = await loginRespPromise;
  expect(loginResp.status()).toBe(200);
  const envelope = (await loginResp.json()) as ResultEnvelope<AdminLoginResponse>;
  expect(envelope.code, `${variant} 账密触发 MFA 挑战失败: ${envelope.msg}`).toBe(200);
  assertMfaChallengeResponseValid(
    envelope.data,
    expectedStage,
    `${variant} 一阶段 ${creds.username}`,
  );

  await expect(page).toHaveURL(/\/login/);
  await expect(page.getByTestId('login-challenge-panel')).toBeVisible({ timeout: 15_000 });
  return envelope.data;
}

/**
 * 在强制首绑态（`SETUP`）读取页面展示的真实 Base32 密钥并输入 RFC 6238 动态码完成激活，
 * 校验页面原地停留在 `mfa-recovery-codes-panel`（防吞恢复码），确认后进入工作台。
 *
 * @param page           Playwright 页面实例
 * @param variant        目标前端路线
 * @param serverOffsetMs 服务端相对本机时钟偏移（毫秒）
 * @param expectedAccount 预期账号名（校验二维码载荷）
 * @return 登录认证载荷、真实明文密钥与 8 组应急恢复码
 */
export async function completeForcedMfaSetupOnLogin(
  page: Page,
  variant: AdminWebVariant,
  serverOffsetMs: number,
  expectedAccount: string,
): Promise<{
  auth: AdminLoginResponse;
  secret: string;
  recoveryCodes: string[];
  usedStep: number;
}> {
  await expect(page.getByTestId('login-challenge-panel')).toBeVisible({ timeout: 15_000 });
  const qrContainer = page.getByTestId('mfa-setup-qrcode');
  await expect(qrContainer).toBeVisible({ timeout: 15_000 });
  await expect(qrContainer.locator('svg').first()).toBeVisible();

  const secretEl = page.getByTestId('mfa-setup-secret-text');
  await expect(secretEl).toBeVisible();
  const secret = (await secretEl.innerText()).trim();
  assertMfaSetupOrBindInitValid(
    {
      secret,
      otpauthUri: `otpauth://totp/${encodeURIComponent(`Ateng Solid:${expectedAccount}`)}?secret=${secret}&issuer=${encodeURIComponent('Ateng Solid')}&algorithm=SHA1&digits=6&period=30`,
      issuer: 'Ateng Solid',
      account: expectedAccount,
      digits: 6,
      period: 30,
      expireSeconds: 600,
    } satisfies MfaSetupInitPayload,
    expectedAccount,
    `${variant} 强制首绑页面密钥`,
  );

  const { code: totpCode, step: usedStep } = await computeFreshTotp(secret, serverOffsetMs);

  const confirmResp = await enterOtpDigitsAndAwaitResponse(
    page,
    'mfa-challenge-otp-input',
    totpCode,
    '/admin/auth/login',
    'mfa-challenge-submit-btn',
  );
  expect(confirmResp.status()).toBe(200);
  const reqBody = confirmResp.request().postDataJSON() as {
    grantType?: string;
    extras?: Record<string, unknown>;
  };
  expect(reqBody.grantType).toBe('mfa');
  expect(reqBody.extras?.method).toBe('totp');

  const envelope = (await confirmResp.json()) as ResultEnvelope<AdminLoginResponse>;
  expect(envelope.code, `${variant} 强制首绑确认失败: ${envelope.msg}`).toBe(200);
  expect(envelope.data.tokenValue).toBeTruthy();
  const codes = envelope.data.mfaRecoveryCodes ?? [];
  assertMfaRecoveryCodesValid(codes, 8, `${variant} 强制首绑恢复码`);

  // 必须原地停留恢复码面板，确认前不得自动跳转工作台
  await expect(page).toHaveURL(/\/login/);
  await assertRecoveryPanelCodesMatch(page, codes, `${variant} 强制首绑`);

  await page.getByTestId('mfa-recovery-confirm-enter-btn').click();
  await expect(page).toHaveURL(/\/dashboard/, { timeout: 30_000 });
  await expect(page.getByTestId('dashboard-page')).toBeVisible({ timeout: 30_000 });

  return {
    auth: envelope.data,
    secret,
    recoveryCodes: codes,
    usedStep,
  };
}

/**
 * 在常规二阶段挑战面板输入真实 RFC 6238 TOTP 动态口令并完成登录进入 `/dashboard`。
 *
 * @param page           Playwright 页面实例
 * @param variant        目标前端路线
 * @param secret         已绑定的明文 Base32 密钥
 * @param serverOffsetMs 服务端相对本机时钟偏移（毫秒）
 * @return 登录认证响应与实际使用的 6 位动态口令
 */
export async function submitMfaTotpChallengeExpectSuccess(
  page: Page,
  variant: AdminWebVariant,
  secret: string,
  serverOffsetMs: number,
  afterStep?: number,
): Promise<{ auth: AdminLoginResponse; usedCode: string; usedStep: number }> {
  await expect(page.getByTestId('login-challenge-panel')).toBeVisible({ timeout: 15_000 });
  const { code: usedCode, step: usedStep } = await computeFreshTotp(secret, serverOffsetMs, {
    afterStep,
    minRemainingMs: 8_000,
  });

  const resp = await enterOtpDigitsAndAwaitResponse(
    page,
    'mfa-challenge-otp-input',
    usedCode,
    '/admin/auth/login',
    'mfa-challenge-submit-btn',
  );
  expect(resp.status()).toBe(200);
  const reqBody = resp.request().postDataJSON() as {
    grantType?: string;
    extras?: Record<string, unknown>;
  };
  expect(reqBody.grantType).toBe('mfa');
  expect(reqBody.extras?.method).toBe('totp');

  const envelope = (await resp.json()) as ResultEnvelope<AdminLoginResponse>;
  expect(envelope.code, `${variant} MFA TOTP 登录失败: ${envelope.msg}`).toBe(200);
  expect(envelope.data.tokenValue).toBeTruthy();

  await expect(page).toHaveURL(/\/dashboard/, { timeout: 30_000 });
  await expect(page.getByTestId('dashboard-page')).toBeVisible({ timeout: 30_000 });
  return { auth: envelope.data, usedCode, usedStep };
}

/**
 * 在二阶段挑战面板输入错误或重放的 TOTP 动态口令并断言被目标业务码拦截，仍停留挑战页。
 *
 * @param page              Playwright 页面实例
 * @param code              6 位错误/重放动态口令
 * @param expectedErrorCodes 预期业务错误码集合
 * @return 原始 HTTP 状态与信封
 */
export async function submitMfaTotpChallengeExpectError(
  page: Page,
  code: string,
  expectedErrorCodes: readonly number[],
): Promise<MfaRawEnvelopeResult<AdminLoginResponse | null>> {
  await expect(page.getByTestId('login-challenge-panel')).toBeVisible();
  const resp = await enterOtpDigitsAndAwaitResponse(
    page,
    'mfa-challenge-otp-input',
    code,
    '/admin/auth/login',
    'mfa-challenge-submit-btn',
  );
  const rawBody = await resp.text();
  const envelope = JSON.parse(rawBody) as ResultEnvelope<AdminLoginResponse | null>;
  expect(
    expectedErrorCodes,
    `期望 MFA TOTP 拒绝码 [${expectedErrorCodes.join(', ')}]，实际 code=${envelope.code} msg=${envelope.msg}`,
  ).toContain(envelope.code);

  await expect(page).toHaveURL(/\/login/);
  await expect(page.getByTestId('login-challenge-panel')).toBeVisible();
  return { status: resp.status(), rawBody, envelope };
}

/**
 * 在二阶段挑战面板切换至一次性应急恢复码模式并提交核销（支持成功进入工作台与负向拦截断言）。
 *
 * @param page            Playwright 页面实例
 * @param variant         目标前端路线
 * @param recoveryCode    待核销应急恢复码
 * @param expectedOutcome 预期结果（`'success'` 或预期拒绝错误码集合）
 * @return 原始 HTTP 状态与信封
 */
export async function switchMfaChallengeToRecoveryCodeAndSubmit(
  page: Page,
  variant: AdminWebVariant,
  recoveryCode: string,
  expectedOutcome: 'success' | readonly number[],
): Promise<MfaRawEnvelopeResult<AdminLoginResponse | null>> {
  await expect(page.getByTestId('login-challenge-panel')).toBeVisible();
  const recoveryInput = page.getByTestId('mfa-challenge-recovery-input');
  if (!(await recoveryInput.isVisible().catch(() => false))) {
    await page.getByTestId('mfa-challenge-method-switch').click();
    await expect(recoveryInput).toBeVisible();
  }

  await fillTestIdInput(page, 'mfa-challenge-recovery-input', recoveryCode);
  const respPromise = page.waitForResponse(
    (resp) => resp.url().includes('/admin/auth/login') && resp.request().method() === 'POST',
    { timeout: 25_000 },
  );
  await page.getByTestId('mfa-challenge-submit-btn').click();

  const resp = await respPromise;
  const reqBody = resp.request().postDataJSON() as {
    grantType?: string;
    extras?: Record<string, unknown>;
  };
  expect(reqBody.grantType).toBe('mfa');
  expect(reqBody.extras?.method).toBe('recovery_code');

  const rawBody = await resp.text();
  const envelope = JSON.parse(rawBody) as ResultEnvelope<AdminLoginResponse | null>;

  if (expectedOutcome === 'success') {
    expect(resp.status()).toBe(200);
    expect(envelope.code, `${variant} 恢复码核销登录失败: ${envelope.msg}`).toBe(200);
    await expect(page).toHaveURL(/\/dashboard/, { timeout: 30_000 });
    await expect(page.getByTestId('dashboard-page')).toBeVisible({ timeout: 30_000 });
  } else {
    expect(
      expectedOutcome,
      `期望恢复码拒绝码 [${expectedOutcome.join(', ')}]，实际 code=${envelope.code} msg=${envelope.msg}`,
    ).toContain(envelope.code);
    await expect(page).toHaveURL(/\/login/);
    await expect(page.getByTestId('login-challenge-panel')).toBeVisible();
  }

  return { status: resp.status(), rawBody, envelope };
}

/**
 * 导航进入个人中心“多因素认证”页签（`/profile?tab=mfa`），等待状态接口返回并校验状态卡片显现。
 *
 * @param page Playwright 页面实例
 * @return 个人 MFA 当前状态快照
 */
export async function openProfileMfaTab(page: Page): Promise<PersonalMfaStatusPayload> {
  const statusPromise = page.waitForResponse(
    (resp) =>
      resp.url().includes('/admin/ext/auth-mfa/personal/status') &&
      resp.request().method() === 'GET',
    { timeout: 45_000 },
  );
  await page.goto('/profile?tab=mfa');
  await expect(page.getByTestId('profile-page')).toBeVisible({ timeout: 30_000 });

  const mfaTabHeader = page.getByRole('tab', { name: '多因素认证' }).first();
  await expect(mfaTabHeader).toBeVisible({ timeout: 25_000 });
  if ((await mfaTabHeader.getAttribute('aria-selected')) !== 'true') {
    await mfaTabHeader.click();
  }

  const statusResp = await statusPromise;
  expect(statusResp.status()).toBe(200);
  const envelope = (await statusResp.json()) as ResultEnvelope<PersonalMfaStatusPayload>;
  expect(envelope.code).toBe(200);
  await expect(page.getByTestId('profile-mfa-status-card')).toBeVisible({ timeout: 25_000 });
  return envelope.data;
}

/**
 * 在个人中心点击开启 MFA，校验扫码二维码、明文密钥与动态口令激活，备份并关闭恢复码弹窗。
 *
 * @param page            Playwright 页面实例
 * @param variant         目标前端路线
 * @param serverOffsetMs  服务端相对本机时钟偏移（毫秒）
 * @param expectedAccount 预期账号名（校验 `otpauth://` 标签）
 * @return 明文 Base32 密钥与首次签发的 8 组恢复码
 */
export async function bindMfaFromProfileTab(
  page: Page,
  variant: AdminWebVariant,
  serverOffsetMs: number,
  expectedAccount: string,
): Promise<{ secret: string; recoveryCodes: string[]; usedStep: number }> {
  const initPromise = page.waitForResponse(
    (resp) =>
      resp.url().includes('/admin/ext/auth-mfa/personal/bind/init') &&
      resp.request().method() === 'POST',
    { timeout: 25_000 },
  );
  await page.getByTestId('profile-mfa-bind-btn').click();
  const initResp = await initPromise;
  expect(initResp.status()).toBe(200);
  const initEnv = (await initResp.json()) as ResultEnvelope<MfaBindInitPayload>;
  expect(initEnv.code, `${variant} bind/init 失败: ${initEnv.msg}`).toBe(200);
  assertMfaSetupOrBindInitValid(
    initEnv.data,
    expectedAccount,
    `${variant} 个人中心 bind/init`,
  );

  await expect(page.getByTestId('profile-mfa-bind-dialog')).toBeVisible();
  const qrBox = page.getByTestId('profile-mfa-bind-qrcode');
  await expect(qrBox).toBeVisible();
  await expect(qrBox.locator('svg').first()).toBeVisible();
  await expect(page.getByTestId('profile-mfa-bind-secret-text')).toHaveText(initEnv.data.secret);

  const { code, step: usedStep } = await computeFreshTotp(initEnv.data.secret, serverOffsetMs);
  const confirmResp = await enterOtpDigitsAndAwaitResponse(
    page,
    'profile-mfa-bind-otp-input',
    code,
    '/admin/ext/auth-mfa/personal/bind/confirm',
    'profile-mfa-bind-confirm-btn',
  );
  expect(confirmResp.status()).toBe(200);
  const confirmEnv = (await confirmResp.json()) as ResultEnvelope<MfaRecoveryCodesPayload>;
  expect(confirmEnv.code, `${variant} bind/confirm 失败: ${confirmEnv.msg}`).toBe(200);
  assertMfaRecoveryCodesValid(
    confirmEnv.data.recoveryCodes,
    8,
    `${variant} 个人中心绑码响应`,
  );

  await assertRecoveryPanelCodesMatch(
    page,
    confirmEnv.data.recoveryCodes,
    `${variant} 个人中心绑码弹窗`,
  );
  await page.getByTestId('mfa-recovery-confirm-enter-btn').click();
  await expect(page.getByTestId('profile-mfa-bind-dialog')).toBeHidden({ timeout: 10_000 });
  await expect(page.getByTestId('profile-mfa-unbind-btn')).toBeVisible();

  return {
    secret: initEnv.data.secret,
    recoveryCodes: confirmEnv.data.recoveryCodes,
    usedStep,
  };
}

async function submitProfileSecondaryVerify(
  page: Page,
  verifyMode: 'totp' | 'password',
  verifyValue: string,
  waitUrlPart: string,
): Promise<Response> {
  await expect(page.getByTestId('profile-mfa-verify-dialog')).toBeVisible();

  if (verifyMode === 'totp') {
    return enterOtpDigitsAndAwaitResponse(
      page,
      'profile-mfa-verify-otp-input',
      verifyValue,
      waitUrlPart,
      'profile-mfa-verify-submit-btn',
    );
  }

  const modeSelect = page.getByTestId('profile-mfa-verify-mode-select');
  await expect(modeSelect).toBeVisible();
  await modeSelect.getByText('当前登录密码').first().click();
  await fillTestIdInput(page, 'profile-mfa-verify-password-input', verifyValue);

  const respPromise = page.waitForResponse(
    (resp) => resp.url().includes(waitUrlPart) && resp.request().method() === 'POST',
    { timeout: 25_000 },
  );
  await page.getByTestId('profile-mfa-verify-submit-btn').click();
  return respPromise;
}

/**
 * 在个人中心经二次核验重新生成 8 组恢复码，核验弹窗明文展示与旧码作废契约。
 *
 * @param page        Playwright 页面实例
 * @param variant     目标前端路线
 * @param verifyMode  二次核验方式（`totp` | `password`）
 * @param verifyValue 动态口令或当前密码
 * @return 新签发的 8 组应急恢复码
 */
export async function verifyAndRegenerateRecoveryCodesFromProfileTab(
  page: Page,
  variant: AdminWebVariant,
  verifyMode: 'totp' | 'password',
  verifyValue: string,
): Promise<string[]> {
  await page.getByTestId('profile-mfa-regenerate-btn').click();
  const resp = await submitProfileSecondaryVerify(
    page,
    verifyMode,
    verifyValue,
    '/admin/ext/auth-mfa/personal/recovery-codes/regenerate',
  );
  expect(resp.status()).toBe(200);
  const env = (await resp.json()) as ResultEnvelope<MfaRecoveryCodesPayload>;
  expect(env.code, `${variant} 重生成恢复码失败: ${env.msg}`).toBe(200);
  assertMfaRecoveryCodesValid(env.data.recoveryCodes, 8, `${variant} 重生成恢复码`);

  await assertRecoveryPanelCodesMatch(page, env.data.recoveryCodes, `${variant} 重生成弹窗`);
  await page.getByTestId('mfa-recovery-confirm-enter-btn').click();
  await expect(page.getByTestId('profile-mfa-verify-dialog')).toBeHidden({ timeout: 10_000 });
  return env.data.recoveryCodes;
}

/**
 * 在个人中心经二次核验自助解绑 MFA，断言解绑后保留在线会话并恢复未启用状态按钮。
 *
 * @param page        Playwright 页面实例
 * @param variant     目标前端路线
 * @param verifyMode  二次核验方式（`totp` | `password`）
 * @param verifyValue 动态口令或当前密码
 */
export async function verifyAndUnbindMfaFromProfileTab(
  page: Page,
  variant: AdminWebVariant,
  verifyMode: 'totp' | 'password',
  verifyValue: string,
): Promise<void> {
  await page.getByTestId('profile-mfa-unbind-btn').click();
  const resp = await submitProfileSecondaryVerify(
    page,
    verifyMode,
    verifyValue,
    '/admin/ext/auth-mfa/personal/unbind',
  );
  expect(resp.status()).toBe(200);
  const env = (await resp.json()) as ResultEnvelope<unknown>;
  expect(env.code, `${variant} 自助解绑失败: ${env.msg}`).toBe(200);

  await expect(page.getByTestId('profile-mfa-verify-dialog')).toBeHidden({ timeout: 10_000 });
  await expect(page.getByTestId('profile-mfa-bind-btn')).toBeVisible({ timeout: 10_000 });
}

/**
 * 进入管理台 `54000`（`/ext/auth-mfa`），验证策略标签、台账脱敏与二次确认紧急重置目标用户。
 *
 * @param page                  Playwright 页面实例
 * @param expectedPolicyLabel   预期策略标签关键词（如 `用户自愿开启` 或 `全员强制启用`）
 * @param targetUser            待检索并紧急重置的目标账号与用户 ID
 * @return 检索命中且已校验脱敏的目标用户台账记录
 */
export async function navigateToMfaAdminAndVerifyReset(
  page: Page,
  expectedPolicyLabel: string,
  targetUser: { userId: string; username: string },
): Promise<MfaAdminRecordPayload> {
  await navigateMenuOrUrl(page, '多因素认证', '/ext/auth-mfa');
  await expect(page.getByTestId('mfa-admin-page')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId('mfa-admin-policy-bar')).toBeVisible();
  await expect(page.getByTestId('mfa-admin-policy-tag')).toContainText(expectedPolicyLabel, {
    timeout: 30_000,
  });
  await expect(page.getByTestId('mfa-admin-table')).toBeVisible();

  const pageData = await filterPageByPlaceholder<PageResult<MfaAdminRecordPayload>>(
    page,
    '请输入账号或昵称关键字',
    targetUser.username,
    '/admin/ext/auth-mfa/admin/page',
  );
  const matched = pageData.records.find((row) => String(row.userId) === targetUser.userId);
  expect(matched, `管理台应检索到目标 MFA 用户 ${targetUser.username}`).toBeDefined();
  assertMfaRecordSanitized(matched, '管理台台账列表记录');

  const resetBtn = page.getByTestId(`mfa-admin-reset-btn-${targetUser.userId}`).first();
  await expect(resetBtn).toBeVisible();
  await expect(resetBtn).toBeEnabled();
  await resetBtn.click();

  const confirmBtn = page.getByRole('button', { name: '确认重置并强退' }).last();
  await expect(confirmBtn).toBeVisible({ timeout: 10_000 });

  const resetPromise = page.waitForResponse(
    (resp) =>
      resp.url().includes(`/admin/ext/auth-mfa/admin/${targetUser.userId}/reset`) &&
      resp.request().method() === 'POST',
    { timeout: 25_000 },
  );
  await confirmBtn.click();
  const resetResp = await resetPromise;
  expect(resetResp.status()).toBe(200);
  const resetEnv = (await resetResp.json()) as ResultEnvelope<unknown>;
  expect(resetEnv.code, `管理台重置用户 MFA 失败: ${resetEnv.msg}`).toBe(200);

  return matched!;
}
