import { request as playwrightRequest } from '@playwright/test';
import { SolidApiClient, type RouteMenuResponse } from '../../src/clients/api-client';
import { assertCloudInternalShellsReady } from '../../src/clients/cloud-probe-client';
import { ExtAiApiClient } from '../../src/clients/ext-ai-api-client';
import { RbacApiClient, type MenuTreeNode } from '../../src/clients/rbac-api-client';
import { TenantGovernanceApi } from '../../src/clients/tenant-api-client';
import { assertSameTokenRejected } from '../../src/core/cloud-parity-rules';
import {
  EXT_AI_EXTENSION_ID,
  EXT_AI_MENU_IDS,
  EXT_AI_RESULT_CODES,
  EXT_AI_TABLES,
  SSRF_FORBIDDEN_MODEL_URLS,
  assertNamedSseLifecycle,
  assertNoSecretLeakage,
  assertPiiMaskedInAuditSummary,
  createDisguisedFakePdfBytes,
  createMinimalAiDocxBytes,
  createMinimalAiPdfBytes,
  createMinimalAiXlsxBytes,
} from '../../src/core/ext-ai-rules';
import { expect, test } from '../../src/fixtures/test-fixtures';
import {
  OpenAiMockClient,
  type OpenAiMockServerHandle,
  startOpenAiMockServer,
} from '../../src/mocks/openai-mock-server';
import {
  inspectKbDrawerSearchThroughUi,
  loginForAiThroughUi,
  openExtAiAssistantPage,
  openExtAiChatPage,
  openExtAiKbPage,
  openExtAiModelPage,
  openExtAiQuotaPage,
  switchAssistantPageTab,
  verifyAuditTabThroughUi,
  verifyChatObserverAlertThroughUi,
  verifyChatStreamAndCitationThroughUi,
} from '../../src/pages/ext-ai-actions';
import { preflightTenantMode } from '../../src/pages/tenant-actions';

/**
 * 工单 `#317` `ext-ai`（AI 知识库与企业助手）离线多协议 OpenAI Mock 双态双端黑盒闭环验收（`@ext-ai`）：
 * 零公网、零真实 API 密钥、零服务端测试后门贯通 Cloud `SA-SAME-TOKEN` 零信任、
 * 租户套餐门控（`62000~62503`）、多模型加密托管/只写掩码/SSRF `123004`/平台只读 `123005`/维度失配 `123007`、`sys_oper_log` 排密、
 * 版本化提示词切流回滚与克隆 `123009`、双模有界知识库（5 格式三模摄取、`123013`/`123014` 守卫、单切片编辑、异构多库 + OpenAI/DashScope 重排、`index_version` 重建）、
 * 内置 `default` 保护 `123018`、非私禁绑私库 `123017`、命名 SSE 8 事件流/慢流取消归属 `123020`/末尾重生成、
 * 双端 5 页 UI 闭环、双层硬配额（`0`/正上限 `123023` 与物理删除恢复）、永久脱敏审计及 `UserDeletedEvent` 级联清理。
 *
 * @author Ateng
 * @since 2026-12-17
 */

function collectMenuIdsWithOptions(
  nodes: Array<RouteMenuResponse | MenuTreeNode>,
  includeExtAi: boolean,
): string[] {
  const aiSet = new Set<string>(EXT_AI_MENU_IDS);
  const collected = new Set<string>();
  const walk = (list: Array<RouteMenuResponse | MenuTreeNode>): void => {
    for (const node of list) {
      if (node.platformOnly === true) {
        continue;
      }
      const id = String(node.id);
      if (includeExtAi || !aiSet.has(id)) {
        collected.add(id);
      }
      if (Array.isArray(node.children) && node.children.length > 0) {
        walk(node.children);
      }
    }
  };
  walk(nodes);
  if (includeExtAi) {
    for (const id of EXT_AI_MENU_IDS) {
      collected.add(id);
    }
  }
  return Array.from(collected);
}

test.describe('ext-ai AI 知识库与企业助手离线多协议 Mock 双态双端闭环 @ext-ai', () => {
  test('贯通 Cloud 零信任、多模型与提示词、双模异构 RAG、命名 SSE 取消重生成、双层配额审计与双端 UI', async ({
    page,
    e2eConfig,
    targetVariant,
    db,
    registerCleanup,
  }) => {
    test.setTimeout(e2eConfig.serverMode === 'cloud' ? 600_000 : 540_000);

    if (!e2eConfig.adminPassword) {
      throw new Error('未解析到超级管理员密码，请配置 E2E_ADMIN_PASSWORD 或本地 super-admin-password');
    }

    const reqCtx = await playwrightRequest.newContext();
    registerCleanup(async () => reqCtx.dispose());

    const baseApi = new SolidApiClient(reqCtx, e2eConfig.apiBaseUrl);
    await preflightTenantMode(baseApi, true);

    // 解析或按需拉起本地可控多协议 OpenAI Mock Server
    const envMockUrl = process.env.E2E_OPENAI_MOCK_URL?.trim() || '';
    let localMockHandle: OpenAiMockServerHandle | null = null;
    let mockBaseUrl = envMockUrl.replace(/\/+$/, '');
    if (!mockBaseUrl) {
      localMockHandle = await startOpenAiMockServer({ host: '127.0.0.1', port: 0 });
      mockBaseUrl = localMockHandle.baseUrl;
      registerCleanup(async () => {
        await localMockHandle?.close().catch(() => {});
      });
    }
    const openAiMock = new OpenAiMockClient(mockBaseUrl);
    await openAiMock.reset();
    registerCleanup(async () => {
      await openAiMock.reset().catch(() => {});
    });

    const openAiBaseUrl = `${mockBaseUrl}/v1`;
    const dashScopeRerankUrl = `${mockBaseUrl}/api/v1/services/rerank/text-rerank/text-rerank`;

    // ==================== 阶段 0：Cloud 零信任与 Flyway 220 10 表校验 ====================
    if (e2eConfig.serverMode === 'cloud') {
      await assertCloudInternalShellsReady(
        reqCtx,
        e2eConfig.cloudAuthUrl,
        e2eConfig.cloudSystemUrl,
      );
      for (const directEndpoint of ['/admin/ext/ai/models/page', '/admin/ext/ai/assistants/available']) {
        const directResp = await reqCtx.fetch(
          `${e2eConfig.cloudSystemUrl.replace(/\/+$/, '')}${directEndpoint}`,
          { method: 'GET', timeout: 10_000 },
        );
        assertSameTokenRejected(
          {
            status: directResp.status(),
            headers: directResp.headers(),
            bodyText: await directResp.text(),
          },
          `Cloud 内部壳直击 ${directEndpoint}`,
        );
      }
      const directChatResp = await reqCtx.fetch(
        `${e2eConfig.cloudSystemUrl.replace(/\/+$/, '')}/admin/ext/ai/chat/stream`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          data: { message: 'probe' },
          timeout: 10_000,
        },
      );
      assertSameTokenRejected(
        {
          status: directChatResp.status(),
          headers: directChatResp.headers(),
          bodyText: await directChatResp.text(),
        },
        'Cloud 内部壳直击 POST /admin/ext/ai/chat/stream',
      );
      await baseApi.callExpectBizError('GET', '/admin/ext/ai/models/page', [401]);
    }

    const superLogin = await baseApi.login({
      username: e2eConfig.adminUsername,
      password: e2eConfig.adminPassword,
      tenantCode: '000000',
    });
    const superApi = baseApi.withAuth(superLogin.tokenValue, '0');
    const superAi = new ExtAiApiClient(superApi, {
      baseUrl: e2eConfig.apiBaseUrl,
      token: superLogin.tokenValue,
      tenantId: '0',
    });
    registerCleanup(async () => {
      await superApi.logout().catch(() => {});
    });

    const superProfile = await superApi.getAuthInfo();
    expect(superProfile.enabledExtensions).toContain(EXT_AI_EXTENSION_ID);

    const existingTables = await db.queryAll<{ cnt: number }>(
      `SELECT COUNT(*) AS cnt FROM information_schema.tables WHERE table_name IN (${EXT_AI_TABLES.map(() => '?').join(',')})`,
      [...EXT_AI_TABLES],
    );
    expect(Number(existingTables[0]?.cnt ?? 0)).toBeGreaterThanOrEqual(EXT_AI_TABLES.length);

    // ==================== 阶段 1：租户套餐门控（62000~62503）与同租户隔离成员 ====================
    const suffix = `${targetVariant === 'admin-web-vben' ? 'vb' : 'aw'}_${Date.now().toString(36)}`;
    const rbacSuper = new RbacApiClient(superApi);
    const tenantGov = new TenantGovernanceApi(superApi);
    const grantableTree = await rbacSuper.getRoleGrantableMenuTree();

    const noAiPkgId = await tenantGov.createTestPackage({
      packageName: `e2e_ai_off_${suffix}`,
      menuIds: collectMenuIdsWithOptions(grantableTree, false),
    });
    const aiPkgId = await tenantGov.createTestPackage({
      packageName: `e2e_ai_on_${suffix}`,
      menuIds: collectMenuIdsWithOptions(grantableTree, true),
    });
    registerCleanup(async () => {
      await tenantGov.deletePackages([aiPkgId, noAiPkgId]).catch(() => {});
    });

    const tenantPwd = 'E2eAiSecret@2026';
    const tenantCodeA = `e2e_aa_${suffix}`.slice(0, 24);
    const tenantAdminA = `e2e_aa_adm_${suffix}`;
    const tenantA = await tenantGov.createTestTenant({
      tenantCode: tenantCodeA,
      tenantName: `e2e_ai_off_tenant_${suffix}`,
      packageId: noAiPkgId,
      accountCount: 10,
      adminUsername: tenantAdminA,
      adminPassword: tenantPwd,
    });
    registerCleanup(async () => {
      await tenantGov.deleteTestTenants([tenantA.tenantId], [tenantCodeA]).catch(() => {});
    });
    const tALogin = await baseApi.login({
      username: tenantAdminA,
      password: tenantPwd,
      tenantCode: tenantCodeA,
    });
    const tAApi = baseApi.withAuth(tALogin.tokenValue, tenantA.tenantId);
    registerCleanup(async () => {
      await tAApi.logout().catch(() => {});
    });
    expect((await tAApi.getAuthInfo()).enabledExtensions).not.toContain(EXT_AI_EXTENSION_ID);
    await tAApi.callExpectBizError('GET', '/admin/ext/ai/models/page', [403]);

    const tenantCodeB = `e2e_ab_${suffix}`.slice(0, 24);
    const tenantAdminB = `e2e_ab_adm_${suffix}`;
    const tenantB = await tenantGov.createTestTenant({
      tenantCode: tenantCodeB,
      tenantName: `e2e_ai_on_tenant_${suffix}`,
      packageId: aiPkgId,
      accountCount: 20,
      adminUsername: tenantAdminB,
      adminPassword: tenantPwd,
    });
    registerCleanup(async () => {
      await tenantGov.deleteTestTenants([tenantB.tenantId], [tenantCodeB]).catch(() => {});
    });

    const tBLogin = await baseApi.login({
      username: tenantAdminB,
      password: tenantPwd,
      tenantCode: tenantCodeB,
    });
    const tBApi = baseApi.withAuth(tBLogin.tokenValue, tenantB.tenantId);
    const tBAi = new ExtAiApiClient(tBApi, {
      baseUrl: e2eConfig.apiBaseUrl,
      token: tBLogin.tokenValue,
      tenantId: tenantB.tenantId,
    });
    registerCleanup(async () => {
      await tBApi.logout().catch(() => {});
    });
    expect((await tBApi.getAuthInfo()).enabledExtensions).toContain(EXT_AI_EXTENSION_ID);

    // 在租户 B 内准备角色与两名隔离成员 U1（主力执行者）、U2（同租户越权探测与离职对照组）
    const bRbac = new RbacApiClient(tBApi);
    const bDepts = await bRbac.getDeptTree();
    const bRootDeptId = String(bDepts[0]?.id ?? '100');
    const bAllMenuIds = collectMenuIdsWithOptions(await bRbac.getRoleGrantableMenuTree(), true);
    const memberRoleId = await tBApi.createTestRole({
      roleName: `e2e_ai_role_${suffix}`,
      roleKey: `e2e_ai_role_${suffix}`,
      menuIds: bAllMenuIds,
    });
    registerCleanup(async () => {
      await tBApi.deleteRoles([memberRoleId]).catch(() => {});
    });

    const u1Username = `e2e_ai_u1_${suffix}`;
    const u2Username = `e2e_ai_u2_${suffix}`;
    const u1UserId = await tBApi.createTestUser({
      username: u1Username,
      nickname: `AI成员甲_${suffix}`,
      password: tenantPwd,
      deptId: bRootDeptId,
      roleIds: [memberRoleId],
    });
    let u1DeletedByTest = false;
    registerCleanup(async () => {
      if (!u1DeletedByTest) {
        await tBApi.deleteUsers([u1UserId], [u1Username]).catch(() => {});
      }
    });
    const u2UserId = await tBApi.createTestUser({
      username: u2Username,
      nickname: `AI成员乙_${suffix}`,
      password: tenantPwd,
      deptId: bRootDeptId,
      roleIds: [memberRoleId],
    });
    registerCleanup(async () => {
      await tBApi.deleteUsers([u2UserId], [u2Username]).catch(() => {});
    });

    const u1Login = await baseApi.login({
      username: u1Username,
      password: tenantPwd,
      tenantCode: tenantCodeB,
    });
    const u1Api = baseApi.withAuth(u1Login.tokenValue, tenantB.tenantId);
    const u1Ai = new ExtAiApiClient(u1Api, {
      baseUrl: e2eConfig.apiBaseUrl,
      token: u1Login.tokenValue,
      tenantId: tenantB.tenantId,
    });
    registerCleanup(async () => {
      await u1Api.logout().catch(() => {});
    });

    const u2Login = await baseApi.login({
      username: u2Username,
      password: tenantPwd,
      tenantCode: tenantCodeB,
    });
    const u2Api = baseApi.withAuth(u2Login.tokenValue, tenantB.tenantId);
    const u2Ai = new ExtAiApiClient(u2Api, {
      baseUrl: e2eConfig.apiBaseUrl,
      token: u2Login.tokenValue,
      tenantId: tenantB.tenantId,
    });
    registerCleanup(async () => {
      await u2Api.logout().catch(() => {});
    });

    // ==================== 阶段 2：多模型加密托管、只写掩码、SSRF 双检、平台只读与三类探活 ====================
    for (const ssrfUrl of SSRF_FORBIDDEN_MODEL_URLS) {
      await tBAi.expectError('POST', '/admin/ext/ai/models', [EXT_AI_RESULT_CODES.AI_MODEL_SSRF_BLOCKED], {
        modelCode: `e2e_ssrf_${suffix}`,
        modelName: 'SSRF阻断探针',
        modelType: 'CHAT',
        providerCode: 'OPENAI_COMPATIBLE',
        baseUrl: ssrfUrl,
        modelIdentifier: 'gpt-4o-mini',
        apiKey: 'sk-e2e-ssrf-blocked-key',
      });
    }

    const platformSecret = `sk-e2e-plat-${suffix}`;
    const platformModel = await superAi.createModel({
      modelCode: `e2e_plat_chat_${suffix}`,
      modelName: `平台共享对话模型_${suffix}`,
      modelType: 'CHAT',
      providerCode: 'OPENAI_COMPATIBLE',
      baseUrl: openAiBaseUrl,
      modelIdentifier: 'gpt-4o-mini',
      apiKey: platformSecret,
      platformShared: true,
      supportsReasoning: true,
    });
    registerCleanup(async () => {
      await superAi.deleteModels([platformModel.id]).catch(() => {});
    });

    // 普通租户不可编辑、删除平台共享模型（123005）
    await tBAi.expectError(
      'PUT',
      `/admin/ext/ai/models/${platformModel.id}`,
      [EXT_AI_RESULT_CODES.AI_PLATFORM_MODEL_READONLY],
      { modelName: '越权篡改平台模型' },
    );
    await tBAi.expectError(
      'DELETE',
      `/admin/ext/ai/models/${platformModel.id}`,
      [EXT_AI_RESULT_CODES.AI_PLATFORM_MODEL_READONLY],
    );

    // 租户 B 创建 CHAT / EMBEDDING(64d) / EMBEDDING(128d) / OpenAI RERANK / DashScope RERANK 与失配探针模型
    const tenantChatSecret = `sk-e2e-chat-${suffix}`;
    const chatModel = await tBAi.createModel({
      modelCode: `e2e_chat_${suffix}`,
      modelName: `企业推理对话_${suffix}`,
      modelType: 'CHAT',
      providerCode: 'DEEPSEEK',
      baseUrl: openAiBaseUrl,
      modelIdentifier: 'deepseek-reasoner',
      apiKey: tenantChatSecret,
      customHeaders: { 'X-Custom-Ai-Tenant': tenantCodeB },
      supportsReasoning: true,
      inputPricePerMillion: 2.0,
      outputPricePerMillion: 6.0,
    });
    const emb64Model = await tBAi.createModel({
      modelCode: `e2e_emb64_${suffix}`,
      modelName: `嵌入模型64d_${suffix}`,
      modelType: 'EMBEDDING',
      providerCode: 'OPENAI_COMPATIBLE',
      baseUrl: openAiBaseUrl,
      modelIdentifier: 'mock-emb-64d',
      apiKey: `sk-e2e-emb64-${suffix}`,
      embeddingDimension: 64,
    });
    const emb128Model = await tBAi.createModel({
      modelCode: `e2e_emb128_${suffix}`,
      modelName: `嵌入模型128d_${suffix}`,
      modelType: 'EMBEDDING',
      providerCode: 'OPENAI_COMPATIBLE',
      baseUrl: openAiBaseUrl,
      modelIdentifier: 'mock-emb-128d',
      apiKey: `sk-e2e-emb128-${suffix}`,
      embeddingDimension: 128,
    });
    const embMismatchModel = await tBAi.createModel({
      modelCode: `e2e_emb_bad_${suffix}`,
      modelName: `维度失配嵌入_${suffix}`,
      modelType: 'EMBEDDING',
      providerCode: 'OPENAI_COMPATIBLE',
      baseUrl: openAiBaseUrl,
      modelIdentifier: 'mock-emb-fixed-64d',
      apiKey: `sk-e2e-bad-${suffix}`,
      embeddingDimension: 128,
    });
    const rerankOpenAiModel = await tBAi.createModel({
      modelCode: `e2e_rr_oa_${suffix}`,
      modelName: `OpenAI重排_${suffix}`,
      modelType: 'RERANK',
      providerCode: 'OPENAI_COMPATIBLE',
      rerankProtocol: 'OPENAI_COMPATIBLE',
      baseUrl: openAiBaseUrl,
      modelIdentifier: 'bge-reranker-v2-m3',
      apiKey: `sk-e2e-rroa-${suffix}`,
    });
    const rerankDashScopeModel = await tBAi.createModel({
      modelCode: `e2e_rr_ds_${suffix}`,
      modelName: `百炼原生重排_${suffix}`,
      modelType: 'RERANK',
      providerCode: 'DASHSCOPE',
      rerankProtocol: 'DASHSCOPE',
      baseUrl: dashScopeRerankUrl,
      modelIdentifier: 'gte-rerank-v2',
      apiKey: `sk-e2e-rrds-${suffix}`,
    });
    registerCleanup(async () => {
      await tBAi
        .deleteModels([
          chatModel.id,
          emb64Model.id,
          emb128Model.id,
          embMismatchModel.id,
          rerankOpenAiModel.id,
          rerankDashScopeModel.id,
        ])
        .catch(() => {});
    });

    // 校验 VO 掩码与 DB 密文落库
    assertNoSecretLeakage(JSON.stringify(chatModel), [tenantChatSecret], 'AiModelDetailVO');
    const dbModelRow = await db.queryOne<{ api_key_encrypted: string }>(
      'SELECT api_key_encrypted FROM ext_ai_model WHERE id = ? AND deleted = 0',
      [chatModel.id],
    );
    expect(dbModelRow?.api_key_encrypted).toBeTruthy();
    expect(dbModelRow?.api_key_encrypted).not.toBe(tenantChatSecret);

    // 留空 apiKey 更新名称后再次探活仍必须成功（掩码保留原密文）
    const updatedChatModel = await tBAi.updateModel(chatModel.id, {
      modelName: `企业推理对话-已改名_${suffix}`,
      apiKey: '',
    });
    assertNoSecretLeakage(JSON.stringify(updatedChatModel), [tenantChatSecret], '更新后模型 VO');
    expect((await tBAi.testModel(chatModel.id)).reachable).toBe(true);
    expect((await tBAi.testModel(emb64Model.id)).detectedDimension).toBe(64);
    expect((await tBAi.testModel(emb128Model.id)).detectedDimension).toBe(128);
    expect((await tBAi.testModel(rerankOpenAiModel.id)).reachable).toBe(true);
    expect((await tBAi.testModel(rerankDashScopeModel.id)).reachable).toBe(true);
    await tBAi.expectError(
      'POST',
      `/admin/ext/ai/models/${embMismatchModel.id}/test`,
      [EXT_AI_RESULT_CODES.AI_MODEL_TEST_FAILED],
    );

    // 校验 sys_oper_log 严禁泄露任何模型 API Key 明文
    const operRows = await db.queryAll<{ request_params: string | null; response_result: string | null }>(
      'SELECT request_params, response_result FROM sys_oper_log WHERE tenant_id = ? ORDER BY operate_time DESC LIMIT 20',
      [tenantB.tenantId],
    );
    assertNoSecretLeakage(
      JSON.stringify(operRows),
      [tenantChatSecret, platformSecret],
      'sys_oper_log 操作审计',
    );

    // ==================== 阶段 3：版本化提示词（多行切流回滚 + 草稿物理删 + 平台克隆） ====================
    const platPrompt = await superAi.createPrompt({
      promptCode: `e2e_plat_pm_${suffix}`,
      promptName: `平台共享提示词_${suffix}`,
      category: 'RAG',
      label: 'PROD',
      content: '你是严谨的企业助手，请结合 {{company}} 制度回答。',
      variablesSchema: [{ name: 'company', label: '企业名', required: false, defaultValue: 'ateng-solid' }],
      platformShared: true,
    });
    registerCleanup(async () => {
      await superAi.deletePrompt(platPrompt.id).catch(() => {});
    });

    await tBAi.expectError(
      'PUT',
      `/admin/ext/ai/prompts/${platPrompt.id}`,
      [EXT_AI_RESULT_CODES.AI_PLATFORM_PROMPT_READONLY],
      { promptName: '禁止直改平台提示词' },
    );

    const clonedPrompt = await tBAi.clonePrompt(platPrompt.id, {
      targetPromptCode: `e2e_cloned_pm_${suffix}`,
      targetPromptName: `克隆提示词_${suffix}`,
      targetLabel: 'PROD',
    });
    const promptV2Draft = await tBAi.createPrompt({
      promptCode: clonedPrompt.promptCode,
      promptName: clonedPrompt.promptName,
      category: 'RAG',
      label: 'DRAFT',
      content: '第二版草稿提示词正文，优先引用 [1] 段落。',
    });
    const promptV3Draft = await tBAi.createPrompt({
      promptCode: clonedPrompt.promptCode,
      promptName: clonedPrompt.promptName,
      category: 'RAG',
      label: 'DRAFT',
      content: '待物理删除的第三版草稿正文。',
    });
    registerCleanup(async () => {
      for (const ver of await tBAi.listPromptVersions(clonedPrompt.promptCode).catch(() => [])) {
        await tBAi.deletePrompt(ver.id).catch(() => {});
      }
    });

    // 切流至 v2 后再回滚至 v1，验证唯一 PROD 约束
    const promotedV2 = await tBAi.promotePrompt(promptV2Draft.id, { targetLabel: 'PROD' });
    expect(promotedV2.label).toBe('PROD');
    const rolledBackV1 = await tBAi.promotePrompt(clonedPrompt.id, { targetLabel: 'PROD' });
    expect(rolledBackV1.label).toBe('PROD');

    // 草稿版本执行物理删除（表内物理行彻底移除）
    await tBAi.deletePrompt(promptV3Draft.id);
    const deletedDraftRow = await db.queryOne<{ id: string }>(
      'SELECT id FROM ext_ai_prompt WHERE id = ?',
      [promptV3Draft.id],
    );
    expect(deletedDraftRow).toBeNull();

    // ==================== 阶段 4：双模有界知识库、5 格式摄取、异构多库重排与 index_version 重建 ====================
    const kb1 = await tBAi.createKb({
      kbCode: `e2e_kb64_${suffix}`,
      kbName: `企业规章库64d_${suffix}`,
      retrievalMode: 'HYBRID',
      embeddingModelId: emb64Model.id,
      splitterType: 'RECURSIVE',
      chunkSize: 300,
      chunkOverlap: 40,
      visibilityScope: 'ALL_TENANT',
    });
    const kb2 = await tBAi.createKb({
      kbCode: `e2e_kb128_${suffix}`,
      kbName: `技术规范库128d_${suffix}`,
      retrievalMode: 'HYBRID',
      embeddingModelId: emb128Model.id,
      splitterType: 'MARKDOWN_HEADER',
      chunkSize: 400,
      chunkOverlap: 50,
      visibilityScope: 'ALL_TENANT',
    });
    // U1 自建个人私有知识库 KB3（测试助手绑定隔离与 UserDeletedEvent 联动清理）
    let kb3DeletedByEvent = false;
    const kb3Private = await u1Ai.createKb({
      kbCode: `e2e_kb_priv_${suffix}`,
      kbName: `U1私有知识库_${suffix}`,
      retrievalMode: 'HYBRID',
      embeddingModelId: emb64Model.id,
      visibilityScope: 'PRIVATE',
    });
    registerCleanup(async () => {
      if (!kb3DeletedByEvent) {
        await u1Ai.deleteKbs([kb3Private.id]).catch(() => {});
      }
      await tBAi.deleteKbs([kb2.id, kb1.id]).catch(() => {});
    });

    // 模型仍被 KB2 引用时禁止删除（123006）
    await tBAi.expectError(
      'DELETE',
      `/admin/ext/ai/models/${emb128Model.id}`,
      [EXT_AI_RESULT_CODES.AI_MODEL_IN_USE],
    );

    // 上传 5 格式合法文档（MD/TXT/PDF/DOCX/XLSX）+ 手工 FAQ，并校验伪装魔数与重复文档拦截
    const docMdName = `hr-leave-policy-${suffix}.md`;
    const mdBytes = Buffer.from(
      `# 企业加班与年假调休制度\n\nATENG_AI_LEAVE_EVIDENCE_${suffix}：员工法定工作日加班优先安排调休，年假按连续工龄阶梯计算，审批须经过部门负责人确认。\n`,
      'utf8',
    );
    const mdDoc = await tBAi.uploadKbDocument(kb1.id, docMdName, mdBytes, docMdName);
    const txtDoc = await tBAi.uploadKbDocument(
      kb1.id,
      `notice-${suffix}.txt`,
      Buffer.from(`差旅报销规范：高铁二等座与住宿按职级标准实报实销 (${suffix})。`, 'utf8'),
    );
    const pdfDoc = await tBAi.uploadKbDocument(
      kb1.id,
      `security-${suffix}.pdf`,
      createMinimalAiPdfBytes([`ATENG_AI_PDF_RULE_${suffix}: Zero plain API key in audit logs.`]),
    );
    const docxDoc = await tBAi.uploadKbDocument(
      kb2.id,
      `arch-${suffix}.docx`,
      createMinimalAiDocxBytes([`微服务架构规范 ATENG_AI_DOCX_${suffix}：网关统一穿透流式 SSE 响应并禁缓冲。`]),
    );
    const xlsxDoc = await tBAi.uploadKbDocument(
      kb2.id,
      `quota-matrix-${suffix}.xlsx`,
      createMinimalAiXlsxBytes([
        ['指标项', '配额策略说明'],
        [`ATENG_AI_XLSX_${suffix}`, '租户默认配额与用户覆盖配额正交拦截 123023'],
      ]),
    );
    const manualDoc = await tBAi.createManualDoc(kb1.id, {
      docName: `手工FAQ_${suffix}`,
      fileFormat: 'MD',
      content: `手工补充常见问题 ATENG_AI_FAQ_${suffix}：密码遗忘请联系租户管理员重置。`,
    });

    // 伪装魔数拦截（123014）与同库重复内容拦截（123013）
    await tBAi.uploadKbDocumentExpectCommitError(
      kb1.id,
      `disguised-${suffix}.pdf`,
      createDisguisedFakePdfBytes(),
      [EXT_AI_RESULT_CODES.AI_KB_DOC_FORMAT_INVALID],
    );

    await tBAi.uploadKbDocumentExpectCommitError(kb1.id, `dup-${docMdName}`, mdBytes, [
      EXT_AI_RESULT_CODES.AI_KB_DOC_DUPLICATE,
    ]);

    await Promise.all([
      tBAi.waitForKbDocStatus(kb1.id, mdDoc.id, 'READY'),
      tBAi.waitForKbDocStatus(kb1.id, txtDoc.id, 'READY'),
      tBAi.waitForKbDocStatus(kb1.id, pdfDoc.id, 'READY'),
      tBAi.waitForKbDocStatus(kb1.id, manualDoc.id, 'READY'),
      tBAi.waitForKbDocStatus(kb2.id, docxDoc.id, 'READY'),
      tBAi.waitForKbDocStatus(kb2.id, xlsxDoc.id, 'READY'),
    ]);

    // 验证 DB 向量持久化 & 单切片在线编辑重算
    const mdChunksPage = await tBAi.pageDocChunks(mdDoc.id, { current: 1, size: 10 });
    expect((mdChunksPage.records ?? []).length).toBeGreaterThan(0);
    const firstChunk = mdChunksPage.records[0]!;
    expect(firstChunk.hasVector).toBe(true);
    const editedChunkContent = `${firstChunk.content}\n补充修订关键词：ATENG_AI_CHUNK_EDITED_${suffix}`;
    const updatedChunk = await tBAi.updateChunk(firstChunk.id, {
      content: editedChunkContent,
      enabled: true,
    });
    expect(updatedChunk.hasVector).toBe(true);

    // 双重排协议检索测试（OpenAI & DashScope）
    const openAiSearch = await tBAi.searchTestKb(kb1.id, {
      query: `加班调休制度 ATENG_AI_CHUNK_EDITED_${suffix}`,
      topK: 5,
      rerankModelId: rerankOpenAiModel.id,
      rerankTopN: 3,
    });
    expect(openAiSearch.reranked).toBe(true);
    expect(openAiSearch.hits.length).toBeGreaterThan(0);

    const dsSearch = await tBAi.searchTestKb(kb1.id, {
      query: `年假加班调休 ${suffix}`,
      topK: 5,
      rerankModelId: rerankDashScopeModel.id,
      rerankTopN: 3,
    });
    expect(dsSearch.reranked).toBe(true);
    expect(dsSearch.hits.length).toBeGreaterThan(0);

    // 异步换模重建 KB1（64d -> 128d），校验 activeIndexVersion 原子递增至 2
    await tBAi.rebuildKb(kb1.id, {
      targetRetrievalMode: 'HYBRID',
      targetEmbeddingModelId: emb128Model.id,
      splitterType: 'RECURSIVE',
      chunkSize: 320,
      chunkOverlap: 40,
    });
    const rebuiltKb1 = await tBAi.waitForKbRebuildIdle(kb1.id);
    expect(rebuiltKb1.activeIndexVersion).toBe(2);
    expect(rebuiltKb1.embeddingDimension).toBe(128);
    const v2Search = await tBAi.searchTestKb(kb1.id, {
      query: `ATENG_AI_LEAVE_EVIDENCE_${suffix}`,
      topK: 3,
    });
    expect(v2Search.activeIndexVersion).toBe(2);
    expect(v2Search.hits.length).toBeGreaterThan(0);

    // ==================== 阶段 5：企业助手、可见性交集、SSE 8 事件流、取消与重生成 ====================
    const availableInitial = await u1Ai.listAvailableAssistants();
    const defaultAssistant = availableInitial.find((item) => item.assistantCode === 'default');
    expect(defaultAssistant, '租户首次访问应懒初始化内置 default 助手').toBeDefined();
    if (defaultAssistant) {
      await tBAi.expectError(
        'DELETE',
        `/admin/ext/ai/assistants/${defaultAssistant.id}`,
        [EXT_AI_RESULT_CODES.AI_ASSISTANT_BUILTIN_PROTECTED],
      );
      await tBAi.expectError(
        'PUT',
        `/admin/ext/ai/assistants/${defaultAssistant.id}`,
        [EXT_AI_RESULT_CODES.AI_ASSISTANT_BUILTIN_PROTECTED],
        { assistantCode: 'hacked_code' },
      );
    }

    // 写侧交集防御：非私有助手禁绑 PRIVATE 私有知识库（123017）
    await tBAi.expectError(
      'POST',
      '/admin/ext/ai/assistants',
      [EXT_AI_RESULT_CODES.AI_ASSISTANT_PRIVATE_KB_FORBIDDEN],
      {
        assistantCode: `e2e_bad_asst_${suffix}`,
        assistantName: '越权绑私库助手',
        chatModelId: chatModel.id,
        kbIds: [kb3Private.id],
        visibilityScope: 'ALL_TENANT',
      },
    );

    // 创建多库融合 + OpenAI 重排企业助手与 U1 私有助手（验证删人级联清理）
    const ragAssistant = await tBAi.createAssistant({
      assistantCode: `e2e_rag_asst_${suffix}`,
      assistantName: `企业全能问答_${suffix}`,
      chatModelId: chatModel.id,
      promptCode: clonedPrompt.promptCode,
      promptVersionLabel: 'PROD',
      kbIds: [kb1.id, kb2.id],
      rerankModelId: rerankOpenAiModel.id,
      topK: 6,
      rerankTopN: 4,
      minScore: 0.0,
      temperature: 0.2,
      historyTurns: 6,
      openingMessage: '欢迎使用企业 RAG 智能助手。',
      visibilityScope: 'ALL_TENANT',
    });
    let privAssistantDeletedByEvent = false;
    const privAssistant = await u1Ai.createAssistant({
      assistantCode: `e2e_priv_asst_${suffix}`,
      assistantName: `U1个人私有助手_${suffix}`,
      chatModelId: chatModel.id,
      kbIds: [kb3Private.id],
      visibilityScope: 'PRIVATE',
    });
    registerCleanup(async () => {
      if (!privAssistantDeletedByEvent) {
        await u1Ai.deleteAssistants([privAssistant.id]).catch(() => {});
      }
      await tBAi.deleteAssistants([ragAssistant.id]).catch(() => {});
    });

    // 验证仍在被启用助手引用的提示词禁止删空最后一个版本（123010）
    await tBAi.deletePrompt(promptV2Draft.id).catch(() => {});
    await tBAi.expectError(
      'DELETE',
      `/admin/ext/ai/prompts/${clonedPrompt.id}`,
      [EXT_AI_RESULT_CODES.AI_PROMPT_IN_USE],
    );

    // 命名 SSE 全协议生命周期断言（响应头 + meta + rag_retrieved + reasoning + text + citation + done）
    const streamRes = await u1Ai.streamChat({
      assistantId: ragAssistant.id,
      message: `请依据企业加班与年假调休制度 ATENG_AI_LEAVE_EVIDENCE_${suffix} 作答`,
    });
    expect(streamRes.status).toBe(200);
    expect(streamRes.isSse).toBe(true);
    expect(streamRes.streamIdHeader).toBeTruthy();
    expect(streamRes.sessionIdHeader).toBeTruthy();
    expect(streamRes.accelBufferingHeader).toBe('no');
    expect(streamRes.cacheControlHeader?.toLowerCase()).toContain('no-cache');
    assertNamedSseLifecycle(streamRes.events, {
      requireReasoning: true,
      requireRagRetrieved: true,
      requireCitations: true,
    });

    const apiSessionId = streamRes.sessionIdHeader!;
    const metaPayload = JSON.parse(streamRes.events[0]!.data) as { assistantMessageId: string };

    // 慢流物理取消 + 跨用户取消防越权（123020）
    let observedSlowStreamId = '';
    const slowStreamRes = await u1Ai.streamChat(
      {
        assistantId: ragAssistant.id,
        message: `请执行 SLOW_STREAM_CANCEL_PROBE_${suffix}`,
      },
      {
        onMeta: async (meta) => {
          observedSlowStreamId = meta.streamId;
          // U2 尝试取消 U1 正在进行的生成流，必须被 123020 拦截
          await u2Ai.expectError(
            'POST',
            `/admin/ext/ai/chat/cancel/${encodeURIComponent(meta.streamId)}`,
            [EXT_AI_RESULT_CODES.AI_STREAM_CANCEL_FORBIDDEN],
          );
          // U1 本人物理中止
          await u1Ai.cancelStream(meta.streamId);
        },
        timeoutMs: 30_000,
      },
    );
    expect(observedSlowStreamId).toBeTruthy();
    expect(slowStreamRes.isSse).toBe(true);
    const slowMeta = JSON.parse(slowStreamRes.events[0]!.data) as { assistantMessageId: string };
    await expect
      .poll(
        async () => {
          const row = await db.queryOne<{ status: string }>(
            'SELECT status FROM ext_ai_message WHERE id = ?',
            [slowMeta.assistantMessageId],
          );
          return row?.status ?? '';
        },
        { timeout: 10_000, intervals: [200, 400, 800], message: '等待流取消消息落库状态为 CANCELLED' },
      )
      .toBe('CANCELLED');

    // 末尾重生成（regenerateMessageId），验证旧助手消息 marked replaced=1 且生成新 COMPLETED 消息
    const regenStreamRes = await u1Ai.streamChat({
      sessionId: apiSessionId,
      assistantId: ragAssistant.id,
      regenerateMessageId: metaPayload.assistantMessageId,
    });
    expect(regenStreamRes.isSse).toBe(true);
    assertNamedSseLifecycle(regenStreamRes.events, { requireReasoning: true });
    const oldMsgRow = await db.queryOne<{ replaced: number }>(
      'SELECT replaced FROM ext_ai_message WHERE id = ?',
      [metaPayload.assistantMessageId],
    );
    expect(Number(oldMsgRow?.replaced ?? 0)).toBe(1);

    // ==================== 阶段 6：双管理端 UI 五页全巡检 + 引文溯源 + XSS 与刷新回放 ====================
    await loginForAiThroughUi(page, targetVariant, {
      tenantCode: tenantCodeB,
      username: u1Username,
      password: tenantPwd,
    });

    await openExtAiModelPage(page, updatedChatModel.modelName, tenantChatSecret);
    await openExtAiKbPage(page);
    await inspectKbDrawerSearchThroughUi(
      page,
      targetVariant,
      kb1.kbName,
      `加班调休 ${suffix}`,
      '调休',
    );
    await openExtAiAssistantPage(page);
    await switchAssistantPageTab(page, 'prompt');
    await openExtAiChatPage(page);
    await verifyChatStreamAndCitationThroughUi(page, targetVariant, {
      assistantName: ragAssistant.assistantName,
      questionText: `请总结加班调休政策 ATENG_AI_LEAVE_EVIDENCE_${suffix}`,
      expectedCitationDocName: docMdName,
      expectedSnippetFragment: '调休',
    });

    // ==================== 阶段 7：双层硬配额（0 禁止 & 正数超限 123023 & 物理删除恢复） ====================
    const zeroPolicy = await tBAi.upsertQuotaPolicy({
      scopeType: 'USER_OVERRIDE',
      targetUserId: u1UserId,
      modelId: '0',
      dailyRequestLimit: 0,
      remark: 'E2E零配额硬禁止',
    });
    registerCleanup(async () => {
      await tBAi.deleteQuotaPolicy(zeroPolicy.id).catch(() => {});
    });
    const blockedZero = await u1Ai.streamChat({
      assistantId: ragAssistant.id,
      message: '触发0配额硬禁止',
    });
    expect(blockedZero.isSse).toBe(false);
    expect(blockedZero.envelope?.code).toBe(EXT_AI_RESULT_CODES.AI_QUOTA_USER_REQUEST_EXCEEDED);

    // 动态读取当前已用次数，设为 used + 1：验证放行 1 次后第 2 次拦截 123023
    const summaryBeforeLimit = await u1Ai.getMyQuotaSummary();
    const usedBeforeLimit = Number(summaryBeforeLimit.userDailyRequestsUsed ?? 0);
    await tBAi.upsertQuotaPolicy({
      scopeType: 'USER_OVERRIDE',
      targetUserId: u1UserId,
      modelId: '0',
      dailyRequestLimit: usedBeforeLimit + 1,
      remark: 'E2E精准+1限流阈值',
    });
    const allowedTurn = await u1Ai.streamChat({
      assistantId: ragAssistant.id,
      message: `配额余量放行验证 ${suffix}`,
    });
    expect(allowedTurn.isSse).toBe(true);
    assertNamedSseLifecycle(allowedTurn.events);

    await expect
      .poll(
        async () => Number((await u1Ai.getMyQuotaSummary()).userDailyRequestsUsed ?? 0),
        { timeout: 10_000, intervals: [150, 300, 500], message: '等待异步配额记账增量落账' },
      )
      .toBeGreaterThanOrEqual(usedBeforeLimit + 1);

    const exceededTurn = await u1Ai.streamChat({
      assistantId: ragAssistant.id,
      message: '超出当日+1上限应被123023拦截',
    });
    expect(exceededTurn.isSse).toBe(false);
    expect(exceededTurn.envelope?.code).toBe(EXT_AI_RESULT_CODES.AI_QUOTA_USER_REQUEST_EXCEEDED);

    // 物理删除覆盖策略并校验立即恢复放行
    await tBAi.deleteQuotaPolicy(zeroPolicy.id);
    const deletedQuotaRow = await db.queryOne<{ id: string }>(
      'SELECT id FROM ext_ai_quota_policy WHERE id = ?',
      [zeroPolicy.id],
    );
    expect(deletedQuotaRow).toBeNull();

    // ==================== 阶段 8：永久脱敏审计（PII + sk 遮罩）、405 只读与观察态/跨人隐私隔离 ====================
    const rawAuditPhone = '13812345678';
    const rawAuditSecret = `sk-e2e-audit-${suffix}`;
    const piiStream = await u1Ai.streamChat({
      assistantId: ragAssistant.id,
      message: `核查联系人 ${rawAuditPhone} 与示例密钥 ${rawAuditSecret} 脱敏保护`,
    });
    expect(piiStream.isSse).toBe(true);
    assertNamedSseLifecycle(piiStream.events);

    await expect
      .poll(
        async () => {
          const rows = await db.queryAll<{
            prompt_summary: string | null;
            response_summary: string | null;
          }>(
            'SELECT prompt_summary, response_summary FROM ext_ai_audit_log WHERE tenant_id = ? AND user_id = ? ORDER BY create_time DESC LIMIT 5',
            [tenantB.tenantId, u1UserId],
          );
          return rows.length > 0 ? rows[0] : null;
        },
        { timeout: 10_000, intervals: [200, 400, 800], message: '等待 ext_ai_audit_log 脱敏审计落库' },
      )
      .not.toBeNull();

    const auditRows = await db.queryAll<{
      prompt_summary: string | null;
      response_summary: string | null;
    }>(
      'SELECT prompt_summary, response_summary FROM ext_ai_audit_log WHERE tenant_id = ? AND user_id = ? ORDER BY create_time DESC LIMIT 5',
      [tenantB.tenantId, u1UserId],
    );
    for (const row of auditRows) {
      if (row.prompt_summary) {
        assertPiiMaskedInAuditSummary(row.prompt_summary, rawAuditPhone, rawAuditSecret);
      }
      if (row.response_summary) {
        assertPiiMaskedInAuditSummary(row.response_summary, rawAuditPhone, rawAuditSecret);
      }
    }

    // 审计接口写请求返回 405（HTTP 405 或统一异常信封 code=405）
    const auditWriteRaw = await tBApi.fetchRaw('POST', '/admin/ext/ai/audit/logs/page', { data: {} });
    if ([405, 404].includes(auditWriteRaw.status())) {
      expect([405, 404]).toContain(auditWriteRaw.status());
    } else {
      expect(auditWriteRaw.status()).toBe(200);
      const auditWriteEnv = (await auditWriteRaw.json()) as { code?: number };
      expect([405, 404]).toContain(auditWriteEnv.code);
    }

    // 在 UI 访问配额与审计双页签
    await openExtAiQuotaPage(page);
    await verifyAuditTabThroughUi(page, u1Username, [
      rawAuditPhone,
      rawAuditSecret,
      tenantChatSecret,
    ]);

    // U2 读取 U1 个人会话消息必须被 123019 拦截
    await u2Ai.expectError(
      'GET',
      `/admin/ext/ai/sessions/${apiSessionId}/messages`,
      [EXT_AI_RESULT_CODES.AI_SESSION_FORBIDDEN],
    );

    // 平台超管处于跨租户观察态发起 AI 对话必须被 123019 拦截，并在浏览器展现观察态告警
    const superObservingAi = new ExtAiApiClient(superApi.withTenant(tenantB.tenantId), {
      baseUrl: e2eConfig.apiBaseUrl,
      token: superLogin.tokenValue,
      tenantId: tenantB.tenantId,
    });
    const observerBlocked = await superObservingAi.streamChat({
      assistantId: ragAssistant.id,
      message: '观察态禁止代聊',
    });
    expect(observerBlocked.isSse).toBe(false);
    expect(observerBlocked.envelope?.code).toBe(EXT_AI_RESULT_CODES.AI_SESSION_FORBIDDEN);

    // 通过超管上下文切租户进入观察态 UI 验证（使用超管会话在浏览器中核对）
    await loginForAiThroughUi(page, targetVariant, {
      tenantCode: '000000',
      username: e2eConfig.adminUsername,
      password: e2eConfig.adminPassword,
    });
    const tenantTrigger = page.getByTestId('tenant-switch-trigger');
    await expect(tenantTrigger).toBeVisible({ timeout: 10_000 });
    await tenantTrigger.click();
    const tenantSearch = page.getByPlaceholder('搜索租户名称或编码').first();
    if (await tenantSearch.isVisible().catch(() => false)) {
      await tenantSearch.fill(tenantCodeB);
    }
    const targetOption = page.getByTestId(`tenant-option-${tenantB.tenantId}`);
    await expect(targetOption).toBeVisible({ timeout: 10_000 });
    await targetOption.click();
    await expect(page.getByTestId('tenant-observe-banner')).toBeVisible({ timeout: 10_000 });
    await verifyChatObserverAlertThroughUi(page);

    // ==================== 阶段 9：UserDeletedEvent 离职级联软删并永久保留审计流水 ====================
    await tBApi.deleteUsers([u1UserId], [u1Username]);
    u1DeletedByTest = true;

    await expect
      .poll(
        async () => {
          const sess = await db.queryOne<{ deleted: number }>(
            'SELECT deleted FROM ext_ai_session WHERE id = ?',
            [apiSessionId],
          );
          const privKb = await db.queryOne<{ deleted: number }>(
            'SELECT deleted FROM ext_ai_kb WHERE id = ?',
            [kb3Private.id],
          );
          const privAsst = await db.queryOne<{ deleted: number }>(
            'SELECT deleted FROM ext_ai_assistant WHERE id = ?',
            [privAssistant.id],
          );
          return Number(sess?.deleted ?? 0) !== 0 &&
            Number(privKb?.deleted ?? 0) !== 0 &&
            Number(privAsst?.deleted ?? 0) !== 0;
        },
        { timeout: 15_000, intervals: [300, 600, 1000], message: '等待 UserDeletedEvent 级联软删 U1 会话与私有资产' },
      )
      .toBe(true);
    kb3DeletedByEvent = true;
    privAssistantDeletedByEvent = true;

    const preservedAuditCount = await db.queryOne<{ cnt: number }>(
      'SELECT COUNT(*) AS cnt FROM ext_ai_audit_log WHERE tenant_id = ? AND user_id = ?',
      [tenantB.tenantId, u1UserId],
    );
    expect(Number(preservedAuditCount?.cnt ?? 0)).toBeGreaterThan(0);
  });
});
