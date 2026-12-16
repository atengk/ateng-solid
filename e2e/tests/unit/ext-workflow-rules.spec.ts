import { describe, expect, it } from 'vitest';
import {
  CANONICAL_WIDGET_TYPES,
  EXT_WORKFLOW_CODES,
  EXT_WORKFLOW_MENU_IDS,
  EXT_WORKFLOW_PRESET_KEYS,
  EXT_WORKFLOW_SERVICE_HANDLER_KEY,
  EXT_WORKFLOW_TABLES,
  assertHiddenFieldStripped,
  assertSnowflakeStringIds,
  assertWorkflowExtOffRejected,
  assertWorkflowGraphGeometryPreserved,
  assertWorkflowPresetValid,
  buildDeptLeaderFailFastDefinition,
  buildExpenseForkJoinDefinition,
  buildInvalidWorkflowPayloads,
} from '../../src/core/ext-workflow-rules';

/**
 * `ext-workflow` E2E 纯领域规则、常量完整性与夹具构建器离线单元测试（零 I/O）。
 *
 * @author Ateng
 * @since 2026-12-15
 */

describe('ext-workflow pure E2E rules & fixture builders', () => {
  it('locks 25 module error codes (120001~120025), EMPTY_ASSIGNEE_FAIL_FAST (65018), 7 menu seeds and 8 Flyway tables', () => {
    const codeValues = Object.values(EXT_WORKFLOW_CODES);
    expect(codeValues).toHaveLength(26);
    expect(new Set(codeValues).size).toBe(26);
    expect(EXT_WORKFLOW_CODES.EMPTY_ASSIGNEE_FAIL_FAST).toBe(65018);
    const moduleCodes = codeValues.filter((c) => c !== EXT_WORKFLOW_CODES.EMPTY_ASSIGNEE_FAIL_FAST);
    expect(moduleCodes).toHaveLength(25);
    expect(Math.min(...moduleCodes)).toBe(120001);
    expect(Math.max(...moduleCodes)).toBe(120025);
    expect(EXT_WORKFLOW_MENU_IDS).toEqual([
      '59000',
      '59100',
      '59200',
      '59300',
      '59301',
      '59400',
      '59401',
    ]);
    expect(EXT_WORKFLOW_TABLES).toHaveLength(8);
    expect(CANONICAL_WIDGET_TYPES.size).toBe(17);
    expect(EXT_WORKFLOW_PRESET_KEYS.EXPENSE_CLAIM).toBe('preset_expense_claim');
    expect(EXT_WORKFLOW_SERVICE_HANDLER_KEY).toBe('workflow_amount_risk_tag');
  });

  it('enforces strict snowflake string IDs without precision loss', () => {
    expect(() =>
      assertSnowflakeStringIds(
        { id: '1899999999999999999', tenantId: '100', parentId: null },
        ['id', 'tenantId', 'parentId'],
        'instance',
      ),
    ).not.toThrow();
    expect(() =>
      assertSnowflakeStringIds({ id: 12345 }, ['id'], 'instance'),
    ).toThrow(/纯数字字符串/);
    expect(() =>
      assertSnowflakeStringIds({ id: 'wf-abc' }, ['id'], 'instance'),
    ).toThrow(/纯数字字符串/);
  });

  it('detects leaked top-level and nested subform HIDDEN fields', () => {
    expect(() =>
      assertHiddenFieldStripped(
        { reason: '差旅', items: [{ desc: '高铁票', lineAmount: 550 }] },
        ['secretNote', 'items.internalCost'],
        'finance view',
      ),
    ).not.toThrow();
    expect(() =>
      assertHiddenFieldStripped(
        { secretNote: 'leak' },
        ['secretNote'],
        'finance view',
      ),
    ).toThrow(/secretNote/);
    expect(() =>
      assertHiddenFieldStripped(
        { items: [{ desc: '高铁票', internalCost: 300 }] },
        ['items.internalCost'],
        'finance view',
      ),
    ).toThrow(/internalCost/);
  });

  it('builds valid fork-join, dept-leader fail-fast and 4 negative definitions', () => {
    const expense = buildExpenseForkJoinDefinition({
      processKey: 'e2e_wf_expense',
      name: '费用报销测试',
      starterRoleId: '1001',
      financeUserIds: ['2001', '2002', '2003'],
      legalUserIds: ['3001', '3002'],
      normalApproverCandidateIds: ['4001'],
    });
    expect(() =>
      assertWorkflowPresetValid({
        presetKey: expense.processKey,
        graph: expense.graph,
        formSchema: expense.formSchema,
      }),
    ).not.toThrow();
    expect(() =>
      assertWorkflowGraphGeometryPreserved(expense.graph, structuredClone(expense.graph), 'roundtrip'),
    ).not.toThrow();

    const drifted = structuredClone(expense.graph);
    drifted.nodes[0]!.properties = { x: 999, y: 999 };
    expect(() =>
      assertWorkflowGraphGeometryPreserved(expense.graph, drifted, 'drifted'),
    ).toThrow(/坐标漂移/);

    const deptLeader = buildDeptLeaderFailFastDefinition({
      processKey: 'e2e_wf_dept',
      name: '部门负责人上溯测试',
    });
    expect(() =>
      assertWorkflowPresetValid({
        presetKey: deptLeader.processKey,
        graph: deptLeader.graph,
        formSchema: deptLeader.formSchema,
      }),
    ).not.toThrow();

    const invalid = buildInvalidWorkflowPayloads();
    expect(invalid.tooManyNodes.graph.nodes.length).toBeGreaterThan(100);
    expect(() =>
      assertWorkflowPresetValid({
        presetKey: invalid.forbiddenWidget.processKey,
        graph: invalid.forbiddenWidget.graph,
        formSchema: invalid.forbiddenWidget.formSchema,
      }),
    ).toThrow(/rich-text/);
    expect(invalid.spelExpression.graph.edges[0]?.spelExpression).toBe('#amount > 100');
    expect(invalid.unknownServiceHandler.graph.nodes[1]?.handlerKey).toBe('unregistered_e2e_handler');
  });

  it('validates ext=off rejected status/code policy cleanly', () => {
    expect(() =>
      assertWorkflowExtOffRejected({ status: 404 }, false, 'monolith off'),
    ).not.toThrow();
    expect(() =>
      assertWorkflowExtOffRejected({ status: 200, code: 120001 }, false, 'biz off'),
    ).not.toThrow();
    expect(() =>
      assertWorkflowExtOffRejected({ status: 401 }, true, 'cloud anon'),
    ).not.toThrow();
    expect(() =>
      assertWorkflowExtOffRejected({ status: 200, code: 200 }, false, 'unexpected open'),
    ).toThrow(/ext=off/);
  });
});
