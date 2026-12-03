import { expect, type Page } from '@playwright/test';
import type { AdminProfileResponse, ResultEnvelope, RouteMenuResponse } from '../clients/api-client';
import type { MenuTreeNode } from '../clients/rbac-types';
import {
  assertAdminProfileExtOff,
  assertMenuTreePureKernelExtOff,
} from '../core/extension-off-rules';
import { toKebabIconName } from '../core/org-rbac-rules';
import {
  type AdminWebVariant,
  assertLoginExtOffUiClean,
  fillTestIdInput,
  filterPageByPlaceholder,
  resolveInputLocator,
  waitForLoginConfigResponse,
} from './admin-actions';
import type { LoginCredentials } from './auth-actions';
import {
  clickCancelButton,
  navigateAndLoadGet,
  selectDropdownOption,
  unwrapResultResponse,
  waitForConfirmEnabled,
} from './org-ui-shared';
import { SIDEBAR_CONTAINER_SELECTOR } from './tenant-actions';

/**
 * 双端（`admin-web` 与 `admin-web-vben`）菜单图标双向兼容、零菜单 `/403` 退出及角色与自定数据权限界面动作适配层。
 *
 * @author Ateng
 * @since 2026-12-01
 */

interface TreeSelectors {
  row: string;
  checkbox: string;
  checked: string;
  indeterminate: string;
}

const MENU_TREE_SELECTORS: Record<AdminWebVariant, TreeSelectors> = {
  'admin-web': {
    row: '.el-tree-node',
    checkbox: '.el-checkbox',
    checked: '> .el-tree-node__content .el-checkbox.is-checked',
    indeterminate: '> .el-tree-node__content .el-checkbox__input.is-indeterminate',
  },
  'admin-web-vben': {
    row: '.ant-tree-treenode',
    checkbox: '.ant-tree-checkbox',
    checked: '.ant-tree-checkbox-checked',
    indeterminate: '.ant-tree-checkbox-indeterminate',
  },
};

const DATA_SCOPE_DEPT_CHECKBOX_SELECTOR: Record<AdminWebVariant, { row: string; box: string }> = {
  'admin-web': { row: '.el-tree-node__content', box: '.el-checkbox' },
  'admin-web-vben': { row: '.ant-tree-treenode', box: '.ant-tree-checkbox' },
};

const LOGOUT_REDIRECT_PATHS: Record<AdminWebVariant, string> = {
  'admin-web': '/login',
  'admin-web-vben': '/auth/login',
};

/**
 * 在菜单树响应中按标题查找首个匹配节点。
 *
 * @param tree  菜单树列表
 * @param title 菜单标题
 * @return 匹配的菜单节点或 {@code undefined}
 */
export function findMenuNodeByTitle(tree: MenuTreeNode[], title: string): MenuTreeNode | undefined {
  for (const node of tree) {
    if (node.title === title) {
      return node;
    }
    if (node.children?.length) {
      const childHit = findMenuNodeByTitle(node.children, title);
      if (childHit) {
        return childHit;
      }
    }
  }
  return undefined;
}

/**
 * 导航（或同页重载）到 `/system/menu` 并加载最新菜单树列表。
 *
 * @param page Playwright 页面实例
 * @return 服务端返回的菜单树列表
 */
export async function gotoMenuPageAndLoadTree(page: Page): Promise<MenuTreeNode[]> {
  return navigateAndLoadGet<MenuTreeNode[]>(
    page,
    '菜单管理',
    '/system/menu',
    'sys-menu-page',
    '/admin/system/menu/tree',
  );
}

/**
 * 导航（或同页重载）到 `/system/role` 并等待角色分页数据加载完成。
 *
 * @param page Playwright 页面实例
 */
export async function gotoRolePageAndWait(page: Page): Promise<void> {
  await navigateAndLoadGet<unknown>(
    page,
    '角色管理',
    '/system/role',
    'sys-role-page',
    '/admin/system/role/page',
  );
}

/**
 * 在菜单抽屉内按当前前端路线选择线性图标（支持双向兼容格式校验）。
 *
 * @param page       Playwright 页面实例
 * @param variant    前端路线
 * @param pascalIcon 目标 Element Plus PascalCase 图标名（如 `Compass`、`Stopwatch`）
 */
export async function selectMenuIconThroughUi(
  page: Page,
  variant: AdminWebVariant,
  pascalIcon: string,
): Promise<void> {
  if (variant === 'admin-web-vben') {
    const kebab = toKebabIconName(pascalIcon);
    const input = page.getByTestId('menu-icon-input').last();
    await expect(input).toBeVisible();
    await input.click();

    const searchInput = page.getByTestId('menu-icon-search-input').last();
    await expect(searchInput).toBeVisible();
    await searchInput.fill(kebab);

    const optionBtn = page.getByTestId(`menu-icon-option-${kebab}`).last();
    await expect(optionBtn).toBeVisible();
    await optionBtn.click();
    return;
  }

  const triggerWrapper = page.getByTestId('menu-form-icon').last();
  await expect(triggerWrapper).toBeVisible();
  await triggerWrapper.locator('.at-icon-select__trigger').click();

  const popper = page.locator('.at-icon-select__popper:visible').last();
  await expect(popper).toBeVisible();
  await popper.locator('.at-icon-select__search input').first().fill(pascalIcon);

  const item = popper.locator('.at-icon-select__item').first();
  await expect(item).toBeVisible();
  await item.click();
}

/**
 * 在 `/system/menu` 创建目录（`M`）或子页面菜单（`C`）。
 *
 * @param page    Playwright 页面实例
 * @param variant 前端路线
 * @param input   菜单表单参数
 * @return 新建菜单主键
 */
export async function createMenuWithIconThroughUi(
  page: Page,
  variant: AdminWebVariant,
  input: {
    parentMenuId?: string;
    menuType: 'M' | 'C';
    title: string;
    iconPascal: string;
    path: string;
    routeName?: string;
    component?: string;
  },
): Promise<string> {
  const trigger = input.parentMenuId
    ? page.locator(`[data-testid="menu-add-child-btn-${input.parentMenuId}"]:visible`).first()
    : page.getByTestId('menu-add-btn');
  await expect(trigger).toBeVisible();
  await trigger.click();
  await waitForConfirmEnabled(page, '保存菜单');

  const typeGroup = page.getByTestId('menu-form-type').last();
  await expect(typeGroup).toBeVisible();
  await typeGroup.getByText(input.menuType === 'M' ? '目录' : '菜单', { exact: true }).click();

  await fillTestIdInput(page, 'menu-form-title', input.title);
  await selectMenuIconThroughUi(page, variant, input.iconPascal);
  await fillTestIdInput(page, 'menu-form-path', input.path);

  if (input.menuType === 'C') {
    if (input.routeName) {
      await fillTestIdInput(page, 'menu-form-name', input.routeName);
    }
    if (input.component) {
      await fillTestIdInput(page, 'menu-form-component', input.component);
    }
  }

  const createPromise = page.waitForResponse(
    (resp) => resp.url().endsWith('/admin/system/menu') && resp.request().method() === 'POST',
  );
  const treePromise = page.waitForResponse(
    (resp) => resp.url().includes('/admin/system/menu/tree') && resp.request().method() === 'GET',
  );
  const routesPromise = page.waitForResponse(
    (resp) => resp.url().includes('/admin/auth/routes') && resp.request().method() === 'GET',
  );
  await page.getByRole('button', { name: '保存菜单' }).last().click();

  const id = String(await unwrapResultResponse<string>(await createPromise, '创建菜单'));
  await unwrapResultResponse<MenuTreeNode[]>(await treePromise, '刷新菜单树');
  await unwrapResultResponse<unknown>(await routesPromise, '创建后刷新侧栏路由');
  return id;
}

/**
 * 在 `/system/menu` 打开已有菜单编辑抽屉，校验回显原始图标值并可选更换图标或标题后保存。
 *
 * @param page                 Playwright 页面实例
 * @param variant              前端路线
 * @param menuId               待编辑菜单主键
 * @param expectedOriginalIcon 抽屉回显的原始图标字段值
 * @param nextIconPascal       若提供则选中更换为新 PascalCase 图标
 * @param nextTitle            可选更新标题
 */
export async function editMenuThroughUi(
  page: Page,
  variant: AdminWebVariant,
  menuId: string,
  expectedOriginalIcon: string,
  nextIconPascal?: string,
  nextTitle?: string,
): Promise<void> {
  const editBtn = page.locator(`[data-testid="menu-edit-btn-${menuId}"]:visible`).first();
  await expect(editBtn).toBeVisible();
  const detailPromise = page.waitForResponse(
    (resp) => resp.url().includes(`/admin/system/menu/${menuId}`) && resp.request().method() === 'GET',
  );
  await editBtn.click();
  await unwrapResultResponse<unknown>(await detailPromise, '加载菜单详情');
  await waitForConfirmEnabled(page, '保存菜单');

  const originalInput =
    variant === 'admin-web-vben'
      ? page.getByTestId('menu-icon-input').last()
      : page.getByTestId('menu-form-icon').last().locator('input');
  await expect(originalInput).toHaveValue(expectedOriginalIcon);

  if (nextTitle) {
    await fillTestIdInput(page, 'menu-form-title', nextTitle);
  }
  if (nextIconPascal) {
    await selectMenuIconThroughUi(page, variant, nextIconPascal);
  }

  const updatePromise = page.waitForResponse(
    (resp) => resp.url().endsWith('/admin/system/menu') && resp.request().method() === 'PUT',
  );
  const treePromise = page.waitForResponse(
    (resp) => resp.url().includes('/admin/system/menu/tree') && resp.request().method() === 'GET',
  );
  const routesPromise = page.waitForResponse(
    (resp) => resp.url().includes('/admin/auth/routes') && resp.request().method() === 'GET',
  );
  await page.getByRole('button', { name: '保存菜单' }).last().click();

  await unwrapResultResponse<unknown>(await updatePromise, '更新菜单');
  await unwrapResultResponse<MenuTreeNode[]>(await treePromise, '更新后刷新菜单树');
  await unwrapResultResponse<unknown>(await routesPromise, '更新后刷新侧栏路由');
}

/**
 * 断言菜单列表行（含双端 SVG 几何签名采集）及左侧导航侧栏已渲染指定目录/子菜单的非空 SVG 图标。
 *
 * @param page                     Playwright 页面实例
 * @param variant                  前端路线
 * @param dirTitle                 上级目录名称
 * @param childTitle               子菜单名称
 * @param childPath                子菜单路由路径（`admin-web` 用作 `sidebar-item-${path}` 锚点）
 * @param expectedPascal           期望的 PascalCase 图标名
 * @param previousSvgToDifferFrom  可选上一状态 SVG 内部图形串；传入时轮询等待新图标完成 DOM 重绘
 * @return 侧栏图标 SVG 路径几何签名（用于验证更换图标前后确实渲染了不同向量图形而非兜底图标）
 */
export async function assertMenuIconRenderedInListAndSidebar(
  page: Page,
  variant: AdminWebVariant,
  dirTitle: string,
  childTitle: string,
  childPath: string,
  expectedPascal: string,
  previousSvgToDifferFrom?: string,
): Promise<string> {
  const expectedKebab = toKebabIconName(expectedPascal);
  if (variant === 'admin-web-vben') {
    await expect(page.locator(`[data-resolved-icon="ep:${expectedKebab}"]`).first()).toBeVisible();
  } else {
    const tableRow = page.locator('.el-table__body tr').filter({ hasText: childTitle }).first();
    await expect(tableRow).toBeVisible();
    await expect(tableRow.locator('svg').first()).toBeVisible();
  }

  const sidebar = page.locator(SIDEBAR_CONTAINER_SELECTOR).first();
  const dirEntry = sidebar.getByText(dirTitle, { exact: true }).first();
  await expect(dirEntry).toBeVisible();

  const childItem =
    variant === 'admin-web'
      ? page.getByTestId(`sidebar-item-${childPath}`)
      : sidebar.getByRole('menuitem').filter({ hasText: childTitle }).first();

  if (!(await childItem.isVisible().catch(() => false))) {
    await dirEntry.click();
  }
  await expect(childItem).toBeVisible();
  const childSvg = childItem.locator('svg').first();
  await expect(childSvg).toBeVisible();

  if (previousSvgToDifferFrom !== undefined) {
    await expect
      .poll(async () => childSvg.evaluate((el) => el.innerHTML), { timeout: 10_000 })
      .not.toBe(previousSvgToDifferFrom);
  }
  return childSvg.evaluate((el) => el.innerHTML);
}

/**
 * 使用零菜单权限测试账号登录：按前端路线严格校验 `/403` 无死锁收敛态与退出回跳登录页。
 *
 * @param page        Playwright 页面实例
 * @param variant     当前前端路线（决定直跳 `/403` 与退出跳转目标校验边界）
 * @param baseUrl     当前端基地址（来自 {@code e2eConfig}）
 * @param credentials 零菜单用户凭据
 */
export async function verifyZeroMenuForbiddenLogout(
  page: Page,
  variant: AdminWebVariant,
  baseUrl: string,
  credentials: LoginCredentials,
): Promise<void> {
  const origin = new URL(baseUrl).origin;
  await waitForLoginConfigResponse(page, () => page.goto(`${origin}/login`));
  await assertLoginExtOffUiClean(page);

  const usernameInput = await resolveInputLocator(page, 'login-username-input');
  await usernameInput.fill(credentials.username);
  const passwordInput = await resolveInputLocator(page, 'login-password-input');
  await passwordInput.fill(credentials.password);

  const infoPromise = page.waitForResponse(
    (resp) => resp.url().includes('/admin/auth/info') && resp.request().method() === 'GET',
  );
  const routesPromise = page.waitForResponse(
    (resp) => resp.url().includes('/admin/auth/routes') && resp.request().method() === 'GET',
  );
  await page.getByTestId('login-submit-btn').click();
  const [infoResp, routesResp] = await Promise.all([infoPromise, routesPromise]);
  expect(infoResp.status()).toBe(200);
  const infoEnvelope = (await infoResp.json()) as ResultEnvelope<AdminProfileResponse>;
  expect(infoEnvelope.code).toBe(200);
  assertAdminProfileExtOff(infoEnvelope.data, `${variant} 零菜单账号 /admin/auth/info`);

  expect(routesResp.status()).toBe(200);
  const routesEnvelope = (await routesResp.json()) as ResultEnvelope<RouteMenuResponse[]>;
  expect(routesEnvelope.code).toBe(200);
  expect(Array.isArray(routesEnvelope.data)).toBe(true);
  expect(routesEnvelope.data).toHaveLength(0);
  assertMenuTreePureKernelExtOff(routesEnvelope.data, `${variant} 零菜单账号 /admin/auth/routes`, {
    allowEmpty: true,
  });

  if (variant === 'admin-web-vben') {
    await page.waitForURL((url) => url.pathname === '/403', { timeout: 15_000 });
  } else {
    await page.waitForURL((url) => url.pathname === '/dashboard', { timeout: 15_000 });
    await page.goto(`${origin}/system/user`);
    await page.waitForURL((url) => url.pathname === '/403', { timeout: 15_000 });
  }

  const logoutBtn = page.getByTestId('forbidden-logout-btn');
  await expect(logoutBtn).toBeVisible();
  await logoutBtn.click();
  const expectedLogoutPath = LOGOUT_REDIRECT_PATHS[variant];
  await page.waitForURL((url) => url.pathname === expectedLogoutPath, { timeout: 15_000 });
}

/**
 * 在 `/system/role` 校验编辑抽屉仅勾选授权叶子节点、保留编码输入阻断及内置 `super_admin` 禁用态。
 *
 * @param page    Playwright 页面实例
 * @param variant 前端路线
 * @param params  待检验目标角色与节点标题集合
 */
export async function verifyRoleUiGuardsAndLeafEcho(
  page: Page,
  variant: AdminWebVariant,
  params: {
    superAdminRoleId: string;
    roleId: string;
    roleName: string;
    checkedLeafTitle: string;
    halfParentTitle: string;
    uncheckedLeafTitle: string;
  },
): Promise<void> {
  await gotoRolePageAndWait(page);

  // 1. 校验编辑抽屉仅勾选授权叶子，父目录呈半选，同级未授权叶子未勾选
  await filterPageByPlaceholder<{ records: Array<{ id: string }> }>(
    page,
    '请输入角色名称',
    params.roleName,
    '/admin/system/role/page',
  );

  const editBtn = page.locator(`[data-testid="role-edit-btn-${params.roleId}"]:visible`).first();
  await expect(editBtn).toBeVisible();
  const detailPromise = page.waitForResponse(
    (resp) => resp.url().includes(`/admin/system/role/${params.roleId}`) && resp.request().method() === 'GET',
  );
  await editBtn.click();
  await unwrapResultResponse<unknown>(await detailPromise, '加载角色详情');

  const expandBtn = page.getByTestId('role-menu-expand-btn').last();
  if ((await expandBtn.textContent())?.includes('展开全部')) {
    await expandBtn.click();
  }

  const selectors = MENU_TREE_SELECTORS[variant];
  const tree = page.getByTestId('role-form-menu-tree').last();
  await expect(tree).toBeVisible();

  const leafNode = tree.locator(selectors.row).filter({ hasText: params.checkedLeafTitle }).last();
  await expect(leafNode.locator(selectors.checked)).toBeVisible();
  const parentNode = tree.locator(selectors.row).filter({ hasText: params.halfParentTitle }).first();
  await expect(parentNode.locator(selectors.indeterminate)).toBeVisible();
  const siblingNode = tree.locator(selectors.row).filter({ hasText: params.uncheckedLeafTitle }).last();
  await expect(siblingNode.locator(selectors.checked)).toHaveCount(0);

  await clickCancelButton(page);

  // 2. 校验保留编码 super_admin 前端表单校验拦截
  await page.getByTestId('role-add-btn').click();
  await waitForConfirmEnabled(page, '保存角色');
  await fillTestIdInput(page, 'role-form-name', 'e2e_保留编码阻断');
  await fillTestIdInput(page, 'role-form-key', 'super_admin');
  await page.getByRole('button', { name: '保存角色' }).last().click();
  await expect(page.getByText('禁止使用保留角色编码 super_admin 或 admin')).toBeVisible();
  await clickCancelButton(page);

  // 3. 校验 super_admin 内置保护标识与操作/状态开关禁用态
  await page.getByPlaceholder('请输入角色名称').first().fill('');
  await filterPageByPlaceholder<{ records: Array<{ id: string }> }>(
    page,
    '请输入角色编码',
    'super_admin',
    '/admin/system/role/page',
  );
  await expect(page.getByTestId(`role-builtin-badge-${params.superAdminRoleId}`).first()).toBeVisible();
  await expect(page.getByTestId(`role-edit-btn-${params.superAdminRoleId}`).first()).toBeDisabled();
  await expect(page.getByTestId(`role-scope-btn-${params.superAdminRoleId}`).first()).toBeDisabled();
  await expect(page.getByTestId(`role-delete-btn-${params.superAdminRoleId}`).first()).toBeDisabled();
  const statusControl = page
    .locator(
      `button[data-testid="role-status-switch-${params.superAdminRoleId}"], [data-testid="role-status-switch-${params.superAdminRoleId}"] input`,
    )
    .first();
  await expect(statusControl).toBeDisabled();
}

/**
 * 在 `/system/role` 通过数据权限弹窗校验 `CUSTOM` 空部门前端阻断提示并分配指定自定部门范围。
 *
 * @param page    Playwright 页面实例
 * @param variant 前端路线
 * @param params  角色及目标勾选部门名称集合
 */
export async function assignCustomDataScopeThroughUi(
  page: Page,
  variant: AdminWebVariant,
  params: {
    roleId: string;
    roleName: string;
    deptNames: string[];
  },
): Promise<void> {
  await filterPageByPlaceholder<{ records: Array<{ id: string }> }>(
    page,
    '请输入角色名称',
    params.roleName,
    '/admin/system/role/page',
  );

  const scopeBtn = page.locator(`[data-testid="role-scope-btn-${params.roleId}"]:visible`).first();
  await expect(scopeBtn).toBeVisible();
  const detailPromise = page.waitForResponse(
    (resp) => resp.url().includes(`/admin/system/role/${params.roleId}`) && resp.request().method() === 'GET',
  );
  await scopeBtn.click();
  await unwrapResultResponse<unknown>(await detailPromise, '加载角色数据权限详情');
  await waitForConfirmEnabled(page, '保存权限');

  await selectDropdownOption(page, variant, 'role-data-scope-select', '自定部门数据权限');

  // 1. 校验未勾选自定部门直接保存时展示前端阻断提示
  await page.getByRole('button', { name: '保存权限' }).last().click();
  await expect(page.getByTestId('role-data-scope-error').last()).toBeVisible();

  const deptTree = page.getByTestId('role-data-scope-dept-tree').last();
  await expect(deptTree).toBeVisible();
  const expandBtn = page.getByTestId('role-dept-expand-btn').last();
  if ((await expandBtn.textContent())?.includes('展开全部')) {
    await expandBtn.click();
  }

  // 2. 勾选目标部门并保存提交
  const deptSel = DATA_SCOPE_DEPT_CHECKBOX_SELECTOR[variant];
  for (const deptName of params.deptNames) {
    const checkbox = deptTree.locator(deptSel.row).filter({ hasText: deptName }).first().locator(deptSel.box);
    await expect(checkbox).toBeVisible();
    await checkbox.click();
  }

  const savePromise = page.waitForResponse(
    (resp) =>
      resp.url().includes(`/admin/system/role/${params.roleId}/data-scope`) &&
      resp.request().method() === 'PUT',
  );
  await page.getByRole('button', { name: '保存权限' }).last().click();

  await unwrapResultResponse<unknown>(await savePromise, '保存自定数据权限');
}
