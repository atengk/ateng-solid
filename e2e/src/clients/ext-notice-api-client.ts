import type { PageResult, SolidApiClient } from './api-client';
import { parseSseEventFrames, type SseEventFrame } from '../core/ext-notice-rules';

/**
 * ext-notice 通知公告与站内信全栈黑盒 API 客户端（严格遵循 `/admin/ext/notice/**` 契约，SSE 仅走 Header 鉴权）。
 *
 * @author Ateng
 * @since 2026-12-05
 */

export type NoticeType = 'ANNOUNCEMENT' | 'MESSAGE';
export type NoticeLevel = 'NORMAL' | 'IMPORTANT' | 'URGENT';
export type NoticeStatus = 'DRAFT' | 'SCHEDULED' | 'PUBLISHED' | 'REVOKED';
export type NoticeTargetType = 'ALL' | 'DEPT' | 'ROLE' | 'USER';
export type NoticePublishAction = 'DRAFT' | 'PUBLISH' | 'SCHEDULE';

export interface ExtNoticeVO {
  id: string;
  tenantId: string;
  title: string;
  content: string;
  noticeType: NoticeType;
  level: NoticeLevel;
  status: NoticeStatus;
  targetType: NoticeTargetType;
  targetIds: string[];
  targetNames: string[];
  bizUrl?: string | null;
  publishTime?: string | null;
  revokeTime?: string | null;
  snapshotRecipientCount?: number | null;
  failReason?: string | null;
  publishUserId?: string | null;
  publishUserName?: string | null;
  readCount?: number | null;
  unreadCount?: number | null;
  createBy?: string;
  createTime?: string;
  updateTime?: string;
}

export interface NoticeInboxVO {
  id: string;
  noticeType: NoticeType;
  level: NoticeLevel;
  title: string;
  content?: string | null;
  targetType: NoticeTargetType;
  bizUrl?: string | null;
  publishTime?: string | null;
  isRead: number;
  readTime?: string | null;
  isHidden?: number;
}

export interface NoticeInboxSyncVO {
  items: NoticeInboxVO[];
  nextSincePublishTime?: string | null;
  nextAfterNoticeId?: string | null;
  hasMore: boolean;
}

export interface NoticeUserPrefVO {
  dndEnabled: boolean;
  dndStartTime?: string | null;
  dndEndTime?: string | null;
  mutedTypes: string[];
  allowUrgentBreakthrough: boolean;
  updateTime?: string | null;
}

export interface NoticeUserPrefUpdatePayload {
  dndEnabled?: boolean | null;
  dndStartTime?: string | null;
  dndEndTime?: string | null;
  mutedTypes?: string[] | null;
  allowUrgentBreakthrough?: boolean | null;
}

export interface NoticeReceiptVO {
  id: string;
  noticeId: string;
  userId: string;
  username?: string;
  nickname?: string;
  isRead: number;
  readTime?: string | null;
  isHidden: number;
  hiddenTime?: string | null;
}

export interface NoticeSavePayload {
  title: string;
  content: string;
  noticeType: NoticeType;
  level: NoticeLevel;
  targetType: NoticeTargetType;
  targetIds?: string[];
  bizUrl?: string;
  publishAction?: NoticePublishAction;
  publishTime?: string;
}

export interface NoticePublishPayload {
  publishAction?: 'PUBLISH' | 'SCHEDULE';
  publishTime?: string;
}

export interface NoticePageQuery {
  current?: number;
  size?: number;
  title?: string;
  noticeType?: NoticeType;
  level?: NoticeLevel;
  status?: NoticeStatus;
  targetType?: NoticeTargetType;
}

export interface NoticeInboxQuery {
  current?: number;
  size?: number;
  title?: string;
  noticeType?: NoticeType;
  level?: NoticeLevel;
  isRead?: number;
  sincePublishTime?: string;
}

export interface TargetDeptOption {
  id: string;
  parentId: string;
  deptName: string;
  status?: number;
  children?: TargetDeptOption[];
}

export interface TargetRoleOption {
  id: string;
  roleName: string;
  roleKey: string;
}

export interface TargetUserOption {
  userId: string;
  username: string;
  nickname: string;
}

export interface SseProbeHandle {
  readonly status: number;
  readonly contentType: string;
  getFrames(): SseEventFrame[];
  getRawText(): string;
  waitForFrame(
    predicate: (frame: SseEventFrame) => boolean,
    timeoutMs?: number,
    message?: string,
  ): Promise<SseEventFrame>;
  waitForClosed(timeoutMs?: number): Promise<void>;
  close(): void;
}

function buildStreamUrl(
  baseUrl: string,
  queryParams?: Record<string, string | number | undefined>,
): string {
  const cleanBase = baseUrl.replace(/\/+$/, '');
  const url = new URL(`${cleanBase}/admin/ext/notice/stream`);
  if (queryParams) {
    for (const [k, v] of Object.entries(queryParams)) {
      if (v !== undefined) {
        url.searchParams.set(k, String(v));
      }
    }
  }
  return url.toString();
}

export class ExtNoticeApiClient {
  private readonly client: SolidApiClient;
  private readonly cleanBaseUrl: string;
  private readonly token: string;
  private readonly tenantId: string;

  /**
   * 构造 ext-notice API 与 SSE 探测客户端。
   *
   * @param client   已鉴权或匿名的 {@link SolidApiClient}
   * @param baseUrl  后端网关/单体基地址
   * @param token    `satoken-admin` 令牌
   * @param tenantId 工作租户 ID（默认 `'0'`）
   */
  constructor(client: SolidApiClient, baseUrl: string, token = '', tenantId = '0') {
    this.client = client;
    this.cleanBaseUrl = baseUrl.replace(/\/+$/, '');
    this.token = token;
    this.tenantId = tenantId;
  }

  /** 管理侧分页查询 */
  async pageNotices(query: NoticePageQuery = {}): Promise<PageResult<ExtNoticeVO>> {
    return this.client.call<PageResult<ExtNoticeVO>>('GET', '/admin/ext/notice/page', {
      params: { current: 1, size: 10, ...query },
    });
  }

  /** 管理侧详情查询 */
  async getNoticeDetail(id: string): Promise<ExtNoticeVO> {
    return this.client.call<ExtNoticeVO>('GET', `/admin/ext/notice/${encodeURIComponent(id)}`);
  }

  /** 管理侧新增通知（返回字符串主键） */
  async createNotice(payload: NoticeSavePayload): Promise<string> {
    return this.client.call<string>('POST', '/admin/ext/notice', { data: payload });
  }

  /** 管理侧新增预期命中业务错误码 */
  async createNoticeExpectBizError(
    payload: NoticeSavePayload,
    expectedCodes: number[],
  ): Promise<number> {
    const envelope = await this.client.callExpectBizError(
      'POST',
      '/admin/ext/notice',
      expectedCodes,
      {
        data: payload,
      },
    );
    return envelope.code;
  }

  /** 管理侧编辑通知 */
  async updateNotice(id: string, payload: NoticeSavePayload): Promise<void> {
    await this.client.call<void>('PUT', `/admin/ext/notice/${encodeURIComponent(id)}`, {
      data: payload,
    });
  }

  /** 管理侧立即或定时发布 */
  async publishNotice(id: string, payload: NoticePublishPayload = {}): Promise<void> {
    await this.client.call<void>('PUT', `/admin/ext/notice/${encodeURIComponent(id)}/publish`, {
      data: payload,
    });
  }

  /** 管理侧发布预期命中业务错误码 */
  async publishNoticeExpectBizError(
    id: string,
    expectedCodes: number[],
    payload: NoticePublishPayload = {},
  ): Promise<number> {
    const envelope = await this.client.callExpectBizError(
      'PUT',
      `/admin/ext/notice/${encodeURIComponent(id)}/publish`,
      expectedCodes,
      { data: payload },
    );
    return envelope.code;
  }

  /** 取消定时退回草稿 */
  async cancelSchedule(id: string): Promise<void> {
    await this.client.call<void>(
      'PUT',
      `/admin/ext/notice/${encodeURIComponent(id)}/cancel-schedule`,
    );
  }

  /** 撤回已发布通知（不可逆） */
  async revokeNotice(id: string): Promise<void> {
    await this.client.call<void>('PUT', `/admin/ext/notice/${encodeURIComponent(id)}/revoke`);
  }

  /** 批量/单条逻辑删除（仅草稿或已撤回） */
  async deleteNotices(ids: string[]): Promise<void> {
    const joined = ids.map((id) => encodeURIComponent(id)).join(',');
    await this.client.call<void>('DELETE', `/admin/ext/notice/${joined}`);
  }

  /** 查询通知回执明细 */
  async pageReceipts(
    id: string,
    query: { current?: number; size?: number; isRead?: number } = {},
  ): Promise<PageResult<NoticeReceiptVO>> {
    return this.client.call<PageResult<NoticeReceiptVO>>(
      'GET',
      `/admin/ext/notice/${encodeURIComponent(id)}/receipts/page`,
      { params: { current: 1, size: 10, ...query } },
    );
  }

  /** 目标只读部门选项 */
  async listTargetDepts(): Promise<TargetDeptOption[]> {
    return this.client.call<TargetDeptOption[]>('GET', '/admin/ext/notice/targets/depts');
  }

  /** 目标只读角色选项 */
  async listTargetRoles(): Promise<TargetRoleOption[]> {
    return this.client.call<TargetRoleOption[]>('GET', '/admin/ext/notice/targets/roles');
  }

  /** 目标只读在职用户选项 */
  async listTargetUsers(keyword?: string): Promise<TargetUserOption[]> {
    return this.client.call<TargetUserOption[]>('GET', '/admin/ext/notice/targets/users', {
      params: { keyword },
    });
  }

  /** 个人收件箱分页查询 */
  async pageInbox(query: NoticeInboxQuery = {}): Promise<PageResult<NoticeInboxVO>> {
    return this.client.call<PageResult<NoticeInboxVO>>('GET', '/admin/ext/notice/inbox/page', {
      params: { current: 1, size: 10, ...query },
    });
  }

  /** 个人顶栏最近通知 */
  async listRecentInbox(limit = 8): Promise<NoticeInboxVO[]> {
    return this.client.call<NoticeInboxVO[]>('GET', '/admin/ext/notice/inbox/recent', {
      params: { limit },
    });
  }

  /** 个人收件箱查看单条详情（触发惰性已读） */
  async getInboxDetail(id: string): Promise<NoticeInboxVO> {
    return this.client.call<NoticeInboxVO>(
      'GET',
      `/admin/ext/notice/inbox/${encodeURIComponent(id)}`,
    );
  }

  /** 个人未读数 */
  async getUnreadCount(): Promise<number> {
    const raw = await this.client.call<number | string>('GET', '/admin/ext/notice/unread-count');
    return Number(raw ?? 0);
  }

  /** 单条标记已读 */
  async markRead(id: string): Promise<void> {
    await this.client.call<void>('PUT', `/admin/ext/notice/inbox/${encodeURIComponent(id)}/read`);
  }

  /** 全部已读 */
  async markAllRead(): Promise<void> {
    await this.client.call<void>('PUT', '/admin/ext/notice/inbox/read-all');
  }

  /** 个人隐藏（不伪造已读） */
  async hideInboxNotice(id: string): Promise<void> {
    await this.client.call<void>('PUT', `/admin/ext/notice/inbox/${encodeURIComponent(id)}/hide`);
  }

  /** 个人收件箱元组游标增量同步（按 `publish_time ASC, id ASC` 升序返回，含已隐藏条目） */
  async syncInbox(params: {
    sincePublishTime?: string;
    afterNoticeId?: string | number;
    limit?: number;
  } = {}): Promise<NoticeInboxSyncVO> {
    return this.client.call<NoticeInboxSyncVO>('GET', '/admin/ext/notice/inbox/sync', {
      params,
    });
  }

  /** 个人收件箱增量游标同步负向校验（如 `111010` 非法游标） */
  async syncInboxExpectBizError(
    params: {
      sincePublishTime?: string;
      afterNoticeId?: string | number;
      limit?: number;
    },
    expectedCodes: number[],
  ): Promise<number> {
    const envelope = await this.client.callExpectBizError(
      'GET',
      '/admin/ext/notice/inbox/sync',
      expectedCodes,
      { params },
    );
    return envelope.code;
  }

  /** 查询个人通知免打扰与静音偏好 */
  async getPreferences(): Promise<NoticeUserPrefVO> {
    return this.client.call<NoticeUserPrefVO>('GET', '/admin/ext/notice/preferences');
  }

  /** 保存个人通知免打扰与静音偏好 */
  async updatePreferences(payload: NoticeUserPrefUpdatePayload): Promise<NoticeUserPrefVO> {
    return this.client.call<NoticeUserPrefVO>('PUT', '/admin/ext/notice/preferences', {
      data: payload,
    });
  }

  /** 保存个人通知偏好负向校验（如 `111011` 非法配置） */
  async updatePreferencesExpectBizError(
    payload: NoticeUserPrefUpdatePayload | Record<string, unknown>,
    expectedCodes: number[],
  ): Promise<number> {
    const envelope = await this.client.callExpectBizError(
      'PUT',
      '/admin/ext/notice/preferences',
      expectedCodes,
      { data: payload },
    );
    return envelope.code;
  }

  /** 原始 HTTP 探针（核验 403 / 404 / 111005 / 111007 / 111009） */
  async probeRaw(
    method: 'GET' | 'POST' | 'PUT' | 'DELETE',
    endpoint: string,
    options: { data?: unknown; params?: Record<string, string | number | boolean | undefined> } = {},
  ): Promise<{ status: number; code?: number; msg?: string; bodyText: string }> {
    const resp = await this.client.fetchRaw(method, endpoint, options);
    const bodyText = await resp.text();
    let parsed: { code?: number; msg?: string } = {};
    try {
      parsed = JSON.parse(bodyText) as { code?: number; msg?: string };
    } catch {
      parsed = {};
    }
    return {
      status: resp.status(),
      code: parsed.code,
      msg: parsed.msg,
      bodyText,
    };
  }

  /** 探测 SSE 端点拦截/拒绝响应（不长驻连接，超时自动中止） */
  async probeSseRejection(options: {
    queryParams?: Record<string, string | number | undefined>;
    timeoutMs?: number;
  } = {}): Promise<{ status: number; code?: number; msg?: string; bodyText: string }> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? 8_000);
    const headers: Record<string, string> = {
      Accept: 'text/event-stream',
      'X-Tenant-Id': this.tenantId,
    };
    if (this.token) {
      headers['satoken-admin'] = this.token;
    }

    try {
      const resp = await fetch(buildStreamUrl(this.cleanBaseUrl, options.queryParams), {
        method: 'GET',
        headers,
        signal: controller.signal,
      });
      const bodyText = await resp.text();
      let parsed: { code?: number; msg?: string } = {};
      try {
        parsed = JSON.parse(bodyText) as { code?: number; msg?: string };
      } catch {
        parsed = {};
      }
      return {
        status: resp.status,
        code: parsed.code,
        msg: parsed.msg,
        bodyText,
      };
    } finally {
      clearTimeout(timer);
      controller.abort();
    }
  }

  /**
   * 通过标准 `fetch + ReadableStream` 建立 Header 鉴权长连接 SSE 探针（零 Query Token），
   * 支持实时帧捕获、断线观测与确定性中止回收。
   */
  async openSseStreamProbe(options: { timeoutMs?: number } = {}): Promise<SseProbeHandle> {
    const controller = new AbortController();
    const headers: Record<string, string> = {
      Accept: 'text/event-stream',
      'Cache-Control': 'no-cache',
      'X-Tenant-Id': this.tenantId,
    };
    if (this.token) {
      headers['satoken-admin'] = this.token;
    }

    const connectTimer = setTimeout(() => controller.abort(), options.timeoutMs ?? 15_000);
    let resp: Response;
    try {
      resp = await fetch(buildStreamUrl(this.cleanBaseUrl), {
        method: 'GET',
        headers,
        signal: controller.signal,
      });
    } finally {
      clearTimeout(connectTimer);
    }

    const contentType = resp.headers.get('content-type') || '';
    if (!resp.ok || !resp.body) {
      const bodyText = await resp.text().catch(() => '');
      throw new Error(
        `SSE 建连失败 (HTTP ${resp.status}, content-type=${contentType}): ${bodyText.slice(0, 300)}`,
      );
    }

    const reader = resp.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let closed = false;
    let streamError: unknown = null;

    const pumpPromise = (async () => {
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) {
            break;
          }
          if (value) {
            buffer += decoder.decode(value, { stream: true });
          }
        }
      } catch (err) {
        if (!controller.signal.aborted) {
          streamError = err;
        }
      } finally {
        closed = true;
      }
    })();

    return {
      status: resp.status,
      contentType,
      getFrames: () => parseSseEventFrames(buffer),
      getRawText: () => buffer,
      waitForFrame: async (predicate, timeoutMs = 15_000, message = '等待 SSE 事件帧超时') => {
        const deadline = Date.now() + timeoutMs;
        while (Date.now() < deadline) {
          const matched = parseSseEventFrames(buffer).find(predicate);
          if (matched) {
            return matched;
          }
          if (closed) {
            throw new Error(
              `${message}: SSE 流已提前关闭 (error=${String(streamError ?? 'none')}, raw=${buffer.slice(0, 300)})`,
            );
          }
          await new Promise((resolve) => setTimeout(resolve, 150));
        }
        throw new Error(`${message}: raw=${buffer.slice(0, 400)}`);
      },
      waitForClosed: async (timeoutMs = 15_000) => {
        const deadline = Date.now() + timeoutMs;
        while (Date.now() < deadline) {
          if (closed) {
            return;
          }
          await new Promise((resolve) => setTimeout(resolve, 150));
        }
        throw new Error(`等待 SSE 流断连关闭超时 (${timeoutMs}ms)`);
      },
      close: () => {
        controller.abort();
        void pumpPromise.catch(() => {});
      },
    };
  }
}
