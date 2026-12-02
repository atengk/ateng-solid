/**
 * 组织架构祖级链、双向菜单图标与 5 级 DataScope 纯规则判定器。
 *
 * @author Ateng
 * @since 2026-12-01
 */

/**
 * 5 级数据权限枚举值（对齐后端 {@code DataScopeType}）。
 */
export const DATA_SCOPE_TYPE = {
  ALL: 1,
  CUSTOM: 2,
  DEPT: 3,
  DEPT_AND_CHILD: 4,
  SELF: 5,
} as const;

export type DataScopeValue = (typeof DATA_SCOPE_TYPE)[keyof typeof DATA_SCOPE_TYPE];

export interface DeptHierarchyNode {
  id: string;
  ancestors: string | null | undefined;
}

export interface DataScopeRoleSpec {
  dataScope: DataScopeValue;
  customDeptIds?: readonly string[];
}

export interface DataScopeUserSpec {
  username: string;
  deptId: string | null | undefined;
}

export interface ComputeDataScopeVisibilityInput {
  actorUsername: string;
  actorDeptId: string;
  roles: readonly DataScopeRoleSpec[];
  depts: readonly DeptHierarchyNode[];
  users: readonly DataScopeUserSpec[];
}

const LEGACY_ICON_KEBAB_FALLBACK_MAP: Readonly<Record<string, string>> = {
  DArrowLeft: 'd-arrow-left',
  DArrowRight: 'd-arrow-right',
  DCaret: 'd-caret',
};

function parseCsvIds(raw: string | null | undefined): string[] {
  if (!raw || typeof raw !== 'string') {
    return [];
  }
  return raw
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);
}

/**
 * 根据父部门 {@code ancestors} 与父主键构造期望的子节点 {@code ancestors} 串。
 *
 * @param parentAncestors 父部门祖级链；顶级节点时传 {@code null} 或 {@code undefined}
 * @param parentId        父部门主键（顶级部门传 {@code '0'}）
 * @return 规范化的逗号分隔祖级链（如 {@code '0,100'}）
 */
export function buildExpectedAncestors(
  parentAncestors: string | null | undefined,
  parentId: string,
): string {
  const trimmedParent = parentId.trim();
  if (trimmedParent === '0') {
    return '0';
  }
  const base = (parentAncestors ?? '').trim();
  return base ? `${base},${trimmedParent}` : `0,${trimmedParent}`;
}

/**
 * 校验实际数据库 {@code ancestors} 字段是否严格匹配期望的祖先主键序列。
 *
 * @param actual            数据库实际 {@code ancestors} 字符串
 * @param expectedParentIds 按层级排列的期望祖先主键序列（含 {@code '0'}）
 * @return 完全一致返回 {@code true}
 */
export function isExpectedAncestors(
  actual: string | null | undefined,
  expectedParentIds: readonly string[],
): boolean {
  const actualParts = parseCsvIds(actual);
  if (actualParts.length === 0 || actualParts.length !== expectedParentIds.length) {
    return false;
  }
  return actualParts.every((part, index) => part === expectedParentIds[index]);
}

/**
 * 将后端 / Element Plus / Iconify 图标名称归一为小写 kebab-case（剥离 {@code ep:} 与 {@code el-icon-} 前缀）。
 *
 * @param rawIcon 原始图标名称
 * @return 归一化后的 kebab-case 名称；空值返回空串
 */
export function toKebabIconName(rawIcon: string | null | undefined): string {
  const trimmed = (rawIcon ?? '').trim();
  if (!trimmed) {
    return '';
  }
  const stripped = trimmed
    .replace(/^ep:/i, '')
    .replace(/^el-icon-/i, '');
  const fallbackHit = LEGACY_ICON_KEBAB_FALLBACK_MAP[stripped];
  if (fallbackHit) {
    return fallbackHit;
  }
  return stripped
    .replaceAll(/([a-z\d])([A-Z])/g, '$1-$2')
    .replaceAll(/[_\s]+/g, '-')
    .toLowerCase();
}

/**
 * 判断数据库存储图标与期望图标名在自研端（PascalCase）及 VBen 端（{@code ep:*}）之间是否等价。
 *
 * @param dbIcon       数据库实际存储图标
 * @param expectedIcon 期望图标名（PascalCase / {@code ep:*} / {@code el-icon-*}）
 * @return 非空且双向归一后一致返回 {@code true}
 */
export function isCompatibleIconPair(
  dbIcon: string | null | undefined,
  expectedIcon: string | null | undefined,
): boolean {
  const left = toKebabIconName(dbIcon);
  const right = toKebabIconName(expectedIcon);
  return Boolean(left) && left === right;
}

function collectDeptAndChildIds(
  rootDeptId: string,
  depts: readonly DeptHierarchyNode[],
): Set<string> {
  const result = new Set<string>([rootDeptId]);
  for (const dept of depts) {
    if (dept.id === rootDeptId) {
      continue;
    }
    if (parseCsvIds(dept.ancestors).includes(rootDeptId)) {
      result.add(dept.id);
    }
  }
  return result;
}

/**
 * 计算操作人在多角色并集规则与 5 级 DataScope 下的理论可见用户账号列表（保持入参顺序）。
 *
 * @param input 计算上下文（当前操作人、所属部门、分配角色权限集、部门树、候选用户集）
 * @return 当前操作人可见的用户账号列表
 */
export function computeExpectedVisibleUsernames(
  input: ComputeDataScopeVisibilityInput,
): string[] {
  const { actorUsername, actorDeptId, roles, depts, users } = input;
  if (roles.length === 0) {
    return [];
  }

  // 1. 任意角色具备 ALL 权限时直接放行全租户全部用户
  if (roles.some((role) => role.dataScope === DATA_SCOPE_TYPE.ALL)) {
    return users.map((user) => user.username);
  }

  // 2. 合并各角色授予的可见部门并集与 SELF 标记
  const allowedDeptIds = new Set<string>();
  let includeSelf = false;

  for (const role of roles) {
    switch (role.dataScope) {
      case DATA_SCOPE_TYPE.CUSTOM: {
        for (const deptId of role.customDeptIds ?? []) {
          allowedDeptIds.add(deptId);
        }
        break;
      }
      case DATA_SCOPE_TYPE.DEPT: {
        allowedDeptIds.add(actorDeptId);
        break;
      }
      case DATA_SCOPE_TYPE.DEPT_AND_CHILD: {
        for (const deptId of collectDeptAndChildIds(actorDeptId, depts)) {
          allowedDeptIds.add(deptId);
        }
        break;
      }
      case DATA_SCOPE_TYPE.SELF: {
        includeSelf = true;
        break;
      }
      default: {
        break;
      }
    }
  }

  return users
    .filter(
      (user) =>
        (user.deptId !== null &&
          user.deptId !== undefined &&
          allowedDeptIds.has(user.deptId)) ||
        (includeSelf && user.username === actorUsername),
    )
    .map((user) => user.username);
}
