import { describe, expect, it } from 'vitest';
import {
  EXT_PORTAL_ADMIN_ROUTES,
  EXT_PORTAL_CODES,
  EXT_PORTAL_EXTENSION_ID,
  EXT_PORTAL_EXT_OFF_CHECK_ROUTES,
  EXT_PORTAL_MENU_IDS,
  EXT_PORTAL_TABLES,
  assertPortalExtOffRejected,
  assertPortalGatewayAnonymousUnauthorized,
  assertPortalLeadCaptchaRedisKeyScoped,
  assertPortalLeadExportWorkbookMasked,
  assertPortalLeadListMasked,
  assertPortalSnowflakeStringIds,
  assertPortalSsrMetaAndSeo,
  buildMaliciousSvgBytes,
  buildPortalLeadCaptchaScene,
  buildValidPdfBytes,
  buildValidPngBytes,
  extractJsonLdPayloads,
  extractLinkTagHrefs,
  formatServerLocalDateTime,
  unwrapRedisCaptchaCode,
} from '../../src/core/ext-portal-rules';
import { buildPortalPageUrl } from '../../src/fixtures/test-fixtures';
import { buildXlsxBuffer, parseXlsxBuffer } from '../../src/core/xlsx-codec';

/**
 * `ext-portal` 企业官网与多租户 CMS 门户纯领域规则单元测试：
 * 覆盖 12 表/37 菜单/6 路由/24 错误码常数校验、`ext=off` 端点拒止、场景隔离验证码键值解析、
 * 雪花字符串 ID 守卫、留资列表与 Excel 导出脱敏检测以及合法 PNG/PDF/裸 SVG 载荷构造与时间格式化。
 *
 * @author Ateng
 * @since 2027-01-01
 */
describe('ext-portal domain rules and guards', () => {
  it('declares exact 12 tables, 37 deterministic menu IDs, 6 admin routes, and 24 error codes', () => {
    expect(EXT_PORTAL_EXTENSION_ID).toBe('portal');
    expect(EXT_PORTAL_TABLES).toHaveLength(12);
    expect(new Set(EXT_PORTAL_TABLES).size).toBe(12);

    expect(EXT_PORTAL_MENU_IDS).toHaveLength(37);
    expect(new Set(EXT_PORTAL_MENU_IDS).size).toBe(37);
    expect(EXT_PORTAL_MENU_IDS[0]).toBe('70000');
    expect(EXT_PORTAL_MENU_IDS[EXT_PORTAL_MENU_IDS.length - 1]).toBe('70605');

    expect(EXT_PORTAL_ADMIN_ROUTES).toEqual([
      '/ext/portal/site',
      '/ext/portal/blocks',
      '/ext/portal/entries',
      '/ext/portal/docs',
      '/ext/portal/downloads',
      '/ext/portal/leads',
    ]);
    expect(EXT_PORTAL_EXT_OFF_CHECK_ROUTES).toEqual(['/ext/portal/site', '/ext/portal/entries']);

    const codeValues = Object.values(EXT_PORTAL_CODES);
    expect(codeValues).toHaveLength(24);
    expect(new Set(codeValues).size).toBe(24);
    expect(Math.min(...codeValues)).toBe(131001);
    expect(Math.max(...codeValues)).toBe(131024);
  });

  it('enforces ext=off public, admin, and cloud gateway anonymous rejection contracts', () => {
    expect(() =>
      assertPortalExtOffRejected({ status: 404, code: 404 }, true, 'public bootstrap'),
    ).not.toThrow();
    expect(() =>
      assertPortalExtOffRejected({ status: 401, code: 401 }, true, 'public anon reject'),
    ).not.toThrow();
    expect(() =>
      assertPortalExtOffRejected({ status: 200, code: 200 }, true, 'public leak'),
    ).toThrow(/不应返回成功/);
    expect(() =>
      assertPortalExtOffRejected({ status: 204 }, true, 'public empty 204'),
    ).toThrow(/应被拒止/);

    expect(() =>
      assertPortalExtOffRejected({ status: 404, code: 404 }, false, 'admin ext-off'),
    ).not.toThrow();
    expect(() =>
      assertPortalExtOffRejected({ status: 401, code: 401 }, false, 'admin must be 404'),
    ).toThrow(/404/);

    expect(() =>
      assertPortalGatewayAnonymousUnauthorized({ status: 401 }, 'gw anon admin'),
    ).not.toThrow();
    expect(() =>
      assertPortalGatewayAnonymousUnauthorized({ status: 200, code: 401 }, 'gw envelope 401'),
    ).not.toThrow();
    expect(() =>
      assertPortalGatewayAnonymousUnauthorized({ status: 404 }, 'gw non-401'),
    ).toThrow(/401/);
  });

  it('validates tenant-scoped lead captcha Redis keys and unwraps stored codes cleanly', () => {
    expect(buildPortalLeadCaptchaScene('188001')).toBe('pl_188001');
    expect(() => buildPortalLeadCaptchaScene('bad_tenant')).toThrow(/无效的门户租户主键/);

    expect(() =>
      assertPortalLeadCaptchaRedisKeyScoped(
        'solid:captcha:s:pl_188001:cap-key-01',
        '188001',
        'cap-key-01',
      ),
    ).not.toThrow();
    expect(() =>
      assertPortalLeadCaptchaRedisKeyScoped(
        'solid:captcha:s:pl_999999:cap-key-01',
        '188001',
        'cap-key-01',
      ),
    ).toThrow(/场景隔离规范/);

    expect(unwrapRedisCaptchaCode('AB12')).toBe('AB12');
    expect(unwrapRedisCaptchaCode('"CD34"')).toBe('CD34');
    expect(unwrapRedisCaptchaCode(" 'EF56' ")).toBe('EF56');
    expect(() => unwrapRedisCaptchaCode(null)).toThrow(/未读取到/);
    expect(() => unwrapRedisCaptchaCode('""')).toThrow(/内容为空/);
  });

  it('verifies snowflake string IDs, masked lead list items, and masked Excel export workbooks', () => {
    expect(() =>
      assertPortalSnowflakeStringIds({ id: '700001', tenantId: '0' }, ['id', 'tenantId']),
    ).not.toThrow();
    expect(() =>
      assertPortalSnowflakeStringIds({ id: 700001 }, ['id'], 'entry'),
    ).toThrow(/纯数字 string/);

    expect(() =>
      assertPortalLeadListMasked(
        { phone: '138****8000', email: 'e2***@example.com' },
        { phone: '13800138000', email: 'e2e@example.com' },
      ),
    ).not.toThrow();
    expect(() =>
      assertPortalLeadListMasked(
        { phone: '13800138000', email: 'e2***@example.com' },
        { phone: '13800138000', email: 'e2e@example.com' },
      ),
    ).toThrow(/未按 @FieldSensitive 脱敏/);

    const headers = ['线索ID', '咨询类型', '联系人', '企业名称', '联系电话', '企业邮箱', '跟进状态'];
    const maskedWorkbook = parseXlsxBuffer(
      buildXlsxBuffer(headers, [
        ['190000000000000001', '预约演示', '张测试', '测试企业', '138****8000', 'te***@example.com', '待跟进'],
      ]),
    );
    expect(() =>
      assertPortalLeadExportWorkbookMasked(maskedWorkbook, {
        leadId: '190000000000000001',
        contactName: '张测试',
        rawPhone: '13800138000',
        rawEmail: 'test@example.com',
      }),
    ).not.toThrow();

    const leakedWorkbook = parseXlsxBuffer(
      buildXlsxBuffer(headers, [
        ['190000000000000001', '预约演示', '张测试', '测试企业', '13800138000', 'te***@example.com', '待跟进'],
      ]),
    );
    expect(() =>
      assertPortalLeadExportWorkbookMasked(leakedWorkbook, {
        leadId: '190000000000000001',
        contactName: '张测试',
        rawPhone: '13800138000',
        rawEmail: 'test@example.com',
      }),
    ).toThrow(/泄漏明文手机号/);
  });

  it('builds valid PNG/PDF and malicious SVG fixtures and formats GMT+8 server local datetime', () => {
    const png = buildValidPngBytes();
    expect(png.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');

    const svgText = buildMaliciousSvgBytes().toString('utf8');
    expect(svgText).toContain('<svg');
    expect(svgText).toContain('<script>');

    const pdfText = buildValidPdfBytes('e2e_marker_01').toString('utf8');
    expect(pdfText.startsWith('%PDF-1.4\n')).toBe(true);
    expect(pdfText).toContain('e2e_marker_01');
    expect(pdfText.trimEnd().endsWith('%%EOF')).toBe(true);

    // 2027-01-01T00:00:05Z 在东八区（GMT+8）应精确为 2027-01-01 08:00:05
    const epochMs = Date.UTC(2027, 0, 1, 0, 0, 5);
    expect(formatServerLocalDateTime(epochMs)).toBe('2027-01-01 08:00:05');
  });

  it('builds portal page URLs cleanly and validates SSR canonical, hreflang, and escaped JSON-LD', () => {
    expect(
      buildPortalPageUrl('http://127.0.0.1:28004/', '/news/hello', {
        previewToken: 'ptk_demo',
        ignored: undefined,
      }),
    ).toBe('http://127.0.0.1:28004/news/hello?previewToken=ptk_demo');
    expect(buildPortalPageUrl('http://127.0.0.1:28004', '/')).toBe('http://127.0.0.1:28004/');

    const safeHtml = [
      '<!doctype html><html><head>',
      '<title>安全新闻 &lt;/script&gt; - Acme Portal</title>',
      '<meta property="og:title" content="安全新闻" />',
      '<link rel="canonical" href="https://e2e-t1.portal.test/news/demo" />',
      '<link rel="alternate" hreflang="zh-CN" href="https://e2e-t1.portal.test/news/demo" />',
      '<link rel="alternate" hreflang="en-US" href="https://e2e-t1.portal.test/en-US/news/demo" />',
      '<link rel="alternate" hreflang="x-default" href="https://e2e-t1.portal.test/news/demo" />',
      '<script type="application/ld+json">{"@context":"https://schema.org","@type":"NewsArticle","headline":"\\u003c/script>\\u003cscript>alert(1)\\u003c/script>"}</script>',
      '</head><body><main>正文内容</main></body></html>',
    ].join('');

    expect(extractLinkTagHrefs(safeHtml, 'canonical')).toEqual([
      { rel: 'canonical', href: 'https://e2e-t1.portal.test/news/demo', hreflang: undefined },
    ]);
    const blocks = assertPortalSsrMetaAndSeo(safeHtml, {
      label: 'safe news SSR',
      expectedCanonical: 'https://e2e-t1.portal.test/news/demo',
      expectedTitleContains: 'Acme Portal',
      expectedOgTitleContains: '安全新闻',
      expectedHreflangs: ['zh-CN', 'en-US', 'x-default'],
      expectedJsonLdTypes: ['NewsArticle'],
      requireEscapedAngleBracketInJsonLd: true,
    });
    expect(blocks).toHaveLength(1);
    expect(blocks[0]?.parsed.headline).toBe('</script><script>alert(1)</script>');

    const badJsonHtml =
      '<script type="application/ld+json">{bad json}</script>';
    expect(() => extractJsonLdPayloads(badJsonHtml)).toThrow(/JSON.parse/);
  });
});
