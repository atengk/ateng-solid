import { request as playwrightRequest } from '@playwright/test';
import { assertCloudInternalShellsReady } from '../../src/clients/cloud-probe-client';
import { SolidApiClient, type RouteMenuResponse } from '../../src/clients/api-client';
import { ExtMessageApiClient } from '../../src/clients/ext-message-api-client';
import { RbacApiClient, type MenuTreeNode } from '../../src/clients/rbac-api-client';
import { TenantGovernanceApi } from '../../src/clients/tenant-api-client';
import { assertSameTokenRejected } from '../../src/core/cloud-parity-rules';
import {
  assertChannelDbRowEncrypted,
  assertChannelDetailZeroPlaintext,
  assertFailedLogRetryPayloadEncrypted,
  assertRecipientUsersZeroPii,
  assertRedisMessageValuesZeroPlaintext,
  assertResendChainResolved,
  assertSuccessLogPayloadCleared,
  EXT_MESSAGE_ERROR_CODES,
  MESSAGE_EXTENSION_ID,
  MESSAGE_MENU_IDS,
  verifyDingTalkWebhookSignature,
  type MessageChannelDbRow,
  type MessageLogDbRow,
} from '../../src/core/ext-message-rules';
import { expect, test } from '../../src/fixtures/test-fixtures';
import { acquireMessageWebhookMockReceiver } from '../../src/mocks/message-webhook-mock-receiver';
import {
  assertLogResendButtonDisabledOrHidden,
  createRobotChannelThroughUi,
  createTemplateVerifyPreviewThroughUi,
  editChannelLeaveSecretBlankAndTestThroughUi,
  inspectDetailAndResendLogThroughUi,
  loginForMessageThroughUi,
  openMessagePageThroughUi,
  reloadMessageAndSwitchTab,
  sendManualMessageThroughUi,
} from '../../src/pages/ext-message-actions';
import { preflightTenantMode } from '../../src/pages/tenant-actions';
import type { DbProbe } from '../../src/probes/db-probe';

/**
 * `ext-message` 多通道消息中心全栈黑盒 E2E 验收测试（`@ext-message @tenant-on`）：
 * 覆盖单体与 Cloud 三壳双态、自研与 VBen 双前端，验证渠道留空不改与零明文落库、连通性试发 `is_test = 1`、
 * `<iframe sandbox="">` 后端权威预览、零 PII 内部选人混发、本地可控 Mock `500 -> 200` 不可变重发闭环、
 * 以及 `allow-platform-fallback` 跨租户与短信归属严格隔离。
 *
 * @author Ateng
 * @since 2026-12-13
 */

function collectNonPlatformMenuIds(nodes: Array<RouteMenuResponse | MenuTreeNode>): string[] {
  const collected = new Set<string>();
  const walk = (list: Array<RouteMenuResponse | MenuTreeNode>): void => {
    for (const node of list) {
      if (node.platformOnly === true) {
        continue;
      }
      collected.add(String(node.id));
      if (Array.isArray(node.children) && node.children.length > 0) {
        walk(node.children);
      }
    }
  };
  walk(nodes);
  for (const id of MESSAGE_MENU_IDS.ALL) {
    collected.add(id);
  }
  return Array.from(collected);
}

async function pollDbOne<T extends Record<string, unknown>>(
  db: DbProbe,
  sql: string,
  params: unknown[],
  label: string,
  timeoutMs = 15_000,
): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() <= deadline) {
    const row = await db.queryOne<T>(sql, params);
    if (row) {
      return row;
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`轮询数据库记录超时 (${label})`);
}

async function pollDbCondition<T extends Record<string, unknown>>(
  db: DbProbe,
  sql: string,
  params: unknown[],
  predicate: (row: T) => boolean,
  label: string,
  timeoutMs = 15_000,
): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() <= deadline) {
    const row = await db.queryOne<T>(sql, params);
    if (row && predicate(row)) {
      return row;
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`轮询数据库状态迁移超时 (${label})`);
}

test.describe('ext-message 多通道消息中心全栈黑盒闭环 @ext-message', () => {
  test('UI 渠道模板与 Mock 500->200 不可变重发、零 PII 选人及平台兜底隔离全闭环', async ({
    page,
    e2eConfig,
    targetVariant,
    db,
    redis,
    registerCleanup,
  }) => {
    test.setTimeout(e2eConfig.serverMode === 'cloud' ? 540_000 : 360_000);

    if (!e2eConfig.adminPassword) {
      throw new Error('未解析到超级管理员密码，请配置 E2E_ADMIN_PASSWORD 或本地 super-admin-password');
    }

    const reqCtx = await playwrightRequest.newContext();
    registerCleanup(async () => reqCtx.dispose());
    const baseApi = new SolidApiClient(reqCtx, e2eConfig.apiBaseUrl);

    await preflightTenantMode(baseApi, true);

    if (e2eConfig.serverMode === 'cloud') {
      await assertCloudInternalShellsReady(
        reqCtx,
        e2eConfig.cloudAuthUrl,
        e2eConfig.cloudSystemUrl,
      );
    }

    const mockClient = await acquireMessageWebhookMockReceiver();
    registerCleanup(async () => {
      await mockClient.reset().catch(() => {});
      await mockClient.close();
    });

    // 1. 平台超管登录确认扩展已激活，并在 Cloud 下验证绕过网关直击系统壳 `/admin/ext/message/**` 被拒
    const superAdminLogin = await baseApi.login({
      username: e2eConfig.adminUsername,
      password: e2eConfig.adminPassword,
      tenantCode: '000000',
    });
    const superAdminApi = baseApi.withAuth(superAdminLogin.tokenValue, '0');
    registerCleanup(async () => {
      await superAdminApi.logout().catch(() => {});
    });

    const superProfile = await superAdminApi.getAuthInfo();
    expect(superProfile.enabledExtensions).toContain(MESSAGE_EXTENSION_ID);
    const superRbacApi = new RbacApiClient(superAdminApi);
    const superMenuTree = await superRbacApi.getRoleGrantableMenuTree();
    const packageMenuIds = collectNonPlatformMenuIds(superMenuTree);

    if (e2eConfig.serverMode === 'cloud') {
      for (const directEndpoint of [
        '/admin/ext/message/channels/page',
        '/admin/ext/message/templates/page',
        '/admin/ext/message/logs/page',
      ]) {
        const directResp = await reqCtx.fetch(
          `${e2eConfig.cloudSystemUrl.replace(/\/+$/, '')}${directEndpoint}`,
          {
            method: 'GET',
            headers: {
              'satoken-admin': superAdminLogin.tokenValue,
              'X-Tenant-Id': '0',
            },
            timeout: 10_000,
          },
        );
        const bodyText = await directResp.text();
        assertSameTokenRejected(
          { status: directResp.status(), headers: directResp.headers(), bodyText },
          `Cloud 绕过网关直击 ${directEndpoint}`,
        );
      }
    }

    // 2. 构建双隔离测试租户（tenantA 用于全量业务验收，tenantB 无自有渠道用于平台兜底边界验真）
    const suffix = `${targetVariant === 'admin-web-vben' ? 'vb' : 'aw'}_${Date.now().toString(36)}`;
    const tenantGovApi = new TenantGovernanceApi(superAdminApi);
    const pkgId = await tenantGovApi.createTestPackage({
      packageName: `e2e_msg_pkg_${suffix}`,
      menuIds: packageMenuIds,
    });
    registerCleanup(async () => {
      await tenantGovApi.deletePackages([pkgId]);
    });

    const tenantACode = `e2e_ma_${suffix}`;
    const tenantAAdminUser = `e2e_maa_${suffix}`;
    const tenantAAdminPwd = `MsgA#${Date.now().toString(36).slice(-5)}Az`;
    const tenantA = await tenantGovApi.createTestTenant({
      tenantCode: tenantACode,
      tenantName: `e2e_消息租户A_${suffix}`,
      packageId: pkgId,
      accountCount: 50,
      adminUsername: tenantAAdminUser,
      adminPassword: tenantAAdminPwd,
    });
    registerCleanup(async () => {
      await tenantGovApi.deleteTestTenants([tenantA.tenantId], [tenantACode]);
    });

    const tenantBCode = `e2e_mb_${suffix}`;
    const tenantBAdminUser = `e2e_mba_${suffix}`;
    const tenantBAdminPwd = `MsgB#${Date.now().toString(36).slice(-5)}Bz`;
    const tenantB = await tenantGovApi.createTestTenant({
      tenantCode: tenantBCode,
      tenantName: `e2e_消息租户B_${suffix}`,
      packageId: pkgId,
      accountCount: 30,
      adminUsername: tenantBAdminUser,
      adminPassword: tenantBAdminPwd,
    });
    registerCleanup(async () => {
      await tenantGovApi.deleteTestTenants([tenantB.tenantId], [tenantBCode]);
    });

    const tenantALogin = await baseApi.login({
      username: tenantAAdminUser,
      password: tenantAAdminPwd,
      tenantCode: tenantACode,
    });
    const tenantAApi = baseApi.withAuth(tenantALogin.tokenValue, tenantA.tenantId);
    const tenantAMsgApi = new ExtMessageApiClient(tenantAApi);
    registerCleanup(async () => {
      await tenantAApi.logout().catch(() => {});
    });

    const tenantBLogin = await baseApi.login({
      username: tenantBAdminUser,
      password: tenantBAdminPwd,
      tenantCode: tenantBCode,
    });
    const tenantBApi = baseApi.withAuth(tenantBLogin.tokenValue, tenantB.tenantId);
    const tenantBMsgApi = new ExtMessageApiClient(tenantBApi);
    registerCleanup(async () => {
      await tenantBApi.logout().catch(() => {});
    });

    const superMsgApi = new ExtMessageApiClient(superAdminApi);

    // 3. 登录真实前端进入 `/ext/message`，完成钉钉 Mock 渠道新建、留空编辑与连通性试发（is_test = 1）
    await loginForMessageThroughUi(
      page,
      targetVariant,
      {
        tenantCode: tenantACode,
        username: tenantAAdminUser,
        password: tenantAAdminPwd,
      },
      { expectMessageMenu: true },
    );
    await openMessagePageThroughUi(page, targetVariant);

    const dingtalkRoutePath = `/dingtalk/${suffix}`;
    const dingtalkWebhookUrl = mockClient.buildWebhookUrl(dingtalkRoutePath);
    const dingtalkSecret = `SEC_e2e_${suffix}_token`;
    const dingtalkChannelCode = `e2e_dt_${suffix}`;

    const dingtalkChannel = await createRobotChannelThroughUi(page, targetVariant, {
      channelName: `e2e_钉钉机器人_${suffix}`,
      channelCode: dingtalkChannelCode,
      channelType: 'DINGTALK',
      webhookUrl: dingtalkWebhookUrl,
      webhookSecret: dingtalkSecret,
      isDefault: 1,
    });
    registerCleanup(async () => {
      await tenantAMsgApi.deleteChannel(dingtalkChannel.id).catch(() => {});
    });

    const channelRow = await pollDbOne<MessageChannelDbRow>(
      db,
      'SELECT id, tenant_id, channel_code, channel_type, public_config_json, secret_config_json, platform_shared, status FROM ext_message_channel WHERE id = ?',
      [dingtalkChannel.id],
      'ext_message_channel 密文落库',
    );
    assertChannelDbRowEncrypted(
      channelRow,
      [dingtalkWebhookUrl, dingtalkSecret],
      'ext_message_channel',
    );

    const { testResult: dtTestResult } = await editChannelLeaveSecretBlankAndTestThroughUi(
      page,
      targetVariant,
      {
        channelId: dingtalkChannel.id,
        channelCode: dingtalkChannelCode,
        updatedName: `e2e_钉钉告警群_已编辑_${suffix}`,
        originalSecrets: [dingtalkWebhookUrl, dingtalkSecret],
      },
    );

    const dtTestRequests = await mockClient.waitForRequests(1, { pathPrefix: dingtalkRoutePath });
    const firstMockReq = dtTestRequests[0];
    expect(firstMockReq).toBeDefined();
    expect(verifyDingTalkWebhookSignature(firstMockReq!.query, dingtalkSecret)).toBe(true);

    const dtTestLogRow = await pollDbOne<MessageLogDbRow>(
      db,
      'SELECT id, tenant_id, batch_id, root_log_id, retry_from_log_id, channel_id, channel_code, channel_tenant_id, channel_type, template_id, template_code, receiver_type, receiver_user_id, receiver_masked, receiver_encrypted, rendered_subject, rendered_snippet, resend_payload_json, status, error_code, error_message, provider_msg_id, is_test, retryable, retry_count, retry_resolved FROM ext_message_log WHERE id = ?',
      [dtTestResult.logId],
      '连通性试发台账',
    );
    expect(Number(dtTestLogRow.is_test)).toBe(1);
    expect(Number(dtTestLogRow.retryable)).toBe(0);
    assertSuccessLogPayloadCleared(dtTestLogRow, '连通性试发台账');

    await reloadMessageAndSwitchTab(page, 'logs');
    await assertLogResendButtonDisabledOrHidden(page, dtTestResult.logId);
    await tenantAMsgApi.resendLogExpectBizError(dtTestResult.logId, [
      EXT_MESSAGE_ERROR_CODES.MESSAGE_LOG_RESEND_NOT_ALLOWED,
    ]);

    // 配置非生产沙箱短信与邮件渠道并校验零明文与测试回执
    const smsSecret = `aks_e2e_${suffix}`;
    const smsChannel = await tenantAMsgApi.createChannel({
      channelName: `e2e_沙箱短信_${suffix}`,
      channelCode: `e2e_sms_${suffix}`,
      channelType: 'SMS',
      providerCode: 'ALIYUN',
      publicConfig: {
        supplier: 'ALIYUN',
        accessKeyId: `ak_e2e_${suffix}`,
        signName: '阿腾测试',
        defaultTemplateId: 'SMS_100001',
      },
      secretConfig: {
        accessKeySecret: smsSecret,
      },
      isDefault: 1,
      platformShared: 0,
      status: 0,
      remark: 'E2E sandbox SMS',
    });
    registerCleanup(async () => {
      await tenantAMsgApi.deleteChannel(smsChannel.id).catch(() => {});
    });
    assertChannelDetailZeroPlaintext(
      await tenantAMsgApi.getChannelDetail(smsChannel.id),
      [smsSecret],
      'SMS 渠道详情',
    );

    const smsTestReceipt = await tenantAMsgApi.testChannel({
      channelId: smsChannel.id,
      testReceiver: '13800138000',
      variables: { code: '123456' },
    });
    expect(smsTestReceipt.success).toBe(true);

    const mailPassword = `smtp_pwd_${suffix}`;
    const emailChannel = await tenantAMsgApi.createChannel({
      channelName: `e2e_沙箱邮件_${suffix}`,
      channelCode: `e2e_mail_${suffix}`,
      channelType: 'EMAIL',
      publicConfig: {
        host: '127.0.0.1',
        port: 2525,
        authMode: 'PASSWORD',
        username: 'e2e_sender@example.com',
        defaultFrom: 'e2e_sender@example.com',
        defaultFromName: '阿腾测试',
      },
      secretConfig: {
        password: mailPassword,
      },
      isDefault: 1,
      platformShared: 0,
      status: 0,
      remark: 'E2E sandbox Mail',
    });
    registerCleanup(async () => {
      await tenantAMsgApi.deleteChannel(emailChannel.id).catch(() => {});
    });
    assertChannelDetailZeroPlaintext(
      await tenantAMsgApi.getChannelDetail(emailChannel.id),
      [mailPassword],
      'EMAIL 渠道详情',
    );

    const mailTestReceipt = await tenantAMsgApi.testChannel({
      channelId: emailChannel.id,
      testReceiver: 'e2e_probe@example.com',
      testSubject: 'E2E 沙箱邮件探针',
      testContent: '沙箱邮件连通性测试',
    });
    expect(mailTestReceipt.success).toBe(true);

    // 4. 校验未声明变量（118013）、非法体裁（118012）、越权共享（118008），并在 UI 完成 Markdown + HTML 权威预览建表
    await tenantAMsgApi.createTemplateExpectBizError(
      {
        templateName: `e2e_bad_var_${suffix}`,
        templateCode: `e2e_bad_var_${suffix}`,
        channelType: 'DINGTALK',
        contentType: 'TEXT',
        contentTemplate: '未声明 ${unknownVar}',
        variableSchema: [],
        allowMentionAll: 0,
        platformShared: 0,
        status: 0,
      },
      [EXT_MESSAGE_ERROR_CODES.MESSAGE_TEMPLATE_VARIABLE_INVALID],
    );

    await tenantAMsgApi.createTemplateExpectBizError(
      {
        templateName: `e2e_bad_ct_${suffix}`,
        templateCode: `e2e_bad_ct_${suffix}`,
        channelType: 'SMS',
        contentType: 'HTML',
        contentTemplate: '<p>bad</p>',
        variableSchema: [],
        allowMentionAll: 0,
        platformShared: 0,
        status: 0,
      },
      [EXT_MESSAGE_ERROR_CODES.MESSAGE_TEMPLATE_CONTENT_TYPE_INVALID],
    );

    const dtTplCode = `e2e_tpl_dt_${suffix}`;
    // Markdown 渲染引擎会对变量值中的 `_` 执行安全转义（\_），示例工单号采用连字符保持唯一且无歧义
    const dtOrderNoExample = `E2E-${suffix.replace(/_/g, '-')}`;
    const { created: dtTemplate } = await createTemplateVerifyPreviewThroughUi(page, targetVariant, {
      templateName: `e2e_钉钉告警模板_${suffix}`,
      templateCode: dtTplCode,
      channelType: 'DINGTALK',
      contentType: 'MARKDOWN',
      titleTemplate: '系统告警-${severity}',
      undeclaredCheckToken: 'ghostToken',
      contentTemplateBeforeChip: '工单号：',
      variableToInsertViaChip: 'orderNo',
      variables: [
        {
          key: 'severity',
          label: '等级',
          required: true,
          exampleValue: 'P1',
          defaultValue: 'P2',
        },
        {
          key: 'orderNo',
          label: '工单号',
          required: true,
          exampleValue: dtOrderNoExample,
          defaultValue: 'E2E-000',
        },
      ],
      expectedPreviewSubstring: dtOrderNoExample,
    });
    registerCleanup(async () => {
      await tenantAMsgApi.deleteTemplate(dtTemplate.id).catch(() => {});
    });

    const mailTplCode = `e2e_tpl_mail_${suffix}`;
    const { created: mailTemplate } = await createTemplateVerifyPreviewThroughUi(
      page,
      targetVariant,
      {
        templateName: `e2e_HTML邮件模板_${suffix}`,
        templateCode: mailTplCode,
        channelType: 'EMAIL',
        contentType: 'HTML',
        titleTemplate: '客户通知-${customerName}',
        contentTemplateBeforeChip: '<p>您好，客户：',
        variableToInsertViaChip: 'customerName',
        variables: [
          {
            key: 'customerName',
            label: '客户名称',
            required: true,
            exampleValue: '阿腾演示企业',
            defaultValue: '访客',
          },
        ],
        expectedPreviewSubstring: '阿腾演示企业',
      },
    );
    registerCleanup(async () => {
      await tenantAMsgApi.deleteTemplate(mailTemplate.id).catch(() => {});
    });

    // 验证 HTML 预览转义防 XSS（直接请求权威预览接口确保脚本标签被安全转义/剥离）
    const xssPreview = await tenantAMsgApi.previewTemplate({
      channelType: 'EMAIL',
      contentType: 'HTML',
      titleTemplate: 'XSS 验证 ${customerName}',
      contentTemplate: '<p>用户：${customerName}</p>',
      variableSchema: [{ key: 'customerName', required: true }],
      variables: { customerName: '<script>alert(1)</script>阿腾' },
    });
    expect(xssPreview.renderedContent).not.toContain('<script>');

    // 5. 创建测试内部在职用户并验证零 PII 收件人筛选与显式+内部用户混合发信
    const rbacApi = new RbacApiClient(tenantAApi);
    const deptTree = await rbacApi.getDeptTree();
    const rootDeptId = deptTree[0]?.id ?? '100';
    const rcptUsername = `e2e_rcpt_${suffix}`;
    const rcptPhone = '13900008899';
    const rcptEmail = `e2e_rcpt_${suffix}@example.com`;
    const rcptRoleId = await tenantAApi.createTestRole({
      roleName: `e2e_msg_rcpt_role_${suffix}`,
      roleKey: `e2e_msgrcpt_${suffix}`,
      menuIds: [MESSAGE_MENU_IDS.ROOT, MESSAGE_MENU_IDS.LIST],
    });
    registerCleanup(async () => {
      await tenantAApi.deleteRoles([rcptRoleId]).catch(() => {});
    });
    const rcptUserId = await tenantAApi.createTestUser({
      username: rcptUsername,
      nickname: `e2e收件人_${suffix}`,
      password: `Rcpt#${Date.now().toString(36).slice(-5)}9x`,
      deptId: rootDeptId,
      roleIds: [rcptRoleId],
      phone: rcptPhone,
      email: rcptEmail,
    });
    registerCleanup(async () => {
      await tenantAApi.deleteUsers([rcptUserId], [rcptUsername]).catch(() => {});
    });

    const rawRcptEnvelope = await tenantAMsgApi.fetchRecipientUsersRawEnvelope(rcptUsername, 20);
    expect(rawRcptEnvelope.code).toBe(200);
    assertRecipientUsersZeroPii(
      rawRcptEnvelope.data,
      [rcptPhone, rcptEmail],
      'recipient-users API 零 PII',
    );

    const mixMailSendResult = await sendManualMessageThroughUi(page, targetVariant, {
      templateId: mailTemplate.id,
      isTest: false,
      explicitReceiversText: 'e2e_external_user@example.com',
      recipientSearchKeyword: rcptUsername,
      recipientUsernameToPick: rcptUsername,
      forbiddenPiiValues: [rcptPhone, rcptEmail],
      useExampleValuesButton: true,
    });
    expect(mixMailSendResult.status).toBe('SUCCESS');
    expect(mixMailSendResult.totalCount).toBe(2);
    expect(mixMailSendResult.successCount).toBe(2);

    // 6. Mock 500 -> 200 真实 HTTP 投递失败、DB 加密载荷验真、UI 详情与不可变重发 CAS 闭环
    await mockClient.reset();
    await mockClient.setBehavior({ pathPrefix: dingtalkRoutePath, statusCode: 500 });

    const failedSendResult = await sendManualMessageThroughUi(page, targetVariant, {
      templateId: dtTemplate.id,
      isTest: false,
      useExampleValuesButton: true,
    });
    expect(failedSendResult.status).toBe('FAILED');
    expect(failedSendResult.failedCount).toBe(1);
    const failedLogId = failedSendResult.items[0]?.logId ?? '';
    expect(failedLogId).toBeTruthy();

    const failedWebhookReqs = await mockClient.waitForRequests(1, {
      pathPrefix: dingtalkRoutePath,
    });
    expect(verifyDingTalkWebhookSignature(failedWebhookReqs[0]!.query, dingtalkSecret)).toBe(true);

    const failedLogRow = await pollDbOne<MessageLogDbRow>(
      db,
      'SELECT id, tenant_id, batch_id, root_log_id, retry_from_log_id, channel_id, channel_code, channel_tenant_id, channel_type, template_id, template_code, receiver_type, receiver_user_id, receiver_masked, receiver_encrypted, rendered_subject, rendered_snippet, resend_payload_json, status, error_code, error_message, provider_msg_id, is_test, retryable, retry_count, retry_resolved FROM ext_message_log WHERE id = ?',
      [failedLogId],
      'Mock 500 失败可重发台账落库',
    );
    assertFailedLogRetryPayloadEncrypted(
      failedLogRow,
      [dingtalkWebhookUrl, dingtalkSecret, dtOrderNoExample],
      'Mock 500 失败台账',
    );

    // 恢复 Mock 200 响应并通过 UI 执行不可变重发
    await mockClient.restoreSuccess(dingtalkRoutePath);
    const reqCountBeforeResend = (await mockClient.getRequests(dingtalkRoutePath)).length;

    const resendChild = await inspectDetailAndResendLogThroughUi(
      page,
      targetVariant,
      failedLogId,
      dtOrderNoExample,
    );
    expect(resendChild.status).toBe('SUCCESS');
    expect(resendChild.id).not.toBe(failedLogId);
    expect(resendChild.retryFromLogId).toBe(failedLogId);

    const reqsAfterResend = await mockClient.waitForRequests(reqCountBeforeResend + 1, {
      pathPrefix: dingtalkRoutePath,
    });
    const latestWebhookReq = reqsAfterResend[reqsAfterResend.length - 1];
    expect(latestWebhookReq).toBeDefined();
    expect(verifyDingTalkWebhookSignature(latestWebhookReq!.query, dingtalkSecret)).toBe(true);

    const rootRowAfter = await pollDbCondition<MessageLogDbRow>(
      db,
      'SELECT id, tenant_id, batch_id, root_log_id, retry_from_log_id, channel_id, channel_code, channel_tenant_id, channel_type, template_id, template_code, receiver_type, receiver_user_id, receiver_masked, receiver_encrypted, rendered_subject, rendered_snippet, resend_payload_json, status, error_code, error_message, provider_msg_id, is_test, retryable, retry_count, retry_resolved FROM ext_message_log WHERE id = ?',
      [failedLogId],
      (row) => Number(row.retry_resolved) === 1,
      '原失败根行 retry_resolved=1',
    );
    const childRowAfter = await pollDbOne<MessageLogDbRow>(
      db,
      'SELECT id, tenant_id, batch_id, root_log_id, retry_from_log_id, channel_id, channel_code, channel_tenant_id, channel_type, template_id, template_code, receiver_type, receiver_user_id, receiver_masked, receiver_encrypted, rendered_subject, rendered_snippet, resend_payload_json, status, error_code, error_message, provider_msg_id, is_test, retryable, retry_count, retry_resolved FROM ext_message_log WHERE id = ?',
      [resendChild.id],
      '重发成功子行',
    );
    assertResendChainResolved(rootRowAfter, childRowAfter, '不可变重发闭环');

    await tenantAMsgApi.resendLogExpectBizError(failedLogId, [
      EXT_MESSAGE_ERROR_CODES.MESSAGE_LOG_RESEND_NOT_ALLOWED,
    ]);

    // 7. 校验 allow-platform-fallback 跨租户与短信归属锁定边界
    await superMsgApi.createChannelExpectBizError(
      {
        channelName: `e2e_forbid_dt_share_${suffix}`,
        channelCode: `e2e_fdt_${suffix}`,
        channelType: 'DINGTALK',
        publicConfig: {},
        secretConfig: { webhookUrl: dingtalkWebhookUrl },
        isDefault: 0,
        platformShared: 1,
        status: 0,
      },
      [EXT_MESSAGE_ERROR_CODES.MESSAGE_CHANNEL_SHARE_FORBIDDEN],
    );

    const tenantBWebhookTpl = await tenantBMsgApi.createTemplate({
      templateName: `e2e_tb_robot_${suffix}`,
      templateCode: `e2e_tb_dt_${suffix}`,
      channelType: 'DINGTALK',
      contentType: 'TEXT',
      contentTemplate: '跨租户机器人禁止共享',
      variableSchema: [],
      allowMentionAll: 0,
      platformShared: 0,
      status: 0,
    });
    registerCleanup(async () => {
      await tenantBMsgApi.deleteTemplate(tenantBWebhookTpl.id).catch(() => {});
    });

    await tenantBMsgApi.sendManualExpectBizError(
      {
        templateId: tenantBWebhookTpl.id,
        isTest: false,
      },
      [EXT_MESSAGE_ERROR_CODES.MESSAGE_PLATFORM_FALLBACK_UNAVAILABLE],
    );

    const platSmsChannel = await superMsgApi.createChannel({
      channelName: `e2e_plat_sms_${suffix}`,
      channelCode: `e2e_psms_${suffix}`,
      channelType: 'SMS',
      providerCode: 'ALIYUN',
      publicConfig: {
        supplier: 'ALIYUN',
        accessKeyId: `ak_plat_${suffix}`,
        signName: '阿腾平台',
        defaultTemplateId: 'SMS_PLAT_001',
      },
      secretConfig: { accessKeySecret: `aks_plat_${suffix}` },
      isDefault: 1,
      platformShared: 1,
      status: 0,
    });
    registerCleanup(async () => {
      await superMsgApi.deleteChannel(platSmsChannel.id).catch(() => {});
    });

    const tenantBSmsTpl = await tenantBMsgApi.createTemplate({
      templateName: `e2e_tb_sms_${suffix}`,
      templateCode: `e2e_tb_sms_${suffix}`,
      channelType: 'SMS',
      contentType: 'TEXT',
      providerTemplateId: 'SMS_TENANT_B_001',
      contentTemplate: '租户自建短信不得越界使用平台渠道',
      variableSchema: [],
      allowMentionAll: 0,
      platformShared: 0,
      status: 0,
    });
    registerCleanup(async () => {
      await tenantBMsgApi.deleteTemplate(tenantBSmsTpl.id).catch(() => {});
    });

    await tenantBMsgApi.sendManualExpectBizError(
      {
        templateId: tenantBSmsTpl.id,
        receivers: ['13800138001'],
        isTest: false,
      },
      [EXT_MESSAGE_ERROR_CODES.MESSAGE_SMS_TEMPLATE_CHANNEL_MISMATCH],
    );

    const platEmailChannel = await superMsgApi.createChannel({
      channelName: `e2e_plat_mail_${suffix}`,
      channelCode: `e2e_pmail_${suffix}`,
      channelType: 'EMAIL',
      publicConfig: {
        host: '127.0.0.1',
        port: 2525,
        authMode: 'PASSWORD',
        username: 'plat_noreply@example.com',
        defaultFrom: 'plat_noreply@example.com',
        defaultFromName: '阿腾平台',
      },
      secretConfig: { password: `plat_pwd_${suffix}` },
      isDefault: 1,
      platformShared: 1,
      status: 0,
    });
    registerCleanup(async () => {
      await superMsgApi.deleteChannel(platEmailChannel.id).catch(() => {});
    });

    const tenantBEmailTpl = await tenantBMsgApi.createTemplate({
      templateName: `e2e_tb_mail_${suffix}`,
      templateCode: `e2e_tb_mail_${suffix}`,
      channelType: 'EMAIL',
      contentType: 'TEXT',
      titleTemplate: '平台邮件兜底验证',
      contentTemplate: '租户 B 无自有邮件渠道，兜底使用平台共享邮件渠道',
      variableSchema: [],
      allowMentionAll: 0,
      platformShared: 0,
      status: 0,
    });
    registerCleanup(async () => {
      await tenantBMsgApi.deleteTemplate(tenantBEmailTpl.id).catch(() => {});
    });

    const fallbackSendResult = await tenantBMsgApi.sendManual({
      templateId: tenantBEmailTpl.id,
      receivers: ['tenant_b_user@example.com'],
      isTest: false,
    });
    expect(fallbackSendResult.status).toBe('SUCCESS');
    const fallbackLogId = fallbackSendResult.items[0]?.logId ?? '';
    expect(fallbackLogId).toBeTruthy();

    const fallbackLogRow = await pollDbOne<MessageLogDbRow>(
      db,
      'SELECT id, tenant_id, batch_id, root_log_id, retry_from_log_id, channel_id, channel_code, channel_tenant_id, channel_type, template_id, template_code, receiver_type, receiver_user_id, receiver_masked, receiver_encrypted, rendered_subject, rendered_snippet, resend_payload_json, status, error_code, error_message, provider_msg_id, is_test, retryable, retry_count, retry_resolved FROM ext_message_log WHERE id = ?',
      [fallbackLogId],
      '平台邮件兜底台账校验 tenant_id 与 channel_tenant_id',
    );
    expect(String(fallbackLogRow.tenant_id)).toBe(String(tenantB.tenantId));
    expect(String(fallbackLogRow.channel_tenant_id)).toBe('0');
    assertSuccessLogPayloadCleared(fallbackLogRow, '平台邮件兜底台账');

    // 8. 巡检 Redis 中消息相关键值，确保持久无明文凭据残留
    const msgKeys = await redis.scanKeys('*message*', 50);
    if (msgKeys.length > 0) {
      const entries = await Promise.all(
        msgKeys.map(async (key) => ({
          key,
          value: await redis.get(key, false),
        })),
      );
      assertRedisMessageValuesZeroPlaintext(
        entries,
        [dingtalkWebhookUrl, dingtalkSecret, smsSecret, mailPassword],
        'Redis 消息键零明文巡检',
      );
    }
  });
});
