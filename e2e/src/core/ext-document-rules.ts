import { deflateSync } from 'node:zlib';
import { createMinimalPdfBytes, type MinimalPdfOptions } from '../mocks/gotenberg-mock-server';
import { buildZipArchive, readZipEntries } from './zip-archive';

/**
 * `ext-document` 文档模板套打与 PDF 治理离线规则、二进制夹具与纯断言库（无浏览器与网络副作用）。
 *
 * @author Ateng
 * @since 2026-12-17
 */

export const EXT_DOCUMENT_EXTENSION_ID = 'document';

export const EXT_DOCUMENT_TABLES = [
  'ext_doc_template',
  'ext_doc_seal',
  'ext_doc_record',
] as const;

export const EXT_DOCUMENT_MENU_IDS = [
  '63000',
  '63001',
  '63002',
  '63003',
  '63004',
  '63005',
  '63006',
  '63007',
  '63008',
  '63009',
  '63010',
  '63011',
  '63012',
] as const;

/**
 * `DocumentObjectKeySupport` 6 分层对象存储键前缀清单（严格保留真实扩展名，严禁 `.tmp` 伪后缀）。
 */
export const EXT_DOCUMENT_KEY_PREFIXES = [
  'doc/template/',
  'doc/seal/',
  'doc/tmp-input/',
  'doc/artifact/trial/',
  'doc/artifact/standard/',
  'doc/artifact/permanent/',
] as const;

/**
 * `ExtDocumentResultCode`（`124001 ~ 124025`）完整常量映射表。
 */
export const EXT_DOCUMENT_CODES = {
  TEMPLATE_NOT_FOUND: 124001,
  TEMPLATE_DISABLED: 124002,
  TEMPLATE_CODE_EXISTS: 124003,
  TEMPLATE_FILE_INVALID: 124004,
  TEMPLATE_SCHEMA_INVALID: 124005,
  PLATFORM_TEMPLATE_READONLY: 124006,
  SEAL_NOT_FOUND: 124007,
  SEAL_DISABLED: 124008,
  SEAL_CODE_EXISTS: 124009,
  SEAL_FORBIDDEN: 124010,
  SEAL_FILE_INVALID: 124011,
  UPLOAD_SESSION_INVALID: 124012,
  PDF_FILE_INVALID: 124013,
  PDF_PAGE_LIMIT_EXCEEDED: 124014,
  PDF_PASSWORD_INCORRECT: 124015,
  PDF_KEYWORD_NOT_FOUND: 124016,
  PDF_CONVERT_UNAVAILABLE: 124017,
  BATCH_COUNT_EXCEEDED: 124018,
  ASYNC_BATCH_PASSWORD_FORBIDDEN: 124019,
  RECORD_NOT_FOUND: 124020,
  RECORD_ARTIFACT_CLEANED: 124021,
  PERMANENT_ARCHIVE_FORBIDDEN: 124022,
  PRINT_PRESET_INVALID: 124023,
  PRINT_LIMIT_EXCEEDED: 124024,
  PRINT_AUDIT_INVALID: 124025,
} as const;

export interface BuildDocxTemplateOptions {
  /** 正文段落文本列表（默认含 `标题：{{title}}` 与 `签章：{{seal}}`） */
  paragraphs?: string[];
  /** 是否追加 `SpringEL` 探针表达式以验真引擎物理锁死 */
  includeSpringEl?: boolean;
}

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const ZIP_MAGIC = Buffer.from([0x50, 0x4b, 0x03, 0x04]);
const PDF_MAGIC = Buffer.from('%PDF-', 'ascii');

const PNG_CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let bit = 0; bit < 8; bit += 1) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function pngCrc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (const byte of buf) {
    c = ((PNG_CRC_TABLE[(c ^ byte) & 0xff] ?? 0) ^ (c >>> 8)) >>> 0;
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makePngChunk(type: string, data: Buffer): Buffer {
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(pngCrc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function escapeXml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/**
 * 零依赖构建最小合规 OOXML `.docx` 模板字节缓冲区（可被 Apache POI / poi-tl 正常解析与抽取变量）。
 *
 * @param options 段落与可选 SpringEL 探针配置
 * @return `.docx` 二进制 Buffer
 */
export function buildValidDocxTemplateBuffer(options: BuildDocxTemplateOptions = {}): Buffer {
  const paragraphs = options.paragraphs ? [...options.paragraphs] : ['标题：{{title}}', '签章：{{seal}}'];
  if (options.includeSpringEl) {
    paragraphs.push("探针：{{T(java.lang.System).getProperty('java.version')}}");
  }

  const paraXml = paragraphs
    .map(
      (text) =>
        `<w:p><w:r><w:t xml:space="preserve">${escapeXml(text)}</w:t></w:r></w:p>`,
    )
    .join('');

  const contentTypesXml = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">',
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>',
    '<Default Extension="xml" ContentType="application/xml"/>',
    '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>',
    '</Types>',
  ].join('');

  const rootRelsXml = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">',
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>',
    '</Relationships>',
  ].join('');

  const docRelsXml = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"/>',
  ].join('');

  const documentXml = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">',
    `<w:body>${paraXml}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/></w:sectPr></w:body>`,
    '</w:document>',
  ].join('');

  return buildZipArchive([
    { name: '[Content_Types].xml', content: Buffer.from(contentTypesXml, 'utf8') },
    { name: '_rels/.rels', content: Buffer.from(rootRelsXml, 'utf8') },
    { name: 'word/_rels/document.xml.rels', content: Buffer.from(docRelsXml, 'utf8') },
    { name: 'word/document.xml', content: Buffer.from(documentXml, 'utf8') },
  ]);
}

/**
 * 零依赖构建带透明通道的合法 RGBA PNG 印章图片（默认 32×32 红色印章方块）。
 *
 * @param width  像素宽度
 * @param height 像素高度
 * @return PNG 二进制 Buffer
 */
export function buildValidSealPngBuffer(width = 32, height = 32): Buffer {
  const safeW = Math.max(1, Math.floor(width));
  const safeH = Math.max(1, Math.floor(height));

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(safeW, 0);
  ihdr.writeUInt32BE(safeH, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace

  const rowStride = 1 + safeW * 4;
  const raw = Buffer.alloc(rowStride * safeH);
  for (let y = 0; y < safeH; y += 1) {
    const rowStart = y * rowStride;
    raw[rowStart] = 0; // filter type None
    for (let x = 0; x < safeW; x += 1) {
      const px = rowStart + 1 + x * 4;
      const onBorder = x < 3 || y < 3 || x >= safeW - 3 || y >= safeH - 3;
      raw[px] = 200; // R
      raw[px + 1] = 32; // G
      raw[px + 2] = 32; // B
      raw[px + 3] = onBorder ? 235 : 90; // A
    }
  }

  return Buffer.concat([
    PNG_MAGIC,
    makePngChunk('IHDR', ihdr),
    makePngChunk('IDAT', deflateSync(raw)),
    makePngChunk('IEND', Buffer.alloc(0)),
  ]);
}

/**
 * 构造伪装为 PNG 后缀的恶意 SVG/XSS 载荷（用于验真 `124011` 魔数拦阻）。
 */
export function buildFakeSvgAsPngBuffer(): Buffer {
  return Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>', 'utf8');
}

/**
 * 构造合法多页 PDF 夹具（委托 `createMinimalPdfBytes` 生成精确 `xref` 表）。
 *
 * @param pageCount 目标页数（>= 1）
 * @param options   可选页面尺寸与每页 ASCII 文本行
 * @return PDF 二进制 Buffer
 */
export function buildMinimalPdfBytes(pageCount = 2, options: MinimalPdfOptions = {}): Buffer {
  return createMinimalPdfBytes(pageCount, options);
}

/**
 * 构造含标准 AcroForm 交互式文本域的最小合法 `%PDF-1.4` 表单模板（供 `PDF_FORM` 零 Gotenberg 填充与展平验收）。
 *
 * @param fieldNames 表单域名称列表（默认 `['doc_title']`）
 * @param options    可选页面文本行与尺寸配置
 * @return 含 `/AcroForm` 与 `/Tx` 文本域的合法 PDF 二进制 Buffer
 */
export function buildMinimalAcroFormPdfBytes(
  fieldNames: string[] = ['doc_title'],
  options: Omit<MinimalPdfOptions, 'acroFormFields'> = {},
): Buffer {
  return createMinimalPdfBytes(1, {
    ...options,
    acroFormFields: fieldNames.length > 0 ? fieldNames : ['doc_title'],
  });
}

/**
 * 构造 UTF-8 CSV 批量套打数据文件缓冲区。
 *
 * @param headers 表头列名数组
 * @param rows    行对象数组
 * @return UTF-8 CSV Buffer
 */
export function buildBatchCsvBuffer(
  headers: readonly string[],
  rows: ReadonlyArray<Record<string, string | number | undefined>>,
): Buffer {
  const escapeCsvCell = (val: string | number | undefined): string => {
    const str = val === undefined ? '' : String(val);
    if (str.includes(',') || str.includes('"') || str.includes('\n') || str.includes('\r')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };
  const lines = [headers.join(',')];
  for (const row of rows) {
    lines.push(headers.map((h) => escapeCsvCell(row[h])).join(','));
  }
  return Buffer.from(`${lines.join('\n')}\n`, 'utf8');
}

/**
 * 读取 `.docx` ZIP 归档内的 `word/document.xml` 纯文本，供核验渲染变量替换与 `SpringEL` 锁死结果。
 */
export function extractDocxDocumentXmlText(docxBuffer: Buffer): string {
  const entries = readZipEntries(docxBuffer);
  const xml = entries.get('word/document.xml');
  if (!xml) {
    throw new Error('无效的 .docx 文件：缺少 word/document.xml');
  }
  return xml.toString('utf8');
}

/**
 * 断言二进制载荷具备合法 `%PDF-` 魔数头。
 */
export function assertPdfMagicBytes(buffer: Buffer, label: string): void {
  if (buffer.length < PDF_MAGIC.length || !buffer.subarray(0, PDF_MAGIC.length).equals(PDF_MAGIC)) {
    throw new Error(`${label} 预期以 %PDF- 魔数开头，实际长度=${buffer.length}`);
  }
}

/**
 * 断言二进制载荷具备合法 PNG 8 字节魔数头。
 */
export function assertPngMagicBytes(buffer: Buffer, label: string): void {
  if (buffer.length < PNG_MAGIC.length || !buffer.subarray(0, PNG_MAGIC.length).equals(PNG_MAGIC)) {
    throw new Error(`${label} 预期具备合法 PNG 魔数头，实际长度=${buffer.length}`);
  }
}

/**
 * 断言二进制载荷具备合法 ZIP `PK\x03\x04` 魔数头（覆盖 `.docx` / `.zip`）。
 */
export function assertZipMagicBytes(buffer: Buffer, label: string): void {
  if (buffer.length < ZIP_MAGIC.length || !buffer.subarray(0, ZIP_MAGIC.length).equals(ZIP_MAGIC)) {
    throw new Error(`${label} 预期具备合法 ZIP 魔数头，实际长度=${buffer.length}`);
  }
}

/**
 * 断言台账 `params_snapshot_json` 严禁残留任何明文密码字段值。
 *
 * @param snapshotJson 数据库或接口返回的参数快照 JSON 字符串
 * @param rawPasswords 业务请求曾传递过的明文口令集合
 * @param label        断言上下文标识
 */
export function assertNoPlainPasswordInSnapshot(
  snapshotJson: string | null | undefined,
  rawPasswords: readonly string[],
  label: string,
): void {
  const text = snapshotJson ?? '';
  for (const pwd of rawPasswords) {
    const trimmed = pwd.trim();
    if (trimmed.length > 0 && text.includes(trimmed)) {
      throw new Error(`${label} 检测到 params_snapshot_json 明文残留敏感口令`);
    }
  }
  const forbiddenKeys = ['"sourcePassword"', '"userPassword"', '"ownerPassword"'];
  for (const key of forbiddenKeys) {
    if (text.includes(key)) {
      throw new Error(`${label} 检测到 params_snapshot_json 未剥离敏感键名 ${key}`);
    }
  }
}

/**
 * 断言对象中的雪花主外键与租户标识均严格为纯数字字符串（防止 JS `number` 精度丢失）。
 */
export function assertDocSnowflakeStringIds(
  target: Record<string, unknown>,
  fields: readonly string[],
  label: string,
): void {
  for (const field of fields) {
    const val = target[field];
    if (typeof val !== 'string' || !/^\d{1,24}$/.test(val.trim())) {
      throw new Error(
        `${label} 字段 "${field}" 预期为雪花数字字符串，实际为 (${typeof val}) ${String(val)}`,
      );
    }
  }
}

/**
 * 断言对象存储键严格归属于文档中心 6 分层合法前缀且不含 `.tmp` 伪扩展名。
 */
export function assertDocObjectKeyPrefixValid(objectKey: string, label: string): void {
  const normalized = objectKey.trim();
  if (!normalized || normalized.toLowerCase().endsWith('.tmp')) {
    throw new Error(`${label} 非法对象键或含有 .tmp 伪扩展名: ${objectKey}`);
  }
  const matched = EXT_DOCUMENT_KEY_PREFIXES.some((prefix) => normalized.startsWith(prefix));
  if (!matched) {
    throw new Error(`${label} 对象键未命中 6 分层合法前缀: ${objectKey}`);
  }
}
