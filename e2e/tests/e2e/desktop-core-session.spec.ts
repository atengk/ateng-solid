import { request as playwrightRequest, type Page } from '@playwright/test';
import { SolidApiClient, type AdminLoginResponse, type ResultEnvelope } from '../../src/clients/api-client';
import { assertCloudInternalShellsReady } from '../../src/clients/cloud-probe-client';
import { ExtAuthMfaApiClient } from '../../src/clients/ext-auth-mfa-api-client';
import { RbacApiClient } from '../../src/clients/rbac-api-client';
import { assertSameTokenRejected } from '../../src/core/cloud-parity-rules';
import { expect, test } from '../../src/fixtures/test-fixtures';
import {
  fillTestIdInput,
  waitForLoginConfigResponse,
  type AdminWebVariant,
} from '../../src/pages/admin-actions';
import { verifyOnlineSessionDeviceFilterThroughUi } from '../../src/pages/auth-actions';
import { generateTotp, getTotpTimeStep, waitForNextTotpStep } from '../../src/utils/totp';

/**
 * 桌面内核多设备长会话、在线会话双轨观测、个人会话自管与 MFA 二阶段设备防篡改封存双态闭环（`@desktop-core`）。
 *
 * 覆盖 `--suite desktop` Slice 1 内核安全契约：
 * 1. Cloud 微服务零信任直连防护：绕过网关直击 `cloud-auth` `/admin/auth/profile/sessions` 缺 `SA-SAME-TOKEN` 返 `403`；
 * 2. 设备请求头 Fail-Closed 校验：`X-Client-Device` / `X-Device-Id` 缺失或非法格式统一返回 `400`；
 * 3. 多设备独立长会话与双管理端观测：同一员工 `WEB`（24h）与 `DESKTOP`（7d + 指纹）并发在线互不互踢，
 *    并在双轨管理端 `/system/online` 按 `loginDevice=DESKTOP` 筛选可见目标设备与终端指纹；
 * 4. 个人会话自管闭环：`/admin/auth/profile/sessions` 当前会话置顶、自踢拦截 `101007`、越权下线他人返 `403`、
 *    精准下线另一端会话后仅目标端 `401` 并校验 Redis `satoken:admin:token:<token>` 踢人标记 `"-5"`；
 * 5. MFA 二阶段防篡改封存：开启自愿型（`OPTIONAL`）TOTP 后以 `DESKTOP` 一阶段登录封存 `deviceId`，
 *    验证二阶段篡改设备类型或设备指纹拦截返 `400`（不消耗挑战令牌）、留空头自动恢复原 7 天 `DESKTOP` 会话。
 *
 * @author Ateng
 * @since 2026-12-30
 */

const TEST_PASSWORD = 'E2e@DeskCore2026!';

async function loginAdminForOnlineUi(
  page: Page,
  variant: AdminWebVariant,
  creds: { tenantCode?: string; username: string; password: string },
): Promise<AdminLoginResponse> {
  if (page.url() && page.url() !== 'about:blank') {
    await page.evaluate(() => {
      localStorage.clear();
      sessionStorage.clear();
    });
  }
  const loginConfig = await waitForLoginConfigResponse(page, () => page.goto('/login'), false);
  if (loginConfig.captchaEnabled) {
    throw new Error('desktop-core-session 用例需在 SOLID_AUTH_CAPTCHA_ENABLED=false 下执行');
  }
  if (loginConfig.tenantEnabled && creds.tenantCode) {
    await fillTestIdInput(page, 'login-tenant-input', creds.tenantCode);
  }
  await fillTestIdInput(page, 'login-username-input', creds.username);
  await fillTestIdInput(page, 'login-password-input', creds.password);

  const loginRespPromise = page.waitForResponse(
    (resp) => resp.url().includes('/admin/auth/login') && resp.request().method() === 'POST',
  );
  await page.getByTestId('login-submit-btn').click();
  const loginResp = await loginRespPromise;
  expect(loginResp.status(), `${variant} 登录应返回 HTTP 200`).toBe(200);
  const envelope = (await loginResp.json()) as ResultEnvelope<AdminLoginResponse>;
  expect(envelope.code, `${variant} 登录业务失败: ${envelope.msg}`).toBe(200);
  await expect(page).toHaveURL(/\/dashboard/, { timeout: 15_000 });
  await expect(page.getByTestId('dashboard-page')).toBeVisible({ timeout: 15_000 });
  return envelope.data;
}

test.describe('桌面内核多设备长会话、在线会话自管与 MFA 设备封存双态闭环 @desktop-core', () => {
  test('贯通 Cloud 403、设备头 Fail-Closed、7d/24h 多端在线、个人会话自管与 MFA 防篡改封存', async ({
    page,
    e2eConfig,
    targetVariant,
    redis,
    registerCleanup,
  }) => {
    test.setTimeout(e2eConfig.serverMode === 'cloud' ? 420_000 : 300_000);
    if (!e2eConfig.adminPassword) {
      throw new Error(
        '未解析到超级管理员密码，请配置 E2E_ADMIN_PASSWORD 或本地 application-local.yml 中 super-admin-password',
      );
    }

    const reqCtx = await playwrightRequest.newContext();
    registerCleanup(async () => {
      await reqCtx.dispose();
    });

    const baseApi = new SolidApiClient(reqCtx, e2eConfig.apiBaseUrl);
    const mfaCleanupHelper = new ExtAuthMfaApiClient(baseApi);
    await mfaCleanupHelper.cleanupRateLimitBuckets(redis).catch(() => {});
    registerCleanup(async () => {
      await mfaCleanupHelper.cleanupRateLimitBuckets(redis).catch(() => {});
    });

    const suffix = `${targetVariant === 'admin-web-vben' ? 'vb' : 'aw'}_${Date.now().toString(36)}`;
    const superLogin = await baseApi.login({
      username: e2eConfig.adminUsername,
      password: e2eConfig.adminPassword,
      tenantCode: '000000',
    });
    const superApi = baseApi.withAuth(superLogin.tokenValue, '0');
    const rbacApi = new RbacApiClient(superApi);

    // 1. Cloud 模式零信任直连防护：绕过网关直击 cloud-auth /admin/auth/profile/sessions 缺 SA-SAME-TOKEN 返 403
    if (e2eConfig.serverMode === 'cloud') {
      await assertCloudInternalShellsReady(
        reqCtx,
        e2eConfig.cloudAuthUrl,
        e2eConfig.cloudSystemUrl,
      );
      const directResp = await reqCtx.fetch(
        `${e2eConfig.cloudAuthUrl.replace(/\/+$/, '')}/admin/auth/profile/sessions`,
        {
          method: 'GET',
          headers: {
            'satoken-admin': superLogin.tokenValue,
            'X-Tenant-Id': '0',
          },
          timeout: 10_000,
        },
      );
      assertSameTokenRejected(
        {
          status: directResp.status(),
          headers: directResp.headers(),
          bodyText: await directResp.text(),
        },
        '直连 cloud-auth /admin/auth/profile/sessions（携 satoken-admin 但无 SA-SAME-TOKEN）',
      );
    }

    // 2. 准备 2 名平台租户最小权限测试员工（零管理员特权，避免干扰其他账号）
    const depts = await rbacApi.getDeptTree();
    expect(depts.length, '平台租户至少应存在根部门').toBeGreaterThan(0);
    const rootDeptId = depts[0]!.id;

    const minRoleId = await superApi.createTestRole({
      roleName: `e2e_desk_min_${suffix}`,
      roleKey: `e2e_desk_min_${suffix}`,
      menuIds: [],
    });
    registerCleanup(async () => {
      await superApi.deleteRoles([minRoleId]).catch(() => {});
    });

    const empAUsername = `e2e_dka_${suffix}`;
    const empBUsername = `e2e_dkb_${suffix}`;
    const empAUserId = await superApi.createTestUser({
      username: empAUsername,
      nickname: `桌面会话甲_${suffix}`,
      password: TEST_PASSWORD,
      deptId: rootDeptId,
      roleIds: [minRoleId],
    });
    registerCleanup(async () => {
      await superApi.deleteUsers([empAUserId], [empAUsername]).catch(() => {});
    });

    const empBUserId = await superApi.createTestUser({
      username: empBUsername,
      nickname: `桌面会话乙_${suffix}`,
      password: TEST_PASSWORD,
      deptId: rootDeptId,
      roleIds: [minRoleId],
    });
    registerCleanup(async () => {
      await superApi.deleteUsers([empBUserId], [empBUsername]).catch(() => {});
    });

    // 3. 请求头 Fail-Closed 校验（非法设备类型、桌面缺指纹、非法指纹、非法 online/page loginDevice）
    await baseApi.callExpectBizError('POST', '/admin/auth/login', [400], {
      headers: { 'X-Client-Device': 'FOO' },
      data: { username: empAUsername, password: TEST_PASSWORD, tenantCode: '000000' },
    });
    await baseApi.callExpectBizError('POST', '/admin/auth/login', [400], {
      headers: { 'X-Client-Device': 'DESKTOP' },
      data: { username: empAUsername, password: TEST_PASSWORD, tenantCode: '000000' },
    });
    await baseApi.callExpectBizError('POST', '/admin/auth/login', [400], {
      headers: { 'X-Client-Device': 'DESKTOP', 'X-Device-Id': 'bad!id' },
      data: { username: empAUsername, password: TEST_PASSWORD, tenantCode: '000000' },
    });
    await baseApi.callExpectBizError('POST', '/admin/auth/login', [400], {
      headers: { 'X-Client-Device': 'WEB', 'X-Device-Id': 'bad/id' },
      data: { username: empAUsername, password: TEST_PASSWORD, tenantCode: '000000' },
    });
    await superApi.callExpectBizError('GET', '/admin/auth/online/page', [400], {
      params: { current: 1, size: 10, loginDevice: 'FOO' },
    });

    // 4. 同一员工 WEB（24h）与 DESKTOP（7d + 合法 X-Device-Id）并发在线互不互踢
    const desktopDeviceId = `e2e-desk-${suffix}`;
    const webAuth = await baseApi.login({
      username: empAUsername,
      password: TEST_PASSWORD,
      tenantCode: '000000',
      headers: { 'X-Client-Device': 'WEB' },
    });
    const desktopAuth = await baseApi.login({
      username: empAUsername,
      password: TEST_PASSWORD,
      tenantCode: '000000',
      headers: {
        'X-Client-Device': 'DESKTOP',
        'X-Device-Id': desktopDeviceId,
      },
    });

    expect(
      desktopAuth.expireIn,
      `DESKTOP 会话有效期 (${desktopAuth.expireIn}s) 应显著长于 WEB 会话 (${webAuth.expireIn}s)`,
    ).toBeGreaterThan(webAuth.expireIn * 3);

    const empAWebApi = baseApi.withAuth(webAuth.tokenValue, '0');
    const empADesktopApi = baseApi.withAuth(desktopAuth.tokenValue, '0');
    registerCleanup(async () => {
      await empADesktopApi.logout().catch(() => {});
      await empAWebApi.logout().catch(() => {});
    });

    const [webProfile, desktopProfile] = await Promise.all([
      empAWebApi.getAuthInfo(),
      empADesktopApi.getAuthInfo(),
    ]);
    expect(webProfile.username).toBe(empAUsername);
    expect(desktopProfile.username).toBe(empAUsername);

    // 5. 双轨管理端 /system/online 按 loginDevice=DESKTOP 筛选并核验目标设备与终端指纹可见
    await loginAdminForOnlineUi(page, targetVariant, {
      tenantCode: '000000',
      username: e2eConfig.adminUsername,
      password: e2eConfig.adminPassword,
    });
    const uiMatchedDesktopRow = await verifyOnlineSessionDeviceFilterThroughUi(page, targetVariant, {
      username: empAUsername,
      expectedDeviceId: desktopDeviceId,
      rawTokensToCheck: [webAuth.tokenValue, desktopAuth.tokenValue],
    });
    expect(uiMatchedDesktopRow.loginDevice).toBe('DESKTOP');
    expect(uiMatchedDesktopRow.deviceId).toBe(desktopDeviceId);

    // 6. 员工个人会话自管闭环（当前会话置顶、自踢 101007、越权 403、精准下线另一端 + Redis "-5" 标记）
    const empASessions = await empADesktopApi.listProfileSessions();
    expect(empASessions.length, 'empA 应同时存在 WEB 与 DESKTOP 两个在线会话').toBeGreaterThanOrEqual(2);
    expect(empASessions[0]?.currentSession, '个人会话列表第 1 项必须置顶当前会话').toBe(true);
    expect(empASessions[0]?.loginDevice).toBe('DESKTOP');
    expect(empASessions[0]?.deviceId).toBe(desktopDeviceId);

    const selfDesktopSessionId = empASessions[0]!.sessionId;
    const otherWebSession = empASessions.find(
      (item) => !item.currentSession && item.loginDevice === 'WEB',
    );
    expect(otherWebSession, '个人会话列表应包含另一端 WEB 在线会话').toBeDefined();
    const otherWebSessionId = otherWebSession!.sessionId;

    // 6.1 禁止自踢当前会话（101007）
    await empADesktopApi.kickoutProfileSessionExpectError(selfDesktopSessionId, [101007]);

    // 6.2 越权下线同租户他人会话返回 403
    const empBAuth = await baseApi.login({
      username: empBUsername,
      password: TEST_PASSWORD,
      tenantCode: '000000',
      headers: { 'X-Client-Device': 'WEB' },
    });
    const empBApi = baseApi.withAuth(empBAuth.tokenValue, '0');
    registerCleanup(async () => {
      await empBApi.logout().catch(() => {});
    });
    const empBSessions = await empBApi.listProfileSessions();
    expect(empBSessions.length).toBeGreaterThanOrEqual(1);
    await empADesktopApi.kickoutProfileSessionExpectError(empBSessions[0]!.sessionId, [403]);

    // 6.3 精准下线自己的 WEB 会话：验证仅 WEB 端 401 + Redis 落踢人标记 "-5"，DESKTOP 端不受影响
    const webTokenRedisKey = `satoken:admin:token:${webAuth.tokenValue}`;
    const beforeKickVal = await redis.get(webTokenRedisKey, false);
    expect(beforeKickVal, '下线前 WEB 令牌在 Redis 中应映射到归属复合账号').toBe(`0_${empAUserId}`);

    await empADesktopApi.kickoutProfileSession(otherWebSessionId);

    await empAWebApi.callExpectBizError('GET', '/admin/auth/info', [401]);
    const afterKickVal = await redis.get(webTokenRedisKey, false);
    expect(
      ['-5', null],
      `精准下线 WEB 会话后 Redis ${webTokenRedisKey} 应落踢人标记 "-5" 或已过期`,
    ).toContain(afterKickVal);
    expect((await empADesktopApi.getAuthInfo()).username).toBe(empAUsername);

    // 7. MFA 二阶段设备指纹防篡改封存（OPTIONAL 策略下个人自主绑码）
    const clockOffsetMs = (await baseApi.getServerClockMs()) - Date.now();
    // 避开 30s 时间窗末 5 秒边界，防止绑定后即刻换步带来抖动
    const currentSecInWindow = Math.floor(((Date.now() + clockOffsetMs) / 1000) % 30);
    if (currentSecInWindow >= 25) {
      await waitForNextTotpStep(getTotpTimeStep(Date.now() + clockOffsetMs, 30), {
        period: 30,
        clockOffsetMs,
      });
    }

    const empAMfaApi = new ExtAuthMfaApiClient(empADesktopApi);
    const bindInit = await empAMfaApi.initPersonalBind();
    const bindTimestampMs = Date.now() + clockOffsetMs;
    const bindStep = getTotpTimeStep(bindTimestampMs, 30);
    const bindCode = generateTotp(bindInit.secret, { period: 30, timestampMs: bindTimestampMs });
    const recoveryPayload = await empAMfaApi.confirmPersonalBind(bindInit.bindToken, bindCode);
    expect(recoveryPayload.recoveryCodes.length).toBeGreaterThanOrEqual(8);

    // 7.1 桌面端一阶段登录封存 (DESKTOP, mfaDeviceId)
    const mfaDeviceId = `e2e-mfa-${suffix}`;
    const step1 = await baseApi.login({
      username: empAUsername,
      password: TEST_PASSWORD,
      tenantCode: '000000',
      headers: {
        'X-Client-Device': 'DESKTOP',
        'X-Device-Id': mfaDeviceId,
      },
    });
    expect(step1.mfaRequired, '启用 MFA 后一阶段登录必须要求二阶段验证').toBe(true);
    expect(step1.mfaChallengeToken, '一阶段应签发 mfaChallengeToken').toBeTruthy();
    expect(step1.tokenValue, '一阶段未通过 MFA 前严禁签发正式会话令牌').toBeFalsy();
    const challengeToken = step1.mfaChallengeToken!;

    // 等待进入下一个 30s TOTP 窗口，避免与刚用于绑定的时间步触发防重放冲突
    await waitForNextTotpStep(bindStep, { period: 30, clockOffsetMs });
    const freshTotp = generateTotp(bindInit.secret, {
      period: 30,
      timestampMs: Date.now() + clockOffsetMs,
    });

    // 7.2 二阶段篡改设备类型（WEB）或设备指纹（另一指纹）均须拦截返 400，且绝不消耗挑战令牌
    await baseApi.callExpectBizError('POST', '/admin/auth/login', [400], {
      headers: { 'X-Client-Device': 'WEB' },
      data: {
        grantType: 'mfa',
        tenantCode: '000000',
        extras: { challengeToken, method: 'totp', code: freshTotp },
      },
    });
    await baseApi.callExpectBizError('POST', '/admin/auth/login', [400], {
      headers: {
        'X-Client-Device': 'DESKTOP',
        'X-Device-Id': `tampered-${suffix}`,
      },
      data: {
        grantType: 'mfa',
        tenantCode: '000000',
        extras: { challengeToken, method: 'totp', code: freshTotp },
      },
    });

    // 7.3 二阶段留空设备头自动恢复一阶段封存的 DESKTOP + mfaDeviceId 7 天长会话
    const step2 = await baseApi.loginWithGrant({
      grantType: 'mfa',
      tenantCode: '000000',
      extras: { challengeToken, method: 'totp', code: freshTotp },
    });
    expect(step2.tokenValue, '二阶段留空设备头应自动恢复并签发正式令牌').toBeTruthy();
    expect(
      step2.expireIn,
      `二阶段恢复的桌面会话有效期 (${step2.expireIn}s) 应继承 7 天长会话策略`,
    ).toBeGreaterThan(webAuth.expireIn * 3);

    const empAMfaDesktopApi = baseApi.withAuth(step2.tokenValue, '0');
    registerCleanup(async () => {
      await empAMfaDesktopApi.logout().catch(() => {});
    });
    const mfaSessions = await empAMfaDesktopApi.listProfileSessions();
    expect(mfaSessions[0]?.currentSession).toBe(true);
    expect(mfaSessions[0]?.loginDevice).toBe('DESKTOP');
    expect(mfaSessions[0]?.deviceId).toBe(mfaDeviceId);
  });
});
