import { expect, type APIRequestContext, type APIResponse } from '@playwright/test';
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
  mfaRequired?: boolean;
  mfaSetupRequired?: boolean;
  mfaChallengeToken?: string;
  mfaMethods?: string[];
  mfaChallengeExpireSeconds?: number;
  mfaRecoveryCodes?: string[];
}

export interface DictDataResponse {
  id: string;
  dictType: string;
  dictLabel: string;
  dictValue: string;
  isDefault: number;
  status: number;
}

export interface AuthCaptchaResponse {
  enabled: boolean;
  tenantEnabled: boolean;
  captchaKey?: string;
  imageBase64?: string;
  expireSeconds?: number;
}

export interface LoginLockDetailData {
  lockType: 'ACCOUNT' | 'IP';
  remainSeconds: number;
}

export interface PageResult<T> {
  records: T[];
  total: number;
  size: number;
  current: number;
  pages: number;
}

export interface OnlineSessionItem {
  sessionId: string;
  tokenMask: string;
  currentSession: boolean;
  userId: string;
  username: string;
  nickname: string;
  tenantId: string;
  loginDevice: string;
  deviceId?: string | null;
  clientIp: string;
  loginTime: string;
  tokenTimeout: number;
}

export interface LoginExtensionItem {
  id: string;
  metadata?: Record<string, unknown>;
}

export interface LoginConfigResponse {
  tenantEnabled: boolean;
  captchaEnabled: boolean;
  enabledGrantTypes: string[];
  loginExtensions: LoginExtensionItem[];
}

export interface AdminProfileResponse {
  userId: string;
  tenantId: string;
  tenantName: string;
  username: string;
  nickname: string;
  roles: string[];
  permissions: string[];
  enabledExtensions: string[];
  tenantEnabled: boolean;
  passwordNeedsChange: boolean;
}

export interface RouteMenuResponse {
  id: string;
  parentId: string;
  menuType: string;
  title: string;
  path?: string;
  component?: string | null;
  perms?: string | null;
  platformOnly?: boolean;
  children?: RouteMenuResponse[];
}

export interface ApiRequestOptions {
  params?: Record<string, string | number | boolean | undefined>;
  data?: unknown;
  multipart?: Parameters<APIRequestContext['fetch']>[1] extends infer O
    ? O extends { multipart?: infer M }
      ? M
      : never
    : never;
  headers?: Record<string, string>;
  timeoutMs?: number;
}

const API_TIMEOUT_MS = 45_000;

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

  /**
   * 派生切换工作租户 `X-Tenant-Id` 头的新客户端实例（保持令牌不变）。
   *
   * @param tenantId 目标工作租户 ID
   * @return 新的 {@link SolidApiClient} 实例
   */
  withTenant(tenantId: string): SolidApiClient {
    return new SolidApiClient(this.request, this.baseUrl, this.token, tenantId);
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
   * 发起底层受控 HTTP 请求（自动拼接基准 URL、查询参数并注入 `satoken-admin` / `X-Tenant-Id`），供扩展客户端复用。
   *
   * @param method   HTTP 方法
   * @param endpoint 接口路径
   * @param options  可选查询参数、载荷、multipart 表单与超时
   * @return Playwright 原始 {@link APIResponse}
   */
  async fetchRaw(
    method: 'GET' | 'POST' | 'PUT' | 'DELETE',
    endpoint: string,
    options: ApiRequestOptions = {},
  ): Promise<APIResponse> {
    return this.request.fetch(this.buildUrl(endpoint, options.params), {
      method,
      headers: this.buildHeaders(options.headers),
      data: options.data,
      multipart: options.multipart,
      timeout: options.timeoutMs ?? API_TIMEOUT_MS,
    });
  }

  private async executeEnvelopeFetch<T>(
    method: 'GET' | 'POST' | 'PUT' | 'DELETE',
    endpoint: string,
    options: ApiRequestOptions = {},
  ): Promise<{ status: number; envelope: ResultEnvelope<T> }> {
    const response = await this.fetchRaw(method, endpoint, options);
    const status = response.status();
    const rawBody = await response.text();
    let envelope: ResultEnvelope<T>;
    try {
      envelope = JSON.parse(rawBody) as ResultEnvelope<T>;
    } catch {
      throw new Error(`${method} ${endpoint} 返回非 JSON 响应 (HTTP ${status}): ${rawBody.slice(0, 200)}`);
    }
    return { status, envelope };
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
    options: ApiRequestOptions = {},
  ): Promise<T> {
    const { status, envelope } = await this.executeEnvelopeFetch<T>(method, endpoint, options);
    expect(status, `${method} ${endpoint} 预期 HTTP 200`).toBe(200);
    expect(envelope.code, `${method} ${endpoint} 业务返回失败: ${envelope.msg}`).toBe(200);
    expect(envelope.success, `${method} ${endpoint} success 标志应为 true`).toBe(true);
    return envelope.data;
  }

  /**
   * 发起负向拦截校验请求，断言返回的业务错误码命中预期集合（兼容 HTTP `200` 与常见 `4xx` 信封）。
   *
   * @param method        HTTP 方法
   * @param endpoint      接口路径
   * @param expectedCodes 预期命中的业务错误码集合
   * @param options       请求参数与载荷
   * @return 完整的错误信封对象
   */
  async callExpectBizError<T = unknown>(
    method: 'GET' | 'POST' | 'PUT' | 'DELETE',
    endpoint: string,
    expectedCodes: number[],
    options: ApiRequestOptions = {},
  ): Promise<ResultEnvelope<T>> {
    const { status, envelope } = await this.executeEnvelopeFetch<T>(method, endpoint, options);
    expect([200, 401, 403, ...expectedCodes], `${method} ${endpoint} 预期受控拦截状态码`).toContain(status);
    expect(
      expectedCodes,
      `${method} ${endpoint} 预期业务码 [${expectedCodes.join(', ')}]，实际收到 code=${envelope.code}, msg=${envelope.msg}`,
    ).toContain(envelope.code);
    return envelope;
  }

  /**
   * 使用账号密码直接登录获取会话令牌（用于辅助接口验证与权限对照）。
   */
  async login(input: {
    username: string;
    password: string;
    tenantCode?: string;
    headers?: Record<string, string>;
  }): Promise<AdminLoginResponse> {
    return this.call<AdminLoginResponse>('POST', '/admin/auth/login', {
      data: {
        username: input.username,
        password: input.password,
        tenantCode: input.tenantCode,
      },
      headers: input.headers,
    });
  }

  /**
   * 使用自定义授权模式（如 `mfa` 二阶段认证）直接登录。
   */
  async loginWithGrant(input: {
    grantType: string;
    tenantCode?: string;
    extras: Record<string, unknown>;
    headers?: Record<string, string>;
  }): Promise<AdminLoginResponse> {
    return this.call<AdminLoginResponse>('POST', '/admin/auth/login', {
      data: {
        grantType: input.grantType,
        ...(input.tenantCode ? { tenantCode: input.tenantCode } : {}),
        extras: input.extras,
      },
      headers: input.headers,
    });
  }

  /**
   * 查询当前登录员工在归属租户下的个人在线会话列表（当前会话置顶）。
   */
  async listProfileSessions(): Promise<OnlineSessionItem[]> {
    const data = await this.call<OnlineSessionItem[]>('GET', '/admin/auth/profile/sessions');
    return data ?? [];
  }

  /**
   * 在个人中心下线本人另一端活跃在线会话。
   */
  async kickoutProfileSession(sessionId: string): Promise<void> {
    await this.call<void>(
      'DELETE',
      `/admin/auth/profile/sessions/${encodeURIComponent(sessionId)}`,
    );
  }

  /**
   * 尝试通过个人会话自管接口下线目标会话，并断言命中预期业务错误码（如自踢 `101007`、越权 `403`）。
   */
  async kickoutProfileSessionExpectError(
    sessionId: string,
    expectedCodes: number[],
  ): Promise<ResultEnvelope<unknown>> {
    return this.callExpectBizError(
      'DELETE',
      `/admin/auth/profile/sessions/${encodeURIComponent(sessionId)}`,
      expectedCodes,
    );
  }

  /**
   * 分页查询租户在线会话台账（支持按 `loginDevice` / `deviceId` 筛选）。
   */
  async pageOnlineSessions(params?: {
    current?: number;
    size?: number;
    username?: string;
    clientIp?: string;
    loginDevice?: string;
    deviceId?: string;
  }): Promise<PageResult<OnlineSessionItem>> {
    return this.call<PageResult<OnlineSessionItem>>('GET', '/admin/auth/online/page', {
      params: { current: 1, size: 20, ...params },
    });
  }

  /**
   * 采样后端 HTTP `Date` 响应头时间戳（毫秒），用于跨主机/容器时差容错的过期时间计算。
   *
   * @return 后端服务器当前 Unix 毫秒时间戳（响应头缺失时回退本地时钟）
   */
  async getServerClockMs(): Promise<number> {
    const response = await this.fetchRaw('GET', '/admin/auth/captcha');
    const dateHeader = response.headers()['date'];
    if (dateHeader) {
      const parsed = Date.parse(dateHeader);
      if (Number.isFinite(parsed)) {
        return parsed;
      }
    }
    return Date.now();
  }

  /**
   * 读取登录前置最小能力配置（多租户开关、验证码开关、授权模式与登录前扩展清单）。
   *
   * @return 登录前置最小能力配置载荷
   */
  async getLoginConfig(): Promise<LoginConfigResponse> {
    return this.call<LoginConfigResponse>('GET', '/admin/auth/login-config');
  }

  /**
   * 读取登录前置验证码与多租户开关配置。
   */
  async getAuthCaptcha(): Promise<AuthCaptchaResponse> {
    return this.call<AuthCaptchaResponse>('GET', '/admin/auth/captcha');
  }

  /**
   * 读取当前会话身份摘要与权限集合。
   */
  async getAuthInfo(): Promise<AdminProfileResponse> {
    return this.call<AdminProfileResponse>('GET', '/admin/auth/info');
  }

  /**
   * 读取当前工作租户视角下的动态路由树。
   */
  async getAuthRoutes(): Promise<RouteMenuResponse[]> {
    const routes = await this.call<RouteMenuResponse[]>('GET', '/admin/auth/routes');
    return routes ?? [];
  }

  /**
   * 按键名读取系统参数值（支持子租户未覆盖时兜底读取平台租户 `0`）。
   */
  async getConfigByKey(configKey: string): Promise<string | null> {
    return this.call<string | null>(
      'GET',
      `/admin/system/config/key/${encodeURIComponent(configKey)}`,
    );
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
    password?: string;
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
        password: input.password || undefined,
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
   * 切换测试用户启用/停用状态（含前置超管安全保护校验）。
   *
   * @param userId           用户主键
   * @param usernameToVerify 待校验测试用户名（须以 `e2e_` 开头）
   * @param status           目标状态（`0` 正常 / `1` 停用）
   * @return 无返回值
   */
  async updateUserStatus(userId: string, usernameToVerify: string, status: 0 | 1): Promise<void> {
    assertTestPrefix(usernameToVerify);
    assertProtectedAccountSafe({ username: usernameToVerify });
    await this.call<void>('PUT', `/admin/system/user/${encodeURIComponent(userId)}/status`, {
      data: { status },
    });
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
