import { request as playwrightRequest } from '@playwright/test';
import { SolidApiClient, type RouteMenuResponse } from '../../src/clients/api-client';
import { assertCloudInternalShellsReady } from '../../src/clients/cloud-probe-client';
import { ExtWorkspaceApiClient } from '../../src/clients/ext-workspace-api-client';
import { RbacApiClient, type MenuTreeNode } from '../../src/clients/rbac-api-client';
import { TenantGovernanceApi } from '../../src/clients/tenant-api-client';
import { assertSameTokenRejected } from '../../src/core/cloud-parity-rules';
import {
  EXT_WORKSPACE_CODES,
  EXT_WORKSPACE_EXTENSION_ID,
  EXT_WORKSPACE_TABLES,
  assertColleagueCardMasked,
  assertMenuTreeZeroWorkspaceSeed,
  assertSyncChangesStrictlyAscending,
  assertWorkspaceSearchHitCategories,
  formatWorkspaceServerDateTime,
} from '../../src/core/ext-workspace-rules';
import { expect, test } from '../../src/fixtures/test-fixtures';

/**
 * 工单 `#441`（`Spec 13E-T3`）`ext-workspace` 个人效率空间、脱敏同事通讯录与聚合检索双态闭环（`@ext-workspace @desktop-core`）：
 * 在 `bootstrap` 单体与 Cloud 微服务三壳双态下验证：
 * 1. Cloud 直击内部 `cloud-system`（`28102`）`/admin/ext/workspace/**` 缺 `SA-SAME-TOKEN` 返 `403`；
 * 2. 3+1 物理表（`ext_ws_{note,todo,snippet,sync_cursor}`）只读 DB 核验与零 `sys_menu` 种子（空白 `69000~69999`）守卫；
 * 3. `sync/push` + `sync/pull` 双客户端协议仲裁：便签过期 `baseVersion` 拒写返 `CONFLICT` + `serverRecord`、
 *    待办/片段删除墓碑后旧/新时间戳 `UPSERT` 一律返 `STALE_IGNORED` + `serverDeleted=true`、单调无间隙 `syncSeq` 拉取；
 * 4. 全员只读脱敏同事通讯录（`/directory/{depts,colleagues/page,colleagues/{userId}}`）零明文 PII、不存在/跨租户返 `130007`；
 * 5. `COLLEAGUE` + `WORKSPACE` 双源聚合检索与空关键词 `130008` / 负游标 `130006` 拦截；
 * 6. 员工离职删除后，只读 DB 断言其 4 张工作空间表数据全部物理清空。
 *
 * @author Ateng
 * @since 2026-12-30
 */

function collectNonPlatformMenuIds(nodes: Array<RouteMenuResponse | MenuTreeNode>): string[] {
  const ids = new Set<string>();
  const walk = (list: Array<RouteMenuResponse | MenuTreeNode>): void => {
    for (const node of list) {
      if (node.platformOnly === true) {
        continue;
      }
      ids.add(String(node.id));
      if (Array.isArray(node.children) && node.children.length > 0) {
        walk(node.children);
      }
    }
  };
  walk(nodes);
  return Array.from(ids);
}

function containsDeptId(
  depts: ReadonlyArray<{ id: string; children?: ReadonlyArray<{ id: string; children?: unknown[] }> }>,
  targetId: string,
): boolean {
  for (const d of depts) {
    if (String(d.id) === targetId) {
      return true;
    }
    if (
      Array.isArray(d.children) &&
      containsDeptId(
        d.children as ReadonlyArray<{ id: string; children?: ReadonlyArray<{ id: string }> }>,
        targetId,
      )
    ) {
      return true;
    }
  }
  return false;
}

test.describe('ext-workspace 个人效率空间、脱敏通讯录与聚合检索双态闭环 @ext-workspace @desktop-core', () => {
  test('贯通 3+1 表零菜单守卫、双客户端冲突与墓碑优先仲裁、脱敏通讯录、双源检索与离职物理清理', async ({
    e2eConfig,
    targetVariant,
    db,
    registerCleanup,
  }) => {
    test.setTimeout(e2eConfig.serverMode === 'cloud' ? 360_000 : 240_000);
    if (!e2eConfig.adminPassword) {
      throw new Error(
        '未解析到超级管理员密码，请配置 E2E_ADMIN_PASSWORD 或本地 application-local.yml 中 super-admin-password',
      );
    }

    const reqCtx = await playwrightRequest.newContext();
    const anonCtx = await playwrightRequest.newContext();
    registerCleanup(async () => {
      await anonCtx.dispose();
      await reqCtx.dispose();
    });

    const baseApi = new SolidApiClient(reqCtx, e2eConfig.apiBaseUrl);
    const suffix = `${targetVariant === 'admin-web-vben' ? 'vb' : 'aw'}_${Date.now().toString(36)}`;
    const sharedSearchToken = `wsTok${suffix.replace(/[^a-zA-Z0-9]/g, '')}`;

    // ==================== 阶段 1：超管鉴权、零菜单守卫、3+1 表核验与 Cloud 零信任 ====================
    const adminLogin = await baseApi.login({
      username: e2eConfig.adminUsername,
      password: e2eConfig.adminPassword,
      tenantCode: '000000',
    });
    const adminApi = baseApi.withAuth(adminLogin.tokenValue, adminLogin.tenantId || '0');
    registerCleanup(async () => {
      await adminApi.logout().catch(() => {});
    });

    const rbacApi = new RbacApiClient(adminApi);
    const [adminInfo, adminRoutes, fullMenuTree] = await Promise.all([
      adminApi.getAuthInfo(),
      adminApi.getAuthRoutes(),
      rbacApi.getMenuTree(),
    ]);
    expect(
      adminInfo.enabledExtensions ?? [],
      '启用 ext-workspace 时 enabledExtensions 应包含 workspace',
    ).toContain(EXT_WORKSPACE_EXTENSION_ID);
    assertMenuTreeZeroWorkspaceSeed(adminRoutes, '/admin/auth/routes');
    assertMenuTreeZeroWorkspaceSeed(fullMenuTree, '/admin/system/menu/tree');

    // 只读 DB 核验 3+1 张物理表存在且可读，以及 sys_menu 中 69000~69999 号段恒为空
    for (const table of EXT_WORKSPACE_TABLES) {
      const cntRow = await db.queryOne<{ cnt: number | string }>(
        `SELECT COUNT(*) AS cnt FROM ${table}`,
      );
      expect(cntRow, `物理表 ${table} 必须已初始化可读`).not.toBeNull();
    }
    const wsSeedMenuRow = await db.queryOne<{ cnt: number | string }>(
      'SELECT COUNT(*) AS cnt FROM sys_menu WHERE id BETWEEN 69000 AND 69999 AND deleted = 0',
    );
    expect(Number(wsSeedMenuRow?.cnt ?? 0), '69000~69999 号段必须保持零 sys_menu 种子').toBe(0);

    // Cloud 零信任直连防护：绕过网关直击 cloud-system (28102) /admin/ext/workspace/** 缺 SA-SAME-TOKEN 全返 403
    if (e2eConfig.serverMode === 'cloud') {
      await assertCloudInternalShellsReady(
        anonCtx,
        e2eConfig.cloudAuthUrl,
        e2eConfig.cloudSystemUrl,
      );
      const directTargets: Array<{
        label: string;
        method: 'GET' | 'POST';
        endpoint: string;
        headers?: Record<string, string>;
      }> = [
        {
          label: '直连 cloud-system /admin/ext/workspace/sync/pull',
          method: 'POST',
          endpoint: '/admin/ext/workspace/sync/pull',
          headers: { 'satoken-admin': adminLogin.tokenValue, 'X-Tenant-Id': '0' },
        },
        {
          label: '直连 cloud-system /admin/ext/workspace/directory/depts',
          method: 'GET',
          endpoint: '/admin/ext/workspace/directory/depts',
          headers: { 'satoken-admin': adminLogin.tokenValue, 'X-Tenant-Id': '0' },
        },
        {
          label: '直连 cloud-system /admin/ext/workspace/search',
          method: 'GET',
          endpoint: '/admin/ext/workspace/search?keyword=test',
          headers: { 'satoken-admin': adminLogin.tokenValue, 'X-Tenant-Id': '0' },
        },
      ];
      for (const target of directTargets) {
        const resp = await anonCtx.fetch(
          `${e2eConfig.cloudSystemUrl.replace(/\/+$/, '')}${target.endpoint}`,
          {
            method: target.method,
            headers: target.headers,
            timeout: 10_000,
          },
        );
        assertSameTokenRejected(
          { status: resp.status(), headers: resp.headers(), bodyText: await resp.text() },
          target.label,
        );
      }
    }

    // ==================== 阶段 2：构造同租户双员工（最小角色）与跨租户对照员工 ====================
    const deptId = await adminApi.createTestDept({
      parentId: '100',
      deptName: `e2e_ws_dept_${suffix}`,
    });
    registerCleanup(async () => {
      await adminApi.deleteDept(deptId).catch(() => {});
    });

    // 仅授予工作台菜单（无 system:user:list），证明通讯录/同步/检索面向全员零管理权限门槛
    const minimalRoleId = await adminApi.createTestRole({
      roleName: `e2e_ws_role_${suffix}`,
      roleKey: `e2e_ws_role_${suffix}`,
      menuIds: ['1000'],
    });
    registerCleanup(async () => {
      await adminApi.deleteRoles([minimalRoleId]).catch(() => {});
    });

    const empAUsername = `e2e_wsa_${suffix.slice(-9)}`;
    const empAPassword = 'E2eWsEmpA@2026';
    const empAUserId = await adminApi.createTestUser({
      username: empAUsername,
      nickname: `同步员工_${suffix}`,
      password: empAPassword,
      deptId,
      roleIds: [minimalRoleId],
    });
    let empADeletedInFlow = false;
    registerCleanup(async () => {
      if (!empADeletedInFlow) {
        await adminApi.deleteUsers([empAUserId], [empAUsername]).catch(() => {});
      }
    });

    const colleagueRawPhone = `138${String(Date.now()).slice(-8)}`;
    const colleagueRawEmail = `e2e_wsb_${suffix}@example.com`.toLowerCase();
    const empBUsername = `e2e_wsb_${suffix.slice(-9)}`;
    const empBNickname = `同事_${sharedSearchToken}`;
    const empBUserId = await adminApi.createTestUser({
      username: empBUsername,
      nickname: empBNickname,
      password: 'E2eWsEmpB@2026',
      deptId,
      roleIds: [minimalRoleId],
      phone: colleagueRawPhone,
      email: colleagueRawEmail,
    });
    registerCleanup(async () => {
      await adminApi.deleteUsers([empBUserId], [empBUsername]).catch(() => {});
    });

    // 构造跨租户对照员工以验证通讯录跨租户详情返回 130007
    const tenantGov = new TenantGovernanceApi(adminApi);
    const grantableTree = await rbacApi.getRoleGrantableMenuTree();
    const pkgId = await tenantGov.createTestPackage({
      packageName: `e2e_ws_pkg_${suffix}`,
      menuIds: collectNonPlatformMenuIds(grantableTree),
    });
    registerCleanup(async () => {
      await tenantGov.deletePackages([pkgId]).catch(() => {});
    });

    const otherTenantCode = `e2e_ws_${suffix.slice(-10)}`;
    const otherTenantPwd = 'E2eWsOther@2026';
    const otherTenant = await tenantGov.createTestTenant({
      tenantCode: otherTenantCode,
      tenantName: `e2e_ws_租户_${suffix}`,
      packageId: pkgId,
      accountCount: 5,
      adminUsername: `e2e_wso_${suffix.slice(-8)}`,
      adminPassword: otherTenantPwd,
    });
    registerCleanup(async () => {
      await tenantGov.deleteTestTenants([otherTenant.tenantId], [otherTenantCode]).catch(() => {});
    });

    const otherLogin = await baseApi.login({
      username: otherTenant.adminUsername,
      password: otherTenantPwd,
      tenantCode: otherTenantCode,
    });
    const otherApi = baseApi.withAuth(otherLogin.tokenValue, otherTenant.tenantId);
    const otherInfo = await otherApi.getAuthInfo();
    await otherApi.logout().catch(() => {});

    // 员工 A 登录（复用同一令牌完成同步、通讯录与检索全闭环）
    const empALogin = await baseApi.login({
      username: empAUsername,
      password: empAPassword,
      tenantCode: '000000',
    });
    const empAApi = baseApi.withAuth(empALogin.tokenValue, empALogin.tenantId || '0');
    const wsApi = new ExtWorkspaceApiClient(empAApi);
    registerCleanup(async () => {
      await empAApi.logout().catch(() => {});
    });

    // ==================== 阶段 3：sync/push + sync/pull 双客户端冲突与墓碑优先仲裁 ====================
    // 1. 负向参数校验（负游标 130006 / 空白检索词 130008）
    await wsApi.pullSyncExpectError({ cursor: -1, limit: 10 }, [
      EXT_WORKSPACE_CODES.SYNC_CURSOR_INVALID,
    ]);
    await wsApi.searchExpectError({ keyword: '   ' }, [
      EXT_WORKSPACE_CODES.SEARCH_KEYWORD_INVALID,
    ]);

    // 2. 初始空拉取
    const initialPull = await wsApi.pullSync({ cursor: 0, limit: 100 });
    expect(Number(initialPull.latestCursor)).toBe(0);
    expect(initialPull.changes).toEqual([]);
    expect(initialPull.hasMore).toBe(false);

    // 3. 客户端 1 首次批量推送便签、待办与片段
    const baseMs = await baseApi.getServerClockMs();
    const t0 = formatWorkspaceServerDateTime(baseMs);
    const t1 = formatWorkspaceServerDateTime(baseMs + 5_000);
    const tOld = formatWorkspaceServerDateTime(baseMs - 60_000);
    const tFuture = formatWorkspaceServerDateTime(baseMs + 60_000);

    const noteUid = `e2e-note-${suffix}`;
    const todoUid = `e2e-todo-${suffix}`;
    const snippetUid = `e2e-snip-${suffix}`;

    const push1 = await wsApi.pushSync([
      {
        entityType: 'NOTE',
        action: 'UPSERT',
        clientUid: noteUid,
        clientUpdatedAt: t0,
        title: `便签_${sharedSearchToken}_v0`,
        content: '初始离线 Markdown 正文内容',
        pinned: true,
        tags: ['e2e', 'sync'],
      },
      {
        entityType: 'TODO',
        action: 'UPSERT',
        clientUid: todoUid,
        clientUpdatedAt: t0,
        title: `待办_${sharedSearchToken}`,
        description: '验证 LWW 与墓碑优先',
        status: 'TODO',
        priority: 'HIGH',
        sortOrder: 10,
      },
      {
        entityType: 'SNIPPET',
        action: 'UPSERT',
        clientUid: snippetUid,
        clientUpdatedAt: t0,
        title: `片段_${sharedSearchToken}`,
        shortcut: '/e2e-ws',
        category: 'e2e',
        content: '标准回复模板内容',
        useCount: 1,
      },
    ]);
    expect(push1.results).toHaveLength(3);
    for (const item of push1.results) {
      expect(item.status).toBe('APPLIED');
      expect(item.serverDeleted).toBe(false);
    }
    const noteV0 = push1.results[0]!.version ?? 0;
    const noteId = push1.results[0]!.id!;
    const todoId = push1.results[1]!.id!;
    const snippetId = push1.results[2]!.id!;

    // 4. 便签长文本乐观锁冲突仲裁：客户端 1 先更新至 v1，客户端 2 持过期 baseVersion=v0 推送必返 CONFLICT + serverRecord
    const noteV1Title = `便签_${sharedSearchToken}_v1`;
    const pushNoteV1 = await wsApi.pushSync([
      {
        entityType: 'NOTE',
        action: 'UPSERT',
        id: noteId,
        clientUid: noteUid,
        baseVersion: noteV0,
        clientUpdatedAt: t1,
        title: noteV1Title,
        content: '客户端 1 已提交的最新正文',
        pinned: true,
        tags: ['e2e', 'v1'],
      },
    ]);
    expect(pushNoteV1.results[0]?.status).toBe('APPLIED');
    const noteV1 = pushNoteV1.results[0]!.version!;
    expect(noteV1).toBe(noteV0 + 1);

    const pushNoteConflict = await wsApi.pushSync([
      {
        entityType: 'NOTE',
        action: 'UPSERT',
        id: noteId,
        clientUid: noteUid,
        baseVersion: noteV0,
        clientUpdatedAt: tFuture,
        title: '客户端 2 过期覆盖尝试',
        content: '不应静默覆盖远端 v1 正文',
        pinned: false,
      },
    ]);
    const conflictRes = pushNoteConflict.results[0]!;
    expect(conflictRes.status, '便签过期 baseVersion 必须拒绝覆写并返回 CONFLICT').toBe('CONFLICT');
    expect(conflictRes.serverDeleted).toBe(false);
    expect(conflictRes.serverRecord?.version).toBe(noteV1);
    expect(conflictRes.serverRecord?.note?.title).toBe(noteV1Title);

    // 5. 待办与片段删除墓碑 + 墓碑优先防复活（旧时间与未来时间 UPSERT 一律返 STALE_IGNORED + serverDeleted=true）
    const pushDelete = await wsApi.pushSync([
      {
        entityType: 'TODO',
        action: 'DELETE',
        id: todoId,
        clientUid: todoUid,
        clientUpdatedAt: t1,
      },
      {
        entityType: 'SNIPPET',
        action: 'DELETE',
        id: snippetId,
        clientUid: snippetUid,
        clientUpdatedAt: t1,
      },
    ]);
    expect(pushDelete.results[0]?.status).toBe('APPLIED');
    expect(pushDelete.results[0]?.serverDeleted).toBe(true);
    expect(pushDelete.results[1]?.status).toBe('APPLIED');
    expect(pushDelete.results[1]?.serverDeleted).toBe(true);

    const pushResurrectAttempt = await wsApi.pushSync([
      {
        entityType: 'TODO',
        action: 'UPSERT',
        id: todoId,
        clientUid: todoUid,
        clientUpdatedAt: tOld,
        title: '离线旧设备滞后更新待办',
        status: 'DOING',
        priority: 'LOW',
      },
      {
        entityType: 'SNIPPET',
        action: 'UPSERT',
        id: snippetId,
        clientUid: snippetUid,
        clientUpdatedAt: tFuture,
        title: '离线设备较新时间复活片段尝试',
        content: '墓碑优先应阻断复活',
      },
    ]);
    for (const staleRes of pushResurrectAttempt.results) {
      expect(staleRes.status, '墓碑后任何滞后/较新 UPSERT 必须返回 STALE_IGNORED').toBe(
        'STALE_IGNORED',
      );
      expect(staleRes.serverDeleted).toBe(true);
      expect(staleRes.serverRecord?.deleted).toBe(true);
    }

    // 6. sync/pull 校验单调无间隙 syncSeq、活跃便签与删除墓碑完整返回
    const fullPull = await wsApi.pullSync({ cursor: 0, limit: 100 });
    expect(fullPull.changes.length).toBeGreaterThanOrEqual(3);
    assertSyncChangesStrictlyAscending(fullPull.changes, 'ext-workspace sync/pull');
    expect(String(fullPull.nextCursor)).toBe(String(fullPull.latestCursor));
    expect(fullPull.hasMore).toBe(false);

    const pulledNote = fullPull.changes.find((c) => c.clientUid === noteUid);
    const pulledTodo = fullPull.changes.find((c) => c.clientUid === todoUid);
    const pulledSnippet = fullPull.changes.find((c) => c.clientUid === snippetUid);
    expect(pulledNote?.deleted).toBe(false);
    expect(pulledNote?.note?.title).toBe(noteV1Title);
    expect(pulledTodo?.deleted).toBe(true);
    expect(pulledTodo?.deletedAt).toBeTruthy();
    expect(pulledSnippet?.deleted).toBe(true);
    expect(pulledSnippet?.deletedAt).toBeTruthy();

    const incrementalPull = await wsApi.pullSync({ cursor: fullPull.nextCursor, limit: 100 });
    expect(incrementalPull.changes).toEqual([]);
    expect(incrementalPull.hasMore).toBe(false);

    // ==================== 阶段 4：全员只读脱敏同事通讯录与双源全局检索 ====================
    const depts = await wsApi.listDepts();
    expect(containsDeptId(depts, deptId), '通讯录部门树应包含当前租户新建启用部门').toBe(true);

    const colleaguePage = await wsApi.pageColleagues({ keyword: empBUsername, current: 1, size: 10 });
    const colleagueInPage = (colleaguePage.records ?? []).find((c) => c.userId === empBUserId);
    expect(colleagueInPage, `通讯录分页应检索到同租户同事 ${empBUsername}`).toBeDefined();
    assertColleagueCardMasked(
      colleagueInPage!,
      { phone: colleagueRawPhone, email: colleagueRawEmail },
      '通讯录分页卡片',
    );

    const colleagueDetail = await wsApi.getColleagueDetail(empBUserId);
    expect(colleagueDetail.username).toBe(empBUsername);
    assertColleagueCardMasked(
      colleagueDetail,
      { phone: colleagueRawPhone, email: colleagueRawEmail },
      '通讯录详情卡片',
    );

    // 不存在同事与跨租户同事均须返回 130007
    await wsApi.getColleagueDetailExpectError('999999999999999', [
      EXT_WORKSPACE_CODES.COLLEAGUE_NOT_FOUND,
    ]);
    await wsApi.getColleagueDetailExpectError(otherInfo.userId, [
      EXT_WORKSPACE_CODES.COLLEAGUE_NOT_FOUND,
    ]);

    // COLLEAGUE + WORKSPACE 双源全局聚合检索
    const searchRes = await wsApi.search({ keyword: sharedSearchToken, limit: 5 });
    assertWorkspaceSearchHitCategories(
      searchRes,
      ['COLLEAGUE', 'WORKSPACE'],
      'ext-workspace 双源全局检索',
    );
    expect(searchRes.totalHits).toBeGreaterThanOrEqual(2);
    const colleagueSearchSerialized = JSON.stringify(
      searchRes.groups.find((g) => g.category === 'COLLEAGUE')?.hits ?? [],
    );
    expect(colleagueSearchSerialized).not.toContain(colleagueRawPhone);
    expect(colleagueSearchSerialized).not.toContain(colleagueRawEmail);

    // ==================== 阶段 5：离职软删触发 4 张工作空间表物理清空 ====================
    for (const table of EXT_WORKSPACE_TABLES) {
      const beforeRow = await db.queryOne<{ cnt: number | string }>(
        `SELECT COUNT(*) AS cnt FROM ${table} WHERE owner_user_id = ?`,
        [empAUserId],
      );
      expect(
        Number(beforeRow?.cnt ?? 0),
        `离职前 ${table} 应存在测试员工 ${empAUserId} 的个人数据`,
      ).toBeGreaterThan(0);
    }

    await adminApi.deleteUsers([empAUserId], [empAUsername]);
    empADeletedInFlow = true;

    await expect
      .poll(
        async () => {
          let totalRemaining = 0;
          for (const table of EXT_WORKSPACE_TABLES) {
            const row = await db.queryOne<{ cnt: number | string }>(
              `SELECT COUNT(*) AS cnt FROM ${table} WHERE owner_user_id = ?`,
              [empAUserId],
            );
            totalRemaining += Number(row?.cnt ?? 0);
          }
          return totalRemaining;
        },
        {
          timeout: 15_000,
          intervals: [250, 500, 1000],
          message: '等待 UserDeletedEvent 物理清空离职员工在 4 张工作空间表下的全部数据',
        },
      )
      .toBe(0);
  });
});
