import { describe, expect, it } from 'vitest';
import {
  EXT_I18N_CATEGORIES,
  EXT_I18N_CODES,
  EXT_I18N_EMPTY_SENTINEL,
  EXT_I18N_EXCEL_HEADERS,
  EXT_I18N_EXTENSION_ID,
  EXT_I18N_MENU_IDS,
  EXT_I18N_PLATFORM_ONLY_MENU_IDS,
  EXT_I18N_SEED_LANGUAGE_IDS,
  EXT_I18N_TABLES,
  assertNoI18nEmptySentinel,
  assertNoPrototypePollutionKey,
  assertPublicBundleUiOnly,
  assertPublicI18nCacheHeaders,
  buildI18nExcelFixtureBuffer,
  buildOverDepthJsonString,
  buildPrototypePollutionAndNonStringJsonString,
  evaluateProdFailFastDecision,
} from '../../src/core/ext-i18n-rules';
import { parseXlsxBuffer } from '../../src/core/xlsx-codec';

/**
 * `ext-i18n` 企业动态多语言治理离线规则、Excel/JSON 安全夹具与生产守卫裁决单元测试。
 *
 * @author Ateng
 * @since 2026-12-17
 */

describe('ext-i18n pure domain rules and fixtures', () => {
  it('declares canonical extension metadata, 2 physical tables, 10 menu seeds, 5 categories, and 16 error codes', () => {
    expect(EXT_I18N_EXTENSION_ID).toBe('i18n');
    expect(EXT_I18N_TABLES).toEqual(['ext_i18n_language', 'ext_i18n_message']);
    expect(EXT_I18N_MENU_IDS).toHaveLength(10);
    expect(EXT_I18N_MENU_IDS[0]).toBe('64000');
    expect(EXT_I18N_MENU_IDS[9]).toBe('64009');
    expect(EXT_I18N_PLATFORM_ONLY_MENU_IDS).toEqual(['64002']);
    expect(EXT_I18N_SEED_LANGUAGE_IDS).toEqual({ ZH_CN: '64101', EN_US: '64102' });
    expect(EXT_I18N_CATEGORIES).toEqual(['UI', 'ERROR', 'MENU', 'DICT', 'ENUM']);
    expect(EXT_I18N_EXCEL_HEADERS).toHaveLength(7);

    const codeValues = Object.values(EXT_I18N_CODES);
    expect(codeValues).toHaveLength(16);
    expect(Math.min(...codeValues)).toBe(125001);
    expect(Math.max(...codeValues)).toBe(125016);
  });

  it('guards public UI bundle against leaking internal ERROR/MENU/DICT/ENUM keys and validates cache headers', () => {
    expect(() =>
      assertPublicBundleUiOnly(
        { 'ui.login.title': 'Sign In', 'custom.welcome': 'Hello' },
        'clean ui bundle',
      ),
    ).not.toThrow();

    for (const leakedKey of [
      'error.101002',
      'menu.1000.title',
      'dict.sys_user_gender.0',
      'enum.CommonStatusEnum.NORMAL',
    ]) {
      expect(() => assertPublicBundleUiOnly({ [leakedKey]: 'leaked' }, leakedKey)).toThrow();
    }

    const validHeaders = {
      'cache-control': 'private, no-cache',
      vary: 'Accept-Language, X-Locale, satoken-admin, X-Tenant-Id',
      'x-i18n-locale': 'en-US',
      etag: '"v1-0123456789abcdef01234567"',
    };
    expect(() =>
      assertPublicI18nCacheHeaders(validHeaders, 'en-US', 'valid bundle', { requireEtag: true }),
    ).not.toThrow();

    expect(() =>
      assertPublicI18nCacheHeaders(
        { ...validHeaders, 'cache-control': 'public, max-age=3600' },
        'en-US',
        'public cache leaked',
      ),
    ).toThrow();
    expect(() =>
      assertPublicI18nCacheHeaders(
        { ...validHeaders, vary: 'Accept-Language, X-Locale' },
        'en-US',
        'missing vary tenant',
      ),
    ).toThrow();
    expect(() =>
      assertPublicI18nCacheHeaders(
        { ...validHeaders, etag: 'W/"weak"' },
        'en-US',
        'weak etag rejected',
        { requireEtag: true },
      ),
    ).toThrow();
  });

  it('detects Redis __ATENG_I18N_EMPTY__ sentinel poisoning and prototype pollution segments', () => {
    expect(() =>
      assertNoI18nEmptySentinel(
        [{ key: 'solid:i18n:0:en-US', value: '{"ui.login.title":"Sign In"}' }],
        'clean redis bucket',
      ),
    ).not.toThrow();

    expect(() =>
      assertNoI18nEmptySentinel(
        [{ key: 'solid:i18n:0:en-US', value: EXT_I18N_EMPTY_SENTINEL }],
        'poisoned redis bucket',
      ),
    ).toThrow();

    expect(() => assertNoPrototypePollutionKey('ui.login.submit', 'safe ui key')).not.toThrow();
    for (const dangerous of ['__proto__.polluted', 'ui.constructor.name', 'a.prototype']) {
      expect(() => assertNoPrototypePollutionKey(dangerous, dangerous)).toThrow();
    }
  });

  it('builds over-depth JSON, mixed invalid JSON, and 7-column .xlsx fixtures compatible with xlsx-codec', () => {
    const overDepth = JSON.parse(buildOverDepthJsonString(11, 'leaf', 'Deep')) as Record<string, unknown>;
    let cursor: Record<string, unknown> = overDepth;
    let depth = 1;
    while (cursor[`lvl${depth}`] && typeof cursor[`lvl${depth}`] === 'object') {
      cursor = cursor[`lvl${depth}`] as Record<string, unknown>;
      depth += 1;
    }
    expect(depth).toBe(11);
    expect(cursor.leaf).toBe('Deep');

    const mixedRaw = buildPrototypePollutionAndNonStringJsonString('Rollback Check');
    expect(mixedRaw).toContain('"__proto__"');
    expect(mixedRaw).toContain('"badNumber": 12345');

    const xlsxBuf = buildI18nExcelFixtureBuffer([
      {
        localeCode: 'en-US',
        category: 'UI',
        messageKey: 'ui.e2e.sample',
        baselineValue: '示例',
        messageValue: 'Sample',
        statusLabel: '正常',
        remark: 'E2E',
      },
      {
        localeCode: 'en-US',
        category: 'UI',
        messageKey: '__proto__.evil',
        messageValue: 'Evil',
      },
    ]);
    const parsed = parseXlsxBuffer(xlsxBuf);
    expect(parsed.sheets).toHaveLength(1);
    expect(parsed.sheets[0]?.rows[0]).toEqual([...EXT_I18N_EXCEL_HEADERS]);
    expect(parsed.sheets[0]?.rows[1]?.[2]).toBe('ui.e2e.sample');
    expect(parsed.sheets[0]?.rows[2]?.[2]).toBe('__proto__.evil');
  });

  it('evaluates ExtI18nProdFailFastGuard matrix identically for disabled, non-prod, monolith, and cloud modes', () => {
    expect(
      evaluateProdFailFastDecision({
        enabled: false,
        profile: 'prod',
        cloudDistributed: true,
        bootI18nEnabled: false,
        hasStringRedisTemplate: false,
        redisL2Enabled: false,
        clusterBroadcastEnabled: false,
      }),
    ).toEqual({ outcome: 'allow', missingItems: [] });

    expect(
      evaluateProdFailFastDecision({
        enabled: true,
        profile: 'dev',
        cloudDistributed: true,
        bootI18nEnabled: false,
        hasStringRedisTemplate: false,
        redisL2Enabled: false,
        clusterBroadcastEnabled: false,
      }),
    ).toEqual({ outcome: 'allow', missingItems: [] });

    const monolithDegrade = evaluateProdFailFastDecision({
      enabled: true,
      profile: 'prod',
      cloudDistributed: false,
      bootI18nEnabled: true,
      hasStringRedisTemplate: false,
      redisL2Enabled: false,
      clusterBroadcastEnabled: false,
    });
    expect(monolithDegrade.outcome).toBe('warn-degrade');
    expect(monolithDegrade.missingItems).toContain('StringRedisTemplate Bean 缺失');

    for (const field of [
      'hasStringRedisTemplate',
      'redisL2Enabled',
      'clusterBroadcastEnabled',
    ] as const) {
      const cloudFail = evaluateProdFailFastDecision({
        enabled: true,
        profile: 'production',
        cloudDistributed: true,
        bootI18nEnabled: true,
        hasStringRedisTemplate: field !== 'hasStringRedisTemplate',
        redisL2Enabled: field !== 'redisL2Enabled',
        clusterBroadcastEnabled: field !== 'clusterBroadcastEnabled',
      });
      expect(cloudFail.outcome).toBe('fail-fast');
      expect(cloudFail.missingItems).toHaveLength(1);
    }

    expect(
      evaluateProdFailFastDecision({
        enabled: true,
        profile: 'prod-k8s',
        cloudDistributed: true,
        bootI18nEnabled: true,
        hasStringRedisTemplate: true,
        redisL2Enabled: true,
        clusterBroadcastEnabled: true,
      }),
    ).toEqual({ outcome: 'allow', missingItems: [] });
  });
});
