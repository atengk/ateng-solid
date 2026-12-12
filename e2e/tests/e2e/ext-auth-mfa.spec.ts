import { request as playwrightRequest, type APIRequestContext, type Page } from '@playwright/test';
import {
  type AdminLoginResponse,
  type AdminProfileResponse,
  type LoginConfigResponse,
  SolidApiClient,
} from '../../src/clients/api-client';
import {
  assertCloudInternalShellsReady,
  callThroughGatewayAndVerifyHeaders,
} from '../../src/clients/cloud-probe-client';
import { ExtAuthMfaApiClient } from '../../src/clients/ext-auth-mfa-api-client';
import { OidcMockIdpControlClient } from '../../src/clients/ext-auth-social-api-client';
import { TenantGovernanceApi } from '../../src/clients/tenant-api-client';
import { assertSameTokenRejected } from '../../src/core/cloud-parity-rules';
import type { E2eRuntimeConfig } from '../../src/core/config';
import {
  assertDbMfaRowsEncryptedAndHashed,
  assertLoginConfigWithMfaEnabled,
  assertMfaChallengeResponseValid,
  assertMfaRecordSanitized,
  assertMfaRecoveryCodesValid,
  assertMfaSetupOrBindInitValid,
  EXT_AUTH_MFA_ERROR_CODES,
  type ExtUserMfaDbRow,
  type ExtUserMfaRecoveryDbRow,
  MFA_ADMIN_MENU_IDS,
} from '../../src/core/ext-auth-mfa-rules';
import { assertExtUserSocialRowMinimalAndZeroPii } from '../../src/core/ext-auth-social-rules';
import { expect, test } from '../../src/fixtures/test-fixtures';
import { fillTestIdInput, navigateMenuOrUrl, type AdminWebVariant } from '../../src/pages/admin-actions';
import {
  bindMfaFromProfileTab,
  completeForcedMfaSetupOnLogin,
  navigateToMfaAdminAndVerifyReset,
  openMfaLoginPage,
  openProfileMfaTab,
  submitMfaTotpChallengeExpectError,
  submitMfaTotpChallengeExpectSuccess,
  submitPasswordForMfaChallenge,
  switchMfaChallengeToRecoveryCodeAndSubmit,
  verifyAndRegenerateRecoveryCodesFromProfileTab,
  verifyAndUnbindMfaFromProfileTab,
} from '../../src/pages/ext-auth-mfa-actions';
import {
  clickSocialLoginAndWaitBindOverlay,
  openSocialLoginPage,
  PENDING_BIND_STORAGE_KEY,
} from '../../src/pages/ext-auth-social-actions';
import type { DbProbe } from '../../src/probes/db-probe';
import {
  generateTotp,
  generateWrongTotp,
  getTotpTimeStep,
  waitForNextTotpStep,
} from '../../src/utils/totp';

/**
 * 工单 #205 零后门 RFC 6238 全栈 MFA 黑盒 E2E 双端双态验收套件：
 * - `@ext-auth-mfa-core`：个人中心绑码 -> 密文/慢哈希落库 -> TOTP 正常登录 -> 同步防重放 `115004`
 *   -> 一次性恢复码核销与复花拦截 `115005` -> 5 次错码自毁与 `mfa:<userId>` `101004` 防爆破锁
 *   -> 恢复码重生成/跨租户观察态提示/自助解绑保留会话 -> 管理台 `54000` 台账脱敏、自重置 `115011`、
 *   超管越权 `115012`、重置强退 `401` 与 `@OperateLog` 审计、软删用户级联清理、`socialBindTicket` 叠 MFA
 *   及 Cloud 三壳零信任探查；
 * - `@ext-auth-mfa-enforce`：`ALL_USERS` 全局强制首绑防死锁（消费 `E2E_PREAUTH_ADMIN_TOKEN`，不污染内建 `admin`）、
 *   `/setup/init` 幂等、恢复码防吞停留确认面板、禁止个人自助解绑 `115009` 与强制首绑恢复码即时可用性。
 *
 * @author Ateng
 * @since 2026-12-11
 */

const BASE_USER_MENU_IDS = ['1000', '1100', '1101'];
const MFA_MANAGER_MENU_IDS = ['1000', '1100', '1101', ...MFA_ADMIN_MENU_IDS];
const TENANT_PACKAGE_MENU_IDS = ['1000', '1100', '1101', '1200', '1201', '1400', '1401'];

function logCleanupWarn(label: string, err: unknown): void {
  console.warn(`[e2e mfa cleanup] ${label} 忽略:`, err instanceof Error ? err.message : err);
}

function allocateUniquePhone(variant: AdminWebVariant, midSix: string, seq: number): string {
  const prefix = variant === 'admin-web-vben' ? '15' : '13';
  return `${prefix}9${midSix}${String(seq).padStart(2, '0')}`;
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

async function loginWithPasswordInMfaEnabledUi(
  page: Page,
  variant: AdminWebVariant,
  creds: { username: string; password: string; tenantCode?: string },
): Promise<AdminLoginResponse> {
  const loginConfig = await openMfaLoginPage(page, creds.tenantCode ? true : undefined);
  if (loginConfig.tenantEnabled && creds.tenantCode) {
    await fillTestIdInput(page, 'login-tenant-input', creds.tenantCode);
  }
  await fillTestIdInput(page, 'login-username-input', creds.username);
  await fillTestIdInput(page, 'login-password-input', creds.password);

  const loginRespPromise = page.waitForResponse(
    (resp) => resp.url().includes('/admin/auth/login') && resp.request().method() === 'POST',
    { timeout: 25_000 },
  );
  await page.getByTestId('login-submit-btn').click();
  const loginResp = await loginRespPromise;
  expect(loginResp.status()).toBe(200);
  const env = (await loginResp.json()) as { code: number; msg?: string; data: AdminLoginResponse };
  expect(env.code, `${variant} 扩展态直登失败: ${env.msg ?? ''}`).toBe(200);
  expect(env.data.mfaRequired).toBeFalsy();
  expect(env.data.tokenValue).toBeTruthy();

  await expect(page).toHaveURL(/\/dashboard/, { timeout: 15_000 });
  await expect(page.getByTestId('dashboard-page')).toBeVisible();
  return env.data;
}

async function switchObserveTenantForMfaUi(
  page: Page,
  targetTenant: { tenantId: string; tenantName: string },
): Promise<void> {
  const trigger = page.getByTestId('tenant-switch-trigger');
  await expect(trigger).toBeVisible();
  await trigger.click();

  const searchInput = page.getByPlaceholder('搜索租户名称或编码').first();
  if (await searchInput.isVisible().catch(() => false)) {
    await searchInput.fill(targetTenant.tenantName);
  }

  const infoPromise = page.waitForResponse(
    (resp) => resp.url().includes('/admin/auth/info') && resp.request().method() === 'GET',
    { timeout: 25_000 },
  );
  const optionBtn = page.getByTestId(`tenant-option-${targetTenant.tenantId}`);
  await expect(optionBtn).toBeVisible();
  await optionBtn.click();

  const infoResp = await infoPromise;
  expect(infoResp.status()).toBe(200);
  await expect(page.getByTestId('tenant-observe-banner')).toContainText(targetTenant.tenantName);
}

async function enrollMfaViaApi(params: {
  mfaApi: ExtAuthMfaApiClient;
  expectedUsername: string;
  clockOffsetMs: number;
}): Promise<{ secret: string; recoveryCodes: string[]; usedStep: number }> {
  const { mfaApi, expectedUsername, clockOffsetMs } = params;
  const bindInit = await mfaApi.initPersonalBind();
  assertMfaSetupOrBindInitValid(bindInit, expectedUsername, `API bind/init (${expectedUsername})`);

  const adjustedNow = Date.now() + clockOffsetMs;
  let step = getTotpTimeStep(adjustedNow, 30);
  if ((step + 1) * 30 * 1_000 - adjustedNow < 5_000) {
    step = await waitForNextTotpStep(step, { period: 30, clockOffsetMs });
  }
  const code = generateTotp(bindInit.secret, {
    timestampMs: Date.now() + clockOffsetMs,
    period: 30,
  });
  const confirmRes = await mfaApi.confirmPersonalBindRaw(bindInit.bindToken, code);
  expect(confirmRes.status).toBe(200);
  expect(confirmRes.envelope.code, `API 绑定激活失败: ${confirmRes.envelope.msg}`).toBe(200);
  const recoveryCodes = confirmRes.envelope.data?.recoveryCodes ?? [];
  assertMfaRecoveryCodesValid(recoveryCodes, 8, `API 绑定恢复码 (${expectedUsername})`);

  return { secret: bindInit.secret, recoveryCodes, usedStep: step };
}

async function verifyCloudMfaGatewayAndZeroTrust(params: {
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
  assertLoginConfigWithMfaEnabled(gwLoginConfig, 'Cloud 网关 /admin/auth/login-config');

  // 非白名单端点经网关匿名访问必须拦截 401
  for (const path of ['/admin/ext/auth-mfa/personal/status', '/admin/ext/auth-mfa/admin/policy']) {
    const anonResp = await gwAnonApi.fetchRaw('GET', path);
    const body = (await anonResp.json().catch(() => ({}))) as { code?: number };
    expect(
      anonResp.status() === 401 || body.code === 401,
      `Cloud 网关匿名直访 ${path} 应被拒返回 401，实际 HTTP=${anonResp.status()} code=${String(body.code)}`,
    ).toBe(true);
  }

  // 绕过网关直击 cloud-auth /setup/init 与 cloud-system /personal/status、/admin/policy 均须 403 零信任拦截
  const directSetupResp = await reqCtx.fetch(
    `${e2eConfig.cloudAuthUrl.replace(/\/+$/, '')}/admin/ext/auth-mfa/setup/init`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      data: { challengeToken: 'zero-trust-probe' },
      timeout: 10_000,
    },
  );
  assertSameTokenRejected(
    {
      status: directSetupResp.status(),
      headers: directSetupResp.headers(),
      bodyText: await directSetupResp.text(),
    },
    '绕过网关直击 cloud-auth /admin/ext/auth-mfa/setup/init (缺 SA-SAME-TOKEN)',
  );

  for (const sysPath of ['/admin/ext/auth-mfa/personal/status', '/admin/ext/auth-mfa/admin/policy']) {
    const directSysResp = await reqCtx.fetch(
      `${e2eConfig.cloudSystemUrl.replace(/\/+$/, '')}${sysPath}`,
      { method: 'GET', timeout: 10_000 },
    );
    assertSameTokenRejected(
      {
        status: directSysResp.status(),
        headers: directSysResp.headers(),
        bodyText: await directSysResp.text(),
      },
      `绕过网关直击 cloud-system ${sysPath} (缺 SA-SAME-TOKEN)`,
    );
  }
}

test.describe('RFC 6238 MFA 全栈双端双态核心生命周期 @ext-auth-mfa @ext-auth-mfa-core', () => {
  test('覆盖个人中心绑码、库表加密/慢哈希、防重放/防复花/5次锁定、重生成/解绑、管理台强退审计、软删级联与社交叠MFA', async ({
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
    test.setTimeout(e2eConfig.serverMode === 'cloud' ? 840_000 : 720_000);

    if (!e2eConfig.adminPassword) {
      throw new Error(
        '未解析到超级管理员密码，请配置 E2E_ADMIN_PASSWORD 或在本地 application-local.yml 中设置 super-admin-password',
      );
    }

    const mfaRootApi = new ExtAuthMfaApiClient(api);
    await mfaRootApi.cleanupRateLimitBuckets(redis);
    registerCleanup(async () => {
      await mfaRootApi.cleanupRateLimitBuckets(redis).catch((err) => {
        logCleanupWarn('清理 MFA/社交/认证限流桶', err);
      });
    });

    const clockOffsetMs = (await api.getServerClockMs()) - Date.now();
    assertLoginConfigWithMfaEnabled(await api.getLoginConfig(), `${targetVariant} 初始 login-config`);

    const directCtx = await playwrightRequest.newContext();
    registerCleanup(async () => directCtx.dispose());
    if (e2eConfig.serverMode === 'cloud') {
      await verifyCloudMfaGatewayAndZeroTrust({ e2eConfig, reqCtx: directCtx });
    }

    // 超管登录并准备 e2e_ 隔离账号体系（绝不污染内建 admin 的 MFA 状态）
    const adminLogin = await api.login({
      username: e2eConfig.adminUsername,
      password: e2eConfig.adminPassword,
      tenantCode: '000000',
    });
    const adminApi = api.withAuth(adminLogin.tokenValue, '0');
    registerCleanup(async () => {
      await adminApi.logout().catch((err) => logCleanupWarn('超管 API 会话登出', err));
    });
    const adminProfile = await adminApi.getAuthInfo();
    const adminUserId = String((adminProfile as AdminProfileResponse & { userId?: string }).userId ?? '1');

    const tag = targetVariant === 'admin-web-vben' ? 'vb' : 'aw';
    const rawTime = Date.now();
    const suffix = `${tag}_${rawTime.toString(36)}`;
    const shortSuffix = `${tag}${rawTime.toString(36).slice(-5)}`;
    const midSix = String(rawTime).slice(-6);
    const testUserPwd = 'E2eMfaUser@2026';

    const genders = await adminApi.getActiveDictDataByType('sys_user_gender');
    const genderVal = genders[0]?.dictValue ?? '0';

    const deptId = await adminApi.createTestDept({
      parentId: '100',
      deptName: `e2e_mfa_dept_${suffix}`,
    });
    registerCleanup(async () => {
      await adminApi.deleteDept(deptId).catch((err) => logCleanupWarn('删除测试部门', err));
    });

    const userRoleId = await adminApi.createTestRole({
      roleName: `e2e_mfa_u_${suffix}`,
      roleKey: `e2e_mfa_u_${suffix}`,
      menuIds: BASE_USER_MENU_IDS,
    });
    const mgrRoleId = await adminApi.createTestRole({
      roleName: `e2e_mfa_m_${suffix}`,
      roleKey: `e2e_mfa_m_${suffix}`,
      menuIds: MFA_MANAGER_MENU_IDS,
    });
    registerCleanup(async () => {
      await adminApi.deleteRoles([userRoleId, mgrRoleId]).catch((err) => logCleanupWarn('删除测试角色', err));
    });

    const userAUsername = `e2e_mfa_a_${shortSuffix}`;
    const userAId = await adminApi.createTestUser({
      username: userAUsername,
      nickname: `认证A_${shortSuffix}`,
      password: testUserPwd,
      deptId,
      roleIds: [userRoleId],
      phone: allocateUniquePhone(targetVariant, midSix, 1),
      email: `e2e_mfa_a_${suffix}@example.com`.toLowerCase(),
      gender: genderVal,
    });
    registerCleanup(async () => {
      await adminApi.deleteUsers([userAId], [userAUsername]).catch((err) => logCleanupWarn('删除用户 A', err));
    });

    const userBUsername = `e2e_mfa_b_${shortSuffix}`;
    const userBId = await adminApi.createTestUser({
      username: userBUsername,
      nickname: `认证B_${shortSuffix}`,
      password: testUserPwd,
      deptId,
      roleIds: [userRoleId],
      phone: allocateUniquePhone(targetVariant, midSix, 2),
      email: `e2e_mfa_b_${suffix}@example.com`.toLowerCase(),
      gender: genderVal,
    });
    let userBSoftDeleted = false;
    registerCleanup(async () => {
      if (!userBSoftDeleted) {
        await adminApi.deleteUsers([userBId], [userBUsername]).catch((err) => logCleanupWarn('删除用户 B', err));
      }
    });

    const userLockUsername = `e2e_mfa_l_${shortSuffix}`;
    const userLockId = await adminApi.createTestUser({
      username: userLockUsername,
      nickname: `锁定测试_${shortSuffix}`,
      password: testUserPwd,
      deptId,
      roleIds: [userRoleId],
      phone: allocateUniquePhone(targetVariant, midSix, 3),
      email: `e2e_mfa_l_${suffix}@example.com`.toLowerCase(),
      gender: genderVal,
    });
    registerCleanup(async () => {
      await adminApi.deleteUsers([userLockId], [userLockUsername]).catch((err) => logCleanupWarn('删除锁用户', err));
    });

    const userMgrUsername = `e2e_mfa_mgr_${shortSuffix}`;
    const userMgrId = await adminApi.createTestUser({
      username: userMgrUsername,
      nickname: `管理员_${shortSuffix}`,
      password: testUserPwd,
      deptId,
      roleIds: [mgrRoleId],
      phone: allocateUniquePhone(targetVariant, midSix, 4),
      email: `e2e_mfa_mgr_${suffix}@example.com`.toLowerCase(),
      gender: genderVal,
    });
    registerCleanup(async () => {
      await adminApi.deleteUsers([userMgrId], [userMgrUsername]).catch((err) => logCleanupWarn('删除管理测试员', err));
    });

    // 观察态租户（用于验证超管切观察租户后个人中心 MFA 归属租户提示）
    const tenantApi = new TenantGovernanceApi(adminApi);
    const pkgId = await tenantApi.createTestPackage({
      packageName: `e2e_mfa_pkg_${shortSuffix}`,
      menuIds: TENANT_PACKAGE_MENU_IDS,
    });
    registerCleanup(async () => {
      await tenantApi.deletePackages([pkgId]).catch((err) => logCleanupWarn('删除观察套餐', err));
    });
    const obsTenantCode = `e2e_mt_${shortSuffix}`;
    const obsTenantName = `e2e_MFA观察_${shortSuffix}`;
    const obsTenant = await tenantApi.createTestTenant({
      tenantCode: obsTenantCode,
      tenantName: obsTenantName,
      packageId: pkgId,
      accountCount: 10,
      adminUsername: `e2e_mta_${shortSuffix}`,
      adminPassword: testUserPwd,
    });
    registerCleanup(async () => {
      await tenantApi
        .deleteTestTenants([obsTenant.tenantId], [obsTenantCode])
        .catch((err) => logCleanupWarn('删除观察租户', err));
    });

    const frontendOrigin = (
      targetVariant === 'admin-web-vben' ? e2eConfig.vbenWebUrl : e2eConfig.adminWebUrl
    ).replace(/\/+$/, '');
    const newPageCtx = async () => {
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

    // =========================================================================
    // 场景 A：个人中心绑定 + 数据库加密/慢哈希不变量 + TOTP 登录 + 防重放 + 恢复码核销 + 5 次自毁锁定
    // =========================================================================
    let userASecret = '';
    let userARecoveryCodes: string[] = [];
    let lastUserATotpStep = 0;

    const ctxA1 = await newPageCtx();
    try {
      const initialLogin = await loginWithPasswordInMfaEnabledUi(ctxA1.newPage, targetVariant, {
        username: userAUsername,
        password: testUserPwd,
        tenantCode: '000000',
      });
      const statusBefore = await openProfileMfaTab(ctxA1.newPage);
      expect(statusBefore.enabled).toBe(false);

      const bound = await bindMfaFromProfileTab(
        ctxA1.newPage,
        targetVariant,
        clockOffsetMs,
        userAUsername,
      );
      userASecret = bound.secret;
      userARecoveryCodes = bound.recoveryCodes;
      lastUserATotpStep = bound.usedStep;

      await api.withAuth(initialLogin.tokenValue, '0').logout().catch(() => {});
    } finally {
      await ctxA1.dispose();
    }

    // 校验 DB ext_user_mfa AES 密文存储 & ext_user_mfa_recovery 8 条慢哈希落库
    const mfaRowA = await db.queryOne<ExtUserMfaDbRow>(
      'SELECT * FROM ext_user_mfa WHERE tenant_id = ? AND user_id = ? AND deleted = 0 LIMIT 1',
      ['0', userAId],
    );
    const recoveryRowsA = await db.queryAll<ExtUserMfaRecoveryDbRow>(
      'SELECT * FROM ext_user_mfa_recovery WHERE tenant_id = ? AND user_id = ?',
      ['0', userAId],
    );
    assertDbMfaRowsEncryptedAndHashed(
      mfaRowA,
      recoveryRowsA,
      userASecret,
      userARecoveryCodes,
      `${targetVariant} 个人中心首次绑码`,
    );

    // A2：登出重登 -> 验证 TOTP 正确登录 -> 同 30s 时间步重放拦截 115004 -> 恢复码核销与复花拦截 115005
    let usedReplayCode = '';
    const ctxA2 = await newPageCtx();
    try {
      await submitPasswordForMfaChallenge(
        ctxA2.newPage,
        targetVariant,
        { username: userAUsername, password: testUserPwd, tenantCode: '000000' },
        'VERIFY',
      );
      const totpLogin = await submitMfaTotpChallengeExpectSuccess(
        ctxA2.newPage,
        targetVariant,
        userASecret,
        clockOffsetMs,
        lastUserATotpStep,
      );
      usedReplayCode = totpLogin.usedCode;
      lastUserATotpStep = totpLogin.usedStep;
      await api.withAuth(totpLogin.auth.tokenValue, '0').logout().catch(() => {});
    } finally {
      await ctxA2.dispose();
    }

    const ctxA3 = await newPageCtx();
    try {
      await submitPasswordForMfaChallenge(
        ctxA3.newPage,
        targetVariant,
        { username: userAUsername, password: testUserPwd, tenantCode: '000000' },
        'VERIFY',
      );
      // 同 30s 时间步重放同一动态口令必须拦截 115004
      await submitMfaTotpChallengeExpectError(
        ctxA3.newPage,
        usedReplayCode,
        [EXT_AUTH_MFA_ERROR_CODES.MFA_TOTP_CODE_REPLAYED],
      );

      // 同一挑战切换至一次性恢复码 [0] 完成登录
      const recLogin = await switchMfaChallengeToRecoveryCodeAndSubmit(
        ctxA3.newPage,
        targetVariant,
        userARecoveryCodes[0]!,
        'success',
      );
      await api.withAuth(recLogin.envelope.data!.tokenValue, '0').logout().catch(() => {});
    } finally {
      await ctxA3.dispose();
    }

    const usedRecRow = await pollDbRow<{ cnt: number | string }>(
      db,
      'SELECT COUNT(*) AS cnt FROM ext_user_mfa_recovery WHERE tenant_id = ? AND user_id = ? AND used = 1',
      ['0', userAId],
      (row) => Number(row?.cnt ?? 0) === 1,
      '等待恢复码核销状态落库',
    );
    expect(Number(usedRecRow.cnt)).toBe(1);

    // 复用已核销恢复码 [0] 拦截 115005，然后换用下一组恢复码 [1] 进入个人中心准备场景 B
    let userASessionToken = '';
    const ctxA4 = await newPageCtx();
    try {
      await submitPasswordForMfaChallenge(
        ctxA4.newPage,
        targetVariant,
        { username: userAUsername, password: testUserPwd, tenantCode: '000000' },
        'VERIFY',
      );
      await switchMfaChallengeToRecoveryCodeAndSubmit(
        ctxA4.newPage,
        targetVariant,
        userARecoveryCodes[0]!,
        [EXT_AUTH_MFA_ERROR_CODES.MFA_RECOVERY_CODE_INVALID],
      );
      const recLogin2 = await switchMfaChallengeToRecoveryCodeAndSubmit(
        ctxA4.newPage,
        targetVariant,
        userARecoveryCodes[1]!,
        'success',
      );
      userASessionToken = recLogin2.envelope.data!.tokenValue;

      // =======================================================================
      // 场景 B：个人中心重生成恢复码（密码核验 + 旧码立即作废）与自助解绑（保留在线会话）
      // =======================================================================
      await openProfileMfaTab(ctxA4.newPage);
      const regenCodes = await verifyAndRegenerateRecoveryCodesFromProfileTab(
        ctxA4.newPage,
        targetVariant,
        'password',
        testUserPwd,
      );
      expect(regenCodes).not.toEqual(userARecoveryCodes);

      // 二次核验自助解绑并验证当前会话仍在线（200）
      await verifyAndUnbindMfaFromProfileTab(ctxA4.newPage, targetVariant, 'password', testUserPwd);
      const userAApi = api.withAuth(userASessionToken, '0');
      const profileStillValid = await userAApi.getAuthInfo();
      expect(profileStillValid.username).toBe(userAUsername);

      await pollDbRow<{ cnt: number | string }>(
        db,
        'SELECT COUNT(*) AS cnt FROM ext_user_mfa WHERE tenant_id = ? AND user_id = ? AND deleted = 0',
        ['0', userAId],
        (row) => Number(row?.cnt ?? -1) === 0,
        '等待用户 A 自助解绑后 ext_user_mfa 生效记录清零',
      );
      const remainRecAfterUnbind = await db.queryOne<{ cnt: number | string }>(
        'SELECT COUNT(*) AS cnt FROM ext_user_mfa_recovery WHERE tenant_id = ? AND user_id = ?',
        ['0', userAId],
      );
      expect(Number(remainRecAfterUnbind?.cnt ?? 0)).toBe(0);

      await userAApi.logout().catch(() => {});
    } finally {
      await ctxA4.dispose();
    }

    // 超管跨租户观察态访问 /profile?tab=mfa，验证强制提示归属租户 "0" 不受观察视角偏移
    const ctxObs = await newPageCtx();
    try {
      const adminObsLogin = await loginWithPasswordInMfaEnabledUi(ctxObs.newPage, targetVariant, {
        username: e2eConfig.adminUsername,
        password: e2eConfig.adminPassword,
        tenantCode: '000000',
      });
      await switchObserveTenantForMfaUi(ctxObs.newPage, {
        tenantId: obsTenant.tenantId,
        tenantName: obsTenantName,
      });
      await openProfileMfaTab(ctxObs.newPage);
      await expect(ctxObs.newPage.getByTestId('profile-mfa-observation-hint')).toBeVisible();
      await api.withAuth(adminObsLogin.tokenValue, '0').logout().catch(() => {});
    } finally {
      await ctxObs.dispose();
    }

    // A3（独立锁定账号 userLock）：连续试错 5 次验证挑战自毁（115002）与 mfa:<userId> 防爆破锁（101004）
    const lockLogin = await api.login({
      username: userLockUsername,
      password: testUserPwd,
      tenantCode: '000000',
    });
    const lockApi = api.withAuth(lockLogin.tokenValue, '0');
    const lockMfa = await enrollMfaViaApi({
      mfaApi: new ExtAuthMfaApiClient(lockApi),
      expectedUsername: userLockUsername,
      clockOffsetMs,
    });
    await lockApi.logout().catch(() => {});

    let lockChallengeToken = '';
    const ctxLock = await newPageCtx();
    try {
      const challengeRes = await submitPasswordForMfaChallenge(
        ctxLock.newPage,
        targetVariant,
        { username: userLockUsername, password: testUserPwd, tenantCode: '000000' },
        'VERIFY',
      );
      lockChallengeToken = challengeRes.mfaChallengeToken ?? '';
      const wrongCode = generateWrongTotp(lockMfa.secret, {
        timestampMs: Date.now() + clockOffsetMs,
      });

      for (let attempt = 1; attempt <= 4; attempt += 1) {
        await submitMfaTotpChallengeExpectError(ctxLock.newPage, wrongCode, [
          EXT_AUTH_MFA_ERROR_CODES.MFA_TOTP_CODE_INVALID,
        ]);
      }
      await submitMfaTotpChallengeExpectError(ctxLock.newPage, wrongCode, [
        EXT_AUTH_MFA_ERROR_CODES.MFA_CHALLENGE_INVALID,
        101004,
      ]);
    } finally {
      await ctxLock.dispose();
    }

    // 原挑战令牌已自毁（即使提交正确 TOTP 仍返回 115002），且一阶段重入已被 mfa:<userId> 101004 锁拦截
    const freshValidForLock = generateTotp(lockMfa.secret, {
      timestampMs: Date.now() + clockOffsetMs,
    });
    const deadTokenReplay = await mfaRootApi.loginWithMfaChallengeRaw({
      challengeToken: lockChallengeToken,
      method: 'totp',
      code: freshValidForLock,
      tenantCode: '000000',
    });
    expect(deadTokenReplay.envelope.code).toBe(EXT_AUTH_MFA_ERROR_CODES.MFA_CHALLENGE_INVALID);

    const lockedPhase1Retry = await mfaRootApi.loginWithPasswordRaw({
      username: userLockUsername,
      password: testUserPwd,
      tenantCode: '000000',
    });
    expect(lockedPhase1Retry.envelope.code).toBe(101004);

    // =========================================================================
    // 场景 C：管理台 54000 权限边界（115011 / 115012）、紧急重置强退 401、@OperateLog 与软删级联
    // =========================================================================
    const mgrAuth = await api.login({
      username: userMgrUsername,
      password: testUserPwd,
      tenantCode: '000000',
    });
    const mgrApiClient = api.withAuth(mgrAuth.tokenValue, '0');
    const mgrMfaClient = new ExtAuthMfaApiClient(mgrApiClient);
    await enrollMfaViaApi({
      mfaApi: mgrMfaClient,
      expectedUsername: userMgrUsername,
      clockOffsetMs,
    });
    registerCleanup(async () => {
      await mgrApiClient.logout().catch(() => {});
    });

    const userBAuth = await api.login({
      username: userBUsername,
      password: testUserPwd,
      tenantCode: '000000',
    });
    const userBApiClient = api.withAuth(userBAuth.tokenValue, '0');
    await enrollMfaViaApi({
      mfaApi: new ExtAuthMfaApiClient(userBApiClient),
      expectedUsername: userBUsername,
      clockOffsetMs,
    });
    registerCleanup(async () => {
      await userBApiClient.logout().catch(() => {});
    });

    // 验证自重置阻断 115011 与越权重置超管阻断 115012
    const selfResetRes = await mgrMfaClient.resetUserMfaRaw(userMgrId);
    expect(selfResetRes.envelope.code).toBe(EXT_AUTH_MFA_ERROR_CODES.MFA_ADMIN_SELF_RESET_FORBIDDEN);

    const superResetRes = await mgrMfaClient.resetUserMfaRaw(adminUserId);
    expect(superResetRes.envelope.code).toBe(
      EXT_AUTH_MFA_ERROR_CODES.MFA_ADMIN_RESET_SUPER_ADMIN_FORBIDDEN,
    );

    // 浏览器进入管理台 54000（/ext/auth-mfa）检索 userB 并执行二次确认重置强退
    const ctxAdminUi = await newPageCtx();
    try {
      await loginWithPasswordInMfaEnabledUi(ctxAdminUi.newPage, targetVariant, {
        username: e2eConfig.adminUsername,
        password: e2eConfig.adminPassword,
        tenantCode: '000000',
      });
      await navigateToMfaAdminAndVerifyReset(ctxAdminUi.newPage, '用户自愿开启', {
        userId: userBId,
        username: userBUsername,
      });
    } finally {
      await ctxAdminUi.dispose();
    }

    // 核验 userB 在线会话即刻失效（401）、Redis 令牌 evicted、@OperateLog 审计落库与 MFA 记录清空
    const evictedResp = await userBApiClient.fetchRaw('GET', '/admin/auth/info');
    const evictedBody = (await evictedResp.json().catch(() => ({}))) as { code?: number };
    expect(
      evictedResp.status() === 401 || evictedBody.code === 401,
      '管理台重置用户 MFA 后其原在线令牌必须即刻失效返回 401',
    ).toBe(true);

    const operLogRow = await pollDbRow<{ user_name: string; module: string; status: number }>(
      db,
      "SELECT user_name, module, status FROM sys_oper_log WHERE user_name = ? AND module = '多因素认证' AND operate_type = 2 ORDER BY operate_time DESC, id DESC LIMIT 1",
      [e2eConfig.adminUsername],
      (row) => row !== null,
      '等待管理台重置 MFA 异步操作审计落库 sys_oper_log',
    );
    expect(operLogRow.module).toBe('多因素认证');
    expect(Number(operLogRow.status)).toBe(0);

    // 验证软删用户级联清理 MFA 凭据与恢复码（MfaUserDeletedListener）
    const userBAuth2 = await api.login({
      username: userBUsername,
      password: testUserPwd,
      tenantCode: '000000',
    });
    const userBApi2 = api.withAuth(userBAuth2.tokenValue, '0');
    await enrollMfaViaApi({
      mfaApi: new ExtAuthMfaApiClient(userBApi2),
      expectedUsername: userBUsername,
      clockOffsetMs,
    });
    await userBApi2.logout().catch(() => {});

    await adminApi.deleteUsers([userBId], [userBUsername]);
    userBSoftDeleted = true;
    await pollDbRow<{ cnt: number | string }>(
      db,
      'SELECT COUNT(*) AS cnt FROM ext_user_mfa WHERE tenant_id = ? AND user_id = ? AND deleted = 0',
      ['0', userBId],
      (row) => Number(row?.cnt ?? -1) === 0,
      `等待删除用户 ${userBUsername} 级联清除 ext_user_mfa`,
    );
    const recAfterUserDel = await db.queryOne<{ cnt: number | string }>(
      'SELECT COUNT(*) AS cnt FROM ext_user_mfa_recovery WHERE tenant_id = ? AND user_id = ?',
      ['0', userBId],
    );
    expect(Number(recAfterUserDel?.cnt ?? 0)).toBe(0);

    // =========================================================================
    // 场景 D：Mock OIDC 社交首登绑定（socialBindTicket）叠加 MFA 挑战成功后自动绑定落库
    // =========================================================================
    const mockIdpUrl = process.env.E2E_SOCIAL_MOCK_IDP_URL?.trim() || '';
    const providerKey = process.env.E2E_SOCIAL_PROVIDER_KEY?.trim() || 'oidc-e2e';
    if (mockIdpUrl) {
      // 为 userA 重新开启 MFA（API）供社交绑定 + MFA 串联场景验证
      const userAApiForBind = api.withAuth(
        (
          await api.login({
            username: userAUsername,
            password: testUserPwd,
            tenantCode: '000000',
          })
        ).tokenValue,
        '0',
      );
      const userAMfaForSocial = await enrollMfaViaApi({
        mfaApi: new ExtAuthMfaApiClient(userAApiForBind),
        expectedUsername: userAUsername,
        clockOffsetMs,
      });
      await userAApiForBind.logout().catch(() => {});

      const mockControl = new OidcMockIdpControlClient(mockIdpUrl);
      const idpHealth = await mockControl.checkHealth();
      await mockControl.reset({ preserveDiscoveryStats: true });

      const subMfa = `e2e-mfa-sub-${suffix}`;
      const forbiddenEmail = `pii_mfa_${suffix}@example.com`;
      const forbiddenPhone = `+86199${midSix}88`;
      await mockControl.setSubject({
        sub: subMfa,
        name: `社交叠MFA_${shortSuffix}`,
        preferredUsername: `soc_mfa_${shortSuffix}`,
        email: forbiddenEmail,
        emailVerified: true,
        phoneNumber: forbiddenPhone,
        outcome: 'approve',
      });

      const ctxSoc = await newPageCtx();
      try {
        await openSocialLoginPage(ctxSoc.newPage, {
          expectedTenantEnabled: true,
          expectedCaptchaEnabled: false,
          expectedProviderKey: providerKey,
          expectedProviderType: 'OIDC',
        });
        await clickSocialLoginAndWaitBindOverlay(ctxSoc.newPage, targetVariant, providerKey, '000000');

        // 提交账密叠加 socialBindTicket 后必须先拦截进入 MFA 二阶段（此时尚无社交绑定记录）
        await submitPasswordForMfaChallenge(
          ctxSoc.newPage,
          targetVariant,
          { username: userAUsername, password: testUserPwd, tenantCode: '000000' },
          'VERIFY',
          { skipNavigate: true },
        );

        const rowBeforeMfaPass = await db.queryOne<Record<string, unknown>>(
          'SELECT id FROM ext_user_social WHERE tenant_id = ? AND provider_key = ? AND external_scope = ? AND external_user_id = ? AND deleted = 0 LIMIT 1',
          ['0', providerKey, idpHealth.issuer, subMfa],
        );
        expect(rowBeforeMfaPass, 'MFA 二阶段尚未通过前绝不允许提前落库 ext_user_social').toBeNull();

        const socialMfaPass = await submitMfaTotpChallengeExpectSuccess(
          ctxSoc.newPage,
          targetVariant,
          userAMfaForSocial.secret,
          clockOffsetMs,
          userAMfaForSocial.usedStep,
        );
        const pendingRemain = await ctxSoc.newPage.evaluate(
          (key) => sessionStorage.getItem(key),
          PENDING_BIND_STORAGE_KEY[targetVariant],
        );
        expect(pendingRemain, '社交+MFA 通关后应清理 pending bind sessionStorage').toBeNull();

        await api.withAuth(socialMfaPass.auth.tokenValue, '0').logout().catch(() => {});
      } finally {
        await ctxSoc.dispose();
      }

      const socialRow = await pollDbRow<Record<string, unknown>>(
        db,
        'SELECT * FROM ext_user_social WHERE tenant_id = ? AND provider_key = ? AND external_scope = ? AND external_user_id = ? AND deleted = 0 LIMIT 1',
        ['0', providerKey, idpHealth.issuer, subMfa],
        (row) => row !== null,
        '等待 MFA 通过后 SocialBindPostAuthenticateHook 自动落库 ext_user_social',
      );
      assertExtUserSocialRowMinimalAndZeroPii(
        socialRow,
        {
          tenantId: '0',
          userId: userAId,
          providerKey,
          providerType: 'OIDC',
          externalScope: idpHealth.issuer,
          externalUserId: subMfa,
          deleted: 0,
        },
        [forbiddenEmail, forbiddenPhone],
        `${targetVariant} 社交绑定叠加 MFA 通关`,
      );
    }
  });
});

test.describe('全局强制 MFA 策略 ALL_USERS 防死锁闭环 @ext-auth-mfa @ext-auth-mfa-enforce', () => {
  test('覆盖未绑定账号强制首绑 SETUP 防死锁、/setup/init 幂等、恢复码防吞确认、禁止自助解绑 115009', async ({
    browser,
    e2eConfig,
    targetVariant,
    invariants,
    api,
    db,
    redis,
    registerCleanup,
  }) => {
    test.setTimeout(e2eConfig.serverMode === 'cloud' ? 420_000 : 300_000);

    if (!e2eConfig.adminPassword) {
      throw new Error(
        '未解析到超级管理员密码，请配置 E2E_ADMIN_PASSWORD 或在本地 application-local.yml 中设置 super-admin-password',
      );
    }

    const mfaRootApi = new ExtAuthMfaApiClient(api);
    await mfaRootApi.cleanupRateLimitBuckets(redis);
    registerCleanup(async () => {
      await mfaRootApi.cleanupRateLimitBuckets(redis).catch((err) => {
        logCleanupWarn('强制策略切片清理限流桶', err);
      });
    });

    const clockOffsetMs = (await api.getServerClockMs()) - Date.now();
    const loginConfig = await api.getLoginConfig();
    assertLoginConfigWithMfaEnabled(loginConfig, `${targetVariant} enforce login-config`);
    const mfaExtMeta = loginConfig.loginExtensions.find((item) => item.id === 'auth-mfa')?.metadata;
    expect(mfaExtMeta?.enforcePolicy, '此切片后端必须处于 ALL_USERS 强制策略').toBe('ALL_USERS');

    // 只读核验：内建未绑定 admin 在 ALL_USERS 下短路进入 SETUP 挑战态，且同一令牌重复 /setup/init 幂等
    // （绝不为 admin 完成激活确认，保证全局 admin 账号零污染、无残留绑定）
    const adminChallengeRes = await mfaRootApi.loginWithPasswordRaw({
      username: e2eConfig.adminUsername,
      password: e2eConfig.adminPassword,
      tenantCode: '000000',
    });
    expect(adminChallengeRes.status).toBe(200);
    expect(adminChallengeRes.envelope.code).toBe(200);
    assertMfaChallengeResponseValid(
      adminChallengeRes.envelope.data,
      'SETUP',
      `${targetVariant} admin ALL_USERS 探查`,
    );
    const adminSetupToken = adminChallengeRes.envelope.data?.mfaChallengeToken ?? '';
    const setupInit1 = await mfaRootApi.initSetup(adminSetupToken);
    const setupInit2 = await mfaRootApi.initSetup(adminSetupToken);
    assertMfaSetupOrBindInitValid(setupInit1, e2eConfig.adminUsername, 'admin SETUP /setup/init #1');
    expect(setupInit2.secret, '同 challengeToken 重复 /setup/init 须返回幂等密钥').toBe(setupInit1.secret);
    expect(setupInit2.otpauthUri).toBe(setupInit1.otpauthUri);

    const preauthToken = process.env.E2E_PREAUTH_ADMIN_TOKEN?.trim() || '';
    if (!preauthToken) {
      throw new Error(
        '未检测到 E2E_PREAUTH_ADMIN_TOKEN，请使用 "bash scripts/solid.sh test all --suite ext-auth-mfa" 运行以自动跨切片注入临时超管令牌',
      );
    }

    const preauthAdminApi = api.withAuth(preauthToken, '0');
    const preauthMfaAdminClient = new ExtAuthMfaApiClient(preauthAdminApi);
    const policy = await preauthMfaAdminClient.getAdminPolicy();
    expect(policy.enforcePolicy).toBe('ALL_USERS');

    const tag = targetVariant === 'admin-web-vben' ? 'vb' : 'aw';
    const rawTime = Date.now();
    const suffix = `${tag}_${rawTime.toString(36)}`;
    const shortSuffix = `${tag}${rawTime.toString(36).slice(-5)}`;
    const midSix = String(rawTime).slice(-6);
    const testUserPwd = 'E2eMfaEnf@2026';

    const genders = await preauthAdminApi.getActiveDictDataByType('sys_user_gender');
    const genderVal = genders[0]?.dictValue ?? '0';

    const deptId = await preauthAdminApi.createTestDept({
      parentId: '100',
      deptName: `e2e_mfae_d_${suffix}`,
    });
    registerCleanup(async () => {
      await preauthAdminApi.deleteDept(deptId).catch((err) => logCleanupWarn('删除强制策略部门', err));
    });

    const roleId = await preauthAdminApi.createTestRole({
      roleName: `e2e_mfae_r_${suffix}`,
      roleKey: `e2e_mfae_r_${suffix}`,
      menuIds: MFA_MANAGER_MENU_IDS,
    });
    registerCleanup(async () => {
      await preauthAdminApi.deleteRoles([roleId]).catch((err) => logCleanupWarn('删除强制策略角色', err));
    });

    const enfUsername = `e2e_mfae_${shortSuffix}`;
    const enfUserId = await preauthAdminApi.createTestUser({
      username: enfUsername,
      nickname: `强绑_${shortSuffix}`,
      password: testUserPwd,
      deptId,
      roleIds: [roleId],
      phone: allocateUniquePhone(targetVariant, midSix, 9),
      email: `e2e_mfae_${suffix}@example.com`.toLowerCase(),
      gender: genderVal,
    });
    registerCleanup(async () => {
      await preauthAdminApi.deleteUsers([enfUserId], [enfUsername]).catch((err) => {
        logCleanupWarn('删除强制策略临时用户', err);
      });
    });

    const frontendOrigin = (
      targetVariant === 'admin-web-vben' ? e2eConfig.vbenWebUrl : e2eConfig.adminWebUrl
    ).replace(/\/+$/, '');
    const ctx = await browser.newContext({
      baseURL: frontendOrigin,
      viewport: { width: 1440, height: 900 },
    });
    const uiPage = await ctx.newPage();
    const detach = invariants.attachToPage(uiPage);

    let setupCodes: string[] = [];
    try {
      await submitPasswordForMfaChallenge(
        uiPage,
        targetVariant,
        { username: enfUsername, password: testUserPwd, tenantCode: '000000' },
        'SETUP',
      );
      const forcedRes = await completeForcedMfaSetupOnLogin(
        uiPage,
        targetVariant,
        clockOffsetMs,
        enfUsername,
      );
      setupCodes = forcedRes.recoveryCodes;

      const userSessionApi = api.withAuth(forcedRes.auth.tokenValue, '0');
      const userMfaClient = new ExtAuthMfaApiClient(userSessionApi);

      // 个人中心状态下强制策略须禁用自助解绑按钮，直调 /personal/unbind 必须返 115009
      const status = await openProfileMfaTab(uiPage);
      expect(status.enabled).toBe(true);
      expect(status.enforceRequired).toBe(true);
      expect(status.canSelfUnbind).toBe(false);
      await expect(uiPage.getByTestId('profile-mfa-unbind-btn')).toBeDisabled();

      const unbindForbiddenRes = await userMfaClient.unbindPersonalMfaRaw('password', testUserPwd);
      expect(unbindForbiddenRes.envelope.code).toBe(EXT_AUTH_MFA_ERROR_CODES.MFA_SELF_UNBIND_FORBIDDEN);

      // 校验 /ext/auth-mfa 策略标签显示 ALL_USERS 全员强制启用
      await navigateMenuOrUrl(uiPage, '多因素认证', '/ext/auth-mfa');
      await expect(uiPage.getByTestId('mfa-admin-policy-tag')).toContainText('全员强制启用', {
        timeout: 30_000,
      });

      await userSessionApi.logout().catch(() => {});
    } finally {
      detach();
      await ctx.close();
    }

    // 登出后用强制首绑阶段签发的一次性恢复码验证确实已持久化可用
    const ctxRec = await browser.newContext({
      baseURL: frontendOrigin,
      viewport: { width: 1440, height: 900 },
    });
    const recPage = await ctxRec.newPage();
    const detachRec = invariants.attachToPage(recPage);
    try {
      await submitPasswordForMfaChallenge(
        recPage,
        targetVariant,
        { username: enfUsername, password: testUserPwd, tenantCode: '000000' },
        'VERIFY',
      );
      const recLogin = await switchMfaChallengeToRecoveryCodeAndSubmit(
        recPage,
        targetVariant,
        setupCodes[0]!,
        'success',
      );
      await api.withAuth(recLogin.envelope.data!.tokenValue, '0').logout().catch(() => {});
    } finally {
      detachRec();
      await ctxRec.close();
    }

    const adminPageAfterUse = await preauthMfaAdminClient.pageAdminRecords({
      keyword: enfUsername,
    });
    const enfRecord = adminPageAfterUse.records.find((r) => String(r.userId) === enfUserId);
    expect(enfRecord, '管理台台账应检索到已完成强制首绑的用户').toBeDefined();
    assertMfaRecordSanitized(enfRecord, 'ALL_USERS 台账记录');
    expect(enfRecord?.remainingRecoveryCodes).toBe(7);

    // 额外校验 DB 恢复码与密钥已规范持久化
    const usedCount = await db.queryOne<{ cnt: number | string }>(
      'SELECT COUNT(*) AS cnt FROM ext_user_mfa_recovery WHERE tenant_id = ? AND user_id = ? AND used = 1',
      ['0', enfUserId],
    );
    expect(Number(usedCount?.cnt ?? 0)).toBe(1);
  });
});
