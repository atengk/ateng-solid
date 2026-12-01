import { expect, type Download, type Page } from '@playwright/test';
import type { PageResult, ResultEnvelope } from '../clients/api-client';
import type { UserDetailResponse } from '../clients/rbac-types';
import type { UserImportResult, UserPageItem } from '../clients/user-excel-api-client';
import { type AdminWebVariant, fillTestIdInput, resolveInputLocator } from './admin-actions';
import {
  clickCancelButton,
  navigateAndLoadGet,
  unwrapResultResponse,
  waitForConfirmEnabled,
} from './org-ui-shared';

/**
 * 双端（`admin-web` 与 `admin-web-vben`）`/system/user` 列表脱敏、编辑真明文、
 * 11 位手机号检索及 Fesod 导入/批注/导出界面动作适配层。
 *
 * @author Ateng
 * @since 2026-12-01
 */

interface UserExcelUiConfig {
  templateBtnTestId: string;
  uploadInputSelector: string;
  feedbackModalSelector: string;
  feedbackDownloadSelector: string;
  revealEmailColumn: (page: Page) => Promise<void>;
  triggerExportAll: (page: Page) => Promise<void>;
}

const USER_EXCEL_UI_CONFIG: Record<AdminWebVariant, UserExcelUiConfig> = {
  'admin-web': {
    templateBtnTestId: 'user-import-template-btn',
    uploadInputSelector: '[data-testid="user-import-upload"] input[type="file"]',
    feedbackModalSelector: '.at-excel-feedback',
    feedbackDownloadSelector: '.at-excel-feedback button:has-text("下载标红批注 Excel")',
    revealEmailColumn: async (page: Page) => {
      const settingBtn = page.getByRole('button', { name: '列设置' }).first();
      await expect(settingBtn).toBeVisible();
      await settingBtn.click();
      const popover = page.locator('.at-table-column-setting:visible').last();
      await expect(popover).toBeVisible();
      const emailItem = popover
        .locator('.at-table-column-setting__item')
        .filter({ hasText: '电子邮箱' })
        .first();
      const checkbox = emailItem.locator('.el-checkbox').first();
      const isChecked = await checkbox.evaluate((el) => el.classList.contains('is-checked'));
      if (!isChecked) {
        await checkbox.click();
      }
      await settingBtn.click();
      await expect(popover).toBeHidden();
    },
    triggerExportAll: async (page: Page) => {
      const triggerBtn = page.getByTestId('user-export-btn').locator('button').first();
      await expect(triggerBtn).toBeVisible();
      await triggerBtn.click();
      const exportAllItem = page
        .locator('.el-dropdown-menu:visible .el-dropdown-menu__item')
        .filter({ hasText: '导出全部数据' })
        .last();
      await expect(exportAllItem).toBeVisible();
      await exportAllItem.click();
    },
  },
  'admin-web-vben': {
    templateBtnTestId: 'excel-import-template-btn',
    uploadInputSelector: '[data-testid="excel-import-upload"] input[type="file"]',
    feedbackModalSelector: '[data-testid="excel-feedback-modal"]',
    feedbackDownloadSelector: '[data-testid="excel-feedback-download-btn"]',
    revealEmailColumn: async () => {
      // VBen 版用户表格默认展示电子邮箱列，无需额外在列配置打开
    },
    triggerExportAll: async (page: Page) => {
      const exportBtn = page.getByTestId('user-export-btn').first();
      await expect(exportBtn).toBeVisible();
      await exportBtn.click();
    },
  },
};

const USER_TABLE_BODY_SELECTOR =
  '.vxe-table--main-wrapper .vxe-table--body, .el-table__body';
const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

let mobileSeq = 0;

/**
 * 生成各端、各测试批次互斥的 11 位中国大陆测试手机号。
 *
 * @param prefix3     号段前缀（`136`~`139`）
 * @param variantSeed 端区分扰动种子
 * @return 11 位测试手机号字符串
 */
export function nextTestMobile(
  prefix3: '136' | '137' | '138' | '139',
  variantSeed: number,
): string {
  mobileSeq = (mobileSeq + 1) % 90;
  const tail6 = String((Date.now() % 899_000) + 100_000);
  const seq2 = String(10 + ((mobileSeq + variantSeed * 17) % 89));
  return `${prefix3}${tail6}${seq2}`;
}

/**
 * 构造隔离前缀与符合强口令复杂度策略的运行时临时测试密码。
 *
 * @param variant 当前前端路线
 * @return 包含唯一后缀、紧凑字母数字后缀与临时密码的对象
 */
export function createE2eIdentitySeed(variant: AdminWebVariant): {
  suffix: string;
  compactSuffix: string;
  actorPassword: string;
} {
  const suffix = `${variant === 'admin-web-vben' ? 'vb' : 'aw'}_${Date.now().toString(36)}`;
  const compactSuffix = suffix.replaceAll(/[^A-Za-z0-9]/g, '');
  const actorPassword = `E2e#${Date.now().toString(36).slice(-6)}Az`;
  return { suffix, compactSuffix, actorPassword };
}

async function readDownloadBuffer(download: Download): Promise<Buffer> {
  const stream = await download.createReadStream();
  if (!stream) {
    throw new Error(`无法读取 Playwright 下载文件流: ${download.suggestedFilename()}`);
  }
  const chunks: Buffer[] = [];
  for await (const chunk of stream) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}

async function downloadWithInterception(
  page: Page,
  options: {
    method: 'GET' | 'POST';
    urlFragment: string;
    actionLabel: string;
    trigger: () => Promise<void>;
  },
): Promise<Buffer> {
  const reqPromise = page.waitForRequest(
    (req) => req.url().includes(options.urlFragment) && req.method() === options.method,
  );
  const respPromise = page.waitForResponse(
    (resp) =>
      resp.url().includes(options.urlFragment) && resp.request().method() === options.method,
  );
  const downloadPromise = page.waitForEvent('download');

  await options.trigger();
  const [req, resp, download] = await Promise.all([reqPromise, respPromise, downloadPromise]);

  expect(
    req.headers()['satoken-admin'],
    `${options.actionLabel}必须通过受控客户端携带 satoken-admin`,
  ).toBeTruthy();
  expect(resp.status(), `${options.actionLabel} HTTP 状态应为 200`).toBe(200);
  expect(
    resp.headers()['content-disposition'] ?? '',
    `${options.actionLabel}响应头应包含 .xlsx`,
  ).toContain('.xlsx');
  return readDownloadBuffer(download);
}

async function openEditDrawerAndVerifyPlaintext(
  page: Page,
  userId: string,
  expected: { username?: string; phone: string; email: string },
): Promise<void> {
  const editBtn = page.locator(`[data-testid="user-edit-btn-${userId}"]:visible`).first();
  await expect(editBtn).toBeVisible();

  const detailPromise = page.waitForResponse(
    (resp) => resp.url().includes(`/admin/system/user/${userId}`) && resp.request().method() === 'GET',
  );
  await editBtn.click();
  const detail = await unwrapResultResponse<UserDetailResponse>(await detailPromise, '加载用户详情');
  await waitForConfirmEnabled(page, '保存用户');

  expect(detail.phone).toBe(expected.phone);
  expect(detail.email).toBe(expected.email);

  if (expected.username !== undefined) {
    const usernameInput = await resolveInputLocator(page, 'user-form-username');
    await expect(usernameInput).toBeDisabled();
    await expect(usernameInput).toHaveValue(expected.username);
  }
  await expect(await resolveInputLocator(page, 'user-form-phone')).toHaveValue(expected.phone);
  await expect(await resolveInputLocator(page, 'user-form-email')).toHaveValue(expected.email);
}

/**
 * 导航（或同页重载）到 `/system/user` 并等待首个用户分页请求完成。
 *
 * @param page Playwright 页面实例
 * @return 用户分页响应载荷
 */
export async function gotoUserPageAndWait(page: Page): Promise<PageResult<UserPageItem>> {
  return navigateAndLoadGet<PageResult<UserPageItem>>(
    page,
    '用户管理',
    '/system/user',
    'sys-user-page',
    '/admin/system/user/page',
  );
}

/**
 * 在 `/system/user` 筛选区按账号/昵称或完整 11 位手机号查询（自动按需展开折叠查询栏）并捕获响应。
 *
 * @param page     Playwright 页面实例
 * @param criteria 查询筛选条件
 * @return 过滤后的用户分页结果
 */
export async function filterUsersThroughUi(
  page: Page,
  criteria: { username?: string; phone?: string },
): Promise<PageResult<UserPageItem>> {
  const usernameInput = await resolveInputLocator(page, 'user-query-username');
  await usernameInput.fill(criteria.username ?? '');

  const phoneHost = page.getByTestId('user-query-phone');
  let phoneVisible = await phoneHost.isVisible().catch(() => false);
  if (criteria.phone !== undefined && !phoneVisible) {
    const expandBtn = page.getByRole('button', { name: '展开' }).first();
    if (await expandBtn.isVisible().catch(() => false)) {
      await expandBtn.click();
      await expect(phoneHost).toBeVisible();
      phoneVisible = true;
    }
  }

  let submitTarget = usernameInput;
  if (criteria.phone !== undefined || phoneVisible) {
    const phoneInput = await resolveInputLocator(page, 'user-query-phone');
    await phoneInput.fill(criteria.phone ?? '');
    if (criteria.phone !== undefined) {
      submitTarget = phoneInput;
    }
  }

  const respPromise = page.waitForResponse(
    (resp) => resp.url().includes('/admin/system/user/page') && resp.request().method() === 'GET',
  );
  await submitTarget.press('Enter');
  return unwrapResultResponse<PageResult<UserPageItem>>(await respPromise, '筛选用户列表');
}

/**
 * 断言用户表格行中脱敏手机号与脱敏邮箱均在真实 DOM 可见（`admin-web` 自动通过列设置显示邮箱列）。
 *
 * @param page     Playwright 页面实例
 * @param variant  当前前端路线
 * @param expected 期望在表格行中可见的账号与脱敏联系方式
 */
export async function assertUserRowVisibleInTable(
  page: Page,
  variant: AdminWebVariant,
  expected: { username: string; maskedPhone: string; maskedEmail: string },
): Promise<void> {
  await USER_EXCEL_UI_CONFIG[variant].revealEmailColumn(page);
  const row = page
    .locator(`${USER_TABLE_BODY_SELECTOR} tr`)
    .filter({ hasText: expected.username })
    .first();
  await expect(row).toBeVisible();
  await expect(row.getByText(expected.maskedPhone)).toBeVisible();
  await expect(row.getByText(expected.maskedEmail)).toBeVisible();
}

/**
 * 打开用户编辑抽屉、校验详情接口与表单回显真明文（账号只读）、更新信息并保存刷新列表。
 *
 * @param page            Playwright 页面实例
 * @param userId          目标用户主键
 * @param expectedInitial 编辑抽屉初始预期真明文与只读账号
 * @param updated         待提交保存的新昵称与明文联系方式
 */
export async function editUserPlaintextThroughUi(
  page: Page,
  userId: string,
  expectedInitial: { username: string; phone: string; email: string },
  updated: { nickname: string; phone: string; email: string },
): Promise<void> {
  await openEditDrawerAndVerifyPlaintext(page, userId, expectedInitial);

  await fillTestIdInput(page, 'user-form-nickname', updated.nickname);
  await fillTestIdInput(page, 'user-form-phone', updated.phone);
  await fillTestIdInput(page, 'user-form-email', updated.email);

  const updatePromise = page.waitForResponse(
    (resp) => resp.url().endsWith('/admin/system/user') && resp.request().method() === 'PUT',
  );
  const refreshPromise = page.waitForResponse(
    (resp) => resp.url().includes('/admin/system/user/page') && resp.request().method() === 'GET',
  );
  await page.getByRole('button', { name: '保存用户' }).last().click();

  await unwrapResultResponse<unknown>(await updatePromise, '保存修改用户');
  await unwrapResultResponse<PageResult<UserPageItem>>(await refreshPromise, '保存后刷新用户分页');
  await expect(page.getByRole('button', { name: '保存用户' }).last()).toBeHidden();
}

/**
 * 在编辑抽屉打开后只读核验回显的真明文联系方式并点击取消关闭。
 *
 * @param page     Playwright 页面实例
 * @param userId   目标用户主键
 * @param expected 期望抽屉表单展示的真明文手机号与邮箱
 */
export async function inspectUserEditPlaintextOnlyThroughUi(
  page: Page,
  userId: string,
  expected: { phone: string; email: string },
): Promise<void> {
  await openEditDrawerAndVerifyPlaintext(page, userId, expected);
  await clickCancelButton(page);
  await expect(page.getByRole('button', { name: '保存用户' }).last()).toBeHidden();
}

/**
 * 打开批量导入弹窗（若尚未打开）。
 *
 * @param page    Playwright 页面实例
 * @param variant 当前前端路线
 */
export async function ensureImportModalOpenThroughUi(
  page: Page,
  variant: AdminWebVariant,
): Promise<void> {
  const config = USER_EXCEL_UI_CONFIG[variant];
  const tplBtn = page.getByTestId(config.templateBtnTestId).last();
  if (!(await tplBtn.isVisible().catch(() => false))) {
    const importBtn = page.getByTestId('user-import-btn');
    await expect(importBtn).toBeVisible();
    await importBtn.click();
  }
  await expect(tplBtn).toBeVisible();
}

/**
 * 在导入弹窗点击“下载导入模板”，校验鉴权请求头并读取真实下载的 `.xlsx` 二进制载荷。
 *
 * @param page    Playwright 页面实例
 * @param variant 当前前端路线
 * @return 模板 `.xlsx` 字节缓冲区
 */
export async function downloadTemplateThroughUi(
  page: Page,
  variant: AdminWebVariant,
): Promise<Buffer> {
  await ensureImportModalOpenThroughUi(page, variant);
  const config = USER_EXCEL_UI_CONFIG[variant];
  return downloadWithInterception(page, {
    method: 'GET',
    urlFragment: '/admin/system/user/import/template',
    actionLabel: '下载用户导入模板',
    trigger: () => page.getByTestId(config.templateBtnTestId).last().click(),
  });
}

/**
 * 在导入弹窗上传 `.xlsx` 文件，拦截并校验原始响应不含 `rowData` 及导入结果信封。
 *
 * @param page       Playwright 页面实例
 * @param variant    当前前端路线
 * @param filename   上传文件名
 * @param fileBuffer `.xlsx` 文件字节内容
 * @return 原始响应文本与解析信封对象
 */
export async function uploadImportThroughUi(
  page: Page,
  variant: AdminWebVariant,
  filename: string,
  fileBuffer: Buffer,
): Promise<{ rawText: string; envelope: ResultEnvelope<UserImportResult> }> {
  await ensureImportModalOpenThroughUi(page, variant);
  const config = USER_EXCEL_UI_CONFIG[variant];

  const fileInput = page.locator(config.uploadInputSelector).last();
  await expect(fileInput).toBeAttached();

  const reqPromise = page.waitForRequest(
    (req) => req.url().endsWith('/admin/system/user/import') && req.method() === 'POST',
  );
  const respPromise = page.waitForResponse(
    (resp) => resp.url().endsWith('/admin/system/user/import') && resp.request().method() === 'POST',
  );

  await fileInput.setInputFiles({
    name: filename,
    mimeType: XLSX_MIME,
    buffer: fileBuffer,
  });

  const [req, resp] = await Promise.all([reqPromise, respPromise]);
  expect(req.headers()['satoken-admin'], '导入请求必须携带 satoken-admin').toBeTruthy();
  expect(resp.status()).toBe(200);

  const rawText = await resp.text();
  const envelope = JSON.parse(rawText) as ResultEnvelope<UserImportResult>;
  if (envelope.code === 200 && envelope.data.failCount === 0) {
    await expect(page.getByTestId(config.templateBtnTestId).last()).toBeHidden();
  }
  return { rawText, envelope };
}

/**
 * 校验错误反馈弹窗挂载并点击下载标红批注工作簿，随后关闭反馈弹窗。
 *
 * @param page          Playwright 页面实例
 * @param variant       当前前端路线
 * @param feedbackToken 服务端签发的 32 位批注下载令牌
 * @return 下载得到的标红批注 `.xlsx` 字节缓冲区
 */
export async function downloadFeedbackFromModalThroughUi(
  page: Page,
  variant: AdminWebVariant,
  feedbackToken: string,
): Promise<Buffer> {
  const config = USER_EXCEL_UI_CONFIG[variant];
  const modal = page.locator(config.feedbackModalSelector).last();
  await expect(modal).toBeVisible();

  const downloadBtn = page.locator(config.feedbackDownloadSelector).last();
  await expect(downloadBtn).toBeVisible();

  const buffer = await downloadWithInterception(page, {
    method: 'GET',
    urlFragment: `/admin/system/user/import/feedback/${feedbackToken}`,
    actionLabel: '下载导入错误批注工作簿',
    trigger: () => downloadBtn.click(),
  });

  await page.getByRole('button', { name: /关\s*闭/ }).last().click();
  await expect(modal).toBeHidden();
  return buffer;
}

/**
 * 在 `/system/user` 工具栏点击导出当前筛选全部用户，校验鉴权请求与 `.xlsx` 二进制响应载荷。
 *
 * @param page    Playwright 页面实例
 * @param variant 当前前端路线
 * @return 流式导出 `.xlsx` 字节缓冲区
 */
export async function exportFilteredUsersThroughUi(
  page: Page,
  variant: AdminWebVariant,
): Promise<Buffer> {
  return downloadWithInterception(page, {
    method: 'POST',
    urlFragment: '/admin/system/user/export',
    actionLabel: '流式导出用户数据',
    trigger: () => USER_EXCEL_UI_CONFIG[variant].triggerExportAll(page),
  });
}
