import { expect, type APIRequestContext, type APIResponse } from '@playwright/test';
import type { PageResult, ResultEnvelope, SolidApiClient } from './api-client';
import type { I18nCategoryType } from '../core/ext-i18n-rules';

/**
 * `ext-i18n` 企业动态多语言治理强类型黑盒 REST 客户端（对齐后端 5 控制器 22 端点）：
 * 支持携带 `X-Locale` / `Accept-Language` / `If-None-Match` 读取公开端点响应头与 HTTP `304`，
 * 以及语种治理、词条双视角分页/行内补译/还原基线、JSON/Excel 原子导入导出、错误批注下载与 L2 预热刷新。
 *
 * @author Ateng
 * @since 2026-12-17
 */

export type I18nMessageSource = 'PLATFORM' | 'OVERRIDE' | 'TENANT_ONLY';
export type I18nImportConflictStrategy = 'OVERWRITE' | 'SKIP';
export type I18nJsonExportFormat = 'FLAT' | 'NESTED';
export type I18nExportScope = 'EFFECTIVE' | 'OVERRIDE_ONLY';
export type I18nExcelExportMode = 'ALL' | 'MISSING_TEMPLATE';

export interface I18nLanguageVO {
  id: string;
  localeCode: string;
  displayName: string;
  englishName?: string | null;
  isDefault: boolean;
  sort: number;
  status: number;
  remark?: string | null;
  createTime?: string | null;
  updateTime?: string | null;
}

export interface I18nPublicLanguagesVO {
  defaultLocale: string;
  resolvedLocale: string;
  languages: I18nLanguageVO[];
}

export interface I18nBundleVO {
  locale: string;
  defaultLocale: string;
  tenantId: string | number;
  etag: string;
  messages: Record<string, string>;
}

export interface I18nMessageMergedVO {
  id?: string | null;
  tenantId: string;
  platformMessageId?: string | null;
  overrideMessageId?: string | null;
  localeCode: string;
  baseLocale: string;
  category: I18nCategoryType;
  messageKey: string;
  source: I18nMessageSource;
  baselineValue?: string | null;
  platformValue?: string | null;
  overrideValue?: string | null;
  effectiveValue?: string | null;
  missing: boolean;
  status?: number | null;
  remark?: string | null;
  canEdit: boolean;
  canRestoreBaseline: boolean;
  updateTime?: string | null;
}

export interface I18nMessageDetailVO {
  id: string;
  tenantId: string;
  localeCode: string;
  category: I18nCategoryType;
  messageKey: string;
  messageValue: string;
  status: number;
  remark?: string | null;
  createBy?: string | null;
  createTime?: string | null;
  updateBy?: string | null;
  updateTime?: string | null;
}

export interface I18nMissingSummaryVO {
  targetLocale: string;
  baseLocale: string;
  totalMissing: number;
  byCategory: Record<string, number>;
}

export interface I18nImportErrorVO {
  rowNum?: number | null;
  keyPath?: string | null;
  columnName?: string | null;
  errorCode?: number | null;
  errorMessage: string;
  rawValue?: string | null;
}

export interface I18nImportResultVO {
  totalCount: number;
  successCount: number;
  createdCount: number;
  updatedCount: number;
  skippedCount: number;
  failCount: number;
  errors: I18nImportErrorVO[];
  feedbackToken?: string | null;
}

export interface I18nCacheRefreshVO {
  localeCode?: string | null;
  refreshedLanguages: number;
  refreshedTenants: number;
  refreshedBuckets: number;
  l2Writable: boolean;
  refreshedAt?: string | null;
}

const PUBLIC_I18N_BASE = '/public/ext/i18n';
const ADMIN_I18N_BASE = '/admin/ext/i18n';
const HTTP_TIMEOUT_MS = 30_000;

export class ExtI18nApiClient {
  private readonly cleanBaseUrl: string;
  private readonly token: string;
  private readonly tenantId: string;

  /**
   * 构造 `ext-i18n` 黑盒 REST 客户端。
   *
   * @param client  绑定目标会话与工作租户的基础 {@link SolidApiClient}
   * @param request Playwright 原始 {@link APIRequestContext}（用于读写响应头、304 与二进制导出/反馈下载）
   * @param baseUrl 后端网关或单体基址
   * @param auth    可选令牌与工作租户上下文（匿名探针可不传 `token`）
   */
  constructor(
    private readonly client: SolidApiClient,
    private readonly request: APIRequestContext,
    baseUrl: string,
    auth: { token?: string; tenantId?: string } = {},
  ) {
    this.cleanBaseUrl = baseUrl.replace(/\/+$/, '');
    this.token = auth.token?.trim() ?? '';
    this.tenantId = auth.tenantId?.trim() ?? '0';
  }

  private buildRequestHeaders(extra?: Record<string, string>): Record<string, string> {
    const headers: Record<string, string> = {
      'X-Tenant-Id': this.tenantId,
      ...(extra ?? {}),
    };
    if (this.token) {
      headers['satoken-admin'] = this.token;
    }
    return headers;
  }

  private buildPublicUrl(pathSuffix: string, lang?: string): string {
    const url = new URL(`${this.cleanBaseUrl}${PUBLIC_I18N_BASE}${pathSuffix}`);
    if (lang) {
      url.searchParams.set('lang', lang);
    }
    return url.toString();
  }

  // ==================== 公开 2 端点 (/public/ext/i18n) ====================

  /**
   * 原始调用 `GET /public/ext/i18n/languages` 以便同时断言响应头与信封数据。
   */
  async getPublicLanguagesRaw(options: {
    lang?: string;
    xLocale?: string;
    acceptLanguage?: string;
    headers?: Record<string, string>;
  } = {}): Promise<APIResponse> {
    const extra: Record<string, string> = { ...(options.headers ?? {}) };
    if (options.xLocale) extra['X-Locale'] = options.xLocale;
    if (options.acceptLanguage) extra['Accept-Language'] = options.acceptLanguage;
    return this.request.fetch(this.buildPublicUrl('/languages', options.lang), {
      method: 'GET',
      headers: this.buildRequestHeaders(extra),
      timeout: HTTP_TIMEOUT_MS,
    });
  }

  /**
   * 查询启用语种与协商结果，返回 HTTP 响应头与解包载体。
   */
  async getPublicLanguages(options: {
    lang?: string;
    xLocale?: string;
    acceptLanguage?: string;
    headers?: Record<string, string>;
  } = {}): Promise<{ headers: Record<string, string>; data: I18nPublicLanguagesVO }> {
    const resp = await this.getPublicLanguagesRaw(options);
    expect(resp.status(), 'GET /public/ext/i18n/languages 应返回 200').toBe(200);
    const envelope = (await resp.json()) as ResultEnvelope<I18nPublicLanguagesVO>;
    expect(envelope.code, `getPublicLanguages 失败: ${envelope.msg}`).toBe(200);
    return { headers: resp.headers(), data: envelope.data };
  }

  /**
   * 原始调用 `GET /public/ext/i18n/bundle`，保留 `If-None-Match` 与 HTTP `304` 响应检查能力。
   */
  async getPublicBundleRaw(options: {
    lang?: string;
    xLocale?: string;
    acceptLanguage?: string;
    ifNoneMatch?: string;
    headers?: Record<string, string>;
  } = {}): Promise<APIResponse> {
    const extra: Record<string, string> = { ...(options.headers ?? {}) };
    if (options.xLocale) extra['X-Locale'] = options.xLocale;
    if (options.acceptLanguage) extra['Accept-Language'] = options.acceptLanguage;
    if (options.ifNoneMatch) extra['If-None-Match'] = options.ifNoneMatch;
    return this.request.fetch(this.buildPublicUrl('/bundle', options.lang), {
      method: 'GET',
      headers: this.buildRequestHeaders(extra),
      timeout: HTTP_TIMEOUT_MS,
    });
  }

  /**
   * 获取公开 `UI` 语言包（支持 `304 Not Modified` 返回 `data: null`）。
   */
  async getPublicBundle(options: {
    lang?: string;
    xLocale?: string;
    acceptLanguage?: string;
    ifNoneMatch?: string;
    headers?: Record<string, string>;
  } = {}): Promise<{ status: number; headers: Record<string, string>; data: I18nBundleVO | null }> {
    const resp = await this.getPublicBundleRaw(options);
    const status = resp.status();
    if (status === 304) {
      const bodyBytes = await resp.body();
      expect(bodyBytes.length, 'HTTP 304 响应体必须为空').toBe(0);
      return { status, headers: resp.headers(), data: null };
    }
    expect(status, `GET /public/ext/i18n/bundle 预期 HTTP 200，实际 ${status}`).toBe(200);
    const envelope = (await resp.json()) as ResultEnvelope<I18nBundleVO>;
    expect(envelope.code, `getPublicBundle 失败: ${envelope.msg}`).toBe(200);
    return { status, headers: resp.headers(), data: envelope.data };
  }

  // ==================== 语种治理 7 端点 (/admin/ext/i18n/languages) ====================

  async listLanguages(): Promise<I18nLanguageVO[]> {
    const list = await this.client.call<I18nLanguageVO[]>('GET', `${ADMIN_I18N_BASE}/languages`);
    return list ?? [];
  }

  async getLanguageDetail(id: string): Promise<I18nLanguageVO> {
    return this.client.call<I18nLanguageVO>(
      'GET',
      `${ADMIN_I18N_BASE}/languages/${encodeURIComponent(id.trim())}`,
    );
  }

  async getLanguageDetailExpectError(
    id: string,
    expectedCodes: number[],
    headers?: Record<string, string>,
  ): Promise<ResultEnvelope<unknown>> {
    return this.client.callExpectBizError(
      'GET',
      `${ADMIN_I18N_BASE}/languages/${encodeURIComponent(id.trim())}`,
      expectedCodes,
      { headers },
    );
  }

  async createLanguage(payload: {
    localeCode: string;
    displayName: string;
    englishName?: string | null;
    isDefault?: boolean;
    sort?: number;
    status?: number;
    remark?: string | null;
  }): Promise<string> {
    const id = await this.client.call<string | number>('POST', `${ADMIN_I18N_BASE}/languages`, {
      data: payload,
    });
    return String(id);
  }

  async createLanguageExpectError(
    payload: Record<string, unknown>,
    expectedCodes: number[],
  ): Promise<ResultEnvelope<unknown>> {
    return this.client.callExpectBizError('POST', `${ADMIN_I18N_BASE}/languages`, expectedCodes, {
      data: payload,
    });
  }

  async updateLanguage(
    id: string,
    payload: {
      displayName: string;
      englishName?: string | null;
      sort?: number;
      remark?: string | null;
    },
  ): Promise<void> {
    await this.client.call<void>(
      'PUT',
      `${ADMIN_I18N_BASE}/languages/${encodeURIComponent(id.trim())}`,
      { data: payload },
    );
  }

  async updateLanguageStatus(id: string, status: 0 | 1): Promise<void> {
    await this.client.call<void>(
      'PUT',
      `${ADMIN_I18N_BASE}/languages/${encodeURIComponent(id.trim())}/status`,
      { data: { status } },
    );
  }

  async updateLanguageStatusExpectError(
    id: string,
    status: 0 | 1,
    expectedCodes: number[],
  ): Promise<ResultEnvelope<unknown>> {
    return this.client.callExpectBizError(
      'PUT',
      `${ADMIN_I18N_BASE}/languages/${encodeURIComponent(id.trim())}/status`,
      expectedCodes,
      { data: { status } },
    );
  }

  async setDefaultLanguage(id: string): Promise<void> {
    await this.client.call<void>(
      'PUT',
      `${ADMIN_I18N_BASE}/languages/${encodeURIComponent(id.trim())}/default`,
    );
  }

  async setDefaultLanguageExpectError(
    id: string,
    expectedCodes: number[],
  ): Promise<ResultEnvelope<unknown>> {
    return this.client.callExpectBizError(
      'PUT',
      `${ADMIN_I18N_BASE}/languages/${encodeURIComponent(id.trim())}/default`,
      expectedCodes,
    );
  }

  async deleteLanguage(id: string): Promise<void> {
    await this.client.call<void>(
      'DELETE',
      `${ADMIN_I18N_BASE}/languages/${encodeURIComponent(id.trim())}`,
    );
  }

  async deleteLanguageExpectError(
    id: string,
    expectedCodes: number[],
  ): Promise<ResultEnvelope<unknown>> {
    return this.client.callExpectBizError(
      'DELETE',
      `${ADMIN_I18N_BASE}/languages/${encodeURIComponent(id.trim())}`,
      expectedCodes,
    );
  }

  // ==================== 词条治理 7 端点 (/admin/ext/i18n/messages) ====================

  async pageMessages(
    params: Record<string, string | number | boolean | undefined> = {},
  ): Promise<PageResult<I18nMessageMergedVO>> {
    return this.client.call<PageResult<I18nMessageMergedVO>>('GET', `${ADMIN_I18N_BASE}/messages/page`, {
      params: { current: 1, size: 20, ...params },
    });
  }

  async getMissingSummary(params?: {
    targetLocale?: string;
    baseLocale?: string;
  }): Promise<I18nMissingSummaryVO> {
    return this.client.call<I18nMissingSummaryVO>('GET', `${ADMIN_I18N_BASE}/messages/missing-summary`, {
      params,
    });
  }

  async getMessageDetail(id: string): Promise<I18nMessageDetailVO> {
    return this.client.call<I18nMessageDetailVO>(
      'GET',
      `${ADMIN_I18N_BASE}/messages/${encodeURIComponent(id.trim())}`,
    );
  }

  async createMessage(payload: {
    localeCode: string;
    category: I18nCategoryType;
    messageKey: string;
    messageValue: string;
    status?: number;
    remark?: string | null;
  }): Promise<string> {
    const id = await this.client.call<string | number>('POST', `${ADMIN_I18N_BASE}/messages`, {
      data: payload,
    });
    return String(id);
  }

  async createMessageExpectError(
    payload: Record<string, unknown>,
    expectedCodes: number[],
    headers?: Record<string, string>,
  ): Promise<ResultEnvelope<unknown>> {
    return this.client.callExpectBizError('POST', `${ADMIN_I18N_BASE}/messages`, expectedCodes, {
      data: payload,
      headers,
    });
  }

  async updateMessage(
    id: string,
    payload: {
      messageValue: string;
      status?: number;
      remark?: string | null;
    },
  ): Promise<void> {
    await this.client.call<void>(
      'PUT',
      `${ADMIN_I18N_BASE}/messages/${encodeURIComponent(id.trim())}`,
      { data: payload },
    );
  }

  async updateMessageExpectError(
    id: string,
    payload: Record<string, unknown>,
    expectedCodes: number[],
  ): Promise<ResultEnvelope<unknown>> {
    return this.client.callExpectBizError(
      'PUT',
      `${ADMIN_I18N_BASE}/messages/${encodeURIComponent(id.trim())}`,
      expectedCodes,
      { data: payload },
    );
  }

  async upsertMessage(payload: {
    localeCode: string;
    category: I18nCategoryType;
    messageKey: string;
    messageValue: string;
    status?: number;
    remark?: string | null;
  }): Promise<string> {
    const id = await this.client.call<string | number>('PUT', `${ADMIN_I18N_BASE}/messages/upsert`, {
      data: payload,
    });
    return String(id);
  }

  async deleteMessages(ids: readonly string[]): Promise<void> {
    if (ids.length === 0) {
      return;
    }
    await this.client.call<void>(
      'DELETE',
      `${ADMIN_I18N_BASE}/messages/${ids.map((id) => encodeURIComponent(id.trim())).join(',')}`,
    );
  }

  async deleteMessagesExpectError(
    ids: readonly string[],
    expectedCodes: number[],
  ): Promise<ResultEnvelope<unknown>> {
    return this.client.callExpectBizError(
      'DELETE',
      `${ADMIN_I18N_BASE}/messages/${ids.map((id) => encodeURIComponent(id.trim())).join(',')}`,
      expectedCodes,
    );
  }

  // ==================== 导入导出 5 端点 + 缓存刷新 1 端点 ====================

  async importJsonPayload(payload: {
    localeCode: string;
    category: I18nCategoryType;
    conflictStrategy: I18nImportConflictStrategy;
    payload?: Record<string, unknown>;
    rawJson?: string;
  }): Promise<I18nImportResultVO> {
    return this.client.call<I18nImportResultVO>('POST', `${ADMIN_I18N_BASE}/messages/import/json`, {
      data: payload,
    });
  }

  async importJsonPayloadExpectError(
    payload: Record<string, unknown>,
    expectedCodes: number[],
  ): Promise<ResultEnvelope<unknown>> {
    return this.client.callExpectBizError(
      'POST',
      `${ADMIN_I18N_BASE}/messages/import/json`,
      expectedCodes,
      { data: payload },
    );
  }

  async importJsonFile(
    file: { fileName: string; buffer: Buffer },
    options: {
      localeCode: string;
      category: I18nCategoryType;
      conflictStrategy: I18nImportConflictStrategy;
    },
  ): Promise<I18nImportResultVO> {
    return this.client.call<I18nImportResultVO>('POST', `${ADMIN_I18N_BASE}/messages/import/json`, {
      multipart: {
        file: { name: file.fileName, mimeType: 'application/json', buffer: file.buffer },
        localeCode: options.localeCode,
        category: options.category,
        conflictStrategy: options.conflictStrategy,
      },
    });
  }

  async exportJsonRaw(params: {
    localeCode: string;
    category?: I18nCategoryType;
    format?: I18nJsonExportFormat;
    scope?: I18nExportScope;
  }): Promise<APIResponse> {
    return this.client.fetchRaw('GET', `${ADMIN_I18N_BASE}/messages/export/json`, {
      params,
      timeoutMs: HTTP_TIMEOUT_MS,
    });
  }

  async importExcel(
    file: { fileName: string; buffer: Buffer },
    options: {
      defaultLocale?: string;
      conflictStrategy?: I18nImportConflictStrategy;
    } = {},
  ): Promise<I18nImportResultVO> {
    const multipart: Record<
      string,
      string | { name: string; mimeType: string; buffer: Buffer }
    > = {
      file: {
        name: file.fileName,
        mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        buffer: file.buffer,
      },
    };
    if (options.defaultLocale) {
      multipart.defaultLocale = options.defaultLocale;
    }
    if (options.conflictStrategy) {
      multipart.conflictStrategy = options.conflictStrategy;
    }
    return this.client.call<I18nImportResultVO>('POST', `${ADMIN_I18N_BASE}/messages/import/excel`, {
      multipart,
      timeoutMs: HTTP_TIMEOUT_MS,
    });
  }

  async exportExcelRaw(
    params: {
      targetLocale?: string;
      baseLocale?: string;
      category?: I18nCategoryType;
      keyword?: string;
      source?: I18nMessageSource;
      mode?: I18nExcelExportMode;
    } = {},
  ): Promise<APIResponse> {
    return this.client.fetchRaw('GET', `${ADMIN_I18N_BASE}/messages/export/excel`, {
      params,
      timeoutMs: HTTP_TIMEOUT_MS,
    });
  }

  async downloadFeedbackRaw(token: string): Promise<APIResponse> {
    return this.client.fetchRaw(
      'GET',
      `${ADMIN_I18N_BASE}/messages/import/feedback/${encodeURIComponent(token.trim())}`,
      { timeoutMs: HTTP_TIMEOUT_MS },
    );
  }

  async downloadFeedbackExpectError(
    token: string,
    expectedCodes: number[],
  ): Promise<ResultEnvelope<unknown>> {
    return this.client.callExpectBizError(
      'GET',
      `${ADMIN_I18N_BASE}/messages/import/feedback/${encodeURIComponent(token.trim())}`,
      expectedCodes,
      { timeoutMs: HTTP_TIMEOUT_MS },
    );
  }

  async refreshCache(localeCode?: string): Promise<I18nCacheRefreshVO> {
    const trimmed = localeCode?.trim();
    return this.client.call<I18nCacheRefreshVO>('POST', `${ADMIN_I18N_BASE}/cache/refresh`, {
      params: trimmed ? { localeCode: trimmed } : undefined,
      data: trimmed ? { localeCode: trimmed } : {},
    });
  }
}
