import type { DataScopeValue } from '../core/org-rbac-rules';

/**
 * 组织架构与 RBAC（部门、岗位、菜单、角色及用户 DataScope）接口类型定义。
 *
 * @author Ateng
 * @since 2026-12-01
 */

/** 部门树节点视图 */
export interface DeptTreeNode {
  /** 部门主键 */
  id: string;
  /** 上级部门主键 */
  parentId: string;
  /** 部门名称 */
  deptName: string;
  /** 显示排序 */
  sort: number;
  /** 状态（0=正常，1=停用） */
  status: number;
  /** 下级部门列表 */
  children?: DeptTreeNode[];
}

/** 部门详情视图 */
export interface DeptDetailResponse {
  /** 部门主键 */
  id: string;
  /** 上级部门主键 */
  parentId: string;
  /** 祖级路径 */
  ancestors?: string;
  /** 部门名称 */
  deptName: string;
  /** 显示排序 */
  sort: number;
  /** 状态（0=正常，1=停用） */
  status: number;
}

/** 部门保存请求体 */
export interface DeptSaveInput {
  /** 部门主键（修改必填） */
  id?: string;
  /** 上级部门主键 */
  parentId: string;
  /** 部门名称 */
  deptName: string;
  /** 显示排序 */
  sort?: number;
  /** 状态（0=正常，1=停用） */
  status?: number;
}

/** 岗位新增/修改请求体 */
export interface PostSaveInput {
  /** 岗位主键（修改必填） */
  id?: string;
  /** 岗位编码 */
  postCode: string;
  /** 岗位名称 */
  postName: string;
  /** 显示排序 */
  sort?: number;
  /** 状态（0=正常，1=停用） */
  status?: number;
  /** 备注说明 */
  remark?: string | null;
}

/** 菜单节点类型（M=目录，C=页面菜单，F=按钮权限） */
export type MenuTypeCode = 'M' | 'C' | 'F';

/** 菜单树节点视图 */
export interface MenuTreeNode {
  /** 菜单主键 */
  id: string;
  /** 上级菜单主键 */
  parentId: string;
  /** 节点类型 */
  menuType: MenuTypeCode;
  /** 显示标题 */
  title: string;
  /** 路由组件名 */
  name?: string | null;
  /** 路由路径或外链地址 */
  path?: string | null;
  /** 前端视图组件路径 */
  component?: string | null;
  /** 权限标识 */
  perms?: string | null;
  /** 菜单图标 */
  icon?: string | null;
  /** 显示排序 */
  sort: number;
  /** 是否仅平台默认租户可见维护 */
  platformOnly?: boolean;
  /** 下级菜单集合 */
  children?: MenuTreeNode[];
}

/** 菜单新增请求体 */
export interface MenuSaveInput {
  /** 上级菜单主键 */
  parentId: string;
  /** 节点类型 */
  menuType: MenuTypeCode;
  /** 菜单名称 */
  title: string;
  /** 路由名称 */
  name?: string;
  /** 路由路径 */
  path?: string;
  /** 视图组件路径 */
  component?: string;
  /** 权限标识 */
  perms?: string;
  /** 图标名称 */
  icon?: string | null;
  /** 显示排序 */
  sort?: number;
}

/** 角色列表项视图 */
export interface RoleItem {
  /** 角色主键 */
  id: string;
  /** 角色名称 */
  roleName: string;
  /** 角色编码 */
  roleKey: string;
  /** 5 级数据权限范围 */
  dataScope: DataScopeValue;
  /** 显示排序 */
  sort: number;
  /** 状态（0=正常，1=停用） */
  status: number;
  /** 是否内置超级管理员角色 */
  builtinSuperAdmin?: boolean;
}

/** 角色保存请求体 */
export interface RoleSaveInput {
  /** 角色主键（修改必填） */
  id?: string;
  /** 角色名称 */
  roleName: string;
  /** 角色编码 */
  roleKey: string;
  /** 显示排序 */
  sort?: number;
  /** 状态（0=正常，1=停用） */
  status?: number;
  /** 菜单树是否父子联动 */
  menuCheckStrictly?: boolean;
  /** 授权菜单主键列表 */
  menuIds: string[];
  /** 备注 */
  remark?: string | null;
}

/** 角色数据权限保存请求体 */
export interface RoleDataScopeInput {
  /** 数据权限范围枚举值（1~5） */
  dataScope: DataScopeValue;
  /** 部门树是否父子联动 */
  deptCheckStrictly?: boolean;
  /** 自定部门主键集合 */
  deptIds?: string[];
}

/** 用户列表项视图 */
export interface UserItem {
  /** 用户主键 */
  id: string;
  /** 登录账号 */
  username: string;
  /** 用户昵称 */
  nickname: string;
  /** 所属部门主键 */
  deptId?: string | null;
  /** 账号状态 */
  status: number;
}

/** 用户详情视图 */
export interface UserDetailResponse extends UserItem {
  /** 关联岗位主键集合 */
  postIds: string[];
  /** 关联角色主键集合 */
  roleIds: string[];
  /** 手机号码 */
  phone?: string | null;
  /** 电子邮箱 */
  email?: string | null;
  /** 性别编码 */
  gender?: string | null;
}

/** 用户轻量化下拉选项 */
export interface UserOptionItem {
  /** 用户主键 */
  userId: string;
  /** 登录账号 */
  username: string;
  /** 用户昵称 */
  nickname: string;
}
