import { createHmac } from 'node:crypto';

/**
 * 纯标准 Node RFC 6238 TOTP / RFC 4648 Base32 动态口令与 `otpauth://` 解析工具（零第三方依赖、零测试后门）。
 *
 * @author Ateng
 * @since 2026-12-11
 */

export type TotpAlgorithm = 'SHA1' | 'SHA256' | 'SHA512';

export interface TotpOptions {
  /** 摘要算法（默认 `'SHA1'`） */
  algorithm?: TotpAlgorithm;
  /** 动态码位数（默认 `6`，支持 `6 ~ 8`） */
  digits?: number;
  /** 时间步长周期（秒，默认 `30`） */
  period?: number;
  /** 基准时间戳（毫秒，默认 `Date.now()`） */
  timestampMs?: number;
}

export interface ParsedOtpauthUri {
  label: string;
  issuer: string;
  secret: string;
  algorithm: TotpAlgorithm;
  digits: number;
  period: number;
}

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const BASE32_LOOKUP = new Map<string, number>(
  Array.from(BASE32_ALPHABET).map((ch, idx) => [ch, idx]),
);

function normalizeAlgorithm(raw: string | undefined): TotpAlgorithm {
  const normalized = (raw ?? 'SHA1').trim().toUpperCase();
  if (normalized === 'SHA1' || normalized === 'SHA256' || normalized === 'SHA512') {
    return normalized;
  }
  throw new Error(`不支持的 TOTP 摘要算法: ${raw}`);
}

function validateDigits(digits: number): number {
  if (!Number.isInteger(digits) || digits < 6 || digits > 8) {
    throw new Error(`TOTP 位数必须位于 6 ~ 8 之间，实际: ${String(digits)}`);
  }
  return digits;
}

function validatePeriod(period: number): number {
  if (!Number.isInteger(period) || period <= 0) {
    throw new Error(`TOTP 时间步长周期必须为正整数秒，实际: ${String(period)}`);
  }
  return period;
}

/**
 * 按 RFC 4648 规范解码 Base32 密钥（兼容大小写、空白与连字符及可选 `=` 填充）。
 *
 * @param secret Base32 编码密钥文本
 * @return 原始二进制密钥字节缓冲
 * @throws {Error} 密钥为空或包含非 Base32 非法字符时抛出异常
 */
export function decodeBase32(secret: string): Buffer {
  const cleaned = secret.replace(/[\s-]+/g, '').replace(/=+$/g, '').toUpperCase();
  if (!cleaned) {
    throw new Error('Base32 TOTP 密钥不能为空');
  }

  let bufferBits = 0;
  let bitsCount = 0;
  const output: number[] = [];

  for (const ch of cleaned) {
    const val = BASE32_LOOKUP.get(ch);
    if (val === undefined) {
      throw new Error(`Base32 TOTP 密钥包含非法字符 "${ch}"`);
    }
    bufferBits = (bufferBits << 5) | val;
    bitsCount += 5;
    if (bitsCount >= 8) {
      bitsCount -= 8;
      output.push((bufferBits >>> bitsCount) & 0xff);
    }
  }

  return Buffer.from(output);
}

/**
 * 计算指定毫秒时间戳与周期对应的 RFC 6238 整数时间步。
 *
 * @param timestampMs 毫秒时间戳（默认 `Date.now()`）
 * @param period      时间步长周期（秒，默认 `30`）
 * @return 当前时间步计数器
 */
export function getTotpTimeStep(timestampMs = Date.now(), period = 30): number {
  const validPeriod = validatePeriod(period);
  return Math.floor(timestampMs / 1000 / validPeriod);
}

/**
 * 依据真实 Base32 密钥按 RFC 6238 / RFC 4226 算法计算当前动态口令。
 *
 * @param base32Secret Base32 密钥字符串
 * @param options      可选摘要算法、位数、时间步长与基准时间戳
 * @return 左补零后的数字动态口令（默认 6 位）
 */
export function generateTotp(base32Secret: string, options: TotpOptions = {}): string {
  const key = decodeBase32(base32Secret);
  const algorithm = normalizeAlgorithm(options.algorithm);
  const digits = validateDigits(options.digits ?? 6);
  const period = validatePeriod(options.period ?? 30);
  const timestampMs = options.timestampMs ?? Date.now();
  const step = getTotpTimeStep(timestampMs, period);

  const counterBuf = Buffer.alloc(8);
  counterBuf.writeBigUInt64BE(BigInt(step), 0);

  const hmacName = algorithm.toLowerCase();
  const digest = createHmac(hmacName, key).update(counterBuf).digest();
  const offset = (digest[digest.length - 1] ?? 0) & 0x0f;
  const binaryCode =
    (((digest[offset] ?? 0) & 0x7f) << 24) |
    (((digest[offset + 1] ?? 0) & 0xff) << 16) |
    (((digest[offset + 2] ?? 0) & 0xff) << 8) |
    ((digest[offset + 3] ?? 0) & 0xff);

  const modulo = 10 ** digits;
  return String(binaryCode % modulo).padStart(digits, '0');
}

/**
 * 解析并校验标准 `otpauth://totp/<label>?secret=...&issuer=...` URI。
 *
 * @param uri 待解析的 `otpauth://` 字符串
 * @return 结构化 URI 解析结果
 * @throws {Error} 协议头、类型、必需 `secret` 或数值参数非法时抛出
 */
export function parseOtpauthUri(uri: string): ParsedOtpauthUri {
  let parsed: URL;
  try {
    parsed = new URL(uri.trim());
  } catch (err) {
    throw new Error(`非法 otpauth URI: ${uri}`, { cause: err });
  }
  if (parsed.protocol !== 'otpauth:') {
    throw new Error(`otpauth URI 协议必须为 otpauth://，实际: ${parsed.protocol}`);
  }
  if (parsed.hostname.toLowerCase() !== 'totp') {
    throw new Error(`仅支持 totp 类型 otpauth URI，实际: ${parsed.hostname}`);
  }

  const label = decodeURIComponent(parsed.pathname.replace(/^\/+/, ''));
  const secret = parsed.searchParams.get('secret')?.trim() ?? '';
  if (!secret) {
    throw new Error(`otpauth URI 缺少 secret 参数: ${uri}`);
  }
  decodeBase32(secret);

  const issuer = parsed.searchParams.get('issuer')?.trim() ?? '';
  const algorithm = normalizeAlgorithm(parsed.searchParams.get('algorithm') ?? 'SHA1');
  const rawDigits = parsed.searchParams.get('digits');
  const digits = validateDigits(rawDigits !== null ? Number.parseInt(rawDigits, 10) : 6);
  const rawPeriod = parsed.searchParams.get('period');
  const period = validatePeriod(rawPeriod !== null ? Number.parseInt(rawPeriod, 10) : 30);

  return {
    label,
    issuer,
    secret,
    algorithm,
    digits,
    period,
  };
}

/**
 * 构造确定性与当前时间步及前后 `±1` 相邻时间步均不重合的错误 TOTP 验证码（防测试偶发撞码）。
 *
 * @param base32Secret Base32 密钥字符串
 * @param options      与 `generateTotp` 一致的参数选项
 * @return 确定性错误动态口令字符串
 */
export function generateWrongTotp(base32Secret: string, options: TotpOptions = {}): string {
  const digits = validateDigits(options.digits ?? 6);
  const period = validatePeriod(options.period ?? 30);
  const baseMs = options.timestampMs ?? Date.now();
  const neighborCodes = new Set<string>([
    generateTotp(base32Secret, { ...options, timestampMs: baseMs - period * 1000 }),
    generateTotp(base32Secret, { ...options, timestampMs: baseMs }),
    generateTotp(base32Secret, { ...options, timestampMs: baseMs + period * 1000 }),
  ]);

  const modulo = 10 ** digits;
  for (let offset = 1; offset <= 20; offset += 1) {
    const candidate = String((123456 + offset * 7919) % modulo).padStart(digits, '0');
    if (!neighborCodes.has(candidate)) {
      return candidate;
    }
  }
  throw new Error('未能构造避开相邻 TOTP 时间窗口的错误验证码');
}

/**
 * 安全等待直至进入严格大于 `previousStep` 的下一个 TOTP 时间步（用于验证同步防重放后正常换步通过）。
 *
 * @param previousStep 上一次成功使用的时间步计数器
 * @param options      可选周期、时钟偏差修正（毫秒）与最大等待时长（默认 `38_000ms`）
 * @return 进入后的新时间步计数器
 */
export async function waitForNextTotpStep(
  previousStep: number,
  options: { period?: number; clockOffsetMs?: number; maxWaitMs?: number } = {},
): Promise<number> {
  const period = validatePeriod(options.period ?? 30);
  const clockOffsetMs = options.clockOffsetMs ?? 0;
  const maxWaitMs = options.maxWaitMs ?? 38_000;
  const deadline = Date.now() + maxWaitMs;

  while (true) {
    const adjustedNow = Date.now() + clockOffsetMs;
    const currentStep = getTotpTimeStep(adjustedNow, period);
    if (currentStep > previousStep) {
      return currentStep;
    }
    const nextStepStartMs = (previousStep + 1) * period * 1000;
    const remainingToBoundary = Math.max(50, nextStepStartMs - adjustedNow + 250);
    if (Date.now() + Math.min(remainingToBoundary, 1_000) > deadline) {
      throw new Error(`等待进入下一个 ${period}s TOTP 时间步超时（step=${previousStep}）`);
    }
    await new Promise((resolve) => {
      setTimeout(resolve, Math.min(remainingToBoundary, 1_000));
    });
  }
}
