import { expect, type Locator, type Page } from '@playwright/test';
import type { PageResult } from '../clients/api-client';
import type { ConfigItem, DictDataItem, DictTypeItem } from '../clients/dict-config-audit-api-client';
import {
  type AdminWebVariant,
  fillTestIdInput,
  resolveInputLocator,
} from './admin-actions';
import {
  clickCancelButton,
  confirmDeleteModal,
  navigateAndLoadGet,
  unwrapResultResponse,
  waitForConfirmEnabled,
} from './org-ui-shared';

/**
 * 动态字典（双面板）与系统参数管理双端页面动作层，并导出共享筛选与表格可见定位原语。
 *
 * @author Ateng
 * @since 2026-12-01
 */

interface DictConfigAuditUiConfig {
  errorItemSelector: string;
  tableBodySelector: string;
  assertBuiltinBadgeInDialog: (page: Page) => Promise<void>;
}

const UI_CONFIG: Record<AdminWebVariant, DictConfigAuditUiConfig> = {
  'admin-web': {
    errorItemSelector: '.el-form-item__error:visible',
    tableBodySelector: '.el-table__body',
    assertBuiltinBadgeInDialog: async (page: Page) => {
      await expect(page.locator('.el-dialog:visible').last()).toContainText('系统内置');
    },
  },
  'admin-web-vben': {
    errorItemSelector: '[role="dialog"] p:has-text("强口令规则"), .ant-form-item-explain-error:visible',
    tableBodySelector: '.vxe-table--main-wrapper .vxe-table--body',
    assertBuiltinBadgeInDialog: async (page: Page) => {
      await expect(page.getByTestId('config-form-type').last()).toContainText('系统内置');
    },
  },
};

async function setSwitchChecked(page: Page, testId: string, targetChecked: boolean): Promise<void> {
  const sw = page.getByTestId(testId).last();
  await expect(sw).toBeVisible();
  const isChecked = await sw.evaluate((el) => {
    if (el.getAttribute('aria-checked') === 'true' || el.classList.contains('is-checked')) {
      return true;
    }
    const innerRole = el.querySelector('[role="switch"]');
    return innerRole?.getAttribute('aria-checked') === 'true';
  });
  if (isChecked !== targetChecked) {
    await sw.click();
  }
}

/**
 * 通过 `data-testid` 输入框填入筛选值并回车检索（若字段位于折叠区则自动先点“展开”），匹配目标关键词对应的 GET 响应。
 *
 * @param page             Playwright 页面实例
 * @param testId           筛选框 `data-testid`
 * @param value            筛选关键词
 * @param endpointFragment 目标列表接口路径片段
 * @return 解包后的分页响应载荷
 */
export async function filterByTestIdInput<T>(
  page: Page,
  testId: string,
  value: string,
  endpointFragment: string,
): Promise<T> {
  const wrapper = page.getByTestId(testId).first();
  if (!(await wrapper.isVisible().catch(() => false))) {
    const expandBtn = page
      .locator('button, a, span, [role="button"]')
      .filter({ hasText: /^\s*展\s*开\s*$/ })
      .first();
    if (await expandBtn.isVisible().catch(() => false)) {
      await expandBtn.click();
      await expect(wrapper).toBeVisible({ timeout: 10_000 });
    }
  }
  const input = await resolveInputLocator(page, testId);
  await input.fill(value);
  const enclosingForm = input.locator('xpath=ancestor::form[1]');
  const searchBtn = enclosingForm
    .getByRole('button', { name: /^\s*(?:查\s*询|搜\s*索)\s*$/ })
    .first();
  const hasSearchBtn = await searchBtn.isVisible().catch(() => false);
  if (hasSearchBtn) {
    await expect(searchBtn).toBeEnabled({ timeout: 15_000 });
    await expect(searchBtn).not.toHaveClass(/is-loading|ant-btn-loading/, { timeout: 15_000 });
  }
  const respPromise = page.waitForResponse(
    (resp) =>
      resp.url().includes(endpointFragment) &&
      resp.request().method() === 'GET' &&
      (!value || decodeURIComponent(resp.url()).includes(value)),
  );
  if (hasSearchBtn) {
    await searchBtn.click();
  } else {
    await input.press('Enter');
  }
  return unwrapResultResponse<T>(await respPromise, `筛选 ${testId}`);
}

/**
 * 定位当前界面可见的 `data-testid` 交互节点（避开 VxeGrid 固定列在主表格体中的隐藏克隆节点）。
 *
 * @param page   Playwright 页面实例
 * @param testId 目标节点 `data-testid`
 * @return 可见的 {@link Locator}
 */
export function visibleByTestId(page: Page, testId: string): Locator {
  return page.locator(`[data-testid="${testId}"]:visible`).first();
}

/**
 * 解析当前管理端主表格体定位器。
 *
 * @param page    Playwright 页面实例
 * @param variant 当前前端路线
 * @return 主表格体 {@link Locator}
 */
export function resolveTableBodyLocator(page: Page, variant: AdminWebVariant): Locator {
  return page.locator(UI_CONFIG[variant].tableBodySelector).first();
}

async function saveAndAwaitRefresh<T>(
  page: Page,
  buttonName: string,
  method: 'POST' | 'PUT',
  resource: 'dict/type' | 'dict/data' | 'config',
  actionLabel: string,
): Promise<T> {
  const endpoint = `/admin/system/${resource}`;
  const saveRespPromise = page.waitForResponse(
    (resp) => resp.url().endsWith(endpoint) && resp.request().method() === method,
  );
  const refreshRespPromise = page.waitForResponse(
    (resp) => resp.url().includes(`${endpoint}/page`) && resp.request().method() === 'GET',
  );
  await page.getByRole('button', { name: buttonName }).last().click();
  const data = await unwrapResultResponse<T>(await saveRespPromise, actionLabel);
  await refreshRespPromise;
  return data;
}

/**
 * 导航进入 `/system/dict` 并通过左面板新建带 `e2e_` 前缀的动态字典类型。
 *
 * @param page    Playwright 页面实例
 * @param payload 字典名称与编码
 * @return 后端生成的字典类型主键 ID
 */
export async function createDictTypeThroughUi(
  page: Page,
  payload: { dictName: string; dictType: string },
): Promise<string> {
  await navigateAndLoadGet<PageResult<DictTypeItem>>(
    page,
    '数据字典',
    '/system/dict',
    'sys-dict-page, dict-type-add-btn',
    '/admin/system/dict/type/page',
  );

  await page.getByTestId('dict-type-add-btn').first().click();
  await waitForConfirmEnabled(page, '保存字典类型');

  await fillTestIdInput(page, 'dict-type-form-name', payload.dictName);
  await fillTestIdInput(page, 'dict-type-form-code', payload.dictType);

  const dictTypeId = await saveAndAwaitRefresh<string>(page, '保存字典类型', 'POST', 'dict/type', '界面新增字典类型');

  // 精确筛选并确保右面板激活目标字典类型
  await filterByTestIdInput<PageResult<DictTypeItem>>(
    page,
    'dict-type-query-code',
    payload.dictType,
    '/admin/system/dict/type/page',
  );
  await ensureDictTypeSelected(page, dictTypeId, payload.dictType);
  return dictTypeId;
}

/**
 * 确保字典左面板已选中指定字典类型并在右面板挂载对应明细上下文。
 *
 * @param page       Playwright 页面实例
 * @param dictTypeId 字典类型 ID
 * @param dictType   字典类型编码
 */
export async function ensureDictTypeSelected(
  page: Page,
  dictTypeId: string,
  dictType: string,
): Promise<void> {
  const activeBadge = page.getByTestId('dict-active-type-badge').first();
  const currentText = (await activeBadge.textContent().catch(() => '')) ?? '';
  if (!currentText.includes(dictType)) {
    const dataRespPromise = page.waitForResponse(
      (resp) => resp.url().includes('/admin/system/dict/data/page') && resp.request().method() === 'GET',
    );
    await visibleByTestId(page, `dict-type-select-${dictTypeId}`).click();
    await unwrapResultResponse<PageResult<DictDataItem>>(await dataRespPromise, '切换选中字典类型');
  }
  await expect(activeBadge).toContainText(dictType);
}

/**
 * 打开字典类型编辑弹窗，验证 `dictType` 编码输入框锁定只读（`disabled`）后修改名称保存。
 *
 * @param page       Playwright 页面实例
 * @param dictTypeId 字典类型 ID
 * @param newName    拟更新的新字典名称
 */
export async function editDictTypeAndVerifyCodeLockedThroughUi(
  page: Page,
  dictTypeId: string,
  newName: string,
): Promise<void> {
  await visibleByTestId(page, `dict-type-edit-btn-${dictTypeId}`).click();
  await waitForConfirmEnabled(page, '保存字典类型');

  const codeInput = await resolveInputLocator(page, 'dict-type-form-code');
  await expect(codeInput).toBeDisabled();

  await fillTestIdInput(page, 'dict-type-form-name', newName);
  await saveAndAwaitRefresh<unknown>(page, '保存字典类型', 'PUT', 'dict/type', '界面保存字典类型');
  await expect(page.getByText(newName).first()).toBeVisible();
}

/**
 * 在字典右面板新增一条字典明细并支持指定是否设为唯一默认项（`isDefault`）。
 *
 * @param page    Playwright 页面实例
 * @param payload 字典标签、键值与默认状态
 * @return 新建明细主键 ID
 */
export async function createDictDataThroughUi(
  page: Page,
  payload: { dictLabel: string; dictValue: string; isDefault: boolean; sort?: number },
): Promise<string> {
  await page.getByTestId('dict-data-add-btn').first().click();
  await waitForConfirmEnabled(page, '保存字典数据');

  await fillTestIdInput(page, 'dict-data-form-label', payload.dictLabel);
  await fillTestIdInput(page, 'dict-data-form-value', payload.dictValue);
  await setSwitchChecked(page, 'dict-data-form-default', payload.isDefault);

  const dataId = await saveAndAwaitRefresh<string>(page, '保存字典数据', 'POST', 'dict/data', '界面新增字典数据');
  await expect(page.getByText(payload.dictLabel).first()).toBeVisible();
  return dataId;
}

/**
 * 编辑既有字典明细（支持修改标签及切换 `isDefault`），并通过点击“刷新字典缓存”按钮核验前端数据更新生效。
 *
 * @param page       Playwright 页面实例
 * @param variant    当前前端路线
 * @param dictDataId 字典明细主键 ID
 * @param options    待更新的新字典标签及可选默认项状态
 */
export async function editDictDataAndRefreshCacheThroughUi(
  page: Page,
  variant: AdminWebVariant,
  dictDataId: string,
  options: { newLabel: string; isDefault?: boolean },
): Promise<void> {
  await visibleByTestId(page, `dict-data-edit-btn-${dictDataId}`).click();
  await waitForConfirmEnabled(page, '保存字典数据');

  await fillTestIdInput(page, 'dict-data-form-label', options.newLabel);
  if (options.isDefault !== undefined) {
    await setSwitchChecked(page, 'dict-data-form-default', options.isDefault);
  }
  await saveAndAwaitRefresh<unknown>(page, '保存字典数据', 'PUT', 'dict/data', '界面更新字典数据');

  const refreshRespPromise = page.waitForResponse(
    (resp) => resp.url().includes('/admin/system/dict/data/page') && resp.request().method() === 'GET',
  );
  await page.getByTestId('dict-refresh-cache-btn').first().click();
  await unwrapResultResponse<PageResult<DictDataItem>>(await refreshRespPromise, '刷新字典缓存列表');

  await expect(page.locator(UI_CONFIG[variant].tableBodySelector).last()).toContainText(options.newLabel);
}

/**
 * 在字典右面板通过界面删除一条字典明细项。
 *
 * @param page       Playwright 页面实例
 * @param variant    当前前端路线
 * @param dictDataId 待删明细 ID
 */
export async function deleteDictDataThroughUi(
  page: Page,
  variant: AdminWebVariant,
  dictDataId: string,
): Promise<void> {
  await visibleByTestId(page, `dict-data-delete-btn-${dictDataId}`).click();
  const deleteRespPromise = page.waitForResponse(
    (resp) =>
      resp.url().includes(`/admin/system/dict/data/${dictDataId}`) &&
      resp.request().method() === 'DELETE',
  );
  await confirmDeleteModal(page, variant);
  await unwrapResultResponse<unknown>(await deleteRespPromise, '界面删除字典数据');
}

/**
 * 导航进入 `/system/config`，校验 `sys.user.initPassword` 内置参数静态枚举标签、禁删态、键名只读锁与弱口令表单拦截。
 *
 * @param page    Playwright 页面实例
 * @param variant 当前前端路线
 * @return 查询到的 `sys.user.initPassword` 参数行详情
 */
export async function verifyBuiltinConfigGuardsThroughUi(
  page: Page,
  variant: AdminWebVariant,
): Promise<ConfigItem> {
  await navigateAndLoadGet<PageResult<ConfigItem>>(
    page,
    '系统参数',
    '/system/config',
    'sys-config-page',
    '/admin/system/config/page',
  );

  const pageResult = await filterByTestIdInput<PageResult<ConfigItem>>(
    page,
    'config-query-key',
    'sys.user.initPassword',
    '/admin/system/config/page',
  );
  const builtinRow = (pageResult.records ?? []).find(
    (item) => item.configKey === 'sys.user.initPassword',
  );
  expect(builtinRow, '系统参数页应检索到内置参数 sys.user.initPassword').toBeDefined();

  const builtinTr = page
    .locator(UI_CONFIG[variant].tableBodySelector)
    .first()
    .locator('tr', { hasText: 'sys.user.initPassword' })
    .first();
  await expect(builtinTr).toContainText('系统内置');
  await expect(visibleByTestId(page, `config-delete-btn-${builtinRow!.id}`)).toBeDisabled();

  // 打开编辑弹窗校验键名禁用、内置标签及弱口令前置拒绝
  await visibleByTestId(page, `config-edit-btn-${builtinRow!.id}`).click();
  await waitForConfirmEnabled(page, '保存参数');
  await UI_CONFIG[variant].assertBuiltinBadgeInDialog(page);

  const keyInput = await resolveInputLocator(page, 'config-form-key');
  await expect(keyInput).toBeDisabled();
  await expect(page.getByTestId('config-password-policy').last()).toBeVisible();

  await fillTestIdInput(page, 'config-form-value', '123456');
  await page.getByRole('button', { name: '保存参数' }).last().click();
  await expect(page.locator(UI_CONFIG[variant].errorItemSelector).first()).toBeVisible();

  await clickCancelButton(page);
  return builtinRow!;
}

/**
 * 通过系统参数 UI 新建业务自建参数并验证静态枚举标签渲染及后续值更新操作。
 *
 * @param page    Playwright 页面实例
 * @param variant 当前前端路线
 * @param payload 参数名、键名与初始键值
 * @return 新建参数主键 ID
 */
export async function createBusinessConfigThroughUi(
  page: Page,
  variant: AdminWebVariant,
  payload: { configName: string; configKey: string; configValue: string },
): Promise<string> {
  const currentUrl = page.url();
  if (!currentUrl.includes('/system/config')) {
    await navigateAndLoadGet<PageResult<ConfigItem>>(
      page,
      '系统参数',
      '/system/config',
      'sys-config-page',
      '/admin/system/config/page',
    );
  }

  await page.getByTestId('config-add-btn').first().click();
  await waitForConfirmEnabled(page, '保存参数');

  await fillTestIdInput(page, 'config-form-name', payload.configName);
  await fillTestIdInput(page, 'config-form-key', payload.configKey);
  await fillTestIdInput(page, 'config-form-value', payload.configValue);

  const configId = await saveAndAwaitRefresh<string>(page, '保存参数', 'POST', 'config', '界面新增系统参数');

  await filterByTestIdInput<PageResult<ConfigItem>>(
    page,
    'config-query-key',
    payload.configKey,
    '/admin/system/config/page',
  );
  const createdTr = page
    .locator(UI_CONFIG[variant].tableBodySelector)
    .first()
    .locator('tr', { hasText: payload.configKey })
    .first();
  await expect(createdTr).toContainText('业务自建');
  return configId;
}

/**
 * 通过系统参数 UI 修改参数键值并保存生效（用于触发 Redis 缓存驱逐或脱敏审计日志）。
 *
 * @param page     Playwright 页面实例
 * @param configId 参数主键 ID
 * @param newValue 新参数键值
 */
export async function updateConfigValueThroughUi(
  page: Page,
  configId: string,
  newValue: string,
): Promise<void> {
  await visibleByTestId(page, `config-edit-btn-${configId}`).click();
  await waitForConfirmEnabled(page, '保存参数');

  await fillTestIdInput(page, 'config-form-value', newValue);
  await saveAndAwaitRefresh<unknown>(page, '保存参数', 'PUT', 'config', '界面更新系统参数');
}
