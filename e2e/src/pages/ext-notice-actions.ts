import { expect, type Page } from '@playwright/test';
import type {
  AdminLoginResponse,
  AdminProfileResponse,
  PageResult,
  ResultEnvelope,
  RouteMenuResponse,
} from '../clients/api-client';
import type {
  ExtNoticeVO,
  NoticeInboxVO,
  NoticeLevel,
  NoticePublishAction,
  NoticeTargetType,
  NoticeType,
} from '../clients/ext-notice-api-client';
import {
  assertAdminProfileExcludesNotice,
  assertAdminProfileExtNoticeOn,
  assertMenuTreeExcludesExtNotice,
  assertMenuTreeHasExtNotice,
} from '../core/ext-notice-rules';
import {
  assertLoginExtOffUiClean,
  fillTestIdInput,
  navigateMenuOrUrl,
  resolveInputLocator,
  waitForLoginConfigResponse,
  type AdminWebVariant,
} from './admin-actions';
import { SIDEBAR_CONTAINER_SELECTOR } from './tenant-actions';

/**
 * 双轨管理端 `ext-notice` 扩展页面动作适配器：
 * 统一封装通知登录门禁、顶栏铃铛、收件箱阅读/全部已读/隐藏、管理端表单新增发布/撤回、
 * 以及跨租户观察态切换（保留个人铃铛且不断连）的跨前端浏览器交互动作。
 *
 * @author Ateng
 * @since 2026-12-05
 */

export interface NoticeLoginUiResult {
  auth: AdminLoginResponse;
  profile: AdminProfileResponse;
  routes: RouteMenuResponse[];
}

export async function confirmActionModal(
  page: Page,
  variant: AdminWebVariant,
  confirmLabelRegex: RegExp,
): Promise<void> {
  const modalRoot = page
    .locator(variant === 'admin-web' ? '.el-message-box' : '.ant-modal-confirm, [role="dialog"]')
    .last();
  await expect(modalRoot).toBeVisible({ timeout: 10_000 });
  const confirmBtn = modalRoot.getByRole('button', { name: confirmLabelRegex }).first();
  await expect(confirmBtn).toBeEnabled();
  await confirmBtn.click();
}

export async function closeNoticeModalOrDrawer(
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

export async function loginNoticeThroughUi(
  page: Page,
  variant: AdminWebVariant,
  creds: { tenantCode?: string; username: string; password: string },
  options: {
    expectNoticeOn: boolean;
    expectNoticeMenu: boolean;
    expectZeroMenu?: boolean;
  },
): Promise<NoticeLoginUiResult> {
  // 若同上下文此前已登录过账号，先清理持久化会话防止路由守卫将 /login 重定向回 /dashboard 或 /403
  if (page.url() && page.url() !== 'about:blank') {
    await page.evaluate(() => {
      localStorage.clear();
      sessionStorage.clear();
    });
  }
  const loginConfig = await waitForLoginConfigResponse(page, () => page.goto('/login'), false);
  if (loginConfig.captchaEnabled) {
    throw new Error('ext-notice 用例需在 SOLID_AUTH_CAPTCHA_ENABLED=false 下执行');
  }
  await assertLoginExtOffUiClean(page);
  expect(
    loginConfig.loginExtensions ?? [],
    `${variant} 登录前置配置不应暴露后台非登录扩展 notice`,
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
  if (options.expectNoticeOn) {
    assertAdminProfileExtNoticeOn(infoEnvelope.data, `${variant} 登录后 /admin/auth/info`);
  } else {
    assertAdminProfileExcludesNotice(infoEnvelope.data, `${variant} 登录后 /admin/auth/info`);
  }

  const routesResp = await routesRespPromise;
  expect(routesResp.status()).toBe(200);
  const routesEnvelope = (await routesResp.json()) as ResultEnvelope<RouteMenuResponse[]>;
  expect(routesEnvelope.code).toBe(200);
  const routes = routesEnvelope.data ?? [];
  if (options.expectNoticeMenu) {
    assertMenuTreeHasExtNotice(routes, `${variant} 登录后 /admin/auth/routes`);
  } else {
    assertMenuTreeExcludesExtNotice(routes, `${variant} 登录后 /admin/auth/routes`);
  }

  if (options.expectZeroMenu) {
    if (variant === 'admin-web-vben') {
      await expect(page).toHaveURL(/\/403/);
    } else {
      await expect(page).toHaveURL(/\/dashboard/);
    }
    await expect(page.getByTestId('notice-bell-trigger')).toHaveCount(0);
  } else {
    await expect(page).toHaveURL(/\/dashboard/);
    await expect(page.getByTestId('dashboard-page')).toBeVisible();
    if (options.expectNoticeOn) {
      await expect(page.getByTestId('notice-bell-trigger')).toBeVisible({ timeout: 15_000 });
    } else {
      await expect(page.getByTestId('notice-bell-trigger')).toHaveCount(0);
    }
  }

  return { auth: loginEnvelope.data, profile: infoEnvelope.data, routes };
}

export async function openNoticeBellDrawerThroughUi(page: Page): Promise<void> {
  const trigger = page.getByTestId('notice-bell-trigger');
  await expect(trigger).toBeVisible();
  const recentRespPromise = page.waitForResponse(
    (resp) => resp.url().includes('/admin/ext/notice/inbox/recent') && resp.request().method() === 'GET',
  );
  await trigger.click();
  const recentResp = await recentRespPromise;
  expect(recentResp.status()).toBe(200);
  await expect(page.getByTestId('notice-bell-drawer-body')).toBeVisible({ timeout: 10_000 });
}

export async function readBellNoticeDetailAndVerifyPlainText(
  page: Page,
  variant: AdminWebVariant,
  noticeId: string,
  expectedTitle: string,
  expectedPlainContent: string,
): Promise<NoticeInboxVO> {
  const detailRespPromise = page.waitForResponse(
    (resp) =>
      resp.url().includes(`/admin/ext/notice/inbox/${encodeURIComponent(noticeId)}`) &&
      resp.request().method() === 'GET',
  );
  await page.getByTestId(`notice-bell-item-${noticeId}`).click();
  const detailResp = await detailRespPromise;
  expect(detailResp.status()).toBe(200);
  const envelope = (await detailResp.json()) as ResultEnvelope<NoticeInboxVO>;
  expect(envelope.code).toBe(200);

  await expect(page.getByTestId('notice-inbox-detail-body')).toBeVisible({ timeout: 10_000 });
  await expect(page.getByTestId('notice-inbox-detail-title')).toContainText(expectedTitle);
  const contentNode = page.getByTestId('notice-inbox-detail-content');
  await expect(contentNode).toContainText(expectedPlainContent);
  const tagName = await contentNode.evaluate((el) => el.tagName.toLowerCase());
  expect(tagName).toBe('pre');
  const scriptChildCount = await contentNode.locator('script, img, iframe').count();
  expect(scriptChildCount).toBe(0);

  await closeNoticeModalOrDrawer(page, variant, 'notice-inbox-detail-body');
  return envelope.data;
}

export async function openNoticeInboxPageThroughUi(
  page: Page,
): Promise<PageResult<NoticeInboxVO>> {
  const pageRespPromise = page.waitForResponse(
    (resp) => resp.url().includes('/admin/ext/notice/inbox/page') && resp.request().method() === 'GET',
  );
  await page.goto('/ext/notice/inbox');
  await expect(page.getByTestId('ext-notice-inbox-page')).toBeVisible({ timeout: 20_000 });
  const resp = await pageRespPromise;
  expect(resp.status()).toBe(200);
  const envelope = (await resp.json()) as ResultEnvelope<PageResult<NoticeInboxVO>>;
  expect(envelope.code).toBe(200);
  return envelope.data;
}

export async function openNoticeManagePageThroughUi(
  page: Page,
): Promise<PageResult<ExtNoticeVO>> {
  const pageRespPromise = page.waitForResponse(
    (resp) => resp.url().includes('/admin/ext/notice/page') && resp.request().method() === 'GET',
  );
  await navigateMenuOrUrl(page, '通知公告', '/ext/notice');
  await expect(page.getByTestId('ext-notice-page')).toBeVisible({ timeout: 20_000 });
  const resp = await pageRespPromise;
  expect(resp.status()).toBe(200);
  const envelope = (await resp.json()) as ResultEnvelope<PageResult<ExtNoticeVO>>;
  expect(envelope.code).toBe(200);
  return envelope.data;
}

export async function hideInboxNoticeThroughUi(
  page: Page,
  variant: AdminWebVariant,
  noticeId: string,
): Promise<void> {
  const hideBtn = page.getByTestId(`notice-inbox-hide-btn-${noticeId}`);
  await expect(hideBtn).toBeVisible();
  const hideRespPromise = page.waitForResponse(
    (resp) =>
      resp.url().includes(`/admin/ext/notice/inbox/${encodeURIComponent(noticeId)}/hide`) &&
      resp.request().method() === 'PUT',
  );
  await hideBtn.click();
  await confirmActionModal(page, variant, /确认移除/);
  const resp = await hideRespPromise;
  expect(resp.status()).toBe(200);
  const envelope = (await resp.json()) as ResultEnvelope<void>;
  expect(envelope.code).toBe(200);
  await expect(page.getByTestId(`notice-inbox-hide-btn-${noticeId}`)).toHaveCount(0, {
    timeout: 10_000,
  });
}

export async function markAllReadFromInboxThroughUi(
  page: Page,
  variant: AdminWebVariant,
): Promise<void> {
  const btn = page.getByTestId('notice-inbox-read-all-btn');
  await expect(btn).toBeVisible();
  await expect(btn).toBeEnabled();
  const respPromise = page.waitForResponse(
    (resp) =>
      resp.url().includes('/admin/ext/notice/inbox/read-all') && resp.request().method() === 'PUT',
  );
  await btn.click();
  await confirmActionModal(page, variant, /确认全部已读/);
  const resp = await respPromise;
  expect(resp.status()).toBe(200);
  const envelope = (await resp.json()) as ResultEnvelope<void>;
  expect(envelope.code).toBe(200);
}

export async function createNoticeThroughUi(
  page: Page,
  variant: AdminWebVariant,
  options: {
    title: string;
    content: string;
    noticeType?: NoticeType;
    level?: NoticeLevel;
    targetType?: NoticeTargetType;
    bizUrl?: string;
    publishAction: NoticePublishAction;
  },
): Promise<string> {
  await page.getByTestId('ext-notice-create-btn').click();
  const titleInput = await resolveInputLocator(page, 'notice-form-title');
  await titleInput.fill(options.title);

  if (options.noticeType && options.noticeType !== 'ANNOUNCEMENT') {
    const label = options.noticeType === 'MESSAGE' ? /站内信/ : /公告/;
    await page.getByTestId('notice-form-type').getByText(label).first().click();
  }
  if (options.level && options.level !== 'NORMAL') {
    const label = options.level === 'URGENT' ? /紧急/ : /重要/;
    await page.getByTestId('notice-form-level').getByText(label).first().click();
  }
  if (options.bizUrl) {
    const bizInput = await resolveInputLocator(page, 'notice-form-biz-url');
    await bizInput.fill(options.bizUrl);
  }

  const contentInput = await resolveInputLocator(page, 'notice-form-content');
  await contentInput.fill(options.content);

  const actionGroup = page.getByTestId('notice-form-action');
  if (options.publishAction === 'PUBLISH') {
    await actionGroup.getByText(/立即发布/).first().click();
  } else if (options.publishAction === 'SCHEDULE') {
    await actionGroup.getByText(/定时发布/).first().click();
  } else {
    await actionGroup.getByText(/保存草稿/).first().click();
  }

  const confirmTextRegex =
    options.publishAction === 'PUBLISH'
      ? /^立\s*即\s*发\s*布$/
      : options.publishAction === 'SCHEDULE'
        ? /^提\s*交\s*定\s*时$/
        : /^保\s*存\s*草\s*稿$/;

  const drawerRoot = page
    .locator(variant === 'admin-web' ? '.el-drawer' : '.ant-drawer, [role="dialog"]')
    .filter({ has: page.getByTestId('notice-form-title') })
    .last();
  const submitBtn = drawerRoot.getByRole('button', { name: confirmTextRegex }).first();
  await expect(submitBtn).toBeEnabled();

  const createRespPromise = page.waitForResponse(
    (resp) => resp.url().endsWith('/admin/ext/notice') && resp.request().method() === 'POST',
  );
  await submitBtn.click();
  const resp = await createRespPromise;
  expect(resp.status()).toBe(200);
  const envelope = (await resp.json()) as ResultEnvelope<string>;
  expect(envelope.code, `UI 创建通知失败: ${envelope.msg}`).toBe(200);
  await expect(page.getByTestId('notice-form-title')).toBeHidden({ timeout: 10_000 });
  return envelope.data;
}

export async function revokeNoticeThroughUi(
  page: Page,
  variant: AdminWebVariant,
  noticeId: string,
): Promise<void> {
  const revokeBtn = page.getByTestId(`ext-notice-revoke-btn-${noticeId}`);
  await expect(revokeBtn).toBeVisible();
  const respPromise = page.waitForResponse(
    (resp) =>
      resp.url().includes(`/admin/ext/notice/${encodeURIComponent(noticeId)}/revoke`) &&
      resp.request().method() === 'PUT',
  );
  await revokeBtn.click();
  await confirmActionModal(page, variant, /确认撤回/);
  const resp = await respPromise;
  expect(resp.status()).toBe(200);
  const envelope = (await resp.json()) as ResultEnvelope<void>;
  expect(envelope.code).toBe(200);
}

/**
 * 通知启用态下切换工作租户进入观察态，核验观察警示条出现且归属 `"0"` 顶栏通知铃铛保持存活不断线。
 */
export async function switchTenantPreservingNoticeThroughUi(
  page: Page,
  targetTenant: { tenantId: string; tenantName: string; searchKeyword?: string },
): Promise<{ info: AdminProfileResponse; routes: RouteMenuResponse[] }> {
  const trigger = page.getByTestId('tenant-switch-trigger');
  await expect(trigger).toBeVisible();
  await trigger.click();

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

  const infoEnvelope = (await infoResp.json()) as ResultEnvelope<AdminProfileResponse>;
  const routesEnvelope = (await routesResp.json()) as ResultEnvelope<RouteMenuResponse[]>;
  expect(infoEnvelope.code).toBe(200);
  expect(routesEnvelope.code).toBe(200);

  const banner = page.getByTestId('tenant-observe-banner');
  await expect(banner).toBeVisible();
  await expect(banner).toContainText(targetTenant.tenantName);
  await expect(banner).toContainText(`X-Tenant-Id: ${targetTenant.tenantId}`);

  const sidebar = page.locator(SIDEBAR_CONTAINER_SELECTOR);
  await expect(sidebar.getByText('租户管理', { exact: true })).toHaveCount(0);
  await expect(page.getByTestId('notice-bell-trigger')).toBeVisible();

  return { info: infoEnvelope.data, routes: routesEnvelope.data ?? [] };
}

export async function resetToPlatformPreservingNoticeThroughUi(
  page: Page,
): Promise<{ info: AdminProfileResponse; routes: RouteMenuResponse[] }> {
  const resetBtn = page.getByTestId('tenant-observe-reset-btn');
  await expect(resetBtn).toBeVisible();

  const infoRespPromise = page.waitForResponse(
    (resp) => resp.url().includes('/admin/auth/info') && resp.request().method() === 'GET',
  );
  const routesRespPromise = page.waitForResponse(
    (resp) => resp.url().includes('/admin/auth/routes') && resp.request().method() === 'GET',
  );
  await resetBtn.click();

  const [infoResp, routesResp] = await Promise.all([infoRespPromise, routesRespPromise]);
  expect(infoResp.status()).toBe(200);
  expect(routesResp.status()).toBe(200);
  const infoEnvelope = (await infoResp.json()) as ResultEnvelope<AdminProfileResponse>;
  const routesEnvelope = (await routesResp.json()) as ResultEnvelope<RouteMenuResponse[]>;

  await expect(page.getByTestId('tenant-observe-banner')).toHaveCount(0);
  await expect(page.getByTestId('notice-bell-trigger')).toBeVisible();
  return { info: infoEnvelope.data, routes: routesEnvelope.data ?? [] };
}
