import { deflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import {
  isDeterministicCiphertext,
  isMaskedEmail,
  isMaskedPhone,
  resolveDefaultGenderCode,
  USER_EXPORT_HEADERS,
  USER_IMPORT_TEMPLATE_HEADERS,
  validateExportedUserWorkbook,
  validateFeedbackRedisRecord,
  validateFeedbackWorkbook,
  validateTemplateWorkbook,
} from '../../src/core/user-excel-rules';
import { buildXlsxBuffer, parseXlsxBuffer } from '../../src/core/xlsx-codec';
import {
  crc32,
  ZIP_CENTRAL_HEADER_SIG,
  ZIP_CENTRAL_HEADER_SIZE,
  ZIP_DATA_DESCRIPTOR_SIG,
  ZIP_EOCD_SIG,
  ZIP_EOCD_SIZE,
  ZIP_FLAG_DATA_DESCRIPTOR,
  ZIP_LOCAL_HEADER_SIG,
  ZIP_LOCAL_HEADER_SIZE,
  ZIP_METHOD_DEFLATE,
  ZIP_VERSION_20,
} from '../../src/core/zip-archive';

/**
 * 零外部依赖 OOXML（`.xlsx`）编解码与用户脱敏/批注/导出校验规则单元测试。
 *
 * @author Ateng
 * @since 2026-12-01
 */

const DESCRIPTOR_SIZE = 16;

/**
 * 构造模拟 Java `ZipOutputStream` bit-3 数据描述符标志位的 ZIP 归档（本地头压缩体积写 0，真实尺寸存中央目录）。
 */
function buildStreamingDescriptorZip(entries: Array<{ name: string; content: string }>): Buffer {
  const localChunks: Buffer[] = [];
  const centralRecords: Array<{
    nameBuf: Buffer;
    crc: number;
    compressedSize: number;
    uncompressedSize: number;
    offset: number;
  }> = [];

  let offset = 0;
  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, 'utf8');
    const rawBuf = Buffer.from(entry.content, 'utf8');
    const compressedBuf = deflateRawSync(rawBuf);
    const sum = crc32(rawBuf);

    const localHeader = Buffer.alloc(ZIP_LOCAL_HEADER_SIZE);
    localHeader.writeUInt32LE(ZIP_LOCAL_HEADER_SIG, 0);
    localHeader.writeUInt16LE(ZIP_VERSION_20, 4);
    localHeader.writeUInt16LE(ZIP_FLAG_DATA_DESCRIPTOR, 6);
    localHeader.writeUInt16LE(ZIP_METHOD_DEFLATE, 8);
    localHeader.writeUInt16LE(nameBuf.length, 26);

    const dataDescriptor = Buffer.alloc(DESCRIPTOR_SIZE);
    dataDescriptor.writeUInt32LE(ZIP_DATA_DESCRIPTOR_SIG, 0);
    dataDescriptor.writeUInt32LE(sum, 4);
    dataDescriptor.writeUInt32LE(compressedBuf.length, 8);
    dataDescriptor.writeUInt32LE(rawBuf.length, 12);

    localChunks.push(localHeader, nameBuf, compressedBuf, dataDescriptor);
    centralRecords.push({
      nameBuf,
      crc: sum,
      compressedSize: compressedBuf.length,
      uncompressedSize: rawBuf.length,
      offset,
    });
    offset += localHeader.length + nameBuf.length + compressedBuf.length + dataDescriptor.length;
  }

  const centralChunks: Buffer[] = [];
  let centralSize = 0;
  for (const rec of centralRecords) {
    const header = Buffer.alloc(ZIP_CENTRAL_HEADER_SIZE);
    header.writeUInt32LE(ZIP_CENTRAL_HEADER_SIG, 0);
    header.writeUInt16LE(ZIP_VERSION_20, 4);
    header.writeUInt16LE(ZIP_VERSION_20, 6);
    header.writeUInt16LE(ZIP_FLAG_DATA_DESCRIPTOR, 8);
    header.writeUInt16LE(ZIP_METHOD_DEFLATE, 10);
    header.writeUInt32LE(rec.crc, 16);
    header.writeUInt32LE(rec.compressedSize, 20);
    header.writeUInt32LE(rec.uncompressedSize, 24);
    header.writeUInt16LE(rec.nameBuf.length, 28);
    header.writeUInt32LE(rec.offset, 42);
    centralChunks.push(header, rec.nameBuf);
    centralSize += header.length + rec.nameBuf.length;
  }

  const eocd = Buffer.alloc(ZIP_EOCD_SIZE);
  eocd.writeUInt32LE(ZIP_EOCD_SIG, 0);
  eocd.writeUInt16LE(centralRecords.length, 8);
  eocd.writeUInt16LE(centralRecords.length, 10);
  eocd.writeUInt32LE(centralSize, 12);
  eocd.writeUInt32LE(offset, 16);

  return Buffer.concat([...localChunks, ...centralChunks, eocd]);
}

describe('xlsx-codec 编解码器单元测试', () => {
  it('能够生成合法 .xlsx 并完整往返解析表头、多行单元格与 XML 特殊字符', () => {
    const headers = ['用户账号', '用户昵称', '手机号码', '备注'];
    const rows = [
      ['e2e_u1', '测试&<成员>', '13800001111', ''],
      ['e2e_u2', '二号成员', '13800002222', '带"引号"备注'],
    ];

    const buffer = buildXlsxBuffer(headers, rows, '用户导入');
    expect(buffer.subarray(0, 4).toString('hex')).toBe('504b0304');

    const parsed = parseXlsxBuffer(buffer);
    expect(parsed.sheets).toHaveLength(1);
    const sheet = parsed.sheets[0]!;
    expect(sheet.name).toBe('用户导入');
    expect(sheet.rows).toEqual([headers, ...rows]);
  });

  it('兼容 Java ZipOutputStream 流式描述符、共享字符串、批注、下拉验证与标红填充样式', () => {
    const zipBuffer = buildStreamingDescriptorZip([
      {
        name: 'xl/workbook.xml',
        content:
          '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheets><sheet name="批注反馈" sheetId="1" r:id="rId1"/></sheets></workbook>',
      },
      {
        name: 'xl/_rels/workbook.xml.rels',
        content:
          '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>',
      },
      {
        name: 'xl/sharedStrings.xml',
        content:
          '<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><si><t>用户账号</t></si><si><r><t>错误</t><t>账号</t></r></si></sst>',
      },
      {
        name: 'xl/styles.xml',
        content: [
          '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">',
          '<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFFFD6D6"/></patternFill></fill></fills>',
          '<cellXfs count="2"><xf fillId="0"/><xf fillId="2"/></cellXfs>',
          '</styleSheet>',
        ].join(''),
      },
      {
        name: 'xl/worksheets/sheet1.xml',
        content: [
          '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">',
          '<sheetData>',
          '<row r="1"><c r="A1" t="s"><v>0</v></c></row>',
          '<row r="2"><c r="A2" t="s" s="1"><v>1</v></c></row>',
          '</sheetData>',
          '<dataValidations count="1"><dataValidation type="list" sqref="H2:H501"><formula1>"男,女,未知"</formula1></dataValidation></dataValidations>',
          '</worksheet>',
        ].join(''),
      },
      {
        name: 'xl/comments1.xml',
        content:
          '<comments xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><commentList><comment ref="A2"><text><r><t>用户账号重复</t></r></text></comment></commentList></comments>',
      },
    ]);

    const parsed = parseXlsxBuffer(zipBuffer);
    const sheet = parsed.sheets[0]!;
    expect(sheet.name).toBe('批注反馈');
    expect(sheet.rows[0]).toEqual(['用户账号']);
    expect(sheet.rows[1]).toEqual(['错误账号']);

    const cellA2 = sheet.cells.get('A2');
    expect(cellA2?.hasRedFill).toBe(true);
    expect(sheet.comments).toEqual([
      { ref: 'A2', row: 2, col: 0, text: '用户账号重复' },
    ]);
    expect(sheet.dataValidations).toHaveLength(1);
    expect(sheet.dataValidations[0]).toContain('男,女,未知');
  });
});

describe('user-excel-rules 脱敏加密与导入导出校验规则单元测试', () => {
  it('严格校验手机与邮箱脱敏、数据库 v1: 密文及动态性别字典默认值解析', () => {
    expect(isMaskedPhone('139****5678', '13912345678')).toBe(true);
    expect(isMaskedPhone('13912345678', '13912345678')).toBe(false);
    expect(isMaskedPhone('v1:abc123', '13912345678')).toBe(false);

    expect(isMaskedEmail('e2***@example.com', 'e2e_user@example.com')).toBe(true);
    expect(isMaskedEmail('e***@example.com', 'E2E_USER@Example.COM')).toBe(true);
    expect(isMaskedEmail('e2e_user@example.com', 'e2e_user@example.com')).toBe(false);
    expect(isMaskedEmail('v1:cipher', 'e2e_user@example.com')).toBe(false);

    expect(isDeterministicCiphertext('v1:xyz987', '13912345678')).toBe(true);
    expect(isDeterministicCiphertext('v2:AES_SIV:default:xyz987', '13912345678')).toBe(true);
    expect(isDeterministicCiphertext('13912345678', '13912345678')).toBe(false);
    expect(isDeterministicCiphertext('cipher_without_v1', '13912345678')).toBe(false);
    expect(isMaskedPhone('v2:AES_SIV:default:abc123', '13912345678')).toBe(false);
    expect(isMaskedEmail('v2:AES_SIV:default:cipher', 'e2e_user@example.com')).toBe(false);

    expect(
      resolveDefaultGenderCode([
        { dictLabel: '男', dictValue: '0', isDefault: 1 },
        { dictLabel: '未知', dictValue: '2', isDefault: 0 },
      ]),
    ).toBe('0');
    expect(
      resolveDefaultGenderCode([
        { dictLabel: '男', dictValue: '0', isDefault: 0 },
        { dictLabel: '未知', dictValue: '2', isDefault: 0 },
      ]),
    ).toBe('2');
  });

  it('校验 9 列导入模板、脱敏导出工作簿及批注标红反馈（含合法行零误伤）与 Redis 租户/TTL 约束', () => {
    const templateZip = buildStreamingDescriptorZip([
      {
        name: 'xl/workbook.xml',
        content:
          '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheets><sheet name="用户导入" sheetId="1" r:id="rId1"/></sheets></workbook>',
      },
      {
        name: 'xl/_rels/workbook.xml.rels',
        content:
          '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>',
      },
      {
        name: 'xl/worksheets/sheet1.xml',
        content: [
          '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1">',
          ...USER_IMPORT_TEMPLATE_HEADERS.map(
            (h, idx) =>
              `<c r="${String.fromCharCode(65 + idx)}1" t="inlineStr"><is><t>${h}</t></is></c>`,
          ),
          '</row></sheetData>',
          '<dataValidations count="2"><dataValidation type="list" sqref="H2:H501"><formula1>"男,女,未知"</formula1></dataValidation><dataValidation type="list" sqref="I2:I501"><formula1>"正常,停用"</formula1></dataValidation></dataValidations>',
          '</worksheet>',
        ].join(''),
      },
      {
        name: 'xl/comments1.xml',
        content:
          '<comments xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><commentList><comment ref="A1"><text><t>必填</t></text></comment></commentList></comments>',
      },
    ]);
    expect(validateTemplateWorkbook(parseXlsxBuffer(templateZip))).toEqual({ valid: true });

    const exportBuf = buildXlsxBuffer(
      USER_EXPORT_HEADERS,
      [
        [
          '100001',
          'e2e_exp_1',
          '导出用户',
          '研发部',
          '138****8888',
          'e2***@example.com',
          '男',
          '正常',
          '2026-12-01 10:00:00',
        ],
      ],
      '用户数据',
    );
    expect(
      validateExportedUserWorkbook(parseXlsxBuffer(exportBuf), [
        { username: 'e2e_exp_1', plainPhone: '13812348888', plainEmail: 'e2e_exp@example.com' },
      ]),
    ).toEqual({ valid: true });

    const leakedExportBuf = buildXlsxBuffer(
      USER_EXPORT_HEADERS,
      [
        [
          '100001',
          'e2e_exp_1',
          '导出用户',
          '研发部',
          '13812348888',
          'e2***@example.com',
          '男',
          '正常',
          '2026-12-01 10:00:00',
        ],
      ],
      '用户数据',
    );
    expect(
      validateExportedUserWorkbook(parseXlsxBuffer(leakedExportBuf), [
        { username: 'e2e_exp_1', plainPhone: '13812348888', plainEmail: 'e2e_exp@example.com' },
      ]).valid,
    ).toBe(false);

    const feedbackZip = buildStreamingDescriptorZip([
      {
        name: 'xl/workbook.xml',
        content:
          '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheets><sheet name="Sheet1" sheetId="1" r:id="rId1"/></sheets></workbook>',
      },
      {
        name: 'xl/_rels/workbook.xml.rels',
        content:
          '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>',
      },
      {
        name: 'xl/styles.xml',
        content:
          '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor indexed="10"/></patternFill></fill></fills><cellXfs count="2"><xf fillId="0"/><xf fillId="2"/></cellXfs></styleSheet>',
      },
      {
        name: 'xl/worksheets/sheet1.xml',
        content: [
          '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1">',
          ...USER_IMPORT_TEMPLATE_HEADERS.map(
            (h, idx) =>
              `<c r="${String.fromCharCode(65 + idx)}1" t="inlineStr"><is><t>${h}</t></is></c>`,
          ),
          '</row><row r="2"><c r="A2" t="inlineStr"><is><t>ok_user</t></is></c></row>',
          '<row r="3"><c r="F3" s="1" t="inlineStr"><is><t>123</t></is></c></row></sheetData></worksheet>',
        ].join(''),
      },
      {
        name: 'xl/comments1.xml',
        content:
          '<comments xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><commentList><comment ref="F3"><text><t>手机格式错误</t></text></comment></commentList></comments>',
      },
    ]);
    expect(validateFeedbackWorkbook(parseXlsxBuffer(feedbackZip), [3], [2])).toEqual({ valid: true });
    expect(validateFeedbackWorkbook(parseXlsxBuffer(feedbackZip), [3], [3]).valid).toBe(false);
    expect(validateFeedbackWorkbook(parseXlsxBuffer(feedbackZip), [4]).valid).toBe(false);

    expect(
      validateFeedbackRedisRecord({
        metaRaw: JSON.stringify({ tenantId: 0, operatorUserId: '10001', filename: 'err.xlsx' }),
        metaTtlSeconds: 895,
        binTtlSeconds: 895,
        expectedTenantId: '0',
        expectedOperatorUserId: '10001',
      }),
    ).toEqual({ valid: true });
    expect(
      validateFeedbackRedisRecord({
        metaRaw: JSON.stringify([
          'io.github.atengk.FeedbackMeta',
          { tenantId: 0, operatorUserId: 10001, filename: 'err.xlsx' },
        ]),
        metaTtlSeconds: 900,
        binTtlSeconds: 890,
        expectedTenantId: '0',
        expectedOperatorUserId: '10001',
      }),
    ).toEqual({ valid: true });
    expect(
      validateFeedbackRedisRecord({
        metaRaw: JSON.stringify({ tenantId: 1, operatorUserId: '10001', filename: 'err.xlsx' }),
        metaTtlSeconds: 890,
        binTtlSeconds: 890,
        expectedTenantId: '0',
        expectedOperatorUserId: '10001',
      }).valid,
    ).toBe(false);
  });
});
