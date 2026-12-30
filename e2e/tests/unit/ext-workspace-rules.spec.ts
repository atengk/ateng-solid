import { describe, expect, it } from 'vitest';
import {
  EXT_WORKSPACE_CODES,
  EXT_WORKSPACE_EXTENSION_ID,
  EXT_WORKSPACE_RESERVED_MENU_RANGE,
  EXT_WORKSPACE_TABLES,
  assertColleagueCardMasked,
  assertMenuTreeZeroWorkspaceSeed,
  assertSyncChangesStrictlyAscending,
  assertWorkspaceSearchHitCategories,
  formatWorkspaceServerDateTime,
} from '../../src/core/ext-workspace-rules';

/**
 * `ext-workspace` 契约常量、零管理菜单守卫、同事卡片脱敏与单调游标规则离线单元测试（零网络副作用）。
 *
 * @author Ateng
 * @since 2026-12-30
 */

describe('ext-workspace 契约常量完整性', () => {
  it('锁定扩展 ID、3+1 物理表、69000~69999 空白预留号段与 8 项业务错误码', () => {
    expect(EXT_WORKSPACE_EXTENSION_ID).toBe('workspace');
    expect(EXT_WORKSPACE_TABLES).toEqual([
      'ext_ws_note',
      'ext_ws_todo',
      'ext_ws_snippet',
      'ext_ws_sync_cursor',
    ]);
    expect(EXT_WORKSPACE_RESERVED_MENU_RANGE).toEqual({ min: 69000, max: 69999 });
    expect(Object.keys(EXT_WORKSPACE_CODES)).toHaveLength(8);
    expect(EXT_WORKSPACE_CODES.SYNC_CURSOR_INVALID).toBe(130006);
    expect(EXT_WORKSPACE_CODES.COLLEAGUE_NOT_FOUND).toBe(130007);
    expect(EXT_WORKSPACE_CODES.SEARCH_KEYWORD_INVALID).toBe(130008);
  });
});

describe('时间格式化、零菜单种子守卫、脱敏断言与单调游标校验', () => {
  it('输出 yyyy-MM-dd HH:mm:ss 服务端时间字符串', () => {
    const formatted = formatWorkspaceServerDateTime(Date.UTC(2026, 11, 30, 4, 5, 6));
    expect(formatted).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
  });

  it('放行无工作空间菜单树并拦截 69000~69999 或 /ext/workspace 残留', () => {
    expect(() =>
      assertMenuTreeZeroWorkspaceSeed([
        { id: '1000', path: '/system', perms: 'system:view', children: [{ id: '68100', path: '/ext/desktop/releases' }] },
      ]),
    ).not.toThrow();

    expect(() =>
      assertMenuTreeZeroWorkspaceSeed([{ id: '69001', path: '/custom' }]),
    ).toThrow(/69001/);

    expect(() =>
      assertMenuTreeZeroWorkspaceSeed([{ id: '1000', children: [{ id: '1001', path: '/ext/workspace/notes' }] }]),
    ).toThrow(/路由路径/);

    expect(() =>
      assertMenuTreeZeroWorkspaceSeed([{ id: '1000', perms: 'ext:workspace:sync' }]),
    ).toThrow(/权限码/);
  });

  it('严格校验同事通讯录手机号与邮箱脱敏零明文泄漏', () => {
    expect(() =>
      assertColleagueCardMasked(
        { phone: '138****5678', email: 'a****@example.com' },
        { phone: '13812345678', email: 'alice@example.com' },
      ),
    ).not.toThrow();

    expect(() =>
      assertColleagueCardMasked(
        { phone: '13812345678', email: 'a****@example.com' },
        { phone: '13812345678', email: 'alice@example.com' },
      ),
    ).toThrow(/明文手机号 PII 泄漏/);

    expect(() =>
      assertColleagueCardMasked(
        { phone: '138****5678', email: 'alice@example.com' },
        { phone: '13812345678', email: 'alice@example.com' },
      ),
    ).toThrow(/明文电子邮箱 PII 泄漏/);
  });

  it('校验同步变更按 syncSeq 严格递增及聚合检索分类命中', () => {
    expect(() =>
      assertSyncChangesStrictlyAscending([{ syncSeq: '1' }, { syncSeq: '2' }, { syncSeq: 5 }]),
    ).not.toThrow();
    expect(() =>
      assertSyncChangesStrictlyAscending([{ syncSeq: '2' }, { syncSeq: '2' }]),
    ).toThrow(/严格递增/);

    expect(() =>
      assertWorkspaceSearchHitCategories(
        {
          groups: [
            { category: 'COLLEAGUE', hits: [{ id: '1' }] },
            { category: 'WORKSPACE', hits: [{ id: '2' }] },
          ],
          degradedCategories: [],
        },
        ['COLLEAGUE', 'WORKSPACE'],
      ),
    ).not.toThrow();

    expect(() =>
      assertWorkspaceSearchHitCategories(
        { groups: [{ category: 'COLLEAGUE', hits: [{ id: '1' }] }], degradedCategories: ['WORKSPACE'] },
        ['COLLEAGUE'],
      ),
    ).toThrow(/降级分类/);
  });
});
