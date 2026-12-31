import { request as playwrightRequest } from '@playwright/test';
import { SolidApiClient } from '../../src/clients/api-client';
import { ExtWorkflowApiClient } from '../../src/clients/ext-workflow-api-client';
import { RbacApiClient } from '../../src/clients/rbac-api-client';
import {
  EXT_WORKFLOW_CODES,
  type WorkflowDefinitionPayload,
} from '../../src/core/ext-workflow-rules';
import { expect, test } from '../../src/fixtures/test-fixtures';

/**
 * `ext-workflow` 桌面端快捷批量同意与个人常用审批语双态闭环（`@ext-workflow @desktop-collab`）。
 *
 * 覆盖 Spec 13A 审批工作流桌面协同增量契约：
 * 1. `POST /admin/ext/workflow/tasks/batch-approve`：
 *    - 构造 1 条无必填字段待办（`quickApproveAllowed=true`）与 1 条含必填字段待办（`quickApproveAllowed=false`），
 *      同批提交验证逐条独立事务部分成功（`successCount=1, failCount=1`：合法项收敛 `APPROVED` 不被回滚，必填项返 `120026` 留在待办）；
 *    - 提交 21 条互异任务 ID 触发单批 20 条硬上限拦截返 `120027`；
 * 2. `/admin/ext/workflow/phrases`：
 *    - 查询返回 6 条只读内置短语与个人自定义短语列表；
 *    - 完成自定义短语增删改查；
 *    - 另一员工尝试编辑/删除他人自定义短语以及操作不存在主键均拦截返回 `120028`；
 *    - 写满 20 条自定义短语后新增第 21 条触发个人上限拦截返回 `120029`。
 *
 * @author Ateng
 * @since 2026-12-30
 */

const TEST_PASSWORD = 'E2e@WfDesk2026!';

function buildSimpleApprovalDefinition(params: {
  processKey: string;
  name: string;
  approverUserId: string;
  requireAuditMemo: boolean;
}): WorkflowDefinitionPayload {
  return {
    processKey: params.processKey,
    name: params.name,
    category: 'GENERAL',
    policy: {
      fieldPermissionMode: 'REJECT',
      withdrawPolicy: 'ANYTIME_RUNNING',
    },
    formSchema: {
      version: '1.0',
      widgets: [
        {
          id: 'w_reason',
          type: 'input',
          modelKey: 'reason',
          label: '申请事由',
        },
        {
          id: 'w_audit_memo',
          type: 'textarea',
          modelKey: 'auditMemo',
          label: '审批补充意见',
        },
      ],
    },
    fieldPermissions: {
      start: {
        reason: 'EDITABLE',
        auditMemo: 'EDITABLE',
      },
      approve_1: {
        reason: 'READONLY',
        auditMemo: params.requireAuditMemo ? 'REQUIRED' : 'READONLY',
      },
    },
    graph: {
      nodes: [
        {
          nodeId: 'start',
          nodeName: '发起申请',
          nodeType: 'START',
          properties: { x: 120, y: 180, width: 120, height: 60 },
        },
        {
          nodeId: 'approve_1',
          nodeName: '直属审批',
          nodeType: 'USER_TASK',
          signType: 'SINGLE',
          assigneeConfig: {
            type: 'USERS',
            values: [params.approverUserId],
          },
          emptyAssigneePolicy: 'FAIL_FAST',
          properties: { x: 360, y: 180, width: 160, height: 64 },
        },
        {
          nodeId: 'end_ok',
          nodeName: '审批通过',
          nodeType: 'END',
          endStatus: 'APPROVED',
          properties: { x: 600, y: 180, width: 120, height: 60 },
        },
      ],
      edges: [
        {
          edgeId: 'e_start_approve',
          sourceNodeId: 'start',
          targetNodeId: 'approve_1',
          properties: {
            pointsList: [
              { x: 180, y: 180 },
              { x: 280, y: 180 },
            ],
          },
        },
        {
          edgeId: 'e_approve_end',
          sourceNodeId: 'approve_1',
          targetNodeId: 'end_ok',
          properties: {
            pointsList: [
              { x: 440, y: 180 },
              { x: 540, y: 180 },
            ],
          },
        },
      ],
    },
  };
}

test.describe('ext-workflow 快捷批量同意与个人常用审批语双态闭环 @ext-workflow @desktop-collab', () => {
  test('贯通独立事务部分成功 120026、超 20 条上限 120027、常用语 CRUD、越权 120028 与 20 条上限 120029', async ({
    e2eConfig,
    targetVariant,
    registerCleanup,
  }) => {
    test.setTimeout(e2eConfig.serverMode === 'cloud' ? 420_000 : 300_000);
    if (!e2eConfig.adminPassword) {
      throw new Error(
        '未解析到超级管理员密码，请配置 E2E_ADMIN_PASSWORD 或本地 application-local.yml 中 super-admin-password',
      );
    }

    const reqCtx = await playwrightRequest.newContext();
    registerCleanup(async () => {
      await reqCtx.dispose();
    });

    const baseApi = new SolidApiClient(reqCtx, e2eConfig.apiBaseUrl);
    const suffix = `${targetVariant === 'admin-web-vben' ? 'vb' : 'aw'}_${Date.now().toString(36)}`;

    const superLogin = await baseApi.login({
      username: e2eConfig.adminUsername,
      password: e2eConfig.adminPassword,
      tenantCode: '000000',
    });
    const superApi = baseApi.withAuth(superLogin.tokenValue, '0');
    const adminWfApi = new ExtWorkflowApiClient(superApi, reqCtx, e2eConfig.apiBaseUrl, {
      token: superLogin.tokenValue,
      tenantId: '0',
    });
    const rbacApi = new RbacApiClient(superApi);

    // 1. 创建 2 名具备发起与审批权限的测试员工（菜单 59000 / 59100 / 59200）
    const depts = await rbacApi.getDeptTree();
    expect(depts.length).toBeGreaterThan(0);
    const rootDeptId = depts[0]!.id;

    const wfRoleId = await superApi.createTestRole({
      roleName: `e2e_wfd_role_${suffix}`,
      roleKey: `e2e_wfd_role_${suffix}`,
      menuIds: ['59000', '59100', '59200'],
    });
    registerCleanup(async () => {
      await superApi.deleteRoles([wfRoleId]).catch(() => {});
    });

    const userAName = `e2e_wfa_${suffix}`;
    const userBName = `e2e_wfb_${suffix}`;
    const userAId = await superApi.createTestUser({
      username: userAName,
      nickname: `审批甲_${suffix}`,
      password: TEST_PASSWORD,
      deptId: rootDeptId,
      roleIds: [wfRoleId],
    });
    registerCleanup(async () => {
      await superApi.deleteUsers([userAId], [userAName]).catch(() => {});
    });

    const userBId = await superApi.createTestUser({
      username: userBName,
      nickname: `审批乙_${suffix}`,
      password: TEST_PASSWORD,
      deptId: rootDeptId,
      roleIds: [wfRoleId],
    });
    registerCleanup(async () => {
      await superApi.deleteUsers([userBId], [userBName]).catch(() => {});
    });

    const loginA = await baseApi.login({
      username: userAName,
      password: TEST_PASSWORD,
      tenantCode: '000000',
    });
    const loginB = await baseApi.login({
      username: userBName,
      password: TEST_PASSWORD,
      tenantCode: '000000',
    });
    const apiA = baseApi.withAuth(loginA.tokenValue, '0');
    const apiB = baseApi.withAuth(loginB.tokenValue, '0');
    const wfApiA = new ExtWorkflowApiClient(apiA, reqCtx, e2eConfig.apiBaseUrl, {
      token: loginA.tokenValue,
      tenantId: '0',
    });
    const wfApiB = new ExtWorkflowApiClient(apiB, reqCtx, e2eConfig.apiBaseUrl, {
      token: loginB.tokenValue,
      tenantId: '0',
    });
    registerCleanup(async () => {
      await apiA.logout().catch(() => {});
      await apiB.logout().catch(() => {});
    });

    // 2. 发布两条极简审批流程（无必填待办 vs 含必填字段待办）
    const okProcessKey = `e2e_quick_ok_${suffix}`;
    const reqProcessKey = `e2e_quick_req_${suffix}`;

    await adminWfApi.saveDraft(
      buildSimpleApprovalDefinition({
        processKey: okProcessKey,
        name: `e2e_无必填快批_${suffix}`,
        approverUserId: userAId,
        requireAuditMemo: false,
      }),
    );
    await adminWfApi.publishDefinition(okProcessKey);
    registerCleanup(async () => {
      await adminWfApi.deleteDefinition(okProcessKey).catch(() => {});
    });

    await adminWfApi.saveDraft(
      buildSimpleApprovalDefinition({
        processKey: reqProcessKey,
        name: `e2e_含必填拦截_${suffix}`,
        approverUserId: userAId,
        requireAuditMemo: true,
      }),
    );
    await adminWfApi.publishDefinition(reqProcessKey);
    registerCleanup(async () => {
      await adminWfApi.deleteDefinition(reqProcessKey).catch(() => {});
    });

    // 3. 发起两条实例并校验 todo/page 的 quickApproveAllowed 标志
    const instOk = await wfApiA.startInstance({
      processKey: okProcessKey,
      title: `e2e_可快批_${suffix}`,
      formData: { reason: '桌面端快捷批量同意验证' },
    });
    const instReq = await wfApiA.startInstance({
      processKey: reqProcessKey,
      title: `e2e_必填拦截_${suffix}`,
      formData: { reason: '含必填审批字段验证' },
    });
    registerCleanup(async () => {
      await adminWfApi.terminateManageInstance(instReq.id, 'E2E 清理未决实例').catch(() => {});
      await adminWfApi.terminateManageInstance(instOk.id, 'E2E 清理未决实例').catch(() => {});
    });

    const todoPage = await wfApiA.pageTodoTasks({ current: 1, size: 50 });
    const taskOk = todoPage.records.find((t) => t.instanceId === instOk.id);
    const taskReq = todoPage.records.find((t) => t.instanceId === instReq.id);
    expect(taskOk, '应命中无必填待办任务').toBeDefined();
    expect(taskReq, '应命中含必填待办任务').toBeDefined();
    expect(taskOk!.quickApproveAllowed, '无必填字段待办 quickApproveAllowed 应为 true').toBe(true);
    expect(taskReq!.quickApproveAllowed, '含必填字段待办 quickApproveAllowed 应为 false').toBe(false);

    // 4. 混合批量同意：断言逐条独立事务部分成功（合法项通过且不回滚，必填项返 120026 留在待办）
    const batchResult = await wfApiA.batchApproveTasks({
      taskIds: [taskOk!.id, taskReq!.id],
      comment: '桌面快捷批量同意测试',
    });
    expect(batchResult.totalCount).toBe(2);
    expect(batchResult.successCount).toBe(1);
    expect(batchResult.failCount).toBe(1);

    const okItem = batchResult.items.find((item) => item.taskId === taskOk!.id);
    const reqItem = batchResult.items.find((item) => item.taskId === taskReq!.id);
    expect(okItem?.success).toBe(true);
    expect(okItem?.code).toBe(200);
    expect(okItem?.instanceStatus).toBe('APPROVED');
    expect(reqItem?.success).toBe(false);
    expect(reqItem?.code).toBe(EXT_WORKFLOW_CODES.BATCH_APPROVE_REQUIRED_FIELD_MISSING);

    // 复核数据库收敛态：instOk 已通过未回滚，instReq 仍 RUNNING 且 taskReq 留在待办
    const okDetailAfter = await wfApiA.getInstanceDetail(instOk.id);
    expect(okDetailAfter.instance.status).toBe('APPROVED');
    const reqDetailAfter = await wfApiA.getInstanceDetail(instReq.id);
    expect(reqDetailAfter.instance.status).toBe('RUNNING');
    const todoAfter = await wfApiA.pageTodoTasks({ current: 1, size: 50 });
    expect(todoAfter.records.some((t) => t.id === taskOk!.id)).toBe(false);
    expect(todoAfter.records.some((t) => t.id === taskReq!.id)).toBe(true);

    // 5. 超 20 条互异任务 ID 拦截返 120027
    const overLimitTaskIds = Array.from({ length: 21 }, (_, idx) => String(9000000 + idx));
    await wfApiA.batchApproveTasksExpectError(
      { taskIds: overLimitTaskIds, comment: '超限拦截验证' },
      [EXT_WORKFLOW_CODES.BATCH_APPROVE_LIMIT_EXCEEDED],
    );

    // 6. 个人常用审批语 CRUD、内置短语只读列表、越权 120028 与 20 条上限 120029
    const initialPhrases = await wfApiA.listApprovalPhrases();
    expect(initialPhrases.builtInPhrases.length, '内置只读常用语应固定为 6 条').toBe(6);
    expect(initialPhrases.builtInPhrases).toContain('同意');
    expect(initialPhrases.customPhrases).toEqual([]);

    const createdPhraseIds: string[] = [];
    registerCleanup(async () => {
      // 分批并发清理，避免远程高 RTT 下 20 条串行删除拉长 teardown 耗时
      for (let i = 0; i < createdPhraseIds.length; i += 5) {
        await Promise.all(
          createdPhraseIds.slice(i, i + 5).map((pid) => wfApiA.deleteApprovalPhrase(pid).catch(() => {})),
        );
      }
    });

    const p1 = await wfApiA.createApprovalPhrase({
      content: `e2e_同意请尽快处理_${suffix}`,
      sort: 10,
    });
    createdPhraseIds.push(p1.id);
    expect(p1.sort).toBe(10);

    const p1Updated = await wfApiA.updateApprovalPhrase(p1.id, {
      content: `e2e_已复核同意_${suffix}`,
      sort: 5,
    });
    expect(p1Updated.content).toBe(`e2e_已复核同意_${suffix}`);
    expect(p1Updated.sort).toBe(5);

    // 6.1 越权修改/删除他人常用语以及操作不存在主键均返 120028
    await wfApiB.updateApprovalPhraseExpectError(
      p1.id,
      { content: '越权篡改他人常用语' },
      [EXT_WORKFLOW_CODES.APPROVAL_PHRASE_NOT_FOUND],
    );
    await wfApiB.deleteApprovalPhraseExpectError(p1.id, [
      EXT_WORKFLOW_CODES.APPROVAL_PHRASE_NOT_FOUND,
    ]);
    await wfApiA.deleteApprovalPhraseExpectError('999999999999999', [
      EXT_WORKFLOW_CODES.APPROVAL_PHRASE_NOT_FOUND,
    ]);

    // 6.2 分批并发补齐至 20 条自定义常用语（每批 5 条，与上限无竞态且大幅降低远程 RTT 耗时），随后新增第 21 条触发 120029
    const remainingIndices = Array.from({ length: 19 }, (_, offset) => offset + 2);
    for (let i = 0; i < remainingIndices.length; i += 5) {
      const batch = remainingIndices.slice(i, i + 5);
      const createdBatch = await Promise.all(
        batch.map((idx) =>
          wfApiA.createApprovalPhrase({
            content: `e2e_常用语_${idx}_${suffix}`,
            sort: idx,
          }),
        ),
      );
      for (const created of createdBatch) {
        createdPhraseIds.push(created.id);
      }
    }
    const fullList = await wfApiA.listApprovalPhrases();
    expect(fullList.customPhrases).toHaveLength(20);

    await wfApiA.createApprovalPhraseExpectError(
      { content: `e2e_第21条超限_${suffix}`, sort: 21 },
      [EXT_WORKFLOW_CODES.APPROVAL_PHRASE_LIMIT_EXCEEDED],
    );

    // 删除第 1 条后列表降为 19 条
    await wfApiA.deleteApprovalPhrase(p1.id);
    const afterDelete = await wfApiA.listApprovalPhrases();
    expect(afterDelete.customPhrases).toHaveLength(19);
    expect(afterDelete.customPhrases.some((item) => item.id === p1.id)).toBe(false);
  });
});
