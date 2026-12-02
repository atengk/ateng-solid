import { expect, type Page } from '@playwright/test';
import type { DeptTreeNode } from '../clients/rbac-types';
import {
  type AdminWebVariant,
  fillTestIdInput,
  filterPageByPlaceholder,
} from './admin-actions';
import {
  clickCancelButton,
  confirmDeleteModal,
  navigateAndLoadGet,
  unwrapResultResponse,
  waitForConfirmEnabled,
} from './org-ui-shared';

/**
 * 双端（`admin-web` 与 `admin-web-vben`）组织部门与岗位管理页面交互适配器。
 *
 * @author Ateng
 * @since 2026-12-01
 */

const DEPT_PARENT_TRIGGER_TESTID: Record<AdminWebVariant, string> = {
  'admin-web': 'dept-form-parent',
  'admin-web-vben': 'dept-tree-select',
};

const DROPDOWN_CONTAINER_SELECTOR: Record<AdminWebVariant, string> = {
  'admin-web': '.el-select-dropdown:visible',
  'admin-web-vben': '.ant-select-dropdown:visible',
};

// 严格定位节点自身的内容行，避免 Element Plus 父节点包裹子孙 DOM 引发误判（el-tree-select 将禁用态放在 aria-disabled）
const DISABLED_DEPT_ROW_SELECTOR: Record<AdminWebVariant, string> = {
  'admin-web': '.el-tree-node[aria-disabled="true"] > .el-tree-node__content',
  'admin-web-vben': '.ant-select-tree-treenode-disabled',
};

const SELECTABLE_DEPT_ROW_SELECTOR: Record<AdminWebVariant, string> = {
  'admin-web': '.el-tree-node:not([aria-disabled="true"]) > .el-tree-node__content',
  'admin-web-vben': '.ant-select-tree-treenode:not(.ant-select-tree-treenode-disabled)',
};

async function openDeptParentTreeDropdown(page: Page, variant: AdminWebVariant) {
  const trigger = page.getByTestId(DEPT_PARENT_TRIGGER_TESTID[variant]).last();
  await expect(trigger).toBeVisible();
  await trigger.click();

  const dropdown = page.locator(DROPDOWN_CONTAINER_SELECTOR[variant]).last();
  await expect(dropdown).toBeVisible();
  return dropdown;
}

/**
 * 在部门树响应中按部门名称深度优先查找首个匹配节点。
 *
 * @param tree     部门树响应列表
 * @param deptName 部门名称
 * @return 匹配的部门节点或 {@code undefined}
 */
export function findDeptNodeByName(
  tree: DeptTreeNode[],
  deptName: string,
): DeptTreeNode | undefined {
  for (const node of tree) {
    if (node.deptName === deptName) {
      return node;
    }
    if (node.children?.length) {
      const childHit = findDeptNodeByName(node.children, deptName);
      if (childHit) {
        return childHit;
      }
    }
  }
  return undefined;
}

/**
 * 导航到 `/system/dept` 并等待部门树列表加载完成。
 *
 * @param page Playwright 页面实例
 * @return 服务端返回的部门树列表
 */
export async function gotoDeptPageAndLoadTree(page: Page): Promise<DeptTreeNode[]> {
  return navigateAndLoadGet<DeptTreeNode[]>(
    page,
    '部门管理',
    '/system/dept',
    'dept-page,sys-dept-page',
    '/admin/system/dept/tree',
  );
}

/**
 * 在 `/system/dept` 通过界面新增顶级或下级部门并等待列表刷新。
 *
 * @param page         Playwright 页面实例
 * @param deptName     部门名称
 * @param parentDeptId 若指定则在对应父行点击“新增下级”，否则点击顶部“新增部门”
 * @param sort         排序号
 */
export async function createDeptThroughUi(
  page: Page,
  deptName: string,
  parentDeptId?: string,
  sort = 10,
): Promise<void> {
  const trigger = parentDeptId
    ? page.locator(`[data-testid="dept-add-child-btn-${parentDeptId}"]:visible`).first()
    : page.getByTestId('dept-add-btn');
  await expect(trigger).toBeVisible();
  await trigger.click();

  await waitForConfirmEnabled(page, '保存部门');
  await fillTestIdInput(page, 'dept-form-name', deptName);
  await fillTestIdInput(page, 'dept-form-sort', String(sort));

  const createPromise = page.waitForResponse(
    (resp) => resp.url().endsWith('/admin/system/dept') && resp.request().method() === 'POST',
  );
  const refreshPromise = page.waitForResponse(
    (resp) => resp.url().includes('/admin/system/dept/tree') && resp.request().method() === 'GET',
  );
  await page.getByRole('button', { name: '保存部门' }).last().click();

  await unwrapResultResponse<string>(await createPromise, '新增部门');
  await unwrapResultResponse<DeptTreeNode[]>(await refreshPromise, '刷新部门树');
}

/**
 * 打开部门编辑弹窗，逐行精确校验上级部门选择器中自身与子孙节点均呈禁用态防止自环。
 *
 * @param page          Playwright 页面实例
 * @param variant       前端路线
 * @param deptId        待编辑部门主键
 * @param disabledNames 必须在下拉树中呈禁用态的节点名称（自身及子孙）
 */
export async function verifySelfAndDescendantDisabledInDeptEdit(
  page: Page,
  variant: AdminWebVariant,
  deptId: string,
  disabledNames: string[],
): Promise<void> {
  const editBtn = page.locator(`[data-testid="dept-edit-btn-${deptId}"]:visible`).first();
  await expect(editBtn).toBeVisible();
  const detailPromise = page.waitForResponse(
    (resp) => resp.url().includes(`/admin/system/dept/${deptId}`) && resp.request().method() === 'GET',
  );
  await editBtn.click();
  await unwrapResultResponse<unknown>(await detailPromise, '加载部门详情');
  await waitForConfirmEnabled(page, '保存部门');

  const dropdown = await openDeptParentTreeDropdown(page, variant);
  for (const name of disabledNames) {
    const matchedRow = dropdown
      .locator(DISABLED_DEPT_ROW_SELECTOR[variant])
      .filter({ hasText: name })
      .first();
    await expect(matchedRow, `上级部门树行 "${name}" 必须呈独立禁用态防止自环`).toBeVisible();
    // Element Plus el-tree-select 默认折叠子节点，验证完父行禁用态后展开箭头以显式校验下级子孙行
    const expandCaret = matchedRow.locator('.el-tree-node__expand-icon:not(.is-leaf):not(.expanded)').first();
    if (await expandCaret.isVisible().catch(() => false)) {
      await expandCaret.click();
    }
  }

  await page.keyboard.press('Escape');
  await clickCancelButton(page);
}

/**
 * 在编辑部门弹窗中调整上级部门与名称并提交保存。
 *
 * @param page          Playwright 页面实例
 * @param variant       前端路线
 * @param deptId        待移动部门主键
 * @param newParentName 新上级部门显示名称
 * @param updatedName   可选更新后的部门名称
 */
export async function reparentDeptThroughUi(
  page: Page,
  variant: AdminWebVariant,
  deptId: string,
  newParentName: string,
  updatedName?: string,
): Promise<void> {
  const editBtn = page.locator(`[data-testid="dept-edit-btn-${deptId}"]:visible`).first();
  await expect(editBtn).toBeVisible();
  const detailPromise = page.waitForResponse(
    (resp) => resp.url().includes(`/admin/system/dept/${deptId}`) && resp.request().method() === 'GET',
  );
  await editBtn.click();
  await unwrapResultResponse<unknown>(await detailPromise, '加载待迁移部门详情');
  await waitForConfirmEnabled(page, '保存部门');

  const dropdown = await openDeptParentTreeDropdown(page, variant);
  const targetOption = dropdown
    .locator(SELECTABLE_DEPT_ROW_SELECTOR[variant])
    .filter({ hasText: newParentName })
    .first();
  await expect(targetOption).toBeVisible();
  await targetOption.click();

  if (updatedName) {
    await fillTestIdInput(page, 'dept-form-name', updatedName);
  }

  const updatePromise = page.waitForResponse(
    (resp) => resp.url().endsWith('/admin/system/dept') && resp.request().method() === 'PUT',
  );
  const refreshPromise = page.waitForResponse(
    (resp) => resp.url().includes('/admin/system/dept/tree') && resp.request().method() === 'GET',
  );
  await page.getByRole('button', { name: '保存部门' }).last().click();

  await unwrapResultResponse<unknown>(await updatePromise, '保存部门迁移');
  await unwrapResultResponse<DeptTreeNode[]>(await refreshPromise, '迁移后刷新部门树');
}

/**
 * 通过界面删除叶子部门并确认完成。
 *
 * @param page    Playwright 页面实例
 * @param variant 前端路线
 * @param deptId  部门主键
 */
export async function deleteDeptThroughUi(
  page: Page,
  variant: AdminWebVariant,
  deptId: string,
): Promise<void> {
  const deleteBtn = page.locator(`[data-testid="dept-delete-btn-${deptId}"]:visible`).first();
  await expect(deleteBtn).toBeVisible();
  await deleteBtn.click();

  const deletePromise = page.waitForResponse(
    (resp) => resp.url().endsWith(`/admin/system/dept/${deptId}`) && resp.request().method() === 'DELETE',
  );
  const refreshPromise = page.waitForResponse(
    (resp) => resp.url().includes('/admin/system/dept/tree') && resp.request().method() === 'GET',
  );
  await confirmDeleteModal(page, variant);
  await unwrapResultResponse<unknown>(await deletePromise, '删除部门');
  await unwrapResultResponse<DeptTreeNode[]>(await refreshPromise, '删后刷新部门树');
}

/**
 * 在 `/system/post` 执行岗位界面新增、编辑（等待列表刷新并校验表格单元格）、筛选与删除全闭环。
 *
 * @param page        Playwright 页面实例
 * @param variant     前端路线
 * @param postCode    岗位编码
 * @param postName    初始岗位名称
 * @param updatedName 编辑后的岗位名称
 */
export async function exercisePostCrudThroughUi(
  page: Page,
  variant: AdminWebVariant,
  postCode: string,
  postName: string,
  updatedName: string,
): Promise<void> {
  await navigateAndLoadGet<unknown>(
    page,
    '岗位管理',
    '/system/post',
    'sys-post-page',
    '/admin/system/post/page',
  );

  // 1. 新增岗位
  await page.getByTestId('post-add-btn').click();
  await waitForConfirmEnabled(page, '保存岗位');
  await fillTestIdInput(page, 'post-form-code', postCode);
  await fillTestIdInput(page, 'post-form-name', postName);
  await fillTestIdInput(page, 'post-form-sort', '18');
  await fillTestIdInput(page, 'post-form-remark', `${postCode} E2E 备注`);

  const createPromise = page.waitForResponse(
    (resp) => resp.url().endsWith('/admin/system/post') && resp.request().method() === 'POST',
  );
  await page.getByRole('button', { name: '保存岗位' }).last().click();
  const postId = String(await unwrapResultResponse<string>(await createPromise, '新增岗位'));

  // 2. 按编码筛选后打开编辑弹窗改名并等待列表刷新
  const pageData = await filterPageByPlaceholder<{ records: Array<{ id: string; postName: string }> }>(
    page,
    '请输入岗位编码',
    postCode,
    '/admin/system/post/page',
  );
  expect(pageData.records.some((r) => r.id === postId)).toBe(true);

  const editBtn = page.locator(`[data-testid="post-edit-btn-${postId}"]:visible`).first();
  await expect(editBtn).toBeVisible();
  const detailPromise = page.waitForResponse(
    (resp) => resp.url().includes(`/admin/system/post/${postId}`) && resp.request().method() === 'GET',
  );
  await editBtn.click();
  await unwrapResultResponse<unknown>(await detailPromise, '加载岗位详情');
  await waitForConfirmEnabled(page, '保存岗位');

  await fillTestIdInput(page, 'post-form-name', updatedName);
  const updatePromise = page.waitForResponse(
    (resp) => resp.url().endsWith('/admin/system/post') && resp.request().method() === 'PUT',
  );
  const refreshAfterUpdate = page.waitForResponse(
    (resp) => resp.url().includes('/admin/system/post/page') && resp.request().method() === 'GET',
  );
  await page.getByRole('button', { name: '保存岗位' }).last().click();
  await unwrapResultResponse<unknown>(await updatePromise, '更新岗位');
  await unwrapResultResponse<unknown>(await refreshAfterUpdate, '更新后刷新岗位分页');

  const tableCell = page
    .locator('.vxe-table--main-wrapper .vxe-table--body, .el-table__body')
    .filter({ hasText: updatedName })
    .first();
  await expect(tableCell).toBeVisible();

  // 3. 删除岗位完成 UI 闭环
  const deleteBtn = page.locator(`[data-testid="post-delete-btn-${postId}"]:visible`).first();
  await expect(deleteBtn).toBeVisible();
  await deleteBtn.click();

  const deletePromise = page.waitForResponse(
    (resp) => resp.url().includes(`/admin/system/post/${postId}`) && resp.request().method() === 'DELETE',
  );
  await confirmDeleteModal(page, variant);
  await unwrapResultResponse<unknown>(await deletePromise, '删除岗位');
}
