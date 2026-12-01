import type { LoginLockDetailData } from '../../src/clients/api-client';
import { expect, test } from '../../src/fixtures/test-fixtures';
import { loginThroughUi } from '../../src/pages/admin-actions';
import {
  changePasswordThroughUi,
  preflightCaptchaMode,
  submitLoginExpectingErrorThroughUi,
  verifyAccountLockCountdownAndSwitchUnlockThroughUi,
  verifyOnlineSessionsAndKickoutThroughUi,
} from '../../src/pages/auth-actions';
import { waitForAdminInterceptResponse } from '../../src/pages/tenant-actions';

/**
 * 认证安全边界与在线会话不透明句柄双驱动闭环验证（`@auth @auth-security`）：
 * 串联 `101002` 登录防枚举、`101003` 停用账号拦截、`e2e_` 独立账号防爆破锁定 `101004` 倒计时与切号解除、
 * 个人改密落库 `pwd_update_time` 与全端旧令牌 `401` 失效、以及在线会话不透明句柄防自踢 `101007` 与强退驱逐 Redis 闭环。
 *
 * @author Ateng
 * @since 2026-12-01
 */

// 复用 Flyway 初始种子菜单 ID（1000=系统管理、1100=用户管理、1101=用户查询），确保测试账号可登录与访问个人中心
const BASE_ROLE_MENU_IDS = ['1000', '1100', '1101'];

test.describe('认证安全边界与在线会话不透明句柄闭环 @auth @auth-security', () => {
  test('防枚举 101002、停用 101003、防爆破锁定 101004、改密全端注销及在线会话强退驱逐', async ({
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
    if (!e2eConfig.adminPassword) {
      throw new Error(
        '未解析到超级管理员密码，请配置 E2E_ADMIN_PASSWORD 或在本地 application-local.yml 中设置 super-admin-password',
      );
    }

    await preflightCaptchaMode(api, false);

    const suffix = `${targetVariant === 'admin-web-vben' ? 'vb' : 'aw'}_${Date.now().toString(36)}`;
    const deptName = `e2e_auth_dept_${suffix}`;
    const roleName = `e2e_auth_role_${suffix}`;
    const roleKey = `e2e_auth_role_${suffix}`;
    const lockUsername = `e2e_lock_${suffix}`;
    const secUsername = `e2e_sec_${suffix}`;
    const missingUsername = `e2e_missing_${suffix}`;
    const lockUserPassword = 'E2eLockInit@2026';
    const secInitialPassword = 'E2eSecInit@2026';
    const secUpdatedPassword = 'E2eSecUpdated@2026';

    // 1. 超级管理员通过 UI 登录作为治理主体，创建 e2e_ 前缀部门、角色与两枚独立测试账号
    const adminLogin = await loginThroughUi(page, targetVariant, {
      username: e2eConfig.adminUsername,
      password: e2eConfig.adminPassword,
      tenantCode: '000000',
    });
    const adminApi = api.withAuth(adminLogin.tokenValue, adminLogin.tenantId || '0');
    registerCleanup(async () => {
      try {
        await adminApi.logout();
      } catch (err) {
        console.warn('[e2e cleanup] 超管会话登出忽略:', err instanceof Error ? err.message : err);
      }
    });

    const deptId = await adminApi.createTestDept({ parentId: '100', deptName });
    registerCleanup(async () => {
      await adminApi.deleteDept(deptId);
    });

    const roleId = await adminApi.createTestRole({
      roleName,
      roleKey,
      menuIds: BASE_ROLE_MENU_IDS,
    });
    registerCleanup(async () => {
      await adminApi.deleteRoles([roleId]);
    });

    const lockUserId = await adminApi.createTestUser({
      username: lockUsername,
      nickname: `锁定测试_${suffix}`,
      password: lockUserPassword,
      deptId,
      roleIds: [roleId],
    });
    const secUserId = await adminApi.createTestUser({
      username: secUsername,
      nickname: `安全测试_${suffix}`,
      password: secInitialPassword,
      deptId,
      roleIds: [roleId],
    });
    registerCleanup(async () => {
      await adminApi.deleteUsers([lockUserId, secUserId], [lockUsername, secUsername]);
    });

    const testBaseUrl =
      targetVariant === 'admin-web-vben' ? e2eConfig.vbenWebUrl : e2eConfig.adminWebUrl;
    const userContext = await browser.newContext({
      baseURL: testBaseUrl,
      viewport: { width: 1440, height: 900 },
    });
    const userPage = await userContext.newPage();
    const detachUserInvariants = invariants.attachToPage(userPage);

    try {
      // 2. 验证不存在账号与存在账号错误口令在 UI 与接口层均统一返回 101002 防枚举提示，停用账号返回 101003
      const missingUi = await submitLoginExpectingErrorThroughUi(userPage, {
        username: missingUsername,
        password: 'WrongPassword@1',
        tenantCode: '000000',
      });
      expect(missingUi.envelope.code).toBe(101002);
      await expect(userPage.getByTestId('login-error-alert')).toContainText('用户名或密码错误');

      // 第 1 次为 lockUsername 录入错误口令（第 2~4 次走接口累计，第 5 次回 UI 触发锁定）
      const wrongPwdUi = await submitLoginExpectingErrorThroughUi(userPage, {
        username: lockUsername,
        password: 'WrongPassword@1',
        tenantCode: '000000',
      });
      expect(wrongPwdUi.envelope.code).toBe(101002);
      expect(wrongPwdUi.envelope.msg).toBe(missingUi.envelope.msg);
      await expect(userPage.getByTestId('login-error-alert')).toContainText('用户名或密码错误');

      await adminApi.updateUserStatus(secUserId, secUsername, 1);
      const disabledRow = await db.queryOne<{ status: number }>(
        'SELECT status FROM sys_user WHERE id = ? AND deleted = 0',
        [secUserId],
      );
      expect(Number(disabledRow?.status)).toBe(1);

      const disabledUi = await submitLoginExpectingErrorThroughUi(userPage, {
        username: secUsername,
        password: secInitialPassword,
        tenantCode: '000000',
      });
      expect(disabledUi.envelope.code).toBe(101003);
      await expect(userPage.getByTestId('login-error-alert')).toContainText('停用');

      await adminApi.updateUserStatus(secUserId, secUsername, 0);

      // 3. 承接第 1 次失败继续对 e2e_lock_ 输错至第 5 次触发 101004，校验 lockType/remainSeconds、倒计时与切号解除
      for (let attempt = 2; attempt <= 4; attempt += 1) {
        await api.callExpectBizError('POST', '/admin/auth/login', [101002], {
          data: {
            username: lockUsername,
            password: `WrongPassword@${attempt}`,
            tenantCode: '000000',
          },
        });
      }

      const lockedUi = await submitLoginExpectingErrorThroughUi<LoginLockDetailData>(userPage, {
        username: lockUsername,
        password: 'WrongPassword@5',
        tenantCode: '000000',
      });
      expect(lockedUi.envelope.code).toBe(101004);
      expect(lockedUi.envelope.data.lockType).toBe('ACCOUNT');
      expect(lockedUi.envelope.data.remainSeconds).toBeGreaterThan(0);

      await verifyAccountLockCountdownAndSwitchUnlockThroughUi(userPage, secUsername);

      // 4. 登录 e2e_sec_ 并开启第二路 API 会话，个人中心改密后校验 pwd_update_time 更新与全端旧令牌 401
      const initialPwdRow = await db.queryOne<{ pwd_update_time: unknown }>(
        'SELECT pwd_update_time FROM sys_user WHERE id = ? AND deleted = 0',
        [secUserId],
      );
      expect(initialPwdRow?.pwd_update_time).toBeNull();

      const secUiLogin = await loginThroughUi(userPage, targetVariant, {
        username: secUsername,
        password: secInitialPassword,
        tenantCode: '000000',
      });
      const secApiLogin = await api.login({
        username: secUsername,
        password: secInitialPassword,
        tenantCode: '000000',
      });

      expect(await redis.exists(`satoken:admin:token:${secUiLogin.tokenValue}`, false)).toBe(true);
      expect(await redis.exists(`satoken:admin:token:${secApiLogin.tokenValue}`, false)).toBe(true);

      await changePasswordThroughUi(userPage, {
        oldPassword: secInitialPassword,
        newPassword: secUpdatedPassword,
      });

      const updatedPwdRow = await db.queryOne<{ pwd_update_time: unknown }>(
        'SELECT pwd_update_time FROM sys_user WHERE id = ? AND deleted = 0',
        [secUserId],
      );
      expect(updatedPwdRow?.pwd_update_time).not.toBeNull();

      expect(await redis.exists(`satoken:admin:token:${secUiLogin.tokenValue}`, false)).toBe(false);
      expect(await redis.exists(`satoken:admin:token:${secApiLogin.tokenValue}`, false)).toBe(false);
      await api.withAuth(secUiLogin.tokenValue, '0').callExpectBizError('GET', '/admin/auth/info', [401]);
      await api.withAuth(secApiLogin.tokenValue, '0').callExpectBizError('GET', '/admin/auth/info', [401]);

      // 5. 使用新密码在第二浏览器上下文重登，通过超管在线会话 UI 验证不透明句柄、防自踢 101007 与强退驱逐
      const secRelogin = await loginThroughUi(userPage, targetVariant, {
        username: secUsername,
        password: secUpdatedPassword,
        tenantCode: '000000',
      });
      expect(await redis.get(`satoken:admin:token:${secRelogin.tokenValue}`, false)).toBe(
        `0_${secUserId}`,
      );

      const { selfSessionId } = await verifyOnlineSessionsAndKickoutThroughUi(page, {
        selfUsername: e2eConfig.adminUsername,
        targetUsername: secUsername,
        rawTokensToCheck: [adminLogin.tokenValue, secRelogin.tokenValue],
      });

      await adminApi.callExpectBizError(
        'DELETE',
        `/admin/auth/online/${encodeURIComponent(selfSessionId)}`,
        [101007],
      );

      // Sa-Token kickoutByTokenValue 将会话值覆写为踢下线标记 "-5"（或过期清理为 null）
      const kickedTokenVal = await redis.get(`satoken:admin:token:${secRelogin.tokenValue}`, false);
      expect(['-5', null]).toContain(kickedTokenVal);

      invariants.allowConsole(/status of 401|Unauthorized/i);
      await waitForAdminInterceptResponse(
        userPage,
        { httpStatuses: [401], bizCodes: [401] },
        () => userPage.goto('/profile'),
      );
      await expect(userPage).toHaveURL(/\/login/);
    } finally {
      detachUserInvariants();
      await userContext.close();
    }
  });
});
