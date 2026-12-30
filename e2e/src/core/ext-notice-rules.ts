import type { AdminProfileResponse } from '../clients/api-client';
import type { ExtCheckableMenuNode } from './extension-off-rules';

/**
 * ext-notice 扩展全栈验收纯领域规则与 SSE 帧解析工具。
 *
 * @author Ateng
 * @since 2026-12-05
 */

export const EXT_NOTICE_CODES = {
  NOTICE_BIZ_URL_INVALID: 111005,
  NOTICE_SSE_FORBIDDEN: 111009,
  NOTICE_SYNC_CURSOR_INVALID: 111010,
  NOTICE_PREFERENCE_INVALID: 111011,
} as const;

export interface SseEventFrame {
  id?: string;
  event?: string;
  dataRaw: string;
  dataJson: Record<string, unknown> | null;
}

export interface NoticeProbeErrorResult {
  status: number;
  code?: number | string;
  msg?: string;
}

function normalizeExtensionList(raw: readonly string[] | undefined): string[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  return raw.map((item) => item.trim().toLowerCase()).filter(Boolean);
}

function collectExtNoticeNodes(
  nodes: readonly ExtCheckableMenuNode[],
  matched: ExtCheckableMenuNode[] = [],
): ExtCheckableMenuNode[] {
  for (const node of nodes) {
    const pathVal = typeof node.path === 'string' ? node.path.trim().toLowerCase() : '';
    const compVal = typeof node.component === 'string' ? node.component.trim().toLowerCase() : '';
    const permsVal = typeof node.perms === 'string' ? node.perms.trim().toLowerCase() : '';
    if (
      pathVal === '/ext/notice' ||
      pathVal === 'ext/notice' ||
      pathVal.startsWith('/ext/notice/') ||
      compVal.startsWith('ext/notice/') ||
      permsVal.startsWith('ext:notice:')
    ) {
      matched.push(node);
    }
    if (Array.isArray(node.children) && node.children.length > 0) {
      collectExtNoticeNodes(node.children, matched);
    }
  }
  return matched;
}

/**
 * 断言 `GET /admin/auth/info` 摘要的 `enabledExtensions` 包含 `'notice'`。
 *
 * @param profile      登录后个人摘要响应体
 * @param contextLabel 上下文标签
 */
export function assertAdminProfileExtNoticeOn(
  profile: Pick<AdminProfileResponse, 'enabledExtensions'>,
  contextLabel: string,
): void {
  const extensions = normalizeExtensionList(profile.enabledExtensions);
  if (!extensions.includes('notice')) {
    throw new Error(
      `${contextLabel} 期望 enabledExtensions 包含 "notice"，实际为: ${JSON.stringify(extensions)}`,
    );
  }
}

/**
 * 断言 `GET /admin/auth/info` 摘要的 `enabledExtensions` 不包含 `'notice'`。
 *
 * @param profile      登录后个人摘要响应体
 * @param contextLabel 上下文标签
 */
export function assertAdminProfileExcludesNotice(
  profile: Pick<AdminProfileResponse, 'enabledExtensions'>,
  contextLabel: string,
): void {
  const extensions = normalizeExtensionList(profile.enabledExtensions);
  if (extensions.includes('notice')) {
    throw new Error(
      `${contextLabel} 意外暴露了扩展 "notice": ${JSON.stringify(extensions)}`,
    );
  }
}

/**
 * 断言动态路由/菜单树包含 `ext-notice` 入口（`/ext/notice`）。
 *
 * @param routes       路由树节点集合
 * @param contextLabel 上下文标签
 */
export function assertMenuTreeHasExtNotice(
  routes: readonly ExtCheckableMenuNode[],
  contextLabel: string,
): void {
  const matched = collectExtNoticeNodes(routes);
  if (matched.length === 0) {
    throw new Error(`${contextLabel} 未在动态路由树中检测到 /ext/notice 菜单节点`);
  }
}

/**
 * 断言动态路由/菜单树已彻底剔除 `ext-notice` 节点。
 *
 * @param routes       路由树节点集合
 * @param contextLabel 上下文标签
 */
export function assertMenuTreeExcludesExtNotice(
  routes: readonly ExtCheckableMenuNode[],
  contextLabel: string,
): void {
  const matched = collectExtNoticeNodes(routes);
  if (matched.length > 0) {
    throw new Error(
      `${contextLabel} 意外暴露了 ext-notice 菜单/权限节点: ${JSON.stringify(matched.map((m) => m.path ?? m.perms ?? m.title))}`,
    );
  }
}

/**
 * 断言非法站内跳转路径被业务错误码 `111005` 拒绝。
 *
 * @param result       原始 HTTP 与业务码响应结果
 * @param contextLabel 上下文标签
 */
export function assertNoticeBizUrlRejected(
  result: NoticeProbeErrorResult,
  contextLabel: string,
): void {
  const numericCode = result.code !== undefined ? Number(result.code) : undefined;
  const rejected = numericCode === 111005 || result.status === 400;
  if (!rejected) {
    throw new Error(
      `${contextLabel} 期望被 111005 拦截，实际 HTTP=${result.status}, code=${String(result.code)}, msg=${String(result.msg)}`,
    );
  }
}

/**
 * 断言实时 SSE 通道被 `111009` / 403 / 404 安全拦截。
 *
 * @param result       原始 HTTP 与业务码响应结果
 * @param contextLabel 上下文标签
 */
export function assertNoticeSseForbidden(
  result: NoticeProbeErrorResult,
  contextLabel: string,
): void {
  const numericCode = result.code !== undefined ? Number(result.code) : undefined;
  const rejected =
    numericCode === 111009 ||
    numericCode === 403 ||
    numericCode === 400 ||
    numericCode === 404 ||
    result.status === 403 ||
    result.status === 400 ||
    result.status === 404;
  if (!rejected) {
    throw new Error(
      `${contextLabel} 期望被 SSE 安全守卫 (111009) 拦截，实际 HTTP=${result.status}, code=${String(result.code)}, msg=${String(result.msg)}`,
    );
  }
}

/**
 * 解析 SSE 文本流中的标准事件帧（忽略 `:keepalive` 心跳注释行）。
 *
 * @param rawChunkText 累积或分块 SSE 文本
 * @return 已闭合的事件帧数组
 */
export function parseSseEventFrames(rawChunkText: string): SseEventFrame[] {
  if (!rawChunkText) {
    return [];
  }
  const normalized = rawChunkText.replace(/\r\n/g, '\n');
  const blocks = normalized.split('\n\n');
  const frames: SseEventFrame[] = [];

  for (const block of blocks) {
    const trimmedBlock = block.trim();
    if (!trimmedBlock) {
      continue;
    }
    let id: string | undefined;
    let event: string | undefined;
    const dataLines: string[] = [];

    for (const rawLine of trimmedBlock.split('\n')) {
      if (!rawLine || rawLine.startsWith(':')) {
        continue;
      }
      const colonIdx = rawLine.indexOf(':');
      const field = colonIdx === -1 ? rawLine : rawLine.slice(0, colonIdx);
      const valRaw = colonIdx === -1 ? '' : rawLine.slice(colonIdx + 1);
      const val = valRaw.startsWith(' ') ? valRaw.slice(1) : valRaw;
      if (field === 'id') {
        id = val;
      } else if (field === 'event') {
        event = val;
      } else if (field === 'data') {
        dataLines.push(val);
      }
    }

    if (dataLines.length === 0 && !event) {
      continue;
    }

    const dataRaw = dataLines.join('\n');
    let dataJson: Record<string, unknown> | null = null;
    if (dataRaw) {
      try {
        const parsed = JSON.parse(dataRaw);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          dataJson = parsed as Record<string, unknown>;
        }
      } catch {
        dataJson = null;
      }
    }

    frames.push({
      ...(id !== undefined ? { id } : {}),
      ...(event !== undefined ? { event } : {}),
      dataRaw,
      dataJson,
    });
  }

  return frames;
}

/**
 * 按后端 `@JsonFormat(pattern = "yyyy-MM-dd HH:mm:ss")` 格式格式化本地时间。
 *
 * @param date 目标时间对象
 * @return `YYYY-MM-DD HH:mm:ss` 字符串
 */
export function formatServerDateTime(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const yyyy = date.getFullYear();
  const mm = pad(date.getMonth() + 1);
  const dd = pad(date.getDate());
  const hh = pad(date.getHours());
  const mi = pad(date.getMinutes());
  const ss = pad(date.getSeconds());
  return `${yyyy}-${mm}-${dd} ${hh}:${mi}:${ss}`;
}
