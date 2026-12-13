import { expect, test } from '../../src/fixtures/test-fixtures';
import { SolidApiClient } from '../../src/clients/api-client';
import {
  assertCloudInternalShellsReady,
  verifyDirectShellSameTokenZeroTrust,
} from '../../src/clients/cloud-probe-client';
import {
  buildScreenWsUrl,
  ExtScreenApiClient,
  probeScreenWsHandshake,
  probeScreenWsSubscribe,
} from '../../src/clients/ext-screen-api-client';
import { TenantGovernanceApi } from '../../src/clients/tenant-api-client';
import { assertSameTokenRejected } from '../../src/core/cloud-parity-rules';
import {
  assertAdminProfileExcludesScreen,
  assertAdminProfileExtScreenOn,
  assertMenuTreeExcludesScreen,
  assertMenuTreeHasScreen,
  assertPublicMetaZeroLeak,
  assertRedisValuesZeroPlaintext,
  assertScreenExportSanitized,
  assertShareRowZeroPlaintextInDb,
  assertWsUrlZeroSessionLeak,
  buildScreenGroupId,
  EXT_SCREEN_ERROR_CODES,
  SCREEN_DEMO_METRIC_CODES,
  SCREEN_MENU_IDS,
  sha256HexLower,
  type ScreenShareDbRow,
} from '../../src/core/ext-screen-rules';
import {
  assertRuntimeStagePixelsRendered,
  attachScreenWsObserver,
  createScreenWithTemplateThroughUi,
  createShareWithOnceDialogThroughUi,
  designAndPublishInAdminWebThroughUi,
  exportScreenJsonThroughUi,
  gotoExtScreenPage,
  loginScreenThroughUi,
  offlineScreenFromListThroughUi,
  publishScreenFromListThroughUi,
  revokeShareInDrawerThroughUi,
  switchTenantPreservingScreenThroughUi,
  unlockAndObservePublicShareThroughUi,
  verifyPublicPasscodeLockoutThroughUi,
} from '../../src/pages/ext-screen-actions';
import { preflightTenantMode } from '../../src/pages/tenant-actions';

/**
 * `ext-screen` 实时数据大屏全栈黑盒双端双态（自研设计/治理 + VBen 只读治理）端到端集成验收：
 * 1. 多租户开关、套餐菜单门控（`56000~56007`）、跨租户隔离（`117002`）与导出 JSON 脱敏可移植性；
 * 2. Cloud 内网直连 `SA-SAME-TOKEN` 零信任拦截（`403`）；
 * 3. WebSocket 握手 `rtkt_` 短票据零会话泄露、跨端点隔离、一次性销毁、`anonymous-only-paths` 与 `$subscribe` Fail-Closed；
 * 4. 双端前端协同：自研端全屏设计器零 WS 预览保存发布 & VBen 无设计按钮只读治理、1920×1080 ECharts 渲染、浏览器真实 JSON 下载；
 * 5. 口令分享 `/meta` 最小信息不泄密、5 次错口令 `117014` 锁定、正确解锁 WS 实时流、下线/恢复与撤销 `4002` 瞬断；
 * 6. 超管跨标签页切换租户强退全屏运行态（联动退出 `/ext/screen`）及 DB/Redis 全链路零明文持久化验证。
 *
 * @author Ateng
 * @since 2026-12-12
 */
const BASE_TENANT_PACKAGE_MENU_IDS = [
  '1000',
  '1100',
  '1101',
  '1102',
  '1103',
  '1104',
  '1200',
  '1201',
  '1400',
  '1401',
  '1500',
  '1501',
  '2000',
  '2200',
  '2201',
];

test.describe('实时数据大屏全栈双端闭环验证 @ext-screen', () => {
  test('权限隔离、Cloud 零信任、WS 安全握手与导出移植接口协议验证', async ({
    api,
    request,
    e2eConfig,
    targetVariant,
    registerCleanup,
  }) => {
    test.setTimeout(e2eConfig.serverMode === 'cloud' ? 540_000 : 360_000);
    await preflightTenantMode(api, true);

    const suffix = `${Date.now().toString().slice(-6)}${targetVariant === 'admin-web-vben' ? 'v' : 'w'}`;
    const superLogin = await api.login({
      username: e2eConfig.adminUsername,
      password: e2eConfig.adminPassword,
      tenantCode: '000000',
    });
    const superApi = api.withAuth(superLogin.tokenValue, superLogin.tenantId || '0');
    const tenantGovApi = new TenantGovernanceApi(superApi);

    const createdScreenIds: Array<{ api: ExtScreenApiClient; id: string }> = [];
    const createdTenants: Array<{ id: string; code: string }> = [];
    const createdPackageIds: string[] = [];

    registerCleanup(async () => {
      if (createdTenants.length > 0) {
        await tenantGovApi
          .deleteTestTenants(
            createdTenants.map((t) => t.id),
            createdTenants.map((t) => t.code),
          )
          .catch(() => undefined);
      }
      if (createdPackageIds.length > 0) {
        await tenantGovApi.deletePackages(createdPackageIds).catch(() => undefined);
      }
      await superApi.logout().catch(() => undefined);
    });

    await test.step('1. 验证 Cloud 内网壳直连零信任拦截与超管 DEMO 白名单指标目录', async () => {
      if (e2eConfig.serverMode === 'cloud') {
        await assertCloudInternalShellsReady(
          request,
          e2eConfig.cloudAuthUrl,
          e2eConfig.cloudSystemUrl,
        );
        await verifyDirectShellSameTokenZeroTrust(request, {
          cloudAuthUrl: e2eConfig.cloudAuthUrl,
          cloudSystemUrl: e2eConfig.cloudSystemUrl,
          adminToken: superLogin.tokenValue,
        });

        const directTargets: Array<{ label: string; url: string; headers: Record<string, string> }> = [
          {
            label: 'Cloud System 直连 /admin/ext/screen/page',
            url: `${e2eConfig.cloudSystemUrl}/admin/ext/screen/page`,
            headers: { 'satoken-admin': superLogin.tokenValue, 'X-Tenant-Id': '0' },
          },
          {
            label: 'Cloud System 直连 /public/ext/screen/shares/scr_probe/meta',
            url: `${e2eConfig.cloudSystemUrl}/public/ext/screen/shares/scr_probe/meta`,
            headers: {},
          },
        ];
        for (const directTarget of directTargets) {
          const resp = await request.fetch(directTarget.url, {
            method: 'GET',
            headers: directTarget.headers,
            failOnStatusCode: false,
          });
          assertSameTokenRejected(
            {
              status: resp.status(),
              headers: resp.headers(),
              bodyText: await resp.text(),
            },
            directTarget.label,
          );
        }
      }

      const superScreenApi = new ExtScreenApiClient(superApi);
      const metricGroups = await superScreenApi.listMetrics();
      const registeredCodes = metricGroups.flatMap((g) => g.metrics.map((m) => m.metricCode));
      for (const demoCode of SCREEN_DEMO_METRIC_CODES) {
        expect(registeredCodes).toContain(demoCode);
      }
    });

    const tenantPwd = `Scr!${suffix}#9`;
    const pkgOnId = await tenantGovApi.createTestPackage({
      packageName: `e2e_screen_on_${suffix}`,
      menuIds: [...BASE_TENANT_PACKAGE_MENU_IDS, ...SCREEN_MENU_IDS],
    });
    createdPackageIds.push(pkgOnId);

    const pkgOffId = await tenantGovApi.createTestPackage({
      packageName: `e2e_screen_off_${suffix}`,
      menuIds: [...BASE_TENANT_PACKAGE_MENU_IDS],
    });
    createdPackageIds.push(pkgOffId);

    const tenantACode = `e2e_sca_${suffix}`.slice(0, 24);
    const tenantBCode = `e2e_scb_${suffix}`.slice(0, 24);
    const adminAUsername = `e2e_sca_adm_${suffix}`.slice(0, 24);
    const adminBUsername = `e2e_scb_adm_${suffix}`.slice(0, 24);

    const tenantA = await tenantGovApi.createTestTenant({
      tenantCode: tenantACode,
      tenantName: `e2e_大屏授套餐_${suffix}`,
      packageId: pkgOnId,
      accountCount: 10,
      adminUsername: adminAUsername,
      adminPassword: tenantPwd,
    });
    createdTenants.push({ id: tenantA.tenantId, code: tenantA.tenantCode });

    const tenantB = await tenantGovApi.createTestTenant({
      tenantCode: tenantBCode,
      tenantName: `e2e_大屏未授套餐_${suffix}`,
      packageId: pkgOffId,
      accountCount: 10,
      adminUsername: adminBUsername,
      adminPassword: tenantPwd,
    });
    createdTenants.push({ id: tenantB.tenantId, code: tenantB.tenantCode });

    const loginA = await api.login({
      username: adminAUsername,
      password: tenantPwd,
      tenantCode: tenantACode,
    });
    const loginB = await api.login({
      username: adminBUsername,
      password: tenantPwd,
      tenantCode: tenantBCode,
    });

    const apiA = api.withAuth(loginA.tokenValue, tenantA.tenantId);
    const apiB = api.withAuth(loginB.tokenValue, tenantB.tenantId);
    const screenApiA = new ExtScreenApiClient(apiA);
    const screenApiB = new ExtScreenApiClient(apiB);
    const anonScreenApi = new ExtScreenApiClient(new SolidApiClient(request, e2eConfig.apiBaseUrl));

    registerCleanup(async () => {
      for (const item of createdScreenIds.reverse()) {
        await item.api.deleteScreen(item.id).catch(() => undefined);
      }
      await apiA.logout().catch(() => undefined);
      await apiB.logout().catch(() => undefined);
    });

    await test.step('2. 验证套餐菜单门控：授权租户可见且可调用，未授权租户隐藏且接口 403', async () => {
      const [infoA, routesA, infoB, routesB] = await Promise.all([
        apiA.getAuthInfo(),
        apiA.getAuthRoutes(),
        apiB.getAuthInfo(),
        apiB.getAuthRoutes(),
      ]);

      assertAdminProfileExtScreenOn(infoA, `授套餐租户 ${tenantACode}`);
      assertMenuTreeHasScreen(routesA, `授套餐租户 ${tenantACode}`);
      assertAdminProfileExcludesScreen(infoB, `未授套餐租户 ${tenantBCode}`);
      assertMenuTreeExcludesScreen(routesB, `未授套餐租户 ${tenantBCode}`);

      const deniedPageResp = await apiB.fetchRaw('GET', '/admin/ext/screen/page');
      const deniedBody = (await deniedPageResp.json().catch(() => ({}))) as { code?: number };
      expect(
        deniedPageResp.status() === 403 || deniedBody.code === 403,
        `未授套餐租户调用 /admin/ext/screen/page 应返回 403，实际 HTTP=${deniedPageResp.status()} code=${String(deniedBody.code)}`,
      ).toBe(true);
    });

    let screenAId = '';
    let shareToken = '';

    await test.step('3. 验证租户数据隔离与脱敏 JSON 导出移植闭环', async () => {
      const created = await screenApiA.createScreen({
        screenName: `协议验证大屏_${suffix}`,
        screenCode: `proto_screen_${suffix}`,
        applyDefaultTemplate: true,
      });
      screenAId = created.id;
      createdScreenIds.push({ api: screenApiA, id: screenAId });

      await screenApiA.publishScreen(screenAId);

      // 另一授权租户（用超管切换至租户 B 会受套餐限制，此处校验超管切换至租户 0 也无法查到租户 A 记录）
      const superScreenApi = new ExtScreenApiClient(superApi);
      const crossReadEnv = await superScreenApi.callExpectAdminBizError(
        'GET',
        `/admin/ext/screen/${encodeURIComponent(screenAId)}`,
        [EXT_SCREEN_ERROR_CODES.SCREEN_NOT_FOUND],
      );
      expect(crossReadEnv.code).toBe(EXT_SCREEN_ERROR_CODES.SCREEN_NOT_FOUND);

      // 导出脱敏可移植载体并通过新编码导入回本租户验证草稿落库
      const exported = await screenApiA.exportScreen(screenAId);
      assertScreenExportSanitized(exported, `proto_screen_${suffix}`, 'API 导出大屏');
      const imported = await screenApiA.importScreen({
        format: exported.format,
        screenName: `${exported.screenName}_导入副本`,
        screenCode: `proto_imp_${suffix}`,
        mode: 'CREATE',
        schema: exported.schema,
      });
      createdScreenIds.push({ api: screenApiA, id: imported.id });
      expect(imported.status).toBe('DRAFT');
      expect(imported.publishedVersion).toBe(0);

      // 分享创建校验明文令牌仅出现一次，详情列表脱敏
      const createdShare = await screenApiA.createShare(screenAId, {
        shareName: `协议分享_${suffix}`,
      });
      shareToken = createdShare.shareToken;
      expect(shareToken.startsWith('scr_')).toBe(true);
      const shareList = await screenApiA.listShares(screenAId);
      expect(JSON.stringify(shareList)).not.toContain(shareToken);
    });

    await test.step('4. 验证 WS 协议安全防伪：无票拒绝、跨端点拒签、一次性销毁与 C14/C18 防泄露', async () => {
      // 4.1 仅凭 satoken-admin 请求 WS 端点（不传 ticket）必须拒绝，禁止返回 200
      const rawWsWithSession = await apiA.fetchRaw('GET', '/admin/ext/screen/ws');
      expect(rawWsWithSession.status()).not.toBe(200);

      const missingTicketProbe = await probeScreenWsHandshake(
        buildScreenWsUrl(e2eConfig.apiBaseUrl, '/admin/ext/screen/ws'),
      );
      expect(missingTicketProbe.opened).toBe(false);

      // 4.2 解锁公开分享获取 public ticket 与 shareAccessToken
      const unlockVo = await anonScreenApi.unlockPublicShare(shareToken);
      expect(unlockVo.realtimeEnabled).toBe(true);
      expect(unlockVo.wsTicket?.startsWith('rtkt_')).toBe(true);

      const adminTicket = await screenApiA.createAdminWsTicket({
        screenId: screenAId,
        mode: 'published',
      });
      expect(adminTicket.ticket.startsWith('rtkt_')).toBe(true);

      const pubTicketForCross = await anonScreenApi.createPublicWsTicket(
        shareToken,
        unlockVo.shareAccessToken,
      );

      // 4.3 跨端点混用票据必须握手失败
      const crossAdminToPublic = await probeScreenWsHandshake(
        buildScreenWsUrl(e2eConfig.apiBaseUrl, '/public/ext/screen/ws', adminTicket.ticket),
      );
      expect(crossAdminToPublic.opened).toBe(false);

      const crossPublicToAdmin = await probeScreenWsHandshake(
        buildScreenWsUrl(e2eConfig.apiBaseUrl, '/admin/ext/screen/ws', pubTicketForCross.ticket),
      );
      expect(crossPublicToAdmin.opened).toBe(false);

      // 4.4 公开端点持合法票据但越权订阅 :draft 群组（或他租户群组）必被 Fail-Closed 403 拒绝
      const pubTicketForSub = await anonScreenApi.createPublicWsTicket(
        shareToken,
        unlockVo.shareAccessToken,
      );
      const pubWsUrl = buildScreenWsUrl(
        e2eConfig.apiBaseUrl,
        pubTicketForSub.wsPath,
        pubTicketForSub.ticket,
      );
      assertWsUrlZeroSessionLeak(
        pubWsUrl,
        loginA.tokenValue,
        '公开投屏 WS 连接',
        '/public/ext/screen/ws',
      );

      const draftSubProbe = await probeScreenWsSubscribe(
        pubWsUrl,
        buildScreenGroupId(tenantA.tenantId, screenAId, 'draft'),
      );
      expect(draftSubProbe.opened).toBe(true);
      expect(draftSubProbe.replyCode).toBe(403);

      // 4.5 消费过的一次性票据禁止重放
      const replayProbe = await probeScreenWsHandshake(pubWsUrl);
      expect(replayProbe.opened).toBe(false);

      // 4.6 携带管理端 satoken-admin 请求公开 /meta 不泄露任何内网租户信息，请求公开 /ws-ticket 不带 X-Screen-Share-Token 必被拒
      const spoofMetaResp = await anonScreenApi.getPublicMetaRaw(shareToken, {
        'satoken-admin': loginA.tokenValue,
        'X-Tenant-Id': tenantA.tenantId,
      });
      expect(spoofMetaResp.httpStatus).toBe(200);
      assertPublicMetaZeroLeak(spoofMetaResp.envelope.data, '携带管理会话伪造头请求 /meta');

      const spoofTicketResp = await apiA.fetchRaw(
        'POST',
        `/public/ext/screen/shares/${encodeURIComponent(shareToken)}/ws-ticket`,
      );
      const spoofTicketBody = (await spoofTicketResp.json().catch(() => ({}))) as {
        code?: number;
      };
      expect(spoofTicketBody.code).toBe(EXT_SCREEN_ERROR_CODES.SCREEN_SHARE_ACCESS_TOKEN_INVALID);
    });
  });

  test('双端 UI 设计与只读协同、实时推流、口令锁定撤销下线恢复及跨标签页切换验证', async ({
    page,
    browser,
    api,
    db,
    redis,
    e2eConfig,
    targetVariant,
    registerCleanup,
  }) => {
    test.setTimeout(e2eConfig.serverMode === 'cloud' ? 540_000 : 360_000);
    await preflightTenantMode(api, true);

    const suffix = `${Date.now().toString().slice(-6)}${targetVariant === 'admin-web-vben' ? 'uv' : 'uw'}`;
    const superLogin = await api.login({
      username: e2eConfig.adminUsername,
      password: e2eConfig.adminPassword,
      tenantCode: '000000',
    });
    const superApi = api.withAuth(superLogin.tokenValue, '0');
    const tenantGovApi = new TenantGovernanceApi(superApi);

    const pkgId = await tenantGovApi.createTestPackage({
      packageName: `e2e_screen_ui_pkg_${suffix}`,
      menuIds: [...BASE_TENANT_PACKAGE_MENU_IDS, ...SCREEN_MENU_IDS],
    });
    const tenantCode = `e2e_scu_${suffix}`.slice(0, 24);
    const tenantName = `e2e_大屏UI租户_${suffix}`;
    const tenantAdminUser = `e2e_scu_adm_${suffix}`.slice(0, 24);
    const tenantAdminPwd = `UiScr!${suffix}#8`;
    const tenant = await tenantGovApi.createTestTenant({
      tenantCode,
      tenantName,
      packageId: pkgId,
      accountCount: 10,
      adminUsername: tenantAdminUser,
      adminPassword: tenantAdminPwd,
    });

    const cleanupScreenIds: Array<{ api: ExtScreenApiClient; id: string }> = [];
    const baseWebUrl =
      targetVariant === 'admin-web' ? e2eConfig.adminWebUrl : e2eConfig.vbenWebUrl;

    registerCleanup(async () => {
      await tenantGovApi.deleteTestTenants([tenant.tenantId], [tenant.tenantCode]).catch(() => undefined);
      await tenantGovApi.deletePackages([pkgId]).catch(() => undefined);
      await superApi.logout().catch(() => undefined);
    });

    const tenantLogin = await loginScreenThroughUi(page, targetVariant, {
      username: tenantAdminUser,
      password: tenantAdminPwd,
      tenantCode,
    });
    const tenantApi = api.withAuth(tenantLogin.tokenValue, tenant.tenantId);
    const tenantScreenApi = new ExtScreenApiClient(tenantApi);
    registerCleanup(async () => {
      for (const item of cleanupScreenIds.reverse()) {
        await item.api.deleteScreen(item.id).catch(() => undefined);
      }
      await tenantApi.logout().catch(() => undefined);
    });

    let screenId = '';

    await test.step('1. 双端治理页新建开箱模板大屏 & 区分自研全屏设计/VBen 只读治理', async () => {
      await gotoExtScreenPage(page, targetVariant);
      const created = await createScreenWithTemplateThroughUi(page, targetVariant, {
        screenName: `双端运营监控大屏_${suffix}`,
        screenCode: `ui_screen_${suffix}`,
      });
      screenId = created.id;
      cleanupScreenIds.push({ api: tenantScreenApi, id: screenId });

      if (targetVariant === 'admin-web') {
        await designAndPublishInAdminWebThroughUi(page, screenId, {
          metricCode: 'demo.realtime_kpi',
          newWidgetTitle: `编排指标标题_${suffix}`,
        });
        await gotoExtScreenPage(page, targetVariant);
      } else {
        await expect(page.getByTestId(`screen-design-btn-${screenId}`)).toHaveCount(0);
        await publishScreenFromListThroughUi(page, targetVariant, screenId);
      }
    });

    await test.step('2. 校验全屏运行态 1920x1080 缩放、ECharts 绘制与实时 WS 推流，及真实 JSON 下载', async () => {
      const runtimeWsObserver = attachScreenWsObserver(
        page,
        '/admin/ext/screen/ws',
        tenantLogin.tokenValue,
      );
      try {
        await page.goto(`/ext/screen/view/${encodeURIComponent(screenId)}`);
        await assertRuntimeStagePixelsRendered(page, 1920, 1080, 1);
        await expect
          .poll(() => runtimeWsObserver.wsUrls.length, { timeout: 10_000 })
          .toBeGreaterThanOrEqual(1);
        await runtimeWsObserver.waitForMetricFrame(15_000);
        await expect(page.getByTestId('screen-ws-status-badge')).toBeVisible();
      } finally {
        runtimeWsObserver.dispose();
      }

      await gotoExtScreenPage(page, targetVariant);
      await exportScreenJsonThroughUi(page, screenId, `ui_screen_${suffix}`);
    });

    const lockSharePasscode = '246810';
    const liveSharePasscode = '886622';
    let lockShareToken = '';
    let liveShareId = '';
    let liveShareToken = '';

    await test.step('3. 分享抽屉一次性链接校验、5 次错口令锁定及 DB/Redis 零明文探针校验', async () => {
      const lockShare = await createShareWithOnceDialogThroughUi(page, screenId, {
        shareName: `锁定测试分享_${suffix}`,
        passcode: lockSharePasscode,
      });
      lockShareToken = lockShare.shareToken;

      const lockDbRow = await db.queryOne<ScreenShareDbRow>(
        'SELECT id, tenant_id, screen_id, share_name, token_hash, token_prefix, passcode_required, passcode_hash, revoked, deleted FROM ext_screen_share WHERE id = ?',
        [lockShare.created.id],
      );
      expect(lockDbRow).not.toBeNull();
      assertShareRowZeroPlaintextInDb(
        lockDbRow,
        lockShareToken,
        lockSharePasscode,
        `DB 零明文校验 ${lockShare.created.id}`,
      );
      expect(lockDbRow!.token_hash).toBe(sha256HexLower(lockShareToken));

      const anonLockCtx = await browser.newContext({ baseURL: baseWebUrl });
      try {
        const anonLockPage = await anonLockCtx.newPage();
        await verifyPublicPasscodeLockoutThroughUi(anonLockPage, lockShareToken);
      } finally {
        await anonLockCtx.close();
      }
    });

    await test.step('4. 正确口令解锁公开投屏 WS 实时流，并观测大屏下线与重发布恢复、分享撤销瞬断', async () => {
      // 当前分享抽屉仍处于打开状态，继续创建可正常解锁的实时投屏分享
      const liveShare = await createShareWithOnceDialogThroughUi(page, screenId, {
        shareName: `实时投屏分享_${suffix}`,
        passcode: liveSharePasscode,
      });
      liveShareId = liveShare.created.id;
      liveShareToken = liveShare.shareToken;

      const anonLiveCtx = await browser.newContext({ baseURL: baseWebUrl });
      try {
        const anonLivePage = await anonLiveCtx.newPage();
        const { wsObserver: liveShareWs } = await unlockAndObservePublicShareThroughUi(
          anonLivePage,
          liveShareToken,
          liveSharePasscode,
          true,
        );

        // 验证解锁后 Redis 共享键值内绝不存明文口令、明文 shareToken 或明文 sat_ 凭证
        const shareKeys = await redis.scanKeys('solid:ext:screen:share:*', 200, false);
        const rawRedisEntries: Array<{ key: string; value: string }> = [];
        for (const k of shareKeys) {
          const val = await redis.get(k, false);
          if (val !== null) {
            rawRedisEntries.push({ key: k, value: val });
          }
        }
        assertRedisValuesZeroPlaintext(
          rawRedisEntries,
          [liveShareToken, liveSharePasscode],
          'Redis 零明文校验',
        );

        // 切回列表页下线大屏 -> 公开投屏页 WS 立刻被踢断并切换至 unavailable 状态
        await page.keyboard.press('Escape');
        await expect(page.getByTestId('screen-share-drawer')).toBeHidden({ timeout: 5_000 }).catch(async () => {
          await page.goto('/ext/screen');
        });
        await gotoExtScreenPage(page, targetVariant);
        await offlineScreenFromListThroughUi(page, targetVariant, screenId);
        await liveShareWs?.waitForCloseCode(4002, 10_000);
        await expect(anonLivePage.getByTestId('screen-share-unavailable-state')).toBeVisible({
          timeout: 10_000,
        });
        liveShareWs?.dispose();

        // 重发布大屏 -> 匿名页面刷新重解锁后 WS 实时推流恢复
        await publishScreenFromListThroughUi(page, targetVariant, screenId);
        const { wsObserver: recoveredWs } = await unlockAndObservePublicShareThroughUi(
          anonLivePage,
          liveShareToken,
          liveSharePasscode,
          true,
        );

        // 打开分享抽屉撤销分享 -> 在线匿名 WS 立即断开并呈现不可用状态
        await page.getByTestId(`screen-share-btn-${screenId}`).click();
        await expect(page.getByTestId('screen-share-drawer')).toBeVisible({ timeout: 5_000 });
        await revokeShareInDrawerThroughUi(page, targetVariant, liveShareId);
        await recoveredWs?.waitForCloseCode(4002, 10_000);
        recoveredWs?.dispose();

        await anonLivePage.reload();
        await expect(anonLivePage.getByTestId('screen-share-unavailable-state')).toBeVisible({
          timeout: 10_000,
        });
      } finally {
        await anonLiveCtx.close();
      }
    });

    await test.step('5. 超管跨标签页切换工作租户联动强退全屏运行态（返回 /ext/screen）', async () => {
      // 超管登录并准备租户 0 下已发布大屏进入全屏视图
      const superScreenApi = new ExtScreenApiClient(superApi);
      const superScreen = await superScreenApi.createScreen({
        screenName: `超管全屏租户联动_${suffix}`,
        screenCode: `super_sync_${suffix}`,
        applyDefaultTemplate: true,
      });
      cleanupScreenIds.push({ api: superScreenApi, id: superScreen.id });
      await superScreenApi.publishScreen(superScreen.id);

      await tenantApi.logout().catch(() => undefined);
      await loginScreenThroughUi(page, targetVariant, {
        username: e2eConfig.adminUsername,
        password: e2eConfig.adminPassword,
        tenantCode: '000000',
      });

      const tabAWsObserver = attachScreenWsObserver(page, '/admin/ext/screen/ws');
      const tabB = await page.context().newPage();
      try {
        await page.goto(`/ext/screen/view/${encodeURIComponent(superScreen.id)}`);
        await assertRuntimeStagePixelsRendered(page, 1920, 1080, 1);
        await expect
          .poll(() => tabAWsObserver.wsUrls.length, { timeout: 10_000 })
          .toBeGreaterThanOrEqual(1);

        // 标签页 B 打开后台并切换租户，经由 window storage 事件触发标签页 A 主动停流退回 /ext/screen
        await gotoExtScreenPage(tabB, targetVariant);
        await switchTenantPreservingScreenThroughUi(tabB, {
          tenantId: tenant.tenantId,
          tenantName,
          searchKeyword: tenantCode,
        });

        await tabAWsObserver.waitForCloseCode(1000, 10_000);
        await expect(page).toHaveURL(/\/ext\/screen(?:\?|$)/, { timeout: 10_000 });

        // 还原切换回平台租户 0，确保后续清理与同上下文会话状态整洁
        await switchTenantPreservingScreenThroughUi(tabB, {
          tenantId: '0',
          tenantName: '平台管理',
        });
      } finally {
        tabAWsObserver.dispose();
        await tabB.close();
      }
    });
  });
});
