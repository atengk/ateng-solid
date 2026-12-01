import { expect, test } from '../../src/fixtures/test-fixtures';
import type { PageResult } from '../../src/clients/api-client';
import { RbacApiClient } from '../../src/clients/rbac-api-client';
import type { UserItem } from '../../src/clients/rbac-types';
import {
  computeExpectedVisibleUsernames,
  DATA_SCOPE_TYPE,
  type DataScopeRoleSpec,
  type DataScopeValue,
} from '../../src/core/org-rbac-rules';
import { filterPageByPlaceholder, loginThroughUi, navigateMenuOrUrl } from '../../src/pages/admin-actions';
import { findDeptNodeByName, gotoDeptPageAndLoadTree } from '../../src/pages/org-dept-post-actions';
import { assignCustomDataScopeThroughUi, gotoRolePageAndWait } from '../../src/pages/org-rbac-actions';
import { initSuperAdminOrgContext, requireMenuNode, unwrapResultResponse } from '../../src/pages/org-ui-shared';

/**
 * 5 级 `DataScopeType`（`ALL` / `CUSTOM` / `DEPT` / `DEPT_AND_CHILD` / `SELF`）可见边界、
 * 部门树可见性与多角色并集放行双驱动验证（`@org @rbac`）。
 *
 * @author Ateng
 * @since 2026-12-01
 */
test.describe('5 级 DataScopeType 与多角色并集可见性边界 @org @rbac', () => {
  test('实测 5 级 DataScope、多角色并集放行及用户与部门列表界面联动', async ({
    browser,
    page,
    e2eConfig,
    targetVariant,
    invariants,
    api,
    db,
    registerCleanup,
  }) => {
    test.setTimeout(120_000);
    const { compactSuffix, adminApi, rbacApi } = await initSuperAdminOrgContext(
      page,
      e2eConfig,
      targetVariant,
      api,
    );
    const dsPrefix = `e2e_ds_${compactSuffix}_`;
    const actorPassword = `E2e#${Date.now().toString(36).slice(-6)}Az`;

    const [rootTree, menuTree] = await Promise.all([
      rbacApi.getDeptTree(),
      rbacApi.getRoleGrantableMenuTree(),
    ]);
    const rootDeptId = rootTree[0]?.id;
    expect(rootDeptId).toBeTruthy();

    // 1. 构造四部门拓扑：deptParent -> { deptChildA, deptChildB } + 同级 deptPeer
    const deptParentName = `${dsPrefix}总部门`;
    const deptChildAName = `${dsPrefix}子部门A`;
    const deptChildBName = `${dsPrefix}子部门B`;
    const deptPeerName = `${dsPrefix}平行部门`;

    const deptParentId = await adminApi.createTestDept({ parentId: rootDeptId!, deptName: deptParentName, sort: 10 });
    registerCleanup(async () => adminApi.deleteDept(deptParentId));
    const deptPeerId = await adminApi.createTestDept({ parentId: rootDeptId!, deptName: deptPeerName, sort: 11 });
    registerCleanup(async () => adminApi.deleteDept(deptPeerId));
    const deptChildAId = await adminApi.createTestDept({ parentId: deptParentId, deptName: deptChildAName, sort: 1 });
    registerCleanup(async () => adminApi.deleteDept(deptChildAId));
    const deptChildBId = await adminApi.createTestDept({ parentId: deptParentId, deptName: deptChildBName, sort: 2 });
    registerCleanup(async () => adminApi.deleteDept(deptChildBId));

    const deptTopology = (
      await Promise.all([
        rbacApi.getDeptDetail(deptParentId),
        rbacApi.getDeptDetail(deptChildAId),
        rbacApi.getDeptDetail(deptChildBId),
        rbacApi.getDeptDetail(deptPeerId),
      ])
    ).map((d) => ({ id: d.id, ancestors: d.ancestors }));

    // 2. 创建承载用户/部门只读菜单权的 5 级 DataScope 测试角色
    const sysDir = requireMenuNode(menuTree, '组织权限');
    const viewerMenuIds = [
      sysDir.id,
      requireMenuNode(menuTree, '用户管理').id,
      requireMenuNode(menuTree, '用户查询').id,
      requireMenuNode(menuTree, '部门管理').id,
      requireMenuNode(menuTree, '部门查询').id,
    ];

    const createDataScopeRole = async (
      tag: string,
      dataScope: DataScopeValue,
    ): Promise<{ id: string; name: string }> => {
      const name = `${dsPrefix}role_${tag}`;
      const id = await adminApi.createTestRole({
        roleName: name,
        roleKey: `${dsPrefix}rk_${tag}`,
        menuIds: viewerMenuIds,
      });
      registerCleanup(async () => adminApi.deleteRoles([id]));
      await rbacApi.updateRoleDataScope(id, { dataScope });
      return { id, name };
    };

    const roleAll = await createDataScopeRole('all', DATA_SCOPE_TYPE.ALL);
    const roleCustom = await createDataScopeRole('custom', DATA_SCOPE_TYPE.SELF);
    const roleDept = await createDataScopeRole('dept', DATA_SCOPE_TYPE.DEPT);
    const roleDeptChild = await createDataScopeRole('dchild', DATA_SCOPE_TYPE.DEPT_AND_CHILD);
    const roleSelf = await createDataScopeRole('self', DATA_SCOPE_TYPE.SELF);

    // 3. 在 /system/role UI 弹窗校验 CUSTOM 空部门阻断提示后勾选 deptPeerName 并核验 DB 持久化
    await gotoRolePageAndWait(page);
    await assignCustomDataScopeThroughUi(page, targetVariant, {
      roleId: roleCustom.id,
      roleName: roleCustom.name,
      deptNames: [deptPeerName],
    });
    const customDeptRows = await db.queryAll<{ dept_id: string }>(
      'SELECT dept_id FROM sys_role_dept WHERE role_id = ?',
      [roleCustom.id],
    );
    expect(customDeptRows.map((r) => r.dept_id)).toContain(deptPeerId);

    // 4. 在四部门下分别创建 4 名隔离测试账号
    const createScopedUser = async (tag: string, deptId: string, roleIds: string[]) => {
      const username = `${dsPrefix}u_${tag}`;
      const id = await adminApi.createTestUser({
        username,
        nickname: `DS_${tag}_${compactSuffix}`,
        password: actorPassword,
        deptId,
        roleIds,
      });
      registerCleanup(async () => adminApi.deleteUsers([id], [username]));
      return { id, username, deptId };
    };

    const uParent = await createScopedUser('parent', deptParentId, [roleDept.id]);
    const uChildA = await createScopedUser('childa', deptChildAId, [roleSelf.id]);
    const uChildB = await createScopedUser('childb', deptChildBId, [roleSelf.id]);
    const uPeer = await createScopedUser('peer', deptPeerId, [roleSelf.id]);
    const allTestUsers = [uParent, uChildA, uChildB, uPeer];

    const assertVisibleMatchesRule = async (
      actor: { username: string; deptId: string },
      roles: DataScopeRoleSpec[],
      outOfScopeUserId?: string,
    ): Promise<string[]> => {
      const actorLogin = await api.login({
        username: actor.username,
        password: actorPassword,
        tenantCode: '000000',
      });
      const actorRbac = new RbacApiClient(api.withAuth(actorLogin.tokenValue, actorLogin.tenantId));
      const expectedUsernames = computeExpectedVisibleUsernames({
        actorUsername: actor.username,
        actorDeptId: actor.deptId,
        roles,
        depts: deptTopology,
        users: allTestUsers,
      }).sort();

      const pageData = await actorRbac.pageUsers({ username: dsPrefix, size: 50 });
      expect(pageData.records.map((u) => u.username).sort()).toEqual(expectedUsernames);

      const options = await actorRbac.getUserOptions(dsPrefix);
      expect(options.map((o) => o.username).sort()).toEqual(expectedUsernames);

      if (outOfScopeUserId) {
        await actorRbac.getUserDetailExpectError(outOfScopeUserId, [102001]);
      }
      return expectedUsernames;
    };

    // 5. 逐级实测 5 级 DataScope 接口边界（DEPT / DEPT_AND_CHILD / CUSTOM / SELF / 多角色并集 / ALL）
    await assertVisibleMatchesRule(uParent, [{ dataScope: DATA_SCOPE_TYPE.DEPT }], uChildA.id);

    await rbacApi.updateUserRoles(uParent.id, [roleDeptChild.id], deptParentId);
    await assertVisibleMatchesRule(
      uParent,
      [{ dataScope: DATA_SCOPE_TYPE.DEPT_AND_CHILD }],
      uPeer.id,
    );

    await rbacApi.updateUserRoles(uParent.id, [roleCustom.id], deptParentId);
    await assertVisibleMatchesRule(
      uParent,
      [{ dataScope: DATA_SCOPE_TYPE.CUSTOM, customDeptIds: [deptPeerId] }],
      uChildA.id,
    );

    await assertVisibleMatchesRule(uChildA, [{ dataScope: DATA_SCOPE_TYPE.SELF }], uChildB.id);

    await rbacApi.updateUserRoles(uChildA.id, [roleSelf.id, roleCustom.id], deptChildAId);
    const unionVisible = await assertVisibleMatchesRule(
      uChildA,
      [
        { dataScope: DATA_SCOPE_TYPE.SELF },
        { dataScope: DATA_SCOPE_TYPE.CUSTOM, customDeptIds: [deptPeerId] },
      ],
      uParent.id,
    );

    // 6. 以 uChildA 登录真实浏览器，校验 /system/user 表格 DOM 行渲染、左树越界交集以及 /system/dept 组织树加载
    const baseUrl =
      targetVariant === 'admin-web-vben' ? e2eConfig.vbenWebUrl : e2eConfig.adminWebUrl;
    const actorContext = await browser.newContext({ baseURL: baseUrl });
    const actorPage = await actorContext.newPage();
    const detachActor = invariants.attachToPage(actorPage);
    try {
      await loginThroughUi(actorPage, targetVariant, {
        username: uChildA.username,
        password: actorPassword,
        tenantCode: '000000',
      });
      await navigateMenuOrUrl(actorPage, '用户管理', '/system/user');
      await expect(actorPage.getByTestId('sys-user-page')).toBeVisible();

      const uiFiltered = await filterPageByPlaceholder<PageResult<UserItem>>(
        actorPage,
        '请输入用户账号或昵称',
        dsPrefix,
        '/admin/system/user/page',
      );
      expect(uiFiltered.records.map((u) => u.username).sort()).toEqual(unionVisible);

      const userTableBody = actorPage.locator('.vxe-table--main-wrapper .vxe-table--body, .el-table__body').first();
      await expect(userTableBody.getByText(uChildA.username)).toBeVisible();
      await expect(userTableBody.getByText(uPeer.username)).toBeVisible();
      await expect(userTableBody.getByText(uParent.username)).toHaveCount(0);
      await expect(userTableBody.getByText(uChildB.username)).toHaveCount(0);

      // 点击父部门只返回自身 uChildA；点击无权子部门 deptChildBName 返回 0 条
      const deptTreePanel = actorPage.getByTestId('user-dept-tree');
      const clickDeptAndReadUsers = async (deptTitle: string): Promise<UserItem[]> => {
        const node = deptTreePanel.getByText(deptTitle, { exact: true }).first();
        await expect(node).toBeVisible();
        const respPromise = actorPage.waitForResponse(
          (resp) => resp.url().includes('/admin/system/user/page') && resp.request().method() === 'GET',
        );
        await node.click();
        const pagePayload = await unwrapResultResponse<PageResult<UserItem>>(
          await respPromise,
          `按部门树 "${deptTitle}" 过滤用户`,
        );
        return pagePayload.records;
      };

      expect((await clickDeptAndReadUsers(deptParentName)).map((u) => u.username)).toEqual([
        uChildA.username,
      ]);
      expect(await clickDeptAndReadUsers(deptChildBName)).toHaveLength(0);

      // 校验部门列表/树视图在非超管态下按租户正常渲染组织拓扑
      const actorDeptTree = await gotoDeptPageAndLoadTree(actorPage);
      expect(findDeptNodeByName(actorDeptTree, deptParentName)).toBeTruthy();
      expect(findDeptNodeByName(actorDeptTree, deptPeerName)).toBeTruthy();
    } finally {
      detachActor();
      await actorContext.close();
    }

    // 7. ALL (1) 并集兜底: uChildA 叠加 roleAll 后全量可见 [uParent, uChildA, uChildB, uPeer]
    await rbacApi.updateUserRoles(
      uChildA.id,
      [roleSelf.id, roleCustom.id, roleAll.id],
      deptChildAId,
    );
    await assertVisibleMatchesRule(uChildA, [
      { dataScope: DATA_SCOPE_TYPE.SELF },
      { dataScope: DATA_SCOPE_TYPE.CUSTOM, customDeptIds: [deptPeerId] },
      { dataScope: DATA_SCOPE_TYPE.ALL },
    ]);
  });
});
