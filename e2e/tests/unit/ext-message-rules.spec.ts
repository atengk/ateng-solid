import { describe, expect, it } from 'vitest';
import type { RouteMenuResponse } from '../../src/clients/api-client';
import {
  assertAdminProfileExcludesMessage,
  assertAdminProfileExtMessageOn,
  assertChannelDbRowEncrypted,
  assertChannelDetailZeroPlaintext,
  assertFailedLogRetryPayloadEncrypted,
  assertMenuTreeExcludesMessage,
  assertMenuTreeHasMessage,
  assertMessageEndpointRejectedExtOff,
  assertRecipientUsersZeroPii,
  assertRedisMessageValuesZeroPlaintext,
  assertResendChainResolved,
  assertSuccessLogPayloadCleared,
  computeDingTalkWebhookSign,
  computeFeishuWebhookSign,
  EXT_MESSAGE_ERROR_CODES,
  isContentTypeAllowedForChannel,
  MESSAGE_MENU_IDS,
  verifyDingTalkWebhookSignature,
  verifyFeishuWebhookSignature,
  type MessageChannelDbRow,
  type MessageLogDbRow,
} from '../../src/core/ext-message-rules';
import {
  MessageWebhookMockReceiverClient,
  startMessageWebhookMockServer,
} from '../../src/mocks/message-webhook-mock-receiver';

/**
 * `ext-message-rules` 与独立 Mock Receiver 离线单测套件：
 * 验证 118001~118022 错误码体系、通道×体裁合法矩阵、菜单与能力开关显隐、零 PII / 零密文响应与落库断言、
 * 不可变重发链校验、钉钉/飞书加签算法及本地 Mock 500->200 动态响应切流。
 *
 * @author Ateng
 * @since 2026-12-13
 */
describe('ext-message-rules 离线契约与本地 Mock 接收器单测', () => {
  it('错误码表完整覆盖 118001 ~ 118022 且无重复定义', () => {
    const codes = Object.values(EXT_MESSAGE_ERROR_CODES);
    expect(codes).toHaveLength(22);
    expect(new Set(codes).size).toBe(22);
    expect(Math.min(...codes)).toBe(118001);
    expect(Math.max(...codes)).toBe(118022);
  });

  it('通道×正文体裁合法约束矩阵严格生效', () => {
    expect(isContentTypeAllowedForChannel('DINGTALK', 'MARKDOWN')).toBe(true);
    expect(isContentTypeAllowedForChannel('DINGTALK', 'HTML')).toBe(false);
    expect(isContentTypeAllowedForChannel('SMS', 'TEXT')).toBe(true);
    expect(isContentTypeAllowedForChannel('SMS', 'HTML')).toBe(false);
    expect(isContentTypeAllowedForChannel('EMAIL', 'HTML')).toBe(true);
    expect(isContentTypeAllowedForChannel('EMAIL', 'CARD')).toBe(false);
  });

  it('assertAdminProfile / MenuTree 对 ext=on 与 ext=off 做严格对称校验', () => {
    expect(() =>
      assertAdminProfileExtMessageOn({ enabledExtensions: ['message'] }, 'on'),
    ).not.toThrow();
    expect(() =>
      assertAdminProfileExcludesMessage({ enabledExtensions: ['message'] }, 'off'),
    ).toThrow(/意外暴露/);

    const routes: RouteMenuResponse[] = [
      {
        id: '2000',
        parentId: '0',
        menuType: 'M',
        title: '基础配置',
        path: '/config',
        children: [
          {
            id: MESSAGE_MENU_IDS.ROOT,
            parentId: '2000',
            menuType: 'C',
            title: '消息中心',
            path: '/ext/message',
            component: 'ext/message/index',
            perms: 'ext:message:list',
          },
        ],
      },
    ];
    expect(() => assertMenuTreeHasMessage(routes, 'on')).not.toThrow();
    expect(() => assertMenuTreeExcludesMessage(routes, 'off')).toThrow(/意外暴露/);
  });

  it('assertMessageEndpointRejectedExtOff 兼容 404 / 118001 / 匿名 401 并拒绝放行 200', () => {
    expect(() =>
      assertMessageEndpointRejectedExtOff({ status: 404, code: 404 }, 'admin', 'admin-404'),
    ).not.toThrow();
    expect(() =>
      assertMessageEndpointRejectedExtOff(
        { status: 200, code: EXT_MESSAGE_ERROR_CODES.MESSAGE_EXTENSION_DISABLED },
        'admin',
        'admin-118001',
      ),
    ).not.toThrow();
    expect(() =>
      assertMessageEndpointRejectedExtOff({ status: 401 }, 'gateway-anon', 'gw-401'),
    ).not.toThrow();
    expect(() =>
      assertMessageEndpointRejectedExtOff({ status: 200, code: 200 }, 'admin', 'admin-200'),
    ).toThrow(/预期未挂载或拒绝/);
  });

  it('渠道详情与内部选人接口严格零明文、零 PII 泄漏校验', () => {
    const safeChannelDetail = {
      id: '101',
      channelCode: 'e2e_dt_1',
      secretStatus: {
        webhookUrlConfigured: true,
        webhookUrlMasked: 'https://oapi.dingtalk.com/****hook',
        webhookSecretConfigured: true,
      },
    };
    expect(() =>
      assertChannelDetailZeroPlaintext(
        safeChannelDetail,
        ['SEC_real_secret_token', 'http://127.0.0.1:9999/secret'],
        'safe-channel',
      ),
    ).not.toThrow();

    expect(() =>
      assertChannelDetailZeroPlaintext(
        { ...safeChannelDetail, webhookSecret: 'SEC_real_secret_token' },
        ['SEC_real_secret_token'],
        'leaked-key',
      ),
    ).toThrow(/非法回显敏感字段/);

    expect(() =>
      assertRecipientUsersZeroPii(
        [{ userId: '10', username: 'alice', nickname: '爱丽丝', deptId: '100', deptName: '研发部' }],
        ['13800138000', 'alice@example.com'],
        'safe-recipients',
      ),
    ).not.toThrow();

    expect(() =>
      assertRecipientUsersZeroPii(
        [{ userId: '10', username: 'alice', phone: '13800138000' }],
        ['13800138000'],
        'leaked-phone',
      ),
    ).toThrow(/越权字段/);
  });

  it('DB 密文落库与不可变重发状态链断言有效拦截违规行', () => {
    const encryptedChannelRow: MessageChannelDbRow = {
      id: '1',
      tenant_id: '100',
      channel_code: 'e2e_dt_1',
      channel_type: 'DINGTALK',
      public_config_json: '{}',
      secret_config_json: 'v1:AAABBBCCCDDDEEEFFF',
      platform_shared: 0,
      status: 0,
    };
    expect(() =>
      assertChannelDbRowEncrypted(encryptedChannelRow, ['SEC_plain_secret'], 'encrypted-channel'),
    ).not.toThrow();
    expect(() =>
      assertChannelDbRowEncrypted(
        { ...encryptedChannelRow, secret_config_json: '{"webhookSecret":"SEC_plain_secret"}' },
        ['SEC_plain_secret'],
        'plaintext-channel',
      ),
    ).toThrow(/明文/);

    const failedRoot: MessageLogDbRow = {
      id: '9001',
      tenant_id: '100',
      batch_id: 'b-1',
      root_log_id: '9001',
      retry_from_log_id: null,
      channel_id: '1',
      channel_code: 'e2e_dt_1',
      channel_tenant_id: '100',
      channel_type: 'DINGTALK',
      template_id: '2',
      template_code: 'tpl-1',
      receiver_type: 'ROBOT',
      receiver_user_id: null,
      receiver_masked: '群机器人',
      receiver_encrypted: 'v1:ENC_TARGET',
      rendered_subject: '告警',
      rendered_snippet: '正文',
      resend_payload_json: 'v1:ENC_RESEND_PAYLOAD',
      status: 'FAILED',
      error_code: 'HTTP_500',
      error_message: 'mock 500',
      provider_msg_id: null,
      is_test: 0,
      retryable: 1,
      retry_count: 0,
      retry_resolved: 0,
    };
    expect(() =>
      assertFailedLogRetryPayloadEncrypted(failedRoot, ['13900008899'], 'failed-root'),
    ).not.toThrow();

    const resolvedRoot: MessageLogDbRow = {
      ...failedRoot,
      retry_count: 1,
      retry_resolved: 1,
      retry_from_log_id: null,
      receiver_encrypted: null,
      resend_payload_json: null,
    };
    const resendSuccessChild: MessageLogDbRow = {
      ...failedRoot,
      id: '9002',
      root_log_id: '9001',
      retry_from_log_id: '9001',
      receiver_encrypted: null,
      resend_payload_json: null,
      status: 'SUCCESS',
      error_code: null,
      error_message: null,
      provider_msg_id: 'msg-9002',
      retry_count: 0,
      retry_resolved: 0,
    };
    expect(() =>
      assertResendChainResolved(resolvedRoot, resendSuccessChild, 'resend-chain'),
    ).not.toThrow();
    expect(() => assertSuccessLogPayloadCleared(resendSuccessChild, 'child-cleared')).not.toThrow();
  });

  it('钉钉与飞书 HmacSHA256 加签算法验真与 Redis 零明文巡检一致', () => {
    const dtSign = computeDingTalkWebhookSign('1700000000000', 'SEC_test_123');
    expect(
      verifyDingTalkWebhookSignature(
        { timestamp: '1700000000000', sign: dtSign },
        'SEC_test_123',
      ),
    ).toBe(true);
    expect(
      verifyDingTalkWebhookSignature(
        { timestamp: '1700000000000', sign: 'wrong' },
        'SEC_test_123',
      ),
    ).toBe(false);

    const fsSign = computeFeishuWebhookSign('1700000000', 'fs_secret_abc');
    expect(verifyFeishuWebhookSignature('1700000000', fsSign, 'fs_secret_abc')).toBe(true);

    expect(() =>
      assertRedisMessageValuesZeroPlaintext(
        [{ key: 'solid:msg:lock', value: 'node-1' }],
        ['SEC_test_123'],
        'safe-redis',
      ),
    ).not.toThrow();
    expect(() =>
      assertRedisMessageValuesZeroPlaintext(
        [{ key: 'solid:msg:bad', value: 'token=SEC_test_123' }],
        ['SEC_test_123'],
        'leaked-redis',
      ),
    ).toThrow(/泄漏明文凭据/);
  });

  it('独立 MessageWebhookMockServer 支持 500 注入与切回 200 录包', async () => {
    const server = await startMessageWebhookMockServer({ host: '127.0.0.1', port: 0 });
    const client = new MessageWebhookMockReceiverClient(server.baseUrl, server);
    try {
      await client.setBehavior({ pathPrefix: '/dingtalk/test', statusCode: 500 });
      const failResp = await fetch(client.buildWebhookUrl('/dingtalk/test?timestamp=1&sign=abc'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ msgtype: 'markdown' }),
      });
      expect(failResp.status).toBe(500);

      await client.restoreSuccess('/dingtalk/test');
      const okResp = await fetch(client.buildWebhookUrl('/dingtalk/test?timestamp=2&sign=def'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ msgtype: 'markdown' }),
      });
      expect(okResp.status).toBe(200);
      const okJson = (await okResp.json()) as { errcode: number; code: number };
      expect(okJson.errcode).toBe(0);
      expect(okJson.code).toBe(0);

      const recorded = await client.getRequests('/dingtalk/test');
      expect(recorded).toHaveLength(2);
      expect(recorded[0]?.query['sign']).toBe('abc');
      expect(recorded[1]?.query['sign']).toBe('def');
    } finally {
      await client.close();
    }
  });
});
