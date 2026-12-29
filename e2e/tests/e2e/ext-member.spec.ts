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
  assertBootConfigPureMember,
  assertMemberClientSecretNeverLeaked,
  assertMemberSnowflakeStringIds,
  buildFakeNonPngAvatarBuffer,
  buildMemberSmsCodeRedisKey,
  parseMemberSmsRedisCode,
  type MemberSmsScene,
} from '../../src/core/ext-member-rules';
import { buildMpPageUrl, expect, test } from '../../src/fixtures/test-fixtures';
import {
  WechatMpMockClient,
  createMinimalPngBytes,
} from '../../src/mocks/wechat-mp-mock-server';
import {
  assertMpTenantUnavailableFallback,
  createWechatClientThroughUi,
  editWechatClientKeepSecretThroughUi,
  generateClientQrCodeThroughUi,
  kickoutMemberThroughUi,
  loginForMemberThroughUi,
  loginMpByMockThroughUi,
  loginMpBySmsThroughUi,
  openExtMemberClientsPage,
  openExtMemberUsersPage,
  openMemberDetailAndVerifyPhoneThroughUi,
  openMpHomePureMemberThroughUi,
  probeMemberClientThroughUi,
  searchMemberByExactPhoneThroughUi,
  switchMpStoreThroughUi,
  toggleMemberStatusThroughUi,
  updateMpProfileAndUploadAvatarThroughUi,
} from '../../src/pages/ext-member-actions';
import type { RedisProbe } from '../../src/probes/redis-probe';

/**
 * 工单 `#346` `ext-member` C 端会员底座双态全端协同闭环（`@ext-member`）：
 * 在 `bootstrap` 单体与 Cloud 微服务三壳双态 × 双轨管理端（`admin-web` / `admin-web-vben`）×
 * `390×844` 手机视口 H5 下串联：
 * 1. Cloud 内部壳缺 `SA-SAME-TOKEN` 返 `403`、网关受保护路径匿名 `401` 与 `C26` 非法 `X-Tenant-Id` 返 `400`；
 * 2. 只读 DB 核验 3 张会员物理表与三租户套餐门控（未授权门店 `boot-config` 抛 `127023`）；
 * 3. `66200` 终端应用新增/留空密钥编辑（密文不变 & 零明文泄漏）、探活、离线微信替身 `40001` 强刷重试与 `127016` 错误嗅探；
 * 4. 手机视口 H5 纯会员态 2 栏底栏与零商城请求、模拟登录、资料编辑 + PNG 头像直传 + 非 PNG 魔数 `100004` 拦截；
 * 5. 只读 Redis 读取 `{code}:{remaining}` 完成短信登录、验证长会话跨网关存活与已登录会话锁死归属租户；
 * 6. 微信授权登录、`phone-appid-mismatch` -> `127014` 与同门店重复绑号 -> `127003`；
 * 7. `66100` 精确检索脱敏、详情 `ADR-0007` 明文、强退离线 `401`、停用触发 `127002` 并恢复；
 * 8. 平台聚合单活切店清态与后台停用门店触发 `101005` 全屏「门店暂不可用」兜底视图。
 *
 * @author Ateng
 * @since 2026-12-25
 */

function collectTenantPackageMenuIds(
  nodes: Array<RouteMenuResponse | MenuTreeNode>,
  includeExtMember: boolean,
): string[] {
  const memberSet = new Set<string>(EXT_MEMBER_MENU_IDS);
  const collected = new Set<string>();
  const walk = (list: Array<RouteMenuResponse | MenuTreeNode>): void => {
    for (const node of list) {
      if (node.platformOnly === true) {
        continue;
      }
      const id = String(node.id);
      const pathStr = typeof node.path === 'string' ? node.path : '';
      // 显式排除商城菜单（67xxx / /ext/mall），确保纯会员态验证边界纯净
      if (id.startsWith('67') || pathStr.startsWith('/ext/mall')) {
        continue;
      }
      if (includeExtMember || !memberSet.has(id)) {
        collected.add(id);
      }
      if (Array.isArray(node.children) && node.children.length > 0) {
        walk(node.children);
      }
    }
  };
  walk(nodes);
  if (includeExtMember) {
    for (const id of EXT_MEMBER_MENU_IDS) {
      collected.add(id);
    }
  }
  return Array.from(collected);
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

/**
 * 只读轮询等待同号同场景短信发送冷却键自然过期，遵守生产 60s 冷却风控而不篡改 Redis 或引入测试后门。
 */
async function waitForMemberSmsCooldown(
  redis: RedisProbe,
  scene: MemberSmsScene,
  tenantId: string,
  phone: string,
): Promise<void> {
  const logicalKey = `member:sms:cooldown:${scene.toLowerCase()}:${tenantId}:${phone}`;
  await expect
    .poll(
      async () => {
        if (await redis.exists(logicalKey, true)) {
          return false;
        }
        return !(await redis.exists(logicalKey, false));
      },
      {
        timeout: 75_000,
        intervals: [2_000],
        message: `等待 Redis 短信发送冷却键 ${logicalKey} 自然过期`,
      },
    )
    .toBe(true);
}

function buildTestPhone(prefix: '136' | '137' | '138', seedNum: number, salt: number): string {
  const tail = String((seedNum + salt) % 100_000_000).padStart(8, '0');
  return `${prefix}${tail}`;
}

test.describe('ext-member C 端会员底座双态全端协同闭环 @ext-member', () => {
  test('贯通 Cloud 零信任、三租户门控、66200/66100 双轨治理、390×844 H5 与离线微信替身故障注入', async ({
    page,
    e2eConfig,
    targetVariant,
    db,
    redis,
    createMpPage,
    registerCleanup,
  }) => {
    // 两次短信重发需遵守生产 60s 冷却风控，留足自然等待预算
    test.setTimeout(e2eConfig.serverMode === 'cloud' ? 720_000 : 540_000);

    if (!e2eConfig.adminPassword) {
      throw new Error('未解析到超级管理员密码，请配置 E2E_ADMIN_PASSWORD 或本地 super-admin-password');
    }

    const reqCtx = await playwrightRequest.newContext();
    const anonCtx = await playwrightRequest.newContext();
    registerCleanup(async () => {
      await anonCtx.dispose();
      await reqCtx.dispose();
    });

    const baseApi = new SolidApiClient(reqCtx, e2eConfig.apiBaseUrl);
    const anonAppBase = new ExtMemberAppApiClient(anonCtx, e2eConfig.apiBaseUrl);
    const wechatMock = new WechatMpMockClient(e2eConfig.wechatMpMockUrl);

    const mockHealth = await wechatMock.health();
    expect(mockHealth.status).toBe('ok');
    await wechatMock.reset({ resetMode: true, resetTokens: true });
    registerCleanup(async () => {
      await wechatMock.reset({ resetMode: true, resetTokens: true }).catch(() => {});
    });

    // ==================== 阶段 0：Cloud 零信任、3 张物理表与三租户套餐门控 ====================
    if (e2eConfig.serverMode === 'cloud') {
      await assertCloudInternalShellsReady(
        reqCtx,
        e2eConfig.cloudAuthUrl,
        e2eConfig.cloudSystemUrl,
      );

      for (const authDirect of [
        { method: 'GET' as const, path: '/app/auth/boot-config' },
        { method: 'POST' as const, path: '/app/auth/mock/login', data: {} },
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

      for (const sysDirectPath of [
        '/admin/ext/member/users/page',
        '/admin/ext/member/clients/page',
        '/app/member/profile',
      ]) {
        const directResp = await reqCtx.fetch(
          `${e2eConfig.cloudSystemUrl.replace(/\/+$/, '')}${sysDirectPath}`,
          { method: 'GET', timeout: 10_000 },
        );
        assertSameTokenRejected(
          {
            status: directResp.status(),
            headers: directResp.headers(),
            bodyText: await directResp.text(),
          },
          `cloud-system 直击 GET ${sysDirectPath}`,
        );
      }

      // 网关匿名受保护端点返 401
      await baseApi.callExpectBizError('GET', '/admin/ext/member/users/page', [401]);
      await baseApi.callExpectBizError('GET', '/admin/ext/member/clients/page', [401]);
      await anonAppBase.getProfileExpectError([401]);

      // C26：匿名携带非法格式 X-Tenant-Id 访问 /app/auth/boot-config -> 网关拦截返 HTTP 400
      const illegalTenantResp = await anonAppBase
        .withTenant('../evil!tenant')
        .fetchRaw('GET', '/app/auth/boot-config');
      expect(
        illegalTenantResp.status(),
        'Cloud 网关 C26 遇到非法格式 X-Tenant-Id 应直返 HTTP 400',
      ).toBe(400);
    }

    const superLogin = await baseApi.login({
      username: e2eConfig.adminUsername,
      password: e2eConfig.adminPassword,
      tenantCode: '000000',
    });
    const superApi = baseApi.withAuth(superLogin.tokenValue, '0');
    registerCleanup(async () => {
      await superApi.logout().catch(() => {});
    });

    const superProfile = await superApi.getAuthInfo();
    expect(superProfile.enabledExtensions).toContain(EXT_MEMBER_EXTENSION_ID);

    const existingTables = await db.queryAll<{ cnt: number }>(
      `SELECT COUNT(*) AS cnt FROM information_schema.tables WHERE table_name IN (${EXT_MEMBER_TABLES.map(() => '?').join(',')})`,
      [...EXT_MEMBER_TABLES],
    );
    expect(Number(existingTables[0]?.cnt ?? 0)).toBeGreaterThanOrEqual(EXT_MEMBER_TABLES.length);

    const variantTag = targetVariant === 'admin-web-vben' ? 'vb' : 'aw';
    const seedNum = Date.now();
    const suffix = `${variantTag}_${seedNum.toString(36)}`;
    const rbacSuper = new RbacApiClient(superApi);
    const tenantGov = new TenantGovernanceApi(superApi);
    const grantableTree = await rbacSuper.getRoleGrantableMenuTree();

    const pkgOnId = await tenantGov.createTestPackage({
      packageName: `e2e_mem_pkg_on_${suffix}`,
      menuIds: collectTenantPackageMenuIds(grantableTree, true),
    });
    registerCleanup(async () => {
      await tenantGov.deletePackages([pkgOnId]).catch(() => {});
    });

    const pkgOffId = await tenantGov.createTestPackage({
      packageName: `e2e_mem_pkg_off_${suffix}`,
      menuIds: collectTenantPackageMenuIds(grantableTree, false),
    });
    registerCleanup(async () => {
      await tenantGov.deletePackages([pkgOffId]).catch(() => {});
    });

    const tenantAdminPwd = `Mem#${seedNum.toString(36).slice(-5)}Az`;
    const tenantOn = await tenantGov.createTestTenant({
      tenantCode: `e2e_mem_on_${suffix}`,
      tenantName: `e2e_会员主门店_${suffix}`,
      packageId: pkgOnId,
      accountCount: 10,
      adminUsername: `e2e_ma_on_${suffix}`,
      adminPassword: tenantAdminPwd,
    });
    registerCleanup(async () => {
      await tenantGov.deleteTestTenants([tenantOn.tenantId], [tenantOn.tenantCode]).catch(() => {});
    });

    const tenantB = await tenantGov.createTestTenant({
      tenantCode: `e2e_mem_b_${suffix}`,
      tenantName: `e2e_会员对照门店_${suffix}`,
      packageId: pkgOnId,
      accountCount: 10,
      adminUsername: `e2e_ma_b_${suffix}`,
      adminPassword: tenantAdminPwd,
    });
    registerCleanup(async () => {
      await tenantGov.updateTestTenantStatus(tenantB.tenantId, 0).catch(() => {});
      await tenantGov.deleteTestTenants([tenantB.tenantId], [tenantB.tenantCode]).catch(() => {});
    });

    const tenantOff = await tenantGov.createTestTenant({
      tenantCode: `e2e_mem_off_${suffix}`,
      tenantName: `e2e_会员未授权门店_${suffix}`,
      packageId: pkgOffId,
      accountCount: 10,
      adminUsername: `e2e_ma_off_${suffix}`,
      adminPassword: tenantAdminPwd,
    });
    registerCleanup(async () => {
      await tenantGov
        .deleteTestTenants([tenantOff.tenantId], [tenantOff.tenantCode])
        .catch(() => {});
    });

    // 套餐门控：未获授 member 扩展的门店调 boot-config 抛 127023
    await anonAppBase
      .withTenant(tenantOff.tenantId)
      .getBootConfigExpectError([EXT_MEMBER_CODES.EXTENSION_NOT_GRANTED]);

    // 授权门店处于纯会员态（mallEnabled === false 且雪花租户 ID 为字符串）
    const tenantOnBoot = await anonAppBase.withTenant(tenantOn.tenantId).getBootConfig();
    assertBootConfigPureMember(tenantOnBoot, tenantOn.tenantId);
    assertMemberSnowflakeStringIds(
      tenantOnBoot as unknown as Record<string, unknown>,
      ['effectiveTenantId'],
      'boot-config',
    );

    // ==================== 阶段 1：66200 终端应用配置与 WechatMpMock 故障注入 ====================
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

    const mpAppId = `wx_e2e_${suffix}`;
    const mpPlainSecret = `E2eSecret_${suffix}_Val`;
    const createdClient = await createWechatClientThroughUi(page, {
      clientName: `e2e_微信主小程序_${suffix}`,
      appId: mpAppId,
      appSecret: mpPlainSecret,
    });
    registerCleanup(async () => {
      // 绑定过会员身份的终端应用删除将返回 127010，此处允许容错并由后续租户清理收尾
      await tenantOnMemberAdmin.deleteClient(createdClient.id).catch(() => {});
    });

    assertMemberSnowflakeStringIds(
      createdClient as unknown as Record<string, unknown>,
      ['id', 'tenantId'],
      'createClient',
    );

    // 只读 DB 校验密文落库（绝不含明文 appSecret）
    const clientRowBefore = await db.queryOne<{
      secret_config_json: string | null;
      secret_masked: string | null;
    }>('SELECT secret_config_json, secret_masked FROM ext_member_client WHERE id = ? AND deleted = 0', [
      createdClient.id,
    ]);
    expect(clientRowBefore?.secret_config_json).toBeTruthy();
    expect(clientRowBefore?.secret_config_json).not.toContain(mpPlainSecret);
    expect(clientRowBefore?.secret_masked).toBeTruthy();

    // 编辑改名且留空密钥提交 -> 验证库内仍为 v1 密文且脱敏掩码保持不变（AES-GCM 随机 IV 会刷新密文串，原密钥可用性由下方探活验证）
    await editWechatClientKeepSecretThroughUi(
      page,
      createdClient.id,
      `e2e_微信主小程序_已改_${suffix}`,
      mpPlainSecret,
    );
    const clientRowAfter = await db.queryOne<{
      secret_config_json: string | null;
      secret_masked: string | null;
    }>('SELECT secret_config_json, secret_masked FROM ext_member_client WHERE id = ? AND deleted = 0', [
      createdClient.id,
    ]);
    expect(clientRowAfter?.secret_config_json).toMatch(/^(?:v1:|v2:[A-Z0-9_]+:[^:]+:).+/);
    expect(clientRowAfter?.secret_config_json).not.toContain(mpPlainSecret);
    expect(clientRowAfter?.secret_masked).toBe(clientRowBefore?.secret_masked);

    // 探活联动离线微信替身 /cgi-bin/stable_token（forceRefresh=true 且留痕零密钥）
    await probeMemberClientThroughUi(page, createdClient.id);
    const probeReqs = await wechatMock.getRequests({ path: '/cgi-bin/stable_token' });
    expect(
      probeReqs.some((r) => r.appId === mpAppId && r.forceRefresh === true),
      '探活应触发 WechatMpMock /cgi-bin/stable_token force_refresh=true',
    ).toBe(true);
    assertMemberClientSecretNeverLeaked(probeReqs, mpPlainSecret, 'WechatMpMock 请求留痕');

    // 在 generateQrCode 前注入 token-invalid-once，验真业务接口首次 40001 自动强刷重试闭环
    const allReqsBeforeRetry = await wechatMock.getRequests();
    const retryAfterId = allReqsBeforeRetry[allReqsBeforeRetry.length - 1]?.id ?? 0;
    await wechatMock.setMode({ mode: 'token-invalid-once' });

    await generateClientQrCodeThroughUi(page, createdClient.id, {
      scene: `t=${tenantOn.tenantId}`,
      pagePath: 'pages/home/index',
    });
    const retryTrace = await wechatMock.getRequests({ afterId: retryAfterId });
    const firstQrHit = retryTrace.find((r) => r.path === '/wxa/getwxacodeunlimit');
    const refreshTokenHit = retryTrace.find((r) => r.path === '/cgi-bin/stable_token');
    const secondQrHit = [...retryTrace]
      .reverse()
      .find((r) => r.path === '/wxa/getwxacodeunlimit');
    expect(firstQrHit?.errcode, '首次小程序码请求应命中 token-invalid-once 注入的 40001').toBe(40001);
    expect(refreshTokenHit, '命中 40001 后必须自动触发 /cgi-bin/stable_token 强刷').toBeDefined();
    expect(secondQrHit?.errcode, '强刷后二次小程序码请求应成功返回 PNG (errcode=0)').toBe(0);

    // 注入 qrcode-error 验真 127016 二维码错误嗅探负测
    await wechatMock.setMode({ mode: 'qrcode-error', errcode: 41030, errmsg: 'invalid page' });
    await generateClientQrCodeThroughUi(page, createdClient.id, {
      scene: `e=${suffix}`,
      pagePath: 'pages/nonexistent/index',
      expectErrorCode: EXT_MEMBER_CODES.WECHAT_QRCODE_FAILED,
    });
    await wechatMock.reset({ resetMode: true, resetTokens: false });

    // ==================== 阶段 2：390×844 手机视口 H5 + Redis 只读取码 + 微信负测 + 66100 治理 ====================
    const mockPhone = buildTestPhone('136', seedNum, targetVariant === 'admin-web-vben' ? 21 : 11);
    const smsPhone = buildTestPhone('137', seedNum, targetVariant === 'admin-web-vben' ? 41 : 31);
    const mockNickname = `e2e_演示会员_${suffix}`;
    const updatedMockNickname = `e2e_演示已更_${suffix}`;

    const mp1 = await createMpPage();
    const tenantOnHomeUrl = buildMpPageUrl(e2eConfig.mpWebUrl, '/#/pages/home/index', {
      tenantId: tenantOn.tenantId,
    });
    await openMpHomePureMemberThroughUi(mp1.page, tenantOnHomeUrl);

    const tenantOnLoginUrl = buildMpPageUrl(e2eConfig.mpWebUrl, '/#/pages/auth/login', {
      tenantId: tenantOn.tenantId,
    });
    await mp1.page.goto(tenantOnLoginUrl, { waitUntil: 'domcontentloaded' });
    const mockLogin = await loginMpByMockThroughUi(mp1.page, {
      phone: mockPhone,
      nickname: mockNickname,
    });
    registerCleanup(async () => {
      await anonAppBase.withTenant(tenantOn.tenantId).withSession(mockLogin.tokenValue).logout().catch(() => {});
    });

    const tenantOnProfileUrl = buildMpPageUrl(e2eConfig.mpWebUrl, '/#/pages-member/profile/index', {
      tenantId: tenantOn.tenantId,
    });
    await updateMpProfileAndUploadAvatarThroughUi(mp1.page, tenantOnProfileUrl, {
      nickname: updatedMockNickname,
      avatarPngBuffer: createMinimalPngBytes(),
    });

    // 非法 PNG 魔数头像拒止（100004 FILE_GUARD_REJECTED）
    const mockMemberApi = anonAppBase.withTenant(tenantOn.tenantId).withSession(mockLogin.tokenValue);
    await mockMemberApi.uploadAvatarExpectError(buildFakeNonPngAvatarBuffer(), [100004]);

    // 第二手机视口：短信验证码登录（经只读 Redis 解析 {code}:{remaining}）
    const mp2 = await createMpPage();
    await mp2.page.goto(tenantOnLoginUrl, { waitUntil: 'domcontentloaded' });
    const smsLogin = await loginMpBySmsThroughUi(mp2.page, smsPhone, () =>
      readMemberSmsCodeFromRedis(redis, 'LOGIN', tenantOn.tenantId, smsPhone),
    );
    const smsMemberApi = anonAppBase.withTenant(tenantOn.tenantId).withSession(smsLogin.tokenValue);
    registerCleanup(async () => {
      await smsMemberApi.logout().catch(() => {});
    });

    // C 端长会话存活校验（> 1 天）与网关/单体租户锁死核验
    const appTokenRedisKey = `satoken:app:token:${smsLogin.tokenValue}`;
    expect(await redis.exists(appTokenRedisKey, false), 'C 端 satoken-app 应写入 Redis').toBe(true);
    expect(await redis.ttl(appTokenRedisKey, false), 'C 端长会话 TTL 应大于 86400 秒').toBeGreaterThan(
      86_400,
    );
    // 全站 Jackson 将 Long 序列化为字符串，按数值比较兼容 number/string 两种形态
    expect(Number(smsLogin.expireIn)).toBeGreaterThan(86_400);

    // 管理端 satoken-admin 无法访问 /app/member/profile（双登录体系隔离）
    const adminAsAppResp = await reqCtx.fetch(
      `${e2eConfig.apiBaseUrl.replace(/\/+$/, '')}/app/member/profile`,
      {
        method: 'GET',
        headers: { 'satoken-admin': tenantOnAdminLogin.tokenValue, 'X-Tenant-Id': tenantOn.tenantId },
      },
    );
    // 单体统一以 HTTP 200 + JSON 信封 code=401 返回未登录态，Cloud 网关可能直返 HTTP 401/403，兼容双口径核验
    const adminAsAppBody = (await adminAsAppResp.json().catch(() => ({}))) as { code?: number };
    expect(
      [401, 403].includes(adminAsAppResp.status()) ||
        (adminAsAppBody.code !== undefined && [401, 403].includes(adminAsAppBody.code)),
      `satoken-admin 访问 /app/member/profile 应被拒止（401/403），实际 HTTP=${adminAsAppResp.status()} code=${String(adminAsAppBody.code)}`,
    ).toBe(true);

    // 已登录 C 端会话伪造跨租户 X-Tenant-Id 仍强制锁死归属租户
    const lockedProfile = await smsMemberApi.withTenant(tenantB.tenantId).getProfile();
    expect(lockedProfile.memberId).toBe(smsLogin.memberId);

    // 微信授权登录建档 + 水印失配 127014 负测 + 重复绑号 127003 负测
    const wxMemberApiBase = anonAppBase.withTenant(tenantOn.tenantId).withMpAppId(mpAppId);
    const wxLogin = await wxMemberApiBase.loginByWechatMp({ jsCode: `e2e_js_${suffix}` });
    const wxMemberApi = wxMemberApiBase.withSession(wxLogin.tokenValue);
    registerCleanup(async () => {
      await wxMemberApi.logout().catch(() => {});
    });

    const wxIdentityRow = await db.queryOne<{ cnt: number }>(
      'SELECT COUNT(*) AS cnt FROM ext_member_identity WHERE tenant_id = ? AND member_id = ? AND app_id = ?',
      [tenantOn.tenantId, wxLogin.memberId, mpAppId],
    );
    expect(Number(wxIdentityRow?.cnt ?? 0)).toBeGreaterThanOrEqual(1);

    await wechatMock.setMode({ mode: 'phone-appid-mismatch', mismatchAppId: 'wx0000000000mismatch' });
    await wxMemberApi.bindWxPhoneExpectError(
      { phoneCode: `e2e_phone_mismatch_${suffix}` },
      [EXT_MEMBER_CODES.WECHAT_PHONE_FAILED],
    );
    await wechatMock.reset({ resetMode: true, resetTokens: false });

    await wxMemberApi.sendSmsCode({ phone: smsPhone, scene: 'BIND_PHONE' });
    const bindCode = await readMemberSmsCodeFromRedis(redis, 'BIND_PHONE', tenantOn.tenantId, smsPhone);
    await wxMemberApi.bindPhoneExpectError(
      { phone: smsPhone, code: bindCode },
      [EXT_MEMBER_CODES.PHONE_ALREADY_BOUND],
    );

    // 后台 66100 会员治理：精确检索脱敏 -> 详情 ADR-0007 明文 -> 强退离线 -> 停用 127002 -> 恢复
    await openExtMemberUsersPage(page);
    const searchedMember = await searchMemberByExactPhoneThroughUi(page, smsPhone);
    expect(searchedMember.id).toBe(smsLogin.memberId);
    await openMemberDetailAndVerifyPhoneThroughUi(page, smsLogin.memberId, smsPhone);

    await kickoutMemberThroughUi(page, smsLogin.memberId);
    await smsMemberApi.getProfileExpectError([401]);
    // Sa-Token 强退将令牌值覆写为踢下线标记 "-5"（或过期/物理移除为 null）
    const kickedAppTokenVal = await redis.get(appTokenRedisKey, false);
    expect(['-5', null], '强退离线后 Redis 令牌应覆写为 "-5" 或清除').toContain(kickedAppTokenVal);

    // 重新登录拿到有效会话后执行停用（先等待上一轮 LOGIN 短信冷却自然过期，避免触发 127019）
    await waitForMemberSmsCooldown(redis, 'LOGIN', tenantOn.tenantId, smsPhone);
    await anonAppBase.withTenant(tenantOn.tenantId).sendSmsCode({ phone: smsPhone, scene: 'LOGIN' });
    const reloginCode = await readMemberSmsCodeFromRedis(redis, 'LOGIN', tenantOn.tenantId, smsPhone);
    const smsRelogin = await anonAppBase
      .withTenant(tenantOn.tenantId)
      .loginBySms({ phone: smsPhone, code: reloginCode });
    await toggleMemberStatusThroughUi(page, smsLogin.memberId, 1);
    await anonAppBase
      .withTenant(tenantOn.tenantId)
      .withSession(smsRelogin.tokenValue)
      .getProfileExpectError([401]);
    // 停用会员后，服务端在短信 LOGIN 发码前置阶段（先于冷却检查）即拦截返回 127002
    await anonAppBase
      .withTenant(tenantOn.tenantId)
      .sendSmsCodeExpectError(
        { phone: smsPhone, scene: 'LOGIN' },
        [EXT_MEMBER_CODES.MEMBER_DISABLED],
      );
    await toggleMemberStatusThroughUi(page, smsLogin.memberId, 0);

    // ==================== 阶段 3：平台聚合单活切店清态与 101005 停用门店兜底视图 ====================
    await mp1.page.goto(tenantOnHomeUrl, { waitUntil: 'domcontentloaded' });
    await switchMpStoreThroughUi(mp1.page, tenantB.tenantId, { expectConfirmModal: true });
    const storageSnapshot = await mp1.page.evaluate(() => JSON.stringify({ ...window.localStorage }));
    expect(
      storageSnapshot,
      '平台聚合单活切店后本地缓存不应继续残留旧门店 satoken-app 令牌',
    ).not.toContain(mockLogin.tokenValue);

    await tenantGov.updateTestTenantStatus(tenantB.tenantId, 1);
    const tenantBHomeUrl = buildMpPageUrl(e2eConfig.mpWebUrl, '/#/pages/home/index', {
      tenantId: tenantB.tenantId,
    });
    await assertMpTenantUnavailableFallback(mp1.page, tenantBHomeUrl);
  });
});
