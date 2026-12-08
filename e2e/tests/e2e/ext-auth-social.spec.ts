import { request as playwrightRequest, type APIRequestContext } from '@playwright/test';
import {
  type AdminProfileResponse,
  type LoginConfigResponse,
  SolidApiClient,
} from '../../src/clients/api-client';
import {
  assertCloudInternalShellsReady,
  callThroughGatewayAndVerifyHeaders,
} from '../../src/clients/cloud-probe-client';
import {
  ExtAuthSocialApiClient,
  OidcMockIdpControlClient,
} from '../../src/clients/ext-auth-social-api-client';
import { RbacApiClient } from '../../src/clients/rbac-api-client';
import { TenantGovernanceApi } from '../../src/clients/tenant-api-client';
import { assertSameTokenRejected } from '../../src/core/cloud-parity-rules';
import type { E2eRuntimeConfig } from '../../src/core/config';
import { buildOtpCodeRedisKey, parseOtpCodeHash } from '../../src/core/ext-auth-otp-rules';
import {
  assertAdminProfileExtAuthSocialOn,
  assertExtUserSocialRowMinimalAndZeroPii,
  assertLoginConfigExtAuthSocialOn,
  assertMenuTreeExcludesExtAuthSocial,
  assertSocialLoginSuccessAuditRow,
  assertSocialUnbindOperLogRow,
  EXT_AUTH_SOCIAL_CODES,
  SOCIAL_LOGIN_SUCCESS_MSG,
  type SocialLoginAuditRow,
  type SocialOperLogAuditRow,
} from '../../src/core/ext-auth-social-rules';
import { expect, test } from '../../src/fixtures/test-fixtures';
import type { AdminWebVariant } from '../../src/pages/admin-actions';
import {
  clickSocialLoginAndExpectCancelled,
  clickSocialLoginAndWaitBindOverlay,
  completeSocialBindWithOtpSms,
  completeSocialBindWithPassword,
  loginDirectlyWithSocial,
  loginWithPasswordForSocialTest,
  openProfileSocialTab,
  openSocialLoginPage,
  switchObserveTenantForProfileSocial,
  triggerProfileSocialBind,
  unbindProfileSocialChannel,
  verifyStaleTokenCallbackBypass,
} from '../../src/pages/ext-auth-social-actions';
import type { DbProbe } from '../../src/probes/db-probe';

/**
 * 工单 #189 `ext-auth-social` 双端双态全栈黑盒 E2E 闭环验收（`@ext-auth-social`）：
 * 1. 基于本地零后门 RS256 OIDC + PKCE S256 Mock IdP 验证 B50 动态回调与 OIDC 标准验签；
 * 2. 单体（`bootstrap`）与 Cloud 微服务（`cloud-gateway` / `cloud-auth` / `cloud-system`）双态等效及零信任防护；
 * 3. 自研端（`admin-web`）与 VBen 端（`admin-web-vben`）全覆盖：
 *    ① 过期本地令牌直访 `/auth/social/callback` 放行；
 *    ② `BIND_REQUIRED` 零 URL/`localStorage` 泄露 + 账密绑定 + OTP 短信绑定 + `ext_user_social` 最小化零 PII 落库；
 *    ③ `LOGIN_READY` 直登 + `sys_login_log` 异步审计 + Mock IdP 协议计数核验；
 *    ④ 跨账号抢绑 `113006` 阻断与 `CANCELLED` 取消授权收口；
 *    ⑤ 超管跨租户观察态锁定归属租户 `0` 绑定与二次确认解绑及 `sys_oper_log` 审计；
 *    ⑥ 软删用户触发 `UserDeletedEvent` 级联软删 `ext_user_social` 后同外部身份可重新绑定。
 *
 * @author Ateng
 * @since 2026-12-08
 */

const BASE_ROLE_MENU_IDS = ['1000', '1100', '1101'];
const TENANT_PACKAGE_MENU_IDS = [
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
];

function logCleanupWarn(label: string, err: unknown): void {
  console.warn(`[e2e cleanup] ${label} 忽略:`, err instanceof Error ? err.message : err);
}

function allocateUniquePhone(variant: AdminWebVariant, midSix: string, seq: number): string {
  const prefix = variant === 'admin-web-vben' ? '15' : '13';
  return `${prefix}8${midSix}${String(seq).padStart(2, '0')}`;
}

async function pollDbRow<T extends Record<string, unknown>>(
  db: DbProbe,
  sql: string,
  params: readonly unknown[],
  predicate: (row: T | null) => boolean,
  description: string,
): Promise<T> {
  let matched: T | null = null;
  await expect
    .poll(
      async () => {
        const row = await db.queryOne<T>(sql, params);
        if (row && predicate(row)) {
          matched = row;
          return row;
        }
        return null;
      },
      { timeout: 15_000, intervals: [250, 500, 1_000], message: description },
    )
    .not.toBeNull();
  return matched!;
}

async function verifyCloudSocialGatewayAndZeroTrust(params: {
  e2eConfig: E2eRuntimeConfig;
  reqCtx: APIRequestContext;
  providerKey: string;
}): Promise<void> {
  const { e2eConfig, reqCtx, providerKey } = params;
  await assertCloudInternalShellsReady(
    reqCtx,
    e2eConfig.cloudAuthUrl,
    e2eConfig.cloudSystemUrl,
  );

  const gwAnonApi = new SolidApiClient(reqCtx, e2eConfig.apiBaseUrl);
  const gwLoginConfig = await callThroughGatewayAndVerifyHeaders<LoginConfigResponse>(
    gwAnonApi,
    'GET',
    '/admin/auth/login-config',
    { headers: { Origin: e2eConfig.adminWebUrl } },
    e2eConfig.adminWebUrl,
  );
  assertLoginConfigExtAuthSocialOn(gwLoginConfig, {
    expectedTenantEnabled: true,
    expectedCaptchaEnabled: false,
    expectedProviderKey: providerKey,
    expectedProviderType: 'OIDC',
  });

  // 网关白名单仅放行 /authorize 与 /callback；/bindings/** 非白名单必须匿名拦截 401
  const anonBindingsResp = await gwAnonApi.fetchRaw('GET', '/admin/ext/auth-social/bindings');
  const anonBindingsBody = (await anonBindingsResp.json().catch(() => ({}))) as { code?: number };
  expect(
    anonBindingsResp.status() === 401 || anonBindingsBody.code === 401,
    `Cloud 网关匿名直访 /admin/ext/auth-social/bindings 应拦截返回 401，实际 HTTP=${anonBindingsResp.status()} code=${String(anonBindingsBody.code)}`,
  ).toBe(true);

  // 绕过网关直击 cloud-auth /authorize 与 cloud-system /bindings 缺 SA-SAME-TOKEN 均应返 403
  const directAuthorizeResp = await reqCtx.fetch(
    `${e2eConfig.cloudAuthUrl.replace(/\/+$/, '')}/admin/ext/auth-social/authorize`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      data: { providerKey, mode: 'login', tenantCode: '000000' },
      timeout: 10_000,
    },
  );
  assertSameTokenRejected(
    {
      status: directAuthorizeResp.status(),
      headers: directAuthorizeResp.headers(),
      bodyText: await directAuthorizeResp.text(),
    },
    '绕过网关直击 cloud-auth /admin/ext/auth-social/authorize (缺 SA-SAME-TOKEN)',
  );

  const directBindingsResp = await reqCtx.fetch(
    `${e2eConfig.cloudSystemUrl.replace(/\/+$/, '')}/admin/ext/auth-social/bindings`,
    {
      method: 'GET',
      timeout: 10_000,
    },
  );
  assertSameTokenRejected(
    {
      status: directBindingsResp.status(),
      headers: directBindingsResp.headers(),
      bodyText: await directBindingsResp.text(),
    },
    '绕过网关直击 cloud-system /admin/ext/auth-social/bindings (缺 SA-SAME-TOKEN)',
  );
}

test.describe('第三方社交登录 ext-auth-social 双端双态黑盒闭环 @ext-auth-social', () => {
  test('覆盖 OIDC Mock IdP 动态回调、陈旧令牌放行、双路径绑定/直登、抢绑/取消、跨租户观察态绑定与用户级联重绑', async ({
    browser,
    page,
    e2eConfig,
    targetVariant,
    invariants,
    api,
    db,
    redis,
    registerCleanup,
  }) => {
    test.setTimeout(e2eConfig.serverMode === 'cloud' ? 600_000 : 480_000);

    if (!e2eConfig.adminPassword) {
      throw new Error(
        '未解析到超级管理员密码，请配置 E2E_ADMIN_PASSWORD 或在本地 application-local.yml 中设置 super-admin-password',
      );
    }

    const mockIdpUrl = process.env.E2E_SOCIAL_MOCK_IDP_URL?.trim() || '';
    if (!mockIdpUrl) {
      throw new Error(
        '未检测到 E2E_SOCIAL_MOCK_IDP_URL，请使用 "bash scripts/solid.sh test all --suite ext-auth-social" 运行以自动托管本地 RS256 OIDC Mock IdP',
      );
    }
    const providerKey = process.env.E2E_SOCIAL_PROVIDER_KEY?.trim() || 'oidc-e2e';
    const frontendOrigin = (
      targetVariant === 'admin-web-vben' ? e2eConfig.vbenWebUrl : e2eConfig.adminWebUrl
    ).replace(/\/+$/, '');

    // 0. 校验 Mock IdP 健康态、清理限流桶并核验 Cloud 零信任 / 登录前置元数据契约
    const mockControl = new OidcMockIdpControlClient(mockIdpUrl);
    const idpHealth = await mockControl.checkHealth();
    // 同一运行后端 JVM 会缓存首个前端触发的 Discovery 与 JWKS，跨端轮次重置时保留二者累计计数
    await mockControl.reset({ preserveDiscoveryStats: true });

    const socialRootApi = new ExtAuthSocialApiClient(api);
    await socialRootApi.cleanupRateLimitBuckets(redis);
    registerCleanup(async () => {
      await socialRootApi.cleanupRateLimitBuckets(redis).catch((err) => {
        logCleanupWarn('清理限流桶', err);
      });
    });

    const preLoginConfig = await api.getLoginConfig();
    assertLoginConfigExtAuthSocialOn(preLoginConfig, {
      expectedTenantEnabled: true,
      expectedCaptchaEnabled: false,
      expectedProviderKey: providerKey,
      expectedProviderType: 'OIDC',
    });

    const directCtx = await playwrightRequest.newContext();
    registerCleanup(async () => directCtx.dispose());
    if (e2eConfig.serverMode === 'cloud') {
      await verifyCloudSocialGatewayAndZeroTrust({
        e2eConfig,
        reqCtx: directCtx,
        providerKey,
      });
    }

    // 超管 API 登录，校验 enabledExtensions 含 auth-social 且动态路由 zero-menu 隔离
    const adminApiLogin = await api.login({
      username: e2eConfig.adminUsername,
      password: e2eConfig.adminPassword,
      tenantCode: '000000',
    });
    const adminApi = api.withAuth(adminApiLogin.tokenValue, '0');
    registerCleanup(async () => {
      await adminApi.logout().catch((err) => logCleanupWarn('超管 API 会话登出', err));
    });
    const adminInfo = await adminApi.getAuthInfo();
    assertAdminProfileExtAuthSocialOn(adminInfo, `${targetVariant} /admin/auth/info`);
    const adminRoutes = await adminApi.getAuthRoutes();
    assertMenuTreeExcludesExtAuthSocial(adminRoutes, `${targetVariant} /admin/auth/routes`);

    // 1. 通过接口制造 e2e_ 隔离测试数据（部门、角色、用户 A/B/C 与观察态租户）并登记 LIFO 清理
    const tag = targetVariant === 'admin-web-vben' ? 'vb' : 'aw';
    const rawTime = Date.now();
    const suffix = `${tag}_${rawTime.toString(36)}`;
    const shortSuffix = `${tag}${rawTime.toString(36).slice(-5)}`;
    const midSix = String(rawTime).slice(-6);
    const testUserPwd = 'E2eSocUser@2026';

    const genders = await adminApi.getActiveDictDataByType('sys_user_gender');
    const genderVal = genders[0]?.dictValue ?? '0';

    const deptId = await adminApi.createTestDept({
      parentId: '100',
      deptName: `e2e_soc_dept_${suffix}`,
    });
    registerCleanup(async () => {
      await adminApi.deleteDept(deptId).catch((err) => logCleanupWarn('删除部门', err));
    });

    const roleId = await adminApi.createTestRole({
      roleName: `e2e_soc_role_${suffix}`,
      roleKey: `e2e_soc_role_${suffix}`,
      menuIds: BASE_ROLE_MENU_IDS,
    });
    registerCleanup(async () => {
      await adminApi.deleteRoles([roleId]).catch((err) => logCleanupWarn('删除角色', err));
    });

    const userAUsername = `e2e_soc_a_${shortSuffix}`;
    const userAId = await adminApi.createTestUser({
      username: userAUsername,
      nickname: `社交A_${shortSuffix}`,
      password: testUserPwd,
      deptId,
      roleIds: [roleId],
      phone: allocateUniquePhone(targetVariant, midSix, 1),
      email: `e2e_soc_a_${suffix}@example.com`.toLowerCase(),
      gender: genderVal,
    });
    let userASoftDeleted = false;
    registerCleanup(async () => {
      if (!userASoftDeleted) {
        await adminApi
          .deleteUsers([userAId], [userAUsername])
          .catch((err) => logCleanupWarn('删除用户 A', err));
      }
    });

    const userBUsername = `e2e_soc_b_${shortSuffix}`;
    const userBPhone = allocateUniquePhone(targetVariant, midSix, 2);
    const userBId = await adminApi.createTestUser({
      username: userBUsername,
      nickname: `社交B_${shortSuffix}`,
      password: testUserPwd,
      deptId,
      roleIds: [roleId],
      phone: userBPhone,
      email: `e2e_soc_b_${suffix}@example.com`.toLowerCase(),
      gender: genderVal,
    });
    registerCleanup(async () => {
      await adminApi
        .deleteUsers([userBId], [userBUsername])
        .catch((err) => logCleanupWarn('删除用户 B', err));
    });

    const userCUsername = `e2e_soc_c_${shortSuffix}`;
    const userCId = await adminApi.createTestUser({
      username: userCUsername,
      nickname: `社交C_${shortSuffix}`,
      password: testUserPwd,
      deptId,
      roleIds: [roleId],
      phone: allocateUniquePhone(targetVariant, midSix, 3),
      email: `e2e_soc_c_${suffix}@example.com`.toLowerCase(),
      gender: genderVal,
    });
    registerCleanup(async () => {
      await adminApi
        .deleteUsers([userCId], [userCUsername])
        .catch((err) => logCleanupWarn('删除用户 C', err));
    });

    const rbacApi = new RbacApiClient(adminApi);
    await rbacApi.getRoleGrantableMenuTree();
    const tenantApi = new TenantGovernanceApi(adminApi);
    const pkgId = await tenantApi.createTestPackage({
      packageName: `e2e_soc_pkg_${shortSuffix}`,
      menuIds: TENANT_PACKAGE_MENU_IDS,
    });
    registerCleanup(async () => {
      await tenantApi.deletePackages([pkgId]).catch((err) => logCleanupWarn('删除测试套餐', err));
    });

    const obsTenantCode = `e2e_st_${shortSuffix}`;
    const obsTenantName = `e2e_社交观察租户_${shortSuffix}`;
    const obsTenant = await tenantApi.createTestTenant({
      tenantCode: obsTenantCode,
      tenantName: obsTenantName,
      packageId: pkgId,
      accountCount: 10,
      adminUsername: `e2e_ta_${shortSuffix}`,
      adminPassword: testUserPwd,
    });
    registerCleanup(async () => {
      await tenantApi
        .deleteTestTenants([obsTenant.tenantId], [obsTenantCode])
        .catch((err) => logCleanupWarn('删除观察租户', err));
    });

    const newContextAndPage = async () => {
      const ctx = await browser.newContext({
        baseURL: frontendOrigin,
        viewport: { width: 1440, height: 900 },
      });
      const newPage = await ctx.newPage();
      const detach = invariants.attachToPage(newPage);
      return {
        ctx,
        newPage,
        dispose: async () => {
          detach();
          await ctx.close();
        },
      };
    };

    // -------------------------------------------------------------------------
    // 场景 ①：携带过期/已服务端注销本地 Token 直访 /auth/social/callback 路由守卫必须放行
    // -------------------------------------------------------------------------
    const ctx1 = await newContextAndPage();
    try {
      const staleLogin = await loginWithPasswordForSocialTest(ctx1.newPage, targetVariant, {
        username: userAUsername,
        password: testUserPwd,
        tenantCode: '000000',
      });
      // 通过 API 注销该令牌，保留浏览器 localStorage 内的过期/失效残余令牌
      await api.withAuth(staleLogin.tokenValue, '0').logout();
      await verifyStaleTokenCallbackBypass(ctx1.newPage);
    } finally {
      await ctx1.dispose();
    }

    // -------------------------------------------------------------------------
    // 场景 ②A：首次扫码 BIND_REQUIRED -> 无 URL/localStorage 票据泄露 -> 密码绑定 -> 最小化零 PII 落库
    // -------------------------------------------------------------------------
    const subA = `e2e-sub-a-${suffix}`;
    const forbiddenEmailA = `pii_leak_a_${suffix}@example.com`;
    const forbiddenPhoneA = `+86199${midSix}11`;
    await mockControl.setSubject({
      sub: subA,
      name: `社交昵称A_${shortSuffix}`,
      preferredUsername: `social_a_${shortSuffix}`,
      picture: `${idpHealth.issuer}/__mock/avatar/e2e-social-a.png`,
      email: forbiddenEmailA,
      emailVerified: true,
      phoneNumber: forbiddenPhoneA,
      outcome: 'approve',
    });

    const ctx2a = await newContextAndPage();
    try {
      await openSocialLoginPage(ctx2a.newPage, {
        expectedTenantEnabled: true,
        expectedCaptchaEnabled: false,
        expectedProviderKey: providerKey,
        expectedProviderType: 'OIDC',
      });
      await clickSocialLoginAndWaitBindOverlay(ctx2a.newPage, targetVariant, providerKey, '000000');
      const boundALogin = await completeSocialBindWithPassword(ctx2a.newPage, targetVariant, {
        username: userAUsername,
        password: testUserPwd,
      });
      await api
        .withAuth(boundALogin.tokenValue, '0')
        .logout()
        .catch((err) => logCleanupWarn('登出用户 A 绑定会话', err));
    } finally {
      await ctx2a.dispose();
    }

    const rowA = await db.queryOne<Record<string, unknown>>(
      'SELECT * FROM ext_user_social WHERE tenant_id = ? AND provider_key = ? AND external_scope = ? AND external_user_id = ? AND deleted = 0 LIMIT 1',
      ['0', providerKey, idpHealth.issuer, subA],
    );
    assertExtUserSocialRowMinimalAndZeroPii(
      rowA,
      {
        tenantId: '0',
        userId: userAId,
        providerKey,
        providerType: 'OIDC',
        externalScope: idpHealth.issuer,
        externalUserId: subA,
        deleted: 0,
      },
      [forbiddenEmailA, forbiddenPhoneA],
      `${targetVariant} 密码首次绑定 ext_user_social`,
    );

    // -------------------------------------------------------------------------
    // 场景 ②B：切换外部主体触发 BIND_REQUIRED -> 短信 OTP 页签（免图形码）实名绑定
    // -------------------------------------------------------------------------
    const subB = `e2e-sub-b-${suffix}`;
    const forbiddenEmailB = `pii_leak_b_${suffix}@example.com`;
    await mockControl.setSubject({
      sub: subB,
      name: `社交昵称B_${shortSuffix}`,
      preferredUsername: `social_b_${shortSuffix}`,
      picture: `${idpHealth.issuer}/__mock/avatar/e2e-social-b.png`,
      email: forbiddenEmailB,
      emailVerified: true,
      outcome: 'approve',
    });

    const ctx2b = await newContextAndPage();
    try {
      await openSocialLoginPage(ctx2b.newPage, {
        expectedTenantEnabled: true,
        expectedCaptchaEnabled: false,
        expectedProviderKey: providerKey,
      });
      await clickSocialLoginAndWaitBindOverlay(ctx2b.newPage, targetVariant, providerKey, '000000');
      const boundBLogin = await completeSocialBindWithOtpSms(ctx2b.newPage, targetVariant, {
        phone: userBPhone,
        readOtpCode: async () => {
          const redisKey = buildOtpCodeRedisKey('0', 'sms', userBPhone);
          let code = '';
          await expect
            .poll(
              async () => {
                const raw = await redis.hgetall(redisKey, false);
                if (Object.keys(raw).length === 0) {
                  return '';
                }
                code = parseOtpCodeHash(raw, `Redis ${redisKey}`).code;
                return code;
              },
              { timeout: 5_000, intervals: [150, 300], message: `等待写入 OTP 验证码 ${redisKey}` },
            )
            .not.toBe('');
          return code;
        },
      });
      await api
        .withAuth(boundBLogin.tokenValue, '0')
        .logout()
        .catch((err) => logCleanupWarn('登出用户 B 绑定会话', err));
    } finally {
      await ctx2b.dispose();
    }

    const rowB = await db.queryOne<Record<string, unknown>>(
      'SELECT * FROM ext_user_social WHERE tenant_id = ? AND provider_key = ? AND external_scope = ? AND external_user_id = ? AND deleted = 0 LIMIT 1',
      ['0', providerKey, idpHealth.issuer, subB],
    );
    assertExtUserSocialRowMinimalAndZeroPii(
      rowB,
      {
        tenantId: '0',
        userId: userBId,
        providerKey,
        providerType: 'OIDC',
        externalScope: idpHealth.issuer,
        externalUserId: subB,
        deleted: 0,
      },
      [forbiddenEmailB],
      `${targetVariant} OTP 首次绑定 ext_user_social`,
    );

    // -------------------------------------------------------------------------
    // 场景 ③：已绑定主体复登 LOGIN_READY 直登 + sys_login_log 异步审计 + Mock IdP 协议计数核验
    // -------------------------------------------------------------------------
    await mockControl.setSubject({
      sub: subA,
      name: `社交昵称A_更新_${shortSuffix}`,
      preferredUsername: `social_a_${shortSuffix}`,
      picture: `${idpHealth.issuer}/__mock/avatar/e2e-social-a-v2.png`,
      outcome: 'approve',
    });

    const ctx3 = await newContextAndPage();
    try {
      await openSocialLoginPage(ctx3.newPage, {
        expectedTenantEnabled: true,
        expectedCaptchaEnabled: false,
        expectedProviderKey: providerKey,
      });
      const directRes = await loginDirectlyWithSocial(
        ctx3.newPage,
        targetVariant,
        providerKey,
        '000000',
      );
      await api
        .withAuth(directRes.auth.tokenValue, '0')
        .logout()
        .catch((err) => logCleanupWarn('登出用户 A 直登会话', err));
    } finally {
      await ctx3.dispose();
    }

    const socialLoginLogRow = await pollDbRow<SocialLoginAuditRow>(
      db,
      'SELECT username, status, msg FROM sys_login_log WHERE username = ? AND status = 0 AND msg = ? ORDER BY login_time DESC LIMIT 1',
      [userAUsername, SOCIAL_LOGIN_SUCCESS_MSG],
      (row) => row !== null,
      `等待社交直登成功审计落库 (${userAUsername})`,
    );
    assertSocialLoginSuccessAuditRow(
      socialLoginLogRow,
      userAUsername,
      `${targetVariant} 社交直登审计`,
    );

    const rowAAfterTouch = await db.queryOne<{ last_login_time: unknown }>(
      'SELECT last_login_time FROM ext_user_social WHERE tenant_id = ? AND provider_key = ? AND external_scope = ? AND external_user_id = ? AND deleted = 0 LIMIT 1',
      ['0', providerKey, idpHealth.issuer, subA],
    );
    expect(rowAAfterTouch?.last_login_time, '复登后应刷新 ext_user_social.last_login_time').toBeTruthy();

    const idpStats = await mockControl.getStats();
    expect(idpStats.discoveryCount, '服务端应实际请求 OIDC Discovery').toBeGreaterThanOrEqual(1);
    expect(idpStats.jwksCount, '服务端应实际拉取 RS256 JWKS 公钥集').toBeGreaterThanOrEqual(1);
    expect(idpStats.pkceVerifiedCount, '服务端与 Mock IdP 应完成 PKCE S256 校验').toBeGreaterThanOrEqual(
      1,
    );
    expect(
      idpStats.lastTokenRedirectUri,
      '底座 B50 动态回调覆写应精确对应当前运行前端 origin',
    ).toBe(`${frontendOrigin}/auth/social/callback`);

    // -------------------------------------------------------------------------
    // 场景 ④：跨账号抢绑 113006 阻断 + CANCELLED 取消授权收口
    // -------------------------------------------------------------------------
    await mockControl.setSubject({
      sub: subA,
      name: `社交昵称A_${shortSuffix}`,
      preferredUsername: `social_a_${shortSuffix}`,
      outcome: 'approve',
    });

    const ctx4Hijack = await newContextAndPage();
    try {
      const userCLogin = await loginWithPasswordForSocialTest(ctx4Hijack.newPage, targetVariant, {
        username: userCUsername,
        password: testUserPwd,
        tenantCode: '000000',
      });
      await openProfileSocialTab(ctx4Hijack.newPage);
      const hijackRes = await triggerProfileSocialBind(ctx4Hijack.newPage, providerKey, 'error');
      expect(hijackRes.envelope.code).toBe(EXT_AUTH_SOCIAL_CODES.SOCIAL_ACCOUNT_ALREADY_BOUND);
      await api
        .withAuth(userCLogin.tokenValue, '0')
        .logout()
        .catch((err) => logCleanupWarn('登出用户 C 抢绑会话', err));
    } finally {
      await ctx4Hijack.dispose();
    }

    const rowAAfterHijack = await db.queryOne<{ user_id: string | number }>(
      'SELECT user_id FROM ext_user_social WHERE tenant_id = ? AND provider_key = ? AND external_scope = ? AND external_user_id = ? AND deleted = 0 LIMIT 1',
      ['0', providerKey, idpHealth.issuer, subA],
    );
    expect(String(rowAAfterHijack?.user_id)).toBe(userAId);

    const ctx4Cancel = await newContextAndPage();
    try {
      await mockControl.setSubject({
        sub: `e2e-sub-cancel-${suffix}`,
        outcome: 'cancel',
        cancelError: 'access_denied',
        cancelErrorDescription: 'e2e_user_cancelled',
      });
      await openSocialLoginPage(ctx4Cancel.newPage, {
        expectedTenantEnabled: true,
        expectedCaptchaEnabled: false,
        expectedProviderKey: providerKey,
      });
      await clickSocialLoginAndExpectCancelled(ctx4Cancel.newPage, providerKey, '000000');
      await ctx4Cancel.newPage.getByTestId('social-callback-back-btn').click();
      await expect(ctx4Cancel.newPage).toHaveURL(/\/login/);
    } finally {
      await ctx4Cancel.dispose();
    }

    // -------------------------------------------------------------------------
    // 场景 ⑤：超管跨租户观察态 -> 个人中心 ownerTenantId=0 锁定绑定与二次确认解绑
    // -------------------------------------------------------------------------
    const subAdmin = `e2e-sub-admin-${suffix}`;
    await mockControl.setSubject({
      sub: subAdmin,
      name: `超管社交_${shortSuffix}`,
      preferredUsername: `admin_soc_${shortSuffix}`,
      picture: `${idpHealth.issuer}/__mock/avatar/e2e-admin.png`,
      outcome: 'approve',
    });

    const adminUiLogin = await loginWithPasswordForSocialTest(page, targetVariant, {
      username: e2eConfig.adminUsername,
      password: e2eConfig.adminPassword,
      tenantCode: '000000',
    });
    const adminUiSessionApi = api.withAuth(adminUiLogin.tokenValue, '0');
    registerCleanup(async () => {
      await adminUiSessionApi.logout().catch((err) => logCleanupWarn('超管 UI 会话登出', err));
    });

    await switchObserveTenantForProfileSocial(page, {
      tenantId: obsTenant.tenantId,
      tenantName: obsTenantName,
    });
    await openProfileSocialTab(page);
    await expect(page.getByTestId('profile-social-observation-hint')).toBeVisible();

    await triggerProfileSocialBind(page, providerKey, 'bound');

    // 验证即使超管正处于观察租户视角，个人中心绑定关系严格锁定于本人归属租户 "0"
    const rowAdminBound = await db.queryOne<Record<string, unknown>>(
      'SELECT * FROM ext_user_social WHERE provider_key = ? AND external_scope = ? AND external_user_id = ? AND deleted = 0 LIMIT 1',
      [providerKey, idpHealth.issuer, subAdmin],
    );
    assertExtUserSocialRowMinimalAndZeroPii(
      rowAdminBound,
      {
        tenantId: '0',
        userId: (adminInfo as AdminProfileResponse).userId,
        providerKey,
        providerType: 'OIDC',
        externalScope: idpHealth.issuer,
        externalUserId: subAdmin,
        deleted: 0,
      },
      [],
      `${targetVariant} 超管跨租户观察态锁定归属租户 0 绑定`,
    );

    await unbindProfileSocialChannel(page, providerKey);

    const rowAdminUnbound = await pollDbRow<Record<string, unknown>>(
      db,
      'SELECT id, tenant_id, user_id, provider_key, provider_type, external_scope, external_user_id, deleted FROM ext_user_social WHERE provider_key = ? AND external_scope = ? AND external_user_id = ? ORDER BY bound_time DESC, id DESC LIMIT 1',
      [providerKey, idpHealth.issuer, subAdmin],
      (row) => row !== null && Number(row.deleted ?? 0) !== 0,
      '等待超管解绑后 ext_user_social.deleted 变为非 0',
    );
    expect(Number(rowAdminUnbound.deleted)).not.toBe(0);

    const unbindOperRow = await pollDbRow<SocialOperLogAuditRow>(
      db,
      "SELECT user_name, module, status, request_params FROM sys_oper_log WHERE user_name = ? AND module = '社交账号绑定' AND operate_type = 3 ORDER BY operate_time DESC, id DESC LIMIT 1",
      [e2eConfig.adminUsername],
      (row) => row !== null,
      '等待个人中心社交解绑异步操作审计落库',
    );
    assertSocialUnbindOperLogRow(
      unbindOperRow,
      e2eConfig.adminUsername,
      `${targetVariant} 解绑操作审计`,
    );

    // -------------------------------------------------------------------------
    // 场景 ⑥：删除用户级联软删 ext_user_social -> 同外部身份可重新绑定其他账号
    // -------------------------------------------------------------------------
    await adminApi.deleteUsers([userAId], [userAUsername]);
    userASoftDeleted = true;

    await pollDbRow<Record<string, unknown>>(
      db,
      'SELECT id, deleted FROM ext_user_social WHERE tenant_id = ? AND provider_key = ? AND external_scope = ? AND external_user_id = ? ORDER BY bound_time DESC, id DESC LIMIT 1',
      ['0', providerKey, idpHealth.issuer, subA],
      (row) => row !== null && Number(row.deleted ?? 0) !== 0,
      `等待删除用户 ${userAUsername} 级联软删 ext_user_social`,
    );

    await mockControl.setSubject({
      sub: subA,
      name: `社交昵称A_重绑_${shortSuffix}`,
      preferredUsername: `social_a_rebind_${shortSuffix}`,
      outcome: 'approve',
    });

    const ctx6 = await newContextAndPage();
    try {
      await openSocialLoginPage(ctx6.newPage, {
        expectedTenantEnabled: true,
        expectedCaptchaEnabled: false,
        expectedProviderKey: providerKey,
      });
      await clickSocialLoginAndWaitBindOverlay(ctx6.newPage, targetVariant, providerKey, '000000');
      const rebindCLogin = await completeSocialBindWithPassword(ctx6.newPage, targetVariant, {
        username: userCUsername,
        password: testUserPwd,
      });
      await api
        .withAuth(rebindCLogin.tokenValue, '0')
        .logout()
        .catch((err) => logCleanupWarn('登出用户 C 重绑会话', err));
    } finally {
      await ctx6.dispose();
    }

    const rowAReboundToC = await db.queryOne<Record<string, unknown>>(
      'SELECT * FROM ext_user_social WHERE tenant_id = ? AND provider_key = ? AND external_scope = ? AND external_user_id = ? AND deleted = 0 LIMIT 1',
      ['0', providerKey, idpHealth.issuer, subA],
    );
    assertExtUserSocialRowMinimalAndZeroPii(
      rowAReboundToC,
      {
        tenantId: '0',
        userId: userCId,
        providerKey,
        providerType: 'OIDC',
        externalScope: idpHealth.issuer,
        externalUserId: subA,
        deleted: 0,
      },
      [],
      `${targetVariant} 原外部身份重新绑定用户 C`,
    );
  });
});
