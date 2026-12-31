import { request as playwrightRequest } from '@playwright/test';
import { SolidApiClient } from '../../src/clients/api-client';
import { ExtDocumentApiClient } from '../../src/clients/ext-document-api-client';
import {
  buildMinimalAcroFormPdfBytes,
  EXT_DOCUMENT_CODES,
} from '../../src/core/ext-document-rules';
import { expect, test } from '../../src/fixtures/test-fixtures';
import {
  configureTemplatePrintPresetThroughUi,
  loginForDocumentThroughUi,
  openExtDocumentPage,
  verifyRecordPrintAuditInUi,
} from '../../src/pages/ext-document-actions';

/**
 * `ext-document` 桌面原生直打预设与防重原子审计双态闭环（`@ext-document @desktop-collab`）。
 *
 * 零外部 Gotenberg 依赖，直接基于最小合法 `%PDF-1.4` 上传 `PDF_FORM` 模板并套打生成归档 PDF 记录，完整验证：
 * 1. 非法打印预设参数（非法纸张规格、越界上限、越界边距）在模板创建与更新阶段严格拦截返回 `124023`；
 * 2. 双轨管理端（`admin-web` / `admin-web-vben`）`/ext/document` 模板编辑抽屉「本机打印预设」配置 `A4` 与 `maxPrintCount=2` 并落库；
 * 3. 无 Gotenberg 依赖套打生成 PDF 记录后，连续上报 `POST /admin/ext/document/records/{id}/print-audit`：
 *    - 非法 `copies` 拦截返 `124025`；
 *    - 第 1 次成功：`alreadyPrintedBefore=false, printCount=1, maxPrintCount=2`；
 *    - 第 2 次成功：`alreadyPrintedBefore=true, printCount=2, maxPrintCount=2`；
 *    - 第 3 次触发原子 SQL 硬上限阻断返回 `124024`；
 * 4. 双轨管理端台账列表与记录详情抽屉准确回显 `printCount`（`2 次 / 上限 2 次`）与 `lastPrintedAt`。
 *
 * @author Ateng
 * @since 2026-12-30
 */

test.describe('ext-document 打印预设配置与防重原子审计双态闭环 @ext-document @desktop-collab', () => {
  test('贯通打印预设非法校验 124023、双端模板抽屉配置、零 Gotenberg 渲染、124024 硬上限与台账详情回显', async ({
    page,
    e2eConfig,
    targetVariant,
    registerCleanup,
  }) => {
    test.setTimeout(e2eConfig.serverMode === 'cloud' ? 360_000 : 240_000);
    if (!e2eConfig.adminPassword) {
      throw new Error(
        '未解析到超级管理员密码，请配置 E2E_ADMIN_PASSWORD 或本地 application-local.yml 中 super-admin-password',
      );
    }

    const reqCtx = await playwrightRequest.newContext();
    registerCleanup(async () => {
      await reqCtx.dispose();
    });

    const baseApi = new SolidApiClient(reqCtx, e2eConfig.apiBaseUrl);
    const suffix = `${targetVariant === 'admin-web-vben' ? 'vb' : 'aw'}_${Date.now().toString(36)}`;

    const superLogin = await baseApi.login({
      username: e2eConfig.adminUsername,
      password: e2eConfig.adminPassword,
      tenantCode: '000000',
    });
    const superApi = baseApi.withAuth(superLogin.tokenValue, '0');
    const docApi = new ExtDocumentApiClient(superApi, reqCtx, e2eConfig.apiBaseUrl, {
      token: superLogin.tokenValue,
      tenantId: '0',
    });

    const pdfTemplateBytes = buildMinimalAcroFormPdfBytes(['doc_title'], {
      lines: [`E2E Desktop Print Audit Template ${suffix}`],
    });
    const templateCode = `e2e_print_${suffix}`;
    const templateName = `e2e_打印预设模板_${suffix}`;

    // 1. 校验新建模板传入非法 printPresetJson 触发 124023
    await docApi.createTemplateExpectError(
      {
        fileName: `${templateCode}_bad.pdf`,
        mimeType: 'application/pdf',
        buffer: pdfTemplateBytes,
        templateCode: `${templateCode}_bad`,
        templateName: `${templateName}_非法`,
        templateType: 'PDF_FORM',
        printPresetJson: JSON.stringify({ paperSize: 'INVALID_A9', maxPrintCount: 2 }),
      },
      [EXT_DOCUMENT_CODES.PRINT_PRESET_INVALID],
    );

    // 2. 上传合法零 Gotenberg 依赖的 PDF_FORM 模板
    const createdTpl = await docApi.createTemplate({
      fileName: `${templateCode}.pdf`,
      mimeType: 'application/pdf',
      buffer: pdfTemplateBytes,
      templateCode,
      templateName,
      templateType: 'PDF_FORM',
      category: 'e2e_print',
      defaultRetentionPolicy: 'STANDARD',
    });
    registerCleanup(async () => {
      await docApi.deleteTemplates([createdTpl.id]).catch(() => {});
    });

    // 3. 校验更新模板传入越界 maxPrintCount / marginTopMm 触发 124023
    await docApi.updateTemplateExpectError(
      createdTpl.id,
      {
        templateName,
        defaultRetentionPolicy: 'STANDARD',
        printPreset: { paperSize: 'A4', orientation: 'PORTRAIT', maxPrintCount: 0 },
        version: createdTpl.version,
      },
      [EXT_DOCUMENT_CODES.PRINT_PRESET_INVALID],
    );
    await docApi.updateTemplateExpectError(
      createdTpl.id,
      {
        templateName,
        defaultRetentionPolicy: 'STANDARD',
        printPreset: { paperSize: 'A4', orientation: 'PORTRAIT', marginTopMm: 150 },
        version: createdTpl.version,
      },
      [EXT_DOCUMENT_CODES.PRINT_PRESET_INVALID],
    );

    // 4. 在双轨管理端模板编辑抽屉配置打印预设（A4 + maxPrintCount=2）
    await loginForDocumentThroughUi(page, targetVariant, {
      tenantCode: '000000',
      username: e2eConfig.adminUsername,
      password: e2eConfig.adminPassword,
    });
    await openExtDocumentPage(page, targetVariant);
    const updatedTpl = await configureTemplatePrintPresetThroughUi(page, targetVariant, {
      templateId: createdTpl.id,
      templateCode,
      paperSizeLabelRegex: /A4/,
      maxPrintCount: 2,
    });
    expect(updatedTpl.printPreset?.paperSize).toBe('A4');
    expect(updatedTpl.printPreset?.maxPrintCount).toBe(2);

    // 5. 零 Gotenberg 渲染 PDF_FORM 模板产出合法归档 PDF 记录
    const renderResult = await docApi.renderTemplate(createdTpl.id, {
      variables: { doc_title: `E2E Desktop Print ${suffix}` },
      outputFormat: 'PDF',
      retentionPolicy: 'STANDARD',
      bizType: 'e2e_desktop_print',
      bizNo: suffix,
    });
    expect(renderResult.recordId).toBeTruthy();
    expect(renderResult.contentType).toBe('application/pdf');

    // 6. 校验打印审计参数边界（124025）与连续上报防重原子硬上限（124024）
    await docApi.printAuditExpectError(
      renderResult.recordId,
      { copies: 0, printerName: 'E2E-Virtual-PDF' },
      [EXT_DOCUMENT_CODES.PRINT_AUDIT_INVALID],
    );
    await docApi.printAuditExpectError(
      renderResult.recordId,
      { copies: 100, printerName: 'E2E-Virtual-PDF' },
      [EXT_DOCUMENT_CODES.PRINT_AUDIT_INVALID],
    );

    const audit1 = await docApi.printAudit(renderResult.recordId, {
      copies: 1,
      printerName: 'E2E-Virtual-PDF',
    });
    expect(audit1.recordId).toBe(renderResult.recordId);
    expect(audit1.alreadyPrintedBefore, '首次打印审计 alreadyPrintedBefore 应为 false').toBe(false);
    expect(audit1.printCount).toBe(1);
    expect(audit1.maxPrintCount).toBe(2);
    expect(audit1.lastPrintedAt).toBeTruthy();

    const audit2 = await docApi.printAudit(renderResult.recordId, {
      copies: 1,
      printerName: 'E2E-Virtual-PDF',
    });
    expect(audit2.alreadyPrintedBefore, '第二次打印审计 alreadyPrintedBefore 应为 true').toBe(true);
    expect(audit2.printCount).toBe(2);
    expect(audit2.maxPrintCount).toBe(2);

    // 第 3 次上报命中原子上限硬阻断 124024
    await docApi.printAuditExpectError(
      renderResult.recordId,
      { copies: 1, printerName: 'E2E-Virtual-PDF' },
      [EXT_DOCUMENT_CODES.PRINT_LIMIT_EXCEEDED],
    );

    // 复核详情接口仍保持 printCount=2
    const recordDetail = await docApi.getRecordDetail(renderResult.recordId);
    expect(recordDetail.printCount).toBe(2);
    expect(recordDetail.lastPrintedAt).toBeTruthy();

    // 7. 在双轨管理端归档台账列表与详情抽屉核验 printCount 与 lastPrintedAt 回显
    await verifyRecordPrintAuditInUi(page, targetVariant, {
      recordId: renderResult.recordId,
      expectedPrintCount: 2,
      expectedMaxPrintCount: 2,
    });
  });
});
