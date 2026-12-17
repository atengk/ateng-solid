import { createHmac, generateKeyPairSync } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { buildZipArchive } from './zip-archive';

/**
 * `ext-pay` 统一商业支付中心离线零密钥规则、密码学夹具与纯断言库（无浏览器与网络副作用）。
 *
 * @author Ateng
 * @since 2026-12-17
 */

export const EXT_PAY_EXTENSION_ID = 'pay';

export const EXT_PAY_TABLES = [
  'ext_pay_merchant',
  'ext_pay_order',
  'ext_pay_refund',
  'ext_pay_notify_log',
  'ext_pay_reconcile_batch',
  'ext_pay_reconcile_diff',
] as const;

export const EXT_PAY_MENU_IDS = [
  '65000',
  '65001',
  '65002',
  '65003',
  '65004',
  '65005',
  '65006',
  '65007',
  '65008',
  '65009',
  '65010',
  '65011',
] as const;

/**
 * `ExtPayResultCode`（`126001 ~ 126022`）完整常量映射表。
 */
export const EXT_PAY_CODES = {
  MERCHANT_NOT_FOUND: 126001,
  MERCHANT_CODE_EXISTS: 126002,
  MERCHANT_DISABLED: 126003,
  MERCHANT_HAS_ORDERS: 126004,
  CREDENTIAL_FORMAT_INVALID: 126005,
  CREDENTIAL_MISSING: 126006,
  AMOUNT_INVALID: 126007,
  BIZ_ORDER_ALREADY_PAID: 126008,
  ORDER_NOT_FOUND: 126009,
  ORDER_STATE_NOT_ALLOWED: 126010,
  CONCURRENT_LOCK_BUSY: 126011,
  REFUND_AMOUNT_EXCEEDED: 126012,
  REFUND_NOT_FOUND: 126013,
  CHANNEL_CALL_FAILED: 126014,
  NOTIFY_TOKEN_INVALID: 126015,
  NOTIFY_VERIFY_FAILED: 126016,
  NOTIFY_REPLAY_NOT_ALLOWED: 126017,
  MOCK_FORBIDDEN_IN_PROD: 126018,
  SANDBOX_REAL_AMOUNT_EXCEEDED: 126019,
  RECONCILE_BATCH_NOT_FOUND: 126020,
  RECONCILE_FILE_INVALID: 126021,
  RECONCILE_DIFF_ALREADY_HANDLED: 126022,
} as const;

export interface TestRsaFixtures {
  /** 标准 PKCS#8 私钥 PEM（可用于微信/支付宝商户合规录入） */
  pkcs8PrivateKeyPem: string;
  /** PKCS#1 私钥 PEM（应被后端 `126005` 明确拦截） */
  pkcs1PrivateKeyPem: string;
  /** X.509 公钥 PEM（可用于微信平台公钥或支付宝普通公钥录入） */
  spkiPublicKeyPem: string;
  /** 去除 PEM 头尾的 PKCS#8 私钥 Base64 主体（兼容支付宝纯 Base64 密钥录入） */
  rawPkcs8PrivateKeyBase64: string;
  /** 去除 PEM 头尾的 X.509 公钥 Base64 主体 */
  rawSpkiPublicKeyBase64: string;
  /** 明显非法的证书 PEM 样本（用于触发 `126005` 格式拦截） */
  invalidCertPem: string;
}

export interface SignedMockNotifyPacket {
  rawBody: string;
  timestamp: string;
  signature: string;
  headers: Record<string, string>;
}

export interface PayBillCsvRow {
  tradeTime: string;
  transactionId: string;
  outTradeNo: string;
  outRefundNo?: string;
  refundId?: string;
  tradeType: string;
  tradeState: string;
  totalAmount: string;
  settlementAmount: string;
  refundAmount: string;
  serviceFee?: string;
  subject?: string;
}

const BILL_CSV_HEADER =
  '交易时间,交易订单号,商户订单号,商户退款单号,refund_id,交易类型,交易状态,订单金额,应结订单金额,退款金额,手续费,商品名称\n';

function stripPemEnvelope(pem: string): string {
  return pem
    .replace(/-----BEGIN [^-]+-----/g, '')
    .replace(/-----END [^-]+-----/g, '')
    .replace(/\s+/g, '');
}

/**
 * 动态生成纯离线 2048 位 RSA PKCS#8 / PKCS#1 / SPKI 测试密钥夹具（每次运行随机生成，零静态私钥硬编码）。
 *
 * @return {@link TestRsaFixtures}
 */
export function generateTestRsaFixtures(): TestRsaFixtures {
  const { publicKey, privateKey } = generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });
  const { privateKey: pkcs1PrivateKey } = generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs1', format: 'pem' },
  });

  return {
    pkcs8PrivateKeyPem: privateKey,
    pkcs1PrivateKeyPem: pkcs1PrivateKey,
    spkiPublicKeyPem: publicKey,
    rawPkcs8PrivateKeyBase64: stripPemEnvelope(privateKey),
    rawSpkiPublicKeyBase64: stripPemEnvelope(publicKey),
    invalidCertPem:
      '-----BEGIN CERTIFICATE-----\nINVALID_E2E_CERTIFICATE_PAYLOAD_DATA\n-----END CERTIFICATE-----',
  };
}

/**
 * 按服务端 `MockPayChannelExecutor` 等价公式计算 `MOCK` 异步回调签名：
 * `hexLower(HMAC-SHA256(mockSecret, timestamp + "\n" + rawBody))`。
 *
 * @param mockSecret 商户 `MOCK` 签名密钥
 * @param timestamp  秒级或毫秒级时间戳字符串
 * @param rawBody    原始 JSON 请求体文本
 * @return 小写十六进制 HMAC-SHA256 摘要
 */
export function signMockNotify(mockSecret: string, timestamp: string, rawBody: string): string {
  if (!mockSecret.trim()) {
    throw new Error('signMockNotify: mockSecret 不能为空');
  }
  return createHmac('sha256', Buffer.from(mockSecret, 'utf8'))
    .update(Buffer.from(`${timestamp}\n${rawBody}`, 'utf8'))
    .digest('hex');
}

/**
 * 构造带合法或受控篡改签名的 `MOCK` 入站回调请求报文与头。
 *
 * @param mockSecret 商户真实 `mockSecret`
 * @param payload    回调事件 JSON 载荷
 * @param options    可选时间戳覆写、签名篡改或包体篡改选项
 * @return 已签名请求包体与完整请求头
 */
export function buildSignedMockNotifyRequest(
  mockSecret: string,
  payload: Record<string, unknown>,
  options: {
    timestamp?: string;
    tamperSignature?: boolean;
    tamperBody?: boolean;
  } = {},
): SignedMockNotifyPacket {
  const timestamp = options.timestamp ?? String(Math.floor(Date.now() / 1000));
  const rawBody = JSON.stringify(payload);
  let signature = signMockNotify(mockSecret, timestamp, rawBody);
  if (options.tamperSignature) {
    const tail = signature.endsWith('0') ? '1' : '0';
    signature = `${signature.slice(0, -1)}${tail}`;
  }
  const finalBody = options.tamperBody ? `${rawBody} ` : rawBody;

  return {
    rawBody: finalBody,
    timestamp,
    signature,
    headers: {
      'Content-Type': 'application/json;charset=utf-8',
      'X-Mock-Pay-Timestamp': timestamp,
      'X-Mock-Pay-Signature': signature,
    },
  };
}

/**
 * 从商户 `notifyUrl` 中提取末尾 24 位防伪 `notifyToken`。
 *
 * @param notifyUrl 后端返回的多租户防伪回调地址
 * @return 24 位以上 URL-safe 防伪令牌
 * @throws {Error} 地址格式非法或末尾令牌不符合规范时抛出
 */
export function extractNotifyTokenFromUrl(notifyUrl: string): string {
  const trimmed = notifyUrl.trim();
  if (!trimmed) {
    throw new Error('notifyUrl 不能为空');
  }
  let pathname: string;
  try {
    pathname = new URL(trimmed).pathname;
  } catch {
    pathname = trimmed;
  }
  const match = /\/public\/ext\/pay\/notify\/(?:wechat|alipay|mock)\/([A-Za-z0-9_-]{20,64})$/.exec(
    pathname,
  );
  if (!match?.[1]) {
    throw new Error(`无法从 notifyUrl 解析有效防伪回调令牌: "${notifyUrl}"`);
  }
  return match[1];
}

function sanitizeBillCell(raw: string | undefined, fallback = ''): string {
  if (!raw) {
    return fallback;
  }
  return raw.replace(/[\r\n,]/g, ' ').trim();
}

/**
 * 按与 `MockPayBillGenerator` 一致的 12 列格式生成供 `PayBillParser` 流式解析的 UTF-8 CSV 对账单文本。
 *
 * @param rows 账单明细行集合
 * @return 标准 UTF-8 CSV 文本
 */
export function buildReconcileCsv(rows: readonly PayBillCsvRow[]): string {
  const lines = [BILL_CSV_HEADER.trimEnd()];
  for (const row of rows) {
    lines.push(
      [
        sanitizeBillCell(row.tradeTime),
        sanitizeBillCell(row.transactionId),
        sanitizeBillCell(row.outTradeNo),
        sanitizeBillCell(row.outRefundNo),
        sanitizeBillCell(row.refundId),
        sanitizeBillCell(row.tradeType, 'MOCK'),
        sanitizeBillCell(row.tradeState, 'SUCCESS'),
        sanitizeBillCell(row.totalAmount, '0.00'),
        sanitizeBillCell(row.settlementAmount, '0.00'),
        sanitizeBillCell(row.refundAmount, '0.00'),
        sanitizeBillCell(row.serviceFee, '0.00'),
        sanitizeBillCell(row.subject, '离线对账订单'),
      ].join(','),
    );
  }
  return `${lines.join('\n')}\n`;
}

/**
 * 将 UTF-8 CSV 对账单打包为标准 DEFLATE ZIP 归档字节缓冲区（供手工上传 `.zip` 账单验证）。
 *
 * @param entryName 归档内文件名（如 `mock_bill_2026-12-17.csv`）
 * @param csvText   CSV 原文
 * @return ZIP 二进制 Buffer
 */
export function buildReconcileZip(entryName: string, csvText: string): Buffer {
  return buildZipArchive([{ name: entryName, content: Buffer.from(csvText, 'utf8') }]);
}

/**
 * 将 UTF-8 CSV 对账单压缩为 GZIP 字节缓冲区（供手工上传 `.gz` / `.csv.gz` 账单验证）。
 *
 * @param csvText CSV 原文
 * @return GZIP 二进制 Buffer
 */
export function buildReconcileGzip(csvText: string): Buffer {
  return gzipSync(Buffer.from(csvText, 'utf8'));
}

/**
 * 断言对象中的雪花主外键与租户标识全部严格为非空数字字符串（零 JavaScript `number` 精度风险）。
 *
 * @param target 目标响应或实体对象
 * @param fields 待检查字段名列表
 * @param label  断言上下文说明
 * @throws {Error} 任一字段缺失或为 `number` 类型时抛出
 */
export function assertPaySnowflakeStringIds(
  target: Record<string, unknown>,
  fields: readonly string[],
  label: string,
): void {
  for (const field of fields) {
    const val = target[field];
    if (typeof val !== 'string' || !/^\d{1,24}$/.test(val.trim())) {
      throw new Error(
        `${label} 字段 "${field}" 预期为雪花数字字符串，实际为 (${typeof val}) ${String(val)}`,
      );
    }
  }
}

/**
 * 断言商户分页/详情响应载荷绝不回显任何传入的敏感密钥或证书明文。
 *
 * @param payload    待检测响应载荷
 * @param rawSecrets 写入过的原始敏感凭据明文列表
 * @param label      断言上下文说明
 * @throws {Error} 检测到任意原始明文片段泄漏时抛出
 */
export function assertPayMerchantNoPlainSecretLeak(
  payload: unknown,
  rawSecrets: readonly string[],
  label: string,
): void {
  const serialized = JSON.stringify(payload) ?? '';
  for (const secret of rawSecrets) {
    const candidate = secret.trim();
    if (candidate.length >= 6 && serialized.includes(candidate)) {
      throw new Error(`${label} 检测到敏感凭据明文泄漏（长度=${candidate.length}）`);
    }
  }
}

/**
 * 断言公开防伪异步回调入口返回的是渠道原生应答，绝未被框架通用 `Result<T>` 信封包装。
 *
 * @param bodyText        HTTP 响应原始文本
 * @param expectedChannel 目标回调渠道段（`wechat` / `alipay` / `mock`）
 * @param label           断言上下文说明
 * @throws {Error} 检测到 `Result<T>` 特征字段或支付宝通道返回 JSON 信封时抛出
 */
export function assertRawNotifyNotResultEnvelope(
  bodyText: string,
  expectedChannel: 'wechat' | 'alipay' | 'mock',
  label: string,
): void {
  const trimmed = bodyText.trim();
  if (!trimmed) {
    return;
  }
  if (expectedChannel === 'alipay') {
    if (trimmed.startsWith('{') && trimmed.includes('"traceId"')) {
      throw new Error(`${label} 支付宝回调预期返回纯文本 success/fail，实际疑似返回 Result<T>: ${trimmed}`);
    }
    return;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return;
  }
  if (typeof parsed === 'object' && parsed !== null) {
    const record = parsed as Record<string, unknown>;
    if ('traceId' in record || ('success' in record && 'data' in record && 'timestamp' in record)) {
      throw new Error(`${label} 回调应答疑似被 Result<T> 通用信封误包装: ${trimmed}`);
    }
  }
}
