import { expect, type FrameLocator, type Page } from '@playwright/test';
import type {
  AdminLoginResponse,
  AdminProfileResponse,
  ResultEnvelope,
  RouteMenuResponse,
} from '../clients/api-client';
import { assertAdminProfileExtJobOn } from '../core/ext-job-rules';
import {
  assertLoginExtOffUiClean,
  fillTestIdInput,
  waitForLoginConfigResponse,
  type AdminWebVariant,
} from './admin-actions';

/**
 * 双管理端（`admin-web` 与 `admin-web-vben`）`ext-job` 分布式任务调度中心页面动作适配器：
 * 封装登录核验、进入 `/ext/job` 嵌入页、等待同源 iframe `READY`/`INIT`/`bootstrap` 握手完成，
 * 以及控制台徽章与 iframe 内部可信租户渲染断言。
 *
 * @author Ateng
 * @since 2027-01-01
 */

export interface ExtJobLoginUiResult {
  auth: AdminLoginResponse;
  profile: AdminProfileResponse;
  routes: RouteMenuResponse[];
}

/**
 * 登录管理端并断言 `/admin/auth/info` 暴露 `enabledExtensions` 包含 `'job'`。
 */
export async function loginExtJobThroughUi(
  page: Page,
  variant: AdminWebVariant,
  creds: { tenantCode?: string; username: string; password: string },
): Promise<ExtJobLoginUiResult> {
  if (page.url() && page.url() !== 'about:blank') {
    await page.evaluate(() => {
      localStorage.clear();
      sessionStorage.clear();
    });
  }

  const loginConfig = await waitForLoginConfigResponse(page, () => page.goto('/login'), false);
  if (loginConfig.captchaEnabled) {
    throw new Error('ext-job 用例需在 SOLID_AUTH_CAPTCHA_ENABLED=false 下执行');
  }
  await assertLoginExtOffUiClean(page);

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

  const loginEnvelope = (await (await loginRespPromise).json()) as ResultEnvelope<AdminLoginResponse>;
  expect(loginEnvelope.code, `${variant} 登录失败: ${loginEnvelope.msg}`).toBe(200);
  const infoEnvelope = (await (await infoRespPromise).json()) as ResultEnvelope<AdminProfileResponse>;
  expect(infoEnvelope.code).toBe(200);
  assertAdminProfileExtJobOn(infoEnvelope.data, `${variant} /admin/auth/info`);
  const routesEnvelope = (await (await routesRespPromise).json()) as ResultEnvelope<RouteMenuResponse[]>;
  expect(routesEnvelope.code).toBe(200);

  await expect(page).toHaveURL(/\/dashboard/);
  await expect(page.getByTestId('dashboard-page')).toBeVisible();

  return {
    auth: loginEnvelope.data,
    profile: infoEnvelope.data,
    routes: routesEnvelope.data ?? [],
  };
}

/**
 * 导航至 `/ext/job` 并等待外置调度中心同源 iframe 挂载与 `bootstrap` 完成。
 */
export async function openExtJobConsoleAndWaitReady(
  page: Page,
  expectedTenant: string,
): Promise<FrameLocator> {
  await page.goto('/ext/job');
  await expect(page.getByTestId('ext-job-page')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId('ext-job-worker-group-badge')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId('ext-job-console-status-badge')).toContainText(/就绪|Ready/, {
    timeout: 25_000,
  });

  const iframeLocator = page.locator('[data-testid="ext-job-console-container"] iframe');
  await expect(iframeLocator).toBeVisible({ timeout: 20_000 });
  const frame = page.frameLocator('[data-testid="ext-job-console-container"] iframe');
  await expect(frame.getByTestId('mock-ateng-job-console')).toBeVisible({ timeout: 20_000 });
  await expect(frame.getByTestId('mock-console-status')).toHaveText('ready', { timeout: 20_000 });
  await expect(frame.getByTestId('mock-console-tenant')).toHaveText(expectedTenant, {
    timeout: 15_000,
  });
  return frame;
}
