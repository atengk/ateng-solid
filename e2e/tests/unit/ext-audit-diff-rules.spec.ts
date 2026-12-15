import { describe, expect, it } from 'vitest';
import type { AdminProfileResponse, RouteMenuResponse } from '../../src/clients/api-client';
import {
  AUDIT_DIFF_BIZ_TYPES,
  AUDIT_DIFF_EXTENSION_ID,
  AUDIT_DIFF_MENU_IDS,
  AUDIT_DIFF_PERMS,
  AUDIT_DIFF_ROUTE_PATH,
  AUDIT_DIFF_SENTINELS,
  EXT_AUDIT_DIFF_ERROR_CODES,
  assertAuditDiffAbsentInProfileAndRoutes,
  assertAuditDiffEnabledInProfileAndRoutes,
  assertDbRowZeroSecretLeak,
  assertObservationProfileTenantZeroIsolation,
  assertPasswordResetEncryptedSentinel,
  assertRoleMenuDiffZeroDormantLeak,
  assertSensitiveConfigProtectedSentinel,
  assertSummaryVoLightPayload,
  assertUserUpdateDiffMaskedAndChips,
  type AuditDiffDetailVO,
  type AuditDiffSummaryVO,
  type ExtAuditDiffDbRow,
} from '../../src/core/ext-audit-diff-rules';

/**
 * `ext-audit-diff-rules.ts` 离线纯规则单测：
 * 验证菜单种子、业务错误码、三道防线哨兵占位、集合芯片归并及超管跨租户观察态隔离断言。
 *
 * @author Ateng
 * @since 2026-12-15
 */

function createBaseProfile(overrides: Partial<AdminProfileResponse> = {}): AdminProfileResponse {
  return {
    userId: '10001',
    tenantId: '20001',
    tenantName: '测试租户',
    username: 'e2e_auditor',
    nickname: '审计测试员',
    roles: ['auditor'],
    permissions: [AUDIT_DIFF_PERMS.LIST],
    enabledExtensions: [AUDIT_DIFF_EXTENSION_ID],
    tenantEnabled: true,
    passwordNeedsChange: false,
    ...overrides,
  };
}

function createSampleRoutes(includeAuditDiff: boolean): RouteMenuResponse[] {
  const auditChildren: RouteMenuResponse[] = [
    {
      id: '4100',
      parentId: '4000',
      menuType: 'C',
      title: '操作日志',
      path: '/system/oper-log',
      component: 'system/oper-log/index',
    },
  ];
  if (includeAuditDiff) {
    auditChildren.push({
      id: AUDIT_DIFF_MENU_IDS.ROOT,
      parentId: '4000',
      menuType: 'C',
      title: '数据变更审计',
      path: AUDIT_DIFF_ROUTE_PATH,
      component: 'ext/audit-diff/index',
      children: [
        {
          id: AUDIT_DIFF_MENU_IDS.LIST,
          parentId: AUDIT_DIFF_MENU_IDS.ROOT,
          menuType: 'F',
          title: '变更审计查询',
          perms: AUDIT_DIFF_PERMS.LIST,
        },
      ],
    });
  }
  return [
    {
      id: '4000',
      parentId: '0',
      menuType: 'M',
      title: '审计安全',
      path: '/audit',
      children: auditChildren,
    },
  ];
}

function createSampleSummary(overrides: Partial<AuditDiffSummaryVO> = {}): AuditDiffSummaryVO {
  return {
    id: '91001',
    traceId: 'e2e-trace-1',
    bizType: AUDIT_DIFF_BIZ_TYPES.SYS_USER,
    bizName: '用户',
    bizId: '10001',
    bizLabel: 'e2e_u1 (张三)',
    operateType: 2,
    operatorUserId: '10002',
    operatorUserName: 'e2e_admin',
    runAs: false,
    changedCount: 3,
    totalChangedCount: 3,
    truncated: false,
    changeSummary: '修改手机号码、电子邮箱、分配角色',
    occurredAt: '2026-12-15 10:00:00',
    ...overrides,
  };
}

describe('ext-audit-diff pure rules & invariants', () => {
  it('registers exact menu IDs, 10 bizTypes, 6 error codes, and irreversible sentinels', () => {
    expect(AUDIT_DIFF_MENU_IDS.ALL).toEqual(['60000', '60001']);
    expect(AUDIT_DIFF_PERMS.LIST).toBe('ext:audit-diff:list');
    expect(AUDIT_DIFF_BIZ_TYPES.ALL).toHaveLength(10);
    expect(Object.values(EXT_AUDIT_DIFF_ERROR_CODES)).toEqual([
      121001, 121002, 121003, 121004, 121005, 121006,
    ]);
    expect(AUDIT_DIFF_SENTINELS.ENCRYPTED_CHANGED).toBe('***[ENCRYPTED_CHANGED]');
    expect(AUDIT_DIFF_SENTINELS.PROTECTED).toBe('***[PROTECTED]');
  });

  it('validates enabled vs absent extension profile and dynamic routes', () => {
    assertAuditDiffEnabledInProfileAndRoutes(
      createBaseProfile(),
      createSampleRoutes(true),
      'enabled',
      { expectPermission: true },
    );

    assertAuditDiffAbsentInProfileAndRoutes(
      createBaseProfile({ enabledExtensions: [], permissions: [] }),
      createSampleRoutes(false),
      'disabled',
    );

    expect(() =>
      assertAuditDiffAbsentInProfileAndRoutes(
        createBaseProfile(),
        createSampleRoutes(false),
        'leaked ext',
      ),
    ).toThrow(/enabledExtensions/);

    expect(() =>
      assertAuditDiffAbsentInProfileAndRoutes(
        createBaseProfile({ enabledExtensions: [] }),
        createSampleRoutes(true),
        'leaked route',
      ),
    ).toThrow(/\/ext\/audit-diff/);
  });

  it('rejects heavy payload fields on AuditDiffSummaryVO', () => {
    const clean = createSampleSummary();
    assertSummaryVoLightPayload(clean, 'clean summary');

    const polluted = {
      ...clean,
      diffItemsJson: '[]',
    } as AuditDiffSummaryVO & { diffItemsJson: string };
    expect(() => assertSummaryVoLightPayload(polluted, 'polluted')).toThrow(/diffItemsJson/);
  });

  it('asserts user update MASKED phone/email and grouped role/post chips', () => {
    const detail: AuditDiffDetailVO = {
      ...createSampleSummary(),
      items: [
        {
          fieldPath: 'phone',
          fieldName: 'phone',
          fieldLabel: '手机号码',
          changeType: 'MODIFIED',
          protectionMode: 'MASKED',
          masked: true,
          truncated: false,
          order: 1,
          oldDisplayValue: '138****0001',
          newDisplayValue: '139****0009',
          oldRawValue: '138****0001',
          newRawValue: '139****0009',
        },
        {
          fieldPath: 'email',
          fieldName: 'email',
          fieldLabel: '电子邮箱',
          changeType: 'MODIFIED',
          protectionMode: 'MASKED',
          masked: true,
          truncated: false,
          order: 2,
          oldDisplayValue: 'a***@example.com',
          newDisplayValue: 'b***@example.com',
        },
        {
          fieldPath: 'roleIds',
          fieldName: 'roleIds',
          fieldLabel: '分配角色',
          changeType: 'MODIFIED',
          protectionMode: 'NONE',
          masked: false,
          truncated: false,
          order: 3,
          addedItems: ['审计专员'],
          removedItems: ['普通经办'],
        },
      ],
    };

    assertUserUpdateDiffMaskedAndChips(
      detail,
      {
        rawPhone: '13912340009',
        rawEmail: 'bob_secret@example.com',
        expectedAddedRole: '审计专员',
        expectedRemovedRole: '普通经办',
      },
      'user update masked',
    );

    const leakedDetail = {
      ...detail,
      changeSummary: '手机号改为 13912340009',
    };
    expect(() =>
      assertUserUpdateDiffMaskedAndChips(
        leakedDetail,
        { rawPhone: '13912340009', rawEmail: 'bob_secret@example.com' },
        'leaked phone',
      ),
    ).toThrow(/明文手机号/);
  });

  it('enforces ENCRYPTED sentinel on password reset and REDACTED sentinel on sensitive config', () => {
    const pwdDetail: AuditDiffDetailVO = {
      ...createSampleSummary(),
      items: [
        {
          fieldPath: 'password',
          fieldName: 'password',
          fieldLabel: '登录密码',
          changeType: 'MODIFIED',
          protectionMode: 'ENCRYPTED',
          masked: true,
          truncated: false,
          order: 1,
          oldDisplayValue: AUDIT_DIFF_SENTINELS.ENCRYPTED_CHANGED,
          newDisplayValue: AUDIT_DIFF_SENTINELS.ENCRYPTED_CHANGED,
          oldRawValue: null,
          newRawValue: null,
        },
      ],
    };
    assertPasswordResetEncryptedSentinel(pwdDetail, 'Plain#Pwd123', 'pwd safe');
    expect(() =>
      assertPasswordResetEncryptedSentinel(
        {
          ...pwdDetail,
          items: [{ ...pwdDetail.items[0]!, newRawValue: '$2a$10$hash' }],
        },
        'Plain#Pwd123',
        'pwd raw leaked',
      ),
    ).toThrow();

    const cfgDetail: AuditDiffDetailVO = {
      ...createSampleSummary({ bizType: AUDIT_DIFF_BIZ_TYPES.SYS_CONFIG, bizName: '系统参数' }),
      items: [
        {
          fieldPath: 'configValue',
          fieldName: 'configValue',
          fieldLabel: '参数键值',
          changeType: 'MODIFIED',
          protectionMode: 'REDACTED',
          masked: true,
          truncated: false,
          order: 1,
          oldDisplayValue: AUDIT_DIFF_SENTINELS.PROTECTED,
          newDisplayValue: AUDIT_DIFF_SENTINELS.PROTECTED,
          oldRawValue: null,
          newRawValue: null,
        },
      ],
    };
    assertSensitiveConfigProtectedSentinel(cfgDetail, 'SecretVal@999', 'cfg safe');
    expect(() =>
      assertSensitiveConfigProtectedSentinel(
        { ...cfgDetail, changeSummary: 'SecretVal@999' },
        'SecretVal@999',
        'cfg leaked',
      ),
    ).toThrow(/真实参数明文/);
  });

  it('rejects dormant extension menu leakage and verifies contextual menu labels', () => {
    const roleDetail: AuditDiffDetailVO = {
      ...createSampleSummary({ bizType: AUDIT_DIFF_BIZ_TYPES.SYS_ROLE, bizName: '角色' }),
      items: [
        {
          fieldPath: 'menuIds',
          fieldName: 'menuIds',
          fieldLabel: '菜单权限',
          changeType: 'ADDED',
          protectionMode: 'NONE',
          masked: false,
          truncated: false,
          order: 1,
          addedItems: ['用户管理 / 用户新增 [system:user:create]'],
          removedItems: [],
        },
      ],
    };
    assertRoleMenuDiffZeroDormantLeak(
      roleDetail,
      {
        forbiddenDormantLabels: ['异步任务中心'],
        expectedAddedMenuLabels: ['用户管理 / 用户新增 [system:user:create]'],
      },
      'role clean',
    );
    expect(() =>
      assertRoleMenuDiffZeroDormantLeak(
        roleDetail,
        {
          forbiddenDormantLabels: ['用户新增'],
        },
        'dormant leaked',
      ),
    ).toThrow(/休眠扩展菜单/);
  });

  it('verifies DB row secret absence and super-admin observation tenant 0 isolation', () => {
    const row: ExtAuditDiffDbRow = {
      id: '92001',
      tenant_id: '0',
      trace_id: 'trace-obs-1',
      biz_type: 'sys_user',
      biz_name: '用户',
      biz_id: '1',
      biz_label: 'superadmin (超级管理员)',
      operate_type: 2,
      operator_user_id: '1',
      operator_user_name: 'superadmin',
      original_user_id: null,
      run_as: 0,
      changed_count: 1,
      total_changed_count: 1,
      truncated: 0,
      change_summary: '修改用户昵称',
      diff_items_json: '[{"fieldName":"nickname","newDisplayValue":"平台总管V2"}]',
      extra_json: null,
      occurred_at: '2026-12-15 10:00:00',
    };

    assertDbRowZeroSecretLeak(row, ['RawPwd@123'], 'db clean', '0');
    assertObservationProfileTenantZeroIsolation([row], '20001', 'obs safe');

    expect(() =>
      assertObservationProfileTenantZeroIsolation(
        [{ ...row, tenant_id: '20001' }],
        '20001',
        'obs leaked',
      ),
    ).toThrow(/平台租户 0/);
  });
});
