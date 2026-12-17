import { afterEach, describe, expect, it } from 'vitest';
import {
  EXT_AI_EXTENSION_ID,
  EXT_AI_MENU_IDS,
  EXT_AI_RESULT_CODES,
  EXT_AI_SSE_EVENTS,
  EXT_AI_TABLES,
  SSRF_FORBIDDEN_MODEL_URLS,
  assertNamedSseLifecycle,
  assertNoSecretLeakage,
  assertPiiMaskedInAuditSummary,
  createDisguisedFakePdfBytes,
  createMinimalAiDocxBytes,
  createMinimalAiPdfBytes,
  createMinimalAiXlsxBytes,
  parseNamedSseTranscript,
} from '../../src/core/ext-ai-rules';
import { readZipEntries } from '../../src/core/zip-archive';
import {
  OpenAiMockClient,
  type OpenAiMockServerHandle,
  computeDeterministicEmbedding,
  cosineSimilarity,
  startOpenAiMockServer,
} from '../../src/mocks/openai-mock-server';

/**
 * `ext-ai` 纯规则夹具与多协议离线 OpenAI / DashScope Mock HTTP 服务单元测试。
 *
 * @author Ateng
 * @since 2026-12-17
 */

describe('ext-ai pure contract rules and fixtures', () => {
  it('locks 26 result codes, 18 menu seeds, 10 isolated tables, and 8 named SSE events', () => {
    expect(EXT_AI_EXTENSION_ID).toBe('ai');
    expect(Object.values(EXT_AI_RESULT_CODES)).toHaveLength(26);
    expect(EXT_AI_RESULT_CODES.AI_MODEL_NOT_FOUND).toBe(123001);
    expect(EXT_AI_RESULT_CODES.AI_GUARDRAIL_BLOCKED).toBe(123026);
    expect(EXT_AI_MENU_IDS).toHaveLength(18);
    expect(EXT_AI_MENU_IDS[0]).toBe('62000');
    expect(EXT_AI_MENU_IDS[EXT_AI_MENU_IDS.length - 1]).toBe('62503');
    expect(EXT_AI_TABLES).toHaveLength(10);
    expect(EXT_AI_SSE_EVENTS).toEqual([
      'meta',
      'rag_retrieved',
      'reasoning',
      'text',
      'guardrail_replaced',
      'citation',
      'done',
      'error',
    ]);
    expect(SSRF_FORBIDDEN_MODEL_URLS.length).toBeGreaterThanOrEqual(4);
  });

  it('parses and validates named SSE lifecycle transcripts strictly', () => {
    const transcript = [
      'event: meta',
      'data: {"streamId":"s-1","sessionId":"100","assistantMessageId":"200"}',
      '',
      'event: rag_retrieved',
      'data: [{"index":1,"docName":"manual.md","snippet":"知识库原文"}]',
      '',
      'event: reasoning',
      'data: 正在分析引用证据',
      '',
      'event: text',
      'data: 根据文档 [1]，',
      '',
      'event: text',
      'data: 结论如下。',
      '',
      'event: citation',
      'data: [{"index":1,"docName":"manual.md","snippet":"知识库原文"}]',
      '',
      'event: done',
      'data: [DONE]',
      '',
    ].join('\n');

    const events = parseNamedSseTranscript(transcript);
    expect(events.map((e) => e.event)).toEqual([
      'meta',
      'rag_retrieved',
      'reasoning',
      'text',
      'text',
      'citation',
      'done',
    ]);
    expect(() =>
      assertNamedSseLifecycle(events, {
        requireReasoning: true,
        requireCitations: true,
        requireRagRetrieved: true,
      }),
    ).not.toThrow();

    expect(() =>
      assertNamedSseLifecycle([
        { event: 'text', data: 'missing meta' },
        { event: 'done', data: '[DONE]' },
      ]),
    ).toThrow(/meta/);
  });

  it('generates valid PDF/DOCX/XLSX binaries and disguised fake PDF payloads', () => {
    const pdf = createMinimalAiPdfBytes(['ATENG_AI_E2E_PDF_LINE_1']);
    expect(pdf.subarray(0, 8).toString('ascii')).toBe('%PDF-1.4');
    expect(pdf.toString('ascii')).toContain('ATENG_AI_E2E_PDF_LINE_1');

    const docx = createMinimalAiDocxBytes(['企业 AI 知识库测试段落']);
    expect(docx.subarray(0, 4)).toEqual(Buffer.from([0x50, 0x4b, 0x03, 0x04]));
    const docxEntries = readZipEntries(docx);
    expect(docxEntries.get('word/document.xml')?.toString('utf8')).toContain('企业 AI 知识库测试段落');

    const xlsx = createMinimalAiXlsxBytes([
      ['条目', '规范'],
      ['ext-ai', 'rag-vector'],
    ]);
    expect(xlsx.subarray(0, 4)).toEqual(Buffer.from([0x50, 0x4b, 0x03, 0x04]));
    const xlsxEntries = readZipEntries(xlsx);
    expect(xlsxEntries.get('xl/worksheets/sheet1.xml')?.toString('utf8')).toContain('rag-vector');

    const fakePdf = createDisguisedFakePdfBytes();
    expect(fakePdf.subarray(0, 4).toString('ascii')).not.toBe('%PDF');
  });

  it('enforces secret leakage and audit PII masking assertions', () => {
    expect(() =>
      assertNoSecretLeakage('{"apiKey":"******"}', ['sk-secret-raw-123'], 'model vo'),
    ).not.toThrow();
    expect(() =>
      assertNoSecretLeakage('{"apiKey":"sk-secret-raw-123"}', ['sk-secret-raw-123'], 'model vo'),
    ).toThrow(/泄露/);

    expect(() =>
      assertPiiMaskedInAuditSummary('用户查询手机号 138****5678 与 sk-*** 摘要', '13812345678', 'sk-raw-123456'),
    ).not.toThrow();
    expect(() =>
      assertPiiMaskedInAuditSummary('泄露 13812345678 原文', '13812345678'),
    ).toThrow(/PII/);
  });
});

describe('openai-mock-server multi-protocol behavior', () => {
  let serverHandle: OpenAiMockServerHandle | null = null;

  afterEach(async () => {
    if (serverHandle) {
      await serverHandle.close();
      serverHandle = null;
    }
  });

  it('serves sync chat, SSE reasoning stream, deterministic 64d/128d embeddings, dual rerank, and fault control', async () => {
    serverHandle = await startOpenAiMockServer({ host: '127.0.0.1', port: 0 });
    const client = new OpenAiMockClient(serverHandle.baseUrl);
    const health = await client.health();
    expect(health.status).toBe('ok');
    expect(health.mode).toBe('ok');

    // 1. 同步 Chat
    const syncChatResp = await fetch(`${serverHandle.baseUrl}/v1/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer sk-mock-1' },
      body: JSON.stringify({
        model: 'gpt-4o-mini',
        messages: [{ role: 'user', content: 'ping' }],
        max_tokens: 1,
      }),
    });
    expect(syncChatResp.status).toBe(200);
    const syncChatJson = (await syncChatResp.json()) as {
      choices: Array<{ message: { content: string } }>;
    };
    expect(syncChatJson.choices[0]?.message.content).toBe('pong');

    // 2. 流式 Chat（含 delta.reasoning_content 与 usage + [DONE]）
    const streamChatResp = await fetch(`${serverHandle.baseUrl}/v1/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer sk-mock-1' },
      body: JSON.stringify({
        model: 'deepseek-reasoner',
        stream: true,
        messages: [{ role: 'user', content: '请总结考勤规定' }],
      }),
    });
    expect(streamChatResp.status).toBe(200);
    expect(streamChatResp.headers.get('content-type')).toContain('text/event-stream');
    const sseBody = await streamChatResp.text();
    expect(sseBody).toContain('"reasoning_content"');
    expect(sseBody).toContain('[1]');
    expect(sseBody).toContain('data: [DONE]');

    // 3. Embeddings（固定维度标签优先，支持刻意制造 128 vs 64 失配；同义词更高余弦相似度）
    const vQuery = computeDeterministicEmbedding('企业考勤制度说明', 64);
    const vMatch = computeDeterministicEmbedding('企业考勤制度详细规则说明', 64);
    const vOther = computeDeterministicEmbedding('量子物理天文观测星表', 64);
    expect(vQuery).toHaveLength(64);
    expect(cosineSimilarity(vQuery, vMatch)).toBeGreaterThan(cosineSimilarity(vQuery, vOther));

    const embResp = await fetch(`${serverHandle.baseUrl}/v1/embeddings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: 'mock-emb-fixed-64d',
        dimensions: 128,
        input: ['第一段', '第二段'],
      }),
    });
    const embJson = (await embResp.json()) as {
      data: Array<{ embedding: number[] }>;
    };
    expect(embJson.data).toHaveLength(2);
    expect(embJson.data[0]?.embedding).toHaveLength(64);

    // 4. OpenAI RERANK & DashScope RERANK
    const openAiRerankResp = await fetch(`${serverHandle.baseUrl}/v1/rerank`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: 'bge-reranker',
        query: '加班调休制度',
        documents: ['食堂菜单安排', '企业加班调休审批流程说明'],
        top_n: 2,
      }),
    });
    const openAiRerankJson = (await openAiRerankResp.json()) as {
      results: Array<{ index: number; relevance_score: number }>;
    };
    expect(openAiRerankJson.results[0]?.index).toBe(1);

    const dsRerankResp = await fetch(
      `${serverHandle.baseUrl}/api/v1/services/rerank/text-rerank/text-rerank`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: 'gte-rerank',
          input: {
            query: '年假计算办法',
            documents: ['报销发票指南', '员工年假天数计算与申请办法'],
          },
          parameters: { top_n: 1 },
        }),
      },
    );
    const dsRerankJson = (await dsRerankResp.json()) as {
      output: { results: Array<{ index: number; relevance_score: number }> };
    };
    expect(dsRerankJson.output.results).toEqual([
      expect.objectContaining({ index: 1 }),
    ]);

    // 5. 故障切换与请求捕获
    await client.setMode({ mode: 'error', errorStatus: 503, errorMessage: 'rate_limit_upstream' });
    const errResp = await fetch(`${serverHandle.baseUrl}/v1/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: 'gpt-4o-mini', messages: [{ role: 'user', content: 'hi' }] }),
    });
    expect(errResp.status).toBe(503);

    const captured = await client.getRequests();
    expect(captured.length).toBeGreaterThanOrEqual(5);
    await client.reset();
    expect(await client.getRequests()).toHaveLength(0);
  });
});
