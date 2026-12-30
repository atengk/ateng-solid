import { request as playwrightRequest } from '@playwright/test';
import { SolidApiClient } from '../../src/clients/api-client';
import { ExtNoticeApiClient } from '../../src/clients/ext-notice-api-client';
import { RbacApiClient } from '../../src/clients/rbac-api-client';
import { EXT_NOTICE_CODES } from '../../src/core/ext-notice-rules';
import { expect, test } from '../../src/fixtures/test-fixtures';

/**
 * `ext-notice` 桌面端收件箱增量游标同步与专注免打扰偏好双态闭环（`@ext-notice @desktop-collab`）。
 *
 * 覆盖 Spec 13A 通知中心桌面增量契约：
 * 1. `GET /admin/ext/notice/inbox/sync`：基于 `(sincePublishTime, afterNoticeId)` 元组游标按 `(publish_time ASC, id ASC)` 升序分页补拉、
 *    完整保留已隐藏条目（`isHidden=1`）供桌面离线库做状态校准、尾页无增量回显原游标，以及 3 类非法游标参数拦截返回 `111010`；
 * 2. `GET / PUT /admin/ext/notice/preferences`：验证初始默认值、跨午夜免打扰时段（如 `22:30` ~ `08:15`）与静音类型大小写归一去重持久化，
 *    以及单边时段、起止相等、非补零/越界时间格式与非法静音类型全部拦截返回 `111011`。
 *
 * @author Ateng
 * @since 2026-12-30
 */

const TEST_PASSWORD = 'E2e@NoticeDesk2026!';

test.describe('ext-notice 收件箱元组游标增量同步与专注免打扰偏好双态闭环 @ext-notice @desktop-collab', () => {
  test('贯通元组游标升序补拉、隐藏条目校准、111010 非法游标、跨午夜免打扰持久化与 111011 校验', async ({
    e2eConfig,
    targetVariant,
    registerCleanup,
  }) => {
    test.setTimeout(e2eConfig.serverMode === 'cloud' ? 240_000 : 180_000);
    if (!e2eConfig.adminPassword) {
      throw new Error(
        '未解析到超级管理员密码，请配置 E2E_ADMIN_PASSWORD 或本地 application-local.yml 中 super-admin-password',
      );
    }

    const reqCtx = await playwrightRequest.newContext();
    registerCleanup(async () => {
      await reqCtx.dispose();
    });

    const baseApi = new SolidApiClient(reqCtx, e2eConfig.apiBaseUrl);
    const suffix = `${targetVariant === 'admin-web-vben' ? 'vb' : 'aw'}_${Date.now().toString(36)}`;

    const superLogin = await baseApi.login({
      username: e2eConfig.adminUsername,
      password: e2eConfig.adminPassword,
      tenantCode: '000000',
    });
    const superApi = baseApi.withAuth(superLogin.tokenValue, '0');
    const adminNoticeApi = new ExtNoticeApiClient(
      superApi,
      e2eConfig.apiBaseUrl,
      superLogin.tokenValue,
      '0',
    );
    const rbacApi = new RbacApiClient(superApi);

    // 1. 创建零通知后台权限的普通员工（验证收件箱同步与偏好仅需 @SaCheckLogin）
    const depts = await rbacApi.getDeptTree();
    expect(depts.length).toBeGreaterThan(0);
    const rootDeptId = depts[0]!.id;

    const minRoleId = await superApi.createTestRole({
      roleName: `e2e_ntc_min_${suffix}`,
      roleKey: `e2e_ntc_min_${suffix}`,
      menuIds: [],
    });
    registerCleanup(async () => {
      await superApi.deleteRoles([minRoleId]).catch(() => {});
    });

    const empUsername = `e2e_ntc_${suffix}`;
    const empUserId = await superApi.createTestUser({
      username: empUsername,
      nickname: `通知增量员工_${suffix}`,
      password: TEST_PASSWORD,
      deptId: rootDeptId,
      roleIds: [minRoleId],
    });
    registerCleanup(async () => {
      await superApi.deleteUsers([empUserId], [empUsername]).catch(() => {});
    });

    const empLogin = await baseApi.login({
      username: empUsername,
      password: TEST_PASSWORD,
      tenantCode: '000000',
    });
    const empApi = baseApi.withAuth(empLogin.tokenValue, '0');
    const empNoticeApi = new ExtNoticeApiClient(
      empApi,
      e2eConfig.apiBaseUrl,
      empLogin.tokenValue,
      '0',
    );
    registerCleanup(async () => {
      await empApi.logout().catch(() => {});
    });

    // 2. 向测试员工定向发布 3 条站内信，并隐藏第 2 条以验证同步接口刻意返回 isHidden=1
    const createdNoticeIds: string[] = [];
    for (let idx = 1; idx <= 3; idx += 1) {
      const noticeId = await adminNoticeApi.createNotice({
        title: `e2e_sync_${suffix}_#${idx}`,
        content: `桌面增量游标测试正文 #${idx}`,
        noticeType: 'MESSAGE',
        level: idx === 3 ? 'URGENT' : 'NORMAL',
        targetType: 'USER',
        targetIds: [empUserId],
        bizUrl: `/profile?from=e2e_${idx}`,
        publishAction: 'PUBLISH',
      });
      createdNoticeIds.push(noticeId);
    }
    registerCleanup(async () => {
      for (const nid of createdNoticeIds) {
        await adminNoticeApi.revokeNotice(nid).catch(() => {});
      }
      if (createdNoticeIds.length > 0) {
        await adminNoticeApi.deleteNotices(createdNoticeIds).catch(() => {});
      }
    });

    // 隐藏第 2 条、标记第 1 条已读
    await empNoticeApi.markRead(createdNoticeIds[0]!);
    await empNoticeApi.hideInboxNotice(createdNoticeIds[1]!);

    // 3. 元组游标分页补拉（limit=2 逐批拉尽，断言升序无重复且包含隐藏与已读状态）
    const collectedIds: string[] = [];
    const collectedItems = new Map<string, { isRead: number; isHidden?: number; publishTime?: string | null }>();
    let cursorTime: string | undefined;
    let cursorId: string | undefined;
    let pageCount = 0;

    while (pageCount < 20) {
      pageCount += 1;
      const batch = await empNoticeApi.syncInbox({
        ...(cursorTime ? { sincePublishTime: cursorTime } : {}),
        ...(cursorId ? { afterNoticeId: cursorId } : {}),
        limit: 2,
      });

      // 校验单批严格按 (publishTime ASC, id ASC) 排序
      for (let i = 1; i < batch.items.length; i += 1) {
        const prev = batch.items[i - 1]!;
        const curr = batch.items[i]!;
        const prevTime = prev.publishTime ?? '';
        const currTime = curr.publishTime ?? '';
        expect(
          currTime > prevTime || (currTime === prevTime && BigInt(curr.id) > BigInt(prev.id)),
          `收件箱增量同步必须按 (publishTime ASC, id ASC) 排序: prev=(${prevTime},${prev.id}) curr=(${currTime},${curr.id})`,
        ).toBe(true);
      }

      for (const item of batch.items) {
        expect(collectedIds, `游标分页不得重复返回通知 id=${item.id}`).not.toContain(item.id);
        collectedIds.push(item.id);
        collectedItems.set(item.id, {
          isRead: item.isRead,
          isHidden: item.isHidden,
          publishTime: item.publishTime,
        });
      }

      cursorTime = batch.nextSincePublishTime ?? undefined;
      cursorId = batch.nextAfterNoticeId ?? undefined;
      if (!batch.hasMore) {
        break;
      }
    }

    expect(pageCount, '3 条数据按 limit=2 分页应至少跨越 2 批拉取').toBeGreaterThanOrEqual(2);
    for (const nid of createdNoticeIds) {
      expect(collectedIds, `增量同步应完整覆盖定向通知 ${nid}`).toContain(nid);
    }
    expect(collectedItems.get(createdNoticeIds[0]!)?.isRead).toBe(1);
    expect(
      collectedItems.get(createdNoticeIds[1]!)?.isHidden,
      '增量同步不得过滤已隐藏通知，需返回 isHidden=1 供桌面本地库校准',
    ).toBe(1);

    // 使用末批游标再次拉取应返回空列表并原样回显游标
    expect(cursorTime).toBeTruthy();
    expect(cursorId).toBeTruthy();
    const emptyTail = await empNoticeApi.syncInbox({
      sincePublishTime: cursorTime,
      afterNoticeId: cursorId,
      limit: 10,
    });
    expect(emptyTail.items).toEqual([]);
    expect(emptyTail.hasMore).toBe(false);
    expect(emptyTail.nextSincePublishTime).toBe(cursorTime);
    expect(emptyTail.nextAfterNoticeId).toBe(cursorId);

    // 4. 非法游标参数拦截（111010）
    await empNoticeApi.syncInboxExpectBizError(
      { afterNoticeId: '1' },
      [EXT_NOTICE_CODES.NOTICE_SYNC_CURSOR_INVALID],
    );
    await empNoticeApi.syncInboxExpectBizError(
      { sincePublishTime: '2026-01-01 00:00:00', afterNoticeId: 0 },
      [EXT_NOTICE_CODES.NOTICE_SYNC_CURSOR_INVALID],
    );
    await empNoticeApi.syncInboxExpectBizError(
      { limit: 0 },
      [EXT_NOTICE_CODES.NOTICE_SYNC_CURSOR_INVALID],
    );

    // 5. 专注免打扰偏好：默认态、跨午夜时段与静音类型读写持久化
    const defaultPref = await empNoticeApi.getPreferences();
    expect(defaultPref.dndEnabled).toBe(false);
    expect(defaultPref.dndStartTime ?? null).toBeNull();
    expect(defaultPref.dndEndTime ?? null).toBeNull();
    expect(defaultPref.mutedTypes).toEqual([]);
    expect(defaultPref.allowUrgentBreakthrough).toBe(true);

    const savedPref = await empNoticeApi.updatePreferences({
      dndEnabled: true,
      dndStartTime: '22:30',
      dndEndTime: '08:15',
      mutedTypes: ['announcement', 'ANNOUNCEMENT'],
      allowUrgentBreakthrough: false,
    });
    expect(savedPref.dndEnabled).toBe(true);
    expect(savedPref.dndStartTime).toBe('22:30');
    expect(savedPref.dndEndTime).toBe('08:15');
    expect(savedPref.mutedTypes).toEqual(['ANNOUNCEMENT']);
    expect(savedPref.allowUrgentBreakthrough).toBe(false);
    expect(savedPref.updateTime).toBeTruthy();

    const reloadedPref = await empNoticeApi.getPreferences();
    expect(reloadedPref.dndEnabled).toBe(true);
    expect(reloadedPref.dndStartTime).toBe('22:30');
    expect(reloadedPref.dndEndTime).toBe('08:15');
    expect(reloadedPref.mutedTypes).toEqual(['ANNOUNCEMENT']);
    expect(reloadedPref.allowUrgentBreakthrough).toBe(false);

    // 6. 非法免打扰偏好拦截（111011）
    await empNoticeApi.updatePreferencesExpectBizError(
      { dndEnabled: true, dndStartTime: '22:00', dndEndTime: null },
      [EXT_NOTICE_CODES.NOTICE_PREFERENCE_INVALID],
    );
    await empNoticeApi.updatePreferencesExpectBizError(
      { dndEnabled: true, dndStartTime: '22:00', dndEndTime: '22:00' },
      [EXT_NOTICE_CODES.NOTICE_PREFERENCE_INVALID],
    );
    await empNoticeApi.updatePreferencesExpectBizError(
      { dndEnabled: true, dndStartTime: '8:00', dndEndTime: '22:00' },
      [EXT_NOTICE_CODES.NOTICE_PREFERENCE_INVALID],
    );
    await empNoticeApi.updatePreferencesExpectBizError(
      { dndEnabled: true, dndStartTime: '24:00', dndEndTime: '08:00' },
      [EXT_NOTICE_CODES.NOTICE_PREFERENCE_INVALID],
    );
    await empNoticeApi.updatePreferencesExpectBizError(
      { mutedTypes: ['INVALID_TYPE'] },
      [EXT_NOTICE_CODES.NOTICE_PREFERENCE_INVALID],
    );
  });
});
