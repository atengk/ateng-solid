import { describe, expect, it } from 'vitest';
import {
  EXT_MALL_ADMIN_MENU_ENTRIES,
  EXT_MALL_CODES,
  EXT_MALL_EXTENSION_ID,
  EXT_MALL_MENU_IDS,
  EXT_MALL_TABLES,
  assertBootConfigMallEnabled,
  assertEncryptedReceiverPhone,
  assertMallSnowflakeStringIds,
  assertOrderItemSnapshotImmutable,
  assertRelativeEvidenceKeysOnly,
  assertStructuredDetailBlocksClean,
  computeStockDeltaInvariant,
  evaluateConcurrentOversellOutcomes,
  parseLocalDateTimeMillis,
} from '../../src/core/ext-mall-rules';

/**
 * `ext-mall` 纯规则与契约常量离线单元测试（零网络、零数据库副作用）。
 *
 * @author Ateng
 * @since 2026-12-25
 */

describe('ext-mall 契约常量完整性', () => {
  it('锁定扩展标识、9 张物理表、24 个菜单权限节点、5 个管理路由及 34 个业务错误码', () => {
    expect(EXT_MALL_EXTENSION_ID).toBe('mall');
    expect(EXT_MALL_TABLES).toEqual([
      'ext_mall_banner',
      'ext_mall_category',
      'ext_mall_spu',
      'ext_mall_sku',
      'ext_mall_cart_item',
      'ext_mall_address',
      'ext_mall_order',
      'ext_mall_order_item',
      'ext_mall_after_sale',
    ]);
    expect(EXT_MALL_MENU_IDS).toHaveLength(24);
    expect(EXT_MALL_MENU_IDS[0]).toBe('67000');
    expect(EXT_MALL_MENU_IDS[EXT_MALL_MENU_IDS.length - 1]).toBe('67504');
    expect(EXT_MALL_ADMIN_MENU_ENTRIES.map((e) => e.routePath)).toEqual([
      '/ext/mall/banners',
      '/ext/mall/categories',
      '/ext/mall/products',
      '/ext/mall/orders',
      '/ext/mall/after-sales',
    ]);
    expect(EXT_MALL_CODES.EXTENSION_NOT_GRANTED).toBe(128001);
    expect(EXT_MALL_CODES.STOCK_INSUFFICIENT).toBe(128015);
    expect(EXT_MALL_CODES.ORDER_PRICE_CHANGED).toBe(128023);
    expect(EXT_MALL_CODES.ORDER_DUPLICATE_SUBMIT).toBe(128024);
    expect(EXT_MALL_CODES.ORDER_EXPIRED).toBe(128025);
    expect(EXT_MALL_CODES.ORDER_HAS_ACTIVE_AFTER_SALE).toBe(128026);
    expect(EXT_MALL_CODES.AFTER_SALE_EVIDENCE_INVALID).toBe(128034);
    expect(Object.keys(EXT_MALL_CODES)).toHaveLength(34);
  });
});

describe('引导配置、雪花 ID 与密文断言', () => {
  it('校验商城闭环态 boot-config 载荷', () => {
    expect(() =>
      assertBootConfigMallEnabled({ effectiveTenantId: '2001', mallEnabled: true }, '2001'),
    ).not.toThrow();
    expect(() =>
      assertBootConfigMallEnabled({ effectiveTenantId: '2001', mallEnabled: false }),
    ).toThrow(/mallEnabled === true/);
    expect(() =>
      assertBootConfigMallEnabled({ effectiveTenantId: 2001, mallEnabled: true }),
    ).toThrow(/十进制字符串/);
    expect(() =>
      assertBootConfigMallEnabled({ effectiveTenantId: '9999', mallEnabled: true }, '2001'),
    ).toThrow(/预期 "2001"/);
  });

  it('校验雪花 ID 字符串与收货手机号密文落库', () => {
    expect(() =>
      assertMallSnowflakeStringIds(
        { id: '189000000000000010', spuId: '189000000000000001', optionalId: null },
        ['id', 'spuId', 'optionalId'],
      ),
    ).not.toThrow();
    expect(() => assertMallSnowflakeStringIds({ id: 12345 }, ['id'])).toThrow(/十进制字符串/);

    expect(() =>
      assertEncryptedReceiverPhone('13912345678', 'ENC_v1_8fa9b2c1d0e4'),
    ).not.toThrow();
    expect(() => assertEncryptedReceiverPhone('13912345678', '')).toThrow(/为空/);
    expect(() => assertEncryptedReceiverPhone('13912345678', '13912345678')).toThrow(/明文/);
    expect(() => assertEncryptedReceiverPhone('13912345678', 'prefix_13912345678_suffix')).toThrow(
      /明文/,
    );
  });
});

describe('结构化详情块与私有凭证相对对象键', () => {
  it('放行纯 TEXT/IMAGE 详情块并拦截 HTML 标签与 javascript: 协议', () => {
    expect(() =>
      assertStructuredDetailBlocksClean([
        { type: 'TEXT', content: '纯文本工艺说明，不含富文本。' },
        { type: 'IMAGE', imageUrl: 'mall/100/product/demo.png', caption: '细节实拍图' },
      ]),
    ).not.toThrow();
    expect(() => assertStructuredDetailBlocksClean([])).toThrow(/非空数组/);
    expect(() =>
      assertStructuredDetailBlocksClean([{ type: 'HTML', content: 'plain' }]),
    ).toThrow(/仅允许 TEXT 或 IMAGE/);
    expect(() =>
      assertStructuredDetailBlocksClean([{ type: 'TEXT', content: '<script>alert(1)</script>' }]),
    ).toThrow(/非法 HTML/);
    expect(() =>
      assertStructuredDetailBlocksClean([{ type: 'TEXT', content: 'javascript:alert(1)' }]),
    ).toThrow(/脚本协议/);
  });

  it('严格要求凭证键为 mall-after-sale/ 相对对象键', () => {
    expect(() =>
      assertRelativeEvidenceKeysOnly(['mall-after-sale/100/200/evidence-1.png']),
    ).not.toThrow();
    expect(() => assertRelativeEvidenceKeysOnly([])).toThrow(/非空/);
    expect(() =>
      assertRelativeEvidenceKeysOnly(['https://example.com/mall-after-sale/a.png?sig=1']),
    ).toThrow(/绝对 URL/);
    expect(() => assertRelativeEvidenceKeysOnly(['data:image/png;base64,abc'])).toThrow(/绝对 URL/);
    expect(() => assertRelativeEvidenceKeysOnly(['/mall-after-sale/1/2/a.png'])).toThrow(/非法路径/);
    expect(() => assertRelativeEvidenceKeysOnly(['mall-after-sale/../secret.png'])).toThrow(
      /非法路径/,
    );
    expect(() => assertRelativeEvidenceKeysOnly(['other-bucket/a.png'])).toThrow(
      /mall-after-sale\//,
    );
  });
});

describe('订单快照、库存差值、时间解析与并发防超卖评估', () => {
  it('校验订单明细快照不可变性（兼容两位小数字符串与数值）', () => {
    expect(() =>
      assertOrderItemSnapshotImmutable(
        { spuName: '精品咖啡杯', specLabel: '默认规格', qty: 2, unitPrice: '88.00', subtotal: 176 },
        { spuName: '精品咖啡杯', specLabel: '默认规格', qty: 2, unitPrice: 88, subtotal: '176.00' },
      ),
    ).not.toThrow();
    expect(() =>
      assertOrderItemSnapshotImmutable(
        { spuName: '已改名', specLabel: '默认规格', qty: 2, unitPrice: '88.00', subtotal: '176.00' },
        { spuName: '精品咖啡杯', specLabel: '默认规格', qty: 2, unitPrice: '88.00', subtotal: '176.00' },
      ),
    ).toThrow(/spuName/);
    expect(() =>
      assertOrderItemSnapshotImmutable(
        { spuName: '精品咖啡杯', specLabel: '默认规格', qty: 2, unitPrice: '99.00', subtotal: '198.00' },
        { spuName: '精品咖啡杯', specLabel: '默认规格', qty: 2, unitPrice: '88.00', subtotal: '176.00' },
      ),
    ).toThrow(/unitPrice/);
  });

  it('校验库存增减不变量与并发防超卖结果', () => {
    expect(computeStockDeltaInvariant(30, 28, -2)).toBe(-2);
    expect(computeStockDeltaInvariant(28, 30, 2)).toBe(2);
    expect(computeStockDeltaInvariant(28, 28, 0)).toBe(0);
    expect(() => computeStockDeltaInvariant(28, 30, 0)).toThrow(/预期差值=0/);

    expect(
      evaluateConcurrentOversellOutcomes(
        [
          { ok: true, code: 200, orderNo: 'MO1' },
          { ok: true, code: 200, orderNo: 'MO2' },
          { ok: false, code: EXT_MALL_CODES.STOCK_INSUFFICIENT },
          { ok: false, code: EXT_MALL_CODES.STOCK_INSUFFICIENT },
        ],
        2,
      ),
    ).toEqual({ succeededOrderNos: ['MO1', 'MO2'], insufficientCount: 2 });

    expect(() =>
      evaluateConcurrentOversellOutcomes(
        [
          { ok: true, code: 200, orderNo: 'MO1' },
          { ok: true, code: 200, orderNo: 'MO2' },
          { ok: true, code: 200, orderNo: 'MO3' },
        ],
        2,
      ),
    ).toThrow(/不匹配/);

    expect(() =>
      evaluateConcurrentOversellOutcomes(
        [
          { ok: true, code: 200, orderNo: 'MO1' },
          { ok: false, code: EXT_MALL_CODES.ORDER_DUPLICATE_SUBMIT },
        ],
        1,
      ),
    ).toThrow(/128015/);
  });

  it('解析 LocalDateTime 字符串并拦截非法格式或不存在日期', () => {
    const t1 = parseLocalDateTimeMillis('2026-12-25 12:30:45');
    const t2 = parseLocalDateTimeMillis('2026-12-25T12:30:45.250');
    expect(t2 - t1).toBe(250);
    expect(() => parseLocalDateTimeMillis('invalid-date')).toThrow(/无法解析/);
    expect(() => parseLocalDateTimeMillis('2026-02-30 12:00:00')).toThrow(/不存在/);
    expect(() => parseLocalDateTimeMillis('2026-13-01 12:00:00')).toThrow(/越界/);
  });
});
