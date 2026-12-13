import type { PageResult, ResultEnvelope, SolidApiClient } from './api-client';

/**
 * 强类型多通道消息中心（`/admin/ext/message/**`）管理端 API 客户端：
 * 1:1 映射渠道配置、模板管理与权威预览、零 PII 内部选人、手动发信/试发、发送台账与不可变重发接口，
 * 并内置预期业务拦截异常与原始 JSON 载荷抓取能力供黑盒安全断言使用。
 *
 * @author Ateng
 * @since 2026-12-13
 */

export type MessageChannelType = 'WECOM' | 'DINGTALK' | 'FEISHU' | 'SMS' | 'EMAIL';
export type MessageContentType = 'TEXT' | 'MARKDOWN' | 'CARD' | 'HTML';
export type MessageLogStatus = 'SUCCESS' | 'FAILED';
export type MessageSendStatus = 'SUCCESS' | 'PARTIAL_SUCCESS' | 'FAILED' | 'SKIPPED';
export type MessageBinaryFlag = 0 | 1;
export type EmailAuthMode = 'AUTO' | 'PASSWORD' | 'XOAUTH2' | 'NONE';

export interface MessageChannelPublicConfig {
  permitsPerMinute?: number | null;
  burstPermitsPerSecond?: number | null;
  connectTimeoutMs?: number | null;
  readTimeoutMs?: number | null;
  supplier?: string | null;
  providerCode?: string | null;
  accessKeyId?: string | null;
  signName?: string | null;
  signId?: string | null;
  extCode?: string | null;
  appId?: string | null;
  region?: string | null;
  endpoint?: string | null;
  defaultTemplateId?: string | null;
  statusCallback?: string | null;
  dailyQuota?: number | null;
  host?: string | null;
  port?: number | null;
  username?: string | null;
  authMode?: EmailAuthMode | string | null;
  protocol?: string | null;
  ssl?: boolean | null;
  starttls?: boolean | null;
  sslTrust?: string | null;
  defaultFrom?: string | null;
  defaultFromName?: string | null;
  archiveBcc?: string | null;
}

export interface MessageChannelSecretConfig {
  webhookUrl?: string | null;
  webhookSecret?: string | null;
  accessKeySecret?: string | null;
  password?: string | null;
  accessToken?: string | null;
}

export interface MessageChannelSecretStatusVO {
  webhookUrlConfigured: boolean;
  webhookUrlMasked?: string | null;
  webhookSecretConfigured: boolean;
  accessKeySecretConfigured: boolean;
  passwordConfigured: boolean;
  accessTokenConfigured: boolean;
}

export interface MessageChannelPageItemVO {
  id: string;
  tenantId: string;
  channelName: string;
  channelCode: string;
  channelType: MessageChannelType;
  providerCode?: string | null;
  publicConfig: MessageChannelPublicConfig;
  secretStatus: MessageChannelSecretStatusVO;
  isDefault: MessageBinaryFlag;
  platformShared: MessageBinaryFlag;
  status: MessageBinaryFlag;
  remark?: string | null;
  version: number;
  updateTime: string;
}

export interface MessageChannelDetailVO extends MessageChannelPageItemVO {
  createBy?: string | null;
  createTime: string;
  updateBy?: string | null;
}

export interface MessageChannelOptionVO {
  id: string;
  channelName: string;
  channelCode: string;
  channelType: MessageChannelType;
  isDefault: MessageBinaryFlag;
}

export interface MessageChannelCreateRequest {
  channelName: string;
  channelCode: string;
  channelType: MessageChannelType;
  providerCode?: string | null;
  publicConfig: MessageChannelPublicConfig;
  secretConfig: MessageChannelSecretConfig;
  isDefault: MessageBinaryFlag;
  platformShared: MessageBinaryFlag;
  status: MessageBinaryFlag;
  remark?: string | null;
}

export interface MessageChannelUpdateRequest {
  channelName: string;
  channelCode?: string;
  channelType?: MessageChannelType;
  providerCode?: string | null;
  publicConfig: MessageChannelPublicConfig;
  secretConfig?: MessageChannelSecretConfig;
  clearWebhookSecret?: boolean;
  clearAccessKeySecret?: boolean;
  clearPassword?: boolean;
  clearAccessToken?: boolean;
  isDefault: MessageBinaryFlag;
  platformShared: MessageBinaryFlag;
  remark?: string | null;
  version?: number;
}

export interface MessageChannelTestRequest {
  channelId?: string | null;
  channelType?: MessageChannelType;
  providerCode?: string | null;
  publicConfig?: MessageChannelPublicConfig;
  secretConfig?: MessageChannelSecretConfig;
  testReceiver?: string | null;
  providerTemplateId?: string | null;
  templateId?: string | null;
  variables?: Record<string, string>;
  testSubject?: string | null;
  testContent?: string | null;
}

export interface MessageChannelTestResultVO {
  logId: string;
  success: boolean;
  providerMsgId?: string | null;
  errorCode?: string | null;
  errorMessage?: string | null;
  durationMs: number;
}

export interface MessageTemplateVariableSchema {
  key: string;
  label?: string | null;
  required?: boolean;
  defaultValue?: string | null;
  exampleValue?: string | null;
}

export interface MessageCardButtonItem {
  text: string;
  url: string;
  type?: 'PRIMARY' | 'DEFAULT' | 'DANGER' | string;
}

export interface MessageCardConfig {
  headerColor?: string | null;
  btnOrientation?: 'VERTICAL' | 'HORIZONTAL' | string | null;
  singleActionText?: string | null;
  singleActionUrl?: string | null;
  mainImageUrl?: string | null;
  buttons?: MessageCardButtonItem[];
}

export interface MessageTemplatePageItemVO {
  id: string;
  tenantId: string;
  templateName: string;
  templateCode: string;
  channelType: MessageChannelType;
  channelId?: string | null;
  contentType: MessageContentType;
  providerTemplateId?: string | null;
  allowMentionAll: MessageBinaryFlag;
  platformShared: MessageBinaryFlag;
  status: MessageBinaryFlag;
  remark?: string | null;
  version: number;
  updateTime: string;
}

export interface MessageTemplateDetailVO extends MessageTemplatePageItemVO {
  titleTemplate?: string | null;
  contentTemplate: string;
  variableSchema: MessageTemplateVariableSchema[];
  cardConfig?: MessageCardConfig | null;
  createBy?: string | null;
  createTime: string;
  updateBy?: string | null;
}

export interface MessageTemplateOptionVO {
  id: string;
  templateName: string;
  templateCode: string;
  channelType: MessageChannelType;
  channelId?: string | null;
  contentType: MessageContentType;
  providerTemplateId?: string | null;
  allowMentionAll: MessageBinaryFlag;
  variableSchema: MessageTemplateVariableSchema[];
}

export interface MessageTemplateCreateRequest {
  templateName: string;
  templateCode: string;
  channelType: MessageChannelType;
  channelId?: string | null;
  contentType: MessageContentType;
  providerTemplateId?: string | null;
  titleTemplate?: string | null;
  contentTemplate: string;
  variableSchema: MessageTemplateVariableSchema[];
  cardConfig?: MessageCardConfig | null;
  allowMentionAll: MessageBinaryFlag;
  platformShared: MessageBinaryFlag;
  status: MessageBinaryFlag;
  remark?: string | null;
}

export interface MessageTemplateUpdateRequest {
  templateName: string;
  templateCode?: string;
  channelType?: MessageChannelType;
  channelId?: string | null;
  contentType: MessageContentType;
  providerTemplateId?: string | null;
  titleTemplate?: string | null;
  contentTemplate: string;
  variableSchema: MessageTemplateVariableSchema[];
  cardConfig?: MessageCardConfig | null;
  allowMentionAll: MessageBinaryFlag;
  platformShared: MessageBinaryFlag;
  remark?: string | null;
  version?: number;
}

export interface MessageTemplatePreviewRequest {
  channelType: MessageChannelType;
  contentType: MessageContentType;
  titleTemplate?: string | null;
  contentTemplate: string;
  variableSchema: MessageTemplateVariableSchema[];
  cardConfig?: MessageCardConfig | null;
  variables?: Record<string, string>;
}

export interface MessageTemplatePreviewVO {
  renderedSubject?: string | null;
  renderedContent: string;
  renderedCard?: MessageCardConfig | null;
  missingVariables: string[];
}

export interface MessageRecipientUserVO {
  userId: string;
  username: string;
  nickname?: string | null;
  deptId?: string | null;
  deptName?: string | null;
}

export interface MessageManualSendRequest {
  templateId?: string | null;
  templateCode?: string | null;
  channelId?: string | null;
  channelCode?: string | null;
  receivers?: string[];
  userIds?: string[];
  variables?: Record<string, string>;
  mentionMobiles?: string[];
  mentionUserIds?: string[];
  mentionAll?: boolean;
  isTest?: boolean;
  bizType?: string | null;
  bizId?: string | null;
}

export interface MessageSendItemResult {
  logId?: string | null;
  receiverMasked: string;
  success: boolean;
  errorCode?: string | null;
  errorMessage?: string | null;
}

export interface MessageSendResult {
  batchId: string;
  status: MessageSendStatus;
  totalCount: number;
  successCount: number;
  failedCount: number;
  items: MessageSendItemResult[];
}

export interface MessageLogPageItemVO {
  id: string;
  tenantId: string;
  batchId: string;
  rootLogId: string;
  retryFromLogId?: string | null;
  channelId?: string | null;
  channelCode?: string | null;
  channelTenantId?: string | null;
  channelType: MessageChannelType;
  templateId?: string | null;
  templateCode?: string | null;
  receiverType: string;
  receiverUserId?: string | null;
  receiverMasked: string;
  renderedSubject?: string | null;
  status: MessageLogStatus;
  errorCode?: string | null;
  errorMessage?: string | null;
  providerMsgId?: string | null;
  durationMs: number;
  isTest: MessageBinaryFlag;
  retryable: MessageBinaryFlag;
  retryCount: number;
  retryResolved: MessageBinaryFlag;
  canResend: boolean;
  bizType?: string | null;
  bizId?: string | null;
  traceId?: string | null;
  createBy?: string | null;
  createTime: string;
}

export interface MessageLogDetailVO extends MessageLogPageItemVO {
  renderedSnippet?: string | null;
  updateTime: string;
}

const BASE_PATH = '/admin/ext/message';

export class ExtMessageApiClient {
  private readonly api: SolidApiClient;

  constructor(api: SolidApiClient) {
    this.api = api;
  }

  // ==================== 渠道配置 ====================

  async getChannelPage(params?: {
    current?: number;
    size?: number;
    channelName?: string;
    channelCode?: string;
    channelType?: MessageChannelType;
    status?: MessageBinaryFlag;
  }): Promise<PageResult<MessageChannelPageItemVO>> {
    return this.api.call<PageResult<MessageChannelPageItemVO>>('GET', `${BASE_PATH}/channels/page`, {
      params,
    });
  }

  async getChannelOptions(channelType?: MessageChannelType): Promise<MessageChannelOptionVO[]> {
    const list = await this.api.call<MessageChannelOptionVO[]>(
      'GET',
      `${BASE_PATH}/channels/options`,
      { params: channelType ? { channelType } : undefined },
    );
    return list ?? [];
  }

  async getChannelDetail(id: string): Promise<MessageChannelDetailVO> {
    return this.api.call<MessageChannelDetailVO>(
      'GET',
      `${BASE_PATH}/channels/${encodeURIComponent(id)}`,
    );
  }

  async createChannel(data: MessageChannelCreateRequest): Promise<MessageChannelDetailVO> {
    return this.api.call<MessageChannelDetailVO>('POST', `${BASE_PATH}/channels`, { data });
  }

  async createChannelExpectBizError(
    data: MessageChannelCreateRequest,
    expectedCodes: number[],
  ): Promise<ResultEnvelope<unknown>> {
    return this.api.callExpectBizError('POST', `${BASE_PATH}/channels`, expectedCodes, { data });
  }

  async updateChannel(
    id: string,
    data: MessageChannelUpdateRequest,
  ): Promise<MessageChannelDetailVO> {
    return this.api.call<MessageChannelDetailVO>(
      'PUT',
      `${BASE_PATH}/channels/${encodeURIComponent(id)}`,
      { data },
    );
  }

  async updateChannelStatus(
    id: string,
    status: MessageBinaryFlag,
  ): Promise<MessageChannelDetailVO> {
    return this.api.call<MessageChannelDetailVO>(
      'PUT',
      `${BASE_PATH}/channels/${encodeURIComponent(id)}/status`,
      { data: { status } },
    );
  }

  async deleteChannel(id: string): Promise<void> {
    await this.api.call<void>('DELETE', `${BASE_PATH}/channels/${encodeURIComponent(id)}`);
  }

  async deleteChannelExpectBizError(
    id: string,
    expectedCodes: number[],
  ): Promise<ResultEnvelope<unknown>> {
    return this.api.callExpectBizError(
      'DELETE',
      `${BASE_PATH}/channels/${encodeURIComponent(id)}`,
      expectedCodes,
    );
  }

  async testChannel(data: MessageChannelTestRequest): Promise<MessageChannelTestResultVO> {
    return this.api.call<MessageChannelTestResultVO>('POST', `${BASE_PATH}/channels/test`, {
      data,
    });
  }

  // ==================== 消息模板与预览 ====================

  async getTemplatePage(params?: {
    current?: number;
    size?: number;
    templateName?: string;
    templateCode?: string;
    channelType?: MessageChannelType;
    status?: MessageBinaryFlag;
  }): Promise<PageResult<MessageTemplatePageItemVO>> {
    return this.api.call<PageResult<MessageTemplatePageItemVO>>(
      'GET',
      `${BASE_PATH}/templates/page`,
      { params },
    );
  }

  async getTemplateOptions(channelType?: MessageChannelType): Promise<MessageTemplateOptionVO[]> {
    const list = await this.api.call<MessageTemplateOptionVO[]>(
      'GET',
      `${BASE_PATH}/templates/options`,
      { params: channelType ? { channelType } : undefined },
    );
    return list ?? [];
  }

  async getTemplateDetail(id: string): Promise<MessageTemplateDetailVO> {
    return this.api.call<MessageTemplateDetailVO>(
      'GET',
      `${BASE_PATH}/templates/${encodeURIComponent(id)}`,
    );
  }

  async createTemplate(data: MessageTemplateCreateRequest): Promise<MessageTemplateDetailVO> {
    return this.api.call<MessageTemplateDetailVO>('POST', `${BASE_PATH}/templates`, { data });
  }

  async createTemplateExpectBizError(
    data: MessageTemplateCreateRequest,
    expectedCodes: number[],
  ): Promise<ResultEnvelope<unknown>> {
    return this.api.callExpectBizError('POST', `${BASE_PATH}/templates`, expectedCodes, { data });
  }

  async updateTemplate(
    id: string,
    data: MessageTemplateUpdateRequest,
  ): Promise<MessageTemplateDetailVO> {
    return this.api.call<MessageTemplateDetailVO>(
      'PUT',
      `${BASE_PATH}/templates/${encodeURIComponent(id)}`,
      { data },
    );
  }

  async updateTemplateStatus(
    id: string,
    status: MessageBinaryFlag,
  ): Promise<MessageTemplateDetailVO> {
    return this.api.call<MessageTemplateDetailVO>(
      'PUT',
      `${BASE_PATH}/templates/${encodeURIComponent(id)}/status`,
      { data: { status } },
    );
  }

  async deleteTemplate(id: string): Promise<void> {
    await this.api.call<void>('DELETE', `${BASE_PATH}/templates/${encodeURIComponent(id)}`);
  }

  async previewTemplate(data: MessageTemplatePreviewRequest): Promise<MessageTemplatePreviewVO> {
    return this.api.call<MessageTemplatePreviewVO>('POST', `${BASE_PATH}/templates/preview`, {
      data,
    });
  }

  async previewTemplateExpectBizError(
    data: MessageTemplatePreviewRequest,
    expectedCodes: number[],
  ): Promise<ResultEnvelope<unknown>> {
    return this.api.callExpectBizError('POST', `${BASE_PATH}/templates/preview`, expectedCodes, {
      data,
    });
  }

  // ==================== 零 PII 选人与发信 ====================

  async getRecipientUsers(keyword?: string, limit = 20): Promise<MessageRecipientUserVO[]> {
    const list = await this.api.call<MessageRecipientUserVO[]>(
      'GET',
      `${BASE_PATH}/recipient-users`,
      {
        params: {
          ...(keyword?.trim() ? { keyword: keyword.trim() } : {}),
          limit,
        },
      },
    );
    return list ?? [];
  }

  /**
   * 抓取 `/admin/ext/message/recipient-users` 原始信封，供严格校验响应无越权 PII 字段使用。
   */
  async fetchRecipientUsersRawEnvelope(
    keyword?: string,
    limit = 20,
  ): Promise<ResultEnvelope<unknown>> {
    const resp = await this.api.fetchRaw('GET', `${BASE_PATH}/recipient-users`, {
      params: {
        ...(keyword?.trim() ? { keyword: keyword.trim() } : {}),
        limit,
      },
    });
    return (await resp.json()) as ResultEnvelope<unknown>;
  }

  async sendManual(data: MessageManualSendRequest): Promise<MessageSendResult> {
    return this.api.call<MessageSendResult>('POST', `${BASE_PATH}/send`, { data });
  }

  async sendManualExpectBizError(
    data: MessageManualSendRequest,
    expectedCodes: number[],
  ): Promise<ResultEnvelope<unknown>> {
    return this.api.callExpectBizError('POST', `${BASE_PATH}/send`, expectedCodes, { data });
  }

  // ==================== 发送台账与重发 ====================

  async getLogPage(params?: {
    current?: number;
    size?: number;
    batchId?: string;
    channelType?: MessageChannelType;
    channelCode?: string;
    templateCode?: string;
    status?: MessageLogStatus;
    isTest?: MessageBinaryFlag;
    bizType?: string;
  }): Promise<PageResult<MessageLogPageItemVO>> {
    return this.api.call<PageResult<MessageLogPageItemVO>>('GET', `${BASE_PATH}/logs/page`, {
      params,
    });
  }

  async getLogDetail(id: string): Promise<MessageLogDetailVO> {
    return this.api.call<MessageLogDetailVO>(
      'GET',
      `${BASE_PATH}/logs/${encodeURIComponent(id)}`,
    );
  }

  async resendLog(id: string): Promise<MessageLogDetailVO> {
    return this.api.call<MessageLogDetailVO>(
      'POST',
      `${BASE_PATH}/logs/${encodeURIComponent(id)}/resend`,
    );
  }

  async resendLogExpectBizError(
    id: string,
    expectedCodes: number[],
  ): Promise<ResultEnvelope<unknown>> {
    return this.api.callExpectBizError(
      'POST',
      `${BASE_PATH}/logs/${encodeURIComponent(id)}/resend`,
      expectedCodes,
    );
  }
}
