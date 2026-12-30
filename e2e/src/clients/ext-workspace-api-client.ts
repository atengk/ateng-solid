import type { PageResult, ResultEnvelope, SolidApiClient } from './api-client';

/**
 * `ext-workspace` 个人效率工作空间、脱敏同事通讯录与多源并发全局检索强类型 API 客户端
 * （覆盖 `/admin/ext/workspace/{sync,directory,search}/**`）。
 *
 * @author Ateng
 * @since 2026-12-30
 */

export type WorkspaceEntityType = 'NOTE' | 'TODO' | 'SNIPPET';
export type WorkspaceSyncAction = 'UPSERT' | 'DELETE';
export type WorkspaceSyncResultStatus = 'APPLIED' | 'CONFLICT' | 'STALE_IGNORED' | 'REJECTED';

export interface WorkspaceSyncPushItemInput {
  entityType: WorkspaceEntityType;
  action: WorkspaceSyncAction;
  id?: string | null;
  clientUid: string;
  baseVersion?: number | null;
  clientUpdatedAt: string;
  title?: string;
  content?: string;
  pinned?: boolean;
  tags?: string[];
  description?: string | null;
  status?: 'TODO' | 'DOING' | 'DONE';
  priority?: 'LOW' | 'MEDIUM' | 'HIGH';
  dueTime?: string | null;
  sortOrder?: number;
  completedTime?: string | null;
  shortcut?: string | null;
  category?: string | null;
  useCount?: number;
}

export interface WorkspaceSyncChangeVO {
  entityType: WorkspaceEntityType;
  id: string;
  clientUid: string;
  version: number;
  syncSeq: string | number;
  deleted: boolean;
  deletedAt?: string | null;
  clientUpdatedAt?: string | null;
  updatedAt?: string | null;
  note?: {
    title: string;
    content: string;
    pinned: boolean;
    tags?: string[];
  } | null;
  todo?: {
    title: string;
    description?: string | null;
    status: string;
    priority: string;
    dueTime?: string | null;
    sortOrder?: number;
    completedTime?: string | null;
  } | null;
  snippet?: {
    title: string;
    shortcut?: string | null;
    category?: string | null;
    content: string;
    useCount?: number;
  } | null;
}

export interface WorkspaceSyncPushItemResultVO {
  clientUid: string;
  entityType: string;
  status: WorkspaceSyncResultStatus;
  errorCode?: number | null;
  errorMessage?: string | null;
  id?: string | null;
  version?: number | null;
  syncSeq?: string | number | null;
  serverDeleted?: boolean | null;
  serverRecord?: WorkspaceSyncChangeVO | null;
}

export interface WorkspaceSyncPushVO {
  latestCursor: string | number;
  results: WorkspaceSyncPushItemResultVO[];
}

export interface WorkspaceSyncPullVO {
  nextCursor: string | number;
  latestCursor: string | number;
  hasMore: boolean;
  changes: WorkspaceSyncChangeVO[];
}

export interface WorkspaceDeptOptionVO {
  id: string;
  parentId: string;
  deptName: string;
  children?: WorkspaceDeptOptionVO[];
}

export interface WorkspaceColleagueCardVO {
  userId: string;
  username: string;
  nickname: string;
  avatar?: string | null;
  gender?: string | null;
  deptId?: string | null;
  deptName?: string | null;
  postNames?: string[];
  phone?: string | null;
  email?: string | null;
}

export interface WorkspaceGlobalSearchHitVO {
  category: string;
  id: string;
  title: string;
  subtitle?: string | null;
  badge?: string | null;
  bizUrl?: string | null;
  updatedAt?: string | null;
}

export interface WorkspaceSearchGroupVO {
  category: string;
  order: number;
  hits: WorkspaceGlobalSearchHitVO[];
}

export interface WorkspaceGlobalSearchVO {
  keyword: string;
  totalHits: number;
  groups: WorkspaceSearchGroupVO[];
  degradedCategories: string[];
}

export class ExtWorkspaceApiClient {
  private readonly client: SolidApiClient;

  constructor(client: SolidApiClient) {
    this.client = client;
  }

  async pullSync(request?: { cursor?: number | string; limit?: number }): Promise<WorkspaceSyncPullVO> {
    return this.client.call<WorkspaceSyncPullVO>('POST', '/admin/ext/workspace/sync/pull', {
      data: request ?? { cursor: 0, limit: 100 },
    });
  }

  async pullSyncExpectError(
    request: { cursor?: number | string; limit?: number },
    expectedCodes: number[],
  ): Promise<ResultEnvelope<unknown>> {
    return this.client.callExpectBizError('POST', '/admin/ext/workspace/sync/pull', expectedCodes, {
      data: request,
    });
  }

  async pushSync(items: WorkspaceSyncPushItemInput[]): Promise<WorkspaceSyncPushVO> {
    return this.client.call<WorkspaceSyncPushVO>('POST', '/admin/ext/workspace/sync/push', {
      data: { items },
    });
  }

  async pushSyncExpectError(
    items: WorkspaceSyncPushItemInput[],
    expectedCodes: number[],
  ): Promise<ResultEnvelope<unknown>> {
    return this.client.callExpectBizError('POST', '/admin/ext/workspace/sync/push', expectedCodes, {
      data: { items },
    });
  }

  async listDepts(): Promise<WorkspaceDeptOptionVO[]> {
    const data = await this.client.call<WorkspaceDeptOptionVO[]>(
      'GET',
      '/admin/ext/workspace/directory/depts',
    );
    return data ?? [];
  }

  async pageColleagues(query?: {
    deptId?: string;
    keyword?: string;
    current?: number;
    size?: number;
  }): Promise<PageResult<WorkspaceColleagueCardVO>> {
    return this.client.call<PageResult<WorkspaceColleagueCardVO>>(
      'GET',
      '/admin/ext/workspace/directory/colleagues/page',
      {
        params: {
          deptId: query?.deptId,
          keyword: query?.keyword,
          current: query?.current ?? 1,
          size: query?.size ?? 20,
        },
      },
    );
  }

  async getColleagueDetail(userId: string): Promise<WorkspaceColleagueCardVO> {
    return this.client.call<WorkspaceColleagueCardVO>(
      'GET',
      `/admin/ext/workspace/directory/colleagues/${encodeURIComponent(userId)}`,
    );
  }

  async getColleagueDetailExpectError(
    userId: string,
    expectedCodes: number[],
  ): Promise<ResultEnvelope<unknown>> {
    return this.client.callExpectBizError(
      'GET',
      `/admin/ext/workspace/directory/colleagues/${encodeURIComponent(userId)}`,
      expectedCodes,
    );
  }

  async search(params: {
    keyword: string;
    categories?: string[];
    limit?: number;
  }): Promise<WorkspaceGlobalSearchVO> {
    return this.client.call<WorkspaceGlobalSearchVO>('GET', '/admin/ext/workspace/search', {
      params: {
        keyword: params.keyword,
        categories: params.categories?.join(','),
        limit: params.limit,
      },
    });
  }

  async searchExpectError(
    params: { keyword?: string; categories?: string[]; limit?: number },
    expectedCodes: number[],
  ): Promise<ResultEnvelope<unknown>> {
    return this.client.callExpectBizError('GET', '/admin/ext/workspace/search', expectedCodes, {
      params: {
        keyword: params.keyword,
        categories: params.categories?.join(','),
        limit: params.limit,
      },
    });
  }
}
