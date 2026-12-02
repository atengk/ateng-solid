import { expect } from '@playwright/test';
import { assertProtectedAccountSafe, assertTestPrefix } from '../core/guards';
import type { PageResult, ResultEnvelope, SolidApiClient } from './api-client';
import type { UserItem } from './rbac-types';

/**
 * 用户脱敏加密检索与 Fesod Excel 导入导出/批注防越权强类型接口客户端。
 *
 * @author Ateng
 * @since 2026-12-01
 */

/** 用户分页列表返回项 */
export interface UserPageItem extends UserItem {
  /** 归属部门名称 */
  deptName?: string | null;
  /** 脱敏手机号码 */
  phone?: string | null;
  /** 脱敏电子邮箱 */
  email?: string | null;
  /** 性别编码 */
  gender?: string | null;
  /** 创建时间 */
  createTime?: string | null;
  /** 是否平台内置超管 */
  builtinSuperAdmin?: boolean;
}

/** 用户分页查询参数 */
export interface UserPageFilter {
  /** 账号或昵称模糊关键字 */
  username?: string;
  /** 完整 11 位明文手机号（精确匹配密文） */
  phone?: string;
  /** 账号状态（0=正常，1=停用） */
  status?: 0 | 1;
  /** 部门主键（含下级） */
  deptId?: string;
  /** 页码 */
  current?: number;
  /** 每页条数 */
  size?: number;
}

/** 用户导出筛选请求参数 */
export interface UserExportFilter {
  /** 指定勾选导出的用户主键集合 */
  ids?: string[];
  /** 账号或昵称模糊关键字 */
  username?: string;
  /** 完整 11 位手机号 */
  phone?: string;
  /** 账号状态 */
  status?: 0 | 1;
  /** 部门主键 */
  deptId?: string;
}

/** Excel 批量导入单行错误明细 */
export interface UserImportErrorItem {
  /** 1-based 物理行号 */
  rowNum: number;
  /** 出错列名 */
  columnName?: string;
  /** 中文错误原因 */
  errorMessage: string;
  /** 单元格原始文本值 */
  rawValue?: string | null;
}

/** Excel 批量导入响应载荷 */
export interface UserImportResult {
  /** 解析数据总行数 */
  totalCount: number;
  /** 实际落库行数 */
  successCount: number;
  /** 校验失败条数 */
  failCount: number;
  /** 错误明细集合 */
  errors: UserImportErrorItem[];
  /** 15 分钟批注下载令牌 */
  feedbackToken?: string | null;
}

/** 新增用户冲突测试入参 */
export interface UserCreateErrorInput {
  /** 登录账号 */
  username: string;
  /** 用户昵称 */
  nickname: string;
  /** 初始密码 */
  password?: string;
  /** 归属部门主键 */
  deptId?: string | null;
  /** 分配角色主键集合 */
  roleIds?: string[];
  /** 手机号码 */
  phone?: string | null;
  /** 电子邮箱 */
  email?: string | null;
}

/** 编辑用户测试入参 */
export interface UserUpdateInput {
  /** 待修改动态用户雪花主键 */
  id: string;
  /** 用户昵称 */
  nickname: string;
  /** 归属部门主键 */
  deptId?: string | null;
  /** 关联岗位主键集合 */
  postIds?: string[];
  /** 分配角色主键集合 */
  roleIds?: string[];
  /** 手机号码 */
  phone?: string | null;
  /** 电子邮箱 */
  email?: string | null;
  /** 性别编码 */
  gender?: string;
  /** 账号状态 */
  status?: 0 | 1;
}

const EXCEL_API_TIMEOUT_MS = 120_000;
const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const MIN_DYNAMIC_SNOWFLAKE_ID = 100_000n;

function assertDynamicUserId(id: string): string {
  const trimmed = id.trim();
  if (!/^\d+$/.test(trimmed) || BigInt(trimmed) < MIN_DYNAMIC_SNOWFLAKE_ID) {
    throw new Error(`安全护栏禁止操作非动态测试用户主键: "${id}"`);
  }
  return trimmed;
}

function buildUserUpdatePayload(input: UserUpdateInput): Record<string, unknown> {
  return {
    id: assertDynamicUserId(input.id),
    nickname: input.nickname,
    deptId: input.deptId ?? null,
    postIds: input.postIds ?? [],
    roleIds: input.roleIds ?? [],
    phone: input.phone ?? null,
    email: input.email ?? null,
    gender: input.gender ?? '0',
    status: input.status ?? 0,
  };
}

export class UserExcelApiClient {
  /**
   * 基于既有 {@link SolidApiClient} 构造用户导入导出及加密检索扩展客户端。
   *
   * @param client 已绑定目标会话或匿名上下文的 {@link SolidApiClient}
   */
  constructor(private readonly client: SolidApiClient) {}

  /**
   * 分页查询用户列表（支持完整 11 位手机号精确盲索引检索）。
   *
   * @param query 分页与筛选参数
   * @return 用户分页结果
   */
  async pageUsers(query: UserPageFilter): Promise<PageResult<UserPageItem>> {
    return this.client.call<PageResult<UserPageItem>>('GET', '/admin/system/user/page', {
      params: {
        current: query.current ?? 1,
        size: query.size ?? 50,
        username: query.username,
        phone: query.phone,
        status: query.status,
        deptId: query.deptId,
      },
    });
  }

  /**
   * 发起预期触发 `102002`（重复账号/手机/邮箱）的新增用户请求。
   *
   * @param input         新增用户请求体
   * @param expectedCodes 预期命中的错误码集合
   * @return 完整错误信封
   */
  async createUserExpectBizError(
    input: UserCreateErrorInput,
    expectedCodes: number[],
  ): Promise<ResultEnvelope<unknown>> {
    assertTestPrefix(input.username);
    assertProtectedAccountSafe({ username: input.username });
    return this.client.callExpectBizError('POST', '/admin/system/user', expectedCodes, {
      data: {
        username: input.username,
        nickname: input.nickname,
        password: input.password || undefined,
        deptId: input.deptId ?? null,
        postIds: [],
        roleIds: input.roleIds ?? [],
        phone: input.phone ?? null,
        email: input.email ?? null,
        gender: '0',
        status: 0,
      },
    });
  }

  /**
   * 正常保存动态测试用户联系方式（用于同明文确定性密文对称比对）。
   *
   * @param input 编辑用户请求体
   */
  async updateTestUser(input: UserUpdateInput): Promise<void> {
    await this.client.call<unknown>('PUT', '/admin/system/user', {
      data: buildUserUpdatePayload(input),
    });
  }

  /**
   * 发起预期触发 `102002`（重复手机/邮箱）的编辑用户请求（受动态雪花主键护栏约束）。
   *
   * @param input         编辑用户请求体
   * @param expectedCodes 预期命中的错误码集合
   * @return 完整错误信封
   */
  async updateUserExpectBizError(
    input: UserUpdateInput,
    expectedCodes: number[],
  ): Promise<ResultEnvelope<unknown>> {
    return this.client.callExpectBizError('PUT', '/admin/system/user', expectedCodes, {
      data: buildUserUpdatePayload(input),
    });
  }

  /**
   * 校验未授权/无权限下载导入模板拦截（`401`/`403`）。
   *
   * @param expectedCodes 预期命中的错误码集合
   * @return 完整错误信封
   */
  async downloadTemplateExpectError(expectedCodes: number[]): Promise<ResultEnvelope<unknown>> {
    return this.client.callExpectBizError(
      'GET',
      '/admin/system/user/import/template',
      expectedCodes,
      { timeoutMs: EXCEL_API_TIMEOUT_MS },
    );
  }

  /**
   * 通过 multipart 上传 `.xlsx` 执行整批原子导入并返回原始响应文本与解包结果。
   *
   * @param filename   上传文件名
   * @param fileBuffer 文件字节内容
   * @param mimeType   可选 MIME 类型
   * @return 原始文本与解析信封
   */
  async importUsersRaw(
    filename: string,
    fileBuffer: Buffer,
    mimeType = XLSX_MIME,
  ): Promise<{ rawText: string; envelope: ResultEnvelope<UserImportResult> }> {
    const response = await this.client.fetchRaw('POST', '/admin/system/user/import', {
      multipart: {
        file: { name: filename, mimeType, buffer: fileBuffer },
      },
      timeoutMs: EXCEL_API_TIMEOUT_MS,
    });
    expect(response.status(), '批量导入接口预期 HTTP 200').toBe(200);
    const rawText = await response.text();
    return {
      rawText,
      envelope: JSON.parse(rawText) as ResultEnvelope<UserImportResult>,
    };
  }

  /**
   * 上传非法扩展名、缺表头或超 500 行文件并断言命中预期业务错误码（如 `100005`）。
   *
   * @param filename      上传文件名
   * @param fileBuffer    文件字节内容
   * @param expectedCodes 预期命中的业务错误码集合
   * @param mimeType      可选 MIME 类型
   * @return 完整错误信封
   */
  async importUsersExpectError(
    filename: string,
    fileBuffer: Buffer,
    expectedCodes: number[],
    mimeType = XLSX_MIME,
  ): Promise<ResultEnvelope<unknown>> {
    return this.client.callExpectBizError('POST', '/admin/system/user/import', expectedCodes, {
      multipart: {
        file: { name: filename, mimeType, buffer: fileBuffer },
      },
      timeoutMs: EXCEL_API_TIMEOUT_MS,
    });
  }

  /**
   * 校验未授权、跨操作人越权或未知/过期 `feedbackToken` 拦截（`401` / `403` / `404`）。
   *
   * @param feedbackToken 批注访问令牌
   * @param expectedCodes 预期命中的错误码集合
   * @return 完整错误信封
   */
  async downloadFeedbackExpectError(
    feedbackToken: string,
    expectedCodes: number[],
  ): Promise<ResultEnvelope<unknown>> {
    return this.client.callExpectBizError(
      'GET',
      `/admin/system/user/import/feedback/${encodeURIComponent(feedbackToken)}`,
      expectedCodes,
      { timeoutMs: EXCEL_API_TIMEOUT_MS },
    );
  }

  /**
   * 校验未授权调用用户导出接口拦截（`401`）。
   *
   * @param filter        强类型导出筛选条件
   * @param expectedCodes 预期命中的错误码集合
   * @return 完整错误信封
   */
  async exportUsersExpectError(
    filter: UserExportFilter,
    expectedCodes: number[],
  ): Promise<ResultEnvelope<unknown>> {
    return this.client.callExpectBizError('POST', '/admin/system/user/export', expectedCodes, {
      data: filter,
      timeoutMs: EXCEL_API_TIMEOUT_MS,
    });
  }
}
