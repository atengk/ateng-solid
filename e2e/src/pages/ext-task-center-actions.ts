import { expect, type Locator, type Page, type Response } from '@playwright/test';
import type {
  AdminLoginResponse,
  AdminProfileResponse,
  PageResult,
  RouteMenuResponse,
} from '../clients/api-client';
import type { TaskCreateVO } from '../clients/ext-task-center-api-client';
import {
  assertTaskCenterAbsentInProfileAndRoutes,
  assertTaskCenterEnabledInProfileAndRoutes,
} from '../core/ext-task-center-rules';
import {
  assertLoginExtOffUiClean,
  fillTestIdInput,
  navigateMenuOrUrl,
  waitForLoginConfigResponse,
  type AdminWebVariant,
} from './admin-actions';
import { unwrapResultResponse } from './org-ui-shared';

/**
 * `ext-task-center` 异步任务中心双轨管理端（`admin-web` 与 `admin-web-vben`）浏览器交互动作器：
 * 封装登录能力门禁校验、用户管理双模式异步导入/异步导出提交、顶栏轻量任务抽屉跟踪、
 * `/ext/task-center`「我的任务」/「全租户任务」双视角操作与切观察租户抽屉状态瞬清验收。
 *
 * @author Ateng
 * @since 2026-12-15
 */

export interface TaskCenterLoginUiResult {
  auth: AdminLoginResponse;
  profile: AdminProfileResponse;
  routes: RouteMenuResponse[];
}

const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

function visibleTestId(page: Page, testId: string): Locator {
  return page.getByTestId(testId).locator('visible=true').first();
}

async function closeDrawerIfOpen(page: Page, contentTestId: string): Promise<void> {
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

async function refreshTaskDrawer(page: Page): Promise<void> {
  const drawerContent = page.getByTestId('task-center-drawer').last();
  await expect(drawerContent).toBeVisible({ timeout: 10_000 });
  const testIdBtn = page.getByTestId('task-center-drawer-refresh-btn').last();
  if (await testIdBtn.isVisible().catch(() => false)) {
    await testIdBtn.click();
    return;
  }
  const drawerRoot = drawerContent
    .locator(
      'xpath=ancestor::*[contains(concat(" ", normalize-space(@class), " "), " el-drawer ") or contains(concat(" ", normalize-space(@class), " "), " ant-drawer-content ") or @role="dialog"][1]',
    )
    .last();
  const refreshBtn = drawerRoot.locator('button').filter({ hasText: /刷\s*新/ }).first();
  await expect(refreshBtn).toBeVisible({ timeout: 10_000 });
  await refreshBtn.click();
}

async function refreshTableToolbar(page: Page, tableTestId: string): Promise<void> {
  const tableHost = page.getByTestId(tableTestId).first();
  await expect(tableHost).toBeVisible({ timeout: 10_000 });
  const tabPanel = tableHost.locator('xpath=ancestor::*[@role="tabpanel"][1]').first();
  const candidates = [
    tableHost.getByRole('button', { name: /刷\s*新/ }).first(),
    tableHost
      .locator('.vxe-tools--wrapper button[title*="刷新"], button[aria-label*="刷新"], button[title*="刷新"]')
      .first(),
    tableHost.getByRole('button', { name: /^\s*(?:搜\s*索|查\s*询)\s*$/ }).first(),
    tabPanel.getByRole('button', { name: /^\s*(?:刷\s*新|搜\s*索|查\s*询)\s*$/ }).first(),
  ];
  for (const trigger of candidates) {
    if (await trigger.isVisible().catch(() => false)) {
      await trigger.click();
      return;
    }
  }
  throw new Error(`未在表格容器 [${tableTestId}] 内找到可见的刷新或搜索触发按钮`);
}

/**
 * 通过管理台 UI 完成登录，并依据 `expectEnabled` 断言 `task-center` 扩展能力标记、路由与顶栏抽屉显隐。
 */
export async function loginForTaskCenterThroughUi(
  page: Page,
  variant: AdminWebVariant,
  creds: { tenantCode?: string; username: string; password: string },
  options: { expectEnabled: boolean },
): Promise<TaskCenterLoginUiResult> {
  if (page.url() && page.url() !== 'about:blank') {
    await page.evaluate(() => {
      localStorage.clear();
      sessionStorage.clear();
    });
  }
  const loginConfig = await waitForLoginConfigResponse(page, () => page.goto('/login'));
  if (loginConfig.captchaEnabled) {
    throw new Error('ext-task-center E2E 用例需在 SOLID_AUTH_CAPTCHA_ENABLED=false 下执行');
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
    assertTaskCenterEnabledInProfileAndRoutes(profile, routes, `${variant} 登录`);
  } else {
    assertTaskCenterAbsentInProfileAndRoutes(profile, routes, `${variant} 未授权租户`);
  }

  await expect(page).toHaveURL(/\/dashboard/, { timeout: 15_000 });
  await expect(page.getByTestId('dashboard-page')).toBeVisible({ timeout: 10_000 });

  const headerTrigger = page.getByTestId('task-center-header-trigger');
  if (options.expectEnabled) {
    await expect(headerTrigger).toBeVisible({ timeout: 10_000 });
  } else {
    await expect(headerTrigger).toHaveCount(0);
  }

  return { auth, profile, routes };
}

/**
 * 导航至 `/system/user` 并触发「后台异步导出全部」动作，校验非误导性成功提示并返回创建的 `taskId`。
 */
export async function triggerAsyncUserExportThroughUi(
  page: Page,
  variant: AdminWebVariant,
): Promise<string> {
  const userPagePromise = page.waitForResponse(
    (resp) => resp.url().includes('/admin/system/user/page') && resp.request().method() === 'GET',
  );
  await navigateMenuOrUrl(page, '用户管理', '/system/user');
  expect((await userPagePromise).status()).toBe(200);
  await expect(page.getByTestId('sys-user-page')).toBeVisible({ timeout: 10_000 });

  const exportBtn = visibleTestId(page, 'user-export-btn');
  await expect(exportBtn).toBeVisible({ timeout: 10_000 });
  await exportBtn.click();

  const asyncAllItem = page.getByTestId('user-export-async-all').locator('visible=true').last();
  await expect(asyncAllItem).toBeVisible({ timeout: 10_000 });

  const createRespPromise = page.waitForResponse(
    (resp) => resp.url().endsWith('/admin/ext/task-center/my/tasks') && resp.request().method() === 'POST',
  );
  await asyncAllItem.click();

  const createVo = await unwrapResultResponse<TaskCreateVO>(
    await createRespPromise,
    `${variant} 触发用户异步导出`,
  );
  expect(createVo.taskId, `${variant} 异步导出应返回有效 taskId`).toBeTruthy();

  await expect(
    page
      .locator('.el-message--success, .ant-message-success')
      .filter({ hasText: /^导出(?:数据)?成功$/ }),
  ).toHaveCount(0);

  return createVo.taskId;
}

/**
 * 打开或复用顶栏异步任务抽屉，轮询目标任务到达终态（支持 `SUCCESS` / `PARTIAL_SUCCESS`），并核验列表展示卡片就绪。
 */
export async function waitForTaskTerminalInHeaderDrawerThroughUi(
  page: Page,
  taskId: string,
  expectedTerminalLabelPattern: RegExp,
  timeoutMs = 60_000,
): Promise<void> {
  const drawer = page.getByTestId('task-center-drawer').last();
  if (!(await drawer.isVisible().catch(() => false))) {
    const trigger = page.getByTestId('task-center-header-trigger').first();
    await expect(trigger).toBeVisible({ timeout: 10_000 });
    await trigger.click();
    await expect(drawer).toBeVisible({ timeout: 10_000 });
  }

  const deadline = Date.now() + timeoutMs;
  while (Date.now() <= deadline) {
    const card = page.getByTestId(`task-center-drawer-item-${taskId}`).last();
    if (await card.isVisible().catch(() => false)) {
      const text = (await card.innerText().catch(() => '')) || '';
      if (expectedTerminalLabelPattern.test(text)) {
        return;
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 800));
    await refreshTaskDrawer(page);
  }
  throw new Error(`顶栏任务抽屉轮询终态超时 (${timeoutMs}ms): taskId=${taskId}`);
}

/**
 * 在 `/system/user` 弹窗切换至「大批量异步导入」模式，上传 `.xlsx` 触发真实三模上传并创建异步导入任务。
 */
export async function triggerAsyncUserImportThroughUi(
  page: Page,
  variant: AdminWebVariant,
  file: { name: string; buffer: Buffer },
): Promise<string> {
  if (!page.url().includes('/system/user')) {
    const userPagePromise = page.waitForResponse(
      (resp) => resp.url().includes('/admin/system/user/page') && resp.request().method() === 'GET',
    );
    await navigateMenuOrUrl(page, '用户管理', '/system/user');
    expect((await userPagePromise).status()).toBe(200);
  }

  // 先关闭可能打开的顶栏任务抽屉以免遮挡弹窗点击
  await closeDrawerIfOpen(page, 'task-center-drawer');

  const importBtn = visibleTestId(page, 'user-import-btn');
  await expect(importBtn).toBeVisible({ timeout: 10_000 });
  await importBtn.click();

  await expect(page.getByTestId('user-import-mode-switch')).toBeVisible({ timeout: 10_000 });
  await page.getByTestId('user-import-mode-async').click();

  const fileInputSelector =
    variant === 'admin-web-vben'
      ? '[data-testid="excel-import-upload"] input[type="file"]'
      : '[data-testid="user-import-upload"] input[type="file"]';
  const fileInput = page.locator(fileInputSelector).first();
  await expect(fileInput).toBeAttached({ timeout: 10_000 });

  const initRespPromise = page.waitForResponse(
    (resp) =>
      resp.url().includes('/admin/ext/task-center/my/upload/init') &&
      resp.request().method() === 'POST',
  );
  const createRespPromise = page.waitForResponse(
    (resp) =>
      resp.url().endsWith('/admin/ext/task-center/my/tasks') && resp.request().method() === 'POST',
  );

  await fileInput.setInputFiles({
    name: file.name,
    mimeType: XLSX_MIME,
    buffer: file.buffer,
  });

  await unwrapResultResponse<unknown>(await initRespPromise, `${variant} 初始化异步导入上传`);
  const createVo = await unwrapResultResponse<TaskCreateVO>(
    await createRespPromise,
    `${variant} 创建异步导入任务`,
  );
  expect(createVo.taskId, `${variant} 异步导入应返回有效 taskId`).toBeTruthy();

  await expect(page.getByTestId('user-import-mode-switch')).not.toBeVisible({ timeout: 15_000 });
  return createVo.taskId;
}

/**
 * 通过顶栏任务抽屉右下角按钮进入 `/ext/task-center` 控制台并等待「我的任务」表格就绪。
 */
export async function openTaskCenterConsoleFromDrawerThroughUi(
  page: Page,
  variant: AdminWebVariant,
): Promise<void> {
  const drawer = page.getByTestId('task-center-drawer').last();
  if (!(await drawer.isVisible().catch(() => false))) {
    await page.getByTestId('task-center-header-trigger').first().click();
    await expect(drawer).toBeVisible({ timeout: 10_000 });
  }

  const pageListPromise = page.waitForResponse(
    (resp) =>
      resp.url().includes('/admin/ext/task-center/my/tasks/page') &&
      resp.request().method() === 'GET',
  );
  const enterBtn = page.getByTestId('task-center-drawer-enter-btn').last();
  await expect(enterBtn).toBeVisible({ timeout: 10_000 });
  await enterBtn.click();

  await unwrapResultResponse<PageResult<unknown>>(
    await pageListPromise,
    `${variant} 进入任务中心加载我的任务`,
  );
  await expect(page).toHaveURL(/\/ext\/task-center/, { timeout: 15_000 });
  await expect(page.getByTestId('task-center-page')).toBeVisible({ timeout: 10_000 });
  await expect(page.getByTestId('task-center-my-table')).toBeVisible({ timeout: 10_000 });
}

/**
 * 在「我的任务」Tab 查看指定部分成功导入任务详情并打开 `AtengExcelFeedback` / `ExcelFeedbackModal` 纠错明细弹窗。
 */
export async function inspectImportDetailAndFeedbackThroughUi(
  page: Page,
  variant: AdminWebVariant,
  taskId: string,
): Promise<void> {
  const detailBtn = visibleTestId(page, `task-center-detail-btn-${taskId}`);
  if (!(await detailBtn.isVisible().catch(() => false))) {
    const pagePromise = page.waitForResponse(
      (resp) =>
        resp.url().includes('/admin/ext/task-center/my/tasks/page') &&
        resp.request().method() === 'GET',
    );
    await refreshTableToolbar(page, 'task-center-my-table');
    await unwrapResultResponse<PageResult<unknown>>(await pagePromise, `${variant} 刷新我的任务`);
  }
  await expect(detailBtn).toBeVisible({ timeout: 10_000 });

  const detailPromise = page.waitForResponse(
    (resp) =>
      resp.url().includes(`/admin/ext/task-center/my/tasks/${taskId}`) &&
      resp.request().method() === 'GET',
  );
  await detailBtn.click();
  await unwrapResultResponse<unknown>(await detailPromise, `${variant} 打开导入任务详情`);

  const detailDrawer = page.getByTestId('task-center-detail-drawer').last();
  await expect(detailDrawer).toBeVisible({ timeout: 10_000 });

  const feedbackBtn = page.getByTestId('task-center-detail-feedback-btn').last();
  await expect(feedbackBtn).toBeVisible({ timeout: 10_000 });
  await feedbackBtn.click();

  const feedbackModal = page.getByTestId('task-center-feedback-modal').last();
  await expect(feedbackModal).toBeVisible({ timeout: 10_000 });
  if (variant === 'admin-web-vben') {
    await expect(page.getByTestId('excel-feedback-download-btn').last()).toBeVisible({
      timeout: 10_000,
    });
  } else {
    await expect(
      feedbackModal.locator('button').filter({ hasText: '下载纠错清单 Excel' }).first(),
    ).toBeVisible({ timeout: 10_000 });
  }

  // 关闭纠错弹窗与任务详情抽屉，保持工作台干净收口
  await page.keyboard.press('Escape');
  await feedbackModal.waitFor({ state: 'hidden', timeout: 1500 }).catch(() => undefined);
  if (await feedbackModal.isVisible().catch(() => false)) {
    const modalRoot = feedbackModal
      .locator(
        'xpath=ancestor::*[contains(concat(" ", normalize-space(@class), " "), " el-dialog ") or contains(concat(" ", normalize-space(@class), " "), " ant-modal-content ") or @role="dialog"][1]',
      )
      .last();
    const closeBtn = modalRoot
      .locator('button')
      .filter({ hasText: /^\s*(?:关\s*闭|Close)\s*$/i })
      .first();
    if (await closeBtn.isVisible().catch(() => false)) {
      await closeBtn.click({ timeout: 5000 }).catch(() => undefined);
    } else {
      await modalRoot
        .locator('.el-dialog__headerbtn, .ant-modal-close, button[aria-label="Close"]')
        .first()
        .click({ timeout: 5000 })
        .catch(() => undefined);
    }
  }
  await expect(feedbackModal).not.toBeVisible({ timeout: 10_000 });

  await closeDrawerIfOpen(page, 'task-center-detail-drawer');
}

/**
 * 在「我的任务」Tab 对指定可重跑只读任务触发 UI 不可变重跑并返回新任务 `taskId`。
 */
export async function triggerRerunInMyTabThroughUi(
  page: Page,
  variant: AdminWebVariant,
  sourceTaskId: string,
): Promise<string> {
  const rerunBtn = visibleTestId(page, `task-center-rerun-btn-${sourceTaskId}`);
  if (!(await rerunBtn.isVisible().catch(() => false))) {
    await refreshTableToolbar(page, 'task-center-my-table');
  }
  await expect(rerunBtn).toBeVisible({ timeout: 10_000 });
  await rerunBtn.click();

  const confirmSelector =
    variant === 'admin-web-vben' ? '.ant-modal-confirm button' : '.el-message-box__btns button';
  const confirmBtn = page.locator(confirmSelector).filter({ hasText: /确认重跑/ }).last();
  await expect(confirmBtn).toBeVisible({ timeout: 10_000 });

  const rerunRespPromise = page.waitForResponse(
    (resp) =>
      resp.url().includes(`/admin/ext/task-center/my/tasks/${sourceTaskId}/rerun`) &&
      resp.request().method() === 'POST',
  );
  await confirmBtn.click();

  const created = await unwrapResultResponse<TaskCreateVO>(
    await rerunRespPromise,
    `${variant} 触发不可变重跑`,
  );
  expect(created.taskId, '重跑任务必须返回新 taskId').toBeTruthy();
  expect(created.taskId).not.toBe(sourceTaskId);
  return created.taskId;
}

/**
 * 切换至「全租户任务」只读治理 Tab，验证列表与详情抽屉均零下载/零重跑入口；并可选执行带原因强制取消（异步注入刚提交长耗时任务）。
 */
export async function verifyManageTabReadOnlyAndForceCancelThroughUi(
  page: Page,
  variant: AdminWebVariant,
  options: {
    inspectTaskId: string;
    submitPendingTaskForCancel?: () => Promise<string>;
    cancelReason?: string;
  },
): Promise<string | null> {
  const manageTab = page.getByTestId('task-center-tab-manage').first();
  await expect(manageTab).toBeVisible({ timeout: 10_000 });

  const managePagePromise = page.waitForResponse(
    (resp) =>
      resp.url().includes('/admin/ext/task-center/manage/tasks/page') &&
      resp.request().method() === 'GET',
  );
  await manageTab.click();
  await unwrapResultResponse<PageResult<unknown>>(
    await managePagePromise,
    `${variant} 加载全租户任务治理列表`,
  );

  const manageTable = page.getByTestId('task-center-manage-table').first();
  await expect(manageTable).toBeVisible({ timeout: 10_000 });

  // 1. 强校验治理 Tab 列表物理零下载与零重跑按钮
  await expect(manageTable.locator('[data-testid^="task-center-download-btn-"]')).toHaveCount(0);
  await expect(manageTable.locator('[data-testid^="task-center-rerun-btn-"]')).toHaveCount(0);

  // 2. 查看他人任务脱敏详情抽屉，核验零下载与零重跑按钮
  const detailBtn = visibleTestId(page, `task-center-detail-btn-${options.inspectTaskId}`);
  await expect(detailBtn).toBeVisible({ timeout: 10_000 });
  const manageDetailPromise = page.waitForResponse(
    (resp) =>
      resp.url().includes(`/admin/ext/task-center/manage/tasks/${options.inspectTaskId}`) &&
      resp.request().method() === 'GET',
  );
  await detailBtn.click();
  await unwrapResultResponse<unknown>(
    await manageDetailPromise,
    `${variant} 查看全租户任务脱敏详情`,
  );

  const detailDrawer = page.getByTestId('task-center-detail-drawer').last();
  await expect(detailDrawer).toBeVisible({ timeout: 10_000 });
  await expect(
    detailDrawer.locator('[data-testid^="task-center-detail-download-btn-"]'),
  ).toHaveCount(0);
  await expect(
    detailDrawer.locator('[data-testid^="task-center-detail-rerun-btn-"]'),
  ).toHaveCount(0);
  await expect(
    detailDrawer.locator('button').filter({ hasText: /下载产物|重跑任务|新建重跑/ }),
  ).toHaveCount(0);
  await closeDrawerIfOpen(page, 'task-center-detail-drawer');

  // 3. 若传入未决任务生成器，立即创建长耗时任务并经 UI 带原因强制取消
  if (!options.submitPendingTaskForCancel) {
    return null;
  }

  const targetCancelTaskId = await options.submitPendingTaskForCancel();
  const forceCancelBtn = visibleTestId(page, `task-center-force-cancel-btn-${targetCancelTaskId}`);
  if (!(await forceCancelBtn.isVisible().catch(() => false))) {
    const refreshRespPromise = page.waitForResponse(
      (resp) =>
        resp.url().includes('/admin/ext/task-center/manage/tasks/page') &&
        resp.request().method() === 'GET',
    );
    await refreshTableToolbar(page, 'task-center-manage-table');
    await unwrapResultResponse<PageResult<unknown>>(
      await refreshRespPromise,
      `${variant} 刷新全租户任务列表定位待取消任务`,
    );
  }
  await expect(forceCancelBtn).toBeVisible({ timeout: 10_000 });
  await forceCancelBtn.click();

  const cancelReason = options.cancelReason ?? 'E2E 治理强制取消';
  const cancelRespPromise = page.waitForResponse(
    (resp) =>
      resp.url().includes(`/admin/ext/task-center/manage/tasks/${targetCancelTaskId}/cancel`) &&
      resp.request().method() === 'POST',
  );

  if (variant === 'admin-web-vben') {
    const modalBody = page.getByTestId('task-center-force-cancel-modal').last();
    await expect(modalBody).toBeVisible({ timeout: 10_000 });
    await page.getByTestId('task-center-force-cancel-reason').last().fill(cancelReason);
    const modalRoot = modalBody
      .locator(
        'xpath=ancestor::*[contains(concat(" ", normalize-space(@class), " "), " ant-modal-content ") or @role="dialog"][1]',
      )
      .last();
    await modalRoot.locator('button').filter({ hasText: /确认强制取消/ }).last().click();
  } else {
    const reasonInput = page.locator('.el-message-box__input input:visible').last();
    await expect(reasonInput).toBeVisible({ timeout: 10_000 });
    await reasonInput.fill(cancelReason);
    await page
      .locator('.el-message-box__btns button')
      .filter({ hasText: /确认强制取消/ })
      .last()
      .click();
  }

  await unwrapResultResponse<unknown>(
    await cancelRespPromise,
    `${variant} 管理员带原因强制取消`,
  );
  return targetCancelTaskId;
}

/**
 * 超管切换工作租户至目标观察租户并验证顶栏任务抽屉状态瞬时清空，严禁残留上一租户任务卡片。
 */
export async function verifyHeaderDrawerResetOnTenantSwitch(
  page: Page,
  variant: AdminWebVariant,
  options: {
    targetTenantId: string;
    targetTenantName: string;
    previousTenantTaskId: string;
  },
): Promise<void> {
  await closeDrawerIfOpen(page, 'task-center-drawer');

  const trigger = page.getByTestId('tenant-switch-trigger').first();
  await expect(trigger).toBeVisible({ timeout: 10_000 });
  await trigger.click();

  const searchInput = page.getByPlaceholder('搜索租户名称或编码').first();
  if (await searchInput.isVisible().catch(() => false)) {
    await searchInput.fill(options.targetTenantName);
  }

  const optionBtn = page.getByTestId(`tenant-option-${options.targetTenantId}`).first();
  await expect(optionBtn).toBeVisible({ timeout: 10_000 });

  const infoPromise = page.waitForResponse(
    (resp: Response) => resp.url().includes('/admin/auth/info') && resp.request().method() === 'GET',
  );
  const routesPromise = page.waitForResponse(
    (resp: Response) =>
      resp.url().includes('/admin/auth/routes') && resp.request().method() === 'GET',
  );
  await optionBtn.click();

  await unwrapResultResponse<AdminProfileResponse>(
    await infoPromise,
    `${variant} 切租户刷新用户信息`,
  );
  await unwrapResultResponse<RouteMenuResponse[]>(
    await routesPromise,
    `${variant} 切租户刷新动态路由`,
  );

  const observeBanner = page.getByTestId('tenant-observe-banner').first();
  await expect(observeBanner).toBeVisible({ timeout: 10_000 });
  await expect(observeBanner).toContainText(options.targetTenantName);

  // 打开顶栏抽屉并确认平台 `'0'` 的任务记录不会串入新工作租户视野
  const drawerTrigger = page.getByTestId('task-center-header-trigger').first();
  await expect(drawerTrigger).toBeVisible({ timeout: 10_000 });
  const recentPromise = page.waitForResponse(
    (resp) =>
      resp.url().includes('/admin/ext/task-center/my/tasks/recent') &&
      resp.request().method() === 'GET',
  );
  await drawerTrigger.click();
  await unwrapResultResponse<unknown>(
    await recentPromise,
    `${variant} 切租户后拉取当前租户近期任务`,
  );

  await expect(page.getByTestId('task-center-drawer').last()).toBeVisible({ timeout: 10_000 });
  await expect(
    page.getByTestId(`task-center-drawer-item-${options.previousTenantTaskId}`),
  ).toHaveCount(0);
  await closeDrawerIfOpen(page, 'task-center-drawer');
}
