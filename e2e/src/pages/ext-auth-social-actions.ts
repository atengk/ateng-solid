import { expect, type Page } from '@playwright/test';
import type {
  AdminLoginResponse,
  AdminProfileResponse,
  LoginConfigResponse,
  ResultEnvelope,
  RouteMenuResponse,
} from '../clients/api-client';
import {
  assertAdminProfileExtAuthSocialOn,
  assertLoginConfigExtAuthSocialOn,
  assertMenuTreeExcludesExtAuthSocial,
  assertSocialCallbackStatus,
  assertSocialLoginUrlHasNoBindTicket,
  type LoginConfigExtAuthSocialOptions,
  type SocialCallbackPayload,
} from '../core/ext-auth-social-rules';
import {
  fillTestIdInput,
  resolveInputLocator,
  waitForLoginConfigResponse,
  type AdminWebVariant,
} from './admin-actions';

/**
 * 双轨管理端（`admin-web` 与 `admin-web-vben`）`ext-auth-social` 页面交互适配器：
 * 统一封装社交按钮登录跳转、OAuth2/OIDC 公开回调、首次 `BIND_REQUIRED` 覆盖层与账密/OTP 绑定、
 * 直接登录及个人中心跨租户观察态锁定绑定与二次确认解绑动作。
 *
 * @author Ateng
 * @since 2026-12-08
 */

export const PENDING_BIND_STORAGE_KEY: Record<AdminWebVariant, string> = {
  'admin-web': 'ateng-solid-auth-social-pending-bind',
  'admin-web-vben': 'solid-vben-ext-auth-social-pending-bind',
};

export interface SocialDirectUiLoginResult {
  callback: SocialCallbackPayload;
  auth: AdminLoginResponse;
  profile: AdminProfileResponse;
  routes: RouteMenuResponse[];
}

function startCallbackResponseWait(page: Page): Promise<{ status: number; rawBody: string }> {
  const respPromise = page.waitForResponse(
    (resp) => resp.url().includes('/admin/ext/auth-social/callback') && resp.request().method() === 'POST',
    { timeout: 25_000 },
  );
  return respPromise.then(async (resp) => ({
    status: resp.status(),
    rawBody: await resp.text(),
  }));
}

async function assertTenantCodeLockedInput(page: Page, expectedTenantCode: string): Promise<void> {
  const tenantInput = await resolveInputLocator(page, 'login-tenant-input');
  await expect(tenantInput).toHaveValue(expectedTenantCode);
  const lockedState = await tenantInput.evaluate((el) => {
    const inputEl = el as HTMLInputElement;
    return inputEl.disabled || inputEl.readOnly || el.getAttribute('aria-disabled') === 'true';
  });
  expect(lockedState, '绑定覆盖层激活期间租户编码输入框必须锁定只读/禁用').toBe(true);
}

/**
 * 打开 `/login` 并验证 `login-config` 暴露 `auth-social` 元数据且零密钥泄露，同时确认登录页按钮就绪。
 *
 * @param page    Playwright 页面实例
 * @param options 预期配置校验项
 * @return 解包校验后的 {@link LoginConfigResponse}
 */
export async function openSocialLoginPage(
  page: Page,
  options: LoginConfigExtAuthSocialOptions = {},
): Promise<LoginConfigResponse> {
  const loginConfig = await waitForLoginConfigResponse(page, () => page.goto('/login'), false);
  assertLoginConfigExtAuthSocialOn(loginConfig, options);
  await expect(page.getByTestId('login-social-section')).toBeVisible();
  if (options.expectedProviderKey) {
    await expect(page.getByTestId(`login-social-btn-${options.expectedProviderKey}`)).toBeVisible();
  }
  return loginConfig;
}

/**
 * 在 `/login` 点击社交登录按钮触发未绑定主体回流，校验进入绑定叠加态且 `bindTicket` 零 URL / `localStorage` 泄露。
 *
 * @param page        Playwright 页面实例
 * @param variant     目标前端路线
 * @param providerKey 社交渠道配置键
 * @param tenantCode  多租户开启时填写并预期锁定的租户编码
 */
export async function clickSocialLoginAndWaitBindOverlay(
  page: Page,
  variant: AdminWebVariant,
  providerKey: string,
  tenantCode?: string,
): Promise<{ callback: SocialCallbackPayload }> {
  if (tenantCode) {
    const tenantInput = page.getByTestId('login-tenant-input');
    if (await tenantInput.isVisible().catch(() => false)) {
      await fillTestIdInput(page, 'login-tenant-input', tenantCode);
    }
  }

  const authorizeRespPromise = page.waitForResponse(
    (resp) =>
      resp.url().includes('/admin/ext/auth-social/authorize') && resp.request().method() === 'POST',
    { timeout: 15_000 },
  );
  const callbackPromise = startCallbackResponseWait(page);

  await page.getByTestId(`login-social-btn-${providerKey}`).click();

  const authorizeResp = await authorizeRespPromise;
  expect(authorizeResp.status()).toBe(200);

  const callbackRaw = await callbackPromise;
  expect(callbackRaw.status).toBe(200);
  const callbackEnv = JSON.parse(callbackRaw.rawBody) as ResultEnvelope<SocialCallbackPayload>;
  expect(callbackEnv.code).toBe(200);
  assertSocialCallbackStatus(callbackEnv.data, 'BIND_REQUIRED', `${variant} 首次社交登录回调`);

  await expect(page).toHaveURL(/\/login/);
  await expect(page.getByTestId('login-overlay-banner')).toBeVisible({ timeout: 15_000 });

  // 严格核验：bindTicket 仅存于 sessionStorage，绝不落入 URL 参数或 localStorage
  assertSocialLoginUrlHasNoBindTicket(page.url(), `${variant} 绑定叠加态 URL`);
  const bindTicket = callbackEnv.data.bindTicket!;
  const storageCheck = await page.evaluate(
    ({ sessionKey, secretTicket }) => {
      const localEntries: string[] = [];
      for (let i = 0; i < localStorage.length; i += 1) {
        const k = localStorage.key(i);
        if (k) {
          localEntries.push(`${k}=${localStorage.getItem(k) ?? ''}`);
        }
      }
      return {
        localDump: localEntries.join('\n'),
        sessionVal: sessionStorage.getItem(sessionKey),
        hasTicketInSession: (sessionStorage.getItem(sessionKey) ?? '').includes(secretTicket),
      };
    },
    { sessionKey: PENDING_BIND_STORAGE_KEY[variant], secretTicket: bindTicket },
  );
  expect(
    storageCheck.localDump,
    `${variant} 严禁将 bindTicket 写入 localStorage`,
  ).not.toContain(bindTicket);
  expect(storageCheck.hasTicketInSession, `${variant} 应通过 sessionStorage 暂存 pending bind`).toBe(
    true,
  );

  if (tenantCode) {
    await assertTenantCodeLockedInput(page, tenantCode);
  }

  return { callback: callbackEnv.data };
}

/**
 * 在社交首登绑定叠加态通过账密页签完成绑定并验证直达工作台。
 *
 * @param page    Playwright 页面实例
 * @param variant 目标前端路线
 * @param creds   后台登录账号与密码
 * @return 登录响应载荷
 */
export async function completeSocialBindWithPassword(
  page: Page,
  variant: AdminWebVariant,
  creds: { username: string; password: string },
): Promise<AdminLoginResponse> {
  await expect(page.getByTestId('login-overlay-banner')).toBeVisible();
  await fillTestIdInput(page, 'login-username-input', creds.username);
  await fillTestIdInput(page, 'login-password-input', creds.password);

  const loginRespPromise = page.waitForResponse(
    (resp) => resp.url().includes('/admin/auth/login') && resp.request().method() === 'POST',
    { timeout: 15_000 },
  );
  await page.getByTestId('login-submit-btn').click();

  const loginResp = await loginRespPromise;
  expect(loginResp.status()).toBe(200);
  const reqBody = loginResp.request().postDataJSON() as {
    grantType?: string;
    extras?: Record<string, unknown>;
  };
  expect(reqBody.extras?.socialBindTicket).toBeTruthy();

  const envelope = (await loginResp.json()) as ResultEnvelope<AdminLoginResponse>;
  expect(envelope.code, `${variant} 密码首登绑定失败: ${envelope.msg}`).toBe(200);

  await expect(page).toHaveURL(/\/dashboard/, { timeout: 15_000 });
  await expect(page.getByTestId('dashboard-page')).toBeVisible();

  const remainingSession = await page.evaluate(
    (key) => sessionStorage.getItem(key),
    PENDING_BIND_STORAGE_KEY[variant],
  );
  expect(remainingSession, '绑定成功后应清理 sessionStorage 中的 pending bind').toBeNull();
  return envelope.data;
}

/**
 * 在社交首登绑定叠加态切换短信 OTP 页签（免图形验证码模式）发码并完成实名绑定。
 *
 * @param page    Playwright 页面实例
 * @param variant 目标前端路线
 * @param input   绑定手机号及只读 Redis 读码回调
 * @return 登录响应载荷
 */
export async function completeSocialBindWithOtpSms(
  page: Page,
  variant: AdminWebVariant,
  input: { phone: string; readOtpCode: () => Promise<string> },
): Promise<AdminLoginResponse> {
  await expect(page.getByTestId('login-overlay-banner')).toBeVisible();
  const smsTab = page.getByTestId('login-tab-sms');
  await expect(smsTab).toBeVisible();
  await smsTab.click();
  await expect(smsTab).toHaveAttribute('aria-selected', 'true');

  // 确认切换至 OTP 页签后绑定覆盖层横幅持续生效
  await expect(page.getByTestId('login-overlay-banner')).toBeVisible();

  await fillTestIdInput(page, 'login-otp-target-input', input.phone);
  const sendRespPromise = page.waitForResponse(
    (resp) => resp.url().includes('/admin/ext/auth-otp/send') && resp.request().method() === 'POST',
    { timeout: 15_000 },
  );
  await page.getByTestId('login-otp-send-btn').click();
  const sendResp = await sendRespPromise;
  expect(sendResp.status()).toBe(200);
  const sendEnvelope = (await sendResp.json()) as ResultEnvelope<unknown>;
  expect(sendEnvelope.code, `${variant} 绑定态 OTP 发码失败: ${sendEnvelope.msg}`).toBe(200);

  const otpCode = await input.readOtpCode();
  await fillTestIdInput(page, 'login-otp-code-input', otpCode);

  const loginRespPromise = page.waitForResponse(
    (resp) => resp.url().includes('/admin/auth/login') && resp.request().method() === 'POST',
    { timeout: 15_000 },
  );
  await page.getByTestId('login-otp-submit-btn').click();

  const loginResp = await loginRespPromise;
  expect(loginResp.status()).toBe(200);
  const reqBody = loginResp.request().postDataJSON() as {
    grantType?: string;
    extras?: Record<string, unknown>;
  };
  expect(reqBody.grantType).toBe('sms');
  expect(reqBody.extras?.socialBindTicket).toBeTruthy();

  const loginEnvelope = (await loginResp.json()) as ResultEnvelope<AdminLoginResponse>;
  expect(loginEnvelope.code, `${variant} OTP 首登绑定失败: ${loginEnvelope.msg}`).toBe(200);

  await expect(page).toHaveURL(/\/dashboard/, { timeout: 15_000 });
  await expect(page.getByTestId('dashboard-page')).toBeVisible();

  const remainingSession = await page.evaluate(
    (key) => sessionStorage.getItem(key),
    PENDING_BIND_STORAGE_KEY[variant],
  );
  expect(remainingSession, 'OTP 绑定成功后应清理 sessionStorage pending bind').toBeNull();
  return loginEnvelope.data;
}

/**
 * 已绑定账户点击社交按钮完成 `LOGIN_READY` 直登，校验 `grantType='social'`、扩展元数据与纯零菜单路由树。
 *
 * @param page        Playwright 页面实例
 * @param variant     目标前端路线
 * @param providerKey 社交渠道配置键
 * @param tenantCode  多租户开启时填写的租户编码
 * @return 直登回调、令牌、用户摘要与路由树
 */
export async function loginDirectlyWithSocial(
  page: Page,
  variant: AdminWebVariant,
  providerKey: string,
  tenantCode?: string,
): Promise<SocialDirectUiLoginResult> {
  if (tenantCode) {
    const tenantInput = page.getByTestId('login-tenant-input');
    if (await tenantInput.isVisible().catch(() => false)) {
      await fillTestIdInput(page, 'login-tenant-input', tenantCode);
    }
  }

  const callbackPromise = startCallbackResponseWait(page);
  const loginRespPromise = page.waitForResponse(
    (resp) => resp.url().includes('/admin/auth/login') && resp.request().method() === 'POST',
    { timeout: 25_000 },
  );
  const infoRespPromise = page.waitForResponse(
    (resp) => resp.url().includes('/admin/auth/info') && resp.request().method() === 'GET',
    { timeout: 25_000 },
  );
  const routesRespPromise = page.waitForResponse(
    (resp) => resp.url().includes('/admin/auth/routes') && resp.request().method() === 'GET',
    { timeout: 25_000 },
  );

  await page.getByTestId(`login-social-btn-${providerKey}`).click();

  const callbackRaw = await callbackPromise;
  expect(callbackRaw.status).toBe(200);
  const callbackEnv = JSON.parse(callbackRaw.rawBody) as ResultEnvelope<SocialCallbackPayload>;
  expect(callbackEnv.code).toBe(200);
  assertSocialCallbackStatus(callbackEnv.data, 'LOGIN_READY', `${variant} 社交复登回调`);

  const loginResp = await loginRespPromise;
  expect(loginResp.status()).toBe(200);
  const reqBody = loginResp.request().postDataJSON() as {
    grantType?: string;
    extras?: Record<string, unknown>;
  };
  expect(reqBody.grantType).toBe('social');
  expect(reqBody.extras?.ticket).toBeTruthy();

  const loginEnv = (await loginResp.json()) as ResultEnvelope<AdminLoginResponse>;
  expect(loginEnv.code, `${variant} social 直登失败: ${loginEnv.msg}`).toBe(200);

  const [infoResp, routesResp] = await Promise.all([infoRespPromise, routesRespPromise]);
  expect(infoResp.status()).toBe(200);
  const infoEnv = (await infoResp.json()) as ResultEnvelope<AdminProfileResponse>;
  expect(infoEnv.code).toBe(200);
  assertAdminProfileExtAuthSocialOn(infoEnv.data, `${variant} 社交直登 /admin/auth/info`);

  expect(routesResp.status()).toBe(200);
  const routesEnv = (await routesResp.json()) as ResultEnvelope<RouteMenuResponse[]>;
  expect(routesEnv.code).toBe(200);
  assertMenuTreeExcludesExtAuthSocial(routesEnv.data ?? [], `${variant} 社交直登 /admin/auth/routes`);

  await expect(page).toHaveURL(/\/dashboard/, { timeout: 15_000 });
  await expect(page.getByTestId('dashboard-page')).toBeVisible();

  return {
    callback: callbackEnv.data,
    auth: loginEnv.data,
    profile: infoEnv.data,
    routes: routesEnv.data ?? [],
  };
}

/**
 * 在 `/login` 点击社交按钮并期望进入第三方取消授权 `CANCELLED` 回调收口页。
 *
 * @param page        Playwright 页面实例
 * @param providerKey 社交渠道配置键
 * @param tenantCode  多租户开启时填写的租户编码
 */
export async function clickSocialLoginAndExpectCancelled(
  page: Page,
  providerKey: string,
  tenantCode?: string,
): Promise<SocialCallbackPayload> {
  if (tenantCode) {
    const tenantInput = page.getByTestId('login-tenant-input');
    if (await tenantInput.isVisible().catch(() => false)) {
      await fillTestIdInput(page, 'login-tenant-input', tenantCode);
    }
  }

  const callbackPromise = startCallbackResponseWait(page);
  await page.getByTestId(`login-social-btn-${providerKey}`).click();

  const callbackRaw = await callbackPromise;
  expect(callbackRaw.status).toBe(200);
  const callbackEnv = JSON.parse(callbackRaw.rawBody) as ResultEnvelope<SocialCallbackPayload>;
  expect(callbackEnv.code).toBe(200);
  assertSocialCallbackStatus(callbackEnv.data, 'CANCELLED', '取消授权回调');

  await expect(page).toHaveURL(/\/auth\/social\/callback/);
  await expect(page.getByTestId('social-callback-status')).toBeVisible();
  await expect(page.getByTestId('social-callback-back-btn')).toBeVisible();
  return callbackEnv.data;
}

/**
 * 导航进入个人中心社交账号绑定页签（`/profile?tab=social`），等待列表接口就绪。
 *
 * @param page Playwright 页面实例
 */
export async function openProfileSocialTab(page: Page): Promise<void> {
  const bindingsPromise = page.waitForResponse(
    (resp) =>
      resp.url().includes('/admin/ext/auth-social/bindings') && resp.request().method() === 'GET',
    { timeout: 15_000 },
  );
  await page.goto('/profile?tab=social');
  await expect(page.getByTestId('profile-page')).toBeVisible();

  // 双端异步水合窗口兜底：若初始 query 尚未选中页签，显式点击“社交账号绑定”页签
  const socialTabHeader = page.getByRole('tab', { name: '社交账号绑定' }).first();
  await expect(socialTabHeader).toBeVisible();
  const selected = await socialTabHeader.getAttribute('aria-selected');
  if (selected !== 'true') {
    await socialTabHeader.click();
  }

  const bindingsResp = await bindingsPromise;
  expect(bindingsResp.status()).toBe(200);
  await expect(page.getByTestId('profile-social-list')).toBeVisible();
}

/**
 * 在个人中心社交账号绑定页签点击绑定按钮并核验 `BOUND` 自动回跳或拦截报错页（如 `113006`）。
 *
 * @param page            Playwright 页面实例
 * @param providerKey     社交渠道配置键
 * @param expectedOutcome 预期结果（`bound` 成功回跳个人中心 | `error` 回调页拦截提示）
 * @return 回调接口返回的状态码与信封载荷
 */
export async function triggerProfileSocialBind(
  page: Page,
  providerKey: string,
  expectedOutcome: 'bound' | 'error',
): Promise<{ status: number; envelope: ResultEnvelope<SocialCallbackPayload | null> }> {
  const callbackPromise = startCallbackResponseWait(page);
  await page.getByTestId(`profile-social-bind-${providerKey}`).click();

  const callbackRaw = await callbackPromise;
  expect(callbackRaw.status).toBe(200);
  const envelope = JSON.parse(callbackRaw.rawBody) as ResultEnvelope<SocialCallbackPayload | null>;

  if (expectedOutcome === 'bound') {
    expect(envelope.code).toBe(200);
    assertSocialCallbackStatus(envelope.data, 'BOUND', `个人中心 bind ${providerKey}`);
    await expect(page).toHaveURL(/\/profile(\?.*tab=social)?/, { timeout: 15_000 });
    await expect(page.getByTestId(`profile-social-unbind-${providerKey}`)).toBeVisible({
      timeout: 15_000,
    });
  } else {
    expect(envelope.code).not.toBe(200);
    await expect(page).toHaveURL(/\/auth\/social\/callback/);
    await expect(page.getByTestId('social-callback-error')).toBeVisible();
    await expect(page.getByTestId('social-callback-back-btn')).toBeVisible();
  }

  return { status: callbackRaw.status, envelope };
}

/**
 * 在个人中心点击解绑并在双端确认弹窗点击“确认解绑”，校验 `DELETE` 请求成功与按钮复位。
 *
 * @param page        Playwright 页面实例
 * @param providerKey 社交渠道配置键
 */
export async function unbindProfileSocialChannel(page: Page, providerKey: string): Promise<void> {
  await page.getByTestId(`profile-social-unbind-${providerKey}`).click();

  const confirmBtn = page.getByRole('button', { name: '确认解绑' }).last();
  await expect(confirmBtn).toBeVisible();

  const unbindRespPromise = page.waitForResponse(
    (resp) =>
      resp.url().includes(`/admin/ext/auth-social/bindings/${encodeURIComponent(providerKey)}`) &&
      resp.request().method() === 'DELETE',
    { timeout: 15_000 },
  );
  await confirmBtn.click();

  const unbindResp = await unbindRespPromise;
  expect(unbindResp.status()).toBe(200);
  const unbindEnv = (await unbindResp.json()) as ResultEnvelope<unknown>;
  expect(unbindEnv.code).toBe(200);

  await expect(page.getByTestId(`profile-social-bind-${providerKey}`)).toBeVisible({
    timeout: 15_000,
  });
}

/**
 * 在浏览器本地仍残留过期/已服务端注销令牌的情况下直访 `/auth/social/callback`，
 * 断言路由守卫直接放行且正确消费回调提示（绝不拦截抢先踢回 `/login`）。
 *
 * @param page Playwright 页面实例（已处于目标前端源并保留旧本地 token）
 */
export async function verifyStaleTokenCallbackBypass(page: Page): Promise<void> {
  const callbackPromise = startCallbackResponseWait(page);
  await page.goto('/auth/social/callback?state=e2e-stale-invalid-state&code=e2e-stale-code');

  const callbackRaw = await callbackPromise;
  expect(callbackRaw.status).toBe(200);
  const envelope = JSON.parse(callbackRaw.rawBody) as ResultEnvelope<unknown>;
  expect(envelope.code).not.toBe(200);

  await expect(page).toHaveURL(/\/auth\/social\/callback/);
  await expect(page.getByTestId('social-callback-error')).toBeVisible();
  await expect(page.getByTestId('social-callback-back-btn')).toBeVisible();
}

/**
 * 在开启 `ext-auth-social` 扩展的登录页使用账密完成常规登录（不施加 `ext=off` 纯内核互斥断言）。
 *
 * @param page    Playwright 页面实例
 * @param variant 目标前端路线
 * @param creds   账号、密码与可选租户编码
 * @return 登录响应载荷
 */
export async function loginWithPasswordForSocialTest(
  page: Page,
  variant: AdminWebVariant,
  creds: { username: string; password: string; tenantCode?: string },
): Promise<AdminLoginResponse> {
  const loginConfig = await openSocialLoginPage(page, {
    expectedTenantEnabled: creds.tenantCode ? true : undefined,
    expectedCaptchaEnabled: false,
  });
  if (loginConfig.tenantEnabled && creds.tenantCode) {
    await fillTestIdInput(page, 'login-tenant-input', creds.tenantCode);
  }
  await fillTestIdInput(page, 'login-username-input', creds.username);
  await fillTestIdInput(page, 'login-password-input', creds.password);

  const loginRespPromise = page.waitForResponse(
    (resp) => resp.url().includes('/admin/auth/login') && resp.request().method() === 'POST',
    { timeout: 15_000 },
  );
  await page.getByTestId('login-submit-btn').click();
  const loginResp = await loginRespPromise;
  expect(loginResp.status()).toBe(200);
  const loginEnv = (await loginResp.json()) as ResultEnvelope<AdminLoginResponse>;
  expect(loginEnv.code, `${variant} 扩展启用态账密登录失败: ${loginEnv.msg}`).toBe(200);
  await expect(page).toHaveURL(/\/dashboard/, { timeout: 15_000 });
  await expect(page.getByTestId('dashboard-page')).toBeVisible();
  return loginEnv.data;
}

/**
 * 在开启 `ext-auth-social` 的管理端顶栏切换观察态租户，兼容扩展元数据并校验观察态警示条显现。
 *
 * @param page         Playwright 页面实例
 * @param targetTenant 目标切换租户 ID 与名称
 */
export async function switchObserveTenantForProfileSocial(
  page: Page,
  targetTenant: { tenantId: string; tenantName: string },
): Promise<void> {
  const trigger = page.getByTestId('tenant-switch-trigger');
  await expect(trigger).toBeVisible();
  await trigger.click();

  const searchInput = page.getByPlaceholder('搜索租户名称或编码').first();
  if (await searchInput.isVisible().catch(() => false)) {
    await searchInput.fill(targetTenant.tenantName);
  }

  const infoRespPromise = page.waitForResponse(
    (resp) => resp.url().includes('/admin/auth/info') && resp.request().method() === 'GET',
    { timeout: 15_000 },
  );
  const routesRespPromise = page.waitForResponse(
    (resp) => resp.url().includes('/admin/auth/routes') && resp.request().method() === 'GET',
    { timeout: 15_000 },
  );
  const optionBtn = page.getByTestId(`tenant-option-${targetTenant.tenantId}`);
  await expect(optionBtn).toBeVisible();
  await optionBtn.click();

  const [infoResp, routesResp] = await Promise.all([infoRespPromise, routesRespPromise]);
  expect(infoResp.status()).toBe(200);
  const infoEnv = (await infoResp.json()) as ResultEnvelope<AdminProfileResponse>;
  expect(infoEnv.code).toBe(200);
  assertAdminProfileExtAuthSocialOn(infoEnv.data, '观察租户切换 /admin/auth/info');
  expect(routesResp.status()).toBe(200);

  const banner = page.getByTestId('tenant-observe-banner');
  await expect(banner).toBeVisible();
  await expect(banner).toContainText(targetTenant.tenantName);
}
