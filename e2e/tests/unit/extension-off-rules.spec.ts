import { describe, expect, it } from 'vitest';
import {
  assertAdminProfileExtOff,
  assertLoginConfigExtOff,
  assertMenuTreePureKernelExtOff,
} from '../../src/core/extension-off-rules';

/**
 * `ext=off` 纯内核零回归边界断言纯领域规则单元测试。
 *
 * @author Ateng
 * @since 2026-12-03
 */
describe('extension-off pure kernel rules', () => {
  it('accepts minimal ext=off login-config matching /admin/auth/captcha flags', () => {
    expect(() =>
      assertLoginConfigExtOff(
        {
          tenantEnabled: false,
          captchaEnabled: true,
          enabledGrantTypes: ['password'],
          loginExtensions: [],
        },
        {
          expectedTenantEnabled: false,
          expectedCaptchaEnabled: true,
          captchaProbe: { enabled: true, tenantEnabled: false },
        },
      ),
    ).not.toThrow();
  });

  it('rejects non-whitelisted fields, non-empty loginExtensions, missing password grant, or flag drift', () => {
    expect(() => assertLoginConfigExtOff(null)).toThrow(/非空对象/);

    expect(() =>
      assertLoginConfigExtOff({
        tenantEnabled: false,
        captchaEnabled: false,
        enabledGrantTypes: ['password'],
        loginExtensions: [],
        enabledExtensions: ['file'],
      }),
    ).toThrow(/白名单外字段.*"enabledExtensions"/);

    expect(() =>
      assertLoginConfigExtOff({
        tenantEnabled: false,
        captchaEnabled: false,
        enabledGrantTypes: ['password'],
        loginExtensions: [{ id: 'sso', metadata: { label: 'SSO' } }],
      }),
    ).toThrow(/loginExtensions 必须为空数组/);

    expect(() =>
      assertLoginConfigExtOff({
        tenantEnabled: false,
        captchaEnabled: false,
        enabledGrantTypes: ['sms'],
        loginExtensions: [],
      }),
    ).toThrow(/enabledGrantTypes/);

    expect(() =>
      assertLoginConfigExtOff({
        tenantEnabled: false,
        captchaEnabled: false,
        enabledGrantTypes: ['password', 'sms'],
        loginExtensions: [],
      }),
    ).toThrow(/enabledGrantTypes.*password/);

    expect(() =>
      assertLoginConfigExtOff({
        tenantEnabled: false,
        captchaEnabled: false,
        enabledGrantTypes: [],
        loginExtensions: [],
      }),
    ).toThrow(/enabledGrantTypes/);

    expect(() =>
      assertLoginConfigExtOff(
        {
          tenantEnabled: false,
          captchaEnabled: true,
          enabledGrantTypes: ['password'],
          loginExtensions: [],
        },
        {
          captchaProbe: { enabled: false, tenantEnabled: false },
        },
      ),
    ).toThrow(/captchaEnabled.*\/captcha enabled/);

    expect(() =>
      assertLoginConfigExtOff(
        {
          tenantEnabled: true,
          captchaEnabled: false,
          enabledGrantTypes: ['password'],
          loginExtensions: [],
        },
        {
          captchaProbe: { enabled: false, tenantEnabled: false },
        },
      ),
    ).toThrow(/tenantEnabled.*\/captcha tenantEnabled/);
  });

  it('enforces AdminProfileVO.enabledExtensions to be an empty array and guards non-object payloads', () => {
    expect(() => assertAdminProfileExtOff(null)).toThrow(/非空对象/);
    expect(() => assertAdminProfileExtOff(undefined)).toThrow(/非空对象/);
    expect(() => assertAdminProfileExtOff({ enabledExtensions: [] })).not.toThrow();
    expect(() => assertAdminProfileExtOff({})).toThrow(/缺少数组字段 enabledExtensions/);
    expect(() => assertAdminProfileExtOff({ enabledExtensions: ['notice'] })).toThrow(
      /enabledExtensions 必须为空数组/,
    );
  });

  it('rejects empty trees by default (unless allowEmpty), non-object nodes, /ext routes, ext components, ext: permissions, and empty M directories recursively', () => {
    expect(() => assertMenuTreePureKernelExtOff(null, '/admin/auth/routes')).toThrow(/必须为数组/);
    expect(() => assertMenuTreePureKernelExtOff([], '/admin/auth/routes')).toThrow(/不得为空数组/);
    expect(() =>
      assertMenuTreePureKernelExtOff([], '/admin/auth/routes', { allowEmpty: true }),
    ).not.toThrow();
    expect(() => assertMenuTreePureKernelExtOff([null], '/admin/auth/routes')).toThrow(
      /非对象类型/,
    );

    expect(() =>
      assertMenuTreePureKernelExtOff(
        [
          {
            id: '1000',
            menuType: 'M',
            title: '系统管理',
            path: '/system',
            children: [
              {
                id: '1100',
                menuType: 'C',
                title: '用户管理',
                path: '/system/user',
                component: 'system/user/index',
                perms: 'system:user:list',
                children: [
                  {
                    id: '1101',
                    menuType: 'F',
                    title: '用户查询',
                    perms: 'system:user:query',
                  },
                ],
              },
            ],
          },
        ],
        'GET /admin/system/menu/tree',
      ),
    ).not.toThrow();

    expect(() =>
      assertMenuTreePureKernelExtOff(
        [
          {
            id: '9001',
            menuType: 'C',
            title: '文件中心',
            path: '/ext/file',
            component: 'system/user/index',
          },
        ],
        '/admin/auth/routes',
      ),
    ).toThrow(/扩展路由前缀残留/);

    expect(() =>
      assertMenuTreePureKernelExtOff(
        [
          {
            id: '9004',
            menuType: 'C',
            title: '相对路径扩展',
            path: 'ext/notice',
            component: 'system/user/index',
          },
        ],
        '/admin/auth/routes',
      ),
    ).toThrow(/扩展路由前缀残留/);

    expect(() =>
      assertMenuTreePureKernelExtOff(
        [
          {
            id: '9002',
            menuType: 'C',
            title: '站内信',
            path: '/message',
            component: '/ext/notice/index',
          },
        ],
        '/admin/auth/routes',
      ),
    ).toThrow(/扩展组件前缀残留/);

    expect(() =>
      assertMenuTreePureKernelExtOff(
        [
          {
            id: '9003',
            menuType: 'F',
            title: '上传测试',
            perms: 'ext:file:upload',
          },
        ],
        '/admin/system/role/menu-tree',
      ),
    ).toThrow(/扩展权限前缀残留/);

    expect(() =>
      assertMenuTreePureKernelExtOff(
        [
          {
            id: '9100',
            menuType: 'M',
            title: '空扩展父目录',
            path: '/ext-hub',
            children: [
              {
                id: '9101',
                menuType: 'M',
                title: '空扩展子目录',
                path: '/ext-sub',
                children: [],
              },
            ],
          },
        ],
        '/admin/auth/routes',
      ),
    ).toThrow(/空 M 目录残留/);
  });
});
