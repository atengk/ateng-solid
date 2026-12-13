import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import http, { type IncomingMessage, type ServerResponse } from 'node:http';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

/**
 * `ext-message` 独立可控群机器人 Webhook Mock 接收器：
 * 在本机回环端口承接企微 / 钉钉 / 飞书真实出站 HTTP 请求，按路径记录请求体、加签查询参数与请求头，
 * 并支持动态注入 `500 -> 200` 响应以完成黑盒失败入账与不可变重发闭环验证（严禁依赖外网）。
 *
 * @author Ateng
 * @since 2026-12-13
 */

export interface RecordedMessageWebhookRequest {
  id: string;
  method: string;
  path: string;
  fullUrl: string;
  query: Record<string, string>;
  headers: Record<string, string>;
  rawBody: string;
  jsonBody: Record<string, unknown> | null;
  receivedAtMs: number;
}

export interface MessageWebhookRouteBehavior {
  /** 匹配的目标路径前缀；缺省或空串匹配所有非 `/__mock/` 出站回调 */
  pathPrefix?: string;
  /** 拟返回的 HTTP 状态码（如 500 制造投递失败，200 恢复成功） */
  statusCode: number;
  /** 可选自定义 JSON 响应体 */
  body?: Record<string, unknown>;
  /** 可选剩余生效次数；缺省表示持续生效直至显式重置或切换 */
  remainingCount?: number;
}

export interface MessageWebhookHealthResponse {
  ok: boolean;
  baseUrl: string;
  port: number;
  recordedCount: number;
}

export interface MessageWebhookMockHandle {
  baseUrl: string;
  port: number;
  close: () => Promise<void>;
}

const DEFAULT_SUCCESS_BODY: Record<string, unknown> = {
  errcode: 0,
  errmsg: 'ok',
  code: 0,
  msg: 'success',
  StatusCode: 0,
  StatusMessage: 'success',
};

function normalizeHeaders(raw: IncomingMessage['headers']): Record<string, string> {
  const result: Record<string, string> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (typeof value === 'string') {
      result[key.toLowerCase()] = value;
    } else if (Array.isArray(value)) {
      result[key.toLowerCase()] = value.join(', ');
    }
  }
  return result;
}

function readRequestBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer | string) => {
      chunks.push(typeof chunk === 'string' ? Buffer.from(chunk, 'utf8') : chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function parseJsonObject(raw: string): Record<string, unknown> | null {
  const trimmed = raw.trim();
  if (!trimmed.startsWith('{')) {
    return null;
  }
  try {
    const parsed: unknown = JSON.parse(trimmed);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
    return null;
  } catch {
    return null;
  }
}

function sendJson(res: ServerResponse, statusCode: number, payload: unknown): void {
  const json = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': String(Buffer.byteLength(json, 'utf8')),
  });
  res.end(json);
}

/**
 * 启动本地独立 `ext-message` Webhook Mock HTTP 服务。
 *
 * @param options 可选监听主机（默认 `127.0.0.1`）与端口（默认 `0` 随机分配）
 * @return 可用于获取基地址及优雅关闭的 Mock 服务句柄
 */
export async function startMessageWebhookMockServer(options?: {
  host?: string;
  port?: number;
}): Promise<MessageWebhookMockHandle> {
  const host = options?.host ?? '127.0.0.1';
  const requestedPort = options?.port ?? 0;

  const recordedRequests: RecordedMessageWebhookRequest[] = [];
  let activeBehaviors: MessageWebhookRouteBehavior[] = [];
  let resolvedBaseUrl = '';
  let resolvedPort = 0;

  const consumeMatchingBehavior = (path: string): MessageWebhookRouteBehavior | null => {
    for (let i = 0; i < activeBehaviors.length; i += 1) {
      const rule = activeBehaviors[i];
      if (!rule) {
        continue;
      }
      const prefix = rule.pathPrefix?.trim() ?? '';
      if (prefix && !path.startsWith(prefix)) {
        continue;
      }
      if (rule.remainingCount !== undefined) {
        rule.remainingCount -= 1;
        if (rule.remainingCount <= 0) {
          activeBehaviors.splice(i, 1);
        }
      }
      return rule;
    }
    return null;
  };

  const server = http.createServer(async (req, res) => {
    try {
      const method = (req.method ?? 'GET').toUpperCase();
      const rawUrl = req.url ?? '/';
      const parsedUrl = new URL(rawUrl, resolvedBaseUrl || `http://${host}`);
      const reqPath = parsedUrl.pathname;

      if (reqPath === '/__mock/health' && method === 'GET') {
        sendJson(res, 200, {
          ok: true,
          baseUrl: resolvedBaseUrl,
          port: resolvedPort,
          recordedCount: recordedRequests.length,
        } satisfies MessageWebhookHealthResponse);
        return;
      }

      if (reqPath === '/__mock/requests' && method === 'GET') {
        const pathPrefix = parsedUrl.searchParams.get('pathPrefix')?.trim() ?? '';
        const filtered = pathPrefix
          ? recordedRequests.filter((item) => item.path.startsWith(pathPrefix))
          : recordedRequests;
        sendJson(res, 200, {
          requests: filtered,
          total: filtered.length,
        });
        return;
      }

      if (reqPath === '/__mock/reset' && method === 'POST') {
        recordedRequests.length = 0;
        activeBehaviors = [];
        sendJson(res, 200, { ok: true });
        return;
      }

      if (reqPath === '/__mock/behavior' && method === 'POST') {
        const bodyRaw = await readRequestBody(req);
        const bodyJson = parseJsonObject(bodyRaw) ?? {};
        if (Array.isArray(bodyJson['behaviors'])) {
          activeBehaviors = (bodyJson['behaviors'] as unknown[])
            .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
            .map((item) => ({
              pathPrefix: typeof item['pathPrefix'] === 'string' ? item['pathPrefix'] : undefined,
              statusCode: typeof item['statusCode'] === 'number' ? item['statusCode'] : 200,
              body:
                item['body'] && typeof item['body'] === 'object' && !Array.isArray(item['body'])
                  ? (item['body'] as Record<string, unknown>)
                  : undefined,
              remainingCount:
                typeof item['remainingCount'] === 'number' ? item['remainingCount'] : undefined,
            }));
        } else {
          const statusCode =
            typeof bodyJson['statusCode'] === 'number' ? bodyJson['statusCode'] : 200;
          const pathPrefix =
            typeof bodyJson['pathPrefix'] === 'string' ? bodyJson['pathPrefix'] : undefined;
          const customBody =
            bodyJson['body'] &&
            typeof bodyJson['body'] === 'object' &&
            !Array.isArray(bodyJson['body'])
              ? (bodyJson['body'] as Record<string, unknown>)
              : undefined;
          const remainingCount =
            typeof bodyJson['remainingCount'] === 'number'
              ? bodyJson['remainingCount']
              : undefined;

          if (statusCode === 200 && !customBody && !pathPrefix) {
            activeBehaviors = [];
          } else {
            activeBehaviors = [
              {
                pathPrefix,
                statusCode,
                body: customBody,
                remainingCount,
              },
            ];
          }
        }
        sendJson(res, 200, { ok: true, behaviorCount: activeBehaviors.length });
        return;
      }

      const rawBody = await readRequestBody(req);
      const query: Record<string, string> = {};
      for (const [k, v] of parsedUrl.searchParams.entries()) {
        query[k] = v;
      }

      recordedRequests.push({
        id: randomUUID(),
        method,
        path: reqPath,
        fullUrl: parsedUrl.toString(),
        query,
        headers: normalizeHeaders(req.headers),
        rawBody,
        jsonBody: parseJsonObject(rawBody),
        receivedAtMs: Date.now(),
      });

      const behavior = consumeMatchingBehavior(reqPath);
      const statusCode = behavior?.statusCode ?? 200;
      const responseBody =
        behavior?.body ??
        (statusCode >= 400
          ? {
              errcode: statusCode,
              errmsg: `mock webhook rejected with HTTP ${statusCode}`,
              code: statusCode,
              msg: `mock webhook rejected with HTTP ${statusCode}`,
              StatusCode: statusCode,
              StatusMessage: `mock webhook rejected with HTTP ${statusCode}`,
            }
          : DEFAULT_SUCCESS_BODY);

      sendJson(res, statusCode, responseBody);
    } catch (error) {
      sendJson(res, 500, {
        errcode: 500,
        errmsg: error instanceof Error ? error.message : String(error),
      });
    }
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(requestedPort, host, () => {
      server.off('error', reject);
      const addr = server.address();
      if (!addr || typeof addr === 'string') {
        reject(new Error('无法解析 MessageWebhookMockServer 监听地址'));
        return;
      }
      resolvedPort = addr.port;
      resolvedBaseUrl = `http://${host}:${resolvedPort}`;
      resolve();
    });
  });

  return {
    baseUrl: resolvedBaseUrl,
    port: resolvedPort,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((err) => {
          if (err) {
            reject(err);
            return;
          }
          resolve();
        });
      }),
  };
}

/**
 * `ext-message` Mock Receiver HTTP 控制客户端：
 * 统一兼容 `scripts/solid.sh` 注入的外部 `E2E_MESSAGE_WEBHOOK_MOCK_URL` 与测试进程内嵌启动的服务实例。
 */
export class MessageWebhookMockReceiverClient {
  readonly baseUrl: string;
  private readonly ownedServer?: MessageWebhookMockHandle;

  constructor(baseUrl: string, ownedServer?: MessageWebhookMockHandle) {
    this.baseUrl = baseUrl.replace(/\/+$/, '');
    this.ownedServer = ownedServer;
  }

  /**
   * 构造供群机器人渠道配置的本地 Webhook URL（含可选路径前缀以区分不同测试租户或渠道）。
   *
   * @param routePath 路径片段（如 `/dingtalk/bot-1`）
   * @return 完整 `http://127.0.0.1:<port>/...` Webhook 地址
   */
  buildWebhookUrl(routePath: string): string {
    const cleanPath = routePath.startsWith('/') ? routePath : `/${routePath}`;
    return `${this.baseUrl}${cleanPath}`;
  }

  async health(): Promise<MessageWebhookHealthResponse> {
    const resp = await fetch(`${this.baseUrl}/__mock/health`);
    if (!resp.ok) {
      throw new Error(`Mock health check failed with HTTP ${resp.status}`);
    }
    return (await resp.json()) as MessageWebhookHealthResponse;
  }

  async reset(): Promise<void> {
    const resp = await fetch(`${this.baseUrl}/__mock/reset`, { method: 'POST' });
    if (!resp.ok) {
      throw new Error(`Mock reset failed with HTTP ${resp.status}`);
    }
  }

  async setBehavior(behavior: MessageWebhookRouteBehavior): Promise<void> {
    const resp = await fetch(`${this.baseUrl}/__mock/behavior`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(behavior),
    });
    if (!resp.ok) {
      throw new Error(`Mock setBehavior failed with HTTP ${resp.status}`);
    }
  }

  async restoreSuccess(pathPrefix?: string): Promise<void> {
    await this.setBehavior({ pathPrefix, statusCode: 200 });
  }

  async getRequests(pathPrefix?: string): Promise<RecordedMessageWebhookRequest[]> {
    const url = new URL(`${this.baseUrl}/__mock/requests`);
    if (pathPrefix) {
      url.searchParams.set('pathPrefix', pathPrefix);
    }
    const resp = await fetch(url.toString());
    if (!resp.ok) {
      throw new Error(`Mock getRequests failed with HTTP ${resp.status}`);
    }
    const data = (await resp.json()) as { requests?: RecordedMessageWebhookRequest[] };
    return Array.isArray(data.requests) ? data.requests : [];
  }

  async waitForRequests(
    expectedCount: number,
    options?: {
      pathPrefix?: string;
      predicate?: (req: RecordedMessageWebhookRequest) => boolean;
      timeoutMs?: number;
      pollIntervalMs?: number;
    },
  ): Promise<RecordedMessageWebhookRequest[]> {
    const timeoutMs = options?.timeoutMs ?? 15_000;
    const pollIntervalMs = options?.pollIntervalMs ?? 200;
    const deadline = Date.now() + timeoutMs;

    while (Date.now() <= deadline) {
      const all = await this.getRequests(options?.pathPrefix);
      const matched = options?.predicate ? all.filter(options.predicate) : all;
      if (matched.length >= expectedCount) {
        return matched;
      }
      await new Promise((resolve) => setTimeout(resolve, pollIntervalMs));
    }

    const latest = await this.getRequests(options?.pathPrefix);
    throw new Error(
      `等待 Mock Webhook 请求超时：预期至少 ${expectedCount} 条` +
        `${options?.pathPrefix ? ` (pathPrefix=${options.pathPrefix})` : ''}，实际收到 ${latest.length} 条`,
    );
  }

  async close(): Promise<void> {
    if (this.ownedServer) {
      await this.ownedServer.close();
    }
  }
}

/**
 * 获取或启动 `ext-message` Webhook Mock 控制客户端：
 * 若环境变量 `E2E_MESSAGE_WEBHOOK_MOCK_URL` 已就绪则直接复用并清空状态；否则在本地随机端口自启。
 *
 * @param overrideBaseUrl 可选外部传入基地址
 * @return 已就绪并重置的 {@link MessageWebhookMockReceiverClient}
 */
export async function acquireMessageWebhookMockReceiver(
  overrideBaseUrl?: string,
): Promise<MessageWebhookMockReceiverClient> {
  const configuredUrl = (
    overrideBaseUrl ||
    process.env['E2E_MESSAGE_WEBHOOK_MOCK_URL'] ||
    ''
  ).trim();
  if (configuredUrl) {
    const client = new MessageWebhookMockReceiverClient(configuredUrl);
    await client.health();
    await client.reset();
    return client;
  }

  const server = await startMessageWebhookMockServer({ host: '127.0.0.1', port: 0 });
  return new MessageWebhookMockReceiverClient(server.baseUrl, server);
}

function parseCliFlags(argv: string[]): Record<string, string> {
  const result: Record<string, string> = {};
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i] ?? '';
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

async function runCli(): Promise<void> {
  const flags = parseCliFlags(process.argv.slice(2));
  const host = flags.host || '127.0.0.1';
  const portRaw = flags.port;
  const port = portRaw !== undefined ? Number.parseInt(portRaw, 10) : 0;
  const readyFile = flags['ready-file'] || '';

  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error(`无效 --port 参数: ${portRaw}`);
  }

  const handle = await startMessageWebhookMockServer({ host, port });
  if (readyFile) {
    const absReady = path.resolve(readyFile);
    fs.mkdirSync(path.dirname(absReady), { recursive: true });
    const tmpReady = `${absReady}.tmp`;
    fs.writeFileSync(
      tmpReady,
      JSON.stringify({ baseUrl: handle.baseUrl, url: handle.baseUrl, host, port: handle.port }),
      'utf8',
    );
    fs.renameSync(tmpReady, absReady);
  }
  process.stdout.write(`${handle.baseUrl}\n`);

  const shutdown = (): void => {
    void handle.close().finally(() => process.exit(0));
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

const entryUrl = process.argv[1] ? pathToFileURL(process.argv[1]).href : '';
if (entryUrl && import.meta.url === entryUrl) {
  runCli().catch((err) => {
    process.stderr.write(`${err instanceof Error ? err.stack ?? err.message : String(err)}\n`);
    process.exit(1);
  });
}
