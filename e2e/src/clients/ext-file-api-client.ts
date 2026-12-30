import type { APIRequestContext } from '@playwright/test';
import type { PageResult, ResultEnvelope, SolidApiClient } from './api-client';
import type { ExtFileAccessLevel, ExtFileUrlType } from '../core/ext-file-rules';
import { assertTestPrefix } from '../core/guards';

/**
 * ext-file 文件与附件管理黑盒 API 客户端（严格遵循后端 `/admin/ext/file/**` 契约与权限守卫）。
 *
 * @author Ateng
 * @since 2026-12-04
 */

export type ExtFileCategory = 'IMAGE' | 'DOCUMENT' | 'TEXT' | 'ARCHIVE' | 'OTHER';
export type ExtFileUploadMode = 'PRESIGNED_SINGLE' | 'PRESIGNED_MULTIPART' | 'SERVER_PROXY';
export type ExtFileBizScope = 'LEDGER' | 'PERSONAL_DROP';
export type ExtFileShareStatus = 'ACTIVE' | 'REVOKED';

export const EXT_FILE_DESKTOP_CODES = {
  FILE_NOT_FOUND: 110001,
  UPLOAD_SESSION_INVALID: 110004,
  UPLOAD_CONFIRM_FAILED: 110006,
  FILE_SHARE_NOT_FOUND: 110010,
  FILE_SHARE_EXPIRED_OR_REVOKED: 110011,
  FILE_SHARE_DOWNLOAD_LIMIT_EXCEEDED: 110012,
  FILE_SHARE_EXTRACT_CODE_INVALID: 110013,
  FILE_SHARE_LOCKED: 110014,
  FILE_SHARE_PARAM_INVALID: 110015,
  FILE_PERSONAL_ACCESS_DENIED: 110016,
} as const;

export interface ExtFilePageQuery {
  current?: number;
  size?: number;
  originalName?: string;
  accessLevel?: ExtFileAccessLevel;
  fileCategory?: ExtFileCategory;
  bizType?: string;
  uploadUserName?: string;
  beginTime?: string;
  endTime?: string;
}

export interface ExtFileVO {
  id: string;
  tenantId: string;
  originalName: string;
  objectKey: string;
  storageType: string;
  fileExt: string;
  fileCategory: ExtFileCategory;
  contentType: string;
  fileSize: number;
  accessLevel: ExtFileAccessLevel;
  etag?: string | null;
  uploadUserId: string;
  uploadUserName: string;
  bizType?: string | null;
  bizId?: string | null;
  remark?: string | null;
  contentSha256?: string | null;
  bizScope?: ExtFileBizScope;
  createTime: string;
}

export interface FileAccessUrlVO {
  id: string;
  url: string;
  urlType: ExtFileUrlType;
  disposition: string;
  expireAt?: string | null;
}

export interface FileTextPreviewVO {
  id: string;
  originalName: string;
  fileExt: string;
  contentType: string;
  fileSize: number;
  charset: string;
  content: string;
}

export interface FileUploadInitInput {
  originalName: string;
  fileSize: number;
  contentType?: string;
  accessLevel?: ExtFileAccessLevel;
  bizType?: string;
  bizId?: string;
  remark?: string;
  contentSha256?: string;
}

export interface FileUploadPartUrlVO {
  partNumber: number;
  uploadUrl: string;
  headers?: Record<string, string>;
}

export interface FileUploadInitVO {
  uploadToken: string;
  uploadMode: ExtFileUploadMode;
  objectKey: string;
  partSize: number;
  totalParts: number;
  expireAt: string;
  uploadUrl?: string | null;
  uploadHeaders?: Record<string, string>;
  partUrls?: FileUploadPartUrlVO[];
  instantUploaded?: boolean;
  file?: ExtFileVO | null;
  bizScope?: ExtFileBizScope;
}

export interface FileUploadSessionVO {
  uploadToken: string;
  uploadMode: ExtFileUploadMode;
  bizScope?: ExtFileBizScope;
  objectKey: string;
  originalName: string;
  fileSize: number;
  partSize: number;
  totalParts: number;
  uploadedParts: number[];
  uploadUrl?: string | null;
  uploadHeaders?: Record<string, string>;
  remainingPartUrls?: FileUploadPartUrlVO[];
  expireAt: string;
}

export interface FileShareCreateInput {
  fileId: string;
  expireDays?: number;
  expireTime?: string;
  permanent?: boolean;
  extractCode?: string;
  maxDownloads?: number;
}

export interface FileShareVO {
  id: string;
  fileId: string;
  originalName: string;
  fileSize: number;
  fileExt: string;
  bizScope?: ExtFileBizScope;
  fileDeleted?: boolean;
  shareCode: string;
  hasExtractCode: boolean;
  extractCode?: string | null;
  expireTime?: string | null;
  maxDownloads?: number | null;
  downloadCount: number;
  status: ExtFileShareStatus;
  revokedTime?: string | null;
  creatorUserId?: string;
  creatorUserName?: string;
  createTime: string;
}

export interface FileSharePublicMetaVO {
  shareCode: string;
  originalName: string;
  fileSize: number;
  fileExt: string;
  hasExtractCode: boolean;
  expireTime?: string | null;
  maxDownloads?: number | null;
  remainingDownloads?: number | null;
  available: boolean;
}

export interface FileShareAccessVO {
  shareCode: string;
  originalName: string;
  fileSize: number;
  downloadUrl: string;
  expireAt: string;
  remainingDownloads?: number | null;
}

export interface FileUploadPartVO {
  uploadToken: string;
  partNumber: number;
  uploadedSize: number;
  etag?: string | null;
}

export interface RawAuthContext {
  token: string;
  tenantId?: string;
}

const HTTP_TIMEOUT_MS = 30_000;

export class ExtFileApiClient {
  private readonly cleanBaseUrl: string;

  /**
   * 构造 `ext-file` 黑盒接口客户端。
   *
   * @param client  已鉴权且绑定目标工作租户的 {@link SolidApiClient}
   * @param request Playwright 原始 HTTP 上下文（用于二进制分片代理与直传签名 PUT）
   * @param baseUrl 后端网关或单体基址
   */
  constructor(
    private readonly client: SolidApiClient,
    private readonly request: APIRequestContext,
    baseUrl: string,
  ) {
    this.cleanBaseUrl = baseUrl.replace(/\/+$/, '');
  }

  /**
   * 分页检索当前工作租户下的不可变附件台账。
   *
   * @param query 分页与筛选参数
   * @return 附件台账分页结果
   */
  async pageFiles(query: ExtFilePageQuery = {}): Promise<PageResult<ExtFileVO>> {
    const params: Record<string, string | number> = {
      current: query.current ?? 1,
      size: query.size ?? 20,
    };
    if (query.originalName) params.originalName = query.originalName;
    if (query.accessLevel) params.accessLevel = query.accessLevel;
    if (query.fileCategory) params.fileCategory = query.fileCategory;
    if (query.bizType) params.bizType = query.bizType;
    if (query.uploadUserName) params.uploadUserName = query.uploadUserName;
    if (query.beginTime) params.beginTime = query.beginTime;
    if (query.endTime) params.endTime = query.endTime;
    return this.client.call<PageResult<ExtFileVO>>('GET', '/admin/ext/file/page', { params });
  }

  /**
   * 获取单条附件台账详情。
   *
   * @param id 附件主键
   * @return 附件台账视图
   */
  async getFileDetail(id: string): Promise<ExtFileVO> {
    return this.client.call<ExtFileVO>('GET', `/admin/ext/file/${encodeURIComponent(id)}`);
  }

  /**
   * 签发指定附件的访问或下载外链。
   *
   * @param id          附件主键
   * @param disposition 处置方式（`attachment` 或 `inline`）
   * @return 访问外链与过期元数据
   */
  async getAccessUrl(
    id: string,
    disposition: 'attachment' | 'inline' = 'attachment',
  ): Promise<FileAccessUrlVO> {
    return this.client.call<FileAccessUrlVO>(
      'GET',
      `/admin/ext/file/${encodeURIComponent(id)}/access-url`,
      { params: { disposition } },
    );
  }

  /**
   * 读取受控纯文本附件的 UTF-8 安全文本预览内容。
   *
   * @param id 附件主键
   * @return 文本预览响应
   */
  async getTextPreview(id: string): Promise<FileTextPreviewVO> {
    return this.client.call<FileTextPreviewVO>(
      'GET',
      `/admin/ext/file/${encodeURIComponent(id)}/text-preview`,
    );
  }

  /**
   * 批量或单条删除附件记录（事务提交后异步清理底层对象存储实体）。
   *
   * @param ids 待删除附件主键或列表
   */
  async deleteFiles(ids: string | readonly string[]): Promise<void> {
    const idList = Array.isArray(ids) ? ids : [ids];
    if (idList.length === 0) {
      return;
    }
    const pathIds = idList.map((item) => encodeURIComponent(item)).join(',');
    await this.client.call<void>('DELETE', `/admin/ext/file/${pathIds}`);
  }

  /**
   * 初始化文件上传会话并获取协议裁决结果。
   *
   * @param input 上传声明参数（文件名必须携带 `e2e_` 前缀）
   * @return 会话令牌与传输计划
   */
  async initUpload(input: FileUploadInitInput): Promise<FileUploadInitVO> {
    assertTestPrefix(input.originalName);
    return this.client.call<FileUploadInitVO>('POST', '/admin/ext/file/upload/init', {
      data: {
        originalName: input.originalName,
        fileSize: input.fileSize,
        ...(input.contentType ? { contentType: input.contentType } : {}),
        ...(input.accessLevel ? { accessLevel: input.accessLevel } : {}),
        ...(input.bizType ? { bizType: input.bizType } : {}),
        ...(input.bizId ? { bizId: input.bizId } : {}),
        ...(input.remark ? { remark: input.remark } : {}),
        ...(input.contentSha256 ? { contentSha256: input.contentSha256 } : {}),
      },
    });
  }

  /**
   * 查询后台台账上传会话进度并按剩余 TTL 续签分片 URL（绝不延长原过期时间）。
   */
  async getUploadSession(uploadToken: string): Promise<FileUploadSessionVO> {
    return this.client.call<FileUploadSessionVO>(
      'GET',
      `/admin/ext/file/upload/session/${encodeURIComponent(uploadToken)}`,
    );
  }

  /**
   * 后台上传会话查询负向校验（如跨视角/跨人 `110004`）。
   */
  async getUploadSessionExpectError(
    uploadToken: string,
    expectedCodes: number[],
  ): Promise<ResultEnvelope<unknown>> {
    return this.client.callExpectBizError(
      'GET',
      `/admin/ext/file/upload/session/${encodeURIComponent(uploadToken)}`,
      expectedCodes,
    );
  }

  /**
   * 通过服务端原始二进制流代理上传单个分片（`application/octet-stream`）。
   *
   * @param uploadToken 上传会话令牌
   * @param partNumber  1-based 分片序号
   * @param chunk       原始分片字节
   * @param auth        认证头与可选工作租户头
   * @return 分片回执
   */
  async uploadProxyPartRaw(
    uploadToken: string,
    partNumber: number,
    chunk: Buffer,
    auth: RawAuthContext,
  ): Promise<{ status: number; envelope: ResultEnvelope<FileUploadPartVO> }> {
    const headers: Record<string, string> = {
      'Content-Type': 'application/octet-stream',
      'satoken-admin': auth.token,
    };
    if (auth.tenantId !== undefined) {
      headers['X-Tenant-Id'] = auth.tenantId;
    }
    const resp = await this.request.fetch(
      `${this.cleanBaseUrl}/admin/ext/file/upload/proxy/${encodeURIComponent(uploadToken)}/${partNumber}`,
      {
        method: 'PUT',
        headers,
        data: chunk,
        timeout: HTTP_TIMEOUT_MS,
      },
    );
    const status = resp.status();
    if (status !== 200) {
      throw new Error(`代理分片上传 HTTP 状态异常: ${status}`);
    }
    const envelope = (await resp.json()) as ResultEnvelope<FileUploadPartVO>;
    return { status, envelope };
  }

  async uploadProxyPart(
    uploadToken: string,
    partNumber: number,
    chunk: Buffer,
    auth: RawAuthContext,
  ): Promise<FileUploadPartVO> {
    const { envelope } = await this.uploadProxyPartRaw(uploadToken, partNumber, chunk, auth);
    if (envelope.code !== 200) {
      throw new Error(`代理分片上传业务失败 (${envelope.code}): ${envelope.msg}`);
    }
    return envelope.data;
  }

  /**
   * 直传上传分片或整文件至对象存储预签名地址。
   *
   * @param uploadUrl 预签名 PUT 地址
   * @param chunk     待上传字节
   * @param rawHeaders 后端建议直传请求头
   * @return 响应状态与可选 ETag
   */
  async uploadPresignedPut(
    uploadUrl: string,
    chunk: Buffer,
    rawHeaders?: Readonly<Record<string, string>>,
  ): Promise<{ status: number; etag?: string }> {
    const cleanHeaders: Record<string, string> = {};
    if (rawHeaders) {
      for (const [key, val] of Object.entries(rawHeaders)) {
        const lower = key.toLowerCase();
        if (
          lower !== 'host' &&
          lower !== 'content-length' &&
          lower !== 'connection' &&
          lower !== 'satoken-admin' &&
          lower !== 'x-tenant-id'
        ) {
          cleanHeaders[key] = val;
        }
      }
    }
    const resp = await this.request.fetch(uploadUrl, {
      method: 'PUT',
      headers: cleanHeaders,
      data: chunk,
      timeout: HTTP_TIMEOUT_MS,
    });
    const status = resp.status();
    if (status < 200 || status >= 300) {
      const body = await resp.text().catch(() => '');
      throw new Error(`S3 预签名直传失败 HTTP ${status}: ${body.slice(0, 200)}`);
    }
    return {
      status,
      etag: resp.headers()['etag'],
    };
  }

  /**
   * 确认上传完成并落盘不可变附件台账。
   *
   * @param uploadToken 上传会话令牌
   * @return 归档后的附件台账视图
   */
  async confirmUpload(uploadToken: string): Promise<ExtFileVO> {
    return this.client.call<ExtFileVO>('POST', '/admin/ext/file/upload/confirm', {
      data: { uploadToken },
    });
  }

  /**
   * 触发 upload/confirm 并断言命中预期业务错误码（如伪装魔数拦截 `110002`）。
   *
   * @param uploadToken   上传会话令牌
   * @param expectedCodes 预期命中的错误码集合
   * @return 错误信封对象
   */
  async confirmUploadExpectBizError(
    uploadToken: string,
    expectedCodes: readonly number[],
  ): Promise<ResultEnvelope<unknown>> {
    return this.client.callExpectBizError<unknown>(
      'POST',
      '/admin/ext/file/upload/confirm',
      [...expectedCodes],
      { data: { uploadToken } },
    );
  }

  /**
   * 主动中止进行中的上传会话并清理临时对象残留。
   *
   * @param uploadToken 上传会话令牌
   */
  async abortUpload(uploadToken: string): Promise<void> {
    await this.client.call<void>('POST', '/admin/ext/file/upload/abort', {
      data: { uploadToken },
    });
  }

  /**
   * 编排执行完整 `init -> transport (proxy/presigned) -> confirm` 上传闭环。
   *
   * @param input 完整上传请求参数与鉴权头
   * @return 初始化响应与最终入库附件台账
   */
  async uploadFileComplete(input: {
    fileName: string;
    contentType: string;
    bytes: Buffer;
    accessLevel?: ExtFileAccessLevel;
    bizType?: string;
    remark?: string;
    auth: RawAuthContext;
  }): Promise<{ init: FileUploadInitVO; file: ExtFileVO }> {
    const init = await this.initUpload({
      originalName: input.fileName,
      fileSize: input.bytes.byteLength,
      contentType: input.contentType,
      accessLevel: input.accessLevel,
      bizType: input.bizType,
      remark: input.remark,
    });

    const numericPartSize = Number(init.partSize);
    const numericTotalParts = Math.max(1, Number(init.totalParts) || 1);

    if (init.uploadMode === 'SERVER_PROXY') {
      const partSize =
        Number.isFinite(numericPartSize) && numericPartSize > 0
          ? numericPartSize
          : input.bytes.byteLength;
      for (let partNumber = 1; partNumber <= numericTotalParts; partNumber += 1) {
        const start = (partNumber - 1) * partSize;
        const end = Math.min(input.bytes.byteLength, start + partSize);
        await this.uploadProxyPart(
          init.uploadToken,
          partNumber,
          input.bytes.subarray(start, end),
          input.auth,
        );
      }
    } else if (init.uploadMode === 'PRESIGNED_SINGLE') {
      if (!init.uploadUrl) {
        throw new Error('PRESIGNED_SINGLE 模式缺少 uploadUrl');
      }
      await this.uploadPresignedPut(init.uploadUrl, input.bytes, init.uploadHeaders);
    } else if (init.uploadMode === 'PRESIGNED_MULTIPART') {
      const partUrls = init.partUrls ?? [];
      if (partUrls.length !== numericTotalParts) {
        throw new Error(
          `PRESIGNED_MULTIPART 分片地址数量不一致: expected=${numericTotalParts}, actual=${partUrls.length}`,
        );
      }
      const partSize =
        Number.isFinite(numericPartSize) && numericPartSize > 0
          ? numericPartSize
          : input.bytes.byteLength;
      for (const part of partUrls) {
        const start = (part.partNumber - 1) * partSize;
        const end = Math.min(input.bytes.byteLength, start + partSize);
        await this.uploadPresignedPut(
          part.uploadUrl,
          input.bytes.subarray(start, end),
          part.headers,
        );
      }
    }

    const file = await this.confirmUpload(init.uploadToken);
    return { init, file };
  }

  /**
   * 探针式请求 `GET /admin/ext/file/page` 并返回原始 HTTP 状态码与业务错误码（用于 `403`/`404` 边界断言）。
   *
   * @return 原始 HTTP 状态、可选业务 `code` 与提示文本
   */
  async probePageAccess(): Promise<{ status: number; code?: number; msg?: string }> {
    const raw = await this.client.fetchRaw('GET', '/admin/ext/file/page', {
      params: { current: 1, size: 10 },
    });
    const bodyText = await raw.text();
    let code: number | undefined;
    let msg: string | undefined;
    try {
      const parsed = JSON.parse(bodyText) as { code?: number; msg?: string };
      code = parsed.code;
      msg = parsed.msg;
    } catch {
      // 非 JSON 正文保留 undefined
    }
    return { status: raw.status(), code, msg };
  }

  /**
   * 调用核心头像上传接口 `POST /admin/auth/profile/avatar`，用于验证独立 `2MB` 与仅允许图片类型的守卫边界。
   *
   * @param fileName 文件名
   * @param mimeType 声明 MIME
   * @param bytes    文件字节
   * @param auth     当前会话令牌与工作租户
   * @return 后端响应 HTTP 状态及信封
   */
  async uploadProfileAvatarRaw(
    fileName: string,
    mimeType: string,
    bytes: Buffer,
    auth: RawAuthContext,
  ): Promise<{ status: number; envelope: ResultEnvelope<unknown> }> {
    const headers: Record<string, string> = {
      'satoken-admin': auth.token,
    };
    if (auth.tenantId !== undefined) {
      headers['X-Tenant-Id'] = auth.tenantId;
    }
    const resp = await this.request.fetch(`${this.cleanBaseUrl}/admin/auth/profile/avatar`, {
      method: 'POST',
      headers,
      multipart: {
        file: {
          name: fileName,
          mimeType,
          buffer: bytes,
        },
      },
      timeout: HTTP_TIMEOUT_MS,
    });
    const envelope = (await resp.json()) as ResultEnvelope<unknown>;
    return { status: resp.status(), envelope };
  }

  // ==================== 个人快传空间 (/admin/ext/file/my/**) ====================

  async pageMyFiles(
    query: { current?: number; size?: number; originalName?: string; bizScope?: ExtFileBizScope } = {},
  ): Promise<PageResult<ExtFileVO>> {
    return this.client.call<PageResult<ExtFileVO>>('GET', '/admin/ext/file/my/page', {
      params: { current: 1, size: 20, ...query },
    });
  }

  async getMyAccessUrl(
    id: string,
    disposition: 'attachment' | 'inline' = 'attachment',
  ): Promise<FileAccessUrlVO> {
    return this.client.call<FileAccessUrlVO>(
      'GET',
      `/admin/ext/file/my/${encodeURIComponent(id)}/access-url`,
      { params: { disposition } },
    );
  }

  async getMyAccessUrlExpectError(
    id: string,
    expectedCodes: number[],
  ): Promise<ResultEnvelope<unknown>> {
    return this.client.callExpectBizError(
      'GET',
      `/admin/ext/file/my/${encodeURIComponent(id)}/access-url`,
      expectedCodes,
    );
  }

  async deleteMyFiles(ids: string | readonly string[]): Promise<void> {
    const idList = Array.isArray(ids) ? ids : [ids];
    if (idList.length === 0) {
      return;
    }
    const pathIds = idList.map((item) => encodeURIComponent(item)).join(',');
    await this.client.call<void>('DELETE', `/admin/ext/file/my/${pathIds}`);
  }

  async deleteMyFilesExpectError(
    ids: string | readonly string[],
    expectedCodes: number[],
  ): Promise<ResultEnvelope<unknown>> {
    const idList = Array.isArray(ids) ? ids : [ids];
    const pathIds = idList.map((item) => encodeURIComponent(item)).join(',');
    return this.client.callExpectBizError('DELETE', `/admin/ext/file/my/${pathIds}`, expectedCodes);
  }

  async initMyUpload(input: FileUploadInitInput): Promise<FileUploadInitVO> {
    assertTestPrefix(input.originalName);
    return this.client.call<FileUploadInitVO>('POST', '/admin/ext/file/my/upload/init', {
      data: {
        originalName: input.originalName,
        fileSize: input.fileSize,
        ...(input.contentType ? { contentType: input.contentType } : {}),
        ...(input.accessLevel ? { accessLevel: input.accessLevel } : {}),
        ...(input.bizType ? { bizType: input.bizType } : {}),
        ...(input.bizId ? { bizId: input.bizId } : {}),
        ...(input.remark ? { remark: input.remark } : {}),
        ...(input.contentSha256 ? { contentSha256: input.contentSha256 } : {}),
      },
    });
  }

  async uploadMyProxyPart(
    uploadToken: string,
    partNumber: number,
    chunk: Buffer,
    auth: RawAuthContext,
  ): Promise<FileUploadPartVO> {
    const headers: Record<string, string> = {
      'Content-Type': 'application/octet-stream',
      'satoken-admin': auth.token,
    };
    if (auth.tenantId !== undefined) {
      headers['X-Tenant-Id'] = auth.tenantId;
    }
    const resp = await this.request.fetch(
      `${this.cleanBaseUrl}/admin/ext/file/my/upload/proxy/${encodeURIComponent(uploadToken)}/${partNumber}`,
      {
        method: 'PUT',
        headers,
        data: chunk,
        timeout: HTTP_TIMEOUT_MS,
      },
    );
    if (resp.status() !== 200) {
      throw new Error(`个人快传分片代理 HTTP 状态异常: ${resp.status()}`);
    }
    const envelope = (await resp.json()) as ResultEnvelope<FileUploadPartVO>;
    if (envelope.code !== 200) {
      throw new Error(`个人快传分片代理业务失败 (${envelope.code}): ${envelope.msg}`);
    }
    return envelope.data;
  }

  async getMyUploadSession(uploadToken: string): Promise<FileUploadSessionVO> {
    return this.client.call<FileUploadSessionVO>(
      'GET',
      `/admin/ext/file/my/upload/session/${encodeURIComponent(uploadToken)}`,
    );
  }

  async getMyUploadSessionExpectError(
    uploadToken: string,
    expectedCodes: number[],
  ): Promise<ResultEnvelope<unknown>> {
    return this.client.callExpectBizError(
      'GET',
      `/admin/ext/file/my/upload/session/${encodeURIComponent(uploadToken)}`,
      expectedCodes,
    );
  }

  async confirmMyUpload(uploadToken: string): Promise<ExtFileVO> {
    return this.client.call<ExtFileVO>('POST', '/admin/ext/file/my/upload/confirm', {
      data: { uploadToken },
    });
  }

  async abortMyUpload(uploadToken: string): Promise<void> {
    await this.client.call<void>('POST', '/admin/ext/file/my/upload/abort', {
      data: { uploadToken },
    });
  }

  /**
   * 完成个人空间 `/admin/ext/file/my/upload/**` 完整上传闭环（支持秒传直出、三模路由与可选首片后暂停查询会话）。
   */
  async uploadMyFileComplete(input: {
    fileName: string;
    contentType: string;
    bytes: Buffer;
    accessLevel?: ExtFileAccessLevel;
    contentSha256?: string;
    remark?: string;
    auth: RawAuthContext;
    onAfterFirstPart?: (init: FileUploadInitVO) => Promise<void>;
  }): Promise<{ init: FileUploadInitVO; file: ExtFileVO }> {
    const init = await this.initMyUpload({
      originalName: input.fileName,
      fileSize: input.bytes.byteLength,
      contentType: input.contentType,
      accessLevel: input.accessLevel,
      contentSha256: input.contentSha256,
      remark: input.remark,
    });
    if (init.instantUploaded && init.file) {
      return { init, file: init.file };
    }

    const numericPartSize = Number(init.partSize);
    const numericTotalParts = Math.max(1, Number(init.totalParts) || 1);
    const partSize =
      Number.isFinite(numericPartSize) && numericPartSize > 0
        ? numericPartSize
        : input.bytes.byteLength;

    if (init.uploadMode === 'SERVER_PROXY') {
      for (let partNumber = 1; partNumber <= numericTotalParts; partNumber += 1) {
        const start = (partNumber - 1) * partSize;
        const end = Math.min(input.bytes.byteLength, start + partSize);
        await this.uploadMyProxyPart(
          init.uploadToken,
          partNumber,
          input.bytes.subarray(start, end),
          input.auth,
        );
        if (partNumber === 1 && input.onAfterFirstPart) {
          await input.onAfterFirstPart(init);
        }
      }
    } else if (init.uploadMode === 'PRESIGNED_SINGLE') {
      if (!init.uploadUrl) {
        throw new Error('个人快传 PRESIGNED_SINGLE 缺少 uploadUrl');
      }
      await this.uploadPresignedPut(init.uploadUrl, input.bytes, init.uploadHeaders);
      if (input.onAfterFirstPart) {
        await input.onAfterFirstPart(init);
      }
    } else if (init.uploadMode === 'PRESIGNED_MULTIPART') {
      const partUrls = init.partUrls ?? [];
      for (let i = 0; i < partUrls.length; i += 1) {
        const part = partUrls[i]!;
        const start = (part.partNumber - 1) * partSize;
        const end = Math.min(input.bytes.byteLength, start + partSize);
        await this.uploadPresignedPut(
          part.uploadUrl,
          input.bytes.subarray(start, end),
          part.headers,
        );
        if (i === 0 && input.onAfterFirstPart) {
          await input.onAfterFirstPart(init);
        }
      }
    }

    const file = await this.confirmMyUpload(init.uploadToken);
    return { init, file };
  }

  async createMyShare(input: FileShareCreateInput): Promise<FileShareVO> {
    return this.client.call<FileShareVO>('POST', '/admin/ext/file/my/shares', { data: input });
  }

  async createMyShareExpectError(
    input: FileShareCreateInput,
    expectedCodes: number[],
  ): Promise<ResultEnvelope<unknown>> {
    return this.client.callExpectBizError('POST', '/admin/ext/file/my/shares', expectedCodes, {
      data: input,
    });
  }

  async pageMyShares(
    query: { current?: number; size?: number; status?: string; shareCode?: string } = {},
  ): Promise<PageResult<FileShareVO>> {
    return this.client.call<PageResult<FileShareVO>>('GET', '/admin/ext/file/my/shares/page', {
      params: { current: 1, size: 20, ...query },
    });
  }

  async revokeMyShare(id: string): Promise<void> {
    await this.client.call<void>(
      'PUT',
      `/admin/ext/file/my/shares/${encodeURIComponent(id)}/revoke`,
    );
  }

  // ==================== 管理端外链分享治理 (/admin/ext/file/shares/**) ====================

  async createShare(input: FileShareCreateInput): Promise<FileShareVO> {
    return this.client.call<FileShareVO>('POST', '/admin/ext/file/shares', { data: input });
  }

  async createShareExpectError(
    input: FileShareCreateInput,
    expectedCodes: number[],
  ): Promise<ResultEnvelope<unknown>> {
    return this.client.callExpectBizError('POST', '/admin/ext/file/shares', expectedCodes, {
      data: input,
    });
  }

  async pageShares(
    query: {
      current?: number;
      size?: number;
      status?: string;
      originalName?: string;
      shareCode?: string;
      fileId?: string;
    } = {},
  ): Promise<PageResult<FileShareVO>> {
    return this.client.call<PageResult<FileShareVO>>('GET', '/admin/ext/file/shares/page', {
      params: { current: 1, size: 20, ...query },
    });
  }

  async revokeShare(id: string): Promise<void> {
    await this.client.call<void>(
      'PUT',
      `/admin/ext/file/shares/${encodeURIComponent(id)}/revoke`,
    );
  }

  // ==================== 公开匿名外链两步提取 (/public/ext/file/share/**) ====================

  async getPublicShareMeta(shareCode: string): Promise<FileSharePublicMetaVO> {
    return this.client.call<FileSharePublicMetaVO>(
      'GET',
      `/public/ext/file/share/${encodeURIComponent(shareCode)}`,
    );
  }

  async getPublicShareMetaExpectError(
    shareCode: string,
    expectedCodes: number[],
  ): Promise<ResultEnvelope<unknown>> {
    return this.client.callExpectBizError(
      'GET',
      `/public/ext/file/share/${encodeURIComponent(shareCode)}`,
      expectedCodes,
    );
  }

  async accessPublicShare(shareCode: string, extractCode?: string): Promise<FileShareAccessVO> {
    return this.client.call<FileShareAccessVO>(
      'POST',
      `/public/ext/file/share/${encodeURIComponent(shareCode)}/access`,
      {
        data: extractCode !== undefined ? { extractCode } : {},
      },
    );
  }

  async accessPublicShareExpectError(
    shareCode: string,
    expectedCodes: number[],
    extractCode?: string,
  ): Promise<ResultEnvelope<unknown>> {
    return this.client.callExpectBizError(
      'POST',
      `/public/ext/file/share/${encodeURIComponent(shareCode)}/access`,
      expectedCodes,
      {
        data: extractCode !== undefined ? { extractCode } : {},
      },
    );
  }
}
