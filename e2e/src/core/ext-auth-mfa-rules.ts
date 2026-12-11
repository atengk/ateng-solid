import { expect } from '@playwright/test';
import { decodeBase32, parseOtpauthUri } from '../utils/totp';

/**
 * `ext-auth-mfa` 纯领域校验规则：
 * 校检 `login-config` 零密钥曝光与 `enabledGrantTypes` 过滤、`ext=off` 拦截、二阶段挑战字段、
 * 扫码密钥与 `otpauth://` 一致性、8 组一次性恢复码格式及数据库 AES 密文/PBKDF2 慢哈希落库不变量。
 *
 * @author Ateng
 * @since 2026-12-11
 */

/** `ExtAuthMfaResultCode` (`115001 ~ 115014`) 精确业务错误码字典 */
export const EXT_AUTH_MFA_ERROR_CODES = {
  MFA_EXTENSION_DISABLED: 115001,
  MFA_CHALLENGE_INVALID: 115002,
  MFA_TOTP_CODE_INVALID: 115003,
  MFA_TOTP_CODE_REPLAYED: 115004,
  MFA_RECOVERY_CODE_INVALID: 115005,
  MFA_ALREADY_BOUND: 115006,
  MFA_NOT_BOUND: 115007,
  MFA_BIND_SESSION_INVALID: 115008,
  MFA_SELF_UNBIND_FORBIDDEN: 115009,
  MFA_SECONDARY_VERIFY_FAILED: 115010,
  MFA_ADMIN_SELF_RESET_FORBIDDEN: 115011,
  MFA_ADMIN_RESET_SUPER_ADMIN_FORBIDDEN: 115012,
  MFA_TARGET_USER_NOT_FOUND: 115013,
  MFA_SENSITIVE_OP_LOCKED: 115014,
} as const;

export const MFA_ADMIN_MENU_IDS = ['54000', '54001', '54002'] as const;
export const MFA_RECOVERY_CODE_PATTERN = /^[A-Z0-9]{5}-[A-Z0-9]{5}$/;

export interface MfaSetupInitPayload {
  secret: string;
  otpauthUri: string;
  issuer: string;
  account: string;
  digits: number;
  period: number;
  expireSeconds: number;
}

export interface MfaBindInitPayload extends MfaSetupInitPayload {
  bindToken: string;
}

export interface PersonalMfaStatusPayload {
  enabled: boolean;
  enforceRequired: boolean;
  canSelfUnbind: boolean;
  boundTime?: string | null;
  lastVerifiedTime?: string | null;
  recoveryRegeneratedTime?: string | null;
  remainingRecoveryCodes: number;
}

export interface MfaRecoveryCodesPayload {
  recoveryCodes: string[];
}

export interface MfaAdminPolicyPayload {
  enforcePolicy: string;
  exemptGrantTypes: string[];
}

export interface MfaAdminRecordPayload {
  userId: string;
  username?: string | null;
  nickname?: string | null;
  deptName?: string | null;
  boundTime?: string | null;
  lastVerifiedTime?: string | null;
  recoveryRegeneratedTime?: string | null;
  remainingRecoveryCodes: number;
}

export interface ExtUserMfaDbRow extends Record<string, unknown> {
  id: string;
  tenant_id: string;
  user_id: string;
  totp_secret: string;
  totp_algorithm: string;
  totp_digits: number;
  totp_period: number;
  deleted: string | number;
}

export interface ExtUserMfaRecoveryDbRow extends Record<string, unknown> {
  id: string;
  tenant_id: string;
  user_id: string;
  code_hash: string;
  used: number;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * 校验开启 `ext-auth-mfa` 后 `GET /admin/auth/login-config` 正确曝光 `auth-mfa` 元数据，
 * 严禁包含密钥字段，且 `enabledGrantTypes` 绝对不得将二阶段模式 `mfa` 作为一阶段主模式暴露。
 *
 * @param config       `/admin/auth/login-config` 响应载荷
 * @param contextLabel 报错上下文标识
 */
export function assertLoginConfigWithMfaEnabled(
  config: unknown,
  contextLabel = 'GET /admin/auth/login-config',
): void {
  expect(isPlainRecord(config), `${contextLabel} 返回体必须为对象`).toBe(true);
  const record = config as {
    enabledGrantTypes?: unknown;
    loginExtensions?: unknown;
  };
  expect(Array.isArray(record.enabledGrantTypes), `${contextLabel} 缺少 enabledGrantTypes`).toBe(true);
  const grantTypes = record.enabledGrantTypes as string[];
  expect(
    grantTypes.includes('mfa'),
    `${contextLabel} enabledGrantTypes 严禁包含二阶段模式 "mfa"，实际=[${grantTypes.join(', ')}]`,
  ).toBe(false);

  expect(Array.isArray(record.loginExtensions), `${contextLabel} 缺少 loginExtensions`).toBe(true);
  const extensions = record.loginExtensions as Array<{ id?: string; metadata?: Record<string, unknown> }>;
  const mfaExt = extensions.find((item) => item?.id === 'auth-mfa');
  expect(mfaExt, `${contextLabel} 开启态必须包含 id="auth-mfa"`).toBeDefined();

  const meta = mfaExt?.metadata ?? {};
  expect(meta.totpDigits, `${contextLabel} auth-mfa.metadata.totpDigits 应为 6`).toBe(6);
  expect(meta.totpPeriodSeconds, `${contextLabel} auth-mfa.metadata.totpPeriodSeconds 应为 30`).toBe(30);
  for (const forbiddenKey of ['secret', 'totpSecret', 'recoveryCodes', 'codeHash']) {
    expect(
      Object.hasOwn(meta, forbiddenKey),
      `${contextLabel} auth-mfa.metadata 禁止泄露敏感字段 "${forbiddenKey}"`,
    ).toBe(false);
  }
}

/**
 * 校验 `ext=off` 纯内核状态下 `ext-auth-mfa` 端点均被拒止。
 *
 * @param result       HTTP 状态与信封码
 * @param mode         请求身份模式（`anonymous` | `authenticated`）
 * @param contextLabel 报错上下文标识
 */
export function assertMfaEndpointRejectedExtOff(
  result: { status: number; code?: number; msg?: string },
  mode: 'anonymous' | 'authenticated',
  contextLabel: string,
): void {
  if (mode === 'anonymous') {
    expect(
      result.status === 401 ||
        result.status === 404 ||
        result.code === 401 ||
        result.code === 404,
      `${contextLabel} 匿名直访应被拒返回 401/404，实际 HTTP=${result.status} code=${String(result.code)} msg=${String(result.msg ?? '')}`,
    ).toBe(true);
    return;
  }

  expect(
    result.status === 404 || result.code === 404,
    `${contextLabel} ext=off 已登录访问应返回 404，实际 HTTP=${result.status} code=${String(result.code)} msg=${String(result.msg ?? '')}`,
  ).toBe(true);
}

/**
 * 校验 `ext=off` 纯内核状态下直调 `grantType = "mfa"` 被 `AuthService` 按未知授权模式（`100001`）拦截。
 *
 * @param result       HTTP 状态与信封码
 * @param contextLabel 报错上下文标识
 */
export function assertMfaGrantRejectedExtOff(
  result: { status: number; code?: number; msg?: string },
  contextLabel: string,
): void {
  expect(
    result.code === 100001 || result.code === 400 || result.status === 400,
    `${contextLabel} ext=off 直调 grantType="mfa" 应被拦截返回 100001/400，实际 HTTP=${result.status} code=${String(result.code)} msg=${String(result.msg ?? '')}`,
  ).toBe(true);
}

/**
 * 校验一阶段登录进入二阶段 MFA 挑战时的短路响应（严禁提前颁发访问令牌）。
 *
 * @param payload       `/admin/auth/login` 响应 `data`
 * @param expectedStage 预期阶段（`'VERIFY'` 常规核验 | `'SETUP'` 强制首绑）
 * @param contextLabel  报错上下文标识
 */
export function assertMfaChallengeResponseValid(
  payload: unknown,
  expectedStage: 'VERIFY' | 'SETUP',
  contextLabel: string,
): void {
  expect(isPlainRecord(payload), `${contextLabel} 登录挑战响应 data 必须为对象`).toBe(true);
  const rec = payload as Record<string, unknown>;
  expect(rec.mfaRequired, `${contextLabel} mfaRequired 必须为 true`).toBe(true);
  expect(
    Boolean(rec.mfaSetupRequired),
    `${contextLabel} mfaSetupRequired 应为 ${String(expectedStage === 'SETUP')}`,
  ).toBe(expectedStage === 'SETUP');
  expect(
    typeof rec.mfaChallengeToken === 'string' && rec.mfaChallengeToken.trim().length > 0,
    `${contextLabel} 必须返回非空 mfaChallengeToken`,
  ).toBe(true);
  expect(
    rec.tokenValue ?? '',
    `${contextLabel} 二阶段挑战短路态严禁提前签发 tokenValue`,
  ).toBe('');

  const methods = Array.isArray(rec.mfaMethods) ? (rec.mfaMethods as string[]) : [];
  if (expectedStage === 'SETUP') {
    expect(methods, `${contextLabel} 强制首绑阶段仅允许 totp`).toEqual(['totp']);
  } else {
    expect(methods.includes('totp'), `${contextLabel} 常规挑战应包含 totp`).toBe(true);
    expect(methods.includes('recovery_code'), `${contextLabel} 常规挑战应包含 recovery_code`).toBe(true);
  }
}

/**
 * 校验 `/setup/init` 或 `/personal/bind/init` 返回的真实 Base32 密钥与 `otpauth://totp/` 契约。
 *
 * @param payload          初始化响应载荷
 * @param expectedUsername 期望出现在标签中的账号名
 * @param contextLabel     报错上下文标识
 */
export function assertMfaSetupOrBindInitValid(
  payload: unknown,
  expectedUsername: string,
  contextLabel: string,
): void {
  expect(isPlainRecord(payload), `${contextLabel} 初始化响应必须为对象`).toBe(true);
  const item = payload as Partial<MfaSetupInitPayload>;
  expect(
    typeof item.secret === 'string' && item.secret.length >= 16,
    `${contextLabel} Base32 secret 长度异常`,
  ).toBe(true);
  decodeBase32(item.secret ?? '');

  expect(typeof item.otpauthUri === 'string', `${contextLabel} 缺少 otpauthUri`).toBe(true);
  const parsed = parseOtpauthUri(item.otpauthUri ?? '');
  expect(parsed.secret, `${contextLabel} otpauth URI secret 须与显式 secret 一致`).toBe(item.secret);
  expect(parsed.digits, `${contextLabel} otpauth digits 须为 6`).toBe(6);
  expect(parsed.period, `${contextLabel} otpauth period 须为 30`).toBe(30);
  expect(
    parsed.label.includes(expectedUsername),
    `${contextLabel} otpauth label ("${parsed.label}") 应包含账号 "${expectedUsername}"`,
  ).toBe(true);
  expect(item.digits, `${contextLabel} digits 应为 6`).toBe(6);
  expect(item.period, `${contextLabel} period 应为 30`).toBe(30);
  expect((item.expireSeconds ?? 0) > 0, `${contextLabel} expireSeconds 应大于 0`).toBe(true);
}

/**
 * 校验一次性明文应急恢复码数量、格式（`XXXXX-XXXXX`）及唯一性。
 *
 * @param codes         恢复码数组
 * @param expectedCount 预期数量（默认 `8`）
 * @param contextLabel  报错上下文标识
 */
export function assertMfaRecoveryCodesValid(
  codes: unknown,
  expectedCount = 8,
  contextLabel = 'recoveryCodes',
): void {
  expect(Array.isArray(codes), `${contextLabel} 必须为数组`).toBe(true);
  const list = codes as string[];
  expect(list.length, `${contextLabel} 恢复码数量须为 ${expectedCount}`).toBe(expectedCount);
  const unique = new Set<string>();
  for (const code of list) {
    expect(
      MFA_RECOVERY_CODE_PATTERN.test(code),
      `${contextLabel} 恢复码格式必须匹配 XXXXX-XXXXX，实际="${String(code)}"`,
    ).toBe(true);
    unique.add(code);
  }
  expect(unique.size, `${contextLabel} 恢复码不得重复`).toBe(expectedCount);
}

/**
 * 校验管理台台账或状态接口响应严格剥离底层密钥与哈希敏感字段。
 *
 * @param record       响应对象
 * @param contextLabel 报错上下文标识
 */
export function assertMfaRecordSanitized(record: unknown, contextLabel: string): void {
  expect(isPlainRecord(record), `${contextLabel} 响应记录须为对象`).toBe(true);
  const obj = record as Record<string, unknown>;
  for (const forbiddenKey of ['totpSecret', 'totp_secret', 'codeHash', 'code_hash', 'secret']) {
    expect(
      Object.hasOwn(obj, forbiddenKey),
      `${contextLabel} 响应绝不允许包含敏感字段 "${forbiddenKey}"`,
    ).toBe(false);
  }
}

/**
 * 通过数据库只读探针校验 `ext_user_mfa.totp_secret` 以密文存储，
 * 且 `ext_user_mfa_recovery` 8 条 `code_hash` 均为不可逆慢哈希（非明文存储）。
 *
 * @param mfaRow          `ext_user_mfa` 数据库行
 * @param recoveryRows    `ext_user_mfa_recovery` 数据库行集合
 * @param plaintextSecret 前端绑定阶段获取的真实明文 Base32 密钥
 * @param plaintextCodes  绑定/首绑时下发的一次性明文恢复码
 * @param contextLabel    报错上下文标识
 */
export function assertDbMfaRowsEncryptedAndHashed(
  mfaRow: ExtUserMfaDbRow | null,
  recoveryRows: readonly ExtUserMfaRecoveryDbRow[],
  plaintextSecret: string,
  plaintextCodes: readonly string[],
  contextLabel: string,
): void {
  expect(mfaRow, `${contextLabel} ext_user_mfa 应存在未删除记录`).not.toBeNull();
  const cipherSecret = String(mfaRow?.totp_secret ?? '');
  expect(cipherSecret.length > 0, `${contextLabel} ext_user_mfa.totp_secret 不能为空`).toBe(true);
  expect(
    cipherSecret === plaintextSecret,
    `${contextLabel} ext_user_mfa.totp_secret 严禁明文存储`,
  ).toBe(false);
  expect(
    cipherSecret.includes(plaintextSecret),
    `${contextLabel} ext_user_mfa.totp_secret 严禁包含原始明文密钥子串`,
  ).toBe(false);
  expect(String(mfaRow?.deleted ?? ''), `${contextLabel} 激活绑定后 deleted 应为 "0"`).toBe('0');

  expect(
    recoveryRows.length,
    `${contextLabel} ext_user_mfa_recovery 应落库 8 条记录`,
  ).toBe(plaintextCodes.length);
  const normalizedPlain = new Set(
    plaintextCodes.map((c) => c.replace(/[\s-]+/g, '').toUpperCase()),
  );
  for (const row of recoveryRows) {
    const hash = String(row.code_hash ?? '');
    expect(hash.length >= 20, `${contextLabel} 恢复码 code_hash 长度异常`).toBe(true);
    expect(
      hash.includes('$') || hash.includes(':'),
      `${contextLabel} 恢复码 code_hash 应包含盐值算法分隔符`,
    ).toBe(true);
    const cleanedHash = hash.replace(/[\s-]+/g, '').toUpperCase();
    for (const raw of plaintextCodes) {
      expect(
        hash === raw || normalizedPlain.has(cleanedHash),
        `${contextLabel} ext_user_mfa_recovery.code_hash 严禁明文存库`,
      ).toBe(false);
    }
  }
}
