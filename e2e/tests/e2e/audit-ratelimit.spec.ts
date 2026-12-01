import { expect, request as playwrightRequest } from '@playwright/test';
import { SolidApiClient } from '../../src/clients/api-client';
import { DictConfigAuditApiClient } from '../../src/clients/dict-config-audit-api-client';
import type { MenuTreeNode } from '../../src/clients/rbac-types';
import {
  assertLoginLogRowValid,
  assertOperLogRowValid,
  type LoginLogDbRow,
  type OperLogDbRow,
  summarizeRateLimitBurst,
} from '../../src/core/dict-config-audit-rules';
import { test } from '../../src/fixtures/test-fixtures';
import { loginThroughUi } from '../../src/pages/admin-actions';
import {
  verifyReadOnlyLoginLogThroughUi,
  verifyReadOnlyOperLogThroughUi,
} from '../../src/pages/audit-readonly-actions';
import {
  createBusinessConfigThroughUi,
  updateConfigValueThroughUi,
} from '../../src/pages/dict-config-audit-actions';
import { initSuperAdminOrgContext, requireMenuNode } from '../../src/pages/org-ui-shared';

/**
 * 工单 #110（下篇）只读审计日志异步补全脱敏与 `@RateLimiter` 并发限流闭环验证：
 * 1. 验证操作审计与登录审计在界面（无增删改/导出/清空按钮）与接口（`POST/PUT/DELETE -> 405/404`）均严格只读；
 * 2. 以真实 `e2e_` 操作人登录触发浏览器端登录审计并执行参数敏感写入，异步轮询核验 `sys_login_log` 与
 *    `sys_oper_log` 已落库真实操作人、浏览器/系统信息及 `[EXCLUDED]` 脱敏报文（零明文泄露），并在双端详情抽屉核验；
 * 3. 高频并发直调 `@RateLimiter` 限流端点实测触发 `429` 与 `X-RateLimit-*`/`Retry-After` 响应头，
 *    校验测后精准清理 `*solid:rate_limit:*` 键及配额即时恢复。
 *
 * @author Ateng
 * @since 2026-12-01
 */

interface OperLogIdRow extends OperLogDbRow {
  id: string;
}

function collectAuditOperatorMenuIds(menuTree: MenuTreeNode[]): string[] {
  const ids = new Set<string>();
  const configDir = requireMenuNode(menuTree, '基础配置');
  const configMenu = requireMenuNode(menuTree, '系统参数');
  const auditDir = requireMenuNode(menuTree, '审计安全');
  const operLogMenu = requireMenuNode(menuTree, '操作日志');
  const loginLogMenu = requireMenuNode(menuTree, '登录日志');

  for (const node of [configDir, configMenu, auditDir, operLogMenu, loginLogMenu]) {
    ids.add(node.id);
    for (const child of node.children ?? []) {
      if (child.menuType === 'F') {
        ids.add(child.id);
      }
    }
  }
  return [...ids];
}

test.describe('只读审计日志脱敏补全与 @RateLimiter 限流闭环 @audit @ratelimit', () => {
  test('审计接口与页面严格只读、异步真实操作人/UA/脱敏落库及 429 限流与测后键清理', async ({
    browser,
    page,
    e2eConfig,
    targetVariant,
    invariants,
    api,
    db,
    redis,
    registerCleanup,
  }) => {
    const { suffix, adminApi, rbacApi } = await initSuperAdminOrgContext(
      page,
      e2eConfig,
      targetVariant,
      api,
    );
    registerCleanup(async () => {
      try {
        await adminApi.logout();
      } catch (err) {
        console.warn('[e2e cleanup] 超管登出忽略:', err instanceof Error ? err.message : err);
      }
    });
    const adminDictApi = new DictConfigAuditApiClient(adminApi);

    // 1. 验证审计日志写接口严格拒绝（405 Method Not Allowed）
    await adminDictApi.expectAuditWriteRejected('POST', '/admin/system/log/oper', [405, 404]);
    await adminDictApi.expectAuditWriteRejected('PUT', '/admin/system/log/oper/1', [405, 404]);
    await adminDictApi.expectAuditWriteRejected('DELETE', '/admin/system/log/oper/1', [405]);
    await adminDictApi.expectAuditWriteRejected('POST', '/admin/system/log/login', [405, 404]);
    await adminDictApi.expectAuditWriteRejected('DELETE', '/admin/system/log/login/1', [405, 404]);

    // 2. 创建独立测试操作员（具备参数配置与只读审计权限），以独立浏览器上下文实测真实用户登录与写操作审计
    const menuTree = await rbacApi.getRoleGrantableMenuTree();
    const menuIds = collectAuditOperatorMenuIds(menuTree);
    const deptId = await adminApi.createTestDept({
      parentId: '100',
      deptName: `e2e_audit_dept_${suffix}`,
    });
    registerCleanup(async () => adminApi.deleteDept(deptId));

    const roleId = await adminApi.createTestRole({
      roleName: `e2e_audit_role_${suffix}`,
      roleKey: `e2e_audit_role_${suffix}`,
      menuIds,
    });
    registerCleanup(async () => adminApi.deleteRoles([roleId]));

    const opUsername = `e2e_audit_${suffix}`;
    const opPassword = `Audit#${Date.now().toString(36).slice(-6)}Az`;
    const opUserId = await adminApi.createTestUser({
      username: opUsername,
      nickname: `审计测试员_${suffix}`,
      password: opPassword,
      deptId,
      roleIds: [roleId],
    });
    registerCleanup(async () => adminApi.deleteUsers([opUserId], [opUsername]));

    const opContext = await browser.newContext({
      baseURL: targetVariant === 'admin-web-vben' ? e2eConfig.vbenWebUrl : e2eConfig.adminWebUrl,
      viewport: { width: 1440, height: 900 },
    });
    const opPage = await opContext.newPage();
    const detachOpInvariants = invariants.attachToPage(opPage);
    registerCleanup(async () => {
      detachOpInvariants();
      await opContext.close();
    });

    // 2.5 先通过隔离上下文触发 1 次错误密码登录（101002），保留失败登录审计记录而不锁定账号
    const failedLoginCtx = await playwrightRequest.newContext();
    registerCleanup(async () => failedLoginCtx.dispose());
    const failedLoginClient = new SolidApiClient(failedLoginCtx, e2eConfig.apiBaseUrl);
    await failedLoginClient.callExpectBizError('POST', '/admin/auth/login', [101002], {
      data: { username: opUsername, password: 'Wrong#Password1' },
    });

    const opLogin = await loginThroughUi(opPage, targetVariant, {
      username: opUsername,
      password: opPassword,
      tenantCode: '000000',
    });
    const opSessionApi = api.withAuth(opLogin.tokenValue, opLogin.tenantId || '0');
    registerCleanup(async () => {
      try {
        await opSessionApi.logout();
      } catch (err) {
        console.warn('[e2e cleanup] 操作员登出忽略:', err instanceof Error ? err.message : err);
      }
    });

    // 3. 异步轮询校验 sys_login_log 已落库成功/失败审计记录及真实 browser/os
    let loginLogRow: LoginLogDbRow | null = null;
    await expect
      .poll(
        async () => {
          const row = await db.queryOne<LoginLogDbRow>(
            'SELECT username, browser, os, status, msg FROM sys_login_log WHERE username = ? AND status = 0 ORDER BY login_time DESC LIMIT 1',
            [opUsername],
          );
          if (row) {
            loginLogRow = row;
          }
          return row;
        },
        { timeout: 12_000, intervals: [200, 500, 1000], message: `等待 ${opUsername} 登录审计落库` },
      )
      .not.toBeNull();
    assertLoginLogRowValid(loginLogRow!, opUsername, 0);

    let failedLoginRow: LoginLogDbRow | null = null;
    await expect
      .poll(
        async () => {
          const row = await db.queryOne<LoginLogDbRow>(
            'SELECT username, browser, os, status, msg FROM sys_login_log WHERE username = ? AND status = 1 ORDER BY login_time DESC LIMIT 1',
            [opUsername],
          );
          if (row) {
            failedLoginRow = row;
          }
          return row;
        },
        { timeout: 12_000, intervals: [200, 500, 1000], message: `等待 ${opUsername} 失败登录审计落库` },
      )
      .not.toBeNull();
    expect(failedLoginRow!.username).toBe(opUsername);
    expect(failedLoginRow!.status).toBe(1);

    // 4. 由测试操作员在 /system/config UI 执行敏感参数新增与更新，校验异步 sys_oper_log 真实操作人与 [EXCLUDED] 脱敏
    const auditCfgKey = `e2e_audit_cfg_${suffix}`;
    const secretValCreate = `SecretCfgCreate_${suffix}`;
    const secretValUpdate = `SecretCfgUpdate_${suffix}`;

    const auditCfgId = await createBusinessConfigThroughUi(opPage, targetVariant, {
      configName: `e2e_审计参数_${suffix}`,
      configKey: auditCfgKey,
      configValue: secretValCreate,
    });
    registerCleanup(async () => adminDictApi.deleteConfigs([auditCfgId], [auditCfgKey]));
    await updateConfigValueThroughUi(opPage, auditCfgId, secretValUpdate);

    let matchedOperRow: OperLogIdRow | null = null;
    await expect
      .poll(
        async () => {
          const row = await db.queryOne<OperLogIdRow>(
            "SELECT id, user_name, browser, os, request_params, response_result, error_msg, status FROM sys_oper_log WHERE user_name = ? AND module = '系统参数' AND operate_type = 2 ORDER BY operate_time DESC, id DESC LIMIT 1",
            [opUsername],
          );
          if (row) {
            matchedOperRow = row;
          }
          return row;
        },
        {
          timeout: 12_000,
          intervals: [200, 500, 1000],
          message: `等待 ${opUsername} 操作审计 sys_oper_log 异步落库`,
        },
      )
      .not.toBeNull();

    assertOperLogRowValid(matchedOperRow!, {
      expectedUsername: opUsername,
      forbiddenPlaintexts: [secretValCreate, secretValUpdate],
      requireExcludedMarker: true,
      expectedStatus: 0,
    });

    // 验证对真实存在日志 ID 发起 DELETE 同样返回 405
    await adminDictApi.expectAuditWriteRejected(
      'DELETE',
      `/admin/system/log/oper/${matchedOperRow!.id}`,
      [405],
    );

    // 核验只读接口分页返回与数据库异步落库一致
    const operPageFromApi = await adminDictApi.getOperLogPage({ userName: opUsername });
    expect((operPageFromApi.records ?? []).some((item) => item.id === matchedOperRow!.id)).toBe(true);
    const loginPageFromApi = await adminDictApi.getLoginLogPage({ username: opUsername });
    expect((loginPageFromApi.records ?? []).length).toBeGreaterThanOrEqual(2);

    // 5. 在双端验证 /system/oper-log 与 /system/login-log 页面严格只读、枚举标签、详情抽屉及 [EXCLUDED] 脱敏渲染
    await verifyReadOnlyOperLogThroughUi(opPage, targetVariant, {
      operatorUsername: opUsername,
      forbiddenPlaintext: secretValUpdate,
      expectedOperateLabel: '修改',
      expectedBrowser: matchedOperRow!.browser!.trim(),
      expectedOs: matchedOperRow!.os!.trim(),
    });
    await verifyReadOnlyLoginLogThroughUi(opPage, targetVariant, {
      operatorUsername: opUsername,
      expectedBrowser: loginLogRow!.browser!.trim(),
      expectedOs: loginLogRow!.os!.trim(),
      expectFailedStatusTag: true,
    });

    // 6. 高频并发直调 @RateLimiter 端点触发 429，核验响应头并校验测后精准清理限流 Redis 键
    const captchaRatePattern = `*${e2eConfig.redis.keyPrefix}rate_limit:ip:*:auth:captcha*`;
    const burstContext = await playwrightRequest.newContext();
    registerCleanup(async () => burstContext.dispose());
    registerCleanup(async () => {
      await redis.deleteRateLimitKeys(captchaRatePattern);
    });
    const burstDictApi = new DictConfigAuditApiClient(
      new SolidApiClient(burstContext, e2eConfig.apiBaseUrl),
    );

    try {
      await redis.deleteRateLimitKeys(captchaRatePattern);
      const samples = await burstDictApi.probeRateLimitBurst('GET', '/admin/auth/captcha', 36);
      const summary = summarizeRateLimitBurst(samples, 30);
      expect(summary.blockedCount).toBeGreaterThanOrEqual(1);

      const keysDuringLimit = await redis.scanKeys(captchaRatePattern, 50, false);
      expect(
        keysDuringLimit.length,
        '限流触发期间 Redis 应存在 *solid:rate_limit:ip:*:auth:captcha* 桶键',
      ).toBeGreaterThan(0);

      // 测后清理限流键并即时验证恢复正常放行，防止污染后续用例
      const deletedCount = await redis.deleteRateLimitKeys(captchaRatePattern);
      expect(deletedCount).toBeGreaterThan(0);
      expect(await redis.scanKeys(captchaRatePattern, 50, false)).toHaveLength(0);

      const postCleanup = await burstDictApi.probeRateLimitBurst('GET', '/admin/auth/captcha', 1);
      expect(postCleanup[0]?.code).toBe(200);
      expect(postCleanup[0]?.remaining).toBe('29');
    } finally {
      await redis.deleteRateLimitKeys(captchaRatePattern);
    }
  });
});
