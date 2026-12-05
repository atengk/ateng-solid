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
      },
    });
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
}
