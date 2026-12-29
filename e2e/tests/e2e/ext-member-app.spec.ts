import { generateKeyPairSync } from 'node:crypto';
import { request as playwrightRequest } from '@playwright/test';
import { SolidApiClient, type RouteMenuResponse } from '../../src/clients/api-client';
import { assertCloudInternalShellsReady } from '../../src/clients/cloud-probe-client';
import {
  ExtMemberAdminApiClient,
  ExtMemberAppApiClient,
} from '../../src/clients/ext-member-api-client';
import { RbacApiClient, type MenuTreeNode } from '../../src/clients/rbac-api-client';
import { TenantGovernanceApi } from '../../src/clients/tenant-api-client';
import { assertSameTokenRejected } from '../../src/core/cloud-parity-rules';
import {
  EXT_MEMBER_CODES,
  EXT_MEMBER_EXTENSION_ID,
  EXT_MEMBER_MENU_IDS,
  EXT_MEMBER_TABLES,
  assertMemberClientSecretNeverLeaked,
  assertMemberSnowflakeStringIds,
  buildMemberSmsCodeRedisKey,
  parseMemberSmsRedisCode,
  type MemberSmsScene,
} from '../../src/core/ext-member-rules';
import { expect, test } from '../../src/fixtures/test-fixtures';
import {
  NativeAppSocialMockClient,
  sha256Hex,
} from '../../src/mocks/native-app-social-mock-server';
import {
  createAppVersionThroughUi,
  createMemberClientByChannelThroughUi,
  editAppVersionThroughUi,
  editAppleClientKeepPrivateKeyThroughUi,
  loginForMemberThroughUi,
  openExtMemberClientsPage,
  openExtMemberVersionsPage,
  toggleAppVersionStatusThroughUi,
} from '../../src/pages/ext-member-actions';
import type { RedisProbe } from '../../src/probes/redis-probe';

/**
 * 工单 `#387`（`Spec 12D`）原生 App 会员、四渠道认证、版本发布与双轨即时自助注销全栈双态验收套件
 * （双标签 `@ext-member @app-member`）：
 * 零依赖小程序 H5 独立运行与浏览器手机视口，兼容 `bootstrap` 单体与 Cloud 微服务三壳双态 × 双管理端：
 * 1. Cloud 态直击内部壳缺 `SA-SAME-TOKEN` 返 `403` 与网关受保护路径匿名 `401`；
 * 2. 只读 DB 核验 4 张物理表与 `ext_member_identity.revoke_token` 列；
 * 3. 双轨管理端 `66200` 四渠道终端配置（`MOBILE_APP`/`WECHAT_APP`/`APPLE` 含动态 P-256 `.p8` 留空编辑）；
 * 4. 双轨管理端 `66300` 三态版本 CRUD（`UP_TO_DATE`/`OPTIONAL`/`FORCE` 与独立品牌租户归属隔离）；
 * 5. `STANDALONE` 独立品牌租户锁定与跨借平台共享凭据 `127008` 拦截；
 * 6. 微信 App 登录（含 `wx-code-invalid` 负测）与同租户 `union_id` 归并；
 * 7. Sign in with Apple `RS256` 验签、`nonce` SHA-256 核对、`refresh_token` 密文落盘、
 *    `apple-token-sub-mismatch` 负测、身份绑定/解绑触发 `/auth/revoke` 及最后凭证底线 `127025`/`127034`；
 * 8. 双轨即时自助注销：已绑手机短信校验（含 `401`/`127004`）与纯三方 Apple `5s` 重认证窗口
 *    `127027` + `apple-revoke-error` 尽力吊销失败不回滚事务。
 *
 * @author Ateng
 * @since 2026-12-28
 */

function collectMemberOnlyPackageMenuIds(
  nodes: Array<RouteMenuResponse | MenuTreeNode>,
): string[] {
  const collected = new Set<string>();
  const walk = (list: Array<RouteMenuResponse | MenuTreeNode>): void => {
    for (const node of list) {
      if (node.platformOnly === true) {
        continue;
      }
      const id = String(node.id);
      const pathStr = typeof node.path === 'string' ? node.path : '';
      // 显式排除商城菜单（67xxx / /ext/mall），保证纯会员态验证边界纯净
      if (id.startsWith('67') || pathStr.startsWith('/ext/mall')) {
        continue;
      }
      collected.add(id);
      if (Array.isArray(node.children) && node.children.length > 0) {
        walk(node.children);
      }
    }
  };
  walk(nodes);
  for (const id of EXT_MEMBER_MENU_IDS) {
    collected.add(id);
  }
  return Array.from(collected);
}

/**
 * 运行时在内存动态生成测试用 P-256 (`secp256r1`) PKCS#8 `.p8` PEM 私钥，源码零硬编码私钥块。
 */
function generateEphemeralAppleP8Key(): { pem: string; secretAnchor: string } {
  const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const pem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString().trim();
  const bodyLines = pem
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith('-----'));
  const secretAnchor = bodyLines[0] ?? '';
  if (!secretAnchor) {
    throw new Error('生成临时 Apple P-256 私钥检测锚点失败');
  }
  return { pem, secretAnchor };
}

async function readMemberSmsCodeFromRedis(
  redis: RedisProbe,
  scene: MemberSmsScene,
  tenantId: string,
  phone: string,
): Promise<string> {
  const logicalKey = buildMemberSmsCodeRedisKey(scene, tenantId, phone);
  let rawValue: string | null = null;
  await expect
    .poll(
      async () => {
        const prefixed = await redis.get(logicalKey, true);
        if (prefixed) {
          rawValue = prefixed;
          return prefixed;
        }
        const unprefixed = await redis.get(logicalKey, false);
        if (unprefixed) {
          rawValue = unprefixed;
          return unprefixed;
        }
        return null;
      },
      {
        timeout: 10_000,
        intervals: [150, 300, 600],
        message: `等待 Redis 只读探针读取短信验证码键 ${logicalKey}`,
      },
    )
    .not.toBeNull();
  return parseMemberSmsRedisCode(rawValue).code;
}

function buildTestPhone(prefix: '135' | '136' | '137', seedNum: number, salt: number): string {
  const tail = String((seedNum + salt) % 100_000_000).padStart(8, '0');
  return `${prefix}${tail}`;
}

test.describe('ext-member 原生 App 会员、版本与注销双态闭环 @ext-member @app-member', () => {
  test('贯通 Cloud 零信任、4 表核验、66200 四渠道、66300 三态版本、社交归并与双轨即时注销', async ({
    page,
    e2eConfig,
    targetVariant,
    db,
    redis,
    registerCleanup,
  }) => {
    // 含 5s 重认证窗口真实超窗等待与多轮双端 UI 交互
    test.setTimeout(e2eConfig.serverMode === 'cloud' ? 540_000 : 360_000);

    if (!e2eConfig.adminPassword) {
      throw new Error('未解析到超级管理员密码，请配置 E2E_ADMIN_PASSWORD 或本地 super-admin-password');
    }
    if (!e2eConfig.nativeAppSocialMockUrl) {
      throw new Error(
        '未检测到 E2E_NATIVE_APP_SOCIAL_MOCK_URL，请通过 bash scripts/solid.sh test all --suite app 启动托管替身',
      );
    }

    const reqCtx = await playwrightRequest.newContext();
    const anonCtx = await playwrightRequest.newContext();
    const appCtx = await playwrightRequest.newContext();
    registerCleanup(async () => {
      await appCtx.dispose();
      await anonCtx.dispose();
      await reqCtx.dispose();
    });

    const baseApi = new SolidApiClient(reqCtx, e2eConfig.apiBaseUrl);
    // anonCtx 严格保持零登录态（不承接 Set-Cookie: satoken-app），专用于匿名 401 守卫校验
    const anonAppBase = new ExtMemberAppApiClient(anonCtx, e2eConfig.apiBaseUrl);
    const appBase = new ExtMemberAppApiClient(appCtx, e2eConfig.apiBaseUrl);
    const socialMock = new NativeAppSocialMockClient(e2eConfig.nativeAppSocialMockUrl);

    const mockHealth = await socialMock.health();
    expect(mockHealth.status).toBe('ok');
    await socialMock.reset({ resetMode: true, resetCounters: true });
    registerCleanup(async () => {
      await socialMock.reset({ resetMode: true, resetCounters: true }).catch(() => {});
    });

    const appleKeyPair = generateEphemeralAppleP8Key();
    const variantTag = targetVariant === 'admin-web-vben' ? 'vb' : 'aw';
    const seedNum = Date.now();
    const suffix = `${variantTag}_${seedNum.toString(36)}`;

    // ==================== 阶段 0：Cloud 零信任、4 表与 revoke_token 列核验及测试租户造数 ====================
    if (e2eConfig.serverMode === 'cloud') {
      await assertCloudInternalShellsReady(
        reqCtx,
        e2eConfig.cloudAuthUrl,
        e2eConfig.cloudSystemUrl,
      );

      for (const authDirect of [
        { method: 'POST' as const, path: '/app/auth/wx-app/login', data: { code: 'probe' } },
        {
          method: 'POST' as const,
          path: '/app/auth/apple/login',
          data: { identityToken: 'probe' },
        },
        {
          method: 'GET' as const,
          path: '/app/auth/app-version/check?platform=ANDROID&versionCode=1',
        },
      ]) {
        const directResp = await reqCtx.fetch(
          `${e2eConfig.cloudAuthUrl.replace(/\/+$/, '')}${authDirect.path}`,
          { method: authDirect.method, data: authDirect.data, timeout: 10_000 },
        );
        assertSameTokenRejected(
          {
            status: directResp.status(),
            headers: directResp.headers(),
            bodyText: await directResp.text(),
          },
          `cloud-auth 直击 ${authDirect.method} ${authDirect.path}`,
        );
      }

      for (const sysDirect of [
        { method: 'GET' as const, path: '/admin/ext/member/versions/page' },
        { method: 'GET' as const, path: '/app/member/identities' },
        { method: 'POST' as const, path: '/app/member/account/delete', data: { confirmed: true } },
      ]) {
        const directResp = await reqCtx.fetch(
          `${e2eConfig.cloudSystemUrl.replace(/\/+$/, '')}${sysDirect.path}`,
          { method: sysDirect.method, data: sysDirect.data, timeout: 10_000 },
        );
        assertSameTokenRejected(
          {
            status: directResp.status(),
            headers: directResp.headers(),
            bodyText: await directResp.text(),
          },
          `cloud-system 直击 ${sysDirect.method} ${sysDirect.path}`,
        );
      }

      // 网关匿名受保护路径返 401
      await baseApi.callExpectBizError('GET', '/admin/ext/member/versions/page', [401]);
      await anonAppBase.listIdentitiesExpectError([401]);
      await anonAppBase.deleteAccountExpectError({ confirmed: true }, [401]);
    }

    const superLogin = await baseApi.login({
      username: e2eConfig.adminUsername,
      password: e2eConfig.adminPassword,
      tenantCode: '000000',
    });
    const superApi = baseApi.withAuth(superLogin.tokenValue, '0');
    const superMemberAdmin = new ExtMemberAdminApiClient(superApi);
    registerCleanup(async () => {
      await superApi.logout().catch(() => {});
    });

    const superProfile = await superApi.getAuthInfo();
    expect(superProfile.enabledExtensions).toContain(EXT_MEMBER_EXTENSION_ID);

    // 只读 DB 核验 4 张物理表与 ext_member_identity.revoke_token 列
    const tableRow = await db.queryOne<{ cnt: number }>(
      `SELECT COUNT(DISTINCT table_name) AS cnt FROM information_schema.tables WHERE table_name IN (${EXT_MEMBER_TABLES.map(() => '?').join(',')})`,
      [...EXT_MEMBER_TABLES],
    );
    expect(Number(tableRow?.cnt ?? 0)).toBeGreaterThanOrEqual(EXT_MEMBER_TABLES.length);

    const revokeColRow = await db.queryOne<{ cnt: number }>(
      `SELECT COUNT(*) AS cnt FROM information_schema.columns WHERE table_name = 'ext_member_identity' AND column_name = 'revoke_token'`,
    );
    expect(Number(revokeColRow?.cnt ?? 0)).toBeGreaterThanOrEqual(1);

    const rbacSuper = new RbacApiClient(superApi);
    const tenantGov = new TenantGovernanceApi(superApi);
    const grantableTree = await rbacSuper.getRoleGrantableMenuTree();

    const pkgOnId = await tenantGov.createTestPackage({
      packageName: `e2e_app_mem_pkg_${suffix}`,
      menuIds: collectMemberOnlyPackageMenuIds(grantableTree),
    });
    registerCleanup(async () => {
      await tenantGov.deletePackages([pkgOnId]).catch(() => {});
    });

    const tenantAdminPwd = `App#${seedNum.toString(36).slice(-5)}Az`;
    const tenantOn = await tenantGov.createTestTenant({
      tenantCode: `e2e_app_on_${suffix}`,
      tenantName: `e2e_原生主门店_${suffix}`,
      packageId: pkgOnId,
      accountCount: 10,
      adminUsername: `e2e_aa_on_${suffix}`,
      adminPassword: tenantAdminPwd,
    });
    registerCleanup(async () => {
      await tenantGov.deleteTestTenants([tenantOn.tenantId], [tenantOn.tenantCode]).catch(() => {});
    });

    const tenantB = await tenantGov.createTestTenant({
      tenantCode: `e2e_app_b_${suffix}`,
      tenantName: `e2e_原生对照门店_${suffix}`,
      packageId: pkgOnId,
      accountCount: 10,
      adminUsername: `e2e_aa_b_${suffix}`,
      adminPassword: tenantAdminPwd,
    });
    registerCleanup(async () => {
      await tenantGov.deleteTestTenants([tenantB.tenantId], [tenantB.tenantCode]).catch(() => {});
    });

    // 在平台租户 0 预置一条 platformShared=1 的 WECHAT_APP 凭据，用于验证 STANDALONE 禁跨借平台共享凭据 (127008)
    const platformSharedWxAppId = `wxapp_plat_${suffix}`;
    const platformSharedClient = await superMemberAdmin.createClient({
      channelType: 'WECHAT_APP',
      clientName: `e2e_平台共享微信App_${suffix}`,
      appId: platformSharedWxAppId,
      appSecret: `E2ePlatSec_${suffix}_Val`,
      platformShared: 1,
      isDefault: 0,
    });
    registerCleanup(async () => {
      await superMemberAdmin.deleteClient(platformSharedClient.id).catch(() => {});
    });

    // ==================== 阶段 1：双轨管理端 66200 四渠道终端与 66300 三态版本 CRUD ====================
    const tenantOnAdminLogin = await loginForMemberThroughUi(page, targetVariant, {
      tenantCode: tenantOn.tenantCode,
      username: tenantOn.adminUsername,
      password: tenantAdminPwd,
    });
    const tenantOnAdminApi = baseApi.withAuth(tenantOnAdminLogin.tokenValue, tenantOn.tenantId);
    const tenantOnMemberAdmin = new ExtMemberAdminApiClient(tenantOnAdminApi);
    registerCleanup(async () => {
      await tenantOnAdminApi.logout().catch(() => {});
    });

    await openExtMemberClientsPage(page);

    // 1.1 UI 新增 MOBILE_APP（零密钥独立品牌壳）
    const mobileAppId = `e2e-mobile-${suffix}`;
    const mobileAppClient = await createMemberClientByChannelThroughUi(page, targetVariant, {
      channelType: 'MOBILE_APP',
      clientName: `e2e_独立品牌原生壳_${suffix}`,
      appId: mobileAppId,
    });
    registerCleanup(async () => {
      await tenantOnMemberAdmin.deleteClient(mobileAppClient.id).catch(() => {});
    });
    const mobileRow = await db.queryOne<{
      secret_config_json: string | null;
      secret_masked: string | null;
    }>('SELECT secret_config_json, secret_masked FROM ext_member_client WHERE id = ? AND deleted = 0', [
      mobileAppClient.id,
    ]);
    expect(mobileRow?.secret_config_json ?? '').toMatch(/^(?:v1:|v2:[A-Z0-9_]+:[^:]+:).+/);
    expect(mobileRow?.secret_config_json ?? '').not.toBe('{}');
    expect(mobileRow?.secret_masked ?? null).toBeNull();

    // 1.2 UI 新增 WECHAT_APP（appSecret 加密落库不回显）
    const wxAppId = `wxapp_e2e_${suffix}`;
    const wxAppPlainSecret = `E2eWxAppSec_${suffix}_Val`;
    const wxAppClient = await createMemberClientByChannelThroughUi(page, targetVariant, {
      channelType: 'WECHAT_APP',
      clientName: `e2e_微信开放平台App_${suffix}`,
      appId: wxAppId,
      appSecret: wxAppPlainSecret,
    });
    registerCleanup(async () => {
      await tenantOnMemberAdmin.deleteClient(wxAppClient.id).catch(() => {});
    });
    const wxAppRow = await db.queryOne<{
      secret_config_json: string | null;
      secret_masked: string | null;
    }>('SELECT secret_config_json, secret_masked FROM ext_member_client WHERE id = ? AND deleted = 0', [
      wxAppClient.id,
    ]);
    expect(wxAppRow?.secret_config_json).toMatch(/^(?:v1:|v2:[A-Z0-9_]+:[^:]+:).+/);
    expect(wxAppRow?.secret_config_json).not.toContain(wxAppPlainSecret);
    expect(wxAppRow?.secret_masked).toBeTruthy();

    // 1.3 UI 新增 APPLE（动态 P-256 .p8 私钥加密落库）并留空编辑不覆盖
    const appleBundleId = `com.e2e.solid.${suffix}`;
    const appleClient = await createMemberClientByChannelThroughUi(page, targetVariant, {
      channelType: 'APPLE',
      clientName: `e2e_Apple登录_${suffix}`,
      appId: appleBundleId,
      appleTeamId: 'E2ETEAM001',
      appleKeyId: 'E2EKEY0001',
      applePrivateKeyPem: appleKeyPair.pem,
      applePrivateKeySecretAnchor: appleKeyPair.secretAnchor,
    });
    registerCleanup(async () => {
      await tenantOnMemberAdmin.deleteClient(appleClient.id).catch(() => {});
    });
    const appleRowBefore = await db.queryOne<{
      secret_config_json: string | null;
      secret_masked: string | null;
    }>('SELECT secret_config_json, secret_masked FROM ext_member_client WHERE id = ? AND deleted = 0', [
      appleClient.id,
    ]);
    expect(appleRowBefore?.secret_config_json).toMatch(/^(?:v1:|v2:[A-Z0-9_]+:[^:]+:).+/);
    expect(appleRowBefore?.secret_config_json).not.toContain(appleKeyPair.secretAnchor);
    expect(appleRowBefore?.secret_masked).toBeTruthy();

    await editAppleClientKeepPrivateKeyThroughUi(
      page,
      appleClient.id,
      `e2e_Apple登录_已改_${suffix}`,
      appleKeyPair.secretAnchor,
    );
    const appleRowAfter = await db.queryOne<{
      secret_config_json: string | null;
      secret_masked: string | null;
    }>('SELECT secret_config_json, secret_masked FROM ext_member_client WHERE id = ? AND deleted = 0', [
      appleClient.id,
    ]);
    expect(appleRowAfter?.secret_config_json).toMatch(/^(?:v1:|v2:[A-Z0-9_]+:[^:]+:).+/);
    expect(appleRowAfter?.secret_config_json).not.toContain(appleKeyPair.secretAnchor);
    expect(appleRowAfter?.secret_masked).toBe(appleRowBefore?.secret_masked);

    // 1.4 导航 66300 版本发布页完成 ANDROID/IOS 新增、编辑、发布、三态检查、隔离与下线
    const standaloneApp = appBase.withClientApp(mobileAppId, 'MOBILE_APP');
    const standaloneAnonApp = anonAppBase.withClientApp(mobileAppId, 'MOBILE_APP');
    await openExtMemberVersionsPage(page);

    const androidVersion = await createAppVersionThroughUi(page, {
      platform: 'ANDROID',
      versionName: '1.2.0',
      versionCode: 20,
      minSupportedCode: 10,
      downloadUrl: `https://apps.example.com/solid/${suffix}/android-1.2.0.apk`,
      status: 1,
      updateLog: '草稿态验证版本',
      remark: `e2e_${suffix}`,
    });
    registerCleanup(async () => {
      await tenantOnMemberAdmin.updateVersionStatus(androidVersion.id, 1).catch(() => {});
      await tenantOnMemberAdmin.deleteVersion(androidVersion.id).catch(() => {});
    });

    // 草稿态不应参与客户端更新检测
    const draftCheck = await standaloneApp.checkAppVersion({
      platform: 'ANDROID',
      versionCode: 1,
    });
    expect(draftCheck.updateType).toBe('UP_TO_DATE');

    await editAppVersionThroughUi(page, androidVersion.id, {
      versionName: '1.2.1',
      updateLog: '正式发布三态验证版本',
    });
    const publishedAndroid = await toggleAppVersionStatusThroughUi(page, androidVersion.id, 0);
    expect(publishedAndroid.publishTime).toBeTruthy();

    const upToDateRes = await standaloneApp.checkAppVersion({
      platform: 'ANDROID',
      versionCode: 20,
    });
    expect(upToDateRes.updateType).toBe('UP_TO_DATE');

    const optionalRes = await standaloneApp.checkAppVersion({
      platform: 'ANDROID',
      versionCode: 15,
    });
    expect(optionalRes.updateType).toBe('OPTIONAL');
    expect(optionalRes.latestVersionName).toBe('1.2.1');
    expect(Number(optionalRes.latestVersionCode)).toBe(20);
    expect(Number(optionalRes.minSupportedCode)).toBe(10);

    const forceRes = await standaloneApp.checkAppVersion({
      platform: 'ANDROID',
      versionCode: 9,
    });
    expect(forceRes.updateType).toBe('FORCE');

    // 租户归属隔离：对照门店或未携独立品牌壳请求不应命中 tenantOn 已发布的 1.2.1
    const tenantBCheck = await anonAppBase
      .withTenant(tenantB.tenantId)
      .checkAppVersion({ platform: 'ANDROID', versionCode: 1 });
    expect(tenantBCheck.latestVersionName ?? '').not.toBe('1.2.1');

    // IOS 新增并直接发布验证 FORCE
    const iosVersion = await createAppVersionThroughUi(page, {
      platform: 'IOS',
      versionName: '2.0.0',
      versionCode: 30,
      minSupportedCode: 25,
      downloadUrl: `itms-apps://apps.apple.com/app/id0000000001`,
      status: 0,
      updateLog: 'iOS 强制升级校验',
    });
    registerCleanup(async () => {
      await tenantOnMemberAdmin.updateVersionStatus(iosVersion.id, 1).catch(() => {});
      await tenantOnMemberAdmin.deleteVersion(iosVersion.id).catch(() => {});
    });
    const iosForceRes = await standaloneApp.checkAppVersion({
      platform: 'IOS',
      versionCode: 20,
    });
    expect(iosForceRes.updateType).toBe('FORCE');
    expect(iosForceRes.latestVersionName).toBe('2.0.0');

    // UI 下线 ANDROID 版本后客户端检测回落 UP_TO_DATE
    await toggleAppVersionStatusThroughUi(page, androidVersion.id, 1);
    const offlineCheck = await standaloneApp.checkAppVersion({
      platform: 'ANDROID',
      versionCode: 1,
    });
    expect(offlineCheck.updateType).toBe('UP_TO_DATE');

    // ==================== 阶段 2：STANDALONE 锁定 127008、微信 App 归并与 Apple 身份底线 ====================
    const bootConfig = await standaloneApp.getBootConfig();
    assertMemberSnowflakeStringIds(
      bootConfig as unknown as Record<string, unknown>,
      ['effectiveTenantId'],
      'STANDALONE boot-config',
    );
    expect(bootConfig.effectiveTenantId).toBe(tenantOn.tenantId);
    expect(bootConfig.clientMode).toBe('STANDALONE');
    expect(bootConfig.wechatAppEnabled).toBe(true);
    expect(bootConfig.appleLoginEnabled).toBe(true);
    expect(bootConfig.mallEnabled).toBe(false);

    // 篡改不一致 X-Tenant-Id -> 127008
    await standaloneApp
      .withTenant(tenantB.tenantId)
      .getBootConfigExpectError([EXT_MEMBER_CODES.CLIENT_TENANT_MISMATCH]);

    // 独立品牌态显式跨借平台租户 0 的共享 WECHAT_APP 凭据 -> 127008
    await standaloneApp.loginByWechatAppExpectError(
      { code: `borrow_plat_${suffix}`, appId: platformSharedWxAppId },
      [EXT_MEMBER_CODES.CLIENT_TENANT_MISMATCH],
    );

    // 微信开放平台故障注入 wx-code-invalid -> 127033
    await socialMock.setMode({ mode: 'wx-code-invalid' });
    await standaloneApp.loginByWechatAppExpectError(
      { code: `bad_code_${suffix}`, appId: wxAppId },
      [EXT_MEMBER_CODES.WECHAT_APP_LOGIN_FAILED],
    );
    await socialMock.reset({ resetMode: true, resetCounters: false });

    // 同租户 union_id 跨端归并（兼容 --suite ext-member 与独立 --suite app）
    const sharedUnionId = `u_merge_${suffix}`;
    let mergedMemberId = '';
    if (e2eConfig.wechatMpMockUrl) {
      const mpAppId = `wxmp_merge_${suffix}`;
      const mpClient = await tenantOnMemberAdmin.createClient({
        channelType: 'WECHAT_MP',
        clientName: `e2e_归并小程序_${suffix}`,
        appId: mpAppId,
        appSecret: `E2eMpMergeSec_${suffix}`,
      });
      registerCleanup(async () => {
        await tenantOnMemberAdmin.deleteClient(mpClient.id).catch(() => {});
      });
      const mpLogin = await appBase
        .withTenant(tenantOn.tenantId)
        .withMpAppId(mpAppId)
        .loginByWechatMp({ jsCode: `merge_mp_${suffix}` });
      registerCleanup(async () => {
        await appBase
          .withTenant(tenantOn.tenantId)
          .withSession(mpLogin.tokenValue)
          .logout()
          .catch(() => {});
      });
      const mpIdentityRow = await db.queryOne<{ union_id: string | null }>(
        'SELECT union_id FROM ext_member_identity WHERE tenant_id = ? AND member_id = ? AND channel_type = ?',
        [tenantOn.tenantId, mpLogin.memberId, 'WECHAT_MP'],
      );
      expect(mpIdentityRow?.union_id).toBeTruthy();

      await socialMock.setMode({
        mode: 'ok',
        wxOpenId: `o_wxapp_merge_${suffix}`,
        wxUnionId: mpIdentityRow!.union_id!,
        wxNickname: `e2e_归并微信App_${suffix}`,
      });
      const appMergeLogin = await standaloneApp
        .withAppPlatform('ANDROID', '1.2.1')
        .loginByWechatApp({ code: `merge_app_${suffix}`, appId: wxAppId });
      registerCleanup(async () => {
        await standaloneApp.withSession(appMergeLogin.tokenValue).logout().catch(() => {});
      });
      expect(appMergeLogin.memberId).toBe(mpLogin.memberId);
      mergedMemberId = appMergeLogin.memberId;

      const mergedRows = await db.queryOne<{ cnt: number }>(
        'SELECT COUNT(DISTINCT channel_type) AS cnt FROM ext_member_identity WHERE tenant_id = ? AND member_id = ? AND channel_type IN (?, ?)',
        [tenantOn.tenantId, mergedMemberId, 'WECHAT_MP', 'WECHAT_APP'],
      );
      expect(Number(mergedRows?.cnt ?? 0)).toBe(2);
    } else {
      const wxApp2Id = `wxapp_e2e2_${suffix}`;
      const wxApp2Client = await tenantOnMemberAdmin.createClient({
        channelType: 'WECHAT_APP',
        clientName: `e2e_微信开放平台App2_${suffix}`,
        appId: wxApp2Id,
        appSecret: `E2eWxAppSec2_${suffix}_Val`,
      });
      registerCleanup(async () => {
        await tenantOnMemberAdmin.deleteClient(wxApp2Client.id).catch(() => {});
      });

      await socialMock.setMode({
        mode: 'ok',
        wxOpenId: `o_wxapp_u1_${suffix}`,
        wxUnionId: sharedUnionId,
        wxNickname: `e2e_归并App主_${suffix}`,
      });
      const firstWxLogin = await standaloneApp
        .withAppPlatform('ANDROID', '1.2.1')
        .loginByWechatApp({ code: `wx_u1_${suffix}`, appId: wxAppId });
      registerCleanup(async () => {
        await standaloneApp.withSession(firstWxLogin.tokenValue).logout().catch(() => {});
      });

      await socialMock.setMode({
        mode: 'ok',
        wxOpenId: `o_wxapp_u2_${suffix}`,
        wxUnionId: sharedUnionId,
        wxNickname: `e2e_归并App辅_${suffix}`,
      });
      const secondWxLogin = await standaloneApp
        .withAppPlatform('IOS', '2.0.0')
        .loginByWechatApp({ code: `wx_u2_${suffix}`, appId: wxApp2Id });
      registerCleanup(async () => {
        await standaloneApp.withSession(secondWxLogin.tokenValue).logout().catch(() => {});
      });

      expect(secondWxLogin.memberId).toBe(firstWxLogin.memberId);
      mergedMemberId = firstWxLogin.memberId;

      const mergedRows = await db.queryOne<{ cnt: number }>(
        'SELECT COUNT(*) AS cnt FROM ext_member_identity WHERE tenant_id = ? AND member_id = ? AND union_id = ?',
        [tenantOn.tenantId, mergedMemberId, sharedUnionId],
      );
      expect(Number(mergedRows?.cnt ?? 0)).toBe(2);
    }
    await socialMock.reset({ resetMode: true, resetCounters: false });

    // Apple 故障注入 apple-token-sub-mismatch -> 127032
    const mismatchSub = `001122.mismatch-${suffix}.9900`;
    const mismatchIdToken = await socialMock.signAppleIdToken({
      aud: appleBundleId,
      sub: mismatchSub,
      rawNonce: `raw-nonce-mismatch-${suffix}`,
    });
    await socialMock.setMode({ mode: 'apple-token-sub-mismatch' });
    await standaloneApp.loginByAppleExpectError(
      {
        identityToken: mismatchIdToken.identityToken,
        authorizationCode: `apple_code_mismatch_${suffix}`,
        rawNonce: `raw-nonce-mismatch-${suffix}`,
        appId: appleBundleId,
      },
      [EXT_MEMBER_CODES.APPLE_LOGIN_FAILED],
    );
    await socialMock.reset({ resetMode: true, resetCounters: false });

    // Apple 正常登录（RS256 验签 + rawNonce SHA-256 + refresh_token 密文落盘）
    const appleSubMain = `001122.main-${suffix}.0001`;
    const mainRawNonce = `raw-nonce-main-${suffix}`;
    const mainIdToken = await socialMock.signAppleIdToken({
      aud: appleBundleId,
      sub: appleSubMain,
      rawNonce: mainRawNonce,
    });
    const appleLogin = await standaloneApp
      .withAppPlatform('IOS', '2.0.0')
      .loginByApple({
        identityToken: mainIdToken.identityToken,
        authorizationCode: `apple_code_main_${suffix}`,
        rawNonce: mainRawNonce,
        nickname: `e2e_Apple会员_${suffix}`,
        appId: appleBundleId,
      });
    const appleApi = standaloneApp.withSession(appleLogin.tokenValue);
    registerCleanup(async () => {
      await appleApi.logout().catch(() => {});
    });

    const appleIdentityRow = await db.queryOne<{ revoke_token: string | null }>(
      'SELECT revoke_token FROM ext_member_identity WHERE tenant_id = ? AND member_id = ? AND channel_type = ?',
      [tenantOn.tenantId, appleLogin.memberId, 'APPLE'],
    );
    expect(appleIdentityRow?.revoke_token).toMatch(/^(?:v1:|v2:[A-Z0-9_]+:[^:]+:).+/);

    // 脱敏身份列表与最后登录凭证底线校验
    const initIdentities = await appleApi.listIdentities();
    expect(initIdentities).toHaveLength(1);
    expect(initIdentities[0]?.channelType).toBe('APPLE');
    expect(initIdentities[0]?.unbindable).toBe(false);
    const serializedIdentities = JSON.stringify(initIdentities);
    expect(serializedIdentities).not.toContain(appleSubMain);
    expect(serializedIdentities).not.toContain('openId');
    expect(serializedIdentities).not.toContain('unionId');
    expect(serializedIdentities).not.toContain('revokeToken');
    expect(serializedIdentities).not.toContain(appleBundleId);

    await appleApi.unbindIdentityExpectError('APPLE', [
      EXT_MEMBER_CODES.CANNOT_UNBIND_LAST_CREDENTIAL,
    ]);
    await appleApi.unbindIdentityExpectError('WECHAT_APP', [EXT_MEMBER_CODES.IDENTITY_NOT_FOUND]);

    // 绑定 WECHAT_APP 后解绑 APPLE 触发 /auth/revoke，再复绑 APPLE 闭环
    await socialMock.setMode({
      mode: 'ok',
      wxOpenId: `o_bind_apple_${suffix}`,
      wxUnionId: `u_bind_apple_${suffix}`,
    });
    const afterBindWx = await appleApi.bindWechatApp({
      code: `bind_wx_${suffix}`,
      appId: wxAppId,
    });
    expect(afterBindWx.map((item) => item.channelType)).toContain('WECHAT_APP');
    expect(afterBindWx.find((item) => item.channelType === 'APPLE')?.unbindable).toBe(true);

    const beforeUnbindReqs = await socialMock.getRequests({ path: '/auth/revoke' });
    const beforeUnbindCursor = beforeUnbindReqs[beforeUnbindReqs.length - 1]?.id ?? 0;
    const afterUnbindApple = await appleApi.unbindIdentity('APPLE');
    expect(afterUnbindApple.map((item) => item.channelType)).not.toContain('APPLE');
    const unbindRevokeReqs = await socialMock.getRequests({
      afterId: beforeUnbindCursor,
      path: '/auth/revoke',
    });
    expect(unbindRevokeReqs.length).toBeGreaterThanOrEqual(1);
    expect(unbindRevokeReqs[0]?.respondedStatus).toBe(200);
    expect(unbindRevokeReqs[0]?.clientSecretValid).toBe(true);

    const rebindToken = await socialMock.signAppleIdToken({
      aud: appleBundleId,
      sub: appleSubMain,
      rawNonce: `raw-nonce-rebind-${suffix}`,
    });
    const afterRebindApple = await appleApi.bindApple({
      identityToken: rebindToken.identityToken,
      authorizationCode: `apple_code_rebind_${suffix}`,
      rawNonce: `raw-nonce-rebind-${suffix}`,
      appId: appleBundleId,
    });
    expect(afterRebindApple.map((item) => item.channelType)).toContain('APPLE');

    // ==================== 阶段 3：双轨即时自助注销闭环（短信 vs 5s 重认证窗口 127027） ====================
    // 3.1 已绑手机会员：验证 DELETE_ACCOUNT 未登录 401、他人手机号 127004、本人短信注销匿名化软删
    const smsDeletePhone = buildTestPhone('135', seedNum, targetVariant === 'admin-web-vben' ? 61 : 51);
    const otherPhone = buildTestPhone('136', seedNum, targetVariant === 'admin-web-vben' ? 81 : 71);
    const phoneMemberLogin = await standaloneApp.loginByMock({
      phone: smsDeletePhone,
      nickname: `e2e_待注销手机会员_${suffix}`,
    });
    const phoneMemberApi = standaloneApp.withSession(phoneMemberLogin.tokenValue);

    await standaloneAnonApp.sendSmsCodeExpectError({ scene: 'DELETE_ACCOUNT' }, [401]);
    await phoneMemberApi.sendSmsCodeExpectError(
      { phone: otherPhone, scene: 'DELETE_ACCOUNT' },
      [EXT_MEMBER_CODES.PHONE_INVALID],
    );
    await phoneMemberApi.sendSmsCode({ phone: smsDeletePhone, scene: 'DELETE_ACCOUNT' });
    const deleteCode = await readMemberSmsCodeFromRedis(
      redis,
      'DELETE_ACCOUNT',
      tenantOn.tenantId,
      smsDeletePhone,
    );
    await phoneMemberApi.deleteAccount({ confirmed: true, smsCode: deleteCode });
    await phoneMemberApi.getProfileExpectError([401]);

    const deletedPhoneUserRow = await db.queryOne<{
      id: string;
      deleted: string;
      phone: string | null;
      nickname: string;
    }>('SELECT id, deleted, phone, nickname FROM ext_member_user WHERE id = ?', [
      phoneMemberLogin.memberId,
    ]);
    expect(String(deletedPhoneUserRow?.deleted)).toBe(String(deletedPhoneUserRow?.id));
    expect(deletedPhoneUserRow?.phone).toBeNull();
    expect(deletedPhoneUserRow?.nickname).toBe('已注销用户');

    const deletedPhoneIdentities = await db.queryOne<{ cnt: number }>(
      'SELECT COUNT(*) AS cnt FROM ext_member_identity WHERE tenant_id = ? AND member_id = ?',
      [tenantOn.tenantId, phoneMemberLogin.memberId],
    );
    expect(Number(deletedPhoneIdentities?.cnt ?? 0)).toBe(0);

    const reRegisteredPhoneLogin = await standaloneApp.loginByMock({
      phone: smsDeletePhone,
      nickname: `e2e_重登手机新号_${suffix}`,
    });
    registerCleanup(async () => {
      await standaloneApp.withSession(reRegisteredPhoneLogin.tokenValue).logout().catch(() => {});
    });
    expect(reRegisteredPhoneLogin.memberId).not.toBe(phoneMemberLogin.memberId);

    // 3.2 纯三方 Apple 账号 A：窗口内立即注销并关联 /auth/token 与 /auth/revoke 令牌摘要
    await socialMock.reset({ resetMode: true, resetCounters: false });
    const appleDelSubA = `001122.del-a-${suffix}.0001`;
    const delNonceA = `nonce-del-a-${suffix}`;
    const delTokenA = await socialMock.signAppleIdToken({
      aud: appleBundleId,
      sub: appleDelSubA,
      rawNonce: delNonceA,
    });
    const delLoginA = await standaloneApp.loginByApple({
      identityToken: delTokenA.identityToken,
      authorizationCode: `code_del_a_${suffix}`,
      rawNonce: delNonceA,
      appId: appleBundleId,
    });
    const tokenReqsA = await socialMock.getRequests({ path: '/auth/token' });
    const issuedRtHashA = tokenReqsA[tokenReqsA.length - 1]?.issuedRefreshTokenSha256;
    expect(issuedRtHashA).toBeTruthy();

    const beforeDelARevokeReqs = await socialMock.getRequests({ path: '/auth/revoke' });
    const delARevokeCursor = beforeDelARevokeReqs[beforeDelARevokeReqs.length - 1]?.id ?? 0;

    await standaloneApp.withSession(delLoginA.tokenValue).deleteAccount({ confirmed: true });
    await standaloneApp.withSession(delLoginA.tokenValue).getProfileExpectError([401]);

    const revokeReqsA = await socialMock.getRequests({
      afterId: delARevokeCursor,
      path: '/auth/revoke',
    });
    expect(revokeReqsA.length).toBeGreaterThanOrEqual(1);
    expect(revokeReqsA[0]?.respondedStatus).toBe(200);
    expect(revokeReqsA[0]?.tokenSha256).toBe(issuedRtHashA);

    const deletedAppleRowA = await db.queryOne<{
      id: string;
      deleted: string;
      nickname: string;
    }>('SELECT id, deleted, nickname FROM ext_member_user WHERE id = ?', [delLoginA.memberId]);
    expect(String(deletedAppleRowA?.deleted)).toBe(String(deletedAppleRowA?.id));
    expect(deletedAppleRowA?.nickname).toBe('已注销用户');

    // 3.3 纯三方 Apple 账号 B：等待 ~16.5s 超出 15s 窗口触发 127027，重登刷新后在 apple-revoke-error(500) 下仍成功注销
    const appleDelSubB = `001122.del-b-${suffix}.0002`;
    const delNonceB1 = `nonce-del-b1-${suffix}`;
    const delTokenB1 = await socialMock.signAppleIdToken({
      aud: appleBundleId,
      sub: appleDelSubB,
      rawNonce: delNonceB1,
    });
    const delLoginB1 = await standaloneApp.loginByApple({
      identityToken: delTokenB1.identityToken,
      authorizationCode: `code_del_b1_${suffix}`,
      rawNonce: delNonceB1,
      appId: appleBundleId,
    });

    await new Promise((resolve) => {
      setTimeout(resolve, 16_500);
    });
    await standaloneApp
      .withSession(delLoginB1.tokenValue)
      .deleteAccountExpectError({ confirmed: true }, [
        EXT_MEMBER_CODES.ACCOUNT_DELETE_REAUTH_REQUIRED,
      ]);

    // 重登刷新 loginAtEpochSec（换票需正常响应，完成后再切 apple-revoke-error）
    const delNonceB2 = `nonce-del-b2-${suffix}`;
    const delTokenB2 = await socialMock.signAppleIdToken({
      aud: appleBundleId,
      sub: appleDelSubB,
      rawNonce: delNonceB2,
    });
    const delLoginB2 = await standaloneApp.loginByApple({
      identityToken: delTokenB2.identityToken,
      authorizationCode: `code_del_b2_${suffix}`,
      rawNonce: delNonceB2,
      appId: appleBundleId,
    });
    const beforeFaultRevokeReqs = await socialMock.getRequests({ path: '/auth/revoke' });
    const faultRevokeCursor = beforeFaultRevokeReqs[beforeFaultRevokeReqs.length - 1]?.id ?? 0;

    await socialMock.setMode({ mode: 'apple-revoke-error' });
    await standaloneApp.withSession(delLoginB2.tokenValue).deleteAccount({ confirmed: true });
    await standaloneApp.withSession(delLoginB2.tokenValue).getProfileExpectError([401]);

    const faultRevokeReqs = await socialMock.getRequests({
      afterId: faultRevokeCursor,
      path: '/auth/revoke',
    });
    expect(faultRevokeReqs.some((item) => item.respondedStatus === 500)).toBe(true);

    const deletedAppleRowB = await db.queryOne<{
      id: string;
      deleted: string;
      nickname: string;
    }>('SELECT id, deleted, nickname FROM ext_member_user WHERE id = ?', [delLoginB1.memberId]);
    expect(String(deletedAppleRowB?.deleted)).toBe(String(deletedAppleRowB?.id));
    expect(deletedAppleRowB?.nickname).toBe('已注销用户');

    // 恢复正常模式后再以相同 sub 登录，断言分配全新 memberId
    await socialMock.reset({ resetMode: true, resetCounters: false });
    const delNonceB3 = `nonce-del-b3-${suffix}`;
    const delTokenB3 = await socialMock.signAppleIdToken({
      aud: appleBundleId,
      sub: appleDelSubB,
      rawNonce: delNonceB3,
    });
    const reRegAppleB = await standaloneApp.loginByApple({
      identityToken: delTokenB3.identityToken,
      authorizationCode: `code_del_b3_${suffix}`,
      rawNonce: delNonceB3,
      appId: appleBundleId,
    });
    registerCleanup(async () => {
      await standaloneApp.withSession(reRegAppleB.tokenValue).logout().catch(() => {});
    });
    expect(reRegAppleB.memberId).not.toBe(delLoginB1.memberId);

    // 验证全量留痕不含任何明文私钥或秘密值
    const allSocialReqs = await socialMock.getRequests();
    const serializedAll = JSON.stringify(allSocialReqs);
    expect(serializedAll).not.toContain(wxAppPlainSecret);
    expect(serializedAll).not.toContain(appleKeyPair.secretAnchor);
    expect(sha256Hex(mainRawNonce)).toHaveLength(64);
  });
});
