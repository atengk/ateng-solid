import type { PageResult, ResultEnvelope, SolidApiClient } from './api-client';
import type {
  JwkPublicKey,
  OAuth2TokenResponse,
  OidcDiscoveryDocument,
  OidcUserInfoResponse,
  SsoAuthorizeConfirmVO,
  SsoAuthorizeInspectVO,
  SsoClientSecretOnceVO,
  SsoClientVO,
  SsoGrantVO,
  SsoJwkKeyItemVO,
  SsoJwkOverviewVO,
  SsoPersonalGrantVO,
  SsoSecretGraceHours,
} from '../core/ext-sso-server-rules';

/**
 * `ext-sso-server` 全栈黑盒接口客户端：
 * 覆盖 7 大 RFC/OIDC 协议端点（原生 `fetch` + `redirect: 'manual'` 零 CookieJar 污染与动态 CORS 探测）、
 * 两阶段授权同意桥接（`/admin/ext/sso-server/authorize/*`）、客户端/双密钥/授权/JWK 管理台（`/admin/ext/sso-server/*`）
 * 与个人中心「已授权应用」自助撤权（`/admin/ext/sso-server/personal/grants`）。
 *
 * @author Ateng
 * @since 2026-12-15
 */

export interface SsoRawEnvelopeResult<T> {
  status: number;
  rawBody: string;
  envelope: ResultEnvelope<T>;
}

export interface SsoClientSaveInput {
  clientId?: string;
  clientName: string;
  clientType: 'CONFIDENTIAL' | 'PUBLIC';
  tokenEndpointAuthMethods?: string[];
  authorizedGrantTypes: string[];
  redirectUris: string[];
  postLogoutRedirectUris?: string[];
  allowedOrigins?: string[];
  allowedScopes: string[];
  requirePkce?: boolean;
  autoApprove?: boolean;
  allowCrossTenant?: boolean;
  accessTokenTtlSeconds?: number;
  idTokenTtlSeconds?: number;
  refreshTokenTtlSeconds?: number;
  logoUrl?: string;
  description?: string;
}

export interface SsoClientUpdateInput extends Omit<SsoClientSaveInput, 'clientId' | 'clientType'> {
  version?: number;
}

export interface ProtocolRedirectResult {
  status: number;
  location: string;
  parsedLocation: URL | null;
  headers: Record<string, string>;
  bodyText: string;
}

export interface ProtocolJsonResult<T> {
  status: number;
  headers: Record<string, string>;
  rawBody: string;
  body: T | null;
}

export type TokenAuthMode = 'basic' | 'post' | 'none';

const PROTOCOL_TIMEOUT_MS = 20_000;

function headersToRecord(headers: Headers): Record<string, string> {
  const record: Record<string, string> = {};
  headers.forEach((value, key) => {
    record[key] = value;
  });
  return record;
}

export class ExtSsoServerApiClient {
  private readonly api: SolidApiClient;
  private readonly baseUrl: string;

  /**
   * 基于已绑定或匿名的 {@link SolidApiClient} 及服务端基地址构造 SSO 黑盒客户端。
   *
   * @param api     管理台或匿名 {@link SolidApiClient}
   * @param baseUrl 后端协议入口基地址（单体 `28100` 或 Cloud 网关 `28100`）
   */
  constructor(api: SolidApiClient, baseUrl: string) {
    this.api = api;
    this.baseUrl = baseUrl.replace(/\/+$/, '');
  }

  /**
   * 派生绑定另一组 {@link SolidApiClient} 身份的新客户端实例。
   *
   * @param nextApi 目标管理台会话客户端
   * @return 新的 {@link ExtSsoServerApiClient}
   */
  withApi(nextApi: SolidApiClient): ExtSsoServerApiClient {
    return new ExtSsoServerApiClient(nextApi, this.baseUrl);
  }

  private async fetchEnvelopeRaw<T>(
    method: 'GET' | 'POST' | 'PUT' | 'DELETE',
    endpoint: string,
    options: {
      params?: Record<string, string | number | boolean | undefined>;
      data?: unknown;
      headers?: Record<string, string>;
    } = {},
  ): Promise<SsoRawEnvelopeResult<T>> {
    const resp = await this.api.fetchRaw(method, endpoint, options);
    const status = resp.status();
    const rawBody = await resp.text();
    let envelope: ResultEnvelope<T>;
    try {
      envelope = JSON.parse(rawBody) as ResultEnvelope<T>;
    } catch {
      throw new Error(
        `${method} ${endpoint} 返回非 JSON 响应 (HTTP ${status}): ${rawBody.slice(0, 200)}`,
      );
    }
    return { status, rawBody, envelope };
  }

  private async fetchProtocolRaw(
    method: 'GET' | 'POST' | 'OPTIONS',
    pathOrQuery: string,
    options: {
      headers?: Record<string, string>;
      formBody?: Record<string, string | undefined>;
    } = {},
  ): Promise<{
    status: number;
    headers: Record<string, string>;
    bodyText: string;
  }> {
    const cleanPath = pathOrQuery.startsWith('/') ? pathOrQuery : `/${pathOrQuery}`;
    const url = `${this.baseUrl}${cleanPath}`;
    const headers: Record<string, string> = { ...(options.headers ?? {}) };
    let body: string | undefined;
    if (options.formBody) {
      const form = new URLSearchParams();
      for (const [k, v] of Object.entries(options.formBody)) {
        if (v !== undefined) {
          form.set(k, v);
        }
      }
      body = form.toString();
      if (!headers['Content-Type']) {
        headers['Content-Type'] = 'application/x-www-form-urlencoded';
      }
    }
    const resp = await fetch(url, {
      method,
      headers,
      body,
      redirect: 'manual',
      signal: AbortSignal.timeout(PROTOCOL_TIMEOUT_MS),
    });
    return {
      status: resp.status,
      headers: headersToRecord(resp.headers),
      bodyText: await resp.text(),
    };
  }

  // ===========================================================================
  // 1. 标准 RFC / OIDC 协议端点（匿名协议通道 + CORS 探测）
  // ===========================================================================

  /**
   * 拉取 OIDC Discovery 元数据文档（`GET /.well-known/openid-configuration`）。
   */
  async fetchDiscovery(
    extraHeaders?: Record<string, string>,
  ): Promise<ProtocolJsonResult<OidcDiscoveryDocument>> {
    const res = await this.fetchProtocolRaw('GET', '/.well-known/openid-configuration', {
      headers: extraHeaders,
    });
    let parsed: OidcDiscoveryDocument | null = null;
    try {
      parsed = JSON.parse(res.bodyText) as OidcDiscoveryDocument;
    } catch {
      parsed = null;
    }
    return { status: res.status, headers: res.headers, rawBody: res.bodyText, body: parsed };
  }

  /**
   * 拉取平台公钥集 JWKS（`GET /.well-known/jwks.json`）。
   */
  async fetchJwks(
    extraHeaders?: Record<string, string>,
  ): Promise<ProtocolJsonResult<{ keys: JwkPublicKey[] }>> {
    const res = await this.fetchProtocolRaw('GET', '/.well-known/jwks.json', {
      headers: extraHeaders,
    });
    let parsed: { keys: JwkPublicKey[] } | null = null;
    try {
      parsed = JSON.parse(res.bodyText) as { keys: JwkPublicKey[] };
    } catch {
      parsed = null;
    }
    return { status: res.status, headers: res.headers, rawBody: res.bodyText, body: parsed };
  }

  /**
   * 发起 OAuth 2.0 / OIDC 授权端点请求（`GET /oauth2/authorize`，不自动跟随 302）。
   */
  async initiateAuthorize(
    params: Record<string, string | undefined>,
    extraHeaders?: Record<string, string>,
  ): Promise<ProtocolRedirectResult> {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined) {
        qs.set(k, v);
      }
    }
    const res = await this.fetchProtocolRaw('GET', `/oauth2/authorize?${qs.toString()}`, {
      headers: extraHeaders,
    });
    const location = res.headers['location'] ?? res.headers['Location'] ?? '';
    let parsedLocation: URL | null = null;
    if (location) {
      try {
        parsedLocation = new URL(location, this.baseUrl);
      } catch {
        parsedLocation = null;
      }
    }
    return {
      status: res.status,
      location,
      parsedLocation,
      headers: res.headers,
      bodyText: res.bodyText,
    };
  }

  /**
   * 调用 `/oauth2/token` 换票或刷新令牌，支持 `client_secret_basic` / `client_secret_post` / `none`。
   */
  async exchangeToken(
    params: {
      grantType: 'authorization_code' | 'refresh_token' | 'client_credentials';
      clientId: string;
      clientSecret?: string;
      code?: string;
      redirectUri?: string;
      codeVerifier?: string;
      refreshToken?: string;
      scope?: string;
    },
    authMode: TokenAuthMode = 'post',
    extraHeaders?: Record<string, string>,
  ): Promise<ProtocolJsonResult<OAuth2TokenResponse>> {
    const headers: Record<string, string> = { ...(extraHeaders ?? {}) };
    const formBody: Record<string, string | undefined> = {
      grant_type: params.grantType,
      code: params.code,
      redirect_uri: params.redirectUri,
      code_verifier: params.codeVerifier,
      refresh_token: params.refreshToken,
      scope: params.scope,
    };
    if (authMode === 'basic') {
      const creds = Buffer.from(
        `${params.clientId}:${params.clientSecret ?? ''}`,
        'utf8',
      ).toString('base64');
      headers['Authorization'] = `Basic ${creds}`;
    } else if (authMode === 'post') {
      formBody['client_id'] = params.clientId;
      if (params.clientSecret !== undefined) {
        formBody['client_secret'] = params.clientSecret;
      }
    } else {
      formBody['client_id'] = params.clientId;
    }

    const res = await this.fetchProtocolRaw('POST', '/oauth2/token', {
      headers,
      formBody,
    });
    let parsed: OAuth2TokenResponse | null = null;
    try {
      parsed = JSON.parse(res.bodyText) as OAuth2TokenResponse;
    } catch {
      parsed = null;
    }
    return { status: res.status, headers: res.headers, rawBody: res.bodyText, body: parsed };
  }

  /**
   * 携带 Bearer Access Token 查询 `/oauth2/userinfo`。
   */
  async fetchUserInfo(
    accessToken: string,
    extraHeaders?: Record<string, string>,
  ): Promise<ProtocolJsonResult<OidcUserInfoResponse>> {
    const res = await this.fetchProtocolRaw('GET', '/oauth2/userinfo', {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        ...(extraHeaders ?? {}),
      },
    });
    let parsed: OidcUserInfoResponse | null = null;
    try {
      parsed = JSON.parse(res.bodyText) as OidcUserInfoResponse;
    } catch {
      parsed = null;
    }
    return { status: res.status, headers: res.headers, rawBody: res.bodyText, body: parsed };
  }

  /**
   * 调用 `/oauth2/revoke` 撤销令牌或刷新令牌家族。
   */
  async revokeToken(
    params: {
      token: string;
      tokenTypeHint?: 'access_token' | 'refresh_token';
      clientId: string;
      clientSecret?: string;
    },
    authMode: TokenAuthMode = 'post',
    extraHeaders?: Record<string, string>,
  ): Promise<{ status: number; headers: Record<string, string>; bodyText: string }> {
    const headers: Record<string, string> = { ...(extraHeaders ?? {}) };
    const formBody: Record<string, string | undefined> = {
      token: params.token,
      token_type_hint: params.tokenTypeHint,
    };
    if (authMode === 'basic') {
      const creds = Buffer.from(
        `${params.clientId}:${params.clientSecret ?? ''}`,
        'utf8',
      ).toString('base64');
      headers['Authorization'] = `Basic ${creds}`;
    } else if (authMode === 'post') {
      formBody['client_id'] = params.clientId;
      if (params.clientSecret !== undefined) {
        formBody['client_secret'] = params.clientSecret;
      }
    } else {
      formBody['client_id'] = params.clientId;
    }
    return this.fetchProtocolRaw('POST', '/oauth2/revoke', { headers, formBody });
  }

  /**
   * 调用 `/oauth2/logout` 触发 RP-Initiated Logout（不自动跟随 302）。
   */
  async initiateLogout(
    params: {
      idTokenHint?: string;
      clientId?: string;
      postLogoutRedirectUri?: string;
      state?: string;
    },
    extraHeaders?: Record<string, string>,
  ): Promise<ProtocolRedirectResult> {
    const qs = new URLSearchParams();
    if (params.idTokenHint !== undefined) {
      qs.set('id_token_hint', params.idTokenHint);
    }
    if (params.clientId !== undefined) {
      qs.set('client_id', params.clientId);
    }
    if (params.postLogoutRedirectUri !== undefined) {
      qs.set('post_logout_redirect_uri', params.postLogoutRedirectUri);
    }
    if (params.state !== undefined) {
      qs.set('state', params.state);
    }
    const queryStr = qs.toString();
    const endpoint = queryStr ? `/oauth2/logout?${queryStr}` : '/oauth2/logout';
    const res = await this.fetchProtocolRaw('GET', endpoint, { headers: extraHeaders });
    const location = res.headers['location'] ?? res.headers['Location'] ?? '';
    let parsedLocation: URL | null = null;
    if (location) {
      try {
        parsedLocation = new URL(location, this.baseUrl);
      } catch {
        parsedLocation = null;
      }
    }
    return {
      status: res.status,
      location,
      parsedLocation,
      headers: res.headers,
      bodyText: res.bodyText,
    };
  }

  /**
   * 发送原始预检或实际请求以探测协议端点及 `/admin/**` 的 CORS 策略响应头。
   */
  async probeCors(
    method: 'OPTIONS' | 'GET' | 'POST',
    endpoint: string,
    headers: Record<string, string>,
  ): Promise<{ status: number; headers: Record<string, string>; bodyText: string }> {
    return this.fetchProtocolRaw(method, endpoint, { headers });
  }

  // ===========================================================================
  // 2. SPA 两阶段授权同意桥接（/admin/ext/sso-server/authorize/*）
  // ===========================================================================

  async inspectAuthorize(authReqId: string): Promise<SsoAuthorizeInspectVO> {
    return this.api.call<SsoAuthorizeInspectVO>('POST', '/admin/ext/sso-server/authorize/inspect', {
      data: { authReqId },
    });
  }

  async inspectAuthorizeRaw(
    authReqId: string,
  ): Promise<SsoRawEnvelopeResult<SsoAuthorizeInspectVO | null>> {
    return this.fetchEnvelopeRaw<SsoAuthorizeInspectVO | null>(
      'POST',
      '/admin/ext/sso-server/authorize/inspect',
      { data: { authReqId } },
    );
  }

  async confirmAuthorize(input: {
    authReqId: string;
    approved: boolean;
    approvedScopes?: string[];
  }): Promise<SsoAuthorizeConfirmVO> {
    return this.api.call<SsoAuthorizeConfirmVO>('POST', '/admin/ext/sso-server/authorize/confirm', {
      data: input,
    });
  }

  async confirmAuthorizeRaw(input: {
    authReqId: string;
    approved: boolean;
    approvedScopes?: string[];
  }): Promise<SsoRawEnvelopeResult<SsoAuthorizeConfirmVO | null>> {
    return this.fetchEnvelopeRaw<SsoAuthorizeConfirmVO | null>(
      'POST',
      '/admin/ext/sso-server/authorize/confirm',
      { data: input },
    );
  }

  // ===========================================================================
  // 3. 客户端应用治理（/admin/ext/sso-server/clients/*）
  // ===========================================================================

  async pageClients(
    params: {
      current?: number;
      size?: number;
      keyword?: string;
      clientType?: string;
      status?: 0 | 1;
    } = {},
  ): Promise<PageResult<SsoClientVO>> {
    return this.api.call<PageResult<SsoClientVO>>('GET', '/admin/ext/sso-server/clients/page', {
      params,
    });
  }

  async getClientDetail(id: string): Promise<SsoClientVO> {
    return this.api.call<SsoClientVO>('GET', `/admin/ext/sso-server/clients/${encodeURIComponent(id)}`);
  }

  async createClient(input: SsoClientSaveInput): Promise<SsoClientSecretOnceVO> {
    return this.api.call<SsoClientSecretOnceVO>('POST', '/admin/ext/sso-server/clients', {
      data: input,
    });
  }

  async createClientRaw(
    input: SsoClientSaveInput,
  ): Promise<SsoRawEnvelopeResult<SsoClientSecretOnceVO | null>> {
    return this.fetchEnvelopeRaw<SsoClientSecretOnceVO | null>(
      'POST',
      '/admin/ext/sso-server/clients',
      { data: input },
    );
  }

  async updateClient(id: string, input: SsoClientUpdateInput): Promise<SsoClientVO> {
    return this.api.call<SsoClientVO>('PUT', `/admin/ext/sso-server/clients/${encodeURIComponent(id)}`, {
      data: input,
    });
  }

  async updateClientStatus(id: string, status: 0 | 1): Promise<void> {
    await this.api.call<void>(
      'PUT',
      `/admin/ext/sso-server/clients/${encodeURIComponent(id)}/status`,
      { data: { status } },
    );
  }

  async deleteClient(id: string): Promise<void> {
    await this.api.call<void>('DELETE', `/admin/ext/sso-server/clients/${encodeURIComponent(id)}`);
  }

  async rotateClientSecret(
    id: string,
    graceHours: SsoSecretGraceHours = 24,
  ): Promise<SsoClientSecretOnceVO> {
    return this.api.call<SsoClientSecretOnceVO>(
      'POST',
      `/admin/ext/sso-server/clients/${encodeURIComponent(id)}/rotate-secret`,
      { data: { graceHours } },
    );
  }

  async revokeSecondarySecret(id: string): Promise<SsoClientVO> {
    return this.api.call<SsoClientVO>(
      'POST',
      `/admin/ext/sso-server/clients/${encodeURIComponent(id)}/revoke-secondary-secret`,
    );
  }

  // ===========================================================================
  // 4. 授权同意台账与个人自助撤权
  // ===========================================================================

  async pageGrants(
    params: { current?: number; size?: number; clientId?: string; userId?: string } = {},
  ): Promise<PageResult<SsoGrantVO>> {
    return this.api.call<PageResult<SsoGrantVO>>('GET', '/admin/ext/sso-server/grants/page', {
      params,
    });
  }

  async revokeGrant(id: string): Promise<void> {
    await this.api.call<void>('DELETE', `/admin/ext/sso-server/grants/${encodeURIComponent(id)}`);
  }

  async listPersonalGrants(): Promise<SsoPersonalGrantVO[]> {
    const res = await this.api.call<SsoPersonalGrantVO[]>(
      'GET',
      '/admin/ext/sso-server/personal/grants',
    );
    return res ?? [];
  }

  async revokePersonalGrant(id: string): Promise<void> {
    await this.api.call<void>(
      'DELETE',
      `/admin/ext/sso-server/personal/grants/${encodeURIComponent(id)}`,
    );
  }

  // ===========================================================================
  // 5. 平台托管 JWK 签名密钥治理（/admin/ext/sso-server/keys/*）
  // ===========================================================================

  async getKeysOverview(): Promise<SsoJwkOverviewVO> {
    return this.api.call<SsoJwkOverviewVO>('GET', '/admin/ext/sso-server/keys/overview');
  }

  async getKeysOverviewRaw(): Promise<SsoRawEnvelopeResult<SsoJwkOverviewVO | null>> {
    return this.fetchEnvelopeRaw<SsoJwkOverviewVO | null>(
      'GET',
      '/admin/ext/sso-server/keys/overview',
    );
  }

  async rotateJwkKey(): Promise<SsoJwkKeyItemVO> {
    return this.api.call<SsoJwkKeyItemVO>('POST', '/admin/ext/sso-server/keys/rotate');
  }

  async rotateJwkKeyRaw(): Promise<SsoRawEnvelopeResult<SsoJwkKeyItemVO | null>> {
    return this.fetchEnvelopeRaw<SsoJwkKeyItemVO | null>(
      'POST',
      '/admin/ext/sso-server/keys/rotate',
    );
  }

  async expireJwkKey(id: string): Promise<SsoJwkKeyItemVO> {
    return this.api.call<SsoJwkKeyItemVO>(
      'POST',
      `/admin/ext/sso-server/keys/${encodeURIComponent(id)}/expire`,
    );
  }

  async expireJwkKeyRaw(id: string): Promise<SsoRawEnvelopeResult<SsoJwkKeyItemVO | null>> {
    return this.fetchEnvelopeRaw<SsoJwkKeyItemVO | null>(
      'POST',
      `/admin/ext/sso-server/keys/${encodeURIComponent(id)}/expire`,
    );
  }
}
