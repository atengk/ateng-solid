import { afterEach, describe, expect, it } from 'vitest';
import {
  EXT_DOCUMENT_CODES,
  EXT_DOCUMENT_EXTENSION_ID,
  EXT_DOCUMENT_KEY_PREFIXES,
  EXT_DOCUMENT_MENU_IDS,
  EXT_DOCUMENT_TABLES,
  assertDocObjectKeyPrefixValid,
  assertDocSnowflakeStringIds,
  assertNoPlainPasswordInSnapshot,
  assertPdfMagicBytes,
  assertPngMagicBytes,
  assertZipMagicBytes,
  buildBatchCsvBuffer,
  buildFakeSvgAsPngBuffer,
  buildMinimalAcroFormPdfBytes,
  buildMinimalPdfBytes,
  buildValidDocxTemplateBuffer,
  buildValidSealPngBuffer,
  extractDocxDocumentXmlText,
} from '../../src/core/ext-document-rules';
import {
  GotenbergMockClient,
  startGotenbergMockServer,
  type GotenbergMockServerHandle,
} from '../../src/mocks/gotenberg-mock-server';

/**
 * `ext-document` 离线规则、二进制夹具与可控 Mock Gotenberg 服务单元测试。
 *
 * @author Ateng
 * @since 2026-12-17
 */

describe('ext-document pure rules and binary fixtures', () => {
  it('declares canonical extension metadata, 3 tables, 13 menu seeds, 6 object prefixes, and 25 error codes', () => {
    expect(EXT_DOCUMENT_EXTENSION_ID).toBe('document');
    expect(EXT_DOCUMENT_TABLES).toEqual(['ext_doc_template', 'ext_doc_seal', 'ext_doc_record']);
    expect(EXT_DOCUMENT_MENU_IDS).toHaveLength(13);
    expect(EXT_DOCUMENT_MENU_IDS[0]).toBe('63000');
    expect(EXT_DOCUMENT_MENU_IDS[12]).toBe('63012');
    expect(EXT_DOCUMENT_KEY_PREFIXES).toEqual([
      'doc/template/',
      'doc/seal/',
      'doc/tmp-input/',
      'doc/artifact/trial/',
      'doc/artifact/standard/',
      'doc/artifact/permanent/',
    ]);
    const codeValues = Object.values(EXT_DOCUMENT_CODES);
    expect(codeValues).toHaveLength(25);
    expect(Math.min(...codeValues)).toBe(124001);
    expect(Math.max(...codeValues)).toBe(124025);
  });

  it('builds valid .docx, PNG, CSV, fake SVG, and multi-page PDF binary fixtures', () => {
    const docx = buildValidDocxTemplateBuffer({ includeSpringEl: true });
    assertZipMagicBytes(docx, 'docx fixture');
    const xmlText = extractDocxDocumentXmlText(docx);
    expect(xmlText).toContain('{{title}}');
    expect(xmlText).toContain('{{seal}}');
    expect(xmlText).toContain('java.lang.System');

    const png = buildValidSealPngBuffer(24, 24);
    assertPngMagicBytes(png, 'seal png fixture');

    const fakeSvg = buildFakeSvgAsPngBuffer();
    expect(() => assertPngMagicBytes(fakeSvg, 'fake svg')).toThrow();
    expect(fakeSvg.toString('utf8')).toContain('<svg');

    const pdf2 = buildMinimalPdfBytes(2, { lines: ['SEAL_ANCHOR', 'SECRET_TOKEN_001'] });
    assertPdfMagicBytes(pdf2, '2-page pdf');
    const pdf2Text = pdf2.toString('ascii');
    expect(pdf2Text).toContain('/Count 2');
    expect(pdf2Text).toContain('SEAL_ANCHOR');
    expect(pdf2Text).toContain('%%EOF');

    const pdf51 = buildMinimalPdfBytes(51);
    assertPdfMagicBytes(pdf51, '51-page pdf');
    expect(pdf51.toString('ascii')).toContain('/Count 51');

    const acroPdf = buildMinimalAcroFormPdfBytes(['doc_title', 'doc_no'], {
      lines: ['ACROFORM_FIXTURE'],
    });
    assertPdfMagicBytes(acroPdf, 'acroform pdf');
    const acroText = acroPdf.toString('ascii');
    expect(acroText).toContain('/AcroForm');
    expect(acroText).toContain('/FT /Tx');
    expect(acroText).toContain('/T (doc_title)');
    expect(acroText).toContain('/T (doc_no)');

    const csv = buildBatchCsvBuffer(['title', 'memo'], [{ title: '合同A', memo: '含,逗号' }]);
    expect(csv.toString('utf8')).toBe('title,memo\n合同A,"含,逗号"\n');
  });

  it('enforces password stripping, snowflake string ids, and 6-tier object key prefixes', () => {
    expect(() =>
      assertNoPlainPasswordInSnapshot('{"trial":true}', ['Own@2026', 'Usr@2026'], 'clean snapshot'),
    ).not.toThrow();
    expect(() =>
      assertNoPlainPasswordInSnapshot('{"note":"Own@2026"}', ['Own@2026'], 'leaked password'),
    ).toThrow();
    expect(() =>
      assertNoPlainPasswordInSnapshot('{"ownerPassword":"***"}', [], 'unstripped key'),
    ).toThrow();

    expect(() =>
      assertDocSnowflakeStringIds({ id: '189001', tenantId: '0' }, ['id', 'tenantId'], 'valid ids'),
    ).not.toThrow();
    expect(() =>
      assertDocSnowflakeStringIds({ id: 189001 }, ['id'], 'numeric id'),
    ).toThrow();

    for (const prefix of EXT_DOCUMENT_KEY_PREFIXES) {
      expect(() =>
        assertDocObjectKeyPrefixValid(`${prefix}0/20261217/sample.pdf`, prefix),
      ).not.toThrow();
    }
    expect(() => assertDocObjectKeyPrefixValid('doc/tmp-input/0/a.tmp', 'tmp suffix')).toThrow();
    expect(() => assertDocObjectKeyPrefixValid('avatar/0/a.png', 'wrong prefix')).toThrow();
  });
});

describe('Mock Gotenberg server fault injection', () => {
  let server: GotenbergMockServerHandle | null = null;

  afterEach(async () => {
    if (server) {
      await server.close();
      server = null;
    }
  });

  it('validates ZIP magic on convert and switches cleanly between ok, redirect, oversize, and error modes', async () => {
    server = await startGotenbergMockServer();
    const client = new GotenbergMockClient(server.baseUrl);
    const docx = buildValidDocxTemplateBuffer();

    const health = await client.health();
    expect(health.status).toBe('ok');
    expect(health.mode).toBe('ok');

    // 1. 非 ZIP 载荷应被 400 拒止并记账
    const badForm = new FormData();
    badForm.append('files', new Blob(['not-a-zip'], { type: 'text/plain' }), 'bad.docx');
    const badResp = await fetch(`${server.baseUrl}/forms/libreoffice/convert`, {
      method: 'POST',
      body: badForm,
    });
    expect(badResp.status).toBe(400);

    // 2. 合法 .docx 在 ok 模式下返回合法 %PDF-1.4
    const okForm = new FormData();
    okForm.append('files', new Blob([new Uint8Array(docx)]), 'template.docx');
    const okResp = await fetch(`${server.baseUrl}/forms/libreoffice/convert`, {
      method: 'POST',
      body: okForm,
    });
    expect(okResp.status).toBe(200);
    expect(okResp.headers.get('content-type')).toContain('application/pdf');
    assertPdfMagicBytes(Buffer.from(await okResp.arrayBuffer()), 'mock gotenberg ok response');

    // 3. redirect 模式应返回 302 与 Location
    await client.setMode({ mode: 'redirect', redirectLocation: 'http://127.0.0.1:1/blocked' });
    const redirForm = new FormData();
    redirForm.append('files', new Blob([new Uint8Array(docx)]), 'template.docx');
    const redirResp = await fetch(`${server.baseUrl}/forms/libreoffice/convert`, {
      method: 'POST',
      body: redirForm,
      redirect: 'manual',
    });
    expect(redirResp.status).toBe(302);
    expect(redirResp.headers.get('location')).toBe('http://127.0.0.1:1/blocked');

    // 4. oversize 模式应返回超出设定字节数的 PDF 占位流
    await client.setMode({ mode: 'oversize', oversizeBytes: 128 * 1024 });
    const overForm = new FormData();
    overForm.append('files', new Blob([new Uint8Array(docx)]), 'template.docx');
    const overResp = await fetch(`${server.baseUrl}/forms/libreoffice/convert`, {
      method: 'POST',
      body: overForm,
    });
    expect(overResp.status).toBe(200);
    const overBuf = Buffer.from(await overResp.arrayBuffer());
    expect(overBuf.length).toBe(128 * 1024);
    assertPdfMagicBytes(overBuf, 'mock gotenberg oversize response');

    // 5. error 模式应返回 503
    await client.setMode({ mode: 'error', errorStatus: 503 });
    const errForm = new FormData();
    errForm.append('files', new Blob([new Uint8Array(docx)]), 'template.docx');
    const errResp = await fetch(`${server.baseUrl}/forms/libreoffice/convert`, {
      method: 'POST',
      body: errForm,
    });
    expect(errResp.status).toBe(503);

    const captured = await client.getRequests();
    expect(captured).toHaveLength(5);
    expect(captured[0]?.hasZipMagic).toBe(false);
    expect(captured[1]?.hasZipMagic).toBe(true);

    await client.reset();
    expect(await client.getRequests()).toHaveLength(0);
    expect((await client.health()).mode).toBe('ok');
  });
});
