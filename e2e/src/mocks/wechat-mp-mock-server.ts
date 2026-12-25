import { createHash } from 'node:crypto';
import fs from 'node:fs';
import http, { type IncomingMessage, type ServerResponse } from 'node:http';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { deflateSync } from 'node:zlib';

/**
 * 本地回环离线微信开放接口协议替身服务：
 * 模拟 `stable_token`、`jscode2session`、`getuserphonenumber` 与 `getwxacodeunlimit` 4 项协议，
 * 提供 `ok`、`token-invalid-once`、`code-invalid`、`phone-appid-mismatch`、`qrcode-error` 控制面故障注入，
 * 严禁在请求留痕与标准输出日志中记录 `secret`、`access_token` 或 `session_key` 明文。
 *
 * @author Ateng
 * @since 2026-12-25
 */

export type WechatMpMockMode =
  | 'ok'
  | 'token-invalid-once'
  | 'code-invalid'
  | 'phone-appid-mismatch'
  | 'qrcode-error';

export interface WechatMpMockModeConfig {
  mode: WechatMpMockMode;
  phoneNumber?: string;
  watermarkAppId?: string;
  mismatchAppId?: string;
  errcode?: number;
  errmsg?: string;
}

export interface CapturedWechatMpRequest {
  id: number;
  receivedAt: string;
  method: string;
  path: string;
  appId?: string;
  jsCode?: string;
  phoneCode?: string;
  scene?: string;
  page?: string;
  hasAccessToken: boolean;
  forceRefresh?: boolean;
  respondedStatus: number;
  errcode?: number;
  mode: WechatMpMockMode;
  injectedFault?: string;
}

export interface WechatMpMockHealth {
  status: string;
  mode: WechatMpMockMode;
  tokenInvalidConsumed: boolean;
  tokenIssueCount: number;
  requestCount: number;
}

export interface WechatMpMockResetOptions {
  resetMode?: boolean;
  resetTokens?: boolean;
}

export interface StartWechatMpMockServerOptions {
  host?: string;
  port?: number;
  initialMode?: WechatMpMockModeConfig;
}

export interface WechatMpMockServerHandle {
  readonly baseUrl: string;
  readonly host: string;
  readonly port: number;
  setMode(config: WechatMpMockModeConfig): void;
  getMode(): WechatMpMockModeConfig;
  getRequests(filter?: { afterId?: number; path?: string }): CapturedWechatMpRequest[];
  reset(options?: WechatMpMockResetOptions): void;
  close(): Promise<void>;
}

const DEFAULT_HOST = '127.0.0.1';
const DEFAULT_APP_ID = 'wx0000000000000001';
const DEFAULT_MISMATCH_APP_ID = 'wxffffffffffffffff';
const DEFAULT_MAX_REQUEST_BYTES = 1024 * 1024;
const ALLOWED_MODES = new Set<string>([
  'ok',
  'token-invalid-once',
  'code-invalid',
  'phone-appid-mismatch',
  'qrcode-error',
]);
const CHINA_MOBILE_RE = /^1[3-9]\d{9}$/;
const CHINA_MOBILE_EXTRACT_RE = /(1[3-9]\d{9})/;
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let j = 0; j < 8; j += 1) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(buffer: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buffer.length; i += 1) {
    const byte = buffer[i] ?? 0;
    const entry = CRC32_TABLE[(crc ^ byte) & 0xff] ?? 0;
    crc = (entry ^ (crc >>> 8)) >>> 0;
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function buildPngChunk(type: string, data: Buffer): Buffer {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

const MINIMAL_PNG_BUFFER = (() => {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(1, 0); // width = 1
  ihdr.writeUInt32BE(1, 4); // height = 1
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace
  const rawPixel = Buffer.from([0x00, 0x1d, 0x4e, 0xd8, 0xff]);
  const idat = deflateSync(rawPixel);
  return Buffer.concat([
    PNG_SIGNATURE,
    buildPngChunk('IHDR', ihdr),
    buildPngChunk('IDAT', idat),
    buildPngChunk('IEND', Buffer.alloc(0)),
  ]);
})();

/**
 * 零外部依赖生成带合法魔数与校验和的 1×1 PNG 二进制字节流。
 *
 * @return PNG 图片 Buffer
 */
export function createMinimalPngBytes(): Buffer {
  return Buffer.from(MINIMAL_PNG_BUFFER);
}

/**
 * 依据 `appId` 与 `jsCode` 派生确定性微信会话摘要（仅用于离线协议替身）。
 *
 * @param appId  小程序 AppID
 * @param jsCode 临时登录凭证
 * @return 确定性 `openid`、`unionid` 与 `session_key`
 */
export function deriveDeterministicSession(
  appId: string,
  jsCode: string,
): { openid: string; unionid: string; session_key: string } {
  const digest = createHash('sha256').update(`${appId}:${jsCode}`).digest('hex');
  return {
    openid: `o_e2e_${digest.slice(0, 16)}`,
    unionid: `u_e2e_${digest.slice(16, 32)}`,
    session_key: `sk_e2e_${digest.slice(32, 48)}`,
  };
}

/**
 * 派生确定性合法 11 位测试手机号。
 *
 * @param phoneCode     微信手机号临时凭证
 * @param overridePhone 可选显式覆写手机号
 * @return 合法 11 位手机号字符串
 */
export function deriveDeterministicPhone(phoneCode: string, overridePhone?: string): string {
  const trimmedOverride = overridePhone?.trim() ?? '';
  if (CHINA_MOBILE_RE.test(trimmedOverride)) {
    return trimmedOverride;
  }
  const matched = CHINA_MOBILE_EXTRACT_RE.exec(phoneCode);
  if (matched?.[1]) {
    return matched[1];
  }
  const digest = createHash('sha256').update(phoneCode).digest();
  let suffix = '';
  for (let i = 0; i < 8; i += 1) {
    suffix += String((digest[i] ?? 0) % 10);
  }
  return `138${suffix}`;
}

function sendJson(res: ServerResponse, statusCode: number, body: unknown): void {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(body));
}

async function readRequestBodyBuffer(
  req: IncomingMessage,
  maxBytes = DEFAULT_MAX_REQUEST_BYTES,
): Promise<Buffer> {
  return new Promise<Buffer>((resolve, reject) => {
    const chunks: Buffer[] = [];
    let totalBytes = 0;

    req.on('data', (chunk: Buffer) => {
      totalBytes += chunk.length;
      if (totalBytes > maxBytes) {
        reject(new Error(`WechatMp Mock 请求体超出上限 (${maxBytes} bytes)`));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

async function readJsonObject(req: IncomingMessage): Promise<Record<string, unknown>> {
  const buf = await readRequestBodyBuffer(req);
  if (buf.length === 0) {
    return {};
  }
  const parsed: unknown = JSON.parse(buf.toString('utf8'));
  return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
    ? (parsed as Record<string, unknown>)
    : {};
}

function normalizeModeConfig(
  input: Partial<WechatMpMockModeConfig> | undefined,
): WechatMpMockModeConfig {
  const rawMode = String(input?.mode ?? 'ok').trim().toLowerCase();
  if (!ALLOWED_MODES.has(rawMode)) {
    throw new Error(
      `非法 WechatMp Mock 模式: ${rawMode}（仅支持 ok/token-invalid-once/code-invalid/phone-appid-mismatch/qrcode-error）`,
    );
  }
  return {
    mode: rawMode as WechatMpMockMode,
    phoneNumber: input?.phoneNumber?.trim() || undefined,
    watermarkAppId: input?.watermarkAppId?.trim() || undefined,
    mismatchAppId: input?.mismatchAppId?.trim() || undefined,
    errcode:
      input?.errcode !== undefined && Number.isFinite(input.errcode)
        ? Math.floor(input.errcode)
        : undefined,
    errmsg: input?.errmsg?.trim() || undefined,
  };
}

function normalizeHostForUrl(host: string): string {
  return host.includes(':') && !host.startsWith('[') ? `[${host}]` : host;
}

/**
 * 启动本地回环离线微信开放接口协议替身服务。
 *
 * @param options 监听主机、端口与初始故障模式
 * @return 可控替身服务句柄
 */
export async function startWechatMpMockServer(
  options: StartWechatMpMockServerOptions = {},
): Promise<WechatMpMockServerHandle> {
  const host = options.host ?? DEFAULT_HOST;
  const port = options.port ?? 0;

  let currentConfig: WechatMpMockModeConfig = normalizeModeConfig(options.initialMode);
  let tokenInvalidConsumed = false;
  let tokenSeq = 0;
  let requestSeq = 0;
  let lastKnownAppId = '';
  const tokenToAppId = new Map<string, string>();
  const requests: CapturedWechatMpRequest[] = [];

  const maybeInjectInvalidTokenOnce = (
    pathname: string,
    method: string,
    extras: Partial<CapturedWechatMpRequest>,
    res: ServerResponse,
  ): boolean => {
    if (currentConfig.mode === 'token-invalid-once' && !tokenInvalidConsumed) {
      tokenInvalidConsumed = true;
      requests.push({
        id: ++requestSeq,
        receivedAt: new Date().toISOString(),
        method,
        path: pathname,
        hasAccessToken: extras.hasAccessToken ?? false,
        respondedStatus: 200,
        errcode: 40001,
        mode: currentConfig.mode,
        injectedFault: 'token-invalid-once',
        ...extras,
      });
      sendJson(res, 200, {
        errcode: 40001,
        errmsg: 'invalid credential, access_token is invalid or not latest',
      });
      return true;
    }
    return false;
  };

  const handleRequest = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const rawUrl = req.url ?? '/';
    const parsedUrl = new URL(rawUrl, `http://${normalizeHostForUrl(host)}`);
    const pathname = parsedUrl.pathname;
    const method = (req.method ?? 'GET').toUpperCase();

    // 1. 内部控制面端点
    if (method === 'GET' && pathname === '/__mock/health') {
      const health: WechatMpMockHealth = {
        status: 'ok',
        mode: currentConfig.mode,
        tokenInvalidConsumed,
        tokenIssueCount: tokenSeq,
        requestCount: requests.length,
      };
      sendJson(res, 200, health);
      return;
    }

    if (method === 'POST' && pathname === '/__mock/mode') {
      const body = await readJsonObject(req);
      currentConfig = normalizeModeConfig(body as Partial<WechatMpMockModeConfig>);
      tokenInvalidConsumed = false;
      sendJson(res, 200, { status: 'ok', config: currentConfig });
      return;
    }

    if (method === 'GET' && pathname === '/__mock/requests') {
      const afterIdRaw = parsedUrl.searchParams.get('afterId');
      const filterPath = parsedUrl.searchParams.get('path');
      const afterId = afterIdRaw !== null ? Number.parseInt(afterIdRaw, 10) : undefined;
      const filtered = requests.filter((item) => {
        if (afterId !== undefined && Number.isFinite(afterId) && item.id <= afterId) {
          return false;
        }
        if (filterPath && item.path !== filterPath) {
          return false;
        }
        return true;
      });
      sendJson(res, 200, { requests: filtered });
      return;
    }

    if (method === 'POST' && pathname === '/__mock/reset') {
      const body = (await readJsonObject(req)) as WechatMpMockResetOptions;
      requests.length = 0;
      tokenInvalidConsumed = false;
      if (body.resetTokens === true) {
        tokenToAppId.clear();
        lastKnownAppId = '';
      }
      if (body.resetMode !== false) {
        currentConfig = normalizeModeConfig({ mode: 'ok' });
      }
      sendJson(res, 200, { status: 'ok', mode: currentConfig.mode });
      return;
    }

    // 2. stable_token 协议端点（不记录 secret 与 access_token 明文）
    if (method === 'POST' && pathname === '/cgi-bin/stable_token') {
      const body = await readJsonObject(req);
      const appId = String(body.appid ?? '').trim();
      const secret = String(body.secret ?? '').trim();
      const forceRefresh = Boolean(body.force_refresh);
      const snapshot = currentConfig;

      if (!appId || !secret) {
        requests.push({
          id: ++requestSeq,
          receivedAt: new Date().toISOString(),
          method,
          path: pathname,
          appId: appId || undefined,
          hasAccessToken: false,
          forceRefresh,
          respondedStatus: 200,
          errcode: 40013,
          mode: snapshot.mode,
        });
        sendJson(res, 200, { errcode: 40013, errmsg: 'invalid appid or secret' });
        return;
      }

      const token = `mock_tok_${++tokenSeq}`;
      tokenToAppId.set(token, appId);
      lastKnownAppId = appId;
      requests.push({
        id: ++requestSeq,
        receivedAt: new Date().toISOString(),
        method,
        path: pathname,
        appId,
        hasAccessToken: false,
        forceRefresh,
        respondedStatus: 200,
        errcode: 0,
        mode: snapshot.mode,
      });
      sendJson(res, 200, {
        access_token: token,
        expires_in: 7200,
      });
      return;
    }

    // 3. jscode2session 协议端点（不记录 secret 与 session_key 明文）
    if (method === 'GET' && pathname === '/sns/jscode2session') {
      const appId = parsedUrl.searchParams.get('appid')?.trim() ?? '';
      const jsCode = parsedUrl.searchParams.get('js_code')?.trim() ?? '';
      const snapshot = currentConfig;

      if (snapshot.mode === 'code-invalid' || !jsCode) {
        const errcode = snapshot.errcode ?? 40029;
        const errmsg = snapshot.errmsg ?? 'invalid code';
        requests.push({
          id: ++requestSeq,
          receivedAt: new Date().toISOString(),
          method,
          path: pathname,
          appId: appId || undefined,
          jsCode: jsCode || undefined,
          hasAccessToken: false,
          respondedStatus: 200,
          errcode,
          mode: snapshot.mode,
          injectedFault: snapshot.mode === 'code-invalid' ? 'code-invalid' : undefined,
        });
        sendJson(res, 200, { errcode, errmsg });
        return;
      }

      const session = deriveDeterministicSession(appId || DEFAULT_APP_ID, jsCode);
      requests.push({
        id: ++requestSeq,
        receivedAt: new Date().toISOString(),
        method,
        path: pathname,
        appId: appId || undefined,
        jsCode,
        hasAccessToken: false,
        respondedStatus: 200,
        errcode: 0,
        mode: snapshot.mode,
      });
      sendJson(res, 200, session);
      return;
    }

    // 4. getuserphonenumber 协议端点
    if (method === 'POST' && pathname === '/wxa/business/getuserphonenumber') {
      const accessToken = parsedUrl.searchParams.get('access_token')?.trim() ?? '';
      const body = await readJsonObject(req);
      const phoneCode = String(body.code ?? '').trim();
      const snapshot = currentConfig;

      if (
        maybeInjectInvalidTokenOnce(
          pathname,
          method,
          {
            phoneCode: phoneCode || undefined,
            hasAccessToken: accessToken.length > 0,
          },
          res,
        )
      ) {
        return;
      }

      if (!accessToken) {
        requests.push({
          id: ++requestSeq,
          receivedAt: new Date().toISOString(),
          method,
          path: pathname,
          phoneCode: phoneCode || undefined,
          hasAccessToken: false,
          respondedStatus: 200,
          errcode: 40001,
          mode: snapshot.mode,
        });
        sendJson(res, 200, { errcode: 40001, errmsg: 'missing access_token' });
        return;
      }

      if (!phoneCode) {
        requests.push({
          id: ++requestSeq,
          receivedAt: new Date().toISOString(),
          method,
          path: pathname,
          hasAccessToken: true,
          respondedStatus: 200,
          errcode: 40029,
          mode: snapshot.mode,
        });
        sendJson(res, 200, { errcode: 40029, errmsg: 'invalid phone code' });
        return;
      }

      const expectedAppId =
        snapshot.watermarkAppId || tokenToAppId.get(accessToken) || lastKnownAppId || DEFAULT_APP_ID;
      let watermarkAppId = expectedAppId;
      if (snapshot.mode === 'phone-appid-mismatch') {
        const candidate = snapshot.mismatchAppId || DEFAULT_MISMATCH_APP_ID;
        watermarkAppId = candidate === expectedAppId ? `${candidate}_mismatch` : candidate;
      }

      const phoneNumber = deriveDeterministicPhone(phoneCode, snapshot.phoneNumber);
      requests.push({
        id: ++requestSeq,
        receivedAt: new Date().toISOString(),
        method,
        path: pathname,
        appId: watermarkAppId,
        phoneCode,
        hasAccessToken: true,
        respondedStatus: 200,
        errcode: 0,
        mode: snapshot.mode,
        injectedFault:
          snapshot.mode === 'phone-appid-mismatch' ? 'phone-appid-mismatch' : undefined,
      });
      sendJson(res, 200, {
        errcode: 0,
        errmsg: 'ok',
        phone_info: {
          phoneNumber,
          purePhoneNumber: phoneNumber,
          countryCode: '86',
          watermark: {
            timestamp: Math.floor(Date.now() / 1000),
            appid: watermarkAppId,
          },
        },
      });
      return;
    }

    // 5. getwxacodeunlimit 协议端点
    if (method === 'POST' && pathname === '/wxa/getwxacodeunlimit') {
      const accessToken = parsedUrl.searchParams.get('access_token')?.trim() ?? '';
      const body = await readJsonObject(req);
      const scene = body.scene !== undefined ? String(body.scene) : undefined;
      const page = body.page !== undefined ? String(body.page) : undefined;
      const snapshot = currentConfig;

      if (
        maybeInjectInvalidTokenOnce(
          pathname,
          method,
          {
            scene,
            page,
            hasAccessToken: accessToken.length > 0,
          },
          res,
        )
      ) {
        return;
      }

      if (!accessToken) {
        requests.push({
          id: ++requestSeq,
          receivedAt: new Date().toISOString(),
          method,
          path: pathname,
          scene,
          page,
          hasAccessToken: false,
          respondedStatus: 200,
          errcode: 40001,
          mode: snapshot.mode,
        });
        sendJson(res, 200, { errcode: 40001, errmsg: 'missing access_token' });
        return;
      }

      if (snapshot.mode === 'qrcode-error') {
        const errcode = snapshot.errcode ?? 41030;
        const errmsg = snapshot.errmsg ?? 'invalid page';
        requests.push({
          id: ++requestSeq,
          receivedAt: new Date().toISOString(),
          method,
          path: pathname,
          scene,
          page,
          hasAccessToken: true,
          respondedStatus: 200,
          errcode,
          mode: snapshot.mode,
          injectedFault: 'qrcode-error',
        });
        sendJson(res, 200, { errcode, errmsg });
        return;
      }

      const pngBytes = createMinimalPngBytes();
      requests.push({
        id: ++requestSeq,
        receivedAt: new Date().toISOString(),
        method,
        path: pathname,
        scene,
        page,
        hasAccessToken: true,
        respondedStatus: 200,
        errcode: 0,
        mode: snapshot.mode,
      });
      res.statusCode = 200;
      res.setHeader('Content-Type', 'image/png');
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Content-Length', String(pngBytes.length));
      res.end(pngBytes);
      return;
    }

    sendJson(res, 404, { errcode: 404, errmsg: 'not_found', path: pathname });
  };

  const server = http.createServer((req, res) => {
    void handleRequest(req, res).catch((err) => {
      if (!res.headersSent) {
        sendJson(res, 400, {
          errcode: 400,
          errmsg: err instanceof Error ? err.message : 'wechat_mp_mock_request_error',
        });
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
    throw new Error('无法解析 WechatMp Mock 服务监听地址');
  }
  const actualPort = addr.port;
  const baseUrl = `http://${normalizeHostForUrl(host)}:${actualPort}`;

  return {
    baseUrl,
    host,
    port: actualPort,
    setMode(config: WechatMpMockModeConfig): void {
      currentConfig = normalizeModeConfig(config);
      tokenInvalidConsumed = false;
    },
    getMode(): WechatMpMockModeConfig {
      return { ...currentConfig };
    },
    getRequests(filter?: { afterId?: number; path?: string }): CapturedWechatMpRequest[] {
      return requests.filter((item) => {
        if (filter?.afterId !== undefined && item.id <= filter.afterId) {
          return false;
        }
        if (filter?.path && item.path !== filter.path) {
          return false;
        }
        return true;
      });
    },
    reset(resetOptions?: WechatMpMockResetOptions): void {
      requests.length = 0;
      tokenInvalidConsumed = false;
      if (resetOptions?.resetTokens === true) {
        tokenToAppId.clear();
        lastKnownAppId = '';
      }
      if (resetOptions?.resetMode !== false) {
        currentConfig = normalizeModeConfig({ mode: 'ok' });
      }
    },
    async close(): Promise<void> {
      await new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      });
    },
  };
}

/**
 * 远程操控独立托管离线微信协议替身进程的轻量 HTTP 客户端。
 */
export class WechatMpMockClient {
  readonly baseUrl: string;

  constructor(baseUrl: string) {
    this.baseUrl = baseUrl.replace(/\/+$/, '');
  }

  /**
   * 探测控制面健康状态与当前故障注入模式。
   */
  async health(): Promise<WechatMpMockHealth> {
    const resp = await fetch(`${this.baseUrl}/__mock/health`, {
      method: 'GET',
      signal: AbortSignal.timeout(10_000),
    });
    if (!resp.ok) {
      throw new Error(`WechatMpMockClient health 失败: HTTP ${resp.status}`);
    }
    return (await resp.json()) as WechatMpMockHealth;
  }

  /**
   * 动态切换故障注入模式。
   *
   * @param config 目标模式配置
   */
  async setMode(config: WechatMpMockModeConfig): Promise<void> {
    const resp = await fetch(`${this.baseUrl}/__mock/mode`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(config),
      signal: AbortSignal.timeout(10_000),
    });
    if (!resp.ok) {
      throw new Error(`WechatMpMockClient setMode 失败: HTTP ${resp.status}`);
    }
  }

  /**
   * 拉取脱敏后的入站协议请求记录。
   *
   * @param filter 可选增量游标与路径过滤
   */
  async getRequests(
    filter: { afterId?: number; path?: string } = {},
  ): Promise<CapturedWechatMpRequest[]> {
    const url = new URL(`${this.baseUrl}/__mock/requests`);
    if (filter.afterId !== undefined) {
      url.searchParams.set('afterId', String(filter.afterId));
    }
    if (filter.path) {
      url.searchParams.set('path', filter.path);
    }
    const resp = await fetch(url, {
      method: 'GET',
      signal: AbortSignal.timeout(10_000),
    });
    if (!resp.ok) {
      throw new Error(`WechatMpMockClient getRequests 失败: HTTP ${resp.status}`);
    }
    const payload = (await resp.json()) as { requests?: CapturedWechatMpRequest[] };
    return Array.isArray(payload.requests) ? payload.requests : [];
  }

  /**
   * 清空已采集请求记录与故障消费标志（默认同步重置回 `ok` 模式）。
   *
   * @param options 重置选项
   */
  async reset(options: WechatMpMockResetOptions = {}): Promise<void> {
    const resp = await fetch(`${this.baseUrl}/__mock/reset`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(options),
      signal: AbortSignal.timeout(10_000),
    });
    if (!resp.ok) {
      throw new Error(`WechatMpMockClient reset 失败: HTTP ${resp.status}`);
    }
  }
}

function printCliHelp(): void {
  process.stdout.write(
    [
      '用法: node e2e/src/mocks/wechat-mp-mock-server.ts [选项]',
      '',
      '选项:',
      '  --host <host>         监听主机地址（默认 127.0.0.1）',
      '  --port <port>         监听端口（默认 0 自动分配空闲端口）',
      '  --ready-file <path>   原子写入就绪 JSON ({ baseUrl, host, port, pid }) 的文件路径',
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

  const handle = await startWechatMpMockServer({ host, port });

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
        pid: process.pid,
      }),
      'utf8',
    );
    fs.renameSync(tmpReady, absReady);
  }

  process.stdout.write(`WechatMp Mock Server ready on ${handle.baseUrl}\n`);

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
