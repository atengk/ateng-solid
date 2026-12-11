import type {
  MfaAdminPolicyPayload,
  MfaAdminRecordPayload,
  MfaBindInitPayload,
  MfaRecoveryCodesPayload,
  MfaSetupInitPayload,
  PersonalMfaStatusPayload,
} from '../core/ext-auth-mfa-rules';
import type { RedisProbe } from '../probes/redis-probe';
import type {
  AdminLoginResponse,
  PageResult,
  ResultEnvelope,
  SolidApiClient,
} from './api-client';

/**
 * `ext-auth-mfa` 黑盒接口直调客户端（覆盖 `/setup/init`、`/personal/*`、`/admin/*` 与 `grantType="mfa"` 登录链路）。
 *
 * @author Ateng
 * @since 2026-12-11
 */

export interface MfaRawEnvelopeResult<T> {
  status: number;
  rawBody: string;
  envelope: ResultEnvelope<T>;
}

export class ExtAuthMfaApiClient {
  private readonly api: SolidApiClient;

  /**
   * 基于核心 {@link SolidApiClient} 构造多因素认证扩展辅助客户端。
   *
   * @param api 管理端 {@link SolidApiClient}
   */
  constructor(api: SolidApiClient) {
    this.api = api;
  }

  private async fetchEnvelopeRaw<T>(
    method: 'GET' | 'POST',
    endpoint: string,
    options: { data?: unknown; params?: Record<string, string | number | boolean | undefined> } = {},
  ): Promise<MfaRawEnvelopeResult<T>> {
    const resp = await this.api.fetchRaw(method, endpoint, options);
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
   * 携带强制首绑 `SETUP` 挑战令牌幂等初始化扫码密钥与 `otpauth://` URI。
   *
   * @param challengeToken 阶段一挑战令牌
   * @return 扫码初始化载荷
   */
  async initSetup(challengeToken: string): Promise<MfaSetupInitPayload> {
    return this.api.call<MfaSetupInitPayload>('POST', '/admin/ext/auth-mfa/setup/init', {
      data: { challengeToken },
    });
  }

  /**
   * 发起 `POST /admin/ext/auth-mfa/setup/init` 原始调用（用于幂等对照与负向拦截）。
   *
   * @param challengeToken 挑战令牌
   * @return 原始 HTTP 状态与信封
   */
  async initSetupRaw(
    challengeToken: string,
  ): Promise<MfaRawEnvelopeResult<MfaSetupInitPayload | null>> {
    return this.fetchEnvelopeRaw<MfaSetupInitPayload | null>(
      'POST',
      '/admin/ext/auth-mfa/setup/init',
      { data: { challengeToken } },
    );
  }

  /**
   * 查询个人中心当前账号真实归属租户下的 MFA 状态摘要。
   *
   * @return 个人 MFA 状态摘要
   */
  async getPersonalStatus(): Promise<PersonalMfaStatusPayload> {
    return this.api.call<PersonalMfaStatusPayload>('GET', '/admin/ext/auth-mfa/personal/status');
  }

  /**
   * 发起 `GET /admin/ext/auth-mfa/personal/status` 原始调用。
   *
   * @return 原始 HTTP 状态与信封
   */
  async getPersonalStatusRaw(): Promise<MfaRawEnvelopeResult<PersonalMfaStatusPayload | null>> {
    return this.fetchEnvelopeRaw<PersonalMfaStatusPayload | null>(
      'GET',
      '/admin/ext/auth-mfa/personal/status',
    );
  }

  /**
   * 个人中心发起 MFA 绑定初始化。
   *
   * @return 绑定会话令牌与密钥载荷
   */
  async initPersonalBind(): Promise<MfaBindInitPayload> {
    return this.api.call<MfaBindInitPayload>('POST', '/admin/ext/auth-mfa/personal/bind/init');
  }

  /**
   * 发起 `POST /admin/ext/auth-mfa/personal/bind/init` 原始调用。
   *
   * @return 原始 HTTP 状态与信封
   */
  async initPersonalBindRaw(): Promise<MfaRawEnvelopeResult<MfaBindInitPayload | null>> {
    return this.fetchEnvelopeRaw<MfaBindInitPayload | null>(
      'POST',
      '/admin/ext/auth-mfa/personal/bind/init',
    );
  }

  /**
   * 个人中心确认激活 TOTP 绑定并领取 8 组一次性恢复码。
   *
   * @param bindToken 绑定会话令牌
   * @param totpCode  实时 6 位 TOTP 验证码
   * @return 一次性恢复码响应载荷
   */
  async confirmPersonalBind(bindToken: string, totpCode: string): Promise<MfaRecoveryCodesPayload> {
    return this.api.call<MfaRecoveryCodesPayload>('POST', '/admin/ext/auth-mfa/personal/bind/confirm', {
      data: { bindToken, totpCode },
    });
  }

  /**
   * 发起 `POST /admin/ext/auth-mfa/personal/bind/confirm` 原始调用。
   *
   * @param bindToken 绑定会话令牌
   * @param totpCode  动态验证码
   * @return 原始 HTTP 状态与信封
   */
  async confirmPersonalBindRaw(
    bindToken: string,
    totpCode: string,
  ): Promise<MfaRawEnvelopeResult<MfaRecoveryCodesPayload | null>> {
    return this.fetchEnvelopeRaw<MfaRecoveryCodesPayload | null>(
      'POST',
      '/admin/ext/auth-mfa/personal/bind/confirm',
      { data: { bindToken, totpCode } },
    );
  }

  /**
   * 发起 `POST /admin/ext/auth-mfa/personal/unbind` 原始调用（验证强制策略 `115009` 或密码/TOTP 二选一解绑）。
   *
   * @param verifyMode 核验方式（`totp` | `password`）
   * @param verifyCode 动态口令或登录密码
   * @return 原始 HTTP 状态与信封
   */
  async unbindPersonalMfaRaw(
    verifyMode: 'totp' | 'password',
    verifyCode: string,
  ): Promise<MfaRawEnvelopeResult<unknown>> {
    return this.fetchEnvelopeRaw<unknown>('POST', '/admin/ext/auth-mfa/personal/unbind', {
      data: { verifyMode, verifyCode },
    });
  }

  /**
   * 经二次核验重新生成一批 8 组一次性恢复码。
   *
   * @param verifyMode 核验方式（`totp` | `password`）
   * @param verifyCode 动态口令或登录密码
   * @return 新恢复码载荷
   */
  async regenerateRecoveryCodes(
    verifyMode: 'totp' | 'password',
    verifyCode: string,
  ): Promise<MfaRecoveryCodesPayload> {
    return this.api.call<MfaRecoveryCodesPayload>(
      'POST',
      '/admin/ext/auth-mfa/personal/recovery-codes/regenerate',
      { data: { verifyMode, verifyCode } },
    );
  }

  /**
   * 发起 `POST /admin/ext/auth-mfa/personal/recovery-codes/regenerate` 原始调用。
   *
   * @param verifyMode 核验方式
   * @param verifyCode 动态口令或登录密码
   * @return 原始 HTTP 状态与信封
   */
  async regenerateRecoveryCodesRaw(
    verifyMode: 'totp' | 'password',
    verifyCode: string,
  ): Promise<MfaRawEnvelopeResult<MfaRecoveryCodesPayload | null>> {
    return this.fetchEnvelopeRaw<MfaRecoveryCodesPayload | null>(
      'POST',
      '/admin/ext/auth-mfa/personal/recovery-codes/regenerate',
      { data: { verifyMode, verifyCode } },
    );
  }

  /**
   * 查询管理台全局 MFA 安全策略摘要。
   *
   * @return 策略摘要
   */
  async getAdminPolicy(): Promise<MfaAdminPolicyPayload> {
    return this.api.call<MfaAdminPolicyPayload>('GET', '/admin/ext/auth-mfa/admin/policy');
  }

  /**
   * 发起 `GET /admin/ext/auth-mfa/admin/policy` 原始调用。
   *
   * @return 原始 HTTP 状态与信封
   */
  async getAdminPolicyRaw(): Promise<MfaRawEnvelopeResult<MfaAdminPolicyPayload | null>> {
    return this.fetchEnvelopeRaw<MfaAdminPolicyPayload | null>(
      'GET',
      '/admin/ext/auth-mfa/admin/policy',
    );
  }

  /**
   * 分页查询当前工作租户下已启用 MFA 的用户台账。
   *
   * @param params 分页与关键字过滤参数
   * @return 标准分页台账结果
   */
  async pageAdminRecords(params: {
    current?: number;
    size?: number;
    keyword?: string;
  } = {}): Promise<PageResult<MfaAdminRecordPayload>> {
    return this.api.call<PageResult<MfaAdminRecordPayload>>(
      'GET',
      '/admin/ext/auth-mfa/admin/page',
      { params },
    );
  }

  /**
   * 发起 `GET /admin/ext/auth-mfa/admin/page` 原始调用。
   *
   * @param params 查询参数
   * @return 原始 HTTP 状态与信封
   */
  async pageAdminRecordsRaw(params: {
    current?: number;
    size?: number;
    keyword?: string;
  } = {}): Promise<MfaRawEnvelopeResult<PageResult<MfaAdminRecordPayload> | null>> {
    return this.fetchEnvelopeRaw<PageResult<MfaAdminRecordPayload> | null>(
      'GET',
      '/admin/ext/auth-mfa/admin/page',
      { params },
    );
  }

  /**
   * 管理台重置目标用户 MFA（并返回状态与信封供自重置 `115011` / 越权 `115012` 等负向校验）。
   *
   * @param userId 目标用户主键
   * @return 原始 HTTP 状态与信封
   */
  async resetUserMfaRaw(userId: string): Promise<MfaRawEnvelopeResult<unknown>> {
    return this.fetchEnvelopeRaw<unknown>(
      'POST',
      `/admin/ext/auth-mfa/admin/${encodeURIComponent(userId)}/reset`,
    );
  }

  /**
   * 发起账密一阶段登录原始调用（支持附加 `socialBindTicket` 验证社交绑定叠加 MFA）。
   *
   * @param input 登录凭据与可选扩展参数
   * @return 原始 HTTP 状态与登录响应信封
   */
  async loginWithPasswordRaw(input: {
    username: string;
    password: string;
    tenantCode?: string;
    socialBindTicket?: string;
  }): Promise<MfaRawEnvelopeResult<AdminLoginResponse | null>> {
    const extras = input.socialBindTicket
      ? { socialBindTicket: input.socialBindTicket }
      : undefined;
    return this.fetchEnvelopeRaw<AdminLoginResponse | null>('POST', '/admin/auth/login', {
      data: {
        grantType: 'password',
        username: input.username,
        password: input.password,
        tenantCode: input.tenantCode,
        extras,
      },
    });
  }

  /**
   * 携带二阶段挑战令牌与 TOTP / 恢复码发起 `grantType = "mfa"` 认证登录。
   *
   * @param input 二阶段挑战提交参数
   * @return 原始 HTTP 状态与登录响应信封
   */
  async loginWithMfaChallengeRaw(input: {
    challengeToken: string;
    method: 'totp' | 'recovery_code';
    code: string;
    tenantCode?: string;
  }): Promise<MfaRawEnvelopeResult<AdminLoginResponse | null>> {
    return this.fetchEnvelopeRaw<AdminLoginResponse | null>('POST', '/admin/auth/login', {
      data: {
        grantType: 'mfa',
        tenantCode: input.tenantCode,
        extras: {
          challengeToken: input.challengeToken,
          method: input.method,
          code: input.code,
        },
      },
    });
  }

  /**
   * 清理 MFA、社交与认证通道临时限流桶键，避免双管理端连续执行误触 429。
   *
   * @param redis 只读及受限清理 {@link RedisProbe}
   */
  async cleanupRateLimitBuckets(redis: RedisProbe): Promise<void> {
    await redis.deleteRateLimitKeys('*rate_limit:ip:*:ext:auth-mfa:*', false);
    await redis.deleteRateLimitKeys('*rate_limit:ip:*:ext:auth-social:*', false);
    await redis.deleteRateLimitKeys('*rate_limit:ip:*:auth:*', false);
  }
}
