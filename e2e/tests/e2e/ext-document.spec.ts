import { request as playwrightRequest } from '@playwright/test';
import { SolidApiClient, type RouteMenuResponse } from '../../src/clients/api-client';
import { assertCloudInternalShellsReady } from '../../src/clients/cloud-probe-client';
import { ExtDocumentApiClient } from '../../src/clients/ext-document-api-client';
import { RbacApiClient, type MenuTreeNode } from '../../src/clients/rbac-api-client';
import { TenantGovernanceApi } from '../../src/clients/tenant-api-client';
import { assertSameTokenRejected } from '../../src/core/cloud-parity-rules';
import {
  EXT_DOCUMENT_CODES,
  EXT_DOCUMENT_EXTENSION_ID,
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
  buildMinimalPdfBytes,
  buildValidDocxTemplateBuffer,
  buildValidSealPngBuffer,
  extractDocxDocumentXmlText,
} from '../../src/core/ext-document-rules';
import { expect, test } from '../../src/fixtures/test-fixtures';
import { GotenbergMockClient } from '../../src/mocks/gotenberg-mock-server';
import {
  loginForDocumentThroughUi,
  openExtDocumentPage,
  verifyDocumentTabsAndUploadDrawersUi,
} from '../../src/pages/ext-document-actions';
import { preflightTenantMode } from '../../src/pages/tenant-actions';

/**
 * 工单 `#297` `ext-document` 文档模板套打与 PDF 治理离线 Mock Gotenberg 双态双端 E2E 闭环验收（`@ext-document`）：
 * 零公网访问、零真实 Gotenberg 容器、零服务端后门贯通 Cloud `SA-SAME-TOKEN` 零信任、
 * 租户套餐门控（`63000~63012`）、平台共享模板只读与克隆、双域视觉印章隐私隔离（`124010`/`124011`）、
 * SSRF `124005` 与 `SpringEL` 物理锁死、Mock Gotenberg 一步转 PDF 及 `302`/超体积 `124017` 熔断、
 * 大 PDF 三模上传 + `[C24]` 栅格穿透 + 6 步安全治理 + 口令脱敏 + 独立去密与权限隔离（`124012`/`124014`/`124015`/`124022`）、
 * 批量套打上限（`124018`）+ 同步 ZIP + 跨人隔离（`124020`）+ 零凭据预览与 5m 短链，
 * 以及双端（`admin-web` `/file-viewer/` 防 SPA 回退 & `admin-web-vben` 原生 `<iframe>` Blob 预览）四页签闭环。
 *
 * @author Ateng
 * @since 2026-12-17
 */

const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const LIMITED_DOC_EXCLUDED_MENUS = new Set<string>(['63008', '63010', '63011', '63012']);

function collectMenuIdsWithOptions(
  nodes: Array<RouteMenuResponse | MenuTreeNode>,
  includeExtDocument: boolean,
): string[] {
  const docSet = new Set<string>(EXT_DOCUMENT_MENU_IDS);
  const collected = new Set<string>();
  const walk = (list: Array<RouteMenuResponse | MenuTreeNode>): void => {
    for (const node of list) {
      if (node.platformOnly === true) {
        continue;
      }
      const id = String(node.id);
      if (includeExtDocument || !docSet.has(id)) {
        collected.add(id);
      }
      if (Array.isArray(node.children) && node.children.length > 0) {
        walk(node.children);
      }
    }
  };
  walk(nodes);
  if (includeExtDocument) {
    for (const id of EXT_DOCUMENT_MENU_IDS) {
      collected.add(id);
    }
  }
  return Array.from(collected);
}

test.describe('ext-document 文档中心离线 Mock Gotenberg 双态双端黑盒闭环 @ext-document', () => {
  test('贯通 Cloud 零信任、模板共享克隆、印章隔离、Mock Gotenberg 熔断、6 步治理与双端预览 UI', async ({
    page,
    e2eConfig,
    targetVariant,
    db,
    registerCleanup,
  }) => {
    test.setTimeout(e2eConfig.serverMode === 'cloud' ? 600_000 : 420_000);

    if (!e2eConfig.adminPassword) {
      throw new Error('未解析到超级管理员密码，请配置 E2E_ADMIN_PASSWORD 或本地 super-admin-password');
    }

    const reqCtx = await playwrightRequest.newContext();
    registerCleanup(async () => reqCtx.dispose());

    const baseApi = new SolidApiClient(reqCtx, e2eConfig.apiBaseUrl);
    await preflightTenantMode(baseApi, true);

    const mockGotenbergUrl = process.env.E2E_GOTENBERG_MOCK_URL?.trim() || '';
    const gotenbergMock = mockGotenbergUrl ? new GotenbergMockClient(mockGotenbergUrl) : null;
    if (gotenbergMock) {
      await gotenbergMock.reset();
      registerCleanup(async () => {
        await gotenbergMock.reset().catch(() => {});
      });
    }

    // ==================== 阶段 0：Cloud 零信任、Flyway 230 物理 3 表与能力探测 ====================
    if (e2eConfig.serverMode === 'cloud') {
      await assertCloudInternalShellsReady(
        reqCtx,
        e2eConfig.cloudAuthUrl,
        e2eConfig.cloudSystemUrl,
      );
      for (const directEndpoint of [
        '/admin/ext/document/capabilities',
        '/admin/ext/document/templates/page',
        '/admin/ext/document/seals/page',
        '/admin/ext/document/records/page',
      ]) {
        const directResp = await reqCtx.fetch(
          `${e2eConfig.cloudSystemUrl.replace(/\/+$/, '')}${directEndpoint}`,
          { method: 'GET', timeout: 10_000 },
        );
        assertSameTokenRejected(
          {
            status: directResp.status(),
            headers: directResp.headers(),
            bodyText: await directResp.text(),
          },
          `Cloud 内部壳直击 ${directEndpoint}`,
        );
      }
      await baseApi.callExpectBizError('GET', '/admin/ext/document/capabilities', [401]);
    }

    const superLogin = await baseApi.login({
      username: e2eConfig.adminUsername,
      password: e2eConfig.adminPassword,
      tenantCode: '000000',
    });
    const superApi = baseApi.withAuth(superLogin.tokenValue, '0');
    const superDoc = new ExtDocumentApiClient(superApi, reqCtx, e2eConfig.apiBaseUrl, {
      token: superLogin.tokenValue,
      tenantId: '0',
    });
    registerCleanup(async () => {
      await superApi.logout().catch(() => {});
    });

    const superProfile = await superApi.getAuthInfo();
    expect(superProfile.enabledExtensions).toContain(EXT_DOCUMENT_EXTENSION_ID);

    const existingTables = await db.queryAll<{ cnt: number }>(
      `SELECT COUNT(*) AS cnt FROM information_schema.tables WHERE table_name IN (${EXT_DOCUMENT_TABLES.map(() => '?').join(',')})`,
      [...EXT_DOCUMENT_TABLES],
    );
    expect(Number(existingTables[0]?.cnt ?? 0)).toBeGreaterThanOrEqual(EXT_DOCUMENT_TABLES.length);

    const capabilities = await superDoc.getCapabilities();
    expect(capabilities.pdfConvertAvailable).toBe(true);
    expect(capabilities.syncBatchMaxCount).toBe(20);

    // ==================== 阶段 1：租户套餐门控（63000~63012）与受限普通用户 ====================
    const suffix = `${targetVariant === 'admin-web-vben' ? 'vb' : 'aw'}_${Date.now().toString(36)}`;
    const rbacSuper = new RbacApiClient(superApi);
    const tenantGov = new TenantGovernanceApi(superApi);
    const grantableTree = await rbacSuper.getRoleGrantableMenuTree();

    const noDocPkgId = await tenantGov.createTestPackage({
      packageName: `e2e_doc_off_${suffix}`,
      menuIds: collectMenuIdsWithOptions(grantableTree, false),
    });
    const docPkgId = await tenantGov.createTestPackage({
      packageName: `e2e_doc_on_${suffix}`,
      menuIds: collectMenuIdsWithOptions(grantableTree, true),
    });
    registerCleanup(async () => {
      await tenantGov.deletePackages([docPkgId, noDocPkgId]).catch(() => {});
    });

    const tenantPwd = 'E2eDocSecret@2026';
    const tenantCodeA = `e2e_da_${suffix}`.slice(0, 24);
    const tenantAdminA = `e2e_da_adm_${suffix}`;
    const tenantA = await tenantGov.createTestTenant({
      tenantCode: tenantCodeA,
      tenantName: `e2e_doc_off_tenant_${suffix}`,
      packageId: noDocPkgId,
      accountCount: 10,
      adminUsername: tenantAdminA,
      adminPassword: tenantPwd,
    });
    registerCleanup(async () => {
      await tenantGov.deleteTestTenants([tenantA.tenantId], [tenantCodeA]).catch(() => {});
    });
    const tALogin = await baseApi.login({
      username: tenantAdminA,
      password: tenantPwd,
      tenantCode: tenantCodeA,
    });
    const tAApi = baseApi.withAuth(tALogin.tokenValue, tenantA.tenantId);
    registerCleanup(async () => {
      await tAApi.logout().catch(() => {});
    });
    expect((await tAApi.getAuthInfo()).enabledExtensions).not.toContain(EXT_DOCUMENT_EXTENSION_ID);
    await tAApi.callExpectBizError('GET', '/admin/ext/document/templates/page', [403]);

    const tenantCodeB = `e2e_db_${suffix}`.slice(0, 24);
    const tenantAdminB = `e2e_db_adm_${suffix}`;
    const tenantB = await tenantGov.createTestTenant({
      tenantCode: tenantCodeB,
      tenantName: `e2e_doc_on_tenant_${suffix}`,
      packageId: docPkgId,
      accountCount: 15,
      adminUsername: tenantAdminB,
      adminPassword: tenantPwd,
    });
    registerCleanup(async () => {
      await tenantGov.deleteTestTenants([tenantB.tenantId], [tenantCodeB]).catch(() => {});
    });
    const tBLogin = await baseApi.login({
      username: tenantAdminB,
      password: tenantPwd,
      tenantCode: tenantCodeB,
    });
    const tBApi = baseApi.withAuth(tBLogin.tokenValue, tenantB.tenantId);
    const tBDoc = new ExtDocumentApiClient(tBApi, reqCtx, e2eConfig.apiBaseUrl, {
      token: tBLogin.tokenValue,
      tenantId: tenantB.tenantId,
    });
    registerCleanup(async () => {
      await tBApi.logout().catch(() => {});
    });

    const tenantCodeC = `e2e_dc_${suffix}`.slice(0, 24);
    const tenantAdminC = `e2e_dc_adm_${suffix}`;
    const tenantC = await tenantGov.createTestTenant({
      tenantCode: tenantCodeC,
      tenantName: `e2e_doc_iso_tenant_${suffix}`,
      packageId: docPkgId,
      accountCount: 10,
      adminUsername: tenantAdminC,
      adminPassword: tenantPwd,
    });
    registerCleanup(async () => {
      await tenantGov.deleteTestTenants([tenantC.tenantId], [tenantCodeC]).catch(() => {});
    });
    const tCLogin = await baseApi.login({
      username: tenantAdminC,
      password: tenantPwd,
      tenantCode: tenantCodeC,
    });
    const tCApi = baseApi.withAuth(tCLogin.tokenValue, tenantC.tenantId);
    const tCDoc = new ExtDocumentApiClient(tCApi, reqCtx, e2eConfig.apiBaseUrl, {
      token: tCLogin.tokenValue,
      tenantId: tenantC.tenantId,
    });
    registerCleanup(async () => {
      await tCApi.logout().catch(() => {});
    });

    // 在租户 B 内创建普通员工 U2（剔除去密、全租户审计、跨人下载、永久归档 4 项高危权限）
    const limitedRoleId = await tBApi.createTestRole({
      roleName: `e2e_doc_u2_role_${suffix}`,
      roleKey: `e2e_doc_u2_${suffix}`.slice(0, 32),
      menuIds: EXT_DOCUMENT_MENU_IDS.filter((id) => !LIMITED_DOC_EXCLUDED_MENUS.has(id)),
    });
    registerCleanup(async () => {
      await tBApi.deleteRoles([limitedRoleId]).catch(() => {});
    });
    const tBRbac = new RbacApiClient(tBApi);
    const tBDepts = await tBRbac.getDeptTree();
    const tBRootDeptId = String(tBDepts[0]?.id ?? '100');
    const u2Username = `e2e_du2_${suffix}`.slice(0, 30);
    const u2UserId = await tBApi.createTestUser({
      username: u2Username,
      nickname: `文档员工_${suffix}`,
      password: tenantPwd,
      deptId: tBRootDeptId,
      roleIds: [limitedRoleId],
    });
    registerCleanup(async () => {
      await tBApi.deleteUsers([u2UserId], [u2Username]).catch(() => {});
    });
    const u2Login = await baseApi.login({
      username: u2Username,
      password: tenantPwd,
      tenantCode: tenantCodeB,
    });
    const u2Api = baseApi.withAuth(u2Login.tokenValue, tenantB.tenantId);
    const u2Doc = new ExtDocumentApiClient(u2Api, reqCtx, e2eConfig.apiBaseUrl, {
      token: u2Login.tokenValue,
      tenantId: tenantB.tenantId,
    });
    registerCleanup(async () => {
      await u2Api.logout().catch(() => {});
    });

    // ==================== 阶段 2：模板共享克隆、印章隐私隔离、SSRF 与 SpringEL 锁死 ====================
    const docxFixture = buildValidDocxTemplateBuffer({ includeSpringEl: true });
    const sharedTplCode = `e2e_shared_${suffix}`.slice(0, 48);
    const sharedTpl = await superDoc.createTemplate({
      fileName: 'shared_contract.docx',
      mimeType: DOCX_MIME,
      buffer: docxFixture,
      templateCode: sharedTplCode,
      templateName: `e2e_平台共享合同_${suffix}`,
      templateType: 'WORD_DOCX',
      category: '合同',
      defaultRetentionPolicy: 'STANDARD',
      platformShared: true,
    });
    registerCleanup(async () => {
      await superDoc.deleteTemplates([sharedTpl.id]).catch(() => {});
    });
    assertDocSnowflakeStringIds(
      sharedTpl as unknown as Record<string, unknown>,
      ['id', 'tenantId'],
      '平台共享模板主键',
    );
    expect(sharedTpl.platformShared).toBe(true);

    // 租户 B 可见共享模板但不可改删（124006），可一键克隆为本租户独立副本
    const tBVisibleShared = await tBDoc.getTemplateDetail(sharedTpl.id);
    expect(tBVisibleShared.isShared).toBe(true);
    expect(tBVisibleShared.canManage).toBe(false);
    await tBDoc.updateTemplateExpectError(
      sharedTpl.id,
      { templateName: '非法越权修改' },
      [EXT_DOCUMENT_CODES.PLATFORM_TEMPLATE_READONLY],
    );
    await tBDoc.deleteTemplatesExpectError(
      [sharedTpl.id],
      [EXT_DOCUMENT_CODES.PLATFORM_TEMPLATE_READONLY],
    );

    const clonedTplCode = `e2e_clone_${suffix}`.slice(0, 48);
    const clonedTpl = await tBDoc.cloneTemplate(sharedTpl.id, {
      templateCode: clonedTplCode,
      templateName: `e2e_租户克隆合同_${suffix}`,
      category: '合同',
    });
    registerCleanup(async () => {
      await tBDoc.deleteTemplates([clonedTpl.id]).catch(() => {});
    });
    expect(clonedTpl.isShared).toBe(false);
    expect(clonedTpl.canManage).toBe(true);
    await tBDoc.updateTemplate(clonedTpl.id, {
      templateName: clonedTpl.templateName,
      category: clonedTpl.category ?? undefined,
      description: clonedTpl.description ?? undefined,
      defaultRetentionPolicy: clonedTpl.defaultRetentionPolicy,
      fieldSchema: clonedTpl.fieldSchema.map((field) =>
        field.name === 'seal'
          ? { ...field, label: field.label || '公章', renderKind: 'FLOATING_SEAL' }
          : field,
      ),
      version: clonedTpl.version,
    });
    expect((await tCDoc.pageTemplates({ templateCode: clonedTplCode })).records).toHaveLength(0);

    // 印章防伪（伪装 SVG -> 124011）与个人隐私隔离（124010）
    await tBDoc.createSealExpectError(
      {
        fileName: 'evil.png',
        mimeType: 'image/png',
        buffer: buildFakeSvgAsPngBuffer(),
        sealCode: `e2e_svg_${suffix}`.slice(0, 48),
        sealName: '恶意伪装印章',
        sealScope: 'TENANT_PUBLIC',
      },
      [EXT_DOCUMENT_CODES.SEAL_FILE_INVALID],
    );

    const sealPng = buildValidSealPngBuffer(48, 48);
    const pubSeal = await tBDoc.createSeal({
      fileName: 'pub_seal.png',
      mimeType: 'image/png',
      buffer: sealPng,
      sealCode: `e2e_pub_${suffix}`.slice(0, 48),
      sealName: `e2e_企业公章_${suffix}`,
      sealScope: 'TENANT_PUBLIC',
      defaultWidthPt: 110,
      defaultHeightPt: 110,
    });
    registerCleanup(async () => {
      await tBDoc.deleteSeals([pubSeal.id]).catch(() => {});
    });
    expect((await tCDoc.pageSeals({ sealCode: pubSeal.sealCode })).records).toHaveLength(0);

    const u2PersonalSeal = await u2Doc.createSeal({
      fileName: 'u2_sign.png',
      mimeType: 'image/png',
      buffer: sealPng,
      sealCode: `e2e_ps_${suffix}`.slice(0, 48),
      sealName: `e2e_个人签名章_${suffix}`,
      sealScope: 'PERSONAL',
    });
    registerCleanup(async () => {
      await u2Doc.deleteSeals([u2PersonalSeal.id]).catch(() => {});
    });
    expect(
      (await tBDoc.pageSeals({ sealCode: u2PersonalSeal.sealCode })).records,
      '管理员分页列表中严禁出现他人个人印章',
    ).toHaveLength(0);
    const stealSealResp = await tBDoc.fetchSealImageRaw(u2PersonalSeal.id);
    const stealSealBody = (await stealSealResp.json().catch(() => ({}))) as { code?: number };
    expect(stealSealBody.code, '管理员窃取他人个人印章图片应返回 124010').toBe(
      EXT_DOCUMENT_CODES.SEAL_FORBIDDEN,
    );

    // SSRF 防线（124005）
    await tBDoc.renderTemplateExpectError(
      clonedTpl.id,
      {
        variables: { title: 'SSRF探针', seal: 'https://evil.example/seal.png' },
        outputFormat: 'ORIGINAL',
      },
      [EXT_DOCUMENT_CODES.TEMPLATE_SCHEMA_INVALID],
    );

    // SpringEL 物理锁死与试渲染 TRIAL_TEMP 落库
    const trialRes = await tBDoc.renderTemplate(clonedTpl.id, {
      variables: {
        title: `E2EContract_${suffix}`,
        userPassword: 'strip-me-from-snapshot',
      },
      sealBindings: { seal: pubSeal.id },
      outputFormat: 'ORIGINAL',
      trial: true,
    });
    expect(trialRes.retentionPolicy).toBe('TRIAL_TEMP');
    const trialPreviewResp = await tBDoc.fetchRecordPreviewRaw(trialRes.recordId);
    expect(trialPreviewResp.status()).toBe(200);
    const trialDocxBuf = Buffer.from(await trialPreviewResp.body());
    assertZipMagicBytes(trialDocxBuf, '试渲染 DOCX 产物');
    const renderedXml = extractDocxDocumentXmlText(trialDocxBuf);
    expect(renderedXml).toContain(`E2EContract_${suffix}`);
    expect(renderedXml).not.toMatch(/21\.\d+\.\d+/);

    const trialDbRow = await db.queryOne<{
      params_snapshot_json: string | null;
      artifact_object_key: string | null;
    }>(
      'SELECT params_snapshot_json, artifact_object_key FROM ext_doc_record WHERE id = ?',
      [trialRes.recordId],
    );
    assertNoPlainPasswordInSnapshot(
      trialDbRow?.params_snapshot_json,
      ['strip-me-from-snapshot'],
      '试渲染台账快照',
    );
    if (trialDbRow?.artifact_object_key) {
      assertDocObjectKeyPrefixValid(trialDbRow.artifact_object_key, '试渲染产物键');
    }

    // ==================== 阶段 3：Mock Gotenberg 一步转 PDF 与 [B81] 故障注入熔断 ====================
    const tplPdfOwnerPwd = `TplOwn@${suffix.slice(-4)}`;
    const tplPdfUserPwd = `TplUsr@${suffix.slice(-4)}`;
    const pdfRenderRes = await tBDoc.renderTemplate(clonedTpl.id, {
      variables: { title: `PdfContract_${suffix}` },
      sealBindings: { seal: pubSeal.id },
      outputFormat: 'PDF',
      retentionPolicy: 'STANDARD',
      governance: {
        watermark: { text: 'ATENG-CONFIDENTIAL' },
        security: { ownerPassword: tplPdfOwnerPwd, userPassword: tplPdfUserPwd },
      },
    });
    expect(pdfRenderRes.contentType).toContain('application/pdf');
    const tplPdfDbRow = await db.queryOne<{ params_snapshot_json: string | null }>(
      'SELECT params_snapshot_json FROM ext_doc_record WHERE id = ?',
      [pdfRenderRes.recordId],
    );
    assertNoPlainPasswordInSnapshot(
      tplPdfDbRow?.params_snapshot_json,
      [tplPdfOwnerPwd, tplPdfUserPwd],
      '一步转 PDF 台账快照',
    );

    if (gotenbergMock) {
      const capturedOk = await gotenbergMock.getRequests({ path: '/forms/libreoffice/convert' });
      expect(capturedOk.length).toBeGreaterThanOrEqual(1);
      expect(capturedOk[capturedOk.length - 1]?.hasZipMagic).toBe(true);

      try {
        await gotenbergMock.setMode({ mode: 'redirect', redirectLocation: 'http://127.0.0.1:1/forbidden' });
        await tBDoc.renderTemplateExpectError(
          clonedTpl.id,
          { variables: { title: 'redirect_probe' }, outputFormat: 'PDF' },
          [EXT_DOCUMENT_CODES.PDF_CONVERT_UNAVAILABLE],
        );

        await gotenbergMock.setMode({ mode: 'oversize', oversizeBytes: 22 * 1024 * 1024 });
        await tBDoc.renderTemplateExpectError(
          clonedTpl.id,
          { variables: { title: 'oversize_probe' }, outputFormat: 'PDF' },
          [EXT_DOCUMENT_CODES.PDF_CONVERT_UNAVAILABLE],
        );
      } finally {
        await gotenbergMock.setMode({ mode: 'ok' });
      }
    }

    // ==================== 阶段 4：大 PDF 三模上传 + [C24] 栅格穿透 + 6 步治理 + 独立去密 ====================
    const pdf51Init = await tBDoc.uploadGovernDirect('too_many_pages.pdf', buildMinimalPdfBytes(51));
    await tBDoc.executeGovernanceExpectError(
      {
        uploadToken: pdf51Init.uploadToken,
        governance: { watermark: { text: 'OVER_PAGE_TEST' } },
      },
      [EXT_DOCUMENT_CODES.PDF_PAGE_LIMIT_EXCEEDED],
    );

    const governSourcePdf = buildMinimalPdfBytes(2, {
      lines: ['SEAL_ANCHOR', 'SECRET_TOKEN_001'],
    });
    const governInit = await tBDoc.uploadGovernDirect('source_contract.pdf', governSourcePdf);

    const pageImgResp = await tBDoc.fetchUploadSessionPageImageRaw(governInit.uploadToken, 1, {
      dpi: 150,
    });
    expect(pageImgResp.status(), '上传会话页图预览应返回 200（含 Cloud [C24] 网关穿透）').toBe(200);
    expect(pageImgResp.headers()['content-type']).toContain('image/png');
    expect(pageImgResp.headers()['cache-control']).toContain('no-store');
    expect(pageImgResp.headers()['x-content-type-options']).toBe('nosniff');
    expect(pageImgResp.headers()['x-frame-options']).toBe('SAMEORIGIN');
    assertPngMagicBytes(Buffer.from(await pageImgResp.body()), '待治理底图 PNG');

    const govOwnerPwd = `GovOwn@${suffix.slice(-4)}`;
    const govUserPwd = `GovUsr@${suffix.slice(-4)}`;

    // 受限员工 U2 指定 PERMANENT 策略应拦截 124022，调用独立去密应返回 403
    const u2TempInit = await u2Doc.uploadGovernDirect('u2_perm_probe.pdf', buildMinimalPdfBytes(1));
    await u2Doc.executeGovernanceExpectError(
      {
        uploadToken: u2TempInit.uploadToken,
        retentionPolicy: 'PERMANENT',
        governance: { watermark: { text: 'U2_TEST' } },
      },
      [EXT_DOCUMENT_CODES.PERMANENT_ARCHIVE_FORBIDDEN],
    );

    const governedRes = await tBDoc.executeGovernance({
      uploadToken: governInit.uploadToken,
      retentionPolicy: 'PERMANENT',
      bizType: 'E2E_DOC_TEST',
      bizNo: `BIZ_${suffix}`,
      governance: {
        flattenForms: true,
        redact: { keywords: ['SECRET_TOKEN_001'], ignoreCase: true, stripMetadata: true },
        seals: [{ sealId: pubSeal.id, positionMode: 'KEYWORD', keyword: 'SEAL_ANCHOR', matchMode: 'FIRST' }],
        watermark: { text: 'ATENG-ARCHIVE' },
        security: { ownerPassword: govOwnerPwd, userPassword: govUserPwd, allowPrint: true, allowCopy: false },
      },
    });
    expect(governedRes.retentionPolicy).toBe('PERMANENT');
    const governedDbRow = await db.queryOne<{
      params_snapshot_json: string | null;
      artifact_object_key: string | null;
    }>(
      'SELECT params_snapshot_json, artifact_object_key FROM ext_doc_record WHERE id = ?',
      [governedRes.recordId],
    );
    assertNoPlainPasswordInSnapshot(
      governedDbRow?.params_snapshot_json,
      [govOwnerPwd, govUserPwd],
      '6 步治理台账快照',
    );
    if (governedDbRow?.artifact_object_key) {
      assertDocObjectKeyPrefixValid(governedDbRow.artifact_object_key, '永久归档产物键');
      expect(governedDbRow.artifact_object_key.startsWith('doc/artifact/permanent/')).toBe(true);
    }

    // 消费后重放 uploadToken 应拦截 124012
    await tBDoc.executeGovernanceExpectError(
      { uploadToken: governInit.uploadToken, governance: {} },
      [EXT_DOCUMENT_CODES.UPLOAD_SESSION_INVALID],
    );

    // 携带 X-Pdf-Password 请求头读取已加密记录底图（口令严禁写入 URL Query）
    const encPageImgResp = await tBDoc.fetchRecordPageImageRaw(governedRes.recordId, 1, {
      dpi: 120,
      sourcePassword: govUserPwd,
    });
    expect(encPageImgResp.status()).toBe(200);
    assertPngMagicBytes(Buffer.from(await encPageImgResp.body()), '加密记录底图 PNG');

    // 独立去密：U2 缺权限返回 403，管理员错口令 124015，正口令导出明文新记录
    await u2Doc.decryptPdfExpectError(
      { sourceRecordId: governedRes.recordId, sourcePassword: govUserPwd },
      [403],
    );
    await tBDoc.decryptPdfExpectError(
      { sourceRecordId: governedRes.recordId, sourcePassword: 'WRONG_PASSWORD' },
      [EXT_DOCUMENT_CODES.PDF_PASSWORD_INCORRECT],
    );
    const decryptedRes = await tBDoc.decryptPdf({
      sourceRecordId: governedRes.recordId,
      sourcePassword: govUserPwd,
      retentionPolicy: 'STANDARD',
    });
    expect(decryptedRes.operationType).toBe('PDF_DECRYPT');
    const decryptedPreviewResp = await tBDoc.fetchRecordPreviewRaw(decryptedRes.recordId);
    expect(decryptedPreviewResp.status()).toBe(200);
    assertPdfMagicBytes(Buffer.from(await decryptedPreviewResp.body()), '去密明文 PDF');

    // ==================== 阶段 5：批量上限 124018、同步 ZIP、跨人隔离与双端 UI 闭环 ====================
    const overRows = Array.from({ length: 21 }, (_, idx) => ({ title: `Row_${idx + 1}` }));
    await tBDoc.batchRenderJsonExpectError(
      clonedTpl.id,
      { rows: overRows, outputFormat: 'ORIGINAL', async: false },
      [EXT_DOCUMENT_CODES.BATCH_COUNT_EXCEEDED],
    );

    const jsonBatchRes = await tBDoc.batchRenderJson(clonedTpl.id, {
      rows: [{ title: 'BatchJson_1' }, { title: 'BatchJson_2' }],
      sealBindings: { seal: pubSeal.id },
      outputFormat: 'ORIGINAL',
      async: false,
      retentionPolicy: 'STANDARD',
    });
    expect(jsonBatchRes.asyncSubmitted).toBe(false);
    expect(jsonBatchRes.totalCount).toBe(2);
    expect(jsonBatchRes.record?.recordId).toBeTruthy();

    const csvBuf = buildBatchCsvBuffer(['title'], [{ title: 'BatchCsv_1' }, { title: 'BatchCsv_2' }]);
    const csvBatchRes = await tBDoc.batchRenderFile(clonedTpl.id, {
      fileName: 'batch_rows.csv',
      mimeType: 'text/csv',
      buffer: csvBuf,
      sealBindings: { seal: pubSeal.id },
      outputFormat: 'ORIGINAL',
      async: false,
      retentionPolicy: 'STANDARD',
    });
    expect(csvBatchRes.asyncSubmitted).toBe(false);
    const batchZipResp = await tBDoc.fetchRecordPreviewRaw(csvBatchRes.record!.recordId, {
      download: true,
    });
    expect(batchZipResp.status()).toBe(200);
    assertZipMagicBytes(Buffer.from(await batchZipResp.body()), 'CSV 批量套打 ZIP');

    // 跨人隔离：U2 无 record:list-all / record:download-any 无法读取管理员台账（124020）
    await u2Doc.getRecordDetailExpectError(decryptedRes.recordId, [
      EXT_DOCUMENT_CODES.RECORD_NOT_FOUND,
    ]);
    await u2Doc.issueRecordDownloadUrlExpectError(decryptedRes.recordId, [
      EXT_DOCUMENT_CODES.RECORD_NOT_FOUND,
    ]);

    // 管理员零凭据同源预览流响应头与 5m 短链下载校验
    const inlinePreviewResp = await tBDoc.fetchRecordPreviewRaw(decryptedRes.recordId);
    expect(inlinePreviewResp.status()).toBe(200);
    expect(inlinePreviewResp.headers()['content-disposition']).toContain('inline');
    expect(inlinePreviewResp.headers()['cache-control']).toContain('no-store');
    expect(inlinePreviewResp.headers()['x-content-type-options']).toBe('nosniff');
    expect(inlinePreviewResp.headers()['x-frame-options']).toBe('SAMEORIGIN');

    const dlInfo = await tBDoc.issueRecordDownloadUrl(decryptedRes.recordId);
    expect(dlInfo.downloadUrl).toBeTruthy();
    expect(dlInfo.expireAt).toBeTruthy();

    // 双端 UI 四页签与差异化 PDF 预览全闭环
    await loginForDocumentThroughUi(page, targetVariant, {
      tenantCode: tenantCodeB,
      username: tenantAdminB,
      password: tenantPwd,
    });
    await openExtDocumentPage(page, targetVariant);
    await verifyDocumentTabsAndUploadDrawersUi(page, targetVariant, {
      templateId: clonedTpl.id,
      sealId: pubSeal.id,
      pdfRecordId: decryptedRes.recordId,
    });
  });
});
