import fs from 'node:fs';
import http, { type IncomingMessage, type ServerResponse } from 'node:http';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

/**
 * 本地零后门多协议 OpenAI / 阿里百炼离线可控 Mock HTTP 服务：
 * 实现 `/v1/chat/completions`（JSON 同步 + `text/event-stream` 流式 `delta.reasoning_content` 与慢速可取消流）、
 * `/v1/embeddings`（确定性 L2 归一化多维向量与固定维度失配仿真）、
 * `/v1/rerank`（OpenAI 兼容重排）与 `/api/v1/services/rerank/text-rerank/text-rerank`（阿里百炼原生重排），
 * 并提供 `/__mock/{health,mode,requests,reset}` 控制面，供全栈离线双态双端 `@ext-ai` E2E 验收使用。
 *
 * @author Ateng
 * @since 2026-12-17
 */

export type OpenAiMockMode = 'ok' | 'error' | 'slow';

export interface OpenAiMockModeConfig {
  mode: OpenAiMockMode;
  errorStatus?: number;
  errorMessage?: string;
  slowChunkDelayMs?: number;
  slowChunkCount?: number;
  replySuffix?: string;
}

export interface CapturedOpenAiRequest {
  id: number;
  receivedAt: string;
  method: string;
  path: string;
  model: string;
  stream: boolean;
  promptPreview: string;
  authorizationPresent: boolean;
  headers: Record<string, string>;
  respondedStatus: number;
  mode: OpenAiMockMode;
  aborted: boolean;
}

export interface StartOpenAiMockServerOptions {
  host?: string;
  port?: number;
  initialMode?: OpenAiMockModeConfig;
}

export interface OpenAiMockResetOptions {
  resetMode?: boolean;
}

export interface OpenAiMockServerHandle {
  readonly baseUrl: string;
  readonly host: string;
  readonly port: number;
  setMode(config: OpenAiMockModeConfig): void;
  getMode(): OpenAiMockModeConfig;
  getRequests(filter?: { afterId?: number; path?: string }): CapturedOpenAiRequest[];
  reset(options?: OpenAiMockResetOptions): void;
  close(): Promise<void>;
}

interface ChatMessageInput {
  role?: string;
  content?: unknown;
}

interface RerankScoreItem {
  index: number;
  relevance_score: number;
}

const DEFAULT_HOST = '127.0.0.1';
const DEFAULT_ERROR_STATUS = 500;
const DEFAULT_SLOW_CHUNK_DELAY_MS = 220;
const DEFAULT_SLOW_CHUNK_COUNT = 24;
const MAX_REQUEST_BODY_BYTES = 10 * 1024 * 1024;
const ALLOWED_MODES = new Set<string>(['ok', 'error', 'slow']);

function normalizeHostForUrl(host: string): string {
  return host.includes(':') && !host.startsWith('[') ? `[${host}]` : host;
}

function sendJson(res: ServerResponse, statusCode: number, body: unknown): void {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(body));
}

async function readRequestBodyBuffer(
  req: IncomingMessage,
  maxBytes = MAX_REQUEST_BODY_BYTES,
): Promise<Buffer> {
  return new Promise<Buffer>((resolve, reject) => {
    const chunks: Buffer[] = [];
    let totalBytes = 0;

    req.on('data', (chunk: Buffer) => {
      totalBytes += chunk.length;
      if (totalBytes > maxBytes) {
        reject(new Error(`OpenAI Mock 请求体超出上限 (${maxBytes} bytes)`));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function normalizeModeConfig(
  input: Partial<OpenAiMockModeConfig> | undefined,
): OpenAiMockModeConfig {
  const rawMode = String(input?.mode ?? 'ok')
    .trim()
    .toLowerCase();
  if (!ALLOWED_MODES.has(rawMode)) {
    throw new Error(`非法 OpenAI Mock 模式: ${rawMode}（仅支持 ok/error/slow）`);
  }
  const errorStatus =
    input?.errorStatus !== undefined &&
    Number.isFinite(input.errorStatus) &&
    input.errorStatus >= 400 &&
    input.errorStatus <= 599
      ? Math.floor(input.errorStatus)
      : DEFAULT_ERROR_STATUS;
  const slowChunkDelayMs =
    input?.slowChunkDelayMs !== undefined &&
    Number.isFinite(input.slowChunkDelayMs) &&
    input.slowChunkDelayMs >= 20
      ? Math.min(5000, Math.floor(input.slowChunkDelayMs))
      : DEFAULT_SLOW_CHUNK_DELAY_MS;
  const slowChunkCount =
    input?.slowChunkCount !== undefined &&
    Number.isFinite(input.slowChunkCount) &&
    input.slowChunkCount >= 2
      ? Math.min(120, Math.floor(input.slowChunkCount))
      : DEFAULT_SLOW_CHUNK_COUNT;

  return {
    mode: rawMode as OpenAiMockMode,
    errorStatus,
    errorMessage: input?.errorMessage?.trim() || 'mock_openai_upstream_error',
    slowChunkDelayMs,
    slowChunkCount,
    replySuffix: input?.replySuffix !== undefined ? String(input.replySuffix) : undefined,
  };
}

function flattenHeaders(req: IncomingMessage): Record<string, string> {
  const result: Record<string, string> = {};
  for (const [key, val] of Object.entries(req.headers)) {
    if (val === undefined) {
      continue;
    }
    const lowerKey = key.toLowerCase();
    // 出于最小日志约束，不原样落盘 Authorization 凭据文本，仅记录其存在状态于独立字段
    if (lowerKey === 'authorization') {
      continue;
    }
    result[lowerKey] = Array.isArray(val) ? val.join(', ') : val;
  }
  return result;
}

function extractTextFromMessageContent(content: unknown): string {
  if (typeof content === 'string') {
    return content;
  }
  if (Array.isArray(content)) {
    return content
      .map((item) => {
        if (typeof item === 'string') {
          return item;
        }
        if (item && typeof item === 'object' && 'text' in item) {
          return String((item as { text?: unknown }).text ?? '');
        }
        return '';
      })
      .join(' ');
  }
  return '';
}

function extractChatPromptSummary(messages: ChatMessageInput[]): {
  fullPrompt: string;
  lastUserMessage: string;
} {
  const parts: string[] = [];
  let lastUserMessage = '';
  for (const msg of messages) {
    const text = extractTextFromMessageContent(msg.content).trim();
    if (!text) {
      continue;
    }
    parts.push(text);
    if (String(msg.role ?? '').toLowerCase() === 'user') {
      lastUserMessage = text;
    }
  }
  return {
    fullPrompt: parts.join('\n'),
    lastUserMessage,
  };
}

function sanitizeSafeEchoHint(rawUserText: string): string {
  const collapsed = rawUserText
    .replace(/[<>"'`]/g, ' ')
    .replace(/1\d{10}/g, '138****0000')
    .replace(/sk-[A-Za-z0-9_-]{6,}/g, 'sk-***')
    .replace(/\s+/g, ' ')
    .trim();
  if (!collapsed) {
    return '企业AI知识库';
  }
  return collapsed.length > 48 ? `${collapsed.slice(0, 48)}...` : collapsed;
}

function resolveEmbeddingDimension(model: string, requestedDimensions: unknown): number {
  const fixedMatch = /fixed[-_]?(\d+)d?/i.exec(model);
  if (fixedMatch?.[1]) {
    const fixedDim = Number.parseInt(fixedMatch[1], 10);
    if (Number.isFinite(fixedDim) && fixedDim > 0 && fixedDim <= 4096) {
      return fixedDim;
    }
  }
  if (
    typeof requestedDimensions === 'number' &&
    Number.isFinite(requestedDimensions) &&
    requestedDimensions > 0 &&
    requestedDimensions <= 4096
  ) {
    return Math.floor(requestedDimensions);
  }
  const modelDimMatch = /(\d+)d\b/i.exec(model);
  if (modelDimMatch?.[1]) {
    const modelDim = Number.parseInt(modelDimMatch[1], 10);
    if (Number.isFinite(modelDim) && modelDim > 0 && modelDim <= 4096) {
      return modelDim;
    }
  }
  if (model.includes('128')) {
    return 128;
  }
  if (model.includes('64')) {
    return 64;
  }
  if (model.includes('8')) {
    return 8;
  }
  if (model.includes('4')) {
    return 4;
  }
  return 64;
}

function tokenizeText(raw: string): string[] {
  const normalized = raw.toLowerCase().trim();
  if (!normalized) {
    return ['empty'];
  }
  const tokens: string[] = [];
  const wordMatches = normalized.match(/[a-z0-9_]+|[\u4e00-\u9fff]+/g) ?? [];
  for (const segment of wordMatches) {
    if (segment.length <= 1) {
      tokens.push(segment);
      continue;
    }
    tokens.push(segment);
    if (/^[\u4e00-\u9fff]+$/.test(segment)) {
      for (let i = 0; i < segment.length - 1; i += 1) {
        tokens.push(segment.slice(i, i + 2));
      }
    }
  }
  return tokens.length > 0 ? tokens : [normalized];
}

function fnv1aHash(token: string, seed: number): number {
  let hash = (0x811c9dc5 ^ seed) >>> 0;
  for (let i = 0; i < token.length; i += 1) {
    hash ^= token.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash >>> 0;
}

/**
 * 基于确定性词元哈希计算 L2 归一化向量，保证相似文本具备显著更高的余弦相似度。
 *
 * @param text      输入文本
 * @param dimension 目标向量维度
 * @return L2 归一化后的浮点数组
 */
export function computeDeterministicEmbedding(text: string, dimension: number): number[] {
  const safeDim = Math.max(1, Math.floor(dimension));
  const vec = new Float64Array(safeDim);
  const tokens = tokenizeText(text);

  for (const token of tokens) {
    const bucketA = fnv1aHash(token, 17) % safeDim;
    const bucketB = fnv1aHash(token, 97) % safeDim;
    const signA = (fnv1aHash(token, 53) & 1) === 0 ? 1 : -1;
    vec[bucketA] = (vec[bucketA] ?? 0) + signA * 1.0;
    vec[bucketB] = (vec[bucketB] ?? 0) + signA * 0.5;
  }

  let sumSq = 0;
  for (let i = 0; i < safeDim; i += 1) {
    const val = vec[i] ?? 0;
    sumSq += val * val;
  }
  const norm = sumSq > 1e-12 ? Math.sqrt(sumSq) : 1;
  const normalized: number[] = new Array<number>(safeDim);
  for (let i = 0; i < safeDim; i += 1) {
    normalized[i] = Number(((vec[i] ?? 0) / norm).toFixed(6));
  }
  return normalized;
}

/**
 * 计算两条同维向量的余弦相似度。
 *
 * @param left  左向量
 * @param right 右向量
 * @return 余弦相似度（`[-1, 1]`）
 */
export function cosineSimilarity(left: readonly number[], right: readonly number[]): number {
  const len = Math.min(left.length, right.length);
  if (len === 0) {
    return 0;
  }
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < len; i += 1) {
    const a = left[i] ?? 0;
    const b = right[i] ?? 0;
    dot += a * b;
    normA += a * a;
    normB += b * b;
  }
  if (normA <= 1e-12 || normB <= 1e-12) {
    return 0;
  }
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

function scoreRerankDocuments(
  query: string,
  documents: string[],
  topN?: number,
): RerankScoreItem[] {
  const queryTokens = new Set(tokenizeText(query));
  const scored: RerankScoreItem[] = documents.map((doc, index) => {
    const docTokens = tokenizeText(doc);
    let hits = 0;
    for (const token of docTokens) {
      if (queryTokens.has(token)) {
        hits += 1;
      }
    }
    const baseScore =
      docTokens.length > 0 ? Math.min(0.99, 0.35 + (hits / Math.max(queryTokens.size, 1)) * 0.6) : 0.1;
    // 为相同得分文档保留稳定确定性微调序，便于索引号精确校验
    const relevanceScore = Number(Math.max(0.05, baseScore - index * 0.001).toFixed(4));
    return { index, relevance_score: relevanceScore };
  });

  scored.sort((a, b) => b.relevance_score - a.relevance_score);
  if (topN !== undefined && Number.isFinite(topN) && topN > 0) {
    return scored.slice(0, Math.floor(topN));
  }
  return scored;
}

function writeOpenAiSseChunk(res: ServerResponse, payload: unknown): boolean {
  if (res.destroyed || res.writableEnded) {
    return false;
  }
  return res.write(`data: ${JSON.stringify(payload)}\n\n`);
}

function sleepMs(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

/**
 * 启动本地零后门多协议 OpenAI / DashScope 离线 Mock HTTP 服务。
 *
 * @param options 监听主机、端口与初始故障注入模式
 * @return 可控服务句柄（含模式切换、请求抓取、重置与关闭方法）
 */
export async function startOpenAiMockServer(
  options: StartOpenAiMockServerOptions = {},
): Promise<OpenAiMockServerHandle> {
  const host = options.host ?? DEFAULT_HOST;
  const port = options.port ?? 0;

  let currentConfig: OpenAiMockModeConfig = normalizeModeConfig(options.initialMode);
  let requestSeq = 0;
  const requests: CapturedOpenAiRequest[] = [];

  const handleRequest = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const rawUrl = req.url ?? '/';
    const parsedUrl = new URL(rawUrl, `http://${normalizeHostForUrl(host)}`);
    const pathname = parsedUrl.pathname;
    const method = (req.method ?? 'GET').toUpperCase();

    // 1. 控制面与健康检查端点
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
      const parsed =
        bodyBuf.length > 0
          ? (JSON.parse(bodyBuf.toString('utf8')) as Partial<OpenAiMockModeConfig>)
          : {};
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
        bodyBuf.length > 0 ? (JSON.parse(bodyBuf.toString('utf8')) as OpenAiMockResetOptions) : {};
      requests.length = 0;
      if (parsed.resetMode !== false) {
        currentConfig = normalizeModeConfig({ mode: 'ok' });
      }
      sendJson(res, 200, { status: 'ok', mode: currentConfig.mode });
      return;
    }

    // 2. Chat & Streaming（兼容 /v1/chat/completions 与 /chat/completions）
    if (
      method === 'POST' &&
      (pathname === '/v1/chat/completions' || pathname === '/chat/completions')
    ) {
      const bodyBuf = await readRequestBodyBuffer(req);
      const payload = (
        bodyBuf.length > 0 ? JSON.parse(bodyBuf.toString('utf8')) : {}
      ) as {
        model?: string;
        stream?: boolean;
        messages?: ChatMessageInput[];
        max_tokens?: number;
      };
      const snapshot = currentConfig;
      const model = String(payload.model ?? 'mock-gpt-4o');
      const stream = Boolean(payload.stream);
      const messages = Array.isArray(payload.messages) ? payload.messages : [];
      const { fullPrompt, lastUserMessage } = extractChatPromptSummary(messages);
      const authorizationPresent = Boolean(req.headers['authorization']);

      const record: CapturedOpenAiRequest = {
        id: ++requestSeq,
        receivedAt: new Date().toISOString(),
        method,
        path: pathname,
        model,
        stream,
        promptPreview: lastUserMessage.slice(0, 120),
        authorizationPresent,
        headers: flattenHeaders(req),
        respondedStatus: 200,
        mode: snapshot.mode,
        aborted: false,
      };

      if (snapshot.mode === 'error') {
        const status = snapshot.errorStatus ?? DEFAULT_ERROR_STATUS;
        record.respondedStatus = status;
        requests.push(record);
        sendJson(res, status, {
          error: {
            message: snapshot.errorMessage || 'mock_openai_upstream_error',
            type: 'mock_openai_error',
          },
        });
        return;
      }

      requests.push(record);
      const safeHint = sanitizeSafeEchoHint(lastUserMessage);
      const suffixText = snapshot.replySuffix ? ` ${snapshot.replySuffix}` : '';

      if (!stream) {
        const isPingProbe =
          lastUserMessage.trim().toLowerCase() === 'ping' && payload.max_tokens === 1;
        const replyContent = isPingProbe
          ? 'pong'
          : `<think>已完成主题检索与安全校对：${safeHint}。</think>根据知识库片段 [1]，${safeHint} 的离线模拟回答已就绪。${suffixText}`.trim();
        sendJson(res, 200, {
          id: `chatcmpl-mock-${record.id}`,
          object: 'chat.completion',
          created: Math.floor(Date.now() / 1000),
          model,
          choices: [
            {
              index: 0,
              message: { role: 'assistant', content: replyContent },
              finish_reason: 'stop',
            },
          ],
          usage: {
            prompt_tokens: Math.max(4, Math.ceil(fullPrompt.length / 4)),
            completion_tokens: Math.max(1, Math.ceil(replyContent.length / 4)),
            total_tokens:
              Math.max(4, Math.ceil(fullPrompt.length / 4)) +
              Math.max(1, Math.ceil(replyContent.length / 4)),
          },
        });
        return;
      }

      // 流式分支：强制下发 text/event-stream;charset=UTF-8 以配合 ReasoningContentSseInterceptor
      res.statusCode = 200;
      res.setHeader('Content-Type', 'text/event-stream;charset=UTF-8');
      res.setHeader('Cache-Control', 'no-cache');
      res.setHeader('X-Accel-Buffering', 'no');

      let clientAborted = false;
      const markAborted = (): void => {
        clientAborted = true;
        record.aborted = true;
      };
      req.on('aborted', markAborted);
      res.on('close', () => {
        if (!res.writableEnded) {
          markAborted();
        }
      });

      const completionId = `chatcmpl-mock-${record.id}`;
      const createdSec = Math.floor(Date.now() / 1000);
      const emitDelta = (delta: Record<string, unknown>, finishReason: string | null = null): void => {
        writeOpenAiSseChunk(res, {
          id: completionId,
          object: 'chat.completion.chunk',
          created: createdSec,
          model,
          choices: [{ index: 0, delta, finish_reason: finishReason }],
        });
      };

      emitDelta({
        role: 'assistant',
        reasoning_content: `正在解析请求（${safeHint}）并比对企业知识库检索片段。`,
      });

      const useSlowStream =
        snapshot.mode === 'slow' ||
        fullPrompt.includes('SLOW_STREAM') ||
        fullPrompt.includes('CANCEL_ME');

      if (useSlowStream) {
        const totalChunks = snapshot.slowChunkCount ?? DEFAULT_SLOW_CHUNK_COUNT;
        const delayMs = snapshot.slowChunkDelayMs ?? DEFAULT_SLOW_CHUNK_DELAY_MS;
        for (let idx = 1; idx <= totalChunks; idx += 1) {
          if (clientAborted || res.destroyed) {
            return;
          }
          await sleepMs(delayMs);
          if (clientAborted || res.destroyed) {
            return;
          }
          emitDelta({
            content: idx === 1 ? `慢流响应片段[1]-${idx}：` : `第${idx}段增量文本；`,
          });
        }
      } else {
        emitDelta({
          reasoning_content: '已确认检索片段可信度与引用编号映射 [1]。',
        });
        emitDelta({
          content: `根据知识库参考片段 [1]，关于「${safeHint}」的核验结论如下：`,
        });
        emitDelta({
          content: `企业 AI 链路（RAG 检索、思考链折叠与引文溯源）工作正常。${suffixText}`.trim(),
        });
      }

      if (clientAborted || res.destroyed) {
        return;
      }

      emitDelta({}, 'stop');
      const promptTokens = Math.max(8, Math.ceil(fullPrompt.length / 4));
      const completionTokens = useSlowStream ? 48 : 32;
      writeOpenAiSseChunk(res, {
        id: completionId,
        object: 'chat.completion.chunk',
        created: createdSec,
        model,
        choices: [],
        usage: {
          prompt_tokens: promptTokens,
          completion_tokens: completionTokens,
          total_tokens: promptTokens + completionTokens,
        },
      });
      if (!res.destroyed && !res.writableEnded) {
        res.write('data: [DONE]\n\n');
        res.end();
      }
      return;
    }

    // 3. 向量嵌入 Embeddings（兼容 /v1/embeddings 与 /embeddings）
    if (method === 'POST' && (pathname === '/v1/embeddings' || pathname === '/embeddings')) {
      const bodyBuf = await readRequestBodyBuffer(req);
      const payload = (
        bodyBuf.length > 0 ? JSON.parse(bodyBuf.toString('utf8')) : {}
      ) as {
        model?: string;
        input?: string | string[];
        dimensions?: unknown;
      };
      const snapshot = currentConfig;
      const model = String(payload.model ?? 'mock-emb-64d');
      const rawInputs = Array.isArray(payload.input)
        ? payload.input.map((item) => String(item))
        : [String(payload.input ?? '')];

      const record: CapturedOpenAiRequest = {
        id: ++requestSeq,
        receivedAt: new Date().toISOString(),
        method,
        path: pathname,
        model,
        stream: false,
        promptPreview: rawInputs.join(' | ').slice(0, 120),
        authorizationPresent: Boolean(req.headers['authorization']),
        headers: flattenHeaders(req),
        respondedStatus: 200,
        mode: snapshot.mode,
        aborted: false,
      };

      if (snapshot.mode === 'error') {
        const status = snapshot.errorStatus ?? DEFAULT_ERROR_STATUS;
        record.respondedStatus = status;
        requests.push(record);
        sendJson(res, status, {
          error: {
            message: snapshot.errorMessage || 'mock_embedding_error',
            type: 'mock_openai_error',
          },
        });
        return;
      }

      requests.push(record);
      const dimension = resolveEmbeddingDimension(model, payload.dimensions);
      const data = rawInputs.map((text, index) => ({
        object: 'embedding',
        index,
        embedding: computeDeterministicEmbedding(text, dimension),
      }));
      const totalChars = rawInputs.reduce((sum, item) => sum + item.length, 0);
      const tokens = Math.max(1, Math.ceil(totalChars / 4));
      sendJson(res, 200, {
        object: 'list',
        model,
        data,
        usage: {
          prompt_tokens: tokens,
          total_tokens: tokens,
        },
      });
      return;
    }

    // 4. OpenAI 兼容重排（/v1/rerank 与 /rerank）与阿里百炼原生重排（/api/v1/services/rerank/text-rerank/text-rerank）
    const isDashScopePath = pathname === '/api/v1/services/rerank/text-rerank/text-rerank';
    const isOpenAiRerankPath = pathname === '/v1/rerank' || pathname === '/rerank';
    if (method === 'POST' && (isDashScopePath || isOpenAiRerankPath || pathname === '/')) {
      const bodyBuf = await readRequestBodyBuffer(req);
      const payload = (
        bodyBuf.length > 0 ? JSON.parse(bodyBuf.toString('utf8')) : {}
      ) as {
        model?: string;
        query?: string;
        documents?: unknown[];
        texts?: unknown[];
        top_n?: number;
        top_k?: number;
        input?: { query?: string; documents?: unknown[] };
        parameters?: { top_n?: number };
      };
      const looksLikeDashScope =
        isDashScopePath || (payload.input !== undefined && Array.isArray(payload.input.documents));
      if (!isDashScopePath && !isOpenAiRerankPath && !looksLikeDashScope) {
        sendJson(res, 404, { error: 'not_found', path: pathname });
        return;
      }

      const snapshot = currentConfig;
      const model = String(payload.model ?? 'mock-rerank');
      const query = looksLikeDashScope
        ? String(payload.input?.query ?? '')
        : String(payload.query ?? '');
      const rawDocs = looksLikeDashScope
        ? payload.input?.documents ?? []
        : payload.documents ?? payload.texts ?? [];
      const documents = rawDocs.map((item) =>
        typeof item === 'string'
          ? item
          : item && typeof item === 'object' && 'text' in item
            ? String((item as { text?: unknown }).text ?? '')
            : String(item ?? ''),
      );
      const topN = looksLikeDashScope ? payload.parameters?.top_n : payload.top_n ?? payload.top_k;

      const record: CapturedOpenAiRequest = {
        id: ++requestSeq,
        receivedAt: new Date().toISOString(),
        method,
        path: pathname,
        model,
        stream: false,
        promptPreview: `${query} (${documents.length} docs)`.slice(0, 120),
        authorizationPresent: Boolean(req.headers['authorization']),
        headers: flattenHeaders(req),
        respondedStatus: 200,
        mode: snapshot.mode,
        aborted: false,
      };

      if (snapshot.mode === 'error') {
        const status = snapshot.errorStatus ?? DEFAULT_ERROR_STATUS;
        record.respondedStatus = status;
        requests.push(record);
        sendJson(res, status, {
          error: {
            message: snapshot.errorMessage || 'mock_rerank_error',
            type: 'mock_openai_error',
          },
        });
        return;
      }

      requests.push(record);
      const results = scoreRerankDocuments(query, documents, topN);
      if (looksLikeDashScope) {
        sendJson(res, 200, {
          request_id: `req-ds-mock-${record.id}`,
          output: { results },
          usage: { total_tokens: Math.max(1, documents.length * 4) },
        });
      } else {
        sendJson(res, 200, {
          id: `rerank-mock-${record.id}`,
          model,
          results,
        });
      }
      return;
    }

    sendJson(res, 404, { error: 'not_found', path: pathname });
  };

  const server = http.createServer((req, res) => {
    void handleRequest(req, res).catch((err) => {
      if (!res.headersSent) {
        sendJson(res, 400, {
          error: err instanceof Error ? err.message : 'openai_mock_request_error',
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
    throw new Error('无法解析 Mock OpenAI 服务监听地址');
  }
  const actualPort = addr.port;
  const baseUrl = `http://${normalizeHostForUrl(host)}:${actualPort}`;

  return {
    baseUrl,
    host,
    port: actualPort,
    setMode(config: OpenAiMockModeConfig): void {
      currentConfig = normalizeModeConfig(config);
    },
    getMode(): OpenAiMockModeConfig {
      return { ...currentConfig };
    },
    getRequests(filter?: { afterId?: number; path?: string }): CapturedOpenAiRequest[] {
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
    reset(resetOptions?: OpenAiMockResetOptions): void {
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
 * 远程操控独立托管多协议 Mock OpenAI 进程的轻量 HTTP 客户端。
 */
export class OpenAiMockClient {
  readonly baseUrl: string;

  constructor(baseUrl: string) {
    this.baseUrl = baseUrl.replace(/\/+$/, '');
  }

  /**
   * 探测 Mock OpenAI 服务控制面健康状态与当前模式。
   */
  async health(): Promise<{ status: string; mode: OpenAiMockMode; requestCount: number }> {
    const resp = await fetch(`${this.baseUrl}/__mock/health`, {
      method: 'GET',
      signal: AbortSignal.timeout(10_000),
    });
    if (!resp.ok) {
      throw new Error(`OpenAiMockClient health 失败: HTTP ${resp.status}`);
    }
    return (await resp.json()) as { status: string; mode: OpenAiMockMode; requestCount: number };
  }

  /**
   * 动态切换 Mock 服务运行模式（`ok` / `error` / `slow`）。
   *
   * @param config 目标模式配置
   */
  async setMode(config: OpenAiMockModeConfig): Promise<void> {
    const resp = await fetch(`${this.baseUrl}/__mock/mode`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(config),
      signal: AbortSignal.timeout(10_000),
    });
    if (!resp.ok) {
      throw new Error(`OpenAiMockClient setMode 失败: HTTP ${resp.status}`);
    }
  }

  /**
   * 拉取入站请求抓取记录（不含 Authorization 凭据明文）。
   *
   * @param filter 可选增量游标与路径过滤
   */
  async getRequests(
    filter: { afterId?: number; path?: string } = {},
  ): Promise<CapturedOpenAiRequest[]> {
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
      throw new Error(`OpenAiMockClient getRequests 失败: HTTP ${resp.status}`);
    }
    const payload = (await resp.json()) as { requests?: CapturedOpenAiRequest[] };
    return Array.isArray(payload.requests) ? payload.requests : [];
  }

  /**
   * 清空已采集请求记录（默认同步重置回 `ok` 模式）。
   *
   * @param options 重置选项
   */
  async reset(options: OpenAiMockResetOptions = {}): Promise<void> {
    const resp = await fetch(`${this.baseUrl}/__mock/reset`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(options),
      signal: AbortSignal.timeout(10_000),
    });
    if (!resp.ok) {
      throw new Error(`OpenAiMockClient reset 失败: HTTP ${resp.status}`);
    }
  }
}

function printCliHelp(): void {
  process.stdout.write(
    [
      '用法: node e2e/src/mocks/openai-mock-server.ts [选项]',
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

  const handle = await startOpenAiMockServer({ host, port });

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

  process.stdout.write(`OpenAI Mock Server ready on ${handle.baseUrl}\n`);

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
