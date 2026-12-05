import { expect } from '@playwright/test';
import { ExtNoticeApiClient } from '../../src/clients/ext-notice-api-client';
import { assertNoticeSseForbidden } from '../../src/core/ext-notice-rules';
import { test } from '../../src/fixtures/test-fixtures';
import {
  loginNoticeThroughUi,
  openNoticeBellDrawerThroughUi,
  openNoticeInboxPageThroughUi,
  openNoticeManagePageThroughUi,
  readBellNoticeDetailAndVerifyPlainText,
} from '../../src/pages/ext-notice-actions';
import { preflightTenantMode } from '../../src/pages/tenant-actions';

/**
 * 工单 #151 `ext-notice` `realtime=false` 降级轮询与 SSE Fail-Closed 验收（`@notice-degraded`）：
 * 验证在 `SOLID_EXT_NOTICE_ENABLED=true` 且 `SOLID_EXT_NOTICE_REALTIME_ENABLED=false` 时：
 * 1. 直连 `/admin/ext/notice/stream` 被 SSE 守卫以 `111009`/403/404 严密拒绝；
 * 2. 双轨管理后台登录、通知公告管理发布、顶栏铃铛/收件箱与已读详情均无报错降级同步完成，零 5xx / console.error。
 *
 * @author Ateng
 * @since 2026-12-05
 */

test.describe('ext-notice realtime=false 降级同步验证 @notice-degraded', () => {
  test('SSE 守卫拒绝连接且双端交互无报错降级同步', async ({
    page,
    e2eConfig,
    targetVariant,
    api,
    registerCleanup,
  }) => {
    test.setTimeout(180_000);
    await preflightTenantMode(api, true);

    const superLogin = await api.login({
      tenantCode: '000000',
      username: e2eConfig.adminUsername,
      password: e2eConfig.adminPassword,
    });
    const superAdminApi = api.withAuth(superLogin.tokenValue, '0');
    registerCleanup(async () => {
      await superAdminApi.logout().catch(() => {});
    });
    const noticeApi = new ExtNoticeApiClient(
      superAdminApi,
      e2eConfig.apiBaseUrl,
      superLogin.tokenValue,
      '0',
    );

    // 1. realtime=false 时 /admin/ext/notice/stream 必须 Fail-Closed 拒绝建连
    const sseBlocked = await noticeApi.probeSseRejection();
    assertNoticeSseForbidden(sseBlocked, 'realtime=false 降级态直连 SSE');

    // 2. 发布平台公告并驱动浏览器登录 + 铃铛 + 收件箱验证（RuntimeInvariantTracker 保障零 console.error 与 5xx）
    const suffix = `deg_${Date.now().toString(36)}`;
    const title = `e2e_degraded_${suffix}`;
    const content = 'realtime=false 降级模式常规通知同步验收正文';
    const createdId = await noticeApi.createNotice({
      title,
      content,
      noticeType: 'ANNOUNCEMENT',
      level: 'NORMAL',
      targetType: 'ALL',
      publishAction: 'PUBLISH',
    });
    registerCleanup(async () => {
      await noticeApi.revokeNotice(createdId).catch(() => {});
      await noticeApi.deleteNotices([createdId]).catch(() => {});
    });

    await loginNoticeThroughUi(
      page,
      targetVariant,
      {
        tenantCode: '000000',
        username: e2eConfig.adminUsername,
        password: e2eConfig.adminPassword,
      },
      { expectNoticeOn: true, expectNoticeMenu: true },
    );

    await openNoticeManagePageThroughUi(page);
    await openNoticeBellDrawerThroughUi(page);
    await readBellNoticeDetailAndVerifyPlainText(page, targetVariant, createdId, title, content);

    const inboxPage = await openNoticeInboxPageThroughUi(page);
    expect(inboxPage.records.some((r) => r.id === createdId)).toBe(true);
  });
});
