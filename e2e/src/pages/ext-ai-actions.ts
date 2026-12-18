import { expect, type Locator, type Page } from '@playwright/test';
import type { AdminLoginResponse } from '../clients/api-client';
import {
  fillTestIdInput,
  navigateMenuOrUrl,
  waitForLoginConfigResponse,
  type AdminWebVariant,
} from './admin-actions';
import { selectDropdownOption, unwrapResultResponse } from './org-ui-shared';

/**
 * `ext-ai` AI 知识库与企业助手双端（`admin-web` 与 `admin-web-vben`）UI 动作辅助层：
 * 基于对称 `data-testid` 与兼容两套组件库的页签/抽屉适配器，贯通模型管理、知识库三模管理、
 * 助手与版本化提示词双页签、智能对话流式思考链折叠与 `[1]` 引文溯源/重生成、
 * 跨租户观察态拦截告警及双层配额与只读脱敏审计界面巡检。
 *
 * @author Ateng
 * @since 2026-12-17
 */

async function closeActiveOverlay(page: Page, contentLocator?: Locator): Promise<void> {
  const elDrawerClose = page.locator('.el-drawer__close-btn:visible, .at-drawer__close-btn:visible').last();
  const elDialogClose = page.locator('.el-dialog__headerbtn:visible, .at-dialog__close-btn:visible').last();
  if (await elDrawerClose.isVisible().catch(() => false)) {
    await elDrawerClose.click({ timeout: 10_000 });
  } else if (await elDialogClose.isVisible().catch(() => false)) {
    await elDialogClose.click({ timeout: 10_000 });
  } else {
    const visibleDialog = page.locator('[role="dialog"]:visible').last();
    if (await visibleDialog.isVisible().catch(() => false)) {
      const ariaCloseBtn = visibleDialog
        .locator(
          'button[aria-label*="关闭"], button[aria-label*="Close" i], button[title="关闭"], button[title*="Close" i], .ant-modal-close, .ant-drawer-close',
        )
        .last();
      if (await ariaCloseBtn.isVisible().catch(() => false)) {
        await ariaCloseBtn.click({ timeout: 10_000 });
      } else {
        const headerCloseBtn = visibleDialog.locator(':scope > div:first-child button').last();
        if (await headerCloseBtn.isVisible().catch(() => false)) {
          await headerCloseBtn.click({ timeout: 10_000 });
        }
      }
    }
  }

  const dismissOverlay = page.locator('[data-dismissable-drawer]:visible').first();
  if (await dismissOverlay.isVisible().catch(() => false)) {
    await dismissOverlay.click({ position: { x: 20, y: 20 } }).catch(() => {});
  }
  if (
    await page
      .locator('[data-dismissable-drawer]:visible, .el-overlay.is-drawer:visible, .el-overlay-dialog:visible')
      .count()
  ) {
    await page.keyboard.press('Escape');
  }

  if (contentLocator) {
    await expect(contentLocator).toBeHidden({ timeout: 10_000 });
  }
  await expect(
    page.locator('[data-dismissable-drawer]:visible, .el-overlay.is-drawer:visible'),
  ).toHaveCount(0, { timeout: 10_000 });
}

/**
 * 面向启用 `ext-ai` 场景通过真实登录页完成认证并进入工作台（不施加 `ext=off` 断言）。
 *
 * @param page    Playwright 页面实例
 * @param variant 目标管理端形态
 * @param creds   租户编码与账号凭据
 * @return 登录响应载荷
 */
export async function loginForAiThroughUi(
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
  const loginConfig = await waitForLoginConfigResponse(page, () => page.goto('/login'));
  if (loginConfig.captchaEnabled) {
    throw new Error('ext-ai E2E 用例需在 SOLID_AUTH_CAPTCHA_ENABLED=false 下执行');
  }
  if (loginConfig.tenantEnabled && creds.tenantCode) {
    await fillTestIdInput(page, 'login-tenant-input', creds.tenantCode);
  }
  await fillTestIdInput(page, 'login-username-input', creds.username);
  await fillTestIdInput(page, 'login-password-input', creds.password);

  const loginRespPromise = page.waitForResponse(
    (resp) => resp.url().includes('/admin/auth/login') && resp.request().method() === 'POST',
  );
  await page.getByTestId('login-submit-btn').click();
  const auth = await unwrapResultResponse<AdminLoginResponse>(
    await loginRespPromise,
    `${variant} AI 中心场景登录`,
  );
  await expect(page).toHaveURL(/\/dashboard/, { timeout: 15_000 });
  await expect(page.getByTestId('dashboard-page')).toBeVisible({ timeout: 10_000 });
  return auth;
}

/**
 * 导航至「智能对话」（62100 / `/ext/ai/chat`）并等待页面与可用助手接口加载完成。
 */
export async function openExtAiChatPage(page: Page): Promise<void> {
  const availPromise = page.waitForResponse(
    (resp) =>
      resp.url().includes('/admin/ext/ai/assistants/available') && resp.request().method() === 'GET',
    { timeout: 15_000 },
  );
  await navigateMenuOrUrl(page, '智能对话', '/ext/ai/chat');
  await expect(page.getByTestId('ext-ai-chat-page')).toBeVisible({ timeout: 15_000 });
  const resp = await availPromise.catch(() => null);
  if (resp) {
    expect(resp.status()).toBe(200);
  }
}

/**
 * 导航至「知识库」（62200 / `/ext/ai/kb`）并等待分页首屏返回 200。
 */
export async function openExtAiKbPage(page: Page): Promise<void> {
  const kbPromise = page.waitForResponse(
    (resp) => resp.url().includes('/admin/ext/ai/kbs/page') && resp.request().method() === 'GET',
    { timeout: 15_000 },
  );
  await navigateMenuOrUrl(page, '知识库', '/ext/ai/kb');
  await expect(page.getByTestId('ext-ai-kb-page')).toBeVisible({ timeout: 15_000 });
  await unwrapResultResponse(await kbPromise, '加载 AI 知识库分页');
  await expect(page.getByTestId('ai-kb-table')).toBeVisible({ timeout: 10_000 });
}

/**
 * 导航至「助手与提示词」（62300 / `/ext/ai/assistant`）并等待助手分页返回 200。
 */
export async function openExtAiAssistantPage(page: Page): Promise<void> {
  const assistantPromise = page.waitForResponse(
    (resp) =>
      resp.url().includes('/admin/ext/ai/assistants/page') && resp.request().method() === 'GET',
    { timeout: 15_000 },
  );
  await navigateMenuOrUrl(page, '助手与提示词', '/ext/ai/assistant');
  await expect(page.getByTestId('ext-ai-assistant-page')).toBeVisible({ timeout: 15_000 });
  await unwrapResultResponse(await assistantPromise, '加载企业助手分页');
  await expect(page.getByTestId('ai-assistant-table')).toBeVisible({ timeout: 10_000 });
}

/**
 * 导航至「模型管理」（62400 / `/ext/ai/model`）并等待模型分页返回 200，验证表格可见与零明文密钥渲染。
 */
export async function openExtAiModelPage(
  page: Page,
  expectedModelName?: string,
  forbiddenRawSecret?: string,
): Promise<void> {
  const modelPromise = page.waitForResponse(
    (resp) => resp.url().includes('/admin/ext/ai/models/page') && resp.request().method() === 'GET',
    { timeout: 15_000 },
  );
  await navigateMenuOrUrl(page, '模型管理', '/ext/ai/model');
  await expect(page.getByTestId('ext-ai-model-page')).toBeVisible({ timeout: 15_000 });
  await unwrapResultResponse(await modelPromise, '加载 AI 模型分页');
  const table = page.getByTestId('ai-model-table');
  await expect(table).toBeVisible({ timeout: 10_000 });
  if (expectedModelName) {
    await expect(page.getByTestId('ext-ai-model-page')).toContainText(expectedModelName, {
      timeout: 10_000,
    });
  }
  if (forbiddenRawSecret) {
    const domText = await page.getByTestId('ext-ai-model-page').innerText();
    expect(domText, '模型列表界面严禁渲染任何原始明文 API Key').not.toContain(forbiddenRawSecret);
  }
}

/**
 * 导航至「配额与审计」（62500 / `/ext/ai/quota`）并等待配额策略列表加载完成。
 */
export async function openExtAiQuotaPage(page: Page): Promise<void> {
  const quotaPromise = page.waitForResponse(
    (resp) =>
      resp.url().includes('/admin/ext/ai/quotas/policies') && resp.request().method() === 'GET',
    { timeout: 15_000 },
  );
  await navigateMenuOrUrl(page, '配额与审计', '/ext/ai/quota');
  await expect(page.getByTestId('ext-ai-quota-page')).toBeVisible({ timeout: 15_000 });
  await unwrapResultResponse(await quotaPromise, '加载 AI 配额策略列表');
  await expect(page.getByTestId('ai-quota-policy-table')).toBeVisible({ timeout: 10_000 });
}

/**
 * 在「助手与提示词」页面按正则表达式兼容切换自研与 VBen 双端页签。
 */
export async function switchAssistantPageTab(
  page: Page,
  target: 'assistant' | 'prompt',
): Promise<void> {
  const root = page.getByTestId('ext-ai-assistant-page');
  if (target === 'prompt') {
    const promptPromise = page.waitForResponse(
      (resp) =>
        resp.url().includes('/admin/ext/ai/prompts/page') && resp.request().method() === 'GET',
      { timeout: 15_000 },
    );
    await root.getByRole('tab', { name: /版本化提示词/ }).click({ timeout: 10_000 });
    await unwrapResultResponse(await promptPromise, '切换至版本化提示词页签');
    await expect(page.getByTestId('ai-prompt-table')).toBeVisible({ timeout: 10_000 });
  } else {
    await root.getByRole('tab', { name: /企业助手/ }).click({ timeout: 10_000 });
    await expect(page.getByTestId('ai-assistant-table')).toBeVisible({ timeout: 10_000 });
  }
}

/**
 * 在「配额与审计」页面按正则表达式兼容切换至配额策略或只读脱敏审计页签。
 */
export async function switchQuotaPageTab(
  page: Page,
  target: 'quota' | 'audit',
): Promise<void> {
  const root = page.getByTestId('ext-ai-quota-page');
  if (target === 'audit') {
    const summaryPromise = page.waitForResponse(
      (resp) =>
        resp.url().includes('/admin/ext/ai/audit/summary') && resp.request().method() === 'GET',
      { timeout: 15_000 },
    );
    const logsPromise = page.waitForResponse(
      (resp) =>
        resp.url().includes('/admin/ext/ai/audit/logs/page') && resp.request().method() === 'GET',
      { timeout: 15_000 },
    );
    await root.getByRole('tab', { name: /只读.*审计/ }).click({ timeout: 10_000 });
    await Promise.all([
      unwrapResultResponse(await summaryPromise, '加载 AI 审计汇总'),
      unwrapResultResponse(await logsPromise, '加载 AI 审计台账'),
    ]);
    await expect(page.getByTestId('ai-audit-summary-cards')).toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId('ai-audit-table')).toBeVisible({ timeout: 10_000 });
  } else {
    await root.getByRole('tab', { name: /双层配额策略/ }).click({ timeout: 10_000 });
    await expect(page.getByTestId('ai-quota-policy-table')).toBeVisible({ timeout: 10_000 });
  }
}

/**
 * 打开指定知识库详情抽屉并依次核验「文档管理」「切片检视」「召回命中测试」三页签。
 */
export async function inspectKbDrawerSearchThroughUi(
  page: Page,
  variant: AdminWebVariant,
  kbName: string,
  searchQuery: string,
  expectedHitSnippet: string,
): Promise<void> {
  await expect(page.getByTestId('ai-kb-table')).toContainText(kbName, { timeout: 10_000 });
  const row = page.locator('[data-testid="ai-kb-table"] tr').filter({ hasText: kbName }).first();
  const detailBtnName = variant === 'admin-web-vben' ? '详情' : '管理内容';
  let detailBtn = row.getByRole('button', { name: detailBtnName });
  if ((await detailBtn.count()) === 0) {
    const rowId = await row.getAttribute('rowid');
    if (rowId) {
      detailBtn = page
        .locator(`[data-testid="ai-kb-table"] .vxe-table--fixed-right-wrapper tr[rowid="${rowId}"]`)
        .getByRole('button', { name: detailBtnName });
    } else {
      detailBtn = page
        .locator('[data-testid="ai-kb-table"]')
        .getByRole('button', { name: detailBtnName })
        .first();
    }
  }
  const docsPromise = page.waitForResponse(
    (resp) => resp.url().includes('/docs/page') && resp.request().method() === 'GET',
    { timeout: 15_000 },
  );
  await detailBtn.click({ timeout: 10_000 });
  const drawer = page.getByTestId('ai-kb-detail-drawer');
  await expect(drawer).toBeVisible({ timeout: 10_000 });
  await unwrapResultResponse(await docsPromise, '加载知识库文档列表');
  await expect(drawer.getByTestId('ai-kb-doc-table')).toBeVisible({ timeout: 10_000 });

  await drawer.getByRole('tab', { name: '召回命中测试' }).click({ timeout: 10_000 });
  await expect(drawer.getByTestId('ai-kb-search-test-input')).toBeVisible({ timeout: 10_000 });
  await drawer.getByTestId('ai-kb-search-test-input').fill(searchQuery);
  const searchRespPromise = page.waitForResponse(
    (resp) => resp.url().includes('/search-test') && resp.request().method() === 'POST',
    { timeout: 15_000 },
  );
  await drawer.getByTestId('ai-kb-search-test-btn').click({ timeout: 10_000 });
  await unwrapResultResponse(await searchRespPromise, '知识库界面召回测试');
  await expect(drawer).toContainText(expectedHitSnippet, { timeout: 10_000 });

  await closeActiveOverlay(page, drawer);
}

/**
 * 在 `/ext/ai/chat` 页面新建会话发送提问、等待流式渲染思考链与引文溯源面板、校验无 XSS `<script>` 节点并刷新回放。
 */
export async function verifyChatStreamAndCitationThroughUi(
  page: Page,
  variant: AdminWebVariant,
  options: {
    assistantName?: string;
    questionText: string;
    expectedCitationDocName: string;
    expectedSnippetFragment: string;
  },
): Promise<{ sessionId: string; assistantMessageId: string }> {
  if (options.assistantName) {
    await selectDropdownOption(page, variant, 'ai-chat-assistant-select', options.assistantName);
  }

  const newSessionBtn = page.getByTestId('ai-chat-new-session-btn');
  await expect(newSessionBtn).toBeVisible({ timeout: 10_000 });
  const createSessionPromise = page.waitForResponse(
    (resp) => resp.url().includes('/admin/ext/ai/sessions') && resp.request().method() === 'POST',
    { timeout: 15_000 },
  );
  await newSessionBtn.click({ timeout: 10_000 });
  await unwrapResultResponse(await createSessionPromise, '新建 AI 对话会话');

  const input = page.getByTestId('ai-chat-input');
  await expect(input).toBeVisible({ timeout: 10_000 });
  await input.fill(options.questionText);

  const streamRespPromise = page.waitForResponse(
    (resp) => resp.url().includes('/admin/ext/ai/chat/stream') && resp.request().method() === 'POST',
    { timeout: 30_000 },
  );
  await page.getByTestId('ai-chat-send-btn').click({ timeout: 10_000 });
  const streamResp = await streamRespPromise;
  expect(streamResp.status(), '对话流式接口应返回 HTTP 200').toBe(200);
  const headers = streamResp.headers();
  const sessionId = headers['x-ai-session-id'] ?? '';
  const streamId = headers['x-ai-stream-id'] ?? '';
  expect(streamId).toBeTruthy();
  expect(sessionId).toBeTruthy();

  // 等待停止生成按钮恢复为发送按钮，表示流式已完成收口
  await expect(page.getByTestId('ai-chat-send-btn')).toBeVisible({ timeout: 30_000 });
  const messagesBox = page.getByTestId('ai-chat-messages');
  await expect(messagesBox).toContainText('根据知识库', { timeout: 15_000 });

  // 校验页面严禁注入原始 HTML <script> 节点（XSS 防护）
  await expect(messagesBox.locator('script')).toHaveCount(0);

  // 校验思考链折叠按钮存在并可点击切换
  const reasoningToggle = page.locator('[data-testid^="ai-chat-reasoning-toggle-"]').last();
  await expect(reasoningToggle).toBeVisible({ timeout: 10_000 });
  await reasoningToggle.click({ timeout: 10_000 });

  // 校验引文面板与点击 `[1]` / 引文按钮弹出溯源抽屉
  const citationsPanel = page.locator('[data-testid^="ai-chat-citations-panel-"]').last();
  await expect(citationsPanel).toBeVisible({ timeout: 10_000 });
  const panelTestId = (await citationsPanel.getAttribute('data-testid')) ?? '';
  const assistantMessageId = panelTestId.replace('ai-chat-citations-panel-', '');
  await expect(citationsPanel).toContainText(options.expectedCitationDocName);
  await citationsPanel.locator('button').first().click({ timeout: 10_000 });

  const citationDrawerBody = page.getByTestId('ai-citation-drawer-body');
  await expect(citationDrawerBody).toBeVisible({ timeout: 10_000 });
  await expect(citationDrawerBody).toContainText(options.expectedSnippetFragment, {
    timeout: 10_000,
  });
  await closeActiveOverlay(page, citationDrawerBody);

  // 验证末尾重新生成交互
  const regenBtn = page.getByTestId('ai-chat-regenerate-btn');
  await expect(regenBtn).toBeVisible({ timeout: 10_000 });
  const regenPromise = page.waitForResponse(
    (resp) => resp.url().includes('/admin/ext/ai/chat/stream') && resp.request().method() === 'POST',
    { timeout: 30_000 },
  );
  await regenBtn.click({ timeout: 10_000 });
  expect((await regenPromise).status()).toBe(200);
  await expect(page.getByTestId('ai-chat-send-btn')).toBeVisible({ timeout: 30_000 });
  await expect(messagesBox).toContainText('根据知识库', { timeout: 15_000 });

  // 刷新页面后点击历史会话验证完整回放
  await page.reload();
  await expect(page.getByTestId('ext-ai-chat-page')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId('ai-chat-session-list')).toBeVisible({ timeout: 10_000 });
  const sessionItem =
    variant === 'admin-web-vben'
      ? page.locator('[data-testid="ai-chat-session-list"] li').first()
      : page.locator('[data-testid="ai-chat-session-list"] li button').first();
  await expect(sessionItem).toBeVisible({ timeout: 10_000 });
  await sessionItem.click({ timeout: 10_000 });
  await expect(page.getByTestId('ai-chat-messages')).toContainText('根据知识库', {
    timeout: 15_000,
  });
  await expect(page.locator('[data-testid^="ai-chat-citations-panel-"]').last()).toBeVisible({
    timeout: 10_000,
  });

  return { sessionId, assistantMessageId };
}

/**
 * 核验配额与审计页签无明文密钥且保留永久只读结构。
 */
export async function verifyAuditTabThroughUi(
  page: Page,
  expectedOperatorUsername: string,
  forbiddenPlaintexts: readonly string[],
): Promise<void> {
  await switchQuotaPageTab(page, 'audit');
  await expect(page.getByTestId('ai-audit-summary-cards')).toBeVisible({ timeout: 10_000 });
  const auditTable = page.getByTestId('ai-audit-table');
  await expect(auditTable).toBeVisible({ timeout: 10_000 });
  await expect(auditTable).toContainText(expectedOperatorUsername, { timeout: 10_000 });

  const auditPageText = await page.getByTestId('ext-ai-quota-page').innerText();
  for (const secret of forbiddenPlaintexts) {
    if (secret) {
      expect(auditPageText, '只读审计界面严禁出现敏感明文').not.toContain(secret);
    }
  }
}

/**
 * 核验超管处于跨租户观察态访问 `/ext/ai/chat` 时展示强隔离拦截提示。
 */
export async function verifyChatObserverAlertThroughUi(page: Page): Promise<void> {
  await page.goto('/ext/ai/chat');
  await expect(page.getByTestId('ext-ai-chat-page')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText(/跨租户观察/)).toBeVisible({ timeout: 10_000 });
}
