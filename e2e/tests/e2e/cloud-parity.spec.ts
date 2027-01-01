import { expect, request as playwrightRequest } from '@playwright/test';
import {
  type AdminProfileResponse,
  type LoginConfigResponse,
  type PageResult,
  type RouteMenuResponse,
  SolidApiClient,
} from '../../src/clients/api-client';
import {
  assertCloudInternalShellsReady,
  callThroughGatewayAndVerifyHeaders,
  verifyDirectShellSameTokenZeroTrust,
} from '../../src/clients/cloud-probe-client';
import { DictConfigAuditApiClient } from '../../src/clients/dict-config-audit-api-client';
import type { UserDetailResponse } from '../../src/clients/rbac-types';
import type { UserPageItem } from '../../src/clients/user-excel-api-client';
import { assertGatewayContractParity } from '../../src/core/cloud-parity-rules';
import { assertOpenApiEndpointNotFound } from '../../src/core/ext-openapi-rules';
import {
  assertAdminProfileExtOff,
  assertLoginConfigExtOff,
  assertMenuTreePureKernelExtOff,
} from '../../src/core/extension-off-rules';
import {
  assertLoginLogRowValid,
  assertOperLogRowValid,
  type LoginLogDbRow,
  type OperLogDbRow,
  type StaticEnumOption,
} from '../../src/core/dict-config-audit-rules';
import { test } from '../../src/fixtures/test-fixtures';
import type { DbProbe } from '../../src/probes/db-probe';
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
  verifyI18nExtOffEndpointsRejected,
  verifyI18nExtOffPagesNotFound,
  verifyAiExtOffEndpointsRejected,
  verifyAiExtOffPagesNotFound,
  verifyWorkflowExtOffEndpointsRejected,
} from '../../src/pages/admin-actions';
import {
  verifyReadOnlyLoginLogThroughUi,
  verifyReadOnlyOperLogThroughUi,
} from '../../src/pages/audit-readonly-actions';
import {
  createBusinessConfigThroughUi,
  updateConfigValueThroughUi,
} from '../../src/pages/dict-config-audit-actions';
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
import {
  verifyPortalExtOffEndpointsRejected,
  verifyPortalExtOffPagesNotFound,
} from '../../src/pages/ext-portal-actions';
import {
  collectAuditOperatorMenuIds,
  initSuperAdminOrgContext,
} from '../../src/pages/org-ui-shared';
import { collectRoutePaths } from '../../src/pages/tenant-actions';

/**
 * 工单 #111 Cloud 微服务三壳双态等效、Same-Token 零信任与 Dubbo 跨壳异步审计闭环（`@cloud @cloud-base`）：
 * 验证双管理端经网关 `/admin/**` 路由、`X-Trace-Id`/CORS 去重、`ADR-0007` 脱敏与单体契约等效，
 * 绕过网关直击 `cloud-auth` (`28101`) 与 `cloud-system` (`28102`) 缺 `SA-SAME-TOKEN` 返 `403`，
 * 登录（`sys_login_log`）与个人中心资料修改（`PUT /admin/auth/profile` 经 Dubbo 跨壳异步落库 `sys_oper_log`）及参数审计与网关 `100002`。
 *
 * @author Ateng
 * @since 2026-12-01
 */

interface OperLogIdRow extends OperLogDbRow {
  id: string;
}

async function pollDbRow<T extends Record<string, unknown>>(
  db: DbProbe,
  sql: string,
  params: readonly unknown[],
  description: string,
): Promise<T> {
  let matched: T | null = null;
  await expect
    .poll(
      async () => {
        const row = await db.queryOne<T>(sql, params);
        if (row) {
          matched = row;
        }
        return row;
      },
      { timeout: 15_000, intervals: [250, 500, 1000], message: description },
    )
    .not.toBeNull();
  return matched!;
}

test.describe('Cloud 微服务网关双态等效、Same-Token 零信任与 Dubbo 跨壳审计闭环 @cloud @cloud-base', () => {
  test('网关路由契约等效、绕过网关 403 拦截、Dubbo 跨壳异步审计与网关 100002 防护', async ({
    browser,
    page,
    e2eConfig,
    targetVariant,
    invariants,
    api,
    db,
    registerCleanup,
  }) => {
    test.setTimeout(540_000);
    const directCtx = await playwrightRequest.newContext();
    registerCleanup(async () => directCtx.dispose());
    await assertCloudInternalShellsReady(
      directCtx,
      e2eConfig.cloudAuthUrl,
      e2eConfig.cloudSystemUrl,
    );

    // 验证未登录匿名访问受保护接口在网关层即返回 401，且匿名 /admin/auth/login-config 经网关仅返回纯内核最小能力白名单
    const anonGwApi = new SolidApiClient(directCtx, e2eConfig.apiBaseUrl);
    await anonGwApi.callExpectBizError('GET', '/admin/auth/info', [401]);
    await anonGwApi.callExpectBizError('GET', '/admin/system/user/page', [401]);
    const [gwLoginConfig, gwCaptcha] = await Promise.all([
      callThroughGatewayAndVerifyHeaders<LoginConfigResponse>(
        anonGwApi,
        'GET',
        '/admin/auth/login-config',
        { headers: { Origin: e2eConfig.adminWebUrl } },
        e2eConfig.adminWebUrl,
      ),
      anonGwApi.getAuthCaptcha(),
    ]);
    assertLoginConfigExtOff(gwLoginConfig, { captchaProbe: gwCaptcha });

    // 1. 双管理端经网关 UI 登录超管，验证 /admin/** 业务契约、CORS 去重及 X-Trace-Id 与单体等效
    const { suffix, adminApi, rbacApi } = await initSuperAdminOrgContext(
      page,
      e2eConfig,
      targetVariant,
      api,
    );
    registerCleanup(async () => {
      try {
        await adminApi.logout();
      } catch (err) {
        console.warn('[e2e cleanup] Cloud 超管会话登出忽略:', err instanceof Error ? err.message : err);
      }
    });

    const adminLoginAgain = await anonGwApi.login({
      username: e2eConfig.adminUsername,
      password: e2eConfig.adminPassword,
      tenantCode: '000000',
    });
    const probeAdminApi = anonGwApi.withAuth(adminLoginAgain.tokenValue, '0');
    registerCleanup(async () => {
      try {
        await probeAdminApi.logout();
      } catch {
        // 清理阶段容错忽略
      }
    });

    const deptName = `e2e_cl_dept_${suffix}`;
    const roleName = `e2e_cl_role_${suffix}`;
    const username = `e2e_cl_${suffix}`;
    const opPassword = `Cloud#${Date.now().toString(36).slice(-5)}Az`;
    const initialNickname = `Cloud测试_${suffix}`;
    const updatedNickname = `Cloud已更_${suffix}`;
    const variantDigit = targetVariant === 'admin-web-vben' ? '2' : '1';
    const phone = `138${Date.now().toString().slice(-6)}${variantDigit}1`;
    const updatedPhone = `139${Date.now().toString().slice(-6)}${variantDigit}9`;
    const email = `e2e_cl_${suffix}@example.com`.toLowerCase();
    const updatedEmail = `e2e_cl_new_${suffix}@example.com`.toLowerCase();
    const dictName = `e2e_cl_字典_${suffix}`;
    const dictType = `e2e_cl_dict_${suffix}`;

    const adminDictApi = new DictConfigAuditApiClient(adminApi);
    const auditMenuIds = collectAuditOperatorMenuIds(await rbacApi.getRoleGrantableMenuTree());
    const deptId = await adminApi.createTestDept({ parentId: '100', deptName });
    registerCleanup(async () => adminApi.deleteDept(deptId));

    const roleId = await adminApi.createTestRole({
      roleName,
      roleKey: roleName,
      menuIds: [...new Set(['1000', '1100', '1101', '1200', '1201', '1400', '1401', '2000', '2100', '2101', ...auditMenuIds])],
    });
    registerCleanup(async () => adminApi.deleteRoles([roleId]));

    const userId = await adminApi.createTestUser({
      username,
      nickname: initialNickname,
      password: opPassword,
      deptId,
      roleIds: [roleId],
      phone,
      email,
    });
    registerCleanup(async () => adminApi.deleteUsers([userId], [username]));

    const dictTypeId = await adminApi.createTestDictType({ dictName, dictType });
    registerCleanup(async () => adminApi.deleteDictTypes([dictTypeId]));
    const dictDataId = await adminApi.createDictData({
      dictType,
      dictLabel: '正常项',
      dictValue: '0',
      isDefault: 1,
    });
    registerCleanup(async () => adminApi.deleteDictData([dictDataId]));

    // 显式携带白名单 Origin 核验网关 DedupeResponseHeader 单值 CORS 头与 X-Trace-Id 透传
    const authInfo = await callThroughGatewayAndVerifyHeaders<AdminProfileResponse>(
      probeAdminApi,
      'GET',
      '/admin/auth/info',
      { headers: { Origin: e2eConfig.adminWebUrl } },
      e2eConfig.adminWebUrl,
    );
    const routeMenus = await callThroughGatewayAndVerifyHeaders<RouteMenuResponse[]>(
      probeAdminApi,
      'GET',
      '/admin/auth/routes',
    );
    const commonStatusEnums = await callThroughGatewayAndVerifyHeaders<StaticEnumOption[]>(
      probeAdminApi,
      'GET',
      '/admin/system/enums/commonStatus',
    );
    const userPage = await callThroughGatewayAndVerifyHeaders<PageResult<UserPageItem>>(
      probeAdminApi,
      'GET',
      '/admin/system/user/page',
      { params: { username, current: 1, size: 10 } },
    );
    const pageItem = (userPage.records ?? []).find((item) => item.username === username);
    expect(pageItem, `网关分页应命中测试用户 ${username}`).toBeDefined();

    const userDetail = await callThroughGatewayAndVerifyHeaders<UserDetailResponse>(
      probeAdminApi,
      'GET',
      `/admin/system/user/${userId}`,
    );
    expect(userDetail.phone).toBe(phone);
    expect(userDetail.email).toBe(email);

    assertGatewayContractParity({
      username: authInfo.username,
      tenantId: authInfo.tenantId,
      tenantEnabled: authInfo.tenantEnabled,
      routePaths: collectRoutePaths(routeMenus),
      enumValues: commonStatusEnums.map((item) => String(item.code)),
      expectedEnumValues: ['0', '1'],
      rawPhone: phone,
      maskedPhone: pageItem?.phone,
      rawEmail: email,
      maskedEmail: pageItem?.email,
    });
    assertAdminProfileExtOff(authInfo, `Cloud 网关 ${targetVariant} /admin/auth/info`);
    const [gwMenuTree, gwGrantableTree] = await Promise.all([
      rbacApi.getMenuTree(),
      rbacApi.getRoleGrantableMenuTree(),
    ]);
    assertMenuTreePureKernelExtOff(routeMenus, `Cloud 网关 ${targetVariant} /admin/auth/routes`);
    assertMenuTreePureKernelExtOff(gwMenuTree, `Cloud 网关 ${targetVariant} /admin/system/menu/tree`);
    assertMenuTreePureKernelExtOff(
      gwGrantableTree,
      `Cloud 网关 ${targetVariant} /admin/system/role/menu-tree`,
    );
    await expect(page.getByTestId('openapi-header-trigger')).toHaveCount(0);
    await expect(page.getByTestId('task-center-header-trigger')).toHaveCount(0);
    await expect(page.getByTestId('i18n-locale-switcher')).toHaveCount(0);
    for (const gwDocOffPath of ['/swagger-ui/index.html', '/v3/api-docs']) {
      const gwDocOffRaw = await probeAdminApi.fetchRaw('GET', gwDocOffPath);
      const gwDocOffBody = (await gwDocOffRaw.json().catch(() => ({}))) as { code?: number };
      assertOpenApiEndpointNotFound(
        { status: gwDocOffRaw.status(), code: gwDocOffBody.code },
        `Cloud 网关 ${gwDocOffPath}`,
      );
    }

    const anonOtpCtx = await playwrightRequest.newContext();
    registerCleanup(async () => anonOtpCtx.dispose());
    await verifyOtpExtOffEndpointsRejected(
      new SolidApiClient(anonOtpCtx, e2eConfig.apiBaseUrl),
      probeAdminApi,
      `Cloud 网关 ${targetVariant}`,
      { checkGatewayNonWhitelist: true },
    );
    await verifyJobLocalExtOffEndpointsRejected(
      new SolidApiClient(anonOtpCtx, e2eConfig.apiBaseUrl),
      probeAdminApi,
      `Cloud 网关 ${targetVariant}`,
      { checkGatewayAnonymous: true },
    );
    await verifySocialExtOffEndpointsRejected(
      new SolidApiClient(anonOtpCtx, e2eConfig.apiBaseUrl),
      probeAdminApi,
      `Cloud 网关 ${targetVariant}`,
      { checkGatewayAnonymous: true },
    );
    await verifyMfaExtOffEndpointsRejected(
      new SolidApiClient(anonOtpCtx, e2eConfig.apiBaseUrl),
      probeAdminApi,
      `Cloud 网关 ${targetVariant}`,
      { checkGatewayAnonymous: true },
    );
    await verifyOpenPlatformExtOffEndpointsRejected(
      new SolidApiClient(anonOtpCtx, e2eConfig.apiBaseUrl),
      probeAdminApi,
      `Cloud 网关 ${targetVariant}`,
      { checkGatewayAnonymous: true },
    );
    await verifyScreenExtOffEndpointsRejected(
      new SolidApiClient(anonOtpCtx, e2eConfig.apiBaseUrl),
      probeAdminApi,
      `Cloud 网关 ${targetVariant}`,
      { checkGatewayAnonymous: true },
    );
    await verifyMessageExtOffEndpointsRejected(
      new SolidApiClient(anonOtpCtx, e2eConfig.apiBaseUrl),
      probeAdminApi,
      `Cloud 网关 ${targetVariant}`,
      { checkGatewayAnonymous: true },
    );
    await verifyTaskCenterExtOffEndpointsRejected(
      new SolidApiClient(anonOtpCtx, e2eConfig.apiBaseUrl),
      probeAdminApi,
      `Cloud 网关 ${targetVariant}`,
      { checkGatewayAnonymous: true },
    );
    await verifyAuditDiffExtOffEndpointsRejected(
      new SolidApiClient(anonOtpCtx, e2eConfig.apiBaseUrl),
      probeAdminApi,
      `Cloud 网关 ${targetVariant}`,
      { checkGatewayAnonymous: true },
    );

    await verifySsoServerExtOffEndpointsRejected(
      new SolidApiClient(anonOtpCtx, e2eConfig.apiBaseUrl),
      probeAdminApi,
      `Cloud 网关 ${targetVariant}`,
      { checkGatewayAnonymous: true },
    );

    await verifyWorkflowExtOffEndpointsRejected(
      new SolidApiClient(anonOtpCtx, e2eConfig.apiBaseUrl),
      probeAdminApi,
      `Cloud 网关 ${targetVariant}`,
      { checkGatewayAnonymous: true },
    );

    await verifyPayExtOffEndpointsRejected(
      new SolidApiClient(anonOtpCtx, e2eConfig.apiBaseUrl),
      probeAdminApi,
      `Cloud 网关 ${targetVariant}`,
      { checkGatewayAnonymous: true },
    );

    await verifyDocumentExtOffEndpointsRejected(
      new SolidApiClient(anonOtpCtx, e2eConfig.apiBaseUrl),
      probeAdminApi,
      `Cloud 网关 ${targetVariant}`,
      { checkGatewayAnonymous: true },
    );

    await verifyI18nExtOffEndpointsRejected(
      new SolidApiClient(anonOtpCtx, e2eConfig.apiBaseUrl),
      probeAdminApi,
      `Cloud 网关 ${targetVariant}`,
      { checkGatewayAnonymous: true },
    );

    await verifyAiExtOffEndpointsRejected(
      new SolidApiClient(anonOtpCtx, e2eConfig.apiBaseUrl),
      probeAdminApi,
      `Cloud 网关 ${targetVariant}`,
      { checkGatewayAnonymous: true },
    );

    await verifyMemberExtOffEndpointsRejected(
      new SolidApiClient(anonOtpCtx, e2eConfig.apiBaseUrl),
      probeAdminApi,
      `Cloud 网关 ${targetVariant}`,
      { checkGatewayAnonymous: true },
    );

    await verifyMallExtOffEndpointsRejected(
      new SolidApiClient(anonOtpCtx, e2eConfig.apiBaseUrl),
      probeAdminApi,
      `Cloud 网关 ${targetVariant}`,
      { checkGatewayAnonymous: true },
    );

    const gwAnonPhase5Api = new SolidApiClient(anonOtpCtx, e2eConfig.apiBaseUrl);
    const gwFileShareOffRaw = await gwAnonPhase5Api.fetchRaw(
      'GET',
      '/public/ext/file/share/dummy1234567',
    );
    const gwFileShareOffBody = (await gwFileShareOffRaw.json().catch(() => ({}))) as {
      code?: number;
    };
    const gwFileShareOffRejected =
      gwFileShareOffRaw.status() === 404 ||
      gwFileShareOffBody.code === 404 ||
      gwFileShareOffRaw.status() === 401 ||
      gwFileShareOffBody.code === 401 ||
      gwFileShareOffRaw.status() === 403 ||
      gwFileShareOffBody.code === 403;
    expect(
      gwFileShareOffRaw.status() !== 204 && gwFileShareOffRejected,
      `Cloud 网关 ${targetVariant} ext=off 匿名访问 /public/ext/file/share/dummy1234567 应被拒止，实际 HTTP=${gwFileShareOffRaw.status()} code=${String(gwFileShareOffBody.code)}`,
    ).toBe(true);

    const gwNoticeSyncAnonRaw = await gwAnonPhase5Api.fetchRaw('GET', '/admin/ext/notice/inbox/sync');
    const gwNoticeSyncAnonBody = (await gwNoticeSyncAnonRaw.json().catch(() => ({}))) as {
      code?: number;
    };
    expect(
      gwNoticeSyncAnonRaw.status() === 401 || gwNoticeSyncAnonBody.code === 401,
      `Cloud 网关 ${targetVariant} 匿名访问 /admin/ext/notice/inbox/sync 应直返 401，实际 HTTP=${gwNoticeSyncAnonRaw.status()} code=${String(gwNoticeSyncAnonBody.code)}`,
    ).toBe(true);
    const gwNoticeSyncAuthRaw = await probeAdminApi.fetchRaw('GET', '/admin/ext/notice/inbox/sync');
    const gwNoticeSyncAuthBody = (await gwNoticeSyncAuthRaw.json().catch(() => ({}))) as {
      code?: number;
    };
    expect(
      gwNoticeSyncAuthRaw.status() === 404 || gwNoticeSyncAuthBody.code === 404,
      `Cloud 网关 ${targetVariant} ext=off 认证访问 /admin/ext/notice/inbox/sync 应返回 404，实际 HTTP=${gwNoticeSyncAuthRaw.status()} code=${String(gwNoticeSyncAuthBody.code)}`,
    ).toBe(true);

    await verifyDesktopExtOffEndpointsRejected(
      gwAnonPhase5Api,
      probeAdminApi,
      `Cloud 网关 ${targetVariant}`,
      { checkGatewayAnonymous: true },
    );

    await verifyWorkspaceExtOffEndpointsRejected(
      gwAnonPhase5Api,
      probeAdminApi,
      `Cloud 网关 ${targetVariant}`,
      { checkGatewayAnonymous: true },
    );

    await verifyPortalExtOffEndpointsRejected(
      gwAnonPhase5Api,
      probeAdminApi,
      `Cloud 网关 ${targetVariant}`,
      { checkGatewayAnonymous: true },
    );

    await verifyCoreSystemPagesThroughUi(page, {
      deptName,
      roleName,
      username,
      dictName,
      maskedPhonePrefix: phone.slice(0, 3),
      maskedPhoneSuffix: phone.slice(-4),
    });

    await verifyI18nExtOffPagesNotFound(page);

    await verifyAiExtOffPagesNotFound(page);

    await verifyMemberExtOffPagesNotFound(page);

    await verifyMallExtOffPagesNotFound(page);

    await verifyDesktopExtOffPagesNotFound(page);

    await verifyPortalExtOffPagesNotFound(page);

    // 2. 绕过网关直击 cloud-auth (28101) 与 cloud-system (28102)，校验缺 SA-SAME-TOKEN 返 403 零信任拦截
    await verifyDirectShellSameTokenZeroTrust(directCtx, {
      cloudAuthUrl: e2eConfig.cloudAuthUrl,
      cloudSystemUrl: e2eConfig.cloudSystemUrl,
      adminToken: adminLoginAgain.tokenValue,
    });

    // 3. 校验网关超管非法切换不存在租户返回 100002 且绝不注销平台 "0" 会话
    await probeAdminApi.withTenant('999999999').callExpectBizError('GET', '/admin/auth/info', [100002]);
    await probeAdminApi
      .withTenant('999999999')
      .callExpectBizError('GET', '/admin/system/user/page', [100002]);
    expect((await probeAdminApi.getAuthInfo()).tenantId).toBe('0');

    // 4. 验证登录审计 (cloud-auth ➔ Dubbo) 与跨壳操作审计 (PUT /admin/auth/profile ➔ Dubbo ➔ sys_oper_log)
    await anonGwApi.callExpectBizError('POST', '/admin/auth/login', [101002], {
      data: { username, password: 'WrongCloudPwd@1', tenantCode: '000000' },
    });

    const opContext = await browser.newContext({
      baseURL: targetVariant === 'admin-web-vben' ? e2eConfig.vbenWebUrl : e2eConfig.adminWebUrl,
      viewport: { width: 1440, height: 900 },
    });
    const opPage = await opContext.newPage();
    const detachOpInvariants = invariants.attachToPage(opPage);
    registerCleanup(async () => {
      detachOpInvariants();
      await opContext.close();
    });

    const opLogin = await loginThroughUi(opPage, targetVariant, {
      username,
      password: opPassword,
      tenantCode: '000000',
    });
    const opSessionApi = api.withAuth(opLogin.tokenValue, opLogin.tenantId || '0');
    registerCleanup(async () => {
      try {
        await opSessionApi.logout();
      } catch {
        // 清理阶段容错忽略
      }
    });

    const successLoginRow = await pollDbRow<LoginLogDbRow>(
      db,
      'SELECT username, browser, os, status, msg FROM sys_login_log WHERE username = ? AND status = 0 ORDER BY login_time DESC LIMIT 1',
      [username],
      `等待 Dubbo 跨壳登录成功审计落库 (${username})`,
    );
    assertLoginLogRowValid(successLoginRow, username, 0);

    const failedLoginRow = await pollDbRow<LoginLogDbRow>(
      db,
      'SELECT username, browser, os, status, msg FROM sys_login_log WHERE username = ? AND status = 1 ORDER BY login_time DESC LIMIT 1',
      [username],
      `等待 Dubbo 跨壳失败登录审计落库 (${username})`,
    );
    expect(failedLoginRow.status).toBe(1);

    // 通过个人中心保存触发 cloud-auth @OperateLog ➔ SolidOperateLogStorageProvider ➔ Dubbo ➔ cloud-system 落库
    await verifyAndUpdateProfileThroughUi(
      opPage,
      targetVariant,
      { nickname: initialNickname, phone, email },
      { nickname: updatedNickname, phone: updatedPhone, email: updatedEmail },
    );
    await expect(opPage.getByRole('tab', { name: '多因素认证' })).toHaveCount(0);

    const crossShellOperRow = await pollDbRow<OperLogIdRow>(
      db,
      "SELECT id, user_name, browser, os, request_params, response_result, error_msg, status FROM sys_oper_log WHERE user_name = ? AND module = '个人中心' AND description = '更新个人基本资料' AND operate_type = 2 ORDER BY operate_time DESC, id DESC LIMIT 1",
      [username],
      `等待 cloud-auth 操作审计经 Dubbo 跨壳落库 sys_oper_log (${username})`,
    );
    assertOperLogRowValid(crossShellOperRow, {
      expectedUsername: username,
      forbiddenPlaintexts: [updatedPhone, updatedEmail],
      requireExcludedMarker: true,
      expectedStatus: 0,
    });
    const crossShellOperPage = await adminDictApi.getOperLogPage({
      userName: username,
      module: '个人中心',
    });
    expect((crossShellOperPage.records ?? []).some((item) => item.id === crossShellOperRow.id)).toBe(
      true,
    );

    // 补测系统参数变更操作审计，并在双端只读审计界面核验真实渲染与 [EXCLUDED] 脱敏
    const cfgKey = `e2e_cl_cfg_${suffix}`;
    const secretCreate = `SecretCloudCreate_${suffix}`;
    const secretUpdate = `SecretCloudUpdate_${suffix}`;
    const cfgId = await createBusinessConfigThroughUi(opPage, targetVariant, {
      configName: `e2e_Cloud审计参数_${suffix}`,
      configKey: cfgKey,
      configValue: secretCreate,
    });
    registerCleanup(async () => adminDictApi.deleteConfigs([cfgId], [cfgKey]));
    await updateConfigValueThroughUi(opPage, cfgId, secretUpdate);

    const sysOperRow = await pollDbRow<OperLogIdRow>(
      db,
      "SELECT id, user_name, browser, os, request_params, response_result, error_msg, status FROM sys_oper_log WHERE user_name = ? AND module = '系统参数' AND operate_type = 2 ORDER BY operate_time DESC, id DESC LIMIT 1",
      [username],
      `等待 Cloud 系统参数操作审计落库 (${username})`,
    );
    assertOperLogRowValid(sysOperRow, {
      expectedUsername: username,
      forbiddenPlaintexts: [secretCreate, secretUpdate],
      requireExcludedMarker: true,
      expectedStatus: 0,
    });

    await verifyReadOnlyOperLogThroughUi(opPage, targetVariant, {
      operatorUsername: username,
      forbiddenPlaintext: secretUpdate,
      expectedOperateLabel: '修改',
      expectedBrowser: sysOperRow.browser!.trim(),
      expectedOs: sysOperRow.os!.trim(),
    });
    await verifyReadOnlyLoginLogThroughUi(opPage, targetVariant, {
      operatorUsername: username,
      expectedBrowser: successLoginRow.browser!.trim(),
      expectedOs: successLoginRow.os!.trim(),
      expectFailedStatusTag: true,
    });
  });
});
