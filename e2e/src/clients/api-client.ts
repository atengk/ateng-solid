import { expect, type APIRequestContext } from '@playwright/test';
import { assertProtectedAccountSafe, assertTestPrefix } from '../core/guards';

/**
 * 强类型 `/admin/**` 管理端接口客户端：校验统一 `Result<T>` 信封、透传 `satoken-admin` / `X-Tenant-Id` 并内置超管保护守卫。
 *
 * @author Ateng
 * @since 2026-12-01
 */

export interface ResultEnvelope<T> {
  code: number;
  msg: string;
  data: T;
  timestamp: number;
  success: boolean;
  traceId?: string;
}

export interface AdminLoginResponse {
  tokenName: string;
  tokenValue: string;
  expireIn: number;
  tenantId: string;
  tenantName: string;
}

export interface DictDataResponse {
  id: string;
  dictType: string;
  dictLabel: string;
  dictValue: string;
  isDefault: number;
  status: number;
}

const API_TIMEOUT_MS = 20_000;

export class SolidApiClient {
  private readonly request: APIRequestContext;
  private readonly baseUrl: string;
  private readonly token: string;
  private readonly tenantId: string;

  /**
   * 构造管理端接口调用客户端。
   *
   * @param request  Playwright {@link APIRequestContext}
   * @param baseUrl  后端基地址（如 `http://127.0.0.1:28100`）
   * @param token    可选 `satoken-admin` 令牌
   * @param tenantId 当前工作租户 ID（默认 `'0'`）
   */
  constructor(request: APIRequestContext, baseUrl: string, token = '', tenantId = '0') {
    this.request = request;
    this.baseUrl = baseUrl.replace(/\/+$/, '');
    this.token = token;
    this.tenantId = tenantId;
  }

  /**
   * 基于已有客户端派生携带指定令牌或租户视角的新客户端实例（原实例保持不可变）。
   *
   * @param token    管理端会话令牌
   * @param tenantId 工作租户视角 ID
   * @return 新的 {@link SolidApiClient} 实例
   */
  withAuth(token: string, tenantId = this.tenantId): SolidApiClient {
    return new SolidApiClient(this.request, this.baseUrl, token, tenantId);
  }

  private buildUrl(endpoint: string, params?: Record<string, string | number | boolean | undefined>): string {
    const cleanPath = endpoint.startsWith('/') ? endpoint : `/${endpoint}`;
    const url = new URL(`${this.baseUrl}${cleanPath}`);
    if (params) {
      for (const [key, value] of Object.entries(params)) {
        if (value !== undefined && value !== '') {
          url.searchParams.set(key, String(value));
        }
      }
    }
    return url.toString();
  }

  private buildHeaders(extra?: Record<string, string>): Record<string, string> {
    const headers: Record<string, string> = {
      'X-Tenant-Id': this.tenantId,
      ...extra,
    };
    if (this.token) {
      headers['satoken-admin'] = this.token;
    }
    return headers;
  }

  /**
   * 发起请求并强制校验 HTTP `200` 与统一信封 `Result<T>.code === 200`，自动解包返回 `data`。
   *
   * @param method   HTTP 方法
   * @param endpoint 接口路径
   * @param options  请求参数与载荷
   * @return 解包后的业务载荷 `data`
   */
  async call<T>(
    method: 'GET' | 'POST' | 'PUT' | 'DELETE',
    endpoint: string,
    options: {
      params?: Record<string, string | number | boolean | undefined>;
      data?: unknown;
      headers?: Record<string, string>;
    } = {},
  ): Promise<T> {
    const url = this.buildUrl(endpoint, options.params);
    const response = await this.request.fetch(url, {
      method,
      headers: this.buildHeaders(options.headers),
      data: options.data,
      timeout: API_TIMEOUT_MS,
    });
    expect(response.status(), `${method} ${endpoint} 预期 HTTP 200`).toBe(200);
    const envelope = (await response.json()) as ResultEnvelope<T>;
    expect(envelope.code, `${method} ${endpoint} 业务返回失败: ${envelope.msg}`).toBe(200);
    expect(envelope.success, `${method} ${endpoint} success 标志应为 true`).toBe(true);
    return envelope.data;
  }

  private async deleteBatchByPrefix(endpointPrefix: string, ids: string[]): Promise<void> {
    if (ids.length === 0) {
      return;
    }
    await this.call<void>('DELETE', `${endpointPrefix}/${ids.map(encodeURIComponent).join(',')}`);
  }

  /**
   * 注销当前客户端持有的管理端会话。
   */
  async logout(): Promise<void> {
    await this.call<void>('POST', '/admin/auth/logout');
  }

  /**
   * 创建带 `e2e_` 前缀的测试部门。
   */
  async createTestDept(input: { parentId: string; deptName: string; sort?: number }): Promise<string> {
    assertTestPrefix(input.deptName);
    return this.call<string>('POST', '/admin/system/dept', {
      data: {
        parentId: input.parentId,
        deptName: input.deptName,
        sort: input.sort ?? 99,
        status: 0,
      },
    });
  }

  /**
   * 删除测试部门。
   */
  async deleteDept(id: string): Promise<void> {
    await this.deleteBatchByPrefix('/admin/system/dept', [id]);
  }

  /**
   * 创建带 `e2e_` 前缀的测试角色。
   */
  async createTestRole(input: {
    roleName: string;
    roleKey: string;
    menuIds: string[];
    sort?: number;
  }): Promise<string> {
    assertTestPrefix(input.roleName);
    assertTestPrefix(input.roleKey);
    assertProtectedAccountSafe({ roleKey: input.roleKey });
    return this.call<string>('POST', '/admin/system/role', {
      data: {
        roleName: input.roleName,
        roleKey: input.roleKey,
        sort: input.sort ?? 99,
        status: 0,
        menuCheckStrictly: true,
        menuIds: input.menuIds,
      },
    });
  }

  /**
   * 批量删除测试角色（严禁传入受保护角色）。
   */
  async deleteRoles(ids: string[]): Promise<void> {
    await this.deleteBatchByPrefix('/admin/system/role', ids);
  }

  /**
   * 创建带 `e2e_` 前缀的测试用户。
   */
  async createTestUser(input: {
    username: string;
    nickname: string;
    password: string;
    deptId: string;
    roleIds: string[];
    phone?: string;
    email?: string;
    gender?: string;
  }): Promise<string> {
    assertTestPrefix(input.username);
    assertProtectedAccountSafe({ username: input.username });
    return this.call<string>('POST', '/admin/system/user', {
      data: {
        username: input.username,
        nickname: input.nickname,
        password: input.password,
        deptId: input.deptId,
        roleIds: input.roleIds,
        postIds: [],
        phone: input.phone ?? null,
        email: input.email ?? null,
        gender: input.gender ?? '0',
        status: 0,
      },
    });
  }

  /**
   * 批量删除测试用户（含前置超管安全保护校验）。
   */
  async deleteUsers(ids: string[], usernamesToVerify: string[]): Promise<void> {
    for (const username of usernamesToVerify) {
      assertTestPrefix(username);
      assertProtectedAccountSafe({ username });
    }
    await this.deleteBatchByPrefix('/admin/system/user', ids);
  }

  /**
   * 创建带 `e2e_` 前缀的动态字典类型。
   */
  async createTestDictType(input: { dictName: string; dictType: string }): Promise<string> {
    assertTestPrefix(input.dictType);
    return this.call<string>('POST', '/admin/system/dict/type', {
      data: {
        dictName: input.dictName,
        dictType: input.dictType,
        status: 0,
      },
    });
  }

  /**
   * 创建动态字典明细项。
   */
  async createDictData(input: {
    dictType: string;
    dictLabel: string;
    dictValue: string;
    isDefault?: number;
    sort?: number;
  }): Promise<string> {
    assertTestPrefix(input.dictType);
    return this.call<string>('POST', '/admin/system/dict/data', {
      data: {
        dictType: input.dictType,
        dictLabel: input.dictLabel,
        dictValue: input.dictValue,
        tagType: 'primary',
        sort: input.sort ?? 1,
        isDefault: input.isDefault ?? 1,
        status: 0,
      },
    });
  }

  /**
   * 拉取指定字典类型启用明细（触发两级缓存填充）。
   */
  async getActiveDictDataByType(dictType: string): Promise<DictDataResponse[]> {
    const data = await this.call<DictDataResponse[]>(
      'GET',
      `/admin/system/dict/data/type/${encodeURIComponent(dictType)}`,
    );
    return data ?? [];
  }

  /**
   * 批量删除字典明细。
   */
  async deleteDictData(ids: string[]): Promise<void> {
    await this.deleteBatchByPrefix('/admin/system/dict/data', ids);
  }

  /**
   * 批量删除字典类型。
   */
  async deleteDictTypes(ids: string[]): Promise<void> {
    await this.deleteBatchByPrefix('/admin/system/dict/type', ids);
  }
}
