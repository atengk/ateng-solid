/**
 * 静态枚举、动态字典互斥、系统参数缓存键、审计报文脱敏及限流突发响应的纯领域规则与断言库。
 *
 * @author Ateng
 * @since 2026-12-01
 */

export interface StaticEnumOption {
  code: string | number;
  label: string;
  disabled?: boolean;
  extra?: Record<string, unknown>;
}

export type StaticEnumRegistry = Record<string, StaticEnumOption[]>;

export interface DictDataDbRow extends Record<string, unknown> {
  dict_value: string;
  is_default: number;
}

export interface OperLogDbRow extends Record<string, unknown> {
  user_name: string | null;
  browser: string | null;
  os: string | null;
  request_params: string | null;
  response_result: string | null;
  error_msg: string | null;
  status: number;
}

export interface LoginLogDbRow extends Record<string, unknown> {
  username: string | null;
  browser: string | null;
  os: string | null;
  status: number;
  msg: string | null;
}

export interface OperLogExpectation {
  expectedUsername: string;
  forbiddenPlaintexts?: readonly string[];
  requireExcludedMarker?: boolean;
  expectedStatus?: number;
}

export interface RateLimitSample {
  status: number;
  code: number;
  limit?: string;
  remaining?: string;
  retryAfter?: string;
}

export interface RateLimitBurstSummary {
  allowedCount: number;
  blockedCount: number;
}

/**
 * 平台全量 7 组静态枚举及最小必需键值映射（与 `SysEnumController` / `04-enum-dict-config-audit.md` 对齐）。
 */
export const EXPECTED_STATIC_ENUM_MAP: Record<string, ReadonlyArray<{ code: string | number; label: string }>> = {
  commonStatus: [
    { code: 0, label: '正常' },
    { code: 1, label: '停用' },
  ],
  logStatus: [
    { code: 0, label: '成功' },
    { code: 1, label: '失败' },
  ],
  configType: [
    { code: 'Y', label: '系统内置' },
    { code: 'N', label: '业务自建' },
  ],
  dataScopeType: [
    { code: 1, label: '全部数据权限' },
    { code: 2, label: '自定部门数据权限' },
    { code: 3, label: '本部门数据权限' },
    { code: 4, label: '本部门及以下数据权限' },
    { code: 5, label: '仅本人数据权限' },
  ],
  menuType: [
    { code: 'M', label: '目录' },
    { code: 'C', label: '菜单' },
    { code: 'F', label: '按钮' },
  ],
  visibleStatus: [
    { code: 0, label: '显示' },
    { code: 1, label: '隐藏' },
  ],
  operateType: [
    { code: 0, label: '其他' },
    { code: 1, label: '新增' },
    { code: 2, label: '修改' },
    { code: 3, label: '删除' },
    { code: 4, label: '查询' },
    { code: 5, label: '导出' },
    { code: 6, label: '导入' },
    { code: 7, label: '登录' },
    { code: 8, label: '登出' },
    { code: 9, label: '授权' },
    { code: 10, label: '清空' },
  ],
};

const AUDIT_EXCLUDED_MARKER = '[EXCLUDED]';
const CLIENT_AGENT_MAX_LEN = 64;

/**
 * 校验 `/admin/system/enums` 返回的全量静态枚举字典是否完整包含平台 7 组静态枚举及对应编码标签。
 *
 * @param registry 后端返回的全量枚举字典对象
 * @throws {Error} 缺少任一枚举分组、编码或标签不匹配时抛出异常
 */
export function assertStaticEnumRegistry(registry: StaticEnumRegistry): void {
  for (const [enumName, expectedItems] of Object.entries(EXPECTED_STATIC_ENUM_MAP)) {
    const actualItems = registry[enumName];
    if (!Array.isArray(actualItems) || actualItems.length < expectedItems.length) {
      throw new Error(
        `静态枚举注册表缺少或残缺分组 ${enumName}（实际数量: ${Array.isArray(actualItems) ? actualItems.length : 0}）`,
      );
    }

    for (const expected of expectedItems) {
      const matched = actualItems.find((item) => item.code === expected.code);
      if (!matched || matched.label !== expected.label) {
        throw new Error(
          `静态枚举 ${enumName} 选项不一致: 期望 (${String(expected.code)}=${expected.label})，实际 (${matched ? `${String(matched.code)}=${matched.label}` : '缺失'})`,
        );
      }
    }
  }
}

/**
 * 构造动态字典两级缓存在 `solid:` 键空间下的相对 Redis 键名。
 *
 * @param dictType 字典类型编码
 * @return 相对 Redis 键名 `dict:{dictType}`
 */
export function buildDictRedisKey(dictType: string): string {
  return `dict:${dictType.trim()}`;
}

/**
 * 构造系统参数缓存在 `solid:` 键空间下的相对 Redis 键名。
 *
 * @param tenantId  有效租户 ID
 * @param configKey 参数键名
 * @return 相对 Redis 键名 `config:{tenantId}:{configKey}`
 */
export function buildConfigRedisKey(tenantId: string, configKey: string): string {
  return `config:${tenantId.trim()}:${configKey.trim()}`;
}

/**
 * 断言同一 `dictType` 下严格仅允许存在 1 条 `is_default = 1` 的默认字典项且命中预期键值。
 *
 * @param rows                 数据库查询返回的未删除字典明细行列表
 * @param expectedDefaultValue 期望唯一的默认字典键值
 * @throws {Error} 默认项数量不为 1 或默认键值不符时抛出异常
 */
export function assertExclusiveDefaultDictRows(
  rows: readonly DictDataDbRow[],
  expectedDefaultValue: string,
): void {
  const defaultRows = rows.filter((row) => Number(row.is_default) === 1);
  if (defaultRows.length !== 1) {
    throw new Error(
      `同一字典类型下仅允许 1 条默认项（is_default=1），实际命中 ${defaultRows.length} 条: ${JSON.stringify(rows)}`,
    );
  }
  if (defaultRows[0]?.dict_value !== expectedDefaultValue) {
    throw new Error(
      `字典默认项键值不匹配: 期望 "${expectedDefaultValue}"，实际 "${defaultRows[0]?.dict_value}"`,
    );
  }
}

function assertValidClientAgent(browser: string | null, os: string | null, contextLabel: string): void {
  const cleanBrowser = (browser ?? '').trim();
  const cleanOs = (os ?? '').trim();
  if (!cleanBrowser || cleanBrowser.toLowerCase() === 'unknown' || cleanBrowser.length > CLIENT_AGENT_MAX_LEN) {
    throw new Error(`${contextLabel} browser 客户端信息异常: "${browser}"`);
  }
  if (!cleanOs || cleanOs.toLowerCase() === 'unknown' || cleanOs.length > CLIENT_AGENT_MAX_LEN) {
    throw new Error(`${contextLabel} os 操作系统信息异常: "${os}"`);
  }
}

/**
 * 核验 `sys_oper_log` 异步落库记录满足真实操作人补全、客户端 UA 解析及敏感参数 `[EXCLUDED]` 脱敏约束。
 *
 * @param row         数据库操作审计行
 * @param expectation 操作人、状态及禁止泄露的明文敏感串配置
 * @throws {Error} 审计字段缺失、浏览器/系统为空或泄露明文敏感串时抛出异常
 */
export function assertOperLogRowValid(
  row: OperLogDbRow,
  expectation: OperLogExpectation,
): void {
  if ((row.user_name ?? '').trim() !== expectation.expectedUsername) {
    throw new Error(
      `操作审计真实操作人未正确补全: 期望 "${expectation.expectedUsername}"，实际 "${row.user_name}"`,
    );
  }
  if (expectation.expectedStatus !== undefined && Number(row.status) !== expectation.expectedStatus) {
    throw new Error(
      `操作审计状态不匹配: 期望 ${expectation.expectedStatus}，实际 ${row.status}`,
    );
  }
  assertValidClientAgent(row.browser, row.os, '操作审计');

  const combinedPayload = [row.request_params, row.response_result, row.error_msg]
    .filter((item): item is string => Boolean(item))
    .join('\n');

  for (const secret of expectation.forbiddenPlaintexts ?? []) {
    if (secret && combinedPayload.includes(secret)) {
      throw new Error(`操作审计报文违规泄露明文敏感值 "${secret}"`);
    }
  }
  if (expectation.requireExcludedMarker && !(row.request_params ?? '').includes(AUDIT_EXCLUDED_MARKER)) {
    throw new Error(
      `操作审计请求参数缺少敏感脱敏占位符 "${AUDIT_EXCLUDED_MARKER}": ${row.request_params}`,
    );
  }
}

/**
 * 核验 `sys_login_log` 异步落库记录包含真实登录账号、合法状态及浏览器/系统信息。
 *
 * @param row              数据库登录审计行
 * @param expectedUsername 期望登录用户名
 * @param expectedStatus   期望登录状态（`0` 成功 / `1` 失败）
 * @throws {Error} 用户名、状态或客户端 UA 解析不合法时抛出异常
 */
export function assertLoginLogRowValid(
  row: LoginLogDbRow,
  expectedUsername: string,
  expectedStatus: 0 | 1,
): void {
  if ((row.username ?? '').trim() !== expectedUsername) {
    throw new Error(
      `登录审计用户名不匹配: 期望 "${expectedUsername}"，实际 "${row.username}"`,
    );
  }
  if (Number(row.status) !== expectedStatus) {
    throw new Error(`登录审计状态不匹配: 期望 ${expectedStatus}，实际 ${row.status}`);
  }
  assertValidClientAgent(row.browser, row.os, '登录审计');
}

/**
 * 汇总并断言 `@RateLimiter` 并发突发调用结果：必须真实触发 `429` 限流且响应头配额一致。
 *
 * @param samples       突发请求样本数组
 * @param expectedLimit `@RateLimiter` 注解配置的窗口限额阈值
 * @return 放行次数与限流拦截次数统计
 * @throws {Error} 未触发 `429` 或限流响应头与契约不符时抛出异常
 */
export function summarizeRateLimitBurst(
  samples: readonly RateLimitSample[],
  expectedLimit: number,
): RateLimitBurstSummary {
  let allowedCount = 0;
  let blockedCount = 0;

  for (const sample of samples) {
    if (sample.code === 429) {
      if (sample.status !== 200 && sample.status !== 429) {
        throw new Error(`429 限流拦截 HTTP 状态码异常: ${sample.status}`);
      }
      if (sample.limit !== String(expectedLimit)) {
        throw new Error(
          `429 响应头 X-RateLimit-Limit 异常: 期望 "${expectedLimit}"，实际 "${sample.limit}"`,
        );
      }
      if (sample.remaining !== '0') {
        throw new Error(
          `429 响应头 X-RateLimit-Remaining 应为 "0"，实际 "${sample.remaining}"`,
        );
      }
      const retrySeconds = Number(sample.retryAfter);
      if (!Number.isFinite(retrySeconds) || retrySeconds <= 0) {
        throw new Error(`429 响应头 Retry-After 非法: "${sample.retryAfter}"`);
      }
      blockedCount += 1;
    } else if (sample.status === 200 && sample.code === 200) {
      if (sample.limit !== undefined && sample.limit !== String(expectedLimit)) {
        throw new Error(
          `200 放行响应头 X-RateLimit-Limit 异常: 期望 "${expectedLimit}"，实际 "${sample.limit}"`,
        );
      }
      if (sample.remaining !== undefined) {
        const rem = Number(sample.remaining);
        if (!Number.isInteger(rem) || rem < 0 || rem >= expectedLimit) {
          throw new Error(`200 放行响应头 X-RateLimit-Remaining 非法: "${sample.remaining}"`);
        }
      }
      allowedCount += 1;
    } else {
      throw new Error(
        `限流突发压测收到非预期响应: HTTP ${sample.status}, code=${sample.code}`,
      );
    }
  }

  if (blockedCount === 0) {
    throw new Error(`并发压测未触发 429 限流（共发送 ${samples.length} 次，阈值 ${expectedLimit}）`);
  }

  return { allowedCount, blockedCount };
}

/**
 * 限流 Redis 键清理模式安全守卫：仅允许清理明确包含 `rate_limit:` 命名空间的键，严禁误删其他缓存或会话数据。
 *
 * @param pattern 待清理的 Redis 匹配模式
 * @throws {Error} 模式未受限于 `rate_limit:` 命名空间或包含空白时抛出异常
 */
export function assertSafeRateLimitKeyPattern(pattern: string): void {
  const trimmed = pattern.trim();
  if (!trimmed || /\s/.test(trimmed) || !trimmed.includes('rate_limit:')) {
    throw new Error(
      `拒绝清理非限流命名空间的 Redis 模式 "${pattern}"（必须显式包含 "rate_limit:"）`,
    );
  }
}
