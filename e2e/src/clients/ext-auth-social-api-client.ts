import type {
  SocialBindingPayload,
  SocialCallbackPayload,
} from '../core/ext-auth-social-rules';
import type { OidcMockIdpStats, OidcMockSubjectProfile } from '../mocks/oidc-mock-idp';
import type { RedisProbe } from '../probes/redis-probe';
import type { AdminLoginResponse, ResultEnvelope, SolidApiClient } from './api-client';

/**
 * `ext-auth-social` 黑盒接口直调客户端与本地 OIDC Mock IdP 动态编排控制客户端。
 *
 * @author Ateng
 * @since 2026-12-08
 */

export interface SocialRawEnvelopeResult<T> {
  status: number;
  rawBody: string;
  envelope: ResultEnvelope<T>;
}

export interface SocialAuthorizeReqPayload {
  providerKey: string;
  mode: 'login' | 'bind';
  tenantCode?: string;
  redirectUri?: string;
  postLoginRedirect?: string;
}

export interface SocialAuthorizeRespPayload {
  authorizeUrl: string;
}

export interface SocialCallbackReqPayload {
  state: string;
  code?: string;
  authCode?: string;
  error?: string;
  errorDescription?: string;
  providerKey?: string;
}

const MOCK_CONTROL_TIMEOUT_MS = 5_000;

export class ExtAuthSocialApiClient {
  private readonly api: SolidApiClient;

  /**
   * 基于核心 {@link SolidApiClient} 构造社交登录黑盒辅助客户端。
   *
   * @param api 管理端 {@link SolidApiClient}
   */
  constructor(api: SolidApiClient) {
    this.api = api;
  }

  private async fetchEnvelopeRaw<T>(
    method: 'GET' | 'POST' | 'DELETE',
    endpoint: string,
    data?: unknown,
  ): Promise<SocialRawEnvelopeResult<T>> {
    const resp = await this.api.fetchRaw(method, endpoint, data !== undefined ? { data } : {});
    const status = resp.status();
    const rawBody = await resp.text();
    let envelope: ResultEnvelope<T>;
    try {
      envelope = JSON.parse(rawBody) as ResultEnvelope<T>;
    } catch {
      throw new Error(`${method} ${endpoint} 返回非 JSON 响应 (HTTP ${status}): ${rawBody.slice(0, 200)}`);
    }
    return { status, rawBody, envelope };
  }

  /**
   * 申请第三方社交授权跳转链接并强制校检信封成功。
   *
   * @param payload 授权请求体
   * @return 包含完整 `authorizeUrl` 的视图对象
   */
  async authorize(payload: SocialAuthorizeReqPayload): Promise<SocialAuthorizeRespPayload> {
    return this.api.call<SocialAuthorizeRespPayload>('POST', '/admin/ext/auth-social/authorize', {
      data: payload,
    });
  }

  /**
   * 发起 `POST /admin/ext/auth-social/authorize` 原始调用（用于负向与拦截校验）。
   *
   * @param payload 授权请求体
   * @return 原始 HTTP 状态与响应信封
   */
  async authorizeRaw(
    payload: SocialAuthorizeReqPayload,
  ): Promise<SocialRawEnvelopeResult<SocialAuthorizeRespPayload | null>> {
    return this.fetchEnvelopeRaw<SocialAuthorizeRespPayload | null>(
      'POST',
      '/admin/ext/auth-social/authorize',
      payload,
    );
  }

  /**
   * 提交第三方授权回调参数并强制校检信封成功。
   *
   * @param payload 回调请求体
   * @return 四态分流响应视图
   */
  async callback(payload: SocialCallbackReqPayload): Promise<SocialCallbackPayload> {
    return this.api.call<SocialCallbackPayload>('POST', '/admin/ext/auth-social/callback', {
      data: payload,
    });
  }

  /**
   * 发起 `POST /admin/ext/auth-social/callback` 原始调用。
   *
   * @param payload 回调请求体
   * @return 原始 HTTP 状态与响应信封
   */
  async callbackRaw(
    payload: SocialCallbackReqPayload,
  ): Promise<SocialRawEnvelopeResult<SocialCallbackPayload | null>> {
    return this.fetchEnvelopeRaw<SocialCallbackPayload | null>(
      'POST',
      '/admin/ext/auth-social/callback',
      payload,
    );
  }

  /**
   * 查询当前登录账号在真实归属租户下的有效社交账号绑定列表。
   *
   * @return 社交账号绑定列表
   */
  async listBindings(): Promise<SocialBindingPayload[]> {
    const data = await this.api.call<SocialBindingPayload[]>('GET', '/admin/ext/auth-social/bindings');
    return data ?? [];
  }

  /**
   * 解绑当前登录账号在指定渠道下的第三方社交账号。
   *
   * @param providerKey 社交渠道配置键
   */
  async unbind(providerKey: string): Promise<void> {
    await this.api.call<void>(
      'DELETE',
      `/admin/ext/auth-social/bindings/${encodeURIComponent(providerKey)}`,
    );
  }

  /**
   * 发起 `DELETE /admin/ext/auth-social/bindings/{providerKey}` 原始调用。
   *
   * @param providerKey 社交渠道配置键
   * @return 原始 HTTP 状态与响应信封
   */
  async unbindRaw(providerKey: string): Promise<SocialRawEnvelopeResult<unknown>> {
    return this.fetchEnvelopeRaw<unknown>(
      'DELETE',
      `/admin/ext/auth-social/bindings/${encodeURIComponent(providerKey)}`,
    );
  }

  /**
   * 使用 `grantType='social'` 与一次性直登票据发起 `/admin/auth/login` 原始调用。
   *
   * @param ticket     直登票据
   * @param tenantCode 可选租户编码
   * @return 登录响应封装
   */
  async loginWithSocialTicketRaw(
    ticket: string,
    tenantCode?: string,
  ): Promise<SocialRawEnvelopeResult<AdminLoginResponse | null>> {
    return this.fetchEnvelopeRaw<AdminLoginResponse | null>('POST', '/admin/auth/login', {
      grantType: 'social',
      tenantCode,
      extras: { ticket },
    });
  }

  /**
   * 使用账密授权与首登绑定票据发起 `/admin/auth/login` 原始调用（用于并发抢绑或绑定票据校验）。
   *
   * @param input 登录凭据与 `socialBindTicket`
   * @return 登录响应封装
   */
  async loginWithPasswordAndBindTicketRaw(input: {
    username: string;
    password: string;
    tenantCode?: string;
    socialBindTicket: string;
  }): Promise<SocialRawEnvelopeResult<AdminLoginResponse | null>> {
    return this.fetchEnvelopeRaw<AdminLoginResponse | null>('POST', '/admin/auth/login', {
      grantType: 'password',
      username: input.username,
      password: input.password,
      tenantCode: input.tenantCode,
      extras: { socialBindTicket: input.socialBindTicket },
    });
  }

  /**
   * 仅清理社交登录、OTP 与认证相关的 `rate_limit:ip:` 桶键，防止双端连续执行触发 429。
   *
   * @param redis 只读与受限清理 {@link RedisProbe}
   */
  async cleanupRateLimitBuckets(redis: RedisProbe): Promise<void> {
    await redis.deleteRateLimitKeys('*rate_limit:ip:*:ext:auth-social:*', false);
    await redis.deleteRateLimitKeys('*rate_limit:ip:*:ext:auth-otp:*', false);
    await redis.deleteRateLimitKeys('*rate_limit:ip:*:auth:*', false);
  }
}

export class OidcMockIdpControlClient {
  private readonly baseUrl: string;

  /**
   * 构造面向本地 RS256 OIDC Mock IdP 的编排控制客户端（强制配置 5 秒网络超时）。
   *
   * @param baseUrl Mock IdP 基地址（如 `http://127.0.0.1:xxxxx`）
   */
  constructor(baseUrl: string) {
    this.baseUrl = baseUrl.replace(/\/+$/, '');
  }

  private async requestJson<T>(
    method: 'GET' | 'POST',
    endpoint: string,
    body?: unknown,
  ): Promise<T> {
    const resp = await fetch(`${this.baseUrl}${endpoint}`, {
      method,
      headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(MOCK_CONTROL_TIMEOUT_MS),
    });
    const text = await resp.text();
    if (!resp.ok) {
      throw new Error(`OIDC Mock IdP ${method} ${endpoint} 失败 (HTTP ${resp.status}): ${text}`);
    }
    return JSON.parse(text) as T;
  }

  /**
   * 检查本地 OIDC Mock IdP 健康状态与生效 `issuer`。
   *
   * @return Mock IdP 健康状态信息
   */
  async checkHealth(): Promise<{ ok: boolean; issuer: string; port: number; clientId: string }> {
    const health = await this.requestJson<{
      ok: boolean;
      issuer: string;
      port: number;
      clientId: string;
    }>('GET', '/__mock/health');
    if (!health.ok) {
      throw new Error(`OIDC Mock IdP 健康检查异常: ${JSON.stringify(health)}`);
    }
    return health;
  }

  /**
   * 动态切换下一次 `/authorize` 返回的第三方用户主体与授权动作（`approve` 或 `cancel`）。
   *
   * @param profile 目标模拟用户主体配置
   */
  async setSubject(profile: OidcMockSubjectProfile): Promise<void> {
    await this.requestJson<{ ok: boolean }>('POST', '/__mock/subject', profile);
  }

  /**
   * 读取 OIDC Mock IdP 累计协议交互统计（Discovery / JWKS / PKCE / 回调 URI 校对）。
   *
   * @return 实时统计快照
   */
  async getStats(): Promise<OidcMockIdpStats> {
    return this.requestJson<OidcMockIdpStats>('GET', '/__mock/stats');
  }

  /**
   * 重置 Mock IdP 统计计数器与内存临时授权码/访问令牌。
   *
   * @param options 可选重置策略；跨前端轮次复用同一后端 JVM 缓存时可保留 Discovery/JWKS 累计计数
   */
  async reset(options?: { preserveDiscoveryStats?: boolean }): Promise<void> {
    await this.requestJson<{ ok: boolean }>('POST', '/__mock/reset', options ?? {});
  }
}
