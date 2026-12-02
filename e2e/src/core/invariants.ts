import type { ConsoleMessage, Page, Response } from '@playwright/test';

/**
 * 运行时零静默异常监控器：捕获未预期浏览器 pageerror、console.error 与 HTTP 5xx 响应，保障交互零隐蔽故障。
 *
 * @author Ateng
 * @since 2026-12-01
 */
export class RuntimeInvariantTracker {
  private readonly pageErrors: string[] = [];
  private readonly consoleErrors: string[] = [];
  private readonly httpFailures: string[] = [];
  private readonly allowedConsolePatterns: RegExp[] = [];
  private readonly allowedHttp5xxPatterns: RegExp[] = [];

  /**
   * 为预期触发前端错误日志的负向用例放行指定控制台匹配模式。
   *
   * @param pattern 允许匹配的控制台报错正则
   */
  allowConsole(pattern: RegExp): void {
    this.allowedConsolePatterns.push(pattern);
  }

  /**
   * 为预期触发服务端异常的负向用例放行指定 URL 匹配模式。
   *
   * @param pattern 允许匹配 5xx 响应 URL 的正则
   */
  allowHttp5xx(pattern: RegExp): void {
    this.allowedHttp5xxPatterns.push(pattern);
  }

  /**
   * 记录页面未捕获运行时异常。
   *
   * @param error 异常实例或错误文案
   */
  recordPageError(error: Error | string): void {
    const message = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
    this.pageErrors.push(message);
  }

  /**
   * 记录浏览器控制台消息（仅当级别为 `error` 且未命中负向放行规则时记入违例）。
   *
   * @param type 控制台消息级别
   * @param text 控制台输出文本
   */
  recordConsole(type: string, text: string): void {
    if (type !== 'error') {
      return;
    }
    if (this.allowedConsolePatterns.some((pattern) => pattern.test(text))) {
      return;
    }
    this.consoleErrors.push(text);
  }

  /**
   * 记录 HTTP 响应状态（仅当状态码 `>= 500` 且未命中负向放行规则时记入违例）。
   *
   * @param resp 响应摘要对象
   */
  recordHttpResponse(resp: { url: string; status: number; method?: string }): void {
    if (resp.status < 500) {
      return;
    }
    if (this.allowedHttp5xxPatterns.some((pattern) => pattern.test(resp.url))) {
      return;
    }
    const prefix = resp.method ? `${resp.method} ` : '';
    this.httpFailures.push(`${prefix}${resp.url} -> HTTP ${resp.status}`);
  }

  /**
   * 绑定至 Playwright {@link Page} 实例，并在用例结束时返回解绑函数。
   *
   * @param page Playwright 页面对象
   * @return 取消监听清理函数
   */
  attachToPage(page: Page): () => void {
    const onPageError = (err: Error) => this.recordPageError(err);
    const onConsole = (msg: ConsoleMessage) => this.recordConsole(msg.type(), msg.text());
    const onResponse = (response: Response) => {
      this.recordHttpResponse({
        url: response.url(),
        status: response.status(),
        method: response.request().method(),
      });
    };

    page.on('pageerror', onPageError);
    page.on('console', onConsole);
    page.on('response', onResponse);

    return () => {
      page.off('pageerror', onPageError);
      page.off('console', onConsole);
      page.off('response', onResponse);
    };
  }

  /**
   * 断言测试期间未发生任何未预期脚本异常、控制台错误或服务端 5xx。
   *
   * @throws {Error} 存在任一运行时不变量违例时抛出结构化详情
   */
  assertClean(): void {
    const sections: string[] = [];
    if (this.pageErrors.length > 0) {
      sections.push(`[PageErrors]\n- ${this.pageErrors.join('\n- ')}`);
    }
    if (this.consoleErrors.length > 0) {
      sections.push(`[ConsoleErrors]\n- ${this.consoleErrors.join('\n- ')}`);
    }
    if (this.httpFailures.length > 0) {
      sections.push(`[Http5xx]\n- ${this.httpFailures.join('\n- ')}`);
    }
    if (sections.length > 0) {
      throw new Error(`运行时零异常守卫失败：\n${sections.join('\n')}`);
    }
  }
}
