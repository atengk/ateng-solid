import { request as playwrightRequest } from '@playwright/test';
import { SolidApiClient } from '../../src/clients/api-client';
import { RbacApiClient } from '../../src/clients/rbac-api-client';
import { assertOpenApiEndpointNotFound } from '../../src/core/ext-openapi-rules';
import {
  assertAdminProfileExtOff,
  assertLoginConfigExtOff,
  assertMenuTreePureKernelExtOff,
} from '../../src/core/extension-off-rules';
import { expect, test } from '../../src/fixtures/test-fixtures';
import {
  loginThroughUi,
  verifyAndUpdateProfileThroughUi,
  verifyCoreSystemPagesThroughUi,
  verifyJobLocalExtOffEndpointsRejected,
  verifyMessageExtOffEndpointsRejected,
  verifyMfaExtOffEndpointsRejected,
  verifyOpenPlatformExtOffEndpointsRejected,
  verifyOtpExtOffEndpointsRejected,
  verifyPayExtOffEndpointsRejected,
  verifyScreenExtOffEndpointsRejected,
  verifySocialExtOffEndpointsRejected,
  verifyTaskCenterExtOffEndpointsRejected,
  verifyAuditDiffExtOffEndpointsRejected,
  verifySsoServerExtOffEndpointsRejected,
  verifyDocumentExtOffEndpointsRejected,
  verifyDocumentExtOffPagesNotFound,
  verifyI18nExtOffEndpointsRejected,
  verifyI18nExtOffPagesNotFound,
  verifyAiExtOffEndpointsRejected,
  verifyAiExtOffPagesNotFound,
  verifyWorkflowExtOffEndpointsRejected,
} from '../../src/pages/admin-actions';
import { verifyPayExtOffPagesNotFound } from '../../src/pages/ext-pay-actions';
import {
  verifyDesktopExtOffEndpointsRejected,
  verifyDesktopExtOffPagesNotFound,
} from '../../src/pages/ext-desktop-actions';
import {
  verifyMallExtOffEndpointsRejected,
  verifyMallExtOffPagesNotFound,
  verifyMemberExtOffEndpointsRejected,
  verifyMemberExtOffPagesNotFound,
} from '../../src/pages/ext-member-actions';
import { verifyWorkspaceExtOffEndpointsRejected } from '../../src/pages/ext-workspace-actions';
import { verifyWorkflowExtOffPagesNotFound } from '../../src/pages/ext-workflow-actions';
import type { DbProbe } from '../../src/probes/db-probe';

/**
 * 双端核心冒烟闭环（`@smoke`）：
 * 串联超管 UI 登录 ➔ 工作台与动态路由 ➔ e2e_ 部门/角色/用户/字典接口联动造数 ➔
 * 界面精确检索与列表脱敏验证 ➔ 测试账号 UI 登录个人中心真明文保存与头像上传 ➔
 * DB 密文/异步审计与 Redis 精确令牌/字典缓存及登出驱逐核验 ➔ 后置自动清理。
 *
 * @author Ateng
 * @since 2026-12-01
 */

async function pollDbRow<T extends Record<string, unknown>>(
  db: DbProbe,
  sql: string,
  params: readonly unknown[],
  predicate: (row: T | null) => boolean,
  description: string,
): Promise<void> {
  await expect
    .poll(
      async () => {
        const row = await db.queryOne<T>(sql, params);
        return predicate(row) ? row : null;
      },
      { timeout: 10_000, intervals: [200, 500, 1000], message: description },
    )
    .not.toBeNull();
}

test.describe('双管理端核心冒烟双驱动闭环 @smoke', () => {
  test('覆盖登录、工作台、个人中心明文与头像、核心组织权限字典及异步审计 Redis 闭环', async ({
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
    // 远程中间件延迟较高时，全量扩展 ext=off 探测叠加约 25 次整页 404 路由巡检需宽裕预算
    test.setTimeout(e2eConfig.serverMode === 'cloud' ? 900_000 : 720_000);
    if (!e2eConfig.adminPassword) {
      throw new Error(
        '未解析到超级管理员密码，请配置 E2E_ADMIN_PASSWORD 或在本地 application-local.yml 中设置 super-admin-password',
      );
    }

    const suffix = `${targetVariant === 'admin-web-vben' ? 'vb' : 'aw'}_${Date.now().toString(36)}`;
    const deptName = `e2e_dept_${suffix}`;
    const roleName = `e2e_role_${suffix}`;
    const roleKey = `e2e_role_${suffix}`;
    const username = `e2e_user_${suffix}`;
    const initialNickname = `测试成员_${suffix}`;
    const updatedNickname = `已更昵称_${suffix}`;
    const initialPhone = `138${String(Date.now()).slice(-8)}`;
    const updatedPhone = `139${String(Date.now()).slice(-8)}`;
    const initialEmail = `e2e_${suffix}@example.com`.toLowerCase();
    const updatedEmail = `e2e_new_${suffix}@example.com`.toLowerCase();
    const dictName = `e2e_字典_${suffix}`;
    const dictType = `e2e_dict_${suffix}`;
    const testUserPassword = 'E2eSmoke@2026';

    // 0. ext=off 匿名登录前置最小能力面核验（并与 /admin/auth/captcha 开关保持一致）
    const [preLoginConfig, preCaptcha] = await Promise.all([
      api.getLoginConfig(),
      api.getAuthCaptcha(),
    ]);
    assertLoginConfigExtOff(preLoginConfig, { captchaProbe: preCaptcha });

    const observedExtOffI18nRequests: string[] = [];
    const trackExtOffI18nRequest = (req: { url(): string }) => {
      if (req.url().includes('/public/ext/i18n/') || req.url().includes('/admin/ext/i18n/')) {
        observedExtOffI18nRequests.push(req.url());
      }
    };
    page.on('request', trackExtOffI18nRequest);
    registerCleanup(async () => {
      page.off('request', trackExtOffI18nRequest);
    });

    // 1. 超级管理员通过真实 UI 登录并校验特定令牌写入 Redis 与登录审计异步落库
    const adminLogin = await loginThroughUi(page, targetVariant, {
      username: e2eConfig.adminUsername,
      password: e2eConfig.adminPassword,
      tenantCode: '000000',
    });
    expect(
      observedExtOffI18nRequests,
      `${targetVariant} smoke 在 ext=off 下登录与挂载工作台期间不应发起 ext-i18n 浏览器请求`,
    ).toHaveLength(0);
    const adminApi = api.withAuth(adminLogin.tokenValue, adminLogin.tenantId || '0');
    registerCleanup(async () => {
      try {
        await adminApi.logout();
      } catch (err) {
        console.warn('[e2e cleanup] 超管测试会话登出忽略:', err instanceof Error ? err.message : err);
      }
    });

    const rbacApi = new RbacApiClient(adminApi);
    const [adminInfo, smokeRoutes, smokeMenuTree, smokeGrantableTree] = await Promise.all([
      adminApi.getAuthInfo(),
      adminApi.getAuthRoutes(),
      rbacApi.getMenuTree(),
      rbacApi.getRoleGrantableMenuTree(),
    ]);
    assertAdminProfileExtOff(adminInfo, `${targetVariant} smoke /admin/auth/info`);
    assertMenuTreePureKernelExtOff(smokeRoutes, `${targetVariant} smoke /admin/auth/routes`);
    assertMenuTreePureKernelExtOff(smokeMenuTree, `${targetVariant} smoke /admin/system/menu/tree`);
    assertMenuTreePureKernelExtOff(
      smokeGrantableTree,
      `${targetVariant} smoke /admin/system/role/menu-tree`,
    );

    const extFileOffRaw = await adminApi.fetchRaw('GET', '/admin/ext/file/page', {
      params: { current: 1, size: 5 },
    });
    const extFileOffBody = (await extFileOffRaw.json().catch(() => ({}))) as { code?: number };
    expect(
      extFileOffRaw.status() === 404 || extFileOffBody.code === 404,
      `ext=off 纯内核模式直访 /admin/ext/file/page 应返回 404，实际 HTTP=${extFileOffRaw.status()} code=${String(extFileOffBody.code)}`,
    ).toBe(true);

    const extFileShareOffRaw = await api.fetchRaw('GET', '/public/ext/file/share/dummy1234567');
    const extFileShareOffBody = (await extFileShareOffRaw.json().catch(() => ({}))) as {
      code?: number;
    };
    expect(
      extFileShareOffRaw.status() !== 200 &&
        extFileShareOffRaw.status() !== 204 &&
        (extFileShareOffRaw.status() === 404 ||
          extFileShareOffBody.code === 404 ||
          extFileShareOffRaw.status() === 401 ||
          extFileShareOffRaw.status() === 403),
      `ext=off 纯内核模式匿名直访 /public/ext/file/share/dummy1234567 应被拒止，实际 HTTP=${extFileShareOffRaw.status()} code=${String(extFileShareOffBody.code)}`,
    ).toBe(true);

    // 同步核验 ext-notice 在 ext=off 纯内核模式下菜单、顶栏铃铛、管理/收件箱/增量同步及 SSE 端点均稳定不可达
    await expect(page.getByTestId('notice-bell-trigger')).toHaveCount(0);
    for (const noticeOffPath of [
      '/admin/ext/notice/page',
      '/admin/ext/notice/inbox/page',
      '/admin/ext/notice/inbox/sync',
      '/admin/ext/notice/unread-count',
    ]) {
      const noticeOffRaw = await adminApi.fetchRaw('GET', noticeOffPath, {
        params: { current: 1, size: 5 },
      });
      const noticeOffBody = (await noticeOffRaw.json().catch(() => ({}))) as { code?: number };
      expect(
        noticeOffRaw.status() === 404 || noticeOffBody.code === 404,
        `ext=off 纯内核模式直访 ${noticeOffPath} 应返回 404，实际 HTTP=${noticeOffRaw.status()} code=${String(noticeOffBody.code)}`,
      ).toBe(true);
    }
    const noticeStreamOffResp = await fetch(
      `${e2eConfig.apiBaseUrl.replace(/\/+$/, '')}/admin/ext/notice/stream`,
      {
        method: 'GET',
        headers: {
          Accept: 'text/event-stream',
          'satoken-admin': adminLogin.tokenValue,
          'X-Tenant-Id': adminLogin.tenantId || '0',
        },
        signal: AbortSignal.timeout(5_000),
      },
    );
    const noticeStreamOffBody = (await noticeStreamOffResp.json().catch(() => ({}))) as {
      code?: number;
    };
    expect(
      noticeStreamOffResp.status === 404 ||
        noticeStreamOffResp.status === 403 ||
        noticeStreamOffBody.code === 111009 ||
        noticeStreamOffBody.code === 404,
      `ext=off 纯内核模式直访 /admin/ext/notice/stream 应返回 404/403/111009，实际 HTTP=${noticeStreamOffResp.status} code=${String(noticeStreamOffBody.code)}`,
    ).toBe(true);

    // 同步核验 ext-openapi 在 ext=off 纯内核模式下顶栏无入口且文档静态/Schema 端点全部返回 404
    await expect(page.getByTestId('openapi-header-trigger')).toHaveCount(0);
    for (const openApiOffPath of [
      '/swagger-ui/index.html',
      '/v3/api-docs',
      '/v3/api-docs/01-auth',
    ]) {
      const openApiOffRaw = await adminApi.fetchRaw('GET', openApiOffPath);
      const openApiOffBody = (await openApiOffRaw.json().catch(() => ({}))) as { code?: number };
      assertOpenApiEndpointNotFound(
        { status: openApiOffRaw.status(), code: openApiOffBody.code },
        `ext=off 纯内核模式直访 ${openApiOffPath}`,
      );
    }

    // 同步核验 ext-auth-otp 在 ext=off 纯内核模式下发码接口（匿名 401/404、已登录 404）与短信/邮箱授权模式（100001）均被拒绝
    const anonOtpCtx = await playwrightRequest.newContext();
    registerCleanup(async () => anonOtpCtx.dispose());
    const anonOtpApi = new SolidApiClient(anonOtpCtx, e2eConfig.apiBaseUrl);
    const extOffProbeLabel = `${targetVariant} smoke`;
    // 17 项 ext=off 只读接口探测相互独立，按每批 4 个并发以压缩远程高 RTT 耗时并避免单突发撞限流
    const extOffProbeTasks: Array<() => Promise<void>> = [
      () => verifyOtpExtOffEndpointsRejected(anonOtpApi, adminApi, extOffProbeLabel),
      () => verifyJobLocalExtOffEndpointsRejected(anonOtpApi, adminApi, extOffProbeLabel),
      () => verifySocialExtOffEndpointsRejected(anonOtpApi, adminApi, extOffProbeLabel),
      () => verifyMfaExtOffEndpointsRejected(anonOtpApi, adminApi, extOffProbeLabel),
      () => verifyOpenPlatformExtOffEndpointsRejected(anonOtpApi, adminApi, extOffProbeLabel),
      () => verifyScreenExtOffEndpointsRejected(anonOtpApi, adminApi, extOffProbeLabel),
      () => verifyMessageExtOffEndpointsRejected(anonOtpApi, adminApi, extOffProbeLabel),
      () => verifyTaskCenterExtOffEndpointsRejected(anonOtpApi, adminApi, extOffProbeLabel),
      () => verifyAuditDiffExtOffEndpointsRejected(anonOtpApi, adminApi, extOffProbeLabel),
      () => verifySsoServerExtOffEndpointsRejected(anonOtpApi, adminApi, extOffProbeLabel),
      () => verifyWorkflowExtOffEndpointsRejected(anonOtpApi, adminApi, extOffProbeLabel),
      () => verifyPayExtOffEndpointsRejected(anonOtpApi, adminApi, extOffProbeLabel),
      () => verifyDocumentExtOffEndpointsRejected(anonOtpApi, adminApi, extOffProbeLabel),
      () => verifyI18nExtOffEndpointsRejected(anonOtpApi, adminApi, extOffProbeLabel),
      () => verifyAiExtOffEndpointsRejected(anonOtpApi, adminApi, extOffProbeLabel),
      () => verifyMemberExtOffEndpointsRejected(anonOtpApi, adminApi, extOffProbeLabel),
      () => verifyMallExtOffEndpointsRejected(anonOtpApi, adminApi, extOffProbeLabel),
      () => verifyDesktopExtOffEndpointsRejected(anonOtpApi, adminApi, extOffProbeLabel),
      () => verifyWorkspaceExtOffEndpointsRejected(anonOtpApi, adminApi, extOffProbeLabel),
    ];
    for (let i = 0; i < extOffProbeTasks.length; i += 4) {
      await Promise.all(extOffProbeTasks.slice(i, i + 4).map((task) => task()));
    }

    const adminTokenExists = await redis.exists(`satoken:admin:token:${adminLogin.tokenValue}`, false);
    expect(adminTokenExists, '超管登录令牌应写入 Redis 会话空间').toBe(true);

    await pollDbRow<{ username: string; status: number }>(
      db,
      'SELECT username, status FROM sys_login_log WHERE username = ? AND status = 0 ORDER BY login_time DESC LIMIT 1',
      [e2eConfig.adminUsername],
      (row) => row !== null,
      '等待超管登录审计落库 sys_login_log',
    );

    // 2. 通过 API 在测试前缀隔离下创建部门、角色、用户与动态字典，并登记 LIFO 清理
    const deptId = await adminApi.createTestDept({
      parentId: '100',
      deptName,
    });
    registerCleanup(async () => {
      await adminApi.deleteDept(deptId);
    });

    const roleId = await adminApi.createTestRole({
      roleName,
      roleKey,
      menuIds: ['1000', '1100', '1101', '1200', '1201', '1400', '1401', '2000', '2100', '2101'],
    });
    registerCleanup(async () => {
      await adminApi.deleteRoles([roleId]);
    });

    const genderOptions = await adminApi.getActiveDictDataByType('sys_user_gender');
    const selectedGender = genderOptions[0]?.dictValue ?? '0';

    const userId = await adminApi.createTestUser({
      username,
      nickname: initialNickname,
      password: testUserPassword,
      deptId,
      roleIds: [roleId],
      phone: initialPhone,
      email: initialEmail,
      gender: selectedGender,
    });
    registerCleanup(async () => {
      await adminApi.deleteUsers([userId], [username]);
    });

    const dictTypeId = await adminApi.createTestDictType({
      dictName,
      dictType,
    });
    registerCleanup(async () => {
      await adminApi.deleteDictTypes([dictTypeId]);
    });

    const dictDataId = await adminApi.createDictData({
      dictType,
      dictLabel: '正常项',
      dictValue: '0',
      isDefault: 1,
    });
    registerCleanup(async () => {
      await adminApi.deleteDictData([dictDataId]);
    });

    // 3. 验证数据库联系字段 @FieldEncrypt 密文存储与动态字典两级缓存填充
    const userRowBefore = await db.queryOne<{ phone: string | null; email: string | null }>(
      'SELECT phone, email FROM sys_user WHERE id = ? AND deleted = 0',
      [userId],
    );
    expect(userRowBefore).not.toBeNull();
    expect(userRowBefore?.phone).toBeTruthy();
    expect(userRowBefore?.phone).not.toBe(initialPhone);
    expect(userRowBefore?.email).toBeTruthy();
    expect(userRowBefore?.email).not.toBe(initialEmail);

    const dictItems = await adminApi.getActiveDictDataByType(dictType);
    expect(dictItems).toHaveLength(1);
    const dictCacheKeys = await redis.scanKeys(`dict:*${dictType}*`);
    expect(dictCacheKeys.length, '动态字典查询结果应回填至 Redis 二级缓存').toBeGreaterThan(0);

    // 4. 在超管浏览器上下文精确筛选并验证部门、角色、用户（列表脱敏）与字典管理界面
    await verifyCoreSystemPagesThroughUi(page, {
      deptName,
      roleName,
      username,
      dictName,
      maskedPhonePrefix: initialPhone.slice(0, 3),
      maskedPhoneSuffix: initialPhone.slice(-4),
    });

    // 验证 ext=off 纯内核模式下直接访问 /ext/openapi 与 /ext/job-local 路由落入 404 兜底页
    await page.goto('/ext/openapi');
    await expect(page.getByText('404 · 页面不存在')).toBeVisible();
    await expect(page.getByTestId('openapi-iframe')).toHaveCount(0);
    await expect(page.getByTestId('openapi-swagger-iframe')).toHaveCount(0);

    await page.goto('/ext/job-local');
    await expect(page.getByText('404 · 页面不存在')).toBeVisible();
    await expect(page.getByTestId('job-local-table')).toHaveCount(0);
    await expect(page.getByTestId('job-local-cluster-bar')).toHaveCount(0);

    await page.goto('/ext/auth-mfa');
    await expect(page.getByText('404 · 页面不存在')).toBeVisible();
    await expect(page.getByTestId('mfa-admin-page')).toHaveCount(0);
    await expect(page.getByTestId('mfa-admin-table')).toHaveCount(0);

    await page.goto('/ext/screen');
    await expect(page.getByText('404 · 页面不存在')).toBeVisible();
    await expect(page.getByTestId('ext-screen-page')).toHaveCount(0);
    await expect(page.getByTestId('screen-table')).toHaveCount(0);

    await page.goto('/ext/message');
    await expect(page.getByText('404 · 页面不存在')).toBeVisible();
    await expect(page.getByTestId('message-page')).toHaveCount(0);
    await expect(page.getByTestId('message-channel-table')).toHaveCount(0);

    await page.goto('/ext/sso-server');
    await expect(page.getByText('404 · 页面不存在')).toBeVisible();
    await expect(page.getByTestId('sso-server-page')).toHaveCount(0);
    await expect(page.getByTestId('sso-client-table')).toHaveCount(0);

    await page.goto('/sso/consent');
    await expect(page.getByText('404 · 页面不存在')).toBeVisible();
    await expect(page.getByTestId('sso-consent-page')).toHaveCount(0);

    await verifyWorkflowExtOffPagesNotFound(page);

    await verifyPayExtOffPagesNotFound(page);

    await verifyDocumentExtOffPagesNotFound(page);

    await verifyI18nExtOffPagesNotFound(page);

    await verifyAiExtOffPagesNotFound(page);

    await verifyMemberExtOffPagesNotFound(page);

    await verifyMallExtOffPagesNotFound(page);

    await verifyDesktopExtOffPagesNotFound(page);
    expect(
      observedExtOffI18nRequests,
      `${targetVariant} smoke 在 ext=off 下访问常规及扩展兜底路由期间不应发起 ext-i18n 浏览器请求`,
    ).toHaveLength(0);
    page.off('request', trackExtOffI18nRequest);

    // 5. 开启独立纯净上下文以测试用户登录个人中心，验证内存真明文保存、头像上传及 Redis 令牌生命周期
    const testUserContext = await browser.newContext({
      baseURL: targetVariant === 'admin-web-vben' ? e2eConfig.vbenWebUrl : e2eConfig.adminWebUrl,
      viewport: { width: 1440, height: 900 },
    });
    const testUserPage = await testUserContext.newPage();
    const detachUserInvariants = invariants.attachToPage(testUserPage);

    try {
      const userLogin = await loginThroughUi(testUserPage, targetVariant, {
        username,
        password: testUserPassword,
        tenantCode: '000000',
      });
      const userTokenExistsBeforeLogout = await redis.exists(
        `satoken:admin:token:${userLogin.tokenValue}`,
        false,
      );
      expect(userTokenExistsBeforeLogout, '测试用户令牌应写入 Redis').toBe(true);

      const avatarResult = await verifyAndUpdateProfileThroughUi(
        testUserPage,
        targetVariant,
        {
          nickname: initialNickname,
          phone: initialPhone,
          email: initialEmail,
        },
        {
          nickname: updatedNickname,
          phone: updatedPhone,
          email: updatedEmail,
        },
      );
      await expect(testUserPage.getByRole('tab', { name: '多因素认证' })).toHaveCount(0);
      await expect(testUserPage.getByRole('tab', { name: '已授权应用' })).toHaveCount(0);

      // 6. 验证个人中心修改后数据库头像相对键、密文更新、异步审计落库及登出后 Redis 令牌驱逐
      const userRowAfter = await db.queryOne<{
        nickname: string;
        phone: string | null;
        avatar: string | null;
      }>('SELECT nickname, phone, avatar FROM sys_user WHERE id = ? AND deleted = 0', [userId]);
      expect(userRowAfter?.nickname).toBe(updatedNickname);
      expect(userRowAfter?.phone).toBeTruthy();
      expect(userRowAfter?.phone).not.toBe(updatedPhone);
      expect(userRowAfter?.avatar).toBe(avatarResult.objectPath);

      await pollDbRow<{ username: string }>(
        db,
        'SELECT username FROM sys_login_log WHERE username = ? AND status = 0 ORDER BY login_time DESC LIMIT 1',
        [username],
        (row) => row !== null,
        '等待测试用户登录审计落库 sys_login_log',
      );

      await pollDbRow<{ user_name: string | null; module: string }>(
        db,
        'SELECT user_name, module FROM sys_oper_log WHERE user_id = ? AND status = 0 ORDER BY operate_time DESC LIMIT 1',
        [userId],
        (row) => row?.user_name === username,
        '等待测试用户操作审计异步落库并补全真实 user_name',
      );

      await api.withAuth(userLogin.tokenValue, userLogin.tenantId || '0').logout();
      const userTokenExistsAfterLogout = await redis.exists(
        `satoken:admin:token:${userLogin.tokenValue}`,
        false,
      );
      expect(userTokenExistsAfterLogout, '登出后 Redis 测试用户令牌应被即时驱逐').toBe(false);
    } finally {
      detachUserInvariants();
      await testUserContext.close();
    }
  });
});
