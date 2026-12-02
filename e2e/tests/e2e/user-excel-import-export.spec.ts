import { request as playwrightRequest } from '@playwright/test';
import { expect, test } from '../../src/fixtures/test-fixtures';
import { SolidApiClient } from '../../src/clients/api-client';
import { RbacApiClient } from '../../src/clients/rbac-api-client';
import { UserExcelApiClient } from '../../src/clients/user-excel-api-client';
import { DATA_SCOPE_TYPE } from '../../src/core/org-rbac-rules';
import {
  isDeterministicCiphertext,
  resolveDefaultGenderCode,
  USER_IMPORT_TEMPLATE_HEADERS,
  validateExportedUserWorkbook,
  validateFeedbackRedisRecord,
  validateFeedbackWorkbook,
  validateTemplateWorkbook,
} from '../../src/core/user-excel-rules';
import { buildXlsxBuffer, parseXlsxBuffer } from '../../src/core/xlsx-codec';
import { loginThroughUi } from '../../src/pages/admin-actions';
import { preflightCaptchaMode } from '../../src/pages/auth-actions';
import { requireMenuNode } from '../../src/pages/org-ui-shared';
import {
  createE2eIdentitySeed,
  downloadFeedbackFromModalThroughUi,
  downloadTemplateThroughUi,
  exportFilteredUsersThroughUi,
  filterUsersThroughUi,
  gotoUserPageAndWait,
  nextTestMobile,
  uploadImportThroughUi,
} from '../../src/pages/user-excel-actions';

/**
 * 工单 `#109` Fesod 并发原子导入导出与批注防越权闭环验证（`@org @user @excel`）：
 * 串联 9 列受控模板下载、混合非法行整批 `0` 入库回退与零 `rowData` 泄漏、标红批注 Redis 租户/TTL 及
 * `401`/`403`（跨用户 + 无权限）/ `404` 归属隔离、并发多行导入跨部门/岗位/角色 DB 落盘与 `@ExcelSensitive` 流式脱敏导出。
 *
 * @author Ateng
 * @since 2026-12-01
 */
test.describe('Fesod 并发原子导入导出与批注防越权 @org @user @excel', () => {
  test('9 列受控模板下载、整批 0 入库回退、批注 Redis TTL/403/404 隔离、并发入库与脱敏导出', async ({
    page,
    e2eConfig,
    targetVariant,
    api,
    db,
    redis,
    registerCleanup,
  }) => {
    test.setTimeout(120_000);
    if (!e2eConfig.adminPassword) {
      throw new Error('未解析到超级管理员密码，请配置 E2E_ADMIN_PASSWORD');
    }
    await preflightCaptchaMode(api, false);

    const { suffix, compactSuffix, actorPassword } = createE2eIdentitySeed(targetVariant);
    const variantSeed = targetVariant === 'admin-web-vben' ? 7 : 5;

    const superLogin = await api.login({
      username: e2eConfig.adminUsername,
      password: e2eConfig.adminPassword,
      tenantCode: '000000',
    });
    const adminApi = api.withAuth(superLogin.tokenValue, superLogin.tenantId || '0');
    const rbacApi = new RbacApiClient(adminApi);

    // 1. 构建跨双部门、双岗位与多角色元数据，以及操作人、同权对端与无导入权普通账号
    const [rootTree, menuTree] = await Promise.all([
      rbacApi.getDeptTree(),
      rbacApi.getRoleGrantableMenuTree(),
    ]);
    const rootDept = rootTree[0];
    expect(rootDept?.id).toBeTruthy();

    const sysDir = requireMenuNode(menuTree, '组织权限');
    const staffMenuIds = [
      sysDir.id,
      requireMenuNode(menuTree, '用户管理').id,
      requireMenuNode(menuTree, '用户查询').id,
    ];
    const opMenuIds = [
      ...staffMenuIds,
      requireMenuNode(menuTree, '用户新增').id,
      requireMenuNode(menuTree, '用户修改').id,
      requireMenuNode(menuTree, '用户删除').id,
      requireMenuNode(menuTree, '用户导入').id,
      requireMenuNode(menuTree, '用户导出').id,
    ];

    const opRoleId = await adminApi.createTestRole({
      roleName: `e2e_impop_role_${suffix}`,
      roleKey: `e2e_impoprk_${compactSuffix}`,
      menuIds: opMenuIds,
    });
    registerCleanup(async () => adminApi.deleteRoles([opRoleId]));
    await rbacApi.updateRoleDataScope(opRoleId, { dataScope: DATA_SCOPE_TYPE.ALL });

    const staffRole1Code = `e2e_impst1_${compactSuffix}`;
    const staffRole2Code = `e2e_impst2_${compactSuffix}`;
    const staffRole1Id = await adminApi.createTestRole({
      roleName: `e2e_导入角色一_${suffix}`,
      roleKey: staffRole1Code,
      menuIds: staffMenuIds,
    });
    registerCleanup(async () => adminApi.deleteRoles([staffRole1Id]));
    const staffRole2Id = await adminApi.createTestRole({
      roleName: `e2e_导入角色二_${suffix}`,
      roleKey: staffRole2Code,
      menuIds: staffMenuIds,
    });
    registerCleanup(async () => adminApi.deleteRoles([staffRole2Id]));

    const deptAName = `e2e_impdeptA_${suffix}`;
    const deptBName = `e2e_impdeptB_${suffix}`;
    const deptAId = await adminApi.createTestDept({
      parentId: rootDept!.id,
      deptName: deptAName,
      sort: 60,
    });
    registerCleanup(async () => adminApi.deleteDept(deptAId));
    const deptBId = await adminApi.createTestDept({
      parentId: rootDept!.id,
      deptName: deptBName,
      sort: 61,
    });
    registerCleanup(async () => adminApi.deleteDept(deptBId));

    const post1Code = `e2e_p1_${compactSuffix}`;
    const post2Code = `e2e_p2_${compactSuffix}`;
    const post1Id = await rbacApi.createPost({
      postCode: post1Code,
      postName: `e2e_导入岗一_${suffix}`,
      sort: 10,
    });
    registerCleanup(async () => rbacApi.deletePosts([post1Id]));
    const post2Id = await rbacApi.createPost({
      postCode: post2Code,
      postName: `e2e_导入岗二_${suffix}`,
      sort: 11,
    });
    registerCleanup(async () => rbacApi.deletePosts([post2Id]));

    const opUsername = `e2e_impop_${compactSuffix}`;
    const opUserId = await adminApi.createTestUser({
      username: opUsername,
      nickname: `导入操作员_${compactSuffix}`,
      password: actorPassword,
      deptId: deptAId,
      roleIds: [opRoleId],
    });
    registerCleanup(async () => adminApi.deleteUsers([opUserId], [opUsername]));

    const peerUsername = `e2e_imppeer_${compactSuffix}`;
    const peerUserId = await adminApi.createTestUser({
      username: peerUsername,
      nickname: `同租户对端_${compactSuffix}`,
      password: actorPassword,
      deptId: deptAId,
      roleIds: [opRoleId],
    });
    registerCleanup(async () => adminApi.deleteUsers([peerUserId], [peerUsername]));

    const unprivUsername = `e2e_impunpriv_${compactSuffix}`;
    const unprivUserId = await adminApi.createTestUser({
      username: unprivUsername,
      nickname: `无导入权用户_${compactSuffix}`,
      password: actorPassword,
      deptId: deptAId,
      roleIds: [staffRole1Id],
    });
    registerCleanup(async () => adminApi.deleteUsers([unprivUserId], [unprivUsername]));

    const createIsolatedClient = async (creds?: { username: string; password: string }) => {
      const ctx = await playwrightRequest.newContext();
      registerCleanup(async () => ctx.dispose());
      const baseClient = new SolidApiClient(ctx, e2eConfig.apiBaseUrl);
      if (!creds) {
        return new UserExcelApiClient(baseClient);
      }
      const loginData = await baseClient.login({ ...creds, tenantCode: '000000' });
      return new UserExcelApiClient(baseClient.withAuth(loginData.tokenValue, loginData.tenantId || '0'));
    };

    const [anonExcelClient, peerExcelClient, unprivExcelClient] = await Promise.all([
      createIsolatedClient(),
      createIsolatedClient({ username: peerUsername, password: actorPassword }),
      createIsolatedClient({ username: unprivUsername, password: actorPassword }),
    ]);

    // 2. 校验未登录与无权限直调模板与导出受控拦截，以及非法扩展名/缺表头/501 行 100005 拦截
    await anonExcelClient.downloadTemplateExpectError([401]);
    await anonExcelClient.exportUsersExpectError({}, [401]);
    await unprivExcelClient.downloadTemplateExpectError([403]);

    await peerExcelClient.importUsersExpectError(
      `e2e_bad_${compactSuffix}.csv`,
      Buffer.from('username,nickname\na,b\n', 'utf8'),
      [100005],
      'text/csv',
    );
    await peerExcelClient.importUsersExpectError(
      `e2e_miss_hdr_${compactSuffix}.xlsx`,
      buildXlsxBuffer(['用户账号', '归属部门'], [['e2e_bad_1', deptAName]]),
      [100005],
    );
    const rows501 = Array.from({ length: 501 }, (_item, idx) => [
      `e2e_over_${idx + 1}`,
      `超限${idx + 1}`,
      '',
      '',
      '',
      '',
      '',
      '',
      '',
    ]);
    await peerExcelClient.importUsersExpectError(
      `e2e_over500_${compactSuffix}.xlsx`,
      buildXlsxBuffer(USER_IMPORT_TEMPLATE_HEADERS, rows501),
      [100005],
    );

    // 3. 操作人登录 UI，受控下载 9 列模板并验证表头、批注与下拉校验
    await loginThroughUi(page, targetVariant, {
      username: opUsername,
      password: actorPassword,
      tenantCode: '000000',
    });
    await gotoUserPageAndWait(page);

    const templateBytes = await downloadTemplateThroughUi(page, targetVariant);
    const templateCheck = validateTemplateWorkbook(parseXlsxBuffer(templateBytes));
    expect(templateCheck.valid, templateCheck.reason).toBe(true);

    // 4. 上传混合非法行工作簿（1 合法陪跑行 + 重复账号 + 非法手机 + 越权 super_admin）验证 0 入库与 zero rowData
    const rollbackOkUsername = `e2e_rb_ok_${compactSuffix}`;
    const mixedWorkbookBytes = buildXlsxBuffer(USER_IMPORT_TEMPLATE_HEADERS, [
      [
        rollbackOkUsername,
        '合法陪跑行',
        deptAName,
        post1Code,
        staffRole1Code,
        nextTestMobile('136', variantSeed),
        `e2e_rb_${compactSuffix}@example.com`,
        '男',
        '正常',
      ],
      [opUsername, '库内账号重复', deptAName, '', '', '', '', '', ''],
      [`e2e_badph_${compactSuffix}`, '非法手机号', deptAName, '', '', '12345', '', '', ''],
      [`e2e_badsa_${compactSuffix}`, '越权超管角色', deptAName, '', 'super_admin', '', '', '', ''],
    ]);

    const { rawText, envelope } = await uploadImportThroughUi(
      page,
      targetVariant,
      `e2e_mixed_${compactSuffix}.xlsx`,
      mixedWorkbookBytes,
    );
    expect(rawText).not.toContain('rowData');
    expect(envelope.code).toBe(200);
    expect(envelope.data.totalCount).toBe(4);
    expect(envelope.data.successCount).toBe(0);
    expect(envelope.data.failCount).toBeGreaterThanOrEqual(3);
    expect(envelope.data.errors.map((e) => e.rowNum)).toEqual(
      expect.arrayContaining([3, 4, 5]),
    );
    const feedbackToken = envelope.data.feedbackToken ?? '';
    expect(feedbackToken).toHaveLength(32);

    const rollbackRow = await db.queryOne<{ id: string }>(
      'SELECT id FROM sys_user WHERE username = ? AND deleted = 0',
      [rollbackOkUsername],
    );
    expect(rollbackRow).toBeNull();

    // 5. Redis 探针验证批注双键（meta + bin）的租户/操作人归属与 15 分钟 TTL 约束
    const metaKey = `excel:feedback:meta:${feedbackToken}`;
    const binKey = `excel:feedback:bin:${feedbackToken}`;
    const [metaRaw, binExists, metaTtl, binTtl] = await Promise.all([
      redis.get(metaKey),
      redis.exists(binKey),
      redis.ttl(metaKey),
      redis.ttl(binKey),
    ]);
    expect(binExists).toBe(true);
    const redisCheck = validateFeedbackRedisRecord({
      metaRaw,
      metaTtlSeconds: metaTtl,
      binTtlSeconds: binTtl,
      expectedTenantId: '0',
      expectedOperatorUserId: opUserId,
    });
    expect(redisCheck.valid, redisCheck.reason).toBe(true);

    // 6. 本人 UI 下载标红批注并校验第 2 合法行零误标红；校验 401 / 跨用户 403 / 无权 403 / 无效 Token 404
    const feedbackBytes = await downloadFeedbackFromModalThroughUi(
      page,
      targetVariant,
      feedbackToken,
    );
    const feedbackCheck = validateFeedbackWorkbook(parseXlsxBuffer(feedbackBytes), [3, 4, 5], [2]);
    expect(feedbackCheck.valid, feedbackCheck.reason).toBe(true);

    await anonExcelClient.downloadFeedbackExpectError(feedbackToken, [401]);
    await peerExcelClient.downloadFeedbackExpectError(feedbackToken, [403]);
    await unprivExcelClient.downloadFeedbackExpectError(feedbackToken, [403]);
    await peerExcelClient.downloadFeedbackExpectError('a'.repeat(32), [404]);
    await peerExcelClient.downloadFeedbackExpectError('invalid-short-token', [404]);

    // 7. 并发导入（UI 3 行跨双部门工作簿与对端 1 行工作簿并发提交），核验 DB 全部落盘、独立随机盐与全员密文
    const validPrefix = `e2e_ok_${compactSuffix}_`;
    const validUser1 = `${validPrefix}1`;
    const validUser2 = `${validPrefix}2`;
    const validUser3 = `${validPrefix}3`;
    const concurrentUser = `${validPrefix}c`;
    const validPhone1 = nextTestMobile('136', variantSeed + 1);
    const validPhone2 = nextTestMobile('137', variantSeed + 1);
    const validPhoneC = nextTestMobile('138', variantSeed + 2);
    const validEmail1Mixed = `E2e_Ok1_${compactSuffix}@Example.COM`;
    const validEmail2 = `e2e_ok2_${compactSuffix}@example.com`;
    const validEmailC = `e2e_okc_${compactSuffix}@example.com`;

    registerCleanup(async () => {
      const rows = await db.queryAll<{ id: string; username: string }>(
        'SELECT id, username FROM sys_user WHERE username IN (?, ?, ?, ?) AND deleted = 0',
        [validUser1, validUser2, validUser3, concurrentUser],
      );
      if (rows.length > 0) {
        await adminApi.deleteUsers(
          rows.map((r) => r.id),
          rows.map((r) => r.username),
        );
      }
    });

    const validWorkbookBytes = buildXlsxBuffer(USER_IMPORT_TEMPLATE_HEADERS, [
      [
        validUser1,
        '合法导入一',
        `${rootDept!.deptName}/${deptAName}`,
        `${post1Code},${post2Code}`,
        `${staffRole1Code},${staffRole2Code}`,
        validPhone1,
        validEmail1Mixed,
        '男',
        '正常',
      ],
      [
        validUser2,
        '合法导入二',
        deptBName,
        post1Code,
        staffRole1Code,
        validPhone2,
        validEmail2,
        '女',
        '停用',
      ],
      [validUser3, '合法导入三', deptAName, '', '', '', '', '', ''],
    ]);
    const concurrentWorkbookBytes = buildXlsxBuffer(USER_IMPORT_TEMPLATE_HEADERS, [
      [
        concurrentUser,
        '并发协同用户',
        deptBName,
        post2Code,
        staffRole2Code,
        validPhoneC,
        validEmailC,
        '男',
        '正常',
      ],
    ]);

    const [validUploadRes, concurrentUploadRes] = await Promise.all([
      uploadImportThroughUi(page, targetVariant, `e2e_valid_${compactSuffix}.xlsx`, validWorkbookBytes),
      peerExcelClient.importUsersRaw(`e2e_conc_${compactSuffix}.xlsx`, concurrentWorkbookBytes),
    ]);
    expect(validUploadRes.envelope.code).toBe(200);
    expect(validUploadRes.envelope.data.totalCount).toBe(3);
    expect(validUploadRes.envelope.data.successCount).toBe(3);
    expect(validUploadRes.envelope.data.failCount).toBe(0);
    expect(validUploadRes.envelope.data.errors).toEqual([]);
    expect(validUploadRes.envelope.data.feedbackToken).toBeNull();
    expect(concurrentUploadRes.envelope.code).toBe(200);
    expect(concurrentUploadRes.envelope.data.successCount).toBe(1);

    const importedDbUsers = await db.queryAll<{
      id: string;
      username: string;
      dept_id: string;
      password: string;
      pwd_update_time: string | null;
      phone: string | null;
      email: string | null;
      gender: string;
      status: number;
    }>(
      'SELECT id, username, dept_id, password, pwd_update_time, phone, email, gender, status FROM sys_user WHERE username IN (?, ?, ?, ?) AND deleted = 0 ORDER BY username ASC',
      [validUser1, validUser2, validUser3, concurrentUser],
    );
    expect(importedDbUsers).toHaveLength(4);
    expect(new Set(importedDbUsers.map((u) => u.password)).size).toBe(4);
    for (const dbUser of importedDbUsers) {
      expect(dbUser.pwd_update_time).toBeNull();
    }

    const dbU1 = importedDbUsers.find((u) => u.username === validUser1)!;
    const dbU2 = importedDbUsers.find((u) => u.username === validUser2)!;
    const dbU3 = importedDbUsers.find((u) => u.username === validUser3)!;
    const dbUC = importedDbUsers.find((u) => u.username === concurrentUser)!;

    const genderItems = await adminApi.getActiveDictDataByType('sys_user_gender');
    const expectedDefaultGender = resolveDefaultGenderCode(genderItems);

    expect(dbU1.dept_id).toBe(deptAId);
    expect(dbU2.dept_id).toBe(deptBId);
    expect(dbU3.dept_id).toBe(deptAId);
    expect(dbUC.dept_id).toBe(deptBId);

    expect(isDeterministicCiphertext(dbU1.phone, validPhone1)).toBe(true);
    expect(isDeterministicCiphertext(dbU1.email, validEmail1Mixed.toLowerCase())).toBe(true);
    expect(isDeterministicCiphertext(dbU2.phone, validPhone2)).toBe(true);
    expect(isDeterministicCiphertext(dbU2.email, validEmail2)).toBe(true);
    expect(isDeterministicCiphertext(dbUC.phone, validPhoneC)).toBe(true);
    expect(isDeterministicCiphertext(dbUC.email, validEmailC)).toBe(true);

    expect(dbU1.gender).toBe('0');
    expect(Number(dbU1.status)).toBe(0);
    expect(dbU2.gender).toBe('1');
    expect(Number(dbU2.status)).toBe(1);
    expect(dbU3.gender).toBe(expectedDefaultGender);
    expect(Number(dbU3.status)).toBe(0);

    const [u1Posts, u1Roles, u2Posts, u2Roles] = await Promise.all([
      db.queryAll<{ post_id: string }>('SELECT post_id FROM sys_user_post WHERE user_id = ?', [dbU1.id]),
      db.queryAll<{ role_id: string }>('SELECT role_id FROM sys_user_role WHERE user_id = ?', [dbU1.id]),
      db.queryAll<{ post_id: string }>('SELECT post_id FROM sys_user_post WHERE user_id = ?', [dbU2.id]),
      db.queryAll<{ role_id: string }>('SELECT role_id FROM sys_user_role WHERE user_id = ?', [dbU2.id]),
    ]);
    expect(u1Posts.map((r) => r.post_id).sort()).toEqual([post1Id, post2Id].sort());
    expect(u1Roles.map((r) => r.role_id).sort()).toEqual([staffRole1Id, staffRole2Id].sort());
    expect(u2Posts.map((r) => r.post_id)).toEqual([post1Id]);
    expect(u2Roles.map((r) => r.role_id)).toEqual([staffRole1Id]);

    // 8. 按导入前缀在界面筛选并触发流式导出，校验合法 .xlsx 载荷、无密码列与 @ExcelSensitive 脱敏
    await filterUsersThroughUi(page, { username: validPrefix });
    const exportedBytes = await exportFilteredUsersThroughUi(page, targetVariant);
    const exportCheck = validateExportedUserWorkbook(parseXlsxBuffer(exportedBytes), [
      { username: validUser1, plainPhone: validPhone1, plainEmail: validEmail1Mixed },
      { username: validUser2, plainPhone: validPhone2, plainEmail: validEmail2 },
      { username: validUser3 },
      { username: concurrentUser, plainPhone: validPhoneC, plainEmail: validEmailC },
    ]);
    expect(exportCheck.valid, exportCheck.reason).toBe(true);
  });
});
