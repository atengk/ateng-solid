import { expect, type Locator, type Page } from '@playwright/test';
import type {
  AdminLoginResponse,
  AdminProfileResponse,
  PageResult,
  RouteMenuResponse,
} from '../clients/api-client';
import type { OperLogItem } from '../clients/dict-config-audit-api-client';
import type {
  AuditDiffDetailVO,
  AuditDiffSummaryVO,
  AuditDiffTraceListVO,
} from '../core/ext-audit-diff-rules';
import {
  assertAuditDiffAbsentInProfileAndRoutes,
  assertAuditDiffEnabledInProfileAndRoutes,
} from '../core/ext-audit-diff-rules';
import {
  type AdminWebVariant,
  assertLoginExtOffUiClean,
  fillTestIdInput,
  navigateMenuOrUrl,
  waitForLoginConfigResponse,
} from './admin-actions';
import { filterByTestIdInput, visibleByTestId } from './dict-config-audit-actions';
import { navigateAndLoadGet, unwrapResultResponse } from './org-ui-shared';

/**
 * `ext-audit-diff` 双轨管理端（`admin-web` 与 `admin-web-vben`）浏览器交互动作器：
 * 封装扩展菜单/套餐门禁登录校验、`ext=off`/未授权态操作日志抽屉零请求零渲染防线、
 * `/system/oper-log` 第 6 核心壳位 `'oper-log-detail'` 内嵌对比渲染，以及 `/ext/audit-diff` ⇄ `/system/oper-log` 双向追踪号联动闭环。
 *
 * @author Ateng
 * @since 2026-12-15
 */

export interface AuditDiffLoginUiResult {
  auth: AdminLoginResponse;
  profile: AdminProfileResponse;
  routes: RouteMenuResponse[];
}

const FORBIDDEN_READONLY_BTN_PATTERN = /^(新增|创建|编辑|修改|删除|清空|批量删除|导出)/;

async function closeDrawerByContent(page: Page, contentTestId: string): Promise<void> {
  const content = page.getByTestId(contentTestId).last();
  if (!(await content.isVisible().catch(() => false))) {
    return;
  }
  const drawerRoot = content
    .locator(
      'xpath=ancestor::*[contains(concat(" ", normalize-space(@class), " "), " el-drawer ") or contains(concat(" ", normalize-space(@class), " "), " ant-drawer-content ") or @role="dialog"][1]',
    )
    .last();
  const iconClose = drawerRoot
    .locator('.el-drawer__close-btn, .ant-drawer-close, button[aria-label="Close"]')
    .first();
  const vbenHeaderClose = drawerRoot
    .locator(':scope > div')
    .first()
    .locator('button')
    .filter({ hasNotText: /\S/ })
    .last();
  const closeBtn = drawerRoot
    .locator('button')
    .filter({ hasText: /^\s*(?:关\s*闭|Close)\s*$/i })
    .first();
  if (await iconClose.isVisible().catch(() => false)) {
    await iconClose.click();
  } else if (await vbenHeaderClose.isVisible().catch(() => false)) {
    await vbenHeaderClose.click();
  } else if (await closeBtn.isVisible().catch(() => false)) {
    await closeBtn.click();
  } else {
    await page.keyboard.press('Escape');
  }
  await expect(content).not.toBeVisible({ timeout: 10_000 });
}

async function assertContainerStrictlyReadOnly(
  container: Locator,
  pageName: string,
): Promise<void> {
  const buttons = container.locator('button:visible');
  const count = await buttons.count();
  for (let i = 0; i < count; i += 1) {
    const label = ((await buttons.nth(i).textContent()) ?? '').replace(/\s+/g, '');
    expect(
      FORBIDDEN_READONLY_BTN_PATTERN.test(label),
      `${pageName} 严禁出现写/导出/清空按钮，实际发现 "${label}"`,
    ).toBe(false);
  }
}

/**
 * 通过管理台 UI 完成登录，并依据 `expectEnabled` 验证 `audit-diff` 扩展激活标记、动态路由与菜单显隐。
 */
export async function loginForAuditDiffThroughUi(
  page: Page,
  variant: AdminWebVariant,
  creds: { tenantCode?: string; username: string; password: string },
  options: { expectEnabled: boolean; expectPermission?: boolean },
): Promise<AuditDiffLoginUiResult> {
  if (page.url() && page.url() !== 'about:blank') {
    await page.evaluate(() => {
      localStorage.clear();
      sessionStorage.clear();
    });
  }
  const loginConfig = await waitForLoginConfigResponse(page, () => page.goto('/login'));
  if (loginConfig.captchaEnabled) {
    throw new Error('ext-audit-diff E2E 用例需在 SOLID_AUTH_CAPTCHA_ENABLED=false 下执行');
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

  const auth = await unwrapResultResponse<AdminLoginResponse>(
    await loginRespPromise,
    `${variant} 登录`,
  );
  const profile = await unwrapResultResponse<AdminProfileResponse>(
    await infoRespPromise,
    `${variant} 拉取用户信息`,
  );
  const routes = await unwrapResultResponse<RouteMenuResponse[]>(
    await routesRespPromise,
    `${variant} 拉取动态路由`,
  );

  if (options.expectEnabled) {
    assertAuditDiffEnabledInProfileAndRoutes(profile, routes, `${variant} 登录`, {
      expectPermission: options.expectPermission,
    });
  } else {
    assertAuditDiffAbsentInProfileAndRoutes(profile, routes, `${variant} 未授权或停用租户`);
  }

  await expect(page).toHaveURL(/\/dashboard/, { timeout: 15_000 });
  await expect(page.getByTestId('dashboard-page')).toBeVisible({ timeout: 10_000 });

  return { auth, profile, routes };
}

/**
 * 在纯内核 `ext=off` 或未授权套餐场景下进入 `/system/oper-log` 打开详情抽屉，
 * 断言 `'oper-log-detail'` 插槽零渲染且浏览器对 `/admin/ext/audit-diff/**` 零发起请求。
 */
export async function verifyOperLogDrawerZeroAuditDiffRequests(
  page: Page,
  _variant: AdminWebVariant,
  options: { operatorUsername?: string } = {},
): Promise<void> {
  const capturedAuditDiffUrls: string[] = [];
  const listener = (req: { url: () => string }): void => {
    const url = req.url();
    if (url.includes('/admin/ext/audit-diff')) {
      capturedAuditDiffUrls.push(url);
    }
  };
  page.on('request', listener);
  try {
    const pageData = await navigateAndLoadGet<PageResult<OperLogItem>>(
      page,
      '操作日志',
      '/system/oper-log',
      'sys-oper-log-page',
      '/admin/system/log/oper/page',
    );
    const records = options.operatorUsername
      ? (
          await filterByTestIdInput<PageResult<OperLogItem>>(
            page,
            'oper-log-query-user',
            options.operatorUsername,
            '/admin/system/log/oper/page',
          )
        ).records
      : pageData.records;
    const targetRow = (records ?? [])[0];
    expect(targetRow, '操作日志列表应至少存在 1 条可打开详情的日志记录').toBeDefined();

    const detailRespPromise = page.waitForResponse(
      (resp) =>
        resp.url().includes(`/admin/system/log/oper/${targetRow!.id}`) &&
        resp.request().method() === 'GET',
    );
    await visibleByTestId(page, `oper-log-detail-btn-${targetRow!.id}`).click();
    await unwrapResultResponse<OperLogItem>(await detailRespPromise, '加载操作日志详情');

    const detailBody = page.getByTestId('oper-log-detail-body').last();
    await expect(detailBody).toBeVisible({ timeout: 10_000 });
    await page.waitForTimeout(300);
    await expect(page.getByTestId('audit-diff-oper-log-panel')).toHaveCount(0);
    expect(
      capturedAuditDiffUrls,
      `未启用或无审计权限时打开操作日志抽屉严禁请求 /admin/ext/audit-diff/**，实际捕获: ${capturedAuditDiffUrls.join(', ')}`,
    ).toEqual([]);

    await closeDrawerByContent(page, 'oper-log-detail-body');
  } finally {
    page.off('request', listener);
  }
}

/**
 * 验证从 `/system/oper-log` 第 6 壳位 `'oper-log-detail'` 内嵌面板到 `/ext/audit-diff?traceId=` 详情抽屉，
 * 再一键回跳 `/system/oper-log?traceId=` 的完整双向溯源闭环。
 */
export async function verifyOperLogSlotAndBidirectionalTraceJumpThroughUi(
  page: Page,
  variant: AdminWebVariant,
  options: {
    traceId: string;
    expectedTextInPanel: string;
    expectedDiffId: string;
    forbiddenPlaintexts?: string[];
  },
): Promise<void> {
  // 1. 进入 /system/oper-log 并按 traceId 精确筛选目标操作日志
  await navigateAndLoadGet<PageResult<OperLogItem>>(
    page,
    '操作日志',
    '/system/oper-log',
    'sys-oper-log-page',
    '/admin/system/log/oper/page',
  );
  const filteredOper = await filterByTestIdInput<PageResult<OperLogItem>>(
    page,
    'oper-log-query-trace',
    options.traceId,
    '/admin/system/log/oper/page',
  );
  const targetOperRow = (filteredOper.records ?? []).find(
    (item) => item.traceId === options.traceId,
  );
  expect(targetOperRow, `${variant} 操作日志应命中 traceId=${options.traceId}`).toBeDefined();

  // 2. 打开操作日志详情抽屉，核验第 6 壳位 'oper-log-detail' 发起 /by-trace 并渲染默认展开首条卡片
  const operDetailPromise = page.waitForResponse(
    (resp) =>
      resp.url().includes(`/admin/system/log/oper/${targetOperRow!.id}`) &&
      resp.request().method() === 'GET',
  );
  const byTracePromise = page.waitForResponse(
    (resp) =>
      resp.url().includes('/admin/ext/audit-diff/by-trace') && resp.request().method() === 'GET',
  );
  await visibleByTestId(page, `oper-log-detail-btn-${targetOperRow!.id}`).click();
  await unwrapResultResponse<OperLogItem>(await operDetailPromise, `${variant} 加载操作日志详情`);
  const traceList = await unwrapResultResponse<AuditDiffTraceListVO>(
    await byTracePromise,
    `${variant} 抽屉内嵌加载 by-trace 变更明细`,
  );
  expect(traceList.records.length, `${variant} 操作日志抽屉内嵌应返回至少 1 条变更明细`).toBeGreaterThanOrEqual(
    1,
  );

  const detailBody = page.getByTestId('oper-log-detail-body').last();
  await expect(detailBody).toBeVisible({ timeout: 10_000 });
  const slotHost = page.getByTestId('extension-slot-oper-log-detail').last();
  await expect(slotHost).toBeVisible({ timeout: 10_000 });
  const panel = page.getByTestId('audit-diff-oper-log-panel').last();
  await expect(panel).toBeVisible({ timeout: 10_000 });
  await expect(panel.getByTestId('audit-diff-oper-log-item-0')).toBeVisible({ timeout: 10_000 });
  await expect(panel).toContainText(options.expectedTextInPanel, { timeout: 10_000 });
  await expect(panel.getByTestId('field-diff-table').first()).toBeVisible({ timeout: 10_000 });

  await closeDrawerByContent(page, 'oper-log-detail-body');

  // 3. 携带 ?traceId= 直达 /ext/audit-diff，验证自动检索、严格只读界面与详情抽屉字段比对渲染
  const encodedTrace = encodeURIComponent(options.traceId);
  const auditPageInitPromise = page.waitForResponse(
    (resp) =>
      resp.url().includes('/admin/ext/audit-diff/page') &&
      resp.request().method() === 'GET' &&
      decodeURIComponent(resp.url()).includes(options.traceId),
  );
  await page.goto(`/ext/audit-diff?traceId=${encodedTrace}`);
  const initPage = await unwrapResultResponse<PageResult<AuditDiffSummaryVO>>(
    await auditPageInitPromise,
    `${variant} /ext/audit-diff?traceId= 初始检索`,
  );
  expect(
    initPage.records.some((row) => row.id === options.expectedDiffId),
    `${variant} /ext/audit-diff?traceId= 列表应自动命中记录 ${options.expectedDiffId}`,
  ).toBe(true);

  const auditPageRoot = page.getByTestId('ext-audit-diff-page').first();
  await expect(auditPageRoot).toBeVisible({ timeout: 15_000 });
  await assertContainerStrictlyReadOnly(auditPageRoot, `${variant} 数据变更审计页`);

  const detailRespPromise = page.waitForResponse(
    (resp) =>
      resp.url().includes(`/admin/ext/audit-diff/${options.expectedDiffId}`) &&
      resp.request().method() === 'GET',
  );
  await visibleByTestId(page, `audit-diff-detail-btn-${options.expectedDiffId}`).click();
  const detailVo = await unwrapResultResponse<AuditDiffDetailVO>(
    await detailRespPromise,
    `${variant} 打开数据变更审计详情抽屉`,
  );
  expect(detailVo.traceId).toBe(options.traceId);

  const auditDrawer = page.getByTestId('audit-diff-detail-drawer').last();
  await expect(auditDrawer).toBeVisible({ timeout: 10_000 });
  await expect(auditDrawer).toContainText(options.expectedTextInPanel, { timeout: 10_000 });
  await expect(auditDrawer.getByTestId('field-diff-table').first()).toBeVisible({
    timeout: 10_000,
  });

  const drawerText = (await auditDrawer.textContent()) ?? '';
  for (const forbidden of options.forbiddenPlaintexts ?? []) {
    if (forbidden) {
      expect(
        drawerText.includes(forbidden),
        `${variant} 审计详情抽屉 UI 严禁露出明文机密 "${forbidden}"`,
      ).toBe(false);
    }
  }

  // 4. 点击「查看关联操作日志」，验证回跳 /system/oper-log?traceId= 并自动按相同 traceId 刷新列表
  const jumpBtn = auditDrawer.getByTestId('audit-diff-jump-oper-log').first();
  await expect(jumpBtn).toBeVisible({ timeout: 10_000 });

  const operJumpRespPromise = page.waitForResponse(
    (resp) =>
      resp.url().includes('/admin/system/log/oper/page') &&
      resp.request().method() === 'GET' &&
      decodeURIComponent(resp.url()).includes(options.traceId),
  );
  await Promise.all([
    page.waitForURL(
      (url) =>
        url.pathname.endsWith('/system/oper-log') &&
        url.searchParams.get('traceId') === options.traceId,
      { timeout: 15_000 },
    ),
    jumpBtn.click(),
  ]);
  const jumpedOperPage = await unwrapResultResponse<PageResult<OperLogItem>>(
    await operJumpRespPromise,
    `${variant} 双向跳转回 /system/oper-log?traceId=`,
  );
  expect(
    jumpedOperPage.records.some((row) => row.traceId === options.traceId),
    `${variant} 回跳操作日志页应自动检索到 traceId=${options.traceId}`,
  ).toBe(true);
  await expect(page.getByTestId('sys-oper-log-page').first()).toBeVisible({ timeout: 10_000 });
}

/**
 * 直接导航 `/ext/audit-diff` 按追踪号筛选并打开详情抽屉，核验安全占位文本且零明文泄露。
 */
export async function verifyAuditDiffFilterAndDetailThroughUi(
  page: Page,
  variant: AdminWebVariant,
  options: {
    traceId: string;
    diffId: string;
    expectedVisibleTexts: string[];
    forbiddenPlaintexts: string[];
  },
): Promise<void> {
  const alreadyOnAuditDiff =
    page.url().startsWith('http') && new URL(page.url()).pathname === '/ext/audit-diff';
  if (!alreadyOnAuditDiff) {
    await navigateAndLoadGet<PageResult<AuditDiffSummaryVO>>(
      page,
      '数据变更审计',
      '/ext/audit-diff',
      'ext-audit-diff-page',
      '/admin/ext/audit-diff/page',
    );
  } else {
    await expect(page.getByTestId('ext-audit-diff-page').first()).toBeVisible({ timeout: 15_000 });
  }

  const filtered = await filterByTestIdInput<PageResult<AuditDiffSummaryVO>>(
    page,
    'audit-diff-query-trace',
    options.traceId,
    '/admin/ext/audit-diff/page',
  );
  expect(
    filtered.records.some((row) => row.id === options.diffId),
    `${variant} /ext/audit-diff 按 TraceId 筛选应命中 ${options.diffId}`,
  ).toBe(true);

  const detailRespPromise = page.waitForResponse(
    (resp) =>
      resp.url().includes(`/admin/ext/audit-diff/${options.diffId}`) &&
      resp.request().method() === 'GET',
  );
  await visibleByTestId(page, `audit-diff-detail-btn-${options.diffId}`).click();
  await unwrapResultResponse<AuditDiffDetailVO>(
    await detailRespPromise,
    `${variant} 加载筛选后的审计详情`,
  );

  const drawer = page.getByTestId('audit-diff-detail-drawer').last();
  await expect(drawer).toBeVisible({ timeout: 10_000 });
  for (const text of options.expectedVisibleTexts) {
    await expect(drawer).toContainText(text, { timeout: 10_000 });
  }
  const fullText = (await drawer.textContent()) ?? '';
  for (const forbidden of options.forbiddenPlaintexts) {
    if (forbidden) {
      expect(
        fullText.includes(forbidden),
        `${variant} 详情抽屉严禁露出明文机密 "${forbidden}"`,
      ).toBe(false);
    }
  }

  await closeDrawerByContent(page, 'audit-diff-detail-drawer');
}
