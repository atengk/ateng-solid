import { expect, type APIRequestContext } from '@playwright/test';
import type { PageResult, ResultEnvelope, SolidApiClient } from './api-client';
import type { MemberSmsScene } from '../core/ext-member-rules';

/**
 * `ext-member` 双端强类型接口客户端：
 * 覆盖 20 个 `/admin/ext/member/**` 运营接口（含 `66300` App 版本发布）与 `/app/auth/**`、`/app/member/**` C 端接口，
 * 全量雪花 ID 与 `tenantId` 均保持十进制字符串，C 端令牌统一经裸 `satoken-app` 头透传。
 *
 * @author Ateng
 * @since 2026-12-25
 */

export interface MemberClientVO {
  id: string;
  tenantId: string;
  channelType: string;
  clientName: string;
  appId: string;
  appleTeamId?: string | null;
  appleKeyId?: string | null;
  secretMasked?: string | null;
  publicConfigJson?: string | null;
  platformShared: number;
  isDefault: number;
  status: number;
  remark?: string | null;
  createTime?: string | null;
  updateTime?: string | null;
}

export interface MemberClientCreateInput {
  channelType: string;
  clientName: string;
  appId: string;
  appSecret?: string;
  appleTeamId?: string;
  appleKeyId?: string;
  applePrivateKeyPem?: string;
  publicConfigJson?: string;
  platformShared?: number;
  isDefault?: number;
  status?: number;
  remark?: string;
}

export interface MemberClientUpdateInput {
  channelType?: string;
  appId?: string;
  clientName: string;
  appSecret?: string;
  appleTeamId?: string;
  appleKeyId?: string;
  applePrivateKeyPem?: string;
  publicConfigJson?: string;
  platformShared?: number;
  isDefault?: number;
  remark?: string;
}

export type MemberAppVersionPlatform = 'ANDROID' | 'IOS';

export interface MemberAppVersionVO {
  id: string;
  tenantId: string;
  platform: MemberAppVersionPlatform | string;
  versionName: string;
  versionCode: number;
  minSupportedCode: number;
  updateLog?: string | null;
  downloadUrl: string;
  status: number;
  publishTime?: string | null;
  remark?: string | null;
  createTime?: string | null;
  updateTime?: string | null;
}

export interface MemberAppVersionCreateInput {
  platform: MemberAppVersionPlatform | string;
  versionName: string;
  versionCode: number;
  minSupportedCode: number;
  updateLog?: string;
  downloadUrl: string;
  status?: 0 | 1;
  remark?: string;
}

export interface MemberAppVersionUpdateInput {
  platform?: MemberAppVersionPlatform | string;
  versionName: string;
  versionCode: number;
  minSupportedCode: number;
  updateLog?: string;
  downloadUrl: string;
  status?: 0 | 1;
  remark?: string;
}

export interface MemberAppVersionCheckDTO {
  updateType: 'UP_TO_DATE' | 'OPTIONAL' | 'FORCE' | string;
  latestVersionName?: string | null;
  latestVersionCode?: number | null;
  minSupportedCode?: number | null;
  updateLog?: string | null;
  downloadUrl?: string | null;
  publishTime?: string | null;
}

export interface MemberBoundIdentityVO {
  channelType: string;
  boundTime?: string | null;
  lastLoginTime?: string | null;
  unbindable: boolean;
}

export interface MemberClientProbeVO {
  success: boolean;
  latencyMs: number;
  message?: string;
}

export interface MemberClientQrCodeInput {
  scene: string;
  page?: string;
  envVersion?: 'release' | 'trial' | 'develop';
  width?: number;
}

export interface MemberAdminPageItemVO {
  id: string;
  tenantId: string;
  memberNo: string;
  nickname: string;
  avatarUrl?: string | null;
  gender?: number | null;
  phone?: string | null;
  status: number;
  registerChannel?: string | null;
  lastLoginTime?: string | null;
  createTime?: string | null;
}

export interface MemberIdentityVO {
  id: string;
  tenantId: string;
  memberId: string;
  channelType: string;
  appId: string;
  openId: string;
  unionId?: string | null;
  boundTime?: string | null;
  lastLoginTime?: string | null;
}

export interface MemberAdminDetailVO extends MemberAdminPageItemVO {
  remark?: string | null;
  identities?: MemberIdentityVO[];
}

export interface MemberBootConfigDTO {
  tenantEnabled: boolean;
  effectiveTenantId: string;
  tenantName?: string | null;
  clientMode?: string | null;
  wechatMpEnabled: boolean;
  wechatAppEnabled: boolean;
  appleLoginEnabled: boolean;
  smsLoginEnabled: boolean;
  mallEnabled: boolean;
  mockLoginEnabled: boolean;
  publicTenantListEnabled: boolean;
}

export interface PublicTenantSummaryDTO {
  tenantId: string;
  tenantCode: string;
  tenantName: string;
}

export interface MemberLoginVO {
  tokenName: string;
  tokenValue: string;
  expireIn: number;
  memberId: string;
  memberNo: string;
  nickname: string;
  avatarUrl?: string | null;
  phoneBound: boolean;
  newMember: boolean;
}

export interface MemberSmsSendVO {
  cooldownSeconds: number;
  expireSeconds: number;
}

export interface MemberProfileVO {
  memberId: string;
  memberNo: string;
  nickname: string;
  avatarUrl?: string | null;
  gender?: number | null;
  phoneMasked?: string | null;
  phoneBound: boolean;
  registerChannel?: string | null;
  createTime?: string | null;
}

export interface MemberAvatarUploadVO {
  avatarKey: string;
  avatarUrl: string;
}

const APP_TIMEOUT_MS = 45_000;

/**
 * `/admin/ext/member/**` 运营管理接口客户端（共 14 个端点）。
 */
export class ExtMemberAdminApiClient {
  private readonly api: SolidApiClient;

  constructor(api: SolidApiClient) {
    this.api = api;
  }

  async pageClients(
    params: {
      current?: number;
      size?: number;
      clientName?: string;
      appId?: string;
      channelType?: string;
      status?: number;
    } = {},
  ): Promise<PageResult<MemberClientVO>> {
    return this.api.call<PageResult<MemberClientVO>>('GET', '/admin/ext/member/clients/page', {
      params,
    });
  }

  async getClientDetail(id: string): Promise<MemberClientVO> {
    return this.api.call<MemberClientVO>(
      'GET',
      `/admin/ext/member/clients/${encodeURIComponent(id)}`,
    );
  }

  async createClient(input: MemberClientCreateInput): Promise<MemberClientVO> {
    return this.api.call<MemberClientVO>('POST', '/admin/ext/member/clients', { data: input });
  }

  async updateClient(id: string, input: MemberClientUpdateInput): Promise<MemberClientVO> {
    return this.api.call<MemberClientVO>(
      'PUT',
      `/admin/ext/member/clients/${encodeURIComponent(id)}`,
      { data: input },
    );
  }

  async deleteClient(id: string): Promise<void> {
    await this.api.call<void>('DELETE', `/admin/ext/member/clients/${encodeURIComponent(id)}`);
  }

  async updateClientStatus(id: string, status: 0 | 1): Promise<MemberClientVO> {
    return this.api.call<MemberClientVO>(
      'PUT',
      `/admin/ext/member/clients/${encodeURIComponent(id)}/status`,
      { data: { status } },
    );
  }

  async setDefaultClient(id: string): Promise<MemberClientVO> {
    return this.api.call<MemberClientVO>(
      'PUT',
      `/admin/ext/member/clients/${encodeURIComponent(id)}/default`,
    );
  }

  async probeClient(id: string): Promise<MemberClientProbeVO> {
    return this.api.call<MemberClientProbeVO>(
      'POST',
      `/admin/ext/member/clients/${encodeURIComponent(id)}/probe`,
    );
  }

  /**
   * 实时拉取微信小程序码 PNG 字节流或接收异常 JSON 信封（不做自动解包）。
   */
  async generateQrCodeRaw(
    id: string,
    input: MemberClientQrCodeInput,
  ): Promise<{
    status: number;
    contentType: string;
    body: Buffer;
    errorEnvelope?: ResultEnvelope<unknown>;
  }> {
    const resp = await this.api.fetchRaw(
      'POST',
      `/admin/ext/member/clients/${encodeURIComponent(id)}/qrcode`,
      { data: input },
    );
    const status = resp.status();
    const contentType = (resp.headers()['content-type'] ?? '').toLowerCase();
    const body = Buffer.from(await resp.body());
    if (contentType.includes('application/json')) {
      const errorEnvelope = JSON.parse(body.toString('utf8')) as ResultEnvelope<unknown>;
      return { status, contentType, body, errorEnvelope };
    }
    return { status, contentType, body };
  }

  async pageMembers(
    params: {
      current?: number;
      size?: number;
      phone?: string;
      nickname?: string;
      status?: number;
      registerChannel?: string;
    } = {},
  ): Promise<PageResult<MemberAdminPageItemVO>> {
    return this.api.call<PageResult<MemberAdminPageItemVO>>('GET', '/admin/ext/member/users/page', {
      params,
    });
  }

  async getMemberDetail(id: string): Promise<MemberAdminDetailVO> {
    return this.api.call<MemberAdminDetailVO>(
      'GET',
      `/admin/ext/member/users/${encodeURIComponent(id)}`,
    );
  }

  async updateMember(
    id: string,
    input: { nickname: string; remark?: string },
  ): Promise<MemberAdminDetailVO> {
    return this.api.call<MemberAdminDetailVO>(
      'PUT',
      `/admin/ext/member/users/${encodeURIComponent(id)}`,
      { data: input },
    );
  }

  async updateMemberStatus(id: string, status: 0 | 1): Promise<MemberAdminDetailVO> {
    return this.api.call<MemberAdminDetailVO>(
      'PUT',
      `/admin/ext/member/users/${encodeURIComponent(id)}/status`,
      { data: { status } },
    );
  }

  async kickoutMember(id: string): Promise<void> {
    await this.api.call<void>(
      'POST',
      `/admin/ext/member/users/${encodeURIComponent(id)}/kickout`,
    );
  }

  async pageVersions(
    params: {
      current?: number;
      size?: number;
      platform?: MemberAppVersionPlatform | string;
      status?: 0 | 1;
      keyword?: string;
    } = {},
  ): Promise<PageResult<MemberAppVersionVO>> {
    return this.api.call<PageResult<MemberAppVersionVO>>(
      'GET',
      '/admin/ext/member/versions/page',
      { params },
    );
  }

  async getVersionDetail(id: string): Promise<MemberAppVersionVO> {
    return this.api.call<MemberAppVersionVO>(
      'GET',
      `/admin/ext/member/versions/${encodeURIComponent(id)}`,
    );
  }

  async createVersion(input: MemberAppVersionCreateInput): Promise<MemberAppVersionVO> {
    return this.api.call<MemberAppVersionVO>('POST', '/admin/ext/member/versions', {
      data: input,
    });
  }

  async updateVersion(
    id: string,
    input: MemberAppVersionUpdateInput,
  ): Promise<MemberAppVersionVO> {
    return this.api.call<MemberAppVersionVO>(
      'PUT',
      `/admin/ext/member/versions/${encodeURIComponent(id)}`,
      { data: input },
    );
  }

  async updateVersionStatus(id: string, status: 0 | 1): Promise<MemberAppVersionVO> {
    return this.api.call<MemberAppVersionVO>(
      'PUT',
      `/admin/ext/member/versions/${encodeURIComponent(id)}/status`,
      { data: { status } },
    );
  }

  async deleteVersion(id: string): Promise<void> {
    await this.api.call<void>('DELETE', `/admin/ext/member/versions/${encodeURIComponent(id)}`);
  }
}

export interface ExtMemberAppApiClientOptions {
  appToken?: string;
  tenantId?: string;
  mpAppId?: string;
  clientAppId?: string;
  clientChannel?: string;
  appPlatform?: string;
  appVersion?: string;
}

/**
 * C 端 `/app/auth/**` 与 `/app/member/**` 强类型接口客户端（裸 `satoken-app` 头，禁加 `Bearer` 前缀）。
 */
export class ExtMemberAppApiClient {
  private readonly request: APIRequestContext;
  private readonly baseUrl: string;
  private readonly appToken: string;
  private readonly tenantId: string;
  private readonly mpAppId: string;
  private readonly clientAppId: string;
  private readonly clientChannel: string;
  private readonly appPlatform: string;
  private readonly appVersion: string;

  constructor(
    request: APIRequestContext,
    baseUrl: string,
    options: ExtMemberAppApiClientOptions = {},
  ) {
    this.request = request;
    this.baseUrl = baseUrl.replace(/\/+$/, '');
    this.appToken = options.appToken ?? '';
    this.tenantId = options.tenantId ?? '';
    this.mpAppId = options.mpAppId ?? '';
    this.clientAppId = options.clientAppId ?? '';
    this.clientChannel = options.clientChannel ?? '';
    this.appPlatform = options.appPlatform ?? '';
    this.appVersion = options.appVersion ?? '';
  }

  private cloneWith(overrides: ExtMemberAppApiClientOptions): ExtMemberAppApiClient {
    return new ExtMemberAppApiClient(this.request, this.baseUrl, {
      appToken: this.appToken,
      tenantId: this.tenantId,
      mpAppId: this.mpAppId,
      clientAppId: this.clientAppId,
      clientChannel: this.clientChannel,
      appPlatform: this.appPlatform,
      appVersion: this.appVersion,
      ...overrides,
    });
  }

  withSession(appToken: string): ExtMemberAppApiClient {
    return this.cloneWith({ appToken });
  }

  withTenant(tenantId: string): ExtMemberAppApiClient {
    return this.cloneWith({ tenantId });
  }

  withMpAppId(mpAppId: string): ExtMemberAppApiClient {
    return this.cloneWith({ mpAppId });
  }

  withClientApp(clientAppId: string, clientChannel = 'MOBILE_APP'): ExtMemberAppApiClient {
    return this.cloneWith({ clientAppId, clientChannel });
  }

  withAppPlatform(appPlatform: string, appVersion?: string): ExtMemberAppApiClient {
    return this.cloneWith({
      appPlatform,
      appVersion: appVersion ?? this.appVersion,
    });
  }

  private buildHeaders(extra?: Record<string, string>): Record<string, string> {
    const headers: Record<string, string> = { ...extra };
    if (this.tenantId) {
      headers['X-Tenant-Id'] = this.tenantId;
    }
    if (this.mpAppId) {
      headers['X-Mp-App-Id'] = this.mpAppId;
    }
    if (this.clientAppId) {
      headers['X-Client-App-Id'] = this.clientAppId;
    }
    if (this.clientChannel) {
      headers['X-Client-Channel'] = this.clientChannel;
    }
    if (this.appPlatform) {
      headers['X-App-Platform'] = this.appPlatform;
    }
    if (this.appVersion) {
      headers['X-App-Version'] = this.appVersion;
    }
    if (this.appToken) {
      headers['satoken-app'] = this.appToken;
    }
    return headers;
  }

  private buildUrl(endpoint: string, params?: Record<string, string | number | undefined>): string {
    const cleanPath = endpoint.startsWith('/') ? endpoint : `/${endpoint}`;
    const url = new URL(`${this.baseUrl}${cleanPath}`);
    if (params) {
      for (const [k, v] of Object.entries(params)) {
        if (v !== undefined && v !== '') {
          url.searchParams.set(k, String(v));
        }
      }
    }
    return url.toString();
  }

  async fetchRaw(
    method: 'GET' | 'POST' | 'PUT' | 'DELETE',
    endpoint: string,
    options: {
      params?: Record<string, string | number | undefined>;
      data?: unknown;
      multipart?: Parameters<APIRequestContext['fetch']>[1] extends infer O
        ? O extends { multipart?: infer M }
          ? M
          : never
        : never;
      headers?: Record<string, string>;
    } = {},
  ) {
    return this.request.fetch(this.buildUrl(endpoint, options.params), {
      method,
      headers: this.buildHeaders(options.headers),
      data: options.data,
      multipart: options.multipart,
      timeout: APP_TIMEOUT_MS,
    });
  }

  private async call<T>(
    method: 'GET' | 'POST' | 'PUT' | 'DELETE',
    endpoint: string,
    options: Parameters<ExtMemberAppApiClient['fetchRaw']>[2] = {},
  ): Promise<T> {
    const resp = await this.fetchRaw(method, endpoint, options);
    const status = resp.status();
    const raw = await resp.text();
    const envelope = JSON.parse(raw) as ResultEnvelope<T>;
    expect(status, `${method} ${endpoint} 预期 HTTP 200，实际 ${status}`).toBe(200);
    expect(envelope.code, `${method} ${endpoint} 预期 code=200，实际 ${envelope.code}: ${envelope.msg}`).toBe(
      200,
    );
    return envelope.data;
  }

  async callExpectBizError<T = unknown>(
    method: 'GET' | 'POST' | 'PUT' | 'DELETE',
    endpoint: string,
    expectedCodes: number[],
    options: Parameters<ExtMemberAppApiClient['fetchRaw']>[2] = {},
  ): Promise<ResultEnvelope<T>> {
    const resp = await this.fetchRaw(method, endpoint, options);
    const status = resp.status();
    const raw = await resp.text();
    let envelope: ResultEnvelope<T>;
    try {
      envelope = JSON.parse(raw) as ResultEnvelope<T>;
    } catch {
      throw new Error(`${method} ${endpoint} 返回非 JSON (HTTP ${status}): ${raw.slice(0, 200)}`);
    }
    expect([200, 400, 401, 403, 404, ...expectedCodes]).toContain(status);
    expect(
      expectedCodes,
      `${method} ${endpoint} 预期业务码 [${expectedCodes.join(', ')}]，实际 code=${envelope.code}, msg=${envelope.msg}`,
    ).toContain(envelope.code);
    return envelope;
  }

  async getBootConfig(appId?: string): Promise<MemberBootConfigDTO> {
    return this.call<MemberBootConfigDTO>('GET', '/app/auth/boot-config', {
      params: appId ? { appId } : undefined,
    });
  }

  async getBootConfigExpectError(
    expectedCodes: number[],
    appId?: string,
  ): Promise<ResultEnvelope<unknown>> {
    return this.callExpectBizError('GET', '/app/auth/boot-config', expectedCodes, {
      params: appId ? { appId } : undefined,
    });
  }

  async listPublicTenants(keyword?: string): Promise<PublicTenantSummaryDTO[]> {
    return this.call<PublicTenantSummaryDTO[]>('GET', '/app/auth/tenants', {
      params: keyword ? { keyword } : undefined,
    });
  }

  async loginByMock(
    input: { phone?: string; nickname?: string; openId?: string; appId?: string } = {},
  ): Promise<MemberLoginVO> {
    return this.call<MemberLoginVO>('POST', '/app/auth/mock/login', { data: input });
  }

  async sendSmsCode(input: { phone?: string; scene: MemberSmsScene }): Promise<MemberSmsSendVO> {
    return this.call<MemberSmsSendVO>('POST', '/app/auth/sms/send', { data: input });
  }

  async sendSmsCodeExpectError(
    input: { phone?: string; scene: MemberSmsScene },
    expectedCodes: number[],
  ): Promise<ResultEnvelope<unknown>> {
    return this.callExpectBizError('POST', '/app/auth/sms/send', expectedCodes, { data: input });
  }

  async loginBySms(input: {
    phone: string;
    code: string;
    deviceType?: string;
  }): Promise<MemberLoginVO> {
    return this.call<MemberLoginVO>('POST', '/app/auth/sms/login', { data: input });
  }

  async loginBySmsExpectError(
    input: { phone: string; code: string; deviceType?: string },
    expectedCodes: number[],
  ): Promise<ResultEnvelope<unknown>> {
    return this.callExpectBizError('POST', '/app/auth/sms/login', expectedCodes, { data: input });
  }

  async loginByWechatMp(input: {
    jsCode: string;
    phoneCode?: string;
    appId?: string;
  }): Promise<MemberLoginVO> {
    return this.call<MemberLoginVO>('POST', '/app/auth/wx-mp/login', { data: input });
  }

  async loginByWechatMpExpectError(
    input: { jsCode: string; phoneCode?: string; appId?: string },
    expectedCodes: number[],
  ): Promise<ResultEnvelope<unknown>> {
    return this.callExpectBizError('POST', '/app/auth/wx-mp/login', expectedCodes, { data: input });
  }

  async loginByWechatApp(input: {
    code: string;
    appId?: string;
    deviceType?: string;
  }): Promise<MemberLoginVO> {
    return this.call<MemberLoginVO>('POST', '/app/auth/wx-app/login', { data: input });
  }

  async loginByWechatAppExpectError(
    input: { code: string; appId?: string; deviceType?: string },
    expectedCodes: number[],
  ): Promise<ResultEnvelope<unknown>> {
    return this.callExpectBizError('POST', '/app/auth/wx-app/login', expectedCodes, {
      data: input,
    });
  }

  async loginByApple(input: {
    identityToken: string;
    authorizationCode?: string;
    rawNonce?: string;
    nonce?: string;
    nickname?: string;
    appId?: string;
    deviceType?: string;
  }): Promise<MemberLoginVO> {
    return this.call<MemberLoginVO>('POST', '/app/auth/apple/login', { data: input });
  }

  async loginByAppleExpectError(
    input: {
      identityToken: string;
      authorizationCode?: string;
      rawNonce?: string;
      nonce?: string;
      nickname?: string;
      appId?: string;
      deviceType?: string;
    },
    expectedCodes: number[],
  ): Promise<ResultEnvelope<unknown>> {
    return this.callExpectBizError('POST', '/app/auth/apple/login', expectedCodes, { data: input });
  }

  async checkAppVersion(params: {
    platform: MemberAppVersionPlatform | string;
    versionCode: number;
  }): Promise<MemberAppVersionCheckDTO> {
    return this.call<MemberAppVersionCheckDTO>('GET', '/app/auth/app-version/check', { params });
  }

  async checkAppVersionExpectError(
    params: { platform?: string; versionCode?: number },
    expectedCodes: number[],
  ): Promise<ResultEnvelope<unknown>> {
    return this.callExpectBizError('GET', '/app/auth/app-version/check', expectedCodes, { params });
  }

  async logout(): Promise<void> {
    await this.call<void>('POST', '/app/auth/logout');
  }

  async getProfile(): Promise<MemberProfileVO> {
    return this.call<MemberProfileVO>('GET', '/app/member/profile');
  }

  async getProfileExpectError(expectedCodes: number[]): Promise<ResultEnvelope<unknown>> {
    return this.callExpectBizError('GET', '/app/member/profile', expectedCodes);
  }

  async updateProfile(input: {
    nickname: string;
    gender?: number;
    avatarUrl?: string;
  }): Promise<MemberProfileVO> {
    return this.call<MemberProfileVO>('PUT', '/app/member/profile', { data: input });
  }

  async uploadAvatar(
    buffer: Buffer,
    filename = 'e2e-avatar.png',
    mimeType = 'image/png',
  ): Promise<MemberAvatarUploadVO> {
    return this.call<MemberAvatarUploadVO>('POST', '/app/member/avatar', {
      multipart: {
        file: { name: filename, mimeType, buffer },
      },
    });
  }

  async uploadAvatarExpectError(
    buffer: Buffer,
    expectedCodes: number[],
    filename = 'e2e-fake.png',
    mimeType = 'image/png',
  ): Promise<ResultEnvelope<unknown>> {
    return this.callExpectBizError('POST', '/app/member/avatar', expectedCodes, {
      multipart: {
        file: { name: filename, mimeType, buffer },
      },
    });
  }

  async bindSmsPhone(input: { phone: string; code: string }): Promise<MemberProfileVO> {
    return this.call<MemberProfileVO>('POST', '/app/member/bind-phone', { data: input });
  }

  async bindPhoneExpectError(
    input: { phone: string; code: string },
    expectedCodes: number[],
  ): Promise<ResultEnvelope<unknown>> {
    return this.callExpectBizError('POST', '/app/member/bind-phone', expectedCodes, { data: input });
  }

  async bindWxPhone(input: { phoneCode: string; appId?: string }): Promise<MemberProfileVO> {
    return this.call<MemberProfileVO>('POST', '/app/member/bind-wx-phone', { data: input });
  }

  async bindWxPhoneExpectError(
    input: { phoneCode: string; appId?: string },
    expectedCodes: number[],
  ): Promise<ResultEnvelope<unknown>> {
    return this.callExpectBizError('POST', '/app/member/bind-wx-phone', expectedCodes, {
      data: input,
    });
  }

  async listIdentities(): Promise<MemberBoundIdentityVO[]> {
    return this.call<MemberBoundIdentityVO[]>('GET', '/app/member/identities');
  }

  async listIdentitiesExpectError(expectedCodes: number[]): Promise<ResultEnvelope<unknown>> {
    return this.callExpectBizError('GET', '/app/member/identities', expectedCodes);
  }

  async bindWechatApp(input: { code: string; appId?: string }): Promise<MemberBoundIdentityVO[]> {
    return this.call<MemberBoundIdentityVO[]>('POST', '/app/member/bind-wx-app', { data: input });
  }

  async bindWechatAppExpectError(
    input: { code: string; appId?: string },
    expectedCodes: number[],
  ): Promise<ResultEnvelope<unknown>> {
    return this.callExpectBizError('POST', '/app/member/bind-wx-app', expectedCodes, {
      data: input,
    });
  }

  async bindApple(input: {
    identityToken: string;
    authorizationCode?: string;
    rawNonce?: string;
    nonce?: string;
    appId?: string;
  }): Promise<MemberBoundIdentityVO[]> {
    return this.call<MemberBoundIdentityVO[]>('POST', '/app/member/bind-apple', { data: input });
  }

  async bindAppleExpectError(
    input: {
      identityToken: string;
      authorizationCode?: string;
      rawNonce?: string;
      nonce?: string;
      appId?: string;
    },
    expectedCodes: number[],
  ): Promise<ResultEnvelope<unknown>> {
    return this.callExpectBizError('POST', '/app/member/bind-apple', expectedCodes, {
      data: input,
    });
  }

  async unbindIdentity(channelType: string): Promise<MemberBoundIdentityVO[]> {
    return this.call<MemberBoundIdentityVO[]>(
      'DELETE',
      `/app/member/identities/${encodeURIComponent(channelType)}`,
    );
  }

  async unbindIdentityExpectError(
    channelType: string,
    expectedCodes: number[],
  ): Promise<ResultEnvelope<unknown>> {
    return this.callExpectBizError(
      'DELETE',
      `/app/member/identities/${encodeURIComponent(channelType)}`,
      expectedCodes,
    );
  }

  async deleteAccount(input: { confirmed: boolean; smsCode?: string }): Promise<void> {
    await this.call<void>('POST', '/app/member/account/delete', { data: input });
  }

  async deleteAccountExpectError(
    input: { confirmed: boolean; smsCode?: string },
    expectedCodes: number[],
  ): Promise<ResultEnvelope<unknown>> {
    return this.callExpectBizError('POST', '/app/member/account/delete', expectedCodes, {
      data: input,
    });
  }
}
