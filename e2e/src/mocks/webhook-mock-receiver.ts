import fs from 'node:fs';
import http, { type IncomingMessage, type ServerResponse } from 'node:http';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

/**
 * 本地零后门可控 Webhook Mock Receiver 服务：
 * 支持按端点路径动态配置返回 `200` / `500` / `302` 重定向响应、完整采集入站请求原始字节与签名头（`X-Webhook-*`），
 * 供全栈双驱动黑盒 E2E 与单元测试完成真实 HMAC-SHA256 验签、SSRF 重定向拦截、死信重放与熔断闭环验证。
 *
 * @author Ateng
 * @since 2026-12-12
 */

export interface WebhookMockRouteRule {
  path: string;
  status: number;
  body?: string;
  contentType?: string;
  location?: string;
  delayMs?: number;
}

export interface CapturedWebhookRequest {
  id: number;
  receivedAt: string;
  method: string;
  path: string;
  headers: Record<string, string>;
  rawBody: string;
  rawBodyBase64: string;
  parsedBody: unknown | null;
  respondedStatus: number;
}

export interface StartWebhookMockReceiverOptions {
  host?: string;
  port?: number;
}

export interface WebhookMockRequestFilter {
  path?: string;
  eventType?: string;
  afterId?: number;
}

export interface WebhookMockResetOptions {
  resetRoutes?: boolean;
}

export interface WebhookMockReceiverHandle {
  readonly baseUrl: string;
  readonly host: string;
  readonly port: number;
  setRoute(rule: WebhookMockRouteRule): void;
  clearRoutes(): void;
  getRequests(filter?: WebhookMockRequestFilter): CapturedWebhookRequest[];
  reset(options?: WebhookMockResetOptions): void;
  close(): Promise<void>;
}

const DEFAULT_HOST = '127.0.0.1';
const MAX_BODY_BYTES = 1024 * 1024;
const DEFAULT_JSON_BODY = '{"ok":true}';
const DEFAULT_ERROR_BODY = '{"error":"mock_webhook_receiver_error"}';

function normalizeRoutePath(rawPath: string): string {
  const trimmed = rawPath.trim();
  if (!trimmed) {
    return '/';
  }
  const qIndex = trimmed.indexOf('?');
  const pathOnly = qIndex >= 0 ? trimmed.slice(0, qIndex) : trimmed;
  return pathOnly.startsWith('/') ? pathOnly : `/${pathOnly}`;
}

function normalizeHeaders(rawHeaders: IncomingMessage['headers']): Record<string, string> {
  const normalized: Record<string, string> = {};
  for (const [key, value] of Object.entries(rawHeaders)) {
    if (typeof value === 'string') {
      normalized[key.toLowerCase()] = value;
    } else if (Array.isArray(value)) {
      normalized[key.toLowerCase()] = value.join(', ');
    }
  }
  return normalized;
}

function sendJson(res: ServerResponse, statusCode: number, body: unknown): void {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(body));
}

async function readRequestBodyBuffer(
  req: IncomingMessage,
  maxBytes = MAX_BODY_BYTES,
): Promise<Buffer> {
  return new Promise<Buffer>((resolve, reject) => {
    const chunks: Buffer[] = [];
    let totalBytes = 0;

    req.on('data', (chunk: Buffer) => {
      totalBytes += chunk.length;
      if (totalBytes > maxBytes) {
        reject(new Error(`Request body exceeds limit (${maxBytes} bytes)`));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function tryParseJson(rawBody: string): unknown | null {
  if (!rawBody.trim()) {
    return null;
  }
  try {
    return JSON.parse(rawBody) as unknown;
  } catch {
    return null;
  }
}

function extractEventType(parsedBody: unknown | null): string | undefined {
  if (parsedBody && typeof parsedBody === 'object' && !Array.isArray(parsedBody)) {
    const candidate = (parsedBody as Record<string, unknown>).eventType;
    return typeof candidate === 'string' ? candidate : undefined;
  }
  return undefined;
}

function sleepMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * 启动本地零后门可控 Webhook Mock Receiver HTTP 服务。
 *
 * @param options 可选监听主机（默认 `127.0.0.1`）与端口（默认 `0` 随机空闲端口）
 * @return 已就绪的 {@link WebhookMockReceiverHandle} 控制句柄
 */
export async function startWebhookMockReceiver(
  options: StartWebhookMockReceiverOptions = {},
): Promise<WebhookMockReceiverHandle> {
  const host = options.host?.trim() || DEFAULT_HOST;
  const requestedPort = options.port ?? 0;

  const routes = new Map<string, WebhookMockRouteRule>();
  const capturedRequests: CapturedWebhookRequest[] = [];
  let nextRequestId = 1;

  const setRouteRule = (rule: WebhookMockRouteRule): void => {
    const normalizedPath = normalizeRoutePath(rule.path);
    routes.set(normalizedPath, {
      ...rule,
      path: normalizedPath,
    });
  };

  const filterRequests = (filter: WebhookMockRequestFilter = {}): CapturedWebhookRequest[] => {
    const normalizedFilterPath = filter.path ? normalizeRoutePath(filter.path) : undefined;
    return capturedRequests.filter((item) => {
      if (filter.afterId !== undefined && item.id <= filter.afterId) {
        return false;
      }
      if (normalizedFilterPath && item.path !== normalizedFilterPath) {
        return false;
      }
      if (filter.eventType && extractEventType(item.parsedBody) !== filter.eventType) {
        return false;
      }
      return true;
    });
  };

  const resetState = (resetOptions: WebhookMockResetOptions = {}): void => {
    capturedRequests.length = 0;
    if (resetOptions.resetRoutes) {
      routes.clear();
    }
  };

  const handleRequest = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const reqUrl = new URL(req.url || '/', `http://${host}`);
    const pathname = normalizeRoutePath(reqUrl.pathname);
    const method = (req.method || 'GET').toUpperCase();

    // 1. 测试夹具控制端点（仅处理 /__mock/*，不写入业务投递采集记录）
    if (pathname === '/__mock/health' && method === 'GET') {
      sendJson(res, 200, { ok: true });
      return;
    }

    if (pathname === '/__mock/routes' && method === 'POST') {
      const rawBuf = await readRequestBodyBuffer(req);
      const parsed = JSON.parse(rawBuf.toString('utf8') || '{}') as
        | WebhookMockRouteRule
        | { rules?: WebhookMockRouteRule[] };
      if ('rules' in parsed && Array.isArray(parsed.rules)) {
        for (const item of parsed.rules) {
          if (item && typeof item.path === 'string' && typeof item.status === 'number') {
            setRouteRule(item);
          }
        }
      } else {
        const single = parsed as WebhookMockRouteRule;
        if (!single || typeof single.path !== 'string' || typeof single.status !== 'number') {
          sendJson(res, 400, { error: 'invalid_route_rule' });
          return;
        }
        setRouteRule(single);
      }
      sendJson(res, 200, { ok: true, routeCount: routes.size });
      return;
    }

    if (pathname === '/__mock/requests' && method === 'GET') {
      const pathParam = reqUrl.searchParams.get('path') ?? undefined;
      const eventTypeParam = reqUrl.searchParams.get('eventType') ?? undefined;
      const afterIdRaw = reqUrl.searchParams.get('afterId');
      const afterId =
        afterIdRaw !== null && afterIdRaw !== '' && Number.isFinite(Number(afterIdRaw))
          ? Number(afterIdRaw)
          : undefined;
      const matched = filterRequests({
        path: pathParam,
        eventType: eventTypeParam,
        afterId,
      });
      sendJson(res, 200, { requests: matched });
      return;
    }

    if (pathname === '/__mock/reset' && method === 'POST') {
      const rawBuf = await readRequestBodyBuffer(req);
      let resetRoutes = false;
      if (rawBuf.length > 0) {
        const parsed = tryParseJson(rawBuf.toString('utf8'));
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          resetRoutes = (parsed as Record<string, unknown>).resetRoutes === true;
        }
      }
      resetState({ resetRoutes });
      sendJson(res, 200, { ok: true });
      return;
    }

    // 2. 普通 Webhook 投递端点：完整读取原始请求字节、解析 JSON 信封、写入采集列表并按动态规则响应
    const bodyBuffer = await readRequestBodyBuffer(req);
    const rawBody = bodyBuffer.toString('utf8');
    const rule = routes.get(pathname) ?? {
      path: pathname,
      status: 200,
      body: DEFAULT_JSON_BODY,
      contentType: 'application/json; charset=utf-8',
    };

    const captured: CapturedWebhookRequest = {
      id: nextRequestId,
      receivedAt: new Date().toISOString(),
      method,
      path: pathname,
      headers: normalizeHeaders(req.headers),
      rawBody,
      rawBodyBase64: bodyBuffer.toString('base64'),
      parsedBody: tryParseJson(rawBody),
      respondedStatus: rule.status,
    };
    nextRequestId += 1;
    capturedRequests.push(captured);

    if (rule.delayMs !== undefined && rule.delayMs > 0) {
      await sleepMs(rule.delayMs);
    }

    res.setHeader('Cache-Control', 'no-store');
    if (rule.status >= 300 && rule.status < 400) {
      res.statusCode = rule.status;
      res.setHeader('Location', rule.location?.trim() || 'http://127.0.0.1/');
      res.end();
      return;
    }

    res.statusCode = rule.status;
    res.setHeader('Content-Type', rule.contentType?.trim() || 'application/json; charset=utf-8');
    const fallbackBody =
      rule.status >= 200 && rule.status < 300 ? DEFAULT_JSON_BODY : DEFAULT_ERROR_BODY;
    res.end(rule.body ?? fallbackBody);
  };

  const server = http.createServer((req, res) => {
    void handleRequest(req, res).catch((err: unknown) => {
      if (!res.headersSent) {
        sendJson(res, 500, {
          error: 'mock_receiver_internal_error',
          message: err instanceof Error ? err.message : String(err),
        });
      } else {
        res.end();
      }
    });
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(requestedPort, host, () => {
      server.off('error', reject);
      resolve();
    });
  });

  const addr = server.address();
  if (!addr || typeof addr === 'string') {
    server.close();
    throw new Error('Failed to bind Webhook Mock Receiver TCP port');
  }
  const actualPort = addr.port;
  const baseUrl = `http://${host}:${actualPort}`;

  return {
    baseUrl,
    host,
    port: actualPort,
    setRoute: setRouteRule,
    clearRoutes(): void {
      routes.clear();
    },
    getRequests(filter?: WebhookMockRequestFilter): CapturedWebhookRequest[] {
      return filterRequests(filter).map((item) => ({
        ...item,
        headers: { ...item.headers },
      }));
    },
    reset: resetState,
    async close(): Promise<void> {
      server.closeAllConnections?.();
      await new Promise<void>((resolve) => {
        server.close(() => resolve());
      });
    },
  };
}

/**
 * 本地/独立进程运行的 Webhook Mock Receiver HTTP 控制客户端。
 */
export class WebhookMockReceiverClient {
  readonly baseUrl: string;

  /**
   * 构造 Webhook Mock Receiver 控制客户端。
   *
   * @param baseUrl 接收器根地址（如 `http://127.0.0.1:45678`）
   */
  constructor(baseUrl: string) {
    this.baseUrl = baseUrl.replace(/\/+$/, '');
  }

  /**
   * 动态设置指定路径的 Mock 响应规则（支持 `200` / `500` / `302` + `location`）。
   *
   * @param rule 目标路径响应规则
   */
  async setRoute(rule: WebhookMockRouteRule): Promise<void> {
    const resp = await fetch(`${this.baseUrl}/__mock/routes`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(rule),
      signal: AbortSignal.timeout(10_000),
    });
    if (!resp.ok) {
      throw new Error(`WebhookMockReceiver setRoute 失败: HTTP ${resp.status}`);
    }
  }

  /**
   * 拉取已采集到的 Webhook 请求历史。
   *
   * @param filter 可选路径、事件类型与增量游标过滤条件
   * @return 匹配的请求列表
   */
  async getRequests(filter: WebhookMockRequestFilter = {}): Promise<CapturedWebhookRequest[]> {
    const url = new URL(`${this.baseUrl}/__mock/requests`);
    if (filter.path) {
      url.searchParams.set('path', filter.path);
    }
    if (filter.eventType) {
      url.searchParams.set('eventType', filter.eventType);
    }
    if (filter.afterId !== undefined) {
      url.searchParams.set('afterId', String(filter.afterId));
    }
    const resp = await fetch(url, {
      method: 'GET',
      signal: AbortSignal.timeout(10_000),
    });
    if (!resp.ok) {
      throw new Error(`WebhookMockReceiver getRequests 失败: HTTP ${resp.status}`);
    }
    const payload = (await resp.json()) as { requests?: CapturedWebhookRequest[] };
    return Array.isArray(payload.requests) ? payload.requests : [];
  }

  /**
   * 清空已采集请求记录（可选同步重置自定义路由规则）。
   *
   * @param options 重置选项
   */
  async reset(options: WebhookMockResetOptions = {}): Promise<void> {
    const resp = await fetch(`${this.baseUrl}/__mock/reset`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(options),
      signal: AbortSignal.timeout(10_000),
    });
    if (!resp.ok) {
      throw new Error(`WebhookMockReceiver reset 失败: HTTP ${resp.status}`);
    }
  }

  /**
   * 轮询等待直到匹配条件的 Webhook 请求到达本地接收器。
   *
   * @param predicate 请求匹配断言
   * @param options   超时、间隔、过滤条件与可读报错描述
   * @return 命中的第一条采集请求
   */
  async waitForRequest(
    predicate: (req: CapturedWebhookRequest) => boolean,
    options: {
      timeoutMs?: number;
      intervalMs?: number;
      path?: string;
      eventType?: string;
      afterId?: number;
      description?: string;
    } = {},
  ): Promise<CapturedWebhookRequest> {
    const timeoutMs = options.timeoutMs ?? 15_000;
    const intervalMs = options.intervalMs ?? 200;
    const deadline = Date.now() + timeoutMs;

    while (Date.now() <= deadline) {
      const requests = await this.getRequests({
        path: options.path,
        eventType: options.eventType,
        afterId: options.afterId,
      });
      const matched = requests.find(predicate);
      if (matched) {
        return matched;
      }
      await sleepMs(intervalMs);
    }

    throw new Error(
      options.description ||
        `等待本地 Webhook Mock Receiver 收到匹配请求超时 (${timeoutMs}ms, path=${options.path ?? '*'}, eventType=${options.eventType ?? '*'})`,
    );
  }
}

function printCliHelp(): void {
  process.stdout.write(
    [
      '用法: node e2e/src/mocks/webhook-mock-receiver.ts [选项]',
      '',
      '选项:',
      '  --host <host>         监听主机地址（默认 127.0.0.1）',
      '  --port <port>         监听端口（默认 0 自动分配空闲端口）',
      '  --ready-file <path>   原子写入就绪 JSON ({ baseUrl, host, port }) 的文件路径',
      '  -h, --help            显示本帮助信息并退出',
      '',
    ].join('\n'),
  );
}

function parseCliFlags(argv: string[]): Record<string, string> {
  const result: Record<string, string> = {};
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i] ?? '';
    if (token === '-h' || token === '--help') {
      result.help = 'true';
      continue;
    }
    if (!token.startsWith('--')) {
      continue;
    }
    const eqIndex = token.indexOf('=');
    if (eqIndex > 2) {
      result[token.slice(2, eqIndex)] = token.slice(eqIndex + 1);
      continue;
    }
    const key = token.slice(2);
    const nextToken = argv[i + 1];
    if (nextToken !== undefined && !nextToken.startsWith('--')) {
      result[key] = nextToken;
      i += 1;
    } else {
      result[key] = 'true';
    }
  }
  return result;
}

async function runCli(argv: string[]): Promise<void> {
  const flags = parseCliFlags(argv);
  if (flags.help === 'true') {
    printCliHelp();
    process.exit(0);
    return;
  }

  const host = flags.host || DEFAULT_HOST;
  const rawPort = flags.port ? Number.parseInt(flags.port, 10) : 0;
  const port = Number.isFinite(rawPort) && rawPort >= 0 ? rawPort : 0;
  const readyFile = flags['ready-file'] || '';

  const handle = await startWebhookMockReceiver({ host, port });

  if (readyFile) {
    const absReady = path.resolve(readyFile);
    fs.mkdirSync(path.dirname(absReady), { recursive: true });
    const tmpReady = `${absReady}.tmp`;
    fs.writeFileSync(
      tmpReady,
      JSON.stringify({
        baseUrl: handle.baseUrl,
        host: handle.host,
        port: handle.port,
      }),
      'utf8',
    );
    fs.renameSync(tmpReady, absReady);
  }

  process.stdout.write(`Webhook Mock Receiver ready on ${handle.baseUrl}\n`);

  const shutdown = (): void => {
    void handle.close().finally(() => {
      process.exit(0);
    });
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

const isEntrypoint =
  process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isEntrypoint) {
  void runCli(process.argv.slice(2));
}
