import { describe, expect, it } from 'vitest';
import {
  assertAdminProfileExcludesNotice,
  assertAdminProfileExtNoticeOn,
  assertMenuTreeExcludesExtNotice,
  assertMenuTreeHasExtNotice,
  assertNoticeBizUrlRejected,
  assertNoticeSseForbidden,
  formatServerDateTime,
  parseSseEventFrames,
} from '../../src/core/ext-notice-rules';

/**
 * ext-notice 扩展纯领域断言与 SSE 帧解析单元测试（TDD）。
 *
 * @author Ateng
 * @since 2026-12-05
 */

describe('ext-notice domain rules & SSE frame parser', () => {
  it('validates enabledExtensions and menu route presence/absence around notice entitlement', () => {
    expect(() =>
      assertAdminProfileExtNoticeOn({ enabledExtensions: ['notice'] }, '超管开启态'),
    ).not.toThrow();
    expect(() =>
      assertAdminProfileExtNoticeOn({ enabledExtensions: ['file'] }, '未开通知态'),
    ).toThrow(/notice/);

    expect(() =>
      assertAdminProfileExcludesNotice({ enabledExtensions: ['file'] }, '未开通知态'),
    ).not.toThrow();
    expect(() =>
      assertAdminProfileExcludesNotice({ enabledExtensions: ['file', 'notice'] }, '越权通知态'),
    ).toThrow(/notice/);

    const routesWithNotice = [
      {
        id: '2000',
        menuType: 'M',
        title: '系统工具',
        path: '/system',
        children: [
          {
            id: '52000',
            menuType: 'C',
            title: '通知公告',
            path: '/ext/notice',
            component: 'ext/notice/index',
          },
        ],
      },
    ];
    const routesWithoutNotice = [
      {
        id: '1000',
        menuType: 'M',
        title: '系统管理',
        path: '/system',
        children: [{ id: '1100', menuType: 'C', title: '用户管理', path: 'user' }],
      },
    ];

    expect(() => assertMenuTreeHasExtNotice(routesWithNotice, '已授权租户')).not.toThrow();
    expect(() => assertMenuTreeHasExtNotice(routesWithoutNotice, '未授权租户')).toThrow(
      /\/ext\/notice/,
    );
    expect(() => assertMenuTreeExcludesExtNotice(routesWithoutNotice, '未授权租户')).not.toThrow();
    expect(() => assertMenuTreeExcludesExtNotice(routesWithNotice, '越权泄漏')).toThrow(
      /\/ext\/notice/,
    );
  });

  it('validates 111005 bizUrl rejection and 111009 SSE forbidden contracts', () => {
    expect(() =>
      assertNoticeBizUrlRejected({ status: 400, code: 111005, msg: '非法跳转' }, '外链拦截'),
    ).not.toThrow();
    expect(() =>
      assertNoticeBizUrlRejected({ status: 200, code: 111005, msg: '非法跳转' }, '外链拦截'),
    ).not.toThrow();
    expect(() =>
      assertNoticeBizUrlRejected({ status: 200, code: 200, msg: 'ok' }, '未拦截'),
    ).toThrow(/111005/);

    expect(() =>
      assertNoticeSseForbidden({ status: 403, code: 111009, msg: '禁止访问' }, 'SSE禁入'),
    ).not.toThrow();
    expect(() =>
      assertNoticeSseForbidden({ status: 200, code: 111009, msg: '禁止访问' }, 'SSE禁入'),
    ).not.toThrow();
    expect(() =>
      assertNoticeSseForbidden({ status: 200, code: 404, msg: '请求资源不存在' }, 'SSE未挂载'),
    ).not.toThrow();
    expect(() =>
      assertNoticeSseForbidden({ status: 200, code: 200, msg: 'ok' }, 'SSE未拦截'),
    ).toThrow(/111009/);
  });

  it('parses SSE event/data frames and formats yyyy-MM-dd HH:mm:ss timestamps cleanly', () => {
    const rawStream = [
      ':keepalive',
      '',
      'id: evt-1',
      'event: notice.unread_changed',
      'data: {"eventType":"notice.unread_changed","unreadCount":3,"noticeId":"1901"}',
      '',
      'event: notice.revoked',
      'data: {"eventType":"notice.revoked","noticeId":"1901"}',
      '',
    ].join('\n');

    const frames = parseSseEventFrames(rawStream);
    expect(frames).toHaveLength(2);
    expect(frames[0]).toEqual({
      id: 'evt-1',
      event: 'notice.unread_changed',
      dataRaw: '{"eventType":"notice.unread_changed","unreadCount":3,"noticeId":"1901"}',
      dataJson: { eventType: 'notice.unread_changed', unreadCount: 3, noticeId: '1901' },
    });
    expect(frames[1]).toEqual({
      id: undefined,
      event: 'notice.revoked',
      dataRaw: '{"eventType":"notice.revoked","noticeId":"1901"}',
      dataJson: { eventType: 'notice.revoked', noticeId: '1901' },
    });

    const sampleDate = new Date(2026, 11, 5, 8, 9, 4);
    expect(formatServerDateTime(sampleDate)).toBe('2026-12-05 08:09:04');
  });
});
