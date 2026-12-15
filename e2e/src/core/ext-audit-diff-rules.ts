import { expect } from '@playwright/test';
import type { AdminProfileResponse, RouteMenuResponse } from '../clients/api-client';

/**
 * `ext-audit-diff` 字段级数据变更审计纯规则与不变量断言库：
 * 集中收敛错误码（`121001~121006`）、菜单种子（`60000~60001`）、10 项内置业务类型、
 * 三道永久不可逆安全防线占位常量、摘要零重字段与详情集合芯片归并校验以及超管跨租户观察态隔离校验。
 *
 * @author Ateng
 * @since 2026-12-15
 */

export const AUDIT_DIFF_EXTENSION_ID = 'audit-diff';
export const AUDIT_DIFF_ROUTE_PATH = '/ext/audit-diff';

export const AUDIT_DIFF_MENU_IDS = {
  ROOT: '60000',
  LIST: '60001',
  ALL: ['60000', '60001'] as const,
} as const;

export const AUDIT_DIFF_PERMS = {
  LIST: 'ext:audit-diff:list',
  OPER_LOG_LIST: 'system:oper-log:list',
} as const;

export const AUDIT_DIFF_BIZ_TYPES = {
  SYS_USER: 'sys_user',
  SYS_ROLE: 'sys_role',
  SYS_MENU: 'sys_menu',
  SYS_DEPT: 'sys_dept',
  SYS_POST: 'sys_post',
  SYS_TENANT: 'sys_tenant',
  SYS_TENANT_PACKAGE: 'sys_tenant_package',
  SYS_CONFIG: 'sys_config',
  SYS_DICT_TYPE: 'sys_dict_type',
  SYS_DICT_DATA: 'sys_dict_data',
  ALL: [
    'sys_user',
    'sys_role',
    'sys_menu',
    'sys_dept',
    'sys_post',
    'sys_tenant',
    'sys_tenant_package',
    'sys_config',
    'sys_dict_type',
    'sys_dict_data',
  ] as const,
} as const;

export const AUDIT_DIFF_SENTINELS = {
  ENCRYPTED_CHANGED: '***[ENCRYPTED_CHANGED]',
  PROTECTED: '***[PROTECTED]',
} as const;

export const EXT_AUDIT_DIFF_ERROR_CODES = {
  AUDIT_DIFF_NOT_FOUND: 121001,
  AUDIT_DIFF_TIME_RANGE_INVALID: 121002,
  AUDIT_DIFF_QUERY_INVALID: 121003,
  AUDIT_DIFF_TRACE_ID_INVALID: 121004,
  AUDIT_DIFF_CONFIG_INVALID: 121005,
  AUDIT_DIFF_DESERIALIZE_FAILED: 121006,
} as const;

export type AuditDiffChangeType = 'ADDED' | 'MODIFIED' | 'REMOVED';
export type AuditDiffProtectionMode = 'NONE' | 'MASKED' | 'ENCRYPTED' | 'REDACTED';

export interface AuditDiffBizTypeVO {
  bizType: string;
  bizName: string;
}

export interface AuditDiffSummaryVO {
  id: string;
  traceId?: string | null;
  bizType: string;
  bizName: string;
  bizId: string;
  bizLabel?: string | null;
  operateType: number;
  operatorUserId?: string | null;
  operatorUserName?: string | null;
  originalUserId?: string | null;
  runAs?: boolean;
  changedCount: number;
  totalChangedCount: number;
  truncated: boolean;
  changeSummary: string;
  occurredAt: string;
}

export interface AuditDiffItemVO {
  fieldPath: string;
  fieldName: string;
  fieldLabel: string;
  changeType: AuditDiffChangeType;
  protectionMode: AuditDiffProtectionMode;
  masked: boolean;
  truncated: boolean;
  order: number;
  oldDisplayValue?: string | null;
  newDisplayValue?: string | null;
  oldRawValue?: string | null;
  newRawValue?: string | null;
  addedItems?: string[];
  removedItems?: string[];
}

export interface AuditDiffDetailVO extends AuditDiffSummaryVO {
  items: AuditDiffItemVO[];
  extra?: Record<string, unknown>;
}

export interface AuditDiffTraceListVO {
  traceId: string;
  totalCount: number;
  truncated: boolean;
  records: AuditDiffDetailVO[];
}

export type ExtAuditDiffDbRow = {
  id: string | number;
  tenant_id: string | number;
  trace_id: string | null;
  biz_type: string;
  biz_name: string;
  biz_id: string;
  biz_label: string | null;
  operate_type: number | string;
  operator_user_id: string | number | null;
  operator_user_name: string | null;
  original_user_id: string | number | null;
  run_as: number | string;
  changed_count: number | string;
  total_changed_count: number | string;
  truncated: number | string;
  change_summary: string;
  diff_items_json: string;
  extra_json: string | null;
  occurred_at: string;
};

function flattenRoutePathsAndIds(nodes: RouteMenuResponse[]): {
  paths: string[];
  ids: string[];
} {
  const paths: string[] = [];
  const ids: string[] = [];
  const walk = (list: RouteMenuResponse[]): void => {
    for (const node of list) {
      if (node.id !== undefined && node.id !== null) {
        ids.push(String(node.id));
      }
      if (node.path) {
        paths.push(node.path);
      }
      if (Array.isArray(node.children) && node.children.length > 0) {
        walk(node.children);
      }
    }
  };
  walk(nodes);
  return { paths, ids };
}

function collectChipValues(
  item: AuditDiffItemVO | undefined,
  side: 'added' | 'removed',
): string[] {
  if (!item) {
    return [];
  }
  const chips = side === 'added' ? item.addedItems : item.removedItems;
  if (Array.isArray(chips) && chips.length > 0) {
    return chips.map((val) => String(val));
  }
  if (side === 'added' && item.changeType === 'ADDED' && item.newDisplayValue) {
    return [item.newDisplayValue];
  }
  if (side === 'removed' && item.changeType === 'REMOVED' && item.oldDisplayValue) {
    return [item.oldDisplayValue];
  }
  return [];
}

/**
 * 断言关闭态或未授权套餐租户下：`/admin/auth/info` 与 `/admin/auth/routes` 不含 `audit-diff` 入口。
 */
export function assertAuditDiffAbsentInProfileAndRoutes(
  profile: AdminProfileResponse,
  routes: RouteMenuResponse[],
  contextLabel: string,
): void {
  expect(
    profile.enabledExtensions ?? [],
    `${contextLabel} enabledExtensions 不得包含 audit-diff`,
  ).not.toContain(AUDIT_DIFF_EXTENSION_ID);
  const flattened = flattenRoutePathsAndIds(routes);
  expect(
    flattened.paths,
    `${contextLabel} 动态路由不应包含 ${AUDIT_DIFF_ROUTE_PATH}`,
  ).not.toContain(AUDIT_DIFF_ROUTE_PATH);
  for (const menuId of AUDIT_DIFF_MENU_IDS.ALL) {
    expect(
      flattened.ids,
      `${contextLabel} 动态路由不得包含审计种子菜单 ID ${menuId}`,
    ).not.toContain(menuId);
  }
}

/**
 * 断言开启且已获授权下：`/admin/auth/info` 与 `/admin/auth/routes` 包含 `audit-diff` 能力与路由。
 */
export function assertAuditDiffEnabledInProfileAndRoutes(
  profile: AdminProfileResponse,
  routes: RouteMenuResponse[],
  contextLabel: string,
  options?: { expectPermission?: boolean },
): void {
  expect(
    profile.enabledExtensions ?? [],
    `${contextLabel} enabledExtensions 应包含 audit-diff`,
  ).toContain(AUDIT_DIFF_EXTENSION_ID);
  const flattened = flattenRoutePathsAndIds(routes);
  expect(
    flattened.paths,
    `${contextLabel} 动态路由应包含 ${AUDIT_DIFF_ROUTE_PATH}`,
  ).toContain(AUDIT_DIFF_ROUTE_PATH);
  if (options?.expectPermission) {
    expect(
      profile.permissions ?? [],
      `${contextLabel} permissions 应包含 ${AUDIT_DIFF_PERMS.LIST}`,
    ).toContain(AUDIT_DIFF_PERMS.LIST);
  }
}

/**
 * 校验分页列表摘要对象不含 `diffItemsJson`/`extraJson` 重字段。
 */
export function assertSummaryVoLightPayload(
  summary: AuditDiffSummaryVO,
  contextLabel: string,
): void {
  const record = summary as unknown as Record<string, unknown>;
  for (const forbiddenKey of ['diffItemsJson', 'diff_items_json', 'extraJson', 'extra_json', 'items']) {
    expect(
      Object.prototype.hasOwnProperty.call(record, forbiddenKey),
      `${contextLabel} AuditDiffSummaryVO 严禁包含重字段 ${forbiddenKey}`,
    ).toBe(false);
  }
  expect(summary.id, `${contextLabel} id 不能为空`).toBeTruthy();
  expect(summary.bizType, `${contextLabel} bizType 不能为空`).toBeTruthy();
}

/**
 * 断言用户变更详情中手机/邮箱经 `MASKED` 防线脱敏零明文泄漏，且角色/岗位芯片准确归并。
 */
export function assertUserUpdateDiffMaskedAndChips(
  detail: AuditDiffDetailVO,
  options: {
    rawPhone: string;
    rawEmail: string;
    expectedAddedRole?: string;
    expectedRemovedRole?: string;
    expectedAddedPost?: string;
    expectedRemovedPost?: string;
  },
  contextLabel: string,
): void {
  const serialized = JSON.stringify(detail);
  expect(
    serialized.includes(options.rawPhone),
    `${contextLabel} 用户变更详情严禁包含真实明文手机号`,
  ).toBe(false);
  expect(
    serialized.includes(options.rawEmail),
    `${contextLabel} 用户变更详情严禁包含真实明文邮箱`,
  ).toBe(false);

  const phoneItem = detail.items.find((item) => item.fieldName === 'phone');
  expect(phoneItem, `${contextLabel} 应包含 phone 变更项`).toBeDefined();
  expect(phoneItem!.protectionMode).toBe('MASKED');
  expect(phoneItem!.masked).toBe(true);
  expect(phoneItem!.newDisplayValue ?? '').toContain('****');

  const emailItem = detail.items.find((item) => item.fieldName === 'email');
  expect(emailItem, `${contextLabel} 应包含 email 变更项`).toBeDefined();
  expect(emailItem!.protectionMode).toBe('MASKED');
  expect(emailItem!.masked).toBe(true);
  expect(emailItem!.newDisplayValue ?? '').toContain('****');

  if (options.expectedAddedRole || options.expectedRemovedRole) {
    const roleItem = detail.items.find((item) => item.fieldName === 'roleIds');
    expect(roleItem, `${contextLabel} 应包含 roleIds 集合变更项`).toBeDefined();
    if (options.expectedAddedRole) {
      expect(collectChipValues(roleItem, 'added')).toContain(options.expectedAddedRole);
    }
    if (options.expectedRemovedRole) {
      expect(collectChipValues(roleItem, 'removed')).toContain(options.expectedRemovedRole);
    }
  }

  if (options.expectedAddedPost || options.expectedRemovedPost) {
    const postItem = detail.items.find((item) => item.fieldName === 'postIds');
    expect(postItem, `${contextLabel} 应包含 postIds 集合变更项`).toBeDefined();
    if (options.expectedAddedPost) {
      expect(collectChipValues(postItem, 'added')).toContain(options.expectedAddedPost);
    }
    if (options.expectedRemovedPost) {
      expect(collectChipValues(postItem, 'removed')).toContain(options.expectedRemovedPost);
    }
  }
}

/**
 * 断言密码重置审计详情严格遵循防线 2：`ENCRYPTED` + `***[ENCRYPTED_CHANGED]`，原始值与哈希零泄漏。
 */
export function assertPasswordResetEncryptedSentinel(
  detail: AuditDiffDetailVO,
  rawPassword: string,
  contextLabel: string,
): void {
  const pwdItem = detail.items.find((item) => item.fieldName === 'password');
  expect(pwdItem, `${contextLabel} 应包含 password 变更项`).toBeDefined();
  expect(pwdItem!.protectionMode).toBe('ENCRYPTED');
  expect(pwdItem!.masked).toBe(true);
  expect(pwdItem!.newDisplayValue).toBe(AUDIT_DIFF_SENTINELS.ENCRYPTED_CHANGED);
  expect(pwdItem!.oldRawValue ?? null).toBeNull();
  expect(pwdItem!.newRawValue ?? null).toBeNull();

  const serialized = JSON.stringify(detail);
  expect(
    serialized.includes(rawPassword),
    `${contextLabel} 重置密码审计严禁包含明文密码`,
  ).toBe(false);
  expect(
    /(\$2[aby]\$|\{bcrypt\})/i.test(serialized),
    `${contextLabel} 重置密码审计严禁包含 bcrypt 密文散列`,
  ).toBe(false);
}

/**
 * 断言角色菜单变更详情零泄漏停用扩展休眠菜单，并包含重名菜单上下文译文。
 */
export function assertRoleMenuDiffZeroDormantLeak(
  detail: AuditDiffDetailVO,
  options: {
    forbiddenDormantLabels: string[];
    expectedAddedMenuLabels?: string[];
    expectedRemovedMenuLabels?: string[];
  },
  contextLabel: string,
): void {
  const menuItem = detail.items.find((item) => item.fieldName === 'menuIds');
  expect(menuItem, `${contextLabel} 应包含 menuIds 集合变更项`).toBeDefined();

  const added = collectChipValues(menuItem, 'added');
  const removed = collectChipValues(menuItem, 'removed');
  const allMenuText = [...added, ...removed].join('\n');

  for (const dormantLabel of options.forbiddenDormantLabels) {
    if (!dormantLabel) {
      continue;
    }
    expect(
      allMenuText.includes(dormantLabel),
      `${contextLabel} 角色菜单变更不得误报或泄漏休眠扩展菜单 "${dormantLabel}"`,
    ).toBe(false);
  }

  for (const expectedLabel of options.expectedAddedMenuLabels ?? []) {
    expect(added, `${contextLabel} 菜单新增芯片应包含上下文译文 ${expectedLabel}`).toContain(
      expectedLabel,
    );
  }
  for (const expectedLabel of options.expectedRemovedMenuLabels ?? []) {
    expect(removed, `${contextLabel} 菜单移除芯片应包含上下文译文 ${expectedLabel}`).toContain(
      expectedLabel,
    );
  }
}

/**
 * 断言敏感系统参数变更详情遵循防线 3：`REDACTED` + `***[PROTECTED]`，原始值与明文零泄漏。
 */
export function assertSensitiveConfigProtectedSentinel(
  detail: AuditDiffDetailVO,
  rawConfigValue: string,
  contextLabel: string,
): void {
  const valueItem = detail.items.find((item) => item.fieldName === 'configValue');
  expect(valueItem, `${contextLabel} 应包含 configValue 变更项`).toBeDefined();
  expect(valueItem!.protectionMode).toBe('REDACTED');
  expect(valueItem!.masked).toBe(true);
  expect(valueItem!.newDisplayValue).toBe(AUDIT_DIFF_SENTINELS.PROTECTED);
  expect(valueItem!.oldRawValue ?? null).toBeNull();
  expect(valueItem!.newRawValue ?? null).toBeNull();

  const serialized = JSON.stringify(detail);
  expect(
    serialized.includes(rawConfigValue),
    `${contextLabel} 敏感系统参数审计详情严禁包含真实参数明文`,
  ).toBe(false);
}

/**
 * 断言 `ext_audit_diff` 落盘数据库行零明文机密残留，且归属租户正确。
 */
export function assertDbRowZeroSecretLeak(
  row: ExtAuditDiffDbRow,
  forbiddenSecrets: string[],
  contextLabel: string,
  expectedTenantId?: string,
): void {
  if (expectedTenantId !== undefined) {
    expect(
      String(row.tenant_id),
      `${contextLabel} ext_audit_diff.tenant_id 归属 mismatch`,
    ).toBe(expectedTenantId);
  }
  const combined = `${row.change_summary ?? ''}\n${row.diff_items_json ?? ''}\n${row.extra_json ?? ''}`;
  for (const secret of forbiddenSecrets) {
    if (!secret) {
      continue;
    }
    expect(
      combined.includes(secret),
      `${contextLabel} 数据库行不得持久化敏感明文或哈希特征 "${secret}"`,
    ).toBe(false);
  }
}

/**
 * 断言平台超级管理员在跨租户观察态更新个人中心资料时，变更审计强制归属租户 `'0'` 且绝不泄给被观察租户。
 */
export function assertObservationProfileTenantZeroIsolation(
  rows: ExtAuditDiffDbRow[],
  observedTenantId: string,
  contextLabel: string,
): void {
  expect(
    rows.length,
    `${contextLabel} 个人中心跨租户观察态修改应落盘至少 1 条 ext_audit_diff 记录`,
  ).toBeGreaterThanOrEqual(1);
  for (const row of rows) {
    expect(
      String(row.tenant_id),
      `${contextLabel} 超管个人中心变更必须强归属平台租户 0，不得泄漏给观察租户 ${observedTenantId}`,
    ).toBe('0');
    expect(String(row.tenant_id)).not.toBe(observedTenantId);
  }
}
