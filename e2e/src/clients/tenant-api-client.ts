import { assertProtectedAccountSafe, assertTestPrefix } from '../core/guards';
import type { SolidApiClient } from './api-client';

/**
 * 强类型多租户治理（`/admin/system/tenant*`）接口客户端扩展：封装套餐创建/裁剪预览、租户 4 步初始化、启停、过期编辑与安全删除。
 *
 * @author Ateng
 * @since 2026-12-01
 */

export interface TenantOptionResponse {
  id: string;
  tenantCode: string;
  tenantName: string;
}

export interface CreateTenantInput {
  tenantCode: string;
  tenantName: string;
  packageId: string;
  accountCount: number;
  expireTime?: string | null;
  status?: number;
  remark?: string;
  adminUsername: string;
  adminPassword: string;
}

export interface CreateTenantResponse {
  tenantId: string;
  tenantCode: string;
  tenantName: string;
  adminUsername: string;
}

export interface UpdateTenantInput {
  id: string;
  tenantCode?: string;
  tenantName: string;
  packageId?: string | null;
  accountCount?: number;
  expireTime?: string | null;
  status?: number;
  remark?: string;
}

export interface TenantPackageSaveInput {
  id?: string;
  packageName: string;
  menuCheckStrictly?: boolean;
  status?: number;
  remark?: string;
  menuIds: string[];
}

export interface TenantPackageShrinkPreviewResponse {
  removedMenuIds: string[];
  removedMenuTitles: string[];
  affectedTenantCount: number;
  affectedTenants: Array<{
    id: string;
    tenantCode: string;
    tenantName: string;
  }>;
}

export class TenantGovernanceApi {
  private readonly client: SolidApiClient;

  /**
   * 基于核心 {@link SolidApiClient} 构造多租户治理客户端。
   *
   * @param client 已认证平台超管客户端
   */
  constructor(client: SolidApiClient) {
    this.client = client;
  }

  /**
   * 获取活跃可切换租户下拉选项列表。
   *
   * @return 活跃租户选项集合
   */
  async listTenantOptions(): Promise<TenantOptionResponse[]> {
    const data = await this.client.call<TenantOptionResponse[]>('GET', '/admin/system/tenant/options');
    return data ?? [];
  }

  /**
   * 创建带 `e2e_` 前缀的测试租户套餐。
   *
   * @param input 套餐创建参数与菜单集合
   * @return 新创建套餐主键 ID
   */
  async createTestPackage(input: TenantPackageSaveInput): Promise<string> {
    assertTestPrefix(input.packageName);
    return this.client.call<string>('POST', '/admin/system/tenant-package', {
      data: {
        packageName: input.packageName,
        menuCheckStrictly: input.menuCheckStrictly ?? true,
        status: input.status ?? 0,
        remark: input.remark,
        menuIds: input.menuIds,
      },
    });
  }

  /**
   * 修改带 `e2e_` 前缀的测试租户套餐（含扩展菜单动态授权/回收）。
   *
   * @param input 套餐主键、名称与最新菜单 ID 集合
   */
  async updateTestPackage(input: TenantPackageSaveInput & { id: string }): Promise<void> {
    assertTestPrefix(input.packageName);
    await this.client.call<void>('PUT', '/admin/system/tenant-package', {
      data: {
        id: input.id,
        packageName: input.packageName,
        menuCheckStrictly: input.menuCheckStrictly ?? true,
        status: input.status ?? 0,
        remark: input.remark,
        menuIds: input.menuIds,
      },
    });
  }

  /**
   * 只读预览缩减套餐菜单的影响范围。
   *
   * @param packageId  目标套餐 ID
   * @param newMenuIds 调整后的新菜单 ID 集合
   * @return 将被移除的菜单与受影响在用租户摘要
   */
  async previewPackageShrink(
    packageId: string,
    newMenuIds: string[],
  ): Promise<TenantPackageShrinkPreviewResponse> {
    return this.client.call<TenantPackageShrinkPreviewResponse>(
      'POST',
      '/admin/system/tenant-package/shrink-preview',
      {
        data: { packageId, newMenuIds },
      },
    );
  }

  /**
   * 批量删除测试租户套餐。
   *
   * @param ids 待删除套餐 ID 列表
   */
  async deletePackages(ids: string[]): Promise<void> {
    if (ids.length === 0) {
      return;
    }
    await this.client.call<void>(
      'DELETE',
      `/admin/system/tenant-package/${ids.map(encodeURIComponent).join(',')}`,
    );
  }

  /**
   * 创建带 `e2e_` 前缀的测试租户（触发后端 4 步原子初始化）。
   *
   * @param input 租户基本配置、配额、有效期与初始租户管理员凭据
   * @return 创建结果（含生成租户 ID 与初始管理员用户名）
   */
  async createTestTenant(input: CreateTenantInput): Promise<CreateTenantResponse> {
    assertTestPrefix(input.tenantCode);
    assertTestPrefix(input.tenantName);
    assertTestPrefix(input.adminUsername);
    assertProtectedAccountSafe({
      tenantCode: input.tenantCode,
      username: input.adminUsername,
    });
    return this.client.call<CreateTenantResponse>('POST', '/admin/system/tenant', {
      data: {
        tenantCode: input.tenantCode,
        tenantName: input.tenantName,
        packageId: input.packageId,
        accountCount: input.accountCount,
        expireTime: input.expireTime ?? null,
        status: input.status ?? 0,
        remark: input.remark,
        adminUsername: input.adminUsername,
        adminPassword: input.adminPassword,
      },
    });
  }

  /**
   * 修改测试租户信息（含有效期/套餐/配额调整；物理阻断修改内置 `0` 号租户状态）。
   *
   * @param input 更新载荷
   */
  async updateTestTenant(input: UpdateTenantInput): Promise<void> {
    assertProtectedAccountSafe({
      tenantId: input.id,
      tenantCode: input.tenantCode,
    });
    await this.client.call<void>('PUT', '/admin/system/tenant', {
      data: input,
    });
  }

  /**
   * 切换测试租户启停状态（物理阻断内置 `0` 号租户）。
   *
   * @param tenantId 目标租户 ID
   * @param status   目标状态（`0` 正常 / `1` 停用）
   */
  async updateTestTenantStatus(tenantId: string, status: 0 | 1): Promise<void> {
    assertProtectedAccountSafe({ tenantId });
    await this.client.call<void>('PUT', `/admin/system/tenant/${encodeURIComponent(tenantId)}/status`, {
      data: { status },
    });
  }

  /**
   * 批量删除测试租户（执行前严格校验禁止传入平台租户 `0` 且遵循前缀保护）。
   *
   * @param ids                 待删除租户 ID 列表
   * @param tenantCodesToVerify 对应租户编码列表（用于二次前缀守卫）
   */
  async deleteTestTenants(ids: string[], tenantCodesToVerify: string[]): Promise<void> {
    if (ids.length === 0) {
      return;
    }
    for (const id of ids) {
      assertProtectedAccountSafe({ tenantId: id });
    }
    for (const code of tenantCodesToVerify) {
      assertTestPrefix(code);
      assertProtectedAccountSafe({ tenantCode: code });
    }
    await this.client.call<void>(
      'DELETE',
      `/admin/system/tenant/${ids.map(encodeURIComponent).join(',')}`,
    );
  }
}
