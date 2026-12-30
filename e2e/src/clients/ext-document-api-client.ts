import { expect, type APIRequestContext, type APIResponse } from '@playwright/test';
import type { PageResult, ResultEnvelope, SolidApiClient } from './api-client';

/**
 * `ext-document` 文档模板套打与 PDF 治理强类型黑盒 REST 客户端（对齐后端 5 控制器 30 端点）：
 * 所有雪花主外键与租户 ID 全程声明为 `string`；支持三模大 PDF 上传自动路由、`X-Pdf-Password`
 * 请求头栅格页图预览、零凭据同源流式预览响应头校验与 5 分钟短链下载接口。
 *
 * @author Ateng
 * @since 2026-12-17
 */

export type DocumentTemplateType = 'WORD_DOCX' | 'PDF_FORM';
export type DocumentFieldRenderKind =
  | 'TEXT'
  | 'IMAGE'
  | 'FLOATING_SEAL'
  | 'LOOP_ROW'
  | 'LOOP_COLUMN'
  | 'CONDITION';
export type DocumentSealScope = 'TENANT_PUBLIC' | 'PERSONAL';
export type DocumentRetentionPolicy = 'TRIAL_TEMP' | 'STANDARD' | 'PERMANENT';
export type DocumentOutputFormat = 'ORIGINAL' | 'PDF';
export type DocumentOperationType =
  | 'TEMPLATE_RENDER'
  | 'TEMPLATE_TRIAL'
  | 'BATCH_RENDER'
  | 'DOCX_TO_PDF'
  | 'PDF_GOVERN'
  | 'PDF_DECRYPT';
export type DocGovernUploadMode = 'PRESIGNED_SINGLE' | 'PRESIGNED_MULTIPART' | 'SERVER_PROXY';

export interface DocCapabilitiesVO {
  pdfConvertAvailable: boolean;
  asyncBatchAvailable: boolean;
  uploadMode: 'AUTO' | 'SERVER_PROXY';
  maxTemplateBytes: number;
  maxSealBytes: number;
  maxPdfInputBytes: number;
  maxPdfPages: number;
  maxWatermarkTextLength: number;
  previewImageMaxDpi: number;
  syncBatchMaxCount: number;
  asyncBatchMaxCount: number;
  trialRetentionHours: number;
  standardRetentionDays: number;
  visualSealDisclaimer: string;
}

export interface DocTemplateFieldSchema {
  name: string;
  label?: string | null;
  renderKind?: DocumentFieldRenderKind | null;
  required?: boolean | null;
  defaultValue?: string | null;
  exampleValue?: string | null;
  childFields?: DocTemplateFieldSchema[] | null;
}

export type DocPaperSize = 'A4' | 'A5' | 'LETTER' | 'THERMAL_80MM';
export type DocPrintOrientation = 'PORTRAIT' | 'LANDSCAPE';

export interface DocPrintPresetDTO {
  paperSize?: DocPaperSize | string | null;
  orientation?: DocPrintOrientation | string | null;
  marginTopMm?: number | null;
  marginRightMm?: number | null;
  marginBottomMm?: number | null;
  marginLeftMm?: number | null;
  defaultCopies?: number | null;
  maxPrintCount?: number | null;
}

export interface DocPrintAuditVO {
  recordId: string;
  printCount: number;
  maxPrintCount?: number | null;
  alreadyPrintedBefore: boolean;
  lastPrintedAt: string;
  lastPrintedBy: string;
}

export interface DocTemplatePageItemVO {
  id: string;
  tenantId: string;
  templateCode: string;
  templateName: string;
  templateType: DocumentTemplateType;
  category?: string | null;
  description?: string | null;
  originalFilename: string;
  fileSize: number;
  fileSha256: string;
  templateRevision: number;
  defaultRetentionPolicy: DocumentRetentionPolicy;
  printPreset?: DocPrintPresetDTO | null;
  platformShared: boolean;
  isShared: boolean;
  canManage: boolean;
  status: number;
  enabled: boolean;
  version: number;
  createBy?: string | null;
  createTime?: string | null;
  updateTime?: string | null;
}

export interface DocTemplateDetailVO extends DocTemplatePageItemVO {
  fieldSchema: DocTemplateFieldSchema[];
}

export interface DocTemplateOptionVO {
  id: string;
  tenantId: string;
  templateCode: string;
  templateName: string;
  templateType: DocumentTemplateType;
  templateRevision: number;
  defaultRetentionPolicy: DocumentRetentionPolicy;
  printPreset?: DocPrintPresetDTO | null;
  isShared: boolean;
  fieldSchema: DocTemplateFieldSchema[];
}

export interface DocSealPageItemVO {
  id: string;
  tenantId: string;
  sealCode: string;
  sealName: string;
  sealScope: DocumentSealScope;
  ownerUserId: string;
  contentType: string;
  fileSize: number;
  imageWidth: number;
  imageHeight: number;
  fileSha256: string;
  defaultWidthPt: number;
  defaultHeightPt: number;
  status: number;
  enabled: boolean;
  remark?: string | null;
  canManage: boolean;
  imageUrl: string;
  visualSealDisclaimer?: string | null;
  version: number;
}

export interface DocSealOptionVO {
  id: string;
  sealCode: string;
  sealName: string;
  sealScope: DocumentSealScope;
  contentType: string;
  imageWidth: number;
  imageHeight: number;
  defaultWidthPt: number;
  defaultHeightPt: number;
  imageUrl: string;
  visualSealDisclaimer?: string | null;
}

export interface DocumentGovernanceSpec {
  sourcePassword?: string | null;
  flattenForms?: boolean;
  redact?: {
    keywords?: string[];
    ignoreCase?: boolean;
    areas?: Array<{ pageNo: number; x: number; y: number; width: number; height: number }>;
    stripMetadata?: boolean;
  } | null;
  seals?: Array<{
    sealId: string;
    positionMode: 'COORDINATE' | 'KEYWORD' | 'CROSS_PAGE';
    pageNo?: number;
    x?: number;
    y?: number;
    widthPt?: number;
    heightPt?: number;
    keyword?: string;
    ignoreCase?: boolean;
    matchMode?: 'FIRST' | 'LAST' | 'ALL';
    offsetX?: number;
    offsetY?: number;
    targetPages?: number[];
  }>;
  watermark?: {
    text?: string | null;
    imageSealId?: string | null;
    layer?: 'OVERLAY' | 'UNDERLAY';
    opacity?: number;
    rotation?: number;
    fontSize?: number;
    colorHex?: string;
    targetPages?: number[];
    skipPages?: number[];
  } | null;
  security?: {
    ownerPassword?: string | null;
    userPassword?: string | null;
    allowPrint?: boolean;
    allowCopy?: boolean;
    allowModify?: boolean;
  } | null;
}

export interface DocOperationResultVO {
  recordId: string;
  recordNo: string;
  operationType: DocumentOperationType;
  filename: string;
  contentType: string;
  fileSize: number;
  sha256: string;
  pageCount: number;
  retentionPolicy: DocumentRetentionPolicy;
  artifactExpireTime?: string | null;
  previewUrl: string;
}

export interface DocBatchRenderResultVO {
  asyncSubmitted: boolean;
  asyncTaskId?: string | null;
  totalCount: number;
  record?: DocOperationResultVO | null;
}

export interface DocGovernUploadInitVO {
  uploadToken: string;
  uploadMode: DocGovernUploadMode;
  partSize: number;
  totalParts: number;
  uploadUrl?: string | null;
  uploadHeaders?: Record<string, string>;
  partUrls?: Array<{ partNumber: number; uploadUrl: string }>;
  expireAt: string;
}

export interface DocGovernUploadPartVO {
  uploadToken: string;
  partNumber: number;
  partSize: number;
}

export interface DocRecordPageItemVO {
  id: string;
  recordNo: string;
  bizType?: string | null;
  bizNo?: string | null;
  operationType: DocumentOperationType;
  templateId?: string | null;
  templateCode?: string | null;
  templateName?: string | null;
  templateRevision?: number | null;
  sourceRecordId?: string | null;
  operatorUserId: string;
  operatorUsername: string;
  sourceFilename?: string | null;
  artifactFilename?: string | null;
  artifactContentType?: string | null;
  artifactFileSize: number;
  artifactSha256?: string | null;
  pageCount: number;
  retentionPolicy: DocumentRetentionPolicy;
  artifactExpireTime?: string | null;
  artifactCleaned: boolean;
  status: 'SUCCESS' | 'FAILED';
  durationMs: number;
  traceId?: string | null;
  createTime: string;
  printPreset?: DocPrintPresetDTO | null;
  printCount?: number;
  lastPrintedAt?: string | null;
  lastPrintedBy?: string | null;
  canPreview: boolean;
  canDownload: boolean;
  canRegovern: boolean;
}

export interface DocRecordDetailVO extends DocRecordPageItemVO {
  paramsSnapshotJson?: string | null;
  previewUrl?: string | null;
}

export interface DocRecordDownloadUrlVO {
  recordId: string;
  filename: string;
  downloadUrl: string;
  expireAt: string;
}

export interface DocTemplateCreateInput {
  fileName: string;
  mimeType: string;
  buffer: Buffer;
  templateCode: string;
  templateName: string;
  templateType?: DocumentTemplateType;
  category?: string;
  description?: string;
  defaultRetentionPolicy?: DocumentRetentionPolicy;
  platformShared?: boolean;
  printPresetJson?: string;
}

export interface DocSealCreateInput {
  fileName: string;
  mimeType: string;
  buffer: Buffer;
  sealCode: string;
  sealName: string;
  sealScope: DocumentSealScope;
  defaultWidthPt?: number;
  defaultHeightPt?: number;
  remark?: string;
}

export interface DocTemplateRenderInput {
  variables?: Record<string, unknown>;
  sealBindings?: Record<string, string>;
  outputFormat?: DocumentOutputFormat;
  governance?: DocumentGovernanceSpec | null;
  trial?: boolean;
  retentionPolicy?: DocumentRetentionPolicy;
  bizType?: string;
  bizNo?: string;
}

export interface DocBatchRenderJsonInput {
  rows: Record<string, unknown>[];
  sealBindings?: Record<string, string>;
  outputFormat?: DocumentOutputFormat;
  governance?: DocumentGovernanceSpec | null;
  retentionPolicy?: DocumentRetentionPolicy;
  async?: boolean;
  bizType?: string;
  bizNo?: string;
}

export interface DocBatchRenderFileInput {
  fileName: string;
  mimeType: string;
  buffer: Buffer;
  outputFormat?: DocumentOutputFormat;
  retentionPolicy?: DocumentRetentionPolicy;
  async?: boolean;
  sealBindings?: Record<string, string>;
  bizType?: string;
  bizNo?: string;
}

const ADMIN_DOC_BASE = '/admin/ext/document';
const HEAVY_TIMEOUT_MS = 60_000;
const FORBIDDEN_DIRECT_HEADERS = new Set([
  'satoken-admin',
  'authorization',
  'x-tenant-id',
  'content-length',
  'host',
  'connection',
]);

function sanitizeDirectHeaders(raw?: Record<string, string>): Record<string, string> {
  const cleaned: Record<string, string> = {};
  if (!raw) {
    return cleaned;
  }
  for (const [k, v] of Object.entries(raw)) {
    const key = k.trim();
    if (!key || FORBIDDEN_DIRECT_HEADERS.has(key.toLowerCase())) {
      continue;
    }
    if (v) {
      cleaned[key] = v;
    }
  }
  return cleaned;
}

/**
 * 文档中心黑盒 REST 客户端。
 */
export class ExtDocumentApiClient {
  private readonly client: SolidApiClient;
  private readonly request: APIRequestContext;
  private readonly apiBaseUrl: string;
  private readonly auth: { token: string; tenantId: string };

  constructor(
    client: SolidApiClient,
    request: APIRequestContext,
    apiBaseUrl: string,
    auth: { token: string; tenantId: string },
  ) {
    this.client = client;
    this.request = request;
    this.apiBaseUrl = apiBaseUrl.replace(/\/+$/, '');
    this.auth = auth;
  }

  private authHeaders(extra?: Record<string, string>): Record<string, string> {
    return {
      'satoken-admin': this.auth.token,
      'X-Tenant-Id': this.auth.tenantId,
      ...(extra ?? {}),
    };
  }

  private buildTemplateMultipart(input: DocTemplateCreateInput): Record<string, string | { name: string; mimeType: string; buffer: Buffer }> {
    const multipart: Record<string, string | { name: string; mimeType: string; buffer: Buffer }> = {
      file: { name: input.fileName, mimeType: input.mimeType, buffer: input.buffer },
      templateCode: input.templateCode,
      templateName: input.templateName,
    };
    if (input.templateType) {
      multipart.templateType = input.templateType;
    }
    if (input.category) {
      multipart.category = input.category;
    }
    if (input.description) {
      multipart.description = input.description;
    }
    if (input.defaultRetentionPolicy) {
      multipart.defaultRetentionPolicy = input.defaultRetentionPolicy;
    }
    if (input.platformShared !== undefined) {
      multipart.platformShared = String(input.platformShared);
    }
    if (input.printPresetJson !== undefined) {
      multipart.printPresetJson = input.printPresetJson;
    }
    return multipart;
  }

  private buildSealMultipart(input: DocSealCreateInput): Record<string, string | { name: string; mimeType: string; buffer: Buffer }> {
    const multipart: Record<string, string | { name: string; mimeType: string; buffer: Buffer }> = {
      file: { name: input.fileName, mimeType: input.mimeType, buffer: input.buffer },
      sealCode: input.sealCode,
      sealName: input.sealName,
      sealScope: input.sealScope,
    };
    if (input.defaultWidthPt !== undefined) {
      multipart.defaultWidthPt = String(input.defaultWidthPt);
    }
    if (input.defaultHeightPt !== undefined) {
      multipart.defaultHeightPt = String(input.defaultHeightPt);
    }
    if (input.remark) {
      multipart.remark = input.remark;
    }
    return multipart;
  }

  // ==================== 运行时能力探测 (/capabilities) ====================

  async getCapabilities(): Promise<DocCapabilitiesVO> {
    return this.client.call<DocCapabilitiesVO>('GET', `${ADMIN_DOC_BASE}/capabilities`);
  }

  // ==================== 文档模板 (/templates) ====================

  async pageTemplates(params: Record<string, string | number | boolean | undefined> = {}): Promise<PageResult<DocTemplatePageItemVO>> {
    return this.client.call<PageResult<DocTemplatePageItemVO>>('GET', `${ADMIN_DOC_BASE}/templates/page`, {
      params: { current: 1, size: 20, ...params },
    });
  }

  async listTemplateOptions(templateType?: DocumentTemplateType): Promise<DocTemplateOptionVO[]> {
    return this.client.call<DocTemplateOptionVO[]>('GET', `${ADMIN_DOC_BASE}/templates/options`, {
      params: templateType ? { templateType } : undefined,
    });
  }

  async getTemplateDetail(id: string): Promise<DocTemplateDetailVO> {
    return this.client.call<DocTemplateDetailVO>('GET', `${ADMIN_DOC_BASE}/templates/${encodeURIComponent(id)}`);
  }

  async createTemplate(input: DocTemplateCreateInput): Promise<DocTemplateDetailVO> {
    return this.client.call<DocTemplateDetailVO>('POST', `${ADMIN_DOC_BASE}/templates`, {
      multipart: this.buildTemplateMultipart(input),
    });
  }

  async createTemplateExpectError(
    input: DocTemplateCreateInput,
    expectedCodes: number[],
  ): Promise<ResultEnvelope<unknown>> {
    return this.client.callExpectBizError('POST', `${ADMIN_DOC_BASE}/templates`, expectedCodes, {
      multipart: this.buildTemplateMultipart(input),
    });
  }

  async updateTemplate(
    id: string,
    payload: {
      templateName: string;
      category?: string | null;
      description?: string | null;
      defaultRetentionPolicy?: DocumentRetentionPolicy;
      platformShared?: boolean;
      printPreset?: DocPrintPresetDTO | null;
      fieldSchema?: DocTemplateFieldSchema[];
      version?: number;
    },
  ): Promise<DocTemplateDetailVO> {
    return this.client.call<DocTemplateDetailVO>('PUT', `${ADMIN_DOC_BASE}/templates/${encodeURIComponent(id)}`, {
      data: payload,
    });
  }

  async updateTemplateExpectError(
    id: string,
    payload: Record<string, unknown>,
    expectedCodes: number[],
  ): Promise<ResultEnvelope<unknown>> {
    return this.client.callExpectBizError(
      'PUT',
      `${ADMIN_DOC_BASE}/templates/${encodeURIComponent(id)}`,
      expectedCodes,
      { data: payload },
    );
  }

  async overwriteTemplateFile(
    id: string,
    file: { fileName: string; mimeType: string; buffer: Buffer },
  ): Promise<DocTemplateDetailVO> {
    return this.client.call<DocTemplateDetailVO>(
      'POST',
      `${ADMIN_DOC_BASE}/templates/${encodeURIComponent(id)}/file`,
      { multipart: { file: { name: file.fileName, mimeType: file.mimeType, buffer: file.buffer } } },
    );
  }

  async cloneTemplate(
    id: string,
    payload: { templateCode?: string; templateName?: string; category?: string } = {},
  ): Promise<DocTemplateDetailVO> {
    return this.client.call<DocTemplateDetailVO>(
      'POST',
      `${ADMIN_DOC_BASE}/templates/${encodeURIComponent(id)}/clone`,
      { data: payload },
    );
  }

  async updateTemplateStatus(id: string, status: 0 | 1): Promise<DocTemplateDetailVO> {
    return this.client.call<DocTemplateDetailVO>(
      'PUT',
      `${ADMIN_DOC_BASE}/templates/${encodeURIComponent(id)}/status`,
      { data: { status } },
    );
  }

  async deleteTemplates(ids: readonly string[]): Promise<void> {
    await this.client.call<void>(
      'DELETE',
      `${ADMIN_DOC_BASE}/templates/${ids.map((id) => encodeURIComponent(id)).join(',')}`,
    );
  }

  async deleteTemplatesExpectError(
    ids: readonly string[],
    expectedCodes: number[],
  ): Promise<ResultEnvelope<unknown>> {
    return this.client.callExpectBizError(
      'DELETE',
      `${ADMIN_DOC_BASE}/templates/${ids.map((id) => encodeURIComponent(id)).join(',')}`,
      expectedCodes,
    );
  }

  async renderTemplate(id: string, payload: DocTemplateRenderInput): Promise<DocOperationResultVO> {
    const resp = await this.request.fetch(
      `${this.apiBaseUrl}${ADMIN_DOC_BASE}/templates/${encodeURIComponent(id)}/render`,
      {
        method: 'POST',
        headers: this.authHeaders({ 'Content-Type': 'application/json' }),
        data: payload,
        timeout: HEAVY_TIMEOUT_MS,
      },
    );
    expect(resp.status(), 'renderTemplate HTTP 状态应为 200').toBe(200);
    const envelope = (await resp.json()) as ResultEnvelope<DocOperationResultVO>;
    expect(envelope.code, `renderTemplate 失败: ${envelope.msg}`).toBe(200);
    return envelope.data;
  }

  async renderTemplateExpectError(
    id: string,
    payload: DocTemplateRenderInput,
    expectedCodes: number[],
  ): Promise<ResultEnvelope<unknown>> {
    const resp = await this.request.fetch(
      `${this.apiBaseUrl}${ADMIN_DOC_BASE}/templates/${encodeURIComponent(id)}/render`,
      {
        method: 'POST',
        headers: this.authHeaders({ 'Content-Type': 'application/json' }),
        data: payload,
        timeout: HEAVY_TIMEOUT_MS,
      },
    );
    const envelope = (await resp.json()) as ResultEnvelope<unknown>;
    expect(
      expectedCodes.includes(envelope.code),
      `renderTemplateExpectError 预期码 ${expectedCodes.join('/')}, 实际 code=${envelope.code}, msg=${envelope.msg}`,
    ).toBe(true);
    return envelope;
  }

  async batchRenderJson(id: string, payload: DocBatchRenderJsonInput): Promise<DocBatchRenderResultVO> {
    const resp = await this.request.fetch(
      `${this.apiBaseUrl}${ADMIN_DOC_BASE}/templates/${encodeURIComponent(id)}/batch-render`,
      {
        method: 'POST',
        headers: this.authHeaders({ 'Content-Type': 'application/json' }),
        data: payload,
        timeout: HEAVY_TIMEOUT_MS,
      },
    );
    expect(resp.status(), 'batchRenderJson HTTP 状态应为 200').toBe(200);
    const envelope = (await resp.json()) as ResultEnvelope<DocBatchRenderResultVO>;
    expect(envelope.code, `batchRenderJson 失败: ${envelope.msg}`).toBe(200);
    return envelope.data;
  }

  async batchRenderJsonExpectError(
    id: string,
    payload: DocBatchRenderJsonInput,
    expectedCodes: number[],
  ): Promise<ResultEnvelope<unknown>> {
    const resp = await this.request.fetch(
      `${this.apiBaseUrl}${ADMIN_DOC_BASE}/templates/${encodeURIComponent(id)}/batch-render`,
      {
        method: 'POST',
        headers: this.authHeaders({ 'Content-Type': 'application/json' }),
        data: payload,
        timeout: HEAVY_TIMEOUT_MS,
      },
    );
    const envelope = (await resp.json()) as ResultEnvelope<unknown>;
    expect(
      expectedCodes.includes(envelope.code),
      `batchRenderJsonExpectError 预期码 ${expectedCodes.join('/')}, 实际 code=${envelope.code}, msg=${envelope.msg}`,
    ).toBe(true);
    return envelope;
  }

  async batchRenderFile(id: string, input: DocBatchRenderFileInput): Promise<DocBatchRenderResultVO> {
    const multipart: Record<string, string | { name: string; mimeType: string; buffer: Buffer }> = {
      file: { name: input.fileName, mimeType: input.mimeType, buffer: input.buffer },
    };
    if (input.outputFormat) {
      multipart.outputFormat = input.outputFormat;
    }
    if (input.retentionPolicy) {
      multipart.retentionPolicy = input.retentionPolicy;
    }
    if (input.async !== undefined) {
      multipart.async = String(input.async);
    }
    if (input.sealBindings) {
      multipart.sealBindingsJson = JSON.stringify(input.sealBindings);
    }
    if (input.bizType) {
      multipart.bizType = input.bizType;
    }
    if (input.bizNo) {
      multipart.bizNo = input.bizNo;
    }
    const resp = await this.request.fetch(
      `${this.apiBaseUrl}${ADMIN_DOC_BASE}/templates/${encodeURIComponent(id)}/batch-render-file`,
      {
        method: 'POST',
        headers: this.authHeaders(),
        multipart,
        timeout: HEAVY_TIMEOUT_MS,
      },
    );
    expect(resp.status(), 'batchRenderFile HTTP 状态应为 200').toBe(200);
    const envelope = (await resp.json()) as ResultEnvelope<DocBatchRenderResultVO>;
    expect(envelope.code, `batchRenderFile 失败: ${envelope.msg}`).toBe(200);
    return envelope.data;
  }

  // ==================== 双域视觉印章 (/seals) ====================

  async pageSeals(params: Record<string, string | number | boolean | undefined> = {}): Promise<PageResult<DocSealPageItemVO>> {
    return this.client.call<PageResult<DocSealPageItemVO>>('GET', `${ADMIN_DOC_BASE}/seals/page`, {
      params: { current: 1, size: 20, ...params },
    });
  }

  async listAvailableSeals(): Promise<DocSealOptionVO[]> {
    return this.client.call<DocSealOptionVO[]>('GET', `${ADMIN_DOC_BASE}/seals/available`);
  }

  async fetchSealImageRaw(id: string): Promise<APIResponse> {
    return this.request.fetch(`${this.apiBaseUrl}${ADMIN_DOC_BASE}/seals/${encodeURIComponent(id)}/image`, {
      method: 'GET',
      headers: this.authHeaders(),
      timeout: 30_000,
    });
  }

  async createSeal(input: DocSealCreateInput): Promise<DocSealPageItemVO> {
    return this.client.call<DocSealPageItemVO>('POST', `${ADMIN_DOC_BASE}/seals`, {
      multipart: this.buildSealMultipart(input),
    });
  }

  async createSealExpectError(
    input: DocSealCreateInput,
    expectedCodes: number[],
  ): Promise<ResultEnvelope<unknown>> {
    return this.client.callExpectBizError('POST', `${ADMIN_DOC_BASE}/seals`, expectedCodes, {
      multipart: this.buildSealMultipart(input),
    });
  }

  async updateSeal(
    id: string,
    payload: { sealName: string; defaultWidthPt?: number; defaultHeightPt?: number; remark?: string | null; version?: number },
  ): Promise<DocSealPageItemVO> {
    return this.client.call<DocSealPageItemVO>('PUT', `${ADMIN_DOC_BASE}/seals/${encodeURIComponent(id)}`, {
      data: payload,
    });
  }

  async updateSealStatus(id: string, status: 0 | 1): Promise<DocSealPageItemVO> {
    return this.client.call<DocSealPageItemVO>('PUT', `${ADMIN_DOC_BASE}/seals/${encodeURIComponent(id)}/status`, {
      data: { status },
    });
  }

  async deleteSeals(ids: readonly string[]): Promise<void> {
    await this.client.call<void>(
      'DELETE',
      `${ADMIN_DOC_BASE}/seals/${ids.map((id) => encodeURIComponent(id)).join(',')}`,
    );
  }

  // ==================== 大 PDF 三模上传与 6 步安全治理 (/govern) ====================

  async initGovernUpload(payload: {
    filename: string;
    fileSize: number;
    contentType?: string;
  }): Promise<DocGovernUploadInitVO> {
    return this.client.call<DocGovernUploadInitVO>('POST', `${ADMIN_DOC_BASE}/govern/upload-init`, {
      data: { contentType: 'application/pdf', ...payload },
    });
  }

  async uploadGovernProxyPart(uploadToken: string, partNumber: number, data: Buffer): Promise<DocGovernUploadPartVO> {
    const resp = await this.request.fetch(
      `${this.apiBaseUrl}${ADMIN_DOC_BASE}/govern/upload-parts/${encodeURIComponent(uploadToken)}/${partNumber}`,
      {
        method: 'PUT',
        headers: this.authHeaders({ 'Content-Type': 'application/octet-stream' }),
        data,
        timeout: HEAVY_TIMEOUT_MS,
      },
    );
    expect(resp.status(), 'uploadGovernProxyPart HTTP 状态应为 200').toBe(200);
    const envelope = (await resp.json()) as ResultEnvelope<DocGovernUploadPartVO>;
    expect(envelope.code, `uploadGovernProxyPart 失败: ${envelope.msg}`).toBe(200);
    return envelope.data;
  }

  /**
   * 按服务端裁决模式（`PRESIGNED_SINGLE` / `PRESIGNED_MULTIPART` / `SERVER_PROXY`）完成大 PDF 上传。
   * 预签名直传严格剥离管理端认证头与租户头。
   */
  async uploadGovernDirect(filename: string, pdfBytes: Buffer): Promise<DocGovernUploadInitVO> {
    const init = await this.initGovernUpload({
      filename,
      fileSize: pdfBytes.length,
      contentType: 'application/pdf',
    });
    if (init.uploadMode === 'SERVER_PROXY') {
      const partSize = Math.max(1, init.partSize);
      const totalParts = Math.max(1, init.totalParts);
      for (let partNo = 1; partNo <= totalParts; partNo += 1) {
        const start = (partNo - 1) * partSize;
        const slice = pdfBytes.subarray(start, Math.min(pdfBytes.length, start + partSize));
        await this.uploadGovernProxyPart(init.uploadToken, partNo, slice);
      }
      return init;
    }

    if (init.uploadMode === 'PRESIGNED_SINGLE' && init.uploadUrl) {
      const resp = await this.request.fetch(init.uploadUrl, {
        method: 'PUT',
        headers: sanitizeDirectHeaders(init.uploadHeaders),
        data: pdfBytes,
        timeout: HEAVY_TIMEOUT_MS,
      });
      expect(resp.ok(), `PRESIGNED_SINGLE 直传失败: HTTP ${resp.status()}`).toBe(true);
      return init;
    }

    if (init.uploadMode === 'PRESIGNED_MULTIPART' && Array.isArray(init.partUrls)) {
      const partSize = Math.max(1, init.partSize);
      for (const item of init.partUrls) {
        const start = (item.partNumber - 1) * partSize;
        const slice = pdfBytes.subarray(start, Math.min(pdfBytes.length, start + partSize));
        const resp = await this.request.fetch(item.uploadUrl, {
          method: 'PUT',
          headers: sanitizeDirectHeaders(init.uploadHeaders),
          data: slice,
          timeout: HEAVY_TIMEOUT_MS,
        });
        expect(resp.ok(), `PRESIGNED_MULTIPART 分片 ${item.partNumber} 上传失败: HTTP ${resp.status()}`).toBe(true);
      }
      return init;
    }

    throw new Error(`未知或缺失地址的 PDF 上传会话模式: ${init.uploadMode}`);
  }

  async fetchUploadSessionPageImageRaw(
    uploadToken: string,
    pageNo: number,
    options: { dpi?: number; sourcePassword?: string } = {},
  ): Promise<APIResponse> {
    const extra: Record<string, string> = {};
    if (options.sourcePassword) {
      extra['X-Pdf-Password'] = options.sourcePassword;
    }
    return this.request.fetch(
      `${this.apiBaseUrl}${ADMIN_DOC_BASE}/govern/upload-sessions/${encodeURIComponent(uploadToken)}/pages/${pageNo}/image`,
      {
        method: 'GET',
        headers: this.authHeaders(extra),
        params: options.dpi !== undefined ? { dpi: options.dpi } : undefined,
        timeout: HEAVY_TIMEOUT_MS,
      },
    );
  }

  async executeGovernance(payload: {
    uploadToken?: string;
    sourceRecordId?: string;
    governance: DocumentGovernanceSpec;
    retentionPolicy?: DocumentRetentionPolicy;
    bizType?: string;
    bizNo?: string;
  }): Promise<DocOperationResultVO> {
    const resp = await this.request.fetch(`${this.apiBaseUrl}${ADMIN_DOC_BASE}/govern/execute`, {
      method: 'POST',
      headers: this.authHeaders({ 'Content-Type': 'application/json' }),
      data: payload,
      timeout: HEAVY_TIMEOUT_MS,
    });
    expect(resp.status(), 'executeGovernance HTTP 状态应为 200').toBe(200);
    const envelope = (await resp.json()) as ResultEnvelope<DocOperationResultVO>;
    expect(envelope.code, `executeGovernance 失败: ${envelope.msg}`).toBe(200);
    return envelope.data;
  }

  async executeGovernanceExpectError(
    payload: {
      uploadToken?: string;
      sourceRecordId?: string;
      governance?: DocumentGovernanceSpec;
      retentionPolicy?: DocumentRetentionPolicy;
    },
    expectedCodes: number[],
  ): Promise<ResultEnvelope<unknown>> {
    const resp = await this.request.fetch(`${this.apiBaseUrl}${ADMIN_DOC_BASE}/govern/execute`, {
      method: 'POST',
      headers: this.authHeaders({ 'Content-Type': 'application/json' }),
      data: payload,
      timeout: HEAVY_TIMEOUT_MS,
    });
    const envelope = (await resp.json()) as ResultEnvelope<unknown>;
    expect(
      expectedCodes.includes(envelope.code),
      `executeGovernanceExpectError 预期码 ${expectedCodes.join('/')}, 实际 code=${envelope.code}, msg=${envelope.msg}`,
    ).toBe(true);
    return envelope;
  }

  async decryptPdf(payload: {
    uploadToken?: string;
    sourceRecordId?: string;
    sourcePassword: string;
    retentionPolicy?: DocumentRetentionPolicy;
    bizType?: string;
    bizNo?: string;
  }): Promise<DocOperationResultVO> {
    const resp = await this.request.fetch(`${this.apiBaseUrl}${ADMIN_DOC_BASE}/govern/decrypt`, {
      method: 'POST',
      headers: this.authHeaders({ 'Content-Type': 'application/json' }),
      data: payload,
      timeout: HEAVY_TIMEOUT_MS,
    });
    expect(resp.status(), 'decryptPdf HTTP 状态应为 200').toBe(200);
    const envelope = (await resp.json()) as ResultEnvelope<DocOperationResultVO>;
    expect(envelope.code, `decryptPdf 失败: ${envelope.msg}`).toBe(200);
    return envelope.data;
  }

  async decryptPdfExpectError(
    payload: {
      uploadToken?: string;
      sourceRecordId?: string;
      sourcePassword: string;
      retentionPolicy?: DocumentRetentionPolicy;
    },
    expectedCodes: number[],
  ): Promise<ResultEnvelope<unknown>> {
    const resp = await this.request.fetch(`${this.apiBaseUrl}${ADMIN_DOC_BASE}/govern/decrypt`, {
      method: 'POST',
      headers: this.authHeaders({ 'Content-Type': 'application/json' }),
      data: payload,
      timeout: HEAVY_TIMEOUT_MS,
    });
    const envelope = (await resp.json()) as ResultEnvelope<unknown>;
    expect(
      expectedCodes.includes(envelope.code),
      `decryptPdfExpectError 预期码 ${expectedCodes.join('/')}, 实际 code=${envelope.code}, msg=${envelope.msg}`,
    ).toBe(true);
    return envelope;
  }

  // ==================== 归档台账、零凭据预览与短链 (/records) ====================

  async pageRecords(params: Record<string, string | number | boolean | undefined> = {}): Promise<PageResult<DocRecordPageItemVO>> {
    return this.client.call<PageResult<DocRecordPageItemVO>>('GET', `${ADMIN_DOC_BASE}/records/page`, {
      params: { current: 1, size: 20, ...params },
    });
  }

  async getRecordDetail(id: string): Promise<DocRecordDetailVO> {
    return this.client.call<DocRecordDetailVO>('GET', `${ADMIN_DOC_BASE}/records/${encodeURIComponent(id)}`);
  }

  async getRecordDetailExpectError(id: string, expectedCodes: number[]): Promise<ResultEnvelope<unknown>> {
    return this.client.callExpectBizError(
      'GET',
      `${ADMIN_DOC_BASE}/records/${encodeURIComponent(id)}`,
      expectedCodes,
    );
  }

  async fetchRecordPreviewRaw(id: string, options: { download?: boolean } = {}): Promise<APIResponse> {
    return this.request.fetch(
      `${this.apiBaseUrl}${ADMIN_DOC_BASE}/records/${encodeURIComponent(id)}/preview`,
      {
        method: 'GET',
        headers: this.authHeaders(),
        params: options.download !== undefined ? { download: options.download } : undefined,
        timeout: HEAVY_TIMEOUT_MS,
      },
    );
  }

  async fetchRecordPageImageRaw(
    id: string,
    pageNo: number,
    options: { dpi?: number; sourcePassword?: string } = {},
  ): Promise<APIResponse> {
    const extra: Record<string, string> = {};
    if (options.sourcePassword) {
      extra['X-Pdf-Password'] = options.sourcePassword;
    }
    return this.request.fetch(
      `${this.apiBaseUrl}${ADMIN_DOC_BASE}/records/${encodeURIComponent(id)}/pages/${pageNo}/image`,
      {
        method: 'GET',
        headers: this.authHeaders(extra),
        params: options.dpi !== undefined ? { dpi: options.dpi } : undefined,
        timeout: HEAVY_TIMEOUT_MS,
      },
    );
  }

  async issueRecordDownloadUrl(id: string): Promise<DocRecordDownloadUrlVO> {
    return this.client.call<DocRecordDownloadUrlVO>(
      'GET',
      `${ADMIN_DOC_BASE}/records/${encodeURIComponent(id)}/download-url`,
    );
  }

  async issueRecordDownloadUrlExpectError(
    id: string,
    expectedCodes: number[],
  ): Promise<ResultEnvelope<unknown>> {
    return this.client.callExpectBizError(
      'GET',
      `${ADMIN_DOC_BASE}/records/${encodeURIComponent(id)}/download-url`,
      expectedCodes,
    );
  }

  /**
   * 上报文档本机打印审计回执并校验原子打印次数硬上限（`POST /admin/ext/document/records/{id}/print-audit`）。
   */
  async printAudit(
    id: string,
    payload: { copies?: number; printerName?: string } = {},
  ): Promise<DocPrintAuditVO> {
    return this.client.call<DocPrintAuditVO>(
      'POST',
      `${ADMIN_DOC_BASE}/records/${encodeURIComponent(id)}/print-audit`,
      { data: payload },
    );
  }

  /**
   * 上报打印审计回执并断言命中预期业务错误码（如 `124024` 原子超限 / `124025` 非法参数 / `124020` 越权）。
   */
  async printAuditExpectError(
    id: string,
    payload: { copies?: number; printerName?: string },
    expectedCodes: number[],
  ): Promise<ResultEnvelope<unknown>> {
    return this.client.callExpectBizError(
      'POST',
      `${ADMIN_DOC_BASE}/records/${encodeURIComponent(id)}/print-audit`,
      expectedCodes,
      { data: payload },
    );
  }
}
