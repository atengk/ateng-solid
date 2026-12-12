import type { APIRequestContext } from '@playwright/test';
import type { PageResult, ResultEnvelope, SolidApiClient } from './api-client';
import { signOpenRequest } from '../core/ext-open-platform-rules';

/**
 * 开放平台（`ext-open-platform`）后台管理与 `/open/v1/ping` 入站签名直调 API 客户端。
 *
 * @author Ateng
 * @since 2026-12-12
 */

export type OpenAppStatus = 0 | 1;
export type OpenWebhookStatus = 'ACTIVE' | 'DISABLED' | 'CIRCUIT_OPEN';
export type OpenWebhookToggleStatus = 'ACTIVE' | 'DISABLED';
export type OpenWebhookDeliveryStatus = 'SUCCESS' | 'PENDING_RETRY' | 'RETRYING' | 'DEAD_LETTER';
export type GracePeriodHours = 0 | 1 | 6 | 24 | 72;

export interface OpenPlatformScopeDefinition {
  scope: string;
  group: string;
  label: string;
  description: string;
}

export interface OpenWebhookEventDefinition {
  eventType: string;
  group: string;
  label: string;
  description: string;
  samplePayload: string;
}

export interface OpenAppVO {
  id: string;
  tenantId: string;
  appName: string;
  appKey: string;
  secretMasked: string;
  hasSecondarySecret: boolean;
  secondarySecretExpireTime?: string | null;
  signAlgorithm: string;
  scopes: string[];
  ipWhitelist?: string | null;
  rateLimitPerMinute?: number | null;
  status: OpenAppStatus;
  expireTime?: string | null;
  lastCallTime?: string | null;
  remark?: string | null;
  createTime: string;
  updateTime: string;
}

export interface OpenAppSecretCreatedVO {
  id: string;
  appName: string;
  appKey: string;
  appSecret: string;
  secondarySecretExpireTime?: string | null;
  createTime: string;
}

export interface OpenWebhookVO {
  id: string;
  tenantId: string;
  appId?: string | null;
  appName?: string | null;
  webhookName: string;
  targetUrl: string;
  targetUrlMasked: string;
  secretMasked: string;
  hasSecondarySecret: boolean;
  secondarySecretExpireTime?: string | null;
  subscribedEvents: string[];
  customHeaders: Record<string, string>;
  timeoutMs: number;
  maxRetries: number;
  status: OpenWebhookStatus;
  consecutiveFailures: number;
  skippedCount: number;
  lastSkippedTime?: string | null;
  circuitOpenedTime?: string | null;
  lastDeliveryTime?: string | null;
  createTime: string;
  updateTime: string;
}

export interface OpenWebhookSecretCreatedVO {
  id: string;
  webhookName: string;
  webhookSecret: string;
  secondarySecretExpireTime?: string | null;
  createTime: string;
}

export interface OpenWebhookTestResultVO {
  logId: string;
  eventId: string;
  success: boolean;
  deliveryStatus: OpenWebhookDeliveryStatus;
  httpStatus?: number | null;
  failureCategory?: string | null;
  resolvedIp?: string | null;
  durationMs: number;
  responseSnippet?: string | null;
  errorMessage?: string | null;
  occurredTime: string;
}

export interface OpenCallLogVO {
  id: string;
  tenantId: string;
  appId: string;
  appKey: string;
  httpMethod: string;
  requestPath: string;
  clientIp: string;
  httpStatus: number;
  bizCode: number;
  errorMsg?: string | null;
  durationMs: number;
  traceId?: string | null;
  createTime: string;
}

export interface OpenWebhookLogVO {
  id: string;
  tenantId: string;
  webhookId: string;
  eventId: string;
  eventType: string;
  targetUrlMasked: string;
  payloadJson: string;
  deliveryStatus: OpenWebhookDeliveryStatus;
  failureCategory?: string | null;
  httpStatus?: number | null;
  resolvedIp?: string | null;
  responseSnippet?: string | null;
  errorMessage?: string | null;
  durationMs: number;
  retryCount: number;
  maxRetries: number;
  nextRetryTime?: string | null;
  lockUntil?: string | null;
  isTest: 0 | 1;
  replayFromLogId?: string | null;
  traceId?: string | null;
  createTime: string;
  updateTime: string;
}

export interface OpenPingVO {
  appKey: string;
  appName: string;
  tenantId: string;
  scopes: string[];
  serverTime: string;
}

export interface OpenPingRawResponse {
  httpStatus: number;
  envelope: Partial<ResultEnvelope<OpenPingVO>> | null;
  rawText: string;
  headers: Record<string, string>;
}

const ADMIN_BASE = '/admin/ext/open-platform';

/**
 * 开放平台后台治理 API 强类型客户端。
 */
export class ExtOpenPlatformApiClient {
  private readonly client: SolidApiClient;

  /**
   * 构造开放平台管理客户端。
   *
   * @param client 已登录且具备 `ext:open-platform:*` 权限的 {@link SolidApiClient}
   */
  constructor(client: SolidApiClient) {
    this.client = client;
  }

  /**
   * 获取服务端注册的开放 API Scope 目录。
   */
  async listScopes(): Promise<OpenPlatformScopeDefinition[]> {
    return (await this.client.call<OpenPlatformScopeDefinition[]>('GET', `${ADMIN_BASE}/scopes`)) ?? [];
  }

  /**
   * 获取服务端注册的出站 Webhook 事件目录。
   */
  async listEventTypes(): Promise<OpenWebhookEventDefinition[]> {
    return (
      (await this.client.call<OpenWebhookEventDefinition[]>('GET', `${ADMIN_BASE}/event-types`)) ?? []
    );
  }

  /**
   * 分页查询当前工作租户下的开放应用。
   */
  async pageApps(params?: {
    current?: number;
    size?: number;
    appName?: string;
    appKey?: string;
    status?: OpenAppStatus;
  }): Promise<PageResult<OpenAppVO>> {
    return this.client.call<PageResult<OpenAppVO>>('GET', `${ADMIN_BASE}/apps/page`, { params });
  }

  /**
   * 更新开放应用配置（不支持更改 `appKey`）。
   */
  async updateApp(
    id: string,
    data: {
      appName: string;
      scopes: string[];
      ipWhitelist?: string | null;
      rateLimitPerMinute?: number | null;
      expireTime?: string | null;
      remark?: string | null;
    },
  ): Promise<void> {
    await this.client.call<void>('PUT', `${ADMIN_BASE}/apps/${encodeURIComponent(id)}`, { data });
  }

  /**
   * 删除开放应用。
   */
  async deleteApp(id: string): Promise<void> {
    await this.client.call<void>('DELETE', `${ADMIN_BASE}/apps/${encodeURIComponent(id)}`);
  }

  /**
   * 分页查询出站 Webhook 订阅端点。
   */
  async pageWebhooks(params?: {
    current?: number;
    size?: number;
    webhookName?: string;
    status?: OpenWebhookStatus;
    appId?: string;
  }): Promise<PageResult<OpenWebhookVO>> {
    return this.client.call<PageResult<OpenWebhookVO>>('GET', `${ADMIN_BASE}/webhooks/page`, {
      params,
    });
  }

  /**
   * 查询单个 Webhook 订阅端点详情。
   */
  async getWebhookDetail(id: string): Promise<OpenWebhookVO> {
    return this.client.call<OpenWebhookVO>('GET', `${ADMIN_BASE}/webhooks/${encodeURIComponent(id)}`);
  }

  /**
   * 新增出站 Webhook 订阅（用于 API 创建或 SSRF 负向校验前的直调对照）。
   */
  async createWebhook(data: {
    appId?: string | null;
    webhookName: string;
    targetUrl: string;
    subscribedEvents: string[];
    customHeaders?: Record<string, string>;
    timeoutMs?: number;
    maxRetries?: number;
    remark?: string;
  }): Promise<OpenWebhookSecretCreatedVO> {
    return this.client.call<OpenWebhookSecretCreatedVO>('POST', `${ADMIN_BASE}/webhooks`, { data });
  }

  /**
   * 原生请求创建 Webhook，校验被服务端 SSRF / URL 守卫拦截返回的业务错误码（如 `116015`）。
   */
  async createWebhookExpectError(
    data: {
      appId?: string | null;
      webhookName: string;
      targetUrl: string;
      subscribedEvents: string[];
      customHeaders?: Record<string, string>;
      timeoutMs?: number;
      maxRetries?: number;
    },
    expectedCodes: number[],
  ): Promise<ResultEnvelope<unknown>> {
    return this.client.callExpectBizError('POST', `${ADMIN_BASE}/webhooks`, expectedCodes, { data });
  }

  /**
   * 编辑出站 Webhook 订阅。
   */
  async updateWebhook(
    id: string,
    data: {
      appId?: string | null;
      webhookName: string;
      targetUrl: string;
      subscribedEvents: string[];
      customHeaders?: Record<string, string>;
      timeoutMs?: number;
      maxRetries?: number;
      remark?: string;
    },
  ): Promise<void> {
    await this.client.call<void>('PUT', `${ADMIN_BASE}/webhooks/${encodeURIComponent(id)}`, {
      data,
    });
  }

  /**
   * 尝试直接切换 Webhook 启停状态（用于验证熔断态不可绕过复位直接启用的 `116017` 防护）。
   */
  async updateWebhookStatusExpectError(
    id: string,
    status: OpenWebhookToggleStatus,
    expectedCodes: number[],
  ): Promise<ResultEnvelope<unknown>> {
    return this.client.callExpectBizError(
      'PUT',
      `${ADMIN_BASE}/webhooks/${encodeURIComponent(id)}/status`,
      expectedCodes,
      { data: { status } },
    );
  }

  /**
   * 触发 Webhook 测试推送。
   */
  async testWebhook(id: string): Promise<OpenWebhookTestResultVO> {
    return this.client.call<OpenWebhookTestResultVO>(
      'POST',
      `${ADMIN_BASE}/webhooks/${encodeURIComponent(id)}/test`,
    );
  }

  /**
   * 删除 Webhook 订阅端点。
   */
  async deleteWebhook(id: string): Promise<void> {
    await this.client.call<void>('DELETE', `${ADMIN_BASE}/webhooks/${encodeURIComponent(id)}`);
  }

  /**
   * 分页查询入站 API 调用审计日志。
   */
  async pageCallLogs(params?: {
    current?: number;
    size?: number;
    appId?: string;
    appKey?: string;
    httpStatus?: number;
    bizCode?: number;
  }): Promise<PageResult<OpenCallLogVO>> {
    return this.client.call<PageResult<OpenCallLogVO>>('GET', `${ADMIN_BASE}/call-logs/page`, {
      params,
    });
  }

  /**
   * 分页查询出站 Webhook 投递台账。
   */
  async pageWebhookLogs(params?: {
    current?: number;
    size?: number;
    webhookId?: string;
    eventId?: string;
    eventType?: string;
    deliveryStatus?: OpenWebhookDeliveryStatus;
    isTest?: 0 | 1;
  }): Promise<PageResult<OpenWebhookLogVO>> {
    return this.client.call<PageResult<OpenWebhookLogVO>>(
      'GET',
      `${ADMIN_BASE}/webhook-logs/page`,
      { params },
    );
  }
}

async function fetchOpenRaw(
  request: APIRequestContext,
  baseUrl: string,
  uri: string,
  headers: Record<string, string>,
  query?: Record<string, string | readonly string[]>,
): Promise<OpenPingRawResponse> {
  const cleanBase = baseUrl.replace(/\/+$/, '');
  const url = new URL(`${cleanBase}${uri}`);
  if (query) {
    for (const [key, value] of Object.entries(query)) {
      if (typeof value === 'string') {
        url.searchParams.append(key, value);
      } else {
        for (const item of value) {
          url.searchParams.append(key, item);
        }
      }
    }
  }
  const resp = await request.fetch(url.toString(), {
    method: 'GET',
    headers,
    timeout: 15_000,
  });
  const rawText = await resp.text();
  let envelope: Partial<ResultEnvelope<OpenPingVO>> | null = null;
  try {
    envelope = JSON.parse(rawText) as Partial<ResultEnvelope<OpenPingVO>>;
  } catch {
    envelope = null;
  }
  return {
    httpStatus: resp.status(),
    envelope,
    rawText,
    headers: resp.headers(),
  };
}

/**
 * 使用真实 HMAC-SHA256 签名请求入站开放探针 {@code GET /open/v1/ping}（可选附加外部伪造或管理会话请求头）。
 *
 * @param request Playwright {@link APIRequestContext}
 * @param baseUrl 后端网关/单体入口地址
 * @param options 凭据、可选重放时间戳/随机数与额外请求头
 * @return 完整 HTTP 状态、解析信封与响应头
 */
export async function callOpenPingSigned(
  request: APIRequestContext,
  baseUrl: string,
  options: {
    appKey: string;
    appSecret: string;
    timestamp?: string;
    nonce?: string;
    query?: Record<string, string | readonly string[]>;
    extraHeaders?: Record<string, string>;
  },
): Promise<{
  response: OpenPingRawResponse;
  signedHeaders: Record<string, string>;
}> {
  const uri = '/open/v1/ping';
  const signed = signOpenRequest({
    method: 'GET',
    uri,
    appKey: options.appKey,
    appSecret: options.appSecret,
    timestamp: options.timestamp,
    nonce: options.nonce,
    query: options.query,
  });
  const mergedHeaders: Record<string, string> = {
    ...signed.headers,
    ...options.extraHeaders,
  };
  const response = await fetchOpenRaw(request, baseUrl, uri, mergedHeaders, options.query);
  return {
    response,
    signedHeaders: signed.headers,
  };
}

/**
 * 直接以指定原始请求头请求 {@code GET /open/v1/ping}（用于缺失签名头、重放签名等负向探测）。
 */
export async function callOpenPingRaw(
  request: APIRequestContext,
  baseUrl: string,
  headers: Record<string, string> = {},
): Promise<OpenPingRawResponse> {
  return fetchOpenRaw(request, baseUrl, '/open/v1/ping', headers);
}
