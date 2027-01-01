import type { SolidApiClient } from './api-client';

/**
 * `ext-job` 分布式任务调度中心黑盒 API 客户端（封装 `/admin/ext/job/meta` 与 `/admin/ext/job/console/ateng-job/**`）。
 *
 * @author Ateng
 * @since 2027-01-01
 */

export interface ExtJobMetaVO {
  mode: 'embedded' | 'remote' | string;
  consoleUrl: string;
  authHeaderName: string;
  authHeaderPrefix: string;
  tenantHeaderName: string;
  multiTenantEnabled: boolean;
  initialTenantScope: string;
  canSwitchTenant: boolean;
  workerEnabled: boolean;
  workerGroup: string;
  workerRunning: boolean;
  workerAuthMode: string;
  upstreamConfigured: boolean;
  grantedPermissions: string[];
  allowedWorkerGroups: string[];
}

export interface ExtJobRawResponse {
  status: number;
  headers: Record<string, string>;
  bodyText: string;
  json: unknown;
}

export class ExtJobApiClient {
  private readonly client: SolidApiClient;

  constructor(client: SolidApiClient) {
    this.client = client;
  }

  /**
   * 拉取调度中心嵌入挂载元数据与执行器健康摘要。
   */
  async getMeta(): Promise<ExtJobMetaVO> {
    return this.client.call<ExtJobMetaVO>('GET', '/admin/ext/job/meta');
  }

  /**
   * 发起原始 HTTP 探针请求访问同源受权代理下的静态资源或控制面 API。
   */
  async probeRaw(
    method: 'GET' | 'POST' | 'PUT' | 'DELETE',
    endpoint: string,
    options: {
      data?: unknown;
      headers?: Record<string, string>;
      params?: Record<string, string | number | boolean | undefined>;
    } = {},
  ): Promise<ExtJobRawResponse> {
    const resp = await this.client.fetchRaw(method, endpoint, options);
    const bodyText = await resp.text();
    let json: unknown = null;
    try {
      json = JSON.parse(bodyText);
    } catch {
      json = null;
    }
    return {
      status: resp.status(),
      headers: resp.headers(),
      bodyText,
      json,
    };
  }

  /**
   * 调用同源受权代理下的控制台 API（`/admin/ext/job/console/ateng-job/api/v1/<subPath>`）。
   */
  async callConsoleApi(
    method: 'GET' | 'POST' | 'PUT' | 'DELETE',
    apiSubPath: string,
    options: {
      jobTenant?: string;
      params?: Record<string, string | number | boolean | undefined>;
      data?: unknown;
    } = {},
  ): Promise<ExtJobRawResponse> {
    const clean = apiSubPath.replace(/^\/+/, '');
    const headers: Record<string, string> = {};
    if (options.jobTenant) {
      headers['X-Ateng-Job-Tenant'] = options.jobTenant;
    }
    return this.probeRaw(method, `/admin/ext/job/console/ateng-job/api/v1/${clean}`, {
      headers,
      params: options.params,
      data: options.data,
    });
  }

  /**
   * 拉取实时 SSE 日志流完整响应文本并核验事件流媒体类型。
   */
  async streamExecutionLogs(
    executionId: string,
    options: { jobTenant?: string } = {},
  ): Promise<ExtJobRawResponse> {
    return this.callConsoleApi(
      'GET',
      `executions/${encodeURIComponent(executionId.trim())}/logs/stream`,
      options,
    );
  }
}
