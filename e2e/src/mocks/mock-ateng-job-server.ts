import crypto from 'node:crypto';
import fs from 'node:fs';
import http, { type IncomingMessage, type ServerResponse } from 'node:http';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import zlib from 'node:zlib';

/**
 * 离线回环可控 Mock ateng-job-server 服务端（零第三方依赖）：
 * 1. 仿真 Worker 远程 Pull 协议（`/internal/worker/*`）并可选核验 HMAC-SHA256 请求签名；
 * 2. 仿真受权控制台静态资源（`/ateng-job/{index.html,embed-sdk.js,favicon.svg,assets/*}`）；
 * 3. 仿真控制面受权 API（`/ateng-job/api/v1/bootstrap`、`/definitions`）与 SSE 日志流（`/executions/:id/logs/stream`），
 *    强制核验 `X-Ateng-Job-Proxy-Secret` 并记录全部可信身份/租户/权限/工作组头，供离线 E2E 零外网验真。
 *
 * @author Ateng
 * @since 2027-01-01
 */

export interface CapturedAtengJobRequest {
  id: number;
  receivedAt: string;
  method: string;
  path: string;
  query: string;
  headers: Record<string, string>;
  bodyText: string;
  respondedStatus: number;
}

export interface StartAtengJobMockServerOptions {
  host?: string;
  port?: number;
  proxySharedSecret?: string;
  workerHmacSecret?: string;
}

export interface AtengJobMockServerHandle {
  readonly baseUrl: string;
  readonly host: string;
  readonly port: number;
  readonly proxySharedSecret: string;
  readonly workerHmacSecret: string;
  getRequests(filter?: { afterId?: number; pathPrefix?: string }): CapturedAtengJobRequest[];
  getRegisteredHandlers(): string[];
  reset(): void;
  close(): Promise<void>;
}

const DEFAULT_HOST = '127.0.0.1';
const DEFAULT_PROXY_SECRET = 'e2e-ateng-job-proxy-secret-32chars!';
const DEFAULT_WORKER_HMAC_SECRET = 'e2e-ateng-job-worker-hmac-secret-32!';
const MAX_BODY_BYTES = 2 * 1024 * 1024;

function normalizeHostForUrl(host: string): string {
  return host.includes(':') && !host.startsWith('[') ? `[${host}]` : host;
}

function sendJson(res: ServerResponse, statusCode: number, body: unknown): void {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(body));
}

function readHeadersLower(req: IncomingMessage): Record<string, string> {
  const result: Record<string, string> = {};
  for (const [key, val] of Object.entries(req.headers)) {
    if (val === undefined) {
      continue;
    }
    result[key.toLowerCase()] = Array.isArray(val) ? val.join(',') : val;
  }
  return result;
}

async function readBodyBuffer(req: IncomingMessage): Promise<Buffer> {
  return new Promise<Buffer>((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    req.on('data', (chunk: Buffer) => {
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        reject(new Error('请求体超过 Mock 限制'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function decodeBodyText(rawBody: Buffer, headers: Record<string, string>): string {
  if (rawBody.length === 0) {
    return '';
  }
  const encoding = (headers['content-encoding'] || '').trim().toLowerCase();
  if (encoding === 'gzip') {
    return zlib.gunzipSync(rawBody).toString('utf8');
  }
  return rawBody.toString('utf8');
}

function verifyWorkerHmac(
  method: string,
  pathname: string,
  rawBody: Buffer,
  headers: Record<string, string>,
  secret: string,
): boolean {
  if (!secret) {
    return true;
  }
  const timestamp = (headers['x-ateng-worker-timestamp'] || '').trim();
  const nonce = (headers['x-ateng-worker-nonce'] || '').trim();
  const workerGroup = (headers['x-ateng-worker-group'] || '').trim();
  const signature = (headers['x-ateng-worker-signature'] || '').trim().toLowerCase();
  if (!timestamp || !nonce || !workerGroup || !signature) {
    return false;
  }
  // 与上游 WorkerHmacSigner 保持 1:1 固定 6 行规范串（基于原始未解压网络字节计算 SHA-256）
  const bodySha256Hex = crypto.createHash('sha256').update(rawBody).digest('hex');
  const canonical = `${method.toUpperCase()}\n${pathname}\n${timestamp}\n${nonce}\n${workerGroup}\n${bodySha256Hex}`;
  const expected = crypto.createHmac('sha256', secret).update(canonical, 'utf8').digest('hex');
  if (signature.length !== expected.length) {
    return false;
  }
  return crypto.timingSafeEqual(Buffer.from(signature, 'utf8'), Buffer.from(expected, 'utf8'));
}

/**
 * 构建仿真控制台 HTML 页面：响应宿主 postMessage `INIT` / `THEME_CHANGE` / `TENANT_CHANGE` / `AUTH_TOKEN`，
 * 调用同源 `./api/v1/bootstrap` 并将可信身份与调度域渲染到可测试 DOM 节点。
 */
function buildMockConsoleHtml(): string {
  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <title>AtengJob Mock Console</title>
  <link rel="icon" type="image/svg+xml" href="./favicon.svg" />
  <style>
    body { margin: 0; font-family: system-ui, sans-serif; padding: 16px; }
    body[data-theme="dark"] { background: #111827; color: #f8fafc; }
    body[data-theme="light"] { background: #ffffff; color: #0f172a; }
    .meta { display: grid; gap: 8px; font-size: 13px; }
  </style>
</head>
<body data-theme="light">
  <main data-testid="mock-ateng-job-console">
    <h1>AtengJob Console (Mock)</h1>
    <div class="meta">
      <div>Theme: <span data-testid="mock-console-theme">light</span></div>
      <div>Tenant: <span data-testid="mock-console-tenant">--</span></div>
      <div>User: <span data-testid="mock-console-user">--</span></div>
      <div>Permissions: <span data-testid="mock-console-permissions">--</span></div>
      <div>Bootstrap: <span data-testid="mock-console-status">waiting</span></div>
    </div>
  </main>
  <script>
    (function () {
      var params = new URLSearchParams(window.location.search);
      var parentOrigin = params.get('parentOrigin') || window.location.origin;
      var state = {
        token: '',
        authHeaderName: 'Authorization',
        authHeaderPrefix: 'Bearer ',
        tenantHeaderName: 'X-Tenant-Id',
        tenantId: 'default',
        theme: params.get('theme') === 'dark' ? 'dark' : 'light'
      };
      function applyTheme(t) {
        if (t !== 'dark' && t !== 'light') return;
        state.theme = t;
        document.body.setAttribute('data-theme', t);
        var el = document.querySelector('[data-testid="mock-console-theme"]');
        if (el) el.textContent = t;
      }
      function postParent(type, payload) {
        if (window.parent && window.parent !== window) {
          window.parent.postMessage({ namespace: 'ateng-job', version: 1, type: type, payload: payload }, parentOrigin);
        }
      }
      async function fetchBootstrap() {
        var headers = {};
        if (state.token) {
          headers[state.authHeaderName] = state.authHeaderPrefix + state.token;
        }
        if (state.tenantId) {
          headers[state.tenantHeaderName] = state.tenantId;
        }
        try {
          var resp = await fetch('./api/v1/bootstrap', { method: 'GET', headers: headers, credentials: 'omit' });
          var data = await resp.json();
          var userEl = document.querySelector('[data-testid="mock-console-user"]');
          var tenantEl = document.querySelector('[data-testid="mock-console-tenant"]');
          var permsEl = document.querySelector('[data-testid="mock-console-permissions"]');
          var statusEl = document.querySelector('[data-testid="mock-console-status"]');
          if (userEl) userEl.textContent = String((data && data.user) || '');
          if (tenantEl) tenantEl.textContent = String((data && data.tenant) || state.tenantId);
          if (permsEl) permsEl.textContent = Array.isArray(data && data.permissions) ? data.permissions.join(',') : '';
          if (statusEl) statusEl.textContent = resp.ok ? 'ready' : 'error:' + resp.status;
          postParent('CAPABILITIES', { logSearch: true, celExpression: true });
        } catch (err) {
          var statusEl2 = document.querySelector('[data-testid="mock-console-status"]');
          if (statusEl2) statusEl2.textContent = 'network_error';
        }
      }
      applyTheme(state.theme);
      window.addEventListener('message', function (ev) {
        if (ev.origin !== parentOrigin) return;
        var msg = ev.data;
        if (!msg || msg.namespace !== 'ateng-job' || msg.version !== 1) return;
        var p = msg.payload || {};
        if (msg.type === 'INIT') {
          if (typeof p.accessToken === 'string') state.token = p.accessToken;
          if (typeof p.authHeaderName === 'string' && p.authHeaderName) state.authHeaderName = p.authHeaderName;
          if (typeof p.authHeaderPrefix === 'string') state.authHeaderPrefix = p.authHeaderPrefix;
          if (typeof p.tenantHeaderName === 'string' && p.tenantHeaderName) state.tenantHeaderName = p.tenantHeaderName;
          if (typeof p.tenantId === 'string' && p.tenantId) state.tenantId = p.tenantId;
          if (p.theme) applyTheme(p.theme);
          fetchBootstrap();
        } else if (msg.type === 'THEME_CHANGE') {
          if (p.theme) applyTheme(p.theme);
        } else if (msg.type === 'TENANT_CHANGE') {
          if (typeof p.tenantId === 'string' && p.tenantId) {
            state.tenantId = p.tenantId;
            fetchBootstrap();
          }
        } else if (msg.type === 'AUTH_TOKEN') {
          if (typeof p.accessToken === 'string' && p.accessToken) {
            state.token = p.accessToken;
            if (typeof p.tenantId === 'string' && p.tenantId) state.tenantId = p.tenantId;
            fetchBootstrap();
          }
        }
      });
      postParent('READY', { version: '0.3.0-mock', currentPath: '/overview', authMode: 'token' });
    })();
  </script>
</body>
</html>`;
}

/**
 * 构建轻量同源 IIFE 桥接脚本（挂载 window.AtengJobEmbed.mount），供 VBen 在离线 Mock 下无外部依赖加载。
 */
function buildMockEmbedSdkJs(): string {
  return `(function (global) {
  function mount(options) {
    var targetUrl = new URL(options.consoleUrl, window.location.href);
    var targetOrigin = targetUrl.origin;
    targetUrl.searchParams.set('embed', '1');
    if (options.theme) targetUrl.searchParams.set('theme', options.theme);
    targetUrl.searchParams.set('parentOrigin', window.location.origin);
    var iframe = options.iframe || document.createElement('iframe');
    var created = !options.iframe;
    if (created) {
      iframe.style.cssText = 'width:100%;height:100%;border:0;display:block;';
      iframe.setAttribute('title', 'AtengJob 调度控制台');
      options.container.appendChild(iframe);
    }
    iframe.src = targetUrl.href;
    var lastCaps = null;
    function post(type, payload) {
      if (iframe.contentWindow) {
        iframe.contentWindow.postMessage({ namespace: 'ateng-job', version: 1, type: type, payload: payload }, targetOrigin);
      }
    }
    async function onMessage(ev) {
      if (ev.source !== iframe.contentWindow || ev.origin !== targetOrigin) return;
      var msg = ev.data;
      if (!msg || msg.namespace !== 'ateng-job' || msg.version !== 1) return;
      if (msg.type === 'READY') {
        var rawTok = options.getAccessToken ? await options.getAccessToken('init') : null;
        var token = typeof rawTok === 'string' ? rawTok : (rawTok && rawTok.accessToken) || undefined;
        post('INIT', {
          accessToken: token,
          authHeaderName: options.authHeaderName,
          authHeaderPrefix: options.authHeaderPrefix,
          tenantHeaderName: options.tenantHeaderName,
          tenantId: options.tenantId,
          theme: options.theme,
          primaryColor: options.primaryColor,
          density: options.density,
          sidebar: options.sidebar
        });
        if (options.onReady) options.onReady();
      } else if (msg.type === 'CAPABILITIES') {
        lastCaps = { logSearch: Boolean(msg.payload && msg.payload.logSearch), celExpression: Boolean(msg.payload && msg.payload.celExpression) };
        if (options.onCapabilities) options.onCapabilities(Object.assign({}, lastCaps));
      }
    }
    window.addEventListener('message', onMessage);
    return {
      iframe: iframe,
      getCapabilities: function () { return lastCaps ? Object.assign({}, lastCaps) : null; },
      setToken: function (t, exp, tn) { post('AUTH_TOKEN', { accessToken: t, expiresAt: exp, tenantId: tn }); },
      setTheme: function (opts) { post('THEME_CHANGE', opts || {}); },
      setSidebar: function (mode) { post('THEME_CHANGE', { sidebar: mode }); },
      setTenant: function (tenantId) { post('TENANT_CHANGE', { tenantId: tenantId }); },
      navigate: function (p) { post('NAVIGATE', { path: p }); },
      destroy: function () { window.removeEventListener('message', onMessage); if (created) iframe.remove(); }
    };
  }
  global.AtengJobEmbed = { mount: mount, PROTOCOL_NAMESPACE: 'ateng-job', PROTOCOL_VERSION: 1 };
})(window);`;
}

/**
 * 启动离线回环 Mock `ateng-job-server` 服务。
 *
 * @param options 主机、端口及密钥配置
 * @return 可控服务句柄
 */
export async function startAtengJobMockServer(
  options: StartAtengJobMockServerOptions = {},
): Promise<AtengJobMockServerHandle> {
  const host = options.host ?? DEFAULT_HOST;
  const port = options.port ?? 0;
  const proxySharedSecret = options.proxySharedSecret ?? DEFAULT_PROXY_SECRET;
  const workerHmacSecret = options.workerHmacSecret ?? DEFAULT_WORKER_HMAC_SECRET;

  let reqSeq = 0;
  const requests: CapturedAtengJobRequest[] = [];
  const registeredHandlers = new Set<string>();
  const consoleHtml = buildMockConsoleHtml();
  const embedSdkJs = buildMockEmbedSdkJs();

  const recordRequest = (
    method: string,
    pathname: string,
    query: string,
    headers: Record<string, string>,
    bodyText: string,
    respondedStatus: number,
  ): void => {
    requests.push({
      id: ++reqSeq,
      receivedAt: new Date().toISOString(),
      method,
      path: pathname,
      query,
      headers,
      bodyText,
      respondedStatus,
    });
  };

  const handleRequest = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const rawUrl = req.url ?? '/';
    const parsedUrl = new URL(rawUrl, `http://${normalizeHostForUrl(host)}`);
    const pathname = parsedUrl.pathname;
    const query = parsedUrl.search;
    const method = (req.method ?? 'GET').toUpperCase();
    const headers = readHeadersLower(req);
    const rawBody = method === 'GET' || method === 'HEAD' ? Buffer.alloc(0) : await readBodyBuffer(req);
    const bodyText = rawBody.length === 0 ? '' : decodeBodyText(rawBody, headers);

    // 1. Mock 控制面接口
    if (method === 'GET' && pathname === '/__mock/health') {
      sendJson(res, 200, {
        status: 'ok',
        requestCount: requests.length,
        registeredHandlers: Array.from(registeredHandlers),
      });
      return;
    }

    if (method === 'GET' && pathname === '/__mock/requests') {
      const afterIdRaw = parsedUrl.searchParams.get('afterId');
      const pathPrefix = parsedUrl.searchParams.get('pathPrefix') || '';
      const afterId = afterIdRaw !== null ? Number.parseInt(afterIdRaw, 10) : undefined;
      const filtered = requests.filter((item) => {
        if (afterId !== undefined && Number.isFinite(afterId) && item.id <= afterId) {
          return false;
        }
        if (pathPrefix && !item.path.startsWith(pathPrefix)) {
          return false;
        }
        return true;
      });
      sendJson(res, 200, { requests: filtered });
      return;
    }

    if (method === 'POST' && pathname === '/__mock/reset') {
      requests.length = 0;
      registeredHandlers.clear();
      sendJson(res, 200, { status: 'ok' });
      return;
    }

    // 2. Worker 内部通信协议（/internal/worker/*，1:1 对齐 WorkerInternalController 路径与响应结构）
    if (pathname.startsWith('/internal/worker/')) {
      if (!verifyWorkerHmac(method, pathname, rawBody, headers, workerHmacSecret)) {
        recordRequest(method, pathname, query, headers, bodyText, 401);
        sendJson(res, 401, {
          status: 401,
          code: 'UNAUTHORIZED',
          message: 'invalid_worker_hmac_signature',
          path: pathname,
        });
        return;
      }
      if (pathname === '/internal/worker/handlers/register') {
        let count = 0;
        if (bodyText) {
          try {
            const parsed = JSON.parse(bodyText) as {
              handlers?: Array<{ handlerName?: string; name?: string }>;
            };
            for (const h of parsed.handlers ?? []) {
              const name = h?.handlerName || h?.name;
              if (name) {
                registeredHandlers.add(name);
                count++;
              }
            }
          } catch {
            // 忽略非标准测试载荷
          }
        }
        recordRequest(method, pathname, query, headers, bodyText, 200);
        sendJson(res, 200, { registeredCount: count, skippedCount: 0 });
        return;
      }
      if (pathname === '/internal/worker/claim') {
        recordRequest(method, pathname, query, headers, bodyText, 200);
        sendJson(res, 200, { executions: [], serverNowMs: Date.now() });
        return;
      }
      if (
        pathname === '/internal/worker/node/heartbeat' ||
        pathname === '/internal/worker/node/deregister'
      ) {
        recordRequest(method, pathname, query, headers, bodyText, 204);
        res.statusCode = 204;
        res.end();
        return;
      }
      if (pathname === '/internal/worker/heartbeat') {
        recordRequest(method, pathname, query, headers, bodyText, 200);
        sendJson(res, 200, { renewedIds: [], expiredIds: [], cancelRequestedIds: [] });
        return;
      }
      if (pathname === '/internal/worker/logs') {
        recordRequest(method, pathname, query, headers, bodyText, 200);
        sendJson(res, 200, { appendedCount: 0 });
        return;
      }
      if (pathname === '/internal/worker/complete') {
        recordRequest(method, pathname, query, headers, bodyText, 200);
        sendJson(res, 200, { updated: true });
        return;
      }
      recordRequest(method, pathname, query, headers, bodyText, 200);
      sendJson(res, 200, { ok: true, accepted: true });
      return;
    }

    // 3. 控制台静态资源（严格无状态，零敏感头注入校验由调用方通过 /__mock/requests 核验）
    if (
      method === 'GET' &&
      (pathname === '/ateng-job' ||
        pathname === '/ateng-job/' ||
        pathname === '/ateng-job/index.html')
    ) {
      recordRequest(method, pathname, query, headers, bodyText, 200);
      res.statusCode = 200;
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.end(consoleHtml);
      return;
    }

    if (method === 'GET' && pathname === '/ateng-job/embed-sdk.js') {
      recordRequest(method, pathname, query, headers, bodyText, 200);
      res.statusCode = 200;
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.end(embedSdkJs);
      return;
    }

    if (method === 'GET' && pathname === '/ateng-job/favicon.svg') {
      recordRequest(method, pathname, query, headers, bodyText, 200);
      res.statusCode = 200;
      res.setHeader('Content-Type', 'image/svg+xml');
      res.end('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><circle cx="8" cy="8" r="6"/></svg>');
      return;
    }

    if (method === 'GET' && pathname.startsWith('/ateng-job/assets/')) {
      recordRequest(method, pathname, query, headers, bodyText, 200);
      res.statusCode = 200;
      res.setHeader('Content-Type', 'text/css; charset=utf-8');
      res.end('/* mock asset */');
      return;
    }

    // 4. 控制面受权 API（/ateng-job/api/v1/**）：强制校验 X-Ateng-Job-Proxy-Secret
    if (pathname.startsWith('/ateng-job/api/v1/')) {
      const providedSecret = headers['x-ateng-job-proxy-secret'] || '';
      if (proxySharedSecret && providedSecret !== proxySharedSecret) {
        recordRequest(method, pathname, query, headers, bodyText, 403);
        sendJson(res, 403, { error: 'invalid_proxy_shared_secret' });
        return;
      }

      // 4.1 SSE 实时执行日志流
      if (method === 'GET' && /^\/ateng-job\/api\/v1\/executions\/[^/]+\/logs\/stream$/.test(pathname)) {
        recordRequest(method, pathname, query, headers, bodyText, 200);
        res.statusCode = 200;
        res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache');
        res.setHeader('Connection', 'keep-alive');
        res.flushHeaders();
        res.write('event: log\ndata: {"seq":1,"message":"mock-log-line-1"}\n\n');
        await new Promise((resolveDelay) => setTimeout(resolveDelay, 40));
        res.write('event: log\ndata: {"seq":2,"message":"mock-log-line-2"}\n\n');
        res.write('event: done\ndata: {"status":"SUCCESS"}\n\n');
        res.end();
        return;
      }

      const forwardedPermissions = (headers['x-forwarded-permissions'] || '')
        .split(',')
        .map((item) => item.trim())
        .filter(Boolean);
      const availableTenants = (headers['x-forwarded-available-tenants'] || '')
        .split(',')
        .map((item) => item.trim())
        .filter(Boolean);
      const workerGroups = (headers['x-forwarded-worker-groups'] || '')
        .split(',')
        .map((item) => item.trim())
        .filter(Boolean);

      if (method === 'GET' && pathname === '/ateng-job/api/v1/bootstrap') {
        recordRequest(method, pathname, query, headers, bodyText, 200);
        sendJson(res, 200, {
          user: headers['x-forwarded-user'] || '',
          tenant: headers['x-forwarded-tenant'] || 'default',
          availableTenants,
          permissions: forwardedPermissions,
          workerGroups,
          queryEcho: query,
          capabilities: {
            logSearch: true,
            celExpression: true,
          },
        });
        return;
      }

      if (pathname === '/ateng-job/api/v1/definitions') {
        recordRequest(method, pathname, query, headers, bodyText, 200);
        sendJson(res, 200, {
          items: [
            {
              id: 'mock-def-1',
              name: 'solid.demo.echo',
              tenantId: headers['x-forwarded-tenant'] || 'default',
              workerGroup: 'solid-server',
            },
          ],
          tenant: headers['x-forwarded-tenant'] || 'default',
          queryEcho: query,
        });
        return;
      }

      recordRequest(method, pathname, query, headers, bodyText, 200);
      sendJson(res, 200, {
        ok: true,
        path: pathname,
        tenant: headers['x-forwarded-tenant'] || 'default',
      });
      return;
    }

    recordRequest(method, pathname, query, headers, bodyText, 404);
    sendJson(res, 404, { error: 'not_found', path: pathname });
  };

  const server = http.createServer((req, res) => {
    void handleRequest(req, res).catch((err) => {
      if (!res.headersSent) {
        sendJson(res, 500, { error: err instanceof Error ? err.message : 'mock_internal_error' });
      } else {
        res.destroy();
      }
    });
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => {
      server.off('error', reject);
      resolve();
    });
  });

  const addr = server.address();
  if (!addr || typeof addr === 'string') {
    throw new Error('无法解析 Mock ateng-job-server 监听地址');
  }

  return {
    baseUrl: `http://${normalizeHostForUrl(host)}:${addr.port}`,
    host,
    port: addr.port,
    proxySharedSecret,
    workerHmacSecret,
    getRequests(filter) {
      return requests.filter((item) => {
        if (filter?.afterId !== undefined && item.id <= filter.afterId) {
          return false;
        }
        if (filter?.pathPrefix && !item.path.startsWith(filter.pathPrefix)) {
          return false;
        }
        return true;
      });
    },
    getRegisteredHandlers() {
      return Array.from(registeredHandlers);
    },
    reset() {
      requests.length = 0;
      registeredHandlers.clear();
    },
    async close() {
      await new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      });
    },
  };
}

/**
 * 远程查询与重置独立托管 Mock ateng-job-server 进程的轻量 HTTP 客户端。
 */
export class AtengJobMockClient {
  readonly baseUrl: string;

  constructor(baseUrl: string) {
    this.baseUrl = baseUrl.replace(/\/+$/, '');
  }

  async health(): Promise<{ status: string; requestCount: number; registeredHandlers: string[] }> {
    const resp = await fetch(`${this.baseUrl}/__mock/health`, {
      method: 'GET',
      signal: AbortSignal.timeout(10_000),
    });
    if (!resp.ok) {
      throw new Error(`AtengJobMockClient health 失败: HTTP ${resp.status}`);
    }
    return (await resp.json()) as {
      status: string;
      requestCount: number;
      registeredHandlers: string[];
    };
  }

  async getRequests(filter: { afterId?: number; pathPrefix?: string } = {}): Promise<CapturedAtengJobRequest[]> {
    const url = new URL(`${this.baseUrl}/__mock/requests`);
    if (filter.afterId !== undefined) {
      url.searchParams.set('afterId', String(filter.afterId));
    }
    if (filter.pathPrefix) {
      url.searchParams.set('pathPrefix', filter.pathPrefix);
    }
    const resp = await fetch(url, { method: 'GET', signal: AbortSignal.timeout(10_000) });
    if (!resp.ok) {
      throw new Error(`AtengJobMockClient getRequests 失败: HTTP ${resp.status}`);
    }
    const payload = (await resp.json()) as { requests?: CapturedAtengJobRequest[] };
    return Array.isArray(payload.requests) ? payload.requests : [];
  }

  async reset(): Promise<void> {
    const resp = await fetch(`${this.baseUrl}/__mock/reset`, {
      method: 'POST',
      signal: AbortSignal.timeout(10_000),
    });
    if (!resp.ok) {
      throw new Error(`AtengJobMockClient reset 失败: HTTP ${resp.status}`);
    }
  }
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

async function runCli(argv: string[]): Promise<void> {
  const flags = parseCliFlags(argv);
  const host = flags.host || DEFAULT_HOST;
  const rawPort = flags.port ? Number.parseInt(flags.port, 10) : 0;
  const port = Number.isFinite(rawPort) && rawPort >= 0 ? rawPort : 0;
  const proxySharedSecret = flags['proxy-secret'] || DEFAULT_PROXY_SECRET;
  const workerHmacSecret = flags['hmac-secret'] || DEFAULT_WORKER_HMAC_SECRET;
  const readyFile = flags['ready-file'] || '';

  const handle = await startAtengJobMockServer({
    host,
    port,
    proxySharedSecret,
    workerHmacSecret,
  });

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
        proxySharedSecret: handle.proxySharedSecret,
        workerHmacSecret: handle.workerHmacSecret,
        pid: process.pid,
      }),
      'utf8',
    );
    fs.renameSync(tmpReady, absReady);
  }

  process.stdout.write(`AtengJob Mock Server ready on ${handle.baseUrl}\n`);
  const shutdown = (): void => {
    void handle.close().finally(() => process.exit(0));
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

const isEntrypoint =
  process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isEntrypoint) {
  void runCli(process.argv.slice(2));
}
