import { expect, type Page, type Response } from '@playwright/test';
import type { ResultEnvelope, SolidApiClient } from '../clients/api-client';
import { RbacApiClient } from '../clients/rbac-api-client';
import type { MenuTreeNode } from '../clients/rbac-types';
import type { E2eRuntimeConfig } from '../core/config';
import { type AdminWebVariant, loginThroughUi, navigateMenuOrUrl } from './admin-actions';
import { preflightCaptchaMode } from './auth-actions';

/**
 * 组织架构与 RBAC 页面共用交互原语与会话初始化器：
 * 收敛跨端确认/取消按钮映射、响应信封解包、路由跳转刷新与超管测试上下文初始化。
 *
 * @author Ateng
 * @since 2026-12-01
 */

const DELETE_CONFIRM_BTN_SELECTOR: Record<AdminWebVariant, string> = {
  'admin-web': '.el-message-box__btns button',
  'admin-web-vben': '.ant-modal-confirm .ant-btn-dangerous, .ant-modal-confirm button',
};

const DROPDOWN_OPTION_SELECTOR: Record<AdminWebVariant, string> = {
  'admin-web': '.el-select-dropdown:visible .el-select-dropdown__item',
  'admin-web-vben': '.ant-select-dropdown:visible .ant-select-item-option',
};

/**
 * 解包 Playwright 捕获的后端响应并强制校验 HTTP `200` 与 `Result.code === 200`。
 *
 * @param resp        Playwright {@link Response} 对象
 * @param actionLabel 错误上下文动作描述
 * @return 解包后的业务数据 `data`
 */
export async function unwrapResultResponse<T>(
  resp: Response,
  actionLabel: string,
): Promise<T> {
  expect(resp.status(), `${actionLabel} HTTP 状态异常`).toBe(200);
  const envelope = (await resp.json()) as ResultEnvelope<T>;
  expect(envelope.code, `${actionLabel}失败: ${envelope.msg}`).toBe(200);
  return envelope.data;
}

/**
 * 等待弹窗/抽屉内指定保存按钮渲染并处于可提交（非 loading 禁用）状态，避免异步回填重置冲掉输入。
 *
 * @param page       Playwright 页面实例
 * @param buttonName 保存按钮文案
 */
export async function waitForConfirmEnabled(page: Page, buttonName: string): Promise<void> {
  const btn = page.getByRole('button', { name: buttonName }).last();
  await expect(btn).toBeVisible();
  await expect(btn).toBeEnabled();
}

/**
 * 兼容 Element Plus `"取消"` 与 Antdv `"取 消"` 点击关闭当前弹窗或抽屉。
 *
 * @param page Playwright 页面实例
 */
export async function clickCancelButton(page: Page): Promise<void> {
  await page.getByRole('button', { name: /取\s*消/ }).last().click();
}

/**
 * 在双端统一点击删除二次确认框中的“确认删除”按钮。
 *
 * @param page    Playwright 页面实例
 * @param variant 前端路线
 */
export async function confirmDeleteModal(page: Page, variant: AdminWebVariant): Promise<void> {
  const okBtn = page
    .locator(DELETE_CONFIRM_BTN_SELECTOR[variant])
    .filter({ hasText: '确认删除' })
    .last();
  await expect(okBtn).toBeVisible();
  await okBtn.click();
}

/**
 * 在 Element Plus 或 Antdv-Next 下拉选择器中按文本选中选项。
 *
 * @param page          Playwright 页面实例
 * @param variant       前端路线
 * @param triggerTestId 选择器 {@code data-testid}
 * @param optionText    目标选项显示文案
 */
export async function selectDropdownOption(
  page: Page,
  variant: AdminWebVariant,
  triggerTestId: string,
  optionText: string,
): Promise<void> {
  const trigger = page.getByTestId(triggerTestId).last();
  await expect(trigger).toBeVisible();
  await trigger.click();

  const optionLocator = page
    .locator(DROPDOWN_OPTION_SELECTOR[variant])
    .filter({ hasText: optionText });
  await expect(optionLocator.first()).toBeVisible();
  await optionLocator.first().click();
}

/**
 * 导航（若已位于当前路径则重载）至目标业务页，等待主容器挂载并解包首个 GET 列表/树响应。
 *
 * @param page             Playwright 页面实例
 * @param menuLabel        侧栏菜单标题
 * @param routePath        目标路由路径
 * @param pageTestId       页面根容器 {@code data-testid}（支持逗号分隔多值）
 * @param endpointFragment 待捕获的 GET 接口路径片段
 * @return 解包后的接口载荷 `data`
 */
export async function navigateAndLoadGet<T>(
  page: Page,
  menuLabel: string,
  routePath: string,
  pageTestId: string,
  endpointFragment: string,
): Promise<T> {
  const respPromise = page.waitForResponse(
    (resp) => resp.url().includes(endpointFragment) && resp.request().method() === 'GET',
  );
  if (page.url().startsWith('http') && new URL(page.url()).pathname === routePath) {
    await page.reload();
  } else {
    await navigateMenuOrUrl(page, menuLabel, routePath);
  }
  const containerSelector = pageTestId
    .split(',')
    .map((id) => `[data-testid="${id.trim()}"]`)
    .join(', ');
  await expect(page.locator(containerSelector).first()).toBeVisible();
  return unwrapResultResponse<T>(await respPromise, `加载页面 ${routePath}`);
}

/**
 * 前置检查免验证码运行态、执行超管 UI 登录并返回绑定超管会话的 API 客户端。
 *
 * @param page        Playwright 页面实例
 * @param e2eConfig   运行时配置
 * @param variant     当前测试端路线
 * @param api         未登录基础 API 客户端
 * @return 当前测试轮次唯一后缀、超管 API 客户端与专用 RBAC 客户端
 */
export async function initSuperAdminOrgContext(
  page: Page,
  e2eConfig: E2eRuntimeConfig,
  variant: AdminWebVariant,
  api: SolidApiClient,
): Promise<{
  suffix: string;
  compactSuffix: string;
  adminApi: SolidApiClient;
  rbacApi: RbacApiClient;
}> {
  if (!e2eConfig.adminPassword) {
    throw new Error('未解析到超级管理员密码，请配置 E2E_ADMIN_PASSWORD 或本地 super-admin-password');
  }
  await preflightCaptchaMode(api, false);

  const suffix = `${variant === 'admin-web-vben' ? 'vb' : 'aw'}_${Date.now().toString(36)}`;
  const compactSuffix = suffix.replaceAll(/[^A-Za-z0-9]/g, '');
  const loginData = await loginThroughUi(page, variant, {
    username: e2eConfig.adminUsername,
    password: e2eConfig.adminPassword,
    tenantCode: '000000',
  });
  const adminApi = api.withAuth(loginData.tokenValue, loginData.tenantId);
  return {
    suffix,
    compactSuffix,
    adminApi,
    rbacApi: new RbacApiClient(adminApi),
  };
}

/**
 * 在菜单树中按标题查找并断言节点必然存在。
 *
 * @param tree  菜单树列表
 * @param title 目标节点显示标题
 * @return 匹配的菜单节点
 */
export function requireMenuNode(tree: MenuTreeNode[], title: string): MenuTreeNode {
  const walk = (nodes: MenuTreeNode[]): MenuTreeNode | undefined => {
    for (const node of nodes) {
      if (node.title === title) {
        return node;
      }
      if (node.children?.length) {
        const hit = walk(node.children);
        if (hit) {
          return hit;
        }
      }
    }
    return undefined;
  };
  const found = walk(tree);
  expect(found, `未在可授权菜单树中找到节点 "${title}"`).toBeTruthy();
  return found!;
}

/**
 * 收集具备系统参数变更与只读操作/登录审计查看权限的最小菜单与按钮 ID 列表。
 *
 * @param menuTree 角色可授权菜单树
 * @return 去重后的菜单 ID 数组
 */
export function collectAuditOperatorMenuIds(menuTree: MenuTreeNode[]): string[] {
  const ids = new Set<string>();
  const configDir = requireMenuNode(menuTree, '基础配置');
  const configMenu = requireMenuNode(menuTree, '系统参数');
  const auditDir = requireMenuNode(menuTree, '审计安全');
  const operLogMenu = requireMenuNode(menuTree, '操作日志');
  const loginLogMenu = requireMenuNode(menuTree, '登录日志');

  for (const node of [configDir, configMenu, auditDir, operLogMenu, loginLogMenu]) {
    ids.add(node.id);
    for (const child of node.children ?? []) {
      if (child.menuType === 'F') {
        ids.add(child.id);
      }
    }
  }
  return [...ids];
}
