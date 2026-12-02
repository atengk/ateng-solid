import { expect, test } from '../../src/fixtures/test-fixtures';
import {
  buildExpectedAncestors,
  isCompatibleIconPair,
  isExpectedAncestors,
} from '../../src/core/org-rbac-rules';
import { loginThroughUi, type AdminWebVariant } from '../../src/pages/admin-actions';
import {
  createDeptThroughUi,
  deleteDeptThroughUi,
  exercisePostCrudThroughUi,
  findDeptNodeByName,
  gotoDeptPageAndLoadTree,
  reparentDeptThroughUi,
  verifySelfAndDescendantDisabledInDeptEdit,
} from '../../src/pages/org-dept-post-actions';
import {
  assertMenuIconRenderedInListAndSidebar,
  createMenuWithIconThroughUi,
  editMenuThroughUi,
  gotoMenuPageAndLoadTree,
  verifyZeroMenuForbiddenLogout,
} from '../../src/pages/org-rbac-actions';
import { initSuperAdminOrgContext } from '../../src/pages/org-ui-shared';

/**
 * 组织架构（部门与岗位）及双向菜单图标、零菜单 `/403` 退出双驱动闭环验证（`@org`）。
 *
 * @author Ateng
 * @since 2026-12-01
 */
test.describe('组织架构、双向菜单图标与零菜单退出闭环 @org', () => {
  test('部门树形 CRUD、移动防自环 100001 与重挂后子孙 ancestors 数据库同步更新', async ({
    page,
    e2eConfig,
    targetVariant,
    api,
    db,
    registerCleanup,
  }) => {
    const { suffix, adminApi, rbacApi } = await initSuperAdminOrgContext(
      page,
      e2eConfig,
      targetVariant,
      api,
    );
    const deptAName = `e2e_deptA_${suffix}`;
    const deptBName = `e2e_deptB_${suffix}`;
    const deptChildName = `e2e_deptChild_${suffix}`;
    const deptGrandChildName = `e2e_deptGrand_${suffix}`;
    const deptChildRenamed = `e2e_deptChildMoved_${suffix}`;

    await gotoDeptPageAndLoadTree(page);

    // 1. 通过界面依次创建顶级 deptA / deptB 与三级 deptChild -> deptGrandChild
    await createDeptThroughUi(page, deptAName, undefined, 20);
    await createDeptThroughUi(page, deptBName, undefined, 21);
    let tree = await rbacApi.getDeptTree();
    const deptA = findDeptNodeByName(tree, deptAName);
    const deptB = findDeptNodeByName(tree, deptBName);
    expect(deptA, '未在部门树中找到 deptA').toBeTruthy();
    expect(deptB, '未在部门树中找到 deptB').toBeTruthy();

    const safeCleanupDept = (id: string): void => {
      registerCleanup(async () => {
        const row = await db.queryOne<{ deleted: number }>(
          'SELECT deleted FROM sys_dept WHERE id = ?',
          [id],
        );
        if (row && Number(row.deleted) === 0) {
          await adminApi.deleteDept(id);
        }
      });
    };
    safeCleanupDept(deptB!.id);
    safeCleanupDept(deptA!.id);

    await createDeptThroughUi(page, deptChildName, deptA!.id, 1);
    tree = await rbacApi.getDeptTree();
    const deptChild = findDeptNodeByName(tree, deptChildName);
    expect(deptChild, '未在部门树中找到 deptChild').toBeTruthy();
    safeCleanupDept(deptChild!.id);

    await createDeptThroughUi(page, deptGrandChildName, deptChild!.id, 1);
    tree = await rbacApi.getDeptTree();
    const deptGrand = findDeptNodeByName(tree, deptGrandChildName);
    expect(deptGrand, '未在部门树中找到 deptGrandChild').toBeTruthy();
    safeCleanupDept(deptGrand!.id);

    // 2. 断言初始三层 ancestors 数据库字段
    const initChildRow = await db.queryOne<{ parent_id: string; ancestors: string }>(
      'SELECT parent_id, ancestors FROM sys_dept WHERE id = ? AND deleted = 0',
      [deptChild!.id],
    );
    const initGrandRow = await db.queryOne<{ parent_id: string; ancestors: string }>(
      'SELECT parent_id, ancestors FROM sys_dept WHERE id = ? AND deleted = 0',
      [deptGrand!.id],
    );
    expect(initChildRow?.parent_id).toBe(deptA!.id);
    expect(initChildRow?.ancestors).toBe(buildExpectedAncestors('0', deptA!.id));
    expect(isExpectedAncestors(initGrandRow?.ancestors, ['0', deptA!.id, deptChild!.id])).toBe(
      true,
    );

    // 3. 界面逐行验证自身与子孙均呈独立禁用态；接口直调自身/下级移动拦截 100001
    await verifySelfAndDescendantDisabledInDeptEdit(page, targetVariant, deptA!.id, [
      deptAName,
      deptChildName,
      deptGrandChildName,
    ]);
    await rbacApi.updateDeptExpectBizError(
      { id: deptA!.id, parentId: deptA!.id, deptName: deptAName },
      [100001],
    );
    await rbacApi.updateDeptExpectBizError(
      { id: deptA!.id, parentId: deptGrand!.id, deptName: deptAName },
      [100001],
    );

    // 4. 通过界面将 deptChild 迁移挂载到 deptB，验证子与孙节点的 ancestors 同步更新
    await reparentDeptThroughUi(page, targetVariant, deptChild!.id, deptBName, deptChildRenamed);

    const movedChildRow = await db.queryOne<{ parent_id: string; ancestors: string; dept_name: string }>(
      'SELECT parent_id, ancestors, dept_name FROM sys_dept WHERE id = ? AND deleted = 0',
      [deptChild!.id],
    );
    const movedGrandRow = await db.queryOne<{ parent_id: string; ancestors: string }>(
      'SELECT parent_id, ancestors FROM sys_dept WHERE id = ? AND deleted = 0',
      [deptGrand!.id],
    );
    expect(movedChildRow?.dept_name).toBe(deptChildRenamed);
    expect(movedChildRow?.parent_id).toBe(deptB!.id);
    expect(isExpectedAncestors(movedChildRow?.ancestors, ['0', deptB!.id])).toBe(true);
    expect(isExpectedAncestors(movedGrandRow?.ancestors, ['0', deptB!.id, deptChild!.id])).toBe(
      true,
    );

    // 5. 自叶至根通过界面依次删除所有测试部门，并核验 DB 逻辑删除落库
    await deleteDeptThroughUi(page, targetVariant, deptGrand!.id);
    await deleteDeptThroughUi(page, targetVariant, deptChild!.id);
    await deleteDeptThroughUi(page, targetVariant, deptA!.id);
    await deleteDeptThroughUi(page, targetVariant, deptB!.id);

    const remainingRows = await db.queryAll<{ id: string }>(
      'SELECT id FROM sys_dept WHERE id IN (?, ?, ?, ?) AND deleted = 0',
      [deptA!.id, deptB!.id, deptChild!.id, deptGrand!.id],
    );
    expect(remainingRows).toHaveLength(0);
  });

  test('岗位管理界面增删改查闭环与 @Idempotent 重复提交拦截 40003', async ({
    page,
    e2eConfig,
    targetVariant,
    api,
    db,
    registerCleanup,
  }) => {
    const { suffix, rbacApi } = await initSuperAdminOrgContext(
      page,
      e2eConfig,
      targetVariant,
      api,
    );
    const uiPostCode = `e2e_post_${suffix}`;
    const uiPostName = `e2e_岗位_${suffix}`;
    const uiPostUpdatedName = `e2e_岗位改_${suffix}`;

    // 1. 界面新增、查询过滤、编辑（表格刷新后断言单元格）与删除全闭环
    await exercisePostCrudThroughUi(page, targetVariant, uiPostCode, uiPostName, uiPostUpdatedName);

    const deletedUiRows = await db.queryAll<{ id: string }>(
      'SELECT id FROM sys_post WHERE post_code = ? AND deleted = 0',
      [uiPostCode],
    );
    expect(deletedUiRows).toHaveLength(0);

    // 2. 接口连续快速提交同一新增岗位载荷触发 @Idempotent 防重拦截 40003
    const idemPayload = {
      postCode: `e2e_idem_${suffix}`,
      postName: `e2e_防重岗位_${suffix}`,
      sort: 30,
      status: 0,
      remark: 'Idempotent check',
    };
    const idemPostId = await rbacApi.createPost(idemPayload);
    registerCleanup(async () => {
      await rbacApi.deletePosts([idemPostId]);
    });

    const dupEnvelope = await rbacApi.createPostExpectBizError(idemPayload, [40003]);
    expect(dupEnvelope.code).toBe(40003);
  });

  test('双端交错创建编辑菜单验证双向图标 DB/双侧栏无损兼容及零菜单 /403 零死锁退出', async ({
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
    const { suffix, compactSuffix, adminApi, rbacApi } = await initSuperAdminOrgContext(
      page,
      e2eConfig,
      targetVariant,
      api,
    );
    const dirTitle = `e2e_双端目录_${suffix}`;
    const childTitle = `e2e_双端页_${suffix}`;
    const dirPath = `/e2e-dir-${compactSuffix}`;
    const childPath = `/e2e-dir-${compactSuffix}/page-${compactSuffix}`;
    const childRouteName = `E2eMenu${compactSuffix}`;
    const legacyTitle = `e2e_旧前缀图标_${suffix}`;

    const otherVariant: AdminWebVariant =
      targetVariant === 'admin-web-vben' ? 'admin-web' : 'admin-web-vben';
    const primaryBaseUrl =
      targetVariant === 'admin-web-vben' ? e2eConfig.vbenWebUrl : e2eConfig.adminWebUrl;
    const otherBaseUrl =
      otherVariant === 'admin-web-vben' ? e2eConfig.vbenWebUrl : e2eConfig.adminWebUrl;

    // 1. 主端创建目录 M + 内页 C（图标 Stopwatch）并采集初始 SVG 几何签名
    await gotoMenuPageAndLoadTree(page);
    const dirId = await createMenuWithIconThroughUi(page, targetVariant, {
      menuType: 'M',
      title: dirTitle,
      iconPascal: 'Stopwatch',
      path: dirPath,
    });
    registerCleanup(async () => {
      await rbacApi.deleteMenu(dirId);
    });

    const childId = await createMenuWithIconThroughUi(page, targetVariant, {
      parentMenuId: dirId,
      menuType: 'C',
      title: childTitle,
      iconPascal: 'Stopwatch',
      path: childPath,
      routeName: childRouteName,
      component: 'system/post/index',
    });
    registerCleanup(async () => {
      await rbacApi.deleteMenu(childId);
    });

    const dbInitRow = await db.queryOne<{ icon: string }>(
      'SELECT icon FROM sys_menu WHERE id = ? AND deleted = 0',
      [childId],
    );
    expect(dbInitRow?.icon).toBe('Stopwatch');
    expect(isCompatibleIconPair(dbInitRow?.icon, 'ep:stopwatch')).toBe(true);
    const primaryInitSvg = await assertMenuIconRenderedInListAndSidebar(
      page,
      targetVariant,
      dirTitle,
      childTitle,
      childPath,
      'Stopwatch',
    );

    // 2. 启动对端浏览器上下文，检验图标呈现在对端列表/侧栏，对端分别编辑 childId=Compass 与 dirId=Coin，并检验 VBen 无损保留 el-icon-*
    const otherContext = await browser.newContext({ baseURL: otherBaseUrl });
    const otherPage = await otherContext.newPage();
    const detachOther = invariants.attachToPage(otherPage);
    try {
      await loginThroughUi(otherPage, otherVariant, {
        username: e2eConfig.adminUsername,
        password: e2eConfig.adminPassword,
        tenantCode: '000000',
      });
      await gotoMenuPageAndLoadTree(otherPage);
      const otherInitSvg = await assertMenuIconRenderedInListAndSidebar(
        otherPage,
        otherVariant,
        dirTitle,
        childTitle,
        childPath,
        'Stopwatch',
      );

      await editMenuThroughUi(otherPage, otherVariant, childId, 'Stopwatch', 'Compass');
      const dbCrossEditedRow = await db.queryOne<{ icon: string }>(
        'SELECT icon FROM sys_menu WHERE id = ? AND deleted = 0',
        [childId],
      );
      expect(dbCrossEditedRow?.icon).toBe('Compass');
      await assertMenuIconRenderedInListAndSidebar(
        otherPage,
        otherVariant,
        dirTitle,
        childTitle,
        childPath,
        'Compass',
        otherInitSvg,
      );

      // 对端亦同步修改目录图标为 Coin -> 主端后续验证列表/侧栏同步并回改 Histogram
      await editMenuThroughUi(otherPage, otherVariant, dirId, 'Stopwatch', 'Coin');
      const dbDirByOther = await db.queryOne<{ icon: string }>(
        'SELECT icon FROM sys_menu WHERE id = ? AND deleted = 0',
        [dirId],
      );
      expect(dbDirByOther?.icon).toBe('Coin');

      // 验证 VBen 端对历史 el-icon-Compass 仅改标题时 100% 无损保留原值
      const vbenPage = targetVariant === 'admin-web-vben' ? page : otherPage;
      const legacyId = await rbacApi.createMenu({
        parentId: dirId,
        menuType: 'C',
        title: legacyTitle,
        name: `E2eLegacy${compactSuffix}`,
        path: `${dirPath}/legacy-${compactSuffix}`,
        component: 'system/dept/index',
        icon: 'el-icon-Compass',
      });
      registerCleanup(async () => {
        await rbacApi.deleteMenu(legacyId);
      });
      await gotoMenuPageAndLoadTree(vbenPage);
      await editMenuThroughUi(
        vbenPage,
        'admin-web-vben',
        legacyId,
        'el-icon-Compass',
        undefined,
        `${legacyTitle}_v2`,
      );
      const dbLegacyPreserved = await db.queryOne<{ icon: string; title: string }>(
        'SELECT icon, title FROM sys_menu WHERE id = ? AND deleted = 0',
        [legacyId],
      );
      expect(dbLegacyPreserved?.icon).toBe('el-icon-Compass');
      expect(dbLegacyPreserved?.title).toBe(`${legacyTitle}_v2`);
    } finally {
      detachOther();
      await otherContext.close();
    }

    // 3. 切回主端重载路由：校验对端写入的 Compass 与 Coin 在主端列表/侧栏渲染出不同真实 SVG，再改回 Histogram 并核验侧栏 SVG 再次变化
    await page.reload();
    await gotoMenuPageAndLoadTree(page);
    const primaryCompassSvg = await assertMenuIconRenderedInListAndSidebar(
      page,
      targetVariant,
      dirTitle,
      childTitle,
      childPath,
      'Compass',
      primaryInitSvg,
    );

    await editMenuThroughUi(page, targetVariant, childId, 'Compass', 'Histogram');
    const dbChildFinal = await db.queryOne<{ icon: string }>(
      'SELECT icon FROM sys_menu WHERE id = ? AND deleted = 0',
      [childId],
    );
    expect(dbChildFinal?.icon).toBe('Histogram');
    await assertMenuIconRenderedInListAndSidebar(
      page,
      targetVariant,
      dirTitle,
      childTitle,
      childPath,
      'Histogram',
      primaryCompassSvg,
    );

    // 4. 创建零菜单测试角色与账号，严格按前端路线验证 /403 无死锁收敛与退出回跳
    const deptTree = await rbacApi.getDeptTree();
    const rootDeptId = deptTree[0]?.id;
    expect(rootDeptId, '缺少根节点部门 ID').toBeTruthy();

    const zeroRoleId = await adminApi.createTestRole({
      roleName: `e2e_零菜单角色_${suffix}`,
      roleKey: `e2e_zero_${compactSuffix}`,
      menuIds: [],
    });
    registerCleanup(async () => {
      await adminApi.deleteRoles([zeroRoleId]);
    });

    const zeroUsername = `e2e_zero_${compactSuffix}`;
    const zeroPassword = `E2e#${Date.now().toString(36).slice(-6)}Az`;
    const zeroUserId = await adminApi.createTestUser({
      username: zeroUsername,
      nickname: `零菜单测试_${compactSuffix}`,
      password: zeroPassword,
      deptId: rootDeptId!,
      roleIds: [zeroRoleId],
    });
    registerCleanup(async () => {
      await adminApi.deleteUsers([zeroUserId], [zeroUsername]);
    });

    const zeroContext = await browser.newContext({ baseURL: primaryBaseUrl });
    const zeroPage = await zeroContext.newPage();
    const detachZero = invariants.attachToPage(zeroPage);
    try {
      await verifyZeroMenuForbiddenLogout(zeroPage, targetVariant, primaryBaseUrl, {
        username: zeroUsername,
        password: zeroPassword,
        tenantCode: '000000',
      });
    } finally {
      detachZero();
      await zeroContext.close();
    }
  });
});
