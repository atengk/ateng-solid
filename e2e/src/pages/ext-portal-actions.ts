import { expect, type Locator, type Page } from '@playwright/test';
import type { AdminLoginResponse, SolidApiClient } from '../clients/api-client';
import type { PortalEntryAdminVO, PortalLeadDetailVO } from '../clients/ext-portal-api-client';
import {
  EXT_PORTAL_EXT_OFF_CHECK_ROUTES,
  assertPortalExtOffRejected,
  assertPortalGatewayAnonymousUnauthorized,
} from '../core/ext-portal-rules';
import {
  fillTestIdInput,
  gotoExtOffNotFoundPage,
  navigateMenuOrUrl,
  waitForLoginConfigResponse,
  type AdminWebVariant,
} from './admin-actions';
import { unwrapResultResponse } from './org-ui-shared';

/**
 * `ext-portal` 企业官网与多租户 CMS 内容门户双轨管理端（`admin-web` / `admin-web-vben`）动作适配器：
 * 1. `ext=off` 纯内核端点拒止（公开 4 端点 + 管理 4 端点 + Cloud 网关匿名 `401`）与路由 `404` 守卫；
 * 2. 双轨管理端登录与 6 个门户管理视图（站点配置/首页编排/内容管理/帮助文档/资料下载/留资线索）全覆盖巡检；
 * 3. 留资线索台账双轨 UI 交互：完整手机号精确筛选、列表脱敏断言、ADR-0007 明文详情抽屉核验与只追加跟进备注提交。
 *
 * @author Ateng
 * @since 2027-01-01
 */

// ==================== 1. ext=off 纯内核端点与路由 404 守卫 ====================

const PORTAL_PUBLIC_EXT_OFF_GET_PATHS = [
  '/portal/bootstrap',
  '/portal/home',
  '/portal/captcha',
] as const;

const PORTAL_ADMIN_EXT_OFF_GET_PATHS = [
  '/admin/ext/portal/site',
  '/admin/ext/portal/blocks',
  '/admin/ext/portal/entries/page',
  '/admin/ext/portal/leads/page',
] as const;

/**
 * 校验 `ext=off` 纯内核模式下 `ext-portal` 公开匿名 4 端点与管理端 4 端点全部稳定拒止；
 * 在 Cloud 网关模式下额外校验匿名访问受保护 `/admin/ext/portal/**` 端点直返 `401`。
 *
 * @param anonApi      匿名客户端
 * @param authApi      已认证管理端客户端
 * @param contextLabel 报错上下文标识
 * @param options      可选 Cloud 网关匿名校验开关
 */
export async function verifyPortalExtOffEndpointsRejected(
  anonApi: SolidApiClient,
  authApi: SolidApiClient,
  contextLabel: string,
  options: { checkGatewayAnonymous?: boolean } = {},
): Promise<void> {
  // 1. 公开匿名 3 个只读 GET 端点 + 1 个留资 POST 端点（均不得返回 200/204）
  for (const publicPath of PORTAL_PUBLIC_EXT_OFF_GET_PATHS) {
    const raw = await anonApi.fetchRaw('GET', publicPath);
    const body = (await raw.json().catch(() => ({}))) as { code?: number; msg?: string };
    assertPortalExtOffRejected(
      { status: raw.status(), code: body.code, msg: body.msg },
      true,
      `${contextLabel} 匿名 GET ${publicPath}`,
    );
  }

  const leadPostRaw = await anonApi.fetchRaw('POST', '/portal/leads', {
    data: {
      contactName: 'e2e_ext_off_probe',
      companyName: 'e2e_ext_off_corp',
      phone: '13800138000',
    },
  });
  const leadPostBody = (await leadPostRaw.json().catch(() => ({}))) as {
    code?: number;
    msg?: string;
  };
  assertPortalExtOffRejected(
    { status: leadPostRaw.status(), code: leadPostBody.code, msg: leadPostBody.msg },
    true,
    `${contextLabel} 匿名 POST /portal/leads`,
  );

  // 2. 认证管理端 4 个端点（带有效令牌必须严格返回 404）
  for (const adminPath of PORTAL_ADMIN_EXT_OFF_GET_PATHS) {
    const raw = await authApi.fetchRaw('GET', adminPath);
    const body = (await raw.json().catch(() => ({}))) as { code?: number; msg?: string };
    assertPortalExtOffRejected(
      { status: raw.status(), code: body.code, msg: body.msg },
      false,
      `${contextLabel} 认证 GET ${adminPath}`,
    );
  }

  // 3. Cloud 网关模式额外校验受保护管理端点匿名直返 401
  if (options.checkGatewayAnonymous) {
    for (const protectedPath of PORTAL_ADMIN_EXT_OFF_GET_PATHS) {
      const gwRaw = await anonApi.fetchRaw('GET', protectedPath);
      const gwBody = (await gwRaw.json().catch(() => ({}))) as { code?: number; msg?: string };
      assertPortalGatewayAnonymousUnauthorized(
        { status: gwRaw.status(), code: gwBody.code, msg: gwBody.msg },
        `${contextLabel} 网关匿名 GET ${protectedPath}`,
      );
    }
  }
}

/**
 * 校验 `ext=off` 纯内核模式下双轨管理端直访门户重点路由（`/ext/portal/site`、`/ext/portal/entries`）
 * 均落入 `404` 兜底页且零门户业务组件挂载。
 *
 * @param page Playwright 页面实例
 */
export async function verifyPortalExtOffPagesNotFound(page: Page): Promise<void> {
  for (const routePath of EXT_PORTAL_EXT_OFF_CHECK_ROUTES) {
    await gotoExtOffNotFoundPage(page, routePath, [
      '[data-testid^="ext-portal-"]',
      '[data-testid^="portal-"]',
    ]);
  }
}

// ==================== 2. 登录与双轨管理端 6 视图导航巡检 ====================

/**
 * 启用 `ext-portal` 场景下通过双轨管理端登录页完成认证并进入工作台（需 `SOLID_AUTH_CAPTCHA_ENABLED=false`）。
 *
 * @param page    Playwright 页面实例
 * @param variant 目标前端变体（`admin-web` / `admin-web-vben`）
 * @param creds   登录租户编码、用户名与密码
 * @return 登录响应载荷（含令牌与租户信息）
 */
export async function loginForPortalThroughUi(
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
  const loginConfig = await waitForLoginConfigResponse(page, () => page.goto('/login'), false);
  if (loginConfig.captchaEnabled) {
    throw new Error('ext-portal E2E 用例需在 SOLID_AUTH_CAPTCHA_ENABLED=false 下执行');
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
  const auth = await unwrapResultResponse<AdminLoginResponse>(
    await loginRespPromise,
    `${variant} ext-portal 登录`,
  );
  await expect(page).toHaveURL(/\/dashboard/, { timeout: 20_000 });
  await expect(page.getByTestId('dashboard-page')).toBeVisible({ timeout: 15_000 });
  return auth;
}

async function openExtPortalView(
  page: Page,
  menuLabel: string,
  routePath: string,
  pageTestId: string,
  expectedApiFragment: string,
): Promise<void> {
  const apiRespPromise = page.waitForResponse(
    (resp) => resp.url().includes(expectedApiFragment) && resp.request().method() === 'GET',
    { timeout: 20_000 },
  );
  await navigateMenuOrUrl(page, menuLabel, routePath);
  await expect(page.getByTestId(pageTestId)).toBeVisible({ timeout: 20_000 });
  await apiRespPromise.catch(() => {});
}

/** 导航至 `70100` 门户站点配置页（`/ext/portal/site`）并等待页面渲染就绪。 */
export async function openExtPortalSitePage(page: Page): Promise<void> {
  await openExtPortalView(
    page,
    '站点配置',
    '/ext/portal/site',
    'ext-portal-site-page',
    '/admin/ext/portal/site',
  );
}

/** 导航至 `70200` 门户首页编排页（`/ext/portal/blocks`）并等待页面渲染就绪。 */
export async function openExtPortalBlocksPage(page: Page): Promise<void> {
  await openExtPortalView(
    page,
    '首页编排',
    '/ext/portal/blocks',
    'ext-portal-blocks-page',
    '/admin/ext/portal/blocks',
  );
}

/** 导航至 `70300` 门户内容管理页（`/ext/portal/entries`）并等待页面渲染就绪。 */
export async function openExtPortalEntriesPage(page: Page): Promise<void> {
  await openExtPortalView(
    page,
    '内容管理',
    '/ext/portal/entries',
    'ext-portal-entries-page',
    '/admin/ext/portal/entries/page',
  );
}

/** 导航至 `70400` 门户帮助文档页（`/ext/portal/docs`）并等待页面渲染就绪。 */
export async function openExtPortalDocsPage(page: Page): Promise<void> {
  await openExtPortalView(
    page,
    '帮助文档',
    '/ext/portal/docs',
    'ext-portal-docs-page',
    '/admin/ext/portal/docs/tree',
  );
}

/** 导航至 `70500` 门户资料下载页（`/ext/portal/downloads`）并等待页面渲染就绪。 */
export async function openExtPortalDownloadsPage(page: Page): Promise<void> {
  await openExtPortalView(
    page,
    '资料下载',
    '/ext/portal/downloads',
    'ext-portal-downloads-page',
    '/admin/ext/portal/downloads/page',
  );
}

/** 导航至 `70600` 门户留资线索页（`/ext/portal/leads`）并等待页面渲染就绪。 */
export async function openExtPortalLeadsPage(page: Page): Promise<void> {
  await openExtPortalView(
    page,
    '留资线索',
    '/ext/portal/leads',
    'ext-portal-leads-page',
    '/admin/ext/portal/leads/page',
  );
}

/**
 * 顺序遍历并校验双轨管理端全部 6 个 `ext-portal` 管理视图均能正确挂载且无异常。
 *
 * @param page Playwright 页面实例
 */
export async function visitAllSixExtPortalViewsThroughUi(page: Page): Promise<void> {
  await openExtPortalSitePage(page);
  await openExtPortalBlocksPage(page);
  await openExtPortalEntriesPage(page);
  await openExtPortalDocsPage(page);
  await openExtPortalDownloadsPage(page);
  await openExtPortalLeadsPage(page);
}

// ==================== 3. 留资线索双轨 UI 脱敏、明文详情与只追加跟进闭环 ====================

async function fillInputOrTextareaByTestId(
  page: Page,
  testId: string,
  value: string,
): Promise<void> {
  const host = page.getByTestId(testId);
  await expect(host).toBeVisible({ timeout: 10_000 });
  const tag = await host.evaluate((el) => el.tagName.toLowerCase());
  if (tag === 'input' || tag === 'textarea') {
    await host.fill(value);
    return;
  }
  const inner = host.locator('input, textarea').first();
  await expect(inner).toBeVisible({ timeout: 10_000 });
  await inner.fill(value);
}

async function closeActivePortalDrawer(page: Page, drawerLocator: Locator): Promise<void> {
  const closeBtn = page
    .locator('.el-drawer__close-btn:visible, .at-drawer__close-btn:visible, .ant-drawer-close:visible')
    .last();
  if (await closeBtn.isVisible().catch(() => false)) {
    await closeBtn.click();
  } else {
    await page.keyboard.press('Escape');
  }
  await expect(drawerLocator).toBeHidden({ timeout: 10_000 });
}

/**
 * 在 `70600` 留资线索页完成双轨 UI 闭环验证：
 * 1. 自动兼容 `admin-web` 折叠查询表单（展开后填完整手机号）与 `admin-web-vben` 常展开栏，触发精确筛选；
 * 2. 断言目标线索行可见且列表区仅展示脱敏手机/邮箱（零明文泄漏），且「导出脱敏 Excel」按钮就绪；
 * 3. 打开详情抽屉按 ADR-0007 核验明文手机号与企业邮箱；
 * 4. 录入跟进备注并提交（兼容 `portal-lead-follow-note` 与 `portal-lead-follow-content`），核验只追加时间线实时渲染新记录后关闭抽屉。
 *
 * @param page    Playwright 页面实例
 * @param variant 目标管理端变体
 * @param input   目标线索标识、联系人、原始明文手机/邮箱与待追加跟进备注
 * @return 提交跟进后后端返回的最新线索详情视图
 */
export async function verifyPortalLeadThroughUi(
  page: Page,
  variant: AdminWebVariant,
  input: {
    leadId: string;
    contactName: string;
    rawPhone: string;
    rawEmail: string;
    followNote: string;
  },
): Promise<PortalLeadDetailVO> {
  await openExtPortalLeadsPage(page);

  // 1. 兼容 admin-web AtengQueryForm 默认折叠态：若手机号筛选框被折叠，先点击「展开」按钮
  const phoneInputHost = page.getByTestId('portal-leads-phone-input');
  if (!(await phoneInputHost.isVisible().catch(() => false))) {
    const expandBtn = page
      .getByTestId('ext-portal-leads-page')
      .getByRole('button', { name: /展\s*开/ })
      .first();
    if (await expandBtn.isVisible().catch(() => false)) {
      await expandBtn.click();
    }
  }
  await fillInputOrTextareaByTestId(page, 'portal-leads-phone-input', input.rawPhone);

  // 2. 触发双端精确搜索并等待分页列表刷新
  const searchRespPromise = page.waitForResponse(
    (resp) =>
      resp.url().includes('/admin/ext/portal/leads/page') && resp.request().method() === 'GET',
    { timeout: 20_000 },
  );
  const vbenSearchBtn = page.getByTestId('portal-leads-search-btn');
  if (await vbenSearchBtn.isVisible().catch(() => false)) {
    await vbenSearchBtn.click();
  } else {
    const queryBtn = page
      .getByTestId('ext-portal-leads-page')
      .getByRole('button', { name: /^(查\s*询|搜\s*索)$/ })
      .first();
    await expect(queryBtn).toBeVisible({ timeout: 10_000 });
    await queryBtn.click();
  }
  await searchRespPromise;

  // 3. 核验目标行可见、导出按钮可见，且列表表格区域仅含脱敏星号、绝无明文手机或邮箱
  const detailBtn = page.getByTestId(`portal-lead-detail-${input.leadId}`);
  await expect(detailBtn).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId('portal-leads-export-btn')).toBeVisible();

  // Element Plus 将表头与表体拆分为独立 <table>，优先定位表体节点避免 .first() 误命中纯表头
  const leadsRoot = page.getByTestId('ext-portal-leads-page');
  const elBody = leadsRoot.locator('.el-table__body');
  const antBody = leadsRoot.locator('.ant-table-tbody');
  const tableArea = (await elBody.count()) > 0
    ? elBody.first()
    : (await antBody.count()) > 0
      ? antBody.first()
      : leadsRoot.locator('table').first();
  const tableText = await tableArea.innerText();
  expect(tableText, `${variant} 留资列表应包含目标联系人`).toContain(input.contactName);
  expect(tableText, `${variant} 留资列表应展示脱敏掩码 *`).toContain('*');
  expect(tableText, `${variant} 留资列表严禁透出明文手机号`).not.toContain(input.rawPhone);
  expect(tableText.toLowerCase(), `${variant} 留资列表严禁透出明文邮箱`).not.toContain(
    input.rawEmail.toLowerCase(),
  );

  // 4. 打开详情抽屉核验 ADR-0007 明文联系信息
  const detailRespPromise = page.waitForResponse(
    (resp) =>
      resp.url().includes(`/admin/ext/portal/leads/${input.leadId}`) &&
      resp.request().method() === 'GET',
    { timeout: 20_000 },
  );
  await detailBtn.click();
  await detailRespPromise;

  const drawer = page.getByTestId('portal-lead-detail-drawer');
  await expect(drawer).toBeVisible({ timeout: 10_000 });
  await expect(page.getByTestId('portal-lead-detail-phone')).toHaveText(input.rawPhone, {
    timeout: 10_000,
  });
  await expect(page.getByTestId('portal-lead-detail-email')).toHaveText(input.rawEmail, {
    timeout: 10_000,
  });

  // 5. 录入跟进备注并提交（admin-web 使用 portal-lead-follow-note，vben 使用 portal-lead-follow-content）
  const followNoteTestId =
    variant === 'admin-web-vben' ? 'portal-lead-follow-content' : 'portal-lead-follow-note';
  await fillInputOrTextareaByTestId(page, followNoteTestId, input.followNote);

  const followRespPromise = page.waitForResponse(
    (resp) =>
      resp.url().includes(`/admin/ext/portal/leads/${input.leadId}/follow`) &&
      resp.request().method() === 'POST',
    { timeout: 20_000 },
  );
  await page.getByTestId('portal-lead-follow-submit').click();
  const updatedDetail = await unwrapResultResponse<PortalLeadDetailVO>(
    await followRespPromise,
    `${variant} UI 追加门户留资跟进备注`,
  );

  // 6. 核验只追加不可篡改时间线实时展示本次备注并关闭抽屉
  const timeline = page.getByTestId('portal-lead-timeline');
  await expect(timeline).toBeVisible({ timeout: 10_000 });
  await expect(timeline).toContainText(input.followNote, { timeout: 10_000 });
  await closeActivePortalDrawer(page, drawer);
  return updatedDetail;
}

// ==================== 4. 内容管理双轨 UI 发布与下线联动 ====================

async function ensurePortalEntriesRowVisible(
  page: Page,
  entryId: string,
  tabName?: string,
): Promise<Locator> {
  await openExtPortalEntriesPage(page);
  if (tabName) {
    const tab = page
      .getByTestId('ext-portal-entries-page')
      .getByRole('tab', { name: new RegExp(tabName) })
      .first();
    if (await tab.isVisible().catch(() => false)) {
      const waitTabResp = page.waitForResponse(
        (resp) =>
          resp.url().includes('/admin/ext/portal/entries/page') &&
          resp.request().method() === 'GET',
        { timeout: 15_000 },
      );
      await tab.click();
      await waitTabResp.catch(() => {});
    }
  }
  const editBtn = page.getByTestId(`portal-entry-edit-${entryId}`);
  await expect(editBtn).toBeVisible({ timeout: 20_000 });
  return page.locator('tr', { has: editBtn }).first();
}

/**
 * 在双轨管理端 `70300` 内容管理页点击目标草稿条目的「发布」按钮并等待后端返回 `PUBLISHED`。
 *
 * @param page    Playwright 页面实例
 * @param variant 目标管理端变体
 * @param entryId 目标内容条目主键
 * @param tabName 可选切换的内容类型 Tab 文本（默认打开即为 `PRODUCT`）
 * @return 发布后的最新内容详情
 */
export async function publishPortalEntryThroughUi(
  page: Page,
  variant: AdminWebVariant,
  entryId: string,
  tabName?: string,
): Promise<PortalEntryAdminVO> {
  const row = await ensurePortalEntriesRowVisible(page, entryId, tabName);
  const directBtn = page.getByTestId(`portal-entry-publish-${entryId}`);
  const publishBtn = (await directBtn.isVisible().catch(() => false))
    ? directBtn
    : row.getByRole('button', { name: '发布', exact: true }).first();
  await expect(publishBtn).toBeVisible({ timeout: 15_000 });

  const publishRespPromise = page.waitForResponse(
    (resp) =>
      resp.url().includes(`/admin/ext/portal/entries/${entryId}/publish`) &&
      resp.request().method() === 'PUT',
    { timeout: 20_000 },
  );
  await publishBtn.click();
  const updated = await unwrapResultResponse<PortalEntryAdminVO>(
    await publishRespPromise,
    `${variant} UI 立即发布门户内容`,
  );
  expect(updated.status).toBe('PUBLISHED');
  return updated;
}

/**
 * 在双轨管理端 `70300` 内容管理页点击目标已发布条目的「下线」按钮并等待后端返回 `OFFLINE`。
 *
 * @param page    Playwright 页面实例
 * @param variant 目标管理端变体
 * @param entryId 目标内容条目主键
 * @param tabName 可选切换的内容类型 Tab 文本（默认打开即为 `PRODUCT`）
 * @return 下线后的最新内容详情
 */
export async function offlinePortalEntryThroughUi(
  page: Page,
  variant: AdminWebVariant,
  entryId: string,
  tabName?: string,
): Promise<PortalEntryAdminVO> {
  const row = await ensurePortalEntriesRowVisible(page, entryId, tabName);
  const offlineBtn = row.getByRole('button', { name: '下线', exact: true }).first();
  await expect(offlineBtn).toBeVisible({ timeout: 15_000 });

  const offlineRespPromise = page.waitForResponse(
    (resp) =>
      resp.url().includes(`/admin/ext/portal/entries/${entryId}/offline`) &&
      resp.request().method() === 'PUT',
    { timeout: 20_000 },
  );
  await offlineBtn.click();
  const updated = await unwrapResultResponse<PortalEntryAdminVO>(
    await offlineRespPromise,
    `${variant} UI 下线门户内容`,
  );
  expect(updated.status).toBe('OFFLINE');
  return updated;
}
