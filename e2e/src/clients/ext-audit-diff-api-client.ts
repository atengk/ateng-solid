import { expect } from '@playwright/test';
import type { PageResult, ResultEnvelope, SolidApiClient } from './api-client';
import type {
  AuditDiffBizTypeVO,
  AuditDiffDetailVO,
  AuditDiffSummaryVO,
  AuditDiffTraceListVO,
} from '../core/ext-audit-diff-rules';

/**
 * `ext-audit-diff` 字段级数据变更审计只读 `/admin/ext/audit-diff/**` API 客户端：
 * 对齐服务端 4 个严格只读端点，并内置写方法 `405`/参数错码 `121001~121004`/停用态 `404` 验证辅助方法。
 *
 * @author Ateng
 * @since 2026-12-15
 */

export interface AuditDiffPageParams {
  current?: number;
  size?: number;
  bizType?: string;
  bizId?: string;
  operateType?: number;
  traceId?: string;
  operatorUserName?: string;
  keyword?: string;
  beginTime?: string;
  endTime?: string;
}

export class ExtAuditDiffApiClient {
  private readonly api: SolidApiClient;

  /**
   * 基于既有 {@link SolidApiClient} 实例构造变更审计扩展客户端。
   *
   * @param api 已绑定令牌与工作租户视角的客户端实例
   */
  constructor(api: SolidApiClient) {
    this.api = api;
  }

  /**
   * 派生绑定不同身份令牌或工作租户的新客户端实例。
   *
   * @param token    会话令牌（匿名对比可传空串）
   * @param tenantId 目标工作租户 ID
   * @return 新的 {@link ExtAuditDiffApiClient}
   */
  withAuth(token: string, tenantId?: string): ExtAuditDiffApiClient {
    return new ExtAuditDiffApiClient(this.api.withAuth(token, tenantId));
  }

  /**
   * 切换工作租户请求头并返回新客户端实例。
   *
   * @param tenantId 目标工作租户 ID
   * @return 新的 {@link ExtAuditDiffApiClient}
   */
  withTenant(tenantId: string): ExtAuditDiffApiClient {
    return new ExtAuditDiffApiClient(this.api.withTenant(tenantId));
  }

  /**
   * 分页查询当前工作租户的数据变更审计摘要列表。
   *
   * @param params 分页与筛选参数
   * @return 摘要分页结果
   */
  async page(params: AuditDiffPageParams = {}): Promise<PageResult<AuditDiffSummaryVO>> {
    return this.api.call<PageResult<AuditDiffSummaryVO>>('GET', '/admin/ext/audit-diff/page', {
      params: {
        current: params.current ?? 1,
        size: params.size ?? 20,
        bizType: params.bizType,
        bizId: params.bizId,
        operateType: params.operateType,
        traceId: params.traceId,
        operatorUserName: params.operatorUserName,
        keyword: params.keyword,
        beginTime: params.beginTime,
        endTime: params.endTime,
      },
    });
  }

  /**
   * 按主键查询当前工作租户的变更审计完整详情。
   *
   * @param id 变更审计主键 ID
   * @return 完整详情对象
   */
  async getDetail(id: string): Promise<AuditDiffDetailVO> {
    return this.api.call<AuditDiffDetailVO>(
      'GET',
      `/admin/ext/audit-diff/${encodeURIComponent(id)}`,
    );
  }

  /**
   * 按全链路追踪号聚合查询关联字段变更详情列表。
   *
   * @param traceId 全链路追踪标识
   * @param limit   可选返回上限
   * @return 关联变更记录响应
   */
  async listByTrace(traceId: string, limit?: number): Promise<AuditDiffTraceListVO> {
    return this.api.call<AuditDiffTraceListVO>('GET', '/admin/ext/audit-diff/by-trace', {
      params: {
        traceId,
        limit,
      },
    });
  }

  /**
   * 查询已注册的受审计业务对象类型清单。
   *
   * @return 业务类型选项列表
   */
  async listBizTypes(): Promise<AuditDiffBizTypeVO[]> {
    const data = await this.api.call<AuditDiffBizTypeVO[]>(
      'GET',
      '/admin/ext/audit-diff/biz-types',
    );
    return data ?? [];
  }

  /**
   * 发起分页查询并断言返回预期业务错误码（如非法时间区间 {@code 121002} 或越权 `403`）。
   */
  async pageExpectError(
    params: AuditDiffPageParams,
    expectedCodes: number[],
  ): Promise<ResultEnvelope<unknown>> {
    return this.api.callExpectBizError('GET', '/admin/ext/audit-diff/page', expectedCodes, {
      params: {
        current: params.current ?? 1,
        size: params.size ?? 20,
        bizType: params.bizType,
        bizId: params.bizId,
        operateType: params.operateType,
        traceId: params.traceId,
        operatorUserName: params.operatorUserName,
        keyword: params.keyword,
        beginTime: params.beginTime,
        endTime: params.endTime,
      },
    });
  }

  /**
   * 发起按主键查询并断言返回预期业务错误码（如跨租户防枚举 {@code 121001}）。
   */
  async getDetailExpectError(
    id: string,
    expectedCodes: number[],
  ): Promise<ResultEnvelope<unknown>> {
    return this.api.callExpectBizError(
      'GET',
      `/admin/ext/audit-diff/${encodeURIComponent(id)}`,
      expectedCodes,
    );
  }

  /**
   * 发起按追踪号聚合查询并断言返回预期错误码（如空或非法格式 {@code 121004}）。
   */
  async listByTraceExpectError(
    traceId: string,
    expectedCodes: number[],
    limit?: number,
  ): Promise<ResultEnvelope<unknown>> {
    return this.api.callExpectBizError('GET', '/admin/ext/audit-diff/by-trace', expectedCodes, {
      params: {
        traceId,
        limit,
      },
    });
  }

  /**
   * 验证扩展严禁暴露写/删接口（返回 `405` / `404` / `403`）。
   */
  async expectWriteMethodRejected(
    method: 'POST' | 'PUT' | 'DELETE',
    pathSuffix = '',
    contextLabel = 'ext-audit-diff 写接口拒止',
  ): Promise<void> {
    const cleanSuffix = pathSuffix ? `/${pathSuffix.replace(/^\/+/, '')}` : '';
    const endpoint = `/admin/ext/audit-diff${cleanSuffix}`;
    const raw = await this.api.fetchRaw(method, endpoint, {
      data: method === 'DELETE' ? undefined : {},
    });
    const body = (await raw.json().catch(() => ({}))) as { code?: number; msg?: string };
    const acceptedStatuses = new Set([403, 404, 405]);
    expect(
      acceptedStatuses.has(raw.status()) || (body.code !== undefined && acceptedStatuses.has(body.code)),
      `${contextLabel} (${method} ${endpoint}) 应返回 405/404/403，实际 HTTP=${raw.status()} code=${String(body.code)}`,
    ).toBe(true);
  }
}
