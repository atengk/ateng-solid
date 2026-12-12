import { describe, expect, it } from 'vitest';
import {
  assertAdminProfileExcludesScreen,
  assertAdminProfileExtScreenOn,
  assertMenuTreeExcludesScreen,
  assertMenuTreeHasScreen,
  assertPublicMetaZeroLeak,
  assertRedisValuesZeroPlaintext,
  assertScreenEndpointRejectedExtOff,
  assertScreenExportSanitized,
  assertScreenWsDisabledRejected,
  assertShareRowZeroPlaintextInDb,
  assertWsUrlZeroSessionLeak,
  buildScreenGroupId,
  EXT_SCREEN_ERROR_CODES,
  parseScreenWsFrame,
  sha256HexLower,
  type ScreenShareDbRow,
} from '../../src/core/ext-screen-rules';
import type { RouteMenuResponse } from '../../src/clients/api-client';

/**
 * `ext-screen-rules` 离线单测套件：覆盖 SHA-256 摘要、群组 ID 构造、管理端菜单/权限开关契约、
 * `/meta` 防泄露校验、WS 地址与票据安全、DB/Redis 零明文断言与脱敏 JSON 导出结构校验。
 *
 * @author Ateng
 * @since 2026-12-12
 */
describe('ext-screen-rules 离线契约与零明文规则单测', () => {
  it('sha256HexLower 与 buildScreenGroupId 输出对齐后端约定', () => {
    expect(sha256HexLower('abc')).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
    expect(buildScreenGroupId('1001', '88001', 'published')).toBe('screen:1001:88001:published');
    expect(buildScreenGroupId('1001', '88001', 'draft')).toBe('screen:1001:88001:draft');
  });

  it('assertScreenEndpointRejectedExtOff 接受受控拒止态并拒绝放行 200', () => {
    expect(() =>
      assertScreenEndpointRejectedExtOff({ status: 404, code: 404 }, 'admin', 'admin-404'),
    ).not.toThrow();
    expect(() =>
      assertScreenEndpointRejectedExtOff(
        { status: 200, code: EXT_SCREEN_ERROR_CODES.SCREEN_EXTENSION_DISABLED },
        'admin',
        'admin-117001',
      ),
    ).not.toThrow();
    expect(() =>
      assertScreenEndpointRejectedExtOff({ status: 401 }, 'gateway-anon', 'gw-401'),
    ).not.toThrow();
    expect(() =>
      assertScreenEndpointRejectedExtOff({ status: 200, code: 200 }, 'admin', 'admin-200'),
    ).toThrow(/未挂载或拒绝/);
  });

  it('assertAdminProfile / MenuTree 对大屏权限与路由显隐进行对称检验', () => {
    expect(() =>
      assertAdminProfileExtScreenOn({ enabledExtensions: ['screen'] }, 'on'),
    ).not.toThrow();
    expect(() =>
      assertAdminProfileExcludesScreen({ enabledExtensions: ['screen'] }, 'off'),
    ).toThrow(/意外暴露/);

    const routesOn: RouteMenuResponse[] = [
      {
        id: '50000',
        parentId: '0',
        menuType: 'M',
        title: '扩展中心',
        path: '/ext',
        children: [
          {
            id: '56000',
            parentId: '50000',
            menuType: 'C',
            title: '数据大屏',
            path: '/ext/screen',
            component: 'ext/screen/index',
            perms: 'ext:screen:list',
          },
        ],
      },
    ];
    expect(() => assertMenuTreeHasScreen(routesOn, 'on')).not.toThrow();
    expect(() => assertMenuTreeExcludesScreen(routesOn, 'off')).toThrow(/意外暴露/);
  });

  it('assertPublicMetaZeroLeak 严防 /meta 泄露 schema、tenantId 或敏感凭据字段', () => {
    const safeMeta = {
      shareName: '展厅大屏',
      screenName: '营收监控',
      passcodeRequired: true,
      canvasWidth: 1920,
      canvasHeight: 1080,
      themeCode: 'ateng-screen-dark',
    };
    expect(() => assertPublicMetaZeroLeak(safeMeta, 'safe')).not.toThrow();

    expect(() =>
      assertPublicMetaZeroLeak({ ...safeMeta, schema: { version: 1 } }, 'leak-schema'),
    ).toThrow(/越界字段泄漏/);

    expect(() =>
      assertPublicMetaZeroLeak({ ...safeMeta, passcodeRequired: 'yes' }, 'bad-type'),
    ).toThrow(/passcodeRequired/);
  });

  it('assertShareRowZeroPlaintextInDb 与 assertRedisValuesZeroPlaintext 拒绝明文令牌和口令残留', () => {
    const token = 'scr_demo_token_xyz_123456';
    const passcode = '654321';
    const safeRow: ScreenShareDbRow = {
      id: '10',
      tenant_id: '100',
      screen_id: '200',
      share_name: '只读分享',
      token_hash: sha256HexLower(token),
      token_prefix: 'scr_demo****',
      passcode_required: 1,
      passcode_hash: sha256HexLower(passcode),
      revoked: 0,
      deleted: 0,
    };

    expect(() => assertShareRowZeroPlaintextInDb(safeRow, token, passcode, 'safe')).not.toThrow();

    expect(() =>
      assertShareRowZeroPlaintextInDb(
        { ...safeRow, token_prefix: token },
        token,
        passcode,
        'leak-prefix',
      ),
    ).toThrow(/不得包含完整明文令牌/);

    expect(() =>
      assertRedisValuesZeroPlaintext(
        [{ key: 'solid:ext:screen:share:access:abc', value: '{"shareId":10}' }],
        [token, passcode],
        'redis-safe',
      ),
    ).not.toThrow();

    expect(() =>
      assertRedisValuesZeroPlaintext(
        [{ key: 'solid:ext:screen:share:access:abc', value: `{"raw":"${passcode}"}` }],
        [token, passcode],
        'redis-leak',
      ),
    ).toThrow(/疑似残留明文凭据/);
  });

  it('assertWsUrlZeroSessionLeak、assertScreenWsDisabledRejected 与 assertScreenExportSanitized 覆盖边界校验', () => {
    const adminToken = 'adm-secret-session-value';
    expect(() =>
      assertWsUrlZeroSessionLeak(
        'ws://127.0.0.1:28100/admin/ext/screen/ws?ticket=rtkt_abc123',
        adminToken,
        'admin-ws',
        '/admin/ext/screen/ws',
      ),
    ).not.toThrow();

    expect(() =>
      assertWsUrlZeroSessionLeak(
        'ws://127.0.0.1:28100/admin/ext/screen/ws?ticket=rtkt_abc123&satoken-admin=bad',
        adminToken,
        'bad-satoken',
      ),
    ).toThrow(/satoken/);

    expect(() =>
      assertWsUrlZeroSessionLeak(
        `ws://127.0.0.1:28100/admin/ext/screen/ws?ticket=rtkt_abc123&t=${adminToken}`,
        adminToken,
        'leak-admin-token',
      ),
    ).toThrow(/管理员会话令牌/);

    expect(() =>
      assertWsUrlZeroSessionLeak(
        'ws://127.0.0.1:28100/admin/ext/screen/ws?ticket=sat_bad',
        adminToken,
        'bad-prefix',
      ),
    ).toThrow(/rtkt_/);

    expect(() =>
      assertScreenWsDisabledRejected(
        { status: 200, code: EXT_SCREEN_ERROR_CODES.SCREEN_REALTIME_DISABLED },
        'degraded',
      ),
    ).not.toThrow();
    expect(() =>
      assertScreenWsDisabledRejected({ status: 200, code: 200 }, 'degraded'),
    ).toThrow(/117017/);

    const safeExport = {
      format: 'ateng-solid-screen',
      schemaVersion: 1,
      screenName: '导出大屏',
      screenCode: 'export_demo',
      schema: {
        version: 1,
        canvas: { width: 1920, height: 1080, columns: 24 },
        widgets: [{ id: 'w1', x: 0, y: 0, w: 6, h: 4, data: { title: 'KPI' } }],
      },
    };
    expect(() => assertScreenExportSanitized(safeExport, 'export_demo', 'export')).not.toThrow();
    expect(() =>
      assertScreenExportSanitized(
        { ...safeExport, tenantId: '100', shareToken: 'scr_leak' },
        'export_demo',
        'export-leak',
      ),
    ).toThrow(/敏感或租户绑定标识/);

    expect(parseScreenWsFrame('{"event":"screen:metrics","data":{"items":[]}}')).toEqual({
      event: 'screen:metrics',
      data: { items: [] },
    });
    expect(parseScreenWsFrame('invalid-json')).toBeNull();
  });
});
