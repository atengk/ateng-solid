import { request as playwrightRequest } from '@playwright/test';
import {
  SolidApiClient,
  type RouteMenuResponse,
} from '../../src/clients/api-client';
import { assertCloudInternalShellsReady } from '../../src/clients/cloud-probe-client';
import {
  ExtWorkflowApiClient,
  updateDeptLeader,
} from '../../src/clients/ext-workflow-api-client';
import { RbacApiClient, type MenuTreeNode } from '../../src/clients/rbac-api-client';
import { TenantGovernanceApi } from '../../src/clients/tenant-api-client';
import { assertSameTokenRejected } from '../../src/core/cloud-parity-rules';
import {
  EXT_WORKFLOW_CODES,
  EXT_WORKFLOW_EXTENSION_ID,
  EXT_WORKFLOW_MENU_IDS,
  EXT_WORKFLOW_PRESET_KEYS,
  EXT_WORKFLOW_SERVICE_HANDLER_KEY,
  EXT_WORKFLOW_TABLES,
  assertHiddenFieldStripped,
  assertSnowflakeStringIds,
  assertWorkflowGraphGeometryPreserved,
  assertWorkflowPresetValid,
  buildDeptLeaderFailFastDefinition,
  buildExpenseForkJoinDefinition,
  buildInvalidWorkflowPayloads,
} from '../../src/core/ext-workflow-rules';
import { expect, test } from '../../src/fixtures/test-fixtures';
import {
  loginForWorkflowThroughUi,
  verifyAdminWebDesignerHiddenSpel,
  verifyNoticeBellWorkflowDeepLink,
  verifyVbenJsonImportAndSvgPreview,
  verifyWorkflowMonitorInactiveAndInterveneUi,
  verifyWorkflowStartCardVisible,
  verifyWorkflowWorkbenchVisible,
} from '../../src/pages/ext-workflow-actions';
import { preflightTenantMode } from '../../src/pages/tenant-actions';

/**
 * 工单 `#269` `ext-workflow` 轻量审批工作流全栈双端双态 E2E 黑盒闭环验收（`@ext-workflow`）：
 * 零服务端测试后门贯通 Cloud `SA-SAME-TOKEN` 零信任、7 组全栈流转与安全场景（预设校验与几何保真、
 * `subform` + 三模附件 + 自选范围拦截、`SERVICE_TASK` 自动打标与 Fork-Join 会签短路、`DEPT_LEADER` 自动上溯与 `FAIL_FAST` 回滚、
 * 退回 `START` 清兄弟令牌与站内信深链重提、`READONLY`/`HIDDEN` 防篡改/读侧剥离/附件防嫁接与 IDOR 防御、
 * 观察态隔离 + 停用处理人失联高亮审计改派/强终 + 双端 UI/JSON 导入/纯 SVG 预览 + 雪花主键零精度丢失）。
 *
 * @author Ateng
 * @since 2026-12-15
 */

const SAMPLE_PDF_BYTES = Buffer.from('%PDF-1.4\n%e2e workflow attachment\n%%EOF\n', 'utf8');

function collectTenantPackageMenuIds(
  nodes: Array<RouteMenuResponse | MenuTreeNode>,
): string[] {
  const collected = new Set<string>();
  const walk = (list: Array<RouteMenuResponse | MenuTreeNode>): void => {
    for (const node of list) {
      if (node.platformOnly === true) {
        continue;
      }
      collected.add(String(node.id));
      if (Array.isArray(node.children) && node.children.length > 0) {
        walk(node.children);
      }
    }
  };
  walk(nodes);
  for (const id of EXT_WORKFLOW_MENU_IDS) {
    collected.add(id);
  }
  return Array.from(collected);
}

test.describe('ext-workflow 轻量审批工作流全栈双端双态黑盒闭环 @ext-workflow', () => {
  test('贯通 Cloud 零信任、7 组核心业务与安全场景及双轨 UI 交互', async ({
    page,
    e2eConfig,
    targetVariant,
    db,
    registerCleanup,
  }) => {
    test.setTimeout(e2eConfig.serverMode === 'cloud' ? 600_000 : 420_000);

    if (!e2eConfig.adminPassword) {
      throw new Error('未解析到超级管理员密码，请配置 E2E_ADMIN_PASSWORD 或本地 super-admin-password');
    }

    const reqCtx = await playwrightRequest.newContext();
    registerCleanup(async () => reqCtx.dispose());
    const baseApi = new SolidApiClient(reqCtx, e2eConfig.apiBaseUrl);
    await preflightTenantMode(baseApi, true);

    if (e2eConfig.serverMode === 'cloud') {
      await assertCloudInternalShellsReady(
        reqCtx,
        e2eConfig.cloudAuthUrl,
        e2eConfig.cloudSystemUrl,
      );
      for (const directEndpoint of [
        '/admin/ext/workflow/definitions/page',
        '/admin/ext/workflow/tasks/todo/page',
      ]) {
        const directResp = await reqCtx.fetch(
          `${e2eConfig.cloudSystemUrl.replace(/\/+$/, '')}${directEndpoint}`,
          { method: 'GET', timeout: 10_000 },
        );
        const directBodyText = await directResp.text();
        assertSameTokenRejected(
          { status: directResp.status(), headers: directResp.headers(), bodyText: directBodyText },
          `Cloud 内部壳直击 ${directEndpoint}`,
        );
      }
      await baseApi.callExpectBizError('GET', '/admin/ext/workflow/definitions/page', [401]);
    }

    // 0. 平台超管登录核验扩展激活及 8 张物理表已由单轨 Flyway 190 建齐
    const superLogin = await baseApi.login({
      username: e2eConfig.adminUsername,
      password: e2eConfig.adminPassword,
      tenantCode: '000000',
    });
    const superApi = baseApi.withAuth(superLogin.tokenValue, '0');
    registerCleanup(async () => {
      await superApi.logout().catch(() => {});
    });

    const superProfile = await superApi.getAuthInfo();
    expect(superProfile.enabledExtensions).toContain(EXT_WORKFLOW_EXTENSION_ID);

    const existingTableRows = await db.queryAll<{ cnt: number }>(
      `SELECT COUNT(*) AS cnt FROM information_schema.tables WHERE table_name IN (${EXT_WORKFLOW_TABLES.map(() => '?').join(',')})`,
      [...EXT_WORKFLOW_TABLES],
    );
    expect(Number(existingTableRows[0]?.cnt ?? 0)).toBeGreaterThanOrEqual(EXT_WORKFLOW_TABLES.length);

    // 1. 准备隔离测试租户、组织架构（父/子部门 + 空负责人部门）、角色与 8 名场景用户
    const suffix = `${targetVariant === 'admin-web-vben' ? 'vb' : 'aw'}_${Date.now().toString(36)}`;
    const rbacSuper = new RbacApiClient(superApi);
    const tenantGov = new TenantGovernanceApi(superApi);
    const packageMenuIds = collectTenantPackageMenuIds(await rbacSuper.getRoleGrantableMenuTree());
    const packageId = await tenantGov.createTestPackage({
      packageName: `e2e_wf_pkg_${suffix}`,
      menuIds: packageMenuIds,
    });
    registerCleanup(async () => {
      await tenantGov.deletePackages([packageId]).catch(() => {});
    });

    const tenantCode = `e2e_wf_${suffix}`.slice(0, 24);
    const tenantAdminUsername = `e2e_wf_admin_${suffix}`;
    const userPwd = 'E2eWorkflow@2026';
    const createdTenant = await tenantGov.createTestTenant({
      tenantCode,
      tenantName: `e2e_wf_tenant_${suffix}`,
      packageId,
      accountCount: 30,
      adminUsername: tenantAdminUsername,
      adminPassword: userPwd,
    });
    const tenantId = createdTenant.tenantId;
    registerCleanup(async () => {
      await tenantGov.deleteTestTenants([tenantId], [tenantCode]).catch(() => {});
    });

    const adminLogin = await baseApi.login({
      username: tenantAdminUsername,
      password: userPwd,
      tenantCode,
    });
    const tAdminApi = baseApi.withAuth(adminLogin.tokenValue, tenantId);
    const tAdminWf = new ExtWorkflowApiClient(tAdminApi, reqCtx, e2eConfig.apiBaseUrl, {
      token: adminLogin.tokenValue,
      tenantId,
    });
    registerCleanup(async () => {
      await tAdminApi.logout().catch(() => {});
    });

    const parentDeptId = await tAdminApi.createTestDept({
      parentId: '0',
      deptName: `e2e_wf_root_${suffix}`,
    });
    const childDeptId = await tAdminApi.createTestDept({
      parentId: parentDeptId,
      deptName: `e2e_wf_sub_${suffix}`,
    });
    const emptyDeptId = await tAdminApi.createTestDept({
      parentId: '0',
      deptName: `e2e_wf_empty_${suffix}`,
    });
    registerCleanup(async () => {
      await tAdminApi.deleteDept(childDeptId).catch(() => {});
      await tAdminApi.deleteDept(emptyDeptId).catch(() => {});
      await tAdminApi.deleteDept(parentDeptId).catch(() => {});
    });

    const wfRoleId = await tAdminApi.createTestRole({
      roleName: `e2e_wf_role_${suffix}`,
      roleKey: `e2e_wf_role_${suffix}`,
      menuIds: ['59000', '59100', '59200'],
    });
    const starterRoleId = await tAdminApi.createTestRole({
      roleName: `e2e_wf_start_${suffix}`,
      roleKey: `e2e_wf_start_${suffix}`,
      menuIds: ['59000', '59100', '59200'],
    });
    registerCleanup(async () => {
      await tAdminApi.deleteRoles([starterRoleId, wfRoleId]).catch(() => {});
    });

    const makeUser = async (tag: string, deptId: string, roleIds: string[]) => {
      const uname = `e2e_wf_${tag}_${suffix}`;
      const uid = await tAdminApi.createTestUser({
        username: uname,
        nickname: `工作流_${tag}`,
        password: userPwd,
        deptId,
        roleIds,
      });
      registerCleanup(async () => {
        await tAdminApi.deleteUsers([uid], [uname]).catch(() => {});
      });
      const login = await baseApi.login({ username: uname, password: userPwd, tenantCode });
      const userApi = baseApi.withAuth(login.tokenValue, tenantId);
      const wfApi = new ExtWorkflowApiClient(userApi, reqCtx, e2eConfig.apiBaseUrl, {
        token: login.tokenValue,
        tenantId,
      });
      registerCleanup(async () => {
        await userApi.logout().catch(() => {});
      });
      return { id: uid, username: uname, api: userApi, wf: wfApi };
    };

    const parentLeader = await makeUser('pl', parentDeptId, [wfRoleId]);
    const childLeader = await makeUser('cl', childDeptId, [starterRoleId, wfRoleId]);
    const fin1 = await makeUser('f1', parentDeptId, [wfRoleId]);
    const fin2 = await makeUser('f2', parentDeptId, [wfRoleId]);
    const fin3 = await makeUser('f3', parentDeptId, [wfRoleId]);
    const legal1 = await makeUser('l1', parentDeptId, [wfRoleId]);
    const legal2 = await makeUser('l2', parentDeptId, [wfRoleId]);
    const ccUser = await makeUser('cc', parentDeptId, [wfRoleId]);
    const outsider = await makeUser('out', parentDeptId, [wfRoleId]);
    const orphanStarter = await makeUser('orp', emptyDeptId, [starterRoleId]);

    await updateDeptLeader(tAdminApi, {
      id: parentDeptId,
      parentId: '0',
      deptName: `e2e_wf_root_${suffix}`,
      leaderUserId: parentLeader.id,
    });
    await updateDeptLeader(tAdminApi, {
      id: childDeptId,
      parentId: parentDeptId,
      deptName: `e2e_wf_sub_${suffix}`,
      leaderUserId: childLeader.id,
    });

    // 场景 1：预设模板、内置风控处理器、4 组负向拦截、保存发布与几何保真
    const handlers = await tAdminWf.listServiceHandlers();
    expect(handlers.some((h) => h.handlerKey === EXT_WORKFLOW_SERVICE_HANDLER_KEY)).toBe(true);

    const presets = await tAdminWf.listPresets();
    const expensePreset = presets.find((p) => p.presetKey === EXT_WORKFLOW_PRESET_KEYS.EXPENSE_CLAIM);
    expect(expensePreset).toBeDefined();
    assertWorkflowPresetValid(expensePreset!);

    const invalid = buildInvalidWorkflowPayloads();
    for (const badPayload of [
      invalid.tooManyNodes,
      invalid.forbiddenWidget,
      invalid.spelExpression,
      invalid.unknownServiceHandler,
    ]) {
      const check = await tAdminWf.validateDefinition(badPayload);
      expect(check.valid, `负向定义 ${badPayload.processKey} 必须校验不通过`).toBe(false);
      expect(check.issues.length).toBeGreaterThan(0);
    }

    const expenseKey = `e2e_exp_${suffix}`;
    const expenseDef = buildExpenseForkJoinDefinition({
      processKey: expenseKey,
      name: `费用报销_${suffix}`,
      starterRoleId,
      financeUserIds: [fin1.id, fin2.id, fin3.id],
      legalUserIds: [legal1.id, legal2.id],
      normalApproverCandidateIds: [fin1.id],
    });
    const savedDraft = await tAdminWf.saveDraft(expenseDef);
    expect(savedDraft.spelEnabled).toBe(false);
    assertSnowflakeStringIds(savedDraft, ['id', 'tenantId'], 'WorkflowDefinitionVO');
    assertWorkflowGraphGeometryPreserved(expenseDef.graph, savedDraft.draftGraph!, 'draft roundtrip');

    const published = await tAdminWf.publishDefinition(expenseKey);
    expect(published.versionNo).toBe(1);
    assertSnowflakeStringIds(published, ['id', 'tenantId', 'processDefId'], 'WorkflowDefinitionVersionVO');
    assertWorkflowGraphGeometryPreserved(expenseDef.graph, published.graph, 'publish roundtrip');

    // 场景 2 & 3：三模受控附件上传、STARTER_SELECT 越界拦截、SERVICE_TASK 打标 -> Fork-Join 会签短路
    const receiptAtt = await childLeader.wf.uploadAttachmentAuto(
      'receipt.pdf',
      'application/pdf',
      SAMPLE_PDF_BYTES,
    );
    const secretAtt = await childLeader.wf.uploadAttachmentAuto(
      'secret.pdf',
      'application/pdf',
      SAMPLE_PDF_BYTES,
    );
    assertSnowflakeStringIds(receiptAtt, ['fileId'], 'WorkflowAttachmentVO');

    await childLeader.wf.expectBizError('POST', '/admin/ext/workflow/instances/start', [
      EXT_WORKFLOW_CODES.STARTER_SELECTED_ASSIGNEE_INVALID,
    ], {
      data: {
        processKey: expenseKey,
        title: `越界自选_${suffix}`,
        formData: { reason: '常规', amount: 100 },
        starterSelectedAssignees: { dept_normal: [outsider.id] },
      },
    });

    const highInstance = await childLeader.wf.startInstance({
      processKey: expenseKey,
      title: `高风险报销_${suffix}`,
      formData: {
        reason: '云服务采购',
        amount: 8800,
        secretNote: 'INTERNAL_AUDIT_ONLY',
        receiptFiles: [{ fileId: receiptAtt.fileId, fileName: receiptAtt.fileName, fileSize: receiptAtt.fileSize }],
        secretFiles: [{ fileId: secretAtt.fileId, fileName: secretAtt.fileName, fileSize: secretAtt.fileSize }],
        items: [{ desc: '主机集群', lineAmount: 8800, internalCost: 6200 }],
      },
      ccUserIds: [ccUser.id],
    });
    assertSnowflakeStringIds(highInstance, ['id', 'tenantId', 'processDefId', 'starterId'], 'WorkflowInstanceVO');
    expect(highInstance.variables.riskLevel).toBe('HIGH');

    // 场景 6：跨单附件盗链嫁接拦截（120015）、非参与人 IDOR（120004）、HIDDEN 读侧剥离与下载拒止（120016）
    await outsider.wf.expectBizError(
      'GET',
      `/admin/ext/workflow/instances/${highInstance.id}`,
      [EXT_WORKFLOW_CODES.WORKFLOW_INSTANCE_ACCESS_DENIED],
    );
    await fin1.wf.expectBizError(
      'POST',
      '/admin/ext/workflow/instances/start',
      [EXT_WORKFLOW_CODES.ATTACHMENT_OWNERSHIP_DENIED],
      {
        data: {
          processKey: expenseKey,
          title: `盗链嫁接_${suffix}`,
          formData: {
            reason: '嫁接',
            amount: 100,
            receiptFiles: [{ fileId: receiptAtt.fileId, fileName: receiptAtt.fileName, fileSize: receiptAtt.fileSize }],
          },
          starterSelectedAssignees: { dept_normal: [fin1.id] },
        },
      },
    );

    const fin1Todos = await fin1.wf.pageTodoTasks({ instanceId: highInstance.id });
    const fin1TaskId = fin1Todos.records[0]?.id;
    expect(fin1TaskId).toBeTruthy();
    const fin1Detail = await fin1.wf.getTaskDetail(fin1TaskId!);
    assertHiddenFieldStripped(
      fin1Detail.instance.formData,
      ['secretNote', 'secretFiles', 'items.internalCost'],
      '财务视角 taskDetail',
    );
    await fin1.wf.expectBizError(
      'GET',
      `/admin/ext/workflow/attachments/${secretAtt.fileId}/download-url`,
      [EXT_WORKFLOW_CODES.ATTACHMENT_ACCESS_DENIED],
    );

    // 财务 2 票短路会签 + 法务 1 票或签汇聚 -> APPROVED
    await fin1.wf.approveTask(fin1TaskId!, { comment: '财务1通过' });
    const fin2Todos = await fin2.wf.pageTodoTasks({ instanceId: highInstance.id });
    expect(fin2Todos.records[0]?.id).toBeTruthy();
    await fin2.wf.approveTask(fin2Todos.records[0]!.id, { comment: '财务2达阈值短路' });

    const fin3Remaining = await fin3.wf.pageTodoTasks({ instanceId: highInstance.id });
    expect(fin3Remaining.records.filter((t) => t.status === 'PENDING')).toHaveLength(0);

    const legal1Todos = await legal1.wf.pageTodoTasks({ instanceId: highInstance.id });
    expect(legal1Todos.records[0]?.id).toBeTruthy();
    const finalAfterJoin = await legal1.wf.approveTask(legal1Todos.records[0]!.id, { comment: '法务或签放行' });
    expect(finalAfterJoin.status).toBe('APPROVED');

    // 场景 4：DEPT_LEADER 本人自动上溯父部门负责人 + 缺负责人 FAIL_FAST 回滚保护
    const deptKey = `e2e_dept_${suffix}`;
    await tAdminWf.saveDraft(buildDeptLeaderFailFastDefinition({ processKey: deptKey, name: `部门上溯_${suffix}` }));
    await tAdminWf.publishDefinition(deptKey);

    const upwardInst = await childLeader.wf.startInstance({
      processKey: deptKey,
      title: `本人上溯_${suffix}`,
      formData: { days: 2 },
    });
    const parentTodos = await parentLeader.wf.pageTodoTasks({ instanceId: upwardInst.id });
    expect(parentTodos.records).toHaveLength(1);

    const failFastEnvelope = await orphanStarter.wf.expectBizError(
      'POST',
      '/admin/ext/workflow/instances/start',
      [
        400,
        500,
        EXT_WORKFLOW_CODES.EMPTY_ASSIGNEE_FAIL_FAST,
        EXT_WORKFLOW_CODES.WORKFLOW_PARAM_INVALID,
      ],
      {
        data: { processKey: deptKey, title: `空负责人回滚_${suffix}`, formData: { days: 1 } },
      },
    );
    expect(failFastEnvelope.code).toBe(EXT_WORKFLOW_CODES.EMPTY_ASSIGNEE_FAIL_FAST);
    const leakedRows = await db.queryAll<{ cnt: number }>(
      'SELECT COUNT(*) AS cnt FROM ext_wf_instance WHERE title = ?',
      [`空负责人回滚_${suffix}`],
    );
    expect(Number(leakedRows[0]?.cnt ?? 0)).toBe(0);

    // 场景 5：退回 START 清理兄弟分支待办与令牌 + 原发起人修订重提
    const returnInst = await childLeader.wf.startInstance({
      processKey: expenseKey,
      title: `退回重提_${suffix}`,
      formData: { reason: '待退回报销', amount: 9000 },
    });
    const retFinTodos = await fin1.wf.pageTodoTasks({ instanceId: returnInst.id });
    expect(retFinTodos.records[0]?.id).toBeTruthy();
    const returned = await fin1.wf.returnTask(retFinTodos.records[0]!.id, {
      targetNodeId: 'start',
      comment: '补充说明后重提',
    });
    expect(returned.status).toBe('RETURNED');
    const legalAfterReturn = await legal1.wf.pageTodoTasks({ instanceId: returnInst.id });
    expect(legalAfterReturn.records.filter((t) => t.status === 'PENDING')).toHaveLength(0);
    const resubmitted = await childLeader.wf.resubmitInstance(returnInst.id, {
      formData: { reason: '已补充发票说明', amount: 9000 },
      comment: '重新发起',
    });
    expect(resubmitted.status).toBe('RUNNING');

    // 场景 7：跨租户观察态隔离（120003）、停用审批人高亮、空原因拦截（120013）与审计改派/强终
    const superObservingWf = new ExtWorkflowApiClient(
      superApi.withTenant(tenantId),
      reqCtx,
      e2eConfig.apiBaseUrl,
      { token: superLogin.tokenValue, tenantId },
    );
    await superObservingWf.expectBizError(
      'POST',
      '/admin/ext/workflow/instances/start',
      [EXT_WORKFLOW_CODES.OBSERVATION_PERSONAL_ACTION_FORBIDDEN],
      { data: { processKey: expenseKey, title: '观察态禁止', formData: { reason: 'x', amount: 100 } } },
    );
    await superObservingWf.expectBizError(
      'POST',
      '/admin/ext/workflow/attachments/upload-init',
      [EXT_WORKFLOW_CODES.OBSERVATION_PERSONAL_ACTION_FORBIDDEN],
      { data: { fileName: 'obs.pdf', fileSize: 100, contentType: 'application/pdf' } },
    );
    const obsMonitorPage = await superObservingWf.pageManageInstances({ current: 1, size: 10 });
    expect(obsMonitorPage.records.length).toBeGreaterThan(0);

    // 停用财务1，验证失联待办高亮与空原因阻断 -> 双轨 UI 巡检 -> 审计改派 -> 强终
    await tAdminApi.updateUserStatus(fin1.id, fin1.username, 1);
    const inactiveDetail = await tAdminWf.getManageInstanceDetail(returnInst.id);
    const inactiveTask = inactiveDetail.pendingTasks.find((t) => t.assigneeId === fin1.id);
    expect(inactiveTask?.assigneeInactive).toBe(true);

    await tAdminWf.expectBizError(
      'POST',
      `/admin/ext/workflow/manage/instances/${returnInst.id}/terminate`,
      [EXT_WORKFLOW_CODES.INTERVENE_REASON_REQUIRED],
      { data: { reason: '' } },
    );

    // 双轨 UI 关键页面闭环（先验失联高亮，再执行改派与强终；自研端设计器 SpEL 隐藏 / VBen 端 JSON 干跑导入与纯 SVG 预览）
    await loginForWorkflowThroughUi(page, targetVariant, {
      username: tenantAdminUsername,
      password: userPwd,
      tenantCode,
    });
    await verifyWorkflowStartCardVisible(page, targetVariant, expenseKey);
    await verifyWorkflowWorkbenchVisible(page, targetVariant);
    await verifyNoticeBellWorkflowDeepLink(page, `退回重提_${suffix}`);
    await verifyWorkflowMonitorInactiveAndInterveneUi(
      page,
      targetVariant,
      returnInst.id,
      inactiveTask!.id,
      `退回重提_${suffix}`,
    );

    if (targetVariant === 'admin-web') {
      await verifyAdminWebDesignerHiddenSpel(page, expenseKey);
    } else {
      await verifyVbenJsonImportAndSvgPreview(page, {
        invalidJson: JSON.stringify(invalid.forbiddenWidget),
        validJson: JSON.stringify(expenseDef),
        processKey: expenseKey,
      });
    }

    await tAdminWf.reassignManageTask(inactiveTask!.id, {
      targetUserId: outsider.id,
      reason: '原审批人离职停用改派',
    });

    const terminated = await tAdminWf.terminateManageInstance(returnInst.id, 'E2E 收口强终');
    expect(terminated.status).toBe('TERMINATED');
  });
});
