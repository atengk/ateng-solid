import { expect, type Locator, type Page } from '@playwright/test';
import type {
  AdminLoginResponse,
  AdminProfileResponse,
  PageResult,
  RouteMenuResponse,
} from '../clients/api-client';
import type {
  MessageChannelDetailVO,
  MessageChannelTestResultVO,
  MessageChannelType,
  MessageContentType,
  MessageLogDetailVO,
  MessageSendResult,
  MessageTemplateDetailVO,
  MessageTemplatePreviewVO,
  MessageTemplateVariableSchema,
} from '../clients/ext-message-api-client';
import {
  assertAdminProfileExtMessageOn,
  assertChannelDetailZeroPlaintext,
  assertMenuTreeHasMessage,
  assertRecipientUsersZeroPii,
} from '../core/ext-message-rules';
import {
  assertLoginExtOffUiClean,
  fillTestIdInput,
  navigateMenuOrUrl,
  resolveInputLocator,
  waitForLoginConfigResponse,
  type AdminWebVariant,
} from './admin-actions';
import { selectDropdownOption, unwrapResultResponse } from './org-ui-shared';

/**
 * `ext-message` 多通道消息中心双轨管理端（`admin-web` 与 `admin-web-vben`）浏览器交互动作器：
 * 封装渠道创建/留空编辑/试发、模板声明与权威 `<iframe sandbox="">` 预览、零 PII 内部选人混发、
 * 以及失败台账详情与不可变重发闭环 UI 验收操作。
 *
 * @author Ateng
 * @since 2026-12-13
 */

export type MessageTabKey = 'channels' | 'templates' | 'logs';

export interface MessageLoginUiResult {
  auth: AdminLoginResponse;
  profile: AdminProfileResponse;
  routes: RouteMenuResponse[];
}

const CHANNEL_TYPE_LABELS: Record<MessageChannelType, string> = {
  WECOM: '企业微信机器人',
  DINGTALK: '钉钉机器人',
  FEISHU: '飞书机器人',
  SMS: '云短信',
  EMAIL: '电子邮件',
};

const CONTENT_TYPE_LABELS: Record<MessageContentType, string> = {
  TEXT: '纯文本',
  MARKDOWN: 'Markdown',
  CARD: '交互卡片',
  HTML: 'HTML 富文本',
};

const TAB_TABLE_TEST_ID: Record<MessageTabKey, string> = {
  channels: 'message-channel-table',
  templates: 'message-template-table',
  logs: 'message-log-table',
};

const CONFIRM_MODAL_BTN_SELECTOR: Record<AdminWebVariant, string> = {
  'admin-web': '.el-message-box__btns button',
  'admin-web-vben': '.ant-modal-confirm button',
};

function visibleByTestId(page: Page, testId: string): Locator {
  return page.getByTestId(testId).locator('visible=true').first();
}

async function setSwitchState(
  page: Page,
  testId: string,
  desiredChecked: boolean,
): Promise<void> {
  const host = page.getByTestId(testId).last();
  await expect(host).toBeVisible({ timeout: 10_000 });
  const isChecked = await host.evaluate((el) => {
    const aria = el.getAttribute('aria-checked');
    if (aria === 'true' || aria === 'false') {
      return aria === 'true';
    }
    if (el.classList.contains('is-checked') || el.classList.contains('ant-switch-checked')) {
      return true;
    }
    const input = el.querySelector<HTMLInputElement>('input[type="checkbox"]');
    return Boolean(input?.checked);
  });
  if (isChecked !== desiredChecked) {
    await host.click();
  }
}

async function confirmMessageModal(
  page: Page,
  variant: AdminWebVariant,
  buttonPattern: RegExp,
): Promise<void> {
  const confirmBtn = page
    .locator(CONFIRM_MODAL_BTN_SELECTOR[variant])
    .filter({ hasText: buttonPattern })
    .last();
  await expect(confirmBtn).toBeVisible({ timeout: 10_000 });
  await confirmBtn.click();
}

async function closeVisibleDrawerByTestId(page: Page, contentTestId: string): Promise<void> {
  const content = page.getByTestId(contentTestId).last();
  if (!(await content.isVisible().catch(() => false))) {
    return;
  }
  const drawerRoot = content
    .locator(
      'xpath=ancestor::*[contains(concat(" ", normalize-space(@class), " "), " el-drawer ") or contains(concat(" ", normalize-space(@class), " "), " ant-drawer-content ") or @role="dialog"][1]',
    )
    .last();
  const footerCloseBtn = drawerRoot
    .locator('button')
    .filter({ hasText: /^\s*(?:取\s*消|关\s*闭|Cancel|Close)\s*$/i })
    .first();
  const headerCloseBtn = drawerRoot
    .locator('.el-drawer__close-btn, .ant-drawer-close, button[aria-label="Close"]')
    .first();
  if (await footerCloseBtn.isVisible().catch(() => false)) {
    await footerCloseBtn.click();
  } else if (await headerCloseBtn.isVisible().catch(() => false)) {
    await headerCloseBtn.click();
  } else {
    await page.keyboard.press('Escape');
  }
  await expect(content).not.toBeVisible({ timeout: 10_000 });
}

async function resolveTemplateEditorInput(
  page: Page,
  variant: AdminWebVariant,
): Promise<Locator> {
  if (variant === 'admin-web-vben') {
    const host = page.getByTestId('message-template-editor-textarea').last();
    await expect(host).toBeVisible({ timeout: 10_000 });
    return host;
  }
  return resolveInputLocator(page, 'message-template-editor');
}

/**
 * 通过管理台 UI 登录并校验 `ext=on` 下 `/admin/auth/info` 与 `/admin/auth/routes` 已启用 `message`。
 */
export async function loginForMessageThroughUi(
  page: Page,
  variant: AdminWebVariant,
  creds: { tenantCode?: string; username: string; password: string },
  options: { expectMessageMenu: boolean },
): Promise<MessageLoginUiResult> {
  if (page.url() && page.url() !== 'about:blank') {
    await page.evaluate(() => {
      localStorage.clear();
      sessionStorage.clear();
    });
  }
  const loginConfig = await waitForLoginConfigResponse(page, () => page.goto('/login'));
  if (loginConfig.captchaEnabled) {
    throw new Error('ext-message E2E 用例需在 SOLID_AUTH_CAPTCHA_ENABLED=false 下执行');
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

  const loginData = await unwrapResultResponse<AdminLoginResponse>(
    await loginRespPromise,
    `${variant} 登录`,
  );
  const infoData = await unwrapResultResponse<AdminProfileResponse>(
    await infoRespPromise,
    `${variant} 拉取用户信息`,
  );
  const routesData = await unwrapResultResponse<RouteMenuResponse[]>(
    await routesRespPromise,
    `${variant} 拉取动态路由`,
  );

  assertAdminProfileExtMessageOn(infoData, `${variant} /admin/auth/info`);
  if (options.expectMessageMenu) {
    assertMenuTreeHasMessage(routesData, `${variant} /admin/auth/routes`);
  }

  await expect(page).toHaveURL(/\/dashboard/, { timeout: 15_000 });
  return { auth: loginData, profile: infoData, routes: routesData };
}

/**
 * 通过侧边栏菜单或路由跳转打开 `/ext/message` 消息中心页面并等待三 Tab 与首屏渠道表就绪。
 */
export async function openMessagePageThroughUi(
  page: Page,
  variant: AdminWebVariant,
): Promise<void> {
  const channelPagePromise = page.waitForResponse(
    (resp) =>
      resp.url().includes('/admin/ext/message/channels/page') && resp.request().method() === 'GET',
  );
  await navigateMenuOrUrl(page, '消息中心', '/ext/message');
  await expect(page.getByTestId('message-page')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId('message-tabs')).toBeVisible({ timeout: 10_000 });
  await unwrapResultResponse<PageResult<unknown>>(
    await channelPagePromise,
    `${variant} 打开消息中心渠道分页`,
  );
  await expect(page.getByTestId('message-channel-table').first()).toBeVisible({ timeout: 10_000 });
}

/**
 * 切换消息中心控制台 Tab（渠道 / 模板 / 台账）并等待对应表格渲染可见。
 */
export async function switchMessageTab(page: Page, tab: MessageTabKey): Promise<void> {
  const trigger = page.getByTestId(`message-tab-${tab}`).first();
  await expect(trigger).toBeVisible({ timeout: 10_000 });
  await trigger.click();
  await expect(page.getByTestId(TAB_TABLE_TEST_ID[tab]).first()).toBeVisible({
    timeout: 15_000,
  });
}

/**
 * 刷新消息中心页面并切换到指定 Tab。
 */
export async function reloadMessageAndSwitchTab(
  page: Page,
  tab: MessageTabKey,
): Promise<void> {
  await page.reload();
  await expect(page.getByTestId('message-page')).toBeVisible({ timeout: 30_000 });
  await switchMessageTab(page, tab);
}

/**
 * 通过管理台表单创建本地 Mock 群机器人渠道（如 `DINGTALK` / `FEISHU` / `WECOM`），
 * 并校验返回载荷零明文凭据外泄。
 */
export async function createRobotChannelThroughUi(
  page: Page,
  variant: AdminWebVariant,
  input: {
    channelName: string;
    channelCode: string;
    channelType: 'WECOM' | 'DINGTALK' | 'FEISHU';
    webhookUrl: string;
    webhookSecret?: string;
    isDefault?: 0 | 1;
  },
): Promise<MessageChannelDetailVO> {
  await switchMessageTab(page, 'channels');
  const createBtn = page.getByTestId('message-channel-create-btn').first();
  await expect(createBtn).toBeVisible({ timeout: 10_000 });
  await createBtn.click();

  const drawer = page.getByTestId('message-channel-drawer').last();
  await expect(drawer).toBeVisible({
    timeout: 10_000,
  });
  await fillTestIdInput(page, 'message-channel-name-input', input.channelName);
  await fillTestIdInput(page, 'message-channel-code-input', input.channelCode);
  await selectDropdownOption(
    page,
    variant,
    'message-channel-type-select',
    CHANNEL_TYPE_LABELS[input.channelType],
  );
  await fillTestIdInput(page, 'message-channel-webhook-url-input', input.webhookUrl);
  if (input.channelType !== 'WECOM' && input.webhookSecret) {
    await fillTestIdInput(page, 'message-channel-webhook-secret-input', input.webhookSecret);
  }

  const desiredDefault = (input.isDefault ?? 1) === 1;
  const defaultSwitchHost = drawer
    .locator(
      '.el-switch:has([aria-label="设为同通道默认渠道"]), button[aria-label="设为同通道默认渠道"], [role="switch"][aria-label="设为同通道默认渠道"]',
    )
    .first();
  await expect(defaultSwitchHost).toBeVisible({ timeout: 5_000 });
  const currentDefaultChecked = await defaultSwitchHost.evaluate((el) => {
    const aria = el.getAttribute('aria-checked');
    if (aria === 'true' || aria === 'false') {
      return aria === 'true';
    }
    if (el.classList.contains('is-checked') || el.classList.contains('ant-switch-checked')) {
      return true;
    }
    const innerInput = el.querySelector<HTMLInputElement>('input[type="checkbox"]');
    return Boolean(innerInput?.checked);
  });
  if (currentDefaultChecked !== desiredDefault) {
    await defaultSwitchHost.click();
  }

  const createRespPromise = page.waitForResponse(
    (resp) =>
      resp.url().includes('/admin/ext/message/channels') &&
      !resp.url().includes('/page') &&
      !resp.url().includes('/test') &&
      resp.request().method() === 'POST',
  );
  const submitBtn = page.getByTestId('message-channel-form-submit').last();
  await expect(submitBtn).toBeEnabled();
  await submitBtn.click();

  const created = await unwrapResultResponse<MessageChannelDetailVO>(
    await createRespPromise,
    `${variant} UI 新建消息渠道`,
  );
  assertChannelDetailZeroPlaintext(
    created,
    [input.webhookUrl, input.webhookSecret ?? ''].filter(Boolean),
    `${variant} 新建渠道响应`,
  );
  await expect(page.getByTestId('message-channel-drawer').last()).not.toBeVisible({
    timeout: 10_000,
  });
  return created;
}

/**
 * 打开指定渠道编辑抽屉，验真编辑态零明文回显且留空密码后保存不覆盖库内加密凭据，
 * 并在同一抽屉内点击「测试连通性」验证实时试发写入 `is_test = 1` 审计台账。
 */
export async function editChannelLeaveSecretBlankAndTestThroughUi(
  page: Page,
  variant: AdminWebVariant,
  input: {
    channelId: string;
    channelCode: string;
    updatedName: string;
    originalSecrets: string[];
  },
): Promise<{ updated: MessageChannelDetailVO; testResult: MessageChannelTestResultVO }> {
  await switchMessageTab(page, 'channels');

  const detailPromise = page.waitForResponse(
    (resp) =>
      resp.url().includes(`/admin/ext/message/channels/${input.channelId}`) &&
      resp.request().method() === 'GET',
  );
  const editBtn =
    variant === 'admin-web-vben'
      ? visibleByTestId(page, `message-channel-edit-btn-${input.channelId}`)
      : page
          .getByTestId('message-channel-table')
          .locator('tr', { hasText: input.channelCode })
          .getByRole('button', { name: '编辑' })
          .first();
  await expect(editBtn).toBeVisible({ timeout: 10_000 });
  await editBtn.click();

  const detail = await unwrapResultResponse<MessageChannelDetailVO>(
    await detailPromise,
    `${variant} 编辑前拉取渠道详情`,
  );
  assertChannelDetailZeroPlaintext(detail, input.originalSecrets, `${variant} 渠道详情零明文`);

  await expect(page.getByTestId('message-channel-drawer').last()).toBeVisible({
    timeout: 10_000,
  });
  const urlInput = await resolveInputLocator(page, 'message-channel-webhook-url-input');
  await expect(urlInput).toHaveValue('');
  const secretInput = page.getByTestId('message-channel-webhook-secret-input').last();
  if (await secretInput.isVisible().catch(() => false)) {
    const innerSecret = await resolveInputLocator(page, 'message-channel-webhook-secret-input');
    await expect(innerSecret).toHaveValue('');
  }

  await fillTestIdInput(page, 'message-channel-name-input', input.updatedName);

  const updateRespPromise = page.waitForResponse(
    (resp) =>
      resp.url().includes(`/admin/ext/message/channels/${input.channelId}`) &&
      !resp.url().includes('/status') &&
      resp.request().method() === 'PUT',
  );
  const submitBtn = page.getByTestId('message-channel-form-submit').last();
  await expect(submitBtn).toBeEnabled();
  await submitBtn.click();

  const updated = await unwrapResultResponse<MessageChannelDetailVO>(
    await updateRespPromise,
    `${variant} 编辑渠道（留空秘钥不改）`,
  );
  expect(updated.channelName).toBe(input.updatedName);
  expect(updated.secretStatus.webhookUrlConfigured).toBe(true);
  assertChannelDetailZeroPlaintext(updated, input.originalSecrets, `${variant} 更新渠道响应`);
  await expect(page.getByTestId('message-channel-drawer').last()).not.toBeVisible({
    timeout: 10_000,
  });

  // 再次打开编辑抽屉执行连通性试发（验证留空保存后库内密文完整合并，仍可正确加签送达 Mock）
  const secondDetailPromise = page.waitForResponse(
    (resp) =>
      resp.url().includes(`/admin/ext/message/channels/${input.channelId}`) &&
      resp.request().method() === 'GET',
  );
  await editBtn.click();
  await unwrapResultResponse<MessageChannelDetailVO>(
    await secondDetailPromise,
    `${variant} 二次打开编辑抽屉执行测试`,
  );

  const testRespPromise = page.waitForResponse(
    (resp) =>
      resp.url().includes('/admin/ext/message/channels/test') &&
      resp.request().method() === 'POST',
  );
  const testBtn = page.getByTestId('message-channel-test-btn').last();
  await expect(testBtn).toBeVisible({ timeout: 10_000 });
  await testBtn.click();

  const testResult = await unwrapResultResponse<MessageChannelTestResultVO>(
    await testRespPromise,
    `${variant} 渠道连通性试发`,
  );
  expect(testResult.success, `试发失败: ${testResult.errorMessage ?? ''}`).toBe(true);
  expect(testResult.logId).toBeTruthy();
  await expect(page.getByTestId('message-channel-test-result').last()).toBeVisible({
    timeout: 10_000,
  });

  await closeVisibleDrawerByTestId(page, 'message-channel-drawer');
  return { updated, testResult };
}

/**
 * 通过模板抽屉验证未声明变量报错提示、声明变量与芯片点击插入、调用后端权威预览
 *（HTML 体裁校验 `<iframe sandbox="" referrerpolicy="no-referrer">`），并提交创建模板。
 */
export async function createTemplateVerifyPreviewThroughUi(
  page: Page,
  variant: AdminWebVariant,
  input: {
    templateName: string;
    templateCode: string;
    channelType: MessageChannelType;
    contentType: MessageContentType;
    titleTemplate?: string;
    contentTemplateBeforeChip: string;
    variableToInsertViaChip?: string;
    undeclaredCheckToken?: string;
    variables: MessageTemplateVariableSchema[];
    expectedPreviewSubstring: string;
    allowMentionAll?: 0 | 1;
  },
): Promise<{ created: MessageTemplateDetailVO; preview: MessageTemplatePreviewVO }> {
  await switchMessageTab(page, 'templates');
  const createBtn = page.getByTestId('message-template-create-btn').first();
  await expect(createBtn).toBeVisible({ timeout: 10_000 });
  await createBtn.click();

  await expect(page.getByTestId('message-template-drawer').last()).toBeVisible({
    timeout: 10_000,
  });
  await fillTestIdInput(page, 'message-template-name-input', input.templateName);
  await fillTestIdInput(page, 'message-template-code-input', input.templateCode);
  await selectDropdownOption(
    page,
    variant,
    'message-template-channel-type-select',
    CHANNEL_TYPE_LABELS[input.channelType],
  );

  if (variant === 'admin-web-vben') {
    const contentTypeBtn = page
      .getByTestId(`message-template-content-type-${input.contentType}`)
      .last();
    await expect(contentTypeBtn).toBeVisible({ timeout: 10_000 });
    await contentTypeBtn.click();
  } else {
    await selectDropdownOption(
      page,
      variant,
      'message-template-content-type-select',
      CONTENT_TYPE_LABELS[input.contentType],
    );
  }

  if (input.titleTemplate !== undefined) {
    await fillTestIdInput(page, 'message-template-title-input', input.titleTemplate);
  }

  const editorInput = await resolveTemplateEditorInput(page, variant);

  if (input.undeclaredCheckToken) {
    await editorInput.fill(`告警摘要：\${${input.undeclaredCheckToken}}`);
    await expect(page.getByTestId('message-template-var-diagnostic').last()).toBeVisible({
      timeout: 5_000,
    });
  }

  const drawer = page.getByTestId('message-template-drawer').last();
  const addVarBtn = page.getByTestId('message-template-add-var-btn').last();
  for (let i = 0; i < input.variables.length; i += 1) {
    const variable = input.variables[i];
    if (!variable) {
      continue;
    }
    await addVarBtn.click();
    const keyInput = drawer.getByLabel('变量键名').nth(i);
    await expect(keyInput).toBeVisible({ timeout: 5_000 });
    await keyInput.fill(variable.key);
    if (variable.label) {
      await drawer.getByLabel('变量中文标签').nth(i).fill(variable.label);
    }
    if (variable.exampleValue) {
      await drawer.getByLabel('变量示例值').nth(i).fill(variable.exampleValue);
    }
    if (variable.defaultValue) {
      await drawer.getByLabel('变量默认值').nth(i).fill(variable.defaultValue);
    }
  }

  await editorInput.fill(input.contentTemplateBeforeChip);
  if (input.variableToInsertViaChip) {
    const chipBtn = page
      .getByTestId(`message-template-var-chip-${input.variableToInsertViaChip}`)
      .last();
    await expect(chipBtn).toBeVisible({ timeout: 5_000 });
    await chipBtn.click();
  }

  await expect(page.getByTestId('message-template-var-diagnostic')).toHaveCount(0);

  const previewRespPromise = page.waitForResponse(
    (resp) =>
      resp.url().includes('/admin/ext/message/templates/preview') &&
      resp.request().method() === 'POST',
  );
  await page.getByTestId('message-template-preview-btn').last().click();
  const preview = await unwrapResultResponse<MessageTemplatePreviewVO>(
    await previewRespPromise,
    `${variant} 模板后端权威预览`,
  );

  if (input.contentType === 'HTML') {
    const iframe = page.getByTestId('message-template-preview-iframe').last();
    await expect(iframe).toBeVisible({ timeout: 10_000 });
    const sandboxAttr = await iframe.getAttribute('sandbox');
    const referrerpolicy = await iframe.getAttribute('referrerpolicy');
    const srcdoc = await iframe.getAttribute('srcdoc');
    expect(sandboxAttr).toBe('');
    expect(referrerpolicy).toBe('no-referrer');
    expect(srcdoc ?? '').toContain(input.expectedPreviewSubstring);
  } else {
    const pre = page.getByTestId('message-template-preview-text').last();
    await expect(pre).toBeVisible({ timeout: 10_000 });
    await expect(pre).toContainText(input.expectedPreviewSubstring);
  }

  if (input.allowMentionAll === 1) {
    const mentionAllLabel = drawer.getByText('@所有人').first();
    if (await mentionAllLabel.isVisible().catch(() => false)) {
      const switchEl = drawer.locator('.el-switch, [role="switch"]').first();
      if (await switchEl.isVisible().catch(() => false)) {
        await switchEl.click();
      }
    }
  }

  const createRespPromise = page.waitForResponse(
    (resp) =>
      resp.url().includes('/admin/ext/message/templates') &&
      !resp.url().includes('/page') &&
      !resp.url().includes('/preview') &&
      resp.request().method() === 'POST',
  );
  await page.getByTestId('message-template-form-submit').last().click();
  const created = await unwrapResultResponse<MessageTemplateDetailVO>(
    await createRespPromise,
    `${variant} 创建消息模板`,
  );
  await expect(page.getByTestId('message-template-drawer').last()).not.toBeVisible({
    timeout: 10_000,
  });
  return { created, preview };
}

/**
 * 通过管理台发送抽屉发起手动发信或试发（支持显式地址与零 PII 内部在职用户远程检索混发）。
 */
export async function sendManualMessageThroughUi(
  page: Page,
  variant: AdminWebVariant,
  input: {
    templateId: string;
    isTest: boolean;
    explicitReceiversText?: string;
    recipientSearchKeyword?: string;
    recipientUsernameToPick?: string;
    forbiddenPiiValues?: string[];
    useExampleValuesButton?: boolean;
  },
): Promise<MessageSendResult> {
  await switchMessageTab(page, 'templates');
  const sendRowBtn = visibleByTestId(page, `message-template-send-btn-${input.templateId}`);
  await expect(sendRowBtn).toBeVisible({ timeout: 10_000 });
  await sendRowBtn.click();

  const drawer = page.getByTestId('message-send-drawer').last();
  await expect(drawer).toBeVisible({ timeout: 10_000 });

  await setSwitchState(page, 'message-send-is-test-switch', input.isTest);

  if (input.explicitReceiversText) {
    await fillTestIdInput(page, 'message-send-receivers-input', input.explicitReceiversText);
  }

  if (input.recipientSearchKeyword && input.recipientUsernameToPick) {
    const userSelect = page.getByTestId('message-send-user-select').last();
    await expect(userSelect).toBeVisible({ timeout: 10_000 });
    const recipientRespPromise = page.waitForResponse(
      (resp) =>
        resp.url().includes('/admin/ext/message/recipient-users') &&
        resp.request().method() === 'GET',
    );
    await userSelect.click();
    const searchInput = userSelect.locator('input').first();
    await searchInput.fill(input.recipientSearchKeyword);
    const rawResp = await recipientRespPromise;
    const rawEnvelope = (await rawResp.json()) as { code: number; data: unknown };
    expect(rawEnvelope.code).toBe(200);
    assertRecipientUsersZeroPii(
      rawEnvelope.data,
      input.forbiddenPiiValues ?? [],
      `${variant} 发信选人网络响应`,
    );

    const dropdownOption = page
      .locator(
        variant === 'admin-web'
          ? '.el-select-dropdown:visible .el-select-dropdown__item'
          : '.ant-select-dropdown:visible .ant-select-item-option',
      )
      .filter({ hasText: input.recipientUsernameToPick })
      .first();
    await expect(dropdownOption).toBeVisible({ timeout: 10_000 });
    await dropdownOption.click();
    await page.keyboard.press('Escape');
  }

  if (input.useExampleValuesButton) {
    const fillExampleBtn = drawer.getByRole('button', { name: '填入示例值' }).first();
    if (await fillExampleBtn.isVisible().catch(() => false)) {
      await fillExampleBtn.click();
    }
  }

  const sendRespPromise = page.waitForResponse(
    (resp) =>
      resp.url().includes('/admin/ext/message/send') && resp.request().method() === 'POST',
  );
  await page.getByTestId('message-send-submit-btn').last().click();
  const result = await unwrapResultResponse<MessageSendResult>(
    await sendRespPromise,
    `${variant} 手动发信提交`,
  );
  await expect(page.getByTestId('message-send-result').last()).toBeVisible({
    timeout: 10_000,
  });

  await closeVisibleDrawerByTestId(page, 'message-send-drawer');
  return result;
}

/**
 * 断言发送记录中指定日志的重发按钮在 UI 处于不可点击（禁用或隐藏）。
 */
export async function assertLogResendButtonDisabledOrHidden(
  page: Page,
  logId: string,
): Promise<void> {
  const btn = page.getByTestId(`message-log-resend-btn-${logId}`);
  const count = await btn.count();
  if (count === 0) {
    return;
  }
  const visible = await btn.first().isVisible().catch(() => false);
  if (!visible) {
    return;
  }
  await expect(btn.first()).toBeDisabled();
}

/**
 * 在发送台账 Tab 打开指定日志详情抽屉校验摘要展示，并在可重发时点击「重发」完成不可变人工补发闭环。
 */
export async function inspectDetailAndResendLogThroughUi(
  page: Page,
  variant: AdminWebVariant,
  logId: string,
  expectedSnippetSubstring?: string,
): Promise<MessageLogDetailVO> {
  await reloadMessageAndSwitchTab(page, 'logs');

  const detailRespPromise = page.waitForResponse(
    (resp) =>
      resp.url().includes(`/admin/ext/message/logs/${logId}`) &&
      resp.request().method() === 'GET',
  );
  const detailBtn = visibleByTestId(page, `message-log-detail-btn-${logId}`);
  await expect(detailBtn).toBeVisible({ timeout: 15_000 });
  await detailBtn.click();

  await unwrapResultResponse<MessageLogDetailVO>(
    await detailRespPromise,
    `${variant} 拉取台账详情`,
  );
  await expect(page.getByTestId('message-log-detail-drawer').last()).toBeVisible({
    timeout: 10_000,
  });
  if (expectedSnippetSubstring) {
    await expect(page.getByTestId('message-log-detail-snippet').last()).toContainText(
      expectedSnippetSubstring,
    );
  }
  await closeVisibleDrawerByTestId(page, 'message-log-detail-drawer');

  const resendBtn = visibleByTestId(page, `message-log-resend-btn-${logId}`);
  await expect(resendBtn).toBeVisible({ timeout: 10_000 });
  await expect(resendBtn).toBeEnabled();
  await resendBtn.click();

  const resendRespPromise = page.waitForResponse(
    (resp) =>
      resp.url().includes(`/admin/ext/message/logs/${logId}/resend`) &&
      resp.request().method() === 'POST',
  );
  await confirmMessageModal(page, variant, /确认立即重发/);
  const resendChild = await unwrapResultResponse<MessageLogDetailVO>(
    await resendRespPromise,
    `${variant} UI 不可变重发台账`,
  );

  await reloadMessageAndSwitchTab(page, 'logs');
  await assertLogResendButtonDisabledOrHidden(page, logId);
  return resendChild;
}
