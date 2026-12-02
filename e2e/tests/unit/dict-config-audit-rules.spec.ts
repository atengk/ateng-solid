import { describe, expect, it } from 'vitest';
import {
  assertExclusiveDefaultDictRows,
  assertLoginLogRowValid,
  assertOperLogRowValid,
  assertSafeRateLimitKeyPattern,
  assertStaticEnumRegistry,
  buildConfigRedisKey,
  buildDictRedisKey,
  summarizeRateLimitBurst,
} from '../../src/core/dict-config-audit-rules';

/**
 * 工单 #110 纯领域规则与契约校验器单元测试（TDD 驱动）：
 * 验证静态枚举契约、动态字典默认项互斥、系统参数缓存键、审计脱敏落库记录与限流突发统计。
 *
 * @author Ateng
 * @since 2026-12-01
 */

describe('static enum & cache key rules', () => {
  it('validates complete 7-enum registry contract and rejects missing code or label', () => {
    const validRegistry = {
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

    expect(() => assertStaticEnumRegistry(validRegistry)).not.toThrow();

    const incompleteRegistry = {
      ...validRegistry,
      configType: [{ code: 'Y', label: '系统内置' }],
    };
    expect(() => assertStaticEnumRegistry(incompleteRegistry)).toThrow(/configType/);

    expect(buildDictRedisKey('e2e_dict_demo')).toBe('dict:e2e_dict_demo');
    expect(buildConfigRedisKey('0', ' sys.user.initPassword ')).toBe(
      'config:0:sys.user.initPassword',
    );
  });

  it('enforces single exclusive isDefault=1 row per dictType', () => {
    expect(() =>
      assertExclusiveDefaultDictRows(
        [
          { dict_value: 'A', is_default: 0 },
          { dict_value: 'B', is_default: 1 },
        ],
        'B',
      ),
    ).not.toThrow();

    expect(() =>
      assertExclusiveDefaultDictRows(
        [
          { dict_value: 'A', is_default: 1 },
          { dict_value: 'B', is_default: 1 },
        ],
        'B',
      ),
    ).toThrow(/仅允许 1 条默认/);

    expect(() =>
      assertExclusiveDefaultDictRows(
        [
          { dict_value: 'A', is_default: 0 },
          { dict_value: 'B', is_default: 0 },
        ],
        'B',
      ),
    ).toThrow(/仅允许 1 条默认/);
  });
});

describe('audit log redaction & DB contract rules', () => {
  it('verifies oper_log real operator, browser/os, [EXCLUDED] redaction and forbids raw secrets', () => {
    expect(() =>
      assertOperLogRowValid(
        {
          user_name: 'e2e_audit_op',
          browser: 'Chrome 131.0.0.0',
          os: 'Windows 10/11',
          request_params: '{"configKey":"e2e_cfg_1","configValue":"[EXCLUDED]"}',
          response_result: '{"code":200}',
          error_msg: null,
          status: 0,
        },
        {
          expectedUsername: 'e2e_audit_op',
          forbiddenPlaintexts: ['TopSecretCfg#2026'],
          requireExcludedMarker: true,
        },
      ),
    ).not.toThrow();

    expect(() =>
      assertOperLogRowValid(
        {
          user_name: 'e2e_audit_op',
          browser: 'Chrome 131',
          os: 'Windows',
          request_params: '{"configKey":"e2e_cfg_1","configValue":"TopSecretCfg#2026"}',
          response_result: null,
          error_msg: null,
          status: 0,
        },
        {
          expectedUsername: 'e2e_audit_op',
          forbiddenPlaintexts: ['TopSecretCfg#2026'],
          requireExcludedMarker: true,
        },
      ),
    ).toThrow(/泄露明文敏感值|\[EXCLUDED\]/);

    expect(() =>
      assertLoginLogRowValid(
        {
          username: 'e2e_audit_op',
          browser: 'Chrome 131',
          os: 'Windows',
          status: 0,
          msg: '登录成功',
        },
        'e2e_audit_op',
        0,
      ),
    ).not.toThrow();
  });
});

describe('rate limit burst & guarded cleanup rules', () => {
  it('summarizes 429 burst and rejects unsafe Redis delete patterns', () => {
    const summary = summarizeRateLimitBurst(
      [
        { status: 200, code: 200, limit: '30', remaining: '29', retryAfter: undefined },
        { status: 200, code: 429, limit: '30', remaining: '0', retryAfter: '60' },
        { status: 429, code: 429, limit: '30', remaining: '0', retryAfter: '60' },
      ],
      30,
    );
    expect(summary.allowedCount).toBe(1);
    expect(summary.blockedCount).toBe(2);

    expect(() =>
      summarizeRateLimitBurst(
        [
          { status: 200, code: 200, limit: '10', remaining: '9', retryAfter: undefined },
          { status: 200, code: 429, limit: '30', remaining: '0', retryAfter: '60' },
        ],
        30,
      ),
    ).toThrow(/X-RateLimit-Limit/);

    expect(() =>
      summarizeRateLimitBurst(
        [
          { status: 200, code: 200, limit: '30', remaining: '30', retryAfter: undefined },
          { status: 200, code: 429, limit: '30', remaining: '0', retryAfter: '60' },
        ],
        30,
      ),
    ).toThrow(/X-RateLimit-Remaining/);

    expect(() => assertSafeRateLimitKeyPattern('*solid:rate_limit:ip:127.0.0.1:auth:captcha*')).not.toThrow();
    expect(() => assertSafeRateLimitKeyPattern('*')).toThrow(/rate_limit:/);
    expect(() => assertSafeRateLimitKeyPattern('solid:dict:*')).toThrow(/rate_limit:/);
  });
});
