import type { AdminProfileResponse } from '../clients/api-client';
import type { ExtCheckableMenuNode } from './extension-off-rules';

/**
 * ext-file 扩展全栈验收纯领域规则与确定性二进制载荷构造器。
 *
 * @author Ateng
 * @since 2026-12-04
 */

export type ExtFileAccessLevel = 'PRIVATE' | 'PUBLIC';
export type ExtFileUrlType = 'PUBLIC_DIRECT' | 'PRESIGNED';

export interface ExtFileLedgerShape {
  id: string;
  tenantId: string;
  originalName: string;
  objectKey: string;
  storageType?: string;
  fileExt: string;
  fileCategory?: string;
  contentType?: string;
  fileSize: number | string;
  accessLevel: ExtFileAccessLevel;
  uploadUserName?: string;
}

export interface ExtFileAccessUrlShape {
  id?: string;
  url: string;
  urlType: ExtFileUrlType;
  disposition?: string;
  expireAt?: string | null;
}

const VALID_1X1_PNG_BYTES = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

const OBJECT_KEY_REGEX = /^(private|public)\/\d+\/\d{4}\/\d{2}\/\d{2}\/[0-9a-f-]+\.[a-z0-9]+$/;

function normalizeExtensionList(raw: readonly string[] | undefined): string[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  return raw.map((item) => item.trim().toLowerCase()).filter(Boolean);
}

function collectExtFileNodes(
  nodes: readonly ExtCheckableMenuNode[],
  matched: ExtCheckableMenuNode[] = [],
): ExtCheckableMenuNode[] {
  for (const node of nodes) {
    const pathVal = typeof node.path === 'string' ? node.path.trim().toLowerCase() : '';
    const compVal = typeof node.component === 'string' ? node.component.trim().toLowerCase() : '';
    const permsVal = typeof node.perms === 'string' ? node.perms.trim().toLowerCase() : '';
    if (
      pathVal === '/ext/file' ||
      pathVal === 'ext/file' ||
      compVal === 'ext/file/index' ||
      permsVal.startsWith('ext:file:')
    ) {
      matched.push(node);
    }
    if (Array.isArray(node.children) && node.children.length > 0) {
      collectExtFileNodes(node.children, matched);
    }
  }
  return matched;
}

/**
 * 断言 `GET /admin/auth/info` 摘要的 `enabledExtensions` 包含 `'file'`（即当前租户具备启用态 `ext-file` 能力）。
 *
 * @param profile      登录后个人摘要响应体
 * @param contextLabel 上下文标签
 */
export function assertAdminProfileExtFileOn(
  profile: Pick<AdminProfileResponse, 'enabledExtensions'>,
  contextLabel: string,
): void {
  const extensions = normalizeExtensionList(profile.enabledExtensions);
  if (!extensions.includes('file')) {
    throw new Error(
      `${contextLabel} 期望 enabledExtensions 包含 "file"，实际为: ${JSON.stringify(extensions)}`,
    );
  }
}

/**
 * 断言动态路由/菜单树中包含 `ext-file` 路由节点（`/ext/file`）。
 *
 * @param routes       路由树节点集合
 * @param contextLabel 上下文标签
 */
export function assertMenuTreeHasExtFile(
  routes: readonly ExtCheckableMenuNode[],
  contextLabel: string,
): void {
  const matched = collectExtFileNodes(routes);
  if (matched.length === 0) {
    throw new Error(`${contextLabel} 未在动态路由树中检测到 /ext/file 菜单节点`);
  }
}

/**
 * 断言动态路由/菜单树中已彻底剥离 `ext-file` 路由与权限节点（用于未购套餐租户与停用态隔离校验）。
 *
 * @param routes       路由树节点集合
 * @param contextLabel 上下文标签
 */
export function assertMenuTreeExcludesExtFile(
  routes: readonly ExtCheckableMenuNode[],
  contextLabel: string,
): void {
  const matched = collectExtFileNodes(routes);
  if (matched.length > 0) {
    throw new Error(
      `${contextLabel} 意外暴露了 ext-file 菜单/权限节点: ${JSON.stringify(matched.map((m) => m.path ?? m.perms ?? m.title))}`,
    );
  }
}

/**
 * 断言不可变附件台账字段与规范化对象键命名契约。
 *
 * @param record   附件台账记录
 * @param expected 预期租户、访问级别与扩展名
 */
export function assertExtFileLedgerRecord(
  record: ExtFileLedgerShape,
  expected: {
    tenantId: string;
    accessLevel: ExtFileAccessLevel;
    fileExt: string;
  },
): void {
  if (!record.id || !/^\d+$/.test(String(record.id))) {
    throw new Error(`附件台账主键无效: ${String(record.id)}`);
  }
  if (String(record.tenantId) !== expected.tenantId) {
    throw new Error(
      `附件台账 tenantId 不匹配，期望 ${expected.tenantId}，实际 ${String(record.tenantId)}`,
    );
  }
  if (record.accessLevel !== expected.accessLevel) {
    throw new Error(
      `附件台账 accessLevel 不匹配，期望 ${expected.accessLevel}，实际 ${record.accessLevel}`,
    );
  }
  if (record.fileExt.toLowerCase() !== expected.fileExt.toLowerCase()) {
    throw new Error(
      `附件台账 fileExt 不匹配，期望 ${expected.fileExt}，实际 ${record.fileExt}`,
    );
  }
  const expectedPrefix = `${expected.accessLevel.toLowerCase()}/${expected.tenantId}/`;
  if (!record.objectKey.startsWith(expectedPrefix) || !OBJECT_KEY_REGEX.test(record.objectKey)) {
    throw new Error(`附件 objectKey 不符合租户隔离与目录规范: ${record.objectKey}`);
  }
  const normalizedFileSize = Number(record.fileSize);
  if (!Number.isFinite(normalizedFileSize) || normalizedFileSize <= 0) {
    throw new Error(`附件 fileSize 非法: ${String(record.fileSize)}`);
  }
}

/**
 * 断言文件访问/下载链接响应严格遵守 `PRIVATE`（预签名限时）与 `PUBLIC`（直链或降级预签名）契约。
 *
 * @param access   链接签发响应
 * @param expected 访问级别与预期公开直链基址（传空字符串表示期望降级为 `PRESIGNED`）
 */
export function assertExtFileAccessUrlContract(
  access: ExtFileAccessUrlShape,
  expected: {
    accessLevel: ExtFileAccessLevel;
    expectedPublicBaseUrl?: string;
    storageType?: string;
  },
): void {
  const url = access.url?.trim() ?? '';
  const isHttpUrl = url.startsWith('http://') || url.startsWith('https://');
  const isLocalDownloadPath = url.startsWith('/storage/local/download');
  if (!url || (!isHttpUrl && !isLocalDownloadPath)) {
    throw new Error(`签发的访问链接不是合法 HTTP/HTTPS 地址或本地下载路径: ${access.url}`);
  }

  const trimmedBase = expected.expectedPublicBaseUrl?.trim().replace(/\/+$/, '') ?? '';
  const isLocalStorage = expected.storageType?.trim().toLowerCase() === 'local';
  if (expected.accessLevel === 'PUBLIC' && trimmedBase !== '' && !isLocalStorage) {
    if (access.urlType !== 'PUBLIC_DIRECT') {
      throw new Error(`已配置 public-base-url 时 PUBLIC 附件应返回 PUBLIC_DIRECT，实际为 ${access.urlType}`);
    }
    if (!url.startsWith(`${trimmedBase}/`)) {
      throw new Error(`PUBLIC_DIRECT 链接前缀不匹配 ${trimmedBase}/，实际为 ${url}`);
    }
    if (access.expireAt !== null && access.expireAt !== undefined && access.expireAt !== '') {
      throw new Error(`PUBLIC_DIRECT 不应附带失效时间 expireAt，实际为 ${String(access.expireAt)}`);
    }
    return;
  }

  if (access.urlType !== 'PRESIGNED') {
    throw new Error(
      `当前场景期望返回 PRESIGNED 预签名链接，实际为 ${access.urlType}`,
    );
  }
  if (!access.expireAt || !access.expireAt.trim()) {
    throw new Error('PRESIGNED 链接响应必须包含有效的 expireAt 截止时间');
  }
}

/**
 * 构造合法 1x1 PNG 图片二进制字节（可通过严格魔数校验）。
 *
 * @return PNG 字节缓冲
 */
export function buildValidPngBytes(): Buffer {
  return Buffer.from(VALID_1X1_PNG_BYTES);
}

/**
 * 构造最小合法 PDF 1.4 文档二进制字节（可通过 `%PDF` 魔数校验与浏览器 iframe 预览）。
 *
 * @return PDF 字节缓冲
 */
export function buildValidMinimalPdfBytes(): Buffer {
  const pdf = [
    '%PDF-1.4',
    '1 0 obj',
    '<< /Type /Catalog /Pages 2 0 R >>',
    'endobj',
    '2 0 obj',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    'endobj',
    '3 0 obj',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] >>',
    'endobj',
    'xref',
    '0 4',
    '0000000000 65535 f ',
    '0000000009 00000 n ',
    '0000000058 00000 n ',
    '0000000115 00000 n ',
    'trailer',
    '<< /Size 4 /Root 1 0 R >>',
    'startxref',
    '190',
    '%%EOF',
    '',
  ].join('\n');
  return Buffer.from(pdf, 'ascii');
}

/**
 * 构造超过 2MB 上限的合法 PNG 头部图片字节（用于验证头像独立 `2MB` 防线不被 `500MB` 全局附件上限击穿）。
 *
 * @param totalBytes 目标总字节数（默认 2MB + 1KB）
 * @return 含合法 PNG 头部的超大图片字节缓冲
 */
export function buildOversizedAvatarPngBytes(totalBytes = 2 * 1024 * 1024 + 1024): Buffer {
  const buf = Buffer.alloc(totalBytes, 0x41);
  VALID_1X1_PNG_BYTES.copy(buf, 0);
  return buf;
}

/**
 * 构造指定大小的纯文本字节缓冲（用于触发 >5MB 服务端代理分片上传测试）。
 *
 * @param totalBytes 目标总字节数
 * @param marker     包含在头部便于检索核验的唯一标识串
 * @return UTF-8 纯文本字节缓冲
 */
export function buildLargeTextBytes(totalBytes: number, marker: string): Buffer {
  const header = Buffer.from(`# ${marker}\n`, 'utf8');
  if (totalBytes <= header.byteLength) {
    return header.subarray(0, totalBytes);
  }
  const buf = Buffer.alloc(totalBytes, 0x41);
  header.copy(buf, 0);
  return buf;
}

/**
 * 构造包含脚本与 HTML 标签的无害纯文本 XSS 验证载荷。
 *
 * @param marker 唯一标识后缀
 * @return 含 `<script>` 与 `<img>` 的测试纯文本内容
 */
export function buildTextWithXssPayload(marker: string): string {
  return `<script>window.__e2eXssExecuted = true;</script>\n<img src="x" onerror="window.__e2eXssExecuted = true" />\ne2e_safe_text_${marker}\n`;
}

/**
 * 构造伪装魔数载荷字节（如 HTML/SVG/PE 可执行头伪装改名为合法图片后缀）。
 *
 * @param kind 伪装类型（`html` / `svg` / `exe`）
 * @return 字节缓冲
 */
export function buildSpoofedPayloadBytes(kind: 'html' | 'svg' | 'exe'): Buffer {
  if (kind === 'html') {
    return Buffer.from(
      '<!DOCTYPE html><html><body><script>alert("spoofed")</script></body></html>',
      'utf8',
    );
  }
  if (kind === 'svg') {
    return Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"><circle cx="10" cy="10" r="5"/></svg>',
      'utf8',
    );
  }
  const peHeader = Buffer.alloc(256, 0x00);
  peHeader[0] = 0x4d;
  peHeader[1] = 0x5a;
  Buffer.from('This program cannot be run in DOS mode').copy(peHeader, 0x4e);
  return peHeader;
}
