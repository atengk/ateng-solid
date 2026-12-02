import { expect, test } from '../../src/fixtures/test-fixtures';
import { RbacApiClient } from '../../src/clients/rbac-api-client';
import { DATA_SCOPE_TYPE } from '../../src/core/org-rbac-rules';
import { verifyRoleUiGuardsAndLeafEcho } from '../../src/pages/org-rbac-actions';
import { initSuperAdminOrgContext, requireMenuNode } from '../../src/pages/org-ui-shared';

/**
 * 角色 RBAC 防护、编辑叶子精确回显、`102004`/`102007` 与 `RbacPrivilegeGuard` 全维度提权阻断验证（`@org @rbac`）。
 *
 * @author Ateng
 * @since 2026-12-01
 */
test.describe('角色管理、内置保护与 RbacPrivilegeGuard 防提权 @org @rbac', () => {
  test('角色编辑仅勾选叶子、保留编码 102004、super_admin 102007 与 RbacPrivilegeGuard 403', async ({
    page,
    e2eConfig,
    targetVariant,
    api,
    registerCleanup,
  }) => {
    const { suffix, compactSuffix, adminApi, rbacApi } = await initSuperAdminOrgContext(
      page,
      e2eConfig,
      targetVariant,
      api,
    );

    const [deptTree, rolePage, menuTree] = await Promise.all([
      rbacApi.getDeptTree(),
      rbacApi.pageRoles({ roleKey: 'super_admin' }),
      rbacApi.getRoleGrantableMenuTree(),
    ]);
    const rootDeptId = deptTree[0]?.id;
    const superAdminRole = rolePage.records.find((r) => r.roleKey === 'super_admin');
    expect(rootDeptId).toBeTruthy();
    expect(superAdminRole).toBeTruthy();

    const sysDir = requireMenuNode(menuTree, '组织权限');
    const postMenu = requireMenuNode(menuTree, '岗位管理');
    const postQueryBtn = requireMenuNode(menuTree, '岗位查询');
    const postDeleteBtn = requireMenuNode(menuTree, '岗位删除');
    const roleMenu = requireMenuNode(menuTree, '角色管理');
    const roleQueryBtn = requireMenuNode(menuTree, '角色查询');
    const roleCreateBtn = requireMenuNode(menuTree, '角色新增');
    const roleUpdateBtn = requireMenuNode(menuTree, '角色修改');
    const userMenu = requireMenuNode(menuTree, '用户管理');
    const userQueryBtn = requireMenuNode(menuTree, '用户查询');
    const userCreateBtn = requireMenuNode(menuTree, '用户新增');

    // 1. 创建仅绑定 [组织权限 -> 岗位管理 -> 岗位查询] 且 dataScope=DEPT 的被管测试角色
    const leafRoleName = `e2e_叶子回显_${suffix}`;
    const leafRoleKey = `e2e_leaf_${compactSuffix}`;
    const leafRoleId = await adminApi.createTestRole({
      roleName: leafRoleName,
      roleKey: leafRoleKey,
      menuIds: [sysDir.id, postMenu.id, postQueryBtn.id],
    });
    registerCleanup(async () => {
      await adminApi.deleteRoles([leafRoleId]);
    });
    await rbacApi.updateRoleDataScope(leafRoleId, { dataScope: DATA_SCOPE_TYPE.DEPT });

    // 2. 界面校验编辑叶子回显、保留编码前端拦截与内置 super_admin 全操作/状态开关禁用态
    await verifyRoleUiGuardsAndLeafEcho(page, targetVariant, {
      superAdminRoleId: superAdminRole!.id,
      roleId: leafRoleId,
      roleName: leafRoleName,
      checkedLeafTitle: '岗位查询',
      halfParentTitle: '组织权限',
      uncheckedLeafTitle: '岗位删除',
    });

    // 3. 接口校验新增与更新保留编码 super_admin / admin 均返回 102004
    for (const reservedKey of ['super_admin', 'admin']) {
      await rbacApi.createRoleExpectBizError(
        {
          roleName: `e2e_保留_${reservedKey}_${compactSuffix}`,
          roleKey: reservedKey,
          menuIds: [sysDir.id, postMenu.id, postQueryBtn.id],
        },
        [102004],
        { allowReservedRoleKey: true },
      );
      await rbacApi.updateRoleExpectBizError(
        {
          id: leafRoleId,
          roleName: leafRoleName,
          roleKey: reservedKey,
          menuIds: [sysDir.id, postMenu.id, postQueryBtn.id],
        },
        [102004],
        { allowProtectedRoleTarget: true },
      );
    }

    // 4. 接口校验超管角色编辑 / 改状态 / 改数据权限 / 删除均命中内置保护 102007
    await rbacApi.updateRoleExpectBizError(
      {
        id: superAdminRole!.id,
        roleName: superAdminRole!.roleName,
        roleKey: 'super_admin',
        menuIds: [],
      },
      [102007],
      { allowProtectedRoleTarget: true },
    );
    await rbacApi.updateRoleStatusExpectError(superAdminRole!.id, 1, [102007]);
    await rbacApi.updateRoleDataScopeExpectError(
      superAdminRole!.id,
      { dataScope: DATA_SCOPE_TYPE.DEPT },
      [102007],
    );
    await rbacApi.deleteRolesExpectError([superAdminRole!.id], [102007], {
      allowProtectedRoleTarget: true,
    });

    // 5. 准备更高级别角色与用户，验证 RbacPrivilegeGuard 全方位子集防提权（403）
    const subAdminRoleId = await adminApi.createTestRole({
      roleName: `e2e_受限操作角色_${suffix}`,
      roleKey: `e2e_subadmin_${compactSuffix}`,
      menuIds: [
        sysDir.id,
        roleMenu.id,
        roleQueryBtn.id,
        roleCreateBtn.id,
        roleUpdateBtn.id,
        userMenu.id,
        userQueryBtn.id,
        userCreateBtn.id,
        postMenu.id,
        postQueryBtn.id,
      ],
    });
    registerCleanup(async () => {
      await adminApi.deleteRoles([subAdminRoleId]);
    });
    await rbacApi.updateRoleDataScope(subAdminRoleId, { dataScope: DATA_SCOPE_TYPE.DEPT });

    const higherRoleId = await adminApi.createTestRole({
      roleName: `e2e_更高权角色_${suffix}`,
      roleKey: `e2e_higher_${compactSuffix}`,
      menuIds: [sysDir.id, postMenu.id, postDeleteBtn.id],
    });
    registerCleanup(async () => {
      await adminApi.deleteRoles([higherRoleId]);
    });

    const actorPassword = `E2e#${Date.now().toString(36).slice(-6)}Az`;
    const subUsername = `e2e_subadm_${compactSuffix}`;
    const subUserId = await adminApi.createTestUser({
      username: subUsername,
      nickname: `受限操作员_${compactSuffix}`,
      password: actorPassword,
      deptId: rootDeptId!,
      roleIds: [subAdminRoleId],
    });
    registerCleanup(async () => {
      await adminApi.deleteUsers([subUserId], [subUsername]);
    });

    const higherUsername = `e2e_higheru_${compactSuffix}`;
    const higherUserId = await adminApi.createTestUser({
      username: higherUsername,
      nickname: `高权被保用户_${compactSuffix}`,
      password: actorPassword,
      deptId: rootDeptId!,
      roleIds: [higherRoleId],
    });
    registerCleanup(async () => {
      await adminApi.deleteUsers([higherUserId], [higherUsername]);
    });

    const subLogin = await api.login({
      username: subUsername,
      password: actorPassword,
      tenantCode: '000000',
    });
    const subRbacApi = new RbacApiClient(api.withAuth(subLogin.tokenValue, subLogin.tenantId));

    // (a) 越权授予未持有菜单（岗位删除）-> 403
    await subRbacApi.createRoleExpectBizError(
      {
        roleName: `e2e_越权菜单_${compactSuffix}`,
        roleKey: `e2e_escmenu_${compactSuffix}`,
        menuIds: [sysDir.id, postMenu.id, postDeleteBtn.id],
      },
      [403],
    );

    // (b) 篡改操作人自身持有的角色 -> 403
    await subRbacApi.updateRoleExpectBizError(
      {
        id: subAdminRoleId,
        roleName: `e2e_自改持有角色_${compactSuffix}`,
        roleKey: `e2e_subadmin_${compactSuffix}`,
        menuIds: [sysDir.id, postMenu.id, postQueryBtn.id],
      },
      [403],
    );

    // (c) 对已被自身权限覆盖的 leafRoleId（DEPT）越权提升数据范围至 ALL -> 命中 assertDataScopeWithinActor 403
    await subRbacApi.updateRoleDataScopeExpectError(
      leafRoleId,
      { dataScope: DATA_SCOPE_TYPE.ALL },
      [403],
    );

    // (d) 授予内置 super_admin 拦截 102007；授予高于自身权重的普通角色拦截 403；停用更高权用户拦截 403
    await subRbacApi.createUserExpectError(
      {
        username: `e2e_escsa_${compactSuffix}`,
        nickname: `越权超管_${compactSuffix}`,
        password: actorPassword,
        deptId: rootDeptId!,
        roleIds: [superAdminRole!.id],
      },
      [102007],
    );
    await subRbacApi.createUserExpectError(
      {
        username: `e2e_escrole_${compactSuffix}`,
        nickname: `越权提权_${compactSuffix}`,
        password: actorPassword,
        deptId: rootDeptId!,
        roleIds: [higherRoleId],
      },
      [403],
    );
    await subRbacApi.updateUserStatusExpectError(higherUserId, 1, [403]);
  });
});
