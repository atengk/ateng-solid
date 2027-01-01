import type { AdminProfileResponse } from '../clients/api-client';
import type { ExtJobMetaVO } from '../clients/ext-job-api-client';

/**
 * `ext-job` 分布式任务调度中心（外接 ateng-job）全栈验收纯领域规则：
 * 核验 `enabledExtensions` 启停标记、`/admin/ext/job/meta` 脱敏与零密钥契约、
 * 受权 BFF 可信代理头映射与 `?tenantId=` 剥离规则，以及 SSE 实时日志流事件格式。
 *
 * @author Ateng
 * @since 2027-01-01
 */

export interface ExtJobBootstrapEcho {
  user?: string;
  tenant?: string;
  availableTenants?: string[];
  permissions?: string[];
  workerGroups?: string[];
  queryEcho?: string;
}

export interface ExtJobProbeResult {
  status: number;
  code?: number | string;
}

const FORBIDDEN_SECRET_KEYS = new Set([
  'workerHmacSecret',
  'workerStaticToken',
  'proxySharedSecret',
]);

function normalizeExtensions(raw: readonly string[] | undefined): string[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  return raw.map((item) => item.trim().toLowerCase()).filter(Boolean);
}

/**
 * 断言 `GET /admin/auth/info` 的 `enabledExtensions` 包含 `'job'`。
 */
export function assertAdminProfileExtJobOn(
  profile: Pick<AdminProfileResponse, 'enabledExtensions'>,
  contextLabel: string,
): void {
  const extensions = normalizeExtensions(profile.enabledExtensions);
  if (!extensions.includes('job')) {
    throw new Error(
      `${contextLabel} 期望 enabledExtensions 包含 "job"，实际为: ${JSON.stringify(extensions)}`,
    );
  }
}

/**
 * 断言 `GET /admin/auth/info` 的 `enabledExtensions` 不包含 `'job'`（`ext=off` 或未购套餐租户）。
 */
export function assertAdminProfileExcludesJob(
  profile: Pick<AdminProfileResponse, 'enabledExtensions'>,
  contextLabel: string,
): void {
  const extensions = normalizeExtensions(profile.enabledExtensions);
  if (extensions.includes('job')) {
    throw new Error(
      `${contextLabel} 意外暴露了扩展 "job": ${JSON.stringify(extensions)}`,
    );
  }
}

/**
 * 校验 `GET /admin/ext/job/meta` 响应结构合法且绝不泄露任何内部密钥字段。
 */
export function assertExtJobMetaContract(
  meta: ExtJobMetaVO & Record<string, unknown>,
  options: {
    expectedMode?: 'embedded' | 'remote';
    expectedTenantScope?: string;
    expectedCanSwitchTenant?: boolean;
    expectedUpstreamConfigured?: boolean;
  } = {},
  contextLabel = 'GET /admin/ext/job/meta',
): void {
  for (const forbidden of FORBIDDEN_SECRET_KEYS) {
    if (forbidden in meta) {
      throw new Error(`${contextLabel} 违规下发了敏感密钥字段 "${forbidden}"`);
    }
  }
  if (meta.mode !== 'embedded' && meta.mode !== 'remote') {
    throw new Error(`${contextLabel} mode 异常（仅允许 embedded/remote）: ${String(meta.mode)}`);
  }
  if (options.expectedMode !== undefined && meta.mode !== options.expectedMode) {
    throw new Error(
      `${contextLabel} mode 期望 "${options.expectedMode}"，实际 "${String(meta.mode)}"`,
    );
  }
  if (meta.consoleUrl !== '/admin/ext/job/console/ateng-job/') {
    throw new Error(`${contextLabel} consoleUrl 异常: ${String(meta.consoleUrl)}`);
  }
  if (meta.authHeaderName !== 'satoken-admin' || meta.authHeaderPrefix !== '') {
    throw new Error(
      `${contextLabel} 认证头配置异常: name=${String(meta.authHeaderName)}, prefix=${JSON.stringify(meta.authHeaderPrefix)}`,
    );
  }
  if (meta.tenantHeaderName !== 'X-Ateng-Job-Tenant') {
    throw new Error(`${contextLabel} tenantHeaderName 异常: ${String(meta.tenantHeaderName)}`);
  }
  if (
    options.expectedTenantScope !== undefined &&
    meta.initialTenantScope !== options.expectedTenantScope
  ) {
    throw new Error(
      `${contextLabel} initialTenantScope 期望 "${options.expectedTenantScope}"，实际 "${String(meta.initialTenantScope)}"`,
    );
  }
  if (
    options.expectedCanSwitchTenant !== undefined &&
    meta.canSwitchTenant !== options.expectedCanSwitchTenant
  ) {
    throw new Error(
      `${contextLabel} canSwitchTenant 期望 ${String(options.expectedCanSwitchTenant)}，实际 ${String(meta.canSwitchTenant)}`,
    );
  }
  if (
    options.expectedUpstreamConfigured !== undefined &&
    meta.upstreamConfigured !== options.expectedUpstreamConfigured
  ) {
    throw new Error(
      `${contextLabel} upstreamConfigured 期望 ${String(options.expectedUpstreamConfigured)}，实际 ${String(meta.upstreamConfigured)}`,
    );
  }
}

/**
 * 校验同源受权代理透传至上游 `/api/v1/bootstrap` 的可信身份、租户域、权限集合与 query 参数净化结果。
 */
export function assertExtJobBootstrapTrustedHeaders(
  echo: ExtJobBootstrapEcho,
  expected: {
    tenant: string;
    requiredPermissions?: readonly string[];
    forbiddenQueryParam?: string;
    expectNonEmptyUser?: boolean;
  },
  contextLabel = 'GET /admin/ext/job/console/ateng-job/api/v1/bootstrap',
): void {
  if (expected.expectNonEmptyUser !== false && (!echo.user || !echo.user.trim())) {
    throw new Error(`${contextLabel} 未收到 X-Forwarded-User 可信身份头`);
  }
  if (echo.tenant !== expected.tenant) {
    throw new Error(
      `${contextLabel} X-Forwarded-Tenant 期望 "${expected.tenant}"，实际 "${String(echo.tenant)}"`,
    );
  }
  const actualPerms = new Set(echo.permissions ?? []);
  for (const required of expected.requiredPermissions ?? []) {
    if (!actualPerms.has(required)) {
      throw new Error(
        `${contextLabel} X-Forwarded-Permissions 缺少 "${required}"，实际=${JSON.stringify(echo.permissions ?? [])}`,
      );
    }
  }
  if (
    expected.forbiddenQueryParam &&
    typeof echo.queryEcho === 'string' &&
    echo.queryEcho.toLowerCase().includes(`${expected.forbiddenQueryParam.toLowerCase()}=`)
  ) {
    throw new Error(
      `${contextLabel} 未剥离敏感查询参数 "${expected.forbiddenQueryParam}": queryEcho=${echo.queryEcho}`,
    );
  }
}

/**
 * 断言 SSE 日志流响应体包含预期事件流片段且未发生缓冲截断。
 */
export function assertExtJobSseStreamEvents(
  rawBody: string,
  expectedSubstrings: readonly string[],
  contextLabel = 'SSE logs/stream',
): void {
  if (!rawBody || !rawBody.includes('data:')) {
    throw new Error(`${contextLabel} 未返回合法 text/event-stream 事件数据`);
  }
  for (const needle of expectedSubstrings) {
    if (!rawBody.includes(needle)) {
      throw new Error(`${contextLabel} 响应流缺少预期内容 "${needle}"`);
    }
  }
}

/**
 * 断言 `ext=off` 下 `ext-job` 接口返回 404。
 */
export function assertExtJobEndpointNotFound(
  probe: ExtJobProbeResult,
  contextLabel: string,
): void {
  const numericCode = probe.code !== undefined ? Number(probe.code) : undefined;
  if (probe.status !== 404 && numericCode !== 404) {
    throw new Error(
      `${contextLabel} 期望返回 404，实际 HTTP=${probe.status}, code=${String(probe.code)}`,
    );
  }
}
