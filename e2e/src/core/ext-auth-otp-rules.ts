import type { AdminProfileResponse, ResultEnvelope } from '../clients/api-client';
import type { ExtCheckableMenuNode } from './extension-off-rules';

/**
 * `ext-auth-otp` 双通道验证码登录扩展全栈验收纯领域规则、Redis 键构造与响应/审计断言库。
 *
 * @author Ateng
 * @since 2026-12-07
 */

export type OtpChannel = 'sms' | 'email';

export const OTP_REDIS_PREFIX = 'solid:ext:auth-otp:';
export const CAPTCHA_REDIS_PREFIX = 'captcha:';
export const OTP_SMS_SUCCESS_MSG = '短信验证码登录成功';
export const OTP_EMAIL_SUCCESS_MSG = '邮箱验证码登录成功';

export const EXT_AUTH_OTP_CODES = {
  UNSUPPORTED_GRANT_TYPE: 100001,
  CAPTCHA_INVALID: 101001,
  ACCOUNT_DISABLED: 101003,
  LOGIN_LOCKED: 101004,
  OTP_CHANNEL_DISABLED: 112001,
  OTP_TARGET_INVALID: 112002,
  OTP_CODE_INVALID: 112003,
  OTP_CODE_FROZEN: 112004,
  OTP_SEND_COOLDOWN: 112005,
  OTP_RATE_LIMIT_EXCEEDED: 112006,
  OTP_DELIVERY_FAILED: 112007,
  OTP_ACCOUNT_NOT_FOUND: 112008,
  OTP_STORE_UNAVAILABLE: 112009,
} as const;

export interface OtpLoginMetadata {
  smsEnabled: boolean;
  emailEnabled: boolean;
  resendCooldownSeconds: number;
  codeLength: number;
}

export interface SendOtpResponse {
  maskedTarget: string;
  expireSeconds: number;
  resendCooldownSeconds: number;
}

export interface OtpCooldownDetailData {
  retryAfterSeconds: number;
}

export interface OtpCodeHashRecord {
  code: string;
  remainingAttempts: number;
  frozen: boolean;
}

export interface OtpProbeResult {
  status: number;
  code?: number | string;
  msg?: string;
}

export interface OtpLoginAuditRow extends Record<string, unknown> {
  username: string | null;
  status: number | string;
  msg: string | null;
  tenant_id?: string | number | null;
}

export interface LoginConfigExtAuthOtpOptions {
  expectedTenantEnabled?: boolean;
  expectedCaptchaEnabled?: boolean;
  expectSms?: boolean;
  expectEmail?: boolean;
  expectedCooldownSeconds?: number;
  expectedCodeLength?: number;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * 按通道规范归一化目标账号（短信保留去空白数字串，邮箱统一转为小写）。
 *
 * @param channel   验证码通道（`sms` 或 `email`）
 * @param rawTarget 原始输入手机号或邮箱
 * @return 归一化后的目标字符串
 */
export function normalizeOtpTarget(channel: OtpChannel, rawTarget: string): string {
  const trimmed = rawTarget.trim();
  return channel === 'email' ? trimmed.toLowerCase() : trimmed;
}

/**
 * 构造 `ext-auth-otp` 在 Redis 中的验证码 Hash 物理键（不受全局 `key-prefix` 影响）。
 *
 * @param tenantId 目标租户 ID（如 `'0'`）
 * @param channel  验证码通道
 * @param target   原始或归一化目标账号
 * @return Redis 物理键名 `solid:ext:auth-otp:code:<tenantId>:<channel>:<target>`
 */
export function buildOtpCodeRedisKey(
  tenantId: string,
  channel: OtpChannel,
  target: string,
): string {
  return `${OTP_REDIS_PREFIX}code:${tenantId.trim()}:${channel}:${normalizeOtpTarget(channel, target)}`;
}

/**
 * 构造 `ext-auth-otp` 在 Redis 中的重发冷却物理键（不受全局 `key-prefix` 影响）。
 *
 * @param tenantId 目标租户 ID
 * @param channel  验证码通道
 * @param target   原始或归一化目标账号
 * @return Redis 物理键名 `solid:ext:auth-otp:cooldown:<tenantId>:<channel>:<target>`
 */
export function buildOtpCooldownRedisKey(
  tenantId: string,
  channel: OtpChannel,
  target: string,
): string {
  return `${OTP_REDIS_PREFIX}cooldown:${tenantId.trim()}:${channel}:${normalizeOtpTarget(channel, target)}`;
}

/**
 * 构造 OTP 通道在防爆破锁服务中的通道隔离主体账号键（`otp:<channel>:<normalizedTarget>`）。
 *
 * @param channel 验证码通道
 * @param target  原始或归一化目标账号
 * @return 通道防爆破主体键
 */
export function buildOtpLockAccountKey(channel: OtpChannel, target: string): string {
  return `otp:${channel}:${normalizeOtpTarget(channel, target)}`;
}

/**
 * 按长度前缀定界规则构造 Sa-Token 登录防爆破锁定键（`satoken:admin:disable:login:scoped:...`）。
 *
 * @param tenantId  目标租户 ID
 * @param loginType 登录体系标识（默认 `'admin'`）
 * @param account   登录主体键（账密传用户名，OTP 传 {@link buildOtpLockAccountKey} 返回值）
 * @return Sa-Token 物理锁定 Redis 键名
 */
export function buildScopedLoginLockRedisKey(
  tenantId: string,
  loginType: string,
  account: string,
): string {
  const cleanTenant = tenantId.trim();
  const cleanLoginType = loginType.trim();
  const scopedKey = `scoped:${cleanTenant.length}:${cleanTenant}|${cleanLoginType.length}:${cleanLoginType}|${account.length}:${account}`;
  return `satoken:admin:disable:login:${scopedKey}`;
}

/**
 * 构造图形验证码存储键（`captcha:<captchaKey>`）。
 *
 * @param captchaKey 图形验证码流水键
 * @return Redis 物理键名
 */
export function buildCaptchaRedisKey(captchaKey: string): string {
  return `${CAPTCHA_REDIS_PREFIX}${captchaKey.trim()}`;
}

/**
 * 对手机号或电子邮箱执行与后端 `OtpTargetNormalizer#maskTarget` 1:1 对齐的脱敏掩码。
 *
 * @param channel   验证码通道
 * @param rawTarget 原始目标文本
 * @return 脱敏掩码字符串
 */
export function maskOtpTarget(channel: OtpChannel, rawTarget: string): string {
  const trimmed = rawTarget.trim();
  if (!trimmed) {
    return 'unknown';
  }
  if (channel === 'sms') {
    if (trimmed.length >= 7) {
      return `${trimmed.slice(0, 3)}****${trimmed.slice(-4)}`;
    }
    return '****';
  }
  const atIndex = trimmed.indexOf('@');
  if (atIndex >= 1) {
    return `${trimmed[0]}***${trimmed.slice(atIndex)}`;
  }
  return '***';
}

/**
 * 构造 OTP 登录失败审计记录期望写入 `sys_login_log.username` 的脱敏格式（`otp:<channel>:<maskedTarget>`）。
 *
 * @param channel   验证码通道
 * @param rawTarget 原始提交目标文本
 * @return 期望失败审计用户名
 */
export function buildOtpFailedAuditUsername(channel: OtpChannel, rawTarget: string): string {
  return `otp:${channel}:${maskOtpTarget(channel, rawTarget)}`;
}

/**
 * 解析 Redis 图形验证码存储值（兼容 `Redisson` `JsonJacksonCodec` 带双引号 JSON 串与裸字符串）。
 *
 * @param raw Redis `GET` 原始返回值
 * @return 去空白后的明文图形验证码字符串
 * @throws {Error} 值为空、缺失或非合法字符串时抛出
 */
export function parseCaptchaStoreValue(raw: string | null): string {
  if (raw === null) {
    throw new Error('Redis 中未读取到图形验证码（值为 null）');
  }
  let text = raw.trim();
  if (!text) {
    throw new Error('Redis 图形验证码内容为空');
  }
  if (text.startsWith('"') && text.endsWith('"')) {
    try {
      const parsed: unknown = JSON.parse(text);
      if (typeof parsed !== 'string') {
        throw new Error(`Redis 图形验证码 JSON 类型非法: ${typeof parsed}`);
      }
      text = parsed.trim();
    } catch (err) {
      throw new Error(
        `解析 Redis 图形验证码 JSON 值失败: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }
  if (!text) {
    throw new Error('Redis 图形验证码解包后为空字符串');
  }
  return text;
}

/**
 * 解析并校验 Redis 中的 OTP 验证码 Hash 记录。
 *
 * @param raw          `HGETALL` 返回的对象
 * @param contextLabel 报错上下文标签
 * @return 结构化 {@link OtpCodeHashRecord}
 * @throws {Error} 任一字段缺失或格式违约时抛出
 */
export function parseOtpCodeHash(
  raw: Record<string, string>,
  contextLabel: string,
): OtpCodeHashRecord {
  const code = (raw.code ?? '').trim();
  if (!/^\d{4,8}$/.test(code)) {
    throw new Error(`${contextLabel} Redis Hash 字段 code 非法: "${String(raw.code)}"`);
  }
  const rawAttempts = raw.remainingAttempts ?? '';
  if (!/^\d+$/.test(rawAttempts)) {
    throw new Error(
      `${contextLabel} Redis Hash 字段 remainingAttempts 非法: "${String(raw.remainingAttempts)}"`,
    );
  }
  const remainingAttempts = Number.parseInt(rawAttempts, 10);
  if (raw.frozen !== '0' && raw.frozen !== '1') {
    throw new Error(`${contextLabel} Redis Hash 字段 frozen 非法: "${String(raw.frozen)}"`);
  }
  return {
    code,
    remainingAttempts,
    frozen: raw.frozen === '1',
  };
}

/**
 * 校验 `GET /admin/auth/login-config` 在 `ext-auth-otp` 开启态下暴露的授权模式与元数据契约。
 *
 * @param config  `login-config` 响应载荷
 * @param options 预期开关、通道、冷却秒数及验证码长度
 */
export function assertLoginConfigExtAuthOtpOn(
  config: unknown,
  options: LoginConfigExtAuthOtpOptions = {},
): void {
  if (!isPlainRecord(config)) {
    throw new Error('GET /admin/auth/login-config 返回载荷必须为非空对象');
  }
  if (
    options.expectedTenantEnabled !== undefined &&
    config.tenantEnabled !== options.expectedTenantEnabled
  ) {
    throw new Error(
      `login-config tenantEnabled (${String(config.tenantEnabled)}) 与预期 (${String(options.expectedTenantEnabled)}) 不一致`,
    );
  }
  if (
    options.expectedCaptchaEnabled !== undefined &&
    config.captchaEnabled !== options.expectedCaptchaEnabled
  ) {
    throw new Error(
      `login-config captchaEnabled (${String(config.captchaEnabled)}) 与预期 (${String(options.expectedCaptchaEnabled)}) 不一致`,
    );
  }
  if (!Array.isArray(config.enabledGrantTypes) || !config.enabledGrantTypes.includes('password')) {
    throw new Error(
      `login-config enabledGrantTypes 必须包含 "password"，实际: ${JSON.stringify(config.enabledGrantTypes)}`,
    );
  }
  const grantTypes = config.enabledGrantTypes as unknown[];
  if (options.expectSms !== undefined && grantTypes.includes('sms') !== options.expectSms) {
    throw new Error(
      `login-config enabledGrantTypes 期望 sms=${String(options.expectSms)}，实际: ${JSON.stringify(grantTypes)}`,
    );
  }
  if (options.expectEmail !== undefined && grantTypes.includes('email') !== options.expectEmail) {
    throw new Error(
      `login-config enabledGrantTypes 期望 email=${String(options.expectEmail)}，实际: ${JSON.stringify(grantTypes)}`,
    );
  }

  if (!Array.isArray(config.loginExtensions)) {
    throw new Error('login-config 缺少数组字段 loginExtensions');
  }
  const otpExt = config.loginExtensions.find(
    (item): item is { id: string; metadata?: Record<string, unknown> } =>
      isPlainRecord(item) && item.id === 'auth-otp',
  );
  if (!otpExt) {
    throw new Error(
      `login-config loginExtensions 缺少 "auth-otp" 条目，实际: ${JSON.stringify(config.loginExtensions)}`,
    );
  }
  if (!isPlainRecord(otpExt.metadata)) {
    throw new Error('login-config auth-otp 条目缺少 metadata 对象');
  }
  const meta = otpExt.metadata;
  if (typeof meta.smsEnabled !== 'boolean' || typeof meta.emailEnabled !== 'boolean') {
    throw new Error(`auth-otp metadata 通道开关类型非法: ${JSON.stringify(meta)}`);
  }
  if (options.expectSms !== undefined && meta.smsEnabled !== options.expectSms) {
    throw new Error(`auth-otp metadata.smsEnabled 期望 ${String(options.expectSms)}，实际 ${String(meta.smsEnabled)}`);
  }
  if (options.expectEmail !== undefined && meta.emailEnabled !== options.expectEmail) {
    throw new Error(
      `auth-otp metadata.emailEnabled 期望 ${String(options.expectEmail)}，实际 ${String(meta.emailEnabled)}`,
    );
  }
  if (
    typeof meta.resendCooldownSeconds !== 'number' ||
    !Number.isFinite(meta.resendCooldownSeconds) ||
    meta.resendCooldownSeconds <= 0
  ) {
    throw new Error(`auth-otp metadata.resendCooldownSeconds 非法: ${String(meta.resendCooldownSeconds)}`);
  }
  if (
    options.expectedCooldownSeconds !== undefined &&
    meta.resendCooldownSeconds !== options.expectedCooldownSeconds
  ) {
    throw new Error(
      `auth-otp metadata.resendCooldownSeconds 期望 ${options.expectedCooldownSeconds}，实际 ${meta.resendCooldownSeconds}`,
    );
  }
  if (typeof meta.codeLength !== 'number' || meta.codeLength < 4 || meta.codeLength > 8) {
    throw new Error(`auth-otp metadata.codeLength 非法: ${String(meta.codeLength)}`);
  }
  if (options.expectedCodeLength !== undefined && meta.codeLength !== options.expectedCodeLength) {
    throw new Error(
      `auth-otp metadata.codeLength 期望 ${options.expectedCodeLength}，实际 ${meta.codeLength}`,
    );
  }
}

/**
 * 断言 `GET /admin/auth/info` 返回的 `enabledExtensions` 包含 `'auth-otp'`。
 *
 * @param profile      用户身份摘要对象
 * @param contextLabel 报错上下文标识
 */
export function assertAdminProfileExtAuthOtpOn(
  profile: Pick<AdminProfileResponse, 'enabledExtensions'>,
  contextLabel: string,
): void {
  const extensions = Array.isArray(profile.enabledExtensions)
    ? profile.enabledExtensions.map((item) => item.trim().toLowerCase())
    : [];
  if (!extensions.includes('auth-otp')) {
    throw new Error(
      `${contextLabel} 期望 enabledExtensions 包含 "auth-otp"，实际为: ${JSON.stringify(extensions)}`,
    );
  }
}

function collectExtAuthOtpNodes(
  nodes: readonly ExtCheckableMenuNode[],
  matched: ExtCheckableMenuNode[] = [],
): ExtCheckableMenuNode[] {
  for (const node of nodes) {
    const pathVal = typeof node.path === 'string' ? node.path.trim().toLowerCase() : '';
    const compVal = typeof node.component === 'string' ? node.component.trim().toLowerCase() : '';
    const permsVal = typeof node.perms === 'string' ? node.perms.trim().toLowerCase() : '';
    if (
      pathVal === '/ext/auth-otp' ||
      pathVal === 'ext/auth-otp' ||
      pathVal.startsWith('/ext/auth-otp/') ||
      compVal.startsWith('ext/auth-otp/') ||
      permsVal.startsWith('ext:auth-otp:')
    ) {
      matched.push(node);
    }
    if (Array.isArray(node.children) && node.children.length > 0) {
      collectExtAuthOtpNodes(node.children, matched);
    }
  }
  return matched;
}

/**
 * 断言 `ext-auth-otp` 作为无后台菜单的纯登录扩展，绝不污染动态路由与菜单树。
 *
 * @param nodes        路由/菜单树根节点列表
 * @param contextLabel 报错上下文标识
 */
export function assertMenuTreeExcludesExtAuthOtp(
  nodes: readonly ExtCheckableMenuNode[],
  contextLabel: string,
): void {
  const matched = collectExtAuthOtpNodes(nodes);
  if (matched.length > 0) {
    throw new Error(
      `${contextLabel} 意外暴露了 ext-auth-otp 菜单或权限节点: ${JSON.stringify(matched.map((item) => item.path ?? item.perms ?? item.title))}`,
    );
  }
}

/**
 * 断言 `ext=off` 纯内核态直调 `/admin/ext/auth-otp/send` 被拒绝（匿名允许 `401`/`404`，已登录严格要求 `404`）。
 *
 * @param probe        原始 HTTP / 信封探测结果
 * @param mode         调用身份模式（`anonymous` | `authenticated`）
 * @param contextLabel 报错上下文标识
 */
export function assertOtpSendRejectedExtOff(
  probe: OtpProbeResult,
  mode: 'anonymous' | 'authenticated',
  contextLabel: string,
): void {
  const numericCode = probe.code !== undefined ? Number(probe.code) : undefined;
  const rejected =
    mode === 'authenticated'
      ? probe.status === 404 || numericCode === 404
      : probe.status === 401 || probe.status === 404 || numericCode === 401 || numericCode === 404;
  if (!rejected) {
    const expectedDesc = mode === 'authenticated' ? '404' : '401/404';
    throw new Error(
      `${contextLabel} 在 ext=off 模式下期望返回 ${expectedDesc}，实际 HTTP=${probe.status}, code=${String(probe.code)}`,
    );
  }
}

/**
 * 断言关闭或不支持的授权模式登录请求被 `100001` 拦截。
 *
 * @param probe        原始 HTTP / 信封探测结果
 * @param grantType    请求的授权模式名称
 * @param contextLabel 报错上下文标识
 */
export function assertUnsupportedGrantTypeRejected(
  probe: OtpProbeResult,
  grantType: string,
  contextLabel: string,
): void {
  const numericCode = probe.code !== undefined ? Number(probe.code) : undefined;
  if (numericCode !== EXT_AUTH_OTP_CODES.UNSUPPORTED_GRANT_TYPE) {
    throw new Error(
      `${contextLabel} 提交未启用授权模式 "${grantType}" 期望返回 100001，实际 HTTP=${probe.status}, code=${String(probe.code)}, msg=${String(probe.msg)}`,
    );
  }
}

/**
 * 断言发码冷却拦截响应命中 `112005` 且结构化 `data.retryAfterSeconds` 处于 `(0, maxExpectedSeconds]` 区间。
 *
 * @param envelope           错误响应信封
 * @param maxExpectedSeconds 允许的最大剩余冷却秒数（如 `60`）
 * @param contextLabel       报错上下文标识
 */
export function assertOtpCooldownEnvelope(
  envelope: Pick<ResultEnvelope<OtpCooldownDetailData | null | undefined>, 'code' | 'msg' | 'data'>,
  maxExpectedSeconds: number,
  contextLabel: string,
): number {
  if (envelope.code !== EXT_AUTH_OTP_CODES.OTP_SEND_COOLDOWN) {
    throw new Error(
      `${contextLabel} 期望返回冷却码 112005，实际 code=${String(envelope.code)}, msg=${String(envelope.msg)}`,
    );
  }
  const retryAfter = envelope.data?.retryAfterSeconds;
  if (
    typeof retryAfter !== 'number' ||
    !Number.isInteger(retryAfter) ||
    retryAfter < 1 ||
    retryAfter > maxExpectedSeconds
  ) {
    throw new Error(
      `${contextLabel} 112005 响应缺少合法 data.retryAfterSeconds (1~${maxExpectedSeconds})，实际=${JSON.stringify(envelope.data)}`,
    );
  }
  return retryAfter;
}

/**
 * 断言发码接口响应文本绝不泄露明文验证码，且 `maskedTarget` 与预期一致。
 *
 * @param rawBodyText          原始响应正文
 * @param actualCode           Redis 中提取的真实验证码（用于反向验证未回传）
 * @param expectedMaskedTarget 预期脱敏目标字符串
 * @param contextLabel         报错上下文标识
 */
export function assertSendOtpResponseNoPlaintextLeak(
  rawBodyText: string,
  actualCode: string | null | undefined,
  expectedMaskedTarget: string,
  contextLabel: string,
): void {
  if (actualCode && rawBodyText.includes(actualCode)) {
    throw new Error(`${contextLabel} 响应正文违规回传了明文验证码`);
  }
  const parsed = JSON.parse(rawBodyText) as ResultEnvelope<Partial<SendOtpResponse> | null>;
  if (parsed.data?.maskedTarget !== expectedMaskedTarget) {
    throw new Error(
      `${contextLabel} maskedTarget 不匹配: 期望 "${expectedMaskedTarget}"，实际 "${String(parsed.data?.maskedTarget)}"`,
    );
  }
}

/**
 * 断言 OTP 登录成功在 `sys_login_log` 写入真实后台用户名与通道专属成功消息。
 *
 * @param row              数据库审计行
 * @param expectedUsername 期望真实后台 `sys_user.username`
 * @param channel          验证码通道
 * @param contextLabel     报错上下文标识
 */
export function assertOtpLoginSuccessAuditRow(
  row: OtpLoginAuditRow,
  expectedUsername: string,
  channel: OtpChannel,
  contextLabel: string,
): void {
  const expectedMsg = channel === 'sms' ? OTP_SMS_SUCCESS_MSG : OTP_EMAIL_SUCCESS_MSG;
  if ((row.username ?? '').trim() !== expectedUsername) {
    throw new Error(
      `${contextLabel} 成功审计应落真实用户名 "${expectedUsername}"，实际 "${String(row.username)}"`,
    );
  }
  if (Number(row.status) !== 0) {
    throw new Error(`${contextLabel} 成功审计 status 应为 0，实际 ${String(row.status)}`);
  }
  if ((row.msg ?? '').trim() !== expectedMsg) {
    throw new Error(
      `${contextLabel} 成功审计 msg 应为 "${expectedMsg}"，实际 "${String(row.msg)}"`,
    );
  }
}

/**
 * 断言 OTP 登录失败在 `sys_login_log` 写入脱敏审计主体与非空错误消息。
 *
 * @param row          数据库审计行
 * @param channel      验证码通道
 * @param rawTarget    原始提交的手机号或邮箱
 * @param contextLabel 报错上下文标识
 */
export function assertOtpLoginFailureAuditRow(
  row: OtpLoginAuditRow,
  channel: OtpChannel,
  rawTarget: string,
  contextLabel: string,
): void {
  const expectedUsername = buildOtpFailedAuditUsername(channel, rawTarget);
  if ((row.username ?? '').trim() !== expectedUsername) {
    throw new Error(
      `${contextLabel} 失败审计 username 应为 "${expectedUsername}"，实际 "${String(row.username)}"`,
    );
  }
  if (Number(row.status) !== 1) {
    throw new Error(`${contextLabel} 失败审计 status 应为 1，实际 ${String(row.status)}`);
  }
  if (!row.msg || !row.msg.trim()) {
    throw new Error(`${contextLabel} 失败审计 msg 不得为空`);
  }
}
