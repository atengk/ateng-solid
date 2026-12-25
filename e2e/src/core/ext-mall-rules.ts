/**
 * `ext-mall` 精简示范精品商城核心契约常量与纯函数断言规则（零网络副作用）。
 *
 * @author Ateng
 * @since 2026-12-25
 */

export const EXT_MALL_EXTENSION_ID = 'mall' as const;

/** `ext-mall` 独占 9 张租户隔离物理表（严格对齐 `V1.0.0__ext_mall_init.sql`）。 */
export const EXT_MALL_TABLES = [
  'ext_mall_banner',
  'ext_mall_category',
  'ext_mall_spu',
  'ext_mall_sku',
  'ext_mall_cart_item',
  'ext_mall_address',
  'ext_mall_order',
  'ext_mall_order_item',
  'ext_mall_after_sale',
] as const;

/** `ext-mall` 确定性菜单与按钮权限种子 ID（`67000 ~ 67504`，共 24 个节点）。 */
export const EXT_MALL_MENU_IDS = [
  '67000',
  '67100',
  '67101',
  '67102',
  '67103',
  '67200',
  '67201',
  '67202',
  '67203',
  '67300',
  '67301',
  '67302',
  '67303',
  '67304',
  '67305',
  '67400',
  '67401',
  '67402',
  '67403',
  '67500',
  '67501',
  '67502',
  '67503',
  '67504',
] as const;

export interface MallAdminMenuEntry {
  readonly menuLabel: string;
  readonly routePath: string;
  readonly pageTestId: string;
  readonly tableTestId: string;
  readonly listApiSubstring: string;
}

/** 双轨管理端商城 5 页导航与稳定定位元数据。 */
export const EXT_MALL_ADMIN_MENU_ENTRIES: readonly MallAdminMenuEntry[] = [
  {
    menuLabel: '首页配置',
    routePath: '/ext/mall/banners',
    pageTestId: 'ext-mall-banners-page',
    tableTestId: 'mall-banners-table',
    listApiSubstring: '/admin/ext/mall/banners/page',
  },
  {
    menuLabel: '商品分类',
    routePath: '/ext/mall/categories',
    pageTestId: 'ext-mall-categories-page',
    tableTestId: 'mall-categories-table',
    listApiSubstring: '/admin/ext/mall/categories/tree',
  },
  {
    menuLabel: '商品管理',
    routePath: '/ext/mall/products',
    pageTestId: 'ext-mall-products-page',
    tableTestId: 'mall-products-table',
    listApiSubstring: '/admin/ext/mall/products/page',
  },
  {
    menuLabel: '订单管理',
    routePath: '/ext/mall/orders',
    pageTestId: 'ext-mall-orders-page',
    tableTestId: 'mall-orders-table',
    listApiSubstring: '/admin/ext/mall/orders/page',
  },
  {
    menuLabel: '售后退款',
    routePath: '/ext/mall/after-sales',
    pageTestId: 'ext-mall-after-sales-page',
    tableTestId: 'mall-after-sales-table',
    listApiSubstring: '/admin/ext/mall/after-sales/page',
  },
] as const;

/** `ExtMallResultCode` 全量错误码（`128001 ~ 128034`，共 34 个）。 */
export const EXT_MALL_CODES = {
  EXTENSION_NOT_GRANTED: 128001,
  BANNER_NOT_FOUND: 128002,
  BANNER_TARGET_INVALID: 128003,
  CATEGORY_NOT_FOUND: 128004,
  CATEGORY_LEVEL_EXCEEDED: 128005,
  CATEGORY_NAME_DUPLICATE: 128006,
  CATEGORY_HAS_CHILDREN_OR_PRODUCTS: 128007,
  PRODUCT_NOT_FOUND: 128008,
  PRODUCT_CODE_DUPLICATE: 128009,
  PRODUCT_NOT_ON_SALE: 128010,
  PRODUCT_DELETE_FORBIDDEN: 128011,
  PRODUCT_ON_SALE_INVALID: 128012,
  SKU_NOT_FOUND: 128013,
  SKU_CODE_DUPLICATE: 128014,
  STOCK_INSUFFICIENT: 128015,
  CART_LIMIT_EXCEEDED: 128016,
  CART_ITEM_INVALID: 128017,
  ADDRESS_NOT_FOUND: 128018,
  ADDRESS_LIMIT_EXCEEDED: 128019,
  ITEM_QTY_INVALID: 128020,
  ORDER_NOT_FOUND: 128021,
  ORDER_STATE_NOT_ALLOWED: 128022,
  ORDER_PRICE_CHANGED: 128023,
  ORDER_DUPLICATE_SUBMIT: 128024,
  ORDER_EXPIRED: 128025,
  ORDER_HAS_ACTIVE_AFTER_SALE: 128026,
  PAY_SERVICE_UNAVAILABLE: 128027,
  PAY_OPENID_REQUIRED: 128028,
  MOCK_PAY_DISABLED: 128029,
  AFTER_SALE_NOT_FOUND: 128030,
  AFTER_SALE_DUPLICATE: 128031,
  AFTER_SALE_WINDOW_EXPIRED: 128032,
  AFTER_SALE_STATE_NOT_ALLOWED: 128033,
  AFTER_SALE_EVIDENCE_INVALID: 128034,
} as const;

const HTML_TAG_PATTERN = /<\s*[a-zA-Z/!?][^>]*>/;
const JS_PROTOCOL_PATTERN = /javascript\s*:/i;
const ABSOLUTE_URL_OR_DATA_PATTERN = /^(?:https?:\/\/|data:)/i;
const LOCAL_DATETIME_PATTERN =
  /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,9}))?$/;

/**
 * 断言启动引导配置已开启商城闭环态（`mallEnabled === true` 且 `effectiveTenantId` 命中预期字符串租户）。
 *
 * @param bootConfig       `/app/auth/boot-config` 返回数据
 * @param expectedTenantId 预期有效租户 ID（可选）
 */
export function assertBootConfigMallEnabled(
  bootConfig: {
    effectiveTenantId?: unknown;
    mallEnabled?: unknown;
  },
  expectedTenantId?: string,
): void {
  if (bootConfig.mallEnabled !== true) {
    throw new Error(
      `商城闭环态预期 boot-config.mallEnabled === true，实际为 ${String(bootConfig.mallEnabled)}`,
    );
  }
  if (
    typeof bootConfig.effectiveTenantId !== 'string' ||
    !/^\d+$/.test(bootConfig.effectiveTenantId)
  ) {
    throw new Error(
      `boot-config.effectiveTenantId 预期为十进制字符串，实际为 ${typeof bootConfig.effectiveTenantId}:${String(bootConfig.effectiveTenantId)}`,
    );
  }
  if (expectedTenantId !== undefined && bootConfig.effectiveTenantId !== expectedTenantId) {
    throw new Error(
      `boot-config.effectiveTenantId 预期 "${expectedTenantId}"，实际 "${bootConfig.effectiveTenantId}"`,
    );
  }
}

/**
 * 断言雪花主键/外键在 JSON 中必须序列化为十进制字符串（禁止 JS `number` 丢精度）。
 *
 * @param record 对象载荷
 * @param keys   待核验键名列表
 * @param label  报错上下文标签
 */
export function assertMallSnowflakeStringIds(
  record: Record<string, unknown>,
  keys: readonly string[],
  label = '商城雪花 ID 序列化核验',
): void {
  for (const key of keys) {
    const val = record[key];
    if (val === undefined || val === null) {
      continue;
    }
    if (typeof val !== 'string' || !/^\d+$/.test(val)) {
      throw new Error(
        `${label} 字段 "${key}" 预期为十进制字符串，实际 typeof=${typeof val}, value=${String(val)}`,
      );
    }
  }
}

/**
 * 断言数据库 `receiver_phone` 列以密文形式落库，严禁包含原始明文手机号。
 *
 * @param rawPhone         原始 11 位手机号
 * @param storedCipherText 数据库存储列值
 * @param label            报错上下文标签
 */
export function assertEncryptedReceiverPhone(
  rawPhone: string,
  storedCipherText: string | null | undefined,
  label = '收货手机号密文核验',
): void {
  const cleanRaw = rawPhone.trim();
  const cleanStored = (storedCipherText ?? '').trim();
  if (!cleanRaw) {
    throw new Error(`${label} 原始手机号不能为空`);
  }
  if (!cleanStored) {
    throw new Error(`${label} 数据库存储密文为空`);
  }
  if (cleanStored === cleanRaw || cleanStored.includes(cleanRaw)) {
    throw new Error(`${label} 检测到收货手机号以明文形式落库`);
  }
}

/**
 * 断言商品详情块为纯结构化 `TEXT` / `IMAGE` 数组，严禁包含 HTML 标签或 `javascript:` 协议。
 *
 * @param blocks 详情块数组
 * @param label  报错上下文标签
 */
export function assertStructuredDetailBlocksClean(
  blocks: unknown,
  label = '商品结构化详情块核验',
): void {
  if (!Array.isArray(blocks) || blocks.length === 0) {
    throw new Error(`${label} 预期为非空数组`);
  }
  for (let i = 0; i < blocks.length; i += 1) {
    const block = blocks[i] as Record<string, unknown> | null;
    if (!block || typeof block !== 'object') {
      throw new Error(`${label} 第 ${i} 项不是合法对象`);
    }
    const type = block.type;
    if (type !== 'TEXT' && type !== 'IMAGE') {
      throw new Error(`${label} 第 ${i} 项类型非法，仅允许 TEXT 或 IMAGE，实际为 ${String(type)}`);
    }
    const textFields: Array<readonly [string, unknown]> =
      type === 'TEXT'
        ? [['content', block.content]]
        : [
            ['caption', block.caption],
            ['imageUrl', block.imageUrl],
          ];
    for (const [fieldName, fieldVal] of textFields) {
      if (fieldVal === undefined || fieldVal === null || fieldVal === '') {
        continue;
      }
      if (typeof fieldVal !== 'string') {
        throw new Error(`${label} 第 ${i} 项字段 "${fieldName}" 预期为字符串`);
      }
      if (HTML_TAG_PATTERN.test(fieldVal) || JS_PROTOCOL_PATTERN.test(fieldVal)) {
        throw new Error(`${label} 第 ${i} 项字段 "${fieldName}" 检测到非法 HTML 标签或脚本协议`);
      }
    }
  }
}

/**
 * 断言提交或入库的售后凭证键全部为 `mall-after-sale/` 相对对象键，严禁混入预签名 URL 或路径穿越。
 *
 * @param keys  凭证键数组
 * @param label 报错上下文标签
 */
export function assertRelativeEvidenceKeysOnly(
  keys: unknown,
  label = '售后私有凭证对象键核验',
): void {
  if (!Array.isArray(keys) || keys.length === 0) {
    throw new Error(`${label} 预期为非空对象键数组`);
  }
  for (let i = 0; i < keys.length; i += 1) {
    const raw = keys[i];
    if (typeof raw !== 'string') {
      throw new Error(`${label} 第 ${i} 项不是字符串`);
    }
    const key = raw.trim();
    if (!key) {
      throw new Error(`${label} 第 ${i} 项为空字符串`);
    }
    if (ABSOLUTE_URL_OR_DATA_PATTERN.test(key)) {
      throw new Error(`${label} 第 ${i} 项禁止提交绝对 URL 或 data URI: "${key}"`);
    }
    if (key.startsWith('/') || key.includes('..') || key.includes('\\')) {
      throw new Error(`${label} 第 ${i} 项包含非法路径字符: "${key}"`);
    }
    if (!key.startsWith('mall-after-sale/')) {
      throw new Error(`${label} 第 ${i} 项预期以 "mall-after-sale/" 开头，实际为 "${key}"`);
    }
  }
}

function toCents(amount: string | number, label: string): number {
  const numeric = typeof amount === 'number' ? amount : Number(String(amount).trim());
  if (!Number.isFinite(numeric)) {
    throw new Error(`${label} 金额无法解析: ${String(amount)}`);
  }
  return Math.round(numeric * 100);
}

/**
 * 断言订单明细快照字段（商品名、规格、数量、单价、小计）与下单瞬时值严格一致。
 *
 * @param snapshot 数据库或接口返回的订单明细快照
 * @param expected 预期快照基准值
 * @param label    报错上下文标签
 */
export function assertOrderItemSnapshotImmutable(
  snapshot: {
    spuName: string;
    specLabel: string;
    qty: number;
    unitPrice: string | number;
    subtotal: string | number;
  },
  expected: {
    spuName: string;
    specLabel: string;
    qty: number;
    unitPrice: string | number;
    subtotal: string | number;
  },
  label = '订单明细不可变快照核验',
): void {
  if (snapshot.spuName !== expected.spuName) {
    throw new Error(
      `${label} spuName 不一致：预期 "${expected.spuName}"，实际 "${snapshot.spuName}"`,
    );
  }
  if (snapshot.specLabel !== expected.specLabel) {
    throw new Error(
      `${label} specLabel 不一致：预期 "${expected.specLabel}"，实际 "${snapshot.specLabel}"`,
    );
  }
  if (Number(snapshot.qty) !== Number(expected.qty)) {
    throw new Error(`${label} qty 不一致：预期 ${expected.qty}，实际 ${snapshot.qty}`);
  }
  const actualUnitCents = toCents(snapshot.unitPrice, `${label}.unitPrice`);
  const expectedUnitCents = toCents(expected.unitPrice, `${label}.expected.unitPrice`);
  if (actualUnitCents !== expectedUnitCents) {
    throw new Error(
      `${label} unitPrice 不一致：预期 ${expected.unitPrice}，实际 ${snapshot.unitPrice}`,
    );
  }
  const actualSubCents = toCents(snapshot.subtotal, `${label}.subtotal`);
  const expectedSubCents = toCents(expected.subtotal, `${label}.expected.subtotal`);
  if (actualSubCents !== expectedSubCents) {
    throw new Error(
      `${label} subtotal 不一致：预期 ${expected.subtotal}，实际 ${snapshot.subtotal}`,
    );
  }
}

/**
 * 断言操作前后 SKU 库存差值严格等于预期变化量（`afterStock - beforeStock === expectedDelta`）。
 *
 * @param beforeStock   变更前库存
 * @param afterStock    变更后库存
 * @param expectedDelta 预期库存增减量（扣减传负数、回补传正数、不回补传 `0`）
 * @param label         报错上下文标签
 * @return 实际库存差值
 */
export function computeStockDeltaInvariant(
  beforeStock: number,
  afterStock: number,
  expectedDelta: number,
  label = 'SKU 库存变化不变量核验',
): number {
  const actualDelta = afterStock - beforeStock;
  if (actualDelta !== expectedDelta) {
    throw new Error(
      `${label} 失败：before=${beforeStock}, after=${afterStock}, 实际差值=${actualDelta}, 预期差值=${expectedDelta}`,
    );
  }
  return actualDelta;
}

/**
 * 将后端返回的 `LocalDateTime` 字符串（`YYYY-MM-DD HH:mm:ss` 或 `YYYY-MM-DDTHH:mm:ss`）解析为本地毫秒时间戳。
 *
 * @param dateTimeStr 后端时间字符串
 * @return 毫秒时间戳
 * @throws {Error} 格式不合法时抛出
 */
export function parseLocalDateTimeMillis(dateTimeStr: string): number {
  const trimmed = dateTimeStr.trim();
  const match = LOCAL_DATETIME_PATTERN.exec(trimmed);
  if (!match) {
    throw new Error(`无法解析本地时间字符串（预期 YYYY-MM-DD HH:mm:ss）: "${dateTimeStr}"`);
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6]);
  const fracRaw = match[7] ?? '';
  const ms = fracRaw ? Number(fracRaw.slice(0, 3).padEnd(3, '0')) : 0;

  if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59 || second > 59) {
    throw new Error(`本地时间字段越界: "${dateTimeStr}"`);
  }
  const date = new Date(year, month - 1, day, hour, minute, second, ms);
  if (
    date.getFullYear() !== year ||
    date.getMonth() !== month - 1 ||
    date.getDate() !== day
  ) {
    throw new Error(`本地日期不存在: "${dateTimeStr}"`);
  }
  return date.getTime();
}

export interface ConcurrentOrderAttemptOutcome {
  ok: boolean;
  code: number;
  orderNo?: string;
}

/**
 * 断言并发下单防超卖结果：成功笔数严格等于初始库存，且所有失败项业务码均严格为 `128015`（库存不足）。
 *
 * @param outcomes     并发请求结算结果列表
 * @param initialStock 并发前可用初始库存
 * @return 汇总统计（成功单号列表与失败次数）
 */
export function evaluateConcurrentOversellOutcomes(
  outcomes: readonly ConcurrentOrderAttemptOutcome[],
  initialStock: number,
): { succeededOrderNos: string[]; insufficientCount: number } {
  if (!Number.isInteger(initialStock) || initialStock < 0) {
    throw new Error(`初始库存必须为非负整数，实际为 ${String(initialStock)}`);
  }
  const succeededOrderNos: string[] = [];
  let insufficientCount = 0;
  for (const outcome of outcomes) {
    if (outcome.ok) {
      if (outcome.orderNo) {
        succeededOrderNos.push(outcome.orderNo);
      } else {
        succeededOrderNos.push('');
      }
      continue;
    }
    if (outcome.code !== EXT_MALL_CODES.STOCK_INSUFFICIENT) {
      throw new Error(
        `并发防超卖失败项预期业务码 ${EXT_MALL_CODES.STOCK_INSUFFICIENT}，实际 code=${outcome.code}`,
      );
    }
    insufficientCount += 1;
  }
  if (succeededOrderNos.length !== initialStock) {
    throw new Error(
      `并发防超卖成功数与初始库存不匹配：initialStock=${initialStock}, succeeded=${succeededOrderNos.length}, insufficient=${insufficientCount}`,
    );
  }
  return { succeededOrderNos, insufficientCount };
}
