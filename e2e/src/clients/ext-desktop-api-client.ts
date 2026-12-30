import type { PageResult, ResultEnvelope, SolidApiClient } from './api-client';
import type { DesktopProofRequestPayload } from '../core/ext-desktop-rules';

/**
 * `ext-desktop` 跨平台桌面端发版与终端治理强类型 API 客户端：
 * 封装平台版本发布 CRUD（`/admin/ext/desktop/releases/**`）、桌面认证心跳与终端治理
 * （`/admin/ext/desktop/devices/**`）及匿名 Tauri 原生更新清单/防伪远程擦除端点（`/public/ext/desktop/**`）。
 *
 * @author Ateng
 * @since 2026-12-30
 */

export type DesktopChannel = 'stable' | 'beta';
export type DesktopTarget = 'windows' | 'darwin' | 'linux';
export type DesktopArch = 'x86_64' | 'aarch64';
export type DesktopReleaseStatus = 0 | 1;
export type DesktopOsType = 'WINDOWS' | 'MACOS' | 'LINUX';
export type DesktopDeviceTrustStatus = 'ACTIVE' | 'REVOKED' | 'WIPE_PENDING' | 'WIPED';

export interface DesktopReleaseVO {
  id: string;
  channel: DesktopChannel | string;
  target: DesktopTarget | string;
  arch: DesktopArch | string;
  version: string;
  minSupportedVersion?: string | null;
  downloadUrl: string;
  signature: string;
  releaseNotes?: string | null;
  status: DesktopReleaseStatus;
  publishTime?: string | null;
  remark?: string | null;
  createBy?: string | null;
  createTime?: string | null;
  updateBy?: string | null;
  updateTime?: string | null;
}

export interface DesktopReleaseCreateInput {
  channel: DesktopChannel;
  target: DesktopTarget;
  arch: DesktopArch;
  version: string;
  minSupportedVersion?: string | null;
  downloadUrl: string;
  signature: string;
  releaseNotes?: string | null;
  status?: DesktopReleaseStatus;
  remark?: string | null;
}

export interface DesktopReleasePageQuery {
  channel?: DesktopChannel;
  target?: DesktopTarget;
  arch?: DesktopArch;
  status?: DesktopReleaseStatus;
  keyword?: string;
  current?: number;
  size?: number;
}

export interface DesktopUpdatePolicyVO {
  updateType: 'UP_TO_DATE' | 'OPTIONAL' | 'FORCE';
  forceUpdate: boolean;
  latestVersion?: string | null;
  minSupportedVersion?: string | null;
  releaseNotes?: string | null;
  downloadUrl?: string | null;
  publishTime?: string | null;
}

export interface DesktopDeviceHeartbeatInput {
  deviceName?: string;
  osType: DesktopOsType;
  osVersion?: string;
  arch?: DesktopArch;
  appVersion: string;
  channel?: DesktopChannel;
}

export interface DesktopDeviceHeartbeatVO {
  deviceRecordId: string;
  deviceSecret: string | null;
  trustStatus: DesktopDeviceTrustStatus;
  serverTime: string;
  updateType: 'UP_TO_DATE' | 'OPTIONAL' | 'FORCE';
  forceUpdate: boolean;
  latestVersion?: string | null;
  minSupportedVersion?: string | null;
}

export interface DesktopDeviceVO {
  id: string;
  userId: string;
  username: string;
  deviceId: string;
  deviceName?: string | null;
  osType: DesktopOsType | string;
  osVersion?: string | null;
  arch?: string | null;
  appVersion: string;
  channel: DesktopChannel | string;
  trustStatus: DesktopDeviceTrustStatus | string;
  lastIp?: string | null;
  lastHeartbeatTime: string;
  revokeReason?: string | null;
  revokedBy?: string | null;
  revokedTime?: string | null;
  wipeRequestedBy?: string | null;
  wipeRequestedTime?: string | null;
  wipedAt?: string | null;
  currentDevice?: boolean | null;
}

export interface DesktopWipeCheckVO {
  deviceRecordId: string;
  trustStatus: string;
  wipeRequired: boolean;
  revokeReason?: string | null;
}

export interface DesktopWipeAckVO {
  deviceRecordId: string;
  trustStatus: string;
  wipedAt?: string | null;
}

export interface TauriUpdateRawProbe {
  status: number;
  bodyText: string;
  json: unknown;
}

export class ExtDesktopApiClient {
  private readonly client: SolidApiClient;

  constructor(client: SolidApiClient) {
    this.client = client;
  }

  // ==================== 平台桌面版本发布（68100） ====================

  async pageReleases(query: DesktopReleasePageQuery = {}): Promise<PageResult<DesktopReleaseVO>> {
    return this.client.call<PageResult<DesktopReleaseVO>>('GET', '/admin/ext/desktop/releases/page', {
      params: {
        channel: query.channel,
        target: query.target,
        arch: query.arch,
        status: query.status,
        keyword: query.keyword,
        current: query.current ?? 1,
        size: query.size ?? 10,
      },
    });
  }

  async pageReleasesExpectError(
    expectedCodes: number[],
    query: DesktopReleasePageQuery = {},
  ): Promise<ResultEnvelope<unknown>> {
    return this.client.callExpectBizError('GET', '/admin/ext/desktop/releases/page', expectedCodes, {
      params: {
        current: query.current ?? 1,
        size: query.size ?? 10,
      },
    });
  }

  async getReleaseDetail(id: string): Promise<DesktopReleaseVO> {
    return this.client.call<DesktopReleaseVO>(
      'GET',
      `/admin/ext/desktop/releases/${encodeURIComponent(id)}`,
    );
  }

  async createRelease(input: DesktopReleaseCreateInput): Promise<DesktopReleaseVO> {
    return this.client.call<DesktopReleaseVO>('POST', '/admin/ext/desktop/releases', {
      data: input,
    });
  }

  async createReleaseExpectError(
    input: DesktopReleaseCreateInput,
    expectedCodes: number[],
  ): Promise<ResultEnvelope<unknown>> {
    return this.client.callExpectBizError('POST', '/admin/ext/desktop/releases', expectedCodes, {
      data: input,
    });
  }

  async updateReleaseStatus(id: string, status: DesktopReleaseStatus): Promise<DesktopReleaseVO> {
    return this.client.call<DesktopReleaseVO>(
      'PUT',
      `/admin/ext/desktop/releases/${encodeURIComponent(id)}/status`,
      { data: { status } },
    );
  }

  async deleteRelease(id: string): Promise<void> {
    await this.client.call<void>('DELETE', `/admin/ext/desktop/releases/${encodeURIComponent(id)}`);
  }

  async deleteReleaseExpectError(
    id: string,
    expectedCodes: number[],
  ): Promise<ResultEnvelope<unknown>> {
    return this.client.callExpectBizError(
      'DELETE',
      `/admin/ext/desktop/releases/${encodeURIComponent(id)}`,
      expectedCodes,
    );
  }

  // ==================== 公开 Tauri 更新清单与三态策略 ====================

  async fetchTauriUpdateRaw(
    channel: DesktopChannel,
    target: DesktopTarget,
    arch: DesktopArch,
    currentVersion: string,
  ): Promise<TauriUpdateRawProbe> {
    const resp = await this.client.fetchRaw(
      'GET',
      `/public/ext/desktop/updates/${encodeURIComponent(channel)}/${encodeURIComponent(target)}/${encodeURIComponent(arch)}/${encodeURIComponent(currentVersion)}`,
    );
    const bodyText = await resp.text();
    let json: unknown = null;
    if (bodyText.trim().length > 0) {
      try {
        json = JSON.parse(bodyText);
      } catch {
        json = null;
      }
    }
    return {
      status: resp.status(),
      bodyText,
      json,
    };
  }

  async checkUpdatePolicy(
    channel: DesktopChannel,
    target: DesktopTarget,
    arch: DesktopArch,
    currentVersion: string,
  ): Promise<DesktopUpdatePolicyVO> {
    return this.client.call<DesktopUpdatePolicyVO>(
      'GET',
      `/public/ext/desktop/updates/${encodeURIComponent(channel)}/${encodeURIComponent(target)}/${encodeURIComponent(arch)}/${encodeURIComponent(currentVersion)}/policy`,
    );
  }

  // ==================== 认证心跳、个人设备与管理端终端治理（68200） ====================

  async heartbeat(
    input: DesktopDeviceHeartbeatInput,
    headers: { deviceId: string; clientDevice?: string },
  ): Promise<DesktopDeviceHeartbeatVO> {
    return this.client.call<DesktopDeviceHeartbeatVO>('POST', '/admin/ext/desktop/devices/heartbeat', {
      data: input,
      headers: {
        'X-Client-Device': headers.clientDevice ?? 'DESKTOP',
        'X-Device-Id': headers.deviceId,
      },
    });
  }

  async heartbeatExpectError(
    input: DesktopDeviceHeartbeatInput,
    headers: Record<string, string>,
    expectedCodes: number[],
  ): Promise<ResultEnvelope<unknown>> {
    return this.client.callExpectBizError(
      'POST',
      '/admin/ext/desktop/devices/heartbeat',
      expectedCodes,
      {
        data: input,
        headers,
      },
    );
  }

  async listMyDevices(deviceId?: string): Promise<DesktopDeviceVO[]> {
    const data = await this.client.call<DesktopDeviceVO[]>('GET', '/admin/ext/desktop/devices/my', {
      headers: deviceId ? { 'X-Device-Id': deviceId } : undefined,
    });
    return data ?? [];
  }

  async wipeMyDeviceExpectError(
    id: string,
    expectedCodes: number[],
    options?: { reason?: string; deviceId?: string },
  ): Promise<ResultEnvelope<unknown>> {
    return this.client.callExpectBizError(
      'POST',
      `/admin/ext/desktop/devices/my/${encodeURIComponent(id)}/wipe`,
      expectedCodes,
      {
        data: options?.reason ? { reason: options.reason } : {},
        headers: options?.deviceId ? { 'X-Device-Id': options.deviceId } : undefined,
      },
    );
  }

  async pageDevices(query?: {
    trustStatus?: DesktopDeviceTrustStatus;
    osType?: DesktopOsType;
    keyword?: string;
    current?: number;
    size?: number;
  }): Promise<PageResult<DesktopDeviceVO>> {
    return this.client.call<PageResult<DesktopDeviceVO>>('GET', '/admin/ext/desktop/devices/page', {
      params: {
        trustStatus: query?.trustStatus,
        osType: query?.osType,
        keyword: query?.keyword,
        current: query?.current ?? 1,
        size: query?.size ?? 10,
      },
    });
  }

  async getDeviceDetail(id: string): Promise<DesktopDeviceVO> {
    return this.client.call<DesktopDeviceVO>(
      'GET',
      `/admin/ext/desktop/devices/${encodeURIComponent(id)}`,
    );
  }

  async wipeDeviceExpectError(
    id: string,
    expectedCodes: number[],
    options?: { reason?: string; deviceId?: string },
  ): Promise<ResultEnvelope<unknown>> {
    return this.client.callExpectBizError(
      'POST',
      `/admin/ext/desktop/devices/${encodeURIComponent(id)}/wipe`,
      expectedCodes,
      {
        data: options?.reason ? { reason: options.reason } : {},
        headers: options?.deviceId ? { 'X-Device-Id': options.deviceId } : undefined,
      },
    );
  }

  // ==================== 匿名防伪远程擦除核验与回执 ====================

  async wipeCheck(payload: DesktopProofRequestPayload): Promise<DesktopWipeCheckVO> {
    return this.client.call<DesktopWipeCheckVO>('POST', '/public/ext/desktop/devices/wipe-check', {
      data: payload,
    });
  }

  async wipeCheckExpectError(
    payload: DesktopProofRequestPayload,
    expectedCodes: number[],
  ): Promise<ResultEnvelope<unknown>> {
    return this.client.callExpectBizError(
      'POST',
      '/public/ext/desktop/devices/wipe-check',
      expectedCodes,
      { data: payload },
    );
  }

  async wipeAck(payload: DesktopProofRequestPayload): Promise<DesktopWipeAckVO> {
    return this.client.call<DesktopWipeAckVO>('POST', '/public/ext/desktop/devices/wipe-ack', {
      data: payload,
    });
  }

  async wipeAckExpectError(
    payload: DesktopProofRequestPayload,
    expectedCodes: number[],
  ): Promise<ResultEnvelope<unknown>> {
    return this.client.callExpectBizError(
      'POST',
      '/public/ext/desktop/devices/wipe-ack',
      expectedCodes,
      { data: payload },
    );
  }
}
