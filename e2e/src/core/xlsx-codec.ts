import { buildZipArchive, readZipEntries } from './zip-archive';

/**
 * 零外部依赖 OOXML（`.xlsx`）轻量编解码器：
 * 支持生成标准 9 列用户导入 `.xlsx` 载荷，以及解析 Java `ZipOutputStream` 流式导出/模板/批注工作簿。
 *
 * @author Ateng
 * @since 2026-12-01
 */

/** 解析后的单元格坐标、文本及标红填充状态 */
export interface ParsedXlsxCell {
  /** 单元格坐标引用（如 `A2`） */
  ref: string;
  /** 1-based 物理行号 */
  row: number;
  /** 0-based 列下标 */
  col: number;
  /** 单元格渲染文本 */
  value: string;
  /** 是否应用了红色/玫瑰色背景填充样式 */
  hasRedFill: boolean;
}

/** 解析后的单元格批注内容 */
export interface ParsedXlsxComment {
  /** 批注挂载单元格引用 */
  ref: string;
  /** 1-based 物理行号 */
  row: number;
  /** 0-based 列下标 */
  col: number;
  /** 批注纯文本内容 */
  text: string;
}

/** 解析后的工作表结构 */
export interface ParsedXlsxSheet {
  /** 工作表名称 */
  name: string;
  /** 按物理行顺序补齐的二维字符串矩阵 */
  rows: string[][];
  /** 按单元格引用索引的单元格映射 */
  cells: Map<string, ParsedXlsxCell>;
  /** 当前工作表内的单元格批注集合 */
  comments: ParsedXlsxComment[];
  /** 数据验证 XML 片段列表 */
  dataValidations: string[];
}

/** 解析后的 `.xlsx` 工作簿结构 */
export interface ParsedXlsxWorkbook {
  /** 工作簿包含的工作表列表 */
  sheets: ParsedXlsxSheet[];
}

const RED_INDEXED_COLORS = new Set([10, 29, 45, 46, 53]);
const MIN_RED_CHANNEL = 180;
const MIN_RED_DELTA = 40;

function escapeXml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

function decodeXmlEntities(value: string): string {
  return value
    .replaceAll(/&#x([0-9a-fA-F]+);/gi, (_m, hex: string) =>
      String.fromCodePoint(Number.parseInt(hex, 16)),
    )
    .replaceAll(/&#(\d+);/g, (_m, dec: string) =>
      String.fromCodePoint(Number.parseInt(dec, 10)),
    )
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&apos;', "'")
    .replaceAll('&amp;', '&');
}

function columnIndexToLetters(colIndex: number): string {
  let current = colIndex;
  let letters = '';
  while (current >= 0) {
    letters = String.fromCharCode((current % 26) + 65) + letters;
    current = Math.floor(current / 26) - 1;
  }
  return letters;
}

function parseCellRef(ref: string): { row: number; col: number } {
  const match = /^([A-Z]+)(\d+)$/i.exec(ref.trim());
  if (!match) {
    return { row: 0, col: -1 };
  }
  const letters = (match[1] ?? '').toUpperCase();
  const row = Number.parseInt(match[2] ?? '0', 10);
  let col = 0;
  for (let i = 0; i < letters.length; i += 1) {
    col = col * 26 + (letters.charCodeAt(i) - 64);
  }
  return { row, col: col - 1 };
}

function parseAttributes(rawAttrs: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const attrPattern = /([A-Za-z_:][A-Za-z0-9_.:-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let match: RegExpExecArray | null = attrPattern.exec(rawAttrs);
  while (match !== null) {
    const key = match[1];
    if (key) {
      attrs[key] = decodeXmlEntities(match[2] ?? match[3] ?? '');
    }
    match = attrPattern.exec(rawAttrs);
  }
  return attrs;
}

function extractTextRuns(xmlFragment: string): string {
  const parts: string[] = [];
  const textPattern = /<t\b[^>]*>([\s\S]*?)<\/t>/g;
  let match: RegExpExecArray | null = textPattern.exec(xmlFragment);
  while (match !== null) {
    parts.push(decodeXmlEntities(match[1] ?? ''));
    match = textPattern.exec(xmlFragment);
  }
  return parts.join('');
}

function buildSheetXml(allRows: readonly (readonly string[])[]): string {
  const rowXml: string[] = [];
  for (let r = 0; r < allRows.length; r += 1) {
    const row = allRows[r] ?? [];
    const rowNum = r + 1;
    const cellXml: string[] = [];
    for (let c = 0; c < row.length; c += 1) {
      const value = row[c] ?? '';
      const ref = `${columnIndexToLetters(c)}${rowNum}`;
      cellXml.push(`<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${escapeXml(value)}</t></is></c>`);
    }
    rowXml.push(`<row r="${rowNum}">${cellXml.join('')}</row>`);
  }
  return [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">',
    `<sheetData>${rowXml.join('')}</sheetData>`,
    '</worksheet>',
  ].join('');
}

/**
 * 构建符合 OOXML 规范的单工作表 `.xlsx` 二进制载荷（使用 `inlineStr` 确保 Apache Fesod 无损读取）。
 *
 * @param headers   表头行文本数组
 * @param rows      数据行二维数组
 * @param sheetName 工作表名称（默认 `'Sheet1'`）
 * @return `.xlsx` 文件 Buffer
 */
export function buildXlsxBuffer(
  headers: readonly string[],
  rows: readonly (readonly string[])[],
  sheetName = 'Sheet1',
): Buffer {
  const safeSheetName = escapeXml(sheetName);
  const allRows = [headers, ...rows];

  const entries = [
    {
      name: '[Content_Types].xml',
      content: Buffer.from(
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>',
        'utf8',
      ),
    },
    {
      name: '_rels/.rels',
      content: Buffer.from(
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>',
        'utf8',
      ),
    },
    {
      name: 'xl/workbook.xml',
      content: Buffer.from(
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="${safeSheetName}" sheetId="1" r:id="rId1"/></sheets></workbook>`,
        'utf8',
      ),
    },
    {
      name: 'xl/_rels/workbook.xml.rels',
      content: Buffer.from(
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>',
        'utf8',
      ),
    },
    {
      name: 'xl/styles.xml',
      content: Buffer.from(
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/></cellXfs></styleSheet>',
        'utf8',
      ),
    },
    {
      name: 'xl/worksheets/sheet1.xml',
      content: Buffer.from(buildSheetXml(allRows), 'utf8'),
    },
  ];

  return buildZipArchive(entries);
}

function parseSharedStrings(xmlText: string | undefined): string[] {
  if (!xmlText) {
    return [];
  }
  const strings: string[] = [];
  const siPattern = /<si\b[^>]*>([\s\S]*?)<\/si>/g;
  let match: RegExpExecArray | null = siPattern.exec(xmlText);
  while (match !== null) {
    strings.push(extractTextRuns(match[1] ?? ''));
    match = siPattern.exec(xmlText);
  }
  return strings;
}

function isReddishColor(attrs: Record<string, string>): boolean {
  const indexedRaw = attrs.indexed;
  if (indexedRaw !== undefined) {
    const idx = Number.parseInt(indexedRaw, 10);
    if (RED_INDEXED_COLORS.has(idx)) {
      return true;
    }
  }
  const rgbRaw = attrs.rgb?.trim();
  if (!rgbRaw) {
    return false;
  }
  const hex6 = rgbRaw.length === 8 ? rgbRaw.slice(2) : rgbRaw;
  if (!/^[0-9a-fA-F]{6}$/.test(hex6)) {
    return false;
  }
  const r = Number.parseInt(hex6.slice(0, 2), 16);
  const g = Number.parseInt(hex6.slice(2, 4), 16);
  const b = Number.parseInt(hex6.slice(4, 6), 16);
  return r >= MIN_RED_CHANNEL && r - g >= MIN_RED_DELTA && r - b >= MIN_RED_DELTA;
}

function parseRedStyleIndices(stylesXml: string | undefined): Set<number> {
  const redXfIndices = new Set<number>();
  if (!stylesXml) {
    return redXfIndices;
  }

  const fillsBlockMatch = /<fills\b[^>]*>([\s\S]*?)<\/fills>/.exec(stylesXml);
  const redFillIds = new Set<number>();
  if (fillsBlockMatch) {
    const fillPattern = /<fill\b[^>]*>([\s\S]*?)<\/fill>/g;
    let fillIndex = 0;
    let fillMatch: RegExpExecArray | null = fillPattern.exec(fillsBlockMatch[1] ?? '');
    while (fillMatch !== null) {
      const fillBody = fillMatch[1] ?? '';
      const colorTagPattern = /<(?:fgColor|bgColor)\b([^>]*)\/?\s*>/g;
      let colorMatch: RegExpExecArray | null = colorTagPattern.exec(fillBody);
      while (colorMatch !== null) {
        if (isReddishColor(parseAttributes(colorMatch[1] ?? ''))) {
          redFillIds.add(fillIndex);
          break;
        }
        colorMatch = colorTagPattern.exec(fillBody);
      }
      fillIndex += 1;
      fillMatch = fillPattern.exec(fillsBlockMatch[1] ?? '');
    }
  }

  const xfsBlockMatch = /<cellXfs\b[^>]*>([\s\S]*?)<\/cellXfs>/.exec(stylesXml);
  if (xfsBlockMatch) {
    const xfPattern = /<xf\b([^>]*)(?:\/>|>[\s\S]*?<\/xf>)/g;
    let xfIndex = 0;
    let xfMatch: RegExpExecArray | null = xfPattern.exec(xfsBlockMatch[1] ?? '');
    while (xfMatch !== null) {
      const attrs = parseAttributes(xfMatch[1] ?? '');
      const fillId = Number.parseInt(attrs.fillId ?? '-1', 10);
      if (redFillIds.has(fillId)) {
        redXfIndices.add(xfIndex);
      }
      xfIndex += 1;
      xfMatch = xfPattern.exec(xfsBlockMatch[1] ?? '');
    }
  }

  return redXfIndices;
}

function parseRelationships(relsXml: string | undefined): Map<string, string> {
  const map = new Map<string, string>();
  if (!relsXml) {
    return map;
  }
  const relPattern = /<Relationship\b([^>]*)\/?\s*>/g;
  let match: RegExpExecArray | null = relPattern.exec(relsXml);
  while (match !== null) {
    const attrs = parseAttributes(match[1] ?? '');
    if (attrs.Id && attrs.Target) {
      map.set(attrs.Id, attrs.Target);
    }
    match = relPattern.exec(relsXml);
  }
  return map;
}

function resolveZipPath(baseDir: string, target: string): string {
  if (target.startsWith('/')) {
    return target.slice(1);
  }
  const segments = [...baseDir.split('/').filter(Boolean), ...target.split('/')];
  const resolved: string[] = [];
  for (const seg of segments) {
    if (seg === '.' || seg === '') {
      continue;
    }
    if (seg === '..') {
      resolved.pop();
    } else {
      resolved.push(seg);
    }
  }
  return resolved.join('/');
}

function parseCommentsXml(xmlText: string | undefined): ParsedXlsxComment[] {
  if (!xmlText) {
    return [];
  }
  const comments: ParsedXlsxComment[] = [];
  const commentPattern = /<comment\b([^>]*)>([\s\S]*?)<\/comment>/g;
  let match: RegExpExecArray | null = commentPattern.exec(xmlText);
  while (match !== null) {
    const attrs = parseAttributes(match[1] ?? '');
    const ref = attrs.ref ?? '';
    const { row, col } = parseCellRef(ref);
    const text = extractTextRuns(match[2] ?? '');
    comments.push({ ref, row, col, text });
    match = commentPattern.exec(xmlText);
  }
  return comments;
}

function parseWorksheetXml(
  sheetName: string,
  sheetXml: string,
  sharedStrings: readonly string[],
  redXfIndices: ReadonlySet<number>,
  comments: ParsedXlsxComment[],
): ParsedXlsxSheet {
  const cells = new Map<string, ParsedXlsxCell>();
  const rowCellMap = new Map<number, Map<number, string>>();
  let maxRow = 0;
  let maxCol = -1;

  const cellPattern = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
  let match: RegExpExecArray | null = cellPattern.exec(sheetXml);
  while (match !== null) {
    const attrs = parseAttributes(match[1] ?? '');
    const body = match[2] ?? '';
    const ref = attrs.r ?? '';
    const { row, col } = parseCellRef(ref);
    if (row > 0 && col >= 0) {
      let value = '';
      if (attrs.t === 'inlineStr') {
        value = extractTextRuns(body);
      } else {
        const vMatch = /<v\b[^>]*>([\s\S]*?)<\/v>/.exec(body);
        const rawVal = vMatch ? decodeXmlEntities(vMatch[1] ?? '') : '';
        if (attrs.t === 's') {
          const idx = Number.parseInt(rawVal, 10);
          value = sharedStrings[idx] ?? '';
        } else {
          value = rawVal;
        }
      }
      const styleIndex = attrs.s !== undefined ? Number.parseInt(attrs.s, 10) : undefined;
      const hasRedFill = styleIndex !== undefined && redXfIndices.has(styleIndex);

      cells.set(ref, { ref, row, col, value, hasRedFill });
      if (row > maxRow) {
        maxRow = row;
      }
      if (col > maxCol) {
        maxCol = col;
      }
      let colsMap = rowCellMap.get(row);
      if (!colsMap) {
        colsMap = new Map<number, string>();
        rowCellMap.set(row, colsMap);
      }
      colsMap.set(col, value);
    }
    match = cellPattern.exec(sheetXml);
  }

  const rows: string[][] = [];
  const colWidth = maxCol + 1;
  for (let r = 1; r <= maxRow; r += 1) {
    const colsMap = rowCellMap.get(r);
    const rowArr: string[] = [];
    for (let c = 0; c < colWidth; c += 1) {
      rowArr.push(colsMap?.get(c) ?? '');
    }
    rows.push(rowArr);
  }

  const dataValidations: string[] = [];
  const dvPattern = /<dataValidation\b[^>]*>[\s\S]*?<\/dataValidation>/g;
  let dvMatch: RegExpExecArray | null = dvPattern.exec(sheetXml);
  while (dvMatch !== null) {
    dataValidations.push(dvMatch[0]);
    dvMatch = dvPattern.exec(sheetXml);
  }

  return { name: sheetName, rows, cells, comments, dataValidations };
}

/**
 * 解析 `.xlsx` 二进制内容为工作表单元格、批注、下拉数据验证与标红样式结构。
 *
 * @param buffer `.xlsx` 文件 Buffer
 * @return 解析后的工作簿对象
 */
export function parseXlsxBuffer(buffer: Buffer): ParsedXlsxWorkbook {
  const entries = readZipEntries(buffer);
  const sharedStrings = parseSharedStrings(entries.get('xl/sharedStrings.xml')?.toString('utf8'));
  const redXfIndices = parseRedStyleIndices(entries.get('xl/styles.xml')?.toString('utf8'));
  const workbookXml = entries.get('xl/workbook.xml')?.toString('utf8') ?? '';
  const workbookRels = parseRelationships(entries.get('xl/_rels/workbook.xml.rels')?.toString('utf8'));

  const sheets: ParsedXlsxSheet[] = [];
  const sheetPattern = /<sheet\b([^>]*)\/?\s*>/g;
  let sheetIdx = 0;
  let sheetMatch: RegExpExecArray | null = sheetPattern.exec(workbookXml);
  while (sheetMatch !== null) {
    const attrs = parseAttributes(sheetMatch[1] ?? '');
    const sheetName = attrs.name ?? `Sheet${sheetIdx + 1}`;
    const relId = attrs['r:id'] ?? '';
    const relTarget = workbookRels.get(relId);
    const sheetPath = relTarget
      ? resolveZipPath('xl', relTarget)
      : `xl/worksheets/sheet${sheetIdx + 1}.xml`;
    const sheetXml = entries.get(sheetPath)?.toString('utf8');

    if (sheetXml) {
      const sheetFileName = sheetPath.split('/').pop() ?? '';
      const sheetDir = sheetPath.slice(0, Math.max(0, sheetPath.length - sheetFileName.length - 1));
      const sheetRelsPath = `${sheetDir}/_rels/${sheetFileName}.rels`;
      const sheetRels = parseRelationships(entries.get(sheetRelsPath)?.toString('utf8'));
      const commentTargets = [...sheetRels.values()].filter((t) => t.toLowerCase().includes('comment'));
      const fallbackCommentPath = `xl/comments${sheetIdx + 1}.xml`;
      const resolvedCommentPaths =
        commentTargets.length > 0
          ? commentTargets.map((t) => resolveZipPath(sheetDir, t))
          : entries.has(fallbackCommentPath)
            ? [fallbackCommentPath]
            : [];
      const comments = resolvedCommentPaths.flatMap((path) =>
        parseCommentsXml(entries.get(path)?.toString('utf8')),
      );
      sheets.push(parseWorksheetXml(sheetName, sheetXml, sharedStrings, redXfIndices, comments));
    }

    sheetIdx += 1;
    sheetMatch = sheetPattern.exec(workbookXml);
  }

  return { sheets };
}
