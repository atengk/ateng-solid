/**
 * `ext=off` 纯内核零回归边界校验纯领域规则：
 * 校验登录前置能力白名单最小面、用户摘要 `enabledExtensions` 空集以及菜单/路由树三前缀隔离与零空 `M` 目录约束。
 *
 * @author Ateng
 * @since 2026-12-03
 */

/** 登录前公开扩展元数据条目 */
export interface LoginExtensionPayload {
  id: string;
  metadata?: Record<string, unknown>;
}

/** `GET /admin/auth/login-config` 响应体载荷 */
export interface LoginConfigPayload {
  tenantEnabled: boolean;
  captchaEnabled: boolean;
  enabledGrantTypes: string[];
  loginExtensions: LoginExtensionPayload[];
}

/** 菜单/路由树节点最小核验结构 */
export interface ExtCheckableMenuNode {
  id?: string;
  menuType?: string;
  title?: string;
  path?: string | null;
  component?: string | null;
  perms?: string | null;
  children?: readonly ExtCheckableMenuNode[];
}

/** `assertLoginConfigExtOff` 可选交叉核验参数 */
export interface LoginConfigExtOffOptions {
  /** 预期多租户开关状态 */
  expectedTenantEnabled?: boolean;
  /** 预期图形验证码开关状态 */
  expectedCaptchaEnabled?: boolean;
  /** 兼容接口 `GET /admin/auth/captcha` 的对照返回值 */
  captchaProbe?: {
    enabled: boolean;
    tenantEnabled: boolean;
  };
}

/** 菜单/路由树纯内核校验可选配置 */
export interface MenuTreeExtOffOptions {
  /** 是否允许空菜单树（例如零菜单权限测试账号场景，默认 `false`） */
  allowEmpty?: boolean;
}

const LOGIN_CONFIG_ALLOWED_KEYS = new Set<string>([
  'tenantEnabled',
  'captchaEnabled',
  'enabledGrantTypes',
  'loginExtensions',
]);

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function normalizePathValue(raw: string | null | undefined): string {
  return typeof raw === 'string' ? raw.trim().toLowerCase() : '';
}

function isExtPrefixedSegment(raw: string | null | undefined): boolean {
  const normalized = normalizePathValue(raw).replace(/^\/+/, '');
  return normalized === 'ext' || normalized.startsWith('ext/');
}

function formatNodeLabel(node: ExtCheckableMenuNode): string {
  const idPart = node.id ? `id=${node.id}` : 'id=unknown';
  const titlePart = node.title ? `title=${node.title}` : 'title=untitled';
  return `${titlePart}(${idPart})`;
}

function hasBusinessLeafDescendant(
  node: ExtCheckableMenuNode,
  treeLabel: string,
): boolean {
  const children = Array.isArray(node.children) ? node.children : [];
  let hasLeaf = false;
  for (const child of children) {
    if (checkMenuNodePureKernel(child, treeLabel)) {
      hasLeaf = true;
    }
  }
  return hasLeaf;
}

function checkMenuNodePureKernel(
  node: unknown,
  treeLabel: string,
): boolean {
  if (!isPlainRecord(node)) {
    throw new Error(`${treeLabel} 存在非对象类型的异常菜单节点`);
  }
  const typedNode = node as ExtCheckableMenuNode;
  const nodeLabel = formatNodeLabel(typedNode);
  if (isExtPrefixedSegment(typedNode.path)) {
    throw new Error(
      `${treeLabel} 在 ${nodeLabel} 检测到扩展路由前缀残留 path="${String(typedNode.path)}"`,
    );
  }

  if (isExtPrefixedSegment(typedNode.component)) {
    throw new Error(
      `${treeLabel} 在 ${nodeLabel} 检测到扩展组件前缀残留 component="${String(typedNode.component)}"`,
    );
  }

  const perms = normalizePathValue(typedNode.perms);
  if (perms.startsWith('ext:')) {
    throw new Error(
      `${treeLabel} 在 ${nodeLabel} 检测到扩展权限前缀残留 perms="${String(typedNode.perms)}"`,
    );
  }

  const hasChildren = Array.isArray(typedNode.children) && typedNode.children.length > 0;
  if (typedNode.menuType === 'M') {
    const hasDescendantLeaf = hasChildren && hasBusinessLeafDescendant(typedNode, treeLabel);
    if (!hasDescendantLeaf) {
      throw new Error(`${treeLabel} 在 ${nodeLabel} 检测到无有效子节点的空 M 目录残留`);
    }
    return true;
  }

  if (hasChildren) {
    hasBusinessLeafDescendant(typedNode, treeLabel);
  }
  return true;
}

/**
 * 校验 `ext=off` 下 `GET /admin/auth/login-config` 仅返回登录前最小能力白名单，无非登录扩展字段泄漏。
 *
 * @param config  待校验的 `login-config` 载荷
 * @param options 可选多租户/验证码预期值及 `/admin/auth/captcha` 兼容对照对象
 * @throws {Error} 字段越界、`loginExtensions` 非空、缺少 `password` 授权或开关对照失配时抛出
 */
export function assertLoginConfigExtOff(
  config: unknown,
  options: LoginConfigExtOffOptions = {},
): void {
  if (!isPlainRecord(config)) {
    throw new Error('GET /admin/auth/login-config 返回载荷必须为非空对象');
  }

  for (const key of Object.keys(config)) {
    if (!LOGIN_CONFIG_ALLOWED_KEYS.has(key)) {
      throw new Error(`GET /admin/auth/login-config 存在未授权白名单外字段: "${key}"`);
    }
  }

  if (typeof config.tenantEnabled !== 'boolean') {
    throw new Error('GET /admin/auth/login-config 缺少布尔字段 tenantEnabled');
  }
  if (typeof config.captchaEnabled !== 'boolean') {
    throw new Error('GET /admin/auth/login-config 缺少布尔字段 captchaEnabled');
  }
  if (!Array.isArray(config.enabledGrantTypes)) {
    throw new Error('GET /admin/auth/login-config 缺少数组字段 enabledGrantTypes');
  }
  const grantTypes = config.enabledGrantTypes;
  const isStrictPasswordGrantOnly =
    grantTypes.length === 1 && grantTypes[0] === 'password';
  if (!isStrictPasswordGrantOnly) {
    throw new Error(
      `ext=off 模式下 GET /admin/auth/login-config enabledGrantTypes 必须严格为 ["password"]，实际: [${grantTypes.join(', ')}]`,
    );
  }
  if (!Array.isArray(config.loginExtensions)) {
    throw new Error('GET /admin/auth/login-config 缺少数组字段 loginExtensions');
  }
  if (config.loginExtensions.length > 0) {
    throw new Error(
      `ext=off 模式下 loginExtensions 必须为空数组，实际数量=${config.loginExtensions.length}`,
    );
  }

  if (
    options.expectedTenantEnabled !== undefined &&
    config.tenantEnabled !== options.expectedTenantEnabled
  ) {
    throw new Error(
      `login-config tenantEnabled (${String(config.tenantEnabled)}) 与预期 (${String(options.expectedTenantEnabled)}) 不一致`,
    );
  }
  if (
    options.expectedCaptchaEnabled !== undefined &&
    config.captchaEnabled !== options.expectedCaptchaEnabled
  ) {
    throw new Error(
      `login-config captchaEnabled (${String(config.captchaEnabled)}) 与预期 (${String(options.expectedCaptchaEnabled)}) 不一致`,
    );
  }
  if (options.captchaProbe) {
    if (config.captchaEnabled !== options.captchaProbe.enabled) {
      throw new Error(
        `login-config captchaEnabled (${String(config.captchaEnabled)}) 与 /captcha enabled (${String(options.captchaProbe.enabled)}) 不一致`,
      );
    }
    if (config.tenantEnabled !== options.captchaProbe.tenantEnabled) {
      throw new Error(
        `login-config tenantEnabled (${String(config.tenantEnabled)}) 与 /captcha tenantEnabled (${String(options.captchaProbe.tenantEnabled)}) 不一致`,
      );
    }
  }
}

/**
 * 校验 `ext=off` 下 `GET /admin/auth/info` 返回的 `enabledExtensions` 稳定为空数组 `[]`。
 *
 * @param profile      待校验的用户身份摘要对象
 * @param contextLabel 报错上下文标识（默认 `GET /admin/auth/info`）
 * @throws {Error} 载荷非对象、`enabledExtensions` 缺失、非数组或非空时抛出
 */
export function assertAdminProfileExtOff(
  profile: unknown,
  contextLabel = 'GET /admin/auth/info',
): void {
  if (!isPlainRecord(profile)) {
    throw new Error(`${contextLabel} 返回载荷必须为非空对象`);
  }
  if (!Array.isArray(profile.enabledExtensions)) {
    throw new Error(`${contextLabel} 缺少数组字段 enabledExtensions`);
  }
  if (profile.enabledExtensions.length > 0) {
    throw new Error(
      `ext=off 模式下 ${contextLabel} enabledExtensions 必须为空数组，实际=[${profile.enabledExtensions.join(', ')}]`,
    );
  }
}

/**
 * 递归校验动态路由树或系统菜单树在 `ext=off` 下保持纯内核态：
 * 严禁存在 `/ext` 路由前缀、`ext` 组件前缀、`ext:` 权限前缀或无有效子节点的空 `M` 目录。
 *
 * @param nodes     待校验树根节点列表
 * @param treeLabel 树来源名称（用于清晰报错）
 * @param options   可选配置（如零菜单账号场景可传 `allowEmpty: true`）
 * @throws {Error} 非数组、默认空树、存在任一扩展三前缀残留或空 `M` 目录时抛出
 */
export function assertMenuTreePureKernelExtOff(
  nodes: unknown,
  treeLabel: string,
  options: MenuTreeExtOffOptions = {},
): void {
  if (!Array.isArray(nodes)) {
    throw new Error(`${treeLabel} 返回载荷必须为数组`);
  }
  if (!options.allowEmpty && nodes.length === 0) {
    throw new Error(`${treeLabel} 菜单树不得为空数组`);
  }
  for (const node of nodes) {
    checkMenuNodePureKernel(node, treeLabel);
  }
}
