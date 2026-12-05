import { expect, request as playwrightRequest } from '@playwright/test';
import {
  assertCloudInternalShellsReady,
  callThroughGatewayAndVerifyHeaders,
} from '../../src/clients/cloud-probe-client';
import { ExtNoticeApiClient } from '../../src/clients/ext-notice-api-client';
import { RbacApiClient } from '../../src/clients/rbac-api-client';
import { TenantGovernanceApi } from '../../src/clients/tenant-api-client';
import { assertSameTokenRejected } from '../../src/core/cloud-parity-rules';
import {
  assertAdminProfileExcludesNotice,
  assertAdminProfileExtNoticeOn,
  assertMenuTreeExcludesExtNotice,
  assertMenuTreeHasExtNotice,
  assertNoticeBizUrlRejected,
  assertNoticeSseForbidden,
  formatServerDateTime,
} from '../../src/core/ext-notice-rules';
import { test } from '../../src/fixtures/test-fixtures';
import {
  createNoticeThroughUi,
  hideInboxNoticeThroughUi,
  loginNoticeThroughUi,
  markAllReadFromInboxThroughUi,
  openNoticeBellDrawerThroughUi,
  openNoticeInboxPageThroughUi,
  openNoticeManagePageThroughUi,
  readBellNoticeDetailAndVerifyPlainText,
  resetToPlatformPreservingNoticeThroughUi,
  revokeNoticeThroughUi,
  switchTenantPreservingNoticeThroughUi,
} from '../../src/pages/ext-notice-actions';
import { preflightTenantMode } from '../../src/pages/tenant-actions';

/**
 * 工单 #151 `ext-notice` 双端双态全栈 E2E 黑盒验收（`@ext-notice`）：
 * 1. 核验多租户套餐门控（未购租户菜单/铃铛隐身且收件箱/SSE 被拒、授权后显现）、零菜单账号 `/403` 防绕过与 Cloud 网关穿透防护；
 * 2. 核验正交体裁（ANNOUNCEMENT/MESSAGE）、定时发布/编辑/退回草稿、REVOKED 不可逆终态、bizUrl 防外链（111005）、
 *    ALL 全员零扇出及新用户过滤入职前历史公告、个人隐藏不伪造已读、两步全部已读与 XSS 纯文本渲染；
 * 3. 核验超管跨租户观察态下铃铛/收件箱/SSE 始终锁定归属租户 `"0"` 不断连、Header 鉴权实时收信与强退立即断连。
 *
 * @author Ateng
 * @since 2026-12-05
 */

const BASE_TENANT_PACKAGE_MENU_IDS = [
  '1000',
  '1100',
  '1101',
  '1102',
  '1103',
  '1104',
  '1200',
  '1201',
  '1400',
  '1401',
  '1500',
  '1501',
  '2000',
  '2200',
  '2201',
];

const EXT_NOTICE_MENU_IDS = ['52000', '52001', '52002', '52003', '52004', '52005', '52006'];

test.describe('ext-notice 全栈黑盒验收闭环 @ext-notice', () => {
  test('套餐隔离、零菜单拦截、正交生命周期、零扇出与新用户过滤、隐藏不伪造已读及Cloud防护', async ({
    page,
    e2eConfig,
    targetVariant,
    api,
    db,
    registerCleanup,
  }) => {
    test.setTimeout(e2eConfig.serverMode === 'cloud' ? 540_000 : 360_000);
    await preflightTenantMode(api, true);

    const reqCtx = await playwrightRequest.newContext();
    registerCleanup(async () => reqCtx.dispose());

    // 1. 平台超管登录并校验 ext-notice 种子与 Cloud 网关双路由/零信任拦截
    const superLogin = await api.login({
      tenantCode: '000000',
      username: e2eConfig.adminUsername,
      password: e2eConfig.adminPassword,
    });
    const superAdminApi = api.withAuth(superLogin.tokenValue, '0');
    registerCleanup(async () => {
      await superAdminApi.logout().catch(() => {});
    });

    const [superInfo, superRoutes] = await Promise.all([
      superAdminApi.getAuthInfo(),
      superAdminApi.getAuthRoutes(),
    ]);
    assertAdminProfileExtNoticeOn(superInfo, '平台超管开启态 /admin/auth/info');
    assertMenuTreeHasExtNotice(superRoutes, '平台超管开启态 /admin/auth/routes');

    const dbMenus = await db.queryAll<{ id: string | number }>(
      'SELECT id FROM sys_menu WHERE id BETWEEN 52000 AND 52006 AND deleted = 0 ORDER BY id',
    );
    expect(dbMenus, 'ext-notice 启用后 sys_menu 应存在 52000~52006 确定性种子').toHaveLength(7);

    const superNoticeProbe = new ExtNoticeApiClient(
      superAdminApi,
      e2eConfig.apiBaseUrl,
      superLogin.tokenValue,
      '0',
    );

    // SSE 严禁接受 ?userId / ?tenantId 查询覆盖参数
    for (const overrideQuery of [{ userId: '1' }, { tenantId: '999999' }]) {
      const rejected = await superNoticeProbe.probeSseRejection({ queryParams: overrideQuery });
      assertNoticeSseForbidden(rejected, `SSE 禁用查询参数 ${JSON.stringify(overrideQuery)}`);
    }

    if (e2eConfig.serverMode === 'cloud') {
      await assertCloudInternalShellsReady(
        reqCtx,
        e2eConfig.cloudAuthUrl,
        e2eConfig.cloudSystemUrl,
      );
      await callThroughGatewayAndVerifyHeaders(superAdminApi, 'GET', '/admin/ext/notice/page', {
        params: { current: 1, size: 5 },
      });

      const directResp = await reqCtx.fetch(
        `${e2eConfig.cloudSystemUrl.replace(/\/+$/, '')}/admin/ext/notice/page`,
        {
          method: 'GET',
          headers: { 'satoken-admin': superLogin.tokenValue, 'X-Tenant-Id': '0' },
          timeout: 10_000,
        },
      );
      assertSameTokenRejected(
        {
          status: directResp.status(),
          headers: directResp.headers(),
          bodyText: await directResp.text(),
        },
        '直连 cloud-system /admin/ext/notice/page (无 SA-SAME-TOKEN)',
      );
    }

    // 2. 创建未购买 ext-notice 套餐的隔离租户，核验菜单/铃铛隐身且收件箱/SSE 均拒绝；授权后自动恢复可见
    const tenantApi = new TenantGovernanceApi(superAdminApi);
    const suffix = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    const pkgName = `e2e_notice_pkg_${suffix}`;
    const tenantCode = `e2e_nt_${suffix}`;
    const tenantName = `e2e_通知测试租户_${suffix}`;
    const tenantAdminUsername = `e2e_ntadm_${suffix}`;
    const tenantAdminPassword = `ExtNotice#${Date.now().toString(36).slice(-4)}Az`;

    const createdNoticeIds: string[] = [];
    let packageDeleted = false;
    let tenantDeleted = false;

    const packageId = await tenantApi.createTestPackage({
      packageName: pkgName,
      menuIds: [...BASE_TENANT_PACKAGE_MENU_IDS],
    });
    registerCleanup(async () => {
      if (!packageDeleted) {
        await tenantApi.deletePackages([packageId]).catch(() => {});
      }
    });

    const createdTenant = await tenantApi.createTestTenant({
      tenantCode,
      tenantName,
      packageId,
      accountCount: 10,
      adminUsername: tenantAdminUsername,
      adminPassword: tenantAdminPassword,
    });
    const tenantId = createdTenant.tenantId;
    registerCleanup(async () => {
      if (createdNoticeIds.length > 0) {
        const tenantNoticeApi = new ExtNoticeApiClient(
          superAdminApi.withTenant(tenantId),
          e2eConfig.apiBaseUrl,
        );
        for (const nid of createdNoticeIds) {
          const detail = await tenantNoticeApi.getNoticeDetail(nid).catch(() => null);
          if (detail?.status === 'PUBLISHED') {
            await tenantNoticeApi.revokeNotice(nid).catch(() => {});
          } else if (detail?.status === 'SCHEDULED') {
            await tenantNoticeApi.cancelSchedule(nid).catch(() => {});
          }
        }
        await tenantNoticeApi.deleteNotices(createdNoticeIds).catch(() => {});
      }
      if (!tenantDeleted) {
        await tenantApi.deleteTestTenants([tenantId], [tenantCode]).catch(() => {});
      }
    });

    const tenantAdminLoginNoNotice = await api.login({
      tenantCode,
      username: tenantAdminUsername,
      password: tenantAdminPassword,
    });
    const noNoticeApi = api.withAuth(tenantAdminLoginNoNotice.tokenValue, tenantId);
    const noNoticeExtApi = new ExtNoticeApiClient(
      noNoticeApi,
      e2eConfig.apiBaseUrl,
      tenantAdminLoginNoNotice.tokenValue,
      tenantId,
    );

    const noNoticeUi = await loginNoticeThroughUi(
      page,
      targetVariant,
      { tenantCode, username: tenantAdminUsername, password: tenantAdminPassword },
      { expectNoticeOn: false, expectNoticeMenu: false },
    );
    expect(noNoticeUi.profile.enabledExtensions).not.toContain('notice');

    for (const forbiddenPath of ['/admin/ext/notice/inbox/page', '/admin/ext/notice/unread-count']) {
      const probe = await noNoticeExtApi.probeRaw('GET', forbiddenPath);
      expect(
        probe.status === 403 || probe.code === 403,
        `未购套餐租户直访 ${forbiddenPath} 应被拦截，实际: ${JSON.stringify(probe)}`,
      ).toBe(true);
    }
    const noNoticeSse = await noNoticeExtApi.probeSseRejection();
    assertNoticeSseForbidden(noNoticeSse, '未购套餐租户直连 SSE');
    await noNoticeApi.logout().catch(() => {});

    // 为测试租户套餐追加 ext-notice 52000~52006 并授予租户管理员角色对应管理菜单权限
    await tenantApi.updateTestPackage({
      id: packageId,
      packageName: pkgName,
      menuIds: [...BASE_TENANT_PACKAGE_MENU_IDS, ...EXT_NOTICE_MENU_IDS],
    });
    const scopedSuperApi = superAdminApi.withTenant(tenantId);
    const tenantRbac = new RbacApiClient(scopedSuperApi);
    const tenantRolePage = await tenantRbac.pageRoles({ roleKey: 'tenant_admin' });
    const tenantAdminRole = tenantRolePage.records.find((r) => r.roleKey === 'tenant_admin');
    expect(tenantAdminRole, `租户 ${tenantId} 缺少 tenant_admin 角色`).toBeDefined();
    await scopedSuperApi.call<void>('PUT', '/admin/system/role', {
      data: {
        id: tenantAdminRole!.id,
        roleName: tenantAdminRole!.roleName,
        roleKey: tenantAdminRole!.roleKey,
        sort: tenantAdminRole!.sort ?? 1,
        status: tenantAdminRole!.status ?? 0,
        menuCheckStrictly: true,
        menuIds: [...BASE_TENANT_PACKAGE_MENU_IDS, ...EXT_NOTICE_MENU_IDS],
      },
    });

    const tenantAdminLogin = await api.login({
      tenantCode,
      username: tenantAdminUsername,
      password: tenantAdminPassword,
    });
    const tenantAdminApi = api.withAuth(tenantAdminLogin.tokenValue, tenantId);
    const tenantAdminNoticeApi = new ExtNoticeApiClient(
      tenantAdminApi,
      e2eConfig.apiBaseUrl,
      tenantAdminLogin.tokenValue,
      tenantId,
    );
    registerCleanup(async () => {
      await tenantAdminApi.logout().catch(() => {});
    });

    // 3. 在已开通 notice 租户内创建零菜单账号 U0 与普通成员 U1 / U2
    const tenantDepts = await tenantAdminNoticeApi.listTargetDepts();
    expect(tenantDepts.length, '租户至少应存在根部门').toBeGreaterThan(0);
    const rootDeptId = tenantDepts[0]!.id;
    const genders = await scopedSuperApi.getActiveDictDataByType('sys_user_gender');
    const genderVal = genders[0]?.dictValue ?? '0';

    const zeroMenuRoleId = await scopedSuperApi.createTestRole({
      roleName: `e2e_role_zero_${suffix}`,
      roleKey: `e2e_role_zero_${suffix}`,
      menuIds: [],
    });
    const memberRoleId = await scopedSuperApi.createTestRole({
      roleName: `e2e_role_mbr_${suffix}`,
      roleKey: `e2e_role_mbr_${suffix}`,
      menuIds: ['1000', '1100', '1101'],
    });
    registerCleanup(async () => {
      await scopedSuperApi.deleteRoles([zeroMenuRoleId, memberRoleId]).catch(() => {});
    });

    const zeroUsername = `e2e_nz_${suffix}`;
    const u1Username = `e2e_nu1_${suffix}`;
    const u2Username = `e2e_nu2_${suffix}`;
    const u3Username = `e2e_nu3_${suffix}`;

    const zeroUserId = await scopedSuperApi.createTestUser({
      username: zeroUsername,
      nickname: `零菜单_${suffix}`,
      password: tenantAdminPassword,
      deptId: rootDeptId,
      roleIds: [zeroMenuRoleId],
      gender: genderVal,
    });
    const u1UserId = await scopedSuperApi.createTestUser({
      username: u1Username,
      nickname: `成员一_${suffix}`,
      password: tenantAdminPassword,
      deptId: rootDeptId,
      roleIds: [memberRoleId],
      gender: genderVal,
    });
    const u2UserId = await scopedSuperApi.createTestUser({
      username: u2Username,
      nickname: `成员二_${suffix}`,
      password: tenantAdminPassword,
      deptId: rootDeptId,
      roleIds: [memberRoleId],
      gender: genderVal,
    });

    const createdUserIds: string[] = [zeroUserId, u1UserId, u2UserId];
    const createdUsernames: string[] = [zeroUsername, u1Username, u2Username];
    registerCleanup(async () => {
      await scopedSuperApi.deleteUsers(createdUserIds, createdUsernames).catch(() => {});
    });

    // 验证零菜单账号 U0 被隔离至 /403（admin-web 需在访问受保护或无权扩展路由时收敛至 /403），且退出按钮可用
    await loginNoticeThroughUi(
      page,
      targetVariant,
      { tenantCode, username: zeroUsername, password: tenantAdminPassword },
      { expectNoticeOn: true, expectNoticeMenu: false, expectZeroMenu: true },
    );
    await page.goto('/ext/notice/inbox');
    await expect(page).toHaveURL(/\/403/);
    await expect(page.getByTestId('notice-bell-trigger')).toHaveCount(0);
    await page.goto('/ext/notice');
    await expect(page).toHaveURL(/\/403/);
    const zeroLogoutBtn = page.getByTestId('forbidden-logout-btn');
    await expect(zeroLogoutBtn).toBeVisible();
    await zeroLogoutBtn.click();
    await expect(page).toHaveURL(/\/login/);

    // 4. 负向边界：bizUrl 防外链 (111005)、非 ALL 空目标 (111006)、SCHEDULE 过去时间 (111008)
    for (const badBizUrl of [
      'https://evil.example.com/steal',
      'http://127.0.0.1/admin',
      '//evil.example.com/phish',
      '/system/../secret',
      '/system/user?a=1',
    ]) {
      const code = await tenantAdminNoticeApi.createNoticeExpectBizError(
        {
          title: `e2e_bad_url_${suffix}`,
          content: '非法跳转校验',
          noticeType: 'ANNOUNCEMENT',
          level: 'NORMAL',
          targetType: 'ALL',
          bizUrl: badBizUrl,
          publishAction: 'DRAFT',
        },
        [111005],
      );
      assertNoticeBizUrlRejected({ status: 400, code }, `bizUrl="${badBizUrl}"`);
    }

    await tenantAdminNoticeApi.createNoticeExpectBizError(
      {
        title: `e2e_empty_targets_${suffix}`,
        content: '定向空目标拦截',
        noticeType: 'MESSAGE',
        level: 'NORMAL',
        targetType: 'USER',
        targetIds: [],
        publishAction: 'PUBLISH',
      },
      [111006],
    );

    const pastTime = formatServerDateTime(new Date(Date.now() - 120_000));
    await tenantAdminNoticeApi.createNoticeExpectBizError(
      {
        title: `e2e_past_sched_${suffix}`,
        content: '过去时间拦截',
        noticeType: 'ANNOUNCEMENT',
        level: 'NORMAL',
        targetType: 'ALL',
        publishAction: 'SCHEDULE',
        publishTime: pastTime,
      },
      [111008],
    );

    // 5. 验证定时发布创建 ➔ 定时态修改 ➔ 取消定时退回草稿，及 ALL 全员零扇出 + 新员工过滤历史公告
    const futureTime = formatServerDateTime(new Date(Date.now() + 600_000));
    const schedId = await tenantAdminNoticeApi.createNotice({
      title: `e2e_sched_title_${suffix}`,
      content: '定时初始正文',
      noticeType: 'ANNOUNCEMENT',
      level: 'IMPORTANT',
      targetType: 'ALL',
      publishAction: 'SCHEDULE',
      publishTime: futureTime,
    });
    createdNoticeIds.push(schedId);
    const schedDetail1 = await tenantAdminNoticeApi.getNoticeDetail(schedId);
    expect(schedDetail1.status).toBe('SCHEDULED');

    await tenantAdminNoticeApi.updateNotice(schedId, {
      title: `e2e_sched_edited_${suffix}`,
      content: '定时已修改正文',
      noticeType: 'ANNOUNCEMENT',
      level: 'IMPORTANT',
      targetType: 'ALL',
      publishAction: 'SCHEDULE',
      publishTime: futureTime,
    });
    const schedDetail2 = await tenantAdminNoticeApi.getNoticeDetail(schedId);
    expect(schedDetail2.title).toBe(`e2e_sched_edited_${suffix}`);

    await tenantAdminNoticeApi.cancelSchedule(schedId);
    const schedDraft = await tenantAdminNoticeApi.getNoticeDetail(schedId);
    expect(schedDraft.status).toBe('DRAFT');

    // 发布全员零扇出公告 A1，检查 DB 回执条数为 0；等待 1.5s 后创建新人 U3，断言 U3 看不到 A1
    const a1Title = `e2e_all_ann_${suffix}`;
    const a1Id = await tenantAdminNoticeApi.createNotice({
      title: a1Title,
      content: '全员广播零扇出正文',
      noticeType: 'ANNOUNCEMENT',
      level: 'NORMAL',
      targetType: 'ALL',
      publishAction: 'PUBLISH',
    });
    createdNoticeIds.push(a1Id);

    const fanoutReceipts = await db.queryOne<{ cnt: number | string }>(
      'SELECT COUNT(*) AS cnt FROM ext_notice_receipt WHERE tenant_id = ? AND notice_id = ?',
      [tenantId, a1Id],
    );
    expect(Number(fanoutReceipts?.cnt ?? 0), 'ALL 全员公告发布时应零扇出不预写回执').toBe(0);

    await page.waitForTimeout(1_500);
    const u3UserId = await scopedSuperApi.createTestUser({
      username: u3Username,
      nickname: `新人三_${suffix}`,
      password: tenantAdminPassword,
      deptId: rootDeptId,
      roleIds: [memberRoleId],
      gender: genderVal,
    });
    createdUserIds.push(u3UserId);
    createdUsernames.push(u3Username);

    const u3Login = await api.login({
      tenantCode,
      username: u3Username,
      password: tenantAdminPassword,
    });
    const u3Api = api.withAuth(u3Login.tokenValue, tenantId);
    const u3NoticeApi = new ExtNoticeApiClient(u3Api, e2eConfig.apiBaseUrl);
    const u3Inbox = await u3NoticeApi.pageInbox({ current: 1, size: 20 });
    expect(
      u3Inbox.records.some((r) => r.id === a1Id),
      '新入职员工不应看到创建时间之前的历史全员公告 A1',
    ).toBe(false);
    await u3Api.logout().catch(() => {});

    // 6. 租户管理员通过真实 UI 创建并立即发布带 XSS 载荷与 /profile bizUrl 的紧急全员站内信 M1
    await loginNoticeThroughUi(
      page,
      targetVariant,
      { tenantCode, username: tenantAdminUsername, password: tenantAdminPassword },
      { expectNoticeOn: true, expectNoticeMenu: true },
    );
    await openNoticeManagePageThroughUi(page);

    const m1Title = `e2e_ui_msg_${suffix}`;
    const xssPlainText = `XSS防注入第一行\n<script>window.__xssFired=1</script><img src=x onerror=alert(1)>`;
    const m1Id = await createNoticeThroughUi(page, targetVariant, {
      title: m1Title,
      content: xssPlainText,
      noticeType: 'MESSAGE',
      level: 'URGENT',
      targetType: 'ALL',
      bizUrl: '/profile',
      publishAction: 'PUBLISH',
    });
    createdNoticeIds.push(m1Id);

    // 额外定向仅投递给 U1 的消息 M2（用于后续验证全部已读与不可逆 REVOKED），并补充 ROLE/DEPT 定向投递验证
    const m2Title = `e2e_targeted_u1_${suffix}`;
    const m2Id = await tenantAdminNoticeApi.createNotice({
      title: m2Title,
      content: '定向发给成员一的业务触达',
      noticeType: 'MESSAGE',
      level: 'IMPORTANT',
      targetType: 'USER',
      targetIds: [u1UserId],
      publishAction: 'PUBLISH',
    });
    createdNoticeIds.push(m2Id);

    const mRoleId = await tenantAdminNoticeApi.createNotice({
      title: `e2e_targeted_role_${suffix}`,
      content: '按普通成员角色定向投递验证',
      noticeType: 'MESSAGE',
      level: 'NORMAL',
      targetType: 'ROLE',
      targetIds: [memberRoleId],
      publishAction: 'PUBLISH',
    });
    createdNoticeIds.push(mRoleId);

    const mDeptId = await tenantAdminNoticeApi.createNotice({
      title: `e2e_targeted_dept_${suffix}`,
      content: '按租户根部门定向投递验证',
      noticeType: 'MESSAGE',
      level: 'NORMAL',
      targetType: 'DEPT',
      targetIds: [rootDeptId],
      publishAction: 'PUBLISH',
    });
    createdNoticeIds.push(mDeptId);

    // 检查 U2 不应看到 M2（USER 定向仅投给 U1），但应看到 M1（ALL）、mRoleId（ROLE）及 mDeptId（DEPT）
    const u2Login = await api.login({
      tenantCode,
      username: u2Username,
      password: tenantAdminPassword,
    });
    const u2Api = api.withAuth(u2Login.tokenValue, tenantId);
    const u2Inbox = await new ExtNoticeApiClient(u2Api, e2eConfig.apiBaseUrl).pageInbox({
      current: 1,
      size: 20,
    });
    expect(u2Inbox.records.some((r) => r.id === m2Id)).toBe(false);
    expect(u2Inbox.records.some((r) => r.id === m1Id)).toBe(true);
    expect(u2Inbox.records.some((r) => r.id === mRoleId), 'ROLE 定向消息应送达成员二').toBe(true);
    expect(u2Inbox.records.some((r) => r.id === mDeptId), 'DEPT 定向消息应送达成员二').toBe(true);
    await u2Api.logout().catch(() => {});

    // 登出管理员并切为普通成员 U1 登录浏览器 UI：测铃铛抽屉、XSS纯文本、隐藏不伪造已读与全部已读
    await tenantAdminApi.logout().catch(() => {});
    const u1UiLogin = await loginNoticeThroughUi(
      page,
      targetVariant,
      { tenantCode, username: u1Username, password: tenantAdminPassword },
      { expectNoticeOn: true, expectNoticeMenu: false },
    );
    const u1Api = api.withAuth(u1UiLogin.auth.tokenValue, tenantId);
    const u1NoticeApi = new ExtNoticeApiClient(u1Api, e2eConfig.apiBaseUrl);

    await openNoticeBellDrawerThroughUi(page);
    await readBellNoticeDetailAndVerifyPlainText(
      page,
      targetVariant,
      m1Id,
      m1Title,
      '<script>window.__xssFired=1</script>',
    );
    const xssFlag = await page.evaluate(
      () => (window as unknown as { __xssFired?: number }).__xssFired ?? 0,
    );
    expect(xssFlag).toBe(0);

    // 成员 U1 前往收件箱隐藏未读全员公告 A1：验证 A1 消失但 DB is_read=0, is_hidden=1（不伪造已读）
    await openNoticeInboxPageThroughUi(page);
    await hideInboxNoticeThroughUi(page, targetVariant, a1Id);

    const hiddenReceiptRow = await db.queryOne<{ is_read: number; is_hidden: number }>(
      'SELECT is_read, is_hidden FROM ext_notice_receipt WHERE tenant_id = ? AND notice_id = ? AND user_id = ?',
      [tenantId, a1Id, u1UserId],
    );
    expect(hiddenReceiptRow).not.toBeNull();
    expect(Number(hiddenReceiptRow!.is_hidden)).toBe(1);
    expect(Number(hiddenReceiptRow!.is_read), '个人隐藏通知严禁顺带伪造 is_read=1').toBe(0);

    // 一键全部已读后，U1 未读数归零，定向 M2 标为已读
    await markAllReadFromInboxThroughUi(page, targetVariant);
    await expect
      .poll(async () => u1NoticeApi.getUnreadCount(), { timeout: 10_000 })
      .toBe(0);

    // 7. 重登租户管理员在管理页面撤回 M2，断言 REVOKED 不可逆且 U1 收件箱立即隐身
    const reAuthAdmin = await api.login({
      tenantCode,
      username: tenantAdminUsername,
      password: tenantAdminPassword,
    });
    const reAdminApi = api.withAuth(reAuthAdmin.tokenValue, tenantId);
    const reAdminNoticeApi = new ExtNoticeApiClient(reAdminApi, e2eConfig.apiBaseUrl);
    registerCleanup(async () => {
      await reAdminApi.logout().catch(() => {});
    });

    await loginNoticeThroughUi(
      page,
      targetVariant,
      { tenantCode, username: tenantAdminUsername, password: tenantAdminPassword },
      { expectNoticeOn: true, expectNoticeMenu: true },
    );
    await openNoticeManagePageThroughUi(page);
    await revokeNoticeThroughUi(page, targetVariant, m2Id);

    const revokedDetail = await reAdminNoticeApi.getNoticeDetail(m2Id);
    expect(revokedDetail.status).toBe('REVOKED');
    expect(revokedDetail.revokeTime).toBeTruthy();

    const u1AfterRevokeInbox = await u1NoticeApi.pageInbox({ current: 1, size: 20 });
    expect(u1AfterRevokeInbox.records.some((r) => r.id === m2Id)).toBe(false);

    // 撤回后不可再发布
    await reAdminNoticeApi.publishNoticeExpectBizError(m2Id, [111002], {
      publishAction: 'PUBLISH',
    });

    // 最后回收租户扩展菜单并清理资源
    await tenantApi.updateTestPackage({
      id: packageId,
      packageName: pkgName,
      menuIds: [...BASE_TENANT_PACKAGE_MENU_IDS],
    });
    await tenantNoticeApiCleanupBeforeDelete(reAdminNoticeApi, createdNoticeIds);
    createdNoticeIds.length = 0;

    await tenantApi.deleteTestTenants([tenantId], [tenantCode]);
    tenantDeleted = true;
    await tenantApi.deletePackages([packageId]);
    packageDeleted = true;
  });

  test('跨租户观察态锁定归属0不断连、Header SSE 实时收信与强退断连 @ext-notice-realtime', async ({
    page,
    e2eConfig,
    targetVariant,
    api,
    registerCleanup,
  }) => {
    test.setTimeout(240_000);
    await preflightTenantMode(api, true);

    const superLogin = await api.login({
      tenantCode: '000000',
      username: e2eConfig.adminUsername,
      password: e2eConfig.adminPassword,
    });
    const superAdminApi = api.withAuth(superLogin.tokenValue, '0');
    registerCleanup(async () => {
      await superAdminApi.logout().catch(() => {});
    });
    const platformNoticeApi = new ExtNoticeApiClient(
      superAdminApi,
      e2eConfig.apiBaseUrl,
      superLogin.tokenValue,
      '0',
    );

    // 创建不含 notice 套餐的隔离观察租户
    const tenantApi = new TenantGovernanceApi(superAdminApi);
    const suffix = `obs_${Date.now().toString(36)}`;
    const pkgName = `e2e_obs_pkg_${suffix}`;
    const tenantCode = `e2e_ob_${suffix}`;
    const tenantName = `e2e_观察隔离租户_${suffix}`;
    const tenantAdminUsername = `e2e_obadm_${suffix}`;
    const tenantAdminPassword = `ExtObs#${Date.now().toString(36).slice(-4)}Az`;

    const pkgId = await tenantApi.createTestPackage({
      packageName: pkgName,
      menuIds: [...BASE_TENANT_PACKAGE_MENU_IDS],
    });
    registerCleanup(async () => {
      await tenantApi.deletePackages([pkgId]).catch(() => {});
    });

    const createdTenant = await tenantApi.createTestTenant({
      tenantCode,
      tenantName,
      packageId: pkgId,
      accountCount: 5,
      adminUsername: tenantAdminUsername,
      adminPassword: tenantAdminPassword,
    });
    registerCleanup(async () => {
      await tenantApi.deleteTestTenants([createdTenant.tenantId], [tenantCode]).catch(() => {});
    });

    // 记录浏览器内建立 /admin/ext/notice/stream 请求是否只走 Header 且无 Query Token/userId/tenantId
    const browserStreamUrls: string[] = [];
    const browserStreamHeaders: Array<Record<string, string>> = [];
    const onRequest = (req: { url: () => string; headers: () => Record<string, string> }) => {
      if (req.url().includes('/admin/ext/notice/stream')) {
        browserStreamUrls.push(req.url());
        browserStreamHeaders.push(req.headers());
      }
    };
    page.on('request', onRequest);
    registerCleanup(async () => {
      page.off('request', onRequest);
    });

    const superUiLogin = await loginNoticeThroughUi(
      page,
      targetVariant,
      {
        tenantCode: '000000',
        username: e2eConfig.adminUsername,
        password: e2eConfig.adminPassword,
      },
      { expectNoticeOn: true, expectNoticeMenu: true },
    );
    const superUiApi = api.withAuth(superUiLogin.auth.tokenValue, '0');
    registerCleanup(async () => {
      await superUiApi.logout().catch(() => {});
    });

    await expect
      .poll(() => browserStreamUrls.length, {
        timeout: 15_000,
        message: '等待浏览器打开 fetch SSE /admin/ext/notice/stream 连接',
      })
      .toBeGreaterThan(0);

    const firstStreamUrl = browserStreamUrls[0]!;
    expect(firstStreamUrl).not.toMatch(/[?&](?:userId|tenantId|satoken|token)=/i);
    expect(browserStreamHeaders[0]?.['satoken-admin']).toBeTruthy();

    // 使用当前已稳定登录的浏览器会话令牌建立 Node SSE 实时探针（避免后续并发登录触发 Sa-Token 淘汰联动断连）
    const sseProbeClient = new ExtNoticeApiClient(
      superUiApi,
      e2eConfig.apiBaseUrl,
      superUiLogin.auth.tokenValue,
      '0',
    );
    const sseHandle = await sseProbeClient.openSseStreamProbe({ timeoutMs: 12_000 });
    registerCleanup(async () => sseHandle.close());
    expect(sseHandle.status).toBe(200);
    expect(sseHandle.contentType).toContain('text/event-stream');

    // 切入未开通 notice 的观察租户，断言铃铛依然可见且观察态切换没有中断或报 403
    const beforeSwitchUnread = await platformNoticeApi.getUnreadCount();
    const observed = await switchTenantPreservingNoticeThroughUi(page, {
      tenantId: createdTenant.tenantId,
      tenantName,
      searchKeyword: tenantCode,
    });
    assertMenuTreeExcludesExtNotice(observed.routes, '切入未购买 notice 的观察租户后路由');

    // 在观察租户期间从平台 "0" 发一条站内信给超管自身，验证 SSE 实时帧到达与顶栏未读实时刷新
    const superUserId = superUiLogin.profile.userId;
    const obsRealtimeTitle = `e2e_obs_push_${suffix}`;
    const obsNoticeId = await platformNoticeApi.createNotice({
      title: obsRealtimeTitle,
      content: '观察态跨租户不中断 SSE 实时触达验证',
      noticeType: 'MESSAGE',
      level: 'URGENT',
      targetType: 'USER',
      targetIds: [superUserId],
      publishAction: 'PUBLISH',
    });
    registerCleanup(async () => {
      await platformNoticeApi.revokeNotice(obsNoticeId).catch(() => {});
      await platformNoticeApi.deleteNotices([obsNoticeId]).catch(() => {});
    });

    const pushedFrame = await sseHandle.waitForFrame(
      (f) =>
        (f.event === 'notice' || f.event === 'notice.new' || f.event === 'notice.unread_changed') &&
        (f.dataJson?.noticeId === obsNoticeId || f.dataRaw.includes(obsNoticeId)),
      15_000,
      '平台发送通知后等待 SSE 实时推送事件帧',
    );
    expect(pushedFrame.dataJson?.noticeId).toBe(obsNoticeId);

    await expect
      .poll(async () => platformNoticeApi.getUnreadCount(), { timeout: 10_000 })
      .toBeGreaterThan(beforeSwitchUnread);

    // 切回平台 "0" 并清理刚才那条超管测试通知（标记已读并撤回清理）
    await resetToPlatformPreservingNoticeThroughUi(page);
    await platformNoticeApi.markRead(obsNoticeId);
    await platformNoticeApi.revokeNotice(obsNoticeId);
    await platformNoticeApi.deleteNotices([obsNoticeId]);

    // 验证普通成员 SSE 建连后被强退踢下线会立即断连，且旧令牌不可重建 SSE
    await tenantApi.updateTestPackage({
      id: pkgId,
      packageName: pkgName,
      menuIds: [...BASE_TENANT_PACKAGE_MENU_IDS, ...EXT_NOTICE_MENU_IDS],
    });
    const kickUserAuth = await api.login({
      tenantCode,
      username: tenantAdminUsername,
      password: tenantAdminPassword,
    });
    const kickNoticeApi = new ExtNoticeApiClient(
      api.withAuth(kickUserAuth.tokenValue, createdTenant.tenantId),
      e2eConfig.apiBaseUrl,
      kickUserAuth.tokenValue,
      createdTenant.tenantId,
    );
    const kickSse = await kickNoticeApi.openSseStreamProbe({ timeoutMs: 12_000 });
    registerCleanup(async () => kickSse.close());
    expect(kickSse.status).toBe(200);

    const tenantScopedSuperApi = superAdminApi.withTenant(createdTenant.tenantId);
    const onlinePage = await tenantScopedSuperApi.call<{
      records: Array<{ sessionId: string; username: string; tenantId: string }>;
    }>('GET', '/admin/auth/online/page', {
      params: { current: 1, size: 20, username: tenantAdminUsername },
    });
    const targetSession = onlinePage.records.find(
      (r) => r.username === tenantAdminUsername && r.tenantId === createdTenant.tenantId,
    );
    expect(targetSession, '在线会话列表应能定位被踢目标会话').toBeTruthy();

    await tenantScopedSuperApi.call<void>(
      'DELETE',
      `/admin/auth/online/${encodeURIComponent(targetSession!.sessionId)}`,
    );

    await kickSse.waitForClosed(15_000);
    const afterKickProbe = await kickNoticeApi.probeSseRejection();
    expect(
      afterKickProbe.status === 401 || afterKickProbe.code === 401 || afterKickProbe.code === 111009,
      `强退后旧令牌重连 SSE 应被拒绝，实际: ${JSON.stringify(afterKickProbe)}`,
    ).toBe(true);
  });
});

async function tenantNoticeApiCleanupBeforeDelete(
  noticeApi: ExtNoticeApiClient,
  noticeIds: string[],
): Promise<void> {
  if (noticeIds.length === 0) {
    return;
  }
  for (const nid of noticeIds) {
    const detail = await noticeApi.getNoticeDetail(nid).catch(() => null);
    if (detail?.status === 'PUBLISHED') {
      await noticeApi.revokeNotice(nid).catch(() => {});
    } else if (detail?.status === 'SCHEDULED') {
      await noticeApi.cancelSchedule(nid).catch(() => {});
    }
  }
  await noticeApi.deleteNotices(noticeIds).catch(() => {});
}
