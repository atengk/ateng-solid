import { expect, type APIResponse } from '@playwright/test';
import {
  assertPortalLeadCaptchaRedisKeyScoped,
  unwrapRedisCaptchaCode,
} from '../core/ext-portal-rules';
import type { RedisProbe } from '../probes/redis-probe';
import type { PageResult, ResultEnvelope, SolidApiClient } from './api-client';

/**
 * `ext-portal` 企业官网与多租户 CMS 内容门户强类型接口客户端：
 * 1. 全量覆盖管理端 `/admin/ext/portal/**`（站点、域名、导航、区块、预览令牌、分类、内容、文档、图片/原始流资料上传、留资跟进与 Excel 导出）；
 * 2. 全量覆盖公开匿名端 `/portal/**`（站点引导、首页、内容详情、资料下载直链、场景隔离验证码与匿名留资提交，支持 `X-Portal-Host` / `X-Forwarded-Host` / `siteCode`）；
 * 3. 提供基于 `RedisProbe` 的无后门场景隔离验证码读取辅助。
 *
 * @author Ateng
 * @since 2027-01-01
 */

// ==================== 1. 管理端与公开端契约类型定义 ====================

export type PortalSiteStatus = 0 | 1;
export type PortalNavPosition = 'HEADER' | 'FOOTER';
export type PortalNavLinkType = 'INTERNAL' | 'EXTERNAL' | 'GROUP';
export type PortalBlockType =
  | 'hero'
  | 'stats'
  | 'features'
  | 'products_showcase'
  | 'cases_showcase'
  | 'logo_wall'
  | 'testimonials'
  | 'news_showcase'
  | 'faq'
  | 'cta_banner';
export type PortalCategoryType = 'PRODUCT' | 'CASE' | 'NEWS' | 'NOTICE' | 'DOC' | 'DOWNLOAD';
export type PortalEntryType = 'PRODUCT' | 'CASE' | 'NEWS' | 'NOTICE' | 'PAGE' | 'DOC';
export type PortalEntryStatus = 'DRAFT' | 'SCHEDULED' | 'PUBLISHED' | 'OFFLINE';
export type PortalLeadType = 'DEMO' | 'LICENSE' | 'CUSTOM' | 'OTHER';
export type PortalLeadStatus = 'NEW' | 'FOLLOWING' | 'CONVERTED' | 'INVALID';

export interface PortalSiteI18nVO {
  localeCode: string;
  siteName: string;
  siteTagline?: string | null;
  slogan?: string | null;
  seoTitleSuffix?: string | null;
  seoDescription?: string | null;
  seoKeywords?: string | null;
  contactAddress?: string | null;
  copyrightText?: string | null;
  footerSummary?: string | null;
}

export interface PortalSiteAdminVO {
  id: string;
  tenantId: string;
  siteCode: string;
  primaryDomain?: string | null;
  status: PortalSiteStatus;
  defaultLocale: string;
  enabledLocales: string[];
  themePrimaryColor?: string | null;
  defaultColorMode: string;
  logoKey?: string | null;
  logoUrl?: string | null;
  siteVersion: number;
  leadNotifyUserIds: string[];
  leadMessageTemplateCode?: string | null;
  leadMessageReceivers: string[];
  translations: PortalSiteI18nVO[];
}

export interface PortalSiteUpdateRequest {
  siteCode?: string;
  status?: PortalSiteStatus;
  defaultLocale?: string;
  enabledLocales?: string[];
  themePrimaryColor?: string | null;
  defaultColorMode?: string;
  logoKey?: string | null;
  contactEmail?: string | null;
  contactPhone?: string | null;
  leadNotifyUserIds?: string[];
  leadMessageTemplateCode?: string | null;
  leadMessageReceivers?: string[];
  translations?: PortalSiteI18nVO[];
}

export interface PortalDomainVO {
  id: string;
  siteId: string;
  domain: string;
  primary: boolean;
  status: 0 | 1;
  remark?: string | null;
}

export interface PortalDomainCreateRequest {
  domain: string;
  primary?: boolean;
  remark?: string | null;
}

export interface PortalNavVO {
  id: string;
  parentId: string;
  position: PortalNavPosition | string;
  title?: string | null;
  titleI18n: Record<string, string>;
  linkType: PortalNavLinkType | string;
  linkUrl?: string | null;
  openNewTab: boolean;
  sort: number;
  visible: boolean;
  children: PortalNavVO[];
}

export interface PortalNavSaveRequest {
  position: PortalNavPosition;
  parentId?: string;
  titleI18n: Record<string, string>;
  linkType: PortalNavLinkType;
  linkUrl?: string | null;
  openNewTab?: boolean;
  sort?: number;
  visible?: boolean;
}

export interface PortalBlockI18nVO {
  localeCode: string;
  title?: string | null;
  subtitle?: string | null;
  content: Record<string, unknown>;
}

export interface PortalBlockAdminVO {
  id: string;
  siteId: string;
  pageKey: string;
  blockType: string;
  blockCode: string;
  status: string;
  enabled: 0 | 1;
  sort: number;
  config: Record<string, unknown>;
  translations: PortalBlockI18nVO[];
}

export interface PortalBlockSaveRequest {
  pageKey?: string;
  blockType: PortalBlockType;
  blockCode: string;
  enabled?: 0 | 1;
  sort?: number;
  config?: Record<string, unknown>;
  translations: PortalBlockI18nVO[];
}

export interface PortalPreviewTokenCreateRequest {
  targetType: 'HOME' | 'ENTRY';
  targetId?: string | null;
  locale?: string | null;
}

export interface PortalPreviewTokenVO {
  previewToken: string;
  targetType: string;
  targetId?: string | null;
  expireAt?: string | null;
  suggestedPath: string;
}

export interface PortalCategoryVO {
  id: string;
  entryType: string;
  parentId: string;
  code: string;
  name?: string | null;
  nameI18n: Record<string, string>;
  sort: number;
  status: 0 | 1;
  children: PortalCategoryVO[];
}

export interface PortalCategorySaveRequest {
  entryType: PortalCategoryType;
  parentId?: string;
  code: string;
  nameI18n: Record<string, string>;
  descI18n?: Record<string, string>;
  sort?: number;
  status?: 0 | 1;
}

export interface PortalEntryI18nVO {
  localeCode: string;
  title: string;
  summary?: string | null;
  contentMd?: string | null;
  extraI18n?: Record<string, unknown> | null;
  seoTitle?: string | null;
  seoDescription?: string | null;
  seoKeywords?: string | null;
}

export interface PortalEntryAdminVO {
  id: string;
  entryType: string;
  categoryId?: string | null;
  slug: string;
  coverKey?: string | null;
  coverUrl?: string | null;
  status: string;
  publishTime?: string | null;
  isPinned: 0 | 1;
  isFeatured: 0 | 1;
  sort: number;
  viewCount: number;
  defaultTitle?: string | null;
  availableLocales: string[];
  translations: PortalEntryI18nVO[];
}

export interface PortalEntrySaveRequest {
  entryType?: PortalEntryType;
  categoryId?: string | null;
  slug: string;
  coverKey?: string | null;
  isPinned?: 0 | 1;
  isFeatured?: 0 | 1;
  sort?: number;
  extra?: Record<string, unknown> | null;
  translations: PortalEntryI18nVO[];
}

export interface PortalDocTreeNodeVO {
  categoryId: string;
  parentId: string;
  code: string;
  name: string;
  children: PortalDocTreeNodeVO[];
  docs: Array<{
    id: string;
    slug: string;
    title: string;
    status: string;
  }>;
}

export interface PortalMediaUploadVO {
  objectKey: string;
  previewUrl: string;
  fileSize: number;
  mimeType: string;
}

export interface PortalDownloadUploadVO {
  objectKey: string;
  fileName: string;
  fileExt: string;
  fileSize: number;
  previewUrl: string;
}

export interface PortalDownloadAdminVO {
  id: string;
  categoryId?: string | null;
  defaultTitle?: string | null;
  titleI18n: Record<string, string>;
  fileKey: string;
  fileName: string;
  fileExt: string;
  fileSize: number;
  versionLabel?: string | null;
  status: 0 | 1;
  sort: number;
  downloadCount: number;
}

export interface PortalDownloadSaveRequest {
  categoryId?: string | null;
  titleI18n: Record<string, string>;
  summaryI18n?: Record<string, string>;
  coverKey?: string | null;
  fileKey: string;
  fileName: string;
  fileExt: string;
  fileSize: number;
  versionLabel?: string | null;
  status?: 0 | 1;
  sort?: number;
}

export interface PortalLeadPageItemVO {
  id: string;
  leadType: string;
  contactName: string;
  companyName?: string | null;
  phone?: string | null;
  email?: string | null;
  status: string;
  assigneeUserId?: string | null;
  assigneeName?: string | null;
  createTime?: string | null;
}

export interface PortalLeadLogVO {
  id: string;
  actionType: string;
  fromStatus?: string | null;
  toStatus?: string | null;
  operatorUserId?: string | null;
  operatorName?: string | null;
  content?: string | null;
  createTime?: string | null;
}

export interface PortalLeadDetailVO {
  id: string;
  leadType: string;
  contactName: string;
  companyName?: string | null;
  phone?: string | null;
  email?: string | null;
  requirement?: string | null;
  status: string;
  assigneeUserId?: string | null;
  assigneeName?: string | null;
  logs: PortalLeadLogVO[];
}

export interface PortalLeadFollowRequest {
  status?: PortalLeadStatus | null;
  assigneeUserId?: string | null;
  content?: string | null;
}

export interface PortalRecipientOptionVO {
  userId: string;
  username: string;
  nickname?: string | null;
}

export interface PortalBootstrapVO {
  siteId: string;
  siteCode: string;
  primaryDomain?: string | null;
  defaultLocale: string;
  currentLocale: string;
  enabledLocales: string[];
  siteName: string;
  leadEnabled: boolean;
  leadCaptchaEnabled: boolean;
  siteVersion: number;
  previewMode: boolean;
}

export interface PortalHomeVO {
  siteId: string;
  siteCode: string;
  currentLocale: string;
  siteVersion: number;
  previewMode: boolean;
  blocks: Array<{
    id: string;
    blockType: string;
    blockCode: string;
    title?: string | null;
  }>;
}

export interface PortalEntryDetailVO {
  id: string;
  entryType: string;
  slug: string;
  localeCode: string;
  status: string;
  title: string;
  summary?: string | null;
  contentMd?: string | null;
  viewCount: number;
  previewMode: boolean;
}

export interface PortalDownloadUrlVO {
  id: string;
  url: string;
  fileName: string;
  fileExt: string;
  fileSize: number;
  downloadCount: number;
  presigned: boolean;
  expiresInSeconds: number;
}

export interface PortalCaptchaVO {
  captchaKey: string;
  imageBase64: string;
  expireSeconds: number;
}

export interface PortalLeadSubmitRequest {
  leadType?: PortalLeadType;
  productSlug?: string;
  contactName: string;
  companyName: string;
  phone?: string;
  email?: string;
  requirement?: string;
  sourcePage?: string;
  sourceLocale?: string;
  utmSource?: string;
  utmMedium?: string;
  utmCampaign?: string;
  websiteTrap?: string;
  captchaKey?: string;
  captchaCode?: string;
}

export interface PortalLeadSubmitVO {
  leadId: string;
  createdAt?: string | null;
}

/** 门户公开接口站点寻址与协商请求选项 */
export interface PortalPublicRequestOptions {
  /** 注入 `X-Portal-Host` 域名路由头 */
  host?: string;
  /** 注入 `X-Forwarded-Host` 反代域名头 */
  forwardedHost?: string;
  /** 兜底 `?siteCode=` 查询参数 */
  siteCode?: string;
  /** 目标语种 `?locale=` */
  locale?: string;
  /** 草稿预览令牌 `?previewToken=` */
  previewToken?: string;
  /** 条件缓存协商头 `If-None-Match` */
  ifNoneMatch?: string;
  /** 额外自定义请求头（例如 Cloud 串租户隔离探针头） */
  headers?: Record<string, string>;
}

// ==================== 2. 场景隔离验证码无后门 Redis 读取 ====================

/**
 * 通过只读 `RedisProbe` 定位并读取当前站点隔离空间（`captcha:s:pl_<tenantId>:<captchaKey>`）的真实一次性图形验证码。
 *
 * @param redis      只读 Redis 探针
 * @param tenantId   目标门户站点所属租户 ID
 * @param captchaKey `GET /portal/captcha` 签发的 `captchaKey`
 * @return 物理 Redis 键与解包后的真实验证码文本
 */
export async function readScopedLeadCaptchaCode(
  redis: RedisProbe,
  tenantId: string | number,
  captchaKey: string,
): Promise<{ redisKey: string; code: string }> {
  const keys = await redis.scanKeys(`*${captchaKey}*`, 10, false);
  expect(
    keys.length,
    `Redis 中未定位到留资验证码键（captchaKey=${captchaKey}, tenantId=${String(tenantId)}）`,
  ).toBeGreaterThan(0);

  const expectedSuffix = `captcha:s:pl_${String(tenantId)}:${captchaKey}`;
  const redisKey = keys.find((k) => k.includes(expectedSuffix)) ?? keys[0]!;
  assertPortalLeadCaptchaRedisKeyScoped(redisKey, tenantId, captchaKey);

  const rawValue = await redis.get(redisKey, false);
  const code = unwrapRedisCaptchaCode(rawValue);
  return { redisKey, code };
}

// ==================== 3. ExtPortalApiClient 强类型接口封装 ====================

function buildPublicHeaders(opts: PortalPublicRequestOptions = {}): Record<string, string> {
  const headers: Record<string, string> = {
    ...(opts.headers ?? {}),
  };
  if (opts.host) {
    headers['X-Portal-Host'] = opts.host;
  }
  if (opts.forwardedHost) {
    headers['X-Forwarded-Host'] = opts.forwardedHost;
  }
  if (opts.ifNoneMatch) {
    headers['If-None-Match'] = opts.ifNoneMatch;
  }
  return headers;
}

function buildPublicParams(
  opts: PortalPublicRequestOptions = {},
): Record<string, string | undefined> {
  return {
    siteCode: opts.siteCode,
    locale: opts.locale,
    previewToken: opts.previewToken,
  };
}

export class ExtPortalApiClient {
  private readonly client: SolidApiClient;

  /**
   * 基于核心 {@link SolidApiClient} 构造门户扩展管理端与公开端客户端。
   *
   * @param client 已认证或匿名 {@link SolidApiClient} 实例
   */
  constructor(client: SolidApiClient) {
    this.client = client;
  }

  // ---------- 3.1 管理端：站点、域名与两级导航 ----------

  async getSite(): Promise<PortalSiteAdminVO> {
    return this.client.call<PortalSiteAdminVO>('GET', '/admin/ext/portal/site');
  }

  async getSiteExpectError(expectedCodes: number[]): Promise<ResultEnvelope<unknown>> {
    return this.client.callExpectBizError('GET', '/admin/ext/portal/site', expectedCodes);
  }

  async updateSite(input: PortalSiteUpdateRequest): Promise<PortalSiteAdminVO> {
    return this.client.call<PortalSiteAdminVO>('PUT', '/admin/ext/portal/site', { data: input });
  }

  async updateSiteExpectError(
    input: PortalSiteUpdateRequest,
    expectedCodes: number[],
  ): Promise<ResultEnvelope<unknown>> {
    return this.client.callExpectBizError('PUT', '/admin/ext/portal/site', expectedCodes, {
      data: input,
    });
  }

  async listDomains(): Promise<PortalDomainVO[]> {
    const data = await this.client.call<PortalDomainVO[]>('GET', '/admin/ext/portal/domains');
    return data ?? [];
  }

  async bindDomain(input: PortalDomainCreateRequest): Promise<PortalDomainVO> {
    return this.client.call<PortalDomainVO>('POST', '/admin/ext/portal/domains', { data: input });
  }

  async bindDomainExpectError(
    input: PortalDomainCreateRequest,
    expectedCodes: number[],
  ): Promise<ResultEnvelope<unknown>> {
    return this.client.callExpectBizError('POST', '/admin/ext/portal/domains', expectedCodes, {
      data: input,
    });
  }

  async setPrimaryDomain(id: string): Promise<PortalDomainVO> {
    return this.client.call<PortalDomainVO>(
      'PUT',
      `/admin/ext/portal/domains/${encodeURIComponent(id)}/primary`,
    );
  }

  async deleteDomain(id: string): Promise<void> {
    await this.client.call<void>('DELETE', `/admin/ext/portal/domains/${encodeURIComponent(id)}`);
  }

  async deleteDomainExpectError(
    id: string,
    expectedCodes: number[],
  ): Promise<ResultEnvelope<unknown>> {
    return this.client.callExpectBizError(
      'DELETE',
      `/admin/ext/portal/domains/${encodeURIComponent(id)}`,
      expectedCodes,
    );
  }

  async listNavs(position?: PortalNavPosition): Promise<PortalNavVO[]> {
    const data = await this.client.call<PortalNavVO[]>('GET', '/admin/ext/portal/navs', {
      params: { position },
    });
    return data ?? [];
  }

  async createNav(input: PortalNavSaveRequest): Promise<PortalNavVO> {
    return this.client.call<PortalNavVO>('POST', '/admin/ext/portal/navs', { data: input });
  }

  async createNavExpectError(
    input: PortalNavSaveRequest,
    expectedCodes: number[],
  ): Promise<ResultEnvelope<unknown>> {
    return this.client.callExpectBizError('POST', '/admin/ext/portal/navs', expectedCodes, {
      data: input,
    });
  }

  async deleteNav(id: string): Promise<void> {
    await this.client.call<void>('DELETE', `/admin/ext/portal/navs/${encodeURIComponent(id)}`);
  }

  async deleteNavExpectError(
    id: string,
    expectedCodes: number[],
  ): Promise<ResultEnvelope<unknown>> {
    return this.client.callExpectBizError(
      'DELETE',
      `/admin/ext/portal/navs/${encodeURIComponent(id)}`,
      expectedCodes,
    );
  }

  // ---------- 3.2 管理端：首页区块与草稿预览令牌 ----------

  async listBlocks(params?: {
    pageKey?: string;
    status?: string;
    blockType?: string;
  }): Promise<PortalBlockAdminVO[]> {
    const data = await this.client.call<PortalBlockAdminVO[]>('GET', '/admin/ext/portal/blocks', {
      params,
    });
    return data ?? [];
  }

  async createBlock(input: PortalBlockSaveRequest): Promise<PortalBlockAdminVO> {
    return this.client.call<PortalBlockAdminVO>('POST', '/admin/ext/portal/blocks', {
      data: input,
    });
  }

  async createBlockExpectError(
    input: PortalBlockSaveRequest,
    expectedCodes: number[],
  ): Promise<ResultEnvelope<unknown>> {
    return this.client.callExpectBizError('POST', '/admin/ext/portal/blocks', expectedCodes, {
      data: input,
    });
  }

  async publishBlock(id: string, status = 'PUBLISHED'): Promise<PortalBlockAdminVO> {
    return this.client.call<PortalBlockAdminVO>(
      'PUT',
      `/admin/ext/portal/blocks/${encodeURIComponent(id)}/publish`,
      { data: { status } },
    );
  }

  async deleteBlock(id: string): Promise<void> {
    await this.client.call<void>('DELETE', `/admin/ext/portal/blocks/${encodeURIComponent(id)}`);
  }

  async createPreviewToken(
    input: PortalPreviewTokenCreateRequest,
  ): Promise<PortalPreviewTokenVO> {
    return this.client.call<PortalPreviewTokenVO>('POST', '/admin/ext/portal/preview-token', {
      data: input,
    });
  }

  // ---------- 3.3 管理端：分类、内容与帮助文档 ----------

  async listCategories(entryType?: PortalCategoryType, tree = true): Promise<PortalCategoryVO[]> {
    const data = await this.client.call<PortalCategoryVO[]>('GET', '/admin/ext/portal/categories', {
      params: { entryType, tree },
    });
    return data ?? [];
  }

  async createCategory(input: PortalCategorySaveRequest): Promise<PortalCategoryVO> {
    return this.client.call<PortalCategoryVO>('POST', '/admin/ext/portal/categories', {
      data: input,
    });
  }

  async deleteCategory(id: string): Promise<void> {
    await this.client.call<void>(
      'DELETE',
      `/admin/ext/portal/categories/${encodeURIComponent(id)}`,
    );
  }

  async pageEntries(params?: {
    entryType?: string;
    categoryId?: string;
    status?: string;
    keyword?: string;
    current?: number;
    size?: number;
  }): Promise<PageResult<PortalEntryAdminVO>> {
    return this.client.call<PageResult<PortalEntryAdminVO>>(
      'GET',
      '/admin/ext/portal/entries/page',
      { params: { current: 1, size: 20, ...params } },
    );
  }

  async getEntry(id: string): Promise<PortalEntryAdminVO> {
    return this.client.call<PortalEntryAdminVO>(
      'GET',
      `/admin/ext/portal/entries/${encodeURIComponent(id)}`,
    );
  }

  async createEntry(input: PortalEntrySaveRequest): Promise<PortalEntryAdminVO> {
    return this.client.call<PortalEntryAdminVO>('POST', '/admin/ext/portal/entries', {
      data: input,
    });
  }

  async createEntryExpectError(
    input: PortalEntrySaveRequest,
    expectedCodes: number[],
  ): Promise<ResultEnvelope<unknown>> {
    return this.client.callExpectBizError('POST', '/admin/ext/portal/entries', expectedCodes, {
      data: input,
    });
  }

  async publishEntry(id: string, publishTime?: string | null): Promise<PortalEntryAdminVO> {
    return this.client.call<PortalEntryAdminVO>(
      'PUT',
      `/admin/ext/portal/entries/${encodeURIComponent(id)}/publish`,
      { data: publishTime ? { publishTime } : {} },
    );
  }

  async offlineEntry(id: string): Promise<PortalEntryAdminVO> {
    return this.client.call<PortalEntryAdminVO>(
      'PUT',
      `/admin/ext/portal/entries/${encodeURIComponent(id)}/offline`,
    );
  }

  async deleteEntries(ids: string[]): Promise<void> {
    if (ids.length === 0) {
      return;
    }
    await this.client.call<void>(
      'DELETE',
      `/admin/ext/portal/entries/${ids.map(encodeURIComponent).join(',')}`,
    );
  }

  async getDocTree(): Promise<PortalDocTreeNodeVO[]> {
    const data = await this.client.call<PortalDocTreeNodeVO[]>('GET', '/admin/ext/portal/docs/tree');
    return data ?? [];
  }

  async createDoc(input: PortalEntrySaveRequest): Promise<PortalEntryAdminVO> {
    return this.client.call<PortalEntryAdminVO>('POST', '/admin/ext/portal/docs', { data: input });
  }

  async publishDoc(id: string, publishTime?: string | null): Promise<PortalEntryAdminVO> {
    return this.client.call<PortalEntryAdminVO>(
      'PUT',
      `/admin/ext/portal/docs/${encodeURIComponent(id)}/publish`,
      { data: publishTime ? { publishTime } : {} },
    );
  }

  async deleteDoc(id: string): Promise<void> {
    await this.client.call<void>('DELETE', `/admin/ext/portal/docs/${encodeURIComponent(id)}`);
  }

  // ---------- 3.4 管理端：公开图片上传与 50MB 原始流资料上传 ----------

  async uploadMedia(
    fileName: string,
    mimeType: string,
    buffer: Buffer,
    folder: 'site' | 'block' | 'entry' | 'doc' | 'download' = 'entry',
  ): Promise<PortalMediaUploadVO> {
    return this.client.call<PortalMediaUploadVO>('POST', '/admin/ext/portal/media/upload', {
      params: { folder },
      multipart: {
        file: {
          name: fileName,
          mimeType,
          buffer,
        },
      },
    });
  }

  async uploadMediaExpectError(
    fileName: string,
    mimeType: string,
    buffer: Buffer,
    expectedCodes: number[],
    folder: 'site' | 'block' | 'entry' | 'doc' | 'download' = 'entry',
  ): Promise<ResultEnvelope<unknown>> {
    return this.client.callExpectBizError(
      'POST',
      '/admin/ext/portal/media/upload',
      expectedCodes,
      {
        params: { folder },
        multipart: {
          file: {
            name: fileName,
            mimeType,
            buffer,
          },
        },
      },
    );
  }

  async uploadDownloadStream(fileName: string, buffer: Buffer): Promise<PortalDownloadUploadVO> {
    return this.client.call<PortalDownloadUploadVO>('PUT', '/admin/ext/portal/downloads/upload', {
      params: { fileName },
      headers: { 'Content-Type': 'application/octet-stream' },
      data: buffer,
    });
  }

  async pageDownloads(params?: {
    categoryId?: string;
    status?: 0 | 1;
    keyword?: string;
    current?: number;
    size?: number;
  }): Promise<PageResult<PortalDownloadAdminVO>> {
    return this.client.call<PageResult<PortalDownloadAdminVO>>(
      'GET',
      '/admin/ext/portal/downloads/page',
      { params: { current: 1, size: 20, ...params } },
    );
  }

  async createDownload(input: PortalDownloadSaveRequest): Promise<PortalDownloadAdminVO> {
    return this.client.call<PortalDownloadAdminVO>('POST', '/admin/ext/portal/downloads', {
      data: input,
    });
  }

  async deleteDownloads(ids: string[]): Promise<void> {
    if (ids.length === 0) {
      return;
    }
    await this.client.call<void>(
      'DELETE',
      `/admin/ext/portal/downloads/${ids.map(encodeURIComponent).join(',')}`,
    );
  }

  // ---------- 3.5 管理端：商机留资治理、在职选人与 Excel 导出 ----------

  async pageLeads(params?: {
    status?: string;
    leadType?: string;
    keyword?: string;
    phone?: string;
    email?: string;
    current?: number;
    size?: number;
  }): Promise<PageResult<PortalLeadPageItemVO>> {
    return this.client.call<PageResult<PortalLeadPageItemVO>>('GET', '/admin/ext/portal/leads/page', {
      params: { current: 1, size: 20, ...params },
    });
  }

  async getLeadDetail(id: string): Promise<PortalLeadDetailVO> {
    return this.client.call<PortalLeadDetailVO>(
      'GET',
      `/admin/ext/portal/leads/${encodeURIComponent(id)}`,
    );
  }

  async followLead(id: string, input: PortalLeadFollowRequest): Promise<PortalLeadDetailVO> {
    return this.client.call<PortalLeadDetailVO>(
      'POST',
      `/admin/ext/portal/leads/${encodeURIComponent(id)}/follow`,
      { data: input },
    );
  }

  async deleteLeads(ids: string[]): Promise<void> {
    if (ids.length === 0) {
      return;
    }
    await this.client.call<void>(
      'DELETE',
      `/admin/ext/portal/leads/${ids.map(encodeURIComponent).join(',')}`,
    );
  }

  async listRecipients(keyword?: string, limit = 50): Promise<PortalRecipientOptionVO[]> {
    const data = await this.client.call<PortalRecipientOptionVO[]>(
      'GET',
      '/admin/ext/portal/recipients',
      { params: { keyword, limit } },
    );
    return data ?? [];
  }

  /**
   * 拉取管理端 Fesod 脱敏流式导出 `.xlsx` 原始二进制流。
   *
   * @param params 可选导出筛选条件（支持完整 `phone` / `email` / `keyword`）
   * @return 原始 `.xlsx` 文件 Buffer
   */
  async exportLeadsWorkbookBuffer(params?: {
    status?: string;
    leadType?: string;
    keyword?: string;
    phone?: string;
    email?: string;
  }): Promise<Buffer> {
    const resp = await this.client.fetchRaw('GET', '/admin/ext/portal/leads/export', { params });
    expect(resp.status(), 'GET /admin/ext/portal/leads/export 应返回 HTTP 200').toBe(200);
    const contentType = (resp.headers()['content-type'] ?? '').toLowerCase();
    expect(
      contentType.includes('spreadsheetml') ||
        contentType.includes('octet-stream') ||
        contentType.includes('ms-excel'),
      `导出响应 Content-Type 应为 Excel 二进制流，实际="${contentType}"`,
    ).toBe(true);
    return Buffer.from(await resp.body());
  }

  // ---------- 3.6 公开匿名端 `/portal/**` ----------

  async getPublicBootstrap(opts: PortalPublicRequestOptions = {}): Promise<PortalBootstrapVO> {
    return this.client.call<PortalBootstrapVO>('GET', '/portal/bootstrap', {
      params: buildPublicParams(opts),
      headers: buildPublicHeaders(opts),
    });
  }

  async getPublicBootstrapExpectError(
    expectedCodes: number[],
    opts: PortalPublicRequestOptions = {},
  ): Promise<ResultEnvelope<unknown>> {
    return this.client.callExpectBizError('GET', '/portal/bootstrap', expectedCodes, {
      params: buildPublicParams(opts),
      headers: buildPublicHeaders(opts),
    });
  }

  async getPublicHome(opts: PortalPublicRequestOptions = {}): Promise<PortalHomeVO> {
    return this.client.call<PortalHomeVO>('GET', '/portal/home', {
      params: buildPublicParams(opts),
      headers: buildPublicHeaders(opts),
    });
  }

  async getPublicEntryDetail(
    entryType: string,
    slug: string,
    opts: PortalPublicRequestOptions = {},
  ): Promise<PortalEntryDetailVO> {
    return this.client.call<PortalEntryDetailVO>(
      'GET',
      `/portal/entries/${encodeURIComponent(entryType)}/${encodeURIComponent(slug)}`,
      {
        params: buildPublicParams(opts),
        headers: buildPublicHeaders(opts),
      },
    );
  }

  async getPublicEntryDetailExpectError(
    entryType: string,
    slug: string,
    expectedCodes: number[],
    opts: PortalPublicRequestOptions = {},
  ): Promise<ResultEnvelope<unknown>> {
    return this.client.callExpectBizError(
      'GET',
      `/portal/entries/${encodeURIComponent(entryType)}/${encodeURIComponent(slug)}`,
      expectedCodes,
      {
        params: buildPublicParams(opts),
        headers: buildPublicHeaders(opts),
      },
    );
  }

  async getPublicDownloadUrl(
    downloadId: string,
    opts: PortalPublicRequestOptions = {},
  ): Promise<PortalDownloadUrlVO> {
    return this.client.call<PortalDownloadUrlVO>(
      'GET',
      `/portal/downloads/${encodeURIComponent(downloadId)}/url`,
      {
        params: buildPublicParams(opts),
        headers: buildPublicHeaders(opts),
      },
    );
  }

  async getPublicCaptcha(opts: PortalPublicRequestOptions = {}): Promise<PortalCaptchaVO> {
    return this.client.call<PortalCaptchaVO>('GET', '/portal/captcha', {
      params: buildPublicParams(opts),
      headers: buildPublicHeaders(opts),
    });
  }

  async submitPublicLead(
    body: PortalLeadSubmitRequest,
    opts: PortalPublicRequestOptions = {},
  ): Promise<PortalLeadSubmitVO> {
    return this.client.call<PortalLeadSubmitVO>('POST', '/portal/leads', {
      params: buildPublicParams(opts),
      headers: buildPublicHeaders(opts),
      data: body,
    });
  }

  async submitPublicLeadExpectError(
    body: PortalLeadSubmitRequest,
    expectedCodes: number[],
    opts: PortalPublicRequestOptions = {},
  ): Promise<ResultEnvelope<unknown>> {
    return this.client.callExpectBizError('POST', '/portal/leads', expectedCodes, {
      params: buildPublicParams(opts),
      headers: buildPublicHeaders(opts),
      data: body,
    });
  }

  async submitPublicLeadRaw(
    body: PortalLeadSubmitRequest,
    opts: PortalPublicRequestOptions = {},
  ): Promise<APIResponse> {
    return this.client.fetchRaw('POST', '/portal/leads', {
      params: buildPublicParams(opts),
      headers: buildPublicHeaders(opts),
      data: body,
    });
  }
}
