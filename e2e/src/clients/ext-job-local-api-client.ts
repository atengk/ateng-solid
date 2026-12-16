import { assertTestPrefix } from '../core/guards';
import type { PageResult, ResultEnvelope, SolidApiClient } from './api-client';

/**
 * ext-job-local 平台轻量定时任务与执行日志全栈黑盒 API 客户端（严格遵循 `/admin/ext/job-local/**` 契约，雪花主键全量按 `string` 传输）。
 *
 * @author Ateng
 * @since 2026-12-08
 */

export type JobSource = 'STATIC' | 'DYNAMIC';
export type JobRuntimeState = 'REGISTERED' | 'UNREGISTERED' | 'MISSING_HANDLER';
export type LocalJobStatus = 'RUNNING' | 'PAUSED';
export type EditableJobTriggerType = 'CRON' | 'FIXED_RATE' | 'FIXED_DELAY' | 'MANUAL';
export type LocalJobTriggerType = EditableJobTriggerType;
export type LocalJobStrategy = 'DISCARD' | 'QUEUE' | 'CONCURRENT' | 'INTERRUPT';
export type LocalJobTenantMode = 'IGNORE' | 'PARAM' | 'ITERATE';
export type JobLogStatus =
  | 'SUCCESS'
  | 'PARTIAL_SUCCESS'
  | 'FAILED'
  | 'TIMEOUT'
  | 'DISCARDED'
  | 'SKIPPED_CLUSTER_LOCKED'
  | 'CLUSTER_LOCK_ERROR';

export interface JobPageQuery {
  current?: number;
  size?: number;
  jobName?: string;
  jobSource?: JobSource;
  status?: LocalJobStatus;
  triggerType?: EditableJobTriggerType;
}

export interface JobInfoVO {
  id: string;
  jobName: string;
  jobSource: JobSource;
  handlerCode?: string | null;
  handlerDisplayName?: string | null;
  triggerType: LocalJobTriggerType;
  zone?: string | null;
  effectiveZone?: string | null;
  cronExpression?: string | null;
  fixedRateMs?: number | null;
  fixedDelayMs?: number | null;
  status: LocalJobStatus;
  runtimeState: JobRuntimeState;
  clusterLock: boolean;
  clusterLockAutoRenew?: boolean | null;
  effectiveClusterLockAutoRenew?: boolean | null;
  tenantMode: LocalJobTenantMode;
  description?: string | null;
  nextExecutionTime?: string | null;
  executing: boolean;
  clusterLocked: boolean;
  lastFireTime?: string | null;
  lastFinishTime?: string | null;
  lastDurationMs?: number | null;
  lastStatus?: JobLogStatus | null;
  lastTraceId?: string | null;
  lastResultMsg?: string | null;
  createTime: string;
  updateTime: string;
}

export interface JobDetailVO extends JobInfoVO {
  initialDelayMs?: number | null;
  strategy: LocalJobStrategy;
  timeoutMs?: number | null;
  maxRetries: number;
  retryIntervalMs: number;
  clusterLockLeaseMs: number;
  clusterLockMinHoldMs?: number | null;
  fallbackMethod?: string | null;
  tenantConcurrency: number;
  defaultParams?: string | null;
  remark?: string | null;
  createBy?: string | null;
  updateBy?: string | null;
}

export interface JobCreateRequest {
  jobName: string;
  handlerCode: string;
  triggerType: EditableJobTriggerType;
  zone?: string | null;
  cronExpression?: string;
  fixedRateMs?: number;
  fixedDelayMs?: number;
  initialDelayMs?: number;
  strategy?: LocalJobStrategy;
  timeoutMs?: number;
  maxRetries?: number;
  retryIntervalMs?: number;
  clusterLock?: boolean;
  clusterLockAutoRenew?: boolean | null;
  clusterLockLeaseMs?: number;
  clusterLockMinHoldMs?: number;
  tenantMode?: LocalJobTenantMode;
  tenantConcurrency?: number;
  status?: LocalJobStatus;
  description?: string;
  defaultParams?: string;
  remark?: string;
}

export interface JobUpdateRequest {
  jobName?: string;
  handlerCode?: string;
  triggerType?: EditableJobTriggerType;
  zone?: string | null;
  cronExpression?: string;
  fixedRateMs?: number;
  fixedDelayMs?: number;
  initialDelayMs?: number;
  strategy?: LocalJobStrategy;
  timeoutMs?: number;
  maxRetries?: number;
  retryIntervalMs?: number;
  clusterLock?: boolean;
  clusterLockAutoRenew?: boolean | null;
  clearClusterLockAutoRenew?: boolean;
  clusterLockLeaseMs?: number;
  clusterLockMinHoldMs?: number;
  tenantMode?: LocalJobTenantMode;
  tenantConcurrency?: number;
  status?: LocalJobStatus;
  description?: string;
  defaultParams?: string;
  remark?: string;
}

export interface JobTriggerRequest {
  params?: string;
  targetTenantId?: string;
}

export interface JobTriggerAcceptedVO {
  jobId: string;
  jobName: string;
  triggerTime: string;
  accepted: boolean;
}

export interface JobHandlerOptionVO {
  handlerCode: string;
  displayName: string;
  description?: string | null;
  defaultParamsExample?: string | null;
}

export interface CronPreviewVO {
  valid: boolean;
  zone?: string;
  nextExecutionTimes: string[];
}

export interface JobClusterStatusVO {
  nodeId: string;
  namespace?: string;
  zone?: string;
  clusterLockEnabled?: boolean;
  clusterLockType: string;
  clusterLockAutoRenew?: boolean;
  clusterSyncEnabled: boolean;
  clusterSyncProvider: string;
  clusterSyncTopic: string;
  workerMode?: string;
  activeExecutionCount?: number;
  registeredJobCount?: number;
  asyncLogQueueSize: number;
  asyncLogQueueCapacity: number;
  asyncLogDroppedCount: number;
}

export interface JobLogPageQuery {
  current?: number;
  size?: number;
  jobName?: string;
  status?: JobLogStatus;
  triggerType?: LocalJobTriggerType;
  traceId?: string;
  nodeId?: string;
  executionTenantId?: string;
  fireTimeStart?: string;
  fireTimeEnd?: string;
}

export interface JobLogVO {
  id: string;
  jobName: string;
  traceId: string;
  nodeId?: string | null;
  executionTenantId?: string | null;
  triggerType: LocalJobTriggerType;
  fireTime: string;
  finishTime?: string | null;
  durationMs?: number | null;
  status: JobLogStatus;
  retryCount: number;
  resultMsg?: string | null;
  errorMessage?: string | null;
  createTime: string;
}

export interface JobLogDetailVO extends JobLogVO {
  errorStack?: string | null;
  logs: string[];
}

export interface JobLogCleanResultVO {
  deletedCount: number;
  batchLimitReached: boolean;
}

export interface JobLocalRawProbeResult {
  status: number;
  code?: number;
  msg?: string;
  bodyText: string;
}

function normalizeJobInfo(item: JobInfoVO): JobInfoVO {
  return {
    ...item,
    id: String(item.id),
    fixedRateMs: item.fixedRateMs !== null && item.fixedRateMs !== undefined ? Number(item.fixedRateMs) : null,
    fixedDelayMs: item.fixedDelayMs !== null && item.fixedDelayMs !== undefined ? Number(item.fixedDelayMs) : null,
    lastDurationMs:
      item.lastDurationMs !== null && item.lastDurationMs !== undefined ? Number(item.lastDurationMs) : null,
  };
}

function normalizeJobLog(item: JobLogVO): JobLogVO {
  return {
    ...item,
    id: String(item.id),
    durationMs: item.durationMs !== null && item.durationMs !== undefined ? Number(item.durationMs) : null,
    retryCount: Number(item.retryCount ?? 0),
  };
}

export class ExtJobLocalApiClient {
  private readonly client: SolidApiClient;

  /**
   * 构造 ext-job-local 扩展黑盒调用客户端。
   *
   * @param client 已认证或匿名 {@link SolidApiClient} 实例
   */
  constructor(client: SolidApiClient) {
    this.client = client;
  }

  /**
   * 分页查询平台轻量定时任务台账。
   *
   * @param query 分页与筛选参数
   * @return 归一化主键后的分页结果
   */
  async pageJobs(query: JobPageQuery = {}): Promise<PageResult<JobInfoVO>> {
    const page = await this.client.call<PageResult<JobInfoVO>>('GET', '/admin/ext/job-local/page', {
      params: { current: 1, size: 10, ...query },
    });
    return {
      ...page,
      records: (page.records ?? []).map(normalizeJobInfo),
    };
  }

  /**
   * 查询单条定时任务完整配置详情。
   *
   * @param id 任务主键字符串
   * @return 定时任务详情视图
   */
  async getJobDetail(id: string): Promise<JobDetailVO> {
    const detail = await this.client.call<JobDetailVO>(
      'GET',
      `/admin/ext/job-local/${encodeURIComponent(id.trim())}`,
    );
    return {
      ...detail,
      ...normalizeJobInfo(detail),
    };
  }

  /**
   * 新增带 `e2e_` 前缀的白名单动态定时任务并返回字符串主键。
   *
   * @param payload 动态任务创建载荷
   * @return 新建任务主键字符串
   */
  async createJob(payload: JobCreateRequest): Promise<string> {
    assertTestPrefix(payload.jobName);
    const createdId = await this.client.call<string | number>('POST', '/admin/ext/job-local', {
      data: payload,
    });
    return String(createdId);
  }

  /**
   * 修改指定定时任务配置。
   *
   * @param id      任务主键
   * @param payload 修改载荷
   */
  async updateJob(id: string, payload: JobUpdateRequest): Promise<void> {
    await this.client.call<void>('PUT', `/admin/ext/job-local/${encodeURIComponent(id.trim())}`, {
      data: payload,
    });
  }

  /**
   * 切换定时任务运行生命周期状态（`RUNNING` / `PAUSED`）。
   *
   * @param id     任务主键
   * @param status 目标运行状态
   */
  async updateJobStatus(id: string, status: LocalJobStatus): Promise<void> {
    await this.client.call<void>(
      'PUT',
      `/admin/ext/job-local/${encodeURIComponent(id.trim())}/status`,
      {
        data: { status },
      },
    );
  }

  /**
   * 发起切换任务状态请求并校验命中预期业务错误码（如纯手动任务禁止切换状态 `100001`）。
   *
   * @param id            任务主键
   * @param status        目标运行状态
   * @param expectedCodes 预期命中的业务错误码集合
   * @return 完整错误信封对象
   */
  async updateJobStatusExpectBizError(
    id: string,
    status: LocalJobStatus,
    expectedCodes: number[],
  ): Promise<ResultEnvelope<unknown>> {
    return this.client.callExpectBizError(
      'PUT',
      `/admin/ext/job-local/${encodeURIComponent(id.trim())}/status`,
      expectedCodes,
      {
        data: { status },
      },
    );
  }

  /**
   * 批量或单条逻辑删除动态定时任务（静默跳过空列表）。
   *
   * @param ids 待删除任务主键集合
   */
  async deleteJobs(ids: string[]): Promise<void> {
    if (ids.length === 0) {
      return;
    }
    const joined = ids.map((id) => encodeURIComponent(id.trim())).join(',');
    await this.client.call<void>('DELETE', `/admin/ext/job-local/${joined}`);
  }

  /**
   * 发起删除定时任务请求并校验命中预期业务错误码（如静态任务禁止删除 `114006`）。
   *
   * @param ids           待删除任务主键集合
   * @param expectedCodes 预期命中的业务错误码集合
   * @return 完整错误信封对象
   */
  async deleteJobsExpectBizError(
    ids: string[],
    expectedCodes: number[],
  ): Promise<ResultEnvelope<unknown>> {
    const joined = ids.map((id) => encodeURIComponent(id.trim())).join(',');
    return this.client.callExpectBizError('DELETE', `/admin/ext/job-local/${joined}`, expectedCodes);
  }

  /**
   * 异步手动触发定时任务单次执行。
   *
   * @param id      任务主键
   * @param payload 可选触发参数与目标执行租户
   * @return 异步触发受理回执
   */
  async triggerJob(id: string, payload?: JobTriggerRequest): Promise<JobTriggerAcceptedVO> {
    const accepted = await this.client.call<JobTriggerAcceptedVO>(
      'POST',
      `/admin/ext/job-local/${encodeURIComponent(id.trim())}/trigger`,
      payload ? { data: payload } : {},
    );
    return {
      ...accepted,
      jobId: String(accepted.jobId),
      accepted: Boolean(accepted.accepted),
    };
  }

  /**
   * 查询服务端当前注册的白名单任务处理器选项清单。
   *
   * @return 处理器选项列表
   */
  async listHandlers(): Promise<JobHandlerOptionVO[]> {
    const list = await this.client.call<JobHandlerOptionVO[]>('GET', '/admin/ext/job-local/handlers');
    return list ?? [];
  }

  /**
   * 校验并预演 Spring 6 位 Cron 表达式未来触发时刻（可选指定目标时区）。
   *
   * @param cron  Cron 表达式
   * @param count 预演条数（默认 `5`）
   * @param zone  可选目标 IANA 时区 ID
   * @return 预演结果视图
   */
  async previewCron(cron: string, count = 5, zone?: string): Promise<CronPreviewVO> {
    const trimmedZone = zone?.trim();
    const params: { cron: string; count: number; zone?: string } = { cron, count };
    if (trimmedZone) {
      params.zone = trimmedZone;
    }
    const res = await this.client.call<CronPreviewVO>('GET', '/admin/ext/job-local/cron-preview', {
      params,
    });
    return {
      valid: Boolean(res?.valid),
      zone: res?.zone,
      nextExecutionTimes: Array.isArray(res?.nextExecutionTimes) ? res.nextExecutionTimes : [],
    };
  }

  /**
   * 查询当前节点集群锁类型、集群同步驱动、执行器模式与异步微批日志队列监控指标。
   *
   * @return 集群运行状态快照
   */
  async getClusterStatus(): Promise<JobClusterStatusVO> {
    const raw = await this.client.call<JobClusterStatusVO>(
      'GET',
      '/admin/ext/job-local/cluster-status',
    );
    return {
      ...raw,
      clusterLockEnabled:
        raw.clusterLockEnabled !== undefined ? Boolean(raw.clusterLockEnabled) : undefined,
      clusterLockAutoRenew:
        raw.clusterLockAutoRenew !== undefined ? Boolean(raw.clusterLockAutoRenew) : undefined,
      clusterSyncEnabled: Boolean(raw.clusterSyncEnabled),
      activeExecutionCount:
        raw.activeExecutionCount !== undefined ? Number(raw.activeExecutionCount) : undefined,
      registeredJobCount:
        raw.registeredJobCount !== undefined ? Number(raw.registeredJobCount) : undefined,
      asyncLogQueueSize: Number(raw.asyncLogQueueSize ?? 0),
      asyncLogQueueCapacity: Number(raw.asyncLogQueueCapacity ?? 0),
      asyncLogDroppedCount: Number(raw.asyncLogDroppedCount ?? 0),
    };
  }

  /**
   * 分页查询定时任务执行历史日志。
   *
   * @param query 分页与过滤条件
   * @return 归一化主键后的日志分页结果
   */
  async pageLogs(query: JobLogPageQuery = {}): Promise<PageResult<JobLogVO>> {
    const page = await this.client.call<PageResult<JobLogVO>>(
      'GET',
      '/admin/ext/job-local/logs/page',
      {
        params: { current: 1, size: 10, ...query },
      },
    );
    return {
      ...page,
      records: (page.records ?? []).map(normalizeJobLog),
    };
  }

  /**
   * 按主键查询单条执行日志完整详情（含异常堆栈与逐行执行日志）。
   *
   * @param logId 日志主键
   * @return 日志完整详情视图
   */
  async getLogDetail(logId: string): Promise<JobLogDetailVO> {
    const detail = await this.client.call<JobLogDetailVO>(
      'GET',
      `/admin/ext/job-local/logs/${encodeURIComponent(logId.trim())}`,
    );
    return {
      ...detail,
      ...normalizeJobLog(detail),
      logs: Array.isArray(detail.logs) ? detail.logs : [],
    };
  }

  /**
   * 手工执行一轮有界 ANSI 两步物理清理历史日志。
   *
   * @param retentionDays 保留天数（`1~365`）
   * @return 清理统计结果
   */
  async cleanLogs(retentionDays: number): Promise<JobLogCleanResultVO> {
    return this.client.call<JobLogCleanResultVO>('POST', '/admin/ext/job-local/logs/clean', {
      data: { retentionDays },
    });
  }

  /**
   * 发起原始 HTTP 探针请求以核验未开启 `404`、匿名 `401` 或租户越权 `403` 拦截。
   *
   * @param method   HTTP 方法
   * @param endpoint 接口路径
   * @param options  可选查询参数或请求载荷
   * @return 原始状态码与解析信封摘要
   */
  async probeRaw(
    method: 'GET' | 'POST' | 'PUT' | 'DELETE',
    endpoint: string,
    options: { data?: unknown; params?: Record<string, string | number | boolean | undefined> } = {},
  ): Promise<JobLocalRawProbeResult> {
    const resp = await this.client.fetchRaw(method, endpoint, options);
    const bodyText = await resp.text();
    let parsed: { code?: number; msg?: string } = {};
    try {
      parsed = JSON.parse(bodyText) as { code?: number; msg?: string };
    } catch {
      parsed = {};
    }
    return {
      status: resp.status(),
      code: parsed.code,
      msg: parsed.msg,
      bodyText,
    };
  }
}
