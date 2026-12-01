/**
 * 测试前缀隔离与目标安全守卫：物理阻断向非本地地址发起未授权测试，并禁止操作默认平台超管及种子租户。
 *
 * @author Ateng
 * @since 2026-12-01
 */

export const E2E_TEST_PREFIX = 'e2e_';

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);
const PROTECTED_USERNAMES = new Set(['superadmin']);
const PROTECTED_ROLES = new Set(['super_admin', 'admin']);
const PROTECTED_TENANT_IDS = new Set(['0']);
const PROTECTED_TENANT_CODES = new Set(['000000']);

/**
 * 校验目标访问地址是否处于本地安全回环范围。
 *
 * @param targetUrl   待校验的 HTTP/HTTPS 目标地址
 * @param allowRemote 是否显式放行远程地址
 * @throws {Error} 目标非法或未授权指向非本地地址时抛出拦截异常
 */
export function assertSafeTargetUrl(targetUrl: string, allowRemote: boolean): void {
  let parsed: URL;
  try {
    parsed = new URL(targetUrl);
  } catch {
    throw new Error(`无效的目标 URL: ${targetUrl}`);
  }

  const host = parsed.hostname.toLowerCase();
  if (!allowRemote && !LOOPBACK_HOSTS.has(host)) {
    throw new Error(
      `安全护栏拦截非本地目标地址 "${targetUrl}"；如确需对远程测试环境执行，请显式设置 E2E_ALLOW_REMOTE=true`,
    );
  }
}

/**
 * 校验待变更、锁定、停用或删除的目标身份，物理禁止触碰平台默认超管与内置租户 0。
 *
 * @param target 目标身份标识集合
 * @throws {Error} 命中受保护内置身份或租户时立即抛出安全异常
 */
export function assertProtectedAccountSafe(target: {
  username?: string;
  roleKey?: string;
  tenantId?: string;
  tenantCode?: string;
}): void {
  if (target.username !== undefined) {
    const normalizedUser = target.username.trim().toLowerCase();
    if (PROTECTED_USERNAMES.has(normalizedUser)) {
      throw new Error(`安全护栏禁止锁定、改密、停用或删除平台默认超管账号: ${target.username}`);
    }
  }
  if (target.roleKey !== undefined) {
    const normalizedRole = target.roleKey.trim().toLowerCase();
    if (PROTECTED_ROLES.has(normalizedRole)) {
      throw new Error(`安全护栏禁止变更或删除平台保留角色: ${target.roleKey}`);
    }
  }
  if (target.tenantId !== undefined && PROTECTED_TENANT_IDS.has(target.tenantId.trim())) {
    throw new Error(`安全护栏禁止停用或删除平台默认租户: ${target.tenantId}`);
  }
  if (target.tenantCode !== undefined && PROTECTED_TENANT_CODES.has(target.tenantCode.trim())) {
    throw new Error(`安全护栏禁止停用或删除平台默认租户编码: ${target.tenantCode}`);
  }
}

/**
 * 校验测试造数与清理标识是否严格遵循 {@link E2E_TEST_PREFIX} 前缀隔离约定。
 *
 * @param identifier 待校验账号、编码、名称或字典标识
 * @throws {Error} 不符合前缀隔离约定时抛出异常
 */
export function assertTestPrefix(identifier: string): void {
  const trimmed = identifier.trim();
  if (!trimmed.startsWith(E2E_TEST_PREFIX) || trimmed.length <= E2E_TEST_PREFIX.length) {
    throw new Error(`测试前缀隔离校验失败，必须以 "${E2E_TEST_PREFIX}" 开头且含有效后缀: "${identifier}"`);
  }
}
