import fs from 'node:fs';
import http, { type IncomingMessage, type ServerResponse } from 'node:http';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

/**
 * 本地零后门可控 Mock Gotenberg 文档转换服务：
 * 实现 `/health` 与 `/forms/libreoffice/convert`（兼 `/forms/chromium/convert/html`）协议端点，
 * 入站强制核验 `.docx` ZIP 魔数 `PK\x03\x04`，出站支持 `ok`（返回合法 `%PDF-1.4` 字节）、
 * `redirect`（`302 Location`）、`oversize`（超 20MB 响应体）与 `error`（HTTP `500`）四态故障注入，
 * 供全栈离线双态双端 E2E 验真 `[B81]` 防重定向、防超体积及 `124017` 熔断闭环。
 *
 * @author Ateng
 * @since 2026-12-17
 */

export type GotenbergMockMode = 'ok' | 'redirect' | 'oversize' | 'error';

export interface GotenbergMockModeConfig {
  mode: GotenbergMockMode;
  redirectLocation?: string;
  oversizeBytes?: number;
  errorStatus?: number;
  errorMessage?: string;
  pdfPageCount?: number;
  pdfLines?: string[];
}

export interface CapturedGotenbergRequest {
  id: number;
  receivedAt: string;
  method: string;
  path: string;
  contentType: string;
  contentLength: number;
  hasZipMagic: boolean;
  respondedStatus: number;
  mode: GotenbergMockMode;
}

export interface StartGotenbergMockServerOptions {
  host?: string;
  port?: number;
  initialMode?: GotenbergMockModeConfig;
}

export interface GotenbergMockResetOptions {
  resetMode?: boolean;
}

export interface GotenbergMockServerHandle {
  readonly baseUrl: string;
  readonly host: string;
  readonly port: number;
  setMode(config: GotenbergMockModeConfig): void;
  getMode(): GotenbergMockModeConfig;
  getRequests(filter?: { afterId?: number; path?: string }): CapturedGotenbergRequest[];
  reset(options?: GotenbergMockResetOptions): void;
  close(): Promise<void>;
}

export interface MinimalPdfOptions {
  /** 每页写入的可搜索 ASCII 文本行（供关键字盖章与物理涂黑命中） */
  lines?: string[];
  /** 页面宽度（pt，默认 A4 595） */
  widthPt?: number;
  /** 页面高度（pt，默认 A4 842） */
  heightPt?: number;
  /** 可选首页 AcroForm 文本表单域名称列表（非空时自动写入 `/AcroForm` 与可展平 `/Tx` 文本域） */
  acroFormFields?: string[];
}

const DEFAULT_HOST = '127.0.0.1';
const DEFAULT_REDIRECT_LOCATION = 'http://127.0.0.1:1/forbidden';
const DEFAULT_OVERSIZE_BYTES = 22 * 1024 * 1024;
const DEFAULT_MAX_REQUEST_BYTES = 30 * 1024 * 1024;
const DEFAULT_ERROR_STATUS = 500;
const ZIP_MAGIC_BYTES = Buffer.from([0x50, 0x4b, 0x03, 0x04]);
const PDF_HEADER_PREFIX = Buffer.from('%PDF-1.4\n', 'ascii');
const ALLOWED_MODES = new Set<string>(['ok', 'redirect', 'oversize', 'error']);

function escapePdfLiteralText(raw: string): string {
  return raw
    .replace(/[^\x20-\x7e]/g, '?')
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

/**
 * 零外部依赖生成严格符合 `%PDF-1.4` 规范的多页合法 PDF 二进制（含精确 `xref` 偏移表与可抽取文本流），
 * 可被 Apache PDFBox 3.0.4 直接解析、渲染 PNG 底图、加水印、关键字盖章、物理涂黑与 256-AES 加密。
 *
 * @param pageCount 目标页数（>= 1）
 * @param options   可选页面尺寸与每页 ASCII 文本行
 * @return 合法 PDF 二进制 Buffer
 */
export function createMinimalPdfBytes(pageCount = 1, options: MinimalPdfOptions = {}): Buffer {
  const safePageCount = Math.max(1, Math.floor(pageCount));
  const widthPt = options.widthPt ?? 595;
  const heightPt = options.heightPt ?? 842;
  const customLines = options.lines ?? [];
  const acroFormFields = (options.acroFormFields ?? [])
    .map((name) => name.trim())
    .filter((name) => name.length > 0);

  // 对象编号分配：1=Catalog, 2=Pages, 3=Helvetica Font, 后续每页占用 (Page, Content) 两个对象，
  // 若声明了 acroFormFields，则在所有页面对象后追加合并型 Widget/Text 字段对象与 AcroForm 字典对象
  const objects: Array<{ id: number; body: Buffer }> = [];
  const kidsRefs: string[] = [];
  let nextObjId = 4;

  const fontObjId = 3;
  objects.push({
    id: fontObjId,
    body: Buffer.from('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>', 'ascii'),
  });

  const firstPageObjId = nextObjId;
  const fieldStartObjId = nextObjId + safePageCount * 2;
  const fieldRefs = acroFormFields.map((_, idx) => `${fieldStartObjId + idx} 0 R`);
  const acroFormObjId = acroFormFields.length > 0 ? fieldStartObjId + acroFormFields.length : null;

  for (let pageIdx = 1; pageIdx <= safePageCount; pageIdx += 1) {
    const pageObjId = nextObjId;
    const contentObjId = nextObjId + 1;
    nextObjId += 2;
    kidsRefs.push(`${pageObjId} 0 R`);

    const pageLines =
      customLines.length > 0
        ? [`ATENG_DOC_E2E_PAGE_${pageIdx}`, ...customLines]
        : [`ATENG_DOC_E2E_PAGE_${pageIdx}`];
    const streamOps: string[] = ['BT', '/F1 12 Tf'];
    let y = Math.max(72, heightPt - 72);
    for (const line of pageLines) {
      streamOps.push(`1 0 0 1 72 ${y} Tm (${escapePdfLiteralText(line)}) Tj`);
      y -= 20;
      if (y < 40) {
        break;
      }
    }
    streamOps.push('ET');
    const streamBytes = Buffer.from(streamOps.join('\n'), 'ascii');

    const contentDict = Buffer.concat([
      Buffer.from(`<< /Length ${streamBytes.length} >>\nstream\n`, 'ascii'),
      streamBytes,
      Buffer.from('\nendstream', 'ascii'),
    ]);

    const annotsEntry =
      pageIdx === 1 && fieldRefs.length > 0 ? ` /Annots [${fieldRefs.join(' ')}]` : '';
    objects.push({
      id: pageObjId,
      body: Buffer.from(
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${widthPt} ${heightPt}] /Resources << /Font << /F1 ${fontObjId} 0 R >> >> /Contents ${contentObjId} 0 R${annotsEntry} >>`,
        'ascii',
      ),
    });
    objects.push({ id: contentObjId, body: contentDict });
  }

  if (acroFormObjId !== null) {
    acroFormFields.forEach((fieldName, idx) => {
      const fieldObjId = fieldStartObjId + idx;
      const topY = Math.max(100, heightPt - 180 - idx * 32);
      const bottomY = topY - 24;
      objects.push({
        id: fieldObjId,
        body: Buffer.from(
          `<< /Type /Annot /Subtype /Widget /FT /Tx /T (${escapePdfLiteralText(fieldName)}) /V () /DA (/Helv 12 Tf 0 g) /Rect [72 ${bottomY} 360 ${topY}] /P ${firstPageObjId} 0 R /F 4 >>`,
          'ascii',
        ),
      });
    });
    objects.push({
      id: acroFormObjId,
      body: Buffer.from(
        `<< /Fields [${fieldRefs.join(' ')}] /DR << /Font << /Helv ${fontObjId} 0 R >> >> /DA (/Helv 12 Tf 0 g) >>`,
        'ascii',
      ),
    });
  }

  const catalogBody =
    acroFormObjId !== null
      ? `<< /Type /Catalog /Pages 2 0 R /AcroForm ${acroFormObjId} 0 R >>`
      : '<< /Type /Catalog /Pages 2 0 R >>';

  objects.unshift(
    {
      id: 1,
      body: Buffer.from(catalogBody, 'ascii'),
    },
    {
      id: 2,
      body: Buffer.from(
        `<< /Type /Pages /Kids [${kidsRefs.join(' ')}] /Count ${safePageCount} >>`,
        'ascii',
      ),
    },
  );
  objects.sort((a, b) => a.id - b.id);

  const chunks: Buffer[] = [Buffer.from('%PDF-1.4\n', 'ascii')];
  let offset = chunks[0]?.length ?? 0;
  const xrefOffsets: number[] = [0];

  for (const obj of objects) {
    xrefOffsets[obj.id] = offset;
    const prefix = Buffer.from(`${obj.id} 0 obj\n`, 'ascii');
    const suffix = Buffer.from('\nendobj\n', 'ascii');
    chunks.push(prefix, obj.body, suffix);
    offset += prefix.length + obj.body.length + suffix.length;
  }

  const totalObjects = objects.length + 1;
  const xrefStart = offset;
  const xrefLines: string[] = ['xref', `0 ${totalObjects}`, '0000000000 65535 f '];
  for (let id = 1; id < totalObjects; id += 1) {
    const objOffset = xrefOffsets[id] ?? 0;
    xrefLines.push(`${String(objOffset).padStart(10, '0')} 00000 n `);
  }
  xrefLines.push(
    'trailer',
    `<< /Size ${totalObjects} /Root 1 0 R >>`,
    'startxref',
    String(xrefStart),
    '%%EOF\n',
  );
  chunks.push(Buffer.from(xrefLines.join('\n'), 'ascii'));
  return Buffer.concat(chunks);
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
        reject(new Error(`Gotenberg Mock 请求体超出上限 (${maxBytes} bytes)`));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function normalizeModeConfig(input: Partial<GotenbergMockModeConfig> | undefined): GotenbergMockModeConfig {
  const rawMode = String(input?.mode ?? 'ok').trim().toLowerCase();
  if (!ALLOWED_MODES.has(rawMode)) {
    throw new Error(`非法 Gotenberg Mock 模式: ${rawMode}（仅支持 ok/redirect/oversize/error）`);
  }
  const pdfPageCount =
    input?.pdfPageCount !== undefined && Number.isFinite(input.pdfPageCount) && input.pdfPageCount > 0
      ? Math.min(200, Math.floor(input.pdfPageCount))
      : 2;
  const oversizeBytes =
    input?.oversizeBytes !== undefined && Number.isFinite(input.oversizeBytes) && input.oversizeBytes > 1024
      ? Math.floor(input.oversizeBytes)
      : DEFAULT_OVERSIZE_BYTES;
  const errorStatus =
    input?.errorStatus !== undefined &&
    Number.isFinite(input.errorStatus) &&
    input.errorStatus >= 400 &&
    input.errorStatus <= 599
      ? Math.floor(input.errorStatus)
      : DEFAULT_ERROR_STATUS;
  return {
    mode: rawMode as GotenbergMockMode,
    redirectLocation: input?.redirectLocation?.trim() || DEFAULT_REDIRECT_LOCATION,
    oversizeBytes,
    errorStatus,
    errorMessage: input?.errorMessage?.trim() || 'mock_gotenberg_error',
    pdfPageCount,
    pdfLines: Array.isArray(input?.pdfLines)
      ? input.pdfLines.map((line) => String(line))
      : undefined,
  };
}

function streamOversizePdfResponse(res: ServerResponse, totalBytes: number): void {
  const targetBytes = Math.max(PDF_HEADER_PREFIX.length + 1, totalBytes);
  res.statusCode = 200;
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Length', String(targetBytes));
  res.write(PDF_HEADER_PREFIX);

  const chunkSize = 64 * 1024;
  const fillerChunk = Buffer.alloc(chunkSize, 0x20);
  let remaining = targetBytes - PDF_HEADER_PREFIX.length;

  const pump = (): void => {
    while (remaining > 0) {
      const slice = remaining >= chunkSize ? fillerChunk : fillerChunk.subarray(0, remaining);
      remaining -= slice.length;
      if (remaining === 0) {
        res.end(slice);
        return;
      }
      if (!res.write(slice)) {
        res.once('drain', pump);
        return;
      }
    }
    res.end();
  };
  pump();
}

function normalizeHostForUrl(host: string): string {
  return host.includes(':') && !host.startsWith('[') ? `[${host}]` : host;
}

/**
 * 启动本地零后门可控 Mock Gotenberg HTTP 服务。
 *
 * @param options 监听主机、端口与初始故障注入模式
 * @return 可控服务句柄（含模式切换、请求抓取、重置与关闭方法）
 */
export async function startGotenbergMockServer(
  options: StartGotenbergMockServerOptions = {},
): Promise<GotenbergMockServerHandle> {
  const host = options.host ?? DEFAULT_HOST;
  const port = options.port ?? 0;

  let currentConfig: GotenbergMockModeConfig = normalizeModeConfig(options.initialMode);
  let requestSeq = 0;
  const requests: CapturedGotenbergRequest[] = [];

  const handleRequest = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const rawUrl = req.url ?? '/';
    const parsedUrl = new URL(rawUrl, `http://${normalizeHostForUrl(host)}`);
    const pathname = parsedUrl.pathname;
    const method = (req.method ?? 'GET').toUpperCase();

    // 1. Gotenberg 健康探活与内部控制面接口
    if (method === 'GET' && pathname === '/health') {
      sendJson(res, 200, { status: 'up' });
      return;
    }

    if (method === 'GET' && pathname === '/__mock/health') {
      sendJson(res, 200, {
        status: 'ok',
        mode: currentConfig.mode,
        requestCount: requests.length,
      });
      return;
    }

    if (method === 'POST' && pathname === '/__mock/mode') {
      const bodyBuf = await readRequestBodyBuffer(req, 64 * 1024);
      const parsed = bodyBuf.length > 0 ? (JSON.parse(bodyBuf.toString('utf8')) as Partial<GotenbergMockModeConfig>) : {};
      currentConfig = normalizeModeConfig(parsed);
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
      const bodyBuf = await readRequestBodyBuffer(req, 16 * 1024);
      const parsed =
        bodyBuf.length > 0
          ? (JSON.parse(bodyBuf.toString('utf8')) as GotenbergMockResetOptions)
          : {};
      requests.length = 0;
      if (parsed.resetMode !== false) {
        currentConfig = normalizeModeConfig({ mode: 'ok' });
      }
      sendJson(res, 200, { status: 'ok', mode: currentConfig.mode });
      return;
    }

    // 2. Gotenberg 转换端点（校验 LibreOffice 入站 ZIP 魔数并按当前模式返回或注入故障）
    if (
      method === 'POST' &&
      (pathname === '/forms/libreoffice/convert' || pathname === '/forms/chromium/convert/html')
    ) {
      const payload = await readRequestBodyBuffer(req);
      const hasZipMagic = payload.indexOf(ZIP_MAGIC_BYTES) >= 0;
      const contentType = String(req.headers['content-type'] ?? '');
      const snapshot = currentConfig;

      const record: CapturedGotenbergRequest = {
        id: ++requestSeq,
        receivedAt: new Date().toISOString(),
        method,
        path: pathname,
        contentType,
        contentLength: payload.length,
        hasZipMagic,
        respondedStatus: 200,
        mode: snapshot.mode,
      };

      if (pathname === '/forms/libreoffice/convert' && !hasZipMagic) {
        record.respondedStatus = 400;
        requests.push(record);
        sendJson(res, 400, { error: 'invalid_docx_missing_zip_magic' });
        return;
      }

      if (snapshot.mode === 'redirect') {
        record.respondedStatus = 302;
        requests.push(record);
        res.statusCode = 302;
        res.setHeader('Location', snapshot.redirectLocation || DEFAULT_REDIRECT_LOCATION);
        res.setHeader('Cache-Control', 'no-store');
        res.end();
        return;
      }

      if (snapshot.mode === 'error') {
        const status = snapshot.errorStatus ?? DEFAULT_ERROR_STATUS;
        record.respondedStatus = status;
        requests.push(record);
        sendJson(res, status, { error: snapshot.errorMessage || 'mock_gotenberg_error' });
        return;
      }

      if (snapshot.mode === 'oversize') {
        record.respondedStatus = 200;
        requests.push(record);
        streamOversizePdfResponse(res, snapshot.oversizeBytes ?? DEFAULT_OVERSIZE_BYTES);
        return;
      }

      const pdfBytes = createMinimalPdfBytes(snapshot.pdfPageCount ?? 2, {
        lines: snapshot.pdfLines,
      });
      record.respondedStatus = 200;
      requests.push(record);
      res.statusCode = 200;
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Content-Length', String(pdfBytes.length));
      res.end(pdfBytes);
      return;
    }

    sendJson(res, 404, { error: 'not_found', path: pathname });
  };

  const server = http.createServer((req, res) => {
    void handleRequest(req, res).catch((err) => {
      if (!res.headersSent) {
        sendJson(res, 400, {
          error: err instanceof Error ? err.message : 'gotenberg_mock_request_error',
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
    throw new Error('无法解析 Mock Gotenberg 监听地址');
  }
  const actualPort = addr.port;
  const baseUrl = `http://${normalizeHostForUrl(host)}:${actualPort}`;

  return {
    baseUrl,
    host,
    port: actualPort,
    setMode(config: GotenbergMockModeConfig): void {
      currentConfig = normalizeModeConfig(config);
    },
    getMode(): GotenbergMockModeConfig {
      return { ...currentConfig };
    },
    getRequests(filter?: { afterId?: number; path?: string }): CapturedGotenbergRequest[] {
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
    reset(resetOptions?: GotenbergMockResetOptions): void {
      requests.length = 0;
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
 * 远程操控独立托管 Mock Gotenberg 进程的轻量 HTTP 客户端。
 */
export class GotenbergMockClient {
  readonly baseUrl: string;

  constructor(baseUrl: string) {
    this.baseUrl = baseUrl.replace(/\/+$/, '');
  }

  /**
   * 探测 Mock Gotenberg 控制面健康状态与当前故障模式。
   */
  async health(): Promise<{ status: string; mode: GotenbergMockMode; requestCount: number }> {
    const resp = await fetch(`${this.baseUrl}/__mock/health`, {
      method: 'GET',
      signal: AbortSignal.timeout(10_000),
    });
    if (!resp.ok) {
      throw new Error(`GotenbergMockClient health 失败: HTTP ${resp.status}`);
    }
    return (await resp.json()) as { status: string; mode: GotenbergMockMode; requestCount: number };
  }

  /**
   * 动态切换故障注入模式（`ok` / `redirect` / `oversize` / `error`）。
   *
   * @param config 目标模式配置
   */
  async setMode(config: GotenbergMockModeConfig): Promise<void> {
    const resp = await fetch(`${this.baseUrl}/__mock/mode`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(config),
      signal: AbortSignal.timeout(10_000),
    });
    if (!resp.ok) {
      throw new Error(`GotenbergMockClient setMode 失败: HTTP ${resp.status}`);
    }
  }

  /**
   * 拉取入站转换请求抓取记录。
   *
   * @param filter 可选增量游标与路径过滤
   */
  async getRequests(filter: { afterId?: number; path?: string } = {}): Promise<CapturedGotenbergRequest[]> {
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
      throw new Error(`GotenbergMockClient getRequests 失败: HTTP ${resp.status}`);
    }
    const payload = (await resp.json()) as { requests?: CapturedGotenbergRequest[] };
    return Array.isArray(payload.requests) ? payload.requests : [];
  }

  /**
   * 清空已采集请求记录（默认同步重置回 `ok` 模式）。
   *
   * @param options 重置选项
   */
  async reset(options: GotenbergMockResetOptions = {}): Promise<void> {
    const resp = await fetch(`${this.baseUrl}/__mock/reset`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(options),
      signal: AbortSignal.timeout(10_000),
    });
    if (!resp.ok) {
      throw new Error(`GotenbergMockClient reset 失败: HTTP ${resp.status}`);
    }
  }
}

function printCliHelp(): void {
  process.stdout.write(
    [
      '用法: node e2e/src/mocks/gotenberg-mock-server.ts [选项]',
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

  const handle = await startGotenbergMockServer({ host, port });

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

  process.stdout.write(`Gotenberg Mock Server ready on ${handle.baseUrl}\n`);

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
