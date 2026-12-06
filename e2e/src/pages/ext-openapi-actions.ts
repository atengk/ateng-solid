import { expect, type FrameLocator, type Page } from '@playwright/test';
import type {
  AdminLoginResponse,
  AdminProfileResponse,
  ResultEnvelope,
  RouteMenuResponse,
} from '../clients/api-client';
import {
  assertAdminProfileExcludesOpenApi,
  assertAdminProfileExtOpenApiOn,
} from '../core/ext-openapi-rules';
import {
  assertLoginExtOffUiClean,
  fillTestIdInput,
  waitForLoginConfigResponse,
  type AdminWebVariant,
} from './admin-actions';
import { SIDEBAR_CONTAINER_SELECTOR } from './tenant-actions';

/**
 * 双轨管理端 `ext-openapi` 扩展页面动作适配器：
 * 封装登录能力门禁、顶栏入口校验、同源 Swagger UI iframe 加载、
 * Try it out 实时触发 `/admin/auth/info` 校验头注入与开关退让，以及跨租户观察态切换同步。
 *
 * @author Ateng
 * @since 2026-12-06
 */

export interface OpenApiLoginUiResult {
  auth: AdminLoginResponse;
  profile: AdminProfileResponse;
  routes: RouteMenuResponse[];
}

export interface SwaggerExecuteObservation {
  httpStatus: number;
  requestHeaders: Record<string, string>;
  bodyJson: ResultEnvelope<AdminProfileResponse> | null;
}

function getOpenApiIframeSelector(variant: AdminWebVariant): string {
  return variant === 'admin-web'
    ? '[data-testid="openapi-iframe"]'
    : '[data-testid="openapi-swagger-iframe"]';
}

function getOpenApiTokenBadgeTestId(variant: AdminWebVariant): string {
  return variant === 'admin-web' ? 'openapi-token-badge' : 'openapi-auth-badge';
}

/**
 * 通过管理端 UI 登录，并校验 `login-config`、`/admin/auth/info` 中 `openapi` 扩展标记及顶栏入口显隐。
 *
 * @param page    Playwright 页面实例
 * @param variant 目标前端路线
 * @param creds   登录凭据
 * @param options 预期扩展可见性与零菜单标志
 */
export async function loginOpenApiThroughUi(
  page: Page,
  variant: AdminWebVariant,
  creds: { tenantCode?: string; username: string; password: string },
  options: {
    expectOpenApiOn: boolean;
    expectHeaderTrigger: boolean;
    expectZeroMenu?: boolean;
  },
): Promise<OpenApiLoginUiResult> {
  if (page.url() && page.url() !== 'about:blank') {
    await page.evaluate(() => {
      localStorage.clear();
      sessionStorage.clear();
    });
  }

  const loginConfig = await waitForLoginConfigResponse(page, () => page.goto('/login'), false);
  if (loginConfig.captchaEnabled) {
    throw new Error('ext-openapi 用例需在 SOLID_AUTH_CAPTCHA_ENABLED=false 下执行');
  }
  await assertLoginExtOffUiClean(page);
  expect(
    loginConfig.loginExtensions ?? [],
    `${variant} 登录前置配置不应泄露后台扩展 openapi`,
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
  if (options.expectOpenApiOn) {
    assertAdminProfileExtOpenApiOn(infoEnvelope.data, `${variant} /admin/auth/info`);
  } else {
    assertAdminProfileExcludesOpenApi(infoEnvelope.data, `${variant} /admin/auth/info`);
  }

  const routesResp = await routesRespPromise;
  expect(routesResp.status()).toBe(200);
  const routesEnvelope = (await routesResp.json()) as ResultEnvelope<RouteMenuResponse[]>;
  expect(routesEnvelope.code).toBe(200);

  if (options.expectZeroMenu) {
    if (variant === 'admin-web-vben') {
      await expect(page).toHaveURL(/\/403/);
    } else {
      await expect(page).toHaveURL(/\/dashboard/);
    }
  } else {
    await expect(page).toHaveURL(/\/dashboard/);
    await expect(page.getByTestId('dashboard-page')).toBeVisible();
  }

  const trigger = page.getByTestId('openapi-header-trigger');
  if (options.expectHeaderTrigger) {
    await expect(trigger).toBeVisible();
  } else {
    await expect(trigger).toHaveCount(0);
  }

  return {
    auth: loginEnvelope.data,
    profile: infoEnvelope.data,
    routes: routesEnvelope.data ?? [],
  };
}

/**
 * 断言当前 `/ext/openapi` 页面的工具条徽章、默认跟随开关与同源 Swagger UI iframe 就绪。
 *
 * @param page             Playwright 页面实例
 * @param variant          目标前端路线
 * @param expectedTenantId 预期当前显示的工作租户 ID
 */
export async function assertOpenApiWorkspaceReady(
  page: Page,
  variant: AdminWebVariant,
  expectedTenantId: string,
): Promise<FrameLocator> {
  await expect(page).toHaveURL(/\/ext\/openapi/);
  await expect(page.getByTestId('openapi-tenant-badge')).toContainText(expectedTenantId);
  await expect(page.getByTestId(getOpenApiTokenBadgeTestId(variant))).toBeVisible();

  const iframeSelector = getOpenApiIframeSelector(variant);
  await expect(page.locator(iframeSelector)).toBeVisible();
  const frame = page.frameLocator(iframeSelector);
  await expect(frame.locator('.swagger-ui .topbar, .swagger-ui .information-container').first()).toBeVisible({
    timeout: 30_000,
  });
  return frame;
}

/**
 * 点击顶栏文档入口按钮进入 `/ext/openapi` 并等待 Swagger UI iframe 加载完成。
 *
 * @param page             Playwright 页面实例
 * @param variant          目标前端路线
 * @param expectedTenantId 预期工作租户 ID
 */
export async function openOpenApiDocsFromHeader(
  page: Page,
  variant: AdminWebVariant,
  expectedTenantId: string,
): Promise<FrameLocator> {
  const trigger = page.getByTestId('openapi-header-trigger');
  await expect(trigger).toBeVisible();
  await trigger.click();
  return assertOpenApiWorkspaceReady(page, variant, expectedTenantId);
}

/**
 * 读取页面上“跟随当前登录态”开关当前的布尔状态。
 *
 * @param page Playwright 页面实例
 */
export async function isFollowSessionSwitchChecked(page: Page): Promise<boolean> {
  const host = page.getByTestId('openapi-follow-session-switch');
  await expect(host).toBeVisible();
  return host.evaluate((el) => {
    const aria = el.getAttribute('aria-checked');
    if (aria === 'true' || aria === 'false') {
      return aria === 'true';
    }
    const input = el.querySelector('input[type="checkbox"], [role="switch"]');
    const nestedAria = input?.getAttribute('aria-checked');
    if (nestedAria === 'true' || nestedAria === 'false') {
      return nestedAria === 'true';
    }
    if (input instanceof HTMLInputElement) {
      return input.checked;
    }
    return el.classList.contains('is-checked') || el.classList.contains('ant-switch-checked');
  });
}

/**
 * 切换“跟随当前登录态”开关至目标状态并等待状态收敛。
 *
 * @param page    Playwright 页面实例
 * @param enabled 期望开关状态
 */
export async function setFollowSessionSwitch(page: Page, enabled: boolean): Promise<void> {
  const current = await isFollowSessionSwitchChecked(page);
  if (current === enabled) {
    return;
  }
  await page.getByTestId('openapi-follow-session-switch').click();
  await expect
    .poll(() => isFollowSessionSwitchChecked(page), {
      timeout: 5_000,
      message: `等待跟随当前登录态开关切换至 ${String(enabled)}`,
    })
    .toBe(enabled);
}

/**
 * 在同源 Swagger UI iframe 内选中指定分组并调用 `GET /admin/auth/info` 的 Try it out -> Execute，
 * 真实捕获浏览器发出的请求头与后端返回响应。
 *
 * @param page  Playwright 页面实例
 * @param frame Swagger UI iframe 定位器
 */
export async function executeAuthInfoInSwaggerUi(
  page: Page,
  frame: FrameLocator,
): Promise<SwaggerExecuteObservation> {
  const groupSelect = frame.locator('.download-url-wrapper select').first();
  if (await groupSelect.isVisible().catch(() => false)) {
    const authOptionValue = await groupSelect.evaluate((el) => {
      if (!(el instanceof HTMLSelectElement)) {
        return '';
      }
      const matched = Array.from(el.options).find(
        (opt) => opt.value.includes('01-auth') || opt.text.includes('01-'),
      );
      return matched?.value ?? '';
    });
    if (authOptionValue) {
      const currentValue = await groupSelect.inputValue();
      if (currentValue !== authOptionValue) {
        await groupSelect.selectOption(authOptionValue);
      }
    }
  }

  const opblock = frame
    .locator('.opblock')
    .filter({ hasText: '/admin/auth/info' })
    .first();
  await expect(opblock).toBeVisible({ timeout: 20_000 });

  const tryOutBtn = opblock.locator('.try-out__btn').first();
  if (!(await tryOutBtn.isVisible().catch(() => false))) {
    await opblock.locator('.opblock-summary-control, .opblock-summary').first().click();
    await expect(tryOutBtn).toBeVisible({ timeout: 10_000 });
  }

  const tryOutText = (await tryOutBtn.textContent()) ?? '';
  if (!/cancel/i.test(tryOutText)) {
    await tryOutBtn.click();
  }

  const executeBtn = opblock.locator('button.execute').first();
  await expect(executeBtn).toBeVisible({ timeout: 10_000 });

  const reqPromise = page.waitForRequest(
    (req) => req.url().includes('/admin/auth/info') && req.method() === 'GET',
    { timeout: 15_000 },
  );
  const respPromise = page.waitForResponse(
    (resp) => resp.url().includes('/admin/auth/info') && resp.request().method() === 'GET',
    { timeout: 15_000 },
  );

  await executeBtn.click();

  const [req, resp] = await Promise.all([reqPromise, respPromise]);
  const bodyJson = (await resp.json().catch(() => null)) as ResultEnvelope<AdminProfileResponse> | null;

  await expect(opblock.locator('.live-responses-table, .responses-inner').first()).toBeVisible({
    timeout: 10_000,
  });

  return {
    httpStatus: resp.status(),
    requestHeaders: req.headers(),
    bodyJson,
  };
}

/**
 * 通过顶栏租户切换器切换到目标租户后，确保回到 `/ext/openapi` 页签并验证租户徽章同步更新。
 *
 * @param page         Playwright 页面实例
 * @param variant      目标前端路线
 * @param targetTenant 目标观察租户信息
 */
export async function switchTenantAndEnsureOpenApiPage(
  page: Page,
  variant: AdminWebVariant,
  targetTenant: { tenantId: string; tenantName: string; searchKeyword?: string },
): Promise<FrameLocator> {
  const switcher = page.getByTestId('tenant-switch-trigger');
  await expect(switcher).toBeVisible();
  await switcher.click();

  if (targetTenant.searchKeyword) {
    const searchInput = page.getByPlaceholder('搜索租户名称或编码').first();
    if (await searchInput.isVisible().catch(() => false)) {
      await searchInput.fill(targetTenant.searchKeyword);
    }
  }

  const infoRespPromise = page.waitForResponse(
    (resp) => resp.url().includes('/admin/auth/info') && resp.request().method() === 'GET',
  );
  const routesRespPromise = page.waitForResponse(
    (resp) => resp.url().includes('/admin/auth/routes') && resp.request().method() === 'GET',
  );

  const optionBtn = page.getByTestId(`tenant-option-${targetTenant.tenantId}`);
  await expect(optionBtn).toBeVisible();
  await optionBtn.click();

  const [infoResp, routesResp] = await Promise.all([infoRespPromise, routesRespPromise]);
  expect(infoResp.status()).toBe(200);
  expect(routesResp.status()).toBe(200);

  const banner = page.getByTestId('tenant-observe-banner');
  await expect(banner).toBeVisible();
  await expect(banner).toContainText(`X-Tenant-Id: ${targetTenant.tenantId}`);

  const sidebar = page.locator(SIDEBAR_CONTAINER_SELECTOR);
  await expect(sidebar.getByText('租户管理', { exact: true })).toHaveCount(0);

  if (!/\/ext\/openapi/.test(page.url())) {
    return openOpenApiDocsFromHeader(page, variant, targetTenant.tenantId);
  }
  return assertOpenApiWorkspaceReady(page, variant, targetTenant.tenantId);
}
