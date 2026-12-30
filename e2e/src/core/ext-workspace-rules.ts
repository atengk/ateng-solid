/**
 * `ext-workspace` 个人效率工作空间、全员脱敏同事通讯录与全局聚合检索核心契约常量及纯函数断言规则（零网络副作用）。
 *
 * @author Ateng
 * @since 2026-12-30
 */

export const EXT_WORKSPACE_EXTENSION_ID = 'workspace' as const;

/** 个人效率空间独占 3+1 物理表清单。 */
export const EXT_WORKSPACE_TABLES = [
  'ext_ws_note',
  'ext_ws_todo',
  'ext_ws_snippet',
  'ext_ws_sync_cursor',
] as const;

/** 为工作空间预留的空白菜单号段（严禁存在任何 `sys_menu` 种子）。 */
export const EXT_WORKSPACE_RESERVED_MENU_RANGE = {
  min: 69000,
  max: 69999,
} as const;

/** `ExtWorkspaceResultCode` 全量 8 项业务错误码（`130001 ~ 130008`）。 */
export const EXT_WORKSPACE_CODES = {
  SYNC_REQUEST_INVALID: 130001,
  SYNC_BATCH_LIMIT_EXCEEDED: 130002,
  QUOTA_EXCEEDED: 130003,
  CONTENT_LIMIT_EXCEEDED: 130004,
  UNSUPPORTED_ENTITY_OR_ACTION: 130005,
  SYNC_CURSOR_INVALID: 130006,
  COLLEAGUE_NOT_FOUND: 130007,
  SEARCH_KEYWORD_INVALID: 130008,
} as const;

export interface WorkspaceMenuCheckNode {
  id?: string | number;
  title?: string;
  path?: string | null;
  component?: string | null;
  perms?: string | null;
  children?: readonly WorkspaceMenuCheckNode[];
}

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

/**
 * 将 Unix 毫秒时间戳格式化为后端 Jackson 约定的 `yyyy-MM-dd HH:mm:ss` 本地时间字符串。
 *
 * @param epochMs Unix 毫秒时间戳
 * @return `yyyy-MM-dd HH:mm:ss` 格式字符串
 */
export function formatWorkspaceServerDateTime(epochMs: number): string {
  if (!Number.isFinite(epochMs)) {
    throw new Error(`非法时间戳: ${String(epochMs)}`);
  }
  const date = new Date(epochMs);
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())} ${pad2(date.getHours())}:${pad2(date.getMinutes())}:${pad2(date.getSeconds())}`;
}

/**
 * 递归校验路由树或菜单树严守 `ext-workspace` 零后台菜单种子约束（空白预留号段 `69000 ~ 69999`、零 `/ext/workspace*` 与零 `ext:workspace:*`）。
 *
 * @param nodes     菜单或路由根节点列表
 * @param treeLabel 报错上下文标识
 */
export function assertMenuTreeZeroWorkspaceSeed(
  nodes: readonly WorkspaceMenuCheckNode[],
  treeLabel = '菜单/路由树',
): void {
  const walk = (list: readonly WorkspaceMenuCheckNode[]): void => {
    for (const node of list) {
      const numericId = node.id !== undefined ? Number(node.id) : Number.NaN;
      if (
        Number.isInteger(numericId) &&
        numericId >= EXT_WORKSPACE_RESERVED_MENU_RANGE.min &&
        numericId <= EXT_WORKSPACE_RESERVED_MENU_RANGE.max
      ) {
        throw new Error(
          `${treeLabel} 检测到非法 ext-workspace 预留号段菜单种子: id=${String(node.id)} title=${String(node.title ?? '')}`,
        );
      }
      const pathVal = (node.path ?? '').trim().toLowerCase();
      if (pathVal.includes('/ext/workspace') || pathVal.startsWith('ext/workspace')) {
        throw new Error(`${treeLabel} 检测到非法 ext-workspace 路由路径: path="${String(node.path)}"`);
      }
      const permsVal = (node.perms ?? '').trim().toLowerCase();
      if (permsVal.startsWith('ext:workspace:')) {
        throw new Error(`${treeLabel} 检测到非法 ext-workspace 权限码: perms="${String(node.perms)}"`);
      }
      if (Array.isArray(node.children) && node.children.length > 0) {
        walk(node.children);
      }
    }
  };
  walk(nodes);
}

/**
 * 严格校验全员只读同事卡片的手机号与邮箱均已强脱敏且零明文 PII 泄漏。
 *
 * @param card  服务端返回的同事卡片
 * @param raw   造数时的原始明文手机号与邮箱
 * @param label 报错上下文标识
 */
export function assertColleagueCardMasked(
  card: { phone?: string | null; email?: string | null },
  raw: { phone?: string; email?: string },
  label = '同事通讯录卡片',
): void {
  if (raw.phone) {
    const maskedPhone = card.phone?.trim() ?? '';
    if (!maskedPhone) {
      throw new Error(`${label} 缺少脱敏手机号`);
    }
    if (maskedPhone === raw.phone || maskedPhone.includes(raw.phone)) {
      throw new Error(`${label} 发生明文手机号 PII 泄漏: "${maskedPhone}"`);
    }
    if (!maskedPhone.includes('*')) {
      throw new Error(`${label} 手机号未包含脱敏星号掩码: "${maskedPhone}"`);
    }
    if (!maskedPhone.startsWith(raw.phone.slice(0, 3)) || !maskedPhone.endsWith(raw.phone.slice(-4))) {
      throw new Error(
        `${label} 脱敏手机号首尾号段与原始值不匹配: expected=${raw.phone.slice(0, 3)}****${raw.phone.slice(-4)}, actual="${maskedPhone}"`,
      );
    }
  }

  if (raw.email) {
    const maskedEmail = card.email?.trim() ?? '';
    if (!maskedEmail) {
      throw new Error(`${label} 缺少脱敏电子邮箱`);
    }
    if (maskedEmail.toLowerCase() === raw.email.toLowerCase()) {
      throw new Error(`${label} 发生明文电子邮箱 PII 泄漏: "${maskedEmail}"`);
    }
    if (!maskedEmail.includes('*') || !maskedEmail.includes('@')) {
      throw new Error(`${label} 电子邮箱未符合脱敏掩码格式: "${maskedEmail}"`);
    }
  }
}

/**
 * 校验增量拉取结果按 `syncSeq` 严格单调递增（无倒退与重复序号）。
 *
 * @param changes 变更条目列表
 * @param label   报错上下文标识
 */
export function assertSyncChangesStrictlyAscending(
  changes: ReadonlyArray<{ syncSeq?: string | number | null }>,
  label = '工作空间增量拉取结果',
): void {
  let prev: bigint | null = null;
  for (let i = 0; i < changes.length; i += 1) {
    const rawSeq = changes[i]?.syncSeq;
    if (rawSeq === null || rawSeq === undefined || !/^\d+$/.test(String(rawSeq))) {
      throw new Error(`${label}[${i}] 缺少合法数值型 syncSeq: ${String(rawSeq)}`);
    }
    const current = BigInt(String(rawSeq));
    if (prev !== null && current <= prev) {
      throw new Error(
        `${label}[${i}] syncSeq 未严格递增: prev=${prev.toString()}, current=${current.toString()}`,
      );
    }
    prev = current;
  }
}

/**
 * 校验全局聚合检索结果包含指定非空分类且降级列表为空。
 */
export function assertWorkspaceSearchHitCategories(
  searchResult: {
    groups?: ReadonlyArray<{ category: string; hits: readonly unknown[] }>;
    degradedCategories?: readonly string[];
  },
  expectedCategories: readonly string[],
  label = '全局聚合检索',
): void {
  const degraded = searchResult.degradedCategories ?? [];
  if (degraded.length > 0) {
    throw new Error(`${label} 出现非预期降级分类: [${degraded.join(', ')}]`);
  }
  const groups = searchResult.groups ?? [];
  for (const expectedCat of expectedCategories) {
    const matched = groups.find((g) => g.category === expectedCat);
    if (!matched || matched.hits.length === 0) {
      throw new Error(
        `${label} 未命中预期分类 "${expectedCat}"，实际返回分组: [${groups.map((g) => `${g.category}(${g.hits.length})`).join(', ')}]`,
      );
    }
  }
}
