import { expect, type APIRequestContext } from '@playwright/test';
import type { PageResult, ResultEnvelope, SolidApiClient } from './api-client';
import type {
  WorkflowDefinitionPayload,
  WorkflowGraphLike,
} from '../core/ext-workflow-rules';

/**
 * `ext-workflow` 轻量审批工作流强类型黑盒 REST 客户端（对齐后端 5 控制器 40 端点）：
 * 全部雪花主外键与 `tenantId` 均严格声明为 `string`，内置三模受控附件上传调度与现签下载辅助。
 *
 * @author Ateng
 * @since 2026-12-15
 */

export type WorkflowUploadMode = 'PRESIGNED_SINGLE' | 'PRESIGNED_MULTIPART' | 'SERVER_PROXY';

export interface WorkflowServiceHandlerVO {
  handlerKey: string;
  displayName: string;
  description?: string;
}

export interface WorkflowPresetVO {
  presetKey: string;
  suggestedKey: string;
  name: string;
  category: string;
  description?: string;
  graph: WorkflowGraphLike;
  formSchema: Record<string, unknown>;
  fieldPermissions: Record<string, Record<string, 'EDITABLE' | 'READONLY' | 'REQUIRED' | 'HIDDEN'>>;
  policy?: Record<string, unknown>;
}

export interface WorkflowDefinitionVO {
  id: string;
  tenantId: string;
  processKey: string;
  name: string;
  category?: string;
  status: 'DRAFT' | 'PUBLISHED' | 'SUSPENDED';
  latestVersion?: number | null;
  publishedVersion?: number | null;
  spelEnabled: boolean;
  draftGraph?: WorkflowGraphLike | null;
  draftFormSchema?: Record<string, unknown>;
  draftFieldPermissions?: Record<string, Record<string, 'EDITABLE' | 'READONLY' | 'REQUIRED' | 'HIDDEN'>>;
  draftPolicy?: Record<string, unknown> | null;
}

export interface WorkflowDefinitionVersionVO {
  id: string;
  tenantId: string;
  processDefId: string;
  processKey: string;
  name: string;
  versionNo: number;
  spelEnabled: boolean;
  graph: WorkflowGraphLike;
  formSchema: Record<string, unknown>;
  fieldPermissions: Record<string, Record<string, 'EDITABLE' | 'READONLY' | 'REQUIRED' | 'HIDDEN'>>;
  policy?: Record<string, unknown> | null;
}

export interface WorkflowValidationVO {
  valid: boolean;
  issues: Array<{
    code?: number;
    errorKey?: string;
    message: string;
    path?: string;
  }>;
}

export interface WorkflowAvailableDefinitionVO {
  processKey: string;
  name: string;
  category?: string;
  versionNo: number;
  graph: WorkflowGraphLike;
  formSchema: Record<string, unknown>;
  startFieldPermissions: Record<string, string>;
  starterSelectableNodes: Array<{
    nodeId: string;
    nodeName: string;
    candidateType?: string | null;
    candidateIds: string[];
    multiple: boolean;
  }>;
}

export interface WorkflowInstanceVO {
  id: string;
  tenantId: string;
  processDefId: string;
  processKey: string;
  processName?: string | null;
  versionNo: number;
  title: string;
  status: 'RUNNING' | 'APPROVED' | 'REJECTED' | 'RETURNED' | 'TERMINATED' | 'WITHDRAWN';
  starterId: string;
  starterName?: string | null;
  formData: Record<string, unknown>;
  variables: Record<string, unknown>;
  startTime?: string;
  endTime?: string | null;
}

export interface WorkflowTaskVO {
  id: string;
  tenantId: string;
  instanceId: string;
  tokenId?: string | null;
  nodeId: string;
  nodeName?: string | null;
  processKey?: string | null;
  title?: string | null;
  assigneeId: string;
  assigneeName?: string | null;
  assigneeInactive: boolean;
  status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'RETURNED' | 'CANCELLED';
  quickApproveAllowed?: boolean;
}

export interface WorkflowBatchApproveItemVO {
  taskId: string;
  instanceId?: string | null;
  success: boolean;
  code: number;
  message: string;
  instanceStatus?: string | null;
}

export interface WorkflowBatchApproveResultVO {
  totalCount: number;
  successCount: number;
  failCount: number;
  items: WorkflowBatchApproveItemVO[];
}

export interface WorkflowApprovalPhraseVO {
  id: string;
  content: string;
  sort: number;
  createTime?: string;
  updateTime?: string;
}

export interface WorkflowApprovalPhraseListVO {
  builtInPhrases: string[];
  customPhrases: WorkflowApprovalPhraseVO[];
}

export interface WorkflowTaskHistoryVO {
  id: string;
  tenantId: string;
  instanceId: string;
  taskId?: string | null;
  nodeId?: string | null;
  nodeName?: string | null;
  actionType: string;
  operatorId?: string | null;
  operatorName?: string | null;
  targetNodeId?: string | null;
  targetUserId?: string | null;
  comment?: string | null;
}

export interface WorkflowInstanceDetailVO {
  instance: WorkflowInstanceVO;
  graph: WorkflowGraphLike;
  formSchema: Record<string, unknown>;
  effectiveFieldPermissions: Record<string, string>;
  histories: WorkflowTaskHistoryVO[];
  pendingTasks: WorkflowTaskVO[];
  nodeStatusMap: Record<string, string>;
  viewMode: 'PERSONAL' | 'MONITOR' | (string & {});
  canWithdraw: boolean;
  canResubmit: boolean;
  canIntervene: boolean;
}

export interface WorkflowTaskDetailVO {
  task: WorkflowTaskVO;
  instance: WorkflowInstanceVO;
  graph: WorkflowGraphLike;
  formSchema: Record<string, unknown>;
  fieldPermissions: Record<string, string>;
  histories: WorkflowTaskHistoryVO[];
  nodeStatusMap: Record<string, string>;
  availableActions: {
    approve: boolean;
    reject: boolean;
    returnTask: boolean;
    returnScope?: string | null;
    transfer: boolean;
    cc: boolean;
  };
}

export interface WorkflowCcRecordVO {
  id: string;
  tenantId: string;
  instanceId: string;
  taskId?: string | null;
  nodeId?: string | null;
  title?: string | null;
  senderId?: string | null;
  receiverId: string;
  readStatus: 'READ' | 'UNREAD';
  comment?: string | null;
}

export interface WorkflowWorkbenchCountsVO {
  todoCount: number;
  unreadCcCount: number;
  returnedCount: number;
}

export interface WorkflowAttachmentInitVO {
  uploadToken: string;
  uploadMode: WorkflowUploadMode;
  partSize: number;
  totalParts: number;
  uploadUrl?: string | null;
  uploadHeaders?: Record<string, string>;
  partUrls?: Array<{
    partNumber: number;
    uploadUrl: string;
    headers?: Record<string, string>;
  }>;
  expireAt: string;
}

export interface WorkflowAttachmentVO {
  fileId: string;
  fileName: string;
  fileSize: number;
  contentType: string;
}

export interface WorkflowAttachmentDownloadVO {
  fileId: string;
  fileName: string;
  fileSize: number;
  contentType: string;
  downloadUrl: string;
  expireAt: string;
}

export interface WorkflowRecipientOptionsVO {
  departments: Array<{ id: string; deptName: string; parentId: string; leaderUserId?: string | null }>;
  roles: Array<{ id: string; roleName: string; roleKey: string }>;
  users: Array<{ userId: string; username: string; nickname: string; deptId?: string | null }>;
}

const WORKFLOW_BASE = '/admin/ext/workflow';
const HTTP_TIMEOUT_MS = 45_000;

export class ExtWorkflowApiClient {
  private readonly cleanBaseUrl: string;

  /**
   * 构造 `ext-workflow` 强类型 API 客户端。
   *
   * @param client  已绑定鉴权令牌与工作租户的 {@link SolidApiClient}
   * @param request 底层 HTTP 上下文（用于原始二进制分片上传与对象存储预签名直传/下载）
   * @param baseUrl 单体或 Cloud 网关基址
   * @param auth    当前会话令牌与工作租户（用于 `SERVER_PROXY` PUT 上传）
   */
  constructor(
    private readonly client: SolidApiClient,
    private readonly request: APIRequestContext,
    baseUrl: string,
    private readonly auth?: { token: string; tenantId?: string },
  ) {
    this.cleanBaseUrl = baseUrl.replace(/\/+$/, '');
  }

  private resolveTargetUrl(targetUrl: string): string {
    if (targetUrl.startsWith('http://') || targetUrl.startsWith('https://')) {
      return targetUrl;
    }
    return `${this.cleanBaseUrl}${targetUrl.startsWith('/') ? targetUrl : `/${targetUrl}`}`;
  }

  /**
   * 派生绑定新身份与工作租户的客户端实例。
   */
  withAuth(token: string, tenantId?: string): ExtWorkflowApiClient {
    return new ExtWorkflowApiClient(
      this.client.withAuth(token, tenantId),
      this.request,
      this.cleanBaseUrl,
      { token, tenantId },
    );
  }

  /**
   * 切换工作租户头（用于超管跨租户观察态校验）。
   */
  withTenant(tenantId: string): ExtWorkflowApiClient {
    return new ExtWorkflowApiClient(
      this.client.withTenant(tenantId),
      this.request,
      this.cleanBaseUrl,
      { token: this.auth?.token ?? '', tenantId },
    );
  }

  /**
   * 发起预期失败的工作流请求并断言返回指定业务错误码（兼容 HTTP 4xx/5xx 与 Result 信封）。
   */
  async expectBizError(
    method: 'GET' | 'POST' | 'PUT' | 'DELETE',
    endpoint: string,
    expectedCodes: number[],
    options?: {
      data?: unknown;
      params?: Record<string, string | number | boolean | undefined>;
    },
  ): Promise<ResultEnvelope<unknown>> {
    return this.client.callExpectBizError(method, endpoint, expectedCodes, options);
  }

  // ---------- 流程定义治理与通用选项（13 端点） ----------

  async listServiceHandlers(): Promise<WorkflowServiceHandlerVO[]> {
    return (await this.client.call<WorkflowServiceHandlerVO[]>('GET', `${WORKFLOW_BASE}/service-handlers`)) ?? [];
  }

  async listPresets(): Promise<WorkflowPresetVO[]> {
    return (await this.client.call<WorkflowPresetVO[]>('GET', `${WORKFLOW_BASE}/definitions/presets`)) ?? [];
  }

  async pageDefinitions(params?: Record<string, string | number | undefined>): Promise<PageResult<WorkflowDefinitionVO>> {
    return this.client.call<PageResult<WorkflowDefinitionVO>>('GET', `${WORKFLOW_BASE}/definitions/page`, {
      params,
    });
  }

  async getDefinition(processKey: string): Promise<WorkflowDefinitionVO> {
    return this.client.call<WorkflowDefinitionVO>(
      'GET',
      `${WORKFLOW_BASE}/definitions/${encodeURIComponent(processKey)}`,
    );
  }

  async listVersions(processKey: string): Promise<WorkflowDefinitionVersionVO[]> {
    return (
      (await this.client.call<WorkflowDefinitionVersionVO[]>(
        'GET',
        `${WORKFLOW_BASE}/definitions/${encodeURIComponent(processKey)}/versions`,
      )) ?? []
    );
  }

  async getVersionDetail(processKey: string, versionNo: number): Promise<WorkflowDefinitionVersionVO> {
    return this.client.call<WorkflowDefinitionVersionVO>(
      'GET',
      `${WORKFLOW_BASE}/definitions/${encodeURIComponent(processKey)}/versions/${versionNo}`,
    );
  }

  async validateDefinition(payload: Partial<WorkflowDefinitionPayload>): Promise<WorkflowValidationVO> {
    return this.client.call<WorkflowValidationVO>('POST', `${WORKFLOW_BASE}/definitions/validate`, {
      data: payload,
    });
  }

  async saveDraft(payload: WorkflowDefinitionPayload): Promise<WorkflowDefinitionVO> {
    return this.client.call<WorkflowDefinitionVO>('POST', `${WORKFLOW_BASE}/definitions/draft`, {
      data: payload,
    });
  }

  async publishDefinition(processKey: string): Promise<WorkflowDefinitionVersionVO> {
    return this.client.call<WorkflowDefinitionVersionVO>(
      'POST',
      `${WORKFLOW_BASE}/definitions/${encodeURIComponent(processKey)}/publish`,
    );
  }

  async suspendDefinition(processKey: string): Promise<WorkflowDefinitionVO> {
    return this.client.call<WorkflowDefinitionVO>(
      'PUT',
      `${WORKFLOW_BASE}/definitions/${encodeURIComponent(processKey)}/suspend`,
    );
  }

  async resumeDefinition(processKey: string): Promise<WorkflowDefinitionVO> {
    return this.client.call<WorkflowDefinitionVO>(
      'PUT',
      `${WORKFLOW_BASE}/definitions/${encodeURIComponent(processKey)}/resume`,
    );
  }

  async deleteDefinition(processKey: string): Promise<void> {
    await this.client.call<void>('DELETE', `${WORKFLOW_BASE}/definitions/${encodeURIComponent(processKey)}`);
  }

  async getRecipientOptions(params?: { keyword?: string; limit?: number }): Promise<WorkflowRecipientOptionsVO> {
    return this.client.call<WorkflowRecipientOptionsVO>('GET', `${WORKFLOW_BASE}/recipients/options`, { params });
  }

  // ---------- 发起申请与个人视角实例（6 端点） ----------

  async listAvailableDefinitions(): Promise<WorkflowAvailableDefinitionVO[]> {
    return (await this.client.call<WorkflowAvailableDefinitionVO[]>('GET', `${WORKFLOW_BASE}/definitions/available`)) ?? [];
  }

  async startInstance(input: {
    processKey: string;
    title?: string;
    bizType?: string;
    bizKey?: string;
    formData?: Record<string, unknown>;
    variables?: Record<string, unknown>;
    starterSelectedAssignees?: Record<string, string[]>;
    ccUserIds?: string[];
    comment?: string;
  }): Promise<WorkflowInstanceVO> {
    return this.client.call<WorkflowInstanceVO>('POST', `${WORKFLOW_BASE}/instances/start`, {
      data: input,
    });
  }

  async resubmitInstance(
    instanceId: string,
    input: {
      formData?: Record<string, unknown>;
      variables?: Record<string, unknown>;
      starterSelectedAssignees?: Record<string, string[]>;
      comment?: string;
    },
  ): Promise<WorkflowInstanceVO> {
    return this.client.call<WorkflowInstanceVO>(
      'POST',
      `${WORKFLOW_BASE}/instances/${encodeURIComponent(instanceId)}/resubmit`,
      { data: input },
    );
  }

  async withdrawInstance(instanceId: string, comment?: string): Promise<WorkflowInstanceVO> {
    return this.client.call<WorkflowInstanceVO>(
      'POST',
      `${WORKFLOW_BASE}/instances/${encodeURIComponent(instanceId)}/withdraw`,
      { data: comment ? { comment } : {} },
    );
  }

  async pageMyStarted(params?: Record<string, string | number | undefined>): Promise<PageResult<WorkflowInstanceVO>> {
    return this.client.call<PageResult<WorkflowInstanceVO>>('GET', `${WORKFLOW_BASE}/instances/my-started/page`, {
      params,
    });
  }

  async getInstanceDetail(instanceId: string): Promise<WorkflowInstanceDetailVO> {
    return this.client.call<WorkflowInstanceDetailVO>(
      'GET',
      `${WORKFLOW_BASE}/instances/${encodeURIComponent(instanceId)}`,
    );
  }

  // ---------- 审批工作台（13 端点） ----------

  async pageTodoTasks(params?: Record<string, string | number | undefined>): Promise<PageResult<WorkflowTaskVO>> {
    return this.client.call<PageResult<WorkflowTaskVO>>('GET', `${WORKFLOW_BASE}/tasks/todo/page`, { params });
  }

  async pageDoneTasks(params?: Record<string, string | number | undefined>): Promise<PageResult<WorkflowTaskVO>> {
    return this.client.call<PageResult<WorkflowTaskVO>>('GET', `${WORKFLOW_BASE}/tasks/done/page`, { params });
  }

  async getWorkbenchCounts(): Promise<WorkflowWorkbenchCountsVO> {
    return this.client.call<WorkflowWorkbenchCountsVO>('GET', `${WORKFLOW_BASE}/tasks/workbench-counts`);
  }

  async getTaskDetail(taskId: string): Promise<WorkflowTaskDetailVO> {
    return this.client.call<WorkflowTaskDetailVO>('GET', `${WORKFLOW_BASE}/tasks/${encodeURIComponent(taskId)}`);
  }

  async approveTask(
    taskId: string,
    input?: { comment?: string; formData?: Record<string, unknown>; ccUserIds?: string[] },
  ): Promise<WorkflowInstanceVO> {
    return this.client.call<WorkflowInstanceVO>('POST', `${WORKFLOW_BASE}/tasks/${encodeURIComponent(taskId)}/approve`, {
      data: input ?? {},
    });
  }

  async rejectTask(taskId: string, input?: { comment?: string; ccUserIds?: string[] }): Promise<WorkflowInstanceVO> {
    return this.client.call<WorkflowInstanceVO>('POST', `${WORKFLOW_BASE}/tasks/${encodeURIComponent(taskId)}/reject`, {
      data: input ?? {},
    });
  }

  async getReturnableNodes(taskId: string): Promise<Array<{ nodeId: string; nodeName: string; nodeType: string }>> {
    return (
      (await this.client.call<Array<{ nodeId: string; nodeName: string; nodeType: string }>>(
        'GET',
        `${WORKFLOW_BASE}/tasks/${encodeURIComponent(taskId)}/returnable-nodes`,
      )) ?? []
    );
  }

  async returnTask(
    taskId: string,
    input: { targetNodeId: string; comment?: string; ccUserIds?: string[] },
  ): Promise<WorkflowInstanceVO> {
    return this.client.call<WorkflowInstanceVO>('POST', `${WORKFLOW_BASE}/tasks/${encodeURIComponent(taskId)}/return`, {
      data: input,
    });
  }

  async transferTask(
    taskId: string,
    input: { targetUserId: string; comment?: string; ccUserIds?: string[] },
  ): Promise<WorkflowTaskVO> {
    return this.client.call<WorkflowTaskVO>('POST', `${WORKFLOW_BASE}/tasks/${encodeURIComponent(taskId)}/transfer`, {
      data: input,
    });
  }

  async ccInstance(
    instanceId: string,
    input: { receiverIds: string[]; taskId?: string; comment?: string },
  ): Promise<void> {
    await this.client.call<void>('POST', `${WORKFLOW_BASE}/instances/${encodeURIComponent(instanceId)}/cc`, {
      data: input,
    });
  }

  async pageCc(params?: Record<string, string | number | undefined>): Promise<PageResult<WorkflowCcRecordVO>> {
    return this.client.call<PageResult<WorkflowCcRecordVO>>('GET', `${WORKFLOW_BASE}/cc/page`, { params });
  }

  async markCcRead(ccId: string): Promise<void> {
    await this.client.call<void>('PUT', `${WORKFLOW_BASE}/cc/${encodeURIComponent(ccId)}/read`);
  }

  async markCcReadBatch(ccIds: string[]): Promise<number> {
    return this.client.call<number>('PUT', `${WORKFLOW_BASE}/cc/read-batch`, { data: { ccIds } });
  }

  // ---------- 桌面协同快捷批量同意与个人常用审批语（5 端点） ----------

  async batchApproveTasks(input: {
    taskIds: string[];
    comment?: string;
  }): Promise<WorkflowBatchApproveResultVO> {
    return this.client.call<WorkflowBatchApproveResultVO>(
      'POST',
      `${WORKFLOW_BASE}/tasks/batch-approve`,
      { data: input },
    );
  }

  async batchApproveTasksExpectError(
    input: { taskIds: string[]; comment?: string },
    expectedCodes: number[],
  ): Promise<ResultEnvelope<unknown>> {
    return this.client.callExpectBizError(
      'POST',
      `${WORKFLOW_BASE}/tasks/batch-approve`,
      expectedCodes,
      { data: input },
    );
  }

  async listApprovalPhrases(): Promise<WorkflowApprovalPhraseListVO> {
    return this.client.call<WorkflowApprovalPhraseListVO>('GET', `${WORKFLOW_BASE}/phrases`);
  }

  async createApprovalPhrase(input: {
    content: string;
    sort?: number;
  }): Promise<WorkflowApprovalPhraseVO> {
    return this.client.call<WorkflowApprovalPhraseVO>('POST', `${WORKFLOW_BASE}/phrases`, {
      data: input,
    });
  }

  async createApprovalPhraseExpectError(
    input: { content: string; sort?: number },
    expectedCodes: number[],
  ): Promise<ResultEnvelope<unknown>> {
    return this.client.callExpectBizError('POST', `${WORKFLOW_BASE}/phrases`, expectedCodes, {
      data: input,
    });
  }

  async updateApprovalPhrase(
    id: string,
    input: { content: string; sort?: number },
  ): Promise<WorkflowApprovalPhraseVO> {
    return this.client.call<WorkflowApprovalPhraseVO>(
      'PUT',
      `${WORKFLOW_BASE}/phrases/${encodeURIComponent(id)}`,
      { data: input },
    );
  }

  async updateApprovalPhraseExpectError(
    id: string,
    input: { content: string; sort?: number },
    expectedCodes: number[],
  ): Promise<ResultEnvelope<unknown>> {
    return this.client.callExpectBizError(
      'PUT',
      `${WORKFLOW_BASE}/phrases/${encodeURIComponent(id)}`,
      expectedCodes,
      { data: input },
    );
  }

  async deleteApprovalPhrase(id: string): Promise<void> {
    await this.client.call<void>('DELETE', `${WORKFLOW_BASE}/phrases/${encodeURIComponent(id)}`);
  }

  async deleteApprovalPhraseExpectError(
    id: string,
    expectedCodes: number[],
  ): Promise<ResultEnvelope<unknown>> {
    return this.client.callExpectBizError(
      'DELETE',
      `${WORKFLOW_BASE}/phrases/${encodeURIComponent(id)}`,
      expectedCodes,
    );
  }

  // ---------- 实例监控与特权干预（4 端点） ----------

  async pageManageInstances(params?: Record<string, string | number | undefined>): Promise<PageResult<WorkflowInstanceVO>> {
    return this.client.call<PageResult<WorkflowInstanceVO>>('GET', `${WORKFLOW_BASE}/manage/instances/page`, {
      params,
    });
  }

  async getManageInstanceDetail(instanceId: string): Promise<WorkflowInstanceDetailVO> {
    return this.client.call<WorkflowInstanceDetailVO>(
      'GET',
      `${WORKFLOW_BASE}/manage/instances/${encodeURIComponent(instanceId)}`,
    );
  }

  async reassignManageTask(
    taskId: string,
    input: { targetUserId: string; reason?: string },
  ): Promise<WorkflowTaskVO> {
    return this.client.call<WorkflowTaskVO>(
      'POST',
      `${WORKFLOW_BASE}/manage/tasks/${encodeURIComponent(taskId)}/reassign`,
      { data: input },
    );
  }

  async terminateManageInstance(instanceId: string, reason?: string): Promise<WorkflowInstanceVO> {
    return this.client.call<WorkflowInstanceVO>(
      'POST',
      `${WORKFLOW_BASE}/manage/instances/${encodeURIComponent(instanceId)}/terminate`,
      { data: reason !== undefined ? { reason } : {} },
    );
  }

  // ---------- 受控审批附件三模上传与现签下载（4 端点） ----------

  async initAttachmentUpload(input: {
    fileName: string;
    fileSize: number;
    contentType?: string;
  }): Promise<WorkflowAttachmentInitVO> {
    return this.client.call<WorkflowAttachmentInitVO>('POST', `${WORKFLOW_BASE}/attachments/upload-init`, {
      data: input,
    });
  }

  async uploadAttachmentProxyPart(uploadToken: string, partNumber: number, chunk: Buffer): Promise<void> {
    const headers: Record<string, string> = { 'Content-Type': 'application/octet-stream' };
    if (this.auth?.token) {
      headers['satoken-admin'] = this.auth.token;
    }
    if (this.auth?.tenantId !== undefined) {
      headers['X-Tenant-Id'] = this.auth.tenantId;
    }
    const endpoint = `${WORKFLOW_BASE}/attachments/upload-parts/${encodeURIComponent(uploadToken)}/${partNumber}`;
    const resp = await this.request.fetch(`${this.cleanBaseUrl}${endpoint}`, {
      method: 'PUT',
      headers,
      data: chunk,
      timeout: HTTP_TIMEOUT_MS,
    });
    expect(resp.status(), `PUT ${endpoint} 预期 HTTP 200`).toBe(200);
    const envelope = (await resp.json()) as ResultEnvelope<void>;
    expect(envelope.code, `工作流附件分片上传失败: ${envelope.msg}`).toBe(200);
  }

  async completeAttachmentUpload(uploadToken: string): Promise<WorkflowAttachmentVO> {
    return this.client.call<WorkflowAttachmentVO>('POST', `${WORKFLOW_BASE}/attachments/upload-complete`, {
      data: { uploadToken },
    });
  }

  async getAttachmentDownloadUrl(fileId: string): Promise<WorkflowAttachmentDownloadVO> {
    return this.client.call<WorkflowAttachmentDownloadVO>(
      'GET',
      `${WORKFLOW_BASE}/attachments/${encodeURIComponent(fileId)}/download-url`,
    );
  }

  /**
   * 按服务端裁决自动完成 `PRESIGNED_SINGLE` / `PRESIGNED_MULTIPART` / `SERVER_PROXY` 三模上传闭环。
   */
  async uploadAttachmentAuto(
    fileName: string,
    contentType: string,
    payload: Buffer,
  ): Promise<WorkflowAttachmentVO> {
    const init = await this.initAttachmentUpload({
      fileName,
      contentType,
      fileSize: payload.byteLength,
    });
    if (init.uploadMode === 'PRESIGNED_SINGLE' && init.uploadUrl) {
      const putResp = await this.request.fetch(this.resolveTargetUrl(init.uploadUrl), {
        method: 'PUT',
        headers: {
          ...(init.uploadHeaders ?? {}),
          ...(init.uploadHeaders?.['Content-Type'] ? {} : { 'Content-Type': contentType }),
        },
        data: payload,
        timeout: HTTP_TIMEOUT_MS,
      });
      expect(putResp.status(), `预签名直传失败: HTTP=${putResp.status()}`).toBeLessThan(300);
    } else if (init.uploadMode === 'PRESIGNED_MULTIPART' && (init.partUrls?.length ?? 0) > 0) {
      const partSize = init.partSize > 0 ? init.partSize : payload.byteLength;
      for (const part of init.partUrls ?? []) {
        const start = (part.partNumber - 1) * partSize;
        const slice = payload.subarray(start, Math.min(start + partSize, payload.byteLength));
        const partResp = await this.request.fetch(this.resolveTargetUrl(part.uploadUrl), {
          method: 'PUT',
          headers: part.headers ?? {},
          data: slice,
          timeout: HTTP_TIMEOUT_MS,
        });
        expect(partResp.status(), `分片预签名直传失败: HTTP=${partResp.status()}`).toBeLessThan(300);
      }
    } else {
      const partSize = init.partSize > 0 ? init.partSize : payload.byteLength;
      const totalParts = Math.max(1, init.totalParts || 1);
      for (let partNo = 1; partNo <= totalParts; partNo += 1) {
        const start = (partNo - 1) * partSize;
        const slice = payload.subarray(start, Math.min(start + partSize, payload.byteLength));
        await this.uploadAttachmentProxyPart(init.uploadToken, partNo, slice);
      }
    }
    return this.completeAttachmentUpload(init.uploadToken);
  }

  /**
   * 现签下载受控附件并返回原始字节与元信息。
   */
  async downloadAttachmentBytes(fileId: string): Promise<{ meta: WorkflowAttachmentDownloadVO; bytes: Buffer }> {
    const meta = await this.getAttachmentDownloadUrl(fileId);
    const resp = await this.request.fetch(this.resolveTargetUrl(meta.downloadUrl), {
      method: 'GET',
      timeout: HTTP_TIMEOUT_MS,
    });
    expect(resp.status(), `下载审批附件短链失败: HTTP=${resp.status()}`).toBe(200);
    return { meta, bytes: Buffer.from(await resp.body()) };
  }
}

/**
 * 通过标准系统管理接口 `PUT /admin/system/dept` 设置或清空部门负责人（零服务端测试后门）。
 */
export async function updateDeptLeader(
  api: SolidApiClient,
  input: {
    id: string;
    parentId: string;
    deptName: string;
    leaderUserId: string | null;
    sort?: number;
  },
): Promise<void> {
  await api.call<void>('PUT', '/admin/system/dept', {
    data: {
      id: input.id,
      parentId: input.parentId,
      deptName: input.deptName,
      sort: input.sort ?? 10,
      status: 0,
      leaderUserId: input.leaderUserId,
    },
  });
}
