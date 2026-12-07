import { expect } from '@playwright/test';
import {
  buildCaptchaRedisKey,
  buildOtpCodeRedisKey,
  buildOtpCooldownRedisKey,
  buildOtpLockAccountKey,
  buildScopedLoginLockRedisKey,
  parseCaptchaStoreValue,
  parseOtpCodeHash,
  type OtpChannel,
  type OtpCodeHashRecord,
  type OtpCooldownDetailData,
  type SendOtpResponse,
} from '../core/ext-auth-otp-rules';
import type { RedisProbe } from '../probes/redis-probe';
import type {
  AdminLoginResponse,
  LoginLockDetailData,
  ResultEnvelope,
  SolidApiClient,
} from './api-client';

/**
 * `ext-auth-otp` 黑盒接口直调与 Redis 只读观测客户端：
 * 串联图形码读取、发码与登录接口调用、三维 OTP 哈希校验及通道防爆破锁状态观测。
 *
 * @author Ateng
 * @since 2026-12-07
 */

export interface OtpRawEnvelopeResult<T> {
  status: number;
  rawBody: string;
  envelope: ResultEnvelope<T>;
}

export class ExtAuthOtpApiClient {
  private readonly api: SolidApiClient;
  private readonly redis: RedisProbe;

  /**
   * 基于核心 HTTP 客户端与只读 Redis 探针构造 OTP 黑盒辅助客户端。
   *
   * @param api   管理端 {@link SolidApiClient}
   * @param redis 只读 {@link RedisProbe}
   */
  constructor(api: SolidApiClient, redis: RedisProbe) {
    this.api = api;
    this.redis = redis;
  }

  /**
   * 通过只读 Redis 探针轮询读取指定 `captchaKey` 对应的图形验证码明文。
   *
   * @param captchaKey 图形验证码流水键
   * @return 解析后的图形验证码明文
   */
  async readCaptchaCodeByKey(captchaKey: string): Promise<string> {
    const cleanKey = captchaKey.trim();
    if (!cleanKey) {
      throw new Error('captchaKey 不能为空，无法读取 Redis 图形验证码');
    }
    const redisKey = buildCaptchaRedisKey(cleanKey);
    let rawValue: string | null = null;
    await expect
      .poll(
        async () => {
          rawValue = await this.redis.get(redisKey, false);
          return rawValue;
        },
        {
          timeout: 3_000,
          intervals: [100, 200, 300],
          message: `等待 Redis 写入图形验证码键 ${redisKey}`,
        },
      )
      .not.toBeNull();
    return parseCaptchaStoreValue(rawValue);
  }

  /**
   * 申请全新图形验证码并从 Redis 探针实时解析出明文答案。
   *
   * @return 图形验证码流水键与对应明文答案
   */
  async solveFreshCaptcha(): Promise<{ captchaKey: string; captchaCode: string }> {
    const cap = await this.api.getAuthCaptcha();
    expect(cap.enabled, 'ext-auth-otp 黑盒验收要求开启图形验证码').toBe(true);
    expect(cap.captchaKey, 'GET /admin/auth/captcha 响应缺少 captchaKey').toBeTruthy();
    const captchaKey = cap.captchaKey!;
    const captchaCode = await this.readCaptchaCodeByKey(captchaKey);
    return { captchaKey, captchaCode };
  }

  /**
   * 在开启或关闭图形验证码态下以账密模式登录（自动读取图形验证码）。
   *
   * @param input 登录账号、密码及可选租户编码
   * @return 管理端登录会话载荷
   */
  async loginPasswordWithCaptcha(input: {
    username: string;
    password: string;
    tenantCode?: string;
  }): Promise<AdminLoginResponse> {
    const cap = await this.api.getAuthCaptcha();
    let captchaPayload: { captchaKey?: string; captchaCode?: string } = {};
    if (cap.enabled && cap.captchaKey) {
      const captchaCode = await this.readCaptchaCodeByKey(cap.captchaKey);
      captchaPayload = { captchaKey: cap.captchaKey, captchaCode };
    }
    return this.api.call<AdminLoginResponse>('POST', '/admin/auth/login', {
      data: {
        grantType: 'password',
        username: input.username,
        password: input.password,
        tenantCode: input.tenantCode,
        ...captchaPayload,
      },
    });
  }

  /**
   * 发起 `POST /admin/ext/auth-otp/send` 原始调用并返回状态码、原始正文与结构化信封。
   *
   * @param input 发码请求体
   * @return 响应结果封装
   */
  async sendOtpRaw<T = SendOtpResponse | OtpCooldownDetailData | LoginLockDetailData | null>(input: {
    channel: OtpChannel;
    target: string;
    tenantCode?: string;
    captchaKey?: string;
    captchaCode?: string;
  }): Promise<OtpRawEnvelopeResult<T>> {
    const resp = await this.api.fetchRaw('POST', '/admin/ext/auth-otp/send', {
      data: input,
    });
    const status = resp.status();
    const rawBody = await resp.text();
    let envelope: ResultEnvelope<T>;
    try {
      envelope = JSON.parse(rawBody) as ResultEnvelope<T>;
    } catch {
      throw new Error(`POST /admin/ext/auth-otp/send 返回非 JSON (HTTP ${status}): ${rawBody.slice(0, 200)}`);
    }
    return { status, rawBody, envelope };
  }

  /**
   * 自动消费一枚图形验证码后发起 `POST /admin/ext/auth-otp/send`。
   *
   * @param input 通道、目标与可选租户编码
   * @return 响应结果封装
   */
  async sendOtpSolvingCaptcha<
    T = SendOtpResponse | OtpCooldownDetailData | LoginLockDetailData | null,
  >(input: {
    channel: OtpChannel;
    target: string;
    tenantCode?: string;
  }): Promise<OtpRawEnvelopeResult<T>> {
    const { captchaKey, captchaCode } = await this.solveFreshCaptcha();
    return this.sendOtpRaw<T>({
      ...input,
      captchaKey,
      captchaCode,
    });
  }

  /**
   * 使用 OTP 授权模式（`sms` / `email`）发起 `/admin/auth/login` 原始调用（不携带图形验证码）。
   *
   * @param input 通道、目标、动态验证码及可选租户编码
   * @return 响应结果封装
   */
  async loginWithOtpRaw<T = AdminLoginResponse | LoginLockDetailData | null>(input: {
    channel: OtpChannel;
    target: string;
    code: string;
    tenantCode?: string;
  }): Promise<OtpRawEnvelopeResult<T>> {
    const resp = await this.api.fetchRaw('POST', '/admin/auth/login', {
      data: {
        grantType: input.channel,
        tenantCode: input.tenantCode,
        extras: {
          target: input.target,
          code: input.code,
        },
      },
    });
    const status = resp.status();
    const rawBody = await resp.text();
    let envelope: ResultEnvelope<T>;
    try {
      envelope = JSON.parse(rawBody) as ResultEnvelope<T>;
    } catch {
      throw new Error(`POST /admin/auth/login (OTP) 返回非 JSON (HTTP ${status}): ${rawBody.slice(0, 200)}`);
    }
    return { status, rawBody, envelope };
  }

  /**
   * 读取 Redis 中指定租户、通道与目标的 OTP Hash 结构（键不存在返回 `null`）。
   *
   * @param tenantId 目标租户 ID
   * @param channel  验证码通道
   * @param target   目标账号
   * @return 结构化 {@link OtpCodeHashRecord} 或 `null`
   */
  async readOtpCodeHash(
    tenantId: string,
    channel: OtpChannel,
    target: string,
  ): Promise<OtpCodeHashRecord | null> {
    const redisKey = buildOtpCodeRedisKey(tenantId, channel, target);
    const raw = await this.redis.hgetall(redisKey, false);
    if (Object.keys(raw).length === 0) {
      return null;
    }
    return parseOtpCodeHash(raw, `Redis ${redisKey}`);
  }

  /**
   * 检查 Redis 中是否仍存在指定 OTP 验证码键。
   *
   * @param tenantId 目标租户 ID
   * @param channel  验证码通道
   * @param target   目标账号
   * @return 存在返回 `true`
   */
  async hasOtpCodeKey(tenantId: string, channel: OtpChannel, target: string): Promise<boolean> {
    return this.redis.exists(buildOtpCodeRedisKey(tenantId, channel, target), false);
  }

  /**
   * 读取 Redis 中指定通道与目标的重发冷却键剩余 TTL（秒）。
   *
   * @param tenantId 目标租户 ID
   * @param channel  验证码通道
   * @param target   目标账号
   * @return 剩余 TTL 秒数（`-2` 表示不存在）
   */
  async readOtpCooldownTtl(
    tenantId: string,
    channel: OtpChannel,
    target: string,
  ): Promise<number> {
    return this.redis.ttl(buildOtpCooldownRedisKey(tenantId, channel, target), false);
  }

  /**
   * 等待 Redis 重发冷却键自然过期（严禁直接 DEL 业务键）。
   *
   * @param tenantId  目标租户 ID
   * @param channel   验证码通道
   * @param target    目标账号
   * @param timeoutMs 最大等待毫秒数（默认 `75_000`）
   */
  async waitForOtpCooldownExpired(
    tenantId: string,
    channel: OtpChannel,
    target: string,
    timeoutMs = 75_000,
  ): Promise<void> {
    await expect
      .poll(
        async () => {
          const ttl = await this.readOtpCooldownTtl(tenantId, channel, target);
          return ttl <= 0;
        },
        {
          timeout: timeoutMs,
          intervals: [500, 1_000],
          message: `等待 Redis 冷却键自然过期 (${tenantId}:${channel}:${target})`,
        },
      )
      .toBe(true);
  }

  /**
   * 检查指定 OTP 通道是否在 Sa-Token 登录防爆破空间处于锁定态。
   *
   * @param tenantId 目标租户 ID
   * @param channel  验证码通道
   * @param target   目标账号
   * @return 锁定返回 `true`
   */
  async isOtpChannelLockedInRedis(
    tenantId: string,
    channel: OtpChannel,
    target: string,
  ): Promise<boolean> {
    const key = buildScopedLoginLockRedisKey(
      tenantId,
      'admin',
      buildOtpLockAccountKey(channel, target),
    );
    return this.redis.exists(key, false);
  }

  /**
   * 检查指定后台用户账密通道是否在 Sa-Token 登录防爆破空间处于锁定态。
   *
   * @param tenantId 目标租户 ID
   * @param username 后台用户名
   * @return 锁定返回 `true`
   */
  async isPasswordChannelLockedInRedis(tenantId: string, username: string): Promise<boolean> {
    const key = buildScopedLoginLockRedisKey(tenantId, 'admin', username);
    return this.redis.exists(key, false);
  }

  /**
   * 仅清理 `@RateLimiter` 产生的 `rate_limit:` 命名空间桶键，避免连续压测/双端执行触发 `429`。
   */
  async cleanupRateLimitBuckets(): Promise<void> {
    await this.redis.deleteRateLimitKeys('*rate_limit:ip:*:auth:*', false);
    await this.redis.deleteRateLimitKeys('*rate_limit:ip:*:ext:auth-otp:*', false);
  }
}
