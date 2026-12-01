import { describe, expect, it } from 'vitest';
import { RuntimeInvariantTracker } from '../../src/core/invariants';

/**
 * 运行时零静默异常守卫纯单元测试（覆盖未预期 pageerror、console.error、HTTP 5xx 捕获与负向放行）。
 *
 * @author Ateng
 * @since 2026-12-01
 */
describe('runtime invariant tracker', () => {
  it('passes when only non-error console messages and <500 HTTP responses occur', () => {
    const tracker = new RuntimeInvariantTracker();
    tracker.recordConsole('info', 'ready');
    tracker.recordConsole('warning', 'non-blocking warning');
    tracker.recordHttpResponse({ url: 'http://localhost:28100/admin/auth/login', status: 200 });
    tracker.recordHttpResponse({ url: 'http://localhost:28100/admin/system/enums', status: 401 });

    expect(() => tracker.assertClean()).not.toThrow();
  });

  it('fails immediately on unexpected pageerror, console.error, or HTTP 5xx', () => {
    const tracker = new RuntimeInvariantTracker();
    tracker.recordPageError(new Error('Uncaught TypeError: Cannot read properties of null'));
    tracker.recordConsole('error', 'Failed to mount route');
    tracker.recordHttpResponse({ url: 'http://localhost:28100/admin/auth/info', status: 502 });

    expect(() => tracker.assertClean()).toThrow(/Uncaught TypeError/);
    expect(() => tracker.assertClean()).toThrow(/Failed to mount route/);
    expect(() => tracker.assertClean()).toThrow(/502/);
  });

  it('supports scoped allowlist only for intentional negative scenarios', () => {
    const tracker = new RuntimeInvariantTracker();
    tracker.allowConsole(/expected-negative-console/);
    tracker.allowHttp5xx(/\/admin\/fault-test/);

    tracker.recordConsole('error', 'expected-negative-console message');
    tracker.recordHttpResponse({ url: 'http://localhost:28100/admin/fault-test', status: 500 });
    expect(() => tracker.assertClean()).not.toThrow();

    tracker.recordHttpResponse({ url: 'http://localhost:28100/admin/system/user', status: 500 });
    expect(() => tracker.assertClean()).toThrow(/\/admin\/system\/user/);
  });
});
