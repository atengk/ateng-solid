import { expect, type APIRequestContext } from '@playwright/test';
import type { PageResult, ResultEnvelope, SolidApiClient } from './api-client';

/**
 * `ext-pay` 统一商业支付中心强类型黑盒 REST 客户端（对齐后端 7 控制器 28 端点）：
 * 全部雪花主外键严格声明为 `string`，金额以两位小数字符串传递；内置 `multipart/form-data`
 * 对账单上传及零会话 Cookie 原生 `/public/ext/pay/notify/**` 直投辅助。
 *
 * @author Ateng
 * @since 2026-12-17
 */

export type PayChannelType = 'WECHAT_PAY' | 'ALIPAY' | 'MOCK';
export type PayTradeScene = 'NATIVE' | 'JSAPI' | 'H5' | 'APP' | 'PC_PAGE';
export type PayOrderStatus = 'WAITING' | 'SUCCESS' | 'CLOSED' | 'EXPIRED';
export type PayOrderRefundStatus = 'NONE' | 'PARTIAL' | 'FULL';
export type PayRefundStatus = 'PENDING' | 'SUCCESS' | 'FAILED';
export type PayNotifyVerifyStatus = 'VERIFIED' | 'VERIFY_FAILED' | 'REJECTED';
export type PayNotifyProcessStatus = 'PROCESSED' | 'IGNORED_DUPLICATE' | 'FAILED';
export type PayReconcileBillType = 'ALL' | 'SUCCESS' | 'REFUND';
export type PayReconcileSourceMode = 'CHANNEL_DOWNLOAD' | 'MOCK_GENERATE' | 'MANUAL_UPLOAD';
export type PayReconcileBatchStatus = 'RUNNING' | 'MATCHED' | 'HAS_DIFF' | 'FAILED';
export type PayReconcileDiffType =
  | 'CHANNEL_ONLY'
  | 'LOCAL_ONLY'
  | 'AMOUNT_MISMATCH'
  | 'STATUS_MISMATCH'
  | 'REFUND_MISMATCH';
export type PayReconcileHandleStatus = 'PENDING' | 'AUTO_FIXED' | 'HANDLED' | 'IGNORED';

export interface PayMerchantPublicConfig {
  appId?: string | null;
  appPayAppId?: string | null;
  mchId?: string | null;
  merchantSerialNumber?: string | null;
  verifyMode?: 'PUBLIC_KEY' | 'AUTO_CERT' | string | null;
  wechatPayPublicKeyId?: string | null;
  signType?: string | null;
  certMode?: boolean | null;
  serverUrl?: string | null;
  returnUrl?: string | null;
  defaultExpireMinutes?: number | null;
  notifyBaseUrl?: string | null;
}

export interface PayMerchantSecretConfig {
  privateKeyPem?: string | null;
  apiV3Key?: string | null;
  wechatPayPublicKey?: string | null;
  privateKey?: string | null;
  alipayPublicKey?: string | null;
  appCertContent?: string | null;
  alipayCertContent?: string | null;
  alipayRootCertContent?: string | null;
  mockSecret?: string | null;
}

export interface PayMerchantSecretStatusVO {
  privateKeyPemConfigured: boolean;
  privateKeyPemMasked?: string | null;
  apiV3KeyConfigured: boolean;
  apiV3KeyMasked?: string | null;
  wechatPayPublicKeyConfigured: boolean;
  wechatPayPublicKeyMasked?: string | null;
  privateKeyConfigured: boolean;
  privateKeyMasked?: string | null;
  alipayPublicKeyConfigured: boolean;
  alipayPublicKeyMasked?: string | null;
  appCertConfigured: boolean;
  alipayCertConfigured: boolean;
  alipayRootCertConfigured: boolean;
  mockSecretConfigured: boolean;
  mockSecretMasked?: string | null;
}

export interface PayMerchantPageItemVO {
  id: string;
  merchantName: string;
  merchantCode: string;
  channelType: PayChannelType;
  appId?: string | null;
  externalMchId?: string | null;
  verifyMode: string;
  notifyUrl: string;
  notifyTokenMasked: string;
  isDefault: boolean;
  enabled: boolean;
  secretStatus: PayMerchantSecretStatusVO;
  remark?: string | null;
  createTime: string;
  updateTime: string;
}

export interface PayMerchantDetailVO extends PayMerchantPageItemVO {
  publicConfig: PayMerchantPublicConfig;
}

export interface PayMerchantOptionVO {
  id: string;
  merchantCode: string;
  merchantName: string;
  channelType: PayChannelType;
  isDefault: boolean;
}

export interface PayMerchantCreateRequest {
  merchantName: string;
  merchantCode: string;
  channelType: PayChannelType;
  publicConfig?: PayMerchantPublicConfig;
  secretConfig?: PayMerchantSecretConfig;
  isDefault?: boolean;
  enabled?: boolean;
  remark?: string | null;
}

export interface PayMerchantUpdateRequest {
  merchantName: string;
  publicConfig?: PayMerchantPublicConfig;
  secretConfig?: PayMerchantSecretConfig;
  clearSecretFields?: string[];
  isDefault?: boolean;
  remark?: string | null;
}

export interface PayRefundItemVO {
  id: string;
  refundNo: string;
  outRefundBizNo?: string | null;
  payOrderId: string;
  payOrderNo: string;
  merchantId: string;
  channelType: PayChannelType;
  refundAmount: string;
  status: PayRefundStatus;
  reason?: string | null;
  channelRefundNo?: string | null;
  userReceivedAccount?: string | null;
  failReason?: string | null;
  refundTime?: string | null;
  createTime: string;
  updateTime: string;
}

export interface PayOrderPageItemVO {
  id: string;
  payOrderNo: string;
  merchantId: string;
  merchantCode: string;
  channelType: PayChannelType;
  tradeScene: PayTradeScene;
  bizType: string;
  bizOrderNo: string;
  subject: string;
  totalAmount: string;
  paidAmount: string;
  refundedAmount: string;
  currency: string;
  status: PayOrderStatus;
  refundStatus: PayOrderRefundStatus;
  channelTradeNo?: string | null;
  sandboxTest: boolean;
  expireTime: string;
  payTime?: string | null;
  closeTime?: string | null;
  createTime: string;
}

export interface PayOrderDetailVO extends PayOrderPageItemVO {
  idempotencyKey?: string | null;
  description?: string | null;
  refundableAmount: string;
  payerIdentity?: string | null;
  payPayloadJson?: string | null;
  attach?: string | null;
  clientIp?: string | null;
  notifyUrl: string;
  closeReason?: string | null;
  updateTime: string;
  refunds: PayRefundItemVO[];
}

export interface PayNotifyLogPageItemVO {
  id: string;
  merchantId: string | null;
  merchantCode?: string | null;
  channelType: PayChannelType;
  notifyTokenMasked: string;
  notifyEventType: string;
  payOrderNo?: string | null;
  refundNo?: string | null;
  channelTradeNo?: string | null;
  verifyStatus: PayNotifyVerifyStatus;
  processStatus: PayNotifyProcessStatus;
  httpStatus: number;
  clientIp?: string | null;
  errorMessage?: string | null;
  durationMs: number;
  replayCount: number;
  replayable: boolean;
  createTime: string;
}

export interface PayNotifyLogDetailVO extends PayNotifyLogPageItemVO {
  headersJson?: string | null;
  requestBody?: string | null;
  responseBody?: string | null;
}

export interface PayReconcileBatchVO {
  id: string;
  batchNo: string;
  merchantId: string;
  merchantCode: string;
  channelType: PayChannelType;
  billDate: string;
  billType: PayReconcileBillType;
  sourceMode: PayReconcileSourceMode;
  latest: boolean;
  status: PayReconcileBatchStatus;
  channelTotalCount: number;
  channelTotalAmount: string;
  channelRefundAmount: string;
  localTotalCount: number;
  localTotalAmount: string;
  localRefundAmount: string;
  diffCount: number;
  unresolvedDiffCount: number;
  errorMessage?: string | null;
  createBy?: string | null;
  createTime: string;
  finishTime?: string | null;
}

export interface PayReconcileDiffVO {
  id: string;
  batchId: string;
  merchantId: string;
  billDate: string;
  diffType: PayReconcileDiffType;
  payOrderNo?: string | null;
  refundNo?: string | null;
  channelTradeNo?: string | null;
  channelAmount: string | null;
  localAmount: string | null;
  channelState?: string | null;
  localState?: string | null;
  rawLineJson?: string | null;
  handleStatus: PayReconcileHandleStatus;
  handleRemark?: string | null;
  handledBy?: string | null;
  handledTime?: string | null;
  syncFixable: boolean;
  createTime: string;
}

export interface PaySandboxOrderVO {
  payOrderNo: string;
  channelType: PayChannelType;
  tradeScene: PayTradeScene;
  merchantCode: string;
  status: PayOrderStatus;
  amount: string;
  qrCode?: string | null;
  payUrl?: string | null;
  formHtml?: string | null;
  orderString?: string | null;
  prepayId?: string | null;
  jsapiParamsJson?: string | null;
  appParamsJson?: string | null;
  expireTime: string;
}

export interface PaySandboxMockNotifyVO {
  payOrderNo: string;
  refundNo?: string | null;
  eventType: 'PAYMENT' | 'ORDER_CLOSED' | 'REFUND';
  notifyHttpStatus: number;
  notifyResponseBody?: string | null;
  orderStatus: PayOrderStatus;
  orderRefundStatus: PayOrderRefundStatus;
}

export interface RawPublicNotifyResult {
  status: number;
  headers: Record<string, string>;
  bodyText: string;
}

const ADMIN_PAY_BASE = '/admin/ext/pay';
const HTTP_TIMEOUT_MS = 30_000;

export class ExtPayApiClient {
  private readonly client: SolidApiClient;
  private readonly request: APIRequestContext;
  private readonly apiBaseUrl: string;
  private readonly auth: { token: string; tenantId: string };

  /**
   * 构造统一商业支付中心 E2E 黑盒 REST 客户端。
   *
   * @param client     已认证 {@link SolidApiClient}
   * @param request    Playwright {@link APIRequestContext}
   * @param apiBaseUrl 后端基地址
   * @param auth       管理端令牌与目标租户视角 ID
   */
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

  // ==================== 商户通道配置 (/merchants) ====================

  async pageMerchants(params: Record<string, string | number | boolean | undefined> = {}): Promise<PageResult<PayMerchantPageItemVO>> {
    return this.client.call<PageResult<PayMerchantPageItemVO>>('GET', `${ADMIN_PAY_BASE}/merchants/page`, {
      params: { current: 1, size: 20, ...params },
    });
  }

  async listMerchantOptions(channelType?: PayChannelType): Promise<PayMerchantOptionVO[]> {
    return this.client.call<PayMerchantOptionVO[]>('GET', `${ADMIN_PAY_BASE}/merchants/options`, {
      params: channelType ? { channelType } : undefined,
    });
  }

  async getMerchantDetail(id: string): Promise<PayMerchantDetailVO> {
    return this.client.call<PayMerchantDetailVO>(
      'GET',
      `${ADMIN_PAY_BASE}/merchants/${encodeURIComponent(id)}`,
    );
  }

  async getMerchantDetailExpectError(
    id: string,
    expectedCodes: number[],
  ): Promise<ResultEnvelope<unknown>> {
    return this.client.callExpectBizError(
      'GET',
      `${ADMIN_PAY_BASE}/merchants/${encodeURIComponent(id)}`,
      expectedCodes,
    );
  }

  async createMerchant(payload: PayMerchantCreateRequest): Promise<PayMerchantDetailVO> {
    return this.client.call<PayMerchantDetailVO>('POST', `${ADMIN_PAY_BASE}/merchants`, {
      data: payload,
    });
  }

  async createMerchantExpectError(
    payload: PayMerchantCreateRequest,
    expectedCodes: number[],
  ): Promise<ResultEnvelope<unknown>> {
    return this.client.callExpectBizError('POST', `${ADMIN_PAY_BASE}/merchants`, expectedCodes, {
      data: payload,
    });
  }

  async updateMerchant(id: string, payload: PayMerchantUpdateRequest): Promise<PayMerchantDetailVO> {
    return this.client.call<PayMerchantDetailVO>(
      'PUT',
      `${ADMIN_PAY_BASE}/merchants/${encodeURIComponent(id)}`,
      { data: payload },
    );
  }

  async updateMerchantExpectError(
    id: string,
    payload: PayMerchantUpdateRequest,
    expectedCodes: number[],
  ): Promise<ResultEnvelope<unknown>> {
    return this.client.callExpectBizError(
      'PUT',
      `${ADMIN_PAY_BASE}/merchants/${encodeURIComponent(id)}`,
      expectedCodes,
      { data: payload },
    );
  }

  async updateMerchantStatus(id: string, enabled: boolean): Promise<PayMerchantDetailVO> {
    return this.client.call<PayMerchantDetailVO>(
      'PUT',
      `${ADMIN_PAY_BASE}/merchants/${encodeURIComponent(id)}/status`,
      { data: { enabled } },
    );
  }

  async rotateNotifyToken(id: string): Promise<PayMerchantDetailVO> {
    return this.client.call<PayMerchantDetailVO>(
      'POST',
      `${ADMIN_PAY_BASE}/merchants/${encodeURIComponent(id)}/rotate-notify-token`,
    );
  }

  async deleteMerchants(ids: readonly string[]): Promise<void> {
    await this.client.call<void>(
      'DELETE',
      `${ADMIN_PAY_BASE}/merchants/${ids.map((id) => encodeURIComponent(id)).join(',')}`,
    );
  }

  async deleteMerchantsExpectError(
    ids: readonly string[],
    expectedCodes: number[],
  ): Promise<ResultEnvelope<unknown>> {
    return this.client.callExpectBizError(
      'DELETE',
      `${ADMIN_PAY_BASE}/merchants/${ids.map((id) => encodeURIComponent(id)).join(',')}`,
      expectedCodes,
    );
  }

  // ==================== 支付订单台账 (/orders) ====================

  async pageOrders(params: Record<string, string | number | boolean | undefined> = {}): Promise<PageResult<PayOrderPageItemVO>> {
    return this.client.call<PageResult<PayOrderPageItemVO>>('GET', `${ADMIN_PAY_BASE}/orders/page`, {
      params: { current: 1, size: 20, ...params },
    });
  }

  async getOrderDetail(id: string): Promise<PayOrderDetailVO> {
    return this.client.call<PayOrderDetailVO>(
      'GET',
      `${ADMIN_PAY_BASE}/orders/${encodeURIComponent(id)}`,
    );
  }

  async syncOrder(id: string): Promise<PayOrderDetailVO> {
    return this.client.call<PayOrderDetailVO>(
      'POST',
      `${ADMIN_PAY_BASE}/orders/${encodeURIComponent(id)}/sync`,
    );
  }

  async closeOrder(id: string, reason?: string): Promise<PayOrderDetailVO> {
    return this.client.call<PayOrderDetailVO>(
      'POST',
      `${ADMIN_PAY_BASE}/orders/${encodeURIComponent(id)}/close`,
      { data: { reason } },
    );
  }

  async closeOrderExpectError(
    id: string,
    expectedCodes: number[],
    reason?: string,
  ): Promise<ResultEnvelope<unknown>> {
    return this.client.callExpectBizError(
      'POST',
      `${ADMIN_PAY_BASE}/orders/${encodeURIComponent(id)}/close`,
      expectedCodes,
      { data: { reason } },
    );
  }

  // ==================== 退款单台账 (/refunds) ====================

  async pageRefunds(params: Record<string, string | number | boolean | undefined> = {}): Promise<PageResult<PayRefundItemVO>> {
    return this.client.call<PageResult<PayRefundItemVO>>('GET', `${ADMIN_PAY_BASE}/refunds/page`, {
      params: { current: 1, size: 20, ...params },
    });
  }

  async getRefundDetail(id: string): Promise<PayRefundItemVO> {
    return this.client.call<PayRefundItemVO>(
      'GET',
      `${ADMIN_PAY_BASE}/refunds/${encodeURIComponent(id)}`,
    );
  }

  async createRefund(payload: {
    payOrderNo: string;
    refundAmount: string;
    outRefundBizNo?: string;
    reason?: string;
  }): Promise<PayRefundItemVO> {
    return this.client.call<PayRefundItemVO>('POST', `${ADMIN_PAY_BASE}/refunds`, {
      data: payload,
    });
  }

  async createRefundExpectError(
    payload: {
      payOrderNo: string;
      refundAmount: string;
      outRefundBizNo?: string;
      reason?: string;
    },
    expectedCodes: number[],
  ): Promise<ResultEnvelope<unknown>> {
    return this.client.callExpectBizError('POST', `${ADMIN_PAY_BASE}/refunds`, expectedCodes, {
      data: payload,
    });
  }

  async createRefundRaw(payload: {
    payOrderNo: string;
    refundAmount: string;
    outRefundBizNo?: string;
    reason?: string;
  }): Promise<{ status: number; envelope: ResultEnvelope<PayRefundItemVO | null> }> {
    const resp = await this.client.fetchRaw('POST', `${ADMIN_PAY_BASE}/refunds`, {
      data: payload,
    });
    const text = await resp.text();
    return {
      status: resp.status(),
      envelope: JSON.parse(text) as ResultEnvelope<PayRefundItemVO | null>,
    };
  }

  async syncRefund(id: string): Promise<PayRefundItemVO> {
    return this.client.call<PayRefundItemVO>(
      'POST',
      `${ADMIN_PAY_BASE}/refunds/${encodeURIComponent(id)}/sync`,
    );
  }

  // ==================== 异步回调通知日志 (/notify-logs) ====================

  async pageNotifyLogs(params: Record<string, string | number | boolean | undefined> = {}): Promise<PageResult<PayNotifyLogPageItemVO>> {
    return this.client.call<PageResult<PayNotifyLogPageItemVO>>(
      'GET',
      `${ADMIN_PAY_BASE}/notify-logs/page`,
      { params: { current: 1, size: 20, ...params } },
    );
  }

  async getNotifyLogDetail(id: string): Promise<PayNotifyLogDetailVO> {
    return this.client.call<PayNotifyLogDetailVO>(
      'GET',
      `${ADMIN_PAY_BASE}/notify-logs/${encodeURIComponent(id)}`,
    );
  }

  async replayNotifyLog(id: string): Promise<PayNotifyLogDetailVO> {
    return this.client.call<PayNotifyLogDetailVO>(
      'POST',
      `${ADMIN_PAY_BASE}/notify-logs/${encodeURIComponent(id)}/replay`,
    );
  }

  async replayNotifyLogExpectError(
    id: string,
    expectedCodes: number[],
  ): Promise<ResultEnvelope<unknown>> {
    return this.client.callExpectBizError(
      'POST',
      `${ADMIN_PAY_BASE}/notify-logs/${encodeURIComponent(id)}/replay`,
      expectedCodes,
    );
  }

  // ==================== 日终三源对账与差异处置 (/reconcile) ====================

  async pageReconcileBatches(params: Record<string, string | number | boolean | undefined> = {}): Promise<PageResult<PayReconcileBatchVO>> {
    return this.client.call<PageResult<PayReconcileBatchVO>>(
      'GET',
      `${ADMIN_PAY_BASE}/reconcile/batches/page`,
      { params: { current: 1, size: 20, ...params } },
    );
  }

  async triggerReconcile(payload: {
    merchantId: string;
    billDate: string;
    billType?: PayReconcileBillType;
    injectChannelOnly?: boolean;
    injectDropLocal?: boolean;
    injectAmountMismatch?: boolean;
    injectStatusMismatch?: boolean;
    injectRefundMismatch?: boolean;
  }): Promise<PayReconcileBatchVO> {
    return this.client.call<PayReconcileBatchVO>(
      'POST',
      `${ADMIN_PAY_BASE}/reconcile/batches/trigger`,
      { data: payload },
    );
  }

  async uploadReconcileBill(input: {
    merchantId: string;
    billDate: string;
    billType?: PayReconcileBillType;
    fileName: string;
    mimeType: string;
    buffer: Buffer;
  }): Promise<PayReconcileBatchVO> {
    const resp = await this.request.fetch(`${this.apiBaseUrl}${ADMIN_PAY_BASE}/reconcile/batches/upload`, {
      method: 'POST',
      headers: {
        'satoken-admin': this.auth.token,
        'X-Tenant-Id': this.auth.tenantId,
      },
      multipart: {
        merchantId: input.merchantId,
        billDate: input.billDate,
        billType: input.billType ?? 'ALL',
        file: {
          name: input.fileName,
          mimeType: input.mimeType,
          buffer: input.buffer,
        },
      },
      timeout: HTTP_TIMEOUT_MS,
    });
    expect(resp.status(), '上传离线对账单应返回 HTTP 200').toBe(200);
    const envelope = JSON.parse(await resp.text()) as ResultEnvelope<PayReconcileBatchVO>;
    expect(envelope.code, `上传离线对账单业务失败: ${envelope.msg}`).toBe(200);
    return envelope.data;
  }

  async uploadReconcileBillExpectError(
    input: {
      merchantId: string;
      billDate: string;
      billType?: PayReconcileBillType;
      fileName: string;
      mimeType: string;
      buffer: Buffer;
    },
    expectedCodes: number[],
  ): Promise<ResultEnvelope<unknown>> {
    const resp = await this.request.fetch(`${this.apiBaseUrl}${ADMIN_PAY_BASE}/reconcile/batches/upload`, {
      method: 'POST',
      headers: {
        'satoken-admin': this.auth.token,
        'X-Tenant-Id': this.auth.tenantId,
      },
      multipart: {
        merchantId: input.merchantId,
        billDate: input.billDate,
        billType: input.billType ?? 'ALL',
        file: {
          name: input.fileName,
          mimeType: input.mimeType,
          buffer: input.buffer,
        },
      },
      timeout: HTTP_TIMEOUT_MS,
    });
    const envelope = JSON.parse(await resp.text()) as ResultEnvelope<unknown>;
    expect(
      expectedCodes,
      `上传非法对账单预期错误码 [${expectedCodes.join(', ')}]，实际收到 code=${envelope.code}`,
    ).toContain(envelope.code);
    return envelope;
  }

  async pageReconcileDiffs(params: Record<string, string | number | boolean | undefined> = {}): Promise<PageResult<PayReconcileDiffVO>> {
    return this.client.call<PageResult<PayReconcileDiffVO>>(
      'GET',
      `${ADMIN_PAY_BASE}/reconcile/diffs/page`,
      { params: { current: 1, size: 50, ...params } },
    );
  }

  async syncFixDiff(diffId: string): Promise<PayReconcileDiffVO> {
    return this.client.call<PayReconcileDiffVO>(
      'POST',
      `${ADMIN_PAY_BASE}/reconcile/diffs/${encodeURIComponent(diffId)}/sync-fix`,
    );
  }

  async handleDiff(
    diffId: string,
    payload: { handleStatus: 'HANDLED' | 'IGNORED'; handleRemark: string },
  ): Promise<PayReconcileDiffVO> {
    return this.client.call<PayReconcileDiffVO>(
      'POST',
      `${ADMIN_PAY_BASE}/reconcile/diffs/${encodeURIComponent(diffId)}/handle`,
      { data: payload },
    );
  }

  async handleDiffExpectError(
    diffId: string,
    payload: { handleStatus: 'HANDLED' | 'IGNORED'; handleRemark: string },
    expectedCodes: number[],
  ): Promise<ResultEnvelope<unknown>> {
    return this.client.callExpectBizError(
      'POST',
      `${ADMIN_PAY_BASE}/reconcile/diffs/${encodeURIComponent(diffId)}/handle`,
      expectedCodes,
      { data: payload },
    );
  }

  // ==================== 沙箱收银测试 (/sandbox) ====================

  async createSandboxOrder(payload: {
    merchantId: string;
    tradeScene?: PayTradeScene;
    amount: string;
    subject?: string;
    expireMinutes?: number;
  }): Promise<PaySandboxOrderVO> {
    return this.client.call<PaySandboxOrderVO>('POST', `${ADMIN_PAY_BASE}/sandbox/create-order`, {
      data: { tradeScene: 'NATIVE', ...payload },
    });
  }

  async createSandboxOrderExpectError(
    payload: {
      merchantId: string;
      tradeScene?: PayTradeScene;
      amount: string;
      subject?: string;
    },
    expectedCodes: number[],
  ): Promise<ResultEnvelope<unknown>> {
    return this.client.callExpectBizError(
      'POST',
      `${ADMIN_PAY_BASE}/sandbox/create-order`,
      expectedCodes,
      { data: { tradeScene: 'NATIVE', ...payload } },
    );
  }

  async triggerSandboxMockNotify(payload: {
    payOrderNo: string;
    eventType: 'PAYMENT' | 'ORDER_CLOSED' | 'REFUND';
    refundNo?: string;
    refundAmount?: string;
    reason?: string;
  }): Promise<PaySandboxMockNotifyVO> {
    return this.client.call<PaySandboxMockNotifyVO>(
      'POST',
      `${ADMIN_PAY_BASE}/sandbox/mock-notify`,
      { data: payload },
    );
  }
}

/**
 * 使用绝对无会话、零 Cookie、零管理端认证头的独立请求向 `/public/ext/pay/notify/{channel}/{notifyToken}`
 * 投递原生异步通知载荷（验证网关放行、头/表单体零篡改透传及原生应答格式）。
 *
 * @param request     无历史 Cookie 的独立 {@link APIRequestContext}
 * @param apiBaseUrl  后端或 Cloud 网关基地址
 * @param channel     渠道路径段（`wechat` / `alipay` / `mock` 等）
 * @param notifyToken 24 位防伪回调令牌
 * @param options     请求正文、`Content-Type` 与额外请求头
 * @return {@link RawPublicNotifyResult}
 */
export async function sendRawPublicNotify(
  request: APIRequestContext,
  apiBaseUrl: string,
  channel: string,
  notifyToken: string,
  options: {
    body: string | Buffer;
    contentType: string;
    headers?: Record<string, string>;
  },
): Promise<RawPublicNotifyResult> {
  const cleanBase = apiBaseUrl.replace(/\/+$/, '');
  const resp = await request.fetch(
    `${cleanBase}/public/ext/pay/notify/${encodeURIComponent(channel)}/${encodeURIComponent(notifyToken)}`,
    {
      method: 'POST',
      headers: {
        'Content-Type': options.contentType,
        ...(options.headers ?? {}),
      },
      data: options.body,
      timeout: HTTP_TIMEOUT_MS,
    },
  );
  return {
    status: resp.status(),
    headers: resp.headers(),
    bodyText: await resp.text(),
  };
}
