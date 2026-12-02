import { describe, expect, it } from 'vitest';
import {
  buildExpectedAncestors,
  computeExpectedVisibleUsernames,
  DATA_SCOPE_TYPE,
  isCompatibleIconPair,
  isExpectedAncestors,
  toKebabIconName,
} from '../../src/core/org-rbac-rules';

/**
 * 组织架构祖级链、双向菜单图标格式兼容与 5 级 DataScope 并集规则单元测试。
 *
 * @author Ateng
 * @since 2026-12-01
 */
describe('org-rbac-rules 纯逻辑校验', () => {
  it('按父节点 ancestors 正确计算与校验部门移动后的祖级链', () => {
    expect(buildExpectedAncestors(null, '0')).toBe('0');
    expect(buildExpectedAncestors('0', '100')).toBe('0,100');
    expect(buildExpectedAncestors('0,100', '101')).toBe('0,100,101');

    expect(isExpectedAncestors('0,100,201', ['0', '100', '201'])).toBe(true);
    expect(isExpectedAncestors('0,100', ['0', '200'])).toBe(false);
    expect(isExpectedAncestors(null, ['0'])).toBe(false);
  });

  it('兼容双向菜单图标格式（PascalCase、特例 DArrow* 与 ep:kebab / el-icon-）', () => {
    expect(toKebabIconName('OfficeBuilding')).toBe('office-building');
    expect(toKebabIconName('ep:medal')).toBe('medal');
    expect(toKebabIconName('el-icon-UserFilled')).toBe('user-filled');
    expect(toKebabIconName('DArrowLeft')).toBe('d-arrow-left');
    expect(toKebabIconName('DArrowRight')).toBe('d-arrow-right');
    expect(toKebabIconName('DCaret')).toBe('d-caret');

    expect(isCompatibleIconPair('Medal', 'ep:medal')).toBe(true);
    expect(isCompatibleIconPair('OfficeBuilding', 'el-icon-office-building')).toBe(true);
    expect(isCompatibleIconPair('DArrowLeft', 'ep:d-arrow-left')).toBe(true);
    expect(isCompatibleIconPair('Trophy', 'ep:medal')).toBe(false);
    expect(isCompatibleIconPair('', 'ep:medal')).toBe(false);
  });

  it('精确计算 5 级 DataScope 及多角色独立并集放行可见用户集合', () => {
    const depts = [
      { id: '10', ancestors: '0' },
      { id: '11', ancestors: '0,10' },
      { id: '12', ancestors: '0,10' },
      { id: '20', ancestors: '0' },
    ];
    const users = [
      { username: 'u_parent', deptId: '10' },
      { username: 'u_child_a', deptId: '11' },
      { username: 'u_child_b', deptId: '12' },
      { username: 'u_other', deptId: '20' },
    ];

    expect(
      computeExpectedVisibleUsernames({
        actorUsername: 'u_child_a',
        actorDeptId: '11',
        roles: [{ dataScope: DATA_SCOPE_TYPE.ALL }],
        depts,
        users,
      }),
    ).toEqual(['u_parent', 'u_child_a', 'u_child_b', 'u_other']);

    expect(
      computeExpectedVisibleUsernames({
        actorUsername: 'u_child_a',
        actorDeptId: '11',
        roles: [{ dataScope: DATA_SCOPE_TYPE.CUSTOM, customDeptIds: ['12', '20'] }],
        depts,
        users,
      }),
    ).toEqual(['u_child_b', 'u_other']);

    expect(
      computeExpectedVisibleUsernames({
        actorUsername: 'u_parent',
        actorDeptId: '10',
        roles: [{ dataScope: DATA_SCOPE_TYPE.DEPT }],
        depts,
        users,
      }),
    ).toEqual(['u_parent']);

    expect(
      computeExpectedVisibleUsernames({
        actorUsername: 'u_parent',
        actorDeptId: '10',
        roles: [{ dataScope: DATA_SCOPE_TYPE.DEPT_AND_CHILD }],
        depts,
        users,
      }),
    ).toEqual(['u_parent', 'u_child_a', 'u_child_b']);

    expect(
      computeExpectedVisibleUsernames({
        actorUsername: 'u_child_a',
        actorDeptId: '11',
        roles: [{ dataScope: DATA_SCOPE_TYPE.SELF }],
        depts,
        users,
      }),
    ).toEqual(['u_child_a']);

    // 不含本部门的 CUSTOM(20) ∪ SELF 必须放行 u_other 与本人 u_child_a（独立验证 SELF 贡献）
    expect(
      computeExpectedVisibleUsernames({
        actorUsername: 'u_child_a',
        actorDeptId: '11',
        roles: [
          { dataScope: DATA_SCOPE_TYPE.CUSTOM, customDeptIds: ['20'] },
          { dataScope: DATA_SCOPE_TYPE.SELF },
        ],
        depts,
        users,
      }),
    ).toEqual(['u_child_a', 'u_other']);

    // DEPT(11) ∪ CUSTOM(12) 验证跨部门并集放行
    expect(
      computeExpectedVisibleUsernames({
        actorUsername: 'u_child_a',
        actorDeptId: '11',
        roles: [
          { dataScope: DATA_SCOPE_TYPE.DEPT },
          { dataScope: DATA_SCOPE_TYPE.CUSTOM, customDeptIds: ['12'] },
        ],
        depts,
        users,
      }),
    ).toEqual(['u_child_a', 'u_child_b']);
  });
});
