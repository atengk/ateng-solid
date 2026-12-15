import { expect, type APIRequestContext } from '@playwright/test';
import type { PageResult, ResultEnvelope, SolidApiClient } from './api-client';
import {
  assertTaskVoZeroParamsJsonLeak,
  type AsyncTaskStatus,
  type AsyncTaskType,
  type PreviewErrorRecord,
} from '../core/ext-task-center-rules';

/**
 * 强类型异步任务中心（`/admin/ext/task-center/**`）黑盒 API 客户端：
 * 1:1 对齐个人自服务（11 端点）与全租户只读治理（3 端点），内置三模上传调度、预签名短链下载、`paramsJson` 零泄漏断言及终态轮询。
 *
 * @author Ateng
 * @since 2026-12-15
 */

export type TaskUploadMode = 'PRESIGNED_SINGLE' | 'PRESIGNED_MULTIPART' | 'SERVER_PROXY';

export interface TaskHandlerMetaVO {
  taskCode: string;
  displayName: string;
  taskType: AsyncTaskType;
  commitMode: string;
  requiredPermission: string;
  rerunnable: boolean;
  sourceFileRequired: boolean;
  allowedSourceExtensions: string[];
  maxSourceFileBytes: number;
  maxRows: number;
}

export interface TaskUploadPartUrlVO {
  partNumber: number;
  uploadUrl: string;
  headers?: Record<string, string>;
}

export interface TaskUploadInitRequest {
  taskCode: string;
  originalName: string;
  contentType?: string;
  fileSize: number;
}

export interface TaskUploadInitVO {
  uploadToken: string;
  uploadMode: TaskUploadMode;
  objectKey: string;
  partSize: number;
  totalParts: number;
  uploadUrl?: string | null;
  uploadHeaders?: Record<string, string>;
  partUrls?: TaskUploadPartUrlVO[];
  expireAt: string;
}

export interface TaskUploadPartVO {
  uploadToken: string;
  partNumber: number;
  partSize: number;
  etag?: string | null;
}

export interface TaskCreateRequest {
  taskCode: string;
  taskName?: string;
  params?: Record<string, unknown>;
  uploadToken?: string;
}

export interface TaskCreateVO {
  taskId: string;
  taskCode: string;
  status: AsyncTaskStatus;
  message: string;
}

export interface TaskItemVO {
  id: string;
  tenantId: string;
  rerunFromTaskId?: string | null;
  taskCode: string;
  taskName: string;
  taskType: AsyncTaskType;
  commitMode: string;
  status: AsyncTaskStatus;
  progress: number;
  stageMessage?: string | null;
  totalCount: number;
  processedCount: number;
  successCount: number;
  failCount: number;
  errorCode?: string | null;
  errorMessage?: string | null;
  operatorUserId: string;
  operatorUsername: string;
  paramsDisplay: Record<string, unknown>;
  sourceFilename?: string | null;
  sourceFileSize?: number;
  artifactFilename?: string | null;
  artifactFileSize?: number;
  artifactExpireTime?: string | null;
  artifactCleaned: boolean;
  hasArtifact: boolean;
  canCancel: boolean;
  canDownload: boolean;
  canRerun: boolean;
  startedAt?: string | null;
  finishedAt?: string | null;
  createTime: string;
}

export interface AsyncTaskResultSummaryVO {
  totalCount: number;
  processedCount: number;
  successCount: number;
  failCount: number;
  previewTruncated: boolean;
  previewErrors: PreviewErrorRecord[];
  extra: Record<string, unknown>;
}

export interface TaskDetailVO extends TaskItemVO {
  resultSummary?: AsyncTaskResultSummaryVO | null;
  traceId?: string | null;
}

export interface TaskRecentOverviewVO {
  runningCount: number;
  items: TaskItemVO[];
}

export interface TaskDownloadUrlVO {
  taskId: string;
  url: string;
  filename: string;
  fileSize: number;
  expireAt: string;
}

export interface MyTaskPageQuery {
  current?: number;
  size?: number;
  taskCode?: string;
  taskType?: AsyncTaskType;
  status?: AsyncTaskStatus;
  keyword?: string;
  beginTime?: string;
  endTime?: string;
}

export interface ManageTaskPageQuery {
  current?: number;
  size?: number;
  taskCode?: string;
  taskType?: AsyncTaskType;
  status?: AsyncTaskStatus;
  operatorUsername?: string;
  beginTime?: string;
  endTime?: string;
}

const HTTP_TIMEOUT_MS = 45_000;
const TERMINAL_TASK_STATUSES = new Set<AsyncTaskStatus>([
  'SUCCESS',
  'PARTIAL_SUCCESS',
  'FAILED',
  'CANCELLED',
]);

export class ExtTaskCenterApiClient {
  private readonly cleanBaseUrl: string;

  /**
   * 构造 `ext-task-center` 强类型 API 客户端。
   *
   * @param client  已鉴权并绑定目标工作租户的 {@link SolidApiClient}
   * @param request 底层 HTTP 请求上下文（用于 `SERVER_PROXY` 原始二进制流与预签名直传/下载）
   * @param baseUrl 单体或 Cloud 网关基址
   * @param auth    当前令牌与租户头（用于原始流 PUT 上传请求）
   */
  constructor(
    private readonly client: SolidApiClient,
    private readonly request: APIRequestContext,
    baseUrl: string,
    private readonly auth?: { token: string; tenantId?: string },
  ) {
    this.cleanBaseUrl = baseUrl.replace(/\/+$/, '');
  }

  private async callWithRawEnvelope<T>(
    method: 'GET' | 'POST',
    endpoint: string,
    params?: Record<string, string | number | boolean | undefined>,
    data?: unknown,
  ): Promise<{ data: T; raw: ResultEnvelope<T> }> {
    const resp = await this.client.fetchRaw(method, endpoint, { params, data });
    expect(resp.status(), `${method} ${endpoint} 预期 HTTP 200`).toBe(200);
    const envelope = (await resp.json()) as ResultEnvelope<T>;
    expect(envelope.code, `${method} ${endpoint} 失败: ${envelope.msg}`).toBe(200);
    assertTaskVoZeroParamsJsonLeak(envelope, `${method} ${endpoint}`);
    return { data: envelope.data, raw: envelope };
  }

  private resolveTargetUrl(targetUrl: string): string {
    if (targetUrl.startsWith('http://') || targetUrl.startsWith('https://')) {
      return targetUrl;
    }
    const cleanPath = targetUrl.startsWith('/') ? targetUrl : `/${targetUrl}`;
    return `${this.cleanBaseUrl}${cleanPath}`;
  }

  /**
   * 列出当前登录用户在当前工作租户下有权使用的异步任务处理器列表。
   */
  async listHandlers(): Promise<TaskHandlerMetaVO[]> {
    const data = await this.client.call<TaskHandlerMetaVO[]>(
      'GET',
      '/admin/ext/task-center/my/handlers',
    );
    return data ?? [];
  }

  /**
   * 初始化导入源文件三模自适应上传会话。
   */
  async initUpload(input: TaskUploadInitRequest): Promise<TaskUploadInitVO> {
    return this.client.call<TaskUploadInitVO>('POST', '/admin/ext/task-center/my/upload/init', {
      data: {
        taskCode: input.taskCode,
        originalName: input.originalName,
        fileSize: input.fileSize,
        ...(input.contentType ? { contentType: input.contentType } : {}),
      },
    });
  }

  /**
   * 通过服务端原始二进制流代理接口上传单个分片。
   */
  async uploadProxyPart(
    uploadToken: string,
    partNumber: number,
    chunk: Buffer,
  ): Promise<TaskUploadPartVO> {
    const headers: Record<string, string> = {
      'Content-Type': 'application/octet-stream',
    };
    if (this.auth?.token) {
      headers['satoken-admin'] = this.auth.token;
    }
    if (this.auth?.tenantId !== undefined) {
      headers['X-Tenant-Id'] = this.auth.tenantId;
    }
    const endpoint = `/admin/ext/task-center/my/upload/proxy/${encodeURIComponent(uploadToken)}/${partNumber}`;
    const resp = await this.request.fetch(`${this.cleanBaseUrl}${endpoint}`, {
      method: 'PUT',
      headers,
      data: chunk,
      timeout: HTTP_TIMEOUT_MS,
    });
    expect(resp.status(), `PUT ${endpoint} 预期 HTTP 200`).toBe(200);
    const envelope = (await resp.json()) as ResultEnvelope<TaskUploadPartVO>;
    expect(envelope.code, `代理上传分片失败: ${envelope.msg}`).toBe(200);
    return envelope.data;
  }

  private async uploadPresignedPut(
    uploadUrl: string,
    chunk: Buffer,
    extraHeaders?: Record<string, string>,
  ): Promise<void> {
    const resp = await this.request.fetch(this.resolveTargetUrl(uploadUrl), {
      method: 'PUT',
      headers: {
        ...(extraHeaders ?? {}),
        ...(extraHeaders?.['Content-Type']
          ? {}
          : { 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
      },
      data: chunk,
      timeout: HTTP_TIMEOUT_MS,
    });
    expect(resp.status(), `预签名直传 PUT 失败: status=${resp.status()}`).toBeLessThan(300);
    expect(resp.status()).toBeGreaterThanOrEqual(200);
  }

  /**
   * 幂等中止未决上传会话并触发服务端分片与临时对象清理。
   */
  async abortUpload(uploadToken: string): Promise<void> {
    await this.client.call<void>('POST', '/admin/ext/task-center/my/upload/abort', {
      data: { uploadToken },
    });
  }

  /**
   * 提交异步任务（导入任务在此处一步原子消费 `uploadToken` 与 8KB 魔数安全闸）。
   */
  async createTask(request: TaskCreateRequest): Promise<TaskCreateVO> {
    return this.client.call<TaskCreateVO>('POST', '/admin/ext/task-center/my/tasks', {
      data: request,
    });
  }

  /**
   * 按 `initUpload` 裁决的三模之一自动完成上传并通过 `createTask` 消费提交异步任务。
   */
  async uploadAndCreateTask(input: {
    taskCode: string;
    taskName?: string;
    filename: string;
    contentType?: string;
    buffer: Buffer;
    params?: Record<string, unknown>;
  }): Promise<{ init: TaskUploadInitVO; created: TaskCreateVO }> {
    const init = await this.initUpload({
      taskCode: input.taskCode,
      originalName: input.filename,
      contentType:
        input.contentType ??
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      fileSize: input.buffer.byteLength,
    });

    const partSize = Math.max(1, Number(init.partSize) || input.buffer.byteLength);
    const totalParts = Math.max(1, Number(init.totalParts) || 1);

    if (init.uploadMode === 'SERVER_PROXY') {
      for (let partNumber = 1; partNumber <= totalParts; partNumber += 1) {
        const start = (partNumber - 1) * partSize;
        const end = Math.min(input.buffer.byteLength, start + partSize);
        await this.uploadProxyPart(init.uploadToken, partNumber, input.buffer.subarray(start, end));
      }
    } else if (init.uploadMode === 'PRESIGNED_SINGLE') {
      if (!init.uploadUrl) {
        throw new Error('PRESIGNED_SINGLE 模式缺少 uploadUrl');
      }
      await this.uploadPresignedPut(init.uploadUrl, input.buffer, init.uploadHeaders);
    } else if (init.uploadMode === 'PRESIGNED_MULTIPART') {
      const partUrls = init.partUrls ?? [];
      expect(partUrls.length, 'PRESIGNED_MULTIPART 分片直传地址数量不一致').toBe(totalParts);
      for (const part of partUrls) {
        const start = (part.partNumber - 1) * partSize;
        const end = Math.min(input.buffer.byteLength, start + partSize);
        await this.uploadPresignedPut(
          part.uploadUrl,
          input.buffer.subarray(start, end),
          part.headers,
        );
      }
    }

    const created = await this.createTask({
      taskCode: input.taskCode,
      taskName: input.taskName,
      params: input.params,
      uploadToken: init.uploadToken,
    });
    return { init, created };
  }

  /**
   * 分页查询个人自服务异步任务列表（校验零 `paramsJson` 泄漏）。
   */
  async pageMyTasks(query: MyTaskPageQuery = {}): Promise<PageResult<TaskItemVO>> {
    const { data } = await this.callWithRawEnvelope<PageResult<TaskItemVO>>(
      'GET',
      '/admin/ext/task-center/my/tasks/page',
      {
        current: query.current ?? 1,
        size: query.size ?? 10,
        taskCode: query.taskCode,
        taskType: query.taskType,
        status: query.status,
        keyword: query.keyword,
        beginTime: query.beginTime,
        endTime: query.endTime,
      },
    );
    return data;
  }

  /**
   * 获取顶栏抽屉个人近期任务概览（进行中计数 + 最多 20 条记录）。
   */
  async recentMyTasks(limit?: number): Promise<TaskRecentOverviewVO> {
    const { data } = await this.callWithRawEnvelope<TaskRecentOverviewVO>(
      'GET',
      '/admin/ext/task-center/my/tasks/recent',
      { limit },
    );
    return data;
  }

  /**
   * 获取个人单条任务详情，同时返回原始 JSON 信封用于零 `paramsJson` 审计。
   */
  async getMyTaskDetail(taskId: string): Promise<{
    data: TaskDetailVO;
    raw: ResultEnvelope<TaskDetailVO>;
  }> {
    return this.callWithRawEnvelope<TaskDetailVO>(
      'GET',
      `/admin/ext/task-center/my/tasks/${encodeURIComponent(taskId)}`,
    );
  }

  /**
   * 取消本人名下未决任务。
   */
  async cancelMyTask(taskId: string): Promise<void> {
    await this.client.call<void>(
      'POST',
      `/admin/ext/task-center/my/tasks/${encodeURIComponent(taskId)}/cancel`,
    );
  }

  /**
   * 现签 5 分钟产物下载短链。
   */
  async getMyDownloadUrl(taskId: string): Promise<TaskDownloadUrlVO> {
    return this.client.call<TaskDownloadUrlVO>(
      'GET',
      `/admin/ext/task-center/my/tasks/${encodeURIComponent(taskId)}/download-url`,
    );
  }

  /**
   * 拉取预签名短链下载产物字节流并验证响应头含 `Content-Disposition: attachment`。
   */
  async downloadArtifactBuffer(taskId: string): Promise<{
    meta: TaskDownloadUrlVO;
    contentDisposition: string;
    buffer: Buffer;
  }> {
    const meta = await this.getMyDownloadUrl(taskId);
    expect(meta.url, `任务 ${taskId} 应返回非空下载短链`).toBeTruthy();

    const targetUrl = this.resolveTargetUrl(meta.url);
    const resp = await this.request.fetch(targetUrl, {
      method: 'GET',
      timeout: HTTP_TIMEOUT_MS,
    });
    expect(
      resp.status(),
      `GET 任务 ${taskId} 产物短链 (${targetUrl}) 预期 HTTP 200，实际=${resp.status()}`,
    ).toBe(200);
    const contentDisposition = resp.headers()['content-disposition'] ?? '';
    expect(
      contentDisposition.toLowerCase(),
      `任务 ${taskId} 下载响应头必须强制 attachment 处置`,
    ).toContain('attachment');
    const buffer = await resp.body();
    expect(buffer.byteLength, `任务 ${taskId} 产物文件字节大小不得为空`).toBeGreaterThan(0);
    return { meta, contentDisposition, buffer };
  }

  /**
   * 对已达终态的本人只读任务发起不可变重跑。
   */
  async rerunMyTask(taskId: string): Promise<TaskCreateVO> {
    return this.client.call<TaskCreateVO>(
      'POST',
      `/admin/ext/task-center/my/tasks/${encodeURIComponent(taskId)}/rerun`,
    );
  }

  /**
   * 轮询个人任务详情直至进入不可逆终态（`SUCCESS` / `PARTIAL_SUCCESS` / `FAILED` / `CANCELLED`）。
   */
  async waitForMyTaskTerminal(taskId: string, timeoutMs = 90_000): Promise<TaskDetailVO> {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() <= deadline) {
      const { data } = await this.getMyTaskDetail(taskId);
      if (TERMINAL_TASK_STATUSES.has(data.status)) {
        return data;
      }
      await new Promise((resolve) => setTimeout(resolve, 400));
    }
    throw new Error(`轮询异步任务终态超时 (${timeoutMs}ms): taskId=${taskId}`);
  }

  /**
   * 分页查询当前工作租户全租户只读治理任务列表（需 `ext:task-center:manage`）。
   */
  async pageManageTasks(query: ManageTaskPageQuery = {}): Promise<{
    data: PageResult<TaskItemVO>;
    raw: ResultEnvelope<PageResult<TaskItemVO>>;
  }> {
    return this.callWithRawEnvelope<PageResult<TaskItemVO>>(
      'GET',
      '/admin/ext/task-center/manage/tasks/page',
      {
        current: query.current ?? 1,
        size: query.size ?? 10,
        taskCode: query.taskCode,
        taskType: query.taskType,
        status: query.status,
        operatorUsername: query.operatorUsername,
        beginTime: query.beginTime,
        endTime: query.endTime,
      },
    );
  }

  /**
   * 获取全租户只读治理单条任务详情。
   */
  async getManageTaskDetail(taskId: string): Promise<{
    data: TaskDetailVO;
    raw: ResultEnvelope<TaskDetailVO>;
  }> {
    return this.callWithRawEnvelope<TaskDetailVO>(
      'GET',
      `/admin/ext/task-center/manage/tasks/${encodeURIComponent(taskId)}`,
    );
  }

  /**
   * 全租户只读治理强制取消当前工作租户内未决任务。
   */
  async forceCancelManageTask(taskId: string, reason?: string): Promise<void> {
    await this.client.call<void>(
      'POST',
      `/admin/ext/task-center/manage/tasks/${encodeURIComponent(taskId)}/cancel`,
      {
        data: reason !== undefined ? { reason } : {},
      },
    );
  }

  /**
   * 执行 `/my/**` 负向越权或禁止重跑契约校验（断言命中预期状态码/业务码）。
   */
  async expectMyTaskError(
    method: 'GET' | 'POST',
    subPath: string,
    expectedCodes: number[],
    data?: unknown,
  ): Promise<ResultEnvelope<unknown>> {
    const cleanSub = subPath.startsWith('/') ? subPath : `/${subPath}`;
    return this.client.callExpectBizError(
      method,
      `/admin/ext/task-center/my${cleanSub}`,
      expectedCodes,
      data !== undefined ? { data } : {},
    );
  }

  /**
   * 执行 `/manage/**` 负向权限或跨租户隔离校验（断言命中预期状态码/业务码）。
   */
  async expectManageTaskError(
    method: 'GET' | 'POST',
    subPath: string,
    expectedCodes: number[],
    data?: unknown,
  ): Promise<ResultEnvelope<unknown>> {
    const cleanSub = subPath.startsWith('/') ? subPath : `/${subPath}`;
    return this.client.callExpectBizError(
      method,
      `/admin/ext/task-center/manage${cleanSub}`,
      expectedCodes,
      data !== undefined ? { data } : {},
    );
  }
}
