import { assertProtectedAccountSafe, assertTestPrefix } from '../core/guards';
import type { PageResult, ResultEnvelope, SolidApiClient } from './api-client';
import type {
  DeptDetailResponse,
  DeptSaveInput,
  DeptTreeNode,
  MenuSaveInput,
  MenuTreeNode,
  PostSaveInput,
  RoleDataScopeInput,
  RoleItem,
  RoleSaveInput,
  UserDetailResponse,
  UserItem,
  UserOptionItem,
} from './rbac-types';

export type * from './rbac-types';

const MIN_DYNAMIC_SNOWFLAKE_ID = 100_000n;

function assertDynamicSnowflakeId(id: string, resourceName: string): string {
  const trimmed = id.trim();
  if (!/^\d+$/.test(trimmed) || BigInt(trimmed) < MIN_DYNAMIC_SNOWFLAKE_ID) {
    throw new Error(`安全护栏禁止删除非动态测试或种子主键 (${resourceName}): "${id}"`);
  }
  return encodeURIComponent(trimmed);
}

function buildPostPayload(input: PostSaveInput): Record<string, unknown> {
  return {
    postCode: input.postCode,
    postName: input.postName,
    sort: input.sort ?? 1,
    status: input.status ?? 0,
    remark: input.remark ?? null,
  };
}

function buildRolePayload(input: RoleSaveInput): Record<string, unknown> {
  return {
    ...(input.id ? { id: input.id } : {}),
    roleName: input.roleName,
    roleKey: input.roleKey,
    sort: input.sort ?? 1,
    status: input.status ?? 0,
    menuCheckStrictly: input.menuCheckStrictly ?? true,
    menuIds: input.menuIds,
    remark: input.remark ?? null,
  };
}

function buildDataScopePayload(input: RoleDataScopeInput): Record<string, unknown> {
  return {
    dataScope: input.dataScope,
    deptCheckStrictly: input.deptCheckStrictly ?? false,
    deptIds: input.deptIds ?? [],
  };
}

/**
 * 强类型组织架构与 RBAC（部门、岗位、菜单、角色与用户 DataScope）接口客户端扩展：
 * 封装增删改查、防重/越权/自环错误断言与测试资源隔离守卫。
 *
 * @author Ateng
 * @since 2026-12-01
 */
export class RbacApiClient {
  constructor(private readonly client: SolidApiClient) {}

  /**
   * 查询全量或按条件过滤的部门树。
   *
   * @param deptName 可选部门名称过滤关键词
   * @return 部门树列表
   */
  async getDeptTree(deptName?: string): Promise<DeptTreeNode[]> {
    return this.client.call<DeptTreeNode[]>('GET', '/admin/system/dept/tree', {
      params: deptName ? { deptName } : undefined,
    });
  }

  /**
   * 查询单个部门详情。
   *
   * @param id 部门主键
   * @return 部门详情
   */
  async getDeptDetail(id: string): Promise<DeptDetailResponse> {
    return this.client.call<DeptDetailResponse>('GET', `/admin/system/dept/${id}`);
  }

  /**
   * 发起部门修改请求并断言命中预期业务错误码（如自环/下级迁入拦截 {@code 100001}）。
   *
   * @param input         部门修改请求体
   * @param expectedCodes 预期命中的错误码集合
   * @return 错误信封对象
   */
  async updateDeptExpectBizError(
    input: DeptSaveInput & { id: string },
    expectedCodes: number[],
  ): Promise<ResultEnvelope<unknown>> {
    assertTestPrefix(input.deptName);
    return this.client.callExpectBizError('PUT', '/admin/system/dept', expectedCodes, {
      data: {
        id: input.id,
        parentId: input.parentId,
        deptName: input.deptName,
        sort: input.sort ?? 1,
        status: input.status ?? 0,
      },
    });
  }

  /**
   * 新增带 {@code e2e_} 前缀的岗位。
   *
   * @param input 岗位保存参数
   * @return 新建岗位主键
   */
  async createPost(input: PostSaveInput): Promise<string> {
    assertTestPrefix(input.postCode);
    assertTestPrefix(input.postName);
    return this.client.call<string>('POST', '/admin/system/post', {
      data: buildPostPayload(input),
    });
  }

  /**
   * 触发新增岗位并断言返回预期业务错误码（如 {@code @Idempotent} 拦截 {@code 40003}）。
   *
   * @param input         岗位保存参数
   * @param expectedCodes 预期命中的错误码集合
   * @return 错误信封对象
   */
  async createPostExpectBizError(
    input: PostSaveInput,
    expectedCodes: number[],
  ): Promise<ResultEnvelope<unknown>> {
    assertTestPrefix(input.postCode);
    assertTestPrefix(input.postName);
    return this.client.callExpectBizError('POST', '/admin/system/post', expectedCodes, {
      data: buildPostPayload(input),
    });
  }

  /**
   * 批量删除已创建的动态测试岗位（阻断种子主键）。
   *
   * @param ids 待删除岗位主键列表
   */
  async deletePosts(ids: string[]): Promise<void> {
    if (ids.length === 0) {
      return;
    }
    const safeIds = ids.map((id) => assertDynamicSnowflakeId(id, 'sys_post'));
    await this.client.call<unknown>('DELETE', `/admin/system/post/${safeIds.join(',')}`);
  }

  /**
   * 新增带 {@code e2e_} 前缀的测试菜单。
   *
   * @param input 菜单保存参数
   * @return 新建菜单主键
   */
  async createMenu(input: MenuSaveInput): Promise<string> {
    assertTestPrefix(input.title);
    return this.client.call<string>('POST', '/admin/system/menu', {
      data: {
        parentId: input.parentId,
        menuType: input.menuType,
        title: input.title,
        name: input.name ?? '',
        path: input.path ?? '',
        component: input.component ?? '',
        redirect: '',
        perms: input.perms ?? '',
        icon: input.icon ?? '',
        sort: input.sort ?? 99,
        visible: 0,
        status: 0,
        keepAlive: input.menuType === 'C',
        isExternal: false,
        platformOnly: false,
      },
    });
  }

  /**
   * 删除指定动态测试菜单（叶子节点，阻断内置种子主键）。
   *
   * @param id 菜单主键
   */
  async deleteMenu(id: string): Promise<void> {
    const safeId = assertDynamicSnowflakeId(id, 'sys_menu');
    await this.client.call<unknown>('DELETE', `/admin/system/menu/${safeId}`);
  }

  /**
   * 查询平台完整菜单树（菜单管理与租户套餐共用数据源）。
   *
   * @return 系统菜单树集合
   */
  async getMenuTree(): Promise<MenuTreeNode[]> {
    return this.client.call<MenuTreeNode[]>('GET', '/admin/system/menu/tree');
  }

  /**
   * 查询当前可授权菜单树。
   *
   * @return 可授权菜单树集合
   */
  async getRoleGrantableMenuTree(): Promise<MenuTreeNode[]> {
    return this.client.call<MenuTreeNode[]>('GET', '/admin/system/role/menu-tree');
  }

  /**
   * 分页查询角色列表。
   *
   * @param query 可选名称/编码筛选条件
   * @return 角色分页结果
   */
  async pageRoles(query?: { roleName?: string; roleKey?: string }): Promise<PageResult<RoleItem>> {
    return this.client.call<PageResult<RoleItem>>('GET', '/admin/system/role/page', {
      params: {
        current: 1,
        size: 50,
        roleName: query?.roleName,
        roleKey: query?.roleKey,
      },
    });
  }

  /**
   * 发起保留编码或越权新增角色请求并断言命中预期错误码。
   *
   * @param input         角色保存请求
   * @param expectedCodes 预期错误码集合
   * @param options       可选放行保留角色编码检查（仅用于验证 {@code 102004}）
   * @return 错误信封对象
   */
  async createRoleExpectBizError(
    input: RoleSaveInput,
    expectedCodes: number[],
    options?: { allowReservedRoleKey?: boolean },
  ): Promise<ResultEnvelope<unknown>> {
    assertTestPrefix(input.roleName);
    if (!options?.allowReservedRoleKey) {
      assertProtectedAccountSafe({ roleKey: input.roleKey });
    }
    return this.client.callExpectBizError('POST', '/admin/system/role', expectedCodes, {
      data: buildRolePayload(input),
    });
  }

  /**
   * 发起非法、保留编码更新或越权修改角色请求并断言命中预期错误码（如 {@code 102004}/{@code 102007}/{@code 403}）。
   *
   * @param input         角色修改请求
   * @param expectedCodes 预期错误码集合
   * @param options       可选放行内置/保留编码目标检查
   * @return 错误信封对象
   */
  async updateRoleExpectBizError(
    input: RoleSaveInput & { id: string },
    expectedCodes: number[],
    options?: { allowProtectedRoleTarget?: boolean },
  ): Promise<ResultEnvelope<unknown>> {
    if (!options?.allowProtectedRoleTarget) {
      assertProtectedAccountSafe({ roleKey: input.roleKey });
    }
    return this.client.callExpectBizError('PUT', '/admin/system/role', expectedCodes, {
      data: buildRolePayload(input),
    });
  }

  /**
   * 发起角色启停状态变更请求并断言命中保护或越权拦截错误码。
   *
   * @param roleId        目标角色主键
   * @param status        目标状态（0=启用，1=停用）
   * @param expectedCodes 预期错误码集合
   * @return 错误信封对象
   */
  async updateRoleStatusExpectError(
    roleId: string,
    status: number,
    expectedCodes: number[],
  ): Promise<ResultEnvelope<unknown>> {
    return this.client.callExpectBizError(
      'PUT',
      `/admin/system/role/${encodeURIComponent(roleId)}/status`,
      expectedCodes,
      { data: { status } },
    );
  }

  /**
   * 分配角色数据权限范围。
   *
   * @param roleId 角色主键
   * @param input  数据权限配置
   */
  async updateRoleDataScope(roleId: string, input: RoleDataScopeInput): Promise<void> {
    await this.client.call<unknown>('PUT', `/admin/system/role/${encodeURIComponent(roleId)}/data-scope`, {
      data: buildDataScopePayload(input),
    });
  }

  /**
   * 触发内置超管或越权数据权限修改并断言命中预期错误码。
   *
   * @param roleId        角色主键
   * @param input         数据权限配置
   * @param expectedCodes 预期错误码集合
   * @return 错误信封对象
   */
  async updateRoleDataScopeExpectError(
    roleId: string,
    input: RoleDataScopeInput,
    expectedCodes: number[],
  ): Promise<ResultEnvelope<unknown>> {
    return this.client.callExpectBizError(
      'PUT',
      `/admin/system/role/${encodeURIComponent(roleId)}/data-scope`,
      expectedCodes,
      { data: buildDataScopePayload(input) },
    );
  }

  /**
   * 触发角色删除并返回业务/HTTP 错误断言（如内置角色 {@code 102007}）。
   *
   * @param ids           待删除角色主键列表
   * @param expectedCodes 预期错误码集合
   * @param options       可选放行受保护内置角色目标检查
   * @return 错误信封对象
   */
  async deleteRolesExpectError(
    ids: string[],
    expectedCodes: number[],
    options?: { allowProtectedRoleTarget?: boolean },
  ): Promise<ResultEnvelope<unknown>> {
    const targetIds = options?.allowProtectedRoleTarget
      ? ids.map((id) => encodeURIComponent(id))
      : ids.map((id) => assertDynamicSnowflakeId(id, 'sys_role'));
    return this.client.callExpectBizError('DELETE', `/admin/system/role/${targetIds.join(',')}`, expectedCodes);
  }

  /**
   * 分页查询受 {@code @DataScope} 约束的用户列表。
   *
   * @param query 可选筛选条件
   * @return 用户分页结果
   */
  async pageUsers(query?: {
    username?: string;
    deptId?: string;
    current?: number;
    size?: number;
  }): Promise<PageResult<UserItem>> {
    return this.client.call<PageResult<UserItem>>('GET', '/admin/system/user/page', {
      params: {
        current: query?.current ?? 1,
        size: query?.size ?? 50,
        username: query?.username,
        deptId: query?.deptId,
      },
    });
  }

  /**
   * 查询受 {@code @DataScope} 约束的活跃用户下拉选项。
   *
   * @param keyword 可选匹配关键词
   * @return 可见活跃用户下拉选项集合
   */
  async getUserOptions(keyword?: string): Promise<UserOptionItem[]> {
    return this.client.call<UserOptionItem[]>('GET', '/admin/system/user/options', {
      params: keyword ? { keyword } : undefined,
    });
  }

  /**
   * 调整测试用户的角色集合并触发服务端权限缓存失效。
   *
   * @param userId  用户主键
   * @param roleIds 目标角色主键集合
   * @param deptId  可选覆盖部门主键
   */
  async updateUserRoles(userId: string, roleIds: string[], deptId?: string): Promise<void> {
    const detail = await this.client.call<UserDetailResponse>('GET', `/admin/system/user/${userId}`);
    assertTestPrefix(detail.username);
    assertProtectedAccountSafe({ username: detail.username });
    await this.client.call<unknown>('PUT', '/admin/system/user', {
      data: {
        id: detail.id,
        nickname: detail.nickname,
        deptId: deptId ?? detail.deptId ?? null,
        postIds: detail.postIds ?? [],
        roleIds,
        phone: detail.phone ?? '',
        email: detail.email ?? '',
        gender: detail.gender ?? '0',
        status: detail.status,
      },
    });
  }

  /**
   * 按主键查询超管可见但当前 DataScope 不可见的用户详情，断言拒绝（{@code 102001}）。
   *
   * @param id            目标用户主键
   * @param expectedCodes 预期错误码集合
   * @return 错误信封对象
   */
  async getUserDetailExpectError(
    id: string,
    expectedCodes: number[],
  ): Promise<ResultEnvelope<unknown>> {
    return this.client.callExpectBizError('GET', `/admin/system/user/${id}`, expectedCodes);
  }

  /**
   * 发起带测试前缀的新增用户请求并断言提权/越权拦截（如 {@code 403}/{@code 102007}）。
   *
   * @param input         新增用户请求参数
   * @param expectedCodes 预期错误码集合
   * @return 错误信封对象
   */
  async createUserExpectError(
    input: {
      username: string;
      nickname: string;
      password: string;
      deptId: string;
      roleIds: string[];
    },
    expectedCodes: number[],
  ): Promise<ResultEnvelope<unknown>> {
    assertTestPrefix(input.username);
    return this.client.callExpectBizError('POST', '/admin/system/user', expectedCodes, {
      data: {
        username: input.username,
        nickname: input.nickname,
        password: input.password,
        deptId: input.deptId,
        roleIds: input.roleIds,
        postIds: [],
        status: 0,
      },
    });
  }

  /**
   * 对更高权限目标用户发起状态变更并断言越权拦截（{@code 403}）。
   *
   * @param userId        目标用户主键
   * @param status        目标状态（0=启用，1=停用）
   * @param expectedCodes 预期错误码集合
   * @return 错误信封对象
   */
  async updateUserStatusExpectError(
    userId: string,
    status: number,
    expectedCodes: number[],
  ): Promise<ResultEnvelope<unknown>> {
    return this.client.callExpectBizError(
      'PUT',
      `/admin/system/user/${encodeURIComponent(userId)}/status`,
      expectedCodes,
      { data: { status } },
    );
  }
}
