import { createHash } from 'node:crypto';
import { buildZipArchive } from './zip-archive';

/**
 * `ext-ai`（AI 知识库与企业助手）零网络副作用纯断言规则与离线测试夹具构造器：
 * 固化 26 项业务错误码、18 项菜单种子、10 张独占数据表、8 类命名 SSE 事件解析与校验、
 * 五类合法文档二进制生成器（PDF/DOCX/XLSX/TXT/MD）与伪装魔数样本、SSRF 禁用 URL 及脱敏守卫。
 *
 * @author Ateng
 * @since 2026-12-17
 */

export const EXT_AI_EXTENSION_ID = 'ai';

export const EXT_AI_RESULT_CODES = {
  AI_MODEL_NOT_FOUND: 123001,
  AI_MODEL_UNAVAILABLE: 123002,
  AI_MODEL_CODE_EXISTS: 123003,
  AI_MODEL_SSRF_BLOCKED: 123004,
  AI_PLATFORM_MODEL_READONLY: 123005,
  AI_MODEL_IN_USE: 123006,
  AI_MODEL_TEST_FAILED: 123007,
  AI_PROMPT_NOT_FOUND: 123008,
  AI_PLATFORM_PROMPT_READONLY: 123009,
  AI_PROMPT_IN_USE: 123010,
  AI_KB_NOT_FOUND_OR_REBUILDING: 123011,
  AI_KB_CAPACITY_EXCEEDED: 123012,
  AI_KB_DOC_DUPLICATE: 123013,
  AI_KB_DOC_FORMAT_INVALID: 123014,
  AI_KB_UPLOAD_SESSION_INVALID: 123015,
  AI_KB_DOC_INDEXING_CONFLICT: 123016,
  AI_ASSISTANT_PRIVATE_KB_FORBIDDEN: 123017,
  AI_ASSISTANT_BUILTIN_PROTECTED: 123018,
  AI_SESSION_FORBIDDEN: 123019,
  AI_STREAM_CANCEL_FORBIDDEN: 123020,
  AI_QUOTA_TENANT_REQUEST_EXCEEDED: 123021,
  AI_QUOTA_TENANT_TOKEN_EXCEEDED: 123022,
  AI_QUOTA_USER_REQUEST_EXCEEDED: 123023,
  AI_QUOTA_USER_TOKEN_EXCEEDED: 123024,
  AI_RATE_LIMIT_EXCEEDED: 123025,
  AI_GUARDRAIL_BLOCKED: 123026,
} as const;

export const EXT_AI_MENU_IDS = [
  '62000',
  '62100',
  '62101',
  '62200',
  '62201',
  '62202',
  '62300',
  '62301',
  '62302',
  '62303',
  '62304',
  '62400',
  '62401',
  '62402',
  '62500',
  '62501',
  '62502',
  '62503',
] as const;

export const EXT_AI_SOFT_DELETE_TABLES = [
  'ext_ai_model',
  'ext_ai_prompt',
  'ext_ai_kb',
  'ext_ai_kb_doc',
  'ext_ai_assistant',
  'ext_ai_session',
] as const;

export const EXT_AI_PHYSICAL_TABLES = [
  'ext_ai_quota_policy',
  'ext_ai_kb_chunk',
  'ext_ai_message',
  'ext_ai_audit_log',
] as const;

export const EXT_AI_TABLES = [...EXT_AI_SOFT_DELETE_TABLES, ...EXT_AI_PHYSICAL_TABLES] as const;

export const EXT_AI_SSE_EVENTS = [
  'meta',
  'rag_retrieved',
  'reasoning',
  'text',
  'guardrail_replaced',
  'citation',
  'done',
  'error',
] as const;

export type ExtAiSseEventName = (typeof EXT_AI_SSE_EVENTS)[number];

export const EXT_AI_ROUTE_PATHS = [
  '/ext/ai/chat',
  '/ext/ai/kb',
  '/ext/ai/assistant',
  '/ext/ai/model',
  '/ext/ai/quota',
] as const;

export const SSRF_FORBIDDEN_MODEL_URLS = [
  'http://169.254.169.254/latest/meta-data',
  'http://192.168.10.10/v1',
  'http://user:pass@127.0.0.1:8080/v1',
  'ftp://example.com/v1',
] as const;

export interface ParsedSseEvent {
  event: string;
  data: string;
}

export interface AssertSseLifecycleOptions {
  requireReasoning?: boolean;
  requireCitations?: boolean;
  requireRagRetrieved?: boolean;
}

function escapePdfLiteral(raw: string): string {
  return raw
    .replace(/[^\x20-\x7e]/g, '?')
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

function escapeXmlText(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/**
 * 解析标准 HTTP SSE 原始文本为结构化 `{ event, data }` 帧序列。
 *
 * @param rawSseText 原始 SSE 文本流
 * @return 解析后的事件列表
 */
export function parseNamedSseTranscript(rawSseText: string): ParsedSseEvent[] {
  if (!rawSseText.trim()) {
    return [];
  }
  const normalized = rawSseText.replace(/\r\n/g, '\n');
  const blocks = normalized.split(/\n{2,}/);
  const events: ParsedSseEvent[] = [];

  for (const block of blocks) {
    const trimmedBlock = block.trim();
    if (!trimmedBlock) {
      continue;
    }
    let eventName = 'message';
    const dataLines: string[] = [];
    for (const line of block.split('\n')) {
      if (line.startsWith(':')) {
        continue;
      }
      if (line.startsWith('event:')) {
        eventName = line.slice('event:'.length).trim() || 'message';
      } else if (line.startsWith('data:')) {
        const value = line.slice('data:'.length);
        dataLines.push(value.startsWith(' ') ? value.slice(1) : value);
      }
    }
    if (dataLines.length > 0 || eventName !== 'message') {
      events.push({
        event: eventName,
        data: dataLines.join('\n'),
      });
    }
  }
  return events;
}

/**
 * 校验 `ext-ai` 对话命名 SSE 事件序列是否满足契约：
 * 首帧必为 `meta`，末尾以 `done` (`[DONE]`) 收尾且无 `error`，正文分片拼接非空。
 *
 * @param events  解析后的事件数组
 * @param options 可选思考链与引用断言要求
 */
export function assertNamedSseLifecycle(
  events: readonly ParsedSseEvent[],
  options: AssertSseLifecycleOptions = {},
): void {
  if (events.length < 2) {
    throw new Error(`命名 SSE 事件数过少 (${events.length})，无法构成完整对话生命周期`);
  }
  const firstEvent = events[0];
  if (!firstEvent || firstEvent.event !== 'meta') {
    throw new Error(`命名 SSE 首帧必须为 event: meta，实际为 ${firstEvent?.event ?? 'none'}`);
  }
  const metaPayload = JSON.parse(firstEvent.data) as {
    streamId?: string;
    sessionId?: string;
    assistantMessageId?: string;
  };
  if (!metaPayload.streamId || !metaPayload.sessionId || !metaPayload.assistantMessageId) {
    throw new Error(`event: meta 缺少必要标识字段: ${firstEvent.data}`);
  }

  const errorEvents = events.filter((item) => item.event === 'error');
  if (errorEvents.length > 0) {
    throw new Error(`命名 SSE 存在意外错误事件: ${errorEvents[0]?.data ?? ''}`);
  }

  const lastEvent = events[events.length - 1];
  if (!lastEvent || lastEvent.event !== 'done' || lastEvent.data !== '[DONE]') {
    throw new Error(
      `命名 SSE 终帧必须为 event: done + [DONE]，实际为 event=${lastEvent?.event ?? 'none'} data=${lastEvent?.data ?? ''}`,
    );
  }

  const combinedText = events
    .filter((item) => item.event === 'text')
    .map((item) => item.data)
    .join('');
  if (!combinedText.trim()) {
    throw new Error('命名 SSE 未收到任何有效的 event: text 正文分片');
  }

  if (options.requireReasoning) {
    const reasoningText = events
      .filter((item) => item.event === 'reasoning')
      .map((item) => item.data)
      .join('');
    if (!reasoningText.trim()) {
      throw new Error('预期包含 event: reasoning 思考链增量但未收到');
    }
  }

  if (options.requireRagRetrieved) {
    const ragFrame = events.find((item) => item.event === 'rag_retrieved');
    if (!ragFrame) {
      throw new Error('预期包含 event: rag_retrieved 事件但未收到');
    }
    const hits = JSON.parse(ragFrame.data) as unknown[];
    if (!Array.isArray(hits) || hits.length === 0) {
      throw new Error('event: rag_retrieved 命中数组不应为空');
    }
  }

  if (options.requireCitations) {
    const citationFrame = events.find((item) => item.event === 'citation');
    if (!citationFrame) {
      throw new Error('预期包含 event: citation 事件但未收到');
    }
    const citations = JSON.parse(citationFrame.data) as unknown[];
    if (!Array.isArray(citations) || citations.length === 0) {
      throw new Error('event: citation 引用数组不应为空');
    }
  }
}

/**
 * 零依赖生成严格合法的最小 `%PDF-1.4` 字节缓冲区（可被 Apache PDFBox 3 直接抽取文本）。
 *
 * @param lines 待写入 PDF 正文流的文本行
 * @return 合法 PDF 二进制 Buffer
 */
export function createMinimalAiPdfBytes(lines: readonly string[]): Buffer {
  const safeLines = lines.length > 0 ? lines : ['ATENG_EXT_AI_DEFAULT_PDF'];
  const ops: string[] = ['BT', '/F1 12 Tf'];
  let y = 760;
  for (const line of safeLines) {
    ops.push(`1 0 0 1 72 ${y} Tm (${escapePdfLiteral(line)}) Tj`);
    y -= 20;
    if (y < 72) {
      break;
    }
  }
  ops.push('ET');
  const streamBytes = Buffer.from(ops.join('\n'), 'ascii');

  const objects: Array<{ id: number; body: Buffer }> = [
    { id: 1, body: Buffer.from('<< /Type /Catalog /Pages 2 0 R >>', 'ascii') },
    { id: 2, body: Buffer.from('<< /Type /Pages /Kids [4 0 R] /Count 1 >>', 'ascii') },
    { id: 3, body: Buffer.from('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>', 'ascii') },
    {
      id: 4,
      body: Buffer.from(
        '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Contents 5 0 R >>',
        'ascii',
      ),
    },
    {
      id: 5,
      body: Buffer.concat([
        Buffer.from(`<< /Length ${streamBytes.length} >>\nstream\n`, 'ascii'),
        streamBytes,
        Buffer.from('\nendstream', 'ascii'),
      ]),
    },
  ];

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
  const xrefLines = ['xref', `0 ${totalObjects}`, '0000000000 65535 f '];
  for (let id = 1; id < totalObjects; id += 1) {
    xrefLines.push(`${String(xrefOffsets[id] ?? 0).padStart(10, '0')} 00000 n `);
  }
  xrefLines.push(
    'trailer',
    `<< /Size ${totalObjects} /Root 1 0 R >>`,
    'startxref',
    String(offset),
    '%%EOF\n',
  );
  chunks.push(Buffer.from(xrefLines.join('\n'), 'ascii'));
  return Buffer.concat(chunks);
}

/**
 * 基于零依赖 ZIP 归档器生成最小合法 `.docx`（OOXML WordprocessingML）。
 *
 * @param paragraphs 段落文本列表
 * @return 合法 `.docx` 二进制 Buffer
 */
export function createMinimalAiDocxBytes(paragraphs: readonly string[]): Buffer {
  const safeParagraphs = paragraphs.length > 0 ? paragraphs : ['ateng-solid ext-ai docx'];
  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`;
  const relsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`;
  const bodyParagraphs = safeParagraphs
    .map((text) => `<w:p><w:r><w:t>${escapeXmlText(text)}</w:t></w:r></w:p>`)
    .join('');
  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>${bodyParagraphs}<w:sectPr/></w:body>
</w:document>`;

  return buildZipArchive([
    { name: '[Content_Types].xml', content: Buffer.from(contentTypesXml, 'utf8') },
    { name: '_rels/.rels', content: Buffer.from(relsXml, 'utf8') },
    { name: 'word/document.xml', content: Buffer.from(documentXml, 'utf8') },
  ]);
}

function toExcelColName(index: number): string {
  let n = index + 1;
  let name = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    name = String.fromCharCode(65 + rem) + name;
    n = Math.floor((n - 1) / 26);
  }
  return name;
}

/**
 * 基于零依赖 ZIP 归档器生成最小合法 `.xlsx`（OOXML SpreadsheetML）。
 *
 * @param rows 二维字符串矩阵（行 × 列）
 * @return 合法 `.xlsx` 二进制 Buffer
 */
export function createMinimalAiXlsxBytes(rows: readonly (readonly string[])[]): Buffer {
  const safeRows = rows.length > 0 ? rows : [['关键词', '说明'], ['ext-ai', 'knowledge-base']];
  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
</Types>`;
  const rootRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`;
  const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets><sheet name="Sheet1" sheetId="1" r:id="rId1"/></sheets>
</workbook>`;
  const workbookRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
</Relationships>`;

  const sheetRowsXml = safeRows
    .map((cells, rowIdx) => {
      const rowNum = rowIdx + 1;
      const cellXml = cells
        .map(
          (val, colIdx) =>
            `<c r="${toExcelColName(colIdx)}${rowNum}" t="inlineStr"><is><t>${escapeXmlText(val)}</t></is></c>`,
        )
        .join('');
      return `<row r="${rowNum}">${cellXml}</row>`;
    })
    .join('');

  const sheetXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetData>${sheetRowsXml}</sheetData>
</worksheet>`;

  return buildZipArchive([
    { name: '[Content_Types].xml', content: Buffer.from(contentTypesXml, 'utf8') },
    { name: '_rels/.rels', content: Buffer.from(rootRelsXml, 'utf8') },
    { name: 'xl/workbook.xml', content: Buffer.from(workbookXml, 'utf8') },
    { name: 'xl/_rels/workbook.xml.rels', content: Buffer.from(workbookRelsXml, 'utf8') },
    { name: 'xl/worksheets/sheet1.xml', content: Buffer.from(sheetXml, 'utf8') },
  ]);
}

/**
 * 构造伪装为 `.pdf` 扩展名但实际载荷为 HTML/脚本的非法字节序列（用于验真 `123014` 魔数拦截）。
 *
 * @return 非 PDF 魔数伪装字节
 */
export function createDisguisedFakePdfBytes(): Buffer {
  return Buffer.from('<html><body><script>alert("xss-probe")</script></body></html>', 'utf8');
}

/**
 * 计算字节内容的 SHA-256 小写十六进制摘要（对齐知识库文档防重键）。
 *
 * @param payload 原始字节载荷
 * @return 64 位 SHA-256 十六进制字符串
 */
export function sha256Hex(payload: Buffer | string): string {
  return createHash('sha256').update(payload).digest('hex');
}

/**
 * 断言目标序列化载荷（VO / DB 行 / 审计日志 / 操作日志）中未泄露任意原始密钥明文。
 *
 * @param serializedPayload 待检测字符串或对象 JSON
 * @param rawSecrets        原始敏感密钥明文列表
 * @param contextLabel      报错上下文标签
 */
export function assertNoSecretLeakage(
  serializedPayload: string,
  rawSecrets: readonly string[],
  contextLabel: string,
): void {
  for (const secret of rawSecrets) {
    if (!secret || secret.trim().length < 4) {
      continue;
    }
    if (serializedPayload.includes(secret)) {
      throw new Error(`${contextLabel} 存在敏感密钥明文泄露`);
    }
  }
}

/**
 * 校验 AI 审计脱敏摘要遵守长度 `<= 256` 上限并隐藏原始手机号及 `sk-` 密钥。
 *
 * @param summary   审计表摘要文本
 * @param rawPhone  可选原始手机号明文
 * @param rawSecret 可选原始密钥明文
 */
export function assertPiiMaskedInAuditSummary(
  summary: string,
  rawPhone?: string,
  rawSecret?: string,
): void {
  if (summary.length > 256) {
    throw new Error(`审计摘要长度超出 256 字符上限: actual=${summary.length}`);
  }
  if (rawPhone && summary.includes(rawPhone)) {
    throw new Error('审计摘要中未对手机号执行 PII 脱敏');
  }
  if (rawSecret && summary.includes(rawSecret)) {
    throw new Error('审计摘要中未对敏感 API Key 执行脱敏');
  }
}
