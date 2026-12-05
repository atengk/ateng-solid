import { expect, test } from '../../src/fixtures/test-fixtures';
import { UserExcelApiClient } from '../../src/clients/user-excel-api-client';
import {
  isDeterministicCiphertext,
  isMaskedEmail,
  isMaskedPhone,
} from '../../src/core/user-excel-rules';
import { initSuperAdminOrgContext, requireMenuNode } from '../../src/pages/org-ui-shared';
import {
  assertUserRowVisibleInTable,
  createE2eIdentitySeed,
  editUserPlaintextThroughUi,
  filterUsersThroughUi,
  gotoUserPageAndWait,
  inspectUserEditPlaintextOnlyThroughUi,
  nextTestMobile,
} from '../../src/pages/user-excel-actions';

/**
 * 工单 `#109` 用户脱敏加密与精确检索闭环验证（`@org @user`）：
 * 串联列表脱敏/编辑真明文、数据库确定性密文 `v1:` 与同明文等价加密、11 位手机号精确检索及 `102002` 冲突拦截。
 *
 * @author Ateng
 * @since 2026-12-01
 */
test.describe('用户脱敏加密与 11 位手机号精确检索 @org @user', () => {
  test('用户列表脱敏、编辑真明文保存、DB 确定性密文、11 位手机号精确检索与 102002 冲突', async ({
    page,
    e2eConfig,
    targetVariant,
    api,
    db,
    registerCleanup,
  }) => {
    test.setTimeout(240_000);
    const { suffix, compactSuffix, adminApi, rbacApi } = await initSuperAdminOrgContext(
      page,
      e2eConfig,
      targetVariant,
      api,
    );
    const { actorPassword } = createE2eIdentitySeed(targetVariant);
    const variantSeed = targetVariant === 'admin-web-vben' ? 3 : 1;
    const userClient = new UserExcelApiClient(adminApi);

    const [deptTree, menuTree] = await Promise.all([
      rbacApi.getDeptTree(),
      rbacApi.getRoleGrantableMenuTree(),
    ]);
    const rootDeptId = deptTree[0]?.id;
    expect(rootDeptId).toBeTruthy();

    const sysDir = requireMenuNode(menuTree, '组织权限');
    const roleId = await adminApi.createTestRole({
      roleName: `e2e_ux_role_${suffix}`,
      roleKey: `e2e_uxrk_${compactSuffix}`,
      menuIds: [
        sysDir.id,
        requireMenuNode(menuTree, '用户管理').id,
        requireMenuNode(menuTree, '用户查询').id,
      ],
    });
    registerCleanup(async () => adminApi.deleteRoles([roleId]));

    const deptId = await adminApi.createTestDept({
      parentId: rootDeptId!,
      deptName: `e2e_ux_dept_${suffix}`,
      sort: 55,
    });
    registerCleanup(async () => adminApi.deleteDept(deptId));

    const phone1 = nextTestMobile('139', variantSeed);
    const phone1Updated = nextTestMobile('138', variantSeed);
    const phone2 = nextTestMobile('137', variantSeed);
    const email1Input = `E2e_U1_${compactSuffix}@Example.COM`;
    const email1Lower = email1Input.toLowerCase();
    const email1UpdatedInput = `E2e_U1New_${compactSuffix}@Example.COM`;
    const email1UpdatedLower = email1UpdatedInput.toLowerCase();
    const email2 = `e2e_u2_${compactSuffix}@example.com`;

    const u1Name = `e2e_ux1_${compactSuffix}`;
    const u2Name = `e2e_ux2_${compactSuffix}`;
    const u1Id = await adminApi.createTestUser({
      username: u1Name,
      nickname: `脱敏一_${compactSuffix}`,
      password: actorPassword,
      deptId,
      roleIds: [roleId],
      phone: phone1,
      email: email1Input,
    });
    registerCleanup(async () => adminApi.deleteUsers([u1Id], [u1Name]));

    const u2Id = await adminApi.createTestUser({
      username: u2Name,
      nickname: `脱敏二_${compactSuffix}`,
      password: actorPassword,
      deptId,
      roleIds: [roleId],
      phone: phone2,
      email: email2,
    });
    registerCleanup(async () => adminApi.deleteUsers([u2Id], [u2Name]));

    // 1. 列表页校验手机号与邮箱双端真实 DOM 脱敏展示
    await gotoUserPageAndWait(page);
    const filteredList = await filterUsersThroughUi(page, { username: u1Name });
    const row1 = filteredList.records.find((r) => r.id === u1Id);
    expect(row1, '用户分页未命中测试账号').toBeTruthy();
    expect(isMaskedPhone(row1?.phone, phone1)).toBe(true);
    expect(isMaskedEmail(row1?.email, email1Lower)).toBe(true);
    await assertUserRowVisibleInTable(page, targetVariant, {
      username: u1Name,
      maskedPhone: row1!.phone!,
      maskedEmail: row1!.email!,
    });

    // 2. DB 探针核验手机号与邮箱以 v1: 确定性密文落盘（零明文）
    const initDbRow = await db.queryOne<{ phone: string; email: string }>(
      'SELECT phone, email FROM sys_user WHERE id = ? AND deleted = 0',
      [u1Id],
    );
    expect(isDeterministicCiphertext(initDbRow?.phone, phone1)).toBe(true);
    expect(isDeterministicCiphertext(initDbRow?.email, email1Lower)).toBe(true);

    // 3. 打开编辑抽屉验证内存真明文与账号只读，随后修改并保存新明文联系方式
    await editUserPlaintextThroughUi(
      page,
      u1Id,
      { username: u1Name, phone: phone1, email: email1Lower },
      { nickname: `真明文改_${compactSuffix}`, phone: phone1Updated, email: email1UpdatedInput },
    );

    // 4. 界面按完整 11 位新手机号精确检索命中，且部分前缀无法模糊检索（验证确定性盲索引）
    const phoneFiltered = await filterUsersThroughUi(page, { phone: phone1Updated });
    expect(phoneFiltered.records.map((r) => r.username)).toEqual([u1Name]);
    const updatedRow = phoneFiltered.records[0]!;
    expect(isMaskedPhone(updatedRow.phone, phone1Updated)).toBe(true);
    expect(isMaskedEmail(updatedRow.email, email1UpdatedLower)).toBe(true);
    await assertUserRowVisibleInTable(page, targetVariant, {
      username: u1Name,
      maskedPhone: updatedRow.phone!,
      maskedEmail: updatedRow.email!,
    });

    const partialPhonePage = await userClient.pageUsers({ phone: phone1Updated.slice(0, 7) });
    expect(partialPhonePage.records).toHaveLength(0);

    // 5. 再次打开编辑抽屉验证保存后回显仍为新真明文，且验证同明文写入产出严格一致的确定性密文
    await inspectUserEditPlaintextOnlyThroughUi(page, u1Id, {
      phone: phone1Updated,
      email: email1UpdatedLower,
    });
    const updatedDbRow = await db.queryOne<{ phone: string; email: string }>(
      'SELECT phone, email FROM sys_user WHERE id = ? AND deleted = 0',
      [u1Id],
    );
    expect(isDeterministicCiphertext(updatedDbRow?.phone, phone1Updated)).toBe(true);
    expect(isDeterministicCiphertext(updatedDbRow?.email, email1UpdatedLower)).toBe(true);
    expect(updatedDbRow?.phone).not.toBe(initDbRow?.phone);

    // 将已释放的 phone1 与小写归一 email1Lower 赋给 u2，核验不同行写入同一明文生成完全相同的 v1: 密文
    await userClient.updateTestUser({
      id: u2Id,
      nickname: `同密文校验_${compactSuffix}`,
      deptId,
      roleIds: [roleId],
      phone: phone1,
      email: email1Lower,
    });
    const u2DbRow = await db.queryOne<{ phone: string; email: string }>(
      'SELECT phone, email FROM sys_user WHERE id = ? AND deleted = 0',
      [u2Id],
    );
    expect(u2DbRow?.phone).toBe(initDbRow?.phone);
    expect(u2DbRow?.email).toBe(initDbRow?.email);

    // 6. 校验重复账号、重复手机号、大小写混排重复邮箱均命中 102002
    await userClient.createUserExpectBizError(
      { username: u1Name, nickname: '重复账号', password: actorPassword, deptId, roleIds: [roleId] },
      [102002],
    );
    await userClient.createUserExpectBizError(
      {
        username: `e2e_dupp_${compactSuffix}`,
        nickname: '重复手机',
        password: actorPassword,
        deptId,
        roleIds: [roleId],
        phone: phone1Updated,
      },
      [102002],
    );
    await userClient.createUserExpectBizError(
      {
        username: `e2e_dupe_${compactSuffix}`,
        nickname: '重复邮箱',
        password: actorPassword,
        deptId,
        roleIds: [roleId],
        email: email1UpdatedLower.toUpperCase(),
      },
      [102002],
    );
    await userClient.updateUserExpectBizError(
      {
        id: u2Id,
        nickname: `冲突改手机_${compactSuffix}`,
        deptId,
        roleIds: [roleId],
        phone: phone1Updated,
        email: email1Lower,
      },
      [102002],
    );
  });
});
