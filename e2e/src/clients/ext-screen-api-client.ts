import type { PageResult, ResultEnvelope, SolidApiClient } from './api-client';

export type MetricDataShape = 'KPI' | 'SERIES' | 'PIE' | 'GAUGE' | 'RANK' | string;
export type ScreenCardType = 'kpi' | 'line' | 'bar' | 'pie' | 'gauge' | 'rank' | string;

/**
 * `ext-screen` 实时数据大屏管理端（`/admin/ext/screen/**`）与公开投屏端（`/public/ext/screen/**`）
 * 双端 API 及 WebSocket 握手协议探针客户端。
 *
 * @author Ateng
 * @since 2026-12-12
 */

export interface MetricParamDefinition {
  key: string;
  label: string;
  type: string;
  required?: boolean;
  defaultValue?: unknown;
  options?: Array<{ label: string; value: string | number }>;
}

export interface ScreenMetricDefinition {
  metricCode: string;
  name: string;
  group: string;
  description?: string;
  dataShape: MetricDataShape;
  supportedCardTypes: ScreenCardType[];
  minIntervalSeconds: number;
  params: MetricParamDefinition[];
}

export interface ScreenMetricGroupVO {
  group: string;
  metrics: ScreenMetricDefinition[];
}

export interface ScreenCanvasConfig {
  width: number;
  height: number;
  columns: number;
  rowHeight: number;
  gap: number;
  scaleMode: 'fit' | 'width' | 'fill' | string;
  theme: string;
  backgroundColor: string;
  showHeader: boolean;
  subtitle?: string | null;
}

export interface ScreenWidgetVisualConfig {
  unit?: string | null;
  decimals?: number | null;
  accentColor?: string | null;
  colors?: string[] | null;
  smooth?: boolean | null;
  areaStyle?: boolean | null;
  showLegend?: boolean | null;
  maxPoints?: number | null;
  thresholdWarn?: number | null;
  thresholdDanger?: number | null;
  showTrend?: boolean | null;
  showSubtitle?: boolean | null;
  topN?: number | null;
}

export interface ScreenWidgetData {
  title: string;
  cardType: ScreenCardType;
  metricCode: string;
  params: Record<string, unknown>;
  refreshIntervalSec: number;
  visualConfig?: ScreenWidgetVisualConfig;
}

export interface ScreenWidgetConfig {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  minW?: number | null;
  minH?: number | null;
  locked?: boolean;
  data: ScreenWidgetData;
}

export interface ScreenSchema {
  version: number;
  canvas: ScreenCanvasConfig;
  widgets: ScreenWidgetConfig[];
}

export interface ScreenPageItemVO {
  id: string;
  screenName: string;
  screenCode: string;
  description?: string | null;
  status: 'DRAFT' | 'PUBLISHED' | 'OFFLINE' | string;
  canvasWidth: number;
  canvasHeight: number;
  themeCode: string;
  draftVersion: number;
  publishedVersion: number;
  version: number;
  hasUnpublishedChanges: boolean;
  activeShareCount: number;
  onlineViewerCount: number;
  publishedTime?: string | null;
  createTime?: string | null;
  updateTime?: string | null;
}

export interface ScreenDetailVO {
  id: string;
  screenName: string;
  screenCode: string;
  description?: string | null;
  status: 'DRAFT' | 'PUBLISHED' | 'OFFLINE' | string;
  canvasWidth: number;
  canvasHeight: number;
  themeCode: string;
  draftSchema: ScreenSchema;
  publishedSchema: ScreenSchema | null;
  draftVersion: number;
  publishedVersion: number;
  version: number;
  hasUnpublishedChanges: boolean;
  activeShareCount: number;
  onlineViewerCount: number;
  publishedTime?: string | null;
  createTime?: string | null;
  updateTime?: string | null;
}

export interface ScreenRuntimeVO {
  screenId: string;
  screenName: string;
  status: 'DRAFT' | 'PUBLISHED' | 'OFFLINE' | string;
  mode: 'published' | 'draft' | string;
  version: number;
  groupId: string;
  schema: ScreenSchema;
  realtimeEnabled: boolean;
  wsPath: string;
}

export interface ScreenExportVO {
  format: string;
  schemaVersion: number;
  screenName: string;
  screenCode: string;
  description?: string | null;
  exportedAt: string;
  schema: ScreenSchema;
}

export interface ScreenWidgetMetricResultVO {
  widgetKey: string;
  metricCode: string;
  dataShape: MetricDataShape;
  data: unknown;
  sampledAt: string;
  errorMsg?: string | null;
}

export interface ScreenSnapshotVO {
  screenId: string;
  mode: 'published' | 'draft' | string;
  version: number;
  sampledAt: string;
  items: ScreenWidgetMetricResultVO[];
}

export interface ScreenWsTicketVO {
  ticket: string;
  wsPath: string;
  endpointId: string;
  expiresInSeconds: number;
}

export interface ScreenShareVO {
  id: string;
  screenId: string;
  shareName: string;
  tokenPrefix: string;
  passcodeRequired: boolean;
  expireTime?: string | null;
  revoked: boolean;
  lastAccessTime?: string | null;
  onlineCount: number;
  createTime?: string | null;
}

export interface ScreenShareCreatedVO extends ScreenShareVO {
  shareToken: string;
  sharePath: string;
}

export interface PublicScreenMetaVO {
  shareName: string;
  screenName: string;
  passcodeRequired: boolean;
  canvasWidth: number;
  canvasHeight: number;
  themeCode: string;
}

export interface PublicScreenUnlockVO {
  screenId: string;
  screenName: string;
  publishedVersion: number;
  groupId: string;
  schema: ScreenSchema;
  shareAccessToken: string;
  accessExpiresInSeconds: number;
  realtimeEnabled: boolean;
  wsTicket?: string | null;
  wsPath: string;
}

export interface ScreenCreateInput {
  screenName: string;
  screenCode: string;
  description?: string;
  canvasWidth?: number;
  canvasHeight?: number;
  themeCode?: string;
  applyDefaultTemplate?: boolean;
  draftSchema?: ScreenSchema;
}

export interface ScreenUpdateInput {
  screenName: string;
  description?: string;
  canvasWidth?: number;
  canvasHeight?: number;
  themeCode?: string;
  version?: number;
}

export interface ScreenDraftSaveInput {
  draftSchema: ScreenSchema;
  version?: number;
}

export interface ScreenImportInput {
  format?: string;
  screenName?: string;
  screenCode?: string;
  description?: string;
  mode?: 'CREATE' | 'OVERWRITE_DRAFT';
  targetScreenId?: string;
  version?: number;
  schema: ScreenSchema;
}

export interface ScreenShareCreateInput {
  shareName: string;
  passcode?: string;
  expireTime?: string;
}

export interface WsHandshakeProbeResult {
  opened: boolean;
  errored: boolean;
  closed: boolean;
  closeCode?: number;
  closeReason?: string;
}

export interface WsSubscribeProbeResult extends WsHandshakeProbeResult {
  replyRaw: string;
  replyCode?: number;
}

/**
 * 根据 HTTP 基地址与逻辑端点相对路径构建 WebSocket URL（保留 `ticket=` 唯一握手参数）。
 *
 * @param apiBaseUrl HTTP 基地址（如 `http://127.0.0.1:28100`）
 * @param wsPath     WebSocket 路径（如 `/admin/ext/screen/ws`）
 * @param ticket     可选一次性 `rtkt_` 握手短票据
 * @return 完整 WebSocket 连接字符串
 */
export function buildScreenWsUrl(apiBaseUrl: string, wsPath: string, ticket?: string): string {
  const base = apiBaseUrl.replace(/\/+$/, '');
  const wsBase = base.startsWith('https://')
    ? `wss://${base.slice('https://'.length)}`
    : base.startsWith('http://')
      ? `ws://${base.slice('http://'.length)}`
      : base;
  const path = wsPath.startsWith('/') ? wsPath : `/${wsPath}`;
  if (!ticket) {
    return `${wsBase}${path}`;
  }
  return `${wsBase}${path}?ticket=${encodeURIComponent(ticket)}`;
}

/**
 * 探测指定 WebSocket 地址在握手阶段的真实响应（用于验证无票、错端点、过期/重放票据必被拒绝）。
 *
 * @param wsUrl     完整 WebSocket 地址
 * @param timeoutMs 超时毫秒数（默认 5000ms）
 * @return 握手状态观测结果
 */
export async function probeScreenWsHandshake(
  wsUrl: string,
  timeoutMs = 5000,
): Promise<WsHandshakeProbeResult> {
  return new Promise<WsHandshakeProbeResult>((resolve) => {
    const ws = new WebSocket(wsUrl);
    let opened = false;
    let errored = false;
    let closed = false;
    let settled = false;

    const finish = (closeCode?: number, closeReason?: string): void => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timer);
      resolve({ opened, errored, closed, closeCode, closeReason });
    };

    const timer = setTimeout(() => {
      try {
        ws.close();
      } catch {
        // ignore close failure on timeout
      }
      finish();
    }, timeoutMs);

    ws.addEventListener('open', () => {
      // Cloud Gateway WebsocketRoutingFilter 会先返回 101 再拨号下游，需发送心跳并收到后端真实回执才判定握手通过
      try {
        ws.send('ping');
      } catch {
        // ignore send failure on immediate teardown
      }
    });

    ws.addEventListener('message', () => {
      opened = true;
      try {
        ws.close(1000, 'probe');
      } catch {
        // ignore close error
      }
    });

    ws.addEventListener('error', () => {
      errored = true;
    });

    ws.addEventListener('close', (ev) => {
      closed = true;
      finish(ev.code, ev.reason);
    });
  });
}

/**
 * 建立实时 WebSocket 连接后立即发送一次 `$subscribe` 帧，捕获服务端订阅回执（用于验证越权或跨租户群组 Fail-Closed 403）。
 *
 * @param wsUrl     携带合法一次性 `rtkt_` 票据的 WS 地址
 * @param groupId   待尝试订阅的群组标识
 * @param timeoutMs 等待回执超时毫秒数（默认 5000ms）
 * @return 包含连接建立与回执码的探测结果
 */
export async function probeScreenWsSubscribe(
  wsUrl: string,
  groupId: string,
  timeoutMs = 5000,
): Promise<WsSubscribeProbeResult> {
  return new Promise<WsSubscribeProbeResult>((resolve) => {
    const ws = new WebSocket(wsUrl);
    let opened = false;
    let errored = false;
    let closed = false;
    let settled = false;
    let replyRaw = '';
    let replyCode: number | undefined;

    const finish = (closeCode?: number, closeReason?: string): void => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timer);
      try {
        ws.close(1000, 'probe-done');
      } catch {
        // ignore
      }
      resolve({ opened, errored, closed, closeCode, closeReason, replyRaw, replyCode });
    };

    const timer = setTimeout(() => {
      finish();
    }, timeoutMs);

    ws.addEventListener('open', () => {
      opened = true;
      ws.send(
        JSON.stringify({
          id: `probe-sub-${Date.now()}`,
          event: '$subscribe',
          data: { groupId },
        }),
      );
    });

    ws.addEventListener('message', (ev) => {
      const raw = typeof ev.data === 'string' ? ev.data : String(ev.data);
      replyRaw = raw;
      try {
        const parsed = JSON.parse(raw) as { event?: string; data?: { code?: number } };
        if (typeof parsed.data?.code === 'number') {
          replyCode = parsed.data.code;
        }
      } catch {
        // ignore non-json message
      }
      if (typeof replyCode === 'number') {
        finish();
      }
    });

    ws.addEventListener('error', () => {
      errored = true;
    });

    ws.addEventListener('close', (ev) => {
      closed = true;
      finish(ev.code, ev.reason);
    });
  });
}

/**
 * 封装 `ext-screen` 实时数据大屏管理端与公开投屏免登录双端 HTTP/WS 探针操作。
 */
export class ExtScreenApiClient {
  private readonly client: SolidApiClient;

  /**
   * 构造大屏 API 探针客户端实例。
   *
   * @param client 已配置的 {@link SolidApiClient}（管理端携带 token，匿名探针传空 token）
   */
  constructor(client: SolidApiClient) {
    this.client = client;
  }

  /**
   * 返回底层 {@link SolidApiClient} 实例（供读取 `baseUrl` / `token` / `fetchRaw`）。
   *
   * @return 底层 HTTP 客户端
   */
  getRawClient(): SolidApiClient {
    return this.client;
  }

  /**
   * 切换绑定目标工作租户上下文并返回新的客户端实例。
   *
   * @param tenantId 目标租户 ID
   * @return 绑定指定租户后的大屏客户端实例
   */
  withTenant(tenantId: string): ExtScreenApiClient {
    return new ExtScreenApiClient(this.client.withTenant(tenantId));
  }

  // ======================== 管理端大屏治理（/admin/ext/screen/**） ========================

  /**
   * 查询大屏分页列表。
   *
   * @param params 分页及筛选参数
   * @return 大屏分页视图
   */
  async pageScreens(params?: {
    pageNum?: number;
    pageSize?: number;
    screenName?: string;
    screenCode?: string;
    status?: string;
  }): Promise<PageResult<ScreenPageItemVO>> {
    return this.client.call<PageResult<ScreenPageItemVO>>('GET', '/admin/ext/screen/page', {
      params,
    });
  }

  /**
   * 查询静态注册的分组大屏白名单指标目录。
   *
   * @return 分组指标目录集合
   */
  async listMetrics(): Promise<ScreenMetricGroupVO[]> {
    return this.client.call<ScreenMetricGroupVO[]>('GET', '/admin/ext/screen/metrics');
  }

  /**
   * 获取开箱默认大屏预设画布模板。
   *
   * @return 预设画布 Schema
   */
  async getDefaultTemplate(): Promise<ScreenSchema> {
    return this.client.call<ScreenSchema>('GET', '/admin/ext/screen/templates/default');
  }

  /**
   * 查询单张大屏详情（含草稿与已发布双列结构）。
   *
   * @param screenId 大屏主键
   * @return 大屏详情视图
   */
  async getScreenDetail(screenId: string): Promise<ScreenDetailVO> {
    return this.client.call<ScreenDetailVO>(
      'GET',
      `/admin/ext/screen/${encodeURIComponent(screenId)}`,
    );
  }

  /**
   * 新建大屏。
   *
   * @param input 创建请求载荷
   * @return 新建后的大屏详情视图
   */
  async createScreen(input: ScreenCreateInput): Promise<ScreenDetailVO> {
    return this.client.call<ScreenDetailVO>('POST', '/admin/ext/screen', { data: input });
  }

  /**
   * 更新大屏基础元信息。
   *
   * @param screenId 大屏主键
   * @param input    更新请求载荷
   * @return 更新后的大屏详情视图
   */
  async updateScreen(screenId: string, input: ScreenUpdateInput): Promise<ScreenDetailVO> {
    return this.client.call<ScreenDetailVO>(
      'PUT',
      `/admin/ext/screen/${encodeURIComponent(screenId)}`,
      { data: input },
    );
  }

  /**
   * 保存设计器草稿画布结构。
   *
   * @param screenId 大屏主键
   * @param input    草稿保存请求载荷
   * @return 保存后的大屏详情视图
   */
  async saveDraft(screenId: string, input: ScreenDraftSaveInput): Promise<ScreenDetailVO> {
    return this.client.call<ScreenDetailVO>(
      'PUT',
      `/admin/ext/screen/${encodeURIComponent(screenId)}/draft`,
      { data: input },
    );
  }

  /**
   * 放弃未发布的草稿改动并回滚为当前已发布版本。
   *
   * @param screenId 大屏主键
   * @param version  可选乐观锁版本号
   * @return 回滚后的大屏详情视图
   */
  async discardDraft(screenId: string, version?: number): Promise<ScreenDetailVO> {
    return this.client.call<ScreenDetailVO>(
      'POST',
      `/admin/ext/screen/${encodeURIComponent(screenId)}/draft/discard`,
      { data: version !== undefined ? { version } : {} },
    );
  }

  /**
   * 发布当前大屏草稿快照。
   *
   * @param screenId 大屏主键
   * @param version  可选乐观锁版本号
   * @return 发布后的大屏详情视图
   */
  async publishScreen(screenId: string, version?: number): Promise<ScreenDetailVO> {
    return this.client.call<ScreenDetailVO>(
      'POST',
      `/admin/ext/screen/${encodeURIComponent(screenId)}/publish`,
      { data: version !== undefined ? { version } : {} },
    );
  }

  /**
   * 下线已发布大屏。
   *
   * @param screenId 大屏主键
   * @param version  可选乐观锁版本号
   * @return 下线后的大屏详情视图
   */
  async offlineScreen(screenId: string, version?: number): Promise<ScreenDetailVO> {
    return this.client.call<ScreenDetailVO>(
      'POST',
      `/admin/ext/screen/${encodeURIComponent(screenId)}/offline`,
      { data: version !== undefined ? { version } : {} },
    );
  }

  /**
   * 逻辑删除大屏。
   *
   * @param screenId 大屏主键
   */
  async deleteScreen(screenId: string): Promise<void> {
    await this.client.call<void>('DELETE', `/admin/ext/screen/${encodeURIComponent(screenId)}`);
  }

  /**
   * 导出脱敏可移植的大屏 JSON 载体。
   *
   * @param screenId 大屏主键
   * @return 脱敏导出视图
   */
  async exportScreen(screenId: string): Promise<ScreenExportVO> {
    return this.client.call<ScreenExportVO>(
      'GET',
      `/admin/ext/screen/${encodeURIComponent(screenId)}/export`,
    );
  }

  /**
   * 导入脱敏大屏 JSON 载体。
   *
   * @param input 导入请求载荷
   * @return 导入后生成或覆盖的大屏详情视图
   */
  async importScreen(input: ScreenImportInput): Promise<ScreenDetailVO> {
    return this.client.call<ScreenDetailVO>('POST', '/admin/ext/screen/import', { data: input });
  }

  /**
   * 设计器按需指标预览查询。
   *
   * @param payload 单项或批量预览请求载荷
   * @return 卡片指标采集结果数组
   */
  async previewMetrics(payload: {
    widgetKey?: string;
    metricCode?: string;
    params?: Record<string, unknown>;
    items?: Array<{ widgetKey: string; metricCode: string; params?: Record<string, unknown> }>;
  }): Promise<ScreenWidgetMetricResultVO[]> {
    return this.client.call<ScreenWidgetMetricResultVO[]>(
      'POST',
      '/admin/ext/screen/metrics/preview',
      { data: payload },
    );
  }

  /**
   * 获取管理端大屏运行态元数据与画布。
   *
   * @param screenId 大屏主键
   * @param mode     运行模式（`published` | `draft`）
   * @return 管理端运行态视图
   */
  async getAdminRuntime(
    screenId: string,
    mode: 'published' | 'draft' = 'published',
  ): Promise<ScreenRuntimeVO> {
    return this.client.call<ScreenRuntimeVO>(
      'GET',
      `/admin/ext/screen/${encodeURIComponent(screenId)}/runtime`,
      { params: { mode } },
    );
  }

  /**
   * 拉取管理端运行态全屏指标快照（首帧渲染及 `realtime-enabled=false` 降级轮询共用）。
   *
   * @param screenId 大屏主键
   * @param mode     运行模式（`published` | `draft`）
   * @return 整屏指标快照
   */
  async snapshotAdminMetrics(
    screenId: string,
    mode: 'published' | 'draft' = 'published',
  ): Promise<ScreenSnapshotVO> {
    return this.client.call<ScreenSnapshotVO>(
      'POST',
      `/admin/ext/screen/${encodeURIComponent(screenId)}/metrics/snapshot`,
      { params: { mode } },
    );
  }

  /**
   * 为管理端大屏运行态签发 15 秒一次性 WebSocket 握手短票据。
   *
   * @param input 票据请求参数
   * @return 一次性握手短票据视图
   */
  async createAdminWsTicket(input?: {
    screenId?: string;
    mode?: 'published' | 'draft';
  }): Promise<ScreenWsTicketVO> {
    return this.client.call<ScreenWsTicketVO>('POST', '/admin/ext/screen/ws-ticket', {
      data: input ?? {},
    });
  }

  /**
   * 管理端接口预期触发业务错误码（用于校验扩展禁用 `117001`、降级 `117017`、非法 Schema `117006` 等）。
   *
   * @param method        HTTP 方法
   * @param endpoint      接口相对路径
   * @param expectedCodes 允许的预期错误码集合
   * @param options       可选查询参数、请求体与请求头
   * @return 统一响应信封
   */
  async callExpectAdminBizError<T = unknown>(
    method: 'GET' | 'POST' | 'PUT' | 'DELETE',
    endpoint: string,
    expectedCodes: number[],
    options?: {
      params?: Record<string, string | number | boolean | undefined>;
      data?: unknown;
      headers?: Record<string, string>;
    },
  ): Promise<ResultEnvelope<T>> {
    return this.client.callExpectBizError<T>(method, endpoint, expectedCodes, options);
  }

  // ======================== 分享治理（/admin/ext/screen/**/shares**） ========================

  /**
   * 查询大屏关联的投屏分享脱敏列表。
   *
   * @param screenId 大屏主键
   * @return 脱敏分享列表
   */
  async listShares(screenId: string): Promise<ScreenShareVO[]> {
    return this.client.call<ScreenShareVO[]>(
      'GET',
      `/admin/ext/screen/${encodeURIComponent(screenId)}/shares`,
    );
  }

  /**
   * 新建免登录受控投屏分享（仅当次响应包含明文 `shareToken` 与 `sharePath`）。
   *
   * @param screenId 大屏主键
   * @param input    分享创建请求参数
   * @return 含一次性明文链接的分享创建响应视图
   */
  async createShare(
    screenId: string,
    input: ScreenShareCreateInput,
  ): Promise<ScreenShareCreatedVO> {
    return this.client.call<ScreenShareCreatedVO>(
      'POST',
      `/admin/ext/screen/${encodeURIComponent(screenId)}/shares`,
      { data: input },
    );
  }

  /**
   * 撤销投屏分享并即时踢断在线观众 WS 连接。
   *
   * @param shareId 分享主键
   */
  async revokeShare(shareId: string): Promise<void> {
    await this.client.call<void>(
      'POST',
      `/admin/ext/screen/shares/${encodeURIComponent(shareId)}/revoke`,
    );
  }

  /**
   * 逻辑删除投屏分享记录。
   *
   * @param shareId 分享主键
   */
  async deleteShare(shareId: string): Promise<void> {
    await this.client.call<void>(
      'DELETE',
      `/admin/ext/screen/shares/${encodeURIComponent(shareId)}`,
    );
  }

  // ======================== 公开免登录投屏（/public/ext/screen/**） ========================

  /**
   * 匿名获取公开投屏前置元信息（解锁前绝不返回画布结构或指标内容）。
   *
   * @param shareToken 明文分享令牌（`scr_` 前缀）
   * @param extraHeaders 可选附加请求头（用于验证 Cloud C14/C18 伪造管理员会话零泄露）
   * @return 公开元信息原始文本与 JSON（未走强制 200 解包时方便校验未知键）
   */
  async getPublicMetaRaw(
    shareToken: string,
    extraHeaders?: Record<string, string>,
  ): Promise<{ httpStatus: number; envelope: ResultEnvelope<PublicScreenMetaVO> }> {
    const resp = await this.client.fetchRaw(
      'GET',
      `/public/ext/screen/shares/${encodeURIComponent(shareToken)}/meta`,
      extraHeaders ? { headers: extraHeaders } : undefined,
    );
    const envelope = (await resp.json()) as ResultEnvelope<PublicScreenMetaVO>;
    return { httpStatus: resp.status(), envelope };
  }

  /**
   * 解锁公开免登录投屏分享（无口令静默解锁或口令校验解锁）。
   *
   * @param shareToken 明文分享令牌
   * @param passcode   可选查看口令
   * @return 解锁响应视图（含 `shareAccessToken`、已发布画布与首连 `wsTicket`）
   */
  async unlockPublicShare(shareToken: string, passcode?: string): Promise<PublicScreenUnlockVO> {
    return this.client.call<PublicScreenUnlockVO>(
      'POST',
      `/public/ext/screen/shares/${encodeURIComponent(shareToken)}/unlock`,
      { data: passcode !== undefined ? { passcode } : {} },
    );
  }

  /**
   * 预期公开解锁触发业务错误码（如错误口令 `117013`、5 次失败锁定 `117014`、已撤销 `117011`）。
   *
   * @param shareToken    明文分享令牌
   * @param expectedCodes 预期业务错误码列表
   * @param passcode      尝试提交的口令
   * @return 统一响应信封
   */
  async unlockPublicShareExpectError(
    shareToken: string,
    expectedCodes: number[],
    passcode?: string,
  ): Promise<ResultEnvelope<unknown>> {
    return this.client.callExpectBizError<unknown>(
      'POST',
      `/public/ext/screen/shares/${encodeURIComponent(shareToken)}/unlock`,
      expectedCodes,
      { data: passcode !== undefined ? { passcode } : {} },
    );
  }

  /**
   * 凭只读短票据 `X-Screen-Share-Token` 拉取公开投屏整屏快照。
   *
   * @param shareToken       明文分享令牌
   * @param shareAccessToken 只读访问凭证（`sat_` 前缀）
   * @return 整屏指标快照
   */
  async snapshotPublicMetrics(
    shareToken: string,
    shareAccessToken: string,
  ): Promise<ScreenSnapshotVO> {
    return this.client.call<ScreenSnapshotVO>(
      'POST',
      `/public/ext/screen/shares/${encodeURIComponent(shareToken)}/metrics/snapshot`,
      {
        headers: {
          'X-Screen-Share-Token': shareAccessToken,
        },
      },
    );
  }

  /**
   * 预期公开快照接口触发业务错误码（如分享被撤销后旧 `sat_` 令牌返回 `117015` 或 `117011`）。
   *
   * @param shareToken       明文分享令牌
   * @param shareAccessToken 只读访问凭证
   * @param expectedCodes    预期业务错误码列表
   * @return 统一响应信封
   */
  async snapshotPublicMetricsExpectError(
    shareToken: string,
    shareAccessToken: string,
    expectedCodes: number[],
  ): Promise<ResultEnvelope<unknown>> {
    return this.client.callExpectBizError<unknown>(
      'POST',
      `/public/ext/screen/shares/${encodeURIComponent(shareToken)}/metrics/snapshot`,
      expectedCodes,
      {
        headers: {
          'X-Screen-Share-Token': shareAccessToken,
        },
      },
    );
  }

  /**
   * 凭只读短票据 `X-Screen-Share-Token` 签发或续签公开投屏一次性 WS 握手短票据。
   *
   * @param shareToken       明文分享令牌
   * @param shareAccessToken 只读访问凭证
   * @return 一次性 `rtkt_` WS 短票据
   */
  async createPublicWsTicket(
    shareToken: string,
    shareAccessToken: string,
  ): Promise<ScreenWsTicketVO> {
    return this.client.call<ScreenWsTicketVO>(
      'POST',
      `/public/ext/screen/shares/${encodeURIComponent(shareToken)}/ws-ticket`,
      {
        headers: {
          'X-Screen-Share-Token': shareAccessToken,
        },
      },
    );
  }

  /**
   * 预期公开 WS 票据签发接口触发业务错误码（如 `realtime-enabled=false` 时返回 `117017` 或令牌失效返回 `117015`）。
   *
   * @param shareToken       明文分享令牌
   * @param shareAccessToken 只读访问凭证
   * @param expectedCodes    预期业务错误码列表
   * @return 统一响应信封
   */
  async createPublicWsTicketExpectError(
    shareToken: string,
    shareAccessToken: string,
    expectedCodes: number[],
  ): Promise<ResultEnvelope<unknown>> {
    return this.client.callExpectBizError<unknown>(
      'POST',
      `/public/ext/screen/shares/${encodeURIComponent(shareToken)}/ws-ticket`,
      expectedCodes,
      {
        headers: {
          'X-Screen-Share-Token': shareAccessToken,
        },
      },
    );
  }
}
