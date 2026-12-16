import { randomUUID } from 'node:crypto';
import { SolidApiClient } from '../../src/clients/api-client';
import { ExtSsoServerApiClient, type SsoClientSaveInput } from '../../src/clients/ext-sso-server-api-client';
import { RbacApiClient } from '../../src/clients/rbac-api-client';
import { TenantGovernanceApi } from '../../src/clients/tenant-api-client';
import { assertSameTokenRejected } from '../../src/core/cloud-parity-rules';
import {
  assertCorsDynamicAllowHeaders,
  assertCorsOriginDenied,
  assertCorsPublicReadOnlyHeaders,
  assertDiscoveryDocumentValid,
  assertJwksZeroPrivateFields,
  assertSsoServerEnabledInProfileAndRoutes,
  assertUserInfoStrictlyScoped,
  EXT_SSO_SERVER_ERROR_CODES,
  generatePkceS256Pair,
  SSO_CORS_ORIGINS_REDIS_KEY,
  SSO_SERVER_MENU_IDS,
  verifyRs256JwtWithJwks,
} from '../../src/core/ext-sso-server-rules';
import { expect, test } from '../../src/fixtures/test-fixtures';
import { startLoginConfigResponseWait, type AdminWebVariant } from '../../src/pages/admin-actions';
import {
  approveOrDenyConsentThroughUi,
  installLoopbackCallbackInterceptor,
  loginThroughUiWithOptionalMfa,
  verifyAndRevokePersonalGrantThroughUi,
  verifyLoginOpenRedirectRejectedThroughUi,
  verifySsoConsoleTabsThroughUi,
  verifyZeroMenuForbiddenDualExitThroughUi,
} from '../../src/pages/ext-sso-server-actions';
import { generateTotp, getTotpTimeStep, waitForNextTotpStep } from '../../src/utils/totp';

/**
 * `ext-sso-server` 企业统一身份源（OAuth 2.0 / OIDC 1.0 Core IdP）全栈双端双态 E2E 闭环测试套件（`@ext-sso-server`）：
 * 零测试后门、全流程经真实 HTTP / Redis / Playwright 双前端（`admin-web` 与 `admin-web-vben`）与
 * 双部署架构（`monolith` 与 `cloud`）闭环验证 14 项核心契约与 Cloud `SA-SAME-TOKEN` 零信任防绕过门禁。
 *
 * @author Ateng
 * @since 2026-12-15
 */

const CALLBACK_ORIGIN = 'http://127.0.0.1:28999';
const CALLBACK_URI = `${CALLBACK_ORIGIN}/callback`;
const POST_LOGOUT_URI = `${CALLBACK_ORIGIN}/post-logout`;
const ALLOWED_WEB_ORIGIN = 'http://127.0.0.1:28998';
const DENIED_WEB_ORIGIN = 'http://evil-origin.example:28997';

function buildUniqueTag(variant: AdminWebVariant, label: string): string {
  const shortVar = variant === 'admin-web-vben' ? 'vb' : 'aw';
  const rand = randomUUID().replaceAll('-', '').slice(0, 6);
  return `${shortVar}_${label}_${Date.now().toString(36)}_${rand}`;
}

function getBaseUrlForVariant(
  variant: AdminWebVariant,
  adminWebUrl: string,
  vbenWebUrl: string,
): string {
  return variant === 'admin-web-vben' ? vbenWebUrl : adminWebUrl;
}

function collectTenantPackageMenuIds(
  nodes: Array<{ id: string; platformOnly?: boolean; children?: unknown[] }>,
  options: { includeSsoServer: boolean },
): string[] {
  const excluded = options.includeSsoServer
    ? new Set<string>()
    : new Set<string>(SSO_SERVER_MENU_IDS.ALL);
  const collected = new Set<string>();
  const walk = (
    list: Array<{ id: string; platformOnly?: boolean; children?: unknown[] }>,
  ): void => {
    for (const node of list) {
      if (node.platformOnly === true) {
        continue;
      }
      const id = String(node.id);
      if (!excluded.has(id)) {
        collected.add(id);
      }
      if (Array.isArray(node.children) && node.children.length > 0) {
        walk(
          node.children as Array<{
            id: string;
            platformOnly?: boolean;
            children?: unknown[];
          }>,
        );
      }
    }
  };
  walk(nodes);
  if (options.includeSsoServer) {
    for (const id of SSO_SERVER_MENU_IDS.ALL) {
      if (id !== SSO_SERVER_MENU_IDS.ROTATE_KEY) {
        collected.add(id);
      }
    }
  }
  return Array.from(collected);
}

async function computeFreshTotpCode(
  secret: string,
  clockOffsetMs: number,
): Promise<{ code: string; step: number }> {
  const period = 30;
  let adjusted = Date.now() + clockOffsetMs;
  let step = getTotpTimeStep(adjusted, period);
  if (period - (Math.floor(adjusted / 1000) % period) <= 5) {
    step = await waitForNextTotpStep(step, { period, clockOffsetMs });
    adjusted = Date.now() + clockOffsetMs;
  }
  return {
    code: generateTotp(secret, { period, timestampMs: adjusted }),
    step,
  };
}

test.describe('企业统一身份源全栈双端双态闭环 @ext-sso-server', () => {
  test.describe.configure({ mode: 'serial' });

  test('场景1与场景7: Zero-Menu+MFA 授权码+PKCE 裁剪授权、RS256/at_hash/方案A 核验与控制台三页签巡检', async ({
    browser,
    page,
    request,
    e2eConfig,
    targetVariant,
    invariants,
    api,
    registerCleanup,
  }) => {
    const tag = buildUniqueTag(targetVariant, 's1');
    const compact = tag.replaceAll(/[^A-Za-z0-9]/g, '').slice(0, 14);
    const superLogin = await api.login({
      username: e2eConfig.adminUsername,
      password: e2eConfig.adminPassword,
    });
    const superAdminApi = api.withAuth(superLogin.tokenValue, '0');
    registerCleanup(async () => {
      await superAdminApi.logout();
    });

    const superProfile = await superAdminApi.getAuthInfo();
    const superRoutes = await superAdminApi.getAuthRoutes();
    assertSsoServerEnabledInProfileAndRoutes(
      superProfile,
      superRoutes,
      `${targetVariant} 超管`,
      { expectMenuRoute: true, expectKeyRotatePerm: true },
    );

    const ssoAdminApi = new ExtSsoServerApiClient(superAdminApi, e2eConfig.apiBaseUrl);
    const keysOverview = await ssoAdminApi.getKeysOverview();
    const activeKey = keysOverview.keys.find((k) => k.status === 'ACTIVE');
    expect(activeKey, '平台应存在 ACTIVE JWK 签名密钥').toBeTruthy();

    // 创建 e2e_ 部门、零菜单角色与零菜单员工（带 email/phone，为 Scope 裁剪对照）
    const deptId = await superAdminApi.createTestDept({
      parentId: '100',
      deptName: `e2e_sso_dept_${tag}`,
    });
    registerCleanup(async () => {
      await superAdminApi.deleteDept(deptId);
    });

    const zeroRoleId = await superAdminApi.createTestRole({
      roleName: `e2e_sso_zrole_${tag}`,
      roleKey: `e2e_sso_zrole_${tag}`,
      menuIds: [],
    });
    registerCleanup(async () => {
      await superAdminApi.deleteRoles([zeroRoleId]);
    });

    const zeroUsername = `e2e_ssoz_${compact}`;
    const zeroPassword = `SsoZ#${compact.slice(0, 6)}9a`;
    const zeroEmail = `e2e_${compact}@example.com`;
    const zeroPhone = '13800138991';
    const zeroNickname = `SSO零菜单_${compact}`;
    const zeroUserId = await superAdminApi.createTestUser({
      username: zeroUsername,
      nickname: zeroNickname,
      password: zeroPassword,
      deptId,
      roleIds: [zeroRoleId],
      email: zeroEmail,
      phone: zeroPhone,
    });
    registerCleanup(async () => {
      await superAdminApi.deleteUsers([zeroUserId], [zeroUsername]);
    });

    // 如已开启 ext-auth-mfa，则为零菜单员工绑定真实 TOTP，用于端到端验收 P0 MFA 挑战
    let mfaSecret: string | undefined;
    let mfaAfterStep: number | undefined;
    let clockOffsetMs = 0;
    if (superProfile.enabledExtensions?.includes('auth-mfa')) {
      const serverClockBefore = await api.getServerClockMs();
      clockOffsetMs = serverClockBefore - Date.now();
      const preUserLogin = await api.login({ username: zeroUsername, password: zeroPassword });
      const preUserApi = api.withAuth(preUserLogin.tokenValue, '0');
      const bindInit = await preUserApi.call<{ bindToken: string; secret: string }>(
        'POST',
        '/admin/ext/auth-mfa/personal/bind/init',
      );
      const { code: totpCode, step: bindStep } = await computeFreshTotpCode(
        bindInit.secret,
        clockOffsetMs,
      );
      await preUserApi.call('POST', '/admin/ext/auth-mfa/personal/bind/confirm', {
        data: { bindToken: bindInit.bindToken, totpCode },
      });
      await preUserApi.logout();
      mfaSecret = bindInit.secret;
      mfaAfterStep = bindStep;
    }

    // 创建标准机密客户端（支持 client_secret_basic / post，强制 PKCE S256，手动 Consent）
    const clientId = `e2e_sso_c1_${tag}`;
    const createdClient = await ssoAdminApi.createClient({
      clientId,
      clientName: `e2e_机密应用_${tag}`,
      clientType: 'CONFIDENTIAL',
      tokenEndpointAuthMethods: ['client_secret_basic', 'client_secret_post'],
      authorizedGrantTypes: ['authorization_code', 'refresh_token'],
      redirectUris: [CALLBACK_URI],
      postLogoutRedirectUris: [POST_LOGOUT_URI],
      allowedOrigins: [ALLOWED_WEB_ORIGIN],
      allowedScopes: ['openid', 'profile', 'email', 'phone'],
      requirePkce: true,
      autoApprove: false,
      allowCrossTenant: false,
    });
    expect(createdClient.plainSecret).toBeTruthy();
    const primarySecret = createdClient.plainSecret as string;
    const clientRecordId = createdClient.client.id;
    registerCleanup(async () => {
      await ssoAdminApi.deleteClient(clientRecordId);
    });

    // 验证列表与详情接口绝不再度透出明文密钥
    const clientDetail = await ssoAdminApi.getClientDetail(clientRecordId);
    expect(clientDetail.secretMask).toBeTruthy();
    expect(JSON.stringify(clientDetail)).not.toContain(primarySecret);

    // 1.1 零菜单员工浏览器先通过 /oauth2/authorize -> 302 /sso/consent?auth_req_id=...
    const pkce = generatePkceS256Pair();
    const state = `st_${tag}`;
    const nonce = `nc_${tag}`;
    const anonClient = new ExtSsoServerApiClient(
      new SolidApiClient(request, e2eConfig.apiBaseUrl),
      e2eConfig.apiBaseUrl,
    );
    const authRes = await anonClient.initiateAuthorize({
      response_type: 'code',
      client_id: clientId,
      redirect_uri: CALLBACK_URI,
      scope: 'openid profile email phone',
      state,
      nonce,
      code_challenge: pkce.codeChallenge,
      code_challenge_method: pkce.codeChallengeMethod,
    });
    expect(authRes.status).toBe(302);
    expect(authRes.parsedLocation?.pathname).toBe('/sso/consent');
    const authReqId = authRes.parsedLocation?.searchParams.get('auth_req_id');
    expect(authReqId).toBeTruthy();

    // 1.2 独立干净浏览器上下文：未登录直访 /sso/consent?auth_req_id=... -> 自动携带 redirect 跳登录 -> 含 MFA 完成认证 -> 回跳 Consent
    const userContext = await browser.newContext({
      baseURL: getBaseUrlForVariant(targetVariant, e2eConfig.adminWebUrl, e2eConfig.vbenWebUrl),
      viewport: { width: 1440, height: 900 },
    });
    const userPage = await userContext.newPage();
    const detachUser = invariants.attachToPage(userPage);
    const removeCallbackRoute = await installLoopbackCallbackInterceptor(userPage, CALLBACK_ORIGIN);

    try {
      const loginConfigPromise = startLoginConfigResponseWait(userPage, false);
      await userPage.goto(`/sso/consent?auth_req_id=${encodeURIComponent(authReqId!)}`);
      await userPage.waitForURL(
        (url) => url.pathname === '/login' || url.pathname === '/auth/login',
        { timeout: 15_000 },
      );
      await loginConfigPromise;

      const landedLoginUrl = new URL(userPage.url());
      const redirectParam = landedLoginUrl.searchParams.get('redirect') ?? '';
      expect(redirectParam).toContain('/sso/consent');

      await loginThroughUiWithOptionalMfa(
        userPage,
        targetVariant,
        { username: zeroUsername, password: zeroPassword, tenantCode: '000000' },
        {
          targetUrl: `${landedLoginUrl.pathname}${landedLoginUrl.search}`,
          mfaSecret,
          clockOffsetMs,
          mfaAfterStep,
        },
      );

      // 1.3 在 Consent 页校验 openid 不可取消、手动取消勾选 email 后批准，截获回调 URL
      const callbackUrl = await approveOrDenyConsentThroughUi(userPage, {
        action: 'approve',
        callbackOrigin: CALLBACK_ORIGIN,
        uncheckScopes: ['email'],
        expectedUsername: zeroUsername,
        expectedScopes: ['openid', 'profile', 'email', 'phone'],
      });
      expect(callbackUrl.searchParams.get('state')).toBe(state);
      const authCode = callbackUrl.searchParams.get('code');
      expect(authCode).toBeTruthy();

      // 1.4 换票（Basic 认证 + PKCE code_verifier）并核验 id_token RS256/at_hash/Claims 与 UserInfo 方案 A 裁剪
      const tokenRes = await anonClient.exchangeToken(
        {
          grantType: 'authorization_code',
          clientId,
          clientSecret: primarySecret,
          code: authCode!,
          redirectUri: CALLBACK_URI,
          codeVerifier: pkce.codeVerifier,
        },
        'basic',
      );
      expect(tokenRes.status).toBe(200);
      expect(tokenRes.body?.access_token).toBeTruthy();
      expect(tokenRes.body?.refresh_token).toBeTruthy();
      expect(tokenRes.body?.id_token).toBeTruthy();

      const jwksRes = await anonClient.fetchJwks();
      expect(jwksRes.status).toBe(200);
      expect(jwksRes.body?.keys?.length).toBeGreaterThan(0);

      const verifiedIdToken = verifyRs256JwtWithJwks(tokenRes.body!.id_token!, jwksRes.body!.keys, {
        issuer: e2eConfig.apiBaseUrl,
        audience: clientId,
        subject: zeroUserId,
        tenantId: '0',
        tenantCode: '000000',
        nonce,
        accessToken: tokenRes.body!.access_token,
      });
      expect(verifiedIdToken.kid).toBe(activeKey!.kid);

      const userInfoRes = await anonClient.fetchUserInfo(tokenRes.body!.access_token);
      expect(userInfoRes.status).toBe(200);
      assertUserInfoStrictlyScoped(userInfoRes.body!, ['openid', 'profile', 'phone'], {
        subject: zeroUserId,
        tenantId: '0',
        tenantCode: '000000',
        username: zeroUsername,
        nickname: zeroNickname,
        phone: zeroPhone,
      });

      // 1.5 授权码单次消费防重放
      const replayTokenRes = await anonClient.exchangeToken(
        {
          grantType: 'authorization_code',
          clientId,
          clientSecret: primarySecret,
          code: authCode!,
          redirectUri: CALLBACK_URI,
          codeVerifier: pkce.codeVerifier,
        },
        'basic',
      );
      expect([400, 401]).toContain(replayTokenRes.status);
      expect(replayTokenRes.body?.access_token).toBeFalsy();
    } finally {
      await removeCallbackRoute();
      detachUser();
      await userContext.close();
    }

    // 7. 管理台 /ext/sso-server 三页签 UI 巡检（确认列表、授权记录与密钥管理均可正常加载且无密文泄密）
    await loginThroughUiWithOptionalMfa(page, targetVariant, {
      username: e2eConfig.adminUsername,
      password: e2eConfig.adminPassword,
      tenantCode: '000000',
    });
    await verifySsoConsoleTabsThroughUi(page, targetVariant, {
      clientRecordId,
      clientIdText: clientId,
      expectedActiveKid: activeKey!.kid,
    });
  });

  test('场景2~4与场景6: Discovery/JWKS/动态CORS、Public客户端刷新轮转、Consent拒绝与创建校验护栏', async ({
    browser,
    request,
    e2eConfig,
    targetVariant,
    invariants,
    api,
    redis,
    registerCleanup,
  }) => {
    const tag = buildUniqueTag(targetVariant, 's2');
    const compact = tag.replaceAll(/[^A-Za-z0-9]/g, '').slice(0, 14);
    const superLogin = await api.login({
      username: e2eConfig.adminUsername,
      password: e2eConfig.adminPassword,
    });
    const superAdminApi = api.withAuth(superLogin.tokenValue, '0');
    registerCleanup(async () => {
      await superAdminApi.logout();
    });

    const ssoAdminApi = new ExtSsoServerApiClient(superAdminApi, e2eConfig.apiBaseUrl);
    const anonClient = new ExtSsoServerApiClient(
      new SolidApiClient(request, e2eConfig.apiBaseUrl),
      e2eConfig.apiBaseUrl,
    );

    // 创建公共客户端（无密钥 + 强制 PKCE S256 + 动态 CORS Origin 白名单）
    const pubClientId = `e2e_sso_pub_${tag}`;
    const createdPub = await ssoAdminApi.createClient({
      clientId: pubClientId,
      clientName: `e2e_公共SPA_${tag}`,
      clientType: 'PUBLIC',
      tokenEndpointAuthMethods: ['none'],
      authorizedGrantTypes: ['authorization_code', 'refresh_token'],
      redirectUris: [CALLBACK_URI],
      allowedOrigins: [ALLOWED_WEB_ORIGIN],
      allowedScopes: ['openid', 'profile'],
      requirePkce: true,
      autoApprove: false,
      allowCrossTenant: false,
    });
    expect(createdPub.plainSecret).toBeFalsy();
    const pubRecordId = createdPub.client.id;
    registerCleanup(async () => {
      await ssoAdminApi.deleteClient(pubRecordId);
    });

    // 场景 3: Discovery & JWKS 零私钥 + Redis CORS 投影核验 + 放行/拦截矩阵
    const discRes = await anonClient.fetchDiscovery({ Origin: DENIED_WEB_ORIGIN });
    expect(discRes.status).toBe(200);
    assertDiscoveryDocumentValid(discRes.body!, e2eConfig.apiBaseUrl);
    assertCorsPublicReadOnlyHeaders(discRes.headers, 'Discovery 公开只读 CORS');

    const jwksRes = await anonClient.fetchJwks({ Origin: DENIED_WEB_ORIGIN });
    expect(jwksRes.status).toBe(200);
    assertJwksZeroPrivateFields(jwksRes.body!.keys, 'JWKS 公钥端点');
    assertCorsPublicReadOnlyHeaders(jwksRes.headers, 'JWKS 公开只读 CORS');

    const corsMembers = await redis.smembers(SSO_CORS_ORIGINS_REDIS_KEY, false);
    expect(corsMembers).toContain(ALLOWED_WEB_ORIGIN);

    const allowedPreflight = await anonClient.probeCors('OPTIONS', '/oauth2/token', {
      Origin: ALLOWED_WEB_ORIGIN,
      'Access-Control-Request-Method': 'POST',
    });
    expect([200, 204]).toContain(allowedPreflight.status);
    assertCorsDynamicAllowHeaders(allowedPreflight.headers, ALLOWED_WEB_ORIGIN, '/oauth2/token 预检');

    const deniedPreflight = await anonClient.probeCors('OPTIONS', '/oauth2/userinfo', {
      Origin: DENIED_WEB_ORIGIN,
      'Access-Control-Request-Method': 'GET',
    });
    assertCorsOriginDenied(deniedPreflight.status, deniedPreflight.headers, '/oauth2/userinfo 越权预检');

    // 场景 2: Public 客户端拒绝对明文 plain 或缺失 code_challenge 放行
    const missingChallengeRes = await anonClient.initiateAuthorize({
      response_type: 'code',
      client_id: pubClientId,
      redirect_uri: CALLBACK_URI,
      scope: 'openid profile',
      state: `st_nopkce_${tag}`,
    });
    expect(
      missingChallengeRes.status === 400 ||
        Boolean(missingChallengeRes.parsedLocation?.searchParams.get('error')),
    ).toBe(true);

    const plainChallengeRes = await anonClient.initiateAuthorize({
      response_type: 'code',
      client_id: pubClientId,
      redirect_uri: CALLBACK_URI,
      scope: 'openid profile',
      state: `st_plain_${tag}`,
      code_challenge: 'e2e_plain_challenge_value_over_43_chars_long_12345',
      code_challenge_method: 'plain',
    });
    expect(
      plainChallengeRes.status === 400 ||
        Boolean(plainChallengeRes.parsedLocation?.searchParams.get('error')),
    ).toBe(true);

    // 为场景 2 与场景 4 创建普通测试用户
    const deptId = await superAdminApi.createTestDept({
      parentId: '100',
      deptName: `e2e_sso_d2_${tag}`,
    });
    registerCleanup(async () => {
      await superAdminApi.deleteDept(deptId);
    });
    const roleId = await superAdminApi.createTestRole({
      roleName: `e2e_sso_r2_${tag}`,
      roleKey: `e2e_sso_r2_${tag}`,
      menuIds: [],
    });
    registerCleanup(async () => {
      await superAdminApi.deleteRoles([roleId]);
    });
    const pubUser = `e2e_ssop_${compact}`;
    const pubPwd = `SsoP#${compact.slice(0, 6)}9b`;
    const pubUserId = await superAdminApi.createTestUser({
      username: pubUser,
      nickname: `PublicUser_${compact}`,
      password: pubPwd,
      deptId,
      roleIds: [roleId],
    });
    registerCleanup(async () => {
      await superAdminApi.deleteUsers([pubUserId], [pubUser]);
    });

    // 场景 4: Consent 拒绝流程 (error=access_denied) + 授权请求单次防重放
    const denyAuthRes = await anonClient.initiateAuthorize({
      response_type: 'code',
      client_id: pubClientId,
      redirect_uri: CALLBACK_URI,
      scope: 'openid profile',
      state: `st_deny_${tag}`,
      code_challenge: generatePkceS256Pair().codeChallenge,
      code_challenge_method: 'S256',
    });
    expect(denyAuthRes.status).toBe(302);
    const denyReqId = denyAuthRes.parsedLocation!.searchParams.get('auth_req_id')!;

    const ctx = await browser.newContext({
      baseURL: getBaseUrlForVariant(targetVariant, e2eConfig.adminWebUrl, e2eConfig.vbenWebUrl),
      viewport: { width: 1440, height: 900 },
    });
    const userPage = await ctx.newPage();
    const detach = invariants.attachToPage(userPage);
    const removeCallbackRoute = await installLoopbackCallbackInterceptor(userPage, CALLBACK_ORIGIN);
    try {
      await loginThroughUiWithOptionalMfa(userPage, targetVariant, {
        username: pubUser,
        password: pubPwd,
        tenantCode: '000000',
      });

      await userPage.goto(`/sso/consent?auth_req_id=${encodeURIComponent(denyReqId)}`);
      const deniedUrl = await approveOrDenyConsentThroughUi(userPage, {
        action: 'deny',
        callbackOrigin: CALLBACK_ORIGIN,
      });
      expect(deniedUrl.searchParams.get('error')).toBe('access_denied');
      expect(deniedUrl.searchParams.get('state')).toBe(`st_deny_${tag}`);

      // auth_req_id 重放 inspect 必须被拒绝
      const userApiLogin = await api.login({ username: pubUser, password: pubPwd });
      const userSsoApi = new ExtSsoServerApiClient(
        api.withAuth(userApiLogin.tokenValue, '0'),
        e2eConfig.apiBaseUrl,
      );
      try {
        const replayInspect = await userSsoApi.inspectAuthorizeRaw(denyReqId);
        expect([
          EXT_SSO_SERVER_ERROR_CODES.AUTH_REQUEST_INVALID,
          EXT_SSO_SERVER_ERROR_CODES.CONSENT_NOT_FOUND,
        ]).toContain(replayInspect.envelope.code);
      } finally {
        await api.withAuth(userApiLogin.tokenValue, '0').logout();
      }

      // 场景 2 完整 Public 客户端 PKCE S256 批准换票与 Refresh Token 轮转
      const pkce2 = generatePkceS256Pair();
      const approveAuthRes = await anonClient.initiateAuthorize({
        response_type: 'code',
        client_id: pubClientId,
        redirect_uri: CALLBACK_URI,
        scope: 'openid profile',
        state: `st_pub_${tag}`,
        code_challenge: pkce2.codeChallenge,
        code_challenge_method: 'S256',
      });
      expect(approveAuthRes.status).toBe(302);
      const approveReqId = approveAuthRes.parsedLocation!.searchParams.get('auth_req_id')!;

      await userPage.goto(`/sso/consent?auth_req_id=${encodeURIComponent(approveReqId)}`);
      const approvedCallbackUrl = await approveOrDenyConsentThroughUi(userPage, {
        action: 'approve',
        callbackOrigin: CALLBACK_ORIGIN,
      });
      const code = approvedCallbackUrl.searchParams.get('code')!;
      expect(code).toBeTruthy();

      const pubTokenRes = await anonClient.exchangeToken(
        {
          grantType: 'authorization_code',
          clientId: pubClientId,
          code,
          redirectUri: CALLBACK_URI,
          codeVerifier: pkce2.codeVerifier,
        },
        'none',
      );
      expect(pubTokenRes.status).toBe(200);
      expect(pubTokenRes.body?.refresh_token).toBeTruthy();

      const rt1 = pubTokenRes.body!.refresh_token!;
      const rotatedRes = await anonClient.exchangeToken(
        {
          grantType: 'refresh_token',
          clientId: pubClientId,
          refreshToken: rt1,
        },
        'none',
      );
      expect(rotatedRes.status).toBe(200);
      expect(rotatedRes.body?.access_token).toBeTruthy();

      // 旧 Refresh Token 必须作废（轮转单次生效）
      const staleRtRes = await anonClient.exchangeToken(
        {
          grantType: 'refresh_token',
          clientId: pubClientId,
          refreshToken: rt1,
        },
        'none',
      );
      expect([400, 401]).toContain(staleRtRes.status);
      expect(staleRtRes.body?.access_token).toBeFalsy();
    } finally {
      await removeCallbackRoute();
      detach();
      await ctx.close();
    }

    // 场景 6: 管理台客户端校验护栏（重复 clientId、通配符/片段 redirectUri、非法 allowedOrigins）
    const baseInvalidInput: SsoClientSaveInput = {
      clientId: pubClientId,
      clientName: `e2e_重复_${tag}`,
      clientType: 'PUBLIC',
      tokenEndpointAuthMethods: ['none'],
      authorizedGrantTypes: ['authorization_code'],
      redirectUris: [CALLBACK_URI],
      allowedScopes: ['openid'],
      requirePkce: true,
    };
    const dupRes = await ssoAdminApi.createClientRaw(baseInvalidInput);
    expect(dupRes.envelope.code).toBe(EXT_SSO_SERVER_ERROR_CODES.CLIENT_ID_DUPLICATE);

    const badRedirectRes = await ssoAdminApi.createClientRaw({
      ...baseInvalidInput,
      clientId: `e2e_sso_baduri_${tag}`,
      redirectUris: ['https://*.example.com/cb#frag'],
    });
    expect(badRedirectRes.envelope.code).toBe(EXT_SSO_SERVER_ERROR_CODES.CLIENT_REDIRECT_URI_INVALID);

    const badOriginRes = await ssoAdminApi.createClientRaw({
      ...baseInvalidInput,
      clientId: `e2e_sso_badorig_${tag}`,
      allowedOrigins: ['https://app.example.com/with-path'],
    });
    expect(badOriginRes.envelope.code).toBe(EXT_SSO_SERVER_ERROR_CODES.CLIENT_ORIGIN_INVALID);
  });

  test('场景5与场景8~10与场景14: 密钥宽限期双活轮换、个人/管理端撤权、RP登出与用户停用全客户端联动撤销', async ({
    browser,
    request,
    e2eConfig,
    targetVariant,
    invariants,
    api,
    registerCleanup,
  }) => {
    const tag = buildUniqueTag(targetVariant, 's5');
    const compact = tag.replaceAll(/[^A-Za-z0-9]/g, '').slice(0, 14);
    const superLogin = await api.login({
      username: e2eConfig.adminUsername,
      password: e2eConfig.adminPassword,
    });
    const superAdminApi = api.withAuth(superLogin.tokenValue, '0');
    registerCleanup(async () => {
      await superAdminApi.logout();
    });

    const ssoAdminApi = new ExtSsoServerApiClient(superAdminApi, e2eConfig.apiBaseUrl);
    const anonClient = new ExtSsoServerApiClient(
      new SolidApiClient(request, e2eConfig.apiBaseUrl),
      e2eConfig.apiBaseUrl,
    );

    const deptId = await superAdminApi.createTestDept({
      parentId: '100',
      deptName: `e2e_sso_d5_${tag}`,
    });
    registerCleanup(async () => {
      await superAdminApi.deleteDept(deptId);
    });
    const roleId = await superAdminApi.createTestRole({
      roleName: `e2e_sso_r5_${tag}`,
      roleKey: `e2e_sso_r5_${tag}`,
      menuIds: [],
    });
    registerCleanup(async () => {
      await superAdminApi.deleteRoles([roleId]);
    });
    const username = `e2e_sso5_${compact}`;
    const password = `Sso5#${compact.slice(0, 6)}9c`;
    const userId = await superAdminApi.createTestUser({
      username,
      nickname: `SsoLifecycle_${compact}`,
      password,
      deptId,
      roleIds: [roleId],
    });
    registerCleanup(async () => {
      await superAdminApi.deleteUsers([userId], [username]);
    });

    const clientId = `e2e_sso_c5_${tag}`;
    const clientName = `e2e_轮换应用_${tag}`;
    const created = await ssoAdminApi.createClient({
      clientId,
      clientName,
      clientType: 'CONFIDENTIAL',
      tokenEndpointAuthMethods: ['client_secret_basic', 'client_secret_post'],
      authorizedGrantTypes: ['authorization_code', 'refresh_token', 'client_credentials'],
      redirectUris: [CALLBACK_URI],
      postLogoutRedirectUris: [POST_LOGOUT_URI],
      allowedScopes: ['openid', 'profile'],
      requirePkce: true,
      autoApprove: false,
      allowCrossTenant: false,
    });
    const clientRecordId = created.client.id;
    const secret1 = created.plainSecret!;
    registerCleanup(async () => {
      await ssoAdminApi.deleteClient(clientRecordId);
    });

    // 场景 5: 密钥 24h 宽限轮换（新旧双活）-> 立即吊销次密钥（旧密钥失效）-> 0h 立即轮换
    const rot24 = await ssoAdminApi.rotateClientSecret(clientRecordId, 24);
    const secret2 = rot24.plainSecret!;
    expect(secret2).toBeTruthy();
    expect(secret2).not.toBe(secret1);

    const ccOldAllowed = await anonClient.exchangeToken(
      { grantType: 'client_credentials', clientId, clientSecret: secret1, scope: 'openid' },
      'post',
    );
    expect(ccOldAllowed.status).toBe(200);
    const ccNewAllowed = await anonClient.exchangeToken(
      { grantType: 'client_credentials', clientId, clientSecret: secret2, scope: 'openid' },
      'post',
    );
    expect(ccNewAllowed.status).toBe(200);

    await ssoAdminApi.revokeSecondarySecret(clientRecordId);
    const ccOldRevoked = await anonClient.exchangeToken(
      { grantType: 'client_credentials', clientId, clientSecret: secret1, scope: 'openid' },
      'post',
    );
    expect([400, 401]).toContain(ccOldRevoked.status);

    const rot0 = await ssoAdminApi.rotateClientSecret(clientRecordId, 0);
    const secret3 = rot0.plainSecret!;
    const ccSecret2Revoked = await anonClient.exchangeToken(
      { grantType: 'client_credentials', clientId, clientSecret: secret2, scope: 'openid' },
      'post',
    );
    expect([400, 401]).toContain(ccSecret2Revoked.status);

    // 辅助函数：经用户登录态 API 快速完成一轮真实授权码+PKCE 签发（模拟已授权登录）
    const userLogin = await api.login({ username, password });
    let userApi = api.withAuth(userLogin.tokenValue, '0');
    let userSsoApi = new ExtSsoServerApiClient(userApi, e2eConfig.apiBaseUrl);
    registerCleanup(async () => {
      await userApi.logout().catch(() => {});
    });

    const issueTokensForUser = async (currentSecret: string) => {
      const pkce = generatePkceS256Pair();
      const auth = await userSsoApi.initiateAuthorize({
        response_type: 'code',
        client_id: clientId,
        redirect_uri: CALLBACK_URI,
        scope: 'openid profile',
        state: `st_${randomUUID().slice(0, 8)}`,
        nonce: `nc_${randomUUID().slice(0, 8)}`,
        code_challenge: pkce.codeChallenge,
        code_challenge_method: 'S256',
      });
      let callbackUrl: URL | null = auth.parsedLocation;
      if (callbackUrl?.pathname === '/sso/consent') {
        const reqId = callbackUrl.searchParams.get('auth_req_id')!;
        const inspect = await userSsoApi.inspectAuthorize(reqId);
        if (inspect.status === 'REDIRECT' && inspect.redirectTo) {
          callbackUrl = new URL(inspect.redirectTo);
        } else {
          const confirm = await userSsoApi.confirmAuthorize({
            authReqId: inspect.authReqId?.trim() || reqId,
            approved: true,
            approvedScopes: ['openid', 'profile'],
          });
          callbackUrl = new URL(confirm.redirectTo);
        }
      }
      const code = callbackUrl!.searchParams.get('code')!;
      const tok = await anonClient.exchangeToken(
        {
          grantType: 'authorization_code',
          clientId,
          clientSecret: currentSecret,
          code,
          redirectUri: CALLBACK_URI,
          codeVerifier: pkce.codeVerifier,
        },
        'basic',
      );
      expect(tok.status).toBe(200);
      return tok.body!;
    };

    // 场景 8: 个人中心「已授权应用」UI 自助撤权 -> 令牌失效且主后台会话仍存活
    const tokPersonal = await issueTokensForUser(secret3);
    const personalGrants = await userSsoApi.listPersonalGrants();
    const myGrant = personalGrants.find((g) => g.clientId === clientId);
    expect(myGrant, '个人中心应可观测到新建客户端授权记录').toBeTruthy();

    const userCtx = await browser.newContext({
      baseURL: getBaseUrlForVariant(targetVariant, e2eConfig.adminWebUrl, e2eConfig.vbenWebUrl),
      viewport: { width: 1440, height: 900 },
    });
    const userPage = await userCtx.newPage();
    const detach = invariants.attachToPage(userPage);
    try {
      await loginThroughUiWithOptionalMfa(userPage, targetVariant, {
        username,
        password,
        tenantCode: '000000',
      });
      await verifyAndRevokePersonalGrantThroughUi(userPage, myGrant!.id, clientName);
    } finally {
      detach();
      await userCtx.close();
    }

    const afterPersonalRevokeUserInfo = await anonClient.fetchUserInfo(tokPersonal.access_token);
    expect(afterPersonalRevokeUserInfo.status).toBe(401);
    const primaryStillAliveAfterPersonal = await userApi.getAuthInfo();
    expect(primaryStillAliveAfterPersonal.userId).toBe(userId);

    // 场景 9: /oauth2/revoke 与管理台强制撤销授权
    const tokRevoke = await issueTokensForUser(secret3);
    const revokeResp = await anonClient.revokeToken(
      {
        token: tokRevoke.refresh_token!,
        tokenTypeHint: 'refresh_token',
        clientId,
        clientSecret: secret3,
      },
      'basic',
    );
    expect(revokeResp.status).toBe(200);
    expect((await anonClient.fetchUserInfo(tokRevoke.access_token)).status).toBe(401);

    const tokAdminRevoke = await issueTokensForUser(secret3);
    const grantsPage = await ssoAdminApi.pageGrants({ clientId, userId });
    const adminGrantRow = grantsPage.records.find((g) => g.clientId === clientId && g.userId === userId);
    if (adminGrantRow) {
      await ssoAdminApi.revokeGrant(adminGrantRow.id);
      expect((await anonClient.fetchUserInfo(tokAdminRevoke.access_token)).status).toBe(401);
    }

    // 场景 10: OIDC RP-Initiated Logout (/oauth2/logout) -> 未携带 id_token_hint 不联动注销主会话；携带有效 RS256 id_token_hint 联动注销 admin 主会话
    const tokRpLogout = await issueTokensForUser(secret3);
    const noHintLogoutRes = await anonClient.initiateLogout(
      {
        clientId,
        postLogoutRedirectUri: POST_LOGOUT_URI,
        state: `st_logout_no_hint_${tag}`,
      },
      { 'satoken-admin': userLogin.tokenValue },
    );
    expect(noHintLogoutRes.status).toBeLessThan(500);
    expect((await userApi.getAuthInfo()).userId).toBe(userId);

    const rpLogoutRes = await anonClient.initiateLogout({
      idTokenHint: tokRpLogout.id_token,
      clientId,
      postLogoutRedirectUri: POST_LOGOUT_URI,
      state: `st_logout_${tag}`,
    });
    expect(rpLogoutRes.status).toBe(302);
    expect(rpLogoutRes.location.startsWith(POST_LOGOUT_URI)).toBe(true);
    expect(rpLogoutRes.parsedLocation?.searchParams.get('state')).toBe(`st_logout_${tag}`);
    expect((await anonClient.fetchUserInfo(tokRpLogout.access_token)).status).toBe(401);
    const primaryAfterRpLogout = await userApi.fetchRaw('GET', '/admin/auth/info');
    if (primaryAfterRpLogout.status() !== 401) {
      expect(primaryAfterRpLogout.status()).toBe(200);
      const env = (await primaryAfterRpLogout.json()) as { code?: number };
      expect(env.code).toBe(401);
    }

    // 场景 14: 用户状态禁用 -> 全客户端 OAuth2 访问/刷新令牌同步失效（ALL_CLIENTS）
    const reloginForDisable = await api.login({ username, password });
    userApi = api.withAuth(reloginForDisable.tokenValue, '0');
    userSsoApi = new ExtSsoServerApiClient(userApi, e2eConfig.apiBaseUrl);
    const tokBeforeDisable = await issueTokensForUser(secret3);
    await superAdminApi.updateUserStatus(userId, username, 1);
    expect((await anonClient.fetchUserInfo(tokBeforeDisable.access_token)).status).toBe(401);
    const rtAfterDisable = await anonClient.exchangeToken(
      {
        grantType: 'refresh_token',
        clientId,
        clientSecret: secret3,
        refreshToken: tokBeforeDisable.refresh_token!,
      },
      'basic',
    );
    expect([400, 401]).toContain(rtAfterDisable.status);
    await superAdminApi.updateUserStatus(userId, username, 0);
  });

  test('场景11~13与Cloud零信任: JWK密钥轮换共存、多租户隔离、零菜单/403双出口与OpenRedirect拦截', async ({
    browser,
    page,
    request,
    e2eConfig,
    targetVariant,
    invariants,
    api,
    registerCleanup,
  }) => {
    const tag = buildUniqueTag(targetVariant, 's11');
    const compact = tag.replaceAll(/[^A-Za-z0-9]/g, '').slice(0, 14);
    const superLogin = await api.login({
      username: e2eConfig.adminUsername,
      password: e2eConfig.adminPassword,
    });
    const superAdminApi = api.withAuth(superLogin.tokenValue, '0');
    registerCleanup(async () => {
      await superAdminApi.logout();
    });

    const ssoAdminApi = new ExtSsoServerApiClient(superAdminApi, e2eConfig.apiBaseUrl);
    const anonClient = new ExtSsoServerApiClient(
      new SolidApiClient(request, e2eConfig.apiBaseUrl),
      e2eConfig.apiBaseUrl,
    );

    // 场景 11: JWK 轮换 -> 新 ACTIVE + 旧 RETIRED_VERIFY_ONLY 双公钥暴露 -> 禁止提前退役 ACTIVE 键 (122012)
    const overviewBefore = await ssoAdminApi.getKeysOverview();
    const activeBefore = overviewBefore.keys.find((k) => k.status === 'ACTIVE')!;
    const rotatedKey = await ssoAdminApi.rotateJwkKey();
    expect(rotatedKey.status).toBe('ACTIVE');
    expect(rotatedKey.kid).not.toBe(activeBefore.kid);

    const jwksAfterRotate = await anonClient.fetchJwks();
    expect(jwksAfterRotate.status).toBe(200);
    assertJwksZeroPrivateFields(jwksAfterRotate.body!.keys, '轮换后 JWKS');
    const exposedKids = new Set(jwksAfterRotate.body!.keys.map((k) => k.kid));
    expect(exposedKids.has(rotatedKey.kid)).toBe(true);
    expect(exposedKids.has(activeBefore.kid)).toBe(true);

    // 注册后置清理：恢复新键后将测试过程中产生的冗余宽限旧键置过期，保持平台 JWKS 整洁
    const expireActiveAttempt = await ssoAdminApi.expireJwkKeyRaw(rotatedKey.id);
    expect(expireActiveAttempt.envelope.code).toBe(EXT_SSO_SERVER_ERROR_CODES.JWK_KEY_STATE_INVALID);

    const overviewAfter = await ssoAdminApi.getKeysOverview();
    const retiredPrevKey = overviewAfter.keys.find((k) => k.kid === activeBefore.kid);
    expect(retiredPrevKey?.status).toBe('RETIRED_VERIFY_ONLY');
    if (retiredPrevKey) {
      await ssoAdminApi.expireJwkKey(retiredPrevKey.id);
      const jwksAfterExpire = await anonClient.fetchJwks();
      expect(jwksAfterExpire.body!.keys.some((k) => k.kid === activeBefore.kid)).toBe(false);
    }

    // 场景 12: 多租户隔离（平台密钥管理禁止租户访问、跨租户客户端管理 403/122006、跨租户授权拒绝 122016）
    const rbacApi = new RbacApiClient(superAdminApi);
    const superMenus = await rbacApi.getRoleGrantableMenuTree();
    const tenantGovApi = new TenantGovernanceApi(superAdminApi);
    const pkgId = await tenantGovApi.createTestPackage({
      packageName: `e2e_sso_pkg_${tag}`,
      menuIds: collectTenantPackageMenuIds(superMenus, { includeSsoServer: true }),
    });
    registerCleanup(async () => {
      await tenantGovApi.deletePackages([pkgId]);
    });

    const tenantACode = `e2e_ssoa_${compact}`;
    const tenantAAdmin = `e2e_soa_${compact}`;
    const tenantAPwd = `SsoA#${compact.slice(0, 6)}9d`;
    const tenantA = await tenantGovApi.createTestTenant({
      tenantCode: tenantACode,
      tenantName: `e2e_身份源租户A_${tag}`,
      packageId: pkgId,
      accountCount: 50,
      adminUsername: tenantAAdmin,
      adminPassword: tenantAPwd,
    });
    registerCleanup(async () => {
      await tenantGovApi.deleteTestTenants([tenantA.tenantId], [tenantACode]);
    });

    const tenantBCode = `e2e_ssob_${compact}`;
    const tenantBAdmin = `e2e_sob_${compact}`;
    const tenantBPwd = `SsoB#${compact.slice(0, 6)}9e`;
    const tenantB = await tenantGovApi.createTestTenant({
      tenantCode: tenantBCode,
      tenantName: `e2e_身份源租户B_${tag}`,
      packageId: pkgId,
      accountCount: 50,
      adminUsername: tenantBAdmin,
      adminPassword: tenantBPwd,
    });
    registerCleanup(async () => {
      await tenantGovApi.deleteTestTenants([tenantB.tenantId], [tenantBCode]);
    });

    const loginA = await api.login({
      username: tenantAAdmin,
      password: tenantAPwd,
      tenantCode: tenantACode,
    });
    const tenantAApi = api.withAuth(loginA.tokenValue, tenantA.tenantId);
    const tenantASsoApi = new ExtSsoServerApiClient(tenantAApi, e2eConfig.apiBaseUrl);
    registerCleanup(async () => {
      await tenantAApi.logout();
    });

    const loginB = await api.login({
      username: tenantBAdmin,
      password: tenantBPwd,
      tenantCode: tenantBCode,
    });
    const tenantBApi = api.withAuth(loginB.tokenValue, tenantB.tenantId);
    const tenantBSsoApi = new ExtSsoServerApiClient(tenantBApi, e2eConfig.apiBaseUrl);
    registerCleanup(async () => {
      await tenantBApi.logout();
    });

    // 租户管理员具备 61000~61006 可只读查看端点与公钥摘要，但绝不能持 61007 执行密钥轮换或提前退役
    assertSsoServerEnabledInProfileAndRoutes(
      await tenantAApi.getAuthInfo(),
      await tenantAApi.getAuthRoutes(),
      `${targetVariant} 租户A管理员`,
      { expectMenuRoute: true, expectKeyRotatePerm: false },
    );
    const tenantKeysOverview = await tenantASsoApi.getKeysOverview();
    expect(tenantKeysOverview.keys.length).toBeGreaterThan(0);

    const tenantRotateRaw = await tenantASsoApi.rotateJwkKeyRaw();
    expect([403, EXT_SSO_SERVER_ERROR_CODES.JWK_KEY_PLATFORM_ONLY]).toContain(
      tenantRotateRaw.status === 403 ? 403 : tenantRotateRaw.envelope.code,
    );
    const tenantExpireRaw = await tenantASsoApi.expireJwkKeyRaw(rotatedKey.id);
    expect([403, EXT_SSO_SERVER_ERROR_CODES.JWK_KEY_PLATFORM_ONLY]).toContain(
      tenantExpireRaw.status === 403 ? 403 : tenantExpireRaw.envelope.code,
    );

    const tenantAClient = await tenantASsoApi.createClient({
      clientId: `e2e_sso_ta_${tag}`,
      clientName: `e2e_租户A应用_${tag}`,
      clientType: 'PUBLIC',
      tokenEndpointAuthMethods: ['none'],
      authorizedGrantTypes: ['authorization_code'],
      redirectUris: [CALLBACK_URI],
      allowedScopes: ['openid'],
      requirePkce: true,
      allowCrossTenant: false,
    });
    registerCleanup(async () => {
      await tenantASsoApi.deleteClient(tenantAClient.client.id);
    });

    // 租户 B 分页不可见租户 A 客户端，且跨租户发起 authorize/inspect 必拒 (122016)
    const tenantBClients = await tenantBSsoApi.pageClients({ keyword: tenantAClient.client.clientId });
    expect(tenantBClients.records.some((c) => c.clientId === tenantAClient.client.clientId)).toBe(false);

    const crossAuth = await anonClient.initiateAuthorize({
      response_type: 'code',
      client_id: tenantAClient.client.clientId,
      redirect_uri: CALLBACK_URI,
      scope: 'openid',
      state: `st_cross_${tag}`,
      code_challenge: generatePkceS256Pair().codeChallenge,
      code_challenge_method: 'S256',
    });
    if (crossAuth.parsedLocation?.pathname === '/sso/consent') {
      const crossReqId = crossAuth.parsedLocation.searchParams.get('auth_req_id')!;
      const crossInspect = await tenantBSsoApi.inspectAuthorizeRaw(crossReqId);
      expect([
        EXT_SSO_SERVER_ERROR_CODES.AUTH_CLIENT_TENANT_DENIED,
        EXT_SSO_SERVER_ERROR_CODES.CLIENT_CROSS_TENANT_FORBIDDEN,
      ]).toContain(crossInspect.envelope.code);
    }

    // 场景 13: 零菜单员工访问 /403 双安全出口 + 登录页恶意 ?redirect= Open Redirect 拦截
    const deptId = await superAdminApi.createTestDept({
      parentId: '100',
      deptName: `e2e_sso_d13_${tag}`,
    });
    registerCleanup(async () => {
      await superAdminApi.deleteDept(deptId);
    });
    const zeroRoleId = await superAdminApi.createTestRole({
      roleName: `e2e_sso_r13_${tag}`,
      roleKey: `e2e_sso_r13_${tag}`,
      menuIds: [],
    });
    registerCleanup(async () => {
      await superAdminApi.deleteRoles([zeroRoleId]);
    });
    const zeroUser = `e2e_sso13_${compact}`;
    const zeroPwd = `Sso13#${compact.slice(0, 5)}9f`;
    const zeroUserId = await superAdminApi.createTestUser({
      username: zeroUser,
      nickname: `SsoZero13_${compact}`,
      password: zeroPwd,
      deptId,
      roleIds: [zeroRoleId],
    });
    registerCleanup(async () => {
      await superAdminApi.deleteUsers([zeroUserId], [zeroUser]);
    });

    await verifyLoginOpenRedirectRejectedThroughUi(
      page,
      targetVariant,
      { username: zeroUser, password: zeroPwd, tenantCode: '000000' },
      'https://evil.example/phishing',
    );
    await verifyZeroMenuForbiddenDualExitThroughUi(page, targetVariant);

    // Cloud 部署态附加校验: 绕过网关直击内部微服务壳无 SA-SAME-TOKEN 必须返回 403 零信任拦截
    if (e2eConfig.serverMode === 'cloud') {
      for (const directTarget of [
        {
          label: '直连 cloud-auth /.well-known/openid-configuration (无 SameToken)',
          baseUrl: e2eConfig.cloudAuthUrl,
          endpoint: '/.well-known/openid-configuration',
        },
        {
          label: '直连 cloud-auth /oauth2/token (无 SameToken)',
          baseUrl: e2eConfig.cloudAuthUrl,
          endpoint: '/oauth2/token',
        },
        {
          label: '直连 cloud-system /admin/ext/sso-server/clients/page (携管理Token无SameToken)',
          baseUrl: e2eConfig.cloudSystemUrl,
          endpoint: '/admin/ext/sso-server/clients/page',
          headers: { 'satoken-admin': superLogin.tokenValue, 'X-Tenant-Id': '0' },
        },
        {
          label: '直连 cloud-system /admin/ext/sso-server/keys/overview (携管理Token无SameToken)',
          baseUrl: e2eConfig.cloudSystemUrl,
          endpoint: '/admin/ext/sso-server/keys/overview',
          headers: { 'satoken-admin': superLogin.tokenValue, 'X-Tenant-Id': '0' },
        },
      ]) {
        const cleanBase = directTarget.baseUrl.replace(/\/+$/, '');
        const resp = await request.fetch(`${cleanBase}${directTarget.endpoint}`, {
          method: 'GET',
          headers: directTarget.headers,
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
  });
});
