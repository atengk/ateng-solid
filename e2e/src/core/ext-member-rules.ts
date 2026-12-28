/**
 * `ext-member` C 端会员底座与 `ext-mall` 商城扩展核心契约常量与纯函数断言规则（零网络副作用）。
 *
 * @author Ateng
 * @since 2026-12-25
 */

export const EXT_MEMBER_EXTENSION_ID = 'member' as const;
export const EXT_MALL_EXTENSION_ID = 'mall' as const;

export const EXT_MEMBER_TABLES = [
  'ext_member_user',
  'ext_member_identity',
  'ext_member_client',
  'ext_member_app_version',
] as const;

export const EXT_MEMBER_MENU_IDS = [
  '66000',
  '66100',
  '66101',
  '66102',
  '66103',
  '66200',
  '66201',
  '66202',
  '66203',
  '66204',
  '66205',
  '66300',
  '66301',
  '66302',
  '66303',
  '66304',
] as const;

export const EXT_MEMBER_ADMIN_ROUTES = [
  '/ext/member/users',
  '/ext/member/clients',
  '/ext/member/versions',
] as const;

export const EXT_MALL_ADMIN_ROUTES = [
  '/ext/mall/banners',
  '/ext/mall/categories',
  '/ext/mall/products',
  '/ext/mall/orders',
  '/ext/mall/after-sales',
] as const;

export const EXT_MEMBER_EXACT_PHONE_PLACEHOLDER = '输入完整 11 位手机号精确查询';

/** `ExtMemberResultCode` 全量错误码（`127001 ~ 127034`）。 */
export const EXT_MEMBER_CODES = {
  MEMBER_NOT_FOUND: 127001,
  MEMBER_DISABLED: 127002,
  PHONE_ALREADY_BOUND: 127003,
  PHONE_INVALID: 127004,
  CLIENT_NOT_FOUND: 127005,
  CLIENT_DISABLED: 127006,
  CLIENT_APP_ID_DUPLICATE: 127007,
  CLIENT_TENANT_MISMATCH: 127008,
  CLIENT_PLATFORM_SHARED_FORBIDDEN: 127009,
  CLIENT_HAS_IDENTITIES: 127010,
  CLIENT_SECRET_REQUIRED: 127011,
  CLIENT_CONFIG_INVALID: 127012,
  WECHAT_LOGIN_FAILED: 127013,
  WECHAT_PHONE_FAILED: 127014,
  WECHAT_API_FAILED: 127015,
  WECHAT_QRCODE_FAILED: 127016,
  SMS_CHANNEL_DISABLED: 127017,
  SMS_CODE_INVALID: 127018,
  SMS_RATE_LIMITED: 127019,
  SMS_SEND_FAILED: 127020,
  MOCK_LOGIN_DISABLED: 127021,
  PUBLIC_TENANT_LIST_DISABLED: 127022,
  EXTENSION_NOT_GRANTED: 127023,
  IDENTITY_ALREADY_BOUND: 127024,
  CANNOT_UNBIND_LAST_CREDENTIAL: 127025,
  ACCOUNT_DELETE_BLOCKED: 127026,
  ACCOUNT_DELETE_REAUTH_REQUIRED: 127027,
  APP_VERSION_NOT_FOUND: 127028,
  VERSION_PUBLISHED_CANNOT_DELETE: 127029,
  APP_VERSION_DUPLICATE: 127030,
  APP_VERSION_INVALID: 127031,
  APPLE_LOGIN_FAILED: 127032,
  WECHAT_APP_LOGIN_FAILED: 127033,
  IDENTITY_NOT_FOUND: 127034,
} as const;

export const PNG_MAGIC_BYTES = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] as const;

export type MemberSmsScene = 'LOGIN' | 'BIND_PHONE' | 'DELETE_ACCOUNT';

/**
 * 拼装 C 端一次性短信验证码 Redis 物理键（不含应用全局键前缀）。
 *
 * @param scene    业务场景（`LOGIN`、`BIND_PHONE` 或 `DELETE_ACCOUNT`）
 * @param tenantId 归属租户 ID（字符串）
 * @param phone    11 位手机号
 * @return Redis 逻辑键 `member:sms:{scene}:{tenantId}:{phone}`
 */
export function buildMemberSmsCodeRedisKey(
  scene: MemberSmsScene,
  tenantId: string,
  phone: string,
): string {
  const cleanTenant = tenantId.trim();
  const cleanPhone = phone.trim();
  if (!/^\d+$/.test(cleanTenant)) {
    throw new Error(`非法租户 ID，无法构造短信缓存键: "${tenantId}"`);
  }
  if (!/^1[3-9]\d{9}$/.test(cleanPhone)) {
    throw new Error(`非法 11 位手机号，无法构造短信缓存键: "${phone}"`);
  }
  return `member:sms:${scene.toLowerCase()}:${cleanTenant}:${cleanPhone}`;
}

/**
 * 解析 Redis 短信缓存值 `{code}:{remaining}`，提取 6 位数字验证码与剩余可试次数。
 *
 * @param rawValue Redis `GET` 原始字符串
 * @return 解析后的验证码与剩余次数
 * @throws {Error} 缓存为空或格式不符合 `{code}:{remaining}` 时抛出
 */
export function parseMemberSmsRedisCode(rawValue: string | null | undefined): {
  code: string;
  remainingAttempts: number;
} {
  if (!rawValue || typeof rawValue !== 'string') {
    throw new Error('短信验证码 Redis 缓存值为空');
  }
  const trimmed = rawValue.trim();
  const parts = trimmed.split(':');
  if (parts.length !== 2) {
    throw new Error(`短信验证码 Redis 缓存格式异常，预期 {code}:{remaining}，实际收到 "${trimmed}"`);
  }
  const code = parts[0]?.trim() ?? '';
  const remainingRaw = parts[1]?.trim() ?? '';
  if (!/^\d{4,8}$/.test(code)) {
    throw new Error(`短信验证码数字部分格式异常: "${code}"`);
  }
  if (!/^\d+$/.test(remainingRaw)) {
    throw new Error(`短信验证码剩余次数格式异常: "${remainingRaw}"`);
  }
  return {
    code,
    remainingAttempts: Number.parseInt(remainingRaw, 10),
  };
}

/**
 * 断言序列化载荷中严禁泄漏终端应用明文密钥。
 *
 * @param payload     接口响应或页面文本片段
 * @param plainSecret 绝不可出现的明文 `appSecret`
 * @param label       报错上下文标签
 */
export function assertMemberClientSecretNeverLeaked(
  payload: unknown,
  plainSecret: string,
  label = 'member-client 响应',
): void {
  const secret = plainSecret.trim();
  if (!secret) {
    throw new Error(`${label} 待检测明文密钥不能为空`);
  }
  const serialized = typeof payload === 'string' ? payload : JSON.stringify(payload ?? null);
  if (serialized.includes(secret)) {
    throw new Error(`${label} 检测到终端应用明文 appSecret 泄漏`);
  }
}

/**
 * 断言会员列表或 C 端个人资料手机号已脱敏，严禁明文暴露。
 *
 * @param rawPhone    原始 11 位手机号
 * @param maskedPhone 实际返回或渲染的手机号字符串
 * @param label       报错上下文标签
 */
export function assertMemberPhoneMasked(
  rawPhone: string,
  maskedPhone: string | null | undefined,
  label = '手机号脱敏核验',
): void {
  const cleanRaw = rawPhone.trim();
  const cleanMasked = (maskedPhone ?? '').trim();
  if (!cleanMasked) {
    throw new Error(`${label} 手机号为空，无法确认已脱敏`);
  }
  if (cleanMasked === cleanRaw || cleanMasked.includes(cleanRaw)) {
    throw new Error(`${label} 检测到原始明文手机号泄漏: "${cleanMasked}"`);
  }
  if (!cleanMasked.includes('*')) {
    throw new Error(`${label} 预期包含掩码星号 "*"，实际为 "${cleanMasked}"`);
  }
  if (cleanRaw.length === 11 && !cleanMasked.startsWith(cleanRaw.slice(0, 3))) {
    throw new Error(`${label} 脱敏号段前缀与原始手机号不一致: "${cleanMasked}"`);
  }
  if (cleanRaw.length === 11 && !cleanMasked.endsWith(cleanRaw.slice(-4))) {
    throw new Error(`${label} 脱敏号段尾号与原始手机号不一致: "${cleanMasked}"`);
  }
}

/**
 * 断言雪花主键/外键在 JSON 中必须序列化为十进制字符串（禁止 JS `number` 丢精度）。
 *
 * @param record 对象载荷
 * @param keys   待核验键名列表
 * @param label  报错上下文标签
 */
export function assertMemberSnowflakeStringIds(
  record: Record<string, unknown>,
  keys: readonly string[],
  label = '雪花 ID 序列化核验',
): void {
  for (const key of keys) {
    const val = record[key];
    if (val === undefined || val === null) {
      continue;
    }
    if (typeof val !== 'string' || !/^\d+$/.test(val)) {
      throw new Error(
        `${label} 字段 "${key}" 预期为十进制字符串，实际 typeof=${typeof val}, value=${String(val)}`,
      );
    }
  }
}

/**
 * 断言二进制缓冲具备合法 8 字节 PNG 魔数头。
 *
 * @param bytes 响应字节缓冲
 * @param label 报错上下文标签
 */
export function assertPngMagicHeader(bytes: Uint8Array, label = 'PNG 字节流'): void {
  if (bytes.byteLength < PNG_MAGIC_BYTES.length) {
    throw new Error(`${label} 字节长度不足 8 字节 (length=${bytes.byteLength})`);
  }
  for (let i = 0; i < PNG_MAGIC_BYTES.length; i += 1) {
    if (bytes[i] !== PNG_MAGIC_BYTES[i]) {
      throw new Error(
        `${label} 魔数头校验失败（偏移 ${i} 预期 0x${PNG_MAGIC_BYTES[i]?.toString(16)}，实际 0x${bytes[i]?.toString(16)}）`,
      );
    }
  }
}

/**
 * 构造扩展名为 `.png` 但内容为纯文本的伪造非法图片缓冲，用于魔数守卫负测。
 *
 * @return 非法 PNG 魔数缓冲
 */
export function buildFakeNonPngAvatarBuffer(): Buffer {
  return Buffer.from('THIS_IS_NOT_A_VALID_PNG_IMAGE_HEADER_E2E', 'utf8');
}

/**
 * 断言启动引导配置处于纯会员态（`mallEnabled === false` 且 `effectiveTenantId` 命中预期字符串租户）。
 *
 * @param bootConfig       `/app/auth/boot-config` 返回数据
 * @param expectedTenantId 预期有效租户 ID（可选）
 */
export function assertBootConfigPureMember(
  bootConfig: {
    effectiveTenantId?: unknown;
    mallEnabled?: unknown;
    tenantEnabled?: unknown;
  },
  expectedTenantId?: string,
): void {
  if (bootConfig.mallEnabled !== false) {
    throw new Error(
      `纯会员壳态预期 boot-config.mallEnabled === false，实际为 ${String(bootConfig.mallEnabled)}`,
    );
  }
  if (typeof bootConfig.effectiveTenantId !== 'string' || !/^\d+$/.test(bootConfig.effectiveTenantId)) {
    throw new Error(
      `boot-config.effectiveTenantId 预期为十进制字符串，实际为 ${typeof bootConfig.effectiveTenantId}:${String(bootConfig.effectiveTenantId)}`,
    );
  }
  if (expectedTenantId !== undefined && bootConfig.effectiveTenantId !== expectedTenantId) {
    throw new Error(
      `boot-config.effectiveTenantId 预期 "${expectedTenantId}"，实际 "${bootConfig.effectiveTenantId}"`,
    );
  }
}
