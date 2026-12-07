import { request as playwrightRequest, type APIRequestContext } from '@playwright/test';
import {
  type LoginConfigResponse,
  type LoginLockDetailData,
  SolidApiClient,
} from '../../src/clients/api-client';
import {
  assertCloudInternalShellsReady,
  callThroughGatewayAndVerifyHeaders,
} from '../../src/clients/cloud-probe-client';
import { ExtAuthOtpApiClient } from '../../src/clients/ext-auth-otp-api-client';
import { RbacApiClient } from '../../src/clients/rbac-api-client';
import { TenantGovernanceApi } from '../../src/clients/tenant-api-client';
import { assertSameTokenRejected } from '../../src/core/cloud-parity-rules';
import type { E2eRuntimeConfig } from '../../src/core/config';
import {
  assertLoginConfigExtAuthOtpOn,
  assertOtpCooldownEnvelope,
  assertOtpLoginFailureAuditRow,
  assertOtpLoginSuccessAuditRow,
  assertSendOtpResponseNoPlaintextLeak,
  buildCaptchaRedisKey,
  buildOtpFailedAuditUsername,
  EXT_AUTH_OTP_CODES,
  maskOtpTarget,
  type OtpCooldownDetailData,
  type OtpLoginAuditRow,
  type SendOtpResponse,
} from '../../src/core/ext-auth-otp-rules';
import { expect, test } from '../../src/fixtures/test-fixtures';
import {
  fillTestIdInput,
  resolveInputLocator,
  type AdminWebVariant,
} from '../../src/pages/admin-actions';
import {
  assertLocalStorageDoesNotContain,
  attachCaptchaKeyTracker,
  clearBrowserAuthState,
  loginPasswordWithCaptchaThroughUi,
  openOtpLoginPage,
  refreshOtpCaptchaThroughUi,
  reloadOtpLoginPage,
  submitOtpLoginExpectingErrorThroughUi,
  submitOtpLoginExpectingSuccessThroughUi,
  switchLoginTab,
  triggerOtpSendThroughUi,
} from '../../src/pages/ext-auth-otp-actions';
import type { DbProbe } from '../../src/probes/db-probe';

/**
 * 工单 #174 `ext-auth-otp` 双端双态全栈黑盒 E2E 闭环验收（`@ext-auth-otp`）：
 * 1. 单体（`bootstrap`）与 Cloud 微服务（`cloud-gateway` / `cloud-auth` / `cloud-system`）双态等效；
 * 2. 自研端（`admin-web`）与 VBen 端（`admin-web-vben`）双轨对称验证；
 * 3. 串联内联图形码消费/刷新、短信与邮箱发码与页面刷新 `112005` 冷却续接、免二次图形码登录与 `sys_login_log`/`sys_user` 审计回写、
 *    防枚举静默冷却、单码 5 次冻结 `112004`、停用账号先核销再 `101003`、跨页签租户保留与同手机号跨租户隔离、
 *    以及跨重发触发 `101004` 锁定倒计时横幅且不误锁账密与邮箱通道。
 *
 * @author Ateng
 * @since 2026-12-07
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

type CleanupRegistrar = (task: () => Promise<void>) => void;

interface ProvisionedOtpFixtures {
  normalUsername: string;
  normalPhone: string;
  normalEmail: string;
  normalUserId: string;
  freezeUsername: string;
  freezePassword: string;
  freezePhone: string;
  freezeEmail: string;
  disabledPhone: string;
  disableAfterSendUserId: string;
  disableAfterSendUsername: string;
  disableAfterSendPhone: string;
  missingPhone: string;
  sharedPhone: string;
  tenantAId: string;
  tenantACode: string;
  tenantAUsername: string;
  tenantBId: string;
  tenantBCode: string;
  tenantBUsername: string;
}

function logCleanupWarn(label: string, err: unknown): void {
  console.warn(`[e2e cleanup] ${label} 忽略:`, err instanceof Error ? err.message : err);
}

function allocateUniquePhone(variant: AdminWebVariant, midSix: string, seq: number): string {
  const prefix = variant === 'admin-web-vben' ? '15' : '13';
  const carrierThirdDigit = '7';
  const seqTwo = String(seq).padStart(2, '0');
  return `${prefix}${carrierThirdDigit}${midSix}${seqTwo}`;
}

function pickWrongOtpCode(actualCode: string): string {
  return actualCode === '000000' ? '999999' : '000000';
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

async function verifyCloudOtpGatewayAndZeroTrust(params: {
  e2eConfig: E2eRuntimeConfig;
  reqCtx: APIRequestContext;
}): Promise<void> {
  const { e2eConfig, reqCtx } = params;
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
  assertLoginConfigExtAuthOtpOn(gwLoginConfig, {
    expectedTenantEnabled: true,
    expectedCaptchaEnabled: true,
    expectSms: true,
    expectEmail: true,
    expectedCooldownSeconds: 60,
    expectedCodeLength: 6,
  });

  // 网关白名单仅精确放行 /admin/ext/auth-otp/send，非白名单子路径必须拦为 401
  const nonWhitelistResp = await gwAnonApi.fetchRaw('GET', '/admin/ext/auth-otp/status');
  const nonWhitelistBody = (await nonWhitelistResp.json().catch(() => ({}))) as { code?: number };
  expect(
    nonWhitelistResp.status() === 401 || nonWhitelistBody.code === 401,
    `Cloud 网关非白名单子路径 /admin/ext/auth-otp/status 应返回 401，实际 HTTP=${nonWhitelistResp.status()} code=${String(nonWhitelistBody.code)}`,
  ).toBe(true);

  // 绕过网关直击内部 cloud-auth /admin/ext/auth-otp/send 缺 SA-SAME-TOKEN 必须返回 403
  const directSendResp = await reqCtx.fetch(
    `${e2eConfig.cloudAuthUrl.replace(/\/+$/, '')}/admin/ext/auth-otp/send`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      data: { channel: 'sms', target: '13800138000', tenantCode: '000000' },
      timeout: 10_000,
    },
  );
  assertSameTokenRejected(
    {
      status: directSendResp.status(),
      headers: directSendResp.headers(),
      bodyText: await directSendResp.text(),
    },
    '绕过网关直击 cloud-auth /admin/ext/auth-otp/send (缺 SA-SAME-TOKEN)',
  );
}

async function provisionOtpTestFixtures(params: {
  variant: AdminWebVariant;
  adminApi: SolidApiClient;
  registerCleanup: CleanupRegistrar;
}): Promise<ProvisionedOtpFixtures> {
  const { variant, adminApi, registerCleanup } = params;
  const tag = variant === 'admin-web-vben' ? 'vb' : 'aw';
  const rawTime = Date.now();
  const suffix = `${tag}_${rawTime.toString(36)}`;
  const shortSuffix = `${tag}${rawTime.toString(36).slice(-5)}`;
  const midSix = String(rawTime).slice(-6);

  const normalPhone = allocateUniquePhone(variant, midSix, 1);
  const freezePhone = allocateUniquePhone(variant, midSix, 2);
  const disabledPhone = allocateUniquePhone(variant, midSix, 3);
  const disableAfterSendPhone = allocateUniquePhone(variant, midSix, 4);
  const missingPhone = allocateUniquePhone(variant, midSix, 5);
  const sharedPhone = allocateUniquePhone(variant, midSix, 6);

  const normalEmail = `e2e_otp_${suffix}@example.com`.toLowerCase();
  const freezeEmail = `e2e_frz_${suffix}@example.com`.toLowerCase();
  const genders = await adminApi.getActiveDictDataByType('sys_user_gender');
  const genderVal = genders[0]?.dictValue ?? '0';

  const deptId = await adminApi.createTestDept({
    parentId: '100',
    deptName: `e2e_otp_dept_${suffix}`,
  });
  registerCleanup(async () => {
    await adminApi.deleteDept(deptId).catch((err) => logCleanupWarn('删除平台部门', err));
  });

  const roleId = await adminApi.createTestRole({
    roleName: `e2e_otp_role_${suffix}`,
    roleKey: `e2e_otp_role_${suffix}`,
    menuIds: BASE_ROLE_MENU_IDS,
  });
  registerCleanup(async () => {
    await adminApi.deleteRoles([roleId]).catch((err) => logCleanupWarn('删除平台角色', err));
  });

  const normalUsername = `e2e_otp_n_${shortSuffix}`;
  const normalUserId = await adminApi.createTestUser({
    username: normalUsername,
    nickname: `OTP正常_${shortSuffix}`,
    password: 'E2eOtpUser@2026',
    deptId,
    roleIds: [roleId],
    phone: normalPhone,
    email: normalEmail,
    gender: genderVal,
  });

  const freezeUsername = `e2e_otp_f_${shortSuffix}`;
  const freezePassword = 'E2eOtpFreeze@2026';
  const freezeUserId = await adminApi.createTestUser({
    username: freezeUsername,
    nickname: `OTP冻结_${shortSuffix}`,
    password: freezePassword,
    deptId,
    roleIds: [roleId],
    phone: freezePhone,
    email: freezeEmail,
    gender: genderVal,
  });

  const disabledUsername = `e2e_otp_d_${shortSuffix}`;
  const disabledUserId = await adminApi.createTestUser({
    username: disabledUsername,
    nickname: `OTP停用_${shortSuffix}`,
    password: 'E2eOtpDisabled@2026',
    deptId,
    roleIds: [roleId],
    phone: disabledPhone,
    gender: genderVal,
  });

  const disableAfterSendUsername = `e2e_otp_da_${shortSuffix}`;
  const disableAfterSendUserId = await adminApi.createTestUser({
    username: disableAfterSendUsername,
    nickname: `OTP后停_${shortSuffix}`,
    password: 'E2eOtpAfter@2026',
    deptId,
    roleIds: [roleId],
    phone: disableAfterSendPhone,
    gender: genderVal,
  });

  registerCleanup(async () => {
    await adminApi
      .deleteUsers(
        [normalUserId, freezeUserId, disabledUserId, disableAfterSendUserId],
        [normalUsername, freezeUsername, disabledUsername, disableAfterSendUsername],
      )
      .catch((err) => logCleanupWarn('删除平台 OTP 测试用户', err));
  });

  await adminApi.updateUserStatus(disabledUserId, disabledUsername, 1);

  const tenantApi = new TenantGovernanceApi(adminApi);
  const packageId = await tenantApi.createTestPackage({
    packageName: `e2e_otp_pkg_${suffix}`,
    menuIds: [...TENANT_PACKAGE_MENU_IDS],
  });
  registerCleanup(async () => {
    await tenantApi.deletePackages([packageId]).catch((err) => logCleanupWarn('删除测试套餐', err));
  });

  const tenantACode = `e2e_oa_${shortSuffix}`;
  const tenantBCode = `e2e_ob_${shortSuffix}`;
  const tenantAAdmin = `e2e_oaadm_${shortSuffix}`;
  const tenantBAdmin = `e2e_obadm_${shortSuffix}`;
  const tenantAdminPwd = 'E2eTenantAdm@2026';

  const tenantA = await tenantApi.createTestTenant({
    tenantCode: tenantACode,
    tenantName: `e2e_OTP租户A_${shortSuffix}`,
    packageId,
    accountCount: 10,
    adminUsername: tenantAAdmin,
    adminPassword: tenantAdminPwd,
  });
  const tenantB = await tenantApi.createTestTenant({
    tenantCode: tenantBCode,
    tenantName: `e2e_OTP租户B_${shortSuffix}`,
    packageId,
    accountCount: 10,
    adminUsername: tenantBAdmin,
    adminPassword: tenantAdminPwd,
  });
  registerCleanup(async () => {
    await tenantApi
      .deleteTestTenants([tenantA.tenantId, tenantB.tenantId], [tenantACode, tenantBCode])
      .catch((err) => logCleanupWarn('删除测试租户', err));
  });

  const createScopedTenantOtpUser = async (
    tenantId: string,
    label: string,
  ): Promise<{ username: string; userId: string; roleId: string }> => {
    const scopedApi = adminApi.withTenant(tenantId);
    const rbac = new RbacApiClient(scopedApi);
    const deptTree = await rbac.getDeptTree();
    expect(deptTree.length, `租户 ${tenantId} 至少存在一个根部门`).toBeGreaterThan(0);
    const tenantRoleId = await scopedApi.createTestRole({
      roleName: `e2e_otpr_${label}_${shortSuffix}`,
      roleKey: `e2e_otpr_${label}_${shortSuffix}`,
      menuIds: BASE_ROLE_MENU_IDS,
    });
    const tenantUsername = `e2e_otpu_${label}_${shortSuffix}`;
    const tenantUserId = await scopedApi.createTestUser({
      username: tenantUsername,
      nickname: `租户${label}成员_${shortSuffix}`,
      password: 'E2eTenantOtp@2026',
      deptId: deptTree[0]!.id,
      roleIds: [tenantRoleId],
      phone: sharedPhone,
      gender: genderVal,
    });
    registerCleanup(async () => {
      await scopedApi
        .deleteUsers([tenantUserId], [tenantUsername])
        .catch((err) => logCleanupWarn(`删除租户${label}测试用户`, err));
      await scopedApi
        .deleteRoles([tenantRoleId])
        .catch((err) => logCleanupWarn(`删除租户${label}测试角色`, err));
    });
    return { username: tenantUsername, userId: tenantUserId, roleId: tenantRoleId };
  };

  const userA = await createScopedTenantOtpUser(tenantA.tenantId, 'a');
  const userB = await createScopedTenantOtpUser(tenantB.tenantId, 'b');

  return {
    normalUsername,
    normalPhone,
    normalEmail,
    normalUserId,
    freezeUsername,
    freezePassword,
    freezePhone,
    freezeEmail,
    disabledPhone,
    disableAfterSendUserId,
    disableAfterSendUsername,
    disableAfterSendPhone,
    missingPhone,
    sharedPhone,
    tenantAId: tenantA.tenantId,
    tenantACode,
    tenantAUsername: userA.username,
    tenantBId: tenantB.tenantId,
    tenantBCode,
    tenantBUsername: userB.username,
  };
}

test.describe('ext-auth-otp 双端双态全栈黑盒验收 @ext-auth-otp', () => {
  test('覆盖发码图形码前移、60s刷新续接、双通道登录审计、防枚举冷却、冻结锁号隔离、停用拦截与多租户隔离', async ({
    page,
    e2eConfig,
    targetVariant,
    invariants,
    api,
    db,
    redis,
    registerCleanup,
  }) => {
    test.setTimeout(360_000);
    if (!e2eConfig.adminPassword) {
      throw new Error(
        '未解析到超级管理员密码，请配置 E2E_ADMIN_PASSWORD 或在本地 application-local.yml 中设置 super-admin-password',
      );
    }
    void invariants;

    const reqCtx = await playwrightRequest.newContext();
    registerCleanup(async () => reqCtx.dispose());
    const anonApi = new SolidApiClient(reqCtx, e2eConfig.apiBaseUrl);
    const otpApi = new ExtAuthOtpApiClient(anonApi, redis);

    await otpApi.cleanupRateLimitBuckets();
    registerCleanup(async () => {
      await otpApi.cleanupRateLimitBuckets().catch((err) => logCleanupWarn('清理限流桶', err));
    });

    // 阶段 0：前置能力与 Cloud 网关 / Same-Token 边界核验
    const preLoginConfig = await anonApi.getLoginConfig();
    assertLoginConfigExtAuthOtpOn(preLoginConfig, {
      expectedTenantEnabled: true,
      expectedCaptchaEnabled: true,
      expectSms: true,
      expectEmail: true,
      expectedCooldownSeconds: 60,
      expectedCodeLength: 6,
    });
    if (e2eConfig.serverMode === 'cloud') {
      await verifyCloudOtpGatewayAndZeroTrust({ e2eConfig, reqCtx });
    }

    // 阶段 1：超管登录并造数（使用独立请求上下文避免匿名 CookieJar 被登录 Cookie 污染）
    const adminLoginOtpApi = new ExtAuthOtpApiClient(api, redis);
    const adminLogin = await adminLoginOtpApi.loginPasswordWithCaptcha({
      username: e2eConfig.adminUsername,
      password: e2eConfig.adminPassword,
      tenantCode: '000000',
    });
    const adminApi = api.withAuth(adminLogin.tokenValue, adminLogin.tenantId || '0');
    registerCleanup(async () => {
      await adminApi.logout().catch((err) => logCleanupWarn('超管会话登出', err));
    });

    const fixtures = await provisionOtpTestFixtures({
      variant: targetVariant,
      adminApi,
      registerCleanup,
    });

    const tracker = attachCaptchaKeyTracker(page);
    registerCleanup(async () => tracker.detach());

    // 阶段 2：先手启动 freezePhone 60s 冷却窗口，并验证单码连续输错 5 次触发 112004 冻结
    const freezeSend1 = await otpApi.sendOtpSolvingCaptcha<SendOtpResponse>({
      channel: 'sms',
      target: fixtures.freezePhone,
      tenantCode: '000000',
    });
    expect(freezeSend1.status).toBe(200);
    expect(freezeSend1.envelope.code).toBe(200);

    const freezeHashBefore = await otpApi.readOtpCodeHash('0', 'sms', fixtures.freezePhone);
    expect(freezeHashBefore).not.toBeNull();
    expect(freezeHashBefore?.remainingAttempts).toBe(5);
    expect(freezeHashBefore?.frozen).toBe(false);
    expect(await otpApi.readOtpCooldownTtl('0', 'sms', fixtures.freezePhone)).toBeGreaterThan(0);

    const wrongFreezeCode1 = pickWrongOtpCode(freezeHashBefore!.code);
    for (let attempt = 1; attempt <= 4; attempt += 1) {
      const wrongResp = await otpApi.loginWithOtpRaw({
        channel: 'sms',
        target: fixtures.freezePhone,
        code: wrongFreezeCode1,
        tenantCode: '000000',
      });
      expect(wrongResp.envelope.code, `第 ${attempt} 次输错应返 112003`).toBe(
        EXT_AUTH_OTP_CODES.OTP_CODE_INVALID,
      );
    }
    const freezeHashAtOne = await otpApi.readOtpCodeHash('0', 'sms', fixtures.freezePhone);
    expect(freezeHashAtOne?.remainingAttempts).toBe(1);
    expect(freezeHashAtOne?.frozen).toBe(false);

    await openOtpLoginPage(page);
    await switchLoginTab(page, 'sms');
    const frozenUiRes = await submitOtpLoginExpectingErrorThroughUi(page, {
      tenantCode: '000000',
      target: fixtures.freezePhone,
      code: wrongFreezeCode1,
    });
    expect(frozenUiRes.envelope.code).toBe(EXT_AUTH_OTP_CODES.OTP_CODE_FROZEN);
    await expect(page.getByTestId('login-error-alert')).toContainText('已失效，请重新获取');

    const freezeHashAfter5 = await otpApi.readOtpCodeHash('0', 'sms', fixtures.freezePhone);
    expect(freezeHashAfter5?.remainingAttempts).toBe(0);
    expect(freezeHashAfter5?.frozen).toBe(true);
    expect(await otpApi.isOtpChannelLockedInRedis('0', 'sms', fixtures.freezePhone)).toBe(false);

    // 阶段 3：短信 OTP 正常全链路 UI + 60s 冷却 + 刷新续接 112005 + 免二次图形码登录 + DB 审计与回写
    await otpApi.cleanupRateLimitBuckets();
    await openOtpLoginPage(page);
    await switchLoginTab(page, 'sms');
    await refreshOtpCaptchaThroughUi(page, targetVariant, tracker);

    const burnedKey = tracker.getLatestKey();
    const badCaptchaSend = await triggerOtpSendThroughUi(page, tracker, {
      tenantCode: '000000',
      target: fixtures.normalPhone,
      captchaCode: 'WRNG',
    });
    expect(badCaptchaSend.envelope.code).toBe(EXT_AUTH_OTP_CODES.CAPTCHA_INVALID);
    expect(await redis.exists(buildCaptchaRedisKey(burnedKey), false)).toBe(false);
    expect(await otpApi.hasOtpCodeKey('0', 'sms', fixtures.normalPhone)).toBe(false);
    await expect(page.getByTestId('login-error-alert')).toContainText('图形验证码');

    const smsSendCapCode = await otpApi.readCaptchaCodeByKey(tracker.getLatestKey());
    const smsSendUi = await triggerOtpSendThroughUi<SendOtpResponse>(page, tracker, {
      tenantCode: '000000',
      target: fixtures.normalPhone,
      captchaCode: smsSendCapCode,
    });
    expect(smsSendUi.envelope.code).toBe(200);

    const normalSmsHash = await otpApi.readOtpCodeHash('0', 'sms', fixtures.normalPhone);
    expect(normalSmsHash).not.toBeNull();
    const maskedNormalPhone = maskOtpTarget('sms', fixtures.normalPhone);
    assertSendOtpResponseNoPlaintextLeak(
      smsSendUi.rawBody,
      normalSmsHash!.code,
      maskedNormalPhone,
      `${targetVariant} SMS 发码响应`,
    );
    await expect(page.getByTestId('login-otp-sent-notice')).toContainText(
      `验证码已发送至 ${maskedNormalPhone}，请注意查收`,
    );

    const sendBtn = page.getByTestId('login-otp-send-btn');
    await expect(sendBtn).toBeDisabled();
    await expect(sendBtn).toContainText(/^(?:[1-5]?\d|60)s 后重发$/);
    const initialCooldownText = (await sendBtn.innerText()).trim();
    await expect
      .poll(async () => (await sendBtn.innerText()).trim(), {
        timeout: 3_500,
        intervals: [300],
        message: '等待发码冷却按钮秒数递减',
      })
      .not.toBe(initialCooldownText);

    // 刷新页面验证冷却按钮回显与再次发码命中 112005 同步续接剩余倒计时
    await reloadOtpLoginPage(page);
    await switchLoginTab(page, 'sms');
    await expect(sendBtn).toBeEnabled();
    await expect(sendBtn).toContainText('获取验证码');

    const cooldownCapCode = await otpApi.readCaptchaCodeByKey(tracker.getLatestKey());
    const cooldownUi = await triggerOtpSendThroughUi<OtpCooldownDetailData>(page, tracker, {
      tenantCode: '000000',
      target: fixtures.normalPhone,
      captchaCode: cooldownCapCode,
    });
    const retryAfter = assertOtpCooldownEnvelope(
      cooldownUi.envelope,
      60,
      `${targetVariant} 刷新后短信重发`,
    );
    await expect(page.getByTestId('login-error-alert')).toBeVisible();
    await expect(sendBtn).toBeDisabled();
    await expect(sendBtn).toContainText(/^\d+s 后重发$/);
    const resumedBtnText = (await sendBtn.innerText()).trim();
    const resumedMatch = resumedBtnText.match(/^(\d+)s 后重发$/);
    expect(resumedMatch).not.toBeNull();
    expect(Math.abs(Number.parseInt(resumedMatch![1]!, 10) - retryAfter)).toBeLessThanOrEqual(2);

    const smsUiLogin = await submitOtpLoginExpectingSuccessThroughUi(page, targetVariant, {
      channel: 'sms',
      target: fixtures.normalPhone,
      code: normalSmsHash!.code,
      tenantCode: '000000',
    });
    await assertLocalStorageDoesNotContain(page, [fixtures.normalPhone]);
    expect(await otpApi.hasOtpCodeKey('0', 'sms', fixtures.normalPhone)).toBe(false);

    const smsAuditRow = await pollDbRow<OtpLoginAuditRow>(
      db,
      "SELECT username, status, msg, tenant_id FROM sys_login_log WHERE username = ? AND status = 0 AND msg <> '退出登录成功' ORDER BY login_time DESC, id DESC LIMIT 1",
      [fixtures.normalUsername],
      (row) => row !== null && row.msg === '短信验证码登录成功',
      `等待短信 OTP 登录审计落库 (${fixtures.normalUsername})`,
    );
    assertOtpLoginSuccessAuditRow(smsAuditRow, fixtures.normalUsername, 'sms', '短信登录审计');

    await pollDbRow<{ login_date: unknown; login_ip: string | null }>(
      db,
      'SELECT login_date, login_ip FROM sys_user WHERE id = ? AND deleted = 0',
      [fixtures.normalUserId],
      (row) => row !== null && row.login_date !== null && Boolean(row.login_ip),
      '等待短信登录回写 sys_user.login_date 与 login_ip',
    );

    await api.withAuth(smsUiLogin.auth.tokenValue, smsUiLogin.auth.tenantId || '0').logout();
    await clearBrowserAuthState(page);

    // 阶段 4：邮箱 OTP 正常全链路 UI + DB 审计与回写
    await openOtpLoginPage(page);
    await switchLoginTab(page, 'email');

    const emailCapCode = await otpApi.readCaptchaCodeByKey(tracker.getLatestKey());
    const emailSendUi = await triggerOtpSendThroughUi<SendOtpResponse>(page, tracker, {
      tenantCode: '000000',
      target: fixtures.normalEmail,
      captchaCode: emailCapCode,
    });
    expect(emailSendUi.envelope.code).toBe(200);

    const normalEmailHash = await otpApi.readOtpCodeHash('0', 'email', fixtures.normalEmail);
    expect(normalEmailHash).not.toBeNull();
    const maskedNormalEmail = maskOtpTarget('email', fixtures.normalEmail);
    assertSendOtpResponseNoPlaintextLeak(
      emailSendUi.rawBody,
      normalEmailHash!.code,
      maskedNormalEmail,
      `${targetVariant} EMAIL 发码响应`,
    );
    await expect(page.getByTestId('login-otp-sent-notice')).toContainText(
      `验证码已发送至 ${maskedNormalEmail}，请注意查收`,
    );

    const emailUiLogin = await submitOtpLoginExpectingSuccessThroughUi(page, targetVariant, {
      channel: 'email',
      target: fixtures.normalEmail,
      code: normalEmailHash!.code,
      tenantCode: '000000',
    });
    await assertLocalStorageDoesNotContain(page, [fixtures.normalEmail]);
    expect(await otpApi.hasOtpCodeKey('0', 'email', fixtures.normalEmail)).toBe(false);

    const emailAuditRow = await pollDbRow<OtpLoginAuditRow>(
      db,
      "SELECT username, status, msg, tenant_id FROM sys_login_log WHERE username = ? AND status = 0 AND msg <> '退出登录成功' ORDER BY login_time DESC, id DESC LIMIT 1",
      [fixtures.normalUsername],
      (row) => row !== null && row.msg === '邮箱验证码登录成功',
      `等待邮箱 OTP 登录审计落库 (${fixtures.normalUsername})`,
    );
    assertOtpLoginSuccessAuditRow(emailAuditRow, fixtures.normalUsername, 'email', '邮箱登录审计');

    await api.withAuth(emailUiLogin.auth.tokenValue, emailUiLogin.auth.tenantId || '0').logout();
    await clearBrowserAuthState(page);

    // 阶段 5：防枚举静默冷却 & 停用账号先核销再 101003
    await otpApi.cleanupRateLimitBuckets();
    await openOtpLoginPage(page);
    await switchLoginTab(page, 'sms');

    const missingCapCode = await otpApi.readCaptchaCodeByKey(tracker.getLatestKey());
    const missingSendUi = await triggerOtpSendThroughUi<SendOtpResponse>(page, tracker, {
      tenantCode: '000000',
      target: fixtures.missingPhone,
      captchaCode: missingCapCode,
    });
    expect(missingSendUi.envelope.code).toBe(200);
    await expect(page.getByTestId('login-otp-sent-notice')).toContainText(
      `验证码已发送至 ${maskOtpTarget('sms', fixtures.missingPhone)}`,
    );
    await expect(page.getByTestId('login-otp-send-btn')).toBeDisabled();
    expect(await otpApi.hasOtpCodeKey('0', 'sms', fixtures.missingPhone)).toBe(false);
    expect(await otpApi.readOtpCooldownTtl('0', 'sms', fixtures.missingPhone)).toBeGreaterThan(0);

    const missingCooldown = await otpApi.sendOtpSolvingCaptcha<OtpCooldownDetailData>({
      channel: 'sms',
      target: fixtures.missingPhone,
      tenantCode: '000000',
    });
    assertOtpCooldownEnvelope(missingCooldown.envelope, 60, '不存在账号防枚举二次请求');

    const disabledSend = await otpApi.sendOtpSolvingCaptcha<SendOtpResponse>({
      channel: 'sms',
      target: fixtures.disabledPhone,
      tenantCode: '000000',
    });
    expect(disabledSend.envelope.code).toBe(200);
    expect(disabledSend.envelope.data.maskedTarget).toBe(maskOtpTarget('sms', fixtures.disabledPhone));
    expect(await otpApi.hasOtpCodeKey('0', 'sms', fixtures.disabledPhone)).toBe(false);
    expect(await otpApi.readOtpCooldownTtl('0', 'sms', fixtures.disabledPhone)).toBeGreaterThan(0);

    const disabledCooldown = await otpApi.sendOtpSolvingCaptcha<OtpCooldownDetailData>({
      channel: 'sms',
      target: fixtures.disabledPhone,
      tenantCode: '000000',
    });
    assertOtpCooldownEnvelope(disabledCooldown.envelope, 60, '停用账号防枚举二次请求');

    // 正常发码后停用账号再登录：先原子删除验证码再报 101003，随后重放同一验证码返回 112003
    const beforeDisableSend = await otpApi.sendOtpSolvingCaptcha<SendOtpResponse>({
      channel: 'sms',
      target: fixtures.disableAfterSendPhone,
      tenantCode: '000000',
    });
    expect(beforeDisableSend.envelope.code).toBe(200);
    const beforeDisableHash = await otpApi.readOtpCodeHash(
      '0',
      'sms',
      fixtures.disableAfterSendPhone,
    );
    expect(beforeDisableHash).not.toBeNull();

    await adminApi.updateUserStatus(
      fixtures.disableAfterSendUserId,
      fixtures.disableAfterSendUsername,
      1,
    );
    await reloadOtpLoginPage(page);
    await switchLoginTab(page, 'sms');

    const disabledLoginUi = await submitOtpLoginExpectingErrorThroughUi(page, {
      tenantCode: '000000',
      target: fixtures.disableAfterSendPhone,
      code: beforeDisableHash!.code,
    });
    expect(disabledLoginUi.envelope.code).toBe(EXT_AUTH_OTP_CODES.ACCOUNT_DISABLED);
    await expect(page.getByTestId('login-error-alert')).toContainText('停用');
    expect(await otpApi.hasOtpCodeKey('0', 'sms', fixtures.disableAfterSendPhone)).toBe(false);

    const replayDisabledCode = await otpApi.loginWithOtpRaw({
      channel: 'sms',
      target: fixtures.disableAfterSendPhone,
      code: beforeDisableHash!.code,
      tenantCode: '000000',
    });
    expect(replayDisabledCode.envelope.code).toBe(EXT_AUTH_OTP_CODES.OTP_CODE_INVALID);

    // 阶段 6：多租户隔离（跨页签保留租户编码 & 同手机号跨租户绑定隔离登录）
    await otpApi.cleanupRateLimitBuckets();
    await openOtpLoginPage(page);
    await fillTestIdInput(page, 'login-tenant-input', fixtures.tenantACode);
    await switchLoginTab(page, 'sms');
    await expect(await resolveInputLocator(page, 'login-tenant-input')).toHaveValue(
      fixtures.tenantACode,
    );
    await switchLoginTab(page, 'email');
    await expect(await resolveInputLocator(page, 'login-tenant-input')).toHaveValue(
      fixtures.tenantACode,
    );
    await switchLoginTab(page, 'sms');
    await expect(await resolveInputLocator(page, 'login-tenant-input')).toHaveValue(
      fixtures.tenantACode,
    );

    const tenantACapCode = await otpApi.readCaptchaCodeByKey(tracker.getLatestKey());
    const tenantASendUi = await triggerOtpSendThroughUi<SendOtpResponse>(page, tracker, {
      tenantCode: fixtures.tenantACode,
      target: fixtures.sharedPhone,
      captchaCode: tenantACapCode,
    });
    expect(tenantASendUi.envelope.code).toBe(200);

    const hashA = await otpApi.readOtpCodeHash(fixtures.tenantAId, 'sms', fixtures.sharedPhone);
    expect(hashA).not.toBeNull();
    expect(await otpApi.hasOtpCodeKey(fixtures.tenantBId, 'sms', fixtures.sharedPhone)).toBe(false);

    // 跨租户串用码必被拒且不影响租户 A 有效码
    const crossTenantAttempt = await otpApi.loginWithOtpRaw({
      channel: 'sms',
      target: fixtures.sharedPhone,
      code: hashA!.code,
      tenantCode: fixtures.tenantBCode,
    });
    expect(crossTenantAttempt.envelope.code).toBe(EXT_AUTH_OTP_CODES.OTP_CODE_INVALID);
    expect(await otpApi.hasOtpCodeKey(fixtures.tenantAId, 'sms', fixtures.sharedPhone)).toBe(true);

    // 租户 B 同手机号发码独立计冷却（不被租户 A 冷却阻断）
    const tenantBSend = await otpApi.sendOtpSolvingCaptcha<SendOtpResponse>({
      channel: 'sms',
      target: fixtures.sharedPhone,
      tenantCode: fixtures.tenantBCode,
    });
    expect(tenantBSend.envelope.code).toBe(200);
    const hashB = await otpApi.readOtpCodeHash(fixtures.tenantBId, 'sms', fixtures.sharedPhone);
    expect(hashB).not.toBeNull();

    // 分别经 UI 登录租户 A 与租户 B 校验身份严格隔离互不串号
    const loginA = await submitOtpLoginExpectingSuccessThroughUi(page, targetVariant, {
      channel: 'sms',
      target: fixtures.sharedPhone,
      code: hashA!.code,
      tenantCode: fixtures.tenantACode,
    });
    expect(loginA.auth.tenantId).toBe(fixtures.tenantAId);
    expect(loginA.profile.tenantId).toBe(fixtures.tenantAId);
    expect(loginA.profile.username).toBe(fixtures.tenantAUsername);
    await api.withAuth(loginA.auth.tokenValue, loginA.auth.tenantId).logout();
    await clearBrowserAuthState(page);

    await openOtpLoginPage(page);
    await switchLoginTab(page, 'sms');
    const loginB = await submitOtpLoginExpectingSuccessThroughUi(page, targetVariant, {
      channel: 'sms',
      target: fixtures.sharedPhone,
      code: hashB!.code,
      tenantCode: fixtures.tenantBCode,
    });
    expect(loginB.auth.tenantId).toBe(fixtures.tenantBId);
    expect(loginB.profile.tenantId).toBe(fixtures.tenantBId);
    expect(loginB.profile.username).toBe(fixtures.tenantBUsername);
    await api.withAuth(loginB.auth.tokenValue, loginB.auth.tenantId).logout();
    await clearBrowserAuthState(page);

    const auditA = await pollDbRow<OtpLoginAuditRow>(
      db,
      "SELECT username, status, msg, tenant_id FROM sys_login_log WHERE username = ? AND tenant_id = ? AND status = 0 AND msg <> '退出登录成功' ORDER BY login_time DESC, id DESC LIMIT 1",
      [fixtures.tenantAUsername, fixtures.tenantAId],
      (row) => row !== null && row.msg === '短信验证码登录成功',
      `等待租户 A 短信登录审计落库 (${fixtures.tenantAUsername})`,
    );
    assertOtpLoginSuccessAuditRow(auditA, fixtures.tenantAUsername, 'sms', '租户 A 短信登录审计');

    const auditB = await pollDbRow<OtpLoginAuditRow>(
      db,
      "SELECT username, status, msg, tenant_id FROM sys_login_log WHERE username = ? AND tenant_id = ? AND status = 0 AND msg <> '退出登录成功' ORDER BY login_time DESC, id DESC LIMIT 1",
      [fixtures.tenantBUsername, fixtures.tenantBId],
      (row) => row !== null && row.msg === '短信验证码登录成功',
      `等待租户 B 短信登录审计落库 (${fixtures.tenantBUsername})`,
    );
    assertOtpLoginSuccessAuditRow(auditB, fixtures.tenantBUsername, 'sms', '租户 B 短信登录审计');

    // 阶段 7：冷却到期后重发再错触发全局阈值 101004 锁定、拒绝发码/登录与通道隔离
    await otpApi.cleanupRateLimitBuckets();
    await otpApi.waitForOtpCooldownExpired('0', 'sms', fixtures.freezePhone, 75_000);

    const freezeSend2 = await otpApi.sendOtpSolvingCaptcha<SendOtpResponse>({
      channel: 'sms',
      target: fixtures.freezePhone,
      tenantCode: '000000',
    });
    expect(freezeSend2.envelope.code).toBe(200);
    const freezeHash2 = await otpApi.readOtpCodeHash('0', 'sms', fixtures.freezePhone);
    expect(freezeHash2).not.toBeNull();
    expect(freezeHash2?.remainingAttempts).toBe(5);
    expect(freezeHash2?.frozen).toBe(false);

    await openOtpLoginPage(page);
    await switchLoginTab(page, 'sms');

    const lockedUi = await submitOtpLoginExpectingErrorThroughUi<LoginLockDetailData>(page, {
      tenantCode: '000000',
      target: fixtures.freezePhone,
      code: pickWrongOtpCode(freezeHash2!.code),
    });
    expect(lockedUi.envelope.code).toBe(EXT_AUTH_OTP_CODES.LOGIN_LOCKED);
    expect(lockedUi.envelope.data.lockType).toBe('ACCOUNT');
    expect(lockedUi.envelope.data.remainSeconds).toBeGreaterThan(0);

    const lockAlert = page.getByTestId('login-error-alert');
    await expect(lockAlert).toBeVisible();
    await expect(lockAlert).toContainText('已锁定');
    await expect(lockAlert).toContainText(/\d{2}分\d{2}秒/);
    const initialLockText = (await lockAlert.innerText()).trim();
    await expect
      .poll(async () => (await lockAlert.innerText()).trim(), {
        timeout: 3_500,
        intervals: [300],
        message: '等待 101004 锁定倒计时横幅秒数递减',
      })
      .not.toBe(initialLockText);

    const otpSubmitBtn = page.getByTestId('login-otp-submit-btn');
    await expect(page.getByTestId('login-otp-send-btn')).toBeDisabled();
    await expect(otpSubmitBtn).toBeDisabled();
    await expect(otpSubmitBtn).toContainText(/登\s*录/);

    expect(await otpApi.isOtpChannelLockedInRedis('0', 'sms', fixtures.freezePhone)).toBe(true);
    expect(await otpApi.isPasswordChannelLockedInRedis('0', fixtures.freezeUsername)).toBe(false);

    const lockedSendResp = await otpApi.sendOtpSolvingCaptcha<LoginLockDetailData>({
      channel: 'sms',
      target: fixtures.freezePhone,
      tenantCode: '000000',
    });
    expect(lockedSendResp.envelope.code).toBe(EXT_AUTH_OTP_CODES.LOGIN_LOCKED);

    const lockedLoginResp = await otpApi.loginWithOtpRaw<LoginLockDetailData>({
      channel: 'sms',
      target: fixtures.freezePhone,
      code: freezeHash2!.code,
      tenantCode: '000000',
    });
    expect(lockedLoginResp.envelope.code).toBe(EXT_AUTH_OTP_CODES.LOGIN_LOCKED);

    const expectedFailAuditUser = buildOtpFailedAuditUsername('sms', fixtures.freezePhone);
    const failAuditRow = await pollDbRow<OtpLoginAuditRow>(
      db,
      'SELECT username, status, msg, tenant_id FROM sys_login_log WHERE username = ? AND status = 1 ORDER BY login_time DESC LIMIT 1',
      [expectedFailAuditUser],
      (row) => row !== null,
      `等待 OTP 失败审计落库 (${expectedFailAuditUser})`,
    );
    assertOtpLoginFailureAuditRow(
      failAuditRow,
      'sms',
      fixtures.freezePhone,
      'OTP 失败审计记录',
    );

    // 验证通道隔离：切回密码登录页签未被误锁，且邮箱 OTP 通道也未被误锁
    await switchLoginTab(page, 'password');
    await expect(lockAlert).toHaveCount(0);
    await expect(page.getByTestId('login-submit-btn')).toBeEnabled();

    const pwdCapCode = await otpApi.readCaptchaCodeByKey(tracker.getLatestKey());
    const pwdLoginRes = await loginPasswordWithCaptchaThroughUi(page, targetVariant, {
      tenantCode: '000000',
      username: fixtures.freezeUsername,
      password: fixtures.freezePassword,
      captchaCode: pwdCapCode,
    });
    await api.withAuth(pwdLoginRes.tokenValue, pwdLoginRes.tenantId || '0').logout();
    await clearBrowserAuthState(page);

    const emailIsolationSend = await otpApi.sendOtpSolvingCaptcha<SendOtpResponse>({
      channel: 'email',
      target: fixtures.freezeEmail,
      tenantCode: '000000',
    });
    expect(emailIsolationSend.envelope.code).toBe(200);
  });
});
