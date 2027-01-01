import type { ParsedXlsxWorkbook } from './xlsx-codec';

/**
 * `ext-portal` 企业官网与多租户 CMS 内容门户结合测试纯领域规则与无副作用校验断言库：
 * 1. 维护 12 张物理表、37 条确定性菜单 ID、6 条管理端路由与 24 项专属业务错误码（`131001 ~ 131024`）；
 * 2. 提供 `ext=off` 纯内核公开/管理/Cloud 网关匿名拒止断言；
 * 3. 提供场景隔离验证码键（`pl_<tenantId>`）与值解包、雪花字符串 ID 守卫、留资列表与 Excel 导出脱敏校验；
 * 4. 提供合法 PNG/PDF、恶意裸 SVG 测试载荷构造与服务器 GMT+8 本地时间格式化辅助。
 *
 * @author Ateng
 * @since 2027-01-01
 */

// ==================== 1. 核心契约常量真源 ====================

/** `ext-portal` 扩展标识（与 `/admin/auth/info` `enabledExtensions` 对齐） */
export const EXT_PORTAL_EXTENSION_ID = 'portal';

/** `ext-portal` 独占 12 张行级租户物理表清单 */
export const EXT_PORTAL_TABLES = [
  'ext_portal_site',
  'ext_portal_site_i18n',
  'ext_portal_site_domain',
  'ext_portal_nav',
  'ext_portal_page_block',
  'ext_portal_page_block_i18n',
  'ext_portal_category',
  'ext_portal_entry',
  'ext_portal_entry_i18n',
  'ext_portal_download',
  'ext_portal_lead',
  'ext_portal_lead_log',
] as const;

/** `ext-portal` 确定性菜单与按钮权限主键种子（37 条，全部 `platform_only = 0`） */
export const EXT_PORTAL_MENU_IDS = [
  '70000',
  '70100',
  '70101',
  '70102',
  '70103',
  '70104',
  '70200',
  '70201',
  '70202',
  '70203',
  '70204',
  '70205',
  '70206',
  '70300',
  '70301',
  '70302',
  '70303',
  '70304',
  '70305',
  '70306',
  '70400',
  '70401',
  '70402',
  '70403',
  '70404',
  '70405',
  '70500',
  '70501',
  '70502',
  '70503',
  '70504',
  '70600',
  '70601',
  '70602',
  '70603',
  '70604',
  '70605',
] as const;

/** `ext-portal` 管理端 6 视图标准路由清单 */
export const EXT_PORTAL_ADMIN_ROUTES = [
  '/ext/portal/site',
  '/ext/portal/blocks',
  '/ext/portal/entries',
  '/ext/portal/docs',
  '/ext/portal/downloads',
  '/ext/portal/leads',
] as const;

/** `ext=off` 纯内核模式直访 404 重点守卫路由（规格第 4.2 节） */
export const EXT_PORTAL_EXT_OFF_CHECK_ROUTES = [
  '/ext/portal/site',
  '/ext/portal/entries',
] as const;

/** `ext-portal` 独占 24 项业务错误码（`131001 ~ 131024`，1:1 对齐 `ExtPortalResultCode.java`） */
export const EXT_PORTAL_CODES = {
  PORTAL_SITE_NOT_FOUND: 131001,
  PORTAL_SITE_MAINTENANCE: 131002,
  PORTAL_TENANT_UNAVAILABLE: 131003,
  PORTAL_LOCALE_NOT_ENABLED: 131004,
  PORTAL_DOMAIN_INVALID_OR_OCCUPIED: 131005,
  PORTAL_PRIMARY_DOMAIN_DELETE_FORBIDDEN: 131006,
  PORTAL_BLOCK_SCHEMA_INVALID: 131007,
  PORTAL_CATEGORY_IN_USE: 131008,
  PORTAL_ENTRY_SLUG_DUPLICATE: 131009,
  PORTAL_ENTRY_NOT_FOUND: 131010,
  PORTAL_ENTRY_PUBLISH_STATE_INVALID: 131011,
  PORTAL_LEAD_CAPTCHA_INVALID: 131012,
  PORTAL_LEAD_DISABLED: 131013,
  PORTAL_LEAD_CONTACT_REQUIRED: 131014,
  PORTAL_LEAD_CONTACT_RATE_LIMITED: 131015,
  PORTAL_LEAD_STATE_INVALID: 131016,
  PORTAL_LEAD_ASSIGNEE_INVALID: 131017,
  PORTAL_PREVIEW_TOKEN_INVALID: 131018,
  PORTAL_DOWNLOAD_NOT_FOUND: 131019,
  PORTAL_MEDIA_TYPE_NOT_ALLOWED: 131020,
  PORTAL_MEDIA_SIZE_EXCEEDED: 131021,
  PORTAL_URL_POLICY_VIOLATED: 131022,
  PORTAL_NAV_CONSTRAINT_VIOLATED: 131023,
  PORTAL_SITE_CODE_INVALID_OR_DUPLICATE: 131024,
} as const;

/** 留资验证码场景隔离前缀（`pl_<tenantId>`） */
export const PORTAL_LEAD_CAPTCHA_SCENE_PREFIX = 'pl_';

// ==================== 2. ext=off 纯内核端点拒止断言 ====================

/** HTTP 探测结果最小结构 */
export interface PortalHttpProbeResult {
  status: number;
  code?: number;
  msg?: string;
}

/**
 * 断言 `ext=off` 纯内核模式下门户端点被稳定拒止（绝不返回 200/204 或业务成功载荷）。
 *
 * @param probe                HTTP 响应探测结果
 * @param allowAnonymousReject 是否允许匿名拒止码（`401`/`403`）；公开端点为 `true`，认证管理端点为 `false`（必须 `404`）
 * @param label                报错上下文描述
 * @throws {Error} 命中放行状态或非预期错误码时抛出
 */
export function assertPortalExtOffRejected(
  probe: PortalHttpProbeResult,
  allowAnonymousReject: boolean,
  label: string,
): void {
  const isNotFound = probe.status === 404 || probe.code === 404;
  const isAnonymousRejected =
    allowAnonymousReject &&
    (probe.status === 401 || probe.code === 401 || probe.status === 403 || probe.code === 403);
  if (probe.status === 200 && probe.code === 200) {
    throw new Error(
      `${label} 在 ext=off 纯内核模式下不应返回成功响应（实际 HTTP=${probe.status}, code=${String(probe.code)}）`,
    );
  }
  if (probe.status === 204 || (!isNotFound && !isAnonymousRejected)) {
    throw new Error(
      `${label} 在 ext=off 纯内核模式下应被拒止（${allowAnonymousReject ? '404/401/403' : '404'}），实际 HTTP=${probe.status}, code=${String(probe.code)}, msg=${String(probe.msg)}`,
    );
  }
}

/**
 * 断言 Cloud 网关模式下匿名访问受保护 `/admin/ext/portal/**` 端点在网关鉴权层即返回 `401`。
 *
 * @param probe HTTP 响应探测结果
 * @param label 报错上下文描述
 * @throws {Error} 未返回 HTTP `401` 或信封 `code=401` 时抛出
 */
export function assertPortalGatewayAnonymousUnauthorized(
  probe: PortalHttpProbeResult,
  label: string,
): void {
  if (probe.status !== 401 && probe.code !== 401) {
    throw new Error(
      `${label} 匿名访问受保护门户管理端点应被网关直返 401，实际 HTTP=${probe.status}, code=${String(probe.code)}, msg=${String(probe.msg)}`,
    );
  }
}

// ==================== 3. 场景隔离验证码键与值解析 ====================

/**
 * 构造指定租户站点独占的留资图形验证码隔离场景名（`pl_<tenantId>`）。
 *
 * @param tenantId 目标租户主键
 * @return 场景标识字符串
 */
export function buildPortalLeadCaptchaScene(tenantId: string | number): string {
  const normalized = String(tenantId).trim();
  if (!/^\d+$/.test(normalized)) {
    throw new Error(`无效的门户租户主键 "${String(tenantId)}"，无法构造留资验证码场景名`);
  }
  return `${PORTAL_LEAD_CAPTCHA_SCENE_PREFIX}${normalized}`;
}

/**
 * 校验从 Redis 扫描到的留资验证码物理键严格遵循 `captcha:s:pl_<tenantId>:<captchaKey>` 物理隔离命名规范。
 *
 * @param redisKey   扫描到的完整 Redis 物理键
 * @param tenantId   预期站点所属租户主键
 * @param captchaKey 门户接口签发的 `captchaKey`
 * @throws {Error} 键名缺失场景隔离片段、租户越界或未包含 `captchaKey` 时抛出
 */
export function assertPortalLeadCaptchaRedisKeyScoped(
  redisKey: string,
  tenantId: string | number,
  captchaKey: string,
): void {
  const expectedScene = buildPortalLeadCaptchaScene(tenantId);
  const expectedFragment = `captcha:s:${expectedScene}:${captchaKey}`;
  if (!redisKey.includes(expectedFragment)) {
    throw new Error(
      `留资验证码 Redis 物理键 "${redisKey}" 未满足场景隔离规范（预期包含 "${expectedFragment}"）`,
    );
  }
}

/**
 * 从 Redis 原始字符串值中解包图形验证码文本（兼容原生纯文本与 JSON 双引号序列化字符串）。
 *
 * @param rawValue Redis `GET` 返回的原始值
 * @return 去除包裹引号与首尾空白后的验证码文本
 * @throws {Error} 值为空或解包后为空串时抛出
 */
export function unwrapRedisCaptchaCode(rawValue: string | null | undefined): string {
  if (rawValue === null || rawValue === undefined) {
    throw new Error('Redis 中未读取到留资验证码内容（键不存在或已过期）');
  }
  let normalized = rawValue.trim();
  if (
    normalized.length >= 2 &&
    ((normalized.startsWith('"') && normalized.endsWith('"')) ||
      (normalized.startsWith("'") && normalized.endsWith("'")))
  ) {
    try {
      const parsed = JSON.parse(normalized) as unknown;
      if (typeof parsed === 'string') {
        normalized = parsed.trim();
      } else {
        normalized = normalized.slice(1, -1).trim();
      }
    } catch {
      normalized = normalized.slice(1, -1).trim();
    }
  }
  if (!normalized) {
    throw new Error(`Redis 留资验证码内容为空（原始值="${rawValue}"）`);
  }
  return normalized;
}

// ==================== 4. 雪花 ID 与留资列表/导出脱敏守卫 ====================

/**
 * 断言对象上的 64 位雪花主键/外键均序列化为纯数字 `string`，防止前端与 JSON 精度丢失。
 *
 * @param record       待检响应对象
 * @param fields       需校验的主外键字段名清单
 * @param contextLabel 报错上下文标识
 * @throws {Error} 任一字段缺失、非字符串或非纯数字时抛出
 */
export function assertPortalSnowflakeStringIds(
  record: Record<string, unknown>,
  fields: readonly string[],
  contextLabel = '门户响应对象',
): void {
  for (const field of fields) {
    const val = record[field];
    if (typeof val !== 'string' || !/^\d+$/.test(val)) {
      throw new Error(
        `${contextLabel}.${field} 必须为纯数字 string 雪花 ID，实际类型=${typeof val} 值=${String(val)}`,
      );
    }
  }
}

/**
 * 断言管理端留资分页行中的手机号与企业邮箱已被 `@FieldSensitive` 动态脱敏，严禁透出明文。
 *
 * @param item  分页接口返回的单条留资记录
 * @param raw   提交时的原始明文手机号与邮箱
 * @param label 报错上下文描述
 * @throws {Error} 存在未脱敏明文或缺少 `*` 掩码时抛出
 */
export function assertPortalLeadListMasked(
  item: { phone?: string | null; email?: string | null },
  raw: { phone?: string; email?: string },
  label = '门户留资列表行',
): void {
  if (raw.phone) {
    const displayedPhone = item.phone ?? '';
    if (!displayedPhone.includes('*') || displayedPhone === raw.phone) {
      throw new Error(
        `${label} 手机号未按 @FieldSensitive 脱敏（明文="${raw.phone}", 实际="${displayedPhone}"）`,
      );
    }
  }
  if (raw.email) {
    const displayedEmail = item.email ?? '';
    if (
      !displayedEmail.includes('*') ||
      displayedEmail.toLowerCase() === raw.email.toLowerCase()
    ) {
      throw new Error(
        `${label} 邮箱未按 @FieldSensitive 脱敏（明文="${raw.email}", 实际="${displayedEmail}"）`,
      );
    }
  }
}

/**
 * 断言 Fesod 导出的留资 `.xlsx` 工作簿包含目标线索且联系列全程 `@ExcelSensitive` 脱敏，全表零明文泄漏。
 *
 * @param workbook 已由 `parseXlsxBuffer` 解析的工作簿对象
 * @param expected 目标线索 ID、联系人及原始明文手机/邮箱
 * @throws {Error} 缺工作表/核心表头、未命中目标线索行、联系列未含 `*` 或全表任意单元格泄漏明文时抛出
 */
export function assertPortalLeadExportWorkbookMasked(
  workbook: ParsedXlsxWorkbook,
  expected: {
    leadId: string;
    contactName: string;
    rawPhone: string;
    rawEmail: string;
  },
): void {
  const sheet = workbook.sheets[0];
  if (!sheet || sheet.rows.length < 2) {
    throw new Error('导出的门户留资 Excel 工作簿为空或缺少数据行');
  }

  const headerRow = sheet.rows[0] ?? [];
  const idCol = headerRow.indexOf('线索ID');
  const contactCol = headerRow.indexOf('联系人');
  const phoneCol = headerRow.indexOf('联系电话');
  const emailCol = headerRow.indexOf('企业邮箱');

  if (idCol < 0 || contactCol < 0 || phoneCol < 0 || emailCol < 0) {
    throw new Error(
      `导出的门户留资 Excel 缺少核心表头（线索ID/联系人/联系电话/企业邮箱），实际表头=[${headerRow.join(', ')}]`,
    );
  }

  // 全局扫描任意单元格，严禁出现未脱敏的明文手机或邮箱
  const lowerRawEmail = expected.rawEmail.toLowerCase();
  for (let r = 1; r < sheet.rows.length; r += 1) {
    const row = sheet.rows[r] ?? [];
    for (let c = 0; c < row.length; c += 1) {
      const cellVal = row[c] ?? '';
      if (expected.rawPhone && cellVal.includes(expected.rawPhone)) {
        throw new Error(
          `导出的门户留资 Excel 第 ${r + 1} 行第 ${c + 1} 列泄漏明文手机号 "${expected.rawPhone}"`,
        );
      }
      if (lowerRawEmail && cellVal.toLowerCase().includes(lowerRawEmail)) {
        throw new Error(
          `导出的门户留资 Excel 第 ${r + 1} 行第 ${c + 1} 列泄漏明文邮箱 "${expected.rawEmail}"`,
        );
      }
    }
  }

  const targetRow = sheet.rows.slice(1).find((row) => (row[idCol] ?? '').trim() === expected.leadId);
  if (!targetRow) {
    throw new Error(`导出的门户留资 Excel 中未找到目标线索 ID="${expected.leadId}"`);
  }
  if ((targetRow[contactCol] ?? '').trim() !== expected.contactName) {
    throw new Error(
      `导出目标线索联系人不匹配：预期 "${expected.contactName}"，实际 "${String(targetRow[contactCol])}"`,
    );
  }

  const exportedPhone = (targetRow[phoneCol] ?? '').trim();
  const exportedEmail = (targetRow[emailCol] ?? '').trim();
  if (expected.rawPhone && !exportedPhone.includes('*')) {
    throw new Error(`导出目标线索联系电话未脱敏，实际值="${exportedPhone}"`);
  }
  if (expected.rawEmail && !exportedEmail.includes('*')) {
    throw new Error(`导出目标线索企业邮箱未脱敏，实际值="${exportedEmail}"`);
  }
}

// ==================== 5. 测试媒体二进制载荷与服务端时间格式化 ====================

/** 最小合法 1×1 透明 PNG 二进制载荷（完整魔数、IHDR、IDAT 与 IEND 块） */
const VALID_1X1_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

/**
 * 构造合法 1×1 PNG 图片字节流（用于通过后端栅格图片魔数与白名单校验）。
 *
 * @return 合法 PNG `Buffer`
 */
export function buildValidPngBytes(): Buffer {
  return Buffer.from(VALID_1X1_PNG_BASE64, 'base64');
}

/**
 * 构造携带脚本标签的恶意裸 SVG 字节流（用于验证后端永久封禁裸 `.svg` 并返回 `131020`）。
 *
 * @return 恶意 SVG `Buffer`
 */
export function buildMaliciousSvgBytes(): Buffer {
  return Buffer.from(
    '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16"><script>alert(1)</script></svg>',
    'utf8',
  );
}

/**
 * 构造合法 `%PDF-1.4` 头部与 `%%EOF` 尾部的最小公开资料二进制流（用于 50MB 原始流直传端点校验）。
 *
 * @param marker 可选嵌入文档内容中的唯一测试标识
 * @return 合法 PDF `Buffer`
 */
export function buildValidPdfBytes(marker = 'e2e_portal_pdf'): Buffer {
  const safeMarker = marker.replace(/[^A-Za-z0-9_-]/g, '_');
  return Buffer.from(
    [
      '%PDF-1.4',
      '1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj',
      '2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj',
      `3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 200 100] /Resources << >> >> endobj`,
      `% ${safeMarker}`,
      '%%EOF',
      '',
    ].join('\n'),
    'utf8',
  );
}

/**
 * 将 Unix 毫秒时间戳按指定时区偏移（默认东八区 GMT+8，与后端 Jackson `time-zone: GMT+8` 对齐）
 * 格式化为 `YYYY-MM-DD HH:mm:ss` 字符串，供定时发布 `publishTime` 传参使用。
 *
 * @param epochMs       Unix 毫秒时间戳（建议来自 `SolidApiClient#getServerClockMs()`）
 * @param offsetMinutes 目标时区相对 UTC 的分钟偏移（默认 `480`，即 `GMT+8`）
 * @return 格式化后的本地时间字符串
 */
export function formatServerLocalDateTime(epochMs: number, offsetMinutes = 480): string {
  const shifted = new Date(epochMs + offsetMinutes * 60_000);
  const pad2 = (n: number): string => String(n).padStart(2, '0');
  const yyyy = shifted.getUTCFullYear();
  const mm = pad2(shifted.getUTCMonth() + 1);
  const dd = pad2(shifted.getUTCDate());
  const hh = pad2(shifted.getUTCHours());
  const mi = pad2(shifted.getUTCMinutes());
  const ss = pad2(shifted.getUTCSeconds());
  return `${yyyy}-${mm}-${dd} ${hh}:${mi}:${ss}`;
}

// ==================== 6. 裸 HTTP SSR HTML / SEO / JSON-LD 纯函数解析与断言 ====================

/** 提取后的单段 JSON-LD 脚本原始文本与反序列化对象 */
export interface ParsedJsonLdBlock {
  readonly raw: string;
  readonly parsed: Record<string, unknown>;
}

/** 提取后的 HTML `<link>` 标签属性摘要 */
export interface ParsedHtmlLinkTag {
  readonly rel: string;
  readonly href: string;
  readonly hreflang?: string;
}

function parseHtmlTagAttributes(rawAttrs: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const pattern = /([A-Za-z0-9_:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let match: RegExpExecArray | null = pattern.exec(rawAttrs);
  while (match !== null) {
    const key = (match[1] ?? '').toLowerCase();
    if (key) {
      attrs[key] = match[2] ?? match[3] ?? '';
    }
    match = pattern.exec(rawAttrs);
  }
  return attrs;
}

/**
 * 提取裸 HTTP SSR HTML 中所有 `<script type="application/ld+json">` 块并强制校验可无损 `JSON.parse` 且不含未转义 `</script`。
 *
 * @param html 原始 SSR HTML 字符串
 * @return 解析后的 JSON-LD 块数组
 * @throws {Error} 存在未转义闭合脚本片段或非法 JSON 对象时抛出
 */
export function extractJsonLdPayloads(html: string): ParsedJsonLdBlock[] {
  const blocks: ParsedJsonLdBlock[] = [];
  const pattern = /<script\b([^>]*type=["']application\/ld\+json["'][^>]*)>([\s\S]*?)<\/script>/gi;
  let match: RegExpExecArray | null = pattern.exec(html);
  while (match !== null) {
    const raw = (match[2] ?? '').trim();
    if (/<\/script/i.test(raw)) {
      throw new Error(`JSON-LD 脚本块中存在未转义的 "</script" 注入风险片段: ${raw.slice(0, 160)}`);
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch (err) {
      throw new Error(
        `JSON-LD 无法通过 JSON.parse 解析 (${err instanceof Error ? err.message : String(err)}): ${raw.slice(0, 160)}`,
      );
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error(`JSON-LD 根节点必须为 JSON 对象，实际内容: ${raw.slice(0, 160)}`);
    }
    blocks.push({ raw, parsed: parsed as Record<string, unknown> });
    match = pattern.exec(html);
  }
  return blocks;
}

/**
 * 提取裸 HTTP SSR HTML 中所有匹配指定 `rel` 的 `<link>` 标签（如 `canonical`、`alternate`）。
 *
 * @param html 原始 SSR HTML 字符串
 * @param rel  目标 `rel` 属性值（不区分大小写）
 * @return 匹配的 `<link>` 标签摘要列表
 */
export function extractLinkTagHrefs(html: string, rel: string): ParsedHtmlLinkTag[] {
  const targetRel = rel.trim().toLowerCase();
  const result: ParsedHtmlLinkTag[] = [];
  const pattern = /<link\b([^>]*)\/?\s*>/gi;
  let match: RegExpExecArray | null = pattern.exec(html);
  while (match !== null) {
    const attrs = parseHtmlTagAttributes(match[1] ?? '');
    if ((attrs.rel ?? '').toLowerCase() === targetRel && attrs.href) {
      result.push({
        rel: attrs.rel ?? targetRel,
        href: attrs.href,
        hreflang: attrs.hreflang,
      });
    }
    match = pattern.exec(html);
  }
  return result;
}

/**
 * 提取裸 HTTP SSR HTML 中的 `<meta property="..." content="...">` 或 `<meta name="..." content="...">` 内容值。
 *
 * @param html         原始 SSR HTML 字符串
 * @param attrName     `property` 或 `name`
 * @param expectedKey  目标键名（如 `og:title`、`robots`）
 * @return 命中的 `content` 文本（未命中返回 `null`）
 */
export function extractMetaTagContent(
  html: string,
  attrName: 'property' | 'name',
  expectedKey: string,
): string | null {
  const target = expectedKey.trim().toLowerCase();
  const pattern = /<meta\b([^>]*)\/?\s*>/gi;
  let match: RegExpExecArray | null = pattern.exec(html);
  while (match !== null) {
    const attrs = parseHtmlTagAttributes(match[1] ?? '');
    if ((attrs[attrName] ?? '').toLowerCase() === target && attrs.content !== undefined) {
      return attrs.content;
    }
    match = pattern.exec(html);
  }
  return null;
}

/**
 * 综合断言裸 HTTP SSR 页面输出完整 `<title>`、`og:title`、权威 `canonical`、`hreflang` 与可解析的安全转义 `JSON-LD`。
 *
 * @param html     裸 HTTP 拉取的原始 HTML（不执行客户端 JS）
 * @param expected 预期 SEO 与安全转义校验项
 * @throws {Error} 任一 SEO 标签缺失、Canonical 漂移、JSON-LD 缺类型或未转义 `<` 时抛出
 */
export function assertPortalSsrMetaAndSeo(
  html: string,
  expected: {
    label: string;
    expectedCanonical?: string;
    expectedTitleContains?: string;
    expectedOgTitleContains?: string;
    expectedHreflangs?: readonly string[];
    expectedJsonLdTypes?: readonly string[];
    requireEscapedAngleBracketInJsonLd?: boolean;
  },
): ParsedJsonLdBlock[] {
  const titleMatch = /<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  const titleText = titleMatch?.[1]?.trim() ?? '';
  if (!titleText) {
    throw new Error(`${expected.label} 缺少非空 <title> 标签`);
  }
  if (expected.expectedTitleContains && !titleText.includes(expected.expectedTitleContains)) {
    throw new Error(
      `${expected.label} <title> 未包含 "${expected.expectedTitleContains}"，实际="${titleText}"`,
    );
  }

  if (expected.expectedOgTitleContains) {
    const ogTitle = extractMetaTagContent(html, 'property', 'og:title') ?? '';
    if (!ogTitle.includes(expected.expectedOgTitleContains)) {
      throw new Error(
        `${expected.label} og:title 未包含 "${expected.expectedOgTitleContains}"，实际="${ogTitle}"`,
      );
    }
  }

  if (expected.expectedCanonical) {
    const canonicals = extractLinkTagHrefs(html, 'canonical');
    if (canonicals.length !== 1 || canonicals[0]?.href !== expected.expectedCanonical) {
      throw new Error(
        `${expected.label} canonical 应精确等于 "${expected.expectedCanonical}"，实际=[${canonicals.map((c) => c.href).join(', ')}]`,
      );
    }
  }

  if (expected.expectedHreflangs && expected.expectedHreflangs.length > 0) {
    const alternates = extractLinkTagHrefs(html, 'alternate');
    const actualHreflangs = new Set(
      alternates.map((item) => (item.hreflang ?? '').toLowerCase()).filter(Boolean),
    );
    for (const lang of expected.expectedHreflangs) {
      if (!actualHreflangs.has(lang.toLowerCase())) {
        throw new Error(
          `${expected.label} 缺少 hreflang="${lang}"，实际=[${Array.from(actualHreflangs).join(', ')}]`,
        );
      }
    }
  }

  const jsonLdBlocks = extractJsonLdPayloads(html);
  if (expected.expectedJsonLdTypes && expected.expectedJsonLdTypes.length > 0) {
    const actualTypes = new Set<string>();
    for (const block of jsonLdBlocks) {
      const rawType = block.parsed['@type'];
      if (typeof rawType === 'string') {
        actualTypes.add(rawType);
      } else if (Array.isArray(rawType)) {
        for (const t of rawType) {
          if (typeof t === 'string') {
            actualTypes.add(t);
          }
        }
      }
    }
    for (const reqType of expected.expectedJsonLdTypes) {
      if (!actualTypes.has(reqType)) {
        throw new Error(
          `${expected.label} 缺少 JSON-LD @type="${reqType}"，实际=[${Array.from(actualTypes).join(', ')}]`,
        );
      }
    }
  }

  if (expected.requireEscapedAngleBracketInJsonLd) {
    const hasEscaped = jsonLdBlocks.some((block) => /\\u003c/i.test(block.raw));
    if (!hasEscaped) {
      throw new Error(
        `${expected.label} JSON-LD 预期包含已安全转义的 \\u003c 字符以防 </script> 逃逸`,
      );
    }
  }

  return jsonLdBlocks;
}
