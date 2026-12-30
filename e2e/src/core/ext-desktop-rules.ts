import { createHmac } from 'node:crypto';

/**
 * `ext-desktop` 跨平台桌面端发版与终端治理扩展契约常量、匿名防伪 HMAC-SHA256 签名构造与纯函数断言规则（零网络副作用）。
 *
 * @author Ateng
 * @since 2026-12-30
 */

export const EXT_DESKTOP_EXTENSION_ID = 'desktop' as const;

export const EXT_DESKTOP_TABLES = ['ext_desktop_release', 'ext_desktop_device'] as const;

/** 确定性菜单与权限种子 ID（68000 ~ 68204，其中 68100~68105 为 `platform_only=1`）。 */
export const EXT_DESKTOP_MENU_IDS = [
  '68000',
  '68100',
  '68101',
  '68102',
  '68103',
  '68104',
  '68105',
  '68200',
  '68201',
  '68202',
  '68203',
  '68204',
] as const;

export const EXT_DESKTOP_ADMIN_ROUTES = [
  '/ext/desktop/releases',
  '/ext/desktop/devices',
] as const;

/** `ExtDesktopResultCode` 全量 13 项业务错误码（`129001 ~ 129013`）。 */
export const EXT_DESKTOP_CODES = {
  RELEASE_NOT_FOUND: 129001,
  RELEASE_INVALID: 129002,
  RELEASE_DUPLICATE: 129003,
  RELEASE_PUBLISHED_CANNOT_DELETE: 129004,
  RELEASE_DOWNLOAD_URL_INSECURE: 129005,
  DEVICE_NOT_FOUND: 129006,
  DEVICE_REQUEST_INVALID: 129007,
  DEVICE_STATE_INVALID: 129008,
  DEVICE_REVOKED: 129009,
  DEVICE_WIPE_REQUIRED: 129010,
  DEVICE_ALREADY_WIPED: 129011,
  DEVICE_PROOF_INVALID: 129012,
  RELEASE_PLATFORM_ONLY: 129013,
} as const;

export type DesktopProofAction = 'WIPE_CHECK' | 'WIPE_ACK';

export interface DesktopProofRequestPayload {
  deviceRecordId: string;
  deviceId: string;
  timestamp: number;
  nonce: string;
  signature: string;
}

const NONCE_PATTERN = /^[a-zA-Z0-9._:-]{16,64}$/;
const RFC3339_UTC_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/;

/**
 * 构造服务端 `DesktopDeviceProofSupport#buildSigningPayload` 1:1 对应的 5 行规范签名原文，
 * 通过动作前缀防止 `WIPE_CHECK` 与 `WIPE_ACK` 跨端点重放。
 *
 * @param action           动作前缀（`WIPE_CHECK` 或 `WIPE_ACK`）
 * @param deviceRecordId   服务端终端台账主键（十进制字符串）
 * @param deviceId         客户端终端指纹（`X-Device-Id`）
 * @param timestampSeconds Unix Epoch 秒级时间戳
 * @param nonce            16~64 位一次性随机串
 * @return 规范 5 行多行原文
 */
export function buildDesktopProofSigningPayload(
  action: DesktopProofAction,
  deviceRecordId: string,
  deviceId: string,
  timestampSeconds: number,
  nonce: string,
): string {
  const cleanRecordId = deviceRecordId.trim();
  const cleanDeviceId = deviceId.trim();
  const cleanNonce = nonce.trim();
  if (!/^\d+$/.test(cleanRecordId)) {
    throw new Error(`非法 deviceRecordId（须为正整数十进制字符串）: "${deviceRecordId}"`);
  }
  if (!cleanDeviceId) {
    throw new Error('deviceId 不能为空');
  }
  if (!Number.isSafeInteger(timestampSeconds) || timestampSeconds <= 0) {
    throw new Error(`非法秒级时间戳: ${String(timestampSeconds)}`);
  }
  if (!NONCE_PATTERN.test(cleanNonce)) {
    throw new Error(`非法一次性 nonce（须满足 16~64 位安全字符）: "${nonce}"`);
  }
  return [action, cleanRecordId, cleanDeviceId, String(timestampSeconds), cleanNonce].join('\n');
}

/**
 * 使用 32 字节防伪对称密钥计算匿名远程擦除端点的 HMAC-SHA256 标准 Base64 签名。
 *
 * @param deviceSecret     一次性下发的明文 `deviceSecret`
 * @param action           动作前缀（`WIPE_CHECK` 或 `WIPE_ACK`）
 * @param deviceRecordId   终端台账主键
 * @param deviceId         终端指纹标识
 * @param timestampSeconds Unix Epoch 秒级时间戳
 * @param nonce            16~64 位一次性随机串
 * @return 标准 Base64 编码的 HMAC-SHA256 摘要
 */
export function computeDesktopProofSignature(
  deviceSecret: string,
  action: DesktopProofAction,
  deviceRecordId: string,
  deviceId: string,
  timestampSeconds: number,
  nonce: string,
): string {
  const cleanSecret = deviceSecret.trim();
  if (!cleanSecret) {
    throw new Error('deviceSecret 不能为空');
  }
  const payload = buildDesktopProofSigningPayload(
    action,
    deviceRecordId,
    deviceId,
    timestampSeconds,
    nonce,
  );
  return createHmac('sha256', Buffer.from(cleanSecret, 'utf8'))
    .update(payload, 'utf8')
    .digest('base64');
}

/**
 * 组装完整的匿名远程擦除防伪请求体（含规范签名）。
 */
export function createDesktopProofRequestPayload(params: {
  deviceSecret: string;
  action: DesktopProofAction;
  deviceRecordId: string;
  deviceId: string;
  timestampSeconds: number;
  nonce: string;
}): DesktopProofRequestPayload {
  const signature = computeDesktopProofSignature(
    params.deviceSecret,
    params.action,
    params.deviceRecordId,
    params.deviceId,
    params.timestampSeconds,
    params.nonce,
  );
  return {
    deviceRecordId: params.deviceRecordId.trim(),
    deviceId: params.deviceId.trim(),
    timestamp: params.timestampSeconds,
    nonce: params.nonce.trim(),
    signature,
  };
}

/**
 * 生成确定性且同时通过前端 `validateEd25519Signature` 与后端 Base64 校验的测试用签名文本。
 *
 * @param seedLabel 区分测试批次的种子标识
 * @return 标准 Base64 字符串
 */
export function buildSyntheticEd25519Signature(seedLabel: string): string {
  const raw = `untrusted comment: e2e-desktop-release-sig:${seedLabel}\nRWT_E2E_SIGNATURE_PAYLOAD_${seedLabel}`;
  return Buffer.from(raw, 'utf8').toString('base64');
}

/**
 * 严格校验 Tauri v2 Updater 公开端点返回原生裸 JSON（严禁包裹统一 `Result<T>` 信封）。
 *
 * @param payload  JSON 解析后的响应体
 * @param expected 预期版本、下载地址、签名及可选更新说明子串
 * @param label    报错上下文标签
 */
export function assertTauriBareUpdaterManifest(
  payload: unknown,
  expected: {
    version: string;
    url: string;
    signature: string;
    notesContains?: string;
  },
  label = 'Tauri Updater 原生清单',
): void {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new Error(`${label} 必须为裸 JSON 对象`);
  }
  const rec = payload as Record<string, unknown>;
  if ('code' in rec || 'success' in rec || 'data' in rec) {
    throw new Error(
      `${label} 严禁包裹 Result<T> 信封（检测到非法包装字段: ${Object.keys(rec).join(', ')}）`,
    );
  }
  if (rec.version !== expected.version) {
    throw new Error(`${label} version 不匹配：预期 "${expected.version}"，实际 "${String(rec.version)}"`);
  }
  if (rec.url !== expected.url) {
    throw new Error(`${label} url 不匹配：预期 "${expected.url}"，实际 "${String(rec.url)}"`);
  }
  if (rec.signature !== expected.signature) {
    throw new Error(`${label} signature 与已发布版本签名不一致`);
  }
  if (typeof rec.notes !== 'string') {
    throw new Error(`${label} notes 必须为字符串类型`);
  }
  if (expected.notesContains && !rec.notes.includes(expected.notesContains)) {
    throw new Error(`${label} notes 未包含预期内容 "${expected.notesContains}"，实际: "${rec.notes}"`);
  }
  if (typeof rec.pub_date !== 'string' || !RFC3339_UTC_PATTERN.test(rec.pub_date)) {
    throw new Error(`${label} pub_date 必须为 RFC 3339 UTC 字符串，实际: "${String(rec.pub_date)}"`);
  }
}

/**
 * 断言响应载荷或序列化文本中绝不泄漏终端防伪明文密钥 `deviceSecret`。
 */
export function assertDesktopDeviceSecretNeverLeaked(
  payload: unknown,
  plainSecret: string,
  label = '桌面终端响应载荷',
): void {
  if (!plainSecret.trim()) {
    return;
  }
  const serialized = typeof payload === 'string' ? payload : JSON.stringify(payload ?? '');
  if (serialized.includes(plainSecret)) {
    throw new Error(`${label} 发生明文 deviceSecret 泄漏，违反一次性下发与台账零密钥红线`);
  }
}

/**
 * 断言指定雪花主键字段以十进制字符串返回（防 JavaScript 53 位精度丢失）。
 */
export function assertDesktopSnowflakeStringIds(
  record: Record<string, unknown>,
  keys: readonly string[],
  label = '桌面扩展载荷',
): void {
  for (const key of keys) {
    const val = record[key];
    if (val === null || val === undefined) {
      continue;
    }
    if (typeof val !== 'string' || !/^\d+$/.test(val)) {
      throw new Error(`${label}.${key} 必须为十进制字符串，实际收到 ${typeof val}: ${String(val)}`);
    }
  }
}
