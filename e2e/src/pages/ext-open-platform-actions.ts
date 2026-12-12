import { expect, type Page } from '@playwright/test';
import type {
  AdminLoginResponse,
  AdminProfileResponse,
  PageResult,
  ResultEnvelope,
  RouteMenuResponse,
} from '../clients/api-client';
import type {
  GracePeriodHours,
  OpenAppSecretCreatedVO,
  OpenWebhookLogVO,
  OpenWebhookSecretCreatedVO,
  OpenWebhookTestResultVO,
} from '../clients/ext-open-platform-api-client';
import {
  assertAdminProfileExtOpenPlatformOn,
  assertMenuTreeHasOpenPlatform,
} from '../core/ext-open-platform-rules';
import {
  assertLoginExtOffUiClean,
  fillTestIdInput,
  navigateMenuOrUrl,
  resolveInputLocator,
  waitForLoginConfigResponse,
  type AdminWebVariant,
} from './admin-actions';
import { visibleByTestId } from './dict-config-audit-actions';
import { unwrapResultResponse } from './org-ui-shared';

/**
 * 双轨管理端 `ext-open-platform` 页面交互适配器：
 * 对齐 `admin-web`（Element Plus）与 `admin-web-vben`（Antdv-Next + VxeGrid）四 Tab 控制台，
 * 封装登录核验、应用新增/一次性密钥确认/双密钥轮换与吊销、Webhook 创建/测试推送/熔断重置、
 * 以及双审计日志检索/详情抽屉与不可变死信重放交互。
 *
 * @author Ateng
 * @since 2026-12-12
 */

export type OpenPlatformTabKey = 'apps' | 'webhooks' | 'call-logs' | 'webhook-logs';

export interface OpenPlatformLoginUiResult {
  auth: AdminLoginResponse;
  profile: AdminProfileResponse;
  routes: RouteMenuResponse[];
}

const TAB_TABLE_TEST_ID: Record<OpenPlatformTabKey, string> = {
  apps: 'open-app-table',
  webhooks: 'open-webhook-table',
  'call-logs': 'open-call-log-table',
  'webhook-logs': 'open-webhook-log-table',
};

async function checkGroupItemsByCode(
  page: Page,
  groupTestId: string,
  codes: readonly string[],
): Promise<void> {
  const group = page.getByTestId(groupTestId).last();
  await expect(group).toBeVisible({ timeout: 10_000 });
  for (const code of codes) {
    const label = group.locator('label').filter({ hasText: code }).first();
    await expect(label, `未在 ${groupTestId} 中找到选项 ${code}`).toBeVisible({
      timeout: 10_000,
    });
    const input = label.locator('input[type="checkbox"]').first();
    const alreadyChecked = await input.isChecked().catch(() => false);
    if (!alreadyChecked) {
      await label.click();
    }
    await expect(input).toBeChecked();
  }
}

async function confirmActionModal(
  page: Page,
  variant: AdminWebVariant,
  confirmLabelRegex: RegExp,
): Promise<void> {
  const modalRoot = page
    .locator(variant === 'admin-web' ? '.el-message-box' : '.ant-modal-confirm, [role="dialog"]')
    .last();
  await expect(modalRoot).toBeVisible({ timeout: 10_000 });
  const confirmBtn = modalRoot.getByRole('button', { name: confirmLabelRegex }).first();
  await expect(confirmBtn).toBeVisible({ timeout: 10_000 });
  await expect(confirmBtn).toBeEnabled();
  await confirmBtn.click();
}

async function selectGracePeriodAndConfirmRotate(
  page: Page,
  gracePeriodHours: GracePeriodHours,
): Promise<void> {
  const dialog = page.getByTestId('open-secret-rotate-dialog').last();
  await expect(dialog).toBeVisible({ timeout: 10_000 });
  const graceOption = page.getByTestId(`open-secret-rotate-grace-${gracePeriodHours}`).last();
  await expect(graceOption).toBeVisible();
  await graceOption.click();
  const confirmBtn = page.getByTestId('open-secret-rotate-confirm-btn').last();
  await expect(confirmBtn).toBeEnabled();
  await confirmBtn.click();
}

async function assertAndConfirmOneTimeSecretDialog(
  page: Page,
  expectedPlaintext: string,
): Promise<void> {
  const dialog = page.getByTestId('open-secret-once-dialog').last();
  await expect(dialog).toBeVisible({ timeout: 10_000 });
  const plaintextEl = page.getByTestId('open-secret-once-plaintext').last();
  await expect(plaintextEl).toBeVisible();
  await expect(plaintextEl).toContainText(expectedPlaintext);
  const confirmBtn = page.getByTestId('open-secret-once-confirm-btn').last();
  await expect(confirmBtn).toBeVisible();
  await confirmBtn.click();
  await expect(page.getByTestId('open-secret-once-dialog')).toHaveCount(0, { timeout: 10_000 });
}

async function closeDetailOrTestDrawer(
  page: Page,
  variant: AdminWebVariant,
  bodyTestId: string,
): Promise<void> {
  const containerSelector =
    variant === 'admin-web'
      ? '.el-dialog, .el-drawer'
      : '[role="dialog"], .ant-modal, .ant-drawer';
  const container = page
    .locator(containerSelector)
    .filter({ has: page.getByTestId(bodyTestId) })
    .last();
  const closeBtn = container.getByRole('button', { name: /关\s*闭/ }).first();
  if (await closeBtn.isVisible().catch(() => false)) {
    await closeBtn.click();
  } else {
    await container
      .locator(
        variant === 'admin-web'
          ? '.el-dialog__headerbtn, .el-drawer__close-btn'
          : 'button[aria-label="Close"], .ant-modal-close, .ant-drawer-close',
      )
      .first()
      .click();
  }
  await expect(page.getByTestId(bodyTestId)).toBeHidden({ timeout: 10_000 });
}

/**
 * 通过管理端 UI 登录，校验 `login-config` 零后台扩展泄漏、`/admin/auth/info` 包含 `open-platform` 及菜单授权可见性。
 *
 * @param page    Playwright 页面实例
 * @param variant 前端路线
 * @param creds   登录凭据
 * @param options 是否预期动态路由包含 `55000 开放平台`
 * @return 登录令牌、身份摘要与动态路由树
 */
export async function loginOpenPlatformThroughUi(
  page: Page,
  variant: AdminWebVariant,
  creds: { tenantCode?: string; username: string; password: string },
  options: { expectOpenPlatformMenu: boolean },
): Promise<OpenPlatformLoginUiResult> {
  if (page.url() && page.url() !== 'about:blank') {
    await page.evaluate(() => {
      localStorage.clear();
      sessionStorage.clear();
    });
  }
  const loginConfig = await waitForLoginConfigResponse(page, () => page.goto('/login'));
  if (loginConfig.captchaEnabled) {
    throw new Error('ext-open-platform E2E 用例需在 SOLID_AUTH_CAPTCHA_ENABLED=false 下执行');
  }
  await assertLoginExtOffUiClean(page);
  expect(
    loginConfig.loginExtensions ?? [],
    `${variant} 登录前置配置不得暴露后台扩展 open-platform`,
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

  const loginData = await unwrapResultResponse<AdminLoginResponse>(
    await loginRespPromise,
    `${variant} 登录`,
  );
  const infoData = await unwrapResultResponse<AdminProfileResponse>(
    await infoRespPromise,
    `${variant} 拉取用户信息`,
  );
  const routesData = await unwrapResultResponse<RouteMenuResponse[]>(
    await routesRespPromise,
    `${variant} 拉取动态路由`,
  );

  assertAdminProfileExtOpenPlatformOn(infoData, `${variant} /admin/auth/info`);
  if (options.expectOpenPlatformMenu) {
    assertMenuTreeHasOpenPlatform(routesData, `${variant} /admin/auth/routes`);
  }

  await expect(page).toHaveURL(/\/dashboard/, { timeout: 15_000 });
  return { auth: loginData, profile: infoData, routes: routesData };
}

/**
 * 导航进入 `/ext/open-platform` 开放平台四 Tab 控制台并等待首屏接口就绪。
 */
export async function openOpenPlatformPageThroughUi(
  page: Page,
  variant: AdminWebVariant,
): Promise<void> {
  const scopesPromise = page.waitForResponse(
    (resp) =>
      resp.url().includes('/admin/ext/open-platform/scopes') && resp.request().method() === 'GET',
  );
  const appPagePromise = page.waitForResponse(
    (resp) =>
      resp.url().includes('/admin/ext/open-platform/apps/page') && resp.request().method() === 'GET',
  );
  await navigateMenuOrUrl(page, '开放平台', '/ext/open-platform');
  await expect(page.getByTestId('open-platform-page')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId('open-platform-tabs')).toBeVisible({ timeout: 10_000 });
  await unwrapResultResponse<unknown>(await scopesPromise, `${variant} 加载 Scope 目录`);
  await unwrapResultResponse<PageResult<unknown>>(await appPagePromise, `${variant} 加载应用台账`);
  await expect(page.getByTestId('open-app-table').first()).toBeVisible({ timeout: 10_000 });
}

/**
 * 切换开放平台控制台指定 Tab 页签并等待对应表格容器就绪。
 */
export async function switchOpenPlatformTab(
  page: Page,
  tab: OpenPlatformTabKey,
): Promise<void> {
  const tabTrigger = page.getByTestId(`open-platform-tab-${tab}`).first();
  await expect(tabTrigger).toBeVisible({ timeout: 10_000 });
  await tabTrigger.click();
  await expect(page.getByTestId(TAB_TABLE_TEST_ID[tab]).first()).toBeVisible({
    timeout: 15_000,
  });
}

/**
 * 重新加载 `/ext/open-platform` 并切换至指定 Tab 以获取最新服务端台账状态。
 */
export async function reloadOpenPlatformAndSwitchTab(
  page: Page,
  tab: OpenPlatformTabKey,
): Promise<void> {
  await page.reload();
  await expect(page.getByTestId('open-platform-page')).toBeVisible({ timeout: 30_000 });
  await switchOpenPlatformTab(page, tab);
}

/**
 * 通过管理台表单创建开放应用、校验一次性明文 `sk_` 弹窗展示并确认销毁。
 */
export async function createOpenAppThroughUi(
  page: Page,
  variant: AdminWebVariant,
  input: {
    appName: string;
    scopes: string[];
    rateLimitPerMinute?: number;
    remark?: string;
  },
): Promise<OpenAppSecretCreatedVO> {
  await switchOpenPlatformTab(page, 'apps');
  const createBtn = page.getByTestId('open-app-create-btn').first();
  await expect(createBtn).toBeVisible();
  await createBtn.click();

  await expect(page.getByTestId('open-app-form-dialog').last()).toBeVisible({ timeout: 10_000 });
  await fillTestIdInput(page, 'open-app-name-input', input.appName);
  await checkGroupItemsByCode(page, 'open-app-scopes-group', input.scopes);

  if (input.rateLimitPerMinute !== undefined) {
    const rlInput = await resolveInputLocator(page, 'open-app-rate-limit-input');
    await rlInput.fill(String(input.rateLimitPerMinute));
  }
  if (input.remark) {
    await fillTestIdInput(page, 'open-app-remark-input', input.remark);
  }

  const createRespPromise = page.waitForResponse(
    (resp) =>
      resp.url().includes('/admin/ext/open-platform/apps') &&
      !resp.url().includes('/page') &&
      resp.request().method() === 'POST',
  );
  const submitBtn = page.getByTestId('open-app-form-submit').last();
  await expect(submitBtn).toBeEnabled();
  await submitBtn.click();

  const created = await unwrapResultResponse<OpenAppSecretCreatedVO>(
    await createRespPromise,
    `${variant} UI 创建开放应用`,
  );
  expect(created.appKey).toMatch(/^ak_/);
  expect(created.appSecret).toMatch(/^sk_/);
  await assertAndConfirmOneTimeSecretDialog(page, created.appSecret);
  return created;
}

/**
 * 在开放应用表格触发密钥平滑轮换、校验新明文 `sk_` 弹窗并确认。
 */
export async function rotateOpenAppSecretThroughUi(
  page: Page,
  variant: AdminWebVariant,
  appId: string,
  gracePeriodHours: GracePeriodHours = 24,
): Promise<OpenAppSecretCreatedVO> {
  await switchOpenPlatformTab(page, 'apps');
  const rotateBtn = visibleByTestId(page, `open-app-rotate-btn-${appId}`);
  await expect(rotateBtn).toBeVisible({ timeout: 10_000 });
  await rotateBtn.click();

  const rotateRespPromise = page.waitForResponse(
    (resp) =>
      resp.url().includes(`/admin/ext/open-platform/apps/${appId}/rotate-secret`) &&
      resp.request().method() === 'POST',
  );
  await selectGracePeriodAndConfirmRotate(page, gracePeriodHours);

  const rotated = await unwrapResultResponse<OpenAppSecretCreatedVO>(
    await rotateRespPromise,
    `${variant} UI 轮换应用密钥`,
  );
  expect(rotated.appSecret).toMatch(/^sk_/);
  await assertAndConfirmOneTimeSecretDialog(page, rotated.appSecret);
  return rotated;
}

/**
 * 在开放应用行内点击“吊销副密钥”并二次确认立即吊销。
 */
export async function revokeOpenAppSecondarySecretThroughUi(
  page: Page,
  variant: AdminWebVariant,
  appId: string,
): Promise<void> {
  await switchOpenPlatformTab(page, 'apps');
  const revokeBtn = visibleByTestId(page, `open-app-revoke-secondary-btn-${appId}`);
  await expect(revokeBtn).toBeVisible({ timeout: 10_000 });
  await revokeBtn.click();

  const revokeRespPromise = page.waitForResponse(
    (resp) =>
      resp.url().includes(`/admin/ext/open-platform/apps/${appId}/revoke-secondary-secret`) &&
      resp.request().method() === 'POST',
  );
  await confirmActionModal(page, variant, /确认立即吊销/);
  await unwrapResultResponse<void>(await revokeRespPromise, `${variant} UI 吊销应用副密钥`);
  await expect(visibleByTestId(page, `open-app-revoke-secondary-btn-${appId}`)).toHaveCount(0, {
    timeout: 10_000,
  });
}

/**
 * 通过管理台表单创建出站 Webhook 订阅并确认一次性明文 `whsec_` 弹窗。
 */
export async function createOpenWebhookThroughUi(
  page: Page,
  variant: AdminWebVariant,
  input: {
    webhookName: string;
    targetUrl: string;
    subscribedEvents: string[];
    maxRetries?: number;
    timeoutMs?: number;
  },
): Promise<OpenWebhookSecretCreatedVO> {
  await switchOpenPlatformTab(page, 'webhooks');
  const createBtn = page.getByTestId('open-webhook-create-btn').first();
  await expect(createBtn).toBeVisible();
  await createBtn.click();

  await expect(page.getByTestId('open-webhook-form-dialog').last()).toBeVisible({
    timeout: 10_000,
  });
  await fillTestIdInput(page, 'open-webhook-name-input', input.webhookName);
  await fillTestIdInput(page, 'open-webhook-url-input', input.targetUrl);
  await checkGroupItemsByCode(page, 'open-webhook-events-group', input.subscribedEvents);

  if (input.timeoutMs !== undefined) {
    const timeoutInput = await resolveInputLocator(page, 'open-webhook-timeout-input');
    await timeoutInput.fill(String(input.timeoutMs));
  }
  if (input.maxRetries !== undefined) {
    const retriesInput = await resolveInputLocator(page, 'open-webhook-retries-input');
    await retriesInput.fill(String(input.maxRetries));
  }

  const createRespPromise = page.waitForResponse(
    (resp) =>
      resp.url().includes('/admin/ext/open-platform/webhooks') &&
      !resp.url().includes('/page') &&
      resp.request().method() === 'POST',
  );
  const submitBtn = page.getByTestId('open-webhook-form-submit').last();
  await expect(submitBtn).toBeEnabled();
  await submitBtn.click();

  const created = await unwrapResultResponse<OpenWebhookSecretCreatedVO>(
    await createRespPromise,
    `${variant} UI 创建 Webhook 订阅`,
  );
  expect(created.webhookSecret).toMatch(/^whsec_/);
  await assertAndConfirmOneTimeSecretDialog(page, created.webhookSecret);
  return created;
}

/**
 * 在 Webhook 订阅表格触发密钥平滑轮换并确认新 `whsec_` 弹窗。
 */
export async function rotateOpenWebhookSecretThroughUi(
  page: Page,
  variant: AdminWebVariant,
  webhookId: string,
  gracePeriodHours: GracePeriodHours = 24,
): Promise<OpenWebhookSecretCreatedVO> {
  await switchOpenPlatformTab(page, 'webhooks');
  const rotateBtn = visibleByTestId(page, `open-webhook-rotate-btn-${webhookId}`);
  await expect(rotateBtn).toBeVisible({ timeout: 10_000 });
  await rotateBtn.click();

  const rotateRespPromise = page.waitForResponse(
    (resp) =>
      resp.url().includes(`/admin/ext/open-platform/webhooks/${webhookId}/rotate-secret`) &&
      resp.request().method() === 'POST',
  );
  await selectGracePeriodAndConfirmRotate(page, gracePeriodHours);

  const rotated = await unwrapResultResponse<OpenWebhookSecretCreatedVO>(
    await rotateRespPromise,
    `${variant} UI 轮换 Webhook 密钥`,
  );
  expect(rotated.webhookSecret).toMatch(/^whsec_/);
  await assertAndConfirmOneTimeSecretDialog(page, rotated.webhookSecret);
  return rotated;
}

/**
 * 在 Webhook 订阅行内点击“吊销副密钥”并二次确认。
 */
export async function revokeOpenWebhookSecondarySecretThroughUi(
  page: Page,
  variant: AdminWebVariant,
  webhookId: string,
): Promise<void> {
  await switchOpenPlatformTab(page, 'webhooks');
  const revokeBtn = visibleByTestId(page, `open-webhook-revoke-secondary-btn-${webhookId}`);
  await expect(revokeBtn).toBeVisible({ timeout: 10_000 });
  await revokeBtn.click();

  const revokeRespPromise = page.waitForResponse(
    (resp) =>
      resp.url().includes(`/admin/ext/open-platform/webhooks/${webhookId}/revoke-secondary-secret`) &&
      resp.request().method() === 'POST',
  );
  await confirmActionModal(page, variant, /确认立即吊销/);
  await unwrapResultResponse<void>(
    await revokeRespPromise,
    `${variant} UI 吊销 Webhook 副密钥`,
  );
  await expect(visibleByTestId(page, `open-webhook-revoke-secondary-btn-${webhookId}`)).toHaveCount(
    0,
    { timeout: 10_000 },
  );
}

/**
 * 通过管理台触发 Webhook 测试推送、断言回执抽屉诊断状态并关闭抽屉。
 */
export async function triggerWebhookTestThroughUi(
  page: Page,
  variant: AdminWebVariant,
  webhookId: string,
): Promise<OpenWebhookTestResultVO> {
  await switchOpenPlatformTab(page, 'webhooks');
  const testBtn = visibleByTestId(page, `open-webhook-test-btn-${webhookId}`);
  await expect(testBtn).toBeVisible({ timeout: 10_000 });

  const testRespPromise = page.waitForResponse(
    (resp) =>
      resp.url().includes(`/admin/ext/open-platform/webhooks/${webhookId}/test`) &&
      resp.request().method() === 'POST',
  );
  await testBtn.click();

  const result = await unwrapResultResponse<OpenWebhookTestResultVO>(
    await testRespPromise,
    `${variant} UI 测试推送 Webhook`,
  );
  await expect(page.getByTestId('open-webhook-test-drawer').last()).toBeVisible({
    timeout: 10_000,
  });
  const tag = page.getByTestId('open-webhook-test-result-tag').last();
  await expect(tag).toBeVisible({ timeout: 10_000 });
  await expect(tag).toContainText(result.success ? '送达成功' : '投递失败');
  await closeDetailOrTestDrawer(page, variant, 'open-webhook-test-drawer');
  return result;
}

/**
 * 在 Webhook 订阅行内验证“已熔断”标签并点击“重置熔断”确认复位。
 */
export async function resetWebhookCircuitThroughUi(
  page: Page,
  variant: AdminWebVariant,
  webhookId: string,
): Promise<void> {
  await reloadOpenPlatformAndSwitchTab(page, 'webhooks');
  const statusTag = visibleByTestId(page, `open-webhook-status-tag-${webhookId}`);
  await expect(statusTag).toBeVisible({ timeout: 10_000 });
  await expect(statusTag).toContainText('已熔断');

  const resetBtn = visibleByTestId(page, `open-webhook-reset-circuit-btn-${webhookId}`);
  await expect(resetBtn).toBeVisible({ timeout: 10_000 });
  await resetBtn.click();

  const resetRespPromise = page.waitForResponse(
    (resp) =>
      resp.url().includes(`/admin/ext/open-platform/webhooks/${webhookId}/reset-circuit`) &&
      resp.request().method() === 'POST',
  );
  await confirmActionModal(page, variant, /确认重置熔断/);
  await unwrapResultResponse<void>(await resetRespPromise, `${variant} UI 重置 Webhook 熔断`);

  await expect(visibleByTestId(page, `open-webhook-status-tag-${webhookId}`)).toContainText('正常', {
    timeout: 10_000,
  });
}

/**
 * 在 Webhook 投递日志 Tab 对指定 `DEAD_LETTER` 记录发起不可变手工重放。
 */
export async function replayWebhookLogThroughUi(
  page: Page,
  variant: AdminWebVariant,
  logId: string,
): Promise<OpenWebhookLogVO> {
  await reloadOpenPlatformAndSwitchTab(page, 'webhook-logs');
  const replayBtn = visibleByTestId(page, `open-webhook-log-replay-btn-${logId}`);
  await expect(replayBtn).toBeVisible({ timeout: 10_000 });
  await replayBtn.click();

  const replayRespPromise = page.waitForResponse(
    (resp) =>
      resp.url().includes(`/admin/ext/open-platform/webhook-logs/${logId}/replay`) &&
      resp.request().method() === 'POST',
  );
  await confirmActionModal(page, variant, /确认立即重放/);
  return unwrapResultResponse<OpenWebhookLogVO>(
    await replayRespPromise,
    `${variant} UI 重放 Webhook 投递日志`,
  );
}

/**
 * 在 API 调用日志 Tab 验证目标 `appKey` 的调用审计行可见且点击详情可展示抽屉。
 */
export async function verifyCallLogVisibleThroughUi(
  page: Page,
  variant: AdminWebVariant,
  logId: string,
  expectedAppKey: string,
): Promise<void> {
  await reloadOpenPlatformAndSwitchTab(page, 'call-logs');
  await expect(page.getByTestId('open-call-log-table').first()).toContainText(expectedAppKey, {
    timeout: 15_000,
  });
  const detailBtn = visibleByTestId(page, `open-call-log-detail-btn-${logId}`);
  await expect(detailBtn).toBeVisible({ timeout: 10_000 });
  await detailBtn.click();
  await expect(page.getByTestId('open-call-log-detail-drawer').last()).toBeVisible({
    timeout: 10_000,
  });
  await expect(page.getByTestId('open-call-log-detail-drawer').last()).toContainText(
    expectedAppKey,
  );
  await closeDetailOrTestDrawer(page, variant, 'open-call-log-detail-drawer');
}

/**
 * 在 Webhook 投递日志 Tab 打开指定台账详情抽屉，核验完整 `payloadJson` 与响应片段展示。
 */
export async function verifyWebhookLogDetailThroughUi(
  page: Page,
  variant: AdminWebVariant,
  logId: string,
  expectedEventId: string,
): Promise<void> {
  await reloadOpenPlatformAndSwitchTab(page, 'webhook-logs');
  const detailBtn = visibleByTestId(page, `open-webhook-log-detail-btn-${logId}`);
  await expect(detailBtn).toBeVisible({ timeout: 10_000 });
  await detailBtn.click();
  const drawer = page.getByTestId('open-webhook-log-detail-drawer').last();
  await expect(drawer).toBeVisible({ timeout: 10_000 });
  await expect(drawer).toContainText(expectedEventId);
  await expect(page.getByTestId('open-webhook-log-detail-payload').last()).toContainText(
    expectedEventId,
  );
  await closeDetailOrTestDrawer(page, variant, 'open-webhook-log-detail-drawer');
}
