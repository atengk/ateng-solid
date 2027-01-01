import { describe, expect, it } from 'vitest';
import { loadE2eConfig, resolveSpringPlaceholder } from '../../src/core/config';
import {
  assertProtectedAccountSafe,
  assertSafeTargetUrl,
  assertTestPrefix,
} from '../../src/core/guards';

/**
 * 配置装载与安全护栏纯单元测试（覆盖远程拦截、超管保护、`e2e_` 前缀约束与 Spring 占位符解析）。
 *
 * @author Ateng
 * @since 2026-12-01
 */
describe('e2e config loader and safety guards', () => {
  it('blocks non-loopback target URLs unless allowRemote is explicitly enabled', () => {
    expect(() => assertSafeTargetUrl('http://localhost:28000', false)).not.toThrow();
    expect(() => assertSafeTargetUrl('http://127.0.0.1:28100', false)).not.toThrow();
    expect(() => assertSafeTargetUrl('http://[::1]:28001', false)).not.toThrow();

    expect(() => assertSafeTargetUrl('https://prod.atengk.example.com', false)).toThrow(
      /非本地目标/,
    );
    expect(() => assertSafeTargetUrl('http://10.10.1.20:28100', false)).toThrow(/E2E_ALLOW_REMOTE/);
    expect(() => assertSafeTargetUrl('https://staging.example.com', true)).not.toThrow();
  });

  it('physically protects platform superadmin, reserved roles, and tenant 0 from destructive tests', () => {
    expect(() => assertProtectedAccountSafe({ username: 'superadmin' })).toThrow(/超管/);
    expect(() => assertProtectedAccountSafe({ username: ' SuperAdmin ' })).toThrow(/超管/);
    expect(() => assertProtectedAccountSafe({ roleKey: 'super_admin' })).toThrow(/保留角色/);
    expect(() => assertProtectedAccountSafe({ roleKey: 'admin' })).toThrow(/保留角色/);
    expect(() => assertProtectedAccountSafe({ tenantId: '0' })).toThrow(/默认租户/);
    expect(() => assertProtectedAccountSafe({ tenantCode: '000000' })).toThrow(/默认租户/);

    expect(() =>
      assertProtectedAccountSafe({
        username: 'e2e_user_01',
        roleKey: 'e2e_role_01',
        tenantId: '188888888888888888',
        tenantCode: 'e2e_t01',
      }),
    ).not.toThrow();
  });

  it('enforces e2e_ prefix on test-created entities', () => {
    expect(() => assertTestPrefix('e2e_smoke_user')).not.toThrow();
    expect(() => assertTestPrefix('normal_user')).toThrow(/e2e_/);
    expect(() => assertTestPrefix('')).toThrow(/e2e_/);
  });

  it('resolves Spring placeholder defaults and env overrides while ignoring template placeholders', () => {
    expect(
      resolveSpringPlaceholder('${SOLID_DB_USERNAME:fallback_user}', {
        SOLID_DB_USERNAME: 'real_user',
      }),
    ).toBe('real_user');
    expect(resolveSpringPlaceholder('${SOLID_REDIS_KEY_PREFIX:solid:}', {})).toBe('solid:');
    expect(resolveSpringPlaceholder('YOUR_SUPER_ADMIN_PASSWORD', {})).toBe('');
  });

  it('merges env overrides over dotenv and local YAML without leaking missing secrets', () => {
    const config = loadE2eConfig({
      env: {
        E2E_WEB_TARGET: 'admin-web-vben',
        E2E_ADMIN_PASSWORD: 'EnvOverride@2026',
        SOLID_DB_URL: 'jdbc:mysql://127.0.0.1:3306/solid_test',
      },
      dotEnvContent: [
        'E2E_ADMIN_USERNAME=dot_admin',
        'E2E_ADMIN_PASSWORD=DotEnvPassword@1',
        'SOLID_REDIS_HOST=127.0.0.1',
      ].join('\n'),
      localYamlContent: [
        'spring:',
        '  datasource:',
        '    username: yaml_db_user',
        '    password: yaml_db_password',
        '  data:',
        '    redis:',
        '      port: 16379',
        '      database: 12',
        'ateng:',
        '  solid:',
        '    init:',
        '      super-admin-username: superadmin',
        '      super-admin-password: YamlPassword@1',
      ].join('\n'),
    });

    expect(config.webTarget).toBe('admin-web-vben');
    expect(config.adminUsername).toBe('dot_admin');
    expect(config.adminPassword).toBe('EnvOverride@2026');
    expect(config.db.username).toBe('yaml_db_user');
    expect(config.db.password).toBe('yaml_db_password');
    expect(config.redis.port).toBe(16379);
    expect(config.redis.database).toBe(12);
    expect(config.redis.keyPrefix).toBe('solid:');
    expect(config.serverMode).toBe('monolith');
    expect(config.cloudAuthUrl).toBe('http://127.0.0.1:28101');
    expect(config.cloudSystemUrl).toBe('http://127.0.0.1:28102');
  });

  it('loads cloud mode and custom internal shell URLs with remote safety guard', () => {
    const cloudConfig = loadE2eConfig({
      env: {
        E2E_SERVER_MODE: 'cloud',
        E2E_CLOUD_AUTH_URL: 'http://127.0.0.1:28201',
        E2E_CLOUD_SYSTEM_URL: 'http://localhost:28202',
      },
      dotEnvContent: '',
      localYamlContent: '',
    });
    expect(cloudConfig.serverMode).toBe('cloud');
    expect(cloudConfig.cloudAuthUrl).toBe('http://127.0.0.1:28201');
    expect(cloudConfig.cloudSystemUrl).toBe('http://localhost:28202');

    expect(() =>
      loadE2eConfig({
        env: {
          E2E_SERVER_MODE: 'cloud',
          E2E_CLOUD_AUTH_URL: 'http://10.10.1.20:28101',
        },
        dotEnvContent: '',
        localYamlContent: '',
      }),
    ).toThrow(/E2E_ALLOW_REMOTE/);
  });

  it('loads mpWebUrl and wechatMpMockUrl defaults, overrides, and enforces local safety guards', () => {
    const defaults = loadE2eConfig({
      env: {},
      dotEnvContent: '',
      localYamlContent: '',
    });
    expect(defaults.mpWebUrl).toBe('http://localhost:28002');
    expect(defaults.wechatMpMockUrl).toBe('');

    const overridden = loadE2eConfig({
      env: {
        E2E_MP_WEB_URL: 'http://127.0.0.1:28202/',
        E2E_WECHAT_MP_MOCK_URL: 'http://127.0.0.1:29500/',
      },
      dotEnvContent: '',
      localYamlContent: '',
    });
    expect(overridden.mpWebUrl).toBe('http://127.0.0.1:28202');
    expect(overridden.wechatMpMockUrl).toBe('http://127.0.0.1:29500');

    expect(() =>
      loadE2eConfig({
        env: {
          E2E_MP_WEB_URL: 'https://mp.prod.example.com',
        },
        dotEnvContent: '',
        localYamlContent: '',
      }),
    ).toThrow(/E2E_ALLOW_REMOTE/);

    expect(() =>
      loadE2eConfig({
        env: {
          E2E_WECHAT_MP_MOCK_URL: 'https://api.weixin.qq.com',
        },
        dotEnvContent: '',
        localYamlContent: '',
      }),
    ).toThrow(/E2E_ALLOW_REMOTE/);
  });

  it('loads nativeAppSocialMockUrl default, override, and enforces local safety guard', () => {
    const defaults = loadE2eConfig({
      env: {},
      dotEnvContent: '',
      localYamlContent: '',
    });
    expect(defaults.nativeAppSocialMockUrl).toBe('');

    const overridden = loadE2eConfig({
      env: {
        E2E_NATIVE_APP_SOCIAL_MOCK_URL: 'http://127.0.0.1:29600/',
      },
      dotEnvContent: '',
      localYamlContent: '',
    });
    expect(overridden.nativeAppSocialMockUrl).toBe('http://127.0.0.1:29600');

    expect(() =>
      loadE2eConfig({
        env: {
          E2E_NATIVE_APP_SOCIAL_MOCK_URL: 'https://appleid.apple.com',
        },
        dotEnvContent: '',
        localYamlContent: '',
      }),
    ).toThrow(/E2E_ALLOW_REMOTE/);
  });

  it('loads portalWebUrl default, override with trailing slash trimmed, and enforces local safety guard', () => {
    const defaults = loadE2eConfig({
      env: {},
      dotEnvContent: '',
      localYamlContent: '',
    });
    expect(defaults.portalWebUrl).toBe('http://localhost:28004');

    const overridden = loadE2eConfig({
      env: {
        E2E_PORTAL_WEB_URL: 'http://127.0.0.1:28404///',
      },
      dotEnvContent: '',
      localYamlContent: '',
    });
    expect(overridden.portalWebUrl).toBe('http://127.0.0.1:28404');

    expect(() =>
      loadE2eConfig({
        env: {
          E2E_PORTAL_WEB_URL: 'https://portal.prod.example.com',
        },
        dotEnvContent: '',
        localYamlContent: '',
      }),
    ).toThrow(/E2E_ALLOW_REMOTE/);
  });
});
