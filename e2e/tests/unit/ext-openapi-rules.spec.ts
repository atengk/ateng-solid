import { describe, expect, it } from 'vitest';
import {
  assertAdminProfileExcludesOpenApi,
  assertAdminProfileExtOpenApiOn,
  assertOpenApiEndpointNotFound,
  assertOpenApiSecuritySchemeSatokenAdmin,
  assertOpenApiSwaggerConfigGroups,
} from '../../src/core/ext-openapi-rules';

/**
 * `ext-openapi` 扩展全栈验收纯领域规则单元测试。
 *
 * @author Ateng
 * @since 2026-12-06
 */
describe('ext-openapi pure domain rules', () => {
  it('verifies AdminProfileVO.enabledExtensions inclusion and exclusion of openapi', () => {
    expect(() =>
      assertAdminProfileExtOpenApiOn({ enabledExtensions: ['openapi'] }, 'monolith'),
    ).not.toThrow();
    expect(() =>
      assertAdminProfileExtOpenApiOn({ enabledExtensions: ['file', 'OpenAPI'] }, 'monolith'),
    ).not.toThrow();
    expect(() =>
      assertAdminProfileExtOpenApiOn({ enabledExtensions: ['file', 'notice'] }, 'monolith'),
    ).toThrow(/期望 enabledExtensions 包含 "openapi"/);

    expect(() =>
      assertAdminProfileExcludesOpenApi({ enabledExtensions: [] }, 'cloud'),
    ).not.toThrow();
    expect(() =>
      assertAdminProfileExcludesOpenApi({ enabledExtensions: ['file'] }, 'cloud'),
    ).not.toThrow();
    expect(() =>
      assertAdminProfileExcludesOpenApi({ enabledExtensions: ['openapi'] }, 'cloud'),
    ).toThrow(/意外暴露了扩展 "openapi"/);
  });

  it('validates swagger-config exposed groups for monolith and Cloud shells', () => {
    expect(() =>
      assertOpenApiSwaggerConfigGroups(
        {
          urls: [
            { name: '01-认证中心', url: '/v3/api-docs/01-auth' },
            { name: '02-系统管理', url: '/v3/api-docs/02-system' },
          ],
        },
        {
          requiredGroups: ['01-auth', '02-system'],
          allowedGroups: ['01-auth', '02-system', '03-extensions'],
        },
        'monolith swagger-config',
      ),
    ).not.toThrow();

    expect(() =>
      assertOpenApiSwaggerConfigGroups(
        {
          urls: [{ name: '01-认证中心', url: '/v3/api-docs/01-auth' }],
        },
        {
          requiredGroups: ['01-auth'],
          allowedGroups: ['01-auth'],
        },
        'cloud-auth swagger-config',
      ),
    ).not.toThrow();

    expect(() =>
      assertOpenApiSwaggerConfigGroups(
        {
          urls: [
            { name: '01-认证中心', url: '/v3/api-docs/01-auth' },
            { name: '02-系统管理', url: '/v3/api-docs/02-system' },
          ],
        },
        {
          requiredGroups: ['01-auth'],
          allowedGroups: ['01-auth'],
        },
        'cloud-auth swagger-config',
      ),
    ).toThrow(/越权暴露未预期分组.*"02-system"/);

    expect(() =>
      assertOpenApiSwaggerConfigGroups(
        {
          urls: [{ name: '03-可插拔扩展', url: '/v3/api-docs/03-extensions' }],
        },
        {
          requiredGroups: ['02-system'],
          allowedGroups: ['02-system', '03-extensions'],
        },
        'cloud-system swagger-config',
      ),
    ).toThrow(/缺少预期分组.*"02-system"/);

    expect(() =>
      assertOpenApiSwaggerConfigGroups(
        { urls: [] },
        { requiredGroups: ['01-auth'], allowedGroups: ['01-auth'] },
        'empty swagger-config',
      ),
    ).toThrow(/未暴露任何有效文档分组/);
  });

  it('validates OpenAPI 3.x document spec carries satoken-admin header security scheme and paths', () => {
    expect(() =>
      assertOpenApiSecuritySchemeSatokenAdmin(
        {
          openapi: '3.0.1',
          paths: {
            '/admin/auth/info': { get: {} },
          },
          components: {
            securitySchemes: {
              'satoken-admin': {
                type: 'apiKey',
                in: 'header',
                name: 'satoken-admin',
              },
            },
          },
        },
        '01-auth spec',
        { requiredPathPrefix: '/admin/auth/', forbiddenPathPrefix: '/admin/system/' },
      ),
    ).not.toThrow();

    expect(() =>
      assertOpenApiSecuritySchemeSatokenAdmin(
        {
          openapi: '3.0.1',
          paths: {
            '/admin/auth/info': { get: {} },
            '/admin/system/user/page': { get: {} },
          },
          components: {
            securitySchemes: {
              'satoken-admin': {
                type: 'apiKey',
                in: 'header',
                name: 'satoken-admin',
              },
            },
          },
        },
        '01-auth spec',
        { requiredPathPrefix: '/admin/auth/', forbiddenPathPrefix: '/admin/system/' },
      ),
    ).toThrow(/越权暴露了禁用前缀/);

    expect(() =>
      assertOpenApiSecuritySchemeSatokenAdmin(
        {
          openapi: '3.0.1',
          paths: {},
          components: { securitySchemes: {} },
        },
        '01-auth spec',
      ),
    ).toThrow(/paths 为空/);

    expect(() =>
      assertOpenApiSecuritySchemeSatokenAdmin(
        {
          openapi: '3.0.1',
          paths: { '/admin/auth/info': { get: {} } },
          components: { securitySchemes: {} },
        },
        '01-auth spec',
      ),
    ).toThrow(/缺少 satoken-admin 安全方案/);
  });

  it('validates 404 disabled/gateway boundary probe for OpenAPI endpoints', () => {
    expect(() =>
      assertOpenApiEndpointNotFound({ status: 404 }, 'ext=off /swagger-ui/index.html'),
    ).not.toThrow();
    expect(() =>
      assertOpenApiEndpointNotFound({ status: 200, code: 404 }, 'gateway /v3/api-docs'),
    ).not.toThrow();
    expect(() =>
      assertOpenApiEndpointNotFound({ status: 200, code: 200 }, 'gateway /v3/api-docs'),
    ).toThrow(/期望返回 404/);
  });
});
