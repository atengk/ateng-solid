import { expect } from '@playwright/test';
import type { PageResult, ResultEnvelope, SolidApiClient } from './api-client';
import { parseNamedSseTranscript, type ParsedSseEvent } from '../core/ext-ai-rules';

/**
 * `ext-ai` 企业 AI 知识库与企业助手强类型黑盒 REST / SSE 客户端（1:1 对齐后端 9 控制器 53 端点）：
 * 所有雪花主外键 ID 与 `tenantId` 均声明为 `string`，内置三模文档分片上传、实时增量命名 SSE 解析
 * 与 `meta` 首帧实时回调（支持流中触发跨用户防越权校验与本人物理取消）。
 *
 * @author Ateng
 * @since 2026-12-17
 */

export type AiModelType = 'CHAT' | 'EMBEDDING' | 'RERANK';
export type AiProviderCode = 'OPENAI_COMPATIBLE' | 'DEEPSEEK' | 'DASHSCOPE' | 'OLLAMA' | 'VLLM' | 'MOCK';
export type AiRerankProtocol = 'AUTO' | 'OPENAI_COMPATIBLE' | 'DASHSCOPE';
export type AiPromptLabel = 'DRAFT' | 'CANARY' | 'PROD';
export type AiKbRetrievalMode = 'HYBRID' | 'BM25_ONLY';
export type AiKbSplitterType = 'RECURSIVE' | 'MARKDOWN_HEADER';
export type AiKbRebuildStatus = 'IDLE' | 'REBUILDING' | 'FAILED';
export type AiKbDocSourceType = 'FILE' | 'MANUAL_TEXT';
export type AiKbDocParseStatus = 'PENDING' | 'INDEXING' | 'READY' | 'FAILED';
export type AiKbUploadMode = 'PRESIGNED_SINGLE' | 'PRESIGNED_MULTIPART' | 'SERVER_PROXY';
export type AiVisibilityScope = 'ALL_TENANT' | 'SPECIFIED_DEPT_ROLE' | 'PRIVATE';
export type AiQuotaScopeType = 'TENANT_DEFAULT' | 'USER_OVERRIDE';
export type AiMessageRole = 'USER' | 'ASSISTANT';
export type AiMessageStatus = 'STREAMING' | 'COMPLETED' | 'CANCELLED' | 'FAILED';
export type AiAuditInvokeSource = 'CHAT_STREAM' | 'SPI_CHAT' | 'SPI_SEARCH' | 'MODEL_TEST' | 'KB_INGEST';
export type AiAuditStatus = 'SUCCESS' | 'CANCELLED' | 'CLIENT_ABORTED' | 'ERROR';

export interface AiStreamContextOptions {
  baseUrl: string;
  token: string;
  tenantId?: string;
}

export interface AiModelPageItemVO {
  id: string;
  tenantId: string;
  modelCode: string;
  modelName: string;
  modelType: AiModelType;
  providerCode: AiProviderCode;
  baseUrl: string;
  modelIdentifier: string;
  apiKeyMasked: string;
  hasApiKey: boolean;
  customHeaderKeys: string[];
  embeddingDimension?: number | null;
  rerankProtocol?: AiRerankProtocol | null;
  maxContextTokens?: number | null;
  supportsReasoning: boolean;
  inputPricePerMillion?: number | null;
  outputPricePerMillion?: number | null;
  timeoutSeconds: number;
  platformShared: boolean;
  isShared?: boolean;
  canManage: boolean;
  status: number;
  enabled: boolean;
  remark?: string | null;
  createTime?: string | null;
  updateTime?: string | null;
}

export interface AiModelDetailVO extends AiModelPageItemVO {
  version: number;
  createBy?: string | null;
}

export interface AiModelOptionVO {
  id: string;
  modelCode: string;
  modelName: string;
  modelType: AiModelType;
  providerCode: AiProviderCode;
  embeddingDimension?: number | null;
  supportsReasoning: boolean;
  inputPricePerMillion?: number | null;
  outputPricePerMillion?: number | null;
  platformShared: boolean;
  isShared?: boolean;
}

export interface AiModelTestResultVO {
  modelId: string;
  modelCode: string;
  modelType: AiModelType;
  reachable: boolean;
  latencyMs: number;
  detectedDimension?: number | null;
  message: string;
}

export interface AiModelCreateInput {
  modelCode: string;
  modelName: string;
  modelType: AiModelType;
  providerCode?: AiProviderCode;
  baseUrl: string;
  modelIdentifier: string;
  apiKey: string;
  customHeaders?: Record<string, string>;
  embeddingDimension?: number;
  rerankProtocol?: AiRerankProtocol;
  maxContextTokens?: number;
  supportsReasoning?: boolean;
  inputPricePerMillion?: number;
  outputPricePerMillion?: number;
  timeoutSeconds?: number;
  platformShared?: boolean;
  status?: number;
  enabled?: boolean;
  remark?: string;
}

export interface AiModelUpdateInput {
  modelName?: string;
  providerCode?: AiProviderCode;
  baseUrl?: string;
  modelIdentifier?: string;
  apiKey?: string;
  customHeaders?: Record<string, string>;
  removeHeaderKeys?: string[];
  clearCustomHeaders?: boolean;
  embeddingDimension?: number;
  rerankProtocol?: AiRerankProtocol;
  maxContextTokens?: number;
  supportsReasoning?: boolean;
  inputPricePerMillion?: number;
  outputPricePerMillion?: number;
  timeoutSeconds?: number;
  platformShared?: boolean;
  status?: number;
  enabled?: boolean;
  remark?: string;
}

export interface AiPromptVariableSchema {
  name: string;
  label?: string;
  required?: boolean;
  defaultValue?: string;
  description?: string;
}

export interface AiPromptPageItemVO {
  id: string;
  tenantId: string;
  promptCode: string;
  promptName: string;
  category?: string | null;
  activeVersionNo?: number | null;
  activeLabel?: AiPromptLabel | null;
  totalVersions: number;
  contentPreview: string;
  variablesSchema?: AiPromptVariableSchema[] | null;
  platformShared: boolean;
  isShared?: boolean;
  canManage: boolean;
  status: number;
  enabled: boolean;
  updateTime?: string | null;
}

export interface AiPromptVersionVO {
  id: string;
  tenantId: string;
  promptCode: string;
  promptName: string;
  category?: string | null;
  versionNo: number;
  label: AiPromptLabel;
  content: string;
  variablesSchema?: AiPromptVariableSchema[] | null;
  platformShared: boolean;
  isShared?: boolean;
  canManage: boolean;
  status: number;
  enabled: boolean;
  remark?: string | null;
  version: number;
  createBy?: string | null;
  createTime?: string | null;
  updateTime?: string | null;
}

export interface AiPromptOptionVO {
  promptCode: string;
  promptName: string;
  category?: string | null;
  activeLabel?: AiPromptLabel | null;
  activeVersionNo?: number | null;
  platformShared: boolean;
  isShared?: boolean;
}

export interface AiPromptCreateInput {
  promptCode: string;
  promptName: string;
  category?: string;
  label?: AiPromptLabel;
  content: string;
  variablesSchema?: AiPromptVariableSchema[];
  platformShared?: boolean;
  status?: number;
  enabled?: boolean;
  remark?: string;
}

export interface AiKbPageItemVO {
  id: string;
  tenantId: string;
  kbCode: string;
  kbName: string;
  description?: string | null;
  retrievalMode: AiKbRetrievalMode;
  embeddingModelId?: string | null;
  embeddingModelName?: string | null;
  embeddingDimension?: number | null;
  splitterType: AiKbSplitterType;
  chunkSize: number;
  chunkOverlap: number;
  activeIndexVersion: number;
  rebuildingIndexVersion?: number | null;
  rebuildStatus: AiKbRebuildStatus;
  visibilityScope: AiVisibilityScope;
  ownerUserId?: string | null;
  docCount: number;
  chunkCount: number;
  status: number;
  enabled: boolean;
  createTime?: string | null;
  updateTime?: string | null;
}

export interface AiKbDetailVO extends AiKbPageItemVO {
  visibilityDeptIds?: string[] | null;
  visibilityRoleIds?: string[] | null;
  vectorStoreMode?: string | null;
  dbMaxChunksPerKb?: number | null;
  cachedChunkCount?: number | null;
  globalCachedChunkCount?: number | null;
  version: number;
  createBy?: string | null;
}

export interface AiKbOptionVO {
  id: string;
  kbCode: string;
  kbName: string;
  retrievalMode: AiKbRetrievalMode;
  embeddingModelId?: string | null;
  embeddingDimension?: number | null;
  visibilityScope: AiVisibilityScope;
  docCount: number;
  chunkCount: number;
}

export interface AiKbSearchHitVO {
  kbId: string;
  kbName: string;
  docId: string;
  docName: string;
  chunkId: string;
  chunkNo: number;
  indexVersion: number;
  content: string;
  score: number;
  vectorScore?: number | null;
  bm25Score?: number | null;
  rrfScore?: number | null;
  rerankScore?: number | null;
  metadata?: Record<string, unknown> | null;
}

export interface AiKbSearchTestVO {
  kbId: string;
  kbName: string;
  retrievalMode: AiKbRetrievalMode;
  activeIndexVersion: number;
  rerankModelId?: string | null;
  reranked: boolean;
  elapsedMs: number;
  hits: AiKbSearchHitVO[];
}

export interface AiKbCreateInput {
  kbCode: string;
  kbName: string;
  description?: string;
  retrievalMode?: AiKbRetrievalMode;
  embeddingModelId?: string;
  splitterType?: AiKbSplitterType;
  chunkSize?: number;
  chunkOverlap?: number;
  visibilityScope?: AiVisibilityScope;
  visibilityDeptIds?: string[];
  visibilityRoleIds?: string[];
  status?: number;
  enabled?: boolean;
}

export interface AiKbUpdateInput {
  kbName?: string;
  description?: string;
  splitterType?: AiKbSplitterType;
  chunkSize?: number;
  chunkOverlap?: number;
  visibilityScope?: AiVisibilityScope;
  visibilityDeptIds?: string[];
  visibilityRoleIds?: string[];
  status?: number;
  enabled?: boolean;
  retrievalMode?: AiKbRetrievalMode;
  embeddingModelId?: string;
  embeddingDimension?: number;
}

export interface AiKbUploadInitVO {
  uploadToken: string;
  uploadMode: AiKbUploadMode;
  formatCode: string;
  partSize: number;
  totalParts: number;
  uploadUrl?: string | null;
  uploadHeaders?: Record<string, string> | null;
  partUrls?: Array<{ partNumber: number; uploadUrl: string }> | null;
  expireAt?: string | null;
}

export interface AiKbDocVO {
  id: string;
  tenantId: string;
  kbId: string;
  sourceType: AiKbDocSourceType;
  docName: string;
  fileFormat: string;
  objectKey?: string | null;
  fileSize?: number | null;
  docHash: string;
  parseStatus: AiKbDocParseStatus;
  chunkCount: number;
  errorMessage?: string | null;
  indexVersion: number;
  leaseExpireAt?: string | null;
  createBy?: string | null;
  createTime?: string | null;
  updateTime?: string | null;
}

export interface AiKbChunkVO {
  id: string;
  kbId: string;
  docId: string;
  indexVersion: number;
  chunkNo: number;
  content: string;
  tokenCount: number;
  embeddingDimension?: number | null;
  hasVector: boolean;
  metadataJson?: string | null;
  enabled: boolean;
  createTime?: string | null;
  updateTime?: string | null;
}

export interface AiAssistantAvailableVO {
  id: string;
  assistantCode: string;
  assistantName: string;
  description?: string | null;
  icon?: string | null;
  builtIn: boolean;
  chatModelId?: string | null;
  chatModelName?: string | null;
  openingMessage?: string | null;
  suggestedQuestions?: string[] | null;
  historyTurns: number;
}

export interface AiAssistantPageItemVO {
  id: string;
  tenantId: string;
  assistantCode: string;
  assistantName: string;
  description?: string | null;
  icon?: string | null;
  builtIn: boolean;
  chatModelId?: string | null;
  chatModelName?: string | null;
  promptCode?: string | null;
  promptVersionLabel?: string | null;
  kbIds: string[];
  rerankModelId?: string | null;
  topK: number;
  rerankTopN: number;
  minScore: number;
  temperature: number;
  maxOutputTokens?: number | null;
  historyTurns: number;
  visibilityScope: AiVisibilityScope;
  ownerUserId?: string | null;
  sort: number;
  status: number;
  updateTime?: string | null;
}

export interface AiAssistantDetailVO extends AiAssistantPageItemVO {
  systemPromptOverride?: string | null;
  openingMessage?: string | null;
  suggestedQuestions?: string[] | null;
  visibilityDeptIds?: string[] | null;
  visibilityRoleIds?: string[] | null;
  createTime?: string | null;
}

export interface AiAssistantCreateInput {
  assistantCode: string;
  assistantName: string;
  description?: string;
  icon?: string;
  chatModelId?: string;
  promptCode?: string;
  promptVersionLabel?: 'PROD' | 'CANARY';
  systemPromptOverride?: string;
  kbIds?: string[];
  rerankModelId?: string;
  topK?: number;
  rerankTopN?: number;
  minScore?: number;
  temperature?: number;
  maxOutputTokens?: number;
  historyTurns?: number;
  openingMessage?: string;
  suggestedQuestions?: string[];
  visibilityScope?: AiVisibilityScope;
  visibilityDeptIds?: string[];
  visibilityRoleIds?: string[];
  sort?: number;
  status?: number;
}

export interface AiSessionVO {
  id: string;
  tenantId: string;
  userId: string;
  assistantId: string;
  assistantName?: string | null;
  title: string;
  overrideModelId?: string | null;
  messageCount: number;
  pinned: boolean;
  lastMessageTime?: string | null;
  createTime?: string | null;
}

export interface AiCitationVO {
  index: number;
  kbId: string;
  kbName: string;
  docId: string;
  docName: string;
  chunkId: string;
  snippet: string;
  score: number;
}

export interface AiMessageVO {
  id: string;
  sessionId: string;
  role: AiMessageRole;
  content: string;
  reasoningContent?: string | null;
  citations?: AiCitationVO[] | null;
  status: AiMessageStatus;
  modelId?: string | null;
  modelNameSnapshot?: string | null;
  promptTokens?: number | null;
  completionTokens?: number | null;
  totalTokens?: number | null;
  durationMs?: number | null;
  traceId?: string | null;
  errorMessage?: string | null;
  createTime?: string | null;
}

export interface AiStreamMetaPayload {
  streamId: string;
  sessionId: string;
  assistantId: string;
  userMessageId: string;
  assistantMessageId: string;
  modelId: string;
  modelCode: string;
  modelName: string;
  regenerated: boolean;
  traceId?: string | null;
}

export interface AiChatStreamResult {
  status: number;
  contentType: string;
  isSse: boolean;
  streamIdHeader?: string;
  sessionIdHeader?: string;
  accelBufferingHeader?: string;
  cacheControlHeader?: string;
  events: ParsedSseEvent[];
  rawBody: string;
  envelope?: ResultEnvelope<unknown>;
}

export interface AiQuotaPolicyUpsertInput {
  scopeType: AiQuotaScopeType;
  targetUserId: string;
  modelId: string;
  dailyRequestLimit?: number | null;
  dailyTokenLimit?: number | null;
  monthlyRequestLimit?: number | null;
  monthlyTokenLimit?: number | null;
  userDefaultDailyRequestLimit?: number | null;
  userDefaultDailyTokenLimit?: number | null;
  userDefaultMonthlyRequestLimit?: number | null;
  userDefaultMonthlyTokenLimit?: number | null;
  status?: number;
  remark?: string;
}

export interface AiQuotaPolicyVO {
  id: string;
  tenantId: string;
  scopeType: AiQuotaScopeType;
  targetUserId: string;
  modelId: string;
  modelName?: string | null;
  dailyRequestLimit?: number | null;
  dailyTokenLimit?: number | null;
  monthlyRequestLimit?: number | null;
  monthlyTokenLimit?: number | null;
  userDefaultDailyRequestLimit?: number | null;
  userDefaultDailyTokenLimit?: number | null;
  userDefaultMonthlyRequestLimit?: number | null;
  userDefaultMonthlyTokenLimit?: number | null;
  status: number;
  remark?: string | null;
  updateTime?: string | null;
}

export interface AiQuotaMySummaryVO {
  tenantId: string;
  userId: string;
  modelId?: string | null;
  userDailyRequestsUsed: number;
  userDailyRequestsLimit?: number | null;
  userDailyTokensUsed: number;
  userDailyTokensLimit?: number | null;
  userMonthlyRequestsUsed: number;
  userMonthlyRequestsLimit?: number | null;
  userMonthlyTokensUsed: number;
  userMonthlyTokensLimit?: number | null;
  tenantDailyRequestsUsed: number;
  tenantDailyRequestsLimit?: number | null;
  tenantDailyTokensUsed: number;
  tenantDailyTokensLimit?: number | null;
  tenantMonthlyRequestsUsed: number;
  tenantMonthlyRequestsLimit?: number | null;
  tenantMonthlyTokensUsed: number;
  tenantMonthlyTokensLimit?: number | null;
}

export interface AiAuditLogVO {
  id: string;
  tenantId: string;
  traceId?: string | null;
  sessionId?: string | null;
  assistantId?: string | null;
  userId?: string | null;
  username?: string | null;
  invokeSource: AiAuditInvokeSource;
  modelId?: string | null;
  modelCode?: string | null;
  modelType?: AiModelType | null;
  promptSummary?: string | null;
  responseSummary?: string | null;
  promptTokens?: number | null;
  completionTokens?: number | null;
  totalTokens?: number | null;
  estimated?: boolean | null;
  estimatedCost?: number | null;
  firstTokenMs?: number | null;
  durationMs?: number | null;
  status: AiAuditStatus;
  errorCode?: string | null;
  errorMessage?: string | null;
  createTime?: string | null;
}

export interface AiAuditSummaryVO {
  tenantId: string;
  totalRequests: number;
  successRequests: number;
  cancelledRequests: number;
  errorRequests: number;
  totalPromptTokens: number;
  totalCompletionTokens: number;
  totalTokens: number;
  totalEstimatedCost: number;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

export class ExtAiApiClient {
  private readonly api: SolidApiClient;
  private readonly baseUrl: string;
  private readonly token: string;
  private readonly tenantId: string;

  /**
   * 构造 `ext-ai` 强类型扩展客户端。
   *
   * @param api           已认证 {@link SolidApiClient}
   * @param streamContext 原生流式请求与二进制分片上传所需基址与令牌上下文
   */
  constructor(api: SolidApiClient, streamContext: AiStreamContextOptions) {
    this.api = api;
    this.baseUrl = streamContext.baseUrl.replace(/\/+$/, '');
    this.token = streamContext.token;
    this.tenantId = streamContext.tenantId ?? '0';
  }

  /**
   * 以新身份或工作租户视角派生扩展客户端实例。
   */
  withContext(api: SolidApiClient, streamContext: AiStreamContextOptions): ExtAiApiClient {
    return new ExtAiApiClient(api, streamContext);
  }

  // ==================== 1. 模型管理 (`AiModelController` 8 端点) ====================

  async pageModels(params: {
    current?: number;
    size?: number;
    modelCode?: string;
    modelName?: string;
    modelType?: AiModelType;
    providerCode?: AiProviderCode;
    status?: number;
    sourceScope?: 'ALL' | 'TENANT' | 'PLATFORM_SHARED';
  } = {}): Promise<PageResult<AiModelPageItemVO>> {
    return this.api.call<PageResult<AiModelPageItemVO>>('GET', '/admin/ext/ai/models/page', {
      params,
    });
  }

  async listModelOptions(modelType?: AiModelType): Promise<AiModelOptionVO[]> {
    return (
      (await this.api.call<AiModelOptionVO[]>('GET', '/admin/ext/ai/models/options', {
        params: modelType ? { modelType } : undefined,
      })) ?? []
    );
  }

  async getModel(id: string): Promise<AiModelDetailVO> {
    return this.api.call<AiModelDetailVO>('GET', `/admin/ext/ai/models/${encodeURIComponent(id)}`);
  }

  async createModel(input: AiModelCreateInput): Promise<AiModelDetailVO> {
    return this.api.call<AiModelDetailVO>('POST', '/admin/ext/ai/models', { data: input });
  }

  async updateModel(id: string, input: AiModelUpdateInput): Promise<AiModelDetailVO> {
    return this.api.call<AiModelDetailVO>('PUT', `/admin/ext/ai/models/${encodeURIComponent(id)}`, {
      data: input,
    });
  }

  async updateModelStatus(
    id: string,
    input: { status?: 0 | 1; enabled?: boolean },
  ): Promise<AiModelDetailVO> {
    return this.api.call<AiModelDetailVO>(
      'PUT',
      `/admin/ext/ai/models/${encodeURIComponent(id)}/status`,
      { data: input },
    );
  }

  async deleteModels(ids: string[]): Promise<void> {
    if (ids.length === 0) {
      return;
    }
    await this.api.call<void>(
      'DELETE',
      `/admin/ext/ai/models/${ids.map(encodeURIComponent).join(',')}`,
    );
  }

  async testModel(id: string): Promise<AiModelTestResultVO> {
    return this.api.call<AiModelTestResultVO>(
      'POST',
      `/admin/ext/ai/models/${encodeURIComponent(id)}/test`,
    );
  }

  // ==================== 2. 版本化提示词 (`AiPromptController` 8 端点) ====================

  async pagePrompts(params: {
    current?: number;
    size?: number;
    promptCode?: string;
    promptName?: string;
    category?: string;
    status?: number;
    sourceScope?: 'ALL' | 'TENANT' | 'PLATFORM_SHARED';
  } = {}): Promise<PageResult<AiPromptPageItemVO>> {
    return this.api.call<PageResult<AiPromptPageItemVO>>('GET', '/admin/ext/ai/prompts/page', {
      params,
    });
  }

  async listPromptVersions(code: string, platformShared?: boolean): Promise<AiPromptVersionVO[]> {
    return (
      (await this.api.call<AiPromptVersionVO[]>(
        'GET',
        `/admin/ext/ai/prompts/${encodeURIComponent(code)}/versions`,
        { params: platformShared !== undefined ? { platformShared } : undefined },
      )) ?? []
    );
  }

  async listPromptOptions(): Promise<AiPromptOptionVO[]> {
    return (await this.api.call<AiPromptOptionVO[]>('GET', '/admin/ext/ai/prompts/options')) ?? [];
  }

  async createPrompt(input: AiPromptCreateInput): Promise<AiPromptVersionVO> {
    return this.api.call<AiPromptVersionVO>('POST', '/admin/ext/ai/prompts', { data: input });
  }

  async updatePrompt(
    id: string,
    input: {
      promptName?: string;
      category?: string;
      content?: string;
      variablesSchema?: AiPromptVariableSchema[];
      status?: number;
      enabled?: boolean;
      remark?: string;
    },
  ): Promise<AiPromptVersionVO> {
    return this.api.call<AiPromptVersionVO>(
      'PUT',
      `/admin/ext/ai/prompts/${encodeURIComponent(id)}`,
      { data: input },
    );
  }

  async promotePrompt(
    id: string,
    input: { targetLabel?: 'PROD' | 'CANARY'; remark?: string } = {},
  ): Promise<AiPromptVersionVO> {
    return this.api.call<AiPromptVersionVO>(
      'POST',
      `/admin/ext/ai/prompts/${encodeURIComponent(id)}/promote`,
      { data: input },
    );
  }

  async clonePrompt(
    id: string,
    input: { targetPromptCode?: string; targetPromptName?: string; targetLabel?: 'DRAFT' | 'PROD' } = {},
  ): Promise<AiPromptVersionVO> {
    return this.api.call<AiPromptVersionVO>(
      'POST',
      `/admin/ext/ai/prompts/${encodeURIComponent(id)}/clone`,
      { data: input },
    );
  }

  async deletePrompt(id: string): Promise<void> {
    await this.api.call<void>('DELETE', `/admin/ext/ai/prompts/${encodeURIComponent(id)}`);
  }

  // ==================== 3. 知识库治理 (`AiKbController` 8 端点) ====================

  async pageKbs(params: {
    current?: number;
    size?: number;
    kbCode?: string;
    kbName?: string;
    retrievalMode?: AiKbRetrievalMode;
    rebuildStatus?: AiKbRebuildStatus;
    status?: number;
    visibilityScope?: AiVisibilityScope;
  } = {}): Promise<PageResult<AiKbPageItemVO>> {
    return this.api.call<PageResult<AiKbPageItemVO>>('GET', '/admin/ext/ai/kbs/page', { params });
  }

  async listKbOptions(): Promise<AiKbOptionVO[]> {
    return (await this.api.call<AiKbOptionVO[]>('GET', '/admin/ext/ai/kbs/options')) ?? [];
  }

  async getKb(id: string): Promise<AiKbDetailVO> {
    return this.api.call<AiKbDetailVO>('GET', `/admin/ext/ai/kbs/${encodeURIComponent(id)}`);
  }

  async createKb(input: AiKbCreateInput): Promise<AiKbDetailVO> {
    return this.api.call<AiKbDetailVO>('POST', '/admin/ext/ai/kbs', { data: input });
  }

  async updateKb(id: string, input: AiKbUpdateInput): Promise<AiKbDetailVO> {
    return this.api.call<AiKbDetailVO>('PUT', `/admin/ext/ai/kbs/${encodeURIComponent(id)}`, {
      data: input,
    });
  }

  async rebuildKb(
    id: string,
    input: {
      targetRetrievalMode?: AiKbRetrievalMode;
      targetEmbeddingModelId?: string;
      splitterType?: AiKbSplitterType;
      chunkSize?: number;
      chunkOverlap?: number;
    } = {},
  ): Promise<AiKbDetailVO> {
    return this.api.call<AiKbDetailVO>(
      'POST',
      `/admin/ext/ai/kbs/${encodeURIComponent(id)}/rebuild`,
      { data: input },
    );
  }

  async deleteKbs(ids: string[]): Promise<void> {
    if (ids.length === 0) {
      return;
    }
    await this.api.call<void>('DELETE', `/admin/ext/ai/kbs/${ids.map(encodeURIComponent).join(',')}`);
  }

  async searchTestKb(
    id: string,
    input: {
      query: string;
      topK?: number;
      minScore?: number;
      rerankModelId?: string;
      rerankTopN?: number;
    },
  ): Promise<AiKbSearchTestVO> {
    return this.api.call<AiKbSearchTestVO>(
      'POST',
      `/admin/ext/ai/kbs/${encodeURIComponent(id)}/search-test`,
      { data: input },
    );
  }

  // ==================== 4. 知识库文档与切片 (`AiKbDocController` 9 端点) ====================

  async uploadInitDoc(
    kbId: string,
    input: { filename: string; fileSize: number },
  ): Promise<AiKbUploadInitVO> {
    return this.api.call<AiKbUploadInitVO>(
      'POST',
      `/admin/ext/ai/kbs/${encodeURIComponent(kbId)}/docs/upload-init`,
      { data: input },
    );
  }

  async uploadDocPart(
    uploadToken: string,
    partNumber: number,
    partBytes: Buffer,
  ): Promise<{ uploadToken: string; partNumber: number; partSize: number }> {
    const resp = await fetch(
      `${this.baseUrl}/admin/ext/ai/kbs/upload-parts/${encodeURIComponent(uploadToken)}/${partNumber}`,
      {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/octet-stream',
          'satoken-admin': this.token,
          'X-Tenant-Id': this.tenantId,
        },
        body: new Uint8Array(partBytes),
        signal: AbortSignal.timeout(45_000),
      },
    );
    expect(resp.status, `上传文档分片 ${partNumber} HTTP 状态异常`).toBe(200);
    const envelope = (await resp.json()) as ResultEnvelope<{
      uploadToken: string;
      partNumber: number;
      partSize: number;
    }>;
    expect(envelope.code, `上传文档分片 ${partNumber} 失败: ${envelope.msg}`).toBe(200);
    return envelope.data;
  }

  async uploadCommitDoc(
    kbId: string,
    input: { uploadToken: string; docName?: string },
  ): Promise<AiKbDocVO> {
    return this.api.call<AiKbDocVO>(
      'POST',
      `/admin/ext/ai/kbs/${encodeURIComponent(kbId)}/docs/upload-commit`,
      { data: input },
    );
  }

  private async uploadPayloadByInit(initVo: AiKbUploadInitVO, content: Buffer): Promise<void> {
    if (initVo.uploadMode === 'PRESIGNED_SINGLE') {
      if (!initVo.uploadUrl) {
        throw new Error('PRESIGNED_SINGLE 缺少 uploadUrl');
      }
      const headers = new Headers(initVo.uploadHeaders ?? {});
      for (const forbidden of [
        'authorization',
        'cookie',
        'host',
        'content-length',
        'satoken-admin',
        'x-tenant-id',
      ]) {
        headers.delete(forbidden);
      }
      const putResp = await fetch(initVo.uploadUrl, {
        method: 'PUT',
        headers,
        body: new Uint8Array(content),
        credentials: 'omit',
        signal: AbortSignal.timeout(45_000),
      });
      expect(putResp.ok, `预签名直传失败: HTTP ${putResp.status}`).toBe(true);
      return;
    }
    if (initVo.uploadMode === 'PRESIGNED_MULTIPART') {
      const partSize = initVo.partSize > 0 ? initVo.partSize : 4 * 1024 * 1024;
      const parts = initVo.partUrls ?? [];
      for (const partMeta of parts) {
        const start = (partMeta.partNumber - 1) * partSize;
        const end = Math.min(content.length, start + partSize);
        const putResp = await fetch(partMeta.uploadUrl, {
          method: 'PUT',
          body: new Uint8Array(content.subarray(start, end)),
          credentials: 'omit',
          signal: AbortSignal.timeout(45_000),
        });
        expect(putResp.ok, `预签名分片 ${partMeta.partNumber} 上传失败: HTTP ${putResp.status}`).toBe(
          true,
        );
      }
      return;
    }
    const partSize = initVo.partSize > 0 ? initVo.partSize : 4 * 1024 * 1024;
    const totalParts = Math.max(1, initVo.totalParts || Math.ceil(content.length / partSize));
    for (let partNumber = 1; partNumber <= totalParts; partNumber += 1) {
      const start = (partNumber - 1) * partSize;
      const end = Math.min(content.length, start + partSize);
      await this.uploadDocPart(initVo.uploadToken, partNumber, content.subarray(start, end));
    }
  }

  /**
   * 完整执行知识库文档三模自适应上传（`upload-init` ➔ 直传/分片 ➔ `upload-commit`）。
   */
  async uploadKbDocument(
    kbId: string,
    filename: string,
    content: Buffer,
    docName?: string,
  ): Promise<AiKbDocVO> {
    const initVo = await this.uploadInitDoc(kbId, { filename, fileSize: content.length });
    await this.uploadPayloadByInit(initVo, content);
    return this.uploadCommitDoc(kbId, {
      uploadToken: initVo.uploadToken,
      docName: docName ?? filename,
    });
  }

  /**
   * 完成三模暂存传输后提交 `upload-commit` 并校验服务端返回预期业务错误码（如 123013 / 123014）。
   */
  async uploadKbDocumentExpectCommitError(
    kbId: string,
    filename: string,
    content: Buffer,
    expectedCodes: number[],
  ): Promise<ResultEnvelope<unknown>> {
    const initVo = await this.uploadInitDoc(kbId, { filename, fileSize: content.length });
    await this.uploadPayloadByInit(initVo, content);
    return this.expectError(
      'POST',
      `/admin/ext/ai/kbs/${encodeURIComponent(kbId)}/docs/upload-commit`,
      expectedCodes,
      { uploadToken: initVo.uploadToken, docName: filename },
    );
  }

  async createManualDoc(
    kbId: string,
    input: { docName: string; fileFormat?: 'TXT' | 'MD'; content: string },
  ): Promise<AiKbDocVO> {
    return this.api.call<AiKbDocVO>(
      'POST',
      `/admin/ext/ai/kbs/${encodeURIComponent(kbId)}/docs/manual`,
      { data: input },
    );
  }

  async pageKbDocs(
    kbId: string,
    params: {
      current?: number;
      size?: number;
      docName?: string;
      sourceType?: AiKbDocSourceType;
      parseStatus?: AiKbDocParseStatus;
    } = {},
  ): Promise<PageResult<AiKbDocVO>> {
    return this.api.call<PageResult<AiKbDocVO>>(
      'GET',
      `/admin/ext/ai/kbs/${encodeURIComponent(kbId)}/docs/page`,
      { params },
    );
  }

  async retryKbDoc(docId: string): Promise<AiKbDocVO> {
    return this.api.call<AiKbDocVO>(
      'POST',
      `/admin/ext/ai/kbs/docs/${encodeURIComponent(docId)}/retry`,
    );
  }

  async deleteKbDoc(docId: string): Promise<void> {
    await this.api.call<void>('DELETE', `/admin/ext/ai/kbs/docs/${encodeURIComponent(docId)}`);
  }

  async pageDocChunks(
    docId: string,
    params: { current?: number; size?: number; keyword?: string; enabled?: number } = {},
  ): Promise<PageResult<AiKbChunkVO>> {
    return this.api.call<PageResult<AiKbChunkVO>>(
      'GET',
      `/admin/ext/ai/kbs/docs/${encodeURIComponent(docId)}/chunks/page`,
      { params },
    );
  }

  async updateChunk(
    chunkId: string,
    input: { content?: string; enabled?: boolean },
  ): Promise<AiKbChunkVO> {
    return this.api.call<AiKbChunkVO>(
      'PUT',
      `/admin/ext/ai/kbs/chunks/${encodeURIComponent(chunkId)}`,
      { data: input },
    );
  }

  /**
   * 轮询知识库文档解析状态直至收敛为预期状态（默认 `READY`）。
   */
  async waitForKbDocStatus(
    kbId: string,
    docId: string,
    expectedStatus: AiKbDocParseStatus = 'READY',
    timeoutMs = 30_000,
  ): Promise<AiKbDocVO> {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const pageData = await this.pageKbDocs(kbId, { current: 1, size: 50 });
      const target = (pageData.records ?? []).find((item) => item.id === docId);
      if (target && target.parseStatus === expectedStatus) {
        return target;
      }
      if (target && target.parseStatus === 'FAILED' && expectedStatus !== 'FAILED') {
        throw new Error(`文档 ${docId} 解析失败: ${target.errorMessage ?? ''}`);
      }
      await sleep(300);
    }
    throw new Error(`等待知识库文档 ${docId} 状态变为 ${expectedStatus} 超时 (${timeoutMs}ms)`);
  }

  /**
   * 轮询知识库异步换模重建状态直至恢复 `IDLE`。
   */
  async waitForKbRebuildIdle(kbId: string, timeoutMs = 45_000): Promise<AiKbDetailVO> {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const kb = await this.getKb(kbId);
      if (kb.rebuildStatus === 'IDLE') {
        return kb;
      }
      if (kb.rebuildStatus === 'FAILED') {
        throw new Error(`知识库 ${kbId} 异步重建失败`);
      }
      await sleep(350);
    }
    throw new Error(`等待知识库 ${kbId} 异步重建完成超时 (${timeoutMs}ms)`);
  }

  // ==================== 5. 企业助手 (`AiAssistantController` 7 端点) ====================

  async pageAssistants(params: {
    current?: number;
    size?: number;
    assistantCode?: string;
    assistantName?: string;
    status?: number;
  } = {}): Promise<PageResult<AiAssistantPageItemVO>> {
    return this.api.call<PageResult<AiAssistantPageItemVO>>(
      'GET',
      '/admin/ext/ai/assistants/page',
      { params },
    );
  }

  async listAvailableAssistants(): Promise<AiAssistantAvailableVO[]> {
    return (
      (await this.api.call<AiAssistantAvailableVO[]>('GET', '/admin/ext/ai/assistants/available')) ??
      []
    );
  }

  async getAssistant(id: string): Promise<AiAssistantDetailVO> {
    return this.api.call<AiAssistantDetailVO>(
      'GET',
      `/admin/ext/ai/assistants/${encodeURIComponent(id)}`,
    );
  }

  async createAssistant(input: AiAssistantCreateInput): Promise<AiAssistantDetailVO> {
    return this.api.call<AiAssistantDetailVO>('POST', '/admin/ext/ai/assistants', { data: input });
  }

  async updateAssistant(
    id: string,
    input: Partial<AiAssistantCreateInput> & {
      clearChatModel?: boolean;
      clearPromptCode?: boolean;
      clearRerankModel?: boolean;
      clearMaxOutputTokens?: boolean;
    },
  ): Promise<AiAssistantDetailVO> {
    return this.api.call<AiAssistantDetailVO>(
      'PUT',
      `/admin/ext/ai/assistants/${encodeURIComponent(id)}`,
      { data: input },
    );
  }

  async updateAssistantStatus(
    id: string,
    input: { status?: 0 | 1; enabled?: boolean },
  ): Promise<AiAssistantDetailVO> {
    return this.api.call<AiAssistantDetailVO>(
      'PUT',
      `/admin/ext/ai/assistants/${encodeURIComponent(id)}/status`,
      { data: input },
    );
  }

  async deleteAssistants(ids: string[]): Promise<void> {
    if (ids.length === 0) {
      return;
    }
    await this.api.call<void>(
      'DELETE',
      `/admin/ext/ai/assistants/${ids.map(encodeURIComponent).join(',')}`,
    );
  }

  // ==================== 6. 个人会话 (`AiSessionController` 5 端点) ====================

  async pageSessions(params: {
    current?: number;
    size?: number;
    assistantId?: string;
    title?: string;
  } = {}): Promise<PageResult<AiSessionVO>> {
    return this.api.call<PageResult<AiSessionVO>>('GET', '/admin/ext/ai/sessions/page', { params });
  }

  async listSessionMessages(sessionId: string): Promise<AiMessageVO[]> {
    return (
      (await this.api.call<AiMessageVO[]>(
        'GET',
        `/admin/ext/ai/sessions/${encodeURIComponent(sessionId)}/messages`,
      )) ?? []
    );
  }

  async createSession(
    input: { assistantId?: string; title?: string; overrideModelId?: string } = {},
  ): Promise<AiSessionVO> {
    return this.api.call<AiSessionVO>('POST', '/admin/ext/ai/sessions', { data: input });
  }

  async updateSession(
    sessionId: string,
    input: {
      title?: string;
      pinned?: boolean;
      overrideModelId?: string;
      clearOverrideModel?: boolean;
    },
  ): Promise<AiSessionVO> {
    return this.api.call<AiSessionVO>(
      'PUT',
      `/admin/ext/ai/sessions/${encodeURIComponent(sessionId)}`,
      { data: input },
    );
  }

  async deleteSession(sessionId: string): Promise<void> {
    await this.api.call<void>(
      'DELETE',
      `/admin/ext/ai/sessions/${encodeURIComponent(sessionId)}`,
    );
  }

  // ==================== 7. 流式对话与取消 (`AiChatController` 2 端点) ====================

  /**
   * 发起 `POST /admin/ext/ai/chat/stream` 流式请求并逐块解析命名 SSE 事件，支持收到首帧 `meta` 时即时执行异步回调（如跨用户防越权取消试探与本人物理取消）。
   */
  async streamChat(
    input: {
      sessionId?: string;
      assistantId?: string;
      message?: string;
      regenerateMessageId?: string;
      overrideModelId?: string;
    },
    options: {
      onMeta?: (meta: AiStreamMetaPayload) => Promise<void>;
      timeoutMs?: number;
    } = {},
  ): Promise<AiChatStreamResult> {
    const resp = await fetch(`${this.baseUrl}/admin/ext/ai/chat/stream`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'text/event-stream',
        'satoken-admin': this.token,
        'X-Tenant-Id': this.tenantId,
      },
      body: JSON.stringify(input),
      signal: AbortSignal.timeout(options.timeoutMs ?? 60_000),
    });

    const contentType = resp.headers.get('content-type') ?? '';
    const streamIdHeader = resp.headers.get('x-ai-stream-id') ?? undefined;
    const sessionIdHeader = resp.headers.get('x-ai-session-id') ?? undefined;
    const accelBufferingHeader = resp.headers.get('x-accel-buffering') ?? undefined;
    const cacheControlHeader = resp.headers.get('cache-control') ?? undefined;

    if (!contentType.toLowerCase().includes('text/event-stream') || !resp.body) {
      const rawBody = await resp.text();
      let envelope: ResultEnvelope<unknown> | undefined;
      try {
        envelope = JSON.parse(rawBody) as ResultEnvelope<unknown>;
      } catch {
        // 非 JSON 异常响应仅保留 rawBody 供调用方断言
      }
      return {
        status: resp.status,
        contentType,
        isSse: false,
        streamIdHeader,
        sessionIdHeader,
        accelBufferingHeader,
        cacheControlHeader,
        events: [],
        rawBody,
        envelope,
      };
    }

    const reader = resp.body.getReader();
    const decoder = new TextDecoder('utf-8');
    let rawBody = '';
    let pendingBuffer = '';
    let metaHandled = false;

    const inspectPendingFrames = async (): Promise<void> => {
      pendingBuffer = pendingBuffer.replace(/\r\n/g, '\n');
      let sepIdx = pendingBuffer.indexOf('\n\n');
      while (sepIdx >= 0) {
        const frame = pendingBuffer.slice(0, sepIdx);
        pendingBuffer = pendingBuffer.slice(sepIdx + 2);
        if (!metaHandled && options.onMeta && frame.trim()) {
          const parsedFrames = parseNamedSseTranscript(`${frame}\n\n`);
          for (const item of parsedFrames) {
            if (item.event === 'meta') {
              metaHandled = true;
              const meta = JSON.parse(item.data) as AiStreamMetaPayload;
              await options.onMeta(meta);
              break;
            }
          }
        }
        sepIdx = pendingBuffer.indexOf('\n\n');
      }
    };

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) {
          break;
        }
        const chunkText = decoder.decode(value, { stream: true });
        rawBody += chunkText;
        pendingBuffer += chunkText;
        await inspectPendingFrames();
      }
      const tail = decoder.decode();
      if (tail) {
        rawBody += tail;
        pendingBuffer += tail;
        await inspectPendingFrames();
      }
    } finally {
      reader.releaseLock();
    }

    return {
      status: resp.status,
      contentType,
      isSse: true,
      streamIdHeader,
      sessionIdHeader,
      accelBufferingHeader,
      cacheControlHeader,
      events: parseNamedSseTranscript(rawBody),
      rawBody,
    };
  }

  async cancelStream(streamId: string): Promise<void> {
    await this.api.call<void>(
      'POST',
      `/admin/ext/ai/chat/cancel/${encodeURIComponent(streamId)}`,
    );
  }

  // ==================== 8. 双层硬配额 (`AiQuotaController` 4 端点) ====================

  async listQuotaPolicies(): Promise<AiQuotaPolicyVO[]> {
    return (await this.api.call<AiQuotaPolicyVO[]>('GET', '/admin/ext/ai/quotas/policies')) ?? [];
  }

  async getMyQuotaSummary(modelId?: string): Promise<AiQuotaMySummaryVO> {
    return this.api.call<AiQuotaMySummaryVO>('GET', '/admin/ext/ai/quotas/my-summary', {
      params: modelId ? { modelId } : undefined,
    });
  }

  async upsertQuotaPolicy(input: AiQuotaPolicyUpsertInput): Promise<AiQuotaPolicyVO> {
    return this.api.call<AiQuotaPolicyVO>('PUT', '/admin/ext/ai/quotas/policies', { data: input });
  }

  async deleteQuotaPolicy(id: string): Promise<void> {
    await this.api.call<void>('DELETE', `/admin/ext/ai/quotas/policies/${encodeURIComponent(id)}`);
  }

  // ==================== 9. 只读脱敏审计 (`AiAuditController` 2 端点) ====================

  async pageAuditLogs(params: {
    current?: number;
    size?: number;
    userId?: string;
    username?: string;
    invokeSource?: AiAuditInvokeSource;
    modelId?: string;
    modelCode?: string;
    status?: AiAuditStatus;
    startTime?: string;
    endTime?: string;
  } = {}): Promise<PageResult<AiAuditLogVO>> {
    return this.api.call<PageResult<AiAuditLogVO>>('GET', '/admin/ext/ai/audit/logs/page', {
      params,
    });
  }

  async getAuditSummary(params: {
    userId?: string;
    modelId?: string;
    invokeSource?: AiAuditInvokeSource;
    startTime?: string;
    endTime?: string;
  } = {}): Promise<AiAuditSummaryVO> {
    return this.api.call<AiAuditSummaryVO>('GET', '/admin/ext/ai/audit/summary', { params });
  }

  /**
   * 发起负向业务异常断言请求（用于校验 `123001 ~ 123026`、`403`/`405` 等隔离拦截）。
   */
  async expectError(
    method: 'GET' | 'POST' | 'PUT' | 'DELETE',
    endpoint: string,
    expectedCodes: number[],
    data?: unknown,
  ): Promise<ResultEnvelope<unknown>> {
    return this.api.callExpectBizError(method, endpoint, expectedCodes, { data });
  }
}
