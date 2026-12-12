import { expect, test } from '../../src/fixtures/test-fixtures';
import { SolidApiClient } from '../../src/clients/api-client';
import { ExtScreenApiClient } from '../../src/clients/ext-screen-api-client';
import {
  assertScreenWsDisabledRejected,
  EXT_SCREEN_ERROR_CODES,
} from '../../src/core/ext-screen-rules';
import { loginThroughUi } from '../../src/pages/admin-actions';
import {
  assertRuntimeStagePixelsRendered,
  attachScreenWsObserver,
  attachSnapshotPollingObserver,
  unlockAndObservePublicShareThroughUi,
} from '../../src/pages/ext-screen-actions';

/**
 * `ext-screen` 实时推流关闭态（`ateng.solid.ext.screen.realtime-enabled=false` 或 `ateng.boot.realtime.enabled=false`）
 * 双端与公开分享降级静默轮询 E2E 闭环验证：
 * 1. 管理端与公开分享签发 WS 短票据均返回业务错误码 `117017`；
 * 2. 管理端运行态与公开免登录投屏页均自动跳过 WS 握手（零 WS 连接），仅展示轮询状态并周期拉取 `/metrics/snapshot`（HTTP 200）；
 * 3. 页面内画布与图表正常完成 1920×1080 渲染且不弹出全局错误告警。
 *
 * @author Ateng
 * @since 2026-12-12
 */
test.describe('实时数据大屏禁用实时通道降级轮询闭环验证 @screen-degraded', () => {
  test.setTimeout(90_000);

  test('WS 票据返回 117017 且管理端与公开投屏双端自动降级静默轮询渲染', async ({
    page,
    browser,
    request,
    api,
    e2eConfig,
    targetVariant,
    registerCleanup,
  }) => {
    const suffix = `${Date.now().toString().slice(-6)}${targetVariant === 'admin-web-vben' ? 'dv' : 'dw'}`;
    const superLogin = await loginThroughUi(page, targetVariant, {
      username: e2eConfig.adminUsername,
      password: e2eConfig.adminPassword,
      tenantCode: '000000',
    });
    const superApi = api.withAuth(superLogin.tokenValue, '0');
    const adminScreenApi = new ExtScreenApiClient(superApi);
    const anonScreenApi = new ExtScreenApiClient(new SolidApiClient(request, e2eConfig.apiBaseUrl));

    const createdScreen = await adminScreenApi.createScreen({
      screenName: `降级轮询大屏_${suffix}`,
      screenCode: `degraded_screen_${suffix}`,
      applyDefaultTemplate: true,
    });
    const screenId = createdScreen.id;

    registerCleanup(async () => {
      await adminScreenApi.deleteScreen(screenId).catch(() => undefined);
      await superApi.logout().catch(() => undefined);
    });

    await adminScreenApi.publishScreen(screenId);
    const runtimeVo = await adminScreenApi.getAdminRuntime(screenId, 'published');
    expect(runtimeVo.realtimeEnabled).toBe(false);

    // 1. 验证管理端签发 WS 票据接口返回 117017
    const adminTicketErr = await adminScreenApi.callExpectAdminBizError(
      'POST',
      '/admin/ext/screen/ws-ticket',
      [EXT_SCREEN_ERROR_CODES.SCREEN_REALTIME_DISABLED],
      { data: { screenId, mode: 'published' } },
    );
    assertScreenWsDisabledRejected(
      { status: 200, code: adminTicketErr.code, msg: adminTicketErr.msg },
      '管理端 WS 票据签发',
    );

    // 2. 创建无口令分享并验证公开解锁下发 realtimeEnabled=false 及 /ws-ticket 返回 117017
    const createdShare = await adminScreenApi.createShare(screenId, {
      shareName: `降级分享_${suffix}`,
    });
    const unlockVo = await anonScreenApi.unlockPublicShare(createdShare.shareToken);
    expect(unlockVo.realtimeEnabled).toBe(false);
    expect(unlockVo.wsTicket).toBeFalsy();

    const publicTicketErr = await anonScreenApi.createPublicWsTicketExpectError(
      createdShare.shareToken,
      unlockVo.shareAccessToken,
      [EXT_SCREEN_ERROR_CODES.SCREEN_REALTIME_DISABLED],
    );
    assertScreenWsDisabledRejected(
      { status: 200, code: publicTicketErr.code, msg: publicTicketErr.msg },
      '公开投屏 WS 票据签发',
    );

    // 3. 管理端全屏运行态降级轮询观测：零 WS 请求，连续静默拉取快照成功且正常绘制像素
    const adminWsObserver = attachScreenWsObserver(page, '/admin/ext/screen/ws');
    const adminSnapshotObserver = attachSnapshotPollingObserver(
      page,
      `/admin/ext/screen/${encodeURIComponent(screenId)}/metrics/snapshot`,
    );
    try {
      await page.goto(`/ext/screen/viewer/${encodeURIComponent(screenId)}`);
      await assertRuntimeStagePixelsRendered(page, 1920, 1080, 1);
      await page.waitForTimeout(1_500);
      expect(adminWsObserver.wsUrls).toHaveLength(0);
      await adminSnapshotObserver.waitForSuccessCount(2, 20_000);
      await expect(page.getByTestId('screen-ws-status-badge')).toBeVisible();
    } finally {
      adminWsObserver.dispose();
      adminSnapshotObserver.dispose();
    }

    // 4. 匿名公开投屏降级轮询观测：零 WS 请求，连续静默拉取快照成功
    const baseWebUrl =
      targetVariant === 'admin-web' ? e2eConfig.adminWebUrl : e2eConfig.vbenWebUrl;
    const anonCtx = await browser.newContext({ baseURL: baseWebUrl });
    try {
      const anonPage = await anonCtx.newPage();
      await unlockAndObservePublicShareThroughUi(anonPage, createdShare.shareToken, undefined, false);
    } finally {
      await anonCtx.close();
    }
  });
});
