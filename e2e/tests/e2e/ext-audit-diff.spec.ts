import { request as playwrightRequest } from '@playwright/test';
import {
  SolidApiClient,
  type AdminProfileResponse,
  type RouteMenuResponse,
} from '../../src/clients/api-client';
import { assertCloudInternalShellsReady } from '../../src/clients/cloud-probe-client';
import { DictConfigAuditApiClient } from '../../src/clients/dict-config-audit-api-client';
import { ExtAuditDiffApiClient } from '../../src/clients/ext-audit-diff-api-client';
import { RbacApiClient, type MenuTreeNode } from '../../src/clients/rbac-api-client';
import { TenantGovernanceApi } from '../../src/clients/tenant-api-client';
import { assertSameTokenRejected } from '../../src/core/cloud-parity-rules';
import {
  AUDIT_DIFF_BIZ_TYPES,
  AUDIT_DIFF_EXTENSION_ID,
  AUDIT_DIFF_MENU_IDS,
  EXT_AUDIT_DIFF_ERROR_CODES,
  assertDbRowZeroSecretLeak,
  assertObservationProfileTenantZeroIsolation,
  assertPasswordResetEncryptedSentinel,
  assertRoleMenuDiffZeroDormantLeak,
  assertSensitiveConfigProtectedSentinel,
  assertSummaryVoLightPayload,
  assertUserUpdateDiffMaskedAndChips,
  type ExtAuditDiffDbRow,
} from '../../src/core/ext-audit-diff-rules';
import { expect, test } from '../../src/fixtures/test-fixtures';
import {
  loginForAuditDiffThroughUi,
  verifyAuditDiffFilterAndDetailThroughUi,
  verifyOperLogDrawerZeroAuditDiffRequests,
  verifyOperLogSlotAndBidirectionalTraceJumpThroughUi,
} from '../../src/pages/ext-audit-diff-actions';
import { requireMenuNode } from '../../src/pages/org-ui-shared';
import { preflightTenantMode } from '../../src/pages/tenant-actions';
import type { DbProbe } from '../../src/probes/db-probe';

/**
 * 工单 `#253` `ext-audit-diff` 字段级数据变更审计全栈双端双态 E2E 黑盒闭环验收（`@ext-audit-diff`）：
 * 串联 Cloud `SA-SAME-TOKEN` 零信任与 4 只读端点、写方法 405 拦截、`60000~60001` 套餐门控（含停用态零请求与留痕正交）、
 * 用户更新 PII 掩码 + 角色/岗位芯片、重置密码 `***[ENCRYPTED_CHANGED]`、角色修改零泄漏休眠扩展菜单与重名上下文译文、
 * 敏感系统参数 `***[PROTECTED]`、个人中心跨壳修改追踪号穿透与超管观察态强归属租户 `0`、事务回滚零幻影 DB 探针，
 * 以及双管理端（自研 & VBen）`'oper-log-detail'` 插槽与 `/ext/audit-diff` ⇄ `/system/oper-log` 双向 TraceId 闭环。
 *
 * @author Ateng
 * @since 2026-12-15
 */

interface PersonalProfilePayload {
  nickname: string;
  phone?: string | null;
  email?: string | null;
  gender?: string | null;
}

function collectPackageMenuIds(
  nodes: Array<RouteMenuResponse | MenuTreeNode>,
  options: { includeAuditDiff: boolean },
): string[] {
  const excluded = options.includeAuditDiff
    ? new Set<string>()
    : new Set<string>(AUDIT_DIFF_MENU_IDS.ALL);
  const collected = new Set<string>();
  const walk = (list: Array<RouteMenuResponse | MenuTreeNode>): void => {
    for (const node of list) {
      if (node.platformOnly === true) {
        continue;
      }
      const id = String(node.id);
      if (!excluded.has(id)) {
        collected.add(id);
      }
      if (Array.isArray(node.children) && node.children.length > 0) {
        walk(node.children);
      }
    }
  };
  walk(nodes);
  if (options.includeAuditDiff) {
    for (const id of AUDIT_DIFF_MENU_IDS.ALL) {
      collected.add(id);
    }
  }
  return Array.from(collected);
}

async function pollAuditDiffRowsByTrace(
  db: DbProbe,
  traceId: string,
  minCount = 1,
  timeoutMs = 20_000,
): Promise<ExtAuditDiffDbRow[]> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() <= deadline) {
    const rows = await db.queryAll<ExtAuditDiffDbRow>(
      'SELECT id, tenant_id, trace_id, biz_type, biz_name, biz_id, biz_label, operate_type, operator_user_id, operator_user_name, original_user_id, run_as, changed_count, total_changed_count, truncated, change_summary, diff_items_json, extra_json, occurred_at FROM ext_audit_diff WHERE trace_id = ? ORDER BY occurred_at ASC, id ASC',
      [traceId],
    );
    if (rows.length >= minCount) {
      return rows;
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`轮询 ext_audit_diff 记录超时: traceId=${traceId}, minCount=${minCount}`);
}

test.describe('ext-audit-diff 字段级数据变更审计全栈黑盒闭环 @ext-audit-diff', () => {
  test('套餐门控正交、三道敏感防线、跨租户隔离、观察态租户0、回滚零幻影及双向Trace跳转闭环', async ({
    page,
    e2eConfig,
    targetVariant,
    db,
    registerCleanup,
  }) => {
    test.setTimeout(e2eConfig.serverMode === 'cloud' ? 540_000 : 360_000);

    if (!e2eConfig.adminPassword) {
      throw new Error('未解析到超级管理员密码，请配置 E2E_ADMIN_PASSWORD 或本地 super-admin-password');
    }

    const reqCtx = await playwrightRequest.newContext();
    registerCleanup(async () => reqCtx.dispose());
    const baseApi = new SolidApiClient(reqCtx, e2eConfig.apiBaseUrl);

    await preflightTenantMode(baseApi, true);

    if (e2eConfig.serverMode === 'cloud') {
      await assertCloudInternalShellsReady(
        reqCtx,
        e2eConfig.cloudAuthUrl,
        e2eConfig.cloudSystemUrl,
      );
    }

    // 1. 平台超管登录核验 audit-diff 激活状态、10 项内置 bizType、严格只读写拒止与 Cloud SA-SAME-TOKEN 零信任
    const superLogin = await baseApi.login({
      username: e2eConfig.adminUsername,
      password: e2eConfig.adminPassword,
      tenantCode: '000000',
    });
    const superAdminApi = baseApi.withAuth(superLogin.tokenValue, '0');
    registerCleanup(async () => {
      await superAdminApi.logout().catch(() => {});
    });

    const superProfile = await superAdminApi.getAuthInfo();
    expect(
      superProfile.enabledExtensions,
      '启用 ext-audit-diff 后 enabledExtensions 应包含 audit-diff',
    ).toContain(AUDIT_DIFF_EXTENSION_ID);

    if (e2eConfig.serverMode === 'cloud') {
      for (const directEndpoint of [
        '/admin/ext/audit-diff/page',
        '/admin/ext/audit-diff/biz-types',
        '/admin/ext/audit-diff/by-trace?traceId=e2e-direct-probe',
      ]) {
        const directResp = await reqCtx.fetch(
          `${e2eConfig.cloudSystemUrl.replace(/\/+$/, '')}${directEndpoint}`,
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
          `Cloud 绕过网关直击 ${directEndpoint}`,
        );
      }
    }

    const superAuditApi = new ExtAuditDiffApiClient(superAdminApi);
    const bizTypes = await superAuditApi.listBizTypes();
    for (const expectedType of AUDIT_DIFF_BIZ_TYPES.ALL) {
      expect(
        bizTypes.some((item) => item.bizType === expectedType),
        `biz-types 清单应包含内置类型 ${expectedType}`,
      ).toBe(true);
    }

    await superAuditApi.expectWriteMethodRejected('POST');
    await superAuditApi.expectWriteMethodRejected('PUT');
    await superAuditApi.expectWriteMethodRejected('DELETE', '999999999999');
    await superAuditApi.listByTraceExpectError('', [
      EXT_AUDIT_DIFF_ERROR_CODES.AUDIT_DIFF_TRACE_ID_INVALID,
    ]);
    await superAuditApi.listByTraceExpectError('bad$trace', [
      EXT_AUDIT_DIFF_ERROR_CODES.AUDIT_DIFF_TRACE_ID_INVALID,
    ]);
    await superAuditApi.pageExpectError(
      {
        beginTime: '2026-12-16 00:00:00',
        endTime: '2026-12-15 00:00:00',
      },
      [EXT_AUDIT_DIFF_ERROR_CODES.AUDIT_DIFF_TIME_RANGE_INVALID],
    );
    await superAuditApi.getDetailExpectError('9999999999999999', [
      EXT_AUDIT_DIFF_ERROR_CODES.AUDIT_DIFF_NOT_FOUND,
    ]);

    const superRbacApi = new RbacApiClient(superAdminApi);
    const superMenuTree = await superRbacApi.getRoleGrantableMenuTree();
    const pkgMenusWithoutAuditDiff = collectPackageMenuIds(superMenuTree, {
      includeAuditDiff: false,
    });
    const pkgMenusWithAuditDiff = collectPackageMenuIds(superMenuTree, {
      includeAuditDiff: true,
    });

    const suffix = `${targetVariant === 'admin-web-vben' ? 'vb' : 'aw'}_${Date.now().toString(36)}`;
    const compactSuffix = suffix.replaceAll(/[^A-Za-z0-9]/g, '');
    const tenantGovApi = new TenantGovernanceApi(superAdminApi);

    // 2. 构建租户 A（先未授 60000~60001 验证界面零请求且写链路仍正交留痕）与对照组租户 B
    const pkgAName = `e2e_ad_pkg_a_${suffix}`;
    const pkgAId = await tenantGovApi.createTestPackage({
      packageName: pkgAName,
      menuIds: pkgMenusWithoutAuditDiff,
    });
    registerCleanup(async () => {
      await tenantGovApi.deletePackages([pkgAId]);
    });

    const pkgBId = await tenantGovApi.createTestPackage({
      packageName: `e2e_ad_pkg_b_${suffix}`,
      menuIds: pkgMenusWithAuditDiff,
    });
    registerCleanup(async () => {
      await tenantGovApi.deletePackages([pkgBId]);
    });

    const tenantACode = `e2e_ada_${suffix}`;
    const tenantAAdminUser = `e2e_adaa_${compactSuffix}`;
    const tenantAAdminPwd = `AdA#${Date.now().toString(36).slice(-5)}Az`;
    const tenantA = await tenantGovApi.createTestTenant({
      tenantCode: tenantACode,
      tenantName: `e2e_审计租户A_${suffix}`,
      packageId: pkgAId,
      accountCount: 100,
      adminUsername: tenantAAdminUser,
      adminPassword: tenantAAdminPwd,
    });
    registerCleanup(async () => {
      await tenantGovApi.deleteTestTenants([tenantA.tenantId], [tenantACode]);
    });

    const tenantBCode = `e2e_adb_${suffix}`;
    const tenantBAdminUser = `e2e_adba_${compactSuffix}`;
    const tenantBAdminPwd = `AdB#${Date.now().toString(36).slice(-5)}Bz`;
    const tenantB = await tenantGovApi.createTestTenant({
      tenantCode: tenantBCode,
      tenantName: `e2e_审计租户B_${suffix}`,
      packageId: pkgBId,
      accountCount: 50,
      adminUsername: tenantBAdminUser,
      adminPassword: tenantBAdminPwd,
    });
    registerCleanup(async () => {
      await tenantGovApi.deleteTestTenants([tenantB.tenantId], [tenantBCode]);
    });

    // 验证未授 60000~60001 套餐下：UI 无入口、操作日志抽屉零发 /admin/ext/audit-diff 请求、接口被 403 拒止
    await loginForAuditDiffThroughUi(
      page,
      targetVariant,
      {
        tenantCode: tenantACode,
        username: tenantAAdminUser,
        password: tenantAAdminPwd,
      },
      { expectEnabled: false },
    );
    const tenantAAdminOffLogin = await baseApi.login({
      username: tenantAAdminUser,
      password: tenantAAdminPwd,
      tenantCode: tenantACode,
    });
    const tenantAAdminOffApi = baseApi.withAuth(tenantAAdminOffLogin.tokenValue, tenantA.tenantId);
    const tenantAOffDeptTree = await new RbacApiClient(tenantAAdminOffApi).getDeptTree();
    const tenantAOffRootDeptId = tenantAOffDeptTree[0]?.id ?? '0';
    const pkgOffTraceId = `e2ead-pkgoff-${compactSuffix}`;
    const pkgOffDeptId = await tenantAAdminOffApi.call<string>('POST', '/admin/system/dept', {
      headers: { 'X-Trace-Id': pkgOffTraceId },
      data: { parentId: tenantAOffRootDeptId, deptName: `e2e_ad_pkgoff_dept_${suffix}`, sort: 80, status: 0 },
    });
    registerCleanup(async () => {
      await tenantAAdminOffApi.deleteDept(pkgOffDeptId).catch(() => {});
    });
    // 上述写操作会产生一条 sys_oper_log，正好在未授权套餐下进入操作日志抽屉验证零发请求
    await verifyOperLogDrawerZeroAuditDiffRequests(page, targetVariant, {
      operatorUsername: tenantAAdminUser,
    });
    await new ExtAuditDiffApiClient(tenantAAdminOffApi).pageExpectError({}, [403]);
    await tenantAAdminOffApi.logout().catch(() => {});

    // 验证正交留痕：即便租户 A 套餐未授权界面查看，写变更仍已完成审计留存
    const pkgOffRows = await pollAuditDiffRowsByTrace(db, pkgOffTraceId, 1);
    expect(String(pkgOffRows[0]!.tenant_id)).toBe(tenantA.tenantId);

    // 3. 升级租户 A 套餐授予 60000~60001 并同步授予 tenant_admin 角色，然后构造跨租户对照组 B 的审计记录验证 IDOR 121001 隔离
    await tenantGovApi.updateTestPackage({
      id: pkgAId,
      packageName: pkgAName,
      menuIds: pkgMenusWithAuditDiff,
    });
    const scopedSuperTenantAApi = superAdminApi.withTenant(tenantA.tenantId);
    const scopedSuperTenantARbac = new RbacApiClient(scopedSuperTenantAApi);
    const tenantARolePage = await scopedSuperTenantARbac.pageRoles({ roleKey: 'tenant_admin' });
    const tenantAAdminRole = tenantARolePage.records.find((r) => r.roleKey === 'tenant_admin');
    expect(tenantAAdminRole, `租户 ${tenantA.tenantId} 缺少 tenant_admin 角色`).toBeDefined();
    await scopedSuperTenantAApi.call<void>('PUT', '/admin/system/role', {
      data: {
        id: tenantAAdminRole!.id,
        roleName: tenantAAdminRole!.roleName,
        roleKey: tenantAAdminRole!.roleKey,
        sort: tenantAAdminRole!.sort ?? 1,
        status: tenantAAdminRole!.status ?? 0,
        menuCheckStrictly: true,
        menuIds: pkgMenusWithAuditDiff,
      },
    });

    const tenantBAdminLogin = await baseApi.login({
      username: tenantBAdminUser,
      password: tenantBAdminPwd,
      tenantCode: tenantBCode,
    });
    const tenantBAdminApi = baseApi.withAuth(tenantBAdminLogin.tokenValue, tenantB.tenantId);
    registerCleanup(async () => {
      await tenantBAdminApi.logout().catch(() => {});
    });
    const tenantBDeptTree = await new RbacApiClient(tenantBAdminApi).getDeptTree();
    const tenantBRootDeptId = tenantBDeptTree[0]?.id ?? '0';
    const tenantBTrace = `e2ead-tb-${compactSuffix}`;
    const tenantBDeptId = await tenantBAdminApi.call<string>('POST', '/admin/system/dept', {
      headers: { 'X-Trace-Id': tenantBTrace },
      data: { parentId: tenantBRootDeptId, deptName: `e2e_ad_b_dept_${suffix}`, sort: 90, status: 0 },
    });
    registerCleanup(async () => {
      await tenantBAdminApi.deleteDept(tenantBDeptId);
    });
    const tenantBRows = await pollAuditDiffRowsByTrace(db, tenantBTrace, 1);
    const tenantBDiffId = String(tenantBRows[0]!.id);

    const tenantAAdminLogin = await baseApi.login({
      username: tenantAAdminUser,
      password: tenantAAdminPwd,
      tenantCode: tenantACode,
    });
    const tenantAAdminApi = baseApi.withAuth(tenantAAdminLogin.tokenValue, tenantA.tenantId);
    registerCleanup(async () => {
      await tenantAAdminApi.logout().catch(() => {});
    });
    const tenantAAuditApi = new ExtAuditDiffApiClient(tenantAAdminApi);
    await tenantAAuditApi.getDetailExpectError(tenantBDiffId, [
      EXT_AUDIT_DIFF_ERROR_CODES.AUDIT_DIFF_NOT_FOUND,
    ]);

    // 4. 在租户 A 内准备测试部门、岗位、角色与用户，并验证全部 8 大治理与安全防线
    const tenantARbacApi = new RbacApiClient(tenantAAdminApi);
    const tenantADictCfgApi = new DictConfigAuditApiClient(tenantAAdminApi);
    const [tenantADeptTree, tenantAMenuTree] = await Promise.all([
      tenantARbacApi.getDeptTree(),
      tenantARbacApi.getRoleGrantableMenuTree(),
    ]);
    const rootDeptId = tenantADeptTree[0]?.id;
    expect(rootDeptId, '租户 A 应存在根部门').toBeTruthy();

    const deptId = await tenantAAdminApi.createTestDept({
      parentId: rootDeptId!,
      deptName: `e2e_ad_dept_${suffix}`,
      sort: 30,
    });
    registerCleanup(async () => {
      await tenantAAdminApi.deleteDept(deptId);
    });

    const post1Id = await tenantARbacApi.createPost({
      postCode: `e2e_adp1_${compactSuffix}`,
      postName: `e2e_审计主岗_${suffix}`,
    });
    const post2Id = await tenantARbacApi.createPost({
      postCode: `e2e_adp2_${compactSuffix}`,
      postName: `e2e_审计副岗_${suffix}`,
    });
    registerCleanup(async () => {
      await tenantARbacApi.deletePosts([post1Id, post2Id]);
    });

    const sysDir = requireMenuNode(tenantAMenuTree, '组织权限');
    const userMenu = requireMenuNode(tenantAMenuTree, '用户管理');
    const userQueryMenu = requireMenuNode(tenantAMenuTree, '用户查询');
    const roleMenu = requireMenuNode(tenantAMenuTree, '角色管理');
    const roleQueryMenu = requireMenuNode(tenantAMenuTree, '角色查询');
    const auditDir = requireMenuNode(tenantAMenuTree, '审计安全');
    const operLogMenu = requireMenuNode(tenantAMenuTree, '操作日志');
    const operLogQueryMenu = requireMenuNode(tenantAMenuTree, '操作日志查询');

    const auditorMenuIds = [
      sysDir.id,
      userMenu.id,
      userQueryMenu.id,
      auditDir.id,
      operLogMenu.id,
      operLogQueryMenu.id,
      AUDIT_DIFF_MENU_IDS.ROOT,
      AUDIT_DIFF_MENU_IDS.LIST,
    ];
    const role1Name = `e2e_ad_role1_${suffix}`;
    const role2Name = `e2e_ad_role2_${suffix}`;
    const role1Id = await tenantAAdminApi.createTestRole({
      roleName: role1Name,
      roleKey: `e2e_adr1_${compactSuffix}`,
      menuIds: auditorMenuIds,
    });
    const role2Id = await tenantAAdminApi.createTestRole({
      roleName: role2Name,
      roleKey: `e2e_adr2_${compactSuffix}`,
      menuIds: [sysDir.id, userMenu.id, userQueryMenu.id],
    });
    registerCleanup(async () => {
      await tenantAAdminApi.deleteRoles([role1Id, role2Id]);
    });

    const initialPhone = `138${Date.now().toString().slice(-6)}01`;
    const initialEmail = `e2e_ad1_${compactSuffix}@example.com`.toLowerCase();
    const updatedPhone = `139${Date.now().toString().slice(-6)}09`;
    const updatedEmail = `e2e_ad2_${compactSuffix}@example.com`.toLowerCase();
    const initialPwd = `AdU1#${Date.now().toString(36).slice(-4)}Aa`;
    const resetPwd = `AdU2#${Date.now().toString(36).slice(-4)}Bb`;

    const targetUsername = `e2e_adu_${compactSuffix}`;
    const targetUserId = await tenantAAdminApi.createTestUser({
      username: targetUsername,
      nickname: `e2e_被审计用户_${suffix}`,
      password: initialPwd,
      deptId,
      roleIds: [role1Id],
      phone: initialPhone,
      email: initialEmail,
    });
    registerCleanup(async () => {
      await tenantAAdminApi.deleteUsers([targetUserId], [targetUsername]);
    });

    // 4.1 场景 A：用户更新（phone/email MASKED + roleIds/postIds 双侧芯片）
    const userUpdateTraceId = `e2ead-usr-${compactSuffix}`;
    await tenantAAdminApi.call<void>('PUT', '/admin/system/user', {
      headers: { 'X-Trace-Id': userUpdateTraceId },
      data: {
        id: targetUserId,
        nickname: `e2e_被审计用户改_${suffix}`,
        deptId,
        gender: '1',
        phone: updatedPhone,
        email: updatedEmail,
        status: 0,
        roleIds: [role2Id],
        postIds: [post2Id, post1Id],
      },
    });
    const userUpdateRows = await pollAuditDiffRowsByTrace(db, userUpdateTraceId, 1);
    assertDbRowZeroSecretLeak(
      userUpdateRows[0]!,
      [initialPhone, updatedPhone, initialEmail, updatedEmail],
      '用户更新 DB 探针',
      tenantA.tenantId,
    );
    const userUpdateDiffId = String(userUpdateRows[0]!.id);

    const userPage = await tenantAAuditApi.page({ traceId: userUpdateTraceId });
    expect(userPage.records.length).toBeGreaterThanOrEqual(1);
    assertSummaryVoLightPayload(userPage.records[0]!, '用户更新列表摘要');

    const userDetail = await tenantAAuditApi.getDetail(userUpdateDiffId);
    assertUserUpdateDiffMaskedAndChips(
      userDetail,
      {
        rawPhone: updatedPhone,
        rawEmail: updatedEmail,
        expectedAddedRole: role2Name,
        expectedRemovedRole: role1Name,
        expectedAddedPost: `e2e_审计副岗_${suffix}`,
      },
      '用户更新 API 详情',
    );

    // 4.2 场景 B：重置密码 -> ***[ENCRYPTED_CHANGED]，明文与 bcrypt 零泄漏
    const resetPwdTraceId = `e2ead-pwd-${compactSuffix}`;
    await tenantAAdminApi.call<void>(
      'PUT',
      `/admin/system/user/${encodeURIComponent(targetUserId)}/reset-password`,
      {
        headers: { 'X-Trace-Id': resetPwdTraceId },
        data: { password: resetPwd },
      },
    );
    const resetPwdRows = await pollAuditDiffRowsByTrace(db, resetPwdTraceId, 1);
    assertDbRowZeroSecretLeak(
      resetPwdRows[0]!,
      [resetPwd, '$2a$', '$2b$'],
      '重置密码 DB 探针',
      tenantA.tenantId,
    );
    const resetPwdDiffId = String(resetPwdRows[0]!.id);
    const resetPwdDetail = await tenantAAuditApi.getDetail(resetPwdDiffId);
    assertPasswordResetEncryptedSentinel(resetPwdDetail, resetPwd, '重置密码 API 详情');

    // 4.3 场景 C：角色修改 -> 休眠扩展菜单零误报零泄漏 + 重名/按钮上下文译文
    const dormantExtMenus = await db.queryAll<{ title: string }>(
      'SELECT title FROM sys_menu WHERE id IN (55000, 56000, 57000, 58000, 58001, 58002) AND deleted = 0',
    );
    const dormantTitles = dormantExtMenus
      .map((row) => row.title)
      .filter((title) => Boolean(title) && !profileMenuConflictCheck(superProfile, title));

    const testButtonRoleKey = `e2e_adrbtn_${compactSuffix}`;
    const btnRoleId = await tenantAAdminApi.createTestRole({
      roleName: `e2e_ad_btnrole_${suffix}`,
      roleKey: testButtonRoleKey,
      menuIds: [sysDir.id, userMenu.id, userQueryMenu.id],
    });
    registerCleanup(async () => {
      await tenantAAdminApi.deleteRoles([btnRoleId]);
    });

    const roleUpdateTraceId = `e2ead-role-${compactSuffix}`;
    await tenantAAdminApi.call<void>('PUT', '/admin/system/role', {
      headers: { 'X-Trace-Id': roleUpdateTraceId },
      data: {
        id: btnRoleId,
        roleName: `e2e_ad_btnrole_v2_${suffix}`,
        roleKey: testButtonRoleKey,
        sort: 20,
        status: 0,
        menuCheckStrictly: true,
        menuIds: [
          sysDir.id,
          userMenu.id,
          userQueryMenu.id,
          '1102',
          roleMenu.id,
          roleQueryMenu.id,
          '1202',
        ],
      },
    });
    const roleUpdateRows = await pollAuditDiffRowsByTrace(db, roleUpdateTraceId, 1);
    assertDbRowZeroSecretLeak(
      roleUpdateRows[0]!,
      dormantTitles,
      '角色菜单修改 DB 探针',
      tenantA.tenantId,
    );
    const roleUpdateDetail = await tenantAAuditApi.getDetail(String(roleUpdateRows[0]!.id));
    assertRoleMenuDiffZeroDormantLeak(
      roleUpdateDetail,
      {
        forbiddenDormantLabels: dormantTitles,
        expectedAddedMenuLabels: [
          '用户管理 / 用户新增 [system:user:create]',
          '角色管理 / 角色新增 [system:role:create]',
        ],
      },
      '角色菜单修改 API 详情',
    );

    // 4.4 场景 D：敏感系统参数修改 -> ***[PROTECTED]
    const secretConfigKey = `e2e_ad_api_secret_${compactSuffix}`;
    const secretValInit = `SecInit_${compactSuffix}`;
    const secretValUpdated = `SecUpd_${compactSuffix}`;
    const secretConfigId = await tenantADictCfgApi.createTestConfig({
      configName: `e2e_审计高敏参数_${suffix}`,
      configKey: secretConfigKey,
      configValue: secretValInit,
    });
    registerCleanup(async () => {
      await tenantADictCfgApi.deleteConfigs([secretConfigId], [secretConfigKey]);
    });

    const cfgUpdateTraceId = `e2ead-cfg-${compactSuffix}`;
    await tenantAAdminApi.call<void>('PUT', '/admin/system/config', {
      headers: { 'X-Trace-Id': cfgUpdateTraceId },
      data: {
        id: secretConfigId,
        configName: `e2e_审计高敏参数_${suffix}`,
        configKey: secretConfigKey,
        configValue: secretValUpdated,
        configType: 'N',
      },
    });
    const cfgRows = await pollAuditDiffRowsByTrace(db, cfgUpdateTraceId, 1);
    assertDbRowZeroSecretLeak(
      cfgRows[0]!,
      [secretValInit, secretValUpdated],
      '敏感系统参数 DB 探针',
      tenantA.tenantId,
    );
    const cfgDiffId = String(cfgRows[0]!.id);
    const cfgDetail = await tenantAAuditApi.getDetail(cfgDiffId);
    assertSensitiveConfigProtectedSentinel(cfgDetail, secretValUpdated, '敏感系统参数 API 详情');

    // 4.5 场景 E：个人中心跨壳修改 -> traceId 一致穿透 + 超管观察态强归属租户 0 不泄给租户 A
    const superBeforeProfile = await superAdminApi.call<PersonalProfilePayload>(
      'GET',
      '/admin/auth/profile',
    );
    registerCleanup(async () => {
      await superAdminApi
        .call<void>('PUT', '/admin/auth/profile', {
          data: {
            nickname: superBeforeProfile.nickname,
            phone: superBeforeProfile.phone ?? '13800000000',
            email: superBeforeProfile.email ?? 'superadmin@example.com',
            gender: superBeforeProfile.gender ?? '0',
          },
        })
        .catch(() => {});
    });

    const obsProfileTraceId = `e2ead-obs-${compactSuffix}`;
    const obsNickname = `平台观察_${compactSuffix}`;
    await superAdminApi.withTenant(tenantA.tenantId).call<void>('PUT', '/admin/auth/profile', {
      headers: { 'X-Trace-Id': obsProfileTraceId },
      data: {
        nickname: obsNickname,
        phone: superBeforeProfile.phone ?? '13800000000',
        email: superBeforeProfile.email ?? 'superadmin@example.com',
        gender: superBeforeProfile.gender ?? '0',
      },
    });

    const obsRows = await pollAuditDiffRowsByTrace(db, obsProfileTraceId, 1);
    assertObservationProfileTenantZeroIsolation(obsRows, tenantA.tenantId, '个人中心观察态');
    const tenantAObsList = await tenantAAuditApi.listByTrace(obsProfileTraceId);
    expect(
      Number(tenantAObsList.totalCount),
      '被观察租户 A 按 traceId 查询超管个人中心变更必须为 0 条',
    ).toBe(0);
    const platformObsList = await superAuditApi.listByTrace(obsProfileTraceId);
    expect(Number(platformObsList.totalCount)).toBe(1);

    // 4.6 场景 F：业务异常触发事务回滚 -> DB 探针核验零幻影 ext_audit_diff 记录
    const rollbackTraceId = `e2ead-rb-${compactSuffix}`;
    await tenantAAdminApi.callExpectBizError('PUT', '/admin/system/dept', [100001], {
      headers: { 'X-Trace-Id': rollbackTraceId },
      data: {
        id: deptId,
        parentId: deptId,
        deptName: `e2e_ad_dept_rb_${suffix}`,
        sort: 30,
        status: 0,
      },
    });
    await new Promise((resolve) => setTimeout(resolve, 600));
    const rollbackRows = await db.queryAll<ExtAuditDiffDbRow>(
      'SELECT id FROM ext_audit_diff WHERE trace_id = ?',
      [rollbackTraceId],
    );
    expect(rollbackRows, '事务回滚不得产出任何幻影 ext_audit_diff 记录').toEqual([]);

    // 5. 浏览器 UI 闭环：租户 A 审计员登录 -> 操作日志抽屉 'oper-log-detail' 插槽 & 双向 ?traceId= 跳转 + 敏感占位脱敏校验
    const auditorPwd = `AdAud#${Date.now().toString(36).slice(-4)}Aa`;
    const auditorUsername = `e2e_adaud_${compactSuffix}`;
    const auditorUserId = await tenantAAdminApi.createTestUser({
      username: auditorUsername,
      nickname: `变更审计员_${compactSuffix}`,
      password: auditorPwd,
      deptId,
      roleIds: [role1Id],
    });
    registerCleanup(async () => {
      await tenantAAdminApi.deleteUsers([auditorUserId], [auditorUsername]);
    });

    await loginForAuditDiffThroughUi(
      page,
      targetVariant,
      {
        tenantCode: tenantACode,
        username: auditorUsername,
        password: auditorPwd,
      },
      { expectEnabled: true, expectPermission: true },
    );

    await verifyOperLogSlotAndBidirectionalTraceJumpThroughUi(page, targetVariant, {
      traceId: userUpdateTraceId,
      expectedTextInPanel: role2Name,
      expectedDiffId: userUpdateDiffId,
      forbiddenPlaintexts: [updatedPhone, updatedEmail],
    });

    await verifyAuditDiffFilterAndDetailThroughUi(page, targetVariant, {
      traceId: resetPwdTraceId,
      diffId: resetPwdDiffId,
      expectedVisibleTexts: ['***[ENCRYPTED_CHANGED]'],
      forbiddenPlaintexts: [resetPwd],
    });

    await verifyAuditDiffFilterAndDetailThroughUi(page, targetVariant, {
      traceId: cfgUpdateTraceId,
      diffId: cfgDiffId,
      expectedVisibleTexts: ['***[PROTECTED]'],
      forbiddenPlaintexts: [secretValUpdated],
    });
  });
});

function profileMenuConflictCheck(profile: AdminProfileResponse, title: string): boolean {
  return (profile.enabledExtensions ?? []).some((ext) => title.includes(ext));
}
