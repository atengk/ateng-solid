import { buildXlsxBuffer } from './xlsx-codec';

/**
 * `ext-i18n` 企业动态多语言国际化治理离线领域规则、二进制夹具与纯断言库（无浏览器与网络副作用）。
 *
 * @author Ateng
 * @since 2026-12-17
 */

export const EXT_I18N_EXTENSION_ID = 'i18n';

/** `ext-i18n` 独占 2 张无软删物理表（Flyway `ext_i18n` 顺位 `240`） */
export const EXT_I18N_TABLES = [
  'ext_i18n_language',
  'ext_i18n_message',
] as const;

/** `sys_menu` 确定性种子 ID 集合（`64000 ~ 64009`） */
export const EXT_I18N_MENU_IDS = [
  '64000',
  '64001',
  '64002',
  '64003',
  '64004',
  '64005',
  '64006',
  '64007',
  '64008',
  '64009',
] as const;

/** 仅平台默认租户可持有的语种管理权按钮（`platform_only = 1`） */
export const EXT_I18N_PLATFORM_ONLY_MENU_IDS = ['64002'] as const;

/** Day-1 确定性语种种子主键 */
export const EXT_I18N_SEED_LANGUAGE_IDS = {
  ZH_CN: '64101',
  EN_US: '64102',
} as const;

/** 固定 5 类词条命名空间分类 */
export const EXT_I18N_CATEGORIES = ['UI', 'ERROR', 'MENU', 'DICT', 'ENUM'] as const;
export type I18nCategoryType = (typeof EXT_I18N_CATEGORIES)[number];

/** `ateng-boot-i18n` 空桶穿透哨兵字符串（只读消费壳严禁将该哨兵写入共享 Redis L2） */
export const EXT_I18N_EMPTY_SENTINEL = '__ATENG_I18N_EMPTY__';

/** 公开端点强防串租户缓存头与 `Vary` 必选键 */
export const EXT_I18N_EXPECTED_CACHE_CONTROL = 'private, no-cache';
export const EXT_I18N_EXPECTED_VARY_TOKENS = [
  'accept-language',
  'x-locale',
  'satoken-admin',
  'x-tenant-id',
] as const;

/** 7 列双向 `.xlsx` 导入导出标准中文表头（对齐 `I18nMessageExcelRow`） */
export const EXT_I18N_EXCEL_HEADERS = [
  '语种编码',
  '分类',
  '词条键名',
  '基准原文',
  '译文内容',
  '状态',
  '备注',
] as const;

/**
 * `ExtI18nResultCode`（`125001 ~ 125016`）完整 16 项错误码映射。
 */
export const EXT_I18N_CODES = {
  LANGUAGE_NOT_FOUND: 125001,
  INVALID_LOCALE_CODE: 125002,
  LANGUAGE_ALREADY_EXISTS: 125003,
  DEFAULT_LANGUAGE_PROTECTED: 125004,
  DISABLED_LANGUAGE_CANNOT_BE_DEFAULT: 125005,
  LANGUAGE_IN_USE: 125006,
  PLATFORM_LANGUAGE_ONLY: 125007,
  MESSAGE_NOT_FOUND: 125008,
  INVALID_MESSAGE_KEY: 125009,
  CATEGORY_PREFIX_MISMATCH: 125010,
  MESSAGE_ALREADY_EXISTS: 125011,
  PLATFORM_MESSAGE_PROTECTED: 125012,
  LANGUAGE_DISABLED: 125013,
  IMPORT_LIMIT_EXCEEDED: 125014,
  INVALID_IMPORT_PAYLOAD: 125015,
  LAST_ENABLED_LANGUAGE_PROTECTED: 125016,
} as const;

export interface I18nExcelRowFixture {
  localeCode: string;
  category: string;
  messageKey: string;
  baselineValue?: string;
  messageValue: string;
  statusLabel?: string;
  remark?: string;
}

export interface ProdFailFastEvaluationInput {
  enabled: boolean;
  profile: string;
  cloudDistributed: boolean;
  bootI18nEnabled: boolean;
  hasStringRedisTemplate: boolean;
  redisL2Enabled: boolean;
  clusterBroadcastEnabled: boolean;
}

export interface ProdFailFastEvaluationResult {
  outcome: 'allow' | 'warn-degrade' | 'fail-fast';
  missingItems: string[];
}

const INTERNAL_KEY_PREFIXES = ['error.', 'menu.', 'dict.', 'enum.'] as const;
const PROTOTYPE_POLLUTION_SEGMENTS = new Set(['__proto__', 'constructor', 'prototype']);
const STRONG_ETAG_PATTERN = /^"v1-[0-9a-f]{24}"$/i;

/**
 * 断言公开语言包仅下发 `UI` 命名空间启用词条，严禁混入 `ERROR`/`MENU`/`DICT`/`ENUM` 内部词条。
 *
 * @param messages 公开端点返回的扁平词条映射
 * @param label    断言上下文描述
 */
export function assertPublicBundleUiOnly(
  messages: Readonly<Record<string, string>>,
  label: string,
): void {
  for (const key of Object.keys(messages)) {
    const lower = key.trim().toLowerCase();
    for (const prefix of INTERNAL_KEY_PREFIXES) {
      if (lower.startsWith(prefix)) {
        throw new Error(`${label} 检测到非 UI 内部词条泄露至公开语言包: "${key}"`);
      }
    }
  }
}

/**
 * 断言公开多语言端点响应头严格满足私有防代理串联策略（`Cache-Control`、`Vary`、`X-I18n-Locale` 与可选强 `ETag`）。
 *
 * @param headers        HTTP 响应头小写键值映射
 * @param expectedLocale 预期协商命中语种标签
 * @param label          断言上下文描述
 * @param options        是否强制校性强 `ETag`（`/bundle` 为 `true`）
 */
export function assertPublicI18nCacheHeaders(
  headers: Readonly<Record<string, string>>,
  expectedLocale: string,
  label: string,
  options: { requireEtag?: boolean } = {},
): void {
  const normalized: Record<string, string> = {};
  for (const [k, v] of Object.entries(headers)) {
    normalized[k.toLowerCase()] = v;
  }

  const cacheControl = (normalized['cache-control'] ?? '').toLowerCase();
  if (!cacheControl.includes('private') || !cacheControl.includes('no-cache')) {
    throw new Error(
      `${label} Cache-Control 必须包含 private 与 no-cache，实际="${normalized['cache-control'] ?? ''}"`,
    );
  }

  const varyTokens = (normalized.vary ?? '')
    .split(',')
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);
  for (const requiredToken of EXT_I18N_EXPECTED_VARY_TOKENS) {
    if (!varyTokens.includes(requiredToken)) {
      throw new Error(`${label} Vary 响应头缺少 "${requiredToken}"，实际="${normalized.vary ?? ''}"`);
    }
  }

  const resolvedHeader = normalized['x-i18n-locale'] ?? '';
  if (resolvedHeader !== expectedLocale) {
    throw new Error(`${label} X-I18n-Locale 预期 "${expectedLocale}"，实际 "${resolvedHeader}"`);
  }

  if (options.requireEtag) {
    const etag = (normalized.etag ?? '').trim();
    if (!STRONG_ETAG_PATTERN.test(etag)) {
      throw new Error(`${label} 预期强 ETag ("v1-<24hex>")，实际="${etag}"`);
    }
  }
}

/**
 * 断言共享 Redis `i18n:*` 缓存槽位中严禁包含只读消费壳误写入的 `__ATENG_I18N_EMPTY__` 空哨兵。
 *
 * @param entries 扫描得到的 Redis 键或字段值列表
 * @param label   断言上下文描述
 */
export function assertNoI18nEmptySentinel(
  entries: ReadonlyArray<{ key: string; value: string }>,
  label: string,
): void {
  for (const entry of entries) {
    if (entry.value.includes(EXT_I18N_EMPTY_SENTINEL)) {
      throw new Error(
        `${label} 检测到 Redis 键 "${entry.key}" 存在空哨兵污染 (${EXT_I18N_EMPTY_SENTINEL})`,
      );
    }
  }
}

/**
 * 断言词条键名任一分段不包含 JS 原型污染危险标识（`__proto__`/`constructor`/`prototype`）。
 *
 * @param messageKey 词条键名
 * @param label      断言上下文描述
 */
export function assertNoPrototypePollutionKey(messageKey: string, label: string): void {
  const segments = messageKey.trim().split('.');
  for (const segment of segments) {
    if (PROTOTYPE_POLLUTION_SEGMENTS.has(segment.trim().toLowerCase())) {
      throw new Error(`${label} 检测到原型污染危险分段 "${segment}" in "${messageKey}"`);
    }
  }
}

/**
 * 构造超过允许嵌套深度（默认 11 层 > 上限 10）的 UTF-8 JSON 字符串，用于触发 `125014` 拦截。
 *
 * @param depth     嵌套层级深度（含根节点，默认 `11`）
 * @param leafKey   最深层叶子键名
 * @param leafValue 最深层叶子文本值
 * @return 格式化 JSON 文本
 */
export function buildOverDepthJsonString(
  depth = 11,
  leafKey = 'leaf',
  leafValue = 'Too Deep',
): string {
  const safeDepth = Math.max(2, Math.floor(depth));
  let current = JSON.stringify({ [leafKey]: leafValue });
  for (let level = safeDepth - 1; level >= 1; level -= 1) {
    current = `{"lvl${level}":${current}}`;
  }
  return current;
}

/**
 * 构造包含原型污染键（`__proto__`）、非字符串数字标量与合法键的混合 JSON 载荷，验证原子 0 入库。
 *
 * @param validKey 可在合法场景落库的对比词条键（本混合载荷校验失败时该键绝不可写入 DB）
 * @return 原始 JSON 字符串
 */
export function buildPrototypePollutionAndNonStringJsonString(validKey: string): string {
  return [
    '{',
    '  "__proto__": { "polluted": "hacked" },',
    '  "ui": {',
    '    "badNumber": 12345,',
    `    "goodProbe": ${JSON.stringify(validKey)}`,
    '  }',
    '}',
  ].join('\n');
}

/**
 * 基于 `xlsx-codec` 零依赖构建符合后端 `I18nMessageExcelRow` 7 列契约的 `.xlsx` 工作簿 Buffer。
 *
 * @param rows 词条数据行数组
 * @return `.xlsx` 二进制缓冲区
 */
export function buildI18nExcelFixtureBuffer(rows: readonly I18nExcelRowFixture[]): Buffer {
  const matrix = rows.map((row) => [
    row.localeCode,
    row.category,
    row.messageKey,
    row.baselineValue ?? '',
    row.messageValue,
    row.statusLabel ?? '正常',
    row.remark ?? '',
  ]);
  return buildXlsxBuffer(EXT_I18N_EXCEL_HEADERS, matrix, '多语言词条');
}

/**
 * 镜像 `ExtI18nProdFailFastGuard` 的生产基线守卫裁决逻辑（纯函数可离线穷举覆盖）。
 *
 * @param input 开关、Profile、部署形态与缓存广播就绪状态快照
 * @return 守卫裁决结果（放行 / 单体 WARN 降级 / Cloud Fail-Fast 阻断）与缺失项清单
 */
export function evaluateProdFailFastDecision(
  input: ProdFailFastEvaluationInput,
): ProdFailFastEvaluationResult {
  const normalizedProfile = input.profile.trim().toLowerCase();
  const isProd =
    normalizedProfile === 'prod' ||
    normalizedProfile === 'production' ||
    normalizedProfile.startsWith('prod-') ||
    normalizedProfile.startsWith('prod_');

  if (!input.enabled || !isProd) {
    return { outcome: 'allow', missingItems: [] };
  }

  const missingItems: string[] = [];
  if (!input.bootI18nEnabled) {
    missingItems.push('ateng.boot.i18n.enabled=false');
  }
  if (!input.hasStringRedisTemplate) {
    missingItems.push('StringRedisTemplate Bean 缺失');
  }
  if (!input.redisL2Enabled) {
    missingItems.push('ateng.boot.i18n.cache.redis-enabled=false');
  }
  if (!input.clusterBroadcastEnabled) {
    missingItems.push('ateng.boot.i18n.cluster.enabled=false');
  }

  if (missingItems.length === 0) {
    return { outcome: 'allow', missingItems: [] };
  }
  return {
    outcome: input.cloudDistributed ? 'fail-fast' : 'warn-degrade',
    missingItems,
  };
}
