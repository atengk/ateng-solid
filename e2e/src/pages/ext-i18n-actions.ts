import { expect, type Page } from '@playwright/test';
import type { AdminLoginResponse } from '../clients/api-client';
import {
  fillTestIdInput,
  navigateMenuOrUrl,
  resolveInputLocator,
  waitForLoginConfigResponse,
  type AdminWebVariant,
} from './admin-actions';
import { unwrapResultResponse } from './org-ui-shared';

/**
 * `ext-i18n` 企业动态多语言治理双端（`admin-web` 与 `admin-web-vben`）UI 动作辅助层：
 * 覆盖登录前 `'login-header-right'` 与工作台 `'header-right'` 原地无刷新热切换（零 `load` 重载）、
 * `64000 多语言管理` 双页签巡检、目标语种与缺失筛查开关切换及行内补译保存闭环。
 *
 * @author Ateng
 * @since 2026-12-17
 */

/**
 * 打开干净登录页并校验 `'login-header-right'` 核心壳位与语言切换器挂载可见。
 *
 * @param page Playwright 页面实例
 */
export async function openLoginPageWithI18nSlot(page: Page): Promise<void> {
  if (page.url() && page.url() !== 'about:blank') {
    await page.evaluate(() => {
      localStorage.clear();
      sessionStorage.clear();
    });
  }
  const loginConfig = await waitForLoginConfigResponse(page, () => page.goto('/login'), false);
  if (loginConfig.captchaEnabled) {
    throw new Error('ext-i18n E2E 用例需在 SOLID_AUTH_CAPTCHA_ENABLED=false 下执行');
  }
  expect(
    loginConfig.loginExtensions.some((item) => item.id === 'i18n'),
    '启用 ext-i18n 时 GET /admin/auth/login-config loginExtensions 必须暴露 "i18n"',
  ).toBe(true);
  await expect(page.getByTestId('extension-slot-login-header-right')).toBeVisible({ timeout: 10_000 });
  await expect(page.getByTestId('i18n-locale-switcher').first()).toBeVisible({ timeout: 10_000 });
}

/**
 * 在当前登录页或管理台顶栏通过语言切换器原地切换语种，并等待 `html[lang]` 更新。
 *
 * @param page         Playwright 页面实例
 * @param targetLocale 目标归一化 BCP-47 语种编码（如 `'en-US'`、`'ja-JP'`、`'zh-CN'`）
 */
export async function switchLocaleThroughUi(page: Page, targetLocale: string): Promise<void> {
  const switcher = page.locator('[data-testid="i18n-locale-switcher"]:visible').first();
  await expect(switcher, `未找到可见语言切换器以切换至 ${targetLocale}`).toBeVisible({
    timeout: 10_000,
  });

  const isLoggedInWorkspace = !page.url().includes('/login');
  const bundlePromise = page
    .waitForResponse(
      (resp) =>
        resp.url().includes('/public/ext/i18n/bundle') &&
        resp.request().method() === 'GET' &&
        (resp.status() === 200 || resp.status() === 304),
      { timeout: 15_000 },
    )
    .catch(() => null);
  // 已登录工作台切换语种后还会重建动态路由并递增 localeRevision，必须等 /admin/auth/routes 完成后再进入下一步交互
  const routesPromise = isLoggedInWorkspace
    ? page
        .waitForResponse(
          (resp) => resp.url().includes('/admin/auth/routes') && resp.request().method() === 'GET',
          { timeout: 15_000 },
        )
        .catch(() => null)
    : Promise.resolve(null);

  await switcher.click({ timeout: 10_000 });
  const option = page.getByTestId(`i18n-locale-option-${targetLocale}`).last();
  await expect(option, `语言切换菜单未呈现语种选项 ${targetLocale}`).toBeVisible({
    timeout: 8_000,
  });
  await option.click({ timeout: 10_000 });
  await Promise.all([bundlePromise, routesPromise]);

  await expect
    .poll(
      async () => page.evaluate(() => document.documentElement.lang),
      { timeout: 10_000, message: `等待 html[lang] 切换至 ${targetLocale}` },
    )
    .toBe(targetLocale);

  if (isLoggedInWorkspace) {
    // 预留路由重建与 localeRevision 重挂载的微任务/渲染收敛窗口
    await page.waitForTimeout(150);
  }
}

/**
 * 在登录页提交预期失败的账号密码并返回 `login-error-alert` 可见提示文本（不触发页内状态清空）。
 *
 * @param page  Playwright 页面实例
 * @param creds 租户编码、用户名与错误密码
 * @return 登录错误横幅可见文本
 */
export async function submitLoginExpectErrorAlert(
  page: Page,
  creds: { tenantCode?: string; username: string; password: string },
): Promise<string> {
  const tenantHost = page.getByTestId('login-tenant-input');
  if ((await tenantHost.count()) > 0 && creds.tenantCode) {
    await fillTestIdInput(page, 'login-tenant-input', creds.tenantCode);
  }
  await fillTestIdInput(page, 'login-username-input', creds.username);
  await fillTestIdInput(page, 'login-password-input', creds.password);

  const respPromise = page.waitForResponse(
    (resp) => resp.url().includes('/admin/auth/login') && resp.request().method() === 'POST',
    { timeout: 15_000 },
  );
  await page.getByTestId('login-submit-btn').click();
  const resp = await respPromise;
  expect(resp.status()).toBe(200);

  const alert = page.getByTestId('login-error-alert');
  await expect(alert).toBeVisible({ timeout: 10_000 });
  const text = (await alert.innerText()).trim();
  expect(text.length, '登录错误提示文本不得为空').toBeGreaterThan(0);
  return text;
}

/**
 * 保留当前登录页已选语种偏好完成登录并进入工作台，校验顶栏 `'header-right'` 切换器同步挂载。
 *
 * @param page    Playwright 页面实例
 * @param variant 目标管理端形态
 * @param creds   租户编码与正确凭据
 * @return 登录响应载荷
 */
export async function loginPreservingLocaleThroughUi(
  page: Page,
  variant: AdminWebVariant,
  creds: { tenantCode?: string; username: string; password: string },
): Promise<AdminLoginResponse> {
  const tenantHost = page.getByTestId('login-tenant-input');
  if ((await tenantHost.count()) > 0 && creds.tenantCode) {
    await fillTestIdInput(page, 'login-tenant-input', creds.tenantCode);
  }
  await fillTestIdInput(page, 'login-username-input', creds.username);
  await fillTestIdInput(page, 'login-password-input', creds.password);

  const loginRespPromise = page.waitForResponse(
    (resp) => resp.url().includes('/admin/auth/login') && resp.request().method() === 'POST',
    { timeout: 15_000 },
  );
  await page.getByTestId('login-submit-btn').click();
  const auth = await unwrapResultResponse<AdminLoginResponse>(
    await loginRespPromise,
    `${variant} ext-i18n 保留语种登录`,
  );
  await expect(page).toHaveURL(/\/dashboard/, { timeout: 15_000 });
  await expect(page.getByTestId('dashboard-page')).toBeVisible({ timeout: 10_000 });
  await expect(
    page.locator('[data-testid="i18n-locale-switcher"]:visible').first(),
    `${variant} 登录后顶栏语言切换器应保持可见`,
  ).toBeVisible({ timeout: 10_000 });
  return auth;
}

/**
 * 导航至「多语言管理」（`64000` / `/ext/i18n`）并校验双页签与缓存刷新按钮就绪。
 *
 * @param page    Playwright 页面实例
 * @param variant 目标管理端形态
 */
export async function openExtI18nPage(page: Page, variant: AdminWebVariant): Promise<void> {
  const targetLabel = /^(多语言管理|Multilingual)$/;
  const hasVisibleMenu =
    (await page.getByRole('menuitem', { name: targetLabel }).first().isVisible().catch(() => false)) ||
    (await page
      .locator('aside, nav[aria-label="主导航"], [role="menu"]')
      .getByRole('button', { name: targetLabel })
      .first()
      .isVisible()
      .catch(() => false));
  if (!hasVisibleMenu) {
    const dirLabel = /^(基础配置|系统设置|System Settings)$/;
    const dirItem = page
      .locator('aside, nav[aria-label="主导航"], [role="menu"]')
      .getByText(dirLabel)
      .first();
    if (await dirItem.isVisible().catch(() => false)) {
      await dirItem.click({ timeout: 5_000 }).catch(() => {});
    }
  }

  const langRespPromise = page.waitForResponse(
    (resp) =>
      resp.url().includes('/admin/ext/i18n/languages') && resp.request().method() === 'GET',
    { timeout: 15_000 },
  );
  await navigateMenuOrUrl(page, targetLabel, '/ext/i18n');
  expect((await langRespPromise).status(), `${variant} 多语言管理语种首屏应返回 200`).toBe(200);
  await expect(page.getByTestId('i18n-page')).toBeVisible({ timeout: 10_000 });
  await expect(page.getByTestId('i18n-tabs')).toBeVisible();
  await expect(page.getByTestId('i18n-tab-languages')).toBeVisible();
  await expect(page.getByTestId('i18n-tab-messages')).toBeVisible();
  await expect(page.getByTestId('i18n-cache-refresh-btn')).toBeVisible();
  await expect(page.getByTestId('i18n-lang-table')).toBeVisible();
}

async function selectTargetLocaleInMessageTab(
  page: Page,
  variant: AdminWebVariant,
  targetLocale: string,
): Promise<void> {
  const selectHost = page.getByTestId('i18n-target-locale-select').first();
  await expect(selectHost).toBeVisible({ timeout: 10_000 });

  const msgPagePromise = page
    .waitForResponse(
      (resp) =>
        resp.url().includes('/admin/ext/i18n/messages/page') && resp.request().method() === 'GET',
      { timeout: 15_000 },
    )
    .catch(() => null);

  await selectHost.click({ timeout: 10_000 });
  const optionSelector =
    variant === 'admin-web-vben'
      ? '.ant-select-dropdown:visible .ant-select-item-option'
      : '.el-select-dropdown:visible .el-select-dropdown__item';
  const option = page.locator(optionSelector).filter({ hasText: `(${targetLocale})` }).first();
  await expect(option, `${variant} 目标语种下拉应包含 ${targetLocale}`).toBeVisible({
    timeout: 8_000,
  });
  await option.click({ timeout: 10_000 });
  const msgResp = await msgPagePromise;
  expect(msgResp?.status(), `${variant} 切换目标语种分页应返回 200`).toBe(200);
}

/**
 * 切换至「词条管理」页签，筛选目标语种缺失项并对指定 `messageKey` 执行行内补译保存。
 *
 * @param page    Playwright 页面实例
 * @param variant 目标管理端形态
 * @param params  目标语种、待补译键名与译文文本
 */
export async function verifyMissingFilterAndInlineFillUi(
  page: Page,
  variant: AdminWebVariant,
  params: {
    targetLocale: string;
    messageKey: string;
    translationValue: string;
  },
): Promise<void> {
  const initialMsgPromise = page.waitForResponse(
    (resp) =>
      resp.url().includes('/admin/ext/i18n/messages/page') && resp.request().method() === 'GET',
    { timeout: 15_000 },
  );
  await page.getByTestId('i18n-tab-messages').click({ timeout: 10_000 });
  expect((await initialMsgPromise).status(), `${variant} 词条页签首屏应返回 200`).toBe(200);
  await expect(page.getByTestId('i18n-msg-table')).toBeVisible({ timeout: 10_000 });

  await selectTargetLocaleInMessageTab(page, variant, params.targetLocale);

  // 开启「仅看缺失」开关
  const missingRespPromise = page.waitForResponse(
    (resp) =>
      resp.url().includes('/admin/ext/i18n/messages/page') && resp.request().method() === 'GET',
    { timeout: 15_000 },
  );
  await page.getByTestId('i18n-missing-only-switch').first().click({ timeout: 10_000 });
  expect((await missingRespPromise).status(), `${variant} 仅看缺失切换应返回 200`).toBe(200);

  // 精确搜索目标键名并等待列表刷新
  const keywordInput = page.getByPlaceholder('匹配键名或译文').first();
  await expect(keywordInput).toBeVisible({ timeout: 10_000 });
  await keywordInput.fill(params.messageKey);

  const isMsgPageResp = (resp: { url: () => string; request: () => { method: () => string } }) =>
    resp.url().includes('/admin/ext/i18n/messages/page') && resp.request().method() === 'GET';

  if (variant === 'admin-web-vben') {
    const [resp] = await Promise.all([
      page.waitForResponse(isMsgPageResp, { timeout: 15_000 }),
      page.getByTestId('i18n-msg-search-btn').click(),
    ]);
    expect(resp.status()).toBe(200);
  } else {
    let [resp] = await Promise.all([
      page.waitForResponse(isMsgPageResp, { timeout: 8_000 }).catch(() => null),
      keywordInput.press('Enter'),
    ]);
    if (!resp) {
      const searchBtn = page
        .locator('main')
        .getByRole('button', { name: /^(搜\s*索|查\s*询)$/ })
        .first();
      const fallbackPromise = page.waitForResponse(isMsgPageResp, { timeout: 15_000 });
      if (await searchBtn.isVisible().catch(() => false)) {
        await searchBtn.click();
      } else {
        await keywordInput.press('Enter');
      }
      resp = await fallbackPromise;
    }
    expect(resp.status()).toBe(200);
  }

  // 在行内输入框填入译文并点击保存，校验 PUT /admin/ext/i18n/messages/upsert 成功
  const inlineInputHost = page.locator(`[data-testid="i18n-inline-input-${params.messageKey}"]:visible`).first();
  await expect(inlineInputHost, `${variant} 缺失行内输入框 ${params.messageKey} 应可见`).toBeVisible({
    timeout: 10_000,
  });
  const tagName = await inlineInputHost.evaluate((el) => el.tagName.toLowerCase());
  const inlineInput = tagName === 'input' || tagName === 'textarea'
    ? inlineInputHost
    : inlineInputHost.locator('input, textarea').first();
  await inlineInput.fill(params.translationValue);

  const upsertRespPromise = page.waitForResponse(
    (resp) =>
      resp.url().includes('/admin/ext/i18n/messages/upsert') && resp.request().method() === 'PUT',
    { timeout: 15_000 },
  );
  await page.locator(`[data-testid="i18n-inline-save-${params.messageKey}"]:visible`).first().click();
  await unwrapResultResponse<string>(await upsertRespPromise, `${variant} 行内补译保存`);
}

export { resolveInputLocator };
