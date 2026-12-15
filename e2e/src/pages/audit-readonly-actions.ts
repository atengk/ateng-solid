import { expect, type Locator, type Page } from '@playwright/test';
import type { PageResult } from '../clients/api-client';
import type { LoginLogItem, OperLogItem } from '../clients/dict-config-audit-api-client';
import type { AdminWebVariant } from './admin-actions';
import {
  filterByTestIdInput,
  resolveTableBodyLocator,
  visibleByTestId,
} from './dict-config-audit-actions';
import { navigateAndLoadGet, unwrapResultResponse } from './org-ui-shared';

/**
 * 只读审计日志（操作日志 `/system/oper-log` 与登录日志 `/system/login-log`）双端页面动作层：
 * 验证页面严格只读无写按钮、静态枚举标签、异步真实操作人/客户端环境展示与敏感报文 `[EXCLUDED]` 脱敏渲染。
 *
 * @author Ateng
 * @since 2026-12-01
 */

const FORBIDDEN_READONLY_BTN_PATTERN = /^(新增|创建|编辑|修改|删除|清空|批量删除|导出)/;

async function assertContainerStrictlyReadOnly(container: Locator, pageName: string): Promise<void> {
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
 * 访问 `/system/oper-log`，验证严格只读界面、静态枚举标签渲染及详情抽屉客户端环境与脱敏报文展示。
 *
 * @param page    Playwright 页面实例
 * @param variant 当前前端路线
 * @param options 操作人、明文敏感串、客户端期望环境及操作类型标签
 */
export async function verifyReadOnlyOperLogThroughUi(
  page: Page,
  variant: AdminWebVariant,
  options: {
    operatorUsername: string;
    forbiddenPlaintext: string;
    expectedOperateLabel: string;
    expectedBrowser: string;
    expectedOs: string;
    expectAuditDiffExtOff?: boolean;
  },
): Promise<void> {
  const expectAuditDiffOff = options.expectAuditDiffExtOff ?? true;
  const capturedAuditDiffUrls: string[] = [];
  const auditDiffReqListener = (req: { url: () => string }): void => {
    const url = req.url();
    if (url.includes('/admin/ext/audit-diff')) {
      capturedAuditDiffUrls.push(url);
    }
  };
  if (expectAuditDiffOff) {
    page.on('request', auditDiffReqListener);
  }
  try {
    await navigateAndLoadGet<PageResult<OperLogItem>>(
      page,
      '操作日志',
      '/system/oper-log',
      'sys-oper-log-page',
      '/admin/system/log/oper/page',
    );

    const pageRoot = page.getByTestId('sys-oper-log-page').first();
    await assertContainerStrictlyReadOnly(pageRoot, '操作日志页');

    const filtered = await filterByTestIdInput<PageResult<OperLogItem>>(
      page,
      'oper-log-query-user',
      options.operatorUsername,
      '/admin/system/log/oper/page',
    );
    const targetRow = (filtered.records ?? []).find(
      (item) => item.module === '系统参数' && item.operateType === 2,
    );
    expect(targetRow, `操作日志应检索到 ${options.operatorUsername} 的修改系统参数记录`).toBeDefined();

    const matchedTr = resolveTableBodyLocator(page, variant)
      .locator('tr', { hasText: options.operatorUsername })
      .first();
    await expect(matchedTr).toContainText(options.expectedOperateLabel);
    await expect(matchedTr).toContainText('成功');

    const detailRespPromise = page.waitForResponse(
      (resp) =>
        resp.url().includes(`/admin/system/log/oper/${targetRow!.id}`) &&
        resp.request().method() === 'GET',
    );
    await visibleByTestId(page, `oper-log-detail-btn-${targetRow!.id}`).click();
    await unwrapResultResponse<OperLogItem>(await detailRespPromise, '加载操作日志详情');

    const detailBody = page.getByTestId('oper-log-detail-body').last();
    await expect(detailBody).toBeVisible();
    await expect(detailBody).toContainText(options.operatorUsername);
    await expect(detailBody).toContainText(options.expectedBrowser);
    await expect(detailBody).toContainText(options.expectedOs);

    const reqParamsPre = page.getByTestId('oper-log-req-params').last();
    await expect(reqParamsPre).toContainText('[EXCLUDED]');
    const reqText = (await reqParamsPre.textContent()) ?? '';
    expect(reqText).not.toContain(options.forbiddenPlaintext);

    if (expectAuditDiffOff) {
      await expect(page.getByTestId('audit-diff-oper-log-panel')).toHaveCount(0);
      expect(
        capturedAuditDiffUrls,
        `ext=off 打开操作日志详情抽屉严禁请求 /admin/ext/audit-diff/**，实际捕获: ${capturedAuditDiffUrls.join(', ')}`,
      ).toEqual([]);
    }

    await page.getByRole('button', { name: /关\s*闭/ }).last().click();
  } finally {
    if (expectAuditDiffOff) {
      page.off('request', auditDiffReqListener);
    }
  }
}

/**
 * 访问 `/system/login-log`，验证严格只读界面、真实操作人、浏览器/系统及成功/失败状态枚举标签渲染。
 *
 * @param page    Playwright 页面实例
 * @param variant 当前前端路线
 * @param options 登录用户名、客户端环境及可选是否核验失败日志
 */
export async function verifyReadOnlyLoginLogThroughUi(
  page: Page,
  variant: AdminWebVariant,
  options: {
    operatorUsername: string;
    expectedBrowser: string;
    expectedOs: string;
    expectFailedStatusTag?: boolean;
  },
): Promise<void> {
  await navigateAndLoadGet<PageResult<LoginLogItem>>(
    page,
    '登录日志',
    '/system/login-log',
    'sys-login-log-page',
    '/admin/system/log/login/page',
  );

  const pageRoot = page.getByTestId('sys-login-log-page').first();
  await assertContainerStrictlyReadOnly(pageRoot, '登录日志页');

  const filtered = await filterByTestIdInput<PageResult<LoginLogItem>>(
    page,
    'login-log-query-username',
    options.operatorUsername,
    '/admin/system/log/login/page',
  );
  expect((filtered.records ?? []).length).toBeGreaterThanOrEqual(
    options.expectFailedStatusTag ? 2 : 1,
  );

  const body = resolveTableBodyLocator(page, variant);
  const successTr = body
    .locator('tr', { hasText: '成功' })
    .filter({ hasText: options.operatorUsername })
    .first();
  await expect(successTr).toContainText(options.expectedBrowser);
  await expect(successTr).toContainText(options.expectedOs);

  if (options.expectFailedStatusTag) {
    const failedTr = body
      .locator('tr', { hasText: '失败' })
      .filter({ hasText: options.operatorUsername })
      .first();
    await expect(failedTr).toBeVisible();
  }
}
