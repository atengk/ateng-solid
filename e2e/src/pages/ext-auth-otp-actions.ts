import { expect, type Page, type Request, type Response } from '@playwright/test';
import type {
  AdminLoginResponse,
  AdminProfileResponse,
  AuthCaptchaResponse,
  LoginConfigResponse,
  ResultEnvelope,
  RouteMenuResponse,
} from '../clients/api-client';
import type { OtpRawEnvelopeResult } from '../clients/ext-auth-otp-api-client';
import {
  assertAdminProfileExtAuthOtpOn,
  assertLoginConfigExtAuthOtpOn,
  assertMenuTreeExcludesExtAuthOtp,
  type LoginConfigExtAuthOtpOptions,
  type OtpChannel,
} from '../core/ext-auth-otp-rules';
import {
  fillTestIdInput,
  resolveInputLocator,
  startLoginConfigResponseWait,
  type AdminWebVariant,
} from './admin-actions';

/**
 * 双轨管理端 `ext-auth-otp`（`login-tab` 第 4 壳位）页面交互适配器：
 * 统一兼容 Element Plus 与 antdv-next 的页签切换、内联图形码追踪/刷新、发码冷却、
 * `112005`/`112004`/`101004`/`101003` 提示渲染与免二次图形码登录提交流程。
 *
 * @author Ateng
 * @since 2026-12-07
 */

export type LoginTabKey = 'password' | OtpChannel;

export interface CaptchaKeyTracker {
  getLatestKey(): string;
  getLatestImageBase64(): string;
  waitForNextKey(previousKey: string, timeoutMs?: number): Promise<string>;
  detach(): void;
}

export interface OtpUiLoginResult {
  auth: AdminLoginResponse;
  profile: AdminProfileResponse;
  routes: RouteMenuResponse[];
}

const PASSWORD_CAPTCHA_REFRESH_SELECTOR: Record<AdminWebVariant, string> = {
  'admin-web': '.at-captcha__image-box',
  'admin-web-vben': '[data-testid="login-captcha-refresh-btn"]',
};

const OTP_CAPTCHA_REFRESH_SELECTOR: Record<AdminWebVariant, string> = {
  'admin-web': '.at-captcha__image-box',
  'admin-web-vben': '[data-testid="login-otp-captcha-refresh-btn"]',
};

function startCaptchaWait(page: Page): Promise<AuthCaptchaResponse> {
  const respPromise = page.waitForResponse(
    (resp) => resp.url().includes('/admin/auth/captcha') && resp.request().method() === 'GET',
  );
  return respPromise.then(async (resp) => {
    expect(resp.status()).toBe(200);
    const envelope = (await resp.json()) as ResultEnvelope<AuthCaptchaResponse>;
    expect(envelope.code).toBe(200);
    return envelope.data;
  });
}

/**
 * 挂载登录页图形验证码响应监听器，实时追踪每次页面加载、点击刷新或发码后自动刷新的最新 `captchaKey`。
 *
 * @param page Playwright 页面实例
 * @return 图形验证码追踪器句柄
 */
export function attachCaptchaKeyTracker(page: Page): CaptchaKeyTracker {
  let latestKey = '';
  let latestImageBase64 = '';
  const waiters: Array<{
    previousKey: string;
    resolve: (nextKey: string) => void;
    reject: (err: Error) => void;
    timer: ReturnType<typeof setTimeout>;
  }> = [];

  const onResponse = async (resp: Response) => {
    if (!resp.url().includes('/admin/auth/captcha') || resp.request().method() !== 'GET') {
      return;
    }
    if (resp.status() !== 200) {
      return;
    }
    const envelope = (await resp.json().catch(() => null)) as ResultEnvelope<AuthCaptchaResponse> | null;
    const key = envelope?.data?.captchaKey?.trim() ?? '';
    if (!key) {
      return;
    }
    latestKey = key;
    latestImageBase64 = envelope?.data?.imageBase64 ?? '';
    for (let i = waiters.length - 1; i >= 0; i -= 1) {
      const waiter = waiters[i]!;
      if (key !== waiter.previousKey) {
        clearTimeout(waiter.timer);
        waiters.splice(i, 1);
        waiter.resolve(key);
      }
    }
  };

  page.on('response', onResponse);

  return {
    getLatestKey: () => latestKey,
    getLatestImageBase64: () => latestImageBase64,
    waitForNextKey(previousKey: string, timeoutMs = 8_000): Promise<string> {
      if (latestKey && latestKey !== previousKey) {
        return Promise.resolve(latestKey);
      }
      return new Promise<string>((resolve, reject) => {
        const timer = setTimeout(() => {
          const idx = waiters.findIndex((item) => item.resolve === resolve);
          if (idx >= 0) {
            waiters.splice(idx, 1);
          }
          reject(new Error(`在 ${timeoutMs}ms 内未捕获到不同于 ${previousKey} 的新 captchaKey`));
        }, timeoutMs);
        waiters.push({ previousKey, resolve, reject, timer });
      });
    },
    detach() {
      page.off('response', onResponse);
      for (const waiter of waiters.splice(0)) {
        clearTimeout(waiter.timer);
        waiter.reject(new Error('CaptchaKeyTracker 已销毁'));
      }
    },
  };
}

/**
 * 清理当前页面持有的本地会话与 Cookie（防止自研端旧 Token 触发非预期 `Authorization`/`101005` 处理）。
 *
 * @param page Playwright 页面实例
 */
export async function clearBrowserAuthState(page: Page): Promise<void> {
  if (page.url() && page.url() !== 'about:blank') {
    await page.evaluate(() => {
      localStorage.clear();
      sessionStorage.clear();
    });
  }
  await page.context().clearCookies();
}

async function waitForOtpLoginReady(
  page: Page,
  action: () => Promise<unknown>,
  configOptions: LoginConfigExtAuthOtpOptions = {
    expectedTenantEnabled: true,
    expectedCaptchaEnabled: true,
    expectSms: true,
    expectEmail: true,
  },
): Promise<{ loginConfig: LoginConfigResponse; captcha: AuthCaptchaResponse }> {
  const configPromise = startLoginConfigResponseWait(page, false);
  const captchaPromise = startCaptchaWait(page);
  await action();
  const [loginConfig, captcha] = await Promise.all([configPromise, captchaPromise]);

  assertLoginConfigExtAuthOtpOn(loginConfig, configOptions);
  expect(captcha.enabled, 'ext-auth-otp 用例要求图形验证码处于开启态').toBe(true);
  expect(captcha.captchaKey).toBeTruthy();
  expect(captcha.imageBase64).toMatch(/^data:image\/svg\+xml;base64,/);

  await expect(page.getByTestId('login-tabs')).toBeVisible();
  await expect(page.getByTestId('login-tab-password')).toBeVisible();
  await expect(page.getByTestId('login-tab-password')).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('login-tab-sms')).toBeVisible();
  await expect(page.getByTestId('login-tab-email')).toBeVisible();
  return { loginConfig, captcha };
}

/**
 * 打开登录页并校验 `login-config`、图形验证码及 `login-tabs` 3 个平级页签完整渲染。
 *
 * @param page          Playwright 页面实例
 * @param configOptions 可选能力配置校验参数
 * @return 首屏 `loginConfig` 与 `captcha` 响应
 */
export async function openOtpLoginPage(
  page: Page,
  configOptions?: LoginConfigExtAuthOtpOptions,
): Promise<{ loginConfig: LoginConfigResponse; captcha: AuthCaptchaResponse }> {
  return waitForOtpLoginReady(page, () => page.goto('/login'), configOptions);
}

/**
 * 刷新当前登录页并等待 `login-config`、新图形验证码与 `login-tabs` 就绪。
 *
 * @param page          Playwright 页面实例
 * @param configOptions 可选能力配置校验参数
 * @return 刷新后的 `loginConfig` 与 `captcha` 响应
 */
export async function reloadOtpLoginPage(
  page: Page,
  configOptions?: LoginConfigExtAuthOtpOptions,
): Promise<{ loginConfig: LoginConfigResponse; captcha: AuthCaptchaResponse }> {
  return waitForOtpLoginReady(page, () => page.reload(), configOptions);
}

/**
 * 在双端登录页平级页签栏切换至指定登录方式，并断言 `aria-selected` 状态。
 *
 * @param page Playwright 页面实例
 * @param tab  目标页签键（`password` | `sms` | `email`）
 */
export async function switchLoginTab(page: Page, tab: LoginTabKey): Promise<void> {
  const targetTab = page.getByTestId(`login-tab-${tab}`);
  await expect(targetTab).toBeVisible();
  await targetTab.click();
  await expect(targetTab).toHaveAttribute('aria-selected', 'true');
  if (tab === 'password') {
    await expect(page.getByTestId('login-submit-btn')).toBeVisible();
  } else {
    await expect(page.getByTestId('login-otp-submit-btn')).toBeVisible();
  }
}

/**
 * 在 OTP 页签内点击内联图形验证码图片触发刷新，验证生成新 `captchaKey`、DOM `img[src]` 变更且输入清空。
 *
 * @param page    Playwright 页面实例
 * @param variant 目标前端路线
 * @param tracker 图形验证码追踪器
 * @return 刷新后的新 `captchaKey`
 */
export async function refreshOtpCaptchaThroughUi(
  page: Page,
  variant: AdminWebVariant,
  tracker: CaptchaKeyTracker,
): Promise<string> {
  const captchaInput = await resolveInputLocator(page, 'login-otp-captcha-input');
  await captchaInput.fill('TEMP');

  const refreshTrigger = page.locator(OTP_CAPTCHA_REFRESH_SELECTOR[variant]).first();
  await expect(refreshTrigger).toBeVisible();
  const img = refreshTrigger.locator('img').first();
  await expect(img).toBeVisible();
  const oldSrc = await img.getAttribute('src');
  const prevKey = tracker.getLatestKey();

  const nextKeyPromise = tracker.waitForNextKey(prevKey);
  await refreshTrigger.click();
  const nextKey = await nextKeyPromise;

  expect(nextKey).not.toBe(prevKey);
  await expect(captchaInput).toHaveValue('');
  await expect(img).not.toHaveAttribute('src', oldSrc ?? '');
  return nextKey;
}

/**
 * 在 OTP 页签内填写入参后点击获取验证码，捕获 `/admin/ext/auth-otp/send` 响应并按结果校验图形码状态：
 * 成功时在冷却期保留输入并置为已验证禁用态（不立即刷新），失败时等待图形码自动清空并刷新。
 *
 * @param page    Playwright 页面实例
 * @param tracker 图形验证码追踪器
 * @param input   可选租户编码、手机号/邮箱及内联图形码
 * @return 发码响应状态、原始文本、信封及当前有效 `captchaKey`
 */
export async function triggerOtpSendThroughUi<T = unknown>(
  page: Page,
  tracker: CaptchaKeyTracker,
  input: { tenantCode?: string; target: string; captchaCode: string },
): Promise<OtpRawEnvelopeResult<T> & { nextCaptchaKey: string }> {
  if (input.tenantCode !== undefined) {
    const tenantInput = page.getByTestId('login-tenant-input');
    if (await tenantInput.isVisible().catch(() => false)) {
      await fillTestIdInput(page, 'login-tenant-input', input.tenantCode);
    }
  }
  await fillTestIdInput(page, 'login-otp-target-input', input.target);
  await fillTestIdInput(page, 'login-otp-captcha-input', input.captchaCode);

  const prevKey = tracker.getLatestKey();
  const captchaRequestsDuringSend: string[] = [];
  const onCaptchaRequest = (req: Request) => {
    if (req.url().includes('/admin/auth/captcha') && req.method() === 'GET') {
      captchaRequestsDuringSend.push(req.url());
    }
  };
  page.on('request', onCaptchaRequest);

  try {
    const sendRespPromise = page.waitForResponse(
      (resp) => resp.url().includes('/admin/ext/auth-otp/send') && resp.request().method() === 'POST',
    );

    const sendBtn = page.getByTestId('login-otp-send-btn');
    await expect(sendBtn).toBeEnabled();
    await sendBtn.click();

    const sendResp = await sendRespPromise;
    const status = sendResp.status();
    const rawBody = await sendResp.text();
    const envelope = JSON.parse(rawBody) as ResultEnvelope<T>;
    const captchaInput = await resolveInputLocator(page, 'login-otp-captcha-input');

    if (status === 200 && envelope.code === 200) {
      await expect(captchaInput).toHaveValue(input.captchaCode.trim());
      await expect(captchaInput).toBeDisabled();
      await expect(page.getByTestId('login-otp-captcha-verified-hint')).toBeVisible();
      expect(tracker.getLatestKey()).toBe(prevKey);
      expect(captchaRequestsDuringSend).toHaveLength(0);
      return { status, rawBody, envelope, nextCaptchaKey: prevKey };
    }

    const nextCaptchaKey = await tracker.waitForNextKey(prevKey);
    await expect(captchaInput).toHaveValue('');
    await expect(captchaInput).toBeEnabled();
    return { status, rawBody, envelope, nextCaptchaKey };
  } finally {
    page.off('request', onCaptchaRequest);
  }
}

/**
 * 在 OTP 页签提交动态验证码预期登录成功：校验免二次图形码（零 `/captcha` 请求、无 `captchaKey` 字段）、
 * `enabledExtensions` 含 `'auth-otp'`、零扩展菜单污染并成功跳转 `/dashboard`。
 *
 * @param page    Playwright 页面实例
 * @param variant 目标前端路线
 * @param input   通道、目标、动态验证码及可选租户编码
 * @return 登录会话、身份摘要与路由树
 */
export async function submitOtpLoginExpectingSuccessThroughUi(
  page: Page,
  variant: AdminWebVariant,
  input: { channel: OtpChannel; target: string; code: string; tenantCode?: string },
): Promise<OtpUiLoginResult> {
  if (input.tenantCode !== undefined) {
    const tenantInput = page.getByTestId('login-tenant-input');
    if (await tenantInput.isVisible().catch(() => false)) {
      await fillTestIdInput(page, 'login-tenant-input', input.tenantCode);
    }
  }
  await fillTestIdInput(page, 'login-otp-target-input', input.target);
  await fillTestIdInput(page, 'login-otp-code-input', input.code);

  const redundantCaptchaUrls: string[] = [];
  const onRequest = (req: Request) => {
    if (req.url().includes('/admin/auth/captcha') && req.method() === 'GET') {
      redundantCaptchaUrls.push(req.url());
    }
  };
  page.on('request', onRequest);

  try {
    const loginRespPromise = page.waitForResponse(
      (resp) => resp.url().includes('/admin/auth/login') && resp.request().method() === 'POST',
    );
    const infoRespPromise = page.waitForResponse(
      (resp) => resp.url().includes('/admin/auth/info') && resp.request().method() === 'GET',
    );
    const routesRespPromise = page.waitForResponse(
      (resp) => resp.url().includes('/admin/auth/routes') && resp.request().method() === 'GET',
    );

    const submitBtn = page.getByTestId('login-otp-submit-btn');
    await expect(submitBtn).toBeEnabled();
    await submitBtn.click();

    const loginResp = await loginRespPromise;
    expect(loginResp.status(), `${variant} OTP 登录应返回 HTTP 200`).toBe(200);

    const reqJson = loginResp.request().postDataJSON() as Record<string, unknown>;
    expect(reqJson.grantType).toBe(input.channel);
    expect(reqJson.captchaKey).toBeUndefined();
    expect(reqJson.captchaCode).toBeUndefined();
    expect(reqJson.extras).toEqual({
      target: input.target.trim(),
      code: input.code.trim(),
    });

    const loginEnvelope = (await loginResp.json()) as ResultEnvelope<AdminLoginResponse>;
    expect(loginEnvelope.code, `${variant} OTP 登录失败: ${loginEnvelope.msg}`).toBe(200);
    expect(loginEnvelope.data.tokenName).toBe('satoken-admin');
    expect(loginEnvelope.data.tokenValue).toBeTruthy();

    const [infoResp, routesResp] = await Promise.all([infoRespPromise, routesRespPromise]);
    expect(infoResp.status()).toBe(200);
    const infoEnvelope = (await infoResp.json()) as ResultEnvelope<AdminProfileResponse>;
    expect(infoEnvelope.code).toBe(200);
    assertAdminProfileExtAuthOtpOn(infoEnvelope.data, `${variant} OTP 登录后 /admin/auth/info`);

    expect(routesResp.status()).toBe(200);
    const routesEnvelope = (await routesResp.json()) as ResultEnvelope<RouteMenuResponse[]>;
    expect(routesEnvelope.code).toBe(200);
    assertMenuTreeExcludesExtAuthOtp(
      routesEnvelope.data ?? [],
      `${variant} OTP 登录后 /admin/auth/routes`,
    );

    await expect(page).toHaveURL(/\/dashboard/);
    await expect(page.getByTestId('dashboard-page')).toBeVisible();
    expect(
      redundantCaptchaUrls,
      `${variant} OTP 免二次图形码登录期间不应额外触发 GET /admin/auth/captcha`,
    ).toHaveLength(0);

    return {
      auth: loginEnvelope.data,
      profile: infoEnvelope.data,
      routes: routesEnvelope.data ?? [],
    };
  } finally {
    page.off('request', onRequest);
  }
}

/**
 * 在 OTP 页签提交预期失败的动态验证码，断言 `login-error-alert` 可见且页面停留在登录路由。
 *
 * @param page  Playwright 页面实例
 * @param input 动态验证码、可选目标与可选租户编码
 * @return 登录响应结果封装
 */
export async function submitOtpLoginExpectingErrorThroughUi<T = unknown>(
  page: Page,
  input: { code: string; target?: string; tenantCode?: string },
): Promise<OtpRawEnvelopeResult<T>> {
  if (input.tenantCode !== undefined) {
    const tenantInput = page.getByTestId('login-tenant-input');
    if (await tenantInput.isVisible().catch(() => false)) {
      await fillTestIdInput(page, 'login-tenant-input', input.tenantCode);
    }
  }
  if (input.target !== undefined) {
    await fillTestIdInput(page, 'login-otp-target-input', input.target);
  }
  await fillTestIdInput(page, 'login-otp-code-input', input.code);

  const loginRespPromise = page.waitForResponse(
    (resp) => resp.url().includes('/admin/auth/login') && resp.request().method() === 'POST',
  );
  const submitBtn = page.getByTestId('login-otp-submit-btn');
  await expect(submitBtn).toBeEnabled();
  await submitBtn.click();

  const loginResp = await loginRespPromise;
  const status = loginResp.status();
  const rawBody = await loginResp.text();
  const envelope = JSON.parse(rawBody) as ResultEnvelope<T>;

  await expect(page.getByTestId('login-error-alert')).toBeVisible();
  await expect(page).toHaveURL(/\/login/);
  return { status, rawBody, envelope };
}

/**
 * 断言浏览器 `localStorage` 中所有存储值均未持久化明文手机号或电子邮箱等隐私信息。
 *
 * @param page    Playwright 页面实例
 * @param secrets 禁止落盘的隐私字符串数组
 */
export async function assertLocalStorageDoesNotContain(
  page: Page,
  secrets: readonly string[],
): Promise<void> {
  const dump = await page.evaluate(() => {
    const entries: string[] = [];
    for (let i = 0; i < localStorage.length; i += 1) {
      const k = localStorage.key(i);
      if (k) {
        entries.push(`${k}=${localStorage.getItem(k) ?? ''}`);
      }
    }
    return entries.join('\n');
  });
  for (const secret of secrets) {
    const trimmed = secret.trim();
    if (!trimmed) {
      continue;
    }
    expect(dump, `localStorage 不应持久化敏感目标 ${trimmed}`).not.toContain(trimmed);
  }
}

/**
 * 在开启图形验证码的情况下通过账密页签 UI 完成登录（用于验证 OTP 锁定时账密通道未被误锁）。
 *
 * @param page    Playwright 页面实例
 * @param variant 目标前端路线
 * @param creds   租户编码、账号、密码及图形验证码明文
 * @return 登录会话响应
 */
export async function loginPasswordWithCaptchaThroughUi(
  page: Page,
  variant: AdminWebVariant,
  creds: { tenantCode?: string; username: string; password: string; captchaCode: string },
): Promise<AdminLoginResponse> {
  if (creds.tenantCode !== undefined) {
    const tenantInput = page.getByTestId('login-tenant-input');
    if (await tenantInput.isVisible().catch(() => false)) {
      await fillTestIdInput(page, 'login-tenant-input', creds.tenantCode);
    }
  }
  await fillTestIdInput(page, 'login-username-input', creds.username);
  await fillTestIdInput(page, 'login-password-input', creds.password);
  const passwordCaptchaTrigger = page.locator(PASSWORD_CAPTCHA_REFRESH_SELECTOR[variant]).first();
  await expect(passwordCaptchaTrigger).toBeVisible();
  await fillTestIdInput(page, 'login-captcha-input', creds.captchaCode);

  const loginRespPromise = page.waitForResponse(
    (resp) => resp.url().includes('/admin/auth/login') && resp.request().method() === 'POST',
  );
  const submitBtn = page.getByTestId('login-submit-btn');
  await expect(submitBtn).toBeEnabled();
  await submitBtn.click();

  const loginResp = await loginRespPromise;
  expect(loginResp.status()).toBe(200);
  const envelope = (await loginResp.json()) as ResultEnvelope<AdminLoginResponse>;
  expect(envelope.code, `${variant} 账密通道验证登录失败: ${envelope.msg}`).toBe(200);

  await expect(page).toHaveURL(/\/dashboard/);
  await expect(page.getByTestId('dashboard-page')).toBeVisible();
  return envelope.data;
}
