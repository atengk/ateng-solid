import { request as playwrightRequest } from '@playwright/test';
import { SolidApiClient, type RouteMenuResponse } from '../../src/clients/api-client';
import { assertCloudInternalShellsReady } from '../../src/clients/cloud-probe-client';
import { ExtTaskCenterApiClient } from '../../src/clients/ext-task-center-api-client';
import { RbacApiClient, type MenuTreeNode } from '../../src/clients/rbac-api-client';
import { TenantGovernanceApi } from '../../src/clients/tenant-api-client';
import { assertSameTokenRejected } from '../../src/core/cloud-parity-rules';
import {
  EXT_TASK_CENTER_ERROR_CODES,
  TASK_CENTER_EXTENSION_ID,
  TASK_CENTER_MENU_IDS,
  TASK_CENTER_TASK_CODES,
  assertManageTaskVoReadOnly,
  assertPreviewErrorsMasked,
  assertRedisTaskCenterValuesZeroPlaintext,
  assertRerunChainImmutable,
  assertTaskDbRowEncryptedAndClean,
  assertTaskVoZeroParamsJsonLeak,
  validateErrorSplitWorkbook,
  type ExtAsyncTaskDbRow,
} from '../../src/core/ext-task-center-rules';
import { DATA_SCOPE_TYPE } from '../../src/core/org-rbac-rules';
import {
  USER_IMPORT_TEMPLATE_HEADERS,
  validateExportedUserWorkbook,
} from '../../src/core/user-excel-rules';
import { buildXlsxBuffer, parseXlsxBuffer } from '../../src/core/xlsx-codec';
import { expect, test } from '../../src/fixtures/test-fixtures';
import {
  inspectImportDetailAndFeedbackThroughUi,
  loginForTaskCenterThroughUi,
  openTaskCenterConsoleFromDrawerThroughUi,
  triggerAsyncUserExportThroughUi,
  triggerAsyncUserImportThroughUi,
  triggerRerunInMyTabThroughUi,
  verifyHeaderDrawerResetOnTenantSwitch,
  verifyManageTabReadOnlyAndForceCancelThroughUi,
  waitForTaskTerminalInHeaderDrawerThroughUi,
} from '../../src/pages/ext-task-center-actions';
import { requireMenuNode } from '../../src/pages/org-ui-shared';
import { preflightTenantMode } from '../../src/pages/tenant-actions';
import type { DbProbe } from '../../src/probes/db-probe';

/**
 * 工单 `#245` `ext-task-center` 异步任务中心全栈双端双态 E2E 黑盒闭环验收（`@ext-task-center`）：
 * 串联 Cloud `SA-SAME-TOKEN` 零信任、`58000~58002` 套餐门控、`sys_user_export` UI 异步导出 + DB `v1:` 密文 + VO 零泄漏 +
 * >500 行 `sys_user_import` 部分提交与《纠错清单.xlsx》/ 不可变重跑防线（`119008`）、
 * 同租户越权 `119001`/跨租户隔离、`/manage/**` 零下载重跑 + 带原因强制取消、
 * 以及超管切观察租户抽屉状态瞬清与 Redis 零明文巡检。
 *
 * @author Ateng
 * @since 2026-12-15
 */

function collectPackageMenuIds(
  nodes: Array<RouteMenuResponse | MenuTreeNode>,
  options: { includeTaskCenter: boolean },
): string[] {
  const excluded = options.includeTaskCenter
    ? new Set<string>()
    : new Set<string>(TASK_CENTER_MENU_IDS.ALL);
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
  if (options.includeTaskCenter) {
    for (const id of TASK_CENTER_MENU_IDS.ALL) {
      collected.add(id);
    }
  }
  return Array.from(collected);
}

async function pollTaskDbRow(
  db: DbProbe,
  taskId: string,
  predicate: (row: ExtAsyncTaskDbRow) => boolean,
  label: string,
  timeoutMs = 30_000,
): Promise<ExtAsyncTaskDbRow> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() <= deadline) {
    const row = await db.queryOne<ExtAsyncTaskDbRow>(
      'SELECT id, tenant_id, task_code, task_name, task_type, commit_mode, rerun_from_task_id, status, progress, total_count, processed_count, success_count, fail_count, error_code, error_message, operator_user_id, operator_username, params_json, params_display_json, result_summary_json, source_object_key, source_cleaned, artifact_object_key, artifact_filename, artifact_cleaned FROM ext_async_task WHERE id = ?',
      [taskId],
    );
    if (row && predicate(row)) {
      return row;
    }
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
  throw new Error(`轮询 ext_async_task 状态超时 (${label}): taskId=${taskId}`);
}

test.describe('ext-task-center 异步任务中心全栈黑盒闭环 @ext-task-center', () => {
  test('套餐门控、异步导出/导入纠错、不可变重跑、IDOR 119001/治理强制取消与切租户瞬清闭环', async ({
    page,
    e2eConfig,
    targetVariant,
    db,
    redis,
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

    // 1. 平台超管登录核验 task-center 激活状态，并在 Cloud 下验证绕过网关直击系统壳 `/admin/ext/task-center/**` 返回 403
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
      '启用 ext-task-center 后 enabledExtensions 应包含 task-center',
    ).toContain(TASK_CENTER_EXTENSION_ID);

    if (e2eConfig.serverMode === 'cloud') {
      for (const directEndpoint of [
        '/admin/ext/task-center/my/tasks/recent',
        '/admin/ext/task-center/my/handlers',
        '/admin/ext/task-center/manage/tasks/page',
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
        const bodyText = await directResp.text();
        assertSameTokenRejected(
          { status: directResp.status(), headers: directResp.headers(), bodyText },
          `Cloud 绕过网关直击 ${directEndpoint}`,
        );
      }
    }

    const superRbacApi = new RbacApiClient(superAdminApi);
    const superMenuTree = await superRbacApi.getRoleGrantableMenuTree();
    const pkgMenusWithoutTaskCenter = collectPackageMenuIds(superMenuTree, {
      includeTaskCenter: false,
    });
    const pkgMenusWithTaskCenter = collectPackageMenuIds(superMenuTree, {
      includeTaskCenter: true,
    });

    const suffix = `${targetVariant === 'admin-web-vben' ? 'vb' : 'aw'}_${Date.now().toString(36)}`;
    const compactSuffix = suffix.replaceAll(/[^A-Za-z0-9]/g, '');
    const tenantGovApi = new TenantGovernanceApi(superAdminApi);

    // 2. 构建租户 A（先未授 58000~58002 验证套餐门控隐藏，再升级套餐解锁）与跨租户对照组租户 B
    const pkgAName = `e2e_tc_pkg_a_${suffix}`;
    const pkgAId = await tenantGovApi.createTestPackage({
      packageName: pkgAName,
      menuIds: pkgMenusWithoutTaskCenter,
    });
    registerCleanup(async () => {
      await tenantGovApi.deletePackages([pkgAId]);
    });

    const pkgBId = await tenantGovApi.createTestPackage({
      packageName: `e2e_tc_pkg_b_${suffix}`,
      menuIds: pkgMenusWithTaskCenter,
    });
    registerCleanup(async () => {
      await tenantGovApi.deletePackages([pkgBId]);
    });

    const tenantACode = `e2e_tca_${suffix}`;
    const tenantAAdminUser = `e2e_tcaa_${compactSuffix}`;
    const tenantAAdminPwd = `TcA#${Date.now().toString(36).slice(-5)}Az`;
    const tenantA = await tenantGovApi.createTestTenant({
      tenantCode: tenantACode,
      tenantName: `e2e_任务租户A_${suffix}`,
      packageId: pkgAId,
      accountCount: 10_000,
      adminUsername: tenantAAdminUser,
      adminPassword: tenantAAdminPwd,
    });
    registerCleanup(async () => {
      await tenantGovApi.deleteTestTenants([tenantA.tenantId], [tenantACode]);
    });

    const tenantBCode = `e2e_tcb_${suffix}`;
    const tenantBAdminUser = `e2e_tcba_${compactSuffix}`;
    const tenantBAdminPwd = `TcB#${Date.now().toString(36).slice(-5)}Bz`;
    const tenantB = await tenantGovApi.createTestTenant({
      tenantCode: tenantBCode,
      tenantName: `e2e_任务租户B_${suffix}`,
      packageId: pkgBId,
      accountCount: 50,
      adminUsername: tenantBAdminUser,
      adminPassword: tenantBAdminPwd,
    });
    registerCleanup(async () => {
      await tenantGovApi.deleteTestTenants([tenantB.tenantId], [tenantBCode]);
    });

    // 验证未授权套餐下：界面零 task-center 入口且 API 返回 403
    await loginForTaskCenterThroughUi(
      page,
      targetVariant,
      {
        tenantCode: tenantACode,
        username: tenantAAdminUser,
        password: tenantAAdminPwd,
      },
      { expectEnabled: false },
    );

    const tenantAAdminLoginOff = await baseApi.login({
      username: tenantAAdminUser,
      password: tenantAAdminPwd,
      tenantCode: tenantACode,
    });
    const tenantAAdminClientOff = baseApi.withAuth(tenantAAdminLoginOff.tokenValue, tenantA.tenantId);
    const tenantATaskApiOff = new ExtTaskCenterApiClient(
      tenantAAdminClientOff,
      reqCtx,
      e2eConfig.apiBaseUrl,
      { token: tenantAAdminLoginOff.tokenValue, tenantId: tenantA.tenantId },
    );
    await tenantATaskApiOff.expectMyTaskError('GET', '/tasks/recent', [403]);
    await tenantAAdminClientOff.logout().catch(() => {});

    // 升级租户 A 套餐授权 58000~58002 并同步授予 tenant_admin 角色，然后在租户 A 内创建运维管理员 a1（含 manage）与普通操作员 a2（无 manage）
    await tenantGovApi.updateTestPackage({
      id: pkgAId,
      packageName: pkgAName,
      menuIds: pkgMenusWithTaskCenter,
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
        menuIds: pkgMenusWithTaskCenter,
      },
    });

    const tenantAAdminLoginOn = await baseApi.login({
      username: tenantAAdminUser,
      password: tenantAAdminPwd,
      tenantCode: tenantACode,
    });
    const tenantAAdminApi = baseApi.withAuth(tenantAAdminLoginOn.tokenValue, tenantA.tenantId);
    registerCleanup(async () => {
      await tenantAAdminApi.logout().catch(() => {});
    });

    const tenantARbacApi = new RbacApiClient(tenantAAdminApi);
    const [tenantADeptTree, tenantAMenuTree] = await Promise.all([
      tenantARbacApi.getDeptTree(),
      tenantARbacApi.getRoleGrantableMenuTree(),
    ]);
    const tenantARootDeptId = tenantADeptTree[0]?.id;
    expect(tenantARootDeptId, '租户 A 应存在根部门').toBeTruthy();

    const tenantADeptId = await tenantAAdminApi.createTestDept({
      parentId: tenantARootDeptId!,
      deptName: `e2e_tc_dept_${suffix}`,
      sort: 50,
    });
    registerCleanup(async () => {
      await tenantAAdminApi.deleteDept(tenantADeptId);
    });

    const orgDir = requireMenuNode(tenantAMenuTree, '组织权限');
    const userMenu = requireMenuNode(tenantAMenuTree, '用户管理');
    const userQueryMenu = requireMenuNode(tenantAMenuTree, '用户查询');
    const userImportMenu = requireMenuNode(tenantAMenuTree, '用户导入');
    const userExportMenu = requireMenuNode(tenantAMenuTree, '用户导出');
    const baseCfgDir = requireMenuNode(tenantAMenuTree, '基础配置');

    const a2MenuIds = [
      orgDir.id,
      userMenu.id,
      userQueryMenu.id,
      userImportMenu.id,
      userExportMenu.id,
      baseCfgDir.id,
      TASK_CENTER_MENU_IDS.ROOT,
      TASK_CENTER_MENU_IDS.LIST,
    ];
    const a1MenuIds = [...a2MenuIds, TASK_CENTER_MENU_IDS.MANAGE];

    const a1RoleId = await tenantAAdminApi.createTestRole({
      roleName: `e2e_tca1_role_${suffix}`,
      roleKey: `e2e_tca1rk_${compactSuffix}`,
      menuIds: a1MenuIds,
    });
    registerCleanup(async () => {
      await tenantAAdminApi.deleteRoles([a1RoleId]);
    });
    await tenantARbacApi.updateRoleDataScope(a1RoleId, { dataScope: DATA_SCOPE_TYPE.ALL });

    const a2RoleId = await tenantAAdminApi.createTestRole({
      roleName: `e2e_tca2_role_${suffix}`,
      roleKey: `e2e_tca2rk_${compactSuffix}`,
      menuIds: a2MenuIds,
    });
    registerCleanup(async () => {
      await tenantAAdminApi.deleteRoles([a2RoleId]);
    });
    await tenantARbacApi.updateRoleDataScope(a2RoleId, { dataScope: DATA_SCOPE_TYPE.ALL });

    const actorPwd = `Actor#${Date.now().toString(36).slice(-5)}Az`;
    const a1Username = `e2e_tca1_${compactSuffix}`;
    const a1Phone = `136${Date.now().toString().slice(-6)}11`;
    const a1Email = `e2e_tca1_${compactSuffix}@example.com`.toLowerCase();
    const a1UserId = await tenantAAdminApi.createTestUser({
      username: a1Username,
      nickname: `任务治理员_${compactSuffix}`,
      password: actorPwd,
      deptId: tenantADeptId,
      roleIds: [a1RoleId],
      phone: a1Phone,
      email: a1Email,
    });
    registerCleanup(async () => {
      await tenantAAdminApi.deleteUsers([a1UserId], [a1Username]);
    });

    const a2Username = `e2e_tca2_${compactSuffix}`;
    const a2UserId = await tenantAAdminApi.createTestUser({
      username: a2Username,
      nickname: `普通任务员_${compactSuffix}`,
      password: actorPwd,
      deptId: tenantADeptId,
      roleIds: [a2RoleId],
      phone: `137${Date.now().toString().slice(-6)}22`,
      email: `e2e_tca2_${compactSuffix}@example.com`.toLowerCase(),
    });
    registerCleanup(async () => {
      await tenantAAdminApi.deleteUsers([a2UserId], [a2Username]);
    });

    const [a1Login, a2Login, tenantBLogin] = await Promise.all([
      baseApi.login({ username: a1Username, password: actorPwd, tenantCode: tenantACode }),
      baseApi.login({ username: a2Username, password: actorPwd, tenantCode: tenantACode }),
      baseApi.login({ username: tenantBAdminUser, password: tenantBAdminPwd, tenantCode: tenantBCode }),
    ]);
    const a1Client = baseApi.withAuth(a1Login.tokenValue, tenantA.tenantId);
    const a2Client = baseApi.withAuth(a2Login.tokenValue, tenantA.tenantId);
    const bClient = baseApi.withAuth(tenantBLogin.tokenValue, tenantB.tenantId);
    registerCleanup(async () => {
      await Promise.allSettled([a1Client.logout(), a2Client.logout(), bClient.logout()]);
    });

    const a1TaskApi = new ExtTaskCenterApiClient(a1Client, reqCtx, e2eConfig.apiBaseUrl, {
      token: a1Login.tokenValue,
      tenantId: tenantA.tenantId,
    });
    const a2TaskApi = new ExtTaskCenterApiClient(a2Client, reqCtx, e2eConfig.apiBaseUrl, {
      token: a2Login.tokenValue,
      tenantId: tenantA.tenantId,
    });
    const bTaskApi = new ExtTaskCenterApiClient(bClient, reqCtx, e2eConfig.apiBaseUrl, {
      token: tenantBLogin.tokenValue,
      tenantId: tenantB.tenantId,
    });

    // 3. 场景一：a1 UI 登录，验证激活态，触发用户异步导出并验证抽屉终态、.xlsx 内容、DB 密文与 VO 零泄漏
    await loginForTaskCenterThroughUi(
      page,
      targetVariant,
      { tenantCode: tenantACode, username: a1Username, password: actorPwd },
      { expectEnabled: true },
    );

    const exportTaskId = await triggerAsyncUserExportThroughUi(page, targetVariant);
    await waitForTaskTerminalInHeaderDrawerThroughUi(page, exportTaskId, /成功|已完成/);

    const { data: exportDetail } = await a1TaskApi.getMyTaskDetail(exportTaskId);
    expect(exportDetail.status).toBe('SUCCESS');
    expect(exportDetail.canDownload).toBe(true);
    expect(exportDetail.canRerun).toBe(true);

    const exportDownload = await a1TaskApi.downloadArtifactBuffer(exportTaskId);
    const exportWorkbook = parseXlsxBuffer(exportDownload.buffer);
    const exportCheck = validateExportedUserWorkbook(exportWorkbook, [
      { username: a1Username, plainPhone: a1Phone, plainEmail: a1Email },
    ]);
    expect(exportCheck.valid, exportCheck.reason).toBe(true);

    const exportDbRow = await pollTaskDbRow(
      db,
      exportTaskId,
      (row) => row.status === 'SUCCESS',
      '异步导出任务 SUCCESS',
    );
    assertTaskDbRowEncryptedAndClean(exportDbRow, {
      expectedStatus: 'SUCCESS',
      expectedTenantId: tenantA.tenantId,
      expectedOperatorUserId: a1UserId,
      forbiddenPlaintexts: [a1Phone, a1Email, actorPwd],
      expectSourceCleaned: true,
      expectArtifactPrefix: true,
      expectedRerunFromTaskId: null,
    });

    // 4. 构造 > 500 行（505 行 = 502 合法 + 3 错误行）混合工作簿，切大批量异步导入验证 PARTIAL_SUCCESS 与《纠错清单.xlsx》
    const badPhone = '12345badphone';
    const badEmail = 'not_an_email_addr';
    const badPhoneUser = `e2e_tci_badp_${compactSuffix}`;
    const badMailUser = `e2e_tci_badm_${compactSuffix}`;
    const dupInFileUser = `e2e_tci_ok_1_${compactSuffix}`;

    const importRows: string[][] = [];
    for (let i = 1; i <= 502; i += 1) {
      const mobileTail = String(100000 + i);
      importRows.push([
        i === 1 ? dupInFileUser : `e2e_tci_ok_${i}_${compactSuffix}`,
        `批导用户${i}`,
        '',
        '',
        '',
        `138${mobileTail.slice(-6)}${String(10 + (i % 89))}`,
        `e2e_tci_${i}_${compactSuffix}@example.com`,
        '男',
        '正常',
      ]);
    }
    importRows.push(
      [badPhoneUser, '错手机用户', '', '', '', badPhone, `e2e_badp_${compactSuffix}@example.com`, '男', '正常'],
      [badMailUser, '错邮箱用户', '', '', '', '13999887766', badEmail, '女', '正常'],
      [dupInFileUser, '文件内重复账号', '', '', '', '13999887755', `e2e_dup_${compactSuffix}@example.com`, '男', '正常'],
    );

    const importXlsx = buildXlsxBuffer(USER_IMPORT_TEMPLATE_HEADERS, importRows, '用户批量导入');
    const importTaskId = await triggerAsyncUserImportThroughUi(page, targetVariant, {
      name: `e2e_tc_import_${compactSuffix}.xlsx`,
      buffer: importXlsx,
    });

    const importDetail = await a1TaskApi.waitForMyTaskTerminal(importTaskId, 90_000);
    expect(importDetail.status).toBe('PARTIAL_SUCCESS');
    expect(Number(importDetail.totalCount)).toBe(505);
    expect(Number(importDetail.successCount)).toBe(502);
    expect(Number(importDetail.failCount)).toBe(3);
    expect(importDetail.canDownload).toBe(true);
    expect(importDetail.canRerun).toBe(false);
    expect(importDetail.artifactFilename ?? '').toContain('_纠错清单.xlsx');
    assertPreviewErrorsMasked(importDetail.resultSummary?.previewErrors ?? [], [badPhone, badEmail]);

    const importedUserCountRow = await db.queryOne<{ cnt: number | string }>(
      'SELECT COUNT(*) AS cnt FROM sys_user WHERE tenant_id = ? AND username LIKE ? AND deleted = 0',
      [tenantA.tenantId, `e2e_tci_ok_%_${compactSuffix}`],
    );
    expect(Number(importedUserCountRow?.cnt ?? 0)).toBe(502);

    const importDbRow = await pollTaskDbRow(
      db,
      importTaskId,
      (row) => row.status === 'PARTIAL_SUCCESS',
      '异步导入 PARTIAL_SUCCESS',
    );
    assertTaskDbRowEncryptedAndClean(importDbRow, {
      expectedStatus: 'PARTIAL_SUCCESS',
      expectedTenantId: tenantA.tenantId,
      expectedOperatorUserId: a1UserId,
      forbiddenPlaintexts: [badPhone, badEmail, actorPwd],
      expectSourceCleaned: true,
      expectArtifactPrefix: true,
    });

    const errorDownload = await a1TaskApi.downloadArtifactBuffer(importTaskId);
    const errorWorkbook = parseXlsxBuffer(errorDownload.buffer);
    const errorWorkbookCheck = validateErrorSplitWorkbook(errorWorkbook, 3, [
      badPhoneUser,
      badMailUser,
      dupInFileUser,
    ]);
    expect(errorWorkbookCheck.valid, errorWorkbookCheck.reason).toBe(true);

    // 校验导入写库型任务严禁重跑（119008）
    await a1TaskApi.expectMyTaskError(
      'POST',
      `/tasks/${encodeURIComponent(importTaskId)}/rerun`,
      [EXT_TASK_CENTER_ERROR_CODES.TASK_RERUN_FORBIDDEN],
    );

    // 5. 从抽屉进入 `/ext/task-center`，核验纠错弹窗预览并对导出任务发起不可变重跑
    await openTaskCenterConsoleFromDrawerThroughUi(page, targetVariant);
    await inspectImportDetailAndFeedbackThroughUi(page, targetVariant, importTaskId);

    const exportSnapshot = {
      status: exportDbRow.status,
      totalCount: Number(exportDbRow.total_count),
      successCount: Number(exportDbRow.success_count),
      failCount: Number(exportDbRow.fail_count),
    };
    const rerunTaskId = await triggerRerunInMyTabThroughUi(page, targetVariant, exportTaskId);
    const rerunDetail = await a1TaskApi.waitForMyTaskTerminal(rerunTaskId, 60_000);
    expect(rerunDetail.status).toBe('SUCCESS');
    expect(rerunDetail.rerunFromTaskId).toBe(exportTaskId);

    const [sourceRowAfterRerun, rerunDbRow] = await Promise.all([
      pollTaskDbRow(db, exportTaskId, () => true, '读取重跑后来源导出任务'),
      pollTaskDbRow(db, rerunTaskId, (row) => row.status === 'SUCCESS', '重跑新任务 SUCCESS'),
    ]);
    assertRerunChainImmutable(sourceRowAfterRerun, rerunDbRow, exportSnapshot);

    // 6. 场景二：同租户越权 IDOR（119001）+ 无 manage 权限 403 + 跨租户隔离（119001）
    await a2TaskApi.expectMyTaskError(
      'GET',
      `/tasks/${encodeURIComponent(exportTaskId)}`,
      [EXT_TASK_CENTER_ERROR_CODES.TASK_NOT_FOUND],
    );
    await a2TaskApi.expectMyTaskError(
      'GET',
      `/tasks/${encodeURIComponent(exportTaskId)}/download-url`,
      [EXT_TASK_CENTER_ERROR_CODES.TASK_NOT_FOUND],
    );
    await a2TaskApi.expectMyTaskError(
      'POST',
      `/tasks/${encodeURIComponent(exportTaskId)}/cancel`,
      [EXT_TASK_CENTER_ERROR_CODES.TASK_NOT_FOUND],
    );
    await a2TaskApi.expectMyTaskError(
      'POST',
      `/tasks/${encodeURIComponent(exportTaskId)}/rerun`,
      [EXT_TASK_CENTER_ERROR_CODES.TASK_NOT_FOUND],
    );
    await a2TaskApi.expectManageTaskError('GET', '/tasks/page', [403]);

    // 租户 B 访问租户 A 的任何任务均防枚举返回 119001
    await bTaskApi.expectMyTaskError(
      'GET',
      `/tasks/${encodeURIComponent(exportTaskId)}`,
      [EXT_TASK_CENTER_ERROR_CODES.TASK_NOT_FOUND],
    );
    await bTaskApi.expectManageTaskError(
      'GET',
      `/tasks/${encodeURIComponent(exportTaskId)}`,
      [EXT_TASK_CENTER_ERROR_CODES.TASK_NOT_FOUND],
    );
    await bTaskApi.expectManageTaskError(
      'POST',
      `/tasks/${encodeURIComponent(exportTaskId)}/cancel`,
      [EXT_TASK_CENTER_ERROR_CODES.TASK_NOT_FOUND],
      { reason: '跨租户越权试探' },
    );

    // 核验治理接口 VO 严格只读（canDownload=false, canRerun=false, 无 paramsJson）
    const { data: managePage } = await a1TaskApi.pageManageTasks({ size: 20 });
    expect(managePage.records.length).toBeGreaterThanOrEqual(2);
    for (const item of managePage.records) {
      assertManageTaskVoReadOnly(item, `manage/tasks/page 行 ${item.id}`);
    }
    const { data: manageDetail } = await a1TaskApi.getManageTaskDetail(exportTaskId);
    assertManageTaskVoReadOnly(manageDetail, `manage/tasks/${exportTaskId}`);

    // 7. 切换至「全租户任务」Tab：核验物理零下载/重跑按钮，并通过 a2 创建大批量导入任务验证 UI 带原因强制取消
    const cancelReason = 'E2E 治理强制取消';
    const bigCancelRows: string[][] = [];
    for (let i = 1; i <= 2000; i += 1) {
      const mobileTail = String(200000 + i);
      bigCancelRows.push([
        `e2e_tccan_${i}_${compactSuffix}`,
        `取消测试${i}`,
        '',
        '',
        '',
        `139${mobileTail.slice(-6)}${String(10 + (i % 89))}`,
        `e2e_tccan_${i}_${compactSuffix}@example.com`,
        '男',
        '正常',
      ]);
    }
    const bigCancelXlsx = buildXlsxBuffer(USER_IMPORT_TEMPLATE_HEADERS, bigCancelRows, '待强制取消批次');

    const cancelledTaskId = await verifyManageTabReadOnlyAndForceCancelThroughUi(page, targetVariant, {
      inspectTaskId: exportTaskId,
      cancelReason,
      submitPendingTaskForCancel: async () => {
        const { created } = await a2TaskApi.uploadAndCreateTask({
          taskCode: TASK_CENTER_TASK_CODES.USER_IMPORT,
          taskName: `e2e_待强制取消导入_${suffix}`,
          filename: `e2e_tc_cancel_${compactSuffix}.xlsx`,
          buffer: bigCancelXlsx,
        });
        return created.taskId;
      },
    });
    expect(cancelledTaskId).toBeTruthy();

    const cancelledDbRow = await pollTaskDbRow(
      db,
      cancelledTaskId!,
      (row) => row.status === 'CANCELLED',
      '管理员强制取消任务收敛至 CANCELLED',
      30_000,
    );
    expect(cancelledDbRow.error_message ?? '').toContain('管理员强制取消');
    expect(cancelledDbRow.error_message ?? '').toContain(cancelReason);

    // 8. 场景三：平台超管登录并在平台租户 0 创建 1 条轻量导出任务，切入租户 A 观察态后校验抽屉状态瞬时清空
    const superTaskApi = new ExtTaskCenterApiClient(superAdminApi, reqCtx, e2eConfig.apiBaseUrl, {
      token: superLogin.tokenValue,
      tenantId: '0',
    });
    const superExportReceipt = await superTaskApi.createTask({
      taskCode: TASK_CENTER_TASK_CODES.USER_EXPORT,
      taskName: `e2e_超管观察态清空校验_${suffix}`,
      params: { username: `e2e_nonexistent_${compactSuffix}` },
    });
    await superTaskApi.waitForMyTaskTerminal(superExportReceipt.taskId, 30_000);

    await loginForTaskCenterThroughUi(
      page,
      targetVariant,
      {
        tenantCode: '000000',
        username: e2eConfig.adminUsername,
        password: e2eConfig.adminPassword,
      },
      { expectEnabled: true },
    );

    await waitForTaskTerminalInHeaderDrawerThroughUi(
      page,
      superExportReceipt.taskId,
      /成功|已完成/,
    );
    await verifyHeaderDrawerResetOnTenantSwitch(page, targetVariant, {
      targetTenantId: tenantA.tenantId,
      targetTenantName: `e2e_任务租户A_${suffix}`,
      previousTenantTaskId: superExportReceipt.taskId,
    });

    // 9. Redis 零明文巡检：核验 solid:ext:task-center:* 相关缓存键值绝不含敏感明文
    const redisKeys = await redis.scanKeys('solid:ext:task-center:*', 100, false);
    const redisEntries: Array<{ key: string; value: string }> = [];
    for (const key of redisKeys) {
      const strVal = await redis.get(key, false).catch(() => null);
      if (strVal !== null) {
        redisEntries.push({ key, value: strVal });
        continue;
      }
      const hashVal = await redis.hgetall(key, false).catch(() => ({}));
      if (Object.keys(hashVal).length > 0) {
        redisEntries.push({ key, value: JSON.stringify(hashVal) });
      }
    }
    assertRedisTaskCenterValuesZeroPlaintext(redisEntries, [
      actorPwd,
      tenantAAdminPwd,
      e2eConfig.adminPassword,
      badPhone,
      badEmail,
    ]);
    assertTaskVoZeroParamsJsonLeak(exportDetail, 'final exportDetail');
  });
});
