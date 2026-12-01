import {
  type ApiRequestOptions,
  type PageResult,
  type ResultEnvelope,
  SolidApiClient,
} from './api-client';
import { assertTestPrefix } from '../core/guards';
import type {
  RateLimitSample,
  StaticEnumOption,
  StaticEnumRegistry,
} from '../core/dict-config-audit-rules';

/**
 * 静态枚举、动态字典、系统参数、只读审计日志与 `@RateLimiter` 突发压测接口客户端。
 *
 * @author Ateng
 * @since 2026-12-01
 */

/**
 * 动态字典类型列表项结构。
 */
export interface DictTypeItem {
  id: string;
  dictName: string;
  dictType: string;
  status: number;
  remark?: string | null;
}

/**
 * 动态字典明细列表项结构。
 */
export interface DictDataItem {
  id: string;
  dictType: string;
  dictLabel: string;
  dictValue: string;
  tagType?: string | null;
  cssClass?: string | null;
  sort: number;
  isDefault: number;
  status: number;
  remark?: string | null;
}

/**
 * 系统参数列表与详情响应结构。
 */
export interface ConfigItem {
  id: string;
  configName: string;
  configKey: string;
  configValue: string;
  configType: 'Y' | 'N';
  remark?: string | null;
  createTime?: string | null;
}

/**
 * 只读操作审计日志结构。
 */
export interface OperLogItem {
  id: string;
  traceId?: string | null;
  userId?: string | null;
  userName?: string | null;
  module: string;
  operateType: number;
  description?: string | null;
  requestMethod?: string | null;
  requestUrl?: string | null;
  clientIp?: string | null;
  browser?: string | null;
  os?: string | null;
  requestParams?: string | null;
  responseResult?: string | null;
  status: number;
  costTime?: number | null;
  errorMsg?: string | null;
  operateTime?: string | null;
}

/**
 * 只读登录审计日志结构。
 */
export interface LoginLogItem {
  id: string;
  traceId?: string | null;
  username: string;
  loginType?: string | null;
  clientIp?: string | null;
  browser?: string | null;
  os?: string | null;
  status: number;
  msg?: string | null;
  loginTime?: string | null;
}

export class DictConfigAuditApiClient {
  private readonly api: SolidApiClient;

  /**
   * 基于既有 {@link SolidApiClient} 实例构造基础配置与审计域客户端。
   *
   * @param api 已绑定会话与租户上下文的基础客户端
   */
  constructor(api: SolidApiClient) {
    this.api = api;
  }

  /**
   * 派生绑定不同身份令牌或工作租户的子客户端。
   *
   * @param token    会话令牌（匿名对照场景传空串 `''`）
   * @param tenantId 目标工作租户 ID
   * @return 派生后的 {@link DictConfigAuditApiClient}
   */
  withAuth(token: string, tenantId?: string): DictConfigAuditApiClient {
    return new DictConfigAuditApiClient(this.api.withAuth(token, tenantId));
  }

  /**
   * 查询 `/admin/system/enums` 全量静态枚举注册表。
   *
   * @return 按小驼峰枚举名分组的静态枚举字典
   */
  async getAllEnums(): Promise<StaticEnumRegistry> {
    return this.api.call<StaticEnumRegistry>('GET', '/admin/system/enums');
  }

  /**
   * 按别名查询单个静态枚举项列表。
   *
   * @param name 静态枚举别名（如 `configType`）
   * @return 枚举选项数组
   */
  async getEnumByName(name: string): Promise<StaticEnumOption[]> {
    const items = await this.api.call<StaticEnumOption[]>(
      'GET',
      `/admin/system/enums/${encodeURIComponent(name)}`,
    );
    return items ?? [];
  }

  /**
   * 批量拉取多个静态枚举分组。
   *
   * @param names 待拉取枚举名称列表
   * @return 匹配的枚举字典映射
   */
  async getEnumsBatch(names: string[]): Promise<StaticEnumRegistry> {
    return this.api.call<StaticEnumRegistry>('POST', '/admin/system/enums/batch', {
      data: names,
    });
  }

  /**
   * 验证静态枚举端点在未登录或访问未知枚举时返回预期受控错误码。
   *
   * @param endpoint      枚举接口路径（默认 `/admin/system/enums`）
   * @param expectedCodes 预期错误码集合（默认 `[401]`）
   * @return 错误信封
   */
  async expectEnumsError(endpoint = '/admin/system/enums', expectedCodes = [401]): Promise<ResultEnvelope<unknown>> {
    return this.api.callExpectBizError('GET', endpoint, expectedCodes);
  }

  /**
   * 尝试篡改字典类型编码并断言被后端拒绝。
   *
   * @param input         修改请求体
   * @param expectedCodes 预期拒绝业务码（如 `[100001]`）
   * @return 错误信封
   */
  async updateDictTypeExpectError(
    input: { id: string; dictName: string; dictType: string; status?: number },
    expectedCodes = [100001],
  ): Promise<ResultEnvelope<unknown>> {
    return this.api.callExpectBizError('PUT', '/admin/system/dict/type', expectedCodes, {
      data: {
        id: input.id,
        dictName: input.dictName,
        dictType: input.dictType,
        status: input.status ?? 0,
      },
    });
  }

  /**
   * 尝试删除仍有明细的字典类型并断言被 `102005` 拦截。
   *
   * @param ids           待删字典类型 ID 列表
   * @param expectedCodes 预期业务错误码（默认 `[102005]`）
   * @return 错误信封
   */
  async deleteDictTypesExpectError(
    ids: string[],
    expectedCodes = [102005],
  ): Promise<ResultEnvelope<unknown>> {
    return this.api.callExpectBizError(
      'DELETE',
      `/admin/system/dict/type/${ids.map(encodeURIComponent).join(',')}`,
      expectedCodes,
    );
  }

  /**
   * 按主键读取系统参数详情。
   *
   * @param id 参数主键 ID
   * @return 参数详情对象
   */
  async getConfigById(id: string): Promise<ConfigItem> {
    return this.api.call<ConfigItem>('GET', `/admin/system/config/${encodeURIComponent(id)}`);
  }

  /**
   * 创建带 `e2e_` 前缀的业务自建系统参数。
   *
   * @param input 参数名、键名、键值与可选备注
   * @return 新建参数主键 ID
   */
  async createTestConfig(input: {
    configName: string;
    configKey: string;
    configValue: string;
    remark?: string;
  }): Promise<string> {
    assertTestPrefix(input.configKey);
    return this.api.call<string>('POST', '/admin/system/config', {
      data: {
        configName: input.configName,
        configKey: input.configKey,
        configValue: input.configValue,
        configType: 'N',
        remark: input.remark,
      },
    });
  }

  /**
   * 校验修改系统参数触发预期拦截（内置改键 `102007`、内置降级 `102007` 或弱初始密码 `100001`）。
   *
   * @param input         更新请求载荷
   * @param expectedCodes 预期命中业务错误码列表
   * @return 错误信封
   */
  async updateConfigExpectError(
    input: {
      id: string;
      configName: string;
      configKey: string;
      configValue: string;
      configType: 'Y' | 'N';
    },
    expectedCodes: number[],
  ): Promise<ResultEnvelope<unknown>> {
    return this.api.callExpectBizError('PUT', '/admin/system/config', expectedCodes, {
      data: input,
    });
  }

  /**
   * 批量删除带 `e2e_` 前缀的系统测试参数（严禁删除内置或非测试键）。
   *
   * @param ids                待删主键列表
   * @param configKeysToVerify 对应参数键名集合（强制校验 `e2e_` 前缀与禁止删除 `sys.*`）
   */
  async deleteConfigs(ids: string[], configKeysToVerify: string[]): Promise<void> {
    if (ids.length === 0) {
      return;
    }
    if (configKeysToVerify.length !== ids.length) {
      throw new Error(
        `批量删除测试参数校验失败: 待删 ID 数量(${ids.length})与键名数量(${configKeysToVerify.length})不一致`,
      );
    }
    for (const key of configKeysToVerify) {
      assertTestPrefix(key);
    }
    await this.api.call<void>(
      'DELETE',
      `/admin/system/config/${ids.map(encodeURIComponent).join(',')}`,
    );
  }

  /**
   * 验证删除受保护内置参数返回 `102007`。
   *
   * @param ids           待尝试删除的参数 ID 列表
   * @param expectedCodes 预期错误码（默认 `[102007]`）
   * @return 错误信封
   */
  async deleteConfigsExpectError(
    ids: string[],
    expectedCodes = [102007],
  ): Promise<ResultEnvelope<unknown>> {
    return this.api.callExpectBizError(
      'DELETE',
      `/admin/system/config/${ids.map(encodeURIComponent).join(',')}`,
      expectedCodes,
    );
  }

  /**
   * 分页查询只读操作审计日志。
   *
   * @param params 模块、操作人、操作类型、状态与 TraceId 过滤条件
   * @return 操作日志分页结果
   */
  async getOperLogPage(params?: {
    module?: string;
    userName?: string;
    operateType?: number;
    status?: number;
    traceId?: string;
    size?: number;
  }): Promise<PageResult<OperLogItem>> {
    return this.api.call<PageResult<OperLogItem>>('GET', '/admin/system/log/oper/page', {
      params,
    });
  }

  /**
   * 分页查询只读登录审计日志。
   *
   * @param params 登录账号、IP、状态与 TraceId 过滤条件
   * @return 登录日志分页结果
   */
  async getLoginLogPage(params?: {
    username?: string;
    clientIp?: string;
    status?: number;
    traceId?: string;
    size?: number;
  }): Promise<PageResult<LoginLogItem>> {
    return this.api.call<PageResult<LoginLogItem>>('GET', '/admin/system/log/login/page', {
      params,
    });
  }

  /**
   * 校验审计日志写请求被严格拒绝（`405` 方法不允许 / `404` / `403`）。
   *
   * @param method        写 HTTP 方法（`POST` / `PUT` / `DELETE`）
   * @param endpoint      审计接口路径
   * @param expectedCodes 预期拦截码列表（默认 `[405]`）
   * @return 错误信封
   */
  async expectAuditWriteRejected(
    method: 'POST' | 'PUT' | 'DELETE',
    endpoint: string,
    expectedCodes = [405],
  ): Promise<ResultEnvelope<unknown>> {
    return this.api.callExpectBizError(method, endpoint, expectedCodes);
  }

  /**
   * 高频并发发起指定端点请求并采集 HTTP 状态、信封 `code` 与 `X-RateLimit-*` 响应头，用于实测 `@RateLimiter` 429 拦截。
   *
   * @param method   HTTP 方法
   * @param endpoint 限流端点路径
   * @param count    并发总次数
   * @param options  可选请求参数或载荷
   * @return 全部请求的限流样本数组
   */
  async probeRateLimitBurst(
    method: 'GET' | 'POST' | 'PUT',
    endpoint: string,
    count: number,
    options: ApiRequestOptions = {},
  ): Promise<RateLimitSample[]> {
    return Promise.all(
      Array.from({ length: count }, async () => {
        const resp = await this.api.fetchRaw(method, endpoint, options);
        const headers = resp.headers();
        const rawBody = await resp.text();
        let code = resp.status();
        try {
          const parsed = JSON.parse(rawBody) as { code?: unknown };
          if (typeof parsed.code === 'number') {
            code = parsed.code;
          }
        } catch {
          // 非 JSON 兜底沿用 HTTP 状态码
        }
        return {
          status: resp.status(),
          code,
          limit: headers['x-ratelimit-limit'],
          remaining: headers['x-ratelimit-remaining'],
          retryAfter: headers['retry-after'],
        };
      }),
    );
  }
}
