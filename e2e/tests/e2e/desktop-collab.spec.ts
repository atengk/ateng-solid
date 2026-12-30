import { request as playwrightRequest } from '@playwright/test';
import { SolidApiClient } from '../../src/clients/api-client';
import { ExtDocumentApiClient } from '../../src/clients/ext-document-api-client';
import { ExtFileApiClient } from '../../src/clients/ext-file-api-client';
import { ExtNoticeApiClient } from '../../src/clients/ext-notice-api-client';
import { ExtSsoServerApiClient } from '../../src/clients/ext-sso-server-api-client';
import { ExtTaskCenterApiClient } from '../../src/clients/ext-task-center-api-client';
import { ExtWorkflowApiClient } from '../../src/clients/ext-workflow-api-client';
import { ExtWorkspaceApiClient } from '../../src/clients/ext-workspace-api-client';
import { RbacApiClient, type MenuTreeNode } from '../../src/clients/rbac-api-client';
import { buildMinimalPdfBytes } from '../../src/core/ext-document-rules';
import { buildValidPngBytes } from '../../src/core/ext-file-rules';
import {
  assertCorsDynamicAllowHeaders,
  assertCorsOriginDenied,
  EXT_SSO_SERVER_ERROR_CODES,
  generatePkceS256Pair,
} from '../../src/core/ext-sso-server-rules';
import { TASK_CENTER_TASK_CODES } from '../../src/core/ext-task-center-rules';
import type { WorkflowDefinitionPayload } from '../../src/core/ext-workflow-rules';
import {
  assertWorkspaceSearchHitCategories,
  formatWorkspaceServerDateTime,
} from '../../src/core/ext-workspace-rules';
import { USER_IMPORT_TEMPLATE_HEADERS } from '../../src/core/user-excel-rules';
import { buildXlsxBuffer } from '../../src/core/xlsx-codec';
import { expect, test } from '../../src/fixtures/test-fixtures';

/**
 * 桌面多扩展协同全链路双态闭环（`@desktop-collab`）。
 *
 * 覆盖 `--suite desktop` Slice 2 三大跨扩展协同场景（单体 + Cloud 双态一致）：
 * 1. **6 源虚拟线程并发聚合检索（`/admin/ext/workspace/search`）**：
 *    同时构造 `COLLEAGUE`、`NOTICE`、`WORKFLOW`、`FILE`、`DOCUMENT`、`WORKSPACE` 六类命中数据，
 *    断言授权员工一次检索全 6 源命中且零降级，无工作流/文档/文件管理权限普通员工按权限静默收敛子集且仅见本人文件；
 * 2. **`ext-task-center` ➔ `ext-notice` 终态通知桥接**：
 *    发起 `sys_user_export` 异步导出收敛 `SUCCESS` 后，验证操作人收件箱收到 `publishUserName="SYSTEM"`、
 *    `bizUrl="/ext/task-center?taskId=..."` 的定向站内信；发起大批量导入任务取消收敛 `CANCELLED` 后不发噪音通知；
 * 3. **Opt-in 自定义 Scheme SSO + 动态 CORS + 单端退出末会话防误杀 SSO**：
 *    校验 `CONFIDENTIAL` 注册自定义协议/Origin 返 `122003`、`PUBLIC` 注册未白名单或高危协议返 `122004`；
 *    创建 `PUBLIC` + PKCE `S256` 客户端注册 `solid-desktop://auth/callback` 与 `tauri://localhost`，
 *    验证动态 CORS 放行合法 Origin（兼顾 Cloud 网关 10s 本地缓存刷新）并拒止危险 Origin（403 无 Allow-Origin）；
 *    验证同一账号 `WEB` + `DESKTOP` 双端在线时仅退出 `DESKTOP` 不误杀活跃 SSO Refresh Token，
 *    再退出最后一个 `WEB` 会话后级联吊销整个 SSO 令牌家族。
 *
 * @author Ateng
 * @since 2026-12-30
 */

const TEST_PASSWORD = 'E2e@DeskCollab2026!';

function collectMenuIdsByPerms(
  nodes: readonly MenuTreeNode[],
  targetPerms: ReadonlySet<string>,
  result: Set<string> = new Set<string>(),
): string[] {
  for (const node of nodes) {
    if (node.perms && targetPerms.has(node.perms.trim())) {
      result.add(String(node.id));
    }
    if (Array.isArray(node.children) && node.children.length > 0) {
      collectMenuIdsByPerms(node.children, targetPerms, result);
    }
  }
  return Array.from(result);
}

function buildSearchableWorkflowDefinition(params: {
  processKey: string;
  name: string;
  approverUserId: string;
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
          id: 'w_title_note',
          type: 'input',
          modelKey: 'reason',
          label: '申请说明',
        },
      ],
    },
    fieldPermissions: {
      start: { reason: 'EDITABLE' },
      approve_1: { reason: 'READONLY' },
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
          nodeName: '协办审批',
          nodeType: 'USER_TASK',
          signType: 'SINGLE',
          assigneeConfig: { type: 'USERS', values: [params.approverUserId] },
          emptyAssigneePolicy: 'FAIL_FAST',
          properties: { x: 360, y: 180, width: 160, height: 64 },
        },
        {
          nodeId: 'end_ok',
          nodeName: '完成',
          nodeType: 'END',
          endStatus: 'APPROVED',
          properties: { x: 600, y: 180, width: 120, height: 60 },
        },
      ],
      edges: [
        {
          edgeId: 'e_s_a',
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
          edgeId: 'e_a_e',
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

test.describe('桌面多扩展协同：6 源并发检索、任务通知桥接与自定义 Scheme SSO/CORS 双态闭环 @desktop-collab', () => {
  test('贯通 6 源聚合检索与权限收敛、导出成功/取消任务通知桥接、Opt-in 自定义协议 SSO 与末会话防误杀', async ({
    e2eConfig,
    targetVariant,
    registerCleanup,
  }) => {
    test.setTimeout(e2eConfig.serverMode === 'cloud' ? 480_000 : 360_000);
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
    const compactSuffix = suffix.replace(/[^a-z0-9]/gi, '').slice(-10);

    const superLogin = await baseApi.login({
      username: e2eConfig.adminUsername,
      password: e2eConfig.adminPassword,
      tenantCode: '000000',
    });
    const superApi = baseApi.withAuth(superLogin.tokenValue, '0');
    const rbacApi = new RbacApiClient(superApi);
    const adminNoticeApi = new ExtNoticeApiClient(
      superApi,
      e2eConfig.apiBaseUrl,
      superLogin.tokenValue,
      '0',
    );
    const adminWfApi = new ExtWorkflowApiClient(superApi, reqCtx, e2eConfig.apiBaseUrl, {
      token: superLogin.tokenValue,
      tenantId: '0',
    });
    const adminDocApi = new ExtDocumentApiClient(superApi, reqCtx, e2eConfig.apiBaseUrl, {
      token: superLogin.tokenValue,
      tenantId: '0',
    });
    const adminSsoApi = new ExtSsoServerApiClient(superApi, e2eConfig.apiBaseUrl);

    // 1. 准备角色与测试员工（授权员工 richUser、无扩展管理权员工 minimalUser、被检索同事 colleagueUser、SSO 员工 ssoUser）
    const depts = await rbacApi.getDeptTree();
    expect(depts.length).toBeGreaterThan(0);
    const rootDeptId = depts[0]!.id;

    const fullMenuTree = await rbacApi.getMenuTree();
    const richMenuIds = collectMenuIdsByPerms(
      fullMenuTree,
      new Set([
        'system:user:export',
        'system:user:import',
        'ext:workflow:start',
        'ext:workflow:approve',
        'ext:document:template:query',
        'ext:document:record:query',
        'ext:file:list',
      ]),
    );
    expect(richMenuIds.length, '平台菜单树应匹配到富权限角色所需的协同菜单节点').toBeGreaterThanOrEqual(5);

    const richRoleId = await superApi.createTestRole({
      roleName: `e2e_dc_rich_${suffix}`,
      roleKey: `e2e_dc_rich_${suffix}`,
      menuIds: richMenuIds,
    });
    const minRoleId = await superApi.createTestRole({
      roleName: `e2e_dc_min_${suffix}`,
      roleKey: `e2e_dc_min_${suffix}`,
      menuIds: [],
    });
    registerCleanup(async () => {
      await superApi.deleteRoles([minRoleId, richRoleId]).catch(() => {});
    });

    const searchKey = `e2es6${compactSuffix}`;
    const richUsername = `e2e_dcr_${suffix}`;
    const minUsername = `e2e_dcm_${suffix}`;
    const colleagueUsername = `e2e_dcc_${suffix}`;
    const ssoUsername = `e2e_dcs_${suffix}`;

    const richUserId = await superApi.createTestUser({
      username: richUsername,
      nickname: `全源员工_${suffix}`,
      password: TEST_PASSWORD,
      deptId: rootDeptId,
      roleIds: [richRoleId],
    });
    const minUserId = await superApi.createTestUser({
      username: minUsername,
      nickname: `收敛员工_${suffix}`,
      password: TEST_PASSWORD,
      deptId: rootDeptId,
      roleIds: [minRoleId],
    });
    const colleagueUserId = await superApi.createTestUser({
      username: colleagueUsername,
      nickname: `同事命中_${searchKey}`,
      password: TEST_PASSWORD,
      deptId: rootDeptId,
      roleIds: [minRoleId],
      phone: '13812345678',
      email: `col_${compactSuffix}@example.com`,
    });
    const ssoUserId = await superApi.createTestUser({
      username: ssoUsername,
      nickname: `SSO桌面员工_${suffix}`,
      password: TEST_PASSWORD,
      deptId: rootDeptId,
      roleIds: [minRoleId],
    });
    registerCleanup(async () => {
      await superApi
        .deleteUsers(
          [ssoUserId, colleagueUserId, minUserId, richUserId],
          [ssoUsername, colleagueUsername, minUsername, richUsername],
        )
        .catch(() => {});
    });

    const richLogin = await baseApi.login({
      username: richUsername,
      password: TEST_PASSWORD,
      tenantCode: '000000',
    });
    const minLogin = await baseApi.login({
      username: minUsername,
      password: TEST_PASSWORD,
      tenantCode: '000000',
    });
    const richApi = baseApi.withAuth(richLogin.tokenValue, '0');
    const minApi = baseApi.withAuth(minLogin.tokenValue, '0');
    registerCleanup(async () => {
      await minApi.logout().catch(() => {});
      await richApi.logout().catch(() => {});
    });

    const richWorkspaceApi = new ExtWorkspaceApiClient(richApi);
    const minWorkspaceApi = new ExtWorkspaceApiClient(minApi);
    const richFileApi = new ExtFileApiClient(richApi, reqCtx, e2eConfig.apiBaseUrl);
    const minFileApi = new ExtFileApiClient(minApi, reqCtx, e2eConfig.apiBaseUrl);
    const richWfApi = new ExtWorkflowApiClient(richApi, reqCtx, e2eConfig.apiBaseUrl, {
      token: richLogin.tokenValue,
      tenantId: '0',
    });
    const richNoticeApi = new ExtNoticeApiClient(
      richApi,
      e2eConfig.apiBaseUrl,
      richLogin.tokenValue,
      '0',
    );
    const richTaskApi = new ExtTaskCenterApiClient(richApi, reqCtx, e2eConfig.apiBaseUrl, {
      token: richLogin.tokenValue,
      tenantId: '0',
    });

    // =========================================================================
    // 场景一：6 源虚拟线程并发聚合检索与最小权限员工结果子集收敛
    // =========================================================================

    // 1.1 NOTICE 源：定向发布站内信给 richUser 与 minUser
    const searchNoticeId = await adminNoticeApi.createNotice({
      title: `通知命中_${searchKey}`,
      content: '六源并发检索验证站内信正文',
      noticeType: 'MESSAGE',
      level: 'NORMAL',
      targetType: 'USER',
      targetIds: [richUserId, minUserId],
      bizUrl: '/profile',
      publishAction: 'PUBLISH',
    });
    registerCleanup(async () => {
      await adminNoticeApi.revokeNotice(searchNoticeId).catch(() => {});
      await adminNoticeApi.deleteNotices([searchNoticeId]).catch(() => {});
    });

    // 1.2 WORKFLOW 源：发布极简流程并由 richUser 发起一条含关键词待办
    const wfKey = `e2e_s6wf_${compactSuffix}`;
    await adminWfApi.saveDraft(
      buildSearchableWorkflowDefinition({
        processKey: wfKey,
        name: `检索审批_${searchKey}`,
        approverUserId: richUserId,
      }),
    );
    await adminWfApi.publishDefinition(wfKey);
    const wfInst = await richWfApi.startInstance({
      processKey: wfKey,
      title: `审批命中_${searchKey}`,
      formData: { reason: `六源检索触发 ${searchKey}` },
    });
    registerCleanup(async () => {
      await adminWfApi.terminateManageInstance(wfInst.id, 'E2E 清理六源检索实例').catch(() => {});
      await adminWfApi.deleteDefinition(wfKey).catch(() => {});
    });

    // 1.3 FILE 源：richUser 与 minUser 各自经个人快传上传含关键词文件
    const richFileName = `e2e_rfile_${searchKey}.png`;
    const minFileName = `e2e_mfile_${searchKey}.png`;
    const { file: richUploadedFile } = await richFileApi.uploadMyFileComplete({
      fileName: richFileName,
      contentType: 'image/png',
      bytes: buildValidPngBytes(),
      accessLevel: 'PRIVATE',
      auth: { token: richLogin.tokenValue, tenantId: '0' },
    });
    const { file: minUploadedFile } = await minFileApi.uploadMyFileComplete({
      fileName: minFileName,
      contentType: 'image/png',
      bytes: buildValidPngBytes(),
      accessLevel: 'PRIVATE',
      auth: { token: minLogin.tokenValue, tenantId: '0' },
    });
    registerCleanup(async () => {
      await minFileApi.deleteMyFiles([minUploadedFile.id]).catch(() => {});
      await richFileApi.deleteMyFiles([richUploadedFile.id]).catch(() => {});
    });

    // 1.4 DOCUMENT 源：创建启用态 PDF_FORM 文档模板（零 Gotenberg）
    const docTpl = await adminDocApi.createTemplate({
      fileName: `e2e_doc_${compactSuffix}.pdf`,
      mimeType: 'application/pdf',
      buffer: buildMinimalPdfBytes(1, { lines: [`Search Doc ${searchKey}`] }),
      templateCode: `e2e_s6doc_${compactSuffix}`,
      templateName: `文档模板命中_${searchKey}`,
      templateType: 'PDF_FORM',
      defaultRetentionPolicy: 'STANDARD',
    });
    registerCleanup(async () => {
      await adminDocApi.deleteTemplates([docTpl.id]).catch(() => {});
    });

    // 1.5 WORKSPACE 源：richUser 与 minUser 各自同步一条个人便签
    const nowFormatted = formatWorkspaceServerDateTime(await baseApi.getServerClockMs());
    await richWorkspaceApi.pushSync([
      {
        entityType: 'NOTE',
        action: 'UPSERT',
        clientUid: `e2e-s6-rich-${suffix}`,
        clientUpdatedAt: nowFormatted,
        title: `工作空间命中_${searchKey}`,
        content: '六源并发检索个人便签',
        pinned: false,
      },
    ]);
    await minWorkspaceApi.pushSync([
      {
        entityType: 'NOTE',
        action: 'UPSERT',
        clientUid: `e2e-s6-min-${suffix}`,
        clientUpdatedAt: nowFormatted,
        title: `个人便签命中_${searchKey}`,
        content: '最小权限员工个人便签',
        pinned: false,
      },
    ]);

    // 1.6 校验授权员工命中全部 6 源且零降级
    const richSearch = await richWorkspaceApi.search({ keyword: searchKey, limit: 5 });
    expect(richSearch.degradedCategories, '6 源聚合检索不应出现降级分类').toEqual([]);
    assertWorkspaceSearchHitCategories(
      richSearch,
      ['COLLEAGUE', 'NOTICE', 'WORKFLOW', 'FILE', 'DOCUMENT', 'WORKSPACE'],
      '授权员工 6 源并发检索',
    );

    // 1.7 校验最小权限员工按权限静默收敛（无 WORKFLOW / DOCUMENT 分组，FILE 仅见本人上传文件）
    const minSearch = await minWorkspaceApi.search({ keyword: searchKey, limit: 5 });
    expect(minSearch.degradedCategories, '最小权限员工聚合检索不应出现降级或报错').toEqual([]);
    assertWorkspaceSearchHitCategories(
      minSearch,
      ['COLLEAGUE', 'NOTICE', 'FILE', 'WORKSPACE'],
      '最小权限员工 4 源收敛检索',
    );
    const minCategories = new Set(minSearch.groups.map((g) => g.category));
    expect(minCategories.has('WORKFLOW'), '无工作流权限员工严禁返回 WORKFLOW 分组').toBe(false);
    expect(minCategories.has('DOCUMENT'), '无文档权限员工严禁返回 DOCUMENT 分组').toBe(false);
    const minFileGroup = minSearch.groups.find((g) => g.category === 'FILE');
    const minFileTitles = (minFileGroup?.hits ?? []).map((h) => h.title);
    expect(minFileTitles).toContain(minFileName);
    expect(minFileTitles, '无 ext:file:list 权限员工不得检索到他人私有快传文件').not.toContain(
      richFileName,
    );

    // =========================================================================
    // 场景二：ext-task-center -> ext-notice 终态通知桥接（成功达信、取消零噪音）
    // =========================================================================

    const exportTaskName = `e2e_导出桥接_${suffix}`;
    const exportCreated = await richTaskApi.createTask({
      taskCode: TASK_CENTER_TASK_CODES.USER_EXPORT,
      taskName: exportTaskName,
      params: { username: 'e2e_' },
    });
    const exportTerminal = await richTaskApi.waitForMyTaskTerminal(exportCreated.taskId, 90_000);
    expect(exportTerminal.status, '用户异步导出任务应收敛至 SUCCESS').toBe('SUCCESS');

    const expectedBizUrl = `/ext/task-center?taskId=${exportCreated.taskId}`;
    let bridgedNoticeId = '';
    await expect
      .poll(
        async () => {
          const inboxPage = await richNoticeApi.pageInbox({
            current: 1,
            size: 10,
            title: exportTaskName,
          });
          const hit = inboxPage.records.find((r) => r.bizUrl === expectedBizUrl);
          if (hit) {
            bridgedNoticeId = hit.id;
          }
          return hit?.bizUrl ?? '';
        },
        {
          timeout: 20_000,
          intervals: [500, 1000],
          message: `等待任务中心终态通知桥接落入收件箱 (${expectedBizUrl})`,
        },
      )
      .toBe(expectedBizUrl);

    // 通过管理端详情接口核验 publishUserName === "SYSTEM"（NoticeInboxVO 不含发布人字段）
    const bridgedDetail = await adminNoticeApi.getNoticeDetail(bridgedNoticeId);
    expect(bridgedDetail.publishUserName).toBe('SYSTEM');
    expect(bridgedDetail.noticeType).toBe('MESSAGE');
    expect(bridgedDetail.bizUrl).toBe(expectedBizUrl);
    registerCleanup(async () => {
      await adminNoticeApi.revokeNotice(bridgedNoticeId).catch(() => {});
      await adminNoticeApi.deleteNotices([bridgedNoticeId]).catch(() => {});
    });

    // 取消任务不发噪音通知：构造 2000 行导入工作簿提交后立刻取消
    const cancelTaskName = `e2e_取消零噪音_${suffix}`;
    const cancelRows: string[][] = [];
    for (let i = 1; i <= 2000; i += 1) {
      const mobileTail = String(300000 + i);
      cancelRows.push([
        `e2e_dccan_${i}_${compactSuffix}`,
        `取消噪音${i}`,
        '',
        '',
        '',
        `139${mobileTail.slice(-6)}${String(10 + (i % 89))}`,
        `e2e_dccan_${i}_${compactSuffix}@example.com`,
        '男',
        '正常',
      ]);
    }
    const cancelXlsx = buildXlsxBuffer(USER_IMPORT_TEMPLATE_HEADERS, cancelRows, '取消桥接验证');
    const { created: cancelCreated } = await richTaskApi.uploadAndCreateTask({
      taskCode: TASK_CENTER_TASK_CODES.USER_IMPORT,
      taskName: cancelTaskName,
      filename: `e2e_dccan_${compactSuffix}.xlsx`,
      buffer: cancelXlsx,
    });
    await richTaskApi.cancelMyTask(cancelCreated.taskId);
    const cancelTerminal = await richTaskApi.waitForMyTaskTerminal(cancelCreated.taskId, 60_000);
    expect(cancelTerminal.status, '大批量导入任务取消后应收敛至 CANCELLED').toBe('CANCELLED');

    // 等待异步事件通道消化后核验未向操作人发送噪音站内信
    await new Promise((resolve) => setTimeout(resolve, 1_500));
    const cancelNoticePage = await richNoticeApi.pageInbox({
      current: 1,
      size: 10,
      title: cancelTaskName,
    });
    expect(
      cancelNoticePage.records.filter(
        (r) => r.bizUrl === `/ext/task-center?taskId=${cancelCreated.taskId}`,
      ),
      '已取消异步任务严禁向收件箱发送噪音通知',
    ).toHaveLength(0);

    // =========================================================================
    // 场景三：Opt-in 自定义 Scheme SSO + 动态 CORS + 单端退出末会话防误杀 SSO
    // =========================================================================

    // 3.1 负向校验：CONFIDENTIAL 注册自定义协议/Origin 返 122003；PUBLIC 未白名单或高危协议返 122004
    const confRedirectRes = await adminSsoApi.createClientRaw({
      clientId: `e2e_conf_r_${compactSuffix}`,
      clientName: `e2e_机密自定义回调_${suffix}`,
      clientType: 'CONFIDENTIAL',
      authorizedGrantTypes: ['authorization_code'],
      redirectUris: ['solid-desktop://auth/callback'],
      allowedScopes: ['openid'],
    });
    expect(confRedirectRes.envelope.code).toBe(EXT_SSO_SERVER_ERROR_CODES.CLIENT_CONFIG_INVALID);

    const confOriginRes = await adminSsoApi.createClientRaw({
      clientId: `e2e_conf_o_${compactSuffix}`,
      clientName: `e2e_机密自定义源_${suffix}`,
      clientType: 'CONFIDENTIAL',
      authorizedGrantTypes: ['authorization_code'],
      redirectUris: ['http://127.0.0.1:29999/callback'],
      allowedOrigins: ['tauri://localhost'],
      allowedScopes: ['openid'],
    });
    expect(confOriginRes.envelope.code).toBe(EXT_SSO_SERVER_ERROR_CODES.CLIENT_CONFIG_INVALID);

    const unallowedSchemeRes = await adminSsoApi.createClientRaw({
      clientId: `e2e_pub_u_${compactSuffix}`,
      clientName: `e2e_未白名单协议_${suffix}`,
      clientType: 'PUBLIC',
      tokenEndpointAuthMethods: ['none'],
      authorizedGrantTypes: ['authorization_code'],
      redirectUris: ['evilapp://auth/callback'],
      allowedScopes: ['openid'],
      requirePkce: true,
    });
    expect(unallowedSchemeRes.envelope.code).toBe(
      EXT_SSO_SERVER_ERROR_CODES.CLIENT_REDIRECT_URI_INVALID,
    );

    const dangerousSchemeRes = await adminSsoApi.createClientRaw({
      clientId: `e2e_pub_d_${compactSuffix}`,
      clientName: `e2e_高危协议_${suffix}`,
      clientType: 'PUBLIC',
      tokenEndpointAuthMethods: ['none'],
      authorizedGrantTypes: ['authorization_code'],
      redirectUris: ['javascript://evil/callback'],
      allowedScopes: ['openid'],
      requirePkce: true,
    });
    expect(dangerousSchemeRes.envelope.code).toBe(
      EXT_SSO_SERVER_ERROR_CODES.CLIENT_REDIRECT_URI_INVALID,
    );

    // 3.2 注册合法 PUBLIC + PKCE 桌面端客户端（solid-desktop:// 回调 + tauri://localhost 动态 CORS 源）
    const desktopClientId = `e2e_desk_sso_${compactSuffix}`;
    const desktopRedirectUri = 'solid-desktop://auth/callback';
    const desktopOrigin = 'tauri://localhost';

    const createdClient = await adminSsoApi.createClient({
      clientId: desktopClientId,
      clientName: `e2e_桌面原生SSO_${suffix}`,
      clientType: 'PUBLIC',
      tokenEndpointAuthMethods: ['none'],
      authorizedGrantTypes: ['authorization_code', 'refresh_token'],
      redirectUris: [desktopRedirectUri],
      allowedOrigins: [desktopOrigin],
      allowedScopes: ['openid', 'profile'],
      requirePkce: true,
      autoApprove: false,
    });
    registerCleanup(async () => {
      await adminSsoApi.deleteClient(createdClient.client.id).catch(() => {});
    });

    // 3.3 动态 CORS 预检放行（兼容 Cloud 网关 10s localCache 刷新周期）与危险 Origin Fail-Closed 拒止
    let allowedPreflight: { status: number; headers: Record<string, string>; bodyText: string } = {
      status: 0,
      headers: {},
      bodyText: '',
    };
    await expect
      .poll(
        async () => {
          allowedPreflight = await adminSsoApi.probeCors('OPTIONS', '/oauth2/token', {
            Origin: desktopOrigin,
            'Access-Control-Request-Method': 'POST',
            'Access-Control-Request-Headers': 'Content-Type',
          });
          return (
            (allowedPreflight.status === 200 || allowedPreflight.status === 204) &&
            allowedPreflight.headers['access-control-allow-origin'] === desktopOrigin
          );
        },
        {
          timeout: 15_000,
          intervals: [500, 1000],
          message: `等待动态 CORS 白名单生效放行 ${desktopOrigin}`,
        },
      )
      .toBe(true);
    assertCorsDynamicAllowHeaders(
      allowedPreflight.headers,
      desktopOrigin,
      'OPTIONS /oauth2/token (tauri://localhost)',
    );

    for (const badOrigin of ['javascript://evil', 'evil://localhost']) {
      const deniedPreflight = await adminSsoApi.probeCors('OPTIONS', '/oauth2/token', {
        Origin: badOrigin,
        'Access-Control-Request-Method': 'POST',
      });
      assertCorsOriginDenied(
        deniedPreflight.status,
        deniedPreflight.headers,
        `OPTIONS /oauth2/token (${badOrigin})`,
      );
    }

    // 3.4 同一员工同时持有 WEB + DESKTOP 双端活跃会话，经 PKCE S256 完成自定义协议授权换票
    const ssoWebAuth = await baseApi.login({
      username: ssoUsername,
      password: TEST_PASSWORD,
      tenantCode: '000000',
      headers: { 'X-Client-Device': 'WEB' },
    });
    const ssoDesktopAuth = await baseApi.login({
      username: ssoUsername,
      password: TEST_PASSWORD,
      tenantCode: '000000',
      headers: {
        'X-Client-Device': 'DESKTOP',
        'X-Device-Id': `e2e-sso-${compactSuffix}`,
      },
    });
    const ssoWebApi = baseApi.withAuth(ssoWebAuth.tokenValue, '0');
    const ssoDesktopApi = baseApi.withAuth(ssoDesktopAuth.tokenValue, '0');
    const ssoDesktopBridgeApi = new ExtSsoServerApiClient(ssoDesktopApi, e2eConfig.apiBaseUrl);
    registerCleanup(async () => {
      await ssoDesktopApi.logout().catch(() => {});
      await ssoWebApi.logout().catch(() => {});
    });

    const pkce = generatePkceS256Pair();
    const state = `st_${compactSuffix}`;
    const initAuth = await adminSsoApi.initiateAuthorize({
      response_type: 'code',
      client_id: desktopClientId,
      redirect_uri: desktopRedirectUri,
      scope: 'openid profile',
      state,
      code_challenge: pkce.codeChallenge,
      code_challenge_method: pkce.codeChallengeMethod,
    });
    expect(initAuth.status, '授权入口应 302 跳转至 SPA 同意桥接页').toBe(302);
    const reqId1 = initAuth.parsedLocation?.searchParams.get('auth_req_id');
    expect(reqId1, '302 Location 应携带 auth_req_id').toBeTruthy();

    const inspected = await ssoDesktopBridgeApi.inspectAuthorize(reqId1!);
    expect(inspected.status).toBe('CONSENT_REQUIRED');
    expect(inspected.authReqId).toBeTruthy();

    const confirmed = await ssoDesktopBridgeApi.confirmAuthorize({
      authReqId: inspected.authReqId!,
      approved: true,
      approvedScopes: ['openid', 'profile'],
    });
    expect(confirmed.status).toBe('REDIRECT');
    expect(confirmed.redirectTo.startsWith(`${desktopRedirectUri}?`)).toBe(true);

    const callbackUrl = new URL(confirmed.redirectTo);
    expect(callbackUrl.searchParams.get('state')).toBe(state);
    const authCode = callbackUrl.searchParams.get('code');
    expect(authCode, '自定义协议回调应携带一次性授权码').toBeTruthy();

    // 携带 Origin: tauri://localhost 换票并校验动态 CORS 放行头
    const tokenRes = await adminSsoApi.exchangeToken(
      {
        grantType: 'authorization_code',
        clientId: desktopClientId,
        code: authCode!,
        redirectUri: desktopRedirectUri,
        codeVerifier: pkce.codeVerifier,
      },
      'none',
      { Origin: desktopOrigin },
    );
    expect(tokenRes.status, `PUBLIC+PKCE 换票失败: ${tokenRes.rawBody}`).toBe(200);
    assertCorsDynamicAllowHeaders(
      tokenRes.headers,
      desktopOrigin,
      'POST /oauth2/token (authorization_code)',
    );
    expect(tokenRes.body?.access_token).toBeTruthy();
    expect(tokenRes.body?.refresh_token).toBeTruthy();

    // 3.5 单端退出不误杀 SSO：仅退出 DESKTOP（WEB 仍在线），SSO Refresh Token 家族保持存活可正常轮转
    await ssoDesktopApi.logout();

    const refreshStillAlive = await adminSsoApi.exchangeToken(
      {
        grantType: 'refresh_token',
        clientId: desktopClientId,
        refreshToken: tokenRes.body!.refresh_token!,
      },
      'none',
      { Origin: desktopOrigin },
    );
    expect(
      refreshStillAlive.status,
      `仍有 WEB 活跃会话时仅退出 DESKTOP 不得误杀 SSO Refresh Token: ${refreshStillAlive.rawBody}`,
    ).toBe(200);
    expect(refreshStillAlive.body?.access_token).toBeTruthy();
    expect(refreshStillAlive.body?.refresh_token).toBeTruthy();

    // 3.6 退出最后一个剩余在线会话（WEB）后，SSO 令牌家族级联吊销（refresh_token 失效 + userinfo 401）
    await ssoWebApi.logout();

    const refreshAfterLastLogout = await adminSsoApi.exchangeToken(
      {
        grantType: 'refresh_token',
        clientId: desktopClientId,
        refreshToken: refreshStillAlive.body!.refresh_token!,
      },
      'none',
      { Origin: desktopOrigin },
    );
    expect(
      [400, 401],
      `退出最后一个管理端在线会话后 SSO Refresh Token 应被级联吊销，实际 status=${refreshAfterLastLogout.status}`,
    ).toContain(refreshAfterLastLogout.status);

    const userInfoAfterLastLogout = await adminSsoApi.fetchUserInfo(
      refreshStillAlive.body!.access_token,
    );
    expect(
      userInfoAfterLastLogout.status,
      '退出最后一个在线会话后原 SSO Access Token 访问 /oauth2/userinfo 应返 401',
    ).toBe(401);
  });
});
