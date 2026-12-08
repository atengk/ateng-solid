import { expect, type Page } from '@playwright/test';
import type {
  AdminLoginResponse,
  AdminProfileResponse,
  PageResult,
  ResultEnvelope,
  RouteMenuResponse,
} from '../clients/api-client';
import type {
  CronPreviewVO,
  JobClusterStatusVO,
  JobInfoVO,
  JobLogDetailVO,
  JobLogStatus,
  JobLogVO,
  JobTriggerAcceptedVO,
  LocalJobStatus,
} from '../clients/ext-job-local-api-client';
import {
  assertAdminProfileExtJobLocalOn,
  assertCronPreviewValid,
  assertMenuTreeExcludesExtJobLocal,
  assertMenuTreeHasExtJobLocal,
} from '../core/ext-job-local-rules';
import {
  assertLoginExtOffUiClean,
  fillTestIdInput,
  navigateMenuOrUrl,
  resolveInputLocator,
  waitForLoginConfigResponse,
  type AdminWebVariant,
} from './admin-actions';
import { visibleByTestId } from './dict-config-audit-actions';
import { closeNoticeModalOrDrawer, confirmActionModal } from './ext-notice-actions';
import { selectDropdownOption } from './org-ui-shared';
import { SIDEBAR_CONTAINER_SELECTOR } from './tenant-actions';

/**
 * 双轨管理端 `ext-job-local` 扩展页面动作适配器：
 * 统一封装平台/租户登录门禁、观察态切租户、台账进入、动态任务新增与 Cron 5 次后端预演、
 * 异步手动触发、日志抽屉与详情纯文本弹窗查验、启停/编辑与删除交互。
 *
 * @author Ateng
 * @since 2026-12-08
 */

export interface JobLocalLoginUiResult {
  auth: AdminLoginResponse;
  profile: AdminProfileResponse;
  routes: RouteMenuResponse[];
}

export interface CreateDynamicJobUiOptions {
  jobName: string;
  handlerCode: string;
  cronPresetLabel?: string;
  expectedCron?: string;
  defaultParams?: string;
  description?: string;
  status?: LocalJobStatus;
}

function getDialogOrDrawerContainer(
  page: Page,
  variant: AdminWebVariant,
  innerTestId: string,
) {
  const containerSelector =
    variant === 'admin-web'
      ? '.el-dialog, .el-drawer'
      : '[role="dialog"], .ant-modal, .ant-drawer';
  return page
    .locator(containerSelector)
    .filter({ has: page.getByTestId(innerTestId) })
    .last();
}

async function isJobStatusSwitchChecked(switchLocator: ReturnType<Page['locator']>): Promise<boolean> {
  return switchLocator.evaluate((el) => {
    const aria = el.getAttribute('aria-checked');
    if (aria === 'true' || aria === 'false') {
      return aria === 'true';
    }
    const inner = el.querySelector('[role="switch"], input[type="checkbox"]');
    const innerAria = inner?.getAttribute('aria-checked');
    if (innerAria === 'true' || innerAria === 'false') {
      return innerAria === 'true';
    }
    if (inner instanceof HTMLInputElement) {
      return inner.checked;
    }
    return el.classList.contains('is-checked') || el.classList.contains('ant-switch-checked');
  });
}

async function clickFormDrawerSave(page: Page, _variant: AdminWebVariant): Promise<void> {
  const submitBtn = page.getByTestId('job-local-form-submit').last();
  await expect(submitBtn).toBeVisible();
  await expect(submitBtn).toBeEnabled();
  await submitBtn.click();
}

async function fillDescriptionInFormDrawer(
  page: Page,
  variant: AdminWebVariant,
  description: string,
): Promise<void> {
  if (variant === 'admin-web') {
    await fillTestIdInput(page, 'job-local-description-input', description);
    return;
  }
  const input = page.getByTestId('job-local-form-drawer').getByPlaceholder('简述任务业务用途');
  await expect(input).toBeVisible();
  await input.fill(description);
}

/**
 * 通过管理端 UI 登录并核验 `login-config` 无后台扩展泄漏、`/admin/auth/info` 含 `job-local` 及 `/admin/auth/routes` 平台菜单可见性。
 *
 * @param page    Playwright 页面实例
 * @param variant 目标前端路线
 * @param creds   登录凭据
 * @param options 预期菜单树是否可见 `53000 定时任务`
 * @return 登录凭证、身份摘要与动态路由树
 */
export async function loginJobLocalThroughUi(
  page: Page,
  variant: AdminWebVariant,
  creds: { tenantCode?: string; username: string; password: string },
  options: { expectJobLocalMenu: boolean },
): Promise<JobLocalLoginUiResult> {
  if (page.url() && page.url() !== 'about:blank') {
    await page.evaluate(() => {
      localStorage.clear();
      sessionStorage.clear();
    });
  }

  const loginConfig = await waitForLoginConfigResponse(page, () => page.goto('/login'), false);
  if (loginConfig.captchaEnabled) {
    throw new Error('ext-job-local 用例需在 SOLID_AUTH_CAPTCHA_ENABLED=false 下执行');
  }
  await assertLoginExtOffUiClean(page);
  expect(
    loginConfig.loginExtensions ?? [],
    `${variant} 登录前置配置不应暴露后台非登录扩展 job-local`,
  ).toEqual([]);

  if (loginConfig.tenantEnabled && creds.tenantCode) {
    await fillTestIdInput(page, 'login-tenant-input', creds.tenantCode);
  }
  await fillTestIdInput(page, 'login-username-input', creds.username);
  await fillTestIdInput(page, 'login-password-input', creds.password);

  const loginRespPromise = page.waitForResponse(
    (resp) => resp.url().includes('/admin/auth/login') && resp.request().method() === 'POST',
    { timeout: 20_000 },
  );
  const infoRespPromise = page.waitForResponse(
    (resp) => resp.url().includes('/admin/auth/info') && resp.request().method() === 'GET',
    { timeout: 20_000 },
  );
  const routesRespPromise = page.waitForResponse(
    (resp) => resp.url().includes('/admin/auth/routes') && resp.request().method() === 'GET',
    { timeout: 20_000 },
  );

  await page.getByTestId('login-submit-btn').click();

  const loginResp = await loginRespPromise;
  expect(loginResp.status(), `${variant} 登录应返回 HTTP 200`).toBe(200);
  const loginEnvelope = (await loginResp.json()) as ResultEnvelope<AdminLoginResponse>;
  expect(loginEnvelope.code, `${variant} 登录失败: ${loginEnvelope.msg}`).toBe(200);

  const infoResp = await infoRespPromise;
  expect(infoResp.status()).toBe(200);
  const infoEnvelope = (await infoResp.json()) as ResultEnvelope<AdminProfileResponse>;
  expect(infoEnvelope.code).toBe(200);
  assertAdminProfileExtJobLocalOn(infoEnvelope.data, `${variant} /admin/auth/info`);

  const routesResp = await routesRespPromise;
  expect(routesResp.status()).toBe(200);
  const routesEnvelope = (await routesResp.json()) as ResultEnvelope<RouteMenuResponse[]>;
  expect(routesEnvelope.code).toBe(200);
  const routes = routesEnvelope.data ?? [];
  if (options.expectJobLocalMenu) {
    assertMenuTreeHasExtJobLocal(routes, `${variant} 平台超管 /admin/auth/routes`);
  } else {
    assertMenuTreeExcludesExtJobLocal(routes, `${variant} 非平台租户 /admin/auth/routes`);
  }

  await expect(page).toHaveURL(/\/dashboard/);
  await expect(page.getByTestId('dashboard-page')).toBeVisible();

  const sidebar = page.locator(SIDEBAR_CONTAINER_SELECTOR);
  if (!options.expectJobLocalMenu) {
    await expect(sidebar.getByText('定时任务', { exact: true })).toHaveCount(0);
  }

  return {
    auth: loginEnvelope.data,
    profile: infoEnvelope.data,
    routes,
  };
}

/**
 * 通过顶栏切换切入指定观察租户，校验 `53000 定时任务` 在观察态路由与侧栏中自动隐藏。
 *
 * @param page         Playwright 页面实例
 * @param targetTenant 目标观察租户信息
 * @return 切换后的身份摘要与动态路由集合
 */
export async function switchTenantForJobLocalObservationThroughUi(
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
    { timeout: 20_000 },
  );
  const routesRespPromise = page.waitForResponse(
    (resp) => resp.url().includes('/admin/auth/routes') && resp.request().method() === 'GET',
    { timeout: 20_000 },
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

  const routes = routesEnvelope.data ?? [];
  assertMenuTreeExcludesExtJobLocal(routes, '超管跨租户观察态 /admin/auth/routes');

  const banner = page.getByTestId('tenant-observe-banner');
  await expect(banner).toBeVisible();
  await expect(banner).toContainText(targetTenant.tenantName);
  await expect(banner).toContainText(`X-Tenant-Id: ${targetTenant.tenantId}`);

  const sidebar = page.locator(SIDEBAR_CONTAINER_SELECTOR);
  await expect(sidebar.getByText('定时任务', { exact: true })).toHaveCount(0);

  return { info: infoEnvelope.data, routes };
}

/**
 * 点击观察警示条复位返回平台 `"0"`，校验 `53000 定时任务` 路由恢复。
 *
 * @param page Playwright 页面实例
 * @return 复位后的身份摘要与动态路由集合
 */
export async function resetFromJobLocalObservationThroughUi(
  page: Page,
): Promise<{ info: AdminProfileResponse; routes: RouteMenuResponse[] }> {
  const resetBtn = page.getByTestId('tenant-observe-reset-btn');
  await expect(resetBtn).toBeVisible();

  const infoRespPromise = page.waitForResponse(
    (resp) => resp.url().includes('/admin/auth/info') && resp.request().method() === 'GET',
    { timeout: 20_000 },
  );
  const routesRespPromise = page.waitForResponse(
    (resp) => resp.url().includes('/admin/auth/routes') && resp.request().method() === 'GET',
    { timeout: 20_000 },
  );
  await resetBtn.click();

  const [infoResp, routesResp] = await Promise.all([infoRespPromise, routesRespPromise]);
  expect(infoResp.status()).toBe(200);
  expect(routesResp.status()).toBe(200);
  const infoEnvelope = (await infoResp.json()) as ResultEnvelope<AdminProfileResponse>;
  const routesEnvelope = (await routesResp.json()) as ResultEnvelope<RouteMenuResponse[]>;
  expect(infoEnvelope.code).toBe(200);
  expect(routesEnvelope.code).toBe(200);

  const routes = routesEnvelope.data ?? [];
  assertMenuTreeHasExtJobLocal(routes, '超管复位平台态 /admin/auth/routes');
  await expect(page.getByTestId('tenant-observe-banner')).toHaveCount(0);

  return { info: infoEnvelope.data, routes };
}

/**
 * 导航进入 `/ext/job-local` 台账页并校验集群状态条与分页列表加载完成。
 *
 * @param page Playwright 页面实例
 * @return 集群运行状态快照与首页任务台账数据
 */
export async function openJobLocalPageThroughUi(
  page: Page,
): Promise<{ clusterStatus: JobClusterStatusVO; pageData: PageResult<JobInfoVO> }> {
  const clusterRespPromise = page.waitForResponse(
    (resp) => resp.url().includes('/admin/ext/job-local/cluster-status') && resp.request().method() === 'GET',
    { timeout: 20_000 },
  );
  const pageRespPromise = page.waitForResponse(
    (resp) => resp.url().includes('/admin/ext/job-local/page') && resp.request().method() === 'GET',
    { timeout: 20_000 },
  );

  // 若父目录“基础配置”尚未展开，先尝试展开后再点击子菜单“定时任务”；兜底直接跳转路由
  const jobMenuItem = page.getByRole('menuitem', { name: '定时任务', exact: true }).first();
  if (!(await jobMenuItem.isVisible().catch(() => false))) {
    const configDir = page
      .locator(SIDEBAR_CONTAINER_SELECTOR)
      .getByText('基础配置', { exact: true })
      .first();
    if (await configDir.isVisible().catch(() => false)) {
      await configDir.click().catch(() => {});
    }
  }
  await navigateMenuOrUrl(page, '定时任务', '/ext/job-local');

  await expect(page.getByTestId('job-local-cluster-bar')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId('job-local-table')).toBeVisible({ timeout: 20_000 });

  const [clusterResp, pageResp] = await Promise.all([clusterRespPromise, pageRespPromise]);
  expect(clusterResp.status()).toBe(200);
  expect(pageResp.status()).toBe(200);
  const clusterEnvelope = (await clusterResp.json()) as ResultEnvelope<JobClusterStatusVO>;
  const pageEnvelope = (await pageResp.json()) as ResultEnvelope<PageResult<JobInfoVO>>;
  expect(clusterEnvelope.code).toBe(200);
  expect(pageEnvelope.code).toBe(200);

  return {
    clusterStatus: clusterEnvelope.data,
    pageData: pageEnvelope.data,
  };
}

/**
 * 通过 UI 抽屉新建白名单动态定时任务，期间点击 Cron 快捷预设触发后端未来 5 次预演并断言页面列表同步渲染。
 *
 * @param page    Playwright 页面实例
 * @param variant 目标前端路线
 * @param options 动态任务配置参数
 * @return 新建任务主键字符串
 */
export async function createDynamicJobThroughUi(
  page: Page,
  variant: AdminWebVariant,
  options: CreateDynamicJobUiOptions,
): Promise<string> {
  const presetLabel = options.cronPresetLabel ?? '每小时整点';
  const expectedCron = options.expectedCron ?? '0 0 * * * ?';

  await page.getByTestId('job-local-create-btn').click();
  const drawer = page.getByTestId('job-local-form-drawer');
  await expect(drawer).toBeVisible({ timeout: 10_000 });

  await fillTestIdInput(page, 'job-local-name-input', options.jobName);
  await selectDropdownOption(page, variant, 'job-local-handler-select', options.handlerCode);

  const previewRespPromise = page.waitForResponse(
    (resp) => {
      if (!resp.url().includes('/admin/ext/job-local/cron-preview') || resp.request().method() !== 'GET') {
        return false;
      }
      try {
        return new URL(resp.url()).searchParams.get('cron')?.trim() === expectedCron;
      } catch {
        return false;
      }
    },
    { timeout: 20_000 },
  );
  if (variant === 'admin-web') {
    await page.getByTestId(`job-local-cron-preset-${presetLabel}`).click();
  } else {
    await drawer.getByText(presetLabel, { exact: true }).first().click();
  }
  const previewResp = await previewRespPromise;
  expect(previewResp.status()).toBe(200);
  const previewEnvelope = (await previewResp.json()) as ResultEnvelope<CronPreviewVO>;
  expect(previewEnvelope.code).toBe(200);
  assertCronPreviewValid(previewEnvelope.data, 5, `${variant} Cron 预设 "${presetLabel}" 预演`);
  await expect(page.getByTestId('job-local-cron-preview-list').locator('li')).toHaveCount(5, {
    timeout: 10_000,
  });

  const targetStatus = options.status ?? 'RUNNING';
  const statusLabel = targetStatus === 'RUNNING' ? '运行中' : variant === 'admin-web' ? '暂停' : '已暂停';
  if (variant === 'admin-web') {
    await page
      .getByTestId('job-local-status-radio')
      .getByText(statusLabel, { exact: true })
      .first()
      .click();
  } else {
    await drawer.getByText(statusLabel, { exact: true }).first().click();
  }

  if (options.defaultParams !== undefined) {
    await fillTestIdInput(page, 'job-local-default-params-input', options.defaultParams);
  }
  if (options.description !== undefined) {
    await fillDescriptionInFormDrawer(page, variant, options.description);
  }

  const createRespPromise = page.waitForResponse(
    (resp) => resp.url().endsWith('/admin/ext/job-local') && resp.request().method() === 'POST',
    { timeout: 20_000 },
  );
  const refreshRespPromise = page.waitForResponse(
    (resp) => resp.url().includes('/admin/ext/job-local/page') && resp.request().method() === 'GET',
    { timeout: 20_000 },
  );
  await clickFormDrawerSave(page, variant);

  const createResp = await createRespPromise;
  expect(createResp.status()).toBe(200);
  const createEnvelope = (await createResp.json()) as ResultEnvelope<string | number>;
  expect(createEnvelope.code, `${variant} UI 新增动态任务失败: ${createEnvelope.msg}`).toBe(200);
  await refreshRespPromise;

  await expect(drawer).toBeHidden({ timeout: 10_000 });
  await expect(visibleByTestId(page, `job-local-row-${options.jobName}`)).toBeVisible({
    timeout: 10_000,
  });

  return String(createEnvelope.data);
}

/**
 * 通过行内操作按钮打开手动触发弹窗、注入运行时 JSON 参数并提交异步执行。
 *
 * @param page       Playwright 页面实例
 * @param jobName    目标任务名称
 * @param paramsJson 运行时 JSON 参数文本
 * @return 异步触发受理回执
 */
export async function triggerJobThroughUi(
  page: Page,
  jobName: string,
  paramsJson: string,
): Promise<JobTriggerAcceptedVO> {
  const triggerBtn = visibleByTestId(page, `job-local-trigger-btn-${jobName}`);
  await expect(triggerBtn).toBeVisible();
  await expect(triggerBtn).toBeEnabled();
  await triggerBtn.click();

  const dialog = page.getByTestId('job-local-trigger-dialog');
  await expect(dialog).toBeVisible({ timeout: 10_000 });
  await expect(dialog).toContainText(jobName);

  await fillTestIdInput(page, 'job-local-trigger-params-input', paramsJson);

  const triggerRespPromise = page.waitForResponse(
    (resp) =>
      /\/admin\/ext\/job-local\/\d+\/trigger/.test(resp.url()) && resp.request().method() === 'POST',
    { timeout: 20_000 },
  );
  await page.getByTestId('job-local-trigger-submit').click();

  const triggerResp = await triggerRespPromise;
  expect(triggerResp.status()).toBe(200);
  const triggerEnvelope = (await triggerResp.json()) as ResultEnvelope<JobTriggerAcceptedVO>;
  expect(triggerEnvelope.code, `UI 手动触发 ${jobName} 失败: ${triggerEnvelope.msg}`).toBe(200);
  expect(triggerEnvelope.data.accepted).toBe(true);

  await expect(dialog).toBeHidden({ timeout: 10_000 });
  return {
    ...triggerEnvelope.data,
    jobId: String(triggerEnvelope.data.jobId),
  };
}

/**
 * 打开指定任务的执行历史日志抽屉，定位目标执行记录并进入详情弹窗校验纯文本 `<pre>` 日志与堆栈渲染。
 *
 * @param page    Playwright 页面实例
 * @param variant 目标前端路线
 * @param options 目标任务名、期望日志 ID 及预期终态
 * @return 后端返回的 {@link JobLogDetailVO} 与详情弹窗中 `<pre>` 纯文本片段列表
 */
export async function inspectJobLogDetailThroughUi(
  page: Page,
  variant: AdminWebVariant,
  options: {
    jobName: string;
    logId: string;
    expectedStatus: JobLogStatus;
  },
): Promise<{ detail: JobLogDetailVO; preTexts: string[] }> {
  const logsPageRespPromise = page.waitForResponse(
    (resp) => resp.url().includes('/admin/ext/job-local/logs/page') && resp.request().method() === 'GET',
    { timeout: 20_000 },
  );
  const logBtn = visibleByTestId(page, `job-local-log-btn-${options.jobName}`);
  await expect(logBtn).toBeVisible();
  await logBtn.click();

  const logDrawer = page.getByTestId('job-local-log-drawer');
  await expect(logDrawer).toBeVisible({ timeout: 10_000 });
  const logsPageResp = await logsPageRespPromise;
  expect(logsPageResp.status()).toBe(200);
  const logsPageEnvelope = (await logsPageResp.json()) as ResultEnvelope<PageResult<JobLogVO>>;
  expect(logsPageEnvelope.code).toBe(200);

  const detailBtn = visibleByTestId(page, `job-local-log-detail-btn-${options.logId}`);
  await expect(detailBtn).toBeVisible({ timeout: 15_000 });

  const detailRespPromise = page.waitForResponse(
    (resp) =>
      resp.url().includes(`/admin/ext/job-local/logs/${encodeURIComponent(options.logId)}`) &&
      resp.request().method() === 'GET',
    { timeout: 20_000 },
  );
  await detailBtn.click();

  const detailResp = await detailRespPromise;
  expect(detailResp.status()).toBe(200);
  const detailEnvelope = (await detailResp.json()) as ResultEnvelope<JobLogDetailVO>;
  expect(detailEnvelope.code).toBe(200);
  expect(detailEnvelope.data.status).toBe(options.expectedStatus);

  const detailDialog = page.getByTestId('job-local-log-detail-dialog');
  await expect(detailDialog).toBeVisible({ timeout: 10_000 });
  await expect(detailDialog).toContainText(options.jobName);
  const preNodes = detailDialog.locator('pre');
  await expect(preNodes.first()).toBeVisible({ timeout: 10_000 });
  expect(await detailDialog.locator('script, img, iframe').count()).toBe(0);

  const preTexts = await preNodes.allInnerTexts();

  // 先关闭二级日志详情弹窗，再关闭外层日志抽屉
  await closeNoticeModalOrDrawer(page, variant, 'job-local-log-detail-dialog');
  await closeNoticeModalOrDrawer(page, variant, 'job-local-log-drawer');

  return {
    detail: {
      ...detailEnvelope.data,
      id: String(detailEnvelope.data.id),
      logs: Array.isArray(detailEnvelope.data.logs) ? detailEnvelope.data.logs : [],
    },
    preTexts,
  };
}

/**
 * 通过主表启停开关切换动态任务运行态，并等待后端状态变更接口与状态收敛。
 *
 * @param page         Playwright 页面实例
 * @param jobName      目标任务名
 * @param targetStatus 目标状态（`RUNNING` 或 `PAUSED`）
 */
export async function toggleJobStatusThroughUi(
  page: Page,
  jobName: string,
  targetStatus: LocalJobStatus,
): Promise<void> {
  const sw = visibleByTestId(page, `job-local-status-switch-${jobName}`);
  await expect(sw).toBeVisible();
  await expect(sw).toBeEnabled();

  const desiredChecked = targetStatus === 'RUNNING';
  const currentChecked = await isJobStatusSwitchChecked(sw);
  if (currentChecked === desiredChecked) {
    return;
  }

  const statusRespPromise = page.waitForResponse(
    (resp) =>
      /\/admin\/ext\/job-local\/\d+\/status/.test(resp.url()) && resp.request().method() === 'PUT',
    { timeout: 20_000 },
  );
  await sw.click();

  const statusResp = await statusRespPromise;
  expect(statusResp.status()).toBe(200);
  const statusEnvelope = (await statusResp.json()) as ResultEnvelope<void>;
  expect(statusEnvelope.code, `切换任务 ${jobName} 状态失败: ${statusEnvelope.msg}`).toBe(200);

  await expect
    .poll(() => isJobStatusSwitchChecked(sw), {
      timeout: 10_000,
      message: `等待任务 ${jobName} 状态开关同步为 ${targetStatus}`,
    })
    .toBe(desiredChecked);
}

/**
 * 打开动态任务编辑抽屉，核验 `jobName` 不可修改禁用态并更新任务描述。
 *
 * @param page           Playwright 页面实例
 * @param variant        目标前端路线
 * @param jobName        目标任务名称
 * @param newDescription 更新后的业务描述
 */
export async function editDynamicJobDescriptionThroughUi(
  page: Page,
  variant: AdminWebVariant,
  jobName: string,
  newDescription: string,
): Promise<void> {
  const editBtn = visibleByTestId(page, `job-local-edit-btn-${jobName}`);
  await expect(editBtn).toBeVisible();
  await expect(editBtn).toBeEnabled();

  const detailRespPromise = page.waitForResponse(
    (resp) =>
      /\/admin\/ext\/job-local\/\d+$/.test(resp.url()) && resp.request().method() === 'GET',
    { timeout: 20_000 },
  );
  await editBtn.click();

  const detailResp = await detailRespPromise;
  expect(detailResp.status()).toBe(200);

  const drawer = page.getByTestId('job-local-form-drawer');
  await expect(drawer).toBeVisible({ timeout: 10_000 });
  const nameInput = await resolveInputLocator(page, 'job-local-name-input');
  await expect(nameInput).toHaveValue(jobName);
  await expect(nameInput).toBeDisabled();

  await fillDescriptionInFormDrawer(page, variant, newDescription);

  const updateRespPromise = page.waitForResponse(
    (resp) => /\/admin\/ext\/job-local\/\d+$/.test(resp.url()) && resp.request().method() === 'PUT',
    { timeout: 20_000 },
  );
  await clickFormDrawerSave(page, variant);

  const updateResp = await updateRespPromise;
  expect(updateResp.status()).toBe(200);
  const updateEnvelope = (await updateResp.json()) as ResultEnvelope<void>;
  expect(updateEnvelope.code, `${variant} 编辑任务 ${jobName} 失败: ${updateEnvelope.msg}`).toBe(
    200,
  );
  await expect(drawer).toBeHidden({ timeout: 10_000 });
}

/**
 * 通过行内删除按钮与二次确认框软删除动态定时任务，并校验界面列表同步移除。
 *
 * @param page    Playwright 页面实例
 * @param variant 目标前端路线
 * @param jobName 待删除动态任务名
 */
export async function deleteDynamicJobThroughUi(
  page: Page,
  variant: AdminWebVariant,
  jobName: string,
): Promise<void> {
  const deleteBtn = visibleByTestId(page, `job-local-delete-btn-${jobName}`);
  await expect(deleteBtn).toBeVisible();
  await expect(deleteBtn).toBeEnabled();

  const deleteRespPromise = page.waitForResponse(
    (resp) =>
      /\/admin\/ext\/job-local\/[^/]+$/.test(resp.url()) && resp.request().method() === 'DELETE',
    { timeout: 20_000 },
  );
  await deleteBtn.click();
  await confirmActionModal(page, variant, /确认删除/);

  const deleteResp = await deleteRespPromise;
  expect(deleteResp.status()).toBe(200);
  const deleteEnvelope = (await deleteResp.json()) as ResultEnvelope<void>;
  expect(deleteEnvelope.code, `${variant} 删除任务 ${jobName} 失败: ${deleteEnvelope.msg}`).toBe(
    200,
  );

  const drawerStillThere = await getDialogOrDrawerContainer(
    page,
    variant,
    'job-local-form-drawer',
  ).isVisible().catch(() => false);
  expect(drawerStillThere).toBe(false);

  await expect(page.getByTestId(`job-local-row-${jobName}`)).toHaveCount(0, { timeout: 10_000 });
}
