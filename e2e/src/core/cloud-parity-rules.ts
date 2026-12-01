/**
 * Cloud 微服务网关态与内部壳零信任、链路头去重及双态契约等效纯领域断言模块。
 *
 * @author Ateng
 * @since 2026-12-01
 */

export interface RawHttpProbeResult {
  /** HTTP 响应状态码 */
  status: number;
  /** HTTP 响应头键值对 */
  headers: Record<string, string>;
  /** 原始响应文本正文 */
  bodyText: string;
}

export interface GatewayContractParityInput {
  /** 登录账号名称 */
  username: string;
  /** 当前工作租户 ID */
  tenantId: string;
  /** 当前多租户功能开关状态 */
  tenantEnabled: boolean;
  /** 动态路由菜单展开后的路径集合 */
  routePaths: string[];
  /** 静态枚举编码列表 */
  enumValues: string[];
  /** 预期至少包含的静态枚举编码列表 */
  expectedEnumValues: string[];
  /** 原始明文手机号（用于脱敏对照） */
  rawPhone: string;
  /** 列表返回的脱敏手机号 */
  maskedPhone: string | null | undefined;
  /** 原始明文邮箱（用于脱敏对照） */
  rawEmail: string;
  /** 列表返回的脱敏邮箱 */
  maskedEmail: string | null | undefined;
}

const STACK_TRACE_LEAK_PATTERN = /(java\.lang\.|org\.springframework\.|Caused by:|Exception:)/;

const REQUIRED_CORE_DYNAMIC_ROUTES = [
  '/system/user',
  '/system/role',
  '/system/dept',
  '/system/dict',
  '/system/config',
  '/system/oper-log',
] as const;

function findHeaderIgnoreCase(headers: Record<string, string>, name: string): string | undefined {
  const target = name.toLowerCase();
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === target) {
      return value;
    }
  }
  return undefined;
}

/**
 * 校验绕过网关直击内部微服务壳时，因缺少 `SA-SAME-TOKEN` 被 `B27` 过滤器拒绝并返回 `403`（不透出堆栈或业务载荷）。
 *
 * @param probe         原始 HTTP 探测结果
 * @param endpointLabel 被探测内部壳端点标识
 * @throws {Error} 未命中 `403` 零信任拦截或响应存在未脱敏堆栈时抛出
 */
export function assertSameTokenRejected(probe: RawHttpProbeResult, endpointLabel: string): void {
  if (probe.status !== 200 && probe.status !== 403) {
    throw new Error(
      `${endpointLabel} 绕过网关应受控拒绝 (HTTP 200/403)，实际返回 HTTP ${probe.status}`,
    );
  }
  if (STACK_TRACE_LEAK_PATTERN.test(probe.bodyText)) {
    throw new Error(`${endpointLabel} 拒绝响应疑似透出 Java 堆栈信息`);
  }

  let parsed: { code?: unknown; success?: unknown; msg?: unknown };
  try {
    parsed = JSON.parse(probe.bodyText) as { code?: unknown; success?: unknown; msg?: unknown };
  } catch {
    throw new Error(`${endpointLabel} 预期返回 JSON 信封 403，实际正文: ${probe.bodyText.slice(0, 120)}`);
  }

  if (parsed.code !== 403 || parsed.success === true) {
    throw new Error(
      `${endpointLabel} 缺少 SA-SAME-TOKEN 必须返回 code=403，实际收到 code=${String(parsed.code)} msg=${String(parsed.msg ?? '')}`,
    );
  }
}

/**
 * 校验经网关转发后的链路追踪头 `X-Trace-Id` 存在性与双向一致性，并核验 `DedupeResponseHeader` 未返回重复 CORS 头。
 *
 * @param headers            HTTP 响应头键值表
 * @param envelopeTraceId    可选 JSON 响应信封中的 `traceId`
 * @param endpointLabel      当前调用端点说明
 * @param requiredCorsOrigin 可选期望网关返回的精确单个 `Access-Control-Allow-Origin` 值
 * @throws {Error} 缺少 `X-Trace-Id`、与信封不一致或存在重复/缺失 CORS 头时抛出
 */
export function assertGatewayTraceHeaderPresent(
  headers: Record<string, string>,
  envelopeTraceId?: string,
  endpointLabel = '网关请求',
  requiredCorsOrigin?: string,
): void {
  const rawTraceHeader = findHeaderIgnoreCase(headers, 'X-Trace-Id');
  const traceTokens = (rawTraceHeader ?? '')
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
  if (traceTokens.length === 0) {
    throw new Error(`${endpointLabel} 响应头缺少 X-Trace-Id`);
  }
  const uniqueTraces = [...new Set(traceTokens)];
  if (uniqueTraces.length > 1) {
    throw new Error(
      `${endpointLabel} 响应头存在不一致的多段 X-Trace-Id (${uniqueTraces.join(', ')})`,
    );
  }
  const headerTraceId = uniqueTraces[0]!;
  if (envelopeTraceId && envelopeTraceId.trim() !== '' && headerTraceId !== envelopeTraceId.trim()) {
    throw new Error(
      `${endpointLabel} 响应头 X-Trace-Id (${headerTraceId}) 与信封 traceId (${envelopeTraceId}) 不一致`,
    );
  }

  const allowOrigin = findHeaderIgnoreCase(headers, 'Access-Control-Allow-Origin')?.trim();
  if (allowOrigin && allowOrigin.includes(',')) {
    throw new Error(`${endpointLabel} 存在重复 CORS 响应头 Access-Control-Allow-Origin: ${allowOrigin}`);
  }
  if (requiredCorsOrigin && allowOrigin !== requiredCorsOrigin) {
    throw new Error(
      `${endpointLabel} 响应头 Access-Control-Allow-Origin (${allowOrigin ?? '缺失'}) 与预期白名单 (${requiredCorsOrigin}) 不一致`,
    );
  }
}

/**
 * 校验在网关关闭普通租户覆盖头（`allow-header: false`）与下游会话锁定下，伪造 `X-Tenant-Id` 不越权。
 *
 * @param effectiveTenantId      后端实际生效并返回的租户 ID
 * @param expectedActualTenantId 当前登录会话真实归属的租户 ID
 * @param spoofAttemptedTenantId 请求尝试伪造的目标租户 ID
 * @throws {Error} 会话租户被伪造头篡改时抛出
 */
export function assertOrdinaryTenantSpoofBlocked(
  effectiveTenantId: string,
  expectedActualTenantId: string,
  spoofAttemptedTenantId: string,
): void {
  if (effectiveTenantId !== expectedActualTenantId || effectiveTenantId === spoofAttemptedTenantId) {
    throw new Error(
      `普通租户伪造头 X-Tenant-Id=${spoofAttemptedTenantId} 越权生效（实际生效=${effectiveTenantId}，预期锁定=${expectedActualTenantId}）`,
    );
  }
}

/**
 * 校验网关态下的身份、动态路由显隐、静态枚举及 `ADR-0007` 列表脱敏与单体业务契约完全等效。
 *
 * @param input 从网关入口采集到的结构化业务契约快照
 * @throws {Error} 任一业务契约维度与单体基线失配时抛出
 */
export function assertGatewayContractParity(input: GatewayContractParityInput): void {
  if (!input.username.trim()) {
    throw new Error('网关态认证摘要缺少 username');
  }
  if (!input.tenantId.trim()) {
    throw new Error('网关态认证摘要缺少 tenantId');
  }
  for (const requiredPath of REQUIRED_CORE_DYNAMIC_ROUTES) {
    if (!input.routePaths.includes(requiredPath)) {
      throw new Error(
        `网关态动态路由缺少核心页面 ${requiredPath}: [${input.routePaths.join(', ')}]`,
      );
    }
  }
  if (!input.tenantEnabled && input.routePaths.includes('/system/tenant')) {
    throw new Error('单租户关闭态经网关不应暴露 /system/tenant 路由');
  }
  if (input.tenantEnabled && input.tenantId === '0' && !input.routePaths.includes('/system/tenant')) {
    throw new Error('多租户开启态平台租户 0 经网关应暴露 /system/tenant 路由');
  }
  for (const expectedVal of input.expectedEnumValues) {
    if (!input.enumValues.includes(expectedVal)) {
      throw new Error(
        `网关态静态枚举缺失预期值 "${expectedVal}"，实际集合: [${input.enumValues.join(', ')}]`,
      );
    }
  }
  if (!input.maskedPhone || input.maskedPhone === input.rawPhone || !input.maskedPhone.includes('*')) {
    throw new Error(`网关态用户列表手机号未执行 ADR-0007 脱敏: ${String(input.maskedPhone)}`);
  }
  if (!input.maskedEmail || input.maskedEmail === input.rawEmail || !input.maskedEmail.includes('*')) {
    throw new Error(`网关态用户列表邮箱未执行 ADR-0007 脱敏: ${String(input.maskedEmail)}`);
  }
}
